/**
 * SQL for the brief-type registry, configurations, item imports and items (15 §2.2, §3.1, §3.2, §3.4, §3.5).
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction, Instant } from '@pantheons/kernel';
import { at, CONFIG_COLUMNS, ITEM_COLUMNS, toConfig, toItem, type ConfigRow, type ItemRow, type RawRow } from './rows';

const CONFIG_FROM = `work.brief_config_versions c join work.brief_type_versions v on v.id = c.brief_type_version_id join work.brief_types t on t.id = c.brief_type_id`;

export async function findConfig(tx: DbTransaction, configId: string): Promise<ConfigRow | null> {
  const sql = sqlOf(tx);
  const rows = await sql<RawRow[]>`select ${sql.unsafe(CONFIG_COLUMNS)} from ${sql.unsafe(CONFIG_FROM)} where c.id = ${configId}`;
  return rows[0] ? toConfig(rows[0]) : null;
}

/** The published configuration of a scope and type (the one new reservations pin, §3.4). */
export async function publishedConfig(tx: DbTransaction, scopeType: ConfigRow['scopeType'], scopeId: string, briefTypeId: string): Promise<ConfigRow | null> {
  const sql = sqlOf(tx);
  const rows = await sql<RawRow[]>`
    select ${sql.unsafe(CONFIG_COLUMNS)} from ${sql.unsafe(CONFIG_FROM)}
     where c.scope_type = ${scopeType} and c.scope_id = ${scopeId} and c.brief_type_id = ${briefTypeId} and c.status = 'published'`;
  return rows[0] ? toConfig(rows[0]) : null;
}

export async function configsOfScope(tx: DbTransaction, scopeType: ConfigRow['scopeType'], scopeId: string): Promise<ConfigRow[]> {
  const sql = sqlOf(tx);
  const rows = await sql<RawRow[]>`select ${sql.unsafe(CONFIG_COLUMNS)} from ${sql.unsafe(CONFIG_FROM)} where c.scope_type = ${scopeType} and c.scope_id = ${scopeId} order by c.brief_type_id, c.version_no`;
  return rows.map(toConfig);
}

export async function configsByRelease(tx: DbTransaction, standardReleaseId: string, status: ConfigRow['status']): Promise<ConfigRow[]> {
  const sql = sqlOf(tx);
  const rows = await sql<RawRow[]>`select ${sql.unsafe(CONFIG_COLUMNS)} from ${sql.unsafe(CONFIG_FROM)} where c.standard_release_id = ${standardReleaseId} and c.status = ${status}`;
  return rows.map(toConfig);
}

export async function nextConfigVersionNo(tx: DbTransaction, scopeType: string, scopeId: string, briefTypeId: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`
    select coalesce(max(version_no), 0)::int + 1 as n from work.brief_config_versions where scope_type = ${scopeType} and scope_id = ${scopeId} and brief_type_id = ${briefTypeId}`;
  return Number(rows[0]?.n ?? 1);
}

export interface NewConfig {
  readonly labOrgId: string | null;
  readonly scopeType: ConfigRow['scopeType'];
  readonly scopeId: string;
  readonly briefTypeId: string;
  readonly briefTypeVersionId: string;
  readonly versionNo: number;
  readonly config: Record<string, unknown>;
  readonly configSchemaVersion: number;
  readonly configSha256: string;
  readonly clauseIds: readonly string[];
  readonly validatedStandardVersionId: string | null;
  readonly estimateMinSeconds: number;
  readonly estimateMaxSeconds: number;
  readonly idleHoldMinutes: number | null;
  readonly mobileOk: boolean;
  readonly requiresAttestation: boolean;
  readonly allowDeviceCache: boolean;
  readonly authoringsPerItem: number;
}

