/**
 * Actor context (00 §5.1) and the role catalogue (00 §5.5). Every request and job runs with exactly
 * one actor; the host decides its kind.
 */
import { z } from 'zod';
import { timeZoneOrUtcSchema } from './time';
import type { SchemaName } from './schemas';

export const ACTOR_KINDS = ['anonymous', 'practitioner', 'lab_member', 'staff', 'api_key', 'system'] as const;
export type ActorKind = (typeof ACTOR_KINDS)[number];

export const PRACTITIONER_CAPABILITIES = ['practitioner', 'referee', 'standards_author', 'panel_lead'] as const;

export const LAB_ROLES = [
  'lab_admin',
  'lab_project_manager',
  'lab_researcher',
  'lab_engineer',
  'lab_security_reviewer',
  'lab_finance',
  'lab_signer',
  'lab_guest',
  'lab_auditor',
] as const;
export type LabRole = (typeof LAB_ROLES)[number];

export const STAFF_ROLES = [
  'vetting_reviewer',
  'verification_officer',
  'supply_ops',
  'delivery_lead',
  'qa_lead',
  'finance_preparer',
  'finance_approver',
  'ts_investigator',
  'ts_lead',
  'welfare_lead',
  'appeals_reviewer',
  'appeals_lead',
  'data_owner',
  'comms_editor',
  'legal_approver',
  'security_admin',
  'support_agent',
  'practitioner_advocate',
  'content_designer',
  'external_auditor',
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const API_KEY_SCOPES = ['items:write', 'deliveries:read', 'quality:read', 'standards:read'] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

/** Permission verbs (00 §5.5). */
export const PERMISSION_VERBS = ['read', 'read_masked', 'reveal_pii', 'write', 'decide', 'approve', 'export', 'configure'] as const;
export type PermissionVerb = (typeof PERMISSION_VERBS)[number];

/** `<resource>:<verb>`; module documents add verbs of their own (for example `applications:assign`), so the verb is open. */
export type Permission = `${string}:${string}`;
export const PERMISSION_PATTERN = /^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$/;

/**
 * 00 §5.1. IDs are database UUIDs. `sessionId` carries the `session_id` access-token claim that
 * 00 §5.1 lists (needed by `app.actor_kind()` to answer `anonymous` for a revoked session, R-075).
 */
export interface ActorContext {
  readonly kind: ActorKind;
  /** iam.users.id; null for system, anonymous and api_key. */
  readonly userId: string | null;
  readonly practitionerId?: string;
  /** The tenant in scope for this request (lab_member, api_key). */
  readonly labOrgId?: string;
  /** Resolved from active grants (staff). */
  readonly staffRoles?: readonly string[];
  readonly apiKeyId?: string;
  /** Job name for system actors, e.g. `pay.prepare_pay_run`. */
  readonly job?: string;
  /** Reserved: break-glass or support impersonation is NOT supported. */
  readonly onBehalfOf?: string;
  readonly sessionId?: string;
  /**
   * Authenticator assurance level of the session (00 §5.1 `aal` claim), as the database recorded it on
   * `iam.session_contexts` (never taken from the access token alone). `app.staff_can` requires `aal2`;
   * absent means `aal1`.
   */
  readonly aal?: AssuranceLevel;
  readonly correlationId: string;
  /** BCP 47. */
  readonly locale: string;
  /** IANA. */
  readonly timeZone: string;
}

export const ASSURANCE_LEVELS = ['aal1', 'aal2'] as const;
export type AssuranceLevel = (typeof ASSURANCE_LEVELS)[number];

const uuid = z.uuid();

export const actorContextSchema = z
  .object({
    kind: z.enum(ACTOR_KINDS),
    userId: uuid.nullable(),
    practitionerId: uuid.optional(),
    labOrgId: uuid.optional(),
    staffRoles: z.array(z.string()).optional(),
    apiKeyId: uuid.optional(),
    job: z.string().regex(/^[a-z_]+\.[a-z0-9_]+$/).optional(),
    onBehalfOf: z.never().optional(),
    sessionId: uuid.optional(),
    aal: z.enum(ASSURANCE_LEVELS).optional(),
    correlationId: uuid,
    locale: z.string().min(2),
    /**
     * Coerced, not refused. Every page formats dates with this value, and `Intl` throws on a zone it cannot
     * resolve — so a stale one used to take out a whole server-rendered page for one person. IANA renames and
     * removes zones, so a value that was valid when stored can stop being valid later; refusing the actor
     * would turn a misread date into a lockout. The data boundaries that read and write it validate too.
     */
    timeZone: timeZoneOrUtcSchema,
  })
  .superRefine((a, ctx) => {
    const need = (cond: boolean, message: string): void => {
      if (!cond) ctx.addIssue({ code: 'custom', message });
    };
    switch (a.kind) {
      case 'practitioner':
        need(a.userId !== null && a.practitionerId !== undefined, 'practitioner actors carry userId and practitionerId');
        break;
      case 'lab_member':
        need(a.userId !== null && a.labOrgId !== undefined, 'lab_member actors carry userId and labOrgId');
        break;
      case 'staff':
        need(a.userId !== null && a.staffRoles !== undefined, 'staff actors carry userId and staffRoles');
        break;
      case 'api_key':
        need(a.userId === null && a.apiKeyId !== undefined && a.labOrgId !== undefined, 'api_key actors carry apiKeyId and labOrgId, no userId');
        break;
      case 'system':
        need(a.userId === null && a.job !== undefined, 'system actors carry a job and no userId');
        break;
      case 'anonymous':
        need(a.userId === null, 'anonymous actors have no userId');
        break;
    }
  });

export function isStaff(actor: ActorContext): boolean {
  return actor.kind === 'staff';
}

export function hasStaffRole(actor: ActorContext, role: StaffRole): boolean {
  return actor.kind === 'staff' && (actor.staffRoles ?? []).includes(role);
}

export function isSystem(actor: ActorContext, job?: string): boolean {
  return actor.kind === 'system' && (job === undefined || actor.job === job);
}

/** A system actor for a named job (`<schema>.<verb_noun>`, 00 §6). */
export function systemActor(job: `${SchemaName}.${string}`, correlationId: string, options: { locale?: string; timeZone?: string } = {}): ActorContext {
  return {
    kind: 'system',
    userId: null,
    job,
    correlationId,
    locale: options.locale ?? 'en',
    timeZone: options.timeZone ?? 'UTC',
  };
}

/**
 * The database role a transaction starts in (00 §5.2): `anon` for anonymous, `app_system` for
 * system actors (jobs and webhook processors), `authenticated` for everyone else. Writer roles and
 * `app_retention` are entered later and explicitly.
 */
export type BaseDbRole = 'anon' | 'authenticated' | 'app_system';

export function baseRoleFor(actor: ActorContext): BaseDbRole {
  if (actor.kind === 'anonymous') return 'anon';
  if (actor.kind === 'system') return 'app_system';
  return 'authenticated';
}

/**
 * The idempotency scope an actor claims keys under, in the only shape
 * `platform.idempotency_keys.ck_idempotency_keys__scope` accepts:
 * `user:<uuid>`, `api_key:<uuid>` or the literal `system`.
 *
 * It is a formatter and not a bare id on purpose. A bare uuid, the word `anonymous`, or a system actor's job name
 * (`ops.recompute_claimability` — a name, never the literal `system`) all fail the check constraint; the insert
 * then aborts the command's transaction and the caller sees `<MODULE>.INTERNAL {"sqlstate":"25P02"}` for the
 * aborted transaction rather than the constraint, which is why the same mistake survived in two modules at once.
 *
 * `null` means the actor can hold no scope: an anonymous caller has no identity to scope a key to, and the
 * constraint offers no form for one. A command that declares an `idempotencyKey` input must therefore not
 * authorise anonymous callers; callers of this function treat `null` as that wiring mistake, not as a request
 * error.
 */
export function idempotencyScopeFor(actor: ActorContext): string | null {
  if (actor.kind === 'system') return 'system';
  if (actor.userId !== null) return `user:${actor.userId}`;
  if (actor.apiKeyId !== undefined) return `api_key:${actor.apiKeyId}`;
  return null;
}

/**
 * Claims placed in `request.jwt.claims` by `db.withActor` (00 §5.1: `actor_kind`, `user_id`,
 * `practitioner_id`, `session_id`, `aal`; plus `sub` and `role` because Supabase's `auth.uid()` and
 * `auth.role()` read them). `app.aal()` reads `aal` and treats null as `aal1`.
 */
export interface ActorClaims {
  sub: string | null;
  role: BaseDbRole;
  actor_kind: ActorKind;
  user_id: string | null;
  practitioner_id: string | null;
  session_id: string | null;
  aal: AssuranceLevel | null;
}

export function actorClaims(actor: ActorContext): ActorClaims {
  return {
    sub: actor.userId,
    role: baseRoleFor(actor),
    actor_kind: actor.kind,
    user_id: actor.userId,
    practitioner_id: actor.practitionerId ?? null,
    session_id: actor.sessionId ?? null,
    aal: actor.aal ?? null,
  };
}
