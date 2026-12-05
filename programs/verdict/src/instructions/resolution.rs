//! Optimistic resolution: propose -> (challenge -> jury) -> finalize / abort.
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, Mint, Token, TokenAccount, Transfer};

use crate::{
    constants::*,
    error::VerdictError,
    pm_amm,
    state::{DisputeAborted, Juror, MarketMeta, MarketResolved, MarketStatus, Outcome},
};

fn deposit<'info>(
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

/// Bond scales with the money at stake in the pm-AMM pool, so lying on a big
/// market costs proportionally more.
pub fn compute_bond(meta: &MarketMeta, vault_balance: u64) -> Result<u64> {
    let scaled = (vault_balance as u128)
        .checked_mul(meta.bond_bps as u128)
        .ok_or(VerdictError::MathOverflow)?
        / 10_000u128;
    let scaled = u64::try_from(scaled).unwrap_or(u64::MAX);
    Ok(scaled.clamp(meta.min_bond, meta.max_bond))
}

/// A dispute is decided when quorum is reached and there is a strict majority.
pub fn decision(meta: &MarketMeta) -> Option<(Outcome, u32)> {
    let total = meta.votes_yes.saturating_add(meta.votes_no);
    if total < meta.min_votes || meta.votes_yes == meta.votes_no {
        return None;
    }
    Some(if meta.votes_yes > meta.votes_no {
        (Outcome::Yes, meta.votes_yes)
    } else {
        (Outcome::No, meta.votes_no)
    })
}

// ---------------------------------------------------------------- propose

#[derive(Accounts)]
pub struct Propose<'info> {
    #[account(mut)]
    pub proposer: Signer<'info>,
    /// Proposers must be verified humans (one juror wallet per human), so they
    /// can't also vote in their own dispute from a second wallet.
    #[account(seeds = [JUROR_SEED, proposer.key().as_ref()], bump = proposer_juror.bump)]
    pub proposer_juror: Box<Account<'info, Juror>>,
    #[account(
        mut,
        seeds = [MARKET_META_SEED, market_meta.pm_market.as_ref()],
        bump = market_meta.bump
    )]
    pub market_meta: Box<Account<'info, MarketMeta>>,
    #[account(mut, seeds = [ESCROW_SEED, market_meta.key().as_ref()], bump = market_meta.escrow_bump)]
    pub escrow: Box<Account<'info, TokenAccount>>,
    /// pm-AMM collateral vault of this market, read to size the bond.
    #[account(address = market_meta.pm_vault @ VerdictError::BadPmAmmAccount)]
    pub pm_vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = escrow.mint, token::authority = proposer)]
    pub proposer_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_propose(ctx: Context<Propose>, outcome: Outcome) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let bond = {
        let meta = &ctx.accounts.market_meta;
        require!(meta.status == MarketStatus::Open, VerdictError::WrongStatus);
        require!(now >= meta.end_ts, VerdictError::MarketNotEnded);
        require!(meta.fallback_due().is_none(), VerdictError::FallbackDue);
        // The two parties of an aborted dispute sit out the next proposal, so stalling a dispute
        // and then re-proposing the truth can't be used to take the bounty. (Both are cleared
        // when the market is fresh: no real signer is the default key.)
        let proposer = ctx.accounts.proposer.key();
        require!(
            proposer != meta.proposer && proposer != meta.challenger,
            VerdictError::PartyOfAbortedRound
        );
        // After an aborted dispute the next bond at least doubles: stalling gets expensive fast.
        // Capped at the market's maximum bond, so a market without enough jurors can't price
        // every honest proposer out.
        let floor = meta.bond_amount.saturating_mul(2).min(meta.max_bond);
        compute_bond(meta, ctx.accounts.pm_vault.amount)?.max(floor)
    };

    deposit(
        &ctx.accounts.proposer_token,
        &ctx.accounts.escrow,
        &ctx.accounts.proposer,
        &ctx.accounts.token_program,
        bond,
    )?;

    let meta = &mut ctx.accounts.market_meta;
    meta.status = MarketStatus::Proposed;
    meta.bond_amount = bond;
    meta.proposer = ctx.accounts.proposer.key();
    meta.challenger = Pubkey::default();
    meta.proposed_outcome = outcome;
    meta.proposal_ts = now;
    Ok(())
}

