use anchor_lang::prelude::*;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum Outcome {
    Yes,
    No,
}

/// What a market settles to when its disputes keep ending without a decision, chosen by the
/// creator before anyone trades. `Unset` is how markets created before this field read it (their
/// spare bytes are zero): they keep the old behaviour of reopening after every aborted dispute.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum Fallback {
    Unset,
    Yes,
    No,
}

impl Fallback {
    pub fn outcome(self) -> Option<Outcome> {
        match self {
            Fallback::Unset => None,
            Fallback::Yes => Some(Outcome::Yes),
            Fallback::No => Some(Outcome::No),
        }
    }
}

/// Who may sit on a market's jury. `AnyRegistered` (0) is how older markets read it.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum JurorPolicy {
    /// Any registered juror, including demo jurors registered without a real World ID proof.
    AnyRegistered,
    /// Only jurors whose World ID proof the attester verified (they hold a `VerifiedHuman`).
    VerifiedOnly,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum MarketStatus {
    /// Trading on pm-AMM; nobody has proposed an outcome yet (or a failed dispute reopened it).
    Open,
    /// An outcome was proposed with a bond; challenge window running.
    Proposed,
    /// The proposal was challenged; jurors are voting.
    Disputed,
    /// pm-AMM market resolved through Verdict.
    Resolved,
}

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    /// Server key that co-signs juror registration after verifying a World ID proof.
    pub attester: Pubkey,
    pub collateral_mint: Pubkey,
    /// Bond = clamp(vault_balance * bond_bps / 10_000, min_bond, max_bond).
    pub min_bond: u64,
    pub max_bond: u64,
    pub bond_bps: u16,
    pub liveness_secs: i64,
    pub vote_secs: i64,
    /// Minimum number of votes for a dispute to be decided.
    pub min_votes: u32,
    /// How many times a dispute without a decision can be extended before it is aborted.
    pub max_extensions: u8,
    /// Lamports the creator sends to the market's authority PDA to pay pm-AMM market rent.
    pub market_funding_lamports: u64,
    pub market_count: u64,
    pub juror_count: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct MarketMeta {
    pub pm_market: Pubkey,
    pub market_id: u64,
    pub creator: Pubkey,
    pub yes_mint: Pubkey,
    pub no_mint: Pubkey,
    pub pm_vault: Pubkey,
    pub end_ts: i64,
    #[max_len(64)]
    pub question: String,
    #[max_len(280)]
    pub rules: String,
    pub status: MarketStatus,
    // Rules snapshotted at creation so later config changes don't move the goalposts.
    pub min_bond: u64,
    pub max_bond: u64,
    pub bond_bps: u16,
    pub liveness_secs: i64,
    pub vote_secs: i64,
    pub min_votes: u32,
    pub max_extensions: u8,
    /// Bond of the current proposal (snapshotted when proposed).
    pub bond_amount: u64,
    pub proposer: Pubkey,
    pub proposed_outcome: Outcome,
    pub proposal_ts: i64,
    pub challenger: Pubkey,
    pub dispute_end_ts: i64,
    pub votes_yes: u32,
    pub votes_no: u32,
    /// Incremented each time a dispute is aborted; votes are scoped to a round.
    pub round: u8,
    pub extensions: u8,
    pub final_outcome: Outcome,
    pub resolved_ts: i64,
    pub disputed: bool,
    /// Resolution bounty held in escrow: creator/anyone top-ups + swept pm-AMM creator fees.
    pub bounty: u64,
    pub juror_pool: u64,
    pub majority_votes: u32,
    pub bump: u8,
    pub escrow_bump: u8,
    pub authority_bump: u8,
    /// Appended last so that markets created before it still deserialize (as `Unset`).
    pub fallback: Fallback,
    /// Appended after `fallback` for the same reason; older markets read `AnyRegistered`.
    pub juror_policy: JurorPolicy,
}

impl MarketMeta {
    /// The answer this market must now settle to: set once its disputes have been aborted
    /// `FALLBACK_AFTER_ABORTS` times. No new proposal is taken after that.
    pub fn fallback_due(&self) -> Option<Outcome> {
        if self.status == MarketStatus::Open && self.round >= crate::constants::FALLBACK_AFTER_ABORTS {
            self.fallback.outcome()
        } else {
            None
        }
    }
}

/// Marks a juror whose World ID proof the attester actually verified. Demo jurors (registered
/// while the server simulates World ID) never get one, so a market can keep them off its jury.
#[account]
#[derive(InitSpace)]
pub struct VerifiedHuman {
    pub wallet: Pubkey,
    pub verified_ts: i64,
    pub bump: u8,
}

/// An attester change the admin scheduled; anyone sees it on-chain before it takes effect.
#[account]
#[derive(InitSpace)]
pub struct PendingAttester {
    pub new_attester: Pubkey,
    pub effective_ts: i64,
    pub bump: u8,
}

/// One per World ID nullifier: a human can register only one juror wallet.
#[account]
#[derive(InitSpace)]
pub struct Nullifier {
    pub wallet: Pubkey,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Juror {
    pub wallet: Pubkey,
    pub nullifier_hash: [u8; 32],
    pub registered_ts: i64,
    pub votes_cast: u32,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Vote {
    pub market_meta: Pubkey,
    pub juror: Pubkey,
    pub round: u8,
    pub outcome: Outcome,
    pub claimed: bool,
    pub bump: u8,
}

#[event]
pub struct JurorRegistered {
    pub wallet: Pubkey,
    pub nullifier_hash: [u8; 32],
    /// The World ID proof the attester verified, published so anyone can audit the attestation.
    pub proof: Vec<u8>,
}

#[event]
pub struct MarketResolved {
    pub market_meta: Pubkey,
    pub pm_market: Pubkey,
    pub outcome: Outcome,
    pub disputed: bool,
    pub votes_yes: u32,
    pub votes_no: u32,
}

#[event]
pub struct DisputeAborted {
    pub market_meta: Pubkey,
    pub round: u8,
    pub votes_yes: u32,
    pub votes_no: u32,
}
