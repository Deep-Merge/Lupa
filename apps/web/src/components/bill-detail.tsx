'use client';

import { useEffect, useRef, useState } from 'react';
import { ModuleLink } from '@/components/module-link';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { Banknote, CheckCircle2, Download, ExternalLink, Eye, FilePlus2, FileText, HandCoins, Lock, Pencil, Printer, RefreshCw, Trash2, Upload } from 'lucide-react';
import { canView, canWrite, checkBillDraft, checkCommitment, nextBillNumber, splitVat, type BillAction, type Currency } from '@lupa/core';
import { api, withCompany } from '@/lib/api';
import { cleanMoney, useForm } from '@/lib/form';
import { todayBogota, useErrorText, useFmt, usePrefs, useToast } from '@/lib/providers';
import type { BillDetail, BillDocType, BillRow, BillStatus, CommitmentRow, CommitmentStatus } from '@/lib/types';
import { MoneyInput, PaymentDrawer } from './forms';
import { OrderBadge } from './orders';
import { PaymentActions } from './payment-actions';
import { Badge, BillBadge, Dialog, Drawer, Field, FormError, Grid, PaymentBadge, Segmented, Skeleton } from './ui';
import { DateInput } from './date-input';
import { useModuleVisibility } from '@/lib/modules';
import { useMe } from './shell';
import { useCompanies } from './company';
import finance from './finance.module.css';

const STEPS = ['PLANNED', 'DRAFT', 'ISSUED', 'FILED', 'ACCEPTED'] as const;
export const COLLECTION_TONE = { PAID: 'teal', OVERDUE: 'berry', CURRENT: 'blue' } as const;
const COMMIT_TONE: Record<CommitmentStatus, string> = { PENDING: 'amber', KEPT: 'teal', BROKEN: 'berry', CANCELLED: 'plain' };

