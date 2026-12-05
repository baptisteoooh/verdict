/**
 * The guided demo's on-chain cases. Robots (server-side devnet wallets) open these markets and
 * play the other side of each role; the visitor's in-browser wallet plays the role itself.
 * Every demo market's rules start with DEMO_TAG, which keeps them out of the public lists.
 */
export const DEMO_TAG = "[demo]";

export const isDemoRules = (rules: string) =>
  rules.trimStart().startsWith(DEMO_TAG);

/**
 * Every case is a real-life question that no price feed can settle: that is what Verdict is for.
 *
 * Trader role: a long-running market the visitor buys into, and robots trade against.
 */
export const TRADE_CASE = {
  question: "Will the Eiffel Tower close for a day before Dec 31, 2026?",
  rules: `${DEMO_TAG} YES if the Eiffel Tower stays closed to visitors for a full day, for any reason (strike, weather, works), between Dec 1 and Dec 31, 2026, per its official announcements. Robots trade here so you can see prices move.`,
  /** Opening YES price and robot liquidity. */
  priceBps: 4100,
  liquidity: 200,
  bounty: 5,
  endTs: Date.UTC(2026, 11, 31, 23, 59) / 1000,
};

/**
 * Challenger role: a closed market where a robot proposes the wrong answer, so the visitor can
 * catch it. The truth is YES.
 */
export const CHALLENGE_CASE = {
  question: "Did Notre-Dame de Paris reopen to the public in 2024?",
  rules: `${DEMO_TAG} YES if Notre-Dame de Paris reopened to visitors at any time in 2024 (it did, on Dec 8, 2024). Demo case: robot Dana proposes the wrong answer.`,
  truth: "yes" as const,
  priceBps: 9000,
  liquidity: 50,
  bounty: 4,
};

/**
 * Juror role: a market a robot opens right after the visitor registers as a juror, so they can
 * judge it (jurors must register before trading closes). Robots propose the wrong answer, another
 * robot challenges, and the dispute comes to the visitor's jury. The truth is YES: the athletes
 * paraded on boats down the Seine on July 26, 2024.
 */
export const JURY_CASE = {
  question: "Did the Paris 2024 Olympics open with a ceremony on the Seine?",
  rules: `${DEMO_TAG} YES if the opening ceremony of the Paris 2024 Olympic Games took place on the river Seine.`,
  truth: "yes" as const,
  priceBps: 7200,
  liquidity: 50,
  bounty: 4,
};

/** pm-AMM needs end > now + 300 s; a little margin for confirmation time. */
export const CASE_DURATION_SECS = 315;

/** Creator role: what the visitor's own market starts with. */
export const CREATOR_CASE = {
  question: "Will it snow in Paris on Dec 25, 2026?",
  rules: `${DEMO_TAG} YES if Météo-France reports snowfall in Paris on Dec 25, 2026. Opened from the guided demo.`,
  priceBps: 2000,
  liquidity: 50,
  bounty: 5,
  durationSecs: 7 * 24 * 3600,
};

export type RobotName =
  "maker" | "ana" | "ben" | "dana" | "eli" | "kai" | "lou";

/** How robots are introduced in the demo. */
export const ROBOT_LABEL: Record<RobotName, string> = {
  maker: "Robot Max",
  ana: "Robot Ana",
  ben: "Robot Ben",
  dana: "Robot Dana",
  eli: "Robot Eli",
  kai: "Robot juror Kai",
  lou: "Robot juror Lou",
};
