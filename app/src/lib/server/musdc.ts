import "server-only";
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { MUSDC_MINT } from "@/lib/constants";
import { confirmByPolling } from "@/lib/tx";

/**
 * Test money for the demo. The pm-AMM devnet faucet mints 1,000 mUSDC per wallet per hour, but it
 * has a daily cap shared by every hackathon team, so it runs dry. The funder therefore keeps a
 * reserve of mUSDC: wallets get money from the faucet when it answers, from the reserve when it
 * doesn't, and the reserve refills itself from the faucet whenever it runs low.
 */
const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
const DECIMALS = 6;
/** Below this, the funder asks the faucet for its own hourly claim. */
const RESERVE_LOW = BigInt(3_000_000_000); // 3,000 mUSDC

export async function musdcBalance(connection: Connection, owner: PublicKey): Promise<bigint> {
  return connection
    .getTokenAccountBalance(getAssociatedTokenAddressSync(MUSDC_MINT, owner), "confirmed")
    .then((b) => BigInt(b.value.amount))
    .catch(() => BigInt(0));
}

/** Asks the pm-AMM faucet for 1,000 mUSDC. Resolves to false when it refuses or is unreachable. */
export async function requestFaucet(wallet: PublicKey, timeoutMs = 15_000): Promise<{ ok: boolean; status?: number }> {
  try {
    const res = await fetch(FAUCET_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wallet: wallet.toBase58() }),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    await res.body?.cancel().catch(() => {});
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false };
  }
}

/**
 * Sends `amount` (base units) from the funder's reserve to `to`, creating its token account if
 * needed. Returns the signature, or null when the reserve can't cover it.
 */
export async function grantFromReserve(
  connection: Connection,
  funder: Keypair,
  to: PublicKey,
  amount: bigint,
): Promise<string | null> {
  const from = getAssociatedTokenAddressSync(MUSDC_MINT, funder.publicKey);
  if ((await musdcBalance(connection, funder.publicKey)) < amount) return null;
  const dest = getAssociatedTokenAddressSync(MUSDC_MINT, to);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: funder.publicKey, blockhash, lastValidBlockHeight }).add(
    createAssociatedTokenAccountIdempotentInstruction(funder.publicKey, dest, to, MUSDC_MINT),
    createTransferCheckedInstruction(from, MUSDC_MINT, dest, funder.publicKey, amount, DECIMALS),
  );
  tx.sign(funder);
  const sig = await connection.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed", maxRetries: 3 });
  await confirmByPolling(connection, sig, lastValidBlockHeight, 45_000);
  return sig;
}

/** Tops the reserve up from the faucet when it runs low (the faucet allows one claim an hour). */
export async function refillReserve(connection: Connection, funder: Keypair): Promise<void> {
  if ((await musdcBalance(connection, funder.publicKey)) < RESERVE_LOW) {
    await requestFaucet(funder.publicKey, 5_000);
  }
}
