/**
 * Parameter reads for Work commands and queries (00 §12.3, I20): numbers only, failing closed with
 * PLATFORM.PARAMETER_MISSING. Every N value this module uses is a `work.*` parameter (15 §10.3).
 */
import { fail, ok, type Instant, type ParameterReader, type Result } from '@pantheons/kernel';

export type WorkParameter =
  | 'work.reservation_window_minutes'
  | 'work.reservation_warning_minutes'
  | 'work.reservation_extend_minutes'
  | 'work.qualification_reservation_days'
  | 'work.max_active_briefs_per_engagement'
  | 'work.idle_hold_minutes'
  | 'work.heartbeat_interval_seconds'
  | 'work.heartbeat_timeout_seconds'
  | 'work.heartbeat_grace_seconds'
  | 'work.clock_skew_tolerance_seconds'
  | 'work.draft_lease_ttl_seconds'
  | 'work.autosave_debounce_ms'
  | 'work.autosave_dirty_interval_seconds'
  | 'work.offline_detect_seconds'
  | 'work.device_draft_ttl_days'
  | 'work.returned_draft_retention_days'
  | 'work.time_correction_review_threshold_bps'
  | 'work.time_correction_review_business_days'
  | 'work.offline_submission_grace_minutes'
  | 'work.offline_submission_max_age_hours'
  | 'work.problem_report_ack_business_hours'
  | 'work.outage_credit_max_minutes'
  | 'work.max_answer_bytes'
  | 'work.eligibility_max_staleness_seconds'
  | 'work.import_inline_max_rows';

type Ctx = { readonly getParameter: ParameterReader['getParameter']; readonly now: Instant };

export async function readNumber(ctx: Ctx, key: WorkParameter): Promise<Result<number>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  return typeof value === 'number' && Number.isFinite(value) ? ok(value) : fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
}

export async function readNumbers<const K extends WorkParameter>(ctx: Ctx, keys: readonly K[]): Promise<Result<Record<K, number>>> {
  const out = {} as Record<K, number>;
  for (const key of keys) {
    const value = await readNumber(ctx, key);
    if (!value.ok) return value;
    out[key] = value.value;
  }
  return ok(out);
}

/**
 * `work.time_added_note_threshold_minutes` has no default ("never required", D-06) and is not seeded; when it is
 * absent the note is optional. Any other value is read as minutes.
 */
export async function noteThresholdMinutes(ctx: Ctx): Promise<number | null> {
  const resolved = await ctx.getParameter<unknown>('work.time_added_note_threshold_minutes', ctx.now);
  return resolved.ok && typeof resolved.value.value === 'number' ? resolved.value.value : null;
}
