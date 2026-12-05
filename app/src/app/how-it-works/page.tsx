import type { Metadata } from "next";
import { HeroActions } from "@/components/home/HeroActions";

export const metadata: Metadata = { title: "How it works" };

/* Same visual language as the lower half of the home page: a dark slanted band,
   numbered steps under hairlines, a tinted section, scroll reveals. */
export default function HowItWorks() {
  return (
    <div className="home hiw">
      <header className="wrap hiw-head">
        <h1 className="page-title">How Verdict settles a market</h1>
      </header>

      <div className="home-dots" aria-hidden="true" />
      <section className="home-band">
        <div className="wrap hiw-band">
          <p className="hiw-lead reveal">PREDICT’s pm-AMM lets a single authority pick the winning outcome:</p>
          <blockquote className="home-statement reveal">
            “There is no oracle, timelock or dispute process yet.”
          </blockquote>
          <p className="hiw-band-note reveal">
            Verdict becomes that authority for every market it creates, through one program address per market, so the
            outcome can only be settled through the process below. Nobody, not even the market’s creator, can resolve it
            another way.
          </p>
        </div>
      </section>

      <section className="home-section">
        <div className="wrap home-split">
          <h2 className="home-h reveal">The process</h2>
          <ol className="home-steps hiw-steps">
            <li className="reveal">
              <span className="home-n">01</span>
              <strong>Trade</strong>
              <p>
                Anyone buys YES or NO on the pm-AMM until trading closes. <b>1%</b> of every trade (half of the 2% fee) goes to the market’s
                bounty.
              </p>
            </li>
            <li className="reveal">
              <span className="home-n">02</span>
              <strong>Propose</strong>
              <p>
                After the close, a registered juror proposes the outcome and posts a <b>bond</b>: 1% of the pool,
                between 10 and 1,000 mUSDC on devnet.
              </p>
            </li>
            <li className="reveal">
              <span className="home-n">03</span>
              <strong>Challenge</strong>
              <p>
                For a short window, any other registered juror can challenge with the <b>same bond</b>. If nobody does,
                the proposal settles the market and the proposer gets the bond back plus the bounty.
              </p>
            </li>
            <li className="reveal">
              <span className="home-n">04</span>
              <strong>Jury vote</strong>
              <p>
                A challenged proposal goes to a vote. It needs a quorum and a strict majority; a tie or a missing quorum
                extends the vote, then the dispute can be ended.
              </p>
            </li>
            <li className="reveal hiw-step-last">
              <span className="home-n">05</span>
              <strong>Ruling</strong>
              <p>
                The side the jury backs gets its bond back, <b>half of the other bond</b> and the bounty. Majority
                jurors share the other half. The pm-AMM market is resolved in the same transaction.
              </p>
            </li>
          </ol>
        </div>
      </section>

      <section className="home-section home-tint">
        <div className="wrap">
          <h2 className="home-h reveal">What the program enforces</h2>
          <ul className="home-facts hiw-facts">
            <li className="reveal">
              <strong>One human, one juror seat.</strong>
              <p>Registering takes a World ID proof; the same person can’t register a second wallet.</p>
            </li>
            <li className="reveal">
              <strong>No late sign-ups.</strong>
              <p>Only jurors registered before a market’s trading closed can vote on it.</p>
            </li>
            <li className="reveal">
              <strong>No judging your own case.</strong>
              <p>
                The proposer and the challenger can’t vote, and a juror whose wallet holds YES or NO in that market is
                refused.
              </p>
            </li>
            <li className="reveal">
              <strong>Stalls cost something.</strong>
              <p>
                Ending a dispute without a decision burns 20% of each bond. Neither party can make the next proposal,
                and it needs at least double the bond.
              </p>
            </li>
            <li className="reveal">
              <strong>No market stays stuck.</strong>
              <p>
                The creator picks a default answer up front. If two disputes in a row end without a jury decision,
                anyone can settle the market to it.
              </p>
            </li>
          </ul>
        </div>
      </section>

      <section className="home-section">
        <div className="wrap home-split">
          <h2 className="home-h reveal">Honest limits</h2>
          <ul className="home-facts hiw-limits">
            <li className="reveal">
              <strong>Attester trust.</strong>
              <p>
                World ID proofs are checked off-chain by the app server, which co-signs the registration. Each proof is
                published on-chain so it can be audited, and changing the attester takes two days’ public notice. The
                public demo simulates World ID; jurors registered that way are marked as demo jurors on-chain, and a
                market can require real World ID jurors only.
              </p>
            </li>
            <li className="reveal">
              <strong>Best-effort conflict check.</strong>
              <p>
                It reads the juror wallet’s own token accounts; a position held in another wallet is not seen.
              </p>
            </li>
            <li className="reveal">
              <strong>Small, public jury.</strong>
              <p>
                Votes are visible while voting is open and jurors stake nothing yet. Commit–reveal votes and juror
                staking are next.
              </p>
            </li>
          </ul>
        </div>
      </section>

      <section className="home-section home-tint">
        <div className="wrap home-split">
          <h2 className="home-h reveal">Glossary</h2>
          <dl className="hiw-gloss">
            <div className="reveal">
              <dt>mUSDC</dt>
              <dd>The devnet test dollar used by pm-AMM markets. Not real money.</dd>
            </div>
            <div className="reveal">
              <dt>Bond</dt>
              <dd>The deposit a proposer or challenger puts at risk. The wrong side loses it.</dd>
            </div>
            <div className="reveal">
              <dt>Bounty</dt>
              <dd>A reward for whoever turns out to be right, funded by the creator and the market’s trading fees.</dd>
            </div>
            <div className="reveal">
              <dt>Challenge window</dt>
              <dd>The time a proposal can be disputed before it stands.</dd>
            </div>
            <div className="reveal">
              <dt>Quorum</dt>
              <dd>The minimum number of jury votes for a decision.</dd>
            </div>
            <div className="reveal">
              <dt>Juror</dt>
              <dd>A wallet registered by a verified human. Jurors propose, challenge and vote.</dd>
            </div>
            <div className="reveal">
              <dt>Blink</dt>
              <dd>
                A shareable link that lets people trade or act on a market from any app that supports Solana Actions.
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="home-section home-end">
        <div className="wrap">
          <p className="home-statement reveal">Play every role in your browser, with test money. Nothing to install.</p>
          <HeroActions />
        </div>
      </section>
    </div>
  );
}
