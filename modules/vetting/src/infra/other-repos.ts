/**
 * SQL for AI-assist summaries (staff only), jurisdiction eligibility (public current rows, append-only versions) and
 * screening conversations (v1; recordings never selected for `authenticated`). 12 §2.2, §3.6, §3.7.
 */
import type { DbTransaction, Instant } from '@pantheons/kernel';
import type { AiSummaryStatus } from '../domain/ai-assist';
import type { Eligibility, EligibilityRow, ReasonCategory } from '../domain/eligibility';
import type { AssistClaim } from '../domain/schemas';
import type { FlagReason, ScreeningFormat, ScreeningStatus } from '../domain/screening';
import { at, sql } from './rows';

// ---- ai_assist_summaries ----------------------------------------------------------------------------------------

export interface AiSummaryRow {
  readonly id: string;
  readonly applicationId: string;
  readonly status: AiSummaryStatus;
  readonly model: string | null;
  readonly promptVersion: string | null;
  readonly inputDigestSha256: string | null;
  readonly claims: AssistClaim[] | null;
  readonly reviewerOpenedAt: Instant | null;
  readonly generatedAt: Instant | null;
  readonly lockVersion: number;
}

type AiSql = { id: string; application_id: string; status: AiSummaryStatus; model: string | null; prompt_version: string | null; input_digest_sha256: string | null; claims: AssistClaim[] | null; reviewer_opened_at: Date | null; generated_at: Date | null; lock_version: number };
const mapAi = (r: AiSql): AiSummaryRow => ({ id: r.id, applicationId: r.application_id, status: r.status, model: r.model, promptVersion: r.prompt_version, inputDigestSha256: r.input_digest_sha256, claims: r.claims, reviewerOpenedAt: at(r.reviewer_opened_at), generatedAt: at(r.generated_at), lockVersion: r.lock_version });
const AI_COLUMNS = 'id, application_id, status, model, prompt_version, input_digest_sha256, claims, reviewer_opened_at, generated_at, lock_version';

/** Latest non-superseded summary of an application (staff RLS; `outcome_hint` is never selected here). */
export async function latestAiSummary(tx: DbTransaction, applicationId: string): Promise<AiSummaryRow | null> {
  const rows = await sql(tx).unsafe<AiSql[]>(`select ${AI_COLUMNS} from vetting.ai_assist_summaries where application_id = $1 and status <> 'superseded' order by created_at desc limit 1`, [applicationId]);
  return rows[0] ? mapAi(rows[0]) : null;
}

export async function getAiSummary(tx: DbTransaction, summaryId: string, forUpdate = false): Promise<AiSummaryRow | null> {
  const rows = await sql(tx).unsafe<AiSql[]>(`select ${AI_COLUMNS} from vetting.ai_assist_summaries where id = $1${forUpdate ? ' for update' : ''}`, [summaryId]);
  return rows[0] ? mapAi(rows[0]) : null;
}

export async function queuedAiSummaries(tx: DbTransaction, limit: number): Promise<AiSummaryRow[]> {
  const rows = await sql(tx).unsafe<AiSql[]>(`select ${AI_COLUMNS} from vetting.ai_assist_summaries where status = 'queued' order by created_at limit $1`, [limit]);
  return rows.map(mapAi);
}

export async function insertAiSummary(writer: DbTransaction, applicationId: string, inputDigest: string | null): Promise<string> {
  const rows = await sql(writer)<{ id: string }[]>`insert into vetting.ai_assist_summaries (application_id, status, input_digest_sha256) values (${applicationId}, 'queued', ${inputDigest}) returning id`;
  return rows[0]?.id as string;
}

export async function updateAiSummary(writer: DbTransaction, summaryId: string, p: { status: AiSummaryStatus; model?: string | null; promptVersion?: string | null; inputDigest?: string | null; claims?: AssistClaim[] | null; outcomeHint?: string | null; generatedAt?: Instant | null }): Promise<void> {
  const s = sql(writer);
  await s`update vetting.ai_assist_summaries set status = ${p.status},
            model = coalesce(${p.model ?? null}, model), prompt_version = coalesce(${p.promptVersion ?? null}, prompt_version),
            input_digest_sha256 = coalesce(${p.inputDigest ?? null}, input_digest_sha256),
            claims = coalesce(${p.claims === undefined || p.claims === null ? null : s.json(p.claims as never)}, claims),
            outcome_hint = coalesce(${p.outcomeHint ?? null}, outcome_hint), generated_at = coalesce(${p.generatedAt ?? null}, generated_at)
          where id = ${summaryId}`;
}

