/**
 * Release, redelivery and download (21 §4.5, §4.6, §5.1). DeliverBatch moves a ready batch to delivered, finalises
 * the datasheet in the same transaction, sets the acceptance due date from the SOW window in business days, and emits
 * `delivery.batch.delivered` (22 sends S-30.1 and the signed webhook). Bucket push is a v1 feature, off at MVP, so
 * only download/api deliver here. RequestBatchDownload returns a short-lived signed URL through the ObjectStore port
 * (fail closed when unwired); Restricted downloads need recent MFA, and mobile downloads are disabled.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { DeliveryBatchDelivered, DeliveryDatasheetGenerated } from '@pantheons/contracts/delivery';
import { z } from 'zod';
import { addBusinessDaysInstant } from '../domain/calendar';
import { sha256OfCanonical } from '../domain/canonical';
import { hasRecentMfa, isLabMember, isStaff, labCan, staffCan } from '../infra/access';
import { batchById, destinationById, filesOfBatch, insertAttempt, lastAttemptNo, latestDatasheet, setBatchStatus, setDatasheetStatus, setScheduleStatus } from '../infra/repo';
import { guarded } from '../infra/sql';
import { deliveryPorts } from '../runtime';
import { dfail, param, tid } from './common';

export const DeliverBatch = defineCommand({
  name: 'delivery.DeliverBatch',
  input: z.object({ batchId: z.uuid() }),
  output: z.object({ batchId: z.uuid(), status: z.literal('delivered'), acceptanceDueAt: z.string() }),
  consequential: false,
  errors: ['DELIVERY.DESTINATION_FAILED', 'DELIVERY.FEATURE_OFF'],
  authorize: (a) => isSystem(a) || isStaff(a),
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const batch = await batchById(w, input.batchId, true);
      if (!batch) return dfail('notFound');
      if (!isSystem(ctx.actor) && !(await staffCan(ctx.tx, 'deliveries:write', batch.labOrgId))) return dfail('notFound');
      if (batch.status !== 'ready') return dfail('invalidTransition');
      const dest = await destinationById(w, batch.destinationId);
      if (!dest || dest.status !== 'verified') return dfail('destinationNotVerified');
      if (dest.kind !== 'download' && !deliveryPorts().bucketDestinationsEnabled) return dfail('featureOff', { kind: dest.kind });
      const datasheet = await latestDatasheet(w, batch.id);
      if (!datasheet) return dfail('datasheetSourceUnavailable');
      const windowDays = batch.acceptanceWindowBusinessDays ?? (await (async () => { const p = await param(ctx, 'delivery.acceptance_window_business_days'); return p.ok ? p.value : 10; })());
      const dueAt = addBusinessDaysInstant(ctx.now, windowDays);
      return guarded(w, async (sql) => {
        if (dest.kind !== 'download') {
          const attemptNo = (await lastAttemptNo(w, batch.id)) + 1;
          await insertAttempt(sql, { labOrgId: batch.labOrgId, batchId: batch.id, destinationId: dest.id, attemptNo, status: 'running', triggeredBy: ctx.actor.userId ?? null });
        }
        if (!(await setBatchStatus(sql, batch.id, ['ready'], 'delivered', { deliveredAt: ctx.now, ...(ctx.actor.userId ? { releasedBy: ctx.actor.userId } : {}), acceptanceDueAt: dueAt }))) return dfail('invalidTransition');
        await setDatasheetStatus(sql, datasheet.id, ['draft'], 'final', { finalisedAt: ctx.now });
        if (batch.scheduleId) await setScheduleStatus(sql, batch.scheduleId, ['in_qa', 'rework'], 'delivered');
        const dg = await ctx.emit(DeliveryDatasheetGenerated, { batch_id: tid('bat', batch.id), datasheet_id: tid('dsh', datasheet.id), version_no: datasheet.versionNo, content_sha256: sha256OfCanonical(datasheet.content) }, { aggregateId: batch.id, tenantId: batch.labOrgId });
        if (!dg.ok) return dg;
        const e = await ctx.emit(
          DeliveryBatchDelivered,
          { batch_id: tid('bat', batch.id), project_id: tid('prj', batch.projectId), ref: batch.ref, item_count: batch.itemCount, schema_version: batch.exportSchemaId, standard_version_ids: batch.standardVersionIds.map((s) => tid('std', s)), manifest_sha256: sha256OfCanonical({ k: batch.manifestSignature }), acceptance_due_at: dueAt },
          { aggregateId: batch.id, tenantId: batch.labOrgId },
        );
        if (!e.ok) return e;
        return ok({ batchId: batch.id, status: 'delivered' as const, acceptanceDueAt: dueAt });
      });
    }),
});

export const RetryDelivery = defineCommand({
  name: 'delivery.RetryDelivery',
  input: z.object({ batchId: z.uuid() }),
  output: z.object({ batchId: z.uuid(), attemptNo: z.number().int() }),
  consequential: false,
  errors: ['DELIVERY.FEATURE_OFF'],
  authorize: (a) => isSystem(a) || isStaff(a) || isLabMember(a),
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const batch = await batchById(w, input.batchId);
      if (!batch) return dfail('notFound');
      if (isLabMember(ctx.actor) && (ctx.actor.labOrgId !== batch.labOrgId || !(await labCan(ctx.tx, batch.labOrgId, 'deliveries:configure', batch.projectId)))) return dfail('notFound');
      if (isStaff(ctx.actor) && !(await staffCan(ctx.tx, 'deliveries:write', batch.labOrgId))) return dfail('notFound');
      if (!deliveryPorts().bucketDestinationsEnabled) return dfail('featureOff', { reason: 'bucket_push_disabled_at_mvp' });
      return guarded(w, async (sql) => {
        const attemptNo = (await lastAttemptNo(w, batch.id)) + 1;
        await insertAttempt(sql, { labOrgId: batch.labOrgId, batchId: batch.id, destinationId: batch.destinationId, attemptNo, status: 'running', triggeredBy: ctx.actor.userId ?? null });
        return ok({ batchId: batch.id, attemptNo });
      });
    }),
});

export const RequestBatchDownload = defineCommand({
  name: 'delivery.RequestBatchDownload',
  input: z.object({ batchId: z.uuid(), path: z.string().trim().min(1).max(300), isMobile: z.boolean().default(false) }),
  output: z.object({ url: z.string(), ttlSeconds: z.number().int() }),
  consequential: false,
  errors: ['DELIVERY.RETENTION_EXPIRED', 'DELIVERY.MOBILE_DOWNLOAD_DISABLED', 'DELIVERY.REAUTH_REQUIRED', 'DELIVERY.PORT_UNWIRED'],
  authorize: (a) => isLabMember(a) || isStaff(a),
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const batch = await batchById(w, input.batchId);
      if (!batch) return dfail('notFound');
      if (isLabMember(ctx.actor) && (ctx.actor.labOrgId !== batch.labOrgId || !(await labCan(ctx.tx, batch.labOrgId, 'deliveries:export', batch.projectId)))) return dfail('notFound');
      if (isStaff(ctx.actor) && !(await staffCan(ctx.tx, 'deliveries:read', batch.labOrgId))) return dfail('notFound');
      if (batch.filesDeletedAt !== null) return dfail('retentionExpired');
      if (input.isMobile) return dfail('mobileDownloadDisabled');
      const restricted = batch.securityTier === 'restricted';
      const ttlKey = restricted ? 'delivery.download_url_ttl_seconds_restricted' : 'delivery.download_url_ttl_seconds';
      const ttl = await param(ctx, ttlKey);
      if (!ttl.ok) return ttl;
      if (restricted) {
        const maxAge = await param(ctx, 'delivery.restricted_reauth_max_age_seconds');
        if (!maxAge.ok) return maxAge;
        if (!(await hasRecentMfa(ctx.tx, maxAge.value))) return dfail('reauthRequired');
      }
      const store = deliveryPorts().objectStore;
      if (!store) return dfail('portUnwired', { port: 'ObjectStore' });
      const files = await filesOfBatch(w, batch.id);
      if (!files.some((f) => f.pathInBatch === input.path)) return dfail('notFound', { reason: 'path_not_in_batch' });
      const url = await store.createSignedDownloadUrl(deliveryPorts().bucket, `${batch.id}/${input.path}`, { ttlSeconds: ttl.value, ...(input.path.split('/').pop() ? { downloadName: input.path.split('/').pop() as string } : {}) });
      // Every signed-URL issuance is audited and mirrored to L-19 (21 §2.5).
      await ctx.recordAudit({ action: 'download', objectType: 'delivery_batch', objectId: batch.id, labOrgId: batch.labOrgId, projectId: batch.projectId, clientVisibility: 'visible', details: { path: input.path, security_tier: batch.securityTier } });
      return ok({ url, ttlSeconds: ttl.value });
    }),
});
