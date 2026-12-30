import { sql } from 'drizzle-orm';
import type { RoleOverrides } from '@lupa/core';
import {
  type AnyPgColumn, bigint, boolean, check, date, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, serial, text, timestamp, uniqueIndex, uuid,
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
export const contractType = pgEnum('contract_type', ['SERVICES', 'CONSULTING', 'LICENSE', 'SUPPORT', 'OTHER', 'SUPPLY']);
export const contractStatus = pgEnum('contract_status', ['DRAFT', 'ACTIVE', 'SUSPENDED', 'LIQUIDATED']);
export const contractEngagement = pgEnum('contract_engagement', ['DIRECT', 'SUBCONTRACT']);
export const clientType = pgEnum('client_type', ['PUBLIC', 'PRIVATE', 'INTERNATIONAL']);
export const oppStage = pgEnum('opp_stage', ['NEW', 'QUALIFYING', 'DIAGNOSIS', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST']);
export const quoteStatus = pgEnum('quote_status', ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED', 'REPLACED']);
export const amendmentType = pgEnum('amendment_type', ['ADDITION', 'REDUCTION', 'EXTENSION']);
export const projectStatus = pgEnum('project_status', ['PLANNING', 'ACTIVE', 'PAUSED', 'CLOSED']);
export const risk = pgEnum('risk', ['LOW', 'MEDIUM', 'HIGH']);
export const instalmentStatus = pgEnum('instalment_status', ['PLANNED', 'ISSUED', 'CANCELLED']);
export const billStatus = pgEnum('bill_status', ['DRAFT', 'ISSUED', 'FILED', 'OBSERVED', 'ACCEPTED', 'CANCELLED']);
export const billDocType = pgEnum('bill_doc_type', ['BILL', 'EINVOICE']);
export const commitmentStatus = pgEnum('commitment_status', ['PENDING', 'KEPT', 'BROKEN', 'CANCELLED']);
export const supportKind = pgEnum('support_kind', ['REPORT', 'SUPERVISOR_CERT', 'PILA', 'RUT', 'OTHER']);
export const paymentStatus = pgEnum('payment_status', ['RECORDED', 'CONFIRMED', 'RECONCILED', 'REVERSED']);
export const direction = pgEnum('direction', ['IN', 'OUT']);
export const expenseCategory = pgEnum('expense_category', ['STAFF', 'INFRASTRUCTURE', 'THIRD_PARTY', 'TOOLS', 'OTHER']);
export const expenseStatus = pgEnum('expense_status', ['PENDING', 'PAID', 'REVERSED']);
export const orderType = pgEnum('order_type', ['INCOME', 'EXPENSE']);
export const orderStatus = pgEnum('order_status', ['DRAFT', 'REQUESTED', 'APPROVED', 'SCHEDULED', 'REJECTED', 'CANCELLED']);
export const engagement = pgEnum('engagement', ['CONTRACTOR', 'EMPLOYEE', 'VENDOR', 'OTHER']);
export const documentKind = pgEnum('document_kind', ['CONTRACT', 'BILL_SUPPORT', 'MINUTES', 'BILL', 'RECEIPT', 'REPORT', 'OTHER']);
export const taskStatus = pgEnum('task_status', ['PENDING', 'IN_PROGRESS', 'BLOCKED', 'REVIEW', 'DONE', 'CANCELLED']);
export const taskPriority = pgEnum('task_priority', ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
export const deliverableStatus = pgEnum('deliverable_status', ['PENDING', 'IN_PROGRESS', 'IN_REVIEW', 'OBSERVED', 'ACCEPTED', 'REJECTED']);
export const changeType = pgEnum('change_type', ['NEW_DEVELOPMENT', 'SUPPORT', 'WARRANTY', 'EVOLUTIVE', 'SCOPE']);
export const changeStatus = pgEnum('change_status', ['ANALYSIS', 'QUOTED', 'APPROVED', 'IN_DEVELOPMENT', 'IMPLEMENTED', 'REJECTED']);
export const changeBilling = pgEnum('change_billing', ['UNBILLED', 'BILLED', 'PAID', 'NO_COST']);
export const hourStatus = pgEnum('hour_status', ['PENDING', 'APPROVED', 'REJECTED']);
export const riskStatus = pgEnum('risk_status', ['OPEN', 'MITIGATING', 'CLOSED']);
export const ticketType = pgEnum('ticket_type', ['CORRECTIVE', 'PREVENTIVE', 'EVOLUTIVE', 'QUERY']);
export const ticketStatus = pgEnum('ticket_status', ['NEW', 'IN_PROGRESS', 'WAITING_CLIENT', 'RESOLVED', 'CLOSED', 'REOPENED']);
export const licencePeriod = pgEnum('licence_period', ['MONTHLY', 'QUARTERLY', 'ANNUAL', 'ONE_TIME']);
export const licenceRenewal = pgEnum('licence_renewal', ['MANUAL', 'PLANNED', 'NON_RENEWABLE']);
export const licenceStatus = pgEnum('licence_status', ['ACTIVE', 'SUSPENDED', 'EXPIRED', 'CANCELLED']);
export const alertEvent = pgEnum('alert_event', ['RECEIVABLES', 'TASKS', 'LICENCES', 'ORDERS', 'COMMITMENTS']);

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
  /** Global menu visibility only. Role permissions are independent. */
  hiddenModules: text('hidden_modules').array().notNull().default(['quotes']),
  roleAccess: jsonb('role_access').$type<RoleOverrides>().notNull().default({}),
});

/* ---------- Clients and contracts ---------- */

export const clients = pgTable('clients', {
  id: id(),
  companyId: uuid('company_id').notNull().references(() => companies.id),
  name: text('name').notNull(),
  taxId: text('tax_id'),
  type: clientType('type').notNull().default('PRIVATE'),
  sector: text('sector'),
  city: text('city'),
  country: text('country').notNull().default('Colombia'),
  address: text('address'),
  email: text('email'),
  phone: text('phone'),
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
  /** The signing customer remains the debtor for project allocations and billing. */
  clientId: uuid('client_id').notNull().references(() => clients.id),
  engagement: contractEngagement('engagement').notNull().default('DIRECT'),
  beneficiaryId: uuid('beneficiary_id').references(() => clients.id),
  parentCode: text('parent_code'),
  parentAmount: numeric('parent_amount', { precision: 18, scale: 2 }),
  parentCurrency: currency('parent_currency'),
  code: text('code').notNull(),
  name: text('name').notNull(),
  type: contractType('type').notNull().default('SERVICES'),
  currency: currency('currency').notNull(),
  amount: money('amount'),
  startDate: day('start_date').notNull(),
  endDate: day('end_date'),
  status: contractStatus('status').notNull().default('ACTIVE'),
  supervisor: text('supervisor'),
  /** Colombian public procurement references. */
  secopRef: text('secop_ref'),
  cdp: text('cdp'),
  rp: text('rp'),
  /** Value when signed; `amount` is the current value after amendments. */
  baseAmount: money('base_amount'),
  quoteId: uuid('quote_id'),
  notes: text('notes'),
  createdAt: created(),
}, (t) => [
  uniqueIndex('contracts_code_uq').on(t.companyId, sql`lower(${t.code})`),
  index('contracts_company_idx').on(t.companyId),
  index('contracts_beneficiary_idx').on(t.beneficiaryId),
  check('contracts_engagement_check', sql`(${t.engagement} = 'DIRECT' AND ${t.beneficiaryId} IS NULL AND ${t.parentCode} IS NULL AND ${t.parentAmount} IS NULL AND ${t.parentCurrency} IS NULL)
    OR (${t.engagement} = 'SUBCONTRACT' AND ${t.beneficiaryId} IS NOT NULL AND ${t.beneficiaryId} <> ${t.clientId}
      AND ((${t.parentAmount} IS NULL AND ${t.parentCurrency} IS NULL) OR (${t.parentAmount} IS NOT NULL AND ${t.parentAmount} > 0 AND ${t.parentCurrency} IS NOT NULL)))`),
]);

/* ---------- Sales: opportunities, quotes, amendments ---------- */

export const opportunities = pgTable('opportunities', {
  id: id(),
  companyId: uuid('company_id').notNull().references(() => companies.id),
  clientId: uuid('client_id').notNull().references(() => clients.id),
  name: text('name').notNull(),
  ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
  stage: oppStage('stage').notNull().default('NEW'),
  currency: currency('currency').notNull(),
  value: money('value'),
  probability: integer('probability').notNull().default(10),
  expectedClose: day('expected_close'),
  nextContact: day('next_contact'),
  notes: text('notes'),
  lossReason: text('loss_reason'),
  closedAt: day('closed_at'),
  createdAt: created(),
}, (t) => [index('opps_company_idx').on(t.companyId), index('opps_client_idx').on(t.clientId)]);

/** A quote version. Versions of one quote share number and rootId. */
export const quotes = pgTable('quotes', {
  id: id(),
  companyId: uuid('company_id').notNull().references(() => companies.id),
  clientId: uuid('client_id').notNull().references(() => clients.id),
  opportunityId: uuid('opportunity_id').references(() => opportunities.id, { onDelete: 'set null' }),
  /** The scope change this quote prices (M3); accepted, it becomes an amendment instead of a contract. */
  changeId: uuid('change_id'),
  rootId: uuid('root_id'),
  number: text('number').notNull(),
  version: integer('version').notNull().default(1),
  concept: text('concept').notNull(),
  currency: currency('currency').notNull(),
  issueDate: day('issue_date').notNull(),
  validUntil: day('valid_until').notNull(),
  paymentTerms: text('payment_terms'),
  notes: text('notes'),
  status: quoteStatus('status').notNull().default('DRAFT'),
  subtotal: money('subtotal'),
  discount: money('discount'),
  tax: money('tax'),
  total: money('total'),
  sentAt: day('sent_at'),
  decidedAt: day('decided_at'),
  evidence: text('evidence'),
  reason: text('reason'),
  contractId: uuid('contract_id').references(() => contracts.id, { onDelete: 'set null' }),
  amendmentId: uuid('amendment_id'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created(),
}, (t) => [uniqueIndex('quotes_number_uq').on(t.companyId, t.number, t.version), index('quotes_company_idx').on(t.companyId), index('quotes_root_idx').on(t.rootId)]);

export const quoteLines = pgTable('quote_lines', {
  id: id(),
  quoteId: uuid('quote_id').notNull().references(() => quotes.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(0),
  description: text('description').notNull(),
  quantity: numeric('quantity', { precision: 12, scale: 2 }).notNull().default('1'),
  unitPrice: money('unit_price'),
  discountPct: numeric('discount_pct', { precision: 5, scale: 2 }).notNull().default('0'),
  taxPct: numeric('tax_pct', { precision: 5, scale: 2 }).notNull().default('0'),
}, (t) => [index('quote_lines_quote_idx').on(t.quoteId)]);

/** Addition, reduction or extension of a contract in force. */
export const amendments = pgTable('amendments', {
  id: id(),
  companyId: uuid('company_id').notNull().references(() => companies.id),
  contractId: uuid('contract_id').notNull().references(() => contracts.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  quoteId: uuid('quote_id').references(() => quotes.id, { onDelete: 'set null' }),
  reference: text('reference').notNull(),
  type: amendmentType('type').notNull(),
  amount: money('amount'),
  previousValue: money('previous_value'),
  newValue: money('new_value'),
  previousEndDate: day('previous_end_date'),
  newEndDate: day('new_end_date'),
  effectiveDate: day('effective_date').notNull(),
  reason: text('reason').notNull(),
  evidence: text('evidence').notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created(),
}, (t) => [index('amendments_contract_idx').on(t.contractId)]);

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
}, (t) => [uniqueIndex('projects_code_uq').on(t.companyId, sql`lower(${t.code})`), index('projects_company_idx').on(t.companyId), index('projects_company_status_idx').on(t.companyId, t.status)]);

/** The project team. Removing someone keeps the row (active = false) so their history stays. */
export const projectMembers = pgTable('project_members', {
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: text('role').notNull().default('OTHER'),
  roleLabel: text('role_label'),
  dedication: integer('dedication').notNull().default(100),
  active: boolean('active').notNull().default(true),
  addedAt: day('added_at'),
}, (t) => [primaryKey({ columns: [t.projectId, t.userId] }), index('project_members_user_idx').on(t.userId)]);

/* ---------- Operations (M3) ---------- */

export const tasks = pgTable('tasks', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
  priority: taskPriority('priority').notNull().default('MEDIUM'),
  status: taskStatus('status').notNull().default('PENDING'),
  startDate: day('start_date'),
  dueDate: day('due_date'),
  progress: integer('progress').notNull().default(0),
  weight: numeric('weight', { precision: 8, scale: 2 }).notNull().default('1'),
  estimatedHours: numeric('estimated_hours', { precision: 8, scale: 2 }),
  dependsOnId: uuid('depends_on_id'),
  notes: text('notes'),
  createdAt: created(),
}, (t) => [index('tasks_project_idx').on(t.projectId), index('tasks_owner_idx').on(t.ownerId), index('tasks_status_due_idx').on(t.status, t.dueDate)]);

export const deliverables = pgTable('deliverables', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
  dueDate: day('due_date'),
  status: deliverableStatus('status').notNull().default('PENDING'),
  instalmentId: uuid('instalment_id').references(() => instalments.id, { onDelete: 'set null' }),
  referenceValue: numeric('reference_value', { precision: 18, scale: 2 }),
  criteria: text('criteria'),
  evidence: text('evidence'),
  acceptedAt: day('accepted_at'),
  createdAt: created(),
}, (t) => [index('deliverables_project_idx').on(t.projectId)]);

export const changes = pgTable('changes', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  type: changeType('type').notNull().default('NEW_DEVELOPMENT'),
  status: changeStatus('status').notNull().default('ANALYSIS'),
  ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
  dueDate: day('due_date'),
  hours: numeric('hours', { precision: 8, scale: 2 }),
  quotedValue: money('quoted_value'),
  amendmentId: uuid('amendment_id').references(() => amendments.id, { onDelete: 'set null' }),
  billing: changeBilling('billing').notNull().default('UNBILLED'),
  scope: text('scope'),
  createdAt: created(),
}, (t) => [index('changes_project_idx').on(t.projectId)]);

export const hours = pgTable('hours', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  taskId: uuid('task_id').references(() => tasks.id, { onDelete: 'set null' }),
  date: day('date').notNull(),
  hours: numeric('hours', { precision: 5, scale: 2 }).notNull(),
  rate: money('rate'),
  billable: boolean('billable').notNull().default(true),
  status: hourStatus('status').notNull().default('PENDING'),
  note: text('note'),
  decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created(),
}, (t) => [index('hours_project_idx').on(t.projectId), index('hours_user_date_idx').on(t.userId, t.date)]);

