/**
 * Statistic vectors (16 §4.8.14) and published worked examples.
 *
 * Krippendorff (2011), "Computing Krippendorff's Alpha-Reliability", Annenberg School for Communication,
 * University of Pennsylvania, Departmental Papers 43, pp. 4–6: 4 observers × 12 units with missing values give
 * nominal α = 0.743, ordinal α = 0.815, interval α = 0.849 (rounded to three places in the paper).
 * Fleiss (1971) style complete design: the example of Wikipedia "Fleiss' kappa" (10 subjects, 14 raters,
 * 5 categories), κ = 0.210, reproduces Fleiss (1971), Psychological Bulletin 76(5).
 */
import { describe, expect, test } from 'vitest';
import { AlphaEngine } from '../../src/domain/stats/alpha-engine';
import { bootstrapBca } from '../../src/domain/stats/bootstrap';
import { cohenWeightedKappa, fleissKappa, gwetAc1, krippendorffAlpha, percentAgreement, type Unit } from '../../src/domain/stats/krippendorff';
import { normalCdf, normalQuantile } from '../../src/domain/stats/normal';
import { mul32, prngFor, Xoshiro128StarStar } from '../../src/domain/stats/prng';
import { detectionProbability, hajek, kishEffectiveN, wilson } from '../../src/domain/stats/proportion';
import { benjaminiHochberg, twoProportionZ } from '../../src/domain/stats/fairness';
import { hmacSha256, sha256Hex, toHex, utf8 } from '../../src/domain/crypto';

const u = (itemId: string, values: (string | number)[]): Unit => ({ itemId, values });

describe('Krippendorff α (16 §4.8.5)', () => {
  test('alpha_nominal_vector: units [a,a],[a,b],[b,b],[a,a,b],[b] → α = 0.200000', () => {
    const r = krippendorffAlpha([u('1', ['a', 'a']), u('2', ['a', 'b']), u('3', ['b', 'b']), u('4', ['a', 'a', 'b']), u('5', ['b'])], 'nominal');
    expect(r.nPairableValues).toBeCloseTo(9, 9);
    expect(r.observedDisagreement).toBeCloseTo(0.444444, 6);
    expect(r.expectedDisagreement).toBeCloseTo(0.555556, 6);
    expect(r.value).toBeCloseTo(0.2, 6);
  });
  const ord = [u('1', [0, 0]), u('2', [0, 1]), u('3', [3, 3]), u('4', [5, 3]), u('5', [1, 1, 3]), u('6', [5, 5])];
  test('alpha_ordinal_vector: categories 0<1<3<5 → n = 13, D_o = 5.153846, D_e = 28.5, α = 0.819163', () => {
    const r = krippendorffAlpha(ord, 'ordinal');
    expect(r.nPairableValues).toBeCloseTo(13, 9);
    expect(r.observedDisagreement).toBeCloseTo(5.153846, 6);
    expect(r.expectedDisagreement).toBeCloseTo(28.5, 6);
    expect(r.value).toBeCloseTo(0.819163, 6);
  });
  test('alpha_interval_vector: D_o = 1.384615, D_e = 7.461538, α = 0.814433', () => {
    const r = krippendorffAlpha(ord, 'interval');
    expect(r.observedDisagreement).toBeCloseTo(1.384615, 6);
    expect(r.expectedDisagreement).toBeCloseTo(7.461538, 6);
    expect(r.value).toBeCloseTo(0.814433, 6);
  });
  test('alpha_no_variation: [a,a],[a,a] → not computable, never 1', () => {
    expect(krippendorffAlpha([u('1', ['a', 'a']), u('2', ['a', 'a'])], 'nominal').value).toBeNull();
  });
  test('Krippendorff (2011) worked example: nominal 0.743, ordinal 0.815, interval 0.849', () => {
    const A = [1, 2, 3, 3, 2, 1, 4, 1, 2, null, null, null];
    const B = [1, 2, 3, 3, 2, 2, 4, 1, 2, 5, null, 3];
    const C = [null, 3, 3, 3, 2, 3, 4, 2, 2, 5, 1, null];
    const D = [1, 2, 3, 3, 2, 4, 4, 1, 2, 5, 1, null];
    const units = A.map((_, i) => u(String(i), [A[i], B[i], C[i], D[i]].filter((x): x is number => x !== null && x !== undefined)));
    expect(krippendorffAlpha(units, 'nominal').value).toBeCloseTo(0.743, 3);
    expect(krippendorffAlpha(units, 'ordinal').value).toBeCloseTo(0.815, 3);
    expect(krippendorffAlpha(units, 'interval').value).toBeCloseTo(0.849, 3);
    expect(new AlphaEngine(units.map((x) => [x]), 'ordinal').full().value).toBeCloseTo(krippendorffAlpha(units, 'ordinal').value as number, 12);
  });
});

