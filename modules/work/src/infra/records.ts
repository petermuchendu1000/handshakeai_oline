/**
 * SQL for skips, problem reports, time corrections, process evidence and training progress (15 §2.2).
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction, Instant } from '@pantheons/kernel';
import type { BriefHandling, ReportCategory, ReportResolution, ReportRoute } from '../domain/problem-reports';
import type { ProcessEventType } from '../domain/policy';
import type { CorrectionStatus, SkipReason } from '../domain/machines';
import { at, atReq, type RawRow } from './rows';

export async function insertSkip(w: DbTransaction, s: { labOrgId: string | null; briefId: string; practitionerId: string; reasonCode: SkipReason; noteSha256: string | null; problemReportId: string | null; loggedSecondsAtSkip: number }): Promise<string> {
  const rows = await sqlOf(w)<{ id: string }[]>`
    insert into work.skips (lab_org_id, brief_id, practitioner_id, reason_code, note_sha256, problem_report_id, logged_seconds_at_skip)
    values (${s.labOrgId}, ${s.briefId}, ${s.practitionerId}, ${s.reasonCode}, ${s.noteSha256}, ${s.problemReportId}, ${s.loggedSecondsAtSkip})
    on conflict (brief_id) do nothing returning id`;
  return (rows[0]?.id as string | undefined) ?? (await sqlOf(w)<{ id: string }[]>`select id from work.skips where brief_id = ${s.briefId}`)[0]?.id as string;
}

export interface ReportRow {
  readonly id: string;
  readonly ref: string;
  readonly labOrgId: string | null;
  readonly briefId: string;
  readonly itemId: string;
  readonly reporterPractitionerId: string;
  readonly reporterRole: 'author' | 'referee';
  readonly category: ReportCategory;
  readonly route: ReportRoute;
  readonly briefHandling: BriefHandling;
  readonly description: string | null;
  readonly clauseId: string | null;
  readonly status: 'sent' | 'acknowledged' | 'resolved';
  readonly acknowledgedAt: Instant | null;
  readonly resolution: ReportResolution | null;
  readonly resolutionNote: string | null;
  readonly resolvedAt: Instant | null;
  readonly slaClockId: string | null;
  readonly createdAt: Instant;
  readonly idempotencyKey: string;
}

export const toReport = (r: RawRow): ReportRow => ({
  id: r['id'] as string,
  ref: r['ref'] as string,
  labOrgId: (r['lab_org_id'] as string | null) ?? null,
  briefId: r['brief_id'] as string,
  itemId: r['item_id'] as string,
  reporterPractitionerId: r['reporter_practitioner_id'] as string,
  reporterRole: r['reporter_role'] as ReportRow['reporterRole'],
  category: r['category'] as ReportCategory,
  route: r['route'] as ReportRoute,
  briefHandling: r['brief_handling'] as BriefHandling,
  description: (r['description'] as string | null) ?? null,
  clauseId: (r['clause_id'] as string | null) ?? null,
  status: r['status'] as ReportRow['status'],
  acknowledgedAt: at(r['acknowledged_at'] as Date | null),
  resolution: (r['resolution'] as ReportResolution | null) ?? null,
  resolutionNote: (r['resolution_note'] as string | null) ?? null,
  resolvedAt: at(r['resolved_at'] as Date | null),
  slaClockId: (r['sla_clock_id'] as string | null) ?? null,
  createdAt: atReq(r['created_at'] as Date),
  idempotencyKey: r['idempotency_key'] as string,
});

export async function findReport(tx: DbTransaction, reportId: string, lock = false): Promise<ReportRow | null> {
  const sql = sqlOf(tx);
  const rows = lock ? await sql<RawRow[]>`select * from work.problem_reports where id = ${reportId} for update` : await sql<RawRow[]>`select * from work.problem_reports where id = ${reportId}`;
  return rows[0] ? toReport(rows[0]) : null;
}

export async function findReportByKey(tx: DbTransaction, key: string): Promise<ReportRow | null> {
  const rows = await sqlOf(tx)<RawRow[]>`select * from work.problem_reports where idempotency_key = ${key}`;
  return rows[0] ? toReport(rows[0]) : null;
}

export async function insertReport(
  w: DbTransaction,
  r: { labOrgId: string | null; briefId: string; itemId: string; reporterPractitionerId: string; reporterRole: ReportRow['reporterRole']; category: ReportCategory; route: ReportRoute; anchor: unknown; description: string | null; clauseId: string | null; attachmentFileId: string | null; briefHandling: BriefHandling; consentShareTextWithLab: boolean; clientReportedAt: Instant | null; idempotencyKey: string },
): Promise<ReportRow> {
  const sql = sqlOf(w);
  const rows = await sql<RawRow[]>`
    insert into work.problem_reports (ref, lab_org_id, brief_id, item_id, reporter_practitioner_id, reporter_role, category, route, anchor, description,
      clause_id, attachment_file_id, brief_handling, consent_share_text_with_lab, client_reported_at, idempotency_key)
    values (app.new_ref('RP'), ${r.labOrgId}, ${r.briefId}, ${r.itemId}, ${r.reporterPractitionerId}, ${r.reporterRole}, ${r.category}, ${r.route},
      ${r.anchor === null ? null : sql.json(r.anchor as never)}, ${r.description}, ${r.clauseId}, ${r.attachmentFileId}, ${r.briefHandling},
      ${r.consentShareTextWithLab}, ${r.clientReportedAt}, ${r.idempotencyKey})
    returning *`;
  return toReport(rows[0] as RawRow);
}

export async function updateReport(
  w: DbTransaction,
  id: string,
  from: readonly ReportRow['status'][],
  p: { status: ReportRow['status']; acknowledgedBy?: string; resolution?: ReportResolution; resolutionNote?: string | null; resolvedBy?: string },
): Promise<ReportRow | null> {
  const rows = await sqlOf(w)<RawRow[]>`
    update work.problem_reports set status = ${p.status},
           acknowledged_by = coalesce(${p.acknowledgedBy ?? null}::uuid, acknowledged_by),
           acknowledged_at = case when ${p.status} = 'acknowledged' then now() else acknowledged_at end,
           resolution = coalesce(${p.resolution ?? null}, resolution),
           resolution_note = coalesce(${p.resolutionNote ?? null}, resolution_note),
           resolved_by = coalesce(${p.resolvedBy ?? null}::uuid, resolved_by),
           resolved_at = case when ${p.status} = 'resolved' then now() else resolved_at end
     where id = ${id} and status = any(${from as string[]}) returning *`;
  return rows[0] ? toReport(rows[0]) : null;
}

/** A set-aside brief may be reopened once its report was resolved `fixed_continue` (§3.3). */
export async function hasFixedContinueReport(tx: DbTransaction, briefId: string): Promise<boolean> {
  const rows = await sqlOf(tx)`select 1 from work.problem_reports where brief_id = ${briefId} and status = 'resolved' and resolution = 'fixed_continue'`;
  return rows.length > 0;
}

