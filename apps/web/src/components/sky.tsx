import { useId } from 'react';

/*
 * Quiet backgrounds that carry the sign-in sunlight into the app: soft warm glows and,
 * in the sidebar, a little dawn with drifting sunlit leaves. Blur is baked into the drawing
 * and the only motion is a slow transform, so they cost almost nothing while working.
 */

/** The leaves of the corner sprig. */
const LEAVES = [
              'M350 52 c -30 -40 -80 -40 -95 -10 c 30 30 70 34 95 10z',
              'M300 82 c -10 -55 -60 -75 -85 -55 c 10 40 50 62 85 55z',
              'M262 122 c -40 -28 -90 -12 -95 18 c 38 14 78 8 95 -18z',
              'M318 70 c 6 50 -22 88 -55 92 c -6 -38 18 -78 55 -92z',
              'M390 40 c 4 -46 42 -66 70 -54 c -8 34 -38 54 -70 54z',
            ];

/** Behind the sidebar: afternoon light above the logo, soft green leaves across it, and a fine gold edge. */
export function SideSky() {
  const id = useId().replace(/:/g, '');
  return (
    <div className="side-sky" aria-hidden>
      <span className="side-dawn" />
      <span className="side-leaves">
        <svg viewBox="150 -30 320 220" preserveAspectRatio="xMaxYMin meet">
          <defs>
            <filter id={`ls${id}`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="5" /></filter>
            <linearGradient id={`lf${id}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="var(--leaf-1)" /><stop offset=".55" stopColor="var(--leaf-2)" /><stop offset="1" stopColor="var(--leaf-3)" />
            </linearGradient>
          </defs>
          {/* the soft shadow the sprig casts on the paper */}
          <g className="leaf-shadow" filter={`url(#ls${id})`} transform="translate(10 14)">
            <path d="M470 10 C 360 40, 270 90, 200 170" stroke="currentColor" strokeWidth="5" fill="none" />
            {LEAVES.map((d) => <path key={d} d={d} fill="currentColor" />)}
          </g>
          <path d="M470 10 C 360 40, 270 90, 200 170" stroke="var(--leaf-stem)" strokeWidth="2.6" fill="none" strokeLinecap="round" />
          {LEAVES.map((d) => <path key={d} d={d} fill={`url(#lf${id})`} />)}
          <g stroke="var(--leaf-vein)" strokeWidth="1.3" fill="none" strokeLinecap="round">
            <path d="M350 52 C 320 38, 285 34, 255 42" />
            <path d="M300 82 C 280 55, 250 35, 215 27" />
            <path d="M262 122 C 230 116, 195 122, 167 140" />
            <path d="M318 70 C 300 100, 285 140, 263 162" />
            <path d="M390 40 C 410 20, 435 -4, 460 -14" />
          </g>
        </svg>
      </span>
      <span className="side-edge" />
    </div>
  );
}

/** Behind every page: two broad, warm glows on cream paper (deep espresso at night). */
export function AppSky() {
  return (
    <div className="app-sky" aria-hidden>
      <span className="aurora aurora-a" /><span className="aurora aurora-b" />
    </div>
  );
}
