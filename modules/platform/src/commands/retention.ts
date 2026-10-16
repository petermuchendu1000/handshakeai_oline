/**
 * Retention policies, legal holds and the executor (26 §5.1 "Retention", §3.5, §3.6, §4.7).
 *
 * The shape of §4.7 in code: `ExecuteRetention` asks each enabled target of each published policy for its
 * candidates, checks `IsUnderLegalHold` for every one, defers the held ones with a `held` receipt, lets the
 * owning module's `erase_function` erase the rest, and writes one receipt per batch. Platform never erases
 * another module's rows itself and never decides what may be deleted.
 */
import { defineCommand, isSystem, ok, type Instant } from '@pantheons/kernel';
import { z } from 'zod';
import { PlatformRetentionExecuted } from '@pantheons/contracts/platform';
import {
  categoryIsRegistered,
  enabledTargetsForCategory,
  holdById,
  insertDraftPolicy,
  isUnderLegalHold,
  listPublishedPolicies,
  oldestDueLagDays,
  placeHold,
  policyById,
  publishPolicy,
  releaseHold,
  runRetentionBatch,
} from '../infra/retention';
import { numberParameter } from '../infra/parameters';
import { ROLES, errorsOf, idempotencyKey, isStaffWith, onceForKey, pfail, reasonText } from './_shared';

const civilOrInstant = z.iso.datetime({ offset: true });

export const DraftRetentionPolicy = defineCommand({
  name: 'platform.DraftRetentionPolicy',
  input: z.object({
    categoryCode: z.string().regex(/^[a-z][a-z0-9_]{2,60}$/),
    dataDescription: z.string().min(10).max(2000),
    practitionerLabel: z.string().min(3).max(200),
    practitionerExample: z.string().max(500).nullable().default(null),
    purposeText: z.string().min(10).max(2000),
    visibleToText: z.string().min(3).max(500),
    retainDays: z.number().int().min(0).max(36_500).nullable(),
    triggerBasis: z.string().min(3).max(120),
    legalBasis: z.string().max(500).nullable().default(null),
    isProvisional: z.boolean().default(true),
    isPractitionerVisible: z.boolean().default(true),
    isLabVisible: z.boolean().default(false),
    idempotencyKey,
  }),
  output: z.object({ policyId: z.uuid(), versionNo: z.number().int() }),
  consequential: false,
  errors: errorsOf('categoryUnknown'),
  authorize: (actor) => isStaffWith(actor, [...ROLES.legalApprover, ...ROLES.dataOwner]),
  handler: async (ctx, input) => {
    if (!(await categoryIsRegistered(ctx.tx, input.categoryCode))) return pfail('categoryUnknown', { categoryCode: input.categoryCode });
    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const drafted = await insertDraftPolicy(w, input);
        if (!drafted.ok) return drafted;
        await ctx.recordAudit({
          action: 'create',
          objectType: 'retention_policy',
          objectId: drafted.value.policyId,
          details: { category_code: input.categoryCode, version_no: drafted.value.versionNo, retain_days: input.retainDays },
        });
        return ok(drafted.value);
      }),
    );
  },
});

/**
 * PublishRetentionPolicy (26 §3.5). Two people: a `legal_approver` publishes and a `data_owner` is the second
 * approver (or the other way round), never the same person. Shortening a practitioner-visible period needs at
 * least `platform.retention_shortening_notice_days` before it takes effect, so nobody can shorten how long a
 * practitioner's record lives without notice.
 */
