"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  PublicKey,
  type Keypair,
  type Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import { useConnection } from "@solana/wallet-adapter-react";
import { useNow } from "@/hooks/useClock";
import { useStartDemo } from "@/components/Providers";
import { OddsTerrain } from "@/components/demo/OddsTerrain";
import {
  ChallengerRole,
  CreatorRole,
  JurorRole,
  TraderRole,
  type RoleProps,
} from "@/components/demo/roles";
import {
  clock,
  emptySession,
  loadSession,
  money,
  musdcBalance,
  post,
  saveSession,
  sleep,
  type DemoSession,
  type Tag,
} from "@/components/demo/demoApi";
import { personaKeypair, setActivePersonaId } from "@/lib/demo/personas";
import { fundWallet, lowSolLamports, registerDemoJuror } from "@/lib/demo/onboard";
import { jurorPda } from "@/lib/pda";
import { explorerAccount } from "@/lib/constants";
import { describeError } from "@/lib/errors";
import { sendIxs } from "@/lib/tx";
import { fetchMetaByPmMarket } from "@/lib/verdict";

type Stage = "loading" | "intro" | "setup" | "roles" | "tour" | "end";

const ROLES = [
  {
    label: "Creator",
    verb: "Launch a market",
    pay: "Your question, your rules",
    does: [
      "Ask a real-life yes/no question",
      "Set the odds, liquidity and bounty",
      "Watch robots trade on it",
    ],
  },
  {
    label: "Trader",
    verb: "Buy YES or NO",
    pay: "1 mUSDC per winning share",
    does: [
      "Pick YES or NO",
      "The price is the crowd’s odds",
      "Winners get 1 mUSDC a share",
    ],
  },
  {
    label: "Challenger",
    verb: "Catch a wrong answer",
    pay: "+9 mUSDC if you’re right",
    does: [
      "Spot a wrong answer",
      "Stake a 10 mUSDC bond",
      "A jury decides who’s right",
    ],
  },
  {
    label: "Juror",
    verb: "Vote on a dispute",
    pay: "+1.67 mUSDC in the majority",
    does: [
      "Verified human with World ID",
      "One person, one seat",
      "Vote, and earn with the majority",
    ],
  },
] as const;

const ICON = [
  <path key="c" d="M5 5h18v18H5zM14 9.5v9M9.5 14h9" />,
  <path key="t" d="M4 20l6-6 4 4 9-9M17 9h6v6" />,
  <path key="ch" d="M8 24V4M8 5h13l-3.5 5 3.5 5H8" />,
  <path key="j" d="M14 4v19M8 23h12M5 9h18M5 9l-3 7h6zM23 9l-3 7h6z" />,
];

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

const SETUP = [
  { k: "wallet", label: "Test wallet", note: "Created in this browser" },
  { k: "money", label: "Test money", note: "Devnet SOL and test mUSDC" },
  {
    k: "wid",
    label: "World ID",
    note: "Proving you’re human (simulated in the demo)",
  },
  {
    k: "case",
    label: "Your jury case",
    note: "A robot opens a market you can judge",
  },
] as const;
type StepState = "todo" | "busy" | "done" | "error";

/** "**bold**" → <b>bold</b> */
function rich(s: string): ReactNode {
  return s
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, i) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <b key={i}>{part.slice(2, -2)}</b>
      ) : (
        <span key={i}>{part}</span>
      ),
    );
}

const PITCH = [
  {
    t: "Bet on real life",
    d: "Anyone opens a yes/no market on any event, not only prices.",
  },
  {
    t: "Someone reports the answer",
    d: "They stake a bond on it. Anyone who knows better can contest.",
  },
  {
    t: "Verified humans decide",
    d: "A jury of World ID humans votes. Whoever lied loses the bond.",
  },
];

