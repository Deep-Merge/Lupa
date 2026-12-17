/**
 * A sunlit wall for the sign-in page: warm afternoon light through a window,
 * with leaf shadows drifting softly across it.
 * Smooth without a graphics card: every blur is baked into the drawing once, nothing is
 * blended live, and the moving layers only change transform or opacity. Two branches move on
 * different, slow rhythms so the motion never repeats in step. Still for reduced motion.
 */
const blur = (id: string, d: number) => (
  <defs>
    <filter id={id} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation={d} /></filter>
  </defs>
);

export function SunPanel({ children }: { children?: React.ReactNode }) {
  return (
    <section className="sunp">
      <span className="sunp-light" aria-hidden />
      <span className="sunp-pane sunp-pane-a" aria-hidden />
      <span className="sunp-pane sunp-pane-b" aria-hidden />
      <span className="sunp-leaves sunp-leaves-a" aria-hidden>
        <svg viewBox="0 0 800 900" preserveAspectRatio="xMinYMin slice">
          {blur('lfa', 9)}
          <g fill="#4a3210" filter="url(#lfa)">
            <path d="M-40 120 C 120 140, 260 190, 420 300" stroke="#4a3210" strokeWidth="7" fill="none" />
            <path d="M120 150 c 30 -60 95 -70 120 -40 c -30 40 -80 60 -120 40z" />
            <path d="M200 185 c 10 -70 70 -95 105 -75 c -15 45 -60 78 -105 75z" />
            <path d="M260 230 c 50 -40 115 -25 125 10 c -45 20 -95 18 -125 -10z" />
            <path d="M150 165 c -10 60 30 110 70 110 c 5 -45 -25 -95 -70 -110z" />
            <path d="M300 255 c -5 65 40 105 80 100 c 0 -45 -35 -90 -80 -100z" />
            <path d="M40 135 c 20 -55 80 -70 105 -45 c -25 35 -70 55 -105 45z" />
            <path d="M60 140 c -15 55 15 100 55 105 c 5 -45 -20 -90 -55 -105z" />
          </g>
        </svg>
      </span>
      <span className="sunp-leaves sunp-leaves-b" aria-hidden>
        <svg viewBox="0 0 800 900" preserveAspectRatio="xMaxYMax slice">
          {blur('lfb', 11)}
          <g fill="#4a3210" filter="url(#lfb)">
            <path d="M840 520 C 700 560, 600 640, 520 780" stroke="#4a3210" strokeWidth="6" fill="none" />
            <path d="M700 560 c -40 -45 -105 -35 -120 0 c 40 30 90 30 120 0z" />
            <path d="M630 620 c -15 -65 -75 -85 -105 -60 c 15 45 60 70 105 60z" />
            <path d="M580 690 c -50 -30 -110 -10 -115 25 c 45 15 92 8 115 -25z" />
            <path d="M660 600 c 10 60 -25 105 -65 108 c -8 -45 20 -92 65 -108z" />
            <path d="M760 545 c 5 -55 50 -80 85 -65 c -10 40 -45 65 -85 65z" />
          </g>
        </svg>
      </span>
      <span className="sunp-grain" aria-hidden />
      {children}
    </section>
  );
}
