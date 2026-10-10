/**
 * Benchmark rules (23 §3.6, §4.7; invariants CNT-7, CNT-8). Pure.
 *
 * Rank bands, not single ranks (P3): rows whose confidence intervals overlap the best row share band 1, the next
 * group band 2, and so on, so a leaderboard never implies a difference the data cannot support.
 */

export interface ScoringMetric {
  readonly key: string;
  readonly label: string;
  readonly higherIsBetter: boolean;
  readonly hasCi: boolean;
}

/** `scoring_spec.metrics` is either an object keyed by metric or an array of metric objects (both are accepted). */
export function parseScoringSpec(spec: Readonly<Record<string, unknown>>): ScoringMetric[] {
  const metrics = spec['metrics'];
  const out: ScoringMetric[] = [];
  if (Array.isArray(metrics)) {
    for (const m of metrics) {
      if (m === null || typeof m !== 'object') continue;
      const r = m as Record<string, unknown>;
      const key = String(r['key'] ?? '');
      if (key === '') continue;
      out.push({ key, label: String(r['label'] ?? key), higherIsBetter: r['direction'] !== 'lower_is_better' && r['higher_is_better'] !== false, hasCi: r['has_ci'] !== false });
    }
    return out;
  }
  if (metrics !== null && typeof metrics === 'object') {
    for (const [key, raw] of Object.entries(metrics as Record<string, unknown>)) {
      const r = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      out.push({ key, label: String(r['label'] ?? key), higherIsBetter: r['direction'] !== 'lower_is_better' && r['higher_is_better'] !== false, hasCi: r['has_ci'] !== false });
    }
  }
  return out;
}

export interface ResultCheckInput {
  readonly metricKey: string;
  readonly value: string;
  readonly ciLow: string | null;
  readonly ciHigh: string | null;
  readonly nItems: number;
  readonly nRaters: number | null;
  readonly subjectKind: 'model' | 'expert_panel' | 'expert_ceiling' | 'baseline';
}

export type ResultCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'metric_unknown' | 'n_too_small' | 'ci_invalid' | 'ci_required' | 'raters_too_few' };

/** The guards of §3.6 draft → draft: metric in the spec, CI bounds valid, n above the minimum, expert n ≥ 5. */
export function checkResult(row: ResultCheckInput, spec: readonly ScoringMetric[], limits: { minNItems: number; minRaters: number }): ResultCheck {
  const metric = spec.find((m) => m.key === row.metricKey);
  if (metric === undefined) return { ok: false, reason: 'metric_unknown' };
  if (row.nItems < limits.minNItems) return { ok: false, reason: 'n_too_small' };
  if (metric.hasCi && (row.ciLow === null || row.ciHigh === null)) return { ok: false, reason: 'ci_required' };
  if (row.ciLow !== null && row.ciHigh !== null) {
    const low = Number(row.ciLow);
    const high = Number(row.ciHigh);
    const value = Number(row.value);
    if (!(low <= value && value <= high)) return { ok: false, reason: 'ci_invalid' };
  }
  if ((row.subjectKind === 'expert_panel' || row.subjectKind === 'expert_ceiling') && (row.nRaters ?? 0) < limits.minRaters) {
    return { ok: false, reason: 'raters_too_few' };
  }
  return { ok: true };
}

export interface BandableRow {
  readonly value: string;
  readonly ciLow: string | null;
  readonly ciHigh: string | null;
}

/**
 * Rank bands (§4.7): rows are ordered best first, then a new band starts at the first row whose interval does not
 * overlap the band leader's. A row with no interval is treated as a point, so it overlaps only an interval
 * containing it.
 */
export function rankBands<T extends BandableRow>(rows: readonly T[], higherIsBetter: boolean): (T & { rankBand: number })[] {
  const ordered = [...rows].sort((a, b) => (higherIsBetter ? Number(b.value) - Number(a.value) : Number(a.value) - Number(b.value)));
  const out: (T & { rankBand: number })[] = [];
  let band = 0;
  let leader: BandableRow | null = null;
  for (const row of ordered) {
    if (leader === null || !overlaps(leader, row)) {
      band += 1;
      leader = row;
    }
    out.push({ ...row, rankBand: band });
  }
  return out;
}

function bounds(row: BandableRow): { low: number; high: number } {
  const value = Number(row.value);
  return { low: row.ciLow === null ? value : Number(row.ciLow), high: row.ciHigh === null ? value : Number(row.ciHigh) };
}

export function overlaps(a: BandableRow, b: BandableRow): boolean {
  const x = bounds(a);
  const y = bounds(b);
  return x.low <= y.high && y.low <= x.high;
}

/** Humans are suppressed below the rater floor (00 §4): the row keeps its value but not the rater count. */
export function suppressRaters(nRaters: number | null, minRaters: number): number | null {
  return nRaters !== null && nRaters >= minRaters ? nRaters : null;
}

export type PublishCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'method_unpublished' | 'client_data_consent_required' | 'same_approver' | 'no_results' };

/** The guards of §3.6 draft → published (D-80 for the client-data dataset, CNT-8). */
export function checkPublish(input: {
  readonly methodDocumentPublished: boolean;
  readonly usesClientData: boolean;
  readonly isDatasetPublic: boolean;
  readonly clientConsentCount: number;
  readonly authorUserId: string | null;
  readonly approverUserId: string;
  readonly resultCount: number;
}): PublishCheck {
  if (!input.methodDocumentPublished) return { ok: false, reason: 'method_unpublished' };
  if (input.usesClientData && input.isDatasetPublic && input.clientConsentCount < 1) return { ok: false, reason: 'client_data_consent_required' };
  if (input.authorUserId === null || input.authorUserId === input.approverUserId) return { ok: false, reason: 'same_approver' };
  if (input.resultCount < 1) return { ok: false, reason: 'no_results' };
  return { ok: true };
}
