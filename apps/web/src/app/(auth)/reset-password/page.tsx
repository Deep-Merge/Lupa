'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { CheckCircle2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useForm } from '@/lib/form';
import { Field, FormError, ease } from '@/components/ui';

function Reset() {
  const t = useTranslations('auth');
  const token = useSearchParams().get('token') ?? '';
  const [done, setDone] = useState(false);
  const f = useForm({ password: '', confirm: '' });
  if (done) {
    return (
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease }} style={{ display: 'grid', gap: 18, justifyItems: 'start' }}>
        <span style={{ width: 56, height: 56, borderRadius: 18, display: 'grid', placeItems: 'center', background: 'var(--teal-soft)', color: 'var(--teal)' }}><CheckCircle2 size={24} /></span>
        <h1 className="page" style={{ fontSize: 34 }}>{t('resetDone')}</h1>
        <Link href="/login" className="btn btn-primary">{t('signIn')}</Link>
      </motion.div>
    );
  }
  return (
    <form style={{ display: 'grid', gap: 18 }} onSubmit={(e) => {
      e.preventDefault();
      if (f.values.password !== f.values.confirm) { f.setFormError(t('mismatch')); return; }
      f.submit(async (v) => { await api('/auth/password/reset', { body: { token, password: v.password } }); setDone(true); });
    }}>
      <div>
        <h1 className="page" style={{ fontSize: 36 }}>{t('resetTitle')}</h1>
        <p className="sub">{t('resetText')}</p>
      </div>
      <Field label={t('newPassword')} error={f.errors.password}><input className="input" type="password" minLength={10} autoComplete="new-password" required autoFocus value={f.values.password} onChange={(e) => f.set('password', e.target.value)} /></Field>
      <Field label={t('confirmPassword')}><input className="input" type="password" minLength={10} autoComplete="new-password" required value={f.values.confirm} onChange={(e) => f.set('confirm', e.target.value)} /></Field>
      <FormError text={f.formError} />
      <button className="btn btn-primary" style={{ height: 48 }} disabled={f.busy}>{t('resetTitle')}</button>
    </form>
  );
}

export default function Page() {
  return <Suspense><Reset /></Suspense>;
}
