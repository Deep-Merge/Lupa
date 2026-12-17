'use client';

import { useId } from 'react';

/**
 * Lupa's mark: a flat gold coin with a white magnifier.
 * `live` adds the premium motion: it floats, turns to catch the light, a gloss sweeps its face
 * and a sparkle flashes on its rim. All of it is transform and opacity, so it runs on the compositor,
 * and it holds still for people who ask for reduced motion.
 */
export function Coin({ size = 30, live = false, shadow = true }: { size?: number; live?: boolean; shadow?: boolean }) {
  const id = useId().replace(/:/g, '');
  const face = (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden style={{ display: 'block' }}>
      <defs>
        <linearGradient id={`c${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#ffe08a" />
          <stop offset=".45" stopColor="#f2bd45" />
          <stop offset="1" stopColor="#d39324" />
        </linearGradient>
        <linearGradient id={`r${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#fff6d2" />
          <stop offset="1" stopColor="#fff6d2" stopOpacity=".15" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="50" r="50" fill={`url(#c${id})`} />
      <circle cx="50" cy="50" r="45.5" fill="none" stroke={`url(#r${id})`} strokeWidth="1.2" />
      <circle cx="46" cy="46" r="15" fill="none" stroke="#fff" strokeWidth="5.5" />
      <path d="M57 57l11 11" stroke="#fff" strokeWidth="7" strokeLinecap="round" />
    </svg>
  );
  const drop = shadow ? `0 ${Math.max(2, size * 0.14)}px ${Math.max(6, size * 0.34)}px -${Math.max(1, size * 0.08)}px rgba(196, 128, 18, .5)` : undefined;
  if (!live) return <span style={{ display: 'block', flex: 'none', borderRadius: '50%', boxShadow: drop }}>{face}</span>;
  return (
    <span className="coin-live" style={{ width: size, height: size }}>
      <span className="coin-turn" style={{ boxShadow: drop }}>
        {face}
        <span className="coin-shine" />
      </span>
      <svg className="coin-glint" width={size * 0.26} height={size * 0.26} viewBox="0 0 22 22" aria-hidden>
        <path d="M11 0C11.8 7.2 14.8 10.2 22 11 14.8 11.8 11.8 14.8 11 22 10.2 14.8 7.2 11.8 0 11 7.2 10.2 10.2 7.2 11 0Z" fill="#fff" />
      </svg>
    </span>
  );
}
