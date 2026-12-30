import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import PDFDocument from 'pdfkit';
import {
  BILL_ACTION_FLOW, D, billActions, billCollection, canView, canWrite, checkBill, checkBillAction, checkBillDraft, checkBillEdit, checkBillNumber, checkCommitment, checkInstalment,
  commitmentState, credits, balance as instBalance, formatMoney, issueDates, nextBillNumber, type BillAction, type BillStatus, type CompanyScope, type Locale,
} from '@lupa/core';
import { billSupports, bills, clients, commitments, orders, companies, contracts, deliverables, documentVersions, documents, instalments, payments, projects, users } from '../db/schema.js';
import { Area, AuditService, InScope, type AuthUser, type Db, RuleException, fail, inScope, notFound, todayBogota } from '../common/common.js';
import { DayStr, LedgerService, Money, MoneyOpt, patchOf } from '../common/ledger.js';
import { amountInWords } from '../common/words.js';
import { billReserved, withSettlement } from '../common/orders.js';
import { PDF_MAX, checkPdf, storeVersion, uploadDir, type UploadedFileLike } from './documents.module.js';

const InstalmentIn = z.object({
  name: z.string().trim().min(2).max(120),
  amount: Money,
  issueDate: DayStr.nullable(),
  dueDate: DayStr.nullable(),
  status: z.enum(['PLANNED', 'ISSUED', 'CANCELLED']).optional(),
});

const BillIn = z.object({
  instalmentId: z.uuid(),
  docType: z.enum(['BILL', 'EINVOICE']).optional(),
  /** Empty: numbered PREFIX-PROJECT-###. An external e-invoice keeps its own number. */
  number: z.string().trim().max(60).nullish(),
  issueDate: DayStr.optional(),
  dueDate: DayStr.optional(),
  taxBase: Money.optional(),
  vat: Money.optional(),
  concept: z.string().max(1000).nullish(),
  notes: z.string().max(2000).nullish(),
});

const BillEdit = z.object({
  docType: z.enum(['BILL', 'EINVOICE']),
  number: z.string().trim().min(2).max(60),
  issueDate: DayStr,
  dueDate: DayStr,
  taxBase: Money,
  vat: MoneyOpt,
  concept: z.string().max(1000).nullish(),
  notes: z.string().max(2000).nullish(),
});

const ActionIn = z.object({
  filingNumber: z.string().trim().max(60).nullish(),
  filedAt: DayStr.nullish(),
  reason: z.string().max(2000).nullish(),
});

const CommitmentIn = z.object({
  contactDate: DayStr,
  promisedDate: DayStr,
  amount: Money,
  ownerId: z.uuid().nullish(),
  status: z.enum(['PENDING', 'KEPT', 'BROKEN', 'CANCELLED']).optional(),
  notes: z.string().max(2000).nullish(),
});

const DEFAULT_SUPPORTS = ['REPORT', 'SUPERVISOR_CERT', 'PILA', 'RUT'] as const;
const SUPPORT_NAME: Record<string, string> = { REPORT: 'Informe de actividades', SUPERVISOR_CERT: 'Certificado del supervisor', PILA: 'Planilla PILA', RUT: 'RUT', OTHER: 'Soporte' };
const sumGross = (ps: { amount: string; withholding: string }[]) => ps.reduce((a, p) => a.plus(D(p.amount)).plus(D(p.withholding)), D(0));

