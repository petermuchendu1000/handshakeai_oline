/**
 * The quarterly no-penalty audit (25 §2.2.19, §7; C14): stepped-away practitioners versus a comparison group on
 * aggregates only. Below `ops.welfare_small_n` in either group the result is `insufficient_n`. A difference is
 * flagged for human analysis, never an automatic revocation. Pure.
 */
export interface GroupStats {
  readonly n: number;
  readonly reviewApprovalBps: number | null;
  readonly offersPerPractitionerMilli: number | null;
  readonly medianHourlyMinor: number | null;
}

export function noPenaltyResult(stepped: GroupStats, comparison: GroupStats, smallN: number, toleranceBps: number): 'no_difference' | 'difference_found' | 'insufficient_n' {
  if (stepped.n < smallN || comparison.n < smallN) return 'insufficient_n';
  const worse = (a: number | null, b: number | null) => a !== null && b !== null && b > 0 && ((b - a) * 10000) / b > toleranceBps;
  if (worse(stepped.reviewApprovalBps, comparison.reviewApprovalBps) || worse(stepped.offersPerPractitionerMilli, comparison.offersPerPractitionerMilli) || worse(stepped.medianHourlyMinor, comparison.medianHourlyMinor)) {
    return 'difference_found';
  }
  return 'no_difference';
}

/** UTC quarter containing a day: [start, end]. */
export function quarterOf(day: string): { start: string; end: string } {
  const [y, m] = day.split('-').map(Number);
  const q = Math.floor(((m ?? 1) - 1) / 3);
  const start = new Date(Date.UTC(y ?? 1970, q * 3, 1));
  const end = new Date(Date.UTC(y ?? 1970, q * 3 + 3, 0));
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

export function previousQuarter(day: string): { start: string; end: string } {
  const { start } = quarterOf(day);
  const d = new Date(`${start}T00:00:00Z`);
  d.setUTCDate(0);
  return quarterOf(d.toISOString().slice(0, 10));
}
