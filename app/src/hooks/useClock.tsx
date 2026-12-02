"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useConnection } from "@solana/wallet-adapter-react";

const ClockCtx = createContext<number>(0);

/**
 * Ticking "now" in unix seconds, corrected to the cluster clock (devnet's
 * validator time can drift from the browser's), so phase changes match what
 * the program will accept.
 */
export function ClockProvider({ children }: { children: ReactNode }) {
  const { connection } = useConnection();
  const [offset, setOffset] = useState(0);
  // 0 during prerender and hydration (server and client must render the same), real time right after.
  const [now, setNow] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const sync = async () => {
      try {
        const slot = await connection.getSlot("confirmed");
        const t = await connection.getBlockTime(slot);
        if (t && !cancelled) setOffset(t - Date.now() / 1000);
      } catch {
        /* keep the last offset */
      }
    };
    void sync();
    const s = setInterval(sync, 60_000);
    return () => {
      cancelled = true;
      clearInterval(s);
    };
  }, [connection]);

  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / 1000 + offset));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [offset]);

  return <ClockCtx.Provider value={now}>{children}</ClockCtx.Provider>;
}

export const useNow = () => useContext(ClockCtx);
