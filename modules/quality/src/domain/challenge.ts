/**
 * Challenges decided by a second, unconflicted Referee (C10; 16 §3.4, §4.3). Pure rules: conflict exclusions
 * (rule set R-CH-1), the eligible set and the pick, the overall outcome from the points and its effect on the
 * assessment (only ever towards acceptance, C5).
 */
import type { Band } from './review';

export const POINT_KINDS = ['overall_outcome', 'issue', 'clause_applied', 'criterion_band', 'reference_verdict'] as const;
export type PointKind = (typeof POINT_KINDS)[number];
export const POINT_OUTCOMES = ['upheld', 'revised', 'overturned'] as const;
export type PointOutcome = (typeof POINT_OUTCOMES)[number];
export type ChallengeSubject = 'review' | 'qualification_result' | 'calibration_reference';
export type AssignmentRule = 'same_field' | 'parent_field' | 'standards_author';
export type ReviewDecision = 'approved' | 'rework_requested' | 'not_accepted';

export const CONFLICT_RULE_SET = 'R-CH-1';

export interface ConflictExclusion {
  readonly practitioner_id: string;
  readonly rule: 'original_referee' | 'chain_referee' | 'author' | 'co_author' | 'declared_conflict' | 'referral' | 'result_decider' | 'adjudicator';
}

export interface ConflictFacts {
  readonly authorPractitionerId: string;
  readonly originalRefereeId: string | null;
  readonly chainRefereeIds: readonly string[];
  readonly coAuthorIds: readonly string[];
  readonly declaredConflictIds: readonly string[];
  readonly referralPartnerIds: readonly string[];
  readonly resultDeciderIds: readonly string[];
  readonly adjudicatorIds: readonly string[];
}

/** R-CH-1 exclusions, each with the rule that excluded the person (first rule wins), sorted for stability. */
export function conflictExclusions(f: ConflictFacts): ConflictExclusion[] {
  const out = new Map<string, ConflictExclusion['rule']>();
  const add = (ids: readonly (string | null)[], rule: ConflictExclusion['rule']) => {
    for (const id of ids) if (id && !out.has(id)) out.set(id, rule);
  };
  add([f.originalRefereeId], 'original_referee');
  add(f.chainRefereeIds, 'chain_referee');
  add([f.authorPractitionerId], 'author');
  add(f.coAuthorIds, 'co_author');
  add(f.declaredConflictIds, 'declared_conflict');
  add(f.referralPartnerIds, 'referral');
  add(f.resultDeciderIds, 'result_decider');
  add(f.adjudicatorIds, 'adjudicator');
  return [...out.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([practitioner_id, rule]) => ({ practitioner_id, rule }));
}

export interface Candidate {
  readonly practitionerId: string;
  readonly qualificationFieldId: string;
  readonly levelSource: 'referee' | 'standards_author' | 'panel_lead';
  readonly openChallengeAssignments: number;
  readonly underLoadCap: boolean;
  /** HMAC draw `chal|<challenge_id>|<practitioner_id>` used to break ties (16 §4.3 step 3). */
  readonly tieDraw: string;
}

/**
 * The pick (16 §4.3 step 3): same field first, then the parent field, then a Standards Author in the field; within a
 * tier the fewest open challenge assignments, ties broken by the draw. Null = nobody eligible (QA alert).
 */
export function pickSecondReferee(
  candidates: readonly Candidate[],
  excluded: ReadonlySet<string>,
  fieldId: string,
  parentFieldId: string | null,
): { practitionerId: string; rule: AssignmentRule } | null {
  const eligible = candidates.filter((c) => !excluded.has(c.practitionerId) && c.underLoadCap);
  const tiers: [AssignmentRule, (c: Candidate) => boolean][] = [
    ['same_field', (c) => c.qualificationFieldId === fieldId],
    ['parent_field', (c) => parentFieldId !== null && c.qualificationFieldId === parentFieldId],
    ['standards_author', (c) => c.qualificationFieldId === fieldId && (c.levelSource === 'standards_author' || c.levelSource === 'panel_lead')],
  ];
  for (const [rule, test] of tiers) {
    const pool = eligible.filter(test).sort((a, b) => a.openChallengeAssignments - b.openChallengeAssignments || (a.tieDraw < b.tieDraw ? -1 : a.tieDraw > b.tieDraw ? 1 : 0));
    const first = pool[0];
    if (first) return { practitionerId: first.practitionerId, rule };
  }
  return null;
}

