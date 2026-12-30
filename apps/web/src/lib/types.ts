import type { AgingBucket, AmendmentType, Currency, DeliverableStatus, Indicator, InstalmentState, Metrics, OppStage, ProjectRole, QuoteStatus, Role, TaskPriority, TaskStatus } from '@lupa/core';

export type Locale = 'es' | 'en';
export interface User { id: string; email: string; name: string; role: Role; locale: Locale; companyId: string | null }

export interface Company {
  id: string; name: string; shortName: string; taxId: string; city: string | null; country: string; address: string | null; email: string | null; phone: string | null;
  baseCurrency: Currency; timezone: string; billPrefix: string; paymentTermDays: number; taxInfo: string | null; bankInfo: string | null; active: boolean;
  clients: number; contracts: number; projects: number;
}
export interface Me { user: User & { access?: import('@lupa/core').RoleAccess }; mfaEnabled: boolean }
export interface GroupSettings { orgName: string; baseCurrency: Currency; timezone: string; hiddenModules: string[] }

export type AlertKind =
  | 'overdue' | 'dueSoon' | 'toBill' | 'billObserved' | 'missingDoc'
  | 'taskOverdue' | 'taskDueSoon' | 'ticketOverdue'
  | 'licenceExpired' | 'licenceExpiring'
  | 'orderPending' | 'commitmentBroken';
export type AlertEvent = 'RECEIVABLES' | 'TASKS' | 'LICENCES' | 'ORDERS' | 'COMMITMENTS';
export interface Alert {
  key: string; kind: AlertKind; event: AlertEvent | null;
  severity: 'high' | 'medium' | 'low';
  projectId: string; projectName: string; companyId: string | null; refId: string; label: string; date: string | null;
  amount?: string; currency?: Currency; days?: number; href: string;
  read?: boolean; readAt?: string | null;
}
export interface AlertRuleRow { id: string; name: string; event: AlertEvent; days: number; active: boolean }

export type DashKpi = 'receivable' | 'toBill' | 'received' | 'paid' | 'cash' | 'cashMargin';
export interface DashboardData {
  currency: Currency; cutoff: string; clientId: string | null; months: 3 | 6;
  currencies: Record<Currency, number>;
  metrics: Metrics | null;
  kpis: { receivable: string; toBill: string; received: string; paid: string; cash: string; cashMargin: number | null } | null;
  flow: { month: string; in: string; out: string }[];
  projects: { id: string; companyId?: string; code: string; name: string; clientName: string; progress: number; risk: Risk; status: ProjectStatus; amount?: string; received?: string; receivable?: string; overdue?: string; toBill?: string; collected?: number; indicators: Indicators | null }[];
  upcoming: { id: string; name: string; billId: string | null; billNumber: string | null; projectId: string; projectName: string; dueDate: string; state: InstalmentState; balance: string }[];
  alerts: Alert[];
  alertCount: number;
  byCompany: { id: string; name: string; shortName: string; projects: number; contracted: string; receivable: string; overdue: string; toBill: string; received: string; paid: string; cash: string; cashMargin: number | null; plannedMargin: number | null }[];
  second: { activeProjects: number; overdueTasks: number; plannedMargin: number | null; unread: number };
}
export interface KpiDetail {
  kpi: DashKpi; currency: Currency; cutoff: string; total: string | number | null; received: string; paid: string;
  rows: { id: string; label: string; sub: string; date: string | null; amount: string; projectId: string; projectName: string; companyId: string | null; href: string }[];
}

