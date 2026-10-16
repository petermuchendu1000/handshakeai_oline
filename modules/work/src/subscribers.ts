/**
 * Events Work consumes (15 §5.4; normative for the registry, 35 R-032). `platform.deliver_event` runs each handler in
 * its own transaction as `systemActor(<consumer>)`, with the consumer receipt as the first statement, so a
 * redelivery is a no-op. Handlers map the event to one of Work's own commands; they never write SQL themselves.
 */
import { executeCommand, ok, subscribe, toUuid, type AnyCommandDefinition, type AnyEventDescriptor, type CommandEnvironment, type DomainEvent, type Result } from '@pantheons/kernel';
import { IamAccountDeletionCompleted } from '@pantheons/contracts/iam';
import { LabsEngagementClosed, LabsProjectPaused, LabsProjectResumed, LabsStandardReleaseEffective, LabsStandardReleaseWithdrawn } from '@pantheons/contracts/labs';
import { OpsProtectedCapReached, OpsProtectedOptedIn, OpsProtectedSettingsChanged, OpsProtectedSteppedAway, OpsProtectiveLockApplied, OpsProtectiveLockReleased } from '@pantheons/contracts/ops';
import { PayPayLineAccrued } from '@pantheons/contracts/pay';
import { PlatformFileScanned, PlatformIncidentUpdated, PlatformMaintenanceWindowChanged, PlatformRetentionExecuted } from '@pantheons/contracts/platform';
import { ProfileCredentialExpired } from '@pantheons/contracts/profile';
import {
  QualityAdjudicationAssigned,
  QualityCalibrationRoundIssued,
  QualityCeilingSampleRequested,
  QualityChallengeAssigned,
  QualityChallengeDecided,
  QualityChallengeSubmitted,
  QualityGoldItemAdjudicated,
  QualityGoldItemRetired,
  QualityGoldSetPublished,
  QualityItemFinalised,
  QualityRefereeStatusChanged,
  QualityReviewApproved,
  QualityReviewEscalated,
  QualityReviewReworkRequested,
  QualityReviewStarted,
  QualitySubmissionAccepted,
  QualitySubmissionNotAccepted,
  QualitySubmissionSampled,
} from '@pantheons/contracts/quality';
import { StaffingPlacementEnded, StaffingPlacementEndingNoticeIssued, StaffingPlacementRateRaised, StaffingPlacementReady, StaffingPlacementStarted } from '@pantheons/contracts/staffing';
import { StandingRestrictionImposed, StandingRestrictionLifted } from '@pantheons/contracts/standing';
import {
  VettingApplicationWithdrawn,
  VettingQualificationAttemptExpired,
  VettingQualificationAttemptStarted,
  VettingQualificationAttemptWithdrawn,
  VettingQualificationRetired,
} from '@pantheons/contracts/vetting';
import { ActivateScheduledConfigs, UnscheduleConfigs } from './commands/catalogue';
import { IssueCalibrationBriefs, IssueCeilingBriefs, IssueQualificationBriefs, RefreshGoldCheckPool } from './commands/issue-briefs';
import { MarkContentDeleted, UpdateItemImportFileStatus } from './commands/items';
import { MarkBriefAccepted, MarkBriefInReview, MarkBriefNotAccepted, MarkBriefRework, MarkItemFinalised, UpdateChallengeState, VoidBrief } from './commands/lifecycle';
import { CloseReviewSession, CreditOutageTime, OpenReviewSession } from './commands/sessions';
import {
  ApplyRestrictionToWork,
  CloseEngagementQueue,
  EndPlacementWork,
  EraseWorkPersonalData,
  FreezeProjectWork,
  LiftRestrictionFromWork,
  MarkEligibilityReady,
  MarkExposureCap,
  MarkProtectedOptIn,
  RaiseEligibilityRate,
  RecheckEligibility,
  RecordCycleCutoff,
  ReleaseProtectedBriefs,
  SetEligibilityEnd,
  ShiftDeadlinesForMaintenance,
  SuspendReservationsForLock,
  UnfreezeProjectWork,
  UpsertEligibilityFromPlacement,
} from './commands/upstream-handlers';
import { briefIdsOfQualificationTarget, ceilingRaterAssignments } from './infra/subscriber-lookups';

type Step = readonly [AnyCommandDefinition, unknown];
type Plan = Step | readonly Step[] | null | Promise<Step | readonly Step[] | null>;

