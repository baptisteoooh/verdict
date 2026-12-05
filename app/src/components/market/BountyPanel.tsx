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
  compact = false,
}: {
  meta: MetaView;
  fees: BN | null;
  balances: Balances | undefined;
  /** Inside a fold whose summary already shows the amount: drop the title and the big figure. */
  compact?: boolean;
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
    <section className={compact ? "bounty-compact" : "panel"}>
      {!compact && (
        <>
          <h2 className="panel-title">Bounty</h2>
          <p className="bounty-amt">
            {fmtUsdc(total)} <small>mUSDC</small>
          </p>
        </>
      )}
      <p className="bounty-text">
        {resolved ? (
          <>
            Paid out at resolution
            {paidToJurors ? " to the majority jurors" : meta.disputed ? " to the party the jury backed" : " to the proposer"}.
          </>
        ) : (
          <>
            Paid to whoever was right about the outcome: the proposer if nobody challenges, otherwise the side the jury
            backs. It grows with every trade
            {pendingFees.gtn(0) && <> ({fmtUsdc(pendingFees)} mUSDC of trading fees are added when the market settles)</>}.
          </>
        )}
      </p>
      {!resolved && publicKey && (
        <details className="trade-more">
          <summary>Add to the bounty</summary>
        <div className="amount-row">
          <input
            className="input num"
            inputMode="decimal"
            aria-label="Bounty top-up in mUSDC"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <button className="btn btn-quiet" disabled={!!busy} onClick={fund}>
            Add
          </button>
        </div>
        </details>
      )}
    </section>
  );
}
