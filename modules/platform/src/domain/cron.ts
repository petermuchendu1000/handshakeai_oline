/**
 * The five-field UTC cron the minute dispatcher needs (26 §4.4, 31 §9.2). Pure: no clock, no I/O — the instant
 * is always passed in, so `nextFireAfter` is testable to the minute.
 *
 * Supported, because that is all the catalogue uses: `*`, a number, `a-b` ranges, `a,b,c` lists and `*\/n` or
 * `a-b/n` steps, in minute, hour, day-of-month, month and day-of-week. Day-of-month and day-of-week follow cron's
 * historical OR rule: when both are restricted, a day matching either one fires.
 *
 * Anything this parser does not understand is a hard error rather than a quiet "never fires": a schedule that
 * silently never fires is exactly the failure 26 §7's heartbeats exist to prevent.
 */

export interface CronFields {
  readonly minutes: readonly number[];
  readonly hours: readonly number[];
  readonly daysOfMonth: readonly number[];
  readonly months: readonly number[];
  readonly daysOfWeek: readonly number[];
  readonly dayOfMonthRestricted: boolean;
  readonly dayOfWeekRestricted: boolean;
}

export class CronInvalidError extends Error {
  override readonly name = 'CronInvalidError';
  constructor(readonly expression: string, readonly reason: string) {
    super(`PLATFORM.CRON_INVALID: ${expression} (${reason})`);
  }
}

function parseField(expression: string, raw: string, min: number, max: number): { values: number[]; restricted: boolean } {
  const values = new Set<number>();
  let restricted = false;
  for (const part of raw.split(',')) {
    const [rangePart, stepPart] = part.split('/');
    if (rangePart === undefined || rangePart === '') throw new CronInvalidError(expression, `empty field part "${part}"`);
    const step = stepPart === undefined ? 1 : Number.parseInt(stepPart, 10);
    if (!Number.isInteger(step) || step < 1) throw new CronInvalidError(expression, `bad step "${part}"`);
    let from: number;
    let to: number;
    if (rangePart === '*') {
      from = min;
      to = max;
      if (step > 1) restricted = true;
    } else if (rangePart.includes('-')) {
      const [a, b] = rangePart.split('-');
      from = Number.parseInt(a ?? '', 10);
      to = Number.parseInt(b ?? '', 10);
      restricted = true;
    } else {
      from = Number.parseInt(rangePart, 10);
      to = from;
      restricted = true;
    }
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < min || to > max || to < from) {
      throw new CronInvalidError(expression, `field part "${part}" outside ${min}-${max}`);
    }
    for (let v = from; v <= to; v += step) values.add(v);
  }
  if (values.size === 0) throw new CronInvalidError(expression, 'no values');
  return { values: [...values].sort((a, b) => a - b), restricted };
}

export function parseCron(expression: string): CronFields {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) throw new CronInvalidError(expression, `expected 5 fields, got ${fields.length}`);
  const minutes = parseField(expression, fields[0] as string, 0, 59);
  const hours = parseField(expression, fields[1] as string, 0, 23);
  const daysOfMonth = parseField(expression, fields[2] as string, 1, 31);
  const months = parseField(expression, fields[3] as string, 1, 12);
  // Cron allows 0 and 7 for Sunday; both are normalised to 0.
  const daysOfWeekRaw = parseField(expression, fields[4] as string, 0, 7);
  const daysOfWeek = [...new Set(daysOfWeekRaw.values.map((d) => (d === 7 ? 0 : d)))].sort((a, b) => a - b);
  return {
    minutes: minutes.values,
    hours: hours.values,
    daysOfMonth: daysOfMonth.values,
    months: months.values,
    daysOfWeek,
    dayOfMonthRestricted: daysOfMonth.restricted,
    dayOfWeekRestricted: daysOfWeekRaw.restricted,
  };
}

function dayMatches(fields: CronFields, date: Date): boolean {
  const dom = fields.daysOfMonth.includes(date.getUTCDate());
  const dow = fields.daysOfWeek.includes(date.getUTCDay());
  if (fields.dayOfMonthRestricted && fields.dayOfWeekRestricted) return dom || dow;
  if (fields.dayOfMonthRestricted) return dom;
  if (fields.dayOfWeekRestricted) return dow;
  return true;
}

const MINUTE_MS = 60_000;
/** Four years covers every 29 February a `* * 29 2 *` schedule could want. */
const MAX_MINUTES_AHEAD = 4 * 366 * 24 * 60;

/**
 * The first fire minute strictly after `afterEpochMs`, or null when the expression can never fire again inside
 * four years (for example 30 February). Minute-resolution, UTC, seconds and milliseconds zeroed.
 */
export function nextFireAfter(expression: string, afterEpochMs: number): number | null {
  const fields = parseCron(expression);
  let cursor = Math.floor(afterEpochMs / MINUTE_MS) * MINUTE_MS + MINUTE_MS;
  for (let i = 0; i < MAX_MINUTES_AHEAD; i += 1) {
    const date = new Date(cursor);
    if (
      fields.minutes.includes(date.getUTCMinutes()) &&
      fields.hours.includes(date.getUTCHours()) &&
      fields.months.includes(date.getUTCMonth() + 1) &&
      dayMatches(fields, date)
    ) {
      return cursor;
    }
    // Skip whole days when the day cannot match, so a yearly schedule does not cost a million iterations.
    if (!fields.months.includes(date.getUTCMonth() + 1) || !dayMatches(fields, date)) {
      const nextDay = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1, 0, 0, 0, 0);
      i += Math.floor((nextDay - cursor) / MINUTE_MS) - 1;
      cursor = nextDay;
      continue;
    }
    cursor += MINUTE_MS;
  }
  return null;
}

/** True when the expression would fire in the minute containing `epochMs`. */
export function firesAt(expression: string, epochMs: number): boolean {
  const minute = Math.floor(epochMs / MINUTE_MS) * MINUTE_MS;
  return nextFireAfter(expression, minute - 1) === minute;
}

/** The slot key a run is idempotent on: the job name and the UTC minute it was due (26 §4.4 "slot key"). */
export function slotKey(jobName: string, dueEpochMs: number): string {
  return `${jobName}@${new Date(Math.floor(dueEpochMs / MINUTE_MS) * MINUTE_MS).toISOString().slice(0, 16)}Z`;
}
