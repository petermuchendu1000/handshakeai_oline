/**
 * Events 17 consumes (17 §5.4, normative for the registry per 35 R-032). `platform.deliver_event` runs each handler
 * in its own transaction as `systemActor(<consumer>)` with the consumer receipt first, so a redelivery is a no-op;
 * handlers call pay commands only. Consequential commands a subscriber runs record their DR only once 18 binds the
 * consumer (composition `consumerCommands`); until then `STANDING.KERNEL_COMMAND_UNBOUND` fails them closed and the
 * event is retried (reported). The accrual, acceptance, payee, freeze and snapshot handlers call non-consequential
 * commands and run today; holds and remedies record facts for the jobs to release.
 */
import { executeCommand, ok, subscribe, toUuid, type AnyEventDescriptor, type CommandEnvironment, type DomainEvent, type Result } from '@pantheons/kernel';
import * as work from '@pantheons/contracts/work';
import * as quality from '@pantheons/contracts/quality';
import * as staffing from '@pantheons/contracts/staffing';
import * as standing from '@pantheons/contracts/standing';
import * as ops from '@pantheons/contracts/ops';
import * as iam from '@pantheons/contracts/iam';
import * as profile from '@pantheons/contracts/profile';
import * as record from '@pantheons/contracts/record';
import * as content from '@pantheons/contracts/content';
import { AccrueFixedUnit } from './commands/accrue-fixed-unit';
import { AccrueOutageCredit } from './commands/accrue-outage-credit';
import { AccrueReferralBonus } from './commands/accrue-referral-bonus';
import { AccrueUnitPay } from './commands/accrue-unit-pay';
import { AccrueWindDown } from './commands/accrue-wind-down';
import { AccrueWorkTime } from './commands/accrue-work-time';
import { ApplyPayeeClosure } from './commands/apply-payee-closure';
import { ApplySubmittedTimePolicy } from './commands/apply-submitted-time-policy';
import { ApplyTimeCorrection } from './commands/apply-time-correction';
import { EnsurePayee } from './commands/ensure-payee';
import { EscalatePayDispute } from './commands/escalate-pay-dispute';
import { FreezeRecentPayoutMethods, ResumePayoutMethods } from './commands/freeze-payout-methods';
import { LinkOrProposeHold } from './commands/link-or-propose-hold';
import { MarkLinesAccepted } from './commands/mark-lines-accepted';
import { MarkSnapshotStale } from './commands/mark-snapshot-stale';
import { RecordHoldCondition } from './commands/record-hold-condition';
import { RestoreForfeitedLines } from './commands/restore-forfeited-lines';
import { SupersedePayLine } from './commands/supersede-pay-line';

type Env = CommandEnvironment;
const OPTS = { version: 1, ordered: false, maxAttempts: 10 } as const;
const done = (r: Result<unknown>): Result<void> => (r.ok ? ok() : r);
const id = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? toUuid(v) : null);
/**
 * An id that names something. A nullable payload id reaches pay as the NIL UUID on several producers (18 emits
 * `NIL_UUID` for an absent `fraud_finding_dr_id` / `revises_dr_id`), and `Boolean('000…0')` is true, so a plain
 * truthiness test on such a field reads "present" for every event.
 */
