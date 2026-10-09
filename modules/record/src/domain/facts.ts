/**
 * Record entry facts (19 §2.2 record_entries.facts): one zod schema per entry type, frozen at finalisation.
 * REC-3 (`record.no_pay_on_record`): no key at any depth may match amount|rate|pay|earn; the database check
 * `record.facts_have_no_pay_keys` enforces the same rule.
 */
import { z } from 'zod';

export const ENTRY_TYPES = ['engagement', 'qualification', 'level', 'reference_letter'] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

export const ENTRY_ROLES = ['practitioner', 'referee', 'standards_author', 'panel_lead'] as const;
export type EntryRole = (typeof ENTRY_ROLES)[number];

/** Neutral outcome categories mapped from 14's `end_kind` (19 §4.1 item 4, Q-2.2). */
export const OUTCOME_CATEGORIES = [
  'completed_as_planned',
  'ended_early_by_client_with_notice',
  'ended_by_practitioner',
  'ended_with_wind_down',
  'ended_after_review',
] as const;
export type OutcomeCategory = (typeof OUTCOME_CATEGORIES)[number];

const PAY_KEY = /(amount|rate|pay|earn)/i;

/** REC-3: true when no object key at any depth names pay. */
export function hasNoPayKeys(value: unknown): boolean {
  if (Array.isArray(value)) return value.every(hasNoPayKeys);
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).every(([k, v]) => !PAY_KEY.test(k) && hasNoPayKeys(v));
  }
  return true;
}

const bps = z.number().int().min(0).max(10000);
const count = z.number().int().nonnegative();

export const engagementFactsSchema = z
  .object({
    sector_label: z.string().min(1).max(120),
    standard_version_labels: z.array(z.string().min(1).max(120)).max(20),
    outcome_category: z.enum(OUTCOME_CATEGORIES).nullable(),
    notice_days: count.nullable(),
    briefs_accepted: count,
    review_agreement_bps: bps.nullable(),
    review_n: count,
    challenges_upheld: count,
    challenges_reversed: count,
    hours_logged: z.number().nonnegative().nullable(),
    field_label: z.string().max(120).optional(),
    as_of: z.string().optional(),
  })
  .strict();

export const qualificationFactsSchema = z
  .object({
    qualification_label: z.string().min(1).max(200),
    band_label: z.string().max(80).nullable(),
    passed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    used_by_engagements: count,
    field_label: z.string().max(120).optional(),
  })
  .strict();

export const levelFactsSchema = z
  .object({
    level_code: z.string().min(1),
    field_label: z.string().max(120),
    criteria_summary: z.array(z.string().max(200)).max(20),
  })
  .strict();

export const letterFactsSchema = z
  .object({
    signer_role: z.string().min(1).max(40),
    signer_level: z.string().min(1).max(40),
    signed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict();

export type EngagementFacts = z.infer<typeof engagementFactsSchema>;
export type QualificationFacts = z.infer<typeof qualificationFactsSchema>;
export type LevelFacts = z.infer<typeof levelFactsSchema>;
export type LetterFacts = z.infer<typeof letterFactsSchema>;

const SCHEMAS = {
  engagement: engagementFactsSchema,
  qualification: qualificationFactsSchema,
  level: levelFactsSchema,
  reference_letter: letterFactsSchema,
} as const;

/** Validates facts for an entry type; fails on any pay key (REC-3) or schema mismatch. */
export function validateFacts(entryType: EntryType, facts: unknown): { ok: true; facts: Record<string, unknown> } | { ok: false; issues: string[] } {
  if (!hasNoPayKeys(facts)) return { ok: false, issues: ['pay_key'] };
  const parsed = SCHEMAS[entryType].safeParse(facts);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map((i) => `${i.path.join('.')}:${i.code}`) };
  return { ok: true, facts: parsed.data as Record<string, unknown> };
}

/** 14's end kinds → the neutral category the Record shows (19 §4.1 item 4). Unknown kinds stay null, never guessed. */
export function outcomeFromEndKind(endKind: string | null, upheldAfterReview: boolean): OutcomeCategory | null {
  if (upheldAfterReview) return 'ended_after_review';
  switch (endKind) {
    case 'planned_end':
    case 'completed':
    case 'completed_as_planned':
      return 'completed_as_planned';
    case 'early_end':
    case 'ended_early_by_client':
    case 'ended_early_by_client_with_notice':
    case 'client_ended':
      return 'ended_early_by_client_with_notice';
    case 'practitioner_request':
    case 'ended_by_practitioner':
    case 'practitioner_ended':
      return 'ended_by_practitioner';
    case 'immediate_stop':
    case 'wind_down':
    case 'ended_with_wind_down':
      return 'ended_with_wind_down';
    default:
      return null;
  }
}

/** `ended_after_review` renders only on the owner view and only with the owner's opt-in (Q-2.2, D-18). */
export function outcomeForAudience(outcome: OutcomeCategory | null, audience: 'owner' | 'shared', showOutcomeReason: boolean): OutcomeCategory | null {
  if (outcome === 'ended_after_review') return audience === 'owner' && showOutcomeReason ? outcome : null;
  return outcome;
}

/** Deep equality of two fact objects, key-order independent (supersession needs "facts differ"). */
export function factsEqual(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

/** RFC 8785 (JCS) canonical JSON: sorted keys (UTF-16 order), ECMAScript number serialisation, no whitespace. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new RangeError('JCS cannot encode a non-finite number');
    return JSON.stringify(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v === undefined ? null : v)).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  throw new TypeError(`JCS cannot encode ${typeof value}`);
}
