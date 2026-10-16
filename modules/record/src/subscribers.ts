/**
 * Events 19 consumes (19 §5.4). `platform.deliver_event` runs each handler in its own transaction as
 * `systemActor(<consumer>)` with the consumer receipt as the first statement, so a redelivery is a no-op (PLT-3).
 * Handlers parse the envelope and call 19's commands; they never write SQL. Failure → outbox retry with backoff,
 * dead letter → alert (26).
 */
import { executeCommand, ok, subscribe, toUuid, type AnyCommandDefinition, type CommandEnvironment, type Result } from '@pantheons/kernel';
import { IamAccountDeletionCompleted } from '@pantheons/contracts/iam';
import { LabsEngagementOpened } from '@pantheons/contracts/labs';
import { PayRateMethodPublished } from '@pantheons/contracts/pay';
import { PlatformSigningKeyCompromised, PlatformSlaClockAtRisk, PlatformSlaClockBreached } from '@pantheons/contracts/platform';
import { ProfileCredentialExpired, ProfileCredentialVerified, ProfileCredentialWithdrawn, ProfileHandleClaimed } from '@pantheons/contracts/profile';
import {
  QualityCalibrationRoundCompleted,
  QualityChallengeDecided,
  QualityChallengeSubmitted,
  QualityRefereeQualified,
  QualityReviewApproved,
} from '@pantheons/contracts/quality';
import { RecordEntryFinalised, RecordLetterRequested, RecordLetterSigned, RecordPromotionSubmitted, RecordSnapshotRequested } from '@pantheons/contracts/record';
import {
  StaffingPanelMembershipAdmitted,
  StaffingPlacementEnded,
  StaffingPlacementExtended,
  StaffingPlacementStarted,
} from '@pantheons/contracts/staffing';
import {
  StandingAccountReviewDecided,
  StandingAccountReviewOpened,
  StandingAppealDecided,
  StandingRemedyRetryRequested,
  StandingRestrictionImposed,
  StandingRestrictionLifted,
} from '@pantheons/contracts/standing';
import { VettingQualificationResultIssued } from '@pantheons/contracts/vetting';
import { ApplyRecordSharingPause } from './commands/apply-record-sharing-pause';
import { AssignInitialLevel } from './commands/assign-initial-level';
import { AssignLetterSigner } from './commands/assign-letter-signer';
import { AssignPromotionDecider } from './commands/assign-promotion-decider';
import { CreateRecordEntry } from './commands/create-record-entry';
import { CreateSectorDefault } from './commands/create-sector-default';
import { EraseOnAccountDeletion } from './commands/erase-on-account-deletion';
import { EvaluateLevelCriteria } from './commands/evaluate-level-criteria';
import {
  ApplyAppealRemedies,
  ApplyQualificationResult,
  CheckLevelRateCards,
  NoteChallengeOpened,
  RecheckAssignmentsAfterRestriction,
  RecordCalibrationOutcome,
  RefreshPractitionerRecord,
  RemoveWithdrawnCredential,
  SyncPublicHandle,
} from './commands/event-handlers';
import { FinaliseRecordEntry } from './commands/finalise-record-entry';
import { LiftRecordSharingPause } from './commands/lift-record-sharing-pause';
import { RefreshEntryFacts } from './commands/refresh-entry-facts';
import { RenderLetterPdf, RenderRecordPdf } from './commands/render-pdfs';
import { EraseAfterDeletion, PromotionClockWatch, ResignCodes } from './commands/run-record-housekeeping';
import { StandingGetRemedy, StaffingGetPanelField } from './infra/upstream';

type Done = Promise<Result<void>>;

const OPTS = { version: 1, ordered: false, maxAttempts: 10 } as const;
const ORDERED = { version: 1, ordered: true, maxAttempts: 10 } as const;

async function run(def: AnyCommandDefinition, env: CommandEnvironment, input: unknown): Done {
  const r = await executeCommand(def as never, env, input);
  return r.ok ? ok(undefined) : r;
}

