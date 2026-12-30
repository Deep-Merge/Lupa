import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, inArray, ne, notInArray } from 'drizzle-orm';
import {
  D, addDays, balance, canView, commitmentState, daysBetween, instalmentState, licenceExpiring, licenceState, ruleDays, seesMoney, ticketOverdue,
  type AlertEvent, type AlertRule, type CompanyScope, type Currency,
} from '@lupa/core';
import { alertRules, bills, commitments, documents, licences, notificationReads, orders, tasks, tickets } from '../db/schema.js';
import type { AuthUser, Db } from './common.js';
import { LedgerService } from './ledger.js';
import { withSettlement } from './orders.js';

export type AlertKind =
  | 'overdue' | 'dueSoon' | 'toBill' | 'billObserved' | 'missingDoc'
  | 'taskOverdue' | 'taskDueSoon' | 'ticketOverdue'
  | 'licenceExpired' | 'licenceExpiring'
  | 'orderPending' | 'commitmentBroken';

export interface Alert {
  /** Stable id of the alert (kind:record): what read state is saved against. */
  key: string;
  kind: AlertKind;
  /** The rule event that raises it; documents have none and always show. */
  event: AlertEvent | null;
  severity: 'high' | 'medium' | 'low';
  projectId: string;
  projectName: string;
  companyId: string | null;
  refId: string;
  label: string;
  date: string | null;
  amount?: string;
  currency?: Currency;
  days?: number;
  /** Where the alert opens. */
  href: string;
}

const RANK = { high: 0, medium: 1, low: 2 };

/**
 * Alerts are computed live from the data at the cut-off, through the global alert rules, so they are never stale.
 * Read state is stored per user against each alert's key.
 */
