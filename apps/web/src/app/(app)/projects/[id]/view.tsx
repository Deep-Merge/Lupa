'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { ArrowLeft, Banknote, Download, FilePlus2, FileText, Pencil, Plus, ReceiptText, UploadCloud, UserPlus, Users, X } from 'lucide-react';
import { canWrite, seesMoney, type Currency } from '@lupa/core';
import { api, withCompany } from '@/lib/api';
import { useForm } from '@/lib/form';
import { todayBogota, useErrorText, useFmt, useToast } from '@/lib/providers';
import type { BillRow, DocumentKind, DocumentRow, InstalmentRow, PaymentRow, ProjectDetail, User } from '@/lib/types';
import { useMe } from '@/components/shell';
import { BillPanel } from '@/components/bill-panel';
import { ExpenseDrawer, InstalmentDrawer, PaymentDrawer, TeamPaymentDrawer, UploadDrawer } from '@/components/forms';
import { PaymentActions } from '@/components/payment-actions';
import { ProjectDrawer } from '@/components/project-form';
import { Badge, Counter, DataTable, Dialog, Drawer, Empty, ErrorState, Fade, Field, FormError, Grid, Item, Kv, LoadingCards, PaymentBadge, Progress, RiskBadge, Stagger, StateBadge, Tabs } from '@/components/ui';
import { Select } from '@/components/select';
import { DateInput } from '@/components/date-input';

type Tab = 'summary' | 'billing' | 'costs' | 'documents';

export default function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useTranslations('projects');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.projectStatus');
  const sp = useSearchParams();
  const me = useMe();
  const role = me?.user.role;
  const money = role ? seesMoney(role) : false;
  const { data: p, error, mutate } = useSWR<ProjectDetail>(`/projects/${id}`);
  const [editing, setEditing] = useState(false);
  const tabs: Tab[] = money ? ['summary', 'billing', 'costs', 'documents'] : ['summary', 'documents'];
  const q = sp.get('tab') as Tab | null;
  const tab: Tab = q && tabs.includes(q) ? q : 'summary';
  const setTab = (v: Tab) => history.replaceState(null, '', `/projects/${id}${v === 'summary' ? '' : `?tab=${v}`}`); // instant: no server round trip

  const back = <Link href="/projects" className="link-quiet" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13.5, marginBottom: 10 }}><ArrowLeft size={14} />{t('title')}</Link>;
  if (error) return <>{back}<ErrorState onRetry={() => mutate()} /></>;
  if (!p) return <>{back}<LoadingCards n={4} /></>;

  const missing = p.documents.filter((d) => d.required && d.currentVersion === 0).length;
  return (
    <>
      <header style={{ marginBottom: 22 }}>
        {back}
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
              <span className="badge plain num">{p.code}</span>
              <Badge value={p.status === 'ACTIVE' ? 'teal' : p.status === 'PAUSED' ? 'amber' : 'plain'} label={ts(p.status)} />
              <RiskBadge risk={p.risk} />
              <span className="badge plain">{p.currency}</span>
            </div>
            <h1 className="page">{p.name}</h1>
            <p className="sub">{p.clientName}{p.leadName ? ` · ${t('lead')}: ${p.leadName}` : ''}</p>
          </div>
          {role && canWrite(role, 'projects') && <button className="btn btn-ghost" onClick={() => setEditing(true)}><Pencil size={15} />{tc('edit')}</button>}
        </div>
      </header>

      <div style={{ marginBottom: 22 }}>
        <Tabs value={tab} onChange={setTab} tabs={tabs.map((v) => ({
          value: v, label: t(`tabs.${v}`),
          count: v === 'billing' ? p.instalments?.filter((i) => i.state === 'OVERDUE').length || undefined : v === 'documents' ? missing || undefined : undefined,
        }))} />
      </div>

      <Fade k={tab}>
        {tab === 'summary' && <Summary p={p} money={money} onChange={() => mutate()} canEdit={!!role && canWrite(role, 'projects')} />}
        {tab === 'billing' && <Billing p={p} onChange={() => mutate()} canBill={!!role && canWrite(role, 'billing')} canPay={!!role && canWrite(role, 'payments')} />}
        {tab === 'costs' && <Costs p={p} onChange={() => mutate()} canEdit={!!role && canWrite(role, 'costs')} />}
        {tab === 'documents' && <Documents p={p} onChange={() => mutate()} canEdit={!!role && canWrite(role, 'documents')} />}
      </Fade>

      <ProjectDrawer open={editing} onClose={() => setEditing(false)} onDone={() => mutate()} project={p} />
    </>
  );
}

