/**
 * Challenges, their points and decisions (16 §2.2, §3.4, §4.3; C10).
 */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, q, type Sql } from './sql';

export interface ChallengeRow {
  id: string;
  ref: string;
  labOrgId: string | null;
  subjectType: 'review' | 'qualification_result' | 'calibration_reference';
  reviewId: string | null;
  qualificationResultId: string | null;
  calibrationResultId: string | null;
  goldItemId: string | null;
  practitionerId: string;
  fieldId: string;
  standardVersionId: string;
  statement: string | null;
  attachmentFileIds: string[];
  status: 'draft' | 'submitted' | 'assigned' | 'decided' | 'withdrawn' | 'expired';
  secondRefereePractitionerId: string | null;
  assignmentRule: string | null;
  assignmentNote: string | null;
  conflictExclusions: { practitioner_id: string; rule: string }[];
  slaClockId: string | null;
  windowClosesAt: string;
  submittedAt: string | null;
  assignedAt: string | null;
  decidedAt: string | null;
}

const COLUMNS = `id, ref, lab_org_id as "labOrgId", subject_type as "subjectType", review_id as "reviewId",
  qualification_result_id as "qualificationResultId", calibration_result_id as "calibrationResultId", gold_item_id as "goldItemId",
  practitioner_id as "practitionerId", field_id as "fieldId", standard_version_id as "standardVersionId", statement,
  attachment_file_ids as "attachmentFileIds", status, second_referee_practitioner_id as "secondRefereePractitionerId",
  assignment_rule as "assignmentRule", assignment_note as "assignmentNote", conflict_exclusions as "conflictExclusions",
  sla_clock_id as "slaClockId", window_closes_at as "windowClosesAt", submitted_at as "submittedAt", assigned_at as "assignedAt",
  decided_at as "decidedAt"`;

const map = (r: ChallengeRow): ChallengeRow => ({
  ...r,
  windowClosesAt: iso(r.windowClosesAt) as string,
  submittedAt: iso(r.submittedAt),
  assignedAt: iso(r.assignedAt),
  decidedAt: iso(r.decidedAt),
});

export async function challengeById(tx: DbTransaction, id: string, forUpdate = false): Promise<ChallengeRow | null> {
  const rows = await q(tx).unsafe<ChallengeRow[]>(`select ${COLUMNS} from quality.challenges where id = $1${forUpdate ? ' for update' : ''}`, [id]);
  return rows[0] ? map(rows[0]) : null;
}

export async function challengeForReview(tx: DbTransaction, reviewId: string): Promise<ChallengeRow | null> {
  const rows = await q(tx).unsafe<ChallengeRow[]>(`select ${COLUMNS} from quality.challenges where review_id = $1 order by created_at desc limit 1`, [reviewId]);
  return rows[0] ? map(rows[0]) : null;
}

export async function challengesWhere(tx: DbTransaction, where: string, params: unknown[]): Promise<ChallengeRow[]> {
  const rows = await q(tx).unsafe<ChallengeRow[]>(`select ${COLUMNS} from quality.challenges where ${where} order by created_at desc limit 500`, params as never[]);
  return rows.map(map);
}

export async function insertChallenge(
  sql: Sql,
  c: { labOrgId: string | null; subjectType: string; reviewId: string | null; qualificationResultId: string | null; calibrationResultId: string | null; goldItemId: string | null; practitionerId: string; fieldId: string; standardVersionId: string; statement: string | null; attachmentFileIds: string[]; windowClosesAt: string },
): Promise<{ id: string; ref: string }> {
  const rows = await sql<{ id: string; ref: string }[]>`
    insert into quality.challenges (lab_org_id, subject_type, review_id, qualification_result_id, calibration_result_id, gold_item_id,
      practitioner_id, field_id, standard_version_id, statement, attachment_file_ids, window_closes_at)
    values (${c.labOrgId}, ${c.subjectType}, ${c.reviewId}, ${c.qualificationResultId}, ${c.calibrationResultId}, ${c.goldItemId},
      ${c.practitionerId}, ${c.fieldId}, ${c.standardVersionId}, ${c.statement}, ${c.attachmentFileIds}, ${c.windowClosesAt})
    returning id, ref`;
  return rows[0] as { id: string; ref: string };
}

