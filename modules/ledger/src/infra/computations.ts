/**
 * SQL for computations (20 §4.2): running an installed metric function as app_system inside a SAVEPOINT (a timeout or
 * SQL error never aborts the job's transaction), its `_inputs` companion for the input digest, and the append-only
 * writes (computation, values, data-quality results) plus the audience projection rebuild.
 */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, sql, str } from './sql';

export interface ResultRow {
  scope_type: string;
  scope_key: string;
  lab_org_id: string | null;
  project_id: string | null;
  component: string;
  value_int: string | null;
  value_dec: string | null;
  currency: string | null;
  ci_low_dec: string | null;
  ci_high_dec: string | null;
  n: number | null;
  n_secondary: number | null;
  max_contributor_share_bps: number | null;
  distinct_contributors: number | null;
  max_single_tenant_n: number | null;
}

export type RunOutcome =
  | { ok: true; rows: ResultRow[]; inputs: { unit_id: string; measures: unknown }[] | null }
  | { ok: false; code: 'LEDGER.COMPUTATION_TIMEOUT' | 'LEDGER.COMPUTATION_FAILED'; detail: string };

const REF = /^ledger\.fn_[a-z0-9_]+_v[0-9]+$/;

/**
 * Calls `ref(period_type, start, end, as_of)` and its `_inputs` companion with a statement timeout. `ref` is checked
 * against the registry pattern before it is interpolated (it is an identifier, never a parameter).
 */
export async function runMetricFunction(tx: DbTransaction, ref: string, p: { periodType: string; start: string; end: string; asOf: string }, timeoutMs: number): Promise<RunOutcome> {
  if (!REF.test(ref)) return { ok: false, code: 'LEDGER.COMPUTATION_FAILED', detail: 'invalid_ref' };
  const s = sql(tx);
  const prev = await s<{ v: string }[]>`select current_setting('statement_timeout') as v`;
  try {
    return await s.savepoint(async (sp) => {
      await sp`select set_config('statement_timeout', ${String(timeoutMs)}, true)`;
      const rows = (await sp.unsafe(
        `select scope_type, scope_key, lab_org_id, project_id, component, value_int::text as value_int, value_dec::text as value_dec, currency,
                ci_low_dec::text as ci_low_dec, ci_high_dec::text as ci_high_dec, n, n_secondary, max_contributor_share_bps, distinct_contributors,
                max_single_tenant_n
           from ${ref}($1, $2::date, $3::date, $4::timestamptz)`,
        [p.periodType, p.start, p.end, p.asOf],
      )) as unknown as ResultRow[];
      const exists = await sp<{ ok: boolean }[]>`select to_regprocedure(${`${ref}_inputs(text,date,date,timestamp with time zone)`}) is not null as ok`;
      const inputs = exists[0]?.ok
        ? ((await sp.unsafe(`select unit_id::text as unit_id, measures from ${ref}_inputs($1, $2::date, $3::date, $4::timestamptz)`, [p.periodType, p.start, p.end, p.asOf])) as unknown as {
            unit_id: string;
            measures: unknown;
          }[])
        : null;
      return { ok: true as const, rows: rows.map((r) => ({ ...r, currency: r.currency ? r.currency.trim() : null })), inputs };
    });
  } catch (error) {
    const e = error as { code?: string; message?: string };
    return { ok: false, code: e.code === '57014' ? 'LEDGER.COMPUTATION_TIMEOUT' : 'LEDGER.COMPUTATION_FAILED', detail: String(e.code ?? 'error') };
  } finally {
    await s`select set_config('statement_timeout', ${prev[0]?.v ?? '120s'}, true)`;
  }
}

/** A count from a reporting view inside a savepoint; null when the view is missing or the read fails. */
export async function safeCount(tx: DbTransaction, text: string, params: unknown[]): Promise<number | null> {
  try {
    return await sql(tx).savepoint(async (sp) => {
      const rows = (await sp.unsafe(text, params as never[])) as unknown as { n: number }[];
      return Number(rows[0]?.n ?? 0);
    });
  } catch {
    return null;
  }
}

