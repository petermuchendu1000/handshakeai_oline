/**
 * Kernel commands and read helpers profile calls in its own transaction (03 §2.6 rule 3): platform.record_audit,
 * RegisterUpload / FinaliseUpload / RequestFileDeletion, the SLA clock commands, standing.AttachEvidence,
 * RecordDeletionReceipt, IsUnderLegalHold and business-time arithmetic. One function per statement (37 §2).
 */
import { sqlOf } from '@pantheons/db';
import { fail, ok, type DbTransaction, type Instant, type ParameterReader, type Result } from '@pantheons/kernel';
import { PROFILE_ERRORS } from '../domain/errors';

export interface AuditInput {
  readonly action: 'create' | 'edit' | 'delete' | 'view' | 'permission_change';
  readonly objectType: string;
  readonly objectId: string | null;
  readonly correlationId: string;
  readonly actorKind: 'practitioner' | 'staff' | 'system' | 'lab_member' | 'anonymous' | 'api_key';
  readonly actorUserId: string | null;
  readonly actorJob?: string | null;
  readonly details?: Record<string, string | number | boolean | null>;
}

export async function recordAudit(tx: DbTransaction, a: AuditInput): Promise<void> {
  const sql = sqlOf(tx);
  await sql`select platform.record_audit(
    p_action => ${a.action}, p_object_type => ${a.objectType}, p_correlation_id => ${a.correlationId},
    p_actor_kind => ${a.actorKind}, p_object_id => ${a.objectId}, p_actor_user_id => ${a.actorUserId},
    p_actor_job => ${a.actorJob ?? null}, p_details => ${sql.json((a.details ?? {}) as never)})`;
}

/** Audit helper bound to a command's actor. */
export function auditAs(actor: { kind: string; userId: string | null; job?: string; correlationId: string }) {
  return {
    actorKind: (actor.kind === 'system' ? 'system' : actor.kind) as AuditInput['actorKind'],
    actorUserId: actor.userId,
    actorJob: actor.job ?? null,
    correlationId: actor.correlationId,
  };
}

export async function newId(tx: DbTransaction): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`select app.uuid_v7() as id`;
  return (rows[0] as { id: string }).id;
}

export async function registerUpload(
  tx: DbTransaction,
  r: { bucket: 'cv-documents' | 'evidence'; ownerType: string; ownerId: string; practitionerId: string; classification: string; mimeType: string; sizeBytes: number; maxBytes: number; fileName: string; extension: string | null; userId: string | null; accessPermission: string | null },
): Promise<{ fileId: string; objectPath: string; uploadExpiresAt: Date }> {
  const rows = await sqlOf(tx)<{ file_id: string; object_path: string; upload_expires_at: Date }[]>`
    select file_id, object_path, upload_expires_at from platform.register_upload(
      p_bucket => ${r.bucket}, p_path_scope => 'practitioner', p_owner_module => 'profile', p_owner_type => ${r.ownerType},
      p_owner_id => ${r.ownerId}, p_classification => ${r.classification}, p_declared_mime_type => ${r.mimeType},
      p_declared_size_bytes => ${r.sizeBytes}, p_max_size_bytes => ${r.maxBytes}, p_practitioner_id => ${r.practitionerId},
      p_access_permission => ${r.accessPermission}, p_original_filename => ${r.fileName}, p_extension => ${r.extension},
      p_uploaded_by_user_id => ${r.userId})`;
  const row = rows[0] as { file_id: string; object_path: string; upload_expires_at: Date };
  return { fileId: row.file_id, objectPath: row.object_path, uploadExpiresAt: row.upload_expires_at };
}

export async function finaliseUpload(tx: DbTransaction, fileId: string, sizeBytes: number, sha256: string, sniffedMime: string | null): Promise<void> {
  await sqlOf(tx)`select platform.finalise_upload(${fileId}, ${sizeBytes}, ${sha256}, ${sniffedMime})`;
}

export async function requestFileDeletion(tx: DbTransaction, fileId: string, kind: 'retention' | 'erasure' | 'practitioner_request'): Promise<string> {
  const rows = await sqlOf(tx)<{ r: string }[]>`select platform.request_file_deletion(${fileId}, ${kind}) as r`;
  return (rows[0] as { r: string }).r;
}

