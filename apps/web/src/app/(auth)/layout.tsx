'use client';

import { motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { ShieldCheck } from 'lucide-react';
import { Brand } from '@/components/brand';
import { ThemeToggle } from '@/components/theme';
import { Segmented, ease } from '@/components/ui';
import { usePrefs } from '@/lib/providers';

/** Illustrative figures for the product preview tiles; they are a picture, not data. */
const TILES = [
  { key: 'tileReceivable', value: '$ 128,4 M', bar: 58 },
  { key: 'tileProgress', value: '64%', bar: 64 },
  { key: 'tileCash', value: '$ 96,2 M', bar: 76 },
] as const;

/**
 * Sign-in frame in the navy workspace: the form on the left and, on the right, a quiet panel
 * with the promise of the product and a small preview of its figures. The panel steps aside on small screens.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const t = useTranslations('auth');
  const p = usePrefs();
  return (
    <div className="auth">
      <div className="auth-side">
        <header className="auth-top">
          <span className="auth-brand"><Brand size={28} /></span>
          <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
            <Segmented size="sm" label="Idioma / Language" value={p.locale} onChange={(l) => p.setLocale(l, false)} options={[{ value: 'es', label: 'ES' }, { value: 'en', label: 'EN' }]} />
            <ThemeToggle />
          </span>
        </header>

        <motion.main className="auth-form" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease }}>
          {children}
        </motion.main>

        <p className="auth-foot"><ShieldCheck size={14} />{t('secure')}</p>
      </div>

      <section className="auth-art" aria-hidden>
        <span className="auth-grid" />
        <motion.div className="auth-copy" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.15, ease }}>
          <p className="auth-kicker">{t('heroKicker')}</p>
          <h2 className="auth-title">{t('heroA')} <em>{t('heroB')}</em></h2>
          <p className="auth-sub">{t('heroSub')}</p>
        </motion.div>
        <motion.div className="auth-preview" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, delay: 0.3, ease }}>
          {TILES.map((x) => (
            <div key={x.key} className="auth-tile auth-float">
              <small>{t(x.key)}</small>
              <b>{x.value}</b>
              <div className="ind-track"><i style={{ width: x.bar + '%' }} /></div>
            </div>
          ))}
        </motion.div>
      </section>
    </div>
  );
}
