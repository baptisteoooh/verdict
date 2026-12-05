//! Verdict — trustworthy resolution for pm-AMM prediction markets.
//!
//! Markets are created through Verdict, which becomes their pm-AMM resolution
//! authority (one PDA per market). Outcomes are settled optimistically: a
//! verified human proposes with a bond scaled to the pool, anyone verified can
//! challenge with an equal bond, and disputes go to a quorum of World ID–verified
//! jurors registered before the proposal and holding no position in the market.
//! The market's own trading fees fund the honest resolver.
pub mod constants;
pub mod error;
pub mod instructions;
pub mod pm_amm;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po");

#[program]
pub mod verdict {
    use super::*;

    pub fn initialize_config(ctx: Context<InitializeConfig>, params: ConfigParams) -> Result<()> {
        instructions::initialize_config::handle_initialize_config(ctx, params)
    }

    pub fn update_config(ctx: Context<UpdateConfig>, params: ConfigParams) -> Result<()> {
        instructions::initialize_config::handle_update_config(ctx, params)
    }

    pub fn create_market(
        ctx: Context<CreateMarket>,
        market_id: u64,
        end_ts: i64,
        question: String,
        rules: String,
        initial_price_bps: u16,
        fallback: Outcome,
        verified_jurors_only: bool,
    ) -> Result<()> {
        instructions::create_market::handle_create_market(
            ctx,
            market_id,
            end_ts,
            question,
            rules,
            initial_price_bps,
            fallback,
            verified_jurors_only,
        )
    }

    pub fn fund_bounty(ctx: Context<FundBounty>, amount: u64) -> Result<()> {
        instructions::create_market::handle_fund_bounty(ctx, amount)
    }

    pub fn propose(ctx: Context<Propose>, outcome: Outcome) -> Result<()> {
        instructions::resolution::handle_propose(ctx, outcome)
    }

    pub fn challenge(ctx: Context<Challenge>) -> Result<()> {
        instructions::resolution::handle_challenge(ctx)
    }

    pub fn finalize(ctx: Context<Finalize>) -> Result<()> {
        instructions::resolution::handle_finalize(ctx)
    }

    pub fn abort_dispute(ctx: Context<AbortDispute>) -> Result<()> {
        instructions::resolution::handle_abort_dispute(ctx)
    }

    pub fn register_juror(
        ctx: Context<RegisterJuror>,
        nullifier_hash: [u8; 32],
        proof: Vec<u8>,
    ) -> Result<()> {
        instructions::jury::handle_register_juror(ctx, nullifier_hash, proof)
    }

    pub fn mark_verified(ctx: Context<MarkVerified>) -> Result<()> {
        instructions::jury::handle_mark_verified(ctx)
    }

    pub fn propose_attester(ctx: Context<ProposeAttester>, new_attester: Pubkey) -> Result<()> {
        instructions::initialize_config::handle_propose_attester(ctx, new_attester)
    }

    pub fn apply_attester(ctx: Context<ApplyAttester>) -> Result<()> {
        instructions::initialize_config::handle_apply_attester(ctx)
    }

    pub fn vote(ctx: Context<CastVote>, outcome: Outcome) -> Result<()> {
        instructions::jury::handle_vote(ctx, outcome)
    }

    pub fn claim_juror_reward(ctx: Context<ClaimJurorReward>) -> Result<()> {
        instructions::jury::handle_claim_juror_reward(ctx)
    }
}
