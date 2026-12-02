import "server-only";
import BN from "bn.js";
import { MUSDC_DECIMALS } from "@/lib/constants";

/*
 * Solana Actions (Blinks) spec v2.4: response types and headers, hand-written
 * so the routes need no extra dependency.
 */

export const ACTION_VERSION = "2.4";
/** CAIP-2 id of Solana devnet. */
export const DEVNET_BLOCKCHAIN_ID = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";

export const ACTIONS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": ACTION_VERSION,
  "X-Blockchain-Ids": DEVNET_BLOCKCHAIN_ID,
  "Cache-Control": "no-store",
};

export interface ActionParameter {
  type?: "text" | "number" | "email" | "url" | "date" | "datetime-local" | "textarea";
  name: string;
  label?: string;
  required?: boolean;
  pattern?: string;
  patternDescription?: string;
  min?: number;
  max?: number;
}

export interface LinkedAction {
  type: "transaction" | "message" | "post" | "external-link";
  href: string;
  label: string;
  parameters?: ActionParameter[];
}

export interface ActionError {
  message: string;
}

export interface ActionGetResponse {
  type: "action";
  icon: string;
  title: string;
  description: string;
  label: string;
  disabled?: boolean;
  links?: { actions: LinkedAction[] };
  error?: ActionError;
}

export interface ActionPostRequest {
  account?: unknown;
  data?: Record<string, unknown>;
}

export interface ActionPostResponse {
  type: "transaction";
  transaction: string;
  message?: string;
}

export interface ActionsJson {
  rules: { pathPattern: string; apiPath: string }[];
}

export function actionsResponse(
  body: ActionGetResponse | ActionPostResponse | ActionsJson | ActionError,
  status = 200,
): Response {
  return Response.json(body, { status, headers: ACTIONS_HEADERS });
}

export const actionError = (message: string, status = 400) => actionsResponse({ message }, status);

export const actionsPreflight = () => new Response(null, { status: 200, headers: ACTIONS_HEADERS });

/** Public origin of this deployment, as the client reached it (for absolute hrefs and the icon). */
export function publicOrigin(req: Request): string {
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || req.headers.get("host")?.trim();
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(":", "");
  if (host && /^[a-z0-9.-]+(:\d+)?$/i.test(host) && (proto === "http" || proto === "https")) {
    return `${proto}://${host}`;
  }
  return url.origin;
}

export const MAX_BOUNTY_MUSDC = 10_000;
const AMOUNT_RE = /^\d{1,5}(\.\d{1,6})?$/;
export const AMOUNT_PATTERN = "^\\d{1,5}(\\.\\d{1,6})?$";

/**
 * Parse a decimal mUSDC amount into raw 6-decimal units without floating
 * point. Returns null unless 0 < amount <= MAX_BOUNTY_MUSDC with at most 6 decimals.
 */
export function parseMusdcAmount(input: unknown): BN | null {
  if (typeof input !== "string") return null;
  const s = input.trim();
  if (!AMOUNT_RE.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  const raw = new BN(whole + frac.padEnd(MUSDC_DECIMALS, "0"));
  const max = new BN(MAX_BOUNTY_MUSDC).mul(new BN(10).pow(new BN(MUSDC_DECIMALS)));
  if (raw.isZero() || raw.gt(max)) return null;
  return raw;
}
