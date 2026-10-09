/**
 * 26's kernel functions 19 calls in its own transaction: SLA-PROMOTION clocks (StartClock, StopClock, ExplainBreach;
 * caller is writer_record, the definition's owner), legal holds and deletion receipts (19 §4.9).
 */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, sql } from './sql';

export interface ClockRow {
  id: string;
  status: 'running' | 'paused' | 'breached' | 'stopped';
  due_at: string;
  breached_at: string | null;
  breach_explained_at: string | null;
}

/** Starts SLA-PROMOTION inside a savepoint: a missing definition or calendar returns null instead of aborting. */
export async function startPromotionClock(
  w: DbTransaction,
  c: { applicationId: string; targetDays: number; parameterVersionRef: string; practitionerId: string; actorKind: string; actorId: string | null; correlationId: string },
): Promise<ClockRow | null> {
  try {
    return await sql(w).savepoint(async (sp) => {
      const ids = await sp<{ id: string }[]>`select platform.start_clock(
          p_clock_code => 'SLA-PROMOTION', p_subject_type => 'promotion_application', p_subject_id => ${c.applicationId},
          p_target_value => ${c.targetDays}, p_parameter_version_ref => ${c.parameterVersionRef},
          p_subject_practitioner_id => ${c.practitionerId}, p_actor_kind => ${c.actorKind}, p_actor_id => ${c.actorId},
          p_correlation_id => ${c.correlationId}) as id`;
      const rows = await sp<ClockRow[]>`select id, status, due_at, breached_at, breach_explained_at from platform.sla_clocks where id = ${ids[0]!.id}`;
      const r = rows[0]!;
      return { ...r, due_at: iso(r.due_at)!, breached_at: iso(r.breached_at), breach_explained_at: iso(r.breach_explained_at) };
    });
  } catch {
    return null;
  }
}

export async function findClock(tx: DbTransaction, id: string): Promise<ClockRow | null> {
  const rows = await sql(tx)<ClockRow[]>`select id, status, due_at, breached_at, breach_explained_at from platform.sla_clocks where id = ${id}`;
  const r = rows[0];
  return r ? { ...r, due_at: iso(r.due_at)!, breached_at: iso(r.breached_at), breach_explained_at: iso(r.breach_explained_at) } : null;
}

export async function stopClock(w: DbTransaction, id: string, reason: string, actorKind: string, actorId: string | null, correlationId: string): Promise<string> {
  const rows = await sql(w)<{ outcome: string }[]>`select platform.stop_clock(${id}, ${reason}, ${actorKind}, ${actorId}, ${correlationId}) as outcome`;
  return rows[0]!.outcome;
}

export async function explainBreach(w: DbTransaction, id: string, reasonCode: string, note: string | null, actorKind: string, actorId: string | null, correlationId: string): Promise<void> {
  await sql(w)`select platform.explain_breach(${id}, ${reasonCode}, ${note}, ${actorKind}, ${actorId}, ${correlationId})`;
}

export async function isUnderLegalHold(tx: DbTransaction, practitionerId: string): Promise<boolean> {
  const rows = await sql(tx)<{ held: boolean }[]>`select platform.is_under_legal_hold('practitioner', ${practitionerId}) as held`;
  return rows[0]?.held ?? false;
}

export async function recordDeletionReceipt(w: DbTransaction, r: { practitionerId: string | null; ids: readonly string[]; status: 'executed' | 'held'; rowCount: number; kind?: 'account_deletion' | 'retention' }): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`select platform.record_deletion_receipt(
      p_kind => ${r.kind ?? 'account_deletion'}, p_owner_module => 'record', p_scope_digest_sha256 => platform.scope_digest(${r.ids as string[]}::uuid[]),
      p_status => ${r.status}, p_subject_practitioner_id => ${r.practitionerId}, p_row_count => ${r.rowCount},
      p_is_practitioner_visible => true) as id`;
  return rows[0]!.id;
}

/** Asks 26 to delete a file (RequestFileDeletion kernel; retention executes it with a receipt). */
export async function requestFileDeletion(w: DbTransaction, fileId: string): Promise<void> {
  await sql(w)`select platform.request_file_deletion(${fileId}, 'account_deletion')`;
}

/** RegisterUpload + FinaliseUpload for a rendered PDF (26 §4.3); returns the file id and the path to write. */
export async function registerPdf(
  w: DbTransaction,
  f: { ownerType: 'record_snapshot' | 'reference_letter'; ownerId: string; practitionerId: string; sizeBytes: number },
): Promise<{ fileId: string; objectPath: string }> {
  const rows = await sql(w)<{ file_id: string; object_path: string }[]>`select file_id, object_path from platform.register_upload(
      p_bucket => 'record-documents', p_path_scope => 'practitioner', p_owner_module => 'record', p_owner_type => ${f.ownerType},
      p_owner_id => ${f.ownerId}, p_classification => 'pii:direct', p_declared_mime_type => 'application/pdf',
      p_declared_size_bytes => ${f.sizeBytes}, p_max_size_bytes => ${10 * 1024 * 1024}, p_practitioner_id => ${f.practitionerId},
      p_extension => 'pdf')`;
  return { fileId: rows[0]!.file_id, objectPath: rows[0]!.object_path };
}

export async function finaliseUpload(w: DbTransaction, fileId: string, sizeBytes: number, sha256: string): Promise<void> {
  await sql(w)`select platform.finalise_upload(${fileId}, ${sizeBytes}, ${sha256}, 'application/pdf')`;
}
