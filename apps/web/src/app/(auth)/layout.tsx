'use client';

import { motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { ShieldCheck } from 'lucide-react';
import { Logo, LogoMark } from '@/components/shell';
import { SunPanel } from '@/components/sunlight';
import { Segmented, ease } from '@/components/ui';
import { usePrefs } from '@/lib/providers';

/**
 * Sign-in frame: a clean light page with the form on the left and, on the right,
 * a rounded panel of warm afternoon sunlight holding the gold lens.
 * Always light, whatever theme the app uses. The panel steps aside on small screens.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const t = useTranslations('auth');
  const p = usePrefs();
  return (
    <div className="auth">
      <div className="auth-side">
        <header className="auth-top">
          <span className="auth-brand"><Logo light={false} size={30} /></span>
          <Segmented size="sm" label="Idioma / Language" value={p.locale} onChange={(l) => p.setLocale(l, false)} options={[{ value: 'es', label: 'ES' }, { value: 'en', label: 'EN' }]} />
        </header>

        <motion.main className="auth-form" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease }}>
          {children}
        </motion.main>

        <p className="auth-foot"><ShieldCheck size={14} />{t('secure')}</p>
      </div>

      <SunPanel>
        <motion.div className="sunp-coin" initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.9, delay: 0.15, ease }}>
          <LogoMark size={150} live />
        </motion.div>
        <motion.div className="sunp-copy" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.25, ease }}>
          <p className="sunp-kicker">{t('heroKicker')}</p>
          <h2 className="sunp-title"><span>{t('heroA')}</span><span className="sunp-gold">{t('heroB')}</span></h2>
          <p className="sunp-sub">{t('heroSub')}</p>
        </motion.div>
      </SunPanel>
    </div>
  );
}
