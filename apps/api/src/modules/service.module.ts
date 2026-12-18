import { Body, Controller, Get, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  checkLicence, checkTicket, checkTicketMove, licenceState, seesMoney, ticketOverdue, ticketTarget, TICKET_STATUSES, TICKET_TYPES,
  LICENCE_PERIODS, LICENCE_RENEWALS, LICENCE_STATUSES, type CompanyScope,
} from '@lupa/core';
import { licences, projects, tickets, users } from '../db/schema.js';
import { Area, AuditService, InScope, type AuthUser, type Db, fail, inScope, notFound, todayBogota } from '../common/common.js';
import { DayStr, LedgerService, Money, hideMoney, patchOf } from '../common/ledger.js';

const owner = alias(users, 'owner');

/** Projects of this request the user can reach, as SQL conditions on a projectId column. */
async function reach(ledger: LedgerService, u: AuthUser, scope: CompanyScope, col: typeof tickets.projectId | typeof licences.projectId, projectId?: string) {
  const conds: SQL[] = [];
  const company = inScope(projects.companyId, scope);
  if (company) conds.push(company);
  if (projectId) conds.push(eq(col, projectId));
  const visible = await ledger.visibleProjectIds(u);
  if (visible) conds.push(visible.length ? inArray(col, visible) : sql`false`);
  return conds;
}

async function activeUser(db: Db, id: string | null | undefined) {
  if (!id) return;
  const [x] = await db.select({ id: users.id, status: users.status }).from(users).where(eq(users.id, id));
  if (!x || x.status === 'SUSPENDED') throw notFound();
}

/* ───────── Support and maintenance ───────── */

const TicketIn = z.object({
  projectId: z.uuid(),
  subject: z.string().trim().min(3).max(300),
  type: z.enum(TICKET_TYPES).default('CORRECTIVE'),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
  status: z.enum(TICKET_STATUSES).default('NEW'),
  ownerId: z.uuid().nullish(),
  openedAt: DayStr.optional(),
  targetDate: DayStr.nullish(),
  slaResponseHours: z.number().int().min(0).max(8760).default(4),
  slaResolutionHours: z.number().int().min(0).max(8760).default(24),
  detail: z.string().max(8000).nullish(),
  solution: z.string().max(8000).nullish(),
});
type TicketBody = z.infer<typeof TicketIn>;

@Area('support')
@Controller('tickets')
export class TicketsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly ledger: LedgerService, private readonly audit: AuditService) {}

  @Get()
  async list(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('projectId') projectId?: string, @Query('cutoff') cutoffQ?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const rows = await this.db
      .select({ t: tickets, projectName: projects.name, projectCode: projects.code, companyId: projects.companyId, ownerName: owner.name })
      .from(tickets).innerJoin(projects, eq(projects.id, tickets.projectId)).leftJoin(owner, eq(owner.id, tickets.ownerId))
      .where(and(...(await reach(this.ledger, u, scope, tickets.projectId, projectId))))
      .orderBy(desc(tickets.openedAt), desc(tickets.number));
    return rows.map(({ t, ...r }) => ({ ...t, ...r, overdue: ticketOverdue(t, cutoff) }));
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: TicketIn }) b: TicketBody) {
    const p = await this.ledger.project(u, scope, b.projectId);
    await activeUser(this.db, b.ownerId);
    const openedAt = b.openedAt ?? todayBogota();
    const row = { ...b, openedAt, targetDate: b.targetDate ?? ticketTarget(openedAt, b.slaResolutionHours) };
    fail(checkTicket(row));
    const used = await this.db.select({ n: tickets.number }).from(tickets).innerJoin(projects, eq(projects.id, tickets.projectId)).where(eq(projects.companyId, p.companyId));
    const next = Math.max(0, ...used.map((x) => Number(/(\d+)$/.exec(x.n)?.[1] ?? 0))) + 1;
    const [t] = await this.db.insert(tickets).values({
      ...row, number: `SOP-${String(next).padStart(3, '0')}`, createdBy: u.id,
      resolvedAt: row.status === 'RESOLVED' || row.status === 'CLOSED' ? openedAt : null,
    }).returning();
    await this.audit.log(u, 'create', 'ticket', t.id, `${t.number} · ${t.subject}`, undefined, { companyId: p.companyId });
    return t;
  }

  @Patch(':id')
  async edit(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(TicketIn.omit({ projectId: true })) }) b: Partial<TicketBody>) {
    const [cur] = await this.db.select().from(tickets).where(eq(tickets.id, id));
    if (!cur) throw notFound();
    const p = await this.ledger.project(u, scope, cur.projectId);
    if (b.ownerId !== undefined) await activeUser(this.db, b.ownerId);
    const next = { ...cur, ...b };
    if (b.status) fail(checkTicketMove(cur.status, b.status));
    fail(checkTicket(next));
    const moved = b.status && b.status !== cur.status;
    const patch: Partial<typeof tickets.$inferInsert> = { ...b };
    if (moved && (b.status === 'RESOLVED' || b.status === 'CLOSED') && !cur.resolvedAt) patch.resolvedAt = todayBogota();
    if (moved && b.status === 'REOPENED') patch.resolvedAt = null;
    const [t] = await this.db.update(tickets).set(patch).where(eq(tickets.id, id)).returning();
    await this.audit.log(u, moved ? `status:${b.status}` : 'update', 'ticket', id, `${t.number} · ${t.subject}`, b, { companyId: p.companyId });
    return t;
  }
}

