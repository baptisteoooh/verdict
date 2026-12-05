import "server-only";
import { PublicKey } from "@solana/web3.js";
import { redact } from "@/lib/server/env";
import { RobotsUnavailable } from "@/lib/server/robots";

export const fail = (error: string, status = 400) =>
  Response.json({ error }, { status });

export function parseKey(v: unknown): PublicKey | null {
  try {
    if (typeof v !== "string" || v.length > 64) return null;
    return new PublicKey(v);
  } catch {
    return null;
  }
}

/** One robot run per market at a time in this instance (the page polls while it waits). */
const busy = new Set<string>();
export async function exclusive<T>(
  key: string,
  run: () => Promise<T>,
): Promise<T | null> {
  if (busy.has(key)) return null;
  busy.add(key);
  try {
    return await run();
  } finally {
    busy.delete(key);
  }
}

export function robotError(where: string, e: unknown): Response {
  if (e instanceof RobotsUnavailable) return fail(e.message, 503);
  console.error(`demo ${where}:`, redact(e));
  return fail(
    "The demo robots hit a devnet hiccup. Try again in a few seconds.",
    502,
  );
}
