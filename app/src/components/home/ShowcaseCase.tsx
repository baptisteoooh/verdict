"use client";
import Link from "next/link";
import { useMemo } from "react";
import { PublicKey } from "@solana/web3.js";
import { useMarket } from "@/hooks/useVerdict";
import { explorerAccount } from "@/lib/constants";
import { RulingRecord } from "@/components/market/Ruling";
import { Skeleton } from "@/components/ui";

/** A real dispute settled by the jury on devnet, read live from the chain. */
const SHOWCASE = process.env.NEXT_PUBLIC_SHOWCASE_MARKET ?? "ELoPWAoMk5hZbiMnqdyEfVrYgZyzXqL3hg69hvkTsMe6";

export function ShowcaseCase() {
  const key = useMemo(() => {
    try {
      return new PublicKey(SHOWCASE);
    } catch {
      return null;
    }
  }, []);
  const { data, error } = useMarket(key, 60_000);
  const meta = data?.meta;

  if (!key || (error && !data) || (data && (!meta || meta.status !== "resolved"))) return null;
  if (!meta)
    return (
      <div className="casefile" aria-busy="true">
        <Skeleton w="40%" />
        <div style={{ height: 16 }} />
        <Skeleton h={26} />
        <div style={{ height: 24 }} />
        <Skeleton h={64} />
        <div style={{ height: 14 }} />
        <Skeleton h={80} />
      </div>
    );

  const caseNo = meta.marketId.toString(16).slice(-6).toUpperCase();
  return (
    <article className="casefile" aria-label="A dispute settled by the jury">
      <div className="casefile-head">
        <span>A real dispute, settled on devnet</span>
        <span className="mono">Case {caseNo}</span>
      </div>
      <h2 className="casefile-q">
        <Link href={`/market/${meta.pmMarket.toBase58()}`}>{meta.question}</Link>
      </h2>
      <RulingRecord meta={meta} />
      <div className="casefile-foot">
        <Link href={`/market/${meta.pmMarket.toBase58()}`}>Open the case file →</Link>
        <a href={explorerAccount(meta.address.toBase58())} target="_blank" rel="noreferrer">
          On-chain record
        </a>
      </div>
    </article>
  );
}
