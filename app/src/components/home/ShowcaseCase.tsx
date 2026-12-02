"use client";
import Link from "next/link";
import { useMemo } from "react";
import BN from "bn.js";
import { PublicKey } from "@solana/web3.js";
import { useMarket } from "@/hooks/useVerdict";
import { explorerAccount } from "@/lib/constants";
import type { MetaView } from "@/lib/verdict";
import { RulingRecord } from "@/components/market/Ruling";
import { Skeleton } from "@/components/ui";

const DEFAULT_CASE = "GW2QnCHLgYahZ4Y1zF867SgfrpocLDDBH7WWfhur2a7e";
/** A real dispute settled by the jury on devnet, read live from the chain. */
const SHOWCASE = process.env.NEXT_PUBLIC_SHOWCASE_MARKET ?? DEFAULT_CASE;

/**
 * The default case as it was settled on devnet, shown at first paint and whenever the RPC
 * is slow or down. The live account replaces it as soon as it loads.
 */
const SNAPSHOT = {
  address: new PublicKey("9KArNFxVvm2iB8Ci9M1sbX84E9g7rpqUpLuZVBpQnTFi"),
  pmMarket: new PublicKey(DEFAULT_CASE),
  marketId: new BN("637f14", 16),
  question: "Did the Solana Perps & Prediction hackathon open on Dec 1?",
  status: "resolved",
  disputed: true,
  proposedOutcome: "no",
  finalOutcome: "yes",
  proposer: new PublicKey("JAijzaEPwSzHiEvjo7QaUMWDzzxSrtbJrGLo3e1MfRoU"),
  challenger: new PublicKey("Bkw7sdfLSrFreLCJTbqACTVVkxr94rhb9jgbBC4y7CgP"),
  bondAmount: new BN(10_000_000),
  bounty: new BN(5_000_000),
  jurorPool: new BN(5_000_000),
  votesYes: 2,
  votesNo: 0,
  majorityVotes: 2,
  resolvedTs: 1796235613,
} as unknown as MetaView;

export function ShowcaseCase() {
  const key = useMemo(() => {
    try {
      return new PublicKey(SHOWCASE);
    } catch {
      return null;
    }
  }, []);
  const { data } = useMarket(key, 60_000);
  const live = data?.meta?.status === "resolved" ? data.meta : null;
  const meta = live ?? (SHOWCASE === DEFAULT_CASE ? SNAPSHOT : null);

  if (!key || (data && !live && SHOWCASE !== DEFAULT_CASE)) return null;
  if (!meta)
    return (
      <div className="casefile" aria-busy="true">
        <Skeleton h={26} />
        <div style={{ height: 24 }} />
        <Skeleton h={64} />
        <div style={{ height: 14 }} />
        <Skeleton h={80} />
      </div>
    );

  const caseNo = meta.marketId.toString(16).slice(-6).toUpperCase();
  const href = `/market/${meta.pmMarket.toBase58()}`;
  return (
    <article className="casefile" aria-label="A dispute settled by the jury on devnet">
      <h2 className="casefile-q">
        <Link href={href}>{meta.question}</Link>
      </h2>
      <RulingRecord meta={meta} />
      <div className="casefile-foot">
        <Link href={href}>Open the case file →</Link>
        <span>
          Settled on devnet · <span className="mono">Case {caseNo}</span> ·{" "}
          <a href={explorerAccount(meta.address.toBase58())} target="_blank" rel="noreferrer">
            On-chain record
          </a>
        </span>
      </div>
    </article>
  );
}
