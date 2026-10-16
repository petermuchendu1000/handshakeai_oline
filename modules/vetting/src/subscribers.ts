/**
 * Events module 12 consumes (12 §5.4; normative for the registry, 35 R-032). `platform.deliver_event` runs each
 * handler in its own transaction as `systemActor(<consumer>)` with the consumer receipt first, so a redelivery is a
 * no-op (PLT-3). Handlers call vetting commands; they never write SQL themselves.
 */
import { executeCommand, ok, subscribe, toUuid, type AnyEventDescriptor, type CommandDefinition, type CommandEnvironment, type DomainEvent, type Result } from '@pantheons/kernel';
import {
  IamAccountDeletionCompleted,
  IamContactPointVerified,
} from '@pantheons/contracts/iam';
import { GetContactEmailHash } from '@pantheons/contracts/iam';
import { LabsEngagementClosed, LabsEngagementRequirementsChanged } from '@pantheons/contracts/labs';
import { PlatformFileScanned, PlatformSlaClockBreached } from '@pantheons/contracts/platform';
import * as profile from '@pantheons/contracts/profile';
import { QualityChallengeDecided, QualityReviewApproved, QualityReviewReworkRequested } from '@pantheons/contracts/quality';
import { StaffingPanelIntakeChanged, StaffingPanelMembershipAdmitted, StaffingPanelMembershipWaitlisted } from '@pantheons/contracts/staffing';
import { StandingAppealDecided } from '@pantheons/contracts/standing';
import { VettingApplicationCompleted, VettingJurisdictionEligibilityChanged, VettingQualificationResultIssued } from '@pantheons/contracts/vetting';
import { WorkBriefReported, WorkBriefReturned, WorkBriefSubmitted, WorkBriefVoided } from '@pantheons/contracts/work';
import type { z } from 'zod';
import { ApplyAppealOutcome } from './commands/apply-appeal-outcome';
import { ConvertApplicationIntent } from './commands/convert-application-intent';
import { GenerateAiAssistSummary } from './commands/ai-assist';
import {
  EraseApplicantTexts,
  MarkOverdue,
  ReevaluateJurisdiction,
  RecordMembershipOutcome,
  RecordRequestedFileScan,
  RefreshAttemptChecklists,
  RejectQualificationRework,
  RetargetApplications,
  WithdrawPractitionerApplications,
} from './commands/housekeeping';
import { ProposeCapacityWaitlist } from './commands/propose-capacity-waitlist';
import { ProposeDecisionAfterResultRevision } from './commands/propose-decision-after-result-revision';
import { ProposeEligibilityDecline } from './commands/propose-eligibility-decline';
import { RecordQualificationGrade } from './commands/record-qualification-grade';
import { RefreshApplicationChecklist } from './commands/refresh-application-checklist';
import { ReviseQualificationResult } from './commands/revise-qualification-result';
import { callUpstream } from './infra/upstream';

const OPTIONS = { version: 1, ordered: false, maxAttempts: 10 } as const;
const id = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? toUuid(v) : null);

async function run<TIn extends z.ZodType, TOut>(def: CommandDefinition<string, TIn, TOut>, env: CommandEnvironment, input: z.input<TIn>): Promise<Result<void>> {
  const r = await executeCommand(def, env, input);
  return r.ok ? ok() : r;
}

/**
 * `iam.GetContactEmailHash` (10 §5.2): the verified primary email hash of a user, for intent conversion — 10's own
 * descriptor, re-exported under the name this file already used. It is the one descriptor in this sweep whose
 * local copy matched the owner's contract field for field; it is imported anyway, so that 10's next change to it
 * is a build break here and not a silent `undefined`.
 */
export { GetContactEmailHash };

export const onPractitionerCreated = subscribe<typeof profile.ProfilePractitionerCreated, CommandEnvironment>(profile.ProfilePractitionerCreated, 'vetting.on_practitioner_created', OPTIONS, async (env, event) => {
  const userId = id(event.payload.user_id);
  const practitionerId = id(event.payload.practitioner_id);
  if (!userId || !practitionerId) return ok();
  // The intent is keyed by the email hash; 10 answers it, or the practitioner's first sign-in converts it (flows/apply.ts).
  const hash = await callUpstream(env.query, env.tx, GetContactEmailHash, { userId });
  if (!hash.available || hash.value === null) return ok();
  return run(ConvertApplicationIntent, env, { practitionerId, emailSha256: hash.value.emailSha256 });
});

