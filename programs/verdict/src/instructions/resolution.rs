//! Optimistic resolution: propose -> (challenge) -> finalize.
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::{
    constants::*,
    error::VerdictError,
    pm_amm,
    state::{Config, MarketMeta, MarketStatus, Outcome},
};

fn deposit_bond<'info>(
    from: &Account<'info, TokenAccount>,
    to: &Account<'info, TokenAccount>,
    owner: &Signer<'info>,
    token_program: &Program<'info, Token>,
    amount: u64,
) -> Result<()> {
    token::transfer(
        CpiContext::new(
            token_program.key(),
            Transfer {
                from: from.to_account_info(),
                to: to.to_account_info(),
                authority: owner.to_account_info(),
            },
        ),
        amount,
    )
}

pub(crate) fn pay_from_escrow<'info>(
    meta: &Account<'info, MarketMeta>,
    escrow: &Account<'info, TokenAccount>,
    to: &Account<'info, TokenAccount>,
    token_program: &Program<'info, Token>,
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let pm_market = meta.pm_market;
    let seeds: &[&[u8]] = &[MARKET_META_SEED, pm_market.as_ref(), &[meta.bump]];
    token::transfer(
        CpiContext::new_with_signer(
            token_program.key(),
            Transfer {
                from: escrow.to_account_info(),
                to: to.to_account_info(),
                authority: meta.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )
}

// ---------------------------------------------------------------- propose

#[derive(Accounts)]
pub struct Propose<'info> {
    #[account(mut)]
    pub proposer: Signer<'info>,
    #[account(
        mut,
        seeds = [MARKET_META_SEED, market_meta.pm_market.as_ref()],
        bump = market_meta.bump
    )]
    pub market_meta: Box<Account<'info, MarketMeta>>,
    #[account(mut, seeds = [ESCROW_SEED, market_meta.key().as_ref()], bump = market_meta.escrow_bump)]
    pub escrow: Box<Account<'info, TokenAccount>>,
    #[account(
        mut,
        token::mint = escrow.mint,
        token::authority = proposer,
    )]
    pub proposer_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_propose(ctx: Context<Propose>, outcome: Outcome) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let meta = &mut ctx.accounts.market_meta;
    require!(meta.status == MarketStatus::Open, VerdictError::WrongStatus);
    require!(now >= meta.end_ts, VerdictError::MarketNotEnded);

    deposit_bond(
        &ctx.accounts.proposer_token,
        &ctx.accounts.escrow,
        &ctx.accounts.proposer,
        &ctx.accounts.token_program,
        meta.bond_amount,
    )?;

    meta.status = MarketStatus::Proposed;
    meta.proposer = ctx.accounts.proposer.key();
    meta.proposed_outcome = outcome;
    meta.proposal_ts = now;
    Ok(())
}

// -------------------------------------------------------------- challenge

#[derive(Accounts)]
pub struct Challenge<'info> {
    #[account(mut)]
    pub challenger: Signer<'info>,
    #[account(
        mut,
        seeds = [MARKET_META_SEED, market_meta.pm_market.as_ref()],
        bump = market_meta.bump
    )]
    pub market_meta: Box<Account<'info, MarketMeta>>,
    #[account(mut, seeds = [ESCROW_SEED, market_meta.key().as_ref()], bump = market_meta.escrow_bump)]
    pub escrow: Box<Account<'info, TokenAccount>>,
    #[account(
        mut,
        token::mint = escrow.mint,
        token::authority = challenger,
    )]
    pub challenger_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_challenge(ctx: Context<Challenge>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let meta = &mut ctx.accounts.market_meta;
    require!(meta.status == MarketStatus::Proposed, VerdictError::WrongStatus);
    require!(
        now < meta.proposal_ts + meta.liveness_secs,
        VerdictError::ChallengeWindowClosed
    );
    require_keys_neq!(
        ctx.accounts.challenger.key(),
        meta.proposer,
        VerdictError::SelfChallenge
    );

    deposit_bond(
        &ctx.accounts.challenger_token,
        &ctx.accounts.escrow,
        &ctx.accounts.challenger,
        &ctx.accounts.token_program,
        meta.bond_amount,
    )?;

    meta.status = MarketStatus::Disputed;
    meta.disputed = true;
    meta.challenger = ctx.accounts.challenger.key();
    meta.dispute_end_ts = now + meta.vote_secs;
    Ok(())
}

