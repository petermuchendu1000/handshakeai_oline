/**
 * Work-First Intake (C7, 14 §3.1–§3.3, §4.2): the forecast method `wfi-1.0`, the recommended places, the
 * expected waits and the waitlist order. Pure: callers pass the demand schedule, history and parameters.
 */
import { addDays } from './matching';

export const FORECAST_METHOD_VERSION = 'wfi-1.0';
export type IntakeStatus = 'open' | 'waitlist_only' | 'closed';
export type ForecastStatus = 'current' | 'stale' | 'none';
export type WaitlistOrderRule = 'first_come' | 'sub_field_need';

/**
 * The parameters wfi-1.0 reads (§4.2). Three of them are `null`-able, and that is load-bearing rather than
 * convenience: `C7.pipeline_only_places_fraction`, `staffing.availability_factor_floor_bps` and
 * `staffing.availability_factor_min_n` have no value in any document and are deliberately not seeded
 * (`supabase/migrations/20261009000600…` and `…20261010400300…` both say so), so a reader that demands all of
 * them up front fails `PLATFORM.PARAMETER_MISSING` on every run and no forecast is ever computed. Each is needed
 * only on the branch that uses it, so the caller reads it only there — `needsPipelineOnlyFraction` and
 * `hasMeasuredAvailability` say which branch is live — and passes `null` otherwise. Passing `null` on a branch
 * that does need the value throws rather than substituting a number nobody decided.
 */
export interface ForecastParameters {
  horizonWeeks: number; // C7.forecast_horizon_weeks
  lookaheadWeeks: number; // C7.intake_lookahead_weeks
  pipelineOnlyPlacesFractionBps: number | null; // C7.pipeline_only_places_fraction (bps); only when S(w) = 0 ∀w
  availabilityFactorFloorBps: number | null; // only clamps a MEASURED α
  availabilityFactorDefaultBps: number;
  availabilityFactorMinN: number | null; // only compared against a MEASURED α's cohort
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
  /** h_med. `null` when the panel has neither worked history nor declared member hours to derive it from. */
  medianWeeklySecondsPerActive: number | null;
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

/**
 * Whether any member carries the actual ÷ declared history α is measured from (§4.2). With none, α is the
 * default by definition — `staffing.availability_factor_floor_bps` has nothing to clamp and
 * `staffing.availability_factor_min_n` nothing to compare — so the caller need not read either.
 */
export function hasMeasuredAvailability(members: readonly MemberCapacity[]): boolean {
  return members.some((m) => m.actualOverDeclaredBps !== null);
}

export function availabilityFactorBps(members: readonly MemberCapacity[], p: ForecastParameters): number {
  const history = members.map((m) => m.actualOverDeclaredBps).filter((x): x is number => x !== null);
  if (history.length === 0) return p.availabilityFactorDefaultBps;
  if (p.availabilityFactorMinN === null || p.availabilityFactorFloorBps === null) {
    throw new RangeError('A measured availability factor needs staffing.availability_factor_min_n and _floor_bps (14 §4.2 α); neither has a decided value, so the caller must not claim a measurement without them');
  }
  if (history.length < p.availabilityFactorMinN) return p.availabilityFactorDefaultBps;
  return Math.min(10_000, Math.max(p.availabilityFactorFloorBps, median(history) as number));
}

/**
 * Whether the horizon's demand is pipeline-only, so `C7.pipeline_only_places_fraction` is needed (§4.2 P(w):
 * "if S(w) = 0 for every w, P is multiplied by `C7.pipeline_only_places_fraction`"; §9 "Pipeline-only demand").
 * Pass the same weeks `computeForecast` will see, already cut to the horizon.
 */
export function needsPipelineOnlyFraction(weeks: readonly WeekDemand[]): boolean {
  return !weeks.some((w) => w.signedSowSeconds > 0) && weeks.some((w) => w.pipelineWeightedSeconds > 0);
}

/** wfi-1.0 (14 §4.2). No signed SOW and no pipeline in the horizon ⇒ `none`: intake waitlist only (X9). */
export function computeForecast(inputs: ForecastInputs, p: ForecastParameters): Forecast {
  const weeks = inputs.weeks.slice(0, p.horizonWeeks);
  const hasSow = weeks.some((w) => w.signedSowSeconds > 0);
  const hasPipeline = weeks.some((w) => w.pipelineWeightedSeconds > 0);
  if (!hasSow && !hasPipeline) return { status: 'none', weeks: [], placesRecommended: 0 };
  if (!hasSow && p.pipelineOnlyPlacesFractionBps === null) {
    throw new RangeError('A pipeline-only horizon needs C7.pipeline_only_places_fraction (14 §4.2 P(w)); it has no decided value, so the caller must read it rather than let a fraction be assumed');
  }
  const alpha = availabilityFactorBps(inputs.members, p);
  const declaredMedian = median(inputs.members.map((m) => m.declaredWeeklySeconds));
  /**
   * h_med (§4.2): "median worked weekly hours per active member, trailing 8 weeks (fallback α × median
   * declared)". A panel with no worked history AND no declared member hours — every new panel — has neither, so
   * h_med is unknown. This used to read `Math.max(1, … ?? 0)`, substituting ONE SECOND, which turns
   * N(w) = (D(w) − C(w)) ÷ h_med into the gap expressed in seconds: measured on the seeded world, 20 hours a
   * week of signed demand on an empty panel recommended 72,000 places, and A-05 would have put that number in
   * front of supply ops as "recommended". §4.2 fails closed — "a recommendation is never above zero without a
   * forecast" — and no document gives an assumed hours-per-practitioner for a panel with no history, so with no
   * basis for h_med there is no basis for places: N(w) is 0, h_med is recorded as unknown rather than as a
   * number nobody computed, and opening places runs through the second approver holding `intake:approve` that
   * §3.1 and §4.2 already require above the recommendation. The demand, capacity and published-wait figures are
   * unaffected: the demand is real, which is the whole point of Work-First Intake.
   */
  const declaredFallback = declaredMedian === null ? null : Math.floor((declaredMedian * alpha) / 10_000);
  const hMedOrNull = inputs.medianWorkedWeeklySeconds ?? declaredFallback;
  const hMed = hMedOrNull !== null && hMedOrNull > 0 ? hMedOrNull : null;
  let cumulative = 0;
  const out: ForecastWeek[] = weeks.map((w, i) => {
    // `?? 0` is unreachable: the guard above refuses a pipeline-only horizon without the fraction, and when
    // `hasSow` is false and no week carries pipeline seconds the product is 0 whatever fraction is used.
    const pipeline = hasSow ? w.pipelineWeightedSeconds : Math.floor((w.pipelineWeightedSeconds * (p.pipelineOnlyPlacesFractionBps ?? 0)) / 10_000);
    const demand = w.signedSowSeconds + pipeline;
    const weekEnd = addDays(w.weekOn, 6);
    const declared = inputs.members
      .filter((m) => (m.availableFromOn === null || m.availableFromOn <= weekEnd) && (m.pausedUntil === null || m.pausedUntil < w.weekOn))
      .reduce((sum, m) => sum + m.declaredWeeklySeconds, 0);
    const capacity = Math.floor((declared * alpha) / 10_000);
    const n = hMed === null ? 0 : Math.max(0, Math.floor((demand - capacity) / hMed));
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
