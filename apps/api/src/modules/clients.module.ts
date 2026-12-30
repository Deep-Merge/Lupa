import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { ContractImportController } from './contract-import.js';
import { z } from 'zod';
import { Decimal } from 'decimal.js';
import {
  D, balance, checkAmendment, checkContract, checkContractEdit, contractValueAt, inCompany, instalmentState, isIssued, seesMoney, sum, type CompanyScope, type Currency,
  canView, canWrite, isOwnParty, partyTaxId, resolveParty, sameParty,
} from '@lupa/core';
import {
  amendments, bills, clients, companies, contacts, contracts, documents, instalments, opportunities, payments, projects, quotes,
} from '../db/schema.js';
import {
  Area, AuditService, InScope, type AuthUser, type Db, type Tx, fail, inScope, notFound, RuleException, targetCompany, todayBogota, uniqueViolation,
} from '../common/common.js';
import { Cur, DayStr, LedgerService, Money, patchOf } from '../common/ledger.js';

const ClientIn = z.object({
  companyId: z.uuid().nullish(),
  name: z.string().trim().min(2).max(160),
  taxId: z.string().trim().max(40).nullish(),
  type: z.enum(['PUBLIC', 'PRIVATE', 'INTERNATIONAL']).default('PRIVATE'),
  sector: z.string().trim().max(80).nullish(),
  city: z.string().trim().max(80).nullish(),
  country: z.string().trim().min(2).max(60).default('Colombia'),
  address: z.string().trim().max(200).nullish(),
  email: z.email().nullish().or(z.literal('')),
  phone: z.string().trim().max(40).nullish(),
  notes: z.string().max(2000).nullish(),
});
/** A client never moves to another company. */
const ClientPatch = patchOf(ClientIn.omit({ companyId: true }));
const cleanClient = <T extends { email?: string | null }>(b: T) => ({ ...b, ...(b.email !== undefined ? { email: b.email || null } : {}) });
const ContactIn = z.object({
  name: z.string().trim().min(2).max(120),
  position: z.string().trim().max(120).nullish(),
  email: z.email().nullish().or(z.literal('')),
  phone: z.string().trim().max(40).nullish(),
  isPrimary: z.boolean().optional(),
});

/** The client, if it belongs to a company in scope. Otherwise 404. */
export async function clientInScope(db: Tx, scope: CompanyScope, id: string | null | undefined) {
  if (!id) throw notFound();
  const [c] = await db.select().from(clients).where(eq(clients.id, id));
  if (!c || !inCompany(scope, c.companyId)) throw notFound();
  return c;
}

export async function activeCompany(db: Db, id: string) {
  const [c] = await db.select({ id: companies.id, active: companies.active }).from(companies).where(eq(companies.id, id));
  if (!c) throw notFound();
  if (!c.active) fail('companyInactive');
}

