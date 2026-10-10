/**
 * Standard normal CDF Φ and quantile Φ⁻¹ for the BCa interval (16 §4.8.6) and the two-proportion z-test (§4.8.15).
 *
 * Φ⁻¹ is Wichura's algorithm AS 241 PPND16 (Applied Statistics 37(3), 1988, 477–484), relative accuracy about 1e-16.
 * Φ uses the complementary error function of W. J. Cody ("Rational Chebyshev approximations for the error function",
 * Math. Comp. 23, 1969), as in R's pnorm, absolute accuracy better than 1e-15 for |x| ≤ 38.
 */
/* eslint-disable no-loss-of-precision -- AS241 and Cody rational-approximation constants are double-precision literals; the inexact representation is the published algorithm. */

function polyval(coefficients: readonly number[], x: number): number {
  let r = 0;
  for (let i = coefficients.length - 1; i >= 0; i -= 1) r = r * x + (coefficients[i] as number);
  return r;
}

/** Φ⁻¹(p) for 0 < p < 1 (AS 241). */
export function normalQuantile(p: number): number {
  if (!(p > 0 && p < 1)) {
    if (p === 0) return Number.NEGATIVE_INFINITY;
    if (p === 1) return Number.POSITIVE_INFINITY;
    return Number.NaN;
  }
  const q = p - 0.5;
  if (Math.abs(q) <= 0.425) {
    const r = 0.180625 - q * q;
    return (
      (q *
        polyval([3.387132872796366608, 133.14166789178437745, 1971.5909503065514427, 13731.693765509461125, 45921.953931549871457, 67265.770927008700853, 33430.575583588128105, 2509.0809287301226727], r)) /
      polyval([1, 42.313330701600911252, 687.1870074920579083, 5394.1960214247511077, 21213.794301586595867, 39307.89580009271061, 28729.085735721942674, 5226.495278852545925], r)
    );
  }
  let r = q < 0 ? p : 1 - p;
  r = Math.sqrt(-Math.log(r));
  let value: number;
  if (r <= 5) {
    r -= 1.6;
    value =
      polyval([1.42343711074968357734, 4.6303378461565452959, 5.7694972214606914055, 3.64784832476320460504, 1.27045825245236838258, 0.24178072517745061177, 0.0227238449892691845833, 7.7454501427834140764e-4], r) /
      polyval([1, 2.05319162663775882187, 1.6763848301838038494, 0.68976733498510000455, 0.14810397642748007459, 0.0151986665636164571966, 5.475938084995344946e-4, 1.05075007164441684324e-9], r);
  } else {
    r -= 5;
    value =
      polyval([6.6579046435011037772, 5.4637849111641143699, 1.7848265399172913358, 0.29656057182850489123, 0.026532189526576123093, 0.0012426609473880784386, 2.71155556874348757815e-5, 2.01033439929228813265e-7], r) /
      polyval([1, 0.59983220655588793769, 0.13692988092273580531, 0.0148753612908506148525, 7.868691311456132591e-4, 1.8463183175100546818e-5, 1.4215117583164458887e-7, 2.04426310338993978564e-15], r);
  }
  return q < 0 ? -value : value;
}

/** erfc(x) by Cody's rational approximations. */
export function erfc(x: number): number {
  const ax = Math.abs(x);
  let result: number;
  if (ax < 0.5) {
    const t = x * x;
    // Cody's erf numerator/denominator for |x| < 0.5.
    const a = [3.16112374387056560e0, 1.13864154151050156e2, 3.77485237685302021e2, 3.20937758913846947e3, 1.85777706184603153e-1];
    const b = [2.36012909523441209e1, 2.44024637934444173e2, 1.28261652607737228e3, 2.84423683343917062e3];
    let xnum = (a[4] as number) * t;
    let xden = t;
    for (let i = 0; i < 3; i += 1) {
      xnum = (xnum + (a[i] as number)) * t;
      xden = (xden + (b[i] as number)) * t;
    }
    const erf = (x * (xnum + (a[3] as number))) / (xden + (b[3] as number));
    return 1 - erf;
  }
  if (ax <= 4) {
    const c = [5.64188496988670089e-1, 8.88314979438837594e0, 6.61191906371416295e1, 2.98635138197400131e2, 8.81952221241769090e2, 1.71204761263407058e3, 2.05107837782607147e3, 1.23033935479799725e3, 2.15311535474403846e-8];
    const d = [1.57449261107098347e1, 1.17693950891312499e2, 5.37181101862009858e2, 1.62138957456669019e3, 3.29079923573345963e3, 4.36261909014324716e3, 3.43936767414372164e3, 1.23033935480374942e3];
    let xnum = (c[8] as number) * ax;
    let xden = ax;
    for (let i = 0; i < 7; i += 1) {
      xnum = (xnum + (c[i] as number)) * ax;
      xden = (xden + (d[i] as number)) * ax;
    }
    result = (xnum + (c[7] as number)) / (xden + (d[7] as number));
    const z = Math.trunc(ax * 16) / 16;
    const del = (ax - z) * (ax + z);
    result = Math.exp(-z * z) * Math.exp(-del) * result;
  } else {
    const p = [3.05326634961232344e-1, 3.60344899949804439e-1, 1.25781726111229246e-1, 1.60837851487422766e-2, 6.58749161529837803e-4, 1.63153871373020978e-2];
    const q = [2.56852019228982242e0, 1.87295284992346725e0, 5.27905102951428412e-1, 6.05183413124413191e-2, 2.33520497626869185e-3];
    const z = 1 / (ax * ax);
    let xnum = (p[5] as number) * z;
    let xden = z;
    for (let i = 0; i < 4; i += 1) {
      xnum = (xnum + (p[i] as number)) * z;
      xden = (xden + (q[i] as number)) * z;
    }
    result = (z * (xnum + (p[4] as number))) / (xden + (q[4] as number));
    result = (1 / Math.sqrt(Math.PI) - result) / ax;
    const zz = Math.trunc(ax * 16) / 16;
    const del = (ax - zz) * (ax + zz);
    result = Math.exp(-zz * zz) * Math.exp(-del) * result;
  }
  return x < 0 ? 2 - result : result;
}

/** Φ(x) = erfc(−x/√2)/2. */
export function normalCdf(x: number): number {
  if (Number.isNaN(x)) return Number.NaN;
  if (x === Number.POSITIVE_INFINITY) return 1;
  if (x === Number.NEGATIVE_INFINITY) return 0;
  return 0.5 * erfc(-x / Math.SQRT2);
}

/** z for a two-sided interval at the given confidence (0.95 → 1.959964). */
export function zForConfidence(confidence: number): number {
  return normalQuantile(1 - (1 - confidence) / 2);
}
