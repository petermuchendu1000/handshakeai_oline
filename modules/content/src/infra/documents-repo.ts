/** SQL for the document registry, versions, redirects and article feedback (23 §2.2, §3.1, §3.2). */
import type { DbTransaction } from '@pantheons/kernel';
import type { ContentAudience, ContentDocumentType, ContentHelpCategory } from '@pantheons/contracts/content';
import { dayRequired, int, iso, isoRequired, jsonArray, jsonObject, sql, textArray } from './sql';

export interface DocumentRow {
  id: string;
  type: ContentDocumentType;
  pageId: string | null;
  route: string;
  slug: string | null;
  locale: string;
  audience: ContentAudience;
  fieldId: string | null;
  helpCategory: ContentHelpCategory | null;
  contextPageIds: string[];
  isCandid: boolean;
  faqSection: string | null;
  sourcePath: string;
  ownerStaffId: string;
  reviewByOn: string;
  isIndexable: boolean;
  status: 'scheduled' | 'published' | 'retired';
  currentVersionId: string | null;
  publishAt: string | null;
  firstPublishedAt: string | null;
  retiredAt: string | null;
  retireMode: 'redirect' | 'gone' | null;
  successorDocumentId: string | null;
  retireReason: string | null;
  isOutcomesStudy: boolean;
  updatedAt: string;
}

export interface VersionRow {
  id: string;
  documentId: string;
  versionNo: number;
  gitCommitSha: string;
  sourceSha256: string;
  compiledSha256: string;
  release: string;
  title: string;
  summary: string | null;
  frontmatter: Record<string, unknown>;
  bodyText: string;
  ledgerMetricKeys: string[];
  figureDefinitionRefs: { kind: 'ledger_metric_version' | 'benchmark_result' | 'datasheet_field'; ref: string }[];
  benchmarkVersionIds: string[];
  copyGateKeys: string[];
  consentIds: string[];
  mediaAssetIds: string[];
  accountPanels: string[];
  authors: { kind: 'staff' | 'practitioner'; ref: string | null; displayName: string; field: string | null; level: string | null }[];
  readingMinutes: number | null;
  approvedByStaffId: string;
  publishedAt: string;
  status: 'published' | 'superseded' | 'withdrawn';
  correctionNote: string | null;
}

const DOC_COL_NAMES = [
  'id', 'type', 'page_id', 'route', 'slug', 'locale', 'audience', 'field_id', 'help_category', 'context_page_ids',
  'is_candid', 'faq_section', 'source_path', 'owner_staff_id', 'review_by_on', 'is_indexable', 'status',
  'current_version_id', 'publish_at', 'first_published_at', 'retired_at', 'retire_mode', 'successor_document_id',
  'retire_reason', 'is_outcomes_study', 'updated_at',
] as const;
const DOC_COLS = DOC_COL_NAMES.join(', ');
const DOC_COLS_D = DOC_COL_NAMES.map((c) => `d.${c}`).join(', ');

const VER_COL_NAMES = [
  'id', 'document_id', 'version_no', 'git_commit_sha', 'source_sha256', 'compiled_sha256', 'release', 'title',
  'summary', 'frontmatter', 'body_text', 'ledger_metric_keys', 'figure_definition_refs', 'benchmark_version_ids',
  'copy_gate_keys', 'consent_ids', 'media_asset_ids', 'account_panels', 'authors', 'reading_minutes',
  'approved_by_staff_id', 'published_at', 'status', 'correction_note',
] as const;
const VER_COLS = VER_COL_NAMES.join(', ');
const VER_COLS_V = VER_COL_NAMES.map((c) => `v.${c}`).join(', ');
/** Version columns aliased `v_<col>` so a join with `content.documents` has no colliding `id` or `status`. */
const VER_COLS_ALIASED = VER_COL_NAMES.map((c) => `v.${c} as v_${c}`).join(', ');

function unprefix(r: RawDoc): RawDoc {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (k.startsWith('v_')) out[k.slice(2)] = v;
  return out;
}

type RawDoc = Record<string, unknown>;

