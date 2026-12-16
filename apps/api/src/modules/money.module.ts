import { Body, Controller, Get, HttpCode, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, asc, desc, eq, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { PAYMENT_FLOW, checkPayment, checkPaymentEdit, checkReversal, type Payment } from '@lupa/core';
import { clients, expenses, instalments, payments, projects, teamMembers } from '../db/schema.js';
import { Area, AuditService, type AuthUser, type Db, fail, notFound } from '../common/common.js';
import { DayStr, Money, MoneyOpt } from '../common/ledger.js';

const PaymentIn = z.object({
  projectId: z.uuid(),
  direction: z.enum(['IN', 'OUT']).default('IN'),
  instalmentId: z.uuid().nullish(),
  teamMemberId: z.uuid().nullish(),
  amount: Money,
  withholding: MoneyOpt,
  date: DayStr,
  reference: z.string().trim().min(2).max(80),
  method: z.string().trim().max(40).nullish(),
  notes: z.string().max(1000).nullish(),
});

const StatusIn = z.object({
  status: z.enum(['CONFIRMED', 'RECONCILED', 'REVERSED']),
  reason: z.string().max(500).optional(),
});

@Area('payments')
@Controller('payments')
export class PaymentsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService) {}

  @Get()
  async list(@Query('direction') direction?: 'IN' | 'OUT', @Query('status') status?: Payment['status'], @Query('projectId') projectId?: string) {
    const conds: SQL[] = [];
    if (direction) conds.push(eq(payments.direction, direction));
    if (status) conds.push(eq(payments.status, status));
    if (projectId) conds.push(eq(payments.projectId, projectId));
    const rows = await this.db
      .select({ p: payments, projectName: projects.name, projectCode: projects.code, currency: projects.currency, clientName: clients.name, instalmentName: instalments.name, teamMemberName: teamMembers.name })
      .from(payments)
      .innerJoin(projects, eq(projects.id, payments.projectId))
      .innerJoin(clients, eq(clients.id, projects.clientId))
      .leftJoin(instalments, eq(instalments.id, payments.instalmentId))
      .leftJoin(teamMembers, eq(teamMembers.id, payments.teamMemberId))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(payments.date), desc(payments.createdAt));
    return rows.map(({ p, ...r }) => ({ ...p, ...r }));
  }

  private async check(x: z.infer<typeof PaymentIn> & { id?: string }) {
    const inst = x.instalmentId ? (await this.db.select().from(instalments).where(eq(instalments.id, x.instalmentId)))[0] ?? null : null;
    const all = await this.db.select().from(payments);
    fail(checkPayment(x, inst, all));
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body({ schema: PaymentIn }) b: z.infer<typeof PaymentIn>) {
    await this.check(b);
    const [p] = await this.db.insert(payments).values({ ...b, status: 'RECORDED', createdBy: u.id }).returning();
    await this.audit.log(u, 'create', 'payment', p.id, `${p.direction} ${p.amount} ${p.reference}`);
    return p;
  }

  /** Only a recorded payment can still be edited. */
  @Patch(':id')
  async edit(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body({ schema: PaymentIn.partial() }) b: Partial<z.infer<typeof PaymentIn>>) {
    const [cur] = await this.db.select().from(payments).where(eq(payments.id, id));
    if (!cur) throw notFound();
    fail(checkPaymentEdit(cur));
    await this.check({ ...cur, ...b, id } as z.infer<typeof PaymentIn> & { id: string });
    const [p] = await this.db.update(payments).set(b).where(eq(payments.id, id)).returning();
    await this.audit.log(u, 'update', 'payment', id, p.reference, b);
    return p;
  }

  /** Confirm, reconcile or reverse. A reversal keeps the original record and needs a reason. */
  @Post(':id/status')
  @HttpCode(200)
  async status(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body({ schema: StatusIn }) b: z.infer<typeof StatusIn>) {
    const [cur] = await this.db.select().from(payments).where(eq(payments.id, id));
    if (!cur) throw notFound();
    if (!PAYMENT_FLOW[cur.status].includes(b.status)) fail('badTransition');
    if (b.status === 'REVERSED') fail(checkReversal(b.reason));
    const [p] = await this.db.update(payments).set(
      b.status === 'REVERSED' ? { status: 'REVERSED', reversalReason: b.reason!.trim(), reversedAt: new Date() } : { status: b.status },
    ).where(eq(payments.id, id)).returning();
    await this.audit.log(u, `status:${b.status}`, 'payment', id, `${p.reference}${b.reason ? ' · ' + b.reason : ''}`);
    return p;
  }
}

