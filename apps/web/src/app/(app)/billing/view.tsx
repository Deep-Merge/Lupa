'use client';

import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { FilePlus2, FileCheck2, FileWarning, Files, Pencil, ReceiptText } from 'lucide-react';
import { canWrite } from '@lupa/core';
import { qs } from '@/lib/api';
import { useFmt, usePrefs } from '@/lib/providers';
import type { BillRow, BillStatus, ReceivablesData } from '@/lib/types';
import { useModuleVisibility } from '@/lib/modules';
import { useMe } from '@/components/shell';
import { BillDialog, BillForm, COLLECTION_TONE, type BillFormValue } from '@/components/bill-detail';
import { Badge, BillBadge, DataTable, ErrorState, Item, KpiCard, LoadingCards, PageHeader, Progress, Stagger, Tabs } from '@/components/ui';
import { CompanyTag } from '@/components/company';
import { InstalmentDrawer } from '@/components/forms';

type Tab = 'PLANNED' | BillStatus;
const TABS: Tab[] = ['PLANNED', 'DRAFT', 'ISSUED', 'FILED', 'OBSERVED', 'ACCEPTED', 'CANCELLED'];

export default function Billing() {
  const t = useTranslations('billing');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.billStatus');
  const tcol = useTranslations('enums.billCollection');
  const tr = useTranslations('receivables');
  const fmt = useFmt();
  const me = useMe();
  const sp = useSearchParams();
  const { currency, cutoff } = usePrefs();
  const { isVisible } = useModuleVisibility();
  const can = (a: 'payments' | 'billing' | 'receivables') => !!me && isVisible(a) && canWrite(me.user, a);
  const { data, error, mutate } = useSWR<BillRow[]>(`/bills${qs({ cutoff })}`);
  const { data: rec, mutate: mutateRec } = useSWR<ReceivablesData>(isVisible('receivables') ? `/receivables${qs({ currency, cutoff })}` : null);
  const [tab, setTab] = useState<Tab>((sp.get('tab') as Tab | null) ?? 'ISSUED');
  const [open, setOpen] = useState<string | null>(sp.get('open'));
  const [form, setForm] = useState<BillFormValue | null>(null);
  const [edit, setEdit] = useState<ReceivablesData['toBill'][number] | null>(null);

  const mine = useMemo(() => (data ?? []).filter((b) => (b.currency ?? 'COP') === currency), [data, currency]);
  const rows = useMemo(() => mine.filter((b) => b.status === tab), [mine, tab]);
  const planned = (rec?.toBill ?? []).filter((i) => !i.draftBillId);
  const live = mine.filter((b) => b.status !== 'DRAFT' && b.status !== 'CANCELLED');
  const billed = live.reduce((a, b) => a + Number(b.amount), 0);
  const incomplete = mine.filter((b) => b.status !== 'CANCELLED' && (b.supportsDone ?? 0) < (b.supportsTotal ?? 4)).length;
  const count = (s: Tab) => (s === 'PLANNED' ? planned.length : mine.filter((b) => b.status === s).length);
  const changed = () => { mutate(); mutateRec(); };

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={4} /> : (
        <Stagger style={{ display: 'grid', gap: 18 }}>
          <div className="grid-kpi">
            <Item><KpiCard main label={t('kpiBilled')} icon={ReceiptText} value={<span className="num">{fmt.compact(billed, currency)}</span>} note={t('kpiBilledNote')} /></Item>
            <Item><KpiCard label={t('kpiFiled')} icon={FileCheck2} value={<span className="num">{count('FILED')}</span>} /></Item>
            <Item><KpiCard label={t('kpiObserved')} icon={FileWarning} value={<span className="num" style={{ color: count('OBSERVED') ? 'var(--amber)' : undefined }}>{count('OBSERVED')}</span>} /></Item>
            <Item><KpiCard label={t('kpiIncomplete')} icon={Files} value={<span className="num" style={{ color: incomplete ? 'var(--berry)' : undefined }}>{incomplete}</span>} note={t('kpiIncompleteNote')} /></Item>
          </div>
          <Item>
            <div style={{ overflowX: 'auto', marginBottom: 16 }} className="thin">
              <Tabs<Tab> value={tab} onChange={setTab} tabs={TABS.map((s) => ({ value: s, label: s === 'PLANNED' ? t('planned') : ts(s), count: count(s) || undefined }))} />
            </div>
            {tab === 'PLANNED' ? (
              <DataTable rows={planned} empty={tc('empty')} search={(i) => `${i.projectName} ${i.name}`} initialSort={{ key: 'issue', dir: 1 }} cols={[
                { key: 'inst', label: t('instalment'), sort: (i) => i.name, render: (i) => <div><div style={{ fontWeight: 600 }}>{i.name}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}><CompanyTag id={i.companyId} />{i.projectName}</div></div> },
                { key: 'issue', label: t('issue'), sort: (i) => i.issueDate ?? '', render: (i) => <span className="num">{i.issueDate ? fmt.date(i.issueDate) : tc('pendingDate')}</span> },
                { key: 'due', label: t('due'), render: (i) => <span className="num">{i.dueDate ? fmt.date(i.dueDate) : tc('pendingDate')}</span> },
                { key: 'amt', label: t('value'), align: 'r', sort: (i) => Number(i.amount), render: (i) => <span className="num" style={{ fontWeight: 600 }}>{fmt.money(i.amount, currency)}</span> },
                ...(can('billing') ? [{ key: 'act', label: '', align: 'r' as const, render: (i: ReceivablesData['toBill'][number]) => (
                  <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <button className="btn btn-ghost btn-sm" aria-label={`${tc('edit')} · ${i.name}`} onClick={() => setEdit(i)}><Pencil size={14} />{tc('edit')}</button>
                    <button className="btn btn-ghost btn-sm" onClick={(e) => { e.stopPropagation(); setForm({ mode: 'new', instalment: i, project: { code: i.projectCode ?? '', companyId: i.companyId }, currency }); }}><FilePlus2 size={14} />{tr('createBill')}</button>
                  </span>
                ) }] : []),
              ]} />
            ) : (
              <DataTable<BillRow> rows={rows} onRow={(b) => setOpen(b.id)} empty={tc('empty')} search={(b) => `${b.number} ${b.projectName} ${b.clientName} ${b.filingNumber ?? ''}`} initialSort={{ key: 'due', dir: 1 }}
                cols={[
                  { key: 'num', label: t('number'), sort: (b) => b.number, render: (b) => <div><span className="num" style={{ fontWeight: 600 }}>{b.number}</span><div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{b.instalmentName}</div></div> },
                  { key: 'proj', label: tc('project'), sort: (b) => b.projectName ?? '', render: (b) => <div><div style={{ fontWeight: 500 }}>{b.projectName}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}><CompanyTag id={b.companyId} />{b.clientName}</div></div> },
                  { key: 'issue', label: t('issue'), sort: (b) => b.issueDate, hideSm: true, render: (b) => <span className="num">{fmt.date(b.issueDate)}</span> },
                  { key: 'due', label: t('due'), sort: (b) => b.dueDate ?? '', render: (b) => <span className="num" style={{ color: b.collection === 'OVERDUE' ? 'var(--berry)' : undefined }}>{fmt.date(b.dueDate)}</span> },
                  { key: 'amt', label: t('value'), align: 'r', sort: (b) => Number(b.amount), render: (b) => <span className="num" style={{ fontWeight: 600 }}>{fmt.money(b.amount, b.currency ?? currency)}</span> },
                  { key: 'bal', label: t('balance'), align: 'r', sort: (b) => Number(b.balance), render: (b) => <span className="num" style={{ color: Number(b.balance) > 0 ? 'var(--ink)' : 'var(--muted)' }}>{fmt.money(b.balance ?? 0, b.currency ?? currency)}</span> },
                  { key: 'sup', label: t('supports'), width: 110, hideSm: true, render: (b) => <div style={{ display: 'grid', gap: 4 }}><Progress value={b.supportsTotal ? ((b.supportsDone ?? 0) / b.supportsTotal) * 100 : 0} /><span className="num" style={{ fontSize: 12, color: 'var(--muted)' }}>{b.supportsDone}/{b.supportsTotal}</span></div> },
                  { key: 'filing', label: t('filingNumber'), hideSm: true, render: (b) => <span className="num">{b.filingNumber ?? '—'}</span> },
                  { key: 'st', label: tc('status'), sort: (b) => b.status, render: (b) => <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}><BillBadge status={b.status} />{b.collection && b.collection !== 'CURRENT' && <Badge value={COLLECTION_TONE[b.collection]} label={tcol(b.collection)} />}</span> },
                ]} />
            )}
          </Item>
        </Stagger>
      )}
      {can('billing') && edit && <InstalmentDrawer edit={edit} onClose={() => setEdit(null)} projectId={edit.projectId} projectName={edit.projectName} currency={currency} onDone={changed} />}
      <BillDialog id={open} onClose={() => setOpen(null)} onChanged={changed} canBill={can('billing')} canPay={can('payments')} canCollect={can('receivables')} />
      <BillForm value={form} onClose={() => setForm(null)} onDone={(b) => { changed(); setTab('DRAFT'); setOpen(b.id); }} />
    </>
  );
}

