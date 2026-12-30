import { Body, Controller, Get, HttpCode, Module, Param, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, asc, desc, eq, like, sql } from 'drizzle-orm';
import { z } from 'zod';
import PDFDocument from 'pdfkit';
import {
  canView, canWrite, checkLine, checkQuoteAction, formatMoney, inCompany, lineTotals, normaliseOpportunity, quoteNumber, quoteState, quoteTotals,
  type CompanyScope, type Locale, type QuoteAction, type QuoteLine,
} from '@lupa/core';
import { changes, clients, companies, contracts, opportunities, projects, quoteLines, quotes, users } from '../db/schema.js';
import {
  Area, AuditService, InScope, type AuthUser, type Db, fail, inScope, notFound, RuleException, todayBogota, uniqueViolation,
} from '../common/common.js';
import { Cur, DayStr, LedgerService, Money, patchOf } from '../common/ledger.js';
import { activeCompany, applyAmendment, clientInScope } from './clients.module.js';

const addDays = (d: string, n: number) => {
  const t = new Date(d + 'T12:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86_400_000);

/* ───────── Opportunities ───────── */

const Stage = z.enum(['NEW', 'QUALIFYING', 'DIAGNOSIS', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST']);
const OppIn = z.object({
  clientId: z.uuid(),
  name: z.string().trim().min(2).max(200),
  ownerId: z.uuid().nullish(),
  stage: Stage.default('NEW'),
  currency: Cur,
  value: Money.default('0'),
  probability: z.number().int().min(0).max(100).default(10),
  expectedClose: DayStr.nullish(),
  nextContact: DayStr.nullish(),
  notes: z.string().max(4000).nullish(),
  lossReason: z.string().trim().max(500).nullish(),
});
type OppBody = z.infer<typeof OppIn>;

@Area('opportunities')
@Controller('opportunities')
export class OpportunitiesController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService) {}

  @Get()
  async list(@InScope() scope: CompanyScope) {
    const rows = await this.db
      .select({ o: opportunities, clientName: clients.name, ownerName: users.name, quotes: sql<number>`(select count(*)::int from quotes q where q.opportunity_id = opportunities.id)` })
      .from(opportunities)
      .innerJoin(clients, eq(clients.id, opportunities.clientId))
      .leftJoin(users, eq(users.id, opportunities.ownerId))
      .where(inScope(opportunities.companyId, scope))
      .orderBy(asc(opportunities.expectedClose), asc(opportunities.name));
    return rows.map(({ o, ...r }) => ({ ...o, ...r }));
  }

  private async opp(scope: CompanyScope, id: string) {
    const [o] = await this.db.select().from(opportunities).where(eq(opportunities.id, id));
    if (!o || !inCompany(scope, o.companyId)) throw notFound();
    return o;
  }

  @Get(':id')
  async get(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string) {
    const o = await this.opp(scope, id);
    if (!canView(u, 'quotes')) return { ...o, quotes: [] };
    const qs = await this.db.select({ id: quotes.id, number: quotes.number, version: quotes.version, status: quotes.status, total: quotes.total, validUntil: quotes.validUntil, currency: quotes.currency })
      .from(quotes).where(eq(quotes.opportunityId, id)).orderBy(desc(quotes.createdAt));
    const cutoff = todayBogota();
    return { ...o, quotes: qs.map((q) => ({ ...q, state: quoteState(q, cutoff) })) };
  }

  /** The owner must be able to reach the company. */
  private async checkOwner(ownerId: string | null | undefined, companyId: string) {
    if (!ownerId) return;
    const [w] = await this.db.select({ companyId: users.companyId }).from(users).where(eq(users.id, ownerId));
    if (!w || (w.companyId && w.companyId !== companyId)) fail('userOtherCompany');
  }

  private normalise(b: OppBody) {
    const r = normaliseOpportunity(b);
    if ('error' in r) fail(r.error);
    return (r as { value: OppBody }).value;
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: OppIn }) b: OppBody) {
    const client = await clientInScope(this.db, scope, b.clientId);
    await activeCompany(this.db, client.companyId);
    const v = this.normalise({ ...b, ownerId: b.ownerId ?? u.id });
    await this.checkOwner(v.ownerId, client.companyId);
    const closedAt = v.stage === 'WON' || v.stage === 'LOST' ? todayBogota() : null;
    const [o] = await this.db.insert(opportunities).values({ ...v, companyId: client.companyId, closedAt }).returning();
    await this.audit.log(u, 'create', 'opportunity', o.id, o.name, undefined, { companyId: o.companyId });
    return o;
  }

  /** Edits and stage moves (the kanban drag uses this too, with the same checks). */
  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(OppIn) }) b: Partial<OppBody>) {
    const cur = await this.opp(scope, id);
    if (b.clientId && b.clientId !== cur.clientId) {
      const client = await clientInScope(this.db, scope, b.clientId);
      if (client.companyId !== cur.companyId) fail('companyLocked');
    }
    // The probability stays as set; won and lost force 100 % and 0 %.
    const v = this.normalise({ ...cur, ...b } as OppBody);
    if (b.ownerId !== undefined) await this.checkOwner(v.ownerId, cur.companyId);
    const closing = (v.stage === 'WON' || v.stage === 'LOST') && v.stage !== cur.stage;
    const reopening = v.stage !== 'WON' && v.stage !== 'LOST';
    const [o] = await this.db.update(opportunities).set({
      ...b, probability: v.probability, lossReason: v.lossReason ?? null,
      ...(closing ? { closedAt: todayBogota() } : reopening ? { closedAt: null } : {}),
    }).where(eq(opportunities.id, id)).returning();
    await this.audit.log(u, b.stage && b.stage !== cur.stage ? `stage:${b.stage}` : 'update', 'opportunity', id, o.name, b, { companyId: o.companyId });
    return o;
  }
}

