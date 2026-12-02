import { signRequest } from "@worldcoin/idkit/signing";
import { worldRpConfig } from "@/lib/server/env";
import { clientIp } from "@/lib/server/guard";
import { takeLocal } from "@/lib/server/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTION = process.env.NEXT_PUBLIC_WORLD_ACTION?.trim() || "verdict-juror";

/** Signs a short-lived World ID 4.0 RP context for the IDKit request. */
export async function GET(req: Request) {
  if (!takeLocal({ name: "rp-context-ip", max: 30, windowMs: 60_000 }, clientIp(req))) {
    return Response.json({ error: "Too many requests. Try again in a minute." }, { status: 429 });
  }
  const rp = worldRpConfig();
  if (!rp) {
    return Response.json(
      { error: "World ID is not configured on this server." },
      { status: 503 },
    );
  }
  const sig = signRequest({ action: ACTION, signingKeyHex: rp.signingKey, ttl: 300 });
  return Response.json({
    rp_id: rp.rpId,
    nonce: sig.nonce,
    created_at: sig.createdAt,
    expires_at: sig.expiresAt,
    signature: sig.sig,
  });
}
