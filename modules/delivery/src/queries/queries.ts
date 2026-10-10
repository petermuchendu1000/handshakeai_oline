/**
 * Delivery queries (21 §5.2). Reads run in the caller's transaction as the caller (RLS decides rows: tenant
 * `deliveries:read`/`projects:read`, staff `deliveries:read` scoped, system for `GetBatchItemIds`). Lab-facing rows
 * carry only batch metadata, checksums and statuses — never practitioner identity.
 */
import { defineQuery, fail, isSystem, ok, type QueryContext } from '@pantheons/kernel';
import { GetBatch, GetBatchItemIds, GetDatasheet, GetDeliveryControlRoom, GetDeliverySchedule, GetNextDeliveries, ListDeletionCertificates, ListDeliveries, ListDestinations } from '@pantheons/contracts/delivery';
import { datasheetMarkdown } from '../domain/datasheet';
import { isLate } from '../domain/calendar';
import { DELIVERY_ERRORS } from '../domain/errors';
import { iso, q } from '../infra/sql';

const isLab = (a: QueryContext['actor']): boolean => a.kind === 'lab_member';
const isStaff = (a: QueryContext['actor']): boolean => a.kind === 'staff';

async function batchLabOrg(ctx: QueryContext, batchId: string): Promise<{ labOrgId: string; projectId: string } | null> {
  const rows = await q(ctx.tx)<{ lab_org_id: string; project_id: string }[]>`select lab_org_id, project_id from delivery.delivery_batches where id = ${batchId}`;
  return rows[0] ? { labOrgId: rows[0].lab_org_id, projectId: rows[0].project_id } : null;
}

export const getBatchItemIds = defineQuery(GetBatchItemIds, {
  authorize: (a) => isSystem(a) || isLab(a) || isStaff(a),
  handler: async (ctx, input) => {
    const facts = await batchLabOrg(ctx, input.batchId);
    if (!facts) return fail(DELIVERY_ERRORS.notFound);
    const items = await q(ctx.tx)<{ itemId: string; itemVerdictId: string; verdictVersionNo: number }[]>`
      select item_id as "itemId", item_verdict_id as "itemVerdictId", item_verdict_version as "verdictVersionNo" from delivery.batch_items where batch_id = ${input.batchId} and row_kind <> 'retraction' order by row_index`;
    return ok({ batchId: input.batchId, projectId: facts.projectId, labOrgId: facts.labOrgId, items });
  },
});

const BATCH_SELECT = `b.id as "batchId", b.ref, b.kind, b.status, b.format, b.item_count as "itemCount", b.correction_count as "correctionCount",
  b.brief_types as "briefTypes", b.standard_version_ids as "standardVersionIds", b.file_count as "fileCount", b.total_bytes::int as "totalBytes",
  b.manifest_signature as "manifestSha256", b.security_tier as "securityTier", b.delivered_at as "deliveredAt", b.acceptance_due_at as "acceptanceDueAt",
  b.accepted_at as "acceptedAt", b.retention_until as "retentionUntil", b.files_deleted_at as "filesDeletedAt", b.superseded_by_batch_id as "supersededByBatchId",
  b.supersedes_batch_id as "supersedesBatchId", b.preparation_error_code as "preparationErrorCode", b.project_id as "projectId"`;

type RawBatch = Record<string, unknown>;
const mapBatch = (r: RawBatch) => ({
  batchId: r.batchId as string, ref: r.ref as string, kind: r.kind as string, status: r.status as string, format: r.format as string,
  itemCount: r.itemCount as number, correctionCount: r.correctionCount as number, briefTypes: (r.briefTypes as string[]) ?? [], standardVersionIds: (r.standardVersionIds as string[]) ?? [],
  fileCount: r.fileCount as number, totalBytes: Number(r.totalBytes ?? 0), manifestSha256: (r.manifestSha256 as string) ?? null, securityTier: r.securityTier as string,
  deliveredAt: iso(r.deliveredAt as string | null), acceptanceDueAt: iso(r.acceptanceDueAt as string | null), acceptedAt: iso(r.acceptedAt as string | null),
  retentionUntil: r.retentionUntil as string, filesDeletedAt: iso(r.filesDeletedAt as string | null), supersededByBatchId: (r.supersededByBatchId as string) ?? null,
  supersedesBatchId: (r.supersedesBatchId as string) ?? null, preparationErrorCode: (r.preparationErrorCode as string) ?? null, projectId: r.projectId as string,
});

