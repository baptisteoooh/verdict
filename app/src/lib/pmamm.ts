import { PmAmmClient, PROTOCOL_DAO, type SwapDirection } from "@pm-amm/sdk";
import { capitalPhi, i80f48ToNumber, phi } from "@pm-amm/sdk/math";
import BN from "bn.js";
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  type TransactionInstruction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { MUSDC_MINT, PM_AMM_PROGRAM_ID, SWAP_FEE } from "./constants";
import { noMintPda, yesMintPda } from "./pda";

const clientCache = new WeakMap<Connection, PmAmmClient>();

export function pmClient(connection: Connection): PmAmmClient {
  let c = clientCache.get(connection);
  if (!c) {
    c = PmAmmClient.readOnly(connection, PM_AMM_PROGRAM_ID, MUSDC_MINT);
    clientCache.set(connection, c);
  }
  return c;
}

export interface PmMarketView {
  address: PublicKey;
  authority: PublicKey;
  startTs: number;
  endTs: number;
  /** Raw 6dp curve reserves (virtual). */
  reserveYes: number;
  reserveNo: number;
  /** Effective liquidity at the last accrual, same units as reserves. */
  lEff: number;
  /** L0, so L_eff can be recomputed at any time: L_eff(t) = L0 * sqrt(end - t). */
  lZero: number;
  hasLiquidity: boolean;
  /** Current YES probability in [0, 1]. */
  yesPrice: number;
  resolved: boolean;
  /** 0 = unresolved, 1 = YES, 2 = NO */
  winningSide: number;
  totalLpShares: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toView(address: PublicKey, m: any): PmMarketView {
  const lZero = i80f48ToNumber(m.lZero);
  const x = i80f48ToNumber(m.reserveYes);
  const y = i80f48ToNumber(m.reserveNo);
  const endTs = m.endTs.toNumber();
  // Reserves are scaled to L_eff at the last accrual, so price is stable between accruals.
  const remaining = Math.max(1, endTs - m.lastAccrualTs.toNumber());
  const lEff = lZero * Math.sqrt(remaining);
  const hasLiquidity = lZero > 0;
  let yesPrice = hasLiquidity ? capitalPhi((y - x) / lEff) : m.initialPriceBps / 10_000 || 0.5;
  if (m.resolved) yesPrice = m.winningSide === 1 ? 1 : 0;
  return {
    address,
    authority: m.authority,
    startTs: m.startTs.toNumber(),
    endTs,
    reserveYes: x,
    reserveNo: y,
    lEff,
    lZero,
    hasLiquidity,
    yesPrice,
    resolved: m.resolved,
    winningSide: m.winningSide,
    totalLpShares: i80f48ToNumber(m.totalLpShares),
  };
}

export async function fetchPmMarkets(
  connection: Connection,
  addresses: PublicKey[],
): Promise<Map<string, PmMarketView>> {
  const out = new Map<string, PmMarketView>();
  const client = pmClient(connection);
  for (let i = 0; i < addresses.length; i += 100) {
    const chunk = addresses.slice(i, i + 100);
    const accts = await client.program.account.market.fetchMultiple(chunk);
    accts.forEach((a, j) => {
      if (a) out.set(chunk[j].toBase58(), toView(chunk[j], a));
    });
  }
  return out;
}

export async function fetchPmMarket(connection: Connection, address: PublicKey) {
  const m = await pmClient(connection).fetchMarket(address);
  return m ? toView(address, m) : null;
}

// ----------------------------------------------------------- curve math

/** y - x = L*u with x = L*(u*Phi(u) + phi(u) - u), y = L*(u*Phi(u) + phi(u)). */
function invariant(x: number, y: number, l: number): number {
  const u = (y - x) / l;
  return l * (u * capitalPhi(u) + phi(u)) - y;
}

/** Find x on the curve for a given y (bisection on u). */
function xForY(yTarget: number, l: number): number {
  let lo = -8;
  let hi = 8;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    const yMid = l * (mid * capitalPhi(mid) + phi(mid));
    if (yMid < yTarget) lo = mid;
    else hi = mid;
  }
  const u = (lo + hi) / 2;
  return l * (u * capitalPhi(u) + phi(u) - u);
}

function yForX(xTarget: number, l: number): number {
  // Symmetric: swapping roles of YES/NO mirrors the curve.
  return xForY(xTarget, l);
}

export interface Quote {
  /** Output in raw 6dp units. */
  output: number;
  /** Average price paid/received per outcome token, net of fees. */
  avgPrice: number;
  priceAfter: number;
}

/**
 * Off-chain quote for a buy (USDC -> side) or sell (side -> USDC).
 * Amounts are raw 6dp. The 2% fee is taken from the USDC leg.
 */
