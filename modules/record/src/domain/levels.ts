/**
 * Levels (19 §2.2 level_definitions, level_criteria_versions; §3.5, §3.9, §3.11, §4.7, §4.8). Pure rules for the
 * published ladder, criteria evaluation with "what would meet it", the decider and signer eligibility (C10) and the
 * level-change arithmetic (X13, C18).
 */
import { z } from 'zod';

export const LEVEL_CODES = ['practitioner', 'senior_practitioner', 'referee', 'standards_author', 'panel_lead'] as const;
export type LevelCode = (typeof LEVEL_CODES)[number];

export const LEVEL_RANK: Readonly<Record<LevelCode, number>> = {
  practitioner: 1,
  senior_practitioner: 2,
  referee: 3,
  standards_author: 4,
  panel_lead: 5,
};

/** Capabilities per level as seeded (19 §2.2); cumulative by rank, so a level holds every lower level's capabilities. */
const OWN_CAPABILITIES: Readonly<Record<LevelCode, readonly Capability[]>> = {
  practitioner: [],
  senior_practitioner: [],
  referee: ['review_briefs', 'sign_letters'],
  standards_author: ['author_standards'],
  panel_lead: ['sign_letters', 'decide_promotions'],
};
export const CAPABILITIES = ['review_briefs', 'author_standards', 'sign_letters', 'decide_promotions'] as const;
export type Capability = (typeof CAPABILITIES)[number];

/** Glossary-locked level names (03 §5.1); pages render them from the catalogue, letters and payloads from here. */
export const LEVEL_LABEL: Readonly<Record<LevelCode, string>> = {
  practitioner: 'Practitioner',
  senior_practitioner: 'Senior Practitioner',
  referee: 'Referee',
  standards_author: 'Standards Author',
  panel_lead: 'Panel Lead',
};

export function isLevelCode(value: string): value is LevelCode {
  return (LEVEL_CODES as readonly string[]).includes(value);
}

export function capabilitiesOf(level: LevelCode): Capability[] {
  const rank = LEVEL_RANK[level];
  const out = new Set<Capability>();
  for (const code of LEVEL_CODES) if (LEVEL_RANK[code] <= rank) for (const c of OWN_CAPABILITIES[code]) out.add(c);
  return CAPABILITIES.filter((c) => out.has(c));
}

export function nextLevel(level: LevelCode): LevelCode | null {
  const rank = LEVEL_RANK[level];
  return LEVEL_CODES.find((c) => LEVEL_RANK[c] === rank + 1) ?? null;
}

/** D-57: automatic only for senior_practitioner; application for referee and above (record.ck_level_criteria_versions__mode_by_level). */
export function allowedDecisionMode(level: LevelCode): 'automatic' | 'application' | null {
  if (level === 'senior_practitioner') return 'automatic';
  if (level === 'referee' || level === 'standards_author' || level === 'panel_lead') return 'application';
  return null;
}

export const CRITERION_SOURCES = [
  'quality.accepted_briefs_in_field',
  'quality.referee_agreement',
  'work.training_completed',
  'quality.calibration_passed',
  'record.time_in_level_days',
  'record.completed_engagements',
] as const;
export type CriterionSource = (typeof CRITERION_SOURCES)[number];

export const COMPARATORS = ['gte', 'lte', 'eq'] as const;

/** zod `LevelCriteriaV1` (19 §2.2 criteria). */
export const criterionSchema = z
  .object({
    key: z.string().regex(/^[a-z][a-z0-9_]{1,60}$/),
    label_key: z.string().min(1).max(120),
    source: z.enum(CRITERION_SOURCES),
    comparator: z.enum(COMPARATORS),
    threshold: z.number(),
    window: z.string().regex(/^(all|last_\d+_(days|reviews))$/),
    min_n: z.number().int().nonnegative(),
  })
  .strict();
