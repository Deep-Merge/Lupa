import { Controller, Get, Module, Param, Query, Res, StreamableFile } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, desc, eq, ilike, inArray, lt, or, sql } from 'drizzle-orm';
import {
  agingBucket, balance, daysBetween, instalmentState, metrics, monthlyFlow, seesMoney, type Currency, type Locale,
} from '@lupa/core';
import { auditLog, bills, clients, contracts, documents, expenses, payments, projects, users } from '../db/schema.js';
import { Area, type AuthUser, type Db, notFound, todayBogota } from '../common/common.js';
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
  async alerts(u: AuthUser, cutoff: string): Promise<Alert[]> {
    const visible = await this.ledger.visibleProjectIds(u);
    const l = await this.ledger.load({ projectIds: visible ?? undefined });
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
  async dashboard(@CurrentUser() u: AuthUser, @Query('currency') currency: Currency = 'COP', @Query('cutoff') cutoffQ?: string, @Query('clientId') clientId?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const visible = await this.ledger.visibleProjectIds(u);
    const l = await this.ledger.load({ currency, clientId: clientId || undefined, projectIds: visible ?? undefined });
    const names = await this.db.select({ id: clients.id, name: clients.name }).from(clients);
    const projectsOut = l.projectRows
      .filter((p) => p.status !== 'CLOSED')
      .map((p) => {
        const m = metrics({ projects: [p], instalments: l.instalments, payments: l.payments, expenses: l.expenses }, cutoff);
        return hideMoney({
          id: p.id, code: p.code, name: p.name, clientName: names.find((c) => c.id === p.clientId)?.name ?? '', progress: p.progress, risk: p.risk, status: p.status,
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
    const allRows = await this.ledger.load({ projectIds: visible ?? undefined });
    for (const p of allRows.projectRows) counts[p.currency]++;

    return {
      currency, cutoff, clientId: clientId ?? null,
      currencies: counts,
      metrics: seesMoney(u.role) ? metrics(l, cutoff) : null,
      flow: seesMoney(u.role) ? monthlyFlow(l, cutoff, 6) : [],
      projects: projectsOut,
      upcoming,
      alerts: (await this.alerts(u, cutoff)).slice(0, 8),
    };
  }

  @Area('dashboard')
  @Get('alerts')
  list(@CurrentUser() u: AuthUser, @Query('cutoff') cutoffQ?: string) {
    return this.alerts(u, cutoffQ ?? todayBogota());
  }

  @Area('receivables')
  @Get('receivables')
  async receivables(@Query('currency') currency: Currency = 'COP', @Query('cutoff') cutoffQ?: string, @Query('clientId') clientId?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const l = await this.ledger.load({ currency, clientId: clientId || undefined });
    const names = await this.db.select({ id: clients.id, name: clients.name }).from(clients);
    const billRows = await this.db.select({ instalmentId: bills.instalmentId, number: bills.number, status: bills.status, filingNumber: bills.filingNumber }).from(bills);
    const m = metrics(l, cutoff);
    const rows = l.instalments
      .filter((i) => i.status === 'ISSUED' && i.issueDate <= cutoff)
      .map((i) => {
        const p = l.projectRows.find((x) => x.id === i.projectId)!;
        const bal = balance(i, l.payments, cutoff);
        const bill = billRows.find((b) => b.instalmentId === i.id && b.status !== 'CANCELLED');
        return {
          id: i.id, name: i.name, projectId: p.id, projectName: p.name, projectCode: p.code, clientName: names.find((c) => c.id === p.clientId)?.name ?? '',
          amount: i.amount, balance: bal.toFixed(2), issueDate: i.issueDate, dueDate: i.dueDate,
          daysLate: Math.max(0, daysBetween(i.dueDate, cutoff)), bucket: agingBucket(i.dueDate, cutoff), state: instalmentState(i, l.payments, cutoff),
          billNumber: bill?.number ?? null, billStatus: bill?.status ?? null, filingNumber: bill?.filingNumber ?? null,
        };
      })
      .filter((r) => Number(r.balance) > 0)
      .sort((a, b) => b.daysLate - a.daysLate || a.dueDate.localeCompare(b.dueDate));
    const toBill = l.instalments
      .filter((i) => i.status === 'PLANNED')
      .map((i) => ({ id: i.id, name: i.name, projectId: i.projectId, projectName: l.projectRows.find((p) => p.id === i.projectId)?.name ?? '', amount: i.amount, issueDate: i.issueDate, dueDate: i.dueDate }))
      .sort((a, b) => a.issueDate.localeCompare(b.issueDate));
    return { currency, cutoff, summary: { receivable: m.receivable, overdue: m.overdue, current: m.current, toBill: m.toBill, aging: m.aging }, rows, toBill };
  }

  @Get('search')
  async search(@CurrentUser() u: AuthUser, @Query('q') q = '') {
    const term = q.trim();
    if (term.length < 2) return [];
    const like = `%${term.replace(/[%_]/g, '\\$&')}%`;
    const visible = await this.ledger.visibleProjectIds(u);
    const projRows = await this.db.select({ id: projects.id, title: projects.name, sub: projects.code }).from(projects)
      .where(and(or(ilike(projects.name, like), ilike(projects.code, like)), visible ? (visible.length ? inArray(projects.id, visible) : sql`false`) : undefined)).limit(6);
    type Hit = { type: 'project' | 'client' | 'contract' | 'bill' | 'payment'; id: string; title: string; sub: string | null; projectId?: string };
    const out: Hit[] = projRows.map((r) => ({ type: 'project' as const, ...r }));
    if (seesMoney(u.role)) {
      const [cl, ks, bs, ps] = await Promise.all([
        this.db.select({ id: clients.id, title: clients.name, sub: clients.taxId }).from(clients).where(or(ilike(clients.name, like), ilike(clients.taxId, like))).limit(5),
        this.db.select({ id: contracts.id, title: contracts.name, sub: contracts.code }).from(contracts).where(or(ilike(contracts.name, like), ilike(contracts.code, like))).limit(5),
        this.db.select({ id: bills.id, title: bills.number, sub: bills.filingNumber, projectId: bills.projectId }).from(bills).where(or(ilike(bills.number, like), ilike(bills.filingNumber, like))).limit(5),
        this.db.select({ id: payments.id, title: payments.reference, sub: payments.date, projectId: payments.projectId }).from(payments).where(ilike(payments.reference, like)).limit(5),
      ]);
      out.push(...cl.map((r) => ({ type: 'client' as const, ...r })), ...ks.map((r) => ({ type: 'contract' as const, ...r })),
        ...bs.map((r) => ({ type: 'bill' as const, ...r })), ...ps.map((r) => ({ type: 'payment' as const, ...r })));
    }
    return out;
  }

  @Area('audit')
  @Get('audit')
  async audit(@Query('before') before?: string, @Query('entity') entity?: string) {
    return this.db
      .select({ id: auditLog.id, at: auditLog.at, action: auditLog.action, entity: auditLog.entity, entityId: auditLog.entityId, summary: auditLog.summary, userName: users.name })
      .from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.userId))
      .where(and(before ? lt(auditLog.id, Number(before)) : undefined, entity ? eq(auditLog.entity, entity) : undefined))
      .orderBy(desc(auditLog.id))
      .limit(50);
  }

  /* ---------- Excel (CSV) export ---------- */

  @Area('receivables')
  @Get('export/:kind')
  exportCsv(
    @CurrentUser() u: AuthUser,
    @Param('kind') kind: string,
    @Query('lang') lang: Locale = 'es',
    @Query('currency') currency: Currency = 'COP',
    @Res({ passthrough: true }) res: { setHeader(k: string, v: string): void },
  ) {
    if (!['projects', 'receivables', 'payments', 'expenses'].includes(kind)) throw notFound();
    return this.csv(u, kind, lang, currency, res);
  }

  private async csv(_u: AuthUser, kind: string, lang: Locale, currency: Currency, res: { setHeader(k: string, v: string): void }) {
    const es = lang !== 'en';
    const cutoff = todayBogota();
    let head: string[] = [];
    let rows: (string | number | null)[][] = [];
    if (kind === 'projects') {
      const l = await this.ledger.load({ currency });
      head = es ? ['Código', 'Proyecto', 'Moneda', 'Valor', 'Recibido', 'Por cobrar', 'Vencido', 'Costos', 'Avance %', 'Riesgo', 'Estado'] : ['Code', 'Project', 'Currency', 'Value', 'Received', 'Receivable', 'Overdue', 'Costs', 'Progress %', 'Risk', 'Status'];
      rows = l.projectRows.map((p) => {
        const m = metrics({ projects: [p], instalments: l.instalments, payments: l.payments, expenses: l.expenses }, cutoff);
        return [p.code, p.name, p.currency, p.amount, m.received, m.receivable, m.overdue, m.cost, p.progress, p.risk, p.status];
      });
    } else if (kind === 'receivables') {
      const r = await this.receivables(currency, cutoff);
      head = es ? ['Proyecto', 'Cliente', 'Cuota', 'Cuenta de cobro', 'Radicado', 'Valor', 'Saldo', 'Vence', 'Días de atraso'] : ['Project', 'Client', 'Instalment', 'Collection invoice', 'Filing number', 'Value', 'Balance', 'Due', 'Days late'];
      rows = r.rows.map((x) => [x.projectName, x.clientName, x.name, x.billNumber, x.filingNumber, x.amount, x.balance, x.dueDate, x.daysLate]);
    } else if (kind === 'payments') {
      const ps = await this.db.select({ p: payments, project: projects.name, cur: projects.currency }).from(payments).innerJoin(projects, eq(projects.id, payments.projectId)).orderBy(desc(payments.date));
      head = es ? ['Fecha', 'Proyecto', 'Tipo', 'Moneda', 'Valor', 'Retención', 'Referencia', 'Estado', 'Motivo de reverso'] : ['Date', 'Project', 'Type', 'Currency', 'Amount', 'Withholding', 'Reference', 'Status', 'Reversal reason'];
      rows = ps.map(({ p, project, cur }) => [p.date, project, p.direction, cur, p.amount, p.withholding, p.reference, p.status, p.reversalReason]);
    } else {
      const ex = await this.db.select({ e: expenses, project: projects.name, cur: projects.currency }).from(expenses).innerJoin(projects, eq(projects.id, expenses.projectId)).orderBy(desc(expenses.date));
      head = es ? ['Fecha', 'Proyecto', 'Categoría', 'Descripción', 'Beneficiario', 'Moneda', 'Valor', 'Estado'] : ['Date', 'Project', 'Category', 'Description', 'Payee', 'Currency', 'Amount', 'Status'];
      rows = ex.map(({ e, project, cur }) => [e.date, project, e.category, e.description, e.payee, cur, e.amount, e.status]);
    }
    // Excel formula-injection guard: cells starting with = + - @ are prefixed with '.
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

