import { redact, scrubSecrets, upstreamRpcUrl } from "@/lib/server/env";
import { clientIp, guardPost } from "@/lib/server/guard";
import { takeLocal } from "@/lib/server/ratelimit";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/*
 * JSON-RPC proxy so the upstream API key never reaches the browser.
 *
 * It only relays the methods this app uses (an allowlist), only scans the
 * Verdict and pm-AMM programs with getProgramAccounts, caps batches and body
 * size, and never echoes an upstream error body.
 *
 * The public devnet endpoint allows ~100 requests / 10 s per IP and ~40 per
 * method, and answers 429 beyond that. Every open page polls, so the proxy:
 *   - serves identical read requests from a short cache and coalesces
 *     concurrent duplicates (several components poll the same accounts),
 *   - paces upstream calls under those limits (each batch entry counts),
 *     and refuses instead of bursting once its wait deadline passes,
 *   - retries a 429 once or twice with backoff.
 */

const MAX_BODY = 64 * 1024;
const MAX_BATCH = 20;

/** Methods used by the app (src/lib, src/hooks), Anchor/pm-AMM account fetches and the wallet adapter. */
const ALLOWED_METHODS = new Set([
  "getAccountInfo",
  "getMultipleAccounts",
  "getBalance",
  "getTokenAccountBalance",
  "getTokenAccountsByOwner",
  "getProgramAccounts",
  "getLatestBlockhash",
  "isBlockhashValid",
  "getSignatureStatuses",
  "getTransaction",
  "sendTransaction",
  "simulateTransaction",
  "getFeeForMessage",
  "getMinimumBalanceForRentExemption",
  "getSlot",
  "getBlockHeight",
  "getBlockTime",
  "getEpochInfo",
  "getVersion",
  "getGenesisHash",
]);

/** getProgramAccounts is only relayed for these programs. */
const SCANNABLE_PROGRAMS = new Set([
  "9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po", // Verdict
  "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y", // pm-AMM
]);

const CACHE_TTL_MS: Record<string, number> = {
  getAccountInfo: 1500,
  getMultipleAccounts: 1500,
  getBalance: 1500,
  getTokenAccountBalance: 1500,
  getTokenAccountsByOwner: 1500,
  getProgramAccounts: 3000,
  getSlot: 1500,
  getBlockTime: 30_000,
  getBlockHeight: 1500,
  getLatestBlockhash: 2000,
  getSignatureStatuses: 800,
  getEpochInfo: 3000,
  getMinimumBalanceForRentExemption: 60_000,
  getVersion: 60_000,
  getGenesisHash: 600_000,
};

const WINDOW_MS = 10_000;
/** The public devnet endpoint needs gentle pacing; a dedicated RPC (RPC_URL) gets far more room. */
const DEDICATED = !!process.env.RPC_URL;
const MAX_PER_WINDOW = DEDICATED ? 400 : 80;
const MAX_PER_METHOD = DEDICATED ? 200 : 35;
/** How long a request may wait for a pacing slot before it is refused. */
const PACE_DEADLINE_MS = 8_000;
const UPSTREAM_TIMEOUT_MS = 20_000;
/** Per client IP, per instance: batch entries per minute (cache hits included). */
const PER_IP = { name: "rpc-ip", max: 1200, windowMs: 60_000 };
/**
 * Per client IP, per instance: entries that actually reach the upstream (cache misses, batches,
 * sends) per minute. A quarter of the global budget, so one client can't starve everyone else.
 */
const PER_IP_UPSTREAM = {
  name: "rpc-ip-up",
  max: Math.floor(((MAX_PER_WINDOW * 60_000) / WINDOW_MS) / 4),
  windowMs: 60_000,
};

const cache = new Map<string, { at: number; ttl: number; payload: object }>();
const inflight = new Map<string, Promise<UpstreamReply>>();
const sent: { at: number; method: string }[] = [];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class PaceTimeout extends Error {}
class ClientOverBudget extends Error {}
class UpstreamFailure extends Error {}

/** Wait for room for every entry under the global and per-method budgets; throws after the deadline. */
async function pace(methods: string[]): Promise<void> {
  const need = new Map<string, number>();
  for (const m of methods) need.set(m, (need.get(m) ?? 0) + 1);
  const deadline = Date.now() + PACE_DEADLINE_MS;
  for (;;) {
    const now = Date.now();
    while (sent.length && now - sent[0].at > WINDOW_MS) sent.shift();
    let fits = sent.length + methods.length <= MAX_PER_WINDOW;
    if (fits) {
      for (const [m, n] of need) {
        const used = sent.reduce((c, s) => c + (s.method === m ? 1 : 0), 0);
        if (used + n > MAX_PER_METHOD) {
          fits = false;
          break;
        }
      }
    }
    if (fits) {
      for (const m of methods) sent.push({ at: now, method: m });
      return;
    }
    if (now > deadline) throw new PaceTimeout();
    await sleep(150 + Math.random() * 150);
  }
}

type UpstreamReply = { json: unknown };

/** POST to the upstream RPC. Resolves only with a 200 JSON reply; anything else throws without the body. */
async function upstream(body: string, methods: string[]): Promise<UpstreamReply> {
  let status = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await sleep(1000 * attempt + Math.random() * 300);
    await pace(methods);
    const res = await fetch(upstreamRpcUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    status = res.status;
    if (status === 429) {
      await res.body?.cancel().catch(() => {});
      continue;
    }
    if (status !== 200) {
      await res.body?.cancel().catch(() => {});
      throw new UpstreamFailure(`upstream status ${status}`);
    }
    const text = await res.text();
    try {
      return { json: JSON.parse(text) };
    } catch {
      throw new UpstreamFailure("upstream reply is not JSON");
    }
  }
  throw new UpstreamFailure(`upstream status ${status}`);
}

