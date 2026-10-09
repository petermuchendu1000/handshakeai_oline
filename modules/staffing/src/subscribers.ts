/**
 * Events staffing consumes (14 §5.4, normative for the registry per 35 R-032). `platform.deliver_event` runs each
 * handler in its own transaction as `systemActor(<consumer>)` with the consumer receipt first, so a redelivery is a
 * no-op; handlers call staffing commands only. Payload IDs may be typed or UUIDs (00 §3.2); the practitioner of an
 * event without a `practitioner_id` field is the envelope's `subject_practitioner_id`.
 *
 * Not registered, with the reason (reported): `iam.user.created` carries no referral code or email hash (referral
 * attribution and waitlist linking need one); `comms.message.bounced`/`complained` name a user, while waitlist
 * subscribers are not users (suppression needs the recipient's address hash); `labs.project.paused`/`resumed`/
 * `phase_changed`/`pause_deadline_reached` and `quality.pilot.decided` only prompt A-10
 * (and `vetting.jurisdiction.eligibility_changed` is covered by the nightly match run; sent waitlist notifications are
 * append-only and cannot be recalled), which reads 13's project
 * state live, so there is nothing for staffing to store.
 */
import { executeCommand, formatTypedId, ok, subscribe, toUuid, type AnyEventDescriptor, type CommandEnvironment, type DomainEvent, type Result } from '@pantheons/kernel';
import * as iam from '@pantheons/contracts/iam';
import * as labs from '@pantheons/contracts/labs';
import * as pay from '@pantheons/contracts/pay';
import * as profile from '@pantheons/contracts/profile';
import * as quality from '@pantheons/contracts/quality';
import * as record from '@pantheons/contracts/record';
import * as standing from '@pantheons/contracts/standing';
import * as ops from '@pantheons/contracts/ops';
import * as vetting from '@pantheons/contracts/vetting';
import * as work from '@pantheons/contracts/work';
import * as own from '@pantheons/contracts/staffing';
import { AdmitToPanel } from './commands/admit-to-panel';
import { AdvanceReferral } from './commands/advance-referral';
import { ApplyEngagementRateRaise } from './commands/apply-engagement-rate-raise';
import { CloseEngagementStaffing } from './commands/close-engagement-staffing';
import { CompleteOnboardingStep } from './commands/complete-onboarding-step';
import { ComputeDemandForecasts } from './commands/compute-demand-forecasts';
import { ComputeMatches } from './commands/compute-matches';
import { DeleteCandidateFeatures } from './commands/delete-candidate-features';
import { LeavePanel } from './commands/leave-panel';
import { NotifyWaitlist } from './commands/notify-waitlist';
import { PostponePlacementStart } from './commands/postpone-placement-start';
import { QualifyReferral } from './commands/qualify-referral';
import { RecordBackgroundCheck } from './commands/record-background-check';
import { RefreshCandidateFeatures } from './commands/refresh-candidate-features';
import { ReorderWaitlist } from './commands/reorder-waitlist';
import { SetReferralTargetStatus } from './commands/set-referral-targets';
import { WaitlistForPanel } from './commands/waitlist-for-panel';
import { sql } from './infra/db';

type Env = CommandEnvironment;
const OPTS = { version: 1, ordered: false, maxAttempts: 10 } as const;
const done = (r: Result<unknown>): Result<void> => (r.ok ? ok() : r);
const id = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? toUuid(v) : null);
const subject = (e: DomainEvent): string | null => (e.subject_practitioner_id ? toUuid(e.subject_practitioner_id) : null);
const payload = (e: DomainEvent) => e.payload as Record<string, unknown>;

function on<D extends AnyEventDescriptor>(descriptor: D, consumer: string, handle: (env: Env, event: DomainEvent<D['type'], unknown>) => Promise<Result<void>>) {
  return subscribe<D, Env>(descriptor, consumer, OPTS, handle as never);
}

