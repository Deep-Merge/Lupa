import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  budgetExecution, canView, canWrite, checkChange, checkDeliverable, checkDependency, checkHours, checkHoursEdit, checkTask, contractualProgress, financialProgress,
  metrics, normaliseTask, operationalProgress, seesMoney, type CompanyScope, type Indicator,
} from '@lupa/core';
import { amendments, auditLog, changes, deliverables, hours, instalments, projectMembers, projects, risks, tasks, users } from '../db/schema.js';
import { Area, AuditService, InScope, type AuthUser, type Db, fail, notFound, todayBogota } from '../common/common.js';
import { DayStr, LedgerService, Money, patchOf } from '../common/ledger.js';

/* ───────── The four indicators, shared by the project list, detail and dashboard ───────── */

export interface Indicators { operational: Indicator; contractual: Indicator; financial: Indicator | null; budget: Indicator | null }

/**
 * Indicators per project at a cut-off. Financial and budget figures are money: roles that don't see money get null.
 * `l` is a ledger already loaded for these projects.
 */
export async function loadIndicators(db: Db, l: Awaited<ReturnType<LedgerService['load']>>, cutoff: string, money: boolean): Promise<Map<string, Indicators>> {
  const ids = l.projectRows.map((p) => p.id);
  const out = new Map<string, Indicators>();
  if (!ids.length) return out;
  const [ts, ds] = await Promise.all([
    db.select({ projectId: tasks.projectId, status: tasks.status, progress: tasks.progress, weight: tasks.weight }).from(tasks).where(inArray(tasks.projectId, ids)),
    db.select({ projectId: deliverables.projectId, status: deliverables.status, evidence: deliverables.evidence, acceptedAt: deliverables.acceptedAt }).from(deliverables).where(inArray(deliverables.projectId, ids)),
  ]);
  for (const p of l.projectRows) {
    const m = money ? metrics({ projects: [p], instalments: l.instalments, payments: l.payments, expenses: l.expenses }, cutoff) : null;
    out.set(p.id, {
      operational: operationalProgress(ts.filter((t) => t.projectId === p.id)),
      contractual: contractualProgress(ds.filter((d) => d.projectId === p.id), cutoff),
      financial: m ? financialProgress(m.received, p.amount) : null,
      budget: m ? budgetExecution(m.paidOut, p.costBudget) : null,
    });
  }
  return out;
}

/** The project's progress figure follows its tasks (it stays as set while there are none). */
async function syncProgress(db: Pick<Db, 'select' | 'update'>, projectId: string) {
  const ts = await db.select({ status: tasks.status, progress: tasks.progress, weight: tasks.weight }).from(tasks).where(eq(tasks.projectId, projectId));
  const v = operationalProgress(ts).value;
  if (v !== null) await db.update(projects).set({ progress: Math.round(v) }).where(eq(projects.id, projectId));
}

const activeTeam = (db: Db, projectId: string) =>
  db.select({ userId: projectMembers.userId }).from(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.active, true))).then((r) => r.map((x) => x.userId));

/* ───────── Tasks (Actividades) ───────── */