interface RpcRequest {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
}

type RpcId = string | number | null;

const rpcError = (id: RpcId, code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });

const jsonReply = (payload: unknown, status = 200) =>
  new Response(scrubSecrets(JSON.stringify(payload)), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

function safeId(id: unknown): RpcId {
  if (typeof id === "number" && Number.isFinite(id)) return id;
  if (typeof id === "string" && id.length <= 128) return id;
  return null;
}

/** Returns an error message when the entry may not be relayed. */
function rejectReason(r: RpcRequest): string | null {
  if (!r || typeof r !== "object" || Array.isArray(r)) return "Invalid request";
  if (typeof r.method !== "string" || !ALLOWED_METHODS.has(r.method)) return "Method not allowed";
  if (r.params !== undefined && !Array.isArray(r.params)) return "Invalid params";
  if (r.method === "getProgramAccounts") {
    const program = Array.isArray(r.params) ? r.params[0] : undefined;
    if (typeof program !== "string" || !SCANNABLE_PROGRAMS.has(program)) return "Program not allowed";
  }
  return null;
}

/** Keep only the JSON-RPC fields of an upstream entry. */
function shapeEntry(entry: unknown, id: RpcId): object {
  const obj = (entry && typeof entry === "object" ? entry : {}) as { result?: unknown; error?: unknown };
  if ("result" in obj) return { jsonrpc: "2.0", id, result: obj.result };
  if ("error" in obj && obj.error && typeof obj.error === "object") return { jsonrpc: "2.0", id, error: obj.error };
  return rpcError(id, -32603, "Bad upstream reply");
}

function failure(e: unknown, id: RpcId) {
  if (e instanceof ClientOverBudget) return jsonReply(rpcError(id, -32005, "Too many requests"), 429);
  if (e instanceof PaceTimeout) return jsonReply(rpcError(id, -32005, "RPC proxy is busy, retry shortly"), 503);
  console.error("rpc proxy:", redact(e));
  return jsonReply(rpcError(id, -32603, "RPC upstream error"), 502);
}

export async function POST(req: Request) {
  const blocked = guardPost(req);
  if (blocked) return blocked;

  if (Number(req.headers.get("content-length") ?? "0") > MAX_BODY) {
    return jsonReply(rpcError(null, -32600, "Request too large"), 413);
  }
  const body = await req.text();
  if (body.length > MAX_BODY) return jsonReply(rpcError(null, -32600, "Request too large"), 413);

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return jsonReply(rpcError(null, -32700, "Parse error"), 400);
  }

  const entries: RpcRequest[] = Array.isArray(parsed) ? parsed : [parsed as RpcRequest];
  const isBatch = Array.isArray(parsed);
  if (entries.length === 0) return jsonReply(rpcError(null, -32600, "Empty batch"), 400);
  if (entries.length > MAX_BATCH) return jsonReply(rpcError(null, -32600, `Batch too large (max ${MAX_BATCH})`), 413);
  for (const e of entries) {
    const reason = rejectReason(e);
    if (reason) {
      const id = safeId(e && typeof e === "object" ? e.id : null);
      return jsonReply(rpcError(id, reason === "Method not allowed" ? -32601 : -32602, reason), 400);
    }
  }

  if (!takeLocal(PER_IP, clientIp(req), entries.length)) {
    return jsonReply(rpcError(isBatch ? null : safeId(entries[0].id), -32005, "Too many requests"), 429);
  }

  const ip = clientIp(req);
  /** Upstream call charged to this client's share of the budget. */
  const relay = (payload: string, ms: string[]) => {
    if (!takeLocal(PER_IP_UPSTREAM, ip, ms.length)) throw new ClientOverBudget();
    return upstream(payload, ms);
  };

  const methods = entries.map((e) => e.method as string);
  const ids = entries.map((e) => safeId(e.id));
  // Re-serialize only the JSON-RPC fields (upstream ids are indexes), so nothing else reaches the upstream.
  const clean = entries.map((e, i) => ({
    jsonrpc: "2.0",
    id: i,
    method: e.method,
    ...(e.params !== undefined ? { params: e.params } : {}),
  }));

  // ---- batch: paced passthrough, no cache
  if (isBatch) {
    try {
      const { json } = await relay(JSON.stringify(clean), methods);
      if (!Array.isArray(json)) throw new UpstreamFailure("upstream batch reply is not an array");
      const byId = new Map<unknown, unknown>();
      for (const item of json) if (item && typeof item === "object") byId.set((item as { id?: unknown }).id, item);
      return jsonReply(clean.map((c, i) => shapeEntry(byId.get(c.id), ids[i])));
    } catch (e) {
      return failure(e, null);
    }
  }

  // ---- single request
  const single = clean[0];
  const id = ids[0];
  const method = methods[0];
  const ttl = CACHE_TTL_MS[method];
  try {
    if (!ttl) {
      const { json } = await relay(JSON.stringify(single), methods);
      return jsonReply(shapeEntry(json, id));
    }

    const key = `${method}:${JSON.stringify(single.params ?? null)}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < hit.ttl) return jsonReply({ jsonrpc: "2.0", id, ...hit.payload });

    let p = inflight.get(key);
    if (!p) {
      p = relay(JSON.stringify(single), methods);
      inflight.set(key, p);
      p.finally(() => inflight.delete(key)).catch(() => {});
    }
    const { json } = await p;
    const shaped = shapeEntry(json, id) as { result?: unknown; error?: unknown };
    if ("result" in shaped) {
      cache.set(key, { at: Date.now(), ttl, payload: { result: shaped.result } });
      if (cache.size > 2000) cache.clear();
    }
    return jsonReply(shaped);
  } catch (e) {
    return failure(e, id);
  }
}