export function toDocument(r: RawDoc): DocumentRow {
  return {
    id: String(r['id']),
    type: r['type'] as ContentDocumentType,
    pageId: (r['page_id'] as string | null) ?? null,
    route: String(r['route']),
    slug: (r['slug'] as string | null) ?? null,
    locale: String(r['locale']),
    audience: r['audience'] as ContentAudience,
    fieldId: (r['field_id'] as string | null) ?? null,
    helpCategory: (r['help_category'] as ContentHelpCategory | null) ?? null,
    contextPageIds: textArray(r['context_page_ids']),
    isCandid: Boolean(r['is_candid']),
    faqSection: (r['faq_section'] as string | null) ?? null,
    sourcePath: String(r['source_path']),
    ownerStaffId: String(r['owner_staff_id']),
    reviewByOn: dayRequired(r['review_by_on'] as Date),
    isIndexable: Boolean(r['is_indexable']),
    status: r['status'] as DocumentRow['status'],
    currentVersionId: (r['current_version_id'] as string | null) ?? null,
    publishAt: iso(r['publish_at'] as Date | null),
    firstPublishedAt: iso(r['first_published_at'] as Date | null),
    retiredAt: iso(r['retired_at'] as Date | null),
    retireMode: (r['retire_mode'] as DocumentRow['retireMode']) ?? null,
    successorDocumentId: (r['successor_document_id'] as string | null) ?? null,
    retireReason: (r['retire_reason'] as string | null) ?? null,
    isOutcomesStudy: Boolean(r['is_outcomes_study']),
    updatedAt: isoRequired(r['updated_at'] as Date),
  };
}

export function toVersion(r: RawDoc): VersionRow {
  return {
    id: String(r['id']),
    documentId: String(r['document_id']),
    versionNo: int(r['version_no']),
    gitCommitSha: String(r['git_commit_sha']),
    sourceSha256: String(r['source_sha256']),
    compiledSha256: String(r['compiled_sha256']),
    release: String(r['release']),
    title: String(r['title']),
    summary: (r['summary'] as string | null) ?? null,
    frontmatter: jsonObject(r['frontmatter']),
    bodyText: String(r['body_text']),
    ledgerMetricKeys: textArray(r['ledger_metric_keys']),
    figureDefinitionRefs: jsonArray(r['figure_definition_refs']) as VersionRow['figureDefinitionRefs'],
    benchmarkVersionIds: textArray(r['benchmark_version_ids']),
    copyGateKeys: textArray(r['copy_gate_keys']),
    consentIds: textArray(r['consent_ids']),
    mediaAssetIds: textArray(r['media_asset_ids']),
    accountPanels: textArray(r['account_panels']),
    authors: jsonArray(r['authors']) as VersionRow['authors'],
    readingMinutes: r['reading_minutes'] === null || r['reading_minutes'] === undefined ? null : int(r['reading_minutes']),
    approvedByStaffId: String(r['approved_by_staff_id']),
    publishedAt: isoRequired(r['published_at'] as Date),
    status: r['status'] as VersionRow['status'],
    correctionNote: (r['correction_note'] as string | null) ?? null,
  };
}

export async function findDocumentByRoute(tx: DbTransaction, route: string, locale: string): Promise<DocumentRow | null> {
  const s = sql(tx);
  const rows = await s<RawDoc[]>`select ${s.unsafe(DOC_COLS)} from content.documents where route = ${route} and locale = ${locale}`;
  return rows[0] ? toDocument(rows[0]) : null;
}

export async function findDocumentById(tx: DbTransaction, id: string): Promise<DocumentRow | null> {
  const s = sql(tx);
  const rows = await s<RawDoc[]>`select ${s.unsafe(DOC_COLS)} from content.documents where id = ${id}`;
  return rows[0] ? toDocument(rows[0]) : null;
}

export async function findDocumentBySourcePath(tx: DbTransaction, sourcePath: string): Promise<DocumentRow | null> {
  const s = sql(tx);
  const rows = await s<RawDoc[]>`select ${s.unsafe(DOC_COLS)} from content.documents where source_path = ${sourcePath}`;
  return rows[0] ? toDocument(rows[0]) : null;
}

export async function findVersionById(tx: DbTransaction, id: string): Promise<VersionRow | null> {
  const s = sql(tx);
  const rows = await s<RawDoc[]>`select ${s.unsafe(VER_COLS)} from content.document_versions where id = ${id}`;
  return rows[0] ? toVersion(rows[0]) : null;
}

/**
 * `GetPublishedEntry` (build addition for 14): the current published version behind a key, which may be the
 * frontmatter `entry_key`, the route or the slug.
 */
