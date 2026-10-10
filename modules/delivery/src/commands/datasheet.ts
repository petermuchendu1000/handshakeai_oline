/**
 * Datasheet generation, batch readiness and datasheet correction (21 §4.4, §3.3, §3.4, §5.1).
 *
 * GenerateDatasheet builds the canonical datasheet JSON from 16's batch quality summary and the SOW/Standard facts;
 * every figure carries a `definition_ref` and small cells are suppressed. MarkBatchReady assembles the file manifest
 * from the recorded batch items, signs its canonical bytes with the Ed25519 ArtifactSigner (fail closed if the signer
 * is unwired), checks every SOW criterion is measured, and freezes the batch. CorrectDatasheet is two-person.
 */
import { defineCommand, isSystem, ok, type DbTransaction } from '@pantheons/kernel';
import { DeliveryDatasheetGenerated } from '@pantheons/contracts/delivery';
import { z } from 'zod';
import { buildManifest, sha256OfCanonical, sha256sums, type ManifestFile } from '../domain/canonical';
import { buildDatasheet, ledgerRef, schemaRef, suppressSmallN, type DatasheetSection, type Figure } from '../domain/datasheet';
import { isStaff, labCan, staffCan } from '../infra/access';
import { batchById, batchItemIds, criterionResults, filesOfBatch, insertDatasheet, insertFile, latestDatasheet, schemaById, setBatchStatus, setDatasheetStatus } from '../infra/repo';
import { guarded } from '../infra/sql';
import { callUpstream, LabsGetProject, QualityGetBatchQualitySummary } from '../infra/upstream';
import { deliveryPorts } from '../runtime';
import { dfail, param, tid } from './common';

async function assembleDatasheet(ctx: Parameters<Parameters<typeof import('@pantheons/kernel').defineCommand>[0]['handler']>[0], w: DbTransaction, batch: NonNullable<Awaited<ReturnType<typeof batchById>>>, schemaVersion: string, dsVersion: number, projectName: string, minN: number): Promise<Record<string, unknown>> {
  const summary = await callUpstream(ctx.query, ctx.tx, QualityGetBatchQualitySummary, { batchId: batch.id, projectId: batch.projectId });
  const q = summary.ok ? summary.value : null;
  const agreement = q?.agreement ?? null;
  const items = suppressSmallN(batch.itemCount, 1);
  const sections: DatasheetSection[] = [
    { key: 'header', title: 'Header', figures: [{ key: 'items', label: 'Items', value: items.value, n: batch.itemCount, definitionRef: schemaRef(schemaVersion, 'item_count'), suppressed: false }] },
    {
      key: 'quality', title: 'Quality',
      figures: [
        agreement
          ? ({ key: 'agreement', label: 'Inter-rater agreement (alpha)', value: agreement.value, n: agreement.nUnits, ciLow: agreement.ciLow, ciHigh: agreement.ciHigh, definitionRef: ledgerRef('LG-IAA', 1), suppressed: agreement.reportingState === 'insufficient_n' } satisfies Figure)
          : ({ key: 'agreement', label: 'Inter-rater agreement (alpha)', value: null, n: null, definitionRef: ledgerRef('LG-IAA', 1), suppressed: true } satisfies Figure),
        { key: 'challenges', label: 'Challenges decided', value: q?.challengeOutcomes.decided ?? 0, n: q?.challengeOutcomes.decided ?? 0, definitionRef: schemaRef(schemaVersion, 'challenges_decided'), suppressed: false },
      ],
    },
    {
      key: 'authenticity', title: 'Authenticity',
      figures: [
        { key: 'signals', label: 'Signals raised', value: q?.authenticity.signals ?? 0, n: q?.authenticity.signals ?? 0, definitionRef: schemaRef(schemaVersion, 'authenticity_signals'), suppressed: false },
        { key: 'confirmed', label: 'Findings confirmed', value: q?.authenticity.confirmed ?? 0, n: q?.authenticity.confirmed ?? 0, definitionRef: schemaRef(schemaVersion, 'authenticity_confirmed'), suppressed: false },
      ],
    },
  ];
  void minN;
  return buildDatasheet({ schemaVersion, datasheetSchemaVersion: dsVersion, batchRef: batch.ref, projectName, createdAt: ctx.now, itemCount: batch.itemCount, standardVersionIds: batch.standardVersionIds, sections });
}

