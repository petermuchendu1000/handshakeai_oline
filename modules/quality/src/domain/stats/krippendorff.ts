/**
 * Krippendorff's alpha and its companions (16 §4.8.5), pure TypeScript.
 *
 * Definitions follow K. Krippendorff, "Computing Krippendorff's Alpha-Reliability" (University of Pennsylvania,
 * Annenberg School for Communication, Departmental Papers 43, 2011): coincidence matrix o_ck built from pairable
 * units with weight 1/(m_u − 1); D_o = (1/n) Σ o_ck δ²_ck; D_e = (1/(n(n−1))) Σ n_c n_k δ²_ck; α = 1 − D_o/D_e.
 * The worked example on pp. 4–6 of that paper (4 observers, 12 units, values 1–5, missing data) gives nominal α = 0.743,
 * ordinal α = 0.815 and interval α = 0.849; `test/unit/stats.test.ts` reproduces those values, plus the 16 §4.8.14
 * vectors. The ordinal metric uses the cumulative-frequency definition δ²_ck = (Σ_{g=c..k} n_g − (n_c + n_k)/2)².
 *
 * Values are compared by identity: nominal values as strings, ordinal and interval values as numbers. Each item
 * contributes a sparse list of coincidence cells, so the bootstrap can recombine items without recomputing pairs.
 */

export type ScaleKind = 'nominal' | 'ordinal' | 'interval';
export type RatingValue = string | number;

/** One judged unit: its item (the bootstrap resampling unit) and the independent values of distinct raters. */
export interface Unit {
  readonly itemId: string;
  readonly values: readonly RatingValue[];
}

/** One coincidence contribution (c, k, weight). */
export interface Cell {
  readonly c: RatingValue;
  readonly k: RatingValue;
  readonly w: number;
}

export interface CoincidenceSummary {
  /** o_ck keyed by `${c}\u0000${k}`. */
  readonly o: ReadonlyMap<string, number>;
  /** Distinct values in sort order. */
  readonly categories: readonly RatingValue[];
  /** n_c per category (same order). */
  readonly marginals: readonly number[];
  /** n = Σ n_c, the number of pairable values. */
  readonly n: number;
}

export interface AlphaResult {
  /** null when not computable (n < 2 or D_e = 0): never reported as 1 (16 §4.8.5). */
  readonly value: number | null;
  readonly observedDisagreement: number | null;
  readonly expectedDisagreement: number | null;
  readonly nPairableValues: number;
}

const SEP = '\u0000';
const keyOf = (c: RatingValue, k: RatingValue): string => `${typeof c}:${String(c)}${SEP}${typeof k}:${String(k)}`;