export async function supersedeAiSummaries(writer: DbTransaction, applicationId: string): Promise<void> {
  await sql(writer)`update vetting.ai_assist_summaries set status = 'superseded' where application_id = ${applicationId} and status in ('queued','ready','failed')`;
}

export async function markAiOpened(writer: DbTransaction, summaryId: string, now: Instant): Promise<void> {
  await sql(writer)`update vetting.ai_assist_summaries set reviewer_opened_at = coalesce(reviewer_opened_at, ${now}) where id = ${summaryId}`;
}

// ---- jurisdiction_eligibility ----------------------------------------------------------------------------------

type EligSql = { id: string; country_code: string; region_code: string | null; version_no: number; eligibility: Eligibility; reason_category: ReasonCategory | null; expected_on: string | null; waitlist_allowed: boolean; public_note_key: string | null; status: 'current' | 'superseded'; effective_at: Date };

export interface EligibilityFullRow extends EligibilityRow {
  readonly id: string;
  readonly status: 'current' | 'superseded';
  readonly effectiveAt: Instant;
}

function mapElig(r: EligSql): EligibilityFullRow {
  return { id: r.id, countryCode: r.country_code, regionCode: r.region_code, versionNo: r.version_no, eligibility: r.eligibility, reasonCategory: r.reason_category, expectedOn: r.expected_on, waitlistAllowed: r.waitlist_allowed, publicNoteKey: r.public_note_key, status: r.status, effectiveAt: at(r.effective_at) as Instant };
}
const ELIG_COLUMNS = `id, country_code::text as country_code, region_code, version_no, eligibility, reason_category, expected_on::text as expected_on, waitlist_allowed, public_note_key, status, effective_at`;

export async function currentEligibility(tx: DbTransaction, countryCode?: string): Promise<EligibilityFullRow[]> {
  const rows = await sql(tx).unsafe<EligSql[]>(`select ${ELIG_COLUMNS} from vetting.jurisdiction_eligibility where status = 'current' and ($1::text is null or country_code = $1) order by country_code, region_code nulls first`, [countryCode ?? null]);
  return rows.map(mapElig);
}

export async function lockCurrentEligibility(writer: DbTransaction, countryCode: string, regionCode: string | null): Promise<EligibilityFullRow | null> {
  const rows = await sql(writer).unsafe<EligSql[]>(
    `select ${ELIG_COLUMNS} from vetting.jurisdiction_eligibility where country_code = $1 and coalesce(region_code, '') = coalesce($2, '') and status = 'current' for update`,
    [countryCode, regionCode],
  );
  return rows[0] ? mapElig(rows[0]) : null;
}

export async function maxEligibilityVersion(writer: DbTransaction, countryCode: string, regionCode: string | null): Promise<number> {
  const rows = await sql(writer)<{ n: number }[]>`select coalesce(max(version_no), 0) as n from vetting.jurisdiction_eligibility where country_code = ${countryCode} and coalesce(region_code, '') = coalesce(${regionCode}, '')`;
  return Number(rows[0]?.n ?? 0);
}

export async function supersedeEligibility(writer: DbTransaction, id: string): Promise<void> {
  await sql(writer)`update vetting.jurisdiction_eligibility set status = 'superseded' where id = ${id} and status = 'current'`;
}

/**
 * One uuid, minted by the database so it has the same v7 ordering as every row id (the idiom module 11, 13, 18
 * and 25 already use). Needed when a row's id must exist BEFORE the row: a Decision Record's `subject_id` is a
 * uuid, so the subject has to be identifiable at the moment the DR is recorded.
 */
export async function newId(tx: DbTransaction): Promise<string> {
  const rows = await sql(tx)<{ id: string }[]>`select app.uuid_v7() as id`;
  return (rows[0] as { id: string }).id;
}

