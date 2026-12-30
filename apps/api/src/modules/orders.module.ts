import { Body, Controller, ForbiddenException, Get, HttpCode, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, asc, desc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  D, ORDER_FLOW, availableBudget, canApprove, canView, canWrite, checkOrderAction, checkOrderDraft, checkPayment, checkReceipt, checkSettlement, effective, grossApplied,
  isAuthorised, monthlyFlow, nextOrderNumber, orderEditable, sharedEditable, sharedVisible, withholdingTotal, type CompanyScope, type Currency, type OrderAction,
} from '@lupa/core';
import { bills, clients, expenses, instalments, orders, payments, projects, teamMembers, users, vendors } from '../db/schema.js';
import { Area, AuditService, InScope, type AuthUser, type Db, RuleException, fail, inScope, notFound, todayBogota } from '../common/common.js';
import { DayStr, LedgerService, Money, MoneyOpt, patchOf } from '../common/ledger.js';
import { billOpenBalance, billReserved, projectSpend, withSettlement } from '../common/orders.js';

const OrderIn = z.object({
  projectId: z.uuid(),
  type: z.enum(['INCOME', 'EXPENSE']),
  concept: z.string().trim().min(2).max(300),
  counterparty: z.string().trim().max(160).nullish(),
  vendorId: z.uuid().nullish(),
  teamMemberId: z.uuid().nullish(),
  billId: z.uuid().nullish(),
  category: z.enum(['STAFF', 'INFRASTRUCTURE', 'THIRD_PARTY', 'TOOLS', 'OTHER']).nullish(),
  amount: Money,
  requestDate: DayStr.optional(),
  scheduledDate: DayStr.nullish(),
  notes: z.string().max(2000).nullish(),
  /** Send it for approval straight away (otherwise it stays a draft). */
  submit: z.boolean().optional(),
});
type OrderBody = z.infer<typeof OrderIn>;

const ActionIn = z.object({ reason: z.string().max(2000).nullish(), scheduledDate: DayStr.nullish() });

const SettleIn = z.object({
  date: DayStr,
  reference: z.string().trim().min(2).max(80),
  amount: MoneyOpt,
  retefuente: Money.optional(),
  reteica: Money.optional(),
  reteiva: Money.optional(),
  method: z.string().trim().max(40).nullish(),
  notes: z.string().max(1000).nullish(),
});

const requester = alias(users, 'requester');
const decider = alias(users, 'decider');

