/**
 * M7 hardening: the permission matrix and company isolation, end to end.
 * - every route except sign-in and health needs a session;
 * - each role reads and writes exactly the areas core's canView/canWrite give it;
 * - a company-B user sees and touches nothing of company A in the M3–M6 modules
 *   (tasks, tickets, licences, orders, alerts, reports, dashboard detail);
 * - money stays hidden from roles that do not see money.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PasswordHasher } from '@nestjs/authentication';
import { AREAS, ROLES, canView, canWrite, defaultAccess, type Area, type Role } from '@lupa/core';
import * as s from '../src/db/schema.js';
import { ORIGIN, freshDb, signIn, startApp } from './helpers.js';

const PASS = 'matrix-test-password-2026';
const ZERO = '00000000-0000-4000-8000-000000000000';
type Client = Awaited<ReturnType<typeof signIn>>;

/** One representative read per area. Documents are read through a project, so they ride on `projects`. */
const READ: Partial<Record<Area, string>> = {
  dashboard: '/dashboard?currency=COP', notifications: '/notifications', clients: '/clients', opportunities: '/opportunities', quotes: '/quotes',
  contracts: '/contracts', projects: '/projects', tasks: '/tasks', support: '/tickets', licences: '/licences', billing: '/bills', orders: '/orders',
  payments: '/payments', receivables: '/receivables?currency=COP', costs: '/costs/summary?currency=COP', treasury: '/treasury?currency=COP',
  reports: '/reports/finance?currency=COP', audit: '/audit', users: '/users', settings: '/alert-rules',
};
/** One representative write per area, sent with an empty body: the guard answers before validation does. */
const WRITE: Partial<Record<Area, string>> = {
  notifications: '/notifications/read', clients: '/clients', opportunities: '/opportunities', quotes: '/quotes', contracts: '/contracts',
  tasks: '/tasks', support: '/tickets', licences: '/licences', billing: '/bills', orders: '/orders', payments: '/payments', costs: '/expenses',
  users: '/users', settings: '/alert-rules', documents: '/documents',
};

