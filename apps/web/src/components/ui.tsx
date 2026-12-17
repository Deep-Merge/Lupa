'use client';

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Inbox, Search, X } from 'lucide-react';
import type { InstalmentState } from '@lupa/core';
import type { BillStatus, PaymentStatus, Risk } from '@/lib/types';

export const ease = [0.22, 1, 0.36, 1] as const;

/* ───────── Page frame ───────── */

export function PageHeader({ title, sub, actions, back }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <header style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap', marginBottom: 28 }}>
      <div style={{ minWidth: 0 }}>
        {back}
        <h1 className="page">{title}</h1>
        {sub && <p className="sub">{sub}</p>}
      </div>
      {actions && <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{actions}</div>}
    </header>
  );
}

/** Children rise in one after another: a calm, staggered entrance. */
export function Stagger({ children, className, style }: { children: ReactNode; className?: string; style?: React.CSSProperties }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      style={style}
      initial="h"
      animate="s"
      variants={{ h: {}, s: { transition: { staggerChildren: reduce ? 0 : 0.05 } } }}
    >
      {children}
    </motion.div>
  );
}
export function Item({ children, className, style }: { children: ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <motion.div className={className} style={style} variants={{ h: { opacity: 0, y: 12 }, s: { opacity: 1, y: 0, transition: { duration: 0.55, ease } } }}>
      {children}
    </motion.div>
  );
}

/* ───────── Numbers that glide to their value ───────── */

export function Counter({ value, format }: { value: number; format: (n: number) => string }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (reduce) { from.current = value; return; }
    const start = performance.now(), a = from.current, b = value, dur = 900;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / dur);
      const e = 1 - Math.pow(1 - k, 4);
      setShown(a + (b - a) * e);
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = b;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduce]);
  return <span className="num">{format(reduce ? value : shown)}</span>;
}

/* ───────── Badges for computed states ───────── */

const tone = (x: string): '' | 'teal' | 'berry' | 'amber' => {
  if (x === 'teal' || x === 'berry' || x === 'amber') return x;
  if (['PAID', 'ACCEPTED', 'RECONCILED', 'ACTIVE', 'APPROVED', 'LOW', 'CONFIRMED'].includes(x)) return 'teal';
  if (['OVERDUE', 'OBSERVED', 'REVERSED', 'HIGH', 'SUSPENDED', 'REJECTED', 'CANCELLED'].includes(x)) return 'berry';
  if (['PARTIAL', 'FILED', 'MEDIUM', 'PENDING', 'INVITED', 'ISSUED', 'PAUSED'].includes(x)) return 'amber';
  return '';
};
export function Badge({ value, label, plain }: { value: string; label: ReactNode; plain?: boolean }) {
  return <span className={`badge ${tone(value)} ${plain ? 'plain' : ''}`}>{label}</span>;
}
export function StateBadge({ state }: { state: InstalmentState }) {
  const t = useTranslations('enums.instalmentState');
  return <Badge value={state} label={t(state)} />;
}
export function BillBadge({ status }: { status: BillStatus }) {
  const t = useTranslations('enums.billStatus');
  return <Badge value={status} label={t(status)} />;
}
export function PaymentBadge({ status }: { status: PaymentStatus }) {
  const t = useTranslations('enums.paymentStatus');
  return <Badge value={status} label={t(status)} />;
}
export function RiskBadge({ risk }: { risk: Risk }) {
  const t = useTranslations('enums.risk');
  return <Badge value={risk} label={t(risk)} />;
}

export function Progress({ value, tone: tn }: { value: number; tone?: 'berry' }) {
  const [w, setW] = useState(0);
  useEffect(() => { const r = requestAnimationFrame(() => setW(Math.max(0, Math.min(100, value)))); return () => cancelAnimationFrame(r); }, [value]);
  return <div className="bar"><i style={{ width: w + '%', ...(tn === 'berry' ? { background: 'var(--berry)' } : {}) }} /></div>;
}

/* ───────── Segmented control with a gliding pill ───────── */

/** `slide`: the thumb glides between options. Off for controls that live in the persistent top bar, where a
 *  shared-layout thumb would fly in from its old screen position whenever the page changes; there it fades. */