export const risks = pgTable('risks', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  probability: risk('probability').notNull().default('MEDIUM'),
  impact: risk('impact').notNull().default('MEDIUM'),
  ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
  reviewDate: day('review_date'),
  status: riskStatus('status').notNull().default('OPEN'),
  plan: text('plan'),
  createdAt: created(),
}, (t) => [index('risks_project_idx').on(t.projectId)]);

/* ---------- Service (M6) ---------- */

/** Support and maintenance tickets. SLA hours are reference values; there is no working-day calendar. */
export const tickets = pgTable('tickets', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  number: text('number').notNull(),
  subject: text('subject').notNull(),
  type: ticketType('type').notNull().default('CORRECTIVE'),
  priority: taskPriority('priority').notNull().default('MEDIUM'),
  status: ticketStatus('status').notNull().default('NEW'),
  ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
  openedAt: day('opened_at').notNull(),
  targetDate: day('target_date'),
  slaResponseHours: integer('sla_response_hours').notNull().default(4),
  slaResolutionHours: integer('sla_resolution_hours').notNull().default(24),
  detail: text('detail'),
  solution: text('solution'),
  resolvedAt: day('resolved_at'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created(),
}, (t) => [index('tickets_project_idx').on(t.projectId), index('tickets_status_target_idx').on(t.status, t.targetDate)]);

