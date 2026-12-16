/** MVP roles. Phase 1 adds Sales, Auditor and External client. */
export const ROLES = ['DIRECTOR', 'FINANCE', 'COLLABORATOR'] as const;
export type Role = (typeof ROLES)[number];

export type Area =
  | 'dashboard'
  | 'clients'
  | 'contracts'
  | 'projects'
  | 'billing'
  | 'payments'
  | 'costs'
  | 'receivables'
  | 'documents'
  | 'audit'
  | 'users'
  | 'settings';

const VIEW: Record<Role, readonly Area[]> = {
  DIRECTOR: ['dashboard', 'clients', 'contracts', 'projects', 'billing', 'payments', 'costs', 'receivables', 'documents', 'audit', 'users', 'settings'],
  FINANCE: ['dashboard', 'clients', 'contracts', 'projects', 'billing', 'payments', 'costs', 'receivables', 'documents', 'audit'],
  COLLABORATOR: ['dashboard', 'projects', 'documents'],
};

const WRITE: Record<Role, readonly Area[]> = {
  DIRECTOR: VIEW.DIRECTOR,
  FINANCE: ['clients', 'contracts', 'projects', 'billing', 'payments', 'costs', 'documents'],
  COLLABORATOR: ['documents'],
};

export const canView = (r: Role, a: Area) => VIEW[r].includes(a);
export const canWrite = (r: Role, a: Area) => WRITE[r].includes(a);
/** Collaborators never see money; their projects are limited to the ones they belong to. */
export const seesMoney = (r: Role) => r !== 'COLLABORATOR';
