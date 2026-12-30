'use client';

import { useEffect, useState } from 'react';
import { ModuleLink } from '@/components/module-link';
import useSWR from 'swr';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { ArrowDownLeft, ArrowUpRight, Banknote, CalendarClock, Check, Pencil, Send, ShieldCheck, X } from 'lucide-react';
import { D, ORDER_FLOW, canApprove, canWrite, checkSettlement, grossApplied, type Currency, type OrderAction } from '@lupa/core';
import { api } from '@/lib/api';
import { cleanMoney, useForm } from '@/lib/form';
import { todayBogota, useFmt } from '@/lib/providers';
import type { BillRow, ExpenseCategory, OrderDetail, OrderRow, OrderState, OrderType, ProjectRow, TeamMember, VendorRow } from '@/lib/types';
import { useMe } from './shell';
import { FormFooter, METHODS, MoneyInput, ProjectPicker } from './forms';
import { Badge, DataTable, Dialog, Drawer, Field, FormError, Grid, PaymentBadge, Segmented, Skeleton } from './ui';
import { Select } from './select';
import { DateInput } from './date-input';
import { CompanyTag } from './company';
import finance from './finance.module.css';

const CATEGORIES: ExpenseCategory[] = ['INFRASTRUCTURE', 'THIRD_PARTY', 'TOOLS', 'STAFF', 'OTHER'];
const STEPS = ['DRAFT', 'REQUESTED', 'APPROVED', 'SCHEDULED', 'SETTLED'] as const;

export function OrderBadge({ state }: { state: OrderState }) {
  const t = useTranslations('enums.orderState');
  return <Badge value={state} label={t(state)} />;
}

export function OrderTypeTag({ type }: { type: OrderType }) {
  const t = useTranslations('enums.orderType');
  const Icon = type === 'INCOME' ? ArrowDownLeft : ArrowUpRight;
  return <span className="badge plain" style={{ gap: 5, color: type === 'INCOME' ? 'var(--green)' : 'var(--berry)' }}><Icon size={12} />{t(type)}</span>;
}

/** Borrador → Solicitada → Aprobada → Programada → Pagada; a partial payment fills half of the last step. */
function OrderFlow({ o }: { o: OrderRow }) {
  const t = useTranslations('orders');
  const at = o.state === 'SETTLED' ? 4 : o.state === 'PARTLY_PAID' ? (o.status === 'SCHEDULED' ? 3 : 2) : STEPS.indexOf(o.status as (typeof STEPS)[number]);
  // An approved order that skipped scheduling still reaches "settled" without lighting "scheduled".
  return (
    <div className={`bflow ${finance.progress}`} aria-label={t('state')}>
      {STEPS.map((s, i) => {
        const skipped = s === 'SCHEDULED' && !o.scheduledDate && o.status === 'APPROVED' && o.state === 'SETTLED';
        const cls = o.state === 'PARTLY_PAID' && i === 4 ? 'warn now' : i < at ? (skipped ? '' : 'done') : i === at ? 'now' : '';
        return (
          <div key={s} className={`bflow-step ${cls}`}>
            <div className="bflow-bar"><i style={{ transitionDelay: `${i * 70}ms` }} /></div>
            <span>{t(`flow.${s}`)}</span>
          </div>
        );
      })}
    </div>
  );
}

/* ───────── Orders table (page and project tab) ───────── */