@Area('billing')
@Controller()
export class BillingController {
  private readonly dir: string;
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService, private readonly ledger: LedgerService, config: ConfigService) {
    this.dir = uploadDir(config);
  }

  /** The bill, if its project is reachable in this company scope. */
  private async bill(u: AuthUser, scope: CompanyScope, id: string) {
    const [b] = await this.db.select().from(bills).where(eq(bills.id, id));
    if (!b) throw notFound();
    const p = await this.ledger.project(u, scope, b.projectId);
    return { b, p };
  }

  /** Bill numbers already used by the company. */
  private async companyNumbers(companyId: string) {
    return this.db.select({ id: bills.id, number: bills.number }).from(bills).innerJoin(projects, eq(projects.id, bills.projectId)).where(eq(projects.companyId, companyId));
  }

  /* ---------- Payment plan ---------- */

  private async ruleFor(projectId: string, next: z.infer<typeof InstalmentIn> & { id?: string; status: 'PLANNED' | 'ISSUED' | 'CANCELLED' }) {
    const [p] = await this.db.select().from(projects).where(eq(projects.id, projectId));
    if (!p) throw notFound();
    const siblings = await this.db.select().from(instalments).where(eq(instalments.projectId, projectId));
    const existing = next.id ? siblings.find((s) => s.id === next.id) ?? null : null;
    const pays = next.id ? await this.db.select().from(payments).where(eq(payments.instalmentId, next.id)) : [];
    fail(checkInstalment({ ...next, id: next.id ?? '' }, p, siblings, existing, pays));
  }

  @Post('projects/:projectId/instalments')
  async addInstalment(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('projectId') projectId: string, @Body({ schema: InstalmentIn }) b: z.infer<typeof InstalmentIn>) {
    const p = await this.ledger.project(u, scope, projectId);
    const status = b.status ?? 'PLANNED';
    await this.ruleFor(projectId, { ...b, status });
    const [i] = await this.db.insert(instalments).values({ ...b, status, projectId }).returning();
    await this.audit.log(u, 'create', 'instalment', i.id, i.name, undefined, { companyId: p.companyId });
    return i;
  }

  @Patch('instalments/:id')
  async editInstalment(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(InstalmentIn) }) b: Partial<z.infer<typeof InstalmentIn>>) {
    const [cur] = await this.db.select().from(instalments).where(eq(instalments.id, id));
    if (!cur) throw notFound();
    const p = await this.ledger.project(u, scope, cur.projectId);
    const next = { ...cur, ...b };
    await this.ruleFor(cur.projectId, next);
    const active = await this.db.select().from(bills).where(and(eq(bills.instalmentId, id), ne(bills.status, 'CANCELLED')));
    if (next.status === 'CANCELLED' && active.length) fail('activeBillExists');
    // An issued bill fixes its instalment's value and dates.
    if (active.some((x) => x.status !== 'DRAFT') && (b.amount !== undefined || b.issueDate !== undefined || b.dueDate !== undefined)) fail('billLocked');
    const [i] = await this.db.update(instalments).set(b).where(eq(instalments.id, id)).returning();
    await this.audit.log(u, 'update', 'instalment', id, i.name, b, { companyId: p.companyId });
    return i;
  }

  /* ---------- Cuentas de cobro ---------- */

  @Get('bills')
  async list(@InScope() scope: CompanyScope, @Query('status') status?: string, @Query('projectId') projectId?: string, @Query('cutoff') cutoffQ?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const rows = await this.db
      .select({ b: bills, i: instalments, companyId: projects.companyId, projectName: projects.name, projectCode: projects.code, currency: projects.currency, clientName: clients.name })
      .from(bills)
      .innerJoin(projects, eq(projects.id, bills.projectId))
      .innerJoin(clients, eq(clients.id, projects.clientId))
      .innerJoin(instalments, eq(instalments.id, bills.instalmentId))
      .where(and(status ? eq(bills.status, status as BillStatus) : undefined, projectId ? eq(bills.projectId, projectId) : undefined, inScope(projects.companyId, scope)))
      .orderBy(desc(bills.issueDate), desc(bills.number));
    const ids = rows.map((r) => r.b.id);
    const insIds = rows.map((r) => r.i.id);
    const [sup, pays, coms] = await Promise.all([
      ids.length ? this.db.select().from(billSupports).where(inArray(billSupports.billId, ids)) : [],
      insIds.length ? this.db.select().from(payments).where(inArray(payments.instalmentId, insIds)) : [],
      ids.length ? this.db.select().from(commitments).where(inArray(commitments.billId, ids)) : [],
    ]);
    return rows.map((r) => {
      const s = sup.filter((x) => x.billId === r.b.id);
      const paid = r.b.status === 'DRAFT' || r.b.status === 'CANCELLED' ? D(0) : credits(r.i, pays, cutoff);
      const bal = r.b.status === 'DRAFT' || r.b.status === 'CANCELLED' ? D(r.b.amount) : instBalance(r.i, pays, cutoff);
      const dueDate = r.b.dueDate ?? r.i.dueDate;
      return {
        ...r.b, dueDate, companyId: r.companyId, projectName: r.projectName, projectCode: r.projectCode, currency: r.currency, clientName: r.clientName, instalmentName: r.i.name,
        paid: paid.toFixed(2), balance: bal.toFixed(2), collection: billCollection(r.b.status, bal.toFixed(2), dueDate, cutoff),
        supportsDone: s.filter((x) => x.done).length, supportsTotal: s.length,
        brokenCommitments: coms.filter((c) => c.billId === r.b.id && commitmentState(c, cutoff) === 'BROKEN').length,
      };
    });
  }

  @Get('bills/:id')
  async detail(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Query('cutoff') cutoffQ?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const { b, p } = await this.bill(u, scope, id);
    const [[i], [cl], sup, pays, coms, dels] = await Promise.all([
      this.db.select().from(instalments).where(eq(instalments.id, b.instalmentId)),
      this.db.select({ id: clients.id, name: clients.name, taxId: clients.taxId }).from(clients).where(eq(clients.id, p.clientId)),
      this.db.select({ s: billSupports, docName: documents.name, version: documents.currentVersion }).from(billSupports).leftJoin(documents, eq(documents.id, billSupports.documentId)).where(eq(billSupports.billId, id)),
      this.db.select().from(payments).where(eq(payments.instalmentId, b.instalmentId)).orderBy(desc(payments.date)),
      this.db.select({ c: commitments, ownerName: users.name }).from(commitments).leftJoin(users, eq(users.id, commitments.ownerId)).where(eq(commitments.billId, id)).orderBy(desc(commitments.contactDate)),
      this.db.select({ id: deliverables.id, name: deliverables.name, status: deliverables.status, acceptedAt: deliverables.acceptedAt }).from(deliverables).where(eq(deliverables.instalmentId, b.instalmentId)),
    ]);
    const live = b.status !== 'DRAFT' && b.status !== 'CANCELLED';
    const bal = live ? instBalance(i, pays, cutoff) : D(b.amount);
    const dueDate = b.dueDate ?? i.dueDate;
    const viewFiles = canView(u, 'documents') && canView(u, 'projects');
    const versions = viewFiles && sup.filter((x) => x.s.documentId && x.version).length
      ? await this.db.select({ documentId: documentVersions.documentId, version: documentVersions.version, fileName: documentVersions.fileName, size: documentVersions.size, uploadedAt: documentVersions.uploadedAt })
        .from(documentVersions).where(inArray(documentVersions.documentId, sup.map((x) => x.s.documentId).filter((x): x is string => !!x)))
      : [];
    return {
      ...b, dueDate, instalment: i, client: cl, project: { id: p.id, name: p.name, code: p.code, currency: p.currency, companyId: p.companyId },
      paid: live ? credits(i, pays, cutoff).toFixed(2) : '0.00', balance: bal.toFixed(2), collection: billCollection(b.status, bal.toFixed(2), dueDate, cutoff),
      actions: billActions(b.status),
      supports: sup.map(({ s, docName, version }) => {
        if (!viewFiles) return { ...s, documentId: null, docName: null, version: 0, fileName: null, size: null, uploadedAt: null };
        const v = versions.find((x) => x.documentId === s.documentId && x.version === version);
        return { ...s, docName, version: version ?? 0, fileName: v?.fileName ?? null, size: v?.size ?? null, uploadedAt: v?.uploadedAt ?? null };
      }),
      payments: canView(u, 'payments') ? pays.filter((x) => x.direction === 'IN') : [],
      commitments: coms.map(({ c, ownerName }) => ({ ...c, ownerName, state: commitmentState(c, cutoff) })),
      deliverables: canView(u, 'projects') ? dels : [],
      orders: canView(u, 'orders') ? await withSettlement(this.db, await this.db.select().from(orders).where(eq(orders.billId, id))) : [],
      reserved: await billReserved(this.db, id),
    };
  }

  @Post('bills')
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: BillIn }) b: z.infer<typeof BillIn>) {
    const [i] = await this.db.select().from(instalments).where(eq(instalments.id, b.instalmentId));
    if (!i) throw notFound();
    const p = await this.ledger.project(u, scope, i.projectId);
    if (i.status === 'CANCELLED') fail('instalmentNotIssued');
    const taxBase = b.taxBase ?? i.amount;
    const vat = b.vat ?? '0';
    const amount = D(taxBase).plus(D(vat)).toFixed(2);
    const existing = await this.db.select().from(bills).where(eq(bills.instalmentId, i.id));
    fail(checkBill({ instalmentId: i.id, amount }, i, existing));
    const issueDate = b.issueDate ?? todayBogota();
    const dueDate = b.dueDate ?? (i.dueDate && i.dueDate < issueDate ? issueDate : i.dueDate);
    if (!dueDate || (!i.issueDate && !b.issueDate)) throw new RuleException('instalmentDatesRequired');
    fail(checkBillDraft({ taxBase, vat, amount, issueDate, dueDate }));
    // Numbered with the issuing company's prefix: CC-PGN-004, NX-ANA-001…
    const [co] = await this.db.select({ prefix: companies.billPrefix }).from(companies).where(eq(companies.id, p.companyId));
    const used = await this.companyNumbers(p.companyId);
    const number = b.number?.trim() || nextBillNumber(co?.prefix ?? 'CC', p.code, used.map((x) => x.number));
    fail(checkBillNumber(number, used));
    const bill = await this.db.transaction(async (tx) => {
      const [created] = await tx.insert(bills).values({
        projectId: p.id, instalmentId: i.id, number, amount, taxBase, vat, issueDate, dueDate,
        docType: b.docType ?? 'BILL', concept: b.concept ?? i.name, notes: b.notes ?? null, status: 'DRAFT',
      }).returning();
      await tx.insert(billSupports).values(DEFAULT_SUPPORTS.map((kind) => ({ billId: created.id, kind })));
      await this.audit.log(u, 'create', 'bill', created.id, created.number, undefined, { companyId: p.companyId, tx });
      return created;
    });
    return bill;
  }

  /** Drafts change freely; once issued only the concept and notes can. */
  @Patch('bills/:id')
  async update(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(BillEdit) }) b: Partial<z.infer<typeof BillEdit>>) {
    const { b: cur, p } = await this.bill(u, scope, id);
    if (cur.status === 'CANCELLED') fail('billLocked');
    const changed = (Object.keys(b) as (keyof typeof b)[]).filter((k) => b[k] !== undefined && String(b[k]) !== String(cur[k as keyof typeof cur] ?? ''));
    fail(checkBillEdit(cur.status, changed));
    const next = { ...cur, ...b };
    const amount = D(next.taxBase).plus(D(next.vat ?? '0')).toFixed(2);
    if (cur.status === 'DRAFT') {
      const [i] = await this.db.select().from(instalments).where(eq(instalments.id, cur.instalmentId));
      fail(checkBillDraft({ taxBase: next.taxBase, vat: next.vat ?? '0', amount, issueDate: next.issueDate, dueDate: next.dueDate ?? next.issueDate }));
      fail(checkBill({ id, instalmentId: cur.instalmentId, amount }, i, []));
      if (b.number) fail(checkBillNumber(b.number, await this.companyNumbers(p.companyId), id));
    }
    const [bill] = await this.db.update(bills).set({ ...b, ...(cur.status === 'DRAFT' ? { amount } : {}) }).where(eq(bills.id, id)).returning();
    await this.audit.log(u, 'update', 'bill', id, bill.number, b, { companyId: p.companyId });
    return bill;
  }

  /** Issue, file, accept, observe, correct or cancel, each one transaction with its audit entry. */
  @Post('bills/:id/actions/:action')
  @HttpCode(200)
  async act(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Param('action') action: BillAction, @Body({ schema: ActionIn }) b: z.infer<typeof ActionIn>) {
    if (!(action in BILL_ACTION_FLOW)) throw notFound();
    const { b: cur, p } = await this.bill(u, scope, id);
    const pays = await this.db.select().from(payments).where(and(eq(payments.instalmentId, cur.instalmentId), ne(payments.status, 'REVERSED')));
    const dels = action === 'issue' ? await this.db.select({ status: deliverables.status }).from(deliverables).where(eq(deliverables.instalmentId, cur.instalmentId)) : [];
    fail(checkBillAction(cur, action, { deliverables: dels, filingNumber: b.filingNumber ?? null, reason: b.reason ?? null, applied: sumGross(pays).toFixed(2), reserved: action === 'cancel' ? await billReserved(this.db, cur.id) : '0' }));
    const to = BILL_ACTION_FLOW[action].to;
    const today = todayBogota();
    const out = await this.db.transaction(async (tx) => {
      let patch: Partial<typeof bills.$inferInsert> = { status: to };
      if (action === 'issue') {
        const [co] = await tx.select({ term: companies.paymentTermDays }).from(companies).where(eq(companies.id, p.companyId));
        const d = issueDates(today, co?.term ?? 30);
        patch = { ...patch, ...d, issuedAt: new Date() };
      }
      if (action === 'file' || action === 'correct') patch = { ...patch, filingNumber: b.filingNumber!.trim(), filedAt: b.filedAt ?? today, ...(action === 'correct' ? { observation: null } : {}) };
      if (action === 'observe') patch = { ...patch, observation: b.reason!.trim() };
      if (action === 'cancel') patch = { ...patch, cancelReason: b.reason!.trim() };
      const [bill] = await tx.update(bills).set(patch).where(eq(bills.id, id)).returning();
      // Issuing issues the instalment at the bill's value and dates: from then on it counts in receivables.
      if (action === 'issue') {
        await tx.update(instalments).set({ status: 'ISSUED', amount: bill.amount, issueDate: bill.issueDate, dueDate: bill.dueDate ?? bill.issueDate }).where(eq(instalments.id, bill.instalmentId));
      }
      // A cancelled bill returns its instalment to the plan so it can be billed again.
      if (action === 'cancel' && cur.status !== 'DRAFT') {
        await tx.update(instalments).set({ status: 'PLANNED' }).where(eq(instalments.id, bill.instalmentId));
      }
      await this.audit.log(u, `status:${to}`, 'bill', id, `${bill.number}${b.reason ? ' · ' + b.reason.trim() : ''}`, undefined, { companyId: p.companyId, tx });
      return bill;
    });
    return out;
  }

  /* ---------- Supports: four PDFs shared with the project file ---------- */

  @Patch('bills/:id/supports/:sid')
  async toggleSupport(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Param('sid') sid: string, @Body({ schema: z.object({ done: z.boolean() }) }) b: { done: boolean }) {
    const { p } = await this.bill(u, scope, id);
    const [s] = await this.db.update(billSupports).set(b).where(and(eq(billSupports.id, sid), eq(billSupports.billId, id))).returning();
    if (!s) throw notFound();
    await this.audit.log(u, 'support', 'bill', s.billId, `${s.kind}:${b.done}`, undefined, { companyId: p.companyId });
    return s;
  }

  /** Uploads (or replaces) a support's PDF. The file lives in the project's documents, never copied. */
  @Post('bills/:id/supports/:sid/file')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: PDF_MAX } }))
  async uploadSupport(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Param('sid') sid: string, @UploadedFile() file?: UploadedFileLike) {
    if (!canWrite(u, 'documents') || !canView(u, 'projects')) fail('forbidden');
    const { b, p } = await this.bill(u, scope, id);
    checkPdf(file);
    const [s] = await this.db.select().from(billSupports).where(and(eq(billSupports.id, sid), eq(billSupports.billId, id)));
    if (!s) throw notFound();
    let [doc] = s.documentId ? await this.db.select().from(documents).where(eq(documents.id, s.documentId)) : [];
    if (!doc) {
      [doc] = await this.db.insert(documents).values({ projectId: p.id, kind: 'BILL_SUPPORT', name: `${b.number} · ${SUPPORT_NAME[s.kind] ?? s.kind}`, required: false }).returning();
    }
    const v = await storeVersion(this.db, this.dir, doc, file!, u.id);
    await this.db.update(billSupports).set({ documentId: doc.id, done: true }).where(eq(billSupports.id, sid));
    await this.audit.log(u, 'upload', 'document', doc.id, `${doc.name} v${v.version}`, undefined, { companyId: p.companyId });
    return { documentId: doc.id, version: v.version };
  }

  /** Detaches the PDF from the support. The file stays in the project's documents with its history. */
  @Delete('bills/:id/supports/:sid/file')
  @HttpCode(204)
  async removeSupport(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Param('sid') sid: string) {
    if (!canWrite(u, 'documents') || !canView(u, 'projects')) fail('forbidden');
    const { b, p } = await this.bill(u, scope, id);
    const [s] = await this.db.update(billSupports).set({ documentId: null, done: false }).where(and(eq(billSupports.id, sid), eq(billSupports.billId, id))).returning();
    if (!s) throw notFound();
    await this.audit.log(u, 'removeSupport', 'bill', id, `${b.number} · ${s.kind}`, undefined, { companyId: p.companyId });
  }

  /* ---------- PDF ---------- */

  @Get('bills/:id/pdf')
  async pdf(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Query('lang') lang: Locale = 'es', @Res({ passthrough: true }) res: { setHeader(k: string, v: string): void }) {
    await this.bill(u, scope, id);
    const [row] = await this.db
      .select({ b: bills, p: projects, c: clients, k: contracts, i: instalments })
      .from(bills)
      .innerJoin(projects, eq(projects.id, bills.projectId))
      .innerJoin(clients, eq(clients.id, projects.clientId))
      .innerJoin(instalments, eq(instalments.id, bills.instalmentId))
      .leftJoin(contracts, eq(contracts.id, projects.contractId))
      .where(eq(bills.id, id));
    if (!row) throw notFound();
    const [cfg] = await this.db.select().from(companies).where(eq(companies.id, row.p.companyId));
    const buf = await renderBill({ ...row, cfg: cfg ?? null }, lang === 'en' ? 'en' : 'es');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${row.b.number}.pdf"`);
    return new StreamableFile(buf);
  }
}

