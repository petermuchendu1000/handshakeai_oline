/**
 * Delivery repositories (21 §2.2): one function per statement. Rows are read as the actor (RLS applies for labs and
 * staff; writer_delivery and app_system for the system paths). Insert/update only; nothing is deleted (append-only
 * children and never-deleted aggregates, 00 §8.2–§8.3).
 */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, q, type Sql } from './sql';

// ---- Export schemas ---------------------------------------------------------------------------------------------
export interface SchemaRow { id: string; version: string; major: number; status: string; rowSchemas: Record<string, unknown>; datasheetSchemaVersion: number; datasheetFieldDefinitions: Record<string, unknown>; piiLintPassed: boolean; sunsetOn: string | null }
const SCHEMA_COLS = `id, version, major, status, row_schemas as "rowSchemas", datasheet_schema_version as "datasheetSchemaVersion",
  datasheet_field_definitions as "datasheetFieldDefinitions", pii_lint_passed as "piiLintPassed", sunset_on as "sunsetOn"`;

export async function schemaById(tx: DbTransaction, id: string): Promise<SchemaRow | null> {
  const rows = await q(tx).unsafe<SchemaRow[]>(`select ${SCHEMA_COLS} from delivery.export_schemas where id = $1`, [id]);
  return rows[0] ?? null;
}
export async function schemaByVersion(tx: DbTransaction, version: string): Promise<SchemaRow | null> {
  const rows = await q(tx).unsafe<SchemaRow[]>(`select ${SCHEMA_COLS} from delivery.export_schemas where version = $1`, [version]);
  return rows[0] ?? null;
}
export async function insertSchema(sql: Sql, s: { version: string; rowSchemas: Record<string, unknown>; datasheetSchemaVersion: number; datasheetFieldDefinitions: Record<string, unknown>; changelogMd: string; isBreaking: boolean; piiLintPassed: boolean }): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into delivery.export_schemas (version, major, status, row_schemas, datasheet_schema_version, datasheet_field_definitions, pii_lint_passed, changelog_md, is_breaking)
    values (${s.version}, split_part(${s.version}, '.', 1)::int, 'draft', ${sql.json(s.rowSchemas as never)}, ${s.datasheetSchemaVersion}, ${sql.json(s.datasheetFieldDefinitions as never)}, ${s.piiLintPassed}, ${s.changelogMd}, ${s.isBreaking})
    returning id`;
  return (rows[0] as { id: string }).id;
}
export async function publishSchema(sql: Sql, id: string, publishedBy: string, secondApproverId: string): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`update delivery.export_schemas set status = 'published', published_at = now(), published_by = ${publishedBy}, second_approver_id = ${secondApproverId} where id = ${id} and status = 'draft' and pii_lint_passed returning id`;
  return rows.length === 1;
}
export async function deprecateSchema(sql: Sql, id: string, sunsetOn: string): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`update delivery.export_schemas set status = 'deprecated', deprecated_at = now(), sunset_on = ${sunsetOn} where id = ${id} and status = 'published' returning id`;
  return rows.length === 1;
}

// ---- Destinations -----------------------------------------------------------------------------------------------
export interface DestinationRow {
  id: string; labOrgId: string; projectId: string | null; name: string; kind: string; status: string; format: string; exportSchemaId: string;
  encryptionMode: string; recipientPublicKeys: string[] | null; recipientFingerprints: string[] | null; bucketName: string | null; securityTier: string | null;
  requiresSecurityApproval: boolean; securityApprovedBy: string | null; configuredBy: string;
}
const DEST_COLS = `d.id, d.lab_org_id as "labOrgId", d.project_id as "projectId", d.name, d.kind, d.status, d.format, d.export_schema_id as "exportSchemaId",
  d.encryption_mode as "encryptionMode", d.recipient_public_keys as "recipientPublicKeys", d.recipient_fingerprints as "recipientFingerprints",
  d.bucket_name as "bucketName", d.requires_security_approval as "requiresSecurityApproval", d.security_approved_by as "securityApprovedBy", d.configured_by as "configuredBy"`;

export async function destinationById(tx: DbTransaction, id: string): Promise<DestinationRow | null> {
  const rows = await q(tx).unsafe<DestinationRow[]>(`select ${DEST_COLS} from delivery.delivery_destinations d where d.id = $1`, [id]);
  return rows[0] ?? null;
}
export async function destinationsForLab(tx: DbTransaction, labOrgId: string, projectId: string | null): Promise<DestinationRow[]> {
  return q(tx).unsafe<DestinationRow[]>(`select ${DEST_COLS} from delivery.delivery_destinations d where d.lab_org_id = $1 and ($2::uuid is null or d.project_id = $2::uuid) order by d.created_at desc`, [labOrgId, projectId]);
}
export async function insertDestination(sql: Sql, d: { labOrgId: string; projectId: string | null; name: string; kind: string; format: string; exportSchemaId: string; encryptionMode: string; recipientPublicKeys: string[] | null; recipientFingerprints: string[] | null; bucketName: string | null; requiresSecurityApproval: boolean; configuredBy: string }): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into delivery.delivery_destinations (lab_org_id, project_id, name, kind, format, export_schema_id, encryption_mode, recipient_public_keys, recipient_fingerprints, bucket_name, requires_security_approval, configured_by)
    values (${d.labOrgId}, ${d.projectId}, ${d.name}, ${d.kind}, ${d.format}, ${d.exportSchemaId}, ${d.encryptionMode}, ${d.recipientPublicKeys}, ${d.recipientFingerprints}, ${d.bucketName}, ${d.requiresSecurityApproval}, ${d.configuredBy}) returning id`;
  return (rows[0] as { id: string }).id;
}
export async function setDestinationStatus(sql: Sql, id: string, from: readonly string[], to: string, extra: { verifiedAt?: string; lastVerificationError?: string | null; securityApprovedBy?: string } = {}): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update delivery.delivery_destinations set status = ${to},
      verified_at = coalesce(${extra.verifiedAt ?? null}::timestamptz, verified_at),
      last_verification_error = ${extra.lastVerificationError ?? null},
      security_approved_by = coalesce(${extra.securityApprovedBy ?? null}::uuid, security_approved_by),
      security_approved_at = case when ${extra.securityApprovedBy ?? null}::uuid is not null then now() else security_approved_at end
     where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}
