"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { DemoWalletAdapter } from "@/lib/demo/DemoWalletAdapter";
import type { Balances } from "@/hooks/useVerdict";
import { MUSDC_MINT } from "@/lib/constants";
import { fmtUsdc } from "@/lib/format";

/**
 * Under the header while the guided demo's test wallet is connected and you browse the rest of
 * the site: what you're using, your test balance, the way back to the demo, and a way out.
 */
export function DemoBar({ balances }: { balances: Balances | undefined }) {
  const pathname = usePathname();
  const { wallet, disconnect } = useWallet();
  const adapter =
    wallet?.adapter instanceof DemoWalletAdapter ? wallet.adapter : null;
  if (!adapter || pathname === "/demo") return null;
  const musdc = balances?.tokens[MUSDC_MINT.toBase58()];
  return (
    <div className="demo-bar" role="region" aria-label="Demo wallet">
      <div className="wrap demo-row">
        <span
          className="dev-tag"
          title="This test wallet lives in this browser's storage. Never send real funds to it."
        >
          Demo wallet
        </span>
        <span className="demo-status small">
          Test money on Solana devnet
          {musdc !== undefined && (
            <>
              {" · "}
              <span className="num">{fmtUsdc(musdc, 0)}</span> mUSDC
            </>
          )}
        </span>
        <Link href="/demo" className="guide-toggle">
          Back to the guided demo
        </Link>
        <button
          type="button"
          className="guide-toggle guide-quit"
          onClick={() => void disconnect()}
        >
          Quit demo
        </button>
      </div>
    </div>
  );
}