// -------------------------------------------------------------- challenge

#[derive(Accounts)]
pub struct Challenge<'info> {
    #[account(mut)]
    pub challenger: Signer<'info>,
    #[account(seeds = [JUROR_SEED, challenger.key().as_ref()], bump = challenger_juror.bump)]
    pub challenger_juror: Box<Account<'info, Juror>>,
    #[account(
        mut,
        seeds = [MARKET_META_SEED, market_meta.pm_market.as_ref()],
        bump = market_meta.bump
    )]
    pub market_meta: Box<Account<'info, MarketMeta>>,
    #[account(mut, seeds = [ESCROW_SEED, market_meta.key().as_ref()], bump = market_meta.escrow_bump)]
    pub escrow: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = escrow.mint, token::authority = challenger)]
    pub challenger_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_challenge(ctx: Context<Challenge>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let bond = {
        let meta = &ctx.accounts.market_meta;
        require!(meta.status == MarketStatus::Proposed, VerdictError::WrongStatus);
        let window_end = meta
            .proposal_ts
            .checked_add(meta.liveness_secs)
            .ok_or(VerdictError::MathOverflow)?;
        require!(now < window_end, VerdictError::ChallengeWindowClosed);
        require_keys_neq!(ctx.accounts.challenger.key(), meta.proposer, VerdictError::SelfChallenge);
        meta.bond_amount
    };

    deposit(
        &ctx.accounts.challenger_token,
        &ctx.accounts.escrow,
        &ctx.accounts.challenger,
        &ctx.accounts.token_program,
        bond,
    )?;

    let meta = &mut ctx.accounts.market_meta;
    meta.status = MarketStatus::Disputed;
    meta.disputed = true;
    meta.challenger = ctx.accounts.challenger.key();
    meta.dispute_end_ts = now.checked_add(meta.vote_secs).ok_or(VerdictError::MathOverflow)?;
    meta.extensions = 0;
    Ok(())
}

// --------------------------------------------------------------- finalize

