/**
 * Projects and operations (Lupa 4.0, M3): the four indicators and the rules for tasks, hours,
 * team, deliverables and changes. Requirements §4.7–4.8.
 */
import { Decimal } from 'decimal.js';
import { D, sum, type Amount } from './money.js';
import type { Day } from './domain.js';

export type OpsError =
  | 'weightPositive' | 'progressRange' | 'endBeforeStart' | 'dependencyOtherProject' | 'dependencyCycle' | 'dependencySelf'
  | 'ownerNotOnTeam' | 'taskOtherProject' | 'hoursRange' | 'hoursDayLimit' | 'hoursLocked' | 'personNotOnTeam'
  | 'memberDuplicate' | 'memberHasTasks' | 'dedicationRange' | 'evidenceRequired' | 'acceptanceDateRequired' | 'acceptanceFuture'
  | 'instalmentOtherProject' | 'changeNeedsAmendment' | 'reasonRequired' | 'contractNotActive';

/* ---------- The four indicators ---------- */

/** One indicator: the percentage (null = no data), and the numbers behind it. */
export interface Indicator { value: number | null; num: Amount; den: Amount; over?: boolean }

export const TASK_STATUSES = ['PENDING', 'IN_PROGRESS', 'BLOCKED', 'REVIEW', 'DONE', 'CANCELLED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export interface TaskLike { id?: string; projectId: string; status: TaskStatus; progress: number; weight: Amount; startDate: Day | null; dueDate: Day | null; dependsOnId?: string | null; ownerId?: string | null }

/** The progress a task counts with: done is 100, pending is 0, anything else its own figure. */
export const effectiveProgress = (t: Pick<TaskLike, 'status' | 'progress'>) => (t.status === 'DONE' ? 100 : t.status === 'PENDING' ? 0 : t.progress);

const pct = (num: Decimal, den: Decimal) => (den.gt(0) ? Number(num.div(den).mul(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP)) : null);

/** Operational: Σ(weight × progress) ÷ Σ weights, cancelled tasks left out. */
export function operationalProgress(tasks: readonly Pick<TaskLike, 'status' | 'progress' | 'weight'>[]): Indicator {
  const live = tasks.filter((t) => t.status !== 'CANCELLED');
  const den = sum(live, (t) => t.weight);
  const num = sum(live, (t) => D(t.weight).mul(effectiveProgress(t)).div(100));
  return { value: live.length ? pct(num, den) : null, num: num.toFixed(2), den: den.toFixed(2) };
}

export const DELIVERABLE_STATUSES = ['PENDING', 'IN_PROGRESS', 'IN_REVIEW', 'OBSERVED', 'ACCEPTED', 'REJECTED'] as const;
export type DeliverableStatus = (typeof DELIVERABLE_STATUSES)[number];
export interface DeliverableLike { status: DeliverableStatus; evidence: string | null; acceptedAt: Day | null; instalmentId?: string | null }

/** Accepted counts only with evidence and an acceptance date on or before the cut-off. */
export const isAccepted = (d: DeliverableLike, cutoff: Day) => d.status === 'ACCEPTED' && !!d.evidence?.trim() && !!d.acceptedAt && d.acceptedAt <= cutoff;

/** Contractual: accepted deliverables ÷ registered deliverables. */
export function contractualProgress(ds: readonly DeliverableLike[], cutoff: Day): Indicator {
  const ok = ds.filter((d) => isAccepted(d, cutoff)).length;
  return { value: ds.length ? pct(D(ok), D(ds.length)) : null, num: String(ok), den: String(ds.length) };
}

/** Financial: cash received ÷ current value. */
export function financialProgress(received: Amount, value: Amount): Indicator {
  return { value: pct(D(received), D(value)), num: D(received).toFixed(2), den: D(value).toFixed(2) };
}

/** Budget execution: costs paid ÷ budget. Above 100 % is over budget. */
export function budgetExecution(paid: Amount, budget: Amount): Indicator {
  const value = pct(D(paid), D(budget));
  return { value, num: D(paid).toFixed(2), den: D(budget).toFixed(2), over: value !== null && value > 100 };
}

/* ---------- Tasks ---------- */

/** Done forces 100, pending forces 0. */
export function normaliseTask<T extends Pick<TaskLike, 'status' | 'progress'>>(t: T): T {
  return { ...t, progress: effectiveProgress(t) };
}

export function checkTask(t: TaskLike): OpsError | null {
  if (D(t.weight).lte(0)) return 'weightPositive';
  if (!Number.isInteger(t.progress) || t.progress < 0 || t.progress > 100) return 'progressRange';
  if (t.startDate && t.dueDate && t.dueDate < t.startDate) return 'endBeforeStart';
  return null;
}

/** The dependency must be another task of the same project, without a circular chain. */
export function checkDependency(taskId: string | undefined, projectId: string, dependsOnId: string | null | undefined, all: readonly Pick<TaskLike, 'id' | 'projectId' | 'dependsOnId'>[]): OpsError | null {
  if (!dependsOnId) return null;
  if (taskId && dependsOnId === taskId) return 'dependencySelf';
  const target = all.find((t) => t.id === dependsOnId);
  if (!target || target.projectId !== projectId) return 'dependencyOtherProject';
  if (!taskId) return null;
  // Walk up from the new parent: reaching this task again means a loop.
  const seen = new Set<string>();
  for (let cur: string | null | undefined = dependsOnId; cur; cur = all.find((t) => t.id === cur)?.dependsOnId) {
    if (cur === taskId) return 'dependencyCycle';
    if (seen.has(cur)) break;
    seen.add(cur);
  }
  return null;
}

/* ---------- Team ---------- */

export const PROJECT_ROLES = ['DIRECTOR', 'MANAGER', 'COORDINATOR', 'TECH_LEAD', 'ARCHITECT', 'BACKEND', 'FRONTEND', 'FULLSTACK', 'UX_UI', 'DATA_ANALYST', 'DATA_ENGINEER', 'QA', 'DEVOPS', 'FINANCE', 'OTHER'] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export function checkMember(m: { dedication: number }, activeMembers: readonly string[], userId: string): OpsError | null {
  if (!Number.isInteger(m.dedication) || m.dedication < 0 || m.dedication > 100) return 'dedicationRange';
  return activeMembers.includes(userId) ? 'memberDuplicate' : null;
}

/** A person with open tasks on the project stays. Their history is kept either way. */
export function checkMemberRemoval(userId: string, tasks: readonly Pick<TaskLike, 'ownerId' | 'status'>[]): OpsError | null {
  return tasks.some((t) => t.ownerId === userId && t.status !== 'DONE' && t.status !== 'CANCELLED') ? 'memberHasTasks' : null;
}

/* ---------- Hours ---------- */

export interface HourEntry { userId: string; projectId: string; taskId?: string | null; date: Day; hours: Amount; status?: 'PENDING' | 'APPROVED' | 'REJECTED'; id?: string }

/**
 * 0 < hours ≤ 24, the person on the team, the task in the project, and no more than 24 h a day per person
 * (across every project; rejected entries don't count).
 */
export function checkHours(e: HourEntry, ctx: { team: readonly string[]; projectTasks: readonly string[]; sameDay: readonly HourEntry[] }): OpsError | null {
  if (D(e.hours).lte(0) || D(e.hours).gt(24)) return 'hoursRange';
  if (!ctx.team.includes(e.userId)) return 'personNotOnTeam';
  if (e.taskId && !ctx.projectTasks.includes(e.taskId)) return 'taskOtherProject';
  const day = sum(ctx.sameDay.filter((x) => x.userId === e.userId && x.date === e.date && !(e.id && x.id === e.id) && x.status !== 'REJECTED'), (x) => x.hours);
  return day.plus(D(e.hours)).gt(24) ? 'hoursDayLimit' : null;
}

/** Approved entries are locked until reopened. */
export const checkHoursEdit = (cur: Pick<HourEntry, 'status'>) => (cur.status === 'APPROVED' ? 'hoursLocked' as const : null);

/* ---------- Deliverables ---------- */

export function checkDeliverable(d: DeliverableLike, ctx: { cutoff: Day; projectInstalments: readonly string[] }): OpsError | null {
  if (d.instalmentId && !ctx.projectInstalments.includes(d.instalmentId)) return 'instalmentOtherProject';
  if (d.status === 'ACCEPTED') {
    if (!d.evidence?.trim()) return 'evidenceRequired';
    if (!d.acceptedAt) return 'acceptanceDateRequired';
    if (d.acceptedAt > ctx.cutoff) return 'acceptanceFuture';
  }
  return null;
}

/* ---------- Changes ---------- */

export const CHANGE_TYPES = ['NEW_DEVELOPMENT', 'SUPPORT', 'WARRANTY', 'EVOLUTIVE', 'SCOPE'] as const;
export const CHANGE_STATUSES = ['ANALYSIS', 'QUOTED', 'APPROVED', 'IN_DEVELOPMENT', 'IMPLEMENTED', 'REJECTED'] as const;
export const CHANGE_BILLING = ['UNBILLED', 'BILLED', 'PAID', 'NO_COST'] as const;
export type ChangeBilling = (typeof CHANGE_BILLING)[number];

/** A paid change is billed or paid only with an approved amendment of the same contract. */
export function checkChange(c: { billing: ChangeBilling; quotedValue: Amount; amendmentId: string | null }, amendment: { contractId: string } | null, projectContractId: string | null): OpsError | null {
  if ((c.billing === 'BILLED' || c.billing === 'PAID') && D(c.quotedValue).gt(0)) {
    if (!c.amendmentId || !amendment || !projectContractId || amendment.contractId !== projectContractId) return 'changeNeedsAmendment';
  }
  return null;
}