export async function destinationInUse(tx: DbTransaction, id: string): Promise<boolean> {
  const rows = await q(tx)<{ ok: boolean }[]>`select exists (select 1 from delivery.delivery_batches where destination_id = ${id} and status in ('preparing','ready')) as ok`;
  return rows[0]?.ok === true;
}

// ---- Schedules --------------------------------------------------------------------------------------------------
export interface ScheduleRow { id: string; labOrgId: string; projectId: string; sowVersionId: string; sequenceNo: number; plannedOn: string; plannedItemCount: number; briefTypes: string[]; status: string; batchId: string | null; revisedOn: string | null; revisionReason: string | null }
const SCH_COLS = `id, lab_org_id as "labOrgId", project_id as "projectId", sow_version_id as "sowVersionId", sequence_no as "sequenceNo", planned_on as "plannedOn",
  planned_item_count as "plannedItemCount", brief_types as "briefTypes", status, batch_id as "batchId", revised_on as "revisedOn", revision_reason as "revisionReason"`;

/**
 * `forUpdate` only ever on a writer handle: `select … for update` needs the UPDATE privilege, which the actor base
 * roles (`anon`, `authenticated`, `app_system`) do not hold on this table, so a lock taken on `ctx.tx` raises
 * `permission denied`. Defaulting to no lock keeps a read path from taking one by accident.
 */