describe('permission matrix and isolation (e2e)', () => {
  let app: INestApplication;
  let end: () => Promise<void>;
  const A = {} as Record<string, string>;
  const B = {} as Record<string, string>;
  const as = {} as Record<Role, Client>;
  let finB: Client;
  let dirB: Client;

  beforeAll(async () => {
    const t = await freshDb('lupa_test_matrix');
    end = () => t.pool.end();
    const db = t.db;
    const hash = await new PasswordHasher().hash(PASS);
    const [coA] = await db.select().from(s.companies);
    const [coB] = await db.insert(s.companies).values({ name: 'Orbe Analítica S.A.S.', shortName: 'Orbe', taxId: '900.874.512-4', billPrefix: 'OR' }).returning();
    const user = async (email: string, role: Role, companyId: string | null) =>
      (await db.insert(s.users).values({ email, name: email.split('@')[0], role, companyId, status: 'ACTIVE', passwordHash: hash }).returning())[0];
    const users = {} as Record<Role, typeof s.users.$inferSelect>;
    for (const r of ROLES) users[r] = await user(`${r.toLowerCase()}@m.test`, r, null);
    await user('finb@m.test', 'FINANCE', coB.id);
    await user('dirb@m.test', 'DIRECTOR', coB.id);

    for (const [X, co, code] of [[A, coA, 'AAA'], [B, coB, 'BBB']] as const) {
      const [cl] = await db.insert(s.clients).values({ companyId: co.id, name: `Cliente ${code}` }).returning();
      const [k] = await db.insert(s.contracts).values({ companyId: co.id, clientId: cl.id, code: `K-${code}`, name: `Contrato ${code}`, currency: 'COP', amount: '100000000', startDate: '2026-01-01' }).returning();
      const [p] = await db.insert(s.projects).values({ companyId: co.id, clientId: cl.id, contractId: k.id, code, name: `Proyecto ${code}`, currency: 'COP', amount: '60000000' }).returning();
      const [i] = await db.insert(s.instalments).values({ projectId: p.id, name: 'Anticipo', amount: '10000000', issueDate: '2026-02-01', dueDate: '2026-03-01', status: 'ISSUED' }).returning();
      const [b] = await db.insert(s.bills).values({ projectId: p.id, instalmentId: i.id, number: `${code}-001`, amount: '10000000', issueDate: '2026-02-01', dueDate: '2026-03-01', status: 'ISSUED' }).returning();
      const [task] = await db.insert(s.tasks).values({ projectId: p.id, title: `Tarea ${code}`, dueDate: '2026-03-01' }).returning();
      const [tk] = await db.insert(s.tickets).values({ projectId: p.id, number: `SOP-${code}`, subject: `Ticket ${code}`, openedAt: '2026-02-01', targetDate: '2026-02-05' }).returning();
      const [li] = await db.insert(s.licences).values({ projectId: p.id, product: `Licencia ${code}`, startDate: '2025-01-01', endDate: '2026-01-31', currency: 'COP', price: '1200000' }).returning();
      const [o] = await db.insert(s.orders).values({ projectId: p.id, type: 'EXPENSE', number: `OE-${code}`, concept: `Orden ${code}`, amount: '500000', requestDate: '2026-02-01', status: 'REQUESTED' }).returning();
      Object.assign(X, { company: co.id, client: cl.id, contract: k.id, project: p.id, bill: b.id, task: task.id, ticket: tk.id, licence: li.id, order: o.id });
    }
    // The lead runs project A; the collaborator works on it.
    const { eq } = await import('drizzle-orm');
    await db.update(s.projects).set({ leadId: users.PROJECT_LEAD.id }).where(eq(s.projects.id, A.project));
    await db.insert(s.projectMembers).values({ projectId: A.project, userId: users.COLLABORATOR.id });
    await db.update(s.tasks).set({ ownerId: users.COLLABORATOR.id }).where(eq(s.tasks.id, A.task));

    app = await startApp(t.url);
    for (const r of ROLES) as[r] = await signIn(app, `${r.toLowerCase()}@m.test`, PASS);
    finB = await signIn(app, 'finb@m.test', PASS);
    dirB = await signIn(app, 'dirb@m.test', PASS);
  }, 90_000);

  afterAll(async () => {
    await app?.close();
    await end?.();
  });

  const text = (body: unknown) => JSON.stringify(body);
  const denied = (status: number, what = '') => expect([403, 404], what).toContain(status);

  it('every route but sign-in, MFA verify, password reset and health needs a session', async () => {
    const router = (app.getHttpAdapter().getInstance() as { router: { stack: { route?: { path: string; methods: Record<string, boolean> } }[] } }).router;
    const routes = router.stack.filter((l) => l.route).flatMap((l) => Object.keys(l.route!.methods).map((m) => [m, l.route!.path] as const));
    expect(routes.length).toBeGreaterThan(120);
    const open: string[] = [];
    for (const [m, path] of routes) {
      const url = path.replace(/:\w+/g, ZERO);
      const r = await (request(app.getHttpServer()) as unknown as Record<string, (u: string) => request.Test>)[m](url).set('Origin', ORIGIN).send({});
      if (r.status !== 401) open.push(`${m.toUpperCase()} ${path}`);
    }
    // Only the doors into a session are open, and they reject a blank request on their own terms.
    for (const x of open) expect(x).toMatch(/^(GET \/health|POST \/auth\/(sign-in|sign-out|mfa\/verify|forgot|reset|password\/(forgot|reset)|accept|invite\/accept)\b.*)/);
  });

  it('reads: each role gets exactly the areas it may view', async () => {
    const wrong: string[] = [];
    for (const r of ROLES) for (const [area, url] of Object.entries(READ) as [Area, string][]) {
      const res = await as[r].get(url);
      const want = canView(r, area) ? 200 : 403;
      if (res.status !== want) wrong.push(`${r} GET ${url}: ${res.status}, expected ${want}`);
    }
    expect(wrong).toEqual([]);
    expect(Object.keys(READ).length + 1).toBe(AREAS.length);
  });

  it('writes: each role is refused exactly where it may not write', async () => {
    const wrong: string[] = [];
    for (const r of ROLES) for (const [area, url] of Object.entries(WRITE) as [Area, string][]) {
      const res = await as[r].post(url).send({});
      const allowed = canWrite(r, area);
      if (allowed ? res.status === 403 || res.status === 401 : res.status !== 403) wrong.push(`${r} POST ${url}: ${res.status}, ${allowed ? 'allowed' : 'refused'} expected`);
    }
    expect(wrong).toEqual([]);
  });

  it('company B: lists of the M3–M6 modules hold nothing of company A', async () => {
    for (const url of ['/tasks', '/tickets', '/licences', '/orders', '/notifications?cutoff=2026-12-17', '/alerts?cutoff=2026-12-17', '/treasury?currency=COP', '/costs/summary?currency=COP',
      '/reports/finance?currency=COP', '/reports/operations?currency=COP', '/reports/receivables?currency=COP', '/reports/orders?currency=COP', '/dashboard?currency=COP&cutoff=2026-12-17',
      '/dashboard/detail/receivable?currency=COP', '/export/report/orders?currency=COP', '/export/dashboard?currency=COP']) {
      const r = await finB.get(url);
      expect(r.status, url).toBe(200);
      const body = r.text;
      for (const id of Object.values(A)) expect(body, `${url} leaks ${id}`).not.toContain(id);
      expect(body, url).not.toMatch(/AAA/);
    }
    // And company B's own records are there.
    expect(text((await finB.get('/orders')).body)).toContain(B.order);
    expect(text((await finB.get('/tickets')).body)).toContain(B.ticket);
  });

  it('company B: every read or write of a company A record in the M3–M6 modules is refused', async () => {
    denied((await finB.get(`/orders/${A.order}`)).status, 'get `/orders/${A.order}`');
    denied((await finB.patch(`/orders/${A.order}`).send({ concept: 'hack' })).status, 'patch `/orders/${A.order}`');
    denied((await finB.post(`/orders/${A.order}/actions/cancel`).send({ reason: 'hack hack' })).status, 'post `/orders/${A.order}/actions/cancel`');
    denied((await finB.post(`/orders/${A.order}/settle`).send({ amount: '1', date: '2026-02-02', reference: 'X-1' })).status, 'post `/orders/${A.order}/settle`');
    denied((await finB.patch(`/tickets/${A.ticket}`).send({ subject: 'hack' })).status, 'patch `/tickets/${A.ticket}`');
    denied((await finB.patch(`/licences/${A.licence}`).send({ product: 'hack' })).status, 'patch `/licences/${A.licence}`');
    denied((await finB.patch(`/tasks/${A.task}`).send({ title: 'hack' })).status, 'patch `/tasks/${A.task}`');
    denied((await finB.get(`/projects/${A.project}/history`)).status, 'get `/projects/${A.project}/history`');
    denied((await finB.post('/tickets').send({ projectId: A.project, subject: 'hack ticket', openedAt: '2026-02-01', slaResponseHours: 4, slaResolutionHours: 24 })).status, "post '/tickets'");
    denied((await finB.post('/licences').send({ projectId: A.project, product: 'hack', startDate: '2026-01-01', endDate: '2026-12-31', price: '1' })).status, "post '/licences'");
    denied((await finB.post('/orders').send({ projectId: A.project, type: 'EXPENSE', concept: 'hack', amount: '1', requestDate: '2026-02-01' })).status, "post '/orders'");
    denied((await finB.get('/tickets', A.company)).status, "get '/tickets', A.company");
    // Nothing changed.
    const dir = as.DIRECTOR;
    expect(text((await dir.get('/tickets')).body)).toContain('Ticket AAA');
    expect(text((await dir.get('/licences')).body)).toContain('Licencia AAA');
    expect(text((await dir.get(`/orders/${A.order}`)).body)).toContain('Orden AAA');
  });

  it('project reach: the collaborator sees only project A, its own task and no money', async () => {
    const c = as.COLLABORATOR;
    const tickets = (await c.get('/tickets')).body as { id: string }[];
    expect(tickets.map((x) => x.id)).toEqual([A.ticket]);
    const tasks = (await c.get('/tasks')).body as { id: string }[];
    expect(tasks.map((x) => x.id)).toEqual([A.task]);
    const lic = (await c.get('/licences')).body as { id: string; price?: string }[];
    if (lic.length) expect(lic.every((x) => x.price === undefined)).toBe(true);
    expect((await c.get('/reports/finance?currency=COP')).status).toBe(403);
    const dash = (await c.get('/dashboard?currency=COP')).body as { kpis?: unknown };
    expect(dash.kpis ?? null).toBeNull();
    const alerts = (await c.get('/notifications?cutoff=2026-12-17')).body as { projectId: string | null; amount?: string | null }[];
    expect(alerts.length).toBeGreaterThan(0);
    expect(alerts.filter((a) => a.projectId !== A.project || (a.amount ?? null) !== null)).toEqual([]);
  });

  it('project reach: the lead sees project A only, across the new modules', async () => {
    const l = as.PROJECT_LEAD;
    for (const url of ['/tickets', '/licences', '/tasks']) {
      const body = text((await l.get(url)).body);
      expect(body, url).toContain(A.project);
      expect(body, url).not.toContain(B.project);
    }
    denied((await l.patch(`/tickets/${B.ticket}`).send({ subject: 'hack' })).status, 'patch `/tickets/${B.ticket}`');
  });

  it('security events reach the audit log: sign-in and a refused password change leaves no trace', async () => {
    const before = ((await as.DIRECTOR.get('/audit')).body as { rows?: { action: string }[] } | { action: string }[]);
    const rows = (Array.isArray(before) ? before : before.rows ?? []) as { action: string; entity: string }[];
    expect(rows.some((r) => r.action === 'signIn' && r.entity === 'user')).toBe(true);
    expect((await as.SALES.post('/auth/password').send({ current: 'wrong-password', next: 'another-password-2026' })).status).toBe(422);
    const after = ((await as.DIRECTOR.get('/audit')).body as { rows?: { action: string }[] } | { action: string }[]);
    const rows2 = (Array.isArray(after) ? after : after.rows ?? []) as { action: string }[];
    expect(rows2.some((r) => r.action === 'passwordChange')).toBe(false);
  });

  it('alert rules and the digest are the director’s alone', async () => {
    for (const r of ROLES.filter((x) => x !== 'DIRECTOR')) {
      expect((await as[r].get('/alert-rules')).status, r).toBe(403);
      expect((await as[r].post('/alert-rules/digest/send').send({})).status, r).toBe(403);
    }
    expect((await finB.patch(`/alert-rules/${ZERO}`).send({ days: 3 })).status).toBe(403);
    expect((await as.DIRECTOR.get('/alert-rules')).status).toBe(200);
  });

  it('only group directors manage access, with a complete and constrained module map', async () => {
    const path = '/users/roles';
    const dir = as.DIRECTOR;
    const access = defaultAccess('SALES');
    expect((await dir.get(path).expect(200)).body.SALES).toEqual(access);
    expect((await as.AUDITOR.get(path).expect(200)).body.SALES).toEqual(access);
    await as.SALES.get(path).expect(403);
    for (const actor of [dirB, as.AUDITOR, as.FINANCE, as.COLLABORATOR]) {
      await actor.patch(path + '/SALES').send({ access }).expect(403);
    }
    for (const invalid of [{}, { ...access, social: 'write' }, { ...access, settings: 'write' }, { ...access, users: 'write' },
      { ...access, billing: 'bogus' }, { ...access, dashboard: 'none' }]) {
      await dir.patch(path + '/SALES').send({ access: invalid }).expect(400);
    }
    await dir.patch(path + '/OTHER').send({ access }).expect(400);
    await dir.patch(path + '/DIRECTOR').send({ access: { ...defaultAccess('DIRECTOR'), users: 'view' } }).expect(400);
    await dir.patch(path + '/AUDITOR').send({ access: { ...defaultAccess('AUDITOR'), billing: 'write' } }).expect(400);
    await dir.patch(path + '/COLLABORATOR').send({ access: { ...defaultAccess('COLLABORATOR'), costs: 'view' } }).expect(400);
    expect((await dir.get(path).expect(200)).body.SALES).toEqual(access);
  });

  it('updates active sessions, linked views and downloads, without changing other roles or company scope', async () => {
    const path = '/users/roles';
    const dir = as.DIRECTOR;
    const project = (await dir.get('/projects/' + B.project).expect(200)).body;
    expect(Number(project.contractAmount)).toBe(100000000);
    expect(Number(project.amount)).toBe(60000000);
    const finance = { ...defaultAccess('FINANCE'), projects: 'view', tasks: 'write', clients: 'view', contracts: 'none',
      documents: 'none', payments: 'none', notifications: 'none' };
    const sales = { ...defaultAccess('SALES'), billing: 'view', projects: 'none' };
    await Promise.all([dir.patch(path + '/FINANCE').send({ access: finance }).expect(200),
      dir.patch(path + '/SALES').send({ access: sales }).expect(200)]);
    const roles = (await dir.get(path).expect(200)).body;
    expect(roles.FINANCE).toEqual(finance);
    expect(roles.SALES).toEqual(sales);
    expect(roles.AUDITOR).toEqual(defaultAccess('AUDITOR'));
    expect((await as.FINANCE.get('/auth/me')).body.user.access).toEqual(finance);
    expect((await finB.get('/auth/me')).body.user.access).toEqual(finance);
    expect((await finB.get('/settings')).body).not.toHaveProperty('roleAccess');
    await finB.get('/contracts').expect(403);
    await finB.post('/clients').send({}).expect(403);
    await finB.get('/clients').expect(200);
    await finB.get('/documents?projectId=' + B.project).expect(403);
    await finB.get('/documents/' + ZERO + '/versions/1').expect(403);
    await finB.get('/export/payments').expect(403);
    expect((await finB.get('/dashboard/detail/received')).body.rows).toEqual([]);
    await finB.get('/notifications').expect(403);
    await finB.patch('/projects/' + B.project).send({ name: 'Otro nombre' }).expect(403);
    expect((await finB.get('/clients/' + B.client)).body.contracts).toEqual([]);
    expect((await finB.get('/projects/' + B.project)).body).toMatchObject({ contractName: null, contractAmount: null, documents: [], payments: [] });
    await finB.patch('/tasks/' + B.task).send({ title: 'Prueba de permisos' }).expect(200);
    await finB.patch('/tasks/' + A.task).send({ title: 'Otra empresa' }).expect(404);
    await as.SALES.get('/bills').expect(200);
    await as.SALES.post('/bills').send({}).expect(403);
    expect((await as.SALES.get('/contracts/' + A.contract)).body.projects).toEqual([]);
    const audit = (await dir.get('/audit')).body;
    expect(audit.rows ?? audit).toContainEqual(expect.objectContaining({ entity: 'role', entityId: 'FINANCE' }));
    await dir.patch(path + '/FINANCE').send({ access: defaultAccess('FINANCE') }).expect(200);
    await dir.patch(path + '/SALES').send({ access: defaultAccess('SALES') }).expect(200);
    await finB.get('/contracts').expect(200);
  });
});
