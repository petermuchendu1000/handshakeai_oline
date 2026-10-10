/**
 * The kernel's AuditRecorder on `platform.record_audit` (26 §4.6), called in the command's own transaction.
 * Wired by the composition root into every CommandEnvironment (`audit: pgAuditRecorder`).
 */
import { toUuid, type AuditRecord, type AuditRecorder, type DbTransaction } from '@pantheons/kernel';
import { sqlOf } from './with-actor';

/**
 * `platform.record_audit` takes every id as `uuid`, but a caller holds the **typed** form of some of them —
 * `ctx.recordDecision` answers `dcr_01M4K…`, and typed ids are what event payloads and command outputs carry
 * (00 §9.1). Passing one raises `invalid input syntax for type uuid`, which aborts the command's transaction; the
 * caller then sees `<MODULE>.INTERNAL {"sqlstate":"25P02"}` for the aborted transaction, not the type error, so the
 * real cause is hidden. `toUuid` accepts either form, so converting here is what the outbox writer already does for
 * the same fields (`modules/platform/src/infra/outbox.ts` `uuidOrNull`) and fixes every caller at once.
 */
const uuidOrNull = (value: string | null | undefined): string | null => (value === null || value === undefined ? null : toUuid(value));

export async function recordAuditRow(tx: DbTransaction, a: AuditRecord): Promise<string> {
  const sql = sqlOf(tx);
  const rows = await sql<{ id: string }[]>`select platform.record_audit(
    p_action => ${a.action}, p_object_type => ${a.objectType}, p_correlation_id => ${uuidOrNull(a.correlationId)},
    p_actor_kind => ${a.actorKind}, p_object_id => ${uuidOrNull(a.objectId)}, p_object_ref => ${a.objectRef ?? null},
    p_result => ${a.result ?? 'success'}, p_denial_code => ${a.denialCode ?? null},
    p_actor_user_id => ${uuidOrNull(a.actorUserId)}, p_actor_api_key_id => ${uuidOrNull(a.actorApiKeyId)}, p_actor_job => ${a.actorJob},
    p_access_grant_id => ${uuidOrNull(a.accessGrantId)}, p_lab_org_id => ${uuidOrNull(a.labOrgId)},
    p_project_id => ${uuidOrNull(a.projectId)}, p_subject_practitioner_id => ${uuidOrNull(a.subjectPractitionerId)},
    p_subject_user_id => ${uuidOrNull(a.subjectUserId)}, p_purpose_code => ${a.purposeCode ?? null},
    p_decision_record_id => ${uuidOrNull(a.decisionRecordId)}, p_details => ${sql.json((a.details ?? {}) as never)},
    p_client_visibility => ${a.clientVisibility ?? null}) as id`;
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('platform.record_audit returned no id');
  return id;
}

export const pgAuditRecorder: AuditRecorder = { recordAudit: recordAuditRow };
