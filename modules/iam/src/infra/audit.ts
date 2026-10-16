/**
 * RecordAudit (26 §4.6) from IAM commands: the platform kernel function `platform.record_audit`, called in the
 * command's own transaction. As a writer or system role the caller names the actor; the function derives the
 * tenant visibility (D-19) when `labOrgId` is set.
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export interface AuditInput {
  /** A subset of the kernel's `AuditAction` (`packages/kernel/src/audit.ts`), which is `ck_audit_log__action`. */
  readonly action: 'login' | 'logout' | 'create' | 'edit' | 'delete' | 'permission_change' | 'config_change' | 'view';
  readonly objectType: string;
  readonly objectId: string | null;
  readonly correlationId: string;
  readonly actorKind: 'anonymous' | 'practitioner' | 'lab_member' | 'staff' | 'api_key' | 'system';
  readonly actorUserId: string | null;
  readonly actorJob?: string | null;
  readonly subjectUserId?: string | null;
  readonly labOrgId?: string | null;
  readonly accessGrantId?: string | null;
  readonly details?: Record<string, string | number | boolean | null>;
  /** Defaults by actor kind inside the kernel (D-19); staff-access facts set `visible` explicitly (C16, R-003). */
  readonly clientVisibility?: 'none' | 'visible' | 'aggregate_only';
}

export async function recordAudit(tx: DbTransaction, a: AuditInput): Promise<void> {
  const sql = sqlOf(tx);
  await sql`select platform.record_audit(
    p_action => ${a.action}, p_object_type => ${a.objectType}, p_correlation_id => ${a.correlationId},
    p_actor_kind => ${a.actorKind}, p_object_id => ${a.objectId}, p_actor_user_id => ${a.actorUserId},
    p_actor_job => ${a.actorJob ?? null}, p_subject_user_id => ${a.subjectUserId ?? null},
    p_lab_org_id => ${a.labOrgId ?? null}, p_access_grant_id => ${a.accessGrantId ?? null},
    p_details => ${sql.json((a.details ?? {}) as never)}, p_client_visibility => ${a.clientVisibility ?? null})`;
}
