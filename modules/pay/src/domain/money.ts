/**
 * Integer money rules of 00 §7.1, as pure bigint arithmetic: time × rate rounds half up per line, premiums and
 * percentages are basis points of the base line, never a float.
 */

/** `amount_minor = (rate_minor × seconds + 1800) / 3600` (00 §7.1; mirrored by ck_pay_lines__hourly_amount). */
export function hourlyAmount(rateMinor: bigint, seconds: number | bigint): bigint {
  const s = BigInt(seconds);
  if (rateMinor < 0n || s < 0n) throw new RangeError('rate and seconds are non-negative');
  return (rateMinor * s + 1800n) / 3600n;
}

/** `(base × bps + 5000) / 10000` (17 §4.1 item 3, §4.7 item 2). */
export function bpsOf(base: bigint, bps: number | bigint): bigint {
  const b = BigInt(bps);
  if (base < 0n || b < 0n) throw new RangeError('base and bps are non-negative');
  return (base * b + 5000n) / 10000n;
}

export function maxBig(...values: readonly bigint[]): bigint {
  return values.reduce((a, b) => (b > a ? b : a));
}

export function minBig(...values: readonly bigint[]): bigint {
  return values.reduce((a, b) => (b < a ? b : a));
}

/** Sum of minor amounts. */
export function sumMinor(values: readonly bigint[]): bigint {
  return values.reduce((a, b) => a + b, 0n);
}

/** Minor units as the JSON decimal string of 00 §7.1. */
export function minorString(value: bigint): string {
  if (value < 0n) throw new RangeError('money is non-negative');
  return value.toString();
}

export function moneyJson(amountMinor: bigint, currency: string): { amount_minor: string; currency: string } {
  return { amount_minor: minorString(amountMinor), currency };
}

/** Median of bigint values (lower median for even counts), for the A-17 amount exception rule. */
export function medianMinor(values: readonly bigint[]): bigint | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? null;
}
