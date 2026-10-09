/** SQL for protective locks, Protected Assignments and welfare (25 §2.2.11–§2.2.19). */
import type { DbTransaction } from '@pantheons/kernel';
import type { ConsentRow } from '../domain/consent';
import { at, atReq, guarded, sql } from './db';

// ---- Protective locks ---------------------------------------------------------------------------------------------

export interface LockRow {
  readonly id: string;
  readonly practitionerId: string;
  readonly trigger: 'self_report' | 'staff_confirmed_takeover';
  readonly status: 'active' | 'confirmed' | 'released';
  readonly signalId: string | null;
  readonly appliedBy: string;
  readonly appliedAt: string;
  readonly notifyClockId: string;
  readonly notifiedMessageId: string | null;
  readonly reviewClockId: string;
  readonly reviewedBy: string | null;
  readonly reviewOutcome: string | null;
  readonly recoveryRequirements: string[];
  readonly releasedAt: string | null;
}

type LockSql = { id: string; practitioner_id: string; trigger: LockRow['trigger']; status: LockRow['status']; signal_id: string | null; applied_by: string; applied_at: Date; notify_clock_id: string; notified_message_id: string | null; review_clock_id: string; reviewed_by: string | null; review_outcome: string | null; recovery_requirements: string[]; released_at: Date | null };
const LOCK_COLS = `id, practitioner_id, trigger, status, signal_id, applied_by, applied_at, notify_clock_id, notified_message_id, review_clock_id, reviewed_by, review_outcome, recovery_requirements, released_at`;
const toLock = (r: LockSql): LockRow => ({ id: r.id, practitionerId: r.practitioner_id, trigger: r.trigger, status: r.status, signalId: r.signal_id, appliedBy: r.applied_by, appliedAt: atReq(r.applied_at), notifyClockId: r.notify_clock_id, notifiedMessageId: r.notified_message_id, reviewClockId: r.review_clock_id, reviewedBy: r.reviewed_by, reviewOutcome: r.review_outcome, recoveryRequirements: r.recovery_requirements, releasedAt: at(r.released_at) });

export async function findLock(tx: DbTransaction, id: string): Promise<LockRow | null> {
  const rows = await sql(tx).unsafe<LockSql[]>(`select ${LOCK_COLS} from ops.protective_locks where id = $1`, [id]);
  return rows[0] ? toLock(rows[0]) : null;
}

export async function openLockOf(tx: DbTransaction, practitionerId: string): Promise<LockRow | null> {
  const rows = await sql(tx).unsafe<LockSql[]>(`select ${LOCK_COLS} from ops.protective_locks where practitioner_id = $1 and status in ('active','confirmed')`, [practitionerId]);
  return rows[0] ? toLock(rows[0]) : null;
}

export async function listLocks(tx: DbTransaction, limit: number): Promise<LockRow[]> {
  const rows = await sql(tx).unsafe<LockSql[]>(`select ${LOCK_COLS} from ops.protective_locks order by (status = 'released'), applied_at desc limit $1`, [limit]);
  return rows.map(toLock);
}

export async function locksOf(tx: DbTransaction, practitionerId: string): Promise<LockRow[]> {
  const rows = await sql(tx).unsafe<LockSql[]>(`select ${LOCK_COLS} from ops.protective_locks where practitioner_id = $1 order by applied_at`, [practitionerId]);
  return rows.map(toLock);
}

export async function lockByNotifyMessageSubject(tx: DbTransaction, lockId: string): Promise<LockRow | null> {
  return findLock(tx, lockId);
}

