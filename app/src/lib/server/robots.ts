import "server-only";
import { createHash } from "node:crypto";
import { grantFromReserve, requestFaucet } from "@/lib/server/musdc";
import BN from "bn.js";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { MUSDC_MINT } from "@/lib/constants";
import { jurorPda, nullifierPda, votePda } from "@/lib/pda";
import { confirmByPolling } from "@/lib/tx";
import {
  buildChallenge,
  buildCreateMarket,
  buildFinalize,
  buildFundBounty,
  buildPropose,
  buildRegisterJuror,
  buildVote,
  buildAbortDispute,
  decision,
  fetchAllMetas,
  fetchJuror,
  fetchMetaByPmMarket,
  randomMarketId,
  type MetaView,
  type Side,
} from "@/lib/verdict";
import {
  buildDepositLiquidity,
  buildSwap,
  fetchPmMarket,
  quote,
} from "@/lib/pmamm";
import {
  CASE_DURATION_SECS,
  CHALLENGE_CASE,
  JURY_CASE,
  TRADE_CASE,
  type RobotName,
} from "@/lib/demo/cases";
import { attesterKeypair, funderKeypair, redact } from "./env";

/**
 * Robots: server-side devnet wallets that play the other side of each demo role (open markets,
 * trade, propose a wrong answer, challenge, vote, settle). Their keys derive from the funder key,
 * so no extra secret is needed; they hold only devnet test funds and top themselves up from the
 * funder (SOL) and the pm-AMM devnet faucet (mUSDC).
 */


/** SOL each robot keeps: the market maker pays ~0.045 SOL of rent per market. */
const SOL_FLOOR: Record<RobotName, number> = {
  maker: 0.15,
  ana: 0.02,
  ben: 0.02,
  dana: 0.02,
  eli: 0.02,
  kai: 0.015,
  lou: 0.015,
};
const SOL_GRANT: Record<RobotName, number> = {
  maker: 0.4,
  ana: 0.04,
  ben: 0.04,
  dana: 0.04,
  eli: 0.04,
  kai: 0.03,
  lou: 0.03,
};
/** Below this, ask the faucet for 1,000 mUSDC (it allows one claim per wallet per hour). */
const MUSDC_FLOOR = BigInt(150_000_000);
/** Robots that post bonds or propose must be registered jurors. */
const JURORS: RobotName[] = ["dana", "eli", "kai", "lou"];

let seedCache: Buffer | null = null;
function seed(): Buffer {
  if (seedCache) return seedCache;
  const raw =
    process.env.DEMO_ROBOT_SEED?.trim() ||
    process.env.FUNDER_SECRET_KEY?.trim();
  if (!raw)
    throw new RobotsUnavailable(
      "Demo robots are not configured on this server.",
    );
  return (seedCache = createHash("sha256")
    .update(`verdict-demo-robots:${raw}`)
    .digest());
}

export class RobotsUnavailable extends Error {}

const keyCache = new Map<RobotName, Keypair>();
export function robot(name: RobotName): Keypair {
  let kp = keyCache.get(name);
  if (!kp) {
    kp = Keypair.fromSeed(
      createHash("sha256").update(seed()).update(name).digest(),
    );
    keyCache.set(name, kp);
  }
  return kp;
}

export const robotKey = (name: RobotName) => robot(name).publicKey;

/** Sign with the robot (fee payer) and any extra signers, send, confirm. */
export async function sendAs(
  connection: Connection,
  payer: Keypair,
  ixs: TransactionInstruction[],
  extra: Keypair[] = [],
  opts: { skipPreflight?: boolean } = {},
): Promise<string> {
  const { blockhash, lastValidBlockHeight } =
    await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({
    feePayer: payer.publicKey,
    blockhash,
    lastValidBlockHeight,
  }).add(...ixs);
  tx.sign(payer, ...extra);
  const sig = await connection.sendRawTransaction(tx.serialize(), {
    preflightCommitment: "confirmed",
    skipPreflight: opts.skipPreflight,
    maxRetries: 3,
  });
  await confirmByPolling(connection, sig, lastValidBlockHeight, 60_000);
  return sig;
}

