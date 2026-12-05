"use client";
import { useMemo, useState } from "react";
import BN from "bn.js";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import type { SwapDirection } from "@pm-amm/sdk";
import type { MetaView } from "@/lib/verdict";
import { buildDepositLiquidity, buildSwap, quote, type PmMarketView } from "@/lib/pmamm";
import { useTx } from "@/components/TxProvider";
import { fmtAmount, fmtCents, parseAmount } from "@/lib/format";
import { MUSDC_MINT } from "@/lib/constants";
import type { Balances } from "@/hooks/useVerdict";
import { useNow } from "@/hooks/useClock";

const SLIPPAGES = [0.005, 0.01, 0.02, 0.05];

export function TradePanel({
  meta,
  pm,
  balances,
  trading,
}: {
  meta: MetaView;
  pm: PmMarketView;
  balances: Balances | undefined;
  trading: boolean;
}) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const [mode, setMode] = useState<"buy" | "sell">("buy");
  const [side, setSide] = useState<"yes" | "no">("yes");
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState(0.01);
  const [lpAmount, setLpAmount] = useState("50");
  const now = useNow();
  // Re-quote every few seconds: liquidity decays with time to expiry.
  const quoteTs = Math.floor(now / 5) * 5 + 5;

  const usdc = balances ? Number(balances.tokens[MUSDC_MINT.toBase58()] ?? BigInt(0)) / 1e6 : 0;
  const held = (s: "yes" | "no") =>
    balances ? Number(balances.tokens[(s === "yes" ? meta.yesMint : meta.noMint).toBase58()] ?? BigInt(0)) / 1e6 : 0;
  const amt = parseAmount(amount);
  const max = mode === "buy" ? usdc : held(side);

  const q = useMemo(
    () => (Number.isFinite(amt) && amt > 0 ? quote(pm, side, mode, Math.floor(amt * 1e6), quoteTs) : null),
    [pm, side, mode, amt, quoteTs],
  );

  const price = side === "yes" ? pm.yesPrice : 1 - pm.yesPrice;
  const canTrade = trading && pm.hasLiquidity;
  const tooMuch = balances !== undefined && amt > max + 1e-9;
  const SIDE = side.toUpperCase();
  const OTHER = side === "yes" ? "NO" : "YES";
  // Each share pays 1 mUSDC if its side wins, so the payout equals the shares received.
  const payout = q ? q.output / 1e6 : 0;

  async function submit() {
    if (!publicKey || !q) return;
    const direction: SwapDirection =
      mode === "buy" ? (side === "yes" ? "usdcToYes" : "usdcToNo") : side === "yes" ? "yesToUsdc" : "noToUsdc";
    const amountIn = new BN(Math.floor(amt * 1e6));
    const minOut = new BN(Math.max(0, Math.floor(q.output * (1 - slippage))));
    const label = `${mode === "buy" ? "Buy" : "Sell"} ${side.toUpperCase()}`;
    const sig = await run(label, () => buildSwap(connection, pm, publicKey, direction, amountIn, minOut));
    if (sig) setAmount("");
  }

  async function addLiquidity() {
    if (!publicKey) return;
    const v = parseAmount(lpAmount);
    if (!(v > 0)) return;
    await run("Add liquidity", () =>
      buildDepositLiquidity(connection, pm.address, publicKey, new BN(Math.floor(v * 1e6))),
    );
  }

  if (!trading) {
    return (
      <div className="panel">
        <h2 className="panel-title">Trading closed</h2>
        <p className="muted small" style={{ margin: 0 }}>
          The market stopped trading at its end time. What happens next is on the resolution timeline.
        </p>
      </div>
    );
  }

  return (
    <div className="panel">
      <h2 className="panel-title">Trade</h2>
      {!pm.hasLiquidity ? (
        <p className="callout callout-warn" style={{ marginTop: 0 }}>
          This market has no liquidity yet. Seed it below so traders can buy and sell.
        </p>
      ) : (
        <div className="trade-grid">
          <div className="trade-pick">
          <div className="tabs trade-tabs" role="group" aria-label="Buy or sell" data-mode={mode}>
            <button aria-pressed={mode === "buy"} onClick={() => setMode("buy")}>
              Buy
            </button>
            <button aria-pressed={mode === "sell"} onClick={() => setMode("sell")}>
              Sell
            </button>
          </div>
          <div className="side-pick" role="group" aria-label="Outcome">
            <button className="yes" aria-pressed={side === "yes"} onClick={() => setSide("yes")}>
              Yes <span className="num">{fmtCents(pm.yesPrice)}</span>
              <small className="per">a share</small>
            </button>
            <button className="no" aria-pressed={side === "no"} onClick={() => setSide("no")}>
              No <span className="num">{fmtCents(1 - pm.yesPrice)}</span>
              <small className="per">a share</small>
            </button>
          </div>
          </div>
          <div className="trade-form" key={mode}>
          <div className="field" style={{ marginBottom: 8 }}>
            <label htmlFor="amt">{mode === "buy" ? "Spend (mUSDC)" : `Sell (${side.toUpperCase()} tokens)`}</label>
            <div className="amount-row">
              <input
                id="amt"
                className="input num"
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <button type="button" className="chip" onClick={() => setAmount(String(Math.floor(max * 100) / 100))}>
                Max
              </button>
            </div>
            <span className="hint">
              Available: <span className="num">{fmtAmount(max)}</span> {mode === "buy" ? "mUSDC" : side.toUpperCase()}
            </span>
          </div>

          {mode === "buy" ? (
            <div className="trade-outcome" aria-live="polite">
              <div className={`to-row is-${side}`}>
                <span>If {SIDE} wins</span>
                <b className="num">
                  {q ? `+${fmtAmount(payout - amt)}` : "—"} <small>mUSDC</small>
                </b>
                <small>{q ? `You get ${fmtAmount(payout)} mUSDC back` : "Enter an amount"}</small>
              </div>
              <div className="to-row is-lose">
                <span>If {OTHER} wins</span>
                <b className="num">
                  {q ? `−${fmtAmount(amt)}` : "—"} <small>mUSDC</small>
                </b>
                <small>You lose what you paid</small>
              </div>
            </div>
          ) : (
            <dl className="kv summary">
              <dt>You receive about</dt>
              <dd className="num">{q ? `${fmtAmount(q.output / 1e6)} mUSDC` : "—"}</dd>
              <dt>Price per share</dt>
              <dd className="num">{q ? fmtCents(q.avgPrice) : fmtCents(price)}</dd>
            </dl>
          )}
          <p className="trade-explain">
            {mode === "buy" ? (
              q ? (
                <>
                  You buy {fmtAmount(payout)} {SIDE} shares at about {fmtCents(q.avgPrice)} each. Each share pays 1 mUSDC if{" "}
                  {SIDE} wins, nothing if {OTHER} wins.
                </>
              ) : (
                <>
                  A {SIDE} share costs {fmtCents(price)} and pays 1 mUSDC if {SIDE} wins, nothing otherwise.
                </>
              )
            ) : (
              <>Selling now locks in the current price; you no longer win or lose on this outcome.</>
            )}
          </p>
          <details className="trade-more">
            <summary>Max slippage {slippage * 100}%</summary>
            <span className="seg" role="group" aria-label="Max slippage">
              {SLIPPAGES.map((s) => (
                <button key={s} type="button" className="chip" aria-pressed={slippage === s} onClick={() => setSlippage(s)}>
                  {s * 100}%
                </button>
              ))}
            </span>
          </details>
          <button
            className={`btn btn-lg btn-block ${side === "yes" ? "btn-yes" : "btn-no"}`}
            disabled={!publicKey || !q || tooMuch || !!busy || !canTrade}
            onClick={submit}
          >
            {!publicKey
              ? "Connect a wallet to trade"
              : tooMuch
                ? mode === "buy"
                  ? "Not enough mUSDC"
                  : `Not enough ${side.toUpperCase()}`
                : `${mode === "buy" ? "Buy" : "Sell"} ${side.toUpperCase()}`}
          </button>
          <p className="trade-note">
            Prices include a 2% fee; half of it funds the bounty. Holding Yes or No keeps this wallet off this market’s
            jury.
          </p>
          </div>
        </div>
      )}

      <details className="trade-more" open={!pm.hasLiquidity}>
        <summary>Provide liquidity</summary>
        <div className="amount-row" style={{ marginTop: 10 }}>
          <input
            className="input num"
            inputMode="decimal"
            value={lpAmount}
            onChange={(e) => setLpAmount(e.target.value)}
            aria-label="Liquidity amount in mUSDC"
          />
          <button className="btn btn-quiet" onClick={addLiquidity} disabled={!publicKey || !!busy || !(parseAmount(lpAmount) > 0)}>
            Deposit
          </button>
        </div>
        <p className="small faint" style={{ margin: "8px 0 0" }}>
          Deposits become pm-AMM pool liquidity. Withdrawals and LP residual claims are done in the pm-AMM app.
        </p>
      </details>
    </div>
  );
}
