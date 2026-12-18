'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { Banknote, Pencil, Plus, UserPlus } from 'lucide-react';
import { canWrite } from '@lupa/core';
import { api } from '@/lib/api';
import { useForm } from '@/lib/form';
import { useFmt, usePrefs } from '@/lib/providers';
import type { ExpenseRow, PaymentRow, TeamMember } from '@/lib/types';
import { useMe } from '@/components/shell';
import { ExpenseDrawer, TeamPaymentDrawer } from '@/components/forms';
import { Badge, DataTable, Dialog, ErrorState, Fade, Field, FormError, Grid, Item, LoadingCards, PageHeader, Stagger, Tabs } from '@/components/ui';
import { CompanyTag } from '@/components/company';

export default function Costs() {
  const t = useTranslations('costs');
  const tc = useTranslations('common');
  const te = useTranslations('enums.expenseCategory');
  const fmt = useFmt();
  const { currency } = usePrefs();
  const me = useMe();
  const can = !!me && canWrite(me.user.role, 'costs');
  const [tab, setTab] = useState<'expenses' | 'team'>('expenses');
  const [exp, setExp] = useState(false);
  const [pay, setPay] = useState<{ memberId?: string } | null>(null);
  const [member, setMember] = useState<TeamMember | 'new' | null>(null);
  const expenses = useSWR<ExpenseRow[]>('/expenses');
  const team = useSWR<TeamMember[]>('/team');
  const outs = useSWR<PaymentRow[]>('/payments?direction=OUT');
  const rows = useMemo(() => (expenses.data ?? []).filter((e) => (e.currency ?? 'COP') === currency), [expenses.data, currency]);
  const byCat = useMemo(() => {
    const m = new Map<ExpenseRow['category'], number>();
    rows.filter((e) => e.status !== 'REJECTED').forEach((e) => m.set(e.category, (m.get(e.category) ?? 0) + Number(e.amount)));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);
  const totalCost = byCat.reduce((a, [, v]) => a + v, 0);
  const paidBy = (id: string) => (outs.data ?? []).filter((p) => p.teamMemberId === id && p.status !== 'REVERSED' && (p.currency ?? 'COP') === currency).reduce((a, p) => a + Number(p.amount), 0);
  const refresh = () => { expenses.mutate(); outs.mutate(); team.mutate(); };

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={can && (
        <>
          <button className="btn btn-ghost" onClick={() => setPay({})}><Banknote size={16} />{t('payTeam')}</button>
          <button className="btn btn-primary" onClick={() => setExp(true)}><Plus size={16} />{t('newExpense')}</button>
        </>
      )} />
      <div style={{ marginBottom: 20 }}>
        <Tabs<'expenses' | 'team'> value={tab} onChange={setTab} tabs={[{ value: 'expenses', label: t('expenses'), count: rows.length || undefined }, { value: 'team', label: t('team'), count: team.data?.length || undefined }]} />
      </div>
      <Fade k={tab}>
        {tab === 'expenses' ? (
          expenses.error ? <ErrorState onRetry={() => expenses.mutate()} /> : !expenses.data ? <LoadingCards n={3} /> : (
            <div style={{ display: 'grid', gap: 18 }}>
              {byCat.length > 0 && (
                <div className="card card-pad">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 14 }}>
                    <span className="card-t">{tc('total')}</span><span className="serif num" style={{ fontSize: 24 }}>{fmt.money(totalCost, currency)}</span>
                  </div>
                  <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))' }}>
                    {byCat.map(([k, v]) => (
                      <div key={k}>
                        <div style={{ fontSize: 13, color: 'var(--muted)' }}>{te(k)}</div>
                        <div className="num" style={{ fontWeight: 650, fontSize: 17 }}>{fmt.compact(v, currency)}</div>
                        <div style={{ height: 4, borderRadius: 9, background: 'var(--bg-2)', marginTop: 6, overflow: 'hidden' }}><i style={{ display: 'block', height: '100%', width: `${(v / totalCost) * 100}%`, background: k === 'STAFF' ? 'var(--teal)' : 'var(--berry)', borderRadius: 9, transition: 'width .8s' }} /></div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <DataTable rows={rows} search={(e) => `${e.description} ${e.payee ?? ''} ${e.teamMemberName ?? ''} ${e.projectName}`} initialSort={{ key: 'date', dir: -1 }}
                cols={[
                  { key: 'date', label: tc('date'), sort: (e) => e.date, render: (e) => <span className="num">{fmt.date(e.date)}</span> },
                  { key: 'proj', label: tc('project'), sort: (e) => e.projectName ?? '', render: (e) => <span><CompanyTag id={e.companyId} /><Link className="link-teal" href={`/projects/${e.projectId}?tab=costs`}>{e.projectName}</Link></span> },
                  { key: 'cat', label: t('category'), sort: (e) => e.category, render: (e) => <Badge value={e.category === 'STAFF' ? 'teal' : 'plain'} label={te(e.category)} /> },
                  { key: 'desc', label: t('description'), render: (e) => <div><div style={{ fontWeight: 500 }}>{e.description}</div>{(e.teamMemberName || e.payee) && <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{e.teamMemberName ?? e.payee}</div>}</div> },
                  { key: 'amt', label: tc('amount'), align: 'r', sort: (e) => Number(e.amount), render: (e) => <span className="num" style={{ fontWeight: 600 }}>{fmt.money(e.amount, e.currency ?? 'COP')}</span> },
                ]} />
            </div>
          )
        ) : (
          team.error ? <ErrorState onRetry={() => team.mutate()} /> : !team.data ? <LoadingCards n={3} /> : (
            <Stagger style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))' }}>
              {team.data.map((m) => (
                <Item key={m.id}>
                  <div className="card card-pad lift" style={{ display: 'grid', gap: 14, height: '100%', opacity: m.active ? 1 : 0.6 }}>
                    <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                      <span className="avatar" style={{ width: 44, height: 44, borderRadius: 14 }}>{m.name.split(' ').map((s) => s[0]).slice(0, 2).join('')}</span>
                      <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 650 }}>{m.name}</div><div style={{ fontSize: 13, color: 'var(--muted)' }}>{m.specialty ?? '—'}</div></div>
                      {can && <button className="btn btn-quiet btn-icon btn-sm" aria-label={tc('edit')} onClick={() => setMember(m)}><Pencil size={14} /></button>}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
                      <div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{t('paidTotal')}</div><div className="num" style={{ fontWeight: 650, fontSize: 19, whiteSpace: 'nowrap' }}>{fmt.money(paidBy(m.id), currency)}</div></div>
                      {can && m.active && <button className="btn btn-ghost btn-sm" onClick={() => setPay({ memberId: m.id })}><Banknote size={14} />{t('payTeam')}</button>}
                    </div>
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
        )}
      </Fade>
      <ExpenseDrawer open={exp} onClose={() => setExp(false)} onDone={refresh} />
      <TeamPaymentDrawer open={!!pay} onClose={() => setPay(null)} memberId={pay?.memberId} onDone={refresh} />
      <MemberDialog value={member} onClose={() => setMember(null)} onDone={refresh} />
    </>
  );
}

function MemberDialog({ value, onClose, onDone }: { value: TeamMember | 'new' | null; onClose(): void; onDone(): void }) {
  const t = useTranslations('costs');
  const tc = useTranslations('common');
  const tk = useTranslations('clients');
  const edit = value && value !== 'new' ? value : null;
  const f = useForm({ name: '', specialty: '', email: '', taxId: '', active: true });
  const [key, setKey] = useState<string | null>(null);
  const k = value === 'new' ? 'new' : edit?.id ?? null;
  if (k !== key) { setKey(k); f.setValues({ name: edit?.name ?? '', specialty: edit?.specialty ?? '', email: edit?.email ?? '', taxId: edit?.taxId ?? '', active: edit?.active ?? true }); f.setFormError(null); }
  return (
    <Dialog open={!!value} onClose={onClose} title={edit ? edit.name : t('newMember')}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button>
        <button className="btn btn-primary" disabled={f.busy} onClick={async () => {
          const v = f.values;
          const body = { name: v.name, specialty: v.specialty || null, email: v.email || null, taxId: v.taxId || null, active: v.active };
          const ok = await f.submit(() => api(edit ? `/team/${edit.id}` : '/team', { method: edit ? 'PATCH' : 'POST', body }), tc('saved'));
          if (ok) { onDone(); onClose(); }
        }}>{tc('save')}</button></>}>
      <div style={{ display: 'grid', gap: 14 }}>
        <Field label={tc('name')} error={f.errors.name}><input className="input" autoFocus value={f.values.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Field label={t('specialty')} optional><input className="input" value={f.values.specialty} onChange={(e) => f.set('specialty', e.target.value)} /></Field>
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