export const listDeliveries = defineQuery(ListDeliveries, {
  authorize: (a) => isLab(a) || isStaff(a),
  handler: async (ctx, input) => {
    const projectId = input.projectId ?? null;
    const labOrgId = input.labOrgId ?? ctx.actor.labOrgId ?? null;
    const destinations = await q(ctx.tx)<RawBatch[]>`
      select d.id as "destinationId", d.name, d.kind, d.status, d.format, case when d.encryption_mode = 'platform_managed' then 'standard' else 'restricted' end as "securityTier",
             (select version from delivery.export_schemas s where s.id = d.export_schema_id) as "exportSchemaVersion"
        from delivery.delivery_destinations d where (${labOrgId}::uuid is null or d.lab_org_id = ${labOrgId}::uuid) and (${projectId}::uuid is null or d.project_id is null or d.project_id = ${projectId}::uuid)
         and d.status <> 'disabled' order by d.created_at desc`;
    const batches = await q(ctx.tx).unsafe<RawBatch[]>(`select ${BATCH_SELECT} from delivery.delivery_batches b where ($1::uuid is null or b.project_id = $1::uuid) and ($2::uuid is null or b.lab_org_id = $2::uuid) order by b.sequence_no desc limit 200`, [projectId, labOrgId]);
    const delivered = batches.filter((b) => ['delivered', 'accepted'].includes(b.status as string)).reduce((s, b) => s + (b.itemCount as number), 0);
    const next = await q(ctx.tx)<{ planned_on: string }[]>`select min(coalesce(revised_on, planned_on)) as planned_on from delivery.delivery_schedules where (${projectId}::uuid is null or project_id = ${projectId}::uuid) and status in ('planned','in_production','in_qa')`;
    return ok({
      destinations: destinations.map((d) => ({ destinationId: d.destinationId as string, name: d.name as string, kind: d.kind as string, status: d.status as string, format: d.format as string, securityTier: d.securityTier as string, exportSchemaVersion: (d.exportSchemaVersion as string) ?? null })),
      batches: batches.map(mapBatch),
      cumulative: { itemsDelivered: delivered, sowPlannedItems: null, nextDeliveryOn: next[0]?.planned_on ?? null },
    });
  },
});

export const getBatch = defineQuery(GetBatch, {
  authorize: (a) => isLab(a) || isStaff(a),
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx).unsafe<RawBatch[]>(`select ${BATCH_SELECT} from delivery.delivery_batches b where b.id = $1`, [input.batchId]);
    if (!rows[0]) return ok(null);
    const criteria = await q(ctx.tx)<{ criterionKey: string; operator: string; thresholdInt: number | null; measuredInt: number | null; met: boolean }[]>`
      select criterion_key as "criterionKey", operator, threshold_int::int as "thresholdInt", measured_int::int as "measuredInt", met from delivery.batch_criterion_results where batch_id = ${input.batchId} order by criterion_key`;
    const files = await q(ctx.tx)<{ pathInBatch: string; role: string; briefType: string | null; rowCount: number | null; sizeBytes: number; encryption: string }[]>`
      select path_in_batch as "pathInBatch", role, brief_type as "briefType", row_count as "rowCount", size_bytes::int as "sizeBytes", encryption from delivery.delivery_files where batch_id = ${input.batchId} order by path_in_batch`;
    const exclusions = await q(ctx.tx)<{ itemId: string; reason: string }[]>`select item_id as "itemId", reason from delivery.batch_item_exclusions where batch_id = ${input.batchId}`;
    const ds = await q(ctx.tx)<{ datasheetId: string; versionNo: number; status: string }[]>`select id as "datasheetId", version_no as "versionNo", status from delivery.datasheets where batch_id = ${input.batchId} order by version_no desc limit 1`;
    return ok({ ...mapBatch(rows[0]), criteria, files: files.map((f) => ({ ...f, sizeBytes: Number(f.sizeBytes) })), exclusions, datasheet: ds[0] ?? null });
  },
});

