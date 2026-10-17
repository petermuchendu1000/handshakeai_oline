/**
 * Events module 25 consumes (25 §5.4). `platform.deliver_event` runs each handler in its own transaction as
 * `systemActor(<consumer>)` with the consumer receipt as the first statement, so a redelivery is a no-op (PLT-3).
 * Handlers parse the envelope and call 25's commands; they never write SQL. A rule or an event raises a signal
 * only (AP4): no consumer restricts, locks, dismisses or finds fraud. 25 subscribes to no producer event for A-01
 * tiles (A-01 reads the owners' queries, 35 R-035).
 */
import { CommsMessageSent } from '@pantheons/contracts/comms';
import { ContentCopyGateChanged } from '@pantheons/contracts/content';
import { IamBreakGlassInvoked, IamMfaFactorRemoved, IamStaffAccessExpired, IamStaffAccessGranted, IamStaffAccessRevoked, IamUnrecognisedSignInReported, IamAccountDeletionCompleted } from '@pantheons/contracts/iam';
import { LedgerMetricComputationCompleted } from '@pantheons/contracts/ledger';
import { PayPayoutMethodChanged } from '@pantheons/contracts/pay';
import { ProfileCredentialDisciplineFlagFound, ProfileCredentialDuplicateDetected, ProfileCredentialForgerySuspected, ProfileIdentityVerificationFailed, ProfileIdentityVerificationReferred } from '@pantheons/contracts/profile';
import { PlatformSlaClockAtRisk, PlatformSlaClockBreached, PlatformSlaClockBreachExplained, PlatformSlaClockPaused, PlatformSlaClockResumed, PlatformSlaClockStarted, PlatformSlaClockStopped } from '@pantheons/contracts/platform';
import { QualityInvestigationFindingRecorded } from '@pantheons/contracts/quality';
import { StaffingOfferParityFlagged } from '@pantheons/contracts/staffing';
import { StandingAccountReviewOpened, StandingAppealDecided, StandingAppealEscalated, StandingAppealSubmitted, StandingAppealWithdrawn, StandingRestrictionImposed, StandingRestrictionLifted } from '@pantheons/contracts/standing';
import { WorkProblemReportSubmitted, WorkTimeCorrectionDecided, WorkWorkSessionClosed } from '@pantheons/contracts/work';
import { executeCommand, ok, subscribe, toUuid, type AnyCommandDefinition, type CommandEnvironment, type DomainEvent, type Result } from '@pantheons/kernel';
import { ApplyAppealDecided, ApplyAppealSubmitted, ApplyRestrictionLifted, CorrectExposure, EvaluatePayoutDestination, OpenCaseFromAuthenticityFinding, OpenWelfareFromProblemReport, RecomputeTwoPersonCommitments, RecordMetricComputed, RecordModuleSignal, SyncCaseStage, UpsertCommitmentClaim } from './commands/consumers';
import { EraseOnAccountDeletion } from './commands/jobs';
import { ApplyClockEventToQueue } from './commands/queues';
import { RecordLockNotified } from './commands/locks';
import { RecordExposure } from './commands/protected';

const OPTS = { version: 1, ordered: false, maxAttempts: 10 } as const;
const done: Result<void> = ok(undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined);
/** A nullable payload id reaches a consumer as this when the producer has nothing to name; it is not a value. */
const NIL_UUID = '00000000-0000-0000-0000-000000000000';

function run(def: AnyCommandDefinition, env: CommandEnvironment, input: unknown): Promise<Result<void>> {
  return executeCommand(def, env, input).then((r) => (r.ok ? done : r)) as Promise<Result<void>>;
}

/** Signal-raising consumers from 11, 10, 14 (25 §5.4). Each maps its event to a signal through RecordModuleSignal. */
export const onForgerySuspected = subscribe<typeof ProfileCredentialForgerySuspected, CommandEnvironment>(ProfileCredentialForgerySuspected, 'ops.on_forgery_suspected', OPTS, (env, e) =>
  run(RecordModuleSignal as unknown as AnyCommandDefinition, env, { sourceEventId: e.id, sourceEventType: e.type, subjectPractitionerId: e.subject_practitioner_id ?? toUuid(String(e.payload.credential_id)), signalType: 'credential_forgery', severity: 'high', sourceRef: String(e.payload.credential_id) }),
);

