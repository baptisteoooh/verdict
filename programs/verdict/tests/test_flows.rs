//! End-to-end flows against the real pm-AMM + Metaplex binaries (dumped from devnet).
//! Fixtures: set VERDICT_FIXTURES (default /root/vbuild/fixtures) to a folder with
//! pm_amm.so and mpl_token_metadata.so.
use {
    anchor_lang::{
        error::ERROR_CODE_OFFSET,
        prelude::{Clock, Pubkey},
        solana_program::{
            instruction::{AccountMeta, Instruction},
            system_program,
        },
        AccountDeserialize, AccountSerialize, InstructionData, ToAccountMetas,
    },
    anchor_spl::{associated_token::get_associated_token_address, token::spl_token},
    litesvm::LiteSVM,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_program_pack::Pack,
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
    verdict::{
        error::VerdictError, pm_amm, state::*, ConfigParams, ATTESTER_CHANGE_DELAY_SECS, PM_AMM_PROGRAM_ID,
        TOKEN_METADATA_PROGRAM_ID,
    },
};

const MIN_BOND: u64 = 10_000_000; // 10 mUSDC
const MAX_BOND: u64 = 1_000_000_000;
const BOND_BPS: u16 = 100; // 1% of the pool
const LIVENESS: i64 = 120;
const VOTE_SECS: i64 = 300;
const MIN_VOTES: u32 = 2;
const MAX_EXT: u8 = 1;
const USDC: u64 = 1_000_000;

fn bpf_upgradeable() -> Pubkey {
    "BPFLoaderUpgradeab1e11111111111111111111111".parse().unwrap()
}
fn ata_program() -> Pubkey {
    "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL".parse().unwrap()
}

struct Env {
    svm: LiteSVM,
    admin: Keypair,
    attester: Keypair,
    mint: Pubkey,
    nullifier_seq: u8,
}

fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &verdict::id()).0
}

fn cu_limit(units: u32) -> Instruction {
    let mut data = vec![2u8];
    data.extend_from_slice(&units.to_le_bytes());
    Instruction::new_with_bytes(
        "ComputeBudget111111111111111111111111111111".parse().unwrap(),
        &data,
        vec![],
    )
}

fn send(env: &mut Env, ixs: Vec<Instruction>, payer: &Keypair, extra: &[&Keypair]) -> Result<(), String> {
    env.svm.expire_blockhash();
    let mut all = vec![cu_limit(1_400_000)];
    all.extend(ixs);
    let bh = env.svm.latest_blockhash();
    let msg = Message::new_with_blockhash(&all, Some(&payer.pubkey()), &bh);
    let mut signers: Vec<&Keypair> = vec![payer];
    signers.extend_from_slice(extra);
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), &signers).unwrap();
    env.svm
        .send_transaction(tx)
        .map(|_| ())
        .map_err(|e| format!("{:?}\n{}", e.err, e.meta.logs.join("\n")))
}

/// Asserts the transaction failed with exactly this Verdict error.
#[track_caller]
fn assert_err(res: Result<(), String>, e: VerdictError) {
    let code = ERROR_CODE_OFFSET + e as u32;
    match res {
        Ok(()) => panic!("expected error {code}, got success"),
        Err(s) => assert!(s.contains(&format!("Custom({code})")), "expected Custom({code}), got:\n{s}"),
    }
}

fn warp(env: &mut Env, secs: i64) {
    let mut clock: Clock = env.svm.get_sysvar();
    clock.unix_timestamp += secs;
    clock.slot += (secs as u64) * 2 + 1;
    env.svm.set_sysvar(&clock);
}

fn now(env: &Env) -> i64 {
    env.svm.get_sysvar::<Clock>().unix_timestamp
}

fn set_token_account(env: &mut Env, address: Pubkey, mint: Pubkey, owner: Pubkey, amount: u64) {
    let acct = spl_token::state::Account {
        mint,
        owner,
        amount,
        state: spl_token::state::AccountState::Initialized,
        ..Default::default()
    };
    let mut data = vec![0u8; spl_token::state::Account::LEN];
    spl_token::state::Account::pack(acct, &mut data).unwrap();
    env.svm
        .set_account(
            address,
            solana_account::Account { lamports: 2_039_280, data, owner: spl_token::ID, executable: false, rent_epoch: 0 },
        )
        .unwrap();
}

/// Overwrite the balance of an existing token account (e.g. pm-AMM vault, fee account).
fn set_balance(env: &mut Env, address: Pubkey, amount: u64) {
    let mut a = env.svm.get_account(&address).unwrap();
    let mut acct = spl_token::state::Account::unpack(&a.data).unwrap();
    acct.amount = amount;
    spl_token::state::Account::pack(acct, &mut a.data).unwrap();
    env.svm.set_account(address, a).unwrap();
}

fn token_balance(env: &Env, address: Pubkey) -> u64 {
    let a = env.svm.get_account(&address).unwrap();
    spl_token::state::Account::unpack(&a.data).unwrap().amount
}

fn params(env: &Env) -> ConfigParams {
    ConfigParams {
        attester: env.attester.pubkey(),
        min_bond: MIN_BOND,
        max_bond: MAX_BOND,
        bond_bps: BOND_BPS,
        liveness_secs: LIVENESS,
        vote_secs: VOTE_SECS,
        min_votes: MIN_VOTES,
        max_extensions: MAX_EXT,
        market_funding_lamports: 100_000_000,
    }
}

fn init_config_ix(env: &Env, admin: &Pubkey) -> Instruction {
    Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::InitializeConfig { params: params(env) }.data(),
        verdict::accounts::InitializeConfig {
            admin: *admin,
            config: pda(&[verdict::CONFIG_SEED]),
            collateral_mint: env.mint,
            program: verdict::id(),
            program_data: Pubkey::find_program_address(&[verdict::id().as_ref()], &bpf_upgradeable()).0,
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    )
}

