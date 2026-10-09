/** SQL for match runs, candidates and their input snapshots (14 §2.2, §4.5.10). */
import type { DbTransaction } from '@pantheons/kernel';
import type { CandidateResult, GateResult, MatchReason } from '../domain/matching';
import { sql } from './db';

export async function insertRun(w: DbTransaction, r: { labOrgId: string; engagementId: string; projectId: string; panelSpecId: string | null; policyVersionId: string; trigger: string; placesOpen: number; startedAt: string }): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`insert into staffing.match_runs (lab_org_id, engagement_id, project_id, panel_spec_id, policy_version_id, trigger, places_open, started_at)
    values (${r.labOrgId}, ${r.engagementId}, ${r.projectId}, ${r.panelSpecId}, ${r.policyVersionId}, ${r.trigger}, ${r.placesOpen}, ${r.startedAt}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function failRun(w: DbTransaction, id: string, errorCode: string, at: string): Promise<void> {
  await sql(w)`update staffing.match_runs set status = 'failed', error_code = ${errorCode}, completed_at = ${at} where id = ${id} and status = 'running'`;
}

export async function completeRun(w: DbTransaction, id: string, r: { inputSha256: string; evaluatedN: number; eligibleN: number; gateFailureCounts: Record<string, number>; at: string }): Promise<void> {
  const s = sql(w);
  await s`update staffing.match_runs set status = 'completed', input_sha256 = ${r.inputSha256}, evaluated_n = ${r.evaluatedN}, eligible_n = ${r.eligibleN},
    gate_failure_counts = ${s.json(r.gateFailureCounts)}, completed_at = ${r.at} where id = ${id} and status = 'running'`;
}

/** The previous completed run is superseded; its open candidates lapse (§3.7, §3.8). */
export async function supersedePrevious(w: DbTransaction, engagementId: string, keepRunId: string): Promise<void> {
  const s = sql(w);
  const old = await s<{ id: string }[]>`update staffing.match_runs set status = 'superseded' where engagement_id = ${engagementId} and status = 'completed' and id <> ${keepRunId} returning id`;
  if (old.length > 0) {
    await s`update staffing.match_candidates set status = 'lapsed' where match_run_id = any(${old.map((o) => o.id)}::uuid[]) and status in ('proposed','skipped') and eligibility = 'eligible'`;
  }
}

export async function lapseEngagementCandidates(w: DbTransaction, engagementId: string): Promise<void> {
  await sql(w)`update staffing.match_candidates c set status = 'lapsed' from staffing.match_runs r
     where r.id = c.match_run_id and r.engagement_id = ${engagementId} and c.status in ('proposed','skipped') and c.eligibility = 'eligible'`;
}

export async function insertCandidates(w: DbTransaction, labOrgId: string, runId: string, list: readonly CandidateResult[]): Promise<void> {
  const s = sql(w);
  for (const c of list) {
    await s`insert into staffing.match_candidates (lab_org_id, match_run_id, practitioner_id, eligibility, gate_results, t2_preferred_met, t2_preferred_total, t2_band,
        t3_idle_priority, t3_days_waiting, t4_steps_done, t4_steps_total, t5_capacity_fit, t6_tiebreak, rank_position, composition_promoted, composition_category, reasons)
      values (${labOrgId}, ${runId}, ${c.practitionerId}, ${c.eligible ? 'eligible' : 'ineligible'}, ${s.json(c.gateResults as never)}, ${c.tiers.t2Met}, ${c.tiers.t2Total},
        ${c.tiers.t2Band}, ${c.tiers.t3Idle}, ${c.tiers.t6DaysWaiting}, ${c.tiers.t4StepsDone}, ${c.tiers.t4StepsTotal}, ${c.tiers.t5CapacityFit}, ${c.tiers.t7Tiebreak},
        ${c.rankPosition}, ${c.promoted?.kind === 'composition_target'}, ${c.promoted?.kind === 'composition_target' ? c.promoted.category : null}, ${s.json(c.reasons as never)})`;
  }
}

export async function insertRunInputs(w: DbTransaction, runId: string, labOrgId: string, snapshot: unknown, sha256: string): Promise<void> {
  const s = sql(w);
  await s`insert into staffing.match_run_inputs (match_run_id, lab_org_id, snapshot, snapshot_sha256) values (${runId}, ${labOrgId}, ${s.json(snapshot as never)}, ${sha256})`;
}

export interface RunRow { id: string; labOrgId: string; engagementId: string; projectId: string; panelSpecId: string | null; policyVersionId: string; trigger: string; status: string; placesOpen: number; inputSha256: string | null; evaluatedN: number; eligibleN: number; gateFailureCounts: Record<string, number>; errorCode: string | null; startedAt: string; completedAt: string | null }
type RawRun = { id: string; lab_org_id: string; engagement_id: string; project_id: string; panel_spec_id: string | null; policy_version_id: string; trigger: string; status: string; places_open: number; input_sha256: string | null; evaluated_n: number; eligible_n: number; gate_failure_counts: Record<string, number>; error_code: string | null; started_at: Date; completed_at: Date | null };
const toRun = (r: RawRun): RunRow => ({ id: r.id, labOrgId: r.lab_org_id, engagementId: r.engagement_id, projectId: r.project_id, panelSpecId: r.panel_spec_id, policyVersionId: r.policy_version_id, trigger: r.trigger, status: r.status, placesOpen: r.places_open, inputSha256: r.input_sha256, evaluatedN: r.evaluated_n, eligibleN: r.eligible_n, gateFailureCounts: r.gate_failure_counts, errorCode: r.error_code, startedAt: r.started_at.toISOString(), completedAt: r.completed_at?.toISOString() ?? null });
const RUN_COLS = 'id, lab_org_id, engagement_id, project_id, panel_spec_id, policy_version_id, trigger, status, places_open, input_sha256, evaluated_n, eligible_n, gate_failure_counts, error_code, started_at, completed_at';

export async function findRun(tx: DbTransaction, id: string): Promise<RunRow | null> {
  const rows = await sql(tx).unsafe<RawRun[]>(`select ${RUN_COLS} from staffing.match_runs where id = $1`, [id]);
  return rows[0] ? toRun(rows[0]) : null;
}
export async function latestRun(tx: DbTransaction, engagementId: string, statuses: readonly string[] = ['completed']): Promise<RunRow | null> {
  const rows = await sql(tx).unsafe<RawRun[]>(`select ${RUN_COLS} from staffing.match_runs where engagement_id = $1 and status = any($2::text[]) order by started_at desc limit 1`, [engagementId, statuses as string[]]);
  return rows[0] ? toRun(rows[0]) : null;
}
export async function runsOfProject(tx: DbTransaction, projectId: string): Promise<RunRow[]> {
  const rows = await sql(tx).unsafe<RawRun[]>(`select ${RUN_COLS} from staffing.match_runs where project_id = $1 order by started_at desc limit 50`, [projectId]);
  return rows.map(toRun);
}

export interface CandidateRow { id: string; practitionerId: string; eligibility: 'eligible' | 'ineligible'; gateResults: GateResult[]; t2Met: number; t2Total: number; t2Band: number; t3Idle: boolean; t3DaysWaiting: number; t4Done: number; t4Total: number; t5Fit: boolean; t6Tiebreak: string; rankPosition: number | null; compositionPromoted: boolean; compositionCategory: string | null; reasons: MatchReason[]; status: string; skipReasonCode: string | null; offerId: string | null; matchRunId: string }
type RawCand = { id: string; practitioner_id: string; eligibility: 'eligible' | 'ineligible'; gate_results: GateResult[]; t2_preferred_met: number; t2_preferred_total: number; t2_band: number; t3_idle_priority: boolean; t3_days_waiting: number; t4_steps_done: number; t4_steps_total: number; t5_capacity_fit: boolean; t6_tiebreak: string; rank_position: number | null; composition_promoted: boolean; composition_category: string | null; reasons: MatchReason[]; status: string; skip_reason_code: string | null; offer_id: string | null; match_run_id: string };
const toCand = (r: RawCand): CandidateRow => ({ id: r.id, practitionerId: r.practitioner_id, eligibility: r.eligibility, gateResults: r.gate_results, t2Met: r.t2_preferred_met, t2Total: r.t2_preferred_total, t2Band: r.t2_band, t3Idle: r.t3_idle_priority, t3DaysWaiting: r.t3_days_waiting, t4Done: r.t4_steps_done, t4Total: r.t4_steps_total, t5Fit: r.t5_capacity_fit, t6Tiebreak: r.t6_tiebreak, rankPosition: r.rank_position, compositionPromoted: r.composition_promoted, compositionCategory: r.composition_category, reasons: r.reasons, status: r.status, skipReasonCode: r.skip_reason_code, offerId: r.offer_id, matchRunId: r.match_run_id });
const CAND_COLS = 'id, practitioner_id, eligibility, gate_results, t2_preferred_met, t2_preferred_total, t2_band, t3_idle_priority, t3_days_waiting, t4_steps_done, t4_steps_total, t5_capacity_fit, t6_tiebreak, rank_position, composition_promoted, composition_category, reasons, status, skip_reason_code, offer_id, match_run_id';

export async function candidatesOf(tx: DbTransaction, runId: string): Promise<CandidateRow[]> {
  const rows = await sql(tx).unsafe<RawCand[]>(`select ${CAND_COLS} from staffing.match_candidates where match_run_id = $1 order by rank_position nulls last, practitioner_id`, [runId]);
  return rows.map(toCand);
}
export async function findCandidate(tx: DbTransaction, id: string): Promise<CandidateRow | null> {
  const rows = await sql(tx).unsafe<RawCand[]>(`select ${CAND_COLS} from staffing.match_candidates where id = $1`, [id]);
  return rows[0] ? toCand(rows[0]) : null;
}
/** The caller's own candidate row in the latest completed run of an engagement (RLS: owner policy). */
export async function ownCandidate(tx: DbTransaction, engagementId: string, practitionerId: string): Promise<CandidateRow | null> {
  const rows = await sql(tx).unsafe<RawCand[]>(
    `select ${CAND_COLS.split(', ').map((c) => `c.${c}`).join(', ')} from staffing.match_candidates c join staffing.match_runs r on r.id = c.match_run_id
      where r.engagement_id = $1 and c.practitioner_id = $2 and r.status in ('completed','superseded') order by r.started_at desc limit 1`,
    [engagementId, practitionerId],
  );
  return rows[0] ? toCand(rows[0]) : null;
}

export async function runInputs(tx: DbTransaction, runId: string): Promise<{ snapshot: unknown; sha256: string } | null> {
  const rows = await sql(tx)<{ snapshot: unknown; snapshot_sha256: string }[]>`select snapshot, snapshot_sha256 from staffing.match_run_inputs where match_run_id = ${runId}`;
  const r = rows[0];
  return r ? { snapshot: r.snapshot, sha256: r.snapshot_sha256 } : null;
}

export async function markCandidate(w: DbTransaction, id: string, status: 'offered' | 'skipped', p: { offerId?: string | null; skipReasonCode?: string | null; skipNoteSha256?: string | null; decidedBy: string | null; at: string }): Promise<void> {
  await sql(w)`update staffing.match_candidates set status = ${status}, offer_id = coalesce(${p.offerId ?? null}::uuid, offer_id), skip_reason_code = ${p.skipReasonCode ?? null},
    skip_note_sha256 = ${p.skipNoteSha256 ?? null}, decided_by = ${p.decidedBy}, decided_at = ${p.at} where id = ${id}`;
}

/** Offers and placements on one engagement (I-7) and each practitioner's open offers (G11, G12). */
export async function engagementLoad(tx: DbTransaction, engagementId: string): Promise<{ live: number; reserved: number; byPractitioner: Map<string, { open: number; onEngagement: boolean }>; settings: string[] }> {
  const s = sql(tx);
  const counts = await s<{ live: number; reserved: number }[]>`
    select (select count(*)::int from staffing.placements where engagement_id = ${engagementId} and status in ('onboarding','active','ending')) as live,
           (select count(*)::int from staffing.offers where engagement_id = ${engagementId} and place_reserved) as reserved`;
  const per = await s<{ practitioner_id: string; open: number; on_engagement: boolean }[]>`
    select o.practitioner_id, count(*) filter (where o.status in ('draft','sent','accepted'))::int as open,
           bool_or(o.engagement_id = ${engagementId} and o.status in ('draft','sent','accepted')) as on_engagement
      from staffing.offers o where o.status in ('draft','sent','accepted') group by o.practitioner_id
    union all
    select p.practitioner_id, 0, true from staffing.placements p where p.engagement_id = ${engagementId} and p.status in ('onboarding','active','ending')`;
  const byPractitioner = new Map<string, { open: number; onEngagement: boolean }>();
  for (const r of per) {
    const prev = byPractitioner.get(r.practitioner_id) ?? { open: 0, onEngagement: false };
    byPractitioner.set(r.practitioner_id, { open: prev.open + r.open, onEngagement: prev.onEngagement || r.on_engagement });
  }
  return { live: counts[0]?.live ?? 0, reserved: counts[0]?.reserved ?? 0, byPractitioner, settings: [] };
}

/** Live placements of pool members on other engagements (G13 concurrent task family). */
export async function liveEngagementsOf(tx: DbTransaction, practitionerIds: readonly string[]): Promise<{ practitionerId: string; engagementId: string; labOrgId: string }[]> {
  if (practitionerIds.length === 0) return [];
  const rows = await sql(tx)<{ practitioner_id: string; engagement_id: string; lab_org_id: string }[]>`
    select practitioner_id, engagement_id, lab_org_id from staffing.placements where practitioner_id = any(${practitionerIds as string[]}::uuid[]) and status in ('onboarding','active','ending')`;
  return rows.map((r) => ({ practitionerId: r.practitioner_id, engagementId: r.engagement_id, labOrgId: r.lab_org_id }));
}
