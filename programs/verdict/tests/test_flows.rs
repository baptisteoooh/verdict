//! End-to-end flows against the real pm-AMM + Metaplex binaries (dumped from devnet).
use {
    anchor_lang::{
        prelude::{Clock, Pubkey},
        solana_program::{instruction::{AccountMeta, Instruction}, system_program},
        AccountDeserialize, InstructionData, ToAccountMetas,
    },
    anchor_spl::{associated_token::get_associated_token_address, token::spl_token},
    litesvm::LiteSVM,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
    verdict::{pm_amm, state::*, ConfigParams, PM_AMM_PROGRAM_ID, TOKEN_METADATA_PROGRAM_ID},
};

const FIXTURES: &str = "/root/vbuild/fixtures";
const BOND: u64 = 50_000_000; // 50 mUSDC
const LIVENESS: i64 = 120;
const VOTE_SECS: i64 = 300;

struct Env {
    svm: LiteSVM,
    admin: Keypair,
    attester: Keypair,
    mint: Pubkey,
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
    env.svm.send_transaction(tx).map(|_| ()).map_err(|e| {
        format!("{:?}\n{}", e.err, e.meta.logs.join("\n"))
    })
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
    use solana_program_pack::Pack;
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
            solana_account::Account {
                lamports: 2_039_280,
                data,
                owner: spl_token::ID,
                executable: false,
                rent_epoch: 0,
            },
        )
        .unwrap();
}

fn token_balance(env: &Env, address: Pubkey) -> u64 {
    use solana_program_pack::Pack;
    let a = env.svm.get_account(&address).unwrap();
    spl_token::state::Account::unpack(&a.data).unwrap().amount
}

fn setup() -> Env {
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
    let verdict_so = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/verdict.so"));
    svm.add_program(verdict::id(), verdict_so).unwrap();
    svm.add_program(PM_AMM_PROGRAM_ID, &std::fs::read(format!("{FIXTURES}/pm_amm.so")).unwrap())
        .unwrap();
    svm.add_program(
        TOKEN_METADATA_PROGRAM_ID,
        &std::fs::read(format!("{FIXTURES}/mpl_token_metadata.so")).unwrap(),
    )
    .unwrap();
    let mut clock: Clock = svm.get_sysvar();
    clock.unix_timestamp = 1_765_000_000;
    svm.set_sysvar(&clock);

    let admin = Keypair::new();
    let attester = Keypair::new();
    svm.airdrop(&admin.pubkey(), 100_000_000_000).unwrap();

    // mock USDC mint (6 decimals)
    use solana_program_pack::Pack;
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

    let mut env = Env { svm, admin, attester, mint };
    let config = pda(&[verdict::CONFIG_SEED]);
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::InitializeConfig {
            params: ConfigParams {
                attester: env.attester.pubkey(),
                bond_amount: BOND,
                liveness_secs: LIVENESS,
                vote_secs: VOTE_SECS,
                market_funding_lamports: 100_000_000,
            },
        }
        .data(),
        verdict::accounts::InitializeConfig {
            admin: env.admin.pubkey(),
            config,
            collateral_mint: env.mint,
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    );
    let admin = env.admin.insecure_clone();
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

struct Mkt {
    pm_market: Pubkey,
    meta: Pubkey,
    escrow: Pubkey,
    yes_mint: Pubkey,
    no_mint: Pubkey,
}

fn create_market(env: &mut Env, creator: &Keypair, market_id: u64, duration: i64) -> Result<Mkt, String> {
    let (pm_market, _) = pm_amm::market_pda(market_id);
    let yes_mint = pm_amm::yes_mint_pda(&pm_market);
    let no_mint = pm_amm::no_mint_pda(&pm_market);
    let meta = pda(&[verdict::MARKET_META_SEED, pm_market.as_ref()]);
    let escrow = pda(&[verdict::ESCROW_SEED, meta.as_ref()]);
    let end_ts = now(env) + duration;
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::CreateMarket {
            market_id,
            end_ts,
            question: "Will SOL close above $300 on Dec 31?".into(),
            rules: "Resolves YES if the Coinbase SOL-USD daily close on 2026-12-31 is above 300.".into(),
            initial_price_bps: 5000,
        }
        .data(),
        verdict::accounts::CreateMarket {
            creator: creator.pubkey(),
            config: pda(&[verdict::CONFIG_SEED]),
            authority: pda(&[verdict::AUTHORITY_SEED]),
            market_meta: meta,
            escrow,
            collateral_mint: env.mint,
            pm_market,
            yes_mint,
            no_mint,
            pm_vault: pm_amm::vault_pda(&pm_market),
            yes_metadata: pm_amm::metadata_pda(&yes_mint),
            no_metadata: pm_amm::metadata_pda(&no_mint),
            token_metadata_program: TOKEN_METADATA_PROGRAM_ID,
            pm_amm_program: PM_AMM_PROGRAM_ID,
            token_program: spl_token::ID,
            system_program: system_program::ID,
            rent: anchor_lang::prelude::rent::ID,
        }
        .to_account_metas(None),
    );
    send(env, vec![ix], creator, &[])?;
    Ok(Mkt { pm_market, meta, escrow, yes_mint, no_mint })
}

