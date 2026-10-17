/**
 * Events module 11 consumes (11 §5.4; normative for the registry, 35 R-032), plus its own events that drive the next
 * step (credential check, erasure, pool projection). `platform.deliver_event` runs each handler in its own
 * transaction as `systemActor(<consumer>)` with the consumer receipt first, so a redelivery is a no-op. Handlers call
 * profile commands only.
 */
import { executeCommand, fail, ok, subscribe, toUuid, type CommandEnvironment, type Result } from '@pantheons/kernel';
import { IamAccountDeletionCompleted, IamUserCreated } from '@pantheons/contracts/iam';
import { PayPayLineAccrued } from '@pantheons/contracts/pay';
import { PlatformFileScanned } from '@pantheons/contracts/platform';
import {
  ProfileAvailabilityChanged,
  ProfileCredentialAdded,
  ProfileCredentialExpired,
  ProfileCredentialVerified,
  ProfileCredentialWithdrawn,
  ProfileIdentityVerificationPassed,
  ProfileLookingForWorkPaused,
  ProfileLookingForWorkResumed,
  ProfilePractitionerClosed,
  ProfileProfileUpdated,
} from '@pantheons/contracts/profile';
import { StaffingOfferAccepted, StaffingOfferSent } from '@pantheons/contracts/staffing';
import { ApplyCvScanResult } from './commands/cv';
import { StartCredentialCheck } from './commands/credentials';
import { ClosePractitioner, CreatePractitioner, EnsurePseudonym } from './commands/practitioner';
import { RequireBackgroundCheck } from './commands/background-checks';
import { ErasePractitionerPii, EraseWorkAuthorisationTexts, RefreshPoolActivity, RefreshPoolIndex } from './commands/pii-and-pool';

const done = (r: Result<unknown>): Result<void> => (r.ok ? { ok: true, value: undefined } : r);

/** `iam.user.created` → CreatePractitioner for sign-ups on the app host (11 §4.1; urgent, R-069). */
export const onUserCreated = subscribe<typeof IamUserCreated, CommandEnvironment>(IamUserCreated, 'profile.on_user_created', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  if (event.payload.signup_host !== 'app') return ok();
  const locale = typeof event.payload.locale === 'string' ? event.payload.locale : 'en';
  return done(await executeCommand(CreatePractitioner, env, { userId: String(event.payload.user_id), locale, timeZone: 'UTC' }));
});

/**
 * `iam.account_deletion.completed` → ClosePractitioner (11 §4.8); erasure follows on `profile.practitioner.closed`.
 * `practitioner_id` is null for a closure with no practitioner record (10 §5.3: lab members and staff close
 * accounts too), and 11 then has no practitioner to close: acknowledge and write nothing.
 */
export const onAccountDeletionCompleted = subscribe<typeof IamAccountDeletionCompleted, CommandEnvironment>(IamAccountDeletionCompleted, 'profile.on_account_deletion_completed', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  const practitionerId = typeof event.payload.practitioner_id === 'string' && event.payload.practitioner_id.length > 0 ? event.payload.practitioner_id : null;
  if (practitionerId === null) return ok();
  return done(await executeCommand(ClosePractitioner, env, { practitionerId }));
});

/** Own `profile.practitioner.closed` → the registered eraser (R-123): PII, files, companion texts, deletion receipt. */
export const onPractitionerClosed = subscribe<typeof ProfilePractitionerClosed, CommandEnvironment>(ProfilePractitionerClosed, 'profile.on_practitioner_closed', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  const id = String(event.payload.practitioner_id);
  const erased = await executeCommand(ErasePractitionerPii, env, { practitionerId: id });
  if (!erased.ok) return erased;
  return done(await executeCommand(EraseWorkAuthorisationTexts, env, { practitionerId: id }));
});

/** `staffing.offer.sent` → EnsurePseudonym for the offer's tenant (11 §4.9): the code exists before any lab view. */
export const onOfferSent = subscribe<typeof StaffingOfferSent, CommandEnvironment>(StaffingOfferSent, 'profile.on_offer_sent', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  if (event.tenant_id === null) return fail({ code: 'PROFILE.TENANT_MISSING', category: 'internal', details: { event: event.id } });
  return done(await executeCommand(EnsurePseudonym, env, { practitionerId: String(event.payload.practitioner_id), audienceType: 'lab_org', scopeId: toUuid(event.tenant_id) }));
});