/** Refresh one practitioner's projection (the event's practitioner field, else the envelope subject). */
function refresh<D extends AnyEventDescriptor>(descriptor: D, consumer: string, delta: (p: Record<string, unknown>) => Record<string, unknown> = () => ({})) {
  return on(descriptor, consumer, async (env, e) => {
    const practitionerId = id(payload(e)['practitioner_id']) ?? subject(e);
    if (!practitionerId) return ok();
    return done(await executeCommand(RefreshCandidateFeatures, env, { practitionerId, causationEventId: e.id, delta: delta(payload(e)) }));
  });
}

/** vetting.application.decided → AdmitToPanel / WaitlistForPanel (R-098: 12's DR travels with the membership). */
export const onApplicationDecided = on(vetting.VettingApplicationDecided, 'staffing.on_application_decided', async (env, e) => {
  const p = payload(e);
  const practitionerId = subject(e);
  const panelId = id(p['panel_id']);
  if (!practitionerId || !panelId || !e.decision_record_id) return ok();
  const input = { applicationId: id(p['application_id']) as string, vettingDecisionId: id(p['vetting_decision_id']) as string, panelId, practitionerId, vettingDrId: toUuid(e.decision_record_id) };
  if (p['outcome'] === 'admit') return done(await executeCommand(AdmitToPanel, env, input));
  if (p['outcome'] === 'waitlist') return done(await executeCommand(WaitlistForPanel, env, input));
  return ok();
});

export const onQualificationResultIssued = refresh(vetting.VettingQualificationResultIssued, 'staffing.on_qualification_result_issued');


export const onEngagementOpened = on(labs.LabsEngagementOpened, 'staffing.on_engagement_opened', async (env, e) => {
  const engagementId = id(payload(e)['engagement_id']);
  if (!engagementId) return ok();
  // A failed run is recorded as `failed` with its code; the event is consumed and the nightly run retries.
  const run = await executeCommand(ComputeMatches, env, { engagementId, trigger: 'engagement_opened' });
  if (!run.ok && run.error.category === 'internal') return run;
  for (const fieldId of ((payload(e)['field_ids'] as unknown[]) ?? []).map(id).filter((x): x is string => x !== null)) {
    const panels = await sql(env.tx)<{ id: string }[]>`select id from staffing.panels where field_id = ${fieldId}`;
    for (const panel of panels) {
      const n = await executeCommand(NotifyWaitlist, env, { triggerType: 'engagement_opened', triggerRef: formatTypedId('eng', engagementId), panelId: panel.id, countryCodes: null });
      if (!n.ok && n.error.category === 'internal') return n;
    }
  }
  return done(await executeCommand(SetReferralTargetStatus, env, { engagementId, hasWork: true }));
});

export const onEngagementClosed = on(labs.LabsEngagementClosed, 'staffing.on_engagement_closed', async (env, e) => {
  const engagementId = id(payload(e)['engagement_id']);
  return engagementId ? done(await executeCommand(CloseEngagementStaffing, env, { engagementId })) : ok();
});

export const onEngagementRateRaised = on(labs.LabsEngagementRateRaised, 'staffing.on_engagement_rate_raised', async (env, e) => {
  const p = payload(e);
  const engagementId = id(p['engagement_id']);
  const rate = p['new_rate'] as { amount_minor?: string; currency?: string } | undefined;
  if (!engagementId || !rate?.amount_minor || !rate.currency) return ok();
  return done(await executeCommand(ApplyEngagementRateRaise, env, { engagementId, newRateMinor: rate.amount_minor, currency: rate.currency, rateUnit: String(p['rate_unit']), effectiveOn: String(p['effective_at']).slice(0, 10), applyToActivePlacements: p['apply_to_active_placements'] !== false }));
});

export const onEngagementNotice = on(labs.LabsEngagementNoticeIssued, 'staffing.on_engagement_notice_issued', async (env, e) => {
  const p = payload(e);
  const engagementId = id(p['engagement_id']);
  if (!engagementId || p['notice_type'] !== 'timeline_change') return ok();
  return done(await executeCommand(PostponePlacementStart, env, { engagementId, newStartOn: String(p['effective_at']).slice(0, 10) }));
});

export const onSowSigned = on(labs.LabsSowSigned, 'staffing.on_sow_signed', async (env, e) => done(await executeCommand(ComputeDemandForecasts, env, { runId: toUuid(e.id) })));

