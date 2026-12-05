"use client";
import { useCallback, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useTx } from "@/components/TxProvider";
import { usePoll } from "@/hooks/usePoll";
import { useNow } from "@/hooks/useClock";
import { useBalances, useConfig, useMarkets } from "@/hooks/useVerdict";
import { isListed } from "@/lib/listing";
import {
  buildClaimJurorReward,
  buildVote,
  fetchJuror,
  fetchVotesByJuror,
  isPosition,
  jurorShare,
  positionBlockMessage,
  type MetaView,
  type Side,
  type VoteView,
  decision,
} from "@/lib/verdict";
import { sendPartiallySigned } from "@/lib/tx";
import { phaseOf, sideLabel } from "@/lib/phase";
import { fmtDate, fmtUsdcExact } from "@/lib/format";
import { Countdown } from "@/components/ui";
import { JuryBench } from "@/components/jury/JuryBench";
import { describeError } from "@/lib/errors";
import type { RegisterResponse } from "@/components/jury/WorldIdButton";

const WorldIdButton = dynamic(() => import("@/components/jury/WorldIdButton").then((m) => m.WorldIdButton), {
  ssr: false,
  loading: () => <button className="btn btn-primary btn-lg btn-block" disabled>Loading World ID…</button>,
});

const voteKey = (meta: { toBase58(): string }, round: number) => `${meta.toBase58()}:${round}`;

interface Mode {
  mock: boolean;
  worldId: boolean;
  attester: string | null;
}

