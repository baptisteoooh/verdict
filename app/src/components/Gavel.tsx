/** Brand mark: a V whose right arm rises higher, half letter, half check mark. */
export function Gavel({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden className="mark">
      <path d="M3 7h5.2l3.8 8.2 5-12.7h5.2l-7.6 18H9.6Z" fill="currentColor" />
    </svg>
  );
}
