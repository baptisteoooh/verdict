"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { useMarket } from "@/hooks/useVerdict";
import { useNow } from "@/hooks/useClock";
import { phaseOf } from "@/lib/phase";
import { fmtDuration } from "@/lib/format";
import type { DemoWalletAdapter } from "@/lib/demo/DemoWalletAdapter";

const MARKET_KEY = "verdict:demo:market";
const OPEN_KEY = "verdict:demo:guide";
const EVENT = "verdict:demo:market";

export function rememberDemoMarket(pmMarket: string) {
  try {
    window.localStorage.setItem(MARKET_KEY, pmMarket);
    window.dispatchEvent(new Event(EVENT));
  } catch {}
}

function readMarket(): PublicKey | null {
  try {
    const v = window.localStorage.getItem(MARKET_KEY);
    return v ? new PublicKey(v) : null;
  } catch {
    return null;
  }
}

type State = "done" | "current" | "todo";
interface Step {
  title: string;
  text: React.ReactNode;
  state: State;
  personas?: { id: string; name: string }[];
  link?: { href: string; label: string };
}

/** The guided demo: who to play next, driven by the demo market's on-chain state. */
export function DemoGuide({
  adapter,
  activePersona,
  open,
}: {
  adapter: DemoWalletAdapter;
  activePersona: string | null;
  open: boolean;
}) {
  const [key, setKey] = useState<PublicKey | null>(null);
  useEffect(() => {
    const sync = () => setKey(readMarket());
    sync();
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  const { data } = useMarket(key, 8000);
  const meta = data?.meta ?? null;
  const now = useNow();
  const phase = meta ? phaseOf(meta, now) : null;
  const href = meta ? `/market/${meta.pmMarket.toBase58()}` : "/create";

  const steps: Step[] = useMemo(() => {
    const created = !!meta;
    const closed = !!meta && phase !== "trading";
    const proposed = !!meta && meta.status !== "open";
    const disputed = !!meta && meta.disputed;
    const voted = !!meta && meta.votesYes + meta.votesNo >= meta.minVotes;
    const resolved = !!meta && meta.status === "resolved";
    const open = created ? { href, label: "Open market" } : undefined;
    const list: Omit<Step, "state">[] = [
      {
        title: "Create a market",
        text: "As Alice, pick the 6-minute preset and create it. Keep the seed liquidity so people can trade.",
        personas: [{ id: "alice", name: "Alice" }],
        link: { href: "/create", label: "Create" },
      },
      {
        title: "Trade, and get barred",
        text: "As Juror 3, buy a little YES. The chain will refuse Juror 3’s vote on this market later.",
        personas: [{ id: "juror3", name: "Juror 3" }],
        link: open,
      },
      {
        title: "Wait for the close",
        text:
          meta && phase === "trading" ? (
            <>Trading closes in {fmtDuration(meta.endTs - now)}. Meanwhile, read the settled case on the home page.</>
          ) : (
            "Trading lasts 6 minutes. Meanwhile, read the settled case on the home page."
          ),
        link: { href: "/", label: "Home" },
      },
      {
        title: "Propose the wrong outcome",
        text: "As Bob, propose NO with a bond. Unchallenged, it would stand.",
        personas: [{ id: "bob", name: "Bob" }],
        link: open,
      },
      {
        title: "Challenge it",
        text: "As Carol, match Bob’s bond to send the case to the jury.",
        personas: [{ id: "carol", name: "Carol" }],
        link: open,
      },
      {
        title: "Jury votes",
        text: "Jurors 1 and 2 vote YES. Try Juror 3 too: refused, because it holds YES.",
        personas: [
          { id: "juror1", name: "Juror 1" },
          { id: "juror2", name: "Juror 2" },
          { id: "juror3", name: "Juror 3" },
        ],
        link: open,
      },
      {
        title: "Settle and get paid",
        text: "When the vote closes, finalize. Carol gets her bond, half of Bob’s and the bounty; the jurors claim their share.",
        link: open,
      },
    ];
    // Step 2 (the trade) isn't checked on-chain here; it counts as done once trading closes.
    const done = [created, closed, closed, proposed, disputed, voted || resolved, resolved];
    const firstOpen = done.findIndex((d) => !d);
    return list.map((x, i) => ({ ...x, state: done[i] ? "done" : i === firstOpen ? "current" : "todo" }));
  }, [meta, phase, now, href]);

  if (!open) return null;
  return (
    <div className="guide wrap" aria-label="Guided demo">
      <div className="guide-head">
        <strong>Guided demo: a wrong claim, overturned by the jury</strong>
        <span className="small muted">About 10 minutes on devnet, most of it waiting for trading to close.</span>
      </div>
      <ol className="guide-steps">
        {steps.map((st) => (
          <li key={st.title} className={`guide-step ${st.state}`} aria-current={st.state === "current" ? "step" : undefined}>
            <span className="g-title">{st.title}</span>
            <p>{st.text}</p>
            {st.state !== "done" && (st.personas || st.link) && (
              <div className="g-actions">
                {st.personas?.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="chip"
                    aria-pressed={activePersona === p.id}
                    onClick={() => activePersona !== p.id && adapter.switchPersona(p.id)}
                  >
                    {activePersona === p.id ? `You are ${p.name}` : `Play ${p.name}`}
                  </button>
                ))}
                {st.link && (
                  <Link href={st.link.href} className="chip" style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}>
                    {st.link.label} →
                  </Link>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Open by default the first time, then remember the visitor’s choice. */
export function useGuideOpen(): [boolean, (v: boolean) => void] {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOpen(window.localStorage.getItem(OPEN_KEY) !== "closed");
    } catch {}
  }, []);
  return [
    open,
    (v: boolean) => {
      setOpen(v);
      try {
        window.localStorage.setItem(OPEN_KEY, v ? "open" : "closed");
      } catch {}
    },
  ];
}
