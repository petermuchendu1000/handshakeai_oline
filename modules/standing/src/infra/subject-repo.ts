/**
 * Reviewable decisions without an account review (18 §5.2 GetReviewableDecision, Q-9): the practitioner's own DRs
 * read through `standing.practitioner_decision_records()` (owner only), or any DR as staff and jobs.
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export interface OwnDrRow { id: string; ref: string; action: string; reason_code: string; recorded_at: string; actor_kind: string; actor_role: string | null; subject_type: string; subject_id: string; case_type: string | null; case_id: string | null; commitments: string[]; snapshot_sha256: string | null; review_route_type: string | null; review_sla_code: string | null; reverses_dr_id: string | null }

const COLS = `id, ref, action, reason_code, to_char(recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as recorded_at, actor_kind, actor_role, subject_type, subject_id,
  case_type, case_id, commitments, snapshot_sha256::text as snapshot_sha256, review_route_type, review_sla_code, reverses_dr_id`;

export async function ownDecisionRecord(tx: DbTransaction, drId: string): Promise<OwnDrRow | null> {
  const rows = await sqlOf(tx).unsafe<OwnDrRow[]>(`select ${COLS} from standing.practitioner_decision_records() where id = $1::uuid`, [drId]);
  return rows[0] ?? null;
}

export async function ownDecisionRecords(tx: DbTransaction, limit: number): Promise<OwnDrRow[]> {
  return sqlOf(tx).unsafe<OwnDrRow[]>(`select ${COLS} from standing.practitioner_decision_records() order by recorded_at desc limit $1`, [limit]);
}

/** As app_system or writer_standing (RLS `__select__system`/`__select__writer`). */
export async function decisionRecordFacts(tx: DbTransaction, drId: string): Promise<(OwnDrRow & { subject_practitioner_id: string | null; actor_user_id: string | null; second_approver_user_id: string | null; is_field_gated: boolean }) | null> {
  const rows = await sqlOf(tx).unsafe<(OwnDrRow & { subject_practitioner_id: string | null; actor_user_id: string | null; second_approver_user_id: string | null; is_field_gated: boolean })[]>(
    `select r.id, r.ref, r.action, r.reason_code, to_char(r.recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as recorded_at, r.actor_kind, r.actor_role,
            r.subject_type, r.subject_id, r.case_type, r.case_id, r.commitments, r.snapshot_sha256::text as snapshot_sha256, r.review_route_type, r.review_sla_code,
            r.reverses_dr_id, r.subject_practitioner_id, r.actor_user_id, r.second_approver_user_id, coalesce(t.requires_field_qualification, false) as is_field_gated
       from standing.decision_records r left join standing.decision_action_types t on t.action = r.action where r.id = $1::uuid`, [drId]);
  return rows[0] ?? null;
}
