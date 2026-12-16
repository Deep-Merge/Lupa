'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { CheckCheck, Check, Undo2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useForm } from '@/lib/form';
import type { PaymentRow } from '@/lib/types';
import { Dialog, Field, FormError } from './ui';

/** Moves a payment along recorded → confirmed → reconciled, or reverses it with a reason. */
export function PaymentActions({ p, onDone }: { p: PaymentRow; onDone(): void }) {
  const t = useTranslations('payments');
  const tc = useTranslations('common');
  const [reversing, setReversing] = useState(false);
  const f = useForm({ reason: '' });
  const move = (status: 'CONFIRMED' | 'RECONCILED') => f.submit(() => api(`/payments/${p.id}/status`, { body: { status } }), tc('saved')).then((ok) => ok && onDone());
  if (p.status === 'REVERSED') return null;
  return (
    <span style={{ display: 'inline-flex', gap: 6 }} onClick={(e) => e.stopPropagation()}>
      {p.status === 'RECORDED' && <button className="btn btn-ghost btn-sm" disabled={f.busy} onClick={() => move('CONFIRMED')}><Check size={14} />{t('confirm')}</button>}
      {p.status === 'CONFIRMED' && <button className="btn btn-ghost btn-sm" disabled={f.busy} onClick={() => move('RECONCILED')}><CheckCheck size={14} />{t('reconcile')}</button>}
      <button className="btn btn-quiet btn-sm" title={t('reverse')} aria-label={t('reverse')} onClick={() => { f.setValues({ reason: '' }); f.setFormError(null); setReversing(true); }}><Undo2 size={14} /></button>
      <Dialog open={reversing} onClose={() => setReversing(false)} title={t('reverseTitle')}
        footer={<><button className="btn btn-ghost" onClick={() => setReversing(false)}>{tc('cancel')}</button>
          <button className="btn btn-danger" disabled={f.busy || f.values.reason.trim().length < 5} onClick={async () => {
            const ok = await f.submit((v) => api(`/payments/${p.id}/status`, { body: { status: 'REVERSED', reason: v.reason.trim() } }), tc('saved'));
            if (ok) { setReversing(false); onDone(); }
          }}>{t('reverse')}</button></>}>
        <p className="sub" style={{ marginTop: 0, marginBottom: 16 }}>{t('reverseText')}</p>
        <Field label={t('reason')}><textarea className="textarea" rows={3} autoFocus value={f.values.reason} onChange={(e) => f.set('reason', e.target.value)} /></Field>
        <div style={{ marginTop: 12 }}><FormError text={f.formError} /></div>
      </Dialog>
    </span>
  );
}