export type TicketType = 'CORRECTIVE' | 'PREVENTIVE' | 'EVOLUTIVE' | 'QUERY';
export type TicketStatus = 'NEW' | 'IN_PROGRESS' | 'WAITING_CLIENT' | 'RESOLVED' | 'CLOSED' | 'REOPENED';
export interface TicketRow {
  id: string; projectId: string; number: string; subject: string; type: TicketType; priority: TaskPriority; status: TicketStatus; ownerId: string | null;
  openedAt: string; targetDate: string | null; slaResponseHours: number; slaResolutionHours: number; detail: string | null; solution: string | null; resolvedAt: string | null;
  projectName: string; projectCode: string; companyId: string; ownerName: string | null; overdue: boolean;
}
export type LicencePeriod = 'MONTHLY' | 'QUARTERLY' | 'ANNUAL' | 'ONE_TIME';
export type LicenceRenewal = 'MANUAL' | 'PLANNED' | 'NON_RENEWABLE';
export type LicenceStatus = 'ACTIVE' | 'SUSPENDED' | 'EXPIRED' | 'CANCELLED';
export interface LicenceRow {
  id: string; projectId: string; product: string; provider: string | null; startDate: string; endDate: string; currency: Currency; price?: string;
  period: LicencePeriod; renewal: LicenceRenewal; status: LicenceStatus; state: LicenceStatus; ownerId: string | null; notes: string | null;
  projectName: string; projectCode: string; companyId: string; ownerName: string | null;
}
export type ReportTab = 'finance' | 'operations' | 'commercial' | 'receivables' | 'orders';
export interface ReportData<R = Record<string, string | number | null>> { tab: ReportTab; currency: Currency; cutoff: string; rows: (R & { id: string })[]; totals: Record<string, string | number | null> }

export type Risk = 'LOW' | 'MEDIUM' | 'HIGH';
export type ProjectStatus = 'PLANNING' | 'ACTIVE' | 'PAUSED' | 'CLOSED';
export type BillStatus = 'DRAFT' | 'ISSUED' | 'FILED' | 'OBSERVED' | 'ACCEPTED' | 'CANCELLED';
export type PaymentStatus = 'RECORDED' | 'CONFIRMED' | 'RECONCILED' | 'REVERSED';
export type DocumentKind = 'CONTRACT' | 'BILL_SUPPORT' | 'MINUTES' | 'BILL' | 'RECEIPT' | 'REPORT' | 'OTHER';

export interface ProjectRow {
  beneficiaryId?: string | null; beneficiaryName?: string | null;
  id: string; companyId: string; clientId: string; contractId: string | null; code: string; name: string; description: string | null; currency: Currency;
  amount?: string; costBudget?: string; leadId: string | null; leadName: string | null; clientName: string | null; startDate: string | null; endDate: string | null;
  progress: number; risk: Risk; status: ProjectStatus; received?: string; receivable?: string; overdue?: string; billed?: string; cost?: string; applied?: string;
  paidOut?: string; indicators?: Indicators;
}

export interface Indicators { operational: Indicator; contractual: Indicator; financial: Indicator | null; budget: Indicator | null }
export type IndicatorKey = keyof Indicators;

