'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { ArrowLeft, Banknote, Coins, Download, FilePlus2, FileText, Pencil, Plus, ReceiptText, Scale, UploadCloud, Users, Wallet } from 'lucide-react';
import { canApprove, canView, canWrite, seesMoney, type Currency } from '@lupa/core';
import { api, withCompany } from '@/lib/api';
import { useForm } from '@/lib/form';
import { todayBogota, useErrorText, useFmt, useToast } from '@/lib/providers';
import type { DocumentKind, DocumentRow, IndicatorKey, InstalmentRow, PaymentRow, ProjectDetail } from '@/lib/types';
import { useMe } from '@/components/shell';
import { BillDialog, BillForm, type BillFormValue } from '@/components/bill-detail';
import { ExpenseDrawer, InstalmentDrawer, PaymentDrawer, TeamPaymentDrawer, UploadDrawer } from '@/components/forms';
import { PaymentActions } from '@/components/payment-actions';
import { ProjectDrawer } from '@/components/project-form';
import { IndicatorCards, IndicatorDialog } from '@/components/indicators';
import { ActivitiesTab, ChangesTab, DeliverablesTab, HistoryTab, OrdersTab, ProfitabilityTab, ResourcesTab, RisksTab } from '@/components/project-tabs';
import { Badge, BillBadge, DataTable, Dialog, Empty, ErrorState, Fade, Field, FormError, Grid, Item, KpiCard, Kv, LoadingCards, PaymentBadge, Progress, RiskBadge, Segmented, Stagger, StateBadge, Tabs } from '@/components/ui';
import { Select } from '@/components/select';
import { DateInput } from '@/components/date-input';
import { CompanyTag } from '@/components/company';

type Tab = 'summary' | 'activities' | 'deliverables' | 'changes' | 'resources' | 'risks' | 'finance' | 'documents' | 'history';
type FinTab = 'collections' | 'orders' | 'movements' | 'profitability';

