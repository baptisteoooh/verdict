"use client";
import { useRef, useState } from "react";
import { IDKitErrorCodes, IDKitRequestWidget, orbLegacy, type IDKitResult, type RpContext } from "@worldcoin/idkit";
import { WORLD_ACTION, WORLD_APP_ID, WORLD_ENV } from "@/lib/constants";

export interface RegisterResponse {
  tx: string;
  lastValidBlockHeight: number;
  devMode: boolean;
}

/**
 * Opens the World ID flow (QR / World App / simulator on staging). The proof's
 * signal is the wallet address, so the server can bind it to that wallet.
 * The server verifies the proof and returns a register_juror transaction
 * co-signed by the attester; `onRegistered` signs and sends it.
 */
export function WorldIdButton({
  wallet,
  disabled,
  onRegistered,
  onError,
}: {
  wallet: string;
  disabled?: boolean;
  onRegistered: (r: RegisterResponse) => void;
  onError: (msg: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [rpContext, setRpContext] = useState<RpContext | null>(null);
  const [loading, setLoading] = useState(false);
  const pending = useRef<RegisterResponse | null>(null);

  async function start() {
    setLoading(true);
    try {
      const res = await fetch("/api/worldid/rp-context", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "World ID is unavailable.");
      setRpContext(data as RpContext);
      setOpen(true);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify(result: IDKitResult) {
    let message: string;
    try {
      const res = await fetch("/api/juror/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wallet, result }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.tx) {
        pending.current = data as RegisterResponse;
        return;
      }
      message = data.error ?? `Verification failed (${res.status}).`;
    } catch (e) {
      message = e instanceof Error ? e.message : String(e);
    }
    // The widget only shows a generic "contact the website owner" screen and
    // sits above the toasts: close it so the server's reason is visible.
    onError(message);
    setOpen(false);
    throw new Error(message);
  }

  return (
    <>
      <button className="btn btn-primary btn-lg btn-block" onClick={start} disabled={disabled || loading}>
        {loading ? "Preparing World ID…" : "Verify with World ID"}
      </button>
      {rpContext && (
        <IDKitRequestWidget
          open={open}
          onOpenChange={setOpen}
          app_id={WORLD_APP_ID}
          action={WORLD_ACTION}
          rp_context={rpContext}
          allow_legacy_proofs
          environment={WORLD_ENV}
          preset={orbLegacy({ signal: wallet })}
          handleVerify={handleVerify}
          onSuccess={() => {
            if (pending.current) onRegistered(pending.current);
            pending.current = null;
          }}
          onError={(code) => {
            // Server rejections are already reported by handleVerify.
            if (code !== IDKitErrorCodes.FailedByHostApp) onError(`World ID error: ${code}`);
          }}
        />
      )}
    </>
  );
}
