import { PublicKey } from "@solana/web3.js";
import { clientIp, guardPost, readJson } from "@/lib/server/guard";
import { take, type Limit } from "@/lib/server/ratelimit";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";

// The upstream faucet allows one claim per wallet per hour; don't let one client hammer it through us.
const PER_IP: Limit = { name: "faucet-ip", max: 20, windowMs: 60 * 60_000 };
const PER_WALLET: Limit = { name: "faucet-wallet", max: 2, windowMs: 60 * 60_000 };

const fail = (error: string, status = 400) => Response.json({ error }, { status });

/** Proxies the pm-AMM devnet mUSDC faucet (1000 mUSDC, once per hour per wallet). */
export async function POST(req: Request) {
  const blocked = guardPost(req);
  if (blocked) return blocked;

  const body = await readJson<{ wallet?: unknown }>(req);
  let wallet: string;
  try {
    if (typeof body?.wallet !== "string" || body.wallet.length > 64) throw new Error("bad wallet");
    wallet = new PublicKey(body.wallet).toBase58();
  } catch {
    return fail("Send a valid wallet address.");
  }

  const ip = await take(PER_IP, clientIp(req));
  if (!ip.ok) return fail("Too many faucet requests from your network. Try again later.", 429);
  const perWallet = await take(PER_WALLET, wallet);
  if (!perWallet.ok) return fail("The faucet allows one claim per hour per wallet. Try again later.", 429);

  try {
    const res = await fetch(FAUCET_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wallet }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    let data: unknown = null;
    try {
      data = JSON.parse((await res.text()).slice(0, 8192));
    } catch {
      /* ignore non-JSON bodies */
    }
    if (!res.ok) {
      const msg =
        res.status === 429
          ? "The faucet allows one claim per hour per wallet. Try again later."
          : `The faucet could not complete the claim (${res.status}).`;
      return fail(msg, res.status === 429 ? 429 : 502);
    }
    const sig = (data as { signature?: unknown } | null)?.signature;
    return Response.json({ ok: true, ...(typeof sig === "string" && sig.length <= 100 ? { signature: sig } : {}) });
  } catch {
    return fail("The faucet is unreachable right now.", 502);
  }
}