@Area('orders')
@Controller('orders')
export class OrdersController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService, private readonly ledger: LedgerService) {}

  private async rows(conds: SQL[]) {
    const rs = await this.db
      .select({
        o: orders, companyId: projects.companyId, projectName: projects.name, projectCode: projects.code, currency: projects.currency, clientName: clients.name,
        billNumber: bills.number, vendorName: vendors.name, teamMemberName: teamMembers.name, requestedByName: requester.name, decidedByName: decider.name,
      })
      .from(orders)
      .innerJoin(projects, eq(projects.id, orders.projectId))
      .innerJoin(clients, eq(clients.id, projects.clientId))
      .leftJoin(bills, eq(bills.id, orders.billId))
      .leftJoin(vendors, eq(vendors.id, orders.vendorId))
      .leftJoin(teamMembers, eq(teamMembers.id, orders.teamMemberId))
      .leftJoin(requester, eq(requester.id, orders.requestedBy))
      .leftJoin(decider, eq(decider.id, orders.decidedBy))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(orders.requestDate), desc(orders.number));
    const settled = await withSettlement(this.db, rs.map((r) => r.o));
    return rs.map(({ o, ...r }, i) => ({ ...settled[i], ...r, payee: o.counterparty ?? r.vendorName ?? r.teamMemberName ?? null }));
  }

  @Get()
  async list(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('type') type?: 'INCOME' | 'EXPENSE', @Query('projectId') projectId?: string) {
    const conds: SQL[] = [];
    const company = inScope(projects.companyId, scope);
    if (company) conds.push(company);
    if (type) conds.push(eq(orders.type, type));
    if (projectId) conds.push(eq(orders.projectId, projectId));
    const visible = await this.ledger.visibleProjectIds(u);
    if (visible) conds.push(visible.length ? inArray(orders.projectId, visible) : sql`false`);
    return this.rows(conds);
  }

  private async order(u: AuthUser, scope: CompanyScope, id: string) {
    const [o] = await this.db.select().from(orders).where(eq(orders.id, id));
    if (!o) throw notFound();
    const p = await this.ledger.project(u, scope, o.projectId);
    return { o, p };
  }

  @Get(':id')
  async detail(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string) {
    const { o, p } = await this.order(u, scope, id);
    const [row] = await this.rows([eq(orders.id, id)]);
    const [pays, exps] = await Promise.all([
      this.db.select().from(payments).where(eq(payments.orderId, id)).orderBy(desc(payments.date)),
      this.db.select().from(expenses).where(eq(expenses.orderId, id)).orderBy(desc(expenses.date)),
    ]);
    // What approval would check, so the dialog shows it before anyone clicks.
    let available: string | null = null;
    let billRoom: string | null = null;
    if (o.type === 'EXPENSE') {
      const s = await projectSpend(this.db, o.projectId, o.id);
      available = availableBudget(p.costBudget, s.paid, s.committed);
    } else if (o.billId) {
      const [b] = await this.db.select().from(bills).where(eq(bills.id, o.billId));
      if (b) billRoom = D(await billOpenBalance(this.db, b)).minus(D(await billReserved(this.db, b.id, o.id))).toFixed(2);
    }
    return { ...row, budget: p.costBudget, available, billRoom, payments: canView(u, 'payments') ? pays : [],
      expenses: canView(u, 'costs') ? exps : [], canApprove: canApprove(u.role) && canWrite(u, 'orders') && o.requestedBy !== u.id };
  }

  /** Income orders point at an issued bill of the same project; expense counterparties must be reachable. */
  private async checkLinks(u: AuthUser, scope: CompanyScope, b: Partial<OrderBody>, projectId: string, companyId: string) {
    if (b.billId) {
      const [bill] = await this.db.select().from(bills).where(eq(bills.id, b.billId));
      if (!bill || bill.projectId !== projectId) fail('instalmentOtherProject');
      if (bill!.status === 'DRAFT' || bill!.status === 'CANCELLED') fail('instalmentNotIssued');
    }
    if (b.vendorId) {
      const [v] = await this.db.select().from(vendors).where(eq(vendors.id, b.vendorId));
      if (!v || !sharedVisible(scope, v.companyId) || (v.companyId && v.companyId !== companyId)) throw notFound();
    }
    if (b.teamMemberId) {
      const [m] = await this.db.select().from(teamMembers).where(eq(teamMembers.id, b.teamMemberId));
      if (!m || !sharedVisible(scope, m.companyId) || (m.companyId && m.companyId !== companyId)) throw notFound();
    }
    // Project leads request payments; collections are Finance's.
    if (b.type === 'INCOME' && !canApprove(u.role)) throw new ForbiddenException({ code: 'forbidden' });
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: OrderIn }) b: OrderBody) {
    const p = await this.ledger.project(u, scope, b.projectId);
    const requestDate = b.requestDate ?? todayBogota();
    fail(checkOrderDraft({ ...b, requestDate }));
    await this.checkLinks(u, scope, b, p.id, p.companyId);
    const used = await this.db.select({ number: orders.number }).from(orders).innerJoin(projects, eq(projects.id, orders.projectId)).where(eq(projects.companyId, p.companyId));
    const number = nextOrderNumber(b.type, used.map((x) => x.number));
    const { submit, ...rest } = b;
    const [o] = await this.db.insert(orders).values({
      ...rest, requestDate, number, status: submit ? 'REQUESTED' : 'DRAFT', requestedBy: u.id,
      category: b.type === 'EXPENSE' ? b.category ?? (b.teamMemberId ? 'STAFF' : 'OTHER') : null,
    }).returning();
    await this.audit.log(u, 'create', 'order', o.id, `${o.number} · ${o.concept} · ${o.amount}`, undefined, { companyId: p.companyId });
    return o;
  }

  @Patch(':id')
  async edit(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(OrderIn.omit({ projectId: true, type: true, submit: true })) }) b: Partial<OrderBody>) {
    const { o, p } = await this.order(u, scope, id);
    if (!orderEditable(o.status)) fail('orderLocked');
    if (o.requestedBy !== u.id && !canApprove(u.role)) throw new ForbiddenException({ code: 'forbidden' });
    const next = { ...o, ...b };
    fail(checkOrderDraft(next));
    await this.checkLinks(u, scope, { ...b, type: undefined }, o.projectId, p.companyId);
    const [out] = await this.db.update(orders).set(b).where(eq(orders.id, id)).returning();
    await this.audit.log(u, 'update', 'order', id, out.number, b, { companyId: p.companyId });
    return out;
  }

  /** Request, approve, reject, schedule or cancel the remaining balance. */
  @Post(':id/actions/:action')
  @HttpCode(200)
  async act(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Param('action') action: OrderAction, @Body({ schema: ActionIn }) b: z.infer<typeof ActionIn>) {
    if (!(action in ORDER_FLOW)) throw notFound();
    const { o, p } = await this.order(u, scope, id);
    let available: string | undefined;
    let billRoom: string | undefined;
    if (action === 'approve') {
      if (o.type === 'EXPENSE') {
        const s = await projectSpend(this.db, o.projectId, o.id);
        available = availableBudget(p.costBudget, s.paid, s.committed);
      } else if (o.billId) {
        const [bill] = await this.db.select().from(bills).where(eq(bills.id, o.billId));
        billRoom = D(await billOpenBalance(this.db, bill)).minus(D(await billReserved(this.db, bill.id, o.id))).toFixed(2);
      }
    }
    if (action === 'request' && o.requestedBy !== u.id && !canApprove(u.role)) throw new ForbiddenException({ code: 'forbidden' });
    fail(checkOrderAction(o, action, { userId: u.id, role: u.role, reason: b.reason, scheduledDate: b.scheduledDate ?? o.scheduledDate, available, billRoom }));
    const to = ORDER_FLOW[action].to;
    const patch: Partial<typeof orders.$inferInsert> = { status: to };
    if (action === 'approve' || action === 'reject') Object.assign(patch, { decidedBy: u.id, decidedAt: new Date() });
    if (action === 'reject' || action === 'cancel') patch.reason = b.reason!.trim();
    if (action === 'schedule' || (action === 'approve' && b.scheduledDate)) patch.scheduledDate = b.scheduledDate ?? o.scheduledDate;
    const [out] = await this.db.update(orders).set(patch).where(eq(orders.id, id)).returning();
    await this.audit.log(u, `status:${to}`, 'order', id, `${out.number}${b.reason ? ' · ' + b.reason.trim() : ''}`, undefined, { companyId: p.companyId });
    return out;
  }

  /**
   * Records a collection (income: a confirmed payment on the bill, with its withholdings)
   * or a payout (expense: a paid cost and its outgoing payment), linked to the order.
   */
  @Post(':id/settle')
  async settle(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: SettleIn }) b: z.infer<typeof SettleIn>) {
    const { o, p } = await this.order(u, scope, id);
    if (!canApprove(u.role)) fail('approverRole');
    if (!canWrite(u, 'payments') || (o.type === 'EXPENSE' && !canWrite(u, 'costs'))) fail('forbidden');
    const [row] = await withSettlement(this.db, [o]);
    const w = { retefuente: b.retefuente ?? '0', reteica: b.reteica ?? '0', reteiva: b.reteiva ?? '0' };
    const gross = o.type === 'INCOME' ? grossApplied(b.amount, w) : D(b.amount).toFixed(2);
    const today = todayBogota();
    fail(checkSettlement(o, { gross, date: b.date }, row.balance, today));
    const all = await this.db.select({ p: payments }).from(payments).innerJoin(projects, eq(projects.id, payments.projectId)).where(eq(projects.companyId, p.companyId)).then((r) => r.map((x) => x.p));
    if (o.type === 'INCOME') {
      const [bill] = await this.db.select().from(bills).where(eq(bills.id, o.billId!));
      const [inst] = await this.db.select().from(instalments).where(eq(instalments.id, bill.instalmentId));
      if (!inst.issueDate) throw new RuleException('instalmentNotIssued');
      const withholding = withholdingTotal(w);
      fail(checkPayment({ projectId: p.id, direction: 'IN', instalmentId: inst.id, amount: b.amount, withholding, reference: b.reference }, inst, all));
      fail(checkReceipt({ amount: b.amount, date: b.date, ...w }, { issueDate: inst.issueDate, balance: await billOpenBalance(this.db, bill), reservedByOthers: await billReserved(this.db, bill.id, o.id) }, today));
      const [pay] = await this.db.insert(payments).values({
        projectId: p.id, direction: 'IN', instalmentId: inst.id, orderId: o.id, amount: b.amount, ...w, withholding, date: b.date, reference: b.reference,
        method: b.method ?? null, notes: b.notes ?? null, status: 'CONFIRMED', createdBy: u.id,
      }).returning();
      await this.audit.log(u, 'settle', 'order', o.id, `${o.number} · ${b.reference} · ${gross}`, undefined, { companyId: p.companyId });
      return pay;
    }
    fail(checkPayment({ projectId: p.id, direction: 'OUT', amount: b.amount, withholding: '0', reference: b.reference }, null, all));
    const payee = o.counterparty ?? (o.vendorId ? (await this.db.select({ n: vendors.name }).from(vendors).where(eq(vendors.id, o.vendorId)))[0]?.n : null)
      ?? (o.teamMemberId ? (await this.db.select({ n: teamMembers.name }).from(teamMembers).where(eq(teamMembers.id, o.teamMemberId)))[0]?.n : null) ?? null;
    const out = await this.db.transaction(async (tx) => {
      const [e] = await tx.insert(expenses).values({
        projectId: p.id, category: o.category ?? 'OTHER', description: o.concept, payee, vendorId: o.vendorId, teamMemberId: o.teamMemberId, orderId: o.id,
        amount: b.amount, date: b.date, reference: b.reference, notes: b.notes ?? null, status: 'PAID',
      }).returning();
      await tx.insert(payments).values({
        projectId: p.id, direction: 'OUT', expenseId: e.id, orderId: o.id, teamMemberId: o.teamMemberId, amount: b.amount, withholding: '0', date: b.date,
        reference: b.reference, method: b.method ?? null, status: 'CONFIRMED', createdBy: u.id,
      });
      await this.audit.log(u, 'settle', 'order', o.id, `${o.number} · ${b.reference} · ${b.amount}`, undefined, { companyId: p.companyId, tx });
      return e;
    });
    return out;
  }
}