export interface DecidedPoint {
  readonly pointKind: PointKind;
  readonly outcome: PointOutcome;
  readonly reasoning: string;
  readonly isMustFixIssue: boolean;
}

/**
 * Overall outcome (16 §2.2 challenge_decisions): `overturned` if the overall-outcome point is overturned;
 * `revised` if any point is revised or overturned; else `upheld`.
 */
export function overallOutcome(points: readonly DecidedPoint[]): PointOutcome {
  if (points.some((p) => p.pointKind === 'overall_outcome' && p.outcome === 'overturned')) return 'overturned';
  if (points.some((p) => p.outcome !== 'upheld')) return 'revised';
  return 'upheld';
}

/** Every point needs an outcome and reasoning of at least one sentence (QUALITY.DECISION_MUST_ADDRESS_EVERY_POINT). */
export function missingPoints(pointIds: readonly string[], decided: ReadonlyMap<string, { outcome?: string | null; reasoning?: string | null }>): string[] {
  return pointIds.filter((id) => {
    const d = decided.get(id);
    return !d || !d.outcome || !d.reasoning || d.reasoning.trim().length === 0;
  });
}

export type Effect = 'none' | 'accepted' | 'rework_withdrawn' | 'rework_reduced' | 'result_revised' | 'reference_corrected';

export interface EffectInput {
  readonly subject: ChallengeSubject;
  readonly assessmentStatus: string | null;
  readonly originalDecision: ReviewDecision | null;
  readonly outcome: PointOutcome;
  readonly points: readonly DecidedPoint[];
  readonly newDecision: ReviewDecision | null;
  readonly newBand: Band | null;
}

export interface EffectResult {
  readonly effect: Effect;
  /** Decision the review moves to, or null (unchanged). */
  readonly newDecision: ReviewDecision | null;
  /** True when the assessment becomes `accepted` (C5, 17 pays). */
  readonly accepts: boolean;
}

const RANK: Readonly<Record<ReviewDecision, number>> = { not_accepted: 0, rework_requested: 1, approved: 2 };

/**
 * Effects by subject (16 §4.3 step 5). Never moves away from acceptance: a requested decision below the original
 * is refused upstream (QUALITY.CHALLENGE_MOVES_AWAY_FROM_ACCEPTANCE); on an accepted assessment only the band and
 * the Review record change.
 */
export function challengeEffect(input: EffectInput): EffectResult | { error: 'moves_away_from_acceptance' } {
  if (input.outcome === 'upheld') return { effect: 'none', newDecision: null, accepts: false };
  if (input.subject === 'qualification_result') return { effect: 'result_revised', newDecision: null, accepts: false };
  if (input.subject === 'calibration_reference') return { effect: 'reference_corrected', newDecision: null, accepts: false };
  const original = input.originalDecision;
  if (original === null) return { effect: 'none', newDecision: null, accepts: false };
  if (input.newDecision !== null && RANK[input.newDecision] < RANK[original]) return { error: 'moves_away_from_acceptance' };
  if (input.assessmentStatus === 'accepted') {
    if (input.newDecision !== null && input.newDecision !== 'approved') return { error: 'moves_away_from_acceptance' };
    return { effect: 'none', newDecision: input.newDecision, accepts: false };
  }
  const mustFixPoints = input.points.filter((p) => p.isMustFixIssue);
  const allMustFixOverturned = mustFixPoints.length > 0 && mustFixPoints.every((p) => p.outcome === 'overturned');
  const overallOverturned = input.outcome === 'overturned';
  if (overallOverturned || allMustFixOverturned || input.newDecision === 'approved') {
    return { effect: original === 'rework_requested' ? 'rework_withdrawn' : 'accepted', newDecision: 'approved', accepts: true };
  }
  if (original === 'rework_requested' && mustFixPoints.some((p) => p.outcome !== 'upheld')) {
    return { effect: 'rework_reduced', newDecision: input.newDecision ?? 'rework_requested', accepts: false };
  }
  return { effect: 'none', newDecision: input.newDecision, accepts: false };
}

/** Status of a challenged issue after the decision: overturned → withdrawn, otherwise resolved (16 §3.3). */
export function issueAfterDecision(outcome: PointOutcome): 'withdrawn' | 'resolved' {
  return outcome === 'overturned' ? 'withdrawn' : 'resolved';
}
