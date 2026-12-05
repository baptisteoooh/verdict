// Change only the jury vote window of the Verdict config on devnet; every other setting is kept as is.
// Applies to markets created afterwards (each market copies the window when it is created).
//   ADMIN_KEYPAIR=/path/to/admin.json node scripts/set-vote-secs.cjs 90
// Devnet demo value: 90 s. A production deployment would use hours or days.
const fs = require("fs");
const path = require("path");
const app = path.join(__dirname, "..", "app");
const anchor = require(path.join(app, "node_modules/@anchor-lang/core"));
const { Connection, Keypair, PublicKey } = require(path.join(app, "node_modules/@solana/web3.js"));
const idl = require(path.join(app, "src/idl/verdict.json"));

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const voteSecs = Number(process.argv[2]);
if (!Number.isInteger(voteSecs) || voteSecs <= 0) {
  console.error("Usage: ADMIN_KEYPAIR=... node scripts/set-vote-secs.cjs <seconds>");
  process.exit(1);
}

(async () => {
  const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.ADMIN_KEYPAIR, "utf8"))));
  const connection = new Connection(RPC_URL, "confirmed");
  const program = new anchor.Program(idl, new anchor.AnchorProvider(connection, new anchor.Wallet(admin), { commitment: "confirmed" }));
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);
  const c = await program.account.config.fetch(config);
  console.log("vote window before:", c.voteSecs.toString(), "s");
  const params = {
    attester: c.attester,
    minBond: c.minBond,
    maxBond: c.maxBond,
    bondBps: c.bondBps,
    livenessSecs: c.livenessSecs,
    voteSecs: new anchor.BN(voteSecs),
    minVotes: c.minVotes,
    maxExtensions: c.maxExtensions,
    marketFundingLamports: c.marketFundingLamports,
  };
  const sig = await program.methods.updateConfig(params).accounts({ admin: admin.publicKey, config }).rpc();
  const after = await program.account.config.fetch(config);
  console.log("config updated", sig);
  console.log("vote window after:", after.voteSecs.toString(), "s");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
