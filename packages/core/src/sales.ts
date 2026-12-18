/**
 * Sales rules (M2): opportunities, quotes and contract amendments.
 * Pure functions, shared by the API (which enforces them) and the web app (which previews them).
 */
import { Decimal } from 'decimal.js';
import { D, sum, type Amount, type Currency } from './money.js';
import type { Day } from './domain.js';

/* ---------- Opportunities ---------- */

export const OPP_STAGES = ['NEW', 'QUALIFYING', 'DIAGNOSIS', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] as const;
export type OppStage = (typeof OPP_STAGES)[number];
export const OPEN_STAGES: readonly OppStage[] = ['NEW', 'QUALIFYING', 'DIAGNOSIS', 'PROPOSAL', 'NEGOTIATION'];

export interface OpportunityLike {
  stage: OppStage;
  probability: number;
  value: Amount;
  lossReason?: string | null;
}

export type SalesError =
  | 'probabilityRange' | 'lossReasonRequired' | 'amountPositive'
  | 'quoteNoLines' | 'quoteExpired' | 'quoteNotDraft' | 'quoteNotSent' | 'quoteNotAccepted' | 'evidenceRequired' | 'reasonRequired'
  | 'quoteVersionFrom' | 'quoteConverted' | 'quoteFromChange' | 'quoteClientMismatch' | 'validBeforeIssue' | 'lineInvalid'
  | 'amendmentContractState' | 'amendmentFuture' | 'amendmentBelowAssigned' | 'amendmentBelowScheduled' | 'amendmentEndDate'
  | 'amendmentProjectContract' | 'useAmendment';

/** Won always means 100 %, lost 0 %. A loss needs its reason. */
export function normaliseOpportunity<T extends OpportunityLike>(o: T): { value: T } | { error: SalesError } {
  if (!Number.isInteger(o.probability) || o.probability < 0 || o.probability > 100) return { error: 'probabilityRange' };
  if (D(o.value).lt(0)) return { error: 'amountPositive' };
  if (o.stage === 'LOST' && !(o.lossReason && o.lossReason.trim().length >= 3)) return { error: 'lossReasonRequired' };
  const probability = o.stage === 'WON' ? 100 : o.stage === 'LOST' ? 0 : o.probability;
  return { value: { ...o, probability, lossReason: o.stage === 'LOST' ? o.lossReason!.trim() : null } };
}

/** Value × probability: a projection of the funnel, never income. */
export const weighted = (o: Pick<OpportunityLike, 'value' | 'probability'>) => D(o.value).mul(o.probability).div(100);

export function funnel(opps: readonly (OpportunityLike & { currency: Currency })[], currency: Currency) {
  const mine = opps.filter((o) => o.currency === currency);
  const open = mine.filter((o) => OPEN_STAGES.includes(o.stage));
  return {
    open: sum(open, (o) => o.value).toFixed(2),
    weighted: sum(open, (o) => weighted(o)).toFixed(2),
    openCount: open.length,
    negotiation: mine.filter((o) => o.stage === 'NEGOTIATION').length,
    won: mine.filter((o) => o.stage === 'WON').length,
    wonValue: sum(mine.filter((o) => o.stage === 'WON'), (o) => o.value).toFixed(2),
  };
}

/* ---------- Quotes ---------- */

export const QUOTE_STATUSES = ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED', 'REPLACED'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export interface QuoteLine {
  description: string;
  quantity: Amount;
  unitPrice: Amount;
  discountPct: Amount;
  taxPct: Amount;
}

const r2 = (x: Decimal) => x.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** One line: gross, discount, net (taxable base), tax and total, each rounded to cents as printed. */
export function lineTotals(l: QuoteLine) {
  const gross = r2(D(l.quantity).mul(D(l.unitPrice)));
  const discount = r2(gross.mul(D(l.discountPct)).div(100));
  const net = gross.minus(discount);
  const tax = r2(net.mul(D(l.taxPct)).div(100));
  return { gross, discount, net, tax, total: net.plus(tax) };
}

export function quoteTotals(lines: readonly QuoteLine[]) {
  const t = lines.map(lineTotals);
  return {
    subtotal: sum(t, (x) => x.gross).toFixed(2),
    discount: sum(t, (x) => x.discount).toFixed(2),
    taxBase: sum(t, (x) => x.net).toFixed(2),
    tax: sum(t, (x) => x.tax).toFixed(2),
    total: sum(t, (x) => x.total).toFixed(2),
  };
}

export function checkLine(l: QuoteLine): SalesError | null {
  if (!l.description.trim()) return 'lineInvalid';
  if (D(l.quantity).lte(0) || D(l.unitPrice).lt(0)) return 'lineInvalid';
  if (D(l.discountPct).lt(0) || D(l.discountPct).gt(100) || D(l.taxPct).lt(0) || D(l.taxPct).gt(100)) return 'lineInvalid';
  return null;
}

/** "Vencida" is not stored: a sent quote past its validity date is expired at that cut-off. */
export function quoteState(q: { status: QuoteStatus; validUntil: Day }, cutoff: Day): QuoteStatus {
  return q.status === 'SENT' && q.validUntil < cutoff ? 'EXPIRED' : q.status;
}

export type QuoteAction = 'send' | 'accept' | 'reject' | 'cancel' | 'newVersion' | 'toContract' | 'toAmendment';

export interface QuoteForAction {
  status: QuoteStatus;
  issueDate: Day;
  validUntil: Day;
  total: Amount;
  lineCount: number;
  contractId?: string | null;
  amendmentId?: string | null;
  changeId?: string | null;
}