export async function updateDraft(sql: Sql, id: string, statement: string | null, attachments: string[]): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update quality.challenges set statement = ${statement}, attachment_file_ids = ${attachments} where id = ${id} and status = 'draft' returning id`;
  return rows.length === 1;
}

export interface PointRow {
  id: string;
  challengeId: string;
  pointKind: string;
  issueId: string | null;
  criterionKey: string | null;
  outcome: string | null;
  outcomeReasoning: string | null;
}

export async function pointsOf(tx: DbTransaction, challengeId: string): Promise<PointRow[]> {
  return q(tx)<PointRow[]>`
    select id, challenge_id as "challengeId", point_kind as "pointKind", issue_id as "issueId", criterion_key as "criterionKey", outcome,
           outcome_reasoning as "outcomeReasoning"
      from quality.challenge_points where challenge_id = ${challengeId} order by created_at, id`;
}

export async function replacePoints(sql: Sql, challengeId: string, labOrgId: string | null, points: readonly { pointKind: string; issueId: string | null; criterionKey: string | null }[]): Promise<void> {
  await sql`delete from quality.challenge_points where challenge_id = ${challengeId}`;
  for (const p of points) {
    await sql`insert into quality.challenge_points (lab_org_id, challenge_id, point_kind, issue_id, criterion_key)
              values (${labOrgId}, ${challengeId}, ${p.pointKind}, ${p.issueId}, ${p.criterionKey})`;
  }
}

export async function setPointOutcome(sql: Sql, pointId: string, outcome: string, reasoning: string): Promise<void> {
  await sql`update quality.challenge_points set outcome = ${outcome}, outcome_reasoning = ${reasoning} where id = ${pointId}`;
}

export async function setChallengeStatus(
  sql: Sql,
  id: string,
  from: readonly string[],
  to: string,
  extra: { submittedAt?: string; slaClockId?: string; assignedAt?: string | null; decidedAt?: string; secondReferee?: string | null; assignmentRule?: string | null; assignmentNote?: string | null; conflictExclusions?: unknown[]; clearAssignment?: boolean } = {},
): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update quality.challenges
       set status = ${to},
           submitted_at = coalesce(${extra.submittedAt ?? null}::timestamptz, submitted_at),
           sla_clock_id = coalesce(${extra.slaClockId ?? null}::uuid, sla_clock_id),
           decided_at = coalesce(${extra.decidedAt ?? null}::timestamptz, decided_at),
           assigned_at = case when ${extra.clearAssignment ?? false} then null else coalesce(${extra.assignedAt ?? null}::timestamptz, assigned_at) end,
           second_referee_practitioner_id = case when ${extra.clearAssignment ?? false} then null else coalesce(${extra.secondReferee ?? null}::uuid, second_referee_practitioner_id) end,
           assignment_rule = case when ${extra.clearAssignment ?? false} then null else coalesce(${extra.assignmentRule ?? null}, assignment_rule) end,
           assignment_note = case when ${extra.clearAssignment ?? false} then null else coalesce(${extra.assignmentNote ?? null}, assignment_note) end,
           conflict_exclusions = coalesce(${extra.conflictExclusions ? sql.json(extra.conflictExclusions as never) : null}::jsonb, conflict_exclusions)
     where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}

export async function insertDecision(
  sql: Sql,
  d: { labOrgId: string | null; challengeId: string; outcome: string; decidedByPractitionerId: string; decidedByRole: string; newDecision: string | null; newBand: string | null; effect: string; decisionRecordId: string; onTime: boolean },
): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.challenge_decisions (lab_org_id, challenge_id, outcome, decided_by_practitioner_id, decided_by_role, new_decision,
      new_band, effect_on_assessment, decision_record_id, on_time)
    values (${d.labOrgId}, ${d.challengeId}, ${d.outcome}, ${d.decidedByPractitionerId}, ${d.decidedByRole}, ${d.newDecision}, ${d.newBand},
      ${d.effect}, ${d.decisionRecordId}, ${d.onTime}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function decisionOf(tx: DbTransaction, challengeId: string): Promise<{ outcome: string; newDecision: string | null; newBand: string | null; effect: string; decisionRecordId: string; onTime: boolean } | null> {
  const rows = await q(tx)<{ outcome: string; newDecision: string | null; newBand: string | null; effect: string; decisionRecordId: string; onTime: boolean }[]>`
    select outcome, new_decision as "newDecision", new_band as "newBand", effect_on_assessment as effect, decision_record_id as "decisionRecordId", on_time as "onTime"
      from quality.challenge_decisions where challenge_id = ${challengeId}`;
  return rows[0] ?? null;
}

/** SLA clock facts (kernel table `platform.sla_clocks`, readable through the definer helpers; app_system reads it). */
export async function clockFacts(tx: DbTransaction, clockId: string | null): Promise<{ dueAt: string | null; status: string | null; outcome: string | null }> {
  if (!clockId) return { dueAt: null, status: null, outcome: null };
  try {
    const rows = await q(tx)<{ due_at: Date | null; status: string; outcome: string | null }[]>`select due_at, status, outcome from platform.sla_clocks where id = ${clockId}`;
    const r = rows[0];
    return { dueAt: iso(r?.due_at ?? null), status: r?.status ?? null, outcome: r?.outcome ?? null };
  } catch {
    return { dueAt: null, status: null, outcome: null };
  }
}

/** `platform.start_clock` kernel command (26 §4.5) as writer_quality; returns the clock id. */
export async function startChallengeClock(sql: Sql, p: { challengeId: string; labOrgId: string | null; practitionerId: string; targetValue: number; parameterVersionRef: string; calendarId: string | null; correlationId: string }): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    select platform.start_clock('SLA-CHALLENGE', 'challenge', ${p.challengeId}::uuid, ${p.targetValue}, ${p.parameterVersionRef},
      ${p.calendarId}::uuid, ${p.labOrgId}::uuid, ${p.practitionerId}::uuid, null, null, 'system', null, ${p.correlationId}::uuid) as id`;
  return (rows[0] as { id: string }).id;
}

