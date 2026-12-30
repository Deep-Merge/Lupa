'use client';

import { useMemo, useState } from 'react';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { ArrowDownLeft, ArrowUpRight, CalendarRange, Info, Scale, TrendingUp } from 'lucide-react';
import { qs } from '@/lib/api';
import { todayBogota, useFmt, usePrefs } from '@/lib/providers';
import type { TreasuryData } from '@/lib/types';
import { FlowChart } from '@/components/charts';
import { OrderBadge, OrderDialog } from '@/components/orders';
import { CompanyTag } from '@/components/company';
import finance from '@/components/finance.module.css';
import { Empty, ErrorState, Item, KpiCard, LoadingCards, PageHeader, Segmented, Stagger } from '@/components/ui';

type Months = '6' | '12' | '24';

export default function Treasury() {
  const t = useTranslations('treasury');
  const fmt = useFmt();
  const { currency, cutoff } = usePrefs();
  const [months, setMonths] = useState<Months>('12');
  const [open, setOpen] = useState<string | null>(null);
  const { data, error, mutate } = useSWR<TreasuryData>(`/treasury${qs({ currency, cutoff, months })}`);
  const money = (n: number) => fmt.compact(n, currency);
  const today = todayBogota();
  // The calendar grouped by month, in date order.
  const groups = useMemo(() => {
    const m = new Map<string, TreasuryData['calendar']>();
    for (const c of data?.calendar ?? []) {
      const k = c.date.slice(0, 7);
      m.set(k, [...(m.get(k) ?? []), c]);
    }
    return [...m.entries()];
  }, [data]);
  const tone = (n: string) => (Number(n) < 0 ? 'var(--berry)' : undefined);

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={4} /> : (
        <Stagger style={{ display: 'grid', gap: 18 }}>
          <div className="grid-kpi">
            <Item><KpiCard main label={t('net')} icon={Scale} value={<span className="num" style={{ color: tone(data.kpis.net) }}>{fmt.compact(data.kpis.net, currency)}</span>} note={t('netNote')} /></Item>
            <Item><KpiCard label={t('incoming')} icon={ArrowDownLeft} value={<span className="num" style={{ color: 'var(--teal)' }}>{fmt.compact(data.kpis.incoming, currency)}</span>} note={t('incomingNote')} /></Item>
            <Item><KpiCard label={t('outgoing')} icon={ArrowUpRight} value={<span className="num">{fmt.compact(data.kpis.outgoing, currency)}</span>} note={t('outgoingNote')} /></Item>
            <Item><KpiCard label={t('forecast')} icon={TrendingUp} value={<span className="num" style={{ color: tone(data.kpis.forecast) }}>{fmt.compact(data.kpis.forecast, currency)}</span>}
              note={<><span className="forecast-value">{t('toCollect')} {fmt.compact(data.schedule.income, currency)}</span> · <span className="forecast-value">{t('toPay')} {fmt.compact(data.schedule.expense, currency)}</span></>} /></Item>
          </div>
          <Item>
            <p className="hint" style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'flex-start' }}><Info size={15} style={{ flex: 'none', marginTop: 2 }} />{t('notBank')}</p>
          </Item>
          <Item>
            <div className="card card-pad">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
                <span className="card-t">{t('flowT')}</span>
                <Segmented<Months> size="sm" value={months} onChange={setMonths} options={(['6', '12', '24'] as Months[]).map((m) => ({ value: m, label: t('months', { n: m }) }))} />
              </div>
              <FlowChart data={data.flow} labelIn={t('in')} labelOut={t('out')} fmt={money} month={fmt.month} />
            </div>
          </Item>
          <Item>
            <div className="card card-pad">
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 4 }}><CalendarRange size={17} color="var(--teal)" /><span className="card-t">{t('calendarT')}</span></div>
              <p className="hint" style={{ margin: '0 0 14px' }}>{t('calendarSub')}</p>
              {groups.length === 0 ? <Empty text={t('calendarEmpty')} /> : (
                <div style={{ display: 'grid', gap: 18 }}>
                  {groups.map(([month, items]) => {
                    const inc = items.filter((c) => c.type === 'INCOME').reduce((a, c) => a + Number(c.balance), 0);
                    const out = items.filter((c) => c.type === 'EXPENSE').reduce((a, c) => a + Number(c.balance), 0);
                    return (
                      <section key={month}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, padding: '0 2px 8px', borderBottom: '1px solid var(--line)', marginBottom: 6 }}>
                          <b style={{ textTransform: 'capitalize' }}>{fmt.monthLong(month)}</b>
                          <span className="num sub" style={{ fontSize: 12.5 }}>
                            {inc > 0 && <span style={{ color: 'var(--green)' }}>+{fmt.compact(inc, currency)}</span>}{inc > 0 && out > 0 && ' · '}{out > 0 && <span style={{ color: 'var(--berry)' }}>−{fmt.compact(out, currency)}</span>}
                          </span>
                        </div>
                        {items.map((c) => {
                          const late = c.date < today;
                          const Icon = c.type === 'INCOME' ? ArrowDownLeft : ArrowUpRight;
                          return (
                            <button key={c.id} type="button" className={`sup-row plain-btn ${finance.entry}`} style={{ width: '100%', textAlign: 'left' }} onClick={() => setOpen(c.id)}>
                              <span className="sup-ico" style={{ color: c.type === 'INCOME' ? 'var(--green)' : 'var(--berry)' }}><Icon size={16} /></span>
                              <span className={finance.copy}>
                                <span style={{ display: 'block', fontWeight: 600, fontSize: 13.5 }}><span className="num">{c.number}</span> · {c.concept}</span>
                                <span className="sub" style={{ fontSize: 12.5 }}><CompanyTag id={c.companyId} />{c.projectName} · <span className="num" style={{ color: late ? 'var(--berry)' : undefined }}>{fmt.date(c.date)}{late ? ` · ${t('overdue')}` : ''}</span></span>
                              </span>
                              <OrderBadge state={c.state} />
                              <b className="num" style={{ minWidth: 110, textAlign: 'right', color: c.type === 'INCOME' ? 'var(--green)' : undefined }}>{c.type === 'INCOME' ? '+' : '−'}{fmt.money(c.balance, currency)}</b>
                            </button>
                          );
                        })}
                      </section>
                    );
                  })}
                </div>
              )}
            </div>
          </Item>
        </Stagger>
      )}
      <OrderDialog id={open} onClose={() => setOpen(null)} onChanged={() => mutate()} />
    </>
  );
}
