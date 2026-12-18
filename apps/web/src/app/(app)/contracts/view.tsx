'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { Pencil, Plus } from 'lucide-react';
import { canWrite, type Currency } from '@lupa/core';
import { api } from '@/lib/api';
import { cleanMoney, useForm } from '@/lib/form';
import { todayBogota, useFmt } from '@/lib/providers';
import type { ClientRow, ContractRow, ProjectRow } from '@/lib/types';
import { useMe } from '@/components/shell';
import { MoneyInput } from '@/components/forms';
import { Badge, DataTable, Drawer, ErrorState, Field, FormError, Grid, Kv, LoadingCards, PageHeader, Progress, Segmented } from '@/components/ui';
import { Select } from '@/components/select';
import { DateInput } from '@/components/date-input';
import { CompanyTag } from '@/components/company';

const TYPES = ['SERVICES', 'CONSULTING', 'LICENSE', 'SUPPORT', 'OTHER'] as const;
const STATUSES = ['DRAFT', 'ACTIVE', 'SUSPENDED', 'CLOSED'] as const;
type Status = (typeof STATUSES)[number];

export default function Contracts() {
  const t = useTranslations('contracts');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.contractStatus');
  const tt = useTranslations('enums.contractType');
  const fmt = useFmt();
  const sp = useSearchParams();
  const me = useMe();
  const can = !!me && canWrite(me.user.role, 'contracts');
  const { data, error, mutate } = useSWR<ContractRow[]>('/contracts');
  const [form, setForm] = useState<ContractRow | 'new' | null>(null);
  const [status, setStatus] = useState<'ALL' | Status>('ALL');
  const rows = useMemo(() => (data ?? []).filter((c) => status === 'ALL' || c.status === status), [data, status]);
  const openId = sp.get('open');
  const open = data?.find((c) => c.id === openId) ?? null;
  const setOpen = (id: string | null) => history.replaceState(null, '', id ? `/contracts?open=${id}` : '/contracts'); // instant: no server round trip

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={can && <button className="btn btn-primary" onClick={() => setForm('new')}><Plus size={16} />{t('new')}</button>} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={3} /> : (
        <DataTable rows={rows} onRow={(c) => setOpen(c.id)} search={(c) => `${c.code} ${c.name} ${c.clientName}`} initialSort={{ key: 'start', dir: -1 }}
          toolbar={<Segmented<'ALL' | Status> size="sm" label={tc('status')} value={status} onChange={setStatus}
            options={[{ value: 'ALL', label: tc('all'), count: data.length }, ...STATUSES.map((s) => ({ value: s, label: ts(s), count: data.filter((c) => c.status === s).length }))]} />}
          cols={[
            { key: 'name', label: tc('contract'), sort: (c) => c.name, render: (c) => <div><div style={{ fontWeight: 600 }}>{c.name}</div><div className="num" style={{ fontSize: 12.5, color: 'var(--muted)' }}><CompanyTag id={c.companyId} />{c.code} · {c.clientName}</div></div> },
            { key: 'type', label: t('type'), render: (c) => tt(c.type as 'OTHER') },
            { key: 'start', label: t('start'), sort: (c) => c.startDate, render: (c) => <span className="num">{fmt.date(c.startDate)}</span> },
            { key: 'amount', label: tc('amount'), align: 'r', sort: (c) => Number(c.amount), render: (c) => <span className="num" style={{ fontWeight: 600 }}>{fmt.money(c.amount, c.currency)}</span> },
            { key: 'alloc', label: t('allocated'), width: 170, sort: (c) => Number(c.allocated) / Number(c.amount), render: (c) => {
              const pct = Number(c.amount) > 0 ? (Number(c.allocated) / Number(c.amount)) * 100 : 0;
              return <div style={{ display: 'grid', gap: 5 }}><Progress value={pct} /><span className="num" style={{ fontSize: 12, color: 'var(--muted)' }}>{t('available')}: {fmt.compact(c.available, c.currency)}</span></div>;
            } },
            { key: 'status', label: tc('status'), sort: (c) => c.status, render: (c) => <Badge value={c.status === 'ACTIVE' ? 'teal' : c.status === 'SUSPENDED' ? 'amber' : 'plain'} label={ts(c.status as Status)} /> },
          ]} />
      )}

      <Drawer open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''} sub={open ? `${open.code} · ${open.clientName}` : undefined}
        footer={can && open ? <button className="btn btn-ghost" onClick={() => setForm(open)}><Pencil size={15} />{tc('edit')}</button> : undefined}>
        {open && <ContractDetail c={open} />}
      </Drawer>
      <ContractForm value={form} onClose={() => setForm(null)} onDone={(id) => { mutate(); setOpen(id); }} />
    </>
  );
}

