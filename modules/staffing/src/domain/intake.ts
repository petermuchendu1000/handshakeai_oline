/**
 * Work-First Intake (C7, 14 §3.1–§3.3, §4.2): the forecast method `wfi-1.0`, the recommended places, the
 * expected waits and the waitlist order. Pure: callers pass the demand schedule, history and parameters.
 */
import { addDays } from './matching';

export const FORECAST_METHOD_VERSION = 'wfi-1.0';
export type IntakeStatus = 'open' | 'waitlist_only' | 'closed';
export type ForecastStatus = 'current' | 'stale' | 'none';
export type WaitlistOrderRule = 'first_come' | 'sub_field_need';

export interface ForecastParameters {
  horizonWeeks: number; // C7.forecast_horizon_weeks
  lookaheadWeeks: number; // C7.intake_lookahead_weeks
  pipelineOnlyPlacesFractionBps: number; // C7.pipeline_only_places_fraction (stored in bps)
  availabilityFactorFloorBps: number;
  availabilityFactorDefaultBps: number;
  availabilityFactorMinN: number;
}

export interface WeekDemand {
  weekOn: string; // Monday, UTC
  signedSowSeconds: number;
  pipelineWeightedSeconds: number;
}

export interface MemberCapacity {
  declaredWeeklySeconds: number;
  availableFromOn: string | null;
  pausedUntil: string | null;
  /** Actual ÷ declared over the trailing 8 weeks, bps; null with fewer than 4 weeks of history. */
  actualOverDeclaredBps: number | null;
}

export interface ForecastInputs {
  weeks: WeekDemand[]; // H weeks, ascending
  members: MemberCapacity[]; // admitted, active members
  /** Median worked weekly seconds per active member, trailing 8 weeks (15); null without history. */
  medianWorkedWeeklySeconds: number | null;
  /** Trailing 12-week weekly departure rate, bps of admitted members. */
  weeklyDepartureRateBps: number;
  admittedCount: number;
}

export interface ForecastWeek {
  weekOn: string;
  horizonWeek: number;
  signedSowSeconds: number;
  pipelineWeightedSeconds: number;
  capacitySeconds: number;
  availabilityFactorBps: number;
  medianWeeklySecondsPerActive: number;
  newPlacesForecast: number;
  cumulativePlaces: number;
}

export interface Forecast {
  status: ForecastStatus;
  weeks: ForecastWeek[];
  placesRecommended: number;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? (s[mid] as number) : Math.floor(((s[mid - 1] as number) + (s[mid] as number)) / 2);
}

export function availabilityFactorBps(members: readonly MemberCapacity[], p: ForecastParameters): number {
  const history = members.map((m) => m.actualOverDeclaredBps).filter((x): x is number => x !== null);
  if (history.length < p.availabilityFactorMinN) return p.availabilityFactorDefaultBps;
  return Math.min(10_000, Math.max(p.availabilityFactorFloorBps, median(history) as number));
}

