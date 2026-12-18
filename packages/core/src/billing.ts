import { D, sum, type Amount } from './money.js';
import { daysBetween, type Day } from './domain.js';
import type { BillStatus } from './rules.js';

/**
 * Billing, payments and collection commitments (M4).
 * Every check returns null when allowed, or an i18n error code (errors.<code>).
 */
export type BillingError =
  | 'amountPositive'
  | 'withholdingNegative'
  | 'dueBeforeIssue'
  | 'belowApplied'
  | 'billTaxMismatch'
  | 'billLocked'
  | 'badTransition'
  | 'deliverableNotAccepted'
  | 'filingNumberRequired'
  | 'reasonRequired'
  | 'cancelWithPayments'
  | 'cancelWithReservations'
  | 'duplicateBillNumber'
  | 'paymentBeforeIssue'
  | 'paymentAfterCutoff'
  | 'overpayment'
  | 'reversalBeforePayment'
  | 'reversalAfterToday'
  | 'commitmentExceedsBalance'
  | 'promiseBeforeContact'
  | 'commitmentClosed';

export type BillDocType = 'BILL' | 'EINVOICE';
export const BILL_DOC_TYPES: BillDocType[] = ['BILL', 'EINVOICE'];

/* ───────── Bill lifecycle ───────── */

export type BillAction = 'issue' | 'file' | 'accept' | 'observe' | 'correct' | 'cancel';
export const BILL_ACTIONS: BillAction[] = ['issue', 'file', 'accept', 'observe', 'correct', 'cancel'];

/** Where each action may start, and where it lands. */
export const BILL_ACTION_FLOW: Record<BillAction, { from: BillStatus[]; to: BillStatus }> = {
  issue: { from: ['DRAFT'], to: 'ISSUED' },
  file: { from: ['ISSUED'], to: 'FILED' },
  accept: { from: ['FILED'], to: 'ACCEPTED' },
  observe: { from: ['FILED'], to: 'OBSERVED' },
  correct: { from: ['OBSERVED'], to: 'FILED' },
  cancel: { from: ['DRAFT', 'ISSUED', 'FILED', 'OBSERVED'], to: 'CANCELLED' },
};

/** The steps shown in the flow: Planificada → Borrador → Emitida → Radicada → Aceptada. */
export const BILL_STEPS = ['PLANNED', 'DRAFT', 'ISSUED', 'FILED', 'ACCEPTED'] as const;

export interface BillActionContext {
  /** Deliverables linked to the bill's instalment. */
  deliverables?: readonly { status: string }[];
  filingNumber?: string | null;
  reason?: string | null;
  /** Gross applied by effective or recorded payments (received + withholdings). */
  applied?: Amount;
  /** Balance reserved by open income orders (M5). */
  reserved?: Amount;
}

export function checkBillAction(bill: { status: BillStatus }, action: BillAction, ctx: BillActionContext = {}): BillingError | null {
  const flow = BILL_ACTION_FLOW[action];
  if (!flow.from.includes(bill.status)) return 'badTransition';
  switch (action) {
    case 'issue':
      // Every deliverable linked to the instalment must be accepted first.
      if ((ctx.deliverables ?? []).some((d) => d.status !== 'ACCEPTED')) return 'deliverableNotAccepted';
      return null;
    case 'file':
    case 'correct':
      return ctx.filingNumber && ctx.filingNumber.trim().length >= 2 ? null : 'filingNumberRequired';
    case 'observe':
      return ctx.reason && ctx.reason.trim().length >= 5 ? null : 'reasonRequired';
    case 'cancel':
      if (D(ctx.applied ?? 0).gt(0)) return 'cancelWithPayments';
      if (D(ctx.reserved ?? 0).gt(0)) return 'cancelWithReservations';
      return ctx.reason && ctx.reason.trim().length >= 5 ? null : 'reasonRequired';
    default:
      return null;
  }
}

/** Which actions are open for a bill now (ignoring the extra data some of them ask for). */
export function billActions(status: BillStatus): BillAction[] {
  return BILL_ACTIONS.filter((a) => BILL_ACTION_FLOW[a].from.includes(status));
}

/** After issue the document is locked: value, project, dates and number can't change. */
export const BILL_LOCKED_FIELDS = ['amount', 'taxBase', 'vat', 'issueDate', 'dueDate', 'number', 'projectId', 'instalmentId', 'docType'] as const;

export function checkBillEdit(status: BillStatus, changed: readonly string[]): BillingError | null {
  if (status === 'DRAFT') return null;
  return changed.some((k) => (BILL_LOCKED_FIELDS as readonly string[]).includes(k)) ? 'billLocked' : null;
}

export interface BillDraft {
  taxBase: Amount;
  vat: Amount;
  amount: Amount;
  issueDate: Day;
  dueDate: Day;
}

/** Value = pre-VAT base + VAT, value > 0, due ≥ issue, and never below what was already applied. */
export function checkBillDraft(x: BillDraft, applied: Amount = '0'): BillingError | null {
  if (D(x.amount).lte(0) || D(x.taxBase).lte(0)) return 'amountPositive';
  if (D(x.vat).lt(0)) return 'amountPositive';
  if (!D(x.taxBase).plus(D(x.vat)).eq(D(x.amount))) return 'billTaxMismatch';
  if (x.dueDate < x.issueDate) return 'dueBeforeIssue';
  if (D(x.amount).lt(D(applied))) return 'belowApplied';
  return null;
}

