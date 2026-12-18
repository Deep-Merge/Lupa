/**
 * Bulk demo data, ADDED on top of the base seed (nothing is wiped), to exercise the whole
 * pipeline: clients → contracts → projects → instalments → cuentas de cobro → payments → costs.
 * Every client and figure here is fictional. Re-running skips clients that already exist.
 * Run: npx tsx --env-file=.env src/db/seed-demo.ts [--reset]
 *   --reset first deletes every client that is not in the base seed, with its contracts, projects and records.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq, sql } from 'drizzle-orm';
import * as s from './schema.js';

const db = drizzle(process.env.DATABASE_URL!);
const TODAY = '2026-12-16';

// Deterministic randomness, so every run produces the same demo.
let seed = 20261216;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
const chance = (p: number) => rnd() < p;

const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

type Life = 'ACTIVE' | 'CLOSED' | 'DRAFT' | 'SUSPENDED';
// Few, but each one shows a different part of the pipeline.
const CLIENTS: { name: string; abbr: string; sector: string; city: string; life: Life; usd?: boolean; contact: [string, string] }[] = [
  { name: 'Andina Energía S.A.S.', abbr: 'AEN', sector: 'Energía', city: 'Bogotá', life: 'ACTIVE', contact: ['Catalina Restrepo', 'Gerencia de innovación'] },
  { name: 'Universidad Tecnológica del Caribe', abbr: 'UTC', sector: 'Educación', city: 'Cartagena', life: 'CLOSED', contact: ['Mónica Pájaro', 'Vicerrectoría académica'] },
  { name: 'Constructora Altos del Retiro', abbr: 'CAR', sector: 'Construcción', city: 'Medellín', life: 'DRAFT', contact: ['Santiago Echeverri', 'Gerencia de proyectos'] },
  { name: 'Pacific Data Partners LLC', abbr: 'PDP', sector: 'Tecnología', city: 'Miami', life: 'ACTIVE', usd: true, contact: ['Michael Torres', 'Head of Analytics'] },
];
/** Clients of the base seed (seed.ts); --reset removes every other client and all its records. */
const BASE = ['Procuraduría General de la Nación', 'Observatorio Radar Político', 'Asesorías Migratorias Andinas', 'Live Insight Research', 'Grupo Consultor del Valle de México'];

const SERVICES: { name: string; type: (typeof s.contractType.enumValues)[number] }[] = [
  { name: 'Tablero de indicadores de gestión', type: 'SERVICES' },
  { name: 'Estudio de percepción ciudadana', type: 'CONSULTING' },
  { name: 'Modelo predictivo de demanda', type: 'SERVICES' },
  { name: 'Licencia de plataforma analítica', type: 'LICENSE' },
  { name: 'Soporte y mantenimiento anual', type: 'SUPPORT' },
  { name: 'Diagnóstico de transformación digital', type: 'CONSULTING' },
  { name: 'Encuesta nacional de satisfacción', type: 'CONSULTING' },
  { name: 'Sistema de seguimiento de casos', type: 'SERVICES' },
  { name: 'Análisis de redes y opinión pública', type: 'CONSULTING' },
  { name: 'Migración de datos a la nube', type: 'SERVICES' },
  { name: 'Evaluación de impacto de programa', type: 'CONSULTING' },
  { name: 'Capacitación en analítica de datos', type: 'OTHER' },
];

const STAGES = [
  ['Anticipo'], ['Entrega 1', 'Primer informe', 'Diagnóstico'], ['Entrega 2', 'Informe intermedio', 'Prototipo'],
  ['Entrega 3', 'Piloto', 'Validación'], ['Cierre', 'Informe final', 'Puesta en marcha'],
] as const;