export default function JuryPage() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const { publicKey } = wallet;
  const { setVisible } = useWalletModal();
  const { run, runCustom, notify, busy } = useTx();
  const now = useNow();
  const { data: config } = useConfig();
  const { data: allMarkets, error: marketsError } = useMarkets(10_000);
  const markets = useMemo(() => allMarkets?.filter((m) => isListed(m.meta)), [allMarkets]);

  const { data: mode } = usePoll<Mode>(
    async () => (await fetch("/api/juror/mode", { cache: "no-store" })).json(),
    [],
    0,
  );
  const jurorFetcher = useCallback(
    () => (publicKey ? fetchJuror(connection, publicKey) : Promise.resolve(null)),
    [connection, publicKey],
  );
  const { data: juror, loading: jurorLoading, error: jurorError } = usePoll(jurorFetcher, [jurorFetcher], 15_000);
  const votesFetcher = useCallback(
    () => (publicKey ? fetchVotesByJuror(connection, publicKey) : Promise.resolve([] as VoteView[])),
    [connection, publicKey],
  );
  const { data: votes } = usePoll(votesFetcher, [votesFetcher], 15_000);

  const disputes = useMemo(
    () =>
      (markets ?? [])
        .map((m) => m.meta)
        .filter((m) => m.status === "disputed")
        .sort((a, b) => a.disputeEndTs - b.disputeEndTs),
    [markets],
  );
  const byPhase = (ps: string[]) =>
    (markets ?? []).map((m) => m.meta).filter((m) => ps.includes(phaseOf(m, now)));
  const challengeable = byPhase(["challenge"]);
  const needProposal = byPhase(["awaiting"]);
  const toSettle = byPhase(["finalizable", "extendable", "abortable", "fallback"]).filter((m) => m.status !== "disputed");
  const decided = (markets ?? [])
    .map((m) => m.meta)
    .filter((m) => m.status === "resolved" && m.disputed)
    .sort((a, b) => b.resolvedTs - a.resolvedTs)
    .slice(0, 5);
  const mints = useMemo(() => disputes.flatMap((d) => [d.yesMint, d.noMint]), [disputes]);
  const { data: balances } = useBalances(publicKey, mints, 10_000);

  const metaByAddr = useMemo(() => {
    const m = new Map<string, MetaView>();
    (allMarkets ?? []).forEach((r) => m.set(r.meta.address.toBase58(), r.meta));
    return m;
  }, [allMarkets]);
  // Votes are per dispute round: only a vote in the market's current round counts.
  const voteByRound = useMemo(() => {
    const m = new Map<string, VoteView>();
    (votes ?? []).forEach((v) => m.set(voteKey(v.marketMeta, v.round), v));
    return m;
  }, [votes]);

  const [registering, setRegistering] = useState(false);

  async function finishRegistration(r: RegisterResponse) {
    await runCustom(r.devMode ? "Register juror (demo mode: World ID verification simulated)" : "Register juror", () =>
      sendPartiallySigned(connection, wallet, r.tx, r.lastValidBlockHeight),
    );
  }

  async function registerMock() {
    if (!publicKey) return setVisible(true);
    setRegistering(true);
    try {
      const res = await fetch("/api/juror/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wallet: publicKey.toBase58(), mock: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Registration failed");
      await finishRegistration(data as RegisterResponse);
    } catch (e) {
      notify("error", "Registration failed", e instanceof Error ? e.message : String(e));
    } finally {
      setRegistering(false);
    }
  }

  const vote = (meta: MetaView, side: Side) =>
    publicKey && run(`Vote ${sideLabel(side)}`, () => buildVote(connection, meta, publicKey, side));
  const claim = (meta: MetaView) =>
    publicKey && run("Claim juror reward", () => buildClaimJurorReward(connection, meta, publicKey));

  const pastVotes = (votes ?? [])
    .map((v) => ({ v, meta: metaByAddr.get(v.marketMeta.toBase58()) }))
    .filter((x): x is { v: VoteView; meta: MetaView } => !!x.meta);

  const openCases = disputes.length + challengeable.length + needProposal.length + toSettle.length;

  return (
    <>
      <title>Jury room</title>
      <section className="jury-hero wash">
        <div className="wrap jury-hero-row">
          <div>
            <h1 className="jury-title">The jury room</h1>
            <p className="jury-lede">
              Verified humans settle what a market can’t: one person, one seat. Propose outcomes, catch wrong ones, vote
              on disputes, and get paid when you’re right.
            </p>
            <dl className="jury-stats">
              <div>
                <dt>Registered jurors</dt>
                <dd>{config ? config.jurorCount : "—"}</dd>
              </div>
              <div>
                <dt>Cases open now</dt>
                <dd>{markets ? openCases : "—"}</dd>
              </div>
              <div>
                <dt>Decided by a jury</dt>
                <dd>{markets ? (markets ?? []).filter((m) => m.meta.status === "resolved" && m.meta.disputed).length : "—"}</dd>
              </div>
            </dl>
          </div>
          <JuryBench />
        </div>
      </section>

      <div className="wrap jury-body">
        <aside className="jury-seat">
          <section className="seat-card">
            {!publicKey ? (
              <>
                <p className="seat-k">Your seat</p>
                <h2 className="seat-h">Connect a wallet to take a seat</h2>
                <p className="seat-p">Your juror seat is tied to one wallet.</p>
                <button className="btn btn-primary btn-lg btn-block" onClick={() => setVisible(true)}>
                  Connect wallet
                </button>
              </>
            ) : juror ? (
              <>
                <p className="seat-k">Your seat</p>
                <h2 className="seat-h">You’re a juror</h2>
                <p className="seat-p">
                  Since {fmtDate(juror.registeredTs)} · {juror.votesCast} vote{juror.votesCast === 1 ? "" : "s"} cast. You can
                  propose, challenge, and vote on markets that close after you registered.
                </p>
              </>
            ) : jurorLoading ? (
              <p className="seat-p">Checking your juror status…</p>
            ) : juror === undefined && jurorError != null ? (
              <p className="callout callout-no">Couldn’t check your juror status: {describeError(jurorError)} Retrying…</p>
            ) : (
              <>
                <p className="seat-k">Your seat</p>
                <h2 className="seat-h">Become a juror</h2>
                <p className="seat-p">Prove you’re a unique human with World ID. No personal data leaves your phone.</p>
                {mode?.worldId && (
                  <WorldIdButton
                    wallet={publicKey.toBase58()}
                    disabled={!!busy}
                    onRegistered={finishRegistration}
                    onError={(msg) => notify("error", "World ID verification failed", msg)}
                  />
                )}
                {mode?.mock && (
                  <div style={{ marginTop: mode.worldId ? 12 : 0 }}>
                    <button
                      className={`btn btn-block ${mode.worldId ? "btn-quiet" : "btn-primary btn-lg"}`}
                      onClick={registerMock}
                      disabled={registering || !!busy}
                    >
                      {registering ? "Registering…" : "Register without World ID"}
                    </button>
                    <p className="seat-note">Demo mode: World ID verification simulated. Test use only.</p>
                  </div>
                )}
                {mode && !mode.worldId && !mode.mock && (
                  <p className="callout callout-warn">Juror registration isn’t configured on this server yet.</p>
                )}
              </>
            )}
          </section>
          {config && (
            <dl className="seat-rules">
              <div>
                <dt>Bond per side</dt>
                <dd>
                  {fmtUsdcExact(config.minBond)}–{fmtUsdcExact(config.maxBond)} mUSDC
                </dd>
              </div>
              <div>
                <dt>Juror reward</dt>
                <dd>Half the losing bond, shared</dd>
              </div>
              <div>
                <dt>Votes needed</dt>
                <dd>{config.minVotes} minimum</dd>
              </div>
              <div>
                <dt>Winner</dt>
                <dd>Side with more votes</dd>
              </div>
            </dl>
          )}
        </aside>

        <div className="jury-cases">
          <h2 className="jury-h2">
            Cases that need a juror <span className="n">{markets ? openCases : ""}</span>
          </h2>
          {markets === undefined && marketsError != null ? (
            <p className="callout callout-no">Couldn’t load markets: {describeError(marketsError)} Retrying…</p>
          ) : markets === undefined ? (
            <p className="muted">Loading cases…</p>
          ) : openCases === 0 ? (
            <div className="jury-empty">
              <strong>Nothing needs a juror right now.</strong>
              <span>
                Cases appear here when trading closes on a market. Meanwhile, see how past disputes were decided below.
              </span>
            </div>
          ) : null}

          {disputes.map((d) => {
            const voting = phaseOf(d, now) === "voting";
            const myVote = voteByRound.get(voteKey(d.address, d.round));
            const tooLate = !!juror && juror.registeredTs >= d.endTs;
            const y = balances?.tokens[d.yesMint.toBase58()] ?? BigInt(0);
            const n = balances?.tokens[d.noMint.toBase58()] ?? BigInt(0);
            const me = publicKey?.toBase58();
            const isParty = me === d.proposer.toBase58() || me === d.challenger.toBase58();
            // A small stake (a tenth of the bond, at least 1 token) doesn't block a vote.
            const hasPosition = isPosition(y, d) || isPosition(n, d);
            // Don't offer a vote until this market's YES/NO balances are known.
            const positionKnown =
              !!balances && d.yesMint.toBase58() in balances.tokens && d.noMint.toBase58() in balances.tokens && votes !== undefined;
            return (
              <article key={d.address.toBase58()} className="case-card is-vote">
                <div className="case-card-top">
                  <span className="case-kind">Jury vote</span>
                  <span>
                    {voting ? (
                      <>
                        <Countdown to={d.disputeEndTs} /> left
                      </>
                    ) : decision(d) ? (
                      "Voting closed, ready to settle"
                    ) : (
                      "No decision: extend or end it on the market page"
                    )}
                  </span>
                </div>
                <h3>
                  <Link href={`/market/${d.pmMarket.toBase58()}`}>{d.question}</Link>
                </h3>
                <p className="case-card-p">
                  Proposed <strong className={`side-${d.proposedOutcome}`}>{sideLabel(d.proposedOutcome)}</strong>, then
                  challenged. Votes so far: {d.votesYes} Yes, {d.votesNo} No ({Math.min(d.votesYes + d.votesNo, d.minVotes)}/
                  {d.minVotes} needed)
                  {d.extensions > 0 && <>, voting extended</>}.
                </p>
                <details className="case-rules">
                  <summary>Read the rules</summary>
                  <p className="rules">{d.rules || "No rules given. Judge by the question."}</p>
                </details>

                {myVote ? (
                  <p className="case-card-note">
                    You voted <strong>{sideLabel(myVote.outcome)}</strong>.
                  </p>
                ) : !voting ? null : !publicKey ? (
                  <p className="case-card-note">Connect a wallet to vote.</p>
                ) : isParty ? (
                  <p className="case-card-note">
                    You {me === d.proposer.toBase58() ? "proposed this outcome" : "challenged this proposal"}, so you can’t sit
                    on its jury.
                  </p>
                ) : hasPosition ? (
                  <p className="case-card-note">{positionBlockMessage(y, n, d)}</p>
                ) : !positionKnown ? (
                  <p className="case-card-note">Checking your position and past votes…</p>
                ) : !juror ? (
                  <p className="case-card-note">{jurorLoading ? "Checking your juror status…" : "Become a juror to vote."}</p>
                ) : tooLate ? (
                  <p className="case-card-note">
                    You registered after this market closed ({fmtDate(d.endTs)}), so you can’t judge it. That stops anyone
                    from signing up just to swing a vote.
                  </p>
                ) : (
                  <div className="dispute-actions">
                    <button className="btn btn-yes btn-lg" disabled={!!busy} onClick={() => vote(d, "yes")}>
                      Vote Yes
                    </button>
                    <button className="btn btn-no btn-lg" disabled={!!busy} onClick={() => vote(d, "no")}>
                      Vote No
                    </button>
                  </div>
                )}
              </article>
            );
          })}

          <CaseList
            kind="Open to challenge"
            cta="Review and challenge"
            items={challengeable}
            note={(m) => (
              <>
                Proposed <strong className={`side-${m.proposedOutcome}`}>{sideLabel(m.proposedOutcome)}</strong> ·{" "}
                <Countdown to={m.proposalTs + m.livenessSecs} /> left to challenge
              </>
            )}
          />
          <CaseList kind="Needs an answer" cta="Propose the outcome" items={needProposal} note={() => <>Trading closed. Any juror can propose.</>} />
          <CaseList kind="Ready to settle" cta="Settle it" items={toSettle} note={() => <>Anyone can settle it now.</>} />

          {decided.length > 0 && (
            <details className="jury-past">
              <summary>
                <h2 className="jury-h2">
                  Recently decided by a jury <span className="n">{decided.length}</span>
                </h2>
                <Chevron />
              </summary>
              <ul className="decided">
                {decided.map((m) => (
                  <li key={m.address.toBase58()}>
                    <Link href={`/market/${m.pmMarket.toBase58()}`}>
                      <span className="decided-q">{m.question}</span>
                      <span className={`decided-v is-${m.finalOutcome}`}>
                        {sideLabel(m.finalOutcome)} · {Math.max(m.votesYes, m.votesNo)}–{Math.min(m.votesYes, m.votesNo)}
                        {m.finalOutcome === m.proposedOutcome ? ", upheld" : ", overturned"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {publicKey && pastVotes.length > 0 && (
            <details className="jury-past">
              <summary>
                <h2 className="jury-h2">
                  Your votes <span className="n">{pastVotes.length}</span>
                </h2>
                <Chevron />
              </summary>
              <ul className="decided">
                {pastVotes.map(({ v, meta }) => {
                  const resolved = meta.status === "resolved";
                  // Rewards only go to votes in the round that resolved; earlier rounds were aborted.
                  const staleRound = v.round !== meta.round;
                  const won = resolved && !staleRound && v.outcome === meta.finalOutcome;
                  const claimable = won && !v.claimed && meta.majorityVotes > 0;
                  return (
                    <li key={v.address.toBase58()} className="decided-row">
                      <Link href={`/market/${meta.pmMarket.toBase58()}`} className="decided-q">
                        {meta.question}
                        <small>
                          You voted {sideLabel(v.outcome)}
                          {(meta.round > 0 || v.round > 0) && <> in round {v.round + 1}</>}
                        </small>
                      </Link>
                      {claimable ? (
                        <button className="btn btn-primary" disabled={!!busy} onClick={() => claim(meta)}>
                          Claim {fmtUsdcExact(jurorShare(meta))} mUSDC
                        </button>
                      ) : (
                        <span className="decided-v">
                          {v.claimed
                            ? "Reward claimed"
                            : staleRound
                              ? "Dispute aborted"
                              : resolved
                                ? won
                                  ? "No reward"
                                  : "Minority vote"
                                : "Pending"}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </div>
      </div>
    </>
  );
}

function CaseList({
  kind,
  cta,
  items,
  note,
}: {
  kind: string;
  cta: string;
  items: MetaView[];
  note: (m: MetaView) => React.ReactNode;
}) {
  if (items.length === 0) return null;
  return (
    <>
      {items.map((m) => (
        <article key={m.address.toBase58()} className="case-card">
          <div className="case-card-top">
            <span className="case-kind">{kind}</span>
          </div>
          <h3>
            <Link href={`/market/${m.pmMarket.toBase58()}`}>{m.question}</Link>
          </h3>
          <p className="case-card-p">{note(m)}</p>
          <Link href={`/market/${m.pmMarket.toBase58()}`} className="btn btn-primary">
            {cta} <span className="btn-arrow" aria-hidden="true">→</span>
          </Link>
        </article>
      ))}
    </>
  );
}

function Chevron() {
  return (
    <svg className="jury-past-chev" viewBox="0 0 18 18" aria-hidden="true">
      <path d="M4.5 7 9 11.5 13.5 7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
