import { Controller, Get, Module, Param, Query, Res } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, desc, eq, ilike, inArray, lt, ne, notInArray, or, sql } from 'drizzle-orm';
import {
  D, commitmentState, agingBucket, balance, cashMargin, daysBetween, effective, instalmentState, isIssued, metrics, monthlyFlow, plannedMargin, seesMoney,
  canView, type CompanyScope, type Currency, type Locale,
} from '@lupa/core';
import { auditLog, bills, clients, commitments, companies, contracts, expenses, payments, projects, tasks, users } from '../db/schema.js';
import { AlertsService } from '../common/alerts.js';
import { loadIndicators } from './ops.module.js';
import { Area, InScope, type AuthUser, type Db, fail, inScope, notFound, todayBogota } from '../common/common.js';
import { LedgerService, byInstalmentDate, hideMoney } from '../common/ledger.js';
import { csvFile, type Cell, type CsvRes } from '../common/csv.js';

type Ledger = Awaited<ReturnType<LedgerService['load']>>;
export const DASH_KPIS = ['receivable', 'toBill', 'received', 'paid', 'cash', 'cashMargin'] as const;
type Kpi = (typeof DASH_KPIS)[number];

@Controller()
export class InsightsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly ledger: LedgerService, private readonly alertsSvc: AlertsService) {}

  /** The same numbers the modules show: metrics() of the ledger at the cut-off, in one currency. */
  private async ledgerFor(u: AuthUser, scope: CompanyScope, currency: Currency, clientId?: string) {
    const visible = await this.ledger.visibleProjectIds(u);
    return this.ledger.load({ currency, clientId: clientId || undefined, projectIds: visible ?? undefined, companies: scope });
  }

  /** One row per company in scope: the dashboard's company table and its export. */
  private async companyRows(l: Ledger, scope: CompanyScope, cutoff: string) {
    const cos = (await this.db.select({ id: companies.id, name: companies.name, shortName: companies.shortName }).from(companies).orderBy(companies.name))
      .filter((c) => scope === null || scope.includes(c.id));
    return cos.map((c) => {
      const ps = l.projectRows.filter((p) => p.companyId === c.id);
      const m = metrics({ projects: ps, instalments: l.instalments, payments: l.payments, expenses: l.expenses }, cutoff);
      return {
        ...c, projects: ps.filter((p) => p.status !== 'CLOSED').length,
        contracted: m.contracted, receivable: m.receivable, overdue: m.overdue, toBill: m.toBill, received: m.received, paid: m.paidOut, cash: m.cash,
        cashMargin: cashMargin(m.cash, m.received), plannedMargin: plannedMargin(m.contracted, m.costBudget),
      };
    });
  }

  @Area('dashboard')
  @Get('dashboard')
  async dashboard(
    @CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('currency') currency: Currency = 'COP', @Query('cutoff') cutoffQ?: string,
    @Query('clientId') clientId?: string, @Query('months') monthsQ?: string,
  ) {
    const cutoff = cutoffQ ?? todayBogota();
    const money = seesMoney(u.role);
    const months = monthsQ === '3' ? 3 : 6;
    const l = await this.ledgerFor(u, scope, currency, clientId);
    const names = new Map((await this.db.select({ id: clients.id, name: clients.name }).from(clients).where(inScope(clients.companyId, scope))).map((c) => [c.id, c.name]));
    const ind = await loadIndicators(this.db, l, cutoff, money);
    const live = canView(u, 'projects') ? l.projectRows.filter((p) => p.status !== 'CLOSED') : [];
    const projectsOut = live
      .map((p) => {
        const m = metrics({ projects: [p], instalments: l.instalments, payments: l.payments, expenses: l.expenses }, cutoff);
        return hideMoney({
          id: p.id, companyId: p.companyId, code: p.code, name: p.name, clientName: names.get(p.clientId) ?? '', progress: p.progress, risk: p.risk, status: p.status,
          amount: p.amount, received: m.received, receivable: m.receivable, overdue: m.overdue, toBill: m.toBill,
          collected: Number(p.amount) > 0 ? Math.round((Number(m.applied) / Number(p.amount)) * 100) : 0,
          indicators: ind.get(p.id) ?? null,
        }, u);
      })
      .sort((a, b) => Number(b.amount ?? 0) - Number(a.amount ?? 0));

    // Próximos cobros: the next issued bills with a balance, by due date.
    const ids = l.projectRows.map((p) => p.id);
    const billRows = money && ids.length ? await this.db.select({ id: bills.id, instalmentId: bills.instalmentId, number: bills.number }).from(bills).where(and(inArray(bills.projectId, ids), ne(bills.status, 'CANCELLED'), ne(bills.status, 'DRAFT'))) : [];
    const upcoming = money && canView(u, 'billing')
      ? l.instalments
          .filter((i) => isIssued(i, cutoff))
          .map((i) => {
            const b = billRows.find((x) => x.instalmentId === i.id);
            return { id: i.id, name: i.name, billId: b?.id ?? null, billNumber: b?.number ?? null, projectId: i.projectId, projectName: l.projectRows.find((p) => p.id === i.projectId)?.name ?? '', dueDate: i.dueDate, state: instalmentState(i, l.payments, cutoff), balance: balance(i, l.payments, cutoff).toFixed(2) };
          })
          .filter((r) => r.state !== 'PAID')
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
          .slice(0, 6)
      : [];

    const counts = { USD: 0, COP: 0 } as Record<Currency, number>;
    for (const p of (await this.ledger.load({ projectIds: (await this.ledger.visibleProjectIds(u)) ?? undefined, companies: scope })).projectRows) counts[p.currency]++;
    const byCompany = money && (scope === null || scope.length > 1) ? await this.companyRows(l, scope, cutoff) : [];

    const alerts = await this.alertsSvc.forUser(u, scope, cutoff);
    const overdueTasks = ids.length && canView(u, 'tasks')
      ? (await this.db.select({ id: tasks.id, ownerId: tasks.ownerId }).from(tasks).where(and(inArray(tasks.projectId, ids), notInArray(tasks.status, ['DONE', 'CANCELLED']), lt(tasks.dueDate, cutoff))))
          .filter((t) => u.role !== 'COLLABORATOR' || t.ownerId === u.id).length
      : 0;
    const m = money ? metrics(l, cutoff) : null;
    return {
      currency, cutoff, clientId: clientId ?? null, months,
      currencies: counts,
      metrics: m,
      kpis: m ? { receivable: m.receivable, toBill: m.toBill, received: m.received, paid: m.paidOut, cash: m.cash, cashMargin: cashMargin(m.cash, m.received) } : null,
      flow: money ? monthlyFlow(l, cutoff, months) : [],
      projects: projectsOut,
      upcoming,
      byCompany,
      alerts: alerts.slice(0, 8),
      alertCount: alerts.length,
      second: {
        activeProjects: live.filter((p) => p.status === 'ACTIVE').length,
        overdueTasks,
        plannedMargin: m ? plannedMargin(m.contracted, m.costBudget) : null,
        unread: alerts.filter((a) => !a.read).length,
      },
    };
  }

  /** "Detalle financiero": the formula and the rows behind one KPI card. */
  @Area('dashboard')
  @Get('dashboard/detail/:kpi')
  async detail(
    @CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('kpi') kpi: string, @Query('currency') currency: Currency = 'COP',
    @Query('cutoff') cutoffQ?: string, @Query('clientId') clientId?: string,
  ) {
    if (!DASH_KPIS.includes(kpi as Kpi) || !seesMoney(u.role)) throw notFound();
    const cutoff = cutoffQ ?? todayBogota();
    const l = await this.ledgerFor(u, scope, currency, clientId);
    const m = metrics(l, cutoff);
    const proj = new Map(l.projectRows.map((p) => [p.id, p]));
    const pname = (id: string) => proj.get(id)?.name ?? '';
    const eff = l.payments.filter((p) => effective(p, cutoff));
    type Row = { id: string; label: string; sub: string; date: string | null; amount: string; projectId: string; href: string };
    let rows: Row[] = [];
    let total: string | number | null;
    switch (kpi as Kpi) {
      case 'receivable': {
        const ids = l.projectRows.map((p) => p.id);
        const bs = ids.length ? await this.db.select({ id: bills.id, instalmentId: bills.instalmentId, number: bills.number }).from(bills).where(and(inArray(bills.projectId, ids), ne(bills.status, 'CANCELLED'))) : [];
        rows = l.instalments.filter((i) => isIssued(i, cutoff)).map((i) => {
          const b = bs.find((x) => x.instalmentId === i.id);
          return { id: i.id, label: b?.number ?? i.name, sub: `${pname(i.projectId)} · ${i.name}`, date: i.dueDate, amount: balance(i, l.payments, cutoff).toFixed(2), projectId: i.projectId, href: b ? `/billing?open=${b.id}` : '/receivables' };
        }).filter((r) => Number(r.amount) > 0);
        total = m.receivable;
        break;
      }
      case 'toBill':
        rows = l.projectRows.map((p) => {
          const x = metrics({ projects: [p], instalments: l.instalments, payments: l.payments, expenses: l.expenses }, cutoff);
          return { id: p.id, label: p.name, sub: p.code, date: null, amount: x.toBill, projectId: p.id, href: `/projects/${p.id}?tab=finance` };
        }).filter((r) => Number(r.amount) > 0);
        total = m.toBill;
        break;
      case 'received':
        rows = eff.filter((p) => p.direction === 'IN').map((p) => ({ id: p.id, label: p.reference, sub: pname(p.projectId), date: p.date, amount: D(p.amount).toFixed(2), projectId: p.projectId, href: '/payments' }));
        total = m.received;
        break;
      case 'paid':
        rows = eff.filter((p) => p.direction === 'OUT').map((p) => ({ id: p.id, label: p.reference, sub: pname(p.projectId), date: p.date, amount: D(p.amount).toFixed(2), projectId: p.projectId, href: '/costs' }));
        total = m.paidOut;
        break;
      default:
        rows = l.projectRows.map((p) => {
          const x = metrics({ projects: [p], instalments: l.instalments, payments: l.payments, expenses: l.expenses }, cutoff);
          const cm = cashMargin(x.cash, x.received);
          return { id: p.id, label: p.name, sub: `${x.received} − ${x.paidOut}${cm === null ? '' : ` · ${cm}%`}`, date: null, amount: x.cash, projectId: p.id, href: `/projects/${p.id}?tab=finance` };
        }).filter((r) => Number(r.amount) !== 0);
        total = kpi === 'cash' ? m.cash : cashMargin(m.cash, m.received);
    }
    // Dashboard totals stay available. The drill-down lists individual source records.
    const detailArea = { receivable: 'receivables', toBill: 'projects', received: 'payments', paid: 'costs', cash: 'projects', cashMargin: 'projects' } as const;
    if (!canView(u, detailArea[kpi as Kpi])) rows = [];
    rows.sort((a, b) => Math.abs(Number(b.amount)) - Math.abs(Number(a.amount)));
    return { kpi, currency, cutoff, total, received: m.received, paid: m.paidOut, rows: rows.map((r) => ({ ...r, projectName: pname(r.projectId), companyId: proj.get(r.projectId)?.companyId ?? null })) };
  }

  @Area('dashboard')
  @Get('alerts')
  list(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('cutoff') cutoffQ?: string) {
    return this.alertsSvc.forUser(u, scope, cutoffQ ?? todayBogota());
  }

  /** Dashboard export: one row per company in scope, with the company table's columns. */
  @Area('dashboard')
  @Get('export/dashboard')
  async exportDashboard(
    @CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('currency') currencyQ: Currency = 'COP', @Query('cutoff') cutoffQ: string | undefined,
    @Query('lang') lang: Locale = 'es', @Res({ passthrough: true }) res: CsvRes,
  ) {
    if (!seesMoney(u.role)) throw notFound();
    const currency: Currency = currencyQ === 'USD' ? 'USD' : 'COP';
    const cutoff = cutoffQ ?? todayBogota();
    const es = lang !== 'en';
    const rows = await this.companyRows(await this.ledgerFor(u, scope, currency), scope, cutoff);
    const head = es
      ? ['Empresa', 'Razón social', 'Moneda', 'Corte', 'Proyectos', 'Por cobrar', 'Vencido', 'Por facturar', 'Recibido', 'Pagado', 'Caja neta', 'Margen de caja %', 'Margen planeado %']
      : ['Company', 'Legal name', 'Currency', 'Cut-off', 'Projects', 'Receivable', 'Overdue', 'To bill', 'Received', 'Paid', 'Net cash', 'Cash margin %', 'Planned margin %'];
    return csvFile(res, 'dashboard', lang, head, rows.map((r) => [r.shortName, r.name, currency, cutoff, r.projects, r.receivable, r.overdue, r.toBill, r.received, r.paid, r.cash, r.cashMargin, r.plannedMargin]), cutoff);
  }

  @Area('receivables')
  @Get('receivables')
  async receivables(@InScope() scope: CompanyScope, @Query('currency') currency: Currency = 'COP', @Query('cutoff') cutoffQ?: string, @Query('clientId') clientId?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const l = await this.ledger.load({ currency, clientId: clientId || undefined, companies: scope });
    const names = await this.db.select({ id: clients.id, name: clients.name }).from(clients).where(inScope(clients.companyId, scope));
    const ids = l.projectRows.map((p) => p.id);
    const billRows = ids.length ? await this.db.select({ id: bills.id, instalmentId: bills.instalmentId, number: bills.number, status: bills.status, filingNumber: bills.filingNumber }).from(bills).where(inArray(bills.projectId, ids)) : [];
    const coms = ids.length ? await this.db.select().from(commitments).where(inArray(commitments.projectId, ids)) : [];
    const m = metrics(l, cutoff);
    const rows = l.instalments
      .filter((i) => isIssued(i, cutoff))
      .map((i) => {
        const p = l.projectRows.find((x) => x.id === i.projectId)!;
        const bal = balance(i, l.payments, cutoff);
        const bill = billRows.find((b) => b.instalmentId === i.id && b.status !== 'CANCELLED');
        return {
          id: i.id, name: i.name, companyId: p.companyId, projectId: p.id, projectName: p.name, projectCode: p.code, clientName: names.find((c) => c.id === p.clientId)?.name ?? '',
          amount: i.amount, balance: bal.toFixed(2), issueDate: i.issueDate, dueDate: i.dueDate,
          daysLate: Math.max(0, daysBetween(i.dueDate, cutoff)), bucket: agingBucket(i.dueDate, cutoff), state: instalmentState(i, l.payments, cutoff),
          billId: bill?.id ?? null, billNumber: bill?.number ?? null, billStatus: bill?.status ?? null, filingNumber: bill?.filingNumber ?? null, currency,
          commitment: (() => {
            const c = coms.filter((x) => x.billId === bill?.id && x.status !== 'CANCELLED' && x.status !== 'KEPT').sort((a, b) => b.promisedDate.localeCompare(a.promisedDate))[0];
            return c ? { id: c.id, promisedDate: c.promisedDate, amount: c.amount, state: commitmentState(c, cutoff) } : null;
          })(),
        };
      })
      .filter((r) => Number(r.balance) > 0)
      .sort((a, b) => b.daysLate - a.daysLate || a.dueDate.localeCompare(b.dueDate));
    const toBill = l.instalments
      .filter((i) => i.status === 'PLANNED')
      .map((i) => {
        const draft = billRows.find((b) => b.instalmentId === i.id && b.status === 'DRAFT');
        return { id: i.id, name: i.name, companyId: l.projectRows.find((p) => p.id === i.projectId)?.companyId ?? null, projectId: i.projectId, projectName: l.projectRows.find((p) => p.id === i.projectId)?.name ?? '', projectCode: l.projectRows.find((p) => p.id === i.projectId)?.code ?? '', amount: i.amount, issueDate: i.issueDate, dueDate: i.dueDate, draftBillId: draft?.id ?? null, draftNumber: draft?.number ?? null };
      })
      .sort(byInstalmentDate('issueDate'));
    const broken = coms.filter((c) => commitmentState(c, cutoff) === 'BROKEN').length;
    return { currency, cutoff, summary: { receivable: m.receivable, overdue: m.overdue, current: m.current, toBill: m.toBill, aging: m.aging, brokenCommitments: broken }, rows, toBill };
  }

  @Get('search')
  async search(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('q') q = '') {
    const term = q.trim();
    if (term.length < 2) return [];
    const like = `%${term.replace(/[%_]/g, '\\$&')}%`;
    const visible = await this.ledger.visibleProjectIds(u);
    const projRows = await this.db.select({ id: projects.id, title: projects.name, sub: projects.code }).from(projects)
      .where(and(or(ilike(projects.name, like), ilike(projects.code, like)), visible ? (visible.length ? inArray(projects.id, visible) : sql`false`) : undefined, inScope(projects.companyId, scope))).limit(6);
    type Hit = { type: 'project' | 'client' | 'contract' | 'bill' | 'payment'; id: string; title: string; sub: string | null; projectId?: string };
    const out: Hit[] = projRows.map((r) => ({ type: 'project' as const, ...r }));
    if (seesMoney(u.role)) {
      const [cl, ks, bs, ps] = await Promise.all([
        this.db.select({ id: clients.id, title: clients.name, sub: clients.taxId }).from(clients).where(and(or(ilike(clients.name, like), ilike(clients.taxId, like)), inScope(clients.companyId, scope))).limit(5),
        this.db.select({ id: contracts.id, title: contracts.name, sub: contracts.code }).from(contracts).where(and(or(ilike(contracts.name, like), ilike(contracts.code, like)), inScope(contracts.companyId, scope))).limit(5),
        this.db.select({ id: bills.id, title: bills.number, sub: bills.filingNumber, projectId: bills.projectId }).from(bills).innerJoin(projects, eq(projects.id, bills.projectId))
          .where(and(or(ilike(bills.number, like), ilike(bills.filingNumber, like)), inScope(projects.companyId, scope), visible ? (visible.length ? inArray(projects.id, visible) : sql`false`) : undefined)).limit(5),
        this.db.select({ id: payments.id, title: payments.reference, sub: payments.date, projectId: payments.projectId }).from(payments).innerJoin(projects, eq(projects.id, payments.projectId))
          .where(and(ilike(payments.reference, like), inScope(projects.companyId, scope), visible ? (visible.length ? inArray(projects.id, visible) : sql`false`) : undefined)).limit(5),
      ]);
      out.push(...cl.map((r) => ({ type: 'client' as const, ...r })), ...ks.map((r) => ({ type: 'contract' as const, ...r })),
        ...bs.map((r) => ({ type: 'bill' as const, ...r })), ...ps.map((r) => ({ type: 'payment' as const, ...r })));
    }
    const area = { project: 'projects', client: 'clients', contract: 'contracts', bill: 'billing', payment: 'payments' } as const;
    return out.filter((result) => canView(u, area[result.type]));
  }

  /** Audit trail of the companies in scope. With "all companies", group-level entries show too. */
  private auditQuery(scope: CompanyScope, f: { before?: string; entity?: string; q?: string }, limit: number) {
    const term = f.q?.trim();
    const like = term ? `%${term.replace(/[%_]/g, '\\$&')}%` : null;
    const entities = f.entity ? f.entity.split(',').filter((e) => /^[a-zA-Z]+$/.test(e)) : [];
    return this.db
      .select({ id: auditLog.id, at: auditLog.at, companyId: auditLog.companyId, action: auditLog.action, entity: auditLog.entity, entityId: auditLog.entityId, summary: auditLog.summary, changes: auditLog.changes, userName: users.name })
      .from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.userId))
      .where(and(
        f.before && /^\d+$/.test(f.before) ? lt(auditLog.id, Number(f.before)) : undefined,
        entities.length ? inArray(auditLog.entity, entities) : undefined,
        inScope(auditLog.companyId, scope),
        like ? or(ilike(auditLog.summary, like), ilike(users.name, like), ilike(auditLog.action, like)) : undefined,
      ))
      .orderBy(desc(auditLog.id))
      .limit(limit);
  }

  @Area('audit')
  @Get('audit')
  audit(@InScope() scope: CompanyScope, @Query('before') before?: string, @Query('entity') entity?: string, @Query('q') q?: string) {
    return this.auditQuery(scope, { before, entity, q }, 50);
  }

  @Area('audit')
  @Get('export/audit')
  async exportAudit(
    @InScope() scope: CompanyScope, @Query('lang') lang: Locale = 'es', @Query('entity') entity: string | undefined, @Query('q') q: string | undefined,
    @Res({ passthrough: true }) res: { setHeader(k: string, v: string): void },
  ) {
    const es = lang !== 'en';
    const rows = await this.auditQuery(scope, { entity, q }, 5000);
    const cos = await this.db.select({ id: companies.id, name: companies.shortName }).from(companies);
    const when = (d: Date) => new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' }).format(d);
    const head = es ? ['Fecha', 'Empresa', 'Usuario', 'Módulo', 'Acción', 'Registro', 'Detalle'] : ['Date', 'Company', 'User', 'Module', 'Action', 'Record', 'Detail'];
    return this.sendCsv(res, 'audit', lang, head, rows.map((r) => [when(r.at), cos.find((c) => c.id === r.companyId)?.name ?? (es ? 'Grupo' : 'Group'), r.userName, r.entity, r.action, r.summary, r.changes ? JSON.stringify(r.changes) : null]));
  }

  /* ---------- Excel (CSV) export ---------- */

  @Area('receivables')
  @Get('export/:kind')
  exportCsv(
    @CurrentUser() u: AuthUser,
    @InScope() scope: CompanyScope,
    @Param('kind') kind: string,
    @Query('lang') lang: Locale = 'es',
    @Query('currency') currency: Currency = 'COP',
    @Res({ passthrough: true }) res: { setHeader(k: string, v: string): void },
  ) {
    if (kind !== 'projects' && kind !== 'receivables' && kind !== 'payments' && kind !== 'expenses') throw notFound();
    if (!canView(u, kind === 'expenses' ? 'costs' : kind)) fail('forbidden');
    return this.csv(u, scope, kind, lang, currency, res);
  }

  private async csv(u: AuthUser, scope: CompanyScope, kind: string, lang: Locale, currency: Currency, res: { setHeader(k: string, v: string): void }) {
    const es = lang !== 'en';
    const cutoff = todayBogota();
    let head: string[] = [];
    let rows: (string | number | null)[][] = [];
    if (kind === 'projects') {
      const l = await this.ledger.load({ currency, companies: scope, projectIds: (await this.ledger.visibleProjectIds(u)) ?? undefined });
      head = es ? ['Código', 'Proyecto', 'Moneda', 'Valor', 'Recibido', 'Por cobrar', 'Vencido', 'Costos', 'Avance %', 'Riesgo', 'Estado'] : ['Code', 'Project', 'Currency', 'Value', 'Received', 'Receivable', 'Overdue', 'Costs', 'Progress %', 'Risk', 'Status'];
      rows = l.projectRows.map((p) => {
        const m = metrics({ projects: [p], instalments: l.instalments, payments: l.payments, expenses: l.expenses }, cutoff);
        return [p.code, p.name, p.currency, p.amount, m.received, m.receivable, m.overdue, m.cost, p.progress, p.risk, p.status];
      });
    } else if (kind === 'receivables') {
      const r = await this.receivables(scope, currency, cutoff);
      head = es ? ['Proyecto', 'Cliente', 'Cuota', 'Cuenta de cobro', 'Radicado', 'Moneda', 'Valor', 'Saldo', 'Vence', 'Días de atraso', 'Edad'] : ['Project', 'Client', 'Instalment', 'Collection invoice', 'Filing number', 'Currency', 'Value', 'Balance', 'Due', 'Days late', 'Age'];
      const age: Record<string, [string, string]> = { CURRENT: ['Al día', 'Current'], D1_30: ['1-30', '1-30'], D31_60: ['31-60', '31-60'], D61_90: ['61-90', '61-90'], D90_PLUS: ['Más de 90', 'Over 90'] };
      rows = r.rows.map((x) => [x.projectName, x.clientName, x.name, x.billNumber, x.filingNumber, x.currency, x.amount, x.balance, x.dueDate, x.daysLate, age[x.bucket]?.[es ? 0 : 1] ?? x.bucket]);
    } else if (kind === 'payments') {
      const ps = await this.db.select({ p: payments, project: projects.name, cur: projects.currency }).from(payments).innerJoin(projects, eq(projects.id, payments.projectId)).where(inScope(projects.companyId, scope)).orderBy(desc(payments.date));
      head = es ? ['Fecha', 'Proyecto', 'Tipo', 'Moneda', 'Recibido', 'Retefuente', 'ReteICA', 'ReteIVA', 'Total aplicado', 'Referencia', 'Método', 'Estado', 'Fecha de reverso', 'Motivo de reverso'] : ['Date', 'Project', 'Type', 'Currency', 'Received', 'Retefuente', 'ReteICA', 'ReteIVA', 'Total applied', 'Reference', 'Method', 'Status', 'Reversal date', 'Reversal reason'];
      rows = ps.map(({ p, project, cur }) => [p.date, project, p.direction, cur, p.amount, p.retefuente, p.reteica, p.reteiva, (Number(p.amount) + Number(p.withholding)).toFixed(2), p.reference, p.method, p.status, p.reversalDate, p.reversalReason]);
    } else {
      const ex = await this.db.select({ e: expenses, project: projects.name, cur: projects.currency }).from(expenses).innerJoin(projects, eq(projects.id, expenses.projectId)).where(inScope(projects.companyId, scope)).orderBy(desc(expenses.date));
      head = es ? ['Fecha', 'Proyecto', 'Categoría', 'Descripción', 'Beneficiario', 'Moneda', 'Valor', 'Estado'] : ['Date', 'Project', 'Category', 'Description', 'Payee', 'Currency', 'Amount', 'Status'];
      rows = ex.map(({ e, project, cur }) => [e.date, project, e.category, e.description, e.payee, cur, e.amount, e.status]);
    }
    return this.sendCsv(res, kind, lang, head, rows);
  }

  private sendCsv(res: CsvRes, kind: string, lang: Locale, head: string[], rows: Cell[][]) {
    return csvFile(res, kind, lang, head, rows, todayBogota());
  }
}

@Module({ controllers: [InsightsController] })
export class InsightsModule {}

