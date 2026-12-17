'use client';

import { useEffect, useRef } from 'react';

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/**
 * Morning sunshine for the sign-in page: rich money, a bright future, a rising income.
 *  - the sun sits off to the upper right, its warm light breathing;
 *  - slow rays turn around it and soft beams fall across the page;
 *  - lens reflections run from the sun down the opposite diagonal, as real sunlight does in a lens;
 *  - a gold income line rises from the lower left toward the sun;
 *  - specks of gold dust, soft gold bokeh and small sparkles drift through the light;
 *  - a cinematic streak crosses the sun and a pulse of light runs up the income line.
 * Everything moves with transform and opacity only, and holds still for reduced motion.
 */
export function Sunlight() {
  const dust = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = dust.current!;
    const n = Math.min(64, Math.max(28, Math.round((innerWidth * innerHeight) / 26000)));
    const frag = document.createDocumentFragment();
    for (let i = 0; i < n; i++) {
      const s = document.createElement('span');
      s.className = 'sun-dust';
      const size = rand(2, 6);
      const dur = rand(16, 30);
      s.style.cssText = [
        `left:${rand(2, 98)}%`, `top:${rand(55, 105)}%`, `width:${size}px`, `height:${size}px`,
        `--dx:${rand(-60, 90)}px`, `--dy:${-rand(260, 560)}px`, `--peak:${rand(0.45, 0.95)}`,
        `animation-duration:${dur}s`, `animation-delay:${-rand(0, dur)}s`,
      ].join(';');
      frag.appendChild(s);
    }
    // Gold bokeh: large soft discs of light drifting slowly.
    for (let i = 0; i < 9; i++) {
      const b = document.createElement('span');
      b.className = 'sun-bokeh';
      const size = rand(36, 150);
      const dur = rand(9, 18);
      b.style.cssText = [
        `left:${rand(0, 95)}%`, `top:${rand(5, 90)}%`, `width:${size}px`, `height:${size}px`,
        `--dx:${rand(-40, 40)}px`, `--dy:${rand(-30, 30)}px`, `--lo:${rand(0.15, 0.3)}`, `--hi:${rand(0.4, 0.7)}`,
        `animation-duration:${dur}s`, `animation-delay:${-rand(0, dur)}s`,
      ].join(';');
      frag.appendChild(b);
    }
    // Four-point sparkles that flash here and there.
    for (let i = 0; i < 12; i++) {
      const st = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      st.setAttribute('viewBox', '0 0 22 22');
      st.setAttribute('class', 'sun-star');
      st.innerHTML = '<path d="M11 0C11.8 7.2 14.8 10.2 22 11 14.8 11.8 11.8 14.8 11 22 10.2 14.8 7.2 11.8 0 11 7.2 10.2 10.2 7.2 11 0Z" fill="#fff8dc"/>';
      const dur = rand(3, 7);
      st.setAttribute('style', [`left:${rand(3, 97)}%`, `top:${rand(3, 95)}%`, `animation-duration:${dur}s`, `animation-delay:${-rand(0, dur)}s`].join(';'));
      frag.appendChild(st);
    }
    box.appendChild(frag);
    return () => box.replaceChildren();
  }, []);

  return (
    <div className="sun" aria-hidden>
      <span className="sun-haze" />
      <span className="sun-rays" />
      <span className="sun-beam sun-beam-a" />
      <span className="sun-beam sun-beam-b" />
      <span className="sun-beam sun-beam-c" />
      <span className="sun-core" />
      <span className="sun-streak" />
      <span className="sun-flare sun-flare-a" />
      <span className="sun-flare sun-flare-b" />
      <span className="sun-flare sun-flare-c" />
      <span className="sun-flare sun-flare-d" />
      <svg className="sun-rise" viewBox="0 0 1200 400">
        <defs>
          <linearGradient id="riseLine" x1="0" y1="0" x2="1" y2="0">
            <stop stopColor="#e9b44c" stopOpacity="0" />
            <stop offset=".35" stopColor="#e9b44c" stopOpacity=".55" />
            <stop offset="1" stopColor="#f5c95c" />
          </linearGradient>
          <linearGradient id="riseFill" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#f6c65a" stopOpacity=".3" />
            <stop offset="1" stopColor="#f6c65a" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path className="sun-rise-fill" d="M0 380 C 220 370, 330 330, 480 300 S 760 250, 900 170 S 1100 60, 1200 20 L 1200 400 L 0 400 Z" fill="url(#riseFill)" />
        <path className="sun-rise-glow" pathLength={1} d="M0 380 C 220 370, 330 330, 480 300 S 760 250, 900 170 S 1100 60, 1200 20" fill="none" stroke="url(#riseLine)" strokeWidth="20" strokeLinecap="round" />
        <path className="sun-rise-line" pathLength={1} d="M0 380 C 220 370, 330 330, 480 300 S 760 250, 900 170 S 1100 60, 1200 20" fill="none" stroke="url(#riseLine)" strokeWidth="3.4" strokeLinecap="round" />
        <circle className="sun-pulse" r="6" fill="#fffbe8">
          <animateMotion dur="6s" begin="2.6s" repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines=".45 0 .55 1" path="M0 380 C 220 370, 330 330, 480 300 S 760 250, 900 170 S 1100 60, 1200 20" />
        </circle>
      </svg>
      <div ref={dust} className="sun-dustbox" />
    </div>
  );
}
