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

const CHECK = (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
    <path d="M2 6.4 4.8 9 10 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function Step({ name, sub }: { n: number; name: React.ReactNode; sub: React.ReactNode }) {
  return (
    <li className="done">
      <span className="sv-n" aria-hidden>
        {CHECK}
      </span>
      <div>
        <span className="sv-name">{name}</span>
        <p className="sv-sub">{sub}</p>
      </div>
    </li>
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
      <ol className="steps-v" aria-label="How this market was decided">
        <Step n={1} name={<>Proposed <span className={overturned ? "struck" : `side-${proposed}`}>{sideLabel(proposed)}</span></>} sub={<>by {whoIs(meta.proposer)}, with a {fmtUsdc(bond, 0)} mUSDC bond</>} />
        {meta.disputed ? (
          <>
            <Step n={2} name="Challenged" sub={<>by {whoIs(meta.challenger)}, matching the bond</>} />
            <Step
              n={3}
              name={
                <>
                  Jury voted {Math.max(meta.votesYes, meta.votesNo)}–{Math.min(meta.votesYes, meta.votesNo)} for{" "}
                  <span className={`side-${final}`}>{sideLabel(final)}</span>
                </>
              }
              sub={`${meta.votesYes + meta.votesNo} verified juror${meta.votesYes + meta.votesNo === 1 ? "" : "s"}`}
            />
          </>
        ) : (
          <Step n={2} name="Nobody challenged" sub="The proposal stood, no jury needed" />
        )}
        <Step
          n={meta.disputed ? 4 : 3}
          name={
            <>
              Resolved <span className={`side-${final}`}>{sideLabel(final)}</span>
              {meta.disputed ? (overturned ? ", proposal overturned" : ", proposal upheld") : ""}
            </>
          }
          sub={fmtDate(meta.resolvedTs)}
        />
      </ol>

      <h3 className="ledger-title">Who was paid</h3>
      <ul className="ledger" aria-label="Payouts">
        {meta.disputed ? (
          <>
            <li>
              <span className="who">
                <Who role={overturned ? "Challenger" : "Proposer"} addr={winner} />, won half the other bond
                {bountyToWinner && meta.bounty.gtn(0) ? " and the bounty" : ""}, and got the bond back
              </span>
              <span className="amt plus">+{fmtUsdc(winnerGot.sub(bond))} mUSDC</span>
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
              <Who role="Proposer" addr={meta.proposer} />, unchallenged
              {meta.bounty.gtn(0) ? ": won the bounty and got the bond back" : ": got the bond back"}
            </span>
            <span className="amt plus">+{fmtUsdc(meta.bounty)} mUSDC</span>
          </li>
        )}
      </ul>
    </div>
  );
}
