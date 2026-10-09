/**
 * Agreement and accuracy figures from rating observations (16 §4.8, method `AGR-1`). Pure: the job reads the
 * frozen observation set, this module turns it into snapshot rows (value, CI, n, state), and the same code runs in
 * tests and in 20's freeze recomputation (C6, Q-INV-6).
 */
import { sha256Hex } from './crypto';
import { AlphaEngine, DisagreementStatistic, ProportionStatistic } from './stats/alpha-engine';
import { bootstrapBca, bootstrapDifference, bootstrapPercentile, type BootstrapOptions, type CiMethod } from './stats/bootstrap';
import { gwetAc1, percentAgreement, type RatingValue, type ScaleKind, type Unit } from './stats/krippendorff';
import { prngFor, seedHex, seedWords } from './stats/prng';
import { wilson } from './stats/proportion';

export const BRIEF_TYPES = ['pairwise', 'ranked', 'rubric_grade', 'rubric_author', 'reference_response', 'code'] as const;
export type BriefType = (typeof BRIEF_TYPES)[number];
export const PURPOSES = ['production', 'pilot', 'qualification', 'calibration', 'ceiling', 'realism', 'gold_check'] as const;
export type Purpose = (typeof PURPOSES)[number];
export const RATER_ROLES = ['author', 'referee', 'double_blind_referee', 'adjudicator', 'ceiling_rater', 'lab_reference'] as const;
export type RaterRole = (typeof RATER_ROLES)[number];
export type ReportingState = 'reportable' | 'preliminary' | 'insufficient_n' | 'not_computable';
export type TargetStatus = 'meets' | 'below' | 'inconclusive' | 'not_set';
export type CeilingStatus = 'above' | 'consistent' | 'below' | 'no_ceiling';

/** One row of `quality.rating_observations` as the computation sees it. */
export interface Observation {
  readonly itemId: string;
  readonly unitKey: string;
  readonly scaleKind: ScaleKind;
  readonly scaleKey: string;
  readonly value: RatingValue;
  /** null only for the lab reference. */
  readonly raterId: string | null;
  readonly raterRole: RaterRole;
  readonly isIndependent: boolean;
  readonly isFirstRevision: boolean;
  readonly purpose: Purpose;
  readonly standardVersionId: string;
  readonly fieldId: string;
  readonly briefType: BriefType;
  readonly clauseId: string | null;
  readonly excluded: boolean;
  /** ISO instant. */
  readonly observedAt: string;
}

/** The thresholds block of `AGR-1` (16 §4.8.11) resolved from parameters at the run's as_of. */
export interface MethodThresholds {
  readonly minUnits: number;
  readonly preliminaryUnits: number;
  readonly minRatersForGeneralisation: number;
  readonly prevalenceFlagBps: number;
  readonly replicates: number;
  readonly confidence: number;
  readonly degenerateMaxShare: number;
}

export const AGR1_DEFAULTS: MethodThresholds = {
  minUnits: 30,
  preliminaryUnits: 200,
  minRatersForGeneralisation: 5,
  prevalenceFlagBps: 9000,
  replicates: 2000,
  confidence: 0.95,
  degenerateMaxShare: 0.01,
};

/** The `AGR-1` method specification (16 §4.8.11), stored in `agreement_methods.spec`. */
export const AGR1_SPEC = {
  method_key: 'AGR',
  version_no: 1,
  primary_coefficient: 'krippendorff_alpha',
  distance_metric_by_scale: { nominal: 'nominal', ordinal: 'ordinal', interval: 'interval' },
  headline_units: {
    pairwise: ['pref'],
    ranked: ['rank:*'],
    rubric_grade: ['crit:*@primary_scale'],
    rubric_author: ['decision'],
    reference_response: ['decision'],
    code: ['decision'],
  },
  independence: { author_revision: 'first', referee: 'blind_only', one_value_per_rater_unit: 'earliest' },
  ci: { method: 'bootstrap_bca', fallback: 'bootstrap_percentile', resample_unit: 'item', replicates: 2000, confidence: 0.95, quantile_type: 7, degenerate_max_share: 0.01 },
  proportion_ci: 'wilson',
  weighted_proportion_ci: 'wilson_kish',
  prng: { algorithm: 'xoshiro128**', seed: 'sha256(run_id|scope_key|spec_sha256)[0..16]', bounded_int: 'lemire' },
  thresholds: { min_units: 30, preliminary_units: 200, min_raters_for_generalisation: 5, prevalence_flag: 0.9, lab_min_cell_n: 5, per_practitioner_min_items: 20 },
  accuracy: { ordinal_tolerance_steps: 0, exclude_gold_status: ['disputed', 'retired'] },
  consensus: { nominal: 'strict_majority', ordinal_max_spread_steps: 1, ordinal_pick: 'lower_median' },
  ceiling: { default_design: 'project_measured', items: 100, min_items: 60, raters_per_item: 3, remeasure_days: 90, comparison: 'joint_item_bootstrap_difference' },
  period: { week: 'iso_week_utc', unit_period_rule: 'second_independent_value' },
} as const;

