'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import useSWRInfinite from 'swr/infinite';
import { useTranslations } from 'next-intl';
import { Check, CheckCircle2, Clock, FileText, Hourglass, Pencil, Plus, RotateCcw, Trash2, UserMinus, X } from 'lucide-react';
import { DELIVERABLE_STATUSES, PROJECT_ROLES, type DeliverableStatus, type ProjectRole } from '@lupa/core';
import { api } from '@/lib/api';
import { cleanMoney, useForm } from '@/lib/form';
import { useModuleVisibility } from '@/lib/modules';
import { todayBogota, useErrorText, useFmt, useToast } from '@/lib/providers';
import type { ChangeBilling, ChangeRow, ChangeStatus, ChangeType, DeliverableRow, HistoryRow, HourRow, MemberRow, OrderRow, ProjectDetail, Risk, RiskRow, TaskRow, User } from '@/lib/types';
import { MoneyInput } from './forms';
import styles from './operations.module.css';
import { OrderDialog, OrderForm, OrdersTable, type OrderFormValue } from './orders';
import { Badge, DataTable, Dialog, Drawer, Empty, Field, FormError, Grid, Item, KpiCard, LoadingCards, Segmented, Stagger } from './ui';
import { Select } from './select';
import { DateInput } from './date-input';
import { TaskForm, TaskViews, ViewSwitch, taskKpis, type TaskView } from './tasks';

const DEL_TONE: Record<DeliverableStatus, string> = { PENDING: 'plain', IN_PROGRESS: 'blue', IN_REVIEW: 'amber', OBSERVED: 'berry', ACCEPTED: 'teal', REJECTED: 'berry' };
const CH_TONE: Record<ChangeStatus, string> = { ANALYSIS: 'plain', QUOTED: 'blue', APPROVED: 'teal', IN_DEVELOPMENT: 'amber', IMPLEMENTED: 'teal', REJECTED: 'berry' };
const RISK_TONE: Record<Risk, string> = { LOW: 'plain', MEDIUM: 'amber', HIGH: 'berry' };
const team = (p: ProjectDetail) => p.members.filter((m) => m.active);

