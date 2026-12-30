'use client';

import { useMemo, useState } from 'react';
import { ModuleLink } from '@/components/module-link';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { Banknote, Building2, ClipboardList, Coins, Pencil, PiggyBank, Plus, Receipt, Trash2, Undo2, UserPlus, Users, Wallet } from 'lucide-react';
import { canWrite } from '@lupa/core';
import { api, qs } from '@/lib/api';
import { useForm } from '@/lib/form';
import { todayBogota, useErrorText, useFmt, usePrefs, useToast } from '@/lib/providers';
import type { CostsSummary, Engagement, ExpenseCategory, ExpenseRow, TeamMember, VendorRow } from '@/lib/types';
import { useModuleVisibility } from '@/lib/modules';
import { useMe } from '@/components/shell';
import { ExpenseDrawer, METHODS, TeamPaymentDrawer } from '@/components/forms';
import { OrderForm, type OrderFormValue } from '@/components/orders';
import { Badge, DataTable, Dialog, ErrorState, Fade, Field, FormError, Grid, Item, KpiCard, Kv, LoadingCards, PageHeader, Segmented, Stagger, Tabs } from '@/components/ui';
import { Select } from '@/components/select';
import { DateInput } from '@/components/date-input';
import { CompanyTag } from '@/components/company';

type Tab = 'expenses' | 'team' | 'vendors';
const CATS: ExpenseCategory[] = ['INFRASTRUCTURE', 'THIRD_PARTY', 'TOOLS', 'STAFF', 'OTHER'];
const ENGAGEMENTS: Engagement[] = ['CONTRACTOR', 'EMPLOYEE', 'VENDOR', 'OTHER'];

