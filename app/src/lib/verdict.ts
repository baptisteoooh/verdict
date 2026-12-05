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
  ASSOCIATED_TOKEN_PROGRAM_ID,
  AccountLayout,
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
  verifiedPda,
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
  /** Bond = clamp(pool * bondBps / 10_000, minBond, maxBond), raw 6dp. */
  minBond: BN;
  maxBond: BN;
  bondBps: number;
  livenessSecs: number;
  voteSecs: number;
  minVotes: number;
  maxExtensions: number;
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
  pmVault: PublicKey;
  endTs: number;
  question: string;
  rules: string;
  status: StatusName;
  minBond: BN;
  maxBond: BN;
  bondBps: number;
  livenessSecs: number;
  voteSecs: number;
  minVotes: number;
  maxExtensions: number;
  /** Bond of the current proposal (0 while open). */
  bondAmount: BN;
  proposer: PublicKey;
  proposedOutcome: Side;
  proposalTs: number;
  challenger: PublicKey;
  disputeEndTs: number;
  votesYes: number;
  votesNo: number;
  /** Dispute round: incremented each time a dispute is aborted. */
  round: number;
  extensions: number;
  finalOutcome: Side;
  resolvedTs: number;
  disputed: boolean;
  /**
   * Resolution bounty in escrow: top-ups, plus swept pm-AMM creator fees once
   * resolved. Always paid to the winning party (the proposer, or the challenger who caught a lie).
   */
  bounty: BN;
  jurorPool: BN;
  majorityVotes: number;
  /**
   * The answer the market settles to if its disputes keep ending without a decision, chosen by
   * the creator. null on markets created before the program had it: those reopen forever.
   */
  fallback: Side | null;
  /** Only jurors with a verified World ID proof may vote (no demo jurors). False on older markets. */
  verifiedJurorsOnly: boolean;
}

