'use client';

import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { CalendarX2, KeyRound, Plus, TimerReset } from 'lucide-react';
import { canWrite, checkLicence, licenceExpiring, seesMoney, type LicencePeriod, type LicenceRenewal, type LicenceStatus } from '@lupa/core';
import { api, qs } from '@/lib/api';
import { useForm } from '@/lib/form';
import { todayBogota, useFmt, usePrefs } from '@/lib/providers';
import type { LicenceRow, ProjectDetail } from '@/lib/types';
import { useMe } from '@/components/shell';
import { FormFooter, MoneyInput, ProjectPicker } from '@/components/forms';
import { CompanyTag } from '@/components/company';
import { Badge, DataTable, Drawer, ErrorState, Field, FormError, Grid, Item, KpiCard, LoadingCards, PageHeader, Stagger, Tabs } from '@/components/ui';
import { Select } from '@/components/select';
import { DateInput } from '@/components/date-input';

const PERIODS: LicencePeriod[] = ['MONTHLY', 'QUARTERLY', 'ANNUAL', 'ONE_TIME'];
const RENEWALS: LicenceRenewal[] = ['MANUAL', 'PLANNED', 'NON_RENEWABLE'];
const STATUSES: LicenceStatus[] = ['ACTIVE', 'SUSPENDED', 'EXPIRED', 'CANCELLED'];
const TONE: Record<LicenceStatus, string> = { ACTIVE: 'teal', SUSPENDED: 'amber', EXPIRED: 'berry', CANCELLED: 'plain' };
/** Look-ahead for "expiring": the licences rule's default window. */
const SOON = 90;
type Tab = 'ALL' | 'EXPIRING' | LicenceStatus;

