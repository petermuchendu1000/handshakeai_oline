/** SQL for placements, onboarding steps and rate changes (14 §2.2; C3 Rate Lock). */
import type { DbTransaction } from '@pantheons/kernel';
import type { StepPlan, StepKind, StepStatus, StepGroup } from '../domain/placements';
import { sql } from './db';

export interface PlacementRow {
  id: string; labOrgId: string; offerId: string; acceptedRevisionId: string; practitionerId: string; engagementId: string; projectId: string; fieldId: string;
  status: 'onboarding' | 'active' | 'ending' | 'ended'; lockedRateMinor: string; rateUnit: string; currency: string; rateCardId: string; rateMethodVersionId: string;
  expectedWeeklySeconds: number; maxWeeklySeconds: number; noticeDays: number; timeZone: string; startOn: string; plannedEndOn: string | null; readyAt: string | null;
  endedOn: string | null; endKind: string | null; activeEndingNoticeId: string | null; protected: boolean; lockedAt: string; lockDecisionRecordId: string;
}
type Raw = {
  id: string; lab_org_id: string; offer_id: string; accepted_revision_id: string; practitioner_id: string; engagement_id: string; project_id: string; field_id: string;
  status: PlacementRow['status']; locked_rate_minor: string; rate_unit: string; currency: string; rate_card_id: string; rate_method_version_id: string; expected_weekly_seconds: number;
  max_weekly_seconds: number; notice_days: number; time_zone: string; start_on: string; planned_end_on: string | null; ready_at: Date | null; ended_on: string | null; end_kind: string | null;
  active_ending_notice_id: string | null; protected: boolean; locked_at: Date; lock_decision_record_id: string;
};
const COLS = `id, lab_org_id, offer_id, accepted_revision_id, practitioner_id, engagement_id, project_id, field_id, status, locked_rate_minor::text, rate_unit, currency,
  rate_card_id, rate_method_version_id, expected_weekly_seconds, max_weekly_seconds, notice_days, time_zone, start_on::text, planned_end_on::text, ready_at, ended_on::text,
  end_kind, active_ending_notice_id, protected, locked_at, lock_decision_record_id`;
const toRow = (r: Raw): PlacementRow => ({
  id: r.id, labOrgId: r.lab_org_id, offerId: r.offer_id, acceptedRevisionId: r.accepted_revision_id, practitionerId: r.practitioner_id, engagementId: r.engagement_id,
  projectId: r.project_id, fieldId: r.field_id, status: r.status, lockedRateMinor: r.locked_rate_minor, rateUnit: r.rate_unit, currency: r.currency, rateCardId: r.rate_card_id,
  rateMethodVersionId: r.rate_method_version_id, expectedWeeklySeconds: r.expected_weekly_seconds, maxWeeklySeconds: r.max_weekly_seconds, noticeDays: r.notice_days,
  timeZone: r.time_zone, startOn: r.start_on, plannedEndOn: r.planned_end_on, readyAt: r.ready_at?.toISOString() ?? null, endedOn: r.ended_on, endKind: r.end_kind,
  activeEndingNoticeId: r.active_ending_notice_id, protected: r.protected, lockedAt: r.locked_at.toISOString(), lockDecisionRecordId: r.lock_decision_record_id,
});

export async function findPlacement(tx: DbTransaction, id: string, lock = false): Promise<PlacementRow | null> {
  const rows = await sql(tx).unsafe<Raw[]>(`select ${COLS} from staffing.placements where id = $1${lock ? ' for update' : ''}`, [id]);
  return rows[0] ? toRow(rows[0]) : null;
}
export async function placementOfOffer(tx: DbTransaction, offerId: string): Promise<PlacementRow | null> {
  const rows = await sql(tx).unsafe<Raw[]>(`select ${COLS} from staffing.placements where offer_id = $1`, [offerId]);
  return rows[0] ? toRow(rows[0]) : null;
}
export async function placementsWhere(tx: DbTransaction, where: { practitionerId?: string; engagementId?: string; projectId?: string; statuses?: readonly string[] }): Promise<PlacementRow[]> {
  const rows = await sql(tx).unsafe<Raw[]>(
    `select ${COLS} from staffing.placements where ($1::uuid is null or practitioner_id = $1) and ($2::uuid is null or engagement_id = $2)
       and ($3::uuid is null or project_id = $3) and ($4::text[] is null or status = any($4)) order by start_on desc, id`,
    [where.practitionerId ?? null, where.engagementId ?? null, where.projectId ?? null, (where.statuses as string[] | undefined) ?? null],
  );
  return rows.map(toRow);
}

