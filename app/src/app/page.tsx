import Link from "next/link";
import { MarketsDocket } from "@/components/MarketsDocket";

export default function Home() {
  return (
    <div className="wrap">
      <section className="hero">
        <div>
          <h1 className="display">Prediction markets you can trust.</h1>
          <p className="hero-sub">
            Disputes are settled by verified humans with no stake in the outcome — not by whoever runs the market.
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
            <span>Anyone can call it, backed by a bond in mUSDC.</span>
          </li>
          <li>
            <strong>Challenge, or let it stand</strong>
            <span>No challenge in the window? The proposal settles the market.</span>
          </li>
          <li>
            <strong>A jury decides disputes</strong>
            <span>
              World ID–verified humans vote. Anyone holding YES or NO in that market is barred on-chain. The majority
              side wins the bonds.
            </span>
          </li>
        </ol>
      </section>
      <MarketsDocket />
    </div>
  );
}
