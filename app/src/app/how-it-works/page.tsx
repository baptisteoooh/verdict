import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "How it works" };

export default function HowItWorks() {
  return (
    <div className="wrap hiw">
      <h1 className="page-title">How Verdict settles a market</h1>
      <p className="lede">
        PREDICT’s pm-AMM lets a single authority pick the winning outcome: “There is no oracle, timelock or dispute
        process yet.” Verdict becomes that authority for every market it creates, through one program address per market,
        so the outcome can only be settled through the process below. Nobody, not even the market’s creator, can resolve
        it another way.
      </p>

      <h2>The process</h2>
      <ol className="flow">
        <li>
          <strong>Trade</strong>
          <span>Anyone buys YES or NO on the pm-AMM until trading closes. 1% of every trade goes to the market’s bounty.</span>
        </li>
        <li>
          <strong>Propose</strong>
          <span>
            After the close, a registered juror proposes the outcome and posts a bond: 1% of the pool, between 10 and 1,000
            mUSDC on devnet.
          </span>
        </li>
        <li>
          <strong>Challenge</strong>
          <span>
            For a short window, any other registered juror can challenge with the same bond. If nobody does, the proposal
            settles the market and the proposer gets the bond back plus the bounty.
          </span>
        </li>
        <li>
          <strong>Jury vote</strong>
          <span>
            A challenged proposal goes to a vote. It needs a quorum and a strict majority; a tie or a missing quorum extends
            the vote, then the dispute can be ended.
          </span>
        </li>
        <li>
          <strong>Ruling</strong>
          <span>
            The side the jury backs gets its bond back, half of the other bond and the bounty. Majority jurors share the
            other half. The pm-AMM market is resolved in the same transaction.
          </span>
        </li>
      </ol>

      <h2>What the program enforces</h2>
      <ul>
        <li>
          <strong>One human, one juror seat.</strong> Registering takes a World ID proof; the same person can’t register a
          second wallet.
        </li>
        <li>
          <strong>No late sign-ups.</strong> Only jurors registered before a market’s trading closed can vote on it.
        </li>
        <li>
          <strong>No judging your own case.</strong> The proposer and the challenger can’t vote, and a juror whose wallet
          holds YES or NO in that market is refused.
        </li>
        <li>
          <strong>Stalls cost something.</strong> Ending a dispute without a decision keeps 20% of each bond for the bounty,
          and the next proposal needs at least double the bond.
        </li>
      </ul>

      <h2>Honest limits</h2>
      <ul>
        <li>
          <strong>Attester trust.</strong> World ID proofs are checked off-chain by the app server, which co-signs the
          registration. Each proof is published on-chain so it can be audited. The public demo simulates World ID.
        </li>
        <li>
          <strong>Best-effort conflict check.</strong> It reads the juror wallet’s own token accounts; a position held in
          another wallet is not seen.
        </li>
        <li>
          <strong>Small, public jury.</strong> Votes are visible while voting is open and jurors stake nothing yet.
          Commit–reveal votes and juror staking are next.
        </li>
        <li>
          <strong>Security budget.</strong> A liar risks one bond. With the 1,000 mUSDC cap and a 90% chance of being
          caught, lying only pays on positions above about 9,000 mUSDC. Verdict is built for the long tail of small,
          subjective markets.
        </li>
      </ul>

      <h2>Glossary</h2>
      <dl className="gloss">
        <dt>mUSDC</dt>
        <dd>The devnet test dollar used by pm-AMM markets. Not real money.</dd>
        <dt>Bond</dt>
        <dd>The deposit a proposer or challenger puts at risk. The wrong side loses it.</dd>
        <dt>Bounty</dt>
        <dd>A reward for whoever turns out to be right, funded by the creator and the market’s trading fees.</dd>
        <dt>Challenge window</dt>
        <dd>The time a proposal can be disputed before it stands.</dd>
        <dt>Quorum</dt>
        <dd>The minimum number of jury votes for a decision.</dd>
        <dt>Juror</dt>
        <dd>A wallet registered by a verified human. Jurors propose, challenge and vote.</dd>
        <dt>Blink</dt>
        <dd>A shareable link that lets people trade or act on a market from any app that supports Solana Actions.</dd>
      </dl>

      <p style={{ marginTop: 48 }}>
        <Link href="/" className="btn btn-primary btn-lg">
          See the markets
        </Link>
      </p>
    </div>
  );
}
