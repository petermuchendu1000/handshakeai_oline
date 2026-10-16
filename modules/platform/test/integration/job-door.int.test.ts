/**
 * The two halves of the CI-token door (26 §4.4 step 4 and item 11, §7; ADR-0041), against Postgres:
 * `claimCallerJobRun` (the run row a GitHub Actions caller cannot open for itself) and `platform.DeployGuard`
 * (the read `deploy-production.yml` gates on, 33 §5.4).
 *
 * The guard test is also the fail-closed proof with a real database behind it: 26's own harness registers 26's
 * queries only, so 17's `pay.ListPayRuns` and 20's `ledger.GetFreezePanel` answer `queryNotRegistered` here —
 * exactly what a release that dropped a module's registration would do in production. The guard must then report
 * those windows `unavailable` AND blocking, never an empty `windows[]`.
 */
import { afterAll, expect, test } from 'vitest';
import { DeployGuard } from '@pantheons/contracts/platform';
import { dbActors, withRollback, closeDb } from './harness';
import { claimCallerJobRun } from '../../src/infra/job-runs';

afterAll(closeDb);

const CI_JOB = 'ops.record_enforcement_tests';
const guardActor = dbActors.system('platform.deploy_guard');

test('platform.ci_caller_opens_its_own_job_run: one row per attempt, one success per caller run id (PLT-6)', async () => {
  await withRollback(async (h) => {
    const key = `ci:int-${crypto.randomUUID()}`;
    const actor = dbActors.system(CI_JOB);
    const env = await h.environment(actor);
    const claim = (): Promise<string | null> =>
      env.tx.asWriter('platform', (writer) => claimCallerJobRun(writer, { jobName: CI_JOB, idempotencyKey: key, correlationId: crypto.randomUUID() }));

    const first = await claim();
    expect(first).not.toBeNull();
    // A retried CI step after a failure must run again, as attempt 2 — not collide on the unique index.
    const second = await claim();
    expect(second).not.toBeNull();
    const rows = await h.sql<{ attempt: number; status: string; trigger_kind: string }>(
      'app_system',
      'select attempt, status, trigger_kind from platform.job_runs where job_name = $1 and idempotency_key = $2 order by attempt',
      [CI_JOB, key],
    );
    expect(rows.map((r) => Number(r.attempt))).toEqual([1, 2]);
    expect(rows.every((r) => r.status === 'running' && r.trigger_kind === 'manual')).toBe(true);

    // Once one attempt has succeeded, the same caller run id is refused rather than recorded twice.
    await h.sql('writer_platform', "update platform.job_runs set status = 'succeeded', finished_at = now() where id = $1", [first]);
    expect(await claim()).toBeNull();
  });
});

test('platform.deploy_guard_fails_closed_when_an_owner_query_is_unregistered (33 §5.4)', async () => {
  await withRollback(async (h) => {
    const result = await h.query(DeployGuard, guardActor, {});
    expect(result.ok, JSON.stringify(result)).toBe(true);
    if (!result.ok) return;
    // 17 and 20 are not in this harness's registry, so their facts cannot be read: blocking, and named.
    expect(result.value.anyUnavailable).toBe(true);
    expect(result.value.blockingCount).toBeGreaterThan(0);
    expect([...new Set(result.value.windows.filter((w) => w.unavailable).map((w) => w.kind))].sort()).toEqual([
      'ledger_freeze',
      'ledger_publication',
      'pay_run',
    ]);
    // The shape `deploy-production.yml` reads: every window carries a boolean `blocking` and names itself.
    expect(result.value.windows.every((w) => typeof w.blocking === 'boolean' && w.ref.length > 0)).toBe(true);
  });
});

test('platform.deploy_guard_blocks_an_open_critical_incident_unless_the_deploy_names_it (ADR-0032 item 3)', async () => {
  await withRollback(async (h) => {
    const ref = 'INC-QZ7KMN';
    await h.sql(
      'writer_platform',
      `insert into platform.incidents (ref, kind, title, status, impact, affected_components, what_it_means, started_at)
       values ($1, 'service', 'Integration fixture incident', 'identified', 'critical', array['sign_in'], 'Pay is not affected', now())`,
      [ref],
    );

    const blocked = await h.query(DeployGuard, guardActor, {});
    expect(blocked.ok, JSON.stringify(blocked)).toBe(true);
    if (!blocked.ok) return;
    expect(blocked.value.windows.find((w) => w.ref === ref)).toMatchObject({ kind: 'critical_incident', blocking: true, reason: 'critical_incident_open' });

    const named = await h.query(DeployGuard, guardActor, { incident: ref });
    expect(named.ok, JSON.stringify(named)).toBe(true);
    if (!named.ok) return;
    expect(named.value.windows.find((w) => w.ref === ref)).toMatchObject({ blocking: false, reason: 'critical_incident_named_by_deploy' });
  });
});

test('platform.deploy_guard_is_the_ci_system_actor_only (26 §5.1)', async () => {
  await withRollback(async (h) => {
    const wrongJob = await h.query(DeployGuard, dbActors.system('platform.sweep_clocks'), {});
    expect(wrongJob.ok).toBe(false);
    if (!wrongJob.ok) expect(wrongJob.error.code).toBe('PLATFORM.FORBIDDEN');
    const anonymous = await h.query(DeployGuard, dbActors.anonymous(), {});
    expect(anonymous.ok).toBe(false);
  });
});
