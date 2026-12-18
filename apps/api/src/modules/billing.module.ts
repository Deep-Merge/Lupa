import { Body, Controller, Get, Module, Param, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import PDFDocument from 'pdfkit';
import { checkBill, checkInstalment, formatMoney, type BillStatus, type CompanyScope, type Locale } from '@lupa/core';
import { billSupports, bills, clients, companies, contracts, instalments, payments, projects } from '../db/schema.js';
import { Area, AuditService, InScope, type AuthUser, type Db, fail, inScope, notFound, todayBogota } from '../common/common.js';
import { DayStr, LedgerService, Money, patchOf } from '../common/ledger.js';
import { amountInWords } from '../common/words.js';

const InstalmentIn = z.object({
  name: z.string().trim().min(2).max(120),
  amount: Money,
  issueDate: DayStr,
  dueDate: DayStr,
  status: z.enum(['PLANNED', 'ISSUED', 'CANCELLED']).optional(),
});

const BillIn = z.object({
  instalmentId: z.uuid(),
  issueDate: DayStr.optional(),
  concept: z.string().max(1000).nullish(),
});

const BillPatch = z.object({
  status: z.enum(['DRAFT', 'ISSUED', 'FILED', 'OBSERVED', 'ACCEPTED', 'CANCELLED']).optional(),
  filingNumber: z.string().trim().max(60).nullish(),
  filedAt: DayStr.nullish(),
  observation: z.string().max(2000).nullish(),
  concept: z.string().max(1000).nullish(),
});

/** Allowed moves of a cuenta de cobro. */
const BILL_FLOW: Record<BillStatus, BillStatus[]> = {
  DRAFT: ['ISSUED', 'CANCELLED'],
  ISSUED: ['FILED', 'CANCELLED'],
  FILED: ['OBSERVED', 'ACCEPTED', 'CANCELLED'],
  OBSERVED: ['FILED', 'CANCELLED'],
  ACCEPTED: [],
  CANCELLED: [],
};

const DEFAULT_SUPPORTS = ['REPORT', 'SUPERVISOR_CERT', 'PILA', 'RUT'] as const;

@Area('billing')
@Controller()
export class BillingController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService, private readonly ledger: LedgerService) {}

  /** The bill, if its project is reachable in this company scope. */
  private async bill(u: AuthUser, scope: CompanyScope, id: string) {
    const [b] = await this.db.select().from(bills).where(eq(bills.id, id));
    if (!b) throw notFound();
    const p = await this.ledger.project(u, scope, b.projectId);
    return { b, p };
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
    if (next.status === 'CANCELLED') {
      const active = await this.db.select().from(bills).where(and(eq(bills.instalmentId, id), ne(bills.status, 'CANCELLED')));
      if (active.length) fail('activeBillExists');
    }
    const [i] = await this.db.update(instalments).set(b).where(eq(instalments.id, id)).returning();
    await this.audit.log(u, 'update', 'instalment', id, i.name, b, { companyId: p.companyId });
    return i;
  }

  /* ---------- Cuentas de cobro ---------- */

  @Get('bills')
  async list(@InScope() scope: CompanyScope, @Query('status') status?: string) {
    const rows = await this.db
      .select({ b: bills, companyId: projects.companyId, projectName: projects.name, projectCode: projects.code, currency: projects.currency, clientName: clients.name, instalmentName: instalments.name, dueDate: instalments.dueDate })
      .from(bills)
      .innerJoin(projects, eq(projects.id, bills.projectId))
      .innerJoin(clients, eq(clients.id, projects.clientId))
      .innerJoin(instalments, eq(instalments.id, bills.instalmentId))
      .where(and(status ? eq(bills.status, status as BillStatus) : undefined, inScope(projects.companyId, scope)))
      .orderBy(sql`${bills.issueDate} desc`);
    const ids = rows.map((r) => r.b.id);
    const sup = ids.length ? await this.db.select().from(billSupports).where(inArray(billSupports.billId, ids)) : [];
    return rows.map((r) => {
      const s = sup.filter((x) => x.billId === r.b.id);
      return { ...r.b, companyId: r.companyId, projectName: r.projectName, projectCode: r.projectCode, currency: r.currency, clientName: r.clientName, instalmentName: r.instalmentName, dueDate: r.dueDate, supportsDone: s.filter((x) => x.done).length, supportsTotal: s.length };
    });
  }

  @Post('bills')
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: BillIn }) b: z.infer<typeof BillIn>) {
    const [i] = await this.db.select().from(instalments).where(eq(instalments.id, b.instalmentId));
    if (!i) throw notFound();
    const p = await this.ledger.project(u, scope, i.projectId);
    if (i.status === 'CANCELLED') fail('instalmentNotIssued');
    const existing = await this.db.select().from(bills).where(eq(bills.instalmentId, i.id));
    fail(checkBill({ instalmentId: i.id, amount: i.amount }, i, existing));
    // Numbered with the issuing company's prefix: CC-PGN-004, NX-ANA-001…
    const [co] = await this.db.select({ prefix: companies.billPrefix }).from(companies).where(eq(companies.id, p.companyId));
    const [{ n }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(bills).where(eq(bills.projectId, p.id));
    const number = `${co?.prefix ?? 'CC'}-${p.code.toUpperCase()}-${String(n + 1).padStart(3, '0')}`;
    const bill = await this.db.transaction(async (tx) => {
      const [created] = await tx.insert(bills).values({
        projectId: p.id, instalmentId: i.id, number, amount: i.amount, issueDate: b.issueDate ?? todayBogota(), concept: b.concept ?? i.name, status: 'DRAFT',
      }).returning();
      await tx.insert(billSupports).values(DEFAULT_SUPPORTS.map((kind) => ({ billId: created.id, kind })));
      await this.audit.log(u, 'create', 'bill', created.id, created.number, undefined, { companyId: p.companyId, tx });
      return created;
    });
    return bill;
  }

  @Patch('bills/:id')
  async update(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: BillPatch }) b: z.infer<typeof BillPatch>) {
    const { b: cur, p } = await this.bill(u, scope, id);
    if (b.status && b.status !== cur.status) {
      if (!BILL_FLOW[cur.status].includes(b.status)) fail('badTransition');
      if (b.status === 'FILED' && !(b.filingNumber ?? cur.filingNumber)) fail('filingNumberRequired');
    }
    const patch = { ...b, filedAt: b.status === 'FILED' && !b.filedAt && !cur.filedAt ? todayBogota() : b.filedAt };
    const out = await this.db.transaction(async (tx) => {
      const [bill] = await tx.update(bills).set(patch).where(eq(bills.id, id)).returning();
      // Issuing the cuenta de cobro issues its instalment: from then on it counts in receivables.
      if (b.status === 'ISSUED') {
        await tx.update(instalments).set({ status: 'ISSUED', issueDate: bill.issueDate }).where(and(eq(instalments.id, bill.instalmentId), eq(instalments.status, 'PLANNED')));
      }
      await this.audit.log(u, b.status ? `status:${b.status}` : 'update', 'bill', id, bill.number, b, { companyId: p.companyId, tx });
      return bill;
    });
    return out;
  }

  @Patch('bills/:id/supports/:sid')
  async toggleSupport(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Param('sid') sid: string, @Body({ schema: z.object({ done: z.boolean(), documentId: z.uuid().nullish() }) }) b: { done: boolean; documentId?: string | null }) {
    const { p } = await this.bill(u, scope, id);
    const [s] = await this.db.update(billSupports).set(b).where(and(eq(billSupports.id, sid), eq(billSupports.billId, id))).returning();
    if (!s) throw notFound();
    await this.audit.log(u, 'support', 'bill', s.billId, `${s.kind}:${b.done}`, undefined, { companyId: p.companyId });
    return s;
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

const L = {
  es: { title: 'CUENTA DE COBRO', no: 'No.', city: 'Ciudad y fecha', owes: 'DEBE A', sum: 'LA SUMA DE', concept: 'Por concepto de', contract: 'Contrato', instalment: 'Cuota', due: 'Fecha de vencimiento', project: 'Proyecto', total: 'Total a pagar', sign: 'Firma', bank: 'Datos para el pago', nit: 'NIT', footer: 'Documento generado por Lupa' },
  en: { title: 'COLLECTION INVOICE', no: 'No.', city: 'City and date', owes: 'OWES', sum: 'THE SUM OF', concept: 'For', contract: 'Contract', instalment: 'Instalment', due: 'Due date', project: 'Project', total: 'Total due', sign: 'Signature', bank: 'Payment details', nit: 'Tax ID', footer: 'Generated by Lupa' },
};

function fmtDate(d: string, l: Locale) {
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
    [t.due, fmtDate(r.i.dueDate, l)],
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

  doc.fillColor(mut).fontSize(8).text(t.footer, 64, doc.page.height - 80, { width: W, align: 'center' });
  doc.end();
  return done;
}

@Module({ controllers: [BillingController] })
export class BillingModule {}
