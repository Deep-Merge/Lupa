import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, asc, desc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm';
import { ForbiddenException } from '@nestjs/common';
import { z } from 'zod';
import {
  D, PAYMENT_FLOW, canWrite, checkPayment, checkPaymentEdit, checkReceipt, checkReversalOf, checkSettlement, grossApplied, sharedEditable, sharedVisible, withholdingTotal, type CompanyScope, type Payment,
} from '@lupa/core';
import { bills, clients, expenses, instalments, orders, payments, projects, teamMembers, vendors } from '../db/schema.js';
import { Area, AuditService, InScope, type AuthUser, type Db, RuleException, fail, inScope, notFound, todayBogota } from '../common/common.js';
import { DayStr, LedgerService, Money, MoneyOpt, patchOf } from '../common/ledger.js';
import { activeBill, billReserved, projectSpend, withSettlement } from '../common/orders.js';

const PaymentIn = z.object({
  projectId: z.uuid(),
  direction: z.enum(['IN', 'OUT']).default('IN'),
  instalmentId: z.uuid().nullish(),
  teamMemberId: z.uuid().nullish(),
  /** Income order this collection settles; required when orders reserve the bill's balance. */
  orderId: z.uuid().nullish(),
  /** Cash received in bank; may be 0 when withholdings alone settle the bill. */
  amount: MoneyOpt,
  /** Legacy single withholding; the three below take precedence. */
  withholding: Money.optional(),
  retefuente: Money.optional(),
  reteica: Money.optional(),
  reteiva: Money.optional(),
  date: DayStr,
  reference: z.string().trim().min(2).max(80),
  method: z.string().trim().max(40).nullish(),
  notes: z.string().max(1000).nullish(),
  /** Record it already confirmed (the form's "Confirmado"). */
  confirmed: z.boolean().optional(),
});
type PaymentBody = z.infer<typeof PaymentIn>;

/** Splits the body into the three withholdings plus their total. */
function withholdings(b: Partial<PaymentBody>, cur?: typeof payments.$inferSelect) {
  const three = b.retefuente !== undefined || b.reteica !== undefined || b.reteiva !== undefined;
  const w = three || !b.withholding
    ? { retefuente: b.retefuente ?? cur?.retefuente ?? '0', reteica: b.reteica ?? cur?.reteica ?? '0', reteiva: b.reteiva ?? cur?.reteiva ?? '0' }
    : { retefuente: b.withholding, reteica: '0', reteiva: '0' };
  return { ...w, withholding: withholdingTotal(w) };
}

const StatusIn = z.object({
  status: z.enum(['CONFIRMED', 'RECONCILED', 'REVERSED']),
  reason: z.string().max(500).optional(),
  /** Reversal date: between the payment and today. Defaults to today. */
  date: DayStr.optional(),
});

/** Payments of one company: references are unique per company, not across the group. */
async function companyPayments(db: Db, companyId: string) {
  const rows = await db.select({ p: payments }).from(payments).innerJoin(projects, eq(projects.id, payments.projectId)).where(eq(projects.companyId, companyId));
  return rows.map((r) => r.p);
}

