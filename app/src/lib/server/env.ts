import "server-only";
import { Connection, Keypair } from "@solana/web3.js";

export const PUBLIC_DEVNET_RPC = "https://api.devnet.solana.com";

/** Upstream JSON-RPC endpoint. Never sent to the browser (it may carry an API key). */
export function upstreamRpcUrl(): string {
  return process.env.RPC_URL?.trim() || PUBLIC_DEVNET_RPC;
}

let fragmentsFor: string | undefined;
let fragments: string[] = [];

/** Secret-bearing pieces of RPC_URL (the URL, its query values, long path segments). */
function secretFragments(): string[] {
  const url = process.env.RPC_URL?.trim() ?? "";
  if (url === fragmentsFor) return fragments;
  const out = new Set<string>();
  if (url) {
    out.add(url);
    try {
      const u = new URL(url);
      for (const v of u.searchParams.values()) if (v.length >= 6) out.add(v);
      for (const p of u.pathname.split("/")) if (p.length >= 16) out.add(p);
      if (u.password) out.add(u.password);
    } catch {
      /* not a URL */
    }
  }
  fragmentsFor = url;
  fragments = [...out].sort((a, b) => b.length - a.length);
  return fragments;
}

/** Replace any RPC_URL secret fragment found in `s`. Cheap when there is none. */
export function scrubSecrets(s: string): string {
  for (const f of secretFragments()) if (s.includes(f)) s = s.split(f).join("[redacted]");
  return s;
}

/**
 * Strip anything that could expose the upstream RPC URL or its key from a
 * message before it is logged or returned.
 */
export function redact(input: unknown): string {
  const s = scrubSecrets(input instanceof Error ? input.message : typeof input === "string" ? input : String(input));
  return s
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[url]")
    .replace(/(api[-_]?key|token|secret)=([^&\s"']+)/gi, "$1=[redacted]")
    .slice(0, 500);
}

export function serverConnection(): Connection {
  return new Connection(upstreamRpcUrl(), { commitment: "confirmed" });
}

export function isWorldIdMock(): boolean {
  return process.env.WORLD_ID_MOCK === "1" || process.env.WORLD_ID_MOCK === "true";
}

export function worldRpConfig(): { rpId: string; signingKey: string } | null {
  const rpId = process.env.WORLD_RP_ID?.trim();
  const signingKey = process.env.WORLD_RP_SIGNING_KEY?.trim();
  return rpId && signingKey ? { rpId, signingKey } : null;
}

let attesterCache: Keypair | null | undefined;

export function attesterKeypair(): Keypair | null {
  if (attesterCache !== undefined) return attesterCache;
  const raw = process.env.ATTESTER_SECRET_KEY?.trim();
  if (!raw) return (attesterCache = null);
  try {
    const bytes = Uint8Array.from(JSON.parse(raw) as number[]);
    attesterCache = Keypair.fromSecretKey(bytes);
  } catch {
    attesterCache = null;
  }
  return attesterCache;
}

let funderCache: Keypair | null | undefined;

/** Devnet faucet key for demo wallets (FUNDER_SECRET_KEY, JSON array of 64 bytes). */
export function funderKeypair(): Keypair | null {
  if (funderCache !== undefined) return funderCache;
  const raw = process.env.FUNDER_SECRET_KEY?.trim();
  if (!raw) return (funderCache = null);
  try {
    funderCache = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[]));
  } catch {
    funderCache = null;
  }
  return funderCache;
}