/* ───────── Licences and renewals ───────── */

const LicenceIn = z.object({
  projectId: z.uuid(),
  product: z.string().trim().min(2).max(200),
  provider: z.string().trim().max(160).nullish(),
  startDate: DayStr,
  endDate: DayStr,
  currency: z.enum(['COP', 'USD']).optional(),
  price: Money.default('0'),
  period: z.enum(LICENCE_PERIODS).default('ANNUAL'),
  renewal: z.enum(LICENCE_RENEWALS).default('MANUAL'),
  status: z.enum(LICENCE_STATUSES).default('ACTIVE'),
  ownerId: z.uuid().nullish(),
  notes: z.string().max(4000).nullish(),
});
type LicenceBody = z.infer<typeof LicenceIn>;

@Area('licences')
@Controller('licences')
export class LicencesController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly ledger: LedgerService, private readonly audit: AuditService) {}

  /** Each licence with its state at the cut-off (an active licence past its end shows as expired). */
  @Get()
  async list(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('projectId') projectId?: string, @Query('cutoff') cutoffQ?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const rows = await this.db
      .select({ l: licences, projectName: projects.name, projectCode: projects.code, companyId: projects.companyId, ownerName: owner.name })
      .from(licences).innerJoin(projects, eq(projects.id, licences.projectId)).leftJoin(owner, eq(owner.id, licences.ownerId))
      .where(and(...(await reach(this.ledger, u, scope, licences.projectId, projectId))))
      .orderBy(licences.endDate);
    return rows.map(({ l, ...r }) => hideMoney({ ...l, ...r, state: licenceState(l, cutoff) }, u));
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: LicenceIn }) b: LicenceBody) {
    const p = await this.ledger.project(u, scope, b.projectId);
    await activeUser(this.db, b.ownerId);
    const row = { ...b, currency: b.currency ?? p.currency, price: seesMoney(u.role) ? b.price : '0' };
    fail(checkLicence(row, p.currency));
    const [l] = await this.db.insert(licences).values(row).returning();
    await this.audit.log(u, 'create', 'licence', l.id, `${l.product} · ${l.endDate}`, undefined, { companyId: p.companyId });
    return l;
  }

  @Patch(':id')
  async edit(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(LicenceIn.omit({ projectId: true })) }) b: Partial<LicenceBody>) {
    const [cur] = await this.db.select().from(licences).where(eq(licences.id, id));
    if (!cur) throw notFound();
    const p = await this.ledger.project(u, scope, cur.projectId);
    if (b.ownerId !== undefined) await activeUser(this.db, b.ownerId);
    if (!seesMoney(u.role)) delete b.price;
    fail(checkLicence({ ...cur, ...b }, p.currency));
    const [l] = await this.db.update(licences).set(b).where(eq(licences.id, id)).returning();
    await this.audit.log(u, b.status && b.status !== cur.status ? `status:${b.status}` : 'update', 'licence', id, l.product, b, { companyId: p.companyId });
    return l;
  }
}

@Module({ controllers: [TicketsController, LicencesController] })
export class ServiceModule {}
