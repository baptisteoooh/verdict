import "server-only";

/**
 * Client IP for rate limiting. On Vercel, `x-real-ip` and
 * `x-vercel-forwarded-for` are set by the edge and can't be forged by the
 * client; elsewhere, the last `x-forwarded-for` entry is the one added by the
 * closest proxy.
 */
export function clientIp(req: Request): string {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const vercel = req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercel) return vercel;
  const fwd = req.headers
    .get("x-forwarded-for")
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return fwd?.length ? fwd[fwd.length - 1] : "local";
}

function extraOrigins(): Set<string> {
  return new Set(
    (process.env.ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((s) => s.trim().replace(/\/+$/, "").toLowerCase())
      .filter(Boolean),
  );
}

const reject = (error: string, status: number) => Response.json({ error }, { status });

/**
 * Same-origin JSON guard for POST routes. Returns a rejection Response, or
 * null when the request may proceed.
 *  - Content-Type must be application/json (cross-site forms can't send it
 *    without a CORS preflight, which these routes never grant).
 *  - Sec-Fetch-Site, when present, must be same-origin or none.
 *  - Origin, when present, must match the request host or ALLOWED_ORIGINS.
 */
export function guardPost(req: Request): Response | null {
  const type = req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") return reject("Content-Type must be application/json.", 415);

  const site = req.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (site && site !== "same-origin" && site !== "none") return reject("Cross-site request refused.", 403);

  const origin = req.headers.get("origin")?.trim();
  if (origin) {
    let originHost: string;
    let normalized: string;
    try {
      const u = new URL(origin);
      originHost = u.host.toLowerCase();
      normalized = u.origin.toLowerCase();
    } catch {
      return reject("Cross-site request refused.", 403);
    }
    const hosts = [req.headers.get("x-forwarded-host"), req.headers.get("host")]
      .flatMap((h) => (h ?? "").split(","))
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    if (!hosts.includes(originHost) && !extraOrigins().has(normalized)) {
      return reject("Cross-site request refused.", 403);
    }
  }
  return null;
}

/** Read a JSON body with a byte cap. Returns undefined when it is too large or not JSON. */
export async function readJson<T>(req: Request, maxBytes = 16 * 1024): Promise<T | undefined> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return undefined;
  const text = await req.text();
  if (text.length > maxBytes) return undefined;
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}
