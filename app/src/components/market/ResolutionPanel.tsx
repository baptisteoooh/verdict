"use client";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useCallback } from "react";
import { PublicKey } from "@solana/web3.js";
import {
  buildChallenge,
  buildClaimJurorReward,
  buildFinalize,
  buildPropose,
  fetchVote,
  finalizeWinner,
  jurorShare,
  majoritySide,
  type MetaView,
  type Side,
} from "@/lib/verdict";
import { buildClaimWinnings, type PmMarketView } from "@/lib/pmamm";
import { useTx } from "@/components/TxProvider";
import { useNow } from "@/hooks/useClock";
import { usePoll } from "@/hooks/usePoll";
import type { Balances } from "@/hooks/useVerdict";
import { phaseOf, sideLabel } from "@/lib/phase";
import { fmtAmount, fmtDate, fmtDuration, fmtUsdc } from "@/lib/format";
import { whoIs } from "@/lib/demo/personas";
import { MUSDC_MINT } from "@/lib/constants";
import { Countdown } from "@/components/ui";

function Tally({ meta }: { meta: MetaView }) {
  const lead = majoritySide(meta);
  return (
    <div className="tally">
      <div className={`y ${lead === "yes" ? "lead" : ""}`} style={lead === "yes" ? { color: "var(--yes)" } : undefined}>
        <span className="num">{meta.votesYes}</span>
        <span className="small muted">votes for Yes</span>
      </div>
      <div className={`n ${lead === "no" ? "lead" : ""}`} style={lead === "no" ? { color: "var(--no)" } : undefined}>
        <span className="num">{meta.votesNo}</span>
        <span className="small muted">votes for No</span>
      </div>
    </div>
  );
}

