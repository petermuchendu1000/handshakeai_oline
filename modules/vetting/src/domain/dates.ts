/**
 * Civil-date arithmetic for result deadlines, retake dates and recording deletion dates (00 §7.2). Pure: the
 * caller passes the instant; nothing here reads the clock.
 */
import { civilDateIn, type CivilDate, type Instant } from '@pantheons/kernel';

const DAY_MS = 86_400_000;

function toUtcMs(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

/** `date + days` (calendar days, no time zone involved). */
export function addDays(date: string, days: number): CivilDate {
  if (!Number.isInteger(days)) throw new RangeError('days must be an integer');
  return new Date(toUtcMs(date) + days * DAY_MS).toISOString().slice(0, 10) as CivilDate;
}

/** The civil date of an instant in UTC (results and deadlines are UTC dates unless a page says otherwise). */
export function utcDate(at: Instant): CivilDate {
  return civilDateIn(at, 'UTC');
}

/** Whole days from `a` to `b` (b − a); negative when b is before a. */
export function daysBetweenDates(a: string, b: string): number {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / DAY_MS);
}

/** True when `date` is on or before `other`. */
export function onOrBefore(date: string, other: string): boolean {
  return toUtcMs(date) <= toUtcMs(other);
}

/** `at + days` as an instant (resume windows). */
export function addDaysToInstant(at: Instant, days: number): Instant {
  return new Date(Date.parse(at) + days * DAY_MS).toISOString() as Instant;
}

/** `at + hours` as an instant (grader handover). */
export function addHoursToInstant(at: Instant, hours: number): Instant {
  return new Date(Date.parse(at) + hours * 3_600_000).toISOString() as Instant;
}
