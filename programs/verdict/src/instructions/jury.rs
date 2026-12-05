//! Juror registry (World ID backed), voting, and juror rewards.
use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::get_associated_token_address,
    token::{Token, TokenAccount},
};

use crate::{
    constants::*,
    error::VerdictError,
    instructions::resolution::pay_from_escrow,
    state::{
        Config, Juror, JurorPolicy, JurorRegistered, MarketMeta, MarketStatus, Nullifier, Outcome,
        VerifiedHuman, Vote,
    },
};

// --------------------------------------------------------- register_juror

#[derive(Accounts)]
#[instruction(nullifier_hash: [u8; 32])]
pub struct RegisterJuror<'info> {
    #[account(mut)]
    pub wallet: Signer<'info>,
    /// Backend key that verified the World ID proof for this wallet.
    pub attester: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        constraint = config.attester == attester.key() @ VerdictError::BadAttester
    )]
    pub config: Box<Account<'info, Config>>,
    /// One per human: `init` fails if this World ID nullifier was already used.
    #[account(
        init,
        payer = wallet,
        space = 8 + Nullifier::INIT_SPACE,
        seeds = [NULLIFIER_SEED, nullifier_hash.as_ref()],
        bump
    )]
    pub nullifier: Account<'info, Nullifier>,
    #[account(
        init,
        payer = wallet,
        space = 8 + Juror::INIT_SPACE,
        seeds = [JUROR_SEED, wallet.key().as_ref()],
        bump
    )]
    pub juror: Account<'info, Juror>,
    pub system_program: Program<'info, System>,
}

pub fn handle_register_juror(
    ctx: Context<RegisterJuror>,
    nullifier_hash: [u8; 32],
    proof: Vec<u8>,
) -> Result<()> {
    require!(proof.len() <= MAX_PROOF_LEN, VerdictError::ProofTooLong);
    let wallet = ctx.accounts.wallet.key();
    ctx.accounts.nullifier.wallet = wallet;
    ctx.accounts.nullifier.bump = ctx.bumps.nullifier;

    let juror = &mut ctx.accounts.juror;
    juror.wallet = wallet;
    juror.nullifier_hash = nullifier_hash;
    juror.registered_ts = Clock::get()?.unix_timestamp;
    juror.votes_cast = 0;
    juror.bump = ctx.bumps.juror;

    let config = &mut ctx.accounts.config;
    config.juror_count = config.juror_count.checked_add(1).ok_or(VerdictError::MathOverflow)?;

    // Publish what the attester checked, so every registration can be audited.
    emit!(JurorRegistered { wallet, nullifier_hash, proof });
    Ok(())
}

// ---------------------------------------------------------- mark_verified

#[derive(Accounts)]
pub struct MarkVerified<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    /// Signs only when it checked a real World ID proof for this wallet (never in demo mode).
    pub attester: Signer<'info>,
    #[account(
        seeds = [CONFIG_SEED],
        bump = config.bump,
        constraint = config.attester == attester.key() @ VerdictError::BadAttester
    )]
    pub config: Box<Account<'info, Config>>,
    #[account(seeds = [JUROR_SEED, juror.wallet.as_ref()], bump = juror.bump)]
    pub juror: Box<Account<'info, Juror>>,
    #[account(
        init,
        payer = payer,
        space = 8 + VerifiedHuman::INIT_SPACE,
        seeds = [VERIFIED_SEED, juror.wallet.as_ref()],
        bump
    )]
    pub verified: Account<'info, VerifiedHuman>,
    pub system_program: Program<'info, System>,
}

pub fn handle_mark_verified(ctx: Context<MarkVerified>) -> Result<()> {
    let v = &mut ctx.accounts.verified;
    v.wallet = ctx.accounts.juror.wallet;
    v.verified_ts = Clock::get()?.unix_timestamp;
    v.bump = ctx.bumps.verified;
    Ok(())
}

// ------------------------------------------------------------------- vote

#[derive(Accounts)]
pub struct CastVote<'info> {
    #[account(mut)]
    pub voter: Signer<'info>,
    #[account(
        mut,
        seeds = [JUROR_SEED, voter.key().as_ref()],
        bump = juror.bump
    )]
    pub juror: Box<Account<'info, Juror>>,
    #[account(
        mut,
        seeds = [MARKET_META_SEED, market_meta.pm_market.as_ref()],
        bump = market_meta.bump
    )]
    pub market_meta: Box<Account<'info, MarketMeta>>,
    #[account(
        init,
        payer = voter,
        space = 8 + Vote::INIT_SPACE,
        seeds = [VOTE_SEED, market_meta.key().as_ref(), &[market_meta.round], voter.key().as_ref()],
        bump
    )]
    pub vote: Box<Account<'info, Vote>>,
    /// CHECK: must be the voter's YES associated token account (may not exist).
    pub voter_yes_ata: UncheckedAccount<'info>,
    /// CHECK: must be the voter's NO associated token account (may not exist).
    pub voter_no_ata: UncheckedAccount<'info>,
    /// CHECK: the voter's `VerifiedHuman` address (may not exist); read only on markets that take
    /// verified jurors only.
    #[account(seeds = [VERIFIED_SEED, voter.key().as_ref()], bump)]
    pub verified: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

