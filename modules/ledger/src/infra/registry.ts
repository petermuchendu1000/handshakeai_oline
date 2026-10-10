/**
 * SQL for the metric registry (20 §2.2): metric definitions, definition versions and method versions. One function
 * per statement; reads run in the caller's role (RLS), writes take a writer_ledger transaction.
 */
import type { DbTransaction } from '@pantheons/kernel';
import type { MetricComponent, VersionFields } from '../domain/definition';
import { iso, sql, str } from './sql';

export interface DefinitionRow {
  id: string;
  key: string;
  slug: string;
  name: string;
  group_key: string;
  commitment_ids: string[];
  owner_user_id: string;
  status: 'draft' | 'live_internal' | 'published' | 'retired';
  current_version_id: string | null;
  first_published_quarter: string | null;
  retired_reason: string | null;
  successor_definition_id: string | null;
  display_order: number;
  lock_version: number;
  updated_at: string;
}

const DEF_COLS = `id, key, slug, name, group_key, commitment_ids, owner_user_id, status, current_version_id, first_published_quarter,
  retired_reason, successor_definition_id, display_order, lock_version, updated_at`;

function def(r: unknown): DefinitionRow {
  const row = r as DefinitionRow;
  return { ...row, updated_at: iso(row.updated_at)! };
}

export async function findDefinition(tx: DbTransaction, id: string): Promise<DefinitionRow | null> {
  const rows = await sql(tx).unsafe(`select ${DEF_COLS} from ledger.metric_definitions where id = $1`, [id]);
  return rows[0] ? def(rows[0]) : null;
}

export async function findDefinitionByKey(tx: DbTransaction, keyOrSlug: string): Promise<DefinitionRow | null> {
  const rows = await sql(tx).unsafe(`select ${DEF_COLS} from ledger.metric_definitions where key = $1 or slug = $1`, [keyOrSlug]);
  return rows[0] ? def(rows[0]) : null;
}

export async function listDefinitions(tx: DbTransaction, statuses?: readonly DefinitionRow['status'][]): Promise<DefinitionRow[]> {
  const rows = statuses
    ? await sql(tx).unsafe(`select ${DEF_COLS} from ledger.metric_definitions where status = any ($1::text[]) order by group_key, display_order, key`, [statuses as never])
    : await sql(tx).unsafe(`select ${DEF_COLS} from ledger.metric_definitions order by group_key, display_order, key`);
  return rows.map(def);
}

export async function insertDefinition(
  w: DbTransaction,
  d: { key: string; slug: string; name: string; groupKey: string; commitmentIds: readonly string[]; ownerUserId: string; displayOrder: number },
): Promise<DefinitionRow> {
  const rows = await sql(w).unsafe(
    `insert into ledger.metric_definitions (key, slug, name, group_key, commitment_ids, owner_user_id, display_order)
     values ($1,$2,$3,$4,$5::text[],$6,$7) returning ${DEF_COLS}`,
    [d.key, d.slug, d.name, d.groupKey, d.commitmentIds as never, d.ownerUserId, d.displayOrder],
  );
  return def(rows[0]);
}

export async function updateDefinition(
  w: DbTransaction,
  id: string,
  from: readonly DefinitionRow['status'][],
  patch: Partial<{ status: DefinitionRow['status']; currentVersionId: string; firstPublishedQuarter: string; retiredReason: string; successorId: string | null }>,
): Promise<DefinitionRow | null> {
  const rows = await sql(w).unsafe(
    `update ledger.metric_definitions set
        status = coalesce($3, status),
        current_version_id = coalesce($4::uuid, current_version_id),
        first_published_quarter = coalesce($5, first_published_quarter),
        retired_reason = coalesce($6, retired_reason),
        successor_definition_id = coalesce($7::uuid, successor_definition_id),
        lock_version = lock_version + 1
      where id = $1 and status = any ($2::text[]) returning ${DEF_COLS}`,
    [id, from as never, patch.status ?? null, patch.currentVersionId ?? null, patch.firstPublishedQuarter ?? null, patch.retiredReason ?? null, patch.successorId ?? null],
  );
  return rows[0] ? def(rows[0]) : null;
}

