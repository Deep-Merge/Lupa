import { D, type Amount } from './money.js';
import type { Day } from './domain.js';
import { addDays } from './billing.js';

/**
 * Service (M6): support tickets with reference SLA hours, licences with expiry, alert rules,
 * and the dashboard ratios. Every check returns null or an i18n error code.
 */
export type ServiceError =
  | 'slaPositive'
  | 'slaOrder'
  | 'targetBeforeOpen'
  | 'solutionRequired'
  | 'badTransition'
  | 'endBeforeStart'
  | 'priceNegative'
  | 'currencyMismatch'
  | 'daysRange'
  | 'tooShort';

/* ───────── Tickets ───────── */

export const TICKET_TYPES = ['CORRECTIVE', 'PREVENTIVE', 'EVOLUTIVE', 'QUERY'] as const;
export type TicketType = (typeof TICKET_TYPES)[number];
export const TICKET_STATUSES = ['NEW', 'IN_PROGRESS', 'WAITING_CLIENT', 'RESOLVED', 'CLOSED', 'REOPENED'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

/** Where each status can go. A resolved or closed ticket comes back only by reopening it. */
export const TICKET_FLOW: Record<TicketStatus, readonly TicketStatus[]> = {
  NEW: ['IN_PROGRESS', 'WAITING_CLIENT', 'RESOLVED', 'CLOSED'],
  IN_PROGRESS: ['WAITING_CLIENT', 'RESOLVED'],
  WAITING_CLIENT: ['IN_PROGRESS', 'RESOLVED'],
  RESOLVED: ['CLOSED', 'REOPENED'],
  CLOSED: ['REOPENED'],
  REOPENED: ['IN_PROGRESS', 'WAITING_CLIENT', 'RESOLVED'],
};

export interface TicketLike {
  status: TicketStatus;
  openedAt: Day;
  targetDate: Day | null;
  slaResponseHours: number;
  slaResolutionHours: number;
  solution?: string | null;
}

export const ticketOpen = (s: TicketStatus) => s !== 'RESOLVED' && s !== 'CLOSED';

/** Open past its target date at the cut-off. SLAs are reference hours: there is no working-day calendar. */
export const ticketOverdue = (t: Pick<TicketLike, 'status' | 'targetDate'>, cutoff: Day) => ticketOpen(t.status) && !!t.targetDate && t.targetDate < cutoff;

/** Default target: the opening day plus the resolution SLA, in whole days. */
export const ticketTarget = (openedAt: Day, resolutionHours: number) => addDays(openedAt, Math.max(0, Math.ceil(resolutionHours / 24)));

export function checkTicket(t: TicketLike): ServiceError | null {
  if (!(t.slaResponseHours > 0) || !(t.slaResolutionHours > 0)) return 'slaPositive';
  if (t.slaResolutionHours < t.slaResponseHours) return 'slaOrder';
  if (t.targetDate && t.targetDate < t.openedAt) return 'targetBeforeOpen';
  if ((t.status === 'RESOLVED' || t.status === 'CLOSED') && (t.solution ?? '').trim().length < 5) return 'solutionRequired';
  return null;
}

export function checkTicketMove(from: TicketStatus, to: TicketStatus): ServiceError | null {
  if (from === to) return null;
  return TICKET_FLOW[from].includes(to) ? null : 'badTransition';
}

/* ───────── Licences ───────── */

export const LICENCE_PERIODS = ['MONTHLY', 'QUARTERLY', 'ANNUAL', 'ONE_TIME'] as const;
export type LicencePeriod = (typeof LICENCE_PERIODS)[number];
export const LICENCE_RENEWALS = ['MANUAL', 'PLANNED', 'NON_RENEWABLE'] as const;
export type LicenceRenewal = (typeof LICENCE_RENEWALS)[number];
export const LICENCE_STATUSES = ['ACTIVE', 'SUSPENDED', 'EXPIRED', 'CANCELLED'] as const;
export type LicenceStatus = (typeof LICENCE_STATUSES)[number];

export interface LicenceLike { status: LicenceStatus; startDate: Day; endDate: Day; price: Amount; currency: string }

/** An active licence past its end date shows as expired. */
export const licenceState = (l: Pick<LicenceLike, 'status' | 'endDate'>, cutoff: Day): LicenceStatus =>
  l.status === 'ACTIVE' && l.endDate < cutoff ? 'EXPIRED' : l.status;

/** Active and ending within `days` of the cut-off (both ends included). */
export const licenceExpiring = (l: Pick<LicenceLike, 'status' | 'endDate'>, cutoff: Day, days: number) =>
  licenceState(l, cutoff) === 'ACTIVE' && l.endDate >= cutoff && l.endDate <= addDays(cutoff, days);

export function checkLicence(l: LicenceLike, projectCurrency: string): ServiceError | null {
  if (l.endDate < l.startDate) return 'endBeforeStart';
  if (D(l.price).lt(0)) return 'priceNegative';
  if (l.currency !== projectCurrency) return 'currencyMismatch';
  return null;
}

/* ───────── Alert rules ───────── */

export const ALERT_EVENTS = ['RECEIVABLES', 'TASKS', 'LICENCES', 'ORDERS', 'COMMITMENTS'] as const;
export type AlertEvent = (typeof ALERT_EVENTS)[number];
export interface AlertRule { name: string; event: AlertEvent; days: number; active: boolean }

/** The rules a new installation starts with (the prototype's demo rules). */
export const DEFAULT_ALERT_RULES: AlertRule[] = [
  { name: 'Cuentas de cobro vencidas', event: 'RECEIVABLES', days: 0, active: true },
  { name: 'Cuentas de cobro por vencer', event: 'RECEIVABLES', days: 15, active: true },
  { name: 'Tareas vencidas', event: 'TASKS', days: 0, active: true },
  { name: 'Renovación de licencias', event: 'LICENCES', days: 90, active: true },
  { name: 'Órdenes por aprobar', event: 'ORDERS', days: 0, active: true },
  { name: 'Promesas de pago incumplidas', event: 'COMMITMENTS', days: 0, active: true },
];

export function checkAlertRule(r: Pick<AlertRule, 'name' | 'days'>): ServiceError | null {
  if (r.name.trim().length < 3) return 'tooShort';
  if (!Number.isInteger(r.days) || r.days < 0 || r.days > 365) return 'daysRange';
  return null;
}

/**
 * The look-ahead for one event: the largest "days in advance" among its active rules,
 * or null when no active rule covers it (the event raises no alerts).
 */
export function ruleDays(rules: readonly AlertRule[], event: AlertEvent): number | null {
  const on = rules.filter((r) => r.active && r.event === event);
  return on.length ? Math.max(...on.map((r) => r.days)) : null;
}

/* ───────── Dashboard ratios ───────── */

/** Cash margin: net cash ÷ received, as a percentage with one decimal; null without receipts. */
export function cashMargin(cash: Amount, received: Amount): number | null {
  if (!D(received).gt(0)) return null;
  return Math.round(D(cash).div(D(received)).times(1000).toNumber()) / 10;
}

/** Planned margin: (value − cost budget) ÷ value, as a percentage with one decimal; null without value. */
export function plannedMargin(contracted: Amount, costBudget: Amount): number | null {
  if (!D(contracted).gt(0)) return null;
  return Math.round(D(contracted).minus(D(costBudget)).div(D(contracted)).times(1000).toNumber()) / 10;
}