export async function insertLock(writer: DbTransaction, l: { id: string; practitionerId: string; trigger: string; signalId: string | null; appliedBy: string; appliedDrId: string; notifyClockId: string; reviewClockId: string }) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    insert into ops.protective_locks (id, practitioner_id, trigger, status, signal_id, applied_by, applied_at, applied_dr_id, notify_clock_id, review_clock_id)
    values (${l.id}::uuid, ${l.practitionerId}::uuid, ${l.trigger}, 'active', ${l.signalId}::uuid, ${l.appliedBy}::uuid, now(), ${l.appliedDrId}::uuid, ${l.notifyClockId}::uuid, ${l.reviewClockId}::uuid)
    returning id`);
}

export async function updateLock(writer: DbTransaction, id: string, expected: LockRow['status'], set: Record<string, unknown>) {
  const cols = Object.keys(set);
  const assignments = cols.map((k, i) => (k === 'recovery_requirements' ? `${k} = $${i + 3}::text[]` : `${k} = $${i + 3}`)).join(', ');
  return guarded(writer, (s) => s.unsafe<{ id: string }[]>(`update ops.protective_locks set ${assignments} where id = $1 and status = $2 returning id`, [id, expected, ...cols.map((k) => set[k])] as never[]));
}

// ---- Protected Assignments --------------------------------------------------------------------------------------

export async function activeCategories(tx: DbTransaction): Promise<{ categoryKey: string; labelKey: string; descriptionKey: string; severity: 'moderate' | 'high' | 'severe'; requiredTrainingModuleKey: string | null }[]> {
  const rows = await sql(tx)<{ category_key: string; label_key: string; description_key: string; severity: 'moderate' | 'high' | 'severe'; required_training_module_key: string | null }[]>`
    select category_key, label_key, description_key, severity, required_training_module_key from ops.protected_categories where status = 'active' order by severity, category_key`;
  return rows.map((r) => ({ categoryKey: r.category_key, labelKey: r.label_key, descriptionKey: r.description_key, severity: r.severity, requiredTrainingModuleKey: r.required_training_module_key }));
}

export async function latestConsent(tx: DbTransaction, practitionerId: string): Promise<(ConsentRow & { recordedAt: string }) | null> {
  const rows = await sql(tx)<{ version_no: number; status: ConsentRow['status']; categories: string[]; personal_daily_cap_seconds: number | null; personal_weekly_cap_seconds: number | null; warn_before_each: boolean; recorded_at: Date }[]>`
    select version_no, status, categories, personal_daily_cap_seconds, personal_weekly_cap_seconds, warn_before_each, recorded_at
      from ops.protected_consents where practitioner_id = ${practitionerId} order by version_no desc limit 1`;
  const r = rows[0];
  return r ? { versionNo: r.version_no, status: r.status, categories: r.categories, personalDailyCapSeconds: r.personal_daily_cap_seconds, personalWeeklyCapSeconds: r.personal_weekly_cap_seconds, warnBeforeEach: r.warn_before_each, recordedAt: atReq(r.recorded_at) } : null;
}

export async function insertConsent(writer: DbTransaction, practitionerId: string, row: ConsentRow & { action: string }, documentVersionId: string, sourcePageId: string) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    insert into ops.protected_consents (practitioner_id, version_no, action, status, categories, personal_daily_cap_seconds, personal_weekly_cap_seconds, warn_before_each, consent_document_version_id, source_page_id)
    values (${practitionerId}::uuid, ${row.versionNo}, ${row.action}, ${row.status}, ${row.categories as string[]}::text[], ${row.personalDailyCapSeconds}, ${row.personalWeeklyCapSeconds}, ${row.warnBeforeEach}, ${documentVersionId}::uuid, ${sourcePageId})
    returning id`);
}

export async function lastConsentDocument(tx: DbTransaction, practitionerId: string): Promise<string | null> {
  const rows = await sql(tx)<{ d: string }[]>`select consent_document_version_id as d from ops.protected_consents where practitioner_id = ${practitionerId} order by version_no desc limit 1`;
  return rows[0]?.d ?? null;
}

export async function exposureBetween(tx: DbTransaction, practitionerId: string, from: string, to: string): Promise<number> {
  const rows = await sql(tx)<{ s: string }[]>`
    select coalesce(sum(e.focused_seconds), 0)::text as s from ops.exposure_session_entries e
     where e.practitioner_id = ${practitionerId} and e.exposure_on between ${from}::date and ${to}::date
       and not exists (select 1 from ops.exposure_session_entries c where c.corrects_entry_id = e.id)`;
  return Number(rows[0]?.s ?? 0);
}

export async function entryForSession(tx: DbTransaction, workSessionId: string): Promise<{ id: string; practitionerId: string; focusedSeconds: number; exposureOn: string; latestId: string; latestSeconds: number } | null> {
  const rows = await sql(tx)<{ id: string; practitioner_id: string; focused_seconds: number; exposure_on: string }[]>`
    select id, practitioner_id, focused_seconds, exposure_on::text as exposure_on from ops.exposure_session_entries where work_session_id = ${workSessionId} and corrects_entry_id is null`;
  const r = rows[0];
  if (!r) return null;
  // Follow the correction chain to its latest entry.
  let latestId = r.id;
  let latestSeconds = r.focused_seconds;
  for (let i = 0; i < 50; i += 1) {
    const next = await sql(tx)<{ id: string; focused_seconds: number }[]>`select id, focused_seconds from ops.exposure_session_entries where corrects_entry_id = ${latestId}`;
    if (!next[0]) break;
    latestId = next[0].id;
    latestSeconds = next[0].focused_seconds;
  }
  return { id: r.id, practitionerId: r.practitioner_id, focusedSeconds: r.focused_seconds, exposureOn: r.exposure_on, latestId, latestSeconds };
}

