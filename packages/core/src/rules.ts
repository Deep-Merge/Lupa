import { D, sum, type Amount, type Currency } from './money.js';
import { counts, credits, type Day, type Instalment, type Payment, type Project } from './domain.js';

/**
 * Every rule returns null when the change is allowed, or an error code.
 * Codes are i18n keys (errors.<code>) so the message shows in Spanish or English.
 */
export type RuleError =
  | 'amountPositive'
  | 'withholdingNegative'
  | 'dueBeforeIssue'
  | 'instalmentDatesRequired'
  | 'endBeforeStart'
  | 'contractMismatch'
  | 'contractExceeded'
  | 'projectExceeded'
  | 'belowApplied'
  | 'cancelWithPayments'
  | 'instalmentNotIssued'
  | 'instalmentOtherProject'
  | 'overpayment'
  | 'duplicateReference'
  | 'withholdingNeedsInstalment'
  | 'outflowWithholding'
  | 'activeBillExists'
  | 'billExceedsInstalment'
  | 'paymentLocked'
  | 'reasonRequired'
  | 'duplicateClient';

export const R = (code: RuleError | null) => code;

export interface ContractLike {
  id: string;
  clientId: string;
  currency: Currency;
  amount: Amount;
  startDate: Day;
  endDate?: Day | null;
}

export function checkContract(c: Pick<ContractLike, 'amount' | 'startDate' | 'endDate'>): RuleError | null {
  if (D(c.amount).lte(0)) return 'amountPositive';
  if (c.endDate && c.endDate < c.startDate) return 'endBeforeStart';
  return null;
}

/** A project draws from its contract: same client and currency, and all projects together fit inside it. */
export function checkProjectAllocation(
  p: Pick<Project, 'id' | 'clientId' | 'currency' | 'amount'>,
  contract: ContractLike | null,
  siblings: readonly Pick<Project, 'id' | 'amount' | 'contractId'>[],
): RuleError | null {
  if (D(p.amount).lt(0)) return 'amountPositive';
  if (!contract) return null;
  if (contract.clientId !== p.clientId || contract.currency !== p.currency) return 'contractMismatch';
  const others = sum(siblings.filter((s) => s.id !== p.id && s.contractId === contract.id), (s) => s.amount);
  if (others.plus(D(p.amount)).gt(D(contract.amount))) return 'contractExceeded';
  return null;
}

export function checkInstalment(
  next: Pick<Instalment, 'id' | 'amount' | 'issueDate' | 'dueDate' | 'status'>,
  project: Pick<Project, 'amount'>,
  siblings: readonly Pick<Instalment, 'id' | 'amount' | 'status'>[],
  existing: Instalment | null,
  payments: readonly Payment[],
): RuleError | null {
  if (D(next.amount).lte(0)) return 'amountPositive';
  if (next.issueDate == null || next.dueDate == null) {
    if (next.status === 'ISSUED' || next.issueDate != null || next.dueDate != null) return 'instalmentDatesRequired';
  } else if (next.dueDate < next.issueDate) return 'dueBeforeIssue';
  if (existing) {
    const applied = credits(existing, payments, '9999-12-31');
    if (applied.gt(0) && next.status === 'CANCELLED') return 'cancelWithPayments';
    if (applied.gt(D(next.amount))) return 'belowApplied';
  }
  const others = sum(siblings.filter((s) => s.id !== next.id && s.status !== 'CANCELLED'), (s) => s.amount);
  const mine = next.status === 'CANCELLED' ? D(0) : D(next.amount);
  if (others.plus(mine).gt(D(project.amount))) return 'projectExceeded';
  return null;
}

export interface PaymentDraft {
  id?: string;
  projectId: string;
  direction: 'IN' | 'OUT';
  instalmentId?: string | null;
  amount: Amount;
  withholding: Amount;
  reference: string;
}