fn setup_uninitialized() -> Env {
    // pm-AMM on devnet is an SBPF v0 binary: allow v0 like the live cluster does.
    let mut features = agave_feature_set::FeatureSet::all_enabled();
    features.deactivate(&agave_feature_set::disable_sbpf_v0_execution::id());
    let mut svm = LiteSVM::default()
        .with_feature_set(features)
        .with_builtins()
        .with_lamports(1_000_000_000_000_000)
        .with_sysvars()
        .with_default_programs()
        .with_sigverify(true)
        .with_blockhash_check(true);
    let fixtures = std::env::var("VERDICT_FIXTURES").unwrap_or_else(|_| "/root/vbuild/fixtures".into());
    let verdict_so = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/verdict.so"));
    svm.add_program(verdict::id(), verdict_so).unwrap();
    svm.add_program(PM_AMM_PROGRAM_ID, &std::fs::read(format!("{fixtures}/pm_amm.so")).unwrap())
        .unwrap();
    svm.add_program(
        TOKEN_METADATA_PROGRAM_ID,
        &std::fs::read(format!("{fixtures}/mpl_token_metadata.so")).unwrap(),
    )
    .unwrap();
    let mut clock: Clock = svm.get_sysvar();
    clock.unix_timestamp = 1_765_000_000;
    svm.set_sysvar(&clock);

    let admin = Keypair::new();
    let attester = Keypair::new();
    svm.airdrop(&admin.pubkey(), 100_000_000_000).unwrap();

    // Make `admin` the program's upgrade authority (LiteSVM deploys with None).
    let program_data = Pubkey::find_program_address(&[verdict::id().as_ref()], &bpf_upgradeable()).0;
    let mut pd = svm.get_account(&program_data).unwrap();
    pd.data[12] = 1;
    pd.data[13..45].copy_from_slice(admin.pubkey().as_ref());
    svm.set_account(program_data, pd).unwrap();

    // mock USDC mint (6 decimals)
    let mint = Pubkey::new_unique();
    let m = spl_token::state::Mint {
        mint_authority: Some(admin.pubkey()).into(),
        supply: 1_000_000_000_000,
        decimals: 6,
        is_initialized: true,
        freeze_authority: None.into(),
    };
    let mut data = vec![0u8; spl_token::state::Mint::LEN];
    spl_token::state::Mint::pack(m, &mut data).unwrap();
    svm.set_account(
        mint,
        solana_account::Account { lamports: 1_461_600, data, owner: spl_token::ID, executable: false, rent_epoch: 0 },
    )
    .unwrap();

    Env { svm, admin, attester, mint, nullifier_seq: 0 }
}

fn setup() -> Env {
    let mut env = setup_uninitialized();
    let admin = env.admin.insecure_clone();
    let ix = init_config_ix(&env, &admin.pubkey());
    send(&mut env, vec![ix], &admin, &[]).expect("init config");
    env
}

fn user(env: &mut Env, usdc: u64) -> Keypair {
    let k = Keypair::new();
    env.svm.airdrop(&k.pubkey(), 10_000_000_000).unwrap();
    let ata = get_associated_token_address(&k.pubkey(), &env.mint);
    let mint = env.mint;
    set_token_account(env, ata, mint, k.pubkey(), usdc);
    k
}

fn usdc_of(env: &Env, k: &Keypair) -> u64 {
    token_balance(env, get_associated_token_address(&k.pubkey(), &env.mint))
}

struct Mkt {
    pm_market: Pubkey,
    meta: Pubkey,
    escrow: Pubkey,
    authority: Pubkey,
    fee_account: Pubkey,
    yes_mint: Pubkey,
    no_mint: Pubkey,
    vault: Pubkey,
}

fn mkt_accounts(env: &Env, market_id: u64) -> Mkt {
    let (pm_market, _) = pm_amm::market_pda(market_id);
    let meta = pda(&[verdict::MARKET_META_SEED, pm_market.as_ref()]);
    let authority = pda(&[verdict::AUTHORITY_SEED, pm_market.as_ref()]);
    Mkt {
        pm_market,
        meta,
        escrow: pda(&[verdict::ESCROW_SEED, meta.as_ref()]),
        authority,
        fee_account: get_associated_token_address(&authority, &env.mint),
        yes_mint: pm_amm::yes_mint_pda(&pm_market),
        no_mint: pm_amm::no_mint_pda(&pm_market),
        vault: pm_amm::vault_pda(&pm_market),
    }
}

fn create_market_metas(env: &Env, creator: &Pubkey, m: &Mkt) -> Vec<AccountMeta> {
    verdict::accounts::CreateMarket {
        creator: *creator,
        config: pda(&[verdict::CONFIG_SEED]),
        authority: m.authority,
        fee_account: m.fee_account,
        market_meta: m.meta,
        escrow: m.escrow,
        collateral_mint: env.mint,
        pm_market: m.pm_market,
        yes_mint: m.yes_mint,
        no_mint: m.no_mint,
        pm_vault: m.vault,
        yes_metadata: pm_amm::metadata_pda(&m.yes_mint),
        no_metadata: pm_amm::metadata_pda(&m.no_mint),
        token_metadata_program: TOKEN_METADATA_PROGRAM_ID,
        pm_amm_program: PM_AMM_PROGRAM_ID,
        token_program: spl_token::ID,
        associated_token_program: ata_program(),
        system_program: system_program::ID,
        rent: anchor_lang::prelude::rent::ID,
    }
    .to_account_metas(None)
}

fn create_market(env: &mut Env, creator: &Keypair, market_id: u64, duration: i64) -> Result<Mkt, String> {
    create_market_with(env, creator, market_id, duration, Outcome::No)
}

fn create_market_with(
    env: &mut Env,
    creator: &Keypair,
    market_id: u64,
    duration: i64,
    fallback: Outcome,
) -> Result<Mkt, String> {
    create_market_full(env, creator, market_id, duration, fallback, false)
}

fn create_market_full(
    env: &mut Env,
    creator: &Keypair,
    market_id: u64,
    duration: i64,
    fallback: Outcome,
    verified_jurors_only: bool,
) -> Result<Mkt, String> {
    let m = mkt_accounts(env, market_id);
    let end_ts = now(env) + duration;
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::CreateMarket {
            market_id,
            end_ts,
            question: "Will the summit end with a signed agreement?".into(),
            rules: "YES if both governments publish a signed text before Dec 31.".into(),
            initial_price_bps: 5000,
            fallback,
            verified_jurors_only,
        }
        .data(),
        create_market_metas(env, &creator.pubkey(), &m),
    );
    send(env, vec![ix], creator, &[])?;
    Ok(m)
}

