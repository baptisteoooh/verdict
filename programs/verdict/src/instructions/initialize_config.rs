use anchor_lang::prelude::*;
use anchor_spl::token::Mint;

use crate::{
    constants::*,
    error::VerdictError,
    program::Verdict,
    state::{Config, PendingAttester},
};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct ConfigParams {
    pub attester: Pubkey,
    pub min_bond: u64,
    pub max_bond: u64,
    pub bond_bps: u16,
    pub liveness_secs: i64,
    pub vote_secs: i64,
    pub min_votes: u32,
    pub max_extensions: u8,
    pub market_funding_lamports: u64,
}

impl ConfigParams {
    pub fn validate(&self) -> Result<()> {
        require!(
            self.min_bond > 0
                && self.max_bond >= self.min_bond
                && self.bond_bps <= 10_000
                && self.liveness_secs > 0
                && self.liveness_secs <= MAX_WINDOW_SECS
                && self.vote_secs > 0
                && self.vote_secs <= MAX_WINDOW_SECS
                && self.min_votes >= 1
                && self.max_extensions <= MAX_EXTENSIONS_CAP,
            VerdictError::InvalidParams
        );
        Ok(())
    }

    fn apply(&self, config: &mut Config) {
        config.attester = self.attester;
        config.min_bond = self.min_bond;
        config.max_bond = self.max_bond;
        config.bond_bps = self.bond_bps;
        config.liveness_secs = self.liveness_secs;
        config.vote_secs = self.vote_secs;
        config.min_votes = self.min_votes;
        config.max_extensions = self.max_extensions;
        config.market_funding_lamports = self.market_funding_lamports;
    }
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    /// Must be the program's upgrade authority, so nobody can front-run initialization.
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
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ VerdictError::NotUpgradeAuthority)]
    pub program: Program<'info, Verdict>,
    #[account(constraint = program_data.upgrade_authority_address == Some(admin.key()) @ VerdictError::NotUpgradeAuthority)]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

pub fn handle_initialize_config(ctx: Context<InitializeConfig>, params: ConfigParams) -> Result<()> {
    params.validate()?;
    let config = &mut ctx.accounts.config;
    config.admin = ctx.accounts.admin.key();
    config.collateral_mint = ctx.accounts.collateral_mint.key();
    params.apply(config);
    config.market_count = 0;
    config.juror_count = 0;
    config.bump = ctx.bumps.config;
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

/// Admin can tune parameters for future markets. Existing markets keep their snapshot. The
/// attester, which decides who may sit on juries, only changes through a delayed schedule.
pub fn handle_update_config(ctx: Context<UpdateConfig>, params: ConfigParams) -> Result<()> {
    params.validate()?;
    require_keys_eq!(
        params.attester,
        ctx.accounts.config.attester,
        VerdictError::AttesterChangeNeedsDelay
    );
    params.apply(&mut ctx.accounts.config);
    Ok(())
}

#[derive(Accounts)]
pub struct ProposeAttester<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ VerdictError::Unauthorized)]
    pub config: Account<'info, Config>,
    /// One pending change at a time: apply it before scheduling another.
    #[account(
        init,
        payer = admin,
        space = 8 + PendingAttester::INIT_SPACE,
        seeds = [PENDING_ATTESTER_SEED],
        bump
    )]
    pub pending: Account<'info, PendingAttester>,
    pub system_program: Program<'info, System>,
}

pub fn handle_propose_attester(ctx: Context<ProposeAttester>, new_attester: Pubkey) -> Result<()> {
    let pending = &mut ctx.accounts.pending;
    pending.new_attester = new_attester;
    pending.effective_ts = Clock::get()?
        .unix_timestamp
        .checked_add(ATTESTER_CHANGE_DELAY_SECS)
        .ok_or(VerdictError::MathOverflow)?;
    pending.bump = ctx.bumps.pending;
    Ok(())
}

#[derive(Accounts)]
pub struct ApplyAttester<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ VerdictError::Unauthorized)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [PENDING_ATTESTER_SEED], bump = pending.bump, close = admin)]
    pub pending: Account<'info, PendingAttester>,
}

pub fn handle_apply_attester(ctx: Context<ApplyAttester>) -> Result<()> {
    require!(
        Clock::get()?.unix_timestamp >= ctx.accounts.pending.effective_ts,
        VerdictError::AttesterChangeNotDue
    );
    ctx.accounts.config.attester = ctx.accounts.pending.new_attester;
    Ok(())
}
