/**
 * FX for matching and the offer composer (14 §4.5.3 G8, §4.6). 17 `GetReferenceFxRate` answers `rate` as a **decimal
 * string** — units of quote per one unit of base, e.g. `"1.1823"` — deliberately not a number and not parts per
 * million, so no consumer loses precision (00 §7.3, 17 §5.2). Staffing compares money in parts per million with
 * integer arithmetic (`belowPrivateMinimum`), so the string is converted here, exactly: no `Number(rate) * 1e6`,
 * which is the float round-trip the string exists to prevent.
 */

/** Parts per million, the unit `belowPrivateMinimum` multiplies by. */
export const PPM = 1_000_000;

/**
 * `"1.1823"` ⇒ `1182300`. Half-up at the 7th decimal place; `null` for anything that is not a non-negative decimal,
 * for zero, and for a magnitude that would not survive as an exact integer. A `null` here means "no usable rate",
 * which G8 treats as below the private minimum (fail closed) rather than converting on a guess.
 */
export function decimalToPpm(rate: string): number | null {
  const m = /^(\d{1,12})(?:\.(\d+))?$/.exec(rate.trim());
  if (m === null) return null;
  const digits = m[2] ?? '';
  const ppm = Number(m[1]) * PPM + Number(digits.padEnd(6, '0').slice(0, 6));
  const next = digits.charCodeAt(6);
  const rounded = next >= 53 /* '5' */ && next <= 57 /* '9' */ ? ppm + 1 : ppm;
  return Number.isSafeInteger(rounded) && rounded > 0 ? rounded : null;
}
