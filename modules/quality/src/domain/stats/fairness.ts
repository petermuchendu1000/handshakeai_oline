/**
 * Review fairness across cohorts (16 §4.8.15): two-proportion z-test of each cohort's random-stratum rework rate
 * against the rest, p-values adjusted with Benjamini–Hochberg (Y. Benjamini and Y. Hochberg, "Controlling the false
 * discovery rate", JRSS B 57(1), 1995). Cohorts with fewer than `minN` reviewed submissions are skipped.
 */
import { normalCdf } from './normal';

export interface CohortCounts {
  readonly cohortKey: string;
  readonly reworked: number;
  readonly reviewed: number;
}

export interface CohortTest {
  readonly cohortKey: string;
  readonly n: number;
  readonly rate: number;
  readonly restRate: number;
  readonly difference: number;
  readonly z: number;
  readonly pValue: number;
  readonly qValue: number;
  readonly flagged: boolean;
}

/** Two-sided p-value of the pooled two-proportion z-test; null when undefined (no variation). */
export function twoProportionZ(x1: number, n1: number, x2: number, n2: number): { z: number; p: number } | null {
  if (n1 <= 0 || n2 <= 0) return null;
  const p1 = x1 / n1;
  const p2 = x2 / n2;
  const pooled = (x1 + x2) / (n1 + n2);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
  if (se === 0) return null;
  const z = (p1 - p2) / se;
  return { z, p: 2 * (1 - normalCdf(Math.abs(z))) };
}

/** BH adjusted q-values (step-up, monotone), in the input order. */
export function benjaminiHochberg(pValues: readonly number[]): number[] {
  const m = pValues.length;
  const order = pValues.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  const q = new Array<number>(m).fill(1);
  let running = 1;
  for (let rank = m; rank >= 1; rank -= 1) {
    const entry = order[rank - 1] as { p: number; i: number };
    running = Math.min(running, (entry.p * m) / rank);
    q[entry.i] = Math.min(1, running);
  }
  return q;
}

export function cohortFairness(cohorts: readonly CohortCounts[], fdrQ: number, minN: number): CohortTest[] {
  const totalX = cohorts.reduce((s, c) => s + c.reworked, 0);
  const totalN = cohorts.reduce((s, c) => s + c.reviewed, 0);
  const tested: Omit<CohortTest, 'qValue' | 'flagged'>[] = [];
  for (const c of cohorts) {
    if (c.reviewed < minN) continue;
    const restX = totalX - c.reworked;
    const restN = totalN - c.reviewed;
    const test = twoProportionZ(c.reworked, c.reviewed, restX, restN);
    if (!test) continue;
    const rate = c.reworked / c.reviewed;
    const restRate = restN > 0 ? restX / restN : 0;
    tested.push({ cohortKey: c.cohortKey, n: c.reviewed, rate, restRate, difference: rate - restRate, z: test.z, pValue: test.p });
  }
  const q = benjaminiHochberg(tested.map((t) => t.pValue));
  return tested.map((t, i) => ({ ...t, qValue: q[i] as number, flagged: (q[i] as number) <= fdrQ }));
}
