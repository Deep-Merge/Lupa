/**
 * Lupa 4.0 roles. Permissions live here, in code, so the API guard and the web menu always agree.
 * Each user also has a company scope: one company, or the whole group (companyId null).
 */
export const ROLES = ['DIRECTOR', 'FINANCE', 'PROJECT_LEAD', 'COLLABORATOR', 'SALES', 'AUDITOR'] as const;
export type Role = (typeof ROLES)[number];

export const AREAS = [
  'dashboard', 'notifications',
  'clients', 'opportunities', 'quotes', 'contracts',
  'projects', 'tasks', 'support', 'licences',
  'billing', 'orders', 'payments', 'receivables', 'costs', 'treasury',
  'reports', 'audit', 'users', 'settings',
  'documents',
] as const;
export type Area = (typeof AREAS)[number];

const ALL: readonly Area[] = AREAS;
const except = (...out: Area[]) => AREAS.filter((a) => !out.includes(a));

const VIEW: Record<Role, readonly Area[]> = {
  DIRECTOR: ALL,
  FINANCE: except('users', 'settings'),
  PROJECT_LEAD: ['dashboard', 'notifications', 'clients', 'contracts', 'projects', 'tasks', 'support', 'licences', 'orders', 'documents'],
  COLLABORATOR: ['dashboard', 'notifications', 'projects', 'tasks', 'support', 'documents'],
  SALES: ['dashboard', 'notifications', 'clients', 'opportunities', 'quotes', 'contracts', 'projects', 'documents'],
  AUDITOR: except('settings'),
};

const WRITE: Record<Role, readonly Area[]> = {
  DIRECTOR: ALL,
  FINANCE: ['notifications', 'clients', 'contracts', 'projects', 'licences', 'billing', 'orders', 'payments', 'receivables', 'costs', 'treasury', 'documents'],
  PROJECT_LEAD: ['notifications', 'projects', 'tasks', 'support', 'licences', 'orders', 'documents'],
  COLLABORATOR: ['notifications', 'tasks', 'documents'],
  SALES: ['notifications', 'clients', 'opportunities', 'quotes', 'documents'],
  AUDITOR: ['notifications'],
};

export const canView = (r: Role, a: Area) => VIEW[r].includes(a);
export const canWrite = (r: Role, a: Area) => WRITE[r].includes(a);
/** Collaborators never see money. */
export const seesMoney = (r: Role) => r !== 'COLLABORATOR';
/** Project leads and collaborators reach only the projects they lead or are assigned to. */
export const projectReach = (r: Role): 'all' | 'assigned' => (r === 'PROJECT_LEAD' || r === 'COLLABORATOR' ? 'assigned' : 'all');
/** Opening a new project is an organisation decision, not an assigned-project one. */
export const canCreateProjects = (r: Role) => canWrite(r, 'projects') && projectReach(r) === 'all';

/** Reference sheet for "Users and roles": derived from the tables above, so it can never drift. */
export const ROLE_PROFILES = ROLES.map((role) => ({
  role,
  reach: role === 'COLLABORATOR' ? 'tasks' : role === 'PROJECT_LEAD' ? 'projects' : role === 'SALES' ? 'commercial' : 'organisation',
  view: VIEW[role],
  write: WRITE[role].filter((a) => a !== 'notifications'),
})) satisfies { role: Role; reach: 'organisation' | 'projects' | 'tasks' | 'commercial'; view: readonly Area[]; write: readonly Area[] }[];

/* ---------- Company scope ---------- */

/**
 * The companies one request may touch. null = every company (a group-wide user with "all companies" selected).
 * A user tied to one company can never widen it; asking for another company is refused.
 */
export type CompanyScope = readonly string[] | null;

export function resolveScope(userCompanyId: string | null, requested: string | null | undefined): CompanyScope | 'forbidden' {
  const want = requested && requested !== 'all' ? requested : null;
  if (userCompanyId) return want && want !== userCompanyId ? 'forbidden' : [userCompanyId];
  return want ? [want] : null;
}

export const inCompany = (scope: CompanyScope, companyId: string | null | undefined) =>
  scope === null || (!!companyId && scope.includes(companyId));

/**
 * Which company a new record goes to: the one asked for, or the only one in scope.
 * With "all companies" selected the form must say which company.
 */
export function companyForCreate(scope: CompanyScope, requested: string | null | undefined): { companyId: string } | { error: 'companyRequired' | 'companyOutOfScope' } {
  const target = requested || (scope && scope.length === 1 ? scope[0] : null);
  if (!target) return { error: 'companyRequired' };
  if (!inCompany(scope, target)) return { error: 'companyOutOfScope' };
  return { companyId: target };
}

/** Shared records (people, vendors): whole group (null) or one company. A scoped user only sees and edits their company's. */
export const sharedVisible = (scope: CompanyScope, companyId: string | null) => companyId === null || inCompany(scope, companyId);
export const sharedEditable = (userCompanyId: string | null, companyId: string | null) => userCompanyId === null || companyId === userCompanyId;
