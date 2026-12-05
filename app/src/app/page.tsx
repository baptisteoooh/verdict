import type { CSSProperties } from "react";
import Link from "next/link";
import { HeroActions } from "@/components/home/HeroActions";
import { HeroRibbons } from "@/components/home/HeroRibbons";
import { CountUp } from "@/components/home/CountUp";

/** Real-life questions no price feed can answer: what Verdict is for. */
const ASKS: [string, string][] = [
  ["Culture", "Did Notre-Dame de Paris reopen to the public in 2024?"],
  ["Sport", "Did the Paris 2024 Olympics open with a ceremony on the Seine?"],
  ["City", "Will the Eiffel Tower close for a day before Dec 31, 2026?"],
  ["Product", "Will the new app version ship before Friday?"],
];

const SHOWCASE = "/market/GW2QnCHLgYahZ4Y1zF867SgfrpocLDDBH7WWfhur2a7e";

export default function Home() {
  return (
    <div className="home">
      <section className="home-hero">
        <HeroRibbons className="home-ribbons" />
        <div className="wrap home-hero-copy">
          <h1 className="home-title">
            Prediction markets that settle <em>honestly.</em>
          </h1>
          <HeroActions />
        </div>
      </section>

      <div className="home-dots" aria-hidden="true" />
      <section className="home-band">
        <div className="wrap">
          <p className="home-statement reveal">
            On most prediction markets, pm-AMM included, whoever runs a market decides its outcome alone. Verdict turns that outcome into a claim anyone can
            challenge.
          </p>
        </div>
      </section>

      <section className="home-section home-tint">
        <div className="wrap home-split">
          <div className="reveal">
            <h2 className="home-h">Prices have oracles. Everything else needs people.</h2>
            <p className="home-lede">
              A price feed like Pyth can settle “Will SOL close above $200?”. It can’t tell whether a cathedral reopened or a
              ceremony took place on a river. <b>Pyth settles price questions. Verdict settles everything else.</b>
            </p>
          </div>
          <ul className="home-asks">
            {ASKS.map(([k, q]) => (
              <li key={q} className="reveal">
                <span>{k}</span>
                {q}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="home-section">
        <div className="wrap home-split">
          <h2 className="home-h reveal">How a market settles</h2>
          <ol className="home-steps">
            <li className="reveal">
              <span className="home-n">01</span>
              <strong>Trade</strong>
              <p>
                Anyone buys YES or NO until trading closes. <b>1%</b> of every trade funds the bounty.
              </p>
            </li>
            <li className="reveal">
              <span className="home-n">02</span>
              <strong>Propose</strong>
              <p>
                A registered juror proposes the outcome and posts a <b>bond</b>.
              </p>
            </li>
            <li className="reveal">
              <span className="home-n">03</span>
              <strong>Challenge</strong>
              <p>
                Another juror can challenge with the <b>same bond</b>. If nobody does, the proposal stands.
              </p>
            </li>
            <li className="reveal">
              <span className="home-n">04</span>
              <strong>Ruling</strong>
              <p>
                The jury votes. The side it backs gets its bond back, <b>half of the other one</b> and the bounty.
              </p>
            </li>
          </ol>
        </div>
      </section>

      <section className="home-section home-tint">
        <div className="wrap">
          <h2 className="home-h reveal">Small numbers, hard rules.</h2>
          <dl className="home-figs">
            <div className="reveal">
              <dt>1%</dt>
              <dd>of every trade (half of the 2% fee) goes to the market’s bounty.</dd>
            </div>
            <div className="reveal">
              <dt>
                <CountUp to={10} /> <small>mUSDC</small>
              </dt>
              <dd>Smallest bond. It grows with the pool (1%), up to 1,000 on devnet.</dd>
            </div>
            <div className="reveal">
              <dt>
                1 <small>seat</small>
              </dt>
              <dd>per verified human. World ID blocks a second wallet (simulated in the browser demo).</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="home-section">
        <div className="wrap home-split">
          <div className="reveal">
            <h2 className="home-h">Being wrong costs a bond.</h2>
            <p className="home-lede">
              A real dispute on devnet: <Link href={SHOWCASE}>“Did the Solana Perps &amp; Prediction hackathon open on Dec 1?”</Link>{" "}
              Proposed No, challenged, overturned by the jury 2–0.
            </p>
          </div>
          <ul className="home-ledger">
            <li className="reveal is-gain">
              <span className="home-amt">
                +<CountUp to={10} /> <small>mUSDC</small>
              </span>
              <p>The challenger won half the wrong bond and the bounty, and got their own bond back.</p>
              <span className="home-bar" style={{ "--w": "100%" } as CSSProperties}>
                <i />
              </span>
            </li>
            <li className="reveal is-gain">
              <span className="home-amt">
                +<CountUp to={2.5} decimals={2} /> <small>mUSDC each</small>
              </span>
              <p>The two jurors in the majority share the other half.</p>
              <span className="home-bar" style={{ "--w": "25%" } as CSSProperties}>
                <i />
              </span>
            </li>
            <li className="reveal is-loss">
              <span className="home-amt">
                −<CountUp to={10} /> <small>mUSDC</small>
              </span>
              <p>The proposer was wrong and lost the bond.</p>
              <span className="home-bar" style={{ "--w": "100%" } as CSSProperties}>
                <i />
              </span>
            </li>
          </ul>
        </div>
      </section>

      <section className="home-section home-rule">
        <div className="wrap">
          <h2 className="home-h reveal">Who sits on the jury</h2>
          <ul className="home-facts">
            <li className="reveal">
              <strong>One human, one seat.</strong>
              <p>Registering takes a World ID proof.</p>
            </li>
            <li className="reveal">
              <strong>No judging your own case.</strong>
              <p>A juror with more than a small stake in the market can’t vote on it.</p>
            </li>
            <li className="reveal">
              <strong>No late sign-ups.</strong>
              <p>Only jurors registered before trading closed can vote.</p>
            </li>
          </ul>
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
