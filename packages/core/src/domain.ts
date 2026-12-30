import { Decimal } from 'decimal.js';
import { D, sum, type Amount, type Currency } from './money.js';

/** Dates are plain calendar days, 'YYYY-MM-DD', compared as strings. Bogotá has no DST. */
export type Day = string;

export type InstalmentStatus = 'PLANNED' | 'ISSUED' | 'CANCELLED';
/** Status shown to people; computed, never stored. */
export type InstalmentState = 'PLANNED' | 'ISSUED' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'CANCELLED';

export type PaymentStatus = 'RECORDED' | 'CONFIRMED' | 'RECONCILED' | 'REVERSED';
export type Direction = 'IN' | 'OUT';

export interface Project {
  id: string;
  clientId: string;
  contractId?: string | null;
  currency: Currency;
  amount: Amount; // value assigned from the contract
  costBudget: Amount;
}

export interface Instalment {
  id: string;
  projectId: string;
  amount: Amount;
  // A planned amount may precede the agreement on the dates of its invoice.
  issueDate: Day | null;
  dueDate: Day | null;
  status: InstalmentStatus;
}

export interface Payment {
  id: string;
  projectId: string;
  direction: Direction;
  instalmentId?: string | null;
  amount: Amount; // cash that actually moved
  withholding: Amount; // retención: settles debt, never cash
  date: Day;
  reference: string;
  status: PaymentStatus;
  /** Set when reversed: the payment counted until this day if it had been confirmed. */
  reversalDate?: Day | null;
  originalStatus?: PaymentStatus | null;
}

export interface Expense {
  id: string;
  projectId: string;
  amount: Amount;
  date: Day;
  status: ExpenseStatus;
  reversalDate?: Day | null;
}

export type ExpenseStatus = 'PENDING' | 'PAID' | 'REVERSED';

/** Effective cost at a cut-off: paid and dated on or before it; a reversal counts from its own date. */
export function effectiveCost(e: Pick<Expense, 'status' | 'date' | 'reversalDate'>, cutoff: Day): boolean {
  if (e.date > cutoff) return false;
  if (e.status === 'PAID') return true;
  return e.status === 'REVERSED' && !!e.reversalDate && e.reversalDate > cutoff;
}

/** Only confirmed or reconciled payments count. Recorded ones wait; reversed ones never count. */
export const counts = (p: Pick<Payment, 'status'>) => p.status === 'CONFIRMED' || p.status === 'RECONCILED';

/**
 * Effective at a cut-off: confirmed or reconciled and dated on or before it. A reversed payment
 * that had been confirmed still counts at cut-offs before its reversal date, so past figures stay put.
 */
export function effective(p: Pick<Payment, 'status' | 'date' | 'reversalDate' | 'originalStatus'>, cutoff: Day): boolean {
  if (p.date > cutoff) return false;
  if (counts(p)) return true;
  return p.status === 'REVERSED' && !!p.originalStatus && counts({ status: p.originalStatus }) && !!p.reversalDate && p.reversalDate > cutoff;
}

/** What has been settled on an instalment: cash received plus withholding. */
export function credits(i: Instalment, payments: readonly Payment[], cutoff: Day): Decimal {
  return sum(
    payments.filter((p) => p.instalmentId === i.id && p.direction === 'IN' && effective(p, cutoff)),
    (p) => D(p.amount).plus(D(p.withholding)),
  );
}

export function balance(i: Instalment, payments: readonly Payment[], cutoff: Day): Decimal {
  return Decimal.max(0, D(i.amount).minus(credits(i, payments, cutoff)));
}

export function isIssued<T extends Instalment>(i: T, cutoff: Day): i is T & { status: 'ISSUED'; issueDate: Day; dueDate: Day } {
  return i.status === 'ISSUED' && i.issueDate !== null && i.dueDate !== null && i.issueDate <= cutoff;
}

export function instalmentState(i: Instalment, payments: readonly Payment[], cutoff: Day): InstalmentState {
  if (i.status === 'CANCELLED') return 'CANCELLED';
  if (!isIssued(i, cutoff)) return 'PLANNED';
  if (balance(i, payments, cutoff).lte(0)) return 'PAID';
  if (i.dueDate < cutoff) return 'OVERDUE';
  if (credits(i, payments, cutoff).gt(0)) return 'PARTIAL';
  return 'ISSUED';
}

/** Whole days between two calendar days (b - a). */
export function daysBetween(a: Day, b: Day): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);
}