const daysTo = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export default function Licences() {
  const t = useTranslations('licences');
  const ts = useTranslations('enums.licenceStatus');
  const tper = useTranslations('enums.licencePeriod');
  const tc = useTranslations('common');
  const fmt = useFmt();
  const me = useMe();
  const sp = useSearchParams();
  const { cutoff } = usePrefs();
  const can = !!me && canWrite(me.user, 'licences');
  const money = !!me && seesMoney(me.user.role);
  const { data, error, mutate } = useSWR<LicenceRow[]>(`/licences${qs({ cutoff })}`);
  const [tab, setTab] = useState<Tab>('ALL');
  const [form, setForm] = useState<LicenceRow | 'new' | null>(null);
  const [opened, setOpened] = useState(false);
  const all = useMemo(() => data ?? [], [data]);
  if (!opened && data && sp.get('open')) { setOpened(true); const x = data.find((r) => r.id === sp.get('open')); if (x) setForm(x); }
  const expiring = all.filter((x) => licenceExpiring(x, cutoff, SOON));
  const rows = tab === 'ALL' ? all : tab === 'EXPIRING' ? expiring : all.filter((x) => x.state === tab);
  const active = all.filter((x) => x.state === 'ACTIVE');
  const expired = all.filter((x) => x.state === 'EXPIRED');

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={can && <button className="btn btn-primary" onClick={() => setForm('new')}><Plus size={16} />{t('new')}</button>} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={3} /> : (
        <Stagger style={{ display: 'grid', gap: 18 }}>
          <div className="grid-kpi">
            <Item><KpiCard main label={t('kpiActive')} icon={KeyRound} value={<span className="num">{active.length}</span>} note={t('kpiTotal', { n: all.length })} /></Item>
            <Item><KpiCard label={t('kpiExpiring', { n: SOON })} icon={TimerReset} value={<span className="num" style={{ color: expiring.length ? 'var(--amber)' : undefined }}>{expiring.length}</span>} note={t('kpiExpiringNote')} /></Item>
            <Item><KpiCard label={t('kpiExpired')} icon={CalendarX2} value={<span className="num" style={{ color: expired.length ? 'var(--berry)' : undefined }}>{expired.length}</span>} note={t('kpiExpiredNote', { date: fmt.date(cutoff) })} /></Item>
          </div>
          <Item>
            <div style={{ overflowX: 'auto', marginBottom: 14 }} className="thin">
              <Tabs<Tab> value={tab} onChange={setTab} tabs={[
                { value: 'ALL', label: t('all'), count: all.length || undefined },
                { value: 'EXPIRING', label: t('expiring'), count: expiring.length || undefined },
                ...STATUSES.map((s) => ({ value: s, label: ts(s), count: all.filter((x) => x.state === s).length || undefined })),
              ]} />
            </div>
            <DataTable<LicenceRow> rows={rows} onRow={setForm} empty={t('empty')} initialSort={{ key: 'end', dir: 1 }}
              search={(x) => `${x.product} ${x.provider ?? ''} ${x.projectName} ${x.ownerName ?? ''}`}
              cols={[
                { key: 'p', label: t('product'), sort: (x) => x.product, render: (x) => (
                  <div><div style={{ fontWeight: 550 }}>{x.product}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}><CompanyTag id={x.companyId} />{x.projectName}{x.provider ? ` · ${x.provider}` : ''}</div></div>
                ) },
                { key: 'per', label: t('period'), hideSm: true, render: (x) => tper(x.period) },
                ...(money ? [{ key: 'price', label: t('price'), align: 'r' as const, sort: (x: LicenceRow) => Number(x.price ?? 0), render: (x: LicenceRow) => <span className="num">{fmt.money(x.price ?? '0', x.currency)}</span> }] : []),
                { key: 'start', label: t('start'), hideSm: true, sort: (x) => x.startDate, render: (x) => <span className="num">{fmt.date(x.startDate)}</span> },
                { key: 'end', label: t('end'), sort: (x) => x.endDate, render: (x) => {
                  const d = daysTo(cutoff, x.endDate);
                  const soon = licenceExpiring(x, cutoff, SOON);
                  return <div><span className="num" style={{ fontWeight: soon || x.state === 'EXPIRED' ? 600 : undefined, color: x.state === 'EXPIRED' ? 'var(--berry)' : soon ? 'var(--amber)' : undefined }}>{fmt.date(x.endDate)}</span>
                    {x.state === 'ACTIVE' && <div style={{ fontSize: 12, color: 'var(--muted)' }}>{t('inDays', { n: d })}</div>}</div>;
                } },
                { key: 'o', label: t('owner'), hideSm: true, sort: (x) => x.ownerName ?? '', render: (x) => x.ownerName ?? '—' },
                { key: 'st', label: tc('status'), sort: (x) => STATUSES.indexOf(x.state), render: (x) => <Badge value={TONE[x.state]} label={ts(x.state)} /> },
              ]} />
            <p className="hint" style={{ marginTop: 12 }}>{t('note')}</p>
          </Item>
        </Stagger>
      )}
      <LicenceForm value={form} can={can} money={money} onClose={() => setForm(null)} onDone={() => mutate()} />
    </>
  );
}