@Injectable()
export class AlertsService {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly ledger: LedgerService) {}

  async rules(): Promise<AlertRule[]> {
    return this.db.select().from(alertRules);
  }

  async build(u: AuthUser, scope: CompanyScope, cutoff: string): Promise<Alert[]> {
    if (!canView(u, 'notifications')) return [];
    const rules = await this.rules();
    const days = (e: AlertEvent) => ruleDays(rules, e);
    const visible = await this.ledger.visibleProjectIds(u);
    const l = await this.ledger.load({ projectIds: visible ?? undefined, companies: scope });
    const proj = new Map(l.projectRows.map((p) => [p.id, p]));
    const ids = l.projectRows.map((p) => p.id);
    const out: Alert[] = [];
    const push = (a: Omit<Alert, 'key' | 'projectName' | 'companyId'>) => {
      const p = proj.get(a.projectId);
      out.push({ ...a, key: `${a.kind}:${a.refId}`, projectName: p?.name ?? '', companyId: p?.companyId ?? null });
    };
    if (!ids.length) return out;
    const cur = (id: string) => proj.get(id)?.currency;

    // Receivables: overdue and due-soon bills, bills to issue, observed bills.
    const rec = days('RECEIVABLES');
    if (seesMoney(u.role) && canView(u, 'billing') && rec !== null) {
      const live = await this.db.select({ id: bills.id, instalmentId: bills.instalmentId, number: bills.number, status: bills.status, projectId: bills.projectId, filedAt: bills.filedAt })
        .from(bills).where(and(inArray(bills.projectId, ids), ne(bills.status, 'CANCELLED')));
      const billOf = (instalmentId: string) => live.find((b) => b.instalmentId === instalmentId);
      for (const i of l.instalments) {
        if (!i.issueDate || !i.dueDate) continue;
        const st = instalmentState(i, l.payments, cutoff);
        const bal = balance(i, l.payments, cutoff).toFixed(2);
        const b = billOf(i.id);
        const href = b ? `/billing?open=${b.id}` : '/billing?tab=PLANNED';
        const label = b ? `${b.number} · ${i.name}` : i.name;
        if (st === 'OVERDUE') push({ kind: 'overdue', event: 'RECEIVABLES', severity: 'high', projectId: i.projectId, refId: i.id, label, date: i.dueDate, amount: bal, currency: cur(i.projectId), days: daysBetween(i.dueDate, cutoff), href });
        else if ((st === 'ISSUED' || st === 'PARTIAL') && rec > 0 && i.dueDate <= addDays(cutoff, rec)) push({ kind: 'dueSoon', event: 'RECEIVABLES', severity: 'medium', projectId: i.projectId, refId: i.id, label, date: i.dueDate, amount: bal, currency: cur(i.projectId), days: daysBetween(cutoff, i.dueDate), href });
        else if (i.status === 'PLANNED' && i.issueDate <= addDays(cutoff, Math.max(7, rec))) push({ kind: 'toBill', event: 'RECEIVABLES', severity: 'low', projectId: i.projectId, refId: i.id, label: i.name, date: i.issueDate, amount: i.amount, currency: cur(i.projectId), href });
      }
      for (const b of live.filter((x) => x.status === 'OBSERVED')) push({ kind: 'billObserved', event: 'RECEIVABLES', severity: 'high', projectId: b.projectId, refId: b.id, label: b.number, date: b.filedAt, href: `/billing?open=${b.id}` });
    }

    // Commitments: broken payment promises.
    if (seesMoney(u.role) && canView(u, 'billing') && days('COMMITMENTS') !== null) {
      const cs = await this.db.select().from(commitments).where(and(inArray(commitments.projectId, ids), inArray(commitments.status, ['PENDING', 'BROKEN'])));
      for (const c of cs) {
        if (commitmentState(c, cutoff) !== 'BROKEN') continue;
        push({ kind: 'commitmentBroken', event: 'COMMITMENTS', severity: 'high', projectId: c.projectId, refId: c.id, label: c.notes?.slice(0, 80) || c.promisedDate, date: c.promisedDate, amount: c.amount, currency: cur(c.projectId), days: daysBetween(c.promisedDate, cutoff), href: `/billing?open=${c.billId}` });
      }
    }

    // Tasks and tickets: overdue, and due within the rule's days. Collaborators see their own tasks only.
    const tk = days('TASKS');
    if (tk !== null && canView(u, 'tasks')) {
      const ts = await this.db.select().from(tasks).where(and(inArray(tasks.projectId, ids), notInArray(tasks.status, ['DONE', 'CANCELLED'])));
      for (const t of ts) {
        if (!t.dueDate || (u.role === 'COLLABORATOR' && t.ownerId !== u.id)) continue;
        const href = `/projects/${t.projectId}?tab=activities`;
        if (t.dueDate < cutoff) push({ kind: 'taskOverdue', event: 'TASKS', severity: t.priority === 'CRITICAL' || t.priority === 'HIGH' ? 'high' : 'medium', projectId: t.projectId, refId: t.id, label: t.title, date: t.dueDate, days: daysBetween(t.dueDate, cutoff), href });
        else if (tk > 0 && t.dueDate <= addDays(cutoff, tk)) push({ kind: 'taskDueSoon', event: 'TASKS', severity: 'low', projectId: t.projectId, refId: t.id, label: t.title, date: t.dueDate, days: daysBetween(cutoff, t.dueDate), href });
      }
    }
    if (tk !== null && canView(u, 'support')) {
      const ks = await this.db.select().from(tickets).where(and(inArray(tickets.projectId, ids), notInArray(tickets.status, ['RESOLVED', 'CLOSED'])));
      for (const k of ks) {
        if (ticketOverdue(k, cutoff)) push({ kind: 'ticketOverdue', event: 'TASKS', severity: k.priority === 'CRITICAL' || k.priority === 'HIGH' ? 'high' : 'medium', projectId: k.projectId, refId: k.id, label: `${k.number} · ${k.subject}`, date: k.targetDate, days: daysBetween(k.targetDate!, cutoff), href: `/support?open=${k.id}` });
      }
    }

    // Licences: expired, and ending within the rule's days.
    const lc = days('LICENCES');
    if (lc !== null && canView(u, 'licences')) {
      const ls = await this.db.select().from(licences).where(and(inArray(licences.projectId, ids), inArray(licences.status, ['ACTIVE'])));
      for (const x of ls) {
        const href = `/licences?open=${x.id}`;
        const money = seesMoney(u.role) ? { amount: x.price, currency: x.currency } : {};
        if (licenceState(x, cutoff) === 'EXPIRED') push({ kind: 'licenceExpired', event: 'LICENCES', severity: 'high', projectId: x.projectId, refId: x.id, label: x.product, date: x.endDate, days: daysBetween(x.endDate, cutoff), href, ...money });
        else if (licenceExpiring(x, cutoff, lc)) push({ kind: 'licenceExpiring', event: 'LICENCES', severity: daysBetween(cutoff, x.endDate) <= 30 ? 'medium' : 'low', projectId: x.projectId, refId: x.id, label: x.product, date: x.endDate, days: daysBetween(cutoff, x.endDate), href, ...money });
      }
    }

    // Orders waiting for approval for at least the rule's days.
    const od = days('ORDERS');
    if (od !== null && canView(u, 'orders')) {
      const os = await withSettlement(this.db, await this.db.select().from(orders).where(and(inArray(orders.projectId, ids), eq(orders.status, 'REQUESTED'))));
      for (const o of os) {
        if (daysBetween(o.requestDate, cutoff) < od || o.requestDate > cutoff) continue;
        push({ kind: 'orderPending', event: 'ORDERS', severity: 'medium', projectId: o.projectId, refId: o.id, label: `${o.number} · ${o.concept}`, date: o.requestDate, days: daysBetween(o.requestDate, cutoff), href: `/orders?open=${o.id}`, ...(seesMoney(u.role) ? { amount: D(o.amount).toFixed(2), currency: cur(o.projectId) } : {}) });
      }
    }

    // Required documents without a file: no rule, always shown.
    const missing = canView(u, 'documents') && canView(u, 'projects')
      ? await this.db.select().from(documents).where(and(inArray(documents.projectId, ids), eq(documents.required, true), eq(documents.currentVersion, 0))) : [];
    for (const d of missing) if (d.projectId) push({ kind: 'missingDoc', event: null, severity: d.dueDate && d.dueDate < cutoff ? 'high' : 'medium', projectId: d.projectId, refId: d.id, label: d.name, date: d.dueDate, href: `/projects/${d.projectId}?tab=documents` });

    return out.sort((a, b) => RANK[a.severity] - RANK[b.severity] || (a.date ?? '').localeCompare(b.date ?? ''));
  }

  /** Alerts with this user's read state. */
  async forUser(u: AuthUser, scope: CompanyScope, cutoff: string) {
    const [all, reads] = await Promise.all([
      this.build(u, scope, cutoff),
      this.db.select().from(notificationReads).where(eq(notificationReads.userId, u.id)),
    ]);
    const read = new Map(reads.map((r) => [r.key, r.readAt]));
    return all.map((a) => ({ ...a, read: read.has(a.key), readAt: read.get(a.key) ?? null }));
  }
}
