import { Program, type Provider } from "@anchor-lang/core";
import BN from "bn.js";
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  type TransactionInstruction,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import idl from "@/idl/verdict.json";
import type { Verdict } from "@/idl/verdict";
import {
  CREATE_MARKET_CU,
  MUSDC_MINT,
  PM_AMM_PROGRAM_ID,
  TOKEN_METADATA_PROGRAM_ID,
} from "./constants";
import {
  authorityPda,
  configPda,
  escrowPda,
  jurorPda,
  marketMetaPda,
  metadataPda,
  noMintPda,
  pmMarketPda,
  pmVaultPda,
  votePda,
  yesMintPda,
} from "./pda";

export type Side = "yes" | "no";
export type StatusName = "open" | "proposed" | "disputed" | "resolved";

const programCache = new WeakMap<Connection, Program<Verdict>>();

/** Read-only Verdict program client (instruction building + account decoding). */
export function verdictProgram(connection: Connection): Program<Verdict> {
  let p = programCache.get(connection);
  if (!p) {
    p = new Program<Verdict>(idl as Verdict, { connection } as Provider);
    programCache.set(connection, p);
  }
  return p;
}

const enumKey = <T extends string>(v: unknown): T => Object.keys(v as object)[0] as T;
const outcomeArg = (side: Side) => (side === "yes" ? { yes: {} } : { no: {} });
const num = (b: BN | number) => (typeof b === "number" ? b : b.toNumber());

// ------------------------------------------------------------------ models

export interface ConfigView {
  admin: PublicKey;
  attester: PublicKey;
  collateralMint: PublicKey;
  bondAmount: BN;
  livenessSecs: number;
  voteSecs: number;
  marketFundingLamports: number;
  marketCount: number;
  jurorCount: number;
}

export interface MetaView {
  address: PublicKey;
  pmMarket: PublicKey;
  marketId: BN;
  creator: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
  endTs: number;
  question: string;
  rules: string;
  status: StatusName;
  bondAmount: BN;
  livenessSecs: number;
  voteSecs: number;
  proposer: PublicKey;
  proposedOutcome: Side;
  proposalTs: number;
  challenger: PublicKey;
  disputeEndTs: number;
  votesYes: number;
  votesNo: number;
  finalOutcome: Side;
  resolvedTs: number;
  disputed: boolean;
  jurorPool: BN;
  majorityVotes: number;
}

export interface VoteView {
  address: PublicKey;
  marketMeta: PublicKey;
  juror: PublicKey;
  outcome: Side;
  claimed: boolean;
}

