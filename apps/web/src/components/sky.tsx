import { useId } from 'react';

/*
 * Quiet backgrounds that carry the sign-in sunlight into the app: soft warm glows and,
 * in the sidebar, a little dawn with drifting sunlit leaves. Blur is baked into the drawing
 * and the only motion is a slow transform, so they cost almost nothing while working.
 */

/*
 * A small sprig drawn like a real leafy twig: a curved branch with alternate, pointed leaves,
 * each folded along its midrib (one half lit, one in shade) with fine side veins. Every leaf
 * flutters on its own stalk at its own pace, so the sprig looks alive in a light breeze.
 */
const BRANCH = [[330, -12], [275, 6], [220, 28], [168, 70]] as const;
const LEAF_W = 17; // half width of a leaf blade, drawn 60 long and scaled per leaf

function onBranch(t: number) {
  const [a, b, c, d] = BRANCH;
  const u = 1 - t;
  const pt = (i: 0 | 1) => u * u * u * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t * t * t * d[i];
  const tan = (i: 0 | 1) => 3 * u * u * (b[i] - a[i]) + 6 * u * t * (c[i] - b[i]) + 3 * t * t * (d[i] - c[i]);
  return { x: pt(0), y: pt(1), angle: (Math.atan2(tan(1), tan(0)) * 180) / Math.PI };
}

/** Where each leaf grows: position on the branch, which side, how far it leans out, size. */
const LEAVES = [
  { t: 0.12, side: -1, lean: 62, size: 0.8 },
  { t: 0.3, side: 1, lean: 55, size: 0.95 },
  { t: 0.46, side: -1, lean: 55, size: 1.0 },
  { t: 0.62, side: 1, lean: 50, size: 0.92 },
  { t: 0.78, side: -1, lean: 46, size: 0.82 },
  { t: 1, side: 0, lean: 0, size: 0.74 },
].map((l, i) => {
  const p = onBranch(l.t);
  return { ...l, x: p.x, y: p.y, angle: p.angle + l.side * l.lean, dur: 5.2 + ((i * 1.7) % 3.1), delay: -((i * 2.3) % 5) };
});

const W = LEAF_W;
const UPPER = `M0 0 C 14 ${-W} 40 ${-W * 0.95} 60 0 Z`;
const LOWER = `M0 0 C 14 ${W} 40 ${W * 0.95} 60 0 Z`;
const OUTLINE = `M0 0 C 14 ${-W} 40 ${-W * 0.95} 60 0 C 40 ${W * 0.95} 14 ${W} 0 0 Z`;
const VEINS = [12, 22, 32, 42].map((x) => `M${x} 0 Q ${x + 6} -4 ${x + 11} ${-W * 0.62} M${x} 0 Q ${x + 6} 4 ${x + 11} ${W * 0.62}`).join(' ');

function Sprig({ id, shadow }: { id: string; shadow?: boolean }) {
  return (
    <>
      <path d={`M${BRANCH[0].join(' ')} C ${BRANCH.slice(1).map((p) => p.join(' ')).join(', ')}`}
        stroke={shadow ? 'currentColor' : `url(#lb${id})`} strokeWidth="3" fill="none" strokeLinecap="round" />
      {LEAVES.map((l, i) => (
        <g key={i} transform={`translate(${l.x.toFixed(1)} ${l.y.toFixed(1)}) rotate(${l.angle.toFixed(1)}) scale(${l.size})`}>
          <path d="M0 0 L7 0" stroke={shadow ? 'currentColor' : 'var(--leaf-stem)'} strokeWidth="2" strokeLinecap="round" />
          <g transform="translate(6 0)">
            <g className="leaf-blade" style={{ animationDuration: `${l.dur}s`, animationDelay: `${l.delay}s` }}>
              {shadow ? <path d={OUTLINE} fill="currentColor" /> : (
                <>
                  <path d={UPPER} fill={`url(#lu${id})`} />
                  <path d={LOWER} fill={`url(#ll${id})`} />
                  <path d={VEINS} stroke="var(--leaf-vein)" strokeWidth=".7" fill="none" strokeLinecap="round" opacity=".7" />
                  <path d="M0 0 Q 30 -1.5 59 0" stroke="var(--leaf-vein)" strokeWidth="1.1" fill="none" strokeLinecap="round" />
                  <path d={OUTLINE} fill="none" stroke="var(--leaf-rim)" strokeWidth=".6" />
                </>
              )}
            </g>
          </g>
        </g>
      ))}
    </>
  );
}

/** Behind the sidebar: afternoon light above the logo, soft green leaves across it, and a fine gold edge. */
export function SideSky() {
  const id = useId().replace(/:/g, '');
  return (
    <div className="side-sky" aria-hidden>
      <span className="side-dawn" />
      <span className="side-leaves">
        <svg viewBox="120 -20 210 125" preserveAspectRatio="xMaxYMin meet">
          <defs>
            <filter id={`ls${id}`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.5" /></filter>
            <linearGradient id={`lu${id}`} gradientUnits="userSpaceOnUse" x1="0" y1={-LEAF_W} x2="0" y2="0">
              <stop offset="0" stopColor="var(--leaf-2)" /><stop offset="1" stopColor="var(--leaf-1)" />
            </linearGradient>
            <linearGradient id={`ll${id}`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={LEAF_W}>
              <stop offset="0" stopColor="var(--leaf-2)" /><stop offset="1" stopColor="var(--leaf-3)" />
            </linearGradient>
            <linearGradient id={`lb${id}`} x1="1" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--leaf-stem)" /><stop offset="1" stopColor="var(--leaf-2)" />
            </linearGradient>
          </defs>
          {/* the soft shadow the sprig casts on the paper, moving with it */}
          <g className="leaf-shadow" filter={`url(#ls${id})`} transform="translate(7 10)"><Sprig id={id} shadow /></g>
          <Sprig id={id} />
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
