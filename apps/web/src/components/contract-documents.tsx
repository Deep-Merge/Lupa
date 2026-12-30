'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { ChevronDown, ChevronRight, Download, Eye, FilePlus2, FileText, Folder, FolderInput, FolderOpen, FolderPlus, Pencil, Trash2, UploadCloud, X } from 'lucide-react';
import { canWrite } from '@lupa/core';
import { api, qs, withCompany } from '@/lib/api';
import { todayBogota, useErrorText, useFmt } from '@/lib/providers';
import type { DocVersion, DocumentFolder, DocumentKind, DocumentRow } from '@/lib/types';
import { useMe } from './shell';
import { DateInput } from './date-input';
import { PdfViewer } from './pdf-viewer';
import { Select } from './select';
import { Badge, ErrorState, Field, FormError, Grid, LoadingCards } from './ui';
import s from './documents.module.css';

type Owner = { contractId: string; projectId?: never } | { projectId: string; contractId?: never };
type Library = { folders: DocumentFolder[]; documents: DocumentRow[] };
type Operation =
  | { kind: 'folder' | 'upload' | 'request' }
  | { kind: 'rename'; folder: DocumentFolder }
  | { kind: 'move' | 'version' | 'delete'; doc: DocumentRow };
const kinds: DocumentKind[] = ['CONTRACT', 'MINUTES', 'REPORT', 'BILL', 'BILL_SUPPORT', 'RECEIPT', 'OTHER'];
const versionUrl = (id: string, version: number) => withCompany(`/api/documents/${id}/versions/${version}`);

export function ContractDocuments({ contractId }: { contractId: string }) {
  const me = useMe();
  const edit = !!me && canWrite(me.user, 'documents') && canWrite(me.user, 'contracts');
  return <DocumentLibrary key={contractId} owner={{ contractId }} canEdit={edit} />;
}

function trail(id: string | null, folders: DocumentFolder[]) {
  const result: DocumentFolder[] = [];
  while (id) {
    const current = folders.find((f) => f.id === id);
    if (!current || result.includes(current)) break;
    result.unshift(current);
    id = current.parentId;
  }
  return result;
}

