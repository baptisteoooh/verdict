"use client";
import type { CSSProperties } from "react";
import { bondDoubled, type MetaView } from "@/lib/verdict";
import type { PmMarketView } from "@/lib/pmamm";
import { useNow } from "@/hooks/useClock";
import { phaseOf, sideLabel } from "@/lib/phase";
import { fmtDate, fmtDuration } from "@/lib/format";
import { whoIs } from "@/lib/demo/personas";

type StepState = "done" | "current" | "todo" | "skipped";
interface Step {
  name: string;
  sub: React.ReactNode;
  state: StepState;
  progress?: number;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** The resolution docket: Trading → Proposed → Challenge window → Jury vote → Resolved. */
export function Timeline({ meta, pm }: { meta: MetaView; pm: PmMarketView | null }) {
  const now = useNow();
  const phase = phaseOf(meta, now);
  const resolved = meta.status === "resolved";
  const proposed = meta.status !== "open";
  const challengeEnd = meta.proposalTs + meta.livenessSecs;
  const voteStart = meta.disputeEndTs - meta.voteSecs;
  const left = (t: number) => <span className="num">{fmtDuration(t - now)}</span>;

  const trading: Step =
    phase === "trading"
      ? {
          name: "Trading",
          state: "current",
          progress: pm ? clamp((now - pm.startTs) / (meta.endTs - pm.startTs)) : 0,
          sub: <>Closes in {left(meta.endTs)}</>,
        }
      : { name: "Trading", state: "done", sub: <>Closed {fmtDate(meta.endTs)}</> };

  const proposal: Step = proposed
    ? {
        name: "Proposed",
        state: "done",
        sub: (
          <>
            {sideLabel(meta.proposedOutcome)} by {whoIs(meta.proposer)}
          </>
        ),
      }
    : phase === "awaiting"
      ? {
          name: "Proposed",
          state: "current",
          progress: 0,
          sub:
            meta.round > 0 ? (
              <>
                Dispute aborted
                {bondDoubled(meta) ? ", bonds refunded minus a 20% penalty added to the bounty" : ""}. Market reopened
                (round {meta.round + 1}), waiting for a new proposal
                {bondDoubled(meta) ? " with at least double the bond" : ""}
              </>
            ) : (
              "Waiting for a registered juror to propose"
            ),
        }
      : { name: "Proposed", state: "todo", sub: "After trading closes" };

  let challenge: Step;
  if (!proposed) challenge = { name: "Challenge window", state: "todo", sub: fmtDuration(meta.livenessSecs) };
  else if (meta.disputed)
    challenge = {
      name: "Challenge window",
      state: "done",
      sub: <>Challenged by {whoIs(meta.challenger)}</>,
    };
  else if (resolved) challenge = { name: "Challenge window", state: "done", sub: "Unchallenged" };
  else
    challenge = {
      name: "Challenge window",
      state: "current",
      progress: clamp((now - meta.proposalTs) / meta.livenessSecs),
      sub: phase === "challenge" ? <>{left(challengeEnd)} left to challenge</> : "Closed, ready to finalize",
    };

  let jury: Step;
  if (meta.disputed && !resolved)
    jury = {
      name: "Jury vote",
      state: "current",
      progress: clamp((now - voteStart) / meta.voteSecs),
      sub:
        phase === "voting" ? (
          <>
            {meta.extensions > 0 && <>Voting extended (no quorum / tie). </>}
            {left(meta.disputeEndTs)} left, {meta.votesYes} Yes to {meta.votesNo} No, quorum{" "}
            {Math.min(meta.votesYes + meta.votesNo, meta.minVotes)}/{meta.minVotes}
          </>
        ) : phase === "extendable" ? (
          <>
            No decision (no quorum / tie), {meta.votesYes} Yes to {meta.votesNo} No. Finalize extends the vote
          </>
        ) : phase === "abortable" ? (
          <>
            No decision after {meta.extensions} extension{meta.extensions === 1 ? "" : "s"} ({meta.votesYes} Yes to{" "}
            {meta.votesNo} No). Abort refunds both bonds minus 20% each (added to the bounty) and reopens the
            market
          </>
        ) : (
          <>Closed, {meta.votesYes} Yes to {meta.votesNo} No</>
        ),
    };
  else if (meta.disputed)
    jury = { name: "Jury vote", state: "done", sub: <>{meta.votesYes} Yes, {meta.votesNo} No</> };
  else if (resolved) jury = { name: "Jury vote", state: "skipped", sub: "Not needed" };
  else jury = { name: "Jury vote", state: "todo", sub: "Only if challenged" };

  const final: Step = resolved
    ? { name: "Resolved", state: "done", sub: <>{sideLabel(meta.finalOutcome)}, {fmtDate(meta.resolvedTs)}</> }
    : phase === "finalizable"
      ? { name: "Resolved", state: "todo", sub: "Waiting for finalize" }
      : phase === "abortable"
        ? { name: "Resolved", state: "todo", sub: "Not this round" }
      : { name: "Resolved", state: "todo", sub: "—" };

  const steps = [trading, proposal, challenge, jury, final];
  return (
    <ol className="track" aria-label="Resolution timeline">
      {steps.map((s) => (
        <li
          key={s.name}
          className={s.state}
          aria-current={s.state === "current" ? "step" : undefined}
          style={s.progress !== undefined ? ({ "--progress": `${(s.progress * 100).toFixed(1)}%` } as CSSProperties) : undefined}
        >
          <span className="dot" aria-hidden />
          <span className="t-name">{s.name}</span>
          <span className="t-sub">{s.sub}</span>
        </li>
      ))}
    </ol>
  );
}
