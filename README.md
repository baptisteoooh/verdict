# Verdict — prediction markets you can trust

**Disputes settled by verified humans with no stake in the outcome.**

Verdict is a resolution layer for prediction markets on Solana. Markets trade on the
[PREDICT pm-AMM](https://predict-pm-amm.dev/); Verdict replaces "the creator decides the outcome"
with a bonded, optimistic process and, when an outcome is contested, a jury of
[World ID](https://world.org/world-id)–verified humans who are **barred on-chain from judging a market they hold a position in**.

> Built for the Solana *Perps & Prediction Markets* hackathon (Dec 2026). Live on **devnet**.

---

## The problem

A prediction market is only as good as its resolution. Today, most markets are settled either by a
single admin (pm-AMM: the market creator) or by token-weighted votes where voters can hold positions
in the very markets they decide. In 2026 alone, more than 1,150 Polymarket markets went to dispute,
and voters with positions in disputed markets were documented. pm-AMM's own docs list "oracle/dispute"
as an open problem.

## How Verdict works

```
 create ──► trade on pm-AMM ──► market ends ──► propose outcome (+bond)
                                                     │
                              no challenge in window │ challenged (+equal bond)
                                                     ▼
                         finalize ◄── jury vote (World ID humans, no position allowed)
                             │
                  pm-AMM market resolved through Verdict's PDA
```

1. **Create** — the market is created *through* Verdict, which CPIs into pm-AMM with a Verdict PDA as
   the market's resolution authority. Nobody — not even the creator — can resolve it any other way.
2. **Trade** — YES/NO trading happens on pm-AMM, unchanged.
3. **Propose** — after expiry, anyone proposes the outcome by posting a bond.
4. **Challenge** — during the challenge window anyone can post an equal bond to contest it.
5. **Undisputed** (the common, cheap path) — the proposal finalizes, the bond is returned.
6. **Disputed** — registered jurors vote. One human = one juror (World ID nullifier, enforced by a PDA
   per nullifier). A juror holding YES or NO tokens of that market **cannot vote** (checked on-chain).
   Parties to the dispute cannot vote.
7. **Verdict** — the majority outcome resolves the pm-AMM market. The winning party gets its bond back
   plus half of the loser's; majority jurors split the other half. Ties extend the vote.

Lying costs money, telling the truth pays, and the people who decide have nothing riding on the result.

## Why Solana

Bonds, votes, juror rewards and the pm-AMM resolution are all on-chain, for fractions of a cent, and
Verdict composes directly with pm-AMM through CPI — the resolution guarantee is enforced by programs,
not by an off-chain committee.

## Try it

- **Demo mode**: open the app and pick *Demo wallets* — switch between personas (creator, proposer,
  challenger, jurors) and play the whole story in one browser, funded automatically with devnet SOL and
  test mUSDC. Or connect Phantom / Solflare / Backpack on devnet.
- Shortest market duration is ~6 minutes; challenge window 2 minutes; jury vote 3 minutes (demo settings).

## Repository

| Path | What |
|---|---|
| `programs/verdict` | Anchor program (Rust) |
| `programs/verdict/tests` | LiteSVM integration tests running against the **real pm-AMM and Metaplex binaries** dumped from devnet |
| `app/` | Next.js web app (see `app/README.md`) |
| `scripts/` | devnet config + market creation scripts, WSL build script |
| `docs/DESIGN.md` | design notes |

### On-chain

| | Address (devnet) |
|---|---|
| Verdict program | `HiZzt41prTZDfDNpb4SzkbC7zRiioL3SAKpxieT6agau` |
| Config | `9Q5iXhEmFh5M8KniT1jo2AKHpAWYiZrzmr47Xwi5ZQnz` |
| Verdict authority PDA (pm-AMM resolver) | `538e1nzuNEGr3FCQvp49BurubpZwxtgei833yM92NhCg` |
| pm-AMM program | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| Collateral (pm-AMM devnet mUSDC) | `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` |

Instructions: `initialize_config`, `update_config`, `create_market`, `propose`, `challenge`, `finalize`,
`register_juror`, `vote`, `claim_juror_reward`.

### Build & test

```bash
# inside WSL (Anchor 1.2.2, Solana CLI 3.1)
anchor build --arch v0          # SBPF v0, same as pm-AMM on devnet
cargo test -p verdict           # needs pm_amm.so + mpl_token_metadata.so in /root/vbuild/fixtures
```
Fixtures: `solana program dump -u devnet GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y pm_amm.so` and the
same for `metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s`.

## Security notes & known limitations (v1)

- **Attester**: World ID proofs are verified off-chain by the app server, which co-signs `register_juror`.
  The attester key can only register jurors (one per nullifier); it cannot move funds or resolve markets.
  Next step: on-chain proof verification.
- **Conflict-of-interest check** covers the juror's associated token accounts for the market's YES/NO
  mints. A juror could still hold a position from another wallet; World ID prevents one human from
  registering several juror wallets, not from trading elsewhere. Next step: commit–reveal voting and
  juror staking with slashing.
- Plain (non commit–reveal) votes; demo-length windows. Devnet only — not audited.

## Built with

[PREDICT pm-AMM](https://predict-pm-amm.dev/) · [World ID](https://world.org/world-id) ·
[OrbitFlare](https://orbitflare.com/) RPC · Anchor · Next.js

## About

Solo project built during the hackathon. I made measured, critical use of AI tools to help with the
code and the architecture.