function OwnerSelect({ p, value, onChange }: { p: ProjectDetail; value: string; onChange(v: string): void }) {
  return <Select value={value} onChange={(e) => onChange(e.target.value)}><option value="">—</option>{team(p).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>;
}

/* ───────── Activities ───────── */

export function ActivitiesTab({ p, canEdit }: { p: ProjectDetail; canEdit: boolean }) {
  const t = useTranslations('tasks');
  const { data, mutate } = useSWR<TaskRow[]>(`/tasks?projectId=${p.id}`);
  const [view, setView] = useState<TaskView>('list');
  const [form, setForm] = useState<TaskRow | 'new' | null>(null);
  const k = taskKpis(data ?? [], todayBogota());
  return (
    <Stagger style={{ display: 'grid', gap: 18 }}>
      <div className="grid-kpi">
        <Item><KpiCard label={t('kpiPending')} value={<span className="num">{k.pending}</span>} /></Item>
        <Item><KpiCard label={t('kpiInProgress')} value={<span className="num">{k.progress}</span>} /></Item>
        <Item><KpiCard label={t('kpiOverdue')} value={<span className="num" style={{ color: k.overdue ? 'var(--berry)' : undefined }}>{k.overdue}</span>} /></Item>
        <Item><KpiCard label={t('kpiDone')} value={<span className="num">{k.done}</span>} /></Item>
      </div>
      <Item>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
          <ViewSwitch value={view} onChange={setView} />
          {canEdit && <button className="btn btn-primary btn-sm" onClick={() => setForm('new')}><Plus size={14} />{t('new')}</button>}
        </div>
        {!data ? <LoadingCards n={2} h={80} /> : <TaskViews view={view} rows={data} canEdit={canEdit} onOpen={(x) => setForm(x)} onChanged={() => mutate()} />}
      </Item>
      <TaskForm value={form} canEdit={canEdit} projectId={p.id} onClose={() => setForm(null)} onDone={() => mutate()} />
    </Stagger>
  );
}

/* ───────── Deliverables ───────── */

export function DeliverablesTab({ p, canEdit, money, onChanged }: { p: ProjectDetail; canEdit: boolean; money: boolean; onChanged(): void }) {
  const t = useTranslations('deliverables');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.deliverableStatus');
  const fmt = useFmt();
  const { data, mutate } = useSWR<DeliverableRow[]>(`/projects/${p.id}/deliverables`);
  const [form, setForm] = useState<DeliverableRow | 'new' | null>(null);
  return (
    <Item>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
        <p className="hint" style={{ margin: 0 }}>{t('billNote')}</p>
        {canEdit && <button className="btn btn-primary btn-sm" onClick={() => setForm('new')}><Plus size={14} />{t('new')}</button>}
      </div>
      {!data ? <LoadingCards n={2} h={80} /> : (
        <DataTable rows={data} onRow={canEdit ? (d) => setForm(d) : undefined} initialSort={{ key: 'due', dir: 1 }}
          cols={[
            { key: 'name', label: tc('name'), sort: (d) => d.name, render: (d) => <div><div style={{ fontWeight: 600 }}>{d.name}</div>{d.instalmentName && <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{t('instalment')}: {d.instalmentName}</div>}</div> },
            { key: 'owner', label: t('owner'), hideSm: true, render: (d) => d.ownerName ?? '—' },
            { key: 'due', label: t('due'), sort: (d) => d.dueDate ?? '9999', render: (d) => <span className="num">{fmt.date(d.dueDate)}</span> },
            ...(money ? [{ key: 'ref', label: t('referenceValue'), align: 'r' as const, hideSm: true, render: (d: DeliverableRow) => <span className="num">{d.referenceValue ? fmt.compact(d.referenceValue, p.currency) : '—'}</span> }] : []),
            { key: 'acc', label: t('acceptedAt'), render: (d) => d.acceptedAt ? <span className="num">{fmt.date(d.acceptedAt)}</span> : '—' },
            { key: 'status', label: tc('status'), sort: (d) => DELIVERABLE_STATUSES.indexOf(d.status), render: (d) => (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Badge value={DEL_TONE[d.status]} label={ts(d.status)} />{d.counts && <CheckCircle2 size={14} color="var(--green)" aria-label={t('counts')} />}</span>
            ) },
          ]} />
      )}
      <DeliverableForm p={p} value={form} money={money} onClose={() => setForm(null)} onDone={() => { mutate(); onChanged(); }} />
    </Item>
  );
}

function DeliverableForm({ p, value, money, onClose, onDone }: { p: ProjectDetail; value: DeliverableRow | 'new' | null; money: boolean; onClose(): void; onDone(): void }) {
  const t = useTranslations('deliverables');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.deliverableStatus');
  const toast = useToast();
  const errText = useErrorText();
  const edit = value && value !== 'new' ? value : null;
  const blank = () => ({
    name: edit?.name ?? '', ownerId: edit?.ownerId ?? '', dueDate: edit?.dueDate ?? '', status: (edit?.status ?? 'PENDING') as DeliverableStatus, instalmentId: edit?.instalmentId ?? '',
    referenceValue: edit?.referenceValue ? edit.referenceValue.replace(/\.00$/, '') : '', criteria: edit?.criteria ?? '', evidence: edit?.evidence ?? '', acceptedAt: edit?.acceptedAt ?? '',
  });
  const f = useForm(blank());
  useEffect(() => { if (value) f.setValues(blank()); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  const accepting = v.status === 'ACCEPTED';
  return (
    <Drawer open={!!value} onClose={onClose} title={edit ? t('edit') : t('new')} width={600}
      footer={<>
        {edit && <button className="btn btn-quiet" style={{ marginRight: 'auto', color: 'var(--berry)' }} onClick={async () => {
          try { await api(`/projects/${p.id}/deliverables/${edit.id}`, { method: 'DELETE' }); toast(tc('saved')); onDone(); onClose(); } catch (e) { toast(errText(e), 'error'); }
        }}><Trash2 size={14} />{tc('delete')}</button>}
        <button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="del" className="btn btn-primary" disabled={f.busy}>{f.busy ? tc('saving') : tc('save')}</button></>}>
      <form id="del" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const body = {
          name: v.name, ownerId: v.ownerId || null, dueDate: v.dueDate || null, status: v.status, instalmentId: v.instalmentId || null, criteria: v.criteria || null,
          evidence: v.evidence || null, acceptedAt: v.acceptedAt || null, ...(money ? { referenceValue: v.referenceValue ? cleanMoney(v.referenceValue, p.currency) : null } : {}),
        };
        const r = await f.submit(() => api(edit ? `/projects/${p.id}/deliverables/${edit.id}` : `/projects/${p.id}/deliverables`, { method: edit ? 'PATCH' : 'POST', body }), edit ? tc('saved') : tc('created'));
        if (r) { onDone(); onClose(); }
      }}>
        <Field label={tc('name')} error={f.errors.name}><input className="input" required autoFocus value={v.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Grid>
          <Field label={t('owner')} optional error={f.errors.ownerId}><OwnerSelect p={p} value={v.ownerId} onChange={(x) => f.set('ownerId', x)} /></Field>
          <Field label={t('due')} optional><DateInput value={v.dueDate} onChange={(e) => f.set('dueDate', e.target.value)} /></Field>
        </Grid>
        <Grid>
          <Field label={tc('status')}><Select value={v.status} onChange={(e) => { const s = e.target.value as DeliverableStatus; f.set('status', s); if (s === 'ACCEPTED' && !v.acceptedAt) f.set('acceptedAt', todayBogota()); }}>{DELIVERABLE_STATUSES.map((x) => <option key={x} value={x}>{ts(x)}</option>)}</Select></Field>
          <Field label={t('instalment')} optional error={f.errors.instalmentId}>
            <Select value={v.instalmentId} onChange={(e) => f.set('instalmentId', e.target.value)}><option value="">—</option>{p.instalments?.filter((i) => i.status !== 'CANCELLED').map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select>
          </Field>
        </Grid>
        {money && <Field label={t('referenceValue')} optional><MoneyInput currency={p.currency} value={v.referenceValue} onChange={(x) => f.set('referenceValue', x)} /></Field>}
        <Field label={t('criteria')} optional><textarea className="textarea" rows={2} value={v.criteria} onChange={(e) => f.set('criteria', e.target.value)} /></Field>
        {(accepting || v.evidence || v.acceptedAt) && (
          <Grid>
            <Field label={t('evidence')} hint={t('evidenceHint')} optional={!accepting} error={f.errors.evidence}><input className="input" required={accepting} value={v.evidence} onChange={(e) => f.set('evidence', e.target.value)} /></Field>
            <Field label={t('acceptedAt')} optional={!accepting} error={f.errors.acceptedAt}><DateInput required={accepting} max={todayBogota()} value={v.acceptedAt} onChange={(e) => f.set('acceptedAt', e.target.value)} /></Field>
          </Grid>
        )}
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}

/* ───────── Changes ───────── */

const CH_TYPES: ChangeType[] = ['NEW_DEVELOPMENT', 'SUPPORT', 'WARRANTY', 'EVOLUTIVE', 'SCOPE'];
const CH_STATUSES: ChangeStatus[] = ['ANALYSIS', 'QUOTED', 'APPROVED', 'IN_DEVELOPMENT', 'IMPLEMENTED', 'REJECTED'];
const CH_BILLING: ChangeBilling[] = ['UNBILLED', 'BILLED', 'PAID', 'NO_COST'];

export function ChangesTab({ p, canEdit, canQuote, money, onChanged }: { p: ProjectDetail; canEdit: boolean; canQuote: boolean; money: boolean; onChanged(): void }) {
  const t = useTranslations('changes');
  const tc = useTranslations('common');
  const tt = useTranslations('enums.changeType');
  const ts = useTranslations('enums.changeStatus');
  const tb = useTranslations('enums.changeBilling');
  const tq = useTranslations('enums.quoteStatus');
  const fmt = useFmt();
  const toast = useToast();
  const errText = useErrorText();
  const router = useRouter();
  const { isVisible } = useModuleVisibility();
  const showQuotes = isVisible('quotes');
  const { data, mutate } = useSWR<ChangeRow[]>(`/projects/${p.id}/changes`);
  const [form, setForm] = useState<ChangeRow | 'new' | null>(null);
  const [amend, setAmend] = useState<ChangeRow | null>(null);
  const rows = data ?? [];
  const quoted = rows.reduce((a, c) => a + Number(c.quotedValue ?? 0), 0);
  const hrs = rows.reduce((a, c) => a + Number(c.hours ?? 0), 0);
  const quote = async (c: ChangeRow) => {
    try { const q = await api<{ id: string }>(`/quotes/from-change/${c.id}`, { method: 'POST' }); router.push(`/quotes?open=${q.id}`); } catch (e) { toast(errText(e), 'error'); }
  };
  return (
    <Stagger style={{ display: 'grid', gap: 18 }}>
      <div className="grid-kpi">
        <Item><KpiCard main label={t('kpiRequests')} value={<span className="num">{rows.length}</span>} /></Item>
        {money && <Item><KpiCard label={t('kpiQuoted')} value={<span className="num">{fmt.compact(quoted, p.currency)}</span>} note={t('kpiQuotedNote')} /></Item>}
        <Item><KpiCard label={t('kpiHours')} icon={Clock} value={<span className="num">{hrs.toLocaleString()}</span>} /></Item>
        <Item><KpiCard label={t('kpiPending')} icon={Hourglass} value={<span className="num">{rows.filter((c) => c.status === 'ANALYSIS' || c.status === 'QUOTED').length}</span>} /></Item>
      </div>
      <Item>
        {canEdit && <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 14 }}><button className="btn btn-primary btn-sm" onClick={() => setForm('new')}><Plus size={14} />{t('new')}</button></div>}
        {!data ? <LoadingCards n={2} h={80} /> : (
          <DataTable rows={rows} onRow={canEdit ? (c) => setForm(c) : undefined} initialSort={{ key: 'name', dir: 1 }}
            cols={[
              { key: 'name', label: tc('name'), sort: (c) => c.name, render: (c) => <div><div style={{ fontWeight: 600 }}>{c.name}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{tt(c.type)}{c.ownerName ? ` · ${c.ownerName}` : ''}</div></div> },
              { key: 'hours', label: t('hours'), align: 'r', hideSm: true, render: (c) => <span className="num">{c.hours ? Number(c.hours) : '—'}</span> },
              ...(money ? [{ key: 'val', label: t('quotedValue'), align: 'r' as const, sort: (c: ChangeRow) => Number(c.quotedValue), render: (c: ChangeRow) => <span className="num">{fmt.compact(c.quotedValue, p.currency)}</span> }] : []),
              { key: 'status', label: tc('status'), render: (c) => <Badge value={CH_TONE[c.status]} label={ts(c.status)} /> },
              { key: 'billing', label: t('billing'), hideSm: true, render: (c) => <span style={{ fontSize: 13 }}>{tb(c.billing)}{c.amendmentRef ? <span className="num" style={{ color: 'var(--muted)' }}> · {c.amendmentRef}</span> : ''}</span> },
              { key: 'act', label: '', render: (c) => (
                <span style={{ display: 'inline-flex', gap: 6 }} onClick={(e) => e.stopPropagation()}>
                  {c.quote && (showQuotes
                    ? <Link className="btn btn-quiet btn-sm" href={`/quotes?open=${c.quote.id}`}><FileText size={13} />{c.quote.number} · {tq(c.quote.status)}</Link>
                    : <span className="card-s">{c.quote.number} · {tq(c.quote.status)}</span>)}
                  {showQuotes && canQuote && !c.quote && !c.amendmentId && c.status !== 'REJECTED' && <button className="btn btn-ghost btn-sm" onClick={() => quote(c)}><FileText size={13} />{t('quote')}</button>}
                  {canQuote && c.quote?.status === 'ACCEPTED' && !c.amendmentId && <button className="btn btn-primary btn-sm" onClick={() => setAmend(c)}><Plus size={13} />{t('toAmendment')}</button>}
                </span>
              ) },
            ]} />
        )}
      </Item>
      <ChangeForm p={p} value={form} money={money} onClose={() => setForm(null)} onDone={() => { mutate(); onChanged(); }} />
      <AmendFromChange c={amend} onClose={() => setAmend(null)} onDone={() => { mutate(); onChanged(); }} />
    </Stagger>
  );
}

function AmendFromChange({ c, onClose, onDone }: { c: ChangeRow | null; onClose(): void; onDone(): void }) {
  const t = useTranslations('changes');
  const tc = useTranslations('common');
  const fmt = useFmt();
  const f = useForm({ reference: '' });
  useEffect(() => { if (c) f.setValues({ reference: '' }); }, [c]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: q } = useSWR<{ total: string; currency: 'COP' | 'USD' }>(c?.quote ? `/quotes/${c.quote.id}` : null);
  return (
    <Dialog open={!!c} onClose={onClose} title={t('toAmendment')}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button className="btn btn-primary" disabled={f.busy || f.values.reference.trim().length < 2} onClick={async () => {
        const r = await f.submit(() => api(`/quotes/${c!.quote!.id}/amendment`, { method: 'POST', body: { reference: f.values.reference } }), tc('saved'));
        if (r) { onDone(); onClose(); }
      }}>{t('toAmendment')}</button></>}>
      <p style={{ color: 'var(--muted)', fontSize: 14, marginTop: 0 }}>{q ? t('amendText', { total: fmt.money(q.total, q.currency) }) : '…'}</p>
      <Field label={t('amendRef')} error={f.errors.reference}><input className="input" autoFocus value={f.values.reference} onChange={(e) => f.set('reference', e.target.value.toUpperCase())} placeholder="ADICIÓN 1" /></Field>
      <FormError text={f.formError} />
    </Dialog>
  );
}

function ChangeForm({ p, value, money, onClose, onDone }: { p: ProjectDetail; value: ChangeRow | 'new' | null; money: boolean; onClose(): void; onDone(): void }) {
  const t = useTranslations('changes');
  const tc = useTranslations('common');
  const tt = useTranslations('enums.changeType');
  const ts = useTranslations('enums.changeStatus');
  const tb = useTranslations('enums.changeBilling');
  const toast = useToast();
  const errText = useErrorText();
  const edit = value && value !== 'new' ? value : null;
  const blank = () => ({
    name: edit?.name ?? '', type: (edit?.type ?? 'NEW_DEVELOPMENT') as ChangeType, status: (edit?.status ?? 'ANALYSIS') as ChangeStatus, ownerId: edit?.ownerId ?? '', dueDate: edit?.dueDate ?? '',
    hours: edit?.hours ? String(Number(edit.hours)) : '', quotedValue: edit?.quotedValue ? edit.quotedValue.replace(/\.00$/, '') : '', billing: (edit?.billing ?? 'UNBILLED') as ChangeBilling, scope: edit?.scope ?? '',
  });
  const f = useForm(blank());
  useEffect(() => { if (value) f.setValues(blank()); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  return (
    <Drawer open={!!value} onClose={onClose} title={edit ? t('edit') : t('new')} width={600}
      footer={<>
        {edit && !edit.amendmentId && <button className="btn btn-quiet" style={{ marginRight: 'auto', color: 'var(--berry)' }} onClick={async () => {
          try { await api(`/projects/${p.id}/changes/${edit.id}`, { method: 'DELETE' }); toast(tc('saved')); onDone(); onClose(); } catch (e) { toast(errText(e), 'error'); }
        }}><Trash2 size={14} />{tc('delete')}</button>}
        <button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="chg" className="btn btn-primary" disabled={f.busy}>{f.busy ? tc('saving') : tc('save')}</button></>}>
      <form id="chg" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const body = {
          name: v.name, type: v.type, status: v.status, ownerId: v.ownerId || null, dueDate: v.dueDate || null, hours: v.hours || null, billing: v.billing, scope: v.scope || null,
          ...(money ? { quotedValue: v.quotedValue ? cleanMoney(v.quotedValue, p.currency) : '0' } : {}),
        };
        const r = await f.submit(() => api(edit ? `/projects/${p.id}/changes/${edit.id}` : `/projects/${p.id}/changes`, { method: edit ? 'PATCH' : 'POST', body }), edit ? tc('saved') : tc('created'));
        if (r) { onDone(); onClose(); }
      }}>
        <Field label={tc('name')} error={f.errors.name}><input className="input" required autoFocus value={v.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Grid>
          <Field label={t('type')}><Select value={v.type} onChange={(e) => f.set('type', e.target.value as ChangeType)}>{CH_TYPES.map((x) => <option key={x} value={x}>{tt(x)}</option>)}</Select></Field>
          <Field label={tc('status')}><Select value={v.status} onChange={(e) => f.set('status', e.target.value as ChangeStatus)}>{CH_STATUSES.map((x) => <option key={x} value={x}>{ts(x)}</option>)}</Select></Field>
        </Grid>
        <Grid>
          <Field label={t('owner')} optional error={f.errors.ownerId}><OwnerSelect p={p} value={v.ownerId} onChange={(x) => f.set('ownerId', x)} /></Field>
          <Field label={t('due')} optional><DateInput value={v.dueDate} onChange={(e) => f.set('dueDate', e.target.value)} /></Field>
        </Grid>
        <Grid>
          <Field label={t('hours')} optional><input className="input num" inputMode="decimal" value={v.hours} onChange={(e) => f.set('hours', e.target.value)} /></Field>
          {money && <Field label={t('quotedValue')} optional><MoneyInput currency={p.currency} value={v.quotedValue} onChange={(x) => f.set('quotedValue', x)} /></Field>}
        </Grid>
        <Field label={t('billing')} hint={edit?.amendmentRef ? `${t('amendment')}: ${edit.amendmentRef}` : t('needsAmendment')} error={f.errors.billing}>
          <Segmented<ChangeBilling> size="sm" slide={false} value={v.billing} onChange={(x) => f.set('billing', x)} options={CH_BILLING.map((x) => ({ value: x, label: tb(x) }))} />
        </Field>
        <Field label={t('scope')} optional><textarea className="textarea" rows={3} value={v.scope} onChange={(e) => f.set('scope', e.target.value)} /></Field>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}

/* ───────── Resources: team and hours ───────── */

export function ResourcesTab({ p, canEdit, canLog, money, meId, onChanged }: { p: ProjectDetail; canEdit: boolean; canLog: boolean; money: boolean; meId: string; onChanged(): void }) {
  const t = useTranslations('projects');
  const tc = useTranslations('common');
  const tr = useTranslations('enums.projectRole');
  const th = useTranslations('enums.hourStatus');
  const fmt = useFmt();
  const toast = useToast();
  const errText = useErrorText();
  const { isVisible } = useModuleVisibility();
  const { data: hours, mutate } = useSWR<HourRow[]>(isVisible('tasks') ? `/hours?projectId=${p.id}` : null);
  const [member, setMember] = useState<MemberRow | 'new' | null>(null);
  const [log, setLog] = useState<HourRow | 'new' | null>(null);
  const total = (hours ?? []).filter((h) => h.status !== 'REJECTED').reduce((a, h) => a + Number(h.hours), 0);
  const approved = (hours ?? []).filter((h) => h.status === 'APPROVED').reduce((a, h) => a + Number(h.hours), 0);
  const act = async (h: HourRow, a: 'approve' | 'reject' | 'reopen') => {
    try { await api(`/hours/${h.id}/${a}`, { method: 'POST' }); toast(tc('saved')); mutate(); } catch (e) { toast(errText(e), 'error'); }
  };
  const remove = async (m: MemberRow) => {
    try { await api(`/projects/${p.id}/members/${m.id}`, { method: 'DELETE' }); toast(tc('saved')); onChanged(); } catch (e) { toast(errText(e), 'error'); }
  };
  return (
    <Stagger style={{ display: 'grid', gap: 18 }}>
      <Item>
        <div className="card card-pad">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <div className="card-t">{t('team')}</div>
            {canEdit && <button className="btn btn-quiet btn-sm" onClick={() => setMember('new')}><Plus size={14} />{t('addMember')}</button>}
          </div>
          {p.members.length === 0 ? <Empty text={tc('empty')} /> : p.members.map((m) => (
            <div key={m.id} className={styles.member} style={{ opacity: m.active ? 1 : 0.5 }}>
              <span className="avatar">{m.name.split(' ').map((s) => s[0]).slice(0, 2).join('')}</span>
              <span className={styles.memberName}>
                <span style={{ display: 'block', fontWeight: 600, fontSize: 14 }}>{m.name}</span>
                <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{m.projectRole === 'OTHER' && m.roleLabel ? m.roleLabel : tr(m.projectRole)}{m.active ? '' : ` · ${t('removed')}`}</span>
              </span>
              <span className={styles.dedication}>
                <span className="num" style={{ fontSize: 12, color: 'var(--muted)', textAlign: 'right' }}>{t('dedication')} {m.dedication}%</span>
                <span className="kb-prob"><i style={{ transform: `scaleX(${m.dedication / 100})` }} /></span>
              </span>
              {canEdit && m.active && <>
                <button className="btn btn-quiet btn-icon btn-sm" aria-label={tc('edit')} onClick={() => setMember(m)}><Pencil size={14} /></button>
                <button className="btn btn-quiet btn-icon btn-sm" aria-label={tc('delete')} onClick={() => remove(m)}><UserMinus size={14} /></button>
              </>}
            </div>
          ))}
        </div>
      </Item>
      {isVisible('tasks') && <Item>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
          <div>
            <div className="card-t">{t('hoursLog')}</div>
            <div className="sub num" style={{ fontSize: 12.5 }}>{t('hoursTotal', { h: total.toLocaleString(), a: approved.toLocaleString() })}</div>
          </div>
          {canLog && p.members.some((m) => m.id === meId && m.active) && <button className="btn btn-primary btn-sm" onClick={() => setLog('new')}><Plus size={14} />{t('logHours')}</button>}
        </div>
        {!hours ? <LoadingCards n={1} h={80} /> : (
          <DataTable rows={hours} initialSort={{ key: 'date', dir: -1 }} onRow={canLog ? (h) => (h.status !== 'APPROVED' && (canEdit || h.userId === meId) ? setLog(h) : undefined) : undefined}
            cols={[
              { key: 'date', label: tc('date'), sort: (h) => h.date, render: (h) => <span className="num">{fmt.date(h.date)}</span> },
              { key: 'who', label: t('person'), sort: (h) => h.userName, render: (h) => h.userName },
              { key: 'task', label: t('task'), hideSm: true, render: (h) => h.taskTitle ?? '—' },
              { key: 'h', label: t('hours'), align: 'r', sort: (h) => Number(h.hours), render: (h) => <span className="num" style={{ fontWeight: 600 }}>{Number(h.hours)}</span> },
              ...(money ? [{ key: 'cost', label: t('rate'), align: 'r' as const, hideSm: true, render: (h: HourRow) => <span className="num" style={{ color: 'var(--muted)' }}>{Number(h.rate ?? 0) > 0 ? fmt.compact(Number(h.rate) * Number(h.hours), p.currency) : '—'}</span> }] : []),
              { key: 'st', label: tc('status'), render: (h) => <Badge value={h.status === 'APPROVED' ? 'teal' : h.status === 'REJECTED' ? 'berry' : 'amber'} label={th(h.status)} /> },
              ...(canEdit && canLog ? [{ key: 'act', label: '', render: (h: HourRow) => (
                <span style={{ display: 'inline-flex', gap: 4 }} onClick={(e) => e.stopPropagation()}>
                  {h.status === 'PENDING' && <><button className="btn btn-quiet btn-icon btn-sm" aria-label={t('approve')} title={t('approve')} onClick={() => act(h, 'approve')}><Check size={14} /></button>
                    <button className="btn btn-quiet btn-icon btn-sm" aria-label={t('reject')} title={t('reject')} onClick={() => act(h, 'reject')}><X size={14} /></button></>}
                  {h.status !== 'PENDING' && <button className="btn btn-quiet btn-icon btn-sm" aria-label={t('reopen')} title={t('reopen')} onClick={() => act(h, 'reopen')}><RotateCcw size={14} /></button>}
                </span>
              ) }] : []),
            ]} />
        )}
        {money && <p className="hint" style={{ marginTop: 10 }}>{t('hoursEstimate')}</p>}
      </Item>}
      <MemberForm p={p} value={member} onClose={() => setMember(null)} onDone={onChanged} />
      <HourForm p={p} value={log} money={money} canPickPerson={canEdit} meId={meId} onClose={() => setLog(null)} onDone={() => mutate()} />
    </Stagger>
  );
}

function MemberForm({ p, value, onClose, onDone }: { p: ProjectDetail; value: MemberRow | 'new' | null; onClose(): void; onDone(): void }) {
  const t = useTranslations('projects');
  const tc = useTranslations('common');
  const tr = useTranslations('enums.projectRole');
  const tro = useTranslations('roles');
  const edit = value && value !== 'new' ? value : null;
  const { data: users } = useSWR<(User & { status: string })[]>(value && !edit ? '/users' : null);
  const f = useForm({ userId: '', role: 'OTHER' as ProjectRole, roleLabel: '', dedication: '100' });
  useEffect(() => { if (value) f.setValues({ userId: edit?.id ?? '', role: edit?.projectRole ?? 'BACKEND', roleLabel: edit?.roleLabel ?? '', dedication: String(edit?.dedication ?? 100) }); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  const options = users?.filter((u) => u.status === 'ACTIVE' && !p.members.some((m) => m.id === u.id && m.active) && (!u.companyId || u.companyId === p.companyId)) ?? [];
  return (
    <Dialog open={!!value} onClose={onClose} title={edit ? edit.name : t('addMember')}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button>
        <button className="btn btn-primary" disabled={(!edit && !v.userId) || f.busy} onClick={async () => {
          const body = { role: v.role, roleLabel: v.role === 'OTHER' ? v.roleLabel || null : null, dedication: Number(v.dedication) || 0 };
          const ok = await f.submit(() => (edit ? api(`/projects/${p.id}/members/${edit.id}`, { method: 'PATCH', body }) : api(`/projects/${p.id}/members`, { body: { ...body, userId: v.userId } })), tc('saved'));
          if (ok) { onDone(); onClose(); }
        }}>{tc('save')}</button></>}>
      <div style={{ display: 'grid', gap: 14 }}>
        {!edit && (
          <Field label={t('person')} error={f.errors.userId}>
            <Select value={v.userId} onChange={(e) => f.set('userId', e.target.value)}><option value="" disabled>—</option>{options.map((u) => <option key={u.id} value={u.id}>{u.name} · {tro(u.role)}</option>)}</Select>
          </Field>
        )}
        <Grid>
          <Field label={t('projectRole')}><Select value={v.role} onChange={(e) => f.set('role', e.target.value as ProjectRole)}>{PROJECT_ROLES.map((x) => <option key={x} value={x}>{tr(x)}</option>)}</Select></Field>
          <Field label={`${t('dedication')} (%)`} error={f.errors.dedication}><input className="input num" type="number" min={0} max={100} step={5} value={v.dedication} onChange={(e) => f.set('dedication', e.target.value)} /></Field>
        </Grid>
        {v.role === 'OTHER' && <Field label={t('roleOther')} optional><input className="input" value={v.roleLabel} onChange={(e) => f.set('roleLabel', e.target.value)} /></Field>}
        <FormError text={f.formError} />
      </div>
    </Dialog>
  );
}

function HourForm({ p, value, money, canPickPerson, meId, onClose, onDone }: { p: ProjectDetail; value: HourRow | 'new' | null; money: boolean; canPickPerson: boolean; meId: string; onClose(): void; onDone(): void }) {
  const t = useTranslations('projects');
  const tc = useTranslations('common');
  const toast = useToast();
  const errText = useErrorText();
  const edit = value && value !== 'new' ? value : null;
  const { data: tasks } = useSWR<TaskRow[]>(value ? `/tasks?projectId=${p.id}` : null);
  const blank = () => ({ userId: edit?.userId ?? meId, taskId: edit?.taskId ?? '', date: edit?.date ?? todayBogota(), hours: edit ? String(Number(edit.hours)) : '', rate: edit?.rate ? edit.rate.replace(/\.00$/, '') : '', billable: edit?.billable ?? true, note: edit?.note ?? '' });
  const f = useForm(blank());
  useEffect(() => { if (value) f.setValues(blank()); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  return (
    <Dialog open={!!value} onClose={onClose} title={t('logHours')}
      footer={<>
        {edit && <button className="btn btn-quiet" style={{ marginRight: 'auto', color: 'var(--berry)' }} onClick={async () => {
          try { await api(`/hours/${edit.id}`, { method: 'DELETE' }); toast(tc('saved')); onDone(); onClose(); } catch (e) { toast(errText(e), 'error'); }
        }}><Trash2 size={14} />{tc('delete')}</button>}
        <button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button>
        <button className="btn btn-primary" disabled={f.busy || !v.hours} onClick={async () => {
          const body = { taskId: v.taskId || null, date: v.date, hours: v.hours, billable: v.billable, note: v.note || null, ...(money && v.rate ? { rate: cleanMoney(v.rate, p.currency) } : {}) };
          const r = await f.submit(() => (edit ? api(`/hours/${edit.id}`, { method: 'PATCH', body }) : api('/hours', { body: { ...body, projectId: p.id, ...(canPickPerson ? { userId: v.userId } : {}) } })), tc('saved'));
          if (r) { onDone(); onClose(); }
        }}>{tc('save')}</button></>}>
      <div style={{ display: 'grid', gap: 14 }}>
        {canPickPerson && !edit && (
          <Field label={t('person')} error={f.errors.userId}><Select value={v.userId} onChange={(e) => f.set('userId', e.target.value)}>{team(p).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
        )}
        <Field label={t('task')} optional error={f.errors.taskId}><Select value={v.taskId} onChange={(e) => f.set('taskId', e.target.value)}><option value="">—</option>{tasks?.filter((x) => x.status !== 'CANCELLED').map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</Select></Field>
        <Grid>
          <Field label={tc('date')} error={f.errors.date}><DateInput required max={todayBogota()} value={v.date} onChange={(e) => f.set('date', e.target.value)} /></Field>
          <Field label={t('hours')} error={f.errors.hours}><input className="input num" inputMode="decimal" autoFocus value={v.hours} onChange={(e) => f.set('hours', e.target.value)} placeholder="8" /></Field>
        </Grid>
        {money && <Field label={t('rate')} optional><MoneyInput currency={p.currency} value={v.rate} onChange={(x) => f.set('rate', x)} /></Field>}
        <label className="switch-row"><input type="checkbox" checked={v.billable} onChange={(e) => f.set('billable', e.target.checked)} /><span>{t('billable')}</span></label>
        <Field label={t('hourNote')} optional><input className="input" value={v.note} onChange={(e) => f.set('note', e.target.value)} /></Field>
        <FormError text={f.formError} />
      </div>
    </Dialog>
  );
}

/* ───────── Risks ───────── */

export function RisksTab({ p, canEdit }: { p: ProjectDetail; canEdit: boolean }) {
  const t = useTranslations('risks');
  const tc = useTranslations('common');
  const tr = useTranslations('enums.risk');
  const ts = useTranslations('enums.riskStatus');
  const fmt = useFmt();
  const { data, mutate } = useSWR<RiskRow[]>(`/projects/${p.id}/risks`);
  const [form, setForm] = useState<RiskRow | 'new' | null>(null);
  const level = (r: RiskRow) => ['LOW', 'MEDIUM', 'HIGH'].indexOf(r.probability) + ['LOW', 'MEDIUM', 'HIGH'].indexOf(r.impact);
  return (
    <Item>
      {canEdit && <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 14 }}><button className="btn btn-primary btn-sm" onClick={() => setForm('new')}><Plus size={14} />{t('new')}</button></div>}
      {!data ? <LoadingCards n={1} h={80} /> : (
        <DataTable rows={data} onRow={canEdit ? (r) => setForm(r) : undefined} initialSort={{ key: 'level', dir: -1 }}
          cols={[
            { key: 'name', label: tc('name'), sort: (r) => r.name, render: (r) => <div><div style={{ fontWeight: 600 }}>{r.name}</div>{r.plan && <div className={styles.riskPlan}>{r.plan}</div>}</div> },
            { key: 'level', label: t('level'), sort: level, render: (r) => <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}><Badge value={RISK_TONE[r.probability]} label={`${t('probability')}: ${tr(r.probability)}`} /><Badge value={RISK_TONE[r.impact]} label={`${t('impact')}: ${tr(r.impact)}`} /></span> },
            { key: 'owner', label: t('owner'), hideSm: true, render: (r) => r.ownerName ?? '—' },
            { key: 'review', label: t('review'), sort: (r) => r.reviewDate ?? '9999', render: (r) => <span className="num">{fmt.date(r.reviewDate)}</span> },
            { key: 'status', label: tc('status'), sort: (r) => r.status, render: (r) => <Badge value={r.status === 'CLOSED' ? 'plain' : r.status === 'MITIGATING' ? 'amber' : 'berry'} label={ts(r.status)} /> },
          ]} />
      )}
      <RiskForm p={p} value={form} onClose={() => setForm(null)} onDone={() => mutate()} />
    </Item>
  );
}

function RiskForm({ p, value, onClose, onDone }: { p: ProjectDetail; value: RiskRow | 'new' | null; onClose(): void; onDone(): void }) {
  const t = useTranslations('risks');
  const tc = useTranslations('common');
  const tr = useTranslations('enums.risk');
  const ts = useTranslations('enums.riskStatus');
  const toast = useToast();
  const errText = useErrorText();
  const edit = value && value !== 'new' ? value : null;
  const blank = () => ({ name: edit?.name ?? '', probability: (edit?.probability ?? 'MEDIUM') as Risk, impact: (edit?.impact ?? 'MEDIUM') as Risk, ownerId: edit?.ownerId ?? '', reviewDate: edit?.reviewDate ?? '', status: (edit?.status ?? 'OPEN') as RiskRow['status'], plan: edit?.plan ?? '' });
  const f = useForm(blank());
  useEffect(() => { if (value) f.setValues(blank()); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  const lv = (['LOW', 'MEDIUM', 'HIGH'] as const).map((x) => ({ value: x, label: tr(x) }));
  return (
    <Drawer open={!!value} onClose={onClose} title={edit ? t('edit') : t('new')} width={580}
      footer={<>
        {edit && <button className="btn btn-quiet" style={{ marginRight: 'auto', color: 'var(--berry)' }} onClick={async () => {
          try { await api(`/projects/${p.id}/risks/${edit.id}`, { method: 'DELETE' }); toast(tc('saved')); onDone(); onClose(); } catch (e) { toast(errText(e), 'error'); }
        }}><Trash2 size={14} />{tc('delete')}</button>}
        <button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="rsk" className="btn btn-primary" disabled={f.busy}>{f.busy ? tc('saving') : tc('save')}</button></>}>
      <form id="rsk" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const body = { ...v, ownerId: v.ownerId || null, reviewDate: v.reviewDate || null, plan: v.plan || null };
        const r = await f.submit(() => api(edit ? `/projects/${p.id}/risks/${edit.id}` : `/projects/${p.id}/risks`, { method: edit ? 'PATCH' : 'POST', body }), edit ? tc('saved') : tc('created'));
        if (r) { onDone(); onClose(); }
      }}>
        <Field label={tc('name')} error={f.errors.name}><input className="input" required autoFocus value={v.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Grid>
          <Field label={t('probability')}><Segmented<Risk> size="sm" slide={false} value={v.probability} onChange={(x) => f.set('probability', x)} options={lv} /></Field>
          <Field label={t('impact')}><Segmented<Risk> size="sm" slide={false} value={v.impact} onChange={(x) => f.set('impact', x)} options={lv} /></Field>
        </Grid>
        <Grid>
          <Field label={t('owner')} optional error={f.errors.ownerId}><OwnerSelect p={p} value={v.ownerId} onChange={(x) => f.set('ownerId', x)} /></Field>
          <Field label={t('review')} optional><DateInput value={v.reviewDate} onChange={(e) => f.set('reviewDate', e.target.value)} /></Field>
        </Grid>
        <Field label={tc('status')}><Segmented<RiskRow['status']> size="sm" slide={false} value={v.status} onChange={(x) => f.set('status', x)} options={(['OPEN', 'MITIGATING', 'CLOSED'] as const).map((x) => ({ value: x, label: ts(x) }))} /></Field>
        <Field label={t('plan')} optional><textarea className="textarea" rows={3} value={v.plan} onChange={(e) => f.set('plan', e.target.value)} /></Field>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}

/* ───────── Finance: profitability, orders placeholder ───────── */

export function ProfitabilityTab({ p }: { p: ProjectDetail }) {
  const t = useTranslations('projects');
  const fmt = useFmt();
  const m = p.metrics;
  if (!m) return null;
  const n = Number;
  const planned = n(p.amount ?? 0) - n(m.costBudget);
  const marginPct = n(p.amount ?? 0) > 0 ? Math.round((planned / n(p.amount)) * 1000) / 10 : null;
  const avail = n(m.costBudget) - n(m.paidOut) - n(m.committed ?? 0);
  return (
    <Stagger style={{ display: 'grid', gap: 18 }}>
      <div className="grid-kpi">
        <Item><KpiCard main label={t('planned')} value={<span className="num" style={{ color: planned < 0 ? 'var(--berry)' : undefined }}>{fmt.compact(planned, p.currency)}</span>} note={`${t('plannedHint')}${marginPct !== null ? ` · ${t('margin')} ${marginPct}%` : ''}`} /></Item>
        <Item><KpiCard label={t('netCash')} value={<span className="num" style={{ color: n(m.cash) < 0 ? 'var(--berry)' : undefined }}>{fmt.compact(m.cash, p.currency)}</span>} note={t('cashNote')} /></Item>
        <Item><KpiCard label={t('paidCosts')} value={<span className="num">{fmt.compact(m.paidOut, p.currency)}</span>} note={t('budgetNote', { v: fmt.compact(m.costBudget, p.currency) })} /></Item>
        <Item><KpiCard label={t('budgetAvail')} value={<span className="num" style={{ color: avail < 0 ? 'var(--berry)' : undefined }}>{fmt.compact(avail, p.currency)}</span>} note={<>{t('committed')}: <span className="forecast-value">{fmt.compact(m.committed ?? 0, p.currency)}</span></>} /></Item>
      </div>
      <Item><p className="hint" style={{ margin: 0 }}>{t('notAccounting')}</p></Item>
    </Stagger>
  );
}

/** The project's payment orders: requests against its budget and collections scheduled on its invoices. */
export function OrdersTab({ p, canView, canOrder, approver, onChange }: { p: ProjectDetail; canView: boolean; canOrder: boolean; approver: boolean; onChange(): void }) {
  const t = useTranslations('projects');
  const to = useTranslations('orders');
  const { data, mutate } = useSWR<OrderRow[]>(canView ? `/orders?projectId=${p.id}` : null);
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<OrderFormValue | null>(null);
  const changed = () => { mutate(); onChange(); };
  if (!canView) return <div className="card"><div className="soon"><span className="soon-ico"><FileText size={22} /></span><p style={{ margin: 0, maxWidth: 420 }}>{t('ordersSoon')}</p></div></div>;
  if (!data) return <LoadingCards n={2} h={80} />;
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {canOrder && (
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          {approver && <button className="btn btn-ghost btn-sm" onClick={() => setForm({ mode: 'new', type: 'INCOME', projectId: p.id })}><Plus size={14} />{to('newIncome')}</button>}
          <button className="btn btn-primary btn-sm" onClick={() => setForm({ mode: 'new', type: 'EXPENSE', projectId: p.id })}><Plus size={14} />{to('newExpense')}</button>
        </div>
      )}
      {data.length === 0 ? <div className="card"><Empty text={t('ordersEmpty')} /></div> : <OrdersTable rows={data} project={false} onOpen={(o) => setOpen(o.id)} />}
      <OrderDialog id={open} onClose={() => setOpen(null)} onChanged={changed} />
      <OrderForm value={form} onClose={() => setForm(null)} onDone={(o) => { changed(); setOpen(o.id); }} />
    </div>
  );
}

/* ───────── History ───────── */

export function HistoryTab({ p }: { p: ProjectDetail }) {
  const t = useTranslations('projects');
  const ta = useTranslations('audit');
  const fmt = useFmt();
  const { data, size, setSize, isLoading } = useSWRInfinite<HistoryRow[]>((i, prev: HistoryRow[] | null) => (prev && prev.length < 60 ? null : `/projects/${p.id}/history${i && prev ? `?before=${prev[prev.length - 1].id}` : ''}`));
  const rows = data?.flat() ?? [];
  const done = data && data[data.length - 1]?.length < 60;
  const label = (a: string) => {
    const [k, v] = a.split(':');
    const l = ta.has(`actions.${k}` as never) ? ta(`actions.${k}` as never) : k;
    return v ? `${l} ${v}` : l;
  };
  const entity = (e: string) => (ta.has(`entities.${e}` as never) ? ta(`entities.${e}` as never) : e);
  if (!data) return <LoadingCards n={2} h={80} />;
  if (!rows.length) return <div className="card"><Empty text={t('historyEmpty')} /></div>;
  return (
    <div className="card card-pad">
      <div className="timeline">
        {rows.map((r, i) => (
          <div key={r.id} className="tl-row">
            <div className="tl-rail"><i className={r.action.startsWith('delete') || r.action.includes('REJECT') ? 'red' : r.action.startsWith('status') ? 'amber' : ''} />{i < rows.length - 1 && <span />}</div>
            <div className="tl-body">
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <b>{r.userName ?? '—'}</b><span style={{ color: 'var(--muted)' }}>{label(r.action)}</span><span className="perm">{entity(r.entity)}</span>
                <span className="num sub" style={{ fontSize: 12, marginLeft: 'auto' }}>{fmt.dateTime(r.at)}</span>
              </div>
              {r.summary && <div style={{ fontSize: 13.5, marginTop: 3 }}>{r.summary}</div>}
            </div>
          </div>
        ))}
      </div>
      {!done && <button className="btn btn-ghost btn-sm" disabled={isLoading} onClick={() => setSize(size + 1)}>{t('loadMore')}</button>}
    </div>
  );
}