export function OrdersTable({ rows, onOpen, project = true }: { rows: OrderRow[]; onOpen(o: OrderRow): void; project?: boolean }) {
  const t = useTranslations('orders');
  const tc = useTranslations('common');
  const fmt = useFmt();
  return (
    <DataTable rows={rows} onRow={onOpen} empty={t('empty')} initialSort={{ key: 'date', dir: -1 }}
      search={(o) => `${o.number} ${o.concept} ${o.payee ?? ''} ${o.billNumber ?? ''} ${o.projectName ?? ''} ${o.requestedByName ?? ''}`}
      cols={[
        { key: 'n', label: t('number'), width: 92, sort: (o) => o.number, render: (o) => <span className="num" style={{ fontWeight: 600 }}>{o.number}</span> },
        { key: 'c', label: t('concept'), render: (o) => (
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 550 }}>{o.concept}</div>
            <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{[o.payee, o.billNumber].filter(Boolean).join(' · ') || '—'}</div>
          </div>
        ) },
        ...(project ? [{ key: 'p', label: tc('project'), hideSm: true, sort: (o: OrderRow) => o.projectName ?? '', render: (o: OrderRow) => <span><CompanyTag id={o.companyId} />{o.projectName}</span> }] : []),
        { key: 'date', label: t('scheduledDate'), hideSm: true, sort: (o) => o.scheduledDate ?? o.requestDate, render: (o) => <span className="num">{fmt.date(o.scheduledDate ?? o.requestDate)}</span> },
        { key: 'amt', label: t('amount'), align: 'r', sort: (o) => Number(o.amount), render: (o) => <span className="num" style={{ fontWeight: 600 }}>{fmt.money(o.amount, o.currency ?? 'COP')}</span> },
        { key: 'bal', label: t('balance'), align: 'r', hideSm: true, sort: (o) => Number(o.balance), render: (o) => <span className="num" style={{ color: Number(o.balance) > 0 ? undefined : 'var(--muted)' }}>{fmt.money(o.balance, o.currency ?? 'COP')}</span> },
        { key: 's', label: t('state'), sort: (o) => o.state, render: (o) => <OrderBadge state={o.state} /> },
      ]} />
  );
}

/* ───────── New order / edit ───────── */

export type OrderFormValue =
  | { mode: 'new'; type: OrderType; projectId?: string; billId?: string; teamMemberId?: string }
  | { mode: 'edit'; order: OrderRow };

type PayeeKind = 'vendor' | 'member' | 'other';