@Area('clients')
@Controller('clients')
export class ClientsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService, private readonly ledger: LedgerService) {}

  @Get()
  async list(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope) {
    const visible = await this.ledger.visibleProjectIds(u);
    const assigned = visible ? sql`and k.id in ${visible.length ? visible : sql`(null)`}` : sql``;
    return this.db
      .select({
        id: clients.id, companyId: clients.companyId, name: clients.name, taxId: clients.taxId, type: clients.type, sector: clients.sector, city: clients.city, country: clients.country,
        // Qualified by hand: in a one-table query drizzle prints bare column names, which the subquery would misread.
        contracts: canView(u, 'contracts') ? sql<number>`(select count(*)::int from contracts k where k.client_id = clients.id)` : sql<number>`0`,
        projects: canView(u, 'projects') ? sql<number>`(select count(*)::int from projects k where k.client_id = clients.id ${assigned})` : sql<number>`0`,
      })
      .from(clients)
      .where(inScope(clients.companyId, scope))
      .orderBy(asc(clients.name));
  }

  @Get(':id')
  async get(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string) {
    const c = await clientInScope(this.db, scope, id);
    const visible = await this.ledger.visibleProjectIds(u);
    const [cs, ks, ps] = await Promise.all([
      this.db.select().from(contacts).where(eq(contacts.clientId, id)).orderBy(asc(contacts.name)),
      this.db.select().from(contracts).where(eq(contracts.clientId, id)).orderBy(asc(contracts.startDate)),
      this.db.select({ id: projects.id, code: projects.code, name: projects.name, status: projects.status, currency: projects.currency, amount: projects.amount }).from(projects).where(eq(projects.clientId, id)),
    ]);
    return { ...c, contacts: cs, contracts: canView(u, 'contracts') ? ks : [],
      projects: canView(u, 'projects') ? ps.filter((p) => !visible || visible.includes(p.id)) : [] };
  }

  /** Client 360: counts, receivables per currency at the cut-off, and the projects. Money only for roles that see it. */
  @Get(':id/summary')
  async summary(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Query('cutoff') cutoffQ?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const c = await clientInScope(this.db, scope, id);
    const [primary] = await this.db.select().from(contacts).where(eq(contacts.clientId, id)).orderBy(desc(contacts.isPrimary), asc(contacts.name)).limit(1);
    const count = (t: typeof contracts | typeof opportunities | typeof quotes) => this.db.select({ n: sql<number>`count(*)::int` }).from(t).where(eq(t.clientId, id)).then((r) => r[0].n);
    const [nContracts, nOpps, nQuotes] = await Promise.all([
      canView(u, 'contracts') ? count(contracts) : 0, canView(u, 'opportunities') ? count(opportunities) : 0, canView(u, 'quotes') ? count(quotes) : 0,
    ]);
    const visible = await this.ledger.visibleProjectIds(u);
    const l = await this.ledger.load({ clientId: id, companies: scope, projectIds: visible ?? undefined });
    const receivable: Record<Currency, string> = { COP: '0.00', USD: '0.00' };
    const overdue: Record<Currency, string> = { COP: '0.00', USD: '0.00' };
    if (seesMoney(u.role)) {
      for (const cur of ['COP', 'USD'] as const) {
        const ins = l.instalments.filter((i) => isIssued(i, cutoff) && l.projectRows.find((p) => p.id === i.projectId)?.currency === cur);
        receivable[cur] = sum(ins, (i) => balance(i, l.payments, cutoff)).toFixed(2);
        overdue[cur] = sum(ins.filter((i) => instalmentState(i, l.payments, cutoff) === 'OVERDUE'), (i) => balance(i, l.payments, cutoff)).toFixed(2);
      }
    }
    return {
      client: c, contact: primary ?? null, cutoff,
      counts: { contracts: nContracts, projects: canView(u, 'projects') ? l.projectRows.length : 0, opportunities: nOpps, quotes: nQuotes },
      receivable: seesMoney(u.role) ? receivable : null,
      overdue: seesMoney(u.role) ? overdue : null,
      projects: canView(u, 'projects') ? l.projectRows.map((p) => ({ id: p.id, code: p.code, name: p.name, status: p.status, progress: p.progress, currency: p.currency, ...(seesMoney(u.role) ? { amount: p.amount } : {}) })) : [],
    };
  }

  /**
   * Client portal preview: what the client would see. Projects, progress, collection invoices and documents.
   * Never costs, rates, budgets or margins.
   */
  @Get(':id/portal')
  async portal(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Query('cutoff') cutoffQ?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const c = await clientInScope(this.db, scope, id);
    const [co] = await this.db.select({ name: companies.name, shortName: companies.shortName }).from(companies).where(eq(companies.id, c.companyId));
    const visible = canView(u, 'projects') ? await this.ledger.visibleProjectIds(u) : [];
    const ps = await this.db.select({ id: projects.id, code: projects.code, name: projects.name, status: projects.status, progress: projects.progress, currency: projects.currency, startDate: projects.startDate, endDate: projects.endDate })
      .from(projects).where(and(eq(projects.clientId, id), ne(projects.status, 'PLANNING'), visible ? inArray(projects.id, visible) : undefined));
    const ids = ps.map((p) => p.id);
    const [bs, ins, pays, docs] = ids.length ? await Promise.all([
      this.db.select({ id: bills.id, projectId: bills.projectId, instalmentId: bills.instalmentId, number: bills.number, amount: bills.amount, issueDate: bills.issueDate, status: bills.status, filingNumber: bills.filingNumber })
        .from(bills).where(and(inArray(bills.projectId, ids), ne(bills.status, 'DRAFT'), ne(bills.status, 'CANCELLED'))),
      this.db.select().from(instalments).where(inArray(instalments.projectId, ids)),
      this.db.select().from(payments).where(inArray(payments.projectId, ids)),
      this.db.select({ id: documents.id, projectId: documents.projectId, name: documents.name, kind: documents.kind, currentVersion: documents.currentVersion })
        .from(documents).where(and(inArray(documents.projectId, ids), inArray(documents.kind, ['CONTRACT', 'MINUTES', 'REPORT', 'BILL']))),
    ]) : [[], [], [], []];
    await this.audit.log(u, 'portalPreview', 'client', id, c.name, undefined, { companyId: c.companyId });
    return {
      company: co, client: { id: c.id, name: c.name }, cutoff,
      projects: ps,
      bills: canView(u, 'billing') ? bs.map((b) => {
        const i = ins.find((x) => x.id === b.instalmentId);
        return { ...b, dueDate: i?.dueDate ?? null, balance: i ? balance(i, pays, cutoff).toFixed(2) : b.amount, state: i ? instalmentState(i, pays, cutoff) : null, currency: ps.find((p) => p.id === b.projectId)?.currency };
      }) : [],
      documents: canView(u, 'documents') ? docs.filter((d) => d.currentVersion > 0) : [],
    };
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: ClientIn }) b: z.infer<typeof ClientIn>) {
    const companyId = targetCompany(scope, b.companyId);
    await activeCompany(this.db, companyId);
    try {
      const [c] = await this.db.insert(clients).values({ ...cleanClient(b), companyId }).returning();
      await this.audit.log(u, 'create', 'client', c.id, c.name, undefined, { companyId });
      return c;
    } catch (e) {
      if (uniqueViolation(e)) throw new RuleException('duplicateClient');
      throw e;
    }
  }

  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: ClientPatch }) b: z.infer<typeof ClientPatch>) {
    const cur = await clientInScope(this.db, scope, id);
    try {
      const [c] = await this.db.update(clients).set(cleanClient(b)).where(eq(clients.id, id)).returning();
      await this.audit.log(u, 'update', 'client', id, c.name, b, { companyId: cur.companyId });
      return c;
    } catch (e) {
      if (uniqueViolation(e)) throw new RuleException('duplicateClient');
      throw e;
    }
  }

  @Post(':id/contacts')
  async addContact(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: ContactIn }) b: z.infer<typeof ContactIn>) {
    const cl = await clientInScope(this.db, scope, id);
    const [c] = await this.db.insert(contacts).values({ ...b, email: b.email || null, clientId: id }).returning();
    await this.audit.log(u, 'create', 'contact', c.id, c.name, undefined, { companyId: cl.companyId });
    return c;
  }

  @Patch(':id/contacts/:cid')
  async editContact(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Param('cid') cid: string, @Body({ schema: patchOf(ContactIn) }) b: Partial<z.infer<typeof ContactIn>>) {
    const cl = await clientInScope(this.db, scope, id);
    const [c] = await this.db.update(contacts).set({ ...b, ...(b.email !== undefined ? { email: b.email || null } : {}) })
      .where(and(eq(contacts.id, cid), eq(contacts.clientId, id))).returning();
    if (!c) throw notFound();
    await this.audit.log(u, 'update', 'contact', cid, c.name, b, { companyId: cl.companyId });
    return c;
  }

  @Delete(':id/contacts/:cid')
  @HttpCode(204)
  async removeContact(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Param('cid') cid: string) {
    const cl = await clientInScope(this.db, scope, id);
    const gone = await this.db.delete(contacts).where(and(eq(contacts.id, cid), eq(contacts.clientId, id))).returning({ id: contacts.id });
    if (!gone.length) throw notFound();
    await this.audit.log(u, 'delete', 'contact', cid, undefined, undefined, { companyId: cl.companyId });
  }
}

