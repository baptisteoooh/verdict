import { serverConnection } from "@/lib/server/env";
import { clientIp, guardPost, readJson } from "@/lib/server/guard";
import { take, type Limit } from "@/lib/server/ratelimit";
import { robotTrades } from "@/lib/server/robots";
import { fetchMetaByPmMarket } from "@/lib/verdict";
import { exclusive, fail, parseKey, robotError } from "../_shared";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const PER_IP: Limit = { name: "demo-trade-ip", max: 20, windowMs: 10 * 60_000 };
const GLOBAL: Limit = {
  name: "demo-trade-hour",
  max: 120,
  windowMs: 60 * 60_000,
};

/** Robots Ana and Ben trade on an open Verdict market (after a visitor creates one or buys). */
export async function POST(req: Request) {
  const blocked = guardPost(req);
  if (blocked) return blocked;
  const body = await readJson<{ market?: unknown; against?: unknown }>(req);
  const market = parseKey(body?.market);
  if (!market) return fail("Send a market address.");
  const against =
    body?.against === "yes" || body?.against === "no"
      ? body.against
      : undefined;
  if (!(await take(PER_IP, clientIp(req))).ok)
    return fail("Too many demo requests from your network.", 429);
  const connection = serverConnection();
  const meta = await fetchMetaByPmMarket(connection, market).catch(() => null);
  if (!meta || meta.status !== "open" || meta.endTs < Date.now() / 1000 + 60)
    return fail("Robots only trade on open Verdict markets.");
  if (!(await take(GLOBAL, "all")).ok)
    return fail("The robots are resting. Try again later.", 429);
  try {
    const trades = await exclusive(`trade:${market.toBase58()}`, () =>
      robotTrades(connection, market, against),
    );
    return Response.json({ trades: trades ?? [] });
  } catch (e) {
    return robotError("trade", e);
  }
}