export interface JurorView {
  wallet: PublicKey;
  registeredTs: number;
  votesCast: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toMeta(address: PublicKey, a: any): MetaView {
  return {
    address,
    pmMarket: a.pmMarket,
    marketId: a.marketId,
    creator: a.creator,
    yesMint: a.yesMint,
    noMint: a.noMint,
    endTs: num(a.endTs),
    question: a.question,
    rules: a.rules,
    status: enumKey<StatusName>(a.status),
    bondAmount: a.bondAmount,
    livenessSecs: num(a.livenessSecs),
    voteSecs: num(a.voteSecs),
    proposer: a.proposer,
    proposedOutcome: enumKey<Side>(a.proposedOutcome),
    proposalTs: num(a.proposalTs),
    challenger: a.challenger,
    disputeEndTs: num(a.disputeEndTs),
    votesYes: a.votesYes,
    votesNo: a.votesNo,
    finalOutcome: enumKey<Side>(a.finalOutcome),
    resolvedTs: num(a.resolvedTs),
    disputed: a.disputed,
    jurorPool: a.jurorPool,
    majorityVotes: a.majorityVotes,
  };
}

// ------------------------------------------------------------------ reads

export async function fetchConfig(connection: Connection): Promise<ConfigView | null> {
  const c = await verdictProgram(connection).account.config.fetchNullable(configPda());
  if (!c) return null;
  return {
    admin: c.admin,
    attester: c.attester,
    collateralMint: c.collateralMint,
    bondAmount: c.bondAmount,
    livenessSecs: num(c.livenessSecs),
    voteSecs: num(c.voteSecs),
    marketFundingLamports: num(c.marketFundingLamports),
    marketCount: num(c.marketCount),
    jurorCount: num(c.jurorCount),
  };
}

export async function fetchAllMetas(connection: Connection): Promise<MetaView[]> {
  const all = await verdictProgram(connection).account.marketMeta.all();
  return all.map((x) => toMeta(x.publicKey, x.account));
}

export async function fetchMetaByPmMarket(
  connection: Connection,
  pmMarket: PublicKey,
): Promise<MetaView | null> {
  const address = marketMetaPda(pmMarket);
  const a = await verdictProgram(connection).account.marketMeta.fetchNullable(address);
  return a ? toMeta(address, a) : null;
}

export async function fetchJuror(connection: Connection, wallet: PublicKey): Promise<JurorView | null> {
  const j = await verdictProgram(connection).account.juror.fetchNullable(jurorPda(wallet));
  if (!j) return null;
  return { wallet: j.wallet, registeredTs: num(j.registeredTs), votesCast: j.votesCast };
}

export async function fetchVote(
  connection: Connection,
  marketMeta: PublicKey,
  wallet: PublicKey,
): Promise<VoteView | null> {
  const address = votePda(marketMeta, wallet);
  const v = await verdictProgram(connection).account.vote.fetchNullable(address);
  if (!v) return null;
  return {
    address,
    marketMeta: v.marketMeta,
    juror: v.juror,
    outcome: enumKey<Side>(v.outcome),
    claimed: v.claimed,
  };
}

/** All votes cast by a wallet (Vote layout: disc 8 | market_meta 32 | juror 32 ...). */
export async function fetchVotesByJuror(connection: Connection, wallet: PublicKey): Promise<VoteView[]> {
  const all = await verdictProgram(connection).account.vote.all([
    { memcmp: { offset: 8 + 32, bytes: wallet.toBase58() } },
  ]);
  return all.map((x) => ({
    address: x.publicKey,
    marketMeta: x.account.marketMeta,
    juror: x.account.juror,
    outcome: enumKey<Side>(x.account.outcome),
    claimed: x.account.claimed,
  }));
}

// ----------------------------------------------------------- resolution logic

/** Which side the jury currently favors; null on a tie. */
export function majoritySide(meta: MetaView): Side | null {
  if (meta.votesYes === meta.votesNo) return null;
  return meta.votesYes > meta.votesNo ? "yes" : "no";
}

/**
 * The party whose bond is returned on finalize: the proposer when undisputed,
 * otherwise whoever sided with the jury majority. On a tie finalize only
 * extends voting, so any valid token account works (we pass the proposer's).
 */
export function finalizeWinner(meta: MetaView): PublicKey {
  if (meta.status === "disputed") {
    const side = majoritySide(meta);
    if (side && side !== meta.proposedOutcome) return meta.challenger;
  }
  return meta.proposer;
}

/** Amount a majority juror can claim from a resolved dispute. */
export function jurorShare(meta: MetaView): BN {
  if (meta.majorityVotes === 0) return new BN(0);
  return meta.jurorPool.divn(meta.majorityVotes);
}

// ------------------------------------------------------------ instructions

export function randomMarketId(): BN {
  // pm-AMM ids are global; 53 random bits keep collisions negligible and stay JS-safe.
  const bytes = crypto.getRandomValues(new Uint8Array(7));
  bytes[0] &= 0x1f;
  let hex = "";
  bytes.forEach((b) => (hex += b.toString(16).padStart(2, "0")));
  const id = new BN(hex, 16);
  return id.isZero() ? new BN(1) : id;
}

export async function buildCreateMarket(
  connection: Connection,
  args: {
    creator: PublicKey;
    marketId: BN;
    endTs: number;
    question: string;
    rules: string;
    initialPriceBps: number;
  },
): Promise<{ ixs: TransactionInstruction[]; pmMarket: PublicKey }> {
  const program = verdictProgram(connection);
  const pmMarket = pmMarketPda(args.marketId);
  const yesMint = yesMintPda(pmMarket);
  const noMint = noMintPda(pmMarket);
  const meta = marketMetaPda(pmMarket);
  const ix = await program.methods
    .createMarket(args.marketId, new BN(args.endTs), args.question, args.rules, args.initialPriceBps)
    .accountsStrict({
      creator: args.creator,
      config: configPda(),
      authority: authorityPda(),
      marketMeta: meta,
      escrow: escrowPda(meta),
      collateralMint: MUSDC_MINT,
      pmMarket,
      yesMint,
      noMint,
      pmVault: pmVaultPda(pmMarket),
      yesMetadata: metadataPda(yesMint),
      noMetadata: metadataPda(noMint),
      tokenMetadataProgram: TOKEN_METADATA_PROGRAM_ID,
      pmAmmProgram: PM_AMM_PROGRAM_ID,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
      rent: SYSVAR_RENT_PUBKEY,
    })
    .instruction();
  return {
    ixs: [ComputeBudgetProgram.setComputeUnitLimit({ units: CREATE_MARKET_CU }), ix],
    pmMarket,
  };
}

export async function buildPropose(
  connection: Connection,
  meta: MetaView,
  proposer: PublicKey,
  side: Side,
): Promise<TransactionInstruction[]> {
  const token = getAssociatedTokenAddressSync(MUSDC_MINT, proposer);
  const ix = await verdictProgram(connection)
    .methods.propose(outcomeArg(side))
    .accountsStrict({
      proposer,
      marketMeta: meta.address,
      escrow: escrowPda(meta.address),
      proposerToken: token,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
  return [createAssociatedTokenAccountIdempotentInstruction(proposer, token, proposer, MUSDC_MINT), ix];
}

export async function buildChallenge(
  connection: Connection,
  meta: MetaView,
  challenger: PublicKey,
): Promise<TransactionInstruction[]> {
  const token = getAssociatedTokenAddressSync(MUSDC_MINT, challenger);
  const ix = await verdictProgram(connection)
    .methods.challenge()
    .accountsStrict({
      challenger,
      marketMeta: meta.address,
      escrow: escrowPda(meta.address),
      challengerToken: token,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
  return [createAssociatedTokenAccountIdempotentInstruction(challenger, token, challenger, MUSDC_MINT), ix];
}

export async function buildFinalize(
  connection: Connection,
  meta: MetaView,
  cranker: PublicKey,
): Promise<TransactionInstruction[]> {
  const winner = finalizeWinner(meta);
  const winnerToken = getAssociatedTokenAddressSync(MUSDC_MINT, winner);
  const ix = await verdictProgram(connection)
    .methods.finalize()
    .accountsStrict({
      cranker,
      config: configPda(),
      marketMeta: meta.address,
      escrow: escrowPda(meta.address),
      winnerToken,
      authority: authorityPda(),
      pmMarket: meta.pmMarket,
      pmAmmProgram: PM_AMM_PROGRAM_ID,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
  return [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
    // The winner's mUSDC account normally exists (they posted a bond from it), but be safe.
    createAssociatedTokenAccountIdempotentInstruction(cranker, winnerToken, winner, MUSDC_MINT),
    ix,
  ];
}

export async function buildVote(
  connection: Connection,
  meta: MetaView,
  voter: PublicKey,
  side: Side,
): Promise<TransactionInstruction[]> {
  const ix = await verdictProgram(connection)
    .methods.vote(outcomeArg(side))
    .accountsStrict({
      voter,
      juror: jurorPda(voter),
      marketMeta: meta.address,
      vote: votePda(meta.address, voter),
      voterYesAta: getAssociatedTokenAddressSync(meta.yesMint, voter),
      voterNoAta: getAssociatedTokenAddressSync(meta.noMint, voter),
      systemProgram: SystemProgram.programId,
    })
    .instruction();
  return [ix];
}

export async function buildClaimJurorReward(
  connection: Connection,
  meta: MetaView,
  voter: PublicKey,
): Promise<TransactionInstruction[]> {
  const voterToken = getAssociatedTokenAddressSync(MUSDC_MINT, voter);
  const ix = await verdictProgram(connection)
    .methods.claimJurorReward()
    .accountsStrict({
      voter,
      marketMeta: meta.address,
      vote: votePda(meta.address, voter),
      escrow: escrowPda(meta.address),
      voterToken,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
  return [createAssociatedTokenAccountIdempotentInstruction(voter, voterToken, voter, MUSDC_MINT), ix];
}

export async function buildRegisterJuror(
  connection: Connection,
  wallet: PublicKey,
  attester: PublicKey,
  nullifierHash: Uint8Array,
  nullifierAccount: PublicKey,
): Promise<TransactionInstruction> {
  return verdictProgram(connection)
    .methods.registerJuror(Array.from(nullifierHash))
    .accountsStrict({
      wallet,
      attester,
      config: configPda(),
      nullifier: nullifierAccount,
      juror: jurorPda(wallet),
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export const VERDICT_ERRORS: Map<number, { name: string; msg: string }> = new Map(
  (idl as { errors?: { code: number; name: string; msg?: string }[] }).errors?.map((e) => [
    e.code,
    { name: e.name, msg: e.msg ?? e.name },
  ]) ?? [],
);