export async function scheduleById(tx: DbTransaction, id: string, forUpdate = false): Promise<ScheduleRow | null> {
  const rows = await q(tx).unsafe<ScheduleRow[]>(`select ${SCH_COLS} from delivery.delivery_schedules where id = $1${forUpdate ? ' for update' : ''}`, [id]);
  return rows[0] ?? null;
}
export async function schedulesForProject(tx: DbTransaction, projectId: string): Promise<ScheduleRow[]> {
  return q(tx).unsafe<ScheduleRow[]>(`select ${SCH_COLS} from delivery.delivery_schedules where project_id = $1 order by sequence_no`, [projectId]);
}
export async function insertSchedule(sql: Sql, s: { labOrgId: string; projectId: string; sowVersionId: string; sequenceNo: number; plannedOn: string; plannedItemCount: number; briefTypes: string[] }): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into delivery.delivery_schedules (lab_org_id, project_id, sow_version_id, sequence_no, planned_on, planned_item_count, brief_types)
    values (${s.labOrgId}, ${s.projectId}, ${s.sowVersionId}, ${s.sequenceNo}, ${s.plannedOn}, ${s.plannedItemCount}, ${s.briefTypes})
    on conflict (project_id, sow_version_id, sequence_no) do nothing returning id`;
  return rows[0]?.id ?? '';
}
export async function setScheduleStatus(sql: Sql, id: string, from: readonly string[], to: string, extra: { batchId?: string | null; clearBatch?: boolean } = {}): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update delivery.delivery_schedules set status = ${to},
      batch_id = case when ${extra.clearBatch ?? false} then null else coalesce(${extra.batchId ?? null}::uuid, batch_id) end
     where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}
export async function reviseSchedule(sql: Sql, id: string, revisedOn: string, reason: string, revisedBy: string): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`update delivery.delivery_schedules set revised_on = ${revisedOn}, revision_reason = ${reason}, revised_by = ${revisedBy} where id = ${id} and status in ('planned','in_production','in_qa') returning id`;
  return rows.length === 1;
}

// ---- Batches ----------------------------------------------------------------------------------------------------
export interface BatchRow {
  id: string; ref: string; labOrgId: string; projectId: string; sequenceNo: number; scheduleId: string | null; destinationId: string; exportSchemaId: string;
  format: string; kind: string; status: string; supersedesBatchId: string | null; cutoffAt: string; sowVersionId: string; expectedCriterionCount: number;
  itemCount: number; standardVersionIds: string[]; briefTypes: string[]; encryptionMode: string; manifestFileId: string | null; manifestSignature: string | null;
  signingKeyRef: string | null; securityTier: string; acceptanceWindowBusinessDays: number | null; acceptanceDueAt: string | null; autoAcceptEnabled: boolean;
  retentionUntil: string; filesDeletedAt: string | null; preparationErrorCode: string | null;
}
const BATCH_COLS = `id, ref, lab_org_id as "labOrgId", project_id as "projectId", sequence_no as "sequenceNo", schedule_id as "scheduleId", destination_id as "destinationId",
  export_schema_id as "exportSchemaId", format, kind, status, supersedes_batch_id as "supersedesBatchId", cutoff_at as "cutoffAt", sow_version_id as "sowVersionId",
  expected_criterion_count as "expectedCriterionCount", item_count as "itemCount", standard_version_ids as "standardVersionIds", brief_types as "briefTypes",
  encryption_mode as "encryptionMode", manifest_file_id as "manifestFileId", manifest_signature as "manifestSignature", signing_key_ref as "signingKeyRef",
  security_tier as "securityTier", acceptance_window_business_days as "acceptanceWindowBusinessDays", acceptance_due_at as "acceptanceDueAt",
  auto_accept_enabled as "autoAcceptEnabled", retention_until as "retentionUntil", files_deleted_at as "filesDeletedAt", preparation_error_code as "preparationErrorCode"`;

const mapBatch = (b: BatchRow): BatchRow => ({ ...b, cutoffAt: iso(b.cutoffAt) as string, acceptanceDueAt: iso(b.acceptanceDueAt) });

export async function batchById(tx: DbTransaction, id: string, forUpdate = false): Promise<BatchRow | null> {
  const rows = await q(tx).unsafe<BatchRow[]>(`select ${BATCH_COLS} from delivery.delivery_batches where id = $1${forUpdate ? ' for update' : ''}`, [id]);
  return rows[0] ? mapBatch(rows[0]) : null;
}
export async function batchesForProject(tx: DbTransaction, projectId: string, statuses: readonly string[] | null): Promise<BatchRow[]> {
  const rows = await q(tx).unsafe<BatchRow[]>(`select ${BATCH_COLS} from delivery.delivery_batches where project_id = $1 and ($2::text[] is null or status = any($2::text[])) order by sequence_no desc`, [projectId, statuses as string[] | null]);
  return rows.map(mapBatch);
}
export async function preparingBatchExists(tx: DbTransaction, projectId: string): Promise<boolean> {
  const rows = await q(tx)<{ ok: boolean }[]>`select exists (select 1 from delivery.delivery_batches where project_id = ${projectId} and status = 'preparing') as ok`;
  return rows[0]?.ok === true;
}
export async function insertBatch(sql: Sql, b: { labOrgId: string; projectId: string; scheduleId: string | null; destinationId: string; exportSchemaId: string; format: string; kind: string; supersedesBatchId: string | null; cutoffAt: string; sowVersionId: string; expectedCriterionCount: number; encryptionMode: string; securityTier: string; retentionUntil: string; autoAcceptEnabled: boolean; acceptanceWindowBusinessDays: number | null; preparedBy: string | null }): Promise<{ id: string; ref: string }> {
  const rows = await sql<{ id: string; ref: string }[]>`
    insert into delivery.delivery_batches (lab_org_id, project_id, sequence_no, schedule_id, destination_id, export_schema_id, format, kind, supersedes_batch_id,
      cutoff_at, sow_version_id, expected_criterion_count, encryption_mode, security_tier, retention_until, auto_accept_enabled, acceptance_window_business_days, prepared_by)
    values (${b.labOrgId}, ${b.projectId}, coalesce((select max(sequence_no) from delivery.delivery_batches where project_id = ${b.projectId}), 0) + 1,
      ${b.scheduleId}, ${b.destinationId}, ${b.exportSchemaId}, ${b.format}, ${b.kind}, ${b.supersedesBatchId}, ${b.cutoffAt}, ${b.sowVersionId},
      ${b.expectedCriterionCount}, ${b.encryptionMode}, ${b.securityTier}, ${b.retentionUntil}, ${b.autoAcceptEnabled}, ${b.acceptanceWindowBusinessDays}, ${b.preparedBy})
    returning id, ref`;
  const r = rows[0] as { id: string; ref: string };
  return r;
}
export async function setBatchStatus(sql: Sql, id: string, from: readonly string[], to: string, extra: Partial<{ itemCount: number; correctionCount: number; retractionCount: number; excludedCount: number; fileCount: number; totalBytes: number; standardVersionIds: string[]; briefTypes: string[]; manifestFileId: string; manifestSignature: string; signingKeyRef: string; readyAt: string; deliveredAt: string; releasedBy: string; acceptanceDueAt: string; acceptedAt: string; supersededByBatchId: string; preparationErrorCode: string | null; cancelledReason: string; filesDeletedAt: string; deletionReceiptId: string; diffSummary: Record<string, unknown> }> = {}): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update delivery.delivery_batches set status = ${to},
      item_count = coalesce(${extra.itemCount ?? null}::int, item_count),
      correction_count = coalesce(${extra.correctionCount ?? null}::int, correction_count),
      retraction_count = coalesce(${extra.retractionCount ?? null}::int, retraction_count),
      excluded_count = coalesce(${extra.excludedCount ?? null}::int, excluded_count),
      file_count = coalesce(${extra.fileCount ?? null}::int, file_count),
      total_bytes = coalesce(${extra.totalBytes ?? null}::bigint, total_bytes),
      standard_version_ids = coalesce(${extra.standardVersionIds ?? null}::uuid[], standard_version_ids),
      brief_types = coalesce(${extra.briefTypes ?? null}::text[], brief_types),
      manifest_file_id = coalesce(${extra.manifestFileId ?? null}::uuid, manifest_file_id),
      manifest_signature = coalesce(${extra.manifestSignature ?? null}, manifest_signature),
      signing_key_ref = coalesce(${extra.signingKeyRef ?? null}, signing_key_ref),
      ready_at = coalesce(${extra.readyAt ?? null}::timestamptz, ready_at),
      delivered_at = coalesce(${extra.deliveredAt ?? null}::timestamptz, delivered_at),
      released_by = coalesce(${extra.releasedBy ?? null}::uuid, released_by),
      released_at = case when ${extra.deliveredAt ?? null}::timestamptz is not null then now() else released_at end,
      acceptance_due_at = coalesce(${extra.acceptanceDueAt ?? null}::timestamptz, acceptance_due_at),
      accepted_at = coalesce(${extra.acceptedAt ?? null}::timestamptz, accepted_at),
      superseded_by_batch_id = coalesce(${extra.supersededByBatchId ?? null}::uuid, superseded_by_batch_id),
      preparation_error_code = ${extra.preparationErrorCode === undefined ? null : extra.preparationErrorCode},
      cancelled_reason = coalesce(${extra.cancelledReason ?? null}, cancelled_reason),
      files_deleted_at = coalesce(${extra.filesDeletedAt ?? null}::timestamptz, files_deleted_at),
      deletion_receipt_id = coalesce(${extra.deletionReceiptId ?? null}::uuid, deletion_receipt_id),
      diff_summary = coalesce(${extra.diffSummary ? sql.json(extra.diffSummary as never) : null}::jsonb, diff_summary)
     where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}

// ---- Files, items, exclusions ----------------------------------------------------------------------------------
export async function insertFile(sql: Sql, f: { labOrgId: string; batchId: string; fileId: string; pathInBatch: string; role: string; briefType: string | null; rowCount: number | null; schemaVersion: string | null; sizeBytes: number; encryption: string; signingKeyRef: string | null }): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into delivery.delivery_files (lab_org_id, batch_id, file_id, path_in_batch, role, brief_type, row_count, schema_version, size_bytes, encryption, signing_key_ref)
    values (${f.labOrgId}, ${f.batchId}, ${f.fileId}, ${f.pathInBatch}, ${f.role}, ${f.briefType}, ${f.rowCount}, ${f.schemaVersion}, ${f.sizeBytes}, ${f.encryption}, ${f.signingKeyRef}) returning id`;
  return (rows[0] as { id: string }).id;
}
export async function filesOfBatch(tx: DbTransaction, batchId: string): Promise<{ id: string; pathInBatch: string; role: string; briefType: string | null; rowCount: number | null; schemaVersion: string | null; sizeBytes: number; encryption: string; fileId: string }[]> {
  return q(tx)<{ id: string; pathInBatch: string; role: string; briefType: string | null; rowCount: number | null; schemaVersion: string | null; sizeBytes: number; encryption: string; fileId: string }[]>`
    select id, path_in_batch as "pathInBatch", role, brief_type as "briefType", row_count as "rowCount", schema_version as "schemaVersion", size_bytes as "sizeBytes", encryption, file_id as "fileId"
      from delivery.delivery_files where batch_id = ${batchId} order by path_in_batch`;
}
export async function insertBatchItem(sql: Sql, i: { labOrgId: string; batchId: string; itemId: string; itemVerdictId: string; itemVerdictVersion: number; rowKind: string; correctsBatchItemId: string | null; standardVersionId: string; briefType: string; deliveryFileId: string; rowIndex: number }): Promise<void> {
  await sql`insert into delivery.batch_items (lab_org_id, batch_id, item_id, item_verdict_id, item_verdict_version, row_kind, corrects_batch_item_id, standard_version_id, brief_type, delivery_file_id, row_index)
    values (${i.labOrgId}, ${i.batchId}, ${i.itemId}, ${i.itemVerdictId}, ${i.itemVerdictVersion}, ${i.rowKind}, ${i.correctsBatchItemId}, ${i.standardVersionId}, ${i.briefType}, ${i.deliveryFileId}, ${i.rowIndex})`;
}
export async function batchItemIds(tx: DbTransaction, batchId: string): Promise<{ itemId: string; itemVerdictId: string; verdictVersion: number }[]> {
  return q(tx)<{ itemId: string; itemVerdictId: string; verdictVersion: number }[]>`
    select item_id as "itemId", item_verdict_id as "itemVerdictId", item_verdict_version as "verdictVersion" from delivery.batch_items where batch_id = ${batchId} and row_kind <> 'retraction' order by row_index`;
}
export async function insertExclusion(sql: Sql, e: { labOrgId: string; batchId: string; itemId: string; reason: string; note: string | null; excludedBy: string | null }): Promise<string | null> {
  const rows = await sql<{ id: string }[]>`
    insert into delivery.batch_item_exclusions (lab_org_id, batch_id, item_id, reason, note, excluded_by)
    values (${e.labOrgId}, ${e.batchId}, ${e.itemId}, ${e.reason}, ${e.note}, ${e.excludedBy}) on conflict (batch_id, item_id) do nothing returning id`;
  return rows[0]?.id ?? null;
}
export async function exclusionItemIds(tx: DbTransaction, batchId: string): Promise<string[]> {
  const rows = await q(tx)<{ item_id: string }[]>`select item_id from delivery.batch_item_exclusions where batch_id = ${batchId}`;
  return rows.map((r) => r.item_id);
}