#[derive(Accounts)]
pub struct Finalize<'info> {
    /// Anyone can crank finalization.
    pub cranker: Signer<'info>,
    #[account(
        mut,
        seeds = [MARKET_META_SEED, market_meta.pm_market.as_ref()],
        bump = market_meta.bump
    )]
    pub market_meta: Box<Account<'info, MarketMeta>>,
    #[account(mut, seeds = [ESCROW_SEED, market_meta.key().as_ref()], bump = market_meta.escrow_bump)]
    pub escrow: Box<Account<'info, TokenAccount>>,
    /// Receives the winning party's bond payout plus the bounty. Must belong to the winner.
    #[account(mut, token::mint = escrow.mint)]
    pub winner_token: Box<Account<'info, TokenAccount>>,
    /// CHECK: seeds-checked per-market authority PDA; signs the pm-AMM resolve and the fee sweep.
    #[account(
        seeds = [AUTHORITY_SEED, market_meta.pm_market.as_ref()],
        bump = market_meta.authority_bump
    )]
    pub authority: UncheckedAccount<'info>,
    /// This market's pm-AMM creator-fee account (authority's ATA), swept into the bounty.
    #[account(
        mut,
        associated_token::mint = escrow.mint,
        associated_token::authority = authority,
    )]
    pub fee_account: Box<Account<'info, TokenAccount>>,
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
    let bond = meta.bond_amount;

    // (outcome, winner, winner_payout_from_bonds, juror_pool_from_bonds, majority, disputed)
    let (outcome, winner, bond_payout, bond_pool, majority, disputed) = match meta.status {
        MarketStatus::Proposed => {
            let window_end = meta
                .proposal_ts
                .checked_add(meta.liveness_secs)
                .ok_or(VerdictError::MathOverflow)?;
            require!(now >= window_end, VerdictError::ChallengeWindowOpen);
            (meta.proposed_outcome, meta.proposer, bond, 0u64, 0u32, false)
        }
        MarketStatus::Disputed => {
            require!(now >= meta.dispute_end_ts, VerdictError::VotingOpen);
            match decision(meta) {
                Some((outcome, majority)) => {
                    let winner = if outcome == meta.proposed_outcome {
                        meta.proposer
                    } else {
                        meta.challenger
                    };
                    // Winner: own bond + half the loser's. Majority jurors share the other half.
                    let half = bond / 2;
                    let payout = bond.checked_add(half).ok_or(VerdictError::MathOverflow)?;
                    (outcome, winner, payout, bond - half, majority, true)
                }
                None => {
                    require!(meta.extensions < meta.max_extensions, VerdictError::NoDecision);
                    // No quorum or a tie: give jurors more time, a bounded number of times.
                    let meta = &mut ctx.accounts.market_meta;
                    meta.extensions += 1;
                    meta.dispute_end_ts =
                        now.checked_add(meta.vote_secs).ok_or(VerdictError::MathOverflow)?;
                    msg!("No decision: voting extended until {}", meta.dispute_end_ts);
                    return Ok(());
                }
            }
        }
        // Disputes kept ending without a decision: settle to the creator's fallback answer. Both
        // bonds were already refunded (minus the burned penalty) when each dispute was aborted,
        // so only the bounty is left: it goes back to the creator, who funded it.
        MarketStatus::Open => match meta.fallback_due() {
            Some(outcome) => (outcome, meta.creator, 0u64, 0u64, 0u32, false),
            None => return err!(VerdictError::WrongStatus),
        },
        _ => return err!(VerdictError::WrongStatus),
    };

    require_keys_eq!(ctx.accounts.winner_token.owner, winner, VerdictError::BadTokenOwner);

    // Sweep this market's pm-AMM creator fees into the bounty.
    let pm_market_key = meta.pm_market;
    let auth_seeds: &[&[u8]] = &[AUTHORITY_SEED, pm_market_key.as_ref(), &[meta.authority_bump]];
    let fees = ctx.accounts.fee_account.amount;
    if fees > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.fee_account.to_account_info(),
                    to: ctx.accounts.escrow.to_account_info(),
                    authority: ctx.accounts.authority.to_account_info(),
                },
                &[auth_seeds],
            ),
            fees,
        )?;
    }
    let bounty = meta.bounty.checked_add(fees).ok_or(VerdictError::MathOverflow)?;

    pm_amm::resolve_market(
        &ctx.accounts.authority.to_account_info(),
        &ctx.accounts.pm_market.to_account_info(),
        &ctx.accounts.pm_amm_program.to_account_info(),
        outcome,
        &[auth_seeds],
    )?;

    // The bounty always goes to whoever was right (proposer, or the challenger who caught a lie).
    // Paying it to jurors instead would let a challenger with allied jurors profit from attacking
    // an honest proposal. Majority jurors share the other half of the loser's bond, in equal
    // shares; the rounding remainder goes to the winner so nothing is left stuck in escrow.
    let remainder = if majority > 0 { bond_pool % majority as u64 } else { bond_pool };
    let juror_pool = bond_pool - remainder;
    let winner_payout = bond_payout
        .checked_add(bounty)
        .and_then(|x| x.checked_add(remainder))
        .ok_or(VerdictError::MathOverflow)?;

    pay_from_escrow(
        &ctx.accounts.market_meta,
        &ctx.accounts.escrow,
        &ctx.accounts.winner_token,
        &ctx.accounts.token_program,
        winner_payout,
    )?;

    let meta_key = ctx.accounts.market_meta.key();
    let meta = &mut ctx.accounts.market_meta;
    meta.status = MarketStatus::Resolved;
    meta.final_outcome = outcome;
    meta.resolved_ts = now;
    meta.bounty = bounty;
    meta.juror_pool = juror_pool;
    meta.majority_votes = majority;
    emit!(MarketResolved {
        market_meta: meta_key,
        pm_market: meta.pm_market,
        outcome,
        disputed,
        votes_yes: meta.votes_yes,
        votes_no: meta.votes_no,
    });
    Ok(())
}

