/**
 * SQL for qualification attempts (Rule Lock: pinned version, VET-6), per-brief grades (append-only, current = latest
 * per brief through `current_brief_grades_v`), results and per-criterion reasons (append-only, current = the result
 * no revision supersedes, `current_results_v`). 12 §2.2, §3.3.
 */
import type { DbTransaction, Instant } from '@pantheons/kernel';
import type { AttemptStatus } from '../domain/qualification';
import { CriterionBandsV1, type Anchor, type CriterionBands } from '../domain/schemas';
import { at, sql } from './rows';

export interface AttemptRow {
  readonly id: string;
  readonly practitionerId: string;
  readonly qualificationVersionId: string;
  readonly qualificationId: string;
  readonly applicationId: string | null;
  readonly attemptNo: number;
  readonly countsTowardLimit: boolean;
  readonly status: AttemptStatus;
  readonly startedAt: Instant;
  readonly resumeBy: Instant;
  readonly submittedAt: Instant | null;
  readonly authenticityAttestedAt: Instant | null;
  readonly slaClockId: string | null;
  readonly resultDueOn: string | null;
  readonly isOverdue: boolean;
  readonly gradedBriefCount: number;
  readonly excludedBriefCount: number;
  readonly proposedBandCode: string | null;
  readonly graderId: string | null;
  readonly updatedAt: Instant;
  readonly lockVersion: number;
}

type AttemptSql = {
  id: string; practitioner_id: string; qualification_version_id: string; qualification_id: string; application_id: string | null; attempt_no: number; counts_toward_limit: boolean;
  status: AttemptStatus; started_at: Date; resume_by: Date; submitted_at: Date | null; authenticity_attested_at: Date | null; sla_clock_id: string | null; result_due_on: string | null;
  is_overdue: boolean; graded_brief_count: number; excluded_brief_count: number; proposed_band_code: string | null; grader_id: string | null; updated_at: Date; lock_version: number;
};
const ATTEMPT_COLUMNS = `id, practitioner_id, qualification_version_id, qualification_id, application_id, attempt_no, counts_toward_limit, status, started_at, resume_by,
  submitted_at, authenticity_attested_at, sla_clock_id, result_due_on::text as result_due_on, is_overdue, graded_brief_count, excluded_brief_count, proposed_band_code,
  grader_id, updated_at, lock_version`;
function mapAttempt(r: AttemptSql): AttemptRow {
  return {
    id: r.id, practitionerId: r.practitioner_id, qualificationVersionId: r.qualification_version_id, qualificationId: r.qualification_id, applicationId: r.application_id,
    attemptNo: r.attempt_no, countsTowardLimit: r.counts_toward_limit, status: r.status, startedAt: at(r.started_at) as Instant, resumeBy: at(r.resume_by) as Instant,
    submittedAt: at(r.submitted_at), authenticityAttestedAt: at(r.authenticity_attested_at), slaClockId: r.sla_clock_id, resultDueOn: r.result_due_on, isOverdue: r.is_overdue,
    gradedBriefCount: r.graded_brief_count, excludedBriefCount: r.excluded_brief_count, proposedBandCode: r.proposed_band_code, graderId: r.grader_id,
    updatedAt: at(r.updated_at) as Instant, lockVersion: r.lock_version,
  };
}

export async function getAttempt(tx: DbTransaction, attemptId: string, forUpdate = false): Promise<AttemptRow | null> {
  const rows = await sql(tx).unsafe<AttemptSql[]>(`select ${ATTEMPT_COLUMNS} from vetting.qualification_attempts where id = $1${forUpdate ? ' for update' : ''}`, [attemptId]);
  return rows[0] ? mapAttempt(rows[0]) : null;
}

export async function listAttempts(tx: DbTransaction, filter: { practitionerId?: string; qualificationId?: string; applicationId?: string; statuses?: readonly AttemptStatus[]; limit?: number }): Promise<AttemptRow[]> {
  const rows = await sql(tx).unsafe<AttemptSql[]>(
    `select ${ATTEMPT_COLUMNS} from vetting.qualification_attempts
      where ($1::uuid is null or practitioner_id = $1) and ($2::uuid is null or qualification_id = $2) and ($3::uuid is null or application_id = $3)
        and ($4::text[] is null or status = any($4::text[]))
      order by started_at desc limit $5`,
    [filter.practitionerId ?? null, filter.qualificationId ?? null, filter.applicationId ?? null, filter.statuses ? [...filter.statuses] : null, filter.limit ?? 200],
  );
  return rows.map(mapAttempt);
}

