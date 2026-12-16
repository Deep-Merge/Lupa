'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { MailCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useForm } from '@/lib/form';
import { Field, FormError, ease } from '@/components/ui';

export default function ForgotPassword() {
  const t = useTranslations('auth');
  const [sent, setSent] = useState(false);
  const f = useForm({ email: '' });
  return (
    <AnimatePresence mode="wait" initial={false}>
      {!sent ? (
        <motion.form key="f" exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25, ease }} style={{ display: 'grid', gap: 18 }}
          onSubmit={(e) => { e.preventDefault(); f.submit(async (v) => { await api('/auth/password/forgot', { body: { email: v.email } }); setSent(true); }); }}>
          <div>
            <h1 className="page" style={{ fontSize: 36 }}>{t('forgotTitle')}</h1>
            <p className="sub">{t('forgotText')}</p>
          </div>
          <Field label={t('email')}><input className="input" type="email" autoComplete="email" required autoFocus value={f.values.email} onChange={(e) => f.set('email', e.target.value)} /></Field>
          <FormError text={f.formError} />
          <button className="btn btn-primary" style={{ height: 48 }} disabled={f.busy}>{t('sendLink')}</button>
          <Link href="/login" className="link-teal" style={{ justifySelf: 'center', fontSize: 14 }}>{t('backToSignIn')}</Link>
        </motion.form>
      ) : (
        <motion.div key="s" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease }} style={{ display: 'grid', gap: 18, justifyItems: 'start' }}>
          <span style={{ width: 56, height: 56, borderRadius: 18, display: 'grid', placeItems: 'center', background: 'var(--teal-soft)', color: 'var(--teal)' }}><MailCheck size={24} /></span>
          <h1 className="page" style={{ fontSize: 34 }}>{t('forgotTitle')}</h1>
          <p className="sub" style={{ marginTop: 0 }}>{t('linkSent')}</p>
          <Link href="/login" className="btn btn-ghost">{t('backToSignIn')}</Link>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
