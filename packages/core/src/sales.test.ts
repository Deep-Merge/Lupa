import { describe, expect, it } from 'vitest';
import {
  checkAmendment, checkContractEdit, checkLine, checkQuoteAction, contractValueAt, funnel, lineTotals, normaliseOpportunity, quoteNumber, quoteState,
  quoteTotals, type AmendmentContext, type QuoteForAction,
} from './index.js';

describe('opportunities', () => {
  it('won forces 100 %, lost forces 0 % and needs a reason', () => {
    expect(normaliseOpportunity({ stage: 'WON', probability: 40, value: '100' })).toEqual({ value: { stage: 'WON', probability: 100, value: '100', lossReason: null } });
    expect(normaliseOpportunity({ stage: 'LOST', probability: 40, value: '100' })).toEqual({ error: 'lossReasonRequired' });
    expect(normaliseOpportunity({ stage: 'LOST', probability: 40, value: '100', lossReason: ' Precio ' })).toEqual({ value: { stage: 'LOST', probability: 0, value: '100', lossReason: 'Precio' } });
    expect(normaliseOpportunity({ stage: 'NEW', probability: 101, value: '1' })).toEqual({ error: 'probabilityRange' });
    expect(normaliseOpportunity({ stage: 'NEW', probability: 12.5, value: '1' })).toEqual({ error: 'probabilityRange' });
  });
  it('funnel: open and weighted values per currency, never mixed', () => {
    const f = funnel([
      { stage: 'PROPOSAL', probability: 50, value: '10000000', currency: 'COP' },
      { stage: 'NEGOTIATION', probability: 80, value: '20000000', currency: 'COP' },
      { stage: 'WON', probability: 100, value: '5000000', currency: 'COP' },
      { stage: 'PROPOSAL', probability: 50, value: '9000', currency: 'USD' },
    ], 'COP');
    expect(f).toEqual({ open: '30000000.00', weighted: '21000000.00', openCount: 2, negotiation: 1, won: 1, wonValue: '5000000.00' });
  });
});

describe('quotes', () => {
  const line = { description: 'Consultoría', quantity: '3', unitPrice: '1000000', discountPct: '10', taxPct: '19' };
  it('line totals: discount before tax, rounded to cents', () => {
    const t = lineTotals(line);
    expect([t.gross, t.discount, t.net, t.tax, t.total].map((x) => x.toFixed(2))).toEqual(['3000000.00', '300000.00', '2700000.00', '513000.00', '3213000.00']);
  });
  it('quote totals add the lines', () => {
    expect(quoteTotals([line, { ...line, quantity: '1', discountPct: '0', taxPct: '0' }])).toEqual({
      subtotal: '4000000.00', discount: '300000.00', taxBase: '3700000.00', tax: '513000.00', total: '4213000.00',
    });
  });
  it('rejects invalid lines', () => {
    expect(checkLine({ ...line, quantity: '0' })).toBe('lineInvalid');
    expect(checkLine({ ...line, discountPct: '120' })).toBe('lineInvalid');
    expect(checkLine({ ...line, description: ' ' })).toBe('lineInvalid');
    expect(checkLine(line)).toBeNull();
  });
  const q = (x: Partial<QuoteForAction> = {}): QuoteForAction => ({ status: 'DRAFT', issueDate: '2026-12-01', validUntil: '2026-12-31', total: '1000', lineCount: 1, ...x });
  it('send: only a draft with lines that has not expired', () => {
    expect(checkQuoteAction(q(), 'send', '2026-12-17')).toBeNull();
    expect(checkQuoteAction(q({ lineCount: 0, total: '0' }), 'send', '2026-12-17')).toBe('quoteNoLines');
    expect(checkQuoteAction(q({ validUntil: '2026-12-10' }), 'send', '2026-12-17')).toBe('quoteExpired');
    expect(checkQuoteAction(q({ status: 'SENT' }), 'send', '2026-12-17')).toBe('quoteNotDraft');
  });
  it('a sent quote past its date is expired: no acceptance, but a new version', () => {
    const sent = q({ status: 'SENT', validUntil: '2026-12-10' });
    expect(quoteState(sent, '2026-12-17')).toBe('EXPIRED');
    expect(checkQuoteAction(sent, 'accept', '2026-12-17', { evidence: 'Correo del cliente' })).toBe('quoteExpired');
    expect(checkQuoteAction(sent, 'newVersion', '2026-12-17')).toBeNull();
  });
  it('accepting needs evidence; rejecting needs a reason', () => {
    const sent = q({ status: 'SENT' });
    expect(checkQuoteAction(sent, 'accept', '2026-12-17')).toBe('evidenceRequired');
    expect(checkQuoteAction(sent, 'accept', '2026-12-17', { evidence: 'Orden de compra 4512' })).toBeNull();
    expect(checkQuoteAction(sent, 'reject', '2026-12-17')).toBe('reasonRequired');
  });
  it('converts once: to a contract, or to an amendment when it came from a change', () => {
    expect(checkQuoteAction(q({ status: 'ACCEPTED' }), 'toContract', '2026-12-17')).toBeNull();
    expect(checkQuoteAction(q({ status: 'ACCEPTED', contractId: 'k' }), 'toContract', '2026-12-17')).toBe('quoteConverted');
    expect(checkQuoteAction(q({ status: 'ACCEPTED', changeId: 'c' }), 'toContract', '2026-12-17')).toBe('quoteFromChange');
    expect(checkQuoteAction(q({ status: 'ACCEPTED', changeId: 'c' }), 'toAmendment', '2026-12-17')).toBeNull();
    expect(checkQuoteAction(q({ status: 'SENT' }), 'toContract', '2026-12-17')).toBe('quoteNotAccepted');
  });
  it('numbers per year', () => expect(quoteNumber(2026, 7)).toBe('COT-2026-007'));
});