export interface VoteView {
  address: PublicKey;
  marketMeta: PublicKey;
  juror: PublicKey;
  round: number;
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
    pmVault: a.pmVault,
    endTs: num(a.endTs),
    question: a.question,
    rules: a.rules,
    status: enumKey<StatusName>(a.status),
    minBond: a.minBond,
    maxBond: a.maxBond,
    bondBps: a.bondBps,
    livenessSecs: num(a.livenessSecs),
    voteSecs: num(a.voteSecs),
    minVotes: a.minVotes,
    maxExtensions: a.maxExtensions,
    bondAmount: a.bondAmount,
    proposer: a.proposer,
    proposedOutcome: enumKey<Side>(a.proposedOutcome),
    proposalTs: num(a.proposalTs),
    challenger: a.challenger,
    disputeEndTs: num(a.disputeEndTs),
    votesYes: a.votesYes,
    votesNo: a.votesNo,
    round: a.round,
    extensions: a.extensions,
    finalOutcome: enumKey<Side>(a.finalOutcome),
    resolvedTs: num(a.resolvedTs),
    disputed: a.disputed,
    bounty: a.bounty,
    jurorPool: a.jurorPool,
    majorityVotes: a.majorityVotes,
    fallback: a.fallback && !("unset" in a.fallback) ? enumKey<Side>(a.fallback) : null,
    verifiedJurorsOnly: !!a.jurorPolicy && "verifiedOnly" in a.jurorPolicy,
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
    minBond: c.minBond,
    maxBond: c.maxBond,
    bondBps: c.bondBps,
    livenessSecs: num(c.livenessSecs),
    voteSecs: num(c.voteSecs),
    minVotes: c.minVotes,
    maxExtensions: c.maxExtensions,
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

/** mUSDC held in a market's pm-AMM vault (sizes the bond). */
export async function fetchVaultBalance(connection: Connection, pmVault: PublicKey): Promise<BN> {
  const info = await connection.getAccountInfo(pmVault);
  if (!info || info.data.length < AccountLayout.span) return new BN(0);
  return new BN(AccountLayout.decode(info.data).amount.toString());
}

export async function fetchJuror(connection: Connection, wallet: PublicKey): Promise<JurorView | null> {
  const j = await verdictProgram(connection).account.juror.fetchNullable(jurorPda(wallet));
  if (!j) return null;
  return { wallet: j.wallet, registeredTs: num(j.registeredTs), votesCast: j.votesCast };
}

/** The wallet's vote in one round of a market's dispute. */
export async function fetchVote(
  connection: Connection,
  marketMeta: PublicKey,
  round: number,
  wallet: PublicKey,
): Promise<VoteView | null> {
  const address = votePda(marketMeta, round, wallet);
  const v = await verdictProgram(connection).account.vote.fetchNullable(address);
  if (!v) return null;
  return {
    address,
    marketMeta: v.marketMeta,
    juror: v.juror,
    round: v.round,
    outcome: enumKey<Side>(v.outcome),
    claimed: v.claimed,
  };
}

/** All votes cast by a wallet, every round (Vote layout: disc 8 | market_meta 32 | juror 32 | round 1 ...). */
export async function fetchVotesByJuror(connection: Connection, wallet: PublicKey): Promise<VoteView[]> {
  const all = await verdictProgram(connection).account.vote.all([
    { memcmp: { offset: 8 + 32, bytes: wallet.toBase58() } },
  ]);
  return all.map((x) => ({
    address: x.publicKey,
    marketMeta: x.account.marketMeta,
    juror: x.account.juror,
    round: x.account.round,
    outcome: enumKey<Side>(x.account.outcome),
    claimed: x.account.claimed,
  }));
}

// ----------------------------------------------------------- resolution logic

/** Pool-sized bond: clamp(vault * bondBps / 10_000, minBond, maxBond). Propose charges `proposalBond`. */
export function computeBond(rules: { minBond: BN; maxBond: BN; bondBps: number }, vaultBalance: BN): BN {
  const scaled = vaultBalance.muln(rules.bondBps).divn(10_000);
  if (scaled.lt(rules.minBond)) return rules.minBond;
  if (scaled.gt(rules.maxBond)) return rules.maxBond;
  return scaled;
}

/**
 * Bond the program charges for a new proposal: the pool-sized bond, but at least double the
 * previous bond (capped at the market's max bond) after an aborted dispute. `bondAmount` keeps
 * the last bond while the market is open again after an abort, and is 0 on a fresh market, so
 * the floor is a no-op there.
 */
export function proposalBond(meta: MetaView, vaultBalance: BN): BN {
  return BN.max(computeBond(meta, vaultBalance), BN.min(meta.bondAmount.muln(2), meta.maxBond));
}

/**
 * After an aborted dispute its two parties can't make the next proposal (program error
 * PartyOfAbortedRound): the program keeps them in `proposer` / `challenger` while the market is
 * open again.
 */
export function sitsOutProposal(meta: MetaView, wallet: PublicKey | null | undefined): boolean {
  return (
    !!wallet && meta.status === "open" && meta.round > 0 && (wallet.equals(meta.proposer) || wallet.equals(meta.challenger))
  );
}

/** True when the next proposal's bond is raised by an earlier aborted dispute. */
export const bondDoubled = (meta: MetaView) => meta.status === "open" && meta.bondAmount.gtn(0);

/** Share of each bond burned on abort (program constant ABORT_PENALTY_BPS). */
export const ABORT_PENALTY_BPS = 2_000;

/** What an aborted dispute does with each bond: `refund` goes back to each party, `penalty` is burned. */
export function abortSplit(bond: BN): { refund: BN; penalty: BN } {
  const penalty = bond.muln(ABORT_PENALTY_BPS).divn(10_000);
  return { refund: bond.sub(penalty), penalty };
}

/** Which side the jury currently leads with; null on a tie. */
export function majoritySide(meta: MetaView): Side | null {
  if (meta.votesYes === meta.votesNo) return null;
  return meta.votesYes > meta.votesNo ? "yes" : "no";
}

export const totalVotes = (meta: MetaView) => meta.votesYes + meta.votesNo;
export const quorumMet = (meta: MetaView) => totalVotes(meta) >= meta.minVotes;

/** Mirrors the program: a dispute is decided once quorum is met with a strict majority. */
export function decision(meta: MetaView): Side | null {
  return quorumMet(meta) ? majoritySide(meta) : null;
}

/** Aborted disputes after which a market settles to its fallback answer (program FALLBACK_AFTER_ABORTS). */
export const FALLBACK_AFTER_ABORTS = 2;

/**
 * The answer the market must now settle to: its disputes ended without a decision
 * FALLBACK_AFTER_ABORTS times, so the program takes no new proposal and anyone can settle it.
 */
export function fallbackDue(meta: MetaView): Side | null {
  return meta.status === "open" && meta.round >= FALLBACK_AFTER_ABORTS ? meta.fallback : null;
}

/** An undecided vote is extended by finalize while extensions remain; after that it can only be aborted. */
export function undecidedAction(meta: MetaView): "extend" | "abort" {
  return meta.extensions < meta.maxExtensions ? "extend" : "abort";
}

/**
 * The party paid on finalize: the proposer when undisputed, otherwise whoever
 * the jury sided with. Without a decision finalize only extends voting, so any
 * mUSDC account works (we pass the proposer's).
 */
export function finalizeWinner(meta: MetaView): PublicKey {
  // Settling to the fallback answer returns the bounty to the creator, who funded it.
  if (fallbackDue(meta)) return meta.creator;
  if (meta.status === "disputed") {
    const side = decision(meta);
    if (side && side !== meta.proposedOutcome) return meta.challenger;
  }
  return meta.proposer;
}

/**
 * Disputed payout split: the winner gets their bond, half the loser's and the whole bounty;
 * majority jurors share the other half of the loser's bond.
 */
export function disputePayout(bond: BN, bounty: BN, majority = 1): { winner: BN; jurors: BN } {
  const half = bond.divn(2);
  const pool = bond.sub(half);
  // The program pays jurors equal shares and gives the rounding remainder to the winner.
  const remainder = majority > 0 ? pool.modrn(majority) : 0;
  return { winner: bond.add(half).add(bounty).addn(remainder), jurors: pool.subn(remainder) };
}

/** Amount a majority juror can claim from a resolved dispute. */
export function jurorShare(meta: MetaView): BN {
  if (meta.majorityVotes === 0) return new BN(0);
  return meta.jurorPool.divn(meta.majorityVotes);
}

// ------------------------------------------------------------ instructions

const usdcAta = (owner: PublicKey) => getAssociatedTokenAddressSync(MUSDC_MINT, owner, true);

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
    /** What the market settles to if two disputes in a row end without a decision. */
    fallback: Side;
    /** Keep demo jurors (no verified World ID proof) off this market's jury. */
    verifiedJurorsOnly?: boolean;
  },
): Promise<{ ixs: TransactionInstruction[]; pmMarket: PublicKey }> {
  const program = verdictProgram(connection);
  const pmMarket = pmMarketPda(args.marketId);
  const yesMint = yesMintPda(pmMarket);
  const noMint = noMintPda(pmMarket);
  const meta = marketMetaPda(pmMarket);
  const authority = authorityPda(pmMarket);
  const ix = await program.methods
    .createMarket(
      args.marketId,
      new BN(args.endTs),
      args.question,
      args.rules,
      args.initialPriceBps,
      outcomeArg(args.fallback),
      !!args.verifiedJurorsOnly,
    )
    .accountsStrict({
      creator: args.creator,
      config: configPda(),
      authority,
      feeAccount: usdcAta(authority),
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
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
      rent: SYSVAR_RENT_PUBKEY,
    })
    .instruction();
  return {
    ixs: [ComputeBudgetProgram.setComputeUnitLimit({ units: CREATE_MARKET_CU }), ix],
    pmMarket,
  };
}

