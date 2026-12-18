import { Controller, Get, Module, Param, Query, Res } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, eq, inArray } from 'drizzle-orm';
import { D, cashMargin, metrics, plannedMargin, type CompanyScope, type Currency, type Locale } from '@lupa/core';
import { clients, companies, opportunities, orders, tasks } from '../db/schema.js';
import { Area, InScope, type AuthUser, type Db, inScope, notFound, todayBogota } from '../common/common.js';
import { LedgerService } from '../common/ledger.js';
import { withSettlement } from '../common/orders.js';
import { csvFile, type Cell, type CsvRes } from '../common/csv.js';
import { loadIndicators } from './ops.module.js';

export const REPORT_TABS = ['finance', 'operations', 'commercial', 'receivables', 'orders'] as const;
type Tab = (typeof REPORT_TABS)[number];
const STAGES = ['NEW', 'QUALIFYING', 'DIAGNOSIS', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] as const;

/**
 * Reports ("Reportes"): Finanzas, Operaciones, Comercial, Cartera and Órdenes, each at the cut-off date
 * and in one currency, with the same rows in the CSV export.
 */
@Area('reports')
@Controller()
export class ReportsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly ledger: LedgerService) {}

  async build(u: AuthUser, scope: CompanyScope, tab: Tab, currency: Currency, cutoff: string) {
    const visible = await this.ledger.visibleProjectIds(u);
    const l = await this.ledger.load({ currency, companies: scope, projectIds: visible ?? undefined });
    const names = new Map((await this.db.select({ id: clients.id, name: clients.name }).from(clients).where(inScope(clients.companyId, scope))).map((c) => [c.id, c.name]));
    const cos = new Map((await this.db.select({ id: companies.id, name: companies.shortName }).from(companies)).map((c) => [c.id, c.name]));
    const one = (p: (typeof l.projectRows)[number]) => metrics({ projects: [p], instalments: l.instalments, payments: l.payments, expenses: l.expenses }, cutoff);
    const base = (p: (typeof l.projectRows)[number]) => ({ id: p.id, code: p.code, name: p.name, clientName: names.get(p.clientId) ?? '', companyId: p.companyId, companyName: cos.get(p.companyId) ?? '', status: p.status });
    const all = metrics(l, cutoff);

    if (tab === 'finance') {
      const rows = l.projectRows.map((p) => {
        const m = one(p);
        return { ...base(p), contracted: m.contracted, received: m.received, paid: m.paidOut, cash: m.cash, cashMargin: cashMargin(m.cash, m.received), budget: m.costBudget, plannedMargin: plannedMargin(p.amount, p.costBudget), receivable: m.receivable };
      }).sort((a, b) => Number(b.contracted) - Number(a.contracted));
      return { tab, currency, cutoff, rows, totals: { contracted: all.contracted, received: all.received, paid: all.paidOut, cash: all.cash, cashMargin: cashMargin(all.cash, all.received), budget: all.costBudget, plannedMargin: plannedMargin(all.contracted, all.costBudget), receivable: all.receivable } };
    }

    if (tab === 'operations') {
      const ind = await loadIndicators(this.db, l, cutoff, true);
      const ids = l.projectRows.map((p) => p.id);
      const ts = ids.length ? await this.db.select({ projectId: tasks.projectId, status: tasks.status, dueDate: tasks.dueDate }).from(tasks).where(inArray(tasks.projectId, ids)) : [];
      const rows = l.projectRows.map((p) => {
        const mine = ts.filter((t) => t.projectId === p.id);
        const x = ind.get(p.id)!;
        return {
          ...base(p), risk: p.risk,
          operational: x.operational.value, contractual: x.contractual.value, financial: x.financial?.value ?? null, budget: x.budget?.value ?? null,
          tasks: mine.filter((t) => t.status !== 'CANCELLED').length, done: mine.filter((t) => t.status === 'DONE').length,
          overdue: mine.filter((t) => t.status !== 'DONE' && t.status !== 'CANCELLED' && t.dueDate && t.dueDate < cutoff).length,
        };
      }).sort((a, b) => b.overdue - a.overdue || a.name.localeCompare(b.name));
      return { tab, currency, cutoff, rows, totals: { tasks: rows.reduce((a, r) => a + r.tasks, 0), done: rows.reduce((a, r) => a + r.done, 0), overdue: rows.reduce((a, r) => a + r.overdue, 0) } };
    }

    if (tab === 'commercial') {
      const os = await this.db.select().from(opportunities).where(and(eq(opportunities.currency, currency), inScope(opportunities.companyId, scope)));
      const rows = STAGES.map((stage) => {
        const xs = os.filter((o) => o.stage === stage);
        const value = xs.reduce((a, o) => a.plus(D(o.value ?? 0)), D(0));
        const weighted = xs.reduce((a, o) => a.plus(D(o.value ?? 0).times(o.probability).div(100)), D(0));
        return { id: stage, stage, count: xs.length, value: value.toFixed(2), weighted: weighted.toFixed(2) };
      });
      const open = rows.filter((r) => r.stage !== 'WON' && r.stage !== 'LOST');
      return { tab, currency, cutoff, rows, totals: { count: open.reduce((a, r) => a + r.count, 0), value: open.reduce((a, r) => a.plus(D(r.value)), D(0)).toFixed(2), weighted: open.reduce((a, r) => a.plus(D(r.weighted)), D(0)).toFixed(2) } };
    }

    if (tab === 'receivables') {
      const rows = l.projectRows.map((p) => {
        const m = one(p);
        return { ...base(p), billed: m.billed, receivable: m.receivable, overdue: m.overdue, current: m.current, toBill: m.toBill };
      }).filter((r) => Number(r.billed) > 0 || Number(r.toBill) > 0).sort((a, b) => Number(b.overdue) - Number(a.overdue) || Number(b.receivable) - Number(a.receivable));
      return { tab, currency, cutoff, rows, totals: { billed: all.billed, receivable: all.receivable, overdue: all.overdue, current: all.current, toBill: all.toBill } };
    }

    // Orders: every order of the projects in this currency requested by the cut-off.
    const ids = l.projectRows.map((p) => p.id);
    const os = ids.length ? await withSettlement(this.db, await this.db.select().from(orders).where(inArray(orders.projectId, ids))) : [];
    const proj = new Map(l.projectRows.map((p) => [p.id, p]));
    const rows = os.filter((o) => o.requestDate <= cutoff).map((o) => ({
      id: o.id, number: o.number, type: o.type, concept: o.concept, projectId: o.projectId, projectName: proj.get(o.projectId)?.name ?? '', companyId: proj.get(o.projectId)?.companyId ?? null,
      amount: o.amount, settled: o.settled, pending: o.balance, state: o.state, requestDate: o.requestDate, scheduledDate: o.scheduledDate,
    })).sort((a, b) => b.requestDate.localeCompare(a.requestDate));
    const sum = (type: string, k: 'amount' | 'pending') => rows.filter((r) => r.type === type).reduce((a, r) => a.plus(D(r[k])), D(0)).toFixed(2);
    return { tab, currency, cutoff, rows, totals: { incomeAmount: sum('INCOME', 'amount'), incomePending: sum('INCOME', 'pending'), expenseAmount: sum('EXPENSE', 'amount'), expensePending: sum('EXPENSE', 'pending') } };
  }

  @Get('reports/:tab')
  get(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('tab') tab: string, @Query('currency') currency: Currency = 'COP', @Query('cutoff') cutoff?: string) {
    if (!REPORT_TABS.includes(tab as Tab)) throw notFound();
    return this.build(u, scope, tab as Tab, currency === 'USD' ? 'USD' : 'COP', cutoff ?? todayBogota());
  }

  @Get('export/report/:tab')
  async export(
    @CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('tab') tab: string, @Query('currency') currencyQ: Currency = 'COP', @Query('cutoff') cutoffQ: string | undefined,
    @Query('lang') lang: Locale = 'es', @Res({ passthrough: true }) res: CsvRes,
  ) {
    if (!REPORT_TABS.includes(tab as Tab)) throw notFound();
    const es = lang !== 'en';
    const currency: Currency = currencyQ === 'USD' ? 'USD' : 'COP';
    const cutoff = cutoffQ ?? todayBogota();
    const r = await this.build(u, scope, tab as Tab, currency, cutoff);
    const pct = (v: number | null) => (v === null ? null : v);
    let head: string[];
    let rows: Cell[][];
    const L = (esT: string[], enT: string[]) => (es ? esT : enT);
    switch (r.tab) {
      case 'finance':
        head = L(['Código', 'Proyecto', 'Cliente', 'Empresa', 'Moneda', 'Valor', 'Recibido', 'Pagado', 'Caja neta', 'Margen de caja %', 'Presupuesto', 'Margen planeado %', 'Por cobrar'],
          ['Code', 'Project', 'Client', 'Company', 'Currency', 'Value', 'Received', 'Paid', 'Net cash', 'Cash margin %', 'Budget', 'Planned margin %', 'Receivable']);
        rows = r.rows.map((x) => [x.code, x.name, x.clientName, x.companyName, currency, x.contracted, x.received, x.paid, x.cash, pct(x.cashMargin), x.budget, pct(x.plannedMargin), x.receivable]);
        break;
      case 'operations':
        head = L(['Código', 'Proyecto', 'Cliente', 'Estado', 'Riesgo', 'Operativo %', 'Contractual %', 'Financiero %', 'Presupuestal %', 'Tareas', 'Terminadas', 'Vencidas'],
          ['Code', 'Project', 'Client', 'Status', 'Risk', 'Operational %', 'Contractual %', 'Financial %', 'Budget %', 'Tasks', 'Done', 'Overdue']);
        rows = r.rows.map((x) => [x.code, x.name, x.clientName, x.status, x.risk, x.operational, x.contractual, x.financial, x.budget, x.tasks, x.done, x.overdue]);
        break;
      case 'commercial':
        head = L(['Etapa', 'Moneda', 'Oportunidades', 'Valor', 'Valor ponderado'], ['Stage', 'Currency', 'Opportunities', 'Value', 'Weighted value']);
        rows = r.rows.map((x) => [x.stage, currency, x.count, x.value, x.weighted]);
        break;
      case 'receivables':
        head = L(['Código', 'Proyecto', 'Cliente', 'Moneda', 'Facturado', 'Por cobrar', 'Vencido', 'Al día', 'Por facturar'], ['Code', 'Project', 'Client', 'Currency', 'Billed', 'Receivable', 'Overdue', 'Current', 'To bill']);
        rows = r.rows.map((x) => [x.code, x.name, x.clientName, currency, x.billed, x.receivable, x.overdue, x.current, x.toBill]);
        break;
      default:
        head = L(['Número', 'Tipo', 'Proyecto', 'Concepto', 'Moneda', 'Valor', 'Pagado', 'Pendiente', 'Estado', 'Solicitada', 'Programada'], ['Number', 'Type', 'Project', 'Concept', 'Currency', 'Value', 'Settled', 'Pending', 'Status', 'Requested', 'Scheduled']);
        rows = r.rows.map((x) => [x.number, x.type, x.projectName, x.concept, currency, x.amount, x.settled, x.pending, x.state, x.requestDate, x.scheduledDate]);
    }
    return csvFile(res, `report-${tab}`, lang, head, rows, cutoff);
  }
}

@Module({ controllers: [ReportsController] })
export class ReportsModule {}