/// Returns the token balance of an account that may not exist yet.
fn balance_of(info: &AccountInfo) -> Result<u64> {
    if info.data_is_empty() {
        return Ok(0);
    }
    require_keys_eq!(*info.owner, anchor_spl::token::ID, VerdictError::BadJurorTokenAccount);
    let mut data: &[u8] = &info.try_borrow_data()?;
    let acct = TokenAccount::try_deserialize(&mut data)?;
    Ok(acct.amount)
}

pub fn handle_vote(ctx: Context<CastVote>, outcome: Outcome) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let voter = ctx.accounts.voter.key();
    let meta = &mut ctx.accounts.market_meta;
    require!(meta.status == MarketStatus::Disputed, VerdictError::WrongStatus);
    require!(now < meta.dispute_end_ts, VerdictError::VotingClosed);
    // The creator chose the question, the rules and the fallback answer: not a neutral juror.
    require!(
        voter != meta.proposer && voter != meta.challenger && voter != meta.creator,
        VerdictError::PartyCannotVote
    );
    if meta.juror_policy == JurorPolicy::VerifiedOnly {
        let v = &ctx.accounts.verified;
        require!(
            *v.owner == crate::ID && !v.data_is_empty(),
            VerdictError::NeedsVerifiedJuror
        );
    }
    // No just-in-time jurors: only humans registered before trading closed can judge the market
    // (stronger than "before the proposal", which an aborted dispute would reset).
    require!(
        ctx.accounts.juror.registered_ts < meta.end_ts,
        VerdictError::RegisteredTooLate
    );

    // Conflict-of-interest guard (best effort): a juror holding more than a small stake of
    // YES/NO tokens in their wallet's associated accounts can't judge this market.
    require_keys_eq!(
        ctx.accounts.voter_yes_ata.key(),
        get_associated_token_address(&voter, &meta.yes_mint),
        VerdictError::BadJurorTokenAccount
    );
    require_keys_eq!(
        ctx.accounts.voter_no_ata.key(),
        get_associated_token_address(&voter, &meta.no_mint),
        VerdictError::BadJurorTokenAccount
    );
    let allowed = (meta.bond_amount / JUROR_STAKE_BOND_DIVISOR).max(JUROR_DUST_MAX);
    require!(
        balance_of(&ctx.accounts.voter_yes_ata)? <= allowed && balance_of(&ctx.accounts.voter_no_ata)? <= allowed,
        VerdictError::JurorHasPosition
    );

    match outcome {
        Outcome::Yes => meta.votes_yes = meta.votes_yes.checked_add(1).ok_or(VerdictError::MathOverflow)?,
        Outcome::No => meta.votes_no = meta.votes_no.checked_add(1).ok_or(VerdictError::MathOverflow)?,
    }

    let vote = &mut ctx.accounts.vote;
    vote.market_meta = meta.key();
    vote.juror = voter;
    vote.round = meta.round;
    vote.outcome = outcome;
    vote.claimed = false;
    vote.bump = ctx.bumps.vote;

    let juror = &mut ctx.accounts.juror;
    juror.votes_cast = juror.votes_cast.saturating_add(1);
    Ok(())
}

// ---------------------------------------------------- claim_juror_reward

#[derive(Accounts)]
pub struct ClaimJurorReward<'info> {
    pub voter: Signer<'info>,
    #[account(
        seeds = [MARKET_META_SEED, market_meta.pm_market.as_ref()],
        bump = market_meta.bump
    )]
    pub market_meta: Box<Account<'info, MarketMeta>>,
    #[account(
        mut,
        seeds = [VOTE_SEED, market_meta.key().as_ref(), &[market_meta.round], voter.key().as_ref()],
        bump = vote.bump
    )]
    pub vote: Box<Account<'info, Vote>>,
    #[account(mut, seeds = [ESCROW_SEED, market_meta.key().as_ref()], bump = market_meta.escrow_bump)]
    pub escrow: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = escrow.mint, token::authority = voter)]
    pub voter_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_claim_juror_reward(ctx: Context<ClaimJurorReward>) -> Result<()> {
    let meta = &ctx.accounts.market_meta;
    require!(meta.status == MarketStatus::Resolved, VerdictError::WrongStatus);
    require!(meta.majority_votes > 0, VerdictError::NotInMajority);
    require!(!ctx.accounts.vote.claimed, VerdictError::AlreadyClaimed);
    require!(ctx.accounts.vote.outcome == meta.final_outcome, VerdictError::NotInMajority);

    let share = meta.juror_pool / meta.majority_votes as u64;
    ctx.accounts.vote.claimed = true;
    pay_from_escrow(
        &ctx.accounts.market_meta,
        &ctx.accounts.escrow,
        &ctx.accounts.voter_token,
        &ctx.accounts.token_program,
        share,
    )
}