export const getDatasheet = defineQuery(GetDatasheet, {
  authorize: (a) => isLab(a) || isStaff(a),
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx)<{ id: string; version_no: number; status: string; content: Record<string, unknown> }[]>`
      select id, version_no, status, content from delivery.datasheets where batch_id = ${input.batchId} and status in ('final','draft') order by case status when 'final' then 0 else 1 end, version_no desc limit 1`;
    const r = rows[0];
    if (!r) return ok(null);
    return ok({ datasheetId: r.id, versionNo: r.version_no, status: r.status, content: r.content, markdown: datasheetMarkdown(r.content) });
  },
});

export const getDeliverySchedule = defineQuery(GetDeliverySchedule, {
  authorize: (a) => isLab(a) || isStaff(a),
  handler: async (ctx, input) => {
    const today = ctx.now.slice(0, 10);
    const rows = await q(ctx.tx)<{ entryId: string; sequenceNo: number; plannedOn: string; revisedOn: string | null; revisionReason: string | null; plannedItemCount: number; briefTypes: string[]; status: string; batchId: string | null }[]>`
      select id as "entryId", sequence_no as "sequenceNo", planned_on as "plannedOn", revised_on as "revisedOn", revision_reason as "revisionReason",
             planned_item_count as "plannedItemCount", brief_types as "briefTypes", status, batch_id as "batchId"
        from delivery.delivery_schedules where project_id = ${input.projectId} order by sequence_no`;
    return ok(rows.map((r) => ({ ...r, late: ['planned', 'in_production', 'in_qa'].includes(r.status) && isLate(today, r.revisedOn ?? r.plannedOn) })));
  },
});

export const getNextDeliveries = defineQuery(GetNextDeliveries, {
  authorize: (a) => isLab(a) || isStaff(a),
  handler: async (ctx, input) => {
    const labOrgId = input.labOrgId ?? ctx.actor.labOrgId ?? null;
    const projects = await q(ctx.tx)<{ project_id: string }[]>`select distinct project_id from delivery.delivery_schedules where (${labOrgId}::uuid is null or lab_org_id = ${labOrgId}::uuid)`;
    const out = [];
    for (const p of projects) {
      const next = await q(ctx.tx)<{ planned_on: string | null; status: string | null }[]>`
        select coalesce(revised_on, planned_on) as planned_on, status from delivery.delivery_schedules where project_id = ${p.project_id} and status in ('planned','in_production','in_qa') order by coalesce(revised_on, planned_on) limit 1`;
      const awaiting = await q(ctx.tx)<{ batchId: string; ref: string; acceptanceDueAt: string | null }[]>`
        select id as "batchId", ref, acceptance_due_at as "acceptanceDueAt" from delivery.delivery_batches where project_id = ${p.project_id} and status = 'delivered' order by acceptance_due_at nulls last`;
      out.push({ projectId: p.project_id, nextDeliveryOn: next[0]?.planned_on ?? null, nextStatus: next[0]?.status ?? null, awaitingAcceptance: awaiting.map((a) => ({ ...a, acceptanceDueAt: iso(a.acceptanceDueAt) })) });
    }
    return ok(out);
  },
});