export interface InstalmentRow { id: string; projectId: string; name: string; amount: string; issueDate: string | null; dueDate: string | null; status: 'PLANNED' | 'ISSUED' | 'CANCELLED'; state: InstalmentState; settled: string; balance: string }
export interface BillSupport { id: string; billId: string; kind: 'REPORT' | 'SUPERVISOR_CERT' | 'PILA' | 'RUT' | 'OTHER'; done: boolean; documentId: string | null }
export type BillDocType = 'BILL' | 'EINVOICE';
export type BillCollection = 'PAID' | 'OVERDUE' | 'CURRENT';
export type CommitmentStatus = 'PENDING' | 'KEPT' | 'BROKEN' | 'CANCELLED';
export interface BillRow {
  id: string; companyId?: string; projectId: string; instalmentId: string; number: string; amount: string; taxBase?: string; vat?: string; docType?: BillDocType; issueDate: string; dueDate?: string | null;
  concept: string | null; notes?: string | null; status: BillStatus; filingNumber: string | null; filedAt: string | null; observation: string | null; cancelReason?: string | null; issuedAt?: string | null;
  supports?: BillSupport[]; projectName?: string; projectCode?: string; currency?: Currency; clientName?: string; instalmentName?: string;
  supportsDone?: number; supportsTotal?: number; paid?: string; balance?: string; collection?: BillCollection | null; brokenCommitments?: number;
}
export interface BillSupportFull extends BillSupport { documentId: string | null; docName: string | null; version: number; fileName: string | null; size: number | null; uploadedAt: string | null }
export interface CommitmentRow {
  id: string; billId: string; projectId: string; contactDate: string; promisedDate: string; amount: string; ownerId: string | null; ownerName: string | null; status: CommitmentStatus; state: CommitmentStatus; notes: string | null;
  billNumber?: string; projectName?: string; companyId?: string; currency?: Currency; clientName?: string;
}
export interface BillDetail extends Omit<BillRow, 'supports'> {
  instalment: { id: string; name: string; amount: string; issueDate: string | null; dueDate: string | null; status: string };
  client: { id: string; name: string; taxId: string | null }; project: { id: string; name: string; code: string; currency: Currency; companyId: string };
  paid: string; balance: string; actions: ('issue' | 'file' | 'accept' | 'observe' | 'correct' | 'cancel')[];
  supports: BillSupportFull[]; payments: PaymentRow[]; commitments: CommitmentRow[]; deliverables: { id: string; name: string; status: DeliverableStatus; acceptedAt: string | null }[];
  orders?: OrderRow[]; reserved?: string;
}
export interface PaymentRow { id: string; companyId?: string; projectId: string; direction: 'IN' | 'OUT'; instalmentId: string | null; teamMemberId: string | null; expenseId: string | null; amount: string; withholding: string; retefuente?: string; reteica?: string; reteiva?: string; date: string; reference: string; method: string | null; notes: string | null; status: PaymentStatus; reversalReason: string | null; reversalDate?: string | null; originalStatus?: PaymentStatus | null; billId?: string | null; billNumber?: string | null; orderId?: string | null; orderNumber?: string | null; projectName?: string; projectCode?: string; currency?: Currency; clientName?: string; instalmentName?: string | null; teamMemberName?: string | null }
export type ExpenseCategory = 'STAFF' | 'INFRASTRUCTURE' | 'THIRD_PARTY' | 'TOOLS' | 'OTHER';
export interface ExpenseRow { id: string; companyId?: string; projectId: string; category: ExpenseCategory; description: string; payee: string | null; teamMemberId: string | null; vendorId?: string | null; orderId?: string | null; amount: string; date: string; status: 'PENDING' | 'PAID' | 'REVERSED'; reference?: string | null; notes?: string | null; reversalDate?: string | null; reversalReason?: string | null; projectName?: string; projectCode?: string; currency?: Currency; teamMemberName?: string | null; vendorName?: string | null; orderNumber?: string | null }
export type OrderType = 'INCOME' | 'EXPENSE';
export type OrderStatus = 'DRAFT' | 'REQUESTED' | 'APPROVED' | 'SCHEDULED' | 'REJECTED' | 'CANCELLED';
export type OrderState = OrderStatus | 'PARTLY_PAID' | 'SETTLED';
export interface OrderRow {
  id: string; projectId: string; type: OrderType; number: string; concept: string; counterparty: string | null; vendorId: string | null; teamMemberId: string | null; billId: string | null;
  category: ExpenseCategory | null; amount: string; requestDate: string; scheduledDate: string | null; status: OrderStatus; requestedBy: string | null; decidedBy: string | null; decidedAt: string | null;
  reason: string | null; notes: string | null; settled: string; balance: string; state: OrderState;
  companyId?: string; projectName?: string; projectCode?: string; currency?: Currency; clientName?: string; billNumber?: string | null; vendorName?: string | null; teamMemberName?: string | null;
  requestedByName?: string | null; decidedByName?: string | null; payee?: string | null;
}
export interface OrderDetail extends OrderRow { budget: string; available: string | null; billRoom: string | null; payments: PaymentRow[]; expenses: ExpenseRow[]; canApprove: boolean }
export interface VendorRow { id: string; companyId: string | null; name: string; taxId: string | null; category: string | null; contact: string | null; email: string | null; phone: string | null; paymentTerms: string | null; active: boolean; paidCop: string; paidUsd: string }
export interface CostsSummary { currency: Currency; paid: string; budget: string; committed: string; available: string; team: number }
export interface TreasuryData {
  currency: Currency; cutoff: string;
  kpis: { incoming: string; outgoing: string; net: string; forecast: string };
  schedule: { income: string; expense: string; net: string };
  flow: { month: string; in: string; out: string }[];
  calendar: { id: string; number: string; type: OrderType; concept: string; projectId: string; projectName: string; companyId: string | null; date: string; balance: string; state: OrderState }[];
}
export interface DocVersion { id: string; documentId: string; version: number; fileName: string; mime: string; size: number; uploadedAt: string }
export interface DocumentRow { id: string; projectId: string | null; contractId: string | null; folderId: string | null; kind: DocumentKind; name: string; required: boolean; dueDate: string | null; currentVersion: number; versions: DocVersion[] }
export interface DocumentFolder { id: string; name: string; parentId: string | null }