@Area('payments')
@Controller('payments')
export class PaymentsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService, private readonly ledger: LedgerService) {}

  @Get()
  async list(@InScope() scope: CompanyScope, @Query('direction') direction?: 'IN' | 'OUT', @Query('status') status?: Payment['status'], @Query('projectId') projectId?: string) {
    const conds: SQL[] = [];
    const company = inScope(projects.companyId, scope);
    if (company) conds.push(company);
    if (direction) conds.push(eq(payments.direction, direction));
    if (status) conds.push(eq(payments.status, status));
    if (projectId) conds.push(eq(payments.projectId, projectId));
    const rows = await this.db
      .select({ p: payments, companyId: projects.companyId, projectName: projects.name, projectCode: projects.code, currency: projects.currency, clientName: clients.name, instalmentName: instalments.name, teamMemberName: teamMembers.name, orderNumber: orders.number })
      .from(payments)
      .innerJoin(projects, eq(projects.id, payments.projectId))
      .innerJoin(clients, eq(clients.id, projects.clientId))
      .leftJoin(instalments, eq(instalments.id, payments.instalmentId))
      .leftJoin(teamMembers, eq(teamMembers.id, payments.teamMemberId))
      .leftJoin(orders, eq(orders.id, payments.orderId))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(payments.date), desc(payments.createdAt));
    const insIds = [...new Set(rows.map((r) => r.p.instalmentId).filter((x): x is string => !!x))];
    const bs = insIds.length ? await this.db.select({ id: bills.id, instalmentId: bills.instalmentId, number: bills.number }).from(bills).where(and(inArray(bills.instalmentId, insIds), ne(bills.status, 'CANCELLED'))) : [];
    return rows.map(({ p, ...r }) => {
      const b = bs.find((x) => x.instalmentId === p.instalmentId);
      return { ...p, ...r, billId: b?.id ?? null, billNumber: b?.number ?? null };
    });
  }

  /**
   * The ledger rules (reference unique per company, no overpayment counting recorded payments too)
   * and, for income against a bill, the dates: on or after the bill's issue date and not after today.
   */
  private async check(x: Omit<PaymentBody, 'withholding'> & { withholding: string; id?: string }, companyId: string) {
    const inst = x.instalmentId ? (await this.db.select().from(instalments).where(eq(instalments.id, x.instalmentId)))[0] ?? null : null;
    const all = await companyPayments(this.db, companyId);
    fail(checkPayment(x, inst, all));
    if (inst && x.direction !== 'OUT') {
      if (!inst.issueDate) throw new RuleException('instalmentNotIssued');
      const others = all.filter((p) => p.id !== x.id && p.instalmentId === inst.id && p.status !== 'REVERSED');
      const bal = D(inst.amount).minus(others.reduce((a, p) => a.plus(D(p.amount)).plus(D(p.withholding)), D(0))).toFixed(2);
      const bill = await activeBill(this.db, inst.id);
      const reserved = bill ? await billReserved(this.db, bill.id, x.orderId) : '0';
      const receipt = { amount: x.amount, date: x.date, retefuente: x.retefuente ?? '0', reteica: x.reteica ?? '0', reteiva: x.reteiva ?? '0' };
      if (x.orderId) {
        // A collection on an income order: same bill, authorised, and within the order's balance.
        const [o] = await this.db.select().from(orders).where(eq(orders.id, x.orderId));
        if (!o || o.type !== 'INCOME' || !bill || o.billId !== bill.id) fail('orderOtherBill');
        const [row] = await withSettlement(this.db, [o!]);
        const own = x.id ? (await this.db.select().from(payments).where(eq(payments.id, x.id)))[0] : null;
        const balance = D(row.balance).plus(own && own.orderId === o!.id ? D(own.amount).plus(D(own.withholding)) : 0).toFixed(2);
        fail(checkSettlement(o!, { gross: grossApplied(x.amount, receipt), date: x.date }, balance, todayBogota()));
      }
      const rule = checkReceipt(receipt, { issueDate: inst.issueDate, balance: bal, reservedByOthers: reserved }, todayBogota());
      // The room exists but orders reserve it: the payment must be linked to the order.
      if (rule === 'overpayment' && !x.orderId && D(grossApplied(x.amount, receipt)).lte(D(bal))) fail('reservedByOrder');
      fail(rule);
    }
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: PaymentIn }) b: PaymentBody) {
    const pr = await this.ledger.project(u, scope, b.projectId);
    const w = b.direction === 'OUT' ? { retefuente: '0', reteica: '0', reteiva: '0', withholding: '0' } : withholdings(b);
    const { confirmed, ...rest } = b;
    await this.check({ ...rest, ...w }, pr.companyId);
    const [p] = await this.db.insert(payments).values({ ...rest, ...w, status: confirmed ? 'CONFIRMED' : 'RECORDED', createdBy: u.id }).returning();
    await this.audit.log(u, 'create', 'payment', p.id, `${p.direction} ${p.amount} ${p.reference}`, undefined, { companyId: pr.companyId });
    return p;
  }

  private async payment(u: AuthUser, scope: CompanyScope, id: string) {
    const [cur] = await this.db.select().from(payments).where(eq(payments.id, id));
    if (!cur) throw notFound();
    return { cur, pr: await this.ledger.project(u, scope, cur.projectId) };
  }

  /** Only a recorded payment can still be edited. */
  @Patch(':id')
  async edit(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(PaymentIn) }) b: Partial<PaymentBody>) {
    const { cur, pr } = await this.payment(u, scope, id);
    fail(checkPaymentEdit(cur));
    if (b.projectId && b.projectId !== cur.projectId) {
      const next = await this.ledger.project(u, scope, b.projectId);
      if (next.companyId !== pr.companyId) fail('companyLocked');
    }
    const { confirmed, ...rest } = b;
    const w = withholdings(rest, cur);
    await this.check({ ...cur, ...rest, ...w, id } as Omit<PaymentBody, 'withholding'> & { withholding: string; id: string }, pr.companyId);
    const [p] = await this.db.update(payments).set({ ...rest, ...w, ...(confirmed ? { status: 'CONFIRMED' as const } : {}) }).where(eq(payments.id, id)).returning();
    await this.audit.log(u, 'update', 'payment', id, p.reference, b, { companyId: pr.companyId });
    return p;
  }

  /** Confirm, reconcile or reverse. A reversal keeps the original record and needs a reason. */
  @Post(':id/status')
  @HttpCode(200)
  async status(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: StatusIn }) b: z.infer<typeof StatusIn>) {
    const { cur, pr } = await this.payment(u, scope, id);
    if (!PAYMENT_FLOW[cur.status].includes(b.status)) fail('badTransition');
    const today = todayBogota();
    const reversalDate = b.date ?? today;
    if (b.status === 'REVERSED') fail(checkReversalOf(cur, b.reason, reversalDate, today));
    // The original is kept: its status before the reversal and the reversal date say until when it counted.
    const [p] = await this.db.update(payments).set(
      b.status === 'REVERSED' ? { status: 'REVERSED', originalStatus: cur.status, reversalDate, reversalReason: b.reason!.trim(), reversedAt: new Date() } : { status: b.status },
    ).where(eq(payments.id, id)).returning();
    await this.audit.log(u, `status:${b.status}`, 'payment', id, `${p.reference}${b.reason ? ' · ' + b.reason : ''}`, undefined, { companyId: pr.companyId });
    return p;
  }
}

