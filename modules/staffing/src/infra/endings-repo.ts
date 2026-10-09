/** SQL for ending-notice batches, notices, amendments and the SLA-NOTICE clock (14 §2.2; C2). */
import type { DbTransaction } from '@pantheons/kernel';
import { sql } from './db';

export interface BatchRow { id: string; labOrgId: string; projectId: string; engagementId: string | null; scope: 'project' | 'cohort' | 'named'; reasonCode: string; reasoningSha256: string; proposedEndOn: string; status: string; requiresSecondApprover: boolean; totalWindDownMinor: string; currency: string; contactStaffId: string; preparedBy: string; approvedBy: string | null; approvalDrId: string | null; templateVersionId: string; createdAt: string }
type RawBatch = { id: string; lab_org_id: string; project_id: string; engagement_id: string | null; scope: BatchRow['scope']; reason_code: string; reasoning_sha256: string; proposed_end_on: string; status: string; requires_second_approver: boolean; total_wind_down_minor: string; currency: string; contact_staff_id: string; prepared_by: string; approved_by: string | null; approval_dr_id: string | null; template_version_id: string; created_at: Date };
const BATCH_COLS = 'id, lab_org_id, project_id, engagement_id, scope, reason_code, reasoning_sha256, proposed_end_on::text, status, requires_second_approver, total_wind_down_minor::text, currency, contact_staff_id, prepared_by, approved_by, approval_dr_id, template_version_id, created_at';
const toBatch = (r: RawBatch): BatchRow => ({ id: r.id, labOrgId: r.lab_org_id, projectId: r.project_id, engagementId: r.engagement_id, scope: r.scope, reasonCode: r.reason_code, reasoningSha256: r.reasoning_sha256, proposedEndOn: r.proposed_end_on, status: r.status, requiresSecondApprover: r.requires_second_approver, totalWindDownMinor: r.total_wind_down_minor, currency: r.currency, contactStaffId: r.contact_staff_id, preparedBy: r.prepared_by, approvedBy: r.approved_by, approvalDrId: r.approval_dr_id, templateVersionId: r.template_version_id, createdAt: r.created_at.toISOString() });