export function Segmented<T extends string>({ value, options, onChange, size = 'md', label, slide = true }: { value: T; options: { value: T; label: ReactNode; count?: number }[]; onChange(v: T): void; size?: 'sm' | 'md'; label?: string; slide?: boolean }) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} style={{ display: 'inline-flex', padding: 3, borderRadius: 12, background: 'var(--bg-2)', border: '1px solid var(--line)' }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            style={{ position: 'relative', border: 0, background: 'transparent', cursor: 'pointer', height: size === 'sm' ? 30 : 36, padding: size === 'sm' ? '0 10px' : '0 14px', borderRadius: 9, font: 'inherit', fontSize: 13, fontWeight: 600, color: on ? 'var(--ink)' : 'var(--muted)', transition: 'color .25s' }}
          >
            {slide ? on && <motion.span layoutId={id} transition={{ type: 'spring', stiffness: 500, damping: 38 }} style={{ position: 'absolute', inset: 0, borderRadius: 9, background: 'var(--surface)', boxShadow: 'var(--shadow-sm)' }} />
              : <span className="seg-thumb" />}
            <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              {o.label}
              {o.count !== undefined && <span className={`seg-count${on ? ' on' : ''}`}>{o.count}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ───────── Tabs with a sliding underline ───────── */

export function Tabs<T extends string>({ value, tabs, onChange }: { value: T; tabs: { value: T; label: ReactNode; count?: number }[]; onChange(v: T): void }) {
  const id = useId();
  return (
    <div role="tablist" className="thin" style={{ display: 'flex', gap: 4, boxShadow: 'inset 0 -1px 0 var(--line)', overflowX: 'auto', overflowY: 'hidden', marginBottom: 24 }}>
      {tabs.map((t) => {
        const on = t.value === value;
        return (
          <button key={t.value} role="tab" aria-selected={on} onClick={() => onChange(t.value)}
            style={{ position: 'relative', flex: 'none', border: 0, background: 'transparent', cursor: 'pointer', padding: '12px 14px 14px', font: 'inherit', fontSize: 14, fontWeight: 600, color: on ? 'var(--ink)' : 'var(--muted)', transition: 'color .25s' }}>
            {t.label}
            {t.count !== undefined && <span style={{ marginLeft: 8, fontSize: 12, padding: '1px 7px', borderRadius: 99, background: on ? 'var(--teal-soft)' : 'var(--bg-2)', color: on ? 'var(--teal-ink)' : 'var(--muted)' }}>{t.count}</span>}
            {on && <motion.span layoutId={id} transition={{ type: 'spring', stiffness: 480, damping: 36 }} style={{ position: 'absolute', left: 10, right: 10, bottom: 0, height: 2, borderRadius: 2, background: 'var(--teal)' }} />}
          </button>
        );
      })}
    </div>
  );
}

/** Crossfades tab content. */
export function Fade({ k, children }: { k: string; children: ReactNode }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={k} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.28, ease }}>
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/* ───────── Modal (centred; still called Drawer by its callers) and dialog ───────── */

export function Drawer({ open, onClose, title, sub, children, footer, width = 520 }: { open: boolean; onClose(): void; title: ReactNode; sub?: ReactNode; children: ReactNode; footer?: ReactNode; width?: number }) {
  const t = useTranslations('common');
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    const o = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', k); document.body.style.overflow = o; };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <div className="modal-wrap" style={{ zIndex: 60 }}>
          <motion.div onClick={onClose} className="modal-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }} />
          <motion.section role="dialog" aria-modal="true" className="modal"
            initial={{ opacity: 0, y: 18, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98, transition: { duration: 0.16 } }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            style={{ width: `min(${Math.max(width, 560)}px, calc(100vw - 32px))` }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, padding: '24px 26px 18px', borderBottom: '1px solid var(--line)' }}>
              <div>
                <h2 className="serif" style={{ margin: 0, fontSize: 21, lineHeight: 1.25 }}>{title}</h2>
                {sub && <p className="sub" style={{ marginTop: 4 }}>{sub}</p>}
              </div>
              <button className="btn btn-quiet btn-icon" onClick={onClose} aria-label={t('close')}><X /></button>
            </div>
            <div className="thin" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '22px 26px 26px' }}>{children}</div>
            {footer && <div className="modal-foot">{footer}</div>}
          </motion.section>
        </div>
      )}
    </AnimatePresence>
  );
}

