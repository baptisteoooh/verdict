import { after } from "next/server";
import { serverConnection } from "@/lib/server/env";
import { clientIp, guardPost, readJson } from "@/lib/server/guard";
import { take, type Limit } from "@/lib/server/ratelimit";
import {
  claimChallengeCase,
  juryCaseFor,
  refillChallengePool,
  tradeCase,
} from "@/lib/server/robots";
import { fetchJuror } from "@/lib/verdict";
import { fail, parseKey, robotError } from "../_shared";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const PER_IP: Limit = { name: "demo-case-ip", max: 30, windowMs: 10 * 60_000 };
/** Each new case market costs the demo ~0.045 devnet SOL: cap them globally. */
/** Kept far under CASES_HOUR so one visitor can't use up the demo for everyone. */
const IP_CASES_HOUR: Limit = {
  name: "demo-case-ip-hour",
  max: 8,
  windowMs: 60 * 60_000,
};
const CASES_HOUR: Limit = {
  name: "demo-case-hour",
  max: 40,
  windowMs: 60 * 60_000,
};

/**
 * The market a demo role plays on:
 *  - trade: the long-running market the trader buys into;
 *  - challenge: a closed market where Robot Dana just proposed the wrong answer (or the time the
 *    next one closes);
 *  - jury: a market the visitor (a registered juror) can judge, opened for them if needed.
 */
export async function POST(req: Request) {
  const blocked = guardPost(req);
  if (blocked) return blocked;
  const body = await readJson<{ kind?: unknown; wallet?: unknown }>(req);
  const kind = body?.kind;
  if (kind !== "trade" && kind !== "challenge" && kind !== "jury")
    return fail("Unknown case.");
  if (!(await take(PER_IP, clientIp(req))).ok)
    return fail(
      "Too many demo requests from your network. Try again in a few minutes.",
      429,
    );

  const connection = serverConnection();
  try {
    if (kind === "trade")
      return Response.json({
        market: (await tradeCase(connection)).toBase58(),
      });

    if (!(await take(IP_CASES_HOUR, clientIp(req))).ok)
      return fail(
        "You’ve opened a lot of demo cases this hour. Try again a bit later.",
        429,
      );
    if (!(await take(CASES_HOUR, "all")).ok)
      return fail("The demo is busy. Try again in a few minutes.", 429);
    if (kind === "challenge") {
      const { market, readyAt } = await claimChallengeCase(connection);
      after(() =>
        refillChallengePool(serverConnection()).catch((e) =>
          robotError("refill", e),
        ),
      );
      return Response.json({ market: market.toBase58(), readyAt });
    }

    const wallet = parseKey(body?.wallet);
    if (!wallet) return fail("Send your wallet address.");
    const juror = await fetchJuror(connection, wallet);
    if (!juror) return fail("Register as a juror first.", 409);
    const market = await juryCaseFor(connection, juror.registeredTs, wallet);
    return Response.json({ market: market.toBase58() });
  } catch (e) {
    return robotError(`case ${kind}`, e);
  }
}
