'use client';

import { useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { Moon, Sun } from 'lucide-react';

export type Theme = 'dark' | 'light';
const KEY = 'lupa-theme';
const EVENT = 'lupa-theme';
const BAR: Record<Theme, string> = { dark: '#10141d', light: '#f4f6fa' };

const read = (): Theme => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
const subscribe = (cb: () => void) => { addEventListener(EVENT, cb); return () => removeEventListener(EVENT, cb); };

/** The current theme; the layout script has already applied the saved one before the first paint. */
export function useTheme(): [Theme, (t: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, read, () => 'dark' as Theme);
  const set = (t: Theme) => {
    const apply = () => {
      document.documentElement.dataset.theme = t;
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', BAR[t]);
      try { localStorage.setItem(KEY, t); } catch { /* private mode */ }
      dispatchEvent(new Event(EVENT));
    };
    // A cross-fade of the whole page (opacity only) where the browser supports it; instant otherwise.
    const vt = (document as Document & { startViewTransition?: (cb: () => void) => unknown }).startViewTransition;
    if (vt && !matchMedia('(prefers-reduced-motion: reduce)').matches) vt.call(document, apply);
    else apply();
  };
  return [theme, set];
}

export function ThemeToggle() {
  const t = useTranslations('common');
  const [theme, setTheme] = useTheme();
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const label = next === 'light' ? t('themeLight') : t('themeDark');
  return (
    <button type="button" className="btn btn-ghost theme-btn" onClick={() => setTheme(next)} aria-label={label} title={label}>
      <Sun size={16} className={theme === 'light' ? '' : 'off'} aria-hidden />
      <Moon size={16} className={theme === 'dark' ? '' : 'off'} aria-hidden />
    </button>
  );
}
