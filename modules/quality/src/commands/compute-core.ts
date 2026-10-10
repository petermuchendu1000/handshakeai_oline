/**
 * One agreement run (16 §3.12, §4.8, §4.9): frozen observation set → canonical input hash → seeded snapshots for every
 * scope (project cumulative and ISO week, per criterion, per clause disagreement, reference accuracy, expert ceiling,
 * inter-Referee agreement, batch and pilot scopes) → `quality.agreement.computed`, pilot exit criteria and alerts.
 * Pure statistics come from `domain/agreement.ts`; this file only orchestrates.
 */
import { ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { QualityAgreementComputed, QualityQualityAlertRaised, QualityQualityAlertRecovered } from '@pantheons/contracts/quality';
import {
  accuracyFigure, alphaFigure, ceilingDelta, ceilingStatus, disagreementFigure, headlineUnits, independentValues, inputSha256, isoWeekBounds,
  resolveTarget, scopeKey, targetStatus, unitsInPeriod, type FigureRow, type MethodThresholds, type Observation,
} from '../domain/agreement';
import { evaluateCriterion } from '../domain/pilot';
import { activePolicy } from '../infra/assessments';
import { activeReferences, finishRun, insertSnapshot, latestCeiling, observationsFor, snapshotsWhere, startRun, type MethodRow, type SnapshotInsert } from '../infra/measurement';
import { criteriaOf, pilotById, setPilotStatus, upsertCriterion } from '../infra/pilots';
import type { Sql } from '../infra/sql';
import { q } from '../infra/sql';
import { params, tid } from './common';

export interface RunScope {
  readonly runId: string;
  readonly labOrgId: string | null;
  readonly projectId: string | null;
  readonly trigger: string;
  readonly asOf: string;
  readonly batchId: string | null;
  readonly batchItemIds: readonly string[] | null;
  readonly pilotRoundId: string | null;
}

export async function thresholds(ctx: CommandContext): Promise<Result<MethodThresholds & { alertDays: number }>> {
  const p = await params(ctx, ['quality.agreement_min_units', 'quality.agreement_preliminary_units', 'quality.min_raters_for_generalisation', 'quality.prevalence_flag_bps', 'quality.bootstrap_replicates', 'quality.confidence_bps', 'quality.alert_consecutive_days'] as const);
  if (!p.ok) return p;
  const v = p.value;
  return ok({ minUnits: v['quality.agreement_min_units'], preliminaryUnits: v['quality.agreement_preliminary_units'], minRatersForGeneralisation: v['quality.min_raters_for_generalisation'], prevalenceFlagBps: v['quality.prevalence_flag_bps'], replicates: v['quality.bootstrap_replicates'], confidence: v['quality.confidence_bps'] / 10000, degenerateMaxShare: 0.01, alertDays: v['quality.alert_consecutive_days'] });
}

function snapshot(run: RunScope, method: MethodRow, hash: string, base: Partial<SnapshotInsert> & Pick<SnapshotInsert, 'metricKind' | 'scopeKind' | 'scopeKey'>, f: FigureRow, extra: Partial<SnapshotInsert> = {}): SnapshotInsert {
  return {
    runId: run.runId, labOrgId: run.labOrgId, projectId: run.projectId, fieldId: null, standardVersionId: null, clauseId: null, deliveryBatchId: null, pilotRoundId: null,
    subjectPractitionerId: null, unitKey: null, periodStart: null, periodEnd: run.asOf,
    coefficient: f.coefficient, scaleKind: f.scaleKind, value: f.value, ciLow: f.ciLow, ciHigh: f.ciHigh, ciMethod: f.ciMethod, bootstrapReplicates: f.bootstrapReplicates,
    nUnits: f.nUnits, nPairableValues: f.nPairableValues, nRaters: f.nRaters, nItems: f.nItems, nEff: null, observedDisagreement: f.observedDisagreement,
    expectedDisagreement: f.expectedDisagreement, prevalenceFlag: f.prevalenceFlag, ceilingKind: 'none', ceilingSnapshotId: null, ceilingReferenceId: null,
    deltaVsCeiling: null, deltaCiLow: null, deltaCiHigh: null, ceilingStatus: null, targetValue: null, targetStatus: 'not_set', reportingState: f.reportingState,
    methodVersionId: method.id, inputSha256: hash, ...base, ...extra,
  };
}

/** Scale of a headline set: the scale of its units (one per brief type). */
const scaleOf = (obs: readonly Observation[]): Observation['scaleKind'] => obs[0]?.scaleKind ?? 'nominal';

export async function computeRun(ctx: CommandContext, sql: Sql, w: DbTransaction, run: RunScope, method: MethodRow): Promise<Result<{ snapshots: number; observationCount: number }>> {
  const t = await thresholds(ctx);
  if (!t.ok) return t;
  const all = await observationsFor(w, { projectId: run.projectId, itemIds: run.batchItemIds, asOf: run.asOf });
  const hash = inputSha256(all);
  await startRun(sql, run.runId, { inputSha256: hash, observationCount: all.length, at: ctx.now });
  const seedBase = { runId: run.runId, specSha256: method.specSha256 };
  const rows: SnapshotInsert[] = [];
  const policyRows = run.projectId ? await q(w)<{ engagement_id: string }[]>`select distinct engagement_id from quality.review_policies where project_id = ${run.projectId} and status = 'active'` : [];
  const policy = policyRows[0] ? await activePolicy(w, policyRows[0].engagement_id) : null;

  const scopeKind = run.batchId ? 'batch' : run.pilotRoundId ? 'pilot_round' : run.projectId ? 'project' : 'network';
  const scopeParts = { project: run.projectId, batch: run.batchId, pilot: run.pilotRoundId };
  const extraScope: Partial<SnapshotInsert> = { deliveryBatchId: run.batchId, pilotRoundId: run.pilotRoundId };

  // Expert ceiling (16 §4.9.1): ceiling-purpose observations, same coefficient on the headline set.
  const ceilingObs = independentValues(all, ['ceiling']);
  const briefTypes = [...new Set(all.map((o) => o.briefType))].sort();
  let ceilingSnapshotRef: { id: string | null; value: number | null } = { id: null, value: null };
  const prior = run.projectId && scopeKind === 'project' ? await latestCeiling(w, run.projectId) : null;
  if (prior) ceilingSnapshotRef = { id: prior.id, value: prior.value };

  for (const briefType of briefTypes) {
    const panel = headlineUnits(briefType, independentValues(all.filter((o) => o.briefType === briefType), ['production', 'pilot']));
    if (panel.length === 0) continue;
    const scale = scaleOf(panel);
    const ceilingHead = headlineUnits(briefType, ceilingObs.filter((o) => o.briefType === briefType));
    if (ceilingHead.length > 0 && scopeKind === 'project') {
      const key = scopeKey({ ...scopeParts, brief_type: briefType, metric: 'expert_ceiling' });
      const f = alphaFigure(ceilingHead, scale, { ...seedBase, scopeKey: key }, t.value);
      rows.push(snapshot(run, method, hash, { metricKind: 'expert_ceiling', scopeKind, scopeKey: key }, f, extraScope));
    }
    const key = scopeKey({ ...scopeParts, brief_type: briefType });
    const f = alphaFigure(panel, scale, { ...seedBase, scopeKey: key }, t.value);
    const ceilingValue = ceilingSnapshotRef.value;
    const target = resolveTarget(policy?.agreementTargetKind ?? null, policy?.agreementTargetBps ?? null, ceilingValue);
    let ceilingExtra: Partial<SnapshotInsert> = {};
    if (ceilingSnapshotRef.id && ceilingHead.length > 0) {
      const delta = ceilingDelta(panel, ceilingHead, scale, { ...seedBase, scopeKey: key }, t.value);
      ceilingExtra = { ceilingKind: 'project_measured', ceilingSnapshotId: ceilingSnapshotRef.id, deltaVsCeiling: delta.delta, deltaCiLow: delta.low, deltaCiHigh: delta.high, ceilingStatus: ceilingStatus(delta.low, delta.high) };
    } else if (ceilingSnapshotRef.id) {
      ceilingExtra = { ceilingKind: 'project_measured', ceilingSnapshotId: ceilingSnapshotRef.id, ceilingStatus: 'no_ceiling' };
    }
    rows.push(snapshot(run, method, hash, { metricKind: 'panel_agreement', scopeKind, scopeKey: key }, f, { ...extraScope, ...ceilingExtra, targetValue: target, targetStatus: targetStatus(f.ciLow, f.ciHigh, target) }));

    if (scopeKind === 'project') {
      const week = isoWeekBounds(run.asOf);
      const weekly = unitsInPeriod(panel, week.start, run.asOf);
      const wk = scopeKey({ ...scopeParts, brief_type: briefType, week: week.label });
      const wf = alphaFigure(weekly, scale, { ...seedBase, scopeKey: wk }, t.value);
      rows.push(snapshot(run, method, hash, { metricKind: 'panel_agreement', scopeKind, scopeKey: wk, periodStart: week.start }, wf, { targetValue: target, targetStatus: targetStatus(wf.ciLow, wf.ciHigh, target) }));
    }
    // Per criterion (unit key) and per clause disagreement (L-11 §5, L-10 disagreement map).
    for (const unitKey of [...new Set(panel.map((o) => o.unitKey))].sort()) {
      if (unitKey === 'pref' || unitKey === 'decision') continue;
      const sub = panel.filter((o) => o.unitKey === unitKey);
      const k = scopeKey({ ...scopeParts, brief_type: briefType, unit: unitKey });
      rows.push(snapshot(run, method, hash, { metricKind: 'panel_agreement', scopeKind: 'criterion', scopeKey: k, unitKey }, alphaFigure(sub, scaleOf(sub), { ...seedBase, scopeKey: k }, t.value), extraScope));
    }
    for (const clauseId of [...new Set(panel.map((o) => o.clauseId).filter((c): c is string => c !== null))].sort()) {
      const sub = panel.filter((o) => o.clauseId === clauseId);
      const k = scopeKey({ ...scopeParts, brief_type: briefType, clause: clauseId });
      rows.push(snapshot(run, method, hash, { metricKind: 'observed_agreement', scopeKind: 'clause', scopeKey: k, clauseId }, disagreementFigure(sub, { ...seedBase, scopeKey: k }, t.value), extraScope));
    }
  }

  // Reference-verdict accuracy (16 §4.8.8): first revisions against active references of the same Standard version (C3).
  const accuracyObs = independentValues(all, ['production', 'pilot', 'gold_check'], ['author']);
  const refs = await activeReferences(w, [...new Set(accuracyObs.map((o) => o.itemId))]);
  if (refs.length > 0) {
    const refUnits = refs.flatMap((r) => Object.entries(r.values).map(([unitKey, value]) => ({ itemId: r.itemId, unitKey, value, standardVersionId: r.standardVersionId })));
    const scoped = accuracyObs.filter((o) => refUnits.some((r) => r.itemId === o.itemId && r.unitKey === o.unitKey && r.standardVersionId === o.standardVersionId));
    const references = refUnits.map((r) => ({ itemId: r.itemId, unitKey: r.unitKey, value: r.value, scaleKind: accuracyObs.find((o) => o.itemId === r.itemId && o.unitKey === r.unitKey)?.scaleKind ?? 'nominal' }));
    const tol = await params(ctx, ['quality.calibration_ordinal_tolerance_steps'] as const);
    if (!tol.ok) return tol;
    const k = scopeKey({ ...scopeParts, metric: 'gold_accuracy' });
    const f = accuracyFigure(scoped, references, tol.value['quality.calibration_ordinal_tolerance_steps'], { ...seedBase, scopeKey: k }, t.value, 'bootstrap');
    const target = policy?.goldAccuracyTargetBps != null ? policy.goldAccuracyTargetBps / 10000 : null;
    rows.push(snapshot(run, method, hash, { metricKind: 'gold_accuracy', scopeKind, scopeKey: k }, f, { ...extraScope, targetValue: target, targetStatus: targetStatus(f.ciLow, f.ciHigh, target) }));
  }

  // Inter-Referee agreement on `decision` over double-blind pairs (16 §4.8.9).
  const decisions = independentValues(all, ['production', 'pilot'], ['referee', 'double_blind_referee']).filter((o) => o.unitKey === 'decision');
  if (decisions.length > 0) {
    const k = scopeKey({ ...scopeParts, metric: 'referee_agreement' });
    rows.push(snapshot(run, method, hash, { metricKind: 'referee_agreement', scopeKind, scopeKey: k, unitKey: 'decision' }, alphaFigure(decisions, 'nominal', { ...seedBase, scopeKey: k }, t.value), extraScope));
  }

  // Realism share (Wilson) for pilots (§4.8.2 realism unit).
  const realism = all.filter((o) => o.unitKey === 'realism' && !o.excluded);
  if (realism.length > 0 && run.pilotRoundId) {
    const k = scopeKey({ ...scopeParts, metric: 'realism_share' });
    const f = accuracyFigure(realism.map((o) => ({ ...o, unitKey: 'realism' })), realism.map((o) => ({ itemId: o.itemId, unitKey: 'realism', value: 'realistic', scaleKind: 'nominal' as const })), 0, { ...seedBase, scopeKey: k }, t.value, 'wilson');
    rows.push(snapshot(run, method, hash, { metricKind: 'realism_share', scopeKind, scopeKey: k, unitKey: 'realism' }, f, extraScope));
  }

  const ids: { id: string; row: SnapshotInsert }[] = [];
  for (const row of rows) ids.push({ id: await insertSnapshot(sql, row), row });

  if (run.pilotRoundId) {
    const pilot = await pilotById(w, run.pilotRoundId, true);
    if (pilot && pilot.status === 'in_progress') {
      for (const c of await criteriaOf(w, pilot.id)) {
        const metric = c.metric === 'agreement' || c.metric === 'ceiling_fraction' ? 'panel_agreement' : c.metric === 'gold_accuracy' ? 'gold_accuracy' : c.metric === 'realism_share' ? 'realism_share' : null;
        const evidence = metric ? ids.find((s) => s.row.metricKind === metric && s.row.scopeKind === 'pilot_round') : undefined;
        const observed = evidence && evidence.row.value !== null ? { value: evidence.row.value, ciLow: evidence.row.ciLow, ciHigh: evidence.row.ciHigh, n: evidence.row.nUnits } : null;
        const status = evaluateCriterion({ op: c.target.op as 'gte' | 'lte', value: c.target.value }, observed);
        await upsertCriterion(sql, { labOrgId: pilot.labOrgId, pilotRoundId: pilot.id, sowVersionId: (await q(w)<{ sow_version_id: string }[]>`select sow_version_id from quality.pilot_criterion_results where pilot_round_id = ${pilot.id} and criterion_key = ${c.criterionKey}`)[0]?.sow_version_id ?? pilot.id, criterionKey: c.criterionKey, criterionText: c.criterionText, metric: c.metric, target: c.target, observed: observed ? { value: observed.value, ci_low: observed.ciLow, ci_high: observed.ciHigh, n: observed.n } : null, evidenceSnapshotId: evidence?.id ?? null, status });
      }
      await setPilotStatus(sql, pilot.id, ['in_progress'], 'results_ready', { resultsRunId: run.runId, resultsReadyAt: ctx.now });
    }
  }

  await finishRun(sql, run.runId, 'completed', ctx.now, null);
  const e = await ctx.emit(QualityAgreementComputed, { run_id: tid('agn', run.runId), ...(run.projectId ? { project_id: tid('prj', run.projectId) } : {}), as_of: run.asOf, scope_kind: scopeKind, ...(run.batchId ? { delivery_batch_id: tid('bat', run.batchId) } : {}), snapshot_count: rows.length }, { aggregateId: run.runId, tenantId: run.labOrgId });
  if (!e.ok) return e;

  // Quality alert (16 §4.8.10): point below target on N consecutive daily runs, reportable only; lab and QA lead (D-82).
  if (run.trigger === 'schedule_daily' && run.projectId) {
    const history = (await snapshotsWhere(w, { projectId: run.projectId, metricKinds: ['panel_agreement'], scopeKinds: ['project'], limit: 200 }))
      .filter((s) => s.periodStart === null && s.targetValue !== null)
      .sort((a, b) => (a.recordedAt < b.recordedAt ? 1 : -1));
    const below = (s: (typeof history)[number]) => s.reportingState === 'reportable' && s.value !== null && s.targetValue !== null && s.value < s.targetValue;
    let streak = 0;
    for (const s of history) {
      if (below(s)) streak += 1;
      else break;
    }
    const latest = history[0];
    if (latest && streak === t.value.alertDays) {
      const a = await ctx.emit(QualityQualityAlertRaised, { project_id: tid('prj', run.projectId), metric_kind: 'panel_agreement', snapshot_id: tid('agr', latest.id), consecutive_days: streak }, { aggregateId: run.projectId, tenantId: run.labOrgId });
      if (!a.ok) return a;
    }
    if (latest && !below(latest) && history.slice(1, 1 + t.value.alertDays).length === t.value.alertDays && history.slice(1, 1 + t.value.alertDays).every(below)) {
      const r = await ctx.emit(QualityQualityAlertRecovered, { project_id: tid('prj', run.projectId), metric_kind: 'panel_agreement', snapshot_id: tid('agr', latest.id), consecutive_days: t.value.alertDays, recovered_at: ctx.now }, { aggregateId: run.projectId, tenantId: run.labOrgId });
      if (!r.ok) return r;
    }
  }
  return ok({ snapshots: rows.length, observationCount: all.length });
}
