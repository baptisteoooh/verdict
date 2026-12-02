import "server-only";
import { Connection, Keypair } from "@solana/web3.js";

export const PUBLIC_DEVNET_RPC = "https://api.devnet.solana.com";

/** Upstream JSON-RPC endpoint. Never sent to the browser (it may carry an API key). */
export function upstreamRpcUrl(): string {
  return process.env.RPC_URL?.trim() || PUBLIC_DEVNET_RPC;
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
