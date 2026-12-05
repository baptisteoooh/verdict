use anchor_lang::{prelude::*, system_program};
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, Mint, Token, TokenAccount, Transfer},
};

use crate::{
    constants::*,
    error::VerdictError,
    pm_amm,
    state::{Config, Fallback, JurorPolicy, MarketMeta, MarketStatus, Outcome},
};

#[derive(Accounts)]
pub struct CreateMarket<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    /// Data-less PDA, one per market: the pm-AMM `authority` of this market.
    #[account(mut, seeds = [AUTHORITY_SEED, pm_market.key().as_ref()], bump)]
    pub authority: SystemAccount<'info>,
    /// Receives this market's pm-AMM creator fees (pm-AMM pays them to the authority's ATA).
    #[account(
        init,
        payer = creator,
        associated_token::mint = collateral_mint,
        associated_token::authority = authority,
    )]
    pub fee_account: Box<Account<'info, TokenAccount>>,
    #[account(
        init,
        payer = creator,
        space = 8 + MarketMeta::INIT_SPACE,
        seeds = [MARKET_META_SEED, pm_market.key().as_ref()],
        bump
    )]
    pub market_meta: Box<Account<'info, MarketMeta>>,
    /// Holds bonds and the resolution bounty for this market.
    #[account(
        init,
        payer = creator,
        seeds = [ESCROW_SEED, market_meta.key().as_ref()],
        bump,
        token::mint = collateral_mint,
        token::authority = market_meta,
    )]
    pub escrow: Box<Account<'info, TokenAccount>>,
    #[account(address = config.collateral_mint)]
    pub collateral_mint: Box<Account<'info, Mint>>,

    /// CHECK: pm-AMM market PDA, address verified in handler and created by pm-AMM.
    #[account(mut)]
    pub pm_market: UncheckedAccount<'info>,
    /// CHECK: verified in handler, created by pm-AMM.
    #[account(mut)]
    pub yes_mint: UncheckedAccount<'info>,
    /// CHECK: verified in handler, created by pm-AMM.
    #[account(mut)]
    pub no_mint: UncheckedAccount<'info>,
    /// CHECK: verified in handler, created by pm-AMM.
    #[account(mut)]
    pub pm_vault: UncheckedAccount<'info>,
    /// CHECK: verified in handler, created by Metaplex via pm-AMM.
    #[account(mut)]
    pub yes_metadata: UncheckedAccount<'info>,
    /// CHECK: verified in handler, created by Metaplex via pm-AMM.
    #[account(mut)]
    pub no_metadata: UncheckedAccount<'info>,
    /// CHECK: fixed address.
    #[account(address = TOKEN_METADATA_PROGRAM_ID)]
    pub token_metadata_program: UncheckedAccount<'info>,
    /// CHECK: fixed address.
    #[account(address = PM_AMM_PROGRAM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