/** Licences and renewals sold or managed for a project. */
export const licences = pgTable('licences', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  product: text('product').notNull(),
  provider: text('provider'),
  startDate: day('start_date').notNull(),
  endDate: day('end_date').notNull(),
  currency: currency('currency').notNull(),
  price: numeric('price', { precision: 18, scale: 2 }).notNull().default('0'),
  period: licencePeriod('period').notNull().default('ANNUAL'),
  renewal: licenceRenewal('renewal').notNull().default('MANUAL'),
  status: licenceStatus('status').notNull().default('ACTIVE'),
  ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
  notes: text('notes'),
  createdAt: created(),
}, (t) => [index('licences_project_idx').on(t.projectId), index('licences_status_end_idx').on(t.status, t.endDate)]);

/** Global alert rules ("Reglas globales de alertas"): which events raise alerts, and how many days ahead. */
export const alertRules = pgTable('alert_rules', {
  id: id(),
  name: text('name').notNull(),
  event: alertEvent('event').notNull(),
  days: integer('days').notNull().default(0),
  active: boolean('active').notNull().default(true),
  createdAt: created(),
});

/** Read state per user. Alerts are computed live; their key (kind:record) is what is marked read. */
export const notificationReads = pgTable('notification_reads', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  key: text('key').notNull(),
  readAt: timestamp('read_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.key] })]);

/** People the projects pay (not necessarily app users). */
export const teamMembers = pgTable('team_members', {
  id: id(),
  /** null = shared by the whole group. */
  companyId: uuid('company_id').references(() => companies.id),
  name: text('name').notNull(),
  specialty: text('specialty'),
  engagement: engagement('engagement').notNull().default('CONTRACTOR'),
  email: text('email'),
  taxId: text('tax_id'),
  active: boolean('active').notNull().default(true),
  createdAt: created(),
});

/** Vendor directory. companyId null = shared by the whole group. */
export const vendors = pgTable('vendors', {
  id: id(),
  companyId: uuid('company_id').references(() => companies.id),
  name: text('name').notNull(),
  taxId: text('tax_id'),
  category: text('category'),
  contact: text('contact'),
  email: text('email'),
  phone: text('phone'),
  paymentTerms: text('payment_terms'),
  active: boolean('active').notNull().default(true),
  createdAt: created(),
});

/* ---------- Billing ---------- */

export const instalments = pgTable('instalments', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  amount: money('amount'),
  issueDate: day('issue_date'),
  dueDate: day('due_date'),
  status: instalmentStatus('status').notNull().default('PLANNED'),
  createdAt: created(),
}, (t) => [
  index('instalments_project_idx').on(t.projectId),
  check('instalments_schedule_check', sql`(${t.issueDate} is not null and ${t.dueDate} is not null)
    or (${t.status} in ('PLANNED', 'CANCELLED') and ${t.issueDate} is null and ${t.dueDate} is null)`),
]);

/** Cuenta de cobro. */
export const bills = pgTable('bills', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  instalmentId: uuid('instalment_id').notNull().references(() => instalments.id),
  number: text('number').notNull(),
  amount: money('amount'),
  issueDate: day('issue_date').notNull(),
  concept: text('concept'),
  docType: billDocType('doc_type').notNull().default('BILL'),
  /** Pre-VAT base and VAT: amount = taxBase + vat. */
  taxBase: money('tax_base'),
  vat: money('vat'),
  dueDate: day('due_date'),
  status: billStatus('status').notNull().default('DRAFT'),
  issuedAt: timestamp('issued_at', { withTimezone: true }),
  filingNumber: text('filing_number'),
  filedAt: day('filed_at'),
  observation: text('observation'),
  cancelReason: text('cancel_reason'),
  notes: text('notes'),
  createdAt: created(),
}, (t) => [uniqueIndex('bills_number_uq').on(t.number), index('bills_instalment_idx').on(t.instalmentId), index('bills_status_due_idx').on(t.status, t.dueDate)]);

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
  vendorId: uuid('vendor_id').references(() => vendors.id),
  orderId: uuid('order_id').references(() => orders.id),
  amount: money('amount'),
  date: day('date').notNull(),
  reference: text('reference'),
  notes: text('notes'),
  status: expenseStatus('status').notNull().default('PAID'),
  reversalDate: day('reversal_date'),
  reversalReason: text('reversal_reason'),
  createdAt: created(),
}, (t) => [index('expenses_project_idx').on(t.projectId)]);

