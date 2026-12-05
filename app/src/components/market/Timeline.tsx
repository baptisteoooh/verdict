"use client";
import { bondDoubled, type MetaView } from "@/lib/verdict";
import type { PmMarketView } from "@/lib/pmamm";
import { useNow } from "@/hooks/useClock";
import { phaseOf, sideLabel } from "@/lib/phase";
import { fmtDate, fmtDuration } from "@/lib/format";
import { whoIs } from "@/lib/demo/personas";

type StepState = "done" | "current" | "todo" | "skipped";
interface Step {
  name: string;
  /** What this step is, in one plain sentence. */
  desc?: React.ReactNode;
  /** What happened, or what is happening now. */
  sub: React.ReactNode;
  state: StepState;
  progress?: number;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
/** A window length in plain words: "2 min", "1 min 30 s", "3 h". */
const mins = (secs: number) => {
  if (secs % 3600 === 0) return `${secs / 3600} h`;
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return m === 0 ? `${s} s` : s ? `${m} min ${s} s` : `${m} min`;
};

const CHECK = (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
    <path d="M2 6.4 4.8 9 10 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** How a market resolves, as a vertical list: Trading → Proposed → Challenge window → Jury vote → Paid out. */
export function Timeline({
  meta,
  pm,
  bond,
  layout = "v",
}: {
  meta: MetaView;
  pm: PmMarketView | null;
  bond?: string | null;
  /** "rail": a compact vertical rail for the side of the action card, filled up to where the market stands. */
  layout?: "v" | "rail";
}) {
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
                {bondDoubled(meta) ? ", bonds refunded minus a 20% penalty, which was burned" : ""}. Market reopened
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
            {meta.votesNo} No). Abort refunds both bonds minus 20% each (burned) and reopens the
            market to a new proposer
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
      : phase === "fallback" && meta.fallback
        ? { name: "Resolved", state: "todo", sub: <>Settles {sideLabel(meta.fallback)}, the creator’s default</> }
      : { name: "Resolved", state: "todo", sub: "—" };

  trading.desc = "Anyone can buy Yes or No.";
  proposal.name = "An answer is proposed";
  proposal.desc = (
    <>
      After trading closes, a registered juror states the outcome and posts a bond{bond ? <> of {bond} mUSDC</> : null}.
    </>
  );
  challenge.desc = (
    <>Anyone who disagrees has {mins(meta.livenessSecs)} to challenge with the same bond. If nobody does, the answer stands.</>
  );
  jury.desc = <>Only if challenged. Verified jurors vote for {mins(meta.voteSecs)}; the majority decides.</>;
  final.name = resolved ? "Resolved" : "Paid out";
  final.desc = "Each winning token pays 1 mUSDC. Whoever was right gets the bounty.";

  const steps = [trading, proposal, challenge, jury, final];
  if (layout === "rail") {
    const short = ["Trading", "Answer proposed", "Challenge window", "Jury vote", resolved ? "Resolved" : "Paid out"];
    const at = steps.findIndex((s) => s.state === "current");
    const reached = at >= 0 ? at + (steps[at].progress ?? 0) : steps.filter((s) => s.state !== "todo").length - 1;
    const fill = clamp(reached / (steps.length - 1));
    return (
      <ol className="steps-rail" aria-label="How this market resolves" style={{ "--fill": fill } as React.CSSProperties}>
        {steps.map((s, i) => (
          <li
            key={i}
            className={s.state}
            aria-current={s.state === "current" ? "step" : undefined}
            style={{ "--i": i, "--rp": s.progress ?? 0 } as React.CSSProperties}
          >
            <span className="rail-n" aria-hidden>
              <span>{s.state === "done" ? CHECK : s.state === "skipped" ? "–" : i + 1}</span>
            </span>
            <span className="rail-name">{short[i]}</span>
            {s.state === "current" && (
              <svg className="rail-clock" viewBox="0 0 20 20" aria-hidden>
                <path d="M8.5 1.5h3M10 1.5v2.2M15.6 5.2l1.2-1.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <circle cx="10" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="1.6" />
                <g className="rail-clock-hand">
                  <path d="M10 11V6.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </g>
                <circle cx="10" cy="11" r="1.3" fill="currentColor" />
              </svg>
            )}
            {s.state !== "todo" && s.sub && s.sub !== "—" && (
              <span className="rail-sub">{s.sub}</span>
            )}
            {s.state === "current" && s.desc && <span className="rail-desc">{s.desc}</span>}
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ol className="steps-v" aria-label="How this market resolves">
      {steps.map((s, i) => (
        <li key={i} className={s.state} aria-current={s.state === "current" ? "step" : undefined}>
          <span className="sv-n" aria-hidden>
            {s.state === "done" ? CHECK : i + 1}
          </span>
          <div>
            <span className="sv-name">
              {s.name}
              {s.state === "current" && <span className="sv-now">Now</span>}
            </span>
            {s.desc && s.state !== "done" && <p className="sv-desc">{s.desc}</p>}
            {s.state !== "todo" && s.sub && s.sub !== "—" && <p className="sv-sub">{s.sub}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}
