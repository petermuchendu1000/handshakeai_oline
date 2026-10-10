/**
 * Runs a sample of declared jobs exactly as `app/api/jobs/[...job]/route.ts` runs them on its single-command path:
 * the real `jobs` Map from composition.ts, a real systemActor, a real `commandEnvironment`, real `executeCommand`
 * inside a real `transaction`. The route's token preamble is exercised separately (auth.mts). No dev server.
 */
import { transaction, withActor } from '@pantheons/db';
import { executeCommand, systemActor } from '@pantheons/kernel';
import { commandEnvironment, jobs } from '/home/user/handshakeai_oline/apps/web/src/server/composition.ts';
import { getDb } from '/home/user/handshakeai_oline/apps/web/src/server/db.ts';

const SAMPLE = process.argv.slice(2);
console.log(`jobs map size: ${jobs.size}`);

const out: Record<string, unknown>[] = [];
for (const jobName of SAMPLE) {
  const declaration = jobs.get(jobName);
  if (!declaration) { out.push({ jobName, outcome: 'NOT_IN_MAP (route answers PLATFORM.NOT_FOUND)' }); continue; }
  const actor = systemActor(jobName as `${string}.${string}` as never, crypto.randomUUID());
  // The run row the route requires; inserted directly because platform.schedules is empty so nothing can mint one.
  const runId = await withActor(getDb(), actor, async (tx) => {
    const rows = await (await import('@pantheons/db')).sqlOf(tx)<{ id: string }[]>`
      insert into platform.job_runs (job_name, trigger_kind, idempotency_key, status, started_at, correlation_id)
      values (${jobName}, 'manual', ${'verify:' + crypto.randomUUID()}, 'running', now(), ${actor.correlationId}::uuid)
      returning id`;
    return rows[0]!.id;
  }).catch((e: Error) => ({ error: e.message }) as never);
  const started = Date.now();
  try {
    const result = await transaction(getDb(), actor, (tx) =>
      executeCommand(declaration.command, commandEnvironment(tx, actor), declaration.input({ runId: String(runId), payload: {} })),
    );
    out.push({ jobName, critical: declaration.isCommitmentCritical, ms: Date.now() - started,
      outcome: result.ok ? 'ran' : 'FAILED', error: result.ok ? null : result.error.code,
      output: result.ok ? JSON.stringify(result.value).slice(0, 160) : null });
  } catch (e) {
    out.push({ jobName, critical: declaration.isCommitmentCritical, ms: Date.now() - started, outcome: 'THREW', error: (e as Error).message.split('\n')[0].slice(0, 200) });
  }
}
console.log(JSON.stringify(out, null, 1));
process.exit(0);
