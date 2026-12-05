"use client";
import { PublicKey, type Connection } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { MUSDC_MINT } from "@/lib/constants";
import type { RobotName } from "@/lib/demo/cases";

export async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok)
    throw new Error(data.error ?? `The demo server answered ${res.status}.`);
  return data;
}

let robotsCache: Promise<Record<RobotName, PublicKey>> | null = null;
/** The robots' addresses (to read their votes on-chain). */
export function robotKeys(): Promise<Record<RobotName, PublicKey>> {
  robotsCache ??= fetch("/api/demo/robots")
    .then((r) =>
      r.ok ? r.json() : Promise.reject(new Error("Demo robots unavailable.")),
    )
    .then(
      (m: Record<RobotName, string>) =>
        Object.fromEntries(
          Object.entries(m).map(([k, v]) => [k, new PublicKey(v)]),
        ) as Record<RobotName, PublicKey>,
    )
    .catch((e) => {
      robotsCache = null;
      throw e;
    });
  return robotsCache;
}

export async function musdcBalance(
  connection: Connection,
  owner: PublicKey,
): Promise<number> {
  return connection
    .getTokenAccountBalance(getAssociatedTokenAddressSync(MUSDC_MINT, owner))
    .then((b) => Number(b.value.amount) / 1e6)
    .catch(() => 0);
}

export type Tone = "yes" | "no" | "ink";
export interface Tag {
  t: string;
  tone: Tone;
}

/** What the demo remembers in this browser between visits. */
export interface DemoSession {
  done: boolean[];
  tags: (Tag | null)[];
  /** Three short lines per finished role; **bold** marks the key numbers. */
  recaps: (string[] | null)[];
  /** Transactions you signed, for the end screen. */
  sigs: string[];
  juryMarket?: string;
  createdMarket?: string;
}

const STORE = "verdict:demo:session:v2";

export const emptySession = (): DemoSession => ({
  done: [false, false, false, false],
  tags: [null, null, null, null],
  recaps: [null, null, null, null],
  sigs: [],
});

export function loadSession(): DemoSession {
  try {
    const raw = window.localStorage.getItem(STORE);
    if (!raw) return emptySession();
    return { ...emptySession(), ...(JSON.parse(raw) as Partial<DemoSession>) };
  } catch {
    return emptySession();
  }
}

export function saveSession(s: DemoSession): void {
  try {
    window.localStorage.setItem(STORE, JSON.stringify(s));
  } catch {
    /* private mode: the demo still works for this visit */
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** "1:05" */
export function clock(secs: number): string {
  const s = Math.max(0, Math.ceil(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const money = (n: number, digits = 2) =>
  n.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
