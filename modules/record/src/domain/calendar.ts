/**
 * Business-day arithmetic for 19's due dates (approval_due_on, sign_by_on, decision_due_on). 26's calendars need a
 * calendar id per lab or entity that 19 does not hold; until 26 exposes the contracting-entity calendar as a read
 * helper, weekends are skipped and public holidays are not [decided in build: conservative for the practitioner only
 * where a date is a promise to them; reported].
 */
export function addBusinessDays(fromDay: string, days: number): string {
  const d = new Date(`${fromDay}T00:00:00Z`);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left -= 1;
  }
  return d.toISOString().slice(0, 10);
}

export function businessDaysBetween(fromDay: string, toDay: string): number {
  const from = new Date(`${fromDay}T00:00:00Z`);
  const to = new Date(`${toDay}T00:00:00Z`);
  let n = 0;
  const d = new Date(from);
  while (d < to) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) n += 1;
  }
  return n;
}

export function dayOf(instant: string): string {
  return instant.slice(0, 10);
}

export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