// ---- Criterion results ------------------------------------------------------------------------------------------
export async function upsertCriterionResult(sql: Sql, c: { labOrgId: string; batchId: string; sowVersionId: string; criterionKey: string; operator: string; thresholdInt: number | null; measuredInt: number | null; met: boolean; sourceKind: string; sourceRef: string | null; details: Record<string, unknown> | null }): Promise<void> {
  await sql`
    insert into delivery.batch_criterion_results (lab_org_id, batch_id, sow_version_id, criterion_key, operator, threshold_int, measured_int, met, source_kind, source_ref, details)
    values (${c.labOrgId}, ${c.batchId}, ${c.sowVersionId}, ${c.criterionKey}, ${c.operator}, ${c.thresholdInt}, ${c.measuredInt}, ${c.met}, ${c.sourceKind}, ${c.sourceRef}, ${c.details ? sql.json(c.details as never) : null})
    on conflict (batch_id, criterion_key) do update set measured_int = excluded.measured_int, met = excluded.met, source_ref = excluded.source_ref, details = excluded.details`;
}
export async function criterionResults(tx: DbTransaction, batchId: string): Promise<{ criterionKey: string; operator: string; thresholdInt: number | null; measuredInt: number | null; met: boolean }[]> {
  return q(tx)<{ criterionKey: string; operator: string; thresholdInt: number | null; measuredInt: number | null; met: boolean }[]>`
    select criterion_key as "criterionKey", operator, threshold_int as "thresholdInt", measured_int as "measuredInt", met from delivery.batch_criterion_results where batch_id = ${batchId} order by criterion_key`;
}

