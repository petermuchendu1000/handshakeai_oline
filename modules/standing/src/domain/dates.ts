/** Calendar arithmetic in a time zone (pure; Intl only). */

/** Offset of `timeZone` from UTC at an instant, in ms (local wall time minus UTC). */
export function zoneOffsetMs(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms));
  const get = (t: string): number => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - Math.floor(ms / 1000) * 1000;
}

/** The local calendar date (YYYY-MM-DD) of an instant in a zone. */
export function localDate(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

/** The instant local midnight starts `date` in `timeZone`. */
export function startOfLocalDay(date: string, timeZone: string): number {
  const t0 = Date.parse(`${date}T00:00:00Z`);
  let t = t0 - zoneOffsetMs(t0, timeZone);
  t = t0 - zoneOffsetMs(t, timeZone);
  return t;
}

/** End of the local day `days` calendar days after the instant: the response window (18 §2.2 respond_by_at). */
export function endOfDayAfter(fromMs: number, days: number, timeZone: string): string {
  const target = new Date(Date.parse(`${localDate(fromMs, timeZone)}T00:00:00Z`) + (days + 1) * 86_400_000).toISOString().slice(0, 10);
  return new Date(startOfLocalDay(target, timeZone)).toISOString();
}
