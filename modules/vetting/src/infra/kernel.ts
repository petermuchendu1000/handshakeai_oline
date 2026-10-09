/**
 * Platform kernel calls from vetting commands, in the command's own transaction (03 §2.6 rule 3): audit, SLA clocks,
 * rate limits, file registration and deletion receipts. Clock and file functions check that the calling role is
 * `writer_vetting`, so these run inside `ctx.asWriter('vetting', …)`.
 */
import type { ActorContext, DbTransaction, Instant } from '@pantheons/kernel';
import { at, sql } from './rows';

export interface AuditInput {
  readonly action: 'create' | 'edit' | 'delete' | 'view' | 'download' | 'reveal_pii' | 'retention_execute';
  readonly objectType: string;
  readonly objectId: string | null;
  readonly actor: ActorContext;
  readonly subjectPractitionerId?: string | null;
  readonly purposeCode?: string | null;
  readonly decisionRecordId?: string | null;
  readonly details?: Record<string, string | number | boolean | null>;
}

export async function recordAudit(tx: DbTransaction, a: AuditInput): Promise<void> {
  const s = sql(tx);
  await s`select platform.record_audit(
    p_action => ${a.action}, p_object_type => ${a.objectType}, p_correlation_id => ${a.actor.correlationId},
    p_actor_kind => ${a.actor.kind}, p_object_id => ${a.objectId}, p_actor_user_id => ${a.actor.userId},
    p_actor_job => ${a.actor.job ?? null}, p_subject_practitioner_id => ${a.subjectPractitionerId ?? null},
    p_purpose_code => ${a.purposeCode ?? null}, p_decision_record_id => ${a.decisionRecordId ?? null},
    p_details => ${s.json((a.details ?? {}) as never)})`;
}

// ---- SLA clocks (26 §3.8) ---------------------------------------------------------------------------------------

export interface ClockDefinitionFacts {
  readonly targetParameterKey: string;
  readonly unit: string;
}

/** The active definition's target parameter (31 §9.7 catalogue; seeded by 26). Null when not defined yet. */
export async function clockDefinition(tx: DbTransaction, clockCode: 'SLA-APP-DECIDE' | 'SLA-QUAL-RESULT'): Promise<ClockDefinitionFacts | null> {
  const rows = await sql(tx)<{ target_parameter_key: string; unit: string }[]>`
    select target_parameter_key, unit from platform.sla_definitions where clock_code = ${clockCode} and status = 'active'`;
  const r = rows[0];
  return r ? { targetParameterKey: r.target_parameter_key, unit: r.unit } : null;
}

export async function startClock(
  writer: DbTransaction,
  c: { clockCode: string; subjectType: string; subjectId: string; targetValue: number; parameterVersionRef: string; practitionerId: string; actor: ActorContext },
): Promise<{ clockId: string; dueAt: Instant }> {
  const s = sql(writer);
  const rows = await s<{ id: string }[]>`
    select platform.start_clock(p_clock_code => ${c.clockCode}, p_subject_type => ${c.subjectType}, p_subject_id => ${c.subjectId},
      p_target_value => ${c.targetValue}, p_parameter_version_ref => ${c.parameterVersionRef},
      p_subject_practitioner_id => ${c.practitionerId}, p_actor_kind => ${c.actor.kind}, p_actor_id => ${c.actor.userId},
      p_correlation_id => ${c.actor.correlationId}) as id`;
  const clockId = rows[0]?.id as string;
  const due = await s<{ due_at: Date }[]>`select due_at from platform.sla_clocks where id = ${clockId}`;
  return { clockId, dueAt: at(due[0]?.due_at ?? null) as Instant };
}

export async function pauseClock(writer: DbTransaction, clockId: string, reasonCode: string, decisionRecordId: string, actor: ActorContext): Promise<void> {
  await sql(writer)`select platform.pause_clock(${clockId}, ${reasonCode}, ${decisionRecordId}, ${actor.kind}, ${actor.userId}, ${actor.correlationId})`;
}

export async function resumeClock(writer: DbTransaction, clockId: string, decisionRecordId: string, actor: ActorContext): Promise<Instant> {
  const rows = await sql(writer)<{ due: Date }[]>`select platform.resume_clock(${clockId}, ${decisionRecordId}, ${actor.kind}, ${actor.userId}, ${actor.correlationId}) as due`;
  return at(rows[0]?.due ?? null) as Instant;
}

export async function stopClock(writer: DbTransaction, clockId: string, reason: string, actor: ActorContext): Promise<'met' | 'missed'> {
  const rows = await sql(writer)<{ outcome: 'met' | 'missed' }[]>`select platform.stop_clock(${clockId}, ${reason}, ${actor.kind}, ${actor.userId}, ${actor.correlationId}) as outcome`;
  return rows[0]?.outcome as 'met' | 'missed';
}

export interface ClockState {
  readonly id: string;
  readonly status: 'running' | 'paused' | 'breached' | 'stopped';
  readonly dueAt: Instant;
  readonly pausedAt: Instant | null;
  readonly pausedReason: string | null;
}