export interface FileFacts {
  readonly fileId: string;
  readonly bucket: string;
  readonly objectPath: string;
  readonly status: string;
  readonly scanStatus: string;
  readonly mimeType: string;
  readonly sha256: string | null;
}

/** Profile-owned file facts (app_system and writer roles read platform.files). */
export async function fileFacts(tx: DbTransaction, fileId: string): Promise<FileFacts | null> {
  const rows = await sqlOf(tx)<{ id: string; bucket: string; object_path: string; status: string; scan_status: string; declared_mime_type: string; sha256: string | null }[]>`
    select id, bucket, object_path, status, scan_status, declared_mime_type, sha256 from platform.files where id = ${fileId} and owner_module = 'profile'`;
  const r = rows[0];
  return r ? { fileId: r.id, bucket: r.bucket, objectPath: r.object_path, status: r.status, scanStatus: r.scan_status, mimeType: r.declared_mime_type, sha256: r.sha256 } : null;
}

/** The contracting entity's business calendar (GB-ENG, ADR-0015); read with the request or system role. */
export async function contractingCalendarId(tx: DbTransaction): Promise<string | null> {
  const rows = await sqlOf(tx)<{ id: string }[]>`select id from platform.business_calendars where code = 'GB-ENG'`;
  return rows[0]?.id ?? null;
}

const isClockUnavailable = (e: unknown) => e instanceof Error && /DEFINITION_MISSING|CALENDAR_INCOMPLETE|PARAMETER_MISSING|CLOCK_ALREADY_OPEN/.test(e.message);

/**
 * StartClock fails closed without an active definition (35 R-136): run in a savepoint so a missing definition comes
 * back as the typed dependency failure PROFILE.CLOCK_UNAVAILABLE instead of aborting the transaction.
 */
export async function startClock(
  tx: DbTransaction,
  c: { code: 'SLA-CRED-VERIFY' | 'SLA-IDV-REVIEW'; subjectType: string; subjectId: string; targetValue: number; parameterRef: string; calendarId: string | null; practitionerId: string; correlationId: string; actorKind: string; actorId: string | null },
): Promise<Result<string>> {
  try {
    const id = await sqlOf(tx).savepoint(async (sp) => {
      const rows = await sp<{ id: string }[]>`
        select platform.start_clock(p_clock_code => ${c.code}, p_subject_type => ${c.subjectType}, p_subject_id => ${c.subjectId},
          p_target_value => ${c.targetValue}, p_parameter_version_ref => ${c.parameterRef}, p_calendar_id => ${c.calendarId},
          p_subject_practitioner_id => ${c.practitionerId}, p_actor_kind => ${c.actorKind}, p_actor_id => ${c.actorId},
          p_correlation_id => ${c.correlationId}) as id`;
      return (rows[0] as { id: string }).id;
    });
    return ok(id);
  } catch (error) {
    if (isClockUnavailable(error)) return fail({ ...PROFILE_ERRORS.clockUnavailable, details: { clock: c.code } });
    throw error;
  }
}

type ClockActor = { kind: string; id: string | null; correlationId: string };

/** Clock transitions are best-effort when the clock is already in the target state (a savepoint absorbs CONFLICT). */
async function clockCall(tx: DbTransaction, run: (sp: Parameters<Parameters<ReturnType<typeof sqlOf>['savepoint']>[0]>[0]) => Promise<unknown>): Promise<boolean> {
  try {
    await sqlOf(tx).savepoint(async (sp) => {
      await run(sp);
    });
    return true;
  } catch (error) {
    if (error instanceof Error && /CONFLICT|NOT_FOUND/.test(error.message)) return false;
    throw error;
  }
}

export function pauseClock(tx: DbTransaction, clockId: string, reason: string, drId: string, a: ClockActor): Promise<boolean> {
  return clockCall(tx, (sp) => sp`select platform.pause_clock(${clockId}, ${reason}, ${drId}, ${a.kind}, ${a.id}, ${a.correlationId})`);
}

