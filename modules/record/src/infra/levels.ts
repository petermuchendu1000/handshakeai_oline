/** SQL for levels, criteria versions, progress and promotion applications (19 §2.2). */
import type { DbTransaction } from '@pantheons/kernel';
import type { LevelCode } from '../domain/levels';
import { day, iso, sql } from './sql';

export interface CurrentLevelRow {
  practitioner_id: string;
  field_id: string;
  level_code: LevelCode;
  level_rank: number;
  level_assignment_id: string;
  since: string;
}

function current(r: CurrentLevelRow): CurrentLevelRow {
  return { ...r, since: iso(r.since)! };
}

export async function listCurrentLevels(tx: DbTransaction, practitionerId: string): Promise<CurrentLevelRow[]> {
  const rows = await sql(tx)<CurrentLevelRow[]>`select practitioner_id, field_id, level_code, level_rank, level_assignment_id, since
                                               from record.current_levels where practitioner_id = ${practitionerId} order by level_rank desc, field_id`;
  return rows.map(current);
}

/** Current levels for many practitioners at once (`record.ListLevels`), highest rank first within each. */
export async function listCurrentLevelsFor(tx: DbTransaction, practitionerIds: readonly string[]): Promise<CurrentLevelRow[]> {
  if (practitionerIds.length === 0) return [];
  const s = sql(tx);
  const rows = await s<CurrentLevelRow[]>`select practitioner_id, field_id, level_code, level_rank, level_assignment_id, since
                                            from record.current_levels
                                           where practitioner_id = any(${s.array([...new Set(practitionerIds)])}::uuid[])
                                           order by practitioner_id, level_rank desc, field_id`;
  return rows.map(current);
}

export async function findCurrentLevel(tx: DbTransaction, practitionerId: string, fieldId: string): Promise<CurrentLevelRow | null> {
  const rows = await sql(tx)<CurrentLevelRow[]>`select practitioner_id, field_id, level_code, level_rank, level_assignment_id, since
                                               from record.current_levels where practitioner_id = ${practitionerId} and field_id = ${fieldId}`;
  return rows[0] ? current(rows[0]) : null;
}

/** Practitioners at or above a rank in some fields (signer and decider candidates). */
export async function listHoldersAtOrAbove(tx: DbTransaction, fieldIds: readonly string[], minRank: number): Promise<CurrentLevelRow[]> {
  const rows = await sql(tx)<CurrentLevelRow[]>`select practitioner_id, field_id, level_code, level_rank, level_assignment_id, since
                                               from record.current_levels where field_id = any (${fieldIds as string[]}::uuid[]) and level_rank >= ${minRank}`;
  return rows.map(current);
}

/** All practitioner-field pairs below the top level (nightly evaluation, 19 §4.7). */
export async function listEvaluationTargets(tx: DbTransaction, practitionerId: string | null, fieldId: string | null, limit: number): Promise<CurrentLevelRow[]> {
  const rows = await sql(tx)<CurrentLevelRow[]>`select practitioner_id, field_id, level_code, level_rank, level_assignment_id, since
      from record.current_levels
     where level_rank < 5 and (${practitionerId}::uuid is null or practitioner_id = ${practitionerId})
       and (${fieldId}::uuid is null or field_id = ${fieldId})
     order by practitioner_id, field_id limit ${limit}`;
  return rows.map(current);
}

export interface AssignmentRow {
  id: string;
  practitioner_id: string;
  field_id: string;
  level_code: LevelCode;
  previous_level_code: LevelCode | null;
  direction: 'initial' | 'promotion' | 'demotion' | 'restoration';
  source: 'panel_admission' | 'criteria_automatic' | 'promotion_decision' | 'appeal_decision';
  criteria_version_id: string | null;
  promotion_application_id: string | null;
  dr_id: string;
  authorised_by_dr_id: string | null;
  remedy_id: string | null;
  effective_at: string;
}

