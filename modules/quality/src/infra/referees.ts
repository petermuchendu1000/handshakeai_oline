/**
 * Referee qualifications, assignments and calibration flags (16 §2.2, §3.5, §3.14, §4.12).
 */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, q, type Sql } from './sql';

export interface QualificationRow {
  id: string;
  practitionerId: string;
  fieldId: string;
  levelSource: 'referee' | 'standards_author' | 'panel_lead';
  status: string;
  loadCapPerDay: number | null;
  qualifiedAt: string | null;
  lastCalibratedAt: string | null;
  lastCalibrationRoundId: string | null;
  lockVersion: number;
}

const COLUMNS = `id, practitioner_id as "practitionerId", field_id as "fieldId", level_source as "levelSource", status,
  load_cap_per_day as "loadCapPerDay", qualified_at as "qualifiedAt", last_calibrated_at as "lastCalibratedAt",
  last_calibration_round_id as "lastCalibrationRoundId", lock_version as "lockVersion"`;

const map = (r: QualificationRow): QualificationRow => ({ ...r, qualifiedAt: iso(r.qualifiedAt), lastCalibratedAt: iso(r.lastCalibratedAt) });

export async function qualificationById(tx: DbTransaction, id: string): Promise<QualificationRow | null> {
  const rows = await q(tx).unsafe<QualificationRow[]>(`select ${COLUMNS} from quality.referee_qualifications where id = $1 for update`, [id]);
  return rows[0] ? map(rows[0]) : null;
}

export async function liveQualification(tx: DbTransaction, practitionerId: string, fieldId: string): Promise<QualificationRow | null> {
  const rows = await q(tx).unsafe<QualificationRow[]>(
    `select ${COLUMNS} from quality.referee_qualifications where practitioner_id = $1 and field_id = $2 and status not in ('lapsed','withdrawn')`,
    [practitionerId, fieldId],
  );
  return rows[0] ? map(rows[0]) : null;
}

export async function qualificationsOf(tx: DbTransaction, practitionerId: string): Promise<QualificationRow[]> {
  const rows = await q(tx).unsafe<QualificationRow[]>(`select ${COLUMNS} from quality.referee_qualifications where practitioner_id = $1 order by created_at`, [practitionerId]);
  return rows.map(map);
}

export async function activeQualificationsInFields(tx: DbTransaction, fieldIds: readonly string[]): Promise<QualificationRow[]> {
  const rows = await q(tx).unsafe<QualificationRow[]>(`select ${COLUMNS} from quality.referee_qualifications where status = 'active' and field_id = any($1::uuid[])`, [fieldIds as string[]]);
  return rows.map(map);
}

