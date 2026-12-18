import { describe, expect, it } from 'vitest';
import {
  billActions, billCollection, checkBillAction, checkBillDraft, checkBillEdit, checkBillNumber, checkCommitment, checkReceipt, checkReversalOf,
  commitmentState, grossApplied, issueDates, nextBillNumber, splitVat, withholdingTotal,
} from './billing.js';
import { balance, credits, effective, metrics, type Instalment, type Payment } from './domain.js';

const pay = (o: Partial<Payment>): Payment => ({ id: 'x', projectId: 'P', direction: 'IN', instalmentId: 'I', amount: '0', withholding: '0', date: '2026-03-10', reference: 'r', status: 'CONFIRMED', ...o });

describe('bill lifecycle', () => {
  it('issues only from draft, and only when the linked deliverables are accepted', () => {
    expect(checkBillAction({ status: 'DRAFT' }, 'issue', { deliverables: [{ status: 'ACCEPTED' }] })).toBeNull();
    expect(checkBillAction({ status: 'DRAFT' }, 'issue', { deliverables: [{ status: 'ACCEPTED' }, { status: 'IN_REVIEW' }] })).toBe('deliverableNotAccepted');
    expect(checkBillAction({ status: 'DRAFT' }, 'issue')).toBeNull();
    expect(checkBillAction({ status: 'ISSUED' }, 'issue')).toBe('badTransition');
  });
  it('filing and correcting need a filing number; observing needs a reason', () => {
    expect(checkBillAction({ status: 'ISSUED' }, 'file', {})).toBe('filingNumberRequired');
    expect(checkBillAction({ status: 'ISSUED' }, 'file', { filingNumber: 'RAD-2026-118' })).toBeNull();
    expect(checkBillAction({ status: 'FILED' }, 'observe', { reason: 'no' })).toBe('reasonRequired');
    expect(checkBillAction({ status: 'FILED' }, 'observe', { reason: 'Falta la planilla PILA de marzo' })).toBeNull();
    expect(checkBillAction({ status: 'OBSERVED' }, 'correct', { filingNumber: 'RAD-2026-131' })).toBeNull();
    expect(checkBillAction({ status: 'FILED' }, 'accept')).toBeNull();
    expect(checkBillAction({ status: 'ACCEPTED' }, 'observe', { reason: 'too late now' })).toBe('badTransition');
  });
  it('cancel is blocked by payments or reservations, and needs a reason', () => {
    expect(checkBillAction({ status: 'FILED' }, 'cancel', { applied: '1', reason: 'Valor errado' })).toBe('cancelWithPayments');
    expect(checkBillAction({ status: 'FILED' }, 'cancel', { reserved: '5', reason: 'Valor errado' })).toBe('cancelWithReservations');
    expect(checkBillAction({ status: 'FILED' }, 'cancel', { applied: '0' })).toBe('reasonRequired');
    expect(checkBillAction({ status: 'FILED' }, 'cancel', { reason: 'Valor errado' })).toBeNull();
    expect(checkBillAction({ status: 'ACCEPTED' }, 'cancel', { reason: 'Valor errado' })).toBe('badTransition');
  });
  it('lists the open actions per status', () => {
    expect(billActions('DRAFT')).toEqual(['issue', 'cancel']);
    expect(billActions('FILED')).toEqual(['accept', 'observe', 'cancel']);
    expect(billActions('ACCEPTED')).toEqual([]);
  });
  it('locks value, dates and number after issue; notes stay editable', () => {
    expect(checkBillEdit('DRAFT', ['amount', 'number'])).toBeNull();
    expect(checkBillEdit('ISSUED', ['amount'])).toBe('billLocked');
    expect(checkBillEdit('FILED', ['dueDate'])).toBe('billLocked');
    expect(checkBillEdit('FILED', ['notes', 'concept'])).toBeNull();
  });
});

