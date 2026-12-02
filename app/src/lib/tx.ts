import {
  Connection,
  PublicKey,
  SendTransactionError,
  Transaction,
  type TransactionInstruction,
  type TransactionSignature,
} from "@solana/web3.js";

export interface SignerWallet {
  publicKey: PublicKey | null;
  signTransaction?: <T extends Transaction>(tx: T) => Promise<T>;
}

export class TxFailedError extends Error {
  logs: string[];
  signature?: string;
  constructor(message: string, logs: string[] = [], signature?: string) {
    super(message);
    this.logs = logs;
    this.signature = signature;
  }
}

/**
 * Poll getSignatureStatuses until confirmed (no websocket subscriptions, so it
 * works through the HTTP-only /api/rpc proxy).
 */
export async function confirmByPolling(
  connection: Connection,
  signature: TransactionSignature,
  lastValidBlockHeight: number,
  timeoutMs = 90_000,
): Promise<void> {
  const start = Date.now();
  let i = 0;
  while (Date.now() - start < timeoutMs) {
    const { value } = await connection.getSignatureStatuses([signature]);
    const st = value[0];
    if (st?.err) {
      const tx = await connection
        .getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 })
        .catch(() => null);
      throw new TxFailedError(
        `Transaction failed: ${JSON.stringify(st.err)}`,
        tx?.meta?.logMessages ?? [],
        signature,
      );
    }
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return;
    if (i % 5 === 4) {
      const height = await connection.getBlockHeight("confirmed");
      if (height > lastValidBlockHeight) {
        throw new TxFailedError("Transaction expired: block height exceeded", [], signature);
      }
    }
    i++;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new TxFailedError("Timed out waiting for confirmation. Check the explorer.", [], signature);
}

async function sendRaw(connection: Connection, raw: Buffer | Uint8Array): Promise<string> {
  try {
    return await connection.sendRawTransaction(raw, { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 });
  } catch (e) {
    if (e instanceof SendTransactionError) {
      const logs = (await e.getLogs(connection).catch(() => null)) ?? e.logs ?? [];
      throw new TxFailedError(e.message, logs);
    }
    throw e;
  }
}

/** Build, sign with the wallet, send through our RPC and confirm by polling. */
export async function sendIxs(
  connection: Connection,
  wallet: SignerWallet,
  ixs: TransactionInstruction[],
): Promise<string> {
  if (!wallet.publicKey || !wallet.signTransaction) throw new Error("Connect a wallet first.");
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: wallet.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
  const signed = await wallet.signTransaction(tx);
  const sig = await sendRaw(connection, signed.serialize());
  await confirmByPolling(connection, sig, lastValidBlockHeight);
  return sig;
}

/** Sign (as fee payer) a transaction that a server already partially signed, then send. */
export async function sendPartiallySigned(
  connection: Connection,
  wallet: SignerWallet,
  base64Tx: string,
  lastValidBlockHeight: number,
): Promise<string> {
  if (!wallet.publicKey || !wallet.signTransaction) throw new Error("Connect a wallet first.");
  const tx = Transaction.from(Buffer.from(base64Tx, "base64"));
  const signed = await wallet.signTransaction(tx);
  const sig = await sendRaw(connection, signed.serialize());
  await confirmByPolling(connection, sig, lastValidBlockHeight);
  return sig;
}