export async function findPublishedEntryByKey(tx: DbTransaction, key: string): Promise<{ document: DocumentRow; version: VersionRow } | null> {
  const s = sql(tx);
  const rows = await s<RawDoc[]>`
    select ${s.unsafe(`${DOC_COLS_D}, v.id as version_id`)}
      from content.documents d
      join content.document_versions v on v.id = d.current_version_id
     where d.status = 'published' and v.status = 'published'
       and ((v.frontmatter ->> 'entry_key') = ${key} or d.route = ${key} or d.slug = ${key})
     limit 1`;
  if (!rows[0]) return null;
  const document = toDocument(rows[0]);
  const version = await findVersionById(tx, String(rows[0]['version_id']));
  return version ? { document, version } : null;
}

export async function findCurrentVersion(tx: DbTransaction, documentId: string): Promise<VersionRow | null> {
  const s = sql(tx);
  const rows = await s<RawDoc[]>`
    select ${s.unsafe(VER_COLS_V)}
      from content.document_versions v
      join content.documents d on d.id = v.document_id
     where d.id = ${documentId} and v.id = d.current_version_id`;
  return rows[0] ? toVersion(rows[0]) : null;
}

export async function nextVersionNo(tx: DbTransaction, documentId: string): Promise<number> {
  const s = sql(tx);
  const rows = await s<{ next: number }[]>`select coalesce(max(version_no), 0) + 1 as next from content.document_versions where document_id = ${documentId}`;
  return int(rows[0]?.next ?? 1);
}

export interface DocumentFilter {
  types: readonly ContentDocumentType[];
  audience: ContentAudience | null;
  fieldId: string | null;
  helpCategory: ContentHelpCategory | null;
  contextPageId: string | null;
  isCandid: boolean | null;
  limit: number;
  cursor: string | null;
}

/** Published documents with their current version, newest first; the cursor is the last `published_at|id` seen. */
export async function listPublishedDocuments(tx: DbTransaction, f: DocumentFilter): Promise<{ document: DocumentRow; version: VersionRow }[]> {
  const s = sql(tx);
  const cursorAt = f.cursor?.split('|')[0] ?? null;
  const cursorId = f.cursor?.split('|')[1] ?? null;
  const rows = await s<RawDoc[]>`
    select ${s.unsafe(`${DOC_COLS_D}, ${VER_COLS_ALIASED}`)}
      from content.documents d
      join content.document_versions v on v.id = d.current_version_id
     where d.status = 'published' and v.status = 'published'
       and (cardinality(${[...f.types] as string[]}::text[]) = 0 or d.type = any (${[...f.types] as string[]}::text[]))
       and (${f.audience}::text is null or d.audience = ${f.audience})
       and (${f.fieldId}::uuid is null or d.field_id = ${f.fieldId})
       and (${f.helpCategory}::text is null or d.help_category = ${f.helpCategory})
       and (${f.contextPageId}::text is null or ${f.contextPageId}::text = any (d.context_page_ids))
       and (${f.isCandid}::boolean is null or d.is_candid = ${f.isCandid})
       and (${cursorAt}::timestamptz is null or (v.published_at, v.id) < (${cursorAt}::timestamptz, ${cursorId}::uuid))
     order by v.published_at desc, v.id desc
     limit ${f.limit}`;
  return rows.map((r) => ({ document: toDocument(r), version: toVersion(unprefix(r)) }));
}

export async function countPublishedDocuments(tx: DbTransaction): Promise<number> {
  const s = sql(tx);
  const rows = await s<{ n: string }[]>`select count(*)::text as n from content.documents where status = 'published'`;
  return int(rows[0]?.n ?? '0');
}

export async function listSitemapEntries(tx: DbTransaction): Promise<{ route: string; lastModified: string; type: ContentDocumentType }[]> {
  const s = sql(tx);
  const rows = await s<{ route: string; last_modified: Date; type: ContentDocumentType }[]>`
    select d.route, greatest(d.updated_at, v.published_at) as last_modified, d.type
      from content.documents d
      join content.document_versions v on v.id = d.current_version_id
     where d.status = 'published' and d.is_indexable and v.status = 'published'
     order by d.route`;
  return rows.map((r) => ({ route: r.route, lastModified: isoRequired(r.last_modified), type: r.type }));
}

