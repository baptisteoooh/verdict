"use client";
import { useMemo } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { useBalances, useMarket } from "@/hooks/useVerdict";
import { useNow } from "@/hooks/useClock";
import { phaseOf } from "@/lib/phase";
import { fmtAmount, fmtCents, fmtDate, fmtUsdc, shortAddr } from "@/lib/format";
import { explorerAccount } from "@/lib/constants";
import { whoIs } from "@/lib/demo/personas";
import { describeError } from "@/lib/errors";
import { Skeleton, StatusBadge } from "@/components/ui";
import { Timeline } from "@/components/market/Timeline";
import { TradePanel } from "@/components/market/TradePanel";
import { ResolutionPanel } from "@/components/market/ResolutionPanel";

function parseKey(v: unknown): PublicKey | null {
  try {
    return typeof v === "string" ? new PublicKey(v) : null;
  } catch {
    return null;
  }
}

export default function MarketPage() {
  const params = useParams<{ pmMarket: string }>();
  const key = useMemo(() => parseKey(params.pmMarket), [params.pmMarket]);
  const { data: raw, error, loading } = useMarket(key);
  // Ignore a previous market's data while navigating between markets.
  const data = raw && key && raw.pm && !raw.pm.address.equals(key) ? undefined : raw;
  const { publicKey } = useWallet();
  const meta = data?.meta ?? null;
  const pm = data?.pm ?? null;
  const mints = useMemo(() => (meta ? [meta.yesMint, meta.noMint] : []), [meta]);
  const { data: balances } = useBalances(publicKey, mints, 8000);
  const now = useNow();

  if (!key) return <NotFound text="That isn’t a valid market address." />;
  if (loading && !data)
    return (
      <div className="wrap" style={{ paddingTop: 40 }}>
        <Skeleton w="40%" />
        <div style={{ height: 14 }} />
        <Skeleton w="80%" h={40} />
      </div>
    );
  if (error && !data) return <NotFound text={describeError(error)} />;
  if (!meta) return <NotFound text="No Verdict market exists at this address. It may be a pm-AMM market created elsewhere." />;

  const phase = phaseOf(meta, now);
  const yesBal = Number(balances?.tokens[meta.yesMint.toBase58()] ?? BigInt(0)) / 1e6;
  const noBal = Number(balances?.tokens[meta.noMint.toBase58()] ?? BigInt(0)) / 1e6;
  const priced = pm && (pm.hasLiquidity || pm.resolved);

  return (
    <div className="wrap">
      <div className="market-head">
        <div>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <StatusBadge meta={meta} />
            <span className="small faint num">Case {meta.marketId.toString(16).slice(-6).toUpperCase()}</span>
          </div>
          <h1>{meta.question}</h1>
        </div>
        <div className="big-price">
          <span className={`num${priced ? "" : " dim"}`}>{priced ? fmtCents(pm!.yesPrice) : "—"}</span>
          <div className="lbl">{priced ? "chance of Yes, by price" : "No liquidity yet"}</div>
        </div>
      </div>

      <section className="panel" aria-label="Resolution timeline" style={{ marginBottom: 24 }}>
        <Timeline meta={meta} pm={pm} />
      </section>

      <div className="market-grid">
        <div>
          <section className="panel">
            <h2 className="panel-title">Resolution rules</h2>
            <p className="rules">{meta.rules || "No rules were given. Jurors will judge by the question alone."}</p>
            <dl className="kv" style={{ marginTop: 18 }}>
              <dt>Trading closes</dt>
              <dd>{fmtDate(meta.endTs)}</dd>
              <dt>Bond to propose or challenge</dt>
              <dd className="num">{fmtUsdc(meta.bondAmount, 0)} mUSDC</dd>
              <dt>Challenge window</dt>
              <dd className="num">{Math.round(meta.livenessSecs / 60)} min</dd>
              <dt>Jury vote</dt>
              <dd className="num">{Math.round(meta.voteSecs / 60)} min</dd>
              <dt>Created by</dt>
              <dd>
                <a href={explorerAccount(meta.creator.toBase58())} target="_blank" rel="noreferrer" className="num">
                  {whoIs(meta.creator)}
                </a>
              </dd>
              <dt>pm-AMM market</dt>
              <dd>
                <a href={explorerAccount(meta.pmMarket.toBase58())} target="_blank" rel="noreferrer" className="num">
                  {shortAddr(meta.pmMarket.toBase58())}
                </a>
              </dd>
            </dl>
          </section>
          <ResolutionPanel meta={meta} pm={pm} balances={balances} />
        </div>

        <div>
          {pm && <TradePanel meta={meta} pm={pm} balances={balances} trading={phase === "trading" && !pm.resolved} />}
          {publicKey && (
            <section className="panel">
              <h2 className="panel-title">Your position</h2>
              {yesBal === 0 && noBal === 0 ? (
                <p className="muted small" style={{ margin: 0 }}>
                  {meta.proposer.equals(publicKey) || meta.challenger.equals(publicKey)
                    ? "You hold no YES or NO tokens here."
                    : "You hold no YES or NO tokens here — which also means you can sit on this market’s jury."}
                </p>
              ) : (
                <dl className="kv">
                  <dt style={{ color: "var(--yes)" }}>YES tokens</dt>
                  <dd className="num">
                    {fmtAmount(yesBal)}
                    {priced && <span className="faint"> ≈ {fmtAmount(yesBal * pm!.yesPrice)} mUSDC</span>}
                  </dd>
                  <dt style={{ color: "var(--no)" }}>NO tokens</dt>
                  <dd className="num">
                    {fmtAmount(noBal)}
                    {priced && <span className="faint"> ≈ {fmtAmount(noBal * (1 - pm!.yesPrice))} mUSDC</span>}
                  </dd>
                </dl>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function NotFound({ text }: { text: string }) {
  return (
    <div className="wrap">
      <div className="empty" style={{ paddingTop: 64 }}>
        <strong>Market not found</strong>
        {text} <Link href="/">Back to markets</Link>
      </div>
    </div>
  );
}
