"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { DEMO_WALLET_NAME } from "@/lib/demo/DemoWalletAdapter";

/** Primary call to action: the demo for visitors, creating a market once connected. */
export function HeroActions() {
  const { publicKey, select } = useWallet();
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);
  const connected = mounted && !!publicKey;
  return (
    <>
      <div className="hero-actions">
        {connected ? (
          <Link href="/create" className="btn btn-primary btn-lg">
            Create a market
          </Link>
        ) : (
          <button className="btn btn-primary btn-lg" onClick={() => select(DEMO_WALLET_NAME)}>
            Try with demo wallets
          </button>
        )}
        <a href="#markets" className="btn btn-quiet btn-lg">
          Browse markets
        </a>
      </div>
      <p className="hero-note">
        {connected
          ? "Connected on Solana devnet. Test tokens only."
          : "No install needed: six in-browser devnet wallets play every role. Or connect Phantom, Solflare or Backpack on devnet."}
      </p>
    </>
  );
}