export const onIdvFailed = subscribe<typeof ProfileIdentityVerificationFailed, CommandEnvironment>(ProfileIdentityVerificationFailed, 'ops.on_idv_failed', OPTS, (env, e) => {
  // Only a duplicate or mismatch, not an ordinary failure (25 §5.4).
  const code = str(e.payload.failure_code) ?? '';
  if (!/duplicate|mismatch/i.test(code)) return Promise.resolve(done);
  return e.subject_practitioner_id ? run(RecordModuleSignal as unknown as AnyCommandDefinition, env, { sourceEventId: e.id, sourceEventType: e.type, subjectPractitionerId: e.subject_practitioner_id, signalType: 'identity_mismatch', severity: 'medium' }) : Promise.resolve(done);
});

export const onIdvReferred = subscribe<typeof ProfileIdentityVerificationReferred, CommandEnvironment>(ProfileIdentityVerificationReferred, 'ops.on_idv_referred', OPTS, (env, e) =>
  e.subject_practitioner_id ? run(RecordModuleSignal as unknown as AnyCommandDefinition, env, { sourceEventId: e.id, sourceEventType: e.type, subjectPractitionerId: e.subject_practitioner_id, signalType: 'identity_mismatch', severity: 'low' }) : Promise.resolve(done),
);

export const onDisciplineFlag = subscribe<typeof ProfileCredentialDisciplineFlagFound, CommandEnvironment>(ProfileCredentialDisciplineFlagFound, 'ops.on_discipline_flag', OPTS, (env, e) =>
  e.subject_practitioner_id ? run(RecordModuleSignal as unknown as AnyCommandDefinition, env, { sourceEventId: e.id, sourceEventType: e.type, subjectPractitionerId: e.subject_practitioner_id, signalType: 'other_report', severity: 'medium', sourceRef: String(e.payload.credential_id) }) : Promise.resolve(done),
);

export const onDuplicateCredential = subscribe<typeof ProfileCredentialDuplicateDetected, CommandEnvironment>(ProfileCredentialDuplicateDetected, 'ops.on_duplicate_credential', OPTS, (env, e) =>
  e.subject_practitioner_id ? run(RecordModuleSignal as unknown as AnyCommandDefinition, env, { sourceEventId: e.id, sourceEventType: e.type, subjectPractitionerId: e.subject_practitioner_id, signalType: 'identity_mismatch', severity: 'medium', sourceRef: String(e.payload.credential_id) }) : Promise.resolve(done),
);

export const onUnrecognisedSignIn = subscribe<typeof IamUnrecognisedSignInReported, CommandEnvironment>(IamUnrecognisedSignInReported, 'ops.on_unrecognised_sign_in', OPTS, (env, e) =>
  e.subject_practitioner_id ? run(RecordModuleSignal as unknown as AnyCommandDefinition, env, { sourceEventId: e.id, sourceEventType: e.type, subjectPractitionerId: e.subject_practitioner_id, signalType: 'takeover_suspected', severity: 'high' }) : Promise.resolve(done),
);

export const onMfaRemoved = subscribe<typeof IamMfaFactorRemoved, CommandEnvironment>(IamMfaFactorRemoved, 'ops.on_mfa_removed', OPTS, (env, e) => {
  // Only when the removal follows a sign-in from a new region (rule params); conservatively a low signal here.
  if (e.payload.reason !== 'user') return Promise.resolve(done);
  return e.subject_practitioner_id ? run(RecordModuleSignal as unknown as AnyCommandDefinition, env, { sourceEventId: e.id, sourceEventType: e.type, subjectPractitionerId: e.subject_practitioner_id, signalType: 'takeover_suspected', severity: 'low' }) : Promise.resolve(done);
});

export const onOfferParityFlagged = subscribe<typeof StaffingOfferParityFlagged, CommandEnvironment>(StaffingOfferParityFlagged, 'ops.on_offer_parity_flagged', OPTS, (env, e) =>
  // A governance signal with no one subject: recorded against the nil subject, tenant-less.
  run(RecordModuleSignal as unknown as AnyCommandDefinition, env, { sourceEventId: e.id, sourceEventType: e.type, subjectPractitionerId: '00000000-0000-0000-0000-000000000000', signalType: 'other_report', severity: 'low', sourceRef: String(e.payload.panel_id) }),
);

