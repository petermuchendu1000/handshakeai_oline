/**
 * Gold sets, versions, items, adjudications, calibration rounds and results (16 §2.2, §3.6–§3.8, §4.5, §4.6).
 */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, q, type Sql } from './sql';

export interface GoldSetRow { id: string; labOrgId: string | null; projectId: string | null; fieldId: string; briefType: string; name: string; source: string; purpose: string; status: string }
export interface GoldVersionRow { id: string; labOrgId: string | null; goldSetId: string; versionNo: number; standardVersionId: string; status: string; itemCount: number; contentSha256: string | null; publishedAt: string | null }
export interface GoldItemRow {
  id: string; labOrgId: string | null; goldSetVersionId: string; itemId: string; referenceValues: Record<string, string | number> | null; rationale: string | null;
  adjudicatorCount: number; adjudicationAgreementBps: number | null; status: string; exposureCount: number; retireReason: string | null;
}

export async function goldSetById(tx: DbTransaction, id: string): Promise<GoldSetRow | null> {
  const rows = await q(tx)<GoldSetRow[]>`select id, lab_org_id as "labOrgId", project_id as "projectId", field_id as "fieldId", brief_type as "briefType", name, source, purpose, status from quality.gold_sets where id = ${id}`;
  return rows[0] ?? null;
}

export async function goldSets(tx: DbTransaction): Promise<GoldSetRow[]> {
  return q(tx)<GoldSetRow[]>`select id, lab_org_id as "labOrgId", project_id as "projectId", field_id as "fieldId", brief_type as "briefType", name, source, purpose, status from quality.gold_sets order by created_at desc limit 200`;
}

