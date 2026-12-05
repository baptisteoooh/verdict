"use client";
import { useMemo, type CSSProperties } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { useBalances, useMarket } from "@/hooks/useVerdict";
import { useNow } from "@/hooks/useClock";
import { phaseOf, sideLabel, type Phase } from "@/lib/phase";
import { RulingRecord } from "@/components/market/Ruling";
import BN from "bn.js";
import { fmtAmount, fmtBondRule, fmtDate, fmtDuration, fmtUsdc, shortAddr } from "@/lib/format";
import { FALLBACK_AFTER_ABORTS, bondDoubled, proposalBond, totalVotes, type MetaView } from "@/lib/verdict";
import { explorerAccount } from "@/lib/constants";
import { whoIs } from "@/lib/demo/personas";
import { describeError } from "@/lib/errors";
import { Skeleton } from "@/components/ui";
import { Timeline } from "@/components/market/Timeline";
import { TradePanel } from "@/components/market/TradePanel";
import { ResolutionPanel } from "@/components/market/ResolutionPanel";
import { BountyPanel } from "@/components/market/BountyPanel";
import { ShareBlink } from "@/components/market/ShareBlink";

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
  const vault = data?.vault ?? null;
  const fees = data?.fees ?? null;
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
  if (error && !data)
    return <NotFound title="Couldn’t load this market" text={`${describeError(error)} It refreshes on its own; you can also reload the page.`} />;
  if (!meta) return <NotFound text="No Verdict market exists at this address. It may be a pm-AMM market created elsewhere." />;

  const phase = phaseOf(meta, now);
  const yesBal = Number(balances?.tokens[meta.yesMint.toBase58()] ?? BigInt(0)) / 1e6;
  const noBal = Number(balances?.tokens[meta.noMint.toBase58()] ?? BigInt(0)) / 1e6;
  const priced = pm && (pm.hasLiquidity || pm.resolved);
  const bond = meta.status === "open" ? (vault ? proposalBond(meta, vault) : null) : meta.bondAmount;

  const resolved = meta.status === "resolved";
  const acting = phase !== "trading" && !resolved;
  const bounty = resolved ? meta.bounty : meta.bounty.add(fees ?? new BN(0));

  const rules = (
    <section className="panel">
      <h2 className="panel-title">Rules{acting ? ": read them before you act" : ""}</h2>
      <p className="rules">{meta.rules || "No rules were given. Jurors will judge by the question alone."}</p>
    </section>
  );

  const details = (
    <details className="more">
      <summary>Market details</summary>
      <dl className="kv" style={{ paddingBottom: 18 }}>
        <dt>Trading closes</dt>
        <dd>{fmtDate(meta.endTs)}</dd>
        <dt>{meta.status === "open" ? "Bond to propose (now)" : "Bond posted per side"}</dt>
        <dd className="num">
          {bond ? `${fmtUsdc(bond)} mUSDC` : "…"}
          <div className="small faint">
            {fmtBondRule(meta)}
            {bondDoubled(meta) && ", at least double the bond of the aborted dispute"}
          </div>
        </dd>
        <dt>Case number</dt>
        <dd>{meta.marketId.toString(16).slice(-6).toUpperCase()}</dd>
        <dt>Dispute round</dt>
        <dd className="num">
          {meta.round + 1}
          {meta.status === "disputed" && (
            <span className="faint">
              {" "}
              · {totalVotes(meta)}/{meta.minVotes} votes · {meta.extensions}/{meta.maxExtensions} extensions
            </span>
          )}
        </dd>
        <dt>Jury quorum</dt>
        <dd className="num">
          {meta.minVotes} votes, up to {meta.maxExtensions} extension{meta.maxExtensions === 1 ? "" : "s"}
        </dd>
        <dt>Challenge window</dt>
        <dd className="num">
          {fmtDuration(meta.livenessSecs)}
          <span className="faint"> · short for the devnet demo; a live market would allow days</span>
        </dd>
        <dt>Jury vote</dt>
        <dd className="num">{fmtDuration(meta.voteSecs)}</dd>
        <dt>Jurors</dt>
        <dd>{meta.verifiedJurorsOnly ? "Real World ID only" : "Any registered juror, demo jurors included"}</dd>
        {meta.fallback && (
          <>
            <dt>If no jury decides twice</dt>
            <dd>Settles {sideLabel(meta.fallback)}, the creator’s default</dd>
          </>
        )}
        <dt>Created by</dt>
        <dd>
          <a href={explorerAccount(meta.creator.toBase58())} target="_blank" rel="noreferrer">
            {whoIs(meta.creator)}
          </a>
        </dd>
        <dt>pm-AMM market</dt>
        <dd>
          <a href={explorerAccount(meta.pmMarket.toBase58())} target="_blank" rel="noreferrer">
            {shortAddr(meta.pmMarket.toBase58())}
          </a>
        </dd>
        <dt>Verdict record</dt>
        <dd>
          <a href={explorerAccount(meta.address.toBase58())} target="_blank" rel="noreferrer">
            {shortAddr(meta.address.toBase58())}
          </a>
        </dd>
      </dl>
    </details>
  );

  const position = publicKey && (yesBal > 0 || noBal > 0) && (
    <section className="mk-position">
      <h2 className="panel-title">Your position</h2>
      <dl className="kv">
          <dt className="side-yes">YES tokens</dt>
          <dd className="num">
            {fmtAmount(yesBal)}
            {priced && !resolved && <span className="faint"> ≈ {fmtAmount(yesBal * pm!.yesPrice)} mUSDC</span>}
          </dd>
          <dt className="side-no">NO tokens</dt>
          <dd className="num">
            {fmtAmount(noBal)}
            {priced && !resolved && <span className="faint"> ≈ {fmtAmount(noBal * (1 - pm!.yesPrice))} mUSDC</span>}
          </dd>
        </dl>
    </section>
  );

  return (
    <div className="wrap mk">
      <title>{meta.question}</title>
      <Link href="/markets" className="mk-back">
        <span aria-hidden="true">←</span> All markets
      </Link>

      <header className="mk-head">
        <p className="mk-status">
          <StatusLine meta={meta} phase={phase} now={now} />
        </p>
        <h1>{meta.question}</h1>
        <dl className="mk-stats">
          {resolved ? (
            <div>
              <dt>Outcome</dt>
              <dd className={`side-${meta.finalOutcome}`}>{sideLabel(meta.finalOutcome)}</dd>
            </div>
          ) : (
            <div>
              <dt>{phase === "trading" ? "Chance of Yes" : "Last price of Yes"}</dt>
              <dd>{priced ? `${Math.round(pm!.yesPrice * 100)}%` : "—"}</dd>
            </div>
          )}
          <div>
            <dt>Bounty</dt>
            <dd>
              {fmtUsdc(bounty)} <small>mUSDC</small>
            </dd>
          </div>
          <div>
            <dt>{phase === "trading" ? "Trading closes" : "Trading closed"}</dt>
            <dd>{fmtDate(meta.endTs)}</dd>
          </div>
        </dl>
        {!resolved && priced && (
          <div className="mk-odds">
            <div className="odds-bar is-lg" style={{ "--p": `${(pm!.yesPrice * 100).toFixed(1)}%` } as CSSProperties}>
              <i />
            </div>
            <div className="mk-odds-labels">
              <span className="side-yes">Yes {Math.round(pm!.yesPrice * 100)}%</span>
              <span className="side-no">No {100 - Math.round(pm!.yesPrice * 100)}%</span>
            </div>
          </div>
        )}
      </header>

      {/* The action is the page: trading while it is open, then whatever the resolution needs;
          the rail beside it shows where the market stands. */}
      <div className="mk-stage">
        <section className={`mk-action${pm && phase === "trading" ? " is-trade" : ""}`} aria-label="What you can do">
          {pm && phase === "trading" ? (
            <TradePanel meta={meta} pm={pm} balances={balances} trading={!pm.resolved} />
          ) : (
            <ResolutionPanel meta={meta} pm={pm} balances={balances} vault={vault} fees={fees} />
          )}
          {position}
        </section>
        <aside className="mk-rail">
          <h2 className="mk-rail-title">Where it stands</h2>
          <p className="rail-now">
            <StatusLine meta={meta} phase={phase} now={now} />
          </p>
          <Timeline meta={meta} pm={pm} bond={bond ? fmtUsdc(bond, 0) : null} layout="rail" />
          {!resolved && (
            <div className="mk-share">
              <ShareBlink pmMarket={meta.pmMarket.toBase58()} />
            </div>
          )}
        </aside>
      </div>

      <div className="mk-more">
        {resolved && (
          <section className="panel" aria-label="Ruling">
            <h2 className="panel-title">How it was decided</h2>
            <RulingRecord meta={meta} />
          </section>
        )}
        {rules}
        {!resolved && (
          <details className="more">
            <summary>
              Bounty: {fmtUsdc(bounty)} mUSDC
            </summary>
            <BountyPanel meta={meta} fees={fees} balances={balances} compact />
          </details>
        )}
        {details}
      </div>
    </div>
  );
}