export interface ProjectDetail extends ProjectRow {
  contractCode: string | null; contractName: string | null; contractAmount: string | null;
  members: MemberRow[];
  documents: DocumentRow[];
  cutoff?: string;
  metrics?: Metrics & { committed?: string };
  instalments?: InstalmentRow[];
  bills?: BillRow[];
  payments?: PaymentRow[];
  expenses?: ExpenseRow[];
}

export type ClientType = 'PUBLIC' | 'PRIVATE' | 'INTERNATIONAL';
export interface ClientRow { id: string; companyId: string; name: string; taxId: string | null; type: ClientType; sector: string | null; city: string | null; country: string | null; contracts: number; projects: number }
export type ContractStatus = 'DRAFT' | 'ACTIVE' | 'SUSPENDED' | 'LIQUIDATED';
export interface ContractRow {
  engagement: 'DIRECT' | 'SUBCONTRACT'; beneficiaryId: string | null; beneficiaryName: string | null;
  parentCode: string | null; parentAmount: string | null; parentCurrency: Currency | null;
  id: string; companyId: string; clientId: string; clientName: string; code: string; name: string; type: string; currency: Currency; amount: string; baseAmount: string; startDate: string; endDate: string | null;
  status: ContractStatus; supervisor: string | null; notes: string | null; secopRef: string | null; cdp: string | null; rp: string | null; quoteId: string | null;
  allocated: string; available: string; valueAtCutoff?: string; amendments?: number;
}
export interface AmendmentRow {
  id: string; contractId: string; projectId: string | null; quoteId: string | null; reference: string; type: AmendmentType; amount: string; previousValue: string; newValue: string;
  previousEndDate: string | null; newEndDate: string | null; effectiveDate: string; reason: string; evidence: string; createdAt: string; projectName: string | null; quoteNumber: string | null;
}

export interface OpportunityRow {
  id: string; companyId: string; clientId: string; clientName: string; name: string; ownerId: string | null; ownerName: string | null; stage: OppStage; currency: Currency;
  value: string; probability: number; expectedClose: string | null; nextContact: string | null; notes: string | null; lossReason: string | null; closedAt: string | null; quotes: number;
}
export interface QuoteLineRow { id?: string; description: string; quantity: string; unitPrice: string; discountPct: string; taxPct: string; position?: number }
export interface QuoteRow {
  id: string; companyId: string; clientId: string; clientName: string; opportunityId: string | null; opportunityName: string | null; rootId: string | null; number: string; version: number;
  concept: string; currency: Currency; issueDate: string; validUntil: string; paymentTerms: string | null; notes: string | null; status: QuoteStatus; state: QuoteStatus;
  subtotal: string; discount: string; tax: string; total: string; sentAt: string | null; decidedAt: string | null; evidence: string | null; reason: string | null;
  contractId: string | null; contractCode: string | null; amendmentId: string | null; changeId?: string | null;
}
export interface QuoteDetail extends Omit<QuoteRow, 'clientName' | 'opportunityName' | 'contractCode'> {
  lines: QuoteLineRow[]; client: { id: string; name: string; taxId: string | null };
  opportunity: { id: string; name: string; stage: OppStage } | null; contract: { id: string; code: string; status: ContractStatus } | null;
  versions: { id: string; version: number; status: QuoteStatus; state: QuoteStatus; total: string; issueDate: string; validUntil: string }[];
}
export type Engagement = 'CONTRACTOR' | 'EMPLOYEE' | 'VENDOR' | 'OTHER';
export interface TeamMember { id: string; name: string; specialty: string | null; email: string | null; taxId: string | null; active: boolean; engagement?: Engagement; paidCop?: string; paidUsd?: string }

