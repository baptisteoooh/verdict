import { decision, fallbackDue, undecidedAction, type MetaView, type Side } from "./verdict";

/**
 * Fine-grained lifecycle phase, derived from the on-chain status and the clock.
 * - trading:     market open, before end_ts
 * - awaiting:    ended, nobody proposed yet (or a dispute was aborted and the market reopened)
 * - challenge:   proposed, challenge window running
 * - voting:      disputed, jury vote running
 * - finalizable: proposed and unchallenged past the window, or jury vote over with a decision
 * - extendable:  jury vote over without a decision (no quorum or a tie); finalize extends it
 * - abortable:   still no decision after every extension; the dispute can only be aborted
 * - fallback:    two disputes ended without a decision; anyone settles it to the creator's default
 * - resolved:    pm-AMM market resolved through Verdict
 */
export type Phase =
  | "trading"
  | "awaiting"
  | "challenge"
  | "voting"
  | "finalizable"
  | "extendable"
  | "abortable"
  | "fallback"
  | "resolved";

export function phaseOf(meta: MetaView, now: number): Phase {
  switch (meta.status) {
    case "open":
      if (fallbackDue(meta)) return "fallback";
      return now < meta.endTs ? "trading" : "awaiting";
    case "proposed":
      return now < meta.proposalTs + meta.livenessSecs ? "challenge" : "finalizable";
    case "disputed":
      if (now < meta.disputeEndTs) return "voting";
      if (decision(meta)) return "finalizable";
      return undecidedAction(meta) === "extend" ? "extendable" : "abortable";
    default:
      return "resolved";
  }
}

/** When the current phase ends (unix seconds), if it has a deadline. */
export function phaseDeadline(meta: MetaView, phase: Phase): number | null {
  switch (phase) {
    case "trading":
      return meta.endTs;
    case "challenge":
      return meta.proposalTs + meta.livenessSecs;
    case "voting":
      return meta.disputeEndTs;
    default:
      return null;
  }
}

export const sideLabel = (s: Side) => (s === "yes" ? "Yes" : "No");

/** Sort key: things needing attention first, resolved last. */
export function phaseRank(p: Phase): number {
  return {
    voting: 0,
    challenge: 1,
    extendable: 2,
    abortable: 2,
    fallback: 2,
    finalizable: 2,
    awaiting: 3,
    trading: 4,
    resolved: 5,
  }[p];
}

/** One vocabulary for the badge, the clock, the timeline and the jury queue. */
export const PHASE_INFO: Record<Phase, { label: string; tone: "trading" | "action" | "jury" | "stalled" | "done"; next: string }> = {
  trading: { label: "Trading", tone: "trading", next: "Closes in" },
  awaiting: { label: "Needs a proposal", tone: "action", next: "Any juror can propose the outcome" },
  challenge: { label: "Open to challenge", tone: "action", next: "Stands in" },
  voting: { label: "Jury voting", tone: "jury", next: "Vote closes in" },
  finalizable: { label: "Ready to settle", tone: "action", next: "Anyone can settle it" },
  extendable: { label: "No decision yet", tone: "stalled", next: "Anyone can extend the vote" },
  abortable: { label: "Stalled", tone: "stalled", next: "Anyone can end this dispute" },
  fallback: { label: "Settles to its default", tone: "action", next: "Anyone can settle it to the creator's default answer" },
  resolved: { label: "Resolved", tone: "done", next: "Resolved" },
};

/** Phases where someone has to act for the market to move on. */
export const needsAction = (p: Phase) => p !== "trading" && p !== "resolved";