export const onPayoutMethodChanged = subscribe<typeof PayPayoutMethodChanged, CommandEnvironment>(PayPayoutMethodChanged, 'ops.on_payout_method_changed', OPTS, (env, e) =>
  e.subject_practitioner_id ? run(EvaluatePayoutDestination as unknown as AnyCommandDefinition, env, { sourceEventId: e.id, payoutMethodId: String(e.payload.payout_method_id), subjectPractitionerId: e.subject_practitioner_id }) : Promise.resolve(done),
);

export const onAuthenticityFinding = subscribe<typeof QualityInvestigationFindingRecorded, CommandEnvironment>(QualityInvestigationFindingRecorded, 'ops.on_authenticity_finding', OPTS, (env, e) => {
  if (e.payload.outcome !== 'restriction_proposed') return Promise.resolve(done);
  return run(OpenCaseFromAuthenticityFinding as unknown as AnyCommandDefinition, env, { sourceEventId: e.id, investigationId: String(e.payload.investigation_id), subjectPractitionerId: String(e.payload.subject_practitioner_id), evidenceItemIds: (e.payload.evidence_item_ids as string[] | undefined) ?? [], ...(e.decision_record_id ? { decisionRecordId: e.decision_record_id } : {}) });
});

export const onProblemReport = subscribe<typeof WorkProblemReportSubmitted, CommandEnvironment>(WorkProblemReportSubmitted, 'ops.on_problem_report', OPTS, (env, e) => {
  if (e.payload.category !== 'harmful_content') return Promise.resolve(done);
  if (!e.subject_practitioner_id) return Promise.resolve(done);
  return run(OpenWelfareFromProblemReport as unknown as AnyCommandDefinition, env, { problemReportId: String(e.payload.report_id), practitionerId: e.subject_practitioner_id, ...(str(e.payload.brief_id) ? { briefId: String(e.payload.brief_id) } : {}), ...(e.tenant_id ? { labOrgId: e.tenant_id } : {}) });
});

/**
 * `work.work_session.closed` with a protected category → an exposure entry (C19, 25 §4.6).
 * `lab_org_id` is nullable (15 §5.3: a qualification, training or calibration session belongs to no lab) and
 * `ops.RecordExposure` requires `labOrgId: uuid`, so `String(e.payload.lab_org_id)` handed it the string `"null"`
 * and the delivery failed input validation ten times into the dead letter. There is nothing to attribute the
 * exposure to without a lab org: the consumer acknowledges and writes nothing. Reported for 25's owners — if
 * non-lab protected sessions must be counted, `labOrgId` has to become nullable in the command and the table.
 *
 * `engagement_id` is the same shape and is guarded the same way: 15 declares it nullable (a lab-org review session
 * can carry no engagement), `RecordExposure` requires `engagementId: uuid`, and `String(null)` would again hand it
 * `"null"`. Same answer, same reason to report it rather than invent an engagement.
 */
export const onWorkSessionClosed = subscribe<typeof WorkWorkSessionClosed, CommandEnvironment>(WorkWorkSessionClosed, 'ops.on_work_session_closed', OPTS, (env, e) => {
  const categories = (e.payload.protected_category as string[] | string | null) ?? null;
  const keys = Array.isArray(categories) ? categories : typeof categories === 'string' ? [categories] : [];
  const labOrgId = e.tenant_id ?? str(e.payload.lab_org_id);
  const engagementId = str(e.payload.engagement_id);
  if (keys.length === 0 || !e.subject_practitioner_id || labOrgId === undefined || engagementId === undefined) return Promise.resolve(done);
  return run(RecordExposure as unknown as AnyCommandDefinition, env, { workSessionId: String(e.payload.work_session_id), practitionerId: e.subject_practitioner_id, engagementId, labOrgId, ...(str(e.payload.brief_id) ? { briefId: String(e.payload.brief_id) } : {}), categoryKeys: keys, focusedSeconds: Number(e.payload.focused_seconds ?? 0), startedAt: str(e.payload.closed_at) ?? e.occurred_at, correction: false });
});

export const onTimeCorrection = subscribe<typeof WorkTimeCorrectionDecided, CommandEnvironment>(WorkTimeCorrectionDecided, 'ops.on_time_correction', OPTS, (env, e) =>
  run(CorrectExposure as unknown as AnyCommandDefinition, env, { workSessionId: String(e.payload.session_id), deltaSeconds: Number(e.payload.delta_seconds ?? 0), outcome: String(e.payload.outcome) }),
);