export async function insertGoldSet(sql: Sql, s: Omit<GoldSetRow, 'id' | 'status'>): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.gold_sets (lab_org_id, project_id, field_id, brief_type, name, source, purpose)
    values (${s.labOrgId}, ${s.projectId}, ${s.fieldId}, ${s.briefType}, ${s.name}, ${s.source}, ${s.purpose}) returning id`;
  return (rows[0] as { id: string }).id;
}

const VERSION_COLUMNS = `id, lab_org_id as "labOrgId", gold_set_id as "goldSetId", version_no as "versionNo", standard_version_id as "standardVersionId", status, item_count as "itemCount", content_sha256 as "contentSha256", published_at as "publishedAt"`;

export async function versionsOf(tx: DbTransaction, goldSetIds: readonly string[]): Promise<GoldVersionRow[]> {
  if (goldSetIds.length === 0) return [];
  const rows = await q(tx).unsafe<GoldVersionRow[]>(`select ${VERSION_COLUMNS} from quality.gold_set_versions where gold_set_id = any($1::uuid[]) order by version_no desc`, [goldSetIds as string[]]);
  return rows.map((r) => ({ ...r, publishedAt: iso(r.publishedAt) }));
}

export async function versionById(tx: DbTransaction, id: string, forUpdate = false): Promise<GoldVersionRow | null> {
  const rows = await q(tx).unsafe<GoldVersionRow[]>(`select ${VERSION_COLUMNS} from quality.gold_set_versions where id = $1${forUpdate ? ' for update' : ''}`, [id]);
  return rows[0] ? { ...rows[0], publishedAt: iso(rows[0].publishedAt) } : null;
}

export async function publishedVersionFor(tx: DbTransaction, fieldId: string, purpose: string, labOrgId: string | null, standardVersionId: string | null): Promise<GoldVersionRow | null> {
  const rows = await q(tx).unsafe<GoldVersionRow[]>(
    `select v.id, v.lab_org_id as "labOrgId", v.gold_set_id as "goldSetId", v.version_no as "versionNo", v.standard_version_id as "standardVersionId",
            v.status, v.item_count as "itemCount", v.content_sha256 as "contentSha256", v.published_at as "publishedAt" from quality.gold_set_versions v join quality.gold_sets s on s.id = v.gold_set_id
      where v.status = 'published' and s.status = 'active' and s.field_id = $1 and s.purpose = $2
        and (s.lab_org_id is null or s.lab_org_id is not distinct from $3::uuid)
        and ($4::uuid is null or v.standard_version_id = $4::uuid)
      order by (s.lab_org_id is not null) desc, v.published_at desc limit 1`,
    [fieldId, purpose, labOrgId, standardVersionId],
  );
  return rows[0] ? { ...rows[0], publishedAt: iso(rows[0].publishedAt) } : null;
}

export async function insertVersion(sql: Sql, v: { labOrgId: string | null; goldSetId: string; standardVersionId: string; supersedesVersionId: string | null }): Promise<{ id: string; versionNo: number }> {
  const rows = await sql<{ id: string; version_no: number }[]>`
    insert into quality.gold_set_versions (lab_org_id, gold_set_id, version_no, standard_version_id, supersedes_version_id)
    values (${v.labOrgId}, ${v.goldSetId}, coalesce((select max(version_no) from quality.gold_set_versions where gold_set_id = ${v.goldSetId}), 0) + 1,
      ${v.standardVersionId}, ${v.supersedesVersionId}) returning id, version_no`;
  const r = rows[0] as { id: string; version_no: number };
  return { id: r.id, versionNo: r.version_no };
}

export async function publishVersion(sql: Sql, id: string, p: { contentSha256: string; itemCount: number; publishedAt: string; decisionRecordId: string }): Promise<{ supersededId: string | null }> {
  const set = await sql<{ gold_set_id: string }[]>`select gold_set_id from quality.gold_set_versions where id = ${id}`;
  const prev = await sql<{ id: string }[]>`
    update quality.gold_set_versions set status = 'superseded' where gold_set_id = ${(set[0] as { gold_set_id: string }).gold_set_id} and status = 'published' returning id`;
  await sql`update quality.gold_set_versions set status = 'published', content_sha256 = ${p.contentSha256}, item_count = ${p.itemCount},
              published_at = ${p.publishedAt}, decision_record_id = ${p.decisionRecordId} where id = ${id} and status = 'draft'`;
  return { supersededId: prev[0]?.id ?? null };
}

const ITEM_COLUMNS = `id, lab_org_id as "labOrgId", gold_set_version_id as "goldSetVersionId", item_id as "itemId", reference_values as "referenceValues", rationale,
  adjudicator_count as "adjudicatorCount", adjudication_agreement_bps as "adjudicationAgreementBps", status, exposure_count as "exposureCount", retire_reason as "retireReason"`;

export async function itemsOfVersion(tx: DbTransaction, versionId: string): Promise<GoldItemRow[]> {
  return q(tx).unsafe<GoldItemRow[]>(`select ${ITEM_COLUMNS} from quality.gold_items where gold_set_version_id = $1 order by created_at`, [versionId]);
}

export async function goldItemById(tx: DbTransaction, id: string): Promise<GoldItemRow | null> {
  const rows = await q(tx).unsafe<GoldItemRow[]>(`select ${ITEM_COLUMNS} from quality.gold_items where id = $1 for update`, [id]);
  return rows[0] ?? null;
}

export async function insertGoldItem(sql: Sql, labOrgId: string | null, versionId: string, itemId: string): Promise<string | null> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.gold_items (lab_org_id, gold_set_version_id, item_id) values (${labOrgId}, ${versionId}, ${itemId})
    on conflict (gold_set_version_id, item_id) do nothing returning id`;
  return rows[0]?.id ?? null;
}

export async function activateGoldItem(sql: Sql, id: string, values: Record<string, string | number>, rationale: string, adjudicatorCount: number, agreementBps: number): Promise<void> {
  await sql`update quality.gold_items set status = 'active', reference_values = ${sql.json(values as never)}, rationale = ${rationale},
              adjudicator_count = ${adjudicatorCount}, adjudication_agreement_bps = ${agreementBps}, disputed_at = null where id = ${id}`;
}

