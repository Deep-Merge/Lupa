'use client';

import { useState } from 'react';
import { motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { Check, FileText } from 'lucide-react';
import type { Currency } from '@lupa/core';
import { api, withCompany } from '@/lib/api';
import { useForm } from '@/lib/form';
import { todayBogota, useFmt, useToast, useErrorText } from '@/lib/providers';
import type { BillRow, BillStatus } from '@/lib/types';
import { BillBadge, Dialog, Field, FormError, Grid } from './ui';
import { DateInput } from './date-input';

const FLOW: Record<BillStatus, BillStatus[]> = {
  DRAFT: ['ISSUED', 'CANCELLED'], ISSUED: ['FILED', 'CANCELLED'], FILED: ['ACCEPTED', 'OBSERVED', 'CANCELLED'], OBSERVED: ['FILED', 'CANCELLED'], ACCEPTED: [], CANCELLED: [],
};
const STEPS: BillStatus[] = ['DRAFT', 'ISSUED', 'FILED', 'ACCEPTED'];

/** One collection invoice: progress through its states, supports, PDF and next step. */
export function BillPanel({ bill, currency, canEdit, onDone }: { bill: BillRow; currency: Currency; canEdit: boolean; onDone(): void }) {
  const t = useTranslations('billing');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.billStatus');
  const tsp = useTranslations('enums.support');
  const fmt = useFmt();
  const toast = useToast();
  const errText = useErrorText();
  const [dialog, setDialog] = useState<null | 'FILED' | 'OBSERVED'>(null);
  const f = useForm({ filingNumber: bill.filingNumber ?? '', filedAt: bill.filedAt ?? todayBogota(), observation: '' });
  const [busy, setBusy] = useState(false);
  const supports = bill.supports ?? [];
  const done = supports.filter((s) => s.done).length;
  const step = bill.status === 'OBSERVED' ? 2 : STEPS.indexOf(bill.status);
  const dead = bill.status === 'CANCELLED';

  const move = async (status: BillStatus) => {
    if (status === 'FILED' || status === 'OBSERVED') { f.setFormError(null); setDialog(status); return; }
    setBusy(true);
    try { await api(`/bills/${bill.id}`, { method: 'PATCH', body: { status } }); toast(tc('saved')); onDone(); }
    catch (e) { toast(errText(e), 'error'); }
    finally { setBusy(false); }
  };
  const label = (s: BillStatus) => s === 'ISSUED' ? t('toIssued') : s === 'FILED' ? (bill.status === 'OBSERVED' ? t('refile') : t('toFiled')) : s === 'ACCEPTED' ? t('toAccepted') : s === 'OBSERVED' ? t('toObserved') : t('toCancel');

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div style={{ display: 'grid', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><span className="num" style={{ fontWeight: 700, fontSize: 16 }}>{bill.number}</span><BillBadge status={bill.status} /></div>
          <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4 }}>{bill.instalmentName ?? ''}{bill.instalmentName ? ' · ' : ''}{fmt.date(bill.issueDate)}</div>
        </div>
        <div className="num serif" style={{ fontSize: 23, lineHeight: 1.1 }}>{fmt.money(bill.amount, currency)}</div>
      </div>

      {/* State track */}
      {!dead && (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${STEPS.length}, 1fr)`, gap: 6 }} aria-label={tc('status')}>
          {STEPS.map((s, i) => (
            <div key={s} style={{ display: 'grid', gap: 6 }}>
              <div style={{ height: 5, borderRadius: 99, background: 'var(--bg-2)', overflow: 'hidden' }}>
                <motion.i initial={false} animate={{ width: i <= step ? '100%' : '0%' }} transition={{ duration: 0.6, delay: i * 0.08 }}
                  style={{ display: 'block', height: '100%', background: bill.status === 'OBSERVED' && i === 2 ? 'var(--amber)' : 'var(--teal)' }} />
              </div>
              <span style={{ fontSize: 11.5, color: i <= step ? 'var(--ink)' : 'var(--faint)', fontWeight: i === step ? 600 : 400 }}>{bill.status === 'OBSERVED' && i === 2 ? ts('OBSERVED') : ts(s)}</span>
            </div>
          ))}
        </div>
      )}

      {(bill.filingNumber || bill.observation) && (
        <div style={{ display: 'grid', gap: 6, fontSize: 13.5 }}>
          {bill.filingNumber && <div><span style={{ color: 'var(--muted)' }}>{t('filingNumber')}: </span><b className="num">{bill.filingNumber}</b>{bill.filedAt && <span style={{ color: 'var(--muted)' }}> · {fmt.date(bill.filedAt)}</span>}</div>}
          {bill.observation && <div style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--amber-soft)', color: 'var(--amber)' }}>{bill.observation}</div>}
        </div>
      )}

      {/* Supports */}
      {supports.length > 0 && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 8 }}>
            <span style={{ fontWeight: 600 }}>{t('supports')}</span>
            <span style={{ color: 'var(--muted)' }}>{t('supportsDone', { done, total: supports.length })}</span>
          </div>
          <div style={{ display: 'grid', gap: 6 }}>
            {supports.map((s) => (
              <button key={s.id} type="button" className={`check ${s.done ? 'on' : ''}`} disabled={!canEdit || dead}
                onClick={async () => { try { await api(`/bills/${bill.id}/supports/${s.id}`, { method: 'PATCH', body: { done: !s.done } }); onDone(); } catch (e) { toast(errText(e), 'error'); } }}>
                <motion.span className="box" animate={{ scale: s.done ? [1, 1.18, 1] : 1 }} transition={{ duration: 0.3 }}>{s.done && <Check size={13} strokeWidth={3} />}</motion.span>
                {tsp(s.kind)}
              </button>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <a className="btn btn-ghost btn-sm" href={withCompany(`/api/bills/${bill.id}/pdf?lang=es`)} target="_blank" rel="noreferrer"><FileText size={14} />{t('pdfEs')}</a>
        <a className="btn btn-ghost btn-sm" href={withCompany(`/api/bills/${bill.id}/pdf?lang=en`)} target="_blank" rel="noreferrer"><FileText size={14} />{t('pdfEn')}</a>
        {canEdit && FLOW[bill.status].length > 0 && <span style={{ flex: 1 }} />}
        {canEdit && FLOW[bill.status].map((s) => (
          <button key={s} className={`btn btn-sm ${s === 'CANCELLED' ? 'btn-quiet' : s === 'OBSERVED' ? 'btn-ghost' : 'btn-primary'}`} disabled={busy} onClick={() => move(s)}>{label(s)}</button>
        ))}
      </div>

      <Dialog open={!!dialog} onClose={() => setDialog(null)} title={dialog === 'FILED' ? label('FILED') : t('toObserved')}
        footer={<><button className="btn btn-ghost" onClick={() => setDialog(null)}>{tc('cancel')}</button>
          <button className="btn btn-primary" disabled={f.busy} onClick={async () => {
            const v = f.values;
            const body = dialog === 'FILED' ? { status: 'FILED', filingNumber: v.filingNumber, filedAt: v.filedAt } : { status: 'OBSERVED', observation: v.observation };
            const ok = await f.submit(() => api(`/bills/${bill.id}`, { method: 'PATCH', body }), tc('saved'));
            if (ok) { setDialog(null); onDone(); }
          }}>{tc('save')}</button></>}>
        <div style={{ display: 'grid', gap: 16 }}>
          {dialog === 'FILED' ? (
            <Grid>
              <Field label={t('filingNumber')} error={f.errors.filingNumber}><input className="input" autoFocus required value={f.values.filingNumber} onChange={(e) => f.set('filingNumber', e.target.value)} /></Field>
              <Field label={t('filedAt')}><DateInput value={f.values.filedAt} onChange={(e) => f.set('filedAt', e.target.value)} /></Field>
            </Grid>
          ) : (
            <Field label={t('observation')}><textarea className="textarea" rows={4} autoFocus value={f.values.observation} onChange={(e) => f.set('observation', e.target.value)} /></Field>
          )}
          <FormError text={f.formError} />
        </div>
      </Dialog>
    </div>
  );
}