export default function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useTranslations('projects');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.projectStatus');
  const sp = useSearchParams();
  const fmt = useFmt();
  const me = useMe();
  const role = me?.user.role;
  const money = role ? seesMoney(role) : false;
  const can = (a: Parameters<typeof canWrite>[1]) => !!role && canWrite(role, a);
  const { data: p, error, mutate } = useSWR<ProjectDetail>(`/projects/${id}`);
  const [editing, setEditing] = useState(false);
  const [ind, setInd] = useState<IndicatorKey | null>(null);
  const tabs: Tab[] = ['summary', 'activities', 'deliverables', 'changes', 'resources', 'risks', ...(money ? ['finance' as const] : []), 'documents', 'history'];
  const q = sp.get('tab') as Tab | null;
  // Older links (?tab=billing / costs) land in Finance.
  const tab: Tab = q === ('billing' as Tab) || q === ('costs' as Tab) ? 'finance' : q && tabs.includes(q) ? q : 'summary';
  const fin: FinTab = (sp.get('fin') as FinTab | null) ?? (q === ('costs' as Tab) ? 'movements' : 'collections');
  const go = (v: Tab, f?: FinTab) => history.replaceState(null, '', `/projects/${id}${v === 'summary' ? '' : `?tab=${v}${f ? `&fin=${f}` : ''}`}`); // instant: no server round trip

  const back = <Link href="/projects" className="link-quiet" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13.5, marginBottom: 10 }}><ArrowLeft size={14} />{t('title')}</Link>;
  if (error) return <>{back}<ErrorState onRetry={() => mutate()} /></>;
  if (!p) return <>{back}<LoadingCards n={4} /></>;

  const missing = p.documents.filter((d) => d.required && d.currentVersion === 0).length;
  const m = p.metrics;
  return (
    <>
      <header style={{ marginBottom: 22 }}>
        {back}
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
              <CompanyTag id={p.companyId} />
              <span className="badge plain num">{p.code}</span>
              <Badge value={p.status === 'ACTIVE' ? 'teal' : p.status === 'PAUSED' ? 'amber' : 'plain'} label={ts(p.status)} />
              <RiskBadge risk={p.risk} />
              <span className="badge plain">{p.currency}</span>
            </div>
            <h1 className="page">{p.name}</h1>
            <p className="sub">{p.clientName}{p.leadName ? ` · ${t('lead')}: ${p.leadName}` : ''}</p>
          </div>
          {can('projects') && <button className="btn btn-ghost" onClick={() => setEditing(true)}><Pencil size={15} />{tc('edit')}</button>}
        </div>
      </header>

      {money && m && (
        <Stagger className="grid-kpi" style={{ marginBottom: 22 }}>
          <Item><KpiCard main label={t('value')} icon={Scale} value={<span className="num">{fmt0(p.amount, p.currency)}</span>} /></Item>
          <Item><KpiCard label={t('received')} icon={Banknote} value={<span className="num">{fmt0(m.received, p.currency)}</span>} note={t('receivedNote', { w: fmt0(m.withholding, p.currency) })} /></Item>
          <Item><KpiCard label={t('receivable')} icon={Coins} value={<span className="num" style={{ color: Number(m.overdue) > 0 ? 'var(--berry)' : undefined }}>{fmt0(m.receivable, p.currency)}</span>} note={t('toBillNote', { v: fmt0(m.toBill, p.currency) })} /></Item>
          <Item><KpiCard label={t('paidCosts')} icon={Wallet} value={<span className="num">{fmt0(m.paidOut, p.currency)}</span>} note={t('budgetNote', { v: fmt0(m.costBudget, p.currency) })} /></Item>
        </Stagger>
      )}

      <div style={{ marginBottom: 22, overflowX: 'auto' }} className="thin">
        <Tabs value={tab} onChange={(v) => go(v)} tabs={tabs.map((v) => ({
          value: v, label: t(`tabs.${v}`),
          count: v === 'finance' ? p.instalments?.filter((i) => i.state === 'OVERDUE').length || undefined : v === 'documents' ? missing || undefined : undefined,
        }))} />
      </div>

      <Fade k={tab === 'finance' ? `finance-${fin}` : tab}>
        {tab === 'summary' && <Summary p={p} money={money} onOpen={setInd} />}
        {tab === 'activities' && <ActivitiesTab p={p} canEdit={can('tasks')} />}
        {tab === 'deliverables' && <DeliverablesTab p={p} canEdit={can('projects')} money={money} onChanged={() => mutate()} />}
        {tab === 'changes' && <ChangesTab p={p} canEdit={can('projects')} canQuote={can('quotes')} money={money} onChanged={() => mutate()} />}
        {tab === 'resources' && <ResourcesTab p={p} canEdit={can('projects')} canLog={can('tasks') && p.members.some((x) => x.id === me?.user.id && x.active)} money={money} meId={me?.user.id ?? ''} onChanged={() => mutate()} />}
        {tab === 'risks' && <RisksTab p={p} canEdit={can('projects')} />}
        {tab === 'finance' && (
          <div style={{ display: 'grid', gap: 18 }}>
            <Segmented<FinTab> size="sm" value={fin} onChange={(f) => go('finance', f)}
              options={(['collections', 'orders', 'movements', 'profitability'] as const).map((f) => ({ value: f, label: t(`finance.${f}`) }))} />
            {fin === 'collections' && <Billing p={p} onChange={() => mutate()} canBill={can('billing')} canPay={can('payments')} canCollect={can('receivables')} />}
            {fin === 'orders' && <OrdersTab p={p} canView={!!role && canView(role, 'orders')} canOrder={can('orders')} approver={!!role && canApprove(role)} onChange={() => mutate()} />}
            {fin === 'movements' && <Costs p={p} onChange={() => mutate()} canEdit={can('costs')} />}
            {fin === 'profitability' && <ProfitabilityTab p={p} />}
          </div>
        )}
        {tab === 'documents' && <Documents p={p} onChange={() => mutate()} canEdit={can('documents')} />}
        {tab === 'history' && <HistoryTab p={p} />}
      </Fade>

      <IndicatorDialog open={!!ind} onClose={() => setInd(null)} k={ind} ind={ind ? p.indicators?.[ind] : null} projectId={p.id} projectName={p.name} currency={p.currency} cutoff={p.cutoff} />
      <ProjectDrawer open={editing} onClose={() => setEditing(false)} onDone={() => mutate()} project={p} />
    </>
  );

  function fmt0(v: string | undefined, c: Currency) { return fmt.compact(v ?? '0', c); }
}

/* ───────── Summary ───────── */

