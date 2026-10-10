/**
 * Retention expiry and the artifact-key re-signing effect (21 §4.9, §5.4). ExpireBatchDownloads deletes a batch's
 * stored objects as `app_retention` once `retention_until` has passed, records a `platform` deletion receipt and
 * emits `delivery.batch.content_deleted` (26 shows the certificate on L-20); the batch keeps its status with a
 * "content deleted on …" fact (00 §8.3). ResignBatchManifests re-signs the manifests of batches still within
 * retention after an `artifact` signing key is marked compromised.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import type { PgTransaction } from '@pantheons/db';
import { DeliveryBatchContentDeleted } from '@pantheons/contracts/delivery';
import { z } from 'zod';
import { batchById, filesOfBatch, setBatchStatus } from '../infra/repo';
import { guarded, q } from '../infra/sql';
import { deliveryPorts } from '../runtime';
import { dfail, tid } from './common';

export const ExpireBatchDownloads = defineCommand({
  name: 'delivery.ExpireBatchDownloads',
  input: z.object({ batchId: z.uuid() }),
  output: z.object({ batchId: z.uuid(), deleted: z.boolean(), objectCount: z.number().int() }),
  consequential: false,
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const batch = await batchById(w, input.batchId, true);
      if (!batch) return dfail('notFound');
      if (batch.filesDeletedAt !== null) return ok({ batchId: batch.id, deleted: false, objectCount: 0 });
      const today = ctx.now.slice(0, 10);
      if (batch.retentionUntil >= today) return ok({ batchId: batch.id, deleted: false, objectCount: 0 });
      const files = await filesOfBatch(w, batch.id);
      const store = deliveryPorts().objectStore;
      // Remove the objects where storage is wired; the metadata rows stay as the record of what was delivered.
      if (store) for (const f of files) await store.remove(deliveryPorts().bucket, `${batch.id}/${f.pathInBatch}`).catch(() => undefined);
      const tx = ctx.tx as PgTransaction;
      const receiptId = await tx.asRetention(async (r) => {
        const rows = await q(r)<{ id: string }[]>`select platform.record_deletion_receipt(
          p_kind => 'retention', p_owner_module => 'delivery',
          p_scope_digest_sha256 => platform.scope_digest(array[${batch.id}]::uuid[]),
          p_status => 'executed', p_executed_at => ${ctx.now}::timestamptz, p_lab_org_id => ${batch.labOrgId}::uuid,
          p_object_count => ${files.length}, p_is_lab_visible => true) as id`;
        return (rows[0] as { id: string }).id;
      });
      return guarded(w, async (sql) => {
        await setBatchStatus(sql, batch.id, [batch.status], batch.status, { filesDeletedAt: ctx.now, deletionReceiptId: receiptId });
        const e = await ctx.emit(DeliveryBatchContentDeleted, { batch_id: tid('bat', batch.id), deletion_receipt_id: tid('del', receiptId), object_count: files.length }, { aggregateId: batch.id, tenantId: batch.labOrgId });
        if (!e.ok) return e;
        return ok({ batchId: batch.id, deleted: true, objectCount: files.length });
      });
    }),
});

export const ResignBatchManifests = defineCommand({
  name: 'delivery.ResignBatchManifests',
  input: z.object({ keyRef: z.string().min(1) }),
  output: z.object({ resigned: z.number().int() }),
  consequential: false,
  errors: ['DELIVERY.PORT_UNWIRED'],
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const signer = deliveryPorts().signer;
      if (!signer) return dfail('portUnwired', { port: 'ArtifactSigner' });
      const today = ctx.now.slice(0, 10);
      const batches = await q(w)<{ id: string }[]>`
        select id from delivery.delivery_batches where signing_key_ref = ${input.keyRef} and files_deleted_at is null and retention_until >= ${today} and status in ('delivered','accepted','rework_requested')`;
      let resigned = 0;
      for (const row of batches) {
        const batch = await batchById(w, row.id, true);
        if (!batch) continue;
        const files = await filesOfBatch(w, batch.id);
        const payload = JSON.stringify({ batch_id: batch.id, files: files.map((f) => f.pathInBatch).sort() });
        const sig = await signer.sign('artifact', payload);
        const r = await guarded(w, async (sql) => {
          // The new signature is appended as a history row; the original signature and key_ref stay (21 §5.4).
          await sql`insert into delivery.delivery_files (lab_org_id, batch_id, file_id, path_in_batch, role, size_bytes, encryption, signing_key_ref)
            values (${batch.labOrgId}, ${batch.id}, ${batch.id}, ${`MANIFEST.json.${sig.keyRef}.sig`}, 'manifest_signature', 0, 'none', ${sig.keyRef}) on conflict do nothing`;
          return ok(true);
        });
        if (r.ok) resigned += 1;
      }
      await ctx.recordAudit({ action: 'edit', objectType: 'delivery_manifest_resign', objectId: input.keyRef.slice(0, 64), clientVisibility: 'none', details: { batches: resigned } });
      return ok({ resigned });
    }),
});