/** One plain line under the title: where the market is and what happens next. */
function StatusLine({ meta: m, phase, now }: { meta: MetaView; phase: Phase; now: number }) {
  const left = (t: number) => fmtDuration(t - now);
  switch (phase) {
    case "trading":
      return <>Trading · closes in {left(m.endTs)}</>;
    case "awaiting":
      return <>Trading closed · waiting for a juror to propose the answer</>;
    case "challenge":
      return (
        <>
          {whoIs(m.proposer)} says {sideLabel(m.proposedOutcome)} · {left(m.proposalTs + m.livenessSecs)} left to challenge
        </>
      );
    case "voting":
      return <>Challenged · the jury votes for {left(m.disputeEndTs)} more</>;
    case "finalizable":
      return <>Decided · anyone can settle it now</>;
    case "extendable":
      return <>No decision yet · anyone can extend the vote</>;
    case "abortable":
      return <>Stalled · anyone can end this dispute</>;
    case "fallback":
      return <>No jury decision twice · anyone can settle it to the default answer</>;
    default:
      return (
        <>
          Resolved {sideLabel(m.finalOutcome)} ·{" "}
          {m.disputed ? "by jury vote" : m.round >= FALLBACK_AFTER_ABORTS ? "creator’s default answer" : "unchallenged"} ·{" "}
          {fmtDate(m.resolvedTs)}
        </>
      );
  }
}

function NotFound({ text, title = "Market not found" }: { text: string; title?: string }) {
  return (
    <div className="wrap">
      <div className="empty" style={{ paddingTop: 64 }}>
        <strong>{title}</strong>
        {text} <Link href="/markets">Back to markets</Link>
      </div>
    </div>
  );
}
