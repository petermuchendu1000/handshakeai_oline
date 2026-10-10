/**
 * Events Quality consumes (16 §5.4; normative for the registry, 35 R-032). `platform.deliver_event` runs each handler
 * in its own transaction as `systemActor(<consumer>)` with the consumer receipt first, so a redelivery is a no-op.
 * Handlers map the event to Quality's own commands; a missing upstream fact fails the delivery (retry, then dead
 * letter to A-11's "not yet assessed" list), never a guessed value.
 */
import { executeCommand, ok, subscribe, toUuid, type AnyCommandDefinition, type AnyEventDescriptor, type CommandEnvironment, type DomainEvent, type Result } from '@pantheons/kernel';
import { DeliveryBatchPrepared, DeliveryBatchReworkRequested, GetBatchItemIds } from '@pantheons/contracts/delivery';
import { IamAccountDeletionCompleted } from '@pantheons/contracts/iam';
import { GetEngagementTerms, GetProject, GetStandardVersion, LabsWorkflowVersionSaved } from '@pantheons/contracts/labs';
import { PlatformSlaClockAtRisk, PlatformSlaClockBreached } from '@pantheons/contracts/platform';
import { QualityGoldItemDisputed, QualityGoldItemRetired } from '@pantheons/contracts/quality';
import { RecordLevelChanged, RecordPromotionSubmitted } from '@pantheons/contracts/record';
import { StaffingPlacementEnded, StaffingPlacementStarted } from '@pantheons/contracts/staffing';
import { StandingRestrictionImposed, StandingRestrictionLifted } from '@pantheons/contracts/standing';
import { WorkBriefResubmitted, WorkBriefSubmitted, WorkBriefVoided, WorkItemAuthored, WorkProblemReportSubmitted, WorkTrainingCompleted, WorkWorkSessionClosed } from '@pantheons/contracts/work';
import { ActivateReviewPolicy } from './commands/activate-review-policy';
import { qfail } from './commands/common';
import { CancelCalibrationRound } from './commands/cancel-calibration-round';
import { ComputeAgreement } from './commands/compute-agreement';
import { ApplyRefereeRestriction, CheckTimeAnomaly, CloseCalibrationNeed, EraseQualityTexts, LapseRefereeQualification, RecordCalibrationNeed, RecordChallengeClockAlert } from './commands/event-handlers';
import { ExcludeAssessment } from './commands/exclude-assessment';
import { FinaliseItemVerdict } from './commands/finalise-item-verdict';
import { RecalculateAfterGoldChange } from './commands/job-commands';
import { RaiseLabIssue } from './commands/lab-issues';
import { ProposeRefereeQualification, REFEREE_LEVELS } from './commands/propose-referee-qualification';
import { RecordCalibrationResult } from './commands/record-calibration-result';
import { SampleSubmission } from './commands/sample-submission';
import { submissionFacts } from './commands/sampling-core';
import { StartCalibrationRound } from './commands/start-calibration-round';
import { q } from './infra/sql';
import { callUpstream, StaffingGetPlacementSummary, WorkGetSubmissionFacts } from './infra/upstream';

type Step = readonly [AnyCommandDefinition, unknown];
type Plan = Step | readonly Step[] | null;

const id = (v: unknown): string => toUuid(String(v));
const optId = (v: unknown): string | null => (v === undefined || v === null || v === '' ? null : toUuid(String(v)));
const cmd = (c: unknown) => c as AnyCommandDefinition;

async function run(env: CommandEnvironment, plan: Plan | Result<Plan>): Promise<Result<void>> {
  if (plan !== null && 'ok' in (plan as object)) {
    const r = plan as Result<Plan>;
    if (!r.ok) return r;
    return run(env, r.value);
  }
  const p = plan as Plan;
  if (p === null) return ok();
  const steps: readonly Step[] = Array.isArray(p[0]) ? (p as readonly Step[]) : [p as Step];
  for (const [command, input] of steps) {
    const r = await executeCommand(command, env, input);
    if (!r.ok) return r;
  }
  return ok();
}