export const levelCriteriaV1Schema = z.array(criterionSchema).min(1).max(12);
export type Criterion = z.infer<typeof criterionSchema>;

export const DECIDER_RULES = ['panel_lead_in_field', 'qa_lead_in_field', 'panel_lead_or_qa_lead_in_field'] as const;
export type DeciderRule = (typeof DECIDER_RULES)[number];

/** A value read from the owning module's query, with n and as-of (19 §4.7 item 1). Null value = no data yet. */
export interface CriterionValue {
  readonly value: number | null;
  readonly n: number;
  readonly asOf: string | null;
  readonly sourceQuery: string;
}

export interface CriterionResult {
  readonly key: string;
  readonly label_key: string;
  readonly source: CriterionSource;
  readonly value: number | null;
  readonly n: number;
  readonly threshold: number;
  readonly comparator: (typeof COMPARATORS)[number];
  readonly min_n: number;
  readonly met: boolean;
  readonly as_of: string | null;
  readonly source_query: string;
  /** Never a vague "keep going" (E-38): the gap in the criterion's own unit, or the n still needed. */
  readonly what_would_meet: { kind: 'met' } | { kind: 'needs_n'; more: number } | { kind: 'needs_value'; target: number; gap: number } | { kind: 'no_data' };
}

function compare(value: number, comparator: Criterion['comparator'], threshold: number): boolean {
  if (comparator === 'gte') return value >= threshold;
  if (comparator === 'lte') return value <= threshold;
  return value === threshold;
}

/** Thresholds below min_n count as "not yet met: needs [n] more" (19 §4.7 item 2). */
export function evaluateCriterion(criterion: Criterion, input: CriterionValue | undefined): CriterionResult {
  const base = {
    key: criterion.key,
    label_key: criterion.label_key,
    source: criterion.source,
    threshold: criterion.threshold,
    comparator: criterion.comparator,
    min_n: criterion.min_n,
    value: input?.value ?? null,
    n: input?.n ?? 0,
    as_of: input?.asOf ?? null,
    source_query: input?.sourceQuery ?? 'unavailable',
  };
  if (!input || input.value === null) return { ...base, met: false, what_would_meet: { kind: 'no_data' } };
  if (input.n < criterion.min_n) return { ...base, met: false, what_would_meet: { kind: 'needs_n', more: criterion.min_n - input.n } };
  const met = compare(input.value, criterion.comparator, criterion.threshold);
  if (met) return { ...base, met: true, what_would_meet: { kind: 'met' } };
  return { ...base, met: false, what_would_meet: { kind: 'needs_value', target: criterion.threshold, gap: Math.abs(criterion.threshold - input.value) } };
}

export function evaluateCriteria(criteria: readonly Criterion[], values: ReadonlyMap<string, CriterionValue>): { results: CriterionResult[]; allMet: boolean } {
  const results = criteria.map((c) => evaluateCriterion(c, values.get(c.key)));
  return { results, allMet: results.length > 0 && results.every((r) => r.met) };
}

/** ApplyForLevel guard (19 §3.5): every criterion except `quality.calibration_passed` is met. */
export function metExceptCalibration(results: readonly CriterionResult[]): boolean {
  return results.filter((r) => r.source !== 'quality.calibration_passed').every((r) => r.met);
}

export type LevelDirection = 'initial' | 'promotion' | 'demotion' | 'restoration';

/**
 * The level-change arithmetic (19 §3.11, trigger `level_assignments__direction_check`): initial only without history;
 * promotions one rank at a time unless an appeal decision restores; any move down only through an appeal decision.
 */
