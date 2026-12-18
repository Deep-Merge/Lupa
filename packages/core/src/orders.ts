import { D, sum, type Amount } from './money.js';
import type { Day } from './domain.js';
import type { Role } from './roles.js';

/**
 * Payment orders (M5): income orders schedule collections and reserve part of a bill's balance;
 * expense orders request a payment and commit budget. Every check returns null or an i18n error code.
 */
export type OrderType = 'INCOME' | 'EXPENSE';
export type OrderStatus = 'DRAFT' | 'REQUESTED' | 'APPROVED' | 'SCHEDULED' | 'REJECTED' | 'CANCELLED';
/** Shown to people: the stored status, or Partly paid / Settled from what was settled. */
export type OrderState = OrderStatus | 'PARTLY_PAID' | 'SETTLED';
export type OrderAction = 'request' | 'approve' | 'reject' | 'schedule' | 'cancel';
export const ORDER_STATUSES: OrderStatus[] = ['DRAFT', 'REQUESTED', 'APPROVED', 'SCHEDULED', 'REJECTED', 'CANCELLED'];
export const ORDER_STATES: OrderState[] = ['DRAFT', 'REQUESTED', 'APPROVED', 'SCHEDULED', 'PARTLY_PAID', 'SETTLED', 'REJECTED', 'CANCELLED'];

export type OrderError =
  | 'amountPositive'
  | 'badTransition'
  | 'approverRole'
  | 'sameRequester'
  | 'budgetExceeded'
  | 'reservationExceeded'
  | 'reasonRequired'
  | 'scheduleBeforeRequest'
  | 'orderNotOpen'
  | 'settlementExceeded'
  | 'paymentAfterCutoff'
  | 'settlementBeforeRequest'
  | 'orderNeedsBill'
  | 'orderLocked';

export const ORDER_FLOW: Record<OrderAction, { from: OrderStatus[]; to: OrderStatus }> = {
  request: { from: ['DRAFT'], to: 'REQUESTED' },
  approve: { from: ['REQUESTED'], to: 'APPROVED' },
  reject: { from: ['REQUESTED'], to: 'REJECTED' },
  schedule: { from: ['APPROVED', 'SCHEDULED'], to: 'SCHEDULED' },
  cancel: { from: ['DRAFT', 'REQUESTED', 'APPROVED', 'SCHEDULED'], to: 'CANCELLED' },
};

/** Only Director or Finance approve. */
export const canApprove = (role: Role) => role === 'DIRECTOR' || role === 'FINANCE';

/** Authorised orders hold money: they reserve bill balance (income) or commit budget (expense). */
export const isAuthorised = (s: OrderStatus) => s === 'APPROVED' || s === 'SCHEDULED';

export interface OrderLike {
  id: string;
  type: OrderType;
  status: OrderStatus;
  amount: Amount;
  requestDate: Day;
  requestedBy: string | null;
  billId?: string | null;
}

/** What is still to settle: the amount minus what was settled; nothing once cancelled or rejected. */
export function orderBalance(o: Pick<OrderLike, 'status' | 'amount'>, settled: Amount): string {
  if (o.status === 'CANCELLED' || o.status === 'REJECTED') return '0.00';
  return Math.max(0, D(o.amount).minus(D(settled)).toNumber()).toFixed(2);
}

export function orderState(o: Pick<OrderLike, 'status' | 'amount'>, settled: Amount): OrderState {
  const s = D(settled);
  if (s.gt(0) && s.gte(D(o.amount))) return 'SETTLED';
  if (o.status === 'CANCELLED' || o.status === 'REJECTED' || o.status === 'DRAFT') return o.status;
  if (s.gt(0)) return 'PARTLY_PAID';
  return o.status;
}

/** Sum of open balances of authorised orders, leaving one out (the order being checked). */
export function committed(orders: readonly (Pick<OrderLike, 'id' | 'status' | 'amount'> & { settled: Amount })[], exceptId?: string): string {
  return sum(orders.filter((o) => o.id !== exceptId && isAuthorised(o.status)), (o) => orderBalance(o, o.settled)).toFixed(2);
}

