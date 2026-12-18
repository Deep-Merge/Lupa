/**
 * M6 "done when": P5 (service) and P6 (oversight) run end to end, and the dashboard numbers
 * match the module totals.
 */
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import * as s from '../src/db/schema.js';
import { freshDb, signIn, startApp } from './helpers.js';

const PASS = 'service-test-password-2026';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const shift = (n: number) => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const num = (x: string | number) => Number(x);

describe('service, notifications, reports and dashboard (e2e)', () => {
  let app: INestApplication;
  let end: () => Promise<void>;
  let dir: Awaited<ReturnType<typeof signIn>>;
  let fin: Awaited<ReturnType<typeof signIn>>;
  let lead: Awaited<ReturnType<typeof signIn>>;
  let audB: Awaited<ReturnType<typeof signIn>>;
  let col: Awaited<ReturnType<typeof signIn>>;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const t = await freshDb('lupa_test_service');
    end = () => t.pool.end();
    const hash = await new PasswordHasher().hash(PASS);
    const [coA] = await t.db.select().from(s.companies);
    const [coB] = await t.db.insert(s.companies).values({ name: 'Andes Datos S.A.S.', shortName: 'Andes Datos', taxId: '901000002-1', billPrefix: 'AD' }).returning();
    const [d, , l, , c] = await t.db.insert(s.users).values([
      { email: 'dir@t.test', name: 'Dirección', role: 'DIRECTOR', status: 'ACTIVE', passwordHash: hash },
      { email: 'fin@t.test', name: 'Finanzas', role: 'FINANCE', status: 'ACTIVE', passwordHash: hash },
      { email: 'lead@t.test', name: 'Líder', role: 'PROJECT_LEAD', companyId: coA.id, status: 'ACTIVE', passwordHash: hash },
      { email: 'aud@t.test', name: 'Auditoría B', role: 'AUDITOR', companyId: coB.id, status: 'ACTIVE', passwordHash: hash },
      { email: 'col@t.test', name: 'Colaboradora', role: 'COLLABORATOR', companyId: coA.id, status: 'ACTIVE', passwordHash: hash },
    ]).returning();
    const [cl] = await t.db.insert(s.clients).values({ companyId: coA.id, name: 'Cliente Servicio', type: 'PRIVATE' }).returning();
    const [clB] = await t.db.insert(s.clients).values({ companyId: coB.id, name: 'Cliente Andes', type: 'PRIVATE' }).returning();
    const [p] = await t.db.insert(s.projects).values({ companyId: coA.id, clientId: cl.id, code: 'SRV', name: 'Mesa de servicio', currency: 'COP', amount: '20000000', costBudget: '8000000', status: 'ACTIVE', leadId: l.id }).returning();
    const [pB] = await t.db.insert(s.projects).values({ companyId: coB.id, clientId: clB.id, code: 'AND', name: 'Proyecto Andes', currency: 'COP', amount: '10000000', costBudget: '5000000', status: 'ACTIVE' }).returning();
    await t.db.insert(s.projectMembers).values({ projectId: p.id, userId: c.id, role: 'QA', dedication: 50 });
    // Receivables: one overdue instalment (6 M) with its bill, one paid instalment (4 M), one planned (10 M).
    const [i1, i2] = await t.db.insert(s.instalments).values([
      { projectId: p.id, name: 'Cuota 1', amount: '6000000', issueDate: shift(-60), dueDate: shift(-20), status: 'ISSUED' },
      { projectId: p.id, name: 'Cuota 2', amount: '4000000', issueDate: shift(-30), dueDate: shift(5), status: 'ISSUED' },
      { projectId: p.id, name: 'Cuota 3', amount: '10000000', issueDate: shift(40), dueDate: shift(70), status: 'PLANNED' },
      { projectId: pB.id, name: 'Cuota B', amount: '10000000', issueDate: shift(-10), dueDate: shift(20), status: 'ISSUED' },
    ]).returning();
    await t.db.insert(s.bills).values({ projectId: p.id, instalmentId: i1.id, number: 'CC-SRV-001', amount: '6000000', taxBase: '6000000', issueDate: shift(-60), dueDate: shift(-20), status: 'FILED' });
    await t.db.insert(s.payments).values([
      { projectId: p.id, direction: 'IN', instalmentId: i2.id, amount: '3800000', withholding: '200000', retefuente: '200000', date: shift(-3), reference: 'TRX-1', status: 'CONFIRMED', createdBy: d.id },
      { projectId: p.id, direction: 'OUT', amount: '1500000', withholding: '0', date: shift(-2), reference: 'EGR-1', status: 'CONFIRMED', createdBy: d.id },
    ]);
    await t.db.insert(s.tasks).values({ projectId: p.id, title: 'Migrar datos históricos', status: 'IN_PROGRESS', progress: 40, ownerId: c.id, dueDate: shift(-4), weight: '1' });
    Object.assign(ids, { project: p.id, projectB: pB.id, coA: coA.id, coB: coB.id, lead: l.id });
    app = await startApp(t.url);
    dir = await signIn(app, 'dir@t.test', PASS);
    fin = await signIn(app, 'fin@t.test', PASS);
    lead = await signIn(app, 'lead@t.test', PASS);
    audB = await signIn(app, 'aud@t.test', PASS);
    col = await signIn(app, 'col@t.test', PASS);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await end?.();
  });

  it('P5. tickets: SLA hours, numbering, overdue at the cut-off, flow with reopening', async () => {
    const bad = await lead.post('/tickets').send({ projectId: ids.project, subject: 'Caída del servicio', slaResponseHours: 8, slaResolutionHours: 4 });
    expect(bad.body.code).toBe('slaOrder');
    const t = await lead.post('/tickets').send({ projectId: ids.project, subject: 'Caída del servicio de reportes', type: 'CORRECTIVE', priority: 'HIGH', openedAt: shift(-3), slaResponseHours: 4, slaResolutionHours: 24 });
    expect(t.status).toBe(201);
    expect(t.body).toMatchObject({ number: 'SOP-001', status: 'NEW', targetDate: shift(-2) });
    ids.ticket = t.body.id;
    const list = (await lead.get('/tickets')).body;
    expect(list[0]).toMatchObject({ overdue: true, projectName: 'Mesa de servicio' });
    expect((await lead.get(`/tickets?cutoff=${shift(-2)}`)).body[0].overdue).toBe(false);
    expect((await lead.patch(`/tickets/${ids.ticket}`).send({ status: 'RESOLVED' })).body.code).toBe('solutionRequired');
    const r = await lead.patch(`/tickets/${ids.ticket}`).send({ status: 'RESOLVED', solution: 'Se reinició el servicio de colas.' });
    expect(r.body).toMatchObject({ status: 'RESOLVED', resolvedAt: today });
    expect((await lead.patch(`/tickets/${ids.ticket}`).send({ status: 'IN_PROGRESS' })).body.code).toBe('badTransition');
    expect((await lead.patch(`/tickets/${ids.ticket}`).send({ status: 'REOPENED' })).body).toMatchObject({ status: 'REOPENED', resolvedAt: null });
    // Collaborators see the support cases of their projects, but don't open them.
    expect((await col.get('/tickets')).body.map((x: { number: string }) => x.number)).toEqual(['SOP-001']);
    expect((await col.post('/tickets').send({ projectId: ids.project, subject: 'Otro caso de prueba' })).status).toBe(403);
  });

  it('P5. licences: currency of the project, expired past the end, expiring within the rule days', async () => {
    expect((await lead.post('/licences').send({ projectId: ids.project, product: 'BI', startDate: shift(-10), endDate: shift(-20) })).body.code).toBe('endBeforeStart');
    expect((await lead.post('/licences').send({ projectId: ids.project, product: 'BI', startDate: shift(-10), endDate: shift(20), currency: 'USD' })).body.code).toBe('currencyMismatch');
    const a = await lead.post('/licences').send({ projectId: ids.project, product: 'Licencia BI', startDate: shift(-300), endDate: shift(60), price: '1200000', period: 'ANNUAL' });
    const b = await lead.post('/licences').send({ projectId: ids.project, product: 'Certificado SSL', startDate: shift(-400), endDate: shift(-1), price: '300000' });
    expect(a.body.currency).toBe('COP');
    Object.assign(ids, { licA: a.body.id, licB: b.body.id });
    const rows = (await fin.get('/licences')).body;
    expect(rows.find((x: { id: string }) => x.id === ids.licB).state).toBe('EXPIRED');
    expect(rows.find((x: { id: string }) => x.id === ids.licA).state).toBe('ACTIVE');
  });

  it('P5. notifications: built from the rules, read state per user, rules change what shows', async () => {
    const n = (await dir.get('/notifications')).body as { key: string; kind: string; read: boolean; href: string }[];
    const kinds = new Set(n.map((x) => x.kind));
    // Overdue bill, late task, the reopened ticket past its target, and both licences.
    for (const k of ['overdue', 'taskOverdue', 'ticketOverdue', 'licenceExpired', 'licenceExpiring']) expect(kinds).toContain(k);
    expect(n.find((x) => x.kind === 'licenceExpired')!.href).toBe(`/licences?open=${ids.licB}`);
    expect(n.find((x) => x.kind === 'ticketOverdue')!.href).toBe(`/support?open=${ids.ticket}`);
    const before = (await dir.get('/notifications/count')).body;
    expect(before.unread).toBe(before.total);
    await dir.post('/notifications/read').send({ keys: [n[0].key] });
    expect((await dir.get('/notifications/count')).body.unread).toBe(before.total - 1);
    await dir.post('/notifications/read').send({ keys: [n[0].key], read: false });
    expect((await dir.post('/notifications/read-all')).body.marked).toBe(before.total);
    expect((await dir.get('/notifications/count')).body.unread).toBe(0);
    // Read state is per user.
    expect((await fin.get('/notifications/count')).body.unread).toBeGreaterThan(0);
    // The collaborator sees their own task and their project's support case, never money alerts.
    const mine = (await col.get('/notifications')).body as { kind: string; amount?: string }[];
    expect(mine.map((x) => x.kind).sort()).toEqual(['taskOverdue', 'ticketOverdue']);
    expect(mine.every((x) => x.amount === undefined)).toBe(true);
    // Licence renewals look 90 days ahead by default; at 30 days the 60-day licence drops out.
    const rules = (await dir.get('/alert-rules')).body;
    expect(rules.digest.enabled).toBe(false);
    const lic = rules.rules.find((r: { event: string }) => r.event === 'LICENCES');
    expect((await dir.patch(`/alert-rules/${lic.id}`).send({ days: 400 })).status).toBe(400);
    await dir.patch(`/alert-rules/${lic.id}`).send({ days: 30 });
    expect(((await fin.get('/notifications')).body as { kind: string }[]).some((x) => x.kind === 'licenceExpiring')).toBe(false);
    await dir.patch(`/alert-rules/${lic.id}`).send({ active: false });
    expect(((await fin.get('/notifications')).body as { kind: string }[]).some((x) => x.kind.startsWith('licence'))).toBe(false);
    await dir.patch(`/alert-rules/${lic.id}`).send({ active: true, days: 90 });
    // Finance can't change global rules; the digest preview lists the unread alerts.
    expect((await fin.patch(`/alert-rules/${lic.id}`).send({ days: 10 })).status).toBe(403);
    const dg = (await fin.get('/notifications/digest')).body;
    expect(dg.count).toBeGreaterThan(0);
    expect(dg.html).toContain('Mesa de servicio');
    expect((await dir.post('/alert-rules/digest/send')).body).toMatchObject({ enabled: false, sent: 0 });
  });

  it('P6. audit by company, project history merges service records, reports at the cut-off', async () => {
    const audit = (await audB.get('/audit')).body as { companyId: string | null }[];
    expect(audit.every((a) => a.companyId === ids.coB || a.companyId === null)).toBe(true);
    expect(((await dir.get('/audit?entity=ticket,licence')).body as { entity: string }[]).length).toBeGreaterThanOrEqual(5);
    const hist = (await lead.get(`/projects/${ids.project}/history`)).body as { entity: string }[];
    expect(hist.some((h) => h.entity === 'ticket') && hist.some((h) => h.entity === 'licence')).toBe(true);
    // Reports run in one currency at a cut-off; before the payments, nothing was received.
    const fNow = (await fin.get('/reports/finance?currency=COP')).body;
    const fThen = (await fin.get(`/reports/finance?currency=COP&cutoff=${shift(-10)}`)).body;
    expect(fNow.totals.received).toBe('3800000.00');
    expect(fThen.totals.received).toBe('0.00');
    expect((await fin.get('/reports/finance?currency=USD')).body.rows).toHaveLength(0);
    const ops = (await fin.get('/reports/operations?currency=COP')).body;
    expect(ops.rows.find((r: { code: string }) => r.code === 'SRV')).toMatchObject({ overdue: 1, done: 0, tasks: 1 });
    expect((await fin.get('/reports/nope')).status).toBe(404);
    expect((await lead.get('/reports/finance')).status).toBe(403);
    const csv = await fin.get('/export/report/receivables?currency=COP&lang=es');
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.charCodeAt(0)).toBe(0xfeff);
    expect(csv.text).toContain('Mesa de servicio');
  });

  it('the dashboard numbers match the module totals', async () => {
    const d = (await dir.get('/dashboard?currency=COP')).body;
    const rec = (await dir.get('/receivables?currency=COP')).body;
    const rep = (await dir.get('/reports/receivables?currency=COP')).body;
    const fin_ = (await dir.get('/reports/finance?currency=COP')).body;
    const tr = (await dir.get('/treasury?currency=COP')).body;
    // 6 M overdue + 10 M issued in company B; 4 M paid.
    expect(d.kpis.receivable).toBe(rec.summary.receivable);
    expect(d.kpis.receivable).toBe('16000000.00');
    expect(d.kpis.toBill).toBe(rec.summary.toBill);
    expect(d.kpis.toBill).toBe(rep.totals.toBill);
    expect(d.kpis.received).toBe(tr.kpis.incoming);
    expect(d.kpis.received).toBe(fin_.totals.received);
    expect(d.kpis.paid).toBe(tr.kpis.outgoing);
    expect(d.kpis.cash).toBe(tr.kpis.net);
    expect(d.kpis.cashMargin).toBe(fin_.totals.cashMargin);
    expect(num(d.kpis.cash)).toBe(num(d.kpis.received) - num(d.kpis.paid));
    // Each card's rows add up to its figure.
    for (const k of ['receivable', 'toBill', 'received', 'paid', 'cash']) {
      const x = (await dir.get(`/dashboard/detail/${k}?currency=COP`)).body;
      expect(x.rows.reduce((a: number, r: { amount: string }) => a + num(r.amount), 0)).toBeCloseTo(num(d.kpis[k]), 2);
      expect(x.total).toBe(d.kpis[k]);
    }
    // The company table adds up to the totals, and the export has one row per company.
    expect(d.byCompany).toHaveLength(2);
    expect(d.byCompany.reduce((a: number, r: { receivable: string }) => a + num(r.receivable), 0)).toBe(num(d.kpis.receivable));
    expect(d.byCompany.reduce((a: number, r: { received: string }) => a + num(r.received), 0)).toBe(num(d.kpis.received));
    const csv = await dir.get('/export/dashboard?currency=COP&lang=en');
    expect(csv.text.trim().split('\r\n')).toHaveLength(3);
    // Second row: active projects, overdue tasks, unread notifications.
    expect(d.second).toMatchObject({ activeProjects: 2, overdueTasks: 1 });
    expect(d.second.unread).toBe(0);
    expect(d.alertCount).toBeGreaterThan(0);
    expect(d.projects.find((p: { code: string }) => p.code === 'SRV').indicators.operational.value).toBe(40);
    // A company-scoped view sees only its company.
    const b = (await dir.get('/dashboard?currency=COP', ids.coB)).body;
    expect(b.kpis.receivable).toBe('10000000.00');
    expect(b.byCompany).toHaveLength(0);
    // Collaborators get no money.
    const c = (await col.get('/dashboard?currency=COP')).body;
    expect(c.kpis).toBeNull();
    expect((await col.get('/dashboard/detail/received')).status).toBe(404);
  });
});
