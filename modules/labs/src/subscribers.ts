/**
 * Events module 13 consumes (13 §5.4; normative for the registry, 35 R-032). `platform.deliver_event` runs each
 * handler in its own transaction as `systemActor(<consumer>)` after claiming the consumer receipt, so a redelivery is
 * a no-op; the commands are idempotent on their source keys as well. Handlers call labs commands only.
 *
 * Interface gaps (reported): `quality.item.finalised` and the `delivery.batch.*` events do not carry the project; 13
 * reads `project_id` / `engagement_id` when the producer adds them to the (passthrough) payload, else asks 21's
 * `GetBatch`; an item without a project fails closed (retried, then dead-lettered with an alert), never skipped.
 */
import { executeCommand, ok, subscribe, toUuid, type CommandEnvironment, type Result } from '@pantheons/kernel';
import { IamAccountDeletionCompleted } from '@pantheons/contracts/iam';
import { PayPayLineAccepted } from '@pantheons/contracts/pay';
import { QualityItemFinalised, QualityLabIssueResolved, QualityPilotDecided } from '@pantheons/contracts/quality';
import { StaffingPanelSpecConfirmed } from '@pantheons/contracts/staffing';
import { DeliveryBatchAccepted, DeliveryBatchReworkRequested, DeliveryBatchSuperseded } from '@pantheons/contracts/delivery';
import { WorkTimeCorrectionDecided, WorkWorkSessionClosed } from '@pantheons/contracts/work';
import { unitPricesSchema, sessionBillableSeconds, sessionLineType } from './domain/billing';
import { labsFail } from './domain/errors';
import { getEngagement } from './infra/engagements-repo';
import { usageForSource } from './infra/billing-repo';
import { signedVersionForProject } from './infra/sow-repo';
import { getStandardVersion } from './infra/standards-repo';
import { batchShape, DeliveryGetBatch, upstream } from './queries/upstream';
import { AdvanceProjectPhase, PILOT_DECIDED_CONSUMER } from './commands/advance-project-phase';
import { CommentOnStandardClause, LAB_ISSUE_CONSUMER } from './commands/comment-on-standard-clause';
import { RecordUsage } from './commands/record-usage';
import { ACCOUNT_DELETED_CONSUMER, PANEL_SPEC_CONSUMER, RecordLabsAccountDeletion, RecordPanelSpecConfirmed } from './commands/system-consumers';

const done = (r: Result<unknown>): Result<void> => (r.ok ? { ok: true, value: undefined } : r);
const opts = { version: 1, ordered: false, maxAttempts: 10 } as const;
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const uuidOf = (v: unknown): string | null => {
  const s = str(v);
  if (!s) return null;
  try {
    return toUuid(s);
  } catch {
    return null;
  }
};

/** The SOW unit for production items on the project's signed version (`item` bills per finalised item, `batch` per accepted batch). */
async function productionUnit(env: CommandEnvironment, projectId: string): Promise<string | null> {
  const signed = await signedVersionForProject(env.tx, projectId);
  if (!signed) return null;
  const prices = unitPricesSchema.safeParse(signed.terms.unit_prices);
  return prices.success ? (prices.data['production_items']?.unit ?? null) : null;
}

/** The project (and engagement) of a 21 batch: payload first, else 21's GetBatch. */
async function batchProject(env: CommandEnvironment, payload: Record<string, unknown>, batchId: string): Promise<Result<{ projectId: string; engagementId: string | null }>> {
  const p = uuidOf(payload['project_id']);
  if (p) return ok({ projectId: p, engagementId: uuidOf(payload['engagement_id']) });
  const b = await upstream(env.query, env.tx, DeliveryGetBatch, { batchId }, batchShape);
  if (!b.ok) return b;
  return ok({ projectId: toUuid(b.value.projectId), engagementId: b.value.engagementId ? toUuid(b.value.engagementId) : null });
}

/** `quality.pilot.decided`: go → production, stop → winding_down (with the lab's pilot DR), revise → nothing. */
export const onPilotDecided = subscribe<typeof QualityPilotDecided, CommandEnvironment>(QualityPilotDecided, PILOT_DECIDED_CONSUMER, opts, async (env, event) => {
  const decision = str(event.payload.decision);
  const toPhase = decision === 'go' ? 'production' : decision === 'stop' ? 'winding_down' : null;
  if (!toPhase) return ok();
  return done(await executeCommand(AdvanceProjectPhase, env, { projectId: toUuid(event.payload.project_id), toPhase, causeEventId: event.id, eventDecisionRecordId: toUuid(event.payload.decision_record_id) }));
});

/** `staffing.panel_spec.confirmed` → setup checklist (earliest confirmation kept). */
export const onPanelSpecConfirmed = subscribe<typeof StaffingPanelSpecConfirmed, CommandEnvironment>(StaffingPanelSpecConfirmed, PANEL_SPEC_CONSUMER, opts, async (env, event) =>
  done(await executeCommand(RecordPanelSpecConfirmed, env, { projectId: toUuid(event.payload.project_id), confirmedAt: event.occurred_at })),
);

