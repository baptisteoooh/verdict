// Prints devnet balances of the server keys and the Verdict config (no secrets printed).
const fs = require("fs");
const path = require("path");
const app = path.join(__dirname, "..", "app");
const anchor = require(path.join(app, "node_modules/@anchor-lang/core"));
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } = require(path.join(app, "node_modules/@solana/web3.js"));
const idl = require(path.join(app, "src/idl/verdict.json"));
const env = Object.fromEntries(
  fs.readFileSync(path.join(app, ".env.local"), "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
(async () => {
  const c = new Connection(env.RPC_URL || "https://api.devnet.solana.com", "confirmed");
  for (const k of ["FUNDER_SECRET_KEY", "ATTESTER_SECRET_KEY"]) {
    const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(env[k])));
    console.log(k.replace("_SECRET_KEY", "").toLowerCase(), kp.publicKey.toBase58(), (await c.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL, "SOL");
  }
  const program = new anchor.Program(idl, new anchor.AnchorProvider(c, new anchor.Wallet(Keypair.generate()), {}));
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);
  const cfg = await program.account.config.fetch(config);
  console.log("program", program.programId.toBase58());
  console.log(JSON.stringify(cfg, (k, v) => (v && v._bn ? v.toString() : v && v.toBase58 ? v.toBase58() : v)));
})().catch((e) => { console.error(e.message); process.exit(1); });