const id = (v: unknown): string => toUuid(String(v));
const optId = (v: unknown): string | null => (v === undefined || v === null || v === '' ? null : toUuid(String(v)));

async function run(env: CommandEnvironment, plan: Step | readonly Step[] | null): Promise<Result<void>> {
  if (plan === null) return ok();
  const steps: readonly Step[] = Array.isArray(plan[0]) ? (plan as readonly Step[]) : [plan as Step];
  for (const [command, input] of steps) {
    const r = await executeCommand(command, env, input);
    if (!r.ok) return r;
  }
  return ok();
}

/** A subscriber that maps an event to Work commands. Consumer names are `work.on_<event_snake>` (37 §6). */
function on<D extends AnyEventDescriptor>(descriptor: D, plan: (e: DomainEvent<D['type'], Record<string, unknown>>, env: CommandEnvironment) => Plan) {
  const consumer = `work.on_${descriptor.type.split('.').slice(1).join('_')}`;
  return subscribe<D, CommandEnvironment>(descriptor, consumer, { version: descriptor.version, ordered: false, maxAttempts: 10 }, async (env, event) =>
    run(env, await plan(event as unknown as DomainEvent<D['type'], Record<string, unknown>>, env)),
  );
}

const cmd = (c: unknown) => c as AnyCommandDefinition;
/**
 * The locked rate out of `staffing.placement.started`, whose contract declares the unit as a SIBLING of the
 * amount — `locked_rate: { amount_minor, currency }` beside `rate_unit` — which is what 14 emits
 * (`modules/staffing/src/commands/_placement-start.ts:89`). Reading `locked_rate.unit` found nothing, so this
 * returned null on every placement and the handler's owner-query fallback answered every single one; the rate was
 * right in the payload. `.passthrough()` on the payload is why neither `tsc` nor the event schema saw it, and
 * `pnpm arch:graph` is what did.
 *
 * `staffing.placement.rate_raised` deliberately gets nothing from here. It carries `old_rate` and `new_rate`
 * (`raise-placement-rate.ts:57`) and no unit at all — the unit does not change on a raise — so there is no
 * complete rate in that payload to read, and `RaiseEligibilityRate` keeps querying 14 for it. That is the
 * alternative the check names ("query the owner for what the event does not carry"), not a gap: a field is never
 * added to an event to make a consumer compile.
 */
const rateFrom = (p: Record<string, unknown>) => {
  const r = p['locked_rate'] as { amount_minor?: string; currency?: string } | undefined;
  const unit = p['rate_unit'];
  return r?.amount_minor && r.currency && typeof unit === 'string' && unit !== ''
    ? { amountMinor: String(r.amount_minor), unit, currency: r.currency }
    : null;
};