export async function insertEligibility(
  writer: DbTransaction,
  e: { id: string; countryCode: string; regionCode: string | null; versionNo: number; eligibility: Eligibility; reasonCategory: ReasonCategory | null; expectedOn: string | null; contractingEntityRef: string | null; publicNoteKey: string | null; waitlistAllowed: boolean; setBy: string; effectiveAt: Instant; decisionRecordId: string },
): Promise<string> {
  const rows = await sql(writer)<{ id: string }[]>`
    insert into vetting.jurisdiction_eligibility (id, country_code, region_code, version_no, eligibility, reason_category, expected_on, contracting_entity_ref, public_note_key,
      waitlist_allowed, status, set_by, effective_at, decision_record_id, recorded_by)
    values (${e.id}, ${e.countryCode}, ${e.regionCode}, ${e.versionNo}, ${e.eligibility}, ${e.reasonCategory}, ${e.expectedOn}, ${e.contractingEntityRef}, ${e.publicNoteKey},
      ${e.waitlistAllowed}, 'current', ${e.setBy}, ${e.effectiveAt}, ${e.decisionRecordId}, app.uid())
    returning id`;
  return rows[0]?.id as string;
}

/** D-64 counter through the only write path, `vetting.bump_eligibility_count` (definer). */
export async function bumpEligibilityCount(tx: DbTransaction, c: { countryCode: string; regionCode: string | null; result: Eligibility; source: 'm13' | 's11' | 'e08' | 'e01' }): Promise<void> {
  await sql(tx)`select vetting.bump_eligibility_count(${c.countryCode}, ${c.regionCode}, ${c.result}, ${c.source})`;
}

/** Country names from 26's reference table when it is filled (M-13 labels); empty today in local stacks. */
export async function countryNames(tx: DbTransaction): Promise<Map<string, string>> {
  try {
    return await sql(tx).savepoint(async (sp) => {
      const rows = await sp<{ code: string; name: string }[]>`select code::text as code, name from platform.countries where is_active order by name`;
      return new Map(rows.map((r) => [r.code, r.name]));
    });
  } catch {
    return new Map();
  }
}

// ---- screening_conversations (v1) ------------------------------------------------------------------------------

export interface ScreeningRow {
  readonly id: string;
  readonly attemptId: string;
  readonly format: ScreeningFormat;
  readonly status: ScreeningStatus;
  readonly scheduledAt: Instant | null;
  readonly bookingRef: string | null;
  readonly roomRef: string | null;
  readonly interviewerStaffId: string | null;
  readonly questionSetVersion: number;
  readonly currentQuestionNo: number;
  readonly accommodationRequested: boolean;
  readonly flaggedReason: FlagReason | null;
  readonly transcriptFileId: string | null;
  readonly recordingDeleteOn: string | null;
  readonly recordingDeletedAt: Instant | null;
  readonly lockVersion: number;
}

type ScreeningSql = { id: string; attempt_id: string; format: ScreeningFormat; status: ScreeningStatus; scheduled_at: Date | null; booking_ref: string | null; room_ref: string | null; interviewer_staff_id: string | null; question_set_version: number; current_question_no: number; accommodation_requested: boolean; flagged_reason: FlagReason | null; transcript_file_id: string | null; recording_delete_on: string | null; recording_deleted_at: Date | null; lock_version: number };
/** Never `recording_file_id` (not granted to `authenticated`; C15, R-078). */
const SCREENING_COLUMNS = `id, attempt_id, format, status, scheduled_at, booking_ref, room_ref, interviewer_staff_id, question_set_version, current_question_no, accommodation_requested,
  flagged_reason, transcript_file_id, recording_delete_on::text as recording_delete_on, recording_deleted_at, lock_version`;