export async function insertPlacement(w: DbTransaction, p: Omit<PlacementRow, 'id' | 'status' | 'readyAt' | 'endedOn' | 'endKind' | 'activeEndingNoticeId'>): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`insert into staffing.placements (lab_org_id, offer_id, accepted_revision_id, practitioner_id, engagement_id, project_id, field_id,
      locked_rate_minor, rate_unit, currency, rate_card_id, rate_method_version_id, expected_weekly_seconds, max_weekly_seconds, notice_days, time_zone, start_on, planned_end_on,
      protected, locked_at, lock_decision_record_id)
    values (${p.labOrgId}, ${p.offerId}, ${p.acceptedRevisionId}, ${p.practitionerId}, ${p.engagementId}, ${p.projectId}, ${p.fieldId}, ${p.lockedRateMinor}::bigint, ${p.rateUnit},
      ${p.currency}, ${p.rateCardId}, ${p.rateMethodVersionId}, ${p.expectedWeeklySeconds}, ${p.maxWeeklySeconds}, ${p.noticeDays}, ${p.timeZone}, ${p.startOn}::date,
      ${p.plannedEndOn}::date, ${p.protected}, ${p.lockedAt}, ${p.lockDecisionRecordId}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function insertSteps(w: DbTransaction, labOrgId: string, placementId: string, steps: readonly StepPlan[], estimates: Partial<Record<StepKind, { min: number; max: number }>>, payDueAt: string | null): Promise<void> {
  const s = sql(w);
  for (const st of steps) {
    const est = estimates[st.kind];
    await s`insert into staffing.placement_onboarding_steps (lab_org_id, placement_id, kind, step_group, position, status, locked_reason_key, is_paid, estimate_min_seconds,
        estimate_max_seconds, subject_ref, reused_from_on, due_at, completed_at)
      values (${labOrgId}, ${placementId}, ${st.kind}, ${st.stepGroup}, ${st.position}, ${st.status}, ${st.lockedReasonKey}, ${st.isPaid}, ${est?.min ?? null}, ${est?.max ?? null},
        ${st.subjectRef}, ${st.reusedFromOn}::date, ${st.kind === 'pay_setup' ? payDueAt : null}::timestamptz, ${st.completedAt}::timestamptz)`;
  }
}

export interface StepRow { id: string; kind: StepKind; stepGroup: StepGroup; position: number; status: StepStatus; lockedReasonKey: string | null; isPaid: boolean; estimateMinSeconds: number | null; estimateMaxSeconds: number | null; subjectRef: string | null; reusedFromOn: string | null; dueAt: string | null; completedAt: string | null }
export async function stepsOf(tx: DbTransaction, placementId: string): Promise<StepRow[]> {
  const rows = await sql(tx)<{ id: string; kind: StepKind; step_group: StepGroup; position: number; status: StepStatus; locked_reason_key: string | null; is_paid: boolean; estimate_min_seconds: number | null; estimate_max_seconds: number | null; subject_ref: string | null; reused_from_on: string | null; due_at: Date | null; completed_at: Date | null }[]>`
    select id, kind, step_group, position, status, locked_reason_key, is_paid, estimate_min_seconds, estimate_max_seconds, subject_ref, reused_from_on::text, due_at, completed_at
      from staffing.placement_onboarding_steps where placement_id = ${placementId} order by position`;
  return rows.map((r) => ({ id: r.id, kind: r.kind, stepGroup: r.step_group, position: r.position, status: r.status, lockedReasonKey: r.locked_reason_key, isPaid: r.is_paid, estimateMinSeconds: r.estimate_min_seconds, estimateMaxSeconds: r.estimate_max_seconds, subjectRef: r.subject_ref, reusedFromOn: r.reused_from_on, dueAt: r.due_at?.toISOString() ?? null, completedAt: r.completed_at?.toISOString() ?? null }));
}
export async function setStepStatus(w: DbTransaction, placementId: string, kind: StepKind, status: StepStatus, at: string | null, subjectRef?: string | null): Promise<boolean> {
  const rows = await sql(w)`update staffing.placement_onboarding_steps set status = ${status}, completed_at = case when ${status} = 'done' then ${at}::timestamptz else completed_at end,
      locked_reason_key = case when ${status} = 'locked' then locked_reason_key else null end, subject_ref = coalesce(${subjectRef ?? null}, subject_ref)
    where placement_id = ${placementId} and kind = ${kind} and status <> ${status} returning id`;
  return rows.length === 1;
}

export async function setPlacementStatus(w: DbTransaction, id: string, from: readonly string[], to: string, extra: { readyAt?: string; endedOn?: string; endKind?: string; activeEndingNoticeId?: string | null } = {}): Promise<boolean> {
  const rows = await sql(w)`update staffing.placements set status = ${to}, ready_at = coalesce(${extra.readyAt ?? null}::timestamptz, ready_at),
      ended_on = coalesce(${extra.endedOn ?? null}::date, ended_on), end_kind = coalesce(${extra.endKind ?? null}, end_kind),
      active_ending_notice_id = case when ${extra.activeEndingNoticeId === undefined} then active_ending_notice_id else ${extra.activeEndingNoticeId ?? null}::uuid end
    where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}