export function DocumentLibrary({ owner, canEdit, onChange }: { owner: Owner; canEdit: boolean; onChange?(): void }) {
  const t = useTranslations('documents');
  const tc = useTranslations('common');
  const tk = useTranslations('enums.documentKind');
  const fmt = useFmt();
  const { data, error, mutate } = useSWR<Library>('/documents' + qs(owner), { keepPreviousData: false });
  const [current, setCurrent] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [action, setAction] = useState<Operation | null>(null);
  const [preview, setPreview] = useState<DocVersion | null>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3000);
    return () => clearTimeout(timer);
  }, [notice]);
  const editor = useRef<HTMLDivElement>(null);
  if (!data && error) return <ErrorState onRetry={() => mutate()} />;
  if (!data) return <LoadingCards n={1} />;
  const path = trail(current, data.folders);
  const here = path.at(-1)?.id ?? null;
  const children = data.folders.filter((f) => f.parentId === here);
  const files = data.documents.filter((d) => d.folderId === here);
  const go = (id: string | null) => { setCurrent(id); setExpanded(null); setNotice(''); };
  const viewPdf = (version: DocVersion) => version.mime === 'application/pdf' && (
    <button type="button" className="btn btn-accent btn-sm" aria-haspopup="dialog" onClick={() => setPreview(version)}>
      <Eye size={15} />{t('viewPdf')}
    </button>
  );
  const start = (op: Operation) => {
    setNotice('');
    setAction(op);
    requestAnimationFrame(() => editor.current?.scrollIntoView({ block: 'nearest' }));
  };
  const done = (dest: string | null) => {
    if (action?.kind === 'delete') setNotice(action.doc.currentVersion ? t('documentDeleted') : t('pendingDeleted'));
    else setNotice(action?.kind === 'upload' || action?.kind === 'version' ? t('uploaded') : tc('saved'));
    setAction(null);
    setCurrent(dest);
    void mutate();
    onChange?.();
  };
  return (
    <section className={s.library} aria-label={t('title')}>
      <div className={s.toolbar}>
        <nav aria-label={t('location')} className={s.trail}>
          <button type="button" disabled={!!action || !here} onClick={() => go(null)}><FolderOpen size={17} />{t('title')}</button>
          {path.map((f) => <span key={f.id}><ChevronRight size={14} />
            <button type="button" disabled={!!action || f.id === here} onClick={() => go(f.id)}>{f.name}</button>
          </span>)}
        </nav>
        {notice && <span className={s.notice} role="status">✓ {notice}</span>}
        {canEdit && !action && <div className={s.actions}>
          <button className="btn btn-ghost btn-sm" onClick={() => start({ kind: 'folder' })}><FolderPlus size={16} />{t('newFolder')}</button>
          <button className="btn btn-primary btn-sm" onClick={() => start({ kind: 'upload' })}><UploadCloud size={16} />{t('upload')}</button>
        </div>}
      </div>
      {action && canEdit && <div ref={editor}><Editor owner={owner} folders={data.folders} action={action} current={here}
        cancel={() => setAction(null)} done={done} /></div>}
      {children.length > 0 && <div className={s.folders}>
        {children.map((f) => (
          <div key={f.id} className={s.folder}>
            <button type="button" className={s.openFolder} disabled={!!action} onClick={() => go(f.id)}>
              <Folder size={20} strokeWidth={1.75} fill="var(--teal-soft)" />
              <span>{f.name}</span>
              <ChevronRight size={15} />
            </button>
            {canEdit && <button type="button" className={s.rename} disabled={!!action}
              title={t('renameFolder')} aria-label={t('renameFolder') + ' · ' + f.name}
              onClick={() => start({ kind: 'rename', folder: f })}>
              <Pencil size={15} />
            </button>}
          </div>
        ))}
      </div>}
      {!children.length && !files.length && !action && <div className={s.empty}>
        <FolderOpen size={30} strokeWidth={1.5} />
        <strong>{t('emptyFolder')}</strong>
        {canEdit && <span>{t('emptyHelp')}</span>}
      </div>}
      {files.map((d) => {
        const latest = d.versions.find((v) => v.version === d.currentVersion);
        const open = expanded === d.id;
        const late = d.dueDate && d.dueDate < todayBogota();
        return (
          <div key={d.id} className={s.file}>
            <div className={s.row}>
              <FileText size={19} />
              <button type="button" className={s.label} aria-expanded={open} disabled={!latest} onClick={() => setExpanded(open ? null : d.id)}>
                <strong>{d.name} {latest && <ChevronDown size={13} style={{ transform: open ? 'rotate(180deg)' : undefined }} />}</strong>
                <span>{[tk(d.kind), latest && `v${latest.version}`, latest && latest.fileName !== d.name && latest.fileName,
                  latest && fmt.bytes(latest.size), d.dueDate && `${t('due')} ${fmt.date(d.dueDate)}`].filter(Boolean).join(' · ')}</span>
              </button>
              {d.required && <span className="badge plain">{t('requiredDoc')}</span>}
              {!latest && <Badge value={late || d.required ? 'berry' : 'amber'} label={t('missing')} />}
              <div className={s.actions}>
                {latest && viewPdf(latest)}
                {latest && <a className="btn btn-quiet btn-sm btn-icon" download={latest.fileName} href={versionUrl(d.id, latest.version)} title={tc('download')} aria-label={tc('download')}><Download size={15} /></a>}
                {canEdit && <>
                  <button type="button" disabled={!!action} className="btn btn-quiet btn-sm" onClick={() => start({ kind: 'move', doc: d })}><FolderInput size={15} />{t('move')}</button>
                  <button type="button" disabled={!!action} className="btn btn-ghost btn-sm" onClick={() => start({ kind: 'version', doc: d })}><UploadCloud size={15} />{latest ? t('uploadNew') : t('upload')}</button>
                  {d.currentVersion === d.versions.length && (latest || !d.currentVersion) && (
                    <button type="button" disabled={!!action} className="btn btn-danger btn-sm" aria-label={`${tc('delete')} · ${d.name}`}
                      onClick={() => start({ kind: 'delete', doc: d })}><Trash2 size={15} />{tc('delete')}</button>
                  )}
                </>}
              </div>
            </div>
            {open && <div className={s.versions}>
              <div className="label">{t('versions')}</div>
              {d.versions.map((v) => <div key={v.id} className={s.version}>
                <a className="plain ver-row" href={versionUrl(d.id, v.version)} download={v.fileName} title={tc('download')}>
                  <b>v{v.version}</b><span>{v.fileName}</span><small>{fmt.dateTime(v.uploadedAt)}</small><Download size={14} />
                </a>
                {viewPdf(v)}
              </div>)}
            </div>}
          </div>
        );
      })}
      {canEdit && !action && <div><button className="btn btn-quiet btn-sm" onClick={() => start({ kind: 'request' })}><FilePlus2 size={15} />{t('request')}</button></div>}
      {preview && <PdfViewer url={versionUrl(preview.documentId, preview.version)} fileName={preview.fileName}
        version={preview.version} onClose={() => setPreview(null)} />}
    </section>
  );
}