/** Consumer names are `quality.on_<event_snake>` (37 §6). */
function on<D extends AnyEventDescriptor>(descriptor: D, plan: (e: DomainEvent<D['type'], Record<string, unknown>>, env: CommandEnvironment) => Plan | Result<Plan> | Promise<Plan | Result<Plan>>) {
  const consumer = `quality.on_${descriptor.type.split('.').slice(1).join('_')}`;
  return subscribe<D, CommandEnvironment>(descriptor, consumer, { version: descriptor.version, ordered: false, maxAttempts: 10 }, async (env, event) =>
    run(env, await plan(event as unknown as DomainEvent<D['type'], Record<string, unknown>>, env)),
  );
}

/**
 * `onBriefSubmitted` / `onBriefResubmitted`: the event carries the brief, not the author's field or answers, so 15's
 * `GetSubmissionFacts` is read (fail closed). Calibration briefs score a round; everything else is sampled
 * (`SampleSubmission` decides π and auto-accepts the unsampled).
 */
async function intakePlan(e: DomainEvent<string, Record<string, unknown>>, env: CommandEnvironment): Promise<Result<Plan>> {
  const submissionId = id(e.payload['submission_id']);
  const facts = await callUpstream(env.query, env.tx, WorkGetSubmissionFacts, { submissionId });
  if (!facts.ok) return facts;
  const f = facts.value;
  const roundId = optId(e.payload['calibration_round_id']);
  if (f.purpose === 'calibration' && roundId) {
    return ok([cmd(RecordCalibrationResult), { calibrationRoundId: roundId, submissionId, briefId: f.briefId, itemId: f.itemId, briefType: f.briefTypeCode, revisionNo: f.revisionNo, answers: f.answers }]);
  }
  // 15 holds no field (it returns the placement instead), so 14 answers it. Fail closed: an assessment is never
  // written with a guessed field (16 §4.1 step 2).
  if (f.placementId === null) return qfail('upstreamShape', { submissionId, issues: ['placementId'] });
  const placement = await callUpstream(env.query, env.tx, StaffingGetPlacementSummary, { placementId: f.placementId });
  if (!placement.ok) return placement;
  const sv = await callUpstream(env.query, env.tx, GetStandardVersion, { standardVersionId: f.standardVersionId, headerOnly: true });
  const releaseEffectiveAt = sv.ok ? (sv.value.release?.effectiveAt ?? null) : null;
  const parsed = submissionFacts.safeParse({
    submissionId, briefId: f.briefId, itemId: f.itemId, labOrgId: f.labOrgId, projectId: f.projectId, engagementId: f.engagementId,
    authorPractitionerId: f.authorPractitionerId, fieldId: placement.value.fieldId, briefType: f.briefTypeCode, purpose: f.purpose, standardVersionId: f.standardVersionId,
    revisionNo: f.revisionNo, submittedAt: f.submittedAt, answers: f.answers, releaseEffectiveAt,
  });
  if (!parsed.success) return qfail('upstreamShape', { submissionId, issues: parsed.error.issues.slice(0, 3).map((i) => i.path.join('.')) });
  return ok([cmd(SampleSubmission), parsed.data]);
}

/** `onWorkflowSaved`: one review policy version per engagement of the project, with the workflow's settings. */
async function workflowPlan(e: DomainEvent<string, Record<string, unknown>>, env: CommandEnvironment): Promise<Result<Plan>> {
  const projectId = id(e.payload['project_id']);
  const project = await callUpstream(env.query, env.tx, GetProject, { projectId });
  if (!project.ok) return project;
  const steps: Step[] = [];
  const overrides: Record<string, unknown> = {};
  if (typeof e.payload['sample_rate_bps'] === 'number') overrides.sampleRateBps = e.payload['sample_rate_bps'];
  if (typeof e.payload['rework_cap_rounds'] === 'number') overrides.reworkRoundCap = e.payload['rework_cap_rounds'];
  if (typeof e.payload['blind_first'] === 'boolean') overrides.blindFirst = e.payload['blind_first'];
  for (const eng of project.value.engagements) {
    const terms = await callUpstream(env.query, env.tx, GetEngagementTerms, { engagementId: eng.engagementId });
    if (!terms.ok) return terms;
    const briefType = terms.value.briefTypeCodes[0];
    if (!briefType) continue;
    steps.push([
      cmd(ActivateReviewPolicy),
      { labOrgId: project.value.project.labOrgId, projectId, engagementId: eng.engagementId, briefType, workflowVersionId: id(e.payload['workflow_version_id']), purpose: project.value.project.phase === 'pilot' ? 'pilot' : 'production', overrides },
    ]);
  }
  return ok(steps.length > 0 ? steps : null);
}