export async function insertConfig(w: DbTransaction, c: NewConfig): Promise<string> {
  const sql = sqlOf(w);
  const rows = await sql<{ id: string }[]>`
    insert into work.brief_config_versions (lab_org_id, scope_type, scope_id, brief_type_id, brief_type_version_id, version_no, config,
      config_schema_version, config_sha256, clause_ids, validated_standard_version_id, estimate_min_seconds, estimate_max_seconds,
      idle_hold_minutes, mobile_ok, requires_attestation, allow_device_cache, authorings_per_item)
    values (${c.labOrgId}, ${c.scopeType}, ${c.scopeId}, ${c.briefTypeId}, ${c.briefTypeVersionId}, ${c.versionNo}, ${sql.json(c.config as never)},
      ${c.configSchemaVersion}, ${c.configSha256}, ${c.clauseIds as string[]}, ${c.validatedStandardVersionId}, ${c.estimateMinSeconds},
      ${c.estimateMaxSeconds}, ${c.idleHoldMinutes}, ${c.mobileOk}, ${c.requiresAttestation}, ${c.allowDeviceCache}, ${c.authoringsPerItem})
    returning id`;
  return rows[0]?.id as string;
}

export async function setConfigStatus(
  w: DbTransaction,
  configId: string,
  from: readonly ConfigRow['status'][],
  patch: { status: ConfigRow['status']; changeClass?: string; publishedAt?: Instant; publishedBy?: string | null; effectiveAt?: Instant; standardReleaseId?: string | null; decisionRecordId?: string | null },
): Promise<boolean> {
  const rows = await sqlOf(w)`
    update work.brief_config_versions set status = ${patch.status},
           change_class = coalesce(${patch.changeClass ?? null}, change_class),
           published_at = coalesce(${patch.publishedAt ?? null}::timestamptz, published_at),
           published_by = coalesce(${patch.publishedBy ?? null}::uuid, published_by),
           effective_at = coalesce(${patch.effectiveAt ?? null}::timestamptz, effective_at),
           standard_release_id = coalesce(${patch.standardReleaseId ?? null}::uuid, standard_release_id),
           decision_record_id = coalesce(${patch.decisionRecordId ?? null}::uuid, decision_record_id)
     where id = ${configId} and status = any(${from as string[]}) returning id`;
  return rows.length > 0;
}

export async function queuedItemsUsingConfig(tx: DbTransaction, configId: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`select count(*)::int as n from work.items where brief_config_version_id = ${configId} and status = 'queued'`;
  return Number(rows[0]?.n ?? 0);
}

// ---- brief types and plugin versions ------------------------------------------------------------------------

export interface BriefTypeRow {
  readonly id: string;
  readonly code: string;
  readonly uiLabelKey: string;
  readonly allowedPurposes: readonly string[];
  readonly mobileCapable: boolean;
  readonly currentVersionId: string | null;
  readonly availableFrom: 'mvp' | 'v1' | 'v2';
  readonly status: 'active' | 'deprecated' | 'retired';
}

export async function briefTypes(tx: DbTransaction): Promise<BriefTypeRow[]> {
  const rows = await sqlOf(tx)<RawRow[]>`select id, code, ui_label_key, allowed_purposes, mobile_capable, current_version_id, available_from, status from work.brief_types order by code`;
  return rows.map((r) => ({
    id: r['id'] as string,
    code: r['code'] as string,
    uiLabelKey: r['ui_label_key'] as string,
    allowedPurposes: r['allowed_purposes'] as string[],
    mobileCapable: Boolean(r['mobile_capable']),
    currentVersionId: (r['current_version_id'] as string | null) ?? null,
    availableFrom: r['available_from'] as BriefTypeRow['availableFrom'],
    status: r['status'] as BriefTypeRow['status'],
  }));
}

export interface PluginVersionRow {
  readonly id: string;
  readonly briefTypeId: string;
  readonly code: string;
  readonly version: string;
  readonly major: number;
  readonly pluginSha256: string;
  readonly status: 'registered' | 'active' | 'deprecated' | 'retired';
  readonly rendererKey: string;
  readonly validatorKey: string;
  readonly capabilities: readonly string[];
}