/** wfi-1.0 (14 §4.2). No signed SOW and no pipeline in the horizon ⇒ `none`: intake waitlist only (X9). */
export function computeForecast(inputs: ForecastInputs, p: ForecastParameters): Forecast {
  const weeks = inputs.weeks.slice(0, p.horizonWeeks);
  const hasSow = weeks.some((w) => w.signedSowSeconds > 0);
  const hasPipeline = weeks.some((w) => w.pipelineWeightedSeconds > 0);
  if (!hasSow && !hasPipeline) return { status: 'none', weeks: [], placesRecommended: 0 };
  const alpha = availabilityFactorBps(inputs.members, p);
  const declaredMedian = median(inputs.members.map((m) => m.declaredWeeklySeconds));
  const hMed = Math.max(1, inputs.medianWorkedWeeklySeconds ?? Math.floor(((declaredMedian ?? 0) * alpha) / 10_000));
  let cumulative = 0;
  const out: ForecastWeek[] = weeks.map((w, i) => {
    const pipeline = hasSow ? w.pipelineWeightedSeconds : Math.floor((w.pipelineWeightedSeconds * p.pipelineOnlyPlacesFractionBps) / 10_000);
    const demand = w.signedSowSeconds + pipeline;
    const weekEnd = addDays(w.weekOn, 6);
    const declared = inputs.members
      .filter((m) => (m.availableFromOn === null || m.availableFromOn <= weekEnd) && (m.pausedUntil === null || m.pausedUntil < w.weekOn))
      .reduce((sum, m) => sum + m.declaredWeeklySeconds, 0);
    const capacity = Math.floor((declared * alpha) / 10_000);
    const n = Math.max(0, Math.floor((demand - capacity) / hMed));
    const departures = Math.round(((i + 1) * inputs.weeklyDepartureRateBps * inputs.admittedCount) / 10_000);
    cumulative = Math.max(cumulative, n);
    return {
      weekOn: w.weekOn,
      horizonWeek: i + 1,
      signedSowSeconds: w.signedSowSeconds,
      pipelineWeightedSeconds: pipeline,
      capacitySeconds: capacity,
      availabilityFactorBps: alpha,
      medianWeeklySecondsPerActive: hMed,
      newPlacesForecast: n,
      cumulativePlaces: cumulative + departures,
    };
  });
  // O(w) is non-decreasing (§4.2).
  for (let i = 1; i < out.length; i += 1) {
    const prev = out[i - 1] as ForecastWeek;
    const cur = out[i] as ForecastWeek;
    if (cur.cumulativePlaces < prev.cumulativePlaces) cur.cumulativePlaces = prev.cumulativePlaces;
  }
  const look = out[Math.min(p.lookaheadWeeks, out.length) - 1];
  return { status: 'current', weeks: out, placesRecommended: look?.cumulativePlaces ?? 0 };
}

/** Monday (UTC) of the week containing `isoDate`. */
export function weekStart(isoDate: string): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  return addDays(isoDate.slice(0, 10), -dow);
}

/**
 * Expected admission for the k-th person in line (§4.2): smallest w in 1..H with places_remaining + O(w) ≥ k;
 * date = Monday of the current UTC week + 7 × w; null beyond the horizon ("We don't have a date yet").
 */
export function expectedAdmissionOn(k: number, placesRemaining: number, forecast: Forecast, todayIso: string): string | null {
  if (k <= placesRemaining) return weekStart(todayIso);
  for (const w of forecast.weeks) {
    if (placesRemaining + w.cumulativePlaces >= k) return addDays(weekStart(todayIso), 7 * w.horizonWeek);
  }
  return null;
}

/** Published wait (C7, I-4): never earlier than computed; staff may only lengthen it. */
export function publishedWait(computed: string | null, staffSet: string | null): string | null {
  if (computed === null) return staffSet;
  if (staffSet === null) return computed;
  return staffSet > computed ? staffSet : computed;
}

/** D-41 slip notice: later than last told by more than the threshold, or now unknown. */
export function hasSlipped(lastTold: string | null, next: string | null, slipNotifyDays: number): boolean {
  if (lastTold === null) return false;
  if (next === null) return true;
  return next > addDays(lastTold, slipNotifyDays);
}

export interface WaitlistMember {
  membershipId: string;
  waitlistedAt: string;
  subFieldIds: string[];
}

/** Promotion order (§4.2): first_come by waitlisted_at; sub_field_need puts members in the gap sub-fields first. */
export function waitlistOrder<T extends WaitlistMember>(members: readonly T[], rule: WaitlistOrderRule, gapSubFieldIds: readonly string[]): T[] {
  const byTime = (a: WaitlistMember, b: WaitlistMember) =>
    a.waitlistedAt < b.waitlistedAt ? -1 : a.waitlistedAt > b.waitlistedAt ? 1 : a.membershipId < b.membershipId ? -1 : 1;
  if (rule === 'first_come' || gapSubFieldIds.length === 0) return [...members].sort(byTime);
  const rank = (m: WaitlistMember) => {
    const idx = gapSubFieldIds.findIndex((g) => m.subFieldIds.includes(g));
    return idx < 0 ? gapSubFieldIds.length : idx;
  };
  return [...members].sort((a, b) => rank(a) - rank(b) || byTime(a, b));
}

