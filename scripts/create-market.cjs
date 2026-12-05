// Create a Verdict market on devnet (CPI into pm-AMM). Usage:
//   ADMIN_KEYPAIR=... node create-market.cjs "Question?" "Rules" <durationSecs> [initialPriceBps] [fallback yes|no]
const fs = require("fs");
const crypto = require("crypto");
const anchor = require("@anchor-lang/core");
const {
  Connection, Keypair, PublicKey, SystemProgram, ComputeBudgetProgram, SYSVAR_RENT_PUBKEY,
} = require("@solana/web3.js");

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const PM_AMM = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const METAPLEX = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
const TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const idl = JSON.parse(fs.readFileSync(process.env.IDL_PATH || "./verdict.json", "utf8"));

const [question, rules = "", duration = "420", priceBps = "5000", fallback = "no"] = process.argv.slice(2);

(async () => {
  const creator = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(process.env.ADMIN_KEYPAIR, "utf8")))
  );
  const connection = new Connection(RPC_URL, "confirmed");
  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(creator), { commitment: "confirmed" });
  const program = new anchor.Program(idl, provider);
  const pid = program.programId;
  const pda = (seeds, p = pid) => PublicKey.findProgramAddressSync(seeds, p)[0];

  const marketId = new anchor.BN(crypto.randomBytes(6).toString("hex"), 16);
  const pmMarket = pda([Buffer.from("market"), marketId.toArrayLike(Buffer, "le", 8)], PM_AMM);
  const yesMint = pda([Buffer.from("yes_mint"), pmMarket.toBuffer()], PM_AMM);
  const noMint = pda([Buffer.from("no_mint"), pmMarket.toBuffer()], PM_AMM);
  const md = (m) => pda([Buffer.from("metadata"), METAPLEX.toBuffer(), m.toBuffer()], METAPLEX);
  const config = pda([Buffer.from("config")]);
  const cfg = await program.account.config.fetch(config);
  const marketMeta = pda([Buffer.from("meta"), pmMarket.toBuffer()]);
  // One resolution-authority PDA per market; its mUSDC ATA collects pm-AMM creator fees.
  const authority = pda([Buffer.from("authority"), pmMarket.toBuffer()]);
  const feeAccount = pda([authority.toBuffer(), TOKEN.toBuffer(), cfg.collateralMint.toBuffer()], ATA);
  const endTs = new anchor.BN(Math.floor(Date.now() / 1000) + Number(duration));

  const sig = await program.methods
    .createMarket(marketId, endTs, question, rules, Number(priceBps), fallback === "yes" ? { yes: {} } : { no: {} })
    .accounts({
      creator: creator.publicKey,
      config,
      authority,
      feeAccount,
      marketMeta,
      escrow: pda([Buffer.from("escrow"), marketMeta.toBuffer()]),
      collateralMint: cfg.collateralMint,
      pmMarket,
      yesMint,
      noMint,
      pmVault: pda([Buffer.from("vault"), pmMarket.toBuffer()], PM_AMM),
      yesMetadata: md(yesMint),
      noMetadata: md(noMint),
      tokenMetadataProgram: METAPLEX,
      pmAmmProgram: PM_AMM,
      tokenProgram: TOKEN,
      associatedTokenProgram: ATA,
      systemProgram: SystemProgram.programId,
      rent: SYSVAR_RENT_PUBKEY,
    })
    .preInstructions([ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 })])
    .rpc();
  const info = await connection.getAccountInfo(pmMarket);
  console.log({
    sig,
    marketId: marketId.toString(),
    pmMarket: pmMarket.toBase58(),
    marketMeta: marketMeta.toBase58(),
    pmAuthority: new PublicKey(info.data.subarray(8, 40)).toBase58(),
    verdictAuthority: authority.toBase58(),
    feeAccount: feeAccount.toBase58(),
    endTs: endTs.toString(),
  });
})().catch((e) => {
  console.error(e.logs || e);
  process.exit(1);
});
