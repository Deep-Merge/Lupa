import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { and, eq } from 'drizzle-orm';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as s from '../src/db/schema.js';
import { freshDb, signIn, startApp } from './helpers.js';

type Session = Awaited<ReturnType<typeof signIn>>;
const PASS = 'document-test-password-2026';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

describe('contract and project document folders', () => {
  let app: INestApplication;
  let testDb: Awaited<ReturnType<typeof freshDb>>['db'];
  let close: () => Promise<void>;
  let uploads: string;
  const previousUploads = process.env.UPLOAD_DIR;
  let director: Session, financeB: Session, sales: Session, collaborator: Session;
  let contractId: string, projectId: string, otherContract: string;
  const folderPath = '/documents/folders';
  const slot = { name: 'Signed document', kind: 'CONTRACT' };

  beforeAll(async () => {
    const { url, db, pool } = await freshDb('lupa_test_document_folders');
    testDb = db;
    close = () => pool.end();
    uploads = await mkdtemp(join(tmpdir(), 'lupa-documents-'));
    process.env.UPLOAD_DIR = uploads;
    const [a] = await db.select().from(s.companies);
    const [b] = await db.insert(s.companies).values({ name: 'Other company', shortName: 'Other', taxId: '200123456', billPrefix: 'OT' }).returning();
    const hash = await new PasswordHasher().hash(PASS);
    const emails = ['director@docs.test', 'finance@docs.test', 'sales@docs.test', 'member@docs.test'];
    const roles = ['DIRECTOR', 'FINANCE', 'SALES', 'COLLABORATOR'] as const;
    await db.insert(s.users).values(roles.map((role, i) => ({
      role, email: emails[i], name: role, passwordHash: hash, status: 'ACTIVE' as const, companyId: role === 'FINANCE' ? b.id : a.id,
    })));
    const [client] = await db.insert(s.clients).values({ companyId: a.id, name: 'Example' }).returning();
    const base = { companyId: a.id, clientId: client.id, name: 'Sample', amount: '3000000', currency: 'COP' as const, startDate: '2026-02-01' };
    const [c1, c2] = await db.insert(s.contracts).values([{ ...base, code: 'C-1' }, { ...base, code: 'C-2' }]).returning();
    const [p] = await db.insert(s.projects).values({ ...base, contractId: c2.id, code: 'P-2' }).returning();
    contractId = c1.id;
    otherContract = c2.id;
    projectId = p.id;
    app = await startApp(url);
    [director, financeB, sales, collaborator] = await Promise.all(emails.map((email) => signIn(app, email, PASS)));
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await close?.();
    if (previousUploads === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = previousUploads;
    if (uploads) await rm(uploads, { recursive: true, force: true });
  });

  it('stores versions in a nested contract folder without a project, and preserves them when moving the file', async () => {
    const parent = (await director.post(folderPath).send({ contractId, name: 'Legal' }).expect(201)).body;
    const child = (await director.post(folderPath).send({ contractId, parentId: parent.id, name: 'Signed' }).expect(201)).body;
    const doc = (await director.post('/documents').send({ contractId, folderId: child.id, ...slot }).expect(201)).body;
    expect(doc).toMatchObject({ projectId: null, contractId, folderId: child.id, currentVersion: 0 });
    const path = `/documents/${doc.id}`;
    const upload = (who: Session, file = PDF) => who.post(`${path}/versions`).attach('file', file, { filename: 'signed.pdf', contentType: 'application/pdf' });
    await upload(director, Buffer.from('not a PDF')).expect(422);
    const first = await upload(director).expect(201);
    expect(first.body).not.toHaveProperty('storageKey');
    await director.patch(path).send({ folderId: null }).expect(200);
    await upload(director).expect(201);
    const root = (await director.get(`/documents?contractId=${contractId}`).expect(200)).body;
    expect(root.folders).toEqual(expect.arrayContaining([parent, child]));
    expect(root.documents).toContainEqual(expect.objectContaining({ id: doc.id, currentVersion: 2, folderId: null }));
    const moved = (await director.patch(path).send({ folderId: parent.id }).expect(200)).body;
    expect(moved).toMatchObject({ name: slot.name, currentVersion: 2, folderId: parent.id });
    const listing = (await sales.get(`/documents?contractId=${contractId}`).expect(200)).body;
    expect(JSON.stringify(listing)).not.toContain('storageKey');
    expect(listing.documents.find((d: { id: string }) => d.id === doc.id).versions).toMatchObject([{ version: 2 }, { version: 1 }]);
    expect((await sales.get(`${path}/versions/1`).expect(200)).body).toEqual(PDF);
    await director.del(path).expect(422);
    await sales.patch(path).send({ folderId: null }).expect(403);
    await upload(sales).expect(403);
    await collaborator.get(`/documents?contractId=${contractId}`).expect(403);
    await financeB.get(`/documents?contractId=${contractId}`).expect(404);
    await financeB.get(`${path}/versions/1`).expect(404);
    await financeB.del(path).expect(404);
    await upload(financeB).expect(404);
  });

  it.each(['contractId', 'projectId'])('removes only the confirmed document and its versions in a %s folder', async (key) => {
    const id = key === 'projectId' ? projectId : contractId;
    const owner = { [key]: id };
    const folder = (await director.post(folderPath).send({ ...owner, name: 'Revision' }).expect(201)).body;
    const create = async (name: string) => (await director.post('/documents')
      .send({ ...owner, folderId: folder.id, kind: 'REPORT', name }).expect(201)).body.id as string;
    const upload = async (docId: string) => (await director.post(`/documents/${docId}/versions`)
      .attach('file', PDF, { filename: 'report.pdf', contentType: 'application/pdf' }).expect(201)).body.id as string;
    const other = await create('Keep this report');
    const otherVersion = await upload(other);
    const dir = key === 'projectId' ? join(uploads, projectId) : join(uploads, 'contracts', contractId);
    const originalFiles = (await readdir(dir)).sort();
    const doc = await create('Delete this report');
    const path = `/documents/${doc}`;
    const empty = await create('Empty slot');
    await director.del(`/documents/${empty}?versionId=${otherVersion}`).expect(422);
    await director.del(`/documents/${empty}`).expect(204);
    const first = await upload(doc);
    const latest = await upload(doc);
    const confirmed = `${path}?versionId=${latest}`;
    await financeB.del(confirmed).expect(404);
    if (key === 'contractId') await sales.del(confirmed).expect(403);
    else await collaborator.del(confirmed).expect(404);
    await director.del(path).expect(422);
    await director.del(`${path}?versionId=${first}`).expect(422);
    await director.del(`${path}?versionId=${otherVersion}`).expect(422);
    expect((await director.get(`${path}/versions/1`).expect(200)).body).toEqual(PDF);
    expect((await director.get(`${path}/versions/2`).expect(200)).body).toEqual(PDF);
    expect(await readdir(dir)).toHaveLength(originalFiles.length + 2);

    // The first version is processed last. A wrong key must roll back the staged latest file.
    const firstVersion = eq(s.documentVersions.id, first);
    const [stored] = await testDb.select().from(s.documentVersions).where(firstVersion);
    await testDb.update(s.documentVersions).set({ storageKey: 'invalid' }).where(firstVersion);
    expect((await director.del(confirmed).expect(422)).body.code).toBe('documentStorageError');
    await testDb.update(s.documentVersions).set({ storageKey: stored.storageKey }).where(firstVersion);
    expect((await director.get(`${path}/versions/2`).expect(200)).body).toEqual(PDF);

    await director.del(confirmed).expect(204);
    await director.del(confirmed).expect(404);
    await director.get(`${path}/versions/1`).expect(404);
    await director.get(`${path}/versions/2`).expect(404);
    expect((await readdir(dir)).sort()).toEqual(originalFiles);
    expect(await testDb.select().from(s.documentVersions).where(eq(s.documentVersions.documentId, doc))).toHaveLength(0);
    const audit = await testDb.select().from(s.auditLog).where(and(eq(s.auditLog.entityId, doc), eq(s.auditLog.action, 'delete')));
    expect(audit).toMatchObject([{ entity: 'document', companyId: expect.any(String), userId: expect.any(String) }]);
    const listing = (await director.get(`/documents?${key}=${id}`).expect(200)).body;
    expect(listing.folders).toContainEqual(folder);
    expect(listing.documents).not.toContainEqual(expect.objectContaining({ id: doc }));
    expect(listing.documents).toContainEqual(expect.objectContaining({ id: other, folderId: folder.id, currentVersion: 1 }));
    expect((await director.get(`/documents/${other}/versions/1`).expect(200)).body).toEqual(PDF);
  });

  it('protects a bill support until it is detached from the bill', async () => {
    const [inst] = await testDb.insert(s.instalments).values({ projectId, name: 'Milestone', amount: '500' }).returning();
    const [bill] = await testDb.insert(s.bills).values({
      projectId, instalmentId: inst.id, number: 'TEST-1', issueDate: '2026-04-01', amount: '500', taxBase: '500',
    }).returning();
    const [support] = await testDb.insert(s.billSupports).values({ billId: bill.id, kind: 'REPORT' }).returning();
    const file = `/bills/${bill.id}/supports/${support.id}/file`;
    const { documentId } = (await director.post(file).attach('file', PDF, { filename: 'support.pdf', contentType: 'application/pdf' }).expect(201)).body;
    const [version] = await testDb.select().from(s.documentVersions).where(eq(s.documentVersions.documentId, documentId));
    const target = `/documents/${documentId}?versionId=${version.id}`;
    expect((await director.del(target).expect(422)).body.code).toBe('documentLinkedToBill');
    expect(await testDb.select().from(s.billSupports).where(eq(s.billSupports.id, support.id))).toMatchObject([{ documentId, done: true }]);
    expect((await director.get(`/documents/${documentId}/versions/1`).expect(200)).body).toEqual(PDF);
    await director.del(file).expect(204);
    await director.del(target).expect(204);
    expect(await testDb.select().from(s.billSupports).where(eq(s.billSupports.id, support.id))).toMatchObject([{ documentId: null, done: false }]);
  });

  it('renames nested contract folders in place, keeping children, files and versions accessible', async () => {
    const parent = (await director.post(folderPath).send({ contractId, name: 'Carpeta A' }).expect(201)).body;
    const child = (await director.post(folderPath).send({ contractId, parentId: parent.id, name: 'Carpeta B' }).expect(201)).body;
    const doc = (await director.post('/documents').send({ contractId, folderId: child.id, ...slot }).expect(201)).body;
    const versions = `/documents/${doc.id}/versions`;
    await director.post(versions).attach('file', PDF, { filename: 'signed.pdf', contentType: 'application/pdf' }).expect(201);
    const renamed = await director.patch(`${folderPath}/${parent.id}`).send({ name: '  Contratación  ' }).expect(200);
    expect(renamed.body).toEqual({ ...parent, name: 'Contratación' });
    const path = `${folderPath}/${child.id}`;
    const nested = await director.patch(path).send({ name: 'Anexos' }).expect(200);
    expect(nested.body).toEqual({ ...child, name: 'Anexos' });
    await sales.patch(path).send({ name: 'Denied' }).expect(403);
    await financeB.patch(path).send({ name: 'Outside company' }).expect(404);
    const listing = (await sales.get(`/documents?contractId=${contractId}`).expect(200)).body;
    expect(listing.folders).toEqual(expect.arrayContaining([renamed.body, nested.body]));
    expect(listing.documents).toContainEqual(expect.objectContaining({ id: doc.id, folderId: child.id, currentVersion: 1 }));
    expect((await sales.get(`${versions}/1`).expect(200)).body).toEqual(PDF);
  });

  it('allows only a valid new name within the assigned project and rejects duplicate siblings', async () => {
    const folder = (await director.post(folderPath).send({ projectId, name: 'Provisional' }).expect(201)).body;
    const sibling = (await director.post(folderPath).send({ projectId, name: 'Entregas' }).expect(201)).body;
    const path = `${folderPath}/${folder.id}`;
    await collaborator.patch(path).send({ name: 'Unassigned' }).expect(404);
    for (const name of ['.', '..', '   ', 'x/y', 'x\\y', 'x'.repeat(121)]) await director.patch(path).send({ name }).expect(400);
    await director.patch(path).send({ name: 'Move', parentId: sibling.id }).expect(400);
    await director.patch(path).send({ name: 'Reassign', contractId }).expect(400);
    const duplicate = await director.patch(path).send({ name: '  entregas  ' }).expect(422);
    expect(duplicate.body.code).toBe('duplicateFolder');
    const listing = (await director.get(`/documents?projectId=${projectId}`).expect(200)).body;
    expect(listing.folders).toEqual(expect.arrayContaining([folder, sibling]));
    await director.post(folderPath).send({ projectId, name: 'Actas', parentId: sibling.id }).expect(201);
    const renamed = await director.patch(path).send({ name: 'Actas' }).expect(200);
    expect(renamed.body).toEqual({ ...folder, name: 'Actas' });
  });

  it('never mixes a project with its contract or another owner, and keeps existing root uploads valid', async () => {
    const folder = (await director.post(folderPath).send({ projectId, name: 'Reports' }).expect(201)).body;
    const original = (await director.post('/documents').send({ projectId, ...slot }).expect(201)).body;
    expect(original.folderId).toBeNull();
    const path = `/documents/${original.id}`;
    await director.patch(path).send({ folderId: folder.id }).expect(200);
    await director.post(`${path}/versions`).attach('file', PDF, { filename: 'version.pdf', contentType: 'application/pdf' }).expect(201);
    const project = (await director.get(`/documents?projectId=${projectId}`).expect(200)).body;
    expect(project.documents).toContainEqual(expect.objectContaining({ id: original.id, folderId: folder.id, currentVersion: 1 }));
    const own = (await director.post(folderPath).send({ contractId: otherContract, name: 'Reports' }).expect(201)).body;
    await director.post(folderPath).send({ contractId: otherContract, name: 'Nested', parentId: folder.id }).expect(404);
    await director.post(folderPath).send({ contractId, name: 'Nested', parentId: own.id }).expect(404);
    await director.post('/documents').send({ contractId, folderId: own.id, ...slot }).expect(404);
    await director.patch(path).send({ folderId: own.id }).expect(404);
    await director.patch(path).send({ contractId, folderId: null }).expect(400);
    await collaborator.get(`/documents?projectId=${projectId}`).expect(404);
    await financeB.post(folderPath).send({ projectId, name: 'Other' }).expect(404);
    await sales.post(folderPath).send({ contractId, name: 'Other' }).expect(403);
    expect((await director.get(`/documents?contractId=${otherContract}`).expect(200)).body.documents).toEqual([]);
  });

  it('rejects ambiguous owners, invalid names and duplicate sibling names', async () => {
    await director.get('/documents').expect(400);
    await director.get(`/documents?projectId=${projectId}&contractId=${contractId}`).expect(400);
    await director.post('/documents').send({ projectId, contractId, ...slot }).expect(400);
    await director.post(folderPath).send({ name: 'Empty' }).expect(400);
    for (const name of ['.', '..', '   ', 'x/y', 'x\\y']) await director.post(folderPath).send({ contractId, name }).expect(400);
    const first = (await director.post(folderPath).send({ contractId, name: '  Archive  ' }).expect(201)).body;
    expect(first.name).toBe('Archive');
    const dup = await director.post(folderPath).send({ contractId, name: 'archive', parentId: null }).expect(422);
    expect(dup.body.code).toBe('duplicateFolder');
    await director.post(folderPath).send({ contractId, parentId: first.id, name: 'Archive' }).expect(201);
    await director.post(folderPath).send({ contractId, parentId: first.id, name: 'Archive' }).expect(422);
  });
});
