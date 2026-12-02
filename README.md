# Verdict — bonded disputes and a human jury for pm-AMM markets

> *"The resolution authority picks the winning outcome. There is no oracle, timelock or dispute
> process yet."* — [PREDICT pm-AMM, §7 Limitations](https://predict-pm-amm.dev/)

Verdict adds that missing dispute process. Markets still trade on the
[PREDICT pm-AMM](https://predict-pm-amm.dev/), but they are created *through* Verdict, which holds
their resolution authority. Outcomes are proposed with a bond, can be challenged with an equal bond,
and contested outcomes go to a quorum of [World ID](https://world.org/world-id)–verified humans —
one human, one vote — who cannot be a party to the dispute and are refused if they hold the market's
YES/NO tokens in their wallet. It targets the markets no price feed can settle: subjective questions
like *"Did the summit end with a signed agreement?"*

> Built solo for the Solana *Perps & Prediction Markets* hackathon (1–8 Dec 2026). Live on **devnet**.

---

## The problem

A prediction market is only as good as its resolution. On pm-AMM today the market creator decides
the outcome alone; the pm-AMM builder kit lists "a dispute window" as an open resolution idea. Elsewhere,
token-weighted votes let the largest holders decide, including holders with positions in the very
markets they judge. Price feeds solve price questions, but most interesting markets are about events,
where someone has to judge what happened.

## How Verdict works

```
 create ──► trade on pm-AMM ──► market ends ──► verified human proposes (+bond ∝ pool)
                                                     │
                              no challenge in window │ challenged (+equal bond)
                                                     ▼
                         finalize ◄── jury vote: quorum of World ID humans,
                             │        registered before the proposal, no position
                  pm-AMM market resolved through the market's Verdict PDA
```

1. **Create** — the market is created *through* Verdict, which CPIs into pm-AMM with a per-market
   Verdict PDA as the resolution authority. Nobody — not even the creator — can resolve it any other way.
2. **Trade** — YES/NO trading happens on pm-AMM, unchanged. pm-AMM's 1% creator fee lands in an account
   owned by that same PDA and is **swept into the market's resolution bounty**: the market pays for its
   own honest resolution. Anyone can top up the bounty (`fund_bounty`).
3. **Propose** — after expiry, a verified human proposes the outcome by posting a bond of 1% of the pool
   (min 10, max 1,000 mUSDC on devnet), so lying on a big market costs more.
4. **Challenge** — during the challenge window another verified human can post the same bond to contest it.
5. **Undisputed** (the common, cheap path) — the proposal finalizes; the proposer gets the bond back
   **plus the bounty**.
6. **Disputed** — registered jurors vote. One human = one juror (World ID nullifier, one PDA per
   nullifier). Only jurors registered **before** the proposal can vote, so nobody can spin up jurors
   after seeing a dispute. A juror holding YES or NO tokens of that market in their wallet **cannot vote**,
   and neither can the two parties.
7. **Verdict** — once a quorum is reached with a strict majority, the outcome resolves the pm-AMM market.
   The winner gets its bond back plus half of the loser's; majority jurors split the other half and the
   bounty. Without a quorum, or on a tie, voting is extended a bounded number of times; after that the
   dispute is aborted, both bonds are refunded and the market reopens for a new round.

Lying costs money, telling the truth pays, and the people who decide have nothing riding on the result.

### Why not just UMA / token voting?

Token-weighted voting lets the largest holders decide, and voters can hold positions in the markets they
judge. Verdict trades capital weight for **one verified human, one vote** and an on-chain conflict check.
That fits the markets that are hardest to resolve automatically — subjective questions ("Was the
agreement signed?", "Did the product ship as announced?") where no price feed exists.

## Why Solana

Bonds, votes, juror rewards and the pm-AMM resolution are all on-chain, for fractions of a cent, and
Verdict composes directly with pm-AMM through CPI — the resolution guarantee is enforced by programs,
not by an off-chain committee.

## Try it

- **Demo mode**: open the app and pick *Demo wallets* — switch between personas (creator, proposer,
  challenger, jurors) and play the whole story in one browser, funded automatically with devnet SOL and
  test mUSDC. Or connect Phantom / Solflare / Backpack on devnet.
- **Blinks**: “Share as Blink” on a market page copies a dial.to link; anyone can then propose, challenge,
  vote or fund the bounty from a Blink-capable wallet or dial.to, with the market's live state (devnet).
- Shortest market duration is ~6 minutes; challenge window 2 minutes; jury vote 3 minutes; quorum
  2 jurors (demo settings).
- **In demo mode, World ID verification is simulated** so that judges can play every role in one
  browser. Real World ID verification is wired in the app and enabled by configuration.

## Repository

| Path | What |
|---|---|
| `programs/verdict` | Anchor program (Rust) |
| `programs/verdict/tests` | LiteSVM integration tests running against the **real pm-AMM and Metaplex binaries** dumped from devnet |
| `app/` | Next.js web app (see `app/README.md`) |
| `scripts/` | devnet config + market creation scripts, permissionless keeper (`keeper.cjs`: auto-finalizes ended windows), WSL build script |
| `docs/DESIGN.md` | design notes |

### On-chain

| | Address (devnet) |
|---|---|
| Verdict program | `9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po` |
| Config | `8ZsKQDF5jT2DpAnFoodS6ryiUMBJXNemMVhpAS4HQEE4` |
| Market authority (pm-AMM resolver) | PDA `["authority", pm_market]`, one per market |
| pm-AMM program | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| Collateral (pm-AMM devnet mUSDC) | `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` |

Instructions: `initialize_config` (upgrade authority only), `update_config`, `create_market`,
`fund_bounty`, `propose`, `challenge`, `finalize`, `abort_dispute`, `register_juror`, `vote`,
`claim_juror_reward`.

### Build & test

```bash
# inside WSL (Anchor 1.2.2, Solana CLI 3.1)
anchor build --arch v0          # SBPF v0, same as pm-AMM on devnet
cargo test -p verdict           # needs pm_amm.so + mpl_token_metadata.so in /root/vbuild/fixtures
```
Fixtures: `solana program dump -u devnet GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y pm_amm.so` and the
same for `metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s`.

## Security notes & known limitations

An internal adversarial review (on-chain, economics, web API) drove v2; every issue below is either fixed
and covered by a test, or listed as a limitation.

- **Attester**: World ID proofs are verified off-chain by the app server, which co-signs `register_juror`.
  The attester key can only register jurors (one per nullifier); it cannot move funds or resolve markets.
  Each registration publishes the verified proof in an on-chain event so it can be audited.
  Next step: on-chain proof verification.
- **Conflict-of-interest check is best effort**: it covers the juror's own associated token accounts
  for the market's YES/NO mints. A juror could still hold a position from another wallet; World ID stops
  one human from registering several juror wallets, not from trading elsewhere. Next steps: commit–reveal
  voting and juror staking with slashing.
- Plain (non commit–reveal) votes; demo-length windows; small quorum on devnet. Devnet only — not audited.

## Built with

[PREDICT pm-AMM](https://predict-pm-amm.dev/) · [World ID](https://world.org/world-id) ·
[OrbitFlare](https://orbitflare.com/) RPC · Anchor · Next.js

## About

Solo project built during the hackathon. I made measured, critical use of AI tools to help with the
code and the architecture.
