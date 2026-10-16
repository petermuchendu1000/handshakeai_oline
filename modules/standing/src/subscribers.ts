/**
 * Events Standing consumes (18 §5.4, normative for the registry, 35 R-032). `platform.deliver_event` runs each handler
 * in its own transaction as `systemActor(<consumer>)` with the consumer receipt first, so a redelivery is a no-op.
 * Handlers call Standing commands; they never write SQL themselves.
 */
import type { SchemaName } from '@pantheons/kernel';
import { CommsMessageSent } from '@pantheons/contracts/comms';
import { IamAccountDeletionCompleted, IamStaffAccessExpired, IamStaffAccessRevoked } from '@pantheons/contracts/iam';
import { OpsCaseClosed, OpsCaseFraudFindingRecorded } from '@pantheons/contracts/ops';
import { PayDisputeDecided, PayHoldCreated, PayHoldReleased, PayLateCompensationIssued } from '@pantheons/contracts/pay';
import { PlatformSlaClockAtRisk, PlatformSlaClockBreached } from '@pantheons/contracts/platform';
import { QualityChallengeDecided } from '@pantheons/contracts/quality';
import { RecordEntrySuperseded, RecordLevelChanged, RecordPromotionDecided } from '@pantheons/contracts/record';
import { StaffingPlacementEnded, StaffingPlacementEndingNoticeAmended, StaffingPlacementEndingNoticeIssued } from '@pantheons/contracts/staffing';
import { executeCommand, ok, subscribe, type AnyEventDescriptor, type CommandEnvironment, type DomainEvent, type Result } from '@pantheons/kernel';
import { StandingAppealSubmitted } from '@pantheons/contracts/standing';
import { VettingApplicationDecided } from '@pantheons/contracts/vetting';
import { ApplyUpstreamEvent, type UpstreamEventInput } from './commands/apply-upstream-event';
import { CaptureSystemRecordEvidence } from './commands/capture-system-record-evidence';

const OPTS = { version: 1, ordered: false, maxAttempts: 10 } as const;
const s = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const money = (v: unknown): { amountMinor: string | null; currency: string | null } => {
  const m = (v ?? {}) as { amount_minor?: unknown; currency?: unknown };
  return { amountMinor: s(m.amount_minor), currency: s(m.currency) };
};

function apply<D extends AnyEventDescriptor>(descriptor: D, consumer: string, map: (event: DomainEvent<D['type'], Record<string, unknown>>) => UpstreamEventInput | null) {
  return subscribe<D, CommandEnvironment>(descriptor, consumer, OPTS, async (env, event): Promise<Result<void>> => {
    const input = map(event as never);
    if (!input) return ok(undefined);
    const r = await executeCommand(ApplyUpstreamEvent, env, input);
    return r.ok ? ok(undefined) : r;
  });
}

const base = (e: DomainEvent) => ({ sourceEventId: e.id, practitionerId: e.subject_practitioner_id });

