/**
 * The kernel's AuditRecorder on `platform.record_audit` (26 §4.6), called in the command's own transaction.
 * Wired by the composition root into every CommandEnvironment (`audit: pgAuditRecorder`).
 */
import type { AuditRecord, AuditRecorder, DbTransaction } from '@pantheons/kernel';
import { sqlOf } from './with-actor';

export async function recordAuditRow(tx: DbTransaction, a: AuditRecord): Promise<string> {
  const sql = sqlOf(tx);
  const rows = await sql<{ id: string }[]>`select platform.record_audit(
    p_action => ${a.action}, p_object_type => ${a.objectType}, p_correlation_id => ${a.correlationId},
    p_actor_kind => ${a.actorKind}, p_object_id => ${a.objectId}, p_object_ref => ${a.objectRef ?? null},
    p_result => ${a.result ?? 'success'}, p_denial_code => ${a.denialCode ?? null},
    p_actor_user_id => ${a.actorUserId}, p_actor_api_key_id => ${a.actorApiKeyId}, p_actor_job => ${a.actorJob},
    p_access_grant_id => ${a.accessGrantId ?? null}, p_lab_org_id => ${a.labOrgId ?? null},
    p_project_id => ${a.projectId ?? null}, p_subject_practitioner_id => ${a.subjectPractitionerId ?? null},
    p_subject_user_id => ${a.subjectUserId ?? null}, p_purpose_code => ${a.purposeCode ?? null},
    p_decision_record_id => ${a.decisionRecordId ?? null}, p_details => ${sql.json((a.details ?? {}) as never)},
    p_client_visibility => ${a.clientVisibility ?? null}) as id`;
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('platform.record_audit returned no id');
  return id;
}

export const pgAuditRecorder: AuditRecorder = { recordAudit: recordAuditRow };
