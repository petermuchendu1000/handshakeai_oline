/**
 * Events IAM consumes (10 §5.4). Normative for the registry (35 R-032): `platform.deliver_event` runs each handler
 * in its own transaction as `systemActor(<consumer>)`, with the consumer receipt as the first statement, so a
 * redelivery is a no-op (PLT-3). Handlers call IAM commands; they never write SQL themselves.
 *
 * Several producers name the practitioner rather than the user in the envelope
 * (`subject_practitioner_id`), so the commands accept either id and resolve the other.
 */
import { executeCommand, ok, subscribe, toUuid, type CommandEnvironment, type Result } from '@pantheons/kernel';
import { CommsMessageBounced } from '@pantheons/contracts/comms';
import { LabsLabOrgCreated } from '@pantheons/contracts/labs';
import { OpsProtectiveLockApplied, OpsProtectiveLockReleased, OpsProtectiveLockReviewed } from '@pantheons/contracts/ops';
import { PayBalanceSettled, PayPayoutMethodChanged } from '@pantheons/contracts/pay';
import { ProfilePractitionerCreated } from '@pantheons/contracts/profile';
import { StaffingPlacementEnded } from '@pantheons/contracts/staffing';
import { StandingStatusChanged } from '@pantheons/contracts/standing';
import { ApplyProtectiveLock, RecordProtectiveLockRequirements, RecordSecurityEvent, ReleaseProtectiveLock, SetAccessLimited } from './commands/account-state';
import { MarkContactPointBouncing } from './commands/mark-contact-point-bouncing';
import { ProvisionLabOrgAccess } from './commands/provision-lab-org-access';
import { RecordActorKindHeld } from './commands/record-actor-kind-held';
import { ReevaluateAccountClosure } from './commands/account-closure';

const OPTIONS = { version: 1, ordered: false, maxAttempts: 10 } as const;

/** An id in a payload or envelope is a typed id or a uuid; `null` when the producer sent neither. */
const id = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? toUuid(value) : null);

const done = (result: Result<unknown>): Result<void> => (result.ok ? ok() : result);

/** `profile.practitioner.created` → add `practitioner` to `users.actor_kinds_held` (10 §5.4 `onPractitionerCreated`). */
export const onPractitionerCreated = subscribe<typeof ProfilePractitionerCreated, CommandEnvironment>(
  ProfilePractitionerCreated,
  'iam.on_practitioner_created',
  OPTIONS,
  async (env, event) => {
    const result = await executeCommand(RecordActorKindHeld, env, { userId: String(event.payload.user_id), actorKind: 'practitioner' });
    return result.ok ? { ok: true, value: undefined } : result;
  },
);

/**
 * `labs.lab_org.created` → the tenant's default access policy and the system invitation for its first admin
 * (10 §5.4 `onLabOrgCreated`, §4.4 item 1). No admin means no portal access, so the dead letter alerts
 * supply ops rather than failing quietly.
 */
export const onLabOrgCreated = subscribe<typeof LabsLabOrgCreated, CommandEnvironment>(
  LabsLabOrgCreated,
  'iam.on_lab_org_created',
  OPTIONS,
  async (env, event) => {
    const labOrgId = id(event.payload.lab_org_id);
    if (labOrgId === null) return ok();
    return done(await executeCommand(ProvisionLabOrgAccess, env, { labOrgId }));
  },
);

/**
 * `standing.status.changed` → re-read the status and set or clear the limited-access shell
 * (10 §5.4 `onStandingStatusChanged`, §4.11). A stale "limited" is a C4 harm, so the handler retries and its
 * dead letter alerts; IAM never decides the restriction itself.
 */
export const onStandingStatusChanged = subscribe<typeof StandingStatusChanged, CommandEnvironment>(
  StandingStatusChanged,
  'iam.on_standing_status_changed',
  OPTIONS,
  async (env, event) => {
    const practitionerId = id(event.payload.practitioner_id) ?? id(event.subject_practitioner_id);
    if (practitionerId === null) return ok();
    // `access_mode` is 18's own vocabulary; anything other than `full` means an account-scope restriction
    // applies, and the shell must narrow. Unknown values fail closed to `limited` (C4 keeps Pay, Standing,
    // Help, Data and Delete reachable either way, I-10-07).
    const accessMode = typeof event.payload.access_mode === 'string' ? event.payload.access_mode : null;
    const limited = accessMode !== null && accessMode !== 'full';
    return done(await executeCommand(SetAccessLimited, env, { practitionerId, limited, sourceEventId: event.id }));
  },
);

/** `ops.protective_lock.applied` → revoke every session and refuse new `app` sessions (`35` R-043). */
export const onProtectiveLockApplied = subscribe<typeof OpsProtectiveLockApplied, CommandEnvironment>(
  OpsProtectiveLockApplied,
  'iam.on_protective_lock_applied',
  OPTIONS,
  async (env, event) => {
    const practitionerId = id(event.subject_practitioner_id);
    const lockId = id(event.payload.lock_id);
    if (practitionerId === null || lockId === null) return ok();
    return done(await executeCommand(ApplyProtectiveLock, env, { practitionerId, lockId }));
  },
);