/* ───────── Summary ───────── */

function Summary({ p, money, canEdit, onChange }: { p: ProjectDetail; money: boolean; canEdit: boolean; onChange(): void }) {
  const t = useTranslations('projects');
  const td = useTranslations('dashboard');
  const tc = useTranslations('common');
  const tr = useTranslations('roles');
  const fmt = useFmt();
  const toast = useToast();
  const errText = useErrorText();
  const [adding, setAdding] = useState(false);
  const m = p.metrics;
  const c = p.currency;
  const n = Number;
  const budgetUse = m && n(m.costBudget) > 0 ? Math.round((n(m.cost) / n(m.costBudget)) * 100) : null;
  const collected = m && n(m.contracted) > 0 ? Math.round((n(m.applied) / n(m.contracted)) * 100) : 0;

  return (
    <Stagger style={{ display: 'grid', gap: 18 }}>
      {money && m && (
        <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))' }}>
          {[
            { k: t('value'), v: n(m.contracted), foot: <Progress value={collected} />, sub: `${t('collected')} ${collected}%` },
            { k: td('received'), v: n(m.received), sub: `${td('withholding')}: ${fmt.compact(m.withholding, c)}` },
            { k: td('receivable'), v: n(m.receivable), sub: n(m.overdue) > 0 ? `${td('overdue')}: ${fmt.compact(m.overdue, c)}` : `${td('toBill')}: ${fmt.compact(m.toBill, c)}`, hot: n(m.overdue) > 0 },
            { k: td('costs'), v: n(m.cost), foot: budgetUse !== null ? <Progress value={Math.min(100, budgetUse)} tone={budgetUse > 100 ? 'berry' : undefined} /> : undefined, sub: budgetUse !== null ? t('costVsBudget', { cost: `${budgetUse}%`, budget: fmt.compact(m.costBudget, c) }) : undefined },
          ].map((x) => (
            <Item key={x.k}>
              <div className="card card-pad" style={{ display: 'grid', gap: 10, height: '100%' }}>
                <span style={{ fontSize: 13.5, color: 'var(--muted)' }}>{x.k}</span>
                <span style={{ fontSize: 26, fontWeight: 650, letterSpacing: '-0.02em', color: x.hot ? 'var(--berry)' : undefined }}><Counter value={x.v} format={(v) => fmt.compact(v, c)} /></span>
                {x.foot}
                {x.sub && <span style={{ fontSize: 12.5, color: x.hot ? 'var(--berry)' : 'var(--muted)' }}>{x.sub}</span>}
              </div>
            </Item>
          ))}
        </div>
      )}
      <div className="grid-2e">
        <Item>
          <div className="card card-pad" style={{ height: '100%' }}>
            <div className="card-t" style={{ marginBottom: 8 }}>{tc('details')}</div>
            <Kv k={tc('client')} v={p.clientName} />
            <Kv k={t('contractInfo')} v={p.contractCode ? <Link className="link-teal" href={`/contracts?open=${p.contractId}`}>{p.contractCode} · {p.contractName}</Link> : t('noContract')} />
            <Kv k={t('start')} v={fmt.date(p.startDate)} />
            <Kv k={t('end')} v={fmt.date(p.endDate)} />
            <div style={{ padding: '14px 0 4px', display: 'grid', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}><span style={{ color: 'var(--muted)' }}>{t('progress')}</span><b className="num">{p.progress}%</b></div>
              <Progress value={p.progress} />
            </div>
            {p.description && <p style={{ margin: '16px 0 0', color: 'var(--muted)', fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{p.description}</p>}
          </div>
        </Item>
        <Item>
          <div className="card card-pad" style={{ height: '100%' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <div className="card-t">{t('members')}</div>
              {canEdit && <button className="btn btn-quiet btn-sm" onClick={() => setAdding(true)}><UserPlus size={14} />{t('addMember')}</button>}
            </div>
            {p.members.length === 0 ? <Empty text={tc('empty')} /> : (
              <motion.ul layout style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                <AnimatePresence initial={false}>
                  {p.members.map((u) => (
                    <motion.li key={u.id} layout initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 8 }}
                      style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
                      <span className="avatar">{u.name.split(' ').map((s) => s[0]).slice(0, 2).join('')}</span>
                      <span style={{ flex: 1 }}><span style={{ display: 'block', fontWeight: 600, fontSize: 14 }}>{u.name}</span><span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{tr(u.role)}</span></span>
                      {canEdit && <button className="btn btn-quiet btn-icon btn-sm" aria-label={tc('delete')} onClick={async () => {
                        try { await api(`/projects/${p.id}/members/${u.id}`, { method: 'DELETE' }); onChange(); } catch (e) { toast(errText(e), 'error'); }
                      }}><X size={14} /></button>}
                    </motion.li>
                  ))}
                </AnimatePresence>
              </motion.ul>
            )}
          </div>
        </Item>
      </div>
      <AddMember open={adding} onClose={() => setAdding(false)} p={p} onDone={onChange} />
    </Stagger>
  );
}

function AddMember({ open, onClose, p, onDone }: { open: boolean; onClose(): void; p: ProjectDetail; onDone(): void }) {
  const t = useTranslations('projects');
  const tc = useTranslations('common');
  const tr = useTranslations('roles');
  const { data: users } = useSWR<(User & { status: string })[]>(open ? '/users' : null);
  const f = useForm({ userId: '' });
  const options = users?.filter((u) => u.status === 'ACTIVE' && !p.members.some((m) => m.id === u.id)) ?? [];
  return (
    <Dialog open={open} onClose={onClose} title={t('addMember')}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button>
        <button className="btn btn-primary" disabled={!f.values.userId || f.busy} onClick={async () => {
          const ok = await f.submit((v) => api(`/projects/${p.id}/members`, { body: v }), tc('saved'));
          if (ok) { f.set('userId', ''); onDone(); onClose(); }
        }}>{tc('add')}</button></>}>
      <div style={{ display: 'grid', gap: 12 }}>
        <Field label={<span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Users size={14} />{t('members')}</span>}>
          <Select value={f.values.userId} onChange={(e) => f.set('userId', e.target.value)}>
            <option value="" disabled>—</option>
            {options.map((u) => <option key={u.id} value={u.id}>{u.name} · {tr(u.role)}</option>)}
          </Select>
        </Field>
        <FormError text={f.formError} />
      </div>
    </Dialog>
  );
}

