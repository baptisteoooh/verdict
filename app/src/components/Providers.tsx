"use client";
import "@/lib/polyfills";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { ClockProvider } from "@/hooks/useClock";
import { TxProvider } from "./TxProvider";
import { DEMO_WALLET_NAME, DemoWalletAdapter } from "@/lib/demo/DemoWalletAdapter";

const DemoModeContext = createContext<(on: boolean) => void>(() => {});

/** Starts the in-browser demo wallet; it is never offered in the "Select Wallet" list. */
export function useStartDemo() {
  const setDemo = useContext(DemoModeContext);
  const { select } = useWallet();
  return () => {
    setDemo(true);
    select(DEMO_WALLET_NAME);
  };
}

/** Whether the demo was the last wallet used, so a reload keeps the demo session going. */
function demoWasSelected() {
  try {
    return window.localStorage.getItem("walletName") === JSON.stringify(DEMO_WALLET_NAME);
  } catch {
    return false;
  }
}

export function Providers({ children }: { children: ReactNode }) {
  // All JSON-RPC goes through our server proxy so the provider API key stays private.
  const endpoint = useMemo(
    () => (typeof window === "undefined" ? "http://localhost:3000/api/rpc" : `${window.location.origin}/api/rpc`),
    [],
  );
  // Phantom, Solflare, Backpack… are discovered through Wallet Standard. The demo wallet
  // (an in-browser devnet keypair used by the guided demo) joins the list only while the demo runs,
  // so connecting a real wallet can't start it by mistake.
  const demo = useMemo(() => new DemoWalletAdapter(), []);
  const [demoOn, setDemoOn] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setDemoOn(demoWasSelected()), []);
  useEffect(() => {
    const off = () => setDemoOn(false);
    demo.on("disconnect", off);
    return () => {
      demo.off("disconnect", off);
    };
  }, [demo]);
  const wallets = useMemo(() => (demoOn ? [demo] : []), [demoOn, demo]);
  // A stable config: a new object on every render would rebuild the Connection, and every page
  // that reacts to the connection (the demo's role stage among them) would start over.
  const config = useMemo(() => ({ commitment: "confirmed" as const }), []);

  return (
    <ConnectionProvider endpoint={endpoint} config={config}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <DemoModeContext.Provider value={setDemoOn}>
            <ClockProvider>
              <TxProvider>{children}</TxProvider>
            </ClockProvider>
          </DemoModeContext.Provider>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