fn propose(env: &mut Env, m: &Mkt, who: &Keypair, outcome: Outcome) -> Result<(), String> {
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::Propose { outcome }.data(),
        verdict::accounts::Propose {
            proposer: who.pubkey(),
            market_meta: m.meta,
            escrow: m.escrow,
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
            config: pda(&[verdict::CONFIG_SEED]),
            market_meta: m.meta,
            escrow: m.escrow,
            winner_token: get_associated_token_address(winner, &env.mint),
            authority: pda(&[verdict::AUTHORITY_SEED]),
            pm_market: m.pm_market,
            pm_amm_program: PM_AMM_PROGRAM_ID,
            token_program: spl_token::ID,
        }
        .to_account_metas(None),
    );
    send(env, vec![ix], cranker, &[])
}

fn register_juror(env: &mut Env, who: &Keypair, nullifier: [u8; 32]) -> Result<(), String> {
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::RegisterJuror { nullifier_hash: nullifier }.data(),
        verdict::accounts::RegisterJuror {
            wallet: who.pubkey(),
            attester: env.attester.pubkey(),
            config: pda(&[verdict::CONFIG_SEED]),
            nullifier: pda(&[verdict::NULLIFIER_SEED, &nullifier]),
            juror: pda(&[verdict::JUROR_SEED, who.pubkey().as_ref()]),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    );
    let attester = env.attester.insecure_clone();
    send(env, vec![ix], who, &[&attester])
}

fn vote(env: &mut Env, m: &Mkt, who: &Keypair, outcome: Outcome) -> Result<(), String> {
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::Vote { outcome }.data(),
        verdict::accounts::CastVote {
            voter: who.pubkey(),
            juror: pda(&[verdict::JUROR_SEED, who.pubkey().as_ref()]),
            market_meta: m.meta,
            vote: pda(&[verdict::VOTE_SEED, m.meta.as_ref(), who.pubkey().as_ref()]),
            voter_yes_ata: get_associated_token_address(&who.pubkey(), &m.yes_mint),
            voter_no_ata: get_associated_token_address(&who.pubkey(), &m.no_mint),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    );
    send(env, vec![ix], who, &[])
}

fn claim(env: &mut Env, m: &Mkt, who: &Keypair) -> Result<(), String> {
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::ClaimJurorReward {}.data(),
        verdict::accounts::ClaimJurorReward {
            voter: who.pubkey(),
            market_meta: m.meta,
            vote: pda(&[verdict::VOTE_SEED, m.meta.as_ref(), who.pubkey().as_ref()]),
            escrow: m.escrow,
            voter_token: get_associated_token_address(&who.pubkey(), &env.mint),
            token_program: spl_token::ID,
        }
        .to_account_metas(None),
    );
    send(env, vec![ix], who, &[])
}

fn meta(env: &Env, m: &Mkt) -> MarketMeta {
    let a = env.svm.get_account(&m.meta).unwrap();
    MarketMeta::try_deserialize(&mut a.data.as_slice()).unwrap()
}

/// pm-AMM Market layout: `resolved` at byte 312, `winning_side` at 313.
fn pm_resolved(env: &Env, m: &Mkt) -> (bool, u8, Pubkey) {
    let a = env.svm.get_account(&m.pm_market).unwrap();
    let authority = Pubkey::try_from(&a.data[8..40]).unwrap();
    (a.data[312] == 1, a.data[313], authority)
}

