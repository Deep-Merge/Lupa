import { Controller, Get, Module, Param, Query, Res, StreamableFile } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, desc, eq, ilike, inArray, lt, or, sql } from 'drizzle-orm';
import {
  commitmentState, agingBucket, balance, daysBetween, instalmentState, metrics, monthlyFlow, seesMoney, type CompanyScope, type Currency, type Locale,
} from '@lupa/core';
import { auditLog, bills, clients, commitments, companies, contracts, documents, expenses, payments, projects, users } from '../db/schema.js';
import { Area, InScope, type AuthUser, type Db, inScope, notFound, todayBogota } from '../common/common.js';
import { LedgerService, hideMoney } from '../common/ledger.js';

const addDays = (d: string, n: number) => {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

export interface Alert {
  kind: 'overdue' | 'dueSoon' | 'toBill' | 'missingDoc' | 'billObserved';
  severity: 'high' | 'medium' | 'low';
  projectId: string;
  projectName: string;
  refId: string;
  label: string;
  date: string | null;
  amount?: string;
  currency?: Currency;
  days?: number;
}

@Controller()
export class InsightsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly ledger: LedgerService) {}

  /** Alerts are computed live from the data, so they are never stale. */
  async alerts(u: AuthUser, scope: CompanyScope, cutoff: string): Promise<Alert[]> {
    const visible = await this.ledger.visibleProjectIds(u);
    const l = await this.ledger.load({ projectIds: visible ?? undefined, companies: scope });
    const name = (id: string) => l.projectRows.find((p) => p.id === id)?.name ?? '';
    const cur = (id: string) => l.projectRows.find((p) => p.id === id)?.currency;
    const out: Alert[] = [];
    if (seesMoney(u.role)) {
      for (const i of l.instalments) {
        const st = instalmentState(i, l.payments, cutoff);
        const bal = balance(i, l.payments, cutoff).toFixed(2);
        if (st === 'OVERDUE') out.push({ kind: 'overdue', severity: 'high', projectId: i.projectId, projectName: name(i.projectId), refId: i.id, label: i.name, date: i.dueDate, amount: bal, currency: cur(i.projectId), days: daysBetween(i.dueDate, cutoff) });
        else if ((st === 'ISSUED' || st === 'PARTIAL') && i.dueDate <= addDays(cutoff, 15)) out.push({ kind: 'dueSoon', severity: 'medium', projectId: i.projectId, projectName: name(i.projectId), refId: i.id, label: i.name, date: i.dueDate, amount: bal, currency: cur(i.projectId), days: daysBetween(cutoff, i.dueDate) });
        else if (i.status === 'PLANNED' && i.issueDate <= addDays(cutoff, 7)) out.push({ kind: 'toBill', severity: 'low', projectId: i.projectId, projectName: name(i.projectId), refId: i.id, label: i.name, date: i.issueDate, amount: i.amount, currency: cur(i.projectId) });
      }
      const ids = l.projectRows.map((p) => p.id);
      if (ids.length) {
        const observed = await this.db.select().from(bills).where(and(inArray(bills.projectId, ids), eq(bills.status, 'OBSERVED')));
        for (const b of observed) out.push({ kind: 'billObserved', severity: 'high', projectId: b.projectId, projectName: name(b.projectId), refId: b.id, label: b.number, date: b.filedAt });
      }
    }
    const ids = l.projectRows.map((p) => p.id);
    if (ids.length) {
      const missing = await this.db.select().from(documents).where(and(inArray(documents.projectId, ids), eq(documents.required, true), eq(documents.currentVersion, 0)));
      for (const d of missing) out.push({ kind: 'missingDoc', severity: d.dueDate && d.dueDate < cutoff ? 'high' : 'medium', projectId: d.projectId, projectName: name(d.projectId), refId: d.id, label: d.name, date: d.dueDate });
    }
    const rank = { high: 0, medium: 1, low: 2 };
    return out.sort((a, b) => rank[a.severity] - rank[b.severity] || (a.date ?? '').localeCompare(b.date ?? ''));
  }

  @Area('dashboard')
  @Get('dashboard')
  async dashboard(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('currency') currency: Currency = 'COP', @Query('cutoff') cutoffQ?: string, @Query('clientId') clientId?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const visible = await this.ledger.visibleProjectIds(u);
    const l = await this.ledger.load({ currency, clientId: clientId || undefined, projectIds: visible ?? undefined, companies: scope });
    const names = await this.db.select({ id: clients.id, name: clients.name }).from(clients).where(inScope(clients.companyId, scope));
    const projectsOut = l.projectRows
      .filter((p) => p.status !== 'CLOSED')
      .map((p) => {
        const m = metrics({ projects: [p], instalments: l.instalments, payments: l.payments, expenses: l.expenses }, cutoff);
        return hideMoney({
          id: p.id, companyId: p.companyId, code: p.code, name: p.name, clientName: names.find((c) => c.id === p.clientId)?.name ?? '', progress: p.progress, risk: p.risk, status: p.status,
          amount: p.amount, received: m.received, receivable: m.receivable, overdue: m.overdue,
          collected: Number(p.amount) > 0 ? Math.round((Number(m.applied) / Number(p.amount)) * 100) : 0,
        }, u);
      })
      .sort((a, b) => Number(b.amount ?? 0) - Number(a.amount ?? 0));

    const upcoming = seesMoney(u.role)
      ? l.instalments
          .filter((i) => i.status !== 'CANCELLED' && ['ISSUED', 'PARTIAL', 'PLANNED', 'OVERDUE'].includes(instalmentState(i, l.payments, cutoff)))
          .map((i) => ({ id: i.id, name: i.name, projectId: i.projectId, projectName: l.projectRows.find((p) => p.id === i.projectId)?.name ?? '', dueDate: i.dueDate, state: instalmentState(i, l.payments, cutoff), balance: balance(i, l.payments, cutoff).toFixed(2) }))
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
          .slice(0, 6)
      : [];

    const counts = { USD: 0, COP: 0 } as Record<Currency, number>;
    const allRows = await this.ledger.load({ projectIds: visible ?? undefined, companies: scope });
    for (const p of allRows.projectRows) counts[p.currency]++;

    // "All companies": one consolidated row per company, in the selected currency.
    const byCompany = seesMoney(u.role) && (scope === null || scope.length > 1)
      ? (await this.db.select({ id: companies.id, name: companies.name, shortName: companies.shortName }).from(companies).orderBy(companies.name))
          .map((c) => {
            const ps = l.projectRows.filter((p) => p.companyId === c.id);
            const m = metrics({ projects: ps, instalments: l.instalments, payments: l.payments, expenses: l.expenses }, cutoff);
            return { ...c, projects: ps.filter((p) => p.status !== 'CLOSED').length, contracted: m.contracted, received: m.received, receivable: m.receivable, overdue: m.overdue };
          })
      : [];

    return {
      currency, cutoff, clientId: clientId ?? null,
      currencies: counts,
      metrics: seesMoney(u.role) ? metrics(l, cutoff) : null,
      flow: seesMoney(u.role) ? monthlyFlow(l, cutoff, 6) : [],
      projects: projectsOut,
      upcoming,
      byCompany,
      alerts: (await this.alerts(u, scope, cutoff)).slice(0, 8),
    };
  }

  @Area('dashboard')
  @Get('alerts')
  list(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('cutoff') cutoffQ?: string) {
    return this.alerts(u, scope, cutoffQ ?? todayBogota());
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
      .filter((i) => i.status === 'ISSUED' && i.issueDate <= cutoff)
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
      .sort((a, b) => a.issueDate.localeCompare(b.issueDate));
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
    return out;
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
    if (!['projects', 'receivables', 'payments', 'expenses'].includes(kind)) throw notFound();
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

  /** UTF-8 with BOM; ';' for Spanish Excel. Formula injection guard: cells starting with = + - @ get a leading '. */
  private sendCsv(res: { setHeader(k: string, v: string): void }, kind: string, lang: Locale, head: string[], rows: (string | number | null)[][]) {
    const es = lang !== 'en';
    const cutoff = todayBogota();
    const cell = (v: string | number | null) => {
      let s = v == null ? '' : String(v);
      if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return /[";\n,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const sep = es ? ';' : ',';
    const body = '﻿' + [head, ...rows].map((r) => r.map(cell).join(sep)).join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="lupa-${kind}-${cutoff}.csv"`);
    return new StreamableFile(Buffer.from(body, 'utf8'));
  }
}

@Module({ controllers: [InsightsController] })
export class InsightsModule {}