export interface VersionRow {
  id: string;
  metric_definition_id: string;
  version_no: number;
  status: 'draft' | 'in_review' | 'approved' | 'active' | 'superseded';
  plain_definition: string;
  numerator: string;
  denominator: string | null;
  inclusion_rules: string;
  exclusion_rules: string;
  components: MetricComponent[];
  unit_label: string;
  privacy_unit: VersionFields['privacyUnit'];
  min_n_public: number | null;
  min_n_lab: number | null;
  dominance_applies: boolean;
  allowed_scopes: string[];
  audiences: string[];
  period_types: string[];
  is_forecast: boolean;
  computation_ref: string;
  query_sha256: string;
  source_views: string[];
  target_direction: VersionFields['targetDirection'];
  target_component: string | null;
  target_value_int: string | null;
  target_value_dec: string | null;
  refresh_cadence: VersionFields['refreshCadence'];
  method_version_id: string;
  change_note: string | null;
  effective_from_quarter: string;
  superseded_after_quarter: string | null;
  submitted_by: string | null;
  submitted_at: string | null;
  approved_by: string | null;
  second_approver_id: string | null;
  approved_at: string | null;
  decision_record_id: string | null;
  created_by: string | null;
  created_at: string;
}

const VER_COLS = `id, metric_definition_id, version_no, status, plain_definition, numerator, denominator, inclusion_rules, exclusion_rules,
  components, unit_label, privacy_unit, min_n_public, min_n_lab, dominance_applies, allowed_scopes, audiences, period_types, is_forecast,
  computation_ref, query_sha256, source_views, target_direction, target_component, target_value_int::text as target_value_int,
  target_value_dec::text as target_value_dec, refresh_cadence, method_version_id, change_note, effective_from_quarter,
  superseded_after_quarter, submitted_by, submitted_at, approved_by, second_approver_id, approved_at, decision_record_id, created_by, created_at`;

function ver(r: unknown): VersionRow {
  const row = r as VersionRow;
  return { ...row, submitted_at: iso(row.submitted_at), approved_at: iso(row.approved_at), created_at: iso(row.created_at)! };
}

export async function findVersion(tx: DbTransaction, id: string): Promise<VersionRow | null> {
  const rows = await sql(tx).unsafe(`select ${VER_COLS} from ledger.metric_definition_versions where id = $1`, [id]);
  return rows[0] ? ver(rows[0]) : null;
}

export async function listVersions(tx: DbTransaction, metricId: string): Promise<VersionRow[]> {
  const rows = await sql(tx).unsafe(`select ${VER_COLS} from ledger.metric_definition_versions where metric_definition_id = $1 order by version_no`, [metricId]);
  return rows.map(ver);
}

export async function listVersionsByStatus(tx: DbTransaction, statuses: readonly VersionRow['status'][]): Promise<VersionRow[]> {
  const rows = await sql(tx).unsafe(`select ${VER_COLS} from ledger.metric_definition_versions where status = any ($1::text[]) order by metric_definition_id, version_no`, [statuses as never]);
  return rows.map(ver);
}

export async function nextVersionNo(tx: DbTransaction, metricId: string): Promise<number> {
  const rows = await sql(tx)<{ n: number }[]>`select coalesce(max(version_no), 0)::int + 1 as n from ledger.metric_definition_versions where metric_definition_id = ${metricId}`;
  return rows[0]!.n;
}

/** The hash of the installed function (null when it is not installed). */
export async function functionSha256(tx: DbTransaction, ref: string): Promise<string | null> {
  const rows = await sql(tx)<{ h: string | null }[]>`select ledger.function_sha256(${ref}) as h`;
  return rows[0]?.h ?? null;
}