/** Canonical JSON: object keys sorted, no whitespace (used for spec and content hashes). */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export function specSha256(spec: unknown): string {
  return sha256Hex(canonicalJson(spec));
}

/** Canonical `k=v;` scope key with keys sorted (16 §2.2 agreement_snapshots.scope_key). */
export function scopeKey(parts: Readonly<Record<string, string | number | null | undefined>>): string {
  return Object.keys(parts)
    .filter((k) => parts[k] !== null && parts[k] !== undefined)
    .sort()
    .map((k) => `${k}=${String(parts[k])};`)
    .join('');
}

/**
 * Input hash (16 §4.8.12): canonical tuples `(item_id, unit_key, rater_id or "lab", rater_role, value,
 * is_independent)` sorted lexicographically, one per line, UTF-8, SHA-256.
 */
export function inputSha256(observations: readonly Observation[]): string {
  const lines = observations
    .map((o) => [o.itemId, o.unitKey, o.raterId ?? 'lab', o.raterRole, String(o.value), o.isIndependent ? 'true' : 'false'].join('\t'))
    .sort();
  return sha256Hex(lines.join('\n'));
}

/** Seed hex stored on the run: the first 16 bytes of SHA-256(run_id|"run"|spec_sha256). */
export function runSeedHex(runId: string, specSha: string): string {
  return seedHex(seedWords(runId, 'run', specSha));
}

/**
 * Inclusion rules (16 §4.8.3): not excluded, independent, in the given purposes, authors on first revisions only;
 * one value per (rater, unit), the earliest.
 */
export function independentValues(observations: readonly Observation[], purposes: readonly Purpose[], roles?: readonly RaterRole[]): Observation[] {
  const best = new Map<string, Observation>();
  for (const o of observations) {
    if (o.excluded || !o.isIndependent || !purposes.includes(o.purpose)) continue;
    if (roles && !roles.includes(o.raterRole)) continue;
    if (o.raterRole === 'author' && !o.isFirstRevision) continue;
    const key = `${o.itemId}\u0000${o.unitKey}\u0000${o.raterId ?? 'lab'}`;
    const current = best.get(key);
    if (!current || o.observedAt < current.observedAt) best.set(key, o);
  }
  return [...best.values()];
}

/** The headline unit filter for a brief type (16 §4.8.2); rubric criteria pool on the primary scale. */
export function headlineUnits(briefType: BriefType, observations: readonly Observation[]): Observation[] {
  switch (briefType) {
    case 'pairwise':
      return observations.filter((o) => o.unitKey === 'pref');
    case 'ranked':
      return observations.filter((o) => o.unitKey.startsWith('rank:'));
    case 'rubric_grade': {
      const crit = observations.filter((o) => o.unitKey.startsWith('crit:'));
      const byScale = new Map<string, number>();
      for (const o of crit) byScale.set(o.scaleKey, (byScale.get(o.scaleKey) ?? 0) + 1);
      const primary = [...byScale.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
      return crit.filter((o) => o.scaleKey === primary);
    }
    default:
      return observations.filter((o) => o.unitKey === 'decision');
  }
}

/** Units grouped by item; values of distinct raters. Pairable units only matter for agreement. */
export function groupByItem(observations: readonly Observation[]): Unit[][] {
  const items = new Map<string, Map<string, RatingValue[]>>();
  for (const o of observations) {
    const units = items.get(o.itemId) ?? new Map<string, RatingValue[]>();
    const values = units.get(o.unitKey) ?? [];
    values.push(o.value);
    units.set(o.unitKey, values);
    items.set(o.itemId, units);
  }
  return [...items.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([itemId, units]) =>
      [...units.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, values]) => ({ itemId, values: [...values].sort(cmp) })),
    );
}

const cmp = (a: RatingValue, b: RatingValue): number =>
  typeof a === 'number' && typeof b === 'number' ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;