/** `pay.pay_line.accepted`, wind_down lines only (R-094): billed at cost when the engagement says so (D-33). */
export const onWindDownPayLineAccepted = subscribe<typeof PayPayLineAccepted, CommandEnvironment>(PayPayLineAccepted, 'labs.on_wind_down_pay_line_accepted', opts, async (env, event) => {
  if (event.payload.line_type !== 'wind_down') return ok();
  const engagementId = uuidOf(event.payload.engagement_id);
  if (!engagementId) return ok();
  const e = await getEngagement(env.tx, engagementId);
  if (!e || e.windDownBilling !== 'billed_at_cost') return ok();
  const amount = event.payload.amount as { amount_minor?: unknown; currency?: unknown } | null;
  const amountMinor = str(amount?.amount_minor);
  const currency = str(amount?.currency);
  if (!amountMinor || !currency) return labsFail('DEPENDENCY_UNAVAILABLE', { event: event.id, missing: 'amount' });
  return done(await executeCommand(RecordUsage, env, {
    projectId: e.projectId, engagementId: e.id, lineType: 'wind_down', sourceType: 'pay_line_accepted', sourceId: toUuid(event.payload.pay_line_id), sourceEventId: event.id,
    quantity: 1, quantityUnit: 'fixed', amountMinor, currency, occurredAt: event.occurred_at, decisionRecordId: event.decision_record_id,
  }));
});

/** `delivery.batch.accepted` → one batch line on per-batch SOWs (`production_items.unit = batch`). */
export const onBatchAccepted = subscribe<typeof DeliveryBatchAccepted, CommandEnvironment>(DeliveryBatchAccepted, 'labs.on_batch_accepted', opts, async (env, event) => {
  const batchId = toUuid(event.payload.batch_id);
  const where = await batchProject(env, event.payload as Record<string, unknown>, batchId);
  if (!where.ok) return where;
  if ((await productionUnit(env, where.value.projectId)) !== 'batch') return ok();
  return done(await executeCommand(RecordUsage, env, {
    projectId: where.value.projectId, engagementId: where.value.engagementId, lineType: 'production_items', sourceType: 'batch_accepted', sourceId: batchId, sourceEventId: event.id,
    quantity: 1, quantityUnit: 'batch', occurredAt: event.payload.accepted_at,
  }));
});

/** `quality.item.finalised` → one item on per-item SOWs (`production_items.unit = item`). */
export const onItemFinalised = subscribe<typeof QualityItemFinalised, CommandEnvironment>(QualityItemFinalised, 'labs.on_item_finalised', opts, async (env, event) => {
  const payload = event.payload as Record<string, unknown>;
  const projectId = uuidOf(payload['project_id']);
  if (!projectId) return labsFail('DEPENDENCY_UNAVAILABLE', { event: event.id, missing: 'project_id' });
  if ((await productionUnit(env, projectId)) !== 'item') return ok();
  // Idempotent per finalised verdict version: a superseding verdict for the same item is not billed again.
  if (event.payload.version_no > 1) return ok();
  return done(await executeCommand(RecordUsage, env, {
    projectId, engagementId: uuidOf(payload['engagement_id']), lineType: 'production_items', sourceType: 'item_finalised', sourceId: toUuid(event.payload.item_id), sourceEventId: event.id,
    quantity: 1, quantityUnit: 'item', occurredAt: event.occurred_at,
  }));
});

/** `work.work_session.closed` → hours on per-hour SOWs; rework at our cost is a zero-cost line (R-094). */
export const onWorkSessionClosed = subscribe<typeof WorkWorkSessionClosed, CommandEnvironment>(WorkWorkSessionClosed, 'labs.on_work_session_closed', opts, async (env, event) => {
  if (event.payload.lab_org_id === null) return ok();
  // `engagement_id` is nullable too (15 §5.3), and a lab org does not imply an engagement: `work.OpenReviewSession`
  // takes an optional `engagementId` and a lab-org review session can carry none. `toUuid(null)` THROWS, which
  // would fail the delivery into the dead letter rather than return an error, so this is guarded before the read.
  // Nothing is billable without an engagement, so the consumer acknowledges and writes nothing — the same answer
  // 25 reached for a session with no lab org.
  const engagementId = event.payload.engagement_id;
  if (engagementId === null || engagementId === undefined) return ok();
  const e = await getEngagement(env.tx, toUuid(engagementId));
  if (!e) return labsFail('NOT_FOUND', { engagementId });
  const signed = await signedVersionForProject(env.tx, e.projectId);
  const lineType = sessionLineType(event.payload.is_rework, signed?.terms.rework_at_our_cost ?? true);
  return done(await executeCommand(RecordUsage, env, {
    projectId: e.projectId, engagementId: e.id, lineType, sourceType: 'work_session_closed', sourceId: toUuid(event.payload.work_session_id), sourceEventId: event.id,
    quantity: sessionBillableSeconds(event.payload.focused_seconds, event.payload.credited_seconds).toString(), quantityUnit: 'second', occurredAt: event.payload.closed_at,
  }));
});