export function OrderForm({ value, onClose, onDone }: { value: OrderFormValue | null; onClose(): void; onDone(o: OrderRow): void }) {
  const t = useTranslations('orders');
  const tc = useTranslations('common');
  const te = useTranslations('enums.expenseCategory');
  const fmt = useFmt();
  const edit = value?.mode === 'edit' ? value.order : null;
  const type: OrderType = edit?.type ?? (value?.mode === 'new' ? value.type : 'EXPENSE');
  const blank = () => {
    const n = value?.mode === 'new' ? value : null;
    const kind: PayeeKind = edit ? (edit.vendorId ? 'vendor' : edit.teamMemberId ? 'member' : 'other') : n?.teamMemberId ? 'member' : 'vendor';
    return {
      projectId: edit?.projectId ?? n?.projectId ?? '', billId: edit?.billId ?? n?.billId ?? '', concept: edit?.concept ?? '', counterparty: edit?.counterparty ?? '',
      kind, vendorId: edit?.vendorId ?? '', teamMemberId: edit?.teamMemberId ?? n?.teamMemberId ?? '', category: (edit?.category ?? (n?.teamMemberId ? 'STAFF' : 'INFRASTRUCTURE')) as ExpenseCategory,
      amount: edit ? String(Number(edit.amount)) : '', scheduledDate: edit?.scheduledDate ?? '', notes: edit?.notes ?? '', submit: true,
    };
  };
  const f = useForm(blank());
  useEffect(() => { if (value) { f.setValues(blank()); f.setFormError(null); } }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  const open = !!value;
  const { data: project } = useSWR<ProjectRow>(open && v.projectId ? `/projects/${v.projectId}` : null);
  const { data: bills } = useSWR<BillRow[]>(open && type === 'INCOME' && v.projectId ? `/bills?projectId=${v.projectId}` : null);
  const { data: vendors } = useSWR<VendorRow[]>(open && type === 'EXPENSE' ? '/vendors' : null, { shouldRetryOnError: false });
  const { data: team } = useSWR<TeamMember[]>(open && type === 'EXPENSE' ? '/team' : null, { shouldRetryOnError: false });
  const currency: Currency = project?.currency ?? edit?.currency ?? 'COP';
  const openBills = (bills ?? []).filter((b) => b.status !== 'DRAFT' && b.status !== 'CANCELLED' && (Number(b.balance) > 0 || b.id === v.billId));
  const title = edit ? `${edit.number} · ${t('act.edit')}` : type === 'INCOME' ? t('newIncome') : t('newExpense');
  return (
    <Drawer open={open} onClose={onClose} title={title} sub={type === 'INCOME' ? t('askApproveIncome') : t('askApprove')} width={600} footer={<FormFooter busy={f.busy} onCancel={onClose} form="order" />}>
      <form id="order" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const body = {
          concept: v.concept, amount: cleanMoney(v.amount, currency), scheduledDate: v.scheduledDate || null, notes: v.notes || null,
          ...(type === 'INCOME'
            ? { billId: v.billId || null, counterparty: v.counterparty || null }
            : { category: v.category, vendorId: v.kind === 'vendor' ? v.vendorId || null : null, teamMemberId: v.kind === 'member' ? v.teamMemberId || null : null, counterparty: v.kind === 'other' ? v.counterparty || null : null }),
        };
        let out: OrderRow | null = null;
        const ok = await f.submit(async () => {
          out = await api<OrderRow>(edit ? `/orders/${edit.id}` : '/orders', { method: edit ? 'PATCH' : 'POST', body: edit ? body : { ...body, projectId: v.projectId, type, submit: v.submit } });
        }, edit ? tc('saved') : tc('created'));
        if (ok && out) { onDone(out); onClose(); }
      }}>
        {!edit && !(value?.mode === 'new' && value.projectId) && <ProjectPicker value={v.projectId} onChange={(id) => { f.set('projectId', id); f.set('billId', ''); }} error={f.errors.projectId} />}
        {type === 'INCOME' ? (
          <Grid>
            <Field label={t('bill')} error={f.errors.billId}>
              <Select required value={v.billId} onChange={(e) => f.set('billId', e.target.value)} disabled={!bills}>
                <option value="" disabled>—</option>
                {openBills.map((b) => <option key={b.id} value={b.id}>{b.number} · {fmt.money(b.balance ?? b.amount, b.currency ?? currency)}</option>)}
              </Select>
            </Field>
            <Field label={t('counterparty')} optional><input className="input" value={v.counterparty} onChange={(e) => f.set('counterparty', e.target.value)} /></Field>
          </Grid>
        ) : (
          <>
            <Field label={t('payeeKind')}>
              <Segmented<PayeeKind> size="sm" slide={false} value={v.kind} onChange={(x) => { f.set('kind', x); if (x === 'member') f.set('category', 'STAFF'); }}
                options={[{ value: 'vendor', label: t('payeeVendor') }, { value: 'member', label: t('payeeMember') }, { value: 'other', label: t('payeeOther') }]} />
            </Field>
            <Grid>
              {v.kind === 'vendor' && (
                <Field label={t('vendor')}>
                  <Select required value={v.vendorId} onChange={(e) => f.set('vendorId', e.target.value)}>
                    <option value="" disabled>—</option>
                    {vendors?.filter((x) => x.active || x.id === v.vendorId).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </Select>
                </Field>
              )}
              {v.kind === 'member' && (
                <Field label={t('member')}>
                  <Select required value={v.teamMemberId} onChange={(e) => f.set('teamMemberId', e.target.value)}>
                    <option value="" disabled>—</option>
                    {team?.filter((m) => m.active || m.id === v.teamMemberId).map((m) => <option key={m.id} value={m.id}>{m.name}{m.specialty ? ` · ${m.specialty}` : ''}</option>)}
                  </Select>
                </Field>
              )}
              {v.kind === 'other' && <Field label={t('payee')}><input className="input" required minLength={2} value={v.counterparty} onChange={(e) => f.set('counterparty', e.target.value)} /></Field>}
              <Field label={t('category')}>
                <Select value={v.category} onChange={(e) => f.set('category', e.target.value as ExpenseCategory)}>{CATEGORIES.map((c) => <option key={c} value={c}>{te(c)}</option>)}</Select>
              </Field>
            </Grid>
          </>
        )}
        <Field label={t('concept')} error={f.errors.concept}><input className="input" required minLength={2} value={v.concept} onChange={(e) => f.set('concept', e.target.value)} /></Field>
        <Grid>
          <Field label={t('amount')} error={f.errors.amount}><MoneyInput currency={currency} value={v.amount} onChange={(x) => f.set('amount', x)} /></Field>
          <Field label={t('scheduledDate')} optional error={f.errors.scheduledDate}><DateInput min={todayBogota()} value={v.scheduledDate} onChange={(e) => f.set('scheduledDate', e.target.value)} /></Field>
        </Grid>
        <Field label={tc('notes')} optional><textarea className="textarea" rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder={t('notesHint')} /></Field>
        {!edit && (
          <label className="switch-row"><input type="checkbox" checked={v.submit} onChange={(e) => f.set('submit', e.target.checked)} /><span>{t('submitNow')}</span>
            {!v.submit && <span className="sub" style={{ fontSize: 12.5, marginLeft: 8 }}>{t('draftHint')}</span>}</label>
        )}
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}

/* ───────── Order detail ───────── */

export function OrderDialog({ id, onClose, onChanged }: { id: string | null; onClose(): void; onChanged(): void }) {
  const t = useTranslations('orders');
  const tc = useTranslations('common');
  const te = useTranslations('enums.expenseCategory');
  const tes = useTranslations('enums.expenseStatus');
  const tp = useTranslations('payments');
  const fmt = useFmt();
  const me = useMe();
  const { data: o, mutate } = useSWR<OrderDetail>(id ? `/orders/${id}` : null);
  const [ask, setAsk] = useState<OrderAction | null>(null);
  const [settling, setSettling] = useState(false);
  const [editing, setEditing] = useState(false);
  const refresh = () => { mutate(); onChanged(); };
  const c: Currency = o?.currency ?? 'COP';
  const approver = !!me && canApprove(me.user.role);
  const canSettle = approver && canWrite(me.user, 'payments') && (o?.type !== 'EXPENSE' || canWrite(me.user, 'costs'));
  const mine = !!me && o?.requestedBy === me.user.id;
  const allowed = (a: OrderAction) => !!o && ORDER_FLOW[a].from.includes(o.status)
    && (a === 'request' || a === 'cancel' ? mine || approver : approver);
  const actions = (['request', 'schedule', 'reject', 'approve', 'cancel'] as OrderAction[]).filter(allowed);
  const open = !!o && (o.status === 'APPROVED' || o.status === 'SCHEDULED') && Number(o.balance) > 0;
  const room = o?.type === 'EXPENSE' ? o.available : o?.billRoom;
  const over = !!o && room !== null && room !== undefined && o.status === 'REQUESTED' && D(o.amount).gt(D(room));
  const btn = (a: OrderAction) => a === 'cancel' ? 'btn-quiet' : a === 'reject' ? 'btn-ghost' : a === 'schedule' ? 'btn-ghost' : 'btn-primary';
  const icon = { request: Send, approve: Check, reject: X, schedule: CalendarClock, cancel: X } as const;

  return (
    <>
      <Drawer open={!!id} onClose={onClose} width={820}
        title={o ? <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}><span className="num">{o.number}</span><OrderTypeTag type={o.type} /></span> : ''}
        sub={o ? `${o.projectName ?? ''}${o.clientName ? ` · ${o.clientName}` : ''}` : undefined}
        footer={o && me && canWrite(me.user, 'orders') ? <>
          {(mine || approver) && (o.status === 'DRAFT' || o.status === 'REQUESTED') && <button className="btn btn-ghost" style={{ marginRight: 'auto' }} onClick={() => setEditing(true)}><Pencil size={15} />{t('act.edit')}</button>}
          {actions.map((a) => { const I = icon[a]; return <button key={a} className={`btn ${btn(a)}`} disabled={a === 'approve' && !o.canApprove} title={a === 'approve' && mine ? t('ownRequest') : undefined} onClick={() => setAsk(a)}><I size={15} />{t(`act.${a}`)}</button>; })}
          {canSettle && open && <button className="btn btn-primary" onClick={() => setSettling(true)}><Banknote size={15} />{o.type === 'INCOME' ? t('act.settleIncome') : t('act.settle')}</button>}
        </> : undefined}>
        {!o ? <div style={{ display: 'grid', gap: 14 }}><Skeleton h={28} w="50%" /><Skeleton h={64} /><Skeleton h={10} /><Skeleton h={140} /></div> : (
          <div style={{ display: 'grid', gap: 20 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <OrderBadge state={o.state} />
              {o.category && <span className="badge plain">{te(o.category)}</span>}
              <span style={{ fontWeight: 600 }}>{o.concept}</span>
            </div>

            <div className="bstrip">
              <div><small>{t('amount')}</small><b className="num">{fmt.money(o.amount, c)}</b></div>
              <div><small>{t('settled')}</small><b className="num" style={{ color: Number(o.settled) > 0 ? 'var(--teal)' : undefined }}>{fmt.money(o.settled, c)}</b></div>
              <div><small>{t('balance')}</small><b className="num">{fmt.money(o.balance, c)}</b></div>
              <div><small>{t('scheduledDate')}</small><b className="num">{o.scheduledDate ? fmt.date(o.scheduledDate) : '—'}</b><small>{t('requestDate')} {fmt.date(o.requestDate)}</small></div>
            </div>

            {o.status === 'REJECTED' || o.status === 'CANCELLED'
              ? o.reason && <div style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--berry-soft)', color: 'var(--berry)', fontSize: 13.5 }}><b>{t('reason')}:</b> {o.reason}</div>
              : <OrderFlow o={o} />}

            <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', fontSize: 13.5 }}>
              <div><div className="sub" style={{ fontSize: 12.5 }}>{o.type === 'INCOME' ? t('counterparty') : t('payee')}</div><b>{o.payee ?? '—'}</b></div>
              {o.billNumber && <div><div className="sub" style={{ fontSize: 12.5 }}>{t('bill')}</div><ModuleLink className="link-teal num" href={`/billing?open=${o.billId}`}>{o.billNumber}</ModuleLink></div>}
              <div><div className="sub" style={{ fontSize: 12.5 }}>{t('requestedBy')}</div><b>{o.requestedByName ?? '—'}</b></div>
              {o.decidedByName && <div><div className="sub" style={{ fontSize: 12.5 }}>{t('decidedBy')}</div><b>{o.decidedByName}</b>{o.decidedAt && <span className="sub num"> · {fmt.dateTime(o.decidedAt)}</span>}</div>}
            </div>

            {o.status === 'REQUESTED' && room !== null && room !== undefined && (
              <div style={{ padding: '12px 14px', borderRadius: 12, background: over ? 'var(--berry-soft)' : 'var(--teal-soft)', color: over ? 'var(--berry)' : 'var(--teal)', display: 'grid', gap: 3, fontSize: 13.5 }}>
                <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><ShieldCheck size={15} /><strong>{o.type === 'EXPENSE' ? t('available') : t('billRoom')}: <span className="num">{fmt.money(room, c)}</span></strong></span>
                <span>{over ? t('overBudget') : o.type === 'EXPENSE' ? t('availableNote', { budget: fmt.compact(o.budget, c) }) : t('billRoomNote')}</span>
                {mine && approver && <span>{t('ownRequest')}</span>}
              </div>
            )}

            <section>
              <div className="card-t" style={{ marginBottom: 8 }}>{t('paymentsT')}</div>
              {o.payments.length === 0 && o.expenses.length === 0 ? <p className="hint" style={{ margin: 0 }}>{t('noMovements')}</p> : (
                <div className="tbl-wrap thin">
                  <table className="tbl stack">
                    <thead><tr><th>{tc('date')}</th><th>{tp('reference')}</th><th className="r">{tc('amount')}</th>{o.type === 'INCOME' && <th className="r">{tp('kpiWithholdings')}</th>}<th>{tc('status')}</th></tr></thead>
                    <tbody>
                      {o.type === 'INCOME' ? o.payments.map((p) => (
                        <tr key={p.id} style={{ opacity: p.status === 'REVERSED' ? 0.6 : 1 }}>
                          <td data-l={tc('date')} className="num">{fmt.date(p.date)}</td><td data-l={tp('reference')}><span className="num">{p.reference}</span></td>
                          <td data-l={tc('amount')} className="r num">{fmt.money(p.amount, c)}</td><td data-l={tp('kpiWithholdings')} className="r num" style={{ color: 'var(--muted)' }}>{Number(p.withholding) > 0 ? fmt.money(p.withholding, c) : '—'}</td>
                          <td data-l={tc('status')}><PaymentBadge status={p.status} /></td>
                        </tr>
                      )) : o.expenses.map((e) => (
                        <tr key={e.id} style={{ opacity: e.status === 'REVERSED' ? 0.6 : 1 }}>
                          <td data-l={tc('date')} className="num">{fmt.date(e.date)}</td><td data-l={tp('reference')}><span className="num">{e.reference ?? '—'}</span></td>
                          <td data-l={tc('amount')} className="r num">{fmt.money(e.amount, c)}</td>
                          <td data-l={tc('status')}><div><Badge value={e.status} label={tes(e.status)} />{e.reversalReason && <div className="sub" style={{ fontSize: 12 }}>{e.reversalReason}</div>}</div></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {o.notes && <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14, whiteSpace: 'pre-wrap' }}>{o.notes}</p>}
          </div>
        )}
      </Drawer>
      {o && <OrderAsk order={o} action={ask} over={over} onClose={() => setAsk(null)} onDone={refresh} />}
      {o && <SettleForm order={settling ? o : null} onClose={() => setSettling(false)} onDone={refresh} />}
      {o && <OrderForm value={editing ? { mode: 'edit', order: o } : null} onClose={() => setEditing(false)} onDone={refresh} />}
    </>
  );
}

/** Confirmation for each step: approving can set the schedule, rejecting and cancelling need a reason. */
function OrderAsk({ order, action, over, onClose, onDone }: { order: OrderDetail; action: OrderAction | null; over: boolean; onClose(): void; onDone(): void }) {
  const t = useTranslations('orders');
  const tc = useTranslations('common');
  const f = useForm({ reason: '', scheduledDate: '' });
  useEffect(() => { if (action) f.setValues({ reason: '', scheduledDate: order.scheduledDate ?? '' }); }, [action]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  const reason = action === 'reject' || action === 'cancel';
  const dated = action === 'approve' || action === 'schedule';
  const ready = reason ? v.reason.trim().length >= 5 : action === 'schedule' ? !!v.scheduledDate : true;
  return (
    <Dialog open={!!action} onClose={onClose} title={action ? `${t(`act.${action}`)} · ${order.number}` : ''}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button>
        <button className={`btn ${reason ? 'btn-danger' : 'btn-primary'}`} disabled={f.busy || !ready} onClick={async () => {
          const body = reason ? { reason: v.reason.trim() } : dated && v.scheduledDate ? { scheduledDate: v.scheduledDate } : {};
          const ok = await f.submit(() => api(`/orders/${order.id}/actions/${action}`, { body }), tc('saved'));
          if (ok) { onDone(); onClose(); }
        }}>{action ? t(`act.${action}`) : ''}</button></>}>
      <div style={{ display: 'grid', gap: 14 }}>
        {action === 'approve' && <p style={{ margin: 0, color: over ? 'var(--berry)' : 'var(--muted)', fontSize: 14 }}>{over ? t('overBudget') : order.type === 'INCOME' ? t('askApproveIncome') : t('askApprove')}</p>}
        {action === 'reject' && <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14 }}>{t('rejectText')}</p>}
        {action === 'cancel' && <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14 }}>{t('cancelText')}</p>}
        {dated && <Field label={t('scheduledDate')} optional={action === 'approve'}><DateInput min={order.requestDate} value={v.scheduledDate} onChange={(e) => f.set('scheduledDate', e.target.value)} /></Field>}
        {reason && <Field label={t('reason')}><textarea className="textarea" rows={3} autoFocus value={v.reason} onChange={(e) => f.set('reason', e.target.value)} /></Field>}
        <FormError text={f.formError} />
      </div>
    </Dialog>
  );
}