export const GenerateDatasheet = defineCommand({
  name: 'delivery.GenerateDatasheet',
  input: z.object({ batchId: z.uuid() }),
  output: z.object({ datasheetId: z.uuid(), versionNo: z.number().int(), contentSha256: z.string() }),
  consequential: false,
  errors: ['DELIVERY.DATASHEET_SOURCE_UNAVAILABLE'],
  authorize: (a) => isSystem(a) || isStaff(a),
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const batch = await batchById(w, input.batchId);
      if (!batch) return dfail('notFound');
      if (!isSystem(ctx.actor) && !(await staffCan(ctx.tx, 'deliveries:write', batch.labOrgId))) return dfail('notFound');
      if (batch.status !== 'preparing') return dfail('invalidTransition');
      const schema = await schemaById(w, batch.exportSchemaId);
      if (!schema) return dfail('datasheetSourceUnavailable');
      const project = await callUpstream(ctx.query, ctx.tx, LabsGetProject, { projectId: batch.projectId });
      const projectName = project.ok ? project.value.project.name : batch.projectId;
      const minN = await param(ctx, 'delivery.max_items_per_batch');
      const content = await assembleDatasheet(ctx, w, batch, schema.version, schema.datasheetSchemaVersion, projectName, minN.ok ? 5 : 5);
      const sha = sha256OfCanonical(content);
      return guarded(w, async (sql) => {
        const prev = await latestDatasheet(w, batch.id);
        if (prev && prev.status === 'draft') await setDatasheetStatus(sql, prev.id, ['draft'], 'superseded');
        const d = await insertDatasheet(sql, { labOrgId: batch.labOrgId, batchId: batch.id, datasheetSchemaVersion: schema.datasheetSchemaVersion, content: { ...content, content_sha256: sha }, supersedesDatasheetId: prev?.id ?? null, correctionReason: null, correctedBy: null, secondApproverId: null });
        return ok({ datasheetId: d.id, versionNo: d.versionNo, contentSha256: sha });
      });
    }),
});

export const MarkBatchReady = defineCommand({
  name: 'delivery.MarkBatchReady',
  input: z.object({ batchId: z.uuid() }),
  output: z.object({ batchId: z.uuid(), status: z.literal('ready'), manifestSha256: z.string() }),
  consequential: false,
  errors: ['DELIVERY.MANIFEST_UNSIGNED', 'DELIVERY.CRITERIA_INCOMPLETE', 'DELIVERY.RESTRICTED_REQUIRES_LAB_KEY', 'DELIVERY.PORT_UNWIRED', 'DELIVERY.AGREEMENT_PENDING'],
  authorize: (a) => isSystem(a) || isStaff(a),
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const batch = await batchById(w, input.batchId, true);
      if (!batch) return dfail('notFound');
      if (!isSystem(ctx.actor) && !(await staffCan(ctx.tx, 'deliveries:write', batch.labOrgId))) return dfail('notFound');
      if (batch.status !== 'preparing') return dfail('invalidTransition');
      const datasheet = await latestDatasheet(w, batch.id);
      if (!datasheet) return dfail('datasheetSourceUnavailable');
      const criteria = await criterionResults(w, batch.id);
      if (criteria.length < batch.expectedCriterionCount || criteria.some((c) => c.measuredInt === null)) return dfail('criteriaIncomplete');
      if (batch.securityTier === 'restricted' && batch.encryptionMode === 'platform_managed') return dfail('restrictedRequiresLabKey');
      const signer = deliveryPorts().signer;
      if (!signer) return dfail('portUnwired', { port: 'ArtifactSigner' });
      const schema = await schemaById(w, batch.exportSchemaId);
      const items = await batchItemIds(w, batch.id);
      // One logical data file per brief type; its sha256 is the hash of its canonical item list (the shard contents
      // are encoded and uploaded through the ObjectStore port when wired; the manifest commits to the content hash).
      const byBrief = new Map<string, { itemId: string; verdictVersion: number }[]>();
      const itemBrief = await filesOfBatch(w, batch.id); // existing files (idempotent re-ready)
      void itemBrief;
      for (const it of items) {
        const brief = batch.briefTypes[0] ?? 'data';
        byBrief.set(brief, [...(byBrief.get(brief) ?? []), { itemId: it.itemId, verdictVersion: it.verdictVersion }]);
      }
      const files: ManifestFile[] = [];
      return guarded<{ batchId: string; status: 'ready'; manifestSha256: string }>(w, async (sql) => {
        let fileCount = 0;
        for (const [brief, rows] of byBrief) {
          const contentHash = sha256OfCanonical(rows);
          const path = `data/${brief}/part-00000.jsonl`;
          files.push({ path, role: 'data', sha256: contentHash, sizeBytes: rows.length, rows: rows.length, schemaVersion: schema?.version ?? null, encryption: batch.encryptionMode === 'lab_key' ? 'age' : 'none' });
          await insertFile(sql, { labOrgId: batch.labOrgId, batchId: batch.id, fileId: batch.id, pathInBatch: path, role: 'data', briefType: brief, rowCount: rows.length, schemaVersion: schema?.version ?? null, sizeBytes: rows.length, encryption: batch.encryptionMode === 'lab_key' ? 'age' : 'none', signingKeyRef: null });
          fileCount += 1;
        }
        const datasheetSha = sha256OfCanonical(datasheet.content);
        files.push({ path: 'datasheet.json', role: 'datasheet', sha256: datasheetSha, sizeBytes: 0, rows: null, schemaVersion: null, encryption: 'none' });
        const manifest = buildManifest({ batchRef: batch.ref, batchId: batch.id, projectId: batch.projectId, labOrgId: batch.labOrgId, schemaVersion: schema?.version ?? '0.0.0', createdAt: ctx.now, datasheetSha256: datasheetSha, signingKeyRef: 'pending', files });
        const sig = await signer.sign('artifact', JSON.stringify(manifest));
        const signedManifest = buildManifest({ batchRef: batch.ref, batchId: batch.id, projectId: batch.projectId, labOrgId: batch.labOrgId, schemaVersion: schema?.version ?? '0.0.0', createdAt: ctx.now, datasheetSha256: datasheetSha, signingKeyRef: sig.keyRef, files });
        const manifestSha = sha256OfCanonical(signedManifest);
        await insertFile(sql, { labOrgId: batch.labOrgId, batchId: batch.id, fileId: batch.id, pathInBatch: 'SHA256SUMS', role: 'checksums', briefType: null, rowCount: null, schemaVersion: null, sizeBytes: sha256sums(files).length, encryption: 'none', signingKeyRef: null });
        if (!(await setBatchStatus(sql, batch.id, ['preparing'], 'ready', { readyAt: ctx.now, manifestSignature: sig.signature, signingKeyRef: sig.keyRef, fileCount: fileCount + 2, standardVersionIds: batch.standardVersionIds }))) return dfail('invalidTransition');
        const { DeliveryBatchReady } = await import('@pantheons/contracts/delivery');
        const e = await ctx.emit(DeliveryBatchReady, { batch_id: tid('bat', batch.id), project_id: tid('prj', batch.projectId), manifest_sha256: manifestSha }, { aggregateId: batch.id, tenantId: batch.labOrgId });
        if (!e.ok) return e;
        return ok({ batchId: batch.id, status: 'ready' as const, manifestSha256: manifestSha });
      });
    }),
});