export const onPractitionerClosed = subscribe<typeof profile.ProfilePractitionerClosed, CommandEnvironment>(profile.ProfilePractitionerClosed, 'vetting.on_practitioner_closed', OPTIONS, async (env, event) => {
  const practitionerId = id(event.payload.practitioner_id);
  return practitionerId ? run(WithdrawPractitionerApplications, env, { practitionerId }) : ok();
});

/** 11's step events (12 §5.4 row 3) → RefreshApplicationChecklist for the subject practitioner. */
const PROFILE_STEP_EVENTS: readonly AnyEventDescriptor[] = [
  profile.ProfileCvParsed, profile.ProfileProfileUpdated, profile.ProfileCredentialAdded, profile.ProfileCredentialUpdated, profile.ProfileCredentialVerified,
  profile.ProfileCredentialNeedsAttention, profile.ProfileCredentialUnverifiable, profile.ProfileCredentialExpired, profile.ProfileCredentialWithdrawn,
  profile.ProfileIdentityVerificationPassed, profile.ProfileIdentityVerificationFailed, profile.ProfileIdentityVerificationManualReviewRequested,
  profile.ProfileWorkAuthorisationDeclared, profile.ProfileBackgroundCheckRequired, profile.ProfileBackgroundCheckStarted, profile.ProfileBackgroundCheckDeclined,
  profile.ProfileBackgroundCheckCompleted, profile.ProfileBackgroundCheckExpired,
];

function practitionerOf(event: DomainEvent<string, unknown>): string | null {
  const payload = event.payload as Record<string, unknown>;
  return id(event.subject_practitioner_id) ?? id(payload['practitioner_id']);
}

export const onProfileStepEvents = PROFILE_STEP_EVENTS.map((descriptor) =>
  subscribe<AnyEventDescriptor, CommandEnvironment>(descriptor, `vetting.on_${descriptor.type.split('.').slice(1).join('_')}`, OPTIONS, async (env, event) => {
    const practitionerId = practitionerOf(event);
    return practitionerId ? run(RefreshApplicationChecklist, env, { practitionerId, causeEventId: event.id }) : ok();
  }),
);

export const onContactPointVerified = subscribe<typeof IamContactPointVerified, CommandEnvironment>(IamContactPointVerified, 'vetting.on_contact_point_verified', OPTIONS, async (env, event) => {
  const userId = id(event.payload.user_id);
  if (!userId || event.payload.kind !== 'phone') return ok();
  return run(RefreshApplicationChecklist, env, { userId, causeEventId: event.id, hint: { kind: 'phone', status: 'done' } });
});

export const onAccountDeletionCompleted = subscribe<typeof IamAccountDeletionCompleted, CommandEnvironment>(IamAccountDeletionCompleted, 'vetting.on_account_deletion_completed', OPTIONS, async (env, event) => {
  const practitionerId = id(event.payload.practitioner_id);
  const closureId = id(event.payload.closure_id);
  return practitionerId && closureId ? run(EraseApplicantTexts, env, { practitionerId, closureId }) : ok();
});

export const onEngagementClosed = subscribe<typeof LabsEngagementClosed, CommandEnvironment>(LabsEngagementClosed, 'vetting.on_engagement_closed', OPTIONS, async (env, event) => {
  const engagementId = id(event.payload.engagement_id);
  return engagementId ? run(RetargetApplications, env, { engagementId }) : ok();
});

export const onEngagementRequirementsChanged = subscribe<typeof LabsEngagementRequirementsChanged, CommandEnvironment>(LabsEngagementRequirementsChanged, 'vetting.on_engagement_requirements_changed', OPTIONS, async (env, event) => {
  const engagementId = id(event.payload.engagement_id);
  return engagementId ? run(RefreshApplicationChecklist, env, { engagementId, causeEventId: event.id }) : ok();
});

export const onPanelIntakeChanged = subscribe<typeof StaffingPanelIntakeChanged, CommandEnvironment>(StaffingPanelIntakeChanged, 'vetting.on_panel_intake_changed', OPTIONS, async (env, event) => {
  const panelId = id(event.payload.panel_id);
  const intakeSettingId = id(event.payload.intake_setting_id);
  const status = String(event.payload.intake_status);
  if (!panelId || !intakeSettingId || !['open', 'waitlist_only', 'closed'].includes(status)) return ok();
  return run(ProposeCapacityWaitlist, env, { panelId, intakeSettingId, intakeStatus: status as 'open' | 'waitlist_only' | 'closed' });
});

export const onMembershipAdmitted = subscribe<typeof StaffingPanelMembershipAdmitted, CommandEnvironment>(StaffingPanelMembershipAdmitted, 'vetting.on_panel_membership_admitted', OPTIONS, async (env, event) => {
  const practitionerId = id(event.payload.practitioner_id);
  const panelId = id(event.payload.panel_id);
  return practitionerId && panelId ? run(RecordMembershipOutcome, env, { practitionerId, panelId, outcome: 'admitted' }) : ok();
});

