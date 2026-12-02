import { signRequest } from "@worldcoin/idkit/signing";
import { worldRpConfig } from "@/lib/server/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTION = process.env.NEXT_PUBLIC_WORLD_ACTION ?? "verdict-juror";

/** Signs a short-lived World ID 4.0 RP context for the IDKit request. */
export async function GET() {
  const rp = worldRpConfig();
  if (!rp) {
    return Response.json(
      { error: "World ID is not configured on this server (WORLD_RP_ID / WORLD_RP_SIGNING_KEY)." },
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
