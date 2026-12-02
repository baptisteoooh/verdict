import { LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { funderKeypair, serverConnection } from "@/lib/server/env";
import { confirmByPolling } from "@/lib/tx";
import { MUSDC_MINT } from "@/lib/constants";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";

/** Hard cap: the only amount this route ever sends. */
const SOL_GRANT = 0.05 * LAMPORTS_PER_SOL;
/** Only wallets below this get SOL (creating a market costs ~0.04 SOL in rent). */
const SOL_THRESHOLD = 0.045 * LAMPORTS_PER_SOL;
/** Only wallets below this get a faucet request (the faucet gives 1,000). */
const MUSDC_THRESHOLD = BigInt(100_000_000); // 100 mUSDC (6 dp)
/** Keep this much in the funder so it can always pay fees. */
const FUNDER_RESERVE = 0.1 * LAMPORTS_PER_SOL;

// In-memory limits (per server instance; good enough for a devnet demo).
const PER_IP = { max: 15, windowMs: 10 * 60_000 };
const GLOBAL_SOL = { max: 30, windowMs: 60 * 60_000 }; // ≤ 1.5 SOL per hour
const PER_WALLET_COOLDOWN_MS = 45_000;

const ipHits = new Map<string, number[]>();
const solGrants: number[] = [];
const walletLast = new Map<string, number>();

function within(times: number[], windowMs: number, now: number): number[] {
  return times.filter((t) => now - t < windowMs);
}

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "local").trim();
}

const fail = (error: string, status = 400) => Response.json({ error }, { status });

interface FundResponse {
  sol: { sent: boolean; signature?: string; note?: string };
  musdc: { requested: boolean; ok?: boolean; note?: string };
}

/**
 * Tops up a demo wallet on devnet: 0.05 SOL if it holds < 0.045 SOL, and a
 * 1,000 mUSDC faucet request if it holds < 100 mUSDC.
 */
export async function POST(req: Request) {
  const funder = funderKeypair();
  if (!funder) return fail("Demo funding is not configured on this server (FUNDER_SECRET_KEY).", 503);

  let wallet: PublicKey;
  try {
    const body = (await req.json()) as { wallet?: string };
    wallet = new PublicKey(body.wallet ?? "");
  } catch {
    return fail("Send a valid wallet address.");
  }
  // Demo wallets are plain keypairs: refuse PDAs and the funder itself.
  if (!PublicKey.isOnCurve(wallet.toBytes()) || wallet.equals(funder.publicKey)) {
    return fail("This address can't be funded.");
  }

  const now = Date.now();
  const ip = clientIp(req);
  const hits = within(ipHits.get(ip) ?? [], PER_IP.windowMs, now);
  if (hits.length >= PER_IP.max) return fail("Too many funding requests from your network. Try again in a few minutes.", 429);
  const key = wallet.toBase58();
  const last = walletLast.get(key) ?? 0;
  if (now - last < PER_WALLET_COOLDOWN_MS) {
    return fail("This wallet was just funded. Give devnet a few seconds.", 429);
  }
  hits.push(now);
  ipHits.set(ip, hits);
  walletLast.set(key, now);

  const connection = serverConnection();
  const ata = getAssociatedTokenAddressSync(MUSDC_MINT, wallet);
  let lamports: number;
  let musdc = BigInt(0);
  try {
    const [bal, ataInfo] = await Promise.all([
      connection.getBalance(wallet, "confirmed"),
      connection.getTokenAccountBalance(ata, "confirmed").catch(() => null),
    ]);
    lamports = bal;
    if (ataInfo) musdc = BigInt(ataInfo.value.amount);
  } catch {
    return fail("Devnet RPC is unreachable right now.", 502);
  }

  const out: FundResponse = { sol: { sent: false }, musdc: { requested: false } };

  // ---- SOL
  if (lamports >= SOL_THRESHOLD) {
    out.sol.note = "Already has enough SOL.";
  } else {
    const recent = within(solGrants, GLOBAL_SOL.windowMs, now);
    solGrants.splice(0, solGrants.length, ...recent);
    if (recent.length >= GLOBAL_SOL.max) {
      out.sol.note = "The demo faucet hit its hourly limit. Try again later or use faucet.solana.com.";
    } else {
      try {
        const funderBal = await connection.getBalance(funder.publicKey, "confirmed");
        if (funderBal < SOL_GRANT + FUNDER_RESERVE) {
          out.sol.note = "The demo faucet is empty. Use faucet.solana.com.";
        } else {
          solGrants.push(now);
          const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
          const tx = new Transaction({ feePayer: funder.publicKey, blockhash, lastValidBlockHeight }).add(
            SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: wallet, lamports: SOL_GRANT }),
          );
          tx.sign(funder);
          const signature = await connection.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed" });
          await confirmByPolling(connection, signature, lastValidBlockHeight, 45_000);
          out.sol = { sent: true, signature };
        }
      } catch (e) {
        console.error("demo fund: SOL transfer failed", e instanceof Error ? e.message : e);
        out.sol.note = "The SOL transfer failed. Try again in a moment.";
      }
    }
  }

  // ---- mUSDC (pm-AMM devnet faucet: 1,000 per wallet per hour)
  if (musdc >= MUSDC_THRESHOLD) {
    out.musdc.note = "Already has enough mUSDC.";
  } else {
    out.musdc.requested = true;
    try {
      const res = await fetch(FAUCET_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wallet: key }),
        cache: "no-store",
      });
      out.musdc.ok = res.ok;
      if (!res.ok) {
        out.musdc.note =
          res.status === 429
            ? "The mUSDC faucet allows one claim per hour per wallet."
            : `The mUSDC faucet answered ${res.status}.`;
      }
    } catch {
      out.musdc.ok = false;
      out.musdc.note = "The mUSDC faucet is unreachable right now.";
    }
  }

  return Response.json(out);
}