export async function setGoldItemCounts(sql: Sql, id: string, adjudicatorCount: number, agreementBps: number | null): Promise<void> {
  await sql`update quality.gold_items set adjudicator_count = ${adjudicatorCount}, adjudication_agreement_bps = ${agreementBps} where id = ${id}`;
}

export async function disputeGoldItem(sql: Sql, id: string, at: string): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`update quality.gold_items set status = 'disputed', disputed_at = ${at} where id = ${id} and status = 'active' returning id`;
  return rows.length === 1;
}

export async function reactivateGoldItem(sql: Sql, id: string): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`update quality.gold_items set status = 'active' where id = ${id} and status = 'disputed' returning id`;
  return rows.length === 1;
}

export async function retireGoldItem(sql: Sql, id: string, reason: string, at: string, decisionRecordId: string): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update quality.gold_items set status = 'retired', retired_at = ${at}, retire_reason = ${reason}, retire_decision_record_id = ${decisionRecordId}
     where id = ${id} and status <> 'retired' returning id`;
  return rows.length === 1;
}

export async function bumpExposure(sql: Sql, id: string): Promise<void> {
  await sql`update quality.gold_items set exposure_count = exposure_count + 1 where id = ${id}`;
}

export interface AdjudicationRow { id: string; goldItemId: string; adjudicatorPractitionerId: string | null; adjudicatorUserId: string; role: 'referee' | 'standards_author' | 'lab_reference'; round: 'initial' | 're_adjudication'; values: Record<string, string | number>; recordedAt: string }

export async function adjudicationsOf(tx: DbTransaction, goldItemIds: readonly string[]): Promise<AdjudicationRow[]> {
  if (goldItemIds.length === 0) return [];
  const rows = await q(tx)<AdjudicationRow[]>`
    select id, gold_item_id as "goldItemId", adjudicator_practitioner_id as "adjudicatorPractitionerId", adjudicator_user_id as "adjudicatorUserId",
           adjudicator_role as role, round, "values", recorded_at as "recordedAt"
      from quality.adjudications where gold_item_id = any(${goldItemIds as string[]}) order by recorded_at`;
  return rows.map((r) => ({ ...r, recordedAt: iso(r.recordedAt) as string }));
}

export async function insertAdjudication(sql: Sql, a: { labOrgId: string | null; goldItemId: string; practitionerId: string | null; userId: string; role: string; round: string; values: Record<string, string | number>; rationaleSha256: string; workSessionId: string | null }): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.adjudications (lab_org_id, gold_item_id, adjudicator_practitioner_id, adjudicator_user_id, adjudicator_role, round, "values", rationale_sha256, work_session_id)
    values (${a.labOrgId}, ${a.goldItemId}, ${a.practitionerId}, ${a.userId}, ${a.role}, ${a.round}, ${sql.json(a.values as never)}, ${a.rationaleSha256}, ${a.workSessionId})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export interface RoundRow {
  id: string; labOrgId: string | null; engagementId: string | null; purpose: string; practitionerId: string; fieldId: string; goldSetVersionId: string; roundNo: number;
  itemCount: number; thresholdCount: number; status: string; outcome: string | null; matchedCount: number | null; scoredCount: number | null; pendingDisputeCount: number;
  firstCompletedOutcome: string | null; completedAt: string | null;
}

const ROUND_COLUMNS = `id, lab_org_id as "labOrgId", engagement_id as "engagementId", purpose, practitioner_id as "practitionerId", field_id as "fieldId",
  gold_set_version_id as "goldSetVersionId", round_no as "roundNo", item_count as "itemCount", threshold_count as "thresholdCount", status, outcome,
  matched_count as "matchedCount", scored_count as "scoredCount", pending_dispute_count as "pendingDisputeCount",
  first_completed_outcome as "firstCompletedOutcome", completed_at as "completedAt"`;

export async function roundById(tx: DbTransaction, id: string, forUpdate = false): Promise<RoundRow | null> {
  const rows = await q(tx).unsafe<RoundRow[]>(`select ${ROUND_COLUMNS} from quality.calibration_rounds where id = $1${forUpdate ? ' for update' : ''}`, [id]);
  return rows[0] ? { ...rows[0], completedAt: iso(rows[0].completedAt) } : null;
}

export async function roundsOf(tx: DbTransaction, practitionerId: string, engagementId: string | null): Promise<RoundRow[]> {
  const rows = await q(tx).unsafe<RoundRow[]>(
    `select ${ROUND_COLUMNS} from quality.calibration_rounds where practitioner_id = $1 and ($2::uuid is null or engagement_id = $2::uuid) order by created_at desc`,
    [practitionerId, engagementId],
  );
  return rows.map((r) => ({ ...r, completedAt: iso(r.completedAt) }));
}

export async function openRoundsWhere(tx: DbTransaction, practitionerId: string, engagementId: string | null): Promise<RoundRow[]> {
  const rows = await q(tx).unsafe<RoundRow[]>(
    `select ${ROUND_COLUMNS} from quality.calibration_rounds where practitioner_id = $1 and ($2::uuid is null or engagement_id = $2::uuid) and status in ('issued','in_progress') for update`,
    [practitionerId, engagementId],
  );
  return rows.map((r) => ({ ...r, completedAt: iso(r.completedAt) }));
}

/** Active items of a version never served to the practitioner as calibration or gold check. */
export async function unseenActiveItems(tx: DbTransaction, versionId: string, practitionerId: string): Promise<GoldItemRow[]> {
  return q(tx).unsafe<GoldItemRow[]>(
    `select ${ITEM_COLUMNS} from quality.gold_items g where g.gold_set_version_id = $1 and g.status = 'active'
       and not exists (select 1 from quality.calibration_results r join quality.calibration_rounds c on c.id = r.calibration_round_id
                        where r.gold_item_id = g.id and c.practitioner_id = $2)
       and not exists (select 1 from quality.calibration_rounds c where c.practitioner_id = $2 and c.status in ('issued','in_progress','scoring')
                        and c.gold_set_version_id = g.gold_set_version_id)`,
    [versionId, practitionerId],
  );
}

export async function insertRound(sql: Sql, r: { labOrgId: string | null; engagementId: string | null; purpose: string; practitionerId: string; fieldId: string; goldSetVersionId: string; itemCount: number; thresholdCount: number }): Promise<{ id: string; roundNo: number }> {
  const rows = await sql<{ id: string; round_no: number }[]>`
    insert into quality.calibration_rounds (lab_org_id, engagement_id, purpose, practitioner_id, field_id, gold_set_version_id, round_no, item_count, threshold_count)
    values (${r.labOrgId}, ${r.engagementId}, ${r.purpose}, ${r.practitionerId}, ${r.fieldId}, ${r.goldSetVersionId},
      coalesce((select max(round_no) from quality.calibration_rounds where practitioner_id = ${r.practitionerId}
                and coalesce(engagement_id, field_id) = coalesce(${r.engagementId}::uuid, ${r.fieldId}::uuid) and purpose = ${r.purpose}), 0) + 1,
      ${r.itemCount}, ${r.thresholdCount}) returning id, round_no`;
  const row = rows[0] as { id: string; round_no: number };
  return { id: row.id, roundNo: row.round_no };
}

export async function setRoundStatus(sql: Sql, id: string, from: readonly string[], to: string, extra: { outcome?: string; matched?: number; scored?: number; firstCompleted?: string | null; completedAt?: string; pendingDisputes?: number } = {}): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update quality.calibration_rounds set status = ${to},
      outcome = coalesce(${extra.outcome ?? null}, outcome), matched_count = coalesce(${extra.matched ?? null}::int, matched_count),
      scored_count = coalesce(${extra.scored ?? null}::int, scored_count), first_completed_outcome = coalesce(first_completed_outcome, ${extra.firstCompleted ?? null}),
      completed_at = coalesce(completed_at, ${extra.completedAt ?? null}::timestamptz), pending_dispute_count = coalesce(${extra.pendingDisputes ?? null}::int, pending_dispute_count)
     where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}

export interface ResultRow { id: string; roundId: string; goldItemId: string; briefId: string; submissionId: string; unitResults: Record<string, unknown>; isMatch: boolean; decidingClauseId: string | null; status: string; resultVersion: number; recordedAt: string }

export async function latestResults(tx: DbTransaction, roundId: string): Promise<ResultRow[]> {
  const rows = await q(tx)<ResultRow[]>`
    select distinct on (gold_item_id) id, calibration_round_id as "roundId", gold_item_id as "goldItemId", brief_id as "briefId", submission_id as "submissionId",
           unit_results as "unitResults", is_match as "isMatch", deciding_clause_id as "decidingClauseId", status, result_version as "resultVersion", recorded_at as "recordedAt"
      from quality.calibration_results where calibration_round_id = ${roundId} order by gold_item_id, result_version desc`;
  return rows.map((r) => ({ ...r, recordedAt: iso(r.recordedAt) as string }));
}

export async function insertResult(sql: Sql, r: { labOrgId: string | null; roundId: string; goldItemId: string; briefId: string; submissionId: string; unitResults: Record<string, unknown>; isMatch: boolean; decidingClauseId: string | null; status: string; supersedesId: string | null; resultVersion: number }): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.calibration_results (lab_org_id, calibration_round_id, gold_item_id, brief_id, submission_id, unit_results, is_match, deciding_clause_id, status, result_version, supersedes_id)
    values (${r.labOrgId}, ${r.roundId}, ${r.goldItemId}, ${r.briefId}, ${r.submissionId}, ${sql.json(r.unitResults as never)}, ${r.isMatch}, ${r.decidingClauseId}, ${r.status}, ${r.resultVersion}, ${r.supersedesId})
    returning id`;
  return (rows[0] as { id: string }).id;
}