/** Planificada → Borrador → Emitida → Radicada → Aceptada; an observation shows amber on the filing step. */
export function BillFlow({ status }: { status: BillStatus | 'PLANNED' }) {
  const ts = useTranslations('enums.billStatus');
  const tb = useTranslations('billing');
  const at = status === 'OBSERVED' ? 3 : status === 'CANCELLED' ? -1 : STEPS.indexOf(status as (typeof STEPS)[number]);
  return (
    <div className={`bflow ${finance.progress}`} aria-label={tb('flowT')}>
      {STEPS.map((s, i) => {
        const cls = status === 'OBSERVED' && i === 3 ? 'warn now' : i < at ? 'done' : i === at ? 'now' : '';
        return (
          <div key={s} className={`bflow-step ${cls}`}>
            <div className="bflow-bar"><i style={{ transitionDelay: `${i * 70}ms` }} /></div>
            <span>{status === 'OBSERVED' && i === 3 ? ts('OBSERVED') : s === 'PLANNED' ? tb('planned') : ts(s)}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Built-in PDF viewer: view, download or open in a new tab. */
export function PdfViewer({ src, title, onClose }: { src: string | null; title: string; onClose(): void }) {
  const tc = useTranslations('common');
  return (
    <Drawer open={!!src} onClose={onClose} title={title} width={980}
      footer={src ? <>
        <a className="btn btn-ghost" href={src} download><Download size={15} />{tc('download')}</a>
        <a className="btn btn-ghost" href={src} target="_blank" rel="noreferrer"><ExternalLink size={15} />{tc('openNewTab')}</a>
        <button className="btn btn-primary" onClick={onClose}>{tc('close')}</button>
      </> : undefined}>
      {src && <iframe className="pdfv" src={src} title={title} />}
    </Drawer>
  );
}

/* ───────── Bill detail ───────── */

export function BillDialog({ id, onClose, onChanged, canBill, canPay, canCollect }: { id: string | null; onClose(): void; onChanged(): void; canBill: boolean; canPay: boolean; canCollect: boolean }) {
  const t = useTranslations('billing');
  const tc = useTranslations('common');
  const tt = useTranslations('enums.billDocType');
  const tcol = useTranslations('enums.billCollection');
  const tsp = useTranslations('enums.support');
  const tds = useTranslations('enums.deliverableStatus');
  const tcs = useTranslations('enums.commitmentStatus');
  const tp = useTranslations('payments');
  const tr = useTranslations('receivables');
  const fmt = useFmt();
  const toast = useToast();
  const errText = useErrorText();
  const { cutoff } = usePrefs();
  const { data: companies } = useCompanies();
  const { data: b, mutate } = useSWR<BillDetail>(id ? `/bills/${id}?cutoff=${cutoff}` : null);
  const [ask, setAsk] = useState<BillAction | null>(null);
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [commit, setCommit] = useState<CommitmentRow | 'new' | null>(null);
  const [view, setView] = useState<{ src: string; title: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<string | null>(null);
  const refresh = () => { mutate(); onChanged(); };
  const c: Currency = b?.project.currency ?? 'COP';
  const term = companies?.find((x) => x.id === b?.project.companyId)?.paymentTermDays ?? 30;
  const live = !!b && b.status !== 'DRAFT' && b.status !== 'CANCELLED';
  const pdf = (lang: 'es' | 'en') => withCompany(`/api/bills/${b!.id}/pdf?lang=${lang}`);
  const me = useMe();
  const { isVisible } = useModuleVisibility();
  const viewDocs = !!me && canView(me.user, 'documents') && canView(me.user, 'projects');
  const editDocs = viewDocs && canBill && canWrite(me.user, 'documents');
  const docUrl = (docId: string, v: number) => withCompany(`/api/documents/${docId}/versions/${v}`);

  const upload = async (file: File) => {
    if (!target || !b) return;
    setBusy(target);
    try {
      const fd = new FormData();
      fd.append('file', file);
      await api(`/bills/${b.id}/supports/${target}/file`, { body: fd });
      toast(tc('saved'));
      refresh();
    } catch (e) { toast(errText(e), 'error'); } finally { setBusy(null); setTarget(null); }
  };
  const detach = async (sid: string) => {
    setBusy(sid);
    try { await api(`/bills/${b!.id}/supports/${sid}/file`, { method: 'DELETE' }); toast(tc('saved')); refresh(); } catch (e) { toast(errText(e), 'error'); } finally { setBusy(null); }
  };
  const toggle = async (sid: string, done: boolean) => {
    try { await api(`/bills/${b!.id}/supports/${sid}`, { method: 'PATCH', body: { done } }); refresh(); } catch (e) { toast(errText(e), 'error'); }
  };
  const btn = (a: BillAction) => a === 'cancel' ? 'btn-quiet' : a === 'observe' ? 'btn-ghost' : 'btn-primary';

  return (
    <>
      <Drawer open={!!id} onClose={onClose} width={860}
        title={b ? <span className="num">{b.number}</span> : ''} sub={b ? `${b.project.name} · ${b.client.name}` : undefined}
        footer={b ? <>
          <a className="btn btn-ghost btn-sm" href={pdf('es')} target="_blank" rel="noreferrer" style={{ marginRight: 'auto' }} title={t('draftNote')}><Printer size={14} />{t('print')} ES</a>
          <a className="btn btn-ghost btn-sm" href={pdf('en')} target="_blank" rel="noreferrer" title={t('draftNote')}>EN</a>
          {canBill && b.status === 'DRAFT' && <button className="btn btn-ghost" onClick={() => setEditing(true)}><Pencil size={15} />{t('edit')}</button>}
          {canCollect && live && Number(b.balance) > 0 && <button className="btn btn-ghost" onClick={() => setCommit('new')}><HandCoins size={15} />{t('newCommitment')}</button>}
          {canPay && live && Number(b.balance) > 0 && <button className="btn btn-ghost" onClick={() => setPaying(true)}><Banknote size={15} />{t('registerPayment')}</button>}
          {canBill && b.actions.map((a) => <button key={a} className={`btn ${btn(a)}`} disabled={!!busy} onClick={() => setAsk(a)}>{t(`act.${a}`)}</button>)}
        </> : undefined}>
        {!b ? <div style={{ display: 'grid', gap: 14 }}><Skeleton h={28} w="50%" /><Skeleton h={64} /><Skeleton h={10} /><Skeleton h={160} /></div> : (
          <div style={{ display: 'grid', gap: 20 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <BillBadge status={b.status} />
              {b.collection && <Badge value={COLLECTION_TONE[b.collection]} label={tcol(b.collection)} />}
              <span className="badge plain">{tt((b.docType ?? 'BILL') as BillDocType)}</span>
              <span className="sub" style={{ fontSize: 13 }}>{b.instalment.name}</span>
              {live && b.issuedAt && <span className="sub" style={{ marginLeft: 'auto', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}><Lock size={12} />{t('locked', { date: fmt.date(b.issueDate) })}</span>}
            </div>

            <div className="bstrip">
              <div><small>{t('value')}</small><b className="num">{fmt.money(b.amount, c)}</b>{Number(b.vat) > 0 && <small className="num">{t('taxBase')} {fmt.compact(b.taxBase ?? b.amount, c)} · {t('vat')} {fmt.compact(b.vat ?? 0, c)}</small>}</div>
              <div><small>{t('paid')}</small><b className="num" style={{ color: Number(b.paid) > 0 ? 'var(--teal)' : undefined }}>{fmt.money(b.paid, c)}</b></div>
              <div><small>{t('balance')}</small><b className="num" style={{ color: b.collection === 'OVERDUE' ? 'var(--berry)' : undefined }}>{fmt.money(b.balance, c)}</b></div>
              <div><small>{t('due')}</small><b className="num">{fmt.date(b.dueDate)}</b><small>{t('issue')} {fmt.date(b.issueDate)}</small></div>
            </div>

            {b.status !== 'CANCELLED' ? <BillFlow status={b.status} /> : b.cancelReason && <div className="note-box" style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--bg-2)', fontSize: 13.5 }}><b>{t('cancelReason')}:</b> {b.cancelReason}</div>}

            {(b.filingNumber || b.observation) && (
              <div style={{ display: 'grid', gap: 6, fontSize: 13.5 }}>
                {b.filingNumber && <div><span style={{ color: 'var(--muted)' }}>{t('filingNumber')}: </span><b className="num">{b.filingNumber}</b>{b.filedAt && <span style={{ color: 'var(--muted)' }}> · {fmt.date(b.filedAt)}</span>}</div>}
                {b.observation && <div style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--amber-soft)', color: 'var(--amber)' }}>{b.observation}</div>}
              </div>
            )}

            {(b.status === 'DRAFT' || b.deliverables.length > 0) && (
              <section>
                <div className="card-t" style={{ marginBottom: 8 }}>{t('deliverables')}</div>
                {b.deliverables.length === 0 ? <p className="hint" style={{ margin: 0 }}>{t('noDeliverables')}</p> : (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {b.deliverables.map((d) => (
                      <span key={d.id} className={`badge plain ${finance.deliverable}`} style={{ gap: 6 }}>
                        {d.status === 'ACCEPTED' ? <CheckCircle2 size={13} color="var(--green)" /> : null}{d.name} · {tds(d.status)}
                      </span>
                    ))}
                  </div>
                )}
                {b.status === 'DRAFT' && b.deliverables.some((d) => d.status !== 'ACCEPTED') && <p className="hint" style={{ margin: '8px 0 0', color: 'var(--amber)' }}>{t('issueBlocked')}</p>}
              </section>
            )}

            <section>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
                <span className="card-t">{t('supports')}</span>
                <span className="sub num" style={{ fontSize: 12.5 }}>{t('supportsDone', { done: b.supports.filter((s) => s.done).length, total: b.supports.length })}</span>
              </div>
              <input ref={fileRef} type="file" accept="application/pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} />
              {b.supports.map((s) => {
                const has = !!s.documentId && s.version > 0;
                return (
                  <div key={s.id} className={`sup-row ${finance.entry} ${s.done ? 'on' : ''}`}>
                    <button type="button" className="sup-ico plain-btn" disabled={!canBill || has || b.status === 'CANCELLED'} aria-pressed={s.done} title={tsp(s.kind)} onClick={() => toggle(s.id, !s.done)}>
                      {s.done ? <CheckCircle2 size={16} /> : <FileText size={16} />}
                    </button>
                    <span className={finance.copy}>
                      <span style={{ display: 'block', fontWeight: 600, fontSize: 13.5 }}>{tsp(s.kind)}</span>
                      <span className={`sub ${finance.fileName}`}>
                        {has ? `${s.fileName ?? ''} · v${s.version}${s.size ? ` · ${(s.size / 1024 / 1024).toFixed(1)} MB` : ''}` : t('pdfHint')}
                      </span>
                    </span>
                    {has && viewDocs && <button className="btn btn-quiet btn-icon btn-sm" title={t('view')} aria-label={t('view')} onClick={() => setView({ src: docUrl(s.documentId!, s.version), title: `${b.number} · ${tsp(s.kind)}` })}><Eye size={14} /></button>}
                    {has && viewDocs && <a className="btn btn-quiet btn-icon btn-sm" title={tc('download')} aria-label={tc('download')} href={docUrl(s.documentId!, s.version)} download><Download size={14} /></a>}
                    {editDocs && b.status !== 'CANCELLED' && (
                      <button className="btn btn-ghost btn-sm" disabled={busy === s.id} onClick={() => { setTarget(s.id); fileRef.current?.click(); }}>
                        {has ? <><RefreshCw size={13} />{t('replace')}</> : <><Upload size={13} />{t('upload')}</>}
                      </button>
                    )}
                    {editDocs && has && b.status !== 'CANCELLED' && <button className="btn btn-quiet btn-icon btn-sm" title={t('remove')} aria-label={t('remove')} disabled={busy === s.id} onClick={() => detach(s.id)}><Trash2 size={14} /></button>}
                  </div>
                );
              })}
            </section>

            {isVisible('payments') && <section>
              <div className="card-t" style={{ marginBottom: 8 }}>{t('paymentsT')}</div>
              {b.payments.length === 0 ? <p className="hint" style={{ margin: 0 }}>{t('noPayments')}</p> : (
                <div className="tbl-wrap thin">
                  <table className="tbl stack">
                    <thead><tr><th>{tc('date')}</th><th>{tp('reference')}</th><th className="r">{tp('amountReceived')}</th><th className="r">{tp('kpiWithholdings')}</th><th className="r">{tp('gross')}</th><th>{tc('status')}</th>{canPay && <th />}</tr></thead>
                    <tbody>
                      {b.payments.map((p) => (
                        <tr key={p.id} style={{ opacity: p.status === 'REVERSED' ? 0.6 : 1 }}>
                          <td data-l={tc('date')} className="num">{fmt.date(p.date)}</td>
                          <td data-l={tp('reference')}><span className="num">{p.reference}</span></td>
                          <td data-l={tp('amountReceived')} className="r num">{fmt.money(p.amount, c)}</td>
                          <td data-l={tp('kpiWithholdings')} className="r num" style={{ color: 'var(--muted)' }}>{Number(p.withholding) > 0 ? fmt.money(p.withholding, c) : '—'}</td>
                          <td data-l={tp('gross')} className="r num" style={{ fontWeight: 600 }}>{fmt.money(Number(p.amount) + Number(p.withholding), c)}</td>
                          <td data-l={tc('status')}><PaymentBadge status={p.status} /></td>
                          {canPay && <td data-l="" className="r"><PaymentActions p={p} onDone={refresh} /></td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>}

            {isVisible('orders') && !!b.orders?.length && (
              <section>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
                  <span className="card-t">{t('ordersT')}</span>
                  {Number(b.reserved ?? 0) > 0 && <span className="sub num" style={{ fontSize: 12.5 }}>{t('reserved', { amount: fmt.money(b.reserved!, c) })}</span>}
                </div>
                {b.orders.map((o) => (
                  <ModuleLink block staticClassName={`sup-row ${finance.entry}`} key={o.id} href={`/orders?type=INCOME&open=${o.id}`} className={`sup-row plain ${finance.entry}`} style={{ textDecoration: 'none', color: 'inherit' }}>
                    <span className={finance.copy}>
                      <span style={{ display: 'block', fontWeight: 600, fontSize: 13.5 }}><span className="num">{o.number}</span> · {o.concept}</span>
                      <span className="sub num" style={{ fontSize: 12.5 }}>{fmt.money(o.amount, c)} · {t('balance')} {fmt.money(o.balance, c)}{o.scheduledDate ? ` · ${fmt.date(o.scheduledDate)}` : ''}</span>
                    </span>
                    <OrderBadge state={o.state} />
                  </ModuleLink>
                ))}
              </section>
            )}

            {(live || b.commitments.length > 0) && (
              <section>
                <div className="card-t" style={{ marginBottom: 8 }}>{t('commitments')}</div>
                {b.commitments.length === 0 ? <p className="hint" style={{ margin: 0 }}>{tr('noCommitments')}</p> : b.commitments.map((x) => (
                  <button key={x.id} type="button" className={`sup-row plain-btn ${finance.entry}`} style={{ width: '100%', textAlign: 'left' }} disabled={!canCollect || x.status === 'KEPT' || x.status === 'CANCELLED'} onClick={() => setCommit(x)}>
                    <span className={finance.copy}>
                      <span style={{ display: 'block', fontWeight: 600, fontSize: 13.5 }} className="num">{fmt.money(x.amount, c)} · {fmt.date(x.promisedDate)}</span>
                      <span className="sub" style={{ fontSize: 12.5 }}>{tr('contactDate')} {fmt.date(x.contactDate)}{x.ownerName ? ` · ${x.ownerName}` : ''}{x.notes ? ` · ${x.notes}` : ''}</span>
                    </span>
                    <Badge value={COMMIT_TONE[x.state]} label={tcs(x.state)} />
                  </button>
                ))}
              </section>
            )}

            {b.notes && <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14, whiteSpace: 'pre-wrap' }}>{b.notes}</p>}
          </div>
        )}
      </Drawer>

      {b && <ActionAsk bill={b} action={ask} term={term} onClose={() => setAsk(null)} onDone={refresh} />}
      {b && <BillForm value={editing ? { mode: 'edit', bill: b } : null} onClose={() => setEditing(false)} onDone={refresh} />}
      {b && <PaymentDrawer open={paying} onClose={() => setPaying(false)} projectId={b.project.id} billId={b.id} onDone={refresh} />}
      {b && <CommitmentForm bill={commit ? { id: b.id, balance: b.balance, currency: c, number: b.number } : null} value={commit && commit !== 'new' ? commit : null} onClose={() => setCommit(null)} onDone={refresh} />}
      <PdfViewer src={view?.src ?? null} title={view?.title ?? ''} onClose={() => setView(null)} />
    </>
  );
}

/** Confirmation for each step; filing asks for the filing number, observing and cancelling for a reason. */
function ActionAsk({ bill, action, term, onClose, onDone }: { bill: BillDetail; action: BillAction | null; term: number; onClose(): void; onDone(): void }) {
  const t = useTranslations('billing');
  const tc = useTranslations('common');
  const f = useForm({ filingNumber: '', filedAt: todayBogota(), reason: '' });
  useEffect(() => { if (action) f.setValues({ filingNumber: action === 'correct' ? '' : bill.filingNumber ?? '', filedAt: todayBogota(), reason: '' }); }, [action]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  const filing = action === 'file' || action === 'correct';
  const reason = action === 'observe' || action === 'cancel';
  const ready = filing ? v.filingNumber.trim().length >= 2 : reason ? v.reason.trim().length >= 5 : true;
  return (
    <Dialog open={!!action} onClose={onClose} title={action ? t(`act.${action}`) : ''}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button>
        <button className={`btn ${action === 'cancel' ? 'btn-danger' : 'btn-primary'}`} disabled={f.busy || !ready} onClick={async () => {
          const body = filing ? { filingNumber: v.filingNumber, filedAt: v.filedAt } : reason ? { reason: v.reason.trim() } : {};
          const ok = await f.submit(() => api(`/bills/${bill.id}/actions/${action}`, { body }), tc('saved'));
          if (ok) { onDone(); onClose(); }
        }}>{action ? t(`act.${action}`) : ''}</button></>}>
      <div style={{ display: 'grid', gap: 14 }}>
        {action === 'issue' && <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14 }}>{t('issueText', { days: term })}</p>}
        {action === 'observe' && <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14 }}>{t('observeText')}</p>}
        {action === 'cancel' && <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14 }}>{t('cancelText', { n: bill.number })}</p>}
        {filing && (
          <Grid>
            <Field label={t('filingNumber')} error={f.errors.filingNumber}><input className="input" autoFocus required value={v.filingNumber} onChange={(e) => f.set('filingNumber', e.target.value)} /></Field>
            <Field label={t('filedAt')}><DateInput max={todayBogota()} value={v.filedAt} onChange={(e) => f.set('filedAt', e.target.value)} /></Field>
          </Grid>
        )}
        {reason && <Field label={action === 'cancel' ? t('cancelReason') : t('observation')}><textarea className="textarea" rows={3} autoFocus value={v.reason} onChange={(e) => f.set('reason', e.target.value)} /></Field>}
        <FormError text={f.formError} />
      </div>
    </Dialog>
  );
}

/* ───────── New bill / edit draft ───────── */

export type BillFormValue =
  | { mode: 'new'; instalment: { id: string; name: string; amount: string; issueDate: string | null; dueDate: string | null }; project: { code: string; companyId: string | null | undefined }; currency: Currency }
  | { mode: 'edit'; bill: BillDetail };

export function BillForm({ value, onClose, onDone }: { value: BillFormValue | null; onClose(): void; onDone(b: BillRow): void }) {
  const t = useTranslations('billing');
  const tc = useTranslations('common');
  const tt = useTranslations('enums.billDocType');
  const te = useTranslations('errors');
  const fmt = useFmt();
  const { data: companies } = useCompanies();
  const edit = value?.mode === 'edit' ? value.bill : null;
  const inst = value?.mode === 'new' ? value.instalment : edit?.instalment;
  const currency: Currency = value?.mode === 'new' ? value.currency : edit?.project.currency ?? 'COP';
  const companyId = value?.mode === 'new' ? value.project.companyId : edit?.project.companyId;
  const prefix = companies?.find((x) => x.id === companyId)?.billPrefix ?? 'CC';
  const blank = () => ({
    docType: (edit?.docType ?? 'BILL') as BillDocType, number: edit?.number ?? '',
    issueDate: edit?.issueDate ?? (inst?.issueDate ? todayBogota() : ''), dueDate: edit?.dueDate ?? inst?.dueDate ?? '',
    taxBase: (edit?.taxBase ?? inst?.amount ?? '').replace(/\.00$/, ''), vat: (edit?.vat ?? '0').replace(/\.00$/, ''),
    concept: edit?.concept ?? inst?.name ?? '', notes: edit?.notes ?? '',
  });
  const f = useForm(blank());
  useEffect(() => { if (value) f.setValues(blank()); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  const base = v.taxBase ? cleanMoney(v.taxBase, currency) : '0';
  const vat = v.vat ? cleanMoney(v.vat, currency) : '0';
  const amount = (Number(base) + Number(vat)).toFixed(2);
  const rule = !v.issueDate || !v.dueDate ? 'instalmentDatesRequired' : checkBillDraft({ taxBase: base, vat, amount, issueDate: v.issueDate, dueDate: v.dueDate }) ?? (inst && Number(amount) > Number(inst.amount) ? 'billExceedsInstalment' : null);
  const example = value?.mode === 'new' ? nextBillNumber(prefix, value.project.code, []) : '';
  return (
    <Drawer open={!!value} onClose={onClose} title={edit ? t('edit') : t('create')} sub={inst ? `${inst.name} · ${fmt.money(inst.amount, currency)}` : undefined} width={620}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="billf" className="btn btn-primary" disabled={f.busy || !v.issueDate || !v.dueDate}>{f.busy ? tc('saving') : tc('save')}</button></>}>
      <form id="billf" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const body = { docType: v.docType, issueDate: v.issueDate, dueDate: v.dueDate, taxBase: base, vat, concept: v.concept || null, notes: v.notes || null, ...(v.number.trim() ? { number: v.number.trim() } : {}) };
        const r = await f.submit(() => api<BillRow>(edit ? `/bills/${edit.id}` : '/bills', { method: edit ? 'PATCH' : 'POST', body: edit ? body : { ...body, instalmentId: inst!.id } }), edit ? tc('saved') : tc('created'));
        if (r) { onDone(r as BillRow); onClose(); }
      }}>
        <Field label={t('docType')}>
          <Segmented<BillDocType> size="sm" slide={false} value={v.docType} onChange={(x) => f.set('docType', x)} options={(['BILL', 'EINVOICE'] as const).map((x) => ({ value: x, label: tt(x) }))} />
        </Field>
        <Grid>
          <Field label={t('number')} hint={!edit ? t('numberAuto', { example }) : undefined} optional={!edit} error={f.errors.number}>
            <input className="input num" required={!!edit || v.docType === 'EINVOICE'} value={v.number} onChange={(e) => f.set('number', e.target.value.toUpperCase())} placeholder={example} />
          </Field>
          <Field label={t('concept')} optional><input className="input" value={v.concept} onChange={(e) => f.set('concept', e.target.value)} /></Field>
        </Grid>
        <Grid>
          <Field label={t('issue')} error={f.errors.issueDate}><DateInput required aria-label={t('issue')} value={v.issueDate} onChange={(e) => f.set('issueDate', e.target.value)} /></Field>
          <Field label={t('due')} error={f.errors.dueDate}><DateInput required aria-label={t('due')} min={v.issueDate || undefined} value={v.dueDate} onChange={(e) => f.set('dueDate', e.target.value)} /></Field>
        </Grid>
        <Grid>
          <Field label={t('taxBase')} error={f.errors.taxBase}><MoneyInput currency={currency} value={v.taxBase} onChange={(x) => f.set('taxBase', x)} /></Field>
          <Field label={t('vat')} error={f.errors.vat}><MoneyInput currency={currency} value={v.vat} onChange={(x) => f.set('vat', x)} /></Field>
        </Grid>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          {inst && <button type="button" className="btn btn-quiet btn-sm" onClick={() => { const s = splitVat(inst.amount, '19'); f.set('taxBase', s.taxBase.replace(/\.00$/, '')); f.set('vat', s.vat.replace(/\.00$/, '')); }}><FilePlus2 size={13} />{t('vatRate')}</button>}
          <span style={{ marginLeft: 'auto', fontSize: 14 }}>{t('value')}: <b className="num">{fmt.money(amount, currency)}</b></span>
        </div>
        {rule ? <p className="hint" style={{ margin: 0, color: 'var(--berry)' }}>{te(rule as never)}</p> : <p className="hint" style={{ margin: 0 }}>{t('valueHint')}</p>}
        <Field label={t('notes')} optional><textarea className="textarea" rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}

/* ───────── Collection follow-up (payment commitment) ───────── */

export function CommitmentForm({ bill, value, onClose, onDone }: { bill: { id: string; balance: string; currency: Currency; number: string } | null; value: CommitmentRow | null; onClose(): void; onDone(): void }) {
  const t = useTranslations('receivables');
  const tc = useTranslations('common');
  const tcs = useTranslations('enums.commitmentStatus');
  const te = useTranslations('errors');
  const fmt = useFmt();
  const c = bill?.currency ?? 'COP';
  const blank = () => ({ contactDate: value?.contactDate ?? todayBogota(), promisedDate: value?.promisedDate ?? todayBogota(), amount: value?.amount.replace(/\.00$/, '') ?? '', notes: value?.notes ?? '', status: (value?.status ?? 'PENDING') as CommitmentStatus });
  const f = useForm(blank());
  useEffect(() => { if (bill) f.setValues(blank()); }, [bill?.id, value]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  const amount = v.amount ? cleanMoney(v.amount, c) : '0';
  const rule = bill && v.amount ? checkCommitment({ amount, contactDate: v.contactDate, promisedDate: v.promisedDate }, bill.balance) : null;
  return (
    <Dialog open={!!bill} onClose={onClose} title={value ? `${tc('edit')} · ${bill?.number ?? ''}` : `${t('newCommitment')} · ${bill?.number ?? ''}`}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button>
        <button className="btn btn-primary" disabled={f.busy || !v.amount} onClick={async () => {
          const body = { contactDate: v.contactDate, promisedDate: v.promisedDate, amount, notes: v.notes || null, ...(value ? { status: v.status } : {}) };
          const ok = await f.submit(() => api(value ? `/commitments/${value.id}` : `/bills/${bill!.id}/commitments`, { method: value ? 'PATCH' : 'POST', body }), tc('saved'));
          if (ok) { onDone(); onClose(); }
        }}>{tc('save')}</button></>}>
      <div style={{ display: 'grid', gap: 14 }}>
        <Grid>
          <Field label={t('contactDate')}><DateInput max={todayBogota()} value={v.contactDate} onChange={(e) => f.set('contactDate', e.target.value)} /></Field>
          <Field label={t('promisedDate')}><DateInput min={v.contactDate} value={v.promisedDate} onChange={(e) => f.set('promisedDate', e.target.value)} /></Field>
        </Grid>
        <Field label={t('promisedAmount')} hint={bill ? t('amountHint', { amount: fmt.money(bill.balance, c) }) : undefined} error={f.errors.amount}><MoneyInput currency={c} autoFocus value={v.amount} onChange={(x) => f.set('amount', x)} /></Field>
        {rule && <p className="hint" style={{ margin: 0, color: 'var(--berry)' }}>{te(rule as never)}</p>}
        {value && (
          <Field label={tc('status')}>
            <Segmented<CommitmentStatus> size="sm" slide={false} value={v.status} onChange={(x) => f.set('status', x)} options={(['PENDING', 'KEPT', 'BROKEN', 'CANCELLED'] as const).map((x) => ({ value: x, label: tcs(x) }))} />
          </Field>
        )}
        <Field label={tc('notes')} optional><textarea className="textarea" rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
        <p className="hint" style={{ margin: 0 }}>{t('brokenNote')}</p>
        <FormError text={f.formError} />
      </div>
    </Dialog>
  );
}
