'use client';

import { useMemo, useState } from 'react';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { AlertTriangle, Download, FilePlus2, FileText } from 'lucide-react';
import { AGING_BUCKETS, canWrite } from '@lupa/core';
import { qs, withCompany } from '@/lib/api';
import { useFmt, usePrefs } from '@/lib/providers';
import type { CommitmentRow, CommitmentStatus, ReceivablesData } from '@/lib/types';
import { useModuleVisibility } from '@/lib/modules';
import { useMe } from '@/components/shell';
import { AgingBars } from '@/components/charts';
import { BillDialog, BillForm, CommitmentForm, type BillFormValue } from '@/components/bill-detail';
import { Badge, BillBadge, Counter, DataTable, ErrorState, Item, LoadingCards, PageHeader, Segmented, Stagger, StateBadge } from '@/components/ui';
import { CompanyTag } from '@/components/company';
import finance from '@/components/finance.module.css';

const COMMIT_TONE: Record<CommitmentStatus, string> = { PENDING: 'amber', KEPT: 'teal', BROKEN: 'berry', CANCELLED: 'plain' };

export default function Receivables() {
  const t = useTranslations('receivables');
  const td = useTranslations('dashboard');
  const tc = useTranslations('common');
  const ta = useTranslations('enums.aging');
  const tcs = useTranslations('enums.commitmentStatus');
  const tpj = useTranslations('projects');
  const fmt = useFmt();
  const p = usePrefs();
  const me = useMe();
  const { isVisible } = useModuleVisibility();
  const can = (a: 'payments' | 'billing' | 'receivables') => !!me && isVisible(a) && canWrite(me.user, a);
  const { data, error, mutate } = useSWR<ReceivablesData>(`/receivables${qs({ currency: p.currency, cutoff: p.cutoff, clientId: p.clientId })}`);
  const { data: coms, mutate: mutateComs } = useSWR<CommitmentRow[]>(`/commitments${qs({ cutoff: p.cutoff })}`);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<BillFormValue | null>(null);
  const [cFilter, setCFilter] = useState<'OPEN' | 'ALL'>('OPEN');
  const [editC, setEditC] = useState<CommitmentRow | null>(null);
  const rows = useMemo(() => (data?.rows ?? []).filter((r) => !overdueOnly || r.daysLate > 0), [data, overdueOnly]);
  const c = p.currency;
  const myComs = (coms ?? []).filter((x) => (x.currency ?? 'COP') === c && (cFilter === 'ALL' || x.state === 'PENDING' || x.state === 'BROKEN'));
  const balanceOf = (billId: string) => data?.rows.find((r) => r.billId === billId)?.balance ?? '0';
  const changed = () => { mutate(); mutateComs(); };

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={(
        <a className="btn btn-ghost" href={withCompany(`/api/export/receivables${qs({ lang: p.locale, currency: c })}`)}><Download size={16} />{tc('export')}</a>
      )} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={4} /> : (
        <Stagger style={{ display: 'grid', gap: 18 }}>
          <div className="grid-kpi">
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
                  {x.hot && (data.summary.brokenCommitments ?? 0) > 0 && <span style={{ fontSize: 12.5, color: 'var(--berry)', display: 'inline-flex', gap: 5, alignItems: 'center' }}><AlertTriangle size={13} />{t('kpiBroken')}: {data.summary.brokenCommitments}</span>}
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
            <DataTable csv={false} rows={rows} onRow={isVisible('billing') ? (row) => row.billId && setOpen(row.billId) : undefined} empty={t('noRows')} search={(r) => `${r.projectName} ${r.clientName} ${r.name} ${r.billNumber ?? ''} ${r.filingNumber ?? ''}`} initialSort={{ key: 'late', dir: -1 }}
              toolbar={<label className="switch-row"><input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} />{t('overdueOnly')}</label>}
              cols={[
                { key: 'proj', label: tc('project'), sort: (r) => r.projectName, render: (r) => <div><div style={{ fontWeight: 600 }}>{r.projectName}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}><CompanyTag id={r.companyId} />{r.clientName} · {r.name}</div></div> },
                { key: 'bill', label: t('bill'), render: (r) => r.billNumber ? <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}><span className="num">{r.billNumber}</span>{r.billStatus && <BillBadge status={r.billStatus} />}</div> : '—' },
                { key: 'due', label: tpj('dueDate'), sort: (r) => r.dueDate, render: (r) => <span className="num">{fmt.date(r.dueDate)}</span> },
                { key: 'late', label: t('daysLate'), align: 'r', sort: (r) => r.daysLate, render: (r) => <span className="num" style={{ fontWeight: 600, color: r.daysLate > 0 ? 'var(--berry)' : 'var(--muted)' }}>{r.daysLate > 0 ? r.daysLate : '—'}</span> },
                { key: 'bal', label: td('balance'), align: 'r', sort: (r) => Number(r.balance), render: (r) => <span className="num" style={{ fontWeight: 650 }}>{fmt.money(r.balance, c)}</span> },
                { key: 'com', label: t('commitment'), hideSm: true, render: (r) => r.commitment ? <div style={{ display: 'grid', gap: 3, justifyItems: 'start' }}><Badge value={COMMIT_TONE[r.commitment.state]} label={tcs(r.commitment.state)} /><span className="num" style={{ fontSize: 12, color: 'var(--muted)' }}>{fmt.date(r.commitment.promisedDate)}</span></div> : '—' },
                { key: 'st', label: tc('status'), render: (r) => <StateBadge state={r.state} /> },
              ]} />
          </Item>

          <div className="grid-2e">
            <Item>
              <section className="card card-pad" style={{ height: '100%' }}>
                <div className="card-t" style={{ marginBottom: 10 }}>{t('toBillTitle')}</div>
                {data.toBill.length === 0 ? <p className="hint" style={{ margin: 0 }}>{tc('empty')}</p> : data.toBill.map((i) => (
                  <div key={i.id} className={`sup-row ${finance.entry}`}>
                    <span className={finance.copy}>
                      <span style={{ display: 'block', fontWeight: 600, fontSize: 13.5 }}>{i.projectName}</span>
                      <span className="sub" style={{ fontSize: 12.5 }}>{i.name} · {i.issueDate ? fmt.date(i.issueDate) : tc('pendingDate')}</span>
                    </span>
                    <span className="num" style={{ fontWeight: 600 }}>{fmt.compact(i.amount, c)}</span>
                    {!isVisible('billing') ? null : i.draftBillId ? (
                      <button className="btn btn-quiet btn-sm" onClick={() => setOpen(i.draftBillId!)}><FileText size={13} />{t('draftExists', { n: i.draftNumber ?? '' })}</button>
                    ) : can('billing') && (
                      <button className="btn btn-ghost btn-sm" onClick={() => setForm({ mode: 'new', instalment: i, project: { code: i.projectCode ?? '', companyId: i.companyId }, currency: c })}><FilePlus2 size={13} />{t('createBill')}</button>
                    )}
                  </div>
                ))}
              </section>
            </Item>
            <Item>
              <section className="card card-pad" style={{ height: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                  <span className="card-t">{t('commitments')}</span>
                  <Segmented<'OPEN' | 'ALL'> size="sm" value={cFilter} onChange={setCFilter} options={[{ value: 'OPEN', label: tcs('PENDING') }, { value: 'ALL', label: tc('all') }]} />
                </div>
                {!coms ? <LoadingCards n={1} h={60} /> : myComs.length === 0 ? <p className="hint" style={{ margin: 0 }}>{t('noCommitments')}</p> : myComs.map((x) => (
                  <button key={x.id} type="button" className={`sup-row plain-btn ${finance.entry}`} style={{ width: '100%', textAlign: 'left' }} disabled={!can('receivables') || x.status === 'KEPT' || x.status === 'CANCELLED'} onClick={() => setEditC(x)}>
                    <span className={finance.copy}>
                      <span style={{ display: 'block', fontWeight: 600, fontSize: 13.5 }}><span className="num">{x.billNumber}</span> · {x.clientName}</span>
                      <span className="sub num" style={{ fontSize: 12.5 }}>{fmt.money(x.amount, c)} · {t('promisedDate')} {fmt.date(x.promisedDate)}{x.ownerName ? ` · ${x.ownerName}` : ''}</span>
                    </span>
                    <Badge value={COMMIT_TONE[x.state]} label={tcs(x.state)} />
                  </button>
                ))}
                <p className="hint" style={{ margin: '10px 0 0' }}>{t('brokenNote')}</p>
              </section>
            </Item>
          </div>
        </Stagger>
      )}
      <BillDialog id={open} onClose={() => setOpen(null)} onChanged={changed} canBill={can('billing')} canPay={can('payments')} canCollect={can('receivables')} />
      <BillForm value={form} onClose={() => setForm(null)} onDone={(b) => { changed(); setOpen(b.id); }} />
      <CommitmentForm bill={editC ? { id: editC.billId, balance: balanceOf(editC.billId), currency: c, number: editC.billNumber ?? '' } : null} value={editC} onClose={() => setEditC(null)} onDone={changed} />
    </>
  );
}
