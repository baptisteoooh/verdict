import {
  BaseSignerWalletAdapter,
  WalletNotConnectedError,
  WalletReadyState,
  isVersionedTransaction,
  type TransactionOrVersionedTransaction,
  type WalletName,
} from "@solana/wallet-adapter-base";
import type { Keypair, PublicKey } from "@solana/web3.js";
import {
  activePersonaId,
  personaById,
  personaKeypair,
  setActivePersonaId,
  type Persona,
} from "./personas";

export const DEMO_WALLET_NAME =
  "Demo wallets (devnet)" as WalletName<"Demo wallets (devnet)">;

const ICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#cfa850"/>' +
      '<circle cx="12" cy="12" r="4.2" fill="#241a05"/><circle cx="21" cy="13" r="3.4" fill="#241a05"/>' +
      '<path d="M5 26c0-4.4 3.1-7.5 7-7.5s7 3.1 7 7.5M16.5 26c.4-3.6 2.4-6 4.5-6s4.4 2.4 4.8 6" stroke="#241a05" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>',
  );

/**
 * A wallet-adapter backed by in-browser demo keypairs (one per persona).
 * Signs instantly, no popup. Devnet test funds only: the secret keys sit in
 * localStorage, so this must never hold anything of value.
 */
export class DemoWalletAdapter extends BaseSignerWalletAdapter {
  name = DEMO_WALLET_NAME;
  url = "https://solana.com/docs/core/accounts";
  icon = ICON;
  // Always available in the browser; listed first in the wallet modal.
  readyState = WalletReadyState.Installed;
  supportedTransactionVersions = new Set(["legacy", 0] as const);

  private _keypair: Keypair | null = null;
  private _connecting = false;

  get publicKey(): PublicKey | null {
    return this._keypair?.publicKey ?? null;
  }

  get connecting(): boolean {
    return this._connecting;
  }

  get persona(): Persona {
    return personaById(activePersonaId());
  }

  async connect(): Promise<void> {
    // No early return when already connected: the provider may re-request a
    // connection (React StrictMode remounts its effects) and only learns the
    // public key from the `connect` event, so always emit it.
    if (this._connecting) return;
    this._connecting = true;
    try {
      this._keypair = personaKeypair(activePersonaId());
      this.emit("connect", this._keypair.publicKey);
    } finally {
      this._connecting = false;
    }
  }

  async disconnect(): Promise<void> {
    this._keypair = null;
    this.emit("disconnect");
  }

  /** Become another persona. If connected, the app sees a new public key right away. */
  switchPersona(id: string): void {
    setActivePersonaId(id);
    if (!this._keypair) {
      void this.connect();
      return;
    }
    this._keypair = personaKeypair(id);
    this.emit("connect", this._keypair.publicKey);
  }

  async signTransaction<
    T extends TransactionOrVersionedTransaction<
      this["supportedTransactionVersions"]
    >,
  >(transaction: T): Promise<T> {
    const kp = this._keypair;
    if (!kp) throw new WalletNotConnectedError();
    if (isVersionedTransaction(transaction)) {
      transaction.sign([kp]);
    } else {
      // partialSign keeps signatures already present (e.g. the attester's on register_juror).
      transaction.partialSign(kp);
    }
    return transaction;
  }
}
