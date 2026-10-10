/**
 * Pure formatting helpers. Money is integer minor units (00 §7.1): never floats.
 * Dates are written out ("8 Oct 2026"); durations as minutes/hours; estimates as ranges.
 */

export type CurrencyCode = string;

/** Minor-unit digits of an ISO 4217 currency as Intl knows it (USD 2, JPY 0, KWD 3). */
export function currencyDigits(currency: CurrencyCode): number {
  if (!/^[A-Z]{3}$/.test(currency)) throw new RangeError(`Invalid ISO 4217 code: ${currency}`);
  return (
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  );
}

/** Parses a minor-unit amount given as bigint or a decimal integer string (API form "12345"). */
export function parseMinor(amountMinor: bigint | string): bigint {
  if (typeof amountMinor === 'bigint') return amountMinor;
  if (!/^-?\d+$/.test(amountMinor))
    throw new RangeError(`Amount in minor units must be an integer string: ${amountMinor}`);
  return BigInt(amountMinor);
}

/** Exact decimal string for a minor-unit amount, e.g. (123456n, 2) → "1234.56". */
export function minorToDecimalString(amountMinor: bigint, digits: number): string {
  const negative = amountMinor < 0n;
  const abs = negative ? -amountMinor : amountMinor;
  if (digits === 0) return `${negative ? '-' : ''}${abs.toString()}`;
  const s = abs.toString().padStart(digits + 1, '0');
  return `${negative ? '-' : ''}${s.slice(0, -digits)}.${s.slice(-digits)}`;
}

type StringNumeric = `${number}`;

export function formatMoney(
  amountMinor: bigint | string,
  currency: CurrencyCode,
  options: { locale?: string; currencyDisplay?: 'symbol' | 'narrowSymbol' | 'code' } = {},
): string {
  const minor = parseMinor(amountMinor);
  if (minor < 0n) {
    // 00 §7.1: amounts are non-negative; direction is the line type.
    throw new RangeError('Money amounts are non-negative; express direction through the line type');
  }
  const digits = currencyDigits(currency);
  const nf = new Intl.NumberFormat(options.locale ?? 'en-GB', {
    style: 'currency',
    currency,
    currencyDisplay: options.currencyDisplay ?? 'symbol',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  // Intl.NumberFormat formats decimal strings exactly (no float conversion).
  return nf.format(minorToDecimalString(minor, digits) as StringNumeric as unknown as number);
}

export function formatCount(value: bigint | string | number, locale = 'en-GB'): string {
  const v = typeof value === 'string' ? (value as StringNumeric as unknown as number) : value;
  return new Intl.NumberFormat(locale).format(v);
}

/** Basis points → percent text, e.g. "9420" → "94.2%". */
export function formatBps(bps: string | number, locale = 'en-GB'): string {
  const n = typeof bps === 'number' ? BigInt(Math.trunc(bps)) : parseMinor(bps);
  const dec = minorToDecimalString(n, 2);
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'percent',
    maximumFractionDigits: 1,
  }).format(dec as StringNumeric as unknown as number);
}

/** Seconds → "14 min" / "1 h 05 min". */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0)
    throw new RangeError('Duration must be a non-negative number of seconds');
  const totalMin = Math.round(seconds / 60);
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')} min`;
}

/** Estimate range in minutes, never a single number (P5): "12–18 min". */
export function formatEstimate(minSeconds: number, maxSeconds: number): string {
  const lo = Math.round(minSeconds / 60);
  const hi = Math.round(maxSeconds / 60);
  return lo === hi ? `about ${lo} min` : `${lo}–${hi} min`;
}

/** A zone `Intl` can resolve, or UTC. Kept local so `@pantheons/ui` does not depend on the kernel. */
function safeZone(timeZone: string | undefined): string {
  if (timeZone === undefined) return 'UTC';
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return timeZone;
  } catch {
    return 'UTC';
  }
}

/** "8 Oct 2026" (UTC civil date by default). */
export function formatDate(
  iso: string,
  options: { locale?: string; timeZone?: string; long?: boolean } = {},
): string {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) throw new RangeError(`Invalid date: ${iso}`);
  // `Intl` throws `RangeError: Invalid time zone specified` for a zone it cannot resolve, and this function is
  // called from server-rendered pages — so one stale stored zone used to take out a whole page for one
  // person, with no client error and nothing to reproduce from another account. A date in the wrong zone is a
  // small wrong answer; a page that will not render is a large one. The callers validate at their own
  // boundaries; this is the backstop that keeps a bad value from reaching the reader as a crash.
  const parts = new Intl.DateTimeFormat(options.locale ?? 'en-GB', {
    ...(options.long ? { weekday: 'long', month: 'long' } : { month: 'short' }),
    day: 'numeric',
    year: 'numeric',
    timeZone: safeZone(options.timeZone),
  }).formatToParts(d);
  // "Wednesday 16 October 2026" (00 §7.2): drop the locale's punctuation between parts.
  return parts
    .filter((p) => p.type !== 'literal')
    .map((p) => p.value)
    .join(' ');
}

/** Whole days between two instants (b − a). */
export function daysBetween(aIso: string, bIso: string | Date): number {
  const a = new Date(aIso).getTime();
  const b = (bIso instanceof Date ? bIso : new Date(bIso)).getTime();
  return Math.floor((b - a) / 86_400_000);
}
