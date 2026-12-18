'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import { canWrite } from '@lupa/core';
import { useFmt, usePrefs } from '@/lib/providers';
import type { PaymentRow, PaymentStatus } from '@/lib/types';
import { useMe } from '@/components/shell';
import { PaymentDrawer } from '@/components/forms';
import { PaymentActions } from '@/components/payment-actions';
import { DataTable, ErrorState, LoadingCards, PageHeader, PaymentBadge, Segmented } from '@/components/ui';
import { CompanyTag } from '@/components/company';

export default function Payments() {
  const t = useTranslations('payments');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.paymentStatus');
  const tm = useTranslations('enums.method');
  const fmt = useFmt();
  const { currency } = usePrefs();
  const me = useMe();
  const can = !!me && canWrite(me.user.role, 'payments');
  const { data, error, mutate } = useSWR<PaymentRow[]>('/payments?direction=IN');
  const [status, setStatus] = useState<'ALL' | PaymentStatus>('ALL');
  const [adding, setAdding] = useState(false);
  const mine = useMemo(() => (data ?? []).filter((p) => (p.currency ?? 'COP') === currency), [data, currency]);
  const rows = useMemo(() => mine.filter((p) => status === 'ALL' || p.status === status), [mine, status]);
  const total = rows.filter((p) => p.status === 'CONFIRMED' || p.status === 'RECONCILED').reduce((a, p) => a + Number(p.amount), 0);
  const pending = rows.filter((p) => p.status === 'RECORDED').length;

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={can && <button className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={16} />{t('new')}</button>} />
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', marginBottom: 18 }}>
        <Segmented<'ALL' | PaymentStatus> size="sm" value={status} onChange={setStatus} options={(['ALL', 'RECORDED', 'CONFIRMED', 'RECONCILED', 'REVERSED'] as const).map((s) => ({ value: s, label: s === 'ALL' ? tc('all') : ts(s), count: s === 'ALL' ? mine.length : mine.filter((p) => p.status === s).length }))} />
        <span style={{ marginLeft: 'auto', fontSize: 14, color: 'var(--muted)' }}>
          {tc('total')}: <b className="num" style={{ color: 'var(--ink)' }}>{fmt.money(total, currency)}</b>
          {pending > 0 && <> · <span style={{ color: 'var(--amber)' }}>{pending} {ts('RECORDED').toLowerCase()}</span></>}
        </span>
      </div>
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={3} /> : (
        <DataTable rows={rows} search={(p) => `${p.reference} ${p.projectName} ${p.clientName} ${p.instalmentName ?? ''}`} initialSort={{ key: 'date', dir: -1 }}
          cols={[
            { key: 'date', label: tc('date'), sort: (p) => p.date, render: (p) => <span className="num">{fmt.date(p.date)}</span> },
            { key: 'proj', label: tc('project'), sort: (p) => p.projectName ?? '', render: (p) => <div><Link className="link-teal" href={`/projects/${p.projectId}?tab=billing`}>{p.projectName}</Link><div style={{ fontSize: 12.5, color: 'var(--muted)' }}><CompanyTag id={p.companyId} />{p.instalmentName ?? '—'}</div></div> },
            { key: 'ref', label: t('reference'), render: (p) => <div><span className="num">{p.reference}</span>{p.method && <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{tm.has(p.method as 'Cheque') ? tm(p.method as 'Cheque') : p.method}</div>}</div> },
            { key: 'amt', label: t('amountReceived'), align: 'r', sort: (p) => Number(p.amount), render: (p) => <span className="num" style={{ fontWeight: 600, textDecoration: p.status === 'REVERSED' ? 'line-through' : undefined, color: p.status === 'REVERSED' ? 'var(--muted)' : undefined }}>{fmt.money(p.amount, p.currency ?? 'COP')}</span> },
            { key: 'wh', label: t('withholding'), align: 'r', render: (p) => <span className="num" style={{ color: 'var(--muted)' }}>{Number(p.withholding) > 0 ? fmt.money(p.withholding, p.currency ?? 'COP') : '—'}</span> },
            { key: 'st', label: tc('status'), sort: (p) => p.status, render: (p) => <div><PaymentBadge status={p.status} />{p.reversalReason && <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4, maxWidth: 220 }}>{t('reversedBy', { reason: p.reversalReason })}</div>}</div> },
            ...(can ? [{ key: 'act', label: '', align: 'r' as const, render: (p: PaymentRow) => <PaymentActions p={p} onDone={() => mutate()} /> }] : []),
          ]} />
      )}
      <PaymentDrawer open={adding} onClose={() => setAdding(false)} onDone={() => mutate()} />
    </>
  );
}
