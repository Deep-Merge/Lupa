'use client';

import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { AlertTriangle, CheckCircle2, Hourglass, LifeBuoy, Plus } from 'lucide-react';
import { TICKET_FLOW, canWrite, checkTicket, ticketTarget } from '@lupa/core';
import { api, qs } from '@/lib/api';
import { useForm } from '@/lib/form';
import { todayBogota, useFmt, usePrefs } from '@/lib/providers';
import type { ProjectDetail, TicketRow, TicketStatus, TicketType } from '@/lib/types';
import type { TaskPriority } from '@lupa/core';
import { useMe } from '@/components/shell';
import { FormFooter, ProjectPicker } from '@/components/forms';
import { CompanyTag } from '@/components/company';
import { Badge, DataTable, Drawer, ErrorState, Field, FormError, Grid, Item, KpiCard, LoadingCards, PageHeader, Stagger, Tabs } from '@/components/ui';
import { Select } from '@/components/select';
import { DateInput } from '@/components/date-input';

const STATUSES: TicketStatus[] = ['NEW', 'IN_PROGRESS', 'WAITING_CLIENT', 'RESOLVED', 'CLOSED', 'REOPENED'];
const TYPES: TicketType[] = ['CORRECTIVE', 'PREVENTIVE', 'EVOLUTIVE', 'QUERY'];
const PRIOS: TaskPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const TONE: Record<TicketStatus, string> = { NEW: 'blue', IN_PROGRESS: 'amber', WAITING_CLIENT: 'amber', RESOLVED: 'teal', CLOSED: 'plain', REOPENED: 'berry' };
type Tab = TicketStatus | 'ALL';

export default function Support() {
  const t = useTranslations('support');
  const ts = useTranslations('enums.ticketStatus');
  const tt = useTranslations('enums.ticketType');
  const tp = useTranslations('enums.priority');
  const tc = useTranslations('common');
  const fmt = useFmt();
  const me = useMe();
  const sp = useSearchParams();
  const { cutoff } = usePrefs();
  const can = !!me && canWrite(me.user, 'support');
  const { data, error, mutate } = useSWR<TicketRow[]>(`/tickets${qs({ cutoff })}`);
  const [tab, setTab] = useState<Tab>('ALL');
  const [form, setForm] = useState<TicketRow | 'new' | null>(() => null);
  const [opened, setOpened] = useState(false);
  const all = useMemo(() => data ?? [], [data]);
  // A link from a notification opens its ticket once the list is here.
  if (!opened && data && sp.get('open')) { setOpened(true); const x = data.find((r) => r.id === sp.get('open')); if (x) setForm(x); }
  const rows = tab === 'ALL' ? all : all.filter((x) => x.status === tab);
  const open = all.filter((x) => x.status === 'NEW' || x.status === 'REOPENED');
  const going = all.filter((x) => x.status === 'IN_PROGRESS' || x.status === 'WAITING_CLIENT');
  const late = all.filter((x) => x.overdue);
  const done = all.filter((x) => x.status === 'RESOLVED' || x.status === 'CLOSED');

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={can && <button className="btn btn-primary" onClick={() => setForm('new')}><Plus size={16} />{t('new')}</button>} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={4} /> : (
        <Stagger style={{ display: 'grid', gap: 18 }}>
          <div className="grid-kpi">
            <Item><KpiCard main label={t('kpiOpen')} icon={LifeBuoy} value={<span className="num">{open.length}</span>} note={t('kpiOpenNote')} /></Item>
            <Item><KpiCard label={t('kpiProgress')} icon={Hourglass} value={<span className="num">{going.length}</span>} note={t('kpiProgressNote')} /></Item>
            <Item><KpiCard label={t('kpiOverdue')} icon={AlertTriangle} value={<span className="num" style={{ color: late.length ? 'var(--berry)' : undefined }}>{late.length}</span>} note={t('kpiOverdueNote', { date: fmt.date(cutoff) })} /></Item>
            <Item><KpiCard label={t('kpiResolved')} icon={CheckCircle2} value={<span className="num" style={{ color: 'var(--teal)' }}>{done.length}</span>} /></Item>
          </div>
          <Item>
            <div style={{ overflowX: 'auto', marginBottom: 14 }} className="thin">
              <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ value: 'ALL', label: t('all'), count: all.length || undefined }, ...STATUSES.map((s) => ({ value: s, label: ts(s), count: all.filter((x) => x.status === s).length || undefined }))]} />
            </div>
            <DataTable<TicketRow> rows={rows} onRow={setForm} empty={t('empty')} initialSort={{ key: 'opened', dir: -1 }}
              search={(x) => `${x.number} ${x.subject} ${x.projectName} ${x.ownerName ?? ''}`}
              cols={[
                { key: 'n', label: t('number'), width: 90, sort: (x) => x.number, render: (x) => <span className="num" style={{ fontWeight: 600 }}>{x.number}</span> },
                { key: 's', label: t('subject'), render: (x) => (
                  <div className="cell-summary"><div style={{ fontWeight: 550 }}>{x.subject}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}><CompanyTag id={x.companyId} />{x.projectName} · {tt(x.type)}</div></div>
                ) },
                { key: 'p', label: t('priority'), hideSm: true, sort: (x) => PRIOS.indexOf(x.priority), render: (x) => <Badge value={x.priority === 'CRITICAL' ? 'berry' : x.priority === 'HIGH' ? 'amber' : 'plain'} label={tp(x.priority)} /> },
                { key: 'o', label: t('owner'), hideSm: true, sort: (x) => x.ownerName ?? '', render: (x) => x.ownerName ?? '—' },
                { key: 'sla', label: t('sla'), hideSm: true, render: (x) => <span className="num" style={{ color: 'var(--muted)' }}>{x.slaResponseHours} h / {x.slaResolutionHours} h</span> },
                { key: 'opened', label: t('openedAt'), hideSm: true, sort: (x) => x.openedAt, render: (x) => <span className="num">{fmt.date(x.openedAt)}</span> },
                { key: 'target', label: t('targetDate'), sort: (x) => x.targetDate ?? '', render: (x) => <span className="num" style={{ color: x.overdue ? 'var(--berry)' : undefined, fontWeight: x.overdue ? 600 : undefined }}>{fmt.date(x.targetDate)}</span> },
                { key: 'st', label: tc('status'), sort: (x) => STATUSES.indexOf(x.status), render: (x) => <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 6 }}><Badge value={TONE[x.status]} label={ts(x.status)} />{x.overdue && <Badge value="berry" label={t('late')} />}</span> },
              ]} />
            <p className="hint" style={{ marginTop: 12 }}>{t('slaNote')}</p>
          </Item>
        </Stagger>
      )}
      <TicketForm value={form} can={can} onClose={() => setForm(null)} onDone={() => mutate()} />
    </>
  );
}

