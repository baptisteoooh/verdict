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
  DEMO_TAG,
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
/** Not verified yet: a ring around an iris, which pulses while World ID "scans". */
const WID_SCAN_ICON = (
  <svg viewBox="0 0 28 28" aria-hidden>
    <circle cx="14" cy="14" r="12" />
    <circle cx="14" cy="14" r="5" />
  </svg>
);

type WidState = "idle" | "scan" | "ok";

/** The juror's World ID seat: connect, a short (simulated) scan, then the verified badge. */
function WorldIdSeat({
  state,
  onConnect,
}: {
  state: WidState;
  onConnect: () => void;
}) {
  if (state === "ok")
    return (
      <div className="dp-wid is-ok" role="status">
        {WID_OK_ICON}
        <div>
          <strong>Verified human · one juror seat</strong>
          <span>
            World ID, simulated in the demo. Registered before this market
            closed.
          </span>
        </div>
      </div>
    );
  if (state === "scan")
    return (
      <div className="dp-wid is-scan" role="status">
        {WID_SCAN_ICON}
        <div>
          <strong>Verifying with World ID…</strong>
          <span>
            Proving you’re a unique human. In the real app, the World app on
            your phone does this.
          </span>
        </div>
      </div>
    );
  return (
    <button type="button" className="dp-wid dp-wid-btn" onClick={onConnect}>
      {WID_SCAN_ICON}
      <div>
        <strong>Connect World ID</strong>
        <span>Click to prove you’re human. One person, one seat.</span>
      </div>
      <span className="dp-wid-go">
        Connect <span aria-hidden>→</span>
      </span>
    </button>
  );
}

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

/** Real-life questions to start from: things no price feed can settle. */
const PRESETS = [
  {
    question: "Will it snow in Paris on Dec 25, 2026?",
    source: "Météo-France reports snowfall in Paris that day",
  },
  {
    question: "Will the Louvre get over 9 million visitors in 2026?",
    source: "the Louvre's official 2026 attendance figure",
  },
  {
    question: "Will my town open its new bike lane before March 2027?",
    source: "the town hall's announcement that the lane is open",
  },
] as const;

const DURATIONS = [
  { label: "1 day", secs: 24 * 3600 },
  { label: "7 days", secs: 7 * 24 * 3600 },
  { label: "30 days", secs: 30 * 24 * 3600 },
] as const;

const BUILD = ["Question", "Pool", "Liquidity", "Bounty"] as const;

/** Pace of the creator role, so each step can be read before the next one lands. */
const STEP_MS = 1400;
const TRADE_MS = 2400;