export async function listAssignments(tx: DbTransaction, practitionerId: string): Promise<AssignmentRow[]> {
  const rows = await sql(tx)<AssignmentRow[]>`select id, practitioner_id, field_id, level_code, previous_level_code, direction, source,
      criteria_version_id, promotion_application_id, dr_id, authorised_by_dr_id, remedy_id, effective_at
    from record.level_assignments where practitioner_id = ${practitionerId} order by effective_at, recorded_at, id`;
  return rows.map((r) => ({ ...r, effective_at: iso(r.effective_at)! }));
}

export async function findAssignmentByRemedy(tx: DbTransaction, remedyId: string): Promise<AssignmentRow | null> {
  const rows = await sql(tx)<AssignmentRow[]>`select id, practitioner_id, field_id, level_code, previous_level_code, direction, source,
      criteria_version_id, promotion_application_id, dr_id, authorised_by_dr_id, remedy_id, effective_at
    from record.level_assignments where remedy_id = ${remedyId}`;
  return rows[0] ? { ...rows[0], effective_at: iso(rows[0].effective_at)! } : null;
}

export async function insertAssignment(
  w: DbTransaction,
  a: {
    id: string;
    practitionerId: string;
    fieldId: string;
    levelCode: LevelCode;
    previousLevelCode: LevelCode | null;
    direction: AssignmentRow['direction'];
    source: AssignmentRow['source'];
    criteriaVersionId: string | null;
    promotionApplicationId: string | null;
    drId: string;
    authorisedByDrId: string | null;
    remedyId: string | null;
  },
): Promise<AssignmentRow> {
  const rows = await sql(w)<AssignmentRow[]>`insert into record.level_assignments (id, practitioner_id, field_id, level_code, previous_level_code,
      direction, source, criteria_version_id, promotion_application_id, dr_id, authorised_by_dr_id, remedy_id, recorded_by)
    values (${a.id}, ${a.practitionerId}, ${a.fieldId}, ${a.levelCode}, ${a.previousLevelCode}, ${a.direction}, ${a.source}, ${a.criteriaVersionId},
            ${a.promotionApplicationId}, ${a.drId}, ${a.authorisedByDrId}, ${a.remedyId}, app.uid())
    returning id, practitioner_id, field_id, level_code, previous_level_code, direction, source, criteria_version_id, promotion_application_id,
              dr_id, authorised_by_dr_id, remedy_id, effective_at`;
  return { ...rows[0]!, effective_at: iso(rows[0]!.effective_at)! };
}

/** current_levels projection (19 §2.2): upsert to the latest assignment. */
export async function projectCurrentLevel(w: DbTransaction, a: AssignmentRow, rank: number): Promise<void> {
  await sql(w)`insert into record.current_levels (practitioner_id, field_id, level_code, level_rank, level_assignment_id, since)
               values (${a.practitioner_id}, ${a.field_id}, ${a.level_code}, ${rank}, ${a.id}, ${a.effective_at})
               on conflict (practitioner_id, field_id) do update
                 set level_code = excluded.level_code, level_rank = excluded.level_rank,
                     level_assignment_id = excluded.level_assignment_id, since = excluded.since`;
}

/** REC-14: rebuild current_levels from history and report the rows that drifted. */
export async function rebuildCurrentLevels(w: DbTransaction): Promise<number> {
  const s = sql(w);
  const drift = await s<{ n: number }[]>`
    with latest as (
      select distinct on (a.practitioner_id, a.field_id) a.practitioner_id, a.field_id, a.level_code, d.rank, a.id, a.effective_at
        from record.level_assignments a join record.level_definitions d on d.level_code = a.level_code
       order by a.practitioner_id, a.field_id, a.effective_at desc, a.recorded_at desc, a.id desc)
    select count(*)::int as n from latest l
      left join record.current_levels c on c.practitioner_id = l.practitioner_id and c.field_id = l.field_id
     where c.level_assignment_id is distinct from l.id`;
  await s`insert into record.current_levels (practitioner_id, field_id, level_code, level_rank, level_assignment_id, since)
          select distinct on (a.practitioner_id, a.field_id) a.practitioner_id, a.field_id, a.level_code, d.rank, a.id, a.effective_at
            from record.level_assignments a join record.level_definitions d on d.level_code = a.level_code
           order by a.practitioner_id, a.field_id, a.effective_at desc, a.recorded_at desc, a.id desc
          on conflict (practitioner_id, field_id) do update
            set level_code = excluded.level_code, level_rank = excluded.level_rank, level_assignment_id = excluded.level_assignment_id, since = excluded.since`;
  return drift[0]!.n;
}