export interface NewComputation {
  runId: string;
  versionId: string;
  kind: 'live' | 'checkpoint' | 'project' | 'freeze' | 'restatement' | 'dry_run';
  quarterFreezeId: string | null;
  restatementId: string | null;
  periodType: string;
  periodStart: string;
  periodEnd: string;
  asOf: string;
  querySha256: string;
  codeRelease: string;
  sourceRowCount: number;
  inputDigest: string;
  status: 'succeeded' | 'checks_failed' | 'failed';
  startedAt: string;
  errorCode: string | null;
}

export async function insertComputation(w: DbTransaction, c: NewComputation): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`
    insert into ledger.metric_computations (run_id, definition_version_id, kind, quarter_freeze_id, restatement_id, period_type, period_start,
      period_end, as_of, query_sha256, code_release, source_row_count, input_digest_sha256, status, started_at, finished_at, error_code)
    values (${c.runId}, ${c.versionId}, ${c.kind}, ${c.quarterFreezeId}, ${c.restatementId}, ${c.periodType}, ${c.periodStart}::date,
      ${c.periodEnd}::date, ${c.asOf}::timestamptz, ${c.querySha256}, ${c.codeRelease}, ${c.sourceRowCount}, ${c.inputDigest}, ${c.status},
      ${c.startedAt}::timestamptz, greatest(now(), ${c.startedAt}::timestamptz), ${c.errorCode})
    returning id`;
  return rows[0]!.id;
}

export interface NewValue {
  metricId: string;
  versionId: string;
  scopeType: string;
  scopeKey: string;
  labOrgId: string | null;
  projectId: string | null;
  periodType: string;
  periodStart: string;
  periodEnd: string;
  asOf: string;
  component: string;
  valueKind: string;
  valueInt: string | null;
  valueDec: string | null;
  currency: string | null;
  ciLow: string | null;
  ciHigh: string | null;
  n: number;
  nSecondary: number | null;
  maxShareBps: number | null;
  distinct: number;
  maxSingleTenantN: number | null;
  publicDisclosure: string;
  labDisclosure: string;
}

export async function insertValues(w: DbTransaction, computationId: string, values: readonly NewValue[]): Promise<{ id: string; key: string }[]> {
  const out: { id: string; key: string }[] = [];
  for (const v of values) {
    const rows = await sql(w)<{ id: string }[]>`
      insert into ledger.metric_values (computation_id, metric_definition_id, definition_version_id, scope_type, scope_key, lab_org_id, project_id,
        period_type, period_start, period_end, as_of, component, value_kind, value_int, value_dec, currency, ci_low_dec, ci_high_dec, n, n_secondary,
        max_contributor_share_bps, distinct_contributors, max_single_tenant_n, public_disclosure, lab_disclosure)
      values (${computationId}, ${v.metricId}, ${v.versionId}, ${v.scopeType}, ${v.scopeKey}, ${v.labOrgId}, ${v.projectId}, ${v.periodType},
        ${v.periodStart}::date, ${v.periodEnd}::date, ${v.asOf}::timestamptz, ${v.component}, ${v.valueKind}, ${v.valueInt}::bigint, ${v.valueDec}::numeric,
        ${v.currency}, ${v.ciLow}::numeric, ${v.ciHigh}::numeric, ${v.n}, ${v.nSecondary}, ${v.maxShareBps}, ${v.distinct}, ${v.maxSingleTenantN},
        ${v.publicDisclosure}, ${v.labDisclosure})
      returning id`;
    out.push({ id: rows[0]!.id, key: `${v.scopeType}|${v.scopeKey}|${v.component}` });
  }
  return out;
}

export interface DqResult {
  checkKey: string;
  severity: 'blocking' | 'warning';
  result: 'pass' | 'warn' | 'fail';
  observed: string | null;
  expected: string | null;
}