export async function pluginVersions(tx: DbTransaction): Promise<PluginVersionRow[]> {
  const rows = await sqlOf(tx)<RawRow[]>`
    select v.id, v.brief_type_id, t.code, v.version, v.major, v.plugin_sha256, v.status, v.renderer_key, v.validator_key, v.capabilities
      from work.brief_type_versions v join work.brief_types t on t.id = v.brief_type_id order by t.code, v.major, v.version`;
  return rows.map((r) => ({
    id: r['id'] as string,
    briefTypeId: r['brief_type_id'] as string,
    code: r['code'] as string,
    version: r['version'] as string,
    major: Number(r['major']),
    pluginSha256: String(r['plugin_sha256']).trim(),
    status: r['status'] as PluginVersionRow['status'],
    rendererKey: r['renderer_key'] as string,
    validatorKey: r['validator_key'] as string,
    capabilities: (r['capabilities'] as string[]) ?? [],
  }));
}

export async function insertPluginVersion(
  w: DbTransaction,
  p: { briefTypeId: string; version: string; pluginSha256: string; contentSchema: unknown; configSchema: unknown; answerSchema: unknown; measures: unknown; questionKinds: readonly string[]; artefactKinds: readonly string[]; anchorKinds: readonly string[]; capabilities: readonly string[]; rendererKey: string; validatorKey: string; release: string },
): Promise<string> {
  const sql = sqlOf(w);
  const rows = await sql<{ id: string }[]>`
    insert into work.brief_type_versions (brief_type_id, version, plugin_sha256, content_schema, config_schema, answer_schema, measures,
      question_kinds, artefact_kinds, anchor_kinds, capabilities, renderer_key, validator_key, release, status)
    values (${p.briefTypeId}, ${p.version}, ${p.pluginSha256}, ${sql.json(p.contentSchema as never)}, ${sql.json(p.configSchema as never)},
      ${sql.json(p.answerSchema as never)}, ${sql.json(p.measures as never)}, ${p.questionKinds as string[]}, ${p.artefactKinds as string[]},
      ${p.anchorKinds as string[]}, ${p.capabilities as string[]}, ${p.rendererKey}, ${p.validatorKey}, ${p.release}, 'registered')
    returning id`;
  return rows[0]?.id as string;
}

export async function setPluginVersionStatus(w: DbTransaction, id: string, from: string, to: string): Promise<boolean> {
  const rows = await sqlOf(w)`update work.brief_type_versions set status = ${to} where id = ${id} and status = ${from} returning id`;
  return rows.length > 0;
}

export async function setCurrentVersion(w: DbTransaction, briefTypeId: string, versionId: string): Promise<void> {
  await sqlOf(w)`update work.brief_types set current_version_id = ${versionId} where id = ${briefTypeId}`;
}

export async function publishedConfigsOfVersion(tx: DbTransaction, versionId: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`select count(*)::int as n from work.brief_config_versions where brief_type_version_id = ${versionId} and status in ('published','scheduled')`;
  return Number(rows[0]?.n ?? 0);
}

// ---- item imports and items ---------------------------------------------------------------------------------

export interface ImportRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly projectId: string;
  readonly engagementId: string;
  readonly briefConfigVersionId: string;
  readonly source: 'upload' | 'api' | 'bucket';
  readonly sourceFileId: string | null;
  readonly idempotencyKey: string;
  readonly status: 'received' | 'validating' | 'completed' | 'completed_with_errors' | 'failed';
  readonly rowCount: number;
  readonly acceptedCount: number;
  readonly rejectedCount: number;
  readonly failureCode: string | null;
  readonly startedAt: Instant | null;
  readonly completedAt: Instant | null;
  readonly errorReportFileId: string | null;
}

const toImport = (r: RawRow): ImportRow => ({
  id: r['id'] as string,
  labOrgId: r['lab_org_id'] as string,
  projectId: r['project_id'] as string,
  engagementId: r['engagement_id'] as string,
  briefConfigVersionId: r['brief_config_version_id'] as string,
  source: r['source'] as ImportRow['source'],
  sourceFileId: (r['source_file_id'] as string | null) ?? null,
  idempotencyKey: r['idempotency_key'] as string,
  status: r['status'] as ImportRow['status'],
  rowCount: Number(r['row_count']),
  acceptedCount: Number(r['accepted_count']),
  rejectedCount: Number(r['rejected_count']),
  failureCode: (r['failure_code'] as string | null) ?? null,
  startedAt: at(r['started_at'] as Date | null),
  completedAt: at(r['completed_at'] as Date | null),
  errorReportFileId: (r['error_report_file_id'] as string | null) ?? null,
});