/** `ops.protective_lock.reviewed` → store the recovery requirements the reviewer set (`35` R-043). */
export const onProtectiveLockReviewed = subscribe<typeof OpsProtectiveLockReviewed, CommandEnvironment>(
  OpsProtectiveLockReviewed,
  'iam.on_protective_lock_reviewed',
  OPTIONS,
  async (env, event) => {
    const practitionerId = id(event.subject_practitioner_id);
    const lockId = id(event.payload.lock_id);
    if (practitionerId === null || lockId === null) return ok();
    const raw = event.payload.recovery_requirements;
    const flags = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const asBool = (key: string): boolean => flags[key] === true;
    return done(
      await executeCommand(RecordProtectiveLockRequirements, env, {
        practitionerId,
        lockId,
        requirements: {
          mfa_reenrol: asBool('mfa_reenrol') || asBool('reset_mfa'),
          reverify_contact_points: asBool('reverify_contact_points') || asBool('reverify_identity'),
          confirm_payout_method: asBool('confirm_payout_method'),
        },
      }),
    );
  },
);

/** `ops.protective_lock.released` → sign-in allowed again, subject to the recorded requirements (R-043). */
export const onProtectiveLockReleased = subscribe<typeof OpsProtectiveLockReleased, CommandEnvironment>(
  OpsProtectiveLockReleased,
  'iam.on_protective_lock_released',
  OPTIONS,
  async (env, event) => {
    const practitionerId = id(event.subject_practitioner_id);
    if (practitionerId === null) return ok();
    const lockId = id(event.payload.lock_id);
    return done(await executeCommand(ReleaseProtectiveLock, env, { practitionerId, ...(lockId === null ? {} : { lockId }) }));
  },
);

/** `pay.payout_method.changed` → an E-50 security event, with no account details (`35` R-049). */
export const onPayoutMethodChanged = subscribe<typeof PayPayoutMethodChanged, CommandEnvironment>(
  PayPayoutMethodChanged,
  'iam.on_payout_method_changed',
  OPTIONS,
  async (env, event) => {
    const practitionerId = id(event.subject_practitioner_id);
    if (practitionerId === null) return ok();
    return done(
      await executeCommand(RecordSecurityEvent, env, {
        practitionerId,
        kind: 'payout_method_changed',
        sourceEventId: event.id,
        occurredAt: event.occurred_at,
      }),
    );
  },
);

/** `comms.message.bounced` → the address cannot be reached until it is verified again (`35` R-049). */
export const onMessageBounced = subscribe<typeof CommsMessageBounced, CommandEnvironment>(
  CommsMessageBounced,
  'iam.on_message_bounced',
  OPTIONS,
  async (env, event) => {
    const addressSha256 = typeof event.payload.recipient_address_sha256 === 'string' ? event.payload.recipient_address_sha256 : null;
    const contactPointId = id(event.payload.contact_point_id);
    if (addressSha256 === null && contactPointId === null) return ok();
    return done(
      await executeCommand(MarkContactPointBouncing, env, {
        ...(contactPointId === null ? {} : { contactPointId }),
        ...(addressSha256 === null ? {} : { addressSha256 }),
        kind: 'email',
      }),
    );
  },
);

/** `pay.balance.settled` → a closure blocked on pay owed may now be schedulable (C5, 10 §4.7). */
export const onPayBalanceSettled = subscribe<typeof PayBalanceSettled, CommandEnvironment>(
  PayBalanceSettled,
  'iam.on_pay_balance_settled',
  OPTIONS,
  async (env, event) => {
    const practitionerId = id(event.payload.practitioner_id) ?? id(event.subject_practitioner_id);
    if (practitionerId === null) return ok();
    return done(await executeCommand(ReevaluateAccountClosure, env, { practitionerId }));
  },
);

/** `staffing.placement.ended` → an `active_engagement` blocker may be gone (10 §5.4 `onPlacementEnded`). */
export const onPlacementEnded = subscribe<typeof StaffingPlacementEnded, CommandEnvironment>(
  StaffingPlacementEnded,
  'iam.on_placement_ended',
  OPTIONS,
  async (env, event) => {
    const practitionerId = id(event.payload.practitioner_id) ?? id(event.subject_practitioner_id);
    if (practitionerId === null) return ok();
    return done(await executeCommand(ReevaluateAccountClosure, env, { practitionerId }));
  },
);

export const subscribers = [
  onPractitionerCreated,
  onLabOrgCreated,
  onStandingStatusChanged,
  onProtectiveLockApplied,
  onProtectiveLockReviewed,
  onProtectiveLockReleased,
  onPayoutMethodChanged,
  onMessageBounced,
  onPayBalanceSettled,
  onPlacementEnded,
] as const;
