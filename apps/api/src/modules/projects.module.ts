import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { D, PROJECT_ROLES, canCreateProjects, canView, checkMember, checkMemberRemoval, checkProjectAllocation, inCompany, metrics, seesMoney, sum, type CompanyScope } from '@lupa/core';
import {
  billSupports, bills, clients, contracts, documentVersions, documents, expenses, instalments, payments, projectMembers, projects, tasks, teamMembers, users,
} from '../db/schema.js';
import {
  Area, AuditService, InScope, type AuthUser, type Db, fail, inScope, notFound, RuleException, todayBogota, uniqueViolation,
} from '../common/common.js';
import { activeCompany, clientInScope } from './clients.module.js';
import { versionFields } from './documents.module.js';
import { projectSpend } from '../common/orders.js';
import { Cur, DayStr, LedgerService, Money, byInstalmentDate, hideMoney, withState, patchOf } from '../common/ledger.js';
import { loadIndicators } from './ops.module.js';

const MemberIn = z.object({
  userId: z.uuid(),
  role: z.enum(PROJECT_ROLES).default('OTHER'),
  roleLabel: z.string().trim().max(60).nullish(),
  dedication: z.number().int().min(0).max(100).default(100),
});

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
    if (!l.projectRows.length) return [];
    const beneficiary = alias(clients, 'beneficiary');
    const names = await this.db.select({
      id: projects.id, clientName: clients.name, leadName: users.name,
      beneficiaryId: beneficiary.id, beneficiaryName: beneficiary.name,
    }).from(projects)
      .leftJoin(clients, and(eq(clients.id, projects.clientId), eq(clients.companyId, projects.companyId)))
      .leftJoin(users, eq(users.id, projects.leadId))
      .leftJoin(contracts, and(
        eq(contracts.id, projects.contractId), eq(contracts.companyId, projects.companyId),
        eq(contracts.clientId, projects.clientId), eq(contracts.engagement, 'SUBCONTRACT'),
      ))
      .leftJoin(beneficiary, and(eq(beneficiary.id, contracts.beneficiaryId), eq(beneficiary.companyId, projects.companyId)))
      .where(and(inScope(projects.companyId, scope), inArray(projects.id, l.projectRows.map((p) => p.id))));
    const byProject = new Map(names.map((n) => [n.id, n]));
    const ind = await loadIndicators(this.db, l, cutoff, seesMoney(u.role));
    return l.projectRows
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => {
        const names = byProject.get(p.id);
        const m = metrics({ projects: [p], instalments: l.instalments, payments: l.payments, expenses: l.expenses }, cutoff);
        return hideMoney({
          ...p,
          clientName: names?.clientName ?? null,
          leadName: names?.leadName ?? null,
          beneficiaryId: names?.beneficiaryId ?? null,
          beneficiaryName: names?.beneficiaryName ?? null,
          received: m.received, receivable: m.receivable, overdue: m.overdue, billed: m.billed, cost: m.cost, applied: m.applied,
          paidOut: m.paidOut, indicators: ind.get(p.id),
        }, u);
      });
  }

  @Get(':id')
  async get(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Query('cutoff') cutoffQ?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    await this.ledger.project(u, scope, id);
    const [row] = await this.db
      .select({ p: projects, clientName: clients.name, contractCode: contracts.code, contractName: contracts.name, contractAmount: contracts.amount, leadName: users.name })
      .from(projects)
      .innerJoin(clients, eq(clients.id, projects.clientId))
      .leftJoin(contracts, and(eq(contracts.id, projects.contractId), eq(contracts.companyId, projects.companyId), eq(contracts.clientId, projects.clientId)))
      .leftJoin(users, eq(users.id, projects.leadId))
      .where(eq(projects.id, id));
    if (!row) throw notFound();

    const [docs, versions, members] = await Promise.all([
      canView(u, 'documents') ? this.db.select().from(documents).where(eq(documents.projectId, id)).orderBy(asc(documents.kind), asc(documents.name)) : [],
      canView(u, 'documents') ? this.db.select(versionFields).from(documentVersions).innerJoin(documents, eq(documents.id, documentVersions.documentId)).where(eq(documents.projectId, id)).orderBy(desc(documentVersions.version)) : [],
      this.db.select({ id: users.id, name: users.name, role: users.role, projectRole: projectMembers.role, roleLabel: projectMembers.roleLabel, dedication: projectMembers.dedication, active: projectMembers.active, addedAt: projectMembers.addedAt })
        .from(projectMembers).innerJoin(users, eq(users.id, projectMembers.userId)).where(eq(projectMembers.projectId, id)).orderBy(desc(projectMembers.active), asc(users.name)),
    ]);
    const indL = await this.ledger.load({ projectIds: [id] });
    const indicators = (await loadIndicators(this.db, indL, cutoff, seesMoney(u.role))).get(id);
    const documentsOut = docs.map((d) => ({ ...d, versions: versions.filter((v) => v.documentId === d.id) }));
    const base = { ...row.p, cutoff, clientName: row.clientName, contractCode: canView(u, 'contracts') ? row.contractCode : null,
      contractName: canView(u, 'contracts') ? row.contractName : null, leadName: row.leadName, members, documents: documentsOut, indicators };
    if (!seesMoney(u.role)) return hideMoney(base, u);

    const l = indL;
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
      contractAmount: canView(u, 'contracts') ? row.contractAmount : null,
      metrics: { ...metrics(l, cutoff), committed: (await projectSpend(this.db, id)).committed },
      instalments: canView(u, 'billing') ? l.instalments.sort(byInstalmentDate('dueDate')).map((i) => withState(i, l.payments, cutoff)) : [],
      bills: canView(u, 'billing') ? bs.map((b) => ({ ...b, supports: supports.filter((s) => s.bill_supports.billId === b.id)
        .map(({ bill_supports: s }) => canView(u, 'documents') ? s : { ...s, documentId: null }) })) : [],
      payments: canView(u, 'payments') ? l.payments.sort((a, b) => b.date.localeCompare(a.date)).map((p) => ({ ...p, teamMemberName: memberName(p.teamMemberId) })) : [],
      expenses: canView(u, 'costs') ? ex.map(({ e, member }) => ({ ...e, teamMemberName: member })) : [],
    };
  }

  /** The contract must be the same client's (so the same company), and the lead must be able to reach that company. */
  private async checkAllocation(next: z.infer<typeof ProjectIn> & { id?: string }, companyId: string) {
    let contract = null;
    if (next.contractId) {
      const [c] = await this.db.select().from(contracts).where(eq(contracts.id, next.contractId));
      if (!c || c.companyId !== companyId) fail('contractMismatch');
      contract = c ?? null;
      // A project runs only under a contract in force.
      if (next.status === 'ACTIVE' && c.status !== 'ACTIVE') fail('contractNotActive');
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
    if (!canCreateProjects(u)) fail('forbidden');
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
  async update(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(ProjectIn) }) b: Partial<z.infer<typeof ProjectIn>>) {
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
    // Past planning, a contract-linked project changes value only through an amendment of its contract.
    if (b.amount && cur.contractId && cur.status !== 'PLANNING' && D(b.amount).cmp(D(cur.amount)) !== 0) fail('useAmendment');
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

  /** Assign a person with a project role and dedication. Someone removed earlier comes back with their history. */
  @Post(':id/members')
  async addMember(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: MemberIn }) b: z.infer<typeof MemberIn>) {
    const p = await this.ledger.project(u, scope, id);
    const [m] = await this.db.select({ name: users.name, companyId: users.companyId }).from(users).where(eq(users.id, b.userId));
    if (!m) throw notFound();
    if (m.companyId && !inCompany([p.companyId], m.companyId)) fail('userOtherCompany');
    const rows = await this.db.select().from(projectMembers).where(eq(projectMembers.projectId, id));
    fail(checkMember(b, rows.filter((r) => r.active).map((r) => r.userId), b.userId));
    const values = { role: b.role, roleLabel: b.role === 'OTHER' ? b.roleLabel ?? null : null, dedication: b.dedication, active: true, addedAt: todayBogota() };
    await this.db.insert(projectMembers).values({ projectId: id, userId: b.userId, ...values })
      .onConflictDoUpdate({ target: [projectMembers.projectId, projectMembers.userId], set: values });
    await this.audit.log(u, 'addMember', 'project', id, `${m.name} · ${b.role} · ${b.dedication} %`, undefined, { companyId: p.companyId });
    return { ok: true };
  }

  @Patch(':id/members/:userId')
  async editMember(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Param('userId') userId: string, @Body({ schema: patchOf(MemberIn.omit({ userId: true })) }) b: Partial<z.infer<typeof MemberIn>>) {
    const p = await this.ledger.project(u, scope, id);
    const [cur] = await this.db.update(projectMembers).set({ ...b, ...(b.role && b.role !== 'OTHER' ? { roleLabel: null } : {}) })
      .where(and(eq(projectMembers.projectId, id), eq(projectMembers.userId, userId), eq(projectMembers.active, true))).returning();
    if (!cur) throw notFound();
    await this.audit.log(u, 'update', 'project', id, `${userId} · ${cur.role} · ${cur.dedication} %`, b, { companyId: p.companyId });
    return cur;
  }

  /** Removal keeps the row and the history; a person with open tasks stays until those are reassigned or closed. */
  @Delete(':id/members/:userId')
  @HttpCode(204)
  async removeMember(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Param('userId') userId: string) {
    const p = await this.ledger.project(u, scope, id);
    const ts = await this.db.select({ ownerId: tasks.ownerId, status: tasks.status }).from(tasks).where(eq(tasks.projectId, id));
    fail(checkMemberRemoval(userId, ts));
    const [m] = await this.db.select({ name: users.name }).from(users).where(eq(users.id, userId));
    await this.db.update(projectMembers).set({ active: false }).where(and(eq(projectMembers.projectId, id), eq(projectMembers.userId, userId)));
    await this.audit.log(u, 'removeMember', 'project', id, m?.name ?? userId, undefined, { companyId: p.companyId });
  }
}

@Module({ controllers: [ProjectsController] })
export class ProjectsModule {}
