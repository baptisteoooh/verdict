//! Hand-rolled CPI into the PREDICT pm-AMM program (no crate published).
use anchor_lang::{
    prelude::*,
    solana_program::{
        instruction::{AccountMeta, Instruction},
        program::invoke_signed,
    },
};

use crate::{constants::*, state::Outcome};

pub fn market_pda(market_id: u64) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"market", &market_id.to_le_bytes()], &PM_AMM_PROGRAM_ID)
}

pub fn yes_mint_pda(market: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"yes_mint", market.as_ref()], &PM_AMM_PROGRAM_ID).0
}

pub fn no_mint_pda(market: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"no_mint", market.as_ref()], &PM_AMM_PROGRAM_ID).0
}

pub fn vault_pda(market: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"vault", market.as_ref()], &PM_AMM_PROGRAM_ID).0
}

pub fn metadata_pda(mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(
        &[b"metadata", TOKEN_METADATA_PROGRAM_ID.as_ref(), mint.as_ref()],
        &TOKEN_METADATA_PROGRAM_ID,
    )
    .0
}

pub struct InitializeMarketAccounts<'a, 'info> {
    pub authority: &'a AccountInfo<'info>,
    pub market: &'a AccountInfo<'info>,
    pub collateral_mint: &'a AccountInfo<'info>,
    pub yes_mint: &'a AccountInfo<'info>,
    pub no_mint: &'a AccountInfo<'info>,
    pub vault: &'a AccountInfo<'info>,
    pub yes_metadata: &'a AccountInfo<'info>,
    pub no_metadata: &'a AccountInfo<'info>,
    pub token_metadata_program: &'a AccountInfo<'info>,
    pub system_program: &'a AccountInfo<'info>,
    pub token_program: &'a AccountInfo<'info>,
    pub rent: &'a AccountInfo<'info>,
    pub pm_amm_program: &'a AccountInfo<'info>,
}

pub fn initialize_market<'info>(
    a: InitializeMarketAccounts<'_, 'info>,
    market_id: u64,
    end_ts: i64,
    name: &str,
    initial_price_bps: u16,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    let mut data = IX_INITIALIZE_MARKET.to_vec();
    data.extend_from_slice(&market_id.to_le_bytes());
    data.extend_from_slice(&end_ts.to_le_bytes());
    data.extend_from_slice(&(name.len() as u32).to_le_bytes());
    data.extend_from_slice(name.as_bytes());
    data.extend_from_slice(&initial_price_bps.to_le_bytes());

    let ix = Instruction {
        program_id: PM_AMM_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(a.authority.key(), true),
            AccountMeta::new(a.market.key(), false),
            AccountMeta::new_readonly(a.collateral_mint.key(), false),
            AccountMeta::new(a.yes_mint.key(), false),
            AccountMeta::new(a.no_mint.key(), false),
            AccountMeta::new(a.vault.key(), false),
            AccountMeta::new(a.yes_metadata.key(), false),
            AccountMeta::new(a.no_metadata.key(), false),
            AccountMeta::new_readonly(a.token_metadata_program.key(), false),
            AccountMeta::new_readonly(a.system_program.key(), false),
            AccountMeta::new_readonly(a.token_program.key(), false),
            AccountMeta::new_readonly(a.rent.key(), false),
        ],
        data,
    };
    invoke_signed(
        &ix,
        &[
            a.authority.clone(),
            a.market.clone(),
            a.collateral_mint.clone(),
            a.yes_mint.clone(),
            a.no_mint.clone(),
            a.vault.clone(),
            a.yes_metadata.clone(),
            a.no_metadata.clone(),
            a.token_metadata_program.clone(),
            a.system_program.clone(),
            a.token_program.clone(),
            a.rent.clone(),
            a.pm_amm_program.clone(),
        ],
        signer_seeds,
    )?;
    Ok(())
}

pub fn resolve_market<'info>(
    authority: &AccountInfo<'info>,
    market: &AccountInfo<'info>,
    pm_amm_program: &AccountInfo<'info>,
    outcome: Outcome,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    let mut data = IX_RESOLVE_MARKET.to_vec();
    data.push(match outcome {
        Outcome::Yes => 0,
        Outcome::No => 1,
    });
    let ix = Instruction {
        program_id: PM_AMM_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new_readonly(authority.key(), true),
            AccountMeta::new(market.key(), false),
        ],
        data,
    };
    invoke_signed(
        &ix,
        &[authority.clone(), market.clone(), pm_amm_program.clone()],
        signer_seeds,
    )?;
    Ok(())
}
