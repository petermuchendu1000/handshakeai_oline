/**
 * The commands behind 25 §7's jobs: CI endpoints for enforcement tests, production probes, batch rules, exposure
 * reconciliation, rule precision, the weekly decision sample, the no-penalty audit, signal-triage ageing and the
 * project report-rate alert; plus the account-deletion eraser (35 R-123, R-124). Every one authorises only its own
 * system actor.
 */
import { defineCommand, ok, type CommandContext } from '@pantheons/kernel';
import { z } from 'zod';
import { previousQuarter } from '../domain/no-penalty';
import { numberConfig, sql } from '../infra/db';
import { isUnderLegalHold, recordDeletionReceipt } from '../infra/kernel';
import { PROBE_ROLE, PROBES, runProbe } from '../infra/probes';
import * as register from '../infra/register-repo';
import * as signals from '../infra/signals-repo';
import { callUpstream, ListProtectedSessionTotals } from '../infra/upstream';
import * as welfare from '../infra/welfare-repo';
import { recordExposure } from './protected';
import { drawDecisionSample } from './queues';
import { recordResult } from './register';
import { audit, isSystemFor, ofail } from './support';

const uuid = z.uuid();
const sha = z.string().regex(/^[0-9a-f]{40}$/);
const SYSTEM_USER = '00000000-0000-0000-0000-000000000000';

// ---- CI (CI_JOB_TOKEN_SECRET, 35 R-090, R-146) ------------------------------------------------------------------

export const ListEnforcementTests = defineCommand({
  name: 'ops.ListEnforcementTests',
  consequential: false,
  input: z.object({ commitSha: sha.optional() }),
  output: z.object({ testNames: z.array(z.string()) }),
  authorize: (actor) => isSystemFor(actor, ['ops.list_enforcement_tests']),
  handler: async (ctx) => ok({ testNames: (await register.controls(ctx.tx, { activeOnly: true })).map((c) => c.testName).sort() }),
});

/**
 * Ingests one CI run. Unknown names are rejected loudly (the whole batch fails, the job run is `failed`, nothing
 * counts as coverage); a registered test missing from the run is recorded `error` (35 R-146).
 */
