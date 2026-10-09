/**
 * Proportions and their intervals (16 §4.8.5, §4.8.6, §4.8.13).
 *
 * Wilson score interval: E. B. Wilson, "Probable inference, the law of succession, and statistical inference",
 * JASA 22(158), 1927. Hájek ratio estimator and Kish's effective sample size: L. Kish, Survey Sampling (Wiley, 1965),
 * n_eff = (Σw)² / Σw². Vectors from 16 §4.8.14 are in the unit tests (8 of 10 → [0.4902, 0.9433]).
 */
import { zForConfidence } from './normal';

export interface Interval {
  readonly low: number;
  readonly high: number;
}

/** Wilson score interval for x successes in n trials; null when n = 0. */
export function wilson(x: number, n: number, confidence = 0.95): Interval | null {
  if (n <= 0) return null;
  const z = zForConfidence(confidence);
  const p = x / n;
  const z2 = z * z;
  const denominator = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denominator;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denominator;
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

export interface WeightedOutcome {
  /** Inclusion probability π_i in (0, 1]. */
  readonly pi: number;
  /** Outcome y_i ∈ {0, 1}. */
  readonly y: 0 | 1;
}

/** Hájek estimate p̂ = Σ y/π / Σ 1/π; null when empty. */
export function hajek(outcomes: readonly WeightedOutcome[]): number | null {
  let num = 0;
  let den = 0;
  for (const o of outcomes) {
    if (!(o.pi > 0 && o.pi <= 1)) throw new RangeError('inclusion probability must be in (0, 1]');
    num += o.y / o.pi;
    den += 1 / o.pi;
  }
  return den === 0 ? null : num / den;
}

/** Kish effective sample size n_eff = (Σw)²/Σw² with w = 1/π. */
export function kishEffectiveN(pis: readonly number[]): number {
  let sum = 0;
  let sumSq = 0;
  for (const pi of pis) {
    const w = 1 / pi;
    sum += w;
    sumSq += w * w;
  }
  return sumSq === 0 ? 0 : (sum * sum) / sumSq;
}

/** Wilson–Kish: the Wilson interval with p̂ = Hájek estimate and n = n_eff (16 §4.8.6). */
export function wilsonKish(outcomes: readonly WeightedOutcome[], confidence = 0.95): { estimate: number; nEff: number; interval: Interval } | null {
  const estimate = hajek(outcomes);
  if (estimate === null) return null;
  const nEff = kishEffectiveN(outcomes.map((o) => o.pi));
  const interval = wilson(estimate * nEff, nEff, confidence);
  return interval ? { estimate, nEff, interval } : null;
}

/**
 * Detection probability under Bernoulli sampling (16 §4.8.13): X ~ Binomial(N, r·p);
 * P(X ≥ k) = 1 − Σ_{j<k} C(N, j)(rp)^j(1 − rp)^{N−j}. Example r = 0.3, p = 0.05, N = 168 → 0.9211.
 */
export function detectionProbability(reviewRate: number, errorRate: number, submissions: number, atLeast = 1): number {
  const q = reviewRate * errorRate;
  if (atLeast <= 0) return 1;
  let cumulative = 0;
  let term = Math.pow(1 - q, submissions);
  for (let j = 0; j < atLeast; j += 1) {
    cumulative += term;
    term = (term * (submissions - j) * q) / ((j + 1) * (1 - q));
  }
  return 1 - cumulative;
}

/** Median with the lower middle for even counts (16 §4.4 "lower median", §4.8.10 band). */
export function lowerMedian(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] as number;
}

/** Ordinary median (mean of the middle two for even counts). */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** Median absolute deviation (unscaled). */
export function mad(values: readonly number[]): number | null {
  const m = median(values);
  if (m === null) return null;
  return median(values.map((v) => Math.abs(v - m)));
}

/** Type-7 sample quantile (Hyndman and Fan, "Sample quantiles in statistical packages", Am. Stat. 50(4), 1996). */
export function quantileType7(sortedAscending: readonly number[], q: number): number {
  const n = sortedAscending.length;
  if (n === 0) return Number.NaN;
  if (n === 1) return sortedAscending[0] as number;
  const h = (n - 1) * Math.min(1, Math.max(0, q));
  const lo = Math.floor(h);
  const hi = Math.min(n - 1, lo + 1);
  return (sortedAscending[lo] as number) + (h - lo) * ((sortedAscending[hi] as number) - (sortedAscending[lo] as number));
}
