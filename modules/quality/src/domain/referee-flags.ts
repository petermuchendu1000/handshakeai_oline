/**
 * Referee calibration flags, rule RF-1 (16 §4.12). Flags are signals, never sanctions (C4, C18): only a QA lead's
 * decision with a DR sets `calibration_required`.
 */
import { wilson } from './stats/proportion';

export const FLAG_RULE_VERSION = 'RF-1';
export type FlagKind = 'reversal_burst' | 'reversal_rate_high' | 'gold_accuracy_low' | 'double_review_disagreement' | 'comment_reported' | 'self_requested';

export interface RefereeWindowFacts {
  /** Challenges on this Referee's reviews decided `overturned` in the trailing 7 days. */
  readonly overturnedLast7d: number;
  /** Trailing 90 days: decided challenges on this Referee's reviews and how many were revised or overturned. */
  readonly decided90d: number;
  readonly reversed90d: number;
  /** Field reversal rate over the same window computed without this Referee. */
  readonly fieldReversed90dWithout: number;
  readonly fieldDecided90dWithout: number;
  /** Double-blind pairs in 90 days and how many agreed on `decision`. */
  readonly doublePairs90d: number;
  readonly doubleAgree90d: number;
  readonly fieldDoublePairsWithout: number;
  readonly fieldDoubleAgreeWithout: number;
  readonly latestRefereeCalibrationOutcome: 'calibrated' | 'below_threshold' | null;
}

export interface FlagFinding {
  readonly kind: FlagKind;
  readonly metricValueBps: number | null;
  readonly comparisonValueBps: number | null;
  readonly n: number | null;
}

const bps = (x: number): number => Math.round(x * 10000);

export function refereeFlags(f: RefereeWindowFacts): FlagFinding[] {
  const out: FlagFinding[] = [];
  if (f.overturnedLast7d >= 3) out.push({ kind: 'reversal_burst', metricValueBps: null, comparisonValueBps: null, n: f.overturnedLast7d });
  if (f.decided90d >= 10 && f.fieldDecided90dWithout > 0) {
    const lower = wilson(f.reversed90d, f.decided90d)?.low ?? 0;
    const fieldRate = f.fieldReversed90dWithout / f.fieldDecided90dWithout;
    if (lower > fieldRate) out.push({ kind: 'reversal_rate_high', metricValueBps: bps(f.reversed90d / f.decided90d), comparisonValueBps: bps(fieldRate), n: f.decided90d });
  }
  if (f.doublePairs90d >= 30 && f.fieldDoublePairsWithout > 0) {
    const upper = wilson(f.doubleAgree90d, f.doublePairs90d)?.high ?? 1;
    const fieldPo = f.fieldDoubleAgreeWithout / f.fieldDoublePairsWithout;
    if (upper < fieldPo) out.push({ kind: 'double_review_disagreement', metricValueBps: bps(f.doubleAgree90d / f.doublePairs90d), comparisonValueBps: bps(fieldPo), n: f.doublePairs90d });
  }
  if (f.latestRefereeCalibrationOutcome === 'below_threshold') out.push({ kind: 'gold_accuracy_low', metricValueBps: null, comparisonValueBps: null, n: null });
  return out;
}