export const onMembershipWaitlisted = subscribe<typeof StaffingPanelMembershipWaitlisted, CommandEnvironment>(StaffingPanelMembershipWaitlisted, 'vetting.on_panel_membership_waitlisted', OPTIONS, async (env, event) => {
  const practitionerId = practitionerOf(event);
  const panelId = id(event.payload.panel_id);
  return practitionerId && panelId ? run(RecordMembershipOutcome, env, { practitionerId, panelId, outcome: 'waitlisted', expectedAdmissionOn: event.payload.expected_admission_on ?? null }) : ok();
});

export const onBriefSubmitted = subscribe<typeof WorkBriefSubmitted, CommandEnvironment>(WorkBriefSubmitted, 'vetting.on_brief_submitted', OPTIONS, async (env, event) => {
  const attemptId = id(event.payload.qualification_attempt_id);
  return attemptId && event.payload.purpose === 'qualification' ? run(RefreshAttemptChecklists, env, { attemptId }) : ok();
});

export const onBriefVoided = subscribe<typeof WorkBriefVoided, CommandEnvironment>(WorkBriefVoided, 'vetting.on_brief_voided', OPTIONS, async (env, event) => {
  const briefId = id(event.payload.brief_id);
  const practitionerId = practitionerOf(event);
  return briefId && practitionerId ? run(RecordQualificationGrade, env, { briefId, practitionerId, kind: 'excluded' }) : ok();
});

export const onBriefReported = subscribe<typeof WorkBriefReported, CommandEnvironment>(WorkBriefReported, 'vetting.on_brief_reported', OPTIONS, async (env, event) => {
  const briefId = id(event.payload.brief_id);
  const practitionerId = practitionerOf(event);
  return briefId && practitionerId ? run(RecordQualificationGrade, env, { briefId, practitionerId, kind: 'excluded' }) : ok();
});

export const onBriefReturned = subscribe<typeof WorkBriefReturned, CommandEnvironment>(WorkBriefReturned, 'vetting.on_brief_returned', OPTIONS, async (env, event) => {
  const practitionerId = practitionerOf(event);
  return practitionerId ? run(RefreshApplicationChecklist, env, { practitionerId, causeEventId: event.id }) : ok();
});

export const onReviewApproved = subscribe<typeof QualityReviewApproved, CommandEnvironment>(QualityReviewApproved, 'vetting.on_review_approved', OPTIONS, async (env, event) => {
  const reviewId = id(event.payload.review_id);
  const practitionerId = practitionerOf(event);
  if (!reviewId || !practitionerId || event.payload.purpose !== 'qualification') return ok();
  return run(RecordQualificationGrade, env, { reviewId, practitionerId, kind: 'review', submissionId: id(event.payload.submission_id) ?? undefined });
});

export const onReviewReworkRequested = subscribe<typeof QualityReviewReworkRequested, CommandEnvironment>(QualityReviewReworkRequested, 'vetting.on_review_rework_requested', OPTIONS, async (env, event) => {
  const briefId = id(event.payload.brief_id);
  const reviewId = id(event.payload.review_id);
  return briefId && reviewId ? run(RejectQualificationRework, env, { briefId, reviewId, practitionerId: practitionerOf(event) }) : ok();
});

export const onChallengeDecided = subscribe<typeof QualityChallengeDecided, CommandEnvironment>(QualityChallengeDecided, 'vetting.on_challenge_decided', OPTIONS, async (env, event) => {
  const p = event.payload;
  const outcome = String(p.outcome);
  if (p.subject_type !== 'qualification_result' || (outcome !== 'revised' && outcome !== 'overturned')) return ok();
  const resultId = id(p.subject_id);
  const drId = id(p.decision_record_id);
  if (!resultId || !drId) return ok();
  return run(ReviseQualificationResult, env, {
    resultId, sourceDecisionRecordId: drId, cause: 'challenge_outcome', ...(typeof p.new_band === 'string' ? { newBandCode: p.new_band } : {}),
    summary: 'Revised after a second Referee who was not involved reviewed your challenge.',
  });
});

