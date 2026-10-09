/**
 * Item-cluster bootstrap with BCa intervals (16 §4.8.6). The resampling unit is the item: several units of one item
 * (criteria, rank pairs) are correlated. BCa follows B. Efron, "Better bootstrap confidence intervals", JASA 82(397),
 * 1987, with the jackknife acceleration of Efron and Tibshirani, An Introduction to the Bootstrap (1993), §14.3:
 * z0 = Φ⁻¹(#{θ* < θ̂}/B + ½#{θ* = θ̂}/B), a = Σ(θ̄ − θ₋g)³ / (6 (Σ(θ̄ − θ₋g)²)^{3/2}),
 * q' = Φ(z0 + (z0 + z_q)/(1 − a(z0 + z_q))), interval = type-7 quantiles of θ* at q'.
 * Falls back to the percentile interval (q' = q) when z0 or a is not finite; returns `none` when more than
 * `degenerateMaxShare` of replicates are degenerate (D_e* = 0).
 */
import { normalCdf, normalQuantile } from './normal';
import type { Xoshiro128StarStar } from './prng';
import { quantileType7 } from './proportion';

/** A statistic over G clusters evaluated on a multiplicity vector (bootstrap) or with one cluster left out. */
export interface ClusterStatistic {
  readonly clusters: number;
  /** null = degenerate (for α: D_e = 0 or n < 2). */
  evaluate(multiplicity: Int32Array): number | null;
  /** θ with cluster g removed; defaults to evaluate() with multiplicity 0 at g. */
  evaluateWithout?(g: number): number | null;
}

export interface BootstrapOptions {
  readonly replicates: number;
  readonly confidence: number;
  readonly degenerateMaxShare: number;
}

export type CiMethod = 'bootstrap_bca' | 'bootstrap_percentile' | 'none';

export interface BootstrapResult {
  readonly estimate: number | null;
  readonly low: number | null;
  readonly high: number | null;
  readonly method: CiMethod;
  readonly replicates: number;
  readonly degenerate: number;
  /** True when degenerate replicates exceeded the allowed share ("interval unstable"). */
  readonly unstable: boolean;
}

const EQUAL_EPS = 1e-12;

function drawMultiplicity(clusters: number, rng: Xoshiro128StarStar, into: Int32Array): void {
  into.fill(0);
  for (let i = 0; i < clusters; i += 1) {
    const g = rng.boundedInt(clusters);
    into[g] = (into[g] as number) + 1;
  }
}

/** Raw replicates θ*_b (null for degenerate ones), in draw order. */
export function bootstrapReplicates(stat: ClusterStatistic, replicates: number, rng: Xoshiro128StarStar): (number | null)[] {
  const out: (number | null)[] = [];
  const multiplicity = new Int32Array(stat.clusters);
  for (let b = 0; b < replicates; b += 1) {
    drawMultiplicity(stat.clusters, rng, multiplicity);
    out.push(stat.evaluate(multiplicity));
  }
  return out;
}

export function bootstrapBca(stat: ClusterStatistic, rng: Xoshiro128StarStar, options: BootstrapOptions): BootstrapResult {
  const ones = new Int32Array(stat.clusters).fill(1);
  const estimate = stat.clusters === 0 ? null : stat.evaluate(ones);
  if (estimate === null) return { estimate: null, low: null, high: null, method: 'none', replicates: options.replicates, degenerate: 0, unstable: false };
  const raw = bootstrapReplicates(stat, options.replicates, rng);
  const valid = raw.filter((x): x is number => x !== null && Number.isFinite(x)).sort((a, b) => a - b);
  const degenerate = raw.length - valid.length;
  if (degenerate > options.degenerateMaxShare * options.replicates || valid.length === 0) {
    return { estimate, low: null, high: null, method: 'none', replicates: options.replicates, degenerate, unstable: true };
  }
  const alphaTail = (1 - options.confidence) / 2;
  const percentile = (): BootstrapResult => ({
    estimate,
    low: quantileType7(valid, alphaTail),
    high: quantileType7(valid, 1 - alphaTail),
    method: 'bootstrap_percentile',
    replicates: options.replicates,
    degenerate,
    unstable: false,
  });
  let less = 0;
  let equal = 0;
  for (const v of valid) {
    if (Math.abs(v - estimate) <= EQUAL_EPS) equal += 1;
    else if (v < estimate) less += 1;
  }
  const z0 = normalQuantile((less + 0.5 * equal) / valid.length);
  const jack: number[] = [];
  for (let g = 0; g < stat.clusters; g += 1) {
    let value: number | null;
    if (stat.evaluateWithout) value = stat.evaluateWithout(g);
    else {
      const m = new Int32Array(stat.clusters).fill(1);
      m[g] = 0;
      value = stat.evaluate(m);
    }
    if (value !== null && Number.isFinite(value)) jack.push(value);
  }
  if (jack.length < 2 || !Number.isFinite(z0)) return percentile();
  const mean = jack.reduce((s, x) => s + x, 0) / jack.length;
  let num = 0;
  let den = 0;
  for (const value of jack) {
    const d = mean - value;
    num += d * d * d;
    den += d * d;
  }
  const a = den === 0 ? 0 : num / (6 * Math.pow(den, 1.5));
  if (!Number.isFinite(a)) return percentile();
  const adjust = (q: number): number => {
    const zq = normalQuantile(q);
    const t = z0 + zq;
    return normalCdf(z0 + t / (1 - a * t));
  };
  const qLow = adjust(alphaTail);
  const qHigh = adjust(1 - alphaTail);
  if (!Number.isFinite(qLow) || !Number.isFinite(qHigh)) return percentile();
  return {
    estimate,
    low: quantileType7(valid, qLow),
    high: quantileType7(valid, qHigh),
    method: 'bootstrap_bca',
    replicates: options.replicates,
    degenerate,
    unstable: false,
  };
}