describe('bill values, dates and numbers', () => {
  it('value = base + VAT, > 0, due ≥ issue, never below what was applied', () => {
    const ok = { taxBase: '10000000', vat: '1900000', amount: '11900000', issueDate: '2026-03-01', dueDate: '2026-03-31' };
    expect(checkBillDraft(ok)).toBeNull();
    expect(checkBillDraft({ ...ok, vat: '1800000' })).toBe('billTaxMismatch');
    expect(checkBillDraft({ ...ok, dueDate: '2026-02-28' })).toBe('dueBeforeIssue');
    expect(checkBillDraft({ ...ok, taxBase: '0', vat: '0', amount: '0' })).toBe('amountPositive');
    expect(checkBillDraft(ok, '12000000')).toBe('belowApplied');
  });
  it('splits VAT at 19 % to the cent', () => {
    expect(splitVat('11900000', '19')).toEqual({ taxBase: '10000000.00', vat: '1900000.00' });
    expect(splitVat('100', '19')).toEqual({ taxBase: '84.03', vat: '15.97' });
    expect(splitVat('5000000', '0')).toEqual({ taxBase: '5000000.00', vat: '0.00' });
  });
  it('issue dates at the cut-off and re-dates the due date with the payment term', () => {
    expect(issueDates('2026-12-17', 30)).toEqual({ issueDate: '2026-12-17', dueDate: '2027-01-16' });
    expect(issueDates('2026-02-27', 2)).toEqual({ issueDate: '2026-02-27', dueDate: '2026-03-01' });
  });
  it('numbers PREFIX-PROJECT-### after the highest used, unique per company', () => {
    expect(nextBillNumber('CC', 'pgn', [])).toBe('CC-PGN-001');
    expect(nextBillNumber('CC', 'PGN', ['CC-PGN-001', 'cc-pgn-007', 'CC-OTRO-020', 'FE-99'])).toBe('CC-PGN-008');
    const used = [{ id: 'a', number: 'CC-PGN-001' }];
    expect(checkBillNumber(' cc-pgn-001 ', used)).toBe('duplicateBillNumber');
    expect(checkBillNumber('CC-PGN-001', used, 'a')).toBeNull();
  });
  it('derives paid, overdue and current for issued bills only', () => {
    expect(billCollection('DRAFT', '100', '2026-01-01', '2026-03-01')).toBeNull();
    expect(billCollection('FILED', '0', '2026-01-01', '2026-03-01')).toBe('PAID');
    expect(billCollection('FILED', '10', '2026-01-01', '2026-03-01')).toBe('OVERDUE');
    expect(billCollection('ISSUED', '10', '2026-03-01', '2026-03-01')).toBe('CURRENT');
  });
});

describe('payments with three withholdings', () => {
  const w = { retefuente: '1100000', reteica: '96600', reteiva: '285000' };
  it('gross applied = received + Retefuente + ReteICA + ReteIVA', () => {
    expect(grossApplied('10418400', w)).toBe('11900000.00');
    expect(withholdingTotal(w)).toBe('1481600.00');
  });
  const bill = { issueDate: '2026-03-01', balance: '11900000' };
  it('applies > 0 and ≤ balance, dated between issue and cut-off', () => {
    expect(checkReceipt({ amount: '10418400', date: '2026-03-20', ...w }, bill, '2026-03-31')).toBeNull();
    expect(checkReceipt({ amount: '10418401', date: '2026-03-20', ...w }, bill, '2026-03-31')).toBe('overpayment');
    expect(checkReceipt({ amount: '0', date: '2026-03-20', retefuente: '0', reteica: '0', reteiva: '0' }, bill, '2026-03-31')).toBe('amountPositive');
    expect(checkReceipt({ amount: '0', date: '2026-03-20', retefuente: '500', reteica: '0', reteiva: '0' }, bill, '2026-03-31')).toBeNull();
    expect(checkReceipt({ amount: '100', date: '2026-02-28', ...w }, bill, '2026-03-31')).toBe('paymentBeforeIssue');
    expect(checkReceipt({ amount: '100', date: '2026-04-01', ...w }, bill, '2026-03-31')).toBe('paymentAfterCutoff');
    expect(checkReceipt({ amount: '100', date: '2026-03-20', retefuente: '-1', reteica: '0', reteiva: '0' }, bill, '2026-03-31')).toBe('withholdingNegative');
  });
  it('leaves room for balances reserved by other orders', () => {
    expect(checkReceipt({ amount: '6000000', date: '2026-03-20', retefuente: '0', reteica: '0', reteiva: '0' }, { ...bill, reservedByOthers: '6000000' }, '2026-03-31')).toBe('overpayment');
    expect(checkReceipt({ amount: '5900000', date: '2026-03-20', retefuente: '0', reteica: '0', reteiva: '0' }, { ...bill, reservedByOthers: '6000000' }, '2026-03-31')).toBeNull();
  });
  it('reversal needs a reason and a date between the payment and today', () => {
    expect(checkReversalOf({ date: '2026-03-20' }, 'x', '2026-03-25', '2026-12-17')).toBe('reasonRequired');
    expect(checkReversalOf({ date: '2026-03-20' }, 'Cheque devuelto', '2026-03-19', '2026-12-17')).toBe('reversalBeforePayment');
    expect(checkReversalOf({ date: '2026-03-20' }, 'Cheque devuelto', '2026-12-18', '2026-12-17')).toBe('reversalAfterToday');
    expect(checkReversalOf({ date: '2026-03-20' }, 'Cheque devuelto', '2026-03-20', '2026-12-17')).toBeNull();
  });
});