async function musdcOf(
  connection: Connection,
  owner: PublicKey,
): Promise<bigint> {
  return connection
    .getTokenAccountBalance(getAssociatedTokenAddressSync(MUSDC_MINT, owner))
    .then((b) => BigInt(b.value.amount))
    .catch(() => BigInt(0));
}

/** Robots checked recently in this instance: skip the balance reads for a minute. */
const readyAt = new Map<RobotName, number>();

/**
 * Make a robot usable: enough SOL (from the funder), some mUSDC (faucet) and, for the robots that
 * propose, challenge or vote, a juror registration (attested by the server, like the demo's
 * simulated World ID).
 */
export async function ensureRobot(
  connection: Connection,
  name: RobotName,
  needMusdc = true,
): Promise<Keypair> {
  const kp = robot(name);
  const last = readyAt.get(name);
  if (last && Date.now() - last < 60_000) return kp;

  const lamports = await connection.getBalance(kp.publicKey, "confirmed");
  if (lamports < SOL_FLOOR[name] * LAMPORTS_PER_SOL) {
    const funder = funderKeypair();
    if (!funder)
      throw new RobotsUnavailable(
        "Demo funding is not configured on this server.",
      );
    const grant = Math.round(SOL_GRANT[name] * LAMPORTS_PER_SOL);
    const funderBal = await connection.getBalance(
      funder.publicKey,
      "confirmed",
    );
    if (funderBal < grant + 0.1 * LAMPORTS_PER_SOL) {
      throw new RobotsUnavailable(
        "The demo is out of devnet SOL for now. Try again later.",
      );
    }
    await sendAs(connection, funder, [
      SystemProgram.transfer({
        fromPubkey: funder.publicKey,
        toPubkey: kp.publicKey,
        lamports: grant,
      }),
    ]);
  }

  if (needMusdc && (await musdcOf(connection, kp.publicKey)) < MUSDC_FLOOR) {
    // The faucet mints a few seconds later; callers that need the funds right away retry.
    // When it is dry (shared daily cap), the funder's reserve sends enough to keep going.
    if (!(await requestFaucet(kp.publicKey)).ok) {
      const funder = funderKeypair();
      if (funder) await grantFromReserve(connection, funder, kp.publicKey, MUSDC_FLOOR * BigInt(2)).catch(() => null);
    }
    for (
      let i = 0;
      i < 10 && (await musdcOf(connection, kp.publicKey)) < MUSDC_FLOOR;
      i++
    ) {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  if (
    JURORS.includes(name) &&
    !(await connection.getAccountInfo(jurorPda(kp.publicKey)))
  ) {
    const attester = attesterKeypair();
    if (!attester)
      throw new RobotsUnavailable(
        "Juror registration is not configured on this server.",
      );
    const nullifier = Uint8Array.from(
      createHash("sha256").update(`robot:${kp.publicKey.toBase58()}`).digest(),
    );
    const ix = await buildRegisterJuror(
      connection,
      kp.publicKey,
      attester.publicKey,
      nullifier,
      nullifierPda(nullifier),
      new TextEncoder().encode("demo robot"),
    );
    await sendAs(connection, kp, [ix], [attester]);
  }

  readyAt.set(name, Date.now());
  return kp;
}

// ------------------------------------------------------------------ markets

interface CaseSpec {
  question: string;
  rules: string;
  priceBps: number;
  liquidity: number;
  bounty: number;
}

/** Robot Max opens a market: create, seed liquidity, fund the bounty. Returns the pm-AMM market. */
export async function openRobotMarket(
  connection: Connection,
  spec: CaseSpec,
  endTs: number,
): Promise<PublicKey> {
  const maker = await ensureRobot(connection, "maker");
  // Jurors (robots included) can only judge markets that close after they registered.
  for (const name of JURORS)
    await ensureRobot(connection, name, name === "dana" || name === "eli");
  const { ixs, pmMarket } = await buildCreateMarket(connection, {
    creator: maker.publicKey,
    marketId: randomMarketId(),
    endTs,
    question: spec.question,
    rules: spec.rules,
    initialPriceBps: spec.priceBps,
    fallback: "no",
  });
  await sendAs(connection, maker, ixs);
  const deposit = await buildDepositLiquidity(
    connection,
    pmMarket,
    maker.publicKey,
    new BN(spec.liquidity * 1e6),
  );
  const meta = await fetchMetaByPmMarket(connection, pmMarket);
  const bounty = meta
    ? await buildFundBounty(
        connection,
        meta,
        maker.publicKey,
        new BN(spec.bounty * 1e6),
      )
    : [];
  await sendAs(connection, maker, [...deposit, ...bounty]);
  return pmMarket;
}

let robotsRegisteredAt = 0;
/** When the last robot juror registered: only markets closing after it get robot votes. */
async function robotJurorsSince(connection: Connection): Promise<number> {
  if (robotsRegisteredAt) return robotsRegisteredAt;
  const views = await Promise.all(
    (["kai", "lou"] as const).map((n) => fetchJuror(connection, robotKey(n))),
  );
  if (views.some((v) => !v)) return Number.MAX_SAFE_INTEGER;
  return (robotsRegisteredAt = Math.max(...views.map((v) => v!.registeredTs)));
}

/** Demo markets Robot Max opened, by case. */
export async function robotMarkets(
  connection: Connection,
  question: string,
): Promise<MetaView[]> {
  const maker = robotKey("maker");
  const all = await fetchAllMetas(connection);
  return all.filter((m) => m.creator.equals(maker) && m.question === question);
}

let clockOffset = 0;
let clockSyncedAt = 0;
/** Unix time on the cluster's clock (devnet validators drift from wall time), synced each minute. */
async function chainNow(connection: Connection): Promise<number> {
  if (Date.now() - clockSyncedAt > 60_000) {
    try {
      const t = await connection.getBlockTime(
        await connection.getSlot("confirmed"),
      );
      if (t) {
        clockOffset = t - Date.now() / 1000;
        clockSyncedAt = Date.now();
      }
    } catch {
      /* keep the last offset */
    }
  }
  return Math.floor(Date.now() / 1000 + clockOffset);
}
const nowSecs = () => Math.floor(Date.now() / 1000 + clockOffset);

/** The long-running market of the trader role (opened once). */
export async function tradeCase(connection: Connection): Promise<PublicKey> {
  const open = (await robotMarkets(connection, TRADE_CASE.question)).filter(
    (m) => m.status === "open" && m.endTs > nowSecs() + 3600,
  );
  if (open.length) return open[0].pmMarket;
  return openRobotMarket(connection, TRADE_CASE, TRADE_CASE.endTs);
}

/** Closed challenge-case markets nobody has proposed on yet. */
async function challengePool(connection: Connection): Promise<MetaView[]> {
  const since = await robotJurorsSince(connection);
  return (await robotMarkets(connection, CHALLENGE_CASE.question))
    .filter((m) => m.status === "open" && m.round === 0 && m.endTs > since)
    .sort((a, b) => a.endTs - b.endTs);
}

/** Keep two challenge cases opening, so the next visitor rarely waits. */
export async function refillChallengePool(
  connection: Connection,
): Promise<void> {
  const pool = await challengePool(connection);
  for (let i = pool.length; i < 2; i++) {
    await openRobotMarket(
      connection,
      CHALLENGE_CASE,
      nowSecs() + CASE_DURATION_SECS,
    );
  }
}

/**
 * Hand a challenge case to a visitor: Robot Dana proposes the wrong answer on a closed case
 * market. If none has closed yet, returns the one closing soonest (or opens one) with its time.
 */
export async function claimChallengeCase(
  connection: Connection,
): Promise<{ market: PublicKey; readyAt: number | null }> {
  await chainNow(connection);
  const pool = await challengePool(connection);
  const dana = await ensureRobot(connection, "dana");
  const wrong: Side = CHALLENGE_CASE.truth === "yes" ? "no" : "yes";
  for (const m of pool.filter((x) => x.endTs <= nowSecs() - 2)) {
    try {
      await sendAs(
        connection,
        dana,
        await buildPropose(connection, m, dana.publicKey, wrong),
      );
      return { market: m.pmMarket, readyAt: null };
    } catch (e) {
      // Another visitor got it first: try the next one.
      console.warn("demo: propose failed, trying next case:", redact(e));
    }
  }
  const next = pool[0];
  if (next) return { market: next.pmMarket, readyAt: next.endTs };
  const fresh = await openRobotMarket(
    connection,
    CHALLENGE_CASE,
    nowSecs() + CASE_DURATION_SECS,
  );
  return { market: fresh, readyAt: nowSecs() + CASE_DURATION_SECS };
}

/**
 * The jury case for a juror registered at `registeredTs`: an unresolved jury-case market that
 * closes after they registered (only those can be judged by them), or a fresh one.
 */
export async function juryCaseFor(
  connection: Connection,
  registeredTs: number,
  voter: PublicKey,
): Promise<PublicKey> {
  const since = Math.max(registeredTs, await robotJurorsSince(connection));
  const mine = (await robotMarkets(connection, JURY_CASE.question))
    // round 0 only: after an aborted dispute Dana and Eli can't propose again on that market
    .filter((m) => m.endTs > since && m.status !== "resolved" && m.round === 0)
    .filter((m) => m.status !== "disputed" || m.disputeEndTs > nowSecs() + 30)
    .sort((a, b) => a.endTs - b.endTs);
  for (const m of mine) {
    // Skip a dispute this voter already voted in: they've seen it through.
    if (
      m.status === "disputed" &&
      (await connection.getAccountInfo(votePda(m.address, m.round, voter)))
    )
      continue;
    return m.pmMarket;
  }
  return openRobotMarket(connection, JURY_CASE, nowSecs() + CASE_DURATION_SECS);
}

// ------------------------------------------------------------------ the robots' moves

export interface RobotMove {
  robot: RobotName;
  what: string;
  signature: string;
}

const isCase = (m: MetaView) =>
  m.creator.equals(robotKey("maker")) &&
  (m.question === CHALLENGE_CASE.question || m.question === JURY_CASE.question);

/**
 * Move a demo case forward by whatever the robots should do now (idempotent, safe to call often):
 *  - jury case, trading closed: Dana proposes the wrong answer, then Eli challenges it;
 *  - in a dispute: the two robot jurors vote for the truth (on a jury case, once the visitor has
 *    voted or the window is nearly over, so the visitor votes first);
 *  - vote window over: settle (finalize, or abort a dispute that reached no decision).
 */
export async function advanceCase(
  connection: Connection,
  pmMarket: PublicKey,
  visitor?: PublicKey,
): Promise<RobotMove[]> {
  const moves: RobotMove[] = [];
  let meta = await fetchMetaByPmMarket(connection, pmMarket);
  if (!meta || !isCase(meta)) throw new Error("Not a demo case.");
  const jury = meta.question === JURY_CASE.question;
  const truth: Side = (jury ? JURY_CASE.truth : CHALLENGE_CASE.truth) as Side;
  const wrong: Side = truth === "yes" ? "no" : "yes";
  const now = await chainNow(connection);

  if (meta.status === "open" && jury && now >= meta.endTs + 2) {
    const dana = await ensureRobot(connection, "dana");
    moves.push({
      robot: "dana",
      what: `proposed ${wrong.toUpperCase()}`,
      signature: await sendAs(
        connection,
        dana,
        await buildPropose(connection, meta, dana.publicKey, wrong),
      ),
    });
    meta = (await fetchMetaByPmMarket(connection, pmMarket))!;
  }

  if (
    meta.status === "proposed" &&
    jury &&
    meta.proposer.equals(robotKey("dana"))
  ) {
    const eli = await ensureRobot(connection, "eli");
    moves.push({
      robot: "eli",
      what: "challenged",
      signature: await sendAs(
        connection,
        eli,
        await buildChallenge(connection, meta, eli.publicKey),
      ),
    });
    meta = (await fetchMetaByPmMarket(connection, pmMarket))!;
  }

  if (meta.status === "disputed" && now < meta.disputeEndTs) {
    const visitorVoted = visitor
      ? !!(await connection.getAccountInfo(
          votePda(meta.address, meta.round, visitor),
        ))
      : false;
    const robotsGo = !jury || visitorVoted || now >= meta.disputeEndTs - 20;
    if (robotsGo) {
      for (const name of ["kai", "lou"] as const) {
        const kp = await ensureRobot(connection, name, false);
        if (
          await connection.getAccountInfo(
            votePda(meta.address, meta.round, kp.publicKey),
          )
        )
          continue;
        try {
          moves.push({
            robot: name,
            what: `voted ${truth.toUpperCase()}`,
            signature: await sendAs(
              connection,
              kp,
              await buildVote(connection, meta, kp.publicKey, truth),
            ),
          });
        } catch (e) {
          console.warn(`demo: ${name} could not vote:`, redact(e));
        }
      }
    }
  }

  if (meta.status === "disputed" && now >= meta.disputeEndTs + 1) {
    const maker = await ensureRobot(connection, "maker", false);
    meta = (await fetchMetaByPmMarket(connection, pmMarket))!;
    const ixs = decision(meta)
      ? await buildFinalize(connection, meta, maker.publicKey)
      : meta.extensions < meta.maxExtensions
        ? await buildFinalize(connection, meta, maker.publicKey) // extends the vote
        : await buildAbortDispute(connection, meta, maker.publicKey);
    moves.push({
      robot: "maker",
      what: "settled the market",
      signature: await sendAs(connection, maker, ixs),
    });
  } else if (
    meta.status === "proposed" &&
    now >= meta.proposalTs + meta.livenessSecs + 1
  ) {
    // Nobody challenged in time: the proposal stands.
    const maker = await ensureRobot(connection, "maker", false);
    moves.push({
      robot: "maker",
      what: "settled the market",
      signature: await sendAs(
        connection,
        maker,
        await buildFinalize(connection, meta, maker.publicKey),
      ),
    });
  }
  return moves;
}

/**
 * Robots Ana and Ben trade on an open market: `against` makes one robot take the other side of
 * the visitor's buy; without it both robots buy a little, one on each side.
 */
export async function robotTrades(
  connection: Connection,
  pmMarket: PublicKey,
  against?: Side,
): Promise<(RobotMove & { side: Side; amount: number; yesAfter: number })[]> {
  const plan: [RobotName, Side, number][] = against
    ? [[against === "yes" ? "ben" : "ana", against === "yes" ? "no" : "yes", 3]]
    : [
        ["ana", "yes", 6],
        ["ben", "no", 4],
        ["ana", "yes", 5],
      ];
  const out: (RobotMove & { side: Side; amount: number; yesAfter: number })[] =
    [];
  for (const [name, side, amount] of plan) {
    const kp = await ensureRobot(connection, name);
    let pm = await fetchPmMarket(connection, pmMarket);
    if (!pm || pm.resolved || pm.endTs <= nowSecs() + 30) break;
    // A pool funded or traded seconds ago may not be visible to every RPC node yet: the quote can
    // be off, and the node's preflight check can even reject a trade the chain would accept. On
    // failure, re-read the pool and try again; later attempts drop the output floor (test money,
    // robots don't need slippage protection) and skip the preflight, so the chain itself decides.
    let signature = "";
    for (let attempt = 0; ; attempt++) {
      const q = quote(pm, side, "buy", amount * 1e6, nowSecs());
      const minOut = new BN(
        attempt === 0 ? Math.max(1, Math.floor((q?.output ?? 0) * 0.9)) : 1,
      );
      const ixs = await buildSwap(
        connection,
        pm,
        kp.publicKey,
        side === "yes" ? "usdcToYes" : "usdcToNo",
        new BN(amount * 1e6),
        minOut,
      );
      try {
        signature = await sendAs(connection, kp, ixs, [], {
          skipPreflight: attempt > 0,
        });
        break;
      } catch (e) {
        if (attempt >= 3) throw e;
        await new Promise((r) => setTimeout(r, 2500 + attempt * 1500));
        const fresh = await fetchPmMarket(connection, pmMarket);
        if (fresh) pm = fresh;
      }
    }
    const after = await fetchPmMarket(connection, pmMarket);
    out.push({
      robot: name,
      what: `bought ${side.toUpperCase()}`,
      side,
      amount,
      signature,
      yesAfter: after?.yesPrice ?? pm.yesPrice,
    });
  }
  return out;
}