export default function Costs() {
  const t = useTranslations('costs');
  const tc = useTranslations('common');
  const te = useTranslations('enums.expenseCategory');
  const tes = useTranslations('enums.expenseStatus');
  const teng = useTranslations('enums.engagement');
  const fmt = useFmt();
  const { currency } = usePrefs();
  const me = useMe();
  const can = !!me && canWrite(me.user, 'costs');
  const { isVisible } = useModuleVisibility();
  const canPay = can && isVisible('payments') && canWrite(me.user, 'payments');
  const canOrder = !!me && isVisible('orders') && canWrite(me.user, 'orders');
  const [tab, setTab] = useState<Tab>('expenses');
  const [cat, setCat] = useState<ExpenseCategory | 'all'>('all');
  const [exp, setExp] = useState(false);
  const [detail, setDetail] = useState<ExpenseRow | null>(null);
  const [pay, setPay] = useState<{ memberId?: string } | null>(null);
  const [member, setMember] = useState<TeamMember | 'new' | null>(null);
  const [vendor, setVendor] = useState<VendorRow | 'new' | null>(null);
  const [order, setOrder] = useState<OrderFormValue | null>(null);
  const expenses = useSWR<ExpenseRow[]>('/expenses');
  const team = useSWR<TeamMember[]>('/team');
  const vendors = useSWR<VendorRow[]>('/vendors');
  const summary = useSWR<CostsSummary>(`/costs/summary${qs({ currency })}`);
  const mine = useMemo(() => (expenses.data ?? []).filter((e) => (e.currency ?? 'COP') === currency), [expenses.data, currency]);
  const rows = useMemo(() => (cat === 'all' ? mine : mine.filter((e) => e.category === cat)), [mine, cat]);
  const byCat = (c: ExpenseCategory) => mine.filter((e) => e.category === c && e.status === 'PAID').reduce((a, e) => a + Number(e.amount), 0);
  const refresh = () => { expenses.mutate(); team.mutate(); vendors.mutate(); summary.mutate(); };
  const s = summary.data;
  const paidOf = (m: { paidCop?: string; paidUsd?: string }) => Number(currency === 'COP' ? m.paidCop ?? 0 : m.paidUsd ?? 0);

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={can && (
        tab === 'vendors' ? <button className="btn btn-primary" onClick={() => setVendor('new')}><Plus size={16} />{t('newVendor')}</button>
          : tab === 'team' ? <button className="btn btn-primary" onClick={() => setMember('new')}><UserPlus size={16} />{t('newMember')}</button>
            : <button className="btn btn-primary" onClick={() => setExp(true)}><Plus size={16} />{t('newExpense')}</button>
      )} />
      {s && (
        <div className="grid-kpi" style={{ marginBottom: 20 }}>
          <KpiCard main label={t('kpiPaid')} icon={Receipt} value={<span className="num">{fmt.compact(s.paid, currency)}</span>} note={t('kpiPaidNote')} />
          <KpiCard label={t('kpiBudget')} icon={PiggyBank} value={<span className="num">{fmt.compact(s.budget, currency)}</span>} note={t('kpiBudgetNote', { currency })} />
          <KpiCard label={t('kpiCommitted')} icon={ClipboardList} value={<span className="num" style={{ color: Number(s.committed) > 0 ? 'var(--amber)' : undefined }}>{fmt.compact(s.committed, currency)}</span>} note={t('kpiCommittedNote')} />
          <KpiCard label={t('kpiAvailable')} icon={Wallet} value={<span className="num" style={{ color: Number(s.available) < 0 ? 'var(--berry)' : undefined }}>{fmt.compact(s.available, currency)}</span>} note={t('kpiAvailableNote')} />
        </div>
      )}
      <div style={{ marginBottom: 20 }}>
        <Tabs<Tab> value={tab} onChange={setTab} tabs={[
          { value: 'expenses', label: t('expenses'), count: mine.length || undefined },
          { value: 'team', label: t('team'), count: team.data?.filter((m) => m.active).length || undefined },
          { value: 'vendors', label: t('vendors'), count: vendors.data?.length || undefined },
        ]} />
      </div>
      <Fade k={tab}>
        {tab === 'expenses' ? (
          expenses.error ? <ErrorState onRetry={() => expenses.mutate()} /> : !expenses.data ? <LoadingCards n={3} /> : (
            <div style={{ display: 'grid', gap: 16 }}>
              <div style={{ overflowX: 'auto' }} className="thin">
                <Segmented<ExpenseCategory | 'all'> size="sm" value={cat} onChange={setCat} options={[
                  { value: 'all', label: t('all'), count: mine.length },
                  ...CATS.map((c) => ({ value: c, label: te(c), count: mine.filter((e) => e.category === c).length })),
                ]} />
              </div>
              {cat !== 'all' && <p className="hint num" style={{ margin: 0 }}>{t('paidTotal')}: <b>{fmt.money(byCat(cat), currency)}</b></p>}
              <DataTable<ExpenseRow> rows={rows} onRow={setDetail} empty={t('empty')} search={(e) => `${e.description} ${e.payee ?? ''} ${e.vendorName ?? ''} ${e.teamMemberName ?? ''} ${e.projectName} ${e.reference ?? ''} ${e.orderNumber ?? ''}`} initialSort={{ key: 'date', dir: -1 }}
                cols={[
                  { key: 'date', label: tc('date'), sort: (e) => e.date, render: (e) => <span className="num">{fmt.date(e.date)}</span> },
                  { key: 'desc', label: t('description'), render: (e) => (
                    <div style={{ opacity: e.status === 'REVERSED' ? 0.6 : 1 }}>
                      <div style={{ fontWeight: 500 }}>{e.description}</div>
                      <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{[e.vendorName ?? e.teamMemberName ?? e.payee, te(e.category)].filter(Boolean).join(' · ')}</div>
                    </div>
                  ) },
                  { key: 'proj', label: tc('project'), hideSm: true, sort: (e) => e.projectName ?? '', render: (e) => <span><CompanyTag id={e.companyId} />{e.projectName}</span> },
                  { key: 'ord', label: t('order'), hideSm: true, render: (e) => e.orderNumber ? <span className="num badge plain">{e.orderNumber}</span> : <span className="sub">—</span> },
                  { key: 'amt', label: tc('amount'), align: 'r', sort: (e) => Number(e.amount), render: (e) => <span className="num" style={{ fontWeight: 600, textDecoration: e.status === 'REVERSED' ? 'line-through' : undefined }}>{fmt.money(e.amount, e.currency ?? 'COP')}</span> },
                  { key: 'st', label: tc('status'), sort: (e) => e.status, render: (e) => <Badge value={e.status} label={tes(e.status)} /> },
                ]} />
              <p className="hint" style={{ margin: 0 }}>{t('notBank')}</p>
            </div>
          )
        ) : tab === 'team' ? (
          team.error ? <ErrorState onRetry={() => team.mutate()} /> : !team.data ? <LoadingCards n={3} /> : (
            <Stagger style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))' }}>
              {team.data.map((m) => (
                <Item key={m.id}>
                  <div className="card card-pad lift" style={{ display: 'grid', gap: 14, height: '100%', opacity: m.active ? 1 : 0.6 }}>
                    <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                      <span className="avatar" style={{ width: 44, height: 44, borderRadius: 14 }}>{m.name.split(' ').map((x) => x[0]).slice(0, 2).join('')}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 650 }}>{m.name}</div>
                        <div style={{ fontSize: 13, color: 'var(--muted)' }}>{[m.specialty, m.engagement && teng(m.engagement)].filter(Boolean).join(' · ') || '—'}</div>
                      </div>
                      {can && <button className="btn btn-quiet btn-icon btn-sm" aria-label={tc('edit')} onClick={() => setMember(m)}><Pencil size={14} /></button>}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{t('paidCop')}</div><div className="num" style={{ fontWeight: 650, fontSize: 16, whiteSpace: 'nowrap' }}>{fmt.compact(m.paidCop ?? 0, 'COP')}</div></div>
                      <div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{t('paidUsd')}</div><div className="num" style={{ fontWeight: 650, fontSize: 16, whiteSpace: 'nowrap' }}>{fmt.compact(m.paidUsd ?? 0, 'USD')}</div></div>
                    </div>
                    {m.active && (canPay || canOrder) && (
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {canOrder && <button className="btn btn-ghost btn-sm" onClick={() => setOrder({ mode: 'new', type: 'EXPENSE', teamMemberId: m.id })}><ClipboardList size={14} />{t('requestFees')}</button>}
                        {canPay && <button className="btn btn-ghost btn-sm" onClick={() => setPay({ memberId: m.id })}><Banknote size={14} />{t('payTeam')}</button>}
                      </div>
                    )}
                  </div>
                </Item>
              ))}
              {can && (
                <Item>
                  <button className="card plain-btn add-card" onClick={() => setMember('new')}><UserPlus size={20} />{t('newMember')}</button>
                </Item>
              )}
            </Stagger>
          )
        ) : (
          vendors.error ? <ErrorState onRetry={() => vendors.mutate()} /> : !vendors.data ? <LoadingCards n={3} /> : (
            <DataTable<VendorRow> rows={vendors.data} onRow={can ? setVendor : undefined} empty={t('vendorsEmpty')} search={(v) => `${v.name} ${v.taxId ?? ''} ${v.category ?? ''} ${v.contact ?? ''}`} initialSort={{ key: 'paid', dir: -1 }}
              cols={[
                { key: 'n', label: tc('name'), sort: (v) => v.name, render: (v) => (
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center', opacity: v.active ? 1 : 0.6 }}>
                    <span className="sup-ico"><Building2 size={15} /></span>
                    <div><div style={{ fontWeight: 600 }}><CompanyTag id={v.companyId} />{v.name}</div><div className="sub num" style={{ fontSize: 12.5 }}>{v.taxId ?? '—'}</div></div>
                  </div>
                ) },
                { key: 'c', label: t('vendorCategory'), hideSm: true, sort: (v) => v.category ?? '', render: (v) => v.category ?? '—' },
                { key: 'k', label: t('contact'), hideSm: true, render: (v) => <div style={{ fontSize: 13 }}>{v.contact ?? '—'}{v.email && <div className="sub">{v.email}</div>}</div> },
                { key: 't', label: t('terms'), hideSm: true, render: (v) => v.paymentTerms ?? '—' },
                { key: 'paid', label: t('paidTotal'), align: 'r', sort: (v) => paidOf(v), render: (v) => <span className="num" style={{ fontWeight: 600 }}>{fmt.money(paidOf(v), currency)}</span> },
              ]} />
          )
        )}
      </Fade>
      <ExpenseDrawer canPay={canPay} open={exp} onClose={() => setExp(false)} category={cat === 'all' ? undefined : cat} onDone={refresh} />
      <ExpenseDialog e={detail} can={can} canPay={canPay} onClose={() => setDetail(null)} onDone={() => { refresh(); setDetail(null); }} />
      <TeamPaymentDrawer open={!!pay} onClose={() => setPay(null)} memberId={pay?.memberId} onDone={refresh} />
      <MemberDialog value={member} onClose={() => setMember(null)} onDone={refresh} />
      <VendorDialog value={vendor} onClose={() => setVendor(null)} onDone={refresh} />
      <OrderForm value={order} onClose={() => setOrder(null)} onDone={refresh} />
      {/* The team tab notes how many people are active. */}
      {s && tab === 'team' && <p className="hint" style={{ marginTop: 16 }}><Users size={13} style={{ verticalAlign: -2 }} /> {t('kpiTeam')}: <b className="num">{s.team}</b> · <Coins size={13} style={{ verticalAlign: -2 }} /> {t('teamPaymentHint')}</p>}
    </>
  );
}

