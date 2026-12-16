'use client';

import { useEffect, useRef } from 'react';
import { anchors } from './starfield';

const R = 230;          // reach of the cursor, CSS pixels
const LINK = 125;       // stars closer than this join each other

/**
 * Constellations: near the cursor, fine silver lines join the pointer to the closest anchor
 * stars and those stars to each other, fading with distance. The stars brighten as they join.
 * Drawn on a small canvas that travels with the cursor, so a frame never repaints the whole sky.
 * Off on touch screens and for people who ask for reduced motion.
 */
export function CursorFx() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!fine || reduce) return;
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const size = R * 2;
    canvas.width = canvas.height = Math.round(size * dpr);
    ctx.scale(dpr, dpr);

    const target = { x: -9999, y: -9999 };
    const pos = { x: -9999, y: -9999 };
    let level = 0, want = 0;     // overall strength, eased in and out
    let raf = 0, last = 0, clock = 0;

    const frame = (t: number) => {
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
      last = t; clock += dt;
      pos.x += (target.x - pos.x) * (1 - Math.exp(-dt * 18));
      pos.y += (target.y - pos.y) * (1 - Math.exp(-dt * 18));
      level += (want - level) * (1 - Math.exp(-dt * (want ? 5 : 3)));

      const ox = pos.x - R, oy = pos.y - R;
      canvas.style.transform = `translate3d(${ox}px, ${oy}px, 0)`;
      ctx.clearRect(0, 0, size, size);

      // The stars within reach, strongest nearest the cursor.
      const near: { x: number; y: number; a: number; r: number }[] = [];
      for (const s of anchors) {
        const dx = s.x - pos.x, dy = s.y - pos.y;
        if (dx > R || dx < -R || dy > R || dy < -R) continue;
        const d = Math.hypot(dx, dy);
        if (d >= R) continue;
        const a = Math.pow(1 - d / R, 1.3) * level;
        if (a > 0.02) near.push({ x: s.x - ox, y: s.y - oy, a, r: s.r });
      }
      near.sort((p, q) => q.a - p.a);
      const nodes = near.slice(0, 9);

      ctx.lineCap = 'round';
      // Star to star: the constellation itself.
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        const p = nodes[i], q = nodes[j];
        const d = Math.hypot(p.x - q.x, p.y - q.y);
        if (d > LINK) continue;
        const a = Math.min(p.a, q.a) * (1 - d / LINK) * 0.95;
        ctx.strokeStyle = `rgba(232,240,238,${a})`;
        ctx.lineWidth = 0.85;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      }
      // Cursor to the closest few, with a soft breathing so a still cursor never looks frozen.
      const breathe = 0.85 + 0.15 * Math.sin(clock * 2.2);
      for (const n of nodes.slice(0, 5)) {
        const g = ctx.createLinearGradient(R, R, n.x, n.y);
        g.addColorStop(0, `rgba(255,255,255,${0.12 * level})`);
        g.addColorStop(1, `rgba(240,246,244,${Math.min(0.9, n.a * 0.85) * breathe})`);
        ctx.strokeStyle = g;
        ctx.lineWidth = 0.75;
        ctx.beginPath(); ctx.moveTo(R, R); ctx.lineTo(n.x, n.y); ctx.stroke();
      }
      // The joined stars brighten, with a fine cross-glint on the closest.
      nodes.forEach((n, i) => {
        ctx.fillStyle = `rgba(255,255,255,${Math.min(1, 0.4 + n.a)})`;
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 0.6 * n.a, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `rgba(255,255,255,${0.12 * n.a})`;
        ctx.beginPath(); ctx.arc(n.x, n.y, 4 + 3 * n.a, 0, Math.PI * 2); ctx.fill();
        if (i === 0) {
          const L = 7 * n.a * breathe;
          ctx.strokeStyle = `rgba(255,255,255,${0.5 * n.a})`;
          ctx.lineWidth = 0.6;
          ctx.beginPath(); ctx.moveTo(n.x - L, n.y); ctx.lineTo(n.x + L, n.y); ctx.moveTo(n.x, n.y - L); ctx.lineTo(n.x, n.y + L); ctx.stroke();
        }
      });

      if (level > 0.01 || want) raf = requestAnimationFrame(frame);
      else { raf = 0; last = 0; ctx.clearRect(0, 0, size, size); }
    };

    const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };
    const onMove = (e: PointerEvent) => {
      if (!want) { pos.x = e.clientX; pos.y = e.clientY; }
      target.x = e.clientX; target.y = e.clientY;
      want = 1; wake();
    };
    const onLeave = () => { want = 0; wake(); };

    addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return <canvas ref={ref} className="constellation" aria-hidden />;
}