export async function findBatch(tx: DbTransaction, id: string, lock = false): Promise<BatchRow | null> {
  const rows = await sql(tx).unsafe<RawBatch[]>(`select ${BATCH_COLS} from staffing.ending_notice_batches where id = $1${lock ? ' for update' : ''}`, [id]);
  return rows[0] ? toBatch(rows[0]) : null;
}
export async function batchesOfProject(tx: DbTransaction, projectId: string): Promise<BatchRow[]> {
  const rows = await sql(tx).unsafe<RawBatch[]>(`select ${BATCH_COLS} from staffing.ending_notice_batches where project_id = $1 order by created_at desc`, [projectId]);
  return rows.map(toBatch);
}
export async function batchesInStatus(tx: DbTransaction, statuses: readonly string[]): Promise<BatchRow[]> {
  const rows = await sql(tx).unsafe<RawBatch[]>(`select ${BATCH_COLS} from staffing.ending_notice_batches where status = any($1::text[]) order by created_at`, [statuses as string[]]);
  return rows.map(toBatch);
}
export async function insertBatch(w: DbTransaction, b: { labOrgId: string; projectId: string; engagementId: string | null; scope: string; cohortCriterion: Record<string, string> | null; reasonCode: string; reasoningSha256: string; proposedEndOn: string; requiresSecondApprover: boolean; totalWindDownMinor: string; currency: string; contactStaffId: string; preparedBy: string; templateVersionId: string }): Promise<string> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`insert into staffing.ending_notice_batches (lab_org_id, project_id, engagement_id, scope, cohort_criterion, reason_code, reasoning_sha256, proposed_end_on,
      requires_second_approver, total_wind_down_minor, currency, contact_staff_id, prepared_by, template_version_id)
    values (${b.labOrgId}, ${b.projectId}, ${b.engagementId}, ${b.scope}, ${b.cohortCriterion ? s.json(b.cohortCriterion) : null}, ${b.reasonCode}, ${b.reasoningSha256}, ${b.proposedEndOn}::date,
      ${b.requiresSecondApprover}, ${b.totalWindDownMinor}::bigint, ${b.currency}, ${b.contactStaffId}, ${b.preparedBy}, ${b.templateVersionId}) returning id`;
  return (rows[0] as { id: string }).id;
}
export async function setBatchStatus(w: DbTransaction, id: string, from: readonly string[], to: string, extra: { approvedBy?: string | null; approvalDrId?: string } = {}): Promise<boolean> {
  const rows = await sql(w)`update staffing.ending_notice_batches set status = ${to}, approved_by = coalesce(${extra.approvedBy ?? null}::uuid, approved_by),
      approval_dr_id = coalesce(${extra.approvalDrId ?? null}::uuid, approval_dr_id)
    where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}

export interface NoticeRow {
  id: string; ref: string; labOrgId: string; batchId: string; placementId: string; practitionerId: string; kind: string; reasonCode: string; status: 'pending' | 'blocked' | 'issued' | 'effective' | 'withdrawn';
  blockedErrorCode: string | null; issuedAt: string | null; issuedOn: string | null; endOn: string; noticeDaysRequired: number; noticeDaysGiven: number | null; shortfallDays: number;
  lostWeeklySeconds: number | null; expectedHoursBasis: string; expectedWeeklySecondsOffer: number; expectedWeeklySecondsTrailing: number | null; windDownMinor: string; currency: string;
  windDownCalcSha256: string | null; windDownRuleVersion: string; evidenceIds: string[]; accountReviewId: string | null; contactStaffId: string; acknowledgedAt: string | null;
  reminderSentAt: string | null; slaClockId: string | null; decisionRecordId: string | null; createdAt: string;
}
type RawNotice = {
  id: string; ref: string; lab_org_id: string; batch_id: string; placement_id: string; practitioner_id: string; kind: string; reason_code: string; status: NoticeRow['status']; blocked_error_code: string | null;
  issued_at: Date | null; issued_on: string | null; end_on: string; notice_days_required: number; notice_days_given: number | null; shortfall_days: number; lost_weekly_seconds: number | null;
  expected_hours_basis: string; expected_weekly_seconds_offer: number; expected_weekly_seconds_trailing: number | null; wind_down_minor: string; currency: string; wind_down_calc_sha256: string | null;
  wind_down_rule_version: string; evidence_ids: string[]; account_review_id: string | null; contact_staff_id: string; acknowledged_at: Date | null; reminder_sent_at: Date | null; sla_clock_id: string | null;
  decision_record_id: string | null; created_at: Date;
};
const NOTICE_COLS = `id, ref, lab_org_id, batch_id, placement_id, practitioner_id, kind, reason_code, status, blocked_error_code, issued_at, issued_on::text, end_on::text, notice_days_required,
  notice_days_given, shortfall_days, lost_weekly_seconds, expected_hours_basis, expected_weekly_seconds_offer, expected_weekly_seconds_trailing, wind_down_minor::text, currency,
  wind_down_calc_sha256, wind_down_rule_version, evidence_ids::text[], account_review_id, contact_staff_id, acknowledged_at, reminder_sent_at, sla_clock_id, decision_record_id, created_at`;
const toNotice = (r: RawNotice): NoticeRow => ({
  id: r.id, ref: r.ref, labOrgId: r.lab_org_id, batchId: r.batch_id, placementId: r.placement_id, practitionerId: r.practitioner_id, kind: r.kind, reasonCode: r.reason_code, status: r.status,
  blockedErrorCode: r.blocked_error_code, issuedAt: r.issued_at?.toISOString() ?? null, issuedOn: r.issued_on, endOn: r.end_on, noticeDaysRequired: r.notice_days_required, noticeDaysGiven: r.notice_days_given,
  shortfallDays: r.shortfall_days, lostWeeklySeconds: r.lost_weekly_seconds, expectedHoursBasis: r.expected_hours_basis, expectedWeeklySecondsOffer: r.expected_weekly_seconds_offer,
  expectedWeeklySecondsTrailing: r.expected_weekly_seconds_trailing, windDownMinor: r.wind_down_minor, currency: r.currency, windDownCalcSha256: r.wind_down_calc_sha256,
  windDownRuleVersion: r.wind_down_rule_version, evidenceIds: r.evidence_ids, accountReviewId: r.account_review_id, contactStaffId: r.contact_staff_id,
  acknowledgedAt: r.acknowledged_at?.toISOString() ?? null, reminderSentAt: r.reminder_sent_at?.toISOString() ?? null, slaClockId: r.sla_clock_id, decisionRecordId: r.decision_record_id,
  createdAt: r.created_at.toISOString(),
});

export async function findNotice(tx: DbTransaction, id: string, lock = false): Promise<NoticeRow | null> {
  const rows = await sql(tx).unsafe<RawNotice[]>(`select ${NOTICE_COLS} from staffing.ending_notices where id = $1${lock ? ' for update' : ''}`, [id]);
  return rows[0] ? toNotice(rows[0]) : null;
}
export async function noticesWhere(tx: DbTransaction, where: { batchId?: string; placementId?: string; practitionerId?: string; statuses?: readonly string[] }): Promise<NoticeRow[]> {
  const rows = await sql(tx).unsafe<RawNotice[]>(
    `select ${NOTICE_COLS} from staffing.ending_notices where ($1::uuid is null or batch_id = $1) and ($2::uuid is null or placement_id = $2)
       and ($3::uuid is null or practitioner_id = $3) and ($4::text[] is null or status = any($4)) order by created_at`,
    [where.batchId ?? null, where.placementId ?? null, where.practitionerId ?? null, (where.statuses as string[] | undefined) ?? null],
  );
  return rows.map(toNotice);
}
export async function insertNotice(w: DbTransaction, n: { ref: string; labOrgId: string; batchId: string; placementId: string; practitionerId: string; kind: string; reasonCode: string; endOn: string; noticeDaysRequired: number; shortfallDays: number; lostWeeklySeconds: number | null; expectedHoursBasis: string; expectedWeeklySecondsOffer: number; expectedWeeklySecondsTrailing: number | null; windDownMinor: string; currency: string; windDownCalcSha256: string | null; windDownRuleVersion: string; evidenceIds: string[]; contactStaffId: string }): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`insert into staffing.ending_notices (ref, lab_org_id, batch_id, placement_id, practitioner_id, kind, reason_code, end_on, notice_days_required, shortfall_days,
      lost_weekly_seconds, expected_hours_basis, expected_weekly_seconds_offer, expected_weekly_seconds_trailing, wind_down_minor, currency, wind_down_calc_sha256, wind_down_rule_version, evidence_ids, contact_staff_id)
    values (${n.ref}, ${n.labOrgId}, ${n.batchId}, ${n.placementId}, ${n.practitionerId}, ${n.kind}, ${n.reasonCode}, ${n.endOn}::date, ${n.noticeDaysRequired}, ${n.shortfallDays}, ${n.lostWeeklySeconds},
      ${n.expectedHoursBasis}, ${n.expectedWeeklySecondsOffer}, ${n.expectedWeeklySecondsTrailing}, ${n.windDownMinor}::bigint, ${n.currency}, ${n.windDownCalcSha256}, ${n.windDownRuleVersion},
      ${n.evidenceIds}::uuid[], ${n.contactStaffId}) returning id`;
  return (rows[0] as { id: string }).id;
}
export async function issueNotice(w: DbTransaction, id: string, p: { issuedAt: string; issuedOn: string; endOn: string; shortfallDays: number; windDownMinor: string; calcSha: string | null; ruleVersion: string; basis: string; trailing: number | null; drId: string; accountReviewId: string | null }): Promise<boolean> {
  const rows = await sql(w)`update staffing.ending_notices set status = 'issued', blocked_error_code = null, issued_at = ${p.issuedAt}, issued_on = ${p.issuedOn}::date, end_on = ${p.endOn}::date,
      shortfall_days = ${p.shortfallDays}, wind_down_minor = ${p.windDownMinor}::bigint, wind_down_calc_sha256 = ${p.calcSha}, wind_down_rule_version = ${p.ruleVersion},
      expected_hours_basis = ${p.basis}, expected_weekly_seconds_trailing = ${p.trailing}, decision_record_id = ${p.drId}, account_review_id = ${p.accountReviewId}
    where id = ${id} and status = 'pending' returning id`;
  return rows.length === 1;
}
export async function setNoticeStatus(w: DbTransaction, id: string, from: readonly string[], to: string, blockedCode: string | null = null): Promise<boolean> {
  const rows = await sql(w)`update staffing.ending_notices set status = ${to}, blocked_error_code = ${blockedCode} where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}