export async function insertQualification(sql: Sql, p: { practitionerId: string; fieldId: string; levelSource: string; basis: Record<string, unknown> }): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.referee_qualifications (practitioner_id, field_id, level_source, basis, status)
    values (${p.practitionerId}, ${p.fieldId}, ${p.levelSource}, ${sql.json(p.basis as never)}, 'proposed') returning id`;
  return (rows[0] as { id: string }).id;
}

export async function setQualificationStatus(
  sql: Sql,
  id: string,
  from: readonly string[],
  to: string,
  extra: { decisionRecordId?: string | null; qualifiedAt?: string; suspendedByRestrictionId?: string | null; clearSuspension?: boolean; lastCalibratedAt?: string; lastCalibrationRoundId?: string } = {},
): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update quality.referee_qualifications
       set status = ${to},
           decision_record_id = coalesce(${extra.decisionRecordId ?? null}::uuid, decision_record_id),
           qualified_at = coalesce(${extra.qualifiedAt ?? null}::timestamptz, qualified_at),
           suspended_by_restriction_id = case when ${extra.clearSuspension ?? false} then null
                                              else coalesce(${extra.suspendedByRestrictionId ?? null}::uuid, suspended_by_restriction_id) end,
           last_calibrated_at = coalesce(${extra.lastCalibratedAt ?? null}::timestamptz, last_calibrated_at),
           last_calibration_round_id = coalesce(${extra.lastCalibrationRoundId ?? null}::uuid, last_calibration_round_id)
     where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}

export interface AssignmentRow {
  id: string;
  labOrgId: string;
  projectId: string;
  engagementId: string | null;
  refereeQualificationId: string;
  practitionerId: string;
  fieldId: string;
  isAdjacentField: boolean;
  status: string;
  startedAt: string;
}

export async function assignmentsOf(tx: DbTransaction, practitionerId: string, activeOnly = true): Promise<AssignmentRow[]> {
  const rows = await q(tx)<AssignmentRow[]>`
    select id, lab_org_id as "labOrgId", project_id as "projectId", engagement_id as "engagementId", referee_qualification_id as "refereeQualificationId",
           practitioner_id as "practitionerId", field_id as "fieldId", is_adjacent_field as "isAdjacentField", status, started_at as "startedAt"
      from quality.referee_assignments where practitioner_id = ${practitionerId} and (${!activeOnly} or status = 'active') order by started_at`;
  return rows.map((r) => ({ ...r, startedAt: iso(r.startedAt) as string }));
}

export async function assignmentsForProject(tx: DbTransaction, projectId: string): Promise<AssignmentRow[]> {
  const rows = await q(tx)<AssignmentRow[]>`
    select id, lab_org_id as "labOrgId", project_id as "projectId", engagement_id as "engagementId", referee_qualification_id as "refereeQualificationId",
           practitioner_id as "practitionerId", field_id as "fieldId", is_adjacent_field as "isAdjacentField", status, started_at as "startedAt"
      from quality.referee_assignments where project_id = ${projectId} and status = 'active' order by started_at`;
  return rows.map((r) => ({ ...r, startedAt: iso(r.startedAt) as string }));
}

export async function insertAssignment(
  sql: Sql,
  a: { labOrgId: string; projectId: string; engagementId: string | null; qualificationId: string; practitionerId: string; fieldId: string; isAdjacentField: boolean; adjacentReason: string | null; approvedByUserId: string; startedAt: string; decisionRecordId: string | null },
): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.referee_assignments (lab_org_id, project_id, engagement_id, referee_qualification_id, practitioner_id, field_id,
      is_adjacent_field, adjacent_reason, approved_by_user_id, status, started_at, decision_record_id)
    values (${a.labOrgId}, ${a.projectId}, ${a.engagementId}, ${a.qualificationId}, ${a.practitionerId}, ${a.fieldId}, ${a.isAdjacentField},
      ${a.adjacentReason}, ${a.approvedByUserId}, 'active', ${a.startedAt}, ${a.decisionRecordId}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function endAssignment(sql: Sql, id: string, reason: string, at: string, decisionRecordId: string | null): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update quality.referee_assignments set status = 'ended', ended_at = ${at}, end_reason = ${reason},
           decision_record_id = coalesce(${decisionRecordId}::uuid, decision_record_id)
     where id = ${id} and status = 'active' returning id`;
  return rows.length === 1;
}

export async function endAssignmentsOfQualification(sql: Sql, qualificationId: string, reason: string, at: string): Promise<number> {
  const rows = await sql<{ id: string }[]>`
    update quality.referee_assignments set status = 'ended', ended_at = ${at}, end_reason = ${reason}
     where referee_qualification_id = ${qualificationId} and status = 'active' returning id`;
  return rows.length;
}

