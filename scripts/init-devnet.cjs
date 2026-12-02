// Initialize (or update) the Verdict config on devnet.
// Run inside WSL: node init-devnet.cjs  (env: RPC_URL, ADMIN_KEYPAIR, ATTESTER_PUBKEY)
const fs = require("fs");
const anchor = require("@anchor-lang/core");
const { Connection, Keypair, PublicKey, SystemProgram } = require("@solana/web3.js");
const BPF_UPGRADEABLE = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const MUSDC = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const idl = JSON.parse(fs.readFileSync(process.env.IDL_PATH || "./verdict.json", "utf8"));

const params = {
  attester: new PublicKey(process.env.ATTESTER_PUBKEY),
  minBond: new anchor.BN(Number(process.env.MIN_BOND_USDC || 10) * 1e6),
  maxBond: new anchor.BN(Number(process.env.MAX_BOND_USDC || 1000) * 1e6),
  bondBps: Number(process.env.BOND_BPS || 100),
  livenessSecs: new anchor.BN(Number(process.env.LIVENESS_SECS || 120)),
  voteSecs: new anchor.BN(Number(process.env.VOTE_SECS || 180)),
  minVotes: Number(process.env.MIN_VOTES || 2),
  maxExtensions: Number(process.env.MAX_EXTENSIONS || 1),
  marketFundingLamports: new anchor.BN(Number(process.env.FUNDING_LAMPORTS || 30_000_000)),
};

(async () => {
  const admin = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(process.env.ADMIN_KEYPAIR, "utf8")))
  );
  const connection = new Connection(RPC_URL, "confirmed");
  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(admin), {
    commitment: "confirmed",
  });
  const program = new anchor.Program(idl, provider);
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);

  const existing = await connection.getAccountInfo(config);
  let sig;
  if (!existing) {
    sig = await program.methods
      .initializeConfig(params)
      .accounts({
        admin: admin.publicKey, // must be the program's upgrade authority
        config,
        collateralMint: MUSDC,
        program: program.programId,
        programData: PublicKey.findProgramAddressSync([program.programId.toBuffer()], BPF_UPGRADEABLE)[0],
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    console.log("config initialized", sig);
  } else {
    sig = await program.methods.updateConfig(params).accounts({ admin: admin.publicKey, config }).rpc();
    console.log("config updated", sig);
  }
  const c = await program.account.config.fetch(config);
  console.log({
    config: config.toBase58(),
    admin: c.admin.toBase58(),
    attester: c.attester.toBase58(),
    collateralMint: c.collateralMint.toBase58(),
    bond: `${c.minBond}..${c.maxBond} (${c.bondBps} bps of pool)`,
    quorum: c.minVotes,
    maxExtensions: c.maxExtensions,
    liveness: c.livenessSecs.toString(),
    vote: c.voteSecs.toString(),
    funding: c.marketFundingLamports.toString(),
  });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
