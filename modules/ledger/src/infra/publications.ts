/**
 * SQL for publications, their artefacts and public figures, and restatements (20 §2.2, §3.6, §3.7).
 */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, sql } from './sql';

export interface PublicationRow {
  id: string;
  quarter_freeze_id: string;
  quarter: string;
  status: 'preparing' | 'ready' | 'scheduled' | 'published';
  revision_no: number;
  method_version_id: string;
  audit_status: 'unaudited' | 'audited';
  auditor_name: string | null;
  publish_at: string | null;
  published_at: string | null;
  published_by: string | null;
  decision_record_id: string | null;
  created_by: string | null;
  lock_version: number;
}

const PUB_COLS = `id, quarter_freeze_id, quarter, status, revision_no, method_version_id, audit_status, auditor_name, publish_at, published_at,
  published_by, decision_record_id, created_by, lock_version`;

function pub(r: unknown): PublicationRow {
  const row = r as PublicationRow;
  return { ...row, publish_at: iso(row.publish_at), published_at: iso(row.published_at) };
}

export async function findPublication(tx: DbTransaction, id: string): Promise<PublicationRow | null> {
  const rows = await sql(tx).unsafe(`select ${PUB_COLS} from ledger.publications where id = $1`, [id]);
  return rows[0] ? pub(rows[0]) : null;
}

export async function findPublicationByQuarter(tx: DbTransaction, quarter: string): Promise<PublicationRow | null> {
  const rows = await sql(tx).unsafe(`select ${PUB_COLS} from ledger.publications where quarter = $1`, [quarter]);
  return rows[0] ? pub(rows[0]) : null;
}

export async function listPublications(tx: DbTransaction, statuses?: readonly PublicationRow['status'][]): Promise<PublicationRow[]> {
  const rows = await sql(tx).unsafe(`select ${PUB_COLS} from ledger.publications where ($1::text[] is null or status = any ($1::text[])) order by quarter desc`, [(statuses ?? null) as never]);
  return rows.map(pub);
}

export async function insertPublication(w: DbTransaction, p: { freezeId: string; quarter: string; methodVersionId: string }): Promise<PublicationRow> {
  const rows = await sql(w).unsafe(
    `insert into ledger.publications (quarter_freeze_id, quarter, method_version_id) values ($1,$2,$3) returning ${PUB_COLS}`,
    [p.freezeId, p.quarter, p.methodVersionId],
  );
  return pub(rows[0]);
}

export async function updatePublication(
  w: DbTransaction,
  id: string,
  from: readonly PublicationRow['status'][],
  patch: Partial<{ status: PublicationRow['status']; publishAt: string | null; clearPublishAt: boolean; publishedBy: string; drId: string; revisionNo: number; auditStatus: 'unaudited' | 'audited'; auditorName: string | null }>,
): Promise<PublicationRow | null> {
  const rows = await sql(w).unsafe(
    `update ledger.publications set
        status = coalesce($3, status),
        publish_at = case when $5 then null else coalesce($4::timestamptz, publish_at) end,
        published_at = case when $3 = 'published' and published_at is null then now() else published_at end,
        published_by = coalesce(published_by, $6::uuid),
        decision_record_id = coalesce(decision_record_id, $7::uuid),
        revision_no = coalesce($8, revision_no),
        audit_status = coalesce($9, audit_status),
        auditor_name = coalesce($10, auditor_name),
        lock_version = lock_version + 1
      where id = $1 and status = any ($2::text[]) returning ${PUB_COLS}`,
    [id, from as never, patch.status ?? null, patch.publishAt ?? null, patch.clearPublishAt ?? false, patch.publishedBy ?? null, patch.drId ?? null,
      patch.revisionNo ?? null, patch.auditStatus ?? null, patch.auditorName ?? null],
  );
  return rows[0] ? pub(rows[0]) : null;
}

export interface ArtifactRow {
  id: string;
  publication_id: string;
  revision_no: number;
  kind: 'csv' | 'method_pdf' | 'snapshot_json' | 'signature';
  signing_key_ref: string | null;
  file_id: string;
  sha256: string;
  object_path: string | null;
  bucket: string | null;
}

export async function listArtifacts(tx: DbTransaction, publicationId: string, revisionNo?: number): Promise<ArtifactRow[]> {
  const rows = await sql(tx)<ArtifactRow[]>`
    select a.id, a.publication_id, a.revision_no, a.kind, a.signing_key_ref, a.file_id, a.sha256, f.object_path, f.bucket
      from ledger.publication_artifacts a left join platform.files f on f.id = a.file_id
     where a.publication_id = ${publicationId} and (${revisionNo ?? null}::int is null or a.revision_no = ${revisionNo ?? null}::int)
     order by a.revision_no, a.kind`;
  return rows;
}

