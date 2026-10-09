/**
 * SQL for score-band schemes, qualifications, their versioned definitions and engagement links (12 §2.2, §3.5).
 * Published versions are immutable (trigger `qualification_versions__immutable_after_publish`); this file never
 * updates one except to move `published → superseded`.
 */
import type { DbTransaction, Instant } from '@pantheons/kernel';
import type { AggregationMethod } from '../domain/qualification';
import { BandSchemeV1, QualificationCriteriaV1, type Band, type QualificationCriterion } from '../domain/schemas';
import { at, sql } from './rows';

// ---- score_band_schemes ----------------------------------------------------------------------------------------

export interface BandSchemeRow {
  readonly id: string;
  readonly code: string;
  readonly versionNo: number;
  readonly status: 'draft' | 'published' | 'superseded';
  readonly bands: Band[];
  readonly minNToShow: number;
  readonly publishedBy: string | null;
}

type SchemeSql = { id: string; code: string; version_no: number; status: BandSchemeRow['status']; bands: unknown; min_n_to_show: number; published_by: string | null };
function mapScheme(r: SchemeSql): BandSchemeRow {
  const bands = BandSchemeV1.safeParse(r.bands);
  return { id: r.id, code: r.code, versionNo: r.version_no, status: r.status, bands: bands.success ? [...bands.data].sort((a, b) => a.rank - b.rank) : [], minNToShow: r.min_n_to_show, publishedBy: r.published_by };
}

export async function getBandScheme(tx: DbTransaction, schemeId: string, forUpdate = false): Promise<BandSchemeRow | null> {
  const rows = await sql(tx).unsafe<SchemeSql[]>(`select id, code, version_no, status, bands, min_n_to_show, published_by from vetting.score_band_schemes where id = $1${forUpdate ? ' for update' : ''}`, [schemeId]);
  return rows[0] ? mapScheme(rows[0]) : null;
}

export async function getBandSchemesByIds(tx: DbTransaction, ids: readonly string[]): Promise<Map<string, BandSchemeRow>> {
  if (ids.length === 0) return new Map();
  const s = sql(tx);
  const rows = await s<SchemeSql[]>`select id, code, version_no, status, bands, min_n_to_show, published_by from vetting.score_band_schemes where id = any(${s.array([...new Set(ids)])}::uuid[])`;
  return new Map(rows.map((r) => [r.id, mapScheme(r)]));
}

export async function publishBandScheme(writer: DbTransaction, schemeId: string, publishedBy: string, approvedBy: string, decisionRecordId: string): Promise<void> {
  const s = sql(writer);
  const rows = await s<{ code: string }[]>`select code from vetting.score_band_schemes where id = ${schemeId}`;
  const code = rows[0]?.code;
  await s`update vetting.score_band_schemes set status = 'superseded' where code = ${code ?? ''} and status = 'published' and id <> ${schemeId}`;
  await s`update vetting.score_band_schemes set status = 'published', published_at = now(), published_by = ${publishedBy},
            approved_by = ${approvedBy}, decision_record_id = ${decisionRecordId} where id = ${schemeId}`;
}

// ---- qualifications and versions ------------------------------------------------------------------------------

export interface QualificationRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly fieldId: string;
  readonly status: 'active' | 'retired';
  readonly retiredAt: Instant | null;
  readonly currentVersionId: string | null;
  readonly lockVersion: number;
}

type QualSql = { id: string; slug: string; name: string; field_id: string; status: 'active' | 'retired'; retired_at: Date | null; current_version_id: string | null; lock_version: number };
const mapQual = (r: QualSql): QualificationRow => ({ id: r.id, slug: r.slug, name: r.name, fieldId: r.field_id, status: r.status, retiredAt: at(r.retired_at), currentVersionId: r.current_version_id, lockVersion: r.lock_version });

export async function getQualification(tx: DbTransaction, qualificationId: string, forUpdate = false): Promise<QualificationRow | null> {
  const rows = await sql(tx).unsafe<QualSql[]>(`select id, slug, name, field_id, status, retired_at, current_version_id, lock_version from vetting.qualifications where id = $1${forUpdate ? ' for update' : ''}`, [qualificationId]);
  return rows[0] ? mapQual(rows[0]) : null;
}

export async function getQualificationBySlug(tx: DbTransaction, slug: string): Promise<QualificationRow | null> {
  const rows = await sql(tx)<QualSql[]>`select id, slug, name, field_id, status, retired_at, current_version_id, lock_version from vetting.qualifications where slug = ${slug}`;
  return rows[0] ? mapQual(rows[0]) : null;
}

