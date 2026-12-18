/**
 * Demo service (M6): support tickets in every status and licences that are active, expiring and expired,
 * for the active projects already loaded. Fictional data. Skips if any ticket exists.
 * Run: npx tsx --env-file=.env src/db/seed-service.ts
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq } from 'drizzle-orm';
import * as s from './schema.js';

const db = drizzle(process.env.DATABASE_URL!);
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

type TT = (typeof s.ticketType.enumValues)[number];
type TS = (typeof s.ticketStatus.enumValues)[number];
type Prio = (typeof s.taskPriority.enumValues)[number];
/** [subject, type, priority, status, opened offset, response h, resolution h, solution] */
const TICKETS: [string, TT, Prio, TS, number, number, number, string | null][] = [
  ['El tablero no carga los indicadores del mes', 'CORRECTIVE', 'HIGH', 'IN_PROGRESS', -6, 4, 24, null],
  ['Ajuste del reporte de cartera por edades', 'EVOLUTIVE', 'MEDIUM', 'WAITING_CLIENT', -12, 8, 72, null],
  ['Respaldo mensual de la base de datos', 'PREVENTIVE', 'LOW', 'RESOLVED', -20, 24, 48, 'Respaldo verificado y restaurado en el ambiente de pruebas.'],
  ['Consulta sobre permisos de usuarios', 'QUERY', 'LOW', 'CLOSED', -30, 8, 24, 'Se explicó el perfil de Auditor y se ajustó el acceso.'],
  ['Error al exportar a Excel con caracteres especiales', 'CORRECTIVE', 'CRITICAL', 'NEW', -2, 2, 8, null],
  ['Lentitud en la carga del módulo de órdenes', 'CORRECTIVE', 'MEDIUM', 'REOPENED', -9, 4, 48, null],
];

type LP = (typeof s.licencePeriod.enumValues)[number];
type LR = (typeof s.licenceRenewal.enumValues)[number];
/** [product, provider, period, renewal, start offset, end offset, price COP, price USD] */
const LICENCES: [string, string, LP, LR, number, number, number, number][] = [
  ['Licencia BI Analítica (10 usuarios)', 'Licencias Pacífico Ltda.', 'ANNUAL', 'PLANNED', -330, 35, 14_400_000, 3600],
  ['Certificado SSL comodín', 'Nube Andina S.A.S.', 'ANNUAL', 'MANUAL', -370, -5, 950_000, 240],
  ['Soporte de base de datos administrada', 'Nube Andina S.A.S.', 'MONTHLY', 'PLANNED', -20, 10, 1_800_000, 450],
  ['Suite de diseño (3 puestos)', 'Estudio Cóndor Diseño', 'ANNUAL', 'NON_RENEWABLE', -90, 275, 3_300_000, 820],
];

async function main() {
  const [any] = await db.select({ id: s.tickets.id }).from(s.tickets).limit(1);
  if (any) { console.log('Tickets already exist; skipping.'); return; }
  const ps = await db.select().from(s.projects).where(eq(s.projects.status, 'ACTIVE'));
  if (!ps.length) { console.log('No active projects; run the demo seed first.'); return; }
  const people = await db.select().from(s.users).where(eq(s.users.status, 'ACTIVE'));
  const counters = new Map<string, number>();
  let nT = 0, nL = 0;
  for (const [pi, p] of ps.entries()) {
    const owner = people.find((u) => u.id === p.leadId) ?? people[pi % people.length];
    // Two or three tickets per project, rotating through the list.
    for (let k = 0; k < 3 - (pi % 2); k++) {
      const [subject, type, priority, status, off, resp, resol, solution] = TICKETS[(pi * 2 + k) % TICKETS.length];
      const openedAt = addDays(TODAY, off);
      const n = (counters.get(p.companyId) ?? 0) + 1;
      counters.set(p.companyId, n);
      await db.insert(s.tickets).values({
        projectId: p.id, number: `SOP-${String(n).padStart(3, '0')}`, subject, type, priority, status, ownerId: owner?.id ?? null, openedAt,
        targetDate: addDays(openedAt, Math.ceil(resol / 24)), slaResponseHours: resp, slaResolutionHours: resol,
        detail: 'Reportado por el cliente a través de la mesa de ayuda.', solution, resolvedAt: status === 'RESOLVED' || status === 'CLOSED' ? addDays(openedAt, 1) : null,
        createdBy: owner?.id ?? null,
      });
      nT++;
    }
    // One or two licences per project.
    for (let k = 0; k < 1 + (pi % 2); k++) {
      const [product, provider, period, renewal, from, to, cop, usd] = LICENCES[(pi + k) % LICENCES.length];
      await db.insert(s.licences).values({
        projectId: p.id, product, provider, period, renewal, startDate: addDays(TODAY, from), endDate: addDays(TODAY, to),
        currency: p.currency, price: String(p.currency === 'USD' ? usd : cop), status: 'ACTIVE', ownerId: owner?.id ?? null,
      });
      nL++;
    }
  }
  console.log(`Loaded ${nT} tickets and ${nL} licences.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
