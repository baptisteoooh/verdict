//! Verdict — trustworthy resolution for pm-AMM prediction markets.
//!
//! Markets are created through Verdict, which becomes their pm-AMM resolution
//! authority. Outcomes are settled optimistically (bonded proposal + challenge
//! window); challenged outcomes go to a jury of World ID–verified humans who
//! hold no position in the market.
pub mod constants;
pub mod error;
pub mod instructions;
pub mod pm_amm;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("HiZzt41prTZDfDNpb4SzkbC7zRiioL3SAKpxieT6agau");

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
    ) -> Result<()> {
        instructions::create_market::handle_create_market(
            ctx,
            market_id,
            end_ts,
            question,
            rules,
            initial_price_bps,
        )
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

    pub fn register_juror(ctx: Context<RegisterJuror>, nullifier_hash: [u8; 32]) -> Result<()> {
        instructions::jury::handle_register_juror(ctx, nullifier_hash)
    }

    pub fn vote(ctx: Context<CastVote>, outcome: Outcome) -> Result<()> {
        instructions::jury::handle_vote(ctx, outcome)
    }

    pub fn claim_juror_reward(ctx: Context<ClaimJurorReward>) -> Result<()> {
        instructions::jury::handle_claim_juror_reward(ctx)
    }
}
