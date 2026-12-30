'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import useSWR, { useSWRConfig } from 'swr';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import {
  ArrowRight, Banknote, BarChart3, Bell, Building2, ChevronDown, ChevronRight, ClipboardCheck, Coins, FileSignature, FileText, FolderKanban, History,
  KeyRound, Landmark, LayoutDashboard, LayoutGrid, LifeBuoy, ListChecks, LogOut, Menu, ReceiptText, Search, Settings, TrendingUp, UserCircle, Users, Wallet, X,
} from 'lucide-react';
import { canView, canWrite, type Area } from '@lupa/core';
import { api, qs } from '@/lib/api';
import { moduleVisibility, ModuleVisibilityContext, useModuleVisibility, type NavKey } from '@/lib/modules';
import { usePrefs } from '@/lib/providers';
import type { GroupSettings, Me, ProjectRow } from '@/lib/types';
import { Segmented, ease } from './ui';
import { DateInput } from './date-input';
import { ThemeToggle } from './theme';
import { Brand } from './brand';
import { CompanySwitcher } from './company';

interface NavItem { href: string; key: NavKey; icon: typeof LayoutDashboard; area: Area }

/** The sidebar and the visibility editor share the same ordered catalogue. */
export const NAV: { group: 'general' | 'commercial' | 'operations' | 'finance' | 'admin'; items: NavItem[] }[] = [
  { group: 'general', items: [
    { href: '/', key: 'dashboard', icon: LayoutDashboard, area: 'dashboard' },
    { href: '/notifications', key: 'notifications', icon: Bell, area: 'notifications' },
  ] },
  { group: 'commercial', items: [
    { href: '/clients', key: 'clients', icon: Building2, area: 'clients' },
    { href: '/opportunities', key: 'opportunities', icon: TrendingUp, area: 'opportunities' },
    { href: '/quotes', key: 'quotes', icon: FileText, area: 'quotes' },
    { href: '/contracts', key: 'contracts', icon: FileSignature, area: 'contracts' },
  ] },
  { group: 'operations', items: [
    { href: '/projects', key: 'projects', icon: FolderKanban, area: 'projects' },
    { href: '/tasks', key: 'tasks', icon: ListChecks, area: 'tasks' },
    { href: '/support', key: 'support', icon: LifeBuoy, area: 'support' },
    { href: '/licences', key: 'licences', icon: KeyRound, area: 'licences' },
  ] },
  { group: 'finance', items: [
    { href: '/billing', key: 'billing', icon: ReceiptText, area: 'billing' },
    { href: '/orders', key: 'orders', icon: ClipboardCheck, area: 'orders' },
    { href: '/payments', key: 'payments', icon: Banknote, area: 'payments' },
    { href: '/receivables', key: 'receivables', icon: Coins, area: 'receivables' },
    { href: '/costs', key: 'costs', icon: Wallet, area: 'costs' },
    { href: '/treasury', key: 'treasury', icon: Landmark, area: 'treasury' },
  ] },
  { group: 'admin', items: [
    { href: '/modules', key: 'modules', icon: LayoutGrid, area: 'settings' },
    { href: '/reports', key: 'reports', icon: BarChart3, area: 'reports' },
    { href: '/audit', key: 'audit', icon: History, area: 'audit' },
    { href: '/users', key: 'users', icon: Users, area: 'users' },
    { href: '/settings', key: 'settings', icon: Settings, area: 'settings' },
  ] },
];
export const canManageModules = (me: Me) => canWrite(me.user, 'settings') && me.user.companyId === null;
export const fixedModule = (key: NavKey) => key === 'dashboard' || key === 'modules';

function visibleNav(me: Me, hidden: string[] | undefined) {
  return NAV.map(({ group, items }) => ({
    group,
    items: items.filter((i) => i.key === 'modules'
      ? canManageModules(me)
      : canView(me.user, i.area) && (fixedModule(i.key) || (hidden && !hidden.includes(i.key)))),
  })).filter((g) => g.items.length);
}
const isOn = (path: string, href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(href + '/'));

const initials = (n: string) => n.split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();

