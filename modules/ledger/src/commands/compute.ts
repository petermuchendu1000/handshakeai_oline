/**
 * `ledger.ComputeMetrics` (20 §5.1): the system command the live, checkpoint, project and freeze jobs run. It selects
 * the versions to compute (active, or superseded with a dual run), runs each through `computeOne` and emits one
 * `ledger.metric_computation.completed` per run with the list (batch-coalesced, §5.3). `RunDataQualityChecks` adds
 * checks to an existing computation.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { LedgerMetricComputationCompleted } from '@pantheons/contracts/ledger';
import { z } from 'zod';
import { LEDGER_ERRORS } from '../domain/errors';
import { dayOf, isoWeek, month, quarterBounds, quarterOf, rolling30 } from '../domain/periods';
import { findComputation, insertDq } from '../infra/computations';
import { findDefinition, listVersionsByStatus, type VersionRow } from '../infra/registry';
import { computeOne, type ComputeKind } from './_ops/compute';
import { fail, isAnySystem, thresholds } from './_support';

export const COMPUTE_LIVE_JOB = 'ledger.compute_live_metrics';
export const COMPUTE_PROJECT_JOB = 'ledger.compute_project_ledgers';
export const CHECKPOINT_JOB = 'ledger.checkpoint_weekly';

const KIND = z.enum(['live', 'checkpoint', 'project', 'freeze', 'restatement', 'dry_run']);

function periodFor(kind: ComputeKind, periodType: string, now: string): { start: string; end: string } {
  const today = dayOf(now);
  if (periodType === 'rolling_30d') return rolling30(today);
  if (periodType === 'week') { const w = isoWeek(today); return { start: w.start, end: w.end }; }
  if (periodType === 'month') { const m = month(today); return { start: m.start, end: m.end }; }
  const q = quarterBounds(quarterOf(today));
  return { start: q.start, end: q.end };
}

/** cadence filter for the scheduled kinds. */
function cadenceMatches(kind: ComputeKind, cadence: string): boolean {
  if (kind === 'live') return cadence === 'hourly';
  if (kind === 'checkpoint') return cadence === 'hourly' || cadence === 'weekly' || cadence === 'daily';
  if (kind === 'project') return true;
  return true;
}

export const ComputeMetrics = defineCommand({
  name: 'ledger.ComputeMetrics',
  input: z.object({
    runId: z.uuid(),
    kind: KIND,
    versionIds: z.array(z.uuid()).max(200).optional(),
    periodType: z.enum(['rolling_30d', 'week', 'month', 'quarter', 'project_to_date']).default('rolling_30d'),
    periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    asOf: z.string().optional(),
    quarterFreezeId: z.uuid().optional(),
    restatementId: z.uuid().optional(),
  }),
  output: z.object({ computed: z.number().int(), succeeded: z.number().int(), failed: z.number().int() }),
  consequential: false,
  errors: ['LEDGER.QUERY_HASH_MISMATCH', 'LEDGER.COMPUTATION_TIMEOUT'],
  authorize: (actor) => isAnySystem(actor) || isSystem(actor, COMPUTE_LIVE_JOB) || isSystem(actor, COMPUTE_PROJECT_JOB) || isSystem(actor, CHECKPOINT_JOB),
  handler: async (ctx, input) => {
    const all = await listVersionsByStatus(ctx.tx, ['active', 'superseded']);
    const dualQuarter = quarterOf(dayOf(ctx.now));
    const selected: VersionRow[] = (input.versionIds ? all.filter((v) => input.versionIds!.includes(v.id)) : all).filter(
      (v) => v.status === 'active' || (v.status === 'superseded' && v.superseded_after_quarter !== null && v.superseded_after_quarter >= dualQuarter),
    );
    const period = input.periodStart && input.periodEnd ? { start: input.periodStart, end: input.periodEnd } : periodFor(input.kind, input.periodType, ctx.now);
    const asOf = input.asOf ?? ctx.now;
    const t = await thresholds(ctx);
    const completed: { computationId: string; metricKey: string; status: string }[] = [];
    let succeeded = 0;
    let failed = 0;
    for (const v of selected) {
      if (input.kind !== 'freeze' && input.kind !== 'restatement' && input.kind !== 'dry_run' && !cadenceMatches(input.kind, v.refresh_cadence)) continue;
      if (!v.period_types.includes(input.periodType)) continue;
      const metric = await findDefinition(ctx.tx, v.metric_definition_id);
      if (!metric) continue;
      const r = await computeOne(ctx, { runId: input.runId, version: v, kind: input.kind, periodType: input.periodType, periodStart: period.start, periodEnd: period.end, asOf, quarterFreezeId: input.quarterFreezeId ?? null, restatementId: input.restatementId ?? null, thresholds: t });
      if (!r.ok) return r;
      completed.push({ computationId: r.value.computationId, metricKey: metric.key, status: r.value.status });
      if (r.value.status === 'failed') failed += 1;
      else succeeded += 1;
    }
    if (completed.length > 0) {
      const ev = await ctx.emit(
        LedgerMetricComputationCompleted,
        { computation_id: completed[0]!.computationId, metric_key: `run:${input.kind}`, definition_version_id: completed[0]!.computationId, kind: input.kind, status: failed > 0 ? 'partial' : 'succeeded', period: { type: input.periodType, start: period.start, end: period.end }, as_of: asOf, computations: completed },
        { aggregateId: input.runId },
      );
      if (!ev.ok) return ev;
    }
    return ok({ computed: completed.length, succeeded, failed });
  },
});

export const RunDataQualityChecks = defineCommand({
  name: 'ledger.RunDataQualityChecks',
  input: z.object({ computationId: z.uuid(), checks: z.array(z.object({ checkKey: z.string().regex(/^[a-z][a-z0-9_]{1,60}$/), severity: z.enum(['blocking', 'warning']), result: z.enum(['pass', 'warn', 'fail']), observed: z.string().max(500).nullable().default(null), expected: z.string().max(500).nullable().default(null) })).min(1).max(40) }),
  output: z.object({ added: z.number().int() }),
  consequential: false,
  authorize: (actor) => isAnySystem(actor) || actor.kind === 'staff',
  handler: async (ctx, input) => {
    if (!(await findComputation(ctx.tx, input.computationId))) return fail(LEDGER_ERRORS.notFound);
    await ctx.asWriter('ledger', (w) => insertDq(w, input.computationId, input.checks));
    return ok({ added: input.checks.length });
  },
});
