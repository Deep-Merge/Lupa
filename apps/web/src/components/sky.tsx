import { useId } from 'react';

/*
 * Quiet backgrounds that carry the sign-in sunlight into the app: soft warm glows and,
 * in the sidebar, a little dawn with drifting leaf shadows. Blur is baked into the drawing
 * and the only motion is a slow transform, so they cost almost nothing while working.
 */

/** Behind the sidebar: afternoon light above the logo, leaf shadows across it, and a fine gold edge. */
export function SideSky() {
  const id = useId().replace(/:/g, '');
  return (
    <div className="side-sky" aria-hidden>
      <span className="side-dawn" />
      <span className="side-leaves">
        <svg viewBox="0 0 400 300" preserveAspectRatio="xMaxYMin slice">
          <defs><filter id={`sl${id}`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="6" /></filter></defs>
          <g fill="#4a3210" filter={`url(#sl${id})`}>
            <path d="M430 30 C 330 50, 260 90, 200 170" stroke="#4a3210" strokeWidth="5" fill="none" />
            <path d="M350 52 c -30 -40 -80 -40 -95 -10 c 30 30 70 34 95 10z" />
            <path d="M300 82 c -10 -55 -60 -75 -85 -55 c 10 40 50 62 85 55z" />
            <path d="M262 122 c -40 -28 -90 -12 -95 18 c 38 14 78 8 95 -18z" />
            <path d="M318 70 c 6 50 -22 88 -55 92 c -6 -38 18 -78 55 -92z" />
            <path d="M390 40 c 4 -46 42 -66 70 -54 c -8 34 -38 54 -70 54z" />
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
