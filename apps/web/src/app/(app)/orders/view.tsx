'use client';

import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { ArrowDownLeft, ArrowUpRight, CheckCheck, Hourglass, Plus, Wallet, XCircle } from 'lucide-react';
import { canApprove, canWrite } from '@lupa/core';
import { useFmt, usePrefs } from '@/lib/providers';
import type { OrderRow, OrderState, OrderType } from '@/lib/types';
import { useMe } from '@/components/shell';
import { OrderDialog, OrderForm, OrdersTable, type OrderFormValue } from '@/components/orders';
import { ErrorState, Fade, Item, KpiCard, LoadingCards, PageHeader, Segmented, Stagger, Tabs } from '@/components/ui';

type Filter = 'all' | 'pending' | 'open' | 'settled' | 'closed';
const IN: Record<Filter, (s: OrderState) => boolean> = {
  all: () => true,
  pending: (s) => s === 'DRAFT' || s === 'REQUESTED',
  open: (s) => s === 'APPROVED' || s === 'SCHEDULED' || s === 'PARTLY_PAID',
  settled: (s) => s === 'SETTLED',
  closed: (s) => s === 'REJECTED' || s === 'CANCELLED',
};

export default function Orders() {
  const t = useTranslations('orders');
  const ts = useTranslations('enums.orderState');
  const tc = useTranslations('costs');
  const fmt = useFmt();
  const me = useMe();
  const sp = useSearchParams();
  const { currency } = usePrefs();
  const role = me?.user.role;
  const approver = !!role && canApprove(role);
  const can = !!me && canWrite(me.user, 'orders');
  const [type, setType] = useState<OrderType>((sp.get('type') as OrderType | null) ?? 'EXPENSE');
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string | null>(sp.get('open'));
  const [form, setForm] = useState<OrderFormValue | null>(null);
  const { data, error, mutate } = useSWR<OrderRow[]>('/orders');

  const mine = useMemo(() => (data ?? []).filter((o) => (o.currency ?? 'COP') === currency), [data, currency]);
  const ofType = useMemo(() => mine.filter((o) => o.type === type), [mine, type]);
  const rows = useMemo(() => ofType.filter((o) => IN[filter](o.state)), [ofType, filter]);
  const sum = (xs: OrderRow[], k: 'amount' | 'balance' | 'settled') => xs.reduce((a, o) => a + Number(o[k]), 0);
  const requested = ofType.filter((o) => o.state === 'REQUESTED');
  const authorised = ofType.filter((o) => IN.open(o.state));
  const closed = ofType.filter((o) => IN.closed(o.state));
  const count = (f: Filter) => ofType.filter((o) => IN[f](o.state)).length;

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={can && (
        type === 'INCOME'
          ? approver && <button className="btn btn-primary" onClick={() => setForm({ mode: 'new', type: 'INCOME' })}><Plus size={16} />{t('newIncome')}</button>
          : <button className="btn btn-primary" onClick={() => setForm({ mode: 'new', type: 'EXPENSE' })}><Plus size={16} />{t('newExpense')}</button>
      )} />
      <div style={{ marginBottom: 20 }}>
        <Tabs<OrderType> value={type} onChange={(x) => { setType(x); setFilter('all'); }} tabs={[
          { value: 'EXPENSE', label: <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><ArrowUpRight size={14} />{t('expenseTab')}</span>, count: mine.filter((o) => o.type === 'EXPENSE').length || undefined },
          { value: 'INCOME', label: <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><ArrowDownLeft size={14} />{t('incomeTab')}</span>, count: mine.filter((o) => o.type === 'INCOME').length || undefined },
        ]} />
      </div>
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={4} /> : (
        <Fade k={type}>
          <Stagger style={{ display: 'grid', gap: 18 }}>
            <div className="grid-kpi">
              <Item><KpiCard main label={t('kpiPending')} icon={Hourglass} value={<span className="num" style={{ color: requested.length ? 'var(--amber)' : undefined }}>{fmt.compact(sum(requested, 'amount'), currency)}</span>} note={t('kpiPendingNote', { n: requested.length })} /></Item>
              <Item><KpiCard label={t('kpiAuthorised')} icon={Wallet} value={<span className="num">{fmt.compact(sum(authorised, 'balance'), currency)}</span>} note={t('kpiAuthorisedNote')} /></Item>
              <Item><KpiCard label={t('kpiSettled')} icon={CheckCheck} value={<span className="num" style={{ color: 'var(--teal)' }}>{fmt.compact(sum(ofType, 'settled'), currency)}</span>} note={t('kpiSettledNote')} /></Item>
              <Item><KpiCard label={t('kpiRejected')} icon={XCircle} value={<span className="num">{closed.length}</span>} /></Item>
            </div>
            <Item>
              <div style={{ overflowX: 'auto', marginBottom: 14 }} className="thin">
                <Segmented<Filter> size="sm" value={filter} onChange={setFilter} options={[
                  { value: 'all', label: tc('all'), count: ofType.length },
                  { value: 'pending', label: ts('REQUESTED'), count: count('pending') },
                  { value: 'open', label: ts('APPROVED'), count: count('open') },
                  { value: 'settled', label: ts('SETTLED'), count: count('settled') },
                  { value: 'closed', label: `${ts('REJECTED')} / ${ts('CANCELLED')}`, count: count('closed') },
                ]} />
              </div>
              <OrdersTable rows={rows} onOpen={(o) => setOpen(o.id)} />
            </Item>
          </Stagger>
        </Fade>
      )}
      <OrderDialog id={open} onClose={() => setOpen(null)} onChanged={() => mutate()} />
      <OrderForm value={form} onClose={() => setForm(null)} onDone={(o) => { mutate(); setOpen(o.id); }} />
    </>
  );
}
