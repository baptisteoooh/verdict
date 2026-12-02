# Verdict web app

Next.js (App Router, TypeScript) frontend for Verdict: prediction markets on the PREDICT pm-AMM whose
outcomes are settled by a bonded proposal, a challenge window and, when disputed, a jury of
World ID–verified humans with no position in the market. Solana devnet only.

## Run it

```bash
cd app
npm install
cp ../.env.example .env.local   # then fill in the server-side values (see below)
npm run dev                     # http://localhost:3000
npm run build && npm start      # production
npm run lint
```

Requires Node 20+ (developed on Node 24). Either use the built-in **demo wallets** (below, nothing to
install) or a Wallet Standard wallet (Phantom, Solflare, Backpack…) set to **devnet**, with a little
devnet SOL (faucet.solana.com) and test mUSDC (the “Get test mUSDC” button in the header, shown once a
real wallet is connected: 1,000 mUSDC, once per hour per wallet).

## Demo mode (no wallet needed)

“Try with demo wallets” in the header (or “Demo wallets (devnet)” in the wallet picker) connects an
in-browser wallet with six personas, switchable from the bar under the header:
Alice (creator & trader), Bob (proposer), Carol (challenger), Juror 1, Juror 2, Juror 3.

- Each persona is a plain devnet keypair created on first use and kept in this browser's
  `localStorage` (labelled “Demo wallet — devnet only”). It is a regular wallet-adapter
  (`src/lib/demo/DemoWalletAdapter.ts`), so every flow runs unchanged; it signs without a popup.
- When a persona is selected and holds < 0.045 SOL or < 100 mUSDC, the app calls
  `POST /api/demo/fund`, which sends **0.05 SOL** from `FUNDER_SECRET_KEY` (only to wallets under
  0.045 SOL; creating a market needs ~0.04 SOL of rent) and requests 1,000 mUSDC from the pm-AMM
  devnet faucet (only for wallets under 100 mUSDC; the faucet allows one claim per wallet per hour).
  “Top up” in the bar retries by hand.
- Abuse guards (in memory, per server instance): 0.05 SOL hard cap per request, 45 s cooldown per
  wallet, 15 requests per IP per 10 min, 30 SOL grants per hour globally, the funder keeps a
  0.1 SOL reserve, PDAs (off-curve addresses) are refused.
- Jurors register through the dev-mode path when `WORLD_ID_MOCK=1` (labelled *Dev mode* in the UI).
- The full story takes ~12 minutes: Alice creates a 6-min market and buys YES, Juror 3 buys a little
  YES; after close Bob proposes the wrong side, Carol challenges; Jurors 1–2 register and vote
  (Juror 3 is blocked: he holds YES; Bob and Carol are blocked as parties); anyone finalizes; Carol
  gets her bond + half of Bob's, Jurors 1–2 claim 2.5 mUSDC each, YES holders claim winnings.

## Environment variables

| Variable | Where | Required | Purpose |
|---|---|---|---|
| `FUNDER_SECRET_KEY` | server | for demo funding | JSON array of 64 bytes. Devnet keypair that tops up demo wallets through `/api/demo/fund`. Keep only a few devnet SOL in it. |
| `RPC_URL` | server | no | Upstream JSON-RPC, proxied by `/api/rpc` so an API key never reaches the browser. Defaults to `https://api.devnet.solana.com`. |
| `ATTESTER_SECRET_KEY` | server | for juror registration | JSON array of 64 bytes. Must be the `attester` stored in the Verdict config account. Co-signs `register_juror` after the proof is checked. |
| `WORLD_RP_ID` | server | for real World ID | Relying-party id from the World Developer Portal (World ID 4.0). |
| `WORLD_RP_SIGNING_KEY` | server | for real World ID | RP signing key (hex). Used by `/api/worldid/rp-context` to sign each request. |
| `WORLD_ID_MOCK` | server | no | `1` enables “Register without World ID” (labelled *Dev mode*). Nullifier = `sha256("mock:" + wallet)`. Never enable in production. |
| `NEXT_PUBLIC_WORLD_APP_ID` | client | no | Defaults to the staging app `app_59cd1b277e41dec8396e36b6f7423dc6`. |
| `NEXT_PUBLIC_WORLD_ACTION` | client | no | Defaults to `verdict-juror`. |
| `NEXT_PUBLIC_WORLD_ENV` | client | no | `staging` (default, works with the World ID simulator) or `production`. |

