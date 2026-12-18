'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { CalendarRange, FileSignature, FolderKanban, FolderPlus, Lock, Pencil, Plus, Scale, Wallet } from 'lucide-react';
import { AMENDMENT_TYPES, canWrite, type AmendmentType, type Currency } from '@lupa/core';
import { api } from '@/lib/api';
import { cleanMoney, useForm } from '@/lib/form';
import { todayBogota, useFmt } from '@/lib/providers';
import type { AmendmentRow, ClientRow, ContractRow, ContractStatus, ProjectRow } from '@/lib/types';
import { useMe } from '@/components/shell';
import { MoneyInput } from '@/components/forms';
import { Badge, DataTable, Drawer, ErrorState, Field, FormError, Grid, Item, KpiCard, Kv, LoadingCards, PageHeader, Progress, Segmented, Stagger } from '@/components/ui';
import { Select } from '@/components/select';
import { DateInput } from '@/components/date-input';
import { CompanyTag } from '@/components/company';

const TYPES = ['SERVICES', 'CONSULTING', 'LICENSE', 'SUPPLY', 'SUPPORT', 'OTHER'] as const;
const STATUSES = ['DRAFT', 'ACTIVE', 'SUSPENDED', 'LIQUIDATED'] as const satisfies readonly ContractStatus[];
const TONE: Record<ContractStatus, string> = { DRAFT: 'plain', ACTIVE: 'teal', SUSPENDED: 'amber', LIQUIDATED: 'plain' };
const addDays = (d: string, n: number) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