function Summary({ p, money, onOpen }: { p: ProjectDetail; money: boolean; onOpen(k: IndicatorKey): void }) {
  const t = useTranslations('projects');
  const tc = useTranslations('common');
  const tr = useTranslations('enums.projectRole');
  const tk = useTranslations('enums.risk');
  const fmt = useFmt();
  const m = p.metrics;
  const c = p.currency;
  const team = p.members.filter((x) => x.active);
  return (
    <Stagger style={{ display: 'grid', gap: 18 }}>
      <Item><IndicatorCards ind={p.indicators} onOpen={onOpen} /></Item>
      <div className="grid-2e">
        <Item>
          <div className="card card-pad" style={{ height: '100%' }}>
            <div className="card-t" style={{ marginBottom: 8 }}>{tc('details')}</div>
            <Kv k={t('company')} v={<CompanyTag id={p.companyId} />} />
            <Kv k={tc('client')} v={p.clientName} />
            <Kv k={t('contractInfo')} v={p.contractCode ? <Link className="link-teal" href={`/contracts?open=${p.contractId}`}>{p.contractCode} · {p.contractName}</Link> : t('noContract')} />
            <Kv k={t('lead')} v={p.leadName ?? '—'} />
            <Kv k={tc('currency')} v={p.currency} />
            <Kv k={t('start')} v={fmt.date(p.startDate)} />
            <Kv k={t('end')} v={fmt.date(p.endDate)} />
            <Kv k={t('risk')} v={tk(p.risk)} />
            {p.description && <p style={{ margin: '16px 0 0', color: 'var(--muted)', fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{p.description}</p>}
          </div>
        </Item>
        {money && m ? (
          <Item>
            <div className="card card-pad" style={{ height: '100%' }}>
              <div className="card-t" style={{ marginBottom: 8 }}>{t('financial')}</div>
              <Kv k={t('contractValue')} v={<span className="num">{fmt.money(p.amount, c)}</span>} />
              <Kv k={t('billedL')} v={<span className="num">{fmt.money(m.billed, c)}</span>} />
              <Kv k={t('applied')} v={<span className="num">{fmt.money(m.applied, c)}</span>} />
              <Kv k={t('withholdings')} v={<span className="num">{fmt.money(m.withholding, c)}</span>} />
              <Kv k={t('toBill')} v={<span className="num">{fmt.money(m.toBill, c)}</span>} />
              <Kv k={t('receivable')} v={<span className="num" style={{ color: Number(m.overdue) > 0 ? 'var(--berry)' : undefined }}>{fmt.money(m.receivable, c)}</span>} />
              <Kv k={t('costBudget')} v={<span className="num">{fmt.money(m.costBudget, c)}</span>} />
              <Kv k={t('paidCosts')} v={<span className="num">{fmt.money(m.paidOut, c)}</span>} />
              <Kv k={t('netCash')} v={<b className="num" style={{ color: Number(m.cash) < 0 ? 'var(--berry)' : undefined }}>{fmt.money(m.cash, c)}</b>} />
            </div>
          </Item>
        ) : (
          <Item>
            <div className="card card-pad" style={{ height: '100%', display: 'grid', gap: 10, alignContent: 'start' }}>
              <div className="card-t">{t('progress')}</div>
              <span className="serif num" style={{ fontSize: 34 }}>{p.progress}%</span>
              <Progress value={p.progress} />
            </div>
          </Item>
        )}
      </div>
      <Item>
        <div className="card card-pad">
          <div className="card-t" style={{ marginBottom: 8 }}>{t('team')}</div>
          {team.length === 0 ? <Empty text={tc('empty')} /> : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {team.map((x) => (
                <span key={x.id} className="co-row" style={{ padding: '8px 12px', borderRadius: 10, background: 'var(--bg-2)', border: '1px solid var(--line)' }}>
                  <span className="avatar">{x.name.split(' ').map((s) => s[0]).slice(0, 2).join('')}</span>
                  <span><b style={{ fontSize: 13.5 }}>{x.name}</b><span style={{ display: 'block', fontSize: 12, color: 'var(--muted)' }}>{x.projectRole === 'OTHER' && x.roleLabel ? x.roleLabel : tr(x.projectRole)} · {x.dedication}%</span></span>
                </span>
              ))}
            </div>
          )}
        </div>
      </Item>
    </Stagger>
  );
}

/* ───────── Collections: plan, bills, payments ───────── */

function Billing({ p, canBill, canPay, canCollect, onChange }: { p: ProjectDetail; canBill: boolean; canPay: boolean; canCollect: boolean; onChange(): void }) {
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
  const [pay, setPay] = useState<{ billId?: string } | null>(null);
  const [openBill, setOpenBill] = useState<string | null>(null);
  const [newBill, setNewBill] = useState<BillFormValue | null>(null);
  const instalments = p.instalments ?? [];
  const bills = (p.bills ?? []).map((b) => ({ ...b, instalmentName: instalments.find((i) => i.id === b.instalmentId)?.name }));
  const activeBill = (i: InstalmentRow) => bills.find((b) => b.instalmentId === i.id && b.status !== 'CANCELLED');
  const total = instalments.filter((i) => i.status !== 'CANCELLED').reduce((a, i) => a + Number(i.amount), 0);
  const planned = Number(p.amount ?? 0);

  const run = async (fn: () => Promise<unknown>) => { try { await fn(); toast(tc('saved')); onChange(); } catch (e) { toast(errText(e), 'error'); } };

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
                      <td data-l=""><b>{i.name}</b><div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{bill ? <button className="link-teal plain-btn" onClick={() => setOpenBill(bill.id)}>{bill.number}</button> : `${t('issueDate')} ${fmt.date(i.issueDate)}`}</div></td>
                      <td data-l={t('dueDate')} className="num">{fmt.date(i.dueDate)}</td>
                      <td data-l={tc('amount')} className="r num">{fmt.money(i.amount, c)}</td>
                      <td data-l={t('settled')} className="r num" style={{ color: 'var(--muted)' }}>{fmt.money(i.settled, c)}</td>
                      <td data-l={td('balance')} className="r num" style={{ fontWeight: 600, color: i.state === 'OVERDUE' ? 'var(--berry)' : undefined }}>{fmt.money(i.balance, c)}</td>
                      <td data-l={tc('status')}><StateBadge state={i.state} /></td>
                      <td data-l="" className="r">
                        <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          {canBill && i.status !== 'CANCELLED' && !bill && i.state !== 'PAID' && <button className="btn btn-ghost btn-sm" onClick={() => setNewBill({ mode: 'new', instalment: i, project: { code: p.code, companyId: p.companyId }, currency: c })}><FilePlus2 size={14} />{t('makeBill')}</button>}
                          {canPay && bill && ['ISSUED', 'PARTIAL', 'OVERDUE'].includes(i.state) && <button className="btn btn-ghost btn-sm" onClick={() => setPay({ billId: bill.id })}><Banknote size={14} />{tp('new')}</button>}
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
          <DataTable rows={bills} onRow={(b) => setOpenBill(b.id)} initialSort={{ key: 'date', dir: -1 }} cols={[
            { key: 'num', label: tb('number'), sort: (b) => b.number, render: (b) => <div><span className="num" style={{ fontWeight: 600 }}>{b.number}</span><div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{b.instalmentName}</div></div> },
            { key: 'date', label: tb('issue'), sort: (b) => b.issueDate, render: (b) => <span className="num">{fmt.date(b.issueDate)}</span> },
            { key: 'due', label: tb('due'), hideSm: true, render: (b) => <span className="num">{fmt.date(b.dueDate)}</span> },
            { key: 'amt', label: tb('value'), align: 'r', sort: (b) => Number(b.amount), render: (b) => <span className="num" style={{ fontWeight: 600 }}>{fmt.money(b.amount, c)}</span> },
            { key: 'sup', label: tb('supports'), hideSm: true, render: (b) => <span className="num" style={{ color: 'var(--muted)' }}>{(b.supports ?? []).filter((x) => x.done).length}/{(b.supports ?? []).length}</span> },
            { key: 'filing', label: tb('filingNumber'), hideSm: true, render: (b) => <span className="num">{b.filingNumber ?? '—'}</span> },
            { key: 'st', label: tc('status'), render: (b) => <BillBadge status={b.status} /> },
          ]} />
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
      <PaymentDrawer open={!!pay} onClose={() => setPay(null)} projectId={p.id} billId={pay?.billId} onDone={onChange} />
      <BillForm value={newBill} onClose={() => setNewBill(null)} onDone={(b) => { onChange(); setOpenBill(b.id); }} />
      <BillDialog id={openBill} onClose={() => setOpenBill(null)} onChanged={onChange} canBill={canBill} canPay={canPay} canCollect={canCollect} />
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
