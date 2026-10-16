/**
 * Job runs (26 §2.2 job_runs, §4.4 steps 3–4). The dispatcher (jobs Worker) claims a run row per slot; the
 * `/api/jobs/<job>` handler accepts a token only for a run that exists and is still `running` (30 §6.2 "run ID
 * must exist in job_runs"), then finishes it. Reads run as app_system; the finish runs as writer_platform.
 */
import { sqlOf } from '@pantheons/db';
import { instantFromEpochMs, type DbTransaction, type Instant } from '@pantheons/kernel';

export interface JobRun {
  readonly id: string;
  readonly jobName: string;
  readonly status: 'running' | 'succeeded' | 'failed' | 'skipped' | 'timed_out';
  readonly startedAt: Instant;
  readonly correlationId: string;
}

export async function loadJobRun(tx: DbTransaction, runId: string): Promise<JobRun | null> {
  const rows = await sqlOf(tx)<{ id: string; job_name: string; status: JobRun['status']; started_at: Date; correlation_id: string }[]>`
    select id, job_name, status, started_at, correlation_id from platform.job_runs where id = ${runId}`;
  const row = rows[0];
  return row ? { id: row.id, jobName: row.job_name, status: row.status, startedAt: instantFromEpochMs(row.started_at.getTime()), correlationId: row.correlation_id } : null;
}

/** Called inside `tx.asWriter('platform', …)` by Platform's own job-run command. */
export async function finishJobRun(
  writer: DbTransaction,
  input: { runId: string; status: 'succeeded' | 'failed'; outputSummary: Record<string, unknown>; errorCode?: string | null; errorRef?: string | null },
): Promise<void> {
  const sql = sqlOf(writer);
  await sql`
    update platform.job_runs
       set status = ${input.status}, finished_at = now(),
           duration_ms = greatest(0, (extract(epoch from now() - started_at) * 1000)::int),
           output_summary = ${sql.json(input.outputSummary as never)},
           error_code = ${input.errorCode ?? null}, error_ref = ${input.errorRef ?? null}
     where id = ${input.runId} and status = 'running'`;
}

/**
 * A run row for a caller that cannot have claimed one (26 §4.4 steps 3–4, §7's CI-token rows; 35 R-090, 30 §4.6
 * item 3). The dispatcher claims a slot before it calls `/api/jobs/<job>`, but the CI and backup tokens come from
 * a GitHub Actions workflow that reaches only that endpoint: it has no way to insert a row, and the `x-run-id` it
 * sends is its own `GITHUB_RUN_ID`, not a `platform.job_runs` id. So the door opens the row itself, keyed on the
 * caller's run id (`<issuer>:<run id>`), and `FinishJobRun` closes it like any other run.
 *
 * PLT-6 still holds, through the two indexes 26 §2.2 declares rather than through anything new here:
 * `attempt` is one past the highest attempt for that key, so a CI step retried after a failure runs again, and
 * `uq_job_runs__job_name__idempotency_key__succeeded` means one SUCCESSFUL run per caller run id — which is why
 * this refuses up front (`null`) when that key already succeeded, instead of letting the insert pass and the
 * finish collide after the work was done.
 *
 * `trigger_kind` is `manual`: 26 §2.2's check constraint admits `cron`, `event`, `manual`, `workflow_step` and
 * `after_commit`, and has no value for a CI-token call. `manual` is the honest one of those — a production deploy
 * is dispatched by the founder (ADR-0032) — and the `ci:`/`backup:` prefix on the idempotency key is what tells
 * these runs apart in A-29 until 26 §2.2 gains a kind of its own.
 */
export async function claimCallerJobRun(
  writer: DbTransaction,
  input: { jobName: string; idempotencyKey: string; correlationId: string },
): Promise<string | null> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    with existing as (
      select attempt, status from platform.job_runs
       where job_name = ${input.jobName} and idempotency_key = ${input.idempotencyKey}
    )
    insert into platform.job_runs (job_name, trigger_kind, idempotency_key, attempt, status, started_at, correlation_id)
    select ${input.jobName}::text, 'manual', ${input.idempotencyKey}::text, coalesce(max(attempt), 0) + 1, 'running', now(), ${input.correlationId}::uuid
      from existing
     having coalesce(bool_or(status = 'succeeded'), false) = false
    returning id`;
  return rows[0]?.id ?? null;
}

/** Inserts a `running` row; used by the dispatcher and by tests and `pnpm ops:job` for manual runs (26 §4.4 step 6). */
export async function startJobRun(
  writer: DbTransaction,
  input: { jobName: string; triggerKind: 'cron' | 'event' | 'manual' | 'workflow_step' | 'after_commit'; idempotencyKey: string; correlationId: string },
): Promise<string> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into platform.job_runs (job_name, trigger_kind, idempotency_key, status, started_at, correlation_id)
    values (${input.jobName}, ${input.triggerKind}, ${input.idempotencyKey}, 'running', now(), ${input.correlationId})
    returning id`;
  const id = rows[0]?.id;
  if (!id) throw new Error('job_runs insert returned no id');
  return id;
}