/** A result that is "already done" or "nothing to do" is success for an event handler. */
async function runTolerating(def: AnyCommandDefinition, env: CommandEnvironment, input: unknown, tolerated: readonly string[]): Done {
  const r = await executeCommand(def as never, env, input);
  if (r.ok || tolerated.includes(r.error.code)) return ok(undefined);
  return r;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

/** `labs.engagement.opened` → the sector-default description (19 §4.2). */
export const onEngagementOpened = subscribe<typeof LabsEngagementOpened, CommandEnvironment>(LabsEngagementOpened, 'record.on_engagement_opened', OPTS, (env, e) =>
  run(CreateSectorDefault as unknown as AnyCommandDefinition, env, { engagementId: e.payload.engagement_id }),
);

/** `staffing.placement.started` → an `in_progress` engagement entry (19 §4.1). */
export const onPlacementStarted = subscribe<typeof StaffingPlacementStarted, CommandEnvironment>(StaffingPlacementStarted, 'record.on_placement_started', ORDERED, (env, e) =>
  run(CreateRecordEntry as unknown as AnyCommandDefinition, env, { sourceType: 'placement', sourceId: e.payload.placement_id }),
);

/** `staffing.placement.extended` → refresh the entry's facts. */
export const onPlacementExtended = subscribe<typeof StaffingPlacementExtended, CommandEnvironment>(StaffingPlacementExtended, 'record.on_placement_extended', ORDERED, (env, e) =>
  run(RefreshEntryFacts as unknown as AnyCommandDefinition, env, { placementId: e.payload.placement_id }),
);

/** `staffing.placement.ended` → gather facts and finalise (nightly `record.finalise_sweep` catches misses). */
export const onPlacementEnded = subscribe<typeof StaffingPlacementEnded, CommandEnvironment>(StaffingPlacementEnded, 'record.on_placement_ended', ORDERED, (env, e) =>
  runTolerating(FinaliseRecordEntry as unknown as AnyCommandDefinition, env, { placementId: e.payload.placement_id }, []),
);

/** `staffing.panel_membership.admitted` → `AssignInitialLevel` in the panel's field. */
export const onMembershipAdmitted = subscribe<typeof StaffingPanelMembershipAdmitted, CommandEnvironment>(
  StaffingPanelMembershipAdmitted,
  'record.on_membership_admitted',
  OPTS,
  async (env, e) => {
    const field = await env.query(StaffingGetPanelField, env.tx, { panelId: e.payload.panel_id });
    if (!field.ok) return field;
    return run(AssignInitialLevel as unknown as AnyCommandDefinition, env, { practitionerId: e.payload.practitioner_id, fieldId: field.value.fieldId, membershipId: e.payload.membership_id });
  },
);

/** `vetting.qualification_result.issued` → a final qualification entry, or a supersession of the earlier result's lineage. */
export const onQualificationResult = subscribe<typeof VettingQualificationResultIssued, CommandEnvironment>(
  VettingQualificationResultIssued,
  'record.on_qualification_result',
  OPTS,
  async (env, e) => {
    const p = e.payload;
    if (p.outcome !== 'qualified') return ok(undefined);
    return run(ApplyQualificationResult as unknown as AnyCommandDefinition, env, {
      resultId: p.qualification_result_id,
      practitionerId: p.practitioner_id,
      supersedesResultId: p.supersedes_result_id ?? null,
      decisionRecordId: e.decision_record_id,
    });
  },
);

/** `quality.review.approved` → refresh the practitioner's in-progress entries and re-evaluate criteria. */
export const onReviewApproved = subscribe<typeof QualityReviewApproved, CommandEnvironment>(QualityReviewApproved, 'record.on_review_approved', OPTS, async (env, e) => {
  if (!e.subject_practitioner_id) return ok(undefined);
  return run(RefreshPractitionerRecord as unknown as AnyCommandDefinition, env, { practitionerId: e.subject_practitioner_id, reason: 'review_approved' });
});

/** `quality.challenge.submitted` → "Under review: may change". */
export const onChallengeSubmitted = subscribe<typeof QualityChallengeSubmitted, CommandEnvironment>(QualityChallengeSubmitted, 'record.on_challenge_submitted', OPTS, async (env, e) => {
  if (!e.subject_practitioner_id) return ok(undefined);
  return run(NoteChallengeOpened as unknown as AnyCommandDefinition, env, { practitionerId: e.subject_practitioner_id });
});

/** `quality.challenge.decided` → supersede final entries whose facts changed, clear the note, re-evaluate. */
export const onChallengeDecided = subscribe<typeof QualityChallengeDecided, CommandEnvironment>(QualityChallengeDecided, 'record.on_challenge_decided', OPTS, async (env, e) => {
  if (!e.subject_practitioner_id) return ok(undefined);
  return run(RefreshPractitionerRecord as unknown as AnyCommandDefinition, env, {
    practitionerId: e.subject_practitioner_id,
    reason: 'challenge_decided',
    decisionRecordId: e.payload.decision_record_id ?? e.decision_record_id,
  });
});

/** `quality.calibration_round.completed` (`referee_calibration` only) → the promotion application moves on. */
export const onCalibrationCompleted = subscribe<typeof QualityCalibrationRoundCompleted, CommandEnvironment>(
  QualityCalibrationRoundCompleted,
  'record.on_calibration_completed',
  OPTS,
  async (env, e) => {
    if (e.payload.purpose !== 'referee_calibration') return ok(undefined);
    return run(RecordCalibrationOutcome as unknown as AnyCommandDefinition, env, { practitionerId: e.payload.practitioner_id, roundId: e.payload.round_id, calibrated: e.payload.outcome === 'calibrated' });
  },
);

/** `quality.referee.qualified` → criteria re-evaluation (the capability view reads 16 live; no new entry, R-057). */
export const onRefereeQualified = subscribe<typeof QualityRefereeQualified, CommandEnvironment>(QualityRefereeQualified, 'record.on_referee_qualified', OPTS, (env, e) =>
  run(EvaluateLevelCriteria as unknown as AnyCommandDefinition, env, { practitionerId: e.payload.practitioner_id, fieldId: e.payload.field_id, batchSize: 10 }),
);

/** `standing.account_review.opened` with `pauses_new_record_sharing` → pause new public sharing (C18: levels untouched). */
export const onAccountReviewOpened = subscribe<typeof StandingAccountReviewOpened, CommandEnvironment>(StandingAccountReviewOpened, 'record.on_account_review_opened', ORDERED, async (env, e) => {
  if (e.payload.pauses_new_record_sharing !== true || !e.subject_practitioner_id) return ok(undefined);
  return run(ApplyRecordSharingPause as unknown as AnyCommandDefinition, env, { practitionerId: e.subject_practitioner_id, accountReviewId: e.payload.account_review_id });
});

/** `standing.account_review.decided` → lift the pause (no-op when none was applied). */
export const onAccountReviewDecided = subscribe<typeof StandingAccountReviewDecided, CommandEnvironment>(StandingAccountReviewDecided, 'record.on_account_review_decided', ORDERED, async (env, e) => {
  if (!e.subject_practitioner_id) return ok(undefined);
  return run(LiftRecordSharingPause as unknown as AnyCommandDefinition, env, { practitionerId: e.subject_practitioner_id, accountReviewId: e.payload.account_review_id });
});

/** `standing.restriction.imposed` (`referee` or `account`) → replace the person as signer or decider. */
export const onRestrictionImposed = subscribe<typeof StandingRestrictionImposed, CommandEnvironment>(StandingRestrictionImposed, 'record.on_restriction_imposed', OPTS, async (env, e) => {
  if (!e.subject_practitioner_id || (e.payload.scope !== 'referee' && e.payload.scope !== 'account')) return ok(undefined);
  return run(RecheckAssignmentsAfterRestriction as unknown as AnyCommandDefinition, env, { practitionerId: e.subject_practitioner_id });
});

/** `standing.restriction.lifted` → deferred automatic promotions are re-evaluated. */
export const onRestrictionLifted = subscribe<typeof StandingRestrictionLifted, CommandEnvironment>(StandingRestrictionLifted, 'record.on_restriction_lifted', OPTS, async (env, e) => {
  if (!e.subject_practitioner_id) return ok(undefined);
  return run(EvaluateLevelCriteria as unknown as AnyCommandDefinition, env, { practitionerId: e.subject_practitioner_id, batchSize: 50 });
});

const RECORD_EFFECTS = new Set(['restore_level', 'level_change', 'restore_record_entry', 'remove_review_from_record']);

/** `standing.appeal.decided` → the remedies addressed to 19 (`RestoreRecordEntry`, `ApplyLevelChangeFromAppeal`). */
export const onAppealDecided = subscribe<typeof StandingAppealDecided, CommandEnvironment>(StandingAppealDecided, 'record.on_appeal_decided', OPTS, async (env, e) => {
  const practitionerId = e.subject_practitioner_id;
  const remedies = e.payload.remedies.filter((r) => RECORD_EFFECTS.has(String(r.effect_type)));
  if (remedies.length === 0 || !practitionerId) return ok(undefined);
  return run(ApplyAppealRemedies as unknown as AnyCommandDefinition, env, {
    remedies: remedies.map((r) => ({
      remedyId: r.remedy_id,
      appealDecisionDrId: e.payload.dr_id,
      practitionerId,
      effectType: String(r.effect_type),
      targetType: str(r.target.type),
      targetId: str(r.target.id),
      params: r.params && typeof r.params === 'object' ? (r.params as Record<string, unknown>) : null,
    })),
  });
});

/** `standing.remedy.retry_requested` → re-run one remedy (idempotent on `remedy_id`). */
export const onRemedyRetry = subscribe<typeof StandingRemedyRetryRequested, CommandEnvironment>(StandingRemedyRetryRequested, 'record.on_remedy_retry', OPTS, async (env, e) => {
  if (!RECORD_EFFECTS.has(String(e.payload.effect_type))) return ok(undefined);
  const remedy = await env.query(StandingGetRemedy, env.tx, { remedyId: e.payload.remedy_id });
  if (!remedy.ok) return remedy;
  if (!remedy.value) return ok(undefined);
  return run(ApplyAppealRemedies as unknown as AnyCommandDefinition, env, { remedies: [remedy.value] });
});

/** `profile.handle.claimed` → create or rename `public_handles` (§3.4). */
export const onHandleClaimed = subscribe<typeof ProfileHandleClaimed, CommandEnvironment>(ProfileHandleClaimed, 'record.on_handle_claimed', ORDERED, async (env, e) => {
  const handle = str(e.payload.handle);
  if (!handle) return ok(undefined);
  return run(SyncPublicHandle as unknown as AnyCommandDefinition, env, { practitionerId: e.payload.practitioner_id, handle });
});

/** Credential verified or expired: pages read 11 live, so only the cache revalidation (edge) applies; nothing to write. */
export const onCredentialVerified = subscribe<typeof ProfileCredentialVerified, CommandEnvironment>(ProfileCredentialVerified, 'record.on_credential_verified', OPTS, async () => ok(undefined));
export const onCredentialExpired = subscribe<typeof ProfileCredentialExpired, CommandEnvironment>(ProfileCredentialExpired, 'record.on_credential_expired', OPTS, async () => ok(undefined));

/** `profile.credential.withdrawn` → drop the ID from `hidden_credential_ids`. */
export const onCredentialWithdrawn = subscribe<typeof ProfileCredentialWithdrawn, CommandEnvironment>(ProfileCredentialWithdrawn, 'record.on_credential_withdrawn', OPTS, (env, e) =>
  run(RemoveWithdrawnCredential as unknown as AnyCommandDefinition, env, { credentialId: e.payload.credential_id }),
);

/** `pay.rate_method.published` → every published level has a step on the new sheet. */
export const onRateMethodPublished = subscribe<typeof PayRateMethodPublished, CommandEnvironment>(PayRateMethodPublished, 'record.on_rate_method_published', OPTS, (env, e) =>
  run(CheckLevelRateCards as unknown as AnyCommandDefinition, env, { rateMethodVersionId: e.payload.rate_method_version_id }),
);

/**
 * The promotion application a clock is about, from the `subject_type` / `subject_id` pair every
 * `platform.sla_clock.*` payload carries (`platform._emit_clock_event`). It used to read a nested `subject`
 * object, which no clock event has ever emitted, so it returned null for every event and `PromotionClockWatch`
 * never ran — A-12's promotion-clock alerts were silent even once the events became deliverable.
 */
function promotionSubject(subjectType: unknown, subjectId: unknown): string | null {
  return subjectType === 'promotion_application' ? str(subjectId) : null;
}

/** `platform.sla_clock.at_risk` for SLA-PROMOTION → qa_lead alert path (A-12). */
export const onPromotionClockAtRisk = subscribe<typeof PlatformSlaClockAtRisk, CommandEnvironment>(PlatformSlaClockAtRisk, 'record.on_promotion_clock_at_risk', OPTS, async (env, e) => {
  const applicationId = promotionSubject(e.payload.subject_type, e.payload.subject_id);
  if (e.payload.clock_code !== 'SLA-PROMOTION' || !applicationId) return ok(undefined);
  return run(PromotionClockWatch as unknown as AnyCommandDefinition, env, { clockId: e.payload.clock_id, event: 'at_risk', applicationId });
});

/** `platform.sla_clock.breached` for SLA-PROMOTION → the decider must explain; E-38 shows the new date. */
export const onPromotionClockBreached = subscribe<typeof PlatformSlaClockBreached, CommandEnvironment>(PlatformSlaClockBreached, 'record.on_promotion_clock_breached', OPTS, async (env, e) => {
  const applicationId = promotionSubject(e.payload.subject_type, e.payload.subject_id);
  if (e.payload.clock_code !== 'SLA-PROMOTION' || !applicationId) return ok(undefined);
  return run(PromotionClockWatch as unknown as AnyCommandDefinition, env, { clockId: e.payload.clock_id, event: 'breached', applicationId });
});

/**
 * `iam.account_deletion.completed` (registered eraser, 19 §4.9) → `EraseOnAccountDeletion` (codes revoked, links
 * withdrawn, receipt), then the text erasure as app_retention. D-08 periods are provisional (R-132), so the texts
 * are erased at once rather than after a window [decided in build; reported].
 */
export const onAccountDeleted = subscribe<typeof IamAccountDeletionCompleted, CommandEnvironment>(IamAccountDeletionCompleted, 'record.on_account_deleted', OPTS, async (env, e) => {
  // `practitioner_id` is null for a closure with no practitioner record (10 §5.3: lab members and staff close
  // accounts too), and 19 holds no Practice Record for such an account: acknowledge and write nothing. Both
  // commands take the database form, and the payload carries typed IDs.
  const practitionerId = str(e.payload.practitioner_id);
  const closureId = str(e.payload.closure_id);
  if (practitionerId === null || closureId === null) return ok(undefined);
  const input = { practitionerId: toUuid(practitionerId), closureId: toUuid(closureId) };
  const first = await run(EraseOnAccountDeletion as unknown as AnyCommandDefinition, env, input);
  if (!first.ok) return first;
  return run(EraseAfterDeletion as unknown as AnyCommandDefinition, env, input);
});

/** `platform.signing_key.compromised` with `purpose = record` → re-sign every valid code of that key (R-079). */
export const onSigningKeyCompromised = subscribe<typeof PlatformSigningKeyCompromised, CommandEnvironment>(PlatformSigningKeyCompromised, 'record.on_signing_key_compromised', OPTS, async (env, e) => {
  const keyRef = str(e.payload.key_ref);
  if (e.payload.purpose !== 'record' || !keyRef) return ok(undefined);
  return run(ResignCodes as unknown as AnyCommandDefinition, env, { keyRef });
});

/** Own `record.promotion.submitted` without calibration → assign a decider and start SLA-PROMOTION. */
export const onPromotionSubmitted = subscribe<typeof RecordPromotionSubmitted, CommandEnvironment>(RecordPromotionSubmitted, 'record.on_promotion_submitted', OPTS, async (env, e) => {
  if (e.payload.requires_calibration === true) return ok(undefined);
  return runTolerating(AssignPromotionDecider as unknown as AnyCommandDefinition, env, { applicationId: e.payload.application_id }, ['RECORD.APPLICATION_ALREADY_DECIDED']);
});

/** Own `record.letter.requested` → assign a signer (the `*\/30` sweep retries unassigned requests). */
export const onLetterRequested = subscribe<typeof RecordLetterRequested, CommandEnvironment>(RecordLetterRequested, 'record.on_letter_requested', OPTS, (env, e) =>
  runTolerating(AssignLetterSigner as unknown as AnyCommandDefinition, env, { requestId: e.payload.request_id }, ['RECORD.NO_ELIGIBLE_SIGNER']),
);

/** Own `record.snapshot.requested` → render the PDF (stays queued without a PdfRenderer adapter). */
export const onSnapshotRequested = subscribe<typeof RecordSnapshotRequested, CommandEnvironment>(RecordSnapshotRequested, 'record.on_snapshot_requested', OPTS, (env, e) =>
  run(RenderRecordPdf as unknown as AnyCommandDefinition, env, { snapshotId: e.payload.snapshot_id }),
);

/** Own `record.letter.signed` → render the letter PDF (HTML stays canonical). */
export const onLetterSigned = subscribe<typeof RecordLetterSigned, CommandEnvironment>(RecordLetterSigned, 'record.on_letter_signed', OPTS, (env, e) =>
  runTolerating(RenderLetterPdf as unknown as AnyCommandDefinition, env, { letterId: e.payload.letter_id }, ['RECORD.RENDERER_UNAVAILABLE']),
);

/** Own `record.entry.finalised` → criteria re-evaluation for the holder (19 §7 queue path). */
export const onEntryFinalised = subscribe<typeof RecordEntryFinalised, CommandEnvironment>(RecordEntryFinalised, 'record.on_entry_finalised', OPTS, async (env, e) => {
  if (!e.subject_practitioner_id) return ok(undefined);
  return run(EvaluateLevelCriteria as unknown as AnyCommandDefinition, env, { practitionerId: e.subject_practitioner_id, batchSize: 50 });
});

export const subscribers = [
  onEngagementOpened,
  onPlacementStarted,
  onPlacementExtended,
  onPlacementEnded,
  onMembershipAdmitted,
  onQualificationResult,
  onReviewApproved,
  onChallengeSubmitted,
  onChallengeDecided,
  onCalibrationCompleted,
  onRefereeQualified,
  onAccountReviewOpened,
  onAccountReviewDecided,
  onRestrictionImposed,
  onRestrictionLifted,
  onAppealDecided,
  onRemedyRetry,
  onHandleClaimed,
  onCredentialVerified,
  onCredentialExpired,
  onCredentialWithdrawn,
  onRateMethodPublished,
  onPromotionClockAtRisk,
  onPromotionClockBreached,
  onAccountDeleted,
  onSigningKeyCompromised,
  onPromotionSubmitted,
  onLetterRequested,
  onSnapshotRequested,
  onLetterSigned,
  onEntryFinalised,
] as const;
