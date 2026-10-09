/**
 * Read SQL over the Decision Record ledger and the taxonomy (18 §2.2, §5.2). Visibility is RLS: staff with
 * `decision_records:read` (client scope), lab members with `audit:read` for tenant DRs without a practitioner
 * subject, `app_system` for jobs. These functions add no visibility filter of their own.
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

const ts = (col: string): string => `to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export interface ReasonCodeRow {
  id: string; family: string; code: string; practitioner_label_key: string | null; description: string; required_evidence_types: string[];
  min_evidence_count: number; excluded_sole_evidence_sources: string[]; standalone_banned: boolean; allowed_scopes: string[];
  default_commitments: string[]; in_flight_policy: 'finish_and_pay' | 'return_and_pay' | null;
}

export async function publishedVersion(tx: DbTransaction): Promise<{ id: string; version_no: number; effective_from: string } | null> {
  const rows = await sqlOf(tx).unsafe<{ id: string; version_no: number; effective_from: string }[]>(
    `select id, version_no, ${ts('effective_from')} as effective_from from standing.reason_code_versions where status = 'published' and effective_from <= now()`,
  );
  return rows[0] ?? null;
}

export async function reasonCodesOf(tx: DbTransaction, versionId: string, family: string | null): Promise<ReasonCodeRow[]> {
  return sqlOf(tx)<ReasonCodeRow[]>`
    select id, family, code, practitioner_label_key, description, required_evidence_types, min_evidence_count, excluded_sole_evidence_sources,
           standalone_banned, allowed_scopes, default_commitments, in_flight_policy
      from standing.reason_codes
     where reason_code_version_id = ${versionId} and is_active and (${family}::text is null or family = ${family})
     order by family, code`;
}

export interface DrCardRow {
  id: string; ref: string; action: string; producer_module: string; reason_code: string; reason_code_version_no: number; actor_kind: string;
  actor_role: string | null; second_approver_user_id: string | null; second_approver_role: string | null; subject_type: string; subject_id: string;
  case_type: string | null; case_id: string | null; commitments: string[]; review_route_type: string | null; review_sla_code: string | null;
  reverses_ref: string | null; reversal_kind: string | null; authorised_by_ref: string | null; recorded_at: string; reasoning_sha256: string;
  snapshot_sha256: string | null; chain_day: string; chain_seq: number; row_sha256: string; day_status: string | null;
}

export async function findDecisionRecord(tx: DbTransaction, by: { id: string } | { ref: string }): Promise<DrCardRow | null> {
  const where = 'id' in by ? 'r.id = $1::uuid' : 'r.ref = $1';
  const rows = await sqlOf(tx).unsafe<DrCardRow[]>(
    `select r.id, r.ref, r.action, r.producer_module, r.reason_code, r.reason_code_version_no, r.actor_kind, r.actor_role,
            r.second_approver_user_id, r.second_approver_role, r.subject_type, r.subject_id, r.case_type, r.case_id, r.commitments,
            r.review_route_type, r.review_sla_code, rv.ref as reverses_ref, r.reversal_kind, au.ref as authorised_by_ref,
            ${ts('r.recorded_at')} as recorded_at, r.reasoning_sha256::text as reasoning_sha256, r.snapshot_sha256::text as snapshot_sha256,
            to_char(r.chain_day, 'YYYY-MM-DD') as chain_day, r.chain_seq, r.row_sha256::text as row_sha256, d.status as day_status
       from standing.decision_records r
       left join standing.decision_records rv on rv.id = r.reverses_dr_id
       left join standing.decision_records au on au.id = r.authorised_by_dr_id
       left join standing.decision_chain_days d on d.chain_day = r.chain_day
      where ${where}`,
    ['id' in by ? by.id : by.ref],
  );
  return rows[0] ?? null;
}

export async function reversalsOf(tx: DbTransaction, drId: string): Promise<{ ref: string; reversal_kind: string }[]> {
  return sqlOf(tx)<{ ref: string; reversal_kind: string }[]>`select ref, reversal_kind from standing.decision_records where reverses_dr_id = ${drId} order by recorded_at`;
}

export async function companionText(tx: DbTransaction, sha: string): Promise<string | null> {
  const rows = await sqlOf(tx)<{ body: string }[]>`select body from standing.decision_record_texts where text_sha256 = ${sha}`;
  return rows[0]?.body ?? null;
}

export interface CitationRow { evidence_item_id: string; position: number; is_practitioner_visible: boolean; redaction_reason_code: string | null; source: string | null; media_kind: string | null; content_sha256: string | null }

export async function citationsOf(tx: DbTransaction, citedByType: string, citedById: string, visibleOnly = false): Promise<CitationRow[]> {
  return sqlOf(tx)<CitationRow[]>`
    select c.evidence_item_id, c.position, c.is_practitioner_visible, c.redaction_reason_code, e.source, e.media_kind, e.content_sha256::text as content_sha256
      from standing.evidence_citations c left join standing.evidence_items e on e.id = c.evidence_item_id
     where c.cited_by_type = ${citedByType} and c.cited_by_id = ${citedById} and (not ${visibleOnly} or c.is_practitioner_visible)
     order by c.position`;
}

export interface TrailDrRow { recorded_at: string; ref: string; action: string; reason_code: string; actor_kind: string; actor_role: string | null; reverses_ref: string | null }

export async function decisionsFor(tx: DbTransaction, by: { subject: { type: string; id: string } } | { case: { type: string; id: string } }): Promise<TrailDrRow[]> {
  const [col1, col2, v] = 'subject' in by ? ['subject_type', 'subject_id', by.subject] : ['case_type', 'case_id', by.case];
  return sqlOf(tx).unsafe<TrailDrRow[]>(
    `select ${ts('r.recorded_at')} as recorded_at, r.ref, r.action, r.reason_code, r.actor_kind, r.actor_role, rv.ref as reverses_ref
       from standing.decision_records r left join standing.decision_records rv on rv.id = r.reverses_dr_id
      where r.${col1} = $1 and r.${col2} = $2::uuid order by r.chain_day, r.chain_seq limit 500`,
    [v.type, v.id],
  );
}

export async function auditRowsFor(tx: DbTransaction, objectType: string, objectId: string): Promise<{ recorded_at: string; action: string; object_type: string; actor_kind: string }[]> {
  return sqlOf(tx).unsafe<{ recorded_at: string; action: string; object_type: string; actor_kind: string }[]>(
    `select ${ts('recorded_at')} as recorded_at, action, object_type, actor_kind from platform.audit_log
      where object_type = $1 and object_id = $2::uuid order by recorded_at limit 500`,
    [objectType, objectId],
  );
}

export async function recentDecisionCounts(tx: DbTransaction, sinceDays: number): Promise<{ action: string; producer_module: string; count: number }[]> {
  return sqlOf(tx)<{ action: string; producer_module: string; count: number }[]>`
    select action, producer_module, count(*)::int as count from standing.decision_records
     where recorded_at >= now() - make_interval(days => ${sinceDays}) group by action, producer_module order by count desc, action`;
}

export async function recentDecisions(tx: DbTransaction, sinceDays: number, limit: number): Promise<{ ref: string; action: string; producer_module: string; commitments: string[]; recorded_at: string }[]> {
  return sqlOf(tx).unsafe<{ ref: string; action: string; producer_module: string; commitments: string[]; recorded_at: string }[]>(
    `select ref, action, producer_module, commitments, ${ts('recorded_at')} as recorded_at from standing.decision_records
      where recorded_at >= now() - make_interval(days => $1) order by recorded_at desc limit $2`,
    [sinceDays, limit],
  );
}