export interface IntakeDecisionInput {
  target: IntakeStatus;
  placesSet: number;
  placesRecommended: number;
  forecastStatus: ForecastStatus;
  idlePractitionersN: number;
  idleOverrideReason: string | null;
  actorId: string;
  secondApproverId: string | null;
  hasReason: boolean;
}

export type IntakeRefusal = 'forecast_not_current' | 'second_approver_required' | 'idle_override_reason_required' | 'places_invalid' | 'reason_required';

/** §3.1 guards for SetPanelIntake. */
export function checkIntakeDecision(d: IntakeDecisionInput): IntakeRefusal | null {
  if (!d.hasReason) return 'reason_required';
  if (d.target === 'open') {
    if (d.forecastStatus !== 'current') return 'forecast_not_current';
    if (d.placesSet <= 0) return 'places_invalid';
    if (d.idlePractitionersN > 0 && (d.idleOverrideReason === null || d.idleOverrideReason.trim().length < 20)) return 'idle_override_reason_required';
  } else if (d.placesSet !== 0) {
    return 'places_invalid';
  }
  if (d.placesSet > d.placesRecommended && (d.secondApproverId === null || d.secondApproverId === d.actorId)) return 'second_approver_required';
  return null;
}

/** Daily email budget (§4.3 item 3): oldest confirmation first, at most `perDay` per day from `firstDay`. */
export function scheduleNotifications<T extends { confirmedAt: string }>(subs: readonly T[], perDay: number, firstDay: string, alreadyScheduledByDay: Readonly<Record<string, number>> = {}): { sub: T; day: string }[] {
  if (!Number.isInteger(perDay) || perDay < 1) throw new RangeError('The daily waitlist email budget must be a positive integer');
  const sorted = [...subs].sort((a, b) => (a.confirmedAt < b.confirmedAt ? -1 : a.confirmedAt > b.confirmedAt ? 1 : 0));
  const out: { sub: T; day: string }[] = [];
  let day = firstDay;
  let used = alreadyScheduledByDay[day] ?? 0;
  for (const sub of sorted) {
    while (used >= perDay) {
      day = addDays(day, 1);
      used = alreadyScheduledByDay[day] ?? 0;
    }
    out.push({ sub, day });
    used += 1;
  }
  return out;
}

/** ISO 8601 week label `YYYY-Www` of a civil date (15's `GetWeeklyHoursByField` rows). */
export function isoWeekOf(isoDate: string): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86_400_000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Field-level hours from 15's per-engagement rows (engagements mapped to the field through staffing's placements). */
export function fieldHours(rows: readonly { engagementId: string; isoWeek: string; workedSeconds: number; practitioners: number }[], engagementIds: ReadonlySet<string>): { byWeek: Map<string, number>; medianPerActive: number | null } {
  const byWeek = new Map<string, number>();
  const perActive: number[] = [];
  for (const r of rows) {
    if (!engagementIds.has(r.engagementId)) continue;
    byWeek.set(r.isoWeek, (byWeek.get(r.isoWeek) ?? 0) + r.workedSeconds);
    if (r.practitioners > 0) perActive.push(Math.floor(r.workedSeconds / r.practitioners));
  }
  perActive.sort((a, b) => a - b);
  const mid = Math.floor(perActive.length / 2);
  const medianPerActive = perActive.length === 0 ? null : perActive.length % 2 ? (perActive[mid] as number) : Math.floor(((perActive[mid - 1] as number) + (perActive[mid] as number)) / 2);
  return { byWeek, medianPerActive };
}