// ---- Datasheets -------------------------------------------------------------------------------------------------
export interface DatasheetRow { id: string; batchId: string; versionNo: number; status: string; datasheetSchemaVersion: number; content: Record<string, unknown>; contentSha256: string | null }
export async function latestDatasheet(tx: DbTransaction, batchId: string): Promise<DatasheetRow | null> {
  const rows = await q(tx)<(DatasheetRow & { content_sha256: string | null })[]>`
    select id, batch_id as "batchId", version_no as "versionNo", status, datasheet_schema_version as "datasheetSchemaVersion", content,
           (content ->> 'content_sha256') as content_sha256
      from delivery.datasheets where batch_id = ${batchId} order by version_no desc limit 1`;
  const r = rows[0];
  return r ? { id: r.id, batchId: r.batchId, versionNo: r.versionNo, status: r.status, datasheetSchemaVersion: r.datasheetSchemaVersion, content: r.content, contentSha256: r.content_sha256 } : null;
}
export async function insertDatasheet(sql: Sql, d: { labOrgId: string; batchId: string; datasheetSchemaVersion: number; content: Record<string, unknown>; supersedesDatasheetId: string | null; correctionReason: string | null; correctedBy: string | null; secondApproverId: string | null }): Promise<{ id: string; versionNo: number }> {
  const rows = await sql<{ id: string; version_no: number }[]>`
    insert into delivery.datasheets (lab_org_id, batch_id, version_no, status, datasheet_schema_version, content, supersedes_datasheet_id, correction_reason, corrected_by, second_approver_id)
    values (${d.labOrgId}, ${d.batchId}, coalesce((select max(version_no) from delivery.datasheets where batch_id = ${d.batchId}), 0) + 1, 'draft', ${d.datasheetSchemaVersion}, ${sql.json(d.content as never)}, ${d.supersedesDatasheetId}, ${d.correctionReason}, ${d.correctedBy}, ${d.secondApproverId})
    returning id, version_no`;
  const r = rows[0] as { id: string; version_no: number };
  return { id: r.id, versionNo: r.version_no };
}
export async function setDatasheetStatus(sql: Sql, id: string, from: readonly string[], to: string, extra: { jsonFileId?: string; mdFileId?: string; pdfFileId?: string | null; finalisedAt?: string } = {}): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update delivery.datasheets set status = ${to}, json_file_id = coalesce(${extra.jsonFileId ?? null}::uuid, json_file_id),
      md_file_id = coalesce(${extra.mdFileId ?? null}::uuid, md_file_id), pdf_file_id = coalesce(${extra.pdfFileId ?? null}::uuid, pdf_file_id),
      finalised_at = coalesce(${extra.finalisedAt ?? null}::timestamptz, finalised_at)
     where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}