/** `work.time_correction.decided` → a correcting usage row for the corrected session (never an edit of the original). */
export const onTimeCorrectionDecided = subscribe<typeof WorkTimeCorrectionDecided, CommandEnvironment>(WorkTimeCorrectionDecided, 'labs.on_time_correction_decided', opts, async (env, event) => {
  if (event.payload.outcome !== 'approved' || event.payload.delta_seconds === 0) return ok();
  const original = (await usageForSource(env.tx, 'work_session_closed', toUuid(event.payload.session_id)))[0];
  if (!original) return ok();
  return done(await executeCommand(RecordUsage, env, {
    projectId: original.projectId, engagementId: original.engagementId, lineType: original.lineType, sourceType: 'time_correction', sourceId: toUuid(event.payload.correction_id), sourceEventId: event.id,
    quantity: event.payload.delta_seconds, quantityUnit: 'second', occurredAt: event.occurred_at, decisionRecordId: uuidOf(event.payload.decision_record_id),
  }));
});

/** `delivery.batch.rework_requested` → zero-cost rework line for L-22 visibility (R-041). */
export const onBatchReworkRequested = subscribe<typeof DeliveryBatchReworkRequested, CommandEnvironment>(DeliveryBatchReworkRequested, 'labs.on_batch_rework_requested', opts, async (env, event) => {
  const batchId = toUuid(event.payload.batch_id);
  const where = await batchProject(env, event.payload as Record<string, unknown>, batchId);
  if (!where.ok) return where;
  return done(await executeCommand(RecordUsage, env, {
    projectId: where.value.projectId, engagementId: where.value.engagementId, lineType: 'rework_zero_cost', sourceType: 'batch_rework_requested', sourceId: batchId, sourceEventId: event.id,
    quantity: event.payload.affected_item_count, quantityUnit: 'item', amountMinor: 0, occurredAt: event.occurred_at,
  }));
});

/** `delivery.batch.superseded` → an adjustment line referencing the superseded batch (R-041). */
export const onBatchSuperseded = subscribe<typeof DeliveryBatchSuperseded, CommandEnvironment>(DeliveryBatchSuperseded, 'labs.on_batch_superseded', opts, async (env, event) => {
  const batchId = toUuid(event.payload.batch_id);
  const where = await batchProject(env, event.payload as Record<string, unknown>, batchId);
  if (!where.ok) return where;
  return done(await executeCommand(RecordUsage, env, {
    projectId: where.value.projectId, engagementId: where.value.engagementId, lineType: 'adjustment', sourceType: 'batch_superseded', sourceId: batchId, sourceEventId: event.id,
    quantity: 1, quantityUnit: 'batch', amountMinor: 0, occurredAt: event.occurred_at,
  }));
});

/** `quality.lab_issue.resolved` with `standard_unclear` → clarification request on that version (L-05 outline dot). */
export const onLabIssueResolved = subscribe<typeof QualityLabIssueResolved, CommandEnvironment>(QualityLabIssueResolved, LAB_ISSUE_CONSUMER, opts, async (env, event) => {
  if (event.payload.resolution_type !== 'standard_unclear') return ok();
  const versionId = uuidOf(event.payload.resolution_standard_version_id);
  if (!versionId || !(await getStandardVersion(env.tx, versionId))) return ok();
  const payload = event.payload as Record<string, unknown>;
  return done(await executeCommand(CommentOnStandardClause, env, {
    standardVersionId: versionId, clauseKey: str(payload['clause_key']), kind: 'clarification_request',
    body: str(payload['summary']) ?? 'A resolved lab issue found this part of the Standard unclear. Please clarify it in the next version.',
    sourceLabIssueId: toUuid(event.payload.lab_issue_id),
  }));
});

/**
 * `iam.account_deletion.completed` → 13's eraser (35 R-122, R-123). `practitioner_id` is nullable in the contract
 * (a lab-member-only account closes with no practitioner), and 13 holds nothing to erase for such a closure, so the
 * receipt is left to the modules that do: the consumer acknowledges and writes nothing.
 */
export const onAccountDeleted = subscribe<typeof IamAccountDeletionCompleted, CommandEnvironment>(IamAccountDeletionCompleted, ACCOUNT_DELETED_CONSUMER, opts, async (env, event) => {
  const practitionerId = uuidOf(event.payload.practitioner_id);
  if (practitionerId === null) return { ok: true, value: undefined };
  return done(await executeCommand(RecordLabsAccountDeletion, env, { practitionerId, closureId: toUuid(event.payload.closure_id) }));
});

export const subscribers = [
  onPilotDecided, onPanelSpecConfirmed, onWindDownPayLineAccepted, onBatchAccepted, onItemFinalised, onWorkSessionClosed, onTimeCorrectionDecided,
  onBatchReworkRequested, onBatchSuperseded, onLabIssueResolved, onAccountDeleted,
] as const;