export const PublishRetentionPolicy = defineCommand({
  name: 'platform.PublishRetentionPolicy',
  input: z.object({
    policyId: z.uuid(),
    effectiveFrom: civilOrInstant,
    secondApproverUserId: z.uuid(),
    // `FAMILY/code` is the only shape `standing.record_decision` resolves (it splits on '/'); the bare
    // default this carried resolved to an empty code and failed `STANDING.REASON_CODE_NOT_CURRENT`.
    reasonCode: z.string().regex(/^RETENTION\/[a-z][a-z0-9_]{1,55}$/).default('RETENTION/publish'),
    justification: reasonText,
    idempotencyKey,
  }),
  output: z.object({ policyId: z.uuid(), categoryCode: z.string(), versionNo: z.number().int(), decisionRecordId: z.string() }),
  consequential: true,
  reasonFamily: 'RETENTION',
  errors: errorsOf('twoPersonRequired', 'noticeTooShort', 'notFound', 'conflict'),
  authorize: (actor) => isStaffWith(actor, [...ROLES.legalApprover, ...ROLES.dataOwner]),
  handler: async (ctx, input) => {
    const policy = await policyById(ctx.tx, input.policyId);
    if (policy === null) return pfail('notFound', { policyId: input.policyId });
    if (policy.status !== 'draft') return pfail('conflict', { status: policy.status });
    if (input.secondApproverUserId === ctx.actor.userId) return pfail('twoPersonRequired', { reason: 'approver_equals_publisher' });
    if (policy.legalBasis === null) return pfail('noticeTooShort', { reason: 'legal_basis_missing' });

    // A shortening change that practitioners can see needs notice before it bites (§3.5).
    const published = (await listPublishedPolicies(ctx.tx, 'staff')).find((p) => p.categoryCode === policy.categoryCode);
    const shortens =
      published !== undefined &&
      published.retainDays !== null &&
      policy.retainDays !== null &&
      policy.retainDays < published.retainDays;
    if (shortens && policy.isPractitionerVisible) {
      const noticeDays = await numberParameter({ getParameter: ctx.getParameter }, 'platform.retention_shortening_notice_days', ctx.now);
      if (!noticeDays.ok) return noticeDays;
      const earliest = Date.parse(ctx.now) + noticeDays.value * 86_400_000;
      if (Date.parse(input.effectiveFrom) < earliest) {
        return pfail('noticeTooShort', { requiredDays: noticeDays.value, effectiveFrom: input.effectiveFrom });
      }
    }

    const dr = await ctx.recordDecision({
      action: 'RETENTION/publish',
      reasonCode: input.reasonCode,
      reasoning: input.justification,
      subject: { type: 'retention_policy', id: input.policyId },
      commitments: ['C15'],
      secondApproverUserId: input.secondApproverUserId,
    });
    if (!dr.ok) return dr;

    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const result = await publishPolicy(w, {
          policyId: input.policyId,
          effectiveFrom: input.effectiveFrom as Instant,
          publishedBy: ctx.actor.userId,
          secondApprover: input.secondApproverUserId,
          decisionRecordId: dr.value.decisionRecordId,
          lockVersion: policy.lockVersion,
        });
        if (!result.ok) return result;
        await ctx.recordAudit({
          action: 'publish',
          objectType: 'retention_policy',
          objectId: input.policyId,
          decisionRecordId: dr.value.decisionRecordId,
          details: { category_code: policy.categoryCode, version_no: policy.versionNo, effective_from: input.effectiveFrom, superseded_policy_id: result.value.supersededPolicyId },
        });
        return ok({ policyId: input.policyId, categoryCode: policy.categoryCode, versionNo: policy.versionNo, decisionRecordId: dr.value.decisionRecordId });
      }),
    );
  },
});

export const PlaceLegalHold = defineCommand({
  name: 'platform.PlaceLegalHold',
  input: z.object({
    scopeType: z.enum(['practitioner', 'lab_org', 'project', 'object', 'category']),
    scopeId: z.uuid().nullable().default(null),
    categoryCodes: z.array(z.string().regex(/^[a-z][a-z0-9_]{2,60}$/)).default([]),
    reasonCode: z.string().regex(/^[a-z][a-z0-9_]{2,60}$/),
    reference: z.string().min(3).max(200),
    idempotencyKey,
  }),
  output: z.object({ holdId: z.uuid() }),
  consequential: false,
  errors: errorsOf('valueInvalid'),
  authorize: (actor) => isStaffWith(actor, ROLES.legalApprover),
  handler: async (ctx, input) => {
    if (input.scopeType !== 'category' && input.scopeId === null) return pfail('valueInvalid', { reason: 'scope_id_required' });
    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const placed = await placeHold(w, {
          scopeType: input.scopeType,
          scopeId: input.scopeId,
          categoryCodes: input.categoryCodes,
          reasonCode: input.reasonCode,
          reference: input.reference,
          placedByStaffMemberId: ctx.actor.userId,
        });
        if (!placed.ok) return placed;
        // Holds are confidential: audit only, never an event, and the matter reference never leaves the row.
        await ctx.recordAudit({
          action: 'create',
          objectType: 'legal_hold',
          objectId: placed.value.holdId,
          details: { scope_type: input.scopeType, reason_code: input.reasonCode, category_count: input.categoryCodes.length },
        });
        return ok(placed.value);
      }),
    );
  },
});

export const ReleaseLegalHold = defineCommand({
  name: 'platform.ReleaseLegalHold',
  input: z.object({ holdId: z.uuid(), reason: reasonText, idempotencyKey }),
  output: z.object({ holdId: z.uuid() }),
  consequential: false,
  errors: errorsOf('notFound', 'conflict'),
  authorize: (actor) => isStaffWith(actor, ROLES.legalApprover),
  handler: async (ctx, input) => {
    const hold = await holdById(ctx.tx, input.holdId);
    if (hold === null) return pfail('notFound', { holdId: input.holdId });
    if (hold.status !== 'active') return pfail('conflict', { status: hold.status });
    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const released = await releaseHold(w, { holdId: input.holdId, releasedByStaffMemberId: ctx.actor.userId, lockVersion: hold.lockVersion });
        if (!released.ok) return released;
        await ctx.recordAudit({
          action: 'edit',
          objectType: 'legal_hold',
          objectId: input.holdId,
          details: { phase: 'released', scope_type: hold.scopeType, reason: input.reason },
        });
        return ok({ holdId: input.holdId });
      }),
    );
  },
});