pub fn handle_create_market(
    ctx: Context<CreateMarket>,
    market_id: u64,
    end_ts: i64,
    question: String,
    rules: String,
    initial_price_bps: u16,
    fallback: Outcome,
    verified_jurors_only: bool,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    require!(
        end_ts > now.checked_add(PM_AMM_MIN_DURATION_SECS).ok_or(VerdictError::MathOverflow)?,
        VerdictError::MarketTooShort
    );
    require!(
        !question.is_empty() && question.len() <= MAX_QUESTION_LEN,
        VerdictError::InvalidQuestion
    );
    require!(rules.len() <= MAX_RULES_LEN, VerdictError::RulesTooLong);

    // Every pm-AMM account must be exactly the PDA pm-AMM will derive.
    let (expected_market, _) = pm_amm::market_pda(market_id);
    let pm_market_key = ctx.accounts.pm_market.key();
    require_keys_eq!(pm_market_key, expected_market, VerdictError::BadPmAmmAccount);
    let yes_mint = pm_amm::yes_mint_pda(&pm_market_key);
    let no_mint = pm_amm::no_mint_pda(&pm_market_key);
    let pm_vault = pm_amm::vault_pda(&pm_market_key);
    require_keys_eq!(ctx.accounts.yes_mint.key(), yes_mint, VerdictError::BadPmAmmAccount);
    require_keys_eq!(ctx.accounts.no_mint.key(), no_mint, VerdictError::BadPmAmmAccount);
    require_keys_eq!(ctx.accounts.pm_vault.key(), pm_vault, VerdictError::BadPmAmmAccount);
    require_keys_eq!(
        ctx.accounts.yes_metadata.key(),
        pm_amm::metadata_pda(&yes_mint),
        VerdictError::BadPmAmmAccount
    );
    require_keys_eq!(
        ctx.accounts.no_metadata.key(),
        pm_amm::metadata_pda(&no_mint),
        VerdictError::BadPmAmmAccount
    );

    // Creator funds this market's authority PDA so it can pay pm-AMM's rent.
    let funding = ctx.accounts.config.market_funding_lamports;
    if funding > 0 {
        system_program::transfer(
            CpiContext::new(
                system_program::ID,
                system_program::Transfer {
                    from: ctx.accounts.creator.to_account_info(),
                    to: ctx.accounts.authority.to_account_info(),
                },
            ),
            funding,
        )?;
    }

    let authority_bump = ctx.bumps.authority;
    let seeds: &[&[u8]] = &[AUTHORITY_SEED, pm_market_key.as_ref(), &[authority_bump]];
    let authority_info = ctx.accounts.authority.to_account_info();
    let pm_market_info = ctx.accounts.pm_market.to_account_info();
    let collateral_info = ctx.accounts.collateral_mint.to_account_info();
    let yes_info = ctx.accounts.yes_mint.to_account_info();
    let no_info = ctx.accounts.no_mint.to_account_info();
    let vault_info = ctx.accounts.pm_vault.to_account_info();
    let yes_md_info = ctx.accounts.yes_metadata.to_account_info();
    let no_md_info = ctx.accounts.no_metadata.to_account_info();
    let tmp_info = ctx.accounts.token_metadata_program.to_account_info();
    let sys_info = ctx.accounts.system_program.to_account_info();
    let tok_info = ctx.accounts.token_program.to_account_info();
    let rent_info = ctx.accounts.rent.to_account_info();
    let pm_info = ctx.accounts.pm_amm_program.to_account_info();
    pm_amm::initialize_market(
        pm_amm::InitializeMarketAccounts {
            authority: &authority_info,
            market: &pm_market_info,
            collateral_mint: &collateral_info,
            yes_mint: &yes_info,
            no_mint: &no_info,
            vault: &vault_info,
            yes_metadata: &yes_md_info,
            no_metadata: &no_md_info,
            token_metadata_program: &tmp_info,
            system_program: &sys_info,
            token_program: &tok_info,
            rent: &rent_info,
            pm_amm_program: &pm_info,
        },
        market_id,
        end_ts,
        &question,
        initial_price_bps,
        &[seeds],
    )?;

    let config = &mut ctx.accounts.config;
    config.market_count = config.market_count.checked_add(1).ok_or(VerdictError::MathOverflow)?;

    let meta = &mut ctx.accounts.market_meta;
    meta.pm_market = pm_market_key;
    meta.market_id = market_id;
    meta.creator = ctx.accounts.creator.key();
    meta.yes_mint = yes_mint;
    meta.no_mint = no_mint;
    meta.pm_vault = pm_vault;
    meta.end_ts = end_ts;
    meta.question = question;
    meta.rules = rules;
    meta.status = MarketStatus::Open;
    meta.min_bond = config.min_bond;
    meta.max_bond = config.max_bond;
    meta.bond_bps = config.bond_bps;
    meta.liveness_secs = config.liveness_secs;
    meta.vote_secs = config.vote_secs;
    meta.min_votes = config.min_votes;
    meta.max_extensions = config.max_extensions;
    meta.bond_amount = 0;
    meta.proposer = Pubkey::default();
    meta.proposed_outcome = Outcome::Yes;
    meta.proposal_ts = 0;
    meta.challenger = Pubkey::default();
    meta.dispute_end_ts = 0;
    meta.votes_yes = 0;
    meta.votes_no = 0;
    meta.round = 0;
    meta.extensions = 0;
    meta.final_outcome = Outcome::Yes;
    meta.resolved_ts = 0;
    meta.disputed = false;
    meta.bounty = 0;
    meta.juror_pool = 0;
    meta.majority_votes = 0;
    meta.bump = ctx.bumps.market_meta;
    meta.escrow_bump = ctx.bumps.escrow;
    meta.authority_bump = authority_bump;
    meta.fallback = match fallback {
        Outcome::Yes => Fallback::Yes,
        Outcome::No => Fallback::No,
    };
    meta.juror_policy = if verified_jurors_only {
        JurorPolicy::VerifiedOnly
    } else {
        JurorPolicy::AnyRegistered
    };
    Ok(())
}

// ------------------------------------------------------------- fund_bounty

#[derive(Accounts)]
pub struct FundBounty<'info> {
    pub funder: Signer<'info>,
    #[account(
        mut,
        seeds = [MARKET_META_SEED, market_meta.pm_market.as_ref()],
        bump = market_meta.bump
    )]
    pub market_meta: Box<Account<'info, MarketMeta>>,
    #[account(mut, seeds = [ESCROW_SEED, market_meta.key().as_ref()], bump = market_meta.escrow_bump)]
    pub escrow: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = escrow.mint, token::authority = funder)]
    pub funder_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Anyone (typically the creator) can add a resolution bounty, paid to whoever
/// resolves the market honestly (undisputed proposer, or majority jurors).
pub fn handle_fund_bounty(ctx: Context<FundBounty>, amount: u64) -> Result<()> {
    require!(
        ctx.accounts.market_meta.status != MarketStatus::Resolved,
        VerdictError::WrongStatus
    );
    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.funder_token.to_account_info(),
                to: ctx.accounts.escrow.to_account_info(),
                authority: ctx.accounts.funder.to_account_info(),
            },
        ),
        amount,
    )?;
    let meta = &mut ctx.accounts.market_meta;
    meta.bounty = meta.bounty.checked_add(amount).ok_or(VerdictError::MathOverflow)?;
    Ok(())
}
