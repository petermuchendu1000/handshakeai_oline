/**
 * Item verdicts (16 §2.2, §4.4; Q-INV-18: append-only, current = highest version).
 */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, q, type Sql } from './sql';

export interface VerdictRow {
  id: string; labOrgId: string; itemId: string; versionNo: number; supersedesId: string | null; verdict: Record<string, unknown>; howReached: string;
  sourceSubmissionIds: string[]; decidingReviewId: string | null; standardVersionId: string; finalisedReason: string; recordedAt: string;
}

const COLUMNS = `id, lab_org_id as "labOrgId", item_id as "itemId", version_no as "versionNo", supersedes_id as "supersedesId", verdict, how_reached as "howReached",
  source_submission_ids as "sourceSubmissionIds", deciding_review_id as "decidingReviewId", standard_version_id as "standardVersionId",
  finalised_reason as "finalisedReason", recorded_at as "recordedAt"`;

export async function currentVerdict(tx: DbTransaction, itemId: string): Promise<VerdictRow | null> {
  const rows = await q(tx).unsafe<VerdictRow[]>(`select ${COLUMNS} from quality.item_verdicts where item_id = $1 order by version_no desc limit 1`, [itemId]);
  return rows[0] ? { ...rows[0], recordedAt: iso(rows[0].recordedAt) as string } : null;
}

export async function verdictVersions(tx: DbTransaction, itemId: string): Promise<VerdictRow[]> {
  const rows = await q(tx).unsafe<VerdictRow[]>(`select ${COLUMNS} from quality.item_verdicts where item_id = $1 order by version_no desc`, [itemId]);
  return rows.map((r) => ({ ...r, recordedAt: iso(r.recordedAt) as string }));
}

export async function insertVerdict(sql: Sql, v: { labOrgId: string; itemId: string; verdict: Record<string, unknown>; howReached: string; sourceSubmissionIds: string[]; decidingReviewId: string | null; standardVersionId: string; finalisedReason: string }): Promise<{ id: string; versionNo: number; supersedesId: string | null }> {
  const prev = await sql<{ id: string; version_no: number }[]>`select id, version_no from quality.item_verdicts where item_id = ${v.itemId} order by version_no desc limit 1 for update`;
  const versionNo = (prev[0]?.version_no ?? 0) + 1;
  const supersedesId = prev[0]?.id ?? null;
  const rows = await sql<{ id: string }[]>`
    insert into quality.item_verdicts (lab_org_id, item_id, version_no, supersedes_id, verdict, how_reached, source_submission_ids, deciding_review_id, standard_version_id, finalised_reason)
    values (${v.labOrgId}, ${v.itemId}, ${versionNo}, ${supersedesId}, ${sql.json(v.verdict as never)}, ${v.howReached}, ${v.sourceSubmissionIds},
      ${v.decidingReviewId}, ${v.standardVersionId}, ${v.finalisedReason}) returning id`;
  return { id: (rows[0] as { id: string }).id, versionNo, supersedesId };
}

/** Accepted, final assessments of an item with their answers (the observations of the accepted revisions). */
export async function acceptedRevisions(tx: DbTransaction, itemId: string): Promise<{ submissionId: string; purpose: string; labOrgId: string | null; standardVersionId: string; briefType: string }[]> {
  return q(tx)<{ submissionId: string; purpose: string; labOrgId: string | null; standardVersionId: string; briefType: string }[]>`
    select submission_id as "submissionId", purpose, lab_org_id as "labOrgId", standard_version_id as "standardVersionId", brief_type as "briefType"
      from quality.submission_assessments
     where item_id = ${itemId} and status = 'accepted' and purpose in ('production','pilot')
     order by created_at`;
}

export async function observationUnitsForSubmissions(tx: DbTransaction, submissionIds: readonly string[]): Promise<{ submissionId: string; unitKey: string; scaleKind: 'nominal' | 'ordinal' | 'interval'; scaleKey: string; value: string | number }[]> {
  if (submissionIds.length === 0) return [];
  const rows = await q(tx)<{ submissionId: string; unitKey: string; scaleKind: 'nominal' | 'ordinal' | 'interval'; scaleKey: string; valueNum: string | null; valueCat: string | null }[]>`
    select source_id as "submissionId", unit_key as "unitKey", scale_kind as "scaleKind", scale_key as "scaleKey", value_num::text as "valueNum", value_cat as "valueCat"
      from quality.rating_observations where source_type = 'submission' and source_id = any(${submissionIds as string[]})`;
  return rows.map((r) => ({ submissionId: r.submissionId, unitKey: r.unitKey, scaleKind: r.scaleKind, scaleKey: r.scaleKey, value: r.scaleKind === 'nominal' ? (r.valueCat as string) : Number(r.valueNum) }));
}

/** Current verdicts of a project's items finalised by the cutoff (21 batch selection). */
export async function deliverableVerdicts(tx: DbTransaction, projectId: string, cutoffIso: string, limit: number): Promise<(VerdictRow & { briefType: string | null; authenticityConfirmed: boolean })[]> {
  const rows = await q(tx)<(VerdictRow & { briefType: string | null; authenticityConfirmed: boolean })[]>`
    with current as (
      select distinct on (v.item_id) v.* from quality.item_verdicts v
       where v.recorded_at <= ${cutoffIso}
         and exists (select 1 from quality.submission_assessments a where a.item_id = v.item_id and a.engagement_id in
                       (select p.engagement_id from quality.review_policies p where p.project_id = ${projectId}))
       order by v.item_id, v.version_no desc)
    select c.id, c.lab_org_id as "labOrgId", c.item_id as "itemId", c.version_no as "versionNo", c.supersedes_id as "supersedesId", c.verdict,
           c.how_reached as "howReached", c.source_submission_ids as "sourceSubmissionIds", c.deciding_review_id as "decidingReviewId",
           c.standard_version_id as "standardVersionId", c.finalised_reason as "finalisedReason", c.recorded_at as "recordedAt",
           (select a.brief_type from quality.submission_assessments a where a.item_id = c.item_id limit 1) as "briefType",
           exists (select 1 from quality.authenticity_investigations i join quality.authenticity_signals s on s.investigation_id = i.id
                    where s.item_id = c.item_id and i.outcome = 'restriction_proposed') as "authenticityConfirmed"
      from current c order by c.recorded_at limit ${limit}`;
  return rows.map((r) => ({ ...r, recordedAt: iso(r.recordedAt) as string }));
}