export async function insertExposureEntry(
  writer: DbTransaction,
  e: { workSessionId: string; practitionerId: string; labOrgId: string; engagementId: string; briefId: string | null; categoryKeys: readonly string[]; focusedSeconds: number; exposureOn: string; correctsEntryId: string | null },
) {
  return guarded(writer, (s) =>
    e.correctsEntryId === null
      ? s<{ id: string }[]>`
          insert into ops.exposure_session_entries (work_session_id, practitioner_id, lab_org_id, engagement_id, brief_id, category_keys, focused_seconds, exposure_on, corrects_entry_id)
          values (${e.workSessionId}::uuid, ${e.practitionerId}::uuid, ${e.labOrgId}::uuid, ${e.engagementId}::uuid, ${e.briefId}::uuid, ${e.categoryKeys as string[]}::text[], ${e.focusedSeconds}, ${e.exposureOn}::date, null)
          on conflict (work_session_id) where corrects_entry_id is null do nothing returning id`
      : s<{ id: string }[]>`
          insert into ops.exposure_session_entries (work_session_id, practitioner_id, lab_org_id, engagement_id, brief_id, category_keys, focused_seconds, exposure_on, corrects_entry_id)
          values (${e.workSessionId}::uuid, ${e.practitionerId}::uuid, ${e.labOrgId}::uuid, ${e.engagementId}::uuid, ${e.briefId}::uuid, ${e.categoryKeys as string[]}::text[], ${e.focusedSeconds}, ${e.exposureOn}::date, ${e.correctsEntryId}::uuid)
          returning id`,
  );
}

/** Rebuilds one day's counter from the entries (projection, 25 §2.2.16). */
export async function refreshCounter(writer: DbTransaction, practitionerId: string, day: string): Promise<{ seconds: number; capReachedDailyAt: string | null; capReachedWeeklyAt: string | null }> {
  const rows = await sql(writer)<{ exposure_seconds: number; cap_reached_daily_at: Date | null; cap_reached_weekly_at: Date | null }[]>`
    insert into ops.exposure_counters (practitioner_id, exposure_on, exposure_seconds, session_count, updated_at)
    select ${practitionerId}::uuid, ${day}::date, coalesce(sum(e.focused_seconds), 0)::int, count(*)::int, now()
      from ops.exposure_session_entries e
     where e.practitioner_id = ${practitionerId}::uuid and e.exposure_on = ${day}::date
       and not exists (select 1 from ops.exposure_session_entries c where c.corrects_entry_id = e.id)
    on conflict (practitioner_id, exposure_on) do update set exposure_seconds = excluded.exposure_seconds, session_count = excluded.session_count, updated_at = now()
    returning exposure_seconds, cap_reached_daily_at, cap_reached_weekly_at`;
  const r = rows[0];
  return { seconds: r?.exposure_seconds ?? 0, capReachedDailyAt: at(r?.cap_reached_daily_at ?? null), capReachedWeeklyAt: at(r?.cap_reached_weekly_at ?? null) };
}

export async function weekCapAlreadyReached(tx: DbTransaction, practitionerId: string, weekStart: string, weekEnd: string): Promise<boolean> {
  const rows = await sql(tx)<{ n: number }[]>`select count(*)::int as n from ops.exposure_counters where practitioner_id = ${practitionerId} and exposure_on between ${weekStart}::date and ${weekEnd}::date and cap_reached_weekly_at is not null`;
  return (rows[0]?.n ?? 0) > 0;
}

export async function markCapReached(writer: DbTransaction, practitionerId: string, day: string, period: 'day' | 'week') {
  return period === 'day'
    ? sql(writer)`update ops.exposure_counters set cap_reached_daily_at = now() where practitioner_id = ${practitionerId} and exposure_on = ${day}::date and cap_reached_daily_at is null`
    : sql(writer)`update ops.exposure_counters set cap_reached_weekly_at = now() where practitioner_id = ${practitionerId} and exposure_on = ${day}::date and cap_reached_weekly_at is null`;
}