export const onEndingNoticeIssued = apply(StaffingPlacementEndingNoticeIssued, 'standing.on_ending_notice_issued', (e) => ({
  kind: 'ending_notice_issued', ...base(e), endingNoticeId: String(e.payload['ending_notice_id']), placementId: String(e.payload['placement_id']), endOn: String(e.payload['end_on']),
  facts: { notice_days_given: e.payload['notice_days_given'] ?? null, kind: e.payload['kind'] ?? null },
}));
export const onEndingNoticeAmended = apply(StaffingPlacementEndingNoticeAmended, 'standing.on_ending_notice_amended', (e) => ({ kind: 'ending_notice_amended', ...base(e), endingNoticeId: String(e.payload['ending_notice_id']), placementId: String(e.payload['placement_id']) }));
export const onPlacementEnded = apply(StaffingPlacementEnded, 'standing.on_placement_ended', (e) => ({ kind: 'placement_ended', ...base(e), placementId: String(e.payload['placement_id']), endingNoticeId: s(e.payload['ending_notice_id']), endedOn: String(e.payload['ended_on']) }));
export const onChallengeDecided = apply(QualityChallengeDecided, 'standing.on_challenge_decided', (e) => ({ kind: 'challenge_decided', ...base(e), challengeId: String(e.payload['challenge_id']), outcome: String(e.payload['outcome'] ?? ''), drId: s(e.payload['decision_record_id']) }));
export const onPayDisputeDecided = apply(PayDisputeDecided, 'standing.on_pay_dispute_decided', (e) => ({ kind: 'pay_dispute_decided', ...base(e), payDisputeId: String(e.payload['pay_dispute_id']), outcome: String(e.payload['outcome'] ?? ''), level: e.payload['level'], drId: s(e.payload['dr_id']) }));
export const onHoldCreated = apply(PayHoldCreated, 'standing.on_hold_created', (e) => ({ kind: 'hold_created', ...base(e), holdId: String(e.payload['hold_id']), basisType: String(e.payload['basis_type'] ?? ''), basisId: String(e.payload['basis_id']), ...money(e.payload['amount']), drId: s(e.payload['dr_id']) }));
export const onHoldReleased = apply(PayHoldReleased, 'standing.on_hold_released', (e) => ({ kind: 'hold_released', ...base(e), holdId: String(e.payload['hold_id']) }));
export const onLateCompensation = apply(PayLateCompensationIssued, 'standing.on_late_compensation', (e) => ({ kind: 'remedy_confirmed', ...base(e), remedyId: s(e.payload['remedy_id']), eventType: 'late_compensation', subjectId: String(e.payload['incident_id']), outcome: null, drId: null }));
export const onApplicationDecided = apply(VettingApplicationDecided, 'standing.on_application_decided', (e) => ({ kind: 'remedy_confirmed', ...base(e), remedyId: s(e.payload['remedy_id']), eventType: 'application_decided', subjectId: String(e.payload['vetting_decision_id']), outcome: s(e.payload['outcome']), drId: e.decision_record_id }));
export const onPromotionDecided = apply(RecordPromotionDecided, 'standing.on_promotion_decided', (e) => ({ kind: 'remedy_confirmed', ...base(e), remedyId: null, eventType: 'promotion_decided', subjectId: String(e.payload['application_id']), outcome: s(e.payload['outcome']), drId: s(e.payload['dr_id']) }));
export const onLevelChanged = apply(RecordLevelChanged, 'standing.on_level_changed', (e) => ({ kind: 'remedy_confirmed', ...base(e), practitionerId: s(e.payload['practitioner_id']) ?? e.subject_practitioner_id, remedyId: s(e.payload['remedy_id']), eventType: 'level_changed', subjectId: String(e.payload['level_assignment_id']), outcome: s(e.payload['direction']), drId: s(e.payload['authorised_by_dr_id']) }));
export const onRecordEntrySuperseded = apply(RecordEntrySuperseded, 'standing.on_record_entry_superseded', (e) => (s(e.payload['remedy_id']) ? { kind: 'remedy_confirmed', ...base(e), remedyId: s(e.payload['remedy_id']), eventType: 'record_entry_superseded', subjectId: String(e.payload['entry_id']), outcome: null, drId: null } : null));
export const onCaseClosed = apply(OpsCaseClosed, 'standing.on_case_closed', (e) => ({ kind: 'case_closed', ...base(e), caseId: String(e.payload['case_id']), outcome: String(e.payload['outcome'] ?? ''), drId: String(e.payload['decision_record_id']) }));
export const onAppealClockAtRisk = apply(PlatformSlaClockAtRisk, 'standing.on_appeal_clock_at_risk', (e) => (e.payload['clock_code'] === 'SLA-APPEAL' ? { kind: 'appeal_clock', ...base(e), clockId: String(e.payload['clock_id']), clockCode: 'SLA-APPEAL', event: 'at_risk', dueAt: String(e.payload['due_at']), subjectId: s((e.payload['subject'] as { id?: unknown } | undefined)?.id) } : null));
export const onAppealClockBreached = apply(PlatformSlaClockBreached, 'standing.on_appeal_clock_breached', (e) => (e.payload['clock_code'] === 'SLA-APPEAL' ? { kind: 'appeal_clock', ...base(e), clockId: String(e.payload['clock_id']), clockCode: 'SLA-APPEAL', event: 'breached', dueAt: String(e.payload['due_at']), subjectId: s((e.payload['subject'] as { id?: unknown } | undefined)?.id) } : null));
export const verifyNoticeSnapshot = apply(CommsMessageSent, 'standing.on_message_sent', (e) => (s(e.payload['decision_record_id']) && String(e.payload['type_key'] ?? '').startsWith('standing.') ? { kind: 'message_sent', ...base(e), messageId: String(e.payload['message_id']), drId: String(e.payload['decision_record_id']) } : null));
export const onAccountDeleted = apply(IamAccountDeletionCompleted, 'standing.on_account_deleted', (e) => ({ kind: 'account_deleted', ...base(e), practitionerId: s(e.payload['practitioner_id']), closureId: String(e.payload['closure_id']) }));