function LicenceForm({ value, can, money, onClose, onDone }: { value: LicenceRow | 'new' | null; can: boolean; money: boolean; onClose(): void; onDone(): void }) {
  const t = useTranslations('licences');
  const ts = useTranslations('enums.licenceStatus');
  const tper = useTranslations('enums.licencePeriod');
  const tren = useTranslations('enums.licenceRenewal');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const edit = value && value !== 'new' ? value : null;
  const blank = () => ({
    projectId: edit?.projectId ?? '', product: edit?.product ?? '', provider: edit?.provider ?? '', startDate: edit?.startDate ?? todayBogota(), endDate: edit?.endDate ?? '',
    price: edit?.price ?? '', period: (edit?.period ?? 'ANNUAL') as LicencePeriod, renewal: (edit?.renewal ?? 'MANUAL') as LicenceRenewal,
    status: (edit?.status ?? 'ACTIVE') as LicenceStatus, ownerId: edit?.ownerId ?? '', notes: edit?.notes ?? '',
  });
  const f = useForm(blank());
  const [key, setKey] = useState<string | null>(null);
  const k = value === 'new' ? 'new' : edit?.id ?? null;
  if (k !== key) { setKey(k); f.setValues(blank()); f.setFormError(null); }
  const v = f.values;
  const { data: p } = useSWR<ProjectDetail>(value && v.projectId ? `/projects/${v.projectId}` : null);
  const currency = edit?.currency ?? p?.currency ?? 'COP';
  const team = p?.members?.filter((m) => m.active) ?? [];
  const rule = v.endDate ? checkLicence({ status: v.status, startDate: v.startDate, endDate: v.endDate, price: money ? v.price || '0' : '0', currency }, currency) : null;
  const ro = !can;
  return (
    <Drawer open={!!value} onClose={onClose} width={640} title={edit ? edit.product : t('new')} sub={edit ? edit.projectName : t('note')}
      footer={ro ? <button className="btn btn-ghost" onClick={onClose}>{tc('close')}</button> : <FormFooter busy={f.busy} onCancel={onClose} form="licence" />}>
      <form id="licence" style={{ display: 'grid', gap: 16 }} onSubmit={async (e) => {
        e.preventDefault();
        if (rule) { f.setFormError(te(rule)); return; }
        const body = {
          product: v.product, provider: v.provider || null, startDate: v.startDate, endDate: v.endDate, period: v.period, renewal: v.renewal, status: v.status,
          ownerId: v.ownerId || null, notes: v.notes || null, ...(money ? { price: v.price || '0' } : {}),
        };
        const ok = await f.submit(() => api(edit ? `/licences/${edit.id}` : '/licences', { method: edit ? 'PATCH' : 'POST', body: edit ? body : { ...body, projectId: v.projectId } }), edit ? tc('saved') : tc('created'));
        if (ok) { onDone(); onClose(); }
      }}>
        <fieldset disabled={ro} style={{ display: 'grid', gap: 16, border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          {!edit && <ProjectPicker value={v.projectId} onChange={(id) => { f.set('projectId', id); f.set('ownerId', ''); }} error={f.errors.projectId} />}
          <Grid>
            <Field label={t('product')} error={f.errors.product}><input className="input" required minLength={2} value={v.product} onChange={(e) => f.set('product', e.target.value)} /></Field>
            <Field label={t('provider')} optional><input className="input" value={v.provider} onChange={(e) => f.set('provider', e.target.value)} /></Field>
          </Grid>
          <Grid>
            <Field label={t('start')}><DateInput required value={v.startDate} onChange={(e) => f.set('startDate', e.target.value)} /></Field>
            <Field label={t('end')}><DateInput required min={v.startDate} value={v.endDate} onChange={(e) => f.set('endDate', e.target.value)} /></Field>
          </Grid>
          <div className="grid-3">
            {money && <Field label={`${t('price')} (${currency})`}><MoneyInput value={v.price} currency={currency} onChange={(x) => f.set('price', x)} /></Field>}
            <Field label={t('period')}><Select value={v.period} onChange={(e) => f.set('period', e.target.value as LicencePeriod)}>{PERIODS.map((x) => <option key={x} value={x}>{tper(x)}</option>)}</Select></Field>
            <Field label={t('renewal')}><Select value={v.renewal} onChange={(e) => f.set('renewal', e.target.value as LicenceRenewal)}>{RENEWALS.map((x) => <option key={x} value={x}>{tren(x)}</option>)}</Select></Field>
          </div>
          <Grid>
            <Field label={tc('status')} hint={edit && edit.state !== edit.status ? t('stateHint', { state: ts(edit.state) }) : undefined}>
              <Select value={v.status} onChange={(e) => f.set('status', e.target.value as LicenceStatus)}>{STATUSES.map((x) => <option key={x} value={x}>{ts(x)}</option>)}</Select>
            </Field>
            <Field label={t('owner')} optional>
              <Select value={v.ownerId} onChange={(e) => f.set('ownerId', e.target.value)} disabled={!v.projectId}>
                <option value="">—</option>
                {team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </Select>
            </Field>
          </Grid>
          <Field label={t('notes')} optional><textarea className="textarea" rows={3} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
          {rule && <p style={{ margin: 0, color: 'var(--amber)', fontSize: 13.5 }}>{te(rule)}</p>}
          <FormError text={f.formError} />
        </fieldset>
      </form>
    </Drawer>
  );
}