export async function setPlannedEnd(w: DbTransaction, id: string, plannedEndOn: string): Promise<void> {
  await sql(w)`update staffing.placements set planned_end_on = ${plannedEndOn}::date where id = ${id}`;
}
export async function setStartOn(w: DbTransaction, id: string, startOn: string): Promise<void> {
  await sql(w)`update staffing.placements set start_on = ${startOn}::date where id = ${id} and status = 'onboarding' and start_on < ${startOn}::date`;
}
export async function setExpectedHours(w: DbTransaction, id: string, seconds: number): Promise<void> {
  await sql(w)`update staffing.placements set expected_weekly_seconds = ${seconds}, max_weekly_seconds = greatest(max_weekly_seconds, ${seconds}) where id = ${id}`;
}

/** C3: the only path up for a locked rate (security definer; the rate-change row in the same call). */
export async function raiseRate(w: DbTransaction, placementId: string, newRateMinor: string, effectiveOn: string, drId: string, source: 'engagement_rate_raised' | 'individual_raise'): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`select staffing.raise_placement_rate(${placementId}, ${newRateMinor}::bigint, ${effectiveOn}::date, ${drId}, ${source}) as id`;
  return (rows[0] as { id: string }).id;
}

export async function insertHoursChange(w: DbTransaction, c: { labOrgId: string; placementId: string; oldSeconds: number; newSeconds: number; effectiveOn: string; endingNoticeId: string; drId: string }): Promise<void> {
  await sql(w)`insert into staffing.placement_rate_changes (lab_org_id, placement_id, change_kind, old_expected_weekly_seconds, new_expected_weekly_seconds, effective_on, source, ending_notice_id, decision_record_id)
    values (${c.labOrgId}, ${c.placementId}, 'hours_reduction', ${c.oldSeconds}, ${c.newSeconds}, ${c.effectiveOn}::date, 'scope_cut', ${c.endingNoticeId}, ${c.drId})`;
}

export async function rateChangesOf(tx: DbTransaction, placementId: string): Promise<{ id: string; changeKind: string; oldRateMinor: string | null; newRateMinor: string | null; oldSeconds: number | null; newSeconds: number | null; effectiveOn: string; source: string; recordedAt: string }[]> {
  const rows = await sql(tx)<{ id: string; change_kind: string; old_rate_minor: string | null; new_rate_minor: string | null; old_expected_weekly_seconds: number | null; new_expected_weekly_seconds: number | null; effective_on: string; source: string; recorded_at: Date }[]>`
    select id, change_kind, old_rate_minor::text, new_rate_minor::text, old_expected_weekly_seconds, new_expected_weekly_seconds, effective_on::text, source, recorded_at
      from staffing.placement_rate_changes where placement_id = ${placementId} order by recorded_at`;
  return rows.map((r) => ({ id: r.id, changeKind: r.change_kind, oldRateMinor: r.old_rate_minor, newRateMinor: r.new_rate_minor, oldSeconds: r.old_expected_weekly_seconds, newSeconds: r.new_expected_weekly_seconds, effectiveOn: r.effective_on, source: r.source, recordedAt: r.recorded_at.toISOString() }));
}