export const onPractitionerCreated = refresh(profile.ProfilePractitionerCreated, 'staffing.on_practitioner_created');
export const onProfileUpdated = refresh(profile.ProfileProfileUpdated, 'staffing.on_profile_updated');
export const onCredentialVerified = refresh(profile.ProfileCredentialVerified, 'staffing.on_credential_verified');
export const onCredentialExpired = refresh(profile.ProfileCredentialExpired, 'staffing.on_credential_expired');
export const onCredentialNeedsAttention = refresh(profile.ProfileCredentialNeedsAttention, 'staffing.on_credential_needs_attention');
export const onWorkAuthorisationDeclared = refresh(profile.ProfileWorkAuthorisationDeclared, 'staffing.on_work_authorisation_declared');
export const onAvailabilityChanged = refresh(profile.ProfileAvailabilityChanged, 'staffing.on_availability_changed');
export const onLookingForWorkPaused = refresh(profile.ProfileLookingForWorkPaused, 'staffing.on_looking_for_work_paused');
export const onLookingForWorkResumed = refresh(profile.ProfileLookingForWorkResumed, 'staffing.on_looking_for_work_resumed');

export const onIdentityVerificationPassed = on(profile.ProfileIdentityVerificationPassed, 'staffing.on_identity_verification_passed', async (env, e) => {
  const practitionerId = subject(e);
  if (!practitionerId) return ok();
  const r = await executeCommand(RefreshCandidateFeatures, env, { practitionerId, causationEventId: e.id });
  if (!r.ok) return r;
  return done(await executeCommand(CompleteOnboardingStep, env, { practitionerId, kind: 'verification', sourceEventId: e.id }));
});

function backgroundCheck<D extends AnyEventDescriptor>(descriptor: D, consumer: string, phase: (status: unknown) => 'required' | 'started' | 'completed_clear' | 'held') {
  return on(descriptor, consumer, async (env, e) => {
    const practitionerId = subject(e);
    const p = payload(e);
    if (!practitionerId) return ok();
    return done(await executeCommand(RecordBackgroundCheck, env, { practitionerId, engagementId: id(p['engagement_id']), checkRef: String(p['background_check_id']), phase: phase(p['status']) }));
  });
}
export const onBackgroundCheckRequired = backgroundCheck(profile.ProfileBackgroundCheckRequired, 'staffing.on_background_check_required', () => 'required');
export const onBackgroundCheckStarted = backgroundCheck(profile.ProfileBackgroundCheckStarted, 'staffing.on_background_check_started', () => 'started');
export const onBackgroundCheckCompleted = backgroundCheck(profile.ProfileBackgroundCheckCompleted, 'staffing.on_background_check_completed', (s) => (s === 'clear' ? 'completed_clear' : 'held'));
export const onBackgroundCheckDeclined = backgroundCheck(profile.ProfileBackgroundCheckDeclined, 'staffing.on_background_check_declined', () => 'held');
export const onBackgroundCheckExpired = refresh(profile.ProfileBackgroundCheckExpired, 'staffing.on_background_check_expired');

export const onTrainingCompleted = on(work.WorkTrainingCompleted, 'staffing.on_training_completed', async (env, e) => {
  const practitionerId = subject(e);
  const standardVersionId = id(payload(e)['standard_version_id']);
  if (!practitionerId) return ok();
  const r = await executeCommand(RefreshCandidateFeatures, env, { practitionerId, causationEventId: e.id, delta: standardVersionId ? { trainedStandardId: standardVersionId } : {} });
  if (!r.ok) return r;
  return done(await executeCommand(CompleteOnboardingStep, env, { practitionerId, kind: 'standards_training', subjectRef: standardVersionId, engagementId: id(payload(e)['engagement_id']), sourceEventId: e.id }));
});