export const onAppealDecided = subscribe<typeof StandingAppealDecided, CommandEnvironment>(StandingAppealDecided, 'vetting.on_appeal_decided', OPTIONS, async (env, event) => {
  const p = event.payload;
  const subjectType = String(p.subject.type);
  if (subjectType !== 'application_decision' && subjectType !== 'qualification_result') return ok();
  const appealId = id(p.appeal_id);
  const drId = id(p.dr_id);
  if (!appealId || !drId) return ok();
  if (subjectType === 'qualification_result') {
    const resultId = id(p.subject.id);
    return resultId && String(p.outcome) !== 'upheld' ? run(ReviseQualificationResult, env, { resultId, sourceDecisionRecordId: drId, cause: 'appeal_outcome', summary: 'Revised after an independent review of your appeal.' }) : ok();
  }
  const remedies = p.remedies
    .map((r) => ({ remedyId: id(r.remedy_id), effectType: String(r.effect_type), targetType: String(r.target.type), targetId: id(r.target.id) }))
    .filter((r): r is { remedyId: string; effectType: string; targetType: string; targetId: string } => r.remedyId !== null && r.targetId !== null);
  return run(ApplyAppealOutcome, env, { appealId, outcome: String(p.outcome), drId, remedies });
});

export const onClockBreached = subscribe<typeof PlatformSlaClockBreached, CommandEnvironment>(PlatformSlaClockBreached, 'vetting.on_sla_clock_breached', OPTIONS, async (env, event) => {
  const p = event.payload as Record<string, unknown>;
  const code = String(p['clock_code']);
  if (code !== 'SLA-APP-DECIDE' && code !== 'SLA-QUAL-RESULT') return ok();
  // The clock events name the subject as the pair `subject_type` / `subject_id`; there is no `subject` object
  // in any of the seven (`platform._emit_clock_event` builds all of them).
  const subjectId = id(p['subject_id']);
  const subjectType = String(p['subject_type'] ?? '');
  return subjectId ? run(MarkOverdue, env, { clockCode: code, subjectType, subjectId }) : ok();
});

export const onFileScanned = subscribe<typeof PlatformFileScanned, CommandEnvironment>(PlatformFileScanned, 'vetting.on_file_scanned', OPTIONS, async (env, event) => {
  const p = event.payload;
  if (p.owner_module !== 'vetting') return ok();
  const fileId = id(p.file_id);
  const ownerId = id(p.owner_id);
  return fileId && ownerId ? run(RecordRequestedFileScan, env, { fileId, ownerId, result: p.result }) : ok();
});

/** Own events (12 §5.3 "own"): AI summary and eligibility drafts on completion; result revisions; eligibility changes. */
export const onApplicationCompleted = subscribe<typeof VettingApplicationCompleted, CommandEnvironment>(VettingApplicationCompleted, 'vetting.on_application_completed', OPTIONS, async (env, event) => {
  const applicationId = id(event.payload.application_id);
  if (!applicationId) return ok();
  if (event.payload.blocked_reason === 'jurisdiction') {
    const r = await run(ProposeEligibilityDecline, env, { applicationId });
    if (!r.ok) return r;
  }
  // The flag gate is inside the command; AI_ASSIST_DISABLED is the normal "no summary" state, not a failure.
  const r = await executeCommand(GenerateAiAssistSummary, env, { applicationId });
  return r.ok || r.error.code === 'VETTING.AI_ASSIST_DISABLED' ? ok() : r;
});

export const onQualificationResultIssued = subscribe<typeof VettingQualificationResultIssued, CommandEnvironment>(VettingQualificationResultIssued, 'vetting.on_qualification_result_issued', OPTIONS, async (env, event) => {
  const resultId = id(event.payload.qualification_result_id);
  const applicationId = id(event.payload.application_id);
  if (!resultId || !applicationId || !event.payload.supersedes_result_id) return ok();
  return run(ProposeDecisionAfterResultRevision, env, { applicationId, resultId });
});

export const onEligibilityChanged = subscribe<typeof VettingJurisdictionEligibilityChanged, CommandEnvironment>(VettingJurisdictionEligibilityChanged, 'vetting.on_eligibility_changed', OPTIONS, async (env, event) => {
  const country = String(event.payload.country_code);
  return /^[A-Z]{2}$/.test(country) ? run(ReevaluateJurisdiction, env, { countryCode: country }) : ok();
});

export const subscribers = [
  onPractitionerCreated, onPractitionerClosed, ...onProfileStepEvents, onContactPointVerified, onAccountDeletionCompleted, onEngagementClosed,
  onEngagementRequirementsChanged, onPanelIntakeChanged, onMembershipAdmitted, onMembershipWaitlisted, onBriefSubmitted, onBriefVoided, onBriefReported,
  onBriefReturned, onReviewApproved, onReviewReworkRequested, onChallengeDecided, onAppealDecided, onClockBreached, onFileScanned,
  onApplicationCompleted, onQualificationResultIssued, onEligibilityChanged,
] as const;