/** Appeal and restriction outcomes flowing back into the case (25 §4.4). */
export const onAppealSubmitted = subscribe<typeof StandingAppealSubmitted, CommandEnvironment>(StandingAppealSubmitted, 'ops.on_appeal_submitted', OPTS, (env, e) =>
  str(e.payload.original_dr_id) ? run(ApplyAppealSubmitted as unknown as AnyCommandDefinition, env, { originalDrId: String(e.payload.original_dr_id), appealId: String(e.payload.appeal_id) }) : Promise.resolve(done),
);

/**
 * `standing.appeal.decided` → the case follows the review (25 §4.1). `fraud_finding_dr_id` is nullable in the
 * contract and 18's producer emits the **NIL UUID** when the decision carries no fraud finding, so
 * `Boolean(e.payload.fraud_finding_dr_id)` was true for every appeal: on a `partly_upheld` outcome
 * `ApplyAppealDecided` reversed every approved fraud finding on the case — a consequential, DR-recording reversal
 * that restores held pay — whether or not the decision cited one. A nullable id is tested against the NIL UUID,
 * never for truthiness.
 */
export const onAppealDecided = subscribe<typeof StandingAppealDecided, CommandEnvironment>(StandingAppealDecided, 'ops.on_appeal_decided', OPTS, (env, e) => {
  const fraudFindingDrId = str(e.payload.fraud_finding_dr_id);
  const citesFraudFinding = fraudFindingDrId !== undefined && fraudFindingDrId !== NIL_UUID;
  return str(e.payload.original_dr_id)
    ? run(ApplyAppealDecided as unknown as AnyCommandDefinition, env, { originalDrId: String(e.payload.original_dr_id), appealDrId: String(e.payload.dr_id), outcome: String(e.payload.outcome), fraudReasonRemoved: citesFraudFinding })
    : Promise.resolve(done);
});

export const onRestrictionLifted = subscribe<typeof StandingRestrictionLifted, CommandEnvironment>(StandingRestrictionLifted, 'ops.on_restriction_lifted', OPTS, (env, e) =>
  run(ApplyRestrictionLifted as unknown as AnyCommandDefinition, env, { restrictionId: String(e.payload.restriction_id), reason: String(e.payload.reason) }),
);

/** Stage sync for events that link to a case (declarative filter: only when a case links, 35 R-135). */
export const onAccountReviewOpened = subscribe<typeof StandingAccountReviewOpened, CommandEnvironment>(StandingAccountReviewOpened, 'ops.on_account_review_opened', OPTS, (env, e) =>
  run(SyncCaseStage as unknown as AnyCommandDefinition, env, { eventType: e.type, accountReviewId: String(e.payload.account_review_id) }),
);
export const onRestrictionImposed = subscribe<typeof StandingRestrictionImposed, CommandEnvironment>(StandingRestrictionImposed, 'ops.on_restriction_imposed', OPTS, (env, e) =>
  run(SyncCaseStage as unknown as AnyCommandDefinition, env, { eventType: e.type, accountReviewId: String(e.payload.account_review_id) }),
);
export const onAppealEscalated = subscribe<typeof StandingAppealEscalated, CommandEnvironment>(StandingAppealEscalated, 'ops.on_appeal_escalated', OPTS, () => Promise.resolve(done));
export const onAppealWithdrawn = subscribe<typeof StandingAppealWithdrawn, CommandEnvironment>(StandingAppealWithdrawn, 'ops.on_appeal_withdrawn', OPTS, () => Promise.resolve(done));

/** Lock notify clock stops when 22 reports the lock message sent (35 R-043). */
export const onMessageSent = subscribe<typeof CommsMessageSent, CommandEnvironment>(CommsMessageSent, 'ops.on_message_sent', OPTS, (env, e) => {
  if (e.payload.type_key !== 'ops.protective_lock_applied') return Promise.resolve(done);
  const lockId = str(e.payload.subject_id);
  return lockId ? run(RecordLockNotified as unknown as AnyCommandDefinition, env, { lockId, messageId: String(e.payload.message_id) }) : Promise.resolve(done);
});