export async function readClock(tx: DbTransaction, clockId: string): Promise<ClockState | null> {
  const rows = await sql(tx)<{ id: string; status: ClockState['status']; due_at: Date; paused_at: Date | null; paused_reason: string | null }[]>`
    select id, status, due_at, paused_at, paused_reason from platform.sla_clocks where id = ${clockId}`;
  const r = rows[0];
  return r ? { id: r.id, status: r.status, dueAt: at(r.due_at) as Instant, pausedAt: at(r.paused_at), pausedReason: r.paused_reason } : null;
}

/** Clock pauses with their DR (A-02 "pauses with DR links"). */
export async function clockPauses(tx: DbTransaction, clockId: string): Promise<{ reasonCode: string | null; decisionRecordId: string | null; recordedAt: Instant; eventType: string }[]> {
  const rows = await sql(tx)<{ reason_code: string | null; decision_record_id: string | null; recorded_at: Date; event_type: string }[]>`
    select reason_code, decision_record_id, recorded_at, event_type from platform.sla_clock_events
     where clock_id = ${clockId} and event_type in ('paused','resumed') order by recorded_at`;
  return rows.map((r) => ({ reasonCode: r.reason_code, decisionRecordId: r.decision_record_id, recordedAt: at(r.recorded_at) as Instant, eventType: r.event_type }));
}

// ---- Rate limits, legal holds, files, receipts -----------------------------------------------------------------

export async function checkRateLimit(tx: DbTransaction, policyKey: string, subjectKey: string, limit: number, windowSeconds: number): Promise<{ allowed: boolean; retryAt: Instant | null }> {
  const rows = await sql(tx)<{ allowed: boolean; retry_at: Date | null }[]>`select allowed, retry_at from platform.check_rate_limit(${policyKey}, ${subjectKey}, ${limit}, ${windowSeconds})`;
  const r = rows[0];
  return { allowed: r?.allowed ?? false, retryAt: at(r?.retry_at ?? null) };
}

export async function isUnderLegalHold(tx: DbTransaction, scopeType: 'practitioner' | 'object', scopeId: string): Promise<boolean> {
  const rows = await sql(tx)<{ held: boolean }[]>`select platform.is_under_legal_hold(${scopeType}, ${scopeId}) as held`;
  return rows[0]?.held === true;
}

export async function registerUpload(
  writer: DbTransaction,
  f: { ownerType: string; ownerId: string; practitionerId: string; mimeType: string; sizeBytes: number; maxSizeBytes: number; extension: string },
): Promise<{ fileId: string; objectPath: string }> {
  const rows = await sql(writer)<{ file_id: string; object_path: string }[]>`
    select file_id, object_path from platform.register_upload(
      p_bucket => 'screening', p_path_scope => 'practitioner', p_owner_module => 'vetting', p_owner_type => ${f.ownerType},
      p_owner_id => ${f.ownerId}, p_classification => 'pii:sensitive', p_declared_mime_type => ${f.mimeType},
      p_declared_size_bytes => ${f.sizeBytes}, p_max_size_bytes => ${f.maxSizeBytes}, p_practitioner_id => ${f.practitionerId},
      p_access_permission => 'screening:read', p_extension => ${f.extension})`;
  const r = rows[0];
  if (!r) throw new Error('register_upload returned nothing');
  return { fileId: r.file_id, objectPath: r.object_path };
}

export async function finaliseUpload(writer: DbTransaction, fileId: string, sizeBytes: number, sha256: string, mime: string): Promise<void> {
  await sql(writer)`select platform.finalise_upload(${fileId}, ${sizeBytes}, ${sha256}, ${mime})`;
}

export async function requestFileDeletion(writer: DbTransaction, fileId: string, kind: 'retention' | 'account_deletion'): Promise<'deletion_pending' | 'deferred'> {
  const rows = await sql(writer)<{ outcome: 'deletion_pending' | 'deferred' }[]>`select platform.request_file_deletion(${fileId}, ${kind}) as outcome`;
  return rows[0]?.outcome as 'deletion_pending' | 'deferred';
}

export async function recordDeletionReceipt(
  writer: DbTransaction,
  r: { kind: string; ids: readonly string[]; status: 'executed' | 'held'; practitionerId: string | null; rowCount: number; objectCount: number; practitionerVisible: boolean },
): Promise<string> {
  const s = sql(writer);
  const rows = await s<{ id: string }[]>`
    select platform.record_deletion_receipt(
      p_kind => ${r.kind}, p_owner_module => 'vetting',
      p_scope_digest_sha256 => (select platform.scope_digest(${s.array(r.ids as string[])}::uuid[])),
      p_status => ${r.status}, p_executed_at => case when ${r.status} = 'executed' then now() else null end,
      p_subject_practitioner_id => ${r.practitionerId}, p_row_count => ${r.rowCount}, p_object_count => ${r.objectCount},
      p_is_practitioner_visible => ${r.practitionerVisible}) as id`;
  return rows[0]?.id as string;
}
