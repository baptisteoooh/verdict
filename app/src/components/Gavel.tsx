/** Brand mark: a balance beam resolving to one side. */
export function Gavel({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden className="mark">
      <path d="M12 3v17" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M4 8.5 20 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M4 8.5 1.8 14h4.4L4 8.5Z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M20 6l-2.2 5.5h4.4L20 6Z" fill="currentColor" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M8 20.5h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