/** `onTrainingCompleted`: a recorded calibration need starts the onboarding round for the Standard's calibration set. */
async function trainingPlan(e: DomainEvent<string, Record<string, unknown>>, env: CommandEnvironment): Promise<Plan> {
  const practitionerId = optId(e.subject_practitioner_id);
  const engagementId = optId(e.payload['engagement_id']);
  const standardVersionId = optId(e.payload['standard_version_id']);
  if (!practitionerId || !engagementId || !standardVersionId) return null;
  const rows = await q(env.tx)<{ lab_org_id: string; field_id: string | null }[]>`
    select n.lab_org_id,
           (select s.field_id from quality.gold_sets s join quality.gold_set_versions v on v.gold_set_id = s.id
             where v.standard_version_id = ${standardVersionId} and v.status = 'published' and s.purpose = 'calibration' order by v.published_at desc limit 1) as field_id
      from quality.calibration_needs n where n.engagement_id = ${engagementId} and n.practitioner_id = ${practitionerId} and n.closed_at is null limit 1`;
  const need = rows[0];
  if (!need?.field_id) return null;
  return [cmd(StartCalibrationRound), { practitionerId, fieldId: need.field_id, engagementId, labOrgId: need.lab_org_id, standardVersionId, purpose: 'practitioner_onboarding' }];
}

async function placementEndedPlan(e: DomainEvent<string, Record<string, unknown>>, env: CommandEnvironment): Promise<Plan> {
  const placementId = id(e.payload['placement_id']);
  const rows = await q(env.tx)<{ practitioner_id: string; engagement_id: string }[]>`select practitioner_id, engagement_id from quality.calibration_needs where placement_id = ${placementId}`;
  const need = rows[0];
  const steps: Step[] = [[cmd(CloseCalibrationNeed), { placementId }]];
  if (need) steps.push([cmd(CancelCalibrationRound), { practitionerId: need.practitioner_id, engagementId: need.engagement_id }]);
  return steps;
}

async function batchPreparedPlan(e: DomainEvent<string, Record<string, unknown>>, env: CommandEnvironment): Promise<Result<Plan>> {
  const batchId = id(e.payload['batch_id']);
  const items = await callUpstream(env.query, env.tx, GetBatchItemIds, { batchId });
  if (!items.ok) return items;
  return ok([cmd(ComputeAgreement), { projectId: items.value.projectId, labOrgId: items.value.labOrgId, trigger: 'batch_prepared', batchId, batchItemIds: items.value.items.map((i) => i.itemId) }]);
}

/** `onBatchReworkRequested` (35 R-041): one lab issue per failing SOW criterion, linked to the batch's items. */
async function batchReworkPlan(e: DomainEvent<string, Record<string, unknown>>, env: CommandEnvironment): Promise<Result<Plan>> {
  const batchId = id(e.payload['batch_id']);
  const items = await callUpstream(env.query, env.tx, GetBatchItemIds, { batchId });
  if (!items.ok) return items;
  const keys = Array.isArray(e.payload['failing_criterion_keys']) ? (e.payload['failing_criterion_keys'] as unknown[]).map(String) : ['acceptance'];
  return ok(
    keys.map((key) => [
      cmd(RaiseLabIssue),
      {
        labOrgId: items.value.labOrgId, projectId: items.value.projectId, category: 'systematic_error', title: `Batch rework: criterion ${key}`.slice(0, 200),
        description: `The lab requested rework of a delivered batch; acceptance criterion "${key}" was not met.`, itemIds: items.value.items.slice(0, 500).map((i) => i.itemId),
        origin: { module: 'delivery', ref: String(e.payload['batch_id']).slice(0, 64) },
      },
    ] as const),
  );
}

