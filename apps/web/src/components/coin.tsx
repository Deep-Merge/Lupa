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

/** The lens "p" drawn into any SVG, in its own 112 × 165 box. */
function LensBody({ id, live = false }: { id: string; live?: boolean }) {
  const u = (k: string) => `url(#${k}${id})`;
  return (
    <>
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
    </>
  );
}

function LensP({ height, live = false }: { height: number; live?: boolean }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={(height * W) / H} height={height} viewBox={`0 0 ${W} ${H}`} aria-hidden style={{ display: 'block', overflow: 'visible' }}>
      <LensBody id={id} live={live} />
    </svg>
  );
}

/** The symbol alone: the gold lens "p". `size` is its height. `live` adds the float and a sweep of light across the glass. */
export function LensMark({ size = 30, live = false }: { size?: number; live?: boolean }) {
  if (!live) return <span style={{ display: 'block', flex: 'none' }}><LensP height={size} /></span>;
  return <span className="lens-live"><LensP height={size} live /></span>;
}

/*
 * The wordmark, drawn rather than typed, so "L", "u" and "a" are cut from the same geometry as the
 * lens "p": one bold stroke weight (23 on an x-height of 100), the same ring for the "a" bowl as the
 * lens, and softly rounded ends like the tip of the p's stem. The letters are a deep lacquered
 * espresso brown (or warm white with `light`), so the gold "p" is the only colour in the name.
 * Box: x 0–412, y −42 (top of the L) to 153 (foot of the p); baseline at y 100.
 */
const L = 'M5.5 -42H17.5Q23 -42 23 -36.5V77H61Q66.5 77 66.5 82.5V94.5Q66.5 100 61 100H5.5Q0 100 0 94.5V-36.5Q0 -42 5.5 -42Z';

export function Wordmark({ size = 26, light = false }: { size?: number; light?: boolean }) {
  const id = useId().replace(/:/g, '');
  const k = (size * 0.56) / 100;
  const ink = `url(#i${id})`;
  const letters = `l${id}`;
  return (
    <svg className="wordmark" role="img" aria-label="Lupa" width={416 * k} height={200 * k} viewBox="-2 -44 416 200" style={{ display: 'block', flex: 'none', overflow: 'visible' }}>
      <defs>
        <linearGradient id={`i${id}`} gradientUnits="userSpaceOnUse" x1="0" y1="-42" x2="60" y2="104">
          {light
            ? <><stop stopColor="#ffffff" /><stop offset="1" stopColor="#efe3c6" /></>
            : <><stop stopColor="#6b4a26" /><stop offset=".45" stopColor="#3d2812" /><stop offset="1" stopColor="#1f1408" /></>}
        </linearGradient>
        {/* light catching the top of each stroke */}
        <linearGradient id={`m${id}`} gradientUnits="userSpaceOnUse" x1="0" y1="-42" x2="0" y2="100">
          <stop stopColor="#fff" stopOpacity=".9" /><stop offset=".2" stopColor="#fff" stopOpacity=".25" /><stop offset=".45" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id={`s${id}`} maskUnits="userSpaceOnUse" x="-2" y="-44" width="416" height="150"><rect x="-2" y="-44" width="416" height="150" fill={`url(#m${id})`} /></mask>
        {/* the letters, once; each use paints them in its own colour */}
        <g id={letters}>
          <path d={L} stroke="none" />
          <path d="M88 4V56A35 35 0 0 0 158 56V4" fill="none" strokeWidth="23" />
          <rect x="146.5" y="0" width="23" height="100" rx="5.5" stroke="none" />
          <rect x="76.5" y="0" width="23" height="30" rx="5.5" stroke="none" />
          <circle cx="352" cy="50" r="38.5" fill="none" strokeWidth="23" />
          <rect x="389" y="0" width="23" height="100" rx="5.5" stroke="none" />
        </g>
      </defs>
      {/* depth, body, sheen */}
      <use href={`#${letters}`} fill={light ? '#000' : '#a77a45'} stroke={light ? '#000' : '#a77a45'} opacity={light ? 0.25 : 0.35} transform="translate(0 2.2)" />
      <use href={`#${letters}`} fill={ink} stroke={ink} />
      <use href={`#${letters}`} fill={light ? '#fff' : '#f3d9a8'} stroke={light ? '#fff' : '#f3d9a8'} opacity={light ? 0.35 : 0.42} mask={`url(#s${id})`} />
      {/* p: the gold lens */}
      <g transform="translate(180 0)"><LensBody id={`p${id}`} /></g>
    </svg>
  );
}
