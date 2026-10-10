/**
 * Business-day arithmetic for acceptance windows and preparation lead time (21 §2.4, §3.3). A simple Mon–Fri
 * calendar; the authoritative holiday calendar of the contracting entity is 26's `platform.business_calendars`,
 * which the commands apply through the clock kernel where a legal deadline matters. Pure, UTC dates.
 */

const dayMs = 86_400_000;

export function dayOf(instant: string): string {
  return instant.slice(0, 10);
}

function isWeekend(date: Date): boolean {
  const d = date.getUTCDay();
  return d === 0 || d === 6;
}

/** `fromDay` (YYYY-MM-DD) plus N business days (Mon–Fri), as a YYYY-MM-DD string. */
export function addBusinessDays(fromDay: string, days: number): string {
  const date = new Date(`${fromDay}T00:00:00.000Z`);
  let remaining = Math.max(0, Math.trunc(days));
  while (remaining > 0) {
    date.setTime(date.getTime() + dayMs);
    if (!isWeekend(date)) remaining -= 1;
  }
  return date.toISOString().slice(0, 10);
}

/** True when `today` is strictly after `dueDay` (a schedule entry is late, 21 §3.2). */
export function isLate(todayDay: string, dueDay: string): boolean {
  return todayDay > dueDay;
}

export const addBusinessDaysInstant = (instant: string, days: number): string => `${addBusinessDays(dayOf(instant), days)}T00:00:00.000Z`;
