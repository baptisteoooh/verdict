"use client";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import type { TransactionInstruction } from "@solana/web3.js";
import { sendIxs } from "@/lib/tx";
import { describeError } from "@/lib/errors";
import { explorerTx } from "@/lib/constants";
import { refreshAll } from "@/hooks/usePoll";
import { DemoWalletAdapter } from "@/lib/demo/DemoWalletAdapter";

type ToastKind = "pending" | "success" | "error" | "info";
interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  body?: string;
  sig?: string;
}

interface TxApi {
  /** Build instructions, sign, send, confirm. Returns the signature or null on failure. */
  run: (label: string, build: () => Promise<TransactionInstruction[]>) => Promise<string | null>;
  /** Run any async step that returns a signature, with the same toasts. */
  runCustom: (label: string, fn: () => Promise<string>) => Promise<string | null>;
  notify: (kind: ToastKind, title: string, body?: string) => void;
  busy: string | null;
}

const Ctx = createContext<TxApi | null>(null);
let nextId = 1;

export function TxProvider({ children }: { children: ReactNode }) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const push = useCallback((t: Omit<Toast, "id">, ttl = 7000) => {
    const id = nextId++;
    setToasts((all) => [...all.slice(-3), { ...t, id }]);
    if (ttl) setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), ttl);
    return id;
  }, []);
  const drop = (id: number) => setToasts((all) => all.filter((x) => x.id !== id));

  const runCustom = useCallback(
    async (label: string, fn: () => Promise<string>) => {
      if (!wallet.publicKey) {
        setVisible(true);
        return null;
      }
      setBusy(label);
      const demo = wallet.wallet?.adapter instanceof DemoWalletAdapter;
      const pendingId = push(
        {
          kind: "pending",
          title: label,
          body: demo
            ? "Signed by the demo wallet. Waiting for devnet confirmation…"
            : "Approve in your wallet, then wait for devnet confirmation.",
        },
        0,
      );
      try {
        const sig = await fn();
        drop(pendingId);
        push({ kind: "success", title: `${label}: confirmed`, sig });
        refreshAll();
        // The RPC proxy caches reads for ~1.5 s: refetch once more after that.
        setTimeout(refreshAll, 2500);
        return sig;
      } catch (e) {
        console.error(label, e);
        drop(pendingId);
        push({ kind: "error", title: `${label} failed`, body: describeError(e) }, 12000);
        return null;
      } finally {
        setBusy(null);
      }
    },
    [wallet.publicKey, wallet.wallet, setVisible, push],
  );

  const run = useCallback(
    (label: string, build: () => Promise<TransactionInstruction[]>) =>
      runCustom(label, async () => sendIxs(connection, wallet, await build())),
    [runCustom, connection, wallet],
  );

  const notify = useCallback(
    (kind: ToastKind, title: string, body?: string) => {
      push({ kind, title, body }, kind === "error" ? 12000 : 7000);
    },
    [push],
  );

  return (
    <Ctx.Provider value={{ run, runCustom, notify, busy }}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === "error" ? "alert" : "status"}>
            <div className="toast-head">
              {t.kind === "pending" && <span className="spinner" aria-hidden />}
              <strong>{t.title}</strong>
              <button className="toast-x" onClick={() => drop(t.id)} aria-label="Dismiss">
                ×
              </button>
            </div>
            {t.body && <p>{t.body}</p>}
            {t.sig && (
              <a href={explorerTx(t.sig)} target="_blank" rel="noreferrer">
                View on explorer
              </a>
            )}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useTx(): TxApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTx outside TxProvider");
  return v;
}