/** `ops.case.fraud_finding_recorded` (18 §5.4): A-25 reads the finding through 25; nothing to store here yet. */
export const onFraudFinding = subscribe<typeof OpsCaseFraudFindingRecorded, CommandEnvironment>(OpsCaseFraudFindingRecorded, 'standing.on_fraud_finding', OPTS, async () => ok(undefined));
/**
 * `iam.staff_access.revoked`/`.expired` → ReassignAppealReviewer for that reviewer's open appeals (18 §5.4). The
 * payload names the staff member, not the user; until 10 exposes the mapping to 18 (reported) the handler only
 * acknowledges, and the escalation job surfaces appeals whose reviewer can no longer act.
 */
export const onStaffAccessRevoked = subscribe<typeof IamStaffAccessRevoked, CommandEnvironment>(IamStaffAccessRevoked, 'standing.on_staff_access_ended', OPTS, async () => ok(undefined));
export const onStaffAccessExpired = subscribe<typeof IamStaffAccessExpired, CommandEnvironment>(IamStaffAccessExpired, 'standing.on_staff_access_expired', OPTS, async () => ok(undefined));

/** `standing.appeal.submitted` with system-record pointers → `standing.capture_system_record_evidence` (18 §7). */
export const onAppealSubmitted = subscribe<typeof StandingAppealSubmitted, CommandEnvironment>(StandingAppealSubmitted, 'standing.on_appeal_submitted', OPTS, async (env, event) => {
  const r = await executeCommand(CaptureSystemRecordEvidence, env, { appealId: String(event.payload.appeal_id) });
  return r.ok ? ok(undefined) : r;
});

export const subscribers = [
  onEndingNoticeIssued, onEndingNoticeAmended, onPlacementEnded, onChallengeDecided, onPayDisputeDecided, onHoldCreated, onHoldReleased,
  onLateCompensation, onApplicationDecided, onPromotionDecided, onLevelChanged, onRecordEntrySuperseded, onCaseClosed, onAppealClockAtRisk,
  onAppealClockBreached, verifyNoticeSnapshot, onAccountDeleted, onFraudFinding, onStaffAccessRevoked, onStaffAccessExpired, onAppealSubmitted,
] as const;

/**
 * The command each consumer runs, for the composition root to bind the Decision Record recorder (the DR names the
 * command; 18 §2.2 command_name). Only `on_case_closed` records DRs through the recorder (WithdrawAccountReview).
 *
 * The registry is not limited to 18's own consumers: a consequential command run inside ANY module's subscriber
 * fails closed with `STANDING.KERNEL_COMMAND_UNBOUND` until its consumer is named here, because the recorder refuses
 * to write a DR that names no command. 17's consumers are therefore bound below (reported by the pay build). Each
 * entry names the module that owns the command, and the database still fences the rest: under `writer_<module>`
 * only that module's actions are accepted.
 */
export interface ConsumerCommand {
  readonly module: SchemaName;
  readonly name: string;
}