const ContractIn = z.object({
  clientId: z.uuid(),
  engagement: z.enum(['DIRECT', 'SUBCONTRACT']).default('DIRECT'),
  beneficiaryId: z.uuid().nullish(),
  parentCode: z.string().trim().max(80).nullish(),
  parentAmount: Money.nullish(),
  parentCurrency: Cur.nullish(),
  code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(200),
  type: z.enum(['SERVICES', 'CONSULTING', 'LICENSE', 'SUPPLY', 'SUPPORT', 'OTHER']),
  currency: Cur,
  amount: Money,
  startDate: DayStr,
  endDate: DayStr.nullish(),
  status: z.enum(['DRAFT', 'ACTIVE', 'SUSPENDED', 'LIQUIDATED']).optional(),
  supervisor: z.string().trim().max(120).nullish(),
  secopRef: z.string().trim().max(80).nullish(),
  cdp: z.string().trim().max(40).nullish(),
  rp: z.string().trim().max(40).nullish(),
  notes: z.string().max(2000).nullish(),
});
type ContractBody = z.infer<typeof ContractIn>;
const PartyIn = z.union([
  z.strictObject({
    id: z.uuid(),
    expected: z.strictObject({ name: z.string(), taxId: z.string().nullable() }).optional(),
  }),
  ClientIn.pick({ name: true, taxId: true, type: true, country: true }).strict(),
]);
const ReviewedContract = ContractIn.omit({ clientId: true, beneficiaryId: true }).extend({
  companyId: z.uuid(), payer: PartyIn, beneficiary: PartyIn.nullish(),
  startDate: z.iso.date(), endDate: z.iso.date().nullish(),
}).strict();
const beneficiary = alias(clients, 'beneficiary');