/** Attempts past their resume window (expiry job) or graded and unissued for too long (handover job). */
export async function attemptsDue(tx: DbTransaction, kind: 'expire' | 'handover', before: Instant, limit: number): Promise<AttemptRow[]> {
  const where = kind === 'expire' ? `status = 'in_progress' and resume_by < $1` : `status = 'graded' and updated_at < $1`;
  const rows = await sql(tx).unsafe<AttemptSql[]>(`select ${ATTEMPT_COLUMNS} from vetting.qualification_attempts where ${where} order by updated_at limit $2`, [before, limit]);
  return rows.map(mapAttempt);
}

export async function insertAttempt(writer: DbTransaction, a: { practitionerId: string; versionId: string; qualificationId: string; applicationId: string | null; attemptNo: number; startedAt: Instant; resumeBy: Instant }): Promise<string> {
  const rows = await sql(writer)<{ id: string }[]>`
    insert into vetting.qualification_attempts (practitioner_id, qualification_version_id, qualification_id, application_id, attempt_no, started_at, resume_by)
    values (${a.practitionerId}, ${a.versionId}, ${a.qualificationId}, ${a.applicationId}, ${a.attemptNo}, ${a.startedAt}, ${a.resumeBy})
    returning id`;
  return rows[0]?.id as string;
}

export interface AttemptPatch {
  status?: AttemptStatus;
  countsTowardLimit?: boolean;
  submittedAt?: Instant | null;
  authenticityAttestedAt?: Instant | null;
  slaClockId?: string | null;
  resultDueOn?: string | null;
  isOverdue?: boolean;
  gradedBriefCount?: number;
  excludedBriefCount?: number;
  proposedBandCode?: string | null;
  graderId?: string | null;
  resumeBy?: Instant;
}
const ATTEMPT_PATCH: Record<keyof AttemptPatch, string> = {
  status: 'status', countsTowardLimit: 'counts_toward_limit', submittedAt: 'submitted_at', authenticityAttestedAt: 'authenticity_attested_at', slaClockId: 'sla_clock_id',
  resultDueOn: 'result_due_on', isOverdue: 'is_overdue', gradedBriefCount: 'graded_brief_count', excludedBriefCount: 'excluded_brief_count',
  proposedBandCode: 'proposed_band_code', graderId: 'grader_id', resumeBy: 'resume_by',
};

export async function updateAttempt(writer: DbTransaction, attemptId: string, patch: AttemptPatch, expectedLockVersion?: number): Promise<boolean> {
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined) as [keyof AttemptPatch, unknown][];
  if (entries.length === 0) return true;
  const params: unknown[] = [attemptId, ...entries.map(([, v]) => v)];
  let where = 'id = $1';
  if (expectedLockVersion !== undefined) {
    params.push(expectedLockVersion);
    where += ` and lock_version = $${params.length}`;
  }
  const rows = await sql(writer).unsafe<{ id: string }[]>(
    `update vetting.qualification_attempts set ${entries.map(([k], i) => `${ATTEMPT_PATCH[k]} = $${i + 2}`).join(', ')} where ${where} returning id`,
    params as never[],
  );
  return rows.length === 1;
}

// ---- grades -----------------------------------------------------------------------------------------------------

export interface GradeRow {
  readonly id: string;
  readonly attemptId: string;
  readonly briefId: string;
  readonly submissionId: string | null;
  readonly reviewId: string | null;
  readonly status: 'graded' | 'excluded';
  readonly criterionBands: CriterionBands | null;
  readonly refereeId: string | null;
  readonly recordedAt: Instant;
}

export async function currentGrades(tx: DbTransaction, attemptId: string): Promise<GradeRow[]> {
  const rows = await sql(tx)<{ id: string; attempt_id: string; brief_id: string; submission_id: string | null; review_id: string | null; status: 'graded' | 'excluded'; criterion_bands: unknown; referee_id: string | null; recorded_at: Date }[]>`
    select id, attempt_id, brief_id, submission_id, review_id, status, criterion_bands, referee_id, recorded_at from vetting.current_brief_grades_v where attempt_id = ${attemptId}`;
  return rows.map((r) => {
    const bands = r.criterion_bands === null ? null : CriterionBandsV1.safeParse(r.criterion_bands);
    return { id: r.id, attemptId: r.attempt_id, briefId: r.brief_id, submissionId: r.submission_id, reviewId: r.review_id, status: r.status, criterionBands: bands && bands.success ? bands.data : null, refereeId: r.referee_id, recordedAt: at(r.recorded_at) as Instant };
  });
}

