'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { CalendarDays, Download } from 'lucide-react';
import { qs, withCompany } from '@/lib/api';
import { useModuleVisibility } from '@/lib/modules';
import { useFmt, usePrefs } from '@/lib/providers';
import type { ReportData, ReportTab } from '@/lib/types';
import { CompanyTag } from '@/components/company';
import { Badge, DataTable, ErrorState, Fade, Item, KpiCard, LoadingCards, PageHeader, Stagger, Tabs } from '@/components/ui';

const TABS: ReportTab[] = ['finance', 'operations', 'commercial', 'receivables', 'orders'];
type Row = Record<string, string | number | null> & { id: string };
type Col = { key: string; label: string; money?: boolean; pct?: boolean; num?: boolean; hideSm?: boolean; render?: (x: Row) => React.ReactNode };

export default function Reports() {
  const t = useTranslations('reports');
  const tc = useTranslations('common');
  const tps = useTranslations('enums.projectStatus');
  const trisk = useTranslations('enums.risk');
  const tstage = useTranslations('enums.oppStage');
  const tot = useTranslations('enums.orderType');
  const tos = useTranslations('enums.orderState');
  const fmt = useFmt();
  const p = usePrefs();
  const router = useRouter();
  const { isVisible } = useModuleVisibility();
  const sp = useSearchParams();
  const tab: ReportTab = TABS.includes(sp.get('tab') as ReportTab) ? (sp.get('tab') as ReportTab) : 'finance';
  const setTab = (v: ReportTab) => router.replace(v === 'finance' ? '/reports' : `/reports?tab=${v}`, { scroll: false });
  const { data, error, mutate } = useSWR<ReportData<Row>>(`/reports/${tab}${qs({ currency: p.currency, cutoff: p.cutoff })}`, { keepPreviousData: true });
  const c = p.currency;
  const money = (v: unknown) => fmt.money(String(v ?? 0), c);
  const pct = (v: unknown) => (v === null || v === undefined ? '—' : `${v}%`);
  const project = (x: Row) => (
    <div><div style={{ fontWeight: 550 }}>{x.companyId && <CompanyTag id={String(x.companyId)} />}{x.name}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}><span className="num">{x.code}</span> · {x.clientName}</div></div>
  );
  const destination = tab === 'commercial' ? 'opportunities' : tab === 'orders' ? 'orders' : 'projects';
  const open = isVisible(destination) ? (x: Row) => {
    if (destination === 'opportunities') router.push('/opportunities');
    else if (destination === 'orders') router.push(`/orders?open=${x.id}`);
    else router.push(`/projects/${x.id}${tab === 'operations' ? '?tab=activities' : tab === 'receivables' ? '?tab=finance' : ''}`);
  } : undefined;

  const COLS: Record<ReportTab, Col[]> = {
    finance: [
      { key: 'name', label: tc('project'), render: project },
      { key: 'contracted', label: t('contracted'), money: true },
      { key: 'received', label: t('received'), money: true },
      { key: 'paid', label: t('paid'), money: true, hideSm: true },
      { key: 'cash', label: t('cash'), money: true },
      { key: 'cashMargin', label: t('cashMargin'), pct: true },
      { key: 'budget', label: t('budget'), money: true, hideSm: true },
      { key: 'plannedMargin', label: t('plannedMargin'), pct: true, hideSm: true },
      { key: 'receivable', label: t('receivable'), money: true },
    ],
    operations: [
      { key: 'name', label: tc('project'), render: project },
      { key: 'status', label: tc('status'), hideSm: true, render: (x) => tps(String(x.status) as never) },
      { key: 'risk', label: t('risk'), render: (x) => <Badge value={x.risk === 'HIGH' ? 'berry' : x.risk === 'MEDIUM' ? 'amber' : 'teal'} label={trisk(String(x.risk) as never)} /> },
      { key: 'operational', label: t('operational'), pct: true },
      { key: 'contractual', label: t('contractual'), pct: true, hideSm: true },
      { key: 'financial', label: t('financial'), pct: true, hideSm: true },
      { key: 'budget', label: t('budgetInd'), pct: true, hideSm: true },
      { key: 'tasks', label: t('tasks'), num: true },
      { key: 'done', label: t('done'), num: true, hideSm: true },
      { key: 'overdue', label: t('overdue'), num: true, render: (x) => <span className="num" style={{ fontWeight: 600, color: Number(x.overdue) > 0 ? 'var(--berry)' : undefined }}>{x.overdue}</span> },
    ],
    commercial: [
      { key: 'stage', label: t('stage'), render: (x) => <span style={{ fontWeight: 550 }}>{tstage(String(x.stage) as never)}</span> },
      { key: 'count', label: t('count'), num: true },
      { key: 'value', label: t('value'), money: true },
      { key: 'weighted', label: t('weighted'), money: true },
    ],
    receivables: [
      { key: 'name', label: tc('project'), render: project },
      { key: 'billed', label: t('billed'), money: true, hideSm: true },
      { key: 'receivable', label: t('receivable'), money: true },
      { key: 'overdue', label: t('overdueAmt'), money: true, render: (x) => <span className="num" style={{ fontWeight: 600, color: Number(x.overdue) > 0 ? 'var(--berry)' : undefined }}>{money(x.overdue)}</span> },
      { key: 'current', label: t('current'), money: true, hideSm: true },
      { key: 'toBill', label: t('toBill'), money: true },
    ],
    orders: [
      { key: 'number', label: t('number'), render: (x) => <span className="num" style={{ fontWeight: 600 }}>{x.number}</span> },
      { key: 'type', label: t('type'), render: (x) => <Badge value={x.type === 'INCOME' ? 'teal' : 'amber'} label={tot(String(x.type) as never)} /> },
      { key: 'concept', label: t('concept'), render: (x) => <div><div style={{ fontWeight: 550 }}>{x.concept}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{x.companyId && <CompanyTag id={String(x.companyId)} />}{x.projectName}</div></div> },
      { key: 'amount', label: t('value'), money: true },
      { key: 'settled', label: t('settled'), money: true, hideSm: true },
      { key: 'pending', label: t('pending'), money: true },
      { key: 'state', label: tc('status'), render: (x) => <Badge value={String(x.state)} label={tos(String(x.state) as never)} /> },
      { key: 'requestDate', label: t('requested'), hideSm: true, render: (x) => <span className="num">{fmt.date(String(x.requestDate))}</span> },
    ],
  };
  const TOTALS: Record<ReportTab, { k: string; label: string; pct?: boolean; num?: boolean; main?: boolean }[]> = {
    finance: [{ k: 'contracted', label: t('contracted'), main: true }, { k: 'received', label: t('received') }, { k: 'cash', label: t('cash') }, { k: 'cashMargin', label: t('cashMargin'), pct: true }, { k: 'plannedMargin', label: t('plannedMargin'), pct: true }],
    operations: [{ k: 'tasks', label: t('tasks'), num: true, main: true }, { k: 'done', label: t('done'), num: true }, { k: 'overdue', label: t('overdue'), num: true }],
    commercial: [{ k: 'count', label: t('openCount'), num: true, main: true }, { k: 'value', label: t('pipeline') }, { k: 'weighted', label: t('weighted') }],
    receivables: [{ k: 'receivable', label: t('receivable'), main: true }, { k: 'overdue', label: t('overdueAmt') }, { k: 'current', label: t('current') }, { k: 'toBill', label: t('toBill') }],
    orders: [{ k: 'incomePending', label: t('incomePending'), main: true }, { k: 'expensePending', label: t('expensePending') }, { k: 'incomeAmount', label: t('incomeAmount') }, { k: 'expenseAmount', label: t('expenseAmount') }],
  };
  const ready = data && data.tab === tab;

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="badge plain" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><CalendarDays size={13} />{t('asOf', { date: fmt.date(p.cutoff) })} · {c}</span>
          <a className="btn btn-ghost" href={withCompany(`/api/export/report/${tab}${qs({ currency: c, cutoff: p.cutoff, lang: p.locale })}`)}><Download size={16} />{t('csv')}</a>
        </div>
      } />
      <div style={{ overflowX: 'auto', marginBottom: 18 }} className="thin">
        <Tabs<ReportTab> value={tab} onChange={setTab} tabs={TABS.map((x) => ({ value: x, label: t(`tab.${x}`) }))} />
      </div>
      {error ? <ErrorState onRetry={() => mutate()} /> : !ready ? <LoadingCards n={4} /> : (
        <Fade k={tab}>
          <Stagger style={{ display: 'grid', gap: 18 }}>
            <div className="grid-kpi">
              {TOTALS[tab].map((x) => {
                const v = data.totals[x.k];
                return <Item key={x.k}><KpiCard main={x.main} label={x.label} value={<span className="num">{x.pct ? pct(v) : x.num ? String(v ?? 0) : fmt.compact(String(v ?? 0), c)}</span>} /></Item>;
              })}
            </div>
            <Item>
              <p className="sub" style={{ margin: '0 0 12px' }}>{t(`desc.${tab}`)}</p>
              <DataTable<Row> csv={false} rows={data.rows} onRow={open} empty={t('empty')} pageSize={15}
                search={(x) => Object.values(x).filter((v) => typeof v === 'string').join(' ')}
                cols={COLS[tab].map((col) => ({
                  key: col.key, label: col.label, hideSm: col.hideSm, align: col.money || col.pct || col.num ? ('r' as const) : undefined,
                  sort: (x: Row) => (col.money || col.pct || col.num ? Number(x[col.key] ?? -Infinity) : String(x[col.key] ?? '')),
                  render: col.render ?? ((x: Row) => <span className="num">{col.money ? money(x[col.key]) : col.pct ? pct(x[col.key]) : String(x[col.key] ?? '—')}</span>),
                }))} />
            </Item>
          </Stagger>
        </Fade>
      )}
    </>
  );
}
