import Link from "next/link";
import { MarketsDocket } from "@/components/MarketsDocket";

export default function Home() {
  return (
    <div className="wrap">
      <section className="hero">
        <div>
          <h1 className="display">Prediction markets you can trust.</h1>
          <p className="hero-sub">
            Disputes are settled by a jury of verified humans — not by whoever runs the market.
          </p>
          <div className="hero-actions">
            <Link href="/create" className="btn btn-brass btn-lg">
              Create a market
            </Link>
            <Link href="/jury" className="btn btn-quiet btn-lg">
              Become a juror
            </Link>
          </div>
        </div>
        <ol className="procedure" aria-label="How a market is settled">
          <li>
            <strong>Trade</strong>
            <span>Buy YES or NO on the pm-AMM until the market closes.</span>
          </li>
          <li>
            <strong>Propose the outcome</strong>
            <span>Any registered juror can call it, backed by a bond that scales with the pool.</span>
          </li>
          <li>
            <strong>Challenge, or let it stand</strong>
            <span>No challenge in the window? The proposal settles the market.</span>
          </li>
          <li>
            <strong>A jury decides disputes</strong>
            <span>
              World ID–verified humans registered before trading closed vote, once a quorum is reached. A juror whose own
              wallet holds YES or NO in that market is barred on-chain (a best-effort check, not proof of no stake). The
              side the jury backs gets its bond back, half the losing bond and the bounty; majority jurors share the
              other half.
            </span>
          </li>
        </ol>
      </section>
      <MarketsDocket />
    </div>
  );
}