export async function listQualifications(tx: DbTransaction, filter: { fieldId?: string; ids?: readonly string[] } = {}): Promise<QualificationRow[]> {
  const s = sql(tx);
  const rows = await s<QualSql[]>`
    select id, slug, name, field_id, status, retired_at, current_version_id, lock_version from vetting.qualifications
     where (${filter.fieldId ?? null}::uuid is null or field_id = ${filter.fieldId ?? null})
       and (${filter.ids === undefined} or id = any(${s.array((filter.ids ?? []) as string[])}::uuid[]))
     order by name`;
  return rows.map(mapQual);
}

export async function insertQualification(writer: DbTransaction, q: { slug: string; name: string; fieldId: string }): Promise<string> {
  const rows = await sql(writer)<{ id: string }[]>`insert into vetting.qualifications (slug, name, field_id) values (${q.slug}, ${q.name}, ${q.fieldId}) returning id`;
  return rows[0]?.id as string;
}

export async function retireQualification(writer: DbTransaction, qualificationId: string, now: Instant): Promise<void> {
  await sql(writer)`update vetting.qualifications set status = 'retired', retired_at = ${now} where id = ${qualificationId} and status = 'active'`;
}

export interface VersionRow {
  readonly id: string;
  readonly qualificationId: string;
  readonly versionNo: number;
  readonly status: 'draft' | 'published' | 'superseded';
  readonly format: 'written' | 'conversation';
  readonly description: string;
  readonly standardVersionId: string | null;
  readonly itemSetRef: string | null;
  readonly labOrgId: string | null;
  readonly briefCount: number;
  readonly briefTypeIds: string[];
  readonly rateCardId: string;
  readonly estimateMinSeconds: number;
  readonly estimateMaxSeconds: number;
  readonly bandSchemeId: string;
  readonly thresholdBandCode: string;
  readonly criteria: QualificationCriterion[];
  readonly aggregationMethod: AggregationMethod;
  readonly maxAttempts: number;
  readonly cooloffDays: number;
  readonly validForDays: number | null;
  readonly resumeWindowDays: number;
  readonly aiToolsPolicy: 'not_allowed' | 'allowed_disclosed';
  readonly proctoring: 'none' | 'client_required_disclosed';
  readonly publishedAt: Instant | null;
  readonly publishedBy: string | null;
}

type VersionSql = {
  id: string; qualification_id: string; version_no: number; status: VersionRow['status']; format: VersionRow['format']; description: string; standard_version_id: string | null;
  item_set_ref: string | null; lab_org_id: string | null; brief_count: number; brief_type_ids: string[]; rate_card_id: string; estimate_min_seconds: number; estimate_max_seconds: number;
  band_scheme_id: string; threshold_band_code: string; criteria: unknown; aggregation_method: AggregationMethod; max_attempts: number; cooloff_days: number; valid_for_days: number | null;
  resume_window_days: number; ai_tools_policy: VersionRow['aiToolsPolicy']; proctoring: VersionRow['proctoring']; published_at: Date | null; published_by: string | null;
};
const VERSION_COLUMNS = `id, qualification_id, version_no, status, format, description, standard_version_id, item_set_ref, lab_org_id, brief_count, brief_type_ids,
  rate_card_id, estimate_min_seconds, estimate_max_seconds, band_scheme_id, threshold_band_code, criteria, aggregation_method, max_attempts, cooloff_days,
  valid_for_days, resume_window_days, ai_tools_policy, proctoring, published_at, published_by`;
function mapVersion(r: VersionSql): VersionRow {
  const criteria = QualificationCriteriaV1.safeParse(r.criteria);
  return {
    id: r.id, qualificationId: r.qualification_id, versionNo: r.version_no, status: r.status, format: r.format, description: r.description, standardVersionId: r.standard_version_id,
    itemSetRef: r.item_set_ref, labOrgId: r.lab_org_id, briefCount: r.brief_count, briefTypeIds: r.brief_type_ids, rateCardId: r.rate_card_id, estimateMinSeconds: r.estimate_min_seconds,
    estimateMaxSeconds: r.estimate_max_seconds, bandSchemeId: r.band_scheme_id, thresholdBandCode: r.threshold_band_code, criteria: criteria.success ? criteria.data : [],
    aggregationMethod: r.aggregation_method, maxAttempts: r.max_attempts, cooloffDays: r.cooloff_days, validForDays: r.valid_for_days, resumeWindowDays: r.resume_window_days,
    aiToolsPolicy: r.ai_tools_policy, proctoring: r.proctoring, publishedAt: at(r.published_at), publishedBy: r.published_by,
  };
}

