"use client";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useCallback, useState } from "react";
import BN from "bn.js";
import { PublicKey } from "@solana/web3.js";
import {
  abortSplit,
  bondDoubled,
  buildAbortDispute,
  buildChallenge,
  buildClaimJurorReward,
  buildFinalize,
  buildPropose,
  buildVote,
  isPosition,
  positionBlockMessage,
  decision,
  disputePayout,
  fetchVote,
  FALLBACK_AFTER_ABORTS,
  finalizeWinner,
  jurorShare,
  majoritySide,
  proposalBond,
  sitsOutProposal,
  totalVotes,
  type MetaView,
  type Side,
} from "@/lib/verdict";
import { buildClaimWinnings, type PmMarketView } from "@/lib/pmamm";
import { useTx } from "@/components/TxProvider";
import { useNow } from "@/hooks/useClock";
import { usePoll } from "@/hooks/usePoll";
import { useJuror, type Balances } from "@/hooks/useVerdict";
import { phaseOf, sideLabel } from "@/lib/phase";
import { fmtAmount, fmtBondRule, fmtDate, fmtDuration, fmtUsdc, fmtUsdcExact } from "@/lib/format";
import { whoIs } from "@/lib/demo/personas";
import { DemoWalletAdapter } from "@/lib/demo/DemoWalletAdapter";
import { MUSDC_MINT } from "@/lib/constants";
import { Countdown, SideTag } from "@/components/ui";

function Tally({ meta }: { meta: MetaView }) {
  const lead = majoritySide(meta);
  return (
    <>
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
      <p className="small muted" style={{ margin: "8px 0 0" }}>
        Quorum <span className="num">{Math.min(totalVotes(meta), meta.minVotes)}</span> /{" "}
        <span className="num">{meta.minVotes}</span> votes
        {meta.maxExtensions > 0 && (
          <>
            {" · "}extensions used <span className="num">{meta.extensions}</span> /{" "}
            <span className="num">{meta.maxExtensions}</span>
          </>
        )}
      </p>
    </>
  );
}

/** Proposing and challenging are reserved for registered jurors (verified humans). */
function JurorGate({ demo, verb = "propose or challenge" }: { demo: boolean; verb?: string }) {
  return (
    <div className="callout callout-warn">
      <p style={{ margin: 0 }}>
        <strong>Only registered jurors can {verb}.</strong> Each verified human gets one juror wallet, so nobody can
        propose from one wallet and then judge their own dispute from another.
      </p>
      <Link href="/jury" className="btn btn-primary btn-block" style={{ marginTop: 10 }}>
        Verify with World ID first
      </Link>
      {demo && (
        <p className="small muted" style={{ margin: "8px 0 0" }}>
          Demo wallet: World ID is simulated. The guided demo registers it when you start.
        </p>
      )}
    </div>
  );
}

