"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { useBalances } from "@/hooks/useVerdict";
import { useTx } from "./TxProvider";
import { MUSDC_MINT } from "@/lib/constants";
import { fmtUsdc } from "@/lib/format";
import { refreshAll } from "@/hooks/usePoll";
import { Gavel } from "./Gavel";
import { DemoBar } from "./DemoBar";
import { DemoWalletAdapter } from "@/lib/demo/DemoWalletAdapter";

const NAV = [
  { href: "/markets", label: "Markets" },
  { href: "/create", label: "Create" },
  { href: "/jury", label: "Jury room" },
  { href: "/how-it-works", label: "How it works" },
];

export function Header() {
  const pathname = usePathname();
  const { publicKey, wallet } = useWallet();
  const isDemo = wallet?.adapter instanceof DemoWalletAdapter;
  const { data: bal } = useBalances(publicKey);
  const { notify } = useTx();
  const [claiming, setClaiming] = useState(false);
  // The wallet button renders differently once wallets are detected; avoid hydration mismatch.
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);

  const musdc = bal?.tokens[MUSDC_MINT.toBase58()];

  async function faucet() {
    if (!publicKey) return notify("info", "Connect a wallet first", "Then claim 1,000 test mUSDC.");
    setClaiming(true);
    try {
      const res = await fetch("/api/faucet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wallet: publicKey.toBase58() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Faucet failed");
      notify("success", "1,000 test mUSDC on the way", "It can take a few seconds to show up.");
      setTimeout(refreshAll, 3000);
    } catch (e) {
      notify("error", "Faucet claim failed", e instanceof Error ? e.message : String(e));
    } finally {
      setClaiming(false);
    }
  }

  return (
    <header className={pathname === "/" ? "site-header is-home" : "site-header"}>
      <div className="wrap header-row">
        <Link href="/" className="brand" aria-label="Verdict home">
          <Gavel />
          <span>Verdict</span>
        </Link>
        <nav className="main-nav" aria-label="Main">
          {NAV.map((n) => {
            const active = n.href === "/markets" ? pathname.startsWith("/market") : pathname.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href} className={active ? "active" : undefined} aria-current={active ? "page" : undefined}>
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="header-tools">
          <span className="devnet" title="All funds are test tokens on Solana devnet">
            Solana devnet
          </span>
          {!isDemo && publicKey && bal && bal.sol < 0.01 && (
            <a className="balance" href="https://faucet.solana.com" target="_blank" rel="noreferrer" style={{ color: "var(--warn)" }} title="Get free devnet SOL for fees">
              Needs devnet SOL
            </a>
          )}
          {publicKey && !isDemo && (
            <span className="balance" title="Your test mUSDC balance">
              <span className="num">{musdc !== undefined ? fmtUsdc(musdc) : "…"}</span> mUSDC
            </span>
          )}
          {mounted && !publicKey && pathname !== "/" && pathname !== "/demo" && (
            <Link className="btn btn-quiet btn-demo" href="/demo" title="Play every role with a test wallet in your browser. No install needed.">
              Try the demo
            </Link>
          )}
          {publicKey && !isDemo && (
            <button className="btn btn-quiet" onClick={faucet} disabled={claiming}>
              {claiming ? "Claiming…" : "Get test mUSDC"}
            </button>
          )}
          {pathname === "/demo" ? null : mounted ? <WalletMultiButton /> : <span className="wallet-placeholder" />}
        </div>
      </div>
      {mounted && publicKey && !isDemo && (
        <p className="wallet-hint wrap">
          Devnet only. In Phantom: Settings → Developer Settings → Testnet Mode, then Solana Devnet.
        </p>
      )}
      {mounted && <DemoBar balances={bal} />}
    </header>
  );
}