/** Rounds whose latest results include the gold item (recalculation after a reference change). */
export async function roundsScoredOn(tx: DbTransaction, goldItemId: string): Promise<string[]> {
  const rows = await q(tx)<{ id: string }[]>`select distinct calibration_round_id as id from quality.calibration_results where gold_item_id = ${goldItemId}`;
  return rows.map((r) => r.id);
}

/** First-revision independent ratings of the item's reference units (GD-1). */
export async function ratingsForGoldItem(tx: DbTransaction, itemId: string, unitKeys: readonly string[]): Promise<{ raterId: string; unitKey: string; value: string }[]> {
  if (unitKeys.length === 0) return [];
  return q(tx)<{ raterId: string; unitKey: string; value: string }[]>`
    select distinct on (rater_practitioner_id, unit_key) rater_practitioner_id as "raterId", unit_key as "unitKey", coalesce(value_cat, value_num::text) as value
      from quality.rating_observations where item_id = ${itemId} and unit_key = any(${unitKeys as string[]}) and is_independent and not excluded
       and rater_role = 'author' and is_first_revision and rater_practitioner_id is not null
     order by rater_practitioner_id, unit_key, observed_at`;
}

/** Active, under-exposed items of a published version never served to the practitioner (gold injection, 16 §5.2). */
export async function unseenActiveItemsForInjection(tx: DbTransaction, versionId: string, practitionerId: string, maxExposures: number): Promise<GoldItemRow[]> {
  return q(tx).unsafe<GoldItemRow[]>(
    `select ${ITEM_COLUMNS} from quality.gold_items g where g.gold_set_version_id = $1 and g.status = 'active' and g.exposure_count < $3
       and not exists (select 1 from quality.calibration_results r join quality.calibration_rounds c on c.id = r.calibration_round_id where r.gold_item_id = g.id and c.practitioner_id = $2)
     order by g.exposure_count asc limit 1`,
    [versionId, practitionerId, maxExposures],
  );
}