function TicketForm({ value, can, onClose, onDone }: { value: TicketRow | 'new' | null; can: boolean; onClose(): void; onDone(): void }) {
  const t = useTranslations('support');
  const ts = useTranslations('enums.ticketStatus');
  const tt = useTranslations('enums.ticketType');
  const tp = useTranslations('enums.priority');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const edit = value && value !== 'new' ? value : null;
  const blank = () => ({
    projectId: edit?.projectId ?? '', subject: edit?.subject ?? '', type: (edit?.type ?? 'CORRECTIVE') as TicketType, priority: (edit?.priority ?? 'MEDIUM') as TaskPriority,
    status: (edit?.status ?? 'NEW') as TicketStatus, ownerId: edit?.ownerId ?? '', openedAt: edit?.openedAt ?? todayBogota(), targetDate: edit?.targetDate ?? '',
    slaResponseHours: String(edit?.slaResponseHours ?? 4), slaResolutionHours: String(edit?.slaResolutionHours ?? 24), detail: edit?.detail ?? '', solution: edit?.solution ?? '',
  });
  const f = useForm(blank());
  const [key, setKey] = useState<string | null>(null);
  const k = value === 'new' ? 'new' : edit?.id ?? null;
  if (k !== key) { setKey(k); f.setValues(blank()); f.setFormError(null); }
  const v = f.values;
  const { data: p } = useSWR<ProjectDetail>(value && v.projectId ? `/projects/${v.projectId}` : null);
  const team = p?.members?.filter((m) => m.active) ?? [];
  const resp = Number(v.slaResponseHours), resol = Number(v.slaResolutionHours);
  const target = v.targetDate || ticketTarget(v.openedAt, resol || 0);
  const rule = checkTicket({ status: v.status, openedAt: v.openedAt, targetDate: target, slaResponseHours: resp, slaResolutionHours: resol, solution: v.solution });
  const moves = edit ? [edit.status, ...TICKET_FLOW[edit.status]] : STATUSES;
  const ro = !can;
  return (
    <Drawer open={!!value} onClose={onClose} width={680} title={edit ? `${edit.number} · ${edit.subject}` : t('new')} sub={edit ? edit.projectName : t('slaNote')}
      footer={ro ? <button className="btn btn-ghost" onClick={onClose}>{tc('close')}</button> : <FormFooter busy={f.busy} onCancel={onClose} form="ticket" />}>
      <form id="ticket" style={{ display: 'grid', gap: 16 }} onSubmit={async (e) => {
        e.preventDefault();
        if (rule) { f.setFormError(te(rule)); return; }
        const body = {
          subject: v.subject, type: v.type, priority: v.priority, status: v.status, ownerId: v.ownerId || null, openedAt: v.openedAt, targetDate: v.targetDate || null,
          slaResponseHours: resp, slaResolutionHours: resol, detail: v.detail || null, solution: v.solution || null,
        };
        const ok = await f.submit(() => api(edit ? `/tickets/${edit.id}` : '/tickets', { method: edit ? 'PATCH' : 'POST', body: edit ? body : { ...body, projectId: v.projectId } }), edit ? tc('saved') : tc('created'));
        if (ok) { onDone(); onClose(); }
      }}>
        <fieldset disabled={ro} style={{ display: 'grid', gap: 16, border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          {!edit && <ProjectPicker value={v.projectId} onChange={(id) => { f.set('projectId', id); f.set('ownerId', ''); }} error={f.errors.projectId} />}
          <Field label={t('subject')} error={f.errors.subject}><input className="input" required minLength={3} value={v.subject} onChange={(e) => f.set('subject', e.target.value)} /></Field>
          <div className="grid-3">
            <Field label={t('type')}><Select value={v.type} onChange={(e) => f.set('type', e.target.value as TicketType)}>{TYPES.map((x) => <option key={x} value={x}>{tt(x)}</option>)}</Select></Field>
            <Field label={t('priority')}><Select value={v.priority} onChange={(e) => f.set('priority', e.target.value as TaskPriority)}>{PRIOS.map((x) => <option key={x} value={x}>{tp(x)}</option>)}</Select></Field>
            <Field label={tc('status')}><Select value={v.status} onChange={(e) => f.set('status', e.target.value as TicketStatus)}>{moves.map((x) => <option key={x} value={x}>{ts(x)}</option>)}</Select></Field>
          </div>
          <Grid>
            <Field label={t('owner')} optional>
              <Select value={v.ownerId} onChange={(e) => f.set('ownerId', e.target.value)} disabled={!v.projectId}>
                <option value="">—</option>
                {team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </Select>
            </Field>
            <Field label={t('openedAt')}><DateInput required max={todayBogota()} value={v.openedAt} onChange={(e) => f.set('openedAt', e.target.value)} /></Field>
          </Grid>
          <div className="grid-3">
            <Field label={t('slaResponse')} hint={t('hours')}><input className="input num" inputMode="numeric" value={v.slaResponseHours} onChange={(e) => f.set('slaResponseHours', e.target.value.replace(/\D/g, ''))} /></Field>
            <Field label={t('slaResolution')} hint={t('hours')}><input className="input num" inputMode="numeric" value={v.slaResolutionHours} onChange={(e) => f.set('slaResolutionHours', e.target.value.replace(/\D/g, ''))} /></Field>
            <Field label={t('targetDate')} hint={!v.targetDate ? t('targetAuto', { date: target }) : undefined}><DateInput min={v.openedAt} value={v.targetDate} onChange={(e) => f.set('targetDate', e.target.value)} /></Field>
          </div>
          <Field label={t('detail')} optional><textarea className="textarea" rows={3} value={v.detail} onChange={(e) => f.set('detail', e.target.value)} /></Field>
          <Field label={t('solution')} optional={v.status !== 'RESOLVED' && v.status !== 'CLOSED'} hint={v.status === 'RESOLVED' || v.status === 'CLOSED' ? t('solutionHint') : undefined}>
            <textarea className="textarea" rows={3} value={v.solution} onChange={(e) => f.set('solution', e.target.value)} />
          </Field>
          {rule && (v.subject || edit) && <p style={{ margin: 0, color: 'var(--amber)', fontSize: 13.5 }}>{te(rule)}</p>}
          <FormError text={f.formError} />
        </fieldset>
      </form>
    </Drawer>
  );
}