/* ───────── Quotes ───────── */

const LineIn = z.object({
  description: z.string().trim().min(1).max(500),
  quantity: z.string().trim().regex(/^\d{1,10}(\.\d{1,2})?$/, 'money'),
  unitPrice: Money,
  discountPct: z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, 'money').default('0'),
  taxPct: z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, 'money').default('0'),
});
const QuoteIn = z.object({
  clientId: z.uuid(),
  opportunityId: z.uuid().nullish(),
  concept: z.string().trim().min(3).max(300),
  currency: Cur,
  issueDate: DayStr,
  validUntil: DayStr,
  paymentTerms: z.string().trim().max(500).nullish(),
  notes: z.string().max(4000).nullish(),
  lines: z.array(LineIn).max(80).default([]),
});
type QuoteBody = z.infer<typeof QuoteIn>;
const Decision = z.object({ evidence: z.string().trim().max(500).optional(), reason: z.string().trim().max(500).optional() });
const ToContract = z.object({
  code: z.string().trim().min(2).max(40),
  type: z.enum(['SERVICES', 'CONSULTING', 'LICENSE', 'SUPPLY', 'SUPPORT', 'OTHER']).default('SERVICES'),
  startDate: DayStr,
  endDate: DayStr.nullish(),
  supervisor: z.string().trim().max(120).nullish(),
});

const ToAmendment = z.object({
  reference: z.string().trim().min(2).max(60),
  effectiveDate: DayStr.optional(),
});

