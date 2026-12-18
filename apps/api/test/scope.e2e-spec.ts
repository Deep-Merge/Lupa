/**
 * M1 "done when": a user tied to company B can't read or write company A's records through any endpoint,
 * and the role limits hold (project leads, auditors, sales).
 */
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { eq } from 'drizzle-orm';
import * as s from '../src/db/schema.js';
import { freshDb, signIn, startApp } from './helpers.js';

const PASS = 'scope-test-password-2026';
type Client = Awaited<ReturnType<typeof signIn>>;

describe('company scope and roles (e2e)', () => {
  let app: INestApplication;
  let end: () => Promise<void>;
  const A = {} as Record<string, string>;
  const B = {} as Record<string, string>;
  let dir: Client, finB: Client, dirB: Client, lead: Client, auditor: Client, sales: Client;

  beforeAll(async () => {
    const t = await freshDb('lupa_test_scope');
    end = () => t.pool.end();
    const db = t.db;
    const hash = await new PasswordHasher().hash(PASS);

    // The migration already created the first company from (empty) settings: that is company A.
    const [coA] = await db.select().from(s.companies);
    const [coB] = await db.insert(s.companies).values({ name: 'Nexo Tecnología S.A.S.', shortName: 'Nexo', taxId: '901.631.250-0', billPrefix: 'NX' }).returning();
    A.company = coA.id;
    B.company = coB.id;

    const user = async (email: string, role: (typeof s.role.enumValues)[number], companyId: string | null) =>
      (await db.insert(s.users).values({ email, name: email.split('@')[0], role, companyId, status: 'ACTIVE', passwordHash: hash }).returning())[0];
    const uDir = await user('dir@t.test', 'DIRECTOR', null);
    const uFinA = await user('fina@t.test', 'FINANCE', coA.id);
    await user('finb@t.test', 'FINANCE', coB.id);
    await user('dirb@t.test', 'DIRECTOR', coB.id);
    const uLead = await user('lead@t.test', 'PROJECT_LEAD', null);
    await user('aud@t.test', 'AUDITOR', null);
    await user('sales@t.test', 'SALES', null);
    A.userBound = uFinA.id;
    A.userGroup = uDir.id;

    // One full chain of records per company.
    for (const [X, co, code] of [[A, coA, 'AAA'], [B, coB, 'BBB']] as const) {
      const [cl] = await db.insert(s.clients).values({ companyId: co.id, name: `Cliente ${code}` }).returning();
      const [k] = await db.insert(s.contracts).values({ companyId: co.id, clientId: cl.id, code: `K-${code}`, name: `Contrato ${code}`, currency: 'COP', amount: '100000000', startDate: '2026-01-01' }).returning();
      const [p] = await db.insert(s.projects).values({ companyId: co.id, clientId: cl.id, contractId: k.id, code, name: `Proyecto ${code}`, currency: 'COP', amount: '60000000' }).returning();
      const [i] = await db.insert(s.instalments).values({ projectId: p.id, name: 'Anticipo', amount: '10000000', issueDate: '2026-02-01', dueDate: '2026-03-01', status: 'ISSUED' }).returning();
      const [i2] = await db.insert(s.instalments).values({ projectId: p.id, name: 'Entrega', amount: '10000000', issueDate: '2026-04-01', dueDate: '2026-05-01', status: 'PLANNED' }).returning();
      const [b] = await db.insert(s.bills).values({ projectId: p.id, instalmentId: i.id, number: `${code}-001`, amount: '10000000', issueDate: '2026-02-01', status: 'ISSUED' }).returning();
      const [sup] = await db.insert(s.billSupports).values({ billId: b.id, kind: 'RUT' }).returning();
      const [pay] = await db.insert(s.payments).values({ projectId: p.id, direction: 'IN', instalmentId: i.id, amount: '1000000', date: '2026-02-10', reference: `REF-${code}`, status: 'RECORDED' }).returning();
      const [e] = await db.insert(s.expenses).values({ projectId: p.id, category: 'TOOLS', description: `Gasto ${code}`, amount: '500000', date: '2026-02-10' }).returning();
      const [tm] = await db.insert(s.teamMembers).values({ companyId: co.id, name: `Persona ${code}` }).returning();
      const [d] = await db.insert(s.documents).values({ projectId: p.id, kind: 'OTHER', name: `Doc ${code}` }).returning();
      const [c] = await db.insert(s.contacts).values({ clientId: cl.id, name: `Contacto ${code}` }).returning();
      Object.assign(X, { client: cl.id, contract: k.id, project: p.id, instalment: i.id, planned: i2.id, bill: b.id, support: sup.id, payment: pay.id, expense: e.id, member: tm.id, document: d.id, contact: c.id });
      await db.insert(s.auditLog).values({ userId: uDir.id, companyId: co.id, action: 'create', entity: 'client', entityId: cl.id, summary: `Cliente ${code}` });
    }
    await db.update(s.projects).set({ leadId: uLead.id }).where(eq(s.projects.id, A.project));

    app = await startApp(t.url);
    [dir, finB, dirB, lead, auditor, sales] = await Promise.all(
      ['dir@t.test', 'finb@t.test', 'dirb@t.test', 'lead@t.test', 'aud@t.test', 'sales@t.test'].map((m) => signIn(app, m, PASS)),
    );
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await end?.();
  });

  const denied = (status: number) => expect([403, 404]).toContain(status);
  const text = (body: unknown) => JSON.stringify(body);

  it('company B user: every read of company A records is refused', async () => {
    const reads = [
      `/clients/${A.client}`, `/contracts/${A.contract}`, `/projects/${A.project}`, `/bills/${A.bill}/pdf`,
      `/documents/${A.document}/versions/1`,
    ];
    for (const url of reads) denied((await finB.get(url)).status);
  });

  it('company B user: every write to company A records is refused, and nothing changes', async () => {
    const writes: [keyof Client, string, Record<string, unknown>][] = [
      ['patch', `/clients/${A.client}`, { name: 'Hacked' }],
      ['post', `/clients/${A.client}/contacts`, { name: 'Intruso' }],
      ['patch', `/clients/${A.client}/contacts/${A.contact}`, { name: 'Intruso' }],
      ['del', `/clients/${A.client}/contacts/${A.contact}`, {}],
      ['post', '/clients', { name: 'Cliente infiltrado', companyId: A.company }],
      ['post', '/contracts', { clientId: A.client, code: 'X-1', name: 'Infiltrado', type: 'SERVICES', currency: 'COP', amount: '1000', startDate: '2026-01-01' }],
      ['patch', `/contracts/${A.contract}`, { name: 'Hacked' }],
      ['post', '/projects', { clientId: A.client, code: 'XX', name: 'Infiltrado', currency: 'COP', amount: '1000' }],
      ['patch', `/projects/${A.project}`, { name: 'Hacked' }],
      ['post', `/projects/${A.project}/members`, { userId: A.userGroup }],
      ['post', `/projects/${A.project}/instalments`, { name: 'Infiltrada', amount: '1000', issueDate: '2026-06-01', dueDate: '2026-07-01' }],
      ['patch', `/instalments/${A.planned}`, { name: 'Hacked' }],
      ['post', '/bills', { instalmentId: A.planned }],
      ['patch', `/bills/${A.bill}`, { concept: 'Hacked' }],
      ['patch', `/bills/${A.bill}/supports/${A.support}`, { done: true }],
      ['post', '/payments', { projectId: A.project, amount: '1000', date: '2026-02-11', reference: 'HACK-1' }],
      ['patch', `/payments/${A.payment}`, { notes: 'Hacked' }],
      ['post', `/payments/${A.payment}/status`, { status: 'CONFIRMED' }],
      ['post', '/expenses', { projectId: A.project, category: 'OTHER', description: 'Hack', amount: '1000', date: '2026-02-11' }],
      ['patch', `/expenses/${A.expense}`, { description: 'Hacked' }],
      ['post', '/team-payments', { projectId: A.project, teamMemberId: A.member, amount: '1000', date: '2026-02-11', reference: 'HACK-2' }],
      ['patch', `/team/${A.member}`, { name: 'Hacked' }],
      ['post', '/documents', { projectId: A.project, kind: 'OTHER', name: 'Hack' }],
      ['patch', `/documents/${A.document}`, { name: 'Hacked' }],
      ['del', `/documents/${A.document}`, {}],
    ];
    for (const [m, url, body] of writes) {
      const r = await (finB[m] as Client['post'])(url).send(body);
      if (![403, 404].includes(r.status)) throw new Error(`${m} ${url} → ${r.status} ${text(r.body)}`);
    }
    // Company A is untouched.
    const a = await dir.get(`/projects/${A.project}`);
    expect(a.status).toBe(200);
    expect(a.body.name).toBe('Proyecto AAA');
    expect((await dir.get(`/clients/${A.client}`)).body.contacts).toHaveLength(1);
  });

  it('company B user: asking for company A by header is refused', async () => {
    expect((await finB.get('/clients', A.company)).status).toBe(403);
    expect((await finB.get(`/payments?company=${A.company}`)).status).toBe(403);
  });

  it('company B user: lists, search, exports and dashboards hold only company B', async () => {
    const lists = ['/clients', '/contracts', '/projects', '/bills', '/payments', '/expenses', '/team', '/receivables', '/dashboard', '/alerts',
      '/audit', '/search?q=Cliente', '/search?q=REF', '/export/payments', '/export/expenses', '/export/projects', '/export/audit', '/companies'];
    for (const url of lists) {
      const r = await finB.get(url);
      expect(r.status, url).toBe(200);
      const body = r.text;
      expect(body.includes('AAA') || body.includes(A.client) || body.includes(A.company), url).toBe(false);
    }
    const own = await finB.get('/clients');
    expect(own.body.map((c: { id: string }) => c.id)).toEqual([B.client]);
  });

  it('company B director: users, companies and settings stay inside company B', async () => {
    const users = (await dirB.get('/users')).body as { id: string; companyId: string | null }[];
    expect(users.some((u) => u.id === A.userBound)).toBe(false);
    denied((await dirB.patch(`/users/${A.userGroup}`).send({ role: 'FINANCE' })).status);
    denied((await dirB.patch(`/users/${A.userBound}`).send({ status: 'SUSPENDED' })).status);
    denied((await dirB.post('/users').send({ email: 'x@t.test', name: 'Infiltrado', role: 'FINANCE', companyId: A.company })).status);
    denied((await dirB.patch(`/companies/${A.company}`).send({ name: 'Hacked S.A.S.' })).status);
    denied((await dirB.post('/companies').send({ name: 'Otra S.A.S.', shortName: 'Otra', taxId: '800.197.268-4', billPrefix: 'OT' })).status);
    denied((await dirB.put('/settings').send({ orgName: 'Hacked' })).status);
    expect((await dirB.patch(`/companies/${B.company}`).send({ phone: '+57 604 000 0000' })).status).toBe(200);
  });

  it('group director: all companies, one company, and creating needs a company', async () => {
    const all = (await dir.get('/clients')).body as { id: string }[];
    expect(all.map((c) => c.id).sort()).toEqual([A.client, B.client].sort());
    const onlyB = (await dir.get('/clients', B.company)).body as { id: string }[];
    expect(onlyB.map((c) => c.id)).toEqual([B.client]);
    const r = await dir.post('/clients').send({ name: 'Sin empresa' });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('companyRequired');
    const ok = await dir.post('/clients', B.company).send({ name: 'Cliente nuevo B' });
    expect(ok.status).toBe(201);
    expect(ok.body.companyId).toBe(B.company);
    // With company B selected, a record for company A cannot be created.
    expect((await dir.post('/clients', B.company).send({ name: 'Cruzado', companyId: A.company })).status).toBe(403);
    // The audit entry carries the company.
    const audit = (await dir.get('/audit', B.company)).body as { companyId: string; summary: string }[];
    expect(audit[0]).toMatchObject({ companyId: B.company, summary: 'Cliente nuevo B' });
  });

  it('company and client lists count their own records', async () => {
    const cos = (await dir.get('/companies')).body as { id: string; clients: number; contracts: number; projects: number }[];
    expect(cos.find((c) => c.id === A.company)).toMatchObject({ clients: 1, contracts: 1, projects: 1 });
    const cl = (await dir.get('/clients', A.company)).body as { contracts: number; projects: number }[];
    expect(cl[0]).toMatchObject({ contracts: 1, projects: 1 });
  });

  it('company tax IDs need a valid NIT check digit and are unique', async () => {
    const bad = await dir.post('/companies').send({ name: 'Mala S.A.S.', shortName: 'Mala', taxId: '800.197.268-5', billPrefix: 'MA' });
    expect(bad.body.code).toBe('invalidTaxId');
    const dup = await dir.post('/companies').send({ name: 'Copia S.A.S.', shortName: 'Copia', taxId: '901631250-0', billPrefix: 'CO' });
    expect(dup.body.code).toBe('duplicateTaxId');
    const prefix = await dir.post('/companies').send({ name: 'Prefijo S.A.S.', shortName: 'Prefijo', taxId: '800.197.268-4', billPrefix: 'nx' });
    expect(prefix.body.code).toBe('duplicatePrefix');
  });

  it('project lead: only assigned projects, and cannot open new ones', async () => {
    const list = (await lead.get('/projects')).body as { id: string }[];
    expect(list.map((p) => p.id)).toEqual([A.project]);
    expect((await lead.get(`/projects/${B.project}`)).status).toBe(404);
    expect((await lead.post('/projects').send({ clientId: A.client, code: 'NEW', name: 'Nuevo', currency: 'COP', amount: '1000' })).status).toBe(403);
    expect((await lead.get('/bills')).status).toBe(403);
  });

  it('auditor reads and exports but never writes', async () => {
    expect((await auditor.get('/payments')).status).toBe(200);
    expect((await auditor.get('/export/audit')).status).toBe(200);
    expect((await auditor.post('/clients', A.company).send({ name: 'No' })).status).toBe(403);
    expect((await auditor.patch(`/projects/${A.project}`).send({ name: 'No' })).status).toBe(403);
    expect((await auditor.get('/settings')).status).toBe(200);
    expect((await auditor.put('/settings').send({ orgName: 'No' })).status).toBe(403);
  });

  it('sales works clients but not finance', async () => {
    expect((await sales.post('/clients', B.company).send({ name: 'Prospecto B' })).status).toBe(201);
    expect((await sales.get('/payments')).status).toBe(403);
    expect((await sales.get('/receivables')).status).toBe(403);
  });
});
