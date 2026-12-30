/**
 * M4 "done when": P1 steps 5–12 run end to end. Instalment plan → deliverable accepted → bill issued
 * (locked, re-dated) → filed → observed → corrected → accepted; supports with PDFs; payments with three
 * withholdings, confirmed, reconciled and reversed; receivables, aging and commitments.
 */
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import * as s from '../src/db/schema.js';
import { freshDb, signIn, startApp } from './helpers.js';

const PASS = 'billing-test-password-2026';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const shift = (n: number) => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

describe('sales to cash P1 steps 5–12 (e2e)', () => {
  let app: INestApplication;
  let end: () => Promise<void>;
  let fin: Awaited<ReturnType<typeof signIn>>;
  let lead: Awaited<ReturnType<typeof signIn>>;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const t = await freshDb('lupa_test_billing');
    end = () => t.pool.end();
    const hash = await new PasswordHasher().hash(PASS);
    const [co] = await t.db.select().from(s.companies);
    await t.db.update(s.companies).set({ paymentTermDays: 30 });
    await t.db.insert(s.users).values([
      { email: 'fin@t.test', name: 'Finanzas', role: 'FINANCE', status: 'ACTIVE', passwordHash: hash },
      { email: 'lead@t.test', name: 'Líder', role: 'PROJECT_LEAD', companyId: co.id, status: 'ACTIVE', passwordHash: hash },
    ]);
    const [cl] = await t.db.insert(s.clients).values({ companyId: co.id, name: 'Cliente Cobro', type: 'PUBLIC' }).returning();
    const [k] = await t.db.insert(s.contracts).values({ companyId: co.id, clientId: cl.id, code: 'COB-1', name: 'Contrato cobro', type: 'SERVICES', currency: 'COP', amount: '50000000', baseAmount: '50000000', startDate: shift(-90), status: 'ACTIVE' }).returning();
    const [p] = await t.db.insert(s.projects).values({ companyId: co.id, clientId: cl.id, contractId: k.id, code: 'COB', name: 'Proyecto cobro', currency: 'COP', amount: '50000000', costBudget: '10000000', status: 'ACTIVE' }).returning();
    const [plan] = await t.db.insert(s.projects).values({ companyId: co.id, clientId: cl.id, code: 'PLAN', name: 'Plan sin fechas', currency: 'COP', amount: '1000000', status: 'ACTIVE' }).returning();
    Object.assign(ids, { project: p.id, company: co.id, plan: plan.id });
    app = await startApp(t.url);
    fin = await signIn(app, 'fin@t.test', PASS);
    lead = await signIn(app, 'lead@t.test', PASS);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await end?.();
  });

  const P = () => `/projects/${ids.project}`;

  it('5. instalment plan: total never above the project value', async () => {
    const a = await fin.post(`${P()}/instalments`).send({ name: 'Cuota 1', amount: '23800000', issueDate: shift(-40), dueDate: shift(-10) });
    expect(a.status).toBe(201);
    const b = await fin.post(`${P()}/instalments`).send({ name: 'Cuota 2', amount: '26200000', issueDate: shift(5), dueDate: shift(35) });
    expect(b.status).toBe(201);
    expect((await fin.post(`${P()}/instalments`).send({ name: 'Cuota 3', amount: '1', issueDate: shift(5), dueDate: shift(35) })).body.code).toBe('projectExceeded');
    Object.assign(ids, { i1: a.body.id, i2: b.body.id });
  });

  it('6–7. a bill issues only once its deliverable is accepted; then it locks and re-dates', async () => {
    const d = await fin.post(`${P()}/deliverables`).send({ name: 'Informe 1', instalmentId: ids.i1, status: 'IN_REVIEW' });
    expect(d.status).toBe(201);
    const bill = await fin.post('/bills').send({ instalmentId: ids.i1, taxBase: '20000000', vat: '3800000', issueDate: shift(-40), dueDate: shift(-10) });
    expect(bill.status).toBe(201);
    expect(bill.body).toMatchObject({ number: 'CC-COB-001', amount: '23800000.00', status: 'DRAFT' });
    ids.bill = bill.body.id;
    // A draft still edits; the base and VAT must add up.
    expect((await fin.patch(`/bills/${ids.bill}`).send({ taxBase: '20000000', vat: '3700000' })).status).toBe(200);
    expect((await fin.patch(`/bills/${ids.bill}`).send({ vat: '3800000' })).body.amount).toBe('23800000.00');
    expect((await fin.patch(`/bills/${ids.bill}`).send({ taxBase: '30000000' })).body.code).toBe('billExceedsInstalment');

    expect((await fin.post(`/bills/${ids.bill}/actions/issue`).send({})).body.code).toBe('deliverableNotAccepted');
    await fin.patch(`${P()}/deliverables/${d.body.id}`).send({ status: 'ACCEPTED', evidence: 'Acta 1', acceptedAt: today });
    const issued = await fin.post(`/bills/${ids.bill}/actions/issue`).send({});
    expect(issued.status).toBe(200);
    expect(issued.body).toMatchObject({ status: 'ISSUED', issueDate: today, dueDate: shift(30) });
    expect((await fin.patch(`/bills/${ids.bill}`).send({ taxBase: '19000000' })).body.code).toBe('billLocked');
    expect((await fin.patch(`/bills/${ids.bill}`).send({ notes: 'Enviada por correo' })).status).toBe(200);
    // Its instalment now counts in receivables at the bill's value and dates.
    const r = (await fin.get('/receivables')).body;
    expect(r.rows).toEqual([expect.objectContaining({ billId: ids.bill, balance: '23800000.00', dueDate: shift(30) })]);
  });

  it('8. filed (filing number) → observed (reason) → corrected → accepted', async () => {
    expect((await fin.post(`/bills/${ids.bill}/actions/file`).send({})).body.code).toBe('filingNumberRequired');
    expect((await fin.post(`/bills/${ids.bill}/actions/file`).send({ filingNumber: 'RAD-2026-118' })).body.status).toBe('FILED');
    expect((await fin.post(`/bills/${ids.bill}/actions/observe`).send({ reason: 'x' })).body.code).toBe('reasonRequired');
    expect((await fin.post(`/bills/${ids.bill}/actions/observe`).send({ reason: 'Falta la planilla PILA' })).body).toMatchObject({ status: 'OBSERVED', observation: 'Falta la planilla PILA' });
    expect((await fin.post(`/bills/${ids.bill}/actions/accept`).send({})).body.code).toBe('badTransition');
    expect((await fin.post(`/bills/${ids.bill}/actions/correct`).send({ filingNumber: 'RAD-2026-131' })).body).toMatchObject({ status: 'FILED', filingNumber: 'RAD-2026-131', observation: null });
    expect((await fin.post(`/bills/${ids.bill}/actions/accept`).send({})).body.status).toBe('ACCEPTED');
    expect((await fin.post(`/bills/${ids.bill}/actions/nope`).send({})).status).toBe(404);
  });

  it('supports: four PDFs, kept in the project file, replace and remove', async () => {
    const d = (await fin.get(`/bills/${ids.bill}`)).body;
    expect(d.supports).toHaveLength(4);
    const sup = d.supports.find((x: { kind: string }) => x.kind === 'PILA');
    const bad = await fin.post(`/bills/${ids.bill}/supports/${sup.id}/file`).attach('file', Buffer.from('not a pdf'), { filename: 'x.pdf', contentType: 'application/pdf' });
    expect(bad.body.code).toBe('pdfOnly');
    const up = await fin.post(`/bills/${ids.bill}/supports/${sup.id}/file`).attach('file', PDF, { filename: 'pila.pdf', contentType: 'application/pdf' });
    expect(up.status).toBe(201);
    const again = await fin.post(`/bills/${ids.bill}/supports/${sup.id}/file`).attach('file', PDF, { filename: 'pila-v2.pdf', contentType: 'application/pdf' });
    expect(again.body).toMatchObject({ documentId: up.body.documentId, version: 2 });
    const after = (await fin.get(`/bills/${ids.bill}`)).body.supports.find((x: { id: string }) => x.id === sup.id);
    expect(after).toMatchObject({ done: true, version: 2, fileName: 'pila-v2.pdf' });
    // The same file is the project's document, not a copy.
    const docs = (await fin.get(P())).body.documents;
    expect(docs.filter((x: { id: string }) => x.id === up.body.documentId)).toHaveLength(1);
    expect((await fin.get(`/documents/${up.body.documentId}/versions/2`)).status).toBe(200);
    expect((await fin.del(`/bills/${ids.bill}/supports/${sup.id}/file`)).status).toBe(204);
    expect((await fin.get(`/bills/${ids.bill}`)).body.supports.find((x: { id: string }) => x.id === sup.id)).toMatchObject({ done: false, documentId: null });
    expect((await fin.get(`/bills/${ids.bill}/pdf?lang=en`)).headers['content-type']).toContain('application/pdf');
  });

  it('10. payment with three withholdings: dates, balance and unique reference', async () => {
    const base = { projectId: ids.project, instalmentId: ids.i1, date: today, method: 'TRANSFER' };
    expect((await fin.post('/payments').send({ ...base, amount: '23000000', retefuente: '1000000', reference: 'TRX-1' })).body.code).toBe('overpayment');
    expect((await fin.post('/payments').send({ ...base, date: shift(-1), amount: '1000', reference: 'TRX-0' })).body.code).toBe('paymentBeforeIssue');
    expect((await fin.post('/payments').send({ ...base, date: shift(1), amount: '1000', reference: 'TRX-0' })).body.code).toBe('paymentAfterCutoff');
    // 10.418.400 in bank + 1.100.000 + 96.600 + 285.000 withheld = 11.900.000 applied.
    const p = await fin.post('/payments').send({ ...base, amount: '10418400', retefuente: '1100000', reteica: '96600', reteiva: '285000', reference: 'TRX-1' });
    expect(p.status).toBe(201);
    expect(p.body).toMatchObject({ status: 'RECORDED', withholding: '1481600.00', retefuente: '1100000.00' });
    ids.pay1 = p.body.id;
    expect((await fin.post('/payments').send({ ...base, amount: '100', reference: 'trx-1' })).body.code).toBe('duplicateReference');
    // Recorded payments don't count yet, but they do hold the balance against overpayment.
    expect((await fin.get('/receivables')).body.rows[0].balance).toBe('23800000.00');
    expect((await fin.post('/payments').send({ ...base, amount: '11900001', reference: 'TRX-2' })).body.code).toBe('overpayment');
    expect((await fin.post(`/payments/${ids.pay1}/status`).send({ status: 'CONFIRMED' })).body.status).toBe('CONFIRMED');
    expect((await fin.patch(`/payments/${ids.pay1}`).send({ amount: '1' })).body.code).toBe('paymentLocked');
    const r = (await fin.get('/receivables')).body.rows[0];
    expect(r.balance).toBe('11900000.00');
    const b = (await fin.get(`/bills/${ids.bill}`)).body;
    expect(b).toMatchObject({ paid: '11900000.00', balance: '11900000.00', collection: 'CURRENT' });
  });

  it('11. reconcile, or reverse with a reason and date; it counted until the reversal', async () => {
    const p2 = await fin.post('/payments').send({ projectId: ids.project, instalmentId: ids.i1, date: today, amount: '5000000', reference: 'TRX-3', confirmed: true });
    expect(p2.body.status).toBe('CONFIRMED');
    expect((await fin.post(`/payments/${ids.pay1}/status`).send({ status: 'RECONCILED' })).body.status).toBe('RECONCILED');
    expect((await fin.post(`/payments/${p2.body.id}/status`).send({ status: 'REVERSED', reason: 'no' })).body.code).toBe('reasonRequired');
    expect((await fin.post(`/payments/${p2.body.id}/status`).send({ status: 'REVERSED', reason: 'Cheque devuelto', date: shift(-1) })).body.code).toBe('reversalBeforePayment');
    const rev = await fin.post(`/payments/${p2.body.id}/status`).send({ status: 'REVERSED', reason: 'Cheque devuelto' });
    expect(rev.body).toMatchObject({ status: 'REVERSED', originalStatus: 'CONFIRMED', reversalDate: today });
    expect((await fin.get('/receivables')).body.rows[0].balance).toBe('11900000.00');
    // A bill with payments can't be cancelled.
    expect((await fin.post(`/bills/${ids.bill}/actions/cancel`).send({ reason: 'Valor errado' })).body.code).toBe('badTransition');
  });

  it('12. receivables: commitments (≤ balance, broken when late), to bill, export', async () => {
    expect((await fin.post(`/bills/${ids.bill}/commitments`).send({ contactDate: shift(-5), promisedDate: shift(-1), amount: '20000000' })).body.code).toBe('commitmentExceedsBalance');
    const c = await fin.post(`/bills/${ids.bill}/commitments`).send({ contactDate: shift(-5), promisedDate: shift(-1), amount: '6000000', notes: 'Tesorería promete pago' });
    expect(c.status).toBe(201);
    const list = (await fin.get('/commitments')).body;
    expect(list[0]).toMatchObject({ id: c.body.id, state: 'BROKEN', billNumber: 'CC-COB-001' });
    const r = (await fin.get('/receivables')).body;
    expect(r.summary.brokenCommitments).toBe(1);
    expect(r.rows[0].commitment).toMatchObject({ state: 'BROKEN' });
    expect(r.toBill).toEqual([expect.objectContaining({ id: ids.i2, draftBillId: null })]);
    expect((await fin.patch(`/commitments/${c.body.id}`).send({ status: 'KEPT' })).body.status).toBe('KEPT');
    expect((await fin.patch(`/commitments/${c.body.id}`).send({ notes: 'x' })).body.code).toBe('commitmentClosed');
    const csv = await fin.get('/export/receivables?lang=es');
    expect(csv.text).toContain('Moneda');
    expect(csv.text).toContain('CC-COB-001');
  });

  it('a draft bill cancels with a reason; numbering continues; roles without billing are refused', async () => {
    const b2 = await fin.post('/bills').send({ instalmentId: ids.i2 });
    expect(b2.body.number).toBe('CC-COB-002');
    expect((await fin.post('/bills').send({ instalmentId: ids.i2 })).body.code).toBe('activeBillExists');
    expect((await fin.post(`/bills/${b2.body.id}/actions/cancel`).send({})).body.code).toBe('reasonRequired');
    expect((await fin.post(`/bills/${b2.body.id}/actions/cancel`).send({ reason: 'Se emite el próximo mes' })).body.status).toBe('CANCELLED');
    expect((await fin.post('/bills').send({ instalmentId: ids.i2, number: 'cc-cob-001' })).body.code).toBe('duplicateBillNumber');
    expect((await fin.post('/bills').send({ instalmentId: ids.i2 })).body.number).toBe('CC-COB-003');
    expect((await lead.get('/bills')).status).toBe(403);
    expect((await lead.post(`/bills/${ids.bill}/commitments`).send({ contactDate: today, promisedDate: today, amount: '1' })).status).toBe(403);
  });

  it('keeps undated instalments in the plan, outside aging and alerts, until dates are supplied', async () => {
    const project = `/projects/${ids.plan}`;
    const path = `${project}/instalments`;
    const pending = { issueDate: null, dueDate: null };
    const dates = { issueDate: shift(2), dueDate: shift(32) };
    const first = await fin.post(path).send({ name: 'Desembolso 1', amount: '600000', ...pending }).expect(201);
    const id = first.body.id;
    const item = `/instalments/${id}`;
    expect(first.body).toMatchObject({ ...pending, status: 'PLANNED' });
    await fin.post(path).send({ name: 'Desembolso 2', amount: '400000', ...dates }).expect(201);
    expect((await fin.post(path).send({ name: 'Exceso', amount: '1', ...pending }).expect(422)).body.code).toBe('projectExceeded');

    const detail = (await fin.get(project).expect(200)).body;
    expect(detail.instalments).toContainEqual(expect.objectContaining({ id, ...pending, state: 'PLANNED', settled: '0.00' }));
    expect(detail.metrics).toMatchObject({ billed: '0.00', receivable: '0.00', overdue: '0.00', toBill: '1000000.00' });
    const receivables = (await fin.get('/receivables').expect(200)).body;
    expect(receivables.toBill).toContainEqual(expect.objectContaining({ id, ...pending, amount: '600000.00' }));
    expect(receivables.rows).not.toContainEqual(expect.objectContaining({ id }));
    expect((await fin.get('/notifications').expect(200)).body).not.toContainEqual(expect.objectContaining({ refId: id }));

    for (const change of [{ issueDate: today }, { dueDate: today }, { status: 'ISSUED' }]) {
      expect((await fin.patch(item).send(change).expect(422)).body.code).toBe('instalmentDatesRequired');
    }
    expect((await fin.post('/bills').send({ instalmentId: id }).expect(422)).body.code).toBe('instalmentDatesRequired');
    expect((await fin.patch(item).send(dates).expect(200)).body).toMatchObject({ id, ...dates, status: 'PLANNED' });
    expect((await fin.patch(item).send(pending).expect(200)).body).toMatchObject({ id, ...pending, status: 'PLANNED' });
    expect((await fin.post('/bills').send({ instalmentId: id, ...dates }).expect(201)).body).toMatchObject({ ...dates, status: 'DRAFT' });
  });
});