const TaskIn = z.object({
  projectId: z.uuid(),
  title: z.string().trim().min(2).max(300),
  ownerId: z.uuid().nullish(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
  status: z.enum(['PENDING', 'IN_PROGRESS', 'BLOCKED', 'REVIEW', 'DONE', 'CANCELLED']).default('PENDING'),
  startDate: DayStr.nullish(),
  dueDate: DayStr.nullish(),
  progress: z.number().int().min(0).max(100).default(0),
  weight: z.string().trim().regex(/^\d{1,6}(\.\d{1,2})?$/, 'money').default('1'),
  estimatedHours: z.string().trim().regex(/^\d{1,6}(\.\d{1,2})?$/, 'money').nullish(),
  dependsOnId: z.uuid().nullish(),
  notes: z.string().max(4000).nullish(),
});
type TaskBody = z.infer<typeof TaskIn>;

@Area('tasks')
@Controller('tasks')
export class TasksController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly ledger: LedgerService, private readonly audit: AuditService) {}

  /** Every task the user can reach; collaborators see their own projects only. */
  @Get()
  async list(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('projectId') projectId?: string) {
    const visible = await this.ledger.visibleProjectIds(u);
    const ps = (await this.ledger.load({ projectIds: projectId ? [projectId] : visible ?? undefined, companies: scope })).projectRows
      .filter((p) => !visible || visible.includes(p.id));
    if (!ps.length) return [];
    const rows = await this.db.select({ t: tasks, ownerName: users.name }).from(tasks).leftJoin(users, eq(users.id, tasks.ownerId))
      .where(inArray(tasks.projectId, ps.map((p) => p.id))).orderBy(asc(tasks.startDate), asc(tasks.createdAt));
    return rows.map(({ t, ownerName }) => {
      const p = ps.find((x) => x.id === t.projectId)!;
      return { ...t, ownerName, projectName: p.name, projectCode: p.code, companyId: p.companyId };
    });
  }

  private async load(u: AuthUser, scope: CompanyScope, id: string) {
    const [t] = await this.db.select().from(tasks).where(eq(tasks.id, id));
    if (!t) throw notFound();
    const p = await this.ledger.project(u, scope, t.projectId);
    return { t, p };
  }

  private async check(b: TaskBody, id?: string) {
    const v = normaliseTask(b);
    fail(checkTask({ ...v, startDate: v.startDate ?? null, dueDate: v.dueDate ?? null }));
    if (v.ownerId && !(await activeTeam(this.db, v.projectId)).includes(v.ownerId)) fail('ownerNotOnTeam');
    if (v.dependsOnId) {
      const all = await this.db.select({ id: tasks.id, projectId: tasks.projectId, dependsOnId: tasks.dependsOnId }).from(tasks).where(eq(tasks.projectId, v.projectId));
      // A dependency in another project isn't in this list, so it reads as "other project".
      fail(checkDependency(id, v.projectId, v.dependsOnId, all));
    }
    return v;
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: TaskIn }) b: TaskBody) {
    const p = await this.ledger.project(u, scope, b.projectId);
    const v = await this.check(b);
    return this.db.transaction(async (tx) => {
      const [t] = await tx.insert(tasks).values(v).returning();
      await syncProgress(tx, p.id);
      await this.audit.log(u, 'create', 'task', t.id, `${p.code} · ${t.title}`, undefined, { companyId: p.companyId, tx });
      return t;
    });
  }

  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(TaskIn.omit({ projectId: true })) }) b: Partial<TaskBody>) {
    const { t: cur, p } = await this.load(u, scope, id);
    // Moving to a status without sending progress: done and pending set it; leaving done reopens at the old figure.
    const v = await this.check({ ...cur, weight: cur.weight, ...b, projectId: cur.projectId } as TaskBody, id);
    return this.db.transaction(async (tx) => {
      const [t] = await tx.update(tasks).set({ ...b, progress: v.progress }).where(eq(tasks.id, id)).returning();
      await syncProgress(tx, p.id);
      await this.audit.log(u, b.status && b.status !== cur.status ? `status:${b.status}` : 'update', 'task', id, `${p.code} · ${t.title}`, b, { companyId: p.companyId, tx });
      return t;
    });
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string) {
    const { t, p } = await this.load(u, scope, id);
    await this.db.transaction(async (tx) => {
      await tx.delete(tasks).where(eq(tasks.id, id));
      await syncProgress(tx, p.id);
      await this.audit.log(u, 'delete', 'task', id, `${p.code} · ${t.title}`, undefined, { companyId: p.companyId, tx });
    });
  }
}

/* ───────── Hours ───────── */

const HourIn = z.object({
  projectId: z.uuid(),
  userId: z.uuid().optional(),
  taskId: z.uuid().nullish(),
  date: DayStr,
  hours: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, 'money'),
  rate: Money.optional(),
  billable: z.boolean().default(true),
  note: z.string().max(1000).nullish(),
});
type HourBody = z.infer<typeof HourIn>;
/** Approving, rejecting and reopening hours belongs to whoever runs the project. */
const approves = (u: AuthUser) => canWrite(u, 'projects');