export const AGING_BUCKETS = ['CURRENT', 'D1_30', 'D31_60', 'D61_90', 'D90_PLUS'] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];

export function agingBucket(dueDate: Day, cutoff: Day): AgingBucket {
  const late = daysBetween(dueDate, cutoff);
  if (late <= 0) return 'CURRENT';
  if (late <= 30) return 'D1_30';
  if (late <= 60) return 'D31_60';
  if (late <= 90) return 'D61_90';
  return 'D90_PLUS';
}

export interface Ledger {
  projects: readonly Project[];
  instalments: readonly Instalment[];
  payments: readonly Payment[];
  expenses: readonly Expense[];
}

export interface Metrics {
  contracted: string;
  received: string;
  withholding: string;
  billed: string;
  applied: string;
  receivable: string;
  overdue: string;
  current: string;
  toBill: string;
  cost: string;
  paidOut: string;
  costBudget: string;
  contractBalance: string;
  cash: string;
  aging: Record<AgingBucket, string>;
}

/**
 * Dashboard figures for one currency at a cut-off date.
 * Callers pass projects of a single currency; mixing is refused.
 */
export function metrics(l: Ledger, cutoff: Day): Metrics {
  const cur = new Set(l.projects.map((p) => p.currency));
  if (cur.size > 1) throw new Error('metrics: projects mix currencies');
  const ids = new Set(l.projects.map((p) => p.id));
  const ins = l.instalments.filter((i) => ids.has(i.projectId) && i.status !== 'CANCELLED');
  const issued = ins.filter((i) => isIssued(i, cutoff));
  const moved = l.payments.filter((p) => ids.has(p.projectId) && effective(p, cutoff));
  const inflow = moved.filter((p) => p.direction === 'IN');
  const outflow = moved.filter((p) => p.direction === 'OUT');

  const contracted = sum(l.projects, (p) => p.amount);
  const received = sum(inflow, (p) => p.amount);
  const withholding = sum(inflow, (p) => p.withholding);
  const billed = sum(issued, (i) => i.amount);
  const applied = sum(issued, (i) => credits(i, l.payments, cutoff));
  const receivable = sum(issued, (i) => balance(i, l.payments, cutoff));
  const overdue = sum(issued.filter((i) => i.dueDate < cutoff), (i) => balance(i, l.payments, cutoff));
  const cost = sum(l.expenses.filter((e) => ids.has(e.projectId) && effectiveCost(e, cutoff)), (e) => e.amount);
  const paidOut = sum(outflow, (p) => p.amount);

  const aging = Object.fromEntries(AGING_BUCKETS.map((b) => [b, new Decimal(0)])) as Record<AgingBucket, Decimal>;
  for (const i of issued) {
    const b = balance(i, l.payments, cutoff);
    if (b.gt(0)) aging[agingBucket(i.dueDate, cutoff)] = aging[agingBucket(i.dueDate, cutoff)].plus(b);
  }

  const s = (x: Decimal) => x.toFixed(2);
  return {
    contracted: s(contracted),
    received: s(received),
    withholding: s(withholding),
    billed: s(billed),
    applied: s(applied),
    receivable: s(receivable),
    overdue: s(overdue),
    current: s(receivable.minus(overdue)),
    toBill: s(Decimal.max(0, contracted.minus(billed))),
    cost: s(cost),
    paidOut: s(paidOut),
    costBudget: s(sum(l.projects, (p) => p.costBudget)),
    contractBalance: s(contracted.minus(applied)),
    cash: s(received.minus(paidOut)),
    aging: Object.fromEntries(AGING_BUCKETS.map((b) => [b, s(aging[b])])) as Record<AgingBucket, string>,
  };
}

/** Money in and out per calendar month, oldest first, for the last `months` months up to the cut-off. */
export function monthlyFlow(l: Ledger, cutoff: Day, months = 6): { month: string; in: string; out: string }[] {
  const ids = new Set(l.projects.map((p) => p.id));
  const [y, m] = cutoff.split('-').map(Number);
  const keys: string[] = [];
  for (let k = months - 1; k >= 0; k--) {
    const d = new Date(Date.UTC(y, m - 1 - k, 1));
    keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return keys.map((month) => {
    const ps = l.payments.filter((p) => ids.has(p.projectId) && effective(p, cutoff) && p.date.startsWith(month));
    return {
      month,
      in: sum(ps.filter((p) => p.direction === 'IN'), (p) => p.amount).toFixed(2),
      out: sum(ps.filter((p) => p.direction === 'OUT'), (p) => p.amount).toFixed(2),
    };
  });
}