export interface ReceivablesData {
  currency: Currency; cutoff: string;
  summary: { receivable: string; overdue: string; current: string; toBill: string; aging: Record<AgingBucket, string>; brokenCommitments?: number };
  rows: { id: string; name: string; companyId: string; projectId: string; projectName: string; projectCode: string; clientName: string; amount: string; balance: string; issueDate: string; dueDate: string; daysLate: number; bucket: AgingBucket; state: InstalmentState; billId: string | null; billNumber: string | null; billStatus: BillStatus | null; filingNumber: string | null; commitment: { id: string; promisedDate: string; amount: string; state: CommitmentStatus } | null }[];
  toBill: { id: string; name: string; companyId?: string | null; projectId: string; projectName: string; projectCode?: string; amount: string; issueDate: string | null; dueDate: string | null; draftBillId?: string | null; draftNumber?: string | null }[];
}

/* ───────── Operations (M3) ───────── */

export interface MemberRow { id: string; name: string; role: Role; projectRole: ProjectRole; roleLabel: string | null; dedication: number; active: boolean; addedAt: string | null }
export interface TaskRow {
  id: string; projectId: string; projectName?: string; projectCode?: string; companyId?: string; title: string; ownerId: string | null; ownerName: string | null;
  priority: TaskPriority; status: TaskStatus; startDate: string | null; dueDate: string | null; progress: number; weight: string; estimatedHours: string | null; dependsOnId: string | null; notes: string | null;
}
export interface DeliverableRow {
  id: string; projectId: string; name: string; ownerId: string | null; ownerName: string | null; dueDate: string | null; status: DeliverableStatus; instalmentId: string | null; instalmentName: string | null;
  referenceValue?: string | null; criteria: string | null; evidence: string | null; acceptedAt: string | null; counts: boolean;
}
export type ChangeType = 'NEW_DEVELOPMENT' | 'SUPPORT' | 'WARRANTY' | 'EVOLUTIVE' | 'SCOPE';
export type ChangeStatus = 'ANALYSIS' | 'QUOTED' | 'APPROVED' | 'IN_DEVELOPMENT' | 'IMPLEMENTED' | 'REJECTED';
export type ChangeBilling = 'UNBILLED' | 'BILLED' | 'PAID' | 'NO_COST';
export interface ChangeRow {
  id: string; projectId: string; name: string; type: ChangeType; status: ChangeStatus; ownerId: string | null; ownerName: string | null; dueDate: string | null; hours: string | null;
  quotedValue?: string; amendmentId: string | null; amendmentRef: string | null; billing: ChangeBilling; scope: string | null; quote: { id: string; number: string; version: number; status: QuoteStatus } | null;
}
export interface HourRow { id: string; projectId: string; userId: string; userName: string; taskId: string | null; taskTitle: string | null; date: string; hours: string; rate?: string; billable: boolean; status: 'PENDING' | 'APPROVED' | 'REJECTED'; note: string | null }
export interface RiskRow { id: string; projectId: string; name: string; probability: Risk; impact: Risk; ownerId: string | null; ownerName: string | null; reviewDate: string | null; status: 'OPEN' | 'MITIGATING' | 'CLOSED'; plan: string | null }
export interface HistoryRow { id: number; at: string; userId: string | null; userName: string | null; action: string; entity: string; entityId: string | null; summary: string | null }