function Sidebar({ me, nav, onNavigate }: { me: Me; nav: typeof NAV; onNavigate?(): void }) {
  const t = useTranslations('nav');
  const tr = useTranslations('roles');
  const path = usePathname();
  const { cutoff } = usePrefs();
  // Unread alerts at the cut-off: refreshed every minute and after any read-state change.
  const alerts = nav.some((g) => g.items.some((i) => i.key === 'notifications'));
  const { data: count } = useSWR<{ unread: number }>(alerts ? `/notifications/count${qs({ cutoff })}` : null, { refreshInterval: 60_000 });
  return (
    <nav aria-label={t('menu')} className="side">
      <Link href="/" onClick={onNavigate} className="side-brand plain" aria-label="Lupa"><Brand size={27} /></Link>
      <div className="side-nav thin">
        {nav.map(({ group, items }) => {
          return (
            <div key={group}>
              <div className="side-group">{t(group)}</div>
              <div style={{ display: 'grid', gap: 1 }}>
                {items.map((i) => {
                  const on = isOn(path, i.href);
                  const Icon = i.icon;
                  return (
                    <Link key={i.href} href={i.href} onClick={onNavigate} prefetch className={`side-link${on ? ' on' : ''}`} aria-current={on ? 'page' : undefined}>
                      {on && <motion.span layoutId={onNavigate ? 'nav-pill-m' : 'nav-pill'} className="side-pill" transition={{ type: 'spring', stiffness: 520, damping: 42 }} />}
                      <span className="side-ico"><Icon size={16} strokeWidth={on ? 2.1 : 1.8} /></span>
                      <span className="side-txt">{t(i.key)}</span>
                      {i.key === 'notifications' && !!count?.unread && <span className="side-count" aria-label={t('unreadN', { n: count.unread })}>{count.unread > 99 ? '99+' : count.unread}</span>}
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <Link href="/profile" onClick={onNavigate} className="side-me">
        <span className="side-avatar">{initials(me.user.name)}</span>
        <span style={{ minWidth: 0, flex: 1 }}>
          <span style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: 'var(--side-strong)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{me.user.name}</span>
          <span className="side-role">{tr(me.user.role)}</span>
        </span>
        <ChevronRight size={14} color="var(--side-mut)" />
      </Link>
    </nav>
  );
}

/* ───────── Command palette: global search ───────── */

interface Hit { type: 'project' | 'client' | 'contract' | 'bill' | 'payment'; id: string; title: string; sub: string | null; projectId?: string }
const hrefOf = (h: Hit) => h.type === 'project' ? `/projects/${h.id}` : h.type === 'client' ? `/clients/${h.id}` : h.type === 'contract' ? `/contracts?open=${h.id}` : h.type === 'bill' ? `/billing?open=${h.id}` : `/projects/${h.projectId}?tab=finance`;

type Pick = { key: string; title: string; sub: string | null; badge: string; href: string; hit?: Hit; icon?: typeof LayoutDashboard };
const RECENT = 'lupa-recent-search';
const readRecent = (): Hit[] => { try { return JSON.parse(localStorage.getItem(RECENT) ?? '[]'); } catch { return []; } };

function SearchPalette({ nav, open, onClose }: { nav: typeof NAV; open: boolean; onClose(): void }) {
  const t = useTranslations('common');
  const tn = useTranslations('nav');
  const te = useTranslations('enums.searchType');
  const router = useRouter();
  const { isVisible, canNavigate } = useModuleVisibility();
  const visibleHit = (h: Hit) => canNavigate(hrefOf(h)) && (h.type !== 'payment' || isVisible('payments'));
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [recent, setRecent] = useState<Hit[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const typing = q.trim().length >= 2;
  const { data = [] } = useSWR<Hit[]>(open && typing ? `/search${qs({ q })}` : null, { keepPreviousData: true });
  const { data: projects } = useSWR<ProjectRow[]>(open && isVisible('projects') ? '/projects' : null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) { setWasOpen(open); if (open) { setQ(''); setSel(0); setRecent(readRecent()); } }
  useEffect(() => { if (!open) return; const id = setTimeout(() => input.current?.focus(), 50); return () => clearTimeout(id); }, [open]);

  // Before typing: recent results, projects that need attention, and quick links.
  const groups: { title: string; items: Pick[] }[] = typing
    ? [{ title: '', items: data.filter(visibleHit).map((h) => ({ key: h.type + h.id, title: h.title, sub: h.sub, badge: te(h.type), href: hrefOf(h), hit: h })) }]
    : [
      { title: t('recent'), items: recent.filter(visibleHit).slice(0, 4).map((h) => ({ key: 'r' + h.type + h.id, title: h.title, sub: h.sub, badge: te(h.type), href: hrefOf(h), hit: h })) },
      { title: t('suggested'), items: (projects ?? []).filter((p) => isVisible('projects') && p.status === 'ACTIVE')
          .sort((a, b) => ({ HIGH: 0, MEDIUM: 1, LOW: 2 }[a.risk] - { HIGH: 0, MEDIUM: 1, LOW: 2 }[b.risk]) || Number(b.overdue ?? 0) - Number(a.overdue ?? 0))
          .slice(0, 4).map((p) => { const h: Hit = { type: 'project', id: p.id, title: p.name, sub: `${p.code} · ${p.clientName ?? ''}` }; return { key: 's' + p.id, title: p.name, sub: h.sub, badge: te('project'), href: hrefOf(h), hit: h }; }) },
      { title: t('jumpTo'), items: nav.flatMap((g) => g.items).filter((i) => ['billing', 'receivables', 'payments', 'contracts'].includes(i.key))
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
              <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} placeholder={t('search')} aria-label={t('searchHint')}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') onClose();
                  if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, flat.length - 1)); }
                  if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
                  if (e.key === 'Enter' && flat[sel]) go(flat[sel]);
                }}
                style={{ flex: 1, minWidth: 0, height: 60, border: 0, outline: 'none', background: 'transparent', color: 'var(--ink)', font: 'inherit', fontSize: 16 }} />
              <kbd style={{ fontSize: 11, color: 'var(--muted)', border: '1px solid var(--line-2)', borderRadius: 6, padding: '2px 6px' }}>Esc</kbd>
            </div>
            <div className="thin" style={{ maxHeight: 420, overflowY: 'auto', padding: 8 }}>
              {!q && <p className="hint" style={{ padding: '4px 12px 8px' }}>{t('searchHint')}</p>}
              {typing && flat.length === 0 && <p style={{ padding: 18, margin: 0, color: 'var(--muted)', textAlign: 'center' }}>{t('noResults')}</p>}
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

/** The page name for the breadcrumb: the menu item that owns the current path. */
function usePageName() {
  const t = useTranslations('nav');
  const path = usePathname();
  if (path.startsWith('/profile')) return t('profile');
  const item = NAV.flatMap((g) => g.items).filter((i) => isOn(path, i.href)).sort((a, b) => b.href.length - a.href.length)[0];
  return item ? t(item.key) : '';
}

function TopBar({ me, onMenu, onSearch }: { me: Me; onMenu(): void; onSearch(): void }) {
  const t = useTranslations('common');
  const p = usePrefs();
  const page = usePageName();
  const [menu, setMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 4);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  const router = useRouter();
  const signOut = async () => {
    await api('/auth/sign-out', { method: 'POST' }).catch(() => {});
    router.replace('/login');
  };
  return (
    <div className={`topbar${scrolled ? ' scrolled' : ''}`}><div className="topbar-in">
      <button className="btn btn-quiet btn-icon lg-hide" onClick={onMenu} aria-label="Menu"><Menu size={18} /></button>
      <div className="crumb sm-hide"><span>Lupa</span><ChevronRight size={13} /><b>{page}</b></div>
      <div style={{ flex: 1 }} />
      <span className="sm-hide"><CompanySwitcher /></span>
      <button onClick={onSearch} className="tb-search" aria-label={t('search')}>
        <Search size={14} /><span className="sm-hide">{t('search')}</span><kbd className="sm-hide">Ctrl K</kbd>
      </button>
      <span className="sm-hide"><Segmented slide={false} size="sm" label={t('currency')} value={p.currency} onChange={p.setCurrency} options={[{ value: 'COP', label: 'COP' }, { value: 'USD', label: 'USD' }]} /></span>
      <span className="sm-hide"><DateInput required aria-label={t('cutoff')} title={t('cutoff')} value={p.cutoff} onChange={(e) => e.target.value && p.setCutoff(e.target.value)} style={{ width: 142, height: 34, fontSize: 12.5 }} /></span>
      <Segmented slide={false} size="sm" label={t('language')} value={p.locale} onChange={(l) => p.setLocale(l)} options={[{ value: 'es', label: 'ES' }, { value: 'en', label: 'EN' }]} />
      <ThemeToggle />
      <span className="tb-sep sm-hide" />
      <div style={{ position: 'relative' }}>
        <button className="btn btn-quiet" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-label={t('profile')} style={{ padding: '0 4px', gap: 6 }}>
          <span className="tb-avatar">{initials(me.user.name)}</span>
          <ChevronDown size={14} />
        </button>
        <AnimatePresence>
          {menu && (
            <>
              <div onClick={() => setMenu(false)} style={{ position: 'fixed', inset: 0 }} />
              <motion.div initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16, ease }}
                className="card" style={{ position: 'absolute', right: 0, top: 44, width: 236, padding: 6, background: 'var(--raised)', boxShadow: 'var(--shadow-lg)' }}>
                <div style={{ padding: '9px 10px', borderBottom: '1px solid var(--line)', marginBottom: 4 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{me.user.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{me.user.email}</div>
                </div>
                <Link href="/profile" onClick={() => setMenu(false)} className="btn btn-quiet" style={{ width: '100%', justifyContent: 'flex-start' }}><UserCircle size={15} />{t('profile')}</Link>
                <button onClick={signOut} className="btn btn-quiet" style={{ width: '100%', justifyContent: 'flex-start', color: 'var(--berry)' }}><LogOut size={15} />{t('signOut')}</button>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>
    </div></div>
  );
}

/* ───────── Frame ───────── */

export function AppShell({ children }: { children: ReactNode }) {
  const { data: me, error } = useSWR<Me>('/auth/me', { refreshInterval: 30_000 });
  const te = useTranslations('errors');
  const tn = useTranslations('nav');
  const { mutate } = useSWRConfig();
  const accessKey = me && JSON.stringify([me.user.id, me.user.companyId, me.user.role, me.user.access]);
  const previousAccess = useRef(accessKey);
  useEffect(() => {
    if (!accessKey) return;
    // Invalidate cached detail records as well as menus when an active session changes permissions.
    if (previousAccess.current && previousAccess.current !== accessKey) {
      void mutate((key) => typeof key === 'string' && !key.startsWith('/auth/') && key !== '/settings', undefined, { revalidate: true });
    }
    previousAccess.current = accessKey;
  }, [accessKey, mutate]);
  const { data: settings, error: settingsError } = useSWR<GroupSettings>('/settings', { refreshInterval: 60_000 });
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

  if (!me || (!settings && !settingsError)) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)' }}>
        <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.6, ease }}>
          <motion.div animate={error ? {} : { opacity: [1, 0.55, 1] }} transition={{ duration: 1.6, repeat: Infinity }}><Brand size={40} /></motion.div>
        </motion.div>
      </div>
    );
  }

  const nav = visibleNav(me, settings?.hiddenModules);
  const route = NAV.flatMap((group) => group.items).find((item) => isOn(path, item.href));
  const allowed = !route || (route.key === 'modules' ? canManageModules(me) : canView(me.user, route.area));
  return (
    <ModuleVisibilityContext.Provider value={moduleVisibility(nav.flatMap((g) => g.items))}>
    <div className="shell">
      <aside className="shell-side"><Sidebar me={me} nav={nav} /></aside>
      <AnimatePresence>
        {drawer && (
          <div style={{ position: 'fixed', inset: 0, zIndex: 50 }} className="lg-hide">
            <motion.div onClick={() => setDrawer(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="modal-scrim" />
            <motion.div initial={{ x: -300 }} animate={{ x: 0 }} exit={{ x: -300 }} transition={{ type: 'spring', stiffness: 360, damping: 36 }} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: 264 }}>
              <button onClick={() => setDrawer(false)} className="btn btn-quiet btn-icon" aria-label="Close" style={{ position: 'absolute', right: 8, top: 12, zIndex: 2, color: 'var(--side-ink)' }}><X /></button>
              <Sidebar me={me} nav={nav} onNavigate={() => setDrawer(false)} />
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <div className="shell-main">
        <TopBar me={me} onMenu={() => setDrawer(true)} onSearch={() => setSearch(true)} />
        <motion.main key={path + accessKey} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease }}
          style={{ padding: 'clamp(18px, 2.6vw, 32px) clamp(16px, 2.6vw, 34px) 64px', maxWidth: 1480, margin: '0 auto', width: '100%' }}>
          {allowed ? children : (
            <div role="alert" className="card card-pad">
              <p>{te('forbidden')}</p>
              <Link className="link-teal" href="/">{tn('dashboard')}</Link>
            </div>
          )}
        </motion.main>
      </div>
      <SearchPalette nav={nav} open={search} onClose={() => setSearch(false)} />
    </div>
    </ModuleVisibilityContext.Provider>
  );
}

export function useMe() {
  return useSWR<Me>('/auth/me').data;
}