export async function overridesFor(tx: DbTransaction, engagementId: string, categoryKeys: readonly string[], atInstant: string): Promise<{ daily: number[]; weekly: number[] }> {
  const rows = await sql(tx)<{ daily_cap_seconds: number | null; weekly_cap_seconds: number | null }[]>`
    select daily_cap_seconds, weekly_cap_seconds from ops.exposure_cap_overrides
     where engagement_id = ${engagementId} and status = 'approved' and effective_from <= ${atInstant}::timestamptz
       and (category_key is null or category_key = any (${categoryKeys as string[]}::text[]))`;
  return { daily: rows.flatMap((r) => (r.daily_cap_seconds === null ? [] : [r.daily_cap_seconds])), weekly: rows.flatMap((r) => (r.weekly_cap_seconds === null ? [] : [r.weekly_cap_seconds])) };
}

export interface OverrideRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly engagementId: string;
  readonly categoryKey: string | null;
  readonly dailyCapSeconds: number | null;
  readonly weeklyCapSeconds: number | null;
  readonly status: string;
  readonly effectiveFrom: string;
  readonly proposedBy: string;
}

export async function findOverride(tx: DbTransaction, id: string): Promise<OverrideRow | null> {
  const rows = await sql(tx)<{ id: string; lab_org_id: string; engagement_id: string; category_key: string | null; daily_cap_seconds: number | null; weekly_cap_seconds: number | null; status: string; effective_from: Date; proposed_by: string }[]>`
    select id, lab_org_id, engagement_id, category_key, daily_cap_seconds, weekly_cap_seconds, status, effective_from, proposed_by from ops.exposure_cap_overrides where id = ${id}`;
  const r = rows[0];
  return r ? { id: r.id, labOrgId: r.lab_org_id, engagementId: r.engagement_id, categoryKey: r.category_key, dailyCapSeconds: r.daily_cap_seconds, weeklyCapSeconds: r.weekly_cap_seconds, status: r.status, effectiveFrom: atReq(r.effective_from), proposedBy: r.proposed_by } : null;
}

export async function listOverrides(tx: DbTransaction): Promise<OverrideRow[]> {
  const rows = await sql(tx)<{ id: string; lab_org_id: string; engagement_id: string; category_key: string | null; daily_cap_seconds: number | null; weekly_cap_seconds: number | null; status: string; effective_from: Date; proposed_by: string }[]>`
    select id, lab_org_id, engagement_id, category_key, daily_cap_seconds, weekly_cap_seconds, status, effective_from, proposed_by from ops.exposure_cap_overrides order by created_at desc limit 200`;
  return rows.map((r) => ({ id: r.id, labOrgId: r.lab_org_id, engagementId: r.engagement_id, categoryKey: r.category_key, dailyCapSeconds: r.daily_cap_seconds, weeklyCapSeconds: r.weekly_cap_seconds, status: r.status, effectiveFrom: atReq(r.effective_from), proposedBy: r.proposed_by }));
}

