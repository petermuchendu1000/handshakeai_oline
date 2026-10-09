/**
 * RecordAudit (26 §4.6) as a kernel service: `ctx.recordAudit(entry)` on the command context writes one
 * `platform.audit_log` row through `platform.record_audit`, in the command's own transaction, so the row
 * commits or rolls back with the change. The composition root supplies the `AuditRecorder`
 * (`@pantheons/db` `pgAuditRecorder`); tests supply a fake.
 *
 * The actor columns default to the command's actor (kind, user id, job, correlation id). A command that acts
 * for someone it is establishing (IAM's `CompleteSignIn` records the `login` of the user it signs in, as the
 * anonymous request) names them with `actorKind` / `actorUserId`; `platform.record_audit` ignores those
 * overrides for the request roles `anon` and `authenticated` and derives the actor from the claims instead.
 */
import type { ActorContext, ActorKind } from './actor';
import type { DbTransaction } from './transaction';

/** `ck_audit_log__action` (26 §2.2). */
export const AUDIT_ACTIONS = [
  'view',
  'view_masked',
  'reveal_pii',
  'search',
  'export',
  'download',
  'upload',
  'create',
  'edit',
  'publish',
  'delete',
  'permission_change',
  'config_change',
  'flag_change',
  'login',
  'logout',
  'key_use',
  'webhook_received',
  'retention_execute',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** `ck_audit_log__purpose_code`; required for `reveal_pii`. */
export const AUDIT_PURPOSE_CODES = [
  'verification',
  'payment',
  'legal_request',
  'safety',
  'project_support',
  'security_review',
  'support_request',
  'incident',
  'break_glass',
  'appeal_review',
  'audit',
] as const;
export type AuditPurposeCode = (typeof AUDIT_PURPOSE_CODES)[number];

export type AuditDetails = Readonly<Record<string, string | number | boolean | null>>;

/** What a command states; the kernel adds the actor and correlation id. */
export interface AuditEntry {
  readonly action: AuditAction;
  /** snake_case object type, e.g. `session`, `access_grant`. */
  readonly objectType: string;
  /** UUID of the object, or null when the row is about a set (e.g. "every other session"). */
  readonly objectId: string | null;
  /** Human reference (`DR-…`, `PAY-…`) when the object has one. */
  readonly objectRef?: string | null;
  readonly result?: 'success' | 'denied';
  /** Required when `result` is `denied`. */
  readonly denialCode?: string | null;
  readonly subjectUserId?: string | null;
  readonly subjectPractitionerId?: string | null;
  /** Set for tenant data; with it the kernel derives `client_visibility` (D-19). */
  readonly labOrgId?: string | null;
  readonly projectId?: string | null;
  readonly accessGrantId?: string | null;
  readonly purposeCode?: AuditPurposeCode | null;
  readonly decisionRecordId?: string | null;
  readonly details?: AuditDetails;
  /** Defaults by actor kind inside `platform.record_audit` (D-19); staff-access facts pass `visible` (C16, R-003). */
  readonly clientVisibility?: 'none' | 'visible' | 'aggregate_only';
  /** Override the actor columns (see the module comment); writer and system roles only. */
  readonly actorKind?: ActorKind;
  readonly actorUserId?: string | null;
}

/** The fully resolved row handed to the recorder. */
export interface AuditRecord extends Omit<AuditEntry, 'actorKind' | 'actorUserId'> {
  readonly correlationId: string;
  readonly actorKind: ActorKind;
  readonly actorUserId: string | null;
  readonly actorJob: string | null;
  readonly actorApiKeyId: string | null;
}

/** Port: `@pantheons/db` implements it on `platform.record_audit`. Returns the audit row id. */
export interface AuditRecorder {
  recordAudit(tx: DbTransaction, record: AuditRecord): Promise<string>;
}

/** Fills the actor columns from the command's actor, keeping explicit overrides. */
export function auditRecordFor(actor: ActorContext, entry: AuditEntry): AuditRecord {
  const { actorKind, actorUserId, ...rest } = entry;
  return {
    ...rest,
    correlationId: actor.correlationId,
    actorKind: actorKind ?? actor.kind,
    actorUserId: actorUserId !== undefined ? actorUserId : actor.userId,
    actorJob: actor.job ?? null,
    actorApiKeyId: actor.apiKeyId ?? null,
  };
}