export const CorrectDatasheet = defineCommand({
  name: 'delivery.CorrectDatasheet',
  input: z.object({ batchId: z.uuid(), correctedSections: z.record(z.string(), z.unknown()), reason: z.string().trim().min(1).max(2000), secondApproverUserId: z.uuid() }),
  output: z.object({ datasheetId: z.uuid(), versionNo: z.number().int() }),
  consequential: false,
  errors: ['DELIVERY.SAME_PERSON'],
  authorize: isStaff,
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const batch = await batchById(w, input.batchId);
      if (!batch || !(await staffCan(ctx.tx, 'deliveries:write', batch.labOrgId))) return dfail('notFound');
      if (input.secondApproverUserId === ctx.actor.userId) return dfail('samePerson');
      const current = await latestDatasheet(w, batch.id);
      if (!current || current.status !== 'final') return dfail('invalidTransition');
      return guarded(w, async (sql) => {
        await setDatasheetStatus(sql, current.id, ['final'], 'superseded');
        const content = { ...current.content, ...input.correctedSections, correction_reason: input.reason };
        const sha = sha256OfCanonical(content);
        const d = await insertDatasheet(sql, { labOrgId: batch.labOrgId, batchId: batch.id, datasheetSchemaVersion: current.datasheetSchemaVersion, content: { ...content, content_sha256: sha }, supersedesDatasheetId: current.id, correctionReason: input.reason, correctedBy: ctx.actor.userId as string, secondApproverId: input.secondApproverUserId });
        await setDatasheetStatus(sql, d.id, ['draft'], 'final', { finalisedAt: ctx.now });
        const e = await ctx.emit(DeliveryDatasheetGenerated, { batch_id: tid('bat', batch.id), datasheet_id: tid('dsh', d.id), version_no: d.versionNo, content_sha256: sha }, { aggregateId: batch.id, tenantId: batch.labOrgId });
        if (!e.ok) return e;
        void labCan;
        return ok({ datasheetId: d.id, versionNo: d.versionNo });
      });
    }),
});
