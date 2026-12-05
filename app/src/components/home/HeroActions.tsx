"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";

/** Primary call to action: the guided demo with a test wallet; creating a market once connected. */
export function HeroActions() {
  const { publicKey } = useWallet();
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);
  const connected = mounted && !!publicKey;
  return (
    <>
      <div className="hero-actions">
        <Link href="/demo" className="btn btn-primary btn-lg">
          Try it with a test wallet <span className="btn-arrow" aria-hidden="true">→</span>
        </Link>
        {connected && (
          <Link href="/create" className="btn btn-quiet btn-lg">
            Create a market
          </Link>
        )}
        <Link href="/markets" className="btn btn-quiet btn-lg">
          Browse markets
        </Link>
      </div>
      <p className="hero-note">
        {connected
          ? "Connected on Solana devnet. Test tokens only."
          : "Nothing to install: the test wallet lives in your browser, with test money on Solana devnet. Or connect Phantom, Solflare or Backpack."}
      </p>
    </>
  );
}
