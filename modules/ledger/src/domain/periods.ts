/**
 * Period arithmetic for the Ledger (20 §2.2): civil dates in UTC, `period_start` and `period_end` inclusive, a quarter
 * is calendar `YYYY-Qn`. Business days skip Saturdays and Sundays only (26's calendar read helper is not on its
 * surface yet [decided in build; reported]). Pure functions over ISO date strings.
 */

export type Quarter = `${number}-Q${1 | 2 | 3 | 4}`;
export const QUARTER_PATTERN = /^(\d{4})-Q([1-4])$/;

export interface Period {
  readonly start: string;
  readonly end: string;
}

function toDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

function fmt(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const d = toDate(day);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
}

export function dayOf(instant: string): string {
  return instant.slice(0, 10);
}

export function isQuarter(value: string): value is Quarter {
  return QUARTER_PATTERN.test(value);
}

export function quarterOf(day: string): Quarter {
  const d = toDate(day);
  return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}` as Quarter;
}

export function quarterBounds(q: string): Period {
  const m = QUARTER_PATTERN.exec(q);
  if (!m) throw new Error(`not a quarter: ${q}`);
  const year = Number(m[1]);
  const n = Number(m[2]);
  const start = new Date(Date.UTC(year, (n - 1) * 3, 1));
  const end = new Date(Date.UTC(year, n * 3, 0));
  return { start: fmt(start), end: fmt(end) };
}

export function nextQuarter(q: string): Quarter {
  return quarterOf(addDays(quarterBounds(q).end, 1));
}

export function previousQuarter(q: string): Quarter {
  return quarterOf(addDays(quarterBounds(q).start, -1));
}

/** Quarter order: negative when a is earlier. */
export function compareQuarters(a: string, b: string): number {
  return quarterBounds(a).start.localeCompare(quarterBounds(b).start);
}

/** `rolling_30d` ending on `end` (inclusive): 30 civil days. */
export function rolling30(end: string): Period {
  return { start: addDays(end, -29), end };
}

/** ISO week (Monday start) containing `day`. */
export function isoWeek(day: string): Period {
  const d = toDate(day);
  const dow = (d.getUTCDay() + 6) % 7;
  const start = addDays(day, -dow);
  return { start, end: addDays(start, 6) };
}

export function month(day: string): Period {
  const d = toDate(day);
  return { start: fmt(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))), end: fmt(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))) };
}

export function isWeekend(day: string): boolean {
  const dow = toDate(day).getUTCDay();
  return dow === 0 || dow === 6;
}

export function addBusinessDays(day: string, n: number): string {
  let cur = day;
  let left = n;
  while (left > 0) {
    cur = addDays(cur, 1);
    if (!isWeekend(cur)) left -= 1;
  }
  return cur;
}

/** Business days strictly after `from` up to and including `to` (0 when `to <= from`). */
export function businessDaysBetween(from: string, to: string): number {
  let n = 0;
  let cur = from;
  while (cur < to) {
    cur = addDays(cur, 1);
    if (!isWeekend(cur)) n += 1;
  }
  return n;
}

/** Freeze dates of a quarter (20 §2.2 `settle_on`, `due_on`). */
export function freezeDates(q: string, settleBusinessDays: number, dueBusinessDays: number): { periodStart: string; periodEnd: string; settleOn: string; dueOn: string } {
  const b = quarterBounds(q);
  const settleOn = addBusinessDays(b.end, Math.max(1, settleBusinessDays));
  const dueOn = addBusinessDays(b.end, Math.max(settleBusinessDays, dueBusinessDays, 1));
  return { periodStart: b.start, periodEnd: b.end, settleOn, dueOn: dueOn < settleOn ? settleOn : dueOn };
}

/** Weeks (oldest first) ending with the ISO week before `day`, for A-01 sparklines. */
export function previousWeeks(day: string, count: number): Period[] {
  const current = isoWeek(day);
  const out: Period[] = [];
  for (let i = count; i >= 1; i -= 1) {
    const start = addDays(current.start, -7 * i);
    out.push({ start, end: addDays(start, 6) });
  }
  return out;
}
