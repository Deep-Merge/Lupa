import { describe, expect, it } from 'vitest';
import {
  agingBucket, balance, checkBill, checkInstalment, checkPayment, checkPaymentEdit, checkProjectAllocation, checkReversal,
  credits, formatCompact, formatMoney, instalmentState, metrics, monthlyFlow,
  type Instalment, type Payment, type Project,
} from './index.js';

const cutoff = '2026-12-16';
const pgn: Project = { id: 'p1', clientId: 'c1', contractId: 'k1', currency: 'COP', amount: '60000000', costBudget: '30000000' };
const ins = (id: string, amount: string, issue: string, due: string, status: Instalment['status'] = 'ISSUED'): Instalment =>
  ({ id, projectId: 'p1', amount, issueDate: issue, dueDate: due, status });
const pay = (id: string, instalmentId: string | null, amount: string, withholding = '0', status: Payment['status'] = 'CONFIRMED', date = '2026-11-20', direction: Payment['direction'] = 'IN'): Payment =>
  ({ id, projectId: 'p1', direction, instalmentId, amount, withholding, date, reference: 'REF-' + id, status });

describe('instalment balance and state', () => {
  const e2 = ins('e2', '14000000', '2026-11-01', '2026-11-30');
  it('reserves undated instalments without counting them as billed or overdue', () => {
    const pending: Instalment = { ...e2, status: 'PLANNED', issueDate: null, dueDate: null };
    expect(checkInstalment(pending, pgn, [], null, [])).toBeNull();
    expect(checkInstalment({ ...pending, issueDate: cutoff }, pgn, [], null, [])).toBe('instalmentDatesRequired');
    expect(checkInstalment({ ...pending, dueDate: cutoff }, pgn, [], null, [])).toBe('instalmentDatesRequired');
    expect(checkInstalment({ ...pending, status: 'ISSUED' }, pgn, [], pending, [])).toBe('instalmentDatesRequired');
    expect(checkInstalment({ ...pending, status: 'CANCELLED' }, pgn, [], pending, [])).toBeNull();
    expect(checkInstalment({ ...pending, id: 'extra', amount: '47000000' }, pgn, [pending], null, [])).toBe('projectExceeded');
    expect(instalmentState(pending, [], cutoff)).toBe('PLANNED');
    expect(metrics({ projects: [pgn], instalments: [pending], payments: [], expenses: [] }, cutoff))
      .toMatchObject({ billed: '0.00', receivable: '0.00', overdue: '0.00', received: '0.00' });
  });
  it('withholding settles debt: 13.44M cash + 0.56M retención = paid', () => {
    const ps = [pay('a', 'e2', '13440000', '560000')];
    expect(credits(e2, ps, cutoff).toFixed(0)).toBe('14000000');
    expect(balance(e2, ps, cutoff).toFixed(0)).toBe('0');
    expect(instalmentState(e2, ps, cutoff)).toBe('PAID');
  });
  it('recorded and reversed payments do not count', () => {
    const ps = [pay('a', 'e2', '5000000', '0', 'RECORDED'), pay('b', 'e2', '5000000', '0', 'REVERSED')];
    expect(instalmentState(e2, ps, cutoff)).toBe('OVERDUE');
  });
  it('partial, issued, planned, cancelled', () => {
    const e3 = ins('e3', '10000000', '2026-12-01', '2026-12-31');
    expect(instalmentState(e3, [], cutoff)).toBe('ISSUED');
    expect(instalmentState(e3, [pay('a', 'e3', '1000000')], cutoff)).toBe('PARTIAL');
    expect(instalmentState(ins('f', '1', '2027-01-01', '2027-01-31'), [], cutoff)).toBe('PLANNED');
    expect(instalmentState(ins('g', '1', '2026-01-01', '2026-01-31', 'CANCELLED'), [], cutoff)).toBe('CANCELLED');
  });
  it('exact decimals: 0.1 + 0.2 style sums stay exact', () => {
    const i = ins('u', '0.30', '2026-11-01', '2026-12-31');
    expect(balance(i, [pay('a', 'u', '0.10'), pay('b', 'u', '0.20')], cutoff).toFixed(2)).toBe('0.00');
  });
});

describe('aging', () => {
  it('buckets by days late', () => {
    expect(agingBucket('2026-12-16', cutoff)).toBe('CURRENT');
    expect(agingBucket('2026-11-30', cutoff)).toBe('D1_30');
    expect(agingBucket('2026-10-20', cutoff)).toBe('D31_60');
    expect(agingBucket('2026-09-20', cutoff)).toBe('D61_90');
    expect(agingBucket('2026-01-01', cutoff)).toBe('D90_PLUS');
  });
});

