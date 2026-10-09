/** SQL for matching policy versions (14 §2.2, §3.6). */
import type { DbTransaction } from '@pantheons/kernel';
import { sql } from './db';

export interface PolicyRow { id: string; versionNo: number; status: 'draft' | 'published' | 'superseded'; gates: string[]; tiers: string[]; parameters: Record<string, number>; publicSummaryKey: string; effectiveAt: string | null; decisionRecordId: string | null }
type Raw = { id: string; version_no: number; status: PolicyRow['status']; gates: string[]; tiers: string[]; parameters: Record<string, number>; public_summary_key: string; effective_at: Date | null; decision_record_id: string | null };
const toRow = (r: Raw): PolicyRow => ({ id: r.id, versionNo: r.version_no, status: r.status, gates: r.gates, tiers: r.tiers, parameters: r.parameters, publicSummaryKey: r.public_summary_key, effectiveAt: r.effective_at?.toISOString() ?? null, decisionRecordId: r.decision_record_id });
const COLS = 'id, version_no, status, gates, tiers, parameters, public_summary_key, effective_at, decision_record_id';

export async function publishedPolicy(tx: DbTransaction): Promise<PolicyRow | null> {
  const rows = await sql(tx).unsafe<Raw[]>(`select ${COLS} from staffing.matching_policy_versions where status = 'published'`);
  return rows[0] ? toRow(rows[0]) : null;
}
export async function findPolicy(tx: DbTransaction, id: string): Promise<PolicyRow | null> {
  const rows = await sql(tx).unsafe<Raw[]>(`select ${COLS} from staffing.matching_policy_versions where id = $1`, [id]);
  return rows[0] ? toRow(rows[0]) : null;
}
export async function listPolicies(tx: DbTransaction): Promise<PolicyRow[]> {
  const rows = await sql(tx).unsafe<Raw[]>(`select ${COLS} from staffing.matching_policy_versions order by version_no desc`);
  return rows.map(toRow);
}
export async function insertDraftPolicy(w: DbTransaction, p: { gates: string[]; tiers: string[]; parameters: Record<string, number>; publicSummaryKey: string; changeSummarySha256: string | null }): Promise<{ id: string; versionNo: number }> {
  const s = sql(w);
  const rows = await s<{ id: string; version_no: number }[]>`
    insert into staffing.matching_policy_versions (version_no, gates, tiers, parameters, public_summary_key, change_summary_sha256)
    select coalesce(max(version_no), 0) + 1, ${s.json(p.gates)}, ${s.json(p.tiers)}, ${s.json(p.parameters)}, ${p.publicSummaryKey}, ${p.changeSummarySha256}
      from staffing.matching_policy_versions returning id, version_no`;
  const r = rows[0] as { id: string; version_no: number };
  return { id: r.id, versionNo: r.version_no };
}
export async function publishPolicy(w: DbTransaction, id: string, publishedBy: string, approverId: string, drId: string, at: string): Promise<boolean> {
  const s = sql(w);
  await s`update staffing.matching_policy_versions set status = 'superseded' where status = 'published'`;
  const rows = await s`update staffing.matching_policy_versions set status = 'published', published_by = ${publishedBy}, second_approver_id = ${approverId},
    decision_record_id = ${drId}, effective_at = ${at} where id = ${id} and status = 'draft' returning id`;
  return rows.length === 1;
}
