'use client';

import { motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { ShieldCheck } from 'lucide-react';
import { LogoMark } from '@/components/shell';
import { Sunlight } from '@/components/sunlight';
import { Segmented, ease } from '@/components/ui';
import { usePrefs } from '@/lib/providers';

/**
 * Sign-in frame: one bright card in morning sunshine, under the living gold coin.
 * Always light, whatever theme the app uses; the light holds still for reduced motion.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const t = useTranslations('auth');
  const p = usePrefs();
  return (
    <div className="auth">
      <Sunlight />

      <div className="auth-lang">
        <Segmented size="sm" label="Idioma / Language" value={p.locale} onChange={(l) => p.setLocale(l, false)} options={[{ value: 'es', label: 'ES' }, { value: 'en', label: 'EN' }]} />
      </div>

      <main className="auth-center">
        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease }} style={{ display: 'grid', justifyItems: 'center', gap: 10, marginBottom: 26, textAlign: 'center' }}>
          <LogoMark size={88} live />
          <span className="auth-word">Lupa</span>
          <p className="sub" style={{ margin: 0, maxWidth: '40ch' }}>{t('tagline')}</p>
        </motion.div>

        <motion.div className="auth-card" initial={{ opacity: 0, y: 16, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.75, delay: 0.08, ease }}>
          {children}
        </motion.div>

        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.45 }}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, margin: '24px 0 0', fontSize: 12.5, color: 'var(--muted)', textAlign: 'center' }}>
          <ShieldCheck size={14} color="#c48a1c" />{t('secure')}
        </motion.p>
      </main>
    </div>
  );
}
