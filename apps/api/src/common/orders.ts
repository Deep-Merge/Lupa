import { and, eq, inArray, ne } from 'drizzle-orm';
import { D, committed, orderBalance, orderState } from '@lupa/core';
import { bills, expenses, instalments, orders, payments } from '../db/schema.js';
import type { Db } from './common.js';

type OrderRow = typeof orders.$inferSelect;

/**
 * What each order has settled. Income: gross applied by its non-reversed payments.
 * Expense: its non-reversed costs. Recorded payments count here, so an order is never over-settled.
 */
export async function settledByOrder(db: Pick<Db, 'select'>, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>(ids.map((id) => [id, '0.00']));
  if (!ids.length) return out;
  const [ps, es] = await Promise.all([
    db.select({ orderId: payments.orderId, amount: payments.amount, withholding: payments.withholding, direction: payments.direction }).from(payments).where(and(inArray(payments.orderId, ids), ne(payments.status, 'REVERSED'))),
    db.select({ orderId: expenses.orderId, amount: expenses.amount }).from(expenses).where(and(inArray(expenses.orderId, ids), ne(expenses.status, 'REVERSED'))),
  ]);
  for (const p of ps) if (p.orderId && p.direction === 'IN') out.set(p.orderId, D(out.get(p.orderId)!).plus(D(p.amount)).plus(D(p.withholding)).toFixed(2));
  for (const e of es) if (e.orderId) out.set(e.orderId, D(out.get(e.orderId)!).plus(D(e.amount)).toFixed(2));
  return out;
}

/** Orders with settled, balance and derived state. */
export async function withSettlement<T extends OrderRow>(db: Pick<Db, 'select'>, rows: T[]) {
  const settled = await settledByOrder(db, rows.map((o) => o.id));
  return rows.map((o) => {
    const s = settled.get(o.id) ?? '0.00';
    return { ...o, settled: s, balance: orderBalance(o, s), state: orderState(o, s) };
  });
}

/** Bill balance reserved by authorised income orders, leaving one order out. */
export async function billReserved(db: Pick<Db, 'select'>, billId: string, exceptOrderId?: string | null): Promise<string> {
  const os = await db.select().from(orders).where(and(eq(orders.billId, billId), eq(orders.type, 'INCOME')));
  const rows = await withSettlement(db, os);
  return committed(rows, exceptOrderId ?? undefined);
}

/** The active bill of an instalment, if any. */
export async function activeBill(db: Pick<Db, 'select'>, instalmentId: string) {
  const [b] = await db.select().from(bills).where(and(eq(bills.instalmentId, instalmentId), ne(bills.status, 'CANCELLED')));
  return b ?? null;
}

/** A bill's balance counting every non-reversed payment (recorded ones included). */
export async function billOpenBalance(db: Pick<Db, 'select'>, bill: typeof bills.$inferSelect): Promise<string> {
  const [i] = await db.select().from(instalments).where(eq(instalments.id, bill.instalmentId));
  const ps = await db.select().from(payments).where(and(eq(payments.instalmentId, bill.instalmentId), ne(payments.status, 'REVERSED')));
  const used = ps.reduce((a, p) => a.plus(D(p.amount)).plus(D(p.withholding)), D(0));
  return Math.max(0, D(i?.amount ?? bill.amount).minus(used).toNumber()).toFixed(2);
}

/** Paid costs of a project (not reversed), and the balance committed by its other authorised expense orders. */
export async function projectSpend(db: Pick<Db, 'select'>, projectId: string, exceptOrderId?: string) {
  const [es, os] = await Promise.all([
    db.select({ amount: expenses.amount }).from(expenses).where(and(eq(expenses.projectId, projectId), eq(expenses.status, 'PAID'))),
    db.select().from(orders).where(and(eq(orders.projectId, projectId), eq(orders.type, 'EXPENSE'))),
  ]);
  const paid = es.reduce((a, e) => a.plus(D(e.amount)), D(0)).toFixed(2);
  const rows = await withSettlement(db, os);
  return { paid, committed: committed(rows, exceptOrderId) };
}