/** Add mUSDC to the market's resolution bounty (anyone can, until it resolves). */
export async function buildFundBounty(
  connection: Connection,
  meta: MetaView,
  funder: PublicKey,
  amountRaw: BN,
): Promise<TransactionInstruction[]> {
  const ix = await verdictProgram(connection)
    .methods.fundBounty(amountRaw)
    .accountsStrict({
      funder,
      marketMeta: meta.address,
      escrow: escrowPda(meta.address),
      funderToken: usdcAta(funder),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
  return [ix];
}

export async function buildPropose(
  connection: Connection,
  meta: MetaView,
  proposer: PublicKey,
  side: Side,
): Promise<TransactionInstruction[]> {
  const token = usdcAta(proposer);
  const ix = await verdictProgram(connection)
    .methods.propose(outcomeArg(side))
    .accountsStrict({
      proposer,
      proposerJuror: jurorPda(proposer),
      marketMeta: meta.address,
      escrow: escrowPda(meta.address),
      pmVault: meta.pmVault,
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
  const token = usdcAta(challenger);
  const ix = await verdictProgram(connection)
    .methods.challenge()
    .accountsStrict({
      challenger,
      challengerJuror: jurorPda(challenger),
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
  const winnerToken = usdcAta(winner);
  const authority = authorityPda(meta.pmMarket);
  const ix = await verdictProgram(connection)
    .methods.finalize()
    .accountsStrict({
      cranker,
      marketMeta: meta.address,
      escrow: escrowPda(meta.address),
      winnerToken,
      authority,
      feeAccount: usdcAta(authority),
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

/**
 * Close a dispute that never reached a decision: each party gets its bond back minus a burned
 * 20% penalty, and the market reopens for a new proposal by someone else.
 */
export async function buildAbortDispute(
  connection: Connection,
  meta: MetaView,
  cranker: PublicKey,
): Promise<TransactionInstruction[]> {
  const proposerToken = usdcAta(meta.proposer);
  const challengerToken = usdcAta(meta.challenger);
  const ix = await verdictProgram(connection)
    .methods.abortDispute()
    .accountsStrict({
      cranker,
      marketMeta: meta.address,
      escrow: escrowPda(meta.address),
      mint: MUSDC_MINT,
      proposerToken,
      challengerToken,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
  return [
    createAssociatedTokenAccountIdempotentInstruction(cranker, proposerToken, meta.proposer, MUSDC_MINT),
    createAssociatedTokenAccountIdempotentInstruction(cranker, challengerToken, meta.challenger, MUSDC_MINT),
    ix,
  ];
}

/**
 * pm-AMM outcome tokens have 6 decimals. A juror may hold up to a tenth of the dispute's bond in
 * YES or NO tokens (at least 1 token) and still vote: anyone can send a juror a few tokens, so an
 * exact zero would let that keep jurors off a jury for almost nothing. Mirrors the program
 * constants JUROR_DUST_MAX and JUROR_STAKE_BOND_DIVISOR.
 */
export const OUTCOME_DECIMALS = 6;
const JUROR_DUST_MAX = BigInt(10) ** BigInt(OUTCOME_DECIMALS);

/** Most YES (or NO) base units a juror may hold and still vote on this market's dispute. */
export function jurorAllowance(meta: { bondAmount: BN }): bigint {
  const tenth = BigInt(meta.bondAmount.toString()) / BigInt(10);
  return tenth > JUROR_DUST_MAX ? tenth : JUROR_DUST_MAX;
}

/** True for a YES/NO balance too large to sit on this market's jury. */
export const isPosition = (raw: bigint, meta: { bondAmount: BN }) => raw > jurorAllowance(meta);

/** "You hold 5 YES on this market…": why a juror can't sit on a market's jury. */
export function positionBlockMessage(yesRaw: bigint, noRaw: bigint, meta: { bondAmount: BN }): string {
  const tokens = (raw: bigint) =>
    (Number(raw) / 10 ** OUTCOME_DECIMALS).toLocaleString("en-US", { maximumFractionDigits: OUTCOME_DECIMALS });
  const parts: string[] = [];
  if (isPosition(yesRaw, meta)) parts.push(`${tokens(yesRaw)} YES`);
  if (isPosition(noRaw, meta)) parts.push(`${tokens(noRaw)} NO`);
  return `You hold ${parts.join(" and ")} on this market, so you can't judge it. Jurors may hold up to ${tokens(jurorAllowance(meta))} YES or NO here (a tenth of the bond, at least 1).`;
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
      vote: votePda(meta.address, meta.round, voter),
      voterYesAta: getAssociatedTokenAddressSync(meta.yesMint, voter),
      voterNoAta: getAssociatedTokenAddressSync(meta.noMint, voter),
      verified: verifiedPda(voter),
      systemProgram: SystemProgram.programId,
    })
    .instruction();
  return [ix];
}

/** Attester-signed: records that this juror's World ID proof was really verified (not demo). */
export async function buildMarkVerified(
  connection: Connection,
  payer: PublicKey,
  wallet: PublicKey,
  attester: PublicKey,
): Promise<TransactionInstruction> {
  return verdictProgram(connection)
    .methods.markVerified()
    .accountsStrict({
      payer,
      attester,
      config: configPda(),
      juror: jurorPda(wallet),
      verified: verifiedPda(wallet),
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export async function buildClaimJurorReward(
  connection: Connection,
  meta: MetaView,
  voter: PublicKey,
): Promise<TransactionInstruction[]> {
  const voterToken = usdcAta(voter);
  const ix = await verdictProgram(connection)
    .methods.claimJurorReward()
    .accountsStrict({
      voter,
      marketMeta: meta.address,
      vote: votePda(meta.address, meta.round, voter),
      escrow: escrowPda(meta.address),
      voterToken,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
  return [createAssociatedTokenAccountIdempotentInstruction(voter, voterToken, voter, MUSDC_MINT), ix];
}

/** Max bytes of World ID proof the program publishes at registration. */
export const MAX_PROOF_BYTES = 512;

export async function buildRegisterJuror(
  connection: Connection,
  wallet: PublicKey,
  attester: PublicKey,
  nullifierHash: Uint8Array,
  nullifierAccount: PublicKey,
  proof: Uint8Array = new Uint8Array(0),
): Promise<TransactionInstruction> {
  if (proof.length > MAX_PROOF_BYTES) {
    throw new Error(`The proof is ${proof.length} bytes; the limit is ${MAX_PROOF_BYTES}.`);
  }
  return verdictProgram(connection)
    .methods.registerJuror(Array.from(nullifierHash), Buffer.from(proof))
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
