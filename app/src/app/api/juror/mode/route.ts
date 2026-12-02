import { attesterKeypair, isWorldIdMock, worldRpConfig } from "@/lib/server/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Tells the client which juror registration path is available. No secrets. */
export async function GET() {
  const rp = worldRpConfig();
  return Response.json({
    mock: isWorldIdMock(),
    worldId: rp !== null,
    rpId: rp?.rpId ?? null,
    attester: attesterKeypair()?.publicKey.toBase58() ?? null,
  });
}