export async function insertOverride(writer: DbTransaction, o: { labOrgId: string; engagementId: string; categoryKey: string | null; daily: number | null; weekly: number | null; effectiveFrom: string; rationaleSha: string; proposedBy: string }) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    insert into ops.exposure_cap_overrides (lab_org_id, engagement_id, category_key, daily_cap_seconds, weekly_cap_seconds, status, effective_from, rationale_sha256, proposed_by)
    values (${o.labOrgId}::uuid, ${o.engagementId}::uuid, ${o.categoryKey}, ${o.daily}, ${o.weekly}, 'proposed', ${o.effectiveFrom}::timestamptz, ${o.rationaleSha}, ${o.proposedBy}::uuid)
    returning id`);
}

export async function approveOverride(writer: DbTransaction, id: string, approvedBy: string, drId: string, o: OverrideRow) {
  return guarded(writer, async (s) => {
    await s`update ops.exposure_cap_overrides set status = 'superseded'
             where engagement_id = ${o.engagementId}::uuid and status = 'approved' and category_key is not distinct from ${o.categoryKey} and id <> ${id}::uuid`;
    return s<{ id: string }[]>`update ops.exposure_cap_overrides set status = 'approved', approved_by = ${approvedBy}::uuid, dr_id = ${drId}::uuid where id = ${id}::uuid and status = 'proposed' returning id`;
  });
}

export async function rejectOverride(writer: DbTransaction, id: string) {
  return guarded(writer, (s) => s<{ id: string }[]>`update ops.exposure_cap_overrides set status = 'rejected' where id = ${id}::uuid and status = 'proposed' returning id`);
}

// ---- Welfare ----------------------------------------------------------------------------------------------------

export interface WelfareRow {
  readonly id: string;
  readonly ref: string;
  readonly practitionerId: string;
  readonly kind: string;
  readonly sourcePageId: string;
  readonly problemReportId: string | null;
  readonly status: 'open' | 'acknowledged' | 'referred' | 'closed';
  readonly slaClockId: string;
  readonly labOrgId: string | null;
  readonly hasMessage: boolean;
  readonly createdAt: string;
  readonly acknowledgedAt: string | null;
  readonly closedAt: string | null;
}

type WelfareSql = { id: string; ref: string; practitioner_id: string; kind: string; source_page_id: string; problem_report_id: string | null; status: WelfareRow['status']; sla_clock_id: string; lab_org_id: string | null; has_message: boolean; created_at: Date; acknowledged_at: Date | null; closed_at: Date | null };
const WELFARE_COLS = `id, ref, practitioner_id, kind, source_page_id, problem_report_id, status, sla_clock_id, lab_org_id, (message_text is not null) as has_message, created_at, acknowledged_at, closed_at`;
const toWelfare = (r: WelfareSql): WelfareRow => ({ id: r.id, ref: r.ref, practitionerId: r.practitioner_id, kind: r.kind, sourcePageId: r.source_page_id, problemReportId: r.problem_report_id, status: r.status, slaClockId: r.sla_clock_id, labOrgId: r.lab_org_id, hasMessage: r.has_message, createdAt: atReq(r.created_at), acknowledgedAt: at(r.acknowledged_at), closedAt: at(r.closed_at) });

export async function findWelfare(tx: DbTransaction, id: string): Promise<WelfareRow | null> {
  const rows = await sql(tx).unsafe<WelfareSql[]>(`select ${WELFARE_COLS} from ops.welfare_requests where id = $1`, [id]);
  return rows[0] ? toWelfare(rows[0]) : null;
}

export async function welfareByProblemReport(tx: DbTransaction, problemReportId: string): Promise<WelfareRow | null> {
  const rows = await sql(tx).unsafe<WelfareSql[]>(`select ${WELFARE_COLS} from ops.welfare_requests where problem_report_id = $1`, [problemReportId]);
  return rows[0] ? toWelfare(rows[0]) : null;
}

export async function listWelfare(tx: DbTransaction, filter: { practitionerId?: string; openOnly?: boolean; limit: number }): Promise<WelfareRow[]> {
  const rows = await sql(tx).unsafe<WelfareSql[]>(
    `select ${WELFARE_COLS} from ops.welfare_requests where ($1::uuid is null or practitioner_id = $1) and (not $2 or status <> 'closed') order by created_at desc limit $3`,
    [filter.practitionerId ?? null, filter.openOnly ?? false, filter.limit],
  );
  return rows.map(toWelfare);
}

export async function welfareMessage(tx: DbTransaction, id: string): Promise<string | null> {
  const rows = await sql(tx)<{ m: string | null }[]>`select message_text as m from ops.welfare_requests where id = ${id}`;
  return rows[0]?.m ?? null;
}

export async function insertWelfare(writer: DbTransaction, w: { id: string; practitionerId: string; kind: string; sourcePageId: string; problemReportId: string | null; briefId: string | null; labOrgId: string | null; message: string | null; slaClockId: string }) {
  return guarded(writer, (s) => s<{ id: string; ref: string }[]>`
    insert into ops.welfare_requests (id, ref, practitioner_id, kind, source_page_id, problem_report_id, brief_id, lab_org_id, message_text, status, sla_clock_id)
    values (${w.id}::uuid, app.new_ref('WF'), ${w.practitionerId}::uuid, ${w.kind}, ${w.sourcePageId}, ${w.problemReportId}::uuid, ${w.briefId}::uuid, ${w.labOrgId}::uuid, ${w.message}, 'open', ${w.slaClockId}::uuid)
    returning id, ref`);
}

export async function updateWelfare(writer: DbTransaction, id: string, expected: readonly string[], set: Record<string, unknown>) {
  const cols = Object.keys(set);
  const assignments = cols.map((k, i) => `${k} = $${i + 3}`).join(', ');
  return guarded(writer, (s) => s.unsafe<{ id: string }[]>(`update ops.welfare_requests set ${assignments} where id = $1 and status = any($2::text[]) returning id`, [id, expected, ...cols.map((k) => set[k])] as never[]));
}

export interface ReferralRow {
  readonly id: string;
  readonly welfareRequestId: string;
  readonly practitionerId: string;
  readonly status: 'referred' | 'declined_by_practitioner' | 'provider_unavailable';
  readonly mode: string;
  readonly sessionsOffered: number;
  readonly attendanceAttestedAt: string | null;
  readonly referredAt: string;
}

export async function referralsOf(tx: DbTransaction, filter: { practitionerId?: string; welfareRequestId?: string }): Promise<ReferralRow[]> {
  const rows = await sql(tx)<{ id: string; welfare_request_id: string; practitioner_id: string; status: ReferralRow['status']; mode: string; sessions_offered: number; attendance_attested_at: Date | null; referred_at: Date }[]>`
    select id, welfare_request_id, practitioner_id, status, mode, sessions_offered, attendance_attested_at, referred_at from ops.counselling_referrals
     where (${filter.practitionerId ?? null}::uuid is null or practitioner_id = ${filter.practitionerId ?? null}::uuid)
       and (${filter.welfareRequestId ?? null}::uuid is null or welfare_request_id = ${filter.welfareRequestId ?? null}::uuid)
     order by referred_at desc`;
  return rows.map((r) => ({ id: r.id, welfareRequestId: r.welfare_request_id, practitionerId: r.practitioner_id, status: r.status, mode: r.mode, sessionsOffered: r.sessions_offered, attendanceAttestedAt: at(r.attendance_attested_at), referredAt: atReq(r.referred_at) }));
}

export async function insertReferral(writer: DbTransaction, r: { welfareRequestId: string; practitionerId: string; providerKey: string; mode: string; sessionsOffered: number; status: string; referredBy: string }) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    insert into ops.counselling_referrals (welfare_request_id, practitioner_id, provider_key, mode, sessions_offered, status, referred_by, referred_at)
    values (${r.welfareRequestId}::uuid, ${r.practitionerId}::uuid, ${r.providerKey}, ${r.mode}, ${r.sessionsOffered}, ${r.status}, ${r.referredBy}::uuid, now())
    returning id`);
}

