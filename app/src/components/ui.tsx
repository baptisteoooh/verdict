"use client";
import type { MetaView } from "@/lib/verdict";
import { fmtCents, fmtDuration } from "@/lib/format";
import { useNow } from "@/hooks/useClock";
import { PHASE_INFO, phaseDeadline, phaseOf, sideLabel } from "@/lib/phase";

/** Phase chip: white when someone must act, side colour once resolved. */
export function StatusBadge({ meta }: { meta: MetaView }) {
  const now = useNow();
  const phase = phaseOf(meta, now);
  if (phase === "resolved")
    return (
      <span className={`badge badge-resolved-${meta.finalOutcome}`}>
        Resolved {sideLabel(meta.finalOutcome)}
        {meta.disputed ? " · by jury" : ""}
      </span>
    );
  const info = PHASE_INFO[phase];
  return <span className={`badge badge-${info.tone}`}>{info.label}</span>;
}

export function PriceMeter({ yes, compact = false }: { yes: number | null; compact?: boolean }) {
  const p = yes ?? 0.5;
  return (
    <div className="meter" aria-label={yes === null ? "No price yet" : `Yes ${fmtCents(p)}, No ${fmtCents(1 - p)}`}>
      <div className="meter-labels">
        <span className="y">
          Yes <span className="num">{yes === null ? "—" : fmtCents(p)}</span>
        </span>
        {!compact && (
          <span className="n">
            No <span className="num">{yes === null ? "—" : fmtCents(1 - p)}</span>
          </span>
        )}
      </div>
      <div className={`meter-bar${yes === null ? " meter-empty" : ""}`}>
        <span style={{ width: `${(p * 100).toFixed(1)}%` }} />
      </div>
    </div>
  );
}

const CLOCK_TEXT: Partial<Record<string, string>> = {
  trading: "until trading closes",
  challenge: "left to challenge",
  voting: "left to vote",
};

/** Countdown (or what happens next) for a docket row. */
export function PhaseClock({ meta }: { meta: MetaView }) {
  const now = useNow();
  const phase = phaseOf(meta, now);
  const deadline = phaseDeadline(meta, phase);
  if (phase === "resolved")
    return (
      <div className="case-clock">
        <span className="num" style={{ color: `var(--${meta.finalOutcome})` }}>
          {sideLabel(meta.finalOutcome)}
        </span>
        {meta.disputed ? "by jury vote" : "unchallenged"}
      </div>
    );
  return (
    <div className="case-clock">
      {deadline ? <span className="num">{fmtDuration(deadline - now)}</span> : null}
      {deadline ? CLOCK_TEXT[phase] : PHASE_INFO[phase].next}
    </div>
  );
}

export function Countdown({ to }: { to: number }) {
  const now = useNow();
  return <span className="num">{fmtDuration(to - now)}</span>;
}

export function Skeleton({ w = "100%", h = 18 }: { w?: string | number; h?: number }) {
  return <div className="skeleton" style={{ width: w, height: h }} />;
}

export function SideTag({ side }: { side: "yes" | "no" }) {
  return <strong className={`side-${side}`}>{sideLabel(side)}</strong>;
}