/** Only clientId and amount feed the ledger. The main agreement is contextual. */
async function engagementFields(db: Tx, companyId: string, input: Pick<ContractBody,
  'engagement' | 'clientId' | 'beneficiaryId' | 'parentCode' | 'parentAmount' | 'parentCurrency' | 'currency'
>) {
  if (input.engagement === 'DIRECT') {
    return { beneficiaryId: null, parentCode: null, parentAmount: null, parentCurrency: null };
  }
  if (!input.beneficiaryId) throw new RuleException('beneficiaryRequired');
  if (input.beneficiaryId.toLowerCase() === input.clientId.toLowerCase()) fail('beneficiaryIsPayer');
  const entity = await clientInScope(db, [companyId], input.beneficiaryId);
  const parentAmount = input.parentAmount ?? null;
  if (parentAmount !== null && D(parentAmount).lte(0)) fail('amountPositive');
  return {
    beneficiaryId: entity.id,
    parentCode: input.parentCode || null,
    parentAmount,
    parentCurrency: parentAmount === null ? null : (input.parentCurrency ?? input.currency),
  };
}

const AmendmentIn = z.object({
  type: z.enum(['ADDITION', 'REDUCTION', 'EXTENSION']),
  reference: z.string().trim().min(2).max(60),
  amount: Money.default('0'),
  projectId: z.uuid().nullish(),
  effectiveDate: DayStr,
  newEndDate: DayStr.nullish(),
  reason: z.string().trim().min(5).max(2000),
  evidence: z.string().trim().min(3).max(500),
  quoteId: z.uuid().nullish(),
});
export type AmendmentBody = z.infer<typeof AmendmentIn>;

/**
 * Records an amendment and applies it to the contract (and project) value and end date, in one transaction.
 * Shared by the contracts screen and by "register addition" on an accepted change quote.
 */