/** Payment orders: income (scheduled collections on a bill) and expense (payment requests). */
export const orders = pgTable('orders', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  type: orderType('type').notNull(),
  number: text('number').notNull(),
  concept: text('concept').notNull(),
  /** Payee (expense) or payer (income), as written. */
  counterparty: text('counterparty'),
  vendorId: uuid('vendor_id').references(() => vendors.id),
  teamMemberId: uuid('team_member_id').references(() => teamMembers.id),
  billId: uuid('bill_id').references(() => bills.id),
  category: expenseCategory('category'),
  amount: money('amount'),
  requestDate: day('request_date').notNull(),
  scheduledDate: day('scheduled_date'),
  status: orderStatus('status').notNull().default('DRAFT'),
  requestedBy: uuid('requested_by').references(() => users.id),
  decidedBy: uuid('decided_by').references(() => users.id),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  reason: text('reason'),
  notes: text('notes'),
  createdAt: created(),
}, (t) => [index('orders_project_idx').on(t.projectId), index('orders_bill_idx').on(t.billId), index('orders_status_request_idx').on(t.status, t.requestDate)]);

export const payments = pgTable('payments', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  direction: direction('direction').notNull(),
  instalmentId: uuid('instalment_id').references(() => instalments.id),
  expenseId: uuid('expense_id').references(() => expenses.id),
  orderId: uuid('order_id').references(() => orders.id),
  teamMemberId: uuid('team_member_id').references(() => teamMembers.id),
  amount: money('amount'),
  /** Total of the three withholdings below, kept for the ledger. */
  withholding: money('withholding'),
  retefuente: money('retefuente'),
  reteica: money('reteica'),
  reteiva: money('reteiva'),
  date: day('date').notNull(),
  reference: text('reference').notNull(),
  method: text('method'),
  notes: text('notes'),
  status: paymentStatus('status').notNull().default('RECORDED'),
  reversalReason: text('reversal_reason'),
  reversedAt: timestamp('reversed_at', { withTimezone: true }),
  reversalDate: day('reversal_date'),
  originalStatus: paymentStatus('original_status'),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: created(),
}, (t) => [index('payments_project_idx').on(t.projectId), index('payments_instalment_idx').on(t.instalmentId), index('payments_project_date_idx').on(t.projectId, t.date)]);