// ---- Criteria versions ------------------------------------------------------------------------------------------

export interface CriteriaRow {
  id: string;
  level_code: LevelCode;
  version_no: number;
  status: 'draft' | 'published' | 'superseded';
  decision_mode: 'automatic' | 'application';
  requires_calibration: boolean;
  criteria: unknown;
  decider_rule: string | null;
  pay_rate_method_version_id: string | null;
  pay_step_key: string | null;
  effective_from: string | null;
  published_dr_id: string | null;
  updated_at: string;
}

const CRITERIA_COLUMNS = `id, level_code, version_no, status, decision_mode, requires_calibration, criteria, decider_rule, pay_rate_method_version_id,
  pay_step_key, effective_from, published_dr_id, updated_at`;

function criteria(r: unknown): CriteriaRow {
  const row = r as CriteriaRow;
  return { ...row, effective_from: iso(row.effective_from), updated_at: iso(row.updated_at)! };
}

export async function listCriteriaVersions(tx: DbTransaction, statuses: readonly CriteriaRow['status'][]): Promise<CriteriaRow[]> {
  const rows = await sql(tx).unsafe(`select ${CRITERIA_COLUMNS} from record.level_criteria_versions where status = any ($1::text[]) order by level_code, version_no`, [statuses as never]);
  return rows.map(criteria);
}

export async function findPublishedCriteria(tx: DbTransaction, levelCode: LevelCode): Promise<CriteriaRow | null> {
  const rows = await sql(tx).unsafe(`select ${CRITERIA_COLUMNS} from record.level_criteria_versions where level_code = $1 and status = 'published'`, [levelCode]);
  return rows[0] ? criteria(rows[0]) : null;
}

export async function findCriteria(tx: DbTransaction, id: string): Promise<CriteriaRow | null> {
  const rows = await sql(tx).unsafe(`select ${CRITERIA_COLUMNS} from record.level_criteria_versions where id = $1`, [id]);
  return rows[0] ? criteria(rows[0]) : null;
}

export async function nextCriteriaVersion(tx: DbTransaction, levelCode: LevelCode): Promise<number> {
  const rows = await sql(tx)<{ n: number }[]>`select coalesce(max(version_no), 0)::int + 1 as n from record.level_criteria_versions where level_code = ${levelCode}`;
  return rows[0]!.n;
}

export async function insertCriteriaDraft(
  w: DbTransaction,
  c: { levelCode: LevelCode; versionNo: number; decisionMode: 'automatic' | 'application'; requiresCalibration: boolean; criteria: unknown; deciderRule: string | null; payRateMethodVersionId: string | null; payStepKey: string | null },
): Promise<CriteriaRow> {
  const rows = await sql(w).unsafe(
    `insert into record.level_criteria_versions (level_code, version_no, status, decision_mode, requires_calibration, criteria, decider_rule,
       pay_rate_method_version_id, pay_step_key) values ($1,$2,'draft',$3,$4,$5::jsonb,$6,$7,$8) returning ${CRITERIA_COLUMNS}`,
    [c.levelCode, c.versionNo, c.decisionMode, c.requiresCalibration, c.criteria, c.deciderRule, c.payRateMethodVersionId, c.payStepKey] as never[],
  );
  return criteria(rows[0]);
}

export async function updateCriteriaDraft(
  w: DbTransaction,
  id: string,
  c: { decisionMode: 'automatic' | 'application'; requiresCalibration: boolean; criteria: unknown; deciderRule: string | null; payRateMethodVersionId: string | null; payStepKey: string | null },
): Promise<boolean> {
  const rows = await sql(w).unsafe(
    `update record.level_criteria_versions set decision_mode = $2, requires_calibration = $3, criteria = $4::jsonb, decider_rule = $5,
        pay_rate_method_version_id = $6, pay_step_key = $7 where id = $1 and status = 'draft' returning id`,
    [id, c.decisionMode, c.requiresCalibration, c.criteria, c.deciderRule, c.payRateMethodVersionId, c.payStepKey] as never[],
  );
  return rows.length === 1;
}