describe('contract amendments', () => {
  const ctx: AmendmentContext = {
    contract: { status: 'ACTIVE', amount: '100000000', startDate: '2026-01-01', endDate: '2026-12-31' },
    projects: [{ id: 'p1', amount: '60000000', scheduled: '50000000' }, { id: 'p2', amount: '30000000', scheduled: '0' }],
    cutoff: '2026-12-17',
  };
  it('an addition is positive and dated on or before the cut-off', () => {
    expect(checkAmendment({ type: 'ADDITION', amount: '20000000', effectiveDate: '2026-12-01', projectId: 'p1' }, ctx)).toBeNull();
    expect(checkAmendment({ type: 'ADDITION', amount: '0', effectiveDate: '2026-12-01' }, ctx)).toBe('amountPositive');
    expect(checkAmendment({ type: 'ADDITION', amount: '1', effectiveDate: '2026-12-20' }, ctx)).toBe('amendmentFuture');
  });
  it('a reduction cannot go below what projects already hold', () => {
    expect(checkAmendment({ type: 'REDUCTION', amount: '10000000', effectiveDate: '2026-12-01' }, ctx)).toBeNull();
    expect(checkAmendment({ type: 'REDUCTION', amount: '10000001', effectiveDate: '2026-12-01' }, ctx)).toBe('amendmentBelowAssigned');
  });
  it('a project reduction cannot go below its scheduled instalments', () => {
    expect(checkAmendment({ type: 'REDUCTION', amount: '10000000', effectiveDate: '2026-12-01', projectId: 'p1' }, ctx)).toBeNull();
    expect(checkAmendment({ type: 'REDUCTION', amount: '10000001', effectiveDate: '2026-12-01', projectId: 'p1' }, ctx)).toBe('amendmentBelowScheduled');
    expect(checkAmendment({ type: 'REDUCTION', amount: '1', effectiveDate: '2026-12-01', projectId: 'other' }, ctx)).toBe('amendmentProjectContract');
  });
  it('an extension only moves the end date forward', () => {
    expect(checkAmendment({ type: 'EXTENSION', amount: '0', effectiveDate: '2026-12-01', newEndDate: '2027-03-31' }, ctx)).toBeNull();
    expect(checkAmendment({ type: 'EXTENSION', amount: '0', effectiveDate: '2026-12-01', newEndDate: '2026-11-30' }, ctx)).toBe('amendmentEndDate');
    expect(checkAmendment({ type: 'EXTENSION', amount: '0', effectiveDate: '2026-12-01' }, ctx)).toBe('amendmentEndDate');
  });
  it('only contracts in force take amendments', () => {
    expect(checkAmendment({ type: 'ADDITION', amount: '1', effectiveDate: '2026-12-01' }, { ...ctx, contract: { ...ctx.contract, status: 'DRAFT' } })).toBe('amendmentContractState');
  });
  it('value at a cut-off counts only amendments effective by then', () => {
    const am = [{ type: 'ADDITION' as const, amount: '20000000', effectiveDate: '2026-06-01' }, { type: 'REDUCTION' as const, amount: '5000000', effectiveDate: '2026-12-15' }];
    expect(contractValueAt('100000000', am, '2026-12-01')).toBe('120000000.00');
    expect(contractValueAt('100000000', am, '2026-12-17')).toBe('115000000.00');
  });
  it('after draft, value and end date change only through amendments', () => {
    const cur = { status: 'ACTIVE', amount: '100.00', endDate: '2026-12-31' };
    expect(checkContractEdit(cur, { amount: '100' })).toBeNull();
    expect(checkContractEdit(cur, { amount: '120' })).toBe('useAmendment');
    expect(checkContractEdit(cur, { endDate: '2027-01-31' })).toBe('useAmendment');
    expect(checkContractEdit({ ...cur, status: 'DRAFT' }, { amount: '120' })).toBeNull();
  });
});