/** Percentile interval of the item-cluster bootstrap (16 §4.8.4: project and field accuracy). */
export function bootstrapPercentile(stat: ClusterStatistic, rng: Xoshiro128StarStar, options: BootstrapOptions): BootstrapResult {
  const estimate = stat.clusters === 0 ? null : stat.evaluate(new Int32Array(stat.clusters).fill(1));
  if (estimate === null) return { estimate: null, low: null, high: null, method: 'none', replicates: options.replicates, degenerate: 0, unstable: false };
  const raw = bootstrapReplicates(stat, options.replicates, rng);
  const valid = raw.filter((x): x is number => x !== null && Number.isFinite(x)).sort((a, b) => a - b);
  const degenerate = raw.length - valid.length;
  if (degenerate > options.degenerateMaxShare * options.replicates || valid.length === 0) {
    return { estimate, low: null, high: null, method: 'none', replicates: options.replicates, degenerate, unstable: true };
  }
  const tail = (1 - options.confidence) / 2;
  return { estimate, low: quantileType7(valid, tail), high: quantileType7(valid, 1 - tail), method: 'bootstrap_percentile', replicates: options.replicates, degenerate, unstable: false };
}

/**
 * Joint item-cluster bootstrap of Δ = θ_panel − θ_ceiling over the union of panel and ceiling items (16 §4.9.4):
 * each replicate draws from the union and recomputes both statistics; percentile interval.
 */
export function bootstrapDifference(
  panel: ClusterStatistic,
  ceiling: ClusterStatistic,
  rng: Xoshiro128StarStar,
  options: BootstrapOptions,
): { delta: number | null; low: number | null; high: number | null } {
  const g1 = panel.clusters;
  const g2 = ceiling.clusters;
  const pAll = panel.evaluate(new Int32Array(g1).fill(1));
  const cAll = ceiling.evaluate(new Int32Array(g2).fill(1));
  if (pAll === null || cAll === null) return { delta: null, low: null, high: null };
  const total = g1 + g2;
  const mp = new Int32Array(g1);
  const mc = new Int32Array(g2);
  const deltas: number[] = [];
  let degenerate = 0;
  for (let b = 0; b < options.replicates; b += 1) {
    mp.fill(0);
    mc.fill(0);
    for (let i = 0; i < total; i += 1) {
      const g = rng.boundedInt(total);
      if (g < g1) mp[g] = (mp[g] as number) + 1;
      else mc[g - g1] = (mc[g - g1] as number) + 1;
    }
    const p = panel.evaluate(mp);
    const c = ceiling.evaluate(mc);
    if (p === null || c === null) degenerate += 1;
    else deltas.push(p - c);
  }
  if (deltas.length === 0 || degenerate > options.degenerateMaxShare * options.replicates) return { delta: pAll - cAll, low: null, high: null };
  deltas.sort((a, b) => a - b);
  const tail = (1 - options.confidence) / 2;
  return { delta: pAll - cAll, low: quantileType7(deltas, tail), high: quantileType7(deltas, 1 - tail) };
}
