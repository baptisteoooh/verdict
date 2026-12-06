# Verdict web app

Next.js (App Router, TypeScript) frontend for Verdict: prediction markets on the PREDICT pm-AMM whose
outcomes are settled by a bonded proposal, a challenge window and, when disputed, a jury of
World ID–verified humans with no position in the market. Solana devnet only.

## Run it

```bash
cd app
npm install
cp .env.example .env.local   # then fill in the server-side values (see below)
npm run dev                     # http://localhost:3000
npm run build && npm start      # production
npm run lint
```

Requires Node 20+ (developed on Node 24). Either use the built-in **demo wallets** (below, nothing to
install) or a Wallet Standard wallet (Phantom, Solflare, Backpack…) set to **devnet**, with a little
devnet SOL (faucet.solana.com) and test mUSDC (the “Get test mUSDC” button in the header, shown once a
real wallet is connected: 1,000 mUSDC, once per hour per wallet).

## Guided demo (`/demo`, no wallet needed)

A two-minute tour where the visitor plays each side of a market while robots play everyone else.
Every step is a real devnet transaction.

- **Setup, one click.** An in-browser test wallet (a plain devnet keypair kept in `localStorage`,
  `src/lib/demo/DemoWalletAdapter.ts`), devnet SOL and test mUSDC from `POST /api/demo/fund`, a juror seat
  with World ID simulated, and a market opened by a robot for the visitor to judge.
- **Four roles**, in any order:
  - **Creator** launches a real-life market and watches robot traders move the odds.
  - **Trader** buys YES or NO on pm-AMM.
  - **Challenger** catches a robot's false answer, contests it and wins the bond after the robot jury votes.
  - **Juror** reads both claims on the market opened at setup and votes.
- **End screen.** What each role earned, and every transaction on the explorer.
- **Robots** (`src/lib/server/robots.ts`) are keypairs derived from the funder key. They trade, propose,
  challenge and vote through `/api/demo/*`, and retry when a devnet node lags.

**Test money.** `/api/demo/fund` sends 0.08 SOL to a creator wallet (a market needs ~0.045 SOL of rent)
and 0.01 SOL otherwise, and asks the pm-AMM devnet faucet for 1,000 mUSDC. When that faucet is at its
daily cap, 150 mUSDC comes from the funder's own reserve, which refills itself from the faucet
(`src/lib/server/musdc.ts`).

**Abuse guards.** These are shared across instances when Upstash/Vercel KV is configured, otherwise
per instance:
- Only the two fixed grant sizes, and a 45 s cooldown per wallet.
- At most 4 SOL grants per wallet over 30 days, and 10 per IP per hour.
- At most 40 requests per IP per 10 min.
- At most 100 SOL grants per hour and 300 per day globally, including 10 creator grants per hour.
- At most 2 reserve grants per wallet and 60 per hour.

Grants are reserved before any network call and released if the transfer fails. The funder keeps a
0.1 SOL reserve, and PDAs are refused. That bounds the funder's SOL spend to about 1.7 SOL per hour.

## Resolution rules