fn fund_bounty(env: &mut Env, m: &Mkt, who: &Keypair, amount: u64) -> Result<(), String> {
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::FundBounty { amount }.data(),
        verdict::accounts::FundBounty {
            funder: who.pubkey(),
            market_meta: m.meta,
            escrow: m.escrow,
            funder_token: get_associated_token_address(&who.pubkey(), &env.mint),
            token_program: spl_token::ID,
        }
        .to_account_metas(None),
    );
    send(env, vec![ix], who, &[])
}

fn propose(env: &mut Env, m: &Mkt, who: &Keypair, outcome: Outcome) -> Result<(), String> {
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::Propose { outcome }.data(),
        verdict::accounts::Propose {
            proposer: who.pubkey(),
            proposer_juror: pda(&[verdict::JUROR_SEED, who.pubkey().as_ref()]),
            market_meta: m.meta,
            escrow: m.escrow,
            pm_vault: m.vault,
            proposer_token: get_associated_token_address(&who.pubkey(), &env.mint),
            token_program: spl_token::ID,
        }
        .to_account_metas(None),
    );
    send(env, vec![ix], who, &[])
}

fn challenge(env: &mut Env, m: &Mkt, who: &Keypair) -> Result<(), String> {
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::Challenge {}.data(),
        verdict::accounts::Challenge {
            challenger: who.pubkey(),
            challenger_juror: pda(&[verdict::JUROR_SEED, who.pubkey().as_ref()]),
            market_meta: m.meta,
            escrow: m.escrow,
            challenger_token: get_associated_token_address(&who.pubkey(), &env.mint),
            token_program: spl_token::ID,
        }
        .to_account_metas(None),
    );
    send(env, vec![ix], who, &[])
}

fn finalize(env: &mut Env, m: &Mkt, cranker: &Keypair, winner: &Pubkey) -> Result<(), String> {
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::Finalize {}.data(),
        verdict::accounts::Finalize {
            cranker: cranker.pubkey(),
            market_meta: m.meta,
            escrow: m.escrow,
            winner_token: get_associated_token_address(winner, &env.mint),
            authority: m.authority,
            fee_account: m.fee_account,
            pm_market: m.pm_market,
            pm_amm_program: PM_AMM_PROGRAM_ID,
            token_program: spl_token::ID,
        }
        .to_account_metas(None),
    );
    send(env, vec![ix], cranker, &[])
}

fn abort(env: &mut Env, m: &Mkt, cranker: &Keypair, proposer: &Pubkey, challenger: &Pubkey) -> Result<(), String> {
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::AbortDispute {}.data(),
        verdict::accounts::AbortDispute {
            cranker: cranker.pubkey(),
            market_meta: m.meta,
            escrow: m.escrow,
            mint: env.mint,
            proposer_token: get_associated_token_address(proposer, &env.mint),
            challenger_token: get_associated_token_address(challenger, &env.mint),
            token_program: spl_token::ID,
        }
        .to_account_metas(None),
    );
    send(env, vec![ix], cranker, &[])
}

fn register_juror_with(env: &mut Env, who: &Keypair, nullifier: [u8; 32], attester: &Keypair) -> Result<(), String> {
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::RegisterJuror { nullifier_hash: nullifier, proof: vec![7u8; 256] }.data(),
        verdict::accounts::RegisterJuror {
            wallet: who.pubkey(),
            attester: attester.pubkey(),
            config: pda(&[verdict::CONFIG_SEED]),
            nullifier: pda(&[verdict::NULLIFIER_SEED, &nullifier]),
            juror: pda(&[verdict::JUROR_SEED, who.pubkey().as_ref()]),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    );
    send(env, vec![ix], who, &[attester])
}

/// New verified human (fresh nullifier) with some mUSDC.
fn juror(env: &mut Env, usdc: u64) -> Keypair {
    let k = user(env, usdc);
    env.nullifier_seq += 1;
    let n = [env.nullifier_seq; 32];
    let attester = env.attester.insecure_clone();
    register_juror_with(env, &k, n, &attester).expect("register juror");
    k
}

fn mark_verified(env: &mut Env, who: &Pubkey, attester: &Keypair) -> Result<(), String> {
    let payer = env.admin.insecure_clone();
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::MarkVerified {}.data(),
        verdict::accounts::MarkVerified {
            payer: payer.pubkey(),
            attester: attester.pubkey(),
            config: pda(&[verdict::CONFIG_SEED]),
            juror: pda(&[verdict::JUROR_SEED, who.as_ref()]),
            verified: pda(&[verdict::VERIFIED_SEED, who.as_ref()]),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    );
    send(env, vec![ix], &payer, &[attester])
}

fn propose_attester(env: &mut Env, who: &Keypair, new_attester: Pubkey) -> Result<(), String> {
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::ProposeAttester { new_attester }.data(),
        verdict::accounts::ProposeAttester {
            admin: who.pubkey(),
            config: pda(&[verdict::CONFIG_SEED]),
            pending: pda(&[verdict::PENDING_ATTESTER_SEED]),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    );
    send(env, vec![ix], who, &[])
}

fn apply_attester(env: &mut Env, who: &Keypair) -> Result<(), String> {
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::ApplyAttester {}.data(),
        verdict::accounts::ApplyAttester {
            admin: who.pubkey(),
            config: pda(&[verdict::CONFIG_SEED]),
            pending: pda(&[verdict::PENDING_ATTESTER_SEED]),
        }
        .to_account_metas(None),
    );
    send(env, vec![ix], who, &[])
}

fn vote(env: &mut Env, m: &Mkt, who: &Keypair, outcome: Outcome) -> Result<(), String> {
    let round = meta(env, m).round;
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::Vote { outcome }.data(),
        verdict::accounts::CastVote {
            voter: who.pubkey(),
            juror: pda(&[verdict::JUROR_SEED, who.pubkey().as_ref()]),
            market_meta: m.meta,
            vote: pda(&[verdict::VOTE_SEED, m.meta.as_ref(), &[round], who.pubkey().as_ref()]),
            voter_yes_ata: get_associated_token_address(&who.pubkey(), &m.yes_mint),
            voter_no_ata: get_associated_token_address(&who.pubkey(), &m.no_mint),
            verified: pda(&[verdict::VERIFIED_SEED, who.pubkey().as_ref()]),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    );
    send(env, vec![ix], who, &[])
}

