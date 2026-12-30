'use client';

import { useMemo, useState } from 'react';
import { ModuleLink } from '@/components/module-link';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { Banknote, CheckCheck, Landmark, Plus, Scale } from 'lucide-react';
import { canWrite, effective } from '@lupa/core';
import { useFmt, usePrefs } from '@/lib/providers';
import type { PaymentRow, PaymentStatus } from '@/lib/types';
import { useModuleVisibility } from '@/lib/modules';
import { useMe } from '@/components/shell';
import { PaymentDrawer } from '@/components/forms';
import { PaymentActions } from '@/components/payment-actions';
import { BillDialog } from '@/components/bill-detail';
import { DataTable, ErrorState, Item, KpiCard, LoadingCards, PageHeader, PaymentBadge, Stagger, Tabs } from '@/components/ui';
import { CompanyTag } from '@/components/company';

const TABS: ('ALL' | PaymentStatus)[] = ['ALL', 'RECORDED', 'CONFIRMED', 'RECONCILED', 'REVERSED'];

export default function Payments() {
  const t = useTranslations('payments');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.paymentStatus');
  const tm = useTranslations('enums.method');
  const fmt = useFmt();
  const { currency, cutoff } = usePrefs();
  const me = useMe();
  const { isVisible } = useModuleVisibility();
  const can = (a: 'payments' | 'billing' | 'receivables') => !!me && isVisible(a) && canWrite(me.user, a);
  const { data, error, mutate } = useSWR<PaymentRow[]>('/payments?direction=IN');
  const [status, setStatus] = useState<'ALL' | PaymentStatus>('ALL');
  const [adding, setAdding] = useState(false);
  const [bill, setBill] = useState<string | null>(null);
  const mine = useMemo(() => (data ?? []).filter((p) => (p.currency ?? 'COP') === currency), [data, currency]);
  const rows = useMemo(() => mine.filter((p) => status === 'ALL' || p.status === status), [mine, status]);
  // Only effective payments at the cut-off count: confirmed or reconciled, a reversal from its date.
  const eff = mine.filter((p) => effective(p, cutoff));
  const received = eff.reduce((a, p) => a + Number(p.amount), 0);
  const withheld = eff.reduce((a, p) => a + Number(p.withholding), 0);
  const toRec = mine.filter((p) => p.status === 'CONFIRMED');
  const m = (v: string | number | undefined, p: PaymentRow) => (Number(v ?? 0) > 0 ? fmt.money(v ?? 0, p.currency ?? currency) : '—');
  const struck = (p: PaymentRow) => (p.status === 'REVERSED' ? { textDecoration: 'line-through', color: 'var(--muted)' } : undefined);

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={can('payments') && <button className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={16} />{t('new')}</button>} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={4} /> : (
        <Stagger style={{ display: 'grid', gap: 18 }}>
          <div className="grid-kpi">
            <Item><KpiCard main label={t('kpiReceived')} icon={Landmark} value={<span className="num">{fmt.compact(received, currency)}</span>} /></Item>
            <Item><KpiCard label={t('kpiWithholdings')} icon={Scale} value={<span className="num">{fmt.compact(withheld, currency)}</span>} note={t('kpiWithholdingsNote')} /></Item>
            <Item><KpiCard label={t('kpiApplied')} icon={Banknote} value={<span className="num">{fmt.compact(received + withheld, currency)}</span>} note={t('kpiAppliedNote')} /></Item>
            <Item><KpiCard label={t('kpiToReconcile')} icon={CheckCheck} value={<span className="num">{fmt.compact(toRec.reduce((a, p) => a + Number(p.amount), 0), currency)}</span>} note={t('kpiToReconcileNote', { n: toRec.length })} /></Item>
          </div>
          <Item>
            <div style={{ overflowX: 'auto', marginBottom: 16 }} className="thin">
              <Tabs<'ALL' | PaymentStatus> value={status} onChange={setStatus} tabs={TABS.map((s) => ({ value: s, label: s === 'ALL' ? tc('all') : ts(s), count: (s === 'ALL' ? mine.length : mine.filter((p) => p.status === s).length) || undefined }))} />
            </div>
            <DataTable rows={rows} empty={tc('empty')} search={(p) => `${p.reference} ${p.projectName} ${p.clientName} ${p.billNumber ?? ''} ${p.instalmentName ?? ''}`} initialSort={{ key: 'date', dir: -1 }}
              onRow={isVisible('billing') ? (row) => row.billId && setBill(row.billId) : undefined}
              cols={[
                { key: 'date', label: tc('date'), sort: (p) => p.date, render: (p) => <span className="num">{fmt.date(p.date)}</span> },
                { key: 'proj', label: tc('project'), sort: (p) => p.projectName ?? '', render: (p) => <div><ModuleLink className="link-teal" href={`/projects/${p.projectId}?tab=finance`} onClick={(e) => e.stopPropagation()}>{p.projectName}</ModuleLink><div style={{ fontSize: 12.5, color: 'var(--muted)' }}><CompanyTag id={p.companyId} />{p.billNumber ?? p.instalmentName ?? '—'}</div></div> },
                { key: 'ref', label: t('reference'), render: (p) => <div><span className="num">{p.reference}</span>{p.method && <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{tm.has(p.method as 'Cheque') ? tm(p.method as 'Cheque') : p.method}</div>}</div> },
                { key: 'amt', label: t('amountReceived'), align: 'r', sort: (p) => Number(p.amount), render: (p) => <span className="num" style={{ fontWeight: 600, ...struck(p) }}>{fmt.money(p.amount, p.currency ?? currency)}</span> },
                { key: 'rf', label: t('retefuente'), align: 'r', hideSm: true, render: (p) => <span className="num" style={{ color: 'var(--muted)' }}>{m(p.retefuente, p)}</span> },
                { key: 'ri', label: t('reteica'), align: 'r', hideSm: true, render: (p) => <span className="num" style={{ color: 'var(--muted)' }}>{m(p.reteica, p)}</span> },
                { key: 'rv', label: t('reteiva'), align: 'r', hideSm: true, render: (p) => <span className="num" style={{ color: 'var(--muted)' }}>{m(p.reteiva, p)}</span> },
                { key: 'gross', label: t('gross'), align: 'r', sort: (p) => Number(p.amount) + Number(p.withholding), render: (p) => <span className="num" style={{ fontWeight: 650, ...struck(p) }}>{fmt.money(Number(p.amount) + Number(p.withholding), p.currency ?? currency)}</span> },
                { key: 'st', label: tc('status'), sort: (p) => p.status, render: (p) => <div><PaymentBadge status={p.status} />{p.reversalReason && <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4, maxWidth: 220 }}>{t('reversedBy', { reason: p.reversalReason })}{p.reversalDate ? ` · ${fmt.date(p.reversalDate)}` : ''}</div>}</div> },
                ...(can('payments') ? [{ key: 'act', label: '', align: 'r' as const, render: (p: PaymentRow) => <PaymentActions p={p} onDone={() => mutate()} /> }] : []),
              ]} />
          </Item>
        </Stagger>
      )}
      <PaymentDrawer open={adding} onClose={() => setAdding(false)} onDone={() => mutate()} />
      <BillDialog id={bill} onClose={() => setBill(null)} onChanged={() => mutate()} canBill={can('billing')} canPay={can('payments')} canCollect={can('receivables')} />
    </>
  );
}
