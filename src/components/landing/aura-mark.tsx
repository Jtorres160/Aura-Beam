export function AuraMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true" fill="none">
      <path d="M24 1 42 37 24 30 6 37Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path
        d="M24 10C24 20 26 23 36 24C26 25 24 28 24 38C24 28 22 25 12 24C22 23 24 20 24 10Z"
        fill="currentColor"
      />
      <path d="m24 39 3 4-3 4-3-4zM6 17l2 3-2 3-2-3zm36 0 2 3-2 3-2-3z" fill="currentColor" />
    </svg>
  );
}
export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="aura-signature" aria-label="Aura">
      <AuraMark className="size-[1.1em]" />
      {!compact && "Aura"}
    </span>
  );
}
