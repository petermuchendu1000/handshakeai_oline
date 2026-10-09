/**
 * Detection rules of 25 §4.1 as pure evaluators over the facts their declared inputs provide. A hit becomes a
 * signal only (AP4); nothing here restricts, locks or dismisses. Each rule's params are versioned with the rule.
 */
import { z } from 'zod';

export const RULE_PARAM_SCHEMAS = {
  overlapping_focus_intervals: z.object({ min_overlap_seconds: z.number().int().positive() }),
  concurrent_distant_sessions: z.object({ min_distinct_regions: z.number().int().min(2) }),
  shared_payout_destination: z.object({ min_practitioners: z.number().int().min(2) }),
  submission_near_duplicate_across_accounts: z.object({ min_similarity_bps: z.number().int().min(1).max(10000) }),
  duplicate_identity_document: z.object({}).passthrough(),
  credential_forgery_suspected: z.object({}).passthrough(),
  authenticity_escalation: z.object({}).passthrough(),
  paste_volume: z.object({ min_paste_events: z.number().int().positive() }),
} as const;
export type KnownRuleKey = keyof typeof RULE_PARAM_SCHEMAS;

export function validateRuleParams(ruleKey: string, params: unknown): boolean {
  const schema = (RULE_PARAM_SCHEMAS as Record<string, z.ZodType>)[ruleKey];
  return schema === undefined ? typeof params === 'object' && params !== null : schema.safeParse(params).success;
}

export interface FocusInterval {
  readonly briefId: string;
  readonly startMs: number;
  readonly endMs: number;
}

/** `overlapping_focus_intervals`: focused time on two different briefs overlapping by at least the threshold. */
export function overlappingFocus(intervals: readonly FocusInterval[], minOverlapSeconds: number): { briefA: string; briefB: string; overlapSeconds: number } | null {
  const sorted = [...intervals].sort((a, b) => a.startMs - b.startMs);
  let best: { briefA: string; briefB: string; overlapSeconds: number } | null = null;
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      const a = sorted[i] as FocusInterval;
      const b = sorted[j] as FocusInterval;
      if (b.startMs >= a.endMs) break;
      if (a.briefId === b.briefId) continue;
      const overlap = Math.floor((Math.min(a.endMs, b.endMs) - b.startMs) / 1000);
      if (overlap >= minOverlapSeconds && (best === null || overlap > best.overlapSeconds)) best = { briefA: a.briefId, briefB: b.briefId, overlapSeconds: overlap };
    }
  }
  return best;
}

/** `concurrent_distant_sessions`: active sessions at the same time from at least N coarse regions. */
export function distantSessions(regions: readonly string[], minDistinct: number): boolean {
  return new Set(regions.filter((r) => r.trim() !== '')).size >= minDistinct;
}

/** `shared_payout_destination`: the provider's fingerprint-equality answer names other practitioners. */
export function sharedDestination(matchingPractitionerIds: readonly string[], self: string, minPractitioners: number): boolean {
  return new Set([self, ...matchingPractitionerIds]).size >= minPractitioners;
}

/** Signal dedupe key `<rule_key>:<subject>:<window>` (25 §2.2.3). */
export function dedupeKey(ruleKey: string, subject: string, window: string): string {
  return `${ruleKey}:${subject}:${window}`;
}