const mapScreening = (r: ScreeningSql): ScreeningRow => ({
  id: r.id, attemptId: r.attempt_id, format: r.format, status: r.status, scheduledAt: at(r.scheduled_at), bookingRef: r.booking_ref, roomRef: r.room_ref,
  interviewerStaffId: r.interviewer_staff_id, questionSetVersion: r.question_set_version, currentQuestionNo: r.current_question_no, accommodationRequested: r.accommodation_requested,
  flaggedReason: r.flagged_reason, transcriptFileId: r.transcript_file_id, recordingDeleteOn: r.recording_delete_on, recordingDeletedAt: at(r.recording_deleted_at), lockVersion: r.lock_version,
});

export async function getScreening(tx: DbTransaction, by: { id?: string; attemptId?: string; bookingRef?: string }, forUpdate = false): Promise<ScreeningRow | null> {
  const rows = await sql(tx).unsafe<ScreeningSql[]>(
    `select ${SCREENING_COLUMNS} from vetting.screening_conversations where ($1::uuid is null or id = $1) and ($2::uuid is null or attempt_id = $2) and ($3::text is null or booking_ref = $3)
       and ($1::uuid is not null or $2::uuid is not null or $3::text is not null) limit 1${forUpdate ? ' for update' : ''}`,
    [by.id ?? null, by.attemptId ?? null, by.bookingRef ?? null],
  );
  return rows[0] ? mapScreening(rows[0]) : null;
}

export async function insertScreening(writer: DbTransaction, s0: { attemptId: string; format: ScreeningFormat; status: ScreeningStatus; questionSetVersion: number; accommodationRequested: boolean; scheduledAt?: Instant | null; bookingRef?: string | null; interviewerStaffId?: string | null }): Promise<string> {
  const rows = await sql(writer)<{ id: string }[]>`
    insert into vetting.screening_conversations (attempt_id, format, status, question_set_version, accommodation_requested, scheduled_at, booking_ref, interviewer_staff_id)
    values (${s0.attemptId}, ${s0.format}, ${s0.status}, ${s0.questionSetVersion}, ${s0.accommodationRequested}, ${s0.scheduledAt ?? null}, ${s0.bookingRef ?? null}, ${s0.interviewerStaffId ?? null})
    returning id`;
  return rows[0]?.id as string;
}

export interface ScreeningPatch {
  format?: ScreeningFormat;
  status?: ScreeningStatus;
  scheduledAt?: Instant | null;
  bookingRef?: string | null;
  roomRef?: string | null;
  interviewerStaffId?: string | null;
  currentQuestionNo?: number;
  accommodationRequested?: boolean;
  flaggedReason?: FlagReason | null;
  transcriptFileId?: string | null;
  recordingFileId?: string | null;
  recordingDeleteOn?: string | null;
  recordingDeletedAt?: Instant | null;
}
const SCREENING_PATCH: Record<keyof ScreeningPatch, string> = {
  format: 'format', status: 'status', scheduledAt: 'scheduled_at', bookingRef: 'booking_ref', roomRef: 'room_ref', interviewerStaffId: 'interviewer_staff_id',
  currentQuestionNo: 'current_question_no', accommodationRequested: 'accommodation_requested', flaggedReason: 'flagged_reason', transcriptFileId: 'transcript_file_id',
  recordingFileId: 'recording_file_id', recordingDeleteOn: 'recording_delete_on', recordingDeletedAt: 'recording_deleted_at',
};

export async function updateScreening(writer: DbTransaction, id: string, patch: ScreeningPatch): Promise<void> {
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined) as [keyof ScreeningPatch, unknown][];
  if (entries.length === 0) return;
  await sql(writer).unsafe(`update vetting.screening_conversations set ${entries.map(([k], i) => `${SCREENING_PATCH[k]} = $${i + 2}`).join(', ')} where id = $1`, [id, ...entries.map(([, v]) => v)] as never[]);
}

/** Recording file id: writer and system only (C15; never selected for `authenticated`). */
export async function recordingFileId(tx: DbTransaction, conversationId: string): Promise<string | null> {
  const rows = await sql(tx)<{ recording_file_id: string | null }[]>`select recording_file_id from vetting.screening_conversations where id = ${conversationId}`;
  return rows[0]?.recording_file_id ?? null;
}