export default function Contracts() {
  const t = useTranslations('contracts');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.contractStatus');
  const tt = useTranslations('enums.contractType');
  const fmt = useFmt();
  const sp = useSearchParams();
  const me = useMe();
  const can = !!me && canWrite(me.user.role, 'contracts');
  const canProject = !!me && canWrite(me.user.role, 'projects');
  const { data, error, mutate } = useSWR<ContractRow[]>('/contracts');
  const [form, setForm] = useState<ContractRow | 'new' | null>(null);
  const [amend, setAmend] = useState<ContractRow | null>(null);
  const [status, setStatus] = useState<'ALL' | ContractStatus>('ALL');
  const [currency, setCurrency] = useState<Currency>('COP');
  const rows = useMemo(() => (data ?? []).filter((c) => status === 'ALL' || c.status === status), [data, status]);
  const openId = sp.get('open');
  const open = data?.find((c) => c.id === openId) ?? null;
  const setOpen = (id: string | null) => history.replaceState(null, '', id ? `/contracts?open=${id}` : '/contracts'); // instant: no server round trip

  const today = todayBogota();
  const k = useMemo(() => {
    const live = (data ?? []).filter((c) => c.status === 'ACTIVE' || c.status === 'SUSPENDED');
    const mine = live.filter((c) => c.currency === currency);
    return {
      active: (data ?? []).filter((c) => c.status === 'ACTIVE').length,
      value: mine.reduce((a, c) => a + Number(c.amount), 0),
      available: mine.reduce((a, c) => a + Math.max(0, Number(c.available)), 0),
      ending: live.filter((c) => c.endDate && c.endDate >= today && c.endDate <= addDays(today, 60)).length,
    };
  }, [data, currency, today]);
  const hasUsd = !!data?.some((c) => c.currency === 'USD');

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={can && <button className="btn btn-primary" onClick={() => setForm('new')}><Plus size={16} />{t('new')}</button>} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={3} /> : (
        <Stagger style={{ display: 'grid', gap: 18 }}>
          <div className="grid-kpi">
            <Item><KpiCard main label={t('kpiActive')} icon={FileSignature} value={<span className="num">{k.active}</span>} note={`${data.length} ${t('title').toLowerCase()}`} /></Item>
            <Item><KpiCard label={t('kpiValue')} icon={Scale} value={<span className="num">{fmt.compact(k.value, currency)}</span>}
              note={hasUsd ? <Segmented<Currency> size="sm" value={currency} onChange={setCurrency} options={[{ value: 'COP', label: 'COP' }, { value: 'USD', label: 'USD' }]} /> : undefined} /></Item>
            <Item><KpiCard label={t('kpiAvailable')} icon={Wallet} value={<span className="num">{fmt.compact(k.available, currency)}</span>} /></Item>
            <Item><KpiCard label={t('kpiEnding')} icon={CalendarRange} value={<span className="num" style={{ color: k.ending ? 'var(--amber)' : undefined }}>{k.ending}</span>} /></Item>
          </div>
          <Item>
            <DataTable rows={rows} onRow={(c) => setOpen(c.id)} search={(c) => `${c.code} ${c.name} ${c.clientName} ${c.secopRef ?? ''}`} initialSort={{ key: 'start', dir: -1 }}
              toolbar={<Segmented<'ALL' | ContractStatus> size="sm" label={tc('status')} value={status} onChange={setStatus}
                options={[{ value: 'ALL', label: tc('all'), count: data.length }, ...STATUSES.map((s) => ({ value: s, label: ts(s), count: data.filter((c) => c.status === s).length }))]} />}
              cols={[
                { key: 'name', label: tc('contract'), sort: (c) => c.name, render: (c) => <div><div style={{ fontWeight: 600 }}>{c.name}</div><div className="num" style={{ fontSize: 12.5, color: 'var(--muted)' }}><CompanyTag id={c.companyId} />{c.code} · {c.clientName}</div></div> },
                { key: 'type', label: t('type'), hideSm: true, render: (c) => tt(c.type as 'OTHER') },
                { key: 'start', label: t('start'), sort: (c) => c.startDate, render: (c) => <span className="num">{fmt.date(c.startDate)}</span> },
                { key: 'amount', label: tc('amount'), align: 'r', sort: (c) => Number(c.amount), render: (c) => (
                  <div><span className="num" style={{ fontWeight: 600 }}>{fmt.money(c.amount, c.currency)}</span>
                    {!!c.amendments && <div className="num" style={{ fontSize: 11.5, color: 'var(--muted)' }}>{t('amendments')}: {c.amendments}</div>}</div>
                ) },
                { key: 'alloc', label: t('allocated'), width: 170, hideSm: true, sort: (c) => Number(c.allocated) / Number(c.amount), render: (c) => {
                  const pct = Number(c.amount) > 0 ? (Number(c.allocated) / Number(c.amount)) * 100 : 0;
                  return <div style={{ display: 'grid', gap: 5 }}><Progress value={pct} /><span className="num" style={{ fontSize: 12, color: 'var(--muted)' }}>{t('available')}: {fmt.compact(c.available, c.currency)}</span></div>;
                } },
                { key: 'status', label: tc('status'), sort: (c) => c.status, render: (c) => <Badge value={TONE[c.status]} label={ts(c.status)} /> },
              ]} />
          </Item>
        </Stagger>
      )}

      <Drawer open={!!open} onClose={() => setOpen(null)} width={700} title={open?.name ?? ''} sub={open ? `${open.code} · ${open.clientName}` : undefined}
        footer={open ? <>
          <Link className="btn btn-ghost" href={`/projects?contract=${open.id}`} style={{ marginRight: 'auto' }}><FolderKanban size={15} />{t('viewProjects')}</Link>
          {can && <button className="btn btn-ghost" onClick={() => setForm(open)}><Pencil size={15} />{tc('edit')}</button>}
          {can && (open.status === 'ACTIVE' || open.status === 'SUSPENDED') && <button className="btn btn-ghost" onClick={() => setAmend(open)}><Plus size={15} />{t('newAmendment')}</button>}
          {canProject && open.status !== 'LIQUIDATED' && Number(open.available) > 0 && <Link className="btn btn-primary" href={`/projects?newFor=${open.id}`}><FolderPlus size={15} />{t('linkedProject')}</Link>}
        </> : undefined}>
        {open && <ContractDetail c={open} />}
      </Drawer>
      <ContractForm value={form} onClose={() => setForm(null)} onDone={(id) => { mutate(); setOpen(id); }} />
      <AmendmentForm contract={amend} onClose={() => setAmend(null)} onDone={() => mutate()} />
    </>
  );
}