export async function getVersion(tx: DbTransaction, versionId: string, forUpdate = false): Promise<VersionRow | null> {
  const rows = await sql(tx).unsafe<VersionSql[]>(`select ${VERSION_COLUMNS} from vetting.qualification_versions where id = $1${forUpdate ? ' for update' : ''}`, [versionId]);
  return rows[0] ? mapVersion(rows[0]) : null;
}

export async function getVersionsByIds(tx: DbTransaction, ids: readonly string[]): Promise<Map<string, VersionRow>> {
  if (ids.length === 0) return new Map();
  const rows = await sql(tx).unsafe<VersionSql[]>(`select ${VERSION_COLUMNS} from vetting.qualification_versions where id = any($1::uuid[])`, [[...new Set(ids)]]);
  return new Map(rows.map((r) => [r.id, mapVersion(r)]));
}

export async function getDraftVersion(tx: DbTransaction, qualificationId: string): Promise<VersionRow | null> {
  const rows = await sql(tx).unsafe<VersionSql[]>(`select ${VERSION_COLUMNS} from vetting.qualification_versions where qualification_id = $1 and status = 'draft'`, [qualificationId]);
  return rows[0] ? mapVersion(rows[0]) : null;
}

export async function nextVersionNo(tx: DbTransaction, qualificationId: string): Promise<number> {
  const rows = await sql(tx)<{ n: number }[]>`select coalesce(max(version_no), 0) + 1 as n from vetting.qualification_versions where qualification_id = ${qualificationId}`;
  return Number(rows[0]?.n ?? 1);
}

export interface VersionDraftInput {
  readonly format: 'written' | 'conversation';
  readonly description: string;
  readonly standardVersionId: string | null;
  readonly itemSetRef: string | null;
  readonly labOrgId: string | null;
  readonly briefCount: number;
  readonly briefTypeIds: readonly string[];
  readonly rateCardId: string;
  readonly estimateMinSeconds: number;
  readonly estimateMaxSeconds: number;
  readonly bandSchemeId: string;
  readonly thresholdBandCode: string;
  readonly criteria: readonly QualificationCriterion[];
  readonly aggregationMethod: AggregationMethod;
  readonly maxAttempts: number;
  readonly cooloffDays: number;
  readonly validForDays: number | null;
  readonly resumeWindowDays: number;
  readonly aiToolsPolicy: 'not_allowed' | 'allowed_disclosed';
  readonly proctoring: 'none' | 'client_required_disclosed';
}

export async function upsertDraftVersion(writer: DbTransaction, qualificationId: string, versionNo: number, v: VersionDraftInput, existingDraftId: string | null): Promise<string> {
  const s = sql(writer);
  if (existingDraftId !== null) {
    await s`update vetting.qualification_versions set format = ${v.format}, description = ${v.description}, standard_version_id = ${v.standardVersionId},
        item_set_ref = ${v.itemSetRef}, lab_org_id = ${v.labOrgId}, brief_count = ${v.briefCount}, brief_type_ids = ${s.array(v.briefTypeIds as string[])}::uuid[],
        rate_card_id = ${v.rateCardId}, estimate_min_seconds = ${v.estimateMinSeconds}, estimate_max_seconds = ${v.estimateMaxSeconds},
        band_scheme_id = ${v.bandSchemeId}, threshold_band_code = ${v.thresholdBandCode}, criteria = ${s.json(v.criteria as never)},
        aggregation_method = ${v.aggregationMethod}, max_attempts = ${v.maxAttempts}, cooloff_days = ${v.cooloffDays}, valid_for_days = ${v.validForDays},
        resume_window_days = ${v.resumeWindowDays}, ai_tools_policy = ${v.aiToolsPolicy}, proctoring = ${v.proctoring}
      where id = ${existingDraftId} and status = 'draft'`;
    return existingDraftId;
  }
  const rows = await s<{ id: string }[]>`
    insert into vetting.qualification_versions (qualification_id, version_no, status, format, description, standard_version_id, item_set_ref, lab_org_id,
      brief_count, brief_type_ids, rate_card_id, estimate_min_seconds, estimate_max_seconds, band_scheme_id, threshold_band_code, criteria,
      aggregation_method, max_attempts, cooloff_days, valid_for_days, resume_window_days, ai_tools_policy, proctoring)
    values (${qualificationId}, ${versionNo}, 'draft', ${v.format}, ${v.description}, ${v.standardVersionId}, ${v.itemSetRef}, ${v.labOrgId},
      ${v.briefCount}, ${s.array(v.briefTypeIds as string[])}::uuid[], ${v.rateCardId}, ${v.estimateMinSeconds}, ${v.estimateMaxSeconds}, ${v.bandSchemeId},
      ${v.thresholdBandCode}, ${s.json(v.criteria as never)}, ${v.aggregationMethod}, ${v.maxAttempts}, ${v.cooloffDays}, ${v.validForDays},
      ${v.resumeWindowDays}, ${v.aiToolsPolicy}, ${v.proctoring})
    returning id`;
  return rows[0]?.id as string;
}