/** "N other practitioners reported this" (W-08): distinct other reporters on the item. */
export async function duplicateReporters(tx: DbTransaction, itemId: string, exceptPractitionerId: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`
    select count(distinct reporter_practitioner_id)::int as n from work.problem_reports where item_id = ${itemId} and reporter_practitioner_id <> ${exceptPractitionerId}`;
  return Number(rows[0]?.n ?? 0);
}

// ---- time corrections ----------------------------------------------------------------------------------------

export interface CorrectionRow {
  readonly id: string;
  readonly labOrgId: string | null;
  readonly sessionId: string;
  readonly submissionId: string;
  readonly briefId: string;
  readonly practitionerId: string;
  readonly loggedSeconds: number;
  readonly requestedSeconds: number;
  readonly deltaSeconds: number;
  readonly reason: string;
  readonly thresholdBps: number;
  readonly status: CorrectionStatus;
  readonly decidedBy: string | null;
  readonly decidedAt: Instant | null;
  readonly decisionReason: string | null;
  readonly decisionRecordId: string | null;
  readonly reviewDueAt: Instant | null;
  readonly cycleCutoffAt: Instant | null;
  readonly createdAt: Instant;
}

export const toCorrection = (r: RawRow): CorrectionRow => ({
  id: r['id'] as string,
  labOrgId: (r['lab_org_id'] as string | null) ?? null,
  sessionId: r['session_id'] as string,
  submissionId: r['submission_id'] as string,
  briefId: r['brief_id'] as string,
  practitionerId: r['practitioner_id'] as string,
  loggedSeconds: Number(r['logged_seconds']),
  requestedSeconds: Number(r['requested_seconds']),
  deltaSeconds: Number(r['delta_seconds']),
  reason: r['reason'] as string,
  thresholdBps: Number(r['threshold_bps']),
  status: r['status'] as CorrectionStatus,
  decidedBy: (r['decided_by'] as string | null) ?? null,
  decidedAt: at(r['decided_at'] as Date | null),
  decisionReason: (r['decision_reason'] as string | null) ?? null,
  decisionRecordId: (r['decision_record_id'] as string | null) ?? null,
  reviewDueAt: at(r['review_due_at'] as Date | null),
  cycleCutoffAt: at(r['cycle_cutoff_at'] as Date | null),
  createdAt: atReq(r['created_at'] as Date),
});