/** The instant a unit became pairable: the observed_at of its second independent value (16 §4.8.1). */
export function pairableAt(observations: readonly Observation[]): Map<string, string> {
  const byUnit = new Map<string, string[]>();
  for (const o of observations) {
    const key = `${o.itemId}\u0000${o.unitKey}`;
    const list = byUnit.get(key) ?? [];
    list.push(o.observedAt);
    byUnit.set(key, list);
  }
  const out = new Map<string, string>();
  for (const [key, times] of byUnit) {
    if (times.length < 2) continue;
    times.sort();
    out.set(key, times[1] as string);
  }
  return out;
}

/** Keeps only units that became pairable within [start, end] (start null = cumulative). */
export function unitsInPeriod(observations: readonly Observation[], start: string | null, end: string): Observation[] {
  const at = pairableAt(observations);
  return observations.filter((o) => {
    const t = at.get(`${o.itemId}\u0000${o.unitKey}`);
    if (t === undefined) return false;
    return (start === null || t >= start) && t <= end;
  });
}

export interface FigureRow {
  readonly coefficient: 'krippendorff_alpha' | 'proportion' | 'percent_agreement' | 'gwet_ac1';
  readonly scaleKind: ScaleKind | null;
  readonly value: number | null;
  readonly ciLow: number | null;
  readonly ciHigh: number | null;
  readonly ciMethod: CiMethod | 'wilson';
  readonly bootstrapReplicates: number | null;
  readonly nUnits: number;
  readonly nPairableValues: number | null;
  readonly nRaters: number;
  readonly nItems: number;
  readonly observedDisagreement: number | null;
  readonly expectedDisagreement: number | null;
  readonly prevalenceFlag: boolean;
  readonly percentAgreement: number | null;
  readonly ac1: number | null;
  readonly reportingState: ReportingState;
  readonly unstable: boolean;
  readonly describesRatersOnly: boolean;
}

export function reportingStateFor(input: { value: number | null; nUnits: number; hasInterval: boolean }, t: MethodThresholds): ReportingState {
  if (input.value === null) return 'not_computable';
  if (input.nUnits < t.minUnits || !input.hasInterval) return 'insufficient_n';
  if (input.nUnits < t.preliminaryUnits) return 'preliminary';
  return 'reportable';
}

export function bootstrapOptions(t: MethodThresholds): BootstrapOptions {
  return { replicates: t.replicates, confidence: t.confidence, degenerateMaxShare: t.degenerateMaxShare };
}

/**
 * α with an item-cluster BCa interval over pairable units (16 §4.8.4–§4.8.6). `seedScope` makes the replicate
 * stream reproducible for (run, scope, method).
 */
export function alphaFigure(
  observations: readonly Observation[],
  scale: ScaleKind,
  seed: { runId: string; scopeKey: string; specSha256: string },
  t: MethodThresholds,
): FigureRow {
  const items = groupByItem(observations).map((units) => units.filter((u) => u.values.length >= 2)).filter((units) => units.length > 0);
  const nUnits = items.reduce((s, units) => s + units.length, 0);
  const unitSize = new Map<string, number>();
  for (const o of observations) unitSize.set(`${o.itemId}\u0000${o.unitKey}`, (unitSize.get(`${o.itemId}\u0000${o.unitKey}`) ?? 0) + 1);
  const raters = new Set(observations.filter((o) => (unitSize.get(`${o.itemId}\u0000${o.unitKey}`) ?? 0) >= 2).map((o) => o.raterId ?? 'lab'));
  const engine = new AlphaEngine(items, scale);
  const full = engine.full();
  const flat = items.flat();
  const po = percentAgreement(flat);
  const ac = scale === 'nominal' ? gwetAc1(flat) : { value: null, maxPrevalence: null };
  const prevalenceFlag = ac.maxPrevalence !== null && ac.maxPrevalence > t.prevalenceFlagBps / 10000;
  let ciLow: number | null = null;
  let ciHigh: number | null = null;
  let method: CiMethod = 'none';
  let unstable = false;
  if (full.value !== null && items.length >= 2) {
    const result = bootstrapBca(engine, prngFor(seed.runId, seed.scopeKey, seed.specSha256), bootstrapOptions(t));
    ciLow = result.low;
    ciHigh = result.high;
    method = result.method;
    unstable = result.unstable;
  }
  const hasInterval = ciLow !== null && ciHigh !== null && method !== 'none';
  return {
    coefficient: 'krippendorff_alpha',
    scaleKind: scale,
    value: full.value,
    ciLow: hasInterval ? ciLow : null,
    ciHigh: hasInterval ? ciHigh : null,
    ciMethod: hasInterval ? method : 'none',
    bootstrapReplicates: hasInterval ? t.replicates : null,
    nUnits,
    nPairableValues: Math.round(full.n),
    nRaters: raters.size,
    nItems: items.length,
    observedDisagreement: full.observed,
    expectedDisagreement: full.expected,
    prevalenceFlag,
    percentAgreement: po,
    ac1: ac.value,
    reportingState: reportingStateFor({ value: full.value, nUnits, hasInterval }, t),
    unstable,
    describesRatersOnly: raters.size < t.minRatersForGeneralisation,
  };
}