export const RecordEnforcementTests = defineCommand({
  name: 'ops.RecordEnforcementTests',
  consequential: false,
  input: z.object({
    commitSha: sha,
    environment: z.enum(['ci', 'staging']).default('ci'),
    ciRunUrl: z.string().regex(/^https:\/\/github\.com\//).optional(),
    runAt: z.iso.datetime({ offset: true }),
    results: z.array(z.object({ testName: z.string().min(3).max(200), outcome: z.enum(['pass', 'fail', 'error', 'skipped']) })).max(5000),
  }),
  output: z.object({ recorded: z.number().int(), missing: z.array(z.string()), revoked: z.array(z.string()) }),
  errors: ['OPS.UNKNOWN_TEST_NAME'],
  authorize: (actor) => isSystemFor(actor, ['ops.record_enforcement_tests']),
  handler: async (ctx, input) => {
    const known = await register.controls(ctx.tx, { activeOnly: true });
    const names = new Set(known.map((c) => c.testName));
    const unknown = input.results.filter((r) => !names.has(r.testName)).map((r) => r.testName);
    if (unknown.length > 0) {
      await ctx.asWriter('ops', () => audit(ctx, 'unknown_test_name', 'enforcement_control', SYSTEM_USER, { names: unknown.slice(0, 50), commit_sha: input.commitSha }));
      return ofail('unknownTestName', { names: unknown.slice(0, 50) });
    }
    const reported = new Set(input.results.map((r) => r.testName));
    const missing = [...names].filter((n) => !reported.has(n));
    const all = [...input.results, ...missing.map((testName) => ({ testName, outcome: 'error' as const }))];
    const revoked: string[] = [];
    let recorded = 0;
    for (const r of all) {
      const res = await recordResult(ctx, { testName: r.testName, environment: input.environment, runKind: 'ci', commitSha: input.commitSha, outcome: r.outcome, runAt: input.runAt, ...(input.ciRunUrl ? { ciRunUrl: input.ciRunUrl } : {}) });
      if (!res.ok) return res;
      if (res.value.resultId) recorded += 1;
      revoked.push(...res.value.revoked);
    }
    return ok({ recorded, missing, revoked: [...new Set(revoked)] });
  },
});

// ---- Production probes (25 §4.10) -------------------------------------------------------------------------------

export const RunControlProbes = defineCommand({
  name: 'ops.RunControlProbes',
  consequential: false,
  input: z.object({ commitSha: sha, environment: z.enum(['staging', 'production']).default('production'), jobRunId: uuid.optional() }),
  output: z.object({ results: z.array(z.object({ testName: z.string(), outcome: z.string(), detail: z.string().nullable() })), revoked: z.array(z.string()) }),
  authorize: (actor) => isSystemFor(actor, ['ops.run_control_probes']),
  handler: async (ctx, input) => {
    const controls = (await register.controls(ctx.tx, { activeOnly: true })).filter((c) => c.probeKind !== 'ci_only' && PROBES[c.testName] !== undefined);
    const results: { testName: string; outcome: string; detail: string | null }[] = [];
    const revoked: string[] = [];
    for (const c of controls) {
      const r = await runProbe(ctx.tx, c.testName, PROBE_ROLE[c.testName] ?? 'writer_ops');
      results.push({ testName: c.testName, outcome: r.outcome, detail: r.detail });
      const rec = await recordResult(ctx, { testName: c.testName, environment: input.environment, runKind: 'probe', commitSha: input.commitSha, outcome: r.outcome, runAt: ctx.now, ...(input.jobRunId ? { jobRunId: input.jobRunId } : {}) });
      if (!rec.ok) return rec;
      revoked.push(...rec.value.revoked);
    }
    return ok({ results, revoked });
  },
});

// ---- Batch rules (25 §4.1) -------------------------------------------------------------------------------------

/**
 * For each active batch rule: its declared inputs are read only through the owning modules' queries. No owner has
 * registered an input query yet, so each rule is reported `input_unavailable` and no signal is written (the job
 * never writes partial signals; one transaction per rule per window).
 */
export const EvaluateBatchRules = defineCommand({
  name: 'ops.EvaluateBatchRules',
  consequential: false,
  input: z.object({ windowStart: z.iso.datetime({ offset: true }).optional() }),
  output: z.object({ rules: z.array(z.object({ ruleKey: z.string(), versionNo: z.number().int(), outcome: z.string(), signals: z.number().int() })) }),
  authorize: (actor) => isSystemFor(actor, ['ops.evaluate_batch_rules']),
  handler: async (ctx) => {
    const rules = (await signals.listRules(ctx.tx, 'active')).filter((r) => r.evaluationMode === 'batch');
    return ok({ rules: rules.map((r) => ({ ruleKey: r.ruleKey, versionNo: r.versionNo, outcome: 'input_unavailable', signals: 0 })) });
  },
});

// ---- Exposure reconciliation (25 §7) ----------------------------------------------------------------------------

export const ReconcileExposure = defineCommand({
  name: 'ops.ReconcileExposure',
  consequential: false,
  input: z.object({ sinceDays: z.number().int().min(1).max(31).default(8) }),
  output: z.object({ inserted: z.number().int(), countersRebuilt: z.number().int(), sourceAvailable: z.boolean() }),
  authorize: (actor) => isSystemFor(actor, ['ops.reconcile_exposure']),
  handler: async (ctx, input) => {
    let inserted = 0;
    const totals = await callUpstream(ctx.query, ctx.tx, ListProtectedSessionTotals, { sinceDays: input.sinceDays });
    if (totals.available) {
      for (const t of totals.value) {
        const r = await recordExposure(ctx, { workSessionId: t.workSessionId, practitionerId: t.practitionerId, engagementId: t.engagementId, labOrgId: t.labOrgId, ...(t.briefId ? { briefId: t.briefId } : {}), categoryKeys: t.categoryKeys, focusedSeconds: t.focusedSeconds, startedAt: t.startedAt, correction: false });
        if (!r.ok) return r;
        if (!r.value.isExisting) inserted += 1;
      }
    }
    // Counters are a projection: rebuild every (practitioner, day) of the window from the entries.
    const pairs = await sql(ctx.tx)<{ practitioner_id: string; exposure_on: string }[]>`
      select distinct practitioner_id, exposure_on::text as exposure_on from ops.exposure_session_entries where exposure_on >= current_date - ${input.sinceDays}::int`;
    await ctx.asWriter('ops', async (w) => {
      for (const p of pairs) await welfare.refreshCounter(w, p.practitioner_id, p.exposure_on);
      if (inserted > 0) await audit(ctx, 'reconcile_exposure', 'exposure_session_entry', SYSTEM_USER, { inserted });
    });
    return ok({ inserted, countersRebuilt: pairs.length, sourceAvailable: totals.available });
  },
});

// ---- Rule precision (25 §7; view ops.rule_precision_v) ----------------------------------------------------------

export const ComputeRulePrecision = defineCommand({
  name: 'ops.ComputeRulePrecision',
  consequential: false,
  input: z.object({}),
  output: z.object({ rules: z.array(z.object({ ruleKey: z.string(), versionNo: z.number().int(), triaged: z.number().int(), withFinding: z.number().int(), precisionBps: z.number().int().nullable() })) }),
  authorize: (actor) => isSystemFor(actor, ['ops.compute_rule_precision']),
  handler: async (ctx) => {
    const rows = await sql(ctx.tx)<{ rule_key: string; version_no: number; triaged: number; with_finding: number; precision_bps: number | null }[]>`select rule_key, version_no, triaged, with_finding, precision_bps from ops.rule_precision_v`;
    return ok({ rules: rows.map((r) => ({ ruleKey: r.rule_key, versionNo: r.version_no, triaged: r.triaged, withFinding: r.with_finding, precisionBps: r.precision_bps })) });
  },
});

// ---- Weekly decision sample ----------------------------------------------------------------------------------------

export const DrawWeeklyDecisionSample = defineCommand({
  name: 'ops.DrawWeeklyDecisionSample',
  consequential: false,
  input: z.object({}),
  output: z.object({ sampleId: uuid, drawn: z.number().int() }),
  authorize: (actor) => isSystemFor(actor, ['ops.draw_weekly_decision_sample']),
  handler: async (ctx) => drawDecisionSample(ctx, { sinceDays: 7 }, SYSTEM_USER),
});

// ---- No-penalty audit (v1) ------------------------------------------------------------------------------------------

/**
 * Compares stepped-away practitioners with a comparison group on review approval rate, offers and median hourly pay
 * through 16, 14 and 17 reporting views. None is readable yet, so the audit records nothing rather than a false
 * "no difference" (fail closed); the run output says why.
 */
export const NoPenaltyAudit = defineCommand({
  name: 'ops.NoPenaltyAudit',
  consequential: false,
  input: z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
  output: z.object({ periodStartOn: z.string(), periodEndOn: z.string(), result: z.string() }),
  authorize: (actor) => isSystemFor(actor, ['ops.no_penalty_audit']),
  handler: async (ctx, input) => {
    const q = previousQuarter(input.day ?? ctx.now.slice(0, 10));
    return ok({ periodStartOn: q.start, periodEndOn: q.end, result: 'inputs_unavailable' });
  },
});

// ---- Signal triage ageing (alert only; signals are never auto-dismissed, AP13) --------------------------------------

export const SignalTriageAgeing = defineCommand({
  name: 'ops.SignalTriageAgeing',
  consequential: false,
  input: z.object({}),
  output: z.object({ criticalOverdue: z.number().int(), overdue: z.number().int() }),
  authorize: (actor) => isSystemFor(actor, ['ops.signal_triage_ageing']),
  handler: async (ctx) => {
    const days = (await numberConfig(ctx.tx, 'ops.signal_triage_business_days', ctx.now)) ?? 2;
    const now = Date.parse(ctx.now);
    const open = await signals.signalsForTriageAgeing(ctx.tx);
    const critical = open.filter((s) => s.severity === 'critical' && now - Date.parse(s.detectedAt) > 3_600_000);
    const overdue = open.filter((s) => s.severity !== 'critical' && now - Date.parse(s.detectedAt) > days * 86_400_000 * 1.4);
    if (critical.length + overdue.length > 0) await ctx.asWriter('ops', () => audit(ctx, 'triage_escalation', 'ts_signal', SYSTEM_USER, { critical: critical.length, overdue: overdue.length }));
    return ok({ criticalOverdue: critical.length, overdue: overdue.length });
  },
});

// ---- Project report-rate alert (v1) -------------------------------------------------------------------------------

export const ProjectReportRateAlert = defineCommand({
  name: 'ops.ProjectReportRateAlert',
  consequential: false,
  input: z.object({}),
  output: z.object({ outcome: z.string(), projectsAlerted: z.number().int() }),
  authorize: (actor) => isSystemFor(actor, ['ops.project_report_rate_alert']),
  handler: async (ctx) => {
    const threshold = await numberConfig(ctx.tx, 'ops.harmful_report_rate_alert_bps', ctx.now);
    if (threshold === null) return ok({ outcome: 'parameter_unset', projectsAlerted: 0 });
    return ok({ outcome: 'inputs_unavailable', projectsAlerted: 0 });
  },
});

// ---- Account deletion eraser (35 R-123, R-124) ----------------------------------------------------------------------

export const EraseOnAccountDeletion = defineCommand({
  name: 'ops.EraseOnAccountDeletion',
  consequential: false,
  input: z.object({ practitionerId: uuid, closureId: z.string().min(1) }),
  output: z.object({ status: z.enum(['executed', 'held']), receiptId: uuid, rows: z.number().int() }),
  authorize: (actor) => isSystemFor(actor, ['ops.on_account_deleted']),
  handler: async (ctx, input) => eraseAccount(ctx, input.practitionerId),
});

export async function eraseAccount(ctx: CommandContext, practitionerId: string) {
  const counts = await sql(ctx.tx)<{ ids: string[] | null }[]>`
    select array(select id from ops.welfare_requests where practitioner_id = ${practitionerId}
           union all select id from ops.counselling_referrals where practitioner_id = ${practitionerId}
           union all select id from ops.protected_consents where practitioner_id = ${practitionerId}
           union all select id from ops.exposure_session_entries where practitioner_id = ${practitionerId}) as ids`;
  const ids = counts[0]?.ids ?? [];
  if (await isUnderLegalHold(ctx.tx, practitionerId)) {
    const receiptId = await ctx.asWriter('ops', (w) => recordDeletionReceipt(w, { kind: 'account_deletion', ids, status: 'held', practitionerId, rowCount: 0 }));
    return ok({ status: 'held' as const, receiptId, rows: 0 });
  }
  const pg = ctx.tx as unknown as { asRetention?: <T>(f: (r: CommandContext['tx']) => Promise<T>) => Promise<T> };
  if (typeof pg.asRetention !== 'function') throw new Error('app_retention is not available on this transaction');
  // Retention-deletable rows deleted whole (35 R-126); T&S case records stay under `ts_case`; locks stay under `security_event`.
  const rows = await pg.asRetention(async (r) => {
    const s = sql(r);
    const a = await s`delete from ops.counselling_referrals where practitioner_id = ${practitionerId}`;
    const b = await s`delete from ops.welfare_requests where practitioner_id = ${practitionerId}`;
    const c = await s`delete from ops.protected_consents where practitioner_id = ${practitionerId}`;
    const d = await s`delete from ops.exposure_session_entries where practitioner_id = ${practitionerId}`;
    return a.count + b.count + c.count + d.count;
  });
  const receiptId = await ctx.asWriter('ops', async (w) => {
    await sql(w)`delete from ops.exposure_counters where practitioner_id = ${practitionerId}`;
    return recordDeletionReceipt(w, { kind: 'account_deletion', ids, status: 'executed', practitionerId, rowCount: rows });
  });
  return ok({ status: 'executed' as const, receiptId, rows });
}