/* ---------- Payment commitments (Compromisos de pago) ---------- */

@Area('receivables')
@Controller()
export class CommitmentsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService, private readonly ledger: LedgerService) {}

  @Get('commitments')
  async list(@InScope() scope: CompanyScope, @Query('cutoff') cutoffQ?: string) {
    const cutoff = cutoffQ ?? todayBogota();
    const rows = await this.db
      .select({ c: commitments, billNumber: bills.number, projectName: projects.name, companyId: projects.companyId, currency: projects.currency, clientName: clients.name, ownerName: users.name })
      .from(commitments)
      .innerJoin(bills, eq(bills.id, commitments.billId))
      .innerJoin(projects, eq(projects.id, commitments.projectId))
      .innerJoin(clients, eq(clients.id, projects.clientId))
      .leftJoin(users, eq(users.id, commitments.ownerId))
      .where(inScope(projects.companyId, scope))
      .orderBy(desc(commitments.promisedDate));
    return rows.map(({ c, ...r }) => ({ ...c, ...r, state: commitmentState(c, cutoff) }));
  }

  /** The bill's balance today, for the "≤ balance" rule. */
  private async billBalance(billId: string) {
    const [b] = await this.db.select().from(bills).where(eq(bills.id, billId));
    if (!b) throw notFound();
    if (b.status === 'DRAFT' || b.status === 'CANCELLED') fail('instalmentNotIssued');
    const [i] = await this.db.select().from(instalments).where(eq(instalments.id, b.instalmentId));
    const pays = await this.db.select().from(payments).where(eq(payments.instalmentId, b.instalmentId));
    return { b, balance: instBalance(i, pays, todayBogota()).toFixed(2) };
  }

  @Post('bills/:id/commitments')
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: CommitmentIn }) x: z.infer<typeof CommitmentIn>) {
    const { b, balance } = await this.billBalance(id);
    const p = await this.ledger.project(u, scope, b.projectId);
    fail(checkCommitment(x, balance));
    const [c] = await this.db.insert(commitments).values({ ...x, billId: id, projectId: p.id, createdBy: u.id, ownerId: x.ownerId ?? u.id }).returning();
    await this.audit.log(u, 'create', 'commitment', c.id, `${b.number} · ${c.promisedDate} · ${c.amount}`, undefined, { companyId: p.companyId });
    return c;
  }

  @Patch('commitments/:id')
  async edit(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(CommitmentIn) }) x: Partial<z.infer<typeof CommitmentIn>>) {
    const [cur] = await this.db.select().from(commitments).where(eq(commitments.id, id));
    if (!cur) throw notFound();
    const p = await this.ledger.project(u, scope, cur.projectId);
    if (cur.status === 'KEPT' || cur.status === 'CANCELLED') fail('commitmentClosed');
    if (x.amount !== undefined || x.promisedDate !== undefined || x.contactDate !== undefined) {
      const { balance } = await this.billBalance(cur.billId);
      fail(checkCommitment({ ...cur, ...x }, balance));
    }
    const [c] = await this.db.update(commitments).set(x).where(eq(commitments.id, id)).returning();
    await this.audit.log(u, x.status ? `status:${x.status}` : 'update', 'commitment', id, `${c.promisedDate} · ${c.amount}`, x, { companyId: p.companyId });
    return c;
  }
}

