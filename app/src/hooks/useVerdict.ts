"use client";
import { useCallback } from "react";
import { PublicKey } from "@solana/web3.js";
import { useConnection } from "@solana/wallet-adapter-react";
import { getAssociatedTokenAddressSync, AccountLayout } from "@solana/spl-token";
import { usePoll } from "./usePoll";
import { fetchAllMetas, fetchConfig, fetchMetaByPmMarket, type MetaView } from "@/lib/verdict";
import { fetchPmMarket, fetchPmMarkets, type PmMarketView } from "@/lib/pmamm";
import { MUSDC_MINT } from "@/lib/constants";

export interface MarketRowData {
  meta: MetaView;
  pm: PmMarketView | null;
}

export function useConfig() {
  const { connection } = useConnection();
  return usePoll(() => fetchConfig(connection), [connection], 60_000);
}

export function useMarkets(intervalMs = 15_000) {
  const { connection } = useConnection();
  return usePoll<MarketRowData[]>(
    async () => {
      const metas = await fetchAllMetas(connection);
      const pms = await fetchPmMarkets(
        connection,
        metas.map((m) => m.pmMarket),
      );
      return metas.map((meta) => ({ meta, pm: pms.get(meta.pmMarket.toBase58()) ?? null }));
    },
    [connection],
    intervalMs,
  );
}

export function useMarket(pmMarket: PublicKey | null, intervalMs = 5_000) {
  const { connection } = useConnection();
  return usePoll<{ meta: MetaView | null; pm: PmMarketView | null } | null>(
    pmMarket
      ? async () => {
          const [meta, pm] = await Promise.all([
            fetchMetaByPmMarket(connection, pmMarket),
            fetchPmMarket(connection, pmMarket),
          ]);
          return { meta, pm };
        }
      : null,
    [connection, pmMarket?.toBase58()],
    intervalMs,
  );
}

export interface Balances {
  sol: number;
  /** Raw 6dp balances keyed by mint. */
  tokens: Record<string, bigint>;
}

/** SOL + SPL balances (ATAs) for the given mints. mUSDC is always included. */
export function useBalances(owner: PublicKey | null, mints: PublicKey[] = [], intervalMs = 10_000) {
  const { connection } = useConnection();
  const key = mints.map((m) => m.toBase58()).join(",");
  const fn = useCallback(async (): Promise<Balances> => {
    if (!owner) return { sol: 0, tokens: {} };
    const all = [MUSDC_MINT, ...mints.filter((m) => !m.equals(MUSDC_MINT))];
    const atas = all.map((m) => getAssociatedTokenAddressSync(m, owner, true));
    const [lamports, infos] = await Promise.all([
      connection.getBalance(owner),
      connection.getMultipleAccountsInfo(atas),
    ]);
    const tokens: Record<string, bigint> = {};
    all.forEach((m, i) => {
      const info = infos[i];
      tokens[m.toBase58()] = info && info.data.length >= AccountLayout.span
        ? AccountLayout.decode(info.data).amount
        : BigInt(0);
    });
    return { sol: lamports / 1e9, tokens };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, owner, key]);
  return usePoll(owner ? fn : null, [fn], intervalMs);
}