export function quote(
  m: PmMarketView,
  side: "yes" | "no",
  mode: "buy" | "sell",
  amountIn: number,
  nowTs?: number,
): Quote | null {
  if (!m.hasLiquidity || amountIn <= 0) return null;
  // A swap accrues first: L_eff shrinks to L0*sqrt(end - now) and the reserves
  // scale with it at a constant price. Quote against that state, or quotes on
  // short markets overstate the output and trip the slippage limit.
  let { reserveYes: x, reserveNo: y, lEff: l } = m;
  if (nowTs) {
    const lNow = m.lZero * Math.sqrt(Math.max(1, m.endTs - nowTs));
    if (lNow < l) {
      const k = lNow / l;
      x *= k;
      y *= k;
      l = lNow;
    }
  }
  const priceOf = (xx: number, yy: number) => capitalPhi((yy - xx) / l);
  if (mode === "buy") {
    const a = amountIn * (1 - SWAP_FEE);
    // Mint a YES+NO pairs, deposit the unwanted side, withdraw the wanted side.
    if (side === "yes") {
      const yNew = y + a;
      const xNew = xForY(yNew, l);
      const output = a + (x - xNew);
      return { output, avgPrice: amountIn / output, priceAfter: priceOf(xNew, yNew) };
    }
    const xNew = x + a;
    const yNew = yForX(xNew, l);
    const output = a + (y - yNew);
    return { output, avgPrice: amountIn / output, priceAfter: priceOf(xNew, yNew) };
  }
  // Sell q tokens of `side`: pool takes q, burns c pairs, pays c USDC.
  const q = amountIn;
  const f = (c: number) =>
    side === "yes" ? invariant(x + q - c, y - c, l) : invariant(x - c, y + q - c, l);
  let lo = 0;
  let hi = Math.min(q, side === "yes" ? y : x);
  if (hi <= 0) return null;
  // f is monotone in c; find the root.
  const fLo = f(lo);
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (Math.sign(f(mid)) === Math.sign(fLo)) lo = mid;
    else hi = mid;
  }
  const c = (lo + hi) / 2;
  const output = c * (1 - SWAP_FEE);
  const after = side === "yes" ? priceOf(x + q - c, y - c) : priceOf(x - c, y + q - c);
  return { output, avgPrice: output / q, priceAfter: after };
}

// ---------------------------------------------------------- instructions

const heavy = () => ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 });

export async function buildSwap(
  connection: Connection,
  m: PmMarketView,
  signer: PublicKey,
  direction: SwapDirection,
  amountIn: BN,
  minOutput: BN,
): Promise<TransactionInstruction[]> {
  const client = pmClient(connection);
  const yesMint = yesMintPda(m.address);
  const noMint = noMintPda(m.address);
  const ata = (mint: PublicKey, owner: PublicKey) =>
    createAssociatedTokenAccountIdempotentInstruction(
      signer,
      getAssociatedTokenAddressSync(mint, owner, true),
      owner,
      mint,
    );
  const pre = [
    ata(yesMint, signer),
    ata(noMint, signer),
    ata(MUSDC_MINT, signer),
    ata(MUSDC_MINT, PROTOCOL_DAO),
  ];
  // pm-AMM pays its creator fee to the ATA of the market's own authority, read from the
  // pm-market account (bytes 8..40). For Verdict markets that is the per-market PDA
  // ["authority", pm_market], whose ATA Verdict creates in create_market and sweeps
  // into the bounty on finalize. The idempotent create keeps older markets working too.
  if (!m.authority.equals(signer)) pre.push(ata(MUSDC_MINT, m.authority));
  const ix = await client.ix.swap({
    signer,
    market: m.address,
    direction,
    amountIn,
    minOutput,
    creatorAuthority: m.authority,
  });
  return [heavy(), ...pre, ix];
}

export async function buildDepositLiquidity(
  connection: Connection,
  market: PublicKey,
  signer: PublicKey,
  amountRaw: BN,
): Promise<TransactionInstruction[]> {
  const ix = await pmClient(connection).ix.depositLiquidity({ signer, market, amount: amountRaw });
  const usdc = getAssociatedTokenAddressSync(MUSDC_MINT, signer);
  return [heavy(), createAssociatedTokenAccountIdempotentInstruction(signer, usdc, signer, MUSDC_MINT), ix];
}

export async function buildClaimWinnings(
  connection: Connection,
  market: PublicKey,
  signer: PublicKey,
): Promise<TransactionInstruction[]> {
  const yesMint = yesMintPda(market);
  const noMint = noMintPda(market);
  const pre = [yesMint, noMint, MUSDC_MINT].map((mint) =>
    createAssociatedTokenAccountIdempotentInstruction(
      signer,
      getAssociatedTokenAddressSync(mint, signer),
      signer,
      mint,
    ),
  );
  const ix = await pmClient(connection).ix.claimWinnings({ signer, market });
  return [heavy(), ...pre, ix];
}
