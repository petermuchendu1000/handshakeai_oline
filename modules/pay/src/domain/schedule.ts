/**
 * Calendar arithmetic for pay (17 §3.2, §4.7, §7; D-25, D-28): business days, the cycle schedule and late-pay
 * credit (formula `lc_v1`). Pure: dates are civil `YYYY-MM-DD` strings and instants ISO strings; holidays are passed in.
 */

const DAY_MS = 86_400_000;

function dateToMs(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new RangeError(`not a civil date: ${date}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function msToDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear().toString().padStart(4, '0')}-${(d.getUTCMonth() + 1).toString().padStart(2, '0')}-${d.getUTCDate().toString().padStart(2, '0')}`;
}

export function addDays(date: string, days: number): string {
  return msToDate(dateToMs(date) + days * DAY_MS);
}

/** ISO weekday 1 (Monday) .. 7 (Sunday). */
export function isoWeekday(date: string): number {
  const d = new Date(dateToMs(date)).getUTCDay();
  return d === 0 ? 7 : d;
}

export interface BusinessCalendar {
  readonly weekendIsoDows: readonly number[];
  readonly holidays: ReadonlySet<string>;
}

/** Weekends only, no holidays: used until 26 exposes the contracting entity's calendar to pay (reported). */
export const WEEKDAYS_ONLY: BusinessCalendar = { weekendIsoDows: [6, 7], holidays: new Set() };

export function isBusinessDay(date: string, cal: BusinessCalendar): boolean {
  return !cal.weekendIsoDows.includes(isoWeekday(date)) && !cal.holidays.has(date);
}

/** Business days in (from, to]; 0 when `to <= from`. */
export function businessDaysBetween(from: string, to: string, cal: BusinessCalendar): number {
  let n = 0;
  for (let d = addDays(from, 1); dateToMs(d) <= dateToMs(to); d = addDays(d, 1)) if (isBusinessDay(d, cal)) n += 1;
  return n;
}

export function addBusinessDays(from: string, days: number, cal: BusinessCalendar): string {
  let d = from;
  let left = days;
  while (left > 0) {
    d = addDays(d, 1);
    if (isBusinessDay(d, cal)) left -= 1;
  }
  return d;
}

/** A pay date that falls on a non-business day moves to the previous business day (17 §7 pay.open_cycles). */
export function previousBusinessDayOnOrBefore(date: string, cal: BusinessCalendar): string {
  let d = date;
  while (!isBusinessDay(d, cal)) d = addDays(d, -1);
  return d;
}

export interface ScheduleParameters {
  readonly cadence: 'weekly' | 'biweekly';
  /** A cutoff instant that fixes the phase (pay.cycle_anchor_cutoff_at). */
  readonly anchorCutoffAt: string;
  readonly payDayOffsetBusinessDays: number;
  /** `HH:MM` on the pay day in the reference zone (UTC at MVP). */
  readonly sendTimeLocal: string;
  readonly horizon: number;
}

export interface CycleSpec {
  readonly periodStartAt: string;
  readonly cutoffAt: string;
  readonly scheduledPayOn: string;
  readonly sendNotBeforeAt: string;
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function cadenceMs(cadence: 'weekly' | 'biweekly'): number {
  return (cadence === 'weekly' ? 7 : 14) * DAY_MS;
}

/** The cycle spec whose cutoff is `cutoffMs` (reference zone UTC, D-25). */
export function cycleForCutoff(cutoffMs: number, p: ScheduleParameters, cal: BusinessCalendar): CycleSpec {
  const cutoffDate = msToDate(cutoffMs - (cutoffMs % DAY_MS));
  const payOn = previousBusinessDayOnOrBefore(addBusinessDays(cutoffDate, p.payDayOffsetBusinessDays, cal), cal);
  const [hh, mm] = p.sendTimeLocal.split(':').map((x) => Number(x));
  const send = dateToMs(payOn) + ((hh ?? 0) * 60 + (mm ?? 0)) * 60_000;
  return { periodStartAt: iso(cutoffMs - cadenceMs(p.cadence)), cutoffAt: iso(cutoffMs), scheduledPayOn: payOn, sendNotBeforeAt: iso(send) };
}

/**
 * Cycles to open so `horizon` cycles exist whose cutoff is after `nowAt` (17 §7 pay.open_cycles). `lastCutoffAt` is
 * the latest existing cutoff, or null; cycles are contiguous (period start = previous cutoff), aligned to the anchor.
 */
export function cyclesToOpen(nowAt: string, lastCutoffAt: string | null, existingFutureCount: number, p: ScheduleParameters, cal: BusinessCalendar): CycleSpec[] {
  const step = cadenceMs(p.cadence);
  const anchor = Date.parse(p.anchorCutoffAt);
  const now = Date.parse(nowAt);
  let next: number;
  if (lastCutoffAt !== null) {
    next = Date.parse(lastCutoffAt) + step;
  } else {
    const k = Math.floor((now - anchor) / step) + 1;
    next = anchor + k * step;
  }
  const out: CycleSpec[] = [];
  let future = existingFutureCount;
  while (future < p.horizon) {
    out.push(cycleForCutoff(next, p, cal));
    if (next > now) future += 1;
    next += step;
  }
  return out;
}

export interface LateCreditParameters {
  readonly bpsPerBusinessDay: number;
  readonly minimumMinor: bigint;
  readonly capBps: number;
}

/**
 * `lc_v1` (17 §4.7 item 2): credit = min(cap, max(minimum, (affected × bps_per_day × days + 5000) / 10000)),
 * cap = (affected × cap_bps + 5000) / 10000. No credit when nothing is late.
 */
export function lateCredit(affectedMinor: bigint, businessDaysLate: number, p: LateCreditParameters): bigint {
  if (affectedMinor <= 0n || businessDaysLate <= 0) return 0n;
  const raw = (affectedMinor * BigInt(p.bpsPerBusinessDay) * BigInt(businessDaysLate) + 5000n) / 10000n;
  const cap = (affectedMinor * BigInt(p.capBps) + 5000n) / 10000n;
  const floor = raw > p.minimumMinor ? raw : p.minimumMinor;
  return floor < cap ? floor : cap;
}

/** The civil date of an instant in UTC (the MVP reference zone). */
export function utcDateOf(at: string): string {
  const ms = Date.parse(at);
  return msToDate(ms - (((ms % DAY_MS) + DAY_MS) % DAY_MS));
}

/** End of a civil pay date in UTC: an item is late once this instant passes unsent (17 §4.7 item 1). */
export function endOfDayUtc(date: string): string {
  return iso(dateToMs(date) + DAY_MS);
}

/** Exponential retry delay (17 §3.6): base × 2^(attempt−1) minutes. */
export function retryDelayMinutes(attemptNo: number, baseMinutes: number): number {
  return baseMinutes * 2 ** Math.max(0, attemptNo - 1);
}

/** W-8BEN validity: 31 December of the third year after signing (17 §2.2.2 assumption, D-29). */
export function w8benValidUntil(signedAt: string): string {
  return `${new Date(Date.parse(signedAt)).getUTCFullYear() + 3}-12-31`;
}

/** Tax-form expiry notices at 60 and 14 days ahead (17 §3.9). */
export function taxFormNoticeDue(validUntilOn: string, today: string): 'expired' | 'notice_14' | 'notice_60' | null {
  const days = Math.round((dateToMs(validUntilOn) - dateToMs(today)) / DAY_MS);
  if (days < 0) return 'expired';
  if (days <= 14) return 'notice_14';
  if (days <= 60) return 'notice_60';
  return null;
}

export function daysBetweenDates(from: string, to: string): number {
  return Math.round((dateToMs(to) - dateToMs(from)) / DAY_MS);
}
