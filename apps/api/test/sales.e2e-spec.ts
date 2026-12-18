/**
 * M2 "done when": P1 steps 1–4 (opportunity → quote → contract → project) and P3 (amendments) run end to end,
 * and the quote PDFs print in ES and EN.
 */
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import * as s from '../src/db/schema.js';
import { freshDb, signIn, startApp } from './helpers.js';

const PASS = 'sales-test-password-2026';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const shift = (n: number) => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

describe('sales pipeline (e2e)', () => {
  let app: INestApplication;
  let end: () => Promise<void>;
  let dir: Awaited<ReturnType<typeof signIn>>;
  let finB: Awaited<ReturnType<typeof signIn>>;
  let A = '';
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const t = await freshDb('lupa_test_sales');
    end = () => t.pool.end();
    const hash = await new PasswordHasher().hash(PASS);
    const [coA] = await t.db.select().from(s.companies);
    const [coB] = await t.db.insert(s.companies).values({ name: 'Nexo Tecnología S.A.S.', shortName: 'Nexo', taxId: '901.631.250-0', billPrefix: 'NX' }).returning();
    A = coA.id;
    await t.db.insert(s.users).values([
      { email: 'dir@t.test', name: 'Dirección', role: 'DIRECTOR', status: 'ACTIVE', passwordHash: hash },
      { email: 'finb@t.test', name: 'Finanzas B', role: 'FINANCE', companyId: coB.id, status: 'ACTIVE', passwordHash: hash },
    ]);
    app = await startApp(t.url);
    dir = await signIn(app, 'dir@t.test', PASS);
    finB = await signIn(app, 'finb@t.test', PASS);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await end?.();
  });

  it('client with type and country', async () => {
    const r = await dir.post('/clients', A).send({ name: 'Ministerio de Pruebas', type: 'PUBLIC', country: 'Colombia', email: 'contratos@min.test' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ type: 'PUBLIC', country: 'Colombia' });
    ids.client = r.body.id;
    const renamed = await dir.patch(`/clients/${ids.client}`).send({ name: 'Ministerio de Pruebas y Ensayos' });
    expect(renamed.body).toMatchObject({ type: 'PUBLIC', country: 'Colombia' });
    await dir.patch(`/clients/${ids.client}`).send({ name: 'Ministerio de Pruebas' });
  });

  it('P1.1 opportunity: stages, and a loss needs its reason', async () => {
    const r = await dir.post('/opportunities').send({ clientId: ids.client, name: 'Analítica 2027', currency: 'COP', value: '120000000', probability: 30, stage: 'QUALIFYING' });
    expect(r.status).toBe(201);
    ids.opp = r.body.id;
    expect((await dir.patch(`/opportunities/${ids.opp}`).send({ stage: 'LOST' })).body.code).toBe('lossReasonRequired');
    expect((await dir.patch(`/opportunities/${ids.opp}`).send({ probability: 120 })).status).toBe(400);
    const moved = await dir.patch(`/opportunities/${ids.opp}`).send({ stage: 'DIAGNOSIS', probability: 45 });
    // A PATCH changes only what it sends (regression: defaults used to reset the value).
    expect(moved.body).toMatchObject({ stage: 'DIAGNOSIS', probability: 45, value: '120000000.00', currency: 'COP' });
  });

  it('P1.2 quote: totals, send, accept with evidence wins the opportunity', async () => {
    const q = await dir.post('/quotes').send({
      clientId: ids.client, opportunityId: ids.opp, concept: 'Analítica de datos 2027', currency: 'COP', issueDate: today, validUntil: shift(30),
      paymentTerms: '30 % anticipo, 70 % contra entrega', lines: [
        { description: 'Consultoría senior', quantity: '3', unitPrice: '1000000', discountPct: '10', taxPct: '19' },
        { description: 'Licencia anual', quantity: '1', unitPrice: '1000000', discountPct: '0', taxPct: '0' },
      ],
    });
    expect(q.status).toBe(201);
    expect(q.body).toMatchObject({ number: `COT-${today.slice(0, 4)}-001`, version: 1, status: 'DRAFT', subtotal: '4000000.00', discount: '300000.00', tax: '513000.00', total: '4213000.00' });
    ids.quote = q.body.id;
    // An opportunity in another currency does not match.
    const bad = await dir.post('/quotes').send({ clientId: ids.client, opportunityId: ids.opp, concept: 'Otra moneda', currency: 'USD', issueDate: today, validUntil: shift(5), lines: [] });
    expect(bad.body.code).toBe('quoteClientMismatch');

    expect((await dir.post(`/quotes/${ids.quote}/send`)).body.status).toBe('SENT');
    expect((await dir.get(`/opportunities/${ids.opp}`)).body.stage).toBe('PROPOSAL');
    expect((await dir.patch(`/quotes/${ids.quote}`).send({ clientId: ids.client, concept: 'Editada', currency: 'COP', issueDate: today, validUntil: shift(30), lines: [] })).body.code).toBe('quoteNotDraft');
    expect((await dir.post(`/quotes/${ids.quote}/accept`).send({})).body.code).toBe('evidenceRequired');
    const ok = await dir.post(`/quotes/${ids.quote}/accept`).send({ evidence: 'Orden de compra 4512' });
    expect(ok.body.status).toBe('ACCEPTED');
    expect((await dir.get(`/opportunities/${ids.opp}`)).body).toMatchObject({ stage: 'WON', probability: 100 });
    expect((await dir.post(`/quotes/${ids.quote}/version`)).body.code).toBe('quoteVersionFrom');
  });

  it('versions: a sent quote gets version 2, the old one is replaced', async () => {
    const q = await dir.post('/quotes').send({ clientId: ids.client, concept: 'Soporte', currency: 'COP', issueDate: today, validUntil: shift(10), lines: [{ description: 'Horas', quantity: '10', unitPrice: '100000' }] });
    await dir.post(`/quotes/${q.body.id}/send`);
    const v2 = await dir.post(`/quotes/${q.body.id}/version`);
    expect(v2.body).toMatchObject({ number: q.body.number, version: 2, status: 'DRAFT' });
    const old = await dir.get(`/quotes/${q.body.id}`);
    expect(old.body.status).toBe('REPLACED');
    expect(old.body.versions.map((v: { version: number }) => v.version)).toEqual([1, 2]);
  });

  it('an expired quote cannot be sent', async () => {
    const q = await dir.post('/quotes').send({ clientId: ids.client, concept: 'Vencida', currency: 'COP', issueDate: shift(-20), validUntil: shift(-1), lines: [{ description: 'X', quantity: '1', unitPrice: '1000' }] });
    expect((await dir.post(`/quotes/${q.body.id}/send`)).body.code).toBe('quoteExpired');
  });

  it('quote PDF prints in Spanish and English', async () => {
    for (const lang of ['es', 'en']) {
      const r = await dir.get(`/quotes/${ids.quote}/pdf?lang=${lang}`).buffer(true).parse((res, cb) => {
        const parts: Buffer[] = [];
        res.on('data', (c: Buffer) => parts.push(c));
        res.on('end', () => cb(null, Buffer.concat(parts)));
      });
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toBe('application/pdf');
      expect((r.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
      expect((r.body as Buffer).length).toBeGreaterThan(1500);
    }
  });

  it('P1.3 accepted quote → draft contract, once', async () => {
    const k = await dir.post(`/quotes/${ids.quote}/contract`).send({ code: 'MIN-2027-01', type: 'CONSULTING', startDate: today, endDate: shift(365) });
    expect(k.status).toBe(201);
    expect(k.body).toMatchObject({ status: 'DRAFT', amount: '4213000.00', baseAmount: '4213000.00', quoteId: ids.quote });
    ids.contract = k.body.id;
    expect((await dir.post(`/quotes/${ids.quote}/contract`).send({ code: 'MIN-2027-02', startDate: today })).body.code).toBe('quoteConverted');
    // While a draft, the value may still change; once in force, only through amendments.
    expect((await dir.patch(`/contracts/${ids.contract}`).send({ amount: '5000000', secopRef: 'CO1.PCCNTR.123', cdp: '2027-15', rp: '2027-88' })).status).toBe(200);
    expect((await dir.patch(`/contracts/${ids.contract}`).send({ status: 'ACTIVE' })).body.status).toBe('ACTIVE');
    expect((await dir.patch(`/contracts/${ids.contract}`).send({ amount: '6000000' })).body.code).toBe('useAmendment');
    expect((await dir.patch(`/contracts/${ids.contract}`).send({ endDate: shift(400) })).body.code).toBe('useAmendment');
  });

  it('P1.4 linked project, with value up to what is left on the contract', async () => {
    expect((await dir.post('/projects').send({ clientId: ids.client, contractId: ids.contract, code: 'MIN', name: 'Analítica Ministerio', currency: 'COP', amount: '6000000' })).body.code).toBe('contractExceeded');
    const p = await dir.post('/projects').send({ clientId: ids.client, contractId: ids.contract, code: 'MIN', name: 'Analítica Ministerio', currency: 'COP', amount: '4000000' });
    expect(p.status).toBe(201);
    ids.project = p.body.id;
    await dir.post(`/projects/${ids.project}/instalments`).send({ name: 'Anticipo', amount: '3500000', issueDate: today, dueDate: shift(30) });
  });

  it('P3 amendments: reduction limits, addition to a project, extension, history and cut-off value', async () => {
    const base = { reference: 'OTROSÍ 1', effectiveDate: today, reason: 'Ajuste del alcance acordado', evidence: 'Otrosí firmado' };
    expect((await dir.post(`/contracts/${ids.contract}/amendments`).send({ ...base, type: 'REDUCTION', amount: '1000001' })).body.code).toBe('amendmentBelowAssigned');
    expect((await dir.post(`/contracts/${ids.contract}/amendments`).send({ ...base, type: 'REDUCTION', amount: '600000', projectId: ids.project })).body.code).toBe('amendmentBelowScheduled');
    expect((await dir.post(`/contracts/${ids.contract}/amendments`).send({ ...base, type: 'ADDITION', amount: '1000', effectiveDate: shift(3) })).body.code).toBe('amendmentFuture');
    const add = await dir.post(`/contracts/${ids.contract}/amendments`).send({ ...base, type: 'ADDITION', amount: '2000000', projectId: ids.project });
    expect(add.status).toBe(201);
    expect(add.body).toMatchObject({ previousValue: '5000000.00', newValue: '7000000.00' });
    expect((await dir.get(`/contracts/${ids.contract}`)).body.amount).toBe('7000000.00');
    expect((await dir.get(`/projects/${ids.project}`)).body.amount).toBe('6000000.00');
    const ext = await dir.post(`/contracts/${ids.contract}/amendments`).send({ ...base, reference: 'PRÓRROGA 1', type: 'EXTENSION', newEndDate: shift(500) });
    expect(ext.status).toBe(201);
    expect((await dir.get(`/contracts/${ids.contract}`)).body.endDate).toBe(shift(500));
    const hist = (await dir.get(`/contracts/${ids.contract}/amendments`)).body as { type: string; projectName: string | null }[];
    expect(hist.map((h) => h.type)).toEqual(['ADDITION', 'EXTENSION']);
    expect(hist[0].projectName).toBe('Analítica Ministerio');
    // Value at a cut-off before the addition is the signed value.
    const list = (await dir.get(`/contracts?cutoff=${shift(-1)}`)).body as { id: string; valueAtCutoff: string; amendments: number }[];
    expect(list.find((k) => k.id === ids.contract)).toMatchObject({ valueAtCutoff: '5000000.00', amendments: 2 });
  });

  it('Client 360 and portal preview: receivables per currency, never costs', async () => {
    const s360 = await dir.get(`/clients/${ids.client}/summary`);
    expect(s360.body.counts).toMatchObject({ contracts: 1, projects: 1, opportunities: 1, quotes: 4 });
    expect(s360.body.receivable).toHaveProperty('COP');
    const portal = await dir.get(`/clients/${ids.client}/portal`);
    expect(portal.status).toBe(200);
    expect(JSON.stringify(portal.body)).not.toMatch(/costBudget|cost|margin|rate/i);
  });

  it('company B user cannot see company A sales records', async () => {
    for (const url of [`/opportunities/${ids.opp}`, `/quotes/${ids.quote}`, `/quotes/${ids.quote}/pdf`, `/contracts/${ids.contract}/amendments`, `/clients/${ids.client}/summary`, `/clients/${ids.client}/portal`]) {
      expect([403, 404], url).toContain((await finB.get(url)).status);
    }
    // Finance may read the pipeline, but only its own company's.
    const opps = await finB.get('/opportunities');
    expect(opps.status).toBe(200);
    expect(opps.body.some((o: { id: string }) => o.id === ids.opp)).toBe(false);
    expect((await finB.get('/quotes')).body.some((q: { id: string }) => q.id === ids.quote)).toBe(false);
    expect((await finB.post('/opportunities').send({ clientId: ids.client, name: 'Intento', currency: 'COP' })).status).toBe(403);
    expect((await finB.post(`/contracts/${ids.contract}/amendments`).send({ type: 'ADDITION', reference: 'X-1', amount: '1', effectiveDate: today, reason: 'Intento externo', evidence: 'Nada' })).status).toBe(404);
  });
});
