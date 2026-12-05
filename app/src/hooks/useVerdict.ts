"use client";
import { useCallback } from "react";
import { PublicKey } from "@solana/web3.js";
import { useConnection } from "@solana/wallet-adapter-react";
import { getAssociatedTokenAddressSync, AccountLayout } from "@solana/spl-token";
import { usePoll } from "./usePoll";
import BN from "bn.js";
import {
  fetchAllMetas,
  fetchConfig,
  fetchJuror,
  fetchMetaByPmMarket,
  fetchVaultBalance,
  type MetaView,
} from "@/lib/verdict";
import { fetchPmMarket, fetchPmMarkets, type PmMarketView } from "@/lib/pmamm";
import { MUSDC_MINT } from "@/lib/constants";
import { authorityPda } from "@/lib/pda";

export interface MarketRowData {
  meta: MetaView;
  pm: PmMarketView | null;
  /** mUSDC held by the market's pm-AMM vault, in whole mUSDC: how much money is in play. */
  pool: number;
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
      const pools = new Map<string, number>();
      for (let i = 0; i < metas.length; i += 100) {
        const chunk = metas.slice(i, i + 100);
        const infos = await connection.getMultipleAccountsInfo(chunk.map((m) => m.pmVault));
        infos.forEach((info, j) => {
          if (info && info.data.length >= AccountLayout.span)
            pools.set(chunk[j].pmVault.toBase58(), Number(AccountLayout.decode(info.data).amount) / 1e6);
        });
      }
      return metas.map((meta) => ({
        meta,
        pm: pms.get(meta.pmMarket.toBase58()) ?? null,
        pool: pools.get(meta.pmVault.toBase58()) ?? 0,
      }));
    },
    [connection],
    intervalMs,
  );
}

export interface MarketData {
  meta: MetaView | null;
  pm: PmMarketView | null;
  /** mUSDC in the pm-AMM vault (raw). */
  vault: BN | null;
  /** Unswept pm-AMM creator fees of this market (raw). */
  fees: BN | null;
}

export function useMarket(pmMarket: PublicKey | null, intervalMs = 5_000) {
  const { connection } = useConnection();
  return usePoll<MarketData | null>(
    pmMarket
      ? async () => {
          const [meta, pm] = await Promise.all([
            fetchMetaByPmMarket(connection, pmMarket),
            fetchPmMarket(connection, pmMarket),
          ]);
          if (!meta) return { meta, pm, vault: null, fees: null };
          // The vault balance sizes the next bond; the fee account holds pm-AMM creator
          // fees that finalize sweeps into the bounty.
          const [vault, fees] = await Promise.all([
            fetchVaultBalance(connection, meta.pmVault),
            fetchVaultBalance(connection, getAssociatedTokenAddressSync(MUSDC_MINT, authorityPda(pmMarket), true)),
          ]);
          return { meta, pm, vault, fees };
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

/** The wallet's juror record (null when not registered). */
export function useJuror(wallet: PublicKey | null, intervalMs = 15_000) {
  const { connection } = useConnection();
  const fn = useCallback(
    () => (wallet ? fetchJuror(connection, wallet) : Promise.resolve(null)),
    [connection, wallet],
  );
  return usePoll(fn, [fn], intervalMs);
}
