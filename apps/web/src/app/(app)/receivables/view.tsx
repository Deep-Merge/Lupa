'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { Download } from 'lucide-react';
import { AGING_BUCKETS } from '@lupa/core';
import { qs, withCompany } from '@/lib/api';
import { useFmt, usePrefs } from '@/lib/providers';
import type { ReceivablesData } from '@/lib/types';
import { AgingBars } from '@/components/charts';
import { BillBadge, Counter, DataTable, ErrorState, Item, LoadingCards, PageHeader, Stagger, StateBadge } from '@/components/ui';
import { CompanyTag } from '@/components/company';

export default function Receivables() {
  const t = useTranslations('receivables');
  const td = useTranslations('dashboard');
  const tc = useTranslations('common');
  const ta = useTranslations('enums.aging');
  const tpj = useTranslations('projects');
  const fmt = useFmt();
  const router = useRouter();
  const p = usePrefs();
  const { data, error, mutate } = useSWR<ReceivablesData>(`/receivables${qs({ currency: p.currency, cutoff: p.cutoff, clientId: p.clientId })}`);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const rows = useMemo(() => (data?.rows ?? []).filter((r) => !overdueOnly || r.daysLate > 0), [data, overdueOnly]);
  const c = p.currency;

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={(
        <a className="btn btn-ghost" href={withCompany(`/api/export/receivables${qs({ lang: p.locale, currency: c })}`)}><Download size={16} />{tc('export')}</a>
      )} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={4} /> : (
        <Stagger style={{ display: 'grid', gap: 18 }}>
          <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))' }}>
            {[
              { k: td('receivable'), v: data.summary.receivable },
              { k: td('overdue'), v: data.summary.overdue, hot: true },
              { k: td('current'), v: data.summary.current },
              { k: td('toBill'), v: data.summary.toBill },
            ].map((x) => (
              <Item key={x.k}>
                <div className="card card-pad" style={{ display: 'grid', gap: 8 }}>
                  <span style={{ fontSize: 13.5, color: 'var(--muted)' }}>{x.k}</span>
                  <span style={{ fontSize: 27, fontWeight: 650, letterSpacing: '-0.02em', color: x.hot && Number(x.v) > 0 ? 'var(--berry)' : undefined }}><Counter value={Number(x.v)} format={(v) => fmt.compact(v, c)} /></span>
                </div>
              </Item>
            ))}
          </div>
          <Item>
            <div className="card card-pad">
              <div className="card-t" style={{ marginBottom: 18 }}>{t('aging')}</div>
              <AgingBars rows={AGING_BUCKETS.map((b) => ({ label: ta(b), value: Number(data.summary.aging[b]), text: fmt.compact(data.summary.aging[b], c), hot: b !== 'CURRENT' }))} />
            </div>
          </Item>
          <Item>
            <DataTable rows={rows} onRow={(r) => router.push(`/projects/${r.projectId}?tab=billing`)} empty={t('noRows')} search={(r) => `${r.projectName} ${r.clientName} ${r.name} ${r.billNumber ?? ''} ${r.filingNumber ?? ''}`} initialSort={{ key: 'late', dir: -1 }}
              toolbar={<label className="switch-row"><input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} />{t('overdueOnly')}</label>}
              cols={[
                { key: 'proj', label: tc('project'), sort: (r) => r.projectName, render: (r) => <div><div style={{ fontWeight: 600 }}>{r.projectName}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}><CompanyTag id={r.companyId} />{r.clientName} · {r.name}</div></div> },
                { key: 'bill', label: t('bill'), render: (r) => r.billNumber ? <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}><span className="num">{r.billNumber}</span>{r.billStatus && <BillBadge status={r.billStatus} />}</div> : '—' },
                { key: 'due', label: tpj('dueDate'), sort: (r) => r.dueDate, render: (r) => <span className="num">{fmt.date(r.dueDate)}</span> },
                { key: 'late', label: t('daysLate'), align: 'r', sort: (r) => r.daysLate, render: (r) => <span className="num" style={{ fontWeight: 600, color: r.daysLate > 0 ? 'var(--berry)' : 'var(--muted)' }}>{r.daysLate > 0 ? r.daysLate : '—'}</span> },
                { key: 'bal', label: td('balance'), align: 'r', sort: (r) => Number(r.balance), render: (r) => <span className="num" style={{ fontWeight: 650 }}>{fmt.money(r.balance, c)}</span> },
                { key: 'st', label: tc('status'), render: (r) => <StateBadge state={r.state} /> },
              ]} />
          </Item>
          {data.toBill.length > 0 && (
            <Item>
              <h2 className="section-t">{t('toBillTitle')}</h2>
              <DataTable rows={data.toBill} onRow={(r) => router.push(`/projects/${r.projectId}?tab=billing`)} cols={[
                { key: 'proj', label: tc('project'), render: (r) => <div><Link className="link-teal" href={`/projects/${r.projectId}?tab=billing`}>{r.projectName}</Link><div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{r.name}</div></div> },
                { key: 'issue', label: tc('date'), render: (r) => <span className="num">{fmt.date(r.issueDate)}</span> },
                { key: 'amt', label: tc('amount'), align: 'r', render: (r) => <span className="num" style={{ fontWeight: 600 }}>{fmt.money(r.amount, c)}</span> },
              ]} />
            </Item>
          )}
        </Stagger>
      )}
    </>
  );
}
