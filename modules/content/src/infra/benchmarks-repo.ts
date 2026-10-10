/** SQL for benchmarks, versions and results (23 §2.2, §3.5, §3.6, §4.7). */
import type { DbTransaction } from '@pantheons/kernel';
import { day, dayRequired, dec, int, jsonObject, sql, textArray } from './sql';

export interface BenchmarkRow {
  id: string;
  slug: string;
  title: string;
  taskFamily: 'pairwise_preference' | 'rubric_grading' | 'reference_response' | 'verifier' | 'agreement_ceiling' | 'other';
  fieldIds: string[];
  description: string;
  licence: string;
  ownerStaffId: string;
  status: 'draft' | 'published' | 'retired';
  currentVersionId: string | null;
}

export interface BenchmarkVersionRow {
  id: string;
  benchmarkId: string;
  versionNo: number;
  methodDocumentId: string | null;
  methodVersion: string;
  scoringSpec: Record<string, unknown>;
  datasetFileId: string | null;
  datasetSha256: string | null;
  itemCount: number;
  isDatasetPublic: boolean;
  usesClientData: boolean;
  clientConsentIds: string[];
  minNItems: number;
  releasedOn: string | null;
  status: 'draft' | 'published' | 'superseded' | 'retracted';
  retractionNote: string | null;
  createdBy: string | null;
}

export interface BenchmarkResultRow {
  id: string;
  benchmarkVersionId: string;
  subjectKind: 'model' | 'expert_panel' | 'expert_ceiling' | 'baseline';
  subjectName: string;
  subjectVersion: string | null;
  metricKey: string;
  value: string;
  ciLow: string | null;
  ciHigh: string | null;
  nItems: number;
  nRaters: number | null;
  source: 'measured_by_us' | 'reported_by_vendor';
  sourceRef: string | null;
  definitionRef: string;
  evaluatedOn: string;
}

const BM_COLS = 'id, slug, title, task_family, field_ids, description, licence, owner_staff_id, status, current_version_id';
const BV_COLS = `id, benchmark_id, version_no, method_document_id, method_version, scoring_spec, dataset_file_id,
  dataset_sha256, item_count, is_dataset_public, uses_client_data, client_consent_ids, min_n_items, released_on,
  status, retraction_note, created_by`;
const BR_COLS = `id, benchmark_version_id, subject_kind, subject_name, subject_version, metric_key, value, ci_low,
  ci_high, n_items, n_raters, source, source_ref, definition_ref, evaluated_on`;

const toBenchmark = (r: Record<string, unknown>): BenchmarkRow => ({
  id: String(r['id']), slug: String(r['slug']), title: String(r['title']),
  taskFamily: r['task_family'] as BenchmarkRow['taskFamily'], fieldIds: textArray(r['field_ids']),
  description: String(r['description']), licence: String(r['licence']), ownerStaffId: String(r['owner_staff_id']),
  status: r['status'] as BenchmarkRow['status'], currentVersionId: (r['current_version_id'] as string | null) ?? null,
});

const toVersion = (r: Record<string, unknown>): BenchmarkVersionRow => ({
  id: String(r['id']), benchmarkId: String(r['benchmark_id']), versionNo: int(r['version_no']),
  methodDocumentId: (r['method_document_id'] as string | null) ?? null, methodVersion: String(r['method_version']),
  scoringSpec: jsonObject(r['scoring_spec']), datasetFileId: (r['dataset_file_id'] as string | null) ?? null,
  datasetSha256: (r['dataset_sha256'] as string | null) ?? null, itemCount: int(r['item_count']),
  isDatasetPublic: Boolean(r['is_dataset_public']), usesClientData: Boolean(r['uses_client_data']),
  clientConsentIds: textArray(r['client_consent_ids']), minNItems: int(r['min_n_items']),
  releasedOn: day(r['released_on'] as Date | null), status: r['status'] as BenchmarkVersionRow['status'],
  retractionNote: (r['retraction_note'] as string | null) ?? null, createdBy: (r['created_by'] as string | null) ?? null,
});

const toResult = (r: Record<string, unknown>): BenchmarkResultRow => ({
  id: String(r['id']), benchmarkVersionId: String(r['benchmark_version_id']),
  subjectKind: r['subject_kind'] as BenchmarkResultRow['subjectKind'], subjectName: String(r['subject_name']),
  subjectVersion: (r['subject_version'] as string | null) ?? null, metricKey: String(r['metric_key']),
  value: dec(r['value']) as string, ciLow: dec(r['ci_low']), ciHigh: dec(r['ci_high']),
  nItems: int(r['n_items']), nRaters: r['n_raters'] === null || r['n_raters'] === undefined ? null : int(r['n_raters']),
  source: r['source'] as BenchmarkResultRow['source'], sourceRef: (r['source_ref'] as string | null) ?? null,
  definitionRef: String(r['definition_ref']), evaluatedOn: dayRequired(r['evaluated_on'] as Date),
});

