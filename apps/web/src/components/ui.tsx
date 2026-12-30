'use client';

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, Inbox, Search, X } from 'lucide-react';
import type { InstalmentState } from '@lupa/core';
import type { BillStatus, PaymentStatus, Risk } from '@/lib/types';

export const ease = [0.22, 1, 0.36, 1] as const;

/* ───────── Page frame ───────── */

export function PageHeader({ title, sub, actions, back }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <header style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap', marginBottom: 22 }}>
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

const tone = (x: string): '' | 'teal' | 'berry' | 'amber' | 'blue' => {
  if (x === 'teal' || x === 'berry' || x === 'amber' || x === 'blue') return x;
  if (['PAID', 'ACCEPTED', 'RECONCILED', 'ACTIVE', 'APPROVED', 'LOW', 'CONFIRMED', 'SETTLED'].includes(x)) return 'teal';
  if (['OVERDUE', 'OBSERVED', 'REVERSED', 'HIGH', 'SUSPENDED', 'REJECTED', 'CANCELLED'].includes(x)) return 'berry';
  if (['PARTIAL', 'FILED', 'MEDIUM', 'PENDING', 'INVITED', 'ISSUED', 'PAUSED', 'REQUESTED', 'PARTLY_PAID'].includes(x)) return 'amber';
  if (['SCHEDULED'].includes(x)) return 'blue';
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
    <div role="radiogroup" aria-label={label} className="seg">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)} className={`seg-btn${size === 'sm' ? ' sm' : ''}`}>
            {slide ? on && <motion.span layoutId={id} className="seg-pill" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />
              : <span className="seg-thumb" />}
            <span className="seg-in">
              {o.label}
              {o.count !== undefined && <span className={`seg-count${on ? ' on' : ''}`}>{o.count}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ───────── Tabs: pill tabs with a gliding tint ───────── */

export function Tabs<T extends string>({ value, tabs, onChange }: { value: T; tabs: { value: T; label: ReactNode; count?: number }[]; onChange(v: T): void }) {
  const id = useId();
  return (
    <div role="tablist" className="tabs thin">
      {tabs.map((t) => {
        const on = t.value === value;
        return (
          <button key={t.value} type="button" role="tab" aria-selected={on} onClick={() => onChange(t.value)} className="tab">
            {on && <motion.span layoutId={id} className="tab-pill" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />}
            <span className="tab-in">
              {t.label}
              {t.count !== undefined && <span className={`seg-count${on ? ' on' : ''}`}>{t.count}</span>}
            </span>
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
            <div className="modal-head" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, padding: '18px 22px 16px', borderBottom: '1px solid var(--line)' }}>
              <div>
                <h2 className="serif" style={{ margin: 0, fontSize: 18, lineHeight: 1.3 }}>{title}</h2>
                {sub && <p className="sub" style={{ marginTop: 4 }}>{sub}</p>}
              </div>
              <button className="btn btn-quiet btn-icon" onClick={onClose} aria-label={t('close')}><X /></button>
            </div>
            <div className="modal-body thin" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '20px 22px 22px' }}>{children}</div>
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
          <motion.div onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="modal-scrim" />
          <motion.div role="dialog" aria-modal="true" initial={{ opacity: 0, scale: 0.96, y: 10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="modal" style={{ width: 'min(460px, 100%)', padding: 24 }}>
            <h2 className="serif" style={{ margin: '0 0 10px', fontSize: 18 }}>{title}</h2>
            {children}
            {footer && <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap', marginTop: 22 }}>{footer}</div>}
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
    <div style={{ display: 'grid', placeItems: 'center', gap: 12, padding: '44px 20px', textAlign: 'center', color: 'var(--muted)', fontSize: 13.5 }}>
      <span className="soon-ico"><Inbox size={22} /></span>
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

/** One CSV cell: quoted when needed, and a leading = + - @ tab or CR is neutralised so spreadsheets never run it. */
const csvCell = (v: string) => {
  const x = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[";\n\r]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x;
};

/** Downloads rows as CSV: UTF-8 with BOM and ";" separators, so Excel in Spanish opens it as columns. */
export function downloadCsv(name: string, head: string[], rows: string[][]) {
  const text = '\uFEFF' + [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `${name}.csv` });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DataTable<T extends { id: string }>({ rows, cols, onRow, search, empty, initialSort, toolbar, pageSize = 10, csv }: {
  rows: T[]; cols: Col<T>[]; onRow?(row: T): void; search?: (row: T) => string; empty?: ReactNode; initialSort?: { key: string; dir: 1 | -1 }; toolbar?: ReactNode; pageSize?: number;
  /** File name for "Exportar CSV" of the filtered table (every page). false hides it. Defaults to the page's path. */
  csv?: string | false;
}) {
  const t = useTranslations('common');
  // Export renders every filtered row off-screen for one frame and reads back the text people see.
  const [dump, setDump] = useState(false);
  const dumpRef = useRef<HTMLTableElement>(null);
  const exportCsv = () => {
    flushSync(() => setDump(true));
    const tbl = dumpRef.current;
    if (tbl) {
      const text = (el: Element) => (el as HTMLElement).innerText.replace(/\s*\n\s*/g, ' · ').replace(/\s+/g, ' ').trim();
      const keep = cols.map((c) => typeof c.label === 'string' ? c.label.trim() !== '' : !!c.label);
      const head = [...tbl.tHead!.rows[0].cells].map(text).filter((_, i) => keep[i]);
      const body = [...tbl.tBodies[0].rows].map((r) => [...r.cells].map(text).filter((_, i) => keep[i]));
      const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
      const base = csv || (typeof location !== 'undefined' ? location.pathname.split('/').filter(Boolean)[0] : '') || 'lupa';
      downloadCsv(`${base}-${day}`, head, body);
    }
    setDump(false);
  };
  const canCsv = csv !== false;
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
      {(search || toolbar || canCsv) && (
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', padding: '12px 14px', borderBottom: '1px solid var(--line)' }}>
          {search && (
            <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 380 }}>
              <Search size={15} style={{ position: 'absolute', left: 12, top: 11, color: 'var(--faint)' }} />
              <input className="input" style={{ paddingLeft: 34, height: 37 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')} aria-label={t('search')} />
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginLeft: 'auto' }}>
            {toolbar}
            {canCsv && shown.length > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={exportCsv} title={t('exportCsvHint')}><Download size={14} />{t('exportCsv')}</button>}
          </div>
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
                  tabIndex={onRow ? 0 : undefined} onKeyDown={onRow ? (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onRow(r); } : undefined}
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35, delay: Math.min(i, 12) * 0.02 }}>
                  {cols.map((c) => <td key={c.key} className={c.align === 'r' ? 'r' : ''} data-l={typeof c.label === 'string' ? c.label : ''}>{c.render(r)}</td>)}
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {shown.length > pageSize && <Pager page={page} total={shown.length} size={pageSize} onPage={setPage} />}
      {dump && (
        <table ref={dumpRef} aria-hidden className="tbl" style={{ position: 'fixed', left: -100000, top: 0, width: 1400, opacity: 0, pointerEvents: 'none' }}>
          <thead><tr>{cols.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
          <tbody>{shown.map((r) => <tr key={r.id}>{cols.map((c) => <td key={c.key}>{c.render(r)}</td>)}</tr>)}</tbody>
        </table>
      )}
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
    <div className="kv" style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '9px 0', borderBottom: '1px solid var(--line)', fontSize: 13 }}>
      <span style={{ color: 'var(--muted)' }}>{k}</span>
      <span style={{ textAlign: 'right', fontWeight: 500 }}>{v}</span>
    </div>
  );
}

export function Dot({ c }: { c: string }) {
  return <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 99, background: c, flex: 'none' }} />;
}

export function FormError({ text }: { text: string | null }) {
  return (
    <AnimatePresence initial={false}>
      {text && (
        <motion.p role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
          style={{ margin: 0, padding: '9px 12px', borderRadius: 8, background: 'var(--berry-soft)', color: 'var(--berry)', fontSize: 13, fontWeight: 500 }}>
          {text}
        </motion.p>
      )}
    </AnimatePresence>
  );
}

/* ───────── KPI card and progress indicators (design system V5) ───────── */

export function KpiCard({ label, value, note, icon: Icon, main, children }: { label: ReactNode; value: ReactNode; note?: ReactNode; icon?: React.ComponentType<{ size?: number }>; main?: boolean; children?: ReactNode }) {
  return (
    <div className={`card card-pad kpi${main ? ' main' : ''}`} style={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span className="kpi-k">{label}</span>
        {Icon && <span className="kpi-ico"><Icon size={14} /></span>}
      </span>
      <span className="kpi-val">{value}</span>
      {children}
      {note && <span className="kpi-note" style={{ marginTop: 'auto' }}>{note}</span>}
    </div>
  );
}

/** A progress figure that opens its calculation. `value` null means there is no data to calculate it. */
export function IndicatorButton({ value, empty, size = 'sm', over, onOpen, label }: { value: number | null; empty: ReactNode; size?: 'sm' | 'lg'; over?: boolean; onOpen?(): void; label?: string }) {
  const text = value === null ? empty : `${Math.round(value * 10) / 10}%`;
  return (
    <button type="button" className={`ind-btn ${size}${value === null ? ' none' : ''}${over ? ' over' : ''}`} onClick={onOpen} aria-label={label} title={label}>
      <span>{text}</span>{value !== null && <span className="ind-arrow" aria-hidden>↗</span>}
    </button>
  );
}

export function IndicatorTrack({ value, over }: { value: number | null; over?: boolean }) {
  const [w, setW] = useState(0);
  useEffect(() => { const r = requestAnimationFrame(() => setW(value === null ? 0 : Math.max(0, Math.min(100, value)))); return () => cancelAnimationFrame(r); }, [value]);
  return <div className={`ind-track${over ? ' over' : ''}`}><i style={{ transform: `scaleX(${w / 100})` }} /></div>;
}