export const subscribers = [
  // 14 Staffing
  on(StaffingPlacementStarted, (e) => [cmd(UpsertEligibilityFromPlacement), { eventId: e.id, placementId: id(e.payload['placement_id']), engagementId: id(e.payload['engagement_id']), practitionerId: id(e.payload['practitioner_id']), labOrgId: optId(e.tenant_id), rate: rateFrom(e.payload) }]),
  on(StaffingPlacementReady, (e) => [cmd(MarkEligibilityReady), { eventId: e.id, placementId: id(e.payload['placement_id']), readyAt: e.payload['ready_at'] }]),
  on(StaffingPlacementEndingNoticeIssued, (e) => [cmd(SetEligibilityEnd), { eventId: e.id, placementId: id(e.payload['placement_id']), endOn: e.payload['end_on'] }]),
  // `rate: null` on purpose, so `RaiseEligibilityRate` queries 14 for the new rate: the event carries `old_rate`
  // and `new_rate` with no unit, and this projection stores a unit. Calling `rateFrom` here only looked like it
  // read the raise.
  on(StaffingPlacementRateRaised, (e) => [cmd(RaiseEligibilityRate), { eventId: e.id, placementId: id(e.payload['placement_id']), rate: null }]),
  on(StaffingPlacementEnded, (e) => [cmd(EndPlacementWork), { eventId: e.id, placementId: id(e.payload['placement_id']) }]),
  // 18 Standing
  on(StandingRestrictionImposed, (e) =>
    e.subject_practitioner_id === null
      ? null
      : [
          cmd(ApplyRestrictionToWork),
          { eventId: e.id, restrictionId: id(e.payload['restriction_id']), practitionerId: id(e.subject_practitioner_id), scope: String(e.payload['scope'] ?? 'new_briefs'), engagementId: optId(e.payload['engagement_id']), inFlightPolicy: (e.payload['in_flight_policy'] as string | undefined) ?? null },
        ],
  ),
  on(StandingRestrictionLifted, (e) => [cmd(LiftRestrictionFromWork), { eventId: e.id, restrictionId: id(e.payload['restriction_id']), practitionerId: optId(e.subject_practitioner_id) }]),
  // 25 Ops
  on(OpsProtectedOptedIn, (e) => [cmd(MarkProtectedOptIn), { eventId: e.id, practitionerId: id(e.payload['practitioner_id']), optedIn: true }]),
  on(OpsProtectedSettingsChanged, (e) => [
    [cmd(MarkProtectedOptIn), { eventId: e.id, practitionerId: id(e.payload['practitioner_id']), optedIn: Array.isArray(e.payload['categories']) ? (e.payload['categories'] as unknown[]).length > 0 : true }],
    [cmd(RecheckEligibility), { eventId: e.id, practitionerId: id(e.payload['practitioner_id']) }],
  ]),
  on(OpsProtectedCapReached, (e) => [cmd(MarkExposureCap), { eventId: e.id, practitionerId: id(e.payload['practitioner_id']), resetAt: e.payload['reset_at'] }]),
  on(OpsProtectedSteppedAway, (e) => [cmd(ReleaseProtectedBriefs), { eventId: e.id, practitionerId: id(e.payload['practitioner_id']) }]),
  on(OpsProtectiveLockApplied, (e) => (e.subject_practitioner_id === null ? null : [cmd(SuspendReservationsForLock), { eventId: e.id, practitionerId: id(e.subject_practitioner_id), active: true }])),
  on(OpsProtectiveLockReleased, (e) => (e.subject_practitioner_id === null ? null : [cmd(SuspendReservationsForLock), { eventId: e.id, practitionerId: id(e.subject_practitioner_id), active: false }])),
  on(QualityRefereeStatusChanged, (e) => [cmd(RecheckEligibility), { eventId: e.id, practitionerId: optId(e.subject_practitioner_id) }]),
  on(ProfileCredentialExpired, (e) => [cmd(RecheckEligibility), { eventId: e.id, practitionerId: optId(e.subject_practitioner_id) }]),
  // 13 Labs
  on(LabsProjectPaused, (e) => [cmd(FreezeProjectWork), { eventId: e.id, projectId: id(e.payload['project_id']) }]),
  on(LabsProjectResumed, (e) => [cmd(UnfreezeProjectWork), { eventId: e.id, projectId: id(e.payload['project_id']) }]),
  on(LabsStandardReleaseEffective, (e) => [cmd(ActivateScheduledConfigs), { standardReleaseId: String(e.payload['standard_release_id']) }]),
  on(LabsStandardReleaseWithdrawn, (e) => [cmd(UnscheduleConfigs), { standardReleaseId: String(e.payload['standard_release_id']) }]),
  on(LabsEngagementClosed, (e) => [cmd(CloseEngagementQueue), { eventId: e.id, engagementId: id(e.payload['engagement_id']) }]),
  // 12 Vetting
  on(VettingQualificationAttemptStarted, (e) => [cmd(IssueQualificationBriefs), { attemptId: String(e.payload['attempt_id']) }]),
  on(VettingQualificationRetired, async (e, env) => voidSteps(await briefIdsOfQualificationTarget(env.tx, { qualificationId: optId(e.payload['qualification_id']) }))),
  on(VettingQualificationAttemptExpired, async (e, env) => voidSteps(await briefIdsOfQualificationTarget(env.tx, { attemptId: optId(e.payload['attempt_id']) }))),
  on(VettingQualificationAttemptWithdrawn, async (e, env) => voidSteps(await briefIdsOfQualificationTarget(env.tx, { attemptId: optId(e.payload['attempt_id']) }))),
  on(VettingApplicationWithdrawn, async (e, env) => voidSteps(await briefIdsOfQualificationTarget(env.tx, { practitionerId: optId(e.subject_practitioner_id) }))),
  // 16 Quality
  on(QualityCalibrationRoundIssued, (e) => [
    cmd(IssueCalibrationBriefs),
    // `goldItemIds`, not `itemIds`: the payload carries 16's gold item ids and the command resolves them to 15's
    // work items through `ListGoldItemWorkItems`. It used to be named `itemIds` and went straight to a
    // `work.items.id` lookup, which matched nothing, so no calibration brief was ever issued and the command
    // still answered `ok`. The parameter name is the guard now, as it is on `RefreshGoldCheckPool`.
    { calibrationRoundId: String(e.payload['round_id']), practitionerId: String(e.payload['practitioner_id']), engagementId: String(e.payload['engagement_id']), goldItemIds: (e.payload['gold_item_ids'] as unknown[]).map(String) },
  ]),
  /**
   * The expert-ceiling sample (16 §4.9.1, `35` R-047). The payload is `run_id, project_id, standard_version_id,
   * item_ids, raters_per_item, field_id` (16 §5.3, normative): no practitioners, because 16 §5.2 gives 15
   * `GetCeilingEligibility` ("whether a Referee may take a ceiling brief for an item", caller "15 (ceiling brief
   * reservation)") and the payload the two parameters that question needs — the field and how many raters an
   * item takes. 15 proposes from its own placements, 16 decides; `ceilingRaterAssignments` is that exchange.
   *
   * This handler used to gate on `practitioner_ids`, a key no producer has ever declared or sent, so it answered
   * `ok()` to every delivery and `work.IssueCeilingBriefs` had never once run: no ceiling brief was ever issued,
   * no `ceiling` observation ever reached 16, and every agreement figure was therefore shown with no ceiling at
   * all (16 §4.9 "The UI never shows an agreement figure without its ceiling").
   *
   * One command per item, which is what 15 §5.1's idempotency key `(sample_request_id, item_id, practitioner_id)`
   * describes; a sample that yields nobody anywhere goes to the command as an empty rater list so it refuses
   * `WORK.NOT_ELIGIBLE` and the delivery retries and dead-letters, rather than passing silently a second time.
   */
  on(QualityCeilingSampleRequested, async (e, env) => {
    const sampleRequestId = String(e.payload['run_id']);
    const itemIds = Array.isArray(e.payload['item_ids']) ? (e.payload['item_ids'] as unknown[]).map(id) : [];
    if (itemIds.length === 0) return null;
    const assignments = await ceilingRaterAssignments(env.query, env.tx, { itemIds, fieldId: id(e.payload['field_id']), ratersPerItem: Number(e.payload['raters_per_item']) });
    if (assignments.length === 0) return [cmd(IssueCeilingBriefs), { sampleRequestId, practitionerIds: [], itemIds }];
    return assignments.map((a) => [cmd(IssueCeilingBriefs), { sampleRequestId, practitionerIds: [...a.practitionerIds], itemIds: [a.itemId] }] as const);
  }),
  on(QualityGoldSetPublished, (e) => [cmd(RefreshGoldCheckPool), { goldSetVersionId: String(e.payload['gold_set_version_id']), retiredGoldItemIds: [] }]),
  /**
   * A retired reference verdict leaves the check pool (`35` R-047). The payload is `gold_item_id, reason,
   * decision_record_id` (16 §5.3) and `RefreshGoldCheckPool` withdraws **work items**, a different id space:
   * the mapping is `quality.gold_items.item_id`, which 15 may not read (`00` §4), so the command asks 16 through
   * `ListGoldItemWorkItems` (16 §5.2 via `35` R-070). This handler used to read a `work_item_ids` key no producer
   * declares, so the list was always empty and a leaked or incorrect reference kept being served as a gold check.
   */
  on(QualityGoldItemRetired, (e) => [cmd(RefreshGoldCheckPool), { goldSetVersionId: null, retiredGoldItemIds: [id(e.payload['gold_item_id'])] }]),
  on(QualityReviewStarted, (e) => [
    cmd(OpenReviewSession),
    { reviewKind: 'review', subjectId: String(e.payload['review_id']), refereePractitionerId: String(e.payload['referee_practitioner_id']), engagementId: optId(e.payload['engagement_id']), labOrgId: optId(e.tenant_id) },
  ]),
  // The contract's payload names no second Referee; the handler reads `referee_practitioner_id` when 16 sends it
  // (passthrough) and otherwise opens nothing rather than guessing who is paid (reported to 16).
  on(QualityChallengeAssigned, (e) =>
    e.payload['referee_practitioner_id'] === undefined
      ? null
      : [cmd(OpenReviewSession), { reviewKind: 'challenge', subjectId: String(e.payload['challenge_id']), refereePractitionerId: String(e.payload['referee_practitioner_id']), labOrgId: optId(e.tenant_id) }],
  ),
  on(QualityAdjudicationAssigned, (e) => [cmd(OpenReviewSession), { reviewKind: 'adjudication', subjectId: String(e.payload['gold_item_id']), refereePractitionerId: String(e.payload['adjudicator_practitioner_id']), labOrgId: optId(e.payload['lab_org_id'] ?? e.tenant_id) }]),
  on(QualityReviewApproved, (e) => [
    [cmd(CloseReviewSession), { reviewKind: 'review', subjectId: String(e.payload['review_id']) }],
  ]),
  on(QualityReviewEscalated, (e) => [cmd(CloseReviewSession), { reviewKind: 'review', subjectId: String(e.payload['review_id']) }]),
  on(QualityReviewReworkRequested, (e) => [
    [cmd(MarkBriefRework), { submissionId: String(e.payload['submission_id']) }],
    [cmd(CloseReviewSession), { reviewKind: 'review', subjectId: String(e.payload['review_id']) }],
  ]),
  on(QualityChallengeSubmitted, (e) => [cmd(UpdateChallengeState), { briefId: null, submissionId: e.payload['subject_type'] === 'submission' ? String(e.payload['subject_id']) : null, state: 'open' }]),
  on(QualityChallengeDecided, (e) => [
    [cmd(UpdateChallengeState), { briefId: null, submissionId: e.payload['subject_type'] === 'submission' ? String(e.payload['subject_id']) : null, state: 'decided' }],
    [cmd(CloseReviewSession), { reviewKind: 'challenge', subjectId: String(e.payload['challenge_id']) }],
  ]),
  on(QualityGoldItemAdjudicated, (e) => [cmd(CloseReviewSession), { reviewKind: 'adjudication', subjectId: String(e.payload['gold_item_id']) }]),
  on(QualitySubmissionSampled, (e) => [cmd(MarkBriefInReview), { submissionId: String(e.payload['submission_id']) }]),
  on(QualitySubmissionAccepted, (e) => [cmd(MarkBriefAccepted), { submissionId: String(e.payload['submission_id']) }]),
  on(QualitySubmissionNotAccepted, (e) => [cmd(MarkBriefNotAccepted), { submissionId: String(e.payload['submission_id']) }]),
  on(QualityItemFinalised, (e) => [cmd(MarkItemFinalised), { itemId: String(e.payload['item_id']) }]),
  // 17 Pay
  on(PayPayLineAccrued, (e) => (e.payload['source_type'] === 'work_session' ? [cmd(RecordCycleCutoff), { eventId: e.id, sourceType: 'work_session', sourceId: id(e.payload['source_id']), cutoffAt: e.payload['cutoff_at'] }] : null)),
  // 26 Platform
  on(PlatformIncidentUpdated, (e) =>
    e.payload['status'] === 'resolved' && e.payload['resolved_at'] && e.payload['work_log_credit'] !== false
      ? [cmd(CreditOutageTime), { incidentId: String(e.payload['incident_id']), incidentRef: String(e.payload['ref']), startedAt: e.payload['started_at'], resolvedAt: e.payload['resolved_at'] }]
      : null,
  ),
  on(PlatformMaintenanceWindowChanged, (e) => [cmd(ShiftDeadlinesForMaintenance), { eventId: e.id, startsAt: e.payload['starts_at'], endsAt: e.payload['ends_at'], shiftSeconds: Number(e.payload['deadline_shift_seconds'] ?? 0) }]),
  on(PlatformFileScanned, (e) => (e.payload['owner_module'] === 'work' ? [cmd(UpdateItemImportFileStatus), { fileId: String(e.payload['file_id']), result: e.payload['result'] }] : null)),
  on(PlatformRetentionExecuted, (e) => (e.payload['owner_module'] === 'work' ? [cmd(MarkContentDeleted), { categoryCode: String(e.payload['category_code']), objectIds: ((e.payload['object_ids'] as unknown[]) ?? []).map(String) }] : null)),
  // 10 IAM
  on(IamAccountDeletionCompleted, (e) => (e.payload['practitioner_id'] ? [cmd(EraseWorkPersonalData), { eventId: e.id, practitionerId: id(e.payload['practitioner_id']) }] : null)),
] as const;

function voidSteps(briefIds: readonly string[]): readonly Step[] | null {
  if (briefIds.length === 0) return null;
  return briefIds.map((briefId) => [cmd(VoidBrief), { briefId, voidCause: 'ops_decision' }] as const);
}
