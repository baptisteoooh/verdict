import { upstreamRpcUrl } from "@/lib/server/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 256 * 1024;

/*
 * JSON-RPC passthrough so the upstream API key never reaches the browser.
 *
 * The public devnet endpoint allows ~100 requests / 10 s per IP and ~40 per
 * method, and answers 429 beyond that. Every open page polls, so the proxy:
 *   - serves identical read requests from a short cache and coalesces
 *     concurrent duplicates (several components poll the same accounts),
 *   - paces upstream calls under those limits instead of bursting,
 *   - retries a 429 once or twice with backoff.
 */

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
};

const WINDOW_MS = 10_000;
const MAX_PER_WINDOW = 80;
const MAX_PER_METHOD = 35;

const cache = new Map<string, { at: number; ttl: number; status: number; result: unknown }>();
const inflight = new Map<string, Promise<{ status: number; json: unknown }>>();
const sent: { at: number; method: string }[] = [];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait for a slot under the global and per-method request budgets. */
async function pace(method: string): Promise<void> {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const now = Date.now();
    while (sent.length && now - sent[0].at > WINDOW_MS) sent.shift();
    const sameMethod = sent.reduce((n, s) => n + (s.method === method ? 1 : 0), 0);
    if ((sent.length < MAX_PER_WINDOW && sameMethod < MAX_PER_METHOD) || now > deadline) {
      sent.push({ at: now, method });
      return;
    }
    await sleep(150 + Math.random() * 150);
  }
}

async function upstream(body: string, method: string): Promise<{ status: number; json: unknown; text: string }> {
  let last: Response | null = null;
  let text = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await sleep(1000 * attempt + Math.random() * 300);
    await pace(method);
    last = await fetch(upstreamRpcUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      cache: "no-store",
    });
    text = await last.text();
    if (last.status !== 429) break;
  }
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* non-JSON error page */
  }
  return { status: last!.status, json, text };
}

interface RpcRequest {
  jsonrpc?: string;
  id?: unknown;
  method?: string;
  params?: unknown;
}

export async function POST(req: Request) {
  const body = await req.text();
  if (body.length > MAX_BODY) {
    return Response.json({ error: "Request too large" }, { status: 413 });
  }
  let parsed: RpcRequest | RpcRequest[] | null = null;
  try {
    parsed = JSON.parse(body);
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }

  try {
    // Batches and writes go straight through (paced).
    const single = !Array.isArray(parsed) && parsed ? parsed : null;
    const method = single?.method ?? "batch";
    const ttl = single ? CACHE_TTL_MS[method] : undefined;
    if (!single || !ttl) {
      const r = await upstream(body, method);
      return new Response(r.text, { status: r.status, headers: { "Content-Type": "application/json" } });
    }

    const key = `${method}:${JSON.stringify(single.params ?? null)}`;
    const hit = cache.get(key);
    const reply = (status: number, result: unknown) =>
      Response.json({ ...(result as object), jsonrpc: "2.0", id: single.id ?? null }, { status });
    if (hit && Date.now() - hit.at < hit.ttl) return reply(hit.status, hit.result);

    let p = inflight.get(key);
    if (!p) {
      p = upstream(body, method).then(({ status, json }) => ({ status, json }));
      inflight.set(key, p);
      p.finally(() => inflight.delete(key)).catch(() => {});
    }
    const { status, json } = await p;
    const obj = (json ?? {}) as { result?: unknown; error?: unknown };
    const payload = "result" in obj ? { result: obj.result } : { error: obj.error ?? { code: -32000, message: "Bad upstream reply" } };
    if (status === 200 && "result" in obj) {
      cache.set(key, { at: Date.now(), ttl, status, result: payload });
      if (cache.size > 2000) cache.clear();
    }
    return reply(status, payload);
  } catch {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32000, message: "RPC upstream unreachable" } },
      { status: 502 },
    );
  }
}