/* ───────── Vendors ───────── */

const VendorIn = z.object({
  companyId: z.uuid().nullish(),
  name: z.string().trim().min(2).max(160),
  taxId: z.string().trim().max(40).nullish(),
  category: z.string().trim().max(80).nullish(),
  contact: z.string().trim().max(120).nullish(),
  email: z.email().nullish().or(z.literal('')),
  phone: z.string().trim().max(40).nullish(),
  paymentTerms: z.string().trim().max(120).nullish(),
  active: z.boolean().optional(),
});

@Area('costs')
@Controller('vendors')
export class VendorsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService) {}

  /** Vendors of the companies in scope plus the shared ones, with what was paid to each per currency. */
  @Get()
  async list(@InScope() scope: CompanyScope) {
    const rows = (await this.db.select().from(vendors).orderBy(asc(vendors.name))).filter((v) => sharedVisible(scope, v.companyId));
    const paid = await this.db.select({ vendorId: expenses.vendorId, currency: projects.currency, total: sql<string>`sum(${expenses.amount})` })
      .from(expenses).innerJoin(projects, eq(projects.id, expenses.projectId))
      .where(and(eq(expenses.status, 'PAID'), inScope(projects.companyId, scope))).groupBy(expenses.vendorId, projects.currency);
    const of = (id: string, c: Currency) => paid.find((x) => x.vendorId === id && x.currency === c)?.total ?? '0';
    return rows.map((v) => ({ ...v, paidCop: D(of(v.id, 'COP')).toFixed(2), paidUsd: D(of(v.id, 'USD')).toFixed(2) }));
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: VendorIn }) b: z.infer<typeof VendorIn>) {
    const companyId = u.companyId ?? b.companyId ?? (scope?.length === 1 ? scope[0] : null);
    if (u.companyId && b.companyId && b.companyId !== u.companyId) throw new ForbiddenException({ code: 'companyOutOfScope' });
    const [v] = await this.db.insert(vendors).values({ ...b, companyId, email: b.email || null }).returning();
    await this.audit.log(u, 'create', 'vendor', v.id, v.name, undefined, { companyId });
    return v;
  }

  @Patch(':id')
  async edit(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(VendorIn) }) b: Partial<z.infer<typeof VendorIn>>) {
    const [cur] = await this.db.select().from(vendors).where(eq(vendors.id, id));
    if (!cur || !sharedVisible(scope, cur.companyId)) throw notFound();
    if (!sharedEditable(u.companyId, cur.companyId)) throw new ForbiddenException({ code: 'companyOutOfScope' });
    const [v] = await this.db.update(vendors).set({ ...b, ...(b.email !== undefined ? { email: b.email || null } : {}) }).where(eq(vendors.id, id)).returning();
    await this.audit.log(u, 'update', 'vendor', id, v.name, b, { companyId: v.companyId });
    return v;
  }
}

