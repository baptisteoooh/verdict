"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { DemoWalletAdapter } from "@/lib/demo/DemoWalletAdapter";

/**
 * The guided demo's test wallet belongs to the demo page: leave it and the wallet disconnects,
 * so the header goes back to normal. The test keypair stays in this browser, and opening the
 * demo again picks up where you left off.
 */
export function DemoBar() {
  const pathname = usePathname();
  const { wallet, disconnect } = useWallet();
  const isDemo = wallet?.adapter instanceof DemoWalletAdapter;
  useEffect(() => {
    if (isDemo && pathname !== "/demo") void disconnect();
  }, [isDemo, pathname, disconnect]);
  return null;
}