describe('metrics', () => {
  const instalments = [
    ins('a', '12000000', '2026-07-01', '2026-07-15'),
    ins('b', '14000000', '2026-11-01', '2026-11-30'),
    ins('c', '10000000', '2026-12-01', '2026-12-31'),
    ins('d', '24000000', '2027-02-01', '2027-02-28', 'PLANNED'),
  ];
  const payments = [
    pay('1', 'a', '12000000', '0', 'RECONCILED', '2026-07-10'),
    pay('2', 'b', '6720000', '280000', 'CONFIRMED', '2026-12-05'),
    pay('3', null, '3000000', '0', 'CONFIRMED', '2026-12-10', 'OUT'),
  ];
  const m = metrics({ projects: [pgn], instalments, payments, expenses: [{ id: 'x', projectId: 'p1', amount: '3000000', date: '2026-12-10', status: 'PAID' }] }, cutoff);
  it('computes the dashboard figures', () => {
    expect(m.contracted).toBe('60000000.00');
    expect(m.received).toBe('18720000.00');
    expect(m.withholding).toBe('280000.00');
    expect(m.billed).toBe('36000000.00');
    expect(m.receivable).toBe('17000000.00');
    expect(m.overdue).toBe('7000000.00');
    expect(m.current).toBe('10000000.00');
    expect(m.toBill).toBe('24000000.00');
    expect(m.cash).toBe('15720000.00');
    expect(m.aging.D1_30).toBe('7000000.00');
  });
  it('refuses to mix currencies', () => {
    expect(() => metrics({ projects: [pgn, { ...pgn, id: 'p2', currency: 'USD' }], instalments: [], payments: [], expenses: [] }, cutoff)).toThrow();
  });
  it('monthly flow', () => {
    const f = monthlyFlow({ projects: [pgn], instalments, payments, expenses: [] }, cutoff, 6);
    expect(f.map((x) => x.month)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(f[0].in).toBe('12000000.00');
    expect(f[5]).toEqual({ month: '2026-12', in: '6720000.00', out: '3000000.00' });
  });
});

describe('rules', () => {
  const e2 = ins('e2', '14000000', '2026-11-01', '2026-11-30');
  const base = { projectId: 'p1', direction: 'IN' as const, instalmentId: 'e2', withholding: '0', reference: 'TRX-1' };
  it('blocks overpayment, counting withholding', () => {
    expect(checkPayment({ ...base, amount: '13440000', withholding: '560000' }, e2, [])).toBeNull();
    expect(checkPayment({ ...base, amount: '13440000', withholding: '560001' }, e2, [])).toBe('overpayment');
    expect(checkPayment({ ...base, amount: '7000001' }, e2, [pay('a', 'e2', '7000000')])).toBe('overpayment');
  });
  it('blocks duplicate references unless reversed', () => {
    const prev = { ...pay('a', 'e2', '1'), reference: 'trx-1' };
    expect(checkPayment({ ...base, amount: '1' }, e2, [prev])).toBe('duplicateReference');
    expect(checkPayment({ ...base, amount: '1' }, e2, [{ ...prev, status: 'REVERSED' }])).toBeNull();
  });
  it('withholding needs an instalment; outflows carry none', () => {
    expect(checkPayment({ ...base, instalmentId: null, amount: '1', withholding: '1' }, null, [])).toBe('withholdingNeedsInstalment');
    expect(checkPayment({ ...base, direction: 'OUT', instalmentId: null, amount: '1', withholding: '1' }, null, [])).toBe('outflowWithholding');
  });
  it('only issued instalments take payments', () => {
    expect(checkPayment({ ...base, amount: '1' }, { ...e2, status: 'PLANNED' }, [])).toBe('instalmentNotIssued');
  });
  it('confirmed payments are locked, reversal needs a reason', () => {
    expect(checkPaymentEdit({ status: 'CONFIRMED' })).toBe('paymentLocked');
    expect(checkPaymentEdit({ status: 'RECORDED' })).toBeNull();
    expect(checkReversal('')).toBe('reasonRequired');
    expect(checkReversal('Referencia equivocada')).toBeNull();
  });
  it('instalments fit inside the project and keep applied money', () => {
    const sib = [{ id: 'a', amount: '50000000', status: 'ISSUED' as const }];
    expect(checkInstalment({ ...e2, amount: '10000001' }, pgn, sib, null, [])).toBe('projectExceeded');
    expect(checkInstalment({ ...e2, amount: '10000000' }, pgn, sib, null, [])).toBeNull();
    expect(checkInstalment({ ...e2, status: 'CANCELLED' }, pgn, [], e2, [pay('a', 'e2', '1')])).toBe('cancelWithPayments');
    expect(checkInstalment({ ...e2, amount: '5' }, pgn, [], e2, [pay('a', 'e2', '6')])).toBe('belowApplied');
    expect(checkInstalment({ ...e2, dueDate: '2026-10-01' }, pgn, [], null, [])).toBe('dueBeforeIssue');
  });
  it('projects fit inside their contract, same client and currency', () => {
    const k = { id: 'k1', clientId: 'c1', currency: 'COP' as const, amount: '100000000', startDate: '2026-01-01' };
    expect(checkProjectAllocation(pgn, k, [{ id: 'x', amount: '40000000', contractId: 'k1' }])).toBeNull();
    expect(checkProjectAllocation(pgn, k, [{ id: 'x', amount: '40000001', contractId: 'k1' }])).toBe('contractExceeded');
    expect(checkProjectAllocation({ ...pgn, currency: 'USD' }, k, [])).toBe('contractMismatch');
  });
  it('one active cuenta de cobro per instalment', () => {
    expect(checkBill({ instalmentId: 'e2', amount: '14000000' }, e2, [{ id: 'b1', instalmentId: 'e2', status: 'FILED' }])).toBe('activeBillExists');
    expect(checkBill({ instalmentId: 'e2', amount: '14000000' }, e2, [{ id: 'b1', instalmentId: 'e2', status: 'CANCELLED' }])).toBeNull();
    expect(checkBill({ instalmentId: 'e2', amount: '14000001' }, e2, [])).toBe('billExceedsInstalment');
  });
});

describe('formatting', () => {
  it('formats in both languages', () => {
    expect(formatMoney('14000000', 'COP', 'es')).toBe('$ 14.000.000');
    expect(formatMoney('14000000', 'COP', 'en')).toBe('COP 14,000,000');
    expect(formatMoney('20000', 'USD', 'en')).toBe('USD 20,000.00');
    expect(formatCompact('70000000', 'COP', 'es')).toBe('$ 70,0 M');
    expect(formatCompact('70000000', 'COP', 'en')).toBe('COP 70.0M');
  });
});