const SUPPLIERS: [(typeof s.expenseCategory.enumValues)[number], string, string][] = [
  ['INFRASTRUCTURE', 'Servidores y almacenamiento en la nube', 'Nube Andina S.A.S.'],
  ['TOOLS', 'Licencias de software estadístico', 'DataTools Colombia'],
  ['THIRD_PARTY', 'Trabajo de campo y encuestadores', 'Campo Total S.A.S.'],
  ['THIRD_PARTY', 'Diseño gráfico de informes', 'Estudio Gráfico Ocre'],
  ['OTHER', 'Viáticos y desplazamientos', 'Varios'],
  ['TOOLS', 'Suscripción de visualización de datos', 'VizCloud'],
  ['THIRD_PARTY', 'Traducción y corrección de estilo', 'Lenguas Claras'],
];

const TEAM = [
  ['Natalia Herrera', 'Ingeniería de datos'], ['Sebastián Muñoz', 'Estadística'], ['Manuela Castaño', 'Diseño UX'],
  ['Juan Pablo Ríos', 'Desarrollo backend'], ['Carolina Vélez', 'Gestión de proyectos'],
] as const;

const round = (n: number, step: number) => Math.max(step, Math.round(n / step) * step);

async function main() {
  const users = await db.select().from(s.users);
  const dir = users.find((u) => u.role === 'DIRECTOR')!;
  const fin = users.find((u) => u.role === 'FINANCE') ?? dir;
  const col = users.find((u) => u.role === 'COLLABORATOR');
  if (dir.name.startsWith('Andrew')) await db.update(s.users).set({ name: dir.name.replace('Andrew', 'Androw') }).where(eq(s.users.id, dir.id));
  const leads = [dir, dir, fin, ...(col ? [col] : [])];

  if (process.argv.includes('--reset')) {
    const extra = (await db.select({ id: s.clients.id, name: s.clients.name }).from(s.clients)).filter((c) => !BASE.includes(c.name));
    const ids = extra.map((c) => c.id);
    if (ids.length) {
      const list = sql.join(ids.map((i) => sql`${i}`), sql`, `);
      const pids = (await db.select({ id: s.projects.id }).from(s.projects).where(sql`${s.projects.clientId} in (${list})`)).map((p) => p.id);
      const kids = (await db.select({ id: s.contracts.id }).from(s.contracts).where(sql`${s.contracts.clientId} in (${list})`)).map((k) => k.id);
      if (pids.length) {
        const pl = sql.join(pids.map((i) => sql`${i}`), sql`, `);
        await db.execute(sql`delete from payments where project_id in (${pl})`);
        await db.execute(sql`delete from bills where project_id in (${pl})`);
        await db.execute(sql`delete from projects where id in (${pl})`);
      }
      // Quotes and contracts point at each other: unlink, then delete in order.
      await db.execute(sql`update quotes set contract_id = null where client_id in (${list})`);
      await db.execute(sql`update contracts set quote_id = null where client_id in (${list})`);
      await db.execute(sql`delete from contracts where client_id in (${list})`);
      await db.execute(sql`delete from quotes where client_id in (${list})`);
      await db.execute(sql`delete from opportunities where client_id in (${list})`);
      await db.execute(sql`delete from clients where id in (${list})`);
      const gone = [...ids, ...pids, ...kids];
      await db.execute(sql`delete from audit_log where entity_id in (${sql.join(gone.map((i) => sql`${i}`), sql`, `)}) or (entity = 'bill' and entity_id not in (select id::text from bills))`);
      await db.execute(sql`delete from team_members t where not exists (select 1 from expenses e where e.team_member_id = t.id) and not exists (select 1 from payments p where p.team_member_id = t.id)`);
      console.log(`Reset: removed ${ids.length} clients, ${kids.length} contracts, ${pids.length} projects.`);
    }
  }
  const existing = new Set((await db.select({ name: s.clients.name }).from(s.clients)).map((c) => c.name.toLowerCase()));
  let team = await db.select().from(s.teamMembers);
  const newTeam = TEAM.filter(([n]) => !team.some((m) => m.name === n));
  if (newTeam.length) await db.insert(s.teamMembers).values(newTeam.map(([name, specialty]) => ({ name, specialty, email: `${name.split(' ')[0].toLowerCase()}@lupa.test` })));
  team = await db.select().from(s.teamMembers);

  const audit: (typeof s.auditLog.$inferInsert)[] = [];
  const stamp = (d: string) => new Date(`${d}T${String(int(13, 22)).padStart(2, '0')}:${String(int(0, 59)).padStart(2, '0')}:00Z`);
  let nClients = 0, nContracts = 0, nProjects = 0, nIns = 0, nPay = 0, nBills = 0, nExp = 0;

  // Demo clients are spread over the group's companies, so "all companies" has something to consolidate.
  // The base seed's company (oldest) holds Androw's five projects, so the rotation starts with the others.
  const all = await db.select({ id: s.companies.id }).from(s.companies).orderBy(s.companies.createdAt, s.companies.name);
  if (!all.length) throw new Error('Run the base seed first: it creates the companies.');
  const cos = all.length > 1 ? [...all.slice(1), all[0]] : all;
  let ci = 0;
  for (const c of CLIENTS) {
    if (existing.has(c.name.toLowerCase())) continue;
    nClients++;
    const companyId = cos[ci++ % cos.length].id;
    const [client] = await db.insert(s.clients).values({ companyId, type: c.usd ? 'INTERNATIONAL' : /universidad|ministerio|secretar|alcald|gobern/i.test(c.name) ? 'PUBLIC' : 'PRIVATE', country: c.usd ? 'Estados Unidos' : 'Colombia', name: c.name, sector: c.sector, city: c.city, taxId: c.usd ? null : `9${int(10, 99)}.${int(100, 999)}.${int(100, 999)}-${int(0, 9)}` }).returning();
    await db.insert(s.contacts).values({ clientId: client.id, name: c.contact[0], position: c.contact[1], email: `${c.contact[0].split(' ').at(-1)!.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')}@${c.abbr.toLowerCase()}.test`, phone: c.usd ? `+1 305 555 0${int(100, 199)}` : `+57 3${int(10, 22)} ${int(100, 999)} ${int(1000, 9999)}`, isPrimary: true });
    audit.push({ userId: dir.id, companyId, action: 'create', entity: 'client', entityId: client.id, summary: client.name, at: stamp(addDays(TODAY, -int(40, 400))) });

    const currency = c.usd ? 'USD' : 'COP';
    const nK = 1;
    for (let k = 1; k <= nK; k++) {
      const svc = pick(SERVICES);
      // Contract lifecycle: most active, some closed, a few drafts or suspended.
      const life = c.life;
      const start = life === 'CLOSED' ? addDays(TODAY, -int(330, 520)) : life === 'DRAFT' ? addDays(TODAY, int(20, 75)) : addDays(TODAY, -int(200, 280));
      const months = life === 'ACTIVE' ? int(9, 12) : int(5, 8);
      const end = addDays(start, months * 30);
      const amount = c.usd ? round(int(8, 60) * 1000, 500) : round(int(15, 180) * 1_000_000, 500_000);
      const code = `${c.abbr}-${start.slice(0, 4)}-${String(k).padStart(2, '0')}`;
      const [contract] = await db.insert(s.contracts).values({
        companyId, clientId: client.id, code, name: svc.name, type: svc.type, currency, amount: String(amount), baseAmount: String(amount), startDate: start, endDate: end, status: life === 'CLOSED' ? 'LIQUIDATED' : life,
        supervisor: chance(0.6) ? c.contact[0] : null,
      }).returning();
      nContracts++;
      audit.push({ userId: fin.id, companyId, action: 'create', entity: 'contract', entityId: contract.id, summary: `${code} · ${svc.name}`, at: stamp(addDays(start, -int(3, 20))) });

      // One project per contract; some contracts are split into two phases.
      const split = false;
      const shares = split ? [0.6, 0.4] : [chance(0.25) ? 0.85 : 1];
      for (let ph = 0; ph < shares.length; ph++) {
        const pAmount = c.usd ? round(amount * shares[ph], 500) : round(amount * shares[ph], 500_000);
        const pStart = ph === 0 ? start : addDays(start, Math.round(months * 30 * 0.55));
        const pEnd = ph === 0 && split ? addDays(start, Math.round(months * 30 * 0.55)) : end;
        const status: (typeof s.projectStatus.enumValues)[number] =
          life === 'CLOSED' ? 'CLOSED' : life === 'DRAFT' || pStart > TODAY ? 'PLANNING' : life === 'SUSPENDED' ? 'PAUSED' : chance(0.08) ? 'PAUSED' : 'ACTIVE';
        const elapsed = Math.min(1, Math.max(0, days(pStart, TODAY) / Math.max(1, days(pStart, pEnd))));
        const progress = status === 'CLOSED' ? 100 : status === 'PLANNING' ? 0 : Math.min(98, Math.max(5, Math.round(elapsed * 100 + int(-18, 10))));
        const pCode = `${c.abbr}${nK > 1 || split ? `-${k}${split ? String.fromCharCode(65 + ph) : ''}` : ''}`;
        const [project] = await db.insert(s.projects).values({
          companyId, clientId: client.id, contractId: contract.id, code: pCode, name: split ? `${svc.name} · Fase ${ph + 1}` : svc.name,
          description: `${svc.name} para ${c.name}.`, currency, amount: String(pAmount), costBudget: String(c.usd ? round(pAmount * 0.42, 500) : round(pAmount * 0.42, 500_000)),
          leadId: pick(leads).id, startDate: pStart, endDate: pEnd, progress, risk: 'LOW', status,
        }).returning();
        nProjects++;
        if (col && chance(0.35)) await db.insert(s.projectMembers).values({ projectId: project.id, userId: col.id }).onConflictDoNothing();

        // Payment plan
        const n = int(3, 5);
        const weights = n === 3 ? [0.3, 0.4, 0.3] : n === 4 ? [0.2, 0.3, 0.3, 0.2] : [0.2, 0.2, 0.2, 0.2, 0.2];
        const span = Math.max(60, days(pStart, pEnd));
        let left = pAmount, overdueDays = 0, bn = 0;
        for (let i = 0; i < n; i++) {
          const amt = i === n - 1 ? left : (c.usd ? round(pAmount * weights[i], 500) : round(pAmount * weights[i], 500_000));
          left -= amt;
          const issue = addDays(pStart, i === 0 ? 5 : Math.round((span * i) / (n - 1)) - (i === n - 1 ? 10 : 0));
          const due = addDays(issue, 30);
          const name = i === 0 ? 'Anticipo' : i === n - 1 ? pick(STAGES[4]) : pick(STAGES[Math.min(3, i)]);
          const isIssued = issue <= TODAY && status !== 'PLANNING';
          const cancelled = !isIssued && status === 'CLOSED';
          const [ins] = await db.insert(s.instalments).values({ projectId: project.id, name, amount: String(amt), issueDate: issue, dueDate: due, status: cancelled ? 'CANCELLED' : isIssued ? 'ISSUED' : 'PLANNED' }).returning();
          nIns++;
          if (!isIssued) continue;

          // How it got paid: closed projects in full; otherwise mostly paid, some partial, some overdue.
          const late = days(due, TODAY);
          const roll = rnd();
          const outcome = status === 'CLOSED' ? 'paid' : late < -10 ? (roll < 0.25 ? 'paid' : 'open') : roll < 0.58 ? 'paid' : roll < 0.78 ? 'partial' : 'open';
          const wh = currency === 'COP' ? 0.04 : 0;
          const payOn = (frac: number, d: string, st: (typeof s.paymentStatus.enumValues)[number]) => {
            const gross = c.usd ? round(amt * frac, 50) : round(amt * frac, 10_000);
            const w = Math.round(gross * wh);
            // Retefuente 2.5 %, ReteICA 0.966 %, ReteIVA the rest of the 4 % withheld.
            const rf = Math.round(gross * 0.025), ri = Math.round(gross * 0.00966);
            nPay++;
            return { projectId: project.id, direction: 'IN' as const, instalmentId: ins.id, amount: String(gross - w), withholding: String(w), retefuente: String(w ? rf : 0), reteica: String(w ? ri : 0), reteiva: String(w ? w - rf - ri : 0), date: d, reference: `${c.usd ? 'WIRE' : 'TRX'}-${pCode}-${d.replace(/-/g, '').slice(2)}-${int(10, 99)}`, status: st, method: c.usd ? 'Transferencia internacional' : pick(['Transferencia', 'Transferencia', 'PSE', 'Consignación']), createdBy: fin.id };
          };
          const payDate = (lo: number, hi: number) => { const d = addDays(issue, int(lo, hi)); return d > TODAY ? TODAY : d; };
          if (outcome === 'paid') {
            const d = payDate(12, 45);
            await db.insert(s.payments).values(payOn(1, d, days(d, TODAY) > 20 ? 'RECONCILED' : 'CONFIRMED'));
          } else if (outcome === 'partial') {
            const d = payDate(15, 50);
            await db.insert(s.payments).values(payOn(pick([0.3, 0.4, 0.5, 0.6]), d, 'CONFIRMED'));
          } else if (late > 0) overdueDays = Math.max(overdueDays, late);

          // Cuenta de cobro for COP public/private work (USD clients are invoiced abroad).
          if (!c.usd) {
            bn++;
            const filed = addDays(issue, int(1, 4));
            const bStatus: (typeof s.billStatus.enumValues)[number] = outcome === 'paid' ? 'ACCEPTED' : outcome === 'partial' ? 'ACCEPTED' : chance(0.3) ? 'OBSERVED' : chance(0.5) ? 'FILED' : 'ISSUED';
            const [b] = await db.insert(s.bills).values({
              projectId: project.id, instalmentId: ins.id, number: `CC-${pCode}-${String(bn).padStart(3, '0')}`, amount: String(amt), taxBase: String(Math.round((amt / 1.19) * 100) / 100), vat: (amt - Math.round((amt / 1.19) * 100) / 100).toFixed(2),
              issueDate: issue, dueDate: ins.dueDate, issuedAt: new Date(`${issue}T15:00:00Z`), concept: name, status: bStatus,
              filingNumber: bStatus === 'ISSUED' ? null : `${c.abbr}-${int(1000, 9999)}`, filedAt: bStatus === 'ISSUED' ? null : filed,
              observation: bStatus === 'OBSERVED' ? pick(['Falta certificado del supervisor', 'Planilla PILA no corresponde al periodo', 'Corregir el valor en letras']) : null,
            }).returning();
            nBills++;
            const complete = bStatus === 'ACCEPTED' || chance(0.4);
            await db.insert(s.billSupports).values((['REPORT', 'SUPERVISOR_CERT', 'PILA', 'RUT'] as const).map((kind, x) => ({ billId: b.id, kind, done: complete || x >= 2 || chance(0.4) })));
            audit.push({ userId: fin.id, action: 'create', entity: 'bill', entityId: b.id, summary: b.number, at: stamp(issue) });
            // Overdue, still open: the client promised a payment, sometimes already late.
            if (outcome !== 'paid' && due < TODAY && chance(0.6)) {
              const contact = addDays(due, int(2, 8));
              await db.insert(s.commitments).values({
                billId: b.id, projectId: project.id, contactDate: contact > TODAY ? TODAY : contact, promisedDate: addDays(contact > TODAY ? TODAY : contact, int(5, 25)),
                amount: String(round(amt * pick([0.3, 0.5, 1]) * (outcome === 'partial' ? 0.4 : 1), 10_000)), ownerId: fin.id, createdBy: fin.id,
                notes: pick(['Tesorería confirma pago en el próximo ciclo', 'Pendiente firma del ordenador del gasto', 'Promete transferencia parcial']),
              });
            }
          }
        }
        const risk = overdueDays > 45 ? 'HIGH' : overdueDays > 0 || status === 'PAUSED' ? 'MEDIUM' : 'LOW';
        if (risk !== 'LOW') await db.update(s.projects).set({ risk }).where(eq(s.projects.id, project.id));

        // Costs: team fees month by month and a few suppliers, only for work that has started.
        if (status !== 'PLANNING') {
          const until = status === 'CLOSED' ? pEnd : TODAY;
          const member = pick(team);
          const fee = c.usd ? round(pAmount * 0.06, 100) : round(pAmount * 0.06, 100_000);
          for (let d = addDays(pStart, 30); d <= until; d = addDays(d, 30)) {
            const [e] = await db.insert(s.expenses).values({ projectId: project.id, category: 'STAFF', description: `Honorarios ${member.name}`, payee: member.name, teamMemberId: member.id, amount: String(fee), date: d, status: 'PAID' }).returning();
            await db.insert(s.payments).values({ projectId: project.id, direction: 'OUT', expenseId: e.id, teamMemberId: member.id, amount: String(fee), withholding: '0', date: d, reference: `NOM-${pCode}-${d.replace(/-/g, '').slice(2)}`, status: 'CONFIRMED', method: 'Transferencia', createdBy: fin.id });
            nExp++;
          }
          for (let x = int(1, 3); x > 0; x--) {
            const [cat, desc, payee] = pick(SUPPLIERS);
            const d = addDays(pStart, int(10, Math.max(11, days(pStart, until))));
            if (d > TODAY) continue;
            const amt = c.usd ? round(pAmount * rnd() * 0.06 + 300, 50) : round(pAmount * rnd() * 0.06 + 400_000, 50_000);
            const pending = chance(0.15);
            const [e] = await db.insert(s.expenses).values({ projectId: project.id, category: cat, description: desc, payee, amount: String(amt), date: d, status: pending ? 'PENDING' : 'PAID' }).returning();
            if (!pending) await db.insert(s.payments).values({ projectId: project.id, direction: 'OUT', expenseId: e.id, amount: String(amt), withholding: '0', date: d, reference: `EGR-${pCode}-${d.replace(/-/g, '').slice(2)}-${x}`, status: 'CONFIRMED', method: 'Transferencia', createdBy: fin.id });
            nExp++;
          }
        }

        // Documents: the signed contract, plus pending items for live work.
        await db.insert(s.documents).values([
          { projectId: project.id, kind: 'CONTRACT', name: `Contrato ${code} firmado`, required: true },
          ...(status === 'ACTIVE' && chance(0.5) ? [{ projectId: project.id, kind: 'BILL_SUPPORT' as const, name: 'Certificado del supervisor · próxima cuenta', required: true, dueDate: addDays(TODAY, int(-6, 14)) }] : []),
          ...(chance(0.4) ? [{ projectId: project.id, kind: 'MINUTES' as const, name: 'Acta de inicio', required: false }] : []),
          ...(status !== 'PLANNING' && chance(0.35) ? [{ projectId: project.id, kind: 'REPORT' as const, name: 'Informe mensual de avance', required: true, dueDate: addDays(TODAY, int(-3, 20)) }] : []),
        ]);
        audit.push({ userId: dir.id, action: 'create', entity: 'project', entityId: project.id, summary: `${pCode} · ${project.name}`, at: stamp(addDays(pStart, -int(1, 10))) });
      }
    }
  }

  if (audit.length) await db.insert(s.auditLog).values(audit);
  const [{ n: total }] = await db.select({ n: sql<number>`count(*)::int` }).from(s.projects);
  console.log(`Demo data added: ${nClients} clients, ${nContracts} contracts, ${nProjects} projects, ${nIns} instalments, ${nBills} cuentas de cobro, ${nPay} payments in, ${nExp} costs. Projects now: ${total}.`);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