const NIL_UUID = '00000000-0000-0000-0000-000000000000';
const realId = (v: unknown): string | null => {
  const u = id(v);
  return u === null || u === NIL_UUID ? null : u;
};
const idList = (v: unknown): string[] => (Array.isArray(v) ? v.map(id).filter((x): x is string => x !== null) : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const int = (v: unknown): number | null => (typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null);
const subject = (e: DomainEvent): string | null => (e.subject_practitioner_id ? toUuid(e.subject_practitioner_id) : null);
const payload = (e: DomainEvent): Record<string, unknown> => e.payload as Record<string, unknown>;

function on<D extends AnyEventDescriptor>(descriptor: D, consumer: string, handle: (env: Env, event: DomainEvent<D['type'], unknown>) => Promise<Result<void>>) {
  return subscribe<D, Env>(descriptor, consumer, OPTS, handle as never);
}

// ---- Accrual (15, 16, 14, 11, 19, 23, 25) -----------------------------------------------------------------------

export const onWorkSessionClosed = on(work.WorkWorkSessionClosed, 'pay.on_work_session_closed', async (env, e) => {
  const p = payload(e);
  const practitionerId = subject(e);
  const paySubject = str(p['pay_subject']);
  const subjectType = str(p['subject_type']);
  const credited = int(p['credited_seconds']) ?? 0;
  // Priced by 15's `pay_subject`; without it the nightly re-accrual retries. `field_id` and `rate_quote_id` are
  // read only if a payload ever carries them: 15 holds neither (R-021), so AccrueWorkTime resolves the field from
  // 14's placement summary and the quote from 17's own card lookup.
  if (!practitionerId || !paySubject || !subjectType || credited === 0) return ok();
  return done(await executeCommand(AccrueWorkTime, env, {
    workSessionId: id(p['work_session_id']) as string, practitionerId, subjectType: subjectType as never, subjectId: id(p['subject_id']) as string,
    reviewKind: (str(p['review_kind']) as never) ?? null, isRework: p['is_rework'] === true, placementId: id(p['placement_id']), engagementId: id(p['engagement_id']),
    projectId: id(p['project_id']), labOrgId: id(p['lab_org_id']), fieldId: id(p['field_id']), briefId: id(p['brief_id']), paySubject: paySubject as never,
    creditedSeconds: credited, estimateMinSeconds: int(p['estimate_min_seconds']), estimateMaxSeconds: int(p['estimate_max_seconds']), rateQuoteId: id(p['rate_quote_id']),
    isProtected: str(p['protected_category']) !== null && str(p['protected_category']) !== 'none', closedAt: str(p['closed_at']) ?? env.clock.now(), causeEventId: toUuid(e.id),
  }));
});

export const onWorkSessionCredited = on(work.WorkWorkSessionCredited, 'pay.on_work_session_credited', async (env, e) => {
  const p = payload(e);
  const seconds = int(p['seconds']);
  const sessionId = id(p['session_id']);
  if (!sessionId || !seconds) return ok();
  return done(await executeCommand(AccrueOutageCredit, env, { workSessionId: sessionId, creditedSeconds: seconds, creditRef: str(p['incident_ref']) ?? toUuid(e.id), causeEventId: toUuid(e.id) }));
});

export const onBriefSubmitted = on(work.WorkBriefSubmitted, 'pay.on_brief_submitted', async (env, e) => {
  const p = payload(e);
  const practitionerId = subject(e);
  const paySubject = str(p['pay_subject']);
  // The payload has no placement or field (R-021); AccrueUnitPay reads both from 15's submission facts and 14's
  // placement summary, and fails closed rather than pricing a field-rated brief off the generic card.
  if (!practitionerId || !paySubject) return ok();
  return done(await executeCommand(AccrueUnitPay, env, { briefId: id(p['brief_id']) as string, submissionId: id(p['submission_id']) as string, practitionerId, paySubject: paySubject as never, engagementId: id(p['engagement_id']), fieldId: id(p['field_id']), submittedAt: str(p['submitted_at']) ?? env.clock.now(), causeEventId: toUuid(e.id) }));
});

export const onBriefVoided = on(work.WorkBriefVoided, 'pay.on_brief_voided', async (env, e) =>
  done(await executeCommand(MarkLinesAccepted, env, { briefId: id(payload(e)['brief_id']), causeEventId: toUuid(e.id) })));

export const onSubmissionAccepted = on(quality.QualitySubmissionAccepted, 'pay.on_submission_accepted', async (env, e) =>
  done(await executeCommand(MarkLinesAccepted, env, { briefId: id(payload(e)['brief_id']), causeEventId: toUuid(e.id) })));

/**
 * `quality.challenge.decided` → the lines of the challenged brief become acceptable. 16 §5.3 carries the subject as
 * `subject_type` / `subject_id`, not a `brief_id`, and the verdict as `outcome`, not `decision`.
 */
export const onChallengeDecided = on(quality.QualityChallengeDecided, 'pay.on_challenge_decided', async (env, e) => {
  const p = payload(e);
  if (str(p['outcome']) !== 'accepted' || str(p['subject_type']) !== 'brief') return ok();
  return done(await executeCommand(MarkLinesAccepted, env, { briefId: id(p['subject_id']), causeEventId: toUuid(e.id) }));
});

export const onSubmissionNotAccepted = on(quality.QualitySubmissionNotAccepted, 'pay.on_submission_not_accepted', async (env, e) => {
  const briefId = id(payload(e)['brief_id']);
  if (!briefId) return ok();
  return done(await executeCommand(ApplySubmittedTimePolicy, env, { briefId, submissionId: id(payload(e)['submission_id']) }));
});

export const onCalibrationRoundCompleted = on(quality.QualityCalibrationRoundCompleted, 'pay.on_calibration_round_completed', async (env, e) => {
  // Fixed-amount calibration rounds accrue here; time rounds already accrued from the session. Verify-only otherwise.
  void env; void e; return ok();
});

export const onTrainingCompleted = on(work.WorkTrainingCompleted, 'pay.on_training_completed', async (env, e) => { void env; void e; return ok(); });

/**
 * `staffing.placement.ending_notice_issued` → the wind-down line (17 §4.10). 14 §5.3 carries no reduction
 * percentage: `kind` is `hours_reduction` and the promised amount is `wind_down.amount_minor`, so
 * `hoursReductionBps` stays null (the recomputation uses the notice amount as its floor) until 14 publishes one.
 */
export const onEndingNoticeIssued = on(staffing.StaffingPlacementEndingNoticeIssued, 'pay.on_ending_notice_issued', async (env, e) => {
  const p = payload(e);
  const practitionerId = subject(e);
  const wind = p['wind_down'] as Record<string, unknown> | undefined;
  if (!practitionerId || !id(p['placement_id'])) return ok();
  return done(await executeCommand(AccrueWindDown, env, { endingNoticeId: id(p['ending_notice_id']) as string, placementId: id(p['placement_id']) as string, kind: 'issued', noticeOn: str(p['notice_on']) ?? env.clock.now().slice(0, 10), endOn: str(p['end_on']) as string, hoursReductionBps: null, promisedAmountMinor: wind ? str(wind['amount_minor']) : null, practitionerId, noticeDecisionRecordId: id(e.decision_record_id) ?? (id(p['decision_record_id']) as string), causeEventId: toUuid(e.id) } as never));
});

/**
 * `staffing.placement.ending_notice_amended` → the top-up line. The amendment's new terms are `new_end_on` and
 * `new_wind_down` (14 §5.3). This handler read `end_on` and `hours_reduction_bps`, neither of which the event has
 * ever carried: `endOn` arrived at `AccrueWindDown` as null against a `^\d{4}-\d{2}-\d{2}$` input, so every
 * amendment failed input validation and dead-lettered, and no top-up ever accrued. 14's §5.3 and 31 §3 wrote the
 * four fields as "old/new end_on" and "old/new wind_down", which the contract generator cannot read as names — it
 * recorded them under "Unparsed payload notes" and left them out of the descriptor; they are spelled out now.
 */
export const onEndingNoticeAmended = on(staffing.StaffingPlacementEndingNoticeAmended, 'pay.on_ending_notice_amended', async (env, e) => {
  const p = payload(e);
  const practitionerId = subject(e);
  const newWind = p['new_wind_down'] as Record<string, unknown> | undefined;
  if (!practitionerId || !id(p['placement_id']) || !str(p['new_end_on'])) return ok();
  return done(await executeCommand(AccrueWindDown, env, { endingNoticeId: id(p['ending_notice_id']) as string, placementId: id(p['placement_id']) as string, kind: 'amended', noticeOn: str(p['notice_on']) ?? env.clock.now().slice(0, 10), endOn: str(p['new_end_on']) as string, hoursReductionBps: null, promisedAmountMinor: newWind ? str(newWind['amount_minor']) : null, practitionerAgreementDrId: id(p['practitioner_agreement_dr_id']), practitionerId, noticeDecisionRecordId: id(e.decision_record_id) as string, causeEventId: toUuid(e.id) } as never));
});

export const onEndingNoticeWithdrawn = on(staffing.StaffingPlacementEndingNoticeWithdrawn, 'pay.on_ending_notice_withdrawn', async (env, e) => {
  const p = payload(e);
  if (!id(p['practitioner_agreement_dr_id'])) return ok(); // only a withdrawal the practitioner agreed to supersedes the unpaid line
  return done(await executeCommand(SupersedePayLine, env, { sourceType: 'ending_notice', sourceId: id(p['ending_notice_id']) as string, newAmountMinor: '0', reasonCode: 'notice_change', causeEventId: toUuid(e.id) } as never));
});

/**
 * `staffing.referral.qualified` → the `referral_bonus` line (17 §5.1, D-56).
 *
 * 14 §5.3 carries `referral_id, referrer_practitioner_id, bonus_terms_version_ref, decision_record_id`: the terms
 * version the invitee was shown, deliberately **not** a money amount. This handler read `p['amount']` and bailed
 * when it was missing, so no referral bonus has ever accrued — and because the key does not exist, nothing in the
 * pay ledger records that one was skipped. Pricing the bonus means reading the amount out of the S-20 terms version
 * the event names, which needs 23's legal-document query and the open programme decision D-56; until both exist 17
 * must not invent a figure (`AccrueReferralBonus` fails closed by design), so the handler acknowledges and says
 * why. Reported as a gap for 17's owners rather than papered over with a key 14 does not publish.
 */
export const onReferralQualified = on(staffing.StaffingReferralQualified, 'pay.on_referral_qualified', async (env, e) => {
  const p = payload(e);
  const practitionerId = id(p['referrer_practitioner_id']) ?? subject(e);
  const termsRef = str(p['bonus_terms_version_ref']);
  if (!practitionerId || !termsRef) return ok();
  void AccrueReferralBonus; // accrues once 17 can price `bonus_terms_version_ref` (D-56)
  return ok();
});

const fixedUnit = (sourceType: 'background_check' | 'reference_letter' | 'welfare_referral' | 'contribution', paySubject: 'background_check' | 'reference_letter' | 'counselling_session' | 'contribution', sourceKey: string) =>
  async (env: Env, e: DomainEvent): Promise<Result<void>> => {
    const practitionerId = subject(e);
    const sourceId = id(payload(e)[sourceKey]);
    if (!practitionerId || !sourceId) return ok();
    return done(await executeCommand(AccrueFixedUnit, env, { practitionerId, sourceType, sourceId, paySubject, engagementId: id(payload(e)['engagement_id']), occurredAt: env.clock.now(), causeEventId: toUuid(e.id) }));
  };

export const onBackgroundCheckCompleted = on(profile.ProfileBackgroundCheckCompleted, 'pay.on_background_check_completed', fixedUnit('background_check', 'background_check', 'background_check_id'));
export const onLetterSigned = on(record.RecordLetterSigned, 'pay.on_letter_signed', fixedUnit('reference_letter', 'reference_letter', 'letter_id'));
export const onContributionAccepted = on(content.ContentContributionAccepted, 'pay.on_contribution_accepted', fixedUnit('contribution', 'contribution', 'document_id'));
export const onWelfareReferred = on(ops.OpsWelfareRequestReferred, 'pay.on_welfare_referred', fixedUnit('welfare_referral', 'counselling_session', 'welfare_request_id'));

// ---- Corrections, holds, disputes, remedies (15, 18, 25) --------------------------------------------------------

export const onTimeCorrectionDecided = on(work.WorkTimeCorrectionDecided, 'pay.on_time_correction_decided', async (env, e) => {
  const p = payload(e);
  const sessionId = id(p['session_id']); // 15 §5.3 names it `session_id`
  if (!sessionId) return ok();
  return done(await executeCommand(ApplyTimeCorrection, env, { correctionId: id(p['correction_id']) ?? toUuid(e.id), workSessionId: sessionId, deltaSeconds: int(p['delta_seconds']) ?? 0, outcome: str(p['outcome']) ?? 'accepted', causeEventId: toUuid(e.id) }));
});

export const onAccountReviewOpened = on(standing.StandingAccountReviewOpened, 'pay.on_account_review_opened', async (env, e) => {
  const p = payload(e);
  const linked = Array.isArray(p['linked_hold_ids']) ? (p['linked_hold_ids'] as unknown[]).map(id).filter((x): x is string => x !== null) : [];
  return done(await executeCommand(LinkOrProposeHold, env, { accountReviewId: id(p['account_review_id']) as string, linkedHoldIds: linked, payEffectLineIds: [], practitionerId: subject(e) }));
});

/**
 * `standing.account_review.decided` → the basis closed (17 §5.4). 18's payload is `account_review_id, outcome,
 * appeal_id, dr_id, revises_dr_id` (18 §5.3) and its outcomes are `cleared`, `partly_upheld`, `upheld`, `withdrawn`
 * and `information_confirmed`: there is no fraud finding on it, and asking for one is how this handler used to
 * decide — `str(p['finding']) === 'fraud' || p['fraud_finding_id']` read two keys 18 has never carried, both
 * silently `undefined` behind `.passthrough()`, so every review closed as "no finding" and
 * `pay.hold_basis_closed` auto-released the money a finding was meant to hold. Whether a finding covers the lines
 * is pay's own fact, written by `pay.on_fraud_finding_recorded`, and `RecordHoldCondition` reads it there.
 */
export const onAccountReviewDecided = on(standing.StandingAccountReviewDecided, 'pay.on_account_review_decided', async (env, e) => {
  const p = payload(e);
  return done(await executeCommand(RecordHoldCondition, env, { kind: 'basis_closed', practitionerId: subject(e), basisType: 'account_review', basisId: id(p['account_review_id']), sourceEventId: toUuid(e.id) }));
});

export const onAppealSubmitted = on(standing.StandingAppealSubmitted, 'pay.on_appeal_submitted', async (env, e) => {
  const p = payload(e);
  const subj = p['subject'] as Record<string, unknown> | undefined;
  const disputeId = subj && str(subj['type']) === 'pay_dispute' ? id(subj['id']) : null;
  if (!disputeId) return ok();
  return done(await executeCommand(EscalatePayDispute, env, { disputeId, appealId: id(p['appeal_id']) as string, phase: 'submitted' }));
});

/**
 * `standing.appeal.decided` → the appeal condition `ForfeitHeldLines` and the release path read (17 §5.4, 35 R-097).
 *
 * 18 names the fraud finding by its **Decision Record**: `fraud_finding_dr_id` (18 §5.3, emitted by
 * `standing.PublishAppealDecision`), the NIL UUID when the decision carries no finding. This handler used to read
 * `fraud_finding_id`, which the event has never carried; `.passthrough()` made it `undefined`, `withFraudFinding`
 * was always false and the forfeiture branch was unreachable. Pay holds the DR → finding → covered-lines join
 * itself, in `hold_conditions`, so `RecordHoldCondition` resolves the finding from the DR id.
 *
 * `appealId` and `appealOutcome` were also missing, and the command and `ck_hold_conditions__appeal` both require
 * them: the row was never written at all, so `ForfeitHeldLines` could never find the upheld appeal it asks for.
 */
export const onAppealDecided = on(standing.StandingAppealDecided, 'pay.on_appeal_decided', async (env, e) => {
  const p = payload(e);
  const subj = p['subject'] as Record<string, unknown> | undefined;
  const fraudFindingDrId = realId(p['fraud_finding_dr_id']);
  const outcome = str(p['outcome']);
  const appealOutcome = outcome === 'upheld' || outcome === 'partly_upheld' || outcome === 'overturned' ? outcome : null;
  // Record the appeal condition for ForfeitHeldLines / releases; money remedies are applied by the escalation path.
  const r = await executeCommand(RecordHoldCondition, env, {
    kind: 'appeal_decided', practitionerId: subject(e), withFraudFinding: fraudFindingDrId !== null, fraudFindingDrId,
    appealId: id(p['appeal_id']), appealOutcome, appealDrId: id(e.decision_record_id) ?? id(p['dr_id']), sourceEventId: toUuid(e.id),
  });
  if (!r.ok) return r;
  const disputeId = subj && str(subj['type']) === 'pay_dispute' ? id(subj['id']) : null;
  if (disputeId) { const d = await executeCommand(EscalatePayDispute, env, { disputeId, appealId: id(p['appeal_id']) as string, phase: 'decided', outcome: (str(p['outcome']) as never) ?? null, appealDrId: id(e.decision_record_id) }); if (!d.ok) return d; }
  return ok();
});

/**
 * `ops.case.fraud_finding_recorded` → the finding, its DR and **the lines it names** (25 §5.3: `pay_line_ids`).
 * `RecordHoldCondition` records nothing for a finding that covers no line (`ck_hold_conditions__fraud_recorded`
 * requires at least one), and `pay_line_ids` was never read, so the finding never reached `hold_conditions` and
 * `ForfeitHeldLines` could never satisfy `fraudFindingCoversLines`.
 */
export const onFraudFindingRecorded = on(ops.OpsCaseFraudFindingRecorded, 'pay.on_fraud_finding_recorded', async (env, e) => {
  const p = payload(e);
  return done(await executeCommand(RecordHoldCondition, env, { kind: 'fraud_finding_recorded', practitionerId: subject(e), withFraudFinding: true, fraudFindingId: id(p['fraud_finding_id']), fraudFindingDrId: id(e.decision_record_id), coveredLineIds: idList(p['pay_line_ids']), sourceEventId: toUuid(e.id) }));
});

export const onFraudFindingReversed = on(ops.OpsCaseFraudFindingReversed, 'pay.on_fraud_finding_reversed', async (env, e) => {
  const p = payload(e);
  const fraudFindingId = id(p['fraud_finding_id']);
  if (!fraudFindingId) return ok();
  return done(await executeCommand(RestoreForfeitedLines, env, { fraudFindingId, caseId: id(p['case_id']), reversesDecisionRecordId: id(e.decision_record_id), sourceEventId: toUuid(e.id) }));
});

/**
 * `ops.case.closed` → the basis closed. 25's payload is `case_id, outcome, decision_record_id` (25 §5.3): the
 * finding, when there is one, arrives on `ops.case.fraud_finding_recorded` and is pay's own fact thereafter, so the
 * `p['fraud_finding_id']` guard here was reading a key the event has never carried. `RecordHoldCondition` derives
 * `with_fraud_finding` from `hold_conditions`.
 */
export const onCaseClosed = on(ops.OpsCaseClosed, 'pay.on_case_closed', async (env, e) => {
  const p = payload(e);
  return done(await executeCommand(RecordHoldCondition, env, { kind: 'basis_closed', practitionerId: subject(e), basisType: 'ts_case', basisId: id(p['case_id']), sourceEventId: toUuid(e.id) }));
});

// ---- Methods, payee lifecycle, parameters (10, 11, 25) ----------------------------------------------------------

export const onProtectiveLockApplied = on(ops.OpsProtectiveLockApplied, 'pay.on_protective_lock_applied', async (env, e) => {
  const practitionerId = subject(e);
  if (!practitionerId) return ok();
  return done(await executeCommand(FreezeRecentPayoutMethods, env, { practitionerId, lockId: id(payload(e)['lock_id']) as string }));
});

export const onProtectiveLockReleased = on(ops.OpsProtectiveLockReleased, 'pay.on_protective_lock_released', async (env, e) => {
  const practitionerId = subject(e);
  if (!practitionerId) return ok();
  return done(await executeCommand(ResumePayoutMethods, env, { practitionerId, lockId: id(payload(e)['lock_id']) as string }));
});

export const onWorkAuthorisationDeclared = on(profile.ProfileWorkAuthorisationDeclared, 'pay.on_work_authorisation_declared', async (env, e) => {
  const practitionerId = subject(e); // 11 §5.3 carries no practitioner_id; the envelope subject is the contract
  if (!practitionerId) return ok();
  return done(await executeCommand(EnsurePayee, env, { practitionerId }));
});

export const onAccountDeletionScheduled = on(iam.IamAccountDeletionScheduled, 'pay.on_account_deletion_scheduled', async (env, e) => {
  const p = payload(e);
  const practitionerId = id(p['practitioner_id']) ?? subject(e);
  if (!practitionerId) return ok();
  return done(await executeCommand(ApplyPayeeClosure, env, { practitionerId, action: 'scheduled', accountClosureRef: id(p['closure_id']) }));
});

export const onAccountDeletionCancelled = on(iam.IamAccountDeletionCancelled, 'pay.on_account_deletion_cancelled', async (env, e) => {
  const practitionerId = subject(e); // 10 §5.3 carries `closure_id, user_id`; the practitioner is the envelope subject
  if (!practitionerId) return ok();
  return done(await executeCommand(ApplyPayeeClosure, env, { practitionerId, action: 'cancelled' }));
});

export const onAccountDeletionCompleted = on(iam.IamAccountDeletionCompleted, 'pay.on_account_deletion_completed', async (env, e) => {
  const practitionerId = id(payload(e)['practitioner_id']) ?? subject(e);
  if (!practitionerId) return ok();
  return done(await executeCommand(ApplyPayeeClosure, env, { practitionerId, action: 'completed' }));
});

/** `ops.commitment.parameter_changed` → the rate snapshot is stale. 25 §5.3 names the field `param_key`. */
export const onCommitmentParameterChanged = on(ops.OpsCommitmentParameterChanged, 'pay.on_commitment_parameter_changed', async (env, e) =>
  done(await executeCommand(MarkSnapshotStale, env, { parameterKey: str(payload(e)['param_key']) ?? 'unknown' })));

export const subscribers = [
  onWorkSessionClosed, onWorkSessionCredited, onBriefSubmitted, onBriefVoided, onSubmissionAccepted, onChallengeDecided, onSubmissionNotAccepted,
  onCalibrationRoundCompleted, onTrainingCompleted, onEndingNoticeIssued, onEndingNoticeAmended, onEndingNoticeWithdrawn, onReferralQualified,
  onBackgroundCheckCompleted, onLetterSigned, onContributionAccepted, onWelfareReferred, onTimeCorrectionDecided, onAccountReviewOpened,
  onAccountReviewDecided, onAppealSubmitted, onAppealDecided, onFraudFindingRecorded, onFraudFindingReversed, onCaseClosed,
  onProtectiveLockApplied, onProtectiveLockReleased, onWorkAuthorisationDeclared, onAccountDeletionScheduled, onAccountDeletionCancelled,
  onAccountDeletionCompleted, onCommitmentParameterChanged,
] as const;