export async function insertArtifact(w: DbTransaction, a: { publicationId: string; revisionNo: number; kind: ArtifactRow['kind']; signingKeyRef: string | null; fileId: string; sha256: string }): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`
    insert into ledger.publication_artifacts (publication_id, revision_no, kind, signing_key_ref, file_id, sha256)
    values (${a.publicationId}, ${a.revisionNo}, ${a.kind}, ${a.signingKeyRef}, ${a.fileId}, ${a.sha256})
    on conflict (publication_id, revision_no, kind) do nothing returning id`;
  return rows[0]?.id ?? '';
}

export interface PublishedRow {
  id: string;
  publication_id: string;
  revision_no: number;
  metric_definition_id: string;
  definition_version_id: string;
  metric_value_id: string;
  scope_type: string;
  scope_key: string;
  period_type: string;
  period_start: string;
  period_end: string;
  as_of: string;
  component: string;
  state: 'published' | 'suppressed' | 'not_applicable' | 'restated';
  suppression_reason: string | null;
  value_int: string | null;
  value_dec: string | null;
  currency: string | null;
  ci_low_dec: string | null;
  ci_high_dec: string | null;
  n: number | null;
  supersedes_id: string | null;
  restatement_id: string | null;
}

const PF_COLS = `p.id, p.publication_id, p.revision_no, p.metric_definition_id, p.definition_version_id, p.metric_value_id, p.scope_type, p.scope_key,
  p.period_type, p.period_start::text as period_start, p.period_end::text as period_end, p.as_of, p.component, p.state, p.suppression_reason,
  p.value_int::text as value_int, p.value_dec::text as value_dec, p.currency, p.ci_low_dec::text as ci_low_dec, p.ci_high_dec::text as ci_high_dec,
  p.n, p.supersedes_id, p.restatement_id`;

function pf(r: unknown): PublishedRow {
  const row = r as PublishedRow;
  return { ...row, as_of: iso(row.as_of)!, currency: row.currency ? row.currency.trim() : null };
}

/** Every row of a publication (all revisions). */
export async function listPublishedFigures(tx: DbTransaction, publicationId: string): Promise<PublishedRow[]> {
  const rows = await sql(tx).unsafe(`select ${PF_COLS} from ledger.published_figures p where p.publication_id = $1 order by p.revision_no`, [publicationId]);
  return rows.map(pf);
}

/** Current cells: the highest revision per cell (20 §2.2). */
export function currentCells(rows: readonly PublishedRow[]): PublishedRow[] {
  const best = new Map<string, PublishedRow>();
  for (const r of rows) {
    const k = `${r.metric_definition_id}|${r.scope_type}|${r.scope_key}|${r.component}`;
    const cur = best.get(k);
    if (!cur || r.revision_no > cur.revision_no) best.set(k, r);
  }
  return [...best.values()];
}

/** Latest published cell of a metric across published publications (public read under RLS). */
export async function latestPublishedCell(tx: DbTransaction, q: { metricId: string; scopeType: string; scopeKey: string; component: string }): Promise<PublishedRow | null> {
  const rows = await sql(tx).unsafe(
    `select ${PF_COLS} from ledger.published_figures p join ledger.publications u on u.id = p.publication_id
      where u.status = 'published' and p.metric_definition_id = $1 and p.scope_type = $2 and p.scope_key = $3 and p.component = $4
      order by p.period_end desc, p.revision_no desc limit 1`,
    [q.metricId, q.scopeType, q.scopeKey, q.component],
  );
  return rows[0] ? pf(rows[0]) : null;
}

export async function findPublishedFigures(tx: DbTransaction, ids: readonly string[]): Promise<PublishedRow[]> {
  const rows = await sql(tx).unsafe(`select ${PF_COLS} from ledger.published_figures p where p.id = any ($1::uuid[])`, [ids as never]);
  return rows.map(pf);
}

export interface NewPublished {
  publicationId: string;
  revisionNo: number;
  metricId: string;
  versionId: string;
  metricValueId: string;
  scopeType: string;
  scopeKey: string;
  periodType: string;
  periodStart: string;
  periodEnd: string;
  asOf: string;
  component: string;
  state: PublishedRow['state'];
  suppressionReason: string | null;
  valueInt: string | null;
  valueDec: string | null;
  currency: string | null;
  ciLow: string | null;
  ciHigh: string | null;
  n: number | null;
  supersedesId: string | null;
  restatementId: string | null;
}