function ContractDetail({ c }: { c: ContractRow }) {
  const t = useTranslations('contracts');
  const tc = useTranslations('common');
  const tn = useTranslations('nav');
  const ts = useTranslations('enums.contractStatus');
  const tt = useTranslations('enums.contractType');
  const ta = useTranslations('enums.amendmentType');
  const fmt = useFmt();
  const { data } = useSWR<ContractRow & { projects: ProjectRow[] }>(`/contracts/${c.id}`);
  const { data: hist } = useSWR<AmendmentRow[]>(`/contracts/${c.id}/amendments`);
  const pct = Number(c.amount) > 0 ? (Number(c.allocated) / Number(c.amount)) * 100 : 0;
  const changed = c.baseAmount && c.baseAmount !== c.amount;
  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
          <div className="serif num" style={{ fontSize: 32, lineHeight: 1.1 }}>{fmt.money(c.amount, c.currency)}</div>
          {changed && <span className="num sub">{t('signed')}: {fmt.money(c.baseAmount, c.currency)}</span>}
        </div>
        <div style={{ margin: '14px 0 8px' }}><Progress value={pct} /></div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'var(--muted)' }}>
          <span>{t('allocated')}: <b className="num" style={{ color: 'var(--ink)' }}>{fmt.money(c.allocated, c.currency)}</b></span>
          <span>{t('available')}: <b className="num" style={{ color: 'var(--ink)' }}>{fmt.money(c.available, c.currency)}</b></span>
        </div>
        <p className="hint" style={{ marginTop: 10 }}>{t('allocationHint')}</p>
      </div>
      <div className="grid-2e">
        <div>
          <Kv k={tc('status')} v={<Badge value={TONE[c.status]} label={ts(c.status)} />} />
          <Kv k={t('type')} v={tt(c.type as 'OTHER')} />
          <Kv k={tc('currency')} v={c.currency} />
          <Kv k={t('start')} v={fmt.date(c.startDate)} />
          <Kv k={t('end')} v={fmt.date(c.endDate)} />
          <Kv k={t('supervisor')} v={c.supervisor ?? '—'} />
        </div>
        <div>
          <Kv k={t('secopRef')} v={<span className="num">{c.secopRef ?? '—'}</span>} />
          <Kv k={t('cdp')} v={<span className="num">{c.cdp ?? '—'}</span>} />
          <Kv k={t('rp')} v={<span className="num">{c.rp ?? '—'}</span>} />
          {c.quoteId && <Kv k={t('origin')} v={<Link className="link-quiet" href={`/quotes?open=${c.quoteId}`}>{tn('quotes')} →</Link>} />}
        </div>
      </div>
      {c.notes && <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14, whiteSpace: 'pre-wrap' }}>{c.notes}</p>}

      <div>
        <div className="card-t" style={{ marginBottom: 12 }}>{t('history')}</div>
        <div className="timeline">
          <div className="tl-row">
            <div className="tl-rail"><i />{(hist?.length ?? 0) > 0 && <span />}</div>
            <div className="tl-body">
              <div style={{ fontWeight: 600 }}>{t('signed')} · <span className="num">{fmt.money(c.baseAmount ?? c.amount, c.currency)}</span></div>
              <div className="num sub" style={{ fontSize: 12.5 }}>{fmt.date(c.startDate, 'long')}</div>
            </div>
          </div>
          {hist?.map((a, i) => (
            <div key={a.id} className="tl-row">
              <div className="tl-rail"><i className={a.type === 'REDUCTION' ? 'red' : a.type === 'EXTENSION' ? 'amber' : ''} />{i < hist.length - 1 && <span />}</div>
              <div className="tl-body">
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <b>{a.reference}</b><Badge value={a.type === 'REDUCTION' ? 'berry' : a.type === 'EXTENSION' ? 'amber' : 'teal'} label={ta(a.type)} />
                  <span className="num sub" style={{ fontSize: 12.5 }}>{fmt.date(a.effectiveDate, 'long')}</span>
                </div>
                <div className="num" style={{ fontSize: 13.5, marginTop: 4 }}>
                  {a.type === 'EXTENSION'
                    ? <>{t('end')}: {fmt.date(a.previousEndDate)} → <b>{fmt.date(a.newEndDate)}</b></>
                    : <>{a.type === 'ADDITION' ? '+' : '−'} {fmt.money(a.amount, c.currency)} · {fmt.money(a.previousValue, c.currency)} → <b>{fmt.money(a.newValue, c.currency)}</b></>}
                </div>
                <div className="sub" style={{ fontSize: 12.5, marginTop: 3 }}>{a.reason}{a.projectName ? ` · ${a.projectName}` : ''} · {t('evidence')}: {a.evidence}</div>
              </div>
            </div>
          ))}
        </div>
        {hist && hist.length === 0 && <p className="sub" style={{ margin: '0 0 0 30px' }}>{t('noAmendments')}</p>}
      </div>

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
  // A contract in force changes value and end date only through an amendment.
  const locked = !!edit && edit.status !== 'DRAFT';
  const { data: clients } = useSWR<ClientRow[]>(value ? '/clients' : null);
  const blank = () => ({
    clientId: edit?.clientId ?? '', code: edit?.code ?? '', name: edit?.name ?? '', type: (edit?.type ?? 'SERVICES') as (typeof TYPES)[number], currency: (edit?.currency ?? 'COP') as Currency,
    amount: edit ? edit.amount.replace(/\.00$/, '') : '', startDate: edit?.startDate ?? todayBogota(), endDate: edit?.endDate ?? '', status: (edit?.status ?? 'DRAFT') as ContractStatus,
    supervisor: edit?.supervisor ?? '', notes: edit?.notes ?? '', secopRef: edit?.secopRef ?? '', cdp: edit?.cdp ?? '', rp: edit?.rp ?? '',
  });
  const f = useForm(blank());
  useEffect(() => { if (value) f.setValues(blank()); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  const client = clients?.find((c) => c.id === v.clientId);
  const isPublic = client?.type === 'PUBLIC' || !!v.secopRef || !!v.cdp || !!v.rp;
  return (
    <Drawer open={!!value} onClose={onClose} title={edit ? t('edit') : t('new')} width={600}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="ctr" className="btn btn-primary" disabled={f.busy}>{f.busy ? tc('saving') : tc('save')}</button></>}>
      <form id="ctr" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const { amount, endDate, ...rest } = v;
        const body = {
          ...rest, ...(locked ? {} : { amount: cleanMoney(amount, v.currency), endDate: endDate || null }),
          supervisor: v.supervisor || null, notes: v.notes || null, secopRef: v.secopRef || null, cdp: v.cdp || null, rp: v.rp || null,
        };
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
          <Field label={tc('currency')}><Select value={v.currency} disabled={locked} onChange={(e) => f.set('currency', e.target.value as Currency)}>{(['COP', 'USD'] as const).map((x) => <option key={x} value={x}>{tcur(x)}</option>)}</Select></Field>
          <Field label={tc('amount')} error={f.errors.amount}>
            {locked ? <div className="input num" style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--muted)' }}><Lock size={13} />{v.amount}</div>
              : <MoneyInput currency={v.currency} value={v.amount} onChange={(x) => f.set('amount', x)} />}
          </Field>
        </Grid>
        <Grid>
          <Field label={t('start')} error={f.errors.startDate}><DateInput required value={v.startDate} onChange={(e) => f.set('startDate', e.target.value)} /></Field>
          <Field label={t('end')} optional error={f.errors.endDate}><DateInput disabled={locked} value={v.endDate} onChange={(e) => f.set('endDate', e.target.value)} /></Field>
        </Grid>
        {locked && <p className="hint" style={{ margin: '-6px 0 0', display: 'flex', gap: 6, alignItems: 'center' }}><Lock size={12} />{t('lockedValue')}</p>}
        <Grid>
          <Field label={tc('status')}><Select value={v.status} onChange={(e) => f.set('status', e.target.value as ContractStatus)}>{STATUSES.map((x) => <option key={x} value={x}>{ts(x)}</option>)}</Select></Field>
          <Field label={t('supervisor')} optional><input className="input" value={v.supervisor} onChange={(e) => f.set('supervisor', e.target.value)} /></Field>
        </Grid>
        {isPublic && (
          <fieldset style={{ border: '1px solid var(--line)', borderRadius: 12, padding: '14px 16px 16px', margin: 0, display: 'grid', gap: 14 }}>
            <legend className="card-t" style={{ padding: '0 6px' }}>{t('publicData')}</legend>
            <Field label={t('secopRef')} optional><input className="input num" value={v.secopRef} onChange={(e) => f.set('secopRef', e.target.value)} placeholder="CO1.PCCNTR.1234567" /></Field>
            <Grid>
              <Field label={t('cdp')} optional><input className="input num" value={v.cdp} onChange={(e) => f.set('cdp', e.target.value)} /></Field>
              <Field label={t('rp')} optional><input className="input num" value={v.rp} onChange={(e) => f.set('rp', e.target.value)} /></Field>
            </Grid>
          </fieldset>
        )}
        <Field label={tc('notes')} optional><textarea className="textarea" rows={3} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}