/* ───────── Collections: plan, bills, payments ───────── */

function Billing({ p, canBill, canPay, onChange }: { p: ProjectDetail; canBill: boolean; canPay: boolean; onChange(): void }) {
  const t = useTranslations('projects');
  const td = useTranslations('dashboard');
  const tb = useTranslations('billing');
  const tp = useTranslations('payments');
  const tc = useTranslations('common');
  const fmt = useFmt();
  const toast = useToast();
  const errText = useErrorText();
  const c: Currency = p.currency;
  const [addInst, setAddInst] = useState(false);
  const [pay, setPay] = useState<{ instalmentId?: string } | null>(null);
  const [openBill, setOpenBill] = useState<BillRow | null>(null);
  const instalments = p.instalments ?? [];
  const bills = (p.bills ?? []).map((b) => ({ ...b, instalmentName: instalments.find((i) => i.id === b.instalmentId)?.name }));
  const activeBill = (i: InstalmentRow) => bills.find((b) => b.instalmentId === i.id && b.status !== 'CANCELLED');
  const total = instalments.filter((i) => i.status !== 'CANCELLED').reduce((a, i) => a + Number(i.amount), 0);
  const planned = Number(p.amount ?? 0);

  const run = async (fn: () => Promise<unknown>) => { try { await fn(); toast(tc('saved')); onChange(); } catch (e) { toast(errText(e), 'error'); } };
  const shownBill = openBill ? bills.find((b) => b.id === openBill.id) ?? null : null;

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <section className="card" style={{ overflow: 'hidden' }}>
        <div className="card-h">
          <div>
            <div className="card-t">{t('plan')}</div>
            <div className="card-s">{fmt.money(total, c)} {tc('of')} {fmt.money(planned, c)}</div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {canPay && <button className="btn btn-ghost btn-sm" onClick={() => setPay({})}><Banknote size={15} />{t('registerPayment')}</button>}
            {canBill && <button className="btn btn-primary btn-sm" onClick={() => setAddInst(true)}><Plus size={15} />{t('addInstalment')}</button>}
          </div>
        </div>
        <div style={{ padding: '2px 22px 14px' }}><Progress value={planned > 0 ? Math.min(100, (total / planned) * 100) : 0} /></div>
        {instalments.length === 0 ? <Empty text={tc('empty')} /> : (
          <div className="tbl-wrap thin">
            <table className="tbl stack">
              <thead><tr><th>{t('instalment')}</th><th>{t('dueDate')}</th><th className="r">{tc('amount')}</th><th className="r">{t('settled')}</th><th className="r">{td('balance')}</th><th>{tc('status')}</th><th className="r">{tc('actions')}</th></tr></thead>
              <tbody>
                {instalments.map((i) => {
                  const bill = activeBill(i);
                  return (
                    <tr key={i.id} style={{ opacity: i.status === 'CANCELLED' ? 0.5 : 1 }}>
                      <td data-l=""><b>{i.name}</b><div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{bill ? <button className="link-teal plain-btn" onClick={() => setOpenBill(bill)}>{bill.number}</button> : `${t('issueDate')} ${fmt.date(i.issueDate)}`}</div></td>
                      <td data-l={t('dueDate')} className="num">{fmt.date(i.dueDate)}</td>
                      <td data-l={tc('amount')} className="r num">{fmt.money(i.amount, c)}</td>
                      <td data-l={t('settled')} className="r num" style={{ color: 'var(--muted)' }}>{fmt.money(i.settled, c)}</td>
                      <td data-l={td('balance')} className="r num" style={{ fontWeight: 600, color: i.state === 'OVERDUE' ? 'var(--berry)' : undefined }}>{fmt.money(i.balance, c)}</td>
                      <td data-l={tc('status')}><StateBadge state={i.state} /></td>
                      <td data-l="" className="r">
                        <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          {canBill && i.status !== 'CANCELLED' && !bill && i.state !== 'PAID' && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api('/bills', { body: { instalmentId: i.id, issueDate: todayBogota() } }))}><FilePlus2 size={14} />{t('makeBill')}</button>}
                          {canPay && ['ISSUED', 'PARTIAL', 'OVERDUE'].includes(i.state) && <button className="btn btn-ghost btn-sm" onClick={() => setPay({ instalmentId: i.id })}><Banknote size={14} />{tp('new')}</button>}
                          {canBill && i.status === 'PLANNED' && <button className="btn btn-quiet btn-sm" onClick={() => run(() => api(`/instalments/${i.id}`, { method: 'PATCH', body: { status: 'CANCELLED' } }))}>{t('cancelInstalment')}</button>}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {bills.length > 0 && (
        <section>
          <h2 className="section-t">{tb('title')}</h2>
          <Stagger style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 360px), 1fr))' }}>
            {bills.map((b) => (
              <Item key={b.id}>
                <div className="card card-pad" style={{ height: '100%', opacity: b.status === 'CANCELLED' ? 0.6 : 1 }}>
                  <BillPanel bill={b} currency={c} canEdit={canBill} onDone={onChange} />
                </div>
              </Item>
            ))}
          </Stagger>
        </section>
      )}

      <section>
        <h2 className="section-t">{tp('title')}</h2>
        <DataTable rows={(p.payments ?? []).filter((x) => x.direction === 'IN')} initialSort={{ key: 'date', dir: -1 }} cols={[
          { key: 'date', label: tc('date'), sort: (x) => x.date, render: (x) => <span className="num">{fmt.date(x.date)}</span> },
          { key: 'inst', label: t('instalment'), render: (x) => instalments.find((i) => i.id === x.instalmentId)?.name ?? '—' },
          { key: 'ref', label: tp('reference'), render: (x) => <span className="num">{x.reference}</span> },
          { key: 'amt', label: tc('amount'), align: 'r', sort: (x) => Number(x.amount), render: (x) => <span className="num" style={{ fontWeight: 600, textDecoration: x.status === 'REVERSED' ? 'line-through' : undefined }}>{fmt.money(x.amount, c)}</span> },
          { key: 'wh', label: tp('withholding'), align: 'r', render: (x) => <span className="num" style={{ color: 'var(--muted)' }}>{Number(x.withholding) > 0 ? fmt.money(x.withholding, c) : '—'}</span> },
          { key: 'st', label: tc('status'), render: (x) => <span title={x.reversalReason ?? undefined}><PaymentBadge status={x.status} /></span> },
          ...(canPay ? [{ key: 'act', label: '', align: 'r' as const, render: (x: PaymentRow) => <PaymentActions p={x} onDone={onChange} /> }] : []),
        ]} />
      </section>

      <InstalmentDrawer open={addInst} onClose={() => setAddInst(false)} projectId={p.id} currency={c} onDone={onChange} />
      <PaymentDrawer open={!!pay} onClose={() => setPay(null)} projectId={p.id} instalmentId={pay?.instalmentId} onDone={onChange} />
      <Drawer open={!!shownBill} onClose={() => setOpenBill(null)} title={shownBill?.number ?? ''} sub={p.name}>
        {shownBill && <BillPanel bill={shownBill} currency={c} canEdit={canBill} onDone={onChange} />}
      </Drawer>
    </div>
  );
}