export async function insertVersion(w: DbTransaction, metricId: string, versionNo: number, f: VersionFields, querySha256: string): Promise<VersionRow> {
  const rows = await sql(w).unsafe(
    `insert into ledger.metric_definition_versions (metric_definition_id, version_no, plain_definition, numerator, denominator, inclusion_rules,
        exclusion_rules, components, unit_label, privacy_unit, min_n_public, min_n_lab, dominance_applies, allowed_scopes, audiences, period_types,
        is_forecast, computation_ref, query_sha256, source_views, target_direction, target_component, target_value_int, target_value_dec,
        refresh_cadence, method_version_id, change_note, effective_from_quarter)
     values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14::text[],$15::text[],$16::text[],$17,$18,$19,$20::text[],$21,$22,$23::bigint,$24::numeric,$25,$26,$27,$28)
     returning ${VER_COLS}`,
    [
      metricId, versionNo, f.plainDefinition, f.numerator, f.denominator, f.inclusionRules, f.exclusionRules, JSON.stringify(f.components), f.unitLabel,
      f.privacyUnit, f.minNPublic, f.minNLab, f.dominanceApplies, f.allowedScopes as never, f.audiences as never, f.periodTypes as never, f.isForecast,
      f.computationRef, querySha256, f.sourceViews as never, f.targetDirection, f.targetComponent, f.targetValueInt, f.targetValueDec, f.refreshCadence,
      f.methodVersionId, f.changeNote, f.effectiveFromQuarter,
    ] as never[],
  );
  return ver(rows[0]);
}

export async function setVersionHash(w: DbTransaction, id: string, hash: string): Promise<void> {
  await sql(w)`update ledger.metric_definition_versions set query_sha256 = ${hash} where id = ${id} and status = 'draft'`;
}

export async function updateVersionStatus(
  w: DbTransaction,
  id: string,
  from: VersionRow['status'],
  to: VersionRow['status'],
  patch: Partial<{ submittedBy: string; approvedBy: string; secondApproverId: string; decisionRecordId: string; supersededAfterQuarter: string }> = {},
): Promise<VersionRow | null> {
  const rows = await sql(w).unsafe(
    `update ledger.metric_definition_versions set
        status = $3,
        submitted_by = case when $3 = 'in_review' then $4::uuid else submitted_by end,
        submitted_at = case when $3 = 'in_review' then now() else submitted_at end,
        approved_by = coalesce($5::uuid, approved_by),
        second_approver_id = coalesce($6::uuid, second_approver_id),
        approved_at = case when $3 = 'approved' then now() else approved_at end,
        decision_record_id = coalesce($7::uuid, decision_record_id),
        superseded_after_quarter = coalesce($8, superseded_after_quarter)
      where id = $1 and status = $2 returning ${VER_COLS}`,
    [id, from, to, patch.submittedBy ?? null, patch.approvedBy ?? null, patch.secondApproverId ?? null, patch.decisionRecordId ?? null, patch.supersededAfterQuarter ?? null],
  );
  return rows[0] ? ver(rows[0]) : null;
}

/** Copy of a returned version as a fresh draft (20 §3.2 note on "returned"). */
export async function copyAsDraft(w: DbTransaction, v: VersionRow, versionNo: number, note: string): Promise<VersionRow> {
  const rows = await sql(w).unsafe(
    `insert into ledger.metric_definition_versions (metric_definition_id, version_no, plain_definition, numerator, denominator, inclusion_rules,
        exclusion_rules, components, components_schema_version, unit_label, privacy_unit, min_n_public, min_n_lab, dominance_applies, allowed_scopes,
        audiences, period_types, is_forecast, computation_ref, query_sha256, source_views, target_direction, target_component, target_value_int,
        target_value_dec, refresh_cadence, method_version_id, change_note, effective_from_quarter)
     select metric_definition_id, $2, plain_definition, numerator, denominator, inclusion_rules, exclusion_rules, components, components_schema_version,
            unit_label, privacy_unit, min_n_public, min_n_lab, dominance_applies, allowed_scopes, audiences, period_types, is_forecast, computation_ref,
            query_sha256, source_views, target_direction, target_component, target_value_int, target_value_dec, refresh_cadence, method_version_id,
            $3, effective_from_quarter
       from ledger.metric_definition_versions where id = $1
     returning ${VER_COLS}`,
    [v.id, versionNo, note],
  );
  return ver(rows[0]);
}

