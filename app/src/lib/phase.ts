import type { MetaView, Side } from "./verdict";

/**
 * Fine-grained lifecycle phase, derived from the on-chain status and the clock.
 * - trading:     market open, before end_ts
 * - awaiting:    ended, nobody proposed yet
 * - challenge:   proposed, challenge window running
 * - finalizable: proposed and unchallenged past the window, or jury vote over
 * - voting:      disputed, jury vote running
 * - resolved:    pm-AMM market resolved through Verdict
 */
export type Phase = "trading" | "awaiting" | "challenge" | "voting" | "finalizable" | "resolved";

export function phaseOf(meta: MetaView, now: number): Phase {
  switch (meta.status) {
    case "open":
      return now < meta.endTs ? "trading" : "awaiting";
    case "proposed":
      return now < meta.proposalTs + meta.livenessSecs ? "challenge" : "finalizable";
    case "disputed":
      return now < meta.disputeEndTs ? "voting" : "finalizable";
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
  return { voting: 0, challenge: 1, finalizable: 2, awaiting: 3, trading: 4, resolved: 5 }[p];
}