describe('companion coefficients', () => {
  test('Fleiss κ on the 10 × 14 × 5 example is 0.210', () => {
    const rows = [
      [0, 0, 0, 0, 14], [0, 2, 6, 4, 2], [0, 0, 3, 5, 6], [0, 3, 9, 2, 0], [2, 2, 8, 1, 1],
      [7, 7, 0, 0, 0], [3, 2, 6, 3, 0], [2, 5, 3, 2, 2], [6, 5, 2, 1, 0], [0, 2, 2, 3, 7],
    ];
    const units = rows.map((r, i) => u(String(i), r.flatMap((count, cat) => new Array(count).fill(`c${cat}`))));
    expect(fleissKappa(units)).toBeCloseTo(0.21, 3);
  });
  test('percent agreement and AC1 on perfect agreement', () => {
    const units = [u('1', ['a', 'a']), u('2', ['b', 'b'])];
    expect(percentAgreement(units)).toBe(1);
    expect(gwetAc1(units).value).toBe(1);
  });
  test('Cohen weighted κ is 1 on identical ratings and 0-ish on independent marginals', () => {
    expect(cohenWeightedKappa([[0, 0], [1, 1], [2, 2]], 3)).toBe(1);
    expect(cohenWeightedKappa([[0, 0], [0, 2], [2, 0], [2, 2]], 3)).toBeCloseTo(0, 9);
  });
});

describe('proportions (16 §4.8.14)', () => {
  test('wilson_8_of_10 → [0.4902, 0.9433]', () => {
    const w = wilson(8, 10);
    expect(w?.low).toBeCloseTo(0.4902, 4);
    expect(w?.high).toBeCloseTo(0.9433, 4);
  });
  test('wilson_33_of_34 → [0.8508, 0.9948]', () => {
    const w = wilson(33, 34);
    expect(w?.low).toBeCloseTo(0.8508, 4);
    expect(w?.high).toBeCloseTo(0.9948, 4);
  });
  test('kish_neff: 40 at π = 0.2 and 10 at π = 1 → 43.66', () => {
    expect(kishEffectiveN([...new Array(40).fill(0.2), ...new Array(10).fill(1)])).toBeCloseTo(43.66, 2);
  });
  test('detection_probability: r = 0.3, p = 0.05, N = 168 → 0.9211', () => {
    expect(detectionProbability(0.3, 0.05, 168)).toBeCloseTo(0.9211, 4);
  });
  test('Hájek weights reviewed outcomes by 1/π', () => {
    expect(hajek([{ pi: 0.5, y: 1 }, { pi: 1, y: 0 }])).toBeCloseTo(2 / 3, 12);
  });
});

describe('normal, PRNG and crypto', () => {
  test('Φ⁻¹(0.975) = 1.959964 and Φ(1.959964) = 0.975', () => {
    expect(normalQuantile(0.975)).toBeCloseTo(1.959964, 6);
    expect(normalCdf(1.959964)).toBeCloseTo(0.975, 6);
    expect(normalCdf(-3)).toBeCloseTo(0.0013499, 6);
    expect(normalQuantile(1e-10)).toBeCloseTo(-6.361341, 5);
  });
  test('mul32 is the exact 64-bit product', () => {
    const { hi, lo } = mul32(0xffffffff, 0xffffffff);
    expect((BigInt(hi) << 32n) + BigInt(lo)).toBe(0xffffffffn * 0xffffffffn);
  });
  test('xoshiro128** first outputs for state (1, 2, 3, 4) match the reference implementation', () => {
    const r = new Xoshiro128StarStar([1, 2, 3, 4]);
    // Reference C code (prng.di.unimi.it/xoshiro128starstar.c) with s = {1, 2, 3, 4}.
    expect([r.nextUint32(), r.nextUint32(), r.nextUint32()]).toEqual([11520, 0, 5927040]);
  });
  test('SHA-256 and HMAC-SHA256 match FIPS 180-4 and RFC 4231 vectors', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    const key = new Uint8Array(20).fill(0x0b);
    expect(toHex(hmacSha256(key, utf8('Hi There')))).toBe('b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7');
  });
  test('bootstrap_reproducible: same run, scope and spec give identical CI bounds', () => {
    const items = Array.from({ length: 40 }, (_, i) => [u(String(i), [i % 3, (i * 7) % 3, i % 2])]);
    const run = () => bootstrapBca(new AlphaEngine(items, 'nominal'), prngFor('run-1', 'project=p;', 'f'.repeat(64)), { replicates: 500, confidence: 0.95, degenerateMaxShare: 0.01 });
    const a = run();
    const b = run();
    expect(a.low).toBe(b.low);
    expect(a.high).toBe(b.high);
    expect(a.method === 'bootstrap_bca' || a.method === 'bootstrap_percentile').toBe(true);
  });
});

describe('fairness', () => {
  test('two-proportion z and BH monotone q-values', () => {
    expect(twoProportionZ(10, 100, 10, 100)?.z).toBe(0);
    const q = benjaminiHochberg([0.01, 0.04, 0.03, 0.5]);
    expect(q[0]).toBeCloseTo(0.04, 9);
    expect(q[3]).toBe(0.5);
  });
});
