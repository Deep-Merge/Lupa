/**
 * Demo operations (M3): team with roles, activities with dependencies, deliverables, changes,
 * risks and logged hours for the active projects already loaded. Fictional data.
 * Skips if any task exists. Run: npx tsx --env-file=.env src/db/seed-ops.ts
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { operationalProgress, type ProjectRole } from '@lupa/core';
import * as s from './schema.js';

const db = drizzle(process.env.DATABASE_URL!);
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

type TStatus = (typeof s.taskStatus.enumValues)[number];
type Prio = (typeof s.taskPriority.enumValues)[number];

/** [title, status, progress, priority, start offset, length days, weight, estimated hours, depends on index] */
const TASKS: [string, TStatus, number, Prio, number, number, number, number, number | null][] = [
  ['Levantamiento de requerimientos', 'DONE', 100, 'HIGH', -60, 14, 2, 40, null],
  ['Diseño de la solución', 'DONE', 100, 'HIGH', -45, 12, 2, 56, 0],
  ['Construcción módulo principal', 'IN_PROGRESS', 60, 'CRITICAL', -30, 35, 3, 160, 1],
  ['Integración con sistemas del cliente', 'IN_PROGRESS', 30, 'HIGH', -10, 25, 2, 80, 1],
  ['Pruebas de aceptación', 'PENDING', 0, 'MEDIUM', 12, 14, 1, 48, 2],
  ['Capacitación a usuarios', 'BLOCKED', 0, 'MEDIUM', -5, 10, 1, 24, null],
  ['Informe de cierre', 'PENDING', 0, 'LOW', 30, 7, 1, 16, 4],
];
const ROLES: ProjectRole[] = ['MANAGER', 'BACKEND', 'DATA_ANALYST', 'QA'];

async function main() {
  const [any] = await db.select({ id: s.tasks.id }).from(s.tasks).limit(1);
  if (any) { console.log('Tasks already exist; skipping.'); return; }
  const ps = await db.select().from(s.projects).where(eq(s.projects.status, 'ACTIVE'));
  if (!ps.length) { console.log('No active projects; run the demo seed first.'); return; }
  let nT = 0, nH = 0;
  for (const [pi, p] of ps.entries()) {
    const staff = await db.select({ id: s.users.id }).from(s.users)
      .where(and(eq(s.users.status, 'ACTIVE'), inArray(s.users.role, ['PROJECT_LEAD', 'COLLABORATOR', 'DIRECTOR']), or(isNull(s.users.companyId), eq(s.users.companyId, p.companyId))));
    const team = staff.slice(0, 4);
    for (const [i, u] of team.entries()) {
      await db.insert(s.projectMembers).values({ projectId: p.id, userId: u.id, role: ROLES[i % ROLES.length], dedication: [100, 80, 50, 40][i] ?? 50, addedAt: addDays(TODAY, -60) })
        .onConflictDoUpdate({ target: [s.projectMembers.projectId, s.projectMembers.userId], set: { role: ROLES[i % ROLES.length], active: true } });
    }
    const owner = (i: number) => team.length ? team[i % team.length].id : null;
    // Later projects run behind: shift the plan so their progress differs.
    const lag = pi % 3;
    const ids: string[] = [];
    for (const [i, [title, status0, prog0, priority, start, len, weight, est, dep]] of TASKS.entries()) {
      const status: TStatus = lag === 2 && status0 === 'DONE' && i === 1 ? 'IN_PROGRESS' : status0;
      const progress = status === 'IN_PROGRESS' && status0 === 'DONE' ? 70 : Math.max(0, prog0 - lag * 10);
      const [t] = await db.insert(s.tasks).values({
        projectId: p.id, title, status, progress: status === 'DONE' ? 100 : status === 'PENDING' ? 0 : progress, priority, ownerId: owner(i),
        startDate: addDays(TODAY, start), dueDate: addDays(TODAY, start + len), weight: String(weight), estimatedHours: String(est),
        dependsOnId: dep === null ? null : ids[dep], notes: status === 'BLOCKED' ? 'A la espera de la sala y la lista de asistentes del cliente.' : null,
      }).returning({ id: s.tasks.id });
      ids.push(t.id); nT++;
    }
    const ts = await db.select({ status: s.tasks.status, progress: s.tasks.progress, weight: s.tasks.weight }).from(s.tasks).where(eq(s.tasks.projectId, p.id));
    const v = operationalProgress(ts).value;
    if (v !== null) await db.update(s.projects).set({ progress: Math.round(v) }).where(eq(s.projects.id, p.id));

    const inst = await db.select({ id: s.instalments.id }).from(s.instalments).where(eq(s.instalments.projectId, p.id)).limit(3);
    const amount = Number(p.amount ?? 0);
    const dels: [string, (typeof s.deliverableStatus.enumValues)[number], number][] = [
      ['Documento de diseño aprobado', 'ACCEPTED', -35], ['Primera entrega funcional', 'IN_REVIEW', 5], ['Entrega final y manuales', 'PENDING', 40],
    ];
    for (const [i, [name, status, due]] of dels.entries()) {
      await db.insert(s.deliverables).values({
        projectId: p.id, name, status, ownerId: owner(i), dueDate: addDays(TODAY, due), instalmentId: inst[i]?.id ?? null,
        referenceValue: amount ? String(Math.round(amount * [0.3, 0.4, 0.3][i])) : null,
        criteria: 'Revisión y visto bueno del supervisor del contrato.',
        evidence: status === 'ACCEPTED' ? 'Acta de recibo a satisfacción No. 1' : null, acceptedAt: status === 'ACCEPTED' ? addDays(TODAY, -30) : null,
      });
    }
    if (pi % 2 === 0) {
      await db.insert(s.changes).values([
        { projectId: p.id, name: 'Reporte adicional de seguimiento', type: 'NEW_DEVELOPMENT', status: 'ANALYSIS', ownerId: owner(1), hours: '32', quotedValue: amount ? String(Math.round(amount * 0.05)) : '0', scope: 'El cliente solicita un tablero adicional con cortes por región.' },
        { projectId: p.id, name: 'Ajuste de formato de exportación', type: 'WARRANTY', status: 'IMPLEMENTED', ownerId: owner(2), hours: '6', quotedValue: '0', billing: 'NO_COST' },
      ]);
    }
    await db.insert(s.risks).values([
      { projectId: p.id, name: 'Demora en entrega de información por parte del cliente', probability: 'MEDIUM', impact: 'HIGH', ownerId: owner(0), reviewDate: addDays(TODAY, 7), status: 'MITIGATING', plan: 'Comité semanal con el supervisor y solicitud formal de insumos.' },
      { projectId: p.id, name: 'Rotación del personal clave', probability: 'LOW', impact: 'MEDIUM', ownerId: owner(0), reviewDate: addDays(TODAY, 30), status: 'OPEN', plan: 'Documentación continua y un par de respaldo por rol.' },
    ]);
    for (const [i, m] of team.entries()) {
      for (let d = 1; d <= 6; d++) {
        const date = addDays(TODAY, -d * 2);
        await db.insert(s.hours).values({
          projectId: p.id, userId: m.id, taskId: ids[2 + (i % 2)], date, hours: String([8, 6, 4, 3][i] ?? 4), rate: String([180_000, 120_000, 95_000, 80_000][i] ?? 90_000),
          status: d > 2 ? 'APPROVED' : 'PENDING', decidedBy: d > 2 ? team[0].id : null,
        });
        nH++;
      }
    }
  }
  console.log(`Seeded ${nT} tasks and ${nH} hour entries across ${ps.length} active projects.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
