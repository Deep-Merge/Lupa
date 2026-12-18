import { describe, expect, it } from 'vitest';
import { availableBudget, checkOrderAction, checkOrderDraft, checkSettlement, committed, nextOrderNumber, orderBalance, orderState, type OrderLike } from './orders.js';
import { effectiveCost, metrics } from './domain.js';

const order = (o: Partial<OrderLike>): OrderLike => ({ id: 'o1', type: 'EXPENSE', status: 'REQUESTED', amount: '4000000', requestDate: '2026-05-01', requestedBy: 'lead', ...o });
const fin = { userId: 'fin', role: 'FINANCE' as const };

describe('order approval', () => {
  it('separates duties: the requester never approves, and only Director or Finance do', () => {
    expect(checkOrderAction(order({ requestedBy: 'fin' }), 'approve', { ...fin, available: '9e9' })).toBe('sameRequester');
    expect(checkOrderAction(order({}), 'approve', { userId: 'x', role: 'PROJECT_LEAD', available: '9e9' })).toBe('approverRole');
    expect(checkOrderAction(order({}), 'approve', { userId: 'x', role: 'SALES', available: '9e9' })).toBe('approverRole');
    expect(checkOrderAction(order({}), 'approve', { userId: 'dir', role: 'DIRECTOR', available: '9e9' })).toBeNull();
  });
  it('an expense order fits the available budget: budget − paid − other committed orders', () => {
    // 10 M budget − 5 M paid − 2 M committed by another order = 3 M available.
    const others = [{ id: 'o2', status: 'APPROVED' as const, amount: '2500000', settled: '500000' }, { id: 'o3', status: 'REQUESTED' as const, amount: '9000000', settled: '0' }];
    const avail = availableBudget('10000000', '5000000', committed(others, 'o1'));
    expect(avail).toBe('3000000.00');
    expect(checkOrderAction(order({ amount: '3000001' }), 'approve', { ...fin, available: avail })).toBe('budgetExceeded');
    expect(checkOrderAction(order({ amount: '3000000' }), 'approve', { ...fin, available: avail })).toBeNull();
  });
  it('an income order can’t reserve more than the bill balance left by other orders', () => {
    expect(checkOrderAction(order({ type: 'INCOME', amount: '6000000' }), 'approve', { ...fin, billRoom: '5000000' })).toBe('reservationExceeded');
    expect(checkOrderAction(order({ type: 'INCOME', amount: '5000000' }), 'approve', { ...fin, billRoom: '5000000' })).toBeNull();
  });
  it('reject needs an approver and a reason; cancel needs a reason; schedule on or after the request', () => {
    expect(checkOrderAction(order({}), 'reject', { ...fin, reason: 'no' })).toBe('reasonRequired');
    expect(checkOrderAction(order({}), 'reject', { userId: 'lead', role: 'PROJECT_LEAD', reason: 'Sin presupuesto' })).toBe('approverRole');
    expect(checkOrderAction(order({}), 'reject', { ...fin, reason: 'Sin presupuesto' })).toBeNull();
    expect(checkOrderAction(order({ status: 'APPROVED' }), 'cancel', { ...fin })).toBe('reasonRequired');
    expect(checkOrderAction(order({ status: 'APPROVED' }), 'schedule', { ...fin, scheduledDate: '2026-04-30' })).toBe('scheduleBeforeRequest');
    expect(checkOrderAction(order({ status: 'APPROVED' }), 'schedule', { ...fin, scheduledDate: '2026-05-20' })).toBeNull();
    expect(checkOrderAction(order({ status: 'SETTLED' as never }), 'approve', fin)).toBe('badTransition');
    expect(checkOrderAction(order({ status: 'DRAFT' }), 'request', fin)).toBeNull();
  });
  it('drafts need a value, a sensible schedule and, for income, a bill', () => {
    expect(checkOrderDraft({ type: 'INCOME', amount: '1', requestDate: '2026-05-01' })).toBe('orderNeedsBill');
    expect(checkOrderDraft({ type: 'EXPENSE', amount: '0', requestDate: '2026-05-01' })).toBe('amountPositive');
    expect(checkOrderDraft({ type: 'EXPENSE', amount: '1', requestDate: '2026-05-01', scheduledDate: '2026-04-01' })).toBe('scheduleBeforeRequest');
  });
});

describe('settlement and derived state', () => {
  it('Partly paid and Settled are calculated from what was settled', () => {
    expect(orderState({ status: 'SCHEDULED', amount: '100' }, '0')).toBe('SCHEDULED');
    expect(orderState({ status: 'SCHEDULED', amount: '100' }, '40')).toBe('PARTLY_PAID');
    expect(orderState({ status: 'SCHEDULED', amount: '100' }, '100')).toBe('SETTLED');
    expect(orderState({ status: 'CANCELLED', amount: '100' }, '40')).toBe('CANCELLED');
    expect(orderBalance({ status: 'SCHEDULED', amount: '100' }, '40')).toBe('60.00');
    expect(orderBalance({ status: 'CANCELLED', amount: '100' }, '40')).toBe('0.00');
  });
  it('a settlement is ≤ the balance, dated between the request and the cut-off', () => {
    const o = { status: 'SCHEDULED' as const, requestDate: '2026-05-01' };
    expect(checkSettlement(o, { gross: '61', date: '2026-05-10' }, '60', '2026-06-01')).toBe('settlementExceeded');
    expect(checkSettlement(o, { gross: '60', date: '2026-06-02' }, '60', '2026-06-01')).toBe('paymentAfterCutoff');
    expect(checkSettlement(o, { gross: '60', date: '2026-04-30' }, '60', '2026-06-01')).toBe('settlementBeforeRequest');
    expect(checkSettlement(o, { gross: '60', date: '2026-05-10' }, '60', '2026-06-01')).toBeNull();
    expect(checkSettlement({ ...o, status: 'REQUESTED' }, { gross: '1', date: '2026-05-10' }, '60', '2026-06-01')).toBe('orderNotOpen');
  });
  it('numbers OI-### and OE-### per company', () => {
    expect(nextOrderNumber('INCOME', [])).toBe('OI-001');
    expect(nextOrderNumber('EXPENSE', ['OE-004', 'oe-010', 'OI-099'])).toBe('OE-011');
  });
});

describe('effective cost at a cut-off (requirements 3.2)', () => {
  const e = { id: 'e', projectId: 'P', amount: '700', date: '2026-05-10', status: 'REVERSED' as const, reversalDate: '2026-06-15' };
  it('a paid cost that was reversed counts until its reversal date', () => {
    expect(effectiveCost(e, '2026-05-31')).toBe(true);
    expect(effectiveCost(e, '2026-06-15')).toBe(false);
    expect(effectiveCost({ ...e, status: 'PENDING' }, '2026-12-31')).toBe(false);
    const l = { projects: [{ id: 'P', clientId: 'C', currency: 'COP' as const, amount: '1000', costBudget: '900' }], instalments: [], payments: [], expenses: [e] };
    expect(metrics(l, '2026-05-31').cost).toBe('700.00');
    expect(metrics(l, '2026-07-01').cost).toBe('0.00');
  });
});
