import { createHash } from "node:crypto";
import { PublicKey, Transaction } from "@solana/web3.js";
import { hashSignal } from "@worldcoin/idkit/hashing";
import {
  attesterKeypair,
  isWorldIdMock,
  serverConnection,
  worldRpConfig,
} from "@/lib/server/env";
import { buildRegisterJuror, fetchConfig } from "@/lib/verdict";
import { jurorPda, nullifierPda } from "@/lib/pda";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTION = process.env.NEXT_PUBLIC_WORLD_ACTION ?? "verdict-juror";
const VERIFY_URL = (rpId: string) => `https://developer.worldcoin.org/api/v4/verify/${rpId}`;

interface WorldResponseItem {
  identifier?: string;
  signal_hash?: string;
  nullifier?: string;
}
interface WorldResult {
  protocol_version?: string;
  action?: string;
  responses?: WorldResponseItem[];
}

const fail = (error: string, status = 400) => Response.json({ error }, { status });

/** World ID nullifiers are field elements: 0x-hex (v3) or decimal (v4). -> 32 bytes big-endian. */
function fieldTo32Bytes(value: string): Uint8Array {
  const n = BigInt(value.trim()); // BigInt parses both "0x…" hex and decimal strings
  if (n < BigInt(0) || n >= BigInt(1) << BigInt(256)) throw new Error("nullifier out of range");
  const hex = n.toString(16).padStart(64, "0");
  return Uint8Array.from(Buffer.from(hex, "hex"));
}

function sameField(a: string, b: string): boolean {
  try {
    return BigInt(a) === BigInt(b);
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  let body: { wallet?: string; mock?: boolean; result?: WorldResult };
  try {
    body = await req.json();
  } catch {
    return fail("Invalid JSON body.");
  }

  let wallet: PublicKey;
  try {
    wallet = new PublicKey(body.wallet ?? "");
  } catch {
    return fail("Send a valid wallet address.");
  }

  const attester = attesterKeypair();
  if (!attester) return fail("Juror registration is not configured on this server (ATTESTER_SECRET_KEY).", 503);

  // ---- 1. Establish a unique-human nullifier for this wallet
  let nullifierHash: Uint8Array;
  let devMode = false;
  if (body.mock) {
    if (!isWorldIdMock()) return fail("Dev-mode verification is disabled on this server.", 403);
    nullifierHash = Uint8Array.from(createHash("sha256").update(`mock:${wallet.toBase58()}`).digest());
    devMode = true;
  } else {
    const rp = worldRpConfig();
    if (!rp) return fail("World ID is not configured on this server.", 503);
    const result = body.result;
    const item = result?.responses?.[0];
    if (!result || !item?.nullifier) return fail("Missing World ID proof.");
    if (result.action && result.action !== ACTION) return fail("The proof was made for a different action.");
    // The proof must commit to this wallet, so it can't be replayed for another one.
    if (!item.signal_hash || !sameField(item.signal_hash, hashSignal(wallet.toBase58()))) {
      return fail("The World ID proof is not bound to this wallet. Verify again with this wallet connected.");
    }
    try {
      const res = await fetch(VERIFY_URL(rp.rpId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(result),
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        code?: string;
        detail?: string;
        message?: string;
      };
      if (!res.ok || data.success === false) {
        const reason = data.detail ?? data.message ?? data.code ?? `status ${res.status}`;
        return fail(`World ID rejected the proof: ${reason}`, 400);
      }
    } catch {
      return fail("Could not reach the World ID verification service.", 502);
    }
    try {
      nullifierHash = fieldTo32Bytes(item.nullifier);
    } catch {
      return fail("Malformed nullifier in the World ID proof.");
    }
  }

  // ---- 2. Check on-chain state for clear errors before the wallet signs
  const connection = serverConnection();
  const config = await fetchConfig(connection).catch(() => null);
  if (!config) return fail("The Verdict config account was not found on devnet.", 503);
  if (!config.attester.equals(attester.publicKey)) {
    return fail("The server attester key doesn't match the on-chain config.", 503);
  }
  const nullifierAccount = nullifierPda(nullifierHash);
  const [jurorInfo, nullifierInfo] = await connection.getMultipleAccountsInfo([
    jurorPda(wallet),
    nullifierAccount,
  ]);
  if (jurorInfo) return fail("This wallet is already a registered juror.", 409);
  if (nullifierInfo) {
    return fail("This World ID is already registered to another juror wallet. One human, one juror.", 409);
  }

  // ---- 3. Build the register_juror transaction, co-signed by the attester
  const ix = await buildRegisterJuror(connection, wallet, attester.publicKey, nullifierHash, nullifierAccount);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: wallet, blockhash, lastValidBlockHeight }).add(ix);
  tx.partialSign(attester);
  const serialized = tx.serialize({ requireAllSignatures: false, verifySignatures: false });

  return Response.json({
    tx: Buffer.from(serialized).toString("base64"),
    lastValidBlockHeight,
    devMode,
  });
}