@Area('tasks')
@Controller('hours')
export class HoursController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly ledger: LedgerService, private readonly audit: AuditService) {}

  @Get()
  async list(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('projectId') projectId: string) {
    await this.ledger.project(u, scope, projectId);
    const rows = await this.db.select({ h: hours, userName: users.name, taskTitle: tasks.title }).from(hours)
      .innerJoin(users, eq(users.id, hours.userId)).leftJoin(tasks, eq(tasks.id, hours.taskId))
      .where(eq(hours.projectId, projectId)).orderBy(desc(hours.date), desc(hours.createdAt));
    const money = seesMoney(u.role);
    return rows.map(({ h, userName, taskTitle }) => ({ ...h, rate: money ? h.rate : undefined, userName, taskTitle }));
  }

  private async check(e: HourBody & { userId: string; id?: string }) {
    const [team, ts, sameDay] = await Promise.all([
      activeTeam(this.db, e.projectId),
      this.db.select({ id: tasks.id }).from(tasks).where(eq(tasks.projectId, e.projectId)).then((r) => r.map((x) => x.id)),
      this.db.select({ id: hours.id, userId: hours.userId, projectId: hours.projectId, date: hours.date, hours: hours.hours, status: hours.status }).from(hours)
        .where(and(eq(hours.userId, e.userId), eq(hours.date, e.date))),
    ]);
    fail(checkHours(e, { team, projectTasks: ts, sameDay }));
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: HourIn }) b: HourBody) {
    const p = await this.ledger.project(u, scope, b.projectId);
    // Only those who approve hours can log them for someone else.
    const userId = b.userId && approves(u) ? b.userId : u.id;
    await this.check({ ...b, userId });
    const [h] = await this.db.insert(hours).values({ ...b, userId, rate: seesMoney(u.role) ? b.rate ?? '0' : '0' }).returning();
    await this.audit.log(u, 'create', 'hours', h.id, `${p.code} · ${h.date} · ${h.hours} h`, undefined, { companyId: p.companyId });
    return h;
  }

  private async load(u: AuthUser, scope: CompanyScope, id: string) {
    const [h] = await this.db.select().from(hours).where(eq(hours.id, id));
    if (!h) throw notFound();
    const p = await this.ledger.project(u, scope, h.projectId);
    if (h.userId !== u.id && !approves(u)) fail('forbidden');
    return { h, p };
  }

  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(HourIn.omit({ projectId: true, userId: true })) }) b: Partial<HourBody>) {
    const { h: cur, p } = await this.load(u, scope, id);
    fail(checkHoursEdit(cur));
    const next = { ...cur, ...b, projectId: cur.projectId, userId: cur.userId, id } as HourBody & { userId: string; id: string };
    await this.check(next);
    const [h] = await this.db.update(hours).set({ ...b, ...(seesMoney(u.role) ? {} : { rate: undefined }), status: 'PENDING' }).where(eq(hours.id, id)).returning();
    await this.audit.log(u, 'update', 'hours', id, `${p.code} · ${h.date} · ${h.hours} h`, b, { companyId: p.companyId });
    return h;
  }

  @Post(':id/:action')
  @HttpCode(200)
  async decide(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Param('action') action: string) {
    if (!approves(u)) fail('forbidden');
    const { h: cur, p } = await this.load(u, scope, id);
    const to = ({ approve: 'APPROVED', reject: 'REJECTED', reopen: 'PENDING' } as const)[action as 'approve'];
    if (!to) throw notFound();
    if ((action === 'reopen') !== (cur.status !== 'PENDING')) fail('badTransition');
    if (to === 'APPROVED') await this.check({ ...cur, id } as HourBody & { userId: string; id: string });
    const [h] = await this.db.update(hours).set({ status: to, decidedBy: u.id }).where(eq(hours.id, id)).returning();
    await this.audit.log(u, action === 'reopen' ? 'reopen' : `status:${to}`, 'hours', id, `${p.code} · ${h.date} · ${h.hours} h`, undefined, { companyId: p.companyId });
    return h;
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string) {
    const { h, p } = await this.load(u, scope, id);
    fail(checkHoursEdit(h));
    await this.db.delete(hours).where(eq(hours.id, id));
    await this.audit.log(u, 'delete', 'hours', id, `${p.code} · ${h.date} · ${h.hours} h`, undefined, { companyId: p.companyId });
  }
}

/* ───────── Deliverables, changes and risks: records under a project ───────── */

