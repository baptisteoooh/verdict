import type { MetaView } from "./verdict";
import { isDemoRules } from "./demo/cases";

/**
 * Markets opened while building and testing Verdict, and the guided demo's own markets, stay
 * on-chain and reachable by URL, but are left out of the public lists.
 */
const INTERNAL = /^(qa\b|smoke test|ux audit|dust test|runtime check|e2e\b|test\b)/i;

export function isListed(meta: MetaView): boolean {
  return !INTERNAL.test(meta.question.trim()) && !isDemoRules(meta.rules);
}
