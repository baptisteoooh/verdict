use anchor_lang::prelude::*;

#[constant]
pub const CONFIG_SEED: &[u8] = b"config";
#[constant]
pub const AUTHORITY_SEED: &[u8] = b"authority";
#[constant]
pub const MARKET_META_SEED: &[u8] = b"meta";
#[constant]
pub const ESCROW_SEED: &[u8] = b"escrow";
#[constant]
pub const NULLIFIER_SEED: &[u8] = b"nullifier";
#[constant]
pub const JUROR_SEED: &[u8] = b"juror";
#[constant]
pub const VOTE_SEED: &[u8] = b"vote";
#[constant]
pub const VERIFIED_SEED: &[u8] = b"verified";
#[constant]
pub const PENDING_ATTESTER_SEED: &[u8] = b"pending-attester";

/// PREDICT pm-AMM program (same id on devnet and mainnet).
pub const PM_AMM_PROGRAM_ID: Pubkey = pubkey!("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
/// Metaplex Token Metadata program (pm-AMM creates YES/NO metadata).
pub const TOKEN_METADATA_PROGRAM_ID: Pubkey =
    pubkey!("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

/// pm-AMM requires markets to last strictly longer than this.
pub const PM_AMM_MIN_DURATION_SECS: i64 = 300;
/// pm-AMM market names are a fixed 64-byte array.
pub const MAX_QUESTION_LEN: usize = 64;
pub const MAX_RULES_LEN: usize = 280;

/// Anchor discriminators of the pm-AMM instructions we call (from its IDL).
pub const IX_INITIALIZE_MARKET: [u8; 8] = [35, 35, 189, 193, 155, 48, 170, 203];
pub const IX_RESOLVE_MARKET: [u8; 8] = [155, 23, 80, 173, 46, 74, 23, 239];

/// Bounds on admin-tunable parameters.
pub const MAX_WINDOW_SECS: i64 = 30 * 24 * 3600;
pub const MAX_EXTENSIONS_CAP: u8 = 5;
/// Max bytes of World ID proof published on-chain at juror registration.
pub const MAX_PROOF_LEN: usize = 512;
/// Share of each bond burned when a dispute is aborted, so that forcing "no decision" over and
/// over is never free. Burned rather than added to the bounty: a bounty that grows with every
/// stall would reward whoever caused the stall and then re-proposed the truth.
pub const ABORT_PENALTY_BPS: u64 = 2_000;
/// A new attester takes effect only this long after the admin schedules it, so jurors and
/// market creators see the change coming on-chain before it can register anyone.
pub const ATTESTER_CHANGE_DELAY_SECS: i64 = 2 * 24 * 3600;
/// After this many aborted disputes a market stops taking proposals and settles to the answer
/// its creator chose at creation. Without it, a market that never finds enough eligible jurors
/// would stay unresolved forever.
pub const FALLBACK_AFTER_ABORTS: u8 = 2;
/// A juror may hold up to this many YES or NO base units (1 token at pm-AMM's 6 decimals) and
/// still vote: anyone can send a few tokens to a juror, and an exact zero let that keep jurors
/// off a jury for a fraction of a cent.
pub const JUROR_DUST_MAX: u64 = 1_000_000;
/// Above the dust floor, a juror's stake on either side may reach a tenth of the bond. Keeping
/// a juror off a big market then costs real money, and the stake stays small next to the
/// juror's share of the loser's bond.
pub const JUROR_STAKE_BOND_DIVISOR: u64 = 10;