export interface MethodRow {
  id: string;
  version_no: number;
  status: 'draft' | 'in_review' | 'published' | 'superseded';
  title: string;
  body_md: string;
  body_sha256: string;
  pdf_file_id: string | null;
  effective_from_quarter: string;
  change_note: string | null;
  approved_by: string | null;
  second_approver_id: string | null;
  approved_at: string | null;
  decision_record_id: string | null;
  created_by: string | null;
  created_at: string;
}

const METHOD_COLS = `id, version_no, status, title, body_md, body_sha256, pdf_file_id, effective_from_quarter, change_note, approved_by,
  second_approver_id, approved_at, decision_record_id, created_by, created_at`;

function method(r: unknown): MethodRow {
  const row = r as MethodRow;
  return { ...row, approved_at: iso(row.approved_at), created_at: iso(row.created_at)! };
}

export async function findMethod(tx: DbTransaction, id: string): Promise<MethodRow | null> {
  const rows = await sql(tx).unsafe(`select ${METHOD_COLS} from ledger.method_versions where id = $1`, [id]);
  return rows[0] ? method(rows[0]) : null;
}

export async function listMethods(tx: DbTransaction): Promise<MethodRow[]> {
  const rows = await sql(tx).unsafe(`select ${METHOD_COLS} from ledger.method_versions order by version_no desc`);
  return rows.map(method);
}

export async function latestPublishedMethod(tx: DbTransaction): Promise<MethodRow | null> {
  const rows = await sql(tx).unsafe(`select ${METHOD_COLS} from ledger.method_versions where status = 'published' order by version_no desc limit 1`);
  return rows[0] ? method(rows[0]) : null;
}

export async function insertMethod(w: DbTransaction, m: { versionNo: number; title: string; body: string; bodySha256: string; effectiveFromQuarter: string; changeNote: string | null; status: 'draft' | 'in_review' }): Promise<MethodRow> {
  const rows = await sql(w).unsafe(
    `insert into ledger.method_versions (version_no, status, title, body_md, body_sha256, effective_from_quarter, change_note)
     values ($1,$2,$3,$4,$5,$6,$7) returning ${METHOD_COLS}`,
    [m.versionNo, m.status, m.title, m.body, m.bodySha256, m.effectiveFromQuarter, m.changeNote],
  );
  return method(rows[0]);
}

export async function nextMethodVersionNo(tx: DbTransaction): Promise<number> {
  const rows = await sql(tx)<{ n: number }[]>`select coalesce(max(version_no), 0)::int + 1 as n from ledger.method_versions`;
  return rows[0]!.n;
}

export async function publishMethod(w: DbTransaction, id: string, approvedBy: string, secondApproverId: string, drId: string): Promise<MethodRow | null> {
  await sql(w)`update ledger.method_versions set status = 'superseded' where status = 'published' and id <> ${id}`;
  const rows = await sql(w).unsafe(
    `update ledger.method_versions set status = 'published', approved_by = $2, second_approver_id = $3, approved_at = now(), decision_record_id = $4
      where id = $1 and status = 'in_review' returning ${METHOD_COLS}`,
    [id, approvedBy, secondApproverId, drId],
  );
  return rows[0] ? method(rows[0]) : null;
}

export async function setMethodPdf(w: DbTransaction, id: string, fileId: string): Promise<void> {
  await sql(w)`update ledger.method_versions set pdf_file_id = ${fileId} where id = ${id} and pdf_file_id is null`;
}

export { str };
