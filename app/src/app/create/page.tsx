"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import BN from "bn.js";
import { PublicKey } from "@solana/web3.js";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { DemoWalletAdapter } from "@/lib/demo/DemoWalletAdapter";
import { rememberDemoMarket } from "@/components/DemoGuide";
import { useTx } from "@/components/TxProvider";
import { useBalances, useConfig } from "@/hooks/useVerdict";
import { useNow } from "@/hooks/useClock";
import { buildCreateMarket, randomMarketId } from "@/lib/verdict";
import { buildDepositLiquidity } from "@/lib/pmamm";
import { MAX_QUESTION_BYTES, MAX_RULES_BYTES, MIN_DURATION_SECS, MUSDC_MINT } from "@/lib/constants";
import { fmtBondRule, fmtDate, fmtDuration, parseAmount, utf8Len } from "@/lib/format";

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
  const { publicKey, wallet } = useWallet();
  const { setVisible } = useWalletModal();
  const { run, notify, busy } = useTx();
  const now = useNow();
  const { data: config } = useConfig();
  const { data: bal } = useBalances(publicKey);

  const [question, setQuestion] = useState("");
  const [rules, setRules] = useState("");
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
        "Demo wallet: press “Top up” in the demo bar. Otherwise use faucet.solana.com.",
    );
  if (musdcHuman !== null && seedAmount > musdcHuman)
    problems.push("You don't have enough mUSDC for that seed. Use “Get test mUSDC” in the header (demo wallets: “Top up” in the demo bar).");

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
    if (wallet?.adapter instanceof DemoWalletAdapter) rememberDemoMarket(target);
    router.push(`/market/${target}`);
  }

  return (
    <div className="wrap" style={{ maxWidth: 760 }}>
      <title>Create a market</title>
      <h1 className="page-title">Create a market</h1>
      <p className="lede">
        Verdict creates the market on the PREDICT pm-AMM and becomes its resolution authority. Nobody — including you —
        can settle it except through a bonded proposal and, if challenged, a jury.
      </p>

      <form onSubmit={submit} className="panel">
        <div className="field">
          <label htmlFor="q">Question</label>
          <input
            id="q"
            className="input"
            placeholder="Will the city council adopt the new bike-lane plan by Dec 31?"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            autoComplete="off"
          />
          <span className={`count ${qLen > MAX_QUESTION_BYTES ? "over" : ""}`}>
            {qLen}/{MAX_QUESTION_BYTES}
          </span>
        </div>

        <div className="field">
          <label htmlFor="r">Resolution rules</label>
          <textarea
            id="r"
            className="input"
            placeholder="YES if the council publishes an adopted resolution approving the plan by Dec 31, 2026, 23:59 local time. Announcements, drafts and committee votes don't count. Otherwise NO."
            value={rules}
            onChange={(e) => setRules(e.target.value)}
          />
          <span className="hint">
            Jurors read only this text. Name the source and the exact condition so the outcome is unambiguous.
          </span>
          <span className={`count ${rLen > MAX_RULES_BYTES ? "over" : ""}`}>
            {rLen}/{MAX_RULES_BYTES}
          </span>
        </div>

        <div className="field">
          <span className="label">Trading closes after</span>
          <div className="seg" role="group" aria-label="Duration">
            {PRESETS.map((p) => (
              <button type="button" key={p.id} aria-pressed={preset === p.id} onClick={() => setPreset(p.id)}>
                {p.label}
              </button>
            ))}
          </div>
          {preset === "custom" && (
            <div className="amount-row" style={{ marginTop: 8 }}>
              <input
                className="input num"
                inputMode="numeric"
                value={customMinutes}
                onChange={(e) => setCustomMinutes(e.target.value)}
                aria-label="Duration in minutes"
              />
              <span className="muted">minutes</span>
            </div>
          )}
          {durationSecs >= MIN_DURATION_SECS && now > 0 && (
            <span className="hint">
              Closes {fmtDate(now + durationSecs)} ({fmtDuration(durationSecs)} from now)
            </span>
          )}
        </div>

        <div className="field">
          <label htmlFor="p">
            Starting YES price <span className="num">{(priceBps / 100).toFixed(0)}¢</span>
          </label>
          <input
            id="p"
            type="range"
            min={100}
            max={9900}
            step={100}
            value={priceBps}
            onChange={(e) => setPriceBps(Number(e.target.value))}
          />
          <span className="hint">Your opening estimate of the probability of YES.</span>
        </div>

        <div className="field">
          <label htmlFor="s">Seed liquidity (mUSDC)</label>
          <div className="amount-row">
            <input
              id="s"
              className="input num"
              inputMode="decimal"
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
            />
            {[50, 100, 250].map((v) => (
              <button type="button" key={v} className="chip" onClick={() => setSeed(String(v))}>
                {v}
              </button>
            ))}
          </div>
          <span className="hint">
            Traders need liquidity to buy and sell. Sent in a second transaction; set 0 to skip.
            {musdcHuman !== null && ` You have ${musdcHuman.toLocaleString("en-US")} mUSDC.`}
          </span>
        </div>

        {config && (
          <div className="callout" style={{ marginBottom: 18 }}>
            Resolution terms locked in at creation: a bond of <strong>{fmtBondRule(config)}</strong> to propose or
            challenge (only registered jurors can), <strong>{fmtDuration(config.livenessSecs)}</strong> challenge window,{" "}
            <strong>{fmtDuration(config.voteSecs)}</strong> jury vote needing <strong>{config.minVotes} votes</strong>{" "}
            (extended up to {config.maxExtensions} time{config.maxExtensions === 1 ? "" : "s"} if undecided). The 1%
            pm-AMM creator fee on every trade goes to this market’s resolution bounty. Creating costs about{" "}
            {((config.marketFundingLamports + 10_000_000) / 1e9).toFixed(3)} devnet SOL in rent.
          </div>
        )}

        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!!busy || step !== "idle"}>
          {step === "creating"
            ? "Creating market…"
            : step === "seeding"
              ? "Seeding liquidity…"
              : publicKey
                ? "Create market"
                : "Connect a wallet to create"}
        </button>
        {problems.length > 0 && qLen > 0 && <p className="small muted" style={{ marginTop: 10 }}>{problems[0]}</p>}
      </form>
    </div>
  );
}