export async function stopClock(sql: Sql, clockId: string, reason: string, correlationId: string): Promise<string | null> {
  const rows = await sql<{ outcome: string }[]>`select platform.stop_clock(${clockId}::uuid, ${reason}, 'system', null, ${correlationId}::uuid) as outcome`;
  return rows[0]?.outcome ?? null;
}

export async function calendarId(tx: DbTransaction, code: string): Promise<string | null> {
  try {
    const rows = await q(tx)<{ id: string }[]>`select id from platform.business_calendars where code = ${code}`;
    return rows[0]?.id ?? null;
  } catch {
    return null;
  }
}

/** Open challenge assignments per Referee (pick rule, 16 §4.3). */
export async function openAssignmentCounts(tx: DbTransaction, practitionerIds: readonly string[]): Promise<Map<string, number>> {
  if (practitionerIds.length === 0) return new Map();
  const rows = await q(tx)<{ p: string; n: number }[]>`
    select second_referee_practitioner_id as p, count(*)::int as n from quality.challenges
     where status = 'assigned' and second_referee_practitioner_id = any(${practitionerIds as string[]}) group by 1`;
  return new Map(rows.map((r) => [r.p, r.n]));
}

/** Referees who reviewed any revision of the chain (R-CH-1). */
export async function chainRefereeIds(tx: DbTransaction, assessmentId: string): Promise<string[]> {
  const rows = await q(tx)<{ id: string }[]>`
    with recursive back as (
      select a.id, a.previous_assessment_id from quality.submission_assessments a where a.id = ${assessmentId}
      union all
      select a.id, a.previous_assessment_id from quality.submission_assessments a join back b on a.id = b.previous_assessment_id
    ), chain as (
      select id from back where previous_assessment_id is null
      union all
      select a.id from quality.submission_assessments a join chain c on a.previous_assessment_id = c.id
    )
    select distinct r.referee_practitioner_id as id from quality.reviews r
     where r.assessment_id in (select id from chain union select ${assessmentId}::uuid) and r.review_kind <> 'challenge'`;
  return rows.map((r) => r.id);
}

export async function draftsPastWindow(tx: DbTransaction, nowIso: string, limit: number): Promise<string[]> {
  const rows = await q(tx)<{ id: string }[]>`select id from quality.challenges where status = 'draft' and window_closes_at <= ${nowIso} limit ${limit}`;
  return rows.map((r) => r.id);
}

export async function challengeByClock(tx: DbTransaction, clockId: string): Promise<ChallengeRow | null> {
  const rows = await q(tx).unsafe<ChallengeRow[]>(`select ${COLUMNS} from quality.challenges where sla_clock_id = $1`, [clockId]);
  return rows[0] ? map(rows[0]) : null;
}
