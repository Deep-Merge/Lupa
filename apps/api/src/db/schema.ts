import { sql } from 'drizzle-orm';
import {
  bigint, boolean, date, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, serial, text, timestamp, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';

/* Money is numeric(18,2): exact, returned as a string, never a float. */
const money = (name: string) => numeric(name, { precision: 18, scale: 2 }).notNull().default('0');
const id = () => uuid('id').primaryKey().defaultRandom();
const created = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const day = (name: string) => date(name, { mode: 'string' });

export const role = pgEnum('role', ['DIRECTOR', 'FINANCE', 'COLLABORATOR', 'PROJECT_LEAD', 'SALES', 'AUDITOR']);
export const userStatus = pgEnum('user_status', ['INVITED', 'ACTIVE', 'SUSPENDED']);
export const locale = pgEnum('locale', ['es', 'en']);
export const currency = pgEnum('currency', ['COP', 'USD']);
export const contractType = pgEnum('contract_type', ['SERVICES', 'CONSULTING', 'LICENSE', 'SUPPORT', 'OTHER']);
export const contractStatus = pgEnum('contract_status', ['DRAFT', 'ACTIVE', 'SUSPENDED', 'CLOSED']);
export const projectStatus = pgEnum('project_status', ['PLANNING', 'ACTIVE', 'PAUSED', 'CLOSED']);
export const risk = pgEnum('risk', ['LOW', 'MEDIUM', 'HIGH']);
export const instalmentStatus = pgEnum('instalment_status', ['PLANNED', 'ISSUED', 'CANCELLED']);
export const billStatus = pgEnum('bill_status', ['DRAFT', 'ISSUED', 'FILED', 'OBSERVED', 'ACCEPTED', 'CANCELLED']);
export const supportKind = pgEnum('support_kind', ['REPORT', 'SUPERVISOR_CERT', 'PILA', 'RUT', 'OTHER']);
export const paymentStatus = pgEnum('payment_status', ['RECORDED', 'CONFIRMED', 'RECONCILED', 'REVERSED']);
export const direction = pgEnum('direction', ['IN', 'OUT']);
export const expenseCategory = pgEnum('expense_category', ['STAFF', 'INFRASTRUCTURE', 'THIRD_PARTY', 'TOOLS', 'OTHER']);
export const expenseStatus = pgEnum('expense_status', ['PENDING', 'APPROVED', 'REJECTED']);
export const documentKind = pgEnum('document_kind', ['CONTRACT', 'BILL_SUPPORT', 'MINUTES', 'BILL', 'RECEIPT', 'REPORT', 'OTHER']);

/* ---------- People and access ---------- */

export const users = pgTable('users', {
  id: id(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  passwordHash: text('password_hash'),
  role: role('role').notNull().default('COLLABORATOR'),
  /** null = the whole group; otherwise the only company this user can reach. */
  companyId: uuid('company_id').references(() => companies.id),
  status: userStatus('status').notNull().default('INVITED'),
  locale: locale('locale').notNull().default('es'),
  createdAt: created(),
}, (t) => [uniqueIndex('users_email_uq').on(sql`lower(${t.email})`)]);

export const sessions = pgTable('auth_sessions', {
  id: text('id').primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  lastActiveAt: timestamp('last_active_at', { withTimezone: true }).notNull(),
  mfa: text('mfa'),
  metadata: jsonb('metadata'),
}, (t) => [index('sessions_user_idx').on(t.userId)]);

export const mfaTotp = pgTable('auth_mfa_totp', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  secret: text('secret').notNull(),
  confirmed: boolean('confirmed').notNull().default(false),
  pendingSecret: text('pending_secret'),
  lastUsedStep: bigint('last_used_step', { mode: 'number' }),
});

export const mfaRecovery = pgTable('auth_mfa_recovery', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  hash: text('hash').notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.hash] })]);

export const mfaFailures = pgTable('auth_mfa_failures', {
  id: serial('id').primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  at: bigint('at', { mode: 'number' }).notNull(),
}, (t) => [index('mfa_failures_user_idx').on(t.userId, t.at)]);

export const emailTokens = pgTable('auth_email_tokens', {
  id: text('id').primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  purpose: text('purpose').notNull(),
  email: text('email').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  data: jsonb('data'),
});

