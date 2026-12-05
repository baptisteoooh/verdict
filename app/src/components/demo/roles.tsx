"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import BN from "bn.js";
import {
  PublicKey,
  type Connection,
  type Keypair,
  type TransactionInstruction,
} from "@solana/web3.js";
import { explorerTx } from "@/lib/constants";
import { describeError } from "@/lib/errors";
import { utf8Len } from "@/lib/format";
import {
  buildDepositLiquidity,
  buildSwap,
  fetchPmMarket,
  quote,
  type PmMarketView,
} from "@/lib/pmamm";
import {
  buildChallenge,
  buildClaimJurorReward,
  buildCreateMarket,
  buildFundBounty,
  buildVote,
  fetchMetaByPmMarket,
  fetchVote,
  jurorShare,
  randomMarketId,
  type MetaView,
  type Side,
} from "@/lib/verdict";
import {
  CHALLENGE_CASE,
  CREATOR_CASE,
  JURY_CASE,
  ROBOT_LABEL,
  TRADE_CASE,
  type RobotName,
} from "@/lib/demo/cases";
import {
  clock,
  money,
  post,
  robotKeys,
  sleep,
  type Tag,
  type Tone,
} from "./demoApi";

/* ------------------------------------------------------------------ shared */

export interface RoleProps {
  connection: Connection;
  /** The visitor's in-browser demo wallet. */
  wallet: Keypair;
  /** Cluster time, unix seconds. */
  now: number;
  /** Sign with the demo wallet, send, confirm; the signature is kept for the end screen. */
  send: (ixs: TransactionInstruction[]) => Promise<string>;
  /** The role is finished: tag for the role card, three recap lines, the result sentence. */
  finish: (tag: Tag, recap: string[], result: string) => void;
  /** Result of this role when it was just finished (shows the done panel). */
  result: string | null;
  onExit: () => void;
  exitLabel: string;
  juryMarket: string | null;
  setJuryMarket: (m: string) => void;
}

export interface FeedItem {
  t: ReactNode;
  you?: boolean;
  sig?: string;
}