export const listDestinations = defineQuery(ListDestinations, {
  authorize: (a) => isLab(a) || isStaff(a),
  handler: async (ctx, input) => {
    const labOrgId = input.labOrgId ?? ctx.actor.labOrgId ?? null;
    const rows = await q(ctx.tx)<{ destinationId: string; name: string; kind: string; status: string; format: string; encryption_mode: string; recipientFingerprints: string[] | null; requiresSecurityApproval: boolean; securityApprovedBy: string | null; lastVerificationError: string | null }[]>`
      select id as "destinationId", name, kind, status, format, encryption_mode, recipient_fingerprints as "recipientFingerprints",
             requires_security_approval as "requiresSecurityApproval", security_approved_by as "securityApprovedBy", last_verification_error as "lastVerificationError"
        from delivery.delivery_destinations where (${labOrgId}::uuid is null or lab_org_id = ${labOrgId}::uuid) and (${input.projectId ?? null}::uuid is null or project_id = ${input.projectId ?? null}::uuid) order by created_at desc`;
    return ok(rows.map((r) => ({ destinationId: r.destinationId, name: r.name, kind: r.kind, status: r.status, format: r.format, securityTier: r.encryption_mode === 'platform_managed' ? 'standard' : 'restricted', recipientFingerprints: r.recipientFingerprints, requiresSecurityApproval: r.requiresSecurityApproval, securityApproved: r.securityApprovedBy !== null, lastVerificationError: r.lastVerificationError })));
  },
});

export const getDeliveryControlRoom = defineQuery(GetDeliveryControlRoom, {
  authorize: isStaff,
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx)<{ status: string; n: number }[]>`select status, count(*)::int as n from delivery.delivery_batches where (${input.projectId ?? null}::uuid is null or project_id = ${input.projectId ?? null}::uuid) group by status`;
    const byStatus: Record<string, number> = {};
    for (const r of rows) byStatus[r.status] = r.n;
    const preparingErrors = await q(ctx.tx)<{ batchId: string; ref: string; preparationErrorCode: string }[]>`select id as "batchId", ref, preparation_error_code as "preparationErrorCode" from delivery.delivery_batches where status = 'preparing' and preparation_error_code is not null`;
    const today = ctx.now.slice(0, 10);
    const late = await q(ctx.tx)<{ entryId: string; projectId: string; plannedOn: string }[]>`
      select id as "entryId", project_id as "projectId", coalesce(revised_on, planned_on) as "plannedOn" from delivery.delivery_schedules
       where status in ('planned','in_production','in_qa') and revision_reason is null and coalesce(revised_on, planned_on) < ${today}`;
    const failed = await q(ctx.tx)<{ destinationId: string; name: string; lastVerificationError: string | null }[]>`select id as "destinationId", name, last_verification_error as "lastVerificationError" from delivery.delivery_destinations where status = 'failed'`;
    return ok({ byStatus, preparingErrors, lateEntriesWithoutReason: late, failedDestinations: failed });
  },
});

export const listDeletionCertificates = defineQuery(ListDeletionCertificates, {
  authorize: (a) => isLab(a) || isStaff(a),
  handler: async (ctx, input) => {
    const labOrgId = input.labOrgId ?? ctx.actor.labOrgId ?? null;
    const rows = await q(ctx.tx)<{ batchId: string; ref: string; filesDeletedAt: string; deletionReceiptId: string | null }[]>`
      select id as "batchId", ref, files_deleted_at as "filesDeletedAt", deletion_receipt_id as "deletionReceiptId" from delivery.delivery_batches
       where files_deleted_at is not null and (${labOrgId}::uuid is null or lab_org_id = ${labOrgId}::uuid) and (${input.projectId ?? null}::uuid is null or project_id = ${input.projectId ?? null}::uuid) order by files_deleted_at desc`;
    return ok(rows.map((r) => ({ batchId: r.batchId, ref: r.ref, filesDeletedAt: iso(r.filesDeletedAt) as string, deletionReceiptId: r.deletionReceiptId })));
  },
});