export async function publishCriteria(w: DbTransaction, id: string, levelCode: LevelCode, effectiveFrom: string, drId: string): Promise<boolean> {
  const s = sql(w);
  await s`update record.level_criteria_versions set status = 'superseded' where level_code = ${levelCode} and status = 'published'`;
  const rows = await s`update record.level_criteria_versions set status = 'published', effective_from = ${effectiveFrom}, published_dr_id = ${drId}
                        where id = ${id} and status = 'draft' returning id`;
  return rows.length === 1;
}

// ---- Progress ----------------------------------------------------------------------------------------------------

export interface ProgressRow {
  practitioner_id: string;
  field_id: string;
  target_level_code: LevelCode;
  criteria_version_id: string;
  criteria_results: unknown[];
  all_met: boolean;
  evaluated_at: string;
  under_review_note: 'challenge_open' | 'account_review_open' | null;
}

export async function listProgress(tx: DbTransaction, practitionerId: string): Promise<ProgressRow[]> {
  const rows = await sql(tx)<ProgressRow[]>`select practitioner_id, field_id, target_level_code, criteria_version_id, criteria_results, all_met, evaluated_at, under_review_note
                                           from record.level_progress where practitioner_id = ${practitionerId}`;
  return rows.map((r) => ({ ...r, evaluated_at: iso(r.evaluated_at)! }));
}

export async function upsertProgress(
  w: DbTransaction,
  p: { practitionerId: string; fieldId: string; target: LevelCode; criteriaVersionId: string; results: unknown[]; allMet: boolean },
): Promise<void> {
  const s = sql(w);
  await s`delete from record.level_progress where practitioner_id = ${p.practitionerId} and field_id = ${p.fieldId} and target_level_code <> ${p.target}`;
  await s`insert into record.level_progress (practitioner_id, field_id, target_level_code, criteria_version_id, criteria_results, all_met, evaluated_at)
          values (${p.practitionerId}, ${p.fieldId}, ${p.target}, ${p.criteriaVersionId}, ${s.json(p.results as never)}, ${p.allMet}, now())
          on conflict (practitioner_id, field_id, target_level_code) do update
            set criteria_version_id = excluded.criteria_version_id, criteria_results = excluded.criteria_results,
                all_met = excluded.all_met, evaluated_at = excluded.evaluated_at`;
}

export async function setUnderReviewNote(w: DbTransaction, practitionerId: string, note: ProgressRow['under_review_note'], onlyIf?: ProgressRow['under_review_note']): Promise<void> {
  await sql(w)`update record.level_progress set under_review_note = ${note}
               where practitioner_id = ${practitionerId} and (${onlyIf ?? null}::text is null or under_review_note = ${onlyIf ?? null})`;
}

// ---- Promotion applications --------------------------------------------------------------------------------------

export interface ApplicationRow {
  id: string;
  practitioner_id: string;
  field_id: string;
  target_level_code: LevelCode;
  criteria_version_id: string;
  criteria_snapshot: unknown[];
  status: 'submitted' | 'calibration_pending' | 'under_review' | 'decided' | 'withdrawn';
  calibration_round_id: string | null;
  assigned_decider_user_id: string | null;
  sla_clock_id: string | null;
  decision_due_on: string | null;
  outcome: 'promoted' | 'declined' | null;
  decline_reasons: unknown[] | null;
  decided_dr_id: string | null;
  decided_at: string | null;
  created_at: string;
  lock_version: number;
}

const APPLICATION_COLUMNS = `id, practitioner_id, field_id, target_level_code, criteria_version_id, criteria_snapshot, status, calibration_round_id,
  assigned_decider_user_id, sla_clock_id, decision_due_on::text as decision_due_on, outcome, decline_reasons, decided_dr_id, decided_at, created_at, lock_version`;

function application(r: unknown): ApplicationRow {
  const row = r as ApplicationRow;
  return { ...row, decision_due_on: day(row.decision_due_on), decided_at: iso(row.decided_at), created_at: iso(row.created_at)! };
}

