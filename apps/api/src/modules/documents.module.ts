import {
  Body, Controller, Get, HttpCode, Logger, Module, Param, Post, Query, Res, StreamableFile, UploadedFile, UseInterceptors, Delete, Patch,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { billSupports, contracts, documentFolders, documentVersions, documents } from '../db/schema.js';
import { canView, canWrite, type CompanyScope } from '@lupa/core';
import { Area, AuditService, InScope, RuleException, type AuthUser, type Db, fail, inScope, notFound, uniqueViolation } from '../common/common.js';
import { DayStr, LedgerService } from '../common/ledger.js';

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

const ownerFields = { projectId: z.uuid().nullish(), contractId: z.uuid().nullish() };
const OwnerIn = z.object(ownerFields).refine(oneOwner);
type Owner = z.infer<typeof OwnerIn>;
function oneOwner(o: { projectId?: string | null; contractId?: string | null }) {
  return !!o.projectId !== !!o.contractId;
}
function ownedBy(table: typeof documents | typeof documentFolders, owner: Owner) {
  return owner.projectId ? eq(table.projectId, owner.projectId) : eq(table.contractId, owner.contractId!);
}
const FolderName = z.string().trim().min(1).max(120).refine((s) => s !== '.' && s !== '..' && !/[\\/]/.test(s) && !s.includes('\0'));
const RenameFolder = z.object({ name: FolderName }).strict();
const FolderIn = z.object({
  ...ownerFields,
  parentId: z.uuid().nullish(),
  name: FolderName,
}).refine(oneOwner);
const DocFields = z.object({
  folderId: z.uuid().nullish(),
  kind: z.enum(['CONTRACT', 'BILL_SUPPORT', 'MINUTES', 'BILL', 'RECEIPT', 'REPORT', 'OTHER']),
  name: z.string().trim().min(2).max(200),
  required: z.boolean().optional(),
  dueDate: DayStr.nullish(),
});
const DocIn = DocFields.extend(ownerFields).refine(oneOwner);
const DocPatch = DocFields.partial().strict().refine((v) => Object.keys(v).length > 0);
const folderFields = { id: documentFolders.id, name: documentFolders.name, parentId: documentFolders.parentId };
export const versionFields = {
  id: documentVersions.id, documentId: documentVersions.documentId, version: documentVersions.version,
  fileName: documentVersions.fileName, mime: documentVersions.mime, size: documentVersions.size,
  uploadedBy: documentVersions.uploadedBy, uploadedAt: documentVersions.uploadedAt,
};

export interface UploadedFileLike { originalname: string; mimetype: string; size: number; buffer: Buffer }

export const uploadDir = (config: ConfigService) => path.resolve(process.cwd(), config.get<string>('UPLOAD_DIR') ?? '../../.data/uploads');
const storagePrefix = (owner: Owner) => owner.projectId ?? `contracts/${owner.contractId}`;

/** Bill supports: PDF only, up to 15 MB, and the file must really start as a PDF. */
export const PDF_MAX = 15 * 1024 * 1024;
export function checkPdf(file?: UploadedFileLike) {
  if (!file) fail('fileRequired');
  if (file!.mimetype !== 'application/pdf' || file!.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') fail('pdfOnly');
  if (file!.size > PDF_MAX) fail('fileTooLarge');
}

/** Writes the file and adds it as the document's next version; earlier versions stay. */
export async function storeVersion(db: Db, dir: string, d: typeof documents.$inferSelect, file: UploadedFileLike, userId: string) {
  // Folder names are metadata only. Moving a document never moves the bytes of an existing version.
  const key = `${storagePrefix(d)}/${randomUUID()}`;
  const full = path.join(dir, key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, file.buffer);
  try {
    return await db.transaction(async (tx) => {
      const [updated] = await tx.update(documents).set({ currentVersion: sql`${documents.currentVersion} + 1` })
        .where(eq(documents.id, d.id)).returning({ version: documents.currentVersion });
      if (!updated) throw notFound();
      const [v] = await tx.insert(documentVersions).values({
        documentId: d.id, version: updated.version, fileName: file.originalname.slice(0, 200), mime: file.mimetype, size: file.size, storageKey: key, uploadedBy: userId,
      }).returning(versionFields);
      return v;
    });
  } catch (err) {
    await unlink(full).catch(() => undefined);
    throw err;
  }
}

@Area('documents')
@Controller('documents')
export class DocumentsController {
  private readonly dir: string;
  private readonly log = new Logger('Documents');
  constructor(
    @InjectDrizzle() private readonly db: Db,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    config: ConfigService,
  ) {
    this.dir = uploadDir(config);
  }

  /** Contracts have their own files even before a project is assigned. */
  private async assertOwner(u: AuthUser, scope: CompanyScope, owner: Owner, write: boolean) {
    if (owner.projectId) {
      if (!canView(u, 'projects')) fail('forbidden');
      return (await this.ledger.project(u, scope, owner.projectId)).companyId;
    }
    if (!owner.contractId) throw notFound();
    if (!(write ? canWrite : canView)(u, 'contracts')) fail('forbidden');
    const [contract] = await this.db.select({ companyId: contracts.companyId }).from(contracts)
      .where(and(eq(contracts.id, owner.contractId), inScope(contracts.companyId, scope)));
    if (!contract) throw notFound();
    return contract.companyId;
  }

  private async assertFolder(owner: Owner, folderId?: string | null) {
    if (!folderId) return;
    const [folder] = await this.db.select({ id: documentFolders.id }).from(documentFolders)
      .where(and(eq(documentFolders.id, folderId), ownedBy(documentFolders, owner)));
    if (!folder) throw notFound();
  }

  @Get()
  async list(
    @CurrentUser() u: AuthUser, @InScope() scope: CompanyScope,
    @Query('projectId') projectId?: string, @Query('contractId') contractId?: string,
  ) {
    const parsed = OwnerIn.safeParse({ projectId, contractId });
    if (!parsed.success) throw new RuleException('validation', 400);
    const owner = parsed.data;
    await this.assertOwner(u, scope, owner, false);
    const where = ownedBy(documents, owner);
    const [folders, docs, versions] = await Promise.all([
      this.db.select(folderFields).from(documentFolders).where(ownedBy(documentFolders, owner)).orderBy(asc(documentFolders.name)),
      this.db.select().from(documents).where(where).orderBy(asc(documents.kind), asc(documents.name)),
      this.db.select(versionFields).from(documentVersions).innerJoin(documents, eq(documents.id, documentVersions.documentId))
        .where(where).orderBy(desc(documentVersions.version)),
    ]);
    const byDoc = new Map<string, typeof versions>();
    for (const version of versions) {
      const entries = byDoc.get(version.documentId) ?? [];
      entries.push(version);
      byDoc.set(version.documentId, entries);
    }
    return { folders, documents: docs.map((d) => ({ ...d, versions: byDoc.get(d.id) ?? [] })) };
  }

  @Post('folders')
  async createFolder(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: FolderIn }) b: z.infer<typeof FolderIn>) {
    const companyId = await this.assertOwner(u, scope, b, true);
    await this.assertFolder(b, b.parentId);
    try {
      const [folder] = await this.db.insert(documentFolders).values(b).returning(folderFields);
      await this.audit.log(u, 'create', 'documentFolder', folder.id, folder.name, b, { companyId });
      return folder;
    } catch (e) {
      if (uniqueViolation(e)) throw new RuleException('duplicateFolder');
      throw e;
    }
  }

  @Patch('folders/:id')
  async renameFolder(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: RenameFolder }) b: z.infer<typeof RenameFolder>) {
    if (!z.uuid().safeParse(id).success) throw notFound();
    const [owner] = await this.db.select({ projectId: documentFolders.projectId, contractId: documentFolders.contractId })
      .from(documentFolders).where(eq(documentFolders.id, id));
    if (!owner) throw notFound();
    const companyId = await this.assertOwner(u, scope, owner, true);
    try {
      return await this.db.transaction(async (tx) => {
        const target = and(eq(documentFolders.id, id), ownedBy(documentFolders, owner));
        const [current] = await tx.select(folderFields).from(documentFolders).where(target).for('update');
        if (!current) throw notFound();
        if (current.name === b.name) return current;
        const [folder] = await tx.update(documentFolders).set({ name: b.name }).where(target).returning(folderFields);
        await this.audit.log(u, 'update', 'documentFolder', id, folder.name, { previousName: current.name, name: folder.name }, { companyId, tx });
        return folder;
      });
    } catch (e) {
      if (uniqueViolation(e)) throw new RuleException('duplicateFolder');
      throw e;
    }
  }

  /** A document slot: an expected file (marked missing until uploaded) or one being uploaded now. */
  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: DocIn }) b: z.infer<typeof DocIn>) {
    const companyId = await this.assertOwner(u, scope, b, true);
    await this.assertFolder(b, b.folderId);
    const [d] = await this.db.insert(documents).values(b).returning();
    await this.audit.log(u, 'create', 'document', d.id, d.name, undefined, { companyId });
    return d;
  }

  @Patch(':id')
  async edit(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: DocPatch }) b: z.infer<typeof DocPatch>) {
    const [cur] = await this.db.select().from(documents).where(eq(documents.id, id));
    if (!cur) throw notFound();
    const companyId = await this.assertOwner(u, scope, cur, true);
    await this.assertFolder(cur, b.folderId);
    const [d] = await this.db.update(documents).set(b).where(eq(documents.id, id)).returning();
    if (!d) throw notFound();
    await this.audit.log(u, 'update', 'document', id, d.name, b, { companyId });
    return d;
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Query('versionId') versionId?: string) {
    if (!z.uuid().safeParse(id).success) throw notFound();
    const [cur] = await this.db.select().from(documents).where(eq(documents.id, id));
    if (!cur) throw notFound();
    const companyId = await this.assertOwner(u, scope, cur, true);
    const staged: { original: string; temporary: string }[] = [];
    try {
      await this.db.transaction(async (tx) => {
        // Uploads take the same row lock before incrementing currentVersion.
        const target = and(eq(documents.id, id), ownedBy(documents, cur));
        const [doc] = await tx.select().from(documents).where(target).for('update');
        if (!doc) throw notFound();
        const versions = await tx.select({ id: documentVersions.id, version: documentVersions.version, key: documentVersions.storageKey })
          .from(documentVersions).where(eq(documentVersions.documentId, id)).orderBy(desc(documentVersions.version));
        // A failed upload can clean up an empty slot, never an uploaded version.
        if (versionId === undefined) {
          if (doc.currentVersion || versions.length) fail('documentHasFiles');
        } else if (versions[0]?.id !== versionId || versions[0].version !== doc.currentVersion || versions.length !== doc.currentVersion) {
          fail('documentVersionChanged');
        }
        const [linked] = await tx.select({ id: billSupports.id }).from(billSupports).where(eq(billSupports.documentId, id)).limit(1);
        if (linked) fail('documentLinkedToBill');
        if (versions.length) {
          const keys = versions.map((v) => v.key);
          const [shared] = await tx.select({ id: documentVersions.id }).from(documentVersions)
            .where(and(ne(documentVersions.documentId, id), inArray(documentVersions.storageKey, keys))).limit(1);
          if (shared) fail('documentStorageError');
          // Stage only generated keys in this owner's directory. Restore them on rollback.
          try {
            const prefix = storagePrefix(doc);
            const folder = path.join(await realpath(this.dir), prefix);
            if (await realpath(folder) !== folder) throw new Error('Unexpected upload directory');
            for (const key of keys) {
              const file = path.basename(key);
              if (key !== prefix + '/' + file || !z.uuid().safeParse(file).success) throw new Error('Unexpected storage key');
              const original = path.join(folder, file);
              if (!(await lstat(original)).isFile()) throw new Error('Unexpected upload type');
              const temporary = original + '.deleting-' + randomUUID();
              await rename(original, temporary);
              staged.push({ original, temporary });
            }
          } catch {
            throw new RuleException('documentStorageError');
          }
        }
        await tx.delete(documents).where(target);
        await this.audit.log(u, 'delete', 'document', id, doc.name, { versions: versions.length }, { companyId, tx });
      });
    } catch (error) {
      for (const file of staged) {
        await rename(file.temporary, file.original).catch(() => this.log.error(`Failed to restore a version of document ${id}`));
      }
      throw error;
    }
    for (const file of staged) {
      await unlink(file.temporary).catch(() => this.log.error(`Failed to clean up a deleted version of document ${id}`));
    }
  }

  /** Uploads a new version. Earlier versions stay available. */
  @Post(':id/versions')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX } }))
  async upload(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @UploadedFile() file?: UploadedFileLike) {
    if (!file) fail('fileRequired');
    if (!ALLOWED.has(file!.mimetype) || !contentMatches(file!.mimetype, file!.buffer)) fail('fileType');
    const [d] = await this.db.select().from(documents).where(eq(documents.id, id));
    if (!d) throw notFound();
    const companyId = await this.assertOwner(u, scope, d, true);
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
    await this.assertOwner(u, scope, d, false);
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