/** Recordings due for deletion (C15 job). */
export async function recordingsDue(tx: DbTransaction, today: string, limit: number): Promise<{ id: string; recordingFileId: string; attemptId: string }[]> {
  const rows = await sql(tx)<{ id: string; recording_file_id: string; attempt_id: string }[]>`
    select id, recording_file_id, attempt_id from vetting.screening_conversations
     where recording_file_id is not null and recording_delete_on <= ${today}::date order by recording_delete_on limit ${limit}`;
  return rows.map((r) => ({ id: r.id, recordingFileId: r.recording_file_id, attemptId: r.attempt_id }));
}

// ---- erasure and retention (D-08, 35 R-122, R-123) -------------------------------------------------------------

/** Deletes a practitioner's erasable texts (`app_retention`); returns the ids for the deletion receipt. */
export async function deleteTextsOf(retention: DbTransaction, practitionerId: string, kinds: readonly string[] | null): Promise<string[]> {
  const s = sql(retention);
  const rows = await s<{ id: string }[]>`
    delete from vetting.vetting_texts where practitioner_id = ${practitionerId}
       and (${kinds === null} or kind = any(${s.array((kinds ?? []) as string[])}::text[]))
    returning id`;
  return rows.map((r) => r.id);
}

/** Case notes and AI summaries of applications (`app_retention`). */
export async function deleteApplicationEvidence(retention: DbTransaction, applicationIds: readonly string[]): Promise<{ notes: string[]; summaries: string[] }> {
  if (applicationIds.length === 0) return { notes: [], summaries: [] };
  const s = sql(retention);
  const notes = await s<{ id: string }[]>`delete from vetting.case_notes where application_id = any(${s.array(applicationIds as string[])}::uuid[]) returning id`;
  const summaries = await s<{ id: string }[]>`delete from vetting.ai_assist_summaries where application_id = any(${s.array(applicationIds as string[])}::uuid[]) returning id`;
  return { notes: notes.map((r) => r.id), summaries: summaries.map((r) => r.id) };
}

/** Screening files of a practitioner (system role; ids only). */
export async function screeningFilesOf(tx: DbTransaction, practitionerId: string): Promise<{ conversationId: string; transcriptFileId: string | null; recordingFileId: string | null }[]> {
  const rows = await sql(tx)<{ id: string; transcript_file_id: string | null; recording_file_id: string | null }[]>`
    select c.id, c.transcript_file_id, c.recording_file_id from vetting.screening_conversations c
      join vetting.qualification_attempts a on a.id = c.attempt_id where a.practitioner_id = ${practitionerId}`;
  return rows.map((r) => ({ conversationId: r.id, transcriptFileId: r.transcript_file_id, recordingFileId: r.recording_file_id }));
}

/** Decided applications past the retention window whose texts are still held (redaction job). */
export async function decidedBefore(tx: DbTransaction, before: string, limit: number): Promise<{ id: string; practitionerId: string }[]> {
  const rows = await sql(tx)<{ id: string; practitioner_id: string }[]>`
    select a.id, a.practitioner_id from vetting.applications a
      join vetting.vetting_decisions d on d.id = a.current_decision_id
     where a.status = 'decided' and d.outcome in ('decline','waitlist') and d.issued_at < ${before}
       and exists (select 1 from vetting.vetting_texts t where t.sha256 = d.reasoning_sha256)
     order by d.issued_at limit ${limit}`;
  return rows.map((r) => ({ id: r.id, practitionerId: r.practitioner_id }));
}

/** Deletes the reasoning texts referenced by an application's decisions (`app_retention`); counts and hashes stay. */
export async function deleteDecisionTexts(retention: DbTransaction, applicationId: string): Promise<string[]> {
  const rows = await sql(retention)<{ id: string }[]>`
    delete from vetting.vetting_texts t using vetting.vetting_decisions d
     where d.application_id = ${applicationId} and t.sha256 in (d.reasoning_sha256, coalesce(d.what_would_change_sha256, ''))
    returning t.id`;
  return rows.map((r) => r.id);
}

export async function clearRecording(writer: DbTransaction, conversationId: string, now: string): Promise<void> {
  await sql(writer)`update vetting.screening_conversations set recording_file_id = null, recording_deleted_at = ${now} where id = ${conversationId}`;
}