- **Bond.** Proposing posts `clamp(pool × bps, min, max)` mUSDC; a challenge posts the same amount.
  After an aborted dispute the next proposal's bond is at least double the previous one
  (`max(clamp(…), 2 × last bond)`, capped at the market's max); the app shows the bond the program will charge.
- **Payouts.** The bounty (creator top-ups and swept pm-AMM creator fees) goes to whoever was right: the
  unchallenged proposer, or the party the jury backs, who also gets its own bond back plus half of the
  loser's. Majority jurors share the other half of the losing bond.
- **No decision.** No quorum or a tie extends the vote once; after that anyone can abort: each party gets
  its bond back minus 20%, the penalties are burned, the market reopens for a new proposer.
- **Default answer.** Each market stores the creator's default answer. After two aborted disputes it takes
  no more proposals and anyone can settle it to that answer; the bounty goes back to the creator.
- **Jurors.** Only jurors registered before the market's trading closed can vote on it. The proposer, the
  challenger and the market's creator can't vote. A juror may hold up to `max(bond / 10, 1 token)` of the
  market's YES/NO in its own token accounts; more blocks the vote. A market created with "real World ID
  jurors only" refuses jurors without the on-chain `VerifiedHuman` mark.

## Environment variables

| Variable | Where | Required | Purpose |
|---|---|---|---|
| `FUNDER_SECRET_KEY` | server | for demo funding | JSON array of 64 bytes. Devnet keypair that tops up demo wallets through `/api/demo/fund`. A demo session costs 0.01–0.1 SOL; keep a few devnet SOL in it. |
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

- All RPC goes through `POST /api/rpc`. It relays only the JSON-RPC methods the app uses (allowlist), allows `getProgramAccounts` only on the Verdict and pm-AMM programs, caps batches at 20 entries and bodies at 64 KB, and replaces any upstream non-200 or non-JSON reply with a generic error. Transactions are confirmed by polling `getSignatureStatuses` (no websockets), so the proxy can be plain HTTP.
- The public devnet RPC answers 429 to bursts, so the proxy serves identical reads from a short cache (~1.5 s for accounts and balances), coalesces concurrent duplicates, paces upstream calls (≤ 80 per 10 s, ≤ 35 per method, each batch entry counted; a request that can't get a slot within 8 s gets a 503) and retries a 429 twice. The UI refetches again ~2.5 s after each confirmed transaction so the cache never leaves it stale.
- Swap quotes apply the pm-AMM accrual first (`L_eff = L₀·√(end − now)`, reserves rescaled at constant price), because the on-chain swap does; without it, quotes on short markets overstate the output and hit the slippage limit.
- Wallet signs with `signTransaction`; the app sends through the proxy and maps Anchor errors (Verdict IDL, pm-AMM, SPL Token) to readable messages (`src/lib/errors.ts`).
- Verdict client: `@anchor-lang/core` `Program` built from `src/idl/verdict.json`, with explicit accounts (`src/lib/verdict.ts`).
- pm-AMM: `@pm-amm/sdk` instruction builders (`src/lib/pmamm.ts`). Prices come from the curve, `P = Φ((y − x) / L_eff)` with `L_eff = L₀·√(end − last_accrual)`. Buy and sell quotes reproduce the on-chain curve (checked against simulation) and include the 2% fee. Swaps create missing token accounts, including the creator-fee account of the Verdict authority PDA.
- Phases use the cluster clock (block time offset), not the browser clock, so “Finalize” lights up when the program will accept it.

## Juror registration

1. `GET /api/worldid/rp-context` signs a short-lived World ID 4.0 RP context (`WORLD_RP_SIGNING_KEY`).
2. IDKit (`IDKitRequestWidget`, orb preset, legacy proofs allowed) collects a proof whose **signal is the wallet address**.
3. `POST /api/juror/register` checks the signal hash matches the wallet, verifies the proof with `https://developer.worldcoin.org/api/v4/verify/{rp_id}`, requires the proof's `action` to equal `NEXT_PUBLIC_WORLD_ACTION`, converts the nullifier to 32 bytes big-endian, checks the wallet/nullifier aren't registered yet, and returns a `register_juror` transaction with the wallet as fee payer, partially signed by the attester. The instruction carries a compact copy of what was verified (≤ 512 bytes), emitted in the `JurorRegistered` event for public audit: `0x04` + the five 32-byte proof field elements (4 compressed Groth16, then the merkle root) for World ID 4.0, or `0x03` + merkle root + ABI-encoded proof for legacy 3.0 proofs.
4. The wallet signs and sends it. The on-chain nullifier PDA makes one human = one juror.

Dev mode (`WORLD_ID_MOCK=1`) skips steps 1–3's proof, records the bytes `"mock"` as the proof, is capped at 4 registrations per IP and 60 in total per hour, and is labelled in the UI (`/api/juror/mode` and the register response both return `mode: "mock"`).

## Solana Actions (Blinks)

Every market is a [Solana Action](https://solana.com/docs/advanced/actions), so its link unfurls as a Blink
(wallets with Blinks enabled, dial.to, X). The market page's **Share as Blink** button copies
`https://dial.to/?action=solana-action:<action URL>&cluster=devnet`.

| Route | What |
|---|---|
| `GET /actions.json` | Maps `/market/*` to `/api/actions/market/*`, so a market page URL unfurls as its Blink. |
| `GET /api/actions/market/{pmMarket}` | Live state of the market and the buttons that apply now: *Vote YES / NO* (jury vote running), *Challenge* with the bond (challenge window), *Propose YES / NO* with the computed bond (trading ended, nothing proposed), *Fund bounty* with an mUSDC amount (until resolved). Resolved markets return `disabled: true`. `?action=` (and `&side=`) narrows the Blink to one action. |
| `POST /api/actions/market/{pmMarket}?action=vote&side=yes\|no` | Vote. Checks first: registered juror, registered before trading closed, not the proposer or challenger, no more than 0.01 YES/NO in its ATAs (dust is burned in the same transaction, before the vote), not voted yet this round, enough SOL for the vote account. |
| `POST …?action=challenge` | Challenge. Registered juror, not the proposer, inside the window, mUSDC ≥ bond. |
| `POST …?action=propose&side=yes\|no` | Propose. Registered juror, trading ended, mUSDC ≥ bond (`max(clamp(pool × bps, min, max), 2 × last bond)`, as on-chain; the last bond is 0 unless a dispute was aborted). |
| `POST …?action=fund&amount={amount}` | Fund the bounty. 0 < amount ≤ 10,000 mUSDC, 6 decimals max, mUSDC balance covers it. |
| `OPTIONS` on both | CORS preflight. |

`POST` takes `{ "account": "<wallet>" }` and returns `{ type: "transaction", transaction, message }`: an
**unsigned** legacy transaction with the account as fee payer and a fresh blockhash. The server never
signs. A failed check returns `{ message }` with a 4xx status, so the Blink shows why. Every response
carries `Access-Control-Allow-Origin: *`, `X-Action-Version: 2.4` and
`X-Blockchain-Ids: solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1` (devnet). These routes are cross-origin by
design, so they skip the same-origin guard; they validate every pubkey and amount, are rate limited per IP
(GET 120/min, POST 30/min), read the chain through the server RPC only, and redact errors.
The icon is `public/blink-icon.png` (512×512).

## Known limits

- The real World ID path (IDKit 4.6, verify API v4) is what the Jury room uses; the guided demo uses the labelled dev-mode path so anyone can try it without a phone.
- Position checks for jurors only look at the juror wallet's own token accounts (as on-chain).
- LP withdrawals and residual claims are left to the pm-AMM app.
- Demo wallets keep secret keys in `localStorage`: devnet test funds only. Without Upstash/Vercel KV, the funding, faucet and registration limits are in memory, so they reset on cold start and aren't shared between serverless instances; the RPC proxy's pacing, cache and per-IP limit are always per instance. Dev-mode juror registration (`WORLD_ID_MOCK=1`) has no proof of personhood behind it and must stay off for anything beyond a devnet demo.

## Deploy (Vercel)

Root directory `app`, framework Next.js, default build command. Set these in Project → Settings → Environment Variables (`app/.env.example` lists the names):

| Variable | Required | Meaning |
|---|---|---|
| `RPC_URL` | recommended | Upstream Solana devnet JSON-RPC used by `/api/rpc` and the server routes (e.g. an OrbitFlare URL with its API key). Server-only; never logged or returned. Defaults to the public devnet endpoint, which rate-limits hard. |
| `ATTESTER_SECRET_KEY` | for jurors | JSON array of 64 bytes. Must equal `config.attester` on-chain; co-signs `register_juror` after the proof is checked. |
| `FUNDER_SECRET_KEY` | for demo wallets | JSON array of 64 bytes. Devnet keypair that tops up demo wallets via `/api/demo/fund`. A demo session costs 0.01–0.1 SOL; keep a few devnet SOL in it (the caps above bound spending to ~1.7 SOL/hour). It also holds the mUSDC reserve. |
| `WORLD_ID_MOCK` | no | `1` enables dev-mode juror registration (no World ID). Needed for the hackathon demo; disclosed in the UI and capped per hour. |
| `NEXT_PUBLIC_WORLD_APP_ID` | for World ID | World Developer Portal app id (`app_…`). Public. |
| `NEXT_PUBLIC_WORLD_ACTION` | for World ID | Action id, default `verdict-juror`. The server rejects proofs made for any other action. Public. |
| `NEXT_PUBLIC_WORLD_ENV` | no | `staging` (simulator) or `production`. Public. |
| `WORLD_RP_ID` | for World ID | Relying-party id (`rp_…`) for World ID 4.0; also selects the verify endpoint. |
| `WORLD_RP_SIGNING_KEY` | for World ID | RP signing key (hex) used by `/api/worldid/rp-context`. Server-only. |
| `ALLOWED_ORIGINS` | no | Comma-separated extra origins allowed to POST to `/api/*` (e.g. a custom domain fronting another host). Same-origin requests always pass. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | no | Upstash Redis REST endpoint and token. When set, rate-limit counters (funding, faucet, juror registration) are shared by all serverless instances and survive cold starts. `KV_REST_API_URL` / `KV_REST_API_TOKEN` (Vercel KV) work too. |

- The attester, the program upgrade authority and the funder must be **three distinct keypairs**. A leaked funder key then only loses demo SOL; a leaked attester key can mint jurors but can't upgrade the program.
- Mark the secret keys as *Sensitive* in Vercel and never give them a `NEXT_PUBLIC_` prefix.
- Every `POST /api/*` except the Solana Actions routes (`/api/actions/*`, cross-origin by design) requires `Content-Type: application/json` and refuses cross-site requests (`Sec-Fetch-Site` / `Origin` checks). Client IPs come from `x-real-ip` / `x-vercel-forwarded-for`, which Vercel sets.
