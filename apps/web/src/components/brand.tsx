/** Lupa's mark: the blue "L" with its square, from Androw's design system V5. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <span className="brand-mark" aria-hidden>
      <svg width={size} height={size} viewBox="0 0 32 32">
        <path d="M5 4h8v15a2 2 0 0 0 2 2h13v7H12a7 7 0 0 1-7-7z" fill="currentColor" />
        <path d="M19 4h9v9h-9z" fill="currentColor" opacity=".55" />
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