function AmendmentForm({ contract, onClose, onDone }: { contract: ContractRow | null; onClose(): void; onDone(): void }) {
  const t = useTranslations('contracts');
  const tc = useTranslations('common');
  const ta = useTranslations('enums.amendmentType');
  const fmt = useFmt();
  const { data } = useSWR<ContractRow & { projects: ProjectRow[] }>(contract ? `/contracts/${contract.id}` : null);
  const blank = () => ({ type: 'ADDITION' as AmendmentType, reference: '', amount: '', projectId: '', effectiveDate: todayBogota(), newEndDate: '', reason: '', evidence: '' });
  const f = useForm(blank());
  useEffect(() => { if (contract) f.setValues(blank()); }, [contract]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  const cur = contract?.currency ?? 'COP';
  const ext = v.type === 'EXTENSION';
  const delta = ext ? 0 : (v.type === 'ADDITION' ? 1 : -1) * Number(cleanMoney(v.amount || '0', cur));
  return (
    <Drawer open={!!contract} onClose={onClose} title={t('newAmendment')} sub={contract ? `${contract.code} · ${contract.name}` : undefined} width={580}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="amd" className="btn btn-primary" disabled={f.busy}>{f.busy ? tc('saving') : tc('save')}</button></>}>
      {contract && (
        <form id="amd" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
          e.preventDefault();
          const body = {
            type: v.type, reference: v.reference, effectiveDate: v.effectiveDate, reason: v.reason, evidence: v.evidence,
            ...(ext ? { newEndDate: v.newEndDate || null } : { amount: cleanMoney(v.amount, cur), projectId: v.projectId || null }),
          };
          const r = await f.submit(() => api(`/contracts/${contract.id}/amendments`, { method: 'POST', body }), tc('saved'));
          if (r) { onDone(); onClose(); }
        }}>
          <Field label={t('amendType')}>
            <Segmented<AmendmentType> slide={false} value={v.type} onChange={(x) => f.set('type', x)} options={AMENDMENT_TYPES.map((x) => ({ value: x, label: ta(x) }))} />
          </Field>
          <Grid>
            <Field label={t('amendRef')} hint={t('amendRefHint')} error={f.errors.reference}><input className="input" required autoFocus value={v.reference} onChange={(e) => f.set('reference', e.target.value.toUpperCase())} /></Field>
            <Field label={t('effective')} error={f.errors.effectiveDate}><DateInput required max={todayBogota()} value={v.effectiveDate} onChange={(e) => f.set('effectiveDate', e.target.value)} /></Field>
          </Grid>
          {ext ? (
            <Field label={t('newEnd')} hint={`${t('end')}: ${fmt.date(contract.endDate, 'long')}`} error={f.errors.newEndDate}>
              <DateInput required min={contract.endDate ?? undefined} value={v.newEndDate} onChange={(e) => f.set('newEndDate', e.target.value)} />
            </Field>
          ) : (
            <>
              <Grid>
                <Field label={tc('amount')} error={f.errors.amount}><MoneyInput currency={cur} value={v.amount} onChange={(x) => f.set('amount', x)} /></Field>
                <Field label={t('amendProject')} optional hint={t('amendProjectHint')}>
                  <Select value={v.projectId} onChange={(e) => f.set('projectId', e.target.value)}>
                    <option value="">—</option>{data?.projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
                  </Select>
                </Field>
              </Grid>
              <div className="ql-total" style={{ justifySelf: 'stretch' }}>
                <div><span>{t('previous')}</span><b>{fmt.money(contract.amount, cur)}</b></div>
                <div className="grand"><span>{t('after')}</span><b>{fmt.money(Number(contract.amount) + delta, cur)}</b></div>
              </div>
            </>
          )}
          <Field label={t('reason')} error={f.errors.reason}><textarea className="textarea" rows={2} required minLength={5} value={v.reason} onChange={(e) => f.set('reason', e.target.value)} /></Field>
          <Field label={t('evidence')} hint={t('evidenceHint')} error={f.errors.evidence}><input className="input" required minLength={3} value={v.evidence} onChange={(e) => f.set('evidence', e.target.value)} /></Field>
          <FormError text={f.formError} />
        </form>
      )}
    </Drawer>
  );
}
