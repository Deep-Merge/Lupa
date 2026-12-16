'use client';

import { useId, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import useSWR from 'swr';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import {
  BadgeDollarSign, Banknote, Building2, ChevronDown, FileSignature, FolderKanban, History, LayoutDashboard, LogOut, Menu, Moon,
  ArrowRight, ReceiptText, Search, Settings, Sun, UserCircle, Users, Wallet, X,
} from 'lucide-react';
import { canView, type Area } from '@lupa/core';
import { api, qs } from '@/lib/api';
import { usePrefs } from '@/lib/providers';
import type { Me, ProjectRow } from '@/lib/types';
import { Segmented, ease } from './ui';
import { AppSky, SideSky } from './sky';
import { DateInput } from './date-input';

const NAV: { group: 'general' | 'money' | 'control' | 'admin'; items: { href: string; area: Area; key: string; icon: typeof LayoutDashboard }[] }[] = [
  { group: 'general', items: [
    { href: '/', area: 'dashboard', key: 'dashboard', icon: LayoutDashboard },
    { href: '/projects', area: 'projects', key: 'projects', icon: FolderKanban },
    { href: '/clients', area: 'clients', key: 'clients', icon: Building2 },
    { href: '/contracts', area: 'contracts', key: 'contracts', icon: FileSignature },
  ] },
  { group: 'money', items: [
    { href: '/billing', area: 'billing', key: 'billing', icon: ReceiptText },
    { href: '/payments', area: 'payments', key: 'payments', icon: Banknote },
    { href: '/costs', area: 'costs', key: 'costs', icon: Wallet },
    { href: '/receivables', area: 'receivables', key: 'receivables', icon: BadgeDollarSign },
  ] },
  { group: 'admin', items: [
    { href: '/audit', area: 'audit', key: 'audit', icon: History },
    { href: '/users', area: 'users', key: 'users', icon: Users },
    { href: '/settings', area: 'settings', key: 'settings', icon: Settings },
  ] },
];

/** Lupa's mark: a deep-teal tile holding a fine lens and a four-point star (the insight it finds). */
export function LogoMark({ size = 30 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden style={{ flex: 'none', filter: 'drop-shadow(0 4px 10px rgba(6, 60, 57, .35))' }}>
      <defs>
        <linearGradient id={`t${id}`} x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop stopColor="#1aa59c" />
          <stop offset="1" stopColor="#074743" />
        </linearGradient>
        <linearGradient id={`h${id}`} x1="16" y1="0" x2="16" y2="14" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fff" stopOpacity=".28" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#t${id})`} />
      <rect x=".5" y=".5" width="31" height="31" rx="8.5" stroke={`url(#h${id})`} />
      <circle cx="14.2" cy="14.2" r="6.7" stroke="#fff" strokeWidth="2.2" />
      <path d="M19.2 19.2l4.4 4.4" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M14.2 9.9c.4 2.9.9 3.4 4 4.3-3.1.9-3.6 1.4-4 4.3-.4-2.9-.9-3.4-4-4.3 3.1-.9 3.6-1.4 4-4.3z" fill="#ffd9e4" />
    </svg>
  );
}

export function Logo({ light = true, size = 30 }: { light?: boolean; size?: number }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: size * 0.36, color: light ? '#fff' : 'var(--ink)' }}>
      <LogoMark size={size} />
      <span style={{ fontSize: size * 0.74, fontWeight: 700, letterSpacing: '-0.035em', lineHeight: 1 }}>Lupa</span>
    </span>
  );
}

const initials = (n: string) => n.split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();