@Area('quotes')
@Controller('quotes')
export class QuotesController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService, private readonly ledger: LedgerService) {}

  /**
   * "Cotizar cambio": a draft quote for a project change, to the project's client and in its currency.
   * Accepted, it becomes an amendment (addition) of the project's contract.
   */
  @Post('from-change/:changeId')
  async fromChange(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('changeId') changeId: string) {
    if (!canWrite(u, 'projects')) fail('forbidden');
    const [c] = await this.db.select().from(changes).where(eq(changes.id, changeId));
    if (!c) throw notFound();
    const p = await this.ledger.project(u, scope, c.projectId);
    if (!p.contractId) fail('amendmentProjectContract');
    const today = todayBogota();
    const value = Number(c.quotedValue) > 0 ? c.quotedValue : '0';
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.db.transaction(async (tx) => {
          const number = await this.nextNumber(tx, p.companyId, Number(today.slice(0, 4)));
          const total = quoteTotals([{ description: c.name, quantity: '1', unitPrice: value, discountPct: '0', taxPct: '0' }]);
          const [q] = await tx.insert(quotes).values({
            companyId: p.companyId, clientId: p.clientId, concept: `${p.code} · ${c.name}`, currency: p.currency, issueDate: today, validUntil: addDays(today, 30),
            number, version: 1, status: 'DRAFT', createdBy: u.id, changeId: c.id, notes: c.scope,
            subtotal: total.subtotal, discount: total.discount, tax: total.tax, total: total.total,
          }).returning();
          await tx.update(quotes).set({ rootId: q.id }).where(eq(quotes.id, q.id));
          await tx.insert(quoteLines).values({ quoteId: q.id, position: 0, description: c.name, quantity: '1', unitPrice: value, discountPct: '0', taxPct: '0' });
          if (c.status === 'ANALYSIS') await tx.update(changes).set({ status: 'QUOTED' }).where(eq(changes.id, c.id));
          await this.audit.log(u, 'create', 'quote', q.id, `${q.number} · ${q.concept}`, undefined, { companyId: q.companyId, tx });
          return q;
        });
      } catch (e) {
        if (uniqueViolation(e) === 'quotes_number_uq' && attempt < 3) continue;
        throw e;
      }
    }
  }

  /** Accepted change quote → addition to the project's contract, applied to the project too. */
  @Post(':id/amendment')
  async toAmendment(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: ToAmendment }) b: z.infer<typeof ToAmendment>) {
    if (!canWrite(u, 'contracts') || !canWrite(u, 'projects')) fail('forbidden');
    const q = await this.guard(scope, id, 'toAmendment');
    const [c] = await this.db.select().from(changes).where(eq(changes.id, q.changeId!));
    if (!c) throw notFound();
    const [p] = await this.db.select().from(projects).where(eq(projects.id, c.projectId));
    if (!p?.contractId) fail('amendmentProjectContract');
    const a = await applyAmendment(this.db, this.audit, u, p.contractId!, {
      type: 'ADDITION', reference: b.reference, amount: q.total, projectId: p.id, effectiveDate: b.effectiveDate ?? todayBogota(),
      reason: `${c.name} (${q.number} v${q.version})`, evidence: q.evidence ?? q.number, quoteId: q.id, newEndDate: null,
    }, todayBogota());
    await this.db.update(quotes).set({ amendmentId: a.id }).where(eq(quotes.id, id));
    await this.db.update(changes).set({ amendmentId: a.id, status: c.status === 'QUOTED' || c.status === 'ANALYSIS' ? 'APPROVED' : c.status }).where(eq(changes.id, c.id));
    return a;
  }

  @Get()
  async list(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('cutoff') cutoffQ?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const rows = await this.db
      .select({ q: quotes, clientName: clients.name, opportunityName: opportunities.name, contractCode: contracts.code })
      .from(quotes)
      .innerJoin(clients, eq(clients.id, quotes.clientId))
      .leftJoin(opportunities, eq(opportunities.id, quotes.opportunityId))
      .leftJoin(contracts, eq(contracts.id, quotes.contractId))
      .where(inScope(quotes.companyId, scope))
      .orderBy(desc(quotes.issueDate), desc(quotes.number), desc(quotes.version));
    return rows.map(({ q, ...r }) => ({ ...q, clientName: r.clientName, state: quoteState(q, cutoff),
      opportunityName: canView(u, 'opportunities') ? r.opportunityName : null, contractCode: canView(u, 'contracts') ? r.contractCode : null }));
  }

  private async quote(scope: CompanyScope, id: string) {
    const [q] = await this.db.select().from(quotes).where(eq(quotes.id, id));
    if (!q || !inCompany(scope, q.companyId)) throw notFound();
    return q;
  }

  @Get(':id')
  async get(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Query('cutoff') cutoffQ?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const q = await this.quote(scope, id);
    const [ls, versions, [cl], [op], [k]] = await Promise.all([
      this.db.select().from(quoteLines).where(eq(quoteLines.quoteId, id)).orderBy(asc(quoteLines.position)),
      this.db.select({ id: quotes.id, version: quotes.version, status: quotes.status, total: quotes.total, issueDate: quotes.issueDate, validUntil: quotes.validUntil })
        .from(quotes).where(eq(quotes.rootId, q.rootId ?? q.id)).orderBy(asc(quotes.version)),
      this.db.select({ id: clients.id, name: clients.name, taxId: clients.taxId }).from(clients).where(eq(clients.id, q.clientId)),
      q.opportunityId ? this.db.select({ id: opportunities.id, name: opportunities.name, stage: opportunities.stage }).from(opportunities).where(eq(opportunities.id, q.opportunityId)) : Promise.resolve([]),
      q.contractId ? this.db.select({ id: contracts.id, code: contracts.code, status: contracts.status }).from(contracts).where(eq(contracts.id, q.contractId)) : Promise.resolve([]),
    ]);
    return {
      ...q, state: quoteState(q, cutoff), lines: ls, client: cl,
      opportunity: canView(u, 'opportunities') ? op ?? null : null, contract: canView(u, 'contracts') ? k ?? null : null,
      versions: versions.map((v) => ({ ...v, state: quoteState(v, cutoff) })),
    };
  }

  /** The opportunity must be the same client's and in the same currency. Lines must be valid. */
  private async check(b: QuoteBody, companyId: string) {
    if (b.validUntil < b.issueDate) fail('validBeforeIssue');
    for (const l of b.lines) fail(checkLine(l as QuoteLine));
    if (b.opportunityId) {
      const [o] = await this.db.select().from(opportunities).where(eq(opportunities.id, b.opportunityId));
      if (!o || o.companyId !== companyId || o.clientId !== b.clientId || o.currency !== b.currency) fail('quoteClientMismatch');
    }
  }

  /** Next COT-YYYY-### for the company and year. */
  private async nextNumber(tx: Pick<Db, 'select'>, companyId: string, year: number) {
    const [{ n }] = await tx.select({ n: sql<number>`coalesce(max(substring(${quotes.number} from 10)::int), 0)` })
      .from(quotes).where(and(eq(quotes.companyId, companyId), like(quotes.number, `COT-${year}-%`)));
    return quoteNumber(year, Number(n) + 1);
  }

  private async saveLines(tx: Pick<Db, 'insert' | 'delete'>, quoteId: string, lines: QuoteBody['lines']) {
    await tx.delete(quoteLines).where(eq(quoteLines.quoteId, quoteId));
    if (lines.length) await tx.insert(quoteLines).values(lines.map((l, i) => ({ ...l, quoteId, position: i })));
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: QuoteIn }) b: QuoteBody) {
    const client = await clientInScope(this.db, scope, b.clientId);
    await activeCompany(this.db, client.companyId);
    await this.check(b, client.companyId);
    const totals = quoteTotals(b.lines as QuoteLine[]);
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.db.transaction(async (tx) => {
          const number = await this.nextNumber(tx, client.companyId, Number(b.issueDate.slice(0, 4)));
          const { lines, ...head } = b;
          const [q] = await tx.insert(quotes).values({
            ...head, companyId: client.companyId, number, version: 1, status: 'DRAFT', createdBy: u.id,
            subtotal: totals.subtotal, discount: totals.discount, tax: totals.tax, total: totals.total,
          }).returning();
          await tx.update(quotes).set({ rootId: q.id }).where(eq(quotes.id, q.id));
          await this.saveLines(tx, q.id, lines);
          await this.audit.log(u, 'create', 'quote', q.id, `${q.number} · ${q.concept}`, undefined, { companyId: q.companyId, tx });
          return { ...q, rootId: q.id };
        });
      } catch (e) {
        // Two people numbering at once: take the next number.
        if (uniqueViolation(e) === 'quotes_number_uq' && attempt < 3) continue;
        throw e;
      }
    }
  }

  /** Only a draft is edited; the lines are replaced as a whole. */
  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: QuoteIn }) b: QuoteBody) {
    const cur = await this.quote(scope, id);
    if (cur.status !== 'DRAFT') fail('quoteNotDraft');
    if (b.clientId !== cur.clientId) {
      const client = await clientInScope(this.db, scope, b.clientId);
      if (client.companyId !== cur.companyId) fail('companyLocked');
    }
    await this.check(b, cur.companyId);
    const totals = quoteTotals(b.lines as QuoteLine[]);
    return this.db.transaction(async (tx) => {
      const { lines, ...head } = b;
      const [q] = await tx.update(quotes).set({ ...head, subtotal: totals.subtotal, discount: totals.discount, tax: totals.tax, total: totals.total }).where(eq(quotes.id, id)).returning();
      await this.saveLines(tx, id, lines);
      await this.audit.log(u, 'update', 'quote', id, `${q.number} v${q.version}`, undefined, { companyId: q.companyId, tx });
      return q;
    });
  }

  private async guard(scope: CompanyScope, id: string, action: QuoteAction, extra: { evidence?: string; reason?: string } = {}) {
    const q = await this.quote(scope, id);
    const [{ n }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(quoteLines).where(eq(quoteLines.quoteId, id));
    fail(checkQuoteAction({ ...q, lineCount: n }, action, todayBogota(), extra));
    return q;
  }

  @Post(':id/send')
  @HttpCode(200)
  async send(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string) {
    const q = await this.guard(scope, id, 'send');
    const [out] = await this.db.update(quotes).set({ status: 'SENT', sentAt: todayBogota() }).where(eq(quotes.id, id)).returning();
    // A sent quote moves its opportunity to "Propuesta" if it was still earlier in the funnel.
    if (q.opportunityId && canWrite(u, 'opportunities')) {
      await this.db.update(opportunities).set({ stage: 'PROPOSAL' })
        .where(and(eq(opportunities.id, q.opportunityId), sql`${opportunities.stage} in ('NEW','QUALIFYING','DIAGNOSIS')`));
    }
    await this.audit.log(u, 'status:SENT', 'quote', id, `${q.number} v${q.version}`, undefined, { companyId: q.companyId });
    return out;
  }

  /** Acceptance needs evidence (purchase order, signed letter, email). It wins the opportunity. */
  @Post(':id/accept')
  @HttpCode(200)
  async accept(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: Decision }) b: z.infer<typeof Decision>) {
    const q = await this.guard(scope, id, 'accept', b);
    return this.db.transaction(async (tx) => {
      const [out] = await tx.update(quotes).set({ status: 'ACCEPTED', decidedAt: todayBogota(), evidence: b.evidence!.trim() }).where(eq(quotes.id, id)).returning();
      if (q.opportunityId && canWrite(u, 'opportunities')) {
        await tx.update(opportunities).set({ stage: 'WON', probability: 100, closedAt: todayBogota(), lossReason: null }).where(eq(opportunities.id, q.opportunityId));
      }
      await this.audit.log(u, 'status:ACCEPTED', 'quote', id, `${q.number} v${q.version} · ${b.evidence}`, undefined, { companyId: q.companyId, tx });
      return out;
    });
  }

  @Post(':id/reject')
  @HttpCode(200)
  async reject(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: Decision }) b: z.infer<typeof Decision>) {
    const q = await this.guard(scope, id, 'reject', b);
    const [out] = await this.db.update(quotes).set({ status: 'REJECTED', decidedAt: todayBogota(), reason: b.reason!.trim() }).where(eq(quotes.id, id)).returning();
    await this.audit.log(u, 'status:REJECTED', 'quote', id, `${q.number} v${q.version} · ${b.reason}`, undefined, { companyId: q.companyId });
    return out;
  }

  @Post(':id/cancel')
  @HttpCode(200)
  async cancel(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string) {
    const q = await this.guard(scope, id, 'cancel');
    const [out] = await this.db.update(quotes).set({ status: 'CANCELLED', decidedAt: todayBogota() }).where(eq(quotes.id, id)).returning();
    await this.audit.log(u, 'status:CANCELLED', 'quote', id, `${q.number} v${q.version}`, undefined, { companyId: q.companyId });
    return out;
  }

  /** The old version is marked Replaced; version n+1 starts as a draft with the same lines and validity span. */
  @Post(':id/version')
  async newVersion(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string) {
    const q = await this.guard(scope, id, 'newVersion');
    const today = todayBogota();
    return this.db.transaction(async (tx) => {
      const ls = await tx.select().from(quoteLines).where(eq(quoteLines.quoteId, id)).orderBy(asc(quoteLines.position));
      const [{ v }] = await tx.select({ v: sql<number>`max(${quotes.version})::int` }).from(quotes).where(eq(quotes.rootId, q.rootId ?? q.id));
      await tx.update(quotes).set({ status: 'REPLACED' }).where(eq(quotes.id, id));
      const { id: _old, createdAt: _c, ...rest } = q;
      const [n] = await tx.insert(quotes).values({
        ...rest, rootId: q.rootId ?? q.id, version: v + 1, status: 'DRAFT', issueDate: today, validUntil: addDays(today, Math.max(1, daysBetween(q.issueDate, q.validUntil))),
        sentAt: null, decidedAt: null, evidence: null, reason: null, createdBy: u.id,
      }).returning();
      if (ls.length) await tx.insert(quoteLines).values(ls.map(({ id: _l, quoteId: _q, ...l }) => ({ ...l, quoteId: n.id })));
      await this.audit.log(u, 'newVersion', 'quote', n.id, `${n.number} v${n.version}`, undefined, { companyId: n.companyId, tx });
      return n;
    });
  }

  /** Accepted quote → draft contract with the quoted total, linked both ways. */
  @Post(':id/contract')
  async toContract(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: ToContract }) b: z.infer<typeof ToContract>) {
    if (!canWrite(u, 'contracts')) fail('forbidden');
    const q = await this.guard(scope, id, 'toContract');
    if (b.endDate && b.endDate < b.startDate) fail('endBeforeStart');
    try {
      return await this.db.transaction(async (tx) => {
        const [k] = await tx.insert(contracts).values({
          companyId: q.companyId, clientId: q.clientId, code: b.code, name: q.concept, type: b.type, currency: q.currency,
          amount: q.total, baseAmount: q.total, startDate: b.startDate, endDate: b.endDate ?? null, status: 'DRAFT', supervisor: b.supervisor ?? null, quoteId: q.id,
        }).returning();
        await tx.update(quotes).set({ contractId: k.id }).where(eq(quotes.id, id));
        await this.audit.log(u, 'toContract', 'quote', id, `${q.number} » ${k.code}`, undefined, { companyId: q.companyId, tx });
        await this.audit.log(u, 'create', 'contract', k.id, `${k.code} · ${k.name}`, undefined, { companyId: k.companyId, tx });
        return k;
      });
    } catch (e) {
      if (uniqueViolation(e)) throw new RuleException('duplicateCode');
      throw e;
    }
  }

  /* ---------- PDF with the owning company's letterhead ---------- */

  @Get(':id/pdf')
  async pdf(@InScope() scope: CompanyScope, @Param('id') id: string, @Query('lang') lang: Locale = 'es', @Res({ passthrough: true }) res: { setHeader(k: string, v: string): void }) {
    const q = await this.quote(scope, id);
    const [[co], [cl], ls] = await Promise.all([
      this.db.select().from(companies).where(eq(companies.id, q.companyId)),
      this.db.select().from(clients).where(eq(clients.id, q.clientId)),
      this.db.select().from(quoteLines).where(eq(quoteLines.quoteId, id)).orderBy(asc(quoteLines.position)),
    ]);
    const buf = await renderQuote(q, co, cl, ls, lang === 'en' ? 'en' : 'es');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${q.number}-v${q.version}.pdf"`);
    return new StreamableFile(buf);
  }
}

