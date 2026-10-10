/**
 * Demand the lab has committed to buy, per field and per ISO week (13 §5.2 `ListDemandSchedule`; 14 §4.2 forecast
 * method `wfi-1.0`, where S(w) is "signed-SOW hours for the panel's field in week w"). Pure.
 *
 * The seam this file sits on is narrow on purpose. 14's forecast is D(w) = S(w) + P(w): signed hours plus weighted
 * pipeline hours. 13 owns both sources but only one of them is knowable today:
 *
 * - **S(w)** is a fact 13 holds: an engagement on a project whose SOW is signed states its places and its hours per
 *   week, so the weekly seconds it commits to a field are arithmetic, not an estimate.
 * - **P(w)** is Σ probability × hours over pipeline deals, and the probability weights are owned "per D-38", which
 *   is still an open decision (who owns them, Sales or Finance). So 13 publishes the *unweighted* pipeline hours it
 *   really holds — an unsigned SOW's engagements — and says the weighting is unavailable, rather than inventing a
 *   weight. A made-up weight would move `new_places_forecast`, and a made-up zero would read as "this panel needs
 *   nobody" and close intake against C7 (Work-First Intake).
 *
 * Unknown never collides with zero. An engagement whose `places_count` is null (a "Limited intake" listing that
 * hides the number) contributes no seconds and is counted in `engagementsWithUnknownPlaces`, so a figure that is
 * only a floor is visibly a floor instead of passing for the whole demand.
 */

const DAY_MS = 86_400_000;

function dayNumber(isoDate: string): number {
  return Math.floor(Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) / DAY_MS);
}

/** `isoDate` shifted by whole days, as a civil date. */
export function addDays(isoDate: string, days: number): string {
  return new Date((dayNumber(isoDate) + days) * DAY_MS).toISOString().slice(0, 10);
}

/** Monday (UTC) of the ISO week containing `isoDate`, matching `staffing.demand_forecasts.week_on`. */
export function weekStart(isoDate: string): string {
  const dow = (new Date(`${isoDate.slice(0, 10)}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(isoDate, -dow);
}

/** The Mondays of `weeks` ISO weeks starting with the week containing `today`. */
export function weekWindow(today: string, weeks: number): string[] {
  const first = weekStart(today);
  return Array.from({ length: weeks }, (_, i) => addDays(first, 7 * i));
}

/** One engagement's demand contribution: its field, its weekly commitment and the weeks it runs. */
export interface DemandEngagement {
  readonly fieldId: string;
  /** Null when the listing hides the number of places: the hours it buys are unknown, not zero. */
  readonly placesCount: number | null;
  readonly hoursPerWeekMin: number;
  readonly expectedStartOn: string;
  readonly expectedEndOn: string;
}

export interface DemandWeekRow {
  readonly fieldId: string;
  readonly weekOn: string;
  readonly signedSowSeconds: number;
  /** Σ probability × hours. Always 0 until D-38 settles the weights; `pipelineSeconds` carries the real hours. */
  readonly pipelineWeightedSeconds: number;
  readonly pipelineSeconds: number;
  readonly engagementsCounted: number;
  readonly engagementsWithUnknownPlaces: number;
}

/** True when the engagement is running in the ISO week beginning `weekOn` (any overlap counts). */
function runsInWeek(e: DemandEngagement, weekOn: string): boolean {
  return e.expectedStartOn <= addDays(weekOn, 6) && e.expectedEndOn >= weekOn;
}

/**
 * The weekly demand one project's engagements place on each field.
 *
 * `signed` says whether the project's SOW is signed: signed hours are S(w), everything else is pipeline. A signed
 * row's `pipelineWeightedSeconds` is 0 because it is a fact that a signed SOW contributes nothing to the pipeline —
 * not because the pipeline is unknown.
 */
export function demandWeeks(engagements: readonly DemandEngagement[], weeks: readonly string[], signed: boolean): DemandWeekRow[] {
  const rows = new Map<string, DemandWeekRow>();
  for (const weekOn of weeks) {
    for (const e of engagements) {
      if (!runsInWeek(e, weekOn)) continue;
      const key = `${e.fieldId}|${weekOn}`;
      const seconds = e.placesCount === null ? 0 : e.placesCount * e.hoursPerWeekMin * 3600;
      const prev = rows.get(key) ?? { fieldId: e.fieldId, weekOn, signedSowSeconds: 0, pipelineWeightedSeconds: 0, pipelineSeconds: 0, engagementsCounted: 0, engagementsWithUnknownPlaces: 0 };
      rows.set(key, {
        ...prev,
        signedSowSeconds: prev.signedSowSeconds + (signed ? seconds : 0),
        pipelineSeconds: prev.pipelineSeconds + (signed ? 0 : seconds),
        engagementsCounted: prev.engagementsCounted + (e.placesCount === null ? 0 : 1),
        engagementsWithUnknownPlaces: prev.engagementsWithUnknownPlaces + (e.placesCount === null ? 1 : 0),
      });
    }
  }
  return [...rows.values()].sort((a, b) => (a.fieldId === b.fieldId ? a.weekOn.localeCompare(b.weekOn) : a.fieldId.localeCompare(b.fieldId)));
}