export async function findBenchmarkBySlug(tx: DbTransaction, slug: string): Promise<BenchmarkRow | null> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`select ${s.unsafe(BM_COLS)} from content.benchmarks where slug = ${slug}`;
  return rows[0] ? toBenchmark(rows[0]) : null;
}

export async function findBenchmarkById(tx: DbTransaction, id: string): Promise<BenchmarkRow | null> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`select ${s.unsafe(BM_COLS)} from content.benchmarks where id = ${id}`;
  return rows[0] ? toBenchmark(rows[0]) : null;
}

export async function listBenchmarksRows(tx: DbTransaction, f: { fieldId: string | null; taskFamily: string | null }): Promise<BenchmarkRow[]> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`
    select ${s.unsafe(BM_COLS)} from content.benchmarks
     where status in ('published', 'retired')
       and (${f.fieldId}::uuid is null or ${f.fieldId}::uuid = any (field_ids))
       and (${f.taskFamily}::text is null or task_family = ${f.taskFamily})
     order by title`;
  return rows.map(toBenchmark);
}

export async function insertBenchmark(w: DbTransaction, b: {
  slug: string; title: string; taskFamily: string; fieldIds: readonly string[]; description: string; licence: string; ownerStaffId: string;
}): Promise<string> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.benchmarks (slug, title, task_family, field_ids, description, licence, owner_staff_id, status)
    values (${b.slug}, ${b.title}, ${b.taskFamily}, ${[...b.fieldIds] as string[]}::uuid[], ${b.description}, ${b.licence}, ${b.ownerStaffId}, 'draft')
    on conflict (slug) do nothing
    returning id`;
  if (rows[0]) return rows[0].id;
  const existing = await s<{ id: string }[]>`select id from content.benchmarks where slug = ${b.slug}`;
  return existing[0]?.id as string;
}

export async function findVersion(tx: DbTransaction, id: string): Promise<BenchmarkVersionRow | null> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`select ${s.unsafe(BV_COLS)} from content.benchmark_versions where id = ${id}`;
  return rows[0] ? toVersion(rows[0]) : null;
}

export async function findVersionByNo(tx: DbTransaction, benchmarkId: string, versionNo: number | null): Promise<BenchmarkVersionRow | null> {
  const s = sql(tx);
  const rows = versionNo === null
    ? await s<Record<string, unknown>[]>`
        select ${s.unsafe(BV_COLS)} from content.benchmark_versions
         where benchmark_id = ${benchmarkId} and status in ('published', 'superseded', 'retracted')
         order by version_no desc limit 1`
    : await s<Record<string, unknown>[]>`
        select ${s.unsafe(BV_COLS)} from content.benchmark_versions where benchmark_id = ${benchmarkId} and version_no = ${versionNo}`;
  return rows[0] ? toVersion(rows[0]) : null;
}

export async function nextBenchmarkVersionNo(tx: DbTransaction, benchmarkId: string): Promise<number> {
  const s = sql(tx);
  const rows = await s<{ next: number }[]>`select coalesce(max(version_no), 0) + 1 as next from content.benchmark_versions where benchmark_id = ${benchmarkId}`;
  return int(rows[0]?.next ?? 1);
}

export async function insertBenchmarkVersion(w: DbTransaction, v: {
  benchmarkId: string; versionNo: number; methodDocumentId: string | null; methodVersion: string;
  scoringSpec: Record<string, unknown>; scoringSpecSchemaVersion: number; datasetFileId: string | null;
  datasetSha256: string | null; itemCount: number; isDatasetPublic: boolean; usesClientData: boolean;
  clientConsentIds: readonly string[]; minNItems: number;
}): Promise<string> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.benchmark_versions
      (benchmark_id, version_no, method_document_id, method_version, scoring_spec, scoring_spec_schema_version,
       dataset_file_id, dataset_sha256, item_count, is_dataset_public, uses_client_data, client_consent_ids,
       min_n_items, status)
    values (${v.benchmarkId}, ${v.versionNo}, ${v.methodDocumentId}, ${v.methodVersion}, ${s.json(v.scoringSpec as never)},
            ${v.scoringSpecSchemaVersion}, ${v.datasetFileId}, ${v.datasetSha256}, ${v.itemCount},
            ${v.isDatasetPublic}, ${v.usesClientData}, ${[...v.clientConsentIds] as string[]}::uuid[], ${v.minNItems}, 'draft')
    returning id`;
  return rows[0]?.id as string;
}