/* ───────── Payments and costs ───────── */

function Costs({ p, canEdit, onChange }: { p: ProjectDetail; canEdit: boolean; onChange(): void }) {
  const t = useTranslations('projects');
  const tk = useTranslations('costs');
  const tc = useTranslations('common');
  const te = useTranslations('enums.expenseCategory');
  const fmt = useFmt();
  const c = p.currency;
  const [exp, setExp] = useState(false);
  const [team, setTeam] = useState(false);
  const outs = (p.payments ?? []).filter((x) => x.direction === 'OUT');
  return (
    <div style={{ display: 'grid', gap: 20 }}>
      {canEdit && (
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" onClick={() => setTeam(true)}><Users size={15} />{t('payTeam')}</button>
          <button className="btn btn-primary" onClick={() => setExp(true)}><ReceiptText size={15} />{t('addExpense')}</button>
        </div>
      )}
      <section>
        <h2 className="section-t">{t('expenses')}</h2>
        <DataTable rows={p.expenses ?? []} initialSort={{ key: 'date', dir: -1 }} cols={[
          { key: 'date', label: tc('date'), sort: (x) => x.date, render: (x) => <span className="num">{fmt.date(x.date)}</span> },
          { key: 'cat', label: tk('category'), sort: (x) => x.category, render: (x) => <Badge value={x.category === 'STAFF' ? 'teal' : 'plain'} label={te(x.category)} /> },
          { key: 'desc', label: tk('description'), render: (x) => <div><div style={{ fontWeight: 500 }}>{x.description}</div>{(x.payee || x.teamMemberName) && <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{x.teamMemberName ?? x.payee}</div>}</div> },
          { key: 'amt', label: tc('amount'), align: 'r', sort: (x) => Number(x.amount), render: (x) => <span className="num" style={{ fontWeight: 600 }}>{fmt.money(x.amount, c)}</span> },
        ]} />
      </section>
      <section>
        <h2 className="section-t">{t('movements')}</h2>
        <DataTable rows={outs} initialSort={{ key: 'date', dir: -1 }} cols={[
          { key: 'date', label: tc('date'), sort: (x) => x.date, render: (x) => <span className="num">{fmt.date(x.date)}</span> },
          { key: 'who', label: tk('payee'), render: (x) => x.teamMemberName ?? x.notes ?? '—' },
          { key: 'ref', label: tc('reference'), render: (x) => <span className="num">{x.reference}</span> },
          { key: 'amt', label: tc('amount'), align: 'r', sort: (x) => Number(x.amount), render: (x) => <span className="num" style={{ fontWeight: 600 }}>{fmt.money(x.amount, c)}</span> },
          { key: 'st', label: tc('status'), render: (x) => <PaymentBadge status={x.status} /> },
        ]} />
      </section>
      <ExpenseDrawer open={exp} onClose={() => setExp(false)} projectId={p.id} onDone={onChange} />
      <TeamPaymentDrawer open={team} onClose={() => setTeam(false)} projectId={p.id} onDone={onChange} />
    </div>
  );
}