const DeliverableIn = z.object({
  name: z.string().trim().min(2).max(300),
  ownerId: z.uuid().nullish(),
  dueDate: DayStr.nullish(),
  status: z.enum(['PENDING', 'IN_PROGRESS', 'IN_REVIEW', 'OBSERVED', 'ACCEPTED', 'REJECTED']).default('PENDING'),
  instalmentId: z.uuid().nullish(),
  referenceValue: Money.nullish(),
  criteria: z.string().max(4000).nullish(),
  evidence: z.string().trim().max(500).nullish(),
  acceptedAt: DayStr.nullish(),
});
const ChangeIn = z.object({
  name: z.string().trim().min(2).max(300),
  type: z.enum(['NEW_DEVELOPMENT', 'SUPPORT', 'WARRANTY', 'EVOLUTIVE', 'SCOPE']).default('NEW_DEVELOPMENT'),
  status: z.enum(['ANALYSIS', 'QUOTED', 'APPROVED', 'IN_DEVELOPMENT', 'IMPLEMENTED', 'REJECTED']).default('ANALYSIS'),
  ownerId: z.uuid().nullish(),
  dueDate: DayStr.nullish(),
  hours: z.string().trim().regex(/^\d{1,6}(\.\d{1,2})?$/, 'money').nullish(),
  quotedValue: Money.default('0'),
  amendmentId: z.uuid().nullish(),
  billing: z.enum(['UNBILLED', 'BILLED', 'PAID', 'NO_COST']).default('UNBILLED'),
  scope: z.string().max(4000).nullish(),
});
const RiskIn = z.object({
  name: z.string().trim().min(2).max(300),
  probability: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
  impact: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
  ownerId: z.uuid().nullish(),
  reviewDate: DayStr.nullish(),
  status: z.enum(['OPEN', 'MITIGATING', 'CLOSED']).default('OPEN'),
  plan: z.string().max(4000).nullish(),
});
type DelBody = z.infer<typeof DeliverableIn>;
type ChangeBody = z.infer<typeof ChangeIn>;
type RiskBody = z.infer<typeof RiskIn>;

