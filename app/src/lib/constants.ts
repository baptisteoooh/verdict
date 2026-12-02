import { PublicKey } from "@solana/web3.js";

export const CLUSTER = "devnet" as const;

export const VERDICT_PROGRAM_ID = new PublicKey("9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po");
export const PM_AMM_PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
export const TOKEN_METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
/** Devnet mock USDC used as pm-AMM collateral and Verdict bonds. */
export const MUSDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
export const MUSDC_DECIMALS = 6;

/** pm-AMM requires end_ts > now + 300s; keep a margin for wallet latency. */
export const MIN_DURATION_SECS = 360;
export const MAX_QUESTION_BYTES = 64;
export const MAX_RULES_BYTES = 280;
export const SWAP_FEE = 0.02;

export const CREATE_MARKET_CU = 1_400_000;

export const WORLD_APP_ID = (process.env.NEXT_PUBLIC_WORLD_APP_ID ??
  "app_59cd1b277e41dec8396e36b6f7423dc6") as `app_${string}`;
export const WORLD_ACTION = process.env.NEXT_PUBLIC_WORLD_ACTION ?? "verdict-juror";
export const WORLD_ENV = (process.env.NEXT_PUBLIC_WORLD_ENV ?? "staging") as
  | "production"
  | "staging"
  | "sandbox";

export function explorerTx(sig: string) {
  return `https://explorer.solana.com/tx/${sig}?cluster=${CLUSTER}`;
}

export function explorerAccount(addr: string) {
  return `https://explorer.solana.com/address/${addr}?cluster=${CLUSTER}`;
}
