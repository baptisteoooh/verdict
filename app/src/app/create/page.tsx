"use client";
import { useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { CreateBackdrop } from "@/components/create/CreateBackdrop";
import BN from "bn.js";
import { PublicKey } from "@solana/web3.js";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useTx } from "@/components/TxProvider";
import { useBalances, useConfig } from "@/hooks/useVerdict";
import { useNow } from "@/hooks/useClock";
import { buildCreateMarket, randomMarketId, type Side } from "@/lib/verdict";
import { buildDepositLiquidity } from "@/lib/pmamm";
import { MAX_QUESTION_BYTES, MAX_RULES_BYTES, MIN_DURATION_SECS, MUSDC_MINT } from "@/lib/constants";
import { fmtAmount, fmtDate, fmtDuration, fmtUsdc, parseAmount, utf8Len } from "@/lib/format";

const PRESETS = [
  { id: "demo", label: "6 min (demo)", secs: 6 * 60 },
  { id: "1h", label: "1 hour", secs: 3600 },
  { id: "1d", label: "1 day", secs: 86400 },
  { id: "custom", label: "Custom", secs: 0 },
] as const;
type PresetId = (typeof PRESETS)[number]["id"];

export default function CreatePage() {
  const router = useRouter();
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const { setVisible } = useWalletModal();
  const { run, notify, busy } = useTx();
  const now = useNow();
  const { data: config } = useConfig();
  const { data: bal } = useBalances(publicKey);

  const [question, setQuestion] = useState("");
  const [rules, setRules] = useState("");
  const [fallback, setFallback] = useState<Side>("no");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [preset, setPreset] = useState<PresetId>("demo");
  const [customMinutes, setCustomMinutes] = useState("30");
  const [priceBps, setPriceBps] = useState(5000);
  const [seed, setSeed] = useState("100");
  const [step, setStep] = useState<"idle" | "creating" | "seeding">("idle");

  const qLen = utf8Len(question.trim());
  const rLen = utf8Len(rules.trim());
  const durationSecs =
    preset === "custom" ? Math.round(parseAmount(customMinutes) * 60) : PRESETS.find((p) => p.id === preset)!.secs;
  const seedAmount = parseAmount(seed);
  const musdc = bal?.tokens[MUSDC_MINT.toBase58()];
  const musdcHuman = musdc !== undefined ? Number(musdc) / 1e6 : null;

  const problems: string[] = [];
  if (qLen === 0) problems.push("Write the question.");
  if (qLen > MAX_QUESTION_BYTES) problems.push(`Shorten the question to ${MAX_QUESTION_BYTES} bytes.`);
  if (rLen > MAX_RULES_BYTES) problems.push(`Shorten the rules to ${MAX_RULES_BYTES} bytes.`);
  if (!Number.isFinite(durationSecs) || durationSecs < MIN_DURATION_SECS)
    problems.push("Markets must run for at least 6 minutes.");
  if (!Number.isFinite(seedAmount) || seedAmount < 0) problems.push("Seed liquidity must be 0 or more.");
  const solNeeded = config ? (config.marketFundingLamports + 10_000_000) / 1e9 : null;
  if (bal && publicKey && solNeeded !== null && bal.sol < solNeeded)
    problems.push(
      `Creating a market needs about ${solNeeded.toFixed(3)} devnet SOL for rent; this wallet has ${bal.sol.toFixed(3)}. ` +
        "Get free devnet SOL at faucet.solana.com.",
    );
  if (musdcHuman !== null && seedAmount > musdcHuman)
    problems.push("You don't have enough mUSDC for that seed. Use “Get test mUSDC” in the header.");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!publicKey) return setVisible(true);
    if (problems.length) return notify("error", "Check the form", problems[0]);

    const marketId = randomMarketId();
    const endTs = now + durationSecs;
    let pmMarketAddr: string | null = null;
    setStep("creating");
    const sig = await run("Create market", async () => {
      const { ixs, pmMarket } = await buildCreateMarket(connection, {
        creator: publicKey,
        marketId,
        endTs,
        question: question.trim(),
        rules: rules.trim(),
        initialPriceBps: priceBps,
        fallback,
        verifiedJurorsOnly: verifiedOnly,
      });
      pmMarketAddr = pmMarket.toBase58();
      return ixs;
    });
    if (!sig || !pmMarketAddr) {
      setStep("idle");
      return;
    }
    const target: string = pmMarketAddr;
    if (seedAmount > 0) {
      setStep("seeding");
      await run("Seed liquidity", () =>
        buildDepositLiquidity(connection, new PublicKey(target), publicKey, new BN(Math.floor(seedAmount * 1e6))),
      );
    }
    setStep("idle");
    router.push(`/market/${target}`);
  }

  const yesPct = Math.round(priceBps / 100);
  const closes = durationSecs >= MIN_DURATION_SECS && now > 0 ? now + durationSecs : null;
  const mins = (secs: number) => (secs % 60 ? fmtDuration(secs) : `${secs / 60} min`);

  return (
    <div className="wrap create-page">
      <title>Create a market</title>
      <header className="page-head create-head">
        <CreateBackdrop />
        <h1 className="page-title">Create a market</h1>
        <p className="lede">Ask a question people can bet on. Once trading closes, jurors settle it. Not you.</p>
      </header>

      <div className="create-grid">
        <form onSubmit={submit} className="create-card wash">
          <div className="cstep">
            <span className="cstep-n">1</span>
            <div className="field">
              <label htmlFor="q">Your question</label>
              <input
                id="q"
                className="input input-xl"
                placeholder="Will the city council adopt the bike-lane plan by Dec 31?"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                autoComplete="off"
              />
              <span className={`count ${qLen > MAX_QUESTION_BYTES ? "over" : ""}`}>
                {qLen}/{MAX_QUESTION_BYTES}
              </span>
            </div>
          </div>

          <div className="cstep">
            <span className="cstep-n">2</span>
            <div className="field">
              <label htmlFor="r">How do we know the answer?</label>
              <textarea
                id="r"
                className="input"
                placeholder="YES if the council publishes an adopted resolution approving the plan by Dec 31, 2026. Drafts and committee votes don't count. Otherwise NO."
                value={rules}
                onChange={(e) => setRules(e.target.value)}
              />
              <span className="hint">Jurors read only this. Name the source and the exact condition.</span>
              <span className={`count ${rLen > MAX_RULES_BYTES ? "over" : ""}`}>
                {rLen}/{MAX_RULES_BYTES}
              </span>
              <div className="fallback-pick">
                <span className="label" id="fb">If the jury can&apos;t decide</span>
                <div className="seg" role="group" aria-labelledby="fb">
                  {(["no", "yes"] as const).map((s) => (
                    <button type="button" key={s} aria-pressed={fallback === s} onClick={() => setFallback(s)}>
                      Settle {s === "yes" ? "Yes" : "No"}
                    </button>
                  ))}
                </div>
                <span className="hint">
                  Only if two disputes in a row end without a jury decision. Pick the safe default, usually
                  “it didn&apos;t happen”.
                </span>
              </div>
              <label className="verified-pick">
                <input type="checkbox" checked={verifiedOnly} onChange={(e) => setVerifiedOnly(e.target.checked)} />
                <span>
                  <b>Real World ID jurors only</b>
                  <span className="hint">
                    Keeps demo jurors off this jury. World ID is simulated on this devnet demo, so leave it off to try the
                    whole jury flow.
                  </span>
                </span>
              </label>
            </div>
          </div>

          <div className="cstep">
            <span className="cstep-n">3</span>
            <div className="field">
              <span className="label">Trading closes in</span>
              <div className="seg seg-lg" role="group" aria-label="Duration">
                {PRESETS.map((p) => (
                  <button type="button" key={p.id} aria-pressed={preset === p.id} onClick={() => setPreset(p.id)}>
                    {p.label}
                  </button>
                ))}
              </div>
              {preset === "custom" && (
                <div className="amount-row" style={{ marginTop: 10 }}>
                  <input
                    className="input"
                    inputMode="numeric"
                    value={customMinutes}
                    onChange={(e) => setCustomMinutes(e.target.value)}
                    aria-label="Duration in minutes"
                  />
                  <span className="muted">minutes</span>
                </div>
              )}
            </div>
          </div>

          <div className="cstep">
            <span className="cstep-n">4</span>
            <div className="field">
              <label htmlFor="p">Starting chance of Yes</label>
              <div className="odds-pick">
                <b>{yesPct}%</b>
                <input
                  id="p"
                  type="range"
                  min={100}
                  max={9900}
                  step={100}
                  value={priceBps}
                  onChange={(e) => setPriceBps(Number(e.target.value))}
                  style={{ "--p": `${yesPct}%` } as CSSProperties}
                />
              </div>
            </div>
          </div>

          <div className="cstep">
            <span className="cstep-n">5</span>
            <div className="field">
              <label htmlFor="s">Starting liquidity</label>
              <div className="amount-row">
                <input id="s" className="input" inputMode="decimal" value={seed} onChange={(e) => setSeed(e.target.value)} />
                {[50, 100, 250].map((v) => (
                  <button
                    type="button"
                    key={v}
                    className="chip"
                    aria-pressed={seed === String(v)}
                    onClick={() => setSeed(String(v))}
                  >
                    {v}
                  </button>
                ))}
              </div>
              <span className="hint">
                mUSDC, so people can trade right away.
                {musdcHuman !== null && ` You have ${fmtAmount(musdcHuman)}.`}
              </span>
            </div>
          </div>

          <button type="submit" className="btn btn-primary btn-lg btn-block create-submit" disabled={!!busy || step !== "idle"}>
            {step === "creating"
              ? "Creating market…"
              : step === "seeding"
                ? "Adding liquidity…"
                : publicKey
                  ? "Create market"
                  : "Connect a wallet to create"}
          </button>
          {problems.length > 0 && qLen > 0 && <p className="create-problem">{problems[0]}</p>}
        </form>

        <aside className="create-side">
          <p className="create-side-k">Preview</p>
          <div className="mcard is-preview is-featured wash">
            <div className="mcard-top">
              <span>Trading</span>
              {closes && <span>Trades for {fmtDuration(durationSecs)}</span>}
            </div>
            <h3 className="mcard-q">{question.trim() || "Your question appears here"}</h3>
            <div className="mcard-odds">
              <b>{yesPct}%</b>
              <span>chance of Yes</span>
            </div>
            <div className="odds-bar" style={{ "--p": `${yesPct}%` } as CSSProperties}>
              <i />
            </div>
            <div className="mcard-prices">
              <span className="is-yes">Yes {yesPct}¢</span>
              <span className="is-no">No {100 - yesPct}¢</span>
            </div>
          </div>

          {config && (
            <dl className="create-terms">
              <div>
                <dt>Closes</dt>
                <dd>{closes ? fmtDate(closes) : "—"}</dd>
              </div>
              <div>
                <dt>Bond to propose or challenge</dt>
                <dd>
                  {fmtUsdc(config.minBond, 0)}–{fmtUsdc(config.maxBond, 0)} mUSDC
                </dd>
              </div>
              <div>
                <dt>Challenge window</dt>
                <dd>{mins(config.livenessSecs)}</dd>
              </div>
              <div>
                <dt>Jury vote</dt>
                <dd>
                  {mins(config.voteSecs)}, {config.minVotes} votes
                </dd>
              </div>
              <div>
                <dt>If no jury decides twice</dt>
                <dd>Settles {fallback === "yes" ? "Yes" : "No"}</dd>
              </div>
              <div>
                <dt>Jurors</dt>
                <dd>{verifiedOnly ? "Real World ID only" : "Any registered juror"}</dd>
              </div>
              <div>
                <dt>Cost to create</dt>
                <dd>~{((config.marketFundingLamports + 10_000_000) / 1e9).toFixed(3)} devnet SOL</dd>
              </div>
            </dl>
          )}
          <p className="create-note">1% of every trade funds the bounty paid to whoever settles it correctly.</p>
        </aside>
      </div>
    </div>
  );
}