function ContractDetail({ c }: { c: ContractRow }) {
  const t = useTranslations('contracts');
  const tc = useTranslations('common');
  const tn = useTranslations('nav');
  const ts = useTranslations('enums.contractStatus');
  const tt = useTranslations('enums.contractType');
  const fmt = useFmt();
  const { data } = useSWR<ContractRow & { projects: ProjectRow[] }>(`/contracts/${c.id}`);
  const pct = Number(c.amount) > 0 ? (Number(c.allocated) / Number(c.amount)) * 100 : 0;
  return (
    <div style={{ display: 'grid', gap: 22 }}>
      <div>
        <div className="serif num" style={{ fontSize: 32, lineHeight: 1.1 }}>{fmt.money(c.amount, c.currency)}</div>
        <div style={{ margin: '14px 0 8px' }}><Progress value={pct} /></div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'var(--muted)' }}>
          <span>{t('allocated')}: <b className="num" style={{ color: 'var(--ink)' }}>{fmt.money(c.allocated, c.currency)}</b></span>
          <span>{t('available')}: <b className="num" style={{ color: 'var(--ink)' }}>{fmt.money(c.available, c.currency)}</b></span>
        </div>
        <p className="hint" style={{ marginTop: 10 }}>{t('allocationHint')}</p>
      </div>
      <div>
        <Kv k={tc('status')} v={ts(c.status as Status)} />
        <Kv k={t('type')} v={tt(c.type as 'OTHER')} />
        <Kv k={tc('currency')} v={c.currency} />
        <Kv k={t('start')} v={fmt.date(c.startDate)} />
        <Kv k={t('end')} v={fmt.date(c.endDate)} />
        <Kv k={t('supervisor')} v={c.supervisor ?? '—'} />
      </div>
      {c.notes && <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14, whiteSpace: 'pre-wrap' }}>{c.notes}</p>}
      <div>
        <div className="card-t" style={{ marginBottom: 6 }}>{tn('projects')}</div>
        {data?.projects.map((p) => (
          <Link key={p.id} href={`/projects/${p.id}`} className="plain ver-row">
            <span style={{ flex: 1, minWidth: 0 }}><b>{p.name}</b> <span className="num" style={{ color: 'var(--muted)' }}>{p.code}</span></span>
            <span className="num" style={{ fontWeight: 600 }}>{fmt.money(p.amount, c.currency)}</span>
          </Link>
        ))}
        {data && data.projects.length === 0 && <p className="sub">{tc('empty')}</p>}
      </div>
    </div>
  );
}

function ContractForm({ value, onClose, onDone }: { value: ContractRow | 'new' | null; onClose(): void; onDone(id: string): void }) {
  const t = useTranslations('contracts');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.contractStatus');
  const tt = useTranslations('enums.contractType');
  const tcur = useTranslations('enums.currency');
  const edit = value && value !== 'new' ? value : null;
  const { data: clients } = useSWR<ClientRow[]>(value ? '/clients' : null);
  const blank = () => ({
    clientId: edit?.clientId ?? '', code: edit?.code ?? '', name: edit?.name ?? '', type: (edit?.type ?? 'SERVICES') as (typeof TYPES)[number], currency: (edit?.currency ?? 'COP') as Currency,
    amount: edit ? edit.amount.replace(/\.00$/, '') : '', startDate: edit?.startDate ?? todayBogota(), endDate: edit?.endDate ?? '', status: (edit?.status ?? 'ACTIVE') as Status, supervisor: edit?.supervisor ?? '', notes: edit?.notes ?? '',
  });
  const f = useForm(blank());
  useEffect(() => { if (value) f.setValues(blank()); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  return (
    <Drawer open={!!value} onClose={onClose} title={edit ? t('edit') : t('new')} width={560}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="ctr" className="btn btn-primary" disabled={f.busy}>{f.busy ? tc('saving') : tc('save')}</button></>}>
      <form id="ctr" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const body = { ...v, amount: cleanMoney(v.amount, v.currency), endDate: v.endDate || null, supervisor: v.supervisor || null, notes: v.notes || null };
        const r = await f.submit(() => api<{ id: string }>(edit ? `/contracts/${edit.id}` : '/contracts', { method: edit ? 'PATCH' : 'POST', body }), edit ? tc('saved') : tc('created'));
        if (r) { onClose(); onDone(edit?.id ?? (r as { id: string }).id); }
      }}>
        <Field label={tc('client')} error={f.errors.clientId}>
          <Select required value={v.clientId} onChange={(e) => f.set('clientId', e.target.value)}>
            <option value="" disabled>—</option>{clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Grid>
          <Field label={tc('code')} error={f.errors.code}><input className="input" required value={v.code} onChange={(e) => f.set('code', e.target.value.toUpperCase())} placeholder="CT-2026-01" /></Field>
          <Field label={t('type')}><Select value={v.type} onChange={(e) => f.set('type', e.target.value as (typeof TYPES)[number])}>{TYPES.map((x) => <option key={x} value={x}>{tt(x)}</option>)}</Select></Field>
        </Grid>
        <Field label={tc('name')} error={f.errors.name}><input className="input" required value={v.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Grid>
          <Field label={tc('currency')}><Select value={v.currency} onChange={(e) => f.set('currency', e.target.value as Currency)}>{(['COP', 'USD'] as const).map((x) => <option key={x} value={x}>{tcur(x)}</option>)}</Select></Field>
          <Field label={tc('amount')} error={f.errors.amount}><MoneyInput currency={v.currency} value={v.amount} onChange={(x) => f.set('amount', x)} /></Field>
        </Grid>
        <Grid>
          <Field label={t('start')} error={f.errors.startDate}><DateInput required value={v.startDate} onChange={(e) => f.set('startDate', e.target.value)} /></Field>
          <Field label={t('end')} optional error={f.errors.endDate}><DateInput value={v.endDate} onChange={(e) => f.set('endDate', e.target.value)} /></Field>
        </Grid>
        <Grid>
          <Field label={tc('status')}><Select value={v.status} onChange={(e) => f.set('status', e.target.value as Status)}>{STATUSES.map((x) => <option key={x} value={x}>{ts(x)}</option>)}</Select></Field>
          <Field label={t('supervisor')} optional><input className="input" value={v.supervisor} onChange={(e) => f.set('supervisor', e.target.value)} /></Field>
        </Grid>
        <Field label={tc('notes')} optional><textarea className="textarea" rows={3} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}
