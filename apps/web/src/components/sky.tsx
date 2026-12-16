'use client';

import { useEffect, useRef } from 'react';

/*
 * The sign-in night sky, carried quietly into the app.
 * Stars are painted once on a canvas (repainted only when the size settles) and a
 * handful twinkle as tiny compositor layers, so nothing repaints the page per frame.
 */

const TINTS = ['255,255,255', '255,255,255', '222,244,240', '196,238,232', '255,220,230'];
const rand = (a: number, b: number) => a + Math.random() * (b - a);

function paint(canvas: HTMLCanvasElement, perStar: number, max: number, alpha: [number, number]) {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const n = Math.min(max, Math.round((w * h) / perStar));
  for (let i = 0; i < n; i++) {
    const near = Math.random() < 0.1;
    g.beginPath();
    g.arc(Math.random() * w, Math.random() * h, near ? rand(0.7, 1.05) : rand(0.3, 0.65), 0, Math.PI * 2);
    g.fillStyle = `rgba(${TINTS[(Math.random() * TINTS.length) | 0]},${near ? rand(alpha[1] * 0.7, alpha[1]) : rand(alpha[0], alpha[1] * 0.6)})`;
    g.fill();
  }
}

function useStars(perStar: number, max: number, alpha: [number, number], twinkles: number) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const c = canvas.current!, b = box.current;
    paint(c, perStar, max, alpha);
    let t: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => paint(c, perStar, max, alpha), 150); });
    ro.observe(c);
    const made: HTMLElement[] = [];
    if (b) {
      for (let i = 0; i < twinkles; i++) {
        const s = document.createElement('span');
        s.className = 'tw';
        const size = rand(1.4, 2.6);
        s.style.cssText = `left:${rand(4, 96)}%;top:${rand(3, 97)}%;width:${size}px;height:${size}px;--twd:${rand(2.6, 5.5)}s;--tdl:${-rand(0, 5)}s;--lo:${rand(0.1, 0.3)}`;
        b.appendChild(s);
        made.push(s);
      }
    }
    return () => { ro.disconnect(); clearTimeout(t); made.forEach((s) => s.remove()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- painted once per mount; the inputs are constants
  }, []);
  return { canvas, box };
}

/** Behind the sidebar: deep night with a soft teal glow under the logo. No stars: the sky stays in the page. */
export function SideSky() {
  return (
    <div className="side-sky" aria-hidden>
      <span className="side-glow-a" /><span className="side-glow-b" />
      <span className="side-edge" />
    </div>
  );
}

/** Behind every page: soft aurora glows; in dark mode a faint, still star field as well. */
export function AppSky() {
  const { canvas } = useStars(5200, 500, [0.06, 0.45], 0);
  return (
    <div className="app-sky" aria-hidden>
      <span className="aurora aurora-a" /><span className="aurora aurora-b" /><span className="aurora aurora-c" />
      <canvas ref={canvas} />
    </div>
  );
}
