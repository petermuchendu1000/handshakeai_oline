/**
 * Pilot rounds, exit-criterion results and reference-disagreement actions (16 §2.2, §3.9, §4.7).
 */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, q, type Sql } from './sql';

export interface PilotRow {
  id: string; labOrgId: string; projectId: string; engagementId: string; roundNo: number; standardVersionId: string; goldSetVersionId: string | null;
  plannedItemCount: number; practitionerCount: number; refereeCount: number; status: string; resultsRunId: string | null; decision: string | null;
  decisionNote: string | null; decidedAt: string | null; resultsReadyAt: string | null; startedAt: string | null;
}

const COLUMNS = `id, lab_org_id as "labOrgId", project_id as "projectId", engagement_id as "engagementId", round_no as "roundNo", standard_version_id as "standardVersionId",
  gold_set_version_id as "goldSetVersionId", planned_item_count as "plannedItemCount", practitioner_count as "practitionerCount", referee_count as "refereeCount",
  status, results_run_id as "resultsRunId", decision, decision_note as "decisionNote", decided_at as "decidedAt", results_ready_at as "resultsReadyAt", started_at as "startedAt"`;

const map = (r: PilotRow): PilotRow => ({ ...r, decidedAt: iso(r.decidedAt), resultsReadyAt: iso(r.resultsReadyAt), startedAt: iso(r.startedAt) });

export async function pilotsOf(tx: DbTransaction, projectId: string): Promise<PilotRow[]> {
  const rows = await q(tx).unsafe<PilotRow[]>(`select ${COLUMNS} from quality.pilot_rounds where project_id = $1 order by round_no desc`, [projectId]);
  return rows.map(map);
}

export async function pilotById(tx: DbTransaction, id: string, forUpdate = false): Promise<PilotRow | null> {
  const rows = await q(tx).unsafe<PilotRow[]>(`select ${COLUMNS} from quality.pilot_rounds where id = $1${forUpdate ? ' for update' : ''}`, [id]);
  return rows[0] ? map(rows[0]) : null;
}

export async function openPilotForEngagement(tx: DbTransaction, engagementId: string): Promise<PilotRow | null> {
  const rows = await q(tx).unsafe<PilotRow[]>(`select ${COLUMNS} from quality.pilot_rounds where engagement_id = $1 and status in ('planned','in_progress') order by round_no desc limit 1`, [engagementId]);
  return rows[0] ? map(rows[0]) : null;
}

export async function insertPilot(sql: Sql, p: { labOrgId: string; projectId: string; engagementId: string; standardVersionId: string; goldSetVersionId: string | null; plannedItemCount: number; practitionerCount: number; refereeCount: number }): Promise<{ id: string; roundNo: number }> {
  const rows = await sql<{ id: string; round_no: number }[]>`
    insert into quality.pilot_rounds (lab_org_id, project_id, engagement_id, round_no, standard_version_id, gold_set_version_id, planned_item_count, practitioner_count, referee_count)
    values (${p.labOrgId}, ${p.projectId}, ${p.engagementId}, coalesce((select max(round_no) from quality.pilot_rounds where project_id = ${p.projectId}), 0) + 1,
      ${p.standardVersionId}, ${p.goldSetVersionId}, ${p.plannedItemCount}, ${p.practitionerCount}, ${p.refereeCount}) returning id, round_no`;
  const r = rows[0] as { id: string; round_no: number };
  return { id: r.id, roundNo: r.round_no };
}

export async function setPilotStatus(sql: Sql, id: string, from: readonly string[], to: string, extra: { resultsRunId?: string; resultsReadyAt?: string; startedAt?: string; decision?: string; decisionNote?: string; decidedByUserId?: string; decisionRecordId?: string; decidedAt?: string } = {}): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update quality.pilot_rounds set status = ${to},
      results_run_id = coalesce(${extra.resultsRunId ?? null}::uuid, results_run_id),
      results_ready_at = coalesce(${extra.resultsReadyAt ?? null}::timestamptz, results_ready_at),
      started_at = coalesce(started_at, ${extra.startedAt ?? null}::timestamptz),
      decision = coalesce(${extra.decision ?? null}, decision), decision_note = coalesce(${extra.decisionNote ?? null}, decision_note),
      decided_by_user_id = coalesce(${extra.decidedByUserId ?? null}::uuid, decided_by_user_id),
      decision_record_id = coalesce(${extra.decisionRecordId ?? null}::uuid, decision_record_id),
      decided_at = coalesce(${extra.decidedAt ?? null}::timestamptz, decided_at)
     where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}

export interface CriterionRow { criterionKey: string; criterionText: string; metric: string; target: { op: string; value: number }; observed: { value: number | null; ci_low: number | null; ci_high: number | null; n: number } | null; status: 'met' | 'not_met' | 'not_measurable' }

export async function criteriaOf(tx: DbTransaction, pilotRoundId: string): Promise<CriterionRow[]> {
  return q(tx)<CriterionRow[]>`
    select criterion_key as "criterionKey", criterion_text as "criterionText", metric, target, observed, status
      from quality.pilot_criterion_results where pilot_round_id = ${pilotRoundId} order by criterion_key`;
}

export async function upsertCriterion(sql: Sql, c: { labOrgId: string; pilotRoundId: string; sowVersionId: string; criterionKey: string; criterionText: string; metric: string; target: { op: string; value: number }; observed: Record<string, unknown> | null; evidenceSnapshotId: string | null; status: string }): Promise<void> {
  await sql`
    insert into quality.pilot_criterion_results (lab_org_id, pilot_round_id, sow_version_id, criterion_key, criterion_text, metric, target, observed, evidence_snapshot_id, status)
    values (${c.labOrgId}, ${c.pilotRoundId}, ${c.sowVersionId}, ${c.criterionKey}, ${c.criterionText}, ${c.metric}, ${sql.json(c.target as never)},
      ${c.observed ? sql.json(c.observed as never) : null}, ${c.evidenceSnapshotId}, ${c.status})
    on conflict (pilot_round_id, criterion_key) do update set observed = excluded.observed, evidence_snapshot_id = excluded.evidence_snapshot_id, status = excluded.status`;
}

export async function insertDisagreementAction(sql: Sql, a: { labOrgId: string; pilotRoundId: string | null; goldItemId: string; action: string; noteSha256: string | null; actedByUserId: string }): Promise<string | null> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.reference_disagreement_actions (lab_org_id, pilot_round_id, gold_item_id, action, note_sha256, acted_by_user_id)
    values (${a.labOrgId}, ${a.pilotRoundId}, ${a.goldItemId}, ${a.action}, ${a.noteSha256}, ${a.actedByUserId}) on conflict do nothing returning id`;
  return rows[0]?.id ?? null;
}

export async function disagreementActions(tx: DbTransaction, pilotRoundId: string): Promise<{ goldItemId: string; action: string }[]> {
  return q(tx)<{ goldItemId: string; action: string }[]>`select gold_item_id as "goldItemId", action from quality.reference_disagreement_actions where pilot_round_id = ${pilotRoundId}`;
}
