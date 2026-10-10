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

/**
 * A time zone that `Intl` can actually resolve.
 *
 * `z.string().min(1)` is not enough and the difference is not cosmetic: every renderer and every scheduling
 * calculation passes the value to `Intl.DateTimeFormat`, which throws `RangeError: Invalid time zone
 * specified` rather than returning anything. A zone that only fails validation at render time takes out a
 * whole server-rendered page, for one person, with no way to reproduce it from another account.
 *
 * Use this where a time zone is **chosen** — a project's working calendar, availability, team hours, quiet
 * hours — so a bad one is refused at the point someone can still fix it. Use `timeZoneOrUtcSchema` where the
 * value is **incidental**, such as a browser's guess at sign-in, where refusing is a worse answer than UTC.
 */
export const timeZoneSchema = z
  .string()
  .min(1)
  .max(64)
  .refine(isValidTimeZone, { message: 'Expected an IANA time zone such as Europe/London' });

/**
 * The same check, but a value `Intl` cannot resolve becomes `UTC` instead of a refusal.
 *
 * For values nobody chose and nobody can correct in the moment, and for values read back from storage: IANA
 * renames and removes zones, so a zone that was valid when it was stored can stop being valid later. Failing
 * closed there would lock a person out of every page over a field that only decides how a date reads, which
 * is a far worse outcome than showing them UTC.
 */
export const timeZoneOrUtcSchema = z
  .string()
  .transform((value) => (isValidTimeZone(value) ? value : 'UTC'));

/** The same rule for a value already in hand (a database row, a provider answer). */
export function timeZoneOrUtc(timeZone: string | null | undefined): string {
  return timeZone !== null && timeZone !== undefined && isValidTimeZone(timeZone) ? timeZone : 'UTC';
}

export const instantSchema = z.string().regex(INSTANT_PATTERN, 'Expected a UTC instant like 2026-10-16T09:12:03.120Z') as unknown as z.ZodType<Instant, string>;

/** Any ISO 8601 date-time with an offset (inputs from forms and providers); normalise with parseInstant. */
export const isoDateTimeSchema = z.iso.datetime({ offset: true });

export const civilDateSchema = z.string().regex(CIVIL_DATE_PATTERN, 'Expected YYYY-MM-DD') as unknown as z.ZodType<CivilDate, string>;

/** Durations: integer seconds, never fractional (00 §7.2). */
export const secondsSchema = z.number().int().nonnegative();
