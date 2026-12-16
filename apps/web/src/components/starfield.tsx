'use client';

import { useEffect, useRef } from 'react';

/**
 * A quiet night sky that stays smooth even without a graphics card:
 *  - the dense field of faint stars is painted once, never repainted;
 *  - about sixty brighter stars glide and twinkle as tiny compositor layers (CSS transform/opacity);
 *  - a shooting star now and then, animated by the compositor through the Web Animations API.
 * Each frame only touches a few small areas, never the whole screen.
 * Everything holds still for people who ask for reduced motion.
 */

const TINTS = ['255,255,255', '255,255,255', '255,255,255', '222,244,240', '196,238,232', '255,220,230'];
const pick = <T,>(a: T[]) => a[(Math.random() * a.length) | 0];
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Anchor stars the cursor can connect into constellations (page coordinates, CSS pixels). */
export const anchors: { x: number; y: number; r: number }[] = [];

function paintStill(canvas: HTMLCanvasElement) {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const n = Math.min(1400, Math.round((w * h) / 2200));
  for (let i = 0; i < n; i++) {
    const near = Math.random() < 0.12;
    g.beginPath();
    g.arc(Math.random() * w, Math.random() * h, near ? rand(0.7, 1.1) : rand(0.3, 0.7), 0, Math.PI * 2);
    g.fillStyle = `rgba(${pick(TINTS)},${near ? rand(0.5, 0.85) : rand(0.18, 0.5)})`;
    g.fill();
  }
  // Anchor stars: a little brighter, spread evenly enough that constellations always have something to join.
  anchors.length = 0;
  const cell = 120;
  for (let cy = 0; cy < h; cy += cell) for (let cx = 0; cx < w; cx += cell) {
    if (Math.random() < 0.25) continue;
    const x = cx + Math.random() * cell, y = cy + Math.random() * cell, r = rand(0.8, 1.25);
    anchors.push({ x, y, r });
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = `rgba(255,255,255,${rand(0.55, 0.85)})`;
    g.fill();
  }
}

export function StarField() {
  const still = useRef<HTMLCanvasElement>(null);
  const live = useRef<HTMLDivElement>(null);
  const meteor = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const canvas = still.current!, box = live.current!, streak = meteor.current!;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

    // The still sky: painted on load and again only when the window size settles.
    paintStill(canvas);
    let t: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => paintStill(canvas), 150); });
    ro.observe(canvas);

    // Gliding stars: built once, in the browser only (random positions would not match a server render).
    const count = Math.min(64, Math.max(28, Math.round((innerWidth * innerHeight) / 40000)));
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
      const depth = Math.random();                    // 0 far … 1 near
      const dur = rand(70, 140) - depth * 40;         // nearer stars travel faster
      const track = document.createElement('span');
      track.className = 'mtrack';
      track.style.cssText = [
        `left:${rand(-5, 105)}%`, `top:${rand(-5, 95)}%`,
        `--dx:${-rand(18, 34) * (0.6 + depth)}vw`, `--dy:${rand(6, 14) * (0.6 + depth)}vh`,
        `--dur:${dur}s`, `--delay:${-rand(0, dur)}s`,
      ].join(';');
      const star = document.createElement('span');
      star.className = 'mstar';
      const size = 1.2 + depth * 1.8;
      star.style.cssText = [
        `width:${size}px`, `height:${size}px`, `--c:${pick(TINTS)}`,
        `--tw:${rand(2.2, 5.5)}s`, `--twd:${-rand(0, 5)}s`, `--lo:${rand(0.25, 0.55)}`,
      ].join(';');
      track.appendChild(star);
      frag.appendChild(track);
    }
    box.appendChild(frag);

    // Shooting stars on the compositor: a short streak that crosses and fades.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const shoot = () => {
      const angle = rand(148, 162);                    // degrees, heading down-left
      const dist = rand(420, 680);
      streak.style.left = `${rand(35, 95)}%`;
      streak.style.top = `${rand(-2, 28)}%`;
      streak.animate(
        [
          { transform: `rotate(${angle}deg) translateX(0)`, opacity: 0 },
          { opacity: 1, offset: 0.12 },
          { opacity: 0.9, offset: 0.6 },
          { transform: `rotate(${angle}deg) translateX(${dist}px)`, opacity: 0 },
        ],
        { duration: rand(900, 1300), easing: 'cubic-bezier(.25,.6,.35,1)' },
      );
      timer = setTimeout(shoot, rand(5000, 11000));
    };
    if (!reduce) timer = setTimeout(shoot, rand(1800, 3500));

    return () => { ro.disconnect(); clearTimeout(t); clearTimeout(timer); box.replaceChildren(); };
  }, []);

  return (
    <>
      <canvas ref={still} aria-hidden style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />
      <div ref={live} aria-hidden style={{ position: 'absolute', inset: 0, overflow: 'hidden' }} />
      <span ref={meteor} className="meteor" aria-hidden />
    </>
  );
}