export function classifyLevelChange(from: LevelCode | null, to: LevelCode, source: 'panel_admission' | 'criteria_automatic' | 'promotion_decision' | 'appeal_decision'):
  { ok: true; direction: LevelDirection } | { ok: false; reason: 'initial_exists' | 'not_initial' | 'not_one_rank' | 'downward_requires_appeal' | 'no_change' } {
  if (from === null) return source === 'panel_admission' ? { ok: true, direction: 'initial' } : { ok: false, reason: 'not_initial' };
  if (source === 'panel_admission') return { ok: false, reason: 'initial_exists' };
  const delta = LEVEL_RANK[to] - LEVEL_RANK[from];
  if (delta === 0) return { ok: false, reason: 'no_change' };
  if (delta < 0) return source === 'appeal_decision' ? { ok: true, direction: 'demotion' } : { ok: false, reason: 'downward_requires_appeal' };
  if (source === 'appeal_decision') return { ok: true, direction: delta === 1 ? 'promotion' : 'restoration' };
  return delta === 1 ? { ok: true, direction: 'promotion' } : { ok: false, reason: 'not_one_rank' };
}

export interface CandidateLevel {
  readonly userId: string;
  readonly practitionerId: string | null;
  readonly fieldId: string;
  readonly level: LevelCode | null;
  readonly isStaffQaLead: boolean;
  readonly openLoad: number;
}

/** Field match for C10: the field itself or its taxonomy parent (19 §3.5 DecidePromotion, §3.7 signer). */
export function fieldQualifies(candidateField: string, targetField: string, parentOf: ReadonlyMap<string, string | null>): boolean {
  return candidateField === targetField || parentOf.get(targetField) === candidateField;
}

/** Does a candidate satisfy a criteria version's decider rule in the field (C10, REC-10)? */
export function satisfiesDeciderRule(rule: DeciderRule, candidate: CandidateLevel, targetField: string, parentOf: ReadonlyMap<string, string | null>): boolean {
  if (!fieldQualifies(candidate.fieldId, targetField, parentOf)) return false;
  const panelLead = candidate.level === 'panel_lead';
  if (rule === 'panel_lead_in_field') return panelLead;
  if (rule === 'qa_lead_in_field') return candidate.isStaffQaLead;
  return panelLead || candidate.isStaffQaLead;
}

/** Signer eligibility (19 §3.7, D-57, REC-12): rank ≥ referee in the field or its parent, not the practitioner. */
export function isEligibleSigner(candidate: CandidateLevel, practitionerId: string, targetField: string, parentOf: ReadonlyMap<string, string | null>): boolean {
  if (candidate.practitionerId === practitionerId) return false;
  if (candidate.level === null || LEVEL_RANK[candidate.level] < LEVEL_RANK.referee) return false;
  return fieldQualifies(candidate.fieldId, targetField, parentOf);
}

/** Least loaded first; Panel Leads preferred for letters (19 §3.7). Deterministic tie-break by user id. */
export function pickLeastLoaded<T extends CandidateLevel>(candidates: readonly T[], preferPanelLead: boolean): T | null {
  const sorted = [...candidates].sort((a, b) => {
    if (preferPanelLead) {
      const pa = a.level === 'panel_lead' ? 0 : 1;
      const pb = b.level === 'panel_lead' ? 0 : 1;
      if (pa !== pb) return pa - pb;
    }
    if (a.openLoad !== b.openLoad) return a.openLoad - b.openLoad;
    return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
  });
  return sorted[0] ?? null;
}

/** A decline needs a reason for every unmet or contested criterion with what would meet it (E-38, REC-11). */
export const declineReasonSchema = z
  .object({
    key: z.string().min(1),
    value: z.number().nullable(),
    threshold: z.number(),
    what_would_meet: z.string().min(3).max(500),
    reason_text: z.string().min(10).max(2000),
  })
  .strict();
export type DeclineReason = z.infer<typeof declineReasonSchema>;

export function declineCoversUnmet(reasons: readonly DeclineReason[], results: readonly CriterionResult[]): boolean {
  if (reasons.length === 0) return false;
  const keys = new Set(reasons.map((r) => r.key));
  return results.filter((r) => !r.met).every((r) => keys.has(r.key));
}