/* ───────── Documents ───────── */

const KINDS: DocumentKind[] = ['CONTRACT', 'BILL_SUPPORT', 'MINUTES', 'BILL', 'RECEIPT', 'REPORT', 'OTHER'];

function Documents({ p, canEdit, onChange }: { p: ProjectDetail; canEdit: boolean; onChange(): void }) {
  const t = useTranslations('documents');
  const tc = useTranslations('common');
  const tk = useTranslations('enums.documentKind');
  const fmt = useFmt();
  const [upload, setUpload] = useState<DocumentRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const f = useForm({ name: '', kind: 'REPORT' as DocumentKind, required: false, dueDate: '' });
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {canEdit && <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button className="btn btn-primary" onClick={() => { f.setValues({ name: '', kind: 'REPORT', required: false, dueDate: '' }); setCreating(true); }}><Plus size={15} />{t('new')}</button></div>}
      {p.documents.length === 0 ? <div className="card"><Empty text={tc('empty')} /></div> : (
        <Stagger style={{ display: 'grid', gap: 10 }}>
          {p.documents.map((d) => {
            const miss = d.currentVersion === 0;
            const late = miss && d.dueDate && d.dueDate < todayBogota();
            const latest = d.versions.find((v) => v.version === d.currentVersion);
            const expanded = open === d.id;
            return (
              <Item key={d.id}>
                <div className="card" style={{ overflow: 'hidden' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 18px', flexWrap: 'wrap' }}>
                    <span style={{ width: 42, height: 42, flex: 'none', borderRadius: 12, display: 'grid', placeItems: 'center', background: miss ? (d.required ? 'var(--berry-soft)' : 'var(--bg-2)') : 'var(--teal-soft)', color: miss ? (d.required ? 'var(--berry)' : 'var(--muted)') : 'var(--teal)' }}><FileText size={19} /></span>
                    <button className="plain-btn" style={{ flex: '1 1 220px', minWidth: 0, textAlign: 'left' }} onClick={() => setOpen(expanded ? null : d.id)} aria-expanded={expanded}>
                      <span style={{ display: 'block', fontWeight: 600 }}>{d.name}</span>
                      <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                        {tk(d.kind)}{latest ? ` · v${latest.version} · ${latest.fileName} · ${fmt.bytes(latest.size)}` : ''}{d.dueDate ? ` · ${t('due')} ${fmt.date(d.dueDate)}` : ''}
                      </span>
                    </button>
                    <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      {d.required && <span className="badge plain">{t('requiredDoc')}</span>}
                      {miss ? <Badge value={late || d.required ? 'berry' : 'amber'} label={t('missing')} /> : <Badge value="teal" label={t('uploaded')} />}
                    </span>
                    <span style={{ display: 'flex', gap: 6 }}>
                      {latest && <a className="btn btn-quiet btn-icon btn-sm" href={withCompany(`/api/documents/${d.id}/versions/${latest.version}`)} aria-label={tc('download')} title={tc('download')}><Download size={15} /></a>}
                      {canEdit && <button className="btn btn-ghost btn-sm" onClick={() => setUpload(d)}><UploadCloud size={14} />{miss ? t('upload') : t('uploadNew')}</button>}
                    </span>
                  </div>
                  <AnimatePresence initial={false}>
                    {expanded && d.versions.length > 0 && (
                      <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3 }}>
                        <div style={{ borderTop: '1px solid var(--line)', padding: '8px 18px 12px 74px' }}>
                          <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.06em', margin: '6px 0' }}>{t('versions')}</div>
                          {[...d.versions].sort((a, b) => b.version - a.version).map((v) => (
                            <a key={v.id} href={withCompany(`/api/documents/${d.id}/versions/${v.version}`)} className="plain ver-row">
                              <b className="num">v{v.version}</b><span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.fileName}</span>
                              <span className="num" style={{ color: 'var(--muted)' }}>{fmt.bytes(v.size)}</span><span style={{ color: 'var(--muted)' }}>{fmt.dateTime(v.uploadedAt)}</span><Download size={14} />
                            </a>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </Item>
            );
          })}
        </Stagger>
      )}
      <UploadDrawer doc={upload} onClose={() => setUpload(null)} onDone={onChange} />
      <Dialog open={creating} onClose={() => setCreating(false)} title={t('new')}
        footer={<><button className="btn btn-ghost" onClick={() => setCreating(false)}>{tc('cancel')}</button>
          <button className="btn btn-primary" disabled={f.busy} onClick={async () => {
            const ok = await f.submit((v) => api('/documents', { body: { projectId: p.id, name: v.name, kind: v.kind, required: v.required, dueDate: v.dueDate || null } }), tc('created'));
            if (ok) { setCreating(false); onChange(); }
          }}>{tc('create')}</button></>}>
        <div style={{ display: 'grid', gap: 16 }}>
          <Field label={tc('name')} error={f.errors.name}><input className="input" autoFocus value={f.values.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
          <Grid>
            <Field label={t('kind')}><Select value={f.values.kind} onChange={(e) => f.set('kind', e.target.value as DocumentKind)}>{KINDS.map((k) => <option key={k} value={k}>{tk(k)}</option>)}</Select></Field>
            <Field label={t('due')} optional><DateInput value={f.values.dueDate} onChange={(e) => f.set('dueDate', e.target.value)} /></Field>
          </Grid>
          <label className="switch-row"><input type="checkbox" checked={f.values.required} onChange={(e) => f.set('required', e.target.checked)} /><span>{t('requiredDoc')}</span></label>
          <FormError text={f.formError} />
        </div>
      </Dialog>
    </div>
  );
}
