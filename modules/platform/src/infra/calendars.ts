/**
 * Business calendars and the business-day arithmetic every module needs (26 §1.1, §4.5 step 2). Everything here
 * goes through the security-definer readers of
 * `20261010400000_platform_calendar_readers_and_clock_catalogue.sql`, so it works in a request role, a
 * `writer_<schema>` role and `app_system` alike. No module should ever count weekdays itself.
 */
import { fail, ok, type DbTransaction, type Instant, type Result } from '@pantheons/kernel';
import { at, atReq, guarded, sql } from './db';

export interface BusinessCalendar {
  readonly calendarId: string;
  readonly code: string;
  readonly name: string;
  readonly timeZone: string;
  readonly weekendIsodows: number[];
  readonly businessHoursStart: string;
  readonly businessHoursEnd: string;
  readonly status: 'active' | 'retired';
}

interface CalendarRow {
  id: string;
  code: string;
  name: string;
  time_zone: string;
  weekend_isodows: number[];
  business_hours_start: string;
  business_hours_end: string;
  status: 'active' | 'retired';
}

function toCalendar(row: CalendarRow): BusinessCalendar {
  return {
    calendarId: row.id,
    code: row.code,
    name: row.name,
    timeZone: row.time_zone,
    weekendIsodows: row.weekend_isodows,
    businessHoursStart: row.business_hours_start,
    businessHoursEnd: row.business_hours_end,
    status: row.status,
  };
}

export async function getCalendar(tx: DbTransaction, code: string): Promise<BusinessCalendar | null> {
  const rows = await sql(tx)<CalendarRow[]>`select * from platform.business_calendar(${code})`;
  const row = rows[0];
  return row ? toCalendar(row) : null;
}

export async function listCalendars(tx: DbTransaction): Promise<BusinessCalendar[]> {
  const rows = await sql(tx)<CalendarRow[]>`select * from platform.list_business_calendars()`;
  return rows.map(toCalendar);
}

export async function listHolidays(tx: DbTransaction, calendarId: string, year: number | null): Promise<{ holidayOn: string; name: string; source: string }[]> {
  const rows = await sql(tx)<{ holiday_on: string; name: string; source: string }[]>`
    select holiday_on::text as holiday_on, name, source from platform.business_calendar_holidays(${calendarId}, ${year})`;
  return rows.map((r) => ({ holidayOn: r.holiday_on, name: r.name, source: r.source }));
}

/**
 * The due instant for (calendar, start, amount, unit) by the same arithmetic `platform.start_clock` uses, so a
 * preview and the clock it previews can never disagree (26 §4.5 step 2, 35 R-137).
 */
export async function computeDueAt(
  tx: DbTransaction,
  input: { calendarCode: string; from: Instant; amount: number; unit: string },
): Promise<Result<{ dueAt: Instant; calendarId: string; calendarCode: string; timeZone: string }>> {
  const calendar = await getCalendar(tx, input.calendarCode);
  if (calendar === null || calendar.status !== 'active') {
    return fail({ code: 'PLATFORM.CALENDAR_INCOMPLETE', category: 'precondition', details: { calendarCode: input.calendarCode } });
  }
  const computed = await guarded(tx, (s) =>
    s<{ due_at: Date }[]>`select platform.add_business_time(${calendar.calendarId}::uuid, ${input.from}::timestamptz, ${input.amount}::int, ${input.unit}) as due_at`);
  if (!computed.ok) return computed;
  const due = computed.value[0]?.due_at;
  if (!due) return fail({ code: 'PLATFORM.CALENDAR_INCOMPLETE', category: 'precondition', details: { calendarCode: input.calendarCode } });
  return ok({ dueAt: atReq(due), calendarId: calendar.calendarId, calendarCode: calendar.code, timeZone: calendar.timeZone });
}

/** Whole business days between two instants in the calendar's own time zone. */
export async function businessDaysBetween(
  tx: DbTransaction,
  input: { calendarCode: string; from: Instant; to: Instant },
): Promise<Result<number>> {
  const calendar = await getCalendar(tx, input.calendarCode);
  if (calendar === null) return fail({ code: 'PLATFORM.CALENDAR_INCOMPLETE', category: 'precondition', details: { calendarCode: input.calendarCode } });
  const computed = await guarded(tx, (s) =>
    s<{ n: number }[]>`select platform.business_days_between(${calendar.calendarId}::uuid, ${input.from}::timestamptz, ${input.to}::timestamptz) as n`);
  if (!computed.ok) return computed;
  return ok(computed.value[0]?.n ?? 0);
}

/** Calendars whose holiday list for `year` is empty; `platform.check_calendar_coverage` alerts on these. */
export async function calendarsMissingYear(tx: DbTransaction, year: number): Promise<{ code: string; calendarId: string }[]> {
  const calendars = await listCalendars(tx);
  const out: { code: string; calendarId: string }[] = [];
  for (const c of calendars) {
    if (c.status !== 'active') continue;
    const rows = await sql(tx)<{ has: boolean }[]>`select platform.calendar_has_year(${c.calendarId}::uuid, ${year}) as has`;
    if (rows[0]?.has !== true) out.push({ code: c.code, calendarId: c.calendarId });
  }
  return out;
}

export async function upsertHolidays(
  writer: DbTransaction,
  input: { calendarId: string; dates: readonly { holidayOn: string; name: string }[]; source: string },
): Promise<number> {
  let inserted = 0;
  for (const d of input.dates) {
    const rows = await sql(writer)<{ id: string }[]>`
      insert into platform.business_calendar_holidays (calendar_id, holiday_on, name, source)
      values (${input.calendarId}, ${d.holidayOn}::date, ${d.name}, ${input.source})
      on conflict (calendar_id, holiday_on) do nothing
      returning id`;
    if (rows.length > 0) inserted += 1;
  }
  return inserted;
}

/** `00` §7.2: the contracting entity's calendar is the default for every clock that names no other rule. */
export const CONTRACTING_ENTITY_CALENDAR_CODE = 'GB-ENG';

export { at };