/**
 * `staffing.offer.accepted` → RequireBackgroundCheck (v1) when the engagement requires one. The event does not yet say
 * so: a check is required only when the payload carries `requires_background_check: true`, and nothing produces that
 * fact anywhere — not 14, which would publish it, and not 13, which would own it on the engagement's versioned
 * requirements. So this handler returns on every delivery and `profile.background_check.required` is never emitted,
 * which also leaves 14's own onboarding-step subscriber with nothing to consume. Recorded as `13` §11 Q-25, which
 * owes the ADR; `12`'s checklist hard-codes the same `false` for the same reason. Inert in the safe direction, but
 * for an engagement sold as requiring a check it is a compliance gap, so it is written down rather than implied.
 */
export const onOfferAccepted = subscribe<typeof StaffingOfferAccepted, CommandEnvironment>(StaffingOfferAccepted, 'profile.on_offer_accepted', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  if ((event.payload as Record<string, unknown>)['requires_background_check'] !== true) return ok();
  return done(await executeCommand(RequireBackgroundCheck, env, { practitionerId: String(event.payload.practitioner_id), engagementId: String(event.payload.engagement_id), offerId: String(event.payload.offer_id) }));
});

/** `platform.file.scanned` for a CV → parsing or rejected(malware) (R-023). Credential documents need no state change. */
export const onFileScanned = subscribe<typeof PlatformFileScanned, CommandEnvironment>(PlatformFileScanned, 'profile.on_file_scanned', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  if (event.payload.owner_module !== 'profile' || event.payload.owner_type !== 'cv_document') return ok();
  return done(await executeCommand(ApplyCvScanResult, env, { fileId: String(event.payload.file_id), result: event.payload.result }));
});

/** `pay.pay_line.accrued` → `pool_index.last_paid_at` (LG-ACTIVE); the practitioner is the envelope's subject. */
export const onPayLineAccrued = subscribe<typeof PayPayLineAccrued, CommandEnvironment>(PayPayLineAccrued, 'profile.on_pay_line_accrued', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  if (event.subject_practitioner_id === null) return ok();
  return done(await executeCommand(RefreshPoolActivity, env, { practitionerId: event.subject_practitioner_id, paidAt: event.occurred_at }));
});

/** Own `profile.credential.added` → StartCredentialCheck (11 §3.3). */
export const onCredentialAdded = subscribe<typeof ProfileCredentialAdded, CommandEnvironment>(ProfileCredentialAdded, 'profile.on_credential_added', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) =>
  done(await executeCommand(StartCredentialCheck, env, { credentialId: String(event.payload.credential_id) })),
);

/** Pool projection refresh on the profile changes that feed it (11 §7 `profile.refresh_pool_index`). */
function poolRefresh<D extends Parameters<typeof subscribe>[0]>(descriptor: D, consumer: string) {
  return subscribe<D, CommandEnvironment>(descriptor, consumer, { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
    const id = event.subject_practitioner_id ?? ((event.payload as Record<string, unknown>)['practitioner_id'] as string | undefined) ?? null;
    if (id === null) return ok();
    return done(await executeCommand(RefreshPoolIndex, env, { practitionerId: id }));
  });
}

export const onProfileUpdatedPool = poolRefresh(ProfileProfileUpdated, 'profile.on_profile_updated');
export const onCredentialVerifiedPool = poolRefresh(ProfileCredentialVerified, 'profile.on_credential_verified');
export const onCredentialExpiredPool = poolRefresh(ProfileCredentialExpired, 'profile.on_credential_expired');
export const onCredentialWithdrawnPool = poolRefresh(ProfileCredentialWithdrawn, 'profile.on_credential_withdrawn');
export const onIdentityPassedPool = poolRefresh(ProfileIdentityVerificationPassed, 'profile.on_identity_verification_passed');
export const onAvailabilityChangedPool = poolRefresh(ProfileAvailabilityChanged, 'profile.on_availability_changed');
export const onLookingPausedPool = poolRefresh(ProfileLookingForWorkPaused, 'profile.on_looking_for_work_paused');
export const onLookingResumedPool = poolRefresh(ProfileLookingForWorkResumed, 'profile.on_looking_for_work_resumed');

export const subscribers = [
  onUserCreated,
  onAccountDeletionCompleted,
  onPractitionerClosed,
  onOfferSent,
  onOfferAccepted,
  onFileScanned,
  onPayLineAccrued,
  onCredentialAdded,
  onProfileUpdatedPool,
  onCredentialVerifiedPool,
  onCredentialExpiredPool,
  onCredentialWithdrawnPool,
  onIdentityPassedPool,
  onAvailabilityChangedPool,
  onLookingPausedPool,
  onLookingResumedPool,
] as const;
