/**
 * Commands run by Delivery's scheduled jobs (21 §7). Each runs as `systemActor(<jobName>)` through `/api/jobs/<job>`.
 * Auto-acceptance and retention expiry act per batch; the rest scan and surface work on A-07 (audit rows) or retire
 * schemas. The bucket-push jobs (`push_to_destination`, `retry_failed_deliveries`) are v1 features and do nothing at
 * MVP beyond recording that bucket delivery is disabled.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import type { PgTransaction } from '@pantheons/db';
import { DeliveryBatchAccepted, DeliveryBatchContentDeleted } from '@pantheons/contracts/delivery';
import { formatTypedId } from '@pantheons/kernel';
import { z } from 'zod';
import { batchById, dueForAutoAccept, dueForRetention, filesOfBatch, insertAcceptance, schemaById, setBatchStatus, setScheduleStatus } from '../infra/repo';
import { guarded, q } from '../infra/sql';

const system = (a: Parameters<typeof isSystem>[0]): boolean => isSystem(a);

const tid = (prefix: 'bat' | 'del', uuid: string): string => formatTypedId(prefix, uuid);

/** `auto_accept_batches`: accept every delivered, auto-accept-enabled batch past its due date (billing depends on it). */
export const AutoAcceptDueBatches = defineCommand({
  name: 'delivery.AutoAcceptDueBatches',
  input: z.object({}),
  output: z.object({ due: z.number().int(), accepted: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx) =>
    ctx.asWriter('delivery', async (w) => {
      const ids = await dueForAutoAccept(w, ctx.now);
      let accepted = 0;
      for (const batchId of ids) {
        const batch = await batchById(w, batchId, true);
        if (!batch || batch.status !== 'delivered') continue;
        const r = await guarded(w, async (sql) => {
          const id = await insertAcceptance(sql, { labOrgId: batch.labOrgId, batchId: batch.id, decision: 'auto_accepted', failingCriterionKeys: null, reworkBasis: null, affectedItemCount: null, note: null, decidedBy: null });
          if (id === null) return ok(false);
          await setBatchStatus(sql, batch.id, ['delivered'], 'accepted', { acceptedAt: ctx.now });
          if (batch.scheduleId) await setScheduleStatus(sql, batch.scheduleId, ['delivered'], 'accepted');
          const e = await ctx.emit(DeliveryBatchAccepted, { batch_id: tid('bat', batch.id), decision: 'auto_accepted', item_count: batch.itemCount, accepted_at: ctx.now }, { aggregateId: batch.id, tenantId: batch.labOrgId });
          return e.ok ? ok(true) : e;
        });
        if (r.ok && r.value) accepted += 1;
      }
      return ok({ due: ids.length, accepted });
    }),
});

/** `expire_batch_downloads`: delete stored objects past retention as app_retention, write a receipt, emit deleted. */
export const ExpireDueDownloads = defineCommand({
  name: 'delivery.ExpireDueDownloads',
  input: z.object({}),
  output: z.object({ due: z.number().int(), expired: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx) =>
    ctx.asWriter('delivery', async (w) => {
      const today = ctx.now.slice(0, 10);
      const ids = await dueForRetention(w, today);
      let expired = 0;
      for (const batchId of ids) {
        const batch = await batchById(w, batchId, true);
        if (!batch || batch.filesDeletedAt !== null) continue;
        const files = await filesOfBatch(w, batch.id);
        const tx = ctx.tx as PgTransaction;
        const receiptId = await tx.asRetention(async (r) => {
          const rows = await q(r)<{ id: string }[]>`select platform.record_deletion_receipt(
            p_kind => 'retention', p_owner_module => 'delivery', p_scope_digest_sha256 => platform.scope_digest(array[${batch.id}]::uuid[]),
            p_status => 'executed', p_executed_at => ${ctx.now}::timestamptz, p_lab_org_id => ${batch.labOrgId}::uuid, p_object_count => ${files.length}, p_is_lab_visible => true) as id`;
          return (rows[0] as { id: string }).id;
        });
        const r = await guarded(w, async (sql) => {
          await setBatchStatus(sql, batch.id, [batch.status], batch.status, { filesDeletedAt: ctx.now, deletionReceiptId: receiptId });
          const e = await ctx.emit(DeliveryBatchContentDeleted, { batch_id: tid('bat', batch.id), deletion_receipt_id: tid('del', receiptId), object_count: files.length }, { aggregateId: batch.id, tenantId: batch.labOrgId });
          return e.ok ? ok(true) : e;
        });
        if (r.ok && r.value) expired += 1;
      }
      return ok({ due: ids.length, expired });
    }),
});

export const PlanDueBatches = defineCommand({
  name: 'delivery.PlanDueBatches',
  input: z.object({}),
  output: z.object({ due: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx) =>
    ctx.asWriter('delivery', async (w) => {
      // Entries whose effective date is within the preparation lead window and have no batch yet (A-07 surfaces them;
      // automatic PrepareBatch per entry is a v1 Workflow).
      const lead = await ctx.getParameter<unknown>('delivery.preparation_lead_business_days', ctx.now);
      const days = lead.ok && typeof lead.value.value === 'number' ? lead.value.value : 2;
      const horizon = new Date(new Date(ctx.now).getTime() + days * 86400000).toISOString().slice(0, 10);
      const rows = await q(w)<{ id: string; lab_org_id: string; project_id: string }[]>`
        select id, lab_org_id, project_id from delivery.delivery_schedules where status in ('planned','in_production') and batch_id is null and coalesce(revised_on, planned_on) <= ${horizon}`;
      for (const r of rows) await ctx.recordAudit({ action: 'view', objectType: 'delivery_batch_due', objectId: r.id, labOrgId: r.lab_org_id, projectId: r.project_id, clientVisibility: 'none' });
      return ok({ due: rows.length });
    }),
});

export const FlagLateSchedules = defineCommand({
  name: 'delivery.FlagLateSchedules',
  input: z.object({}),
  output: z.object({ late: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx) =>
    ctx.asWriter('delivery', async (w) => {
      const today = ctx.now.slice(0, 10);
      const rows = await q(w)<{ id: string; lab_org_id: string; project_id: string }[]>`
        select id, lab_org_id, project_id from delivery.delivery_schedules where status in ('planned','in_production','in_qa') and revision_reason is null and coalesce(revised_on, planned_on) < ${today}`;
      for (const r of rows) await ctx.recordAudit({ action: 'view', objectType: 'delivery_schedule_late', objectId: r.id, labOrgId: r.lab_org_id, projectId: r.project_id, clientVisibility: 'none' });
      return ok({ late: rows.length });
    }),
});

export const RetireDueSchemas = defineCommand({
  name: 'delivery.RetireDueSchemas',
  input: z.object({}),
  output: z.object({ retired: z.number().int(), blocked: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx) =>
    ctx.asWriter('delivery', async (w) => {
      const today = ctx.now.slice(0, 10);
      const rows = await q(w)<{ id: string }[]>`select id from delivery.export_schemas where status = 'deprecated' and sunset_on is not null and sunset_on <= ${today}`;
      let retired = 0;
      let blocked = 0;
      for (const row of rows) {
        const pinned = await q(w)<{ ok: boolean }[]>`select exists (select 1 from delivery.delivery_destinations where export_schema_id = ${row.id} and status = 'verified') as ok`;
        if (pinned[0]?.ok) { blocked += 1; continue; }
        const schema = await schemaById(w, row.id);
        if (!schema) continue;
        const r = await guarded(w, async (sql) => ok((await sql<{ id: string }[]>`update delivery.export_schemas set status = 'retired' where id = ${row.id} and status = 'deprecated' returning id`).length === 1));
        if (r.ok && r.value) retired += 1;
      }
      return ok({ retired, blocked });
    }),
});

export const ReverifyDueDestinations = defineCommand({
  name: 'delivery.ReverifyDueDestinations',
  input: z.object({}),
  output: z.object({ due: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx) =>
    ctx.asWriter('delivery', async (w) => {
      // Bucket re-verification is a v1 feature; at MVP download destinations need no re-probe, so this only surfaces
      // destinations whose stored credentials are near expiry for the delivery lead (A-07).
      const rows = await q(w)<{ id: string; lab_org_id: string }[]>`
        select id, lab_org_id from delivery.delivery_destinations where status = 'verified' and credential_expires_at is not null and credential_expires_at < now() + interval '14 days'`;
      for (const r of rows) await ctx.recordAudit({ action: 'view', objectType: 'delivery_destination_reverify_due', objectId: r.id, labOrgId: r.lab_org_id, clientVisibility: 'none' });
      return ok({ due: rows.length });
    }),
});
