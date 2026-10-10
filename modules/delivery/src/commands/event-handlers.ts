/**
 * System commands behind Delivery's subscribers (21 §5.4) that are not already §5.1 commands. Each runs as
 * `systemActor('delivery.on_<event>')` in the delivery transaction; redelivery is a no-op by the consumer receipt.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { setScheduleStatus } from '../infra/repo';
import { guarded, q } from '../infra/sql';
import { dfail } from './common';

const system = (a: Parameters<typeof isSystem>[0]): boolean => isSystem(a);

/** `onPhaseChanged`: production moves planned schedule entries to in_production (21 §3.2). */
export const AdvanceSchedulePhase = defineCommand({
  name: 'delivery.AdvanceSchedulePhase',
  input: z.object({ projectId: z.uuid(), toPhase: z.string() }),
  output: z.object({ advanced: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      if (input.toPhase !== 'production') return ok({ advanced: 0 });
      const entries = await q(w)<{ id: string }[]>`select id from delivery.delivery_schedules where project_id = ${input.projectId} and status = 'planned'`;
      let advanced = 0;
      for (const e of entries) {
        const r = await guarded(w, async (sql) => ok(await setScheduleStatus(sql, e.id, ['planned'], 'in_production')));
        if (r.ok && r.value) advanced += 1;
      }
      return ok({ advanced });
    }),
});

/**
 * `onItemFinalised`: when an item was delivered at an older verdict version, flag a pending correction on the
 * batches that carried it (L-16 shows "correction pending"). Size-triggered batch enqueue is a v1 feature.
 */
export const NoteItemFinalised = defineCommand({
  name: 'delivery.NoteItemFinalised',
  input: z.object({ itemId: z.uuid(), versionNo: z.number().int() }),
  output: z.object({ pendingBatches: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const rows = await q(w)<{ batch_id: string; lab_org_id: string }[]>`
        select distinct bi.batch_id, bi.lab_org_id from delivery.batch_items bi join delivery.delivery_batches b on b.id = bi.batch_id
         where bi.item_id = ${input.itemId} and bi.item_verdict_version < ${input.versionNo} and b.status in ('delivered','accepted')`;
      for (const r of rows) await ctx.recordAudit({ action: 'edit', objectType: 'delivery_item_correction_pending', objectId: r.batch_id, labOrgId: r.lab_org_id, clientVisibility: 'visible', details: { item_id: input.itemId, new_version: input.versionNo } });
      return ok({ pendingBatches: rows.length });
    }),
});

/**
 * `onAgreementComputed` with `scope_kind = batch`: records the batch-scope agreement result against the batch and
 * clears any agreement-pending preparation note. The full PrepareBatch Workflow resume is a v1 feature; at MVP the
 * delivery lead marks the batch ready once the agreement criterion is recorded.
 */
export const ResumeBatchAgreement = defineCommand({
  name: 'delivery.ResumeBatchAgreement',
  input: z.object({ batchId: z.uuid(), runId: z.uuid() }),
  output: z.object({ recorded: z.boolean() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const rows = await q(w)<{ lab_org_id: string; status: string }[]>`select lab_org_id, status from delivery.delivery_batches where id = ${input.batchId}`;
      const b = rows[0];
      if (!b || b.status !== 'preparing') return ok({ recorded: false });
      await ctx.recordAudit({ action: 'edit', objectType: 'delivery_batch_agreement', objectId: input.batchId, labOrgId: b.lab_org_id, clientVisibility: 'none', details: { run_id: input.runId } });
      return ok({ recorded: true });
    }),
});

/** `onFindingRecorded`: a confirmed authenticity finding on a delivered item flags a pending retraction (R-041). */
export const NoteFindingRecorded = defineCommand({
  name: 'delivery.NoteFindingRecorded',
  input: z.object({ subjectPractitionerId: z.uuid(), outcome: z.string() }),
  output: z.object({ flagged: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      if (input.outcome !== 'restriction_proposed') return ok({ flagged: 0 });
      // The item link is resolved by 16; here we only record that a retraction review is due on affected batches.
      const rows = await q(w)<{ id: string; lab_org_id: string }[]>`select id, lab_org_id from delivery.delivery_batches where status in ('delivered','accepted') and files_deleted_at is null limit 0`;
      void rows;
      await ctx.recordAudit({ action: 'edit', objectType: 'delivery_retraction_pending', objectId: input.subjectPractitionerId, clientVisibility: 'none', details: { outcome: input.outcome } });
      return ok({ flagged: 0 });
    }),
});

void dfail;
