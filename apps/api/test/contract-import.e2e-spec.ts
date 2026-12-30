import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { vi } from 'vitest';
import * as s from '../src/db/schema.js';
import { parseDraft } from '../src/modules/contract-reader.js';
import { freshDb, signIn, startApp } from './helpers.js';

type Session = Awaited<ReturnType<typeof signIn>>;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const draft = {
  engagement: 'SUBCONTRACT',
  payerName: 'Empresa contratante de prueba', payerTaxId: '100123456',
  beneficiaryName: 'Entidad beneficiaria de prueba', beneficiaryTaxId: '100654321',
  contractorName: 'Subcontratista de prueba',
  code: 'SUB-17', name: 'Servicio de ejemplo', type: 'SERVICES',
  currency: 'COP', amount: '7500000', startDate: '2026-02-01', endDate: '2026-10-31',
  parentCode: 'REF-08', parentAmount: '65000000', parentCurrency: 'COP',
  supervisor: null, secopRef: null, cdp: null, rp: null, notes: null, warnings: [],
};

function completion(text: string) {
  return {
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
  };
}

function response(text: string) {
  return Response.json(completion(text));
}

const project = {
  name: 'Red de bibliotecas', source: 'Cláusula segunda, pág. 3',
  activities: ['Configurar el catálogo', 'Capacitar al personal'],
};

describe('contract work plan for review', () => {
  const read = (workPlan?: unknown, projectListEvidence?: unknown) =>
    parseDraft(completion(JSON.stringify({ ...draft, workPlan, projectListEvidence })), 'OWN', draft.contractorName, 'es')?.workPlan;

  const platform = {
    name: 'Implementar y operar una plataforma de gestión de proyectos',
    source: 'Páginas 1 y 2, cláusulas primera y tercera',
    activities: ['Gestionar el proyecto', 'Revisar recursos', 'Revisar entregables', 'Garantizar la continuidad', 'Brindar soporte'],
  };
  const components = ['Infraestructura TI y mesa de ayuda', 'Gerencia del soporte de Datacenter', 'Plataforma tecnológica institucional'];
  const parts = components.map((name) => ({ name, source: 'Página 1, cláusula segunda', activities: [] }));

  it.each([null, undefined, 'El alcance del objeto comprende tres (3) componentes para gerencia diferenciados.',
    'La plataforma de gestión de proyectos tiene tres componentes.', 'No se contratan cuatro proyectos.'])(
    'keeps the scope of one contract together when the model sends four rows and evidence is %s', (evidence) => {
      expect(read([platform, ...parts], evidence)).toEqual([{
        ...platform, components, source: platform.source + ' · ' + parts[0].source,
      }]);
    });

  it('accepts nested components and merges cited duplicate scope work without duplicating tasks', () => {
    const nested = { ...platform, components: [...components, components[0], null, 'https://example.test', '<b>', platform.name] };
    expect(read([nested])).toEqual([{ ...platform, components }]);
    const extra = { ...parts[0], activities: ['Gestionar el proyecto', 'Entregar informes'] };
    expect(read([extra, nested])).toEqual([{
      ...platform, components, source: extra.source + ' · ' + platform.source,
      activities: ['Gestionar el proyecto', 'Entregar informes', ...platform.activities.slice(1)],
    }]);
  });

  it.each(['Se contratan dos (2) proyectos independientes.', 'Proyecto A: Red de bibliotecas. Proyecto B: Gestión de proyectos.',
    'Two independent projects will be delivered.'])('keeps explicitly separate projects with their own components and tasks: %s', (evidence) => {
    const rows = [project, { ...platform, components }];
    expect(read(rows, evidence)).toEqual(rows);
  });

  it('accepts a cited project without making up activities and supports older responses', () => {
    expect(read()).toEqual([]);
    expect(read(null)).toEqual([]);
    expect(read(project)).toEqual([]);
    expect(read([{ ...project, activities: [] }])).toEqual([{ ...project, activities: [] }]);
  });

  it('accepts only cited, bounded text, removing unsupported fields and duplicate entries', () => {
    expect(read([
      null, {}, { ...project, source: 'No consta' }, { ...project, source: 'Cláusula no disponible', name: 'Sin respaldo' },
      { ...project, activities: 'no es una lista' },
      { ...project, name: 'x'.repeat(141) }, { ...project, source: 'Página 3 ' + 'x'.repeat(120) },
      { ...project, name: ' Red   de\nbibliotecas ', id: 'forged', budget: '1', assignee: 'x',
        activities: [null, {}, 'x'.repeat(121), ' ', '<script>', 'https://example.test', '  Configurar el catálogo ',
          'CONFIGURAR EL CATALOGO.', 'Capacitar\t al personal'] },
      { ...project, name: 'Red de Bibliotecas.' },
    ])).toEqual([project]);
  });

  it('bounds the number of projects, individual lists and total activities', () => {
    const plans = read(Array.from({ length: 6 }, (_, i) => ({
      name: 'Sistema ' + i, source: 'Page ' + (i + 1),
      activities: Array.from({ length: 20 }, (_, j) => 'Preparar módulo ' + j),
    })), 'Se contratan cuatro proyectos independientes.');
    expect(plans).toHaveLength(4);
    expect(plans?.[0].activities).toHaveLength(16);
    expect(plans?.flatMap((p) => p.activities)).toHaveLength(24);
  });
});

