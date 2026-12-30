import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { formatNit } from '@lupa/core';
import { eq, inArray } from 'drizzle-orm';
import * as s from '../src/db/schema.js';
import { freshDb, signIn, startApp } from './helpers.js';

type Session = Awaited<ReturnType<typeof signIn>>;
const path = '/contracts/from-pdf';
const party = (name: string, base?: string, type: 'PRIVATE' | 'PUBLIC' = 'PRIVATE') => ({
  name, taxId: base ? formatNit(base) : null, country: 'Colombia', type,
});
type Party = ReturnType<typeof party> | { id: string };

describe('saving reviewed PDF contracts with their parties', () => {
  let app: INestApplication;
  let database: Awaited<ReturnType<typeof freshDb>>;
  let finance: Session, sales: Session;
  let companyId: string, otherCompany: string, otherClient: string, knownId: string;
  const own = party('Servicios del Bosque S.A.S.', '901210001');
  const known = party('Logística del Río S.A.S.', '901210002');
  const direct = (code: string, payer: Party) => ({
    companyId, code, payer, beneficiary: null, engagement: 'DIRECT', status: 'DRAFT',
    name: 'Servicio de prueba', type: 'SERVICES', startDate: '2026-01-01', currency: 'COP', amount: '1400000',
  });
  const subcontract = (code: string, payer: Party, beneficiary: Party) => ({
    ...direct(code, payer), engagement: 'SUBCONTRACT', beneficiary, parentCode: 'MAIN-17',
    parentCurrency: 'COP', parentAmount: '180000000',
  });
  const clients = () => database.db.select().from(s.clients).where(eq(s.clients.companyId, companyId));
  const audit = () => database.db.select().from(s.auditLog).where(inArray(s.auditLog.entity, ['client', 'contract']));
  const snapshot = async () => ({
    clients: (await clients()).map((c) => c.id).sort(),
    contracts: (await database.db.select().from(s.contracts)).map((c) => c.id).sort(),
    events: (await audit()).map((entry) => entry.id).sort(),
  });

  beforeAll(async () => {
    database = await freshDb('lupa_test_contract_parties');
    const { db, url } = database;
    const [other] = await db.select().from(s.companies);
    otherCompany = other.id;
    const [company] = await db.insert(s.companies).values({
      name: own.name, shortName: 'Bosque', taxId: own.taxId!, billPrefix: 'BSQ',
    }).returning();
    companyId = company.id;
    const [local, foreign] = await db.insert(s.clients).values([
      { ...known, companyId }, { ...known, companyId: otherCompany },
    ]).returning();
    knownId = local.id;
    otherClient = foreign.id;
    const password = 'contract-parties-testing-2026';
    const passwordHash = await new PasswordHasher().hash(password);
    const users = (['FINANCE', 'SALES'] as const).map((role) => ({
      role, name: role, companyId, status: 'ACTIVE' as const, passwordHash,
      email: role.toLowerCase() + '@contract-parties.test',
    }));
    await db.insert(s.users).values(users);
    app = await startApp(url);
    [finance, sales] = await Promise.all(users.map((user) => signIn(app, user.email, password)));
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await database?.pool.end();
  });

  it('requires contract write access and rejects foreign companies and client IDs', async () => {
    const before = await snapshot();
    const body = direct('SCOPE-1', party('Cliente de prueba'));
    await sales.post(path).send(body).expect(403);
    await finance.post(path).send({ ...body, companyId: otherCompany }).expect(403);
    await finance.post(path).send(direct('SCOPE-2', { id: otherClient })).expect(404);
    await finance.post(path).send(subcontract('SCOPE-3', body.payer, { id: otherClient })).expect(404);
    expect(await snapshot()).toEqual(before);
  });

  it('creates both parties, assigns their respective roles and audits the three records', async () => {
    const payer = party('Integraciones del Norte SAS', '901210003');
    const beneficiary = party('Instituto Provincial', '901210004', 'PUBLIC');
    const input = subcontract('SUB-01', payer, beneficiary);
    const { body } = await finance.post(path).send(input).expect(201);
    const rows = await clients();
    expect(rows.find((c) => c.id === body.clientId)).toMatchObject({ name: payer.name, type: 'PRIVATE' });
    expect(rows.find((c) => c.id === body.beneficiaryId)).toMatchObject({ name: beneficiary.name, type: 'PUBLIC' });
    expect(Number(body.amount)).toBe(1400000);
    expect(Number(body.parentAmount)).toBe(180000000);
    const events = await audit();
    for (const id of [body.id, body.clientId, body.beneficiaryId]) {
      expect(events.filter((e) => e.entityId === id && e.action === 'create' && e.companyId === companyId)).toHaveLength(1);
    }
  });

  it('accepts a direct payer without a tax ID and resolves a later normalized name without a duplicate', async () => {
    const first = await finance.post(path).send(direct('DIR-01', party('Café Central S.A.S.'))).expect(201);
    const next = await finance.post(path).send(direct('DIR-02', party('CAFE CENTRAL SAS'))).expect(201);
    expect(next.body).toMatchObject({ clientId: first.body.clientId, beneficiaryId: null, engagement: 'DIRECT' });
    expect((await clients()).find((c) => c.id === first.body.clientId)).toMatchObject({ name: 'Café Central S.A.S.', taxId: null });
  });

  it('reuses a normalized NIT within the correct company and accepts a selected beneficiary', async () => {
    const payer = { ...known, name: 'LOGISTICA DEL RIO SAS', taxId: known.taxId!.replaceAll('.', '') };
    const result = await finance.post(path).send(direct('DIR-03', payer)).expect(201);
    expect(result.body.clientId).toBe(knownId);
    const linked = await finance.post(path).send(subcontract('SUB-02', party('Otro pagador'), { id: knownId })).expect(201);
    expect(linked.body.beneficiaryId).toBe(knownId);
    expect((await clients()).find((c) => c.id === knownId)).toMatchObject(known);
  });

  it('serializes simultaneous saves to create the same payer only once', async () => {
    const payer = party('Nube de Colores SAS', '901210005');
    const [a, b] = await Promise.all(['RACE-1', 'RACE-2'].map((code) =>
      finance.post(path).send(direct(code, payer)).expect(201)));
    expect(a.body.id).not.toBe(b.body.id);
    expect(a.body.clientId).toBe(b.body.clientId);
    expect((await clients()).filter((c) => c.name === payer.name)).toHaveLength(1);
    expect((await audit()).filter((e) => e.entityId === a.body.clientId && e.action === 'create')).toHaveLength(1);
  });

  it('rejects conflicting identity data, a bad check digit, our own company and identical parties', async () => {
    const before = await snapshot();
    const invalid = known.taxId!.replace(/\d$/, (digit) => String((Number(digit) + 1) % 10));
    const cases = [
      [direct('BAD-1', party(known.name, '901210006')), 'partyConflict'],
      [direct('BAD-2', { ...known, taxId: invalid }), 'invalidTaxId'],
      [direct('BAD-3', own), 'partyIsCompany'],
      [subcontract('BAD-4', { id: knownId }, { id: knownId }), 'beneficiaryIsPayer'],
      [subcontract('BAD-5', party('No debe guardarse'), own), 'partyIsCompany'],
      [direct('BAD-6', { ...known, name: 'Una empresa diferente' }), 'partyConflict'],
      [direct('BAD-7', party('Logística del Río')), 'partyAmbiguous'],
    ] as const;
    for (const [body, error] of cases) {
      const result = await finance.post(path).send(body).expect(422);
      expect(result.body.code).toBe(error);
    }
    expect(await snapshot()).toEqual(before);
  });

  it('rolls back new parties and their audit entries on a duplicate contract code', async () => {
    await finance.post(path).send(direct('DUP-01', { id: knownId })).expect(201);
    const before = await snapshot();
    const duplicate = subcontract('dup-01', party('Pagador transitorio'), party('Beneficiario transitorio'));
    const result = await finance.post(path).send(duplicate).expect(422);
    expect(result.body.code).toBe('duplicateCode');
    expect(await snapshot()).toEqual(before);
  });

  it('checks the reviewed identity again, without overwriting a client changed by someone else', async () => {
    const before = await snapshot();
    const payer = { id: knownId, expected: { name: 'Nombre anterior', taxId: known.taxId } };
    const conflict = await finance.post(path).send(direct('STALE-1', payer)).expect(422);
    expect(conflict.body.code).toBe('partyConflict');
    const wrongCountry = { ...party('Foreign Co'), type: 'INTERNATIONAL' as const };
    await finance.post(path).send({ ...direct('INT-1', payer), payer: wrongCountry }).expect(422);
    expect(await snapshot()).toEqual(before);
    payer.expected.name = known.name;
    const result = await finance.post(path).send(direct('STALE-1', payer)).expect(201);
    expect(result.body.clientId).toBe(knownId);
    expect((await snapshot()).clients).toEqual(before.clients);
  });
});
