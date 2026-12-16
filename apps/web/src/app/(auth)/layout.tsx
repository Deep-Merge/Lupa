'use client';

import { motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { ShieldCheck } from 'lucide-react';
import { Logo } from '@/components/shell';
import { StarField } from '@/components/starfield';
import { CursorFx } from '@/components/cursor-fx';
import { Segmented, ease } from '@/components/ui';
import { usePrefs } from '@/lib/providers';

/**
 * Sign-in frame: one dark glass card under a quiet night sky.
 * Always dark, whatever theme the app uses; the sky freezes for reduced motion.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const t = useTranslations('auth');
  const p = usePrefs();
  return (
    <div className="auth">
      <div className="auth-bg" aria-hidden>
        <span className="nebula nebula-a" />
        <span className="nebula nebula-b" />
        <StarField />
        <span className="auth-horizon" />
        <span className="auth-grain" />
      </div>
      <CursorFx />

      <div className="auth-lang">
        <Segmented size="sm" label="Idioma / Language" value={p.locale} onChange={(l) => p.setLocale(l, false)} options={[{ value: 'es', label: 'ES' }, { value: 'en', label: 'EN' }]} />
      </div>

      <main className="auth-center">
        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease }} style={{ display: 'grid', justifyItems: 'center', gap: 10, marginBottom: 26, textAlign: 'center' }}>
          <Logo size={38} />
          <p className="sub" style={{ margin: 0, maxWidth: '40ch' }}>{t('tagline')}</p>
        </motion.div>

        <motion.div className="auth-card" initial={{ opacity: 0, y: 16, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.75, delay: 0.08, ease }}>
          {children}
        </motion.div>

        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.45 }}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, margin: '24px 0 0', fontSize: 12.5, color: 'var(--muted)', textAlign: 'center' }}>
          <ShieldCheck size={14} color="var(--teal)" />{t('secure')}
        </motion.p>
      </main>
    </div>
  );
}
