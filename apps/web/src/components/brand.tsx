import { useId } from 'react';

/**
 * Lupa's mark: the "L" in a light-to-deep blue gradient, a muted square (the lens), and a fine
 * diagonal cut through the stem. The cut is dropped below 22 px, where it would read as a speck.
 * Colours come from --mark-a / --mark-b / --mark-sq, so the mark follows the dark and light themes.
 */
export function BrandMark({ size = 28 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  const cut = size >= 22;
  return (
    <span className="brand-mark" aria-hidden>
      <svg width={size} height={size} viewBox="0 0 32 32">
        <defs>
          <linearGradient id={`g${id}`} x1="4" y1="3" x2="26" y2="29" gradientUnits="userSpaceOnUse">
            <stop offset="0" style={{ stopColor: 'var(--mark-a)' }} />
            <stop offset="1" style={{ stopColor: 'var(--mark-b)' }} />
          </linearGradient>
          {cut && (
            <mask id={`m${id}`} maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
              <rect width="32" height="32" fill="#fff" />
              <path d="M3 23.2 14 16.6" stroke="#000" strokeWidth="1.05" strokeLinecap="round" />
            </mask>
          )}
        </defs>
        <path d="M4 3h9v18h15v8H10a6 6 0 0 1-6-6z" fill={`url(#g${id})`} mask={cut ? `url(#m${id})` : undefined} />
        <rect x="19" y="3" width="9" height="9" rx=".6" style={{ fill: 'var(--mark-sq)' }} />
      </svg>
    </span>
  );
}

/** The mark and the word, sized together. */
export function Brand({ size = 28 }: { size?: number }) {
  return (
    <span className="brand" style={{ fontSize: Math.round(size * 0.98) }}>
      <BrandMark size={size} />
      <span>Lupa</span>
    </span>
  );
}