#[test]
fn undisputed_market_resolves_through_pm_amm() {
    let mut env = setup();
    let creator = user(&mut env, 0);
    let proposer = user(&mut env, 100_000_000);
    let m = create_market(&mut env, &creator, 424_242, 600).expect("create market");

    let (resolved, _, authority) = pm_resolved(&env, &m);
    assert!(!resolved);
    assert_eq!(authority, pda(&[verdict::AUTHORITY_SEED]), "Verdict PDA must be pm-AMM authority");

    // Too early to propose.
    assert!(propose(&mut env, &m, &proposer, Outcome::Yes).is_err());
    warp(&mut env, 601);
    propose(&mut env, &m, &proposer, Outcome::Yes).expect("propose");
    assert_eq!(token_balance(&env, m.escrow), BOND);

    // Can't finalize during the challenge window.
    assert!(finalize(&mut env, &m, &creator, &proposer.pubkey()).is_err());
    warp(&mut env, LIVENESS + 1);
    // Wrong winner account is rejected.
    assert!(finalize(&mut env, &m, &creator, &creator.pubkey()).is_err());
    finalize(&mut env, &m, &creator, &proposer.pubkey()).expect("finalize");

    let (resolved, side, _) = pm_resolved(&env, &m);
    assert!(resolved);
    assert_eq!(side, 1, "YES (pm-AMM stores 1=YES, 2=NO)");
    assert_eq!(meta(&env, &m).status, MarketStatus::Resolved);
    assert_eq!(token_balance(&env, get_associated_token_address(&proposer.pubkey(), &env.mint)), 100_000_000);
}

#[test]
fn disputed_market_goes_to_jury_and_conflicted_jurors_are_blocked() {
    let mut env = setup();
    let creator = user(&mut env, 0);
    let liar = user(&mut env, 100_000_000);
    let honest = user(&mut env, 100_000_000);
    let m = create_market(&mut env, &creator, 777, 400).expect("create market");
    warp(&mut env, 401);

    propose(&mut env, &m, &liar, Outcome::Yes).expect("propose");
    assert!(challenge(&mut env, &m, &liar).is_err(), "self-challenge blocked");
    challenge(&mut env, &m, &honest).expect("challenge");
    assert_eq!(meta(&env, &m).status, MarketStatus::Disputed);
    assert_eq!(token_balance(&env, m.escrow), 2 * BOND);

    // Jurors: 3 honest, 1 holding YES tokens (conflicted).
    let jurors: Vec<Keypair> = (0..3).map(|_| user(&mut env, 0)).collect();
    for (i, j) in jurors.iter().enumerate() {
        register_juror(&mut env, j, [i as u8 + 1; 32]).expect("register juror");
    }
    let conflicted = user(&mut env, 0);
    register_juror(&mut env, &conflicted, [9; 32]).expect("register conflicted");
    let yes_ata = get_associated_token_address(&conflicted.pubkey(), &m.yes_mint);
    set_token_account(&mut env, yes_ata, m.yes_mint, conflicted.pubkey(), 5_000_000);

    // Same World ID nullifier can't register a second wallet (sybil).
    let sybil = user(&mut env, 0);
    assert!(register_juror(&mut env, &sybil, [1; 32]).is_err(), "nullifier reuse blocked");
    // Registration without the attester's key is impossible (attester is a required signer);
    // a wrong attester is rejected.
    {
        let fake = Keypair::new();
        let real = std::mem::replace(&mut env.attester, fake);
        assert!(register_juror(&mut env, &sybil, [42; 32]).is_err(), "fake attester blocked");
        env.attester = real;
    }

    assert!(vote(&mut env, &m, &conflicted, Outcome::Yes).is_err(), "position holder blocked");
    assert!(vote(&mut env, &m, &liar, Outcome::Yes).is_err(), "non-juror blocked");
    vote(&mut env, &m, &jurors[0], Outcome::No).expect("vote");
    assert!(vote(&mut env, &m, &jurors[0], Outcome::No).is_err(), "double vote blocked");
    vote(&mut env, &m, &jurors[1], Outcome::No).expect("vote");
    vote(&mut env, &m, &jurors[2], Outcome::Yes).expect("vote");

    assert!(finalize(&mut env, &m, &creator, &honest.pubkey()).is_err(), "voting still open");
    warp(&mut env, VOTE_SECS + 1);
    assert!(vote(&mut env, &m, &jurors[2], Outcome::No).is_err(), "voting closed");
    finalize(&mut env, &m, &creator, &honest.pubkey()).expect("finalize dispute");

    let (resolved, side, _) = pm_resolved(&env, &m);
    assert!(resolved);
    assert_eq!(side, 2, "NO");
    let mm = meta(&env, &m);
    assert_eq!(mm.final_outcome, Outcome::No);
    assert_eq!(mm.majority_votes, 2);

    // Honest challenger: own bond + half the liar's bond.
    let honest_ata = get_associated_token_address(&honest.pubkey(), &env.mint);
    assert_eq!(token_balance(&env, honest_ata), 100_000_000 + BOND / 2);
    // Liar lost the bond.
    assert_eq!(token_balance(&env, get_associated_token_address(&liar.pubkey(), &env.mint)), 100_000_000 - BOND);

    // Majority jurors split the other half; minority juror gets nothing.
    let share = (BOND - BOND / 2) / 2;
    claim(&mut env, &m, &jurors[0]).expect("claim");
    assert!(claim(&mut env, &m, &jurors[0]).is_err(), "double claim blocked");
    claim(&mut env, &m, &jurors[1]).expect("claim");
    assert!(claim(&mut env, &m, &jurors[2]).is_err(), "minority can't claim");
    assert_eq!(token_balance(&env, get_associated_token_address(&jurors[0].pubkey(), &env.mint)), share);
    assert_eq!(token_balance(&env, m.escrow), 0);
}