export default function DemoPage() {
  const { connection } = useConnection();
  const now = useNow();
  const startDemo = useStartDemo();
  const [kp, setKp] = useState<Keypair | null>(null);
  const [session, setSession] = useState<DemoSession>(emptySession);
  const [stage, setStage] = useState<Stage>("loading");
  const [n, setN] = useState(0);
  const [visit, setVisit] = useState(0);
  const [results, setResults] = useState<(string | null)[]>([
    null,
    null,
    null,
    null,
  ]);
  const [recapOpen, setRecapOpen] = useState(false);
  /** The role just finished was the last of the four still untried: only then does it lead to the end screen. */
  const [lastOfFour, setLastOfFour] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [steps, setSteps] = useState<StepState[]>([
    "todo",
    "todo",
    "todo",
    "todo",
  ]);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [juryEnd, setJuryEnd] = useState<number | null>(null);
  const recapRef = useRef<HTMLDialogElement>(null);
  const pitchRef = useRef<HTMLDialogElement>(null);
  const [pitchOpen, setPitchOpen] = useState(false);

  const update = useCallback((f: (s: DemoSession) => DemoSession) => {
    setSession((s) => {
      const next = f(s);
      saveSession(next);
      return next;
    });
  }, []);

  // a returning visitor (wallet registered as a juror) goes straight to the roles
  useEffect(() => {
    const k = personaKeypair("you");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setKp(k);
    setSession(loadSession());
    let off = false;
    // devnet can be slow: never leave the visitor in front of a disabled button
    const fallback = setTimeout(
      () => !off && setStage((st) => (st === "loading" ? "intro" : st)),
      8000,
    );
    connection
      .getAccountInfo(jurorPda(k.publicKey))
      .then((info) => {
        if (off) return;
        // only ever moves the visitor out of the first screens, never out of a role
        if (info) {
          setActivePersonaId("you");
          startDemo();
          setSteps(["done", "done", "done", "done"]);
          setStage((st) => (st === "loading" || st === "intro" ? "roles" : st));
        } else setStage((st) => (st === "loading" ? "intro" : st));
      })
      .catch(() => !off && setStage((st) => (st === "loading" ? "intro" : st)));
    return () => {
      off = true;
      clearTimeout(fallback);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection]);

  // the test account's balance
  useEffect(() => {
    if (!kp || stage === "intro" || stage === "loading") return;
    let off = false;
    const read = () =>
      musdcBalance(connection, kp.publicKey).then((b) => !off && setBalance(b));
    void read();
    const t = setInterval(read, 6000);
    return () => {
      off = true;
      clearInterval(t);
    };
  }, [kp, connection, stage, n]);

  // when the jury case opens to a dispute (shown on the Juror card)
  useEffect(() => {
    if (!session.juryMarket || stage !== "roles") return;
    let off = false;
    fetchMetaByPmMarket(connection, new PublicKey(session.juryMarket))
      .then((m) => !off && m && setJuryEnd(m.endTs))
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [session.juryMarket, stage, connection]);

  const openJuryCase = useCallback(
    async (k: Keypair) => {
      setSteps((s) => s.map((x, i) => (i === 3 ? "busy" : x)));
      try {
        const r = await post<{ market: string }>("/api/demo/case", {
          kind: "jury",
          wallet: k.publicKey.toBase58(),
        });
        update((s) => ({ ...s, juryMarket: r.market }));
        setSteps((s) => s.map((x, i) => (i === 3 ? "done" : x)));
      } catch {
        // not blocking: the Juror role asks again when you open it
        setSteps((s) => s.map((x, i) => (i === 3 ? "error" : x)));
      }
    },
    [update],
  );

  const setup = async () => {
    if (!kp) return;
    setStage("setup");
    setSetupError(null);
    setActivePersonaId("you");
    startDemo();
    const mark = (i: number, st: StepState) =>
      setSteps((s) => s.map((x, j) => (j === i ? st : x)));
    let at = 0;
    try {
      mark(0, "done");
      await sleep(500);
      at = 1;
      mark(1, "busy");
      const addr = kp.publicKey.toBase58();
      const enough = async () =>
        (await connection.getBalance(kp.publicKey)) >= 50_000_000 &&
        (await musdcBalance(connection, kp.publicKey)) >= 100;
      if (!(await enough())) {
        const r = await fundWallet(addr, "you");
        if (!r.ok)
          throw new Error(
            r.error ?? "The demo couldn’t fund your test wallet.",
          );
        // A refusal (faucet limits, empty reserve): say why now instead of waiting a minute.
        if (r.musdc?.requested && r.musdc.ok === false)
          throw new Error(
            r.musdc.note ?? "The test money ran out for now. Try again later.",
          );
        if (
          !r.sol?.sent &&
          r.sol?.note &&
          (await connection.getBalance(kp.publicKey)) < 50_000_000
        )
          throw new Error(r.sol.note);
        let ok = false;
        for (let i = 0; i < 30 && !ok; i++) {
          await sleep(2000);
          ok = await enough();
        }
        if (!ok)
          throw new Error(
            "The test money is taking a while to arrive. Try again in a minute.",
          );
      }
      mark(1, "done");
      at = 2;
      mark(2, "busy");
      await registerDemoJuror(connection, kp);
      mark(2, "done");
      void openJuryCase(kp);
      await sleep(900);
      setStage("roles");
    } catch (e) {
      mark(at, "error");
      setSetupError(describeError(e));
    }
  };

  const signer = useCallback(
    (k: Keypair) => ({
      publicKey: k.publicKey,
      signTransaction: async <T extends Transaction>(tx: T) => {
        tx.partialSign(k);
        return tx;
      },
    }),
    [],
  );

  const send = useCallback(
    async (ixs: TransactionInstruction[]) => {
      if (!kp) throw new Error("No test wallet.");
      // opening a market costs ~0.05 SOL of rent: top the test wallet up before it runs dry
      const low = async () => (await connection.getBalance(kp.publicKey)) < lowSolLamports("you");
      if (await low()) {
        const r = await fundWallet(kp.publicKey.toBase58(), "you");
        for (let i = 0; r.ok && i < 15 && (await low()); i++) await sleep(2000);
      }
      const sig = await sendIxs(connection, signer(kp), ixs);
      update((s) => ({ ...s, sigs: [...s.sigs, sig].slice(-40) }));
      return sig;
    },
    [kp, connection, signer, update],
  );

  const finish = useCallback(
    (tag: Tag, recap: string[], result: string) => {
      setLastOfFour(
        !session.done.every(Boolean) &&
          session.done.every((d, i) => d || i === n),
      );
      update((s) => ({
        ...s,
        done: s.done.map((d, i) => (i === n ? true : d)),
        tags: s.tags.map((t, i) => (i === n ? tag : t)),
        recaps: s.recaps.map((r, i) => (i === n ? recap : r)),
      }));
      setResults((r) => r.map((x, i) => (i === n ? result : x)));
      // leave time to read the market card before the recap opens over it
      setTimeout(() => setRecapOpen(true), 4500);
    },
    [n, update, session.done],
  );

  // on each visit, as soon as the first screen shows (start or roles), a big window says what Verdict is
  const pitched = useRef(false);
  const [pitchFirst, setPitchFirst] = useState(false);
  useEffect(() => {
    if ((stage !== "roles" && stage !== "intro") || pitched.current) return;
    pitched.current = true;
    setPitchFirst(stage === "intro");
    setPitchOpen(true);
  }, [stage]);
  useEffect(() => {
    const d = pitchRef.current;
    if (!d) return;
    if (pitchOpen && !d.open) d.showModal();
    if (!pitchOpen && d.open) d.close();
  }, [pitchOpen]);
  const closePitch = () => setPitchOpen(false);

  // the end-of-role recap opens as a window over the finished market
  useEffect(() => {
    const d = recapRef.current;
    if (!d) return;
    const show = recapOpen && stage === "tour";
    if (show && !d.open) d.showModal();
    if (!show && d.open) d.close();
  }, [recapOpen, stage]);

  const tried = session.done.filter(Boolean).length;
  // A role leads to the end screen only when it completes the set for the first time; replaying a
  // role (the session remembers roles done on earlier visits) goes back to the roles.
  const toRoles = () => {
    setRecapOpen(false);
    setStage("roles");
    window.scrollTo({ top: 0 });
  };
  const exit = () => {
    setRecapOpen(false);
    setStage(lastOfFour ? "end" : "roles");
    window.scrollTo({ top: 0 });
  };
  const exitLabel = lastOfFour ? "See what you did →" : "Try another role →";

  const open = (i: number) => {
    setLastOfFour(false);
    setN(i);
    setResults((r) => r.map((x, j) => (j === i ? null : x)));
    setVisit((v) => v + 1);
    setStage("tour");
    window.scrollTo({ top: 0 });
  };

  const again = () => {
    update((s) => ({ ...emptySession(), juryMarket: undefined, sigs: s.sigs }));
    setResults([null, null, null, null]);
    setStage("roles");
  };

  const roleProps: RoleProps | null = kp
    ? {
        connection,
        wallet: kp,
        now,
        send,
        finish,
        result: results[n],
        onExit: exit,
        exitLabel,
        juryMarket: session.juryMarket ?? null,
        setJuryMarket: (m) => update((s) => ({ ...s, juryMarket: m })),
      }
    : null;

  // after trading closes, the robots still need ~20 s to propose and challenge
  const juryReady = juryEnd ? juryEnd + 20 : null;
  const juryCard =
    session.juryMarket && juryReady
      ? now < juryReady
        ? `Dispute opens in ${clock(juryReady - now)}`
        : "Your case is ready"
      : null;

  return (
    <div className="dp">
      {(stage === "loading" || stage === "intro" || stage === "setup") && (
        <section className="wrap dp-roles dp-intro dp-banded">
          <OddsTerrain />
          <h1 className="page-title">Try Verdict in your browser</h1>
          <p className="dp-roles-sub">
            Play each role of a prediction market that settles honestly: create,
            trade, catch a lie, judge it. Every step is a real transaction on
            Solana devnet, with test money. Robots play everyone else.
          </p>
          <ol className="dp-build dp-steps" aria-label="Getting ready">
            {SETUP.map((s, i) => (
              <li
                key={s.k}
                className={
                  steps[i] === "done"
                    ? "on"
                    : steps[i] === "todo"
                      ? ""
                      : `is-${steps[i]}`
                }
                style={{ "--i": i } as CSSProperties}
              >
                <span className="dp-build-n">
                  {steps[i] === "done"
                    ? CHECK
                    : steps[i] === "error"
                      ? "!"
                      : i + 1}
                </span>
                <strong>{s.label}</strong>
                <span
                  role={steps[i] === "error" && setupError ? "alert" : undefined}
                >
                  {steps[i] === "error" && setupError
                    ? setupError
                    : steps[i] === "busy"
                    ? i === 1
                      ? "Sending devnet SOL and test mUSDC…"
                      : i === 2
                        ? "Verifying you’re a unique human…"
                        : i === 3
                          ? "Opening a market you can judge…"
                          : s.note
                    : i === 2 && steps[i] === "done"
                      ? "Verified human · one juror seat"
                      : s.note}
                </span>
              </li>
            ))}
          </ol>
          <div className="hero-actions">
            <button
              className="btn btn-primary btn-lg"
              onClick={setup}
              disabled={stage !== "intro" && !setupError}
            >
              {stage === "loading"
                ? "Connecting to devnet…"
                : stage === "setup" && !setupError
                  ? "Getting ready…"
                  : setupError
                    ? "Try again"
                    : "Start"}{" "}
              <span className="btn-arrow" aria-hidden="true">
                →
              </span>
            </button>
          </div>
          <p className="hero-note">
            No wallet needed: the test wallet lives in this browser. World ID is
            simulated in the demo; the live app verifies with the real World ID.
          </p>
        </section>
      )}

      {stage === "roles" && (
        <section className="wrap dp-roles dp-banded">
          <OddsTerrain />
          <h1 className="page-title">Try Verdict as…</h1>
          <p className="dp-roles-sub">
            Pick a role. Each is a real devnet transaction with test money;
            robots play everyone else.
          </p>
          <p className="dp-roles-bal">
            Your test account ·{" "}
            <b>{balance === null ? "…" : `${money(balance)} mUSDC`}</b>
          </p>
          <ul className="dp-roles-grid">
            {ROLES.map((x, i) => {
              const tag = session.tags[i];
              return (
                <li
                  key={x.label}
                  className={session.done[i] ? "is-done" : undefined}
                  style={
                    {
                      "--i": i,
                      "--c": [
                        "var(--text)",
                        "var(--yes)",
                        "var(--no)",
                        "var(--text)",
                      ][i],
                    } as CSSProperties
                  }
                >
                  <button type="button" onClick={() => open(i)}>
                    <svg
                      className="dp-role-icon"
                      viewBox="0 0 28 28"
                      aria-hidden
                    >
                      {ICON[i]}
                    </svg>
                    <strong>{x.label}</strong>
                    <span className="dp-role-verb">{x.verb}</span>
                    <ul className="dp-role-does">
                      {x.does.map((d) => (
                        <li
                          key={d}
                          className={
                            d.includes("World ID") ? "is-wid" : undefined
                          }
                        >
                          {d}
                        </li>
                      ))}
                    </ul>
                    <span
                      className={`dp-role-pay is-${tag?.tone ?? (i === 0 ? "ink" : "yes")}`}
                    >
                      {tag?.t ?? x.pay}
                    </span>
                    {i === 3 && juryCard && !session.done[3] && (
                      <span className="dp-role-when">{juryCard}</span>
                    )}
                    <span className="dp-role-go">
                      {session.done[i] ? (
                        <>{CHECK} Done · try again</>
                      ) : (
                        "Try it"
                      )}{" "}
                      <span aria-hidden>→</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {tried > 0 && (
            <button
              className={`btn btn-lg ${tried === 4 ? "btn-primary" : "btn-quiet"}`}
              onClick={() => {
                setStage("end");
                window.scrollTo({ top: 0 });
              }}
            >
              See what you did{" "}
              <span className="btn-arrow" aria-hidden="true">
                →
              </span>
            </button>
          )}
        </section>
      )}

      {stage === "tour" && roleProps && (
        <section className="wrap dp-stage dp-banded">
          <OddsTerrain />
          <div className="dp-rolebar">
            <button type="button" className="dp-back" onClick={toRoles}>
              <span aria-hidden>←</span> All roles
            </button>
            <p>
              You’re the <b>{ROLES[n].label}</b>
              <span> · {ROLES[n].verb}</span>
            </p>
            <span className="dp-rolebar-count">
              {tried} of 4 roles tried
              {balance !== null && <> · {money(balance)} mUSDC</>}
            </span>
          </div>
          {n === 0 && <CreatorRole key={visit} {...roleProps} />}
          {n === 1 && <TraderRole key={visit} {...roleProps} />}
          {n === 2 && <ChallengerRole key={visit} {...roleProps} />}
          {n === 3 && <JurorRole key={visit} {...roleProps} />}
        </section>
      )}

      {stage === "end" && kp && (
        <section className="wrap dp-end">
          <p className="dp-kicker">What you did</p>
          <h1 className="page-title">
            {tried === 4
              ? "You played every side of a market that settles honestly."
              : `You tried ${tried} of the 4 roles.`}
          </h1>
          <ol className="dp-end-roles">
            {ROLES.map((x, i) =>
              session.done[i] ? (
                <li key={x.label} style={{ "--i": i } as CSSProperties}>
                  <span className="dp-end-role">{x.label}</span>
                  <strong className={`is-${session.tags[i]?.tone ?? "ink"}`}>
                    {session.tags[i]?.t}
                  </strong>
                  <p>{rich(session.recaps[i]?.[i === 0 ? 0 : 2] ?? "")}</p>
                </li>
              ) : (
                <li
                  key={x.label}
                  className="is-skipped"
                  style={{ "--i": i } as CSSProperties}
                >
                  <span className="dp-end-role">{x.label}</span>
                  <strong>Not tried yet</strong>
                  <button type="button" className="dp-cancel" onClick={() => open(i)}>
                    Try it <span aria-hidden>→</span>
                  </button>
                </li>
              ),
            )}
          </ol>
          <div className="dp-end-point">
            <p className="dp-kicker">The point</p>
            <p>
              A false answer cost its author the bond. Verified humans, not the
              market’s creator, decided what happened.
            </p>
          </div>
          <dl className="dp-end-meta">
            {balance !== null && (
              <div>
                <dt>Test account</dt>
                <dd>
                  <b>{money(balance)} mUSDC</b>
                  <span>
                    You started with 1,000. Liquidity stays in its market until
                    it settles.
                  </span>
                </dd>
              </div>
            )}
            <div>
              <dt>On devnet</dt>
              <dd>
                <b>{session.sigs.length} transactions</b>
                <span>
                  <a
                    href={explorerAccount(kp.publicKey.toBase58())}
                    target="_blank"
                    rel="noreferrer"
                  >
                    See them on the explorer ↗
                  </a>
                </span>
              </dd>
            </div>
          </dl>
          <div className="hero-actions">
            <Link href="/create" className="btn btn-primary btn-lg">
              Create your own market{" "}
              <span className="btn-arrow" aria-hidden="true">
                →
              </span>
            </Link>
            <button className="btn btn-quiet btn-lg" onClick={again}>
              Run it again
            </button>
          </div>
        </section>
      )}

      <dialog
        ref={pitchRef}
        className="dp-dialog dp-pitch"
        aria-labelledby="dp-pitch-title"
        onCancel={(e) => {
          e.preventDefault();
          closePitch();
        }}
      >
        <p className="dp-kicker">Verdict in 20 seconds</p>
        <h2 id="dp-pitch-title">
          Prediction markets on anything, settled honestly.
        </h2>
        <ol className="dp-pitch-steps">
          {PITCH.map((x, i) => (
            <li key={x.t} style={{ "--i": i } as CSSProperties}>
              <span className="dp-pitch-n">{i + 1}</span>
              <div>
                <strong>{x.t}</strong>
                <p>{x.d}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="dp-pitch-line">
          Pyth settles price questions. <b>Verdict settles everything else.</b>
        </p>
        <div className="dp-pitch-foot">
          <p>
            Now you play each side yourself:{" "}
            <b>Creator, Trader, Challenger, Juror.</b>
          </p>
          <button
            className="btn btn-primary btn-lg"
            onClick={() => {
              closePitch();
              // a first-time visitor goes straight on to getting the test wallet
              if (pitchFirst && stage === "intro") void setup();
            }}
            autoFocus
          >
            {pitchFirst ? "Start" : "Show me the roles"}{" "}
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </dialog>

      <dialog
        ref={recapRef}
        className="dp-dialog dp-recap-dialog"
        onCancel={(e) => (e.preventDefault(), setRecapOpen(false))}
      >
        <div className="dp-recap-head">
          <span className="dp-done-icon" aria-hidden>
            {CHECK}
          </span>
          <div>
            <p>{ROLES[n].label} role done</p>
            <strong className={`is-${session.tags[n]?.tone ?? "ink"}`}>
              {session.tags[n]?.t}
            </strong>
          </div>
        </div>
        <ol className="dp-sum-list" aria-label="What happened">
          {(session.recaps[n] ?? []).map((l, i) => (
            <li key={i} style={{ "--i": i } as CSSProperties}>
              {rich(l)}
            </li>
          ))}
        </ol>
        <div className="dp-dialog-actions">
          <button className="btn btn-primary btn-lg" onClick={exit}>
            {exitLabel}
          </button>
          <button className="dp-cancel" onClick={() => setRecapOpen(false)}>
            Stay on this market
          </button>
        </div>
      </dialog>
    </div>
  );
}
