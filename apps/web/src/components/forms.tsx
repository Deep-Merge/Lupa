'use client';

import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { checkReceipt, D, grossApplied, type Currency } from '@lupa/core';
import { api } from '@/lib/api';
import { groupedAmount } from '@/lib/contract-money';
import { cleanMoney, useForm } from '@/lib/form';
import { todayBogota, useFmt } from '@/lib/providers';
import type { BillRow, ExpenseCategory, InstalmentRow, OrderRow, ProjectRow, TeamMember, VendorRow } from '@/lib/types';
import { Drawer, Field, FormError, Grid, Segmented, ease } from './ui';
import { Select } from './select';
import { DateInput } from './date-input';

export { Footer as FormFooter };
export const METHODS = ['Transferencia', 'Consignación', 'Efectivo', 'Otro'] as const;

/** A money input that keeps what the person types and sends a clean decimal. */
export function MoneyInput({ value, onChange, currency, autoFocus, displayValue }: {
  value: string; onChange(v: string): void; currency: Currency; autoFocus?: boolean; displayValue?: string;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="money-input">
      <span>{currency === 'COP' ? '$' : 'US$'}</span>
      <input className="input num" inputMode="decimal" autoFocus={autoFocus} value={editing ? value : displayValue ?? value}
        onFocus={() => setEditing(true)} onBlur={() => setEditing(false)} onChange={(e) => onChange(e.target.value)} placeholder="0" />
    </div>
  );
}

function Footer({ busy, disabled, onCancel, form }: { busy: boolean; disabled?: boolean; onCancel(): void; form: string }) {
  const t = useTranslations('common');
  return (
    <>
      <button type="button" className="btn btn-ghost" onClick={onCancel}>{t('cancel')}</button>
      <button type="submit" form={form} className="btn btn-primary" disabled={busy || disabled}>{busy ? t('saving') : t('save')}</button>
    </>
  );
}

export function ProjectPicker({ value, onChange, error }: { value: string; onChange(id: string): void; error?: string }) {
  const t = useTranslations('common');
  const { data } = useSWR<ProjectRow[]>('/projects');
  return (
    <Field label={t('project')} error={error}>
      <Select required value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled>—</option>
        {data?.filter((p) => p.status !== 'CLOSED').map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
      </Select>
    </Field>
  );
}

/* ───────── Instalment ───────── */

type EditableInstalment = Pick<InstalmentRow, 'id' | 'name' | 'amount' | 'issueDate' | 'dueDate'>;

export function InstalmentDrawer({ edit, onClose, projectId, projectName, currency, onDone }: {
  edit?: EditableInstalment; onClose(): void; projectId: string; projectName: string; currency: Currency; onDone(): void;
}) {
  const t = useTranslations('projects');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const f = useForm({
    name: edit?.name ?? '', amount: edit?.amount.replace(/\.00$/, '') ?? '',
    issueDate: edit ? edit.issueDate ?? '' : todayBogota(), dueDate: edit ? edit.dueDate ?? '' : todayBogota(),
  });
  const v = f.values;
  const name = v.name.trim();
  const amount = cleanMoney(v.amount, currency);
  const validAmount = /^[\d.,\s$]+$/.test(v.amount) && /^\d{1,16}(\.\d{1,2})?$/.test(amount);
  const issueDate = v.issueDate || null;
  const dueDate = v.dueDate || null;
  const dateError = !!issueDate !== !!dueDate ? te('instalmentDatesRequired')
    : issueDate && dueDate && dueDate < issueDate ? te('dueBeforeIssue') : null;
  const amountError = !validAmount ? te('money') : D(amount).lte(0) ? te('amountPositive') : null;
  const body = {
    ...(!edit || name !== edit.name ? { name } : {}),
    ...(!edit || (validAmount && !D(amount).eq(edit.amount)) ? { amount } : {}),
    ...(!edit || issueDate !== edit.issueDate || dueDate !== edit.dueDate ? { issueDate, dueDate } : {}),
  };
  const disabled = name.length < 2 || !!amountError || !!dateError || !Object.keys(body).length;
  return (
    <Drawer open onClose={onClose} title={edit ? t('editInstalment') : t('addInstalment')} sub={projectName}
      footer={<Footer busy={f.busy} disabled={disabled} onCancel={onClose} form="inst" />}>
      <form id="inst" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        if (disabled || f.busy) return;
        const ok = edit
          ? await f.submit(() => api(`/instalments/${edit.id}`, { method: 'PATCH', body }), tc('saved'))
          : await f.submit(() => api(`/projects/${projectId}/instalments`, { body }), tc('created'));
        if (ok) { onDone(); onClose(); }
      }}>
        <Field label={tc('name')} error={v.name && name.length < 2 ? te('tooShort') : f.errors.name}>
          <input className="input" required minLength={2} maxLength={120} autoFocus={!edit} value={v.name} onChange={(e) => f.set('name', e.target.value)} placeholder={t('instalmentExample')} />
        </Field>
        <Field label={`${tc('amount')} (${currency})`} error={v.amount && amountError ? amountError : f.errors.amount}>
          <MoneyInput currency={currency} value={v.amount} displayValue={validAmount ? groupedAmount(amount, currency) : undefined} onChange={(x) => f.set('amount', x)} />
        </Field>
        <Grid>
          <Field label={t('issueDate')} error={f.errors.issueDate}><DateInput aria-label={t('issueDate')} placeholder={tc('pendingDate')} value={v.issueDate} onChange={(e) => f.set('issueDate', e.target.value)} /></Field>
          <Field label={t('dueDate')} error={f.errors.dueDate}><DateInput aria-label={t('dueDate')} placeholder={tc('pendingDate')} min={v.issueDate || undefined} value={v.dueDate} onChange={(e) => f.set('dueDate', e.target.value)} /></Field>
        </Grid>
        <span className="hint">{t('instalmentDatesHint')}</span>
        <FormError text={dateError ?? f.formError} />
      </form>
    </Drawer>
  );
}

