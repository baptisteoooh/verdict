// Permissionless keeper: moves every Verdict market whose window has ended to its next state.
// It finalizes undisputed proposals and decided disputes, extends or aborts undecided votes, and
// settles markets whose disputes stalled twice to the creator's default answer.
// Anyone can run it: finalize and abort_dispute are open cranks; the keeper only pays fees.
// Uses the app's dependencies and IDL (run `npm install` in app/ first):
//   KEEPER_KEYPAIR=... node scripts/keeper.cjs            # one pass
//   KEEPER_KEYPAIR=... LOOP_SECS=30 node scripts/keeper.cjs
//   KEEPER_KEYPAIR=... DRY_RUN=1 node scripts/keeper.cjs  # list what it would do, send nothing
const fs = require("fs");
const path = require("path");
const app = path.join(__dirname, "..", "app");
const anchor = require(path.join(app, "node_modules/@anchor-lang/core"));
const { Connection, Keypair, PublicKey, ComputeBudgetProgram } = require(path.join(app, "node_modules/@solana/web3.js"));

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const PM_AMM = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const idl = JSON.parse(fs.readFileSync(process.env.IDL_PATH || path.join(app, "src/idl/verdict.json"), "utf8"));

const keeper = Keypair.fromSecretKey(
  Uint8Array.from(JSON.parse(fs.readFileSync(process.env.KEEPER_KEYPAIR, "utf8")))
);
const connection = new Connection(RPC_URL, "confirmed");
const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(keeper), { commitment: "confirmed" });
const program = new anchor.Program(idl, provider);
const pid = program.programId;
const pda = (seeds, p = pid) => PublicKey.findProgramAddressSync(seeds, p)[0];
const ataOf = (owner, mint) => pda([owner.toBuffer(), TOKEN.toBuffer(), mint.toBuffer()], ATA);
const status = (s) => Object.keys(s)[0]; // { open: {} } -> "open"
const isYes = (o) => Object.keys(o)[0] === "yes";
/** Mirrors FALLBACK_AFTER_ABORTS in programs/verdict/src/constants.rs. */
const FALLBACK_AFTER_ABORTS = 2;

/** Mirrors the on-chain rule: quorum + strict majority, else no decision. */
function decision(m) {
  const yes = m.votesYes, no = m.votesNo;
  if (yes + no < m.minVotes || yes === no) return null;
  return yes > no ? "yes" : "no";
}

async function pass() {
  const now = Math.floor(Date.now() / 1000);
  const { collateralMint: mint } = await program.account.config.fetch(pda([Buffer.from("config")]));
  const markets = await program.account.marketMeta.all();
  let acted = 0;
  for (const { publicKey: meta, account: m } of markets) {
    const st = status(m.status);
    const escrow = pda([Buffer.from("escrow"), meta.toBuffer()]);
    const authority = pda([Buffer.from("authority"), m.pmMarket.toBuffer()]);
    try {
      let action = null, winner = null;
      if (st === "proposed" && now >= m.proposalTs.toNumber() + m.livenessSecs.toNumber()) {
        action = "finalize"; winner = m.proposer;
      } else if (st === "disputed" && now >= m.disputeEndTs.toNumber()) {
        const d = decision(m);
        if (d) { action = "finalize"; winner = (d === "yes") === isYes(m.proposedOutcome) ? m.proposer : m.challenger; }
        else if (m.extensions < m.maxExtensions) { action = "finalize"; winner = m.proposer; } // extends voting
        else action = "abort";
      } else if (st === "open" && m.round >= FALLBACK_AFTER_ABORTS && status(m.fallback) !== "unset") {
        action = "finalize"; winner = m.creator; // settles to the default answer; the bounty goes back to the creator
      }
      if (!action) continue;
      if (process.env.DRY_RUN) { acted++; console.log("would", action, meta.toBase58(), `"${m.question}"`); continue; }
      let sig;
      if (action === "finalize") {
        sig = await program.methods.finalize().accounts({
          cranker: keeper.publicKey, marketMeta: meta, escrow, winnerToken: ataOf(winner, mint),
          authority, feeAccount: ataOf(authority, mint), pmMarket: m.pmMarket, pmAmmProgram: PM_AMM, tokenProgram: TOKEN,
        }).preInstructions([ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 })]).rpc();
      } else {
        sig = await program.methods.abortDispute().accounts({
          cranker: keeper.publicKey, marketMeta: meta, escrow, mint,
          proposerToken: ataOf(m.proposer, mint), challengerToken: ataOf(m.challenger, mint), tokenProgram: TOKEN,
        }).rpc();
      }
      acted++;
      console.log(new Date().toISOString(), action, meta.toBase58(), `"${m.question}"`, sig);
    } catch (e) {
      console.error(new Date().toISOString(), "failed", meta.toBase58(), e.message?.split("\n")[0]);
    }
  }
  console.log(new Date().toISOString(), `checked ${markets.length} markets, acted on ${acted}`);
}

(async () => {
  const loop = Number(process.env.LOOP_SECS || 0);
  do {
    await pass().catch((e) => console.error("pass failed", e.message));
    if (loop) await new Promise((r) => setTimeout(r, loop * 1000));
  } while (loop);
})();
