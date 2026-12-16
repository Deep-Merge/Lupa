'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { ArrowRight, KeyRound } from 'lucide-react';
import { mutate } from 'swr';
import { api } from '@/lib/api';
import { useForm } from '@/lib/form';
import { usePrefs } from '@/lib/providers';
import type { User } from '@/lib/types';
import { Field, FormError, ease } from '@/components/ui';

function Login() {
  const t = useTranslations('auth');
  const router = useRouter();
  const next = useSearchParams().get('next') || '/';
  const p = usePrefs();
  const [step, setStep] = useState<'password' | 'mfa'>('password');
  const [recovery, setRecovery] = useState(false);
  const f = useForm({ email: '', password: '', code: '' });

  const done = async (user: User | null) => {
    if (user) p.setLocale(user.locale, false);
    await mutate('/auth/me');
    router.replace(next.startsWith('/') ? next : '/');
  };

  const signIn = (e: React.FormEvent) => {
    e.preventDefault();
    f.submit(async (v) => {
      const r = await api<{ mfa: string | null; user: User | null }>('/auth/sign-in', { body: { email: v.email, password: v.password } });
      if (r.mfa === 'pending') setStep('mfa');
      else await done(r.user);
    });
  };
  const verify = (e: React.FormEvent) => {
    e.preventDefault();
    f.submit(async (v) => {
      const r = await api<{ user: User }>('/auth/mfa/verify', { body: recovery ? { recoveryCode: v.code.trim() } : { code: v.code.trim() } });
      await done(r.user);
    });
  };

  return (
    <AnimatePresence mode="wait" initial={false}>
      {step === 'password' ? (
        <motion.form key="pw" onSubmit={signIn} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.35, ease }} style={{ display: 'grid', gap: 18 }}>
          <div>
            <h1 className="page" style={{ fontSize: 40 }}>{t('welcome')}</h1>
          </div>
          <Field label={t('email')}>
            <input className="input" type="email" autoComplete="username" required value={f.values.email} onChange={(e) => f.set('email', e.target.value)} autoFocus />
          </Field>
          <Field label={t('password')}>
            <input className="input" type="password" autoComplete="current-password" required value={f.values.password} onChange={(e) => f.set('password', e.target.value)} />
          </Field>
          <FormError text={f.formError} />
          <button className="btn btn-primary" style={{ height: 48 }} disabled={f.busy}>{f.busy ? t('signingIn') : t('signIn')}{!f.busy && <ArrowRight size={16} />}</button>
          <Link href="/forgot-password" className="link-teal" style={{ justifySelf: 'center', fontSize: 14 }}>{t('forgot')}</Link>
        </motion.form>
      ) : (
        <motion.form key="mfa" onSubmit={verify} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ duration: 0.35, ease }} style={{ display: 'grid', gap: 18 }}>
          <span style={{ width: 52, height: 52, borderRadius: 16, display: 'grid', placeItems: 'center', background: 'var(--teal-soft)', color: 'var(--teal)' }}><KeyRound size={22} /></span>
          <div>
            <h1 className="page" style={{ fontSize: 36 }}>{t('mfaTitle')}</h1>
            <p className="sub">{t('mfaText')}</p>
          </div>
          <Field label={recovery ? t('recoveryCode') : t('code')}>
            <input className="input num" inputMode={recovery ? 'text' : 'numeric'} autoComplete="one-time-code" maxLength={recovery ? 40 : 6} required autoFocus
              value={f.values.code} onChange={(e) => f.set('code', recovery ? e.target.value : e.target.value.replace(/\D/g, ''))}
              style={{ fontSize: 22, letterSpacing: recovery ? 0 : '0.4em', textAlign: 'center', height: 56 }} />
          </Field>
          <FormError text={f.formError} />
          <button className="btn btn-primary" style={{ height: 48 }} disabled={f.busy}>{t('verify')}</button>
          <button type="button" className="btn btn-quiet" onClick={() => { setRecovery((r) => !r); f.set('code', ''); }}>{recovery ? t('useApp') : t('useRecovery')}</button>
        </motion.form>
      )}
    </AnimatePresence>
  );
}

export default function Page() {
  return <Suspense><Login /></Suspense>;
}
