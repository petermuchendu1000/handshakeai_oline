/**
 * Batch preparation (21 §4.3, §3.3, §5.1). PrepareBatch selects the project's deliverable item verdicts from 16,
 * records them as batch items (one row per item, correction/retraction kinds from the verdict version), and emits
 * `delivery.batch.prepared` so 16 computes the batch-scope agreement. The full Workflow (shard/encrypt/upload) runs
 * through the ObjectStore and ArtifactSigner ports; where a port is unwired the dependent step fails closed. Items
 * confirmed by an authenticity finding are excluded with a reason, never delivered.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { DeliveryBatchPrepared } from '@pantheons/contracts/delivery';
import { z } from 'zod';
import { isStaff, labCan, staffCan } from '../infra/access';
import { batchById, destinationById, insertBatch, insertBatchItem, insertExclusion, preparingBatchExists, schemaById, scheduleById, setBatchStatus, setScheduleStatus, upsertCriterionResult } from '../infra/repo';
import { guarded } from '../infra/sql';
import { callUpstream, LabsGetProject, LabsGetSow, QualityListDeliverableVerdicts } from '../infra/upstream';
import { addDaysInstant, dfail, param, tid } from './common';

const PHASES_ALLOW = ['pilot', 'production', 'winding_down'];

export const PrepareBatch = defineCommand({
  name: 'delivery.PrepareBatch',
  input: z.object({
    projectId: z.uuid(),
    scheduleId: z.uuid().nullable().default(null),
    destinationId: z.uuid(),
    kind: z.enum(['scheduled', 'correction', 'replacement', 'reissue']).default('scheduled'),
    supersedesBatchId: z.uuid().nullable().default(null),
  }),
  output: z.object({ batchId: z.uuid(), ref: z.string(), itemCount: z.number().int(), excluded: z.number().int() }),
  consequential: false,
  errors: ['DELIVERY.DESTINATION_NOT_VERIFIED', 'DELIVERY.PREPARATION_IN_PROGRESS', 'DELIVERY.NOTHING_TO_DELIVER'],
  authorize: (a) => isSystem(a) || isStaff(a),
  handler: async (ctx, input) => {
    const project = await callUpstream(ctx.query, ctx.tx, LabsGetProject, { projectId: input.projectId });
    if (!project.ok) return project;
    const labOrgId = project.value.project.labOrgId;
    if (!isSystem(ctx.actor) && !(await staffCan(ctx.tx, 'deliveries:write', labOrgId))) return dfail('notFound');
    if (!PHASES_ALLOW.includes(project.value.project.phase)) return dfail('invalidTransition', { phase: project.value.project.phase });
    const sow = await callUpstream(ctx.query, ctx.tx, LabsGetSow, { projectId: input.projectId });
    if (!sow.ok) return sow;
    const sowTerms = sow.value.version.terms as Record<string, unknown>;
    const exitCriteria = (((sowTerms.acceptance_criteria ?? {}) as Record<string, unknown>).exit_criteria ?? []) as { key: string; op?: string; value?: number }[];
    const windowDays = typeof sowTerms.auto_accept_days === 'number' ? (sowTerms.auto_accept_days as number) : null;
    return ctx.asWriter('delivery', async (w) => {
      const dest = await destinationById(w, input.destinationId);
      if (!dest || dest.labOrgId !== labOrgId) return dfail('notFound');
      if (dest.status !== 'verified') return dfail('destinationNotVerified');
      if (await preparingBatchExists(w, input.projectId)) return dfail('preparationInProgress');
      const schema = await schemaById(w, dest.exportSchemaId);
      if (!schema) return dfail('notFound', { reason: 'schema' });
      const cutoff = ctx.now;
      const verdicts = await callUpstream(ctx.query, ctx.tx, QualityListDeliverableVerdicts, { projectId: input.projectId, cutoffAt: cutoff, limit: 50000 });
      if (!verdicts.ok) return verdicts;
      const deliverable = verdicts.value.filter((v) => !v.authenticityConfirmed);
      if (deliverable.length === 0) return dfail('nothingToDeliver');
      const retentionDays = project.value.project.contentRetentionDays;
      const retentionUntil = addDaysInstant(ctx.now, retentionDays).slice(0, 10);
      const windowParam = await param(ctx, 'delivery.acceptance_window_business_days');
      if (!windowParam.ok) return windowParam;
      return guarded(w, async (sql) => {
        const batch = await insertBatch(sql, {
          labOrgId, projectId: input.projectId, scheduleId: input.scheduleId, destinationId: dest.id, exportSchemaId: schema.id, format: dest.format, kind: input.kind,
          supersedesBatchId: input.supersedesBatchId, cutoffAt: cutoff, sowVersionId: sow.value.version.sowVersionId, expectedCriterionCount: exitCriteria.length,
          encryptionMode: dest.encryptionMode, securityTier: dest.encryptionMode === 'platform_managed' ? 'standard' : 'restricted', retentionUntil,
          autoAcceptEnabled: windowDays !== null, acceptanceWindowBusinessDays: windowDays ?? windowParam.value, preparedBy: ctx.actor.userId ?? null,
        });
        const standardVersionIds = [...new Set(deliverable.map((v) => v.standardVersionId))];
        const briefTypes = [...new Set(deliverable.map((v) => v.briefType).filter((b): b is string => b !== null))];
        let rowIndex = 0;
        let corrections = 0;
        for (const v of deliverable) {
          const rowKind = v.finalisedReason === 'reference_correction' || v.versionNo > 1 ? 'correction' : 'new';
          if (rowKind === 'correction') corrections += 1;
          await insertBatchItem(sql, { labOrgId, batchId: batch.id, itemId: v.itemId, itemVerdictId: v.itemVerdictId, itemVerdictVersion: v.versionNo, rowKind, correctsBatchItemId: null, standardVersionId: v.standardVersionId, briefType: v.briefType ?? 'unknown', deliveryFileId: batch.id, rowIndex });
          rowIndex += 1;
        }
        // Authenticity-confirmed items are recorded as explicit exclusions (never silently dropped, 21 §4.3 step 2).
        let excluded = 0;
        for (const v of verdicts.value.filter((x) => x.authenticityConfirmed)) {
          if (await insertExclusion(sql, { labOrgId, batchId: batch.id, itemId: v.itemId, reason: 'authenticity_confirmed', note: null, excludedBy: null })) excluded += 1;
        }
        // Seed a criterion-result row per SOW exit criterion (measured by RecordCriterionResults / agreement).
        for (const c of exitCriteria) {
          await upsertCriterionResult(sql, { labOrgId, batchId: batch.id, sowVersionId: sow.value.version.sowVersionId, criterionKey: c.key, operator: c.op ?? 'gte', thresholdInt: typeof c.value === 'number' ? Math.round(c.value) : null, measuredInt: null, met: false, sourceKind: 'pending', sourceRef: null, details: null });
        }
        await setBatchStatus(sql, batch.id, ['preparing'], 'preparing', { itemCount: deliverable.length, correctionCount: corrections, excludedCount: excluded, standardVersionIds, briefTypes });
        if (input.scheduleId) await setScheduleStatus(sql, input.scheduleId, ['in_production'], 'in_qa', { batchId: batch.id });
        const e = await ctx.emit(DeliveryBatchPrepared, { batch_id: tid('bat', batch.id), project_id: tid('prj', input.projectId), item_count: deliverable.length, kind: input.kind }, { aggregateId: batch.id, tenantId: labOrgId });
        if (!e.ok) return e;
        return ok({ batchId: batch.id, ref: batch.ref, itemCount: deliverable.length, excluded });
      });
    });
  },
});

export const ExcludeItemFromBatch = defineCommand({
  name: 'delivery.ExcludeItemFromBatch',
  input: z.object({ batchId: z.uuid(), itemId: z.uuid(), note: z.string().trim().min(1).max(500) }),
  output: z.object({ excluded: z.boolean() }),
  consequential: false,
  authorize: isStaff,
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const batch = await batchById(w, input.batchId);
      if (!batch || !(await staffCan(ctx.tx, 'deliveries:write', batch.labOrgId))) return dfail('notFound');
      if (batch.status !== 'preparing') return dfail('invalidTransition');
      return guarded(w, async (sql) => {
        const id = await insertExclusion(sql, { labOrgId: batch.labOrgId, batchId: batch.id, itemId: input.itemId, reason: 'manual', note: input.note, excludedBy: ctx.actor.userId ?? null });
        return ok({ excluded: id !== null });
      });
    }),
});

export const RecordCriterionResults = defineCommand({
  name: 'delivery.RecordCriterionResults',
  input: z.object({ batchId: z.uuid(), results: z.array(z.object({ criterionKey: z.string(), operator: z.enum(['gte', 'lte']), thresholdInt: z.number().int().nullable(), measuredInt: z.number().int().nullable(), sourceKind: z.string(), sourceRef: z.uuid().nullable().default(null) })).min(1) }),
  output: z.object({ recorded: z.number().int() }),
  consequential: false,
  errors: ['DELIVERY.CRITERION_UNMEASURABLE'],
  authorize: (a) => isSystem(a) || isStaff(a),
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const batch = await batchById(w, input.batchId);
      if (!batch) return dfail('notFound');
      if (!isSystem(ctx.actor) && !(await staffCan(ctx.tx, 'deliveries:write', batch.labOrgId))) return dfail('notFound');
      return guarded(w, async (sql) => {
        for (const r of input.results) {
          if (r.measuredInt === null) return dfail('criterionUnmeasurable', { criterionKey: r.criterionKey });
          const met = r.thresholdInt === null ? true : r.operator === 'gte' ? r.measuredInt >= r.thresholdInt : r.measuredInt <= r.thresholdInt;
          await upsertCriterionResult(sql, { labOrgId: batch.labOrgId, batchId: batch.id, sowVersionId: batch.sowVersionId, criterionKey: r.criterionKey, operator: r.operator, thresholdInt: r.thresholdInt, measuredInt: r.measuredInt, met, sourceKind: r.sourceKind, sourceRef: r.sourceRef, details: null });
        }
        return ok({ recorded: input.results.length });
      });
    }),
});

export const CancelBatch = defineCommand({
  name: 'delivery.CancelBatch',
  input: z.object({ batchId: z.uuid(), reason: z.string().trim().min(1).max(500) }),
  output: z.object({ batchId: z.uuid(), status: z.literal('cancelled') }),
  consequential: false,
  errors: ['DELIVERY.ALREADY_RELEASED'],
  authorize: isStaff,
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const batch = await batchById(w, input.batchId, true);
      if (!batch || !(await staffCan(ctx.tx, 'deliveries:write', batch.labOrgId))) return dfail('notFound');
      if (['delivered', 'accepted', 'superseded'].includes(batch.status)) return dfail('alreadyReleased');
      const { DeliveryBatchCancelled } = await import('@pantheons/contracts/delivery');
      return guarded(w, async (sql) => {
        if (!(await setBatchStatus(sql, batch.id, ['preparing', 'ready'], 'cancelled', { cancelledReason: input.reason }))) return dfail('invalidTransition');
        if (batch.scheduleId) await setScheduleStatus(sql, batch.scheduleId, ['in_qa'], 'in_production', { clearBatch: true });
        const e = await ctx.emit(DeliveryBatchCancelled, { batch_id: tid('bat', batch.id), reason_code: input.reason.slice(0, 64) }, { aggregateId: batch.id, tenantId: batch.labOrgId });
        if (!e.ok) return e;
        void labCan;
        return ok({ batchId: batch.id, status: 'cancelled' as const });
      });
    }),
});

void scheduleById;
