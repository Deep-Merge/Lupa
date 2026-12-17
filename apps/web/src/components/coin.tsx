'use client';

import { useId } from 'react';

/*
 * Lupa's mark: the "p" of Lupa drawn as a gold magnifying glass.
 * Drawing box 112 × 165: the ring fills the x-height (0–100) and its stem is the p's descender.
 *  ring  — centre (60, 50), 20 thick (outer radius 50, inner 30)
 *  stem  — the magnifier's handle, the same width as the ring, growing out of its left side:
 *          its outer edge runs on from the ring's outer edge, its inner edge from the glass,
 *          and it leans slightly as it falls, ending in a softly rounded square
 *  metal — one gradient across ring and stem, so they read as a single piece of polished gold
 *  glass — a faint warm tint, a cream glare and a small sparkle
 */
const W = 112, H = 165;
const STEM = 'M10 50L1.9 145Q1.4 152.6 8.6 152.7L15 152.8Q21.2 152.9 21.9 146L29.9 51.7Z';

function LensP({ height, live = false }: { height: number; live?: boolean }) {
  const id = useId().replace(/:/g, '');
  const u = (k: string) => `url(#${k}${id})`;
  return (
    <svg width={(height * W) / H} height={height} viewBox={`0 0 ${W} ${H}`} aria-hidden style={{ display: 'block', overflow: 'visible' }}>
      <defs>
        <linearGradient id={`g${id}`} gradientUnits="userSpaceOnUse" x1="14" y1="2" x2="104" y2="150">
          <stop stopColor="#fbe2a0" /><stop offset=".26" stopColor="#eebf55" /><stop offset=".6" stopColor="#d29631" /><stop offset="1" stopColor="#9d6312" />
        </linearGradient>
        <radialGradient id={`t${id}`} cx=".32" cy=".28" r=".85">
          <stop stopColor="#fffaf0" stopOpacity=".85" /><stop offset=".45" stopColor="#f6dca4" stopOpacity=".45" /><stop offset="1" stopColor="#b98232" stopOpacity=".42" />
        </radialGradient>
        <linearGradient id={`w${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff" stopOpacity=".7" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`k${id}`}><circle cx="60" cy="50" r="30" /></clipPath>
      </defs>
      {/* glass */}
      <circle cx="60" cy="50" r="30" fill={u('t')} />
      {live && <g clipPath={u('k')}><g transform="rotate(24 60 50)"><rect className="lens-sweep" x="0" y="-20" width="24" height="140" fill={u('w')} /></g></g>}
      {/* one piece of gold: stem and ring */}
      <path d={STEM} fill={u('g')} />
      <circle cx="60" cy="50" r="40" fill="none" stroke={u('g')} strokeWidth="20" />
      {/* bevel: light along the top of the rim, shade on the glass edge */}
      <path d="M10.8 45.7A49.4 49.4 0 0 1 109.2 45.7" fill="none" stroke="#fff4d0" strokeOpacity=".5" strokeWidth="1.2" />
      <circle cx="60" cy="50" r="30.8" fill="none" stroke="#7d4f08" strokeOpacity=".5" strokeWidth="1.8" />
      {/* glare and sparkle */}
      <g className={live ? 'lens-glare' : undefined}>
        <path d="M65.4 29.7A21 21 0 0 1 79 41.1" fill="none" stroke="#ffffff" strokeOpacity=".95" strokeWidth="6.5" strokeLinecap="round" />
        <circle cx="81.6" cy="48.2" r="2.8" fill="#ffffff" fillOpacity=".9" />
      </g>
    </svg>
  );
}

/** The symbol alone: the gold lens "p". `size` is its height. `live` adds the float and a sweep of light across the glass. */
export function LensMark({ size = 30, live = false }: { size?: number; live?: boolean }) {
  if (!live) return <span style={{ display: 'block', flex: 'none' }}><LensP height={size} /></span>;
  return <span className="lens-live"><LensP height={size} live /></span>;
}

/**
 * The wordmark: "Lu", the lens "p", "a". `size` is the font size; the lens sits on the baseline
 * with its ring filling the x-height and its handle as the descender. `light` for dark backgrounds.
 */
export function Wordmark({ size = 26, light = false }: { size?: number; light?: boolean }) {
  const xh = size * 0.535; // Plus Jakarta Sans x-height at weight 800
  return (
    <span className="wordmark" style={{ fontSize: size, color: light ? '#fff' : 'var(--ink)' }} aria-label="Lupa" role="img">
      <span aria-hidden>Lu</span>
      <span aria-hidden className="wordmark-p" style={{ height: (xh * H) / 100, marginBottom: -(xh * (H - 100)) / 100 }}><LensP height={(xh * H) / 100} /></span>
      <span aria-hidden>a</span>
    </span>
  );
}