export async function insertFlag(
  sql: Sql,
  f: { qualificationId: string; practitionerId: string; kind: string; metricValueBps: number | null; comparisonValueBps: number | null; n: number | null; windowStart: string | null; windowEnd: string | null; ruleVersion: string },
): Promise<string | null> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.referee_calibration_flags (referee_qualification_id, practitioner_id, flag_kind, metric_value_bps,
      comparison_value_bps, n, window_start, window_end, rule_version)
    values (${f.qualificationId}, ${f.practitionerId}, ${f.kind}, ${f.metricValueBps}, ${f.comparisonValueBps}, ${f.n}, ${f.windowStart},
      ${f.windowEnd}, ${f.ruleVersion})
    on conflict do nothing returning id`;
  return rows[0]?.id ?? null;
}

export async function flagsOf(tx: DbTransaction, qualificationIds: readonly string[]): Promise<{ id: string; qualificationId: string; kind: string; recordedAt: string; n: number | null }[]> {
  if (qualificationIds.length === 0) return [];
  const rows = await q(tx)<{ id: string; qualificationId: string; kind: string; recordedAt: string; n: number | null }[]>`
    select id, referee_qualification_id as "qualificationId", flag_kind as kind, recorded_at as "recordedAt", n
      from quality.referee_calibration_flags where referee_qualification_id = any(${qualificationIds as string[]}) order by recorded_at desc`;
  return rows.map((r) => ({ ...r, recordedAt: iso(r.recordedAt) as string }));
}

export async function flagIdsBelongTo(tx: DbTransaction, qualificationId: string, flagIds: readonly string[]): Promise<boolean> {
  if (flagIds.length === 0) return false;
  const rows = await q(tx)<{ n: number }[]>`
    select count(*)::int as n from quality.referee_calibration_flags where referee_qualification_id = ${qualificationId} and id = any(${flagIds as string[]})`;
  return (rows[0]?.n ?? 0) === flagIds.length;
}

/** RF-1 window facts per Referee (16 §4.12). */
export async function refereeWindowFacts(tx: DbTransaction, practitionerId: string, fieldId: string, nowIso: string) {
  const rows = await q(tx)<{
    overturned7: number; decided90: number; reversed90: number; fieldDecided: number; fieldReversed: number;
    pairs: number; agree: number; fieldPairs: number; fieldAgree: number; latestOutcome: string | null;
  }[]>`
    with dec as (
      select r.referee_practitioner_id as referee, d.outcome, d.recorded_at
        from quality.challenge_decisions d join quality.challenges c on c.id = d.challenge_id join quality.reviews r on r.id = c.review_id
       where r.field_id = ${fieldId} and d.recorded_at >= ${nowIso}::timestamptz - interval '90 days'
    ), pairs as (
      select a.referee_practitioner_id as a_ref, b.referee_practitioner_id as b_ref,
             (case when a.decision = 'approved' then 'approve' else 'rework' end) = (case when b.decision = 'approved' then 'approve' else 'rework' end) as agree
        from quality.reviews a join quality.reviews b on b.assessment_id = a.assessment_id and b.review_kind = 'double_blind' and b.status = 'decided'
       where a.review_kind = 'standard' and a.status = 'decided' and a.field_id = ${fieldId} and b.decided_at >= ${nowIso}::timestamptz - interval '90 days'
    )
    select
      (select count(*) from dec where referee = ${practitionerId} and outcome = 'overturned' and recorded_at >= ${nowIso}::timestamptz - interval '7 days')::int as overturned7,
      (select count(*) from dec where referee = ${practitionerId})::int as decided90,
      (select count(*) from dec where referee = ${practitionerId} and outcome <> 'upheld')::int as reversed90,
      (select count(*) from dec where referee <> ${practitionerId})::int as "fieldDecided",
      (select count(*) from dec where referee <> ${practitionerId} and outcome <> 'upheld')::int as "fieldReversed",
      (select count(*) from pairs where a_ref = ${practitionerId} or b_ref = ${practitionerId})::int as pairs,
      (select count(*) from pairs where (a_ref = ${practitionerId} or b_ref = ${practitionerId}) and agree)::int as agree,
      (select count(*) from pairs where a_ref <> ${practitionerId} and b_ref <> ${practitionerId})::int as "fieldPairs",
      (select count(*) from pairs where a_ref <> ${practitionerId} and b_ref <> ${practitionerId} and agree)::int as "fieldAgree",
      (select c.outcome from quality.calibration_rounds c where c.practitioner_id = ${practitionerId} and c.purpose = 'referee_calibration'
         and c.field_id = ${fieldId} and c.status = 'completed' order by c.completed_at desc limit 1) as "latestOutcome"`;
  return rows[0];
}
