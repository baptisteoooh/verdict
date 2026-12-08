# Verdict: a World ID human jury for pm-AMM prediction markets

**Pyth settles price questions. Verdict settles everything else.**

Verdict lets anyone run a prediction market on a real-world event without having to be trusted to
judge it. Someone proposes the answer with a bond, anyone who disagrees challenges it with the same
bond, and a jury of [World ID](https://world.org/world-id)–verified humans decides. The side that was
wrong pays. Markets trade on the [PREDICT pm-AMM](https://predict-pm-amm.dev/), and an on-chain Anchor
program holds their resolution authority, so nobody, the creator included, can settle them any other way.

| | |
|---|---|
| **Pitch video** (3 min) | [youtu.be/2UyN9F2W5H8](https://youtu.be/2UyN9F2W5H8) |
| **Live app** (Solana devnet) | [verdict-zeta-six.vercel.app](https://verdict-zeta-six.vercel.app) |
| **Guided demo**, no wallet or phone needed | [verdict-zeta-six.vercel.app/demo](https://verdict-zeta-six.vercel.app/demo) |
| **A real dispute, settled on devnet** | [Did the hackathon open on Dec 1?](https://verdict-zeta-six.vercel.app/market/GW2QnCHLgYahZ4Y1zF867SgfrpocLDDBH7WWfhur2a7e): proposed No, challenged, overturned 2–0 by the jury |
| **Program** | [`9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po`](https://explorer.solana.com/address/9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po?cluster=devnet) |
| **Tests** | 17 LiteSVM tests, all passing, against the real pm-AMM and Metaplex binaries dumped from devnet |

> Built solo for the Solana *Perps & Prediction Markets* hackathon (1–8 Dec 2026).

## See it work

<a href="https://youtu.be/2UyN9F2W5H8"><img src="https://img.youtube.com/vi/2UyN9F2W5H8/maxresdefault.jpg" alt="Watch the 3-minute pitch video" width="640"></a>

*The 3-minute pitch: the problem, who it is for, then every role played live on devnet.*

<img src="docs/img/resolved-dispute.png" alt="A market resolved by the Verdict jury on devnet: the proposal No was challenged, the jury voted 2–0 for Yes, the challenger won the bond and the bounty, the proposer lost the bond" width="560">

*[A real market on devnet](https://verdict-zeta-six.vercel.app/market/GW2QnCHLgYahZ4Y1zF867SgfrpocLDDBH7WWfhur2a7e).
A false answer was proposed with a bond, challenged, and overturned by the jury. The liar lost 10 mUSDC;
the challenger and the two majority jurors were paid. From the close of trading to the pm-AMM resolution: 4 minutes.*

## Built on PREDICT pm-AMM and World ID

| Partner | What Verdict does with it | Where |
|---|---|---|
| **PREDICT pm-AMM** | Creates every market by CPI, with a per-market Verdict PDA as its resolution authority | `programs/verdict/src/instructions/create_market.rs` |
| | Sweeps the market's pm-AMM creator fees into the resolution bounty, so each market pays for its own honest settlement | `programs/verdict/src/instructions/resolution.rs` (`finalize`) |
| | Resolves the pm-AMM market by CPI from the same PDA, in the transaction that ends the dispute | `resolution.rs`, `programs/verdict/src/pm_amm.rs` |
| | Tests run against the real pm-AMM program dumped from devnet, not a mock | `programs/verdict/tests/test_flows.rs` |
| **World ID** | Checks proofs server-side (Orb or proof of human only, bound to the juror's wallet), then co-signs `register_juror`; the nullifier becomes an on-chain account: one human, one juror seat | `app/src/app/api/juror/register/route.ts`, `programs/verdict/src/instructions/jury.rs` |
| | A real check adds an on-chain `VerifiedHuman` mark, which a market can require of every juror | `jury.rs` (`mark_verified`, `vote`) |

---

## In 30 seconds

- **The problem.** pm-AMM's own docs: *"The resolution authority picks the winning outcome. There is
  no oracle, timelock or dispute process yet."* ([§7 Limitations](https://predict-pm-amm.dev/)). Price
  feeds can settle "Will SOL close above $200?", but not "Did Notre-Dame reopen to the public?". Most
  questions people actually want to bet on are of the second kind, and today the creator answers them alone.
- **The product.** A dispute layer that any pm-AMM market can be created through: bonds that scale
  with the pool, an equal-bond challenge, a one-human-one-vote jury, and payouts that make lying cost
  money and telling the truth pay.
- **It works today.** Every step runs as a real Solana devnet transaction, in the web app, in the
  guided demo and in [Blinks](#use-it-today). Real World ID verification is live in the Jury room.
- **It is built to be checked.** Program, config and every market are on devnet; the tests run against
  the real pm-AMM binary; the known limits are listed below, not hidden.

## Who it is for

| Who | What Verdict gives them |
|---|---|
| **Anyone opening a market** on a real-life event: a community, a media outlet, a fan club, an app that wants markets on its own news | They launch the market and step back. They never have to be trusted to judge it, and their answer can't be bought by whoever holds the most tokens. |
| **Traders** | A payout decided by a process they can audit, with a bond on every claim and a default answer written at creation, so a market can never stay stuck. |
| **Jurors**, anywhere in the world | A seat earned by being a unique human (World ID), not by holding tokens, and a share of the losing bond for voting with the majority. |

The kind of questions it is made for (from the home page): *Did Notre-Dame de Paris reopen to the
public in 2024?*, *Did the Paris 2024 Olympics open with a ceremony on the Seine?*, *Will the Eiffel
Tower close for a day before Dec 31, 2026?*, *Will the new app version ship before Friday?*

## Use it today

Everything below works on the live site, on Solana devnet.

- **Try every role in two minutes** at [/demo](https://verdict-zeta-six.vercel.app/demo): one click gives
  you a test wallet, test money and a juror seat. You then play the **Creator** (launch a market, watch
  robot traders move the odds), the **Trader** (buy YES or NO on pm-AMM), the **Challenger** (catch a
  false answer, win the bond) and the **Juror** (read both claims, vote, get paid). Robots play the other
  side on devnet, and the final screen links every transaction to the explorer. World ID is simulated
  in the demo only, so anyone can try it without a phone.
- **Create a real market** at [/create](https://verdict-zeta-six.vercel.app/create) with any devnet
  wallet (Phantom, Solflare, Backpack): question, YES condition, duration, starting odds, liquidity,
  bounty, the default answer if no jury decides, and optionally *real World ID jurors only*.
- **Take a juror seat** in the [Jury room](https://verdict-zeta-six.vercel.app/jury) with a real World ID
  check (Orb or proof of human only), then vote on open disputes and claim rewards.
- **Act from a link.** "Share as Blink" on any market page gives a Solana Action: anyone can propose,
  challenge, vote or fund the bounty from a Blink-capable wallet or dial.to, with the market's live state.
- **Keep markets moving.** `scripts/keeper.cjs` is a permissionless keeper: it finalizes undisputed
  proposals and decided disputes, extends or aborts undecided votes, and settles stalled markets to their
  default answer. Anyone can run it (`DRY_RUN=1` lists what it would do without sending anything).

## How it works

```
 create ──► trade on pm-AMM ──► market ends ──► registered juror proposes (+bond ∝ pool)
                                                     │
                              no challenge in window │ challenged (+equal bond)
                                                     ▼
                         finalize ◄── jury vote: quorum of World ID humans,
                             │        registered before trading closed, not a party
                  pm-AMM market resolved through the market's Verdict PDA
```

1. **Create.** The market is created *through* Verdict, which CPIs into pm-AMM with a per-market Verdict
   PDA as the resolution authority. The creator also writes the market's default answer.
2. **Trade.** YES/NO trading happens on pm-AMM, unchanged. pm-AMM's creator fee lands in an account owned
   by the same PDA and is **swept into the market's resolution bounty**: the market pays for its own
   honest resolution. Anyone can top up the bounty.
3. **Propose.** After expiry, a registered juror proposes the outcome with a bond of 1% of the pool (10 to
   1,000 mUSDC on devnet).
4. **Challenge.** During the challenge window any other registered juror can post the same bond to contest it.
5. **Undisputed** (the common, cheap path). The proposal finalizes; the proposer gets the bond back
   **plus the bounty**.
6. **Disputed.** Registered jurors vote: one human, one juror (World ID nullifier, one account per
   nullifier). Only jurors registered **before trading closed** can vote, so nobody can create jurors
   after seeing a dispute. The two parties and the market's creator cannot vote, and a juror holding more
   than a tenth of the bond in that market's YES/NO tokens is refused (a small allowance, so nobody can
   keep a juror out by sending them a few tokens).
7. **Verdict.** With a quorum and a strict majority, the outcome resolves the pm-AMM market. The side that
   was right gets its bond back, half of the loser's bond **and the bounty**; majority jurors split the
   other half. On a tie or without quorum, voting is extended once, then the dispute is aborted: each
   party gets 80% of its bond back, 20% is burned, neither may propose next, and the next bond doubles
   (capped). Stalling is never free.
8. **No market stays stuck.** After two disputes in a row without a jury decision, the market stops taking
   proposals and anyone can settle it to the creator's default answer; the bounty goes back to the creator.

## Why a human jury, not a stake or a keeper

| Approach | Who decides | Where it breaks |
|---|---|---|
| Market creator (pm-AMM today) | One account | Must be trusted; no recourse |
| Price oracle (Pyth) | A data feed | Only works for price questions |
| Token-weighted vote (UMA-style) | Largest holders | Capital decides, and voters can hold positions in the market |
| Staked juror pool | Whoever stakes the most | One wallet with more stake buys more say; one person can run many wallets |
| Keeper attestation + dispute window | The keeper's key | The answer still starts from one key; a dispute needs someone to judge it |
| AI resolver | A model | Opaque, and can be steered by the sources it reads |
| **Verdict** | **One verified human, one vote, only when someone disputes; parties, the creator and jurors with a position in their wallet cannot vote** | Small juries on devnet; see limitations |

Most markets never reach the jury: a bonded proposal that nobody challenges settles on its own, cheaply.
The jury is the backstop that makes a false proposal unprofitable.

## Why Solana

- **A dispute is cheap enough to be routine.** Propose, challenge, two votes and finalize are five
  transactions: about 0.000025 SOL in base network fees (account rent aside). A jury is only worth
  having if calling it costs less than the lie it catches.
- **And fast enough to watch.** The [showcase dispute](https://verdict-zeta-six.vercel.app/market/GW2QnCHLgYahZ4Y1zF867SgfrpocLDDBH7WWfhur2a7e)
  went from the close of trading to a resolved pm-AMM market in 4 minutes on devnet (with demo-length
  windows; a mainnet market would give hours or days).
- **Composability, not a committee.** Verdict calls pm-AMM directly by CPI, so the resolution rule is
  enforced by programs. Nobody off-chain can settle a market around it.
- **Distribution through Blinks.** Any market can be shared as a Solana Action: jurors and challengers can
  act from a link, in any Blink-capable wallet.

## Verify it yourself

| | Devnet address |
|---|---|
| Verdict program | [`9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po`](https://explorer.solana.com/address/9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po?cluster=devnet) |
| Config | [`8ZsKQDF5jT2DpAnFoodS6ryiUMBJXNemMVhpAS4HQEE4`](https://explorer.solana.com/address/8ZsKQDF5jT2DpAnFoodS6ryiUMBJXNemMVhpAS4HQEE4?cluster=devnet) |
| Market authority (pm-AMM resolver) | PDA `["authority", pm_market]`, one per market |
| pm-AMM program | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| Collateral (pm-AMM devnet mUSDC) | `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` |

Devnet settings (short, so a dispute can be played live): challenge window 2 min, jury vote 90 s
(set with `scripts/set-vote-secs.cjs`; `init-devnet.cjs` starts at 180 s), quorum 2, one extension.
Every value is readable in the Config account above.

```
$ bash scripts/wsl-build.sh test
test attester_change_is_delayed ... ok
test bond_scales_with_pool_size ... ok
test challenging_an_honest_proposal_with_allied_jurors_does_not_pay ... ok
test config_init_requires_upgrade_authority_and_bounds ... ok
test creator_cannot_vote_on_own_market ... ok
test dispute_goes_to_quorum_jury_with_conflict_and_timing_guards ... ok
test escalating_bond_is_capped_at_the_market_max ... ok
test jurors_may_hold_a_small_stake_but_not_more ... ok
test jurors_registered_after_trading_closed_cannot_vote_even_after_an_abort ... ok
test markets_without_a_fallback_keep_reopening ... ok
test minority_juror_cannot_claim_and_escrow_ends_empty ... ok
test no_quorum_extends_then_aborts_and_reopens_for_a_new_round ... ok
test nonzero_tie_extends_and_votes_after_extension_count ... ok
test rejects_short_markets_and_spoofed_pm_accounts ... ok
test two_aborted_disputes_settle_the_market_to_its_fallback_answer ... ok
test undisputed_market_pays_bounty_and_fees_to_honest_proposer ... ok
test verified_only_markets_refuse_demo_jurors ... ok
test result: ok. 17 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 11.19s
```

The 17 tests in `programs/verdict/tests/test_flows.rs` cover the honest path, bond scaling, the full
jury flow with conflict and timing guards, no-quorum extension and abort, the default-answer fallback,
verified-only juries, creator exclusion, the delayed attester change, the bond cap, the juror token
allowance, and attacks found in our own reviews (allied jurors, late jurors, spoofed pm-AMM accounts).

Instructions: `initialize_config`, `update_config`, `create_market`, `fund_bounty`, `propose`,
`challenge`, `finalize`, `abort_dispute`, `register_juror`, `mark_verified`, `propose_attester`,
`apply_attester`, `vote`, `claim_juror_reward`.

## Repository

| Path | What |
|---|---|
| `programs/verdict` | Anchor program (Rust) |
| `programs/verdict/tests` | LiteSVM integration tests against the real pm-AMM and Metaplex binaries |
| `app/` | Next.js web app: markets, create, jury room, guided demo, Blinks (see `app/README.md`) |
| `scripts/` | devnet config, market creation, permissionless keeper, WSL build and upgrade scripts |
| `docs/` | design notes and research on existing resolution systems |

### Build and test

```bash
# Linux or WSL, Anchor 1.2.2, Solana CLI 3.1
mkdir -p fixtures
solana program dump -u devnet GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y fixtures/pm_amm.so
solana program dump -u devnet metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s fixtures/mpl_token_metadata.so
anchor build --arch v0          # tests run on SBPF v0, like pm-AMM's dumped binary
VERDICT_FIXTURES=$PWD/fixtures cargo test -p verdict

# web app
cd app && npm install && cp .env.example .env.local && npm run dev
```

`scripts/wsl-build.sh test` does the same from a Windows checkout (it copies the sources into the Linux
file system first).

Devnet now only accepts SBPF v3 programs, which the Solana CLI 3.1 cannot upload; `scripts/upgrade-program.cjs` writes the buffer through the loader directly.

## Security notes and known limitations

Several rounds of adversarial review (on-chain logic, economics, web API, a judge's view) drove the
current version; every issue is either fixed and covered by a test, or listed here.

- **Attester trust.** World ID proofs are checked off-chain by the app server, which co-signs
  `register_juror`. The attester cannot move funds or resolve markets, but whoever holds it could register
  fake jurors: this is the main trust assumption today. Each registration publishes the proof in an
  on-chain event, and replacing the attester is a public change delayed by two days. Next: on-chain proof
  verification.
- **Demo jurors are marked.** The public demo simulates World ID. Those jurors never get the on-chain
  `VerifiedHuman` mark, and a market created with "real World ID jurors only" refuses their votes. Markets
  that accept any registered juror (the devnet default, so the demo works end to end) accept them.
  Proposing and challenging are open to any registered juror on every market: the bond, not the seat, is
  what makes a false claim costly there.
- **Conflict check is best effort.** Parties and the creator can't vote, and the juror's associated
  token accounts for the market's YES/NO mints are read. Liquidity providers are not excluded yet, and a
  position held in another account or wallet is not seen.
- **Small juries, public votes.** Quorum 2 on devnet; votes are visible while voting is open, and jurors
  stake nothing. Roadmap: commit–reveal voting, juror stakes, random panels, appeals.
- **Upgradeable program** with a single upgrade key on devnet (as pm-AMM's), which could bypass the
  attester delay; a multisig or a frozen program closes that.
- Devnet only, short demo windows, not audited.

## Roadmap

Votes hidden until the vote closes (commit–reveal), on-chain World ID verification, larger and random
juries for large markets, liquidity providers excluded from juries, then mainnet.

## Built with

[PREDICT pm-AMM](https://predict-pm-amm.dev/) · [World ID](https://world.org/world-id) ·
[OrbitFlare](https://orbitflare.com/) RPC · Anchor · LiteSVM · Next.js · Vercel

## About

Solo project built during the hackathon. I made measured, critical use of AI tools to help with the
code and the architecture.
