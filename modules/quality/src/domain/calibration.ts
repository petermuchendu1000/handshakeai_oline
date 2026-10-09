/**
 * Calibration rounds (16 §3.8, §4.6): scoring a brief against its reference, the round outcome against the
 * published count threshold, and recalculation that never lowers a pass (Q-INV-9, "retroactively remove, never
 * retroactively penalise").
 */
import type { RatingValue, ScaleKind } from './stats/krippendorff';
import { positionOf } from './verdict';

export type CalibrationOutcome = 'calibrated' | 'below_threshold';
export type ResultStatus = 'scored' | 'excluded_disputed' | 'excluded_retired' | 'excluded_problem_report';

export interface ReferenceUnit {
  readonly unitKey: string;
  readonly scaleKind: ScaleKind;
  readonly scaleKey: string;
  readonly value: RatingValue;
  readonly clauseId: string | null;
}

export interface UnitResult {
  readonly given: RatingValue | null;
  readonly reference: RatingValue;
  readonly match: boolean;
}

export interface BriefScore {
  readonly unitResults: Record<string, UnitResult>;
  readonly isMatch: boolean;
  readonly decidingClauseId: string | null;
}

/**
 * Compares the first revision with the reference on every primary unit (16 §4.6 step 2): nominal exact; ordinal
 * |given − reference| ≤ tolerance steps (default 0). The deciding clause is the clause of the first non-matching
 * unit, else of the first primary unit.
 */
export function scoreBrief(given: Readonly<Record<string, RatingValue>>, references: readonly ReferenceUnit[], ordinalToleranceSteps: number): BriefScore {
  const unitResults: Record<string, UnitResult> = {};
  let decidingClauseId: string | null = null;
  let isMatch = references.length > 0;
  const sorted = [...references].sort((a, b) => (a.unitKey < b.unitKey ? -1 : 1));
  for (const ref of sorted) {
    const g = given[ref.unitKey] ?? null;
    let match: boolean;
    if (g === null) match = false;
    else if (ref.scaleKind === 'nominal') match = String(g) === String(ref.value);
    else if (ref.scaleKind === 'ordinal') match = Math.abs(positionOf(ref.scaleKey, g) - positionOf(ref.scaleKey, ref.value)) <= ordinalToleranceSteps;
    else match = Math.abs(Number(g) - Number(ref.value)) <= ordinalToleranceSteps;
    unitResults[ref.unitKey] = { given: g, reference: ref.value, match };
    if (!match && isMatch) {
      isMatch = false;
      decidingClauseId = ref.clauseId;
    }
  }
  if (isMatch) decidingClauseId = sorted[0]?.clauseId ?? null;
  return { unitResults, isMatch, decidingClauseId };
}

export interface RoundCounts {
  readonly itemCount: number;
  readonly thresholdCount: number;
  readonly scored: number;
  readonly matched: number;
}

/** 16 §4.6 step 3: s = m → calibrated iff x ≥ k; s < m → calibrated iff x/s ≥ k/m (exact integer arithmetic). */
export function roundOutcome(c: RoundCounts): CalibrationOutcome {
  if (c.scored === 0) return 'below_threshold';
  if (c.scored >= c.itemCount) return c.matched >= c.thresholdCount ? 'calibrated' : 'below_threshold';
  return c.matched * c.itemCount >= c.thresholdCount * c.scored ? 'calibrated' : 'below_threshold';
}

/** Recalculation only improves (Q-INV-9): the outcome is the better of the first completed and the recomputed one. */
export function revisedOutcome(firstCompleted: CalibrationOutcome, recomputed: CalibrationOutcome): CalibrationOutcome {
  return firstCompleted === 'calibrated' || recomputed === 'calibrated' ? 'calibrated' : 'below_threshold';
}

/** Replacement briefs needed after exclusions, capped by `quality.calibration_max_replacements`. */
export function replacementsNeeded(itemCount: number, excluded: number, alreadyReplaced: number, maxReplacements: number): number {
  return Math.max(0, Math.min(excluded, maxReplacements) - alreadyReplaced);
}

/** Round selection (16 §4.6 step 1): unseen active items ordered by the `calib|<round>|<item>` draw. */
export function selectCalibrationItems(candidates: readonly { readonly goldItemId: string; readonly draw: string }[], size: number): string[] | null {
  if (candidates.length < size) return null;
  return [...candidates].sort((a, b) => (a.draw < b.draw ? -1 : a.draw > b.draw ? 1 : 0)).slice(0, size).map((c) => c.goldItemId);
}
