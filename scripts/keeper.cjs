// Permissionless keeper: finalizes (or aborts) every Verdict market whose window has ended.
// Anyone can run it — finalize/abort_dispute are open cranks; the keeper only pays fees.
//   KEEPER_KEYPAIR=... node keeper.cjs            # one pass
//   KEEPER_KEYPAIR=... LOOP_SECS=30 node keeper.cjs
const fs = require("fs");
const anchor = require("@anchor-lang/core");
const { Connection, Keypair, PublicKey, ComputeBudgetProgram } = require("@solana/web3.js");

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const PM_AMM = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const idl = JSON.parse(fs.readFileSync(process.env.IDL_PATH || "./verdict.json", "utf8"));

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
      }
      if (!action) continue;
      let sig;
      if (action === "finalize") {
        sig = await program.methods.finalize().accounts({
          cranker: keeper.publicKey, marketMeta: meta, escrow, winnerToken: ataOf(winner, mint),
          authority, feeAccount: ataOf(authority, mint), pmMarket: m.pmMarket, pmAmmProgram: PM_AMM, tokenProgram: TOKEN,
        }).preInstructions([ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 })]).rpc();
      } else {
        sig = await program.methods.abortDispute().accounts({
          cranker: keeper.publicKey, marketMeta: meta, escrow,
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
