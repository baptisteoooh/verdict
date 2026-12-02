"use client";
import "@/lib/polyfills";
import { useMemo, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { ClockProvider } from "@/hooks/useClock";
import { TxProvider } from "./TxProvider";
import { DemoWalletAdapter } from "@/lib/demo/DemoWalletAdapter";

export function Providers({ children }: { children: ReactNode }) {
  // All JSON-RPC goes through our server proxy so the provider API key stays private.
  const endpoint = useMemo(
    () => (typeof window === "undefined" ? "http://localhost:3000/api/rpc" : `${window.location.origin}/api/rpc`),
    [],
  );
  // Phantom, Solflare, Backpack… are discovered through Wallet Standard. The demo
  // wallet (in-browser devnet keypairs, one per persona) is listed alongside them.
  const wallets = useMemo(() => [new DemoWalletAdapter()], []);
  return (
    <ConnectionProvider endpoint={endpoint} config={{ commitment: "confirmed" }}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <ClockProvider>
            <TxProvider>{children}</TxProvider>
          </ClockProvider>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