const ExpenseIn = z.object({
  projectId: z.uuid(),
  category: z.enum(['STAFF', 'INFRASTRUCTURE', 'THIRD_PARTY', 'TOOLS', 'OTHER']),
  description: z.string().trim().min(2).max(300),
  payee: z.string().trim().max(160).nullish(),
  teamMemberId: z.uuid().nullish(),
  amount: Money,
  date: DayStr,
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
});

const TeamPaymentIn = z.object({
  projectId: z.uuid(),
  teamMemberId: z.uuid(),
  amount: Money,
  date: DayStr,
  reference: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional(),
  method: z.string().trim().max(40).nullish(),
});

const MemberIn = z.object({
  name: z.string().trim().min(2).max(120),
  specialty: z.string().trim().max(120).nullish(),
  email: z.email().nullish().or(z.literal('')),
  taxId: z.string().trim().max(40).nullish(),
  active: z.boolean().optional(),
});

@Area('costs')
@Controller()
export class CostsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService) {}

  @Get('expenses')
  async list(@Query('projectId') projectId?: string) {
    const rows = await this.db
      .select({ e: expenses, projectName: projects.name, projectCode: projects.code, currency: projects.currency, teamMemberName: teamMembers.name })
      .from(expenses)
      .innerJoin(projects, eq(projects.id, expenses.projectId))
      .leftJoin(teamMembers, eq(teamMembers.id, expenses.teamMemberId))
      .where(projectId ? eq(expenses.projectId, projectId) : undefined)
      .orderBy(desc(expenses.date));
    return rows.map(({ e, ...r }) => ({ ...e, ...r }));
  }

  @Post('expenses')
  async create(@CurrentUser() u: AuthUser, @Body({ schema: ExpenseIn }) b: z.infer<typeof ExpenseIn>) {
    const [e] = await this.db.insert(expenses).values({ ...b, status: b.status ?? 'APPROVED' }).returning();
    await this.audit.log(u, 'create', 'expense', e.id, `${e.description} ${e.amount}`);
    return e;
  }

  @Patch('expenses/:id')
  async edit(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body({ schema: ExpenseIn.partial() }) b: Partial<z.infer<typeof ExpenseIn>>) {
    const [e] = await this.db.update(expenses).set(b).where(eq(expenses.id, id)).returning();
    if (!e) throw notFound();
    await this.audit.log(u, 'update', 'expense', id, e.description, b);
    return e;
  }

  /** Pays a team member: an approved staff cost and the outgoing payment, together. */
  @Post('team-payments')
  async payTeam(@CurrentUser() u: AuthUser, @Body({ schema: TeamPaymentIn }) b: z.infer<typeof TeamPaymentIn>) {
    const [m] = await this.db.select().from(teamMembers).where(eq(teamMembers.id, b.teamMemberId));
    if (!m) throw notFound();
    const all = await this.db.select().from(payments);
    fail(checkPayment({ projectId: b.projectId, direction: 'OUT', amount: b.amount, withholding: '0', reference: b.reference }, null, all));
    const out = await this.db.transaction(async (tx) => {
      const [e] = await tx.insert(expenses).values({
        projectId: b.projectId, category: 'STAFF', description: b.description || m.name, payee: m.name, teamMemberId: m.id, amount: b.amount, date: b.date, status: 'APPROVED',
      }).returning();
      const [p] = await tx.insert(payments).values({
        projectId: b.projectId, direction: 'OUT', expenseId: e.id, teamMemberId: m.id, amount: b.amount, withholding: '0', date: b.date,
        reference: b.reference, method: b.method ?? null, status: 'CONFIRMED', createdBy: u.id,
      }).returning();
      return { expense: e, payment: p };
    });
    await this.audit.log(u, 'teamPayment', 'payment', out.payment.id, `${m.name} ${b.amount}`);
    return out;
  }

  @Get('team')
  team() {
    return this.db.select().from(teamMembers).orderBy(asc(teamMembers.name));
  }

  @Post('team')
  async addMember(@CurrentUser() u: AuthUser, @Body({ schema: MemberIn }) b: z.infer<typeof MemberIn>) {
    const [m] = await this.db.insert(teamMembers).values({ ...b, email: b.email || null }).returning();
    await this.audit.log(u, 'create', 'teamMember', m.id, m.name);
    return m;
  }

  @Patch('team/:id')
  async editMember(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body({ schema: MemberIn.partial() }) b: Partial<z.infer<typeof MemberIn>>) {
    const [m] = await this.db.update(teamMembers).set({ ...b, ...(b.email !== undefined ? { email: b.email || null } : {}) }).where(eq(teamMembers.id, id)).returning();
    if (!m) throw notFound();
    await this.audit.log(u, 'update', 'teamMember', id, m.name, b);
    return m;
  }
}

@Module({ controllers: [PaymentsController, CostsController] })
export class MoneyModule {}