/** Overdue reviews for the health query and the weekly owner task (§4.5, §7). */
export async function listOverdueReviews(tx: DbTransaction, today: string, limit: number): Promise<{ documentId: string; route: string; title: string; reviewByOn: string; ownerStaffId: string; daysOverdue: number }[]> {
  const s = sql(tx);
  const rows = await s<{ document_id: string; route: string; title: string; review_by_on: Date; owner_staff_id: string; days_overdue: number }[]>`
    select d.id as document_id, d.route, v.title, d.review_by_on, d.owner_staff_id,
           (${today}::date - d.review_by_on) as days_overdue
      from content.documents d
      join content.document_versions v on v.id = d.current_version_id
     where d.status = 'published' and d.review_by_on < ${today}::date
     order by d.review_by_on
     limit ${limit}`;
  return rows.map((r) => ({ documentId: r.document_id, route: r.route, title: r.title, reviewByOn: dayRequired(r.review_by_on), ownerStaffId: r.owner_staff_id, daysOverdue: int(r.days_overdue) }));
}

// --- Writes -----------------------------------------------------------------------------------------------------

export async function insertDocument(w: DbTransaction, d: {
  type: ContentDocumentType; pageId: string | null; route: string; slug: string | null; locale: string;
  audience: ContentAudience; fieldId: string | null; helpCategory: ContentHelpCategory | null;
  contextPageIds: readonly string[]; isCandid: boolean; faqSection: string | null; sourcePath: string;
  ownerStaffId: string; reviewByOn: string; isIndexable: boolean; status: 'scheduled' | 'published';
  publishAt: string | null; isOutcomesStudy: boolean;
}): Promise<string> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.documents
      (type, page_id, route, slug, locale, audience, field_id, help_category, context_page_ids, is_candid,
       faq_section, source_path, owner_staff_id, review_by_on, is_indexable, status, publish_at, first_published_at,
       is_outcomes_study)
    values (${d.type}, ${d.pageId}, ${d.route}, ${d.slug}, ${d.locale}, ${d.audience}, ${d.fieldId},
            ${d.helpCategory}, ${[...d.contextPageIds] as string[]}::text[], ${d.isCandid}, ${d.faqSection},
            ${d.sourcePath}, ${d.ownerStaffId}, ${d.reviewByOn}, ${d.isIndexable}, ${d.status}, ${d.publishAt},
            ${d.status === 'published' ? s`now()` : null}, ${d.isOutcomesStudy})
    on conflict (source_path) do nothing
    returning id`;
  if (rows[0]) return rows[0].id;
  const existing = await s<{ id: string }[]>`select id from content.documents where source_path = ${d.sourcePath}`;
  return existing[0]?.id as string;
}

export async function updateDocumentRegistry(w: DbTransaction, id: string, d: {
  audience: ContentAudience; fieldId: string | null; helpCategory: ContentHelpCategory | null;
  contextPageIds: readonly string[]; isCandid: boolean; faqSection: string | null; ownerStaffId: string;
  reviewByOn: string; isIndexable: boolean; isOutcomesStudy: boolean;
}): Promise<void> {
  const s = sql(w);
  await s`
    update content.documents
       set audience = ${d.audience}, field_id = ${d.fieldId}, help_category = ${d.helpCategory},
           context_page_ids = ${[...d.contextPageIds] as string[]}::text[], is_candid = ${d.isCandid},
           faq_section = ${d.faqSection}, owner_staff_id = ${d.ownerStaffId}, review_by_on = ${d.reviewByOn},
           is_indexable = ${d.isIndexable}, is_outcomes_study = ${d.isOutcomesStudy}
     where id = ${id}`;
}

export async function insertVersion(w: DbTransaction, v: {
  documentId: string; versionNo: number; gitCommitSha: string; sourceSha256: string; compiledSha256: string;
  release: string; title: string; summary: string | null; frontmatter: Record<string, unknown>;
  frontmatterSchemaVersion: number; bodyText: string; ledgerMetricKeys: readonly string[];
  figureDefinitionRefs: readonly unknown[]; benchmarkVersionIds: readonly string[]; copyGateKeys: readonly string[];
  consentIds: readonly string[]; mediaAssetIds: readonly string[]; accountPanels: readonly string[];
  authors: readonly unknown[]; readingMinutes: number | null; lintResult: Record<string, unknown>;
  lintRuleVersion: number; approvedByStaffId: string; correctionNote: string | null;
}): Promise<string> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.document_versions
      (document_id, version_no, git_commit_sha, source_sha256, compiled_sha256, release, title, summary,
       frontmatter, frontmatter_schema_version, body_text, ledger_metric_keys, figure_definition_refs,
       benchmark_version_ids, copy_gate_keys, consent_ids, media_asset_ids, account_panels, authors,
       reading_minutes, lint_result, lint_rule_version, approved_by_staff_id, published_at, status, correction_note)
    values (${v.documentId}, ${v.versionNo}, ${v.gitCommitSha}, ${v.sourceSha256}, ${v.compiledSha256}, ${v.release},
            ${v.title}, ${v.summary}, ${s.json(v.frontmatter as never)}, ${v.frontmatterSchemaVersion}, ${v.bodyText},
            ${[...v.ledgerMetricKeys] as string[]}::text[], ${s.json([...v.figureDefinitionRefs] as never)},
            ${[...v.benchmarkVersionIds] as string[]}::uuid[], ${[...v.copyGateKeys] as string[]}::text[],
            ${[...v.consentIds] as string[]}::uuid[], ${[...v.mediaAssetIds] as string[]}::uuid[],
            ${[...v.accountPanels] as string[]}::text[], ${s.json([...v.authors] as never)}, ${v.readingMinutes},
            ${s.json(v.lintResult as never)}, ${v.lintRuleVersion}, ${v.approvedByStaffId}, now(), 'published',
            ${v.correctionNote})
    returning id`;
  return rows[0]?.id as string;
}