// --------------------------------------------------------------- finalize

#[derive(Accounts)]
pub struct Finalize<'info> {
    /// Anyone can crank finalization.
    pub cranker: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(
        mut,
        seeds = [MARKET_META_SEED, market_meta.pm_market.as_ref()],
        bump = market_meta.bump
    )]
    pub market_meta: Box<Account<'info, MarketMeta>>,
    #[account(mut, seeds = [ESCROW_SEED, market_meta.key().as_ref()], bump = market_meta.escrow_bump)]
    pub escrow: Box<Account<'info, TokenAccount>>,
    /// Receives the winning party's bond (+ reward). Must belong to the winner.
    #[account(mut, token::mint = escrow.mint)]
    pub winner_token: Box<Account<'info, TokenAccount>>,
    /// CHECK: seeds-checked authority PDA, signs the pm-AMM resolve.
    #[account(seeds = [AUTHORITY_SEED], bump = config.authority_bump)]
    pub authority: UncheckedAccount<'info>,
    /// CHECK: must equal market_meta.pm_market.
    #[account(mut, address = market_meta.pm_market @ VerdictError::BadPmAmmAccount)]
    pub pm_market: UncheckedAccount<'info>,
    /// CHECK: fixed address.
    #[account(address = PM_AMM_PROGRAM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_finalize(ctx: Context<Finalize>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let meta = &ctx.accounts.market_meta;

    let (outcome, winner, payout, juror_pool, majority) = match meta.status {
        MarketStatus::Proposed => {
            require!(
                now >= meta.proposal_ts + meta.liveness_secs,
                VerdictError::ChallengeWindowOpen
            );
            (meta.proposed_outcome, meta.proposer, meta.bond_amount, 0u64, 0u32)
        }
        MarketStatus::Disputed => {
            require!(now >= meta.dispute_end_ts, VerdictError::VotingOpen);
            if meta.votes_yes == meta.votes_no {
                // Tie (or nobody voted): extend voting instead of guessing.
                let meta = &mut ctx.accounts.market_meta;
                meta.dispute_end_ts = now + meta.vote_secs;
                msg!("Tie: voting extended until {}", meta.dispute_end_ts);
                return Ok(());
            }
            let (outcome, majority) = if meta.votes_yes > meta.votes_no {
                (Outcome::Yes, meta.votes_yes)
            } else {
                (Outcome::No, meta.votes_no)
            };
            let winner = if outcome == meta.proposed_outcome {
                meta.proposer
            } else {
                meta.challenger
            };
            // Winner: own bond + half the loser's. Majority jurors share the other half.
            let half = meta.bond_amount / 2;
            let juror_pool = meta.bond_amount - half;
            let payout = meta
                .bond_amount
                .checked_add(half)
                .ok_or(VerdictError::MathOverflow)?;
            (outcome, winner, payout, juror_pool, majority)
        }
        _ => return err!(VerdictError::WrongStatus),
    };

    require_keys_eq!(
        ctx.accounts.winner_token.owner,
        winner,
        VerdictError::BadTokenOwner
    );

    let seeds: &[&[u8]] = &[AUTHORITY_SEED, &[ctx.accounts.config.authority_bump]];
    pm_amm::resolve_market(
        &ctx.accounts.authority.to_account_info(),
        &ctx.accounts.pm_market.to_account_info(),
        &ctx.accounts.pm_amm_program.to_account_info(),
        outcome,
        &[seeds],
    )?;

    pay_from_escrow(
        &ctx.accounts.market_meta,
        &ctx.accounts.escrow,
        &ctx.accounts.winner_token,
        &ctx.accounts.token_program,
        payout,
    )?;

    let meta = &mut ctx.accounts.market_meta;
    meta.status = MarketStatus::Resolved;
    meta.final_outcome = outcome;
    meta.resolved_ts = now;
    meta.juror_pool = juror_pool;
    meta.majority_votes = majority;
    Ok(())
}