/** Disagreement rate 1 − P_o with an item bootstrap (16 §4.7 disagreement map, metric observed_agreement). */
export function disagreementFigure(observations: readonly Observation[], seed: { runId: string; scopeKey: string; specSha256: string }, t: MethodThresholds): FigureRow {
  const items = groupByItem(observations).map((units) => units.filter((u) => u.values.length >= 2)).filter((units) => units.length > 0);
  const stat = new DisagreementStatistic(items);
  const nUnits = items.reduce((s, units) => s + units.length, 0);
  const result = items.length >= 2 ? bootstrapBca(stat, prngFor(seed.runId, seed.scopeKey, seed.specSha256), bootstrapOptions(t)) : null;
  const value = stat.evaluate(new Int32Array(items.length).fill(1));
  const hasInterval = result !== null && result.low !== null && result.high !== null && result.method !== 'none';
  return {
    coefficient: 'proportion',
    scaleKind: null,
    value,
    ciLow: hasInterval ? result.low : null,
    ciHigh: hasInterval ? result.high : null,
    ciMethod: hasInterval ? result.method : 'none',
    bootstrapReplicates: hasInterval ? t.replicates : null,
    nUnits,
    nPairableValues: null,
    nRaters: new Set(observations.map((o) => o.raterId ?? 'lab')).size,
    nItems: items.length,
    observedDisagreement: null,
    expectedDisagreement: null,
    prevalenceFlag: false,
    percentAgreement: value === null ? null : 1 - value,
    ac1: null,
    reportingState: reportingStateFor({ value, nUnits, hasInterval }, t),
    unstable: result?.unstable ?? false,
    describesRatersOnly: false,
  };
}

export interface ReferenceValue {
  readonly itemId: string;
  readonly unitKey: string;
  readonly value: RatingValue;
  /** Ordered scale positions for ordinal tolerance, when the unit is ordinal. */
  readonly scaleKind: ScaleKind;
}

/** match = equal (nominal), |pos − ref| ≤ tolerance (ordinal), |v − ref| ≤ tolerance (interval) (16 §4.8.5). */
export function matchesReference(given: RatingValue, reference: RatingValue, scale: ScaleKind, toleranceSteps: number): boolean {
  if (scale === 'nominal') return String(given) === String(reference);
  return Math.abs(Number(given) - Number(reference)) <= toleranceSteps;
}

/**
 * Reference-verdict accuracy (16 §4.8.8): unit-level over (rater, unit) pairs with an active reference; project
 * figure with an item-cluster percentile bootstrap; per practitioner a Wilson interval.
 */
