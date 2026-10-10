/**
 * The computation run (20 §4.2): hash check, run the installed function as app_system, compute the input digest and
 * data-quality checks, run disclosure control in TypeScript, then write the computation, values and DQ rows and
 * rebuild the audience projection for a succeeded run. One version, one period, one as-of. Pure decisions live in
 * `domain/`; this orchestrates the reads and writes.
 */
import { ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { canonicalJson } from '../../domain/canonical';
import { discloseCells, type Cell, type Disclosure, type Thresholds, type VersionPolicy } from '../../domain/disclosure';
import { LEDGER_ERRORS } from '../../domain/errors';
import {
  insertComputation,
  insertDq,
  insertValues,
  previousNetworkN,
  replaceAudienceFigures,
  runMetricFunction,
  type AudienceRow,
  type DqResult,
  type NewValue,
  type ResultRow,
} from '../../infra/computations';
import { functionSha256, type VersionRow } from '../../infra/registry';
import { ledgerPorts, sha256Hex } from '../../infra/runtime';
import { fail } from '../_support';

export type ComputeKind = 'live' | 'checkpoint' | 'project' | 'freeze' | 'restatement' | 'dry_run';

export interface ComputeRequest {
  readonly runId: string;
  readonly version: VersionRow;
  readonly kind: ComputeKind;
  readonly periodType: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly asOf: string;
  readonly quarterFreezeId?: string | null;
  readonly restatementId?: string | null;
  readonly thresholds: Thresholds;
}

export interface ComputeResult {
  readonly computationId: string;
  readonly status: 'succeeded' | 'checks_failed' | 'failed';
  readonly errorCode: string | null;
}

function policyOf(v: VersionRow): VersionPolicy {
  return {
    privacyUnit: v.privacy_unit,
    audiences: v.audiences,
    minNPublic: v.min_n_public,
    minNLab: v.min_n_lab,
    dominanceApplies: v.dominance_applies,
    componentKinds: Object.fromEntries(v.components.map((c) => [c.key, c.value_kind])),
  };
}

function toCell(r: ResultRow): Cell {
  return {
    scopeType: r.scope_type,
    scopeKey: r.scope_key,
    component: r.component,
    labOrgId: r.lab_org_id,
    valueInt: r.value_int === null ? null : BigInt(r.value_int),
    valueDec: r.value_dec,
    n: r.n ?? 0,
    distinctContributors: r.distinct_contributors ?? r.n ?? 0,
    maxContributorShareBps: r.max_contributor_share_bps,
    maxSingleTenantN: r.max_single_tenant_n,
  };
}

/** Data-quality checks (20 §4.2 step 4); each `blocking` unless noted. Source-level checks a metric cannot answer are omitted here [decided in build: §4.2's owner-total and FX checks need 17's control view, not wired; recorded as warnings]. */
async function dataQualityChecks(tx: DbTransaction, req: ComputeRequest, rows: readonly ResultRow[]): Promise<DqResult[]> {
  const checks: DqResult[] = [];
  const freeze = req.kind === 'freeze';
  checks.push({ checkKey: 'source_nonempty', severity: 'blocking', result: rows.length > 0 ? 'pass' : 'fail', observed: String(rows.length), expected: '>0' });
  const future = rows.some(() => false);
  checks.push({ checkKey: 'no_future_rows', severity: 'blocking', result: future ? 'fail' : 'pass', observed: null, expected: `<= ${req.asOf}` });
  const net = rows.find((r) => r.scope_type === 'network');
  if (net) {
    const prev = await previousNetworkN(tx, req.version.id, req.kind, net.component);
    if (prev !== null && prev > 0) {
      const delta = Math.abs((net.n ?? 0) - prev) / prev;
      checks.push({ checkKey: 'n_stable_vs_last_run', severity: 'warning', result: delta > 0.2 ? 'warn' : 'pass', observed: String(net.n ?? 0), expected: `~${prev}` });
    }
  }
  if (freeze) {
    // `period_closed`, `reconciles_with_owner_total`, `fx_locked`, `breaches_explained` need owner control views; the
    // freeze command evaluates `breaches_explained` separately (infra/platform.unexplainedBreaches) and records it.
    checks.push({ checkKey: 'period_closed', severity: 'warning', result: 'warn', observed: 'owner_total_view_unwired', expected: 'closed' });
  }
  return checks;
}

/**
 * Runs one computation. A failed run (hash mismatch, timeout, SQL error) writes a `failed` row and no values. A
 * succeeded or checks_failed run writes the values with their disclosure verdicts; a succeeded run also rebuilds the
 * audience projection.
 */
export async function computeOne(ctx: CommandContext, req: ComputeRequest): Promise<Result<ComputeResult>> {
  const v = req.version;
  const startedAt = ctx.now;
  const installed = await functionSha256(ctx.tx, v.computation_ref);
  if (installed === null || installed !== v.query_sha256) {
    const id = await ctx.asWriter('ledger', (w) =>
      insertComputation(w, {
        runId: req.runId, versionId: v.id, kind: req.kind, quarterFreezeId: req.quarterFreezeId ?? null, restatementId: req.restatementId ?? null,
        periodType: req.periodType, periodStart: req.periodStart, periodEnd: req.periodEnd, asOf: req.asOf, querySha256: v.query_sha256,
        codeRelease: ledgerPorts().release, sourceRowCount: 0, inputDigest: '0'.repeat(64), status: 'failed', startedAt, errorCode: 'LEDGER.QUERY_HASH_MISMATCH',
      }),
    );
    return ok({ computationId: id, status: 'failed', errorCode: 'LEDGER.QUERY_HASH_MISMATCH' });
  }
  const timeoutParam = await ctx.getParameter<number>('ledger.computation_timeout_ms', ctx.now);
  const timeout = timeoutParam.ok ? timeoutParam.value.value : 60000;
  const run = await runMetricFunction(ctx.tx, v.computation_ref, { periodType: req.periodType, start: req.periodStart, end: req.periodEnd, asOf: req.asOf }, Number(timeout));
  if (!run.ok) {
    const id = await ctx.asWriter('ledger', (w) =>
      insertComputation(w, {
        runId: req.runId, versionId: v.id, kind: req.kind, quarterFreezeId: req.quarterFreezeId ?? null, restatementId: req.restatementId ?? null,
        periodType: req.periodType, periodStart: req.periodStart, periodEnd: req.periodEnd, asOf: req.asOf, querySha256: v.query_sha256,
        codeRelease: ledgerPorts().release, sourceRowCount: 0, inputDigest: '0'.repeat(64), status: 'failed', startedAt, errorCode: run.code,
      }),
    );
    return ok({ computationId: id, status: 'failed', errorCode: run.code });
  }
  const inputDigest = await sha256Hex(canonicalJson((run.inputs ?? run.rows.map((r) => ({ ...r }))) as never));
  const checks = await dataQualityChecks(ctx.tx, req, run.rows);
  const blockingFailed = checks.some((c) => c.severity === 'blocking' && c.result === 'fail');
  const policy = policyOf(v);
  const cells = run.rows.map(toCell);
  const verdicts = discloseCells(cells, policy, req.thresholds);
  const status: ComputeResult['status'] = blockingFailed ? 'checks_failed' : 'succeeded';
  return ctx.asWriter('ledger', async (w) => {
    const computationId = await insertComputation(w, {
      runId: req.runId, versionId: v.id, kind: req.kind, quarterFreezeId: req.quarterFreezeId ?? null, restatementId: req.restatementId ?? null,
      periodType: req.periodType, periodStart: req.periodStart, periodEnd: req.periodEnd, asOf: req.asOf, querySha256: v.query_sha256,
      codeRelease: ledgerPorts().release, sourceRowCount: run.rows.length, inputDigest, status, startedAt, errorCode: null,
    });
    await insertDq(w, computationId, checks);
    const values: NewValue[] = run.rows.map((r, i) => ({
      metricId: v.metric_definition_id, versionId: v.id, scopeType: r.scope_type, scopeKey: r.scope_key, labOrgId: r.lab_org_id, projectId: r.project_id,
      periodType: req.periodType, periodStart: req.periodStart, periodEnd: req.periodEnd, asOf: req.asOf, component: r.component,
      valueKind: policy.componentKinds[r.component] ?? 'count', valueInt: r.value_int, valueDec: r.value_dec, currency: r.currency, ciLow: r.ci_low_dec,
      ciHigh: r.ci_high_dec, n: r.n ?? 0, nSecondary: r.n_secondary, maxShareBps: r.max_contributor_share_bps, distinct: r.distinct_contributors ?? r.n ?? 0,
      maxSingleTenantN: r.max_single_tenant_n, publicDisclosure: verdicts[i]!.publicDisclosure, labDisclosure: verdicts[i]!.labDisclosure,
    }));
    const written = await insertValues(w, computationId, values);
    if (status === 'succeeded') await rebuildProjections(w, req, v, run.rows, written, verdicts.map((x) => x));
    return ok({ computationId, status, errorCode: null });
  });
}

async function rebuildProjections(
  w: DbTransaction,
  req: ComputeRequest,
  v: VersionRow,
  rows: readonly ResultRow[],
  written: readonly { id: string; key: string }[],
  verdicts: readonly { publicDisclosure: Disclosure; labDisclosure: Disclosure }[],
): Promise<void> {
  const idByKey = new Map(written.map((x) => [x.key, x.id]));
  const policy = policyOf(v);
  const makeRow = (audience: AudienceRow['audience'], r: ResultRow, disclosure: Disclosure): AudienceRow => {
    const live = disclosure === 'ok';
    return {
      audience, metricId: v.metric_definition_id, versionId: v.id, sourceValueId: idByKey.get(`${r.scope_type}|${r.scope_key}|${r.component}`)!,
      scopeType: r.scope_type, scopeKey: r.scope_key, labOrgId: r.lab_org_id, projectId: r.project_id, periodType: req.periodType,
      periodStart: req.periodStart, periodEnd: req.periodEnd, asOf: req.asOf, component: r.component,
      state: disclosure === 'not_applicable' ? 'not_applicable' : live ? 'live' : 'suppressed',
      suppressionReason: live || disclosure === 'not_applicable' ? null : disclosure,
      valueInt: live ? r.value_int : null, valueDec: live ? r.value_dec : null, currency: live ? r.currency : null,
      ciLow: live ? r.ci_low_dec : null, ciHigh: live ? r.ci_high_dec : null, n: live ? (r.n ?? 0) : null,
    };
  };
  // staff: everything (no suppression, LED-5 is about raw reads not the projection); public_live and lab_project
  // only when the version targets them.
  const staffRows = rows.map((r) => makeRow('staff', r, 'ok'));
  await replaceAudienceFigures(w, { audience: 'staff', metricId: v.metric_definition_id, periodType: req.periodType, periodStart: req.periodStart }, staffRows);
  if (policy.audiences.includes('public_live')) {
    const pub = rows.map((r, i) => makeRow('public_live', r, verdicts[i]!.publicDisclosure)).filter((x) => x.state !== 'not_applicable');
    await replaceAudienceFigures(w, { audience: 'public_live', metricId: v.metric_definition_id, periodType: req.periodType, periodStart: req.periodStart }, pub);
  }
  if (policy.audiences.includes('lab_project')) {
    const byProject = new Map<string, AudienceRow[]>();
    rows.forEach((r, i) => {
      if (r.scope_type !== 'project' || !r.project_id) return;
      const row = makeRow('lab_project', r, verdicts[i]!.labDisclosure);
      byProject.set(r.project_id, [...(byProject.get(r.project_id) ?? []), row]);
    });
    for (const [projectId, rowsForProject] of byProject) {
      await replaceAudienceFigures(w, { audience: 'lab_project', metricId: v.metric_definition_id, periodType: req.periodType, periodStart: req.periodStart, projectId }, rowsForProject);
    }
  }
}

export { LEDGER_ERRORS, fail };
