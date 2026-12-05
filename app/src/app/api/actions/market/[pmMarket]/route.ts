import { PublicKey, Transaction, type AccountInfo, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { AccountLayout, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import BN from "bn.js";
import idl from "@/idl/verdict.json";
import { MUSDC_MINT, VERDICT_PROGRAM_ID } from "@/lib/constants";
import { fmtDuration, fmtUsdc, fmtUsdcExact } from "@/lib/format";
import { jurorPda, votePda } from "@/lib/pda";
import { phaseOf, type Phase } from "@/lib/phase";
import {
  AMOUNT_PATTERN,
  MAX_BOUNTY_MUSDC,
  actionError,
  actionsPreflight,
  actionsResponse,
  parseMusdcAmount,
  publicOrigin,
  type ActionGetResponse,
  type ActionPostRequest,
  type LinkedAction,
} from "@/lib/server/actions";
import { redact, serverConnection } from "@/lib/server/env";
import { clientIp, readJson } from "@/lib/server/guard";
import { take, takeLocal, type Limit } from "@/lib/server/ratelimit";
import {
  buildChallenge,
  buildFundBounty,
  buildPropose,
  buildVote,
  bondDoubled,
  FALLBACK_AFTER_ABORTS,
  fetchMetaByPmMarket,
  fetchVaultBalance,
  isPosition,
  positionBlockMessage,
  proposalBond,
  sitsOutProposal,
  totalVotes,
  type MetaView,
  type Side,
} from "@/lib/verdict";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
 * Solana Actions for one market: GET describes what can be done right now
 * (live on-chain state), POST returns an unsigned transaction for the chosen
 * action. Cross-origin by design (Blink clients call it from anywhere), so no
 * same-origin guard; requests are rate limited per IP instead.
 *
 *   ?action=vote&side=yes|no      disputed market, jury vote running
 *   ?action=challenge             proposed market, challenge window running
 *   ?action=propose&side=yes|no   open market whose trading has ended
 *   ?action=fund&amount=<mUSDC>   any market not yet resolved
 */

const GET_LIMIT: Limit = { name: "actions-get-ip", max: 120, windowMs: 60_000 };
const POST_LIMIT: Limit = { name: "actions-post-ip", max: 30, windowMs: 60_000 };

type Kind = "vote" | "challenge" | "propose" | "fund";
const KINDS = new Map<string, Kind>([
  ["vote", "vote"],
  ["challenge", "challenge"],
  ["propose", "propose"],
  ["fund", "fund"],
  ["bounty", "fund"],
]);

type Ctx = { params: Promise<{ pmMarket: string }> };

const UNAVAILABLE = "Solana devnet is not responding right now. Try again in a moment.";
const TX_FEE_LAMPORTS = 10_000;
/** Rent of a Vote account: (8 + 68 data bytes + 128 overhead) * 3480 lamports/byte-year * 2 years. */
const VOTE_RENT_LAMPORTS = (8 + 68 + 128) * 3480 * 2;

const JUROR_DISCRIMINATOR = Buffer.from(
  (idl as { accounts: { name: string; discriminator: number[] }[] }).accounts.find((a) => a.name === "Juror")!
    .discriminator,
);

function parseKey(v: unknown): PublicKey | null {
  if (typeof v !== "string" || v.length < 32 || v.length > 44) return null;
  try {
    return new PublicKey(v);
  } catch {
    return null;
  }
}

const SIDE = (s: Side) => (s === "yes" ? "YES" : "NO");

function fmtUtc(ts: number): string {
  const d = new Date(ts * 1000).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
  return `${d} UTC`;
}

const usdc = (raw: BN) => `${fmtUsdcExact(raw)} mUSDC`;

// ------------------------------------------------------------------ state

interface Snapshot {
  meta: MetaView;
  phase: Phase;
  now: number;
  /** Bond a proposal would post now (open markets), or the posted bond. */
  bond: BN | null;
}

/** One-paragraph description of where the market stands. */
function stateLine({ meta, phase, now, bond }: Snapshot): string {
  const bounty = `Resolution bounty: ${usdc(meta.bounty)}, paid to whoever is proven right.`;
  switch (phase) {
    case "trading":
      return `Trading is open until ${fmtUtc(meta.endTs)} (in ${fmtDuration(meta.endTs - now)}). Once it ends, a registered juror can propose the outcome. ${bounty}`;
    case "awaiting":
      return `Trading has ended and no outcome has been proposed yet. A registered juror can propose YES or NO by posting a ${bond ? usdc(bond) : "pool-sized"} bond${bondDoubled(meta) ? " (at least double the bond of the aborted dispute)" : ""}. ${bounty}`;
    case "challenge": {
      const end = meta.proposalTs + meta.livenessSecs;
      return `Proposed outcome: ${SIDE(meta.proposedOutcome)}, backed by a ${usdc(meta.bondAmount)} bond. The challenge window closes ${fmtUtc(end)} (in ${fmtDuration(end - now)}). A registered juror who disagrees can challenge by posting the same bond. ${bounty}`;
    }
    case "voting":
      return `Disputed: ${SIDE(meta.proposedOutcome)} was proposed and challenged. The jury vote closes ${fmtUtc(meta.disputeEndTs)} (in ${fmtDuration(meta.disputeEndTs - now)}). Votes so far: ${meta.votesYes} YES, ${meta.votesNo} NO (quorum ${meta.minVotes}). Jurors registered before trading closed, who are not a party and hold no YES/NO tokens, can vote; majority jurors share half the losing bond. ${bounty}`;
    case "finalizable":
      return meta.status === "proposed"
        ? `Proposed outcome ${SIDE(meta.proposedOutcome)} went unchallenged. Anyone can now finalize it from the Verdict app. ${bounty}`
        : `The jury vote is over (${meta.votesYes} YES, ${meta.votesNo} NO). Anyone can now finalize the market from the Verdict app. ${bounty}`;
    case "extendable":
      return `The jury vote ended without a decision (${totalVotes(meta)}/${meta.minVotes} votes for quorum, or a tie). Finalizing from the Verdict app extends the vote. ${bounty}`;
    case "abortable":
      return `The jury reached no decision after every extension. The dispute can be aborted from the Verdict app, which refunds each bond minus a 20% penalty (both penalties are burned) and reopens the market for a new proposer, with at least double the bond. ${bounty}`;
    case "fallback":
      return `Two disputes in a row ended without a jury decision, so the market takes no new proposal. Anyone can settle it from the Verdict app to the creator's default answer, ${meta.fallback ? SIDE(meta.fallback) : "unknown"}. ${bounty}`;
    case "resolved":
      return `Resolved ${SIDE(meta.finalOutcome)}${meta.disputed ? ` by a jury vote (${meta.votesYes} YES, ${meta.votesNo} NO)` : meta.round >= FALLBACK_AFTER_ABORTS ? ", the creator's default answer after two disputes without a jury decision," : ", unchallenged"} on ${fmtUtc(meta.resolvedTs)}. Nothing left to do here.`;
  }
}

/** Short button-style label for a state where no action applies. */
function idleLabel({ meta, phase }: Snapshot): string {
  switch (phase) {
    case "resolved":
      return `Resolved: ${SIDE(meta.finalOutcome)}`;
    case "trading":
      return "Trading open";
    case "finalizable":
    case "fallback":
      return "Ready to finalize";
    case "extendable":
    case "abortable":
      return "No jury decision";
    default:
      return "No action available";
  }
}

function linksFor(origin: string, s: Snapshot): { kind: Kind; side?: Side; link: LinkedAction }[] {
  const base = `${origin}/api/actions/market/${s.meta.pmMarket.toBase58()}`;
  const out: { kind: Kind; side?: Side; link: LinkedAction }[] = [];
  const bondText = (b: BN | null) => (b ? ` · ${fmtUsdc(b)} mUSDC bond` : "");
  if (s.phase === "voting") {
    for (const side of ["yes", "no"] as const) {
      out.push({
        kind: "vote",
        side,
        link: { type: "transaction", label: `Vote ${SIDE(side)}`, href: `${base}?action=vote&side=${side}` },
      });
    }
  }
  if (s.phase === "challenge") {
    out.push({
      kind: "challenge",
      link: {
        type: "transaction",
        label: `Challenge ${SIDE(s.meta.proposedOutcome)}${bondText(s.meta.bondAmount)}`,
        href: `${base}?action=challenge`,
      },
    });
  }
  if (s.phase === "awaiting") {
    for (const side of ["yes", "no"] as const) {
      out.push({
        kind: "propose",
        side,
        link: {
          type: "transaction",
          label: `Propose ${SIDE(side)}${bondText(s.bond)}`,
          href: `${base}?action=propose&side=${side}`,
        },
      });
    }
  }
  if (s.meta.status !== "resolved") {
    out.push({
      kind: "fund",
      link: {
        type: "transaction",
        label: "Fund bounty",
        href: `${base}?action=fund&amount={amount}`,
        parameters: [
          {
            type: "number",
            name: "amount",
            label: "Bounty top-up (mUSDC)",
            required: true,
            min: 0.000001,
            max: MAX_BOUNTY_MUSDC,
            pattern: AMOUNT_PATTERN,
            patternDescription: `Up to ${MAX_BOUNTY_MUSDC.toLocaleString("en-US")} mUSDC, 6 decimals max`,
          },
        ],
      },
    });
  }
  return out;
}

async function snapshot(conn: Connection, pm: PublicKey): Promise<Snapshot | null> {
  const meta = await fetchMetaByPmMarket(conn, pm);
  if (!meta) return null;
  const now = Math.floor(Date.now() / 1000);
  const phase = phaseOf(meta, now);
  const bond =
    meta.status === "open" ? proposalBond(meta, await fetchVaultBalance(conn, meta.pmVault)) : meta.bondAmount;
  return { meta, phase, now, bond };
}

// ------------------------------------------------------------------ GET

export async function GET(req: Request, ctx: Ctx) {
  if (!takeLocal(GET_LIMIT, clientIp(req))) return actionError("Too many requests. Try again in a minute.", 429);
  const pm = parseKey((await ctx.params).pmMarket);
  if (!pm) return actionError("That isn't a valid market address.");

  const url = new URL(req.url);
  const filterRaw = url.searchParams.get("action");
  const filter = filterRaw ? KINDS.get(filterRaw) : undefined;
  if (filterRaw && !filter) return actionError("Unknown action. Use vote, challenge, propose or fund.");
  const sideRaw = url.searchParams.get("side");
  const sideFilter: Side | undefined = sideRaw === "yes" || sideRaw === "no" ? sideRaw : undefined;

  let s: Snapshot | null;
  try {
    s = await snapshot(serverConnection(), pm);
  } catch (e) {
    console.error("actions GET:", redact(e));
    return actionError(UNAVAILABLE, 502);
  }
  if (!s) return actionError("No Verdict market exists at this address.", 404);

  const origin = publicOrigin(req);
  const links = linksFor(origin, s)
    .filter((l) => !filter || l.kind === filter)
    .filter((l) => !sideFilter || !l.side || l.side === sideFilter)
    .map((l) => l.link);

  const state = stateLine(s);
  const rules = s.meta.rules ? `\n\nRules: ${s.meta.rules}` : "";
  const body: ActionGetResponse = {
    type: "action",
    icon: `${origin}/blink-icon.png`,
    title: s.meta.question,
    description: `${state}${rules}`,
    label: links.length ? "Act on this market" : idleLabel(s),
  };
  if (links.length) {
    body.links = { actions: links };
  } else {
    body.disabled = true;
    if (filter && s.phase !== "resolved") {
      const what = { vote: "Voting", challenge: "Challenging", propose: "Proposing", fund: "Funding the bounty" }[filter];
      body.description = `${what} isn't possible right now. ${state}${rules}`;
    }
  }
  return actionsResponse(body);
}

// ------------------------------------------------------------------ POST

type Prepared = { ixs: TransactionInstruction[]; message: string } | { error: string };

function tokenAmount(info: AccountInfo<Buffer> | null): bigint {
  if (!info || !info.owner.equals(TOKEN_PROGRAM_ID) || info.data.length < AccountLayout.span) return BigInt(0);
  return AccountLayout.decode(info.data).amount;
}

function jurorRegisteredTs(info: AccountInfo<Buffer> | null): number | null {
  if (!info || !info.owner.equals(VERDICT_PROGRAM_ID) || info.data.length < 80) return null;
  if (!info.data.subarray(0, 8).equals(JUROR_DISCRIMINATOR)) return null;
  return Number(info.data.readBigInt64LE(8 + 32 + 32));
}

async function prepare(
  conn: Connection,
  s: Snapshot,
  kind: Kind,
  account: PublicKey,
  side: Side | null,
  amount: BN | null,
  origin: string,
): Promise<Prepared> {
  const { meta, phase } = s;
  const notJuror = (what: string) =>
    `Only registered jurors can ${what}, and this wallet is not one. Verify as a human with World ID at ${origin}/jury first.`;

  // Phase checks first: they need no extra reads.
  if (kind === "vote" && phase !== "voting") return { error: `Voting isn't open on this market. ${stateLine(s)}` };
  if (kind === "challenge" && phase !== "challenge")
    return { error: `This market can't be challenged right now. ${stateLine(s)}` };
  if (kind === "propose" && phase !== "awaiting")
    return { error: `An outcome can't be proposed right now. ${stateLine(s)}` };
  if (kind === "fund" && meta.status === "resolved")
    return { error: `This market is already resolved, so its bounty can't be topped up.` };

  const musdcAta = getAssociatedTokenAddressSync(MUSDC_MINT, account, true);
  const keys = [account, jurorPda(account), musdcAta];
  if (kind === "vote") {
    keys.push(
      getAssociatedTokenAddressSync(meta.yesMint, account),
      getAssociatedTokenAddressSync(meta.noMint, account),
      votePda(meta.address, meta.round, account),
    );
  }
  const [wallet, juror, usdcInfo, yesInfo, noInfo, voteInfo] = await conn.getMultipleAccountsInfo(keys);

  const usdcBalance = tokenAmount(usdcInfo);
  const needUsdc = (need: BN, what: string): string | null =>
    usdcBalance < BigInt(need.toString())
      ? `${what} needs ${usdc(need)}; this wallet holds ${usdc(new BN(usdcBalance.toString()))}. Get test mUSDC from the Verdict app header (1,000 per hour).`
      : null;
  const registeredTs = jurorRegisteredTs(juror);

  // Mirrors the program's checks, so the Blink explains a refusal instead of failing in the wallet.
  const refusal = ((): string | null => {
    switch (kind) {
      case "vote":
        if (registeredTs === null) return notJuror("vote");
        if (account.equals(meta.proposer) || account.equals(meta.challenger))
          return "The proposer and the challenger can't sit on the jury of their own dispute.";
        if (registeredTs >= meta.endTs)
          return "You registered as a juror after this market closed, so you can't judge it.";
        if (voteInfo) return "This wallet has already voted in this dispute round.";
        for (const info of [yesInfo, noInfo]) {
          if (info && !info.owner.equals(TOKEN_PROGRAM_ID))
            return "This wallet's YES or NO token account isn't a standard token account, so it can't vote here.";
        }
        // A small stake (a tenth of the bond, at least 1 token) doesn't block a vote.
        {
          const yes = tokenAmount(yesInfo);
          const no = tokenAmount(noInfo);
          if (isPosition(yes, meta) || isPosition(no, meta)) return positionBlockMessage(yes, no, meta);
        }
        return null;
      case "challenge":
        if (registeredTs === null) return notJuror("challenge");
        if (account.equals(meta.proposer)) return "You proposed this outcome, so you can't challenge it.";
        return needUsdc(meta.bondAmount, "Challenging");
      case "propose":
        if (registeredTs === null) return notJuror("propose an outcome");
        if (sitsOutProposal(meta, account))
          return "You were a party to the dispute that was just aborted, so someone else must propose this time.";
        return needUsdc(s.bond!, "Proposing");
      case "fund":
        if (!usdcInfo) return "This wallet has no mUSDC account. Get test mUSDC from the Verdict app header first.";
        return needUsdc(amount!, "This top-up");
    }
  })();
  if (refusal) return { error: refusal };

  const needLamports = TX_FEE_LAMPORTS + (kind === "vote" ? VOTE_RENT_LAMPORTS : 0);
  if ((wallet?.lamports ?? 0) < needLamports) {
    return {
      error: `This wallet needs at least ${(needLamports / 1e9).toFixed(4)} devnet SOL for the fee${kind === "vote" ? " and the vote account rent" : ""}. Get some at faucet.solana.com.`,
    };
  }

  switch (kind) {
    case "vote": {
      const ixs = await buildVote(conn, meta, account, side!);
      const burned = ixs.length > 1 ? " It first burns the tiny YES/NO amount sent to this wallet, which would otherwise block the vote." : "";
      return {
        ixs,
        message: `Vote ${SIDE(side!)} on “${meta.question}”. One vote per juror per round; it can't be changed. If the jury sides with you, you share half the losing bond.${burned}`,
      };
    }
    case "challenge":
      return {
        ixs: await buildChallenge(conn, meta, account),
        message: `Post a ${usdc(meta.bondAmount)} bond to challenge the proposed ${SIDE(meta.proposedOutcome)}. A jury of verified humans then decides; the side it backs gets its bond back, half of the other and the bounty.`,
      };
    case "propose":
      return {
        ixs: await buildPropose(conn, meta, account, side!),
        message: `Propose ${SIDE(side!)} with a ${usdc(s.bond!)} bond. If nobody challenges within ${Math.round(meta.livenessSecs / 60)} min, the market resolves ${SIDE(side!)} and you get your bond back plus the bounty.`,
      };
    case "fund":
      return {
        ixs: await buildFundBounty(conn, meta, account, amount!),
        message: `Add ${usdc(amount!)} to the resolution bounty of “${meta.question}”. It is paid to whoever is proven right: the proposer if unchallenged, otherwise the side the jury backs.`,
      };
  }
}

export async function POST(req: Request, ctx: Ctx) {
  const ticket = await take(POST_LIMIT, clientIp(req));
  if (!ticket.ok) return actionError("Too many requests. Try again in a minute.", 429);

  const pm = parseKey((await ctx.params).pmMarket);
  if (!pm) return actionError("That isn't a valid market address.");

  const url = new URL(req.url);
  const kind = KINDS.get(url.searchParams.get("action") ?? "");
  if (!kind) return actionError("Missing or unknown action. Use vote, challenge, propose or fund.");
  const sideRaw = url.searchParams.get("side");
  const side: Side | null = sideRaw === "yes" || sideRaw === "no" ? sideRaw : null;
  if ((kind === "vote" || kind === "propose") && !side) return actionError("Choose a side: side=yes or side=no.");

  const body = await readJson<ActionPostRequest>(req, 4096);
  const account = parseKey(body?.account);
  if (!account) return actionError("The request must include a valid wallet address as account.");
  if (!PublicKey.isOnCurve(account.toBytes()))
    return actionError("account must be a wallet address, not a program-derived address.");

  let amount: BN | null = null;
  if (kind === "fund") {
    const fromBody = body?.data && typeof body.data.amount === "string" ? body.data.amount : undefined;
    amount = parseMusdcAmount(url.searchParams.get("amount") ?? fromBody);
    if (!amount)
      return actionError(
        `Enter an amount above 0 and at most ${MAX_BOUNTY_MUSDC.toLocaleString("en-US")} mUSDC, with up to 6 decimals.`,
      );
  }

  try {
    const conn = serverConnection();
    const s = await snapshot(conn, pm);
    if (!s) return actionError("No Verdict market exists at this address.", 404);

    const prepared = await prepare(conn, s, kind, account, side, amount, publicOrigin(req));
    if ("error" in prepared) return actionError(prepared.error, 422);

    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: account, blockhash, lastValidBlockHeight }).add(...prepared.ixs);
    const transaction = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
    return actionsResponse({ type: "transaction", transaction, message: prepared.message });
  } catch (e) {
    console.error("actions POST:", redact(e));
    return actionError(UNAVAILABLE, 502);
  }
}

export function OPTIONS() {
  return actionsPreflight();
}