function Editor({ owner, folders, action, current, done, cancel }: {
  owner: Owner; folders: DocumentFolder[]; action: Operation; current: string | null;
  done(dest: string | null): void; cancel(): void;
}) {
  const t = useTranslations('documents');
  const tc = useTranslations('common');
  const tk = useTranslations('enums.documentKind');
  const errText = useErrorText();
  const fmt = useFmt();
  const [dest, setDest] = useState(current);
  const [name, setName] = useState(action.kind === 'rename' ? action.folder.name : '');
  const [kind, setKind] = useState<DocumentKind>(owner.contractId ? 'CONTRACT' : 'REPORT');
  const [required, setRequired] = useState(false);
  const [due, setDue] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const op = action.kind;
  const doc = 'doc' in action ? action.doc : null;
  const editingFolder = op === 'folder' || op === 'rename';
  const creating = op === 'upload' || op === 'request';
  const uploading = op === 'upload' || op === 'version';
  const support = (doc?.kind ?? kind) === 'BILL_SUPPORT';
  const deleting = op === 'delete';
  const latest = deleting ? action.doc.versions.find((v) => v.version === action.doc.currentVersion) : undefined;
  const title = deleting
    ? latest ? t('deleteDocument', { name: action.doc.name }) : t('deletePending', { name: action.doc.name })
    : op === 'rename' ? t('renameFolder') : op === 'folder' ? t('newFolder') : op === 'move' ? t('move') : op === 'request' ? t('request') : doc?.currentVersion ? t('uploadNew') : t('upload');
  const locations = folders.map((f) => ({ id: f.id, label: trail(f.id, folders).map((n) => n.name).join(' / ') })).sort((a, b) => a.label.localeCompare(b.label));
  const choose = (picked?: File) => {
    if (busy || !picked) return;
    setFile(picked);
    setError('');
    if (!name || name === file?.name.slice(0, 200)) setName(picked.name.slice(0, 200));
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (editingFolder && (!name.trim() || /[\\/]/.test(name) || ['.', '..'].includes(name.trim()))) return setError(t('invalidFolder'));
    if (creating && name.trim().length < 2) return setError(t('invalidName'));
    if (uploading && !file) return setError(t('chooseFile'));
    if (file && (file.size === 0 || file.size > (support ? 15 : 25) * 1024 * 1024 || (support && file.type !== 'application/pdf'))) return setError(support ? t('pdfLimit') : t('invalidSize'));
    setBusy(true);
    setError('');
    let createdId: string | undefined;
    try {
      if (deleting) {
        await api('/documents/' + action.doc.id + qs({ versionId: latest?.id }), { method: 'DELETE' });
      } else if (op === 'folder') {
        await api('/documents/folders', { body: { ...owner, name: name.trim(), parentId: current } });
      } else if (op === 'rename') {
        await api('/documents/folders/' + action.folder.id, { method: 'PATCH', body: { name: name.trim() } });
      } else if (op === 'move' && doc) {
        await api('/documents/' + doc.id, { method: 'PATCH', body: { folderId: dest } });
      } else {
        if (creating) {
          const row = await api<{ id: string }>('/documents', { body: { ...owner, name: name.trim(), kind, required, dueDate: due || null, folderId: dest } });
          createdId = row.id;
        }
        if (uploading && file) {
          const body = new FormData();
          body.append('file', file);
          await api('/documents/' + (doc?.id ?? createdId) + '/versions', { body });
        }
      }
      done(dest);
    } catch (err) {
      // Without a version ID the server can only remove an empty slot.
      if (createdId) await api('/documents/' + createdId, { method: 'DELETE' }).catch(() => undefined);
      setError(errText(err));
    } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className={s.editor} aria-label={title}>
      <div className={s.toolbar}>
        <strong>{title}{doc && !deleting ? ' · ' + doc.name : ''}</strong>
        <button type="button" className="btn btn-quiet btn-icon btn-sm" aria-label={tc('close')} disabled={busy} onClick={cancel}><X size={16} /></button>
      </div>
      <fieldset disabled={busy}>
        {deleting && <>
          {latest && latest.fileName !== action.doc.name && <p className={s.fileName}>{t('latestFile', { file: latest.fileName })}</p>}
          <p className="sub">{latest ? t('deleteDocumentHint', { n: action.doc.versions.length }) : t('deletePendingHint')}</p>
        </>}
        {uploading && <>
          <button type="button" className={s.drop} onClick={() => input.current?.click()} onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files[0]); }}>
            <UploadCloud size={23} /><strong>{file?.name ?? t('drop')}</strong>
            <span>{file ? fmt.bytes(file.size) : support ? t('pdfLimit') : t('maxSize')}</span>
          </button>
          <input type="file" hidden ref={input} accept={support ? '.pdf' : '.pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.csv,.zip'} onChange={(e) => choose(e.target.files?.[0])} />
        </>}
        {(creating || editingFolder) && <Field label={editingFolder ? t('folderName') : tc('name')}>
          <input className="input" value={name} autoFocus={editingFolder} maxLength={editingFolder ? 120 : 200} required
            onFocus={op === 'rename' ? (e) => e.currentTarget.select() : undefined}
            onChange={(e) => { setName(e.target.value); if (editingFolder) setError(''); }} />
        </Field>}
        {(creating || op === 'move') && <Field label={t('destination')}>
          <Select value={dest ?? ''} onChange={(e) => setDest(e.target.value || null)}>
            <option value="">{t('root')}</option>
            {locations.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </Select>
        </Field>}
        {creating && <>
          <Grid>
            <Field label={t('kind')}><Select value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
              {kinds.map((k) => <option key={k} value={k}>{tk(k)}</option>)}
            </Select></Field>
            <Field label={t('due')} optional><DateInput value={due} onChange={(e) => setDue(e.target.value)} /></Field>
          </Grid>
          <label className="switch-row"><input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} />{t('requiredDoc')}</label>
        </>}
        <FormError text={error} />
        <div className={s.actions}>
          <button type="button" autoFocus={deleting} className="btn btn-ghost btn-sm" onClick={cancel}>{tc('cancel')}</button>
          {deleting ? <button type="submit" className="btn btn-danger btn-sm" disabled={busy}>
            <Trash2 size={15} />{busy ? t('deleting') : t('confirmDelete')}
          </button> : <button type="submit" className="btn btn-primary btn-sm" disabled={busy || (uploading && !file) || (op === 'move' && dest === current) || (op === 'rename' && name.trim() === action.folder.name)}>
            {busy ? (uploading ? t('uploading') : tc('saving')) : uploading ? t('upload') : op === 'move' ? t('move') : op === 'rename' ? tc('save') : tc('create')}
          </button>}
        </div>
      </fieldset>
    </form>
  );
}