// ---------------------------------------------------------- abort_dispute

#[derive(Accounts)]
pub struct AbortDispute<'info> {
    pub cranker: Signer<'info>,
    #[account(
        mut,
        seeds = [MARKET_META_SEED, market_meta.pm_market.as_ref()],
        bump = market_meta.bump
    )]
    pub market_meta: Box<Account<'info, MarketMeta>>,
    #[account(mut, seeds = [ESCROW_SEED, market_meta.key().as_ref()], bump = market_meta.escrow_bump)]
    pub escrow: Box<Account<'info, TokenAccount>>,
    /// Collateral mint: the abort penalties are burned.
    #[account(mut, address = escrow.mint)]
    pub mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = escrow.mint)]
    pub proposer_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = escrow.mint)]
    pub challenger_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// A dispute that never reached a decision after all extensions: refund both bonds minus a
/// burned penalty, and reopen the market for a fresh proposal (new voting round) that neither
/// party may make.
pub fn handle_abort_dispute(ctx: Context<AbortDispute>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let meta = &ctx.accounts.market_meta;
    require!(meta.status == MarketStatus::Disputed, VerdictError::WrongStatus);
    require!(now >= meta.dispute_end_ts, VerdictError::VotingOpen);
    require!(
        decision(meta).is_none() && meta.extensions >= meta.max_extensions,
        VerdictError::CannotAbortYet
    );
    require_keys_eq!(ctx.accounts.proposer_token.owner, meta.proposer, VerdictError::BadTokenOwner);
    require_keys_eq!(
        ctx.accounts.challenger_token.owner,
        meta.challenger,
        VerdictError::BadTokenOwner
    );
    let bond = meta.bond_amount;
    let penalty = (bond as u128 * ABORT_PENALTY_BPS as u128 / 10_000) as u64;
    let refund = bond - penalty;
    pay_from_escrow(meta, &ctx.accounts.escrow, &ctx.accounts.proposer_token, &ctx.accounts.token_program, refund)?;
    pay_from_escrow(meta, &ctx.accounts.escrow, &ctx.accounts.challenger_token, &ctx.accounts.token_program, refund)?;
    let burned = penalty.checked_mul(2).ok_or(VerdictError::MathOverflow)?;
    if burned > 0 {
        let pm_market = meta.pm_market;
        let seeds: &[&[u8]] = &[MARKET_META_SEED, pm_market.as_ref(), &[meta.bump]];
        token::burn(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Burn {
                    mint: ctx.accounts.mint.to_account_info(),
                    from: ctx.accounts.escrow.to_account_info(),
                    authority: meta.to_account_info(),
                },
                &[seeds],
            ),
            burned,
        )?;
    }

    let meta_key = ctx.accounts.market_meta.key();
    let meta = &mut ctx.accounts.market_meta;
    emit!(DisputeAborted {
        market_meta: meta_key,
        round: meta.round,
        votes_yes: meta.votes_yes,
        votes_no: meta.votes_no,
    });
    meta.status = MarketStatus::Open;
    // Wrapping keeps the market alive forever (a checked add would freeze it at round 255).
    meta.round = meta.round.wrapping_add(1);
    // `bond_amount` is kept as the floor for the next proposal's bond, and `proposer` and
    // `challenger` are kept so that neither can make it (see `handle_propose`).
    meta.proposal_ts = 0;
    meta.dispute_end_ts = 0;
    meta.votes_yes = 0;
    meta.votes_no = 0;
    meta.extensions = 0;
    meta.disputed = false;
    Ok(())
}
