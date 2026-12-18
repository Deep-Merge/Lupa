import { describe, expect, it } from 'vitest';
import {
  budgetExecution, checkChange, checkDeliverable, checkDependency, checkHours, checkHoursEdit, checkMember, checkMemberRemoval, checkTask,
  contractualProgress, financialProgress, normaliseTask, operationalProgress, type TaskLike,
} from './ops.js';

const task = (o: Partial<TaskLike>): TaskLike => ({ projectId: 'P', status: 'IN_PROGRESS', progress: 0, weight: '1', startDate: null, dueDate: null, ...o });

describe('the four indicators, by hand', () => {
  it('operational: weights × progress, done 100, pending 0, cancelled out', () => {
    // (2×100 + 3×50 + 1×0) ÷ (2+3+1) = 350/6 = 58.3 %; the cancelled task (weight 10) is left out.
    const r = operationalProgress([
      task({ status: 'DONE', progress: 20, weight: '2' }),
      task({ status: 'IN_PROGRESS', progress: 50, weight: '3' }),
      task({ status: 'PENDING', progress: 80, weight: '1' }),
      task({ status: 'CANCELLED', progress: 100, weight: '10' }),
    ]);
    expect(r).toEqual({ value: 58.3, num: '3.50', den: '6.00' });
    expect(operationalProgress([]).value).toBeNull();
    expect(operationalProgress([task({ status: 'CANCELLED' })]).value).toBeNull();
  });

  it('contractual: accepted with evidence and date on or before the cut-off', () => {
    const r = contractualProgress([
      { status: 'ACCEPTED', evidence: 'Acta 1', acceptedAt: '2026-11-30' },
      { status: 'ACCEPTED', evidence: 'Acta 2', acceptedAt: '2026-12-20' }, // after the cut-off
      { status: 'ACCEPTED', evidence: null, acceptedAt: '2026-11-01' }, // no evidence
      { status: 'IN_REVIEW', evidence: null, acceptedAt: null },
    ], '2026-12-15');
    expect(r).toEqual({ value: 25, num: '1', den: '4' });
    expect(contractualProgress([], '2026-12-15').value).toBeNull();
  });

  it('financial and budget', () => {
    expect(financialProgress('30000000', '120000000')).toEqual({ value: 25, num: '30000000.00', den: '120000000.00' });
    expect(financialProgress('10', '0').value).toBeNull();
    expect(budgetExecution('55000000', '50000000')).toEqual({ value: 110, num: '55000000.00', den: '50000000.00', over: true });
    expect(budgetExecution('1', '0')).toMatchObject({ value: null, over: false });
  });
});

describe('tasks', () => {
  it('normalises and checks', () => {
    expect(normaliseTask({ status: 'DONE', progress: 40 }).progress).toBe(100);
    expect(normaliseTask({ status: 'PENDING', progress: 40 }).progress).toBe(0);
    expect(checkTask(task({ weight: '0' }))).toBe('weightPositive');
    expect(checkTask(task({ progress: 101 }))).toBe('progressRange');
    expect(checkTask(task({ startDate: '2026-12-10', dueDate: '2026-12-01' }))).toBe('endBeforeStart');
    expect(checkTask(task({ startDate: '2026-12-10', dueDate: '2026-12-10' }))).toBeNull();
  });

  it('dependencies: same project and no cycles', () => {
    const all = [{ id: 'a', projectId: 'P' }, { id: 'b', projectId: 'P', dependsOnId: 'a' }, { id: 'c', projectId: 'P', dependsOnId: 'b' }, { id: 'x', projectId: 'Q' }];
    expect(checkDependency('a', 'P', 'c', all)).toBe('dependencyCycle');
    expect(checkDependency('a', 'P', 'a', all)).toBe('dependencySelf');
    expect(checkDependency('a', 'P', 'x', all)).toBe('dependencyOtherProject');
    expect(checkDependency('c', 'P', 'a', all)).toBeNull();
    expect(checkDependency(undefined, 'P', 'c', all)).toBeNull();
  });
});

describe('team and hours', () => {
  it('members', () => {
    expect(checkMember({ dedication: 50 }, ['u1'], 'u1')).toBe('memberDuplicate');
    expect(checkMember({ dedication: 120 }, [], 'u1')).toBe('dedicationRange');
    expect(checkMemberRemoval('u1', [{ ownerId: 'u1', status: 'IN_PROGRESS' }])).toBe('memberHasTasks');
    expect(checkMemberRemoval('u1', [{ ownerId: 'u1', status: 'DONE' }])).toBeNull();
  });

  it('hours: range, team, task and 24 h a day across projects', () => {
    const ctx = { team: ['u1'], projectTasks: ['t1'], sameDay: [{ userId: 'u1', projectId: 'Q', date: '2026-12-01', hours: '20' }, { userId: 'u1', projectId: 'P', date: '2026-12-01', hours: '8', status: 'REJECTED' as const }] };
    const e = { userId: 'u1', projectId: 'P', taskId: 't1', date: '2026-12-01', hours: '4' };
    expect(checkHours(e, ctx)).toBeNull();
    expect(checkHours({ ...e, hours: '4.5' }, ctx)).toBe('hoursDayLimit');
    expect(checkHours({ ...e, hours: '0' }, ctx)).toBe('hoursRange');
    expect(checkHours({ ...e, userId: 'u2' }, ctx)).toBe('personNotOnTeam');
    expect(checkHours({ ...e, taskId: 't9' }, ctx)).toBe('taskOtherProject');
    expect(checkHoursEdit({ status: 'APPROVED' })).toBe('hoursLocked');
  });
});

describe('deliverables and changes', () => {
  it('acceptance needs evidence and a date not after the cut-off', () => {
    const ctx = { cutoff: '2026-12-15', projectInstalments: ['i1'] };
    expect(checkDeliverable({ status: 'ACCEPTED', evidence: '', acceptedAt: '2026-12-01' }, ctx)).toBe('evidenceRequired');
    expect(checkDeliverable({ status: 'ACCEPTED', evidence: 'Acta', acceptedAt: null }, ctx)).toBe('acceptanceDateRequired');
    expect(checkDeliverable({ status: 'ACCEPTED', evidence: 'Acta', acceptedAt: '2026-12-16' }, ctx)).toBe('acceptanceFuture');
    expect(checkDeliverable({ status: 'PENDING', evidence: null, acceptedAt: null, instalmentId: 'i9' }, ctx)).toBe('instalmentOtherProject');
    expect(checkDeliverable({ status: 'ACCEPTED', evidence: 'Acta', acceptedAt: '2026-12-15', instalmentId: 'i1' }, ctx)).toBeNull();
  });

  it('a paid change is billed only with an amendment of the same contract', () => {
    expect(checkChange({ billing: 'BILLED', quotedValue: '1000', amendmentId: null }, null, 'K')).toBe('changeNeedsAmendment');
    expect(checkChange({ billing: 'PAID', quotedValue: '1000', amendmentId: 'a' }, { contractId: 'Z' }, 'K')).toBe('changeNeedsAmendment');
    expect(checkChange({ billing: 'PAID', quotedValue: '1000', amendmentId: 'a' }, { contractId: 'K' }, 'K')).toBeNull();
    expect(checkChange({ billing: 'BILLED', quotedValue: '0', amendmentId: null }, null, 'K')).toBeNull();
  });
});