/** Expense detail: its order, and the dated reversal of a paid cost (or paying / deleting a pending one). */
function ExpenseDialog({ e, can, canPay, onClose, onDone }: { e: ExpenseRow | null; can: boolean; canPay: boolean; onClose(): void; onDone(): void }) {
  const t = useTranslations('costs');
  const tc = useTranslations('common');
  const te = useTranslations('enums.expenseCategory');
  const tes = useTranslations('enums.expenseStatus');
  const tm = useTranslations('enums.method');
  const fmt = useFmt();
  const toast = useToast();
  const errText = useErrorText();
  const [mode, setMode] = useState<'view' | 'reverse' | 'pay'>('view');
  const f = useForm({ reason: '', date: todayBogota(), reference: '', method: 'Transferencia' });
  const [seen, setSeen] = useState<string | null>(null);
  if ((e?.id ?? null) !== seen) {
    setSeen(e?.id ?? null);
    if (e) { setMode('view'); f.setValues({ reason: '', date: todayBogota(), reference: e.reference ?? '', method: 'Transferencia' }); f.setFormError(null); }
  }
  if (!e) return <Dialog open={false} onClose={onClose} title="">{null}</Dialog>;
  const c = e.currency ?? 'COP';
  const v = f.values;
  const remove = async () => {
    try { await api(`/expenses/${e.id}`, { method: 'DELETE' }); toast(t('deleted')); onDone(); } catch (x) { toast(errText(x), 'error'); }
  };
  return (
    <Dialog open={!!e} onClose={onClose} title={mode === 'reverse' ? t('reverseTitle') : mode === 'pay' ? t('markPaid') : e.description}
      footer={mode === 'view' ? <>
        {can && e.status === 'PENDING' && <button className="btn btn-quiet" style={{ marginRight: 'auto' }} onClick={remove}><Trash2 size={15} />{t('deleteDraft')}</button>}
        <button className="btn btn-ghost" onClick={onClose}>{tc('close')}</button>
        {canPay && e.status === 'PENDING' && <button className="btn btn-primary" onClick={() => setMode('pay')}><Banknote size={15} />{t('markPaid')}</button>}
        {canPay && e.status === 'PAID' && <button className="btn btn-danger" onClick={() => setMode('reverse')}><Undo2 size={15} />{t('reverse')}</button>}
      </> : <>
        <button className="btn btn-ghost" onClick={() => setMode('view')}>{tc('cancel')}</button>
        <button className={`btn ${mode === 'reverse' ? 'btn-danger' : 'btn-primary'}`} disabled={f.busy || (mode === 'reverse' ? v.reason.trim().length < 5 : v.reference.trim().length < 2)} onClick={async () => {
          const ok = mode === 'reverse'
            ? await f.submit(() => api(`/expenses/${e.id}/reverse`, { body: { reason: v.reason.trim(), date: v.date } }), tc('saved'))
            : await f.submit(() => api(`/expenses/${e.id}`, { method: 'PATCH', body: { status: 'PAID', reference: v.reference.trim(), method: v.method, date: v.date } }), tc('saved'));
          if (ok) onDone();
        }}>{mode === 'reverse' ? t('reverse') : t('markPaid')}</button>
      </>}>
      {mode === 'view' ? (
        <div style={{ display: 'grid', gap: 4 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 10 }}>
            <Badge value={e.status} label={tes(e.status)} /><span className="badge plain">{te(e.category)}</span>
            <b className="num" style={{ marginLeft: 'auto', fontSize: 20 }}>{fmt.money(e.amount, c)}</b>
          </div>
          <Kv k={tc('project')} v={<ModuleLink className="link-teal" href={`/projects/${e.projectId}?tab=finance`}>{e.projectName}</ModuleLink>} />
          <Kv k={tc('date')} v={<span className="num">{fmt.date(e.date)}</span>} />
          <Kv k={t('payee')} v={e.vendorName ?? e.teamMemberName ?? e.payee ?? '—'} />
          <Kv k={t('reference')} v={<span className="num">{e.reference ?? '—'}</span>} />
          {e.orderNumber && <Kv k={t('order')} v={<ModuleLink className="link-teal num" href={`/orders?open=${e.orderId}`}>{e.orderNumber}</ModuleLink>} />}
          {e.notes && <p style={{ margin: '8px 0 0', color: 'var(--muted)', fontSize: 14, whiteSpace: 'pre-wrap' }}>{e.notes}</p>}
          {e.status === 'REVERSED' && e.reversalReason && (
            <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, background: 'var(--berry-soft)', color: 'var(--berry)', fontSize: 13.5 }}>{t('reversed', { date: fmt.date(e.reversalDate), reason: e.reversalReason })}</div>
          )}
        </div>
      ) : mode === 'reverse' ? (
        <div style={{ display: 'grid', gap: 14 }}>
          <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14 }}>{t('reverseText')}</p>
          <Field label={tc('date')}><DateInput min={e.date} max={todayBogota()} value={v.date} onChange={(x) => f.set('date', x.target.value)} /></Field>
          <Field label={t('reverse')}><textarea className="textarea" rows={3} autoFocus value={v.reason} onChange={(x) => f.set('reason', x.target.value)} /></Field>
          <FormError text={f.formError} />
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          <Grid>
            <Field label={t('reference')} hint={t('referenceHint')}><input className="input" autoFocus value={v.reference} onChange={(x) => f.set('reference', x.target.value)} /></Field>
            <Field label={tc('date')}><DateInput max={todayBogota()} value={v.date} onChange={(x) => f.set('date', x.target.value)} /></Field>
          </Grid>
          <Field label={t('method')}><Select value={v.method} onChange={(x) => f.set('method', x.target.value)}>{METHODS.map((m) => <option key={m} value={m}>{tm(m)}</option>)}</Select></Field>
          <FormError text={f.formError} />
        </div>
      )}
    </Dialog>
  );
}

