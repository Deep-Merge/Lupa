'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ease } from './ui';

/** Money in and out per month: paired rounded bars that grow into place, with a hover readout. */
export function FlowChart({ data, labelIn, labelOut, fmt, month }: {
  data: { month: string; in: string; out: string }[];
  labelIn: string; labelOut: string;
  fmt(n: number): string; month(m: string): string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = 230, top = 16, bottom = 30;
  const vals = data.flatMap((d) => [Number(d.in), Number(d.out)]);
  const max = Math.max(1, ...vals) * 1.12;
  const step = w / Math.max(1, data.length);
  const bw = Math.min(26, step * 0.24);
  const y = (v: number) => top + (H - top - bottom) * (1 - v / max);
  const ticks = [0, 0.5, 1].map((k) => max * k / 1.12);

  return (
    <div ref={box} style={{ position: 'relative' }}>
      <svg width="100%" height={H} viewBox={`0 0 ${Math.max(1, w)} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${labelIn} / ${labelOut}`} style={{ display: 'block', overflow: 'visible' }}>
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={0} x2={w} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeDasharray={i ? '3 5' : undefined} />
          </g>
        ))}
        {data.map((d, i) => {
          const cx = step * i + step / 2;
          const vi = Number(d.in), vo = Number(d.out);
          const on = hover === i;
          return (
            <g key={d.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} style={{ cursor: 'default' }}>
              <rect x={cx - step / 2} y={0} width={step} height={H - bottom + 6} fill={on ? 'var(--teal-soft)' : 'transparent'} opacity={0.5} rx={10} style={{ transition: 'fill .2s' }} />
              <motion.rect x={cx - bw - 3} width={bw} rx={bw / 2.6} fill="var(--green)"
                initial={reduce ? false : { y: H - bottom, height: 0 }} animate={{ y: y(vi), height: Math.max(0, H - bottom - y(vi)) }} transition={{ duration: 0.9, delay: i * 0.06, ease }} />
              <motion.rect x={cx + 3} width={bw} rx={bw / 2.6} fill="var(--berry)" opacity={0.85}
                initial={reduce ? false : { y: H - bottom, height: 0 }} animate={{ y: y(vo), height: Math.max(0, H - bottom - y(vo)) }} transition={{ duration: 0.9, delay: 0.08 + i * 0.06, ease }} />
              <text x={cx} y={H - 8} textAnchor="middle" fontSize={12.5} fill={on ? 'var(--ink)' : 'var(--muted)'} style={{ textTransform: 'capitalize' }}>{month(d.month)}</text>
            </g>
          );
        })}
      </svg>
      {hover !== null && data[hover] && (
        <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}
          style={{ position: 'absolute', top: 0, left: Math.max(0, Math.min(step * hover + step / 2 - 108, w - 216)), width: 'min(216px, 100%)', padding: '10px 12px', borderRadius: 12, background: 'var(--ink)', color: 'var(--bg)', fontSize: 13, boxShadow: 'var(--shadow-lg)', pointerEvents: 'none' }}>
          <div style={{ fontWeight: 600, marginBottom: 6, textTransform: 'capitalize' }}>{month(data[hover].month)}</div>
          <Row c="var(--green)" k={labelIn} v={fmt(Number(data[hover].in))} />
          <Row c="var(--berry)" k={labelOut} v={fmt(Number(data[hover].out))} />
        </motion.div>
      )}
    </div>
  );
}

function Row({ c, k, v }: { c: string; k: string; v: string }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 8px', justifyContent: 'space-between' }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, opacity: 0.8 }}><i style={{ width: 8, height: 8, borderRadius: 3, background: c }} />{k}</span>
      <span className="num" style={{ fontWeight: 600 }}>{v}</span>
    </div>
  );
}

/** One bar split into parts that slide to their widths. */
export function SplitBar({ parts, height = 10 }: { parts: { value: number; color: string; label: string }[]; height?: number }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <div style={{ display: 'flex', height, borderRadius: 99, overflow: 'hidden', background: 'var(--hero-track)', gap: 2 }} role="img" aria-label={parts.map((p) => p.label).join(', ')}>
      {parts.map((p, i) => (
        <motion.i key={i} initial={{ width: 0 }} animate={{ width: `${(p.value / total) * 100}%` }} transition={{ duration: 1, delay: 0.25 + i * 0.1, ease }}
          style={{ display: 'block', height: '100%', background: p.color }} />
      ))}
    </div>
  );
}

/** Ageing buckets as horizontal bars. */
export function AgingBars({ rows }: { rows: { label: string; value: number; text: string; hot?: boolean }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {rows.map((r, i) => (
        <div key={r.label} className="aging-row" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 7.5em) minmax(0, 1fr) auto', alignItems: 'center', gap: 14 }}>
          <span style={{ fontSize: 13.5, color: 'var(--muted)' }}>{r.label}</span>
          <div style={{ height: 12, borderRadius: 99, background: 'var(--bg-2)', overflow: 'hidden' }}>
            <motion.i initial={{ width: 0 }} animate={{ width: `${(r.value / max) * 100}%` }} transition={{ duration: 0.9, delay: i * 0.07, ease }}
              style={{ display: 'block', height: '100%', borderRadius: 99, background: r.hot ? 'var(--berry)' : 'var(--teal)', minWidth: r.value > 0 ? 6 : 0 }} />
          </div>
          <span className="num" style={{ fontSize: 14, fontWeight: 600, minWidth: 90, textAlign: 'right', color: r.hot && r.value > 0 ? 'var(--berry)' : 'var(--ink)' }}>{r.text}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * Ring chart for a few parts (balance composition). Drawn with stroke-dasharray;
 * it enters with opacity and rotation only.
 */
export function Donut({ parts, size = 168, stroke = 18, center }: { parts: { value: number; color: string; label: string }[]; size?: number; stroke?: number; center?: React.ReactNode }) {
  const reduce = useReducedMotion();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  const gap = total > 0 && parts.filter((p) => p.value > 0).length > 1 ? 3 : 0;
  let at = 0;
  return (
    <div style={{ position: 'relative', width: size, height: size, flex: 'none' }} role="img" aria-label={parts.map((p) => p.label).join(', ')}>
      <motion.svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} initial={reduce ? false : { opacity: 0, rotate: -40 }} animate={{ opacity: 1, rotate: 0 }} transition={{ duration: 0.9, ease }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--hero-track)" strokeWidth={stroke} />
        {total > 0 && parts.map((p, i) => {
          const len = (Math.max(0, p.value) / total) * c;
          const seg = <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.color} strokeWidth={stroke}
            strokeDasharray={`${Math.max(0, len - gap)} ${c}`} strokeDashoffset={-at} transform={`rotate(-90 ${size / 2} ${size / 2})`} />;
          at += len;
          return len > 0 ? seg : null;
        })}
      </motion.svg>
      {center && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>{center}</div>}
    </div>
  );
}
