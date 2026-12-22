'use client';

import { motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { ShieldCheck } from 'lucide-react';
import { Brand } from '@/components/brand';
import { AuthShowcase } from '@/components/auth-showcase';
import { ThemeToggle } from '@/components/theme';
import { Segmented, ease } from '@/components/ui';
import { usePrefs } from '@/lib/providers';

/**
 * Sign-in frame in the navy workspace: the form on the left and, on the right, a quiet panel
 * with the promise of the product and a live preview that tours its main screens. The panel steps aside on small screens.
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

      <AuthShowcase />
    </div>
  );
}
