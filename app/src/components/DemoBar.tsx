"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { DemoWalletAdapter } from "@/lib/demo/DemoWalletAdapter";
import { PERSONAS, personaOf } from "@/lib/demo/personas";
import type { Balances } from "@/hooks/useVerdict";
import { refreshAll } from "@/hooks/usePoll";
import { MUSDC_MINT } from "@/lib/constants";
import { fmtUsdc } from "@/lib/format";
import { useTx } from "./TxProvider";

interface FundResponse {
  error?: string;
  sol?: { sent: boolean; note?: string };
  musdc?: { requested: boolean; ok?: boolean; note?: string };
}

/** Same threshold as /api/demo/fund: creating a market needs ~0.04 SOL. */
const LOW_SOL = 0.045;
const LOW_MUSDC = BigInt(100_000_000);
const RETRY_MS = 60_000;
/** The mUSDC faucet allows one claim per wallet per hour: don't auto-retry sooner. */
const FAUCET_BACKOFF_MS = 60 * 60_000;

/**
 * Persona switcher for the in-browser demo wallets, shown under the header
 * while a demo wallet is connected. Tops up a persona with devnet SOL and
 * mUSDC when it runs low (first use included).
 */
export function DemoBar({ balances }: { balances: Balances | undefined }) {
  const { wallet, publicKey } = useWallet();
  const { notify } = useTx();
  const adapter = wallet?.adapter instanceof DemoWalletAdapter ? wallet.adapter : null;
  const [funding, setFunding] = useState<string | null>(null);
  const attempts = useRef(new Map<string, number>());
  const faucetFailed = useRef(new Map<string, number>());

  const address = publicKey?.toBase58() ?? null;
  const persona = adapter && address ? personaOf(address) : null;
  const sol = balances?.sol;
  const musdc = balances?.tokens[MUSDC_MINT.toBase58()];
  const lowSol = balances !== undefined && (sol ?? 0) < LOW_SOL;
  const lowMusdc = balances !== undefined && (musdc ?? BigInt(0)) < LOW_MUSDC;
  const low = lowSol || lowMusdc;

  const fund = useCallback(
    async (addr: string, name: string) => {
      attempts.current.set(addr, Date.now());
      setFunding(addr);
      try {
        const res = await fetch("/api/demo/fund", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ wallet: addr }),
        });
        const data = (await res.json().catch(() => ({}))) as FundResponse;
        if (!res.ok) throw new Error(data.error ?? `Funding failed (${res.status}).`);
        const got: string[] = [];
        if (data.musdc?.requested && data.musdc.ok === false) faucetFailed.current.set(addr, Date.now());
        if (data.sol?.sent) got.push("0.05 devnet SOL");
        if (data.musdc?.requested && data.musdc.ok) got.push("1,000 test mUSDC");
        const notes = [data.sol?.sent ? null : data.sol?.note, data.musdc?.ok === false ? data.musdc.note : null]
          .filter((x): x is string => !!x && !/Already has/.test(x))
          .join(" ");
        if (got.length) notify("success", `${name} funded`, `${got.join(" and ")} on the way.${notes ? ` ${notes}` : ""}`);
        else if (notes) notify("info", `${name} wasn't topped up`, notes);
      } catch (e) {
        notify("error", `Couldn't fund ${name}`, e instanceof Error ? e.message : String(e));
      } finally {
        setFunding(null);
        refreshAll();
        // The mUSDC faucet lands a few seconds later.
        setTimeout(refreshAll, 4000);
        setTimeout(refreshAll, 10000);
      }
    },
    [notify],
  );

  // Auto-fund a persona the first time it's used, and whenever it runs low.
  useEffect(() => {
    if (!adapter || !address || !persona || !low || funding) return;
    const last = attempts.current.get(address) ?? 0;
    if (Date.now() - last < RETRY_MS) return;
    // Only mUSDC is low and the faucet refused it recently: wait (manual Top up still works).
    const faucetAt = faucetFailed.current.get(address) ?? 0;
    if (!lowSol && Date.now() - faucetAt < FAUCET_BACKOFF_MS) return;
    void fund(address, persona.name);
  }, [adapter, address, persona, low, lowSol, funding, fund]);

  if (!adapter) return null;

  return (
    <div className="demo-bar" role="region" aria-label="Demo wallets">
      <div className="wrap demo-row">
        <span className="dev-tag" title="These keypairs live in this browser's storage. Never send real funds to them.">
          Demo wallet — devnet only
        </span>
        <div className="persona-list" role="group" aria-label="Act as">
          {PERSONAS.map((p) => {
            const active = persona?.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                className="persona"
                aria-pressed={active}
                title={`Act as ${p.name} (${p.role})`}
                onClick={() => !active && adapter.switchPersona(p.id)}
              >
                {p.name}
              </button>
            );
          })}
        </div>
        <span className="demo-status small">
          {funding === address && address ? (
            <>
              <span className="spinner" aria-hidden /> Funding {persona?.name ?? "wallet"}…
            </>
          ) : persona ? (
            <>
              <span className="muted">{persona.role}</span>
              {sol !== undefined && (
                <>
                  {" · "}
                  <span className="num">{sol.toFixed(3)}</span> SOL
                  {musdc !== undefined && (
                    <>
                      {" · "}
                      <span className="num">{fmtUsdc(musdc, 0)}</span> mUSDC
                    </>
                  )}
                </>
              )}
              {low && address && (
                <button type="button" className="linklike" onClick={() => fund(address, persona.name)}>
                  Top up
                </button>
              )}
            </>
          ) : null}
        </span>
      </div>
    </div>
  );
}