export async function setNoticeClock(w: DbTransaction, id: string, clockId: string): Promise<void> {
  await sql(w)`update staffing.ending_notices set sla_clock_id = ${clockId} where id = ${id}`;
}
export async function acknowledge(w: DbTransaction, id: string, at: string): Promise<boolean> {
  const rows = await sql(w)`update staffing.ending_notices set acknowledged_at = coalesce(acknowledged_at, ${at}) where id = ${id} and status = 'issued' returning id`;
  return rows.length === 1;
}
export async function markReminded(w: DbTransaction, id: string, at: string): Promise<void> {
  await sql(w)`update staffing.ending_notices set reminder_sent_at = ${at} where id = ${id} and reminder_sent_at is null`;
}
export async function insertAmendment(w: DbTransaction, a: { labOrgId: string; noticeId: string; amendmentNo: number; oldEndOn: string; newEndOn: string; oldMinor: string; newMinor: string; reasonSha256: string; drId: string }): Promise<void> {
  await sql(w)`insert into staffing.ending_notice_amendments (lab_org_id, ending_notice_id, amendment_no, old_end_on, new_end_on, old_wind_down_minor, new_wind_down_minor, reason_sha256, decision_record_id)
    values (${a.labOrgId}, ${a.noticeId}, ${a.amendmentNo}, ${a.oldEndOn}::date, ${a.newEndOn}::date, ${a.oldMinor}::bigint, ${a.newMinor}::bigint, ${a.reasonSha256}, ${a.drId})`;
}
export async function amendmentsOf(tx: DbTransaction, noticeId: string): Promise<{ amendmentNo: number; oldEndOn: string; newEndOn: string; oldMinor: string; newMinor: string; recordedAt: string }[]> {
  const rows = await sql(tx)<{ amendment_no: number; old_end_on: string; new_end_on: string; old_wind_down_minor: string; new_wind_down_minor: string; recorded_at: Date }[]>`
    select amendment_no, old_end_on::text, new_end_on::text, old_wind_down_minor::text, new_wind_down_minor::text, recorded_at from staffing.ending_notice_amendments where ending_notice_id = ${noticeId} order by amendment_no`;
  return rows.map((r) => ({ amendmentNo: r.amendment_no, oldEndOn: r.old_end_on, newEndOn: r.new_end_on, oldMinor: r.old_wind_down_minor, newMinor: r.new_wind_down_minor, recordedAt: r.recorded_at.toISOString() }));
}