export async function insertGrade(writer: DbTransaction, g: { attemptId: string; briefId: string; submissionId: string | null; reviewId: string | null; status: 'graded' | 'excluded'; criterionBands: CriterionBands | null; refereeId: string | null; supersedesId: string | null }): Promise<string> {
  const s = sql(writer);
  const rows = await s<{ id: string }[]>`
    insert into vetting.qualification_brief_grades (attempt_id, brief_id, submission_id, review_id, status, criterion_bands, referee_id, supersedes_id, recorded_by)
    values (${g.attemptId}, ${g.briefId}, ${g.submissionId}, ${g.reviewId}, ${g.status}, ${g.criterionBands === null ? null : s.json(g.criterionBands as never)}, ${g.refereeId}, ${g.supersedesId}, app.uid())
    returning id`;
  return rows[0]?.id as string;
}

// ---- results ----------------------------------------------------------------------------------------------------

export interface ResultRow {
  readonly id: string;
  readonly attemptId: string;
  readonly practitionerId: string;
  readonly qualificationVersionId: string;
  readonly outcome: 'qualified' | 'not_qualified';
  readonly bandCode: string;
  readonly proposedBandCode: string;
  readonly thresholdBandCode: string;
  readonly bandSchemeVersion: number;
  readonly bandOverrideReasonSha256: string | null;
  readonly summarySha256: string;
  readonly isPartiallyGraded: boolean;
  readonly decidedByKind: 'referee' | 'staff';
  readonly decidedBy: string;
  readonly decidedByRoleLabel: string;
  readonly decisionRecordId: string;
  readonly cause: 'initial' | 'challenge_outcome' | 'appeal_outcome';
  readonly supersedesResultId: string | null;
  readonly challengeDeadlineOn: string;
  readonly retakeAvailableOn: string | null;
  readonly validUntil: string | null;
  readonly issuedAt: Instant;
}

type ResultSql = {
  id: string; attempt_id: string; practitioner_id: string; qualification_version_id: string; outcome: ResultRow['outcome']; band_code: string; proposed_band_code: string;
  threshold_band_code: string; band_scheme_version: number; band_override_reason_sha256: string | null; summary_sha256: string; is_partially_graded: boolean;
  decided_by_kind: ResultRow['decidedByKind']; decided_by: string; decided_by_role_label: string; decision_record_id: string; cause: ResultRow['cause']; supersedes_result_id: string | null;
  challenge_deadline_on: string; retake_available_on: string | null; valid_until: string | null; issued_at: Date;
};
const RESULT_COLUMNS = `r.id, r.attempt_id, r.practitioner_id, r.qualification_version_id, r.outcome, r.band_code, r.proposed_band_code, r.threshold_band_code, r.band_scheme_version,
  r.band_override_reason_sha256, r.summary_sha256, r.is_partially_graded, r.decided_by_kind, r.decided_by, r.decided_by_role_label, r.decision_record_id, r.cause,
  r.supersedes_result_id, r.challenge_deadline_on::text as challenge_deadline_on, r.retake_available_on::text as retake_available_on, r.valid_until::text as valid_until, r.issued_at`;
function mapResult(r: ResultSql): ResultRow {
  return {
    id: r.id, attemptId: r.attempt_id, practitionerId: r.practitioner_id, qualificationVersionId: r.qualification_version_id, outcome: r.outcome, bandCode: r.band_code,
    proposedBandCode: r.proposed_band_code, thresholdBandCode: r.threshold_band_code, bandSchemeVersion: r.band_scheme_version, bandOverrideReasonSha256: r.band_override_reason_sha256,
    summarySha256: r.summary_sha256, isPartiallyGraded: r.is_partially_graded, decidedByKind: r.decided_by_kind, decidedBy: r.decided_by, decidedByRoleLabel: r.decided_by_role_label,
    decisionRecordId: r.decision_record_id, cause: r.cause, supersedesResultId: r.supersedes_result_id, challengeDeadlineOn: r.challenge_deadline_on,
    retakeAvailableOn: r.retake_available_on, validUntil: r.valid_until, issuedAt: at(r.issued_at) as Instant,
  };
}

