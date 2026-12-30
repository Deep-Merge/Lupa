import { describe, expect, it } from 'vitest';
import {
  AREAS, ROLES, ROLE_PROFILES, allowedAccess, canCreateProjects, defaultAccess, effectiveAccess, checkTaxId, formatNit, nitCheckDigit, canView, canWrite, companyForCreate, inCompany, projectReach, resolveScope, seesMoney,
  sharedEditable, sharedVisible,
} from './index.js';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

describe('roles', () => {
  it('has the six roles of Lupa 4.0', () => {
    expect(ROLES).toEqual(['DIRECTOR', 'FINANCE', 'PROJECT_LEAD', 'COLLABORATOR', 'SALES', 'AUDITOR']);
  });
  it('the director sees and edits every area', () => {
    for (const a of AREAS) expect(canView('DIRECTOR', a) && canWrite('DIRECTOR', a)).toBe(true);
  });
  it('every role can only write what it can view', () => {
    for (const r of ROLES) for (const a of AREAS) if (canWrite(r, a)) expect(canView(r, a)).toBe(true);
  });
  it('the auditor reads everything but settings and writes nothing but its own notifications', () => {
    expect(canView('AUDITOR', 'audit')).toBe(true);
    expect(canView('AUDITOR', 'settings')).toBe(false);
    expect(AREAS.filter((a) => canWrite('AUDITOR', a))).toEqual(['notifications']);
  });
  it('finance does not manage users or settings', () => {
    expect(canView('FINANCE', 'users')).toBe(false);
    expect(canWrite('FINANCE', 'settings')).toBe(false);
    expect(canWrite('FINANCE', 'payments')).toBe(true);
  });
  it('sales works the commercial areas only', () => {
    expect(canWrite('SALES', 'opportunities')).toBe(true);
    expect(canWrite('SALES', 'quotes')).toBe(true);
    expect(canView('SALES', 'billing')).toBe(false);
    expect(canWrite('SALES', 'contracts')).toBe(false);
  });
  it('project leads and collaborators reach assigned projects only', () => {
    expect(projectReach('PROJECT_LEAD')).toBe('assigned');
    expect(projectReach('COLLABORATOR')).toBe('assigned');
    expect(projectReach('FINANCE')).toBe('all');
    expect(canCreateProjects('PROJECT_LEAD')).toBe(false);
    expect(canCreateProjects('FINANCE')).toBe(true);
  });
  it('only collaborators are kept away from money', () => {
    expect(ROLES.filter((r) => !seesMoney(r))).toEqual(['COLLABORATOR']);
  });
  it('role profiles never list notifications as a permission', () => {
    for (const p of ROLE_PROFILES) expect(p.write).not.toContain('notifications');
  });
  it('all built-in permissions survive a round trip through the editor', () => {
    for (const role of ROLES) {
      const access = defaultAccess(role);
      expect(effectiveAccess(role, access)).toEqual(access);
      for (const area of AREAS) {
        expect(allowedAccess(role, area)).toContain(access[area]);
        expect(canWrite({ role, access }, area)).toBe(canWrite(role, area));
        expect(canView({ role, access }, area)).toBe(canView(role, area));
      }
    }
  });
  it('resolves grants, read-only downgrades and revocations without modifying defaults', () => {
    const role = 'SALES';
    const access = effectiveAccess(role, { ...defaultAccess(role), clients: 'view', quotes: 'none', projects: 'write' });
    expect(canView({ role, access }, 'clients')).toBe(true);
    expect(canWrite({ role, access }, 'clients')).toBe(false);
    expect(canView({ role, access }, 'quotes')).toBe(false);
    expect(canCreateProjects({ role, access })).toBe(true);
    expect(canCreateProjects(role)).toBe(false);
    expect(canView(role, 'quotes')).toBe(true);
  });
  it('keeps the director in control and protects restricted roles even with invalid stored data', () => {
    expect(allowedAccess('DIRECTOR', 'users')).toEqual(['write']);
    expect(allowedAccess('DIRECTOR', 'settings')).toEqual(['write']);
    for (const role of ROLES) expect(allowedAccess(role, 'dashboard')).not.toContain('none');
    expect(effectiveAccess('COLLABORATOR', defaultAccess('DIRECTOR')).payments).toBe('none');
    expect(effectiveAccess('AUDITOR', defaultAccess('DIRECTOR')).contracts).not.toBe('write');
    expect(effectiveAccess('PROJECT_LEAD', defaultAccess('DIRECTOR')).users).toBe('none');
  });
});

describe('company scope', () => {
  it('a group-wide user sees all companies, or the one selected', () => {
    expect(resolveScope(null, null)).toBeNull();
    expect(resolveScope(null, 'all')).toBeNull();
    expect(resolveScope(null, A)).toEqual([A]);
  });
  it('a user tied to company B can never reach company A', () => {
    expect(resolveScope(B, null)).toEqual([B]);
    expect(resolveScope(B, 'all')).toEqual([B]);
    expect(resolveScope(B, B)).toEqual([B]);
    expect(resolveScope(B, A)).toBe('forbidden');
    expect(inCompany([B], A)).toBe(false);
    expect(inCompany(null, A)).toBe(true);
    expect(inCompany([B], null)).toBe(false);
  });
  it('new records go to the company asked for, or the only one in scope', () => {
    expect(companyForCreate([A], undefined)).toEqual({ companyId: A });
    expect(companyForCreate(null, A)).toEqual({ companyId: A });
    expect(companyForCreate(null, undefined)).toEqual({ error: 'companyRequired' });
    expect(companyForCreate([B], A)).toEqual({ error: 'companyOutOfScope' });
  });
  it('shared records: group-wide ones are visible to everyone, editable only by group-wide users', () => {
    expect(sharedVisible([B], null)).toBe(true);
    expect(sharedVisible([B], A)).toBe(false);
    expect(sharedEditable(B, null)).toBe(false);
    expect(sharedEditable(B, B)).toBe(true);
    expect(sharedEditable(null, A)).toBe(true);
  });
});

describe('NIT check digit', () => {
  it('matches DIAN examples', () => {
    expect(nitCheckDigit('800197268')).toBe(4); // DIAN
    expect(nitCheckDigit('899999034')).toBe(1);
    expect(nitCheckDigit('860002964')).toBe(4);
  });
  it('accepts a correct NIT, rejects a wrong digit or a missing one', () => {
    expect(checkTaxId('800.197.268-4', 'Colombia')).toBeNull();
    expect(checkTaxId('800197268-4', 'Colombia')).toBeNull();
    expect(checkTaxId('800.197.268-5', 'Colombia')).toBe('invalidTaxId');
    expect(checkTaxId('800.197.268', 'Colombia')).toBe('invalidTaxId');
    expect(checkTaxId('EIN 12-3456789', 'Estados Unidos')).toBeNull();
  });
  it('formats with dots and check digit', () => {
    expect(formatNit('800197268')).toBe('800.197.268-4');
  });
});
