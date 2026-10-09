/**
 * Verdict answers and their rating units (16 §4.8.2). `VerdictAnswersV1` is the normalised shape Quality reads from
 * 15's `GetSubmissionForReview` (answers), a Referee's own verdict (`reviews.own_verdict`), an adjudication's values
 * and a gold reference. Each answer becomes one rating unit with a scale.
 */
import { z } from 'zod';
import type { BriefType } from './agreement';
import type { RatingValue, ScaleKind } from './stats/krippendorff';

const unitKeyPart = z.string().regex(/^[a-z0-9_.-]+$/);

export const verdictAnswersV1 = z.object({
  /** Pairwise preference on the Standard's scale: position index 0..K−1 (pref7: −3…+3 → 0…6). */
  preference: z.object({ scaleKey: z.enum(['pref7', 'pref5', 'pref_dir3']), position: z.number().int().min(0).max(6) }).optional(),
  /** Ranked: response indices best first; equal-rank groups as inner arrays. */
  ranking: z.array(z.array(z.number().int().min(0)).min(1)).optional(),
  /** Rubric criteria scores on the Standard's score scale. */
  criteria: z.record(unitKeyPart, z.number()).optional(),
  criteriaScaleKey: z.enum(['rubric_0135', 'rubric_1to5']).optional(),
  /** Binary criteria. */
  checks: z.record(unitKeyPart, z.boolean()).optional(),
  /** Weighted total (interval). */
  total: z.number().optional(),
  realism: z.enum(['realistic', 'not_realistic']).optional(),
  /** Referee acceptability decision (free-form artefacts, double-blind pairs). */
  decision: z.enum(['approve', 'rework']).optional(),
  /** Clause each unit is anchored to (criterion units). */
  clauseByUnit: z.record(z.string(), z.uuid()).optional(),
});
export type VerdictAnswers = z.infer<typeof verdictAnswersV1>;

export interface RatingUnitValue {
  readonly unitKey: string;
  readonly scaleKind: ScaleKind;
  readonly scaleKey: string;
  readonly value: RatingValue;
  readonly clauseId: string | null;
}

/** Positions of the ordinal scales. */
export const SCALE_POSITIONS: Readonly<Record<string, readonly number[]>> = {
  pref7: [0, 1, 2, 3, 4, 5, 6],
  pref5: [0, 1, 2, 3, 4],
  pref_dir3: [0, 1, 2],
  rubric_0135: [0, 1, 3, 5],
  rubric_1to5: [1, 2, 3, 4, 5],
};

/** Every rating unit of a verdict (16 §4.8.2); `briefType` limits which answers count. */
export function ratingUnits(briefType: BriefType, answers: VerdictAnswers): RatingUnitValue[] {
  const clause = (unitKey: string): string | null => answers.clauseByUnit?.[unitKey] ?? null;
  const out: RatingUnitValue[] = [];
  if (briefType === 'pairwise' && answers.preference) {
    out.push({ unitKey: 'pref', scaleKind: 'ordinal', scaleKey: answers.preference.scaleKey, value: answers.preference.position, clauseId: clause('pref') });
  }
  if (briefType === 'ranked' && answers.ranking) {
    const rankOf = new Map<number, number>();
    answers.ranking.forEach((group, rank) => group.forEach((response) => rankOf.set(response, rank)));
    const responses = [...rankOf.keys()].sort((a, b) => a - b);
    for (let a = 0; a < responses.length; a += 1) {
      for (let b = a + 1; b < responses.length; b += 1) {
        const i = responses[a] as number;
        const j = responses[b] as number;
        const ri = rankOf.get(i) as number;
        const rj = rankOf.get(j) as number;
        const unitKey = `rank:${i}>${j}`;
        out.push({ unitKey, scaleKind: 'nominal', scaleKey: 'rank_pair', value: ri === rj ? 'tie' : ri < rj ? 'i' : 'j', clauseId: clause(unitKey) });
      }
    }
  }
  if (briefType === 'rubric_grade' || answers.criteria) {
    for (const [key, score] of Object.entries(answers.criteria ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
      const unitKey = `crit:${key}`;
      out.push({ unitKey, scaleKind: 'ordinal', scaleKey: answers.criteriaScaleKey ?? 'rubric_1to5', value: score, clauseId: clause(unitKey) });
    }
    for (const [key, passed] of Object.entries(answers.checks ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
      const unitKey = `check:${key}`;
      out.push({ unitKey, scaleKind: 'nominal', scaleKey: 'binary', value: passed ? 'yes' : 'no', clauseId: clause(unitKey) });
    }
    if (answers.total !== undefined) out.push({ unitKey: 'total', scaleKind: 'interval', scaleKey: 'total', value: answers.total, clauseId: null });
  }
  if (answers.realism) out.push({ unitKey: 'realism', scaleKind: 'nominal', scaleKey: 'realism', value: answers.realism, clauseId: null });
  if (answers.decision) out.push({ unitKey: 'decision', scaleKind: 'nominal', scaleKey: 'review_decision', value: answers.decision, clauseId: null });
  return out;
}

/** Primary units of a verdict for calibration matching and consensus (headline set without secondary units). */
export function primaryUnits(briefType: BriefType, units: readonly RatingUnitValue[]): RatingUnitValue[] {
  switch (briefType) {
    case 'pairwise':
      return units.filter((u) => u.unitKey === 'pref');
    case 'ranked':
      return units.filter((u) => u.unitKey.startsWith('rank:'));
    case 'rubric_grade':
      return units.filter((u) => u.unitKey.startsWith('crit:'));
    default:
      return units.filter((u) => u.unitKey === 'decision' || u.unitKey.startsWith('crit:'));
  }
}

/** `{unit_key: value}` as stored in gold `reference_values` and adjudication `values`. */
export function unitMap(units: readonly RatingUnitValue[]): Record<string, RatingValue> {
  const out: Record<string, RatingValue> = {};
  for (const u of units) out[u.unitKey] = u.value;
  return out;
}

/** Scale position index of an ordinal value (for spread and tolerance). */
export function positionOf(scaleKey: string, value: RatingValue): number {
  const scale = SCALE_POSITIONS[scaleKey];
  if (!scale) return Number(value);
  const index = scale.indexOf(Number(value));
  return index < 0 ? Number(value) : index;
}
