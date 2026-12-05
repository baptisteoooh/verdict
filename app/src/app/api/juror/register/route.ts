import { createHash } from "node:crypto";
import { PublicKey, Transaction } from "@solana/web3.js";
import { hashSignal } from "@worldcoin/idkit/hashing";
import {
  attesterKeypair,
  isWorldIdMock,
  redact,
  serverConnection,
  worldRpConfig,
} from "@/lib/server/env";
import { clientIp, guardPost, readJson } from "@/lib/server/guard";
import { take, type Limit } from "@/lib/server/ratelimit";
import { buildMarkVerified, buildRegisterJuror, fetchConfig } from "@/lib/verdict";
import { jurorPda, nullifierPda } from "@/lib/pda";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const ACTION = process.env.NEXT_PUBLIC_WORLD_ACTION?.trim() || "verdict-juror";
const VERIFY_URL = (rpId: string) => `https://developer.worldcoin.org/api/v4/verify/${encodeURIComponent(rpId)}`;

/** Same bound as MAX_PROOF_LEN in programs/verdict/src/constants.rs. */
const MAX_PROOF_BYTES = 512;

const PER_IP: Limit = { name: "juror-ip", max: 30, windowMs: 10 * 60_000 };
/** Dev-mode registrations have no proof of personhood behind them: keep them scarce. */
const MOCK_GLOBAL: Limit = { name: "juror-mock", max: 60, windowMs: 60 * 60_000 };
/** Far under MOCK_GLOBAL, so one visitor can't use up the demo's registrations for everyone. */
const MOCK_IP: Limit = { name: "juror-mock-ip", max: 4, windowMs: 60 * 60_000 };

interface WorldResponseItem {
  identifier?: string;
  signal_hash?: string;
  nullifier?: string;
  /** v3: ABI-encoded hex. v4: 5 decimal field elements (4 compressed Groth16 + merkle root). */
  proof?: string | string[];
  /** v3 only. */
  merkle_root?: string;
}
interface WorldResult {
  protocol_version?: string;
  action?: string;
  responses?: WorldResponseItem[];
}

/**
 * Only an Orb-verified human gets a juror seat: "orb" (v3 legacy proofs) or "proof_of_human"
 * (v4, issued after an Orb check). Device, document, passport or selfie credentials are refused,
 * since anyone could collect several of those.
 */
const ORB_CREDENTIALS = new Set(["orb", "proof_of_human"]);

const fail = (error: string, status = 400) => Response.json({ error }, { status });

/** A field element (0x-hex or decimal) as 32 bytes big-endian. */
function fieldTo32Bytes(value: string): Uint8Array {
  if (typeof value !== "string" || value.length > 80) throw new Error("bad field");
  const n = BigInt(value.trim()); // BigInt parses both "0x…" hex and decimal strings
  if (n < BigInt(0) || n >= BigInt(1) << BigInt(256)) throw new Error("field out of range");
  return Uint8Array.from(Buffer.from(n.toString(16).padStart(64, "0"), "hex"));
}

function hexBytes(value: string): Uint8Array {
  const h = value.trim().replace(/^0x/i, "");
  if (!/^[0-9a-f]*$/i.test(h) || h.length % 2 !== 0) throw new Error("bad hex");
  return Uint8Array.from(Buffer.from(h, "hex"));
}

/**
 * Compact record of the verified proof, published on-chain in the
 * JurorRegistered event:
 *   v4: 0x04 ‖ the 5 proof field elements, 32 bytes BE each (4 compressed Groth16, then the merkle root)
 *   v3: 0x03 ‖ merkle root (32 bytes) ‖ ABI-encoded proof bytes
 */
function encodeProof(item: WorldResponseItem): Uint8Array {
  if (Array.isArray(item.proof)) {
    if (item.proof.length !== 5) throw new Error("unexpected proof length");
    return Buffer.concat([Buffer.from([4]), ...item.proof.map((e) => Buffer.from(fieldTo32Bytes(e)))]);
  }
  if (typeof item.proof === "string" && typeof item.merkle_root === "string") {
    return Buffer.concat([
      Buffer.from([3]),
      Buffer.from(fieldTo32Bytes(item.merkle_root)),
      Buffer.from(hexBytes(item.proof)),
    ]);
  }
  throw new Error("missing proof");
}