const CHECK = (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
    <path
      d="M2 6.4 4.8 9 10 3"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** Verified: a check in a ring, so the badge doesn't read as a radio button to click. */
const WID_OK_ICON = (
  <svg viewBox="0 0 28 28" aria-hidden>
    <circle cx="14" cy="14" r="12" />
    <path
      d="M9 14.4 12.5 18 19 10.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
const pct = (p: number) => Math.round(p * 100);
const up = (s: Side) => s.toUpperCase();

function useFeed() {
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const push = useCallback(
    (t: ReactNode, opts: { you?: boolean; sig?: string } = {}) =>
      setFeed((f) => [...f, { t, ...opts }]),
    [],
  );
  return { feed, push };
}

function statusLabel(
  meta: MetaView | null,
  now: number,
  draft = false,
): string {
  if (draft || !meta) return draft ? "Draft · not launched" : "Loading…";
  if (meta.status === "open")
    return now < meta.endTs
      ? "Trading"
      : "Trading closed · waiting for an answer";
  if (meta.status === "proposed") return "Answer proposed · open to challenge";
  if (meta.status === "disputed") return "Contested · jury vote";
  return "Resolved · paid out";
}

/** Keep a value fresh on an interval (and right away). */
function useEvery(fn: () => Promise<void> | void, ms: number, on: boolean) {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    if (!on) return;
    let stop = false;
    const tick = async () => {
      if (stop) return;
      try {
        await ref.current();
      } catch {
        /* next tick retries */
      }
    };
    void tick();
    const t = setInterval(tick, ms);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [ms, on]);
}

interface FrameProps {
  role: number;
  tone: Tone;
  status: string;
  question: string;
  /** YES odds in %, or null for a draft. */
  yes: number | null;
  draft?: ReactNode;
  body?: ReactNode;
  feed: FeedItem[];
  title: string;
  lead: ReactNode;
  facts: [string, string, Tone][];
  live: ReactNode;
  action: ReactNode;
  error: string | null;
  result: string | null;
  next: string;
  label: string;
  onExit: () => void;
  exitLabel: string;
  marketLink?: string | null;
}

/** The market card on the left, the guide on the right. */
function RoleFrame(p: FrameProps) {
  return (
    <>
      <div className="dp-main">
        <div className={`dp-market tone-${p.tone}`}>
          <p className="dp-stageline">
            This market is at <b key={p.status}>{p.status}</b>
          </p>
          <h2 className="dp-q">{p.question}</h2>
          {p.yes === null ? (
            p.draft
          ) : (
            <>
              <div
                className="odds-bar is-lg"
                style={{ "--p": `${p.yes}%` } as CSSProperties}
              >
                <i />
              </div>
              <div className="mk-odds-labels">
                <span className="side-yes">Yes {p.yes}%</span>
                <span className="side-no">No {100 - p.yes}%</span>
              </div>
            </>
          )}
          {p.body}
          {p.feed.length > 0 && (
            <ol className="dp-feed" aria-label="What happened">
              {p.feed.map((f, i) => (
                <li key={i} className={f.you ? "you" : ""}>
                  {f.t}
                  {f.sig && (
                    <>
                      {" "}
                      <a
                        className="dp-tx"
                        href={explorerTx(f.sig)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        View transaction
                      </a>
                    </>
                  )}
                </li>
              ))}
            </ol>
          )}
          {p.marketLink && (
            <a
              className="dp-open"
              href={`/market/${p.marketLink}`}
              target="_blank"
              rel="noreferrer"
            >
              Open this market’s page <span aria-hidden>↗</span>
            </a>
          )}
        </div>
      </div>

      <aside
        className="dp-guide"
        aria-label="Demo guide"
        style={
          {
            "--c": ["var(--yes)", "var(--yes)", "var(--no)", "var(--text)"][
              p.role
            ],
          } as CSSProperties
        }
      >
        <h3>{p.title}</h3>
        <p className="dp-lead">{p.lead}</p>
        <dl className="dp-facts">
          {p.facts.map(([v, k, tone]) => (
            <div key={k} className={`is-${tone}`}>
              <dt>
                {v.endsWith(" mUSDC") ? (
                  <>
                    {v.slice(0, -6)}
                    <small> mUSDC</small>
                  </>
                ) : (
                  v
                )}
              </dt>
              <dd>{k}</dd>
            </div>
          ))}
        </dl>
        {!p.result && (
          <div className="dp-live" aria-live="polite">
            <span>Now</span>
            <p>{p.live}</p>
          </div>
        )}
        {p.error && (
          <p className="dp-error" role="alert">
            {p.error}
          </p>
        )}
        {p.result ? (
          <>
            <div className="dp-done" role="status">
              <span className="dp-done-icon" aria-hidden>
                {CHECK}
              </span>
              <div>
                <strong>{p.label} role done</strong>
                <p>{p.result}</p>
                <p className="dp-done-next">{p.next}</p>
              </div>
            </div>
            <button
              className="btn btn-primary btn-block btn-lg"
              onClick={p.onExit}
            >
              {p.exitLabel}
            </button>
          </>
        ) : (
          p.action
        )}
      </aside>
    </>
  );
}

/* ----------------------------------------------------------------- creator */

const BUILD = [
  { k: "Question", v: "Written on-chain" },
  { k: "Pool", v: "pm-AMM opened" },
  { k: "Liquidity", v: `${CREATOR_CASE.liquidity} mUSDC added` },
  { k: "Bounty", v: `${CREATOR_CASE.bounty} mUSDC funded` },
];

export function CreatorRole(p: RoleProps) {
  const { feed, push } = useFeed();
  const [q, setQ] = useState(CREATOR_CASE.question);
  const [built, setBuilt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [market, setMarket] = useState<PublicKey | null>(null);
  const [yes, setYes] = useState<number | null>(null);
  const [live, setLive] = useState<ReactNode>(
    "Edit the question if you like, then launch it.",
  );
  const tooLong = utf8Len(q.trim()) > 64;
  const invalid = !q.trim() || tooLong;

  const launch = async () => {
    setBusy(true);
    setError(null);
    try {
      let pm = market;
      if (!pm) {
        setLive("Writing your question on-chain and opening its pm-AMM pool…");
        const { ixs, pmMarket } = await buildCreateMarket(p.connection, {
          creator: p.wallet.publicKey,
          marketId: randomMarketId(),
          endTs: p.now + CREATOR_CASE.durationSecs,
          question: q.trim(),
          rules: CREATOR_CASE.rules,
          initialPriceBps: CREATOR_CASE.priceBps,
        });
        const sig = await p.send(ixs);
        pm = pmMarket;
        setMarket(pmMarket);
        setBuilt(2);
        push("You opened the market: question on-chain, pm-AMM pool created.", {
          you: true,
          sig,
        });
      }
      if (built < 4) {
        setLive(
          `Adding ${CREATOR_CASE.liquidity} mUSDC of liquidity and a ${CREATOR_CASE.bounty} mUSDC bounty…`,
        );
        const meta = await fetchMetaByPmMarket(p.connection, pm);
        if (!meta)
          throw new Error(
            "The market isn’t visible yet. Try again in a few seconds.",
          );
        const deposit = await buildDepositLiquidity(
          p.connection,
          pm,
          p.wallet.publicKey,
          new BN(CREATOR_CASE.liquidity * 1e6),
        );
        const bounty = await buildFundBounty(
          p.connection,
          meta,
          p.wallet.publicKey,
          new BN(CREATOR_CASE.bounty * 1e6),
        );
        const sig2 = await p.send([...deposit, ...bounty]);
        setBuilt(4);
        setYes(Math.round(CREATOR_CASE.priceBps / 100));
        push(
          `You added ${CREATOR_CASE.liquidity} mUSDC of liquidity and a ${CREATOR_CASE.bounty} mUSDC bounty.`,
          { you: true, sig: sig2 },
        );
      }
      setLive(
        <>
          Your market is <b className="is-yes">live</b>. Robots are trading on
          it…
        </>,
      );
      // give devnet a moment to show the new liquidity to the robots
      await sleep(2500);
      const start = Math.round(CREATOR_CASE.priceBps / 100);
      let last = start;
      const { trades } = await post<{
        trades: {
          robot: RobotName;
          side: Side;
          amount: number;
          signature: string;
          yesAfter: number;
        }[];
      }>("/api/demo/trade", { market: pm.toBase58() });
      for (const t of trades) {
        await sleep(900);
        last = pct(t.yesAfter);
        setYes(last);
        push(
          <>
            {ROBOT_LABEL[t.robot]} bought {up(t.side)} for {t.amount} mUSDC. YES
            is now <b>{last}%</b>.
          </>,
          { sig: t.signature },
        );
      }
      await sleep(900);
      setLive(
        "Each trade moved the price, and part of every fee grows the bounty.",
      );
      p.finish(
        { t: "Market launched", tone: "ink" },
        [
          `You put in **${CREATOR_CASE.liquidity + CREATOR_CASE.bounty} mUSDC**: ${CREATOR_CASE.liquidity} of liquidity so people can trade, and a ${CREATOR_CASE.bounty} mUSDC bounty for whoever settles it right.`,
          `You set the opening odds at **${start}%**; robots traded: YES went **${start}% → ${last}%**.`,
          `Trading closes in **7 days**; then only Verdict can settle it. Demo markets stay out of the public list.`,
        ],
        "Your market is live and trading.",
      );
    } catch (e) {
      setError(describeError(e));
      setLive("Something went wrong. You can try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <RoleFrame
      role={0}
      tone="ink"
      label="Creator"
      status={market && built >= 4 ? "Trading" : "Draft · not launched"}
      question={q.trim() || "Your question"}
      yes={built >= 4 ? yes : null}
      draft={
        <>
          <label className="dp-qedit">
            <span>Your question</span>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              disabled={busy || !!market}
              maxLength={80}
              aria-invalid={tooLong}
            />
            {tooLong && <small>Keep it under 64 characters.</small>}
          </label>
          <dl className="dp-draft">
            <div>
              <dt>Trading closes</dt>
              <dd>in 7 days</dd>
            </div>
            <div>
              <dt>Settles on</dt>
              <dd>Météo-France</dd>
            </div>
            <div className="is-yes">
              <dt>Starting liquidity</dt>
              <dd>{CREATOR_CASE.liquidity} mUSDC</dd>
            </div>
            <div className="is-no">
              <dt>Bounty</dt>
              <dd>{CREATOR_CASE.bounty} mUSDC</dd>
            </div>
          </dl>
          {(busy || built > 0) && (
            <ol className="dp-build" aria-label="Launching">
              {BUILD.map((b, i) => (
                <li
                  key={b.k}
                  className={i < built ? "on" : ""}
                  style={{ "--i": i } as CSSProperties}
                >
                  <span className="dp-build-n">
                    {i < built ? CHECK : i + 1}
                  </span>
                  <strong>{b.k}</strong>
                  <span>{b.v}</span>
                </li>
              ))}
            </ol>
          )}
        </>
      }
      feed={feed}
      title="Launch a market"
      lead={
        <>
          Ask a yes/no question and set the opening odds (here{" "}
          {Math.round(CREATOR_CASE.priceBps / 100)}% YES). <b>Only Verdict</b>{" "}
          can settle it, not even you.
        </>
      }
      facts={[
        ["7 days", "until trading closes", "ink"],
        [`${CREATOR_CASE.liquidity} mUSDC`, "starting liquidity", "yes"],
        [
          `${CREATOR_CASE.bounty} mUSDC`,
          "bounty for whoever settles it right",
          "no",
        ],
      ]}
      live={live}
      error={error}
      action={
        <button
          className="btn btn-primary btn-block btn-lg"
          onClick={launch}
          disabled={busy || invalid}
        >
          {busy
            ? "Confirming on devnet…"
            : built >= 4
              ? "Call the robots again"
              : market
                ? "Finish launching"
                : "Launch this market"}
        </button>
      }
      result={p.result}
      next="Trading closes in 7 days. Then someone proposes the answer: try Challenger and Juror to see what happens next."
      onExit={p.onExit}
      exitLabel={p.exitLabel}
      marketLink={market && built >= 4 ? market.toBase58() : null}
    />
  );
}

/* ------------------------------------------------------------------ trader */

const STAKE = 5;

export function TraderRole(p: RoleProps) {
  const { feed, push } = useFeed();
  const [market, setMarket] = useState<PublicKey | null>(null);
  const [pm, setPm] = useState<PmMarketView | null>(null);
  const [busy, setBusy] = useState<Side | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<ReactNode>("Finding the market…");

  useEffect(() => {
    let off = false;
    post<{ market: string }>("/api/demo/case", { kind: "trade" })
      .then(({ market }) => !off && setMarket(new PublicKey(market)))
      .catch((e) => !off && setError(describeError(e)));
    return () => {
      off = true;
    };
  }, []);

  useEvery(
    async () => {
      if (!market) return;
      const m = await fetchPmMarket(p.connection, market);
      if (m) setPm(m);
    },
    6000,
    !!market && !busy && !p.result,
  );

  const yesP = pm ? pm.yesPrice : TRADE_CASE.priceBps / 10_000;
  useEffect(() => {
    if (pm && !busy && !p.result && !error)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLive(
        <>
          YES costs <b className="is-yes">{pct(pm.yesPrice)}¢</b>, NO costs{" "}
          <b className="is-no">{100 - pct(pm.yesPrice)}¢</b>. Pick the side you
          believe in.
        </>,
      );
  }, [pm, busy, p.result, error]);

  const buy = async (side: Side) => {
    if (!pm || !market) return;
    setBusy(side);
    setError(null);
    try {
      const before = pct(pm.yesPrice);
      const qt = quote(pm, side, "buy", STAKE * 1e6, p.now);
      if (!qt) throw new Error("This market can’t take trades right now.");
      const ixs = await buildSwap(
        p.connection,
        pm,
        p.wallet.publicKey,
        side === "yes" ? "usdcToYes" : "usdcToNo",
        new BN(STAKE * 1e6),
        new BN(Math.floor(qt.output * 0.97)),
      );
      setLive(`Buying ${up(side)} with ${STAKE} mUSDC…`);
      const sig = await p.send(ixs);
      const shares = qt.output / 1e6;
      const after = await fetchPmMarket(p.connection, market);
      if (after) setPm(after);
      const mid = after ? pct(after.yesPrice) : before;
      push(
        <>
          You bought{" "}
          <b>
            {money(shares, 1)} {up(side)}
          </b>{" "}
          for {STAKE} mUSDC. YES went {before}% → {mid}%.
        </>,
        { you: true, sig },
      );
      setLive(
        <>
          {STAKE} mUSDC bought{" "}
          <b className={`is-${side}`}>
            {money(shares, 1)} {up(side)}
          </b>
          . A robot is reacting…
        </>,
      );
      let final = mid;
      try {
        const { trades } = await post<{
          trades: {
            robot: RobotName;
            side: Side;
            amount: number;
            signature: string;
            yesAfter: number;
          }[];
        }>("/api/demo/trade", { market: market.toBase58(), against: side });
        for (const t of trades) {
          await sleep(700);
          final = pct(t.yesAfter);
          push(
            <>
              {ROBOT_LABEL[t.robot]} bought {up(t.side)} for {t.amount} mUSDC.
              YES is now <b>{final}%</b>.
            </>,
            { sig: t.signature },
          );
        }
        const again = await fetchPmMarket(p.connection, market);
        if (again) setPm(again);
      } catch {
        /* the robot's reply is a bonus: the purchase stands */
      }
      await sleep(700);
      p.finish(
        { t: `${money(shares, 1)} ${up(side)} bought`, tone: side },
        [
          `You bet on **${up(side)}** with ${STAKE} mUSDC.`,
          `You got **${money(shares, 1)} ${up(side)}**: your buy moved YES ${before}% → ${mid}%.`,
          `If ${up(side)} wins, you get **${money(shares)} mUSDC**.`,
        ],
        `${up(side)} wins: you get ${money(shares)} mUSDC (+${money(shares - STAKE)}). ${up(side === "yes" ? "no" : "yes")} wins: you lose ${STAKE} mUSDC.`,
      );
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  };

  const yesNow = pct(yesP);
  return (
    <RoleFrame
      role={1}
      tone="yes"
      label="Trader"
      status={pm ? "Trading" : "Loading…"}
      question={TRADE_CASE.question}
      yes={yesNow}
      feed={feed}
      title="Bet on what happens"
      lead={
        <>
          Pick a side. The price is the crowd’s odds:{" "}
          <b>
            YES {yesNow}¢ ≈ {yesNow}% chance
          </b>
          .
        </>
      }
      facts={[
        [`${yesNow}¢`, "YES price now", "yes"],
        [`${100 - yesNow}¢`, "NO price now", "no"],
        ["1 mUSDC", "per winning share", "ink"],
      ]}
      live={live}
      error={error}
      action={
        <div className="dp-vote">
          <button
            className="btn btn-lg btn-yes"
            onClick={() => buy("yes")}
            disabled={!pm || !!busy}
          >
            {busy === "yes" ? "Buying…" : `Buy YES with ${STAKE} mUSDC`}
          </button>
          <button
            className="btn btn-lg btn-no"
            onClick={() => buy("no")}
            disabled={!pm || !!busy}
          >
            {busy === "no" ? "Buying…" : `Buy NO with ${STAKE} mUSDC`}
          </button>
        </div>
      }
      result={p.result}
      next="When the market settles, each winning share pays 1 mUSDC."
      onExit={p.onExit}
      exitLabel={p.exitLabel}
      marketLink={market?.toBase58()}
    />
  );
}

/* --------------------------------------------------------- dispute pieces */

function Tally({
  rows,
  title,
}: {
  rows: { who: string; vote: Side | null }[];
  title: string;
}) {
  return (
    <div className="dp-tally" aria-live="polite">
      <p className="dp-tally-title">{title}</p>
      <ul style={{ gridTemplateColumns: `repeat(${rows.length}, 1fr)` }}>
        {rows.map((r) => (
          <li key={r.who} className={r.vote ? `is-${r.vote}` : "is-wait"}>
            <span>{r.who}</span>
            <b>{r.vote ? up(r.vote) : "voting…"}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Votes of the robot jurors (and the visitor) on a dispute, read on-chain. */
function useVotes(
  connection: Connection,
  meta: MetaView | null,
  visitor: PublicKey,
) {
  const [votes, setVotes] = useState<{
    kai: Side | null;
    lou: Side | null;
    you: Side | null;
    claimed: boolean;
  }>({
    kai: null,
    lou: null,
    you: null,
    claimed: false,
  });
  const on =
    !!meta &&
    (meta.status === "disputed" || meta.status === "resolved") &&
    meta.disputed;
  useEvery(
    async () => {
      if (!meta) return;
      const r = await robotKeys();
      const [kai, lou, you] = await Promise.all([
        fetchVote(connection, meta.address, meta.round, r.kai),
        fetchVote(connection, meta.address, meta.round, r.lou),
        fetchVote(connection, meta.address, meta.round, visitor),
      ]);
      setVotes({
        kai: kai?.outcome ?? null,
        lou: lou?.outcome ?? null,
        you: you?.outcome ?? null,
        claimed: !!you?.claimed,
      });
    },
    3500,
    on,
  );
  return votes;
}

/** Ask the robots to make their next move while a case is under way. */
function useRobots(
  market: PublicKey | null,
  visitor: PublicKey,
  on: boolean,
  onMoves: (m: { robot: RobotName; what: string; signature: string }[]) => void,
) {
  const cb = useRef(onMoves);
  useEffect(() => {
    cb.current = onMoves;
  });
  useEvery(
    async () => {
      if (!market) return;
      const { moves } = await post<{
        moves: { robot: RobotName; what: string; signature: string }[];
      }>("/api/demo/advance", {
        market: market.toBase58(),
        wallet: visitor.toBase58(),
      });
      if (moves.length) cb.current(moves);
    },
    4000,
    on,
  );
}

/** The case you contested, so leaving the role (or a reload) brings you back to it. */
const KEY_CHALLENGE = (wallet: string) => `verdict:demo:challenge:${wallet}`;
const stored = (k: string) => {
  try {
    return window.localStorage.getItem(k);
  } catch {
    return null;
  }
};
const store = (k: string, v: string | null) => {
  try {
    if (v === null) window.localStorage.removeItem(k);
    else window.localStorage.setItem(k, v);
  } catch {
    /* private mode */
  }
};

/* -------------------------------------------------------------- challenger */

export function ChallengerRole(p: RoleProps) {
  const { feed, push } = useFeed();
  const [market, setMarket] = useState<PublicKey | null>(null);
  const [readyAt, setReadyAt] = useState<number | null>(null);
  const [meta, setMeta] = useState<MetaView | null>(null);
  const [yes, setYes] = useState<number>(
    Math.round(CHALLENGE_CASE.priceBps / 100),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const claiming = useRef(false);
  const finished = useRef(false);
  const me = p.wallet.publicKey;

  const claim = useCallback(async () => {
    if (claiming.current) return;
    claiming.current = true;
    setError(null);
    try {
      // a case you already contested and whose ruling you haven't seen: go back to it
      const kept = stored(KEY_CHALLENGE(me.toBase58()));
      if (kept) {
        const pm = new PublicKey(kept);
        const m = await fetchMetaByPmMarket(p.connection, pm).catch(() => null);
        if (m && m.challenger.equals(me) && m.round === 0 && !p.result) {
          setReadyAt(null);
          setMarket(pm);
          return;
        }
        store(KEY_CHALLENGE(me.toBase58()), null);
      }
      const r = await post<{ market: string; readyAt: number | null }>(
        "/api/demo/case",
        { kind: "challenge" },
      );
      setReadyAt(r.readyAt);
      if (r.readyAt === null) setMarket(new PublicKey(r.market));
    } catch (e) {
      setError(describeError(e));
    } finally {
      claiming.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void claim();
  }, [claim]);

  // the next case closes soon: ask again once it has
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (readyAt !== null && p.now >= readyAt + 3 && !market) void claim();
  }, [readyAt, p.now, market, claim]);

  useEvery(
    async () => {
      if (!market) return;
      const m = await fetchMetaByPmMarket(p.connection, market);
      if (m) setMeta(m);
      const pm = await fetchPmMarket(p.connection, market);
      if (pm) setYes(pct(pm.yesPrice));
    },
    3000,
    !!market && !p.result,
  );

  const mine = !!meta && meta.challenger.equals(me);
  const votes = useVotes(p.connection, mine ? meta : null, me);
  useRobots(market, me, mine && meta?.status === "disputed", (moves) => {
    for (const m of moves)
      push(`${ROBOT_LABEL[m.robot]} ${m.what}.`, { sig: m.signature });
  });

  // seed the story once the case is ours to look at
  const seeded = useRef(false);
  useEffect(() => {
    if (!meta || seeded.current) return;
    seeded.current = true;
    push("Trading closed.");
    push(
      <>
        Robot Dana proposed <b className="is-no">NO</b> and staked a{" "}
        {money(meta.bondAmount.toNumber() / 1e6, 0)} mUSDC bond.
      </>,
    );
    if (mine)
      push(
        <>
          You contested with a {money(meta.bondAmount.toNumber() / 1e6, 0)}{" "}
          mUSDC bond.
        </>,
        { you: true },
      );
  }, [meta, mine, push]);

  // the ruling is in: work out what you won
  useEffect(() => {
    if (!meta || !mine || meta.status !== "resolved" || finished.current)
      return;
    finished.current = true;
    void (async () => {
      const bond = meta.bondAmount.toNumber() / 1e6;
      const won = meta.finalOutcome === "yes";
      store(KEY_CHALLENGE(me.toBase58()), null);
      // straight from the program's rule (a balance read right after settling can be stale):
      // the winner gets the bond back, half the other bond and the bounty
      const gain = bond / 2 + meta.bounty.toNumber() / 1e6;
      push(
        won ? (
          <>
            Ruling: <b className="is-yes">YES</b>. You were right: your bond
            came back with <b>+{money(gain)} mUSDC</b>.
          </>
        ) : (
          <>Ruling: NO. Your bond went to Dana.</>
        ),
        { you: true },
      );
      await sleep(800);
      p.finish(
        won
          ? { t: `+${money(gain)} mUSDC`, tone: "yes" }
          : { t: `−${money(bond)} mUSDC`, tone: "no" },
        [
          `Robot Dana proposed a **false answer**: NO.`,
          `You contested with a **${money(bond, 0)} mUSDC** bond.`,
          won
            ? `The jury ruled YES. **Dana lost her bond**; you got **+${money(gain)} mUSDC**.`
            : `The jury ruled NO. You lost your bond.`,
        ],
        won
          ? `You caught a false answer: +${money(gain)} mUSDC.`
          : "The jury disagreed: your bond went to Dana.",
      );
    })();
  }, [meta, mine, me, p, push]);

  const contest = async () => {
    if (!meta) return;
    setBusy(true);
    setError(null);
    try {
      const sig = await p.send(await buildChallenge(p.connection, meta, me));
      store(KEY_CHALLENGE(me.toBase58()), meta.pmMarket.toBase58());
      push(
        <>
          You contested with a {money(meta.bondAmount.toNumber() / 1e6, 0)}{" "}
          mUSDC bond. It goes to a jury.
        </>,
        { you: true, sig },
      );
      const m = await fetchMetaByPmMarket(p.connection, meta.pmMarket);
      if (m) setMeta(m);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const bond = meta ? money(meta.bondAmount.toNumber() / 1e6, 0) : "10";
  const deadline = meta ? meta.proposalTs + meta.livenessSecs : 0;
  // a dispute with no decision is aborted: bonds come back minus 20% and the market reopens
  const aborted = !!meta && meta.round > 0 && meta.status !== "resolved";
  const lost =
    aborted ||
    (!!meta && !mine && (meta.status !== "proposed" || p.now >= deadline));

  let live: ReactNode;
  let action: ReactNode;
  if (!market) {
    live =
      readyAt !== null ? (
        <>
          The next case closes in <b>{clock(readyAt - p.now)}</b>. Then a robot
          proposes an answer for you to check.
        </>
      ) : (
        "Finding a closed market for you…"
      );
    action = (
      <button className="btn btn-primary btn-block btn-lg" disabled>
        {readyAt !== null
          ? `Case opens in ${clock(readyAt - p.now)}`
          : "Loading…"}
      </button>
    );
  } else if (!meta) {
    live = "Loading the case…";
    action = (
      <button className="btn btn-primary btn-block btn-lg" disabled>
        Loading…
      </button>
    );
  } else if (lost) {
    live = aborted
      ? "The jury didn’t reach a decision, so both bonds came back minus a 20% penalty. Get a fresh case."
      : "This case was settled without a challenge. Get a fresh one.";
    action = (
      <button
        className="btn btn-primary btn-block btn-lg"
        onClick={() => {
          setMarket(null);
          setMeta(null);
          seeded.current = false;
          void claim();
        }}
      >
        Get a new case
      </button>
    );
  } else if (meta.status === "proposed") {
    live = (
      <>
        Dana says SOL never traded above $1 that day.{" "}
        <b className="is-no">False.</b> Contest within{" "}
        <b>{clock(deadline - p.now)}</b> or her answer stands.
      </>
    );
    action = (
      <button
        className="btn btn-primary btn-block btn-lg"
        onClick={contest}
        disabled={busy}
      >
        {busy ? "Confirming on devnet…" : `Contest with ${bond} mUSDC`}
      </button>
    );
  } else {
    live =
      meta.status === "disputed" ? (
        p.now < meta.disputeEndTs ? (
          <>
            The jury is voting. Ruling in{" "}
            <b>{clock(meta.disputeEndTs - p.now)}</b>.
          </>
        ) : (
          "Voting closed. A robot is settling the market…"
        )
      ) : (
        "Settled. Counting your payout…"
      );
    action = (
      <button className="btn btn-primary btn-block btn-lg" disabled>
        Waiting for the ruling…
      </button>
    );
  }

  return (
    <RoleFrame
      role={2}
      tone="no"
      label="Challenger"
      status={market ? statusLabel(meta, p.now) : "Waiting for a case"}
      question={CHALLENGE_CASE.question}
      yes={yes}
      body={
        mine ? (
          <div className="dp-case">
            <Tally
              title="Jury vote"
              rows={[
                { who: "Robot juror Kai", vote: votes.kai },
                { who: "Robot juror Lou", vote: votes.lou },
              ]}
            />
          </div>
        ) : null
      }
      feed={feed}
      title="Contest a wrong answer"
      lead={
        <>
          Dana’s answer is wrong. <b>Stake the same bond</b> and let a jury
          decide.
        </>
      }
      facts={[
        [`${bond} mUSDC`, "your bond", "no"],
        ["2 jurors", "decide", "ink"],
        [
          `+${money(Number(bond) / 2 + CHALLENGE_CASE.bounty, 0)} mUSDC`,
          "if you’re right",
          "yes",
        ],
      ]}
      live={live}
      error={error}
      action={action}
      result={p.result}
      next="The market settled YES. Lying cost Dana her bond."
      onExit={p.onExit}
      exitLabel={p.exitLabel}
      marketLink={market?.toBase58()}
    />
  );
}

/* ------------------------------------------------------------------- juror */

export function JurorRole(p: RoleProps) {
  const { feed, push } = useFeed();
  const [meta, setMeta] = useState<MetaView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asking = useRef(false);
  const finished = useRef(false);
  const me = p.wallet.publicKey;
  const market = p.juryMarket ? new PublicKey(p.juryMarket) : null;

  // no case yet (or the last one is over): ask for one
  const ask = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    setError(null);
    try {
      const r = await post<{ market: string }>("/api/demo/case", {
        kind: "jury",
        wallet: me.toBase58(),
      });
      p.setJuryMarket(r.market);
    } catch (e) {
      setError(describeError(e));
    } finally {
      asking.current = false;
    }
  }, [me, p]);

  // every visit asks the server for the case to judge: the one you have if it's still good,
  // a fresh one if it's over
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void ask();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEvery(
    async () => {
      if (!market) return;
      const m = await fetchMetaByPmMarket(p.connection, market);
      if (m) setMeta(m);
    },
    3000,
    !!market && !p.result,
  );

  const votes = useVotes(p.connection, meta, me);
  const robotsOn = !!meta && meta.status !== "resolved" && p.now >= meta.endTs;
  useRobots(market, me, robotsOn, (moves) => {
    for (const m of moves)
      push(`${ROBOT_LABEL[m.robot]} ${m.what}.`, { sig: m.signature });
  });

  // the ruling is in: claim the juror share if you were in the majority
  useEffect(() => {
    if (!meta || meta.status !== "resolved" || finished.current) return;
    if (!meta.disputed) return;
    if (votes.you === null) return; // waiting for the vote read (or you didn't vote: handled below)
    finished.current = true;
    void (async () => {
      const truth = meta.finalOutcome;
      const majority = votes.you === truth;
      const split = `${meta.votesYes} to ${meta.votesNo}`;
      let share = 0;
      if (majority) {
        share = jurorShare(meta).toNumber() / 1e6;
        if (!votes.claimed) {
          try {
            const sig = await p.send(
              await buildClaimJurorReward(p.connection, meta, me),
            );
            push(
              <>
                You claimed your juror share: <b>+{money(share)} mUSDC</b>.
              </>,
              { you: true, sig },
            );
          } catch (e) {
            setError(`Couldn’t claim your share yet: ${describeError(e)}`);
          }
        }
      } else {
        push("You voted with the minority: nothing this time.", { you: true });
      }
      await sleep(900);
      p.finish(
        majority
          ? { t: `+${money(share)} mUSDC`, tone: "yes" }
          : { t: "Minority: 0 mUSDC", tone: "no" },
        [
          "You proved you’re a unique human with **World ID**.",
          `You voted **${up(votes.you!)}**. The jury ruled **${up(truth)}**, ${split}.`,
          majority
            ? `You were in the majority: **+${money(share)} mUSDC**.`
            : "You were in the minority: **0 mUSDC**.",
        ],
        majority
          ? `You voted with the majority: +${money(share)} mUSDC.`
          : "You voted with the minority: nothing this time.",
      );
    })();
  }, [meta, votes, me, p, push]);

  const vote = async (side: Side) => {
    if (!meta) return;
    setBusy(true);
    setError(null);
    try {
      const sig = await p.send(await buildVote(p.connection, meta, me, side));
      push(
        <>
          You voted {up(side)}:{" "}
          {side === "yes" ? "Verdict was live" : "it wasn’t"}.
        </>,
        { you: true, sig },
      );
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const missed =
    !!meta && meta.status === "resolved" && votes.you === null && !p.result;
  const disputed =
    !!meta &&
    meta.disputed &&
    (meta.status === "disputed" || meta.status === "resolved");
  const truth = meta?.finalOutcome;

  let live: ReactNode;
  let action: ReactNode;
  const badge = (
    <div className="dp-wid is-ok">
      {WID_OK_ICON}
      <div>
        <strong>Verified human · one juror seat</strong>
        <span>
          World ID, simulated in the demo. Registered before this market closed.
        </span>
      </div>
    </div>
  );
  if (!meta) {
    live = p.juryMarket
      ? "Loading your case…"
      : "Opening a case you can judge…";
    action = (
      <>
        {badge}
        <button className="btn btn-primary btn-block btn-lg" disabled>
          Loading…
        </button>
      </>
    );
  } else if (missed) {
    live =
      "The vote closed before you voted. Get a fresh case: it opens in about 5 minutes.";
    action = (
      <button
        className="btn btn-primary btn-block btn-lg"
        onClick={() => {
          setMeta(null);
          finished.current = false;
          void ask();
        }}
      >
        Get a new case
      </button>
    );
  } else if (meta.status === "open" && p.now < meta.endTs) {
    live = (
      <>
        This market is still trading. It closes in{" "}
        <b>{clock(meta.endTs - p.now)}</b>; then Robot Dana proposes an answer
        and Robot Eli contests it.
      </>
    );
    action = (
      <>
        {badge}
        <button className="btn btn-primary btn-block btn-lg" disabled>
          Dispute in {clock(meta.endTs - p.now)}
        </button>
        <button className="dp-cancel dp-meanwhile" onClick={p.onExit}>
          Try another role meanwhile
        </button>
      </>
    );
  } else if (meta.status === "open" || meta.status === "proposed") {
    live =
      meta.status === "open"
        ? "Trading closed. Robot Dana is proposing an answer…"
        : "Robot Eli is contesting Dana’s answer…";
    action = (
      <>
        {badge}
        <button className="btn btn-primary btn-block btn-lg" disabled>
          Waiting for the dispute…
        </button>
      </>
    );
  } else if (meta.status === "disputed" && votes.you === null) {
    live =
      p.now < meta.disputeEndTs ? (
        <>
          Read both claims, then vote for what really happened.{" "}
          <b>{clock(meta.disputeEndTs - p.now)}</b> left.
        </>
      ) : (
        "Voting closed."
      );
    action = (
      <>
        {badge}
        <div className="dp-vote">
          <button
            className="btn btn-lg btn-yes"
            onClick={() => vote("yes")}
            disabled={busy || p.now >= meta.disputeEndTs}
          >
            YES · it was live
          </button>
          <button
            className="btn btn-lg btn-no"
            onClick={() => vote("no")}
            disabled={busy || p.now >= meta.disputeEndTs}
          >
            NO · it wasn’t
          </button>
        </div>
      </>
    );
  } else {
    live =
      meta.status === "disputed" ? (
        p.now < meta.disputeEndTs ? (
          <>
            Your vote is in. Ruling in <b>{clock(meta.disputeEndTs - p.now)}</b>
            , when the vote closes.
          </>
        ) : (
          "Voting closed. A robot is settling the market…"
        )
      ) : (
        "Settled. Paying the jurors…"
      );
    action = (
      <>
        {badge}
        <button className="btn btn-primary btn-block btn-lg" disabled>
          Waiting for the ruling…
        </button>
      </>
    );
  }

  // the bond is set when the answer is proposed; until then show the minimum (10 mUSDC)
  const bond =
    meta && !meta.bondAmount.isZero() ? meta.bondAmount.toNumber() / 1e6 : 10;
  return (
    <RoleFrame
      role={3}
      tone="ink"
      label="Juror"
      status={statusLabel(meta, p.now)}
      question={JURY_CASE.question}
      yes={Math.round(JURY_CASE.priceBps / 100)}
      body={
        disputed ? (
          <div className="dp-case">
            <div className="dp-claims">
              <div className="is-no">
                <span>Robot Dana says NO</span>
                <p>“Verdict wasn’t on devnet before Dec 5.”</p>
              </div>
              <div className="is-yes">
                <span>Robot Eli says YES</span>
                <p>“It was deployed on Dec 2. The explorer shows it.”</p>
              </div>
            </div>
            <a
              className="dp-evidence"
              href="https://explorer.solana.com/address/9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po?cluster=devnet"
              target="_blank"
              rel="noreferrer"
            >
              Check the program on the explorer <span aria-hidden>↗</span>
            </a>
            {(votes.you || meta?.status === "resolved") && (
              <Tally
                title="Jury vote"
                rows={[
                  { who: "You", vote: votes.you },
                  { who: "Robot juror Kai", vote: votes.kai },
                  { who: "Robot juror Lou", vote: votes.lou },
                ]}
              />
            )}
            {meta?.status === "resolved" && truth && (
              <div className="dp-ruling">
                <p>
                  Ruling: <b className={`is-${truth}`}>{up(truth)}</b>,{" "}
                  {meta.votesYes} to {meta.votesNo}.{" "}
                  {truth === "yes" ? "Eli" : "Dana"} was right.
                </p>
                <dl>
                  <div>
                    <dt>{truth === "yes" ? "Eli, right" : "Dana, right"}</dt>
                    <dd className="is-yes">
                      +{money(bond / 2 + meta.bounty.toNumber() / 1e6)} (half
                      the other bond + bounty)
                    </dd>
                  </div>
                  <div>
                    <dt>{truth === "yes" ? "Dana, wrong" : "Eli, wrong"}</dt>
                    <dd className="is-no">−{money(bond)} bond</dd>
                  </div>
                  <div>
                    <dt>You</dt>
                    <dd className={votes.you === truth ? "is-yes" : "is-no"}>
                      {votes.you === truth
                        ? `+${money(jurorShare(meta).toNumber() / 1e6)} (majority)`
                        : "0 (minority)"}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
        ) : null
      }
      feed={feed}
      title="Judge a dispute"
      lead={
        <>
          Verified humans judge disputes, <b>one seat per person</b>. You
          registered with World ID when you started.
        </>
      }
      facts={[
        ["1 seat", "per human, via World ID", "ink"],
        ["Early", "register before close", "ink"],
        [`+${money(bond / 2 / 3)} mUSDC`, "with a 3-juror majority", "yes"],
      ]}
      live={live}
      error={error}
      action={action}
      result={p.result}
      next="The market settled. Your World ID seat stays yours for the next case."
      onExit={p.onExit}
      exitLabel={p.exitLabel}
      marketLink={p.juryMarket}
    />
  );
}