export function Dialog({ open, onClose, title, children, footer }: { open: boolean; onClose(): void; title: ReactNode; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'grid', placeItems: 'center', padding: 16 }}>
          <motion.div onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} style={{ position: 'absolute', inset: 0, background: 'rgba(28, 20, 8, 0.42)', backdropFilter: 'blur(3px)' }} />
          <motion.div role="dialog" aria-modal="true" initial={{ opacity: 0, scale: 0.96, y: 10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="card" style={{ position: 'relative', width: 'min(460px, 100%)', padding: 26, boxShadow: 'var(--shadow-lg)' }}>
            <h2 className="serif" style={{ margin: '0 0 12px', fontSize: 20 }}>{title}</h2>
            {children}
            {footer && <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 22 }}>{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/* ───────── Form fields ───────── */

export function Field({ label, hint, error, children, optional }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; optional?: boolean }) {
  const t = useTranslations('common');
  return (
    <label className="field">
      <span className="label">{label}{optional && <span style={{ color: 'var(--faint)', fontWeight: 400 }}> · {t('optional')}</span>}</span>
      {children}
      <AnimatePresence initial={false}>
        {error ? (
          <motion.span className="err" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>{error}</motion.span>
        ) : hint ? <span className="hint">{hint}</span> : null}
      </AnimatePresence>
    </label>
  );
}

export function Grid({ children, cols = 2 }: { children: ReactNode; cols?: number }) {
  return <div style={{ display: 'grid', gap: 18, alignItems: 'start', gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${cols === 1 ? 400 : 200}px), 1fr))` }}>{children}</div>;
}

/* ───────── Empty, loading and error states ───────── */

export function Empty({ text, action }: { text: ReactNode; action?: ReactNode }) {
  return (
    <div style={{ display: 'grid', placeItems: 'center', gap: 12, padding: '48px 20px', textAlign: 'center', color: 'var(--muted)' }}>
      <span style={{ width: 52, height: 52, borderRadius: 16, display: 'grid', placeItems: 'center', background: 'var(--teal-soft)', color: 'var(--teal)' }}><Inbox size={22} /></span>
      <p style={{ margin: 0, maxWidth: 360 }}>{text}</p>
      {action}
    </div>
  );
}

export function Skeleton({ h = 16, w = '100%', r = 8 }: { h?: number; w?: number | string; r?: number }) {
  return <div className="sk" style={{ height: h, width: w, borderRadius: r }} />;
}

export function LoadingCards({ n = 4, h = 120 }: { n?: number; h?: number }) {
  return (
    <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))' }}>
      {Array.from({ length: n }, (_, i) => <div key={i} className="card card-pad" style={{ display: 'grid', gap: 12 }}><Skeleton w="40%" /><Skeleton h={h / 3} w="70%" /><Skeleton h={8} /></div>)}
    </div>
  );
}

export function ErrorState({ onRetry }: { onRetry(): void }) {
  const t = useTranslations('common');
  return <Empty text={t('loadError')} action={<button className="btn btn-ghost" onClick={onRetry}>{t('retry')}</button>} />;
}

/* ───────── Data table: search, sort, row click ───────── */

export interface Col<T> { key: string; label: ReactNode; render(row: T): ReactNode; sort?: (row: T) => string | number; align?: 'r'; width?: number | string; hideSm?: boolean }

export function DataTable<T extends { id: string }>({ rows, cols, onRow, search, empty, initialSort, toolbar, pageSize = 10 }: {
  rows: T[]; cols: Col<T>[]; onRow?(row: T): void; search?: (row: T) => string; empty?: ReactNode; initialSort?: { key: string; dir: 1 | -1 }; toolbar?: ReactNode; pageSize?: number;
}) {
  const t = useTranslations('common');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState(initialSort ?? null);
  const [page, setPage] = useState(0);
  // Back to the first page whenever the list itself changes (filter, search, sort).
  const [seen, setSeen] = useState({ rows, q, sort });
  if (seen.rows !== rows || seen.q !== q || seen.sort !== sort) { setSeen({ rows, q, sort }); setPage(0); }
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
    let out = term && search ? rows.filter((r) => search(r).toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').includes(term)) : rows;
    const col = sort && cols.find((c) => c.key === sort.key);
    if (col?.sort) out = [...out].sort((a, b) => { const x = col.sort!(a), y = col.sort!(b); return (x > y ? 1 : x < y ? -1 : 0) * sort!.dir; });
    return out;
  }, [rows, q, sort, cols, search]);
  return (
    <div className="card" style={{ overflow: 'hidden' }}>
      {(search || toolbar) && (
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', padding: '14px 16px', borderBottom: '1px solid var(--line)' }}>
          {search && (
            <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 380 }}>
              <Search size={16} style={{ position: 'absolute', left: 13, top: 14, color: 'var(--faint)' }} />
              <input className="input" style={{ paddingLeft: 38, height: 44 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')} aria-label={t('search')} />
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginLeft: 'auto' }}>{toolbar}</div>
        </div>
      )}
      {shown.length === 0 ? (
        <Empty text={q ? t('noResults') : empty ?? t('empty')} />
      ) : (
        <div className="tbl-wrap thin">
          <table className="tbl stack">
            <thead>
              <tr>
                {cols.map((c) => (
                  <th key={c.key} className={`${c.align === 'r' ? 'r' : ''} ${c.sort ? 'sortable' : ''}`} style={{ width: c.width }}
                    onClick={() => c.sort && setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 1 ? -1 : 1 } : { key: c.key, dir: 1 }))}
                    aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {c.label}
                      {sort?.key === c.key && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.slice(page * pageSize, page * pageSize + pageSize).map((r, i) => (
                <motion.tr key={r.id} className={onRow ? 'link' : ''} onClick={() => onRow?.(r)}
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35, delay: Math.min(i, 12) * 0.02 }}>
                  {cols.map((c) => <td key={c.key} className={c.align === 'r' ? 'r' : ''} data-l={typeof c.label === 'string' ? c.label : ''}>{c.render(r)}</td>)}
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {shown.length > pageSize && <Pager page={page} total={shown.length} size={pageSize} onPage={setPage} />}
    </div>
  );
}

function Pager({ page, total, size, onPage }: { page: number; total: number; size: number; onPage(p: number): void }) {
  const t = useTranslations('common');
  const pages = Math.ceil(total / size);
  const nums = pages <= 7 ? [...Array(pages).keys()] : [...new Set([0, 1, page - 1, page, page + 1, pages - 2, pages - 1].filter((n) => n >= 0 && n < pages))].sort((a, b) => a - b);
  return (
    <div className="pager">
      <span className="pager-info">{t('showing', { from: page * size + 1, to: Math.min(total, (page + 1) * size), total })}</span>
      <div className="pager-btns">
        <button type="button" className="pager-btn" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label={t('prev')}><ChevronLeft size={16} /></button>
        {nums.map((n, i) => (
          <span key={n} style={{ display: 'contents' }}>
            {i > 0 && n - nums[i - 1] > 1 && <span className="pager-gap">…</span>}
            <button type="button" className={`pager-btn${n === page ? ' on' : ''}`} aria-current={n === page ? 'page' : undefined} onClick={() => onPage(n)}>{n + 1}</button>
          </span>
        ))}
        <button type="button" className="pager-btn" disabled={page >= pages - 1} onClick={() => onPage(page + 1)} aria-label={t('next')}><ChevronRight size={16} /></button>
      </div>
    </div>
  );
}

/* ───────── Small helpers ───────── */

export function Kv({ k, v }: { k: ReactNode; v: ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '10px 0', borderBottom: '1px solid var(--line)', fontSize: 14 }}>
      <span style={{ color: 'var(--muted)' }}>{k}</span>
      <span style={{ textAlign: 'right', fontWeight: 500 }}>{v}</span>
    </div>
  );
}

export function Dot({ c }: { c: string }) {
  return <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 3, background: c, flex: 'none' }} />;
}

export function FormError({ text }: { text: string | null }) {
  return (
    <AnimatePresence initial={false}>
      {text && (
        <motion.p role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
          style={{ margin: 0, padding: '10px 14px', borderRadius: 11, background: 'var(--berry-soft)', color: 'var(--berry)', fontSize: 14, fontWeight: 500 }}>
          {text}
        </motion.p>
      )}
    </AnimatePresence>
  );
}