const QL = {
  es: {
    title: 'COTIZACIÓN', version: 'Versión', issued: 'Fecha', valid: 'Válida hasta', to: 'Para', concept: 'Concepto', desc: 'Descripción', qty: 'Cant.', unit: 'Valor unitario',
    disc: 'Desc.', tax: 'IVA', total: 'Total', subtotal: 'Subtotal', discounts: 'Descuentos', taxes: 'Impuestos', grand: 'Total cotizado', terms: 'Condiciones de pago', notes: 'Observaciones',
    bank: 'Datos para el pago', nit: 'NIT', footer: 'Cotización generada con Lupa. Esta propuesta no constituye factura.',
  },
  en: {
    title: 'QUOTE', version: 'Version', issued: 'Date', valid: 'Valid until', to: 'To', concept: 'Concept', desc: 'Description', qty: 'Qty', unit: 'Unit price',
    disc: 'Disc.', tax: 'Tax', total: 'Total', subtotal: 'Subtotal', discounts: 'Discounts', taxes: 'Taxes', grand: 'Quoted total', terms: 'Payment terms', notes: 'Notes',
    bank: 'Payment details', nit: 'Tax ID', footer: 'Quote generated with Lupa. This proposal is not an invoice.',
  },
};

function fmtDay(d: string, l: Locale) {
  const [y, m, day] = d.split('-').map(Number);
  return new Intl.DateTimeFormat(l === 'en' ? 'en-US' : 'es-CO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, day)));
}

function renderQuote(
  q: typeof quotes.$inferSelect, co: typeof companies.$inferSelect | undefined, cl: typeof clients.$inferSelect | undefined,
  ls: (typeof quoteLines.$inferSelect)[], l: Locale,
): Promise<Buffer> {
  const t = QL[l];
  const blue = '#315ed1', navy = '#141a26', mut = '#5b6474', line = '#e3e6ec', soft = '#f1f4fa';
  const doc = new PDFDocument({ size: 'LETTER', margins: { top: 56, bottom: 56, left: 56, right: 56 }, info: { Title: `${t.title} ${q.number} v${q.version}` } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((ok) => doc.on('end', () => ok(Buffer.concat(chunks))));
  const L = 56, W = doc.page.width - 112;
  const money = (v: string) => formatMoney(v, q.currency, l);

  // Letterhead of the issuing company
  doc.rect(0, 0, doc.page.width, 6).fill(blue);
  // Two columns that never overlap: the issuer on the left, the quote's number and dates on the right.
  const LW = W * 0.56, RX = L + W * 0.6, RW = W * 0.4;
  doc.fillColor(navy).font('Helvetica-Bold').fontSize(17).text(co?.name ?? 'Lupa', L, 44, { width: LW });
  doc.fillColor(mut).font('Helvetica').fontSize(8.5)
    .text([co?.taxId ? `${t.nit} ${co.taxId}` : null, co?.address, [co?.city, co?.country].filter(Boolean).join(', '), co?.email, co?.phone].filter(Boolean).join('  ·  '), L, doc.y + 4, { width: LW });
  const leftEnd = doc.y;
  doc.fillColor(blue).font('Helvetica-Bold').fontSize(12).text(t.title, RX, 44, { width: RW, align: 'right' });
  doc.fillColor(navy).fontSize(15).text(q.number, RX, doc.y, { width: RW, align: 'right' });
  doc.fillColor(mut).font('Helvetica').fontSize(8.5)
    .text(`${t.version} ${q.version}  ·  ${t.issued}: ${fmtDay(q.issueDate, l)}`, RX, doc.y + 2, { width: RW, align: 'right' })
    .text(`${t.valid}: ${fmtDay(q.validUntil, l)}`, RX, doc.y, { width: RW, align: 'right' });

  let y = Math.max(128, leftEnd + 16, doc.y + 16);
  doc.moveTo(L, y).lineTo(L + W, y).strokeColor(line).stroke();
  y += 14;
  doc.fillColor(mut).fontSize(8.5).text(t.to.toUpperCase(), L, y);
  doc.fillColor(navy).font('Helvetica-Bold').fontSize(11).text(cl?.name ?? '', L, y + 12, { width: W / 2 - 10 });
  if (cl?.taxId) doc.font('Helvetica').fontSize(9).fillColor(mut).text(`${t.nit} ${cl.taxId}`, { width: W / 2 - 10 });
  doc.fillColor(mut).font('Helvetica').fontSize(8.5).text(t.concept.toUpperCase(), L + W / 2, y);
  doc.fillColor(navy).font('Helvetica-Bold').fontSize(11).text(q.concept, L + W / 2, y + 12, { width: W / 2 });
  y = Math.max(doc.y, y + 40) + 18;

  // Lines table
  const cols = [
    { k: t.desc, w: W - 330, a: 'left' as const }, { k: t.qty, w: 44, a: 'right' as const }, { k: t.unit, w: 96, a: 'right' as const },
    { k: t.disc, w: 42, a: 'right' as const }, { k: t.tax, w: 42, a: 'right' as const }, { k: t.total, w: 106, a: 'right' as const },
  ];
  const row = (cells: string[], yy: number, bold = false, color = navy) => {
    let x = L + 8;
    cells.forEach((c, i) => {
      doc.fillColor(color).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).text(c, x, yy, { width: cols[i].w - 8, align: cols[i].a });
      x += cols[i].w;
    });
  };
  doc.rect(L, y, W, 22).fill(soft);
  row(cols.map((c) => c.k.toUpperCase()), y + 7, true, mut);
  y += 30;
  for (const ln of ls) {
    const tt = lineTotals(ln as unknown as QuoteLine);
    const h = Math.max(14, doc.font('Helvetica').fontSize(9).heightOfString(ln.description, { width: cols[0].w - 8 }));
    if (y + h > doc.page.height - 200) { doc.addPage(); y = 56; }
    row([ln.description, String(Number(ln.quantity)), money(ln.unitPrice), `${Number(ln.discountPct)}%`, `${Number(ln.taxPct)}%`, money(tt.total.toFixed(2))], y);
    y += h + 8;
    doc.moveTo(L, y - 4).lineTo(L + W, y - 4).strokeColor(line).stroke();
  }

  // Totals
  y += 8;
  const tx = L + W - 250;
  for (const [k, v] of [[t.subtotal, q.subtotal], [t.discounts, `- ${money(q.discount)}`], [t.taxes, q.tax]] as [string, string][]) {
    doc.fillColor(mut).font('Helvetica').fontSize(9.5).text(k, tx, y, { width: 120 });
    doc.fillColor(navy).text(v.startsWith('- ') ? v : money(v), tx + 120, y, { width: 130, align: 'right' });
    y += 17;
  }
  doc.roundedRect(tx - 10, y + 2, 260, 34, 6).fill(navy);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(10).text(t.grand, tx, y + 14, { width: 120 });
  doc.fontSize(12.5).text(money(q.total), tx + 110, y + 12, { width: 140, align: 'right' });
  y += 56;

  const block = (title: string, body: string | null | undefined) => {
    if (!body) return;
    if (y > doc.page.height - 140) { doc.addPage(); y = 56; }
    doc.fillColor(blue).font('Helvetica-Bold').fontSize(8.5).text(title.toUpperCase(), L, y);
    doc.fillColor(navy).font('Helvetica').fontSize(9.5).text(body, L, y + 12, { width: W });
    y = doc.y + 14;
  };
  block(t.terms, q.paymentTerms);
  block(t.notes, q.notes);
  block(t.bank, co?.bankInfo);

  doc.fillColor(mut).font('Helvetica').fontSize(7.5).text(t.footer, L, doc.page.height - 70, { width: W, align: 'center' });
  doc.end();
  return done;
}

@Module({ controllers: [OpportunitiesController, QuotesController] })
export class SalesModule {}