function MemberDialog({ value, onClose, onDone }: { value: TeamMember | 'new' | null; onClose(): void; onDone(): void }) {
  const t = useTranslations('costs');
  const tc = useTranslations('common');
  const tk = useTranslations('clients');
  const teng = useTranslations('enums.engagement');
  const edit = value && value !== 'new' ? value : null;
  const f = useForm({ name: '', specialty: '', email: '', taxId: '', engagement: 'CONTRACTOR' as Engagement, active: true });
  const [key, setKey] = useState<string | null>(null);
  const k = value === 'new' ? 'new' : edit?.id ?? null;
  if (k !== key) { setKey(k); f.setValues({ name: edit?.name ?? '', specialty: edit?.specialty ?? '', email: edit?.email ?? '', taxId: edit?.taxId ?? '', engagement: edit?.engagement ?? 'CONTRACTOR', active: edit?.active ?? true }); f.setFormError(null); }
  return (
    <Dialog open={!!value} onClose={onClose} title={edit ? edit.name : t('newMember')}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button>
        <button className="btn btn-primary" disabled={f.busy} onClick={async () => {
          const v = f.values;
          const body = { name: v.name, specialty: v.specialty || null, email: v.email || null, taxId: v.taxId || null, engagement: v.engagement, active: v.active };
          const ok = await f.submit(() => api(edit ? `/team/${edit.id}` : '/team', { method: edit ? 'PATCH' : 'POST', body }), tc('saved'));
          if (ok) { onDone(); onClose(); }
        }}>{tc('save')}</button></>}>
      <div style={{ display: 'grid', gap: 14 }}>
        <Field label={tc('name')} error={f.errors.name}><input className="input" autoFocus value={f.values.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Grid>
          <Field label={t('specialty')} optional><input className="input" value={f.values.specialty} onChange={(e) => f.set('specialty', e.target.value)} /></Field>
          <Field label={t('engagement')}>
            <Select value={f.values.engagement} onChange={(e) => f.set('engagement', e.target.value as Engagement)}>{ENGAGEMENTS.map((x) => <option key={x} value={x}>{teng(x)}</option>)}</Select>
          </Field>
        </Grid>
        <Grid>
          <Field label={tk('email')} optional error={f.errors.email}><input className="input" type="email" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} /></Field>
          <Field label={tk('taxId')} optional><input className="input num" value={f.values.taxId} onChange={(e) => f.set('taxId', e.target.value)} /></Field>
        </Grid>
        {edit && <label className="switch-row"><input type="checkbox" checked={f.values.active} onChange={(e) => f.set('active', e.target.checked)} /><span>{t('active')}</span></label>}
        <FormError text={f.formError} />
      </div>
    </Dialog>
  );
}

