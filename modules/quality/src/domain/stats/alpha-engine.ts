/**
 * A fast α evaluator for the item-cluster bootstrap (16 §4.8.6): every item's coincidence cells are pre-indexed
 * against one global category list, so a replicate is a weighted sum into a K×K matrix (O(cells + K²)) and the
 * jackknife subtracts one item from the full matrix. Numerically identical to `krippendorffAlpha` on the same
 * multiset of units (tested).
 */
import type { ClusterStatistic } from './bootstrap';
import { compareValues, unitCells, type RatingValue, type ScaleKind, type Unit } from './krippendorff';

interface IndexedCells {
  readonly c: Int32Array;
  readonly k: Int32Array;
  readonly w: Float64Array;
}

export class AlphaEngine implements ClusterStatistic {
  readonly clusters: number;
  readonly categories: readonly RatingValue[];
  readonly #items: IndexedCells[];
  readonly #scale: ScaleKind;
  readonly #size: number;
  readonly #full: Float64Array;

  /** `items` groups the units of one item; unpairable units contribute nothing. */
  constructor(items: readonly (readonly Unit[])[], scale: ScaleKind) {
    this.#scale = scale;
    const seen = new Map<string, RatingValue>();
    const cellsPerItem = items.map((units) => units.flatMap((u) => unitCells(u.values)));
    for (const cells of cellsPerItem) for (const cell of cells) seen.set(`${typeof cell.c}:${String(cell.c)}`, cell.c);
    this.categories = [...seen.values()].sort(compareValues);
    const index = new Map<string, number>(this.categories.map((v, i) => [`${typeof v}:${String(v)}`, i]));
    this.#size = this.categories.length;
    this.#items = cellsPerItem.map((cells) => ({
      c: Int32Array.from(cells.map((x) => index.get(`${typeof x.c}:${String(x.c)}`) as number)),
      k: Int32Array.from(cells.map((x) => index.get(`${typeof x.k}:${String(x.k)}`) as number)),
      w: Float64Array.from(cells.map((x) => x.w)),
    }));
    this.clusters = this.#items.length;
    this.#full = new Float64Array(this.#size * this.#size);
    this.#items.forEach((item) => this.#add(this.#full, item, 1));
  }

  #add(matrix: Float64Array, item: IndexedCells, times: number): void {
    for (let i = 0; i < item.c.length; i += 1) {
      const at = (item.c[i] as number) * this.#size + (item.k[i] as number);
      matrix[at] = (matrix[at] as number) + (item.w[i] as number) * times;
    }
  }

  evaluate(multiplicity: Int32Array): number | null {
    const matrix = new Float64Array(this.#size * this.#size);
    for (let g = 0; g < this.#items.length; g += 1) {
      const times = multiplicity[g] as number;
      if (times !== 0) this.#add(matrix, this.#items[g] as IndexedCells, times);
    }
    return this.alphaOf(matrix).value;
  }

  evaluateWithout(g: number): number | null {
    const matrix = Float64Array.from(this.#full);
    this.#add(matrix, this.#items[g] as IndexedCells, -1);
    return this.alphaOf(matrix).value;
  }

  /** α, D_o, D_e and n of the full sample. */
  full(): { value: number | null; observed: number | null; expected: number | null; n: number } {
    return this.alphaOf(this.#full);
  }

  alphaOf(matrix: Float64Array): { value: number | null; observed: number | null; expected: number | null; n: number } {
    const size = this.#size;
    const marginals = new Float64Array(size);
    let n = 0;
    for (let i = 0; i < size; i += 1) {
      let row = 0;
      for (let j = 0; j < size; j += 1) row += matrix[i * size + j] as number;
      // Guard tiny negative drift from the jackknife subtraction.
      marginals[i] = Math.abs(row) < 1e-12 ? 0 : row;
      n += marginals[i] as number;
    }
    if (n < 2 - 1e-9) return { value: null, observed: null, expected: null, n };
    const cumulative = new Float64Array(size);
    let running = 0;
    for (let i = 0; i < size; i += 1) {
      running += marginals[i] as number;
      cumulative[i] = running;
    }
    let observed = 0;
    let expected = 0;
    for (let i = 0; i < size; i += 1) {
      for (let j = 0; j < size; j += 1) {
        if (i === j) continue;
        const delta = this.#delta(i, j, marginals, cumulative);
        if (delta === 0) continue;
        observed += (matrix[i * size + j] as number) * delta;
        expected += (marginals[i] as number) * (marginals[j] as number) * delta;
      }
    }
    const dO = observed / n;
    const dE = expected / (n * (n - 1));
    if (!(dE > 1e-15)) return { value: null, observed: dO, expected: dE, n };
    return { value: 1 - dO / dE, observed: dO, expected: dE, n };
  }

  #delta(i: number, j: number, marginals: Float64Array, cumulative: Float64Array): number {
    if (this.#scale === 'nominal') return 1;
    if (this.#scale === 'interval') {
      const d = Number(this.categories[i]) - Number(this.categories[j]);
      return d * d;
    }
    // Ordinal: categories with zero frequency in this replicate do not count (cumulative frequency metric).
    if ((marginals[i] as number) === 0 && (marginals[j] as number) === 0) return 0;
    const lo = Math.min(i, j);
    const hi = Math.max(i, j);
    const between = (cumulative[hi] as number) - (lo > 0 ? (cumulative[lo - 1] as number) : 0);
    const half = ((marginals[i] as number) + (marginals[j] as number)) / 2;
    return (between - half) * (between - half);
  }
}

/** Proportion statistic over item clusters: Σ successes / Σ trials (accuracy, outcome rates). */
export class ProportionStatistic implements ClusterStatistic {
  readonly clusters: number;
  readonly #successes: Float64Array;
  readonly #trials: Float64Array;

  constructor(perItem: readonly { readonly successes: number; readonly trials: number }[]) {
    this.clusters = perItem.length;
    this.#successes = Float64Array.from(perItem.map((p) => p.successes));
    this.#trials = Float64Array.from(perItem.map((p) => p.trials));
  }

  evaluate(multiplicity: Int32Array): number | null {
    let s = 0;
    let t = 0;
    for (let g = 0; g < this.clusters; g += 1) {
      const times = multiplicity[g] as number;
      s += (this.#successes[g] as number) * times;
      t += (this.#trials[g] as number) * times;
    }
    return t === 0 ? null : s / t;
  }
}

/** Pairwise disagreement 1 − P_o over item clusters (observed_agreement, L-10 disagreement map). */
export class DisagreementStatistic implements ClusterStatistic {
  readonly clusters: number;
  readonly #agree: Float64Array;
  readonly #pairs: Float64Array;

  constructor(items: readonly (readonly Unit[])[]) {
    this.clusters = items.length;
    this.#agree = new Float64Array(items.length);
    this.#pairs = new Float64Array(items.length);
    items.forEach((units, g) => {
      for (const unit of units) {
        const m = unit.values.length;
        if (m < 2) continue;
        this.#pairs[g] = (this.#pairs[g] as number) + m * (m - 1);
        const counts = new Map<string, number>();
        for (const v of unit.values) counts.set(`${typeof v}:${String(v)}`, (counts.get(`${typeof v}:${String(v)}`) ?? 0) + 1);
        for (const n of counts.values()) this.#agree[g] = (this.#agree[g] as number) + n * (n - 1);
      }
    });
  }

  evaluate(multiplicity: Int32Array): number | null {
    let a = 0;
    let p = 0;
    for (let g = 0; g < this.clusters; g += 1) {
      const times = multiplicity[g] as number;
      a += (this.#agree[g] as number) * times;
      p += (this.#pairs[g] as number) * times;
    }
    return p === 0 ? null : 1 - a / p;
  }
}