export function resumeClock(tx: DbTransaction, clockId: string, drId: string, a: ClockActor): Promise<boolean> {
  return clockCall(tx, (sp) => sp`select platform.resume_clock(${clockId}, ${drId}, ${a.kind}, ${a.id}, ${a.correlationId})`);
}

export function stopClock(tx: DbTransaction, clockId: string, reason: string, a: ClockActor): Promise<boolean> {
  return clockCall(tx, (sp) => sp`select platform.stop_clock(${clockId}, ${reason}, ${a.kind}, ${a.id}, ${a.correlationId})`);
}

/** standing.AttachEvidence (kernel): immutable, hashed evidence item for a clean evidence file. */
export async function attachEvidence(
  tx: DbTransaction,
  e: { fileId: string; practitionerId: string; capturedBy: { kind: 'staff' | 'practitioner' | 'system'; userId: string | null }; description: string | null; mediaKind: 'document' | 'json_snapshot' | 'image'; correlationId: string; sourceRef: { type: string; id: string } },
): Promise<Result<string>> {
  const sql = sqlOf(tx);
  const rows = await sql<{ evidence_item_id: string }[]>`
      select evidence_item_id from standing.attach_evidence(${sql.json({
        fileId: e.fileId,
        mediaKind: e.mediaKind,
        source: 'credential_check',
        sourceRef: e.sourceRef,
        capturedBy: e.capturedBy,
        subjectPractitionerId: e.practitionerId,
        description: e.description,
        correlationId: e.correlationId,
        locale: 'en',
      } as never)})`;
  return ok((rows[0] as { evidence_item_id: string }).evidence_item_id);
}

export async function isUnderLegalHold(tx: DbTransaction, practitionerId: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ held: boolean }[]>`select platform.is_under_legal_hold('practitioner', ${practitionerId}) as held`;
  return Boolean(rows[0]?.held);
}

export async function recordDeletionReceipt(
  tx: DbTransaction,
  r: { kind: string; practitionerId: string; status: 'executed' | 'held'; rowCount: number; objectCount: number; categoryCode: string | null },
): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    select platform.record_deletion_receipt(p_kind => ${r.kind}, p_owner_module => 'profile',
      p_scope_digest_sha256 => platform.scope_digest(array[${r.practitionerId}::uuid]), p_status => ${r.status},
      p_category_code => ${r.categoryCode}, p_subject_practitioner_id => ${r.practitionerId}, p_row_count => ${r.rowCount},
      p_object_count => ${r.objectCount}, p_is_practitioner_visible => false) as id`;
  return (rows[0] as { id: string }).id;
}

/** Business time on the contracting entity's calendar (GB-ENG, ADR-0015). */
export async function addBusinessDays(tx: DbTransaction, calendarId: string | null, from: Instant, days: number): Promise<Date> {
  const rows = await sqlOf(tx)<{ t: Date }[]>`select platform.add_business_time(${calendarId}, ${from}::timestamptz, ${days}, 'business_days') as t`;
  return (rows[0] as { t: Date }).t;
}

/** Numeric and JSON parameters, failing closed with PLATFORM.PARAMETER_MISSING (00 §12.3). */
export async function numberParam(ctx: { getParameter: ParameterReader['getParameter']; now: Instant }, key: string): Promise<Result<{ value: number; ref: string }>> {
  const r = await ctx.getParameter<unknown>(key, ctx.now);
  if (!r.ok) return r;
  const v = r.value.value;
  return typeof v === 'number' && Number.isFinite(v) ? ok({ value: v, ref: `${key}@v${r.value.versionNo}` }) : fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
}

export async function jsonParam<T>(ctx: { getParameter: ParameterReader['getParameter']; now: Instant }, key: string, guard: (v: unknown) => v is T): Promise<Result<T>> {
  const r = await ctx.getParameter<unknown>(key, ctx.now);
  if (!r.ok) return r;
  return guard(r.value.value) ? ok(r.value.value) : fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
}

export const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
export const isNumberArray = (v: unknown): v is number[] => Array.isArray(v) && v.every((x) => typeof x === 'number');
