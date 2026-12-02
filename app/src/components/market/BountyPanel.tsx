"use client";
import { useState } from "react";
import BN from "bn.js";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { buildFundBounty, type MetaView } from "@/lib/verdict";
import { useTx } from "@/components/TxProvider";
import type { Balances } from "@/hooks/useVerdict";
import { fmtUsdc, parseAmount } from "@/lib/format";
import { MUSDC_MINT } from "@/lib/constants";

/**
 * Resolution bounty: anyone can top it up until the market resolves. It is paid
 * to whoever was right: the proposer, or the challenger who caught a wrong proposal.
 */
export function BountyPanel({
  meta,
  fees,
  balances,
}: {
  meta: MetaView;
  fees: BN | null;
  balances: Balances | undefined;
}) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const { run, notify, busy } = useTx();
  const [amount, setAmount] = useState("5");
  const resolved = meta.status === "resolved";
  const pendingFees = resolved ? new BN(0) : (fees ?? new BN(0));
  const total = meta.bounty.add(pendingFees);
  const usdc = balances?.tokens[MUSDC_MINT.toBase58()];
  // Disputes settled before the v2.1 rules paid the bounty into the juror pool instead.
  const paidToJurors = meta.disputed && meta.jurorPool.gt(meta.bondAmount.sub(meta.bondAmount.divn(2)));

  async function fund() {
    const value = parseAmount(amount);
    if (!Number.isFinite(value) || value <= 0) return notify("error", "Enter an amount", "The bounty top-up must be above 0 mUSDC.");
    const raw = new BN(Math.round(value * 1e6));
    if (usdc !== undefined && BigInt(raw.toString()) > usdc) {
      return notify("error", "Not enough mUSDC", "Use “Get test mUSDC” in the header (demo wallets: “Top up” in the demo bar).");
    }
    if (!publicKey) return;
    await run("Fund bounty", () => buildFundBounty(connection, meta, publicKey, raw));
  }

  return (
    <section className="panel">
      <h2 className="panel-title">Resolution bounty</h2>
      <p className="num" style={{ fontSize: "1.6rem", margin: "0 0 4px" }}>
        {fmtUsdc(total)} <span className="small muted">mUSDC</span>
      </p>
      <p className="small muted" style={{ marginTop: 0 }}>
        {resolved ? (
          <>
            Paid out at resolution
            {paidToJurors ? " to the majority jurors" : meta.disputed ? " to the party the jury backed" : " to the proposer"}.
          </>
        ) : (
          <>
            {fmtUsdc(meta.bounty)} funded
            {pendingFees.gtn(0) && <> + {fmtUsdc(pendingFees)} pm-AMM creator fees, swept in at finalize</>}. Goes to
            whoever was right: the proposer if unchallenged, otherwise the side the jury backs. Aborted disputes add
            20% of each bond to it.
          </>
        )}
      </p>
      {!resolved && publicKey && (
        <div className="amount-row">
          <input
            className="input num"
            inputMode="decimal"
            aria-label="Bounty top-up in mUSDC"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <button className="btn btn-quiet" disabled={!!busy} onClick={fund}>
            Fund bounty
          </button>
        </div>
      )}
    </section>
  );
}