fn claim(env: &mut Env, m: &Mkt, who: &Keypair) -> Result<(), String> {
    let round = meta(env, m).round;
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::ClaimJurorReward {}.data(),
        verdict::accounts::ClaimJurorReward {
            voter: who.pubkey(),
            market_meta: m.meta,
            vote: pda(&[verdict::VOTE_SEED, m.meta.as_ref(), &[round], who.pubkey().as_ref()]),
            escrow: m.escrow,
            voter_token: get_associated_token_address(&who.pubkey(), &env.mint),
            token_program: spl_token::ID,
        }
        .to_account_metas(None),
    );
    send(env, vec![ix], who, &[])
}

fn update_config(env: &mut Env, who: &Keypair, p: ConfigParams) -> Result<(), String> {
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::UpdateConfig { params: p }.data(),
        verdict::accounts::UpdateConfig { admin: who.pubkey(), config: pda(&[verdict::CONFIG_SEED]) }
            .to_account_metas(None),
    );
    send(env, vec![ix], who, &[])
}

fn meta(env: &Env, m: &Mkt) -> MarketMeta {
    let a = env.svm.get_account(&m.meta).unwrap();
    MarketMeta::try_deserialize(&mut a.data.as_slice()).unwrap()
}

/// pm-AMM Market layout: `resolved` at byte 312, `winning_side` at 313 (1=YES, 2=NO).
fn pm_resolved(env: &Env, m: &Mkt) -> (bool, u8, Pubkey) {
    let a = env.svm.get_account(&m.pm_market).unwrap();
    let authority = Pubkey::try_from(&a.data[8..40]).unwrap();
    (a.data[312] == 1, a.data[313], authority)
}

// ------------------------------------------------------------------ tests

#[test]
fn config_init_requires_upgrade_authority_and_bounds() {
    let mut env = setup_uninitialized();
    let intruder = user(&mut env, 0);
    let ix = init_config_ix(&env, &intruder.pubkey());
    assert_err(send(&mut env, vec![ix], &intruder, &[]), VerdictError::NotUpgradeAuthority);

    let admin = env.admin.insecure_clone();
    let ix = init_config_ix(&env, &admin.pubkey());
    send(&mut env, vec![ix], &admin, &[]).expect("upgrade authority can init");

    let p = params(&env);
    assert_err(update_config(&mut env, &intruder, p.clone()), VerdictError::Unauthorized);
    let mut bad = p.clone();
    bad.vote_secs = 365 * 24 * 3600;
    assert_err(update_config(&mut env, &admin, bad), VerdictError::InvalidParams);
    let mut bad = p;
    bad.min_bond = 0;
    assert_err(update_config(&mut env, &admin, bad), VerdictError::InvalidParams);
}

#[test]
fn undisputed_market_pays_bounty_and_fees_to_honest_proposer() {
    let mut env = setup();
    let creator = user(&mut env, 100 * USDC);
    let proposer = juror(&mut env, 100 * USDC);
    let unverified = user(&mut env, 100 * USDC);
    let m = create_market(&mut env, &creator, 424_242, 600).expect("create market");

    let (resolved, _, authority) = pm_resolved(&env, &m);
    assert!(!resolved);
    assert_eq!(authority, m.authority, "per-market Verdict PDA must be pm-AMM authority");

    fund_bounty(&mut env, &m, &creator, 20 * USDC).expect("bounty");
    // Simulate 3 mUSDC of pm-AMM creator fees accrued from trading.
    set_balance(&mut env, m.fee_account, 3 * USDC);

    assert_err(propose(&mut env, &m, &proposer, Outcome::Yes), VerdictError::MarketNotEnded);
    warp(&mut env, 601);
    assert!(propose(&mut env, &m, &unverified, Outcome::Yes).is_err(), "only verified humans propose");
    propose(&mut env, &m, &proposer, Outcome::Yes).expect("propose");
    assert_eq!(meta(&env, &m).bond_amount, MIN_BOND, "empty pool -> min bond");

    assert_err(finalize(&mut env, &m, &creator, &proposer.pubkey()), VerdictError::ChallengeWindowOpen);
    warp(&mut env, LIVENESS + 1);
    let late = juror(&mut env, 100 * USDC);
    assert_err(challenge(&mut env, &m, &late), VerdictError::ChallengeWindowClosed);
    assert_err(finalize(&mut env, &m, &creator, &creator.pubkey()), VerdictError::BadTokenOwner);
    finalize(&mut env, &m, &creator, &proposer.pubkey()).expect("finalize");
    assert_err(finalize(&mut env, &m, &creator, &proposer.pubkey()), VerdictError::WrongStatus);

    let (resolved, side, _) = pm_resolved(&env, &m);
    assert!(resolved);
    assert_eq!(side, 1, "YES");
    assert_eq!(meta(&env, &m).status, MarketStatus::Resolved);
    // bond back + 20 bounty + 3 fees
    assert_eq!(usdc_of(&env, &proposer), 100 * USDC + 23 * USDC);
    assert_eq!(token_balance(&env, m.escrow), 0);
    assert_eq!(token_balance(&env, m.fee_account), 0);
}

#[test]
fn bond_scales_with_pool_size() {
    let mut env = setup();
    let creator = user(&mut env, 0);
    let proposer = juror(&mut env, 10_000 * USDC);
    let m = create_market(&mut env, &creator, 31337, 400).unwrap();
    set_balance(&mut env, m.vault, 50_000 * USDC); // $50k pool
    warp(&mut env, 401);
    propose(&mut env, &m, &proposer, Outcome::No).unwrap();
    assert_eq!(meta(&env, &m).bond_amount, 500 * USDC, "1% of a $50k pool");
}

