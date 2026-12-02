import type { MetaView } from "./verdict";

/**
 * Markets opened while building and testing Verdict stay on-chain and reachable by URL,
 * but are left out of the public lists.
 */
const INTERNAL = /^(qa\b|smoke test|ux audit|dust test|runtime check|e2e\b|test\b)/i;

export function isListed(meta: MetaView): boolean {
  return !INTERNAL.test(meta.question.trim());
}