export async function findCorrection(tx: DbTransaction, id: string, lock = false): Promise<CorrectionRow | null> {
  const sql = sqlOf(tx);
  const rows = lock ? await sql<RawRow[]>`select * from work.time_corrections where id = ${id} for update` : await sql<RawRow[]>`select * from work.time_corrections where id = ${id}`;
  return rows[0] ? toCorrection(rows[0]) : null;
}

export async function correctionsOfSessions(tx: DbTransaction, sessionIds: readonly string[]): Promise<CorrectionRow[]> {
  if (sessionIds.length === 0) return [];
  const rows = await sqlOf(tx)<RawRow[]>`select * from work.time_corrections where session_id = any(${sessionIds as string[]}) order by created_at`;
  return rows.map(toCorrection);
}

export async function insertCorrection(
  w: DbTransaction,
  c: { labOrgId: string | null; sessionId: string; submissionId: string; briefId: string; practitionerId: string; loggedSeconds: number; requestedSeconds: number; reason: string; thresholdBps: number; status: 'pending' | 'auto_accepted'; reviewDueAt: Instant | null; cycleCutoffAt: Instant | null },
): Promise<CorrectionRow> {
  const rows = await sqlOf(w)<RawRow[]>`
    insert into work.time_corrections (lab_org_id, session_id, submission_id, brief_id, practitioner_id, logged_seconds, requested_seconds, delta_seconds,
      reason, threshold_bps, status, review_due_at, cycle_cutoff_at)
    values (${c.labOrgId}, ${c.sessionId}, ${c.submissionId}, ${c.briefId}, ${c.practitionerId}, ${c.loggedSeconds}, ${c.requestedSeconds},
      ${c.requestedSeconds - c.loggedSeconds}, ${c.reason}, ${c.thresholdBps}, ${c.status}, ${c.reviewDueAt}, ${c.cycleCutoffAt})
    returning *`;
  return toCorrection(rows[0] as RawRow);
}

export async function decideCorrection(
  w: DbTransaction,
  id: string,
  p: { status: 'accepted' | 'rejected' | 'withdrawn'; decidedBy: string | null; decisionReason: string | null; decisionRecordId: string | null },
): Promise<CorrectionRow | null> {
  const rows = await sqlOf(w)<RawRow[]>`
    update work.time_corrections set status = ${p.status}, decided_by = ${p.decidedBy},
           decided_at = case when ${p.status} in ('accepted','rejected') then now() else decided_at end,
           decision_reason = ${p.decisionReason}, decision_record_id = ${p.decisionRecordId}
     where id = ${id} and status = 'pending' returning *`;
  return rows[0] ? toCorrection(rows[0]) : null;
}

/** The correction that currently applies to a session (latest accepted or auto-accepted), for totals. */
export async function pendingCorrectionOf(tx: DbTransaction, sessionId: string): Promise<CorrectionRow | null> {
  const rows = await sqlOf(tx)<RawRow[]>`select * from work.time_corrections where session_id = ${sessionId} and status = 'pending'`;
  return rows[0] ? toCorrection(rows[0]) : null;
}

// ---- process evidence ----------------------------------------------------------------------------------------

export async function insertProcessEvent(
  w: DbTransaction,
  e: { sessionId: string; briefId: string; labOrgId: string | null; practitionerId: string; type: ProcessEventType; questionKey: string | null; charCount: number | null; outcome: string | null; criticNoteId: string | null; occurredAt: Instant; clientEventId: string | null },
): Promise<string | null> {
  const rows = await sqlOf(w)<{ id: string }[]>`
    insert into work.work_process_events (session_id, brief_id, lab_org_id, practitioner_id, type, question_key, char_count, outcome, critic_note_id, occurred_at, client_event_id)
    values (${e.sessionId}, ${e.briefId}, ${e.labOrgId}, ${e.practitionerId}, ${e.type}, ${e.questionKey}, ${e.charCount}, ${e.outcome}, ${e.criticNoteId}, ${e.occurredAt}, ${e.clientEventId})
    on conflict (session_id, client_event_id) do nothing returning id`;
  return rows[0]?.id ?? null;
}

