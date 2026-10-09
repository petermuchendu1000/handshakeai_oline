/**
 * Protected Assignments exposure (25 §4.6, C14, OTS-8, OTS-9; Q-25-13). Days are civil days in the practitioner's
 * IANA zone at session start; weeks are ISO weeks (Monday start) in the same zone. Pure.
 */

/** `YYYY-MM-DD` of an instant in a time zone. */
export function civilDayIn(epochMs: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(epochMs));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function toUtcMs(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

export function addDays(day: string, n: number): string {
  return new Date(toUtcMs(day) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Monday of the ISO week containing `day`. */
export function isoWeekStart(day: string): string {
  const dow = new Date(toUtcMs(day)).getUTCDay(); // 0 = Sunday
  const isoDow = dow === 0 ? 7 : dow;
  return addDays(day, -(isoDow - 1));
}

export interface AllowanceInput {
  readonly optedIn: boolean;
  readonly consentedCategories: readonly string[];
  readonly categoryKeys: readonly string[];
  readonly defaultDailyCap: number;
  readonly defaultWeeklyCap: number;
  readonly overrideDailyCaps: readonly number[];
  readonly overrideWeeklyCaps: readonly number[];
  readonly personalDailyCap: number | null;
  readonly personalWeeklyCap: number | null;
  readonly loggedToday: number;
  readonly loggedThisWeek: number;
  readonly inFlightEstimateMax: number;
}

export interface Allowance {
  readonly allowed: boolean;
  readonly reason: 'ok' | 'not_opted_in' | 'category_not_consented' | 'daily_cap' | 'weekly_cap';
  readonly effectiveDailyCap: number;
  readonly effectiveWeeklyCap: number;
  readonly remainingDaily: number;
  readonly remainingWeekly: number;
}

/** `effective_cap = min(default, engagement override, personal cap)`; allowed = opted in ∧ consented ∧ within both caps. */
export function computeAllowance(i: AllowanceInput): Allowance {
  const daily = Math.min(i.defaultDailyCap, ...i.overrideDailyCaps, i.personalDailyCap ?? Number.POSITIVE_INFINITY);
  const weekly = Math.min(i.defaultWeeklyCap, ...i.overrideWeeklyCaps, i.personalWeeklyCap ?? Number.POSITIVE_INFINITY);
  const est = Math.max(0, i.inFlightEstimateMax);
  const base = { effectiveDailyCap: daily, effectiveWeeklyCap: weekly, remainingDaily: Math.max(daily - i.loggedToday, 0), remainingWeekly: Math.max(weekly - i.loggedThisWeek, 0) };
  if (!i.optedIn) return { ...base, allowed: false, reason: 'not_opted_in', remainingDaily: 0, remainingWeekly: 0 };
  if (i.categoryKeys.length === 0 || !i.categoryKeys.every((k) => i.consentedCategories.includes(k))) {
    return { ...base, allowed: false, reason: 'category_not_consented', remainingDaily: 0, remainingWeekly: 0 };
  }
  if (i.loggedToday + est > daily) return { ...base, allowed: false, reason: 'daily_cap' };
  if (i.loggedThisWeek + est > weekly) return { ...base, allowed: false, reason: 'weekly_cap' };
  return { ...base, allowed: true, reason: 'ok' };
}

/** Which caps a new total crosses (for `ops.protected.cap_reached`, emitted once per day and per week). */
export function capsCrossed(input: { readonly before: number; readonly after: number; readonly cap: number | null }): boolean {
  return input.cap !== null && input.before < input.cap && input.after >= input.cap;
}

/** A personal cap is only ever lower than (or equal to) the effective default (25 §3.6, OPS.PERSONAL_CAP_ABOVE_DEFAULT). */
export function personalCapAllowed(personal: number | null, defaultCap: number | null): boolean {
  if (personal === null) return true;
  if (defaultCap === null) return false;
  return personal > 0 && personal <= defaultCap;
}
