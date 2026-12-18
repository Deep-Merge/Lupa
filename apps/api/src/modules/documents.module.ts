import {
  Body, Controller, Get, HttpCode, Module, Param, Post, Res, StreamableFile, UploadedFile, UseInterceptors, Delete, Patch,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { documentVersions, documents } from '../db/schema.js';
import type { CompanyScope } from '@lupa/core';
import { Area, AuditService, InScope, type AuthUser, type Db, fail, notFound } from '../common/common.js';
import { DayStr, LedgerService, patchOf } from '../common/ledger.js';

const ALLOWED = new Set([
  'application/pdf', 'image/png', 'image/jpeg', 'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel',
  'text/csv', 'application/zip',
]);
const MAX = 25 * 1024 * 1024;

/**
 * The browser's declared type is only a claim: the first bytes must agree with it,
 * so a renamed script or page never lands as a "picture" or a "spreadsheet".
 */
export function contentMatches(mime: string, buf: Buffer): boolean {
  const head = (n: number) => buf.subarray(0, n);
  const starts = (...b: number[]) => b.every((x, i) => buf[i] === x);
  switch (mime) {
    case 'application/pdf': return head(5).toString('latin1') === '%PDF-';
    case 'image/png': return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case 'image/jpeg': return starts(0xff, 0xd8, 0xff);
    case 'image/webp': return head(4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP';
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
    case 'application/zip': return starts(0x50, 0x4b, 0x03, 0x04) || starts(0x50, 0x4b, 0x05, 0x06);
    case 'application/msword':
    case 'application/vnd.ms-excel': return starts(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
    case 'text/csv': {
      const s = head(4096);
      return !s.includes(0) && !/^\s*</.test(s.toString('utf8'));
    }
    default: return false;
  }
}

const DocIn = z.object({
  projectId: z.uuid(),
  kind: z.enum(['CONTRACT', 'BILL_SUPPORT', 'MINUTES', 'BILL', 'RECEIPT', 'REPORT', 'OTHER']),
  name: z.string().trim().min(2).max(200),
  required: z.boolean().optional(),
  dueDate: DayStr.nullish(),
});

export interface UploadedFileLike { originalname: string; mimetype: string; size: number; buffer: Buffer }

export const uploadDir = (config: ConfigService) => path.resolve(process.cwd(), config.get<string>('UPLOAD_DIR') ?? '../../.data/uploads');

/** Bill supports: PDF only, up to 15 MB, and the file must really start as a PDF. */
export const PDF_MAX = 15 * 1024 * 1024;
export function checkPdf(file?: UploadedFileLike) {
  if (!file) fail('fileRequired');
  if (file!.mimetype !== 'application/pdf' || file!.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') fail('pdfOnly');
  if (file!.size > PDF_MAX) fail('fileTooLarge');
}

/** Writes the file and adds it as the document's next version; earlier versions stay. */
export async function storeVersion(db: Db, dir: string, d: typeof documents.$inferSelect, file: UploadedFileLike, userId: string) {
  const key = `${d.projectId}/${randomUUID()}`;
  const full = path.join(dir, key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, file.buffer);
  const version = d.currentVersion + 1;
  return db.transaction(async (tx) => {
    const [v] = await tx.insert(documentVersions).values({
      documentId: d.id, version, fileName: file.originalname.slice(0, 200), mime: file.mimetype, size: file.size, storageKey: key, uploadedBy: userId,
    }).returning();
    await tx.update(documents).set({ currentVersion: version }).where(eq(documents.id, d.id));
    return v;
  });
}

@Area('documents')
@Controller('documents')
export class DocumentsController {
  private readonly dir: string;
  constructor(
    @InjectDrizzle() private readonly db: Db,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    config: ConfigService,
  ) {
    this.dir = uploadDir(config);
  }

  /** The project must be reachable for this user in this company scope; returns its company for the audit. */
  private async assertProject(u: AuthUser, scope: CompanyScope, projectId: string) {
    return (await this.ledger.project(u, scope, projectId)).companyId;
  }

  /** A document slot: an expected file (marked missing until uploaded) or one being uploaded now. */
  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: DocIn }) b: z.infer<typeof DocIn>) {
    const companyId = await this.assertProject(u, scope, b.projectId);
    const [d] = await this.db.insert(documents).values(b).returning();
    await this.audit.log(u, 'create', 'document', d.id, d.name, undefined, { companyId });
    return d;
  }

  @Patch(':id')
  async edit(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: patchOf(DocIn.omit({ projectId: true })) }) b: Partial<z.infer<typeof DocIn>>) {
    const [cur] = await this.db.select().from(documents).where(eq(documents.id, id));
    if (!cur) throw notFound();
    const companyId = await this.assertProject(u, scope, cur.projectId);
    const [d] = await this.db.update(documents).set(b).where(eq(documents.id, id)).returning();
    await this.audit.log(u, 'update', 'document', id, d.name, b, { companyId });
    return d;
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string) {
    const [cur] = await this.db.select().from(documents).where(eq(documents.id, id));
    if (!cur) throw notFound();
    const companyId = await this.assertProject(u, scope, cur.projectId);
    if (cur.currentVersion > 0) fail('documentHasFiles');
    await this.db.delete(documents).where(eq(documents.id, id));
    await this.audit.log(u, 'delete', 'document', id, cur.name, undefined, { companyId });
  }

  /** Uploads a new version. Earlier versions stay available. */
  @Post(':id/versions')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX } }))
  async upload(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @UploadedFile() file?: UploadedFileLike) {
    if (!file) fail('fileRequired');
    if (!ALLOWED.has(file!.mimetype) || !contentMatches(file!.mimetype, file!.buffer)) fail('fileType');
    const [d] = await this.db.select().from(documents).where(eq(documents.id, id));
    if (!d) throw notFound();
    const companyId = await this.assertProject(u, scope, d.projectId);
    if (d.kind === 'BILL_SUPPORT') checkPdf(file);
    const out = await storeVersion(this.db, this.dir, d, file!, u.id);
    await this.audit.log(u, 'upload', 'document', id, `${d.name} v${out.version}`, undefined, { companyId });
    return out;
  }

  @Get(':id/versions/:version')
  async download(
    @CurrentUser() u: AuthUser, @InScope() scope: CompanyScope,
    @Param('id') id: string,
    @Param('version') version: string,
    @Res({ passthrough: true }) res: { setHeader(k: string, v: string): void },
  ) {
    const [d] = await this.db.select().from(documents).where(eq(documents.id, id));
    if (!d) throw notFound();
    await this.assertProject(u, scope, d.projectId);
    const [v] = await this.db.select().from(documentVersions).where(and(eq(documentVersions.documentId, id), eq(documentVersions.version, Number(version))));
    if (!v) throw notFound();
    res.setHeader('Content-Type', v.mime);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(v.fileName)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(createReadStream(path.join(this.dir, v.storageKey)));
  }
}

@Module({ controllers: [DocumentsController] })
export class DocumentsModule {}