/* ───────── Payment received ───────── */

export function PaymentDrawer({ open, onClose, projectId: fixed, billId: preset, onDone }: { open: boolean; onClose(): void; projectId?: string; billId?: string; onDone(): void }) {
  const t = useTranslations('payments');
  const tc = useTranslations('common');
  const tm = useTranslations('enums.method');
  const ts = useTranslations('enums.paymentStatus');
  const te = useTranslations('errors');
  const fmt = useFmt();
  const blank = () => ({ projectId: fixed ?? '', billId: preset ?? '', orderId: '', amount: '', retefuente: '', reteica: '', reteiva: '', date: todayBogota(), reference: '', method: 'Transferencia', notes: '', status: 'RECORDED' as 'RECORDED' | 'CONFIRMED' });
  const f = useForm(blank());
  useEffect(() => { if (open) f.setValues(blank()); }, [open, fixed, preset]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  // Project first, then its issued bills that still owe something; each list narrows the next.
  const { data: bills } = useSWR<BillRow[]>(open && v.projectId ? `/bills?projectId=${v.projectId}` : null);
  const { data: fromBill } = useSWR<BillRow>(open && !v.projectId && preset ? `/bills/${preset}` : null);
  useEffect(() => { if (fromBill && !v.projectId) f.set('projectId', fromBill.projectId); }, [fromBill]); // eslint-disable-line react-hooks/exhaustive-deps
  const open_ = (bills ?? []).filter((b) => b.status !== 'DRAFT' && b.status !== 'CANCELLED' && (Number(b.balance) > 0 || b.id === v.billId));
  const bill = open_.find((b) => b.id === v.billId);
  // Approved income orders on this bill: they reserve part of its balance.
  const { data: orderRows } = useSWR<OrderRow[]>(open && v.projectId && v.billId ? `/orders?type=INCOME&projectId=${v.projectId}` : null, { shouldRetryOnError: false });
  const orders = (orderRows ?? []).filter((o) => o.billId === v.billId && (o.status === 'APPROVED' || o.status === 'SCHEDULED') && Number(o.balance) > 0);
  const order = orders.find((o) => o.id === v.orderId);
  const reserved = orders.filter((o) => o.id !== v.orderId).reduce((a, o) => a + Number(o.balance), 0).toFixed(2);
  const currency: Currency = bill?.currency ?? bills?.[0]?.currency ?? 'COP';
  const money = (x: string) => (x ? cleanMoney(x, currency) : '0');
  const w = { retefuente: money(v.retefuente), reteica: money(v.reteica), reteiva: money(v.reteiva) };
  const gross = Number(grossApplied(money(v.amount), w));
  const receiptRule = bill ? checkReceipt({ amount: money(v.amount), date: v.date, ...w }, { issueDate: bill.issueDate, balance: bill.balance ?? bill.amount, reservedByOthers: reserved }, todayBogota()) : null;
  const rule = order && gross > Number(order.balance) ? 'settlementExceeded'
    : receiptRule === 'overpayment' && !order && bill && gross <= Number(bill.balance) ? 'reservedByOrder' : receiptRule;
  const left = bill ? Math.max(0, Number(bill.balance) - gross) : 0;
  const tone = rule && gross > 0 ? 'berry' : 'teal';
  return (
    <Drawer open={open} onClose={onClose} title={t('new')} sub={t('lockedNote')} width={640} footer={<Footer busy={f.busy} onCancel={onClose} form="pay" />}>
      <form id="pay" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const ok = await f.submit(() => api('/payments', { body: {
          projectId: v.projectId, direction: 'IN', instalmentId: bill?.instalmentId ?? null, orderId: v.orderId || null, amount: money(v.amount), ...w,
          date: v.date, reference: v.reference, method: v.method || null, notes: v.notes || null, confirmed: v.status === 'CONFIRMED',
        } }), tc('created'));
        if (ok) { onDone(); onClose(); }
      }}>
        {!fixed && <ProjectPicker value={v.projectId} onChange={(id) => { f.set('projectId', id); f.set('billId', ''); f.set('orderId', ''); }} error={f.errors.projectId} />}
        <Grid>
          <Field label={t('bill')} error={f.errors.instalmentId}>
            <Select required value={v.billId} onChange={(e) => { f.set('billId', e.target.value); f.set('orderId', ''); }} disabled={!bills}>
              <option value="" disabled>—</option>
              {open_.map((b) => <option key={b.id} value={b.id}>{b.number} · {fmt.money(b.balance ?? b.amount, b.currency ?? currency)}</option>)}
            </Select>
          </Field>
          <Field label={t('order')} hint={orders.length ? t('ordersLater') : undefined}>
            <Select value={v.orderId} disabled={!orders.length} onChange={(e) => f.set('orderId', e.target.value)}>
              <option value="">{t('orderDirect')}</option>
              {orders.map((o) => <option key={o.id} value={o.id}>{o.number} · {fmt.money(o.balance, currency)}</option>)}
            </Select>
          </Field>
        </Grid>
        <Grid>
          <Field label={tc('date')} hint={bill ? t('dateHint', { date: fmt.date(bill.issueDate) }) : undefined} error={f.errors.date}>
            <DateInput required min={bill?.issueDate} max={todayBogota()} value={v.date} onChange={(e) => f.set('date', e.target.value)} />
          </Field>
          <Field label={t('reference')} error={f.errors.reference}><input className="input" required minLength={2} value={v.reference} onChange={(e) => f.set('reference', e.target.value)} /></Field>
        </Grid>
        <Field label={t('amountReceived')} hint={t('cashZero')} error={f.errors.amount}><MoneyInput currency={currency} value={v.amount} onChange={(x) => f.set('amount', x)} /></Field>
        <div className="grid-3">
          <Field label={t('retefuente')} optional error={f.errors.retefuente}><MoneyInput currency={currency} value={v.retefuente} onChange={(x) => f.set('retefuente', x)} /></Field>
          <Field label={t('reteica')} optional error={f.errors.reteica}><MoneyInput currency={currency} value={v.reteica} onChange={(x) => f.set('reteica', x)} /></Field>
          <Field label={t('reteiva')} optional error={f.errors.reteiva}><MoneyInput currency={currency} value={v.reteiva} onChange={(x) => f.set('reteiva', x)} /></Field>
        </div>
        <AnimatePresence initial={false}>
          {bill && gross > 0 && (
            <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.25, ease }}>
              <div style={{ padding: '12px 14px', borderRadius: 12, background: `var(--${tone}-soft)`, color: `var(--${tone})`, fontSize: 13.5, display: 'grid', gap: 2 }}>
                <strong className="num">{t('appliesNote', { amount: fmt.money(gross, currency), rest: fmt.money(left, currency) })}</strong>
                <span>{rule ? te(rule as never) : t('billBalance', { amount: fmt.money(bill.balance ?? bill.amount, currency) })}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <Grid>
          <Field label={t('method')}>
            <Select value={v.method} onChange={(e) => f.set('method', e.target.value)}>{METHODS.map((m) => <option key={m} value={m}>{tm(m)}</option>)}</Select>
          </Field>
          <Field label={t('recordAs')}>
            <Segmented<'RECORDED' | 'CONFIRMED'> size="sm" slide={false} value={v.status} onChange={(x) => f.set('status', x)} options={(['RECORDED', 'CONFIRMED'] as const).map((x) => ({ value: x, label: ts(x) }))} />
          </Field>
        </Grid>
        <Field label={tc('notes')} optional><textarea className="textarea" rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}

