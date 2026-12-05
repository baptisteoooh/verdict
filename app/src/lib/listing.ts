import type { MetaView } from "./verdict";
import { isDemoRules } from "./demo/cases";

/**
 * Markets opened while building and testing Verdict, and the guided demo's own markets, stay
 * on-chain and reachable by URL, but are left out of the public lists.
 */
const INTERNAL = /^(qa\b|smoke test|ux audit|dust test|runtime check|e2e\b|test\b)/i;
/** Usability-test questions about Verdict itself ("Is the Verdict demo clear…?"). */
const SELF_TEST = /^is the verdict\b/i;

export function isListed(meta: MetaView): boolean {
  const q = meta.question.trim();
  return !INTERNAL.test(q) && !SELF_TEST.test(q) && !isDemoRules(meta.rules);
}
