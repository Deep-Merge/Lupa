import type { AgingBucket, AmendmentType, Currency, InstalmentState, Metrics, OppStage, QuoteStatus, Role } from '@lupa/core';

export type Locale = 'es' | 'en';
export interface User { id: string; email: string; name: string; role: Role; locale: Locale; companyId: string | null }

export interface Company {
  id: string; name: string; shortName: string; taxId: string; city: string | null; country: string; address: string | null; email: string | null; phone: string | null;
  baseCurrency: Currency; timezone: string; billPrefix: string; paymentTermDays: number; taxInfo: string | null; bankInfo: string | null; active: boolean;
  clients: number; contracts: number; projects: number;
}
export interface Me { user: User; mfaEnabled: boolean }

export interface Alert {
  kind: 'overdue' | 'dueSoon' | 'toBill' | 'missingDoc' | 'billObserved';
  severity: 'high' | 'medium' | 'low';
  projectId: string; projectName: string; refId: string; label: string; date: string | null;
  amount?: string; currency?: Currency; days?: number;
}

export interface DashboardData {
  currency: Currency; cutoff: string; clientId: string | null;
  currencies: Record<Currency, number>;
  metrics: Metrics | null;
  flow: { month: string; in: string; out: string }[];
  projects: { id: string; companyId?: string; code: string; name: string; clientName: string; progress: number; risk: Risk; status: ProjectStatus; amount?: string; received?: string; receivable?: string; overdue?: string; collected?: number }[];
  upcoming: { id: string; name: string; projectId: string; projectName: string; dueDate: string; state: InstalmentState; balance: string }[];
  alerts: Alert[];
  byCompany: { id: string; name: string; shortName: string; projects: number; contracted: string; received: string; receivable: string; overdue: string }[];
}

export type Risk = 'LOW' | 'MEDIUM' | 'HIGH';
export type ProjectStatus = 'PLANNING' | 'ACTIVE' | 'PAUSED' | 'CLOSED';
export type BillStatus = 'DRAFT' | 'ISSUED' | 'FILED' | 'OBSERVED' | 'ACCEPTED' | 'CANCELLED';
export type PaymentStatus = 'RECORDED' | 'CONFIRMED' | 'RECONCILED' | 'REVERSED';
export type DocumentKind = 'CONTRACT' | 'BILL_SUPPORT' | 'MINUTES' | 'BILL' | 'RECEIPT' | 'REPORT' | 'OTHER';

export interface ProjectRow {
  id: string; companyId: string; clientId: string; contractId: string | null; code: string; name: string; description: string | null; currency: Currency;
  amount?: string; costBudget?: string; leadId: string | null; leadName: string | null; clientName: string | null; startDate: string | null; endDate: string | null;
  progress: number; risk: Risk; status: ProjectStatus; received?: string; receivable?: string; overdue?: string; billed?: string; cost?: string; applied?: string;
}

export interface InstalmentRow { id: string; projectId: string; name: string; amount: string; issueDate: string; dueDate: string; status: 'PLANNED' | 'ISSUED' | 'CANCELLED'; state: InstalmentState; settled: string; balance: string }
export interface BillSupport { id: string; billId: string; kind: 'REPORT' | 'SUPERVISOR_CERT' | 'PILA' | 'RUT' | 'OTHER'; done: boolean; documentId: string | null }
export interface BillRow { id: string; companyId?: string; projectId: string; instalmentId: string; number: string; amount: string; issueDate: string; concept: string | null; status: BillStatus; filingNumber: string | null; filedAt: string | null; observation: string | null; supports?: BillSupport[]; projectName?: string; projectCode?: string; currency?: Currency; clientName?: string; instalmentName?: string; dueDate?: string; supportsDone?: number; supportsTotal?: number }
export interface PaymentRow { id: string; companyId?: string; projectId: string; direction: 'IN' | 'OUT'; instalmentId: string | null; teamMemberId: string | null; expenseId: string | null; amount: string; withholding: string; date: string; reference: string; method: string | null; notes: string | null; status: PaymentStatus; reversalReason: string | null; projectName?: string; projectCode?: string; currency?: Currency; clientName?: string; instalmentName?: string | null; teamMemberName?: string | null }
export interface ExpenseRow { id: string; companyId?: string; projectId: string; category: 'STAFF' | 'INFRASTRUCTURE' | 'THIRD_PARTY' | 'TOOLS' | 'OTHER'; description: string; payee: string | null; teamMemberId: string | null; amount: string; date: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; projectName?: string; projectCode?: string; currency?: Currency; teamMemberName?: string | null }
export interface DocVersion { id: string; documentId: string; version: number; fileName: string; mime: string; size: number; uploadedAt: string }
export interface DocumentRow { id: string; projectId: string; kind: DocumentKind; name: string; required: boolean; dueDate: string | null; currentVersion: number; versions: DocVersion[] }

export interface ProjectDetail extends ProjectRow {
  contractCode: string | null; contractName: string | null;
  members: { id: string; name: string; role: Role }[];
  documents: DocumentRow[];
  cutoff?: string;
  metrics?: Metrics;
  instalments?: InstalmentRow[];
  bills?: BillRow[];
  payments?: PaymentRow[];
  expenses?: ExpenseRow[];
}

export type ClientType = 'PUBLIC' | 'PRIVATE' | 'INTERNATIONAL';
export interface ClientRow { id: string; companyId: string; name: string; taxId: string | null; type: ClientType; sector: string | null; city: string | null; country: string | null; contracts: number; projects: number }
export type ContractStatus = 'DRAFT' | 'ACTIVE' | 'SUSPENDED' | 'LIQUIDATED';
export interface ContractRow {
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
  contractId: string | null; contractCode: string | null; amendmentId: string | null;
}
export interface QuoteDetail extends Omit<QuoteRow, 'clientName' | 'opportunityName' | 'contractCode'> {
  lines: QuoteLineRow[]; client: { id: string; name: string; taxId: string | null };
  opportunity: { id: string; name: string; stage: OppStage } | null; contract: { id: string; code: string; status: ContractStatus } | null;
  versions: { id: string; version: number; status: QuoteStatus; state: QuoteStatus; total: string; issueDate: string; validUntil: string }[];
}
export interface TeamMember { id: string; name: string; specialty: string | null; email: string | null; taxId: string | null; active: boolean }

export interface ReceivablesData {
  currency: Currency; cutoff: string;
  summary: { receivable: string; overdue: string; current: string; toBill: string; aging: Record<AgingBucket, string> };
  rows: { id: string; name: string; companyId: string; projectId: string; projectName: string; projectCode: string; clientName: string; amount: string; balance: string; issueDate: string; dueDate: string; daysLate: number; bucket: AgingBucket; state: InstalmentState; billNumber: string | null; billStatus: BillStatus | null; filingNumber: string | null }[];
  toBill: { id: string; name: string; projectId: string; projectName: string; amount: string; issueDate: string; dueDate: string }[];
}
