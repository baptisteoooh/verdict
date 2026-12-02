"use client";
import type { PublicKey } from "@solana/web3.js";
import { jurorShare, type MetaView } from "@/lib/verdict";
import { sideLabel } from "@/lib/phase";
import { fmtDate, fmtUsdc } from "@/lib/format";
import { explorerAccount } from "@/lib/constants";
import { whoIs } from "@/lib/demo/personas";

function Who({ role, addr }: { role: string; addr: PublicKey }) {
  return (
    <>
      {role}{" "}
      <a href={explorerAccount(addr.toBase58())} target="_blank" rel="noreferrer">
        {whoIs(addr)}
      </a>
    </>
  );
}

/**
 * How a resolved market was decided: the case line (proposal, challenge, jury),
 * the ruling, and who was paid what. Everything is read from the market's
 * on-chain record, which keeps the last round's parties, bond, tally and payouts.
 */
export function RulingRecord({ meta }: { meta: MetaView }) {
  if (meta.status !== "resolved") return null;
  const final = meta.finalOutcome;
  const proposed = meta.proposedOutcome;
  const overturned = meta.disputed && final !== proposed;
  const bond = meta.bondAmount;
  const half = bond.divn(2);
  const winner = overturned ? meta.challenger : meta.proposer;
  const loser = overturned ? meta.proposer : meta.challenger;
  const share = jurorShare(meta);
  // Markets settled before v2.1 paid the bounty to the jurors instead of the winner.
  const bountyToWinner = meta.jurorPool.lte(bond.sub(half));
  const winnerGot = bond.add(half).add(bountyToWinner ? meta.bounty : bond.muln(0));

  return (
    <div>
      <ol className="caseline" aria-label="How this market was decided">
        <li className={overturned ? "" : final}>
          <span className="cl-k">Proposed</span>
          <span className={`cl-v side-${proposed}${overturned ? " struck" : ""}`}>{sideLabel(proposed)}</span>
          <span className="cl-who">by {whoIs(meta.proposer)}</span>
        </li>
        {meta.disputed ? (
          <>
            <li>
              <span className="cl-k">Challenged</span>
              <span className="cl-v">
                Bond <span className="num">{fmtUsdc(bond)}</span>
              </span>
              <span className="cl-who">by {whoIs(meta.challenger)}</span>
            </li>
            <li className={final}>
              <span className="cl-k">Jury</span>
              <span className="cl-v num">
                {Math.max(meta.votesYes, meta.votesNo)}–{Math.min(meta.votesYes, meta.votesNo)} for {sideLabel(final)}
              </span>
              <span className="cl-who">
                {meta.votesYes + meta.votesNo} verified juror{meta.votesYes + meta.votesNo === 1 ? "" : "s"}
              </span>
            </li>
          </>
        ) : (
          <>
            <li>
              <span className="cl-k">Challenge window</span>
              <span className="cl-v">Unchallenged</span>
              <span className="cl-who">nobody disputed it</span>
            </li>
            <li className={final}>
              <span className="cl-k">Jury</span>
              <span className="cl-v">Not needed</span>
              <span className="cl-who">proposal stood</span>
            </li>
          </>
        )}
      </ol>

      <div className={`ruling ${final}`}>
        <div>
          <div className="ruling-k">Ruling</div>
          <div className="ruling-v">Resolved {sideLabel(final)}</div>
        </div>
        <div className="ruling-how">
          <strong>{meta.disputed ? (overturned ? "Proposal overturned" : "Proposal upheld") : "Unchallenged"}</strong>
          {fmtDate(meta.resolvedTs)}
        </div>
      </div>

      <ul className="ledger" aria-label="Payouts">
        {meta.disputed ? (
          <>
            <li>
              <span className="who">
                <Who role={overturned ? "Challenger" : "Proposer"} addr={winner} />, bond back, half the other bond
                {bountyToWinner && meta.bounty.gtn(0) ? " and the bounty" : ""}
              </span>
              <span className="amt plus">+{fmtUsdc(winnerGot)} mUSDC</span>
            </li>
            {meta.majorityVotes > 0 && (
              <li>
                <span className="who">
                  {meta.majorityVotes} majority juror{meta.majorityVotes === 1 ? "" : "s"}, sharing half the losing bond
                  {bountyToWinner ? "" : " and the bounty"}
                </span>
                <span className="amt plus">+{fmtUsdc(share)} each</span>
              </li>
            )}
            <li>
              <span className="who">
                <Who role={overturned ? "Proposer" : "Challenger"} addr={loser} />, wrong, bond lost
              </span>
              <span className="amt minus">−{fmtUsdc(bond)} mUSDC</span>
            </li>
          </>
        ) : (
          <li>
            <span className="who">
              <Who role="Proposer" addr={meta.proposer} />, bond back{meta.bounty.gtn(0) ? " plus the bounty" : ""}
            </span>
            <span className="amt plus">+{fmtUsdc(bond.add(meta.bounty))} mUSDC</span>
          </li>
        )}
      </ul>
    </div>
  );
}