## Pages

- `/` — hero and the list of Verdict markets with status (Open / Proposed / Disputed / Resolved), YES price and live countdowns.
- `/create` — question (≤ 64 bytes), rules (≤ 280 bytes), duration (6 min demo / 1 h / 1 day / custom), starting YES price; sends `create_market`, then optionally seeds liquidity with pm-AMM `deposit_liquidity`.
- `/market/[pmMarket]` — rules, price, buy/sell YES/NO (pm-AMM swap with slippage limit), your position, the resolution timeline and the action that fits the current phase: propose, challenge, finalize, claim winnings, claim juror reward. Vote tallies during disputes.
- `/jury` — become a juror (World ID or dev mode), open disputes with vote buttons (blocked with an explanation when you hold YES/NO or are a party), your past votes and claimable rewards.

## How it talks to the chain

- All RPC goes through `POST /api/rpc`. Transactions are confirmed by polling `getSignatureStatuses` (no websockets), so the proxy can be plain HTTP.
- The public devnet RPC answers 429 to bursts, so the proxy serves identical reads from a short cache (~1.5 s for accounts and balances), coalesces concurrent duplicates, paces upstream calls (≤ 80 per 10 s, ≤ 35 per method) and retries a 429 twice. The UI refetches again ~2.5 s after each confirmed transaction so the cache never leaves it stale.
- Swap quotes apply the pm-AMM accrual first (`L_eff = L₀·√(end − now)`, reserves rescaled at constant price), because the on-chain swap does; without it, quotes on short markets overstate the output and hit the slippage limit.
- Wallet signs with `signTransaction`; the app sends through the proxy and maps Anchor errors (Verdict IDL, pm-AMM, SPL Token) to readable messages (`src/lib/errors.ts`).
- Verdict client: `@anchor-lang/core` `Program` built from `src/idl/verdict.json`, with explicit accounts (`src/lib/verdict.ts`).
- pm-AMM: `@pm-amm/sdk` instruction builders (`src/lib/pmamm.ts`). Prices come from the curve, `P = Φ((y − x) / L_eff)` with `L_eff = L₀·√(end − last_accrual)`. Buy and sell quotes reproduce the on-chain curve (checked against simulation) and include the 2% fee. Swaps create missing token accounts, including the creator-fee account of the Verdict authority PDA.
- Phases use the cluster clock (block time offset), not the browser clock, so “Finalize” lights up when the program will accept it.

## Juror registration

1. `GET /api/worldid/rp-context` signs a short-lived World ID 4.0 RP context (`WORLD_RP_SIGNING_KEY`).
2. IDKit (`IDKitRequestWidget`, orb preset, legacy proofs allowed) collects a proof whose **signal is the wallet address**.
3. `POST /api/juror/register` checks the signal hash matches the wallet, verifies the proof with `https://developer.worldcoin.org/api/v4/verify/{rp_id}`, converts the nullifier to 32 bytes big-endian, checks the wallet/nullifier aren't registered yet, and returns a `register_juror` transaction with the wallet as fee payer, partially signed by the attester.
4. The wallet signs and sends it. The on-chain nullifier PDA makes one human = one juror.

Dev mode (`WORLD_ID_MOCK=1`) skips steps 1–3's proof and is labelled in the UI.

## Known limits

- The real World ID path is implemented against IDKit 4.6 / verify API v4 but has not been exercised end to end (needs `WORLD_RP_ID` and `WORLD_RP_SIGNING_KEY`). The dev-mode transaction was verified by devnet simulation.
- Position checks for jurors only look at the juror wallet's own token accounts (as on-chain).
- LP withdrawals and residual claims are left to the pm-AMM app.
- Demo wallets keep secret keys in `localStorage`: devnet test funds only. The funding and RPC limits are in memory, so they reset on restart and aren't shared between server instances (fine for a devnet demo, not for production). Dev-mode juror registration (`WORLD_ID_MOCK=1`) must stay off in production.
