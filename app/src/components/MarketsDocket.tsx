"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useMarkets } from "@/hooks/useVerdict";
import { useNow } from "@/hooks/useClock";
import { PHASE_INFO, needsAction, phaseDeadline, phaseOf, phaseRank, sideLabel, type Phase } from "@/lib/phase";
import type { CSSProperties } from "react";
import { Skeleton } from "./ui";
import { fmtCents, fmtDuration, fmtUsdc, toNum } from "@/lib/format";
import { describeError } from "@/lib/errors";
import { isListed } from "@/lib/listing";

type Filter = "action" | "trading" | "resolved" | "all";
const FILTERS: { id: Filter; label: string; match: (p: Phase) => boolean }[] = [
  { id: "action", label: "Being settled", match: needsAction },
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
        // Trading: the most money in play first.
        if (a.phase === "trading" && b.pool !== a.pool) return b.pool - a.pool;
        return a.meta.endTs - b.meta.endTs;
      });
  }, [data, filter, now]);

  return (
    <section aria-labelledby="docket-title">
      <div className="docket-head">
        <h2 id="docket-title" className="sr-only">
          All markets
        </h2>
        <div className="filters" role="group" aria-label="Filter markets">
          {FILTERS.map((f) => (
            <button key={f.id} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}
              {data && <span className="n">{counts[f.id]}</span>}
            </button>
          ))}
        </div>
        <Link href="/create" className="btn btn-primary docket-create">
          Create a market <span className="btn-arrow" aria-hidden="true">→</span>
        </Link>
      </div>

      {loading && !data && (
        <div className="mcards">
          {[0, 1, 2].map((i) => (
            <div key={i} className="mcard">
              <Skeleton w={120} />
              <Skeleton h={48} />
              <Skeleton w="60%" />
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
          <strong>{filter === "action" ? "Nothing is being settled right now" : "Nothing here yet"}</strong>
          {filter === "action" ? (
            <>Markets still trading are under Trading.</>
          ) : (
            <>
              Create one in under a minute. <Link href="/create">Create a market</Link>
            </>
          )}
        </div>
      )}

      {rows.length > 0 && (
        <ul className="mcards">
          {rows.map(({ meta, pm, phase, pool }, i) => {
            const priced = !!pm && pm.hasLiquidity;
            const yes = priced ? pm!.yesPrice : null;
            const deadline = phaseDeadline(meta, phase);
            const featured = i === 0 && phase === "trading" && pool > 0 && rows.length > 2;
            // Rows are sorted by money in play, so the first leads outright only if the next is smaller.
            const leads = featured && !(rows[1]?.phase === "trading" && rows[1].pool >= pool);
            return (
              <li
                key={meta.address.toBase58()}
                className={featured ? "is-featured" : undefined}
                style={{ "--i": i } as CSSProperties}
              >
                <Link
                  href={`/market/${meta.pmMarket.toBase58()}`}
                  className={`mcard${phase === "resolved" ? " is-resolved" : ""}${featured ? " is-featured wash" : ""}`}
                >
                  <div className="mcard-top">
                    {leads ? (
                      <span className="mcard-tag">Biggest market right now</span>
                    ) : (
                      <span>{phase === "resolved" ? "Resolved" : PHASE_INFO[phase].label}</span>
                    )}
                    {deadline ? <span>{fmtDuration(deadline - now)} left</span> : null}
                  </div>
                  <h3 className="mcard-q">{meta.question}</h3>
                  {phase === "resolved" ? (
                    <div className={`mcard-outcome is-${meta.finalOutcome}`}>
                      <b>{sideLabel(meta.finalOutcome)}</b>
                      <span>{meta.disputed ? "decided by the jury" : "unchallenged"}</span>
                    </div>
                  ) : (
                    <>
                      <div className="mcard-odds">
                        <b>{yes === null ? "—" : `${Math.round(yes * 100)}%`}</b>
                        <span>{yes === null ? "no price yet" : "chance of Yes"}</span>
                      </div>
                      <div className="odds-bar" style={{ "--p": `${((yes ?? 0.5) * 100).toFixed(1)}%` } as CSSProperties}>
                        <i />
                      </div>
                      {yes !== null && (
                        <div className="mcard-prices">
                          <span className="is-yes">Yes {fmtCents(yes)}</span>
                          <span className="is-no">No {fmtCents(1 - yes)}</span>
                        </div>
                      )}
                    </>
                  )}
                  <div className="mcard-foot">
                    {phase === "trading" && pool > 0 && (
                      <span className="mcard-pool">{pool.toLocaleString("en-US", { maximumFractionDigits: 0 })} mUSDC in play</span>
                    )}
                    {meta.status === "disputed" ? (
                      <span>
                        Jury {meta.votesYes} Yes · {meta.votesNo} No
                      </span>
                    ) : meta.status !== "open" && meta.status !== "resolved" ? (
                      <span>Bond {fmtUsdc(meta.bondAmount, 0)} mUSDC</span>
                    ) : null}
                    <span>
                      Bounty {fmtUsdc(meta.bounty, toNum(meta.bounty) < 1 ? 2 : 0)} mUSDC
                      {meta.status !== "resolved" && " + fees"}
                    </span>
                    {pm && !pm.hasLiquidity && meta.status === "open" && <span>No liquidity yet</span>}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
