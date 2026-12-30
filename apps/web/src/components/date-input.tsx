'use client';

/*
 * Premium date picker: a drop-in for <input type="date">. Same value format (YYYY-MM-DD or ''),
 * and onChange receives { target: { value } }. The calendar opens in a portal like the Select list,
 * weeks start on Monday (Colombia), and it is fully keyboard driven:
 * arrows move by day/week, PageUp/PageDown by month, Home/End to week edges, Enter picks, Escape closes.
 */
import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useFmt, usePrefs } from '@/lib/providers';

const ease = [0.22, 1, 0.36, 1] as const;
const GAP = 6;
const W = 304;
const H = 352;

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parse = (s: string) => { const [y, m, d] = s.split('-').map(Number); return { y, m: m - 1, d }; };
const shift = (s: string, days: number) => { const { y, m, d } = parse(s); const x = new Date(Date.UTC(y, m, d + days)); return iso(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()); };
const shiftMonth = (s: string, k: number) => {
  const { y, m, d } = parse(s);
  const last = new Date(Date.UTC(y, m + k + 1, 0)).getUTCDate();
  const x = new Date(Date.UTC(y, m + k, Math.min(d, last)));
  return iso(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate());
};
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());

export function DateInput({ value, onChange, required, disabled, style, min, max, defaultMonth, triggerRef, placeholder, ...aria }: {
  value: string;
  onChange?: (e: { target: { value: string } }) => void;
  required?: boolean;
  disabled?: boolean;
  style?: CSSProperties;
  className?: string;
  min?: string;
  max?: string;
  defaultMonth?: string;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
  placeholder?: string;
  title?: string;
  'aria-label'?: string;
}) {
  const t = useTranslations('common');
  const { locale } = usePrefs();
  const fmt = useFmt();
  const reduce = useReducedMotion();
  const btn = useRef<HTMLButtonElement>(null);
  useImperativeHandle(triggerRef, () => btn.current!, []);
  const pop = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(value || todayIso());
  const [dir, setDir] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean } | null>(null);
  const today = todayIso();
  const lang = locale === 'es' ? 'es-CO' : 'en-US';

  const { y, m } = parse(focus);
  const monthLabel = useMemo(() => {
    const s = new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m, 15)));
    return s.charAt(0).toUpperCase() + s.slice(1);
  }, [lang, y, m]);
  const weekdays = useMemo(() => Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1 + i))).replace('.', '').slice(0, 2)), [lang]);
  const cells = useMemo(() => {
    const first = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7; // Monday first
    const start = shift(iso(y, m, 1), -first);
    return Array.from({ length: 42 }, (_, i) => shift(start, i));
  }, [y, m]);

  const out = (d: string) => (min && d < min) || (max && d > max);

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const below = innerHeight - r.bottom - GAP - 12;
    const up = below < H && r.top - GAP - 12 > below;
    const left = Math.min(Math.max(12, r.left), innerWidth - W - 12);
    setPos({ left, up, top: up ? r.top - GAP : r.bottom + GAP });
  }, []);

  const show = () => { if (disabled) return; place(); setFocus(value || (defaultMonth ? defaultMonth + '-01' : today)); setDir(0); setOpen(true); };
  const close = (refocus = true) => { setOpen(false); if (refocus) btn.current?.focus({ preventScroll: true }); };
  const pick = (d: string) => { if (out(d)) return; if (d !== value) onChange?.({ target: { value: d } }); close(); };
  const move = (d: string) => { const a = parse(d), b = parse(focus); if (a.m !== b.m || a.y !== b.y) setDir(d > focus ? 1 : -1); setFocus(d); };

  useLayoutEffect(() => {
    if (!open) return;
    let raf = 0;
    const onMove = (e: Event) => { if (e.target instanceof Node && pop.current?.contains(e.target)) return; cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };
    const onDown = (e: PointerEvent) => { const n = e.target as Node; if (!btn.current?.contains(n) && !pop.current?.contains(n)) close(false); };
    addEventListener('scroll', onMove, true);
    addEventListener('resize', onMove);
    document.addEventListener('pointerdown', onDown, true);
    requestAnimationFrame(() => grid.current?.focus({ preventScroll: true }));
    return () => { cancelAnimationFrame(raf); removeEventListener('scroll', onMove, true); removeEventListener('resize', onMove); document.removeEventListener('pointerdown', onDown, true); };
  }, [open, place]);

  const onKey = (e: React.KeyboardEvent) => {
    const k = e.key;
    const map: Record<string, () => string> = {
      ArrowLeft: () => shift(focus, -1), ArrowRight: () => shift(focus, 1), ArrowUp: () => shift(focus, -7), ArrowDown: () => shift(focus, 7),
      PageUp: () => shiftMonth(focus, -1), PageDown: () => shiftMonth(focus, 1),
      Home: () => shift(focus, -((new Date(`${focus}T12:00:00Z`).getUTCDay() + 6) % 7)),
      End: () => shift(focus, 6 - ((new Date(`${focus}T12:00:00Z`).getUTCDay() + 6) % 7)),
    };
    if (map[k]) { e.preventDefault(); move(map[k]()); return; }
    if (k === 'Enter' || k === ' ') { e.preventDefault(); pick(focus); return; }
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (k === 'Tab') close(false);
  };

  const popup = (
    <AnimatePresence>
      {open && pos && (
        <motion.div ref={pop} className="sel-pop dp-pop" role="dialog" aria-label={aria['aria-label'] ?? t('pickDate')}
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: pos.up ? 6 : -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: pos.up ? 4 : -4, scale: 0.985, transition: { duration: 0.12 } }} transition={{ duration: 0.2, ease }}
          style={{ left: pos.left, width: W, transformOrigin: pos.up ? 'bottom left' : 'top left', ...(pos.up ? { bottom: innerHeight - pos.top } : { top: pos.top }) }}
          onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
          <div className="dp-head">
            <button type="button" className="dp-nav" aria-label={t('prevMonth')} onClick={() => move(shiftMonth(focus, -1))}><ChevronLeft size={17} /></button>
            <AnimatePresence mode="popLayout" initial={false} custom={dir}>
              <motion.div key={monthLabel} className="dp-title" initial={{ opacity: 0, y: dir * 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -dir * 8 }} transition={{ duration: 0.18, ease }} aria-live="polite">{monthLabel}</motion.div>
            </AnimatePresence>
            <button type="button" className="dp-nav" aria-label={t('nextMonth')} onClick={() => move(shiftMonth(focus, 1))}><ChevronRight size={17} /></button>
          </div>
          <div className="dp-week">{weekdays.map((w, i) => <span key={i}>{w}</span>)}</div>
          <div ref={grid} className="dp-grid" role="group" tabIndex={0} onKeyDown={onKey} aria-activedescendant={`dp-${focus}`}>
            {cells.map((d) => {
              const other = parse(d).m !== m;
              const cls = ['dp-day', other && 'other', d === today && 'today', d === value && 'sel', d === focus && 'focus', out(d) && 'off'].filter(Boolean).join(' ');
              return (
                <button key={d} id={`dp-${d}`} type="button" tabIndex={-1} className={cls} disabled={!!out(d)} aria-pressed={d === value} aria-label={fmt.date(d, 'long')}
                  onClick={() => pick(d)} onPointerEnter={() => setFocus(d)}>
                  {parse(d).d}
                </button>
              );
            })}
          </div>
          <div className="dp-foot">
            <button type="button" className="dp-link" onClick={() => pick(today)} disabled={!!out(today)}>{t('today')}</button>
            {!required && value && <button type="button" className="dp-link quiet" onClick={() => { onChange?.({ target: { value: '' } }); close(); }}>{t('clear')}</button>}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <span className="sel" style={{ width: style?.width ?? '100%' }}>
      <button ref={btn} type="button" className={`select sel-btn dp-btn${open ? ' open' : ''}`} style={{ ...style, width: '100%' }} disabled={disabled}
        aria-haspopup="dialog" aria-expanded={open} aria-label={aria['aria-label']} title={aria.title}
        onClick={(e) => { e.preventDefault(); if (open) close(); else show(); }}
        onKeyDown={(e) => { if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); show(); } }}>
        <CalendarDays className="dp-ico" size={16} aria-hidden />
        <span className={`sel-val${value ? '' : ' ph'}`}>{value ? fmt.date(value) : placeholder ?? t('pickDate')}</span>
      </button>
      {required && <input className="sel-req" tabIndex={-1} aria-hidden required value={value} onChange={() => {}} onFocus={() => show()} />}
      {typeof document !== 'undefined' && createPortal(popup, document.body)}
    </span>
  );
}
