import { MarketsDocket } from "@/components/MarketsDocket";
import { HeroActions } from "@/components/home/HeroActions";
import { ShowcaseCase } from "@/components/home/ShowcaseCase";

export default function Home() {
  return (
    <div className="wrap">
      <section className="hero">
        <div>
          <h1 className="display">
            Prediction markets
            <br />
            that settle <em>honestly.</em>
          </h1>
          <p className="hero-sub">
            On pm-AMM, whoever runs a market decides its outcome alone. With Verdict, the outcome is a bonded claim that any
            verified juror can challenge, and disputes go to a jury of World ID–verified humans.
          </p>
          <HeroActions />
        </div>
        <ShowcaseCase />
      </section>

      <ol className="steps" aria-label="How a market is settled">
        <li>
          <strong>Trade YES or NO</strong>
          <span>Trading runs on the PREDICT pm-AMM until the market closes.</span>
        </li>
        <li>
          <strong>Propose with a bond</strong>
          <span>A verified juror claims what happened. Unchallenged, it settles and they earn the bounty.</span>
        </li>
        <li>
          <strong>Challenge with the same bond</strong>
          <span>Anyone verified who thinks the claim is wrong sends it to the jury.</span>
        </li>
        <li>
          <strong>A human jury decides</strong>
          <span>One person, one seat. Holding YES or NO in your juror wallet bars you from voting. The wrong side loses its bond.</span>
        </li>
      </ol>

      <MarketsDocket />
    </div>
  );
}