/** Received or outgoing payment. Blocks overpayment, duplicate references and misplaced withholding. */
export function checkPayment(
  x: PaymentDraft,
  instalment: Instalment | null,
  all: readonly Payment[],
): RuleError | null {
  // Cash may be 0 when withholdings alone settle the debt; together they must be positive.
  if (D(x.amount).lt(0) || D(x.amount).plus(D(x.withholding)).lte(0)) return 'amountPositive';
  if (D(x.withholding).lt(0)) return 'withholdingNegative';
  if (x.direction === 'OUT' && (D(x.withholding).gt(0) || x.instalmentId)) return 'outflowWithholding';
  const ref = x.reference.trim().toLowerCase();
  if (ref && all.some((p) => p.id !== x.id && p.status !== 'REVERSED' && p.reference.trim().toLowerCase() === ref)) return 'duplicateReference';
  if (D(x.withholding).gt(0) && !x.instalmentId) return 'withholdingNeedsInstalment';
  if (x.instalmentId) {
    if (!instalment) return 'instalmentNotIssued';
    if (instalment.projectId !== x.projectId) return 'instalmentOtherProject';
    if (instalment.status !== 'ISSUED') return 'instalmentNotIssued';
    const used = sum(
      all.filter((p) => p.id !== x.id && p.instalmentId === instalment.id && (counts(p) || p.status === 'RECORDED')),
      (p) => D(p.amount).plus(D(p.withholding)),
    );
    if (D(x.amount).plus(D(x.withholding)).gt(D(instalment.amount).minus(used))) return 'overpayment';
  }
  return null;
}

/** Confirmed payments are never edited: they are reversed with a reason. */
export function checkPaymentEdit(existing: Pick<Payment, 'status'>): RuleError | null {
  return existing.status === 'RECORDED' ? null : 'paymentLocked';
}

export function checkReversal(reason: string | null | undefined): RuleError | null {
  return reason && reason.trim().length >= 5 ? null : 'reasonRequired';
}

/** Allowed payment status moves. */
export const PAYMENT_FLOW: Record<Payment['status'], Payment['status'][]> = {
  RECORDED: ['CONFIRMED', 'REVERSED'],
  CONFIRMED: ['RECONCILED', 'REVERSED'],
  RECONCILED: ['REVERSED'],
  REVERSED: [],
};

export type BillStatus = 'DRAFT' | 'ISSUED' | 'FILED' | 'OBSERVED' | 'ACCEPTED' | 'CANCELLED';

/** One active cuenta de cobro per instalment, never above its value. */
export function checkBill(
  x: { id?: string; instalmentId: string; amount: Amount },
  instalment: Pick<Instalment, 'amount' | 'status'>,
  bills: readonly { id: string; instalmentId: string; status: BillStatus }[],
): RuleError | null {
  if (D(x.amount).lte(0)) return 'amountPositive';
  if (D(x.amount).gt(D(instalment.amount))) return 'billExceedsInstalment';
  if (bills.some((b) => b.id !== x.id && b.instalmentId === x.instalmentId && b.status !== 'CANCELLED')) return 'activeBillExists';
  return null;
}

/* ---------- Colombian tax ID (NIT) ---------- */

const NIT_WEIGHTS = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];

/** DIAN check digit for a NIT base number (digits only). */
export function nitCheckDigit(base: string): number {
  const d = base.replace(/\D/g, '');
  let total = 0;
  for (let i = 0; i < d.length; i++) total += Number(d[d.length - 1 - i]) * NIT_WEIGHTS[i];
  const r = total % 11;
  return r > 1 ? 11 - r : r;
}

/** A Colombian NIT must carry its check digit: 900.123.456-7. Other countries' tax IDs are free text. */
export function checkTaxId(taxId: string, country: string): 'invalidTaxId' | null {
  const clean = taxId.trim();
  if (!clean) return 'invalidTaxId';
  if (country.trim().toLowerCase() !== 'colombia') return null;
  const m = /^(\d{1,3}(?:\.?\d{3}){1,3})-(\d)$/.exec(clean.replace(/\s/g, ''));
  if (!m) return 'invalidTaxId';
  const base = m[1].replace(/\./g, '');
  if (base.length < 6 || base.length > 10) return 'invalidTaxId';
  return nitCheckDigit(base) === Number(m[2]) ? null : 'invalidTaxId';
}

/** 9015551231 → 901.555.123-1 */
export function formatNit(base: string): string {
  const d = base.replace(/\D/g, '');
  return d.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + nitCheckDigit(d);
}