export function ResolutionPanel({
  meta,
  pm,
  balances,
  vault,
  fees,
}: {
  meta: MetaView;
  pm: PmMarketView | null;
  balances: Balances | undefined;
  vault: BN | null;
  fees: BN | null;
}) {
  const { connection } = useConnection();
  const { publicKey, wallet } = useWallet();
  const { setVisible } = useWalletModal();
  const demo = wallet?.adapter instanceof DemoWalletAdapter;
  const { run, busy } = useTx();
  const now = useNow();
  const phase = phaseOf(meta, now);
  const me = publicKey?.toBase58();
  const { data: juror, loading: jurorLoading } = useJuror(publicKey);

  // Bond of a new proposal scales with the pool (and at least doubles after an aborted dispute);
  // a challenge matches the stored bond.
  const nextBond = vault ? proposalBond(meta, vault) : null;
  const activeBond = meta.status === "open" ? nextBond : meta.bondAmount;
  const bond = activeBond ? fmtUsdc(activeBond, 2) : "…";
  const bountyNow = meta.bounty.add(fees ?? new BN(0));
  const bondRule = bondDoubled(meta)
    ? `${fmtBondRule(meta)}, and at least double the ${fmtUsdc(meta.bondAmount)} mUSDC bond of the aborted dispute`
    : fmtBondRule(meta);

  // meta is a fresh object on every poll: key the fetcher on the address string and round.
  const metaAddr = meta.address.toBase58();
  const round = meta.round;
  const voteFetcher = useCallback(
    () =>
      publicKey ? fetchVote(connection, new PublicKey(metaAddr), round, publicKey) : Promise.resolve(null),
    [connection, metaAddr, round, publicKey],
  );
  const { data: myVote } = usePoll(meta.disputed ? voteFetcher : null, [voteFetcher, meta.disputed], 0);

  const usdc = balances?.tokens[MUSDC_MINT.toBase58()] ?? BigInt(0);
  const hasBond = activeBond !== null && BigInt(usdc.toString()) >= BigInt(activeBond.toString());
  const yesBal = Number(balances?.tokens[meta.yesMint.toBase58()] ?? BigInt(0)) / 1e6;
  const noBal = Number(balances?.tokens[meta.noMint.toBase58()] ?? BigInt(0)) / 1e6;
  const yesRaw = balances?.tokens[meta.yesMint.toBase58()] ?? BigInt(0);
  const noRaw = balances?.tokens[meta.noMint.toBase58()] ?? BigInt(0);
  // A small stake (a tenth of the bond, at least 1 token) doesn't block a vote.
  const hasPosition = isPosition(yesRaw, meta) || isPosition(noRaw, meta);
  const castVote = (side: Side) =>
    publicKey && run(`Vote ${sideLabel(side)}`, () => buildVote(connection, meta, publicKey, side));

  const propose = (side: Side) =>
    publicKey && run(`Propose ${sideLabel(side)}`, () => buildPropose(connection, meta, publicKey, side));
  const challenge = () => publicKey && run("Challenge", () => buildChallenge(connection, meta, publicKey));
  const finalize = (label: string) => publicKey && run(label, () => buildFinalize(connection, meta, publicKey));
  const abort = () => publicKey && run("Abort dispute", () => buildAbortDispute(connection, meta, publicKey));
  const [winningsSig, setWinningsSig] = useState<string | null>(null);
  const claimWinnings = async () => {
    if (!publicKey) return;
    const sig = await run("Claim winnings", () => buildClaimWinnings(connection, meta.pmMarket, publicKey));
    if (sig) setWinningsSig(sig);
  };
  const claimJuror = () =>
    publicKey && run("Claim juror reward", () => buildClaimJurorReward(connection, meta, publicKey));

  const needWallet = !publicKey;
  const notJuror = !!publicKey && !jurorLoading && juror === null;
  const bondHint =
    !hasBond && publicKey && activeBond ? (
      <p className="small" style={{ color: "var(--err)" }}>
        You need {bond} mUSDC for the bond.
      </p>
    ) : null;
  const split = activeBond ? disputePayout(activeBond, bountyNow, meta.status === "disputed" && decision(meta) ? Math.max(meta.votesYes, meta.votesNo) : 1) : null;

  let body: React.ReactNode = null;

  if (phase === "trading") {
    body = (
      <p className="muted small" style={{ margin: 0 }}>
        Once trading closes on {fmtDate(meta.endTs)}, any registered juror can propose the outcome by posting a bond,
        currently <strong>{bond} mUSDC</strong> ({bondRule}). A wrong proposal can be challenged with an equal
        bond and sent to a jury.
      </p>
    );
  } else if (phase === "awaiting") {
    body = (
      <>
        {meta.round > 0 && (
          <p className="callout">
            Dispute aborted, market reopened (round {meta.round + 1}). The jury reached no decision,{" "}
            {bondDoubled(meta) ? (
              <>
                so each party got its {fmtUsdc(meta.bondAmount)} mUSDC bond back minus a 20% penalty, and the{" "}
                {fmtUsdc(abortSplit(meta.bondAmount).penalty.muln(2))} mUSDC in penalties was burned. Neither of them can
                make the next proposal, and its bond is at least double the last one (up to the market&apos;s maximum).
              </>
            ) : (
              <>so both bonds were refunded.</>
            )}{" "}
            A new proposal starts a fresh dispute.
          </p>
        )}
        <p className="lead">Trading has closed. What happened? Any registered juror can propose the outcome.</p>
        <p className="stakes">
          You post a <strong>{bond} mUSDC</strong> bond ({bondRule}). If nobody challenges it within{" "}
          {fmtDuration(meta.livenessSecs)}, you get it back
          {bountyNow.gtn(0) ? <> plus the {fmtUsdc(bountyNow)} mUSDC bounty</> : null}. If you are wrong and someone
          challenges, a jury decides and you lose the bond.
        </p>
        {notJuror ? (
          <JurorGate demo={demo} />
        ) : sitsOutProposal(meta, publicKey) ? (
          <p className="callout">
            You were a party to the dispute that was just aborted, so someone else must propose this time.
          </p>
        ) : (
          <>
            <div className="propose-pick">
              <button
                className="btn btn-yes btn-lg"
                disabled={needWallet || !hasBond || !juror || !!busy}
                onClick={() => propose("yes")}
              >
                Propose Yes
              </button>
              <button
                className="btn btn-no btn-lg"
                disabled={needWallet || !hasBond || !juror || !!busy}
                onClick={() => propose("no")}
              >
                Propose No
              </button>
            </div>
            {bondHint}
          </>
        )}
      </>
    );
  } else if (phase === "challenge") {
    const mine = me === meta.proposer.toBase58();
    body = (
      <>
        <p className="lead">
          {whoIs(meta.proposer)} proposed <SideTag side={meta.proposedOutcome} /> with a {bond} mUSDC bond. It stands
          unless someone challenges it in <Countdown to={meta.proposalTs + meta.livenessSecs} />.
        </p>
        {mine ? (
          <p className="callout">
            You made this proposal. If nobody challenges it, your bond comes back with the bounty when it’s finalized;
            if it is challenged, the side the jury backs gets its bond back, half of the other side’s and the bounty.
          </p>
        ) : notJuror ? (
          <JurorGate demo={demo} />
        ) : (
          <>
            <p className="stakes">
              Disagree? Challenge with the same {bond} mUSDC bond. A jury of registered jurors decides; those holding
              YES or NO in their own wallet’s token accounts for this market are blocked from voting (a best-effort
              check). The side the jury backs gets its bond back plus half of the other side’s
              {bountyNow.gtn(0) ? <> and the {fmtUsdc(bountyNow)} mUSDC bounty</> : null}
              {split && <> ({fmtUsdc(split.winner)} mUSDC in total)</>}; the jurors who side with it share the other
              half.
            </p>
            <button
              className="btn btn-primary btn-lg btn-block"
              disabled={needWallet || !hasBond || !juror || !!busy}
              onClick={challenge}
            >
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
        {meta.extensions > 0 && (
          <p className="callout callout-warn">Voting extended (no quorum or a tie). Jurors have more time to decide.</p>
        )}
        <p className="lead">
          {whoIs(meta.proposer)} proposed <SideTag side={meta.proposedOutcome} />, {whoIs(meta.challenger)} challenged it.
          The jury decides in <Countdown to={meta.disputeEndTs} />.
        </p>
        <p className="stakes">
          A decision needs {meta.minVotes} votes and a strict majority. Read the rules below, then vote for what actually
          happened.
          {meta.verifiedJurorsOnly && <> Only jurors with a real, verified World ID can vote here; demo jurors can’t.</>}
        </p>
        <Tally meta={meta} />
        <div style={{ marginTop: 16 }}>
          {myVote ? (
            <p className="callout">
              You voted <SideTag side={myVote.outcome} />.
            </p>
          ) : me === meta.proposer.toBase58() || me === meta.challenger.toBase58() ? (
            <p className="callout">
              You {me === meta.proposer.toBase58() ? "proposed this outcome" : "challenged this proposal"}, so you can’t
              sit on its jury. The other registered jurors decide.
            </p>
          ) : !publicKey ? null : hasPosition ? (
            <p className="callout callout-no">{positionBlockMessage(yesRaw, noRaw, meta)}</p>
          ) : jurorLoading || balances === undefined || myVote === undefined ? (
            <p className="small muted">Checking whether you can vote…</p>
          ) : !juror ? (
            <JurorGate demo={demo} verb="vote" />
          ) : juror.registeredTs >= meta.endTs ? (
            <p className="callout callout-no">
              You registered as a juror after this market’s trading closed, so you can’t judge it. Only jurors registered
              before trading closed can vote, so nobody can sign up just to swing a dispute.
            </p>
          ) : (
            <div className="dispute-actions">
              <button className="btn btn-yes btn-lg" disabled={!!busy} onClick={() => castVote("yes")}>
                Vote Yes
              </button>
              <button className="btn btn-no btn-lg" disabled={!!busy} onClick={() => castVote("no")}>
                Vote No
              </button>
            </div>
          )}
        </div>
      </>
    );
  } else if (phase === "extendable") {
    const tie = totalVotes(meta) >= meta.minVotes;
    body = (
      <>
        <Tally meta={meta} />
        <p className="callout callout-warn">
          No decision: {tie ? "the jury is tied" : `quorum not reached (${totalVotes(meta)} of ${meta.minVotes} votes)`}.
          Finalizing now extends voting by {fmtDuration(meta.voteSecs)} instead of guessing (extension{" "}
          {meta.extensions + 1} of {meta.maxExtensions}).
        </p>
        <button
          className="btn btn-primary btn-lg btn-block"
          disabled={needWallet || !!busy}
          onClick={() => finalize("Extend voting")}
        >
          Extend the vote (no quorum / tie)
        </button>
      </>
    );
  } else if (phase === "abortable") {
    const tie = totalVotes(meta) >= meta.minVotes;
    const { refund, penalty } = abortSplit(meta.bondAmount);
    body = (
      <>
        <Tally meta={meta} />
        <p className="callout callout-warn">
          Still no decision after {meta.maxExtensions} extension{meta.maxExtensions === 1 ? "" : "s"} (
          {tie ? "the jury is tied" : `quorum not reached, ${totalVotes(meta)} of ${meta.minVotes} votes`}). Anyone can abort
          the dispute: {whoIs(meta.proposer)} and {whoIs(meta.challenger)} each get {fmtUsdc(refund)} mUSDC back (their
          bond minus a 20% penalty), the {fmtUsdc(penalty.muln(2))} mUSDC in penalties is burned
          {meta.fallback && meta.round + 1 >= FALLBACK_AFTER_ABORTS ? (
            <>
              . This is the second dispute without a decision, so the market then settles to the creator’s default
              answer, <SideTag side={meta.fallback} />.
            </>
          ) : (
            <>
              , and the market reopens for a new proposal by someone else (round {meta.round + 2}) with a bond of at
              least {fmtUsdc(BN.min(meta.bondAmount.muln(2), meta.maxBond))} mUSDC.
            </>
          )}
        </p>
        <button className="btn btn-primary btn-lg btn-block" disabled={needWallet || !!busy} onClick={abort}>
          Abort the dispute (bonds refunded minus 20%)
        </button>
      </>
    );
  } else if (phase === "fallback" && meta.fallback) {
    body = (
      <>
        <p className="lead" style={{ marginTop: 0 }}>
          Ready to settle as <SideTag side={meta.fallback} />, the answer the creator chose for this case.
        </p>
        <p className="stakes">
          {meta.round} disputes in a row ended without a jury decision, so the market takes no new proposal: anyone can
          settle it to its default answer. Both bonds were already refunded minus the burned penalty
          {bountyNow.gtn(0) ? <>; the {fmtUsdc(bountyNow)} mUSDC bounty goes back to {whoIs(meta.creator)}</> : null}.
        </p>
        <button
          className="btn btn-primary btn-lg btn-block"
          disabled={needWallet || !!busy}
          onClick={() => finalize("Settle to the default answer")}
        >
          Settle to the default answer
        </button>
      </>
    );
  } else if (phase === "finalizable") {
    const winner = finalizeWinner(meta);
    const outcome: Side = meta.status === "disputed" ? (decision(meta) ?? meta.proposedOutcome) : meta.proposedOutcome;
    body = (
      <>
        {meta.status === "disputed" && <Tally meta={meta} />}
        <p className="lead" style={{ marginTop: meta.status === "disputed" ? 16 : 0 }}>
          Ready to settle as <SideTag side={outcome} />. Anyone can finalize it now.
        </p>
        <p className="stakes">
          {meta.status === "disputed" && split ? (
            <>
              {whoIs(winner)}
              {me === winner.toBase58() ? " (you)" : ""} gets {fmtUsdc(split.winner)} mUSDC (their bond, half of{" "}
              {whoIs(winner.equals(meta.proposer) ? meta.challenger : meta.proposer)}’s
              {bountyNow.gtn(0) ? <> and the {fmtUsdc(bountyNow)} mUSDC bounty</> : null}); the jurors who voted{" "}
              {sideLabel(outcome)} share {fmtUsdc(split.jurors)} mUSDC (the other half of the losing bond).
            </>
          ) : (
            <>
              {whoIs(winner)}
              {me === winner.toBase58() ? " (you)" : ""} gets the {bond} mUSDC bond back
              {bountyNow.gtn(0) ? <> plus the {fmtUsdc(bountyNow)} mUSDC bounty</> : null}.
            </>
          )}
        </p>
        <button
          className="btn btn-primary btn-lg btn-block"
          disabled={needWallet || !!busy}
          onClick={() => finalize("Finalize")}
        >
          Finalize the outcome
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
        {pm && !pm.resolved && <p className="small muted">Waiting for the pm-AMM market to reflect the ruling…</p>}
        {!publicKey && <p className="small muted" style={{ margin: 0 }}>Connect the wallet you traded or voted with to claim winnings or a juror reward.</p>}
        {publicKey && winTokens === 0 && !winningsSig && loseTokens === 0 && !canClaimJuror && !myVote && (
          <p className="small muted" style={{ margin: 0 }}>Nothing to claim from this wallet.</p>
        )}
        {winTokens > 0 ? (
          <button className="btn btn-primary btn-lg btn-block" disabled={!!busy} onClick={claimWinnings}>
            Claim {fmtAmount(winTokens)} mUSDC winnings
          </button>
        ) : winningsSig ? (
          <p className="small" style={{ color: `var(--${winSide})` }}>
            Winnings claimed: the mUSDC is in your wallet.
          </p>
        ) : loseTokens > 0 ? (
          <p className="muted small">Your {fmtAmount(loseTokens)} {winSide === "yes" ? "NO" : "YES"} tokens didn’t win.</p>
        ) : null}
        {canClaimJuror && (
          <button className="btn btn-quiet btn-block" style={{ marginTop: 10 }} disabled={!!busy} onClick={claimJuror}>
            Claim {fmtUsdcExact(share)} mUSDC juror reward
          </button>
        )}
        {myVote?.claimed && <p className="small muted">Juror reward claimed.</p>}
        {meta.disputed && myVote && myVote.outcome !== meta.finalOutcome && (
          <p className="small muted">You voted {sideLabel(myVote.outcome)}, in the minority, so there’s no reward this time.</p>
        )}
      </>
    );
  }

  const title = {
    trading: "After trading closes",
    awaiting: "Propose the answer",
    challenge: "Challenge",
    voting: "Jury vote",
    finalizable: "Settle the market",
    extendable: "Extend the vote",
    abortable: "End the dispute",
    fallback: "Settle the market",
    resolved: "Your payout",
  }[phase];
  return (
    <section className="panel" aria-label={title}>
      <h2 className="panel-title">{title}</h2>
      {body}
      {needWallet && phase !== "trading" && (
        <button type="button" className="btn btn-quiet btn-block" style={{ marginTop: 14 }} onClick={() => setVisible(true)}>
          Connect a wallet
        </button>
      )}
    </section>
  );
}
