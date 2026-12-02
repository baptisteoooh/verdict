import "server-only";

/*
 * Fixed-window counters. With Upstash Redis (or Vercel KV) configured, the
 * counters are shared by every serverless instance through the Upstash REST
 * API; otherwise, or if Redis can't be reached, they live in this instance's
 * memory (reset on cold start).
 *
 *   UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
 *   or KV_REST_API_URL + KV_REST_API_TOKEN (Vercel KV)
 */

export interface Limit {
  /** Counter family, e.g. "fund-ip". */
  name: string;
  max: number;
  windowMs: number;
}

export interface Ticket {
  ok: boolean;
  count: number;
  /** Undo this hit (e.g. when the guarded action failed). */
  release: () => Promise<void>;
}

const REDIS_TIMEOUT_MS = 2000;

function redisConfig(): { url: string; token: string } | null {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL)?.trim();
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN)?.trim();
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

export function sharedLimiterEnabled(): boolean {
  return redisConfig() !== null;
}

async function redisPipeline(cmds: (string | number)[][]): Promise<unknown[] | null> {
  const cfg = redisConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(`${cfg.url}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(cmds),
      cache: "no-store",
      signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const out = (await res.json()) as { result?: unknown; error?: string }[];
    if (!Array.isArray(out) || out.some((r) => r?.error)) throw new Error("command error");
    return out.map((r) => r.result);
  } catch (e) {
    // Never log the URL or token.
    console.error("rate limiter: shared store unavailable, using memory:", e instanceof Error ? e.name : "error");
    return null;
  }
}

// ------------------------------------------------------------------ memory

const memory = new Map<string, { count: number; expires: number }>();

function memoryHit(key: string, windowMs: number, now: number): number {
  if (memory.size > 10_000) {
    for (const [k, v] of memory) if (v.expires <= now) memory.delete(k);
    if (memory.size > 10_000) memory.clear();
  }
  const cur = memory.get(key);
  if (!cur || cur.expires <= now) {
    memory.set(key, { count: 1, expires: now + windowMs });
    return 1;
  }
  cur.count += 1;
  return cur.count;
}

function memoryRelease(key: string): void {
  const cur = memory.get(key);
  if (cur && cur.count > 0) cur.count -= 1;
}

// ------------------------------------------------------------------ public

/**
 * Count one hit against `limit` for `id`. The in-memory counter is bumped
 * synchronously (before the first await), so concurrent requests on one
 * instance can't all pass the same check; with Redis, INCR is atomic across
 * instances. A hit over the limit is rolled back automatically.
 */
export async function take(limit: Limit, id: string): Promise<Ticket> {
  const now = Date.now();
  const windowIdx = Math.floor(now / limit.windowMs);
  const key = `rl:${limit.name}:${id}:${windowIdx}`;

  // Always count locally too: it is the synchronous guard for this instance.
  const local = memoryHit(key, limit.windowMs, now);
  const releaseLocal = async () => memoryRelease(key);

  if (local > limit.max) {
    memoryRelease(key);
    return { ok: false, count: local, release: async () => {} };
  }

  const res = await redisPipeline([
    ["INCR", key],
    ["PEXPIRE", key, limit.windowMs * 2],
  ]);
  if (!res) return { ok: true, count: local, release: releaseLocal };

  const count = Number(res[0]);
  const release = async () => {
    memoryRelease(key);
    await redisPipeline([["DECR", key]]);
  };
  if (!Number.isFinite(count) || count > limit.max) {
    await release();
    return { ok: false, count, release: async () => {} };
  }
  return { ok: true, count, release };
}

/**
 * Instance-local counter only (no network round trip), for hot paths such as
 * the RPC proxy. `weight` counts several units at once.
 */
export function takeLocal(limit: Limit, id: string, weight = 1): boolean {
  const now = Date.now();
  const key = `rl:${limit.name}:${id}:${Math.floor(now / limit.windowMs)}`;
  let count = 0;
  for (let i = 0; i < weight; i++) count = memoryHit(key, limit.windowMs, now);
  if (count > limit.max) {
    for (let i = 0; i < weight; i++) memoryRelease(key);
    return false;
  }
  return true;
}

/** Take several limits; if any is exceeded, release the ones already taken. */
export async function takeAll(entries: [Limit, string][]): Promise<{ ok: boolean; failed?: Limit; release: () => Promise<void> }> {
  const taken: Ticket[] = [];
  const releaseAll = async () => {
    await Promise.all(taken.map((t) => t.release()));
  };
  for (const [limit, id] of entries) {
    const t = await take(limit, id);
    if (!t.ok) {
      await releaseAll();
      return { ok: false, failed: limit, release: async () => {} };
    }
    taken.push(t);
  }
  return { ok: true, release: releaseAll };
}