/** Register consumers: copy gates, metric computations, staff access changes. */
export const onCopyGateChanged = subscribe<typeof ContentCopyGateChanged, CommandEnvironment>(ContentCopyGateChanged, 'ops.on_copy_gate_changed', OPTS, (env, e) =>
  run(UpsertCommitmentClaim as unknown as AnyCommandDefinition, env, { commitment: String(e.payload.commitment_id), copyGateKey: String(e.payload.gate_key), pageIds: [], isLiveVariant: e.payload.variant === 'live', observedAt: e.occurred_at }),
);
/**
 * `ledger.metric_computation.completed` → the A-27 breach-rate alert, which cannot fire yet: `breach_rate_bps` is
 * read here and 20 publishes no figure, so `RecordMetricComputed` returns on its first line every time (25 §11
 * Q-25-18, 20 §11 Q-20.14). `metric_key` and `computation_id` describe the RUN, not a metric — the emitter sends
 * `run:<kind>` and the first entry's id, with the per-metric list in `computations` — so neither is a metric this
 * could threshold on either. Left subscribed so the alert works the day that figure lands.
 */
export const onMetricComputed = subscribe<typeof LedgerMetricComputationCompleted, CommandEnvironment>(LedgerMetricComputationCompleted, 'ops.on_metric_computed', OPTS, (env, e) =>
  run(RecordMetricComputed as unknown as AnyCommandDefinition, env, { metricKey: String(e.payload.metric_key), computationId: String(e.payload.computation_id), ...(typeof e.payload.breach_rate_bps === 'number' ? { breachRateBps: e.payload.breach_rate_bps } : {}) }),
);
const onStaffAccess = (desc: typeof IamStaffAccessGranted, consumer: string) =>
  subscribe<typeof IamStaffAccessGranted, CommandEnvironment>(desc, consumer, OPTS, (env, e) => run(RecomputeTwoPersonCommitments as unknown as AnyCommandDefinition, env, { cause: `${e.type}:${e.payload.grant_id}` }));
export const onStaffAccessGranted = onStaffAccess(IamStaffAccessGranted, 'ops.on_staff_access_granted');
export const onStaffAccessRevoked = onStaffAccess(IamStaffAccessRevoked as never, 'ops.on_staff_access_revoked');
export const onStaffAccessExpired = onStaffAccess(IamStaffAccessExpired as never, 'ops.on_staff_access_expired');

/** Break-glass review queue item (A-29 post-hoc review); the clock event projection carries it. */
export const onBreakGlass = subscribe<typeof IamBreakGlassInvoked, CommandEnvironment>(IamBreakGlassInvoked, 'ops.on_break_glass', OPTS, (env, e) =>
  str(e.payload.clock_id)
    ? run(ApplyClockEventToQueue as unknown as AnyCommandDefinition, env, { eventId: e.id, kind: 'started', clockId: String(e.payload.clock_id), clockCode: 'SLA-BREACH-AUTHORITY', subjectType: 'break_glass', subjectId: String(e.payload.grant_id), dueAt: e.occurred_at, occurredAt: e.occurred_at })
    : Promise.resolve(done),
);

/**
 * 26's own clock events → the A-01 queue projection (not producer domain events, 35 R-035).
 *
 * Every one of the seven payloads names the subject the same way: `subject_type` and `subject_id`, built for all
 * of them by one helper, `platform._emit_clock_event`. There is no `subject` object and never was.
 *
 * 26 §5.3 and 31 §3 used to write the word "subject" in the payload cell of five of the seven rows, meaning the
 * pair in prose — and the contract generator read it as a FIELD, so the descriptors required a `subject` key the
 * producer does not emit. Zod treats `z.unknown()` as non-optional inside an object, so `.at_risk`, `.breached`,
 * `.paused`, `.resumed` and `.stopped` were ALL rejected at delivery with `PLATFORM.EVENT_PAYLOAD_INVALID`, and
 * this consumer never ran for any of them: the A-01 queue had a clock's start and nothing else, and
 * `platform.sla_clock.breached` reached none of the eight modules 31 §3 lists as its consumers. Both documents
 * now name the pair, and the regenerated descriptors accept what the helper emits.
 *
 * The old fallback to a nested `subject` is gone with them: no descriptor declares that key, so check 11 reports
 * reading it as a silent `undefined` the owner never promised — which is exactly what it was.
 */
