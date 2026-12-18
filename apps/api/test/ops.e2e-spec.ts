/**
 * M3 "done when": P4 runs end to end. Team → tasks with weights and dependencies (operational indicator)
 * → hours logged and approved → deliverables accepted (contractual indicator). Plus change → quote → amendment.
 */
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import * as s from '../src/db/schema.js';
import { freshDb, signIn, startApp } from './helpers.js';

const PASS = 'ops-test-password-2026';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const shift = (n: number) => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

describe('delivery P4 (e2e)', () => {
  let app: INestApplication;
  let end: () => Promise<void>;
  let dir: Awaited<ReturnType<typeof signIn>>;
  let col: Awaited<ReturnType<typeof signIn>>;
  let outsider: Awaited<ReturnType<typeof signIn>>;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const t = await freshDb('lupa_test_ops');
    end = () => t.pool.end();
    const hash = await new PasswordHasher().hash(PASS);
    const [coA] = await t.db.select().from(s.companies);
    const [coB] = await t.db.insert(s.companies).values({ name: 'Nexo Tecnología S.A.S.', shortName: 'Nexo', taxId: '901.631.250-0', billPrefix: 'NX' }).returning();
    const [, c, o] = await t.db.insert(s.users).values([
      { email: 'dir@t.test', name: 'Dirección', role: 'DIRECTOR', status: 'ACTIVE', passwordHash: hash },
      { email: 'col@t.test', name: 'Ana Colaboradora', role: 'COLLABORATOR', companyId: coA.id, status: 'ACTIVE', passwordHash: hash },
      { email: 'lead@b.test', name: 'Líder B', role: 'PROJECT_LEAD', companyId: coB.id, status: 'ACTIVE', passwordHash: hash },
    ]).returning();
    ids.col = c.id;
    ids.outsider = o.id;
    const [cl] = await t.db.insert(s.clients).values({ companyId: coA.id, name: 'Cliente Operaciones', type: 'PRIVATE' }).returning();
    const [k] = await t.db.insert(s.contracts).values({ companyId: coA.id, clientId: cl.id, code: 'OPS-1', name: 'Contrato operaciones', type: 'SERVICES', currency: 'COP', amount: '100000000', baseAmount: '100000000', startDate: shift(-60), status: 'ACTIVE' }).returning();
    const [p] = await t.db.insert(s.projects).values({ companyId: coA.id, clientId: cl.id, contractId: k.id, code: 'OPS', name: 'Proyecto operaciones', currency: 'COP', amount: '80000000', costBudget: '40000000', status: 'ACTIVE' }).returning();
    const [ins] = await t.db.insert(s.instalments).values({ projectId: p.id, name: 'Cuota 1', amount: '40000000', issueDate: shift(-10), dueDate: shift(20), status: 'PLANNED' }).returning();
    Object.assign(ids, { project: p.id, contract: k.id, instalment: ins.id });
    app = await startApp(t.url);
    dir = await signIn(app, 'dir@t.test', PASS);
    col = await signIn(app, 'col@t.test', PASS);
    outsider = await signIn(app, 'lead@b.test', PASS);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await end?.();
  });

  const P = () => `/projects/${ids.project}`;

  it('1. team: role and dedication, no duplicates, other company refused', async () => {
    expect((await dir.post(`${P()}/members`).send({ userId: ids.col, role: 'BACKEND', dedication: 60 })).status).toBe(201);
    expect((await dir.post(`${P()}/members`).send({ userId: ids.col, role: 'QA', dedication: 10 })).body.code).toBe('memberDuplicate');
    expect((await dir.post(`${P()}/members`).send({ userId: ids.outsider, role: 'QA' })).body.code).toBe('userOtherCompany');
    const d = (await dir.get(P())).body;
    expect(d.members).toEqual([expect.objectContaining({ id: ids.col, projectRole: 'BACKEND', dedication: 60, active: true })]);
  });

  it('2. tasks: weights, dependency checks, operational indicator and project progress', async () => {
    const base = { projectId: ids.project, startDate: shift(-5), dueDate: shift(10) };
    const a = await dir.post('/tasks').send({ ...base, title: 'Levantamiento', weight: '2', status: 'DONE', progress: 10, ownerId: ids.col });
    expect(a.body.progress).toBe(100); // done forces 100
    const b = await dir.post('/tasks').send({ ...base, title: 'Desarrollo', weight: '3', status: 'IN_PROGRESS', progress: 50, dependsOnId: a.body.id });
    const c = await dir.post('/tasks').send({ ...base, title: 'Pruebas', weight: '1', status: 'PENDING', progress: 70, dependsOnId: b.body.id });
    expect(c.body.progress).toBe(0); // pending forces 0
    Object.assign(ids, { taskA: a.body.id, taskB: b.body.id, taskC: c.body.id });
    expect((await dir.patch(`/tasks/${ids.taskA}`).send({ dependsOnId: ids.taskC })).body.code).toBe('dependencyCycle');
    expect((await dir.post('/tasks').send({ ...base, title: 'Mal', weight: '0' })).body.code).toBe('weightPositive');
    expect((await dir.post('/tasks').send({ ...base, title: 'Fechas', startDate: shift(5), dueDate: shift(1) })).body.code).toBe('endBeforeStart');
    expect((await dir.post('/tasks').send({ ...base, title: 'Sin equipo', ownerId: ids.outsider })).body.code).toBe('ownerNotOnTeam');
    // (2×100 + 3×50 + 1×0) ÷ 6 = 58.3 %
    const d = (await dir.get(P())).body;
    expect(d.indicators.operational).toMatchObject({ value: 58.3, num: '3.50', den: '6.00' });
    expect(d.progress).toBe(58);
    expect(((await dir.get('/projects')).body as { id: string; indicators: { operational: { value: number } } }[]).find((p) => p.id === ids.project)!.indicators.operational.value).toBe(58.3);
  });

  it('a person with open tasks cannot be removed from the team', async () => {
    await dir.patch(`/tasks/${ids.taskB}`).send({ ownerId: ids.col });
    expect((await dir.del(`${P()}/members/${ids.col}`)).body.code).toBe('memberHasTasks');
  });

  it('3. hours: team and task checks, 24 h a day, approve locks, reopen', async () => {
    const h = await col.post('/hours').send({ projectId: ids.project, taskId: ids.taskB, date: shift(-1), hours: '8', rate: '90000' });
    expect(h.status).toBe(201);
    expect(h.body.rate).toBe('0.00'); // a collaborator never sets money
    expect((await col.post('/hours').send({ projectId: ids.project, taskId: ids.taskB, date: shift(-1), hours: '16.5' })).body.code).toBe('hoursDayLimit');
    expect((await col.post('/hours').send({ projectId: ids.project, date: shift(-2), hours: '25' })).body.code).toBe('hoursRange');
    expect((await col.post(`/hours/${h.body.id}/approve`)).status).toBe(403); // collaborators don't approve
    expect((await dir.post(`/hours/${h.body.id}/approve`)).body.status).toBe('APPROVED');
    expect((await col.patch(`/hours/${h.body.id}`).send({ hours: '6' })).body.code).toBe('hoursLocked');
    expect((await dir.post(`/hours/${h.body.id}/reopen`)).body.status).toBe('PENDING');
    expect((await col.patch(`/hours/${h.body.id}`).send({ hours: '6' })).body.hours).toBe('6.00');
    const list = (await col.get(`/hours?projectId=${ids.project}`)).body;
    expect(list[0]).not.toHaveProperty('rate');
  });

  it('4. deliverables: acceptance needs evidence and date; contractual indicator', async () => {
    const d1 = await dir.post(`${P()}/deliverables`).send({ name: 'Informe de diagnóstico', instalmentId: ids.instalment, status: 'IN_REVIEW' });
    await dir.post(`${P()}/deliverables`).send({ name: 'Informe final' });
    expect((await dir.patch(`${P()}/deliverables/${d1.body.id}`).send({ status: 'ACCEPTED' })).body.code).toBe('evidenceRequired');
    expect((await dir.patch(`${P()}/deliverables/${d1.body.id}`).send({ status: 'ACCEPTED', evidence: 'Acta 12', acceptedAt: shift(2) })).body.code).toBe('acceptanceFuture');
    expect((await dir.patch(`${P()}/deliverables/${d1.body.id}`).send({ status: 'ACCEPTED', evidence: 'Acta 12', acceptedAt: today })).status).toBe(200);
    expect((await dir.get(P())).body.indicators.contractual).toMatchObject({ value: 50, num: '1', den: '2' });
  });

  it('financial and budget indicators, and hidden from collaborators', async () => {
    const d = (await dir.get(P())).body;
    expect(d.indicators.financial).toMatchObject({ value: 0, den: '80000000.00' });
    expect(d.indicators.budget).toMatchObject({ value: 0, den: '40000000.00', over: false });
    const c = (await col.get(P())).body;
    expect(c.indicators.financial).toBeNull();
    expect(c.indicators.budget).toBeNull();
    expect(c.indicators.operational.value).toBe(58.3);
  });

  it('change → quote → accepted → amendment of the contract', async () => {
    const ch = await dir.post(`${P()}/changes`).send({ name: 'Módulo de reportes', type: 'NEW_DEVELOPMENT', hours: '40', quotedValue: '5000000' });
    expect((await dir.patch(`${P()}/changes/${ch.body.id}`).send({ billing: 'BILLED' })).body.code).toBe('changeNeedsAmendment');
    const q = await dir.post(`/quotes/from-change/${ch.body.id}`);
    expect(q.status).toBe(201);
    expect(q.body).toMatchObject({ changeId: ch.body.id, total: '5000000.00', status: 'DRAFT' });
    await dir.post(`/quotes/${q.body.id}/send`);
    await dir.post(`/quotes/${q.body.id}/accept`).send({ evidence: 'Correo de aprobación' });
    expect((await dir.post(`/quotes/${q.body.id}/contract`).send({ code: 'X-1', startDate: today })).body.code).toBe('quoteFromChange');
    const a = await dir.post(`/quotes/${q.body.id}/amendment`).send({ reference: 'ADICIÓN 1' });
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ type: 'ADDITION', amount: '5000000.00', newValue: '105000000.00' });
    expect((await dir.get(`/contracts/${ids.contract}`)).body.amount).toBe('105000000.00');
    expect((await dir.get(P())).body.amount).toBe('85000000.00');
    const list = (await dir.get(`${P()}/changes`)).body;
    expect(list[0]).toMatchObject({ status: 'APPROVED', amendmentRef: 'ADICIÓN 1' });
    expect((await dir.patch(`${P()}/changes/${ch.body.id}`).send({ billing: 'BILLED' })).status).toBe(200);
    expect((await dir.post(`/quotes/${q.body.id}/amendment`).send({ reference: 'ADICIÓN 2' })).body.code).toBe('quoteConverted');
  });

  it('project value is locked past planning; active needs a contract in force', async () => {
    expect((await dir.patch(P()).send({ amount: '90000000' })).body.code).toBe('useAmendment');
    await dir.patch(`/contracts/${ids.contract}`).send({ status: 'SUSPENDED' });
    expect((await dir.post('/projects').send({ clientId: (await dir.get(P())).body.clientId, contractId: ids.contract, code: 'OPS2', name: 'Otro', currency: 'COP', amount: '1000', status: 'ACTIVE' })).body.code).toBe('contractNotActive');
    await dir.patch(`/contracts/${ids.contract}`).send({ status: 'ACTIVE' });
  });

  it('risks and the history timeline', async () => {
    expect((await dir.post(`${P()}/risks`).send({ name: 'Retraso del cliente en entregar datos', probability: 'HIGH', impact: 'MEDIUM', plan: 'Comité semanal' })).status).toBe(201);
    const h = (await dir.get(`${P()}/history`)).body as { entity: string; action: string }[];
    const kinds = new Set(h.map((x) => x.entity));
    for (const k of ['task', 'hours', 'deliverable', 'change', 'risk', 'project']) expect(kinds, k).toContain(k);
  });

  it('tasks page: collaborators see their projects only; other companies see nothing', async () => {
    expect(((await col.get('/tasks')).body as unknown[]).length).toBe(3);
    expect(((await outsider.get('/tasks')).body as unknown[]).length).toBe(0);
    for (const url of [P(), `${P()}/deliverables`, `${P()}/changes`, `${P()}/risks`, `${P()}/history`, `/hours?projectId=${ids.project}`]) {
      expect((await outsider.get(url)).status, url).toBe(404);
    }
    expect((await outsider.patch(`/tasks/${ids.taskA}`).send({ title: 'Intento' })).status).toBe(404);
  });
});
