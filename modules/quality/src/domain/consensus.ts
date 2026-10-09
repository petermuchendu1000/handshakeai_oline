/**
 * Item verdict finalisation (16 §4.4, method `AGR-1` consensus block): nominal units by strict majority, ordinal
 * units by the lower median when the spread is within `ordinal_max_spread_steps`, interval units by the mean when
 * the range is within tolerance; otherwise the item goes to an `item_adjudication` review. Overall `how_reached`
 * is the most involved method of any unit.
 */
import type { RatingValue, ScaleKind } from './stats/krippendorff';
import { positionOf } from './verdict';

export const HOW_REACHED = ['single_author', 'unanimous', 'majority', 'referee', 'escalated'] as const;
export type HowReached = (typeof HOW_REACHED)[number];

export interface AcceptedVerdictUnit {
  readonly unitKey: string;
  readonly scaleKind: ScaleKind;
  readonly scaleKey: string;
  readonly value: RatingValue;
}

export interface AcceptedVerdict {
  readonly submissionId: string;
  readonly units: readonly AcceptedVerdictUnit[];
}

export interface ConsensusRules {
  readonly ordinalMaxSpreadSteps: number;
  readonly intervalTolerance: number;
}

export type ConsensusResult =
  | { readonly kind: 'verdict'; readonly howReached: HowReached; readonly values: Record<string, RatingValue>; readonly sourceSubmissionIds: string[] }
  | { readonly kind: 'adjudicate'; readonly disagreeingUnits: string[] }
  | { readonly kind: 'none' };

function rank(h: HowReached): number {
  return HOW_REACHED.indexOf(h);
}

export function consensus(verdicts: readonly AcceptedVerdict[], rules: ConsensusRules): ConsensusResult {
  if (verdicts.length === 0) return { kind: 'none' };
  const sourceSubmissionIds = verdicts.map((v) => v.submissionId).sort();
  if (verdicts.length === 1) {
    const values: Record<string, RatingValue> = {};
    for (const u of (verdicts[0] as AcceptedVerdict).units) values[u.unitKey] = u.value;
    return { kind: 'verdict', howReached: 'single_author', values, sourceSubmissionIds };
  }
  const byUnit = new Map<string, AcceptedVerdictUnit[]>();
  for (const v of verdicts) for (const u of v.units) byUnit.set(u.unitKey, [...(byUnit.get(u.unitKey) ?? []), u]);
  const values: Record<string, RatingValue> = {};
  let how: HowReached = 'unanimous';
  const disagreeing: string[] = [];
  for (const [unitKey, units] of [...byUnit.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const first = units[0] as AcceptedVerdictUnit;
    const distinct = new Set(units.map((u) => String(u.value)));
    if (distinct.size === 1) {
      values[unitKey] = first.value;
      continue;
    }
    if (first.scaleKind === 'nominal') {
      const counts = new Map<string, { value: RatingValue; n: number }>();
      for (const u of units) {
        const e = counts.get(String(u.value)) ?? { value: u.value, n: 0 };
        e.n += 1;
        counts.set(String(u.value), e);
      }
      const top = [...counts.values()].sort((a, b) => b.n - a.n)[0] as { value: RatingValue; n: number };
      if (top.n * 2 > units.length) {
        values[unitKey] = top.value;
        if (rank('majority') > rank(how)) how = 'majority';
      } else disagreeing.push(unitKey);
    } else if (first.scaleKind === 'ordinal') {
      const positions = units.map((u) => positionOf(u.scaleKey, u.value));
      const spread = Math.max(...positions) - Math.min(...positions);
      if (spread <= rules.ordinalMaxSpreadSteps) {
        const sorted = [...units].sort((a, b) => positionOf(a.scaleKey, a.value) - positionOf(b.scaleKey, b.value));
        values[unitKey] = (sorted[Math.floor((sorted.length - 1) / 2)] as AcceptedVerdictUnit).value;
        if (rank('majority') > rank(how)) how = 'majority';
      } else disagreeing.push(unitKey);
    } else {
      const nums = units.map((u) => Number(u.value));
      if (Math.max(...nums) - Math.min(...nums) <= rules.intervalTolerance) {
        values[unitKey] = nums.reduce((s, x) => s + x, 0) / nums.length;
        if (rank('majority') > rank(how)) how = 'majority';
      } else disagreeing.push(unitKey);
    }
  }
  if (disagreeing.length > 0) return { kind: 'adjudicate', disagreeingUnits: disagreeing };
  return { kind: 'verdict', howReached: how, values, sourceSubmissionIds };
}