/** The current result (no revision supersedes it) of each attempt, read from the base table under RLS. */
export async function currentResults(tx: DbTransaction, filter: { attemptIds?: readonly string[]; practitionerId?: string; resultId?: string }): Promise<ResultRow[]> {
  const rows = await sql(tx).unsafe<ResultSql[]>(
    `select ${RESULT_COLUMNS} from vetting.qualification_results r
      where not exists (select 1 from vetting.qualification_results s where s.supersedes_result_id = r.id)
        and ($1::uuid[] is null or r.attempt_id = any($1::uuid[])) and ($2::uuid is null or r.practitioner_id = $2) and ($3::uuid is null or r.id = $3)
      order by r.issued_at desc`,
    [filter.attemptIds ? [...filter.attemptIds] : null, filter.practitionerId ?? null, filter.resultId ?? null],
  );
  return rows.map(mapResult);
}

export async function getResult(tx: DbTransaction, resultId: string): Promise<ResultRow | null> {
  const rows = await sql(tx).unsafe<ResultSql[]>(`select ${RESULT_COLUMNS} from vetting.qualification_results r where r.id = $1`, [resultId]);
  return rows[0] ? mapResult(rows[0]) : null;
}

export async function resultHistory(tx: DbTransaction, attemptId: string): Promise<ResultRow[]> {
  const rows = await sql(tx).unsafe<ResultSql[]>(`select ${RESULT_COLUMNS} from vetting.qualification_results r where r.attempt_id = $1 order by r.issued_at`, [attemptId]);
  return rows.map(mapResult);
}

export async function insertResult(writer: DbTransaction, r: Omit<ResultRow, 'id'>): Promise<string> {
  const rows = await sql(writer)<{ id: string }[]>`
    insert into vetting.qualification_results (attempt_id, practitioner_id, qualification_version_id, outcome, band_code, proposed_band_code, threshold_band_code,
      band_scheme_version, band_override_reason_sha256, summary_sha256, is_partially_graded, decided_by_kind, decided_by, decided_by_role_label,
      decision_record_id, cause, supersedes_result_id, challenge_deadline_on, retake_available_on, valid_until, issued_at, recorded_by)
    values (${r.attemptId}, ${r.practitionerId}, ${r.qualificationVersionId}, ${r.outcome}, ${r.bandCode}, ${r.proposedBandCode}, ${r.thresholdBandCode},
      ${r.bandSchemeVersion}, ${r.bandOverrideReasonSha256}, ${r.summarySha256}, ${r.isPartiallyGraded}, ${r.decidedByKind}, ${r.decidedBy}, ${r.decidedByRoleLabel},
      ${r.decisionRecordId}, ${r.cause}, ${r.supersedesResultId}, ${r.challengeDeadlineOn}, ${r.retakeAvailableOn}, ${r.validUntil}, ${r.issuedAt}, app.uid())
    returning id`;
  return rows[0]?.id as string;
}

export interface CriterionRow {
  readonly resultId: string;
  readonly criterionKey: string;
  readonly bandCode: string;
  readonly reasonSha256: string;
  readonly evidenceSubmissionId: string | null;
  readonly evidenceAnchor: Anchor | null;
  readonly clauseId: string | null;
}

export async function insertCriteria(writer: DbTransaction, rows: readonly CriterionRow[]): Promise<void> {
  const s = sql(writer);
  for (const c of rows) {
    await s`insert into vetting.qualification_result_criteria (result_id, criterion_key, band_code, reason_sha256, evidence_submission_id, evidence_anchor, clause_id, recorded_by)
            values (${c.resultId}, ${c.criterionKey}, ${c.bandCode}, ${c.reasonSha256}, ${c.evidenceSubmissionId}, ${c.evidenceAnchor === null ? null : s.json(c.evidenceAnchor as never)}, ${c.clauseId}, app.uid())`;
  }
}

export async function criteriaOf(tx: DbTransaction, resultIds: readonly string[]): Promise<CriterionRow[]> {
  if (resultIds.length === 0) return [];
  const s = sql(tx);
  const rows = await s<{ result_id: string; criterion_key: string; band_code: string; reason_sha256: string; evidence_submission_id: string | null; evidence_anchor: Anchor | null; clause_id: string | null }[]>`
    select result_id, criterion_key, band_code, reason_sha256, evidence_submission_id, evidence_anchor, clause_id
      from vetting.qualification_result_criteria where result_id = any(${s.array(resultIds as string[])}::uuid[]) order by criterion_key`;
  return rows.map((r) => ({ resultId: r.result_id, criterionKey: r.criterion_key, bandCode: r.band_code, reasonSha256: r.reason_sha256, evidenceSubmissionId: r.evidence_submission_id, evidenceAnchor: r.evidence_anchor, clauseId: r.clause_id }));
}