#[test]
fn dispute_goes_to_quorum_jury_with_conflict_and_timing_guards() {
    let mut env = setup();
    let creator = user(&mut env, 100 * USDC);
    let liar = juror(&mut env, 100 * USDC);
    let honest = juror(&mut env, 100 * USDC);
    let jurors: Vec<Keypair> = (0..3).map(|_| juror(&mut env, 0)).collect();
    let conflicted = juror(&mut env, 0);
    let m = create_market(&mut env, &creator, 777, 400).expect("create market");
    fund_bounty(&mut env, &m, &creator, 9 * USDC).unwrap();
    let yes_ata = get_associated_token_address(&conflicted.pubkey(), &m.yes_mint);
    set_token_account(&mut env, yes_ata, m.yes_mint, conflicted.pubkey(), 5 * USDC);
    warp(&mut env, 401);

    propose(&mut env, &m, &liar, Outcome::Yes).expect("propose");
    assert_err(challenge(&mut env, &m, &liar), VerdictError::SelfChallenge);
    challenge(&mut env, &m, &honest).expect("challenge");
    assert_eq!(meta(&env, &m).status, MarketStatus::Disputed);
    assert_eq!(token_balance(&env, m.escrow), 2 * MIN_BOND + 9 * USDC);

    // Sybil & attester guards.
    let sybil = user(&mut env, 0);
    let attester = env.attester.insecure_clone();
    assert!(register_juror_with(&mut env, &sybil, [1; 32], &attester).is_err(), "nullifier reuse blocked");
    let fake = Keypair::new();
    assert_err(register_juror_with(&mut env, &sybil, [200; 32], &fake), VerdictError::BadAttester);
    // Just-in-time juror registered after trading closed can't vote.
    let jit = juror(&mut env, 0);
    assert_err(vote(&mut env, &m, &jit, Outcome::No), VerdictError::RegisteredTooLate);
    // Parties are registered jurors but still can't vote.
    assert_err(vote(&mut env, &m, &liar, Outcome::Yes), VerdictError::PartyCannotVote);
    assert_err(vote(&mut env, &m, &honest, Outcome::No), VerdictError::PartyCannotVote);
    // Position holder blocked.
    assert_err(vote(&mut env, &m, &conflicted, Outcome::Yes), VerdictError::JurorHasPosition);

    vote(&mut env, &m, &jurors[0], Outcome::No).expect("vote");
    assert!(vote(&mut env, &m, &jurors[0], Outcome::No).is_err(), "double vote blocked");
    vote(&mut env, &m, &jurors[1], Outcome::No).expect("vote");

    assert_err(finalize(&mut env, &m, &creator, &honest.pubkey()), VerdictError::VotingOpen);
    assert_err(claim(&mut env, &m, &jurors[0]), VerdictError::WrongStatus);
    warp(&mut env, VOTE_SECS + 1);
    assert_err(vote(&mut env, &m, &jurors[2], Outcome::Yes), VerdictError::VotingClosed);
    finalize(&mut env, &m, &creator, &honest.pubkey()).expect("finalize dispute");

    let (resolved, side, _) = pm_resolved(&env, &m);
    assert!(resolved);
    assert_eq!(side, 2, "NO");
    let mm = meta(&env, &m);
    assert_eq!(mm.final_outcome, Outcome::No);
    assert_eq!(mm.majority_votes, 2);

    // Honest challenger: own bond + half the liar's + the bounty. Liar loses the bond.
    assert_eq!(usdc_of(&env, &honest), 100 * USDC + MIN_BOND / 2 + 9 * USDC);
    assert_eq!(usdc_of(&env, &liar), 100 * USDC - MIN_BOND);

    // Majority jurors split the other half of the liar's bond.
    let share = (MIN_BOND - MIN_BOND / 2) / 2;
    claim(&mut env, &m, &jurors[0]).expect("claim");
    assert_err(claim(&mut env, &m, &jurors[0]), VerdictError::AlreadyClaimed);
    claim(&mut env, &m, &jurors[1]).expect("claim");
    assert_eq!(usdc_of(&env, &jurors[0]), share);
    assert_eq!(token_balance(&env, m.escrow), 0);
}

#[test]
fn minority_juror_cannot_claim_and_escrow_ends_empty() {
    let mut env = setup();
    let creator = user(&mut env, 100 * USDC);
    let a = juror(&mut env, 100 * USDC);
    let b = juror(&mut env, 100 * USDC);
    let j: Vec<Keypair> = (0..3).map(|_| juror(&mut env, 0)).collect();
    let m = create_market(&mut env, &creator, 4242, 400).unwrap();
    fund_bounty(&mut env, &m, &creator, 1).unwrap(); // odd unit of bounty
    warp(&mut env, 401);
    propose(&mut env, &m, &a, Outcome::Yes).unwrap();
    challenge(&mut env, &m, &b).unwrap();
    vote(&mut env, &m, &j[0], Outcome::Yes).unwrap();
    vote(&mut env, &m, &j[1], Outcome::Yes).unwrap();
    vote(&mut env, &m, &j[2], Outcome::No).unwrap();
    warp(&mut env, VOTE_SECS + 1);
    finalize(&mut env, &m, &creator, &a.pubkey()).unwrap();
    assert_err(claim(&mut env, &m, &j[2]), VerdictError::NotInMajority);
    claim(&mut env, &m, &j[0]).unwrap();
    claim(&mut env, &m, &j[1]).unwrap();
    assert_eq!(token_balance(&env, m.escrow), 0, "rounding remainder went to the winner");
}