// ---- training ------------------------------------------------------------------------------------------------

export interface TrainingRow {
  readonly id: string;
  readonly practitionerId: string;
  readonly trainingModuleId: string;
  readonly standardVersionId: string;
  readonly engagementId: string;
  readonly placementId: string | null;
  readonly labOrgId: string;
  readonly status: 'in_progress' | 'completed';
  readonly lessons: Record<string, { completed_at: string }>;
  readonly knowledgeCheckAnswers: Record<string, unknown>;
  readonly resumePoint: string | null;
  readonly startedAt: Instant;
  readonly completedAt: Instant | null;
  readonly currentSessionId: string | null;
}

const toTraining = (r: RawRow): TrainingRow => ({
  id: r['id'] as string,
  practitionerId: r['practitioner_id'] as string,
  trainingModuleId: r['training_module_id'] as string,
  standardVersionId: r['standard_version_id'] as string,
  engagementId: r['engagement_id'] as string,
  placementId: (r['placement_id'] as string | null) ?? null,
  labOrgId: r['lab_org_id'] as string,
  status: r['status'] as TrainingRow['status'],
  lessons: (r['lessons'] as TrainingRow['lessons']) ?? {},
  knowledgeCheckAnswers: (r['knowledge_check_answers'] as Record<string, unknown>) ?? {},
  resumePoint: (r['resume_point'] as string | null) ?? null,
  startedAt: atReq(r['started_at'] as Date),
  completedAt: at(r['completed_at'] as Date | null),
  currentSessionId: (r['current_session_id'] as string | null) ?? null,
});

export async function findTraining(tx: DbTransaction, practitionerId: string, trainingModuleId: string): Promise<TrainingRow | null> {
  const rows = await sqlOf(tx)<RawRow[]>`select * from work.training_progress where practitioner_id = ${practitionerId} and training_module_id = ${trainingModuleId}`;
  return rows[0] ? toTraining(rows[0]) : null;
}

export async function findTrainingById(tx: DbTransaction, id: string, lock = false): Promise<TrainingRow | null> {
  const sql = sqlOf(tx);
  const rows = lock ? await sql<RawRow[]>`select * from work.training_progress where id = ${id} for update` : await sql<RawRow[]>`select * from work.training_progress where id = ${id}`;
  return rows[0] ? toTraining(rows[0]) : null;
}

export async function insertTraining(w: DbTransaction, t: { practitionerId: string; trainingModuleId: string; standardVersionId: string; engagementId: string; placementId: string | null; labOrgId: string; startedAt: Instant }): Promise<TrainingRow> {
  const rows = await sqlOf(w)<RawRow[]>`
    insert into work.training_progress (practitioner_id, training_module_id, standard_version_id, engagement_id, placement_id, lab_org_id, started_at)
    values (${t.practitionerId}, ${t.trainingModuleId}, ${t.standardVersionId}, ${t.engagementId}, ${t.placementId}, ${t.labOrgId}, ${t.startedAt})
    returning *`;
  return toTraining(rows[0] as RawRow);
}

export async function saveTraining(w: DbTransaction, id: string, p: { lessons?: Record<string, unknown>; knowledgeCheckAnswers?: Record<string, unknown>; resumePoint?: string | null; status?: 'completed'; completedAt?: Instant; currentSessionId?: string | null }): Promise<void> {
  const sql = sqlOf(w);
  await sql`
    update work.training_progress set
           lessons = coalesce(${p.lessons === undefined ? null : sql.json(p.lessons as never)}, lessons),
           knowledge_check_answers = coalesce(${p.knowledgeCheckAnswers === undefined ? null : sql.json(p.knowledgeCheckAnswers as never)}, knowledge_check_answers),
           resume_point = case when ${p.resumePoint !== undefined} then ${p.resumePoint ?? null} else resume_point end,
           status = coalesce(${p.status ?? null}, status),
           completed_at = coalesce(${p.completedAt ?? null}::timestamptz, completed_at),
           current_session_id = case when ${p.currentSessionId !== undefined} then ${p.currentSessionId ?? null}::uuid else current_session_id end
     where id = ${id}`;
}