export async function applyAmendment(db: Db, audit: AuditService, u: AuthUser, contractId: string, b: AmendmentBody, cutoff: string) {
  return db.transaction(async (tx) => {
    const [k] = await tx.select().from(contracts).where(eq(contracts.id, contractId)).for('update');
    if (!k) throw notFound();
    const ps = await tx.select().from(projects).where(eq(projects.contractId, contractId));
    const ins = ps.length ? await tx.select().from(instalments).where(inArray(instalments.projectId, ps.map((p) => p.id))) : [];
    fail(checkAmendment(b, {
      contract: k, cutoff,
      projects: ps.map((p) => ({ id: p.id, amount: p.amount, scheduled: sum(ins.filter((i) => i.projectId === p.id && i.status !== 'CANCELLED'), (i) => i.amount).toFixed(2) })),
    }));
    const delta = b.type === 'ADDITION' ? D(b.amount) : b.type === 'REDUCTION' ? D(b.amount).neg() : D(0);
    const newValue = D(k.amount).plus(delta).toFixed(2);
    const newEnd = b.newEndDate ?? k.endDate;
    const [a] = await tx.insert(amendments).values({
      companyId: k.companyId, contractId, projectId: b.type === 'EXTENSION' ? null : b.projectId ?? null, quoteId: b.quoteId ?? null,
      reference: b.reference, type: b.type, amount: b.type === 'EXTENSION' ? '0' : b.amount, previousValue: k.amount, newValue,
      previousEndDate: k.endDate, newEndDate: b.newEndDate ?? null, effectiveDate: b.effectiveDate, reason: b.reason, evidence: b.evidence, createdBy: u.id,
    }).returning();
    await tx.update(contracts).set({ amount: newValue, endDate: newEnd }).where(eq(contracts.id, contractId));
    if (b.projectId && b.type !== 'EXTENSION') {
      const p = ps.find((x) => x.id === b.projectId)!;
      await tx.update(projects).set({ amount: D(p.amount).plus(delta).toFixed(2), ...(b.newEndDate ? { endDate: b.newEndDate } : {}) }).where(eq(projects.id, p.id));
    }
    await audit.log(u, `amendment:${b.type}`, 'contract', contractId, `${k.code} · ${b.reference} · ${b.type === 'EXTENSION' ? newEnd : delta.toFixed(2)}`, b, { companyId: k.companyId, tx });
    return a;
  });
}