export async function insertPublished(w: DbTransaction, r: NewPublished): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`
    insert into ledger.published_figures (publication_id, revision_no, metric_definition_id, definition_version_id, metric_value_id, scope_type,
      scope_key, period_type, period_start, period_end, as_of, component, state, suppression_reason, value_int, value_dec, currency, ci_low_dec,
      ci_high_dec, n, supersedes_id, restatement_id)
    values (${r.publicationId}, ${r.revisionNo}, ${r.metricId}, ${r.versionId}, ${r.metricValueId}, ${r.scopeType}, ${r.scopeKey}, ${r.periodType},
      ${r.periodStart}::date, ${r.periodEnd}::date, ${r.asOf}::timestamptz, ${r.component}, ${r.state}, ${r.suppressionReason}, ${r.valueInt}::bigint,
      ${r.valueDec}::numeric, ${r.currency}, ${r.ciLow}::numeric, ${r.ciHigh}::numeric, ${r.n}, ${r.supersedesId}, ${r.restatementId})
    on conflict (publication_id, metric_definition_id, scope_type, scope_key, component, revision_no) do nothing
    returning id`;
  return rows[0]?.id ?? '';
}

export interface RestatementRow {
  id: string;
  metric_definition_id: string;
  quarter_freeze_id: string;
  publication_id: string;
  status: 'proposed' | 'approved' | 'published' | 'rejected';
  cause: 'source_correction' | 'late_records' | 'computation_defect' | 'definition_defect';
  reason_public: string;
  old_published_figure_ids: string[];
  recomputation_id: string | null;
  proposed_by: string;
  decided_by: string | null;
  decided_at: string | null;
  rejection_reason: string | null;
  decision_record_id: string | null;
  published_at: string | null;
  created_at: string;
}

const RS_COLS = `id, metric_definition_id, quarter_freeze_id, publication_id, status, cause, reason_public, old_published_figure_ids, recomputation_id,
  proposed_by, decided_by, decided_at, rejection_reason, decision_record_id, published_at, created_at`;

function rs(r: unknown): RestatementRow {
  const row = r as RestatementRow;
  return { ...row, decided_at: iso(row.decided_at), published_at: iso(row.published_at), created_at: iso(row.created_at)! };
}

export async function findRestatement(tx: DbTransaction, id: string): Promise<RestatementRow | null> {
  const rows = await sql(tx).unsafe(`select ${RS_COLS} from ledger.restatements where id = $1`, [id]);
  return rows[0] ? rs(rows[0]) : null;
}

export async function listRestatements(tx: DbTransaction, f: { publicationId?: string; metricId?: string; statuses?: readonly RestatementRow['status'][] } = {}): Promise<RestatementRow[]> {
  const rows = await sql(tx).unsafe(
    `select ${RS_COLS} from ledger.restatements
      where ($1::uuid is null or publication_id = $1) and ($2::uuid is null or metric_definition_id = $2) and ($3::text[] is null or status = any ($3::text[]))
      order by created_at desc`,
    [f.publicationId ?? null, f.metricId ?? null, (f.statuses ?? null) as never],
  );
  return rows.map(rs);
}

export async function insertRestatement(
  w: DbTransaction,
  r: { metricId: string; freezeId: string; publicationId: string; cause: RestatementRow['cause']; reason: string; oldIds: readonly string[]; proposedBy: string },
): Promise<RestatementRow> {
  const rows = await sql(w).unsafe(
    `insert into ledger.restatements (metric_definition_id, quarter_freeze_id, publication_id, cause, reason_public, old_published_figure_ids, proposed_by)
     values ($1,$2,$3,$4,$5,$6::uuid[],$7) returning ${RS_COLS}`,
    [r.metricId, r.freezeId, r.publicationId, r.cause, r.reason, r.oldIds as never, r.proposedBy],
  );
  return rs(rows[0]);
}

export async function updateRestatement(
  w: DbTransaction,
  id: string,
  from: readonly RestatementRow['status'][],
  patch: Partial<{ status: RestatementRow['status']; recomputationId: string; decidedBy: string; rejectionReason: string; drId: string; published: boolean }>,
): Promise<RestatementRow | null> {
  const rows = await sql(w).unsafe(
    `update ledger.restatements set
        status = coalesce($3, status),
        recomputation_id = coalesce($4::uuid, recomputation_id),
        decided_by = coalesce($5::uuid, decided_by),
        decided_at = case when $5::uuid is not null then now() else decided_at end,
        rejection_reason = coalesce($6, rejection_reason),
        decision_record_id = coalesce($7::uuid, decision_record_id),
        published_at = case when $8 then now() else published_at end,
        lock_version = lock_version + 1
      where id = $1 and status = any ($2::text[]) returning ${RS_COLS}`,
    [id, from as never, patch.status ?? null, patch.recomputationId ?? null, patch.decidedBy ?? null, patch.rejectionReason ?? null, patch.drId ?? null, patch.published ?? false],
  );
  return rows[0] ? rs(rows[0]) : null;
}