const L = {
  es: { draft: 'BORRADOR · No es una factura electrónica válida', einvoice: 'Referencia de factura electrónica', base: 'Base antes de IVA', vat: 'IVA', title: 'CUENTA DE COBRO', no: 'No.', city: 'Ciudad y fecha', owes: 'DEBE A', sum: 'LA SUMA DE', concept: 'Por concepto de', contract: 'Contrato', instalment: 'Cuota', due: 'Fecha de vencimiento', project: 'Proyecto', total: 'Total a pagar', sign: 'Firma', bank: 'Datos para el pago', nit: 'NIT', footer: 'Documento generado por Lupa' },
  en: { draft: 'DRAFT · Not a valid electronic invoice', einvoice: 'Electronic invoice reference', base: 'Pre-VAT base', vat: 'VAT', title: 'COLLECTION INVOICE', no: 'No.', city: 'City and date', owes: 'OWES', sum: 'THE SUM OF', concept: 'For', contract: 'Contract', instalment: 'Instalment', due: 'Due date', project: 'Project', total: 'Total due', sign: 'Signature', bank: 'Payment details', nit: 'Tax ID', footer: 'Generated by Lupa' },
};

function fmtDate(d: string | null, l: Locale) {
  if (!d) return '—';
  const [y, m, day] = d.split('-').map(Number);
  return new Intl.DateTimeFormat(l === 'en' ? 'en-US' : 'es-CO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, day)));
}

function renderBill(
  r: { b: typeof bills.$inferSelect; p: typeof projects.$inferSelect; c: typeof clients.$inferSelect; k: typeof contracts.$inferSelect | null; i: typeof instalments.$inferSelect; cfg: typeof companies.$inferSelect | null },
  l: Locale,
): Promise<Buffer> {
  const t = L[l];
  const teal = '#315ed1', berry = '#1e2634', ink = '#141a26', mut = '#5b6474', line = '#e3e6ec';
  const doc = new PDFDocument({ size: 'LETTER', margins: { top: 64, bottom: 64, left: 64, right: 64 }, info: { Title: `${t.title} ${r.b.number}` } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((ok) => doc.on('end', () => ok(Buffer.concat(chunks))));
  const W = doc.page.width - 128;
  const org = r.cfg?.name ?? 'Lupa';

  doc.rect(0, 0, doc.page.width, 8).fill(teal);
  doc.fillColor(teal).font('Helvetica-Bold').fontSize(20).text(org, 64, 56);
  doc.fillColor(mut).font('Helvetica').fontSize(9).text([r.cfg?.taxId ? `${t.nit} ${r.cfg.taxId}` : null, r.cfg?.address, r.cfg?.email, r.cfg?.phone].filter(Boolean).join('  ·  '), 64, 82);

  doc.fillColor(ink).font('Helvetica-Bold').fontSize(13).text(t.title, 64, 124, { width: W, align: 'right' });
  doc.fillColor(berry).fontSize(11).text(`${t.no} ${r.b.number}`, { width: W, align: 'right' });
  doc.fillColor(mut).font('Helvetica').fontSize(9).text(`${t.city}: ${r.cfg?.city ?? 'Bogotá'}, ${fmtDate(r.b.issueDate, l)}`, { width: W, align: 'right' });

  let y = 196;
  doc.moveTo(64, y).lineTo(64 + W, y).strokeColor(line).stroke();
  y += 18;
  doc.fillColor(ink).font('Helvetica-Bold').fontSize(12).text(r.c.name.toUpperCase(), 64, y, { width: W });
  if (r.c.taxId) doc.font('Helvetica').fontSize(10).fillColor(mut).text(`${t.nit} ${r.c.taxId}`);
  y = doc.y + 18;
  doc.fillColor(mut).font('Helvetica').fontSize(10).text(t.owes, 64, y);
  doc.fillColor(ink).font('Helvetica-Bold').fontSize(12).text(org.toUpperCase() + (r.cfg?.taxId ? `  ·  ${t.nit} ${r.cfg.taxId}` : ''), 64, doc.y + 2, { width: W });
  y = doc.y + 18;
  doc.fillColor(mut).font('Helvetica').fontSize(10).text(t.sum, 64, y);
  doc.fillColor(teal).font('Helvetica-Bold').fontSize(24).text(formatMoney(r.b.amount, r.p.currency, l), 64, doc.y + 2);
  doc.fillColor(ink).font('Helvetica-Oblique').fontSize(10).text(`(${amountInWords(r.b.amount, r.p.currency, l)})`, { width: W });

  y = doc.y + 24;
  doc.moveTo(64, y).lineTo(64 + W, y).strokeColor(line).stroke();
  y += 14;
  const rows: [string, string][] = [
    [t.concept, r.b.concept ?? r.i.name],
    [t.project, r.p.name],
    ...(r.k ? [[t.contract, `${r.k.code} · ${r.k.name}`] as [string, string]] : []),
    [t.instalment, r.i.name],
    [t.due, fmtDate(r.b.dueDate ?? r.i.dueDate, l)],
    ...(r.b.docType === 'EINVOICE' ? [[t.einvoice, r.b.number] as [string, string]] : []),
    ...(Number(r.b.vat) > 0 ? [[t.base, formatMoney(r.b.taxBase, r.p.currency, l)] as [string, string], [t.vat, formatMoney(r.b.vat, r.p.currency, l)] as [string, string]] : []),
  ];
  for (const [k, v] of rows) {
    doc.fillColor(mut).font('Helvetica').fontSize(9).text(k, 64, y, { width: 140 });
    doc.fillColor(ink).font('Helvetica').fontSize(10).text(v, 210, y, { width: W - 146 });
    y = Math.max(doc.y, y + 14) + 8;
  }
  y += 6;
  doc.roundedRect(64, y, W, 44, 6).fill('#f1f4fa');
  doc.fillColor(mut).font('Helvetica').fontSize(10).text(t.total, 80, y + 16);
  doc.fillColor(ink).font('Helvetica-Bold').fontSize(14).text(formatMoney(r.b.amount, r.p.currency, l), 64, y + 14, { width: W - 16, align: 'right' });

  y += 130;
  doc.moveTo(64, y).lineTo(280, y).strokeColor(ink).stroke();
  doc.fillColor(ink).font('Helvetica-Bold').fontSize(10).text(org, 64, y + 6);
  doc.fillColor(mut).font('Helvetica').fontSize(9).text(t.sign);
  if (r.cfg?.bankInfo) {
    doc.fillColor(mut).font('Helvetica-Bold').fontSize(9).text(t.bank, 320, y - 2, { width: W - 256 });
    doc.fillColor(ink).font('Helvetica').fontSize(9).text(r.cfg.bankInfo, 320, doc.y + 2, { width: W - 256 });
  }

  // Printed from Lupa it is always a draft: no DIAN submission.
  doc.fillColor('#b4232c').font('Helvetica-Bold').fontSize(9).text(t.draft, 64, doc.page.height - 96, { width: W, align: 'center' });
  doc.fillColor(mut).font('Helvetica').fontSize(8).text(t.footer, 64, doc.page.height - 80, { width: W, align: 'center' });
  doc.end();
  return done;
}

@Module({ controllers: [BillingController, CommitmentsController] })
export class BillingModule {}