// ---- Attempts, acceptances, rework ------------------------------------------------------------------------------
export async function insertAttempt(sql: Sql, a: { labOrgId: string; batchId: string; destinationId: string; attemptNo: number; status: string; triggeredBy: string | null }): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into delivery.delivery_attempts (lab_org_id, batch_id, destination_id, attempt_no, status, triggered_by)
    values (${a.labOrgId}, ${a.batchId}, ${a.destinationId}, ${a.attemptNo}, ${a.status}, ${a.triggeredBy}) returning id`;
  return (rows[0] as { id: string }).id;
}
export async function lastAttemptNo(tx: DbTransaction, batchId: string): Promise<number> {
  const rows = await q(tx)<{ n: number }[]>`select coalesce(max(attempt_no), 0)::int as n from delivery.delivery_attempts where batch_id = ${batchId}`;
  return rows[0]?.n ?? 0;
}
export async function insertAcceptance(sql: Sql, a: { labOrgId: string; batchId: string; decision: string; failingCriterionKeys: string[] | null; reworkBasis: string | null; affectedItemCount: number | null; note: string | null; decidedBy: string | null }): Promise<string | null> {
  const rows = await sql<{ id: string }[]>`
    insert into delivery.batch_acceptances (lab_org_id, batch_id, decision, failing_criterion_keys, rework_basis, affected_item_count, note, decided_by)
    values (${a.labOrgId}, ${a.batchId}, ${a.decision}, ${a.failingCriterionKeys}, ${a.reworkBasis}, ${a.affectedItemCount}, ${a.note}, ${a.decidedBy}) on conflict (batch_id) do nothing returning id`;
  return rows[0]?.id ?? null;
}
export async function insertReworkItems(sql: Sql, labOrgId: string, batchId: string, itemIds: readonly string[]): Promise<void> {
  for (const itemId of new Set(itemIds)) {
    await sql`insert into delivery.batch_rework_items (lab_org_id, batch_id, item_id) values (${labOrgId}, ${batchId}, ${itemId}) on conflict do nothing`;
  }
}
export async function dueForAutoAccept(tx: DbTransaction, nowIso: string): Promise<string[]> {
  const rows = await q(tx)<{ id: string }[]>`select id from delivery.delivery_batches where status = 'delivered' and auto_accept_enabled and acceptance_due_at is not null and acceptance_due_at <= ${nowIso}`;
  return rows.map((r) => r.id);
}
export async function dueForRetention(tx: DbTransaction, today: string): Promise<string[]> {
  const rows = await q(tx)<{ id: string }[]>`select id from delivery.delivery_batches where files_deleted_at is null and retention_until < ${today} and status in ('accepted','delivered','superseded','rework_requested')`;
  return rows.map((r) => r.id);
}