@Area('projects')
@Controller('projects/:projectId')
export class ProjectRecordsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly ledger: LedgerService, private readonly audit: AuditService) {}

  private async owner(projectId: string, ownerId: string | null | undefined) {
    if (ownerId && !(await activeTeam(this.db, projectId)).includes(ownerId)) fail('ownerNotOnTeam');
  }

  /* Deliverables */

  @Get('deliverables')
  async deliverables(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('projectId') projectId: string, @Query('cutoff') cutoffQ?: string) {
    await this.ledger.project(u, scope, projectId);
    const cutoff = cutoffQ ?? todayBogota();
    const rows = await this.db.select({ d: deliverables, ownerName: users.name, instalmentName: instalments.name }).from(deliverables)
      .leftJoin(users, eq(users.id, deliverables.ownerId)).leftJoin(instalments, eq(instalments.id, deliverables.instalmentId))
      .where(eq(deliverables.projectId, projectId)).orderBy(asc(deliverables.dueDate), asc(deliverables.createdAt));
    const money = seesMoney(u.role);
    return rows.map(({ d, ...r }) => ({ ...d, ...r, referenceValue: money ? d.referenceValue : undefined, counts: d.status === 'ACCEPTED' && !!d.evidence && !!d.acceptedAt && d.acceptedAt <= cutoff }));
  }

  private async checkDel(projectId: string, d: DelBody) {
    await this.owner(projectId, d.ownerId);
    const ins = await this.db.select({ id: instalments.id }).from(instalments).where(eq(instalments.projectId, projectId)).then((r) => r.map((x) => x.id));
    fail(checkDeliverable({ ...d, evidence: d.evidence ?? null, acceptedAt: d.acceptedAt ?? null }, { cutoff: todayBogota(), projectInstalments: ins }));
  }

  @Post('deliverables')
  async addDeliverable(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('projectId') projectId: string, @Body({ schema: DeliverableIn }) b: DelBody) {
    const p = await this.ledger.project(u, scope, projectId);
    await this.checkDel(projectId, b);
    const [d] = await this.db.insert(deliverables).values({ ...b, projectId }).returning();
    await this.audit.log(u, 'create', 'deliverable', d.id, `${p.code} · ${d.name}`, undefined, { companyId: p.companyId });
    return d;
  }

  @Patch('deliverables/:id')
  async editDeliverable(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('projectId') projectId: string, @Param('id') id: string, @Body({ schema: patchOf(DeliverableIn) }) b: Partial<DelBody>) {
    const p = await this.ledger.project(u, scope, projectId);
    const [cur] = await this.db.select().from(deliverables).where(and(eq(deliverables.id, id), eq(deliverables.projectId, projectId)));
    if (!cur) throw notFound();
    await this.checkDel(projectId, { ...cur, ...b } as DelBody);
    const [d] = await this.db.update(deliverables).set(b).where(eq(deliverables.id, id)).returning();
    await this.audit.log(u, b.status && b.status !== cur.status ? `status:${b.status}` : 'update', 'deliverable', id, `${p.code} · ${d.name}`, b, { companyId: p.companyId });
    return d;
  }

  @Delete('deliverables/:id')
  @HttpCode(204)
  async removeDeliverable(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('projectId') projectId: string, @Param('id') id: string) {
    const p = await this.ledger.project(u, scope, projectId);
    const [d] = await this.db.delete(deliverables).where(and(eq(deliverables.id, id), eq(deliverables.projectId, projectId))).returning();
    if (!d) throw notFound();
    await this.audit.log(u, 'delete', 'deliverable', id, `${p.code} · ${d.name}`, undefined, { companyId: p.companyId });
  }

  /* Changes */

  @Get('changes')
  async changes(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('projectId') projectId: string) {
    await this.ledger.project(u, scope, projectId);
    const rows = await this.db.select({ c: changes, ownerName: users.name, amendmentRef: amendments.reference }).from(changes)
      .leftJoin(users, eq(users.id, changes.ownerId)).leftJoin(amendments, eq(amendments.id, changes.amendmentId))
      .where(eq(changes.projectId, projectId)).orderBy(desc(changes.createdAt));
    const qs = await this.db.execute<{ id: string; change_id: string; number: string; version: number; status: string }>(
      sql`select id, change_id, number, version, status from quotes where change_id in (select id from changes where project_id = ${projectId}) order by version desc`);
    const money = seesMoney(u.role);
    return rows.map(({ c, ...r }) => ({
      ...c, ...r, quotedValue: money ? c.quotedValue : undefined,
      quote: qs.rows.filter((q) => q.change_id === c.id).map((q) => ({ id: q.id, number: q.number, version: q.version, status: q.status }))[0] ?? null,
    }));
  }

  private async checkChange(p: typeof projects.$inferSelect, c: ChangeBody) {
    await this.owner(p.id, c.ownerId);
    const [a] = c.amendmentId ? await this.db.select({ contractId: amendments.contractId }).from(amendments).where(eq(amendments.id, c.amendmentId)) : [];
    fail(checkChange({ billing: c.billing, quotedValue: c.quotedValue, amendmentId: c.amendmentId ?? null }, a ?? null, p.contractId));
  }

  @Post('changes')
  async addChange(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('projectId') projectId: string, @Body({ schema: ChangeIn }) b: ChangeBody) {
    const p = await this.ledger.project(u, scope, projectId);
    await this.checkChange(p, b);
    const [c] = await this.db.insert(changes).values({ ...b, projectId }).returning();
    await this.audit.log(u, 'create', 'change', c.id, `${p.code} · ${c.name}`, undefined, { companyId: p.companyId });
    return c;
  }

  @Patch('changes/:id')
  async editChange(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('projectId') projectId: string, @Param('id') id: string, @Body({ schema: patchOf(ChangeIn) }) b: Partial<ChangeBody>) {
    const p = await this.ledger.project(u, scope, projectId);
    const [cur] = await this.db.select().from(changes).where(and(eq(changes.id, id), eq(changes.projectId, projectId)));
    if (!cur) throw notFound();
    await this.checkChange(p, { ...cur, ...b } as ChangeBody);
    const [c] = await this.db.update(changes).set(b).where(eq(changes.id, id)).returning();
    await this.audit.log(u, b.status && b.status !== cur.status ? `status:${b.status}` : 'update', 'change', id, `${p.code} · ${c.name}`, b, { companyId: p.companyId });
    return c;
  }

  @Delete('changes/:id')
  @HttpCode(204)
  async removeChange(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('projectId') projectId: string, @Param('id') id: string) {
    const p = await this.ledger.project(u, scope, projectId);
    const [cur] = await this.db.select().from(changes).where(and(eq(changes.id, id), eq(changes.projectId, projectId)));
    if (!cur) throw notFound();
    if (cur.amendmentId) fail('badTransition');
    await this.db.delete(changes).where(eq(changes.id, id));
    await this.audit.log(u, 'delete', 'change', id, `${p.code} · ${cur.name}`, undefined, { companyId: p.companyId });
  }

  /* Risks */

  @Get('risks')
  async risks(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('projectId') projectId: string) {
    await this.ledger.project(u, scope, projectId);
    return this.db.select({ r: risks, ownerName: users.name }).from(risks).leftJoin(users, eq(users.id, risks.ownerId))
      .where(eq(risks.projectId, projectId)).orderBy(asc(risks.status), asc(risks.reviewDate))
      .then((rows) => rows.map(({ r, ownerName }) => ({ ...r, ownerName })));
  }

  @Post('risks')
  async addRisk(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('projectId') projectId: string, @Body({ schema: RiskIn }) b: RiskBody) {
    const p = await this.ledger.project(u, scope, projectId);
    await this.owner(projectId, b.ownerId);
    const [r] = await this.db.insert(risks).values({ ...b, projectId }).returning();
    await this.audit.log(u, 'create', 'risk', r.id, `${p.code} · ${r.name}`, undefined, { companyId: p.companyId });
    return r;
  }

  @Patch('risks/:id')
  async editRisk(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('projectId') projectId: string, @Param('id') id: string, @Body({ schema: patchOf(RiskIn) }) b: Partial<RiskBody>) {
    const p = await this.ledger.project(u, scope, projectId);
    if (b.ownerId) await this.owner(projectId, b.ownerId);
    const [r] = await this.db.update(risks).set(b).where(and(eq(risks.id, id), eq(risks.projectId, projectId))).returning();
    if (!r) throw notFound();
    await this.audit.log(u, 'update', 'risk', id, `${p.code} · ${r.name}`, b, { companyId: p.companyId });
    return r;
  }

  @Delete('risks/:id')
  @HttpCode(204)
  async removeRisk(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('projectId') projectId: string, @Param('id') id: string) {
    const p = await this.ledger.project(u, scope, projectId);
    const [r] = await this.db.delete(risks).where(and(eq(risks.id, id), eq(risks.projectId, projectId))).returning();
    if (!r) throw notFound();
    await this.audit.log(u, 'delete', 'risk', id, `${p.code} · ${r.name}`, undefined, { companyId: p.companyId });
  }

  /* History: the project's timeline, built from the audit log of the project and everything under it */

  @Get('history')
  async history(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('projectId') projectId: string, @Query('before') before?: string) {
    const p = await this.ledger.project(u, scope, projectId);
    const idsOf = (table: string) => sql`select id::text from ${sql.identifier(table)} where project_id = ${projectId}`;
    const parts = [
      sql`select ${projectId}::text`,
      ...(p.contractId && canView(u, 'contracts') ? [sql`select ${p.contractId}::text`] : []),
      ...['deliverables', 'changes', 'risks'].map(idsOf),
      ...Object.entries({
        tasks: ['tasks', 'hours'], billing: ['instalments', 'bills'], payments: ['payments'], costs: ['expenses'],
        documents: ['documents'], orders: ['orders'], support: ['tickets'], licences: ['licences'],
      }).flatMap(([area, tables]) => canView(u, area as import('@lupa/core').Area) ? tables.map(idsOf) : []),
    ];
    const union = sql.join(parts, sql` union all `);
    const rows = await this.db.select({ a: auditLog, userName: users.name }).from(auditLog).leftJoin(users, eq(users.id, auditLog.userId))
      .where(and(sql`${auditLog.entityId} in (${union})`, before && /^\d+$/.test(before) ? sql`${auditLog.id} < ${Number(before)}` : undefined))
      .orderBy(desc(auditLog.id)).limit(60);
    // Money in the change log stays with the roles that see money.
    const money = seesMoney(u.role);
    return rows.map(({ a, userName }) => ({ ...a, userName, changes: money ? a.changes : null }));
  }
}

@Module({ controllers: [TasksController, HoursController, ProjectRecordsController] })
export class OpsModule {}
