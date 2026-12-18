'use client';

import { useMemo, useState } from 'react';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { canWrite } from '@lupa/core';
import { useFmt } from '@/lib/providers';
import type { BillRow, BillStatus, ProjectDetail } from '@/lib/types';
import { useMe } from '@/components/shell';
import { BillPanel } from '@/components/bill-panel';
import { BillBadge, DataTable, Drawer, ErrorState, LoadingCards, PageHeader, Progress, Segmented, Skeleton } from '@/components/ui';
import { CompanyTag } from '@/components/company';

const FILTERS: ('ALL' | BillStatus)[] = ['ALL', 'DRAFT', 'ISSUED', 'FILED', 'OBSERVED', 'ACCEPTED'];

export default function Billing() {
  const t = useTranslations('billing');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.billStatus');
  const fmt = useFmt();
  const me = useMe();
  const { data, error, mutate } = useSWR<BillRow[]>('/bills');
  const [status, setStatus] = useState<'ALL' | BillStatus>('ALL');
  const [open, setOpen] = useState<BillRow | null>(null);
  const rows = useMemo(() => (data ?? []).filter((b) => status === 'ALL' ? b.status !== 'CANCELLED' : b.status === status), [data, status]);
  const count = (s: BillStatus) => data?.filter((b) => b.status === s).length ?? 0;

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} />
      <div style={{ marginBottom: 18, overflowX: 'auto' }} className="thin">
        <Segmented<'ALL' | BillStatus> size="sm" value={status} onChange={setStatus} options={FILTERS.map((s) => ({ value: s, label: s === 'ALL' ? tc('all') : ts(s), count: s === 'ALL' ? (data?.filter((b) => b.status !== 'CANCELLED').length ?? 0) : count(s) }))} />
      </div>
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={3} /> : (
        <DataTable<BillRow> rows={rows} onRow={setOpen} search={(b) => `${b.number} ${b.projectName} ${b.clientName} ${b.filingNumber ?? ''}`} initialSort={{ key: 'date', dir: -1 }}
          cols={[
            { key: 'num', label: t('number'), sort: (b) => b.number, render: (b) => <span className="num" style={{ fontWeight: 600 }}>{b.number}</span> },
            { key: 'proj', label: tc('project'), sort: (b) => b.projectName ?? '', render: (b) => <div><div style={{ fontWeight: 500 }}>{b.projectName}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}><CompanyTag id={b.companyId} />{b.clientName} · {b.instalmentName}</div></div> },
            { key: 'date', label: tc('date'), sort: (b) => b.issueDate, render: (b) => <span className="num">{fmt.date(b.issueDate)}</span> },
            { key: 'amt', label: tc('amount'), align: 'r', sort: (b) => Number(b.amount), render: (b) => <span className="num" style={{ fontWeight: 600 }}>{fmt.money(b.amount, b.currency ?? 'COP')}</span> },
            { key: 'sup', label: t('supports'), width: 140, render: (b) => <div style={{ display: 'grid', gap: 4 }}><Progress value={b.supportsTotal ? ((b.supportsDone ?? 0) / b.supportsTotal) * 100 : 0} /><span className="num" style={{ fontSize: 12, color: 'var(--muted)' }}>{b.supportsDone}/{b.supportsTotal}</span></div> },
            { key: 'filing', label: t('filingNumber'), render: (b) => <span className="num">{b.filingNumber ?? '—'}</span>, hideSm: true },
            { key: 'st', label: tc('status'), sort: (b) => b.status, render: (b) => <BillBadge status={b.status} /> },
          ]} />
      )}
      <Drawer open={!!open} onClose={() => setOpen(null)} title={open?.number ?? ''} sub={open ? `${open.projectName} · ${open.clientName}` : undefined}>
        {open && <BillFromProject bill={open} canEdit={!!me && canWrite(me.user.role, 'billing')} onDone={() => mutate()} />}
      </Drawer>
    </>
  );
}

/** The list carries counts only; the project gives the full bill with its supports. */
function BillFromProject({ bill, canEdit, onDone }: { bill: BillRow; canEdit: boolean; onDone(): void }) {
  const { data, mutate } = useSWR<ProjectDetail>(`/projects/${bill.projectId}`);
  const full = data?.bills?.find((b) => b.id === bill.id);
  if (!data || !full) return <div style={{ display: 'grid', gap: 14 }}><Skeleton h={28} w="60%" /><Skeleton h={10} /><Skeleton h={120} /></div>;
  return <BillPanel bill={{ ...full, instalmentName: bill.instalmentName }} currency={data.currency} canEdit={canEdit} onDone={() => { mutate(); onDone(); }} />;
}