export function compareValues(a: RatingValue, b: RatingValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

/** Coincidence contributions of one pairable unit (empty when m_u < 2). */
export function unitCells(values: readonly RatingValue[]): Cell[] {
  const m = values.length;
  if (m < 2) return [];
  const w = 1 / (m - 1);
  const cells: Cell[] = [];
  for (let i = 0; i < m; i += 1) {
    for (let j = 0; j < m; j += 1) {
      if (i !== j) cells.push({ c: values[i] as RatingValue, k: values[j] as RatingValue, w });
    }
  }
  return cells;
}

/** Sums cell contributions (optionally with multiplicities, for bootstrap replicates) into a coincidence summary. */
export function summarise(groups: readonly (readonly Cell[])[], multiplicity?: readonly number[]): CoincidenceSummary {
  const o = new Map<string, number>();
  const marginal = new Map<string, { value: RatingValue; n: number }>();
  groups.forEach((cells, index) => {
    const times = multiplicity ? (multiplicity[index] ?? 0) : 1;
    if (times === 0) return;
    for (const cell of cells) {
      const key = keyOf(cell.c, cell.k);
      o.set(key, (o.get(key) ?? 0) + cell.w * times);
      const mk = `${typeof cell.c}:${String(cell.c)}`;
      const entry = marginal.get(mk);
      if (entry) entry.n += cell.w * times;
      else marginal.set(mk, { value: cell.c, n: cell.w * times });
    }
  });
  const entries = [...marginal.values()].sort((a, b) => compareValues(a.value, b.value));
  const marginals = entries.map((e) => e.n);
  return { o, categories: entries.map((e) => e.value), marginals, n: marginals.reduce((s, x) => s + x, 0) };
}

/** δ²_ck for the scale (ordinal uses the marginals of the summary it is computed on). */
export function distanceMatrix(summary: CoincidenceSummary, scale: ScaleKind): number[][] {
  const { categories, marginals } = summary;
  const size = categories.length;
  const d: number[][] = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  const cumulative: number[] = [];
  let running = 0;
  for (const nc of marginals) {
    running += nc;
    cumulative.push(running);
  }
  for (let i = 0; i < size; i += 1) {
    for (let j = 0; j < size; j += 1) {
      if (i === j) continue;
      let value: number;
      if (scale === 'nominal') value = 1;
      else if (scale === 'interval') {
        const diff = Number(categories[i]) - Number(categories[j]);
        value = diff * diff;
      } else {
        const lo = Math.min(i, j);
        const hi = Math.max(i, j);
        const between = (cumulative[hi] as number) - (lo > 0 ? (cumulative[lo - 1] as number) : 0);
        const half = ((marginals[i] as number) + (marginals[j] as number)) / 2;
        value = (between - half) * (between - half);
      }
      (d[i] as number[])[j] = value;
    }
  }
  return d;
}

/** α from a coincidence summary. */
export function alphaFromSummary(summary: CoincidenceSummary, scale: ScaleKind): AlphaResult {
  const { categories, marginals, n, o } = summary;
  if (n < 2) return { value: null, observedDisagreement: null, expectedDisagreement: null, nPairableValues: round12(n) };
  const d = distanceMatrix(summary, scale);
  let observed = 0;
  let expected = 0;
  for (let i = 0; i < categories.length; i += 1) {
    for (let j = 0; j < categories.length; j += 1) {
      const delta = (d[i] as number[])[j] as number;
      if (delta === 0) continue;
      observed += (o.get(keyOf(categories[i] as RatingValue, categories[j] as RatingValue)) ?? 0) * delta;
      expected += (marginals[i] as number) * (marginals[j] as number) * delta;
    }
  }
  const dO = observed / n;
  const dE = expected / (n * (n - 1));
  if (!(dE > 1e-15)) return { value: null, observedDisagreement: dO, expectedDisagreement: dE, nPairableValues: round12(n) };
  return { value: 1 - dO / dE, observedDisagreement: dO, expectedDisagreement: dE, nPairableValues: round12(n) };
}

/** Krippendorff's α over units (unpairable units are ignored). */
export function krippendorffAlpha(units: readonly Unit[], scale: ScaleKind): AlphaResult {
  return alphaFromSummary(summarise(units.map((u) => unitCells(u.values))), scale);
}

/**
 * Pairwise percent agreement P_o = Σ_u Σ_c n_uc(n_uc − 1) / Σ_u m_u(m_u − 1) over pairable units (16 §4.8.5).
 * Null when no unit is pairable.
 */
export function percentAgreement(units: readonly Unit[]): number | null {
  let agree = 0;
  let pairs = 0;
  for (const unit of units) {
    const m = unit.values.length;
    if (m < 2) continue;
    pairs += m * (m - 1);
    for (const count of counts(unit.values).values()) agree += count * (count - 1);
  }
  return pairs === 0 ? null : agree / pairs;
}

/**
 * Gwet's AC1 for nominal units (Gwet, "Computing inter-rater reliability and its variance in the presence of high
 * agreement", Br. J. Math. Stat. Psychol. 61, 2008): π_c = (1/U) Σ_u n_uc/m_u over pairable units;
 * P_e = (1/(K − 1)) Σ π_c(1 − π_c); AC1 = (P_o − P_e)/(1 − P_e). Also returns max π_c for the prevalence flag.
 */
export function gwetAc1(units: readonly Unit[], categoryCount?: number): { value: number | null; maxPrevalence: number | null } {
  const pairable = units.filter((u) => u.values.length >= 2);
  if (pairable.length === 0) return { value: null, maxPrevalence: null };
  const pi = new Map<string, number>();
  for (const unit of pairable) {
    const m = unit.values.length;
    for (const [value, count] of counts(unit.values)) pi.set(value, (pi.get(value) ?? 0) + count / m);
  }
  for (const [k, v] of pi) pi.set(k, v / pairable.length);
  const k = Math.max(categoryCount ?? 0, pi.size);
  const po = percentAgreement(pairable) as number;
  const maxPrevalence = Math.max(...pi.values());
  if (k < 2) return { value: null, maxPrevalence };
  let sum = 0;
  for (const p of pi.values()) sum += p * (1 - p);
  const pe = sum / (k - 1);
  if (pe >= 1) return { value: null, maxPrevalence };
  return { value: (po - pe) / (1 - pe), maxPrevalence };
}

/**
 * Fleiss' κ for complete nominal designs: every unit rated by exactly m raters (J. L. Fleiss, "Measuring nominal
 * scale agreement among many raters", Psychological Bulletin 76(5), 1971). Null when the design is not complete.
 */
export function fleissKappa(units: readonly Unit[]): number | null {
  if (units.length === 0) return null;
  const m = units[0]?.values.length ?? 0;
  if (m < 2 || units.some((u) => u.values.length !== m)) return null;
  const n = units.length;
  let pBar = 0;
  const totals = new Map<string, number>();
  for (const unit of units) {
    let s = 0;
    for (const [value, count] of counts(unit.values)) {
      s += count * (count - 1);
      totals.set(value, (totals.get(value) ?? 0) + count);
    }
    pBar += s / (m * (m - 1));
  }
  pBar /= n;
  let pe = 0;
  for (const total of totals.values()) {
    const p = total / (n * m);
    pe += p * p;
  }
  if (pe >= 1) return null;
  return (pBar - pe) / (1 - pe);
}

/**
 * Cohen's weighted κ with quadratic weights for two fixed raters on K ordered positions (16 §4.8.5):
 * κ_w = 1 − Σ w_ij o_ij / Σ w_ij e_ij, w_ij = (i − j)²/(K − 1)². Pairs are (rater A position, rater B position).
 */
export function cohenWeightedKappa(pairs: readonly (readonly [number, number])[], positions: number): number | null {
  if (pairs.length === 0 || positions < 2) return null;
  const n = pairs.length;
  const rowTotals = new Array<number>(positions).fill(0);
  const colTotals = new Array<number>(positions).fill(0);
  let observed = 0;
  for (const [a, b] of pairs) {
    if (a < 0 || b < 0 || a >= positions || b >= positions) throw new RangeError('position out of range');
    rowTotals[a] = (rowTotals[a] as number) + 1;
    colTotals[b] = (colTotals[b] as number) + 1;
    observed += ((a - b) * (a - b)) / ((positions - 1) * (positions - 1));
  }
  let expected = 0;
  for (let i = 0; i < positions; i += 1) {
    for (let j = 0; j < positions; j += 1) {
      expected += (((rowTotals[i] as number) * (colTotals[j] as number)) / n) * (((i - j) * (i - j)) / ((positions - 1) * (positions - 1)));
    }
  }
  if (expected === 0) return null;
  return 1 - observed / expected;
}

function counts(values: readonly RatingValue[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const v of values) {
    const key = `${typeof v}:${String(v)}`;
    out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}

function round12(x: number): number {
  return Math.round(x * 1e9) / 1e9;
}