/** VAT split of a value at a rate: base = value ÷ (1 + rate), rounded to cents; VAT takes the rest. */
export function splitVat(amount: Amount, ratePct: Amount): { taxBase: string; vat: string } {
  const base = D(amount).div(D(1).plus(D(ratePct).div(100))).toDecimalPlaces(2);
  return { taxBase: base.toFixed(2), vat: D(amount).minus(base).toFixed(2) };
}

export function addDays(d: Day, n: number): Day {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

/** Issuing dates the bill at the cut-off and re-dates its due date with the company's payment term. */
export function issueDates(cutoff: Day, paymentTermDays: number): { issueDate: Day; dueDate: Day } {
  return { issueDate: cutoff, dueDate: addDays(cutoff, Math.max(0, paymentTermDays)) };
}

/** PREFIX-PROJECT-###, one more than the highest number already used for that project. */
export function nextBillNumber(prefix: string, projectCode: string, used: readonly string[]): string {
  const head = `${prefix}-${projectCode}`.toUpperCase();
  let max = 0;
  for (const n of used) {
    const m = new RegExp(`^${head.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)$`, 'i').exec(n.trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${head}-${String(max + 1).padStart(3, '0')}`;
}

/** Numbers are unique per company, ignoring case and spaces at the ends. */
export function checkBillNumber(number: string, companyNumbers: readonly { id: string; number: string }[], selfId?: string): BillingError | null {
  const n = number.trim().toLowerCase();
  return companyNumbers.some((b) => b.id !== selfId && b.number.trim().toLowerCase() === n) ? 'duplicateBillNumber' : null;
}

/** Derived collection state of an issued bill: paid, overdue or current. */
export type BillCollection = 'PAID' | 'OVERDUE' | 'CURRENT';
export function billCollection(status: BillStatus, balance: Amount, dueDate: Day | null, cutoff: Day): BillCollection | null {
  if (status === 'DRAFT' || status === 'CANCELLED') return null;
  if (D(balance).lte(0)) return 'PAID';
  if (dueDate && dueDate < cutoff) return 'OVERDUE';
  return 'CURRENT';
}

/* ───────── Payments ───────── */

export interface Withholdings {
  retefuente: Amount;
  reteica: Amount;
  reteiva: Amount;
}

/** Gross applied = received in bank + the three withholdings. Withholdings settle debt but are never cash. */
export function grossApplied(received: Amount, w: Withholdings): string {
  return D(received).plus(D(w.retefuente)).plus(D(w.reteica)).plus(D(w.reteiva)).toFixed(2);
}

export function withholdingTotal(w: Withholdings): string {
  return D(w.retefuente).plus(D(w.reteica)).plus(D(w.reteiva)).toFixed(2);
}

/**
 * A received payment against an issued bill: gross applied > 0 and ≤ the balance left after
 * other payments and orders reserving it; dated between the bill's issue date and the cut-off.
 */
export function checkReceipt(
  x: { amount: Amount; date: Day } & Withholdings,
  bill: { issueDate: Day; balance: Amount; reservedByOthers?: Amount },
  cutoff: Day,
): BillingError | null {
  if ([x.retefuente, x.reteica, x.reteiva].some((w) => D(w).lt(0))) return 'withholdingNegative';
  if (D(x.amount).lt(0)) return 'amountPositive';
  const gross = D(grossApplied(x.amount, x));
  if (gross.lte(0)) return 'amountPositive';
  if (x.date < bill.issueDate) return 'paymentBeforeIssue';
  if (x.date > cutoff) return 'paymentAfterCutoff';
  if (gross.gt(D(bill.balance).minus(D(bill.reservedByOthers ?? 0)))) return 'overpayment';
  return null;
}

/** A reversal keeps the original, needs a reason, and is dated between the payment and today. */
export function checkReversalOf(p: { date: Day }, reason: string | null | undefined, reversalDate: Day, today: Day): BillingError | null {
  if (!reason || reason.trim().length < 5) return 'reasonRequired';
  if (reversalDate < p.date) return 'reversalBeforePayment';
  if (reversalDate > today) return 'reversalAfterToday';
  return null;
}

/* ───────── Collection commitments ───────── */

export type CommitmentStatus = 'PENDING' | 'KEPT' | 'BROKEN' | 'CANCELLED';
export const COMMITMENT_STATUSES: CommitmentStatus[] = ['PENDING', 'KEPT', 'BROKEN', 'CANCELLED'];

export function checkCommitment(x: { amount: Amount; contactDate: Day; promisedDate: Day }, balance: Amount): BillingError | null {
  if (D(x.amount).lte(0)) return 'amountPositive';
  if (x.promisedDate < x.contactDate) return 'promiseBeforeContact';
  if (D(x.amount).gt(D(balance))) return 'commitmentExceedsBalance';
  return null;
}

/** A pending promise past its date shows as broken (and raises an alert). */
export function commitmentState(c: { status: CommitmentStatus; promisedDate: Day }, cutoff: Day): CommitmentStatus {
  return c.status === 'PENDING' && c.promisedDate < cutoff ? 'BROKEN' : c.status;
}

/** Days late of a due date at the cut-off (0 when not yet due). */
export const daysLate = (dueDate: Day, cutoff: Day) => Math.max(0, daysBetween(dueDate, cutoff));

/** Sum of amounts as a fixed string, for KPI rows. */
export const totalOf = <T>(xs: readonly T[], f: (x: T) => Amount) => sum(xs, f).toFixed(2);