export async function findImport(tx: DbTransaction, importId: string, lock = false): Promise<ImportRow | null> {
  const sql = sqlOf(tx);
  const rows = lock
    ? await sql<RawRow[]>`select * from work.item_imports where id = ${importId} for update`
    : await sql<RawRow[]>`select * from work.item_imports where id = ${importId}`;
  return rows[0] ? toImport(rows[0]) : null;
}

export async function findImportByKey(tx: DbTransaction, labOrgId: string, key: string): Promise<ImportRow | null> {
  const rows = await sqlOf(tx)<RawRow[]>`select * from work.item_imports where lab_org_id = ${labOrgId} and idempotency_key = ${key}`;
  return rows[0] ? toImport(rows[0]) : null;
}

export async function insertImport(
  w: DbTransaction,
  i: { labOrgId: string; projectId: string; engagementId: string; briefConfigVersionId: string; source: ImportRow['source']; sourceFileId: string | null; apiKeyId: string | null; idempotencyKey: string; rowCount: number },
): Promise<ImportRow> {
  const rows = await sqlOf(w)<RawRow[]>`
    insert into work.item_imports (lab_org_id, project_id, engagement_id, brief_config_version_id, source, source_file_id, api_key_id, idempotency_key, row_count)
    values (${i.labOrgId}, ${i.projectId}, ${i.engagementId}, ${i.briefConfigVersionId}, ${i.source}, ${i.sourceFileId}, ${i.apiKeyId}, ${i.idempotencyKey}, ${i.rowCount})
    returning *`;
  return toImport(rows[0] as RawRow);
}