export async function insertDq(w: DbTransaction, computationId: string, checks: readonly DqResult[]): Promise<void> {
  for (const c of checks) {
    await sql(w)`insert into ledger.data_quality_results (computation_id, check_key, severity, result, observed, expected)
                 values (${computationId}, ${c.checkKey}, ${c.severity}, ${c.result}, ${c.observed}, ${c.expected})
                 on conflict (computation_id, check_key) do nothing`;
  }
}

export interface ValueRow {
  id: string;
  computation_id: string;
  metric_definition_id: string;
  definition_version_id: string;
  scope_type: string;
  scope_key: string;
  lab_org_id: string | null;
  project_id: string | null;
  period_type: string;
  period_start: string;
  period_end: string;
  as_of: string;
  component: string;
  value_kind: string;
  value_int: string | null;
  value_dec: string | null;
  currency: string | null;
  ci_low_dec: string | null;
  ci_high_dec: string | null;
  n: number;
  n_secondary: number | null;
  max_contributor_share_bps: number | null;
  distinct_contributors: number;
  max_single_tenant_n: number | null;
  public_disclosure: string;
  lab_disclosure: string;
}

const VALUE_COLS = `v.id, v.computation_id, v.metric_definition_id, v.definition_version_id, v.scope_type, v.scope_key, v.lab_org_id, v.project_id,
  v.period_type, v.period_start::text as period_start, v.period_end::text as period_end, v.as_of, v.component, v.value_kind,
  v.value_int::text as value_int, v.value_dec::text as value_dec, v.currency, v.ci_low_dec::text as ci_low_dec, v.ci_high_dec::text as ci_high_dec,
  v.n, v.n_secondary, v.max_contributor_share_bps, v.distinct_contributors, v.max_single_tenant_n, v.public_disclosure, v.lab_disclosure`;

function value(r: unknown): ValueRow {
  const row = r as ValueRow;
  return { ...row, as_of: iso(row.as_of)!, currency: row.currency ? row.currency.trim() : null };
}

export async function listValuesOfComputation(tx: DbTransaction, computationId: string): Promise<ValueRow[]> {
  const rows = await sql(tx).unsafe(`select ${VALUE_COLS} from ledger.metric_values v where v.computation_id = $1 order by v.scope_type, v.scope_key, v.component`, [computationId]);
  return rows.map(value);
}

export async function listValuesOfComputations(tx: DbTransaction, computationIds: readonly string[]): Promise<ValueRow[]> {
  if (computationIds.length === 0) return [];
  const rows = await sql(tx).unsafe(`select ${VALUE_COLS} from ledger.metric_values v where v.computation_id = any ($1::uuid[])`, [computationIds as never]);
  return rows.map(value);
}

/** Staff read: the latest succeeded (or checks_failed) value of a cell (20 §4.7 staff branch). */
export async function latestStaffValue(
  tx: DbTransaction,
  q: { metricId: string; scopeType: string; scopeKey: string; component: string; periodType: string | null; kinds: readonly string[] },
): Promise<(ValueRow & { computation_status: string; computation_kind: string }) | null> {
  const rows = await sql(tx).unsafe(
    `select ${VALUE_COLS}, c.status as computation_status, c.kind as computation_kind
       from ledger.metric_values v join ledger.metric_computations c on c.id = v.computation_id
      where v.metric_definition_id = $1 and v.scope_type = $2 and v.scope_key = $3 and v.component = $4
        and ($5::text is null or v.period_type = $5) and c.kind = any ($6::text[])
      order by v.period_end desc, v.as_of desc limit 1`,
    [q.metricId, q.scopeType, q.scopeKey, q.component, q.periodType, q.kinds as never],
  );
  const r = rows[0] as unknown as (ValueRow & { computation_status: string; computation_kind: string }) | undefined;
  return r ? { ...value(r), computation_status: r.computation_status, computation_kind: r.computation_kind } : null;
}

