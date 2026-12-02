use anchor_lang::prelude::*;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum Outcome {
    Yes,
    No,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum MarketStatus {
    /// Trading on pm-AMM; nobody has proposed an outcome yet.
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
    pub bond_amount: u64,
    pub liveness_secs: i64,
    pub vote_secs: i64,
    /// Lamports the creator sends to the authority PDA to pay pm-AMM market rent.
    pub market_funding_lamports: u64,
    pub market_count: u64,
    pub juror_count: u64,
    pub bump: u8,
    pub authority_bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct MarketMeta {
    pub pm_market: Pubkey,
    pub market_id: u64,
    pub creator: Pubkey,
    pub yes_mint: Pubkey,
    pub no_mint: Pubkey,
    pub end_ts: i64,
    #[max_len(64)]
    pub question: String,
    #[max_len(280)]
    pub rules: String,
    pub status: MarketStatus,
    // Rules snapshotted at creation so later config changes don't move the goalposts.
    pub bond_amount: u64,
    pub liveness_secs: i64,
    pub vote_secs: i64,
    pub proposer: Pubkey,
    pub proposed_outcome: Outcome,
    pub proposal_ts: i64,
    pub challenger: Pubkey,
    pub dispute_end_ts: i64,
    pub votes_yes: u32,
    pub votes_no: u32,
    pub final_outcome: Outcome,
    pub resolved_ts: i64,
    pub disputed: bool,
    pub juror_pool: u64,
    pub majority_votes: u32,
    pub bump: u8,
    pub escrow_bump: u8,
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
    pub outcome: Outcome,
    pub claimed: bool,
    pub bump: u8,
}
