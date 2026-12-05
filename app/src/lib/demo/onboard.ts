import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { MUSDC_MINT } from "@/lib/constants";
import { jurorPda } from "@/lib/pda";
import { describeError } from "@/lib/errors";
import { sendPartiallySigned, type SignerWallet } from "@/lib/tx";
import { PERSONAS, personaKeypair, type Persona } from "./personas";

/** Same thresholds as /api/demo/fund: the creator persona needs SOL for market rent. */
export const CREATOR_PERSONA = "alice";
/** Wallets that open markets: the creator persona and the guided demo's own wallet. */
export const isCreatorPersona = (id: string | undefined) =>
  id === CREATOR_PERSONA || id === "you";
export const lowSolLamports = (personaId: string | undefined) =>
  isCreatorPersona(personaId) ? 60_000_000 : 8_000_000;
export const LOW_MUSDC = BigInt(100_000_000);
/** Enough SOL to pay the juror + nullifier rent and fees. */
const MIN_SOL_TO_REGISTER = 5_000_000;

export type OnboardEvent =
  | { kind: "funding"; persona: Persona }
  | {
      kind: "funded";
      persona: Persona;
      sol: boolean;
      musdc: boolean;
      note?: string;
    }
  | { kind: "registering"; persona: Persona }
  | { kind: "registered"; persona: Persona; signature: string | null }
  | { kind: "error"; persona: Persona; message: string };

interface FundResponse {
  error?: string;
  sol?: { sent: boolean; note?: string };
  musdc?: { requested: boolean; ok?: boolean; note?: string };
}

/** The server can't register demo jurors at all (mock mode off, not configured): stop trying. */
export class RegistrationUnavailableError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function keypairWallet(kp: Keypair): SignerWallet {
  return {
    publicKey: kp.publicKey,
    signTransaction: async <T extends Transaction>(tx: T) => {
      // partialSign keeps the attester's signature on register_juror.
      tx.partialSign(kp);
      return tx;
    },
  };
}

async function postJson<T>(
  url: string,
  body: unknown,
): Promise<{ status: number; data: T }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return {
    status: res.status,
    data: (await res.json().catch(() => ({}))) as T,
  };
}

/** Ask /api/demo/fund for devnet SOL and mUSDC. Returns what was granted. */
export async function fundWallet(
  wallet: string,
  personaId?: string,
): Promise<FundResponse & { ok: boolean }> {
  const tier = isCreatorPersona(personaId) ? "creator" : undefined;
  const { status, data } = await postJson<FundResponse>("/api/demo/fund", {
    wallet,
    tier,
  });
  if (status !== 200)
    return {
      ...data,
      ok: false,
      error: data.error ?? `Funding failed (${status}).`,
    };
  return { ...data, ok: true };
}

/** Which of these wallets already have a Juror account. */
export async function registeredJurors(
  connection: Connection,
  wallets: PublicKey[],
): Promise<Set<string>> {
  const infos = await connection.getMultipleAccountsInfo(wallets.map(jurorPda));
  const out = new Set<string>();
  infos.forEach((info, i) => {
    if (info) out.add(wallets[i].toBase58());
  });
  return out;
}

/**
 * Register one demo wallet as a juror through the server's mock World ID flow
 * (demo mode: verification simulated). Idempotent: a wallet that is already a
 * juror is skipped. Returns the signature, or null if nothing was sent.
 */
export async function registerDemoJuror(
  connection: Connection,
  kp: Keypair,
): Promise<string | null> {
  if (await connection.getAccountInfo(jurorPda(kp.publicKey))) return null;
  const { status, data } = await postJson<{
    error?: string;
    tx?: string;
    lastValidBlockHeight?: number;
  }>("/api/juror/register", { wallet: kp.publicKey.toBase58(), mock: true });
  if (status === 409 && /already a registered juror/i.test(data.error ?? ""))
    return null;
  if (status === 403 || status === 503) {
    throw new RegistrationUnavailableError(
      data.error ?? "Juror registration is unavailable on this server.",
    );
  }
  if (status !== 200 || !data.tx || !data.lastValidBlockHeight) {
    throw new Error(data.error ?? `Registration failed (${status}).`);
  }
  return sendPartiallySigned(
    connection,
    keypairWallet(kp),
    data.tx,
    data.lastValidBlockHeight,
  );
}

/**
 * Make every persona usable for the demo story: fund it if it runs low, then
 * register it as a juror. Jurors must exist before an outcome is proposed to
 * vote on it, and Bob and Carol must be jurors to propose and challenge, so
 * this runs for all personas as soon as the demo wallet connects.
 */
export async function ensurePersonasReady(
  connection: Connection,
  onEvent: (e: OnboardEvent) => void,
  opts: { skipFunding?: Set<string> } = {},
): Promise<void> {
  const people = PERSONAS.map((persona) => ({
    persona,
    kp: personaKeypair(persona.id),
  }));
  const done = await registeredJurors(
    connection,
    people.map((p) => p.kp.publicKey),
  );
  for (const { persona, kp } of people) {
    const addr = kp.publicKey.toBase58();
    if (done.has(addr)) continue;
    try {
      let lamports = await connection.getBalance(kp.publicKey);
      const ata = getAssociatedTokenAddressSync(MUSDC_MINT, kp.publicKey);
      const musdc = await connection
        .getTokenAccountBalance(ata)
        .then((b) => BigInt(b.value.amount))
        .catch(() => BigInt(0));
      if (
        (lamports < lowSolLamports(persona.id) || musdc < LOW_MUSDC) &&
        !opts.skipFunding?.has(addr)
      ) {
        onEvent({ kind: "funding", persona });
        const r = await fundWallet(addr, persona.id).catch((e: unknown) => ({
          ok: false as const,
          error: e instanceof Error ? e.message : String(e),
          sol: undefined,
          musdc: undefined,
        }));
        if (!r.ok) {
          // A refused top-up (cooldown, rate limit) must not block registration:
          // it only needs a little SOL, which the wallet may already have.
          if (lamports < MIN_SOL_TO_REGISTER)
            throw new Error(r.error ?? "Funding failed.");
          onEvent({
            kind: "funded",
            persona,
            sol: false,
            musdc: false,
            note: r.error ?? "Funding failed.",
          });
        } else {
          const note = [
            r.sol?.sent ? null : r.sol?.note,
            r.musdc?.ok === false ? r.musdc.note : null,
          ]
            .filter((x): x is string => !!x && !/Already has/.test(x))
            .join(" ");
          onEvent({
            kind: "funded",
            persona,
            sol: !!r.sol?.sent,
            musdc: !!r.musdc?.ok,
            note: note || undefined,
          });
          // Nothing is on its way: don't wait for SOL that will never arrive.
          if (!r.sol?.sent && lamports < MIN_SOL_TO_REGISTER) {
            throw new Error(
              r.sol?.note ??
                "The demo faucet couldn't send devnet SOL. Try again later or use faucet.solana.com.",
            );
          }
        }
      }
      for (let i = 0; i < 30 && lamports < MIN_SOL_TO_REGISTER; i++) {
        await sleep(2000);
        lamports = await connection.getBalance(kp.publicKey);
      }
      if (lamports < MIN_SOL_TO_REGISTER)
        throw new Error("No devnet SOL arrived to pay the registration rent.");
      onEvent({ kind: "registering", persona });
      const signature = await registerDemoJuror(connection, kp);
      onEvent({ kind: "registered", persona, signature });
    } catch (e) {
      onEvent({ kind: "error", persona, message: describeError(e) });
      if (e instanceof RegistrationUnavailableError) return;
    }
  }
}
