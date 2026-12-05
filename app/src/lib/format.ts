import BN from "bn.js";
import { MUSDC_DECIMALS } from "./constants";

export function toNum(raw: BN | bigint | number | string, decimals = MUSDC_DECIMALS): number {
  return Number(raw.toString()) / 10 ** decimals;
}

export function fmtUsdc(raw: BN | bigint | number | string, digits = 2): string {
  return toNum(raw).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** Exact amount (up to 6 decimals, never rounded up): for payouts the user is about to receive. */
export function fmtUsdcExact(raw: BN | bigint | number | string): string {
  return toNum(raw).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

export function fmtAmount(value: number, digits = 2): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** 0.6234 -> "62¢" */
export function fmtCents(price: number): string {
  return `${Math.round(price * 100)}¢`;
}

export function fmtPct(price: number, digits = 1): string {
  return `${(price * 100).toFixed(digits)}%`;
}

export function shortAddr(addr: string, n = 4): string {
  return `${addr.slice(0, n)}…${addr.slice(-n)}`;
}

/** Seconds -> "2d 4h", "3h 12m", "4m 05s", "12s". */
export function fmtDuration(totalSecs: number): string {
  const s = Math.max(0, Math.floor(totalSecs));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, "0")}s`;
  return `${sec}s`;
}

/** Always in UTC, labelled: market questions are written in UTC, so local times read as wrong. */
export function fmtDate(unixSecs: number): string {
  const d = new Date(unixSecs * 1000).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
  return `${d} UTC`;
}

export function utf8Len(s: string): number {
  return new TextEncoder().encode(s).length;
}

/** "1% of the pool, between 10 and 1,000 mUSDC" */
export function fmtBondRule(rules: { minBond: BN; maxBond: BN; bondBps: number }): string {
  return `${(rules.bondBps / 100).toLocaleString("en-US")}% of the pool, between ${fmtUsdc(rules.minBond, 0)} and ${fmtUsdc(rules.maxBond, 0)} mUSDC`;
}

/** Parse a user-typed amount; accepts a decimal comma ("1,5"). NaN when not a number. */
export function parseAmount(input: string): number {
  const t = input.trim().replace(/\s/g, "").replace(",", ".");
  if (t === "" || t === "." || !/^\d*\.?\d*$/.test(t)) return NaN;
  return Number(t);
}