export interface ComputationRow {
  id: string;
  run_id: string;
  definition_version_id: string;
  kind: string;
  quarter_freeze_id: string | null;
  restatement_id: string | null;
  period_type: string;
  period_start: string;
  period_end: string;
  as_of: string;
  query_sha256: string;
  input_digest_sha256: string;
  source_row_count: string;
  status: 'succeeded' | 'checks_failed' | 'failed';
  error_code: string | null;
  finished_at: string;
}

const COMP_COLS = `id, run_id, definition_version_id, kind, quarter_freeze_id, restatement_id, period_type, period_start::text as period_start,
  period_end::text as period_end, as_of, query_sha256, input_digest_sha256, source_row_count::text as source_row_count, status, error_code, finished_at`;

function comp(r: unknown): ComputationRow {
  const row = r as ComputationRow;
  return { ...row, as_of: iso(row.as_of)!, finished_at: iso(row.finished_at)! };
}

export async function findComputation(tx: DbTransaction, id: string): Promise<ComputationRow | null> {
  const rows = await sql(tx).unsafe(`select ${COMP_COLS} from ledger.metric_computations where id = $1`, [id]);
  return rows[0] ? comp(rows[0]) : null;
}

export async function listComputations(tx: DbTransaction, f: { versionId?: string; quarterFreezeId?: string; runId?: string; restatementId?: string; kinds?: readonly string[]; limit?: number }): Promise<ComputationRow[]> {
  const rows = await sql(tx).unsafe(
    `select ${COMP_COLS} from ledger.metric_computations
      where ($1::uuid is null or definition_version_id = $1) and ($2::uuid is null or quarter_freeze_id = $2) and ($3::uuid is null or run_id = $3)
        and ($4::uuid is null or restatement_id = $4) and ($5::text[] is null or kind = any ($5::text[]))
      order by finished_at desc limit $6`,
    [f.versionId ?? null, f.quarterFreezeId ?? null, f.runId ?? null, f.restatementId ?? null, (f.kinds ?? null) as never, f.limit ?? 500],
  );
  return rows.map(comp);
}

/** The previous computation of a version and kind (for `n_stable_vs_last_run`). */
export async function previousNetworkN(tx: DbTransaction, versionId: string, kind: string, component: string): Promise<number | null> {
  const rows = await sql(tx)<{ n: number }[]>`
    select v.n from ledger.metric_values v join ledger.metric_computations c on c.id = v.computation_id
     where c.definition_version_id = ${versionId} and c.kind = ${kind} and v.scope_type = 'network' and v.component = ${component}
     order by c.finished_at desc limit 1`;
  return rows[0]?.n ?? null;
}

export async function listDq(tx: DbTransaction, computationIds: readonly string[]): Promise<(DqResult & { computationId: string })[]> {
  if (computationIds.length === 0) return [];
  const rows = await sql(tx)<{ computation_id: string; check_key: string; severity: DqResult['severity']; result: DqResult['result']; observed: string | null; expected: string | null }[]>`
    select computation_id, check_key, severity, result, observed, expected from ledger.data_quality_results
     where computation_id = any (${computationIds as string[]}::uuid[]) order by computation_id, check_key`;
  return rows.map((r) => ({ computationId: r.computation_id, checkKey: r.check_key, severity: r.severity, result: r.result, observed: r.observed, expected: r.expected }));
}

export interface AudienceRow {
  audience: 'public_live' | 'lab_project' | 'staff';
  metricId: string;
  versionId: string;
  sourceValueId: string;
  scopeType: string;
  scopeKey: string;
  labOrgId: string | null;
  projectId: string | null;
  periodType: string;
  periodStart: string;
  periodEnd: string;
  asOf: string;
  component: string;
  state: 'live' | 'suppressed' | 'not_applicable';
  suppressionReason: string | null;
  valueInt: string | null;
  valueDec: string | null;
  currency: string | null;
  ciLow: string | null;
  ciHigh: string | null;
  n: number | null;
}

