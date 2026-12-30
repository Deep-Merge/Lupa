import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  balance, credits, inCompany, instalmentState, projectReach, seesMoney, type CompanyScope, type Currency, type Day, type Ledger,
} from '@lupa/core';
import { expenses, instalments, payments, projectMembers, projects } from '../db/schema.js';
import { type AuthUser, type Db, inScope, notFound } from './common.js';

/* Shared request shapes */
export const Money = z.string().trim().regex(/^\d{1,16}(\.\d{1,2})?$/, 'money');
export const MoneyOpt = Money.optional().default('0');
export const DayStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date');
export const Uuid = z.uuid();
export const Cur = z.enum(['COP', 'USD']);

export interface Scope {
  currency?: Currency;
  clientId?: string;
  projectIds?: string[];
  /** Company scope of the request (null = all companies). */
  companies?: CompanyScope;
}

/** Loads the rows the money rules need, as plain values the core understands. */
@Injectable()
export class LedgerService {
  constructor(@InjectDrizzle() private readonly db: Db) {}

  /** Project ids the user may see: everything, or only the projects a lead or collaborator is assigned to. */
  async visibleProjectIds(user: AuthUser): Promise<string[] | null> {
    if (projectReach(user.role) === 'all') return null;
    // Removed team members keep their history but lose access.
    const rows = await this.db.select({ id: projectMembers.projectId }).from(projectMembers).where(and(eq(projectMembers.userId, user.id), eq(projectMembers.active, true)));
    const lead = await this.db.select({ id: projects.id }).from(projects).where(eq(projects.leadId, user.id));
    return [...new Set([...rows, ...lead].map((r) => r.id))];
  }

  /**
   * The project, if this user may reach it in this company scope; otherwise 404, so other companies' ids reveal nothing.
   * Everything below a project (instalments, bills, payments, costs, documents) is guarded through this.
   */
  async project(user: AuthUser, scope: CompanyScope, projectId: string | null | undefined) {
    if (!projectId) throw notFound();
    const [p] = await this.db.select().from(projects).where(eq(projects.id, projectId));
    if (!p || !inCompany(scope, p.companyId)) throw notFound();
    const visible = await this.visibleProjectIds(user);
    if (visible && !visible.includes(p.id)) throw notFound();
    return p;
  }

  async load(scope: Scope = {}) {
    const conds: SQL[] = [];
    if (scope.currency) conds.push(eq(projects.currency, scope.currency));
    if (scope.clientId) conds.push(eq(projects.clientId, scope.clientId));
    if (scope.projectIds) conds.push(scope.projectIds.length ? inArray(projects.id, scope.projectIds) : sql`false`);
    const company = inScope(projects.companyId, scope.companies ?? null);
    if (company) conds.push(company);
    const projectRows = await this.db.select().from(projects).where(conds.length ? and(...conds) : undefined);
    const ids = projectRows.map((p) => p.id);
    if (!ids.length) return { projects: projectRows, instalments: [] as (typeof instalments.$inferSelect)[], payments: [] as (typeof payments.$inferSelect)[], expenses: [] as (typeof expenses.$inferSelect)[], projectRows };
    const [ins, pays, exps] = await Promise.all([
      this.db.select().from(instalments).where(inArray(instalments.projectId, ids)),
      this.db.select().from(payments).where(inArray(payments.projectId, ids)),
      this.db.select().from(expenses).where(inArray(expenses.projectId, ids)),
    ]);
    return { projects: projectRows, instalments: ins, payments: pays, expenses: exps, projectRows };
  }
}

/** Dated instalments first, then unscheduled ones in natural name order. */
export function byInstalmentDate(field: 'issueDate' | 'dueDate') {
  type Row = Pick<typeof instalments.$inferSelect, 'name' | 'issueDate' | 'dueDate'>;
  return (a: Row, b: Row) => {
    const left = a[field], right = b[field];
    if (!left && !right) return a.name.localeCompare(b.name, 'es', { numeric: true });
    if (!left) return 1;
    if (!right) return -1;
    return left.localeCompare(right);
  };
}

/** Instalment row plus its computed state, credits and balance at a cut-off date. */
export function withState<T extends Ledger['instalments'][number]>(i: T, pays: Ledger['payments'], cutoff: Day) {
  return {
    ...i,
    state: instalmentState(i, pays, cutoff),
    settled: credits(i, pays, cutoff).toFixed(2),
    balance: balance(i, pays, cutoff).toFixed(2),
  };
}

/** Removes every money field for roles that must not see amounts. */
export function hideMoney<T extends Record<string, unknown>>(row: T, user: AuthUser): T {
  if (seesMoney(user.role)) return row;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (/amount|budget|balance|settled|withholding|received|receivable|overdue|cost|cash|billed|contracted|applied|paid|collected|metrics/i.test(k)) continue;
    out[k] = v;
  }
  return out as T;
}

/**
 * The PATCH form of a create schema: every field optional and **no defaults**. Zod's own `.partial()`
 * keeps `.default()` values, so a PATCH sending one field would silently reset every defaulted field.
 */
export function patchOf<S extends z.ZodObject>(s: S): ReturnType<S['partial']> {
  const shape = Object.fromEntries(Object.entries(s.shape).map(([k, v]) => [k, ((v instanceof z.ZodDefault ? v.removeDefault() : v) as unknown as z.ZodType).optional()]));
  return z.object(shape) as unknown as ReturnType<S['partial']>;
}
