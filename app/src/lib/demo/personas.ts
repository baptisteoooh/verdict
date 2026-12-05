import { Keypair, PublicKey } from "@solana/web3.js";

/**
 * Demo personas: in-browser devnet keypairs so anyone can play every role of
 * the Verdict story (create, trade, propose, challenge, judge) without
 * installing a wallet. Keys live in this browser's localStorage only. Each
 * persona is registered as a juror on first use (demo mode: World ID
 * verification simulated).
 */
export interface Persona {
  id: string;
  name: string;
  role: string;
}

export const PERSONAS: readonly Persona[] = [
  // The guided demo's single wallet: the visitor plays every role with it, robots play the rest.
  { id: "you", name: "You", role: "demo visitor" },
  { id: "alice", name: "Alice", role: "creator & trader" },
  { id: "bob", name: "Bob", role: "proposer" },
  { id: "carol", name: "Carol", role: "challenger" },
  { id: "juror1", name: "Juror 1", role: "juror" },
  { id: "juror2", name: "Juror 2", role: "juror" },
  { id: "juror3", name: "Juror 3", role: "juror who also trades" },
];

const KEYS_STORAGE = "verdict:demo:keys:v1";
const ACTIVE_STORAGE = "verdict:demo:active";

function readKeys(): Record<string, number[]> {
  try {
    const raw = window.localStorage.getItem(KEYS_STORAGE);
    const parsed = raw ? (JSON.parse(raw) as Record<string, number[]>) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function personaById(id: string | null | undefined): Persona {
  return PERSONAS.find((p) => p.id === id) ?? PERSONAS[0];
}

export function activePersonaId(): string {
  try {
    return personaById(window.localStorage.getItem(ACTIVE_STORAGE)).id;
  } catch {
    return PERSONAS[0].id;
  }
}

export function setActivePersonaId(id: string): void {
  window.localStorage.setItem(ACTIVE_STORAGE, personaById(id).id);
}

/** The persona's keypair, created on first use and kept in localStorage. */
export function personaKeypair(id: string): Keypair {
  const keys = readKeys();
  const existing = keys[id];
  if (Array.isArray(existing) && existing.length === 64) {
    try {
      return Keypair.fromSecretKey(Uint8Array.from(existing));
    } catch {
      /* corrupted entry: regenerate below */
    }
  }
  const kp = Keypair.generate();
  keys[id] = Array.from(kp.secretKey);
  window.localStorage.setItem(KEYS_STORAGE, JSON.stringify(keys));
  return kp;
}

/** Public keys of the personas created so far in this browser (no key generation). */
export function knownPersonaKeys(): Map<string, Persona> {
  const out = new Map<string, Persona>();
  const keys = readKeys();
  for (const p of PERSONAS) {
    const sk = keys[p.id];
    if (!Array.isArray(sk) || sk.length !== 64) continue;
    try {
      out.set(new PublicKey(Uint8Array.from(sk.slice(32))).toBase58(), p);
    } catch {
      /* ignore */
    }
  }
  return out;
}

/** Which persona owns this address, if it is one of this browser's demo wallets. */
export function personaOf(
  address: string | PublicKey | null | undefined,
): Persona | null {
  if (!address || typeof window === "undefined") return null;
  return (
    knownPersonaKeys().get(
      typeof address === "string" ? address : address.toBase58(),
    ) ?? null
  );
}

/** "Bob" for this browser's demo wallets, otherwise a short address. */
export function whoIs(address: string | PublicKey): string {
  const a = typeof address === "string" ? address : address.toBase58();
  return personaOf(a)?.name ?? `${a.slice(0, 4)}…${a.slice(-4)}`;
}
