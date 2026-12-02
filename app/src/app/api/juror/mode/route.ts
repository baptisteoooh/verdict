import { attesterKeypair, isWorldIdMock, worldRpConfig } from "@/lib/server/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Tells the client which juror registration path is available. No secrets. */
export async function GET() {
  const rp = worldRpConfig();
  const mock = isWorldIdMock();
  return Response.json({
    /** Preferred path: real World ID when configured, else dev mode (mock), else none. */
    mode: rp ? "world-id" : mock ? "mock" : "disabled",
    mock,
    worldId: rp !== null,
    rpId: rp?.rpId ?? null,
    attester: attesterKeypair()?.publicKey.toBase58() ?? null,
  });
}
