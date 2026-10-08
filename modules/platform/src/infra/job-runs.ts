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