#[test]
fn no_quorum_extends_then_aborts_and_reopens_for_a_new_round() {
    let mut env = setup();
    let creator = user(&mut env, 0);
    let a = juror(&mut env, 100 * USDC);
    let b = juror(&mut env, 100 * USDC);
    let c = juror(&mut env, 100 * USDC);
    let j1 = juror(&mut env, 0);
    let j2 = juror(&mut env, 0);
    let m = create_market(&mut env, &creator, 9, 360).unwrap();
    warp(&mut env, 361);
    propose(&mut env, &m, &a, Outcome::No).unwrap();
    challenge(&mut env, &m, &b).unwrap();
    vote(&mut env, &m, &j1, Outcome::Yes).unwrap(); // 1 vote < quorum of 2
    warp(&mut env, VOTE_SECS + 1);

    assert_err(abort(&mut env, &m, &creator, &a.pubkey(), &b.pubkey()), VerdictError::CannotAbortYet);
    let before = meta(&env, &m).dispute_end_ts;
    finalize(&mut env, &m, &creator, &a.pubkey()).expect("extension");
    let mm = meta(&env, &m);
    assert_eq!(mm.status, MarketStatus::Disputed);
    assert_eq!(mm.extensions, 1);
    assert!(mm.dispute_end_ts > before);

    warp(&mut env, VOTE_SECS + 1);
    assert_err(finalize(&mut env, &m, &creator, &a.pubkey()), VerdictError::NoDecision);
    abort(&mut env, &m, &creator, &a.pubkey(), &b.pubkey()).expect("abort");
    let mm = meta(&env, &m);
    assert_eq!(mm.status, MarketStatus::Open);
    assert_eq!(mm.round, 1);
    // 20% of each bond is burned: stalling is never free, and it doesn't grow the bounty.
    let penalty = MIN_BOND / 5;
    assert_eq!(usdc_of(&env, &a), 100 * USDC - penalty);
    assert_eq!(usdc_of(&env, &b), 100 * USDC - penalty);
    assert_eq!(mm.bounty, 0);
    assert_eq!(token_balance(&env, m.escrow), 0, "penalties burned, nothing left in escrow");
    assert!(!pm_resolved(&env, &m).0);

    // New round: neither party of the aborted dispute may propose; the bond doubles; same
    // jurors can vote again; now decided.
    assert_err(propose(&mut env, &m, &a, Outcome::No), VerdictError::PartyOfAbortedRound);
    assert_err(propose(&mut env, &m, &b, Outcome::No), VerdictError::PartyOfAbortedRound);
    propose(&mut env, &m, &c, Outcome::No).unwrap();
    let mm = meta(&env, &m);
    assert_eq!(mm.bond_amount, 2 * MIN_BOND, "bond escalates after an abort");
    assert_eq!(mm.challenger, Pubkey::default(), "new proposal clears the old challenger");
    challenge(&mut env, &m, &b).unwrap();
    vote(&mut env, &m, &j1, Outcome::No).expect("vote again in round 1");
    vote(&mut env, &m, &j2, Outcome::No).unwrap();
    warp(&mut env, VOTE_SECS + 1);
    finalize(&mut env, &m, &creator, &c.pubkey()).expect("decided");
    assert_eq!(pm_resolved(&env, &m).1, 2);
    // Proposer was right: bond back + half of the challenger's.
    assert_eq!(usdc_of(&env, &c), 100 * USDC + MIN_BOND);
}

/// Two disputes in a row that end without a decision: the market stops taking proposals and
/// anyone can settle it to the answer its creator chose at creation; the bounty goes back to the
/// creator.
#[test]
fn two_aborted_disputes_settle_the_market_to_its_fallback_answer() {
    let mut env = setup();
    let creator = user(&mut env, 100 * USDC);
    let a = juror(&mut env, 100 * USDC);
    let b = juror(&mut env, 100 * USDC);
    let c = juror(&mut env, 100 * USDC);
    let d = juror(&mut env, 100 * USDC);
    let e = juror(&mut env, 100 * USDC);
    let m = create_market_with(&mut env, &creator, 7070, 360, Outcome::No).unwrap();
    assert_eq!(meta(&env, &m).fallback, Fallback::No);
    fund_bounty(&mut env, &m, &creator, 20 * USDC).unwrap();
    warp(&mut env, 361);

    for (p, ch) in [(&a, &b), (&c, &d)] {
        propose(&mut env, &m, p, Outcome::Yes).unwrap();
        challenge(&mut env, &m, ch).unwrap();
        warp(&mut env, VOTE_SECS + 1);
        finalize(&mut env, &m, &creator, &p.pubkey()).expect("extension");
        warp(&mut env, VOTE_SECS + 1);
        if meta(&env, &m).round == 0 {
            abort(&mut env, &m, &creator, &p.pubkey(), &ch.pubkey()).expect("first abort");
            // One abort is not enough: the market reopens and settling to the fallback is refused.
            assert_err(finalize(&mut env, &m, &e, &creator.pubkey()), VerdictError::WrongStatus);
        } else {
            abort(&mut env, &m, &creator, &p.pubkey(), &ch.pubkey()).expect("second abort");
        }
    }
    let mm = meta(&env, &m);
    assert_eq!((mm.status, mm.round), (MarketStatus::Open, 2));
    assert_err(propose(&mut env, &m, &e, Outcome::Yes), VerdictError::FallbackDue);
    assert_err(finalize(&mut env, &m, &e, &e.pubkey()), VerdictError::BadTokenOwner);

    let before = usdc_of(&env, &creator);
    finalize(&mut env, &m, &e, &creator.pubkey()).expect("settle to the fallback answer");
    let mm = meta(&env, &m);
    assert_eq!(mm.status, MarketStatus::Resolved);
    assert_eq!(mm.final_outcome, Outcome::No);
    assert!(!mm.disputed);
    assert_eq!(pm_resolved(&env, &m).1, 2, "pm-AMM resolved NO");
    assert_eq!(usdc_of(&env, &creator), before + 20 * USDC, "bounty back to the creator");
    assert_eq!(token_balance(&env, m.escrow), 0);
}

/// Markets created before the fallback field read it as `Unset` (their spare bytes are zero) and
/// keep reopening after every aborted dispute, as before.
#[test]
fn markets_without_a_fallback_keep_reopening() {
    let mut env = setup();
    let creator = user(&mut env, 0);
    let js: Vec<Keypair> = (0..5).map(|_| juror(&mut env, 100 * USDC)).collect();
    let m = create_market(&mut env, &creator, 7171, 360).unwrap();
    // Rewrite the account as an old one: the serialized struct without its last byte.
    let mut acct = env.svm.get_account(&m.meta).unwrap();
    let mut mm = meta(&env, &m);
    mm.fallback = Fallback::Unset;
    let mut bytes = Vec::new();
    mm.try_serialize(&mut bytes).unwrap();
    let len = bytes.len() - 1;
    acct.data[..len].copy_from_slice(&bytes[..len]);
    acct.data[len..].fill(0);
    env.svm.set_account(m.meta, acct).unwrap();
    assert_eq!(meta(&env, &m).fallback, Fallback::Unset);

    warp(&mut env, 361);
    for i in 0..2 {
        let (p, ch) = (&js[2 * i], &js[2 * i + 1]);
        propose(&mut env, &m, p, Outcome::Yes).unwrap();
        challenge(&mut env, &m, ch).unwrap();
        warp(&mut env, VOTE_SECS + 1);
        finalize(&mut env, &m, &creator, &p.pubkey()).expect("extension");
        warp(&mut env, VOTE_SECS + 1);
        abort(&mut env, &m, &creator, &p.pubkey(), &ch.pubkey()).expect("abort");
    }
    assert_eq!(meta(&env, &m).round, 2);
    propose(&mut env, &m, &js[4], Outcome::Yes).expect("still takes proposals");
}

