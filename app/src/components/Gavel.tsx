/** Brand mark: a seal split down the middle, one half decided. */
export function Gavel({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden className="mark">
      <circle cx="12" cy="12" r="9.25" stroke="currentColor" strokeWidth="1.5" />
      <path d="M12 2.75a9.25 9.25 0 0 0 0 18.5Z" fill="currentColor" />
    </svg>
  );
}