const ExpenseIn = z.object({
  projectId: z.uuid(),
  category: z.enum(['STAFF', 'INFRASTRUCTURE', 'THIRD_PARTY', 'TOOLS', 'OTHER']),
  description: z.string().trim().min(2).max(300),
  payee: z.string().trim().max(160).nullish(),
  teamMemberId: z.uuid().nullish(),
  vendorId: z.uuid().nullish(),
  amount: Money,
  date: DayStr,
  /** Paid costs need a reference: their outgoing payment is recorded with them. */
  status: z.enum(['PENDING', 'PAID']).optional(),
  reference: z.string().trim().max(80).nullish(),
  notes: z.string().max(1000).nullish(),
  method: z.string().trim().max(40).nullish(),
});
type ExpenseBody = z.infer<typeof ExpenseIn>;

const ReverseIn = z.object({ reason: z.string().max(500), date: DayStr.optional() });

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
  /** null = shared by the whole group. */
  companyId: z.uuid().nullish(),
  name: z.string().trim().min(2).max(120),
  specialty: z.string().trim().max(120).nullish(),
  engagement: z.enum(['CONTRACTOR', 'EMPLOYEE', 'VENDOR', 'OTHER']).optional(),
  email: z.email().nullish().or(z.literal('')),
  taxId: z.string().trim().max(40).nullish(),
  active: z.boolean().optional(),
});

