use anchor_lang::prelude::*;
use anchor_spl::token::Mint;

use crate::{constants::*, error::VerdictError, state::Config};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct ConfigParams {
    pub attester: Pubkey,
    pub bond_amount: u64,
    pub liveness_secs: i64,
    pub vote_secs: i64,
    pub market_funding_lamports: u64,
}

impl ConfigParams {
    pub fn validate(&self) -> Result<()> {
        require!(
            self.liveness_secs > 0 && self.vote_secs > 0 && self.bond_amount > 0,
            VerdictError::InvalidTiming
        );
        Ok(())
    }
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        init,
        payer = admin,
        space = 8 + Config::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump
    )]
    pub config: Account<'info, Config>,
    pub collateral_mint: Account<'info, Mint>,
    pub system_program: Program<'info, System>,
}

pub fn handle_initialize_config(ctx: Context<InitializeConfig>, params: ConfigParams) -> Result<()> {
    params.validate()?;
    let (_, authority_bump) = Pubkey::find_program_address(&[AUTHORITY_SEED], ctx.program_id);
    let config = &mut ctx.accounts.config;
    config.admin = ctx.accounts.admin.key();
    config.attester = params.attester;
    config.collateral_mint = ctx.accounts.collateral_mint.key();
    config.bond_amount = params.bond_amount;
    config.liveness_secs = params.liveness_secs;
    config.vote_secs = params.vote_secs;
    config.market_funding_lamports = params.market_funding_lamports;
    config.market_count = 0;
    config.juror_count = 0;
    config.bump = ctx.bumps.config;
    config.authority_bump = authority_bump;
    Ok(())
}

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = admin @ VerdictError::Unauthorized
    )]
    pub config: Account<'info, Config>,
}

/// Admin can tune timings/bond for future markets. Existing markets keep their snapshot.
pub fn handle_update_config(ctx: Context<UpdateConfig>, params: ConfigParams) -> Result<()> {
    params.validate()?;
    let config = &mut ctx.accounts.config;
    config.attester = params.attester;
    config.bond_amount = params.bond_amount;
    config.liveness_secs = params.liveness_secs;
    config.vote_secs = params.vote_secs;
    config.market_funding_lamports = params.market_funding_lamports;
    Ok(())
}