export function CreatorRole(p: RoleProps) {
  const { feed, push } = useFeed();
  const [q, setQ] = useState<string>(CREATOR_CASE.question);
  const [source, setSource] = useState<string>(PRESETS[0].source);
  const [dur, setDur] = useState(1);
  const [odds, setOdds] = useState(Math.round(CREATOR_CASE.priceBps / 100));
  const [liq, setLiq] = useState(CREATOR_CASE.liquidity);
  const [bounty, setBounty] = useState(CREATOR_CASE.bounty);
  const [built, setBuilt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [market, setMarket] = useState<PublicKey | null>(null);
  const [yes, setYes] = useState<number | null>(null);
  const [live, setLive] = useState<ReactNode>(
    "Every setting of the bet is yours: change any of them, then launch.",
  );
  const tooLong = utf8Len(q.trim()) > 64;
  const badMoney =
    !Number.isFinite(liq) ||
    liq < 10 ||
    liq > 500 ||
    !Number.isFinite(bounty) ||
    bounty < 1 ||
    bounty > 50;
  const locked = busy || !!market;
  const closes = DURATIONS[dur].label;
  const rules = `${DEMO_TAG} YES if ${source.trim()}. Opened from the guided demo.`;
  const invalid =
    !q.trim() || tooLong || !source.trim() || badMoney || utf8Len(rules) > 280;

  const pick = (i: number) => {
    setQ(PRESETS[i].question);
    setSource(PRESETS[i].source);
  };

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
          endTs: p.now + DURATIONS[dur].secs,
          question: q.trim(),
          rules,
          initialPriceBps: odds * 100,
          fallback: "no",
        });
        const sig = await p.send(ixs);
        pm = pmMarket;
        setMarket(pmMarket);
        setBuilt(1);
        setLive(
          "Your question is on-chain. Verdict, not you, holds the right to settle it.",
        );
        await sleep(STEP_MS);
        setBuilt(2);
        setLive(
          <>
            pm-AMM opened a trading pool at <b>{odds}% YES</b>, the odds you
            set.
          </>,
        );
        push(
          `You opened the market: question on-chain, pm-AMM pool at ${odds}% YES.`,
          {
            you: true,
            sig,
          },
        );
        await sleep(STEP_MS);
      }
      if (built < 4) {
        setLive(
          `Adding ${liq} mUSDC of liquidity and a ${bounty} mUSDC bounty…`,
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
          new BN(liq * 1e6),
        );
        const fund = await buildFundBounty(
          p.connection,
          meta,
          p.wallet.publicKey,
          new BN(bounty * 1e6),
        );
        const sig2 = await p.send([...deposit, ...fund]);
        setBuilt(3);
        setLive(
          <>
            {liq} mUSDC of liquidity: now people can trade without waiting for
            each other.
          </>,
        );
        await sleep(STEP_MS);
        setBuilt(4);
        setYes(odds);
        setLive(
          <>
            A {bounty} mUSDC bounty waits for whoever reports the true answer.
          </>,
        );
        push(
          `You added ${liq} mUSDC of liquidity and a ${bounty} mUSDC bounty.`,
          { you: true, sig: sig2 },
        );
        await sleep(STEP_MS);
      }
      setLive(
        <>
          Your market is <b className="is-yes">live</b>. Robots are coming to
          trade on it…
        </>,
      );
      // give devnet a moment to show the new liquidity to the robots
      await sleep(2500);
      let last = odds;
      // The robots' trades are a bonus: if devnet trips them up, the market is still live.
      const { trades } = await post<{
        trades: {
          robot: RobotName;
          side: Side;
          amount: number;
          signature: string;
          yesAfter: number;
        }[];
      }>("/api/demo/trade", { market: pm.toBase58() }).catch(() => ({
        trades: [],
      }));
      if (!trades.length)
        push(
          "The robots couldn’t trade on it this time (devnet was busy). Your market is live anyway.",
        );
      for (const t of trades) {
        await sleep(TRADE_MS);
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
      await sleep(TRADE_MS);
      setLive(
        "Each trade moved the price, and part of every fee grows the bounty.",
      );
      await sleep(STEP_MS);
      p.finish(
        { t: "Market launched", tone: "ink" },
        [
          `You put in **${liq + bounty} mUSDC**: ${liq} of liquidity so people can trade, and a ${bounty} mUSDC bounty for whoever settles it right.`,
          trades.length
            ? `You set the opening odds at **${odds}%**; robots traded: YES went **${odds}% → ${last}%**.`
            : `You set the opening odds at **${odds}%**.`,
          `Trading closes in **${closes}**; then only Verdict can settle it. Demo markets stay out of the public list.`,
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

  const step = busy && built < 4 ? built : -1;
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
          {!market && (
            <div
              className="dp-presets"
              role="group"
              aria-label="Start from an example"
            >
              <span>Start from</span>
              {PRESETS.map((x, i) => (
                <button
                  key={x.question}
                  type="button"
                  className={q === x.question ? "is-on" : undefined}
                  onClick={() => pick(i)}
                  disabled={locked}
                >
                  {["Snow at Christmas", "Louvre visitors", "A bike lane"][i]}
                </button>
              ))}
            </div>
          )}
          <div className="dp-form">
            <label className="dp-qedit is-wide">
              <span>Question</span>
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                disabled={locked}
                maxLength={80}
                aria-invalid={tooLong}
              />
              {tooLong && <small>Keep it under 64 characters.</small>}
            </label>
            <label className="dp-qedit is-wide">
              <span>YES if…</span>
              <input
                value={source}
                onChange={(e) => setSource(e.target.value)}
                disabled={locked}
                maxLength={140}
              />
            </label>
            <label className="dp-qedit">
              <span>Trading closes in</span>
              <select
                value={dur}
                onChange={(e) => setDur(Number(e.target.value))}
                disabled={locked}
              >
                {DURATIONS.map((d, i) => (
                  <option key={d.label} value={i}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="dp-qedit">
              <span>
                Opening odds · <b>{odds}% YES</b>
              </span>
              <input
                type="range"
                min={5}
                max={95}
                step={5}
                value={odds}
                onChange={(e) => setOdds(Number(e.target.value))}
                disabled={locked}
              />
            </label>
            <label className="dp-qedit is-yes">
              <span>Liquidity (mUSDC)</span>
              <input
                type="number"
                min={10}
                max={500}
                step={10}
                value={liq}
                onChange={(e) => setLiq(Number(e.target.value))}
                disabled={locked}
              />
            </label>
            <label className="dp-qedit is-no">
              <span>Bounty (mUSDC)</span>
              <input
                type="number"
                min={1}
                max={50}
                step={1}
                value={bounty}
                onChange={(e) => setBounty(Number(e.target.value))}
                disabled={locked}
              />
            </label>
            {badMoney && (
              <small className="dp-form-err">
                Liquidity: 10 to 500 mUSDC. Bounty: 1 to 50 mUSDC.
              </small>
            )}
          </div>
        </>
      }
      body={
        <>
          {(busy || built > 0) && (
            <ol className="dp-build" aria-label="Launching">
              {BUILD.map((k, i) => (
                <li
                  key={k}
                  className={i < built ? "on" : i === step ? "is-busy" : ""}
                  style={{ "--i": i } as CSSProperties}
                >
                  <span className="dp-build-n">
                    {i < built ? CHECK : i + 1}
                  </span>
                  <strong>{k}</strong>
                  <span>
                    {
                      [
                        "Written on-chain",
                        `pm-AMM opened at ${odds}%`,
                        `${liq} mUSDC added`,
                        `${bounty} mUSDC funded`,
                      ][i]
                    }
                  </span>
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
          Ask a yes/no question about real life, say what counts as YES, and set
          the odds and money. <b>Only Verdict</b> can settle it, not even you.
        </>
      }
      facts={[
        [closes, "until trading closes", "ink"],
        [`${liq} mUSDC`, "liquidity, so people can trade", "yes"],
        [`${bounty} mUSDC`, "bounty for whoever settles it right", "no"],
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
      next={`Trading closes in ${closes}. Then someone proposes the answer: try Challenger and Juror to see what happens next.`}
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
          await sleep(2400);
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
      await sleep(2400);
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
      body={
        !p.result && (
          <div className="dp-vote dp-vote-card">
            <button
              className="btn btn-lg btn-yes"
              onClick={() => buy("yes")}
              disabled={!pm || !!busy}
            >
              {busy === "yes" ? "Buying…" : `Buy YES with ${STAKE} mUSDC`}
              <small>{yesNow}¢ a share</small>
            </button>
            <button
              className="btn btn-lg btn-no"
              onClick={() => buy("no")}
              disabled={!pm || !!busy}
            >
              {busy === "no" ? "Buying…" : `Buy NO with ${STAKE} mUSDC`}
              <small>{100 - yesNow}¢ a share</small>
            </button>
          </div>
        )
      }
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
        <p className="dp-hint">
          {busy
            ? "Your order is confirming on devnet…"
            : "Pick YES or NO on the market card."}
        </p>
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

  // where the case stands: 0 trading, 1 Dana's answer, 2 your move, 3 jury, 4 ruling
  const pathAt = !meta
    ? 0
    : meta.status === "proposed"
      ? 2
      : meta.status === "disputed" && p.now < meta.disputeEndTs
        ? 3
        : meta.status === "disputed" || meta.status === "resolved"
          ? meta.status === "resolved" && mine
            ? 5
            : 4
          : 1;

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
        Dana says Notre-Dame stayed closed in 2024.{" "}
        <b className="is-no">False:</b> it reopened on Dec 8, 2024. If nobody
        contests in time, her answer becomes final and NO holders get paid.
        <span className="dp-countdown">
          Time left to contest <b>{clock(deadline - p.now)}</b>
        </span>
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
            Your bond is in. Two robot jurors, verified humans in the real app,
            are reading both sides and voting. Ruling in{" "}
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
        <div className="dp-case">
          <ol className="dp-path" aria-label="Where this case stands">
            {[
              "Trading closed",
              "Dana answers NO",
              "You contest",
              "Jury votes",
              "Ruling",
            ].map((k, i) => (
              <li
                key={k}
                className={
                  i < pathAt ? "done" : i === pathAt ? "now" : undefined
                }
                aria-current={i === pathAt ? "step" : undefined}
              >
                <span>{i < pathAt ? CHECK : i + 1}</span>
                {k}
              </li>
            ))}
          </ol>
          {meta && (
            <div className="dp-claims">
              <div className="is-no">
                <span>Robot Dana answered NO</span>
                <p>“It was still closed for restoration all of 2024.”</p>
              </div>
              <div className="is-yes">
                <span>What really happened</span>
                <p>
                  Notre-Dame reopened to the public on Dec 8, 2024, after the
                  2019 fire.
                </p>
              </div>
            </div>
          )}
          {meta && (
            <a
              className="dp-evidence"
              href="https://en.wikipedia.org/wiki/Notre-Dame_de_Paris"
              target="_blank"
              rel="noreferrer"
            >
              Check it yourself <span aria-hidden>↗</span>
            </a>
          )}
          {mine && (
            <Tally
              title="Jury vote"
              rows={[
                { who: "Robot juror Kai", vote: votes.kai },
                { who: "Robot juror Lou", vote: votes.lou },
              ]}
            />
          )}
        </div>
      }
      feed={feed}
      title="Contest a wrong answer"
      lead={
        <>
          Trading is over, so someone must report what happened. Robot Dana
          reported a <b>false answer</b> and staked a bond on it.{" "}
          <b>Stake the same bond</b> to send it to a jury: if you’re right, you
          win half her bond plus the bounty.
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

  const [wid, setWid] = useState<WidState>("idle");
  const connectWid = async () => {
    setWid("scan");
    await sleep(2600);
    setWid("ok");
    push("You connected World ID: a verified human, one juror seat.", {
      you: true,
    });
  };

  const vote = async (side: Side) => {
    if (!meta) return;
    setBusy(true);
    setError(null);
    try {
      const sig = await p.send(await buildVote(p.connection, meta, me, side));
      push(
        <>
          You voted {up(side)}:{" "}
          {side === "yes" ? "the ceremony was on the Seine" : "it wasn’t"}.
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
  const badge = <WorldIdSeat state={wid} onConnect={connectWid} />;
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
          {wid === "ok"
            ? "Read both claims, then vote for what really happened. "
            : "Only verified humans can vote: connect World ID first. "}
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
            disabled={busy || wid !== "ok" || p.now >= meta.disputeEndTs}
          >
            YES · on the Seine
          </button>
          <button
            className="btn btn-lg btn-no"
            onClick={() => vote("no")}
            disabled={busy || wid !== "ok" || p.now >= meta.disputeEndTs}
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

  // first things first: the visitor takes their seat by connecting World ID
  if (meta && !missed && meta.status !== "resolved" && wid !== "ok")
    live =
      wid === "scan" ? (
        "Checking with World ID that you’re a unique human…"
      ) : (
        <>
          <b>Step 1: take your juror seat.</b> Click <b>Connect World ID</b> below
          to prove you’re a unique human. Only verified humans can judge.
        </>
      );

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
                <p>“The ceremony was held inside the Stade de France.”</p>
              </div>
              <div className="is-yes">
                <span>Robot Eli says YES</span>
                <p>
                  “The athletes paraded on boats down the Seine on July 26,
                  2024.”
                </p>
              </div>
            </div>
            <a
              className="dp-evidence"
              href="https://en.wikipedia.org/wiki/2024_Summer_Olympics_opening_ceremony"
              target="_blank"
              rel="noreferrer"
            >
              Check the evidence <span aria-hidden>↗</span>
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
