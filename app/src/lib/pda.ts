import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import {
  PM_AMM_PROGRAM_ID,
  TOKEN_METADATA_PROGRAM_ID,
  VERDICT_PROGRAM_ID,
} from "./constants";

const enc = (s: string) => Buffer.from(s, "utf8");
const pda = (seeds: (Buffer | Uint8Array)[], program: PublicKey) =>
  PublicKey.findProgramAddressSync(seeds, program)[0];

// ---- Verdict
export const configPda = () => pda([enc("config")], VERDICT_PROGRAM_ID);
/** Per-market pm-AMM authority (also receives that market's pm-AMM creator fees). */
export const authorityPda = (pmMarket: PublicKey) =>
  pda([enc("authority"), pmMarket.toBuffer()], VERDICT_PROGRAM_ID);
export const marketMetaPda = (pmMarket: PublicKey) =>
  pda([enc("meta"), pmMarket.toBuffer()], VERDICT_PROGRAM_ID);
export const escrowPda = (marketMeta: PublicKey) =>
  pda([enc("escrow"), marketMeta.toBuffer()], VERDICT_PROGRAM_ID);
export const nullifierPda = (nullifierHash: Uint8Array) =>
  pda([enc("nullifier"), Buffer.from(nullifierHash)], VERDICT_PROGRAM_ID);
export const jurorPda = (wallet: PublicKey) =>
  pda([enc("juror"), wallet.toBuffer()], VERDICT_PROGRAM_ID);
/** Exists only for jurors whose real World ID proof the attester verified (never demo jurors). */
export const verifiedPda = (wallet: PublicKey) =>
  pda([enc("verified"), wallet.toBuffer()], VERDICT_PROGRAM_ID);
/** Votes are scoped to a dispute round (a round ends when a dispute is aborted). */
export const votePda = (marketMeta: PublicKey, round: number, wallet: PublicKey) =>
  pda([enc("vote"), marketMeta.toBuffer(), Buffer.from([round]), wallet.toBuffer()], VERDICT_PROGRAM_ID);

// ---- pm-AMM
export const pmMarketPda = (marketId: BN) =>
  pda([enc("market"), marketId.toArrayLike(Buffer, "le", 8)], PM_AMM_PROGRAM_ID);
export const yesMintPda = (market: PublicKey) =>
  pda([enc("yes_mint"), market.toBuffer()], PM_AMM_PROGRAM_ID);
export const noMintPda = (market: PublicKey) =>
  pda([enc("no_mint"), market.toBuffer()], PM_AMM_PROGRAM_ID);
export const pmVaultPda = (market: PublicKey) =>
  pda([enc("vault"), market.toBuffer()], PM_AMM_PROGRAM_ID);
export const metadataPda = (mint: PublicKey) =>
  pda([enc("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer()], TOKEN_METADATA_PROGRAM_ID);