export async function updateReferral(writer: DbTransaction, id: string, expected: string, set: Record<string, unknown>) {
  const cols = Object.keys(set);
  const assignments = cols.map((k, i) => `${k} = $${i + 3}`).join(', ');
  return guarded(writer, (s) => s.unsafe<{ id: string }[]>(`update ops.counselling_referrals set ${assignments} where id = $1 and status = $2 returning id`, [id, expected, ...cols.map((k) => set[k])] as never[]));
}

export async function noPenaltyAudits(tx: DbTransaction): Promise<{ periodStartOn: string; periodEndOn: string; result: string; steppedAwayN: number; comparisonN: number }[]> {
  const rows = await sql(tx)<{ period_start_on: string; period_end_on: string; result: string; stepped_away_n: number; comparison_n: number }[]>`
    select period_start_on::text, period_end_on::text, result, stepped_away_n, comparison_n from ops.no_penalty_audits order by period_start_on desc limit 12`;
  return rows.map((r) => ({ periodStartOn: r.period_start_on, periodEndOn: r.period_end_on, result: r.result, steppedAwayN: r.stepped_away_n, comparisonN: r.comparison_n }));
}

export async function exposureByProjectAll(tx: DbTransaction, smallN: number): Promise<{ labOrgId: string; engagementId: string; practitionerCount: number; exposureSeconds: number }[]> {
  const rows = await sql(tx)<{ lab_org_id: string; engagement_id: string; practitioner_count: string; exposure_seconds: string }[]>`select lab_org_id, engagement_id, practitioner_count::text, exposure_seconds::text from ops.exposure_by_project_all(${smallN})`;
  return rows.map((r) => ({ labOrgId: r.lab_org_id, engagementId: r.engagement_id, practitionerCount: Number(r.practitioner_count), exposureSeconds: Number(r.exposure_seconds) }));
}
