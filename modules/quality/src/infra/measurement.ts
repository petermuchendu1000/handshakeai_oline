/**
 * Agreement methods, ceiling references, runs, snapshots and the observations they read (16 §2.2, §4.8, §4.9).
 */
import type { DbTransaction } from '@pantheons/kernel';
import type { Observation } from '../domain/agreement';
import { iso, q, type Sql } from './sql';

export interface MethodRow { id: string; methodKey: string; versionNo: number; status: string; spec: Record<string, unknown>; specSha256: string; plainSummary: string; activatedAt: string | null }

export async function methods(tx: DbTransaction, methodKey: string): Promise<MethodRow[]> {
  const rows = await q(tx)<MethodRow[]>`
    select id, method_key as "methodKey", version_no as "versionNo", status, spec, spec_sha256 as "specSha256", plain_summary as "plainSummary", activated_at as "activatedAt"
      from quality.agreement_methods where method_key = ${methodKey} order by version_no desc`;
  return rows.map((r) => ({ ...r, activatedAt: iso(r.activatedAt) }));
}

export async function activeMethod(tx: DbTransaction, methodKey = 'AGR'): Promise<MethodRow | null> {
  return (await methods(tx, methodKey)).find((m) => m.status === 'active') ?? null;
}

export async function methodBySha(tx: DbTransaction, sha: string): Promise<MethodRow | null> {
  const rows = await q(tx)<MethodRow[]>`
    select id, method_key as "methodKey", version_no as "versionNo", status, spec, spec_sha256 as "specSha256", plain_summary as "plainSummary", activated_at as "activatedAt"
      from quality.agreement_methods where spec_sha256 = ${sha}`;
  return rows[0] ?? null;
}

export async function insertAndActivateMethod(sql: Sql, m: { methodKey: string; spec: Record<string, unknown>; specSha256: string; plainSummary: string; approvedByUserId: string; decisionRecordId: string; at: string }): Promise<{ id: string; versionNo: number }> {
  await sql`update quality.agreement_methods set status = 'superseded' where method_key = ${m.methodKey} and status = 'active'`;
  const draft = await sql<{ id: string; version_no: number }[]>`
    select id, version_no from quality.agreement_methods where method_key = ${m.methodKey} and spec_sha256 = ${m.specSha256} and status = 'draft'`;
  if (draft[0]) {
    await sql`update quality.agreement_methods set status = 'active', approved_by_user_id = ${m.approvedByUserId}, decision_record_id = ${m.decisionRecordId},
                activated_at = ${m.at}, plain_summary = ${m.plainSummary} where id = ${draft[0].id}`;
    return { id: draft[0].id, versionNo: draft[0].version_no };
  }
  const rows = await sql<{ id: string; version_no: number }[]>`
    insert into quality.agreement_methods (method_key, version_no, status, spec, spec_sha256, plain_summary, approved_by_user_id, decision_record_id, activated_at)
    values (${m.methodKey}, coalesce((select max(version_no) from quality.agreement_methods where method_key = ${m.methodKey}), 0) + 1, 'active',
      ${sql.json(m.spec as never)}, ${m.specSha256}, ${m.plainSummary}, ${m.approvedByUserId}, ${m.decisionRecordId}, ${m.at}) returning id, version_no`;
  const r = rows[0] as { id: string; version_no: number };
  return { id: r.id, versionNo: r.version_no };
}