describe('effective payments at a cut-off (requirements 3.2)', () => {
  const i: Instalment = { id: 'I', projectId: 'P', amount: '1000', issueDate: '2026-03-01', dueDate: '2026-03-31', status: 'ISSUED' };
  const reversed = pay({ amount: '400', date: '2026-03-10', status: 'REVERSED', originalStatus: 'CONFIRMED', reversalDate: '2026-04-15' });
  it('a confirmed payment that was reversed counts only until its reversal date', () => {
    expect(effective(reversed, '2026-03-31')).toBe(true);
    expect(effective(reversed, '2026-04-15')).toBe(false);
    expect(effective(reversed, '2026-03-09')).toBe(false);
    expect(credits(i, [reversed], '2026-03-31').toFixed(2)).toBe('400.00');
    expect(balance(i, [reversed], '2026-05-01').toFixed(2)).toBe('1000.00');
  });
  it('a recorded payment reversed before confirmation never counted', () => {
    expect(effective(pay({ status: 'REVERSED', originalStatus: 'RECORDED', reversalDate: '2026-04-15' }), '2026-03-31')).toBe(false);
    expect(effective(pay({ status: 'RECORDED' }), '2026-12-31')).toBe(false);
  });
  it('metrics use the same rule, so past figures do not move', () => {
    const l = { projects: [{ id: 'P', clientId: 'C', currency: 'COP' as const, amount: '1000', costBudget: '0' }], instalments: [i], payments: [reversed], expenses: [] };
    expect(metrics(l, '2026-03-31').received).toBe('400.00');
    expect(metrics(l, '2026-04-30').received).toBe('0.00');
  });
});

describe('collection commitments', () => {
  it('amount ≤ balance and promised on or after contact', () => {
    expect(checkCommitment({ amount: '500', contactDate: '2026-04-01', promisedDate: '2026-04-15' }, '1000')).toBeNull();
    expect(checkCommitment({ amount: '1500', contactDate: '2026-04-01', promisedDate: '2026-04-15' }, '1000')).toBe('commitmentExceedsBalance');
    expect(checkCommitment({ amount: '500', contactDate: '2026-04-10', promisedDate: '2026-04-01' }, '1000')).toBe('promiseBeforeContact');
    expect(checkCommitment({ amount: '0', contactDate: '2026-04-01', promisedDate: '2026-04-01' }, '1000')).toBe('amountPositive');
  });
  it('a pending promise past its date shows as broken', () => {
    expect(commitmentState({ status: 'PENDING', promisedDate: '2026-04-15' }, '2026-04-16')).toBe('BROKEN');
    expect(commitmentState({ status: 'PENDING', promisedDate: '2026-04-15' }, '2026-04-15')).toBe('PENDING');
    expect(commitmentState({ status: 'KEPT', promisedDate: '2026-04-15' }, '2026-05-01')).toBe('KEPT');
  });
});