/** platform.StartClock('SLA-NOTICE') due at the end of the last notice day; fails closed while 26 has no definition. */
export async function startNoticeClock(w: DbTransaction, n: { noticeId: string; labOrgId: string; practitionerId: string; targetDays: number; dueAt: string; drId: string; correlationId: string }): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`select platform.start_clock(p_clock_code => 'SLA-NOTICE', p_subject_type => 'ending_notice', p_subject_id => ${n.noticeId},
      p_target_value => ${n.targetDays}, p_parameter_version_ref => 'placement.notice_days', p_lab_org_id => ${n.labOrgId}, p_subject_practitioner_id => ${n.practitionerId},
      p_due_at => ${n.dueAt}, p_start_decision_record_id => ${n.drId}, p_correlation_id => ${n.correlationId}) as id`;
  return (rows[0] as { id: string }).id;
}
export async function stopClock(w: DbTransaction, clockId: string, reason: string, correlationId: string): Promise<void> {
  await sql(w)`select platform.stop_clock(${clockId}, ${reason}, 'system', null, ${correlationId})`;
}

/** 18's OpenAccountReview kernel function, when 18 has installed it; null means unavailable (fail closed). */
export async function openAccountReview(w: DbTransaction, input: Record<string, unknown>): Promise<string | null> {
  const s = sql(w);
  const exists = await s<{ fn: string | null }[]>`select to_regprocedure('standing.open_account_review(jsonb)')::text as fn`;
  if (!exists[0]?.fn) return null;
  const rows = await s<{ id: string }[]>`select standing.open_account_review(${s.json(input as never)}) as id`;
  return rows[0]?.id ?? null;
}

export async function recordAgreement(w: DbTransaction, id: string, drId: string): Promise<boolean> {
  const rows = await sql(w)`update staffing.ending_notices set practitioner_agreement_dr_id = ${drId} where id = ${id} and status = 'issued' returning id`;
  return rows.length === 1;
}
export async function agreementOf(tx: DbTransaction, id: string): Promise<string | null> {
  const rows = await sql(tx)<{ dr: string | null }[]>`select practitioner_agreement_dr_id as dr from staffing.ending_notices where id = ${id}`;
  return rows[0]?.dr ?? null;
}
