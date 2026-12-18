import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { D, canCreateProjects, checkProjectAllocation, inCompany, metrics, seesMoney, sum, type CompanyScope } from '@lupa/core';
import {
  billSupports, bills, clients, contracts, documentVersions, documents, expenses, instalments, payments, projectMembers, projects, teamMembers, users,
} from '../db/schema.js';
import {
  Area, AuditService, InScope, type AuthUser, type Db, fail, inScope, notFound, RuleException, todayBogota, uniqueViolation,
} from '../common/common.js';
import { activeCompany, clientInScope } from './clients.module.js';
import { Cur, DayStr, LedgerService, Money, hideMoney, withState } from '../common/ledger.js';

const ProjectIn = z.object({
  clientId: z.uuid(),
  contractId: z.uuid().nullish(),
  code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(200),
  description: z.string().max(4000).nullish(),
  currency: Cur,
  amount: Money,
  costBudget: Money.optional(),
  leadId: z.uuid().nullish(),
  startDate: DayStr.nullish(),
  endDate: DayStr.nullish(),
  progress: z.number().int().min(0).max(100).optional(),
  risk: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  status: z.enum(['PLANNING', 'ACTIVE', 'PAUSED', 'CLOSED']).optional(),
});

@Area('projects')
@Controller('projects')
export class ProjectsController {
  constructor(
    @InjectDrizzle() private readonly db: Db,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('cutoff') cutoffQ?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const visible = await this.ledger.visibleProjectIds(u);
    const l = await this.ledger.load({ projectIds: visible ?? undefined, companies: scope });
    const names = await this.db.select({ id: clients.id, name: clients.name }).from(clients).where(inScope(clients.companyId, scope));
    const leads = await this.db.select({ id: users.id, name: users.name }).from(users);
    const nameOf = (rows: { id: string; name: string }[], id: string | null) => rows.find((r) => r.id === id)?.name ?? null;
    return l.projectRows
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => {
        const m = metrics({ projects: [p], instalments: l.instalments, payments: l.payments, expenses: l.expenses }, cutoff);
        return hideMoney({
          ...p,
          clientName: nameOf(names, p.clientId),
          leadName: nameOf(leads, p.leadId),
          received: m.received, receivable: m.receivable, overdue: m.overdue, billed: m.billed, cost: m.cost, applied: m.applied,
        }, u);
      });
  }

  @Get(':id')
  async get(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Query('cutoff') cutoffQ?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    await this.ledger.project(u, scope, id);
    const [row] = await this.db
      .select({ p: projects, clientName: clients.name, contractCode: contracts.code, contractName: contracts.name, leadName: users.name })
      .from(projects)
      .innerJoin(clients, eq(clients.id, projects.clientId))
      .leftJoin(contracts, eq(contracts.id, projects.contractId))
      .leftJoin(users, eq(users.id, projects.leadId))
      .where(eq(projects.id, id));
    if (!row) throw notFound();

    const [docs, versions, members] = await Promise.all([
      this.db.select().from(documents).where(eq(documents.projectId, id)).orderBy(asc(documents.kind), asc(documents.name)),
      this.db.select().from(documentVersions).innerJoin(documents, eq(documents.id, documentVersions.documentId)).where(eq(documents.projectId, id)).orderBy(desc(documentVersions.version)),
      this.db.select({ id: users.id, name: users.name, role: users.role }).from(projectMembers).innerJoin(users, eq(users.id, projectMembers.userId)).where(eq(projectMembers.projectId, id)),
    ]);
    const documentsOut = docs.map((d) => ({ ...d, versions: versions.filter((v) => v.document_versions.documentId === d.id).map((v) => v.document_versions) }));
    const base = { ...row.p, clientName: row.clientName, contractCode: row.contractCode, contractName: row.contractName, leadName: row.leadName, members, documents: documentsOut };
    if (!seesMoney(u.role)) return hideMoney(base, u);

    const l = await this.ledger.load({ projectIds: [id] });
    const [bs, supports, ex, team] = await Promise.all([
      this.db.select().from(bills).where(eq(bills.projectId, id)).orderBy(asc(bills.issueDate)),
      this.db.select().from(billSupports).innerJoin(bills, eq(bills.id, billSupports.billId)).where(eq(bills.projectId, id)),
      this.db.select({ e: expenses, member: teamMembers.name }).from(expenses).leftJoin(teamMembers, eq(teamMembers.id, expenses.teamMemberId)).where(eq(expenses.projectId, id)).orderBy(desc(expenses.date)),
      this.db.select({ id: teamMembers.id, name: teamMembers.name }).from(teamMembers),
    ]);
    const memberName = (tid: string | null) => team.find((t) => t.id === tid)?.name ?? null;
    return {
      ...base,
      cutoff,
      metrics: metrics(l, cutoff),
      instalments: l.instalments.sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((i) => withState(i, l.payments, cutoff)),
      bills: bs.map((b) => ({ ...b, supports: supports.filter((s) => s.bill_supports.billId === b.id).map((s) => s.bill_supports) })),
      payments: l.payments.sort((a, b) => b.date.localeCompare(a.date)).map((p) => ({ ...p, teamMemberName: memberName(p.teamMemberId) })),
      expenses: ex.map(({ e, member }) => ({ ...e, teamMemberName: member })),
    };
  }

  /** The contract must be the same client's (so the same company), and the lead must be able to reach that company. */
  private async checkAllocation(next: z.infer<typeof ProjectIn> & { id?: string }, companyId: string) {
    let contract = null;
    if (next.contractId) {
      const [c] = await this.db.select().from(contracts).where(eq(contracts.id, next.contractId));
      if (!c || c.companyId !== companyId) fail('contractMismatch');
      contract = c ?? null;
    }
    if (next.leadId) {
      const [lead] = await this.db.select({ companyId: users.companyId }).from(users).where(eq(users.id, next.leadId));
      if (!lead || (lead.companyId && lead.companyId !== companyId)) fail('userOtherCompany');
    }
    const siblings = next.contractId ? await this.db.select({ id: projects.id, amount: projects.amount, contractId: projects.contractId }).from(projects).where(eq(projects.contractId, next.contractId)) : [];
    fail(checkProjectAllocation({ id: next.id ?? '', clientId: next.clientId, currency: next.currency, amount: next.amount }, contract, siblings));
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: ProjectIn }) b: z.infer<typeof ProjectIn>) {
    if (!canCreateProjects(u.role)) fail('forbidden');
    const client = await clientInScope(this.db, scope, b.clientId);
    await activeCompany(this.db, client.companyId);
    await this.checkAllocation(b, client.companyId);
    try {
      const [p] = await this.db.insert(projects).values({ ...b, companyId: client.companyId }).returning();
      await this.audit.log(u, 'create', 'project', p.id, `${p.code} · ${p.name}`, undefined, { companyId: p.companyId });
      return p;
    } catch (e) {
      if (uniqueViolation(e)) throw new RuleException('duplicateCode');
      throw e;
    }
  }

  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: ProjectIn.partial() }) b: Partial<z.infer<typeof ProjectIn>>) {
    const cur = await this.ledger.project(u, scope, id);
    if (b.clientId && b.clientId !== cur.clientId) {
      const client = await clientInScope(this.db, scope, b.clientId);
      if (client.companyId !== cur.companyId) fail('companyLocked');
    }
    const next = { ...cur, ...b, id } as z.infer<typeof ProjectIn> & { id: string };
    await this.checkAllocation(next, cur.companyId);
    if (b.currency && b.currency !== cur.currency) {
      const has = await this.db.select({ id: instalments.id }).from(instalments).where(eq(instalments.projectId, id)).limit(1);
      const paid = await this.db.select({ id: payments.id }).from(payments).where(eq(payments.projectId, id)).limit(1);
      if (has.length || paid.length) fail('currencyLocked');
    }
    if (b.amount) {
      const ins = await this.db.select().from(instalments).where(eq(instalments.projectId, id));
      if (sum(ins.filter((i) => i.status !== 'CANCELLED'), (i) => i.amount).gt(D(b.amount))) fail('projectExceeded');
    }
    try {
      const [p] = await this.db.update(projects).set(b).where(eq(projects.id, id)).returning();
      await this.audit.log(u, 'update', 'project', id, `${p.code} · ${p.name}`, b, { companyId: p.companyId });
      return p;
    } catch (e) {
      if (uniqueViolation(e)) throw new RuleException('duplicateCode');
      throw e;
    }
  }

  @Post(':id/members')
  async addMember(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: z.object({ userId: z.uuid() }) }) b: { userId: string }) {
    const p = await this.ledger.project(u, scope, id);
    const [m] = await this.db.select({ name: users.name, companyId: users.companyId }).from(users).where(eq(users.id, b.userId));
    if (!m) throw notFound();
    if (m.companyId && !inCompany([p.companyId], m.companyId)) fail('userOtherCompany');
    await this.db.insert(projectMembers).values({ projectId: id, userId: b.userId }).onConflictDoNothing();
    await this.audit.log(u, 'addMember', 'project', id, m.name, undefined, { companyId: p.companyId });
    return { ok: true };
  }

  @Delete(':id/members/:userId')
  @HttpCode(204)
  async removeMember(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Param('userId') userId: string) {
    const p = await this.ledger.project(u, scope, id);
    await this.db.delete(projectMembers).where(and(eq(projectMembers.projectId, id), eq(projectMembers.userId, userId)));
    await this.audit.log(u, 'removeMember', 'project', id, userId, undefined, { companyId: p.companyId });
  }
}

@Module({ controllers: [ProjectsController] })
export class ProjectsModule {}