export async function insertCeilingReference(sql: Sql, r: { label: string; citation: string; sourceUrl: string | null; statistic: string; valueBps: number; nItems: number | null; taskFamily: string }): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.ceiling_references (label, citation, source_url, statistic, value_bps, n_items, task_family)
    values (${r.label}, ${r.citation}, ${r.sourceUrl}, ${r.statistic}, ${r.valueBps}, ${r.nItems}, ${r.taskFamily})
    on conflict (label, citation) do update set value_bps = excluded.value_bps returning id`;
  return (rows[0] as { id: string }).id;
}

export interface RunRow { id: string; labOrgId: string | null; projectId: string | null; trigger: string; methodVersionId: string; asOf: string; status: string; seedHex: string; completedAt: string | null; startedAt: string | null }

export async function insertRun(sql: Sql, r: { id: string; labOrgId: string | null; projectId: string | null; trigger: string; methodVersionId: string; asOf: string; seedHex: string }): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.agreement_runs (id, lab_org_id, project_id, trigger, method_version_id, as_of, seed_hex)
    values (${r.id}, ${r.labOrgId}, ${r.projectId}, ${r.trigger}, ${r.methodVersionId}, ${r.asOf}, ${r.seedHex}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function openRun(tx: DbTransaction, projectId: string | null, trigger: string): Promise<string | null> {
  const rows = await q(tx)<{ id: string }[]>`
    select id from quality.agreement_runs where project_id is not distinct from ${projectId}::uuid and trigger = ${trigger} and status in ('queued','running')`;
  return rows[0]?.id ?? null;
}

export async function startRun(sql: Sql, id: string, input: { inputSha256: string; observationCount: number; at: string }): Promise<void> {
  await sql`update quality.agreement_runs set status = 'running', started_at = ${input.at}, input_sha256 = ${input.inputSha256}, observation_count = ${input.observationCount} where id = ${id} and status = 'queued'`;
}

export async function finishRun(sql: Sql, id: string, status: 'completed' | 'failed', at: string, errorCode: string | null): Promise<void> {
  await sql`update quality.agreement_runs set status = ${status}, completed_at = ${status === 'completed' ? at : null}, error_code = ${errorCode} where id = ${id} and status = 'running'`;
}

export async function runsFor(tx: DbTransaction, projectId: string | null, limit = 20): Promise<RunRow[]> {
  const rows = await q(tx)<RunRow[]>`
    select id, lab_org_id as "labOrgId", project_id as "projectId", trigger, method_version_id as "methodVersionId", as_of as "asOf", status, seed_hex as "seedHex",
           completed_at as "completedAt", started_at as "startedAt"
      from quality.agreement_runs where (${projectId}::uuid is null or project_id = ${projectId}::uuid) order by created_at desc limit ${limit}`;
  return rows.map((r) => ({ ...r, asOf: iso(r.asOf) as string, completedAt: iso(r.completedAt), startedAt: iso(r.startedAt) }));
}

/** Observations of a project (or a set of items) up to as_of; staff/system read. */
export async function observationsFor(tx: DbTransaction, scope: { projectId: string | null; itemIds?: readonly string[] | null; asOf: string }): Promise<Observation[]> {
  const rows = await q(tx)<{
    item_id: string; unit_key: string; scale_kind: Observation['scaleKind']; scale_key: string; value_num: string | null; value_cat: string | null;
    rater_practitioner_id: string | null; rater_role: Observation['raterRole']; is_independent: boolean; is_first_revision: boolean; purpose: Observation['purpose'];
    standard_version_id: string; field_id: string; brief_type: Observation['briefType']; clause_id: string | null; excluded: boolean; observed_at: Date;
  }[]>`
    select item_id, unit_key, scale_kind, scale_key, value_num::text, value_cat, rater_practitioner_id, rater_role, is_independent, is_first_revision, purpose,
           standard_version_id, field_id, brief_type, clause_id, excluded, observed_at
      from quality.rating_observations
     where observed_at <= ${scope.asOf}
       and (${scope.projectId}::uuid is null or project_id = ${scope.projectId}::uuid)
       and (${scope.itemIds ? (scope.itemIds as string[]) : null}::uuid[] is null or item_id = any(${scope.itemIds ? (scope.itemIds as string[]) : null}::uuid[]))`;
  return rows.map((r) => ({
    itemId: r.item_id,
    unitKey: r.unit_key,
    scaleKind: r.scale_kind,
    scaleKey: r.scale_key,
    value: r.scale_kind === 'nominal' ? (r.value_cat as string) : Number(r.value_num),
    raterId: r.rater_practitioner_id,
    raterRole: r.rater_role,
    isIndependent: r.is_independent,
    isFirstRevision: r.is_first_revision,
    purpose: r.purpose,
    standardVersionId: r.standard_version_id,
    fieldId: r.field_id,
    briefType: r.brief_type,
    clauseId: r.clause_id,
    excluded: r.excluded,
    observedAt: (r.observed_at instanceof Date ? r.observed_at : new Date(r.observed_at)).toISOString(),
  }));
}

/** Active references (gold items) for items in scope bound to the Standard version (C3). */
export async function activeReferences(tx: DbTransaction, itemIds: readonly string[]): Promise<{ itemId: string; standardVersionId: string; values: Record<string, string | number> }[]> {
  if (itemIds.length === 0) return [];
  return q(tx)<{ itemId: string; standardVersionId: string; values: Record<string, string | number> }[]>`
    select g.item_id as "itemId", v.standard_version_id as "standardVersionId", g.reference_values as values
      from quality.gold_items g join quality.gold_set_versions v on v.id = g.gold_set_version_id
     where g.item_id = any(${itemIds as string[]}) and g.status = 'active' and v.status in ('published','superseded')`;
}

export interface SnapshotInsert {
  runId: string; labOrgId: string | null; metricKind: string; scopeKind: string; scopeKey: string; projectId: string | null; fieldId: string | null;
  standardVersionId: string | null; clauseId: string | null; deliveryBatchId: string | null; pilotRoundId: string | null; subjectPractitionerId: string | null;
  unitKey: string | null; periodStart: string | null; periodEnd: string; coefficient: string; scaleKind: string | null; value: number | null; ciLow: number | null;
  ciHigh: number | null; ciMethod: string; bootstrapReplicates: number | null; nUnits: number; nPairableValues: number | null; nRaters: number | null; nItems: number;
  nEff: number | null; observedDisagreement: number | null; expectedDisagreement: number | null; prevalenceFlag: boolean; ceilingKind: string; ceilingSnapshotId: string | null;
  ceilingReferenceId: string | null; deltaVsCeiling: number | null; deltaCiLow: number | null; deltaCiHigh: number | null; ceilingStatus: string | null;
  targetValue: number | null; targetStatus: string; reportingState: string; methodVersionId: string; inputSha256: string;
}

const r6 = (x: number | null): number | null => (x === null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);

export async function insertSnapshot(sql: Sql, s: SnapshotInsert): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.agreement_snapshots (run_id, lab_org_id, metric_kind, scope_kind, scope_key, project_id, field_id, standard_version_id, clause_id,
      delivery_batch_id, pilot_round_id, subject_practitioner_id, unit_key, period_start, period_end, coefficient, scale_kind, value, ci_low, ci_high, ci_method,
      bootstrap_replicates, n_units, n_pairable_values, n_raters, n_items, n_eff, observed_disagreement, expected_disagreement, prevalence_flag, ceiling_kind,
      ceiling_snapshot_id, ceiling_reference_id, delta_vs_ceiling, delta_ci_low, delta_ci_high, ceiling_status, target_value, target_status, reporting_state,
      method_version_id, input_sha256)
    values (${s.runId}, ${s.labOrgId}, ${s.metricKind}, ${s.scopeKind}, ${s.scopeKey}, ${s.projectId}, ${s.fieldId}, ${s.standardVersionId}, ${s.clauseId},
      ${s.deliveryBatchId}, ${s.pilotRoundId}, ${s.subjectPractitionerId}, ${s.unitKey}, ${s.periodStart}, ${s.periodEnd}, ${s.coefficient}, ${s.scaleKind},
      ${r6(s.value)}, ${r6(s.ciLow)}, ${r6(s.ciHigh)}, ${s.ciMethod}, ${s.bootstrapReplicates}, ${s.nUnits}, ${s.nPairableValues}, ${s.nRaters}, ${s.nItems},
      ${s.nEff === null ? null : Math.round(s.nEff * 100) / 100}, ${s.observedDisagreement === null ? null : Math.round(s.observedDisagreement * 1e8) / 1e8},
      ${s.expectedDisagreement === null ? null : Math.round(s.expectedDisagreement * 1e8) / 1e8}, ${s.prevalenceFlag}, ${s.ceilingKind}, ${s.ceilingSnapshotId},
      ${s.ceilingReferenceId}, ${r6(s.deltaVsCeiling)}, ${r6(s.deltaCiLow)}, ${r6(s.deltaCiHigh)}, ${s.ceilingStatus}, ${r6(s.targetValue)}, ${s.targetStatus},
      ${s.reportingState}, ${s.methodVersionId}, ${s.inputSha256})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export interface SnapshotRow {
  id: string; runId: string; labOrgId: string | null; metricKind: string; scopeKind: string; scopeKey: string; projectId: string | null; fieldId: string | null;
  deliveryBatchId: string | null; pilotRoundId: string | null; unitKey: string | null; clauseId: string | null; periodStart: string | null; periodEnd: string;
  coefficient: string; value: number | null; ciLow: number | null; ciHigh: number | null; ciMethod: string; confidenceBps: number; nUnits: number;
  nRaters: number | null; nItems: number; reportingState: string; prevalenceFlag: boolean; ceilingKind: string; ceilingSnapshotId: string | null;
  ceilingReferenceId: string | null; ceilingStatus: string | null; targetValue: number | null; targetStatus: string; methodVersionId: string; recordedAt: string;
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Latest snapshots matching a filter (lab, staff or system reads; RLS applies to the actor). */
export async function snapshotsWhere(tx: DbTransaction, f: { projectId?: string | null; metricKinds?: readonly string[]; scopeKinds?: readonly string[]; batchId?: string | null; pilotRoundId?: string | null; runId?: string | null; latestRunOnly?: boolean; limit?: number }): Promise<SnapshotRow[]> {
  const rows = await q(tx)<Record<string, unknown>[]>`
    select s.id, s.run_id, s.lab_org_id, s.metric_kind, s.scope_kind, s.scope_key, s.project_id, s.field_id, s.delivery_batch_id, s.pilot_round_id, s.unit_key,
           s.clause_id, s.period_start, s.period_end, s.coefficient, s.value, s.ci_low, s.ci_high, s.ci_method, s.confidence_bps, s.n_units, s.n_raters, s.n_items,
           s.reporting_state, s.prevalence_flag, s.ceiling_kind, s.ceiling_snapshot_id, s.ceiling_reference_id, s.ceiling_status, s.target_value, s.target_status,
           s.method_version_id, s.recorded_at
      from quality.agreement_snapshots s
     where (${f.projectId ?? null}::uuid is null or s.project_id = ${f.projectId ?? null}::uuid)
       and (${f.metricKinds ? (f.metricKinds as string[]) : null}::text[] is null or s.metric_kind = any(${f.metricKinds ? (f.metricKinds as string[]) : null}::text[]))
       and (${f.scopeKinds ? (f.scopeKinds as string[]) : null}::text[] is null or s.scope_kind = any(${f.scopeKinds ? (f.scopeKinds as string[]) : null}::text[]))
       and (${f.batchId ?? null}::uuid is null or s.delivery_batch_id = ${f.batchId ?? null}::uuid)
       and (${f.pilotRoundId ?? null}::uuid is null or s.pilot_round_id = ${f.pilotRoundId ?? null}::uuid)
       and (${f.runId ?? null}::uuid is null or s.run_id = ${f.runId ?? null}::uuid)
       and (not ${f.latestRunOnly ?? false} or s.run_id = (
              select r.id from quality.agreement_runs r where r.status = 'completed'
                 and (${f.projectId ?? null}::uuid is null or r.project_id = ${f.projectId ?? null}::uuid)
                 and exists (select 1 from quality.agreement_snapshots x where x.run_id = r.id
                              and (${f.batchId ?? null}::uuid is null or x.delivery_batch_id = ${f.batchId ?? null}::uuid))
               order by r.completed_at desc limit 1))
     order by s.period_end desc, s.recorded_at desc
     limit ${f.limit ?? 200}`;
  return rows.map((r) => ({
    id: r['id'] as string, runId: r['run_id'] as string, labOrgId: (r['lab_org_id'] as string) ?? null, metricKind: r['metric_kind'] as string,
    scopeKind: r['scope_kind'] as string, scopeKey: r['scope_key'] as string, projectId: (r['project_id'] as string) ?? null, fieldId: (r['field_id'] as string) ?? null,
    deliveryBatchId: (r['delivery_batch_id'] as string) ?? null, pilotRoundId: (r['pilot_round_id'] as string) ?? null, unitKey: (r['unit_key'] as string) ?? null,
    clauseId: (r['clause_id'] as string) ?? null, periodStart: iso(r['period_start'] as Date | null), periodEnd: iso(r['period_end'] as Date) as string,
    coefficient: r['coefficient'] as string, value: num(r['value']), ciLow: num(r['ci_low']), ciHigh: num(r['ci_high']), ciMethod: r['ci_method'] as string,
    confidenceBps: r['confidence_bps'] as number, nUnits: r['n_units'] as number, nRaters: (r['n_raters'] as number) ?? null, nItems: r['n_items'] as number,
    reportingState: r['reporting_state'] as string, prevalenceFlag: r['prevalence_flag'] as boolean, ceilingKind: r['ceiling_kind'] as string,
    ceilingSnapshotId: (r['ceiling_snapshot_id'] as string) ?? null, ceilingReferenceId: (r['ceiling_reference_id'] as string) ?? null,
    ceilingStatus: (r['ceiling_status'] as string) ?? null, targetValue: num(r['target_value']), targetStatus: r['target_status'] as string,
    methodVersionId: r['method_version_id'] as string, recordedAt: iso(r['recorded_at'] as Date) as string,
  }));
}

export async function snapshotById(tx: DbTransaction, id: string): Promise<SnapshotRow | null> {
  const rows = await q(tx)<{ run_id: string }[]>`select run_id from quality.agreement_snapshots where id = ${id}`;
  if (!rows[0]) return null;
  return (await snapshotsWhere(tx, { runId: rows[0].run_id, limit: 2000 })).find((s) => s.id === id) ?? null;
}

export async function ceilingReferences(tx: DbTransaction): Promise<{ id: string; label: string; citation: string; statistic: string; valueBps: number; taskFamily: string }[]> {
  return q(tx)<{ id: string; label: string; citation: string; statistic: string; valueBps: number; taskFamily: string }[]>`
    select id, label, citation, statistic, value_bps as "valueBps", task_family as "taskFamily" from quality.ceiling_references where status = 'active' order by label`;
}

export async function methodLabels(tx: DbTransaction): Promise<Map<string, string>> {
  const rows = await q(tx)<{ id: string; label: string }[]>`select id, method_key || '-' || version_no as label from quality.agreement_methods`;
  return new Map(rows.map((r) => [r.id, r.label]));
}

/** Latest expert ceiling snapshot of a project (16 §4.9.1: same project, Standard version, headline set). */
export async function latestCeiling(tx: DbTransaction, projectId: string): Promise<SnapshotRow | null> {
  const rows = await snapshotsWhere(tx, { projectId, metricKinds: ['expert_ceiling'], scopeKinds: ['project'], limit: 1 });
  return rows[0] ?? null;
}
