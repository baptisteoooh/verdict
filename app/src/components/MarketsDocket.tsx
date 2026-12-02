"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useMarkets } from "@/hooks/useVerdict";
import { useNow } from "@/hooks/useClock";
import { needsAction, phaseOf, phaseRank, type Phase } from "@/lib/phase";
import { PhaseClock, PriceMeter, Skeleton, StatusBadge } from "./ui";
import { fmtUsdc } from "@/lib/format";
import { describeError } from "@/lib/errors";
import { isListed } from "@/lib/listing";

type Filter = "action" | "trading" | "resolved" | "all";
const FILTERS: { id: Filter; label: string; match: (p: Phase) => boolean }[] = [
  { id: "action", label: "Needs action", match: needsAction },
  { id: "trading", label: "Trading", match: (p) => p === "trading" },
  { id: "resolved", label: "Resolved", match: (p) => p === "resolved" },
  { id: "all", label: "All", match: () => true },
];

export function MarketsDocket() {
  const { data: all, error, loading } = useMarkets();
  const data = useMemo(() => all?.filter((r) => isListed(r.meta)), [all]);
  const now = useNow();
  const [picked, setPicked] = useState<Filter | null>(null);
  const counts = useMemo(() => {
    const c: Record<Filter, number> = { action: 0, trading: 0, resolved: 0, all: 0 };
    (data ?? []).forEach((r) => {
      const p = phaseOf(r.meta, now);
      FILTERS.forEach((f) => f.match(p) && c[f.id]++);
    });
    return c;
  }, [data, now]);
  const filter: Filter = picked ?? "all";
  const setFilter = setPicked;

  const rows = useMemo(() => {
    if (!data) return [];
    const match = FILTERS.find((f) => f.id === filter)!.match;
    return data
      .map((r) => ({ ...r, phase: phaseOf(r.meta, now) }))
      .filter((r) => match(r.phase))
      .sort((a, b) => {
        const d = phaseRank(a.phase) - phaseRank(b.phase);
        if (d) return d;
        if (a.phase === "resolved") {
          // Jury-settled cases first: they show the whole process.
          if (a.meta.disputed !== b.meta.disputed) return a.meta.disputed ? -1 : 1;
          return b.meta.resolvedTs - a.meta.resolvedTs;
        }
        return a.meta.endTs - b.meta.endTs;
      });
  }, [data, filter, now]);

  return (
    <section aria-labelledby="docket-title" id="markets" style={{ scrollMarginTop: 80 }}>
      <div className="docket-head">
        <h2 id="docket-title" className="section-title">
          Markets
        </h2>
        <div className="filters" role="group" aria-label="Filter markets">
          {FILTERS.map((f) => (
            <button key={f.id} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}
              {data && <span className="n">{counts[f.id]}</span>}
            </button>
          ))}
        </div>
      </div>

      {loading && !data && (
        <div className="docket">
          {[0, 1, 2].map((i) => (
            <div key={i} className="case-row">
              <Skeleton w={60} />
              <Skeleton />
              <Skeleton />
              <Skeleton w={100} />
            </div>
          ))}
        </div>
      )}

      {error != null && !data && (
        <div className="empty">
          <strong>Couldn’t load markets</strong>
          {describeError(error)}
        </div>
      )}

      {data && rows.length === 0 && (
        <div className="empty">
          <strong>{filter === "action" ? "Nothing needs action right now" : "Nothing here yet"}</strong>
          Create one in under a minute — the 6-minute demo preset walks through the whole resolution flow.{" "}
          <Link href="/create">Create a market</Link>
        </div>
      )}

      {rows.length > 0 && (
        <ul className="docket">
          {rows.map(({ meta, pm }) => (
            <li key={meta.address.toBase58()}>
              <Link href={`/market/${meta.pmMarket.toBase58()}`} className="case-row">
                <span className="case-no">{meta.marketId.toString(16).slice(-6).toUpperCase()}</span>
                <div>
                  <div className="case-q">{meta.question}</div>
                  <div className="case-meta">
                    <StatusBadge meta={meta} />
                    {meta.status === "disputed" && (
                      <span>
                        Jury: <span className="num">{meta.votesYes}</span> Yes, <span className="num">{meta.votesNo}</span> No
                      </span>
                    )}
                    {pm && !pm.hasLiquidity && meta.status === "open" && <span>No liquidity yet</span>}
                    {meta.status === "open" && meta.round > 0 && <span>Dispute aborted, reopened (round {meta.round + 1})</span>}
                    {meta.status !== "open" && meta.status !== "resolved" && (
                      <span>Bond {fmtUsdc(meta.bondAmount, 0)} mUSDC</span>
                    )}
                  </div>
                </div>
                <PriceMeter yes={pm && (pm.hasLiquidity || pm.resolved) ? pm.yesPrice : null} />
                <PhaseClock meta={meta} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