#[test]
fn tie_extends_voting() {
    let mut env = setup();
    let creator = user(&mut env, 0);
    let a = user(&mut env, 100_000_000);
    let b = user(&mut env, 100_000_000);
    let m = create_market(&mut env, &creator, 9, 360).expect("create");
    warp(&mut env, 361);
    propose(&mut env, &m, &a, Outcome::No).unwrap();
    challenge(&mut env, &m, &b).unwrap();
    let before = meta(&env, &m).dispute_end_ts;
    warp(&mut env, VOTE_SECS + 1);
    finalize(&mut env, &m, &creator, &a.pubkey()).expect("tie crank ok");
    let mm = meta(&env, &m);
    assert_eq!(mm.status, MarketStatus::Disputed);
    assert!(mm.dispute_end_ts > before);
    assert!(!pm_resolved(&env, &m).0);
}

#[test]
fn rejects_short_markets_and_spoofed_pm_accounts() {
    let mut env = setup();
    let creator = user(&mut env, 0);
    assert!(create_market(&mut env, &creator, 1, 60).is_err(), "too short");
    assert!(create_market(&mut env, &creator, 3, 300).is_err(), "exactly 5 min rejected like pm-AMM");
    // Spoofed pm-AMM market address.
    let end_ts = now(&env) + 600;
    let (pm_market, _) = pm_amm::market_pda(2);
    let yes_mint = pm_amm::yes_mint_pda(&pm_market);
    let no_mint = pm_amm::no_mint_pda(&pm_market);
    let fake_market = Pubkey::new_unique();
    let meta = pda(&[verdict::MARKET_META_SEED, fake_market.as_ref()]);
    let mut metas = verdict::accounts::CreateMarket {
        creator: creator.pubkey(),
        config: pda(&[verdict::CONFIG_SEED]),
        authority: pda(&[verdict::AUTHORITY_SEED]),
        market_meta: meta,
        escrow: pda(&[verdict::ESCROW_SEED, meta.as_ref()]),
        collateral_mint: env.mint,
        pm_market: fake_market,
        yes_mint,
        no_mint,
        pm_vault: pm_amm::vault_pda(&pm_market),
        yes_metadata: pm_amm::metadata_pda(&yes_mint),
        no_metadata: pm_amm::metadata_pda(&no_mint),
        token_metadata_program: TOKEN_METADATA_PROGRAM_ID,
        pm_amm_program: PM_AMM_PROGRAM_ID,
        token_program: spl_token::ID,
        system_program: system_program::ID,
        rent: anchor_lang::prelude::rent::ID,
    }
    .to_account_metas(None);
    metas.push(AccountMeta::new_readonly(system_program::ID, false));
    let ix = Instruction::new_with_bytes(
        verdict::id(),
        &verdict::instruction::CreateMarket {
            market_id: 2,
            end_ts,
            question: "q".into(),
            rules: "".into(),
            initial_price_bps: 5000,
        }
        .data(),
        metas,
    );
    assert!(send(&mut env, vec![ix], &creator, &[]).is_err(), "spoofed pm market rejected");
}
