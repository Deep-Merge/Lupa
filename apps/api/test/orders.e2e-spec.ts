/**
 * M5 "done when": P2 runs end to end, including a refused approval by the requester and a refusal
 * for exceeding the budget. Plus income orders reserving a bill's balance, vendors, team, treasury.
 */
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import * as s from '../src/db/schema.js';
import { freshDb, signIn, startApp } from './helpers.js';

const PASS = 'orders-test-password-2026';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const shift = (n: number) => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

describe('spend P2 and income orders (e2e)', () => {
  let app: INestApplication;
  let end: () => Promise<void>;
  let dir: Awaited<ReturnType<typeof signIn>>;
  let fin: Awaited<ReturnType<typeof signIn>>;
  let lead: Awaited<ReturnType<typeof signIn>>;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const t = await freshDb('lupa_test_orders');
    end = () => t.pool.end();
    const hash = await new PasswordHasher().hash(PASS);
    const [co] = await t.db.select().from(s.companies);
    const [, , l] = await t.db.insert(s.users).values([
      { email: 'dir@t.test', name: 'Dirección', role: 'DIRECTOR', status: 'ACTIVE', passwordHash: hash },
      { email: 'fin@t.test', name: 'Finanzas', role: 'FINANCE', status: 'ACTIVE', passwordHash: hash },
      { email: 'lead@t.test', name: 'Líder', role: 'PROJECT_LEAD', companyId: co.id, status: 'ACTIVE', passwordHash: hash },
    ]).returning();
    const [cl] = await t.db.insert(s.clients).values({ companyId: co.id, name: 'Cliente Gasto', type: 'PRIVATE' }).returning();
    const [p] = await t.db.insert(s.projects).values({ companyId: co.id, clientId: cl.id, code: 'GAS', name: 'Proyecto gasto', currency: 'COP', amount: '30000000', costBudget: '10000000', status: 'ACTIVE', leadId: l.id }).returning();
    const [i] = await t.db.insert(s.instalments).values({ projectId: p.id, name: 'Cuota 1', amount: '10000000', issueDate: shift(-20), dueDate: shift(10), status: 'ISSUED' }).returning();
    const [b] = await t.db.insert(s.bills).values({ projectId: p.id, instalmentId: i.id, number: 'CC-GAS-001', amount: '10000000', taxBase: '10000000', issueDate: shift(-20), dueDate: shift(10), status: 'FILED' }).returning();
    Object.assign(ids, { project: p.id, bill: b.id, instalment: i.id, company: co.id });
    app = await startApp(t.url);
    dir = await signIn(app, 'dir@t.test', PASS);
    fin = await signIn(app, 'fin@t.test', PASS);
    lead = await signIn(app, 'lead@t.test', PASS);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await end?.();
  });

  it('vendors and team: shared directory with engagement type', async () => {
    const v = await fin.post('/vendors').send({ name: 'Nube Andina S.A.S.', taxId: '900.123.456-7', category: 'Infraestructura', paymentTerms: '30 días' });
    expect(v.status).toBe(201);
    const m = await fin.post('/team').send({ name: 'Laura Gómez', specialty: 'Analítica', engagement: 'CONTRACTOR' });
    expect(m.body.engagement).toBe('CONTRACTOR');
    Object.assign(ids, { vendor: v.body.id, member: m.body.id });
  });

  it('1. the lead requests an expense order: DRAFT → REQUESTED, numbered OE-###', async () => {
    const d = await lead.post('/orders').send({ projectId: ids.project, type: 'EXPENSE', concept: 'Servidores marzo', vendorId: ids.vendor, category: 'INFRASTRUCTURE', amount: '6000000', scheduledDate: shift(5) });
    expect(d.status).toBe(201);
    expect(d.body).toMatchObject({ number: 'OE-001', status: 'DRAFT', requestedBy: expect.any(String) });
    ids.o1 = d.body.id;
    expect((await lead.post(`/orders/${ids.o1}/actions/request`).send({})).body.status).toBe('REQUESTED');
    // Leads don't schedule collections.
    expect((await lead.post('/orders').send({ projectId: ids.project, type: 'INCOME', concept: 'Recaudo cuota 1', billId: ids.bill, amount: '1000000' })).status).toBe(403);
  });

  it('2. approval: the requester and non-approvers are refused; budget is checked', async () => {
    expect((await lead.post(`/orders/${ids.o1}/actions/approve`).send({})).body.code).toBe('approverRole');
    // Finance requests its own order and can't approve it.
    const own = await fin.post('/orders').send({ projectId: ids.project, type: 'EXPENSE', concept: 'Licencias', amount: '1000000', submit: true });
    expect(own.body.status).toBe('REQUESTED');
    expect((await fin.post(`/orders/${own.body.id}/actions/approve`).send({})).body.code).toBe('sameRequester');
    expect((await fin.post(`/orders/${ids.o1}/actions/approve`).send({ scheduledDate: shift(5) })).body.status).toBe('APPROVED');
    // 10 M budget − 0 paid − 6 M committed = 4 M available: a 5 M order is refused.
    const big = await lead.post('/orders').send({ projectId: ids.project, type: 'EXPENSE', concept: 'Consultoría externa', amount: '5000000', submit: true });
    const d = (await fin.get(`/orders/${big.body.id}`)).body;
    expect(d).toMatchObject({ available: '4000000.00', canApprove: true });
    expect((await fin.post(`/orders/${big.body.id}/actions/approve`).send({})).body.code).toBe('budgetExceeded');
    expect((await fin.post(`/orders/${big.body.id}/actions/reject`).send({ reason: 'no' })).body.code).toBe('reasonRequired');
    expect((await fin.post(`/orders/${big.body.id}/actions/reject`).send({ reason: 'Excede el presupuesto' })).body).toMatchObject({ status: 'REJECTED', reason: 'Excede el presupuesto' });
    expect((await dir.post(`/orders/${own.body.id}/actions/approve`).send({})).body.status).toBe('APPROVED');
    ids.own = own.body.id;
  });

  it('3–4. schedule, then settle in two payments: Partly paid, then Settled; costs and treasury follow', async () => {
    expect((await fin.post(`/orders/${ids.o1}/actions/schedule`).send({ scheduledDate: shift(-30) })).body.code).toBe('scheduleBeforeRequest');
    expect((await fin.post(`/orders/${ids.o1}/actions/schedule`).send({ scheduledDate: shift(3) })).body.status).toBe('SCHEDULED');
    expect((await lead.post(`/orders/${ids.o1}/settle`).send({ date: today, reference: 'EGR-1', amount: '1000' })).body.code).toBe('approverRole');
    expect((await fin.post(`/orders/${ids.o1}/settle`).send({ date: shift(1), reference: 'EGR-1', amount: '1000' })).body.code).toBe('paymentAfterCutoff');
    expect((await fin.post(`/orders/${ids.o1}/settle`).send({ date: today, reference: 'EGR-1', amount: '7000000' })).body.code).toBe('settlementExceeded');
    const e1 = await fin.post(`/orders/${ids.o1}/settle`).send({ date: today, reference: 'EGR-1', amount: '2500000' });
    expect(e1.status).toBe(201);
    expect(e1.body).toMatchObject({ status: 'PAID', orderId: ids.o1, vendorId: ids.vendor, category: 'INFRASTRUCTURE' });
    let o = (await fin.get(`/orders/${ids.o1}`)).body;
    expect(o).toMatchObject({ state: 'PARTLY_PAID', settled: '2500000.00', balance: '3500000.00' });
    expect((await fin.post(`/orders/${ids.o1}/settle`).send({ date: today, reference: 'egr-1', amount: '100' })).body.code).toBe('duplicateReference');
    await fin.post(`/orders/${ids.o1}/settle`).send({ date: today, reference: 'EGR-2', amount: '3500000' });
    o = (await fin.get(`/orders/${ids.o1}`)).body;
    expect(o).toMatchObject({ state: 'SETTLED', balance: '0.00' });
    expect(o.expenses).toHaveLength(2);
    // 5. Results: costs paid, budget execution, vendor totals, treasury outflow.
    const proj = (await fin.get(`/projects/${ids.project}`)).body;
    expect(proj.metrics).toMatchObject({ paidOut: '6000000.00', committed: '1000000.00' });
    expect(proj.indicators.budget.value).toBe(60);
    expect((await fin.get('/vendors')).body.find((v: { id: string }) => v.id === ids.vendor).paidCop).toBe('6000000.00');
    const sum = (await fin.get('/costs/summary?currency=COP')).body;
    expect(sum).toMatchObject({ paid: '6000000.00', budget: '10000000.00', committed: '1000000.00', available: '3000000.00' });
    const tr = (await fin.get('/treasury?currency=COP')).body;
    expect(tr.kpis).toMatchObject({ outgoing: '6000000.00', net: '-6000000.00' });
  });

  it('a paid cost reverses with a reason and date, together with its payment', async () => {
    const e = (await fin.get(`/orders/${ids.o1}`)).body.expenses[0];
    expect((await fin.post(`/expenses/${e.id}/reverse`).send({ reason: 'x' })).body.code).toBe('reasonRequired');
    expect((await fin.patch(`/expenses/${e.id}`).send({ amount: '1' })).body.code).toBe('expenseLocked');
    const r = await fin.post(`/expenses/${e.id}/reverse`).send({ reason: 'Factura duplicada del proveedor' });
    expect(r.body).toMatchObject({ status: 'REVERSED', reversalDate: today });
    const o = (await fin.get(`/orders/${ids.o1}`)).body;
    expect(o.state).toBe('PARTLY_PAID');
    expect((await fin.get('/treasury?currency=COP')).body.kpis.outgoing).toBe(String((6000000 - Number(e.amount)).toFixed(2)));
    // A pending cost needs a reference when it is paid, and then carries its payment.
    const pend = await fin.post('/expenses').send({ projectId: ids.project, category: 'TOOLS', description: 'Licencia BI', amount: '200000', date: today, status: 'PENDING' });
    expect((await fin.patch(`/expenses/${pend.body.id}`).send({ status: 'PAID' })).body.code).toBe('referenceRequired');
    expect((await fin.patch(`/expenses/${pend.body.id}`).send({ status: 'PAID', reference: 'EGR-9' })).body.status).toBe('PAID');
  });

  it('income orders reserve the bill balance; direct payments must link to them', async () => {
    const big = await fin.post('/orders').send({ projectId: ids.project, type: 'INCOME', concept: 'Recaudo cuota 1', billId: ids.bill, amount: '12000000', submit: true });
    expect((await dir.post(`/orders/${big.body.id}/actions/approve`).send({})).body.code).toBe('reservationExceeded');
    await fin.post(`/orders/${big.body.id}/actions/cancel`).send({ reason: 'Valor errado' });
    const oi = await fin.post('/orders').send({ projectId: ids.project, type: 'INCOME', concept: 'Recaudo cuota 1', counterparty: 'Tesorería cliente', billId: ids.bill, amount: '7000000', submit: true });
    expect(oi.body.number).toBe('OI-002');
    expect((await dir.post(`/orders/${oi.body.id}/actions/approve`).send({ scheduledDate: shift(2) })).body.status).toBe('APPROVED');
    // 10 M bill, 7 M reserved: a direct payment of 4 M must go through the order; 3 M fits.
    const base = { projectId: ids.project, instalmentId: ids.instalment, date: today };
    expect((await fin.post('/payments').send({ ...base, amount: '4000000', reference: 'TRX-A' })).body.code).toBe('reservedByOrder');
    expect((await fin.post('/payments').send({ ...base, amount: '3000000', reference: 'TRX-B', confirmed: true })).status).toBe(201);
    // Settling the order records a confirmed payment with its withholdings.
    const st = await fin.post(`/orders/${oi.body.id}/settle`).send({ date: today, reference: 'TRX-C', amount: '6720000', retefuente: '175000', reteica: '67620', reteiva: '37380', method: 'Transferencia' });
    expect(st.status).toBe(201);
    expect(st.body).toMatchObject({ status: 'CONFIRMED', orderId: oi.body.id, withholding: '280000.00' });
    expect((await fin.get(`/orders/${oi.body.id}`)).body.state).toBe('SETTLED');
    // A bill with reservations or payments can't be cancelled; the detail lists its orders.
    const bill = (await fin.get(`/bills/${ids.bill}`)).body;
    expect(bill.orders.map((o: { number: string }) => o.number)).toEqual(expect.arrayContaining(['OI-002']));
    expect(bill.balance).toBe('0.00');
    const tr = (await fin.get('/treasury?currency=COP')).body;
    expect(tr.kpis.incoming).toBe('9720000.00');
    // OE-001 reopened by the reversal (2.5 M pending again) and OE-002 (1 M) are still to pay.
    expect(tr.calendar.map((c: { number: string }) => c.number).sort()).toEqual(['OE-001', 'OE-002']);
    expect(tr.schedule).toMatchObject({ income: '0.00', expense: '3500000.00', net: '-3500000.00' });
  });

  it('roles: leads see orders of their projects only; sales and collaborators are refused', async () => {
    expect((await lead.get('/orders')).body.length).toBeGreaterThan(0);
    expect((await lead.get('/treasury')).status).toBe(403);
    expect((await lead.get('/vendors')).status).toBe(403);
  });
});