/**
 * ExecuteRetention (26 §5.1, §4.7). Runs as the retention actor; one batch per (policy, target). A target whose
 * owning module has not installed its candidates or erase function yet is reported `not_installed`: the run does
 * not pretend to have deleted anything.
 */
export const ExecuteRetention = defineCommand({
  name: 'platform.ExecuteRetention',
  input: z.object({ asOf: z.iso.datetime({ offset: true }).optional(), maxBatches: z.number().int().min(1).max(200).default(50) }),
  output: z.object({
    asOf: z.string(),
    batches: z.array(z.object({
      categoryCode: z.string(),
      ownerModule: z.string(),
      targetName: z.string(),
      outcome: z.enum(['erased', 'held', 'nothing_due', 'not_installed']),
      candidateCount: z.number().int(),
      heldCount: z.number().int(),
      receiptId: z.uuid().nullable(),
      eventEmitted: z.boolean(),
    })),
    lagDays: z.number().int(),
    lagExceeded: z.boolean(),
  }),
  consequential: false,
  authorize: (actor) => isSystem(actor, 'platform.execute_retention'),
  handler: async (ctx, input) => {
    const asOf = (input.asOf ?? ctx.now) as Instant;
    const policies = await listPublishedPolicies(ctx.tx, 'staff');
    const batches: { categoryCode: string; ownerModule: string; targetName: string; outcome: 'erased' | 'held' | 'nothing_due' | 'not_installed'; candidateCount: number; heldCount: number; receiptId: string | null; eventEmitted: boolean }[] = [];
    let used = 0;
    for (const policy of policies) {
      if (used >= input.maxBatches) break;
      const targets = await enabledTargetsForCategory(ctx.tx, policy.categoryCode);
      for (const target of targets) {
        if (used >= input.maxBatches) break;
        used += 1;
        const run = await runRetentionBatch(ctx.tx, { policyId: policy.policyId, target, asOf });
        if (!run.ok) return run;
        /**
         * The event is withheld only when there is no receipt to name — a batch that erased nothing.
         *
         * It used to be withheld unless `lab_org_id` AND `subject_practitioner_id` were both set, because the
         * generated contract typed both as required `entityId`. A deletion receipt is a tenant's or a
         * practitioner's and never both (`platform.deletion_receipts` declares both columns nullable, and 26 §5.3
         * says "when single-subject"), so that condition was NEVER true: `platform.retention.executed` was never
         * emitted at all, and 15's `MarkContentDeleted`, 21's batch marking and 22's lab notice therefore never
         * ran — C15 erasure stopped at 26's own receipt. 26 §5.3 now marks both fields nullable and the
         * regenerated descriptor accepts them, so the event is emitted for every receipt.
         */
        let eventEmitted = false;
        if (run.value.receiptId !== null) {
          const emitted = await ctx.emit(
            PlatformRetentionExecuted,
            {
              receipt_id: run.value.receiptId,
              category_code: policy.categoryCode,
              owner_module: target.ownerModule,
              lab_org_id: run.value.labOrgId,
              subject_practitioner_id: run.value.subjectPractitionerId,
              object_ids: [],
              row_count: run.value.candidateCount - run.value.heldCount,
            },
            { aggregateId: run.value.receiptId },
          );
          if (!emitted.ok) return emitted;
          eventEmitted = true;
        }
        batches.push({
          categoryCode: policy.categoryCode,
          ownerModule: target.ownerModule,
          targetName: target.targetName,
          outcome: run.value.outcome,
          candidateCount: run.value.candidateCount,
          heldCount: run.value.heldCount,
          receiptId: run.value.receiptId,
          eventEmitted,
        });
      }
    }
    const lagDays = await oldestDueLagDays(ctx.tx);
    const maxLag = await numberParameter({ getParameter: ctx.getParameter }, 'platform.retention_max_lag_days', ctx.now);
    if (!maxLag.ok) return maxLag;
    await ctx.recordAudit({
      action: 'retention_execute',
      objectType: 'retention_run',
      objectId: null,
      details: { as_of: asOf, batch_count: batches.length, lag_days: lagDays, max_lag_days: maxLag.value },
    });
    return ok({ asOf, batches, lagDays, lagExceeded: lagDays > maxLag.value });
  },
});

/** `IsUnderLegalHold` as a command for the erasure paths that run inside another module's transaction. */
export const CheckLegalHold = defineCommand({
  name: 'platform.CheckLegalHold',
  input: z.object({
    scopeType: z.enum(['practitioner', 'lab_org', 'project', 'object', 'category']),
    scopeId: z.uuid().nullable().default(null),
    categoryCode: z.string().nullable().default(null),
  }),
  output: z.object({ isHeld: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor) || isStaffWith(actor, [...ROLES.legalApprover, ...ROLES.dataOwner]),
  handler: async (ctx, input) => ok({ isHeld: await isUnderLegalHold(ctx.tx, input) }),
});
