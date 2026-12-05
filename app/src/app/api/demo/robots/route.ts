import { robotKey, RobotsUnavailable } from "@/lib/server/robots";
import type { RobotName } from "@/lib/demo/cases";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NAMES: RobotName[] = ["maker", "ana", "ben", "dana", "eli", "kai", "lou"];

/** The robots' public addresses, so the demo page can read their votes on-chain. */
export function GET() {
  try {
    return Response.json(
      Object.fromEntries(NAMES.map((n) => [n, robotKey(n).toBase58()])),
      {
        headers: { "Cache-Control": "public, max-age=3600" },
      },
    );
  } catch (e) {
    if (e instanceof RobotsUnavailable)
      return Response.json({ error: e.message }, { status: 503 });
    throw e;
  }
}