/** Payment promises made by the client on a bill. */
export const commitments = pgTable('collection_commitments', {
  id: id(),
  billId: uuid('bill_id').notNull().references(() => bills.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  contactDate: day('contact_date').notNull(),
  promisedDate: day('promised_date').notNull(),
  amount: money('amount'),
  ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
  status: commitmentStatus('status').notNull().default('PENDING'),
  notes: text('notes'),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: created(),
}, (t) => [index('commitments_bill_idx').on(t.billId)]);

/* ---------- Documents ---------- */

export const documentFolders = pgTable('document_folders', {
  id: id(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  contractId: uuid('contract_id').references(() => contracts.id, { onDelete: 'cascade' }),
  parentId: uuid('parent_id').references((): AnyPgColumn => documentFolders.id),
  name: text('name').notNull(),
  createdAt: created(),
}, (t) => [
  check('document_folders_owner', sql`num_nonnulls(${t.projectId}, ${t.contractId}) = 1`),
  uniqueIndex('document_folders_scope_name_uq').on(
    sql`coalesce(${t.projectId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
    sql`coalesce(${t.contractId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
    sql`coalesce(${t.parentId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
    sql`lower(btrim(${t.name}))`,
  ),
]);

export const documents = pgTable('documents', {
  id: id(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  contractId: uuid('contract_id').references(() => contracts.id, { onDelete: 'cascade' }),
  folderId: uuid('folder_id').references(() => documentFolders.id),
  kind: documentKind('kind').notNull(),
  name: text('name').notNull(),
  required: boolean('required').notNull().default(false),
  dueDate: day('due_date'),
  currentVersion: integer('current_version').notNull().default(0),
  createdAt: created(),
}, (t) => [
  check('documents_owner', sql`num_nonnulls(${t.projectId}, ${t.contractId}) = 1`),
  index('documents_project_idx').on(t.projectId),
  index('documents_contract_idx').on(t.contractId),
  index('documents_folder_idx').on(t.folderId),
]);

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