@Area('costs')
@Controller()
export class CostsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService, private readonly ledger: LedgerService) {}

  @Get('expenses')
  async list(@InScope() scope: CompanyScope, @Query('projectId') projectId?: string) {
    const rows = await this.db
      .select({ e: expenses, companyId: projects.companyId, projectName: projects.name, projectCode: projects.code, currency: projects.currency, teamMemberName: teamMembers.name, vendorName: vendors.name, orderNumber: orders.number })
      .from(expenses)
      .innerJoin(projects, eq(projects.id, expenses.projectId))
      .leftJoin(teamMembers, eq(teamMembers.id, expenses.teamMemberId))
      .leftJoin(vendors, eq(vendors.id, expenses.vendorId))
      .leftJoin(orders, eq(orders.id, expenses.orderId))
      .where(and(projectId ? eq(expenses.projectId, projectId) : undefined, inScope(projects.companyId, scope)))
      .orderBy(desc(expenses.date));
    return rows.map(({ e, ...r }) => ({ ...e, ...r }));
  }

  /** KPIs: costs paid, budget, available (budget − paid − committed orders) and team size, in one currency. */
  @Get('costs/summary')
  async summary(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('currency') currency: 'COP' | 'USD' = 'COP') {
    const ps = await this.db.select().from(projects).where(and(eq(projects.currency, currency), inScope(projects.companyId, scope)));
    const visible = await this.ledger.visibleProjectIds(u);
    const mine = ps.filter((p) => !visible || visible.includes(p.id));
    let paid = D(0), committedSum = D(0);
    for (const p of mine) {
      const x = await projectSpend(this.db, p.id);
      paid = paid.plus(D(x.paid));
      committedSum = committedSum.plus(D(x.committed));
    }
    const budget = mine.reduce((a, p) => a.plus(D(p.costBudget)), D(0));
    const team = (await this.db.select({ id: teamMembers.id, companyId: teamMembers.companyId, active: teamMembers.active }).from(teamMembers)).filter((m) => m.active && sharedVisible(scope, m.companyId)).length;
    return { currency, paid: paid.toFixed(2), budget: budget.toFixed(2), committed: committedSum.toFixed(2), available: budget.minus(paid).minus(committedSum).toFixed(2), team };
  }

  /** A paid cost always carries its outgoing payment, so costs paid and treasury agree. */
  private async payOut(tx: Pick<Db, 'insert'>, u: AuthUser, e: typeof expenses.$inferSelect, method?: string | null) {
    if (!canWrite(u, 'payments')) fail('forbidden');
    await tx.insert(payments).values({
      projectId: e.projectId, direction: 'OUT', expenseId: e.id, orderId: e.orderId, teamMemberId: e.teamMemberId, amount: e.amount, withholding: '0',
      date: e.date, reference: e.reference!, method: method ?? null, status: 'CONFIRMED', createdBy: u.id,
    });
  }

  private async checkPaid(b: { projectId: string; amount: string; reference?: string | null; status?: string }, companyId: string, selfExpenseId?: string) {
    if (b.status !== 'PAID') return;
    if (!b.reference || b.reference.trim().length < 2) fail('referenceRequired');
    const all = (await companyPayments(this.db, companyId)).filter((p) => !selfExpenseId || p.expenseId !== selfExpenseId);
    fail(checkPayment({ projectId: b.projectId, direction: 'OUT', amount: b.amount, withholding: '0', reference: b.reference! }, null, all));
  }

  @Post('expenses')
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: ExpenseIn }) b: ExpenseBody) {
    const pr = await this.ledger.project(u, scope, b.projectId);
    if (b.teamMemberId) await this.member(scope, b.teamMemberId, pr.companyId);
    if (b.vendorId) await this.vendor(scope, b.vendorId, pr.companyId);
    const status = b.status ?? 'PAID';
    await this.checkPaid({ ...b, status }, pr.companyId);
    const { method, ...rest } = b;
    const e = await this.db.transaction(async (tx) => {
      const [x] = await tx.insert(expenses).values({ ...rest, status }).returning();
      if (status === 'PAID') await this.payOut(tx, u, x, method);
      await this.audit.log(u, 'create', 'expense', x.id, `${x.description} ${x.amount}`, undefined, { companyId: pr.companyId, tx });
      return x;
    });
    return e;
  }

  /** A pending cost edits freely and can be paid; a paid one is corrected with a reversal. */
  @Patch('expenses/:id')
  async edit(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(ExpenseIn) }) b: Partial<ExpenseBody>) {
    const [cur] = await this.db.select().from(expenses).where(eq(expenses.id, id));
    if (!cur) throw notFound();
    const pr = await this.ledger.project(u, scope, cur.projectId);
    const money = ['amount', 'date', 'projectId', 'reference'] as const;
    if (cur.status !== 'PENDING' && money.some((k) => b[k] !== undefined && String(b[k]) !== String(cur[k] ?? ''))) fail('expenseLocked');
    if (cur.status === 'REVERSED') fail('expenseLocked');
    if (b.projectId && b.projectId !== cur.projectId && (await this.ledger.project(u, scope, b.projectId)).companyId !== pr.companyId) fail('companyLocked');
    if (b.teamMemberId) await this.member(scope, b.teamMemberId, pr.companyId);
    if (b.vendorId) await this.vendor(scope, b.vendorId, pr.companyId);
    const paying = cur.status === 'PENDING' && b.status === 'PAID';
    if (paying) await this.checkPaid({ ...cur, ...b, status: 'PAID' } as { projectId: string; amount: string; reference: string; status: string }, pr.companyId, id);
    const { method, ...rest } = b;
    const e = await this.db.transaction(async (tx) => {
      const [x] = await tx.update(expenses).set(rest).where(eq(expenses.id, id)).returning();
      if (paying) await this.payOut(tx, u, x, method);
      await this.audit.log(u, paying ? 'status:PAID' : 'update', 'expense', id, x.description, b, { companyId: pr.companyId, tx });
      return x;
    });
    return e;
  }

  /** Reverses a paid cost with a reason and a date; its outgoing payment is reversed on the same date. */
  @Post('expenses/:id/reverse')
  @HttpCode(200)
  async reverse(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: ReverseIn }) b: z.infer<typeof ReverseIn>) {
    if (!canWrite(u, 'payments')) fail('forbidden');
    const [cur] = await this.db.select().from(expenses).where(eq(expenses.id, id));
    if (!cur) throw notFound();
    const pr = await this.ledger.project(u, scope, cur.projectId);
    if (cur.status !== 'PAID') fail('badTransition');
    const today = todayBogota();
    const date = b.date ?? today;
    fail(checkReversalOf(cur, b.reason, date, today));
    const e = await this.db.transaction(async (tx) => {
      const [x] = await tx.update(expenses).set({ status: 'REVERSED', reversalDate: date, reversalReason: b.reason.trim() }).where(eq(expenses.id, id)).returning();
      const ps = await tx.select().from(payments).where(and(eq(payments.expenseId, id), ne(payments.status, 'REVERSED')));
      for (const p of ps) {
        await tx.update(payments).set({ status: 'REVERSED', originalStatus: p.status, reversalDate: date, reversalReason: b.reason.trim(), reversedAt: new Date() }).where(eq(payments.id, p.id));
      }
      await this.audit.log(u, 'status:REVERSED', 'expense', id, `${x.description} · ${b.reason.trim()}`, undefined, { companyId: pr.companyId, tx });
      return x;
    });
    return e;
  }

  /** Pending costs can be deleted; paid ones are reversed instead. */
  @Delete('expenses/:id')
  @HttpCode(204)
  async remove(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string) {
    const [cur] = await this.db.select().from(expenses).where(eq(expenses.id, id));
    if (!cur) throw notFound();
    const pr = await this.ledger.project(u, scope, cur.projectId);
    if (cur.status !== 'PENDING') fail('expenseLocked');
    await this.db.delete(expenses).where(eq(expenses.id, id));
    await this.audit.log(u, 'delete', 'expense', id, cur.description, undefined, { companyId: pr.companyId });
  }

  private async vendor(scope: CompanyScope, id: string, companyId: string) {
    const [v] = await this.db.select().from(vendors).where(eq(vendors.id, id));
    if (!v || !sharedVisible(scope, v.companyId)) throw notFound();
    if (v.companyId && v.companyId !== companyId) fail('userOtherCompany');
    return v;
  }

  /** A team member visible in scope who can work for this company (group-wide or the same company). */
  private async member(scope: CompanyScope, id: string, companyId: string) {
    const [m] = await this.db.select().from(teamMembers).where(eq(teamMembers.id, id));
    if (!m || !sharedVisible(scope, m.companyId)) throw notFound();
    if (m.companyId && m.companyId !== companyId) fail('userOtherCompany');
    return m;
  }

  /** Pays a team member: an approved staff cost and the outgoing payment, together. */
  @Post('team-payments')
  async payTeam(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: TeamPaymentIn }) b: z.infer<typeof TeamPaymentIn>) {
    if (!canWrite(u, 'payments')) fail('forbidden');
    const pr = await this.ledger.project(u, scope, b.projectId);
    const m = await this.member(scope, b.teamMemberId, pr.companyId);
    fail(checkPayment({ projectId: b.projectId, direction: 'OUT', amount: b.amount, withholding: '0', reference: b.reference }, null, await companyPayments(this.db, pr.companyId)));
    const out = await this.db.transaction(async (tx) => {
      const [e] = await tx.insert(expenses).values({
        projectId: b.projectId, category: 'STAFF', description: b.description || m.name, payee: m.name, teamMemberId: m.id, amount: b.amount, date: b.date, reference: b.reference, status: 'PAID',
      }).returning();
      const [p] = await tx.insert(payments).values({
        projectId: b.projectId, direction: 'OUT', expenseId: e.id, teamMemberId: m.id, amount: b.amount, withholding: '0', date: b.date,
        reference: b.reference, method: b.method ?? null, status: 'CONFIRMED', createdBy: u.id,
      }).returning();
      await this.audit.log(u, 'teamPayment', 'payment', p.id, `${m.name} ${b.amount}`, undefined, { companyId: pr.companyId, tx });
      return { expense: e, payment: p };
    });
    return out;
  }

  /** People of the companies in scope, plus the ones shared by the whole group. */
  /** People of the companies in scope, plus the shared ones, with what was paid to each per currency. */
  @Get('team')
  async team(@InScope() scope: CompanyScope) {
    const rows = (await this.db.select().from(teamMembers).orderBy(asc(teamMembers.name))).filter((m) => sharedVisible(scope, m.companyId));
    const paid = await this.db.select({ id: payments.teamMemberId, currency: projects.currency, total: sql<string>`sum(${payments.amount})` })
      .from(payments).innerJoin(projects, eq(projects.id, payments.projectId))
      .where(and(eq(payments.direction, 'OUT'), ne(payments.status, 'REVERSED'), inScope(projects.companyId, scope))).groupBy(payments.teamMemberId, projects.currency);
    const of = (id: string, c: 'COP' | 'USD') => D(paid.find((x) => x.id === id && x.currency === c)?.total ?? '0').toFixed(2);
    return rows.map((m) => ({ ...m, paidCop: of(m.id, 'COP'), paidUsd: of(m.id, 'USD') }));
  }

  @Post('team')
  async addMember(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: MemberIn }) b: z.infer<typeof MemberIn>) {
    // A company-bound user adds people to their company; a group-wide user picks one, or the whole group.
    const companyId = u.companyId ?? b.companyId ?? (scope?.length === 1 ? scope[0] : null);
    if (u.companyId && b.companyId && b.companyId !== u.companyId) throw new ForbiddenException({ code: 'companyOutOfScope' });
    const [m] = await this.db.insert(teamMembers).values({ ...b, companyId, email: b.email || null }).returning();
    await this.audit.log(u, 'create', 'teamMember', m.id, m.name, undefined, { companyId });
    return m;
  }

  @Patch('team/:id')
  async editMember(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(MemberIn) }) b: Partial<z.infer<typeof MemberIn>>) {
    const [cur] = await this.db.select().from(teamMembers).where(eq(teamMembers.id, id));
    if (!cur || !sharedVisible(scope, cur.companyId)) throw notFound();
    if (!sharedEditable(u.companyId, cur.companyId)) throw new ForbiddenException({ code: 'companyOutOfScope' });
    if (u.companyId && b.companyId !== undefined && b.companyId !== u.companyId) throw new ForbiddenException({ code: 'companyOutOfScope' });
    const [m] = await this.db.update(teamMembers).set({ ...b, ...(b.email !== undefined ? { email: b.email || null } : {}) }).where(eq(teamMembers.id, id)).returning();
    await this.audit.log(u, 'update', 'teamMember', id, m.name, b, { companyId: m.companyId });
    return m;
  }
}

@Module({ controllers: [PaymentsController, CostsController] })
export class MoneyModule {}