function Sidebar({ me, onNavigate }: { me: Me; onNavigate?(): void }) {
  const t = useTranslations('nav');
  const tr = useTranslations('roles');
  const path = usePathname();
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));
  return (
    <nav aria-label={t('menu')} className="side">
      <SideSky />
      <div style={{ position: 'relative', padding: '4px 10px 28px' }}><Logo /></div>
      <div className="thin" style={{ position: 'relative', flex: 1, overflowY: 'auto', display: 'grid', alignContent: 'start', gap: 24 }}>
        {NAV.map((g) => {
          const items = g.items.filter((i) => canView(me.user.role, i.area));
          if (!items.length) return null;
          return (
            <div key={g.group}>
              <div className="side-group">{t(g.group)}</div>
              <div style={{ display: 'grid', gap: 2 }}>
                {items.map((i) => {
                  const on = active(i.href);
                  const Icon = i.icon;
                  return (
                    <Link key={i.href} href={i.href} onClick={onNavigate} prefetch className={`side-link${on ? ' on' : ''}`} aria-current={on ? 'page' : undefined}>
                      {on && <motion.span layoutId={onNavigate ? 'nav-pill-m' : 'nav-pill'} className="side-pill" transition={{ type: 'spring', stiffness: 420, damping: 36 }}><span className="side-star" /></motion.span>}
                      <Icon size={18} strokeWidth={on ? 2 : 1.8} style={{ position: 'relative' }} />
                      <span style={{ position: 'relative' }}>{t(i.key)}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <Link href="/profile" onClick={onNavigate} className="side-me">
        <span style={{ width: 36, height: 36, flex: 'none', borderRadius: 11, display: 'grid', placeItems: 'center', background: 'linear-gradient(135deg, #5fd0c7, #0a6e6a)', boxShadow: '0 0 0 1px rgba(255,255,255,.12) inset, 0 6px 16px -6px rgba(95,208,199,.5)', color: '#fff', fontWeight: 700, fontSize: 13 }}>{initials(me.user.name)}</span>
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 14, fontWeight: 600, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{me.user.name}</span>
          <span style={{ display: 'block', fontSize: 12.5, color: 'var(--side-mut)' }}>{tr(me.user.role)}</span>
        </span>
      </Link>
    </nav>
  );
}

/* ───────── Command palette: global search ───────── */

interface Hit { type: 'project' | 'client' | 'contract' | 'bill' | 'payment'; id: string; title: string; sub: string | null; projectId?: string }
const hrefOf = (h: Hit) => h.type === 'project' ? `/projects/${h.id}` : h.type === 'client' ? `/clients/${h.id}` : h.type === 'contract' ? `/contracts?open=${h.id}` : h.type === 'bill' ? `/projects/${h.projectId}?tab=billing` : `/projects/${h.projectId}?tab=costs`;

type Pick = { key: string; title: string; sub: string | null; badge: string; href: string; hit?: Hit; icon?: typeof LayoutDashboard };
const RECENT = 'lupa-recent-search';
const readRecent = (): Hit[] => { try { return JSON.parse(localStorage.getItem(RECENT) ?? '[]'); } catch { return []; } };

function SearchPalette({ open, onClose }: { open: boolean; onClose(): void }) {
  const t = useTranslations('common');
  const tn = useTranslations('nav');
  const te = useTranslations('enums.searchType');
  const router = useRouter();
  const me = useMe();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [recent, setRecent] = useState<Hit[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const typing = q.trim().length >= 2;
  const { data = [] } = useSWR<Hit[]>(open && typing ? `/search${qs({ q })}` : null, { keepPreviousData: true });
  const { data: projects } = useSWR<ProjectRow[]>(open && me && canView(me.user.role, 'projects') ? '/projects' : null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) { setWasOpen(open); if (open) { setQ(''); setSel(0); setRecent(readRecent()); } }
  useEffect(() => { if (!open) return; const id = setTimeout(() => input.current?.focus(), 50); return () => clearTimeout(id); }, [open]);

  // Before typing: recent results, projects that need attention, and quick links.
  const groups: { title: string; items: Pick[] }[] = typing
    ? [{ title: '', items: data.map((h) => ({ key: h.type + h.id, title: h.title, sub: h.sub, badge: te(h.type), href: hrefOf(h), hit: h })) }]
    : [
      { title: t('recent'), items: recent.slice(0, 4).map((h) => ({ key: 'r' + h.type + h.id, title: h.title, sub: h.sub, badge: te(h.type), href: hrefOf(h), hit: h })) },
      { title: t('suggested'), items: (projects ?? []).filter((p) => p.status === 'ACTIVE')
          .sort((a, b) => ({ HIGH: 0, MEDIUM: 1, LOW: 2 }[a.risk] - { HIGH: 0, MEDIUM: 1, LOW: 2 }[b.risk]) || Number(b.overdue ?? 0) - Number(a.overdue ?? 0))
          .slice(0, 4).map((p) => { const h: Hit = { type: 'project', id: p.id, title: p.name, sub: `${p.code} · ${p.clientName ?? ''}` }; return { key: 's' + p.id, title: p.name, sub: h.sub, badge: te('project'), href: hrefOf(h), hit: h }; }) },
      { title: t('jumpTo'), items: NAV.flatMap((g) => g.items).filter((i) => me && canView(me.user.role, i.area) && ['billing', 'receivables', 'payments', 'contracts'].includes(i.key))
          .map((i) => ({ key: 'n' + i.href, title: tn(i.key), sub: null, badge: '', href: i.href, icon: i.icon })) },
    ].filter((g) => g.items.length > 0);
  const flat = groups.flatMap((g) => g.items);

  const go = (it: Pick) => {
    if (it.hit) {
      const next = [it.hit, ...readRecent().filter((h) => !(h.type === it.hit!.type && h.id === it.hit!.id))].slice(0, 6);
      localStorage.setItem(RECENT, JSON.stringify(next));
    }
    onClose(); router.push(it.href);
  };
  let idx = -1;
  return (
    <AnimatePresence>
      {open && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 75, display: 'grid', justifyItems: 'center', alignItems: 'start', padding: '12vh 16px 16px' }}>
          <motion.div onClick={onClose} className="modal-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.div role="dialog" aria-modal="true" initial={{ opacity: 0, y: -12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="modal" style={{ width: 'min(620px, 100%)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '0 18px', borderBottom: '1px solid var(--line)' }}>
              <Search size={18} color="var(--muted)" />
              <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} placeholder={t('searchHint')} aria-label={t('search')}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') onClose();
                  if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, flat.length - 1)); }
                  if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
                  if (e.key === 'Enter' && flat[sel]) go(flat[sel]);
                }}
                style={{ flex: 1, height: 60, border: 0, outline: 'none', background: 'transparent', color: 'var(--ink)', font: 'inherit', fontSize: 16 }} />
              <kbd style={{ fontSize: 11, color: 'var(--muted)', border: '1px solid var(--line-2)', borderRadius: 6, padding: '2px 6px' }}>Esc</kbd>
            </div>
            <div className="thin" style={{ maxHeight: 420, overflowY: 'auto', padding: 8 }}>
              {typing && data.length === 0 && <p style={{ padding: 18, margin: 0, color: 'var(--muted)', textAlign: 'center' }}>{t('noResults')}</p>}
              {groups.map((g) => (
                <div key={g.title || 'results'}>
                  {g.title && <div className="pal-group">{g.title}</div>}
                  {g.items.map((it) => {
                    const i = ++idx;
                    const Icon = it.icon;
                    return (
                      <button key={it.key} className={`pal-item${i === sel ? ' on' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => go(it)}>
                        {Icon && <span className="pal-ico"><Icon size={16} /></span>}
                        <span style={{ minWidth: 0, flex: 1 }}>
                          <span className="pal-title">{it.title}</span>
                          {it.sub && <span className="pal-sub">{it.sub}</span>}
                        </span>
                        {it.badge ? <span className="badge plain" style={{ flex: 'none' }}>{it.badge}</span> : <ArrowRight size={15} className="pal-go" />}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/* ───────── Top bar ───────── */

function TopBar({ me, onMenu, onSearch }: { me: Me; onMenu(): void; onSearch(): void }) {
  const t = useTranslations('common');
  const p = usePrefs();
  const [menu, setMenu] = useState(false);
  const router = useRouter();
  const dark = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
  const signOut = async () => {
    await api('/auth/sign-out', { method: 'POST' }).catch(() => {});
    router.replace('/login');
  };
  return (
    <div style={{ position: 'sticky', top: 0, zIndex: 30, display: 'flex', alignItems: 'center', gap: 10, height: 68, padding: '0 clamp(16px, 3vw, 36px)', background: 'color-mix(in srgb, var(--bg) 82%, transparent)', backdropFilter: 'blur(14px) saturate(1.3)', WebkitBackdropFilter: 'blur(14px) saturate(1.3)', borderBottom: '1px solid var(--line)' }}>
      <button className="btn btn-quiet btn-icon lg-hide" onClick={onMenu} aria-label="Menu"><Menu /></button>
      <button onClick={onSearch} className="btn btn-ghost" style={{ justifyContent: 'flex-start', flex: '0 1 340px', color: 'var(--faint)', fontWeight: 400 }}>
        <Search size={16} /><span className="sm-hide" style={{ flex: 1, textAlign: 'left' }}>{t('search')}</span>
        <kbd className="sm-hide" style={{ fontSize: 11, border: '1px solid var(--line-2)', borderRadius: 6, padding: '1px 6px' }}>Ctrl K</kbd>
      </button>
      <div style={{ flex: 1 }} />
      <div className="sm-hide"><Segmented size="sm" label={t('currency')} value={p.currency} onChange={p.setCurrency} options={[{ value: 'COP', label: 'COP' }, { value: 'USD', label: 'USD' }]} /></div>
      <span className="sm-hide"><DateInput required aria-label={t('cutoff')} title={t('cutoff')} value={p.cutoff} onChange={(e) => e.target.value && p.setCutoff(e.target.value)} style={{ width: 150, height: 38, fontSize: 13 }} /></span>
      <Segmented size="sm" label={t('language')} value={p.locale} onChange={(l) => p.setLocale(l)} options={[{ value: 'es', label: 'ES' }, { value: 'en', label: 'EN' }]} />
      <button className="btn btn-quiet btn-icon" aria-label={dark ? t('lightMode') : t('darkMode')} title={dark ? t('lightMode') : t('darkMode')} onClick={() => p.setTheme(dark ? 'light' : 'dark')}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={dark ? 'sun' : 'moon'} initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 90, opacity: 0 }} transition={{ duration: 0.25 }} style={{ display: 'grid' }}>
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </motion.span>
        </AnimatePresence>
      </button>
      <div style={{ position: 'relative' }}>
        <button className="btn btn-quiet" onClick={() => setMenu((m) => !m)} aria-expanded={menu} style={{ padding: '0 8px' }}>
          <span style={{ width: 32, height: 32, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'var(--teal)', color: '#fff', fontWeight: 700, fontSize: 12 }}>{initials(me.user.name)}</span>
          <ChevronDown size={14} />
        </button>
        <AnimatePresence>
          {menu && (
            <>
              <div onClick={() => setMenu(false)} style={{ position: 'fixed', inset: 0 }} />
              <motion.div initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18, ease }}
                className="card" style={{ position: 'absolute', right: 0, top: 48, width: 230, padding: 6, boxShadow: 'var(--shadow-lg)' }}>
                <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--line)', marginBottom: 4 }}>
                  <div style={{ fontWeight: 600 }}>{me.user.name}</div>
                  <div style={{ fontSize: 13, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{me.user.email}</div>
                </div>
                <Link href="/profile" onClick={() => setMenu(false)} className="btn btn-quiet" style={{ width: '100%', justifyContent: 'flex-start' }}><UserCircle size={16} />{t('profile')}</Link>
                <button onClick={signOut} className="btn btn-quiet" style={{ width: '100%', justifyContent: 'flex-start', color: 'var(--berry)' }}><LogOut size={16} />{t('signOut')}</button>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

/* ───────── Frame ───────── */

export function AppShell({ children }: { children: ReactNode }) {
  const { data: me, error } = useSWR<Me>('/auth/me');
  const p = usePrefs();
  const path = usePathname();
  const [drawer, setDrawer] = useState(false);
  const [search, setSearch] = useState(false);

  // The saved language of the account wins over the browser's on first load.
  const synced = useRef(false);
  useEffect(() => {
    if (me && !synced.current) { synced.current = true; if (me.user.locale !== p.locale) p.setLocale(me.user.locale, false); }
  }, [me, p]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch(true); } };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, []);

  if (!me) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--side)' }}>
        <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.6, ease }}>
          <motion.div animate={error ? {} : { opacity: [1, 0.55, 1] }} transition={{ duration: 1.6, repeat: Infinity }}><Logo size={44} /></motion.div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="shell">
      <AppSky />
      <aside className="shell-side"><Sidebar me={me} /></aside>
      <AnimatePresence>
        {drawer && (
          <div style={{ position: 'fixed', inset: 0, zIndex: 50 }} className="lg-hide">
            <motion.div onClick={() => setDrawer(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} style={{ position: 'absolute', inset: 0, background: 'rgba(4,20,19,.5)' }} />
            <motion.div initial={{ x: -300 }} animate={{ x: 0 }} exit={{ x: -300 }} transition={{ type: 'spring', stiffness: 360, damping: 36 }} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: 280 }}>
              <button onClick={() => setDrawer(false)} className="btn btn-quiet btn-icon" aria-label="Close" style={{ position: 'absolute', right: 8, top: 14, zIndex: 2, color: '#fff' }}><X /></button>
              <Sidebar me={me} onNavigate={() => setDrawer(false)} />
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <div className="shell-main">
        <TopBar me={me} onMenu={() => setDrawer(true)} onSearch={() => setSearch(true)} />
        <motion.main key={path} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease }}
          style={{ padding: 'clamp(20px, 3.2vw, 40px) clamp(16px, 3vw, 36px) 64px', maxWidth: 1320, margin: '0 auto', width: '100%' }}>
          {children}
        </motion.main>
      </div>
      <SearchPalette open={search} onClose={() => setSearch(false)} />
    </div>
  );
}

export function useMe() {
  return useSWR<Me>('/auth/me').data;
}

