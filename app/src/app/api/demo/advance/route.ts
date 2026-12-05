import { serverConnection } from "@/lib/server/env";
import { clientIp, guardPost, readJson } from "@/lib/server/guard";
import { take, type Limit } from "@/lib/server/ratelimit";
import { advanceCase } from "@/lib/server/robots";
import { exclusive, fail, parseKey, robotError } from "../_shared";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** The page calls this every few seconds while a case is under way. */
const PER_IP: Limit = {
  name: "demo-advance-ip",
  max: 400,
  windowMs: 10 * 60_000,
};

/** Let the robots make their next move on a demo case (propose, challenge, vote, settle). */
export async function POST(req: Request) {
  const blocked = guardPost(req);
  if (blocked) return blocked;
  const body = await readJson<{ market?: unknown; wallet?: unknown }>(req);
  const market = parseKey(body?.market);
  if (!market) return fail("Send a market address.");
  const visitor = parseKey(body?.wallet) ?? undefined;
  if (!(await take(PER_IP, clientIp(req))).ok)
    return fail("Too many demo requests from your network.", 429);
  try {
    const moves = await exclusive(market.toBase58(), () =>
      advanceCase(serverConnection(), market, visitor),
    );
    return Response.json({ moves: moves ?? [], busy: moves === null });
  } catch (e) {
    if (e instanceof Error && e.message === "Not a demo case.")
      return fail(e.message, 404);
    return robotError("advance", e);
  }
}
