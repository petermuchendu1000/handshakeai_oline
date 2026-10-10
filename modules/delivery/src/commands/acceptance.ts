/**
 * Acceptance, rework, auto-acceptance and supersession (21 §3.3, §4.7, §4.8, §5.1). AcceptBatch and RequestBatchRework
 * need `deliveries:decide`; AutoAcceptBatch is the job at the acceptance due date. Rework emits
 * `delivery.batch.rework_requested` (16 opens the Referee rework per failing criterion). SupersedeBatch marks a
 * delivered or accepted batch superseded by its reissue/replacement.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { DeliveryBatchAccepted, DeliveryBatchReworkRequested, DeliveryBatchSuperseded } from '@pantheons/contracts/delivery';
import { z } from 'zod';
import { isLabMember, isStaff, labCan, staffCan } from '../infra/access';
import { batchById, insertAcceptance, insertReworkItems, setBatchStatus, setScheduleStatus } from '../infra/repo';
import { guarded } from '../infra/sql';
import { dfail, tid } from './common';

export const AcceptBatch = defineCommand({
  name: 'delivery.AcceptBatch',
  input: z.object({ batchId: z.uuid(), decision: z.enum(['accepted', 'accepted_with_note']).default('accepted'), note: z.string().trim().max(2000).optional() }),
  output: z.object({ batchId: z.uuid(), status: z.literal('accepted') }),
  consequential: false,
  errors: ['DELIVERY.NOT_DELIVERED', 'DELIVERY.ALREADY_DECIDED', 'DELIVERY.REASON_REQUIRED'],
  authorize: isLabMember,
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const batch = await batchById(w, input.batchId, true);
      if (!batch || ctx.actor.labOrgId !== batch.labOrgId || !(await labCan(ctx.tx, batch.labOrgId, 'deliveries:decide', batch.projectId))) return dfail('notFound');
      if (batch.status !== 'delivered') return dfail('notDelivered');
      // `accepted_with_note` must carry a note: `ck_batch_acceptances__note_required` wants
      // `char_length(btrim(note)) >= 1`. The input makes `note` optional and `.trim()`s it, so both an omitted note
      // and a whitespace-only one reached the constraint, aborting the transaction so the lab member saw
      // `DELIVERY.INTERNAL {"sqlstate":"25P02"}` instead of being told a note is required. RequestRework already
      // guards its own `basis === 'other'` arm of the same constraint; this is the other arm.
      if (input.decision === 'accepted_with_note' && (input.note ?? '').length === 0) return dfail('reasonRequired', { field: 'note' });
      return guarded(w, async (sql) => {
        const id = await insertAcceptance(sql, { labOrgId: batch.labOrgId, batchId: batch.id, decision: input.decision, failingCriterionKeys: null, reworkBasis: null, affectedItemCount: null, note: input.note ?? null, decidedBy: ctx.actor.userId ?? null });
        if (id === null) return dfail('alreadyDecided');
        if (!(await setBatchStatus(sql, batch.id, ['delivered'], 'accepted', { acceptedAt: ctx.now }))) return dfail('invalidTransition');
        if (batch.scheduleId) await setScheduleStatus(sql, batch.scheduleId, ['delivered'], 'accepted');
        const e = await ctx.emit(DeliveryBatchAccepted, { batch_id: tid('bat', batch.id), decision: input.decision, item_count: batch.itemCount, accepted_at: ctx.now }, { aggregateId: batch.id, tenantId: batch.labOrgId });
        if (!e.ok) return e;
        return ok({ batchId: batch.id, status: 'accepted' as const });
      });
    }),
});

export const AutoAcceptBatch = defineCommand({
  name: 'delivery.AutoAcceptBatch',
  input: z.object({ batchId: z.uuid() }),
  output: z.object({ batchId: z.uuid(), accepted: z.boolean() }),
  consequential: false,
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const batch = await batchById(w, input.batchId, true);
      if (!batch) return dfail('notFound');
      if (batch.status !== 'delivered' || !batch.autoAcceptEnabled || batch.acceptanceDueAt === null || batch.acceptanceDueAt > ctx.now) return ok({ batchId: batch.id, accepted: false });
      return guarded(w, async (sql) => {
        const id = await insertAcceptance(sql, { labOrgId: batch.labOrgId, batchId: batch.id, decision: 'auto_accepted', failingCriterionKeys: null, reworkBasis: null, affectedItemCount: null, note: null, decidedBy: null });
        if (id === null) return ok({ batchId: batch.id, accepted: false });
        if (!(await setBatchStatus(sql, batch.id, ['delivered'], 'accepted', { acceptedAt: ctx.now }))) return dfail('invalidTransition');
        if (batch.scheduleId) await setScheduleStatus(sql, batch.scheduleId, ['delivered'], 'accepted');
        const e = await ctx.emit(DeliveryBatchAccepted, { batch_id: tid('bat', batch.id), decision: 'auto_accepted', item_count: batch.itemCount, accepted_at: ctx.now }, { aggregateId: batch.id, tenantId: batch.labOrgId });
        if (!e.ok) return e;
        return ok({ batchId: batch.id, accepted: true });
      });
    }),
});

export const RequestBatchRework = defineCommand({
  name: 'delivery.RequestBatchRework',
  input: z.object({
    batchId: z.uuid(),
    failingCriterionKeys: z.array(z.string()).default([]),
    basis: z.enum(['criteria', 'other']).default('criteria'),
    itemIds: z.array(z.uuid()).max(50000).default([]),
    allItems: z.boolean().default(false),
    note: z.string().trim().max(2000).optional(),
  }),
  output: z.object({ batchId: z.uuid(), status: z.literal('rework_requested') }),
  consequential: false,
  errors: ['DELIVERY.NOT_DELIVERED', 'DELIVERY.REWORK_BASIS_REQUIRED', 'DELIVERY.ALREADY_DECIDED'],
  authorize: isLabMember,
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const batch = await batchById(w, input.batchId, true);
      if (!batch || ctx.actor.labOrgId !== batch.labOrgId || !(await labCan(ctx.tx, batch.labOrgId, 'deliveries:decide', batch.projectId))) return dfail('notFound');
      if (batch.status !== 'delivered') return dfail('notDelivered');
      if (input.basis === 'criteria' && input.failingCriterionKeys.length === 0) return dfail('reworkBasisRequired');
      if (input.basis === 'other' && !input.note) return dfail('reworkBasisRequired');
      if (!input.allItems && input.itemIds.length === 0) return dfail('reworkBasisRequired', { reason: 'no_items' });
      return guarded(w, async (sql) => {
        const id = await insertAcceptance(sql, { labOrgId: batch.labOrgId, batchId: batch.id, decision: 'rework_requested', failingCriterionKeys: input.failingCriterionKeys, reworkBasis: input.basis, affectedItemCount: input.allItems ? batch.itemCount : input.itemIds.length, note: input.note ?? null, decidedBy: ctx.actor.userId ?? null });
        if (id === null) return dfail('alreadyDecided');
        await insertReworkItems(sql, batch.labOrgId, batch.id, input.itemIds);
        if (!(await setBatchStatus(sql, batch.id, ['delivered'], 'rework_requested'))) return dfail('invalidTransition');
        if (batch.scheduleId) await setScheduleStatus(sql, batch.scheduleId, ['delivered'], 'rework');
        const e = await ctx.emit(DeliveryBatchReworkRequested, { batch_id: tid('bat', batch.id), failing_criterion_keys: input.failingCriterionKeys, affected_item_count: input.allItems ? batch.itemCount : input.itemIds.length }, { aggregateId: batch.id, tenantId: batch.labOrgId });
        if (!e.ok) return e;
        return ok({ batchId: batch.id, status: 'rework_requested' as const });
      });
    }),
});

export const SupersedeBatch = defineCommand({
  name: 'delivery.SupersedeBatch',
  input: z.object({ batchId: z.uuid(), supersededByBatchId: z.uuid(), reason: z.string().trim().min(1).max(500) }),
  output: z.object({ batchId: z.uuid(), status: z.literal('superseded') }),
  consequential: false,
  authorize: isStaff,
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const batch = await batchById(w, input.batchId, true);
      if (!batch || !(await staffCan(ctx.tx, 'deliveries:write', batch.labOrgId))) return dfail('notFound');
      if (!['accepted', 'delivered', 'rework_requested'].includes(batch.status)) return dfail('invalidTransition');
      const replacement = await batchById(w, input.supersededByBatchId);
      if (!replacement || replacement.projectId !== batch.projectId) return dfail('notFound', { reason: 'replacement' });
      return guarded(w, async (sql) => {
        if (!(await setBatchStatus(sql, batch.id, ['accepted', 'delivered', 'rework_requested'], 'superseded', { supersededByBatchId: replacement.id, cancelledReason: input.reason, diffSummary: { reason: input.reason } }))) return dfail('invalidTransition');
        const e = await ctx.emit(DeliveryBatchSuperseded, { batch_id: tid('bat', batch.id), superseded_by_batch_id: tid('bat', replacement.id), kind: replacement.kind, diff_summary: { item_count: replacement.itemCount } }, { aggregateId: batch.id, tenantId: batch.labOrgId });
        if (!e.ok) return e;
        return ok({ batchId: batch.id, status: 'superseded' as const });
      });
    }),
});
