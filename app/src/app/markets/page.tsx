import type { Metadata } from "next";
import { MarketsDocket } from "@/components/MarketsDocket";

export const metadata: Metadata = { title: "Markets" };

export default function Markets() {
  return (
    <div className="wrap">
      <header className="page-head">
        <h1 className="page-title">Markets</h1>
        <p className="lede">
          Questions you can bet on with test dollars. When trading closes, someone states the outcome, anyone can
          challenge it, and a jury of verified people decides.
        </p>
      </header>
      <MarketsDocket />
    </div>
  );
}
