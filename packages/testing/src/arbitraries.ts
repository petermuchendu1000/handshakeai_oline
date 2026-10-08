/**
 * fast-check arbitraries for the kernel value types (33 §7.4, §7.5 "arbitraries generated from the
 * same schema").
 */
import fc from 'fast-check';
import { PREFIXES, formatTypedId, instantFromEpochMs, money, type CurrencyCode, type Instant, type Money, type TypedId, type TypedIdPrefix } from '@pantheons/kernel';

/** ISO 4217 codes; the default set covers zero-, two- and three-decimal currencies. */
export function currencyArb(codes: readonly string[] = ['USD', 'GBP', 'EUR', 'JPY', 'KWD', 'INR', 'BRL']): fc.Arbitrary<CurrencyCode> {
  return fc.constantFrom(...codes) as fc.Arbitrary<CurrencyCode>;
}

/** Non-negative integer minor units (00 §7.1) up to `max` (default 10^15, beyond any realistic pay line). */
export function moneyArb(options: { currency?: string; max?: bigint } = {}): fc.Arbitrary<Money> {
  const amount = fc.bigInt({ min: 0n, max: options.max ?? 10n ** 15n });
  const currency = options.currency !== undefined ? fc.constant(options.currency) : currencyArb();
  return fc.tuple(amount, currency).map(([a, c]) => money.money(a, c));
}

/** Several amounts in one currency (for sums and ledgers). */
export function moneyListArb(options: { currency?: string; maxLength?: number } = {}): fc.Arbitrary<Money[]> {
  return (options.currency !== undefined ? fc.constant(options.currency) : currencyArb()).chain((c) => fc.array(moneyArb({ currency: c }), { maxLength: options.maxLength ?? 20 }));
}

export const uuidArb: fc.Arbitrary<string> = fc.uuid({ version: [1, 2, 3, 4, 5, 6, 7, 8] });

/** Canonical typed IDs; one prefix, a list, or any registered prefix. */
export function typedIdArb<P extends TypedIdPrefix>(prefix?: P | readonly P[]): fc.Arbitrary<TypedId<P>> {
  const prefixes = (prefix === undefined ? [...PREFIXES.keys()] : Array.isArray(prefix) ? prefix : [prefix]) as P[];
  return fc.tuple(fc.constantFrom(...prefixes), uuidArb).map(([p, u]) => formatTypedId(p, u));
}

/** Instants between 2020 and 2100 at millisecond precision. */
export function instantArb(min = Date.UTC(2020, 0, 1), max = Date.UTC(2100, 0, 1)): fc.Arbitrary<Instant> {
  return fc.integer({ min, max }).map((ms) => instantFromEpochMs(ms));
}

/** Non-negative hourly rates and durations for time × rate properties (00 §7.1). */
export const rateMinorArb: fc.Arbitrary<bigint> = fc.bigInt({ min: 0n, max: 10n ** 7n });
export const secondsArb: fc.Arbitrary<number> = fc.integer({ min: 0, max: 60 * 60 * 24 * 31 });