/** Pays (expense) or collects (income) part or all of an approved order's balance. */
function SettleForm({ order, onClose, onDone }: { order: OrderDetail | null; onClose(): void; onDone(): void }) {
  const t = useTranslations('orders');
  const tp = useTranslations('payments');
  const tc = useTranslations('common');
  const tm = useTranslations('enums.method');
  const te = useTranslations('errors');
  const fmt = useFmt();
  const blank = () => ({ date: todayBogota(), reference: '', amount: order ? String(Number(order.balance)) : '', retefuente: '', reteica: '', reteiva: '', method: 'Transferencia', notes: '' });
  const f = useForm(blank());
  useEffect(() => { if (order) { f.setValues(blank()); f.setFormError(null); } }, [order?.id, !!order]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  const c: Currency = order?.currency ?? 'COP';
  const money = (x: string) => (x ? cleanMoney(x, c) : '0');
  const income = order?.type === 'INCOME';
  const w = { retefuente: money(v.retefuente), reteica: money(v.reteica), reteiva: money(v.reteiva) };
  const gross = income ? grossApplied(money(v.amount), w) : money(v.amount);
  const rule = order && Number(gross) > 0 ? checkSettlement(order, { gross, date: v.date }, order.balance, todayBogota()) : null;
  const left = order ? Math.max(0, Number(order.balance) - Number(gross)) : 0;
  return (
    <Drawer open={!!order} onClose={onClose} width={600} title={order ? `${income ? t('act.settleIncome') : t('act.settle')} · ${order.number}` : ''}
      sub={income ? t('settleIncomeText') : t('settleExpenseText')} footer={<FormFooter busy={f.busy} onCancel={onClose} form="settle" />}>
      {order && (
        <form id="settle" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
          e.preventDefault();
          const ok = await f.submit(() => api(`/orders/${order.id}/settle`, { body: {
            date: v.date, reference: v.reference, amount: money(v.amount), method: v.method || null, notes: v.notes || null, ...(income ? w : {}),
          } }), tc('created'));
          if (ok) { onDone(); onClose(); }
        }}>
          <Grid>
            <Field label={tc('date')} error={f.errors.date}><DateInput required min={order.requestDate} max={todayBogota()} value={v.date} onChange={(e) => f.set('date', e.target.value)} /></Field>
            <Field label={tp('reference')} error={f.errors.reference}><input className="input" required minLength={2} autoFocus value={v.reference} onChange={(e) => f.set('reference', e.target.value)} /></Field>
          </Grid>
          <Field label={income ? tp('amountReceived') : tc('amount')} error={f.errors.amount}><MoneyInput currency={c} value={v.amount} onChange={(x) => f.set('amount', x)} /></Field>
          {income && (
            <div className="grid-3">
              <Field label={tp('retefuente')} optional><MoneyInput currency={c} value={v.retefuente} onChange={(x) => f.set('retefuente', x)} /></Field>
              <Field label={tp('reteica')} optional><MoneyInput currency={c} value={v.reteica} onChange={(x) => f.set('reteica', x)} /></Field>
              <Field label={tp('reteiva')} optional><MoneyInput currency={c} value={v.reteiva} onChange={(x) => f.set('reteiva', x)} /></Field>
            </div>
          )}
          <AnimatePresence initial={false}>
            {Number(gross) > 0 && (
              <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.25 }}>
                <div style={{ padding: '12px 14px', borderRadius: 12, background: `var(--${rule ? 'berry' : 'teal'}-soft)`, color: `var(--${rule ? 'berry' : 'teal'})`, fontSize: 13.5, display: 'grid', gap: 2 }}>
                  <strong className="num">{tp('appliesNote', { amount: fmt.money(gross, c), rest: fmt.money(left, c) })}</strong>
                  {rule && <span>{te(rule as never)}</span>}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <Field label={tp('method')}>
            <Select value={v.method} onChange={(e) => f.set('method', e.target.value)}>{METHODS.map((m) => <option key={m} value={m}>{tm(m)}</option>)}</Select>
          </Field>
          <Field label={tc('notes')} optional><textarea className="textarea" rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
          <FormError text={f.formError} />
        </form>
      )}
    </Drawer>
  );
}