/** Publishes a draft and supersedes the previous published version in one transaction (12 §3.5). */
export async function publishVersion(writer: DbTransaction, v: { versionId: string; qualificationId: string; publishedBy: string; approvedBy: string; decisionRecordId: string }): Promise<void> {
  const s = sql(writer);
  await s`update vetting.qualification_versions set status = 'superseded' where qualification_id = ${v.qualificationId} and status = 'published'`;
  await s`update vetting.qualification_versions set status = 'published', published_at = now(), published_by = ${v.publishedBy},
            approved_by = ${v.approvedBy}, decision_record_id = ${v.decisionRecordId} where id = ${v.versionId} and status = 'draft'`;
  await s`update vetting.qualifications set current_version_id = ${v.versionId} where id = ${v.qualificationId}`;
}

// ---- qualification_engagements --------------------------------------------------------------------------------

export interface EngagementLinkRow {
  readonly id: string;
  readonly qualificationId: string;
  readonly labOrgId: string;
  readonly engagementId: string;
  readonly acceptedBandCode: string;
}

/** Links of an engagement (system role: 12 builds checklists from them). */
export async function linksForEngagement(tx: DbTransaction, engagementId: string): Promise<EngagementLinkRow[]> {
  const rows = await sql(tx)<{ id: string; qualification_id: string; lab_org_id: string; engagement_id: string; accepted_band_code: string }[]>`
    select id, qualification_id, lab_org_id, engagement_id, accepted_band_code from vetting.qualification_engagements
     where engagement_id = ${engagementId} and unlinked_at is null`;
  return rows.map((r) => ({ id: r.id, qualificationId: r.qualification_id, labOrgId: r.lab_org_id, engagementId: r.engagement_id, acceptedBandCode: r.accepted_band_code }));
}

export async function linkQualification(writer: DbTransaction, l: { qualificationId: string; labOrgId: string; engagementId: string; acceptedBandCode: string }): Promise<{ id: string; created: boolean }> {
  const s = sql(writer);
  const existing = await s<{ id: string }[]>`select id from vetting.qualification_engagements where qualification_id = ${l.qualificationId} and engagement_id = ${l.engagementId} and unlinked_at is null`;
  if (existing[0]) {
    await s`update vetting.qualification_engagements set accepted_band_code = ${l.acceptedBandCode} where id = ${existing[0].id}`;
    return { id: existing[0].id, created: false };
  }
  const rows = await s<{ id: string }[]>`insert into vetting.qualification_engagements (qualification_id, lab_org_id, engagement_id, accepted_band_code)
    values (${l.qualificationId}, ${l.labOrgId}, ${l.engagementId}, ${l.acceptedBandCode}) returning id`;
  return { id: rows[0]?.id as string, created: true };
}

export async function unlinkQualification(writer: DbTransaction, qualificationId: string, engagementId: string, now: Instant): Promise<boolean> {
  const rows = await sql(writer)<{ id: string }[]>`update vetting.qualification_engagements set unlinked_at = ${now}
    where qualification_id = ${qualificationId} and engagement_id = ${engagementId} and unlinked_at is null returning id`;
  return rows.length > 0;
}

/** Public "used by N engagements" (12 §6.2): counts only, through the definer function. */
export async function usageCounts(tx: DbTransaction, qualificationIds: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const id of new Set(qualificationIds)) {
    const rows = await sql(tx)<{ n: number }[]>`select vetting.qualification_usage_counts(${id}) as n`;
    out.set(id, Number(rows[0]?.n ?? 0));
  }
  return out;
}
