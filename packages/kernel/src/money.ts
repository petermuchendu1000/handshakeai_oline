/**
 * Money (00 §7.1): integer minor units in a bigint plus an ISO 4217 currency. Never a float.
 * Amounts are non-negative; direction is the line type, never the sign.
 */
import { z } from 'zod';

declare const currencyBrand: unique symbol;
export type CurrencyCode = string & { readonly [currencyBrand]: true };

export const CURRENCY_PATTERN = /^[A-Z]{3}$/;

export function currencyCode(value: string): CurrencyCode {
  if (!CURRENCY_PATTERN.test(value)) throw new RangeError(`Not an ISO 4217 code: ${value}`);
  return value as CurrencyCode;
}

export function isCurrencyCode(value: string): value is CurrencyCode {
  return CURRENCY_PATTERN.test(value);
}

export interface Money {
  readonly amountMinor: bigint;
  readonly currency: CurrencyCode;
}

export class MoneyError extends RangeError {
  override readonly name = 'MoneyError';
}

function assertAmount(amountMinor: bigint): void {
  if (amountMinor < 0n) throw new MoneyError('Money amounts are non-negative (00 §7.1); use a debit line type');
}

/** Builds Money from a bigint or a safe integer number of minor units. */
export function money(amountMinor: bigint | number, currency: string): Money {
  let amount: bigint;
  if (typeof amountMinor === 'number') {
    if (!Number.isSafeInteger(amountMinor)) throw new MoneyError('Minor units must be a safe integer, never a fraction');
    amount = BigInt(amountMinor);
  } else {
    amount = amountMinor;
  }
  assertAmount(amount);
  return { amountMinor: amount, currency: currencyCode(currency) };
}

export function zero(currency: string): Money {
  return money(0n, currency);
}

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) throw new MoneyError(`Currency mismatch: ${a.currency} and ${b.currency}`);
}

export function add(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return { amountMinor: a.amountMinor + b.amountMinor, currency: a.currency };
}

/** a − b; throws when the result would be negative (record a separate line type instead). */
export function subtract(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  const amount = a.amountMinor - b.amountMinor;
  assertAmount(amount);
  return { amountMinor: amount, currency: a.currency };
}

/** Sum of a list in one currency; the empty sum is zero in `currency`. */
export function sum(items: readonly Money[], currency: string): Money {
  const code = currencyCode(currency);
  let total = 0n;
  for (const item of items) {
    if (item.currency !== code) throw new MoneyError(`Currency mismatch: ${item.currency} in a ${code} sum`);
    total += item.amountMinor;
  }
  return { amountMinor: total, currency: code };
}

export function compare(a: Money, b: Money): -1 | 0 | 1 {
  assertSameCurrency(a, b);
  return a.amountMinor < b.amountMinor ? -1 : a.amountMinor > b.amountMinor ? 1 : 0;
}

export function equals(a: Money, b: Money): boolean {
  return a.currency === b.currency && a.amountMinor === b.amountMinor;
}

export function isZero(m: Money): boolean {
  return m.amountMinor === 0n;
}

/** Integer division of a non-negative numerator, rounding half up. */
export function divideRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new MoneyError('Denominator must be positive');
  if (numerator < 0n) throw new MoneyError('Numerator must be non-negative');
  return (numerator + denominator / 2n) / denominator;
}

/**
 * Time × rate (00 §7.1): `amount_minor = (rate_minor × seconds + 1800) / 3600`, integer arithmetic,
 * round half up, non-negative inputs. Computed per line, never on aggregates.
 */
export function amountForSeconds(rateMinorPerHour: bigint, seconds: bigint | number): bigint {
  const s = typeof seconds === 'number' ? BigInt(seconds) : seconds;
  if (rateMinorPerHour < 0n || s < 0n) throw new MoneyError('Rate and seconds are non-negative');
  return (rateMinorPerHour * s + 1800n) / 3600n;
}

/** Hourly rate × seconds as Money in the rate's currency. */
export function priceSeconds(rate: Money, seconds: bigint | number): Money {
  return { amountMinor: amountForSeconds(rate.amountMinor, seconds), currency: rate.currency };
}

/** Basis points of an amount (premiums as bps of the base line, 00 §7.1), rounding half up. */
export function applyBps(base: Money, bps: number): Money {
  if (!Number.isSafeInteger(bps) || bps < 0) throw new MoneyError('Basis points are a non-negative integer');
  return { amountMinor: divideRoundHalfUp(base.amountMinor * BigInt(bps), 10_000n), currency: base.currency };
}

/** Rate × whole units (brief, item, review, module). */
export function multiplyUnits(rate: Money, units: number): Money {
  if (!Number.isSafeInteger(units) || units < 0) throw new MoneyError('Units are a non-negative integer');
  return { amountMinor: rate.amountMinor * BigInt(units), currency: rate.currency };
}

// ---- JSON form: {"amount_minor": "12345", "currency": "USD"} (00 §7.1) --------------------------

export interface MoneyJson {
  amount_minor: string;
  currency: string;
}

export const currencyCodeSchema = z.string().regex(CURRENCY_PATTERN, 'Expected an ISO 4217 code');

/** JSON money as it appears in events and the lab API. */
export const moneyJsonSchema = z.object({
  amount_minor: z.string().regex(/^(0|[1-9][0-9]*)$/, 'amount_minor is a non-negative integer string'),
  currency: currencyCodeSchema,
});

export function toMoneyJson(m: Money): MoneyJson {
  return { amount_minor: m.amountMinor.toString(10), currency: m.currency };
}

export function fromMoneyJson(json: MoneyJson): Money {
  const parsed = moneyJsonSchema.parse(json);
  return money(BigInt(parsed.amount_minor), parsed.currency);
}

/**
 * Formats with Intl in the viewer's locale. `minorDigits` comes from `platform.currencies` (00 §7.1);
 * the conversion is exact (string arithmetic) up to the digits Intl can represent.
 */
export function formatMoney(m: Money, locale: string, minorDigits: number): string {
  if (!Number.isInteger(minorDigits) || minorDigits < 0 || minorDigits > 4) throw new MoneyError('minorDigits out of range');
  const digits = m.amountMinor.toString(10).padStart(minorDigits + 1, '0');
  const major = minorDigits === 0 ? digits : `${digits.slice(0, -minorDigits)}.${digits.slice(-minorDigits)}`;
  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: m.currency,
    minimumFractionDigits: minorDigits,
    maximumFractionDigits: minorDigits,
  });
  // Intl.NumberFormat accepts decimal strings exactly (ES2023 "string as exact decimal").
  return formatter.format(major as unknown as number);
}
