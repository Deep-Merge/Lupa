'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { NextIntlClientProvider, useFormatter, useTranslations } from 'next-intl';
import { SWRConfig } from 'swr';
import { AnimatePresence, motion } from 'motion/react';
import { formatCompact, formatMoney, type Currency } from '@lupa/core';
import { api, ApiError, fetcher } from './api';
import es from '@/i18n/es';
import en from '@/i18n/en';
import type { Locale } from './types';

const MESSAGES = { es, en };
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

/** Today in Bogotá as YYYY-MM-DD. */
export function todayBogota() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/* ───────── Preferences: language, theme, currency, cut-off, client filter ───────── */

type Theme = 'light' | 'dark' | 'system';
interface Prefs {
  locale: Locale; setLocale(l: Locale, persist?: boolean): void;
  theme: Theme; setTheme(t: Theme): void;
  currency: Currency; setCurrency(c: Currency): void;
  cutoff: string; setCutoff(d: string): void;
  clientId: string; setClientId(id: string): void;
}
const PrefsCtx = createContext<Prefs | null>(null);
export const usePrefs = () => useContext(PrefsCtx)!;

/** The theme a running transition is switching to; other calls leave the page alone until it is done. */
let pending: string | null = null;

/**
 * Switches light/dark as one soft cross-fade of the whole page (View Transitions): the browser
 * fades between still pictures of the page before and after, so nothing re-renders while it
 * plays and it stays smooth without a graphics card. Timing lives in globals.css. Colour
 * transitions are paused for the swap so the new picture is final. Instant on load, for reduced
 * motion, and where unsupported.
 */
function applyTheme(t: Theme, animate = false) {
  const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const root = document.documentElement;
  const next = dark ? 'dark' : 'light';
  if (pending === next || (pending === null && root.dataset.theme === next)) return;
  const swap = () => { root.classList.add('theme-flip'); root.dataset.theme = next; void root.offsetHeight; };
  const done = () => { pending = null; requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-flip'))); };
  const vt = (document as Document & { startViewTransition?(cb: () => void): { finished: Promise<void> } }).startViewTransition;
  if (animate && vt && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    pending = next;
    vt.call(document, swap).finished.finally(done);
  } else {
    swap();
    done();
  }
}

/* ───────── Toasts ───────── */

interface Toast { id: number; text: string; tone: 'ok' | 'error' }
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

function Toasts({ items }: { items: Toast[] }) {
  return (
    <div aria-live="polite" style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 80, display: 'grid', gap: 10, maxWidth: 'calc(100vw - 40px)' }}>
      <AnimatePresence initial={false}>
        {items.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98, transition: { duration: 0.18 } }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            style={{
              display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderRadius: 14, minWidth: 260,
              background: 'var(--ink)', color: 'var(--bg)', boxShadow: 'var(--shadow-lg)', fontSize: 14, fontWeight: 500,
            }}
          >
            <span style={{ width: 8, height: 8, borderRadius: 9, flex: 'none', background: t.tone === 'ok' ? '#4fc3bb' : '#ee88a7' }} />
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [locale, setLocaleState] = useState<Locale>('es');
  const [theme, setThemeState] = useState<Theme>('light');
  const [currency, setCurrencyState] = useState<Currency>('COP');
  const [cutoff, setCutoffState] = useState(todayBogota());
  const [clientId, setClientIdState] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    const l = read('lupa-locale');
    // Saved preferences are read after hydration so server and client render the same first frame.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (l === 'es' || l === 'en') setLocaleState(l);
    const t = read('lupa-theme') as Theme | null;
    if (t) setThemeState(t);
    const c = read('lupa-currency');
    if (c === 'COP' || c === 'USD') setCurrencyState(c);
    setReady(true);
  }, []);

  useEffect(() => {
    applyTheme(theme);
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => applyTheme('system');
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = locale === 'es' ? 'es-CO' : 'en';
  }, [locale]);

  const setLocale = useCallback((l: Locale, persist = true) => {
    setLocaleState(l);
    write('lupa-locale', l);
    if (persist) api('/auth/me', { method: 'PATCH', body: { locale: l } }).catch(() => {});
  }, []);

  const toast = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x, { id, text, tone }]);
    setTimeout(() => setToasts((x) => x.filter((t) => t.id !== id)), 3600);
  }, []);

  const prefs = useMemo<Prefs>(() => ({
    locale, setLocale,
    theme, setTheme: (t) => { applyTheme(t, true); setThemeState(t); write('lupa-theme', t); },
    currency, setCurrency: (c) => { setCurrencyState(c); write('lupa-currency', c); },
    cutoff, setCutoff: setCutoffState,
    clientId, setClientId: setClientIdState,
  }), [locale, setLocale, theme, currency, cutoff, clientId]);

  return (
    <PrefsCtx.Provider value={prefs}>
      <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]} timeZone="America/Bogota" onError={() => {}}>
        <SWRConfig
          value={{
            fetcher,
            keepPreviousData: true,
            revalidateOnFocus: true,
            shouldRetryOnError: (e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500),
            onError: (e) => {
              if (e instanceof ApiError && e.status === 401 && !location.pathname.startsWith('/login') && !location.pathname.includes('password')) {
                // A full reload on an expired session drops every cached figure from memory.
                // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                location.assign('/login?next=' + encodeURIComponent(location.pathname));
              }
            },
          }}
        >
          <ToastCtx.Provider value={toast}>
            <div style={{ opacity: ready ? 1 : 0, transition: 'opacity .35s var(--ease)' }}>{children}</div>
            <Toasts items={toasts} />
          </ToastCtx.Provider>
        </SWRConfig>
      </NextIntlClientProvider>
    </PrefsCtx.Provider>
  );
}

/* ───────── Formatting in the active language ───────── */

export function useFmt() {
  const { locale } = usePrefs();
  const f = useFormatter();
  return useMemo(() => ({
    money: (v: string | number | null | undefined, c: Currency) => formatMoney(v ?? 0, c, locale),
    compact: (v: string | number | null | undefined, c: Currency) => formatCompact(v ?? 0, c, locale),
    date: (d: string | null | undefined, style: 'short' | 'long' = 'short') => {
      if (!d) return '—';
      const [y, m, day] = d.slice(0, 10).split('-').map(Number);
      return f.dateTime(new Date(Date.UTC(y, m - 1, day, 12)), style === 'long' ? { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' } : { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
    },
    dateTime: (iso: string) => f.dateTime(new Date(iso), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
    month: (ym: string) => {
      const [y, m] = ym.split('-').map(Number);
      return f.dateTime(new Date(Date.UTC(y, m - 1, 15)), { month: 'short', timeZone: 'UTC' }).replace('.', '');
    },
    pct: (n: number) => f.number(n / 100, { style: 'percent', maximumFractionDigits: 0 }),
    bytes: (n: number) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'),
  }), [locale, f]);
}

/** Error code → message in the active language. */
export function useErrorText() {
  const t = useTranslations('errors');
  return useCallback((e: unknown) => {
    const code = e instanceof ApiError ? e.code : 'generic';
    return t.has(code as never) ? t(code as never) : t('generic');
  }, [t]);
}