/* ───────── Treasury ───────── */

@Area('treasury')
@Controller('treasury')
export class TreasuryController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly ledger: LedgerService) {}

  /**
   * Actual cash flows (effective payments only, no withholdings) and the schedule of authorised orders.
   * There is no opening balance or bank statement: this is flow, not a bank balance.
   */
  @Get()
  async get(@InScope() scope: CompanyScope, @Query('currency') currency: Currency = 'COP', @Query('cutoff') cutoffQ?: string, @Query('months') monthsQ?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const l = await this.ledger.load({ currency, companies: scope });
    const eff = l.payments.filter((p) => effective(p, cutoff));
    const incoming = eff.filter((p) => p.direction === 'IN').reduce((a, p) => a.plus(D(p.amount)), D(0));
    const outgoing = eff.filter((p) => p.direction === 'OUT').reduce((a, p) => a.plus(D(p.amount)), D(0));
    const ids = l.projectRows.map((p) => p.id);
    const os = ids.length ? await this.db.select().from(orders).where(and(inArray(orders.projectId, ids), ne(orders.status, 'DRAFT'))) : [];
    const rows = (await withSettlement(this.db, os)).filter((o) => isAuthorised(o.status) && D(o.balance).gt(0));
    const name = (id: string) => l.projectRows.find((p) => p.id === id);
    const inc = rows.filter((o) => o.type === 'INCOME').reduce((a, o) => a.plus(D(o.balance)), D(0));
    const exp = rows.filter((o) => o.type === 'EXPENSE').reduce((a, o) => a.plus(D(o.balance)), D(0));
    const months = Math.min(24, Math.max(3, Number(monthsQ) || 12));
    return {
      currency, cutoff,
      kpis: { incoming: incoming.toFixed(2), outgoing: outgoing.toFixed(2), net: incoming.minus(outgoing).toFixed(2), forecast: inc.minus(exp).toFixed(2) },
      schedule: { income: inc.toFixed(2), expense: exp.toFixed(2), net: inc.minus(exp).toFixed(2) },
      flow: monthlyFlow(l, cutoff, months),
      calendar: rows
        .map((o) => ({ id: o.id, number: o.number, type: o.type, concept: o.concept, projectId: o.projectId, projectName: name(o.projectId)?.name ?? '', companyId: name(o.projectId)?.companyId ?? null, date: o.scheduledDate ?? o.requestDate, balance: o.balance, state: o.state }))
        .sort((a, b) => a.date.localeCompare(b.date)),
    };
  }
}

@Module({ controllers: [OrdersController, VendorsController, TreasuryController] })
export class OrdersModule {}