export async function findApplication(tx: DbTransaction, id: string): Promise<ApplicationRow | null> {
  const rows = await sql(tx).unsafe(`select ${APPLICATION_COLUMNS} from record.promotion_applications where id = $1`, [id]);
  return rows[0] ? application(rows[0]) : null;
}

export async function listApplications(tx: DbTransaction, filter: { practitionerId?: string; deciderUserId?: string; open?: boolean }): Promise<ApplicationRow[]> {
  const rows = await sql(tx).unsafe(
    `select ${APPLICATION_COLUMNS} from record.promotion_applications
      where ($1::uuid is null or practitioner_id = $1) and ($2::uuid is null or assigned_decider_user_id = $2)
        and ($3::boolean is null or ($3 = (status not in ('decided','withdrawn'))))
      order by created_at desc limit 200`,
    [filter.practitionerId ?? null, filter.deciderUserId ?? null, filter.open ?? null] as never[],
  );
  return rows.map(application);
}

export async function insertApplication(
  w: DbTransaction,
  a: { id: string; practitionerId: string; fieldId: string; target: LevelCode; criteriaVersionId: string; snapshot: unknown[]; status: ApplicationRow['status'] },
): Promise<ApplicationRow> {
  const rows = await sql(w).unsafe(
    `insert into record.promotion_applications (id, practitioner_id, field_id, target_level_code, criteria_version_id, criteria_snapshot, status)
     values ($1,$2,$3,$4,$5,$6::jsonb,$7) returning ${APPLICATION_COLUMNS}`,
    [a.id, a.practitionerId, a.fieldId, a.target, a.criteriaVersionId, a.snapshot, a.status] as never[],
  );
  return application(rows[0]);
}

export async function updateApplication(
  w: DbTransaction,
  id: string,
  from: readonly ApplicationRow['status'][],
  patch: Partial<{
    status: ApplicationRow['status'];
    calibrationRoundId: string;
    assignedDeciderUserId: string;
    slaClockId: string;
    decisionDueOn: string;
    outcome: 'promoted' | 'declined';
    declineReasons: unknown[];
    decidedDrId: string;
  }>,
): Promise<ApplicationRow | null> {
  const rows = await sql(w).unsafe(
    `update record.promotion_applications set
        status = coalesce($3, status),
        calibration_round_id = coalesce($4, calibration_round_id),
        assigned_decider_user_id = coalesce($5, assigned_decider_user_id),
        sla_clock_id = coalesce($6, sla_clock_id),
        decision_due_on = coalesce($7::date, decision_due_on),
        outcome = coalesce($8, outcome),
        decline_reasons = coalesce($9::jsonb, decline_reasons),
        decided_dr_id = coalesce($10, decided_dr_id),
        decided_at = case when $3 = 'decided' then now() else decided_at end
      where id = $1 and status = any ($2::text[]) returning ${APPLICATION_COLUMNS}`,
    [id, from as never, patch.status ?? null, patch.calibrationRoundId ?? null, patch.assignedDeciderUserId ?? null, patch.slaClockId ?? null,
      patch.decisionDueOn ?? null, patch.outcome ?? null, patch.declineReasons ?? null, patch.decidedDrId ?? null] as never[],
  );
  return rows[0] ? application(rows[0]) : null;
}

/** Open applications assigned to a user (decider load). */
export async function deciderLoads(tx: DbTransaction, userIds: readonly string[]): Promise<Map<string, number>> {
  const rows = await sql(tx)<{ user_id: string; n: number }[]>`select assigned_decider_user_id as user_id, count(*)::int as n from record.promotion_applications
      where assigned_decider_user_id = any (${userIds as string[]}::uuid[]) and status = 'under_review' group by assigned_decider_user_id`;
  return new Map(rows.map((r) => [r.user_id, r.n]));
}

/** Calibration attempts for an application: one `record.promotion.submitted` per attempt (35 R-058). */
export async function calibrationAttempts(tx: DbTransaction, applicationId: string): Promise<number> {
  const rows = await sql(tx)<{ n: number }[]>`select count(*)::int as n from platform.outbox_events
      where type = 'record.promotion.submitted' and aggregate_id = ${applicationId}`;
  return rows[0]?.n ?? 0;
}