export function accuracyFigure(
  observations: readonly Observation[],
  references: readonly ReferenceValue[],
  toleranceSteps: number,
  seed: { runId: string; scopeKey: string; specSha256: string },
  t: MethodThresholds,
  ci: 'bootstrap' | 'wilson',
): FigureRow & { matches: number; scored: number } {
  const refs = new Map(references.map((r) => [`${r.itemId}\u0000${r.unitKey}`, r]));
  const perItem = new Map<string, { successes: number; trials: number }>();
  const raters = new Set<string>();
  let matches = 0;
  let scored = 0;
  for (const o of observations) {
    if (o.raterRole === 'lab_reference') continue;
    const ref = refs.get(`${o.itemId}\u0000${o.unitKey}`);
    if (!ref) continue;
    const hit = matchesReference(o.value, ref.value, ref.scaleKind, toleranceSteps);
    const entry = perItem.get(o.itemId) ?? { successes: 0, trials: 0 };
    entry.trials += 1;
    if (hit) entry.successes += 1;
    perItem.set(o.itemId, entry);
    raters.add(o.raterId ?? 'lab');
    scored += 1;
    if (hit) matches += 1;
  }
  const value = scored === 0 ? null : matches / scored;
  let ciLow: number | null = null;
  let ciHigh: number | null = null;
  let method: CiMethod | 'wilson' = 'none';
  if (value !== null) {
    if (ci === 'wilson') {
      const interval = wilson(matches, scored, t.confidence);
      if (interval) {
        ciLow = interval.low;
        ciHigh = interval.high;
        method = 'wilson';
      }
    } else if (perItem.size >= 2) {
      const stat = new ProportionStatistic([...perItem.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v));
      // 16 §4.8.4: project and field accuracy use the percentile interval.
      const result = bootstrapPercentile(stat, prngFor(seed.runId, seed.scopeKey, seed.specSha256), bootstrapOptions(t));
      if (result.low !== null && result.high !== null) {
        ciLow = result.low;
        ciHigh = result.high;
        method = 'bootstrap_percentile';
      }
    }
  }
  const hasInterval = ciLow !== null && ciHigh !== null;
  return {
    coefficient: 'proportion',
    scaleKind: null,
    value,
    ciLow,
    ciHigh,
    ciMethod: hasInterval ? method : 'none',
    bootstrapReplicates: hasInterval && method !== 'wilson' ? t.replicates : null,
    nUnits: scored,
    nPairableValues: null,
    nRaters: raters.size,
    nItems: perItem.size,
    observedDisagreement: null,
    expectedDisagreement: null,
    prevalenceFlag: false,
    percentAgreement: null,
    ac1: null,
    reportingState: reportingStateFor({ value, nUnits: scored, hasInterval }, t),
    unstable: false,
    describesRatersOnly: raters.size < t.minRatersForGeneralisation,
    matches,
    scored,
  };
}

/** Target status (16 §4.8.10): meets if ci_low ≥ T, below if ci_high < T, otherwise inconclusive. */
export function targetStatus(ciLow: number | null, ciHigh: number | null, target: number | null): TargetStatus {
  if (target === null) return 'not_set';
  if (ciLow === null || ciHigh === null) return 'inconclusive';
  if (ciLow >= target) return 'meets';
  if (ciHigh < target) return 'below';
  return 'inconclusive';
}

/** Target T from the policy (absolute, or a fraction of the ceiling point estimate). */
export function resolveTarget(kind: 'absolute' | 'ceiling_fraction' | null, bps: number | null, ceilingValue: number | null): number | null {
  if (kind === null || bps === null) return null;
  if (kind === 'absolute') return bps / 10000;
  return ceilingValue === null ? null : (bps / 10000) * ceilingValue;
}

/** Ceiling status from the Δ interval (16 §4.9.4). */
export function ceilingStatus(deltaLow: number | null, deltaHigh: number | null): CeilingStatus {
  if (deltaLow === null || deltaHigh === null) return 'no_ceiling';
  if (deltaHigh < 0) return 'below';
  if (deltaLow > 0) return 'above';
  return 'consistent';
}

/** Panel versus ceiling Δ with the joint item bootstrap (16 §4.9.4). */
export function ceilingDelta(
  panel: readonly Observation[],
  ceiling: readonly Observation[],
  scale: ScaleKind,
  seed: { runId: string; scopeKey: string; specSha256: string },
  t: MethodThresholds,
): { delta: number | null; low: number | null; high: number | null } {
  const toItems = (obs: readonly Observation[]) => groupByItem(obs).map((u) => u.filter((x) => x.values.length >= 2)).filter((u) => u.length > 0);
  const p = new AlphaEngine(toItems(panel), scale);
  const c = new AlphaEngine(toItems(ceiling), scale);
  if (p.clusters < 2 || c.clusters < 2) return { delta: null, low: null, high: null };
  return bootstrapDifference(p, c, prngFor(seed.runId, `${seed.scopeKey}delta;`, seed.specSha256), bootstrapOptions(t));
}

/** ISO week (UTC) start and end for an instant. */
export function isoWeekBounds(instantIso: string): { start: string; end: string; label: string } {
  const d = new Date(instantIso);
  const day = (d.getUTCDay() + 6) % 7;
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
  const end = new Date(start.getTime() + 7 * 86400000 - 1);
  const thursday = new Date(start.getTime() + 3 * 86400000);
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { start: start.toISOString(), end: end.toISOString(), label: `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}` };
}