/* ---------- Organisation ---------- */

/** An issuing company ("razón social") of the group. Every business record belongs to one. */
export const companies = pgTable('companies', {
  id: id(),
  name: text('name').notNull(),
  shortName: text('short_name').notNull(),
  taxId: text('tax_id').notNull(),
  city: text('city'),
  country: text('country').notNull().default('Colombia'),
  address: text('address'),
  email: text('email'),
  phone: text('phone'),
  baseCurrency: currency('base_currency').notNull().default('COP'),
  timezone: text('timezone').notNull().default('America/Bogota'),
  billPrefix: text('bill_prefix').notNull(),
  paymentTermDays: integer('payment_term_days').notNull().default(30),
  taxInfo: text('tax_info'),
  bankInfo: text('bank_info'),
  active: boolean('active').notNull().default(true),
  createdAt: created(),
}, (t) => [
  uniqueIndex('companies_tax_id_uq').on(sql`regexp_replace(${t.taxId}, '[^0-9]', '', 'g')`),
  uniqueIndex('companies_prefix_uq').on(sql`upper(${t.billPrefix})`),
]);

/** Group preferences (one row). Company data lives in companies. */
export const settings = pgTable('settings', {
  id: integer('id').primaryKey().default(1),
  orgName: text('org_name').notNull().default('Lupa'),
  taxId: text('tax_id'),
  address: text('address'),
  city: text('city').default('Bogotá'),
  email: text('email'),
  phone: text('phone'),
  baseCurrency: currency('base_currency').notNull().default('COP'),
  timezone: text('timezone').notNull().default('America/Bogota'),
  billPrefix: text('bill_prefix').notNull().default('CC'),
});

/* ---------- Clients and contracts ---------- */

export const clients = pgTable('clients', {
  id: id(),
  companyId: uuid('company_id').notNull().references(() => companies.id),
  name: text('name').notNull(),
  taxId: text('tax_id'),
  sector: text('sector'),
  city: text('city'),
  address: text('address'),
  notes: text('notes'),
  createdAt: created(),
}, (t) => [uniqueIndex('clients_name_uq').on(t.companyId, sql`lower(${t.name})`), index('clients_company_idx').on(t.companyId)]);

export const contacts = pgTable('contacts', {
  id: id(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  position: text('position'),
  email: text('email'),
  phone: text('phone'),
  isPrimary: boolean('is_primary').notNull().default(false),
});

export const contracts = pgTable('contracts', {
  id: id(),
  companyId: uuid('company_id').notNull().references(() => companies.id),
  clientId: uuid('client_id').notNull().references(() => clients.id),
  code: text('code').notNull(),
  name: text('name').notNull(),
  type: contractType('type').notNull().default('SERVICES'),
  currency: currency('currency').notNull(),
  amount: money('amount'),
  startDate: day('start_date').notNull(),
  endDate: day('end_date'),
  status: contractStatus('status').notNull().default('ACTIVE'),
  supervisor: text('supervisor'),
  notes: text('notes'),
  createdAt: created(),
}, (t) => [uniqueIndex('contracts_code_uq').on(t.companyId, sql`lower(${t.code})`), index('contracts_company_idx').on(t.companyId)]);

/* ---------- Projects ---------- */

export const projects = pgTable('projects', {
  id: id(),
  companyId: uuid('company_id').notNull().references(() => companies.id),
  clientId: uuid('client_id').notNull().references(() => clients.id),
  contractId: uuid('contract_id').references(() => contracts.id),
  code: text('code').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  currency: currency('currency').notNull(),
  amount: money('amount'),
  costBudget: money('cost_budget'),
  leadId: uuid('lead_id').references(() => users.id),
  startDate: day('start_date'),
  endDate: day('end_date'),
  progress: integer('progress').notNull().default(0),
  risk: risk('risk').notNull().default('LOW'),
  status: projectStatus('status').notNull().default('ACTIVE'),
  createdAt: created(),
}, (t) => [uniqueIndex('projects_code_uq').on(t.companyId, sql`lower(${t.code})`), index('projects_company_idx').on(t.companyId)]);

export const projectMembers = pgTable('project_members', {
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.projectId, t.userId] })]);

