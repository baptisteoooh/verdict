import { mapAnchorError } from "@pm-amm/sdk";
import { PM_AMM_PROGRAM_ID, VERDICT_PROGRAM_ID } from "./constants";
import { VERDICT_ERRORS } from "./verdict";

/** Friendlier wording for the Verdict program errors users can actually hit. */
const VERDICT_FRIENDLY: Record<string, string> = {
  MarketTooShort: "The market must stay open for more than 5 minutes. Pick a later end time.",
  MarketNotEnded: "Trading is still open. Outcomes can be proposed once the market ends.",
  WrongStatus: "The market moved on since you loaded it. Refresh and try again.",
  ChallengeWindowClosed: "The challenge window has closed. The proposal can now be finalized.",
  ChallengeWindowOpen: "The challenge window is still open. Finalize once it closes.",
  SelfChallenge: "You proposed this outcome, so you can't challenge it. Use another wallet.",
  VotingClosed: "Voting has closed for this dispute.",
  VotingOpen: "The jury is still voting. Finalize once the vote window closes.",
  PartyCannotVote: "The proposer, the challenger and the market's creator can't sit on its jury.",
  NeedsVerifiedJuror:
    "This market only takes jurors with a verified World ID. Demo jurors (simulated World ID) can't judge it.",
  FallbackDue:
    "Two disputes in a row ended without a jury decision, so this market takes no new proposal. Settle it to its default answer.",
  JurorHasPosition:
    "You hold more YES or NO on this market than a juror may (a tenth of the bond, at least 1 token), so you can't judge it.",
  BadTokenOwner: "The winner's token account doesn't match. Refresh and try again.",
  NotInMajority: "This vote didn't side with the final outcome, so there's no reward to claim.",
  AlreadyClaimed: "You've already claimed this reward.",
  BadAttester: "The server's attester key doesn't match the on-chain config.",
  RegisteredTooLate:
    "You registered as a juror after this market closed, so you can't judge it.",
  NoDecision:
    "The jury reached no decision (no quorum or a tie) and every extension is used up. Abort the dispute to refund both bonds minus a 20% penalty each (burned) and reopen the market for a new proposer.",
  CannotAbortYet:
    "This dispute can't be aborted yet: the vote is still open, it can still be extended, or the jury already decided.",
  ProofTooLong: "The World ID proof is too large to publish on-chain (512 bytes max).",
  NotUpgradeAuthority: "Only the program's upgrade authority can initialize the config.",
  InvalidParams: "A parameter is out of bounds.",
  MathOverflow: "An amount overflowed. Try a smaller amount.",
  PartyOfAbortedRound: "You were a party to the dispute that was just aborted, so someone else must propose this time.",
  BadJurorTokenAccount: "A juror token account doesn't match the expected address. Refresh and try again.",
  BadPmAmmAccount: "A pm-AMM account doesn't match its expected address. Refresh and try again.",
  Unauthorized: "Only the config admin can do this.",
  InvalidQuestion: "The question must be 1 to 64 bytes.",
  RulesTooLong: "The rules are too long (280 bytes max).",
};

/** Message for a missing juror account: only registered jurors can propose or challenge. */
const NOT_A_JUROR =
  "Only registered jurors (verified humans) can propose or challenge. Verify with World ID in the jury room first.";

const ANCHOR_FRAMEWORK: Record<number, string> = {
  2006: "A seeds constraint failed — an account didn't match its expected address.",
  2003: "An account constraint failed.",
  2014: "A token account has the wrong mint.",
  2015: "A token account has the wrong owner.",
  3012: "A required account doesn't exist yet.",
  3007: "An account is owned by the wrong program.",
};

function logsOf(err: unknown): string[] {
  const e = err as { logs?: string[]; transactionLogs?: string[] };
  return e?.logs ?? e?.transactionLogs ?? [];
}

function failingProgram(text: string): string | null {
  const m = text.match(/Program (\w{32,44}) failed: custom program error/);
  return m ? m[1] : null;
}

export function describeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : JSON.stringify(err);
  const logs = logsOf(err).join("\n");
  const all = `${raw}\n${logs}`;

  if (/User rejected|rejected the request|Transaction cancelled|User denied/i.test(all)) {
    return "You cancelled the request in your wallet.";
  }
  if (/Attempt to debit an account but found no record of a prior credit/i.test(all)) {
    return "This wallet has no devnet SOL for fees. Get some at faucet.solana.com (the guided demo tops its own wallet up, a few times a month).";
  }
  if (/insufficient lamports|insufficient funds for rent/i.test(all)) {
    return "Not enough devnet SOL to pay fees and rent. Get some at faucet.solana.com (the guided demo tops its own wallet up, a few times a month).";
  }

  const hex = all.match(/custom program error: 0x([0-9a-fA-F]+)/);
  const code = hex ? parseInt(hex[1], 16) : null;
  const program = failingProgram(all);

  if (code !== null) {
    if (program === "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" || (code === 1 && !program)) {
      if (code === 1) return "Not enough mUSDC. Use “Get test mUSDC” in the header.";
    }
    if (program === VERDICT_PROGRAM_ID.toBase58() || (!program && VERDICT_ERRORS.has(code))) {
      const e = VERDICT_ERRORS.get(code);
      if (e) return VERDICT_FRIENDLY[e.name] ?? e.msg;
    }
    const acct = all.match(/caused by account: (\w+)/)?.[1];
    if (code === 3012 && acct && /juror$/i.test(acct)) return NOT_A_JUROR;
    if (code === 3012 && acct && /collateral|_token$/.test(acct)) {
      return "You have no mUSDC account yet. Use “Get test mUSDC” in the header.";
    }
    if (ANCHOR_FRAMEWORK[code]) return acct ? `${ANCHOR_FRAMEWORK[code]} (${acct})` : ANCHOR_FRAMEWORK[code];
    if (program === PM_AMM_PROGRAM_ID.toBase58() || !program) {
      const pm = mapAnchorError(`custom program error: 0x${code.toString(16)}`);
      if (pm) {
        if (pm.name === "SlippageExceeded" || pm.name === "InsufficientOutput") {
          return "The price moved past your slippage limit. Try again or raise the slippage.";
        }
        return `pm-AMM: ${pm.msg ?? pm.name}`;
      }
    }
    return `Program error ${code} (0x${code.toString(16)}).`;
  }

  if (/Blockhash not found|block height exceeded|expired/i.test(all)) {
    return "The transaction expired before it landed. Please try again.";
  }
  if (/429|Too many requests/i.test(all)) {
    return "The RPC is rate limiting requests. Wait a few seconds and retry.";
  }
  if (/\b50[234]\b|Bad Gateway|Service Unavailable|Gateway Timeout|upstream error/i.test(all)) {
    return "The devnet RPC is temporarily unavailable. Wait a few seconds and retry.";
  }
  return raw.length > 220 ? `${raw.slice(0, 220)}…` : raw;
}