export async function findVersionBySourceSha(tx: DbTransaction, documentId: string, sourceSha256: string): Promise<VersionRow | null> {
  const s = sql(tx);
  const rows = await s<RawDoc[]>`select ${s.unsafe(VER_COLS)} from content.document_versions where document_id = ${documentId} and source_sha256 = ${sourceSha256}`;
  return rows[0] ? toVersion(rows[0]) : null;
}

export async function supersedePreviousVersions(w: DbTransaction, documentId: string, keepVersionId: string): Promise<void> {
  const s = sql(w);
  await s`update content.document_versions set status = 'superseded' where document_id = ${documentId} and id <> ${keepVersionId} and status = 'published'`;
}

export async function publishDocumentRow(w: DbTransaction, documentId: string, versionId: string): Promise<void> {
  const s = sql(w);
  await s`
    update content.documents
       set status = 'published', current_version_id = ${versionId},
           first_published_at = coalesce(first_published_at, now())
     where id = ${documentId}`;
}

export async function retireDocumentRow(w: DbTransaction, documentId: string, r: { mode: 'redirect' | 'gone'; successorDocumentId: string | null; reason: string }): Promise<boolean> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    update content.documents
       set status = 'retired', retired_at = now(), retire_mode = ${r.mode},
           successor_document_id = ${r.successorDocumentId}, retire_reason = ${r.reason}
     where id = ${documentId} and status <> 'retired'
    returning id`;
  return rows.length === 1;
}

export async function withdrawVersions(w: DbTransaction, versionIds: readonly string[]): Promise<number> {
  if (versionIds.length === 0) return 0;
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    update content.document_versions set status = 'withdrawn'
     where id = any (${[...versionIds] as string[]}::uuid[]) and status in ('published', 'superseded')
    returning id`;
  return rows.length;
}

/** Versions that rely on a consent (CNT-6): revocation withdraws them and retires their documents `gone`. */
export async function listVersionsRelyingOnConsent(tx: DbTransaction, consentId: string): Promise<{ versionId: string; documentId: string; route: string; isCurrent: boolean; status: string }[]> {
  const s = sql(tx);
  const rows = await s<{ version_id: string; document_id: string; route: string; is_current: boolean; status: string }[]>`
    select v.id as version_id, v.document_id, d.route, (d.current_version_id = v.id) as is_current, v.status
      from content.document_versions v
      join content.documents d on d.id = v.document_id
     where ${consentId}::uuid = any (v.consent_ids) and v.status in ('published', 'superseded')`;
  return rows.map((r) => ({ versionId: r.version_id, documentId: r.document_id, route: r.route, isCurrent: r.is_current, status: r.status }));
}

export async function listScheduledDue(tx: DbTransaction, nowIso: string, limit: number): Promise<DocumentRow[]> {
  const s = sql(tx);
  const rows = await s<RawDoc[]>`
    select ${s.unsafe(DOC_COLS)} from content.documents
     where status = 'scheduled' and publish_at is not null and publish_at <= ${nowIso}
     order by publish_at
     limit ${limit}`;
  return rows.map(toDocument);
}

// --- Redirects --------------------------------------------------------------------------------------------------

