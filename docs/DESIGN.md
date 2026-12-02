# Verdict — design notes (v2)

**Pitch:** prediction markets whose outcome you can trust. Verdict replaces "the admin decides" with
bonded optimistic resolution and, when contested, a jury of unique humans (World ID) who cannot be a
party to the dispute and are refused if they hold the market's YES/NO tokens in their own wallet. Built on PREDICT's pm-AMM (devnet).

## Why
- Resolution is the main pain point of prediction markets (Polymarket/UMA disputes, voters with
  positions in the markets they decide).
- pm-AMM resolves through a single authority; the pm-AMM team lists "oracle/dispute" as an open problem.
- Solana: bonds, votes and payouts on-chain for fractions of a cent; direct CPI into pm-AMM.

## Accounts
| Account | Seeds | Role |
|---|---|---|
| `Config` | `["config"]` | admin, attester, collateral mint, bond/window/quorum parameters (bounded) |
| market authority | `["authority", pm_market]` | data-less PDA, pm-AMM `authority` of one market; signs `initialize_market`, `resolve_market`, fee sweep |
| fee account | ATA(authority, mUSDC) | receives pm-AMM's 1% creator fee on every swap |
| `MarketMeta` | `["meta", pm_market]` | question, rules, snapshot of config, resolution state, round |
| escrow | `["escrow", meta]` | bonds + bounty, owned by `MarketMeta` |
| `Nullifier` | `["nullifier", hash]` | one per World ID human |
| `Juror` | `["juror", wallet]` | registered human, `registered_ts` |
| `Vote` | `["vote", meta, round, juror]` | one vote per juror per round |

Parameters are snapshotted into each market at creation, so `update_config` cannot change the rules of
a live market. `initialize_config` can only be called by the program's upgrade authority.

## Flow
1. **Create**: Verdict CPIs pm-AMM `initialize_market` with the per-market authority PDA (funded by the
   creator for pm-AMM's rent) and creates the fee account.
2. **Trade**: directly on pm-AMM (`@pm-amm/sdk`).
3. **Propose** (after `end_ts`): a registered juror posts `bond = clamp(pool × bond_bps, min, max)`,
   read from the pm-AMM vault at proposal time.
4. **No challenge** → `finalize`: sweep fees into the bounty, CPI `resolve_market`, proposer receives
   bond + bounty.
5. **Challenge**: another registered juror posts the same bond → dispute, voting window.
6. **Vote**: registered before the proposal, not a party, no YES/NO tokens in own ATAs.
7. **Finalize the dispute**: quorum `min_votes` + strict majority → resolve; winner gets bond + ½ of
   the loser's bond; majority jurors split the rest + bounty (`claim_juror_reward`).
   No quorum / tie → extend (≤ `max_extensions`) → then `abort_dispute`: refund both bonds, reopen,
   `round += 1`.

## Components
- `programs/verdict` (Anchor 1.2): instructions above; LiteSVM tests against the real pm-AMM and
  Metaplex binaries.
- `app/`: Next.js + wallet adapter (web3.js v1, required by the pm-AMM SDK); market list, market page
  (trade + resolution timeline), jury page, demo personas.
- `app/api/juror/register`: verifies the World ID proof (cloud API) and co-signs `register_juror` with
  the attester key (server side). Mock mode for demos.
- RPC: OrbitFlare devnet through a server proxy (the key never reaches the browser), method allowlist.

## Assumed limitations
- The conflict check only covers the juror's own ATAs (World ID prevents multiple juror wallets per
  human, not positions held from another wallet).
- Centralized World ID attester (server key); the proof is published in an event for auditability.
- Votes are public (no commit–reveal yet), so later jurors can follow earlier ones.

## Roadmap
Commit–reveal voting, juror staking with slashing for minority/no-show jurors, on-chain World ID proof
verification, appeal rounds with larger juries, Verdict as a resolver for markets created elsewhere.