export const onCalibrationCompleted = on(quality.QualityCalibrationRoundCompleted, 'staffing.on_calibration_round_completed', async (env, e) => {
  const p = payload(e);
  const practitionerId = id(p['practitioner_id']) ?? subject(e);
  if (!practitionerId || p['outcome'] !== 'calibrated') return ok();
  return done(await executeCommand(CompleteOnboardingStep, env, { practitionerId, kind: 'calibration', engagementId: id(p['engagement_id']), sourceEventId: e.id }));
});

export const onRefereeQualified = refresh(quality.QualityRefereeQualified, 'staffing.on_referee_qualified');

export const onSubmissionAccepted = on(quality.QualitySubmissionAccepted, 'staffing.on_submission_accepted', async (env, e) => {
  const practitionerId = subject(e);
  if (!practitionerId) return ok();
  const r = await executeCommand(QualifyReferral, env, { inviteePractitionerId: practitionerId });
  // Not yet qualified (or no referral) is the usual answer; nothing to retry.
  return r.ok || r.error.category !== 'internal' ? ok() : r;
});

export const onPayoutMethodReady = on(pay.PayPayoutMethodReady, 'staffing.on_payout_method_ready', async (env, e) => {
  const practitionerId = id(payload(e)['practitioner_id']) ?? subject(e);
  return practitionerId ? done(await executeCommand(CompleteOnboardingStep, env, { practitionerId, kind: 'pay_setup', sourceEventId: e.id })) : ok();
});

export const onRestrictionImposed = refresh(standing.StandingRestrictionImposed, 'staffing.on_restriction_imposed');
export const onRestrictionLifted = refresh(standing.StandingRestrictionLifted, 'staffing.on_restriction_lifted');
export const onAppealDecided = refresh(standing.StandingAppealDecided, 'staffing.on_appeal_decided');
export const onLevelChanged = refresh(record.RecordLevelChanged, 'staffing.on_level_changed');
export const onProtectedOptedIn = refresh(ops.OpsProtectedOptedIn, 'staffing.on_protected_opted_in');
export const onProtectedSteppedAway = refresh(ops.OpsProtectedSteppedAway, 'staffing.on_protected_stepped_away');
export const onProtectedSettingsChanged = refresh(ops.OpsProtectedSettingsChanged, 'staffing.on_protected_settings_changed');

export const onMfaEnrolled = on(iam.IamMfaFactorEnrolled, 'staffing.on_mfa_factor_enrolled', async (env, e) => {
  const practitionerId = subject(e);
  if (!practitionerId) return ok();
  const r = await executeCommand(RefreshCandidateFeatures, env, { practitionerId, causationEventId: e.id, delta: { mfaEnrolled: true } });
  if (!r.ok) return r;
  return done(await executeCommand(CompleteOnboardingStep, env, { practitionerId, kind: 'mfa', sourceEventId: e.id }));
});

export const onAccountDeletionScheduled = on(iam.IamAccountDeletionScheduled, 'staffing.on_account_deletion_scheduled', async (env, e) => {
  const practitionerId = id(payload(e)['practitioner_id']) ?? subject(e);
  return practitionerId ? done(await executeCommand(RefreshCandidateFeatures, env, { practitionerId, causationEventId: e.id, delta: { deletionPending: true } })) : ok();
});
export const onAccountDeletionCancelled = on(iam.IamAccountDeletionCancelled, 'staffing.on_account_deletion_cancelled', async (env, e) => {
  const practitionerId = subject(e);
  return practitionerId ? done(await executeCommand(RefreshCandidateFeatures, env, { practitionerId, causationEventId: e.id, delta: { deletionPending: false } })) : ok();
});
export const onAccountDeleted = on(iam.IamAccountDeletionCompleted, 'staffing.on_account_deletion_completed', async (env, e) => {
  const practitionerId = id(payload(e)['practitioner_id']) ?? subject(e);
  if (!practitionerId) return ok();
  const panels = await sql(env.tx)<{ panel_id: string }[]>`select panel_id from staffing.panel_memberships where practitioner_id = ${practitionerId} and status in ('admitted','waitlisted')`;
  for (const p of panels) {
    const r = await executeCommand(LeavePanel, env, { panelId: p.panel_id, practitionerId });
    if (!r.ok && r.error.category === 'internal') return r;
  }
  return done(await executeCommand(DeleteCandidateFeatures, env, { practitionerId }));
});