/** Available budget = budget − costs paid − other committed expense orders. */
export function availableBudget(budget: Amount, paid: Amount, committedByOthers: Amount): string {
  return D(budget).minus(D(paid)).minus(D(committedByOthers)).toFixed(2);
}

export interface OrderActionContext {
  userId: string;
  role: Role;
  reason?: string | null;
  scheduledDate?: Day | null;
  /** Expense: budget − paid − other committed expense orders. */
  available?: Amount;
  /** Income: the bill's balance minus what other orders already reserve. */
  billRoom?: Amount;
}

export function checkOrderAction(o: OrderLike, action: OrderAction, ctx: OrderActionContext): OrderError | null {
  if (!ORDER_FLOW[action].from.includes(o.status)) return 'badTransition';
  switch (action) {
    case 'request':
      return D(o.amount).gt(0) ? null : 'amountPositive';
    case 'approve':
      // Separation of duties: approvers are Director or Finance, and never the requester.
      if (!canApprove(ctx.role)) return 'approverRole';
      if (o.requestedBy && o.requestedBy === ctx.userId) return 'sameRequester';
      if (o.type === 'EXPENSE' && D(o.amount).gt(D(ctx.available ?? 0))) return 'budgetExceeded';
      if (o.type === 'INCOME' && D(o.amount).gt(D(ctx.billRoom ?? 0))) return 'reservationExceeded';
      return null;
    case 'reject':
      if (!canApprove(ctx.role)) return 'approverRole';
      return ctx.reason && ctx.reason.trim().length >= 5 ? null : 'reasonRequired';
    case 'cancel':
      return ctx.reason && ctx.reason.trim().length >= 5 ? null : 'reasonRequired';
    case 'schedule':
      if (!ctx.scheduledDate) return 'scheduleBeforeRequest';
      return ctx.scheduledDate < o.requestDate ? 'scheduleBeforeRequest' : null;
    default:
      return null;
  }
}

/** Draft fields: value > 0, scheduled on or after the request, income orders point at a bill. */
export function checkOrderDraft(x: { type: OrderType; amount: Amount; requestDate: Day; scheduledDate?: Day | null; billId?: string | null }): OrderError | null {
  if (D(x.amount).lte(0)) return 'amountPositive';
  if (x.scheduledDate && x.scheduledDate < x.requestDate) return 'scheduleBeforeRequest';
  if (x.type === 'INCOME' && !x.billId) return 'orderNeedsBill';
  return null;
}

/** Only drafts and requests change their value and counterparties; after approval they are locked. */
export const orderEditable = (s: OrderStatus) => s === 'DRAFT' || s === 'REQUESTED';

/** A settlement (collection or payout): ≤ the order balance, dated between the request and the cut-off. */
export function checkSettlement(o: Pick<OrderLike, 'status' | 'requestDate'>, x: { gross: Amount; date: Day }, balance: Amount, cutoff: Day): OrderError | null {
  if (!isAuthorised(o.status)) return 'orderNotOpen';
  if (D(x.gross).lte(0)) return 'amountPositive';
  if (D(x.gross).gt(D(balance))) return 'settlementExceeded';
  if (x.date > cutoff) return 'paymentAfterCutoff';
  if (x.date < o.requestDate) return 'settlementBeforeRequest';
  return null;
}

/** "ORD-INCOME" numbering: OI-### and OE-###, one more than the highest of the company. */
export function nextOrderNumber(type: OrderType, used: readonly string[]): string {
  const head = type === 'INCOME' ? 'OI' : 'OE';
  let max = 0;
  for (const n of used) {
    const m = new RegExp(`^${head}-(\\d+)$`, 'i').exec(n.trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${head}-${String(max + 1).padStart(3, '0')}`;
}