function clockEvent(kind: string) {
  return (env: CommandEnvironment, e: DomainEvent): Promise<Result<void>> => {
    const p = e.payload as Record<string, unknown>;
    const subjectType = str(p.subject_type);
    const subjectId = str(p.subject_id);
    return run(ApplyClockEventToQueue as unknown as AnyCommandDefinition, env, {
      eventId: e.id, kind, clockId: String(p.clock_id), clockCode: String(p.clock_code ?? ''), subjectType: subjectType ?? 'subject', ...(subjectId ? { subjectId } : {}),
      ...(e.subject_practitioner_id ? { subjectPractitionerId: e.subject_practitioner_id } : {}), ...(e.tenant_id ? { labOrgId: e.tenant_id } : {}), ...(str(p.due_at) ? { dueAt: String(p.due_at) } : {}),
      occurredAt: e.occurred_at, ...(str(p.breached_at) ? { breachedAt: String(p.breached_at) } : {}), commitmentIds: (p.commitment_ids as string[] | undefined) ?? [],
    });
  };
}
export const onClockStarted = subscribe<typeof PlatformSlaClockStarted, CommandEnvironment>(PlatformSlaClockStarted, 'ops.on_sla_clock_event', OPTS, clockEvent('started'));
export const onClockAtRisk = subscribe<typeof PlatformSlaClockAtRisk, CommandEnvironment>(PlatformSlaClockAtRisk, 'ops.on_sla_clock_at_risk', OPTS, clockEvent('at_risk'));
export const onClockBreached = subscribe<typeof PlatformSlaClockBreached, CommandEnvironment>(PlatformSlaClockBreached, 'ops.on_sla_clock_breached', OPTS, clockEvent('breached'));
export const onClockPaused = subscribe<typeof PlatformSlaClockPaused, CommandEnvironment>(PlatformSlaClockPaused, 'ops.on_sla_clock_paused', OPTS, clockEvent('paused'));
export const onClockResumed = subscribe<typeof PlatformSlaClockResumed, CommandEnvironment>(PlatformSlaClockResumed, 'ops.on_sla_clock_resumed', OPTS, clockEvent('resumed'));
export const onClockStopped = subscribe<typeof PlatformSlaClockStopped, CommandEnvironment>(PlatformSlaClockStopped, 'ops.on_sla_clock_stopped', OPTS, clockEvent('stopped'));
export const onClockBreachExplained = subscribe<typeof PlatformSlaClockBreachExplained, CommandEnvironment>(PlatformSlaClockBreachExplained, 'ops.on_sla_clock_breach_explained', OPTS, clockEvent('breach_explained'));

/**
 * Registered eraser (35 R-123, R-124): welfare, consent and exposure erased; case records kept under `ts_case`.
 * `practitioner_id` is null for a closure with no practitioner record (10 §5.3: lab members and staff close
 * accounts too). Everything 25 holds here is keyed on a practitioner, so there is nothing to erase and no
 * receipt of its own to write: the consumer acknowledges and writes nothing.
 */
export const onAccountDeleted = subscribe<typeof IamAccountDeletionCompleted, CommandEnvironment>(IamAccountDeletionCompleted, 'ops.on_account_deleted', OPTS, (env, e) => {
  const practitionerId = str(e.payload.practitioner_id);
  if (practitionerId === undefined) return Promise.resolve(done);
  return run(EraseOnAccountDeletion as unknown as AnyCommandDefinition, env, { practitionerId: toUuid(practitionerId), closureId: String(e.payload.closure_id) });
});

export const subscribers = [
  onForgerySuspected, onIdvFailed, onIdvReferred, onDisciplineFlag, onDuplicateCredential, onUnrecognisedSignIn, onMfaRemoved, onOfferParityFlagged, onPayoutMethodChanged,
  onAuthenticityFinding, onProblemReport, onWorkSessionClosed, onTimeCorrection,
  onAppealSubmitted, onAppealDecided, onRestrictionLifted, onAccountReviewOpened, onRestrictionImposed, onAppealEscalated, onAppealWithdrawn,
  onMessageSent, onCopyGateChanged, onMetricComputed, onStaffAccessGranted, onStaffAccessRevoked, onStaffAccessExpired, onBreakGlass,
  onClockStarted, onClockAtRisk, onClockBreached, onClockPaused, onClockResumed, onClockStopped, onClockBreachExplained, onAccountDeleted,
] as const;