export async function updateImport(
  w: DbTransaction,
  id: string,
  from: readonly ImportRow['status'][],
  patch: { status: ImportRow['status']; acceptedCount?: number; rejectedCount?: number; rowCount?: number; failureCode?: string | null; startedAt?: Instant; completedAt?: Instant | null },
): Promise<boolean> {
  const rows = await sqlOf(w)`
    update work.item_imports set status = ${patch.status},
           accepted_count = coalesce(${patch.acceptedCount ?? null}::int, accepted_count),
           rejected_count = coalesce(${patch.rejectedCount ?? null}::int, rejected_count),
           row_count = coalesce(${patch.rowCount ?? null}::int, row_count),
           failure_code = ${patch.status === 'failed' ? (patch.failureCode ?? 'WORK.IMPORT_FILE_UNREADABLE') : null},
           started_at = coalesce(${patch.startedAt ?? null}::timestamptz, started_at),
           completed_at = coalesce(${patch.completedAt ?? null}::timestamptz, completed_at)
     where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length > 0;
}

export async function findItemByExternalRef(tx: DbTransaction, labOrgId: string, projectId: string, externalRef: string): Promise<ItemRow | null> {
  const sql = sqlOf(tx);
  const rows = await sql<RawRow[]>`select ${sql.unsafe(ITEM_COLUMNS)} from work.items i where i.lab_org_id = ${labOrgId} and i.project_id = ${projectId} and i.external_ref = ${externalRef}`;
  return rows[0] ? toItem(rows[0]) : null;
}

/**
 * The item of a PLATFORM pool (`pool_type` in (`qualification`,`calibration`)) carrying this content hash.
 *
 * `findItemByExternalRef` cannot serve that pool: `uq_items__external_ref` is keyed on
 * `(lab_org_id, project_id, external_ref)` and a platform-set row has null in the first two, so the index
 * constrains nothing there (15 §2.2 tenant rule). `content_sha256` is the identity that survives — it is
 * computed over the canonical manifest and kept even after content deletion "as proof" (§2.2) — so it is what
 * makes `work.AddQualificationItems` idempotent beyond the 24-hour life of a `platform.idempotency_keys` claim.
 */
export async function findPoolItemByContentSha(tx: DbTransaction, poolType: ItemRow['poolType'], poolId: string, contentSha256: string): Promise<ItemRow | null> {
  const sql = sqlOf(tx);
  const rows = await sql<RawRow[]>`
    select ${sql.unsafe(ITEM_COLUMNS)} from work.items i
     where i.lab_org_id is null and i.pool_type = ${poolType} and i.pool_id = ${poolId} and i.content_sha256 = ${contentSha256}`;
  return rows[0] ? toItem(rows[0]) : null;
}

export interface NewItem {
  readonly labOrgId: string | null;
  readonly poolType: ItemRow['poolType'];
  readonly poolId: string;
  readonly projectId: string | null;
  readonly engagementId: string | null;
  readonly itemImportId: string | null;
  readonly externalRef: string | null;
  readonly briefTypeId: string;
  readonly briefConfigVersionId: string;
  readonly contentManifest: Record<string, unknown>;
  readonly contentSchemaVersion: number;
  readonly contentSha256: string;
  readonly protectedCategory: string | null;
  readonly contentNoteKey: string | null;
  readonly authoringsRequired: number;
  readonly priority: number;
}

export async function insertItem(w: DbTransaction, i: NewItem): Promise<string> {
  const sql = sqlOf(w);
  const rows = await sql<{ id: string }[]>`
    insert into work.items (lab_org_id, pool_type, pool_id, project_id, engagement_id, item_import_id, external_ref, brief_type_id,
      brief_config_version_id, content_manifest, content_schema_version, content_sha256, protected_category, content_note_key, authorings_required, priority)
    values (${i.labOrgId}, ${i.poolType}, ${i.poolId}, ${i.projectId}, ${i.engagementId}, ${i.itemImportId}, ${i.externalRef}, ${i.briefTypeId},
      ${i.briefConfigVersionId}, ${sql.json(i.contentManifest as never)}, ${i.contentSchemaVersion}, ${i.contentSha256}, ${i.protectedCategory},
      ${i.contentNoteKey}, ${i.authoringsRequired}, ${i.priority})
    returning id`;
  return rows[0]?.id as string;
}

export async function setItemStatus(w: DbTransaction, itemId: string, from: readonly string[], to: string, extra: { withdrawnReason?: string } = {}): Promise<boolean> {
  const rows = await sqlOf(w)`
    update work.items set status = ${to},
           withdrawn_reason = case when ${to} = 'withdrawn' then ${extra.withdrawnReason ?? null} else withdrawn_reason end,
           withdrawn_at = case when ${to} = 'withdrawn' then now() else withdrawn_at end
     where id = ${itemId} and status = any(${from as string[]}) returning id`;
  return rows.length > 0;
}

export async function itemsOfImport(tx: DbTransaction, importId: string): Promise<string[]> {
  const rows = await sqlOf(tx)<{ id: string }[]>`select id from work.items where item_import_id = ${importId}`;
  return rows.map((r) => r.id);
}

/** Recomputes `brief_queue_counts` for one engagement (job `work.refresh_brief_queue_counts`, AP13 as-of). */
export async function refreshQueueCounts(w: DbTransaction, engagementId: string, now: Instant): Promise<number> {
  const rows = await sqlOf(w)`
    insert into work.brief_queue_counts (engagement_id, lab_org_id, brief_type_id, ready_count, in_progress_count, as_of)
    select i.engagement_id, i.lab_org_id, i.brief_type_id,
           coalesce(sum(case when i.status = 'queued' then i.authorings_required - i.authorings_reserved else 0 end), 0)::int,
           coalesce(sum(i.authorings_reserved), 0)::int, ${now}
      from work.items i where i.engagement_id = ${engagementId} and i.pool_type = 'engagement'
     group by i.engagement_id, i.lab_org_id, i.brief_type_id
    on conflict (engagement_id, brief_type_id) do update
      set ready_count = excluded.ready_count, in_progress_count = excluded.in_progress_count, as_of = excluded.as_of
    returning id`;
  return rows.length;
}

export async function engagementsWithItems(tx: DbTransaction, limit: number): Promise<string[]> {
  const rows = await sqlOf(tx)<{ engagement_id: string }[]>`
    select distinct engagement_id from work.items where pool_type = 'engagement' and engagement_id is not null limit ${limit}`;
  return rows.map((r) => r.engagement_id);
}