export const subscribers = [
  // 15 Work
  on(WorkBriefSubmitted, intakePlan),
  on(WorkBriefResubmitted, intakePlan),
  on(WorkItemAuthored, (e) => [cmd(FinaliseItemVerdict), { itemId: id(e.payload['item_id']) }]),
  on(WorkProblemReportSubmitted, (e) => [cmd(ExcludeAssessment), { briefId: id(e.payload['brief_id']), reason: 'problem_report' }]),
  on(WorkBriefVoided, (e) => [cmd(ExcludeAssessment), { briefId: id(e.payload['brief_id']), reason: 'brief_voided' }]),
  on(WorkWorkSessionClosed, (e) =>
    e.payload['subject_type'] === 'brief' ? [cmd(CheckTimeAnomaly), { briefId: id(e.payload['subject_id']), focusedSeconds: Number(e.payload['focused_seconds'] ?? 0), closedAt: String(e.payload['closed_at']) }] : null,
  ),
  on(WorkTrainingCompleted, trainingPlan),
  // 13 Labs
  on(LabsWorkflowVersionSaved, workflowPlan),
  // 19 Record
  on(RecordLevelChanged, (e) => {
    const practitionerId = id(e.payload['practitioner_id']);
    const fieldId = id(e.payload['field_id']);
    const to = e.payload['to_level'] === null || e.payload['to_level'] === undefined ? null : String(e.payload['to_level']);
    if (to && (REFEREE_LEVELS as readonly string[]).includes(to)) return [cmd(ProposeRefereeQualification), { practitionerId, fieldId }];
    return [cmd(LapseRefereeQualification), { practitionerId, fieldId, toLevel: to }];
  }),
  on(RecordPromotionSubmitted, (e) =>
    e.payload['requires_calibration'] === true
      ? [cmd(StartCalibrationRound), { practitionerId: id(e.payload['practitioner_id']), fieldId: id(e.payload['field_id']), purpose: 'referee_calibration' }]
      : null,
  ),
  // 18 Standing (restrictive direction first: imposed handlers never wait on a lift)
  on(StandingRestrictionImposed, (e) =>
    e.subject_practitioner_id === null
      ? null
      : [cmd(ApplyRefereeRestriction), { restrictionId: id(e.payload['restriction_id']), practitionerId: id(e.subject_practitioner_id), direction: 'imposed', scope: (e.payload['scope'] as string | undefined) ?? null, fieldId: optId(e.payload['field_id']) }],
  ),
  on(StandingRestrictionLifted, (e) =>
    e.subject_practitioner_id === null ? null : [cmd(ApplyRefereeRestriction), { restrictionId: id(e.payload['restriction_id']), practitionerId: id(e.subject_practitioner_id), direction: 'lifted' }],
  ),
  // 14 Staffing
  on(StaffingPlacementStarted, (e) => [cmd(RecordCalibrationNeed), { placementId: id(e.payload['placement_id']), engagementId: id(e.payload['engagement_id']), practitionerId: id(e.payload['practitioner_id']) }]),
  on(StaffingPlacementEnded, placementEndedPlan),
  // 21 Delivery
  on(DeliveryBatchPrepared, batchPreparedPlan),
  on(DeliveryBatchReworkRequested, batchReworkPlan),
  // 26 Platform
  on(PlatformSlaClockAtRisk, (e) => (e.payload['clock_code'] === 'SLA-CHALLENGE' ? [cmd(RecordChallengeClockAlert), { clockId: id(e.payload['clock_id']), kind: 'at_risk' }] : null)),
  on(PlatformSlaClockBreached, (e) => (e.payload['clock_code'] === 'SLA-CHALLENGE' ? [cmd(RecordChallengeClockAlert), { clockId: id(e.payload['clock_id']), kind: 'breached' }] : null)),
  // 10 IAM (registered eraser, 35 R-122/R-123)
  on(IamAccountDeletionCompleted, (e) => [cmd(EraseQualityTexts), { userId: id(e.payload['user_id']), practitionerId: optId(e.payload['practitioner_id']), closureId: id(e.payload['closure_id']) }]),
  // 16 own: reference changes recalculate the scores they entered (§7 recalculate_after_gold_change)
  on(QualityGoldItemRetired, (e) => [cmd(RecalculateAfterGoldChange), { goldItemId: id(e.payload['gold_item_id']) }]),
  on(QualityGoldItemDisputed, (e) => [cmd(RecalculateAfterGoldChange), { goldItemId: id(e.payload['gold_item_id']) }]),
] as const;
