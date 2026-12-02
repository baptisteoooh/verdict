"use client";
import type { MetaView } from "@/lib/verdict";
import { fmtCents, fmtDuration } from "@/lib/format";
import { useNow } from "@/hooks/useClock";
import { phaseDeadline, phaseOf, sideLabel, type Phase } from "@/lib/phase";

export function StatusBadge({ meta }: { meta: MetaView }) {
  const now = useNow();
  switch (meta.status) {
    case "open":
      return now < meta.endTs ? (
        <span className="badge badge-open">Trading</span>
      ) : (
        <span className="badge badge-proposed">Ended · awaiting outcome</span>
      );
    case "proposed":
      return <span className="badge badge-proposed">Proposed</span>;
    case "disputed":
      return <span className="badge badge-disputed">Disputed</span>;
    default:
      return (
        <span className={`badge badge-resolved-${meta.finalOutcome}`}>
          Resolved {sideLabel(meta.finalOutcome)}
        </span>
      );
  }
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

const PHASE_TEXT: Record<Phase, string> = {
  trading: "Trading ends in",
  awaiting: "Awaiting a proposed outcome",
  challenge: "Challenge window",
  voting: "Jury voting",
  finalizable: "Ready to finalize",
  extendable: "No decision, extend the vote",
  abortable: "No decision, can be aborted",
  resolved: "Settled",
};

/** One-line "what happens next" with a live countdown. */
export function PhaseClock({ meta }: { meta: MetaView }) {
  const now = useNow();
  const phase = phaseOf(meta, now);
  const deadline = phaseDeadline(meta, phase);
  return (
    <div className="case-clock">
      {deadline ? <span className="num">{fmtDuration(deadline - now)}</span> : <span className="num">&nbsp;</span>}
      {phase === "resolved" ? `Settled ${sideLabel(meta.finalOutcome)}` : PHASE_TEXT[phase]}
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