describe('contract execution dates', () => {
  const signatureDate = '2026-01-14';
  const read = (fields: Record<string, unknown>) =>
    parseDraft(completion(JSON.stringify({ ...draft, signatureDate, ...fields })), 'OWN', draft.contractorName, 'es');

  it('keeps the signature and end date but ignores a proposed start without a dated act', () => {
    const result = read({ startBasis: 'ACT', startDate: signatureDate, actDate: null });
    expect(result).toMatchObject({ startBasis: 'ACT', signatureDate, startDate: null, endDate: draft.endDate });
    expect(result).not.toHaveProperty('actDate');
  });

  it('uses a dated act or an explicit start date independently of signing', () => {
    expect(read({ startBasis: 'ACT', actDate: '2026-01-23', startDate: null }))
      .toMatchObject({ startBasis: 'ACT', startDate: '2026-01-23', signatureDate });
    expect(read({ startBasis: 'DATE', actDate: null })).toMatchObject({ startDate: draft.startDate, signatureDate });
  });

  it('requires an explicit basis for starting at signature', () => {
    expect(read({ startBasis: 'SIGNATURE', startDate: null })).toMatchObject({ startDate: signatureDate });
    expect(read({ startBasis: null, startDate: signatureDate })).toMatchObject({ startDate: null, signatureDate });
    expect(read({ startBasis: 'AWARD', startDate: '2026-01-12' })).toMatchObject({ startDate: null, startBasis: null });
  });

  it('does not substitute other dates for invalid evidence', () => {
    expect(read({ startBasis: 'ACT', actDate: '2026-02-29' })).toMatchObject({ startDate: null, signatureDate });
    expect(read({ startBasis: 'SIGNATURE', signatureDate: '2026-02-30' })).toMatchObject({ startDate: null, signatureDate: null });
  });
});

describe('named contract supervisor', () => {
  const read = (supervisor: string | null, supervisorEvidence?: string) =>
    parseDraft(completion(JSON.stringify({ ...draft, supervisor, supervisorEvidence })), 'OWN', draft.contractorName, 'es');

  it('keeps an explicitly appointed person with accents, initials and surnames without disclosing the excerpt', () => {
    const name = 'María J. de la Peña-Ríos';
    const result = read(name, 'La supervisión del contrato será ejercida por MARÍA J. DE LA PEÑA-RÍOS.');
    expect(result?.supervisor).toBe(name);
    expect(result).not.toHaveProperty('supervisorEvidence');
    expect(read('Andrés Ruiz', 'Andrés Ruiz supervisará el contrato.')?.supervisor).toBe('Andrés Ruiz');
  });

  it.each([
    'Director de Tecnología', 'Supervisor designado por la Corporación', 'Por definir', 'Quien haga sus veces',
    'Corporación de Servicios', draft.payerName, 'Ana Ruiz 123456', 'Representante Legal', 'Ana',
  ])('leaves the field blank for %s', (value) => {
    expect(read(value, 'Supervisor: ' + value)?.supervisor).toBeNull();
  });

  it('does not infer the name of a director or representative from another passage', () => {
    expect(read(null)?.supervisor).toBeNull();
    const name = 'Camila Álvarez';
    for (const quote of [
      undefined, 'Representante legal: Camila Álvarez.',
      'La supervisión será ejercida por el Director Ejecutivo de la Corporación o quien él delegue por escrito.',
      'Camila Álvarez, apoderada, designará un supervisor.', 'Supervisora: Inés Camila Álvarez Díaz.',
    ]) expect(read(name, quote)?.supervisor).toBeNull();
  });
});

