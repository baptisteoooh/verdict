# Verdict: honest settlement for prediction markets about real life

**Pyth settles price questions. Verdict settles everything else.**

Verdict lets anyone run a prediction market on a real-world event without having to be trusted to
judge it. A verified human proposes the answer with a bond, anyone who disagrees challenges it with the
same bond, and a jury of [World ID](https://world.org/world-id)–verified humans decides. The side that lied
pays. Markets trade on the [PREDICT pm-AMM](https://predict-pm-amm.dev/), and an on-chain Anchor
program holds their resolution authority, so nobody, the creator included, can settle them any other way.

| | |
|---|---|
| **Live app** (Solana devnet) | [verdict-zeta-six.vercel.app](https://verdict-zeta-six.vercel.app) |
| **Guided demo**, no wallet or phone needed | [verdict-zeta-six.vercel.app/demo](https://verdict-zeta-six.vercel.app/demo) |
| **Program** | [`9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po`](https://explorer.solana.com/address/9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po?cluster=devnet) |
| **Tests** | 17 LiteSVM tests against the real pm-AMM and Metaplex binaries dumped from devnet |

> Built solo for the Solana *Perps & Prediction Markets* hackathon (1–8 Dec 2026).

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
- **Keep markets moving.** `scripts/keeper.cjs` is a permissionless keeper that finalizes markets whose
  windows have ended. Anyone can run it.

## How it works

```
 create ──► trade on pm-AMM ──► market ends ──► verified human proposes (+bond ∝ pool)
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
3. **Propose.** After expiry, a verified human proposes the outcome with a bond of 1% of the pool (10 to 1,000
   mUSDC on devnet).
4. **Challenge.** During the challenge window another verified human can post the same bond to contest it.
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

## Why this design

| Approach | Who decides | Where it breaks |
|---|---|---|
| Market creator (pm-AMM today) | One account | Must be trusted; no recourse |
| Price oracle (Pyth) | A data feed | Only works for price questions |
| Token-weighted vote (UMA-style) | Largest holders | Capital decides, and voters can hold positions in the market |
| AI resolver | A model | Opaque, and can be steered by the sources it reads |
| **Verdict** | **One verified human, one vote, only when someone disputes** | Small juries on devnet; see limitations |

Most markets never reach the jury: a bonded proposal that nobody challenges settles on its own, cheaply.
The jury is the backstop that makes a false proposal unprofitable.

## Why Solana

Bonds, votes, juror rewards and the pm-AMM resolution all live on-chain and cost fractions of a cent.
Verdict composes with pm-AMM directly through CPI, so the resolution guarantee is enforced by programs,
not by an off-chain committee, and a whole dispute (propose, challenge, vote, settle) fits in minutes.

## Integration depth

- **PREDICT pm-AMM.** Markets are created by CPI with a Verdict PDA as resolution authority; trading,
  liquidity and redemption stay on pm-AMM; the creator fee is redirected into the bounty; resolution is
  a CPI from the same PDA. Tests load the real pm-AMM program dumped from devnet, not a mock.
- **World ID.** The app verifies World ID proofs server-side (Orb or proof of human only) and an attester
  key co-signs `register_juror`; the nullifier becomes an on-chain account, so one human gets one juror
  wallet. A real check also adds an on-chain `VerifiedHuman` mark, which markets can require.
- **Solana Actions / Blinks** for propose, challenge, vote and fund-bounty.

## Verify it yourself

| | Devnet address |
|---|---|
| Verdict program | [`9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po`](https://explorer.solana.com/address/9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po?cluster=devnet) |
| Config | [`8ZsKQDF5jT2DpAnFoodS6ryiUMBJXNemMVhpAS4HQEE4`](https://explorer.solana.com/address/8ZsKQDF5jT2DpAnFoodS6ryiUMBJXNemMVhpAS4HQEE4?cluster=devnet) |
| Market authority (pm-AMM resolver) | PDA `["authority", pm_market]`, one per market |
| pm-AMM program | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| Collateral (pm-AMM devnet mUSDC) | `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` |

Devnet settings (short, so a dispute can be played live): challenge window 2 min, jury vote 90 s,
quorum 2, one extension.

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
# inside WSL (Anchor 1.2.2, Solana CLI 3.1)
anchor build --arch v0          # tests run on SBPF v0, like pm-AMM's dumped binary
cargo test -p verdict           # needs pm_amm.so + mpl_token_metadata.so in /root/vbuild/fixtures
```

Fixtures: `solana program dump -u devnet GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y pm_amm.so`, and the
same for `metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s`. Devnet now only accepts SBPF v3 programs, which the
Solana CLI 3.1 cannot upload; `scripts/upgrade-program.cjs` writes the buffer through the loader directly.

## Security notes and known limitations

Several rounds of adversarial review (on-chain logic, economics, web API, a judge's view) drove the
current version; every issue is either fixed and covered by a test, or listed here.

- **Attester trust.** World ID proofs are checked off-chain by the app server, which co-signs
  `register_juror`. The attester cannot move funds or resolve markets, but whoever holds it could register
  fake jurors: this is the main trust assumption today. Each registration publishes the proof in an
  on-chain event, and replacing the attester is a public change delayed by two days. Next: on-chain proof
  verification.
- **Demo jurors are marked.** The public demo simulates World ID. Those jurors never get the on-chain
  `VerifiedHuman` mark, and a market created with "real World ID jurors only" refuses them. Markets that
  accept any registered juror (the devnet default, so the demo works end to end) accept them.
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