export const onApplicationStarted = on(vetting.VettingApplicationStarted, 'staffing.on_application_started', async (env, e) => {
  const practitionerId = subject(e);
  return practitionerId ? done(await executeCommand(AdvanceReferral, env, { inviteePractitionerId: practitionerId, to: 'applied' })) : ok();
});

/** Own events (§5.4 last rows): intake changes reorder the line and pause/resume referral links; spec and admission re-run matching. */
export const onIntakeChanged = on(own.StaffingPanelIntakeChanged, 'staffing.on_panel_intake_changed', async (env, e) => {
  const panelId = id(payload(e)['panel_id']);
  if (!panelId) return ok();
  const reorder = await executeCommand(ReorderWaitlist, env, { panelId });
  if (!reorder.ok && reorder.error.category === 'internal') return reorder;
  const open = payload(e)['intake_status'] === 'open';
  const r = await executeCommand(SetReferralTargetStatus, env, { panelId, hasWork: open });
  if (!r.ok) return r;
  if (open) {
    const ref = String(payload(e)['intake_setting_id']);
    const n = await executeCommand(NotifyWaitlist, env, { triggerType: 'intake_opened', triggerRef: ref, panelId, countryCodes: null });
    if (!n.ok && n.error.category === 'internal') return n;
  }
  return ok();
});

export const onMembershipAdmitted = on(own.StaffingPanelMembershipAdmitted, 'staffing.on_panel_membership_admitted', async (env, e) => {
  const practitionerId = id(payload(e)['practitioner_id']);
  if (!practitionerId) return ok();
  const r = await executeCommand(RefreshCandidateFeatures, env, { practitionerId, causationEventId: e.id });
  if (!r.ok) return r;
  return done(await executeCommand(AdvanceReferral, env, { inviteePractitionerId: practitionerId, to: 'admitted' }));
});

export const onSpecConfirmed = on(own.StaffingPanelSpecConfirmed, 'staffing.on_panel_spec_confirmed', async (env, e) => {
  const projectId = id(payload(e)['project_id']);
  if (!projectId) return ok();
  const engagements = await sql(env.tx)<{ engagement_id: string }[]>`select distinct engagement_id from staffing.match_runs where project_id = ${projectId}
    union select distinct engagement_id from staffing.offers where project_id = ${projectId}`;
  for (const g of engagements) await executeCommand(ComputeMatches, env, { engagementId: g.engagement_id, trigger: 'spec_confirmed' });
  return ok();
});

export const onPlacementStarted = on(own.StaffingPlacementStarted, 'staffing.on_placement_started', async (env, e) => {
  const practitionerId = id(payload(e)['practitioner_id']);
  return practitionerId ? done(await executeCommand(AdvanceReferral, env, { inviteePractitionerId: practitionerId, to: 'started' })) : ok();
});

export const subscribers = [
  onApplicationDecided, onQualificationResultIssued, onEngagementOpened, onEngagementClosed, onEngagementRateRaised, onEngagementNotice,
  onSowSigned, onPractitionerCreated, onProfileUpdated, onCredentialVerified, onCredentialExpired, onCredentialNeedsAttention, onWorkAuthorisationDeclared,
  onAvailabilityChanged, onLookingForWorkPaused, onLookingForWorkResumed, onIdentityVerificationPassed, onBackgroundCheckRequired, onBackgroundCheckStarted,
  onBackgroundCheckCompleted, onBackgroundCheckDeclined, onBackgroundCheckExpired, onTrainingCompleted, onCalibrationCompleted, onRefereeQualified,
  onSubmissionAccepted, onPayoutMethodReady, onRestrictionImposed, onRestrictionLifted, onAppealDecided, onLevelChanged, onProtectedOptedIn,
  onProtectedSteppedAway, onProtectedSettingsChanged, onMfaEnrolled, onAccountDeletionScheduled, onAccountDeletionCancelled, onAccountDeleted,
  onApplicationStarted, onIntakeChanged, onMembershipAdmitted, onSpecConfirmed, onPlacementStarted,
] as const;
