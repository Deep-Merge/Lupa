'use client';

/*
 * Premium drop-in replacement for <select>. Takes the same <option> children and
 * calls onChange with a { target: { value } } object, so call sites read the same.
 * The list renders in a portal (so drawers and tables never clip it), flips up when
 * there is no room below, filters as you type on long lists, and is fully keyboard
 * driven (arrows, Home/End, Enter, Escape, type-ahead).
 */
import {
  Children, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { Check, ChevronDown, Search } from 'lucide-react';

const ease = [0.22, 1, 0.36, 1] as const;
const SEARCH_FROM = 8;
const GAP = 6;
const MAX_H = 320;

interface Opt { value: string; label: ReactNode; text: string; disabled: boolean }

function textOf(n: ReactNode): string {
  return Children.toArray(n).map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : isValidElement<{ children?: ReactNode }>(c) ? textOf(c.props.children) : '')).join('');
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function Select({ value, onChange, children, disabled, required, style, className, onClick, ...aria }: {
  value: string;
  onChange?: (e: { target: { value: string } }) => void;
  children: ReactNode;
  disabled?: boolean;
  required?: boolean;
  style?: CSSProperties;
  className?: string;
  onClick?: (e: ReactMouseEvent) => void;
  'aria-label'?: string;
}) {
  const t = useTranslations('common');
  const reduce = useReducedMotion();
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; maxH: number; up: boolean } | null>(null);
  const typed = useRef({ s: '', at: 0 });

  const all = useMemo<Opt[]>(() => Children.toArray(children).flatMap((c) => {
    if (!isValidElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>(c) || c.type !== 'option') return [];
    const text = textOf(c.props.children);
    return [{ value: c.props.value === undefined ? text : String(c.props.value), label: c.props.children, text, disabled: !!c.props.disabled }];
  }), [children]);

  const choices = useMemo(() => all.filter((o) => !o.disabled), [all]);
  const searchable = choices.length >= SEARCH_FROM;
  const shown = useMemo(() => {
    const q = fold(query.trim());
    return q ? choices.filter((o) => fold(o.text).includes(q)) : choices;
  }, [choices, query]);

  const current = all.find((o) => o.value === value);
  const placeholder = !current || (current.disabled && current.value === '');

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const below = innerHeight - r.bottom - GAP - 12;
    const above = r.top - GAP - 12;
    const up = below < Math.min(MAX_H, 220) && above > below;
    const width = Math.min(Math.max(r.width, 300), innerWidth - 24);
    const left = Math.min(Math.max(12, r.left), innerWidth - width - 12);
    setPos({ left, width, up, top: up ? r.top - GAP : r.bottom + GAP, maxH: Math.min(MAX_H, up ? above : below) });
  }, []);

  const show = () => {
    if (disabled) return;
    place();
    setQuery('');
    const i = choices.findIndex((o) => o.value === value);
    setActive(i < 0 ? 0 : i);
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) btn.current?.focus({ preventScroll: true });
  };
  const pick = (o: Opt | undefined) => {
    if (!o) return;
    if (o.value !== value) onChange?.({ target: { value: o.value } });
    close();
  };

  // Keep the list glued to the trigger while the page or a drawer scrolls.
  useLayoutEffect(() => {
    if (!open) return;
    let raf = 0;
    const onMove = (e: Event) => {
      if (e.target instanceof Node && list.current?.contains(e.target)) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(place);
    };
    const onDown = (e: PointerEvent) => {
      const n = e.target as Node;
      if (!btn.current?.contains(n) && !list.current?.contains(n)) close(false);
    };
    addEventListener('scroll', onMove, true);
    addEventListener('resize', onMove);
    document.addEventListener('pointerdown', onDown, true);
    return () => { cancelAnimationFrame(raf); removeEventListener('scroll', onMove, true); removeEventListener('resize', onMove); document.removeEventListener('pointerdown', onDown, true); };
  }, [open, place]);

  useEffect(() => { if (open && searchable) searchRef.current?.focus({ preventScroll: true }); }, [open, searchable]);

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const onKey = (e: ReactKeyboardEvent) => {
    const k = e.key;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(k)) { e.preventDefault(); show(); }
      return;
    }
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (k === 'Tab') { close(false); return; }
    if (k === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(shown.length - 1, a + 1)); return; }
    if (k === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); return; }
    if (k === 'Home' && !searchable) { e.preventDefault(); setActive(0); return; }
    if (k === 'End' && !searchable) { e.preventDefault(); setActive(shown.length - 1); return; }
    if (k === 'Enter' || (k === ' ' && !searchable)) { e.preventDefault(); pick(shown[active]); return; }
    if (!searchable && k.length === 1 && !e.metaKey && !e.ctrlKey) {
      const now = e.timeStamp;
      typed.current = { s: (now - typed.current.at > 700 ? '' : typed.current.s) + fold(k), at: now };
      const i = shown.findIndex((o) => fold(o.text).startsWith(typed.current.s));
      if (i >= 0) setActive(i);
    }
  };

  const popup = (
    <AnimatePresence>
      {open && pos && (
        <motion.div
          ref={list}
          className="sel-pop"
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: pos.up ? 6 : -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: pos.up ? 4 : -4, scale: 0.985, transition: { duration: 0.12 } }}
          transition={{ duration: 0.2, ease }}
          style={{ left: pos.left, width: pos.width, maxHeight: pos.maxH, transformOrigin: pos.up ? 'bottom center' : 'top center', ...(pos.up ? { bottom: innerHeight - pos.top } : { top: pos.top }) }}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={onKey}
        >
          {searchable && (
            <div className="sel-search">
              <Search size={15} aria-hidden />
              <input ref={searchRef} value={query} placeholder={t('search')} aria-controls={`${id}-l`} aria-activedescendant={shown[active] ? `${id}-${active}` : undefined}
                onChange={(e) => { setQuery(e.target.value); setActive(0); }} />
            </div>
          )}
          <div id={`${id}-l`} role="listbox" className="sel-list thin" aria-label={aria['aria-label']}>
            {shown.length === 0 && <div className="sel-empty">{t('noResults')}</div>}
            {shown.map((o, i) => {
              const sel = o.value === value;
              return (
                <div key={o.value} id={`${id}-${i}`} data-i={i} role="option" aria-selected={sel}
                  className={`sel-opt${i === active ? ' on' : ''}${sel ? ' sel' : ''}`}
                  onPointerMove={() => i !== active && setActive(i)}
                  onClick={() => pick(o)}>
                  <span className="sel-txt">{o.label}</span>
                  {sel && <Check size={16} strokeWidth={2.4} aria-hidden />}
                </div>
              );
            })}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <span className="sel" style={{ width: style?.width ?? '100%' }}>
      <button
        ref={btn}
        type="button"
        className={`select sel-btn${open ? ' open' : ''}${className ? ` ${className}` : ''}`}
        style={{ ...style, width: '100%' }}
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-l` : undefined}
        aria-activedescendant={open && !searchable && shown[active] ? `${id}-${active}` : undefined}
        aria-label={aria['aria-label']}
        onClick={(e) => { onClick?.(e); e.preventDefault(); if (open) close(); else show(); }}
        onKeyDown={onKey}
      >
        <span className={`sel-val${placeholder ? ' ph' : ''}`}>{placeholder ? (current?.label ?? '—') : current.label}</span>
        <ChevronDown className="sel-chev" size={16} aria-hidden />
      </button>
      {required && (
        <input className="sel-req" tabIndex={-1} aria-hidden required value={placeholder ? '' : value} onChange={() => {}} onFocus={() => btn.current?.focus()} />
      )}
      {typeof document !== 'undefined' && createPortal(popup, document.body)}
    </span>
  );
}
