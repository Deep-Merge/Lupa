/**
 * Development seed: SAMPLE data shaped like Androw's five projects.
 * Amounts, dates and client details are examples, to be replaced with the real figures.
 * Run: npm run db:seed -w @lupa/api   (wipes business data, keeps nothing)
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { PasswordHasher } from '@nestjs/authentication';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import * as s from './schema.js';

const db = drizzle(process.env.DATABASE_URL!);

async function main() {
  await db.execute(`truncate audit_log, document_versions, documents, bill_supports, bills, payments, expenses, instalments,
    project_members, projects, team_members, contracts, contacts, clients, auth_sessions, auth_mfa_totp, auth_mfa_recovery,
    auth_mfa_failures, auth_email_tokens, users, settings restart identity cascade`);

  /* Test sign-in for development, kept only in apps/api/.env (never in code or chat). */
  let pass = process.env.SEED_ADMIN_PASSWORD;
  if (!pass) {
    pass = randomBytes(9).toString('base64url');
    const env = readFileSync('.env', 'utf8');
    writeFileSync('.env', env.trimEnd() + `\nSEED_ADMIN_EMAIL=direccion@lupa.test\nSEED_ADMIN_PASSWORD=${pass}\n`);
  }
  const hasher = new PasswordHasher();
  const hash = await hasher.hash(pass);
  const [dir] = await db.insert(s.users).values({ email: (process.env.SEED_ADMIN_EMAIL ?? 'direccion@lupa.test').toLowerCase(), name: 'Androw Navarrete', role: 'DIRECTOR', status: 'ACTIVE', locale: 'es', passwordHash: hash }).returning();
  const [fin] = await db.insert(s.users).values({ email: 'finanzas@lupa.test', name: 'Paula Martínez', role: 'FINANCE', status: 'ACTIVE', locale: 'es', passwordHash: hash }).returning();
  const [col] = await db.insert(s.users).values({ email: 'equipo@lupa.test', name: 'Diego Rojas', role: 'COLLABORATOR', status: 'ACTIVE', locale: 'en', passwordHash: hash }).returning();

  await db.insert(s.settings).values({ id: 1, orgName: 'Lupa Consultores S.A.S.', taxId: '901.555.123-4', city: 'Bogotá', address: 'Calle 93 # 11-26, Bogotá', email: 'cobros@lupa.test', phone: '+57 601 555 0100', billPrefix: 'CC' });

  const C = await db.insert(s.clients).values([
    { name: 'Procuraduría General de la Nación', sector: 'Sector público', city: 'Bogotá' },
    { name: 'Observatorio Radar Político', sector: 'Medios y análisis', city: 'Bogotá' },
    { name: 'Asesorías Migratorias Andinas', sector: 'Servicios legales', city: 'Medellín' },
    { name: 'Live Insight Research', sector: 'Investigación de mercados', city: 'Bogotá' },
    { name: 'Grupo Consultor del Valle de México', sector: 'Consultoría', city: 'Ciudad de México' },
  ]).returning();
  const [pgnC, radarC, inmC, liveC, mxC] = C;
  await db.insert(s.contacts).values([
    { clientId: pgnC.id, name: 'Supervisión del contrato', position: 'Supervisor', email: 'supervision@pgn.test', isPrimary: true },
    { clientId: mxC.id, name: 'Mariana Ortega', position: 'Dirección de proyectos', email: 'mariana@gcvm.test', isPrimary: true },
  ]);

  const K = await db.insert(s.contracts).values([
    { clientId: pgnC.id, code: 'PGN-2026-118', name: 'Analítica de datos para la gestión disciplinaria', type: 'SERVICES', currency: 'COP', amount: '60000000', startDate: '2026-06-01', endDate: '2027-03-31', supervisor: 'Supervisión PGN' },
    { clientId: radarC.id, code: 'RAD-2026-07', name: 'Monitoreo y tablero electoral', type: 'CONSULTING', currency: 'COP', amount: '40000000', startDate: '2026-07-15', endDate: '2027-02-28' },
    { clientId: inmC.id, code: 'INM-2026-03', name: 'Plataforma de seguimiento de trámites', type: 'SERVICES', currency: 'COP', amount: '30000000', startDate: '2026-08-01', endDate: '2027-01-31' },
    { clientId: liveC.id, code: 'LIV-2026-11', name: 'Estudio de audiencias y licencia de datos', type: 'LICENSE', currency: 'COP', amount: '20000000', startDate: '2026-09-01', endDate: '2027-02-28' },
    { clientId: mxC.id, code: 'MX-2026-02', name: 'Consultoría regional México', type: 'CONSULTING', currency: 'USD', amount: '20000', startDate: '2026-08-15', endDate: '2027-04-30' },
  ]).returning();

  const P = await db.insert(s.projects).values([
    { clientId: pgnC.id, contractId: K[0].id, code: 'PGN', name: 'PGN · Analítica disciplinaria', currency: 'COP', amount: '60000000', costBudget: '24000000', leadId: dir.id, startDate: '2026-06-01', endDate: '2027-03-31', progress: 64, risk: 'LOW', status: 'ACTIVE', description: 'Modelo analítico y tableros para la gestión disciplinaria.' },
    { clientId: radarC.id, contractId: K[1].id, code: 'RAD', name: 'Radar Político', currency: 'COP', amount: '40000000', costBudget: '18000000', leadId: dir.id, startDate: '2026-07-15', endDate: '2027-02-28', progress: 48, risk: 'MEDIUM', status: 'ACTIVE' },
    { clientId: inmC.id, contractId: K[2].id, code: 'INM', name: 'Inmigración', currency: 'COP', amount: '30000000', costBudget: '12000000', leadId: col.id, startDate: '2026-08-01', endDate: '2027-01-31', progress: 55, risk: 'HIGH', status: 'ACTIVE' },
    { clientId: liveC.id, contractId: K[3].id, code: 'LIV', name: 'Live Insight', currency: 'COP', amount: '20000000', costBudget: '8000000', leadId: dir.id, startDate: '2026-09-01', endDate: '2027-02-28', progress: 35, risk: 'LOW', status: 'ACTIVE' },
    { clientId: mxC.id, contractId: K[4].id, code: 'MX', name: 'México', currency: 'USD', amount: '20000', costBudget: '8000', leadId: dir.id, startDate: '2026-08-15', endDate: '2027-04-30', progress: 50, risk: 'LOW', status: 'ACTIVE' },
  ]).returning();
  const [pgn, rad, inm, liv, mx] = P;
  await db.insert(s.projectMembers).values([{ projectId: pgn.id, userId: col.id }, { projectId: inm.id, userId: col.id }, { projectId: pgn.id, userId: fin.id }]);

  type I = typeof s.instalments.$inferInsert;
  const plan = (project: typeof pgn, rows: [string, string, string, string, I['status']][]) =>
    rows.map(([name, amount, issueDate, dueDate, status]) => ({ projectId: project.id, name, amount, issueDate, dueDate, status }));
  const ins = await db.insert(s.instalments).values([
    ...plan(pgn, [
      ['Anticipo', '12000000', '2026-06-05', '2026-07-05', 'ISSUED'],
      ['Entrega 1', '14000000', '2026-09-01', '2026-09-30', 'ISSUED'],
      ['Entrega 2', '14000000', '2026-11-03', '2026-12-03', 'ISSUED'],
      ['Entrega 3', '10000000', '2026-12-10', '2027-01-09', 'ISSUED'],
      ['Cierre', '10000000', '2027-03-15', '2027-04-14', 'PLANNED'],
    ]),
    ...plan(rad, [
      ['Anticipo', '10000000', '2026-07-20', '2026-08-19', 'ISSUED'],
      ['Informe de mitad de periodo', '15000000', '2026-10-15', '2026-11-14', 'ISSUED'],
      ['Tablero final', '15000000', '2027-02-15', '2027-03-17', 'PLANNED'],
    ]),
    ...plan(inm, [
      ['Anticipo', '9000000', '2026-08-05', '2026-09-04', 'ISSUED'],
      ['Entrega funcional', '12000000', '2026-10-01', '2026-10-31', 'ISSUED'],
      ['Puesta en marcha', '9000000', '2026-12-20', '2027-01-19', 'PLANNED'],
    ]),
    ...plan(liv, [
      ['Licencia de datos', '8000000', '2026-09-05', '2026-10-05', 'ISSUED'],
      ['Informe de audiencias', '12000000', '2026-12-01', '2026-12-31', 'ISSUED'],
    ]),
    ...plan(mx, [
      ['Kick-off', '6000', '2026-08-20', '2026-09-19', 'ISSUED'],
      ['Diagnóstico regional', '4000', '2026-10-15', '2026-11-14', 'ISSUED'],
      ['Informe final', '10000', '2027-03-20', '2027-04-19', 'PLANNED'],
    ]),
  ]).returning();
  const find = (project: typeof pgn, name: string) => ins.find((i) => i.projectId === project.id && i.name === name)!;

  type Pay = typeof s.payments.$inferInsert;
  const pin = (project: typeof pgn, i: string, amount: string, withholding: string, date: string, reference: string, status: Pay['status'] = 'RECONCILED'): Pay =>
    ({ projectId: project.id, direction: 'IN', instalmentId: find(project, i).id, amount, withholding, date, reference, status, method: 'Transferencia', createdBy: fin.id });
  await db.insert(s.payments).values([
    pin(pgn, 'Anticipo', '11520000', '480000', '2026-07-02', 'TRX-PGN-0702'),
    pin(pgn, 'Entrega 1', '13440000', '560000', '2026-09-28', 'TRX-PGN-0928'),
    pin(pgn, 'Entrega 2', '13440000', '560000', '2026-12-01', 'TRX-PGN-1201', 'CONFIRMED'),
    pin(rad, 'Anticipo', '9600000', '400000', '2026-08-14', 'TRX-RAD-0814'),
    pin(rad, 'Informe de mitad de periodo', '7200000', '300000', '2026-11-28', 'TRX-RAD-1128', 'CONFIRMED'),
    pin(inm, 'Anticipo', '8640000', '360000', '2026-09-02', 'TRX-INM-0902'),
    pin(liv, 'Licencia de datos', '7680000', '320000', '2026-10-03', 'TRX-LIV-1003'),
    pin(mx, 'Kick-off', '6000', '0', '2026-09-15', 'WIRE-MX-0915'),
    pin(mx, 'Diagnóstico regional', '4000', '0', '2026-11-12', 'WIRE-MX-1112'),
    { ...pin(rad, 'Informe de mitad de periodo', '500000', '0', '2026-12-04', 'TRX-RAD-1204-X'), status: 'REVERSED', reversalReason: 'Referencia bancaria duplicada', reversedAt: new Date('2026-12-05T15:00:00Z') },
  ]);

  const T = await db.insert(s.teamMembers).values([
    { name: 'Diego Rojas', specialty: 'Ciencia de datos', email: 'diego@lupa.test' },
    { name: 'Laura Gómez', specialty: 'Desarrollo web', email: 'laura@lupa.test' },
    { name: 'Camilo Pérez', specialty: 'Análisis político', email: 'camilo@lupa.test' },
  ]).returning();
  const teamPay: [typeof pgn, number, string, string, string][] = [
    [pgn, 0, '4000000', '2026-09-30', 'NOM-0930-DR'], [pgn, 0, '4000000', '2026-11-30', 'NOM-1130-DR'],
    [inm, 1, '2500000', '2026-10-31', 'NOM-1031-LG'], [inm, 1, '2500000', '2026-11-30', 'NOM-1130-LG'],
    [rad, 2, '2500000', '2026-10-31', 'NOM-1031-CP'], [rad, 2, '2500000', '2026-12-10', 'NOM-1210-CP'],
  ];
  for (const [project, m, amount, date, reference] of teamPay) {
    const [e] = await db.insert(s.expenses).values({ projectId: project.id, category: 'STAFF', description: `Honorarios ${T[m].name}`, payee: T[m].name, teamMemberId: T[m].id, amount, date, status: 'APPROVED' }).returning();
    await db.insert(s.payments).values({ projectId: project.id, direction: 'OUT', expenseId: e.id, teamMemberId: T[m].id, amount, withholding: '0', date, reference, status: 'CONFIRMED', method: 'Transferencia', createdBy: fin.id });
  }
  const other: [typeof pgn, typeof s.expenses.$inferInsert['category'], string, string, string, string][] = [
    [pgn, 'INFRASTRUCTURE', 'Servidores en la nube', 'Proveedor cloud', '1500000', '2026-12-05'],
    [liv, 'TOOLS', 'Licencias de software de encuestas', 'Proveedor SaaS', '1500000', '2026-10-10'],
    [rad, 'THIRD_PARTY', 'Trabajo de campo regional', 'Encuestas Regionales S.A.S.', '6000000', '2026-12-12'],
    [mx, 'THIRD_PARTY', 'Consultor local en Ciudad de México', 'Consultor local', '4000', '2026-11-20'],
  ];
  for (const [project, category, description, payee, amount, date] of other) {
    const [e] = await db.insert(s.expenses).values({ projectId: project.id, category, description, payee, amount, date, status: 'APPROVED' }).returning();
    await db.insert(s.payments).values({ projectId: project.id, direction: 'OUT', expenseId: e.id, amount, withholding: '0', date, reference: `EGR-${project.code}-${date.replace(/-/g, '')}`, status: 'CONFIRMED', method: 'Transferencia', createdBy: fin.id });
  }

  /* Cuentas de cobro with their radicado status */
  const bill = async (project: typeof pgn, i: string, n: number, status: typeof s.bills.$inferInsert['status'], filingNumber: string | null, filedAt: string | null, allDone: boolean) => {
    const inst = find(project, i);
    const [b] = await db.insert(s.bills).values({ projectId: project.id, instalmentId: inst.id, number: `CC-${project.code}-${String(n).padStart(3, '0')}`, amount: inst.amount, issueDate: inst.issueDate, concept: inst.name, status, filingNumber, filedAt }).returning();
    await db.insert(s.billSupports).values((['REPORT', 'SUPERVISOR_CERT', 'PILA', 'RUT'] as const).map((kind, k) => ({ billId: b.id, kind, done: allDone || k >= 2 })));
  };
  await bill(pgn, 'Anticipo', 1, 'ACCEPTED', 'E-2026-118-0412', '2026-06-08', true);
  await bill(pgn, 'Entrega 1', 2, 'ACCEPTED', 'E-2026-118-1033', '2026-09-03', true);
  await bill(pgn, 'Entrega 2', 3, 'ACCEPTED', 'E-2026-118-1544', '2026-11-04', true);
  await bill(pgn, 'Entrega 3', 4, 'FILED', 'E-2026-118-1890', '2026-12-11', false);
  await bill(rad, 'Informe de mitad de periodo', 1, 'OBSERVED', 'RAD-0981', '2026-10-16', false);
  await bill(inm, 'Entrega funcional', 1, 'FILED', 'INM-2290', '2026-10-02', true);
  await bill(liv, 'Informe de audiencias', 1, 'ISSUED', null, null, false);

  await db.insert(s.documents).values([
    { projectId: pgn.id, kind: 'CONTRACT', name: 'Contrato PGN-2026-118 firmado', required: true },
    { projectId: pgn.id, kind: 'BILL_SUPPORT', name: 'Certificado del supervisor · Entrega 3', required: true, dueDate: '2026-12-12' },
    { projectId: pgn.id, kind: 'MINUTES', name: 'Acta de inicio', required: false },
    { projectId: rad.id, kind: 'REPORT', name: 'Informe de mitad de periodo', required: true, dueDate: '2026-12-20' },
    { projectId: inm.id, kind: 'CONTRACT', name: 'Contrato INM-2026-03 firmado', required: true },
    { projectId: liv.id, kind: 'BILL_SUPPORT', name: 'Planilla PILA de diciembre', required: true, dueDate: '2026-12-18' },
  ]);

  await db.insert(s.auditLog).values({ userId: dir.id, action: 'seed', entity: 'system', summary: 'Datos de ejemplo cargados' });
  console.log('Seed done: 5 projects, 3 users. Sign-in email and password are in apps/api/.env (SEED_ADMIN_*).');
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