/** People the projects pay (not necessarily app users). */
export const teamMembers = pgTable('team_members', {
  id: id(),
  /** null = shared by the whole group. */
  companyId: uuid('company_id').references(() => companies.id),
  name: text('name').notNull(),
  specialty: text('specialty'),
  email: text('email'),
  taxId: text('tax_id'),
  active: boolean('active').notNull().default(true),
  createdAt: created(),
});

/* ---------- Billing ---------- */

export const instalments = pgTable('instalments', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  amount: money('amount'),
  issueDate: day('issue_date').notNull(),
  dueDate: day('due_date').notNull(),
  status: instalmentStatus('status').notNull().default('PLANNED'),
  createdAt: created(),
}, (t) => [index('instalments_project_idx').on(t.projectId)]);

/** Cuenta de cobro. */
export const bills = pgTable('bills', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  instalmentId: uuid('instalment_id').notNull().references(() => instalments.id),
  number: text('number').notNull(),
  amount: money('amount'),
  issueDate: day('issue_date').notNull(),
  concept: text('concept'),
  status: billStatus('status').notNull().default('DRAFT'),
  filingNumber: text('filing_number'),
  filedAt: day('filed_at'),
  observation: text('observation'),
  createdAt: created(),
}, (t) => [uniqueIndex('bills_number_uq').on(t.number), index('bills_instalment_idx').on(t.instalmentId)]);

export const billSupports = pgTable('bill_supports', {
  id: id(),
  billId: uuid('bill_id').notNull().references(() => bills.id, { onDelete: 'cascade' }),
  kind: supportKind('kind').notNull(),
  documentId: uuid('document_id').references(() => documents.id, { onDelete: 'set null' }),
  done: boolean('done').notNull().default(false),
});

/* ---------- Money movements ---------- */

export const expenses = pgTable('expenses', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  category: expenseCategory('category').notNull(),
  description: text('description').notNull(),
  payee: text('payee'),
  teamMemberId: uuid('team_member_id').references(() => teamMembers.id),
  amount: money('amount'),
  date: day('date').notNull(),
  status: expenseStatus('status').notNull().default('APPROVED'),
  createdAt: created(),
}, (t) => [index('expenses_project_idx').on(t.projectId)]);

export const payments = pgTable('payments', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  direction: direction('direction').notNull(),
  instalmentId: uuid('instalment_id').references(() => instalments.id),
  expenseId: uuid('expense_id').references(() => expenses.id),
  teamMemberId: uuid('team_member_id').references(() => teamMembers.id),
  amount: money('amount'),
  withholding: money('withholding'),
  date: day('date').notNull(),
  reference: text('reference').notNull(),
  method: text('method'),
  notes: text('notes'),
  status: paymentStatus('status').notNull().default('RECORDED'),
  reversalReason: text('reversal_reason'),
  reversedAt: timestamp('reversed_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: created(),
}, (t) => [index('payments_project_idx').on(t.projectId), index('payments_instalment_idx').on(t.instalmentId)]);

/* ---------- Documents ---------- */

export const documents = pgTable('documents', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  kind: documentKind('kind').notNull(),
  name: text('name').notNull(),
  required: boolean('required').notNull().default(false),
  dueDate: day('due_date'),
  currentVersion: integer('current_version').notNull().default(0),
  createdAt: created(),
}, (t) => [index('documents_project_idx').on(t.projectId)]);

export const documentVersions = pgTable('document_versions', {
  id: id(),
  documentId: uuid('document_id').notNull().references(() => documents.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  fileName: text('file_name').notNull(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  storageKey: text('storage_key').notNull(),
  uploadedBy: uuid('uploaded_by').references(() => users.id),
  uploadedAt: created(),
});

/* ---------- Audit ---------- */

export const auditLog = pgTable('audit_log', {
  id: serial('id').primaryKey(),
  at: created(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  /** null = a group-level action (companies, users, preferences). */
  companyId: uuid('company_id').references(() => companies.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  entity: text('entity').notNull(),
  entityId: text('entity_id'),
  summary: text('summary'),
  changes: jsonb('changes'),
}, (t) => [index('audit_at_idx').on(t.at), index('audit_company_idx').on(t.companyId, t.id)]);