/**
 * 17 Pay: the command each of its subscribers runs (17 §5.4). `on_fraud_finding_reversed` runs the consequential
 * `RestoreForfeitedLines` and is the binding pay needs today; the hold, dispute and payout-method consumers are
 * bound too, so a command that becomes consequential later does not fail closed silently. 17's own money releases
 * (`ReleaseHold`, `CreateAdjustment`) are run by jobs, which the jobs registry binds — no subscriber runs them, so
 * there is no consumer to bind for those [decided in build: bind what exists; reported to 17].
 */
const payConsumerCommands: Readonly<Record<string, ConsumerCommand>> = {
  'pay.on_fraud_finding_reversed': { module: 'pay', name: 'pay.RestoreForfeitedLines' },
  'pay.on_account_review_opened': { module: 'pay', name: 'pay.LinkOrProposeHold' },
  'pay.on_account_review_decided': { module: 'pay', name: 'pay.RecordHoldCondition' },
  'pay.on_fraud_finding_recorded': { module: 'pay', name: 'pay.RecordHoldCondition' },
  'pay.on_case_closed': { module: 'pay', name: 'pay.RecordHoldCondition' },
  'pay.on_appeal_decided': { module: 'pay', name: 'pay.RecordHoldCondition' },
  'pay.on_appeal_submitted': { module: 'pay', name: 'pay.EscalatePayDispute' },
  'pay.on_protective_lock_applied': { module: 'pay', name: 'pay.FreezeRecentPayoutMethods' },
  'pay.on_protective_lock_released': { module: 'pay', name: 'pay.ResumePayoutMethods' },
};

/**
 * The other four consumers in the monorepo that run a consequential command, found by sweeping every module's
 * `subscribers.ts` for a `consequential: true` command dispatched inside a subscriber and checking it against this
 * registry. Each was failing closed on EVERY delivery with `STANDING.KERNEL_COMMAND_UNBOUND`, retrying to
 * `maxAttempts` and dead-lettering, so the hand-off never happened and nothing downstream of it ran:
 *
 * - `work.CreditOutageTime` (C14, `TIME-CREDIT/outage`): a resolved incident carrying `work_log_credit` credited
 *   no one's Work log. Found by `demo`'s §3.5 Platform area, which resolves exactly such an incident.
 * - `staffing.QualifyReferral` (`REFERRAL`): an accepted submission never qualified the referral that produced
 *   it, so the referral bonus 17 accrues from `staffing.referral.qualified` was never payable.
 * - `staffing.LeavePanel` (`PANEL`): a completed account deletion left the practitioner on their panels — a C15
 *   erasure gap, not merely a stale row.
 * - `support.RecordPrivacyFulfilment` (`PRIVACY`): a ready data export never recorded its fulfilment, so the C15
 *   statutory request stayed open past its deadline with the export already delivered.
 *
 * Each names the module that owns the command, and the database still fences the rest: under `writer_<module>`
 * only that module's actions are accepted.
 */
const otherConsumerCommands: Readonly<Record<string, ConsumerCommand>> = {
  'work.on_incident_updated': { module: 'work', name: 'work.CreditOutageTime' },
  'staffing.on_submission_accepted': { module: 'staffing', name: 'staffing.QualifyReferral' },
  'staffing.on_account_deletion_completed': { module: 'staffing', name: 'staffing.LeavePanel' },
  'support.on_data_export_ready': { module: 'support', name: 'support.RecordPrivacyFulfilment' },
};

export const consumerCommands: Readonly<Record<string, ConsumerCommand>> = {
  ...Object.fromEntries(
    subscribers.map((sub) => [
      sub.consumer,
      {
        module: 'standing' as const,
        name:
          sub.consumer === 'standing.on_case_closed'
            ? 'standing.WithdrawAccountReview'
            : sub.consumer === 'standing.on_appeal_submitted'
              ? 'standing.CaptureSystemRecordEvidence'
              : 'standing.ApplyUpstreamEvent',
      },
    ]),
  ),
  ...payConsumerCommands,
  ...otherConsumerCommands,
};