/** Whether an action is allowed on a quote at a cut-off date, and why not. */
export function checkQuoteAction(q: QuoteForAction, action: QuoteAction, cutoff: Day, extra: { evidence?: string | null; reason?: string | null } = {}): SalesError | null {
  const state = quoteState(q, cutoff);
  switch (action) {
    case 'send':
      if (q.status !== 'DRAFT') return 'quoteNotDraft';
      if (q.lineCount === 0 || D(q.total).lte(0)) return 'quoteNoLines';
      if (q.validUntil < q.issueDate) return 'validBeforeIssue';
      if (q.validUntil < cutoff) return 'quoteExpired';
      return null;
    case 'accept':
      if (state === 'EXPIRED') return 'quoteExpired';
      if (q.status !== 'SENT') return 'quoteNotSent';
      if (!(extra.evidence && extra.evidence.trim().length >= 3)) return 'evidenceRequired';
      return null;
    case 'reject':
      if (q.status !== 'SENT') return 'quoteNotSent';
      if (!(extra.reason && extra.reason.trim().length >= 3)) return 'reasonRequired';
      return null;
    case 'cancel':
      return q.status === 'DRAFT' || q.status === 'SENT' ? null : 'quoteNotDraft';
    case 'newVersion':
      return state === 'SENT' || state === 'REJECTED' || state === 'EXPIRED' ? null : 'quoteVersionFrom';
    case 'toContract':
      if (q.status !== 'ACCEPTED') return 'quoteNotAccepted';
      if (q.changeId) return 'quoteFromChange';
      return q.contractId ? 'quoteConverted' : null;
    case 'toAmendment':
      if (q.status !== 'ACCEPTED') return 'quoteNotAccepted';
      if (!q.changeId) return 'quoteFromChange';
      return q.amendmentId ? 'quoteConverted' : null;
  }
}

/** Quote numbers per company and year: COT-2026-007. */
export const quoteNumber = (year: number, seq: number) => `COT-${year}-${String(seq).padStart(3, '0')}`;

/* ---------- Contracts and amendments ---------- */

export const AMENDMENT_TYPES = ['ADDITION', 'REDUCTION', 'EXTENSION'] as const;
export type AmendmentType = (typeof AMENDMENT_TYPES)[number];

export interface AmendmentDraft {
  type: AmendmentType;
  amount: Amount;
  effectiveDate: Day;
  newEndDate?: Day | null;
  projectId?: string | null;
}

export interface AmendmentContext {
  contract: { status: string; amount: Amount; startDate: Day; endDate: Day | null };
  /** Projects linked to the contract with their current value and scheduled (non-cancelled) instalments. */
  projects: readonly { id: string; amount: Amount; scheduled: Amount }[];
  cutoff: Day;
}

/** Signed effect of an amendment on the contract value. */
export const amendmentDelta = (a: Pick<AmendmentDraft, 'type' | 'amount'>) =>
  a.type === 'ADDITION' ? D(a.amount) : a.type === 'REDUCTION' ? D(a.amount).neg() : new Decimal(0);

/**
 * An amendment changes a contract in force. A reduction never leaves the contract below what is already
 * assigned to projects, nor a project below its scheduled instalments. An extension only moves the end date.
 */
export function checkAmendment(a: AmendmentDraft, ctx: AmendmentContext): SalesError | null {
  if (ctx.contract.status !== 'ACTIVE' && ctx.contract.status !== 'SUSPENDED') return 'amendmentContractState';
  if (a.effectiveDate > ctx.cutoff) return 'amendmentFuture';
  if (a.type === 'EXTENSION') {
    if (!a.newEndDate || (ctx.contract.endDate && a.newEndDate <= ctx.contract.endDate) || a.newEndDate < ctx.contract.startDate) return 'amendmentEndDate';
    return null;
  }
  if (D(a.amount).lte(0)) return 'amountPositive';
  if (a.newEndDate && a.newEndDate < ctx.contract.startDate) return 'amendmentEndDate';
  const project = a.projectId ? ctx.projects.find((p) => p.id === a.projectId) : null;
  if (a.projectId && !project) return 'amendmentProjectContract';
  if (a.type === 'REDUCTION') {
    const next = D(ctx.contract.amount).minus(D(a.amount));
    const assigned = sum(ctx.projects, (p) => p.amount).minus(project ? D(a.amount) : 0);
    if (next.lt(assigned)) return 'amendmentBelowAssigned';
    if (project && D(project.amount).minus(D(a.amount)).lt(D(project.scheduled))) return 'amendmentBelowScheduled';
  }
  return null;
}

/** Contract value at a cut-off: the original value plus the amendments effective by then. */
export function contractValueAt(base: Amount, amendments: readonly (Pick<AmendmentDraft, 'type' | 'amount' | 'effectiveDate'>)[], cutoff: Day): Amount {
  return sum(amendments.filter((a) => a.effectiveDate <= cutoff), (a) => amendmentDelta(a)).plus(D(base)).toFixed(2);
}

/** After a contract leaves DRAFT, its value and end date move only through amendments. */
export function checkContractEdit(cur: { status: string; amount: Amount; endDate: Day | null }, next: { amount?: Amount; endDate?: Day | null }): SalesError | null {
  if (cur.status === 'DRAFT') return null;
  if (next.amount !== undefined && !D(next.amount).eq(D(cur.amount))) return 'useAmendment';
  if (next.endDate !== undefined && (next.endDate ?? null) !== (cur.endDate ?? null)) return 'useAmendment';
  return null;
}