@Area('contracts')
@Controller('contracts')
export class ContractsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService, private readonly ledger: LedgerService) {}

  private withNames() {
    return this.db.select({ c: contracts, clientName: clients.name, beneficiaryName: beneficiary.name })
      .from(contracts).innerJoin(clients, eq(clients.id, contracts.clientId))
      .leftJoin(beneficiary, and(eq(beneficiary.id, contracts.beneficiaryId), eq(beneficiary.companyId, contracts.companyId)));
  }

  @Get()
  async list(@InScope() scope: CompanyScope, @Query('cutoff') cutoffQ?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const am = await this.db.select({ contractId: amendments.contractId, type: amendments.type, amount: amendments.amount, effectiveDate: amendments.effectiveDate })
      .from(amendments).where(inScope(amendments.companyId, scope));
    const rows = await this.withNames()
      .where(inScope(contracts.companyId, scope))
      .orderBy(asc(contracts.startDate));
    const ps = await this.db.select({ contractId: projects.contractId, amount: projects.amount }).from(projects).where(inScope(projects.companyId, scope));
    return rows.map(({ c, clientName, beneficiaryName }) => {
      const allocated = sum(ps.filter((p) => p.contractId === c.id), (p) => p.amount);
      const mine = am.filter((a) => a.contractId === c.id);
      return {
        ...c, clientName, beneficiaryName, allocated: allocated.toFixed(2), available: new Decimal(c.amount).minus(allocated).toFixed(2),
        valueAtCutoff: contractValueAt(c.baseAmount, mine, cutoff), amendments: mine.length,
      };
    });
  }

  private async contractInScope(scope: CompanyScope, id: string, tx?: Tx) {
    const query = (tx ?? this.db).select().from(contracts).where(and(eq(contracts.id, id), inScope(contracts.companyId, scope)));
    const [c] = await (tx ? query.for('update') : query);
    if (!c) throw notFound();
    return c;
  }

  @Get(':id')
  async get(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string) {
    const [row] = await this.withNames().where(and(eq(contracts.id, id), inScope(contracts.companyId, scope)));
    if (!row) throw notFound();
    const { c, clientName, beneficiaryName } = row;
    const ps = await this.db.select().from(projects).where(eq(projects.contractId, id));
    const allocated = sum(ps, (p) => p.amount);
    const visible = canView(u, 'projects') ? await this.ledger.visibleProjectIds(u) : [];
    return { ...c, clientName, beneficiaryName, projects: ps.filter((p) => !visible || visible.includes(p.id)),
      allocated: allocated.toFixed(2), available: new Decimal(c.amount).minus(allocated).toFixed(2) };
  }

  /** History: every amendment, oldest first, with the project it went to. */
  @Get(':id/amendments')
  async history(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string) {
    await this.contractInScope(scope, id);
    const visible = canView(u, 'projects') ? await this.ledger.visibleProjectIds(u) : [];
    return this.db.select({ a: amendments, projectName: projects.name, quoteNumber: quotes.number })
      .from(amendments).leftJoin(projects, eq(projects.id, amendments.projectId)).leftJoin(quotes, eq(quotes.id, amendments.quoteId))
      .where(eq(amendments.contractId, id)).orderBy(asc(amendments.effectiveDate), asc(amendments.createdAt))
      .then((rows) => rows.map((r) => ({ ...r.a, projectName: visible && (!r.a.projectId || !visible.includes(r.a.projectId)) ? null : r.projectName,
        quoteNumber: canView(u, 'quotes') ? r.quoteNumber : null })));
  }

  @Post(':id/amendments')
  async amend(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: AmendmentIn }) b: AmendmentBody, @Query('cutoff') cutoffQ?: string) {
    await this.contractInScope(scope, id);
    if (b.quoteId) fail('quoteFromChange');
    if (b.projectId && !canWrite(u, 'projects')) fail('forbidden');
    return applyAmendment(this.db, this.audit, u, id, b, cutoffQ ?? todayBogota());
  }

  private async insertContract(tx: Tx, u: AuthUser, companyId: string, b: ContractBody) {
    fail(checkContract(b));
    const fields = await engagementFields(tx, companyId, b);
    try {
      const [c] = await tx.insert(contracts).values({ ...b, ...fields, baseAmount: b.amount, companyId }).returning();
      await this.audit.log(u, 'create', 'contract', c.id, `${c.code} · ${c.name}`, undefined, { companyId, tx });
      return c;
    } catch (e) {
      if (uniqueViolation(e)) throw new RuleException('duplicateCode');
      throw e;
    }
  }

  /** A contract belongs to its client's company. */
  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: ContractIn }) b: ContractBody) {
    const client = await clientInScope(this.db, scope, b.clientId);
    await activeCompany(this.db, client.companyId);
    return this.db.transaction((tx) => this.insertContract(tx, u, client.companyId, b));
  }

  /** Save only the reviewed form. The PDF reader has no write access to this workflow. */
  @Post('from-pdf')
  async createReviewed(
    @CurrentUser() u: AuthUser, @InScope() scope: CompanyScope,
    @Body({ schema: ReviewedContract }) body: z.infer<typeof ReviewedContract>,
  ) {
    const { payer, beneficiary: endClient, companyId: requested, ...terms } = body;
    const companyId = targetCompany(scope, requested);
    if (terms.engagement === 'DIRECT' && endClient) throw new RuleException('partyConflict');
    if (terms.engagement === 'SUBCONTRACT' && !endClient) throw new RuleException('beneficiaryRequired');

    return this.db.transaction(async (tx) => {
      // Serialize competing imports for this one company, then read fresh identities under the lock.
      const [own] = await tx.select({
        name: companies.name, shortName: companies.shortName, taxId: companies.taxId, country: companies.country, active: companies.active,
      }).from(companies).where(eq(companies.id, companyId)).for('update');
      if (!own) throw notFound();
      if (!own.active) throw new RuleException('companyInactive');
      const identity = { id: clients.id, name: clients.name, taxId: clients.taxId, country: clients.country };
      const roster = await tx.select(identity).from(clients).where(eq(clients.companyId, companyId)).for('share');
      const resolve = async (candidate: z.infer<typeof PartyIn>) => {
        if ('id' in candidate) {
          const row = roster.find((c) => c.id === candidate.id.toLowerCase());
          if (!row) throw notFound();
          if (isOwnParty(row, own)) throw new RuleException('partyIsCompany');
          const expected = candidate.expected;
          if (expected && (row.name !== expected.name || row.taxId !== expected.taxId)) {
            throw new RuleException('partyConflict');
          }
          return row;
        }
        const colombian = /^(co|col|colombia)$/i.test(candidate.country);
        if ((candidate.type === 'INTERNATIONAL') === colombian) throw new RuleException('partyCountryRequired');
        const decision = resolveParty(candidate, roster, own);
        if (decision.kind === 'error') throw new RuleException(decision.error);
        if (decision.kind === 'existing') return roster.find((c) => c.id === decision.id)!;
        if (!canWrite(u, 'clients')) throw new RuleException('forbidden', 403);
        try {
          const [c] = await tx.insert(clients).values({
            ...candidate, taxId: partyTaxId(candidate), companyId,
          }).returning(identity);
          roster.push(c);
          await this.audit.log(u, 'create', 'client', c.id, c.name, undefined, { companyId, tx });
          return c;
        } catch (e) {
          if (uniqueViolation(e)) throw new RuleException('duplicateClient');
          throw e;
        }
      };
      const client = await resolve(payer);
      const entity = endClient ? await resolve(endClient) : null;
      if (entity && (client.id === entity.id || sameParty(client, entity))) throw new RuleException('beneficiaryIsPayer');
      return this.insertContract(tx, u, companyId, { ...terms, clientId: client.id, beneficiaryId: entity?.id ?? null });
    });
  }

  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(ContractIn) }) b: Partial<ContractBody>) {
    try {
      return await this.db.transaction(async (tx) => {
        // Validate the merged record under the same lock used by amendments.
        const cur = await this.contractInScope(scope, id, tx);
        const next = { ...cur, ...b };
        fail(checkContract(next));
        fail(checkContractEdit(cur, b));
        if (next.clientId !== cur.clientId) {
          const client = await clientInScope(tx, scope, next.clientId);
          if (client.companyId !== cur.companyId) fail('companyLocked');
        }
        const ps = await tx.select({ amount: projects.amount }).from(projects).where(eq(projects.contractId, id));
        if (b.amount && sum(ps, (p) => p.amount).gt(new Decimal(b.amount))) fail('contractExceeded');
        if (ps.length && (next.currency !== cur.currency || next.clientId !== cur.clientId)) fail('contractMismatch');
        const fields = await engagementFields(tx, cur.companyId, next);
        const patch = { ...b, ...fields, ...(cur.status === 'DRAFT' && b.amount ? { baseAmount: b.amount } : {}) };
        const [c] = await tx.update(contracts).set(patch).where(eq(contracts.id, id)).returning();
        await this.audit.log(u, 'update', 'contract', id, `${c.code} · ${c.name}`, patch, { companyId: c.companyId, tx });
        return c;
      });
    } catch (e) {
      if (uniqueViolation(e)) throw new RuleException('duplicateCode');
      throw e;
    }
  }
}

@Module({ controllers: [ClientsController, ContractsController, ContractImportController] })
export class ClientsModule {}