function VendorDialog({ value, onClose, onDone }: { value: VendorRow | 'new' | null; onClose(): void; onDone(): void }) {
  const t = useTranslations('costs');
  const tc = useTranslations('common');
  const tk = useTranslations('clients');
  const edit = value && value !== 'new' ? value : null;
  const blank = () => ({ name: edit?.name ?? '', taxId: edit?.taxId ?? '', category: edit?.category ?? '', contact: edit?.contact ?? '', email: edit?.email ?? '', phone: edit?.phone ?? '', paymentTerms: edit?.paymentTerms ?? '', active: edit?.active ?? true });
  const f = useForm(blank());
  const [key, setKey] = useState<string | null>(null);
  const k = value === 'new' ? 'new' : edit?.id ?? null;
  if (k !== key) { setKey(k); f.setValues(blank()); f.setFormError(null); }
  const v = f.values;
  return (
    <Dialog open={!!value} onClose={onClose} title={edit ? edit.name : t('newVendor')}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button>
        <button className="btn btn-primary" disabled={f.busy || v.name.trim().length < 2} onClick={async () => {
          const body = { name: v.name, taxId: v.taxId || null, category: v.category || null, contact: v.contact || null, email: v.email || null, phone: v.phone || null, paymentTerms: v.paymentTerms || null, active: v.active };
          const ok = await f.submit(() => api(edit ? `/vendors/${edit.id}` : '/vendors', { method: edit ? 'PATCH' : 'POST', body }), tc('saved'));
          if (ok) { onDone(); onClose(); }
        }}>{tc('save')}</button></>}>
      <div style={{ display: 'grid', gap: 14 }}>
        <Field label={tc('name')} error={f.errors.name}><input className="input" autoFocus value={v.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Grid>
          <Field label={t('taxId')} optional><input className="input num" value={v.taxId} onChange={(e) => f.set('taxId', e.target.value)} /></Field>
          <Field label={t('vendorCategory')} optional><input className="input" value={v.category} onChange={(e) => f.set('category', e.target.value)} /></Field>
        </Grid>
        <Grid>
          <Field label={t('contact')} optional><input className="input" value={v.contact} onChange={(e) => f.set('contact', e.target.value)} /></Field>
          <Field label={t('phone')} optional><input className="input num" value={v.phone} onChange={(e) => f.set('phone', e.target.value)} /></Field>
        </Grid>
        <Grid>
          <Field label={tk('email')} optional error={f.errors.email}><input className="input" type="email" value={v.email} onChange={(e) => f.set('email', e.target.value)} /></Field>
          <Field label={t('terms')} optional><input className="input" value={v.paymentTerms} onChange={(e) => f.set('paymentTerms', e.target.value)} placeholder="30 días" /></Field>
        </Grid>
        {edit && <label className="switch-row"><input type="checkbox" checked={v.active} onChange={(e) => f.set('active', e.target.checked)} /><span>{t('active')}</span></label>}
        <FormError text={f.formError} />
      </div>
    </Dialog>
  );
}