export async function upsertRedirect(w: DbTransaction, r: { fromPath: string; toPath: string | null; statusCode: 301 | 410; reason: string; documentId: string | null }): Promise<string> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.redirects (from_path, to_path, status_code, reason, document_id, is_active)
    values (${r.fromPath}, ${r.toPath}, ${r.statusCode}, ${r.reason}, ${r.documentId}, true)
    on conflict (from_path) do update
       set to_path = excluded.to_path, status_code = excluded.status_code, reason = excluded.reason,
           document_id = excluded.document_id, is_active = true
    returning id`;
  return rows[0]?.id as string;
}

export async function findRedirect(tx: DbTransaction, fromPath: string): Promise<{ id: string; fromPath: string; toPath: string | null; statusCode: number; isActive: boolean } | null> {
  const s = sql(tx);
  const rows = await s<{ id: string; from_path: string; to_path: string | null; status_code: number; is_active: boolean }[]>`
    select id, from_path, to_path, status_code, is_active from content.redirects where from_path = ${fromPath}`;
  const r = rows[0];
  return r ? { id: r.id, fromPath: r.from_path, toPath: r.to_path, statusCode: int(r.status_code), isActive: r.is_active } : null;
}

export async function listActiveRedirects(tx: DbTransaction): Promise<{ fromPath: string; toPath: string | null; statusCode: number }[]> {
  const s = sql(tx);
  const rows = await s<{ from_path: string; to_path: string | null; status_code: number }[]>`
    select from_path, to_path, status_code from content.redirects where is_active order by from_path`;
  return rows.map((r) => ({ fromPath: r.from_path, toPath: r.to_path, statusCode: int(r.status_code) }));
}

// --- Article feedback -------------------------------------------------------------------------------------------

export async function insertArticleFeedback(w: DbTransaction, f: { documentVersionId: string; surface: 'public' | 'in_app'; isHelpful: boolean; comment: string | null; userId: string | null; sessionHash: string }): Promise<{ id: string; created: boolean }> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.article_feedback (document_version_id, surface, is_helpful, comment, user_id, session_hash)
    values (${f.documentVersionId}, ${f.surface}, ${f.isHelpful}, ${f.comment}, ${f.userId}, ${f.sessionHash})
    on conflict (document_version_id, session_hash) do nothing
    returning id`;
  if (rows[0]) return { id: rows[0].id, created: true };
  const existing = await s<{ id: string }[]>`select id from content.article_feedback where document_version_id = ${f.documentVersionId} and session_hash = ${f.sessionHash}`;
  return { id: existing[0]?.id as string, created: false };
}

/** Articles whose unhelpful share is worth the weekly content review (A-01, §5.2 `GetContentHealth`). */
export async function listUnhelpfulArticles(tx: DbTransaction, minVotes: number, limit: number): Promise<{ documentId: string; route: string; title: string; votes: number; unhelpfulBps: number }[]> {
  const s = sql(tx);
  const rows = await s<{ document_id: string; route: string; title: string; votes: string; unhelpful: string }[]>`
    select d.id as document_id, d.route, v.title, count(*)::text as votes,
           sum(case when f.is_helpful then 0 else 1 end)::text as unhelpful
      from content.article_feedback f
      join content.document_versions v on v.id = f.document_version_id
      join content.documents d on d.id = v.document_id
     group by d.id, d.route, v.title
    having count(*) >= ${minVotes}
     order by (sum(case when f.is_helpful then 0 else 1 end)::numeric / count(*)) desc
     limit ${limit}`;
  return rows.map((r) => {
    const votes = int(r.votes);
    const unhelpful = int(r.unhelpful);
    return { documentId: r.document_id, route: r.route, title: r.title, votes, unhelpfulBps: votes === 0 ? 0 : Math.round((unhelpful / votes) * 10_000) };
  });
}

export async function listFeedbackOfUser(tx: DbTransaction, userId: string): Promise<{ route: string; isHelpful: boolean; comment: string | null; recordedAt: string }[]> {
  const s = sql(tx);
  const rows = await s<{ route: string; is_helpful: boolean; comment: string | null; recorded_at: Date }[]>`
    select d.route, f.is_helpful, f.comment, f.recorded_at
      from content.article_feedback f
      join content.document_versions v on v.id = f.document_version_id
      join content.documents d on d.id = v.document_id
     where f.user_id = ${userId}
     order by f.recorded_at`;
  return rows.map((r) => ({ route: r.route, isHelpful: r.is_helpful, comment: r.comment, recordedAt: isoRequired(r.recorded_at) }));
}
