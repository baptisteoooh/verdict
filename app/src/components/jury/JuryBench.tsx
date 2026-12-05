import type { CSSProperties } from "react";

/**
 * Decorative jury bench: three tiers of seats seen in perspective, slowly filling
 * in the YES and NO colours as if votes were being cast, then clearing. Negative delays start the
 * cycle mid-way, so the bench is never empty on arrival. Pure SVG + CSS;
 * static under reduced motion.
 */
const TIERS = [
  { r: 118, n: 9 },
  { r: 168, n: 13 },
  { r: 218, n: 17 },
];
const CX = 240;
const CY = 236;

export function JuryBench({ className }: { className?: string }) {
  const seats: { x: number; y: number; a: number; i: number; side: "yes" | "no" }[] = [];
  let i = 0;
  TIERS.forEach(({ r, n }) => {
    for (let k = 0; k < n; k++) {
      const t = Math.PI * (0.06 + (0.88 * k) / (n - 1));
      // A fixed, readable pattern: about two thirds YES.
      const side = (i * 7) % 10 < 6 ? "yes" : "no";
      // Rounded so the server and browser render identical attributes.
      const x = Math.round((CX - r * Math.cos(t)) * 10) / 10;
      const y = Math.round((CY - r * Math.sin(t)) * 10) / 10;
      seats.push({ x, y, a: Math.round((t * 180) / Math.PI - 90), i, side });
      i++;
    }
  });
  return (
    <div className={`bench ${className ?? ""}`} aria-hidden="true">
      <svg viewBox="0 0 480 260" className="bench-svg">
        <path d="M60 236h360" className="bench-floor" />
        {seats.map((s) => (
          <rect
            key={s.i}
            x={s.x - 11}
            y={s.y - 8}
            width={22}
            height={16}
            rx={5}
            transform={`rotate(${s.a} ${s.x} ${s.y})`}
            className={`seat seat-${s.side}`}
            style={{ "--d": `-${(((s.i * 37) % seats.length) * 26) / seats.length}s` } as CSSProperties}
          />
        ))}
        <rect x={CX - 34} y={CY - 46} width={68} height={30} rx={8} className="bench-desk" />
      </svg>
    </div>
  );
}