export async function insertBenchmarkResult(w: DbTransaction, r: {
  benchmarkVersionId: string; subjectKind: string; subjectName: string; subjectVersion: string | null;
  subjectReleasedOn: string | null; metricKey: string; value: string; ciLow: string | null; ciHigh: string | null;
  nItems: number; nRaters: number | null; source: string; sourceRef: string | null; definitionRef: string; evaluatedOn: string;
}): Promise<string> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.benchmark_results
      (benchmark_version_id, subject_kind, subject_name, subject_version, subject_released_on, metric_key, value,
       ci_low, ci_high, n_items, n_raters, source, source_ref, definition_ref, evaluated_on)
    values (${r.benchmarkVersionId}, ${r.subjectKind}, ${r.subjectName}, ${r.subjectVersion}, ${r.subjectReleasedOn},
            ${r.metricKey}, ${r.value}, ${r.ciLow}, ${r.ciHigh}, ${r.nItems}, ${r.nRaters}, ${r.source},
            ${r.sourceRef}, ${r.definitionRef}, ${r.evaluatedOn})
    returning id`;
  return rows[0]?.id as string;
}

export async function listResults(tx: DbTransaction, benchmarkVersionId: string, metricKey: string | null): Promise<BenchmarkResultRow[]> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`
    select ${s.unsafe(BR_COLS)} from content.benchmark_results
     where benchmark_version_id = ${benchmarkVersionId}
       and (${metricKey}::text is null or metric_key = ${metricKey})
       and corrects_id is null
     order by metric_key, value desc`;
  return rows.map(toResult);
}

/** Corrections before publication are new rows with `corrects_id`; the leaderboard shows the latest of each chain. */
export async function listSupersededResultIds(tx: DbTransaction, benchmarkVersionId: string): Promise<string[]> {
  const s = sql(tx);
  const rows = await s<{ corrects_id: string }[]>`
    select corrects_id from content.benchmark_results where benchmark_version_id = ${benchmarkVersionId} and corrects_id is not null`;
  return rows.map((r) => r.corrects_id);
}

export async function publishBenchmarkVersion(w: DbTransaction, versionId: string, releasedOn: string): Promise<boolean> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    update content.benchmark_versions set status = 'published', released_on = ${releasedOn}
     where id = ${versionId} and status = 'draft'
    returning id`;
  return rows.length === 1;
}

export async function supersedeOtherVersions(w: DbTransaction, benchmarkId: string, keepVersionId: string): Promise<void> {
  const s = sql(w);
  await s`update content.benchmark_versions set status = 'superseded' where benchmark_id = ${benchmarkId} and id <> ${keepVersionId} and status = 'published'`;
}

export async function setBenchmarkCurrent(w: DbTransaction, benchmarkId: string, versionId: string): Promise<void> {
  const s = sql(w);
  await s`update content.benchmarks set status = 'published', current_version_id = ${versionId} where id = ${benchmarkId}`;
}

export async function retractBenchmarkVersion(w: DbTransaction, versionId: string, note: string): Promise<boolean> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    update content.benchmark_versions set status = 'retracted', retraction_note = ${note}
     where id = ${versionId} and status in ('published', 'superseded')
    returning id`;
  return rows.length === 1;
}

export async function retireBenchmark(w: DbTransaction, benchmarkId: string): Promise<boolean> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`update content.benchmarks set status = 'retired' where id = ${benchmarkId} and status = 'published' returning id`;
  return rows.length === 1;
}

/** Draft `expert_ceiling` rows citing a superseded agreement snapshot (16's `quality.agreement.computed`, §5.4). */
export async function listStaleCeilingVersions(tx: DbTransaction, snapshotIds: readonly string[]): Promise<string[]> {
  if (snapshotIds.length === 0) return [];
  const s = sql(tx);
  const rows = await s<{ benchmark_version_id: string }[]>`
    select distinct r.benchmark_version_id
      from content.benchmark_results r
      join content.benchmark_versions v on v.id = r.benchmark_version_id
     where v.status = 'draft' and r.subject_kind = 'expert_ceiling'
       and r.source_ref = any (${[...snapshotIds] as string[]}::text[])`;
  return rows.map((r) => r.benchmark_version_id);
}
