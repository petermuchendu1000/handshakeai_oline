/**
 * Time (00 §7.2): instants are UTC ISO strings, civil dates are `YYYY-MM-DD` with a documented zone,
 * durations are integer seconds. Code never reads the ambient clock: it receives a Clock.
 */
import { z } from 'zod';

declare const instantBrand: unique symbol;
declare const civilDateBrand: unique symbol;

/** `2026-10-16T09:12:03.120Z`: always UTC, always milliseconds. */
export type Instant = string & { readonly [instantBrand]: true };
/** `2026-10-16`: a calendar day in a stated time zone. */
export type CivilDate = string & { readonly [civilDateBrand]: true };

/** Clock port. Production: SystemClock in @pantheons/adapters; tests: FakeClock in @pantheons/testing. */
export interface Clock {
  now(): Instant;
}

const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const CIVIL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function instantFromEpochMs(ms: number): Instant {
  if (!Number.isFinite(ms)) throw new RangeError('Epoch milliseconds must be finite');
  return new Date(ms).toISOString() as Instant;
}

/** Parses any ISO 8601 string with an explicit offset and normalises it to the canonical UTC form. */
export function parseInstant(text: string): Instant | null {
  if (!/(Z|[+-]\d{2}:\d{2})$/.test(text)) return null; // no implicit local time (00 §7.2)
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) return null;
  return instantFromEpochMs(ms);
}

export function instant(text: string): Instant {
  const parsed = parseInstant(text);
  if (parsed === null) throw new RangeError(`Not an ISO instant with an offset: ${text}`);
  return parsed;
}

export function isInstant(value: string): value is Instant {
  return INSTANT_PATTERN.test(value) && !Number.isNaN(Date.parse(value));
}

export function toEpochMs(at: Instant): number {
  return Date.parse(at);
}

export function addSeconds(at: Instant, seconds: number): Instant {
  if (!Number.isSafeInteger(seconds)) throw new RangeError('Durations are integer seconds (00 §7.2)');
  return instantFromEpochMs(toEpochMs(at) + seconds * 1000);
}

/** Whole seconds from `from` to `to`, truncated toward zero. */
export function secondsBetween(from: Instant, to: Instant): number {
  return Math.trunc((toEpochMs(to) - toEpochMs(from)) / 1000);
}

export function compareInstants(a: Instant, b: Instant): -1 | 0 | 1 {
  const d = toEpochMs(a) - toEpochMs(b);
  return d < 0 ? -1 : d > 0 ? 1 : 0;
}

export function isBefore(a: Instant, b: Instant): boolean {
  return compareInstants(a, b) < 0;
}

export function civilDate(text: string): CivilDate {
  if (!CIVIL_DATE_PATTERN.test(text)) throw new RangeError(`Not a civil date: ${text}`);
  const [y, m, d] = text.split('-').map(Number) as [number, number, number];
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    throw new RangeError(`Not a calendar day: ${text}`);
  }
  return text as CivilDate;
}

/** The calendar day of an instant in an IANA time zone. */
export function civilDateIn(at: Instant, timeZone: string): CivilDate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(toEpochMs(at)));
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return civilDate(`${get('year')}-${get('month')}-${get('day')}`);
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export const instantSchema = z.string().regex(INSTANT_PATTERN, 'Expected a UTC instant like 2026-10-16T09:12:03.120Z') as unknown as z.ZodType<Instant, string>;

/** Any ISO 8601 date-time with an offset (inputs from forms and providers); normalise with parseInstant. */
export const isoDateTimeSchema = z.iso.datetime({ offset: true });

export const civilDateSchema = z.string().regex(CIVIL_DATE_PATTERN, 'Expected YYYY-MM-DD') as unknown as z.ZodType<CivilDate, string>;

/** Durations: integer seconds, never fractional (00 §7.2). */
export const secondsSchema = z.number().int().nonnegative();
