import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ALERT_RULES, cashMargin, checkAlertRule, checkLicence, checkTicket, checkTicketMove, licenceExpiring, licenceState, plannedMargin, ruleDays, ticketOverdue, ticketTarget,
} from './service.js';

const T = { status: 'NEW' as const, openedAt: '2026-12-01', targetDate: '2026-12-02', slaResponseHours: 4, slaResolutionHours: 24 };

describe('tickets', () => {
  it('checks SLA hours, target and solution', () => {
    expect(checkTicket(T)).toBeNull();
    expect(checkTicket({ ...T, slaResponseHours: 0 })).toBe('slaPositive');
    expect(checkTicket({ ...T, slaResolutionHours: 2 })).toBe('slaOrder');
    expect(checkTicket({ ...T, targetDate: '2026-11-30' })).toBe('targetBeforeOpen');
    expect(checkTicket({ ...T, status: 'RESOLVED', solution: 'ok' })).toBe('solutionRequired');
    expect(checkTicket({ ...T, status: 'RESOLVED', solution: 'Se reinició el servicio' })).toBeNull();
  });
  it('moves only along the flow; resolved tickets come back by reopening', () => {
    expect(checkTicketMove('NEW', 'IN_PROGRESS')).toBeNull();
    expect(checkTicketMove('RESOLVED', 'IN_PROGRESS')).toBe('badTransition');
    expect(checkTicketMove('RESOLVED', 'REOPENED')).toBeNull();
    expect(checkTicketMove('CLOSED', 'REOPENED')).toBeNull();
    expect(checkTicketMove('REOPENED', 'RESOLVED')).toBeNull();
  });
  it('is overdue when open past its target at the cut-off', () => {
    expect(ticketOverdue(T, '2026-12-02')).toBe(false);
    expect(ticketOverdue(T, '2026-12-03')).toBe(true);
    expect(ticketOverdue({ ...T, status: 'RESOLVED' }, '2026-12-09')).toBe(false);
    expect(ticketTarget('2026-12-01', 24)).toBe('2026-12-02');
    expect(ticketTarget('2026-12-01', 30)).toBe('2026-12-03');
  });
});

describe('licences', () => {
  const L = { status: 'ACTIVE' as const, startDate: '2026-01-01', endDate: '2026-12-31', price: '1200', currency: 'COP' };
  it('expires past its end date and is expiring within the rule days', () => {
    expect(licenceState(L, '2026-12-31')).toBe('ACTIVE');
    expect(licenceState(L, '2027-01-01')).toBe('EXPIRED');
    expect(licenceState({ ...L, status: 'SUSPENDED' }, '2027-01-01')).toBe('SUSPENDED');
    expect(licenceExpiring(L, '2026-10-02', 90)).toBe(true);
    expect(licenceExpiring(L, '2026-10-01', 90)).toBe(false);
    expect(licenceExpiring(L, '2027-01-02', 90)).toBe(false);
  });
  it('checks dates, price and currency', () => {
    expect(checkLicence(L, 'COP')).toBeNull();
    expect(checkLicence({ ...L, endDate: '2025-12-31' }, 'COP')).toBe('endBeforeStart');
    expect(checkLicence({ ...L, price: '-1' }, 'COP')).toBe('priceNegative');
    expect(checkLicence(L, 'USD')).toBe('currencyMismatch');
  });
});

describe('alert rules and ratios', () => {
  it('uses the largest days of the active rules of an event', () => {
    expect(ruleDays(DEFAULT_ALERT_RULES, 'LICENCES')).toBe(90);
    expect(ruleDays([...DEFAULT_ALERT_RULES, { name: 'Tareas próximas', event: 'TASKS', days: 3, active: true }], 'TASKS')).toBe(3);
    expect(ruleDays(DEFAULT_ALERT_RULES.map((r) => ({ ...r, active: false })), 'ORDERS')).toBeNull();
    expect(checkAlertRule({ name: 'ab', days: 1 })).toBe('tooShort');
    expect(checkAlertRule({ name: 'Regla', days: 400 })).toBe('daysRange');
    expect(checkAlertRule({ name: 'Regla', days: 1.5 })).toBe('daysRange');
  });
  it('computes cash and planned margins', () => {
    expect(cashMargin('250', '1000')).toBe(25);
    expect(cashMargin('-50', '1000')).toBe(-5);
    expect(cashMargin('10', '0')).toBeNull();
    expect(plannedMargin('1000', '600')).toBe(40);
    expect(plannedMargin('0', '1')).toBeNull();
  });
});