export function ResolutionPanel({
  meta,
  pm,
  balances,
}: {
  meta: MetaView;
  pm: PmMarketView | null;
  balances: Balances | undefined;
}) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const now = useNow();
  const phase = phaseOf(meta, now);
  const bond = fmtUsdc(meta.bondAmount, 0);
  const me = publicKey?.toBase58();

  // meta is a fresh object on every poll: key the fetcher on the address string.
  const metaAddr = meta.address.toBase58();
  const voteFetcher = useCallback(
    () => (publicKey ? fetchVote(connection, new PublicKey(metaAddr), publicKey) : Promise.resolve(null)),
    [connection, metaAddr, publicKey],
  );
  const { data: myVote } = usePoll(meta.disputed ? voteFetcher : null, [voteFetcher, meta.disputed], 0);

  const usdc = balances?.tokens[MUSDC_MINT.toBase58()] ?? BigInt(0);
  const hasBond = BigInt(usdc.toString()) >= BigInt(meta.bondAmount.toString());
  const yesBal = Number(balances?.tokens[meta.yesMint.toBase58()] ?? BigInt(0)) / 1e6;
  const noBal = Number(balances?.tokens[meta.noMint.toBase58()] ?? BigInt(0)) / 1e6;

  const propose = (side: Side) =>
    publicKey && run(`Propose ${sideLabel(side)}`, () => buildPropose(connection, meta, publicKey, side));
  const challenge = () => publicKey && run("Challenge", () => buildChallenge(connection, meta, publicKey));
  const finalize = () => publicKey && run("Finalize", () => buildFinalize(connection, meta, publicKey));
  const claimWinnings = () =>
    publicKey && run("Claim winnings", () => buildClaimWinnings(connection, meta.pmMarket, publicKey));
  const claimJuror = () =>
    publicKey && run("Claim juror reward", () => buildClaimJurorReward(connection, meta, publicKey));

  const needWallet = !publicKey;
  const bondHint = !hasBond && publicKey ? <p className="small" style={{ color: "var(--no)" }}>You need {bond} mUSDC for the bond.</p> : null;

  let body: React.ReactNode = null;

  if (phase === "trading") {
    body = (
      <p className="muted" style={{ margin: 0 }}>
        Once trading closes on {fmtDate(meta.endTs)}, anyone can propose the outcome by posting a {bond} mUSDC bond. A
        wrong proposal can be challenged with an equal bond and sent to a jury.
      </p>
    );
  } else if (phase === "awaiting") {
    body = (
      <>
        <p className="muted" style={{ marginTop: 0 }}>
          Trading has closed. Read the rules and propose what happened. You post a <strong>{bond} mUSDC</strong> bond,
          returned if nobody successfully challenges you within {fmtDuration(meta.livenessSecs)}.
        </p>
        <div className="propose-pick">
          <button className="btn btn-yes btn-lg" disabled={needWallet || !hasBond || !!busy} onClick={() => propose("yes")}>
            Propose Yes
          </button>
          <button className="btn btn-no btn-lg" disabled={needWallet || !hasBond || !!busy} onClick={() => propose("no")}>
            Propose No
          </button>
        </div>
        {bondHint}
      </>
    );
  } else if (phase === "challenge") {
    const mine = me === meta.proposer.toBase58();
    body = (
      <>
        <p style={{ marginTop: 0 }}>
          <strong>{whoIs(meta.proposer)}</strong> proposed{" "}
          <strong style={{ color: `var(--${meta.proposedOutcome})` }}>{sideLabel(meta.proposedOutcome)}</strong>.
          It stands unless challenged in the next <Countdown to={meta.proposalTs + meta.livenessSecs} />.
        </p>
        {mine ? (
          <p className="callout">You made this proposal. Your bond comes back when it’s finalized.</p>
        ) : (
          <>
            <p className="muted small">
              Disagree? Challenge with an equal {bond} mUSDC bond. A jury of verified humans with no position in this
              market decides. The side they back gets its bond back plus half of the other side’s.
            </p>
            <button className="btn btn-brass btn-lg btn-block" disabled={needWallet || !hasBond || !!busy} onClick={challenge}>
              Challenge with a {bond} mUSDC bond
            </button>
            {bondHint}
          </>
        )}
      </>
    );
  } else if (phase === "voting") {
    body = (
      <>
        <p style={{ marginTop: 0 }}>
          {whoIs(meta.challenger)} challenged the proposed{" "}
          <strong style={{ color: `var(--${meta.proposedOutcome})` }}>{sideLabel(meta.proposedOutcome)}</strong>.
          The jury votes for another <Countdown to={meta.disputeEndTs} />.
        </p>
        <Tally meta={meta} />
        {myVote ? (
          <p className="callout">You voted {sideLabel(myVote.outcome)}.</p>
        ) : (
          <Link href="/jury" className="btn btn-brass btn-block">
            Go to the jury room
          </Link>
        )}
      </>
    );
  } else if (phase === "finalizable") {
    const tie = meta.status === "disputed" && majoritySide(meta) === null;
    const winner = finalizeWinner(meta);
    const outcome: Side = meta.status === "disputed" ? (majoritySide(meta) ?? meta.proposedOutcome) : meta.proposedOutcome;
    body = (
      <>
        {meta.status === "disputed" && <Tally meta={meta} />}
        {tie ? (
          <p className="callout callout-warn">
            The jury is tied. Finalizing now extends voting by {fmtDuration(meta.voteSecs)} instead of guessing.
          </p>
        ) : (
          <p style={{ marginTop: meta.status === "disputed" ? 14 : 0 }}>
            Ready to settle as <strong style={{ color: `var(--${outcome})` }}>{sideLabel(outcome)}</strong>. Anyone can
            finalize.{" "}
            {meta.status === "disputed" ? (
              <>
                {whoIs(winner)}
                {me === winner.toBase58() ? " (you)" : ""} gets their {bond} mUSDC bond back plus half of{" "}
                {whoIs(winner.equals(meta.proposer) ? meta.challenger : meta.proposer)}’s; the jurors who voted{" "}
                {sideLabel(outcome)} share the other half.
              </>
            ) : (
              <>
                {whoIs(winner)}
                {me === winner.toBase58() ? " (you)" : ""} gets the {bond} mUSDC bond back.
              </>
            )}
          </p>
        )}
        <button className="btn btn-brass btn-lg btn-block" disabled={needWallet || !!busy} onClick={finalize}>
          {tie ? "Extend the vote" : "Finalize the outcome"}
        </button>
      </>
    );
  } else {
    // resolved
    const winSide = meta.finalOutcome;
    const winTokens = winSide === "yes" ? yesBal : noBal;
    const loseTokens = winSide === "yes" ? noBal : yesBal;
    const share = jurorShare(meta);
    const canClaimJuror =
      meta.disputed && myVote && !myVote.claimed && myVote.outcome === meta.finalOutcome && meta.majorityVotes > 0;
    body = (
      <>
        <p style={{ marginTop: 0 }}>
          Settled <strong style={{ color: `var(--${winSide})` }}>{sideLabel(winSide)}</strong>{" "}
          {meta.disputed ? "by jury vote" : "unchallenged"} on {fmtDate(meta.resolvedTs)}.
          {pm && !pm.resolved && " Waiting for the pm-AMM market to reflect it…"}
        </p>
        {meta.disputed && <Tally meta={meta} />}
        {winTokens > 0 ? (
          <button className="btn btn-brass btn-lg btn-block" disabled={!!busy} onClick={claimWinnings}>
            Claim {fmtAmount(winTokens)} mUSDC winnings
          </button>
        ) : loseTokens > 0 ? (
          <p className="muted small">Your {fmtAmount(loseTokens)} {winSide === "yes" ? "NO" : "YES"} tokens didn’t win.</p>
        ) : null}
        {canClaimJuror && (
          <button className="btn btn-quiet btn-block" style={{ marginTop: 10 }} disabled={!!busy} onClick={claimJuror}>
            Claim {fmtUsdc(share)} mUSDC juror reward
          </button>
        )}
        {myVote?.claimed && <p className="small muted">Juror reward claimed.</p>}
        {meta.disputed && myVote && myVote.outcome !== meta.finalOutcome && (
          <p className="small muted">You voted {sideLabel(myVote.outcome)}, in the minority, so there’s no reward this time.</p>
        )}
      </>
    );
  }

  return (
    <div className="panel">
      <h2 className="panel-title">Resolution</h2>
      {body}
      {needWallet && phase !== "trading" && phase !== "resolved" && (
        <p className="small faint" style={{ marginBottom: 0 }}>
          Connect a wallet to take part.
        </p>
      )}
    </div>
  );
}
