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
import { fmtBondRule, fmtDate, fmtUsdcExact } from "@/lib/format";
import { Countdown, StatusBadge } from "@/components/ui";
import { Gavel } from "@/components/Gavel";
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
  const toSettle = byPhase(["finalizable", "extendable", "abortable"]).filter((m) => m.status !== "disputed");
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

  return (
    <div className="wrap">
      <h1 className="page-title">The jury room</h1>
      <title>Jury room</title>
      <p className="lede">
        Verified humans settle disputed markets: one person, one juror seat. You can’t judge a market your juror wallet
        holds a position in, or one whose trading closed before you registered.{" "}
        <Link href="/how-it-works">How it works</Link>
      </p>

      <div className="jury-grid">
        <aside>
          <section className="panel">
            {!publicKey ? (
              <>
                <div className="seal" style={{ marginBottom: 14 }}>
                  <div className="seal-ring off">
                    <Gavel />
                  </div>
                  <div>
                    <strong>Connect a wallet</strong>
                    <div className="small muted">Your juror seat is tied to one wallet.</div>
                  </div>
                </div>
                <button className="btn btn-primary btn-block" onClick={() => setVisible(true)}>
                  Connect wallet
                </button>
              </>
            ) : juror ? (
              <>
                <div className="seal">
                  <div className="seal-ring">
                    <Gavel />
                  </div>
                  <div>
                    <strong>You’re a registered juror</strong>
                    <div className="small muted">
                      Since {fmtDate(juror.registeredTs)}, {juror.votesCast} vote{juror.votesCast === 1 ? "" : "s"} cast.
                      You can propose and challenge outcomes, and vote on disputes in markets whose trading closed after
                      you registered.
                    </div>
                  </div>
                </div>
              </>
            ) : jurorLoading ? (
              <p className="muted">Checking your juror status…</p>
            ) : juror === undefined && jurorError != null ? (
              <p className="callout callout-no">Couldn’t check your juror status: {describeError(jurorError)} Retrying…</p>
            ) : (
              <>
                <div className="seal" style={{ marginBottom: 14 }}>
                  <div className="seal-ring off">
                    <Gavel />
                  </div>
                  <div>
                    <strong>Become a juror</strong>
                    <div className="small muted">
                      Prove you’re a unique human with World ID. No personal data leaves your phone. Jurors can also
                      propose and challenge outcomes.
                    </div>
                  </div>
                </div>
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
                    <p className="small" style={{ margin: "8px 0 0" }}>
                      <span className="dev-tag">Demo mode</span>{" "}
                      <span className="muted">
                        Demo mode: World ID verification simulated. The server derives a stand-in identity from your
                        wallet instead of checking a proof. Test use only.
                      </span>
                    </p>
                  </div>
                )}
                {mode && !mode.worldId && !mode.mock && (
                  <p className="callout callout-warn">Juror registration isn’t configured on this server yet.</p>
                )}
              </>
            )}
          </section>
          {config && (
            <section className="panel small">
              <dl className="kv kv-stack">
                <dt>Registered jurors</dt>
                <dd className="num">{config.jurorCount}</dd>
                <dt>Bond per side</dt>
                <dd>{fmtBondRule(config)}</dd>
                <dt>Juror pool per dispute</dt>
                <dd>Half the losing bond (the bounty goes to the winning party)</dd>
                <dt>Quorum</dt>
                <dd className="num">
                  {config.minVotes} votes, extended up to {config.maxExtensions}× if undecided
                </dd>
              </dl>
            </section>
          )}
        </aside>

        <div>
          <div className="queue-group">
          <h2>
            Disputes <span className="n">{markets ? disputes.length : ""}</span>
          </h2>
          {markets === undefined && marketsError != null ? (
            <p className="callout callout-no">Couldn’t load markets: {describeError(marketsError)} Retrying…</p>
          ) : markets === undefined ? (
            <p className="muted">Loading disputes…</p>
          ) : disputes.length === 0 ? (
            <div className="empty" style={{ paddingTop: 8 }}>
              <strong>No disputes right now</strong>
              Most proposals go unchallenged. When one is challenged it appears here for jurors to decide.
            </div>
          ) : (
            disputes.map((d) => {
              const voting = phaseOf(d, now) === "voting";
              const myVote = voteByRound.get(voteKey(d.address, d.round));
              const tooLate = !!juror && juror.registeredTs >= d.endTs;
              const y = balances?.tokens[d.yesMint.toBase58()] ?? BigInt(0);
              const n = balances?.tokens[d.noMint.toBase58()] ?? BigInt(0);
              const me = publicKey?.toBase58();
              const isParty = me === d.proposer.toBase58() || me === d.challenger.toBase58();
              // Dust (≤ 0.01 token, possibly sent by someone else) is burned in the vote transaction.
              const hasPosition = isPosition(y) || isPosition(n);
              // Don't offer a vote until this market's YES/NO balances are known.
              const positionKnown =
                !!balances &&
                d.yesMint.toBase58() in balances.tokens &&
                d.noMint.toBase58() in balances.tokens &&
                votes !== undefined;
              return (
                <article key={d.address.toBase58()} className="dispute">
                  <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <StatusBadge meta={d} />
                    <span className="small muted">
                      {voting ? (
                        <>
                          Voting closes in <Countdown to={d.disputeEndTs} />
                        </>
                      ) : (
                        decision(d)
                          ? "Voting closed, ready to finalize"
                          : "Voting closed without a decision: extend or abort on the market page"
                      )}
                    </span>
                  </div>
                  <h3>
                    <Link href={`/market/${d.pmMarket.toBase58()}`}>{d.question}</Link>
                  </h3>
                  <details>
                    <summary className="small muted" style={{ cursor: "pointer" }}>
                      Read the resolution rules
                    </summary>
                    <p className="rules small" style={{ marginTop: 8 }}>
                      {d.rules || "No rules given. Judge by the question."}
                    </p>
                  </details>
                  <p className="small" style={{ margin: "10px 0 0" }}>
                    Proposed <strong style={{ color: `var(--${d.proposedOutcome})` }}>{sideLabel(d.proposedOutcome)}</strong>,
                    then challenged. Jury so far: <span className="num">{d.votesYes}</span> Yes,{" "}
                    <span className="num">{d.votesNo}</span> No (quorum{" "}
                    <span className="num">
                      {Math.min(d.votesYes + d.votesNo, d.minVotes)}/{d.minVotes}
                    </span>
                    {d.round > 0 && <>, round {d.round + 1}</>}
                    {d.extensions > 0 && <>, voting extended (no quorum / tie)</>}).
                  </p>

                  {myVote ? (
                    <p className="callout" style={{ marginBottom: 0 }}>
                      You voted <strong>{sideLabel(myVote.outcome)}</strong>.
                    </p>
                  ) : !voting ? null : !publicKey ? null : isParty ? (
                    <p className="callout callout-no" style={{ marginBottom: 0 }}>
                      <strong>You can’t vote here:</strong> you{" "}
                      {me === d.proposer.toBase58() ? "proposed this outcome" : "challenged this proposal"}, and the
                      parties to a dispute can’t sit on its jury.
                    </p>
                  ) : hasPosition ? (
                    <p className="callout callout-no" style={{ marginBottom: 0 }}>
                      {positionBlockMessage(y, n)}
                    </p>
                  ) : !positionKnown ? (
                    <p className="small muted" style={{ marginBottom: 0 }}>
                      Checking your position and past votes…
                    </p>
                  ) : !juror ? (
                    <p className="small muted" style={{ marginBottom: 0 }}>
                      {jurorLoading ? "Checking your juror status…" : "Register as a juror (left) to vote."}
                    </p>
                  ) : tooLate ? (
                    <p className="callout callout-no" style={{ marginBottom: 0 }}>
                      You registered as a juror after this market closed, so you can’t judge it.{" "}
                      <span className="small">
                        (Registered {fmtDate(juror.registeredTs)}, trading closed {fmtDate(d.endTs)}. Only jurors
                        registered before trading closed can judge a market, so nobody can sign up just to swing a
                        vote.)
                      </span>
                    </p>
                  ) : (
                    <div className="dispute-actions">
                      <button className="btn btn-yes" disabled={!!busy} onClick={() => vote(d, "yes")}>
                        Vote Yes
                      </button>
                      <button className="btn btn-no" disabled={!!busy} onClick={() => vote(d, "no")}>
                        Vote No
                      </button>
                    </div>
                  )}
                </article>
              );
            })
          )}

          </div>
          <QueueList title="Open to challenge" items={challengeable} note={(m) => <>Proposed <strong className={`side-${m.proposedOutcome}`}>{sideLabel(m.proposedOutcome)}</strong> · <Countdown to={m.proposalTs + m.livenessSecs} /> left to challenge</>} />
          <QueueList title="Needs a proposal" items={needProposal} note={() => <>Trading closed · any juror can propose the outcome</>} />
          <QueueList title="Ready to settle" items={toSettle} note={() => <>Anyone can finalize it</>} />
          <QueueList
            title="Decided by the jury"
            items={decided}
            note={(m) => (
              <>
                Resolved <strong className={`side-${m.finalOutcome}`}>{sideLabel(m.finalOutcome)}</strong> · jury{" "}
                {Math.max(m.votesYes, m.votesNo)}–{Math.min(m.votesYes, m.votesNo)} ·{" "}
                {m.finalOutcome === m.proposedOutcome ? "proposal upheld" : "proposal overturned"}
              </>
            )}
          />
          {publicKey && pastVotes.length > 0 && (
            <>
              <h2 className="section-title" style={{ margin: "36px 0 14px" }}>
                Your votes
              </h2>
              <ul className="docket">
                {pastVotes.map(({ v, meta }) => {
                  const resolved = meta.status === "resolved";
                  // Rewards only go to votes in the round that resolved; earlier rounds were aborted.
                  const staleRound = v.round !== meta.round;
                  const won = resolved && !staleRound && v.outcome === meta.finalOutcome;
                  const claimable = won && !v.claimed && meta.majorityVotes > 0;
                  return (
                    <li key={v.address.toBase58()} className="case-row" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
                      <div>
                        <Link href={`/market/${meta.pmMarket.toBase58()}`} className="case-q">
                          {meta.question}
                        </Link>
                        <div className="case-meta">
                          <span>
                            You voted {sideLabel(v.outcome)}
                            {(meta.round > 0 || v.round > 0) && <> in round {v.round + 1}</>}
                          </span>
                          <StatusBadge meta={meta} />
                        </div>
                      </div>
                      <div>
                        {claimable ? (
                          <button className="btn btn-primary" disabled={!!busy} onClick={() => claim(meta)}>
                            Claim {fmtUsdcExact(jurorShare(meta))} mUSDC
                          </button>
                        ) : v.claimed ? (
                          <span className="small muted">Reward claimed</span>
                        ) : staleRound ? (
                          <span className="small muted">Dispute aborted, no reward this round</span>
                        ) : resolved ? (
                          <span className="small muted">{won ? "No reward" : "Minority vote"}</span>
                        ) : (
                          <span className="small muted">Pending</span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function QueueList({ title, items, note }: { title: string; items: MetaView[]; note: (m: MetaView) => React.ReactNode }) {
  if (items.length === 0) return null;
  return (
    <div className="queue-group">
      <h2>
        {title} <span className="n">{items.length}</span>
      </h2>
      <ul className="docket">
        {items.map((m) => (
          <li key={m.address.toBase58()}>
            <Link href={`/market/${m.pmMarket.toBase58()}`} className="case-row" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
              <div>
                <span className="case-q">{m.question}</span>
                <div className="case-meta">{note(m)}</div>
              </div>
              <span className="small muted">Open case →</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
