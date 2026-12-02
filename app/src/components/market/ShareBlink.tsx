"use client";
import { useEffect, useRef, useState } from "react";

/** Builds the dial.to link for this market's Solana Action (shareable on X as a Blink). */
function blinkUrl(pmMarket: string): string {
  const action = `${window.location.origin}/api/actions/market/${pmMarket}`;
  return `https://dial.to/?action=solana-action:${encodeURIComponent(action)}&cluster=devnet`;
}

/** Copies a Blink link that lets anyone act on the market from a Blink-capable wallet or dial.to. */
export function ShareBlink({ pmMarket }: { pmMarket: string }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const [link, setLink] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function copy() {
    const url = blinkUrl(pmMarket);
    setLink(url);
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setState("idle"), 2500);
    } catch {
      setState("manual");
    }
  }

  return (
    <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <button
        type="button"
        className="btn btn-quiet"
        onClick={copy}
        title="Copy a Blink link: anyone can propose, challenge, vote or fund the bounty from a Blink-capable wallet or dial.to"
      >
        {state === "copied" ? "Blink link copied" : "Share as Blink"}
      </button>
      {state === "manual" && (
        <input
          readOnly
          value={link}
          aria-label="Blink link"
          className="small num"
          style={{ minWidth: 240 }}
          onFocus={(e) => e.currentTarget.select()}
          autoFocus
        />
      )}
    </span>
  );
}