/* ───────── Expense ───────── */

const CATEGORIES: ExpenseCategory[] = ['INFRASTRUCTURE', 'THIRD_PARTY', 'TOOLS', 'STAFF', 'OTHER'];

/** A cost: pending (a note to pay) or paid (with its reference, recorded with its outgoing payment). */
export function ExpenseDrawer({ open, canPay, onClose, projectId: fixed, category, onDone }: { open: boolean; canPay: boolean; onClose(): void; projectId?: string; category?: ExpenseCategory; onDone(): void }) {
  const t = useTranslations('costs');
  const tc = useTranslations('common');
  const te = useTranslations('enums.expenseCategory');
  const ts = useTranslations('enums.expenseStatus');
  const tm = useTranslations('enums.method');
  const blank = () => ({ projectId: fixed ?? '', category: category ?? 'INFRASTRUCTURE' as ExpenseCategory, description: '', vendorId: '', payee: '', amount: '', date: todayBogota(), status: (canPay ? 'PAID' : 'PENDING') as 'PENDING' | 'PAID', reference: '', method: 'Transferencia', notes: '' });
  const f = useForm(blank());
  useEffect(() => { if (open) { f.setValues(blank()); f.setFormError(null); } }, [open, fixed, category]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  const { data: project } = useSWR<ProjectRow>(open && v.projectId ? `/projects/${v.projectId}` : null);
  const { data: vendors } = useSWR<VendorRow[]>(open ? '/vendors' : null);
  const currency: Currency = project?.currency ?? 'COP';
  const paid = canPay && v.status === 'PAID';
  return (
    <Drawer open={open} onClose={onClose} title={t('newExpense')} sub={paid ? t('paidHint') : t('pendingHint')} width={600} footer={<Footer busy={f.busy} onCancel={onClose} form="exp" />}>
      <form id="exp" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const vendor = vendors?.find((x) => x.id === v.vendorId);
        const ok = await f.submit(() => api('/expenses', { body: {
          projectId: v.projectId, category: v.category, description: v.description, vendorId: v.vendorId || null, payee: vendor?.name ?? (v.payee || null),
          amount: cleanMoney(v.amount, currency), date: v.date, status: paid ? 'PAID' : 'PENDING', reference: paid ? v.reference : (v.reference || null), method: paid ? v.method : null, notes: v.notes || null,
        } }), tc('created'));
        if (ok) { onDone(); onClose(); }
      }}>
        {!fixed && <ProjectPicker value={v.projectId} onChange={(id) => f.set('projectId', id)} error={f.errors.projectId} />}
        <Field label={t('statusLabel')}>
          {canPay ? <Segmented<'PENDING' | 'PAID'> size="sm" slide={false} value={v.status} onChange={(x) => f.set('status', x)} options={(['PAID', 'PENDING'] as const).map((x) => ({ value: x, label: ts(x) }))} /> : <span>{ts('PENDING')}</span>}
        </Field>
        <Grid>
          <Field label={t('category')}>
            <Select value={v.category} onChange={(e) => f.set('category', e.target.value as ExpenseCategory)}>{CATEGORIES.map((c) => <option key={c} value={c}>{te(c)}</option>)}</Select>
          </Field>
          <Field label={t('vendor')} optional>
            <Select value={v.vendorId} onChange={(e) => f.set('vendorId', e.target.value)}>
              <option value="">{t('noVendor')}</option>
              {vendors?.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          </Field>
        </Grid>
        <Field label={t('description')} error={f.errors.description}><input className="input" required minLength={2} value={v.description} onChange={(e) => f.set('description', e.target.value)} /></Field>
        {!v.vendorId && <Field label={t('payee')} optional><input className="input" value={v.payee} onChange={(e) => f.set('payee', e.target.value)} /></Field>}
        <Grid>
          <Field label={tc('amount')} error={f.errors.amount}><MoneyInput currency={currency} value={v.amount} onChange={(x) => f.set('amount', x)} /></Field>
          <Field label={tc('date')} error={f.errors.date}><DateInput required max={paid ? todayBogota() : undefined} value={v.date} onChange={(e) => f.set('date', e.target.value)} /></Field>
        </Grid>
        {paid && (
          <Grid>
            <Field label={t('reference')} hint={t('referenceHint')} error={f.errors.reference}><input className="input" required minLength={2} value={v.reference} onChange={(e) => f.set('reference', e.target.value)} /></Field>
            <Field label={t('method')}>
              <Select value={v.method} onChange={(e) => f.set('method', e.target.value)}>{METHODS.map((m) => <option key={m} value={m}>{tm(m)}</option>)}</Select>
            </Field>
          </Grid>
        )}
        <Field label={tc('notes')} optional><textarea className="textarea" rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}

/* ───────── Team payment: cost and outflow together ───────── */

export function TeamPaymentDrawer({ open, onClose, projectId: fixed, memberId, onDone }: { open: boolean; onClose(): void; projectId?: string; memberId?: string; onDone(): void }) {
  const t = useTranslations('costs');
  const tc = useTranslations('common');
  const tp = useTranslations('payments');
  const tm = useTranslations('enums.method');
  const blank = () => ({ projectId: fixed ?? '', teamMemberId: memberId ?? '', amount: '', date: todayBogota(), reference: '', description: '', method: 'Transferencia' });
  const f = useForm(blank());
  useEffect(() => { if (open) f.setValues(blank()); }, [open, fixed, memberId]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: team } = useSWR<TeamMember[]>(open ? '/team' : null);
  const { data: project } = useSWR<ProjectRow>(open && f.values.projectId ? `/projects/${f.values.projectId}` : null);
  const currency: Currency = project?.currency ?? 'COP';
  return (
    <Drawer open={open} onClose={onClose} title={t('payTeam')} sub={t('teamPaymentHint')} footer={<Footer busy={f.busy} onCancel={onClose} form="tpay" />}>
      <form id="tpay" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const v = f.values;
        const ok = await f.submit(() => api('/team-payments', { body: { ...v, description: v.description || undefined, amount: cleanMoney(v.amount, currency) } }), tc('created'));
        if (ok) { onDone(); onClose(); }
      }}>
        <Field label={t('member')} error={f.errors.teamMemberId}>
          <Select required value={f.values.teamMemberId} onChange={(e) => f.set('teamMemberId', e.target.value)}>
            <option value="" disabled>—</option>
            {team?.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.name}{m.specialty ? ` · ${m.specialty}` : ''}</option>)}
          </Select>
        </Field>
        {!fixed && <ProjectPicker value={f.values.projectId} onChange={(id) => f.set('projectId', id)} error={f.errors.projectId} />}
        <Grid>
          <Field label={tc('amount')} error={f.errors.amount}><MoneyInput currency={currency} value={f.values.amount} onChange={(v) => f.set('amount', v)} /></Field>
          <Field label={tc('date')} error={f.errors.date}><DateInput required value={f.values.date} onChange={(e) => f.set('date', e.target.value)} /></Field>
        </Grid>
        <Grid>
          <Field label={tp('reference')} error={f.errors.reference}><input className="input" required minLength={2} value={f.values.reference} onChange={(e) => f.set('reference', e.target.value)} /></Field>
          <Field label={tp('method')}>
            <Select value={f.values.method} onChange={(e) => f.set('method', e.target.value)}>{METHODS.map((m) => <option key={m} value={m}>{tm(m)}</option>)}</Select>
          </Field>
        </Grid>
        <Field label={t('description')} optional><input className="input" value={f.values.description} onChange={(e) => f.set('description', e.target.value)} /></Field>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}
