// Upgrade the Verdict program from a local .so through the upgradeable BPF loader, without the
// Solana CLI's local ELF check (CLI 3.x can't parse SBPF v3, which devnet now requires).
// Usage (WSL): node upgrade-program.cjs <program.so> <programId> <authority-keypair.json> [rpc]
const fs = require("fs");
const {
  Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction,
  SYSVAR_RENT_PUBKEY, SYSVAR_CLOCK_PUBKEY, sendAndConfirmTransaction,
} = require("@solana/web3.js");

const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const [soPath, programIdStr, authPath, rpc = "https://api.devnet.solana.com"] = process.argv.slice(2);
const so = fs.readFileSync(soPath);
const programId = new PublicKey(programIdStr);
const authority = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(authPath, "utf8"))));
const connection = new Connection(rpc, "confirmed");
const HEADER = 37; // UpgradeableLoaderState::Buffer { authority_address: Option<Pubkey> }
const CHUNK = 900;

const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };

async function main() {
  const buffer = Keypair.generate();
  const space = HEADER + so.length;
  const lamports = await connection.getMinimumBalanceForRentExemption(space);
  console.log(`buffer ${buffer.publicKey.toBase58()} (${space} bytes, ${lamports / 1e9} SOL)`);
  await sendAndConfirmTransaction(connection, new Transaction().add(
    SystemProgram.createAccount({ fromPubkey: authority.publicKey, newAccountPubkey: buffer.publicKey, lamports, space, programId: LOADER }),
    new TransactionInstruction({
      programId: LOADER,
      keys: [
        { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
        { pubkey: authority.publicKey, isSigner: false, isWritable: false },
      ],
      data: u32(0), // InitializeBuffer
    }),
  ), [authority, buffer]);

  const offsets = [];
  for (let o = 0; o < so.length; o += CHUNK) offsets.push(o);
  let done = 0;
  const writeAt = async (o) => {
    const bytes = so.subarray(o, o + CHUNK);
    const ix = new TransactionInstruction({
      programId: LOADER,
      keys: [
        { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
        { pubkey: authority.publicKey, isSigner: true, isWritable: false },
      ],
      data: Buffer.concat([u32(1), u32(o), u64(bytes.length), bytes]), // Write
    });
    for (let attempt = 0; ; attempt++) {
      try {
        await sendAndConfirmTransaction(connection, new Transaction().add(ix), [authority]);
        break;
      } catch (e) {
        if (attempt >= 12) throw e;
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
    if (++done % 50 === 0) console.log(`written ${done}/${offsets.length}`);
  };
  for (let i = 0; i < offsets.length; i += 4) await Promise.all(offsets.slice(i, i + 4).map(writeAt));

  const onchain = (await connection.getAccountInfo(buffer.publicKey)).data.subarray(HEADER);
  if (!onchain.equals(so)) throw new Error("buffer content mismatch");
  console.log("buffer verified");

  const [programData] = PublicKey.findProgramAddressSync([programId.toBuffer()], LOADER);
  const sig = await sendAndConfirmTransaction(connection, new Transaction().add(new TransactionInstruction({
    programId: LOADER,
    keys: [
      { pubkey: programData, isSigner: false, isWritable: true },
      { pubkey: programId, isSigner: false, isWritable: true },
      { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
      { pubkey: authority.publicKey, isSigner: false, isWritable: true }, // spill: buffer rent back
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: authority.publicKey, isSigner: true, isWritable: false },
    ],
    data: u32(3), // Upgrade
  })), [authority]);
  console.log("upgraded:", sig);
}

main().catch((e) => { console.error("FAILED:", e.message, e.logs ?? ""); process.exit(1); });