function sameField(a: string, b: string): boolean {
  try {
    return BigInt(a) === BigInt(b);
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  const blocked = guardPost(req);
  if (blocked) return blocked;

  const body = await readJson<{ wallet?: unknown; mock?: unknown; result?: WorldResult }>(req, 32 * 1024);
  if (!body || typeof body !== "object") return fail("Invalid JSON body.");

  let wallet: PublicKey;
  try {
    if (typeof body.wallet !== "string" || body.wallet.length > 64) throw new Error("bad wallet");
    wallet = new PublicKey(body.wallet);
  } catch {
    return fail("Send a valid wallet address.");
  }

  const attester = attesterKeypair();
  if (!attester) return fail("Juror registration is not configured on this server.", 503);

  const ipTicket = await take(PER_IP, clientIp(req));
  if (!ipTicket.ok) return fail("Too many registration attempts from your network. Try again in a few minutes.", 429);

  // ---- 1. Establish a unique-human nullifier for this wallet
  let nullifierHash: Uint8Array;
  let proof: Uint8Array;
  const mock = body.mock === true;
  let mockTicket: Awaited<ReturnType<typeof take>> | null = null;
  if (mock) {
    if (!isWorldIdMock()) return fail("Dev-mode verification is disabled on this server.", 403);
    if (!(await take(MOCK_IP, clientIp(req))).ok) {
      return fail("Too many demo registrations from this connection. Try again in an hour.", 429);
    }
    mockTicket = await take(MOCK_GLOBAL, "all");
    if (!mockTicket.ok) {
      return fail("Dev-mode registrations hit their hourly limit. Try again later or verify with World ID.", 429);
    }
    nullifierHash = Uint8Array.from(createHash("sha256").update(`mock:${wallet.toBase58()}`).digest());
    proof = new TextEncoder().encode("mock");
  } else {
    const rp = worldRpConfig();
    if (!rp) return fail("World ID is not configured on this server.", 503);
    const result = body.result;
    const item = result?.responses?.[0];
    if (!result || typeof result !== "object" || typeof item?.nullifier !== "string") {
      return fail("Missing World ID proof.");
    }
    if (result.action !== ACTION) return fail("The proof was made for a different action.");
    if (typeof item.identifier !== "string" || !ORB_CREDENTIALS.has(item.identifier)) {
      return fail("A juror seat needs an Orb-verified World ID. Verify at an Orb, then try again.");
    }
    // The proof must commit to this wallet, so it can't be replayed for another one.
    if (typeof item.signal_hash !== "string" || !sameField(item.signal_hash, hashSignal(wallet.toBase58()))) {
      return fail("The World ID proof is not bound to this wallet. Verify again with this wallet connected.");
    }
    try {
      nullifierHash = fieldTo32Bytes(item.nullifier);
      proof = encodeProof(item);
    } catch {
      return fail("Malformed World ID proof.");
    }
    if (proof.length > MAX_PROOF_BYTES) return fail("The World ID proof is too large to record on-chain.");
    try {
      const res = await fetch(VERIFY_URL(rp.rpId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(result),
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      const data = (await res.json().catch(() => ({}))) as { success?: boolean; code?: unknown };
      if (!res.ok || data.success === false) {
        const code = typeof data.code === "string" && /^[\w.-]{1,64}$/.test(data.code) ? data.code : `status ${res.status}`;
        return fail(`World ID rejected the proof (${code}).`, 400);
      }
    } catch {
      return fail("Could not reach the World ID verification service.", 502);
    }
  }

  try {
    // ---- 2. Check on-chain state for clear errors before the wallet signs
    const connection = serverConnection();
    const config = await fetchConfig(connection).catch(() => null);
    if (!config) return fail("The Verdict config account was not found on devnet.", 503);
    if (!config.attester.equals(attester.publicKey)) {
      return fail("The server attester key doesn't match the on-chain config.", 503);
    }
    const nullifierAccount = nullifierPda(nullifierHash);
    const [jurorInfo, nullifierInfo] = await connection.getMultipleAccountsInfo([jurorPda(wallet), nullifierAccount]);
    if (jurorInfo) {
      await mockTicket?.release();
      return fail("This wallet is already a registered juror.", 409);
    }
    if (nullifierInfo) {
      await mockTicket?.release();
      return fail("This World ID is already registered to another juror wallet. One human, one juror.", 409);
    }

    // ---- 3. Build the register_juror transaction, co-signed by the attester
    const ix = await buildRegisterJuror(connection, wallet, attester.publicKey, nullifierHash, nullifierAccount, proof);
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: wallet, blockhash, lastValidBlockHeight }).add(ix);
    // A real World ID proof was checked: mark the juror as verified, so markets that take
    // verified humans only accept them. Demo (simulated) registrations never get this mark.
    if (!mock) tx.add(await buildMarkVerified(connection, wallet, wallet, attester.publicKey));
    tx.partialSign(attester);
    const serialized = tx.serialize({ requireAllSignatures: false, verifySignatures: false });

    return Response.json({
      tx: Buffer.from(serialized).toString("base64"),
      lastValidBlockHeight,
      devMode: mock,
      mode: mock ? "mock" : "world-id",
    });
  } catch (e) {
    console.error("juror register:", redact(e));
    await mockTicket?.release();
    return fail("Devnet RPC is unreachable right now. Try again in a moment.", 502);
  }
}