describe('contract PDF import', () => {
  let app: INestApplication;
  let database: Awaited<ReturnType<typeof freshDb>>;
  let finance: Session, auditor: Session;
  let foreignCompany: string;
  const provider = vi.fn<typeof fetch>();

  const upload = (who: Session, perspective: 'OWN' | 'MAIN', file = PDF, company?: string) =>
    who.post('/contracts/import-pdf', company).field('perspective', perspective)
      .attach('file', file, { filename: 'example.pdf', contentType: 'application/pdf' });

  beforeAll(async () => {
    vi.stubGlobal('fetch', provider);
    vi.stubEnv('OPENAI_API_KEY', 'sk-fake-test');
    database = await freshDb('lupa_test_contract_import');
    const { db, url } = database;
    const [other] = await db.select().from(s.companies);
    foreignCompany = other.id;
    const [own] = await db.insert(s.companies).values({
      name: draft.contractorName, shortName: 'Ejemplo', taxId: '200123456', billPrefix: 'EX',
    }).returning();
    const pass = 'contract-import-test-password';
    const passwordHash = await new PasswordHasher().hash(pass);
    const accounts = (['FINANCE', 'AUDITOR'] as const).map((role) => ({
      role, companyId: own.id, status: 'ACTIVE' as const, name: role,
      email: role.toLowerCase() + '@contract-import.test', passwordHash,
    }));
    await db.insert(s.users).values(accounts);
    app = await startApp(url);
    [finance, auditor] = await Promise.all(accounts.map((user) => signIn(app, user.email, pass)));
  }, 60_000);

  beforeEach(() => {
    provider.mockReset().mockRejectedValue(new Error('Unexpected provider request'));
  });

  afterAll(async () => {
    try {
      await app?.close();
      await database?.pool.end();
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('checks contract write permission, company scope and PDF signature before incurring charges', async () => {
    await upload(auditor, 'OWN').expect(403);
    await upload(finance, 'OWN', PDF, foreignCompany).expect(403);
    await upload(finance, 'OWN', Buffer.from('not a PDF')).expect(422);
    expect(provider).not.toHaveBeenCalled();
  });

  it('extracts a draft with distinct parties and values in a single non-stored request', async () => {
    provider.mockResolvedValueOnce(response(JSON.stringify({ ...draft, workPlan: [project] })));
    const result = await upload(finance, 'OWN');
    expect(result.body).toMatchObject({
      engagement: draft.engagement, payerName: draft.payerName, beneficiaryName: draft.beneficiaryName,
      code: draft.code, startDate: draft.startDate, parentCode: draft.parentCode, workPlan: [project],
    });
    expect(Number(result.body.amount)).toBe(7500000);
    expect(Number(result.body.parentAmount)).toBe(65000000);
    expect(provider).toHaveBeenCalledTimes(1);
    const request = new Request(...provider.mock.calls[0]);
    expect(request.url).toBe('https://api.openai.com/v1/responses');
    expect(request.method).toBe('POST');
    const body = await request.json() as { input: unknown };
    expect(body).toMatchObject({ model: 'gpt-6-luna', store: false, text: { format: {
      type: 'json_schema', schema: {
        required: expect.arrayContaining(['startDate', 'startBasis', 'actDate', 'signatureDate', 'supervisorEvidence', 'projectListEvidence', 'workPlan']),
        properties: { workPlan: { type: 'array', items: { additionalProperties: false, required: ['name', 'components', 'activities', 'source'] } } },
      },
    } } });
    expect(body.input).toContainEqual(expect.objectContaining({
      content: expect.arrayContaining([expect.objectContaining({
        type: 'input_file', file_data: 'data:application/pdf;base64,' + PDF.toString('base64'),
      })]),
    }));
    expect(await database.db.select().from(s.contracts)).toHaveLength(0);
    expect(await database.db.select().from(s.documents)).toHaveLength(0);
    expect(await database.db.select().from(s.projects)).toHaveLength(0);
    expect(await database.db.select().from(s.tasks)).toHaveLength(0);
  });

  it('keeps a main contract as a reference even when the model fills our fields', async () => {
    provider.mockResolvedValueOnce(response(JSON.stringify({
      ...draft, signatureDate: '2026-01-14', startBasis: 'ACT', actDate: '2026-01-16',
      supervisor: 'Ana Ruiz', supervisorEvidence: 'Supervisora: Ana Ruiz.', workPlan: [project],
    })));
    const result = await upload(finance, 'MAIN');
    expect(result.body).toMatchObject({
      code: null, amount: null, signatureDate: null, startBasis: null, startDate: null, endDate: null, parentCode: draft.parentCode,
      supervisor: null, workPlan: [],
    });
    expect(Number(result.body.parentAmount)).toBe(65000000);
  });

  it.each(['insufficient_quota', 'credit_balance_exhausted'])('handles %s without exposing provider diagnostics', async (code) => {
    provider.mockResolvedValueOnce(Response.json({
      error: { code, message: 'test provider diagnostic' },
    }, { status: 429 }));
    const result = await upload(finance, 'OWN').expect(503);
    expect(result.body.code).toBe('contractPdfQuota');
    expect(result.text).not.toContain('test provider diagnostic');
  });

  it('rejects malformed output without a partial draft', async () => {
    provider.mockResolvedValueOnce(response('{"amount":"5000"'));
    const result = await upload(finance, 'OWN').expect(422);
    expect(result.body.code).toBe('contractPdfUnreadable');
    expect(result.body).not.toHaveProperty('amount');
  });
});