/// H3: a market can take verified humans only; demo jurors (no `VerifiedHuman`) are refused,
/// and only the attester can mark a registered juror as verified.
#[test]
fn verified_only_markets_refuse_demo_jurors() {
    let mut env = setup();
    let creator = user(&mut env, 0);
    let a = juror(&mut env, 100 * USDC);
    let b = juror(&mut env, 100 * USDC);
    let demo = juror(&mut env, 0);
    let real: Vec<Keypair> = (0..2).map(|_| juror(&mut env, 0)).collect();
    let intruder = Keypair::new();
    assert_err(mark_verified(&mut env, &real[0].pubkey(), &intruder), VerdictError::BadAttester);
    let attester = env.attester.insecure_clone();
    for r in &real {
        mark_verified(&mut env, &r.pubkey(), &attester).expect("attester marks a verified juror");
    }
    let unregistered = Keypair::new();
    assert!(mark_verified(&mut env, &unregistered.pubkey(), &attester).is_err(), "must be a registered juror");

    let m = create_market_full(&mut env, &creator, 8080, 360, Outcome::No, true).unwrap();
    assert_eq!(meta(&env, &m).juror_policy, JurorPolicy::VerifiedOnly);
    warp(&mut env, 361);
    propose(&mut env, &m, &a, Outcome::Yes).unwrap();
    challenge(&mut env, &m, &b).unwrap();
    assert_err(vote(&mut env, &m, &demo, Outcome::Yes), VerdictError::NeedsVerifiedJuror);
    vote(&mut env, &m, &real[0], Outcome::Yes).expect("verified juror votes");
    vote(&mut env, &m, &real[1], Outcome::Yes).unwrap();
    warp(&mut env, VOTE_SECS + 1);
    finalize(&mut env, &m, &creator, &a.pubkey()).expect("decided by verified jurors");

    // Markets that allow any registered juror still take demo jurors.
    let m2 = create_market(&mut env, &creator, 8081, 360).unwrap();
    assert_eq!(meta(&env, &m2).juror_policy, JurorPolicy::AnyRegistered);
}

/// L3: the market creator can't sit on its jury.
#[test]
fn creator_cannot_vote_on_own_market() {
    let mut env = setup();
    let creator = juror(&mut env, 0);
    let a = juror(&mut env, 100 * USDC);
    let b = juror(&mut env, 100 * USDC);
    let m = create_market(&mut env, &creator, 9090, 360).unwrap();
    warp(&mut env, 361);
    propose(&mut env, &m, &a, Outcome::Yes).unwrap();
    challenge(&mut env, &m, &b).unwrap();
    assert_err(vote(&mut env, &m, &creator, Outcome::Yes), VerdictError::PartyCannotVote);
}

/// L3: the attester only changes through a public, delayed schedule.
#[test]
fn attester_change_is_delayed() {
    let mut env = setup();
    let admin = env.admin.insecure_clone();
    let new_attester = Keypair::new();
    let mut p = params(&env);
    p.attester = new_attester.pubkey();
    assert_err(update_config(&mut env, &admin, p), VerdictError::AttesterChangeNeedsDelay);

    let intruder = user(&mut env, 0);
    assert_err(propose_attester(&mut env, &intruder, new_attester.pubkey()), VerdictError::Unauthorized);
    propose_attester(&mut env, &admin, new_attester.pubkey()).expect("schedule");
    assert_err(apply_attester(&mut env, &admin), VerdictError::AttesterChangeNotDue);
    // The old attester still registers jurors during the delay.
    let j = user(&mut env, 0);
    assert_err(register_juror_with(&mut env, &j, [201; 32], &new_attester), VerdictError::BadAttester);
    warp(&mut env, ATTESTER_CHANGE_DELAY_SECS + 1);
    apply_attester(&mut env, &admin).expect("apply after the delay");
    register_juror_with(&mut env, &j, [201; 32], &new_attester).expect("new attester works");
    let old = env.attester.insecure_clone();
    let k = user(&mut env, 0);
    assert_err(register_juror_with(&mut env, &k, [202; 32], &old), VerdictError::BadAttester);
}

#[test]
fn escalating_bond_is_capped_at_the_market_max() {
    let mut env = setup();
    let admin = env.admin.insecure_clone();
    let mut p = params(&env);
    p.max_bond = 15 * USDC;
    update_config(&mut env, &admin, p).expect("lower max bond");
    let creator = user(&mut env, 0);
    let a = juror(&mut env, 100 * USDC);
    let b = juror(&mut env, 100 * USDC);
    let c = juror(&mut env, 100 * USDC);
    let m = create_market(&mut env, &creator, 31, 360).unwrap();
    warp(&mut env, 361);
    propose(&mut env, &m, &a, Outcome::Yes).unwrap();
    challenge(&mut env, &m, &b).unwrap();
    warp(&mut env, VOTE_SECS + 1);
    finalize(&mut env, &m, &creator, &a.pubkey()).expect("extension");
    warp(&mut env, VOTE_SECS + 1);
    abort(&mut env, &m, &creator, &a.pubkey(), &b.pubkey()).expect("abort");
    propose(&mut env, &m, &c, Outcome::Yes).unwrap();
    assert_eq!(meta(&env, &m).bond_amount, 15 * USDC, "doubling stops at the max bond");
}