/**
 * Replaces the projection cells of (audience, metric, period type, period start) atomically (20 §4.2 step 7; the
 * table is a projection, so delete + insert inside one transaction is allowed).
 */
export async function replaceAudienceFigures(w: DbTransaction, key: { audience: string; metricId: string; periodType: string; periodStart: string; projectId?: string | null }, rows: readonly AudienceRow[]): Promise<void> {
  await sql(w)`delete from ledger.audience_figures
                where audience = ${key.audience} and metric_definition_id = ${key.metricId} and period_type = ${key.periodType}
                  and period_start = ${key.periodStart}::date and (${key.projectId ?? null}::uuid is null or project_id = ${key.projectId ?? null}::uuid)`;
  for (const r of rows) {
    await sql(w)`insert into ledger.audience_figures (audience, metric_definition_id, definition_version_id, source_metric_value_id, scope_type, scope_key,
        lab_org_id, project_id, period_type, period_start, period_end, as_of, component, state, suppression_reason, value_int, value_dec, currency,
        ci_low_dec, ci_high_dec, n)
      values (${r.audience}, ${r.metricId}, ${r.versionId}, ${r.sourceValueId}, ${r.scopeType}, ${r.scopeKey}, ${r.labOrgId}, ${r.projectId}, ${r.periodType},
        ${r.periodStart}::date, ${r.periodEnd}::date, ${r.asOf}::timestamptz, ${r.component}, ${r.state}, ${r.suppressionReason}, ${r.valueInt}::bigint,
        ${r.valueDec}::numeric, ${r.currency}, ${r.ciLow}::numeric, ${r.ciHigh}::numeric, ${r.n})`;
  }
}

export interface AudienceFigureRow {
  audience: string;
  metric_definition_id: string;
  definition_version_id: string;
  scope_type: string;
  scope_key: string;
  lab_org_id: string | null;
  project_id: string | null;
  period_type: string;
  period_start: string;
  period_end: string;
  as_of: string;
  component: string;
  state: 'live' | 'suppressed' | 'not_applicable';
  suppression_reason: string | null;
  value_int: string | null;
  value_dec: string | null;
  currency: string | null;
  ci_low_dec: string | null;
  ci_high_dec: string | null;
  n: number | null;
  display_mode: 'value' | 'band';
  band_label: string | null;
}

export async function listAudienceFigures(
  tx: DbTransaction,
  q: { audience: string; metricId?: string; scopeType?: string; scopeKey?: string; component?: string; periodType?: string | null; projectId?: string | null },
): Promise<AudienceFigureRow[]> {
  const rows = await sql(tx).unsafe(
    `select audience, metric_definition_id, definition_version_id, scope_type, scope_key, lab_org_id, project_id, period_type,
            period_start::text as period_start, period_end::text as period_end, as_of, component, state, suppression_reason,
            value_int::text as value_int, value_dec::text as value_dec, currency, ci_low_dec::text as ci_low_dec, ci_high_dec::text as ci_high_dec,
            n, display_mode, band_label
       from ledger.audience_figures
      where audience = $1 and ($2::uuid is null or metric_definition_id = $2) and ($3::text is null or scope_type = $3)
        and ($4::text is null or scope_key = $4) and ($5::text is null or component = $5) and ($6::text is null or period_type = $6)
        and ($7::uuid is null or project_id = $7)
      order by period_end desc, as_of desc`,
    [q.audience, q.metricId ?? null, q.scopeType ?? null, q.scopeKey ?? null, q.component ?? null, q.periodType ?? null, q.projectId ?? null],
  );
  return rows.map((r) => {
    const row = r as unknown as AudienceFigureRow;
    return { ...row, as_of: iso(row.as_of)!, currency: row.currency ? row.currency.trim() : null };
  });
}

export { str };
