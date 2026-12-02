"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { DemoWalletAdapter } from "@/lib/demo/DemoWalletAdapter";
import { PERSONAS, personaOf } from "@/lib/demo/personas";
import { ensurePersonasReady, fundWallet, LOW_MUSDC, lowSolLamports, type OnboardEvent } from "@/lib/demo/onboard";
import type { Balances } from "@/hooks/useVerdict";
import { refreshAll } from "@/hooks/usePoll";
import { MUSDC_MINT } from "@/lib/constants";
import { fmtUsdc } from "@/lib/format";
import { useTx } from "./TxProvider";
import { DemoGuide, useGuideOpen } from "./DemoGuide";

const RETRY_MS = 60_000;
/** The mUSDC faucet allows one claim per wallet per hour: don't auto-retry sooner. */
const FAUCET_BACKOFF_MS = 60 * 60_000;

/**
 * Persona switcher for the in-browser demo wallets, shown under the header
 * while a demo wallet is connected. On connect it funds every persona and
 * registers it as a juror (demo mode: World ID verification simulated), so
 * Bob and Carol can propose and challenge and the jurors are registered
 * before any proposal. Afterwards it tops up the active persona when low.
 */
export function DemoBar({ balances }: { balances: Balances | undefined }) {
  const { connection } = useConnection();
  const { wallet, publicKey } = useWallet();
  const { notify } = useTx();
  const adapter = wallet?.adapter instanceof DemoWalletAdapter ? wallet.adapter : null;
  const [funding, setFunding] = useState<string | null>(null);
  const [onboarding, setOnboarding] = useState<string | null>(null);
  const attempts = useRef(new Map<string, number>());
  const faucetFailed = useRef(new Map<string, number>());
  const onboardStarted = useRef(false);
  const [guideOpen, setGuideOpen] = useGuideOpen();

  const address = publicKey?.toBase58() ?? null;
  const persona = adapter && address ? personaOf(address) : null;
  const sol = balances?.sol;
  const musdc = balances?.tokens[MUSDC_MINT.toBase58()];
  const lowSol = balances !== undefined && (sol ?? 0) < lowSolLamports(persona?.id) / 1e9;
  const lowMusdc = balances !== undefined && (musdc ?? BigInt(0)) < LOW_MUSDC;
  const low = lowSol || lowMusdc;

  const fund = useCallback(
    async (addr: string, name: string) => {
      const personaId = personaOf(addr)?.id;
      attempts.current.set(addr, Date.now());
      setFunding(addr);
      try {
        const data = await fundWallet(addr, personaId);
        if (!data.ok) throw new Error(data.error ?? "Funding failed.");
        const got: string[] = [];
        if (data.musdc?.requested && data.musdc.ok === false) faucetFailed.current.set(addr, Date.now());
        if (data.sol?.sent) got.push("devnet SOL");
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

  // Fund and register every persona as a juror once per page load (idempotent).
  useEffect(() => {
    if (!adapter || !address || onboardStarted.current) return;
    onboardStarted.current = true;
    let registered = 0;
    const errors: string[] = [];
    const onEvent = (e: OnboardEvent) => {
      const name = e.persona.name;
      switch (e.kind) {
        case "funding":
          setOnboarding(`Funding ${name}…`);
          break;
        case "funded":
          if (e.note) notify("info", `${name} wasn't fully topped up`, e.note);
          break;
        case "registering":
          setOnboarding(`Registering ${name} as a juror…`);
          break;
        case "registered":
          if (e.signature) registered++;
          break;
        case "error":
          errors.push(`${name}: ${e.message}`);
          break;
      }
    };
    setOnboarding("Preparing demo personas…");
    void ensurePersonasReady(connection, onEvent)
      .then(() => {
        // Personas funded here shouldn't be auto-funded again right away.
        attempts.current.set(address, Date.now());
        if (registered > 0) {
          notify(
            "success",
            `${registered} demo persona${registered === 1 ? "" : "s"} registered as jurors`,
            "Demo mode: World ID verification simulated. Every persona can now propose, challenge and vote.",
          );
        }
        if (errors.length) {
          notify("error", "Some demo personas aren't jurors yet", `${errors.join(" ")} Reload the page to retry.`);
        }
      })
      .finally(() => {
        setOnboarding(null);
        refreshAll();
        setTimeout(refreshAll, 4000);
      });
  }, [adapter, address, connection, notify]);

  // Top up the active persona whenever it runs low (after onboarding).
  useEffect(() => {
    if (!adapter || !address || !persona || !low || funding || onboarding) return;
    const last = attempts.current.get(address) ?? 0;
    if (Date.now() - last < RETRY_MS) return;
    // Only mUSDC is low and the faucet refused it recently: wait (manual Top up still works).
    const faucetAt = faucetFailed.current.get(address) ?? 0;
    if (!lowSol && Date.now() - faucetAt < FAUCET_BACKOFF_MS) return;
    void fund(address, persona.name);
  }, [adapter, address, persona, low, lowSol, funding, onboarding, fund]);

  if (!adapter) return null;

  return (
    <div className="demo-bar" role="region" aria-label="Demo wallets">
      <div className="wrap demo-row">
        <span
          className="dev-tag"
          title="These keypairs live in this browser's storage. Never send real funds to them. Demo mode: World ID verification simulated."
        >
          Demo wallets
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
          {onboarding ? (
            <>
              <span className="spinner" aria-hidden /> {onboarding}{" "}
              <span className="muted">(demo mode: World ID verification simulated)</span>
            </>
          ) : funding === address && address ? (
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
        <button
          type="button"
          className="guide-toggle"
          aria-expanded={guideOpen}
          onClick={() => setGuideOpen(!guideOpen)}
        >
          {guideOpen ? "Hide guide" : "Guided demo"}
        </button>
      </div>
      <DemoGuide adapter={adapter} activePersona={persona?.id ?? null} open={guideOpen} />
    </div>
  );
}