#[test]
fn jurors_may_hold_a_small_stake_but_not_more() {
    let mut env = setup();
    let creator = user(&mut env, 0);
    let a = juror(&mut env, 100 * USDC);
    let b = juror(&mut env, 100 * USDC);
    let small = juror(&mut env, 0);
    let big = juror(&mut env, 0);
    let m = create_market(&mut env, &creator, 32, 360).unwrap();
    // Bond is the 10 mUSDC minimum here, so the allowance is max(1 token, 10 / 10) = 1 token.
    let s = get_associated_token_address(&small.pubkey(), &m.yes_mint);
    set_token_account(&mut env, s, m.yes_mint, small.pubkey(), USDC);
    let g = get_associated_token_address(&big.pubkey(), &m.no_mint);
    set_token_account(&mut env, g, m.no_mint, big.pubkey(), USDC + 1);
    warp(&mut env, 361);
    propose(&mut env, &m, &a, Outcome::Yes).unwrap();
    challenge(&mut env, &m, &b).unwrap();
    vote(&mut env, &m, &small, Outcome::Yes).expect("1 token is tolerated");
    assert_err(vote(&mut env, &m, &big, Outcome::No), VerdictError::JurorHasPosition);
}

#[test]
fn challenging_an_honest_proposal_with_allied_jurors_does_not_pay() {
    // Attack: challenge a correct proposal; allied jurors vote truthfully to collect the bounty.
    let mut env = setup();
    let creator = user(&mut env, 1_000 * USDC);
    let honest = juror(&mut env, 100 * USDC);
    let attacker = juror(&mut env, 100 * USDC);
    let allies: Vec<Keypair> = (0..2).map(|_| juror(&mut env, 0)).collect();
    let m = create_market(&mut env, &creator, 5151, 400).unwrap();
    fund_bounty(&mut env, &m, &creator, 500 * USDC).unwrap();
    warp(&mut env, 401);
    propose(&mut env, &m, &honest, Outcome::Yes).unwrap();
    challenge(&mut env, &m, &attacker).unwrap();
    vote(&mut env, &m, &allies[0], Outcome::Yes).unwrap();
    vote(&mut env, &m, &allies[1], Outcome::Yes).unwrap();
    warp(&mut env, VOTE_SECS + 1);
    finalize(&mut env, &m, &creator, &honest.pubkey()).unwrap();
    claim(&mut env, &m, &allies[0]).unwrap();
    claim(&mut env, &m, &allies[1]).unwrap();
    let attacker_side = usdc_of(&env, &attacker) + usdc_of(&env, &allies[0]) + usdc_of(&env, &allies[1]);
    assert!(attacker_side < 100 * USDC, "attack must lose money, side ends with {attacker_side}");
    assert_eq!(usdc_of(&env, &honest), 100 * USDC + MIN_BOND / 2 + 500 * USDC);
}

#[test]
fn jurors_registered_after_trading_closed_cannot_vote_even_after_an_abort() {
    let mut env = setup();
    let creator = user(&mut env, 0);
    let a = juror(&mut env, 100 * USDC);
    let b = juror(&mut env, 100 * USDC);
    let m = create_market(&mut env, &creator, 6262, 360).unwrap();
    warp(&mut env, 361);
    let late = juror(&mut env, 0); // registered after end_ts, before any proposal
    propose(&mut env, &m, &a, Outcome::Yes).unwrap();
    challenge(&mut env, &m, &b).unwrap();
    assert_err(vote(&mut env, &m, &late, Outcome::Yes), VerdictError::RegisteredTooLate);
    warp(&mut env, VOTE_SECS + 1);
    finalize(&mut env, &m, &creator, &a.pubkey()).unwrap(); // extend
    warp(&mut env, VOTE_SECS + 1);
    abort(&mut env, &m, &creator, &a.pubkey(), &b.pubkey()).unwrap();
    let c = juror(&mut env, 100 * USDC);
    propose(&mut env, &m, &c, Outcome::Yes).unwrap();
    challenge(&mut env, &m, &b).unwrap();
    assert_err(vote(&mut env, &m, &late, Outcome::Yes), VerdictError::RegisteredTooLate);
}

#[test]
fn nonzero_tie_extends_and_votes_after_extension_count() {
    let mut env = setup();
    let creator = user(&mut env, 0);
    let a = juror(&mut env, 100 * USDC);
    let b = juror(&mut env, 100 * USDC);
    let j: Vec<Keypair> = (0..3).map(|_| juror(&mut env, 0)).collect();
    let m = create_market(&mut env, &creator, 10, 360).unwrap();
    warp(&mut env, 361);
    propose(&mut env, &m, &a, Outcome::Yes).unwrap();
    challenge(&mut env, &m, &b).unwrap();
    vote(&mut env, &m, &j[0], Outcome::Yes).unwrap();
    vote(&mut env, &m, &j[1], Outcome::No).unwrap();
    warp(&mut env, VOTE_SECS + 1);
    finalize(&mut env, &m, &creator, &a.pubkey()).expect("tie -> extension");
    assert_eq!(meta(&env, &m).extensions, 1);
    vote(&mut env, &m, &j[2], Outcome::No).expect("vote during extension");
    warp(&mut env, VOTE_SECS + 1);
    finalize(&mut env, &m, &creator, &b.pubkey()).expect("decided after extension");
    assert_eq!(meta(&env, &m).final_outcome, Outcome::No);
}

#[test]
fn rejects_short_markets_and_spoofed_pm_accounts() {
    let mut env = setup();
    let creator = user(&mut env, 0);
    assert_err(create_market(&mut env, &creator, 1, 60).map(|_| ()), VerdictError::MarketTooShort);
    assert_err(create_market(&mut env, &creator, 3, 300).map(|_| ()), VerdictError::MarketTooShort);

    // Spoofed pm-AMM market address (meta/authority derived from the fake one).
    let real = mkt_accounts(&env, 2);
    let fake_market = Pubkey::new_unique();
    let meta = pda(&[verdict::MARKET_META_SEED, fake_market.as_ref()]);
    let authority = pda(&[verdict::AUTHORITY_SEED, fake_market.as_ref()]);
    let spoof = Mkt {
        pm_market: fake_market,
        meta,
        escrow: pda(&[verdict::ESCROW_SEED, meta.as_ref()]),
        authority,
        fee_account: get_associated_token_address(&authority, &env.mint),
        ..real
    };
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::CreateMarket {
            market_id: 2,
            end_ts: now(&env) + 600,
            question: "q".into(),
            rules: "".into(),
            initial_price_bps: 5000,
            fallback: Outcome::No,
            verified_jurors_only: false,
        }
        .data(),
        create_market_metas(&env, &creator.pubkey(), &spoof),
    );
    assert_err(send(&mut env, vec![ix], &creator, &[]), VerdictError::BadPmAmmAccount);
}
