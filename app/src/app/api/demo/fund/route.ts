import {
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { funderKeypair, redact, serverConnection } from "@/lib/server/env";
import { clientIp, guardPost, readJson } from "@/lib/server/guard";
import { take, takeAll, type Limit } from "@/lib/server/ratelimit";
import { confirmByPolling } from "@/lib/tx";
import { MUSDC_MINT } from "@/lib/constants";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";

/**
 * The only two amounts this route ever sends. Creating a market costs ~0.045 SOL in rent, so the
 * creator persona gets a larger grant; every other persona only pays small PDA rents and fees.
 */
const TIERS = {
  creator: {
    grant: 0.08 * LAMPORTS_PER_SOL,
    threshold: 0.06 * LAMPORTS_PER_SOL,
  },
  default: {
    grant: 0.01 * LAMPORTS_PER_SOL,
    threshold: 0.008 * LAMPORTS_PER_SOL,
  },
} as const;
/** Only wallets below this get a faucet request (the faucet gives 1,000). */
const MUSDC_THRESHOLD = BigInt(100_000_000); // 100 mUSDC (6 dp)
/** Keep this much in the funder so it can always pay fees. */
const FUNDER_RESERVE = 0.1 * LAMPORTS_PER_SOL;

// Shared across instances when Upstash/Vercel KV is configured, per instance otherwise.
const PER_IP: Limit = { name: "fund-ip", max: 40, windowMs: 10 * 60_000 };
const PER_WALLET_COOLDOWN: Limit = {
  name: "fund-wallet-cd",
  max: 1,
  windowMs: 45_000,
};
const GLOBAL_SOL_HOUR: Limit = {
  name: "fund-sol-hour",
  max: 100,
  windowMs: 60 * 60_000,
}; // grants, any tier: see the SOL ceiling below
const GLOBAL_SOL_DAY: Limit = {
  name: "fund-sol-day",
  max: 300,
  windowMs: 24 * 60 * 60_000,
};
const GLOBAL_CREATOR_HOUR: Limit = {
  name: "fund-creator-hour",
  max: 10,
  windowMs: 60 * 60_000,
}; // ≤ 0.8 SOL / hour
const GLOBAL_CREATOR_DAY: Limit = {
  name: "fund-creator-day",
  max: 30,
  windowMs: 24 * 60 * 60_000,
};
/**
 * SOL grants per visitor IP. Kept well under the global caps so one visitor can't use them up
 * and take the demo offline for everyone (a full demo session needs one or two grants).
 * SOL ceiling per instance: ≤ 10 × 0.08 + 90 × 0.01 = 1.7 SOL / hour, and
 * ≤ 30 × 0.08 + 270 × 0.01 = 5.1 SOL / day.
 */
const IP_SOL_HOUR: Limit = {
  name: "fund-sol-ip",
  max: 4,
  windowMs: 60 * 60_000,
};
/** Lifetime SOL grants per wallet (30-day window ≈ the life of a demo persona). */
const WALLET_SOL_LIFETIME: Limit = {
  name: "fund-sol-wallet",
  max: 4,
  windowMs: 30 * 24 * 60 * 60_000,
};

const fail = (error: string, status = 400) =>
  Response.json({ error }, { status });

interface FundResponse {
  sol: { sent: boolean; signature?: string; note?: string };
  musdc: { requested: boolean; ok?: boolean; note?: string };
}

/**
 * Tops up a demo wallet on devnet: 0.01 SOL if it holds < 0.008 SOL (0.08 / 0.06 for the
 * `tier: "creator"` persona), and a
 * 1,000 mUSDC faucet request if it holds < 100 mUSDC.
 */
export async function POST(req: Request) {
  const blocked = guardPost(req);
  if (blocked) return blocked;

  const funder = funderKeypair();
  if (!funder)
    return fail("Demo funding is not configured on this server.", 503);

  const body = await readJson<{ wallet?: unknown; tier?: unknown }>(req);
  const tierName = body?.tier === "creator" ? "creator" : "default";
  const { grant: SOL_GRANT, threshold: SOL_THRESHOLD } = TIERS[tierName];
  let wallet: PublicKey;
  try {
    if (typeof body?.wallet !== "string" || body.wallet.length > 64)
      throw new Error("bad wallet");
    wallet = new PublicKey(body.wallet);
  } catch {
    return fail("Send a valid wallet address.");
  }
  // Demo wallets are plain keypairs: refuse PDAs and the funder itself.
  if (
    !PublicKey.isOnCurve(wallet.toBytes()) ||
    wallet.equals(funder.publicKey)
  ) {
    return fail("This address can't be funded.");
  }
  const key = wallet.toBase58();

  const ipTicket = await take(PER_IP, clientIp(req));
  if (!ipTicket.ok)
    return fail(
      "Too many funding requests from your network. Try again in a few minutes.",
      429,
    );
  const cooldown = await take(PER_WALLET_COOLDOWN, key);
  if (!cooldown.ok)
    return fail("This wallet was just funded. Give devnet a few seconds.", 429);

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
  } catch (e) {
    console.error("demo fund: balance check failed:", redact(e));
    await cooldown.release();
    return fail("Devnet RPC is unreachable right now.", 502);
  }

  const out: FundResponse = {
    sol: { sent: false },
    musdc: { requested: false },
  };

  // ---- SOL
  if (lamports >= SOL_THRESHOLD) {
    out.sol.note = "Already has enough SOL.";
  } else {
    // Reserve the grant first (atomic per counter), then check the funder; release on any failure.
    const slot = await takeAll([
      [GLOBAL_SOL_HOUR, "all"],
      [GLOBAL_SOL_DAY, "all"],
      [WALLET_SOL_LIFETIME, key],
      [IP_SOL_HOUR, clientIp(req)],
      ...(tierName === "creator"
        ? ([
            [GLOBAL_CREATOR_HOUR, "all"],
            [GLOBAL_CREATOR_DAY, "all"],
          ] as [Limit, string][])
        : []),
    ]);
    if (!slot.ok) {
      out.sol.note =
        slot.failed === WALLET_SOL_LIFETIME
          ? "This demo wallet already received its share of devnet SOL. Use faucet.solana.com."
          : "The demo faucet hit its limit. Try again later or use faucet.solana.com.";
    } else {
      let sent = false;
      try {
        const funderBal = await connection.getBalance(
          funder.publicKey,
          "confirmed",
        );
        if (funderBal < SOL_GRANT + FUNDER_RESERVE) {
          out.sol.note = "The demo faucet is empty. Use faucet.solana.com.";
        } else {
          const { blockhash, lastValidBlockHeight } =
            await connection.getLatestBlockhash("confirmed");
          const tx = new Transaction({
            feePayer: funder.publicKey,
            blockhash,
            lastValidBlockHeight,
          }).add(
            SystemProgram.transfer({
              fromPubkey: funder.publicKey,
              toPubkey: wallet,
              lamports: SOL_GRANT,
            }),
          );
          tx.sign(funder);
          const signature = await connection.sendRawTransaction(
            tx.serialize(),
            { preflightCommitment: "confirmed" },
          );
          // From here the SOL may land even if confirmation times out: keep the reservation.
          sent = true;
          await confirmByPolling(
            connection,
            signature,
            lastValidBlockHeight,
            45_000,
          );
          out.sol = { sent: true, signature };
        }
      } catch (e) {
        console.error("demo fund: SOL transfer failed:", redact(e));
        out.sol.note = "The SOL transfer failed. Try again in a moment.";
      }
      if (!sent) await slot.release();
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
        signal: AbortSignal.timeout(15_000),
      });
      await res.body?.cancel().catch(() => {});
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
