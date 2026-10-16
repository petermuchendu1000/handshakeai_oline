/**
 * The scheduling layer, proved by invocation (26 §4.1, §4.4, ADR-0020).
 *
 * A verification pass found that none of the declared jobs could fire in any environment: `platform.schedules`
 * held zero rows, nothing advanced `next_due_at`, and `platform.check_critical_schedules` answered
 * `{"allPass": true, "schedules": []}` — the one control meant to notice a stopped commitment-critical job was
 * actively reassuring because the table it reads was empty. These tests run the real commands against Postgres.
 */
import { afterAll, expect, test } from 'vitest';
import { dbActors, withRollback, closeDb } from './harness';
import { catchesUpEverySlot, DispatchDueJobs, RelayOutbox, SyncSchedules } from '../../src/commands/dispatch';
import { CheckCriticalSchedules } from '../../src/commands/ops-tooling';
import { TriggerJobManually } from '../../src/commands/ops-tooling';
import { jobs } from '../../src/jobs';

afterAll(closeDb);

const system = (job: `platform.${string}`) => dbActors.system(job);

const DECLARATIONS = jobs.map((j) => ({
  jobName: j.jobName,
  cron: j.cron,
  kind: j.kind,
  maxRuntimeSeconds: j.maxRuntimeSeconds,
  isCommitmentCritical: j.isCommitmentCritical,
  environmentScope: j.environmentScope,
  ownerModule: 'platform',
}));

test('platform.dispatcher.sync_schedules_populates_the_table: a release syncs every declaration with a next_due_at', async () => {
  await withRollback(async (h) => {
    const before = await h.sql<{ n: number }>('app_system', 'select count(*)::int as n from platform.schedules');
    const synced = await h.command(SyncSchedules, system('platform.sync_schedules'), {
      release: 'int-test-a',
      environment: 'production',
      declarations: DECLARATIONS,
    });
    expect(synced.ok, JSON.stringify(synced)).toBe(true);
    if (!synced.ok) return;
    expect(synced.value.upsertedCount).toBe(DECLARATIONS.length);
    expect(synced.value.invalidCron).toEqual([]);

    const after = await h.sql<{ n: number }>('app_system', 'select count(*)::int as n from platform.schedules');
    expect(Number(after[0]?.n)).toBe(Number(before[0]?.n) + DECLARATIONS.length);
    // Every synced row can fire: a null next_due_at would be a schedule that never runs and never complains.
    const unschedulable = await h.sql<{ job_name: string }>(
      'app_system',
      "select job_name from platform.schedules where declared_in_release = 'int-test-a' and next_due_at is null",
    );
    expect(unschedulable).toEqual([]);
  });
});

test('platform.dispatcher.preview_syncs_nothing: a preview deploy can never start a job (35 R-140)', async () => {
  await withRollback(async (h) => {
    const synced = await h.command(SyncSchedules, system('platform.sync_schedules'), {
      release: 'int-test-preview',
      environment: 'preview',
      declarations: DECLARATIONS,
    });
    expect(synced.ok).toBe(true);
    if (!synced.ok) return;
    expect(synced.value.upsertedCount).toBe(0);
    expect(synced.value.skippedCount).toBe(DECLARATIONS.length);
  });
});

test('platform.dispatcher.invalid_cron_is_refused_before_anything_is_written', async () => {
  await withRollback(async (h) => {
    const synced = await h.command(SyncSchedules, system('platform.sync_schedules'), {
      release: 'int-test-bad',
      environment: 'production',
      declarations: [{ ...(DECLARATIONS[0] as (typeof DECLARATIONS)[number]), jobName: 'platform.never_fires', cron: '99 * * * *' }],
    });
    expect(synced.ok).toBe(false);
    if (synced.ok) return;
    expect(synced.error.code).toBe('PLATFORM.VALUE_INVALID');
    const written = await h.sql<{ n: number }>('app_system', "select count(*)::int as n from platform.schedules where job_name = 'platform.never_fires'");
    expect(Number(written[0]?.n)).toBe(0);
  });
});

test('platform.dispatcher.dispatch_claims_a_due_slot_once: a run row is created and next_due_at advances', async () => {
  await withRollback(async (h) => {
    await h.command(SyncSchedules, system('platform.sync_schedules'), { release: 'int-test-b', environment: 'production', declarations: DECLARATIONS });
    // Make one schedule due in the past so the tick has something to claim.
    await h.sql('writer_platform', "update platform.schedules set next_due_at = now() - interval '2 minutes' where job_name = 'platform.sweep_clocks'");

    const first = await h.command(DispatchDueJobs, system('platform.dispatch_due_jobs'), { maxJobs: 10 });
    expect(first.ok, JSON.stringify(first)).toBe(true);
    if (!first.ok) return;
    const claimed = first.value.claims.find((c) => c.jobName === 'platform.sweep_clocks');
    expect(claimed, 'the due schedule was claimed').toBeDefined();

    const run = await h.sql<{ status: string; trigger_kind: string }>('app_system', 'select status, trigger_kind from platform.job_runs where id = $1', [claimed?.runId]);
    expect(run[0]?.status).toBe('running');
    expect(run[0]?.trigger_kind).toBe('cron');

    // next_due_at moved past the slot, so a second tick in the same minute claims nothing again.
    const second = await h.command(DispatchDueJobs, system('platform.dispatch_due_jobs'), { maxJobs: 10 });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value.claims.map((c) => c.jobName)).not.toContain('platform.sweep_clocks');
  });
});

test('platform.dispatcher.catch_up_runs_the_latest_missed_slot_only: an outage costs one run, not one per minute', async () => {
  await withRollback(async (h) => {
    await h.command(SyncSchedules, system('platform.sync_schedules'), { release: 'int-test-catchup', environment: 'production', declarations: DECLARATIONS });

    // Two schedules behind by more than one of their own slots, as they would be after an outage. 26 §4.6 step 3
    // treats them differently on purpose: a per-minute sweep has no work of its own in a past minute, so it runs
    // ONCE and jumps to the present; a retention batch has that day's rows, so every missed slot still has work.
    // (`platform.execute_retention` fires daily at 02:17, so three days back is three missed slots.)
    expect(catchesUpEverySlot('platform.sweep_clocks')).toBe(false);
    expect(catchesUpEverySlot('platform.execute_retention')).toBe(true);
    await h.sql('writer_platform', "update platform.schedules set next_due_at = now() - interval '3 hours' where job_name = 'platform.sweep_clocks'");
    await h.sql('writer_platform', "update platform.schedules set next_due_at = now() - interval '3 days' where job_name = 'platform.execute_retention'");
    const before = await h.sql<{ job_name: string; next_due_at: string }>('app_system', "select job_name, next_due_at::text as next_due_at from platform.schedules where job_name in ('platform.sweep_clocks', 'platform.execute_retention')");
    const originalDue: Record<string, string> = Object.fromEntries(before.map((r) => [r.job_name, r.next_due_at]));

    const tick = await h.command(DispatchDueJobs, system('platform.dispatch_due_jobs'), { maxJobs: 50 });
    expect(tick.ok, JSON.stringify(tick)).toBe(true);
    if (!tick.ok) return;
    expect(tick.value.unschedulableCount).toBe(0);

    // Everything below compares values that came from ONE clock — the database's. `next_due_at` is set from
    // `now()` in Postgres while `tickAt` comes from the Node process, and in this container those two drift
    // apart by minutes at a time, so comparing across them would make the assertion about clock skew rather
    // than about dispatch. The rule itself needs no wall clock: it is about how far a schedule MOVED.
    const slotOf = (jobName: string) => tick.value.claims.find((c) => c.jobName === jobName)?.dueAt ?? null;
    const movedMs = async (jobName: string) => {
      const rows = await h.sql<{ walked_ms: number; still_behind: boolean }>(
        'app_system',
        `select extract(epoch from ($1::timestamptz - $2::timestamptz)) * 1000 as walked_ms,
                s.next_due_at <= now() as still_behind
           from platform.schedules s where s.job_name = $3`,
        [slotOf(jobName), originalDue[jobName], jobName],
      );
      return { walked: Number(rows[0]?.walked_ms), stillBehind: rows[0]?.still_behind === true };
    };

    // The clock sweep (every five minutes) WALKED most of its three-hour backlog in this one tick and claimed
    // the slot it landed on, so the backlog is gone in one tick rather than in 36 of them...
    expect(slotOf('platform.sweep_clocks'), 'the sweep was claimed').not.toBeNull();
    const sweep = await movedMs('platform.sweep_clocks');
    expect(sweep.walked).toBeGreaterThan(150 * 60_000);
    // ...and it is no longer behind, so the next tick has nothing of its to catch up.
    expect(sweep.stillBehind).toBe(false);

    // Retention did NOT walk: it claimed the oldest missed slot, three days back, and advanced by exactly one
    // of its own daily slots — so it is still behind and the next tick picks up the next missed day. Under the
    // latest-only rule it would have jumped straight to tomorrow and two days of due deletions would never
    // have been executed, which for C15 is the one failure that must not be possible.
    expect(slotOf('platform.execute_retention'), 'retention was claimed').not.toBeNull();
    const retention = await movedMs('platform.execute_retention');
    expect(retention.walked).toBe(0);
    expect(retention.stillBehind).toBe(true);
  });
});

test('platform.dispatcher.manual_trigger_is_blocked_by_an_empty_schedule_table: no job could be run at all', async () => {
  await withRollback(async (h) => {
    const ids = { userId: crypto.randomUUID(), sessionId: crypto.randomUUID(), correlationId: crypto.randomUUID() };
    const staff = dbActors.staff(ids, ['security_admin']);

    // `TriggerJobManually` starts with a schedule lookup, so with no row there was no way to run ANY job — not
    // on a schedule and not by hand. This is the consequence that made the missing dispatcher total.
    // (`writer_platform` has no DELETE on `schedules` — only `app_retention` deletes platform rows, 26 §6.2 —
    //  so the absent row is simulated by asking for a job name no release declares.)
    const before = await h.command(TriggerJobManually, staff, { jobName: 'platform.not_a_declared_job', reason: 'proving the gap' });
    expect(before.ok).toBe(false);
    if (!before.ok) expect(before.error.code).toBe('PLATFORM.JOB_UNKNOWN');

    // After the sync the row exists, which is what the dispatcher and the manual trigger both read.
    // (The command's own read of `platform.schedules` goes through the staff select policy, which needs a real
    //  `jobs:read` grant in 10's tables; the platform harness has no iam fixtures, so the row is asserted as the
    //  system actor here and the staff path is covered by the pgTAP policy tests.)
    await h.command(SyncSchedules, system('platform.sync_schedules'), { release: 'int-test-c', environment: 'production', declarations: DECLARATIONS });
    const row = await h.sql<{ n: number }>('app_system', "select count(*)::int as n from platform.schedules where job_name = 'platform.sweep_clocks' and is_enabled");
    expect(Number(row[0]?.n)).toBe(1);
  });
});

test('platform.dispatcher.critical_check_fails_closed_on_an_empty_table: an absent schedule is not a healthy one', async () => {
  await withRollback(async (h) => {
    // The state the verification pass measured: nothing for the check to watch. Reproduced by clearing the
    // criticality flag rather than deleting rows, because the check reads only commitment-critical schedules —
    // and that is exactly the condition under which it used to answer `allPass: true`.
    await h.sql('writer_platform', 'update platform.schedules set is_commitment_critical = false');
    const empty = await h.command(CheckCriticalSchedules, system('platform.check_critical_schedules'), { expectedCriticalJobs: [] });
    expect(empty.ok).toBe(true);
    if (!empty.ok) return;
    expect(empty.value.schedules).toEqual([]);
    // This is the fix: allPass is false, not true, when there is nothing to watch.
    expect(empty.value.allPass).toBe(false);
    expect(empty.value.failures).toContain('schedules:none_registered');
  });
});

test('platform.dispatcher.critical_check_names_a_missing_declared_job', async () => {
  await withRollback(async (h) => {
    await h.command(SyncSchedules, system('platform.sync_schedules'), { release: 'int-test-d', environment: 'production', declarations: DECLARATIONS });
    const checked = await h.command(CheckCriticalSchedules, system('platform.check_critical_schedules'), {
      expectedCriticalJobs: ['platform.sweep_clocks', 'comms.deliver_messages'],
    });
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    // comms' job is not in this test's declarations, so the check names it rather than reporting healthy.
    expect(checked.value.failures).toContain('schedules:missing:comms.deliver_messages');
    expect(checked.value.allPass).toBe(false);
  });
});

test('platform.dispatcher.relay_claims_and_confirms: an unconfirmed event is never dropped', async () => {
  await withRollback(async (h) => {
    // One pending event through the real kernel envelope. The envelope is built in SQL so its jsonb typing is
    // the database's: passed as a bound string the function saw a json string, not an object, and refused it.
    const appended = await h.sql<{ id: string }>(
      'writer_platform',
      `select id from platform.append_outbox_envelope(to_jsonb($1::text::json), false)`,
      [
        JSON.stringify({
          id: crypto.randomUUID(),
          type: 'platform.incident.updated',
          version: 1,
          occurred_at: new Date().toISOString(),
          producer: { module: 'platform', release: 'int-test' },
          aggregate: { type: 'incident', id: crypto.randomUUID() },
          actor: { kind: 'system', id: null, job: 'platform.relay_outbox' },
          tenant_id: null,
          subject_practitioner_id: null,
          decision_record_id: null,
          correlation_id: crypto.randomUUID(),
          causation_id: null,
          pii: 'none',
          payload: {
            incident_id: crypto.randomUUID(),
            ref: 'INC-ABCDEF',
            kind: 'service',
            status: 'investigating',
            impact: 'minor',
            affected_components: ['workspace'],
            started_at: new Date().toISOString(),
            resolved_at: new Date().toISOString(),
            work_log_credit: false,
            affects_tenant_data: false,
            affected_lab_org_ids: [],
          },
        }),
      ],
    );
    const eventId = appended[0]?.id as string;

    /*
     * The claim is `order by p.available_at limit batchSize` (`src/commands/dispatch.ts:298-301`), so this
     * event — appended a moment ago — is the LAST due row. A fixed `batchSize: 50` therefore only ever reached
     * it on a database with fewer than 50 rows already pending: once the `minimal` seed ran, 112 were, the
     * claim took the oldest 50, and the assertion failed on an event the relay had simply not got to yet.
     * `platform.outbox_pending` is shared, so the batch size is derived from it rather than fixed, and claimed
     * in rounds — a claim sets `claimed_until`, so each round takes the next oldest. The batch size this test
     * uses was never the point: what it asserts is that a claimed-but-unconfirmed event is not dropped.
     */
    const claimedIds: string[] = [];
    for (let round = 0; round < 20 && !claimedIds.includes(eventId); round += 1) {
      const claimed = await h.command(RelayOutbox, system('platform.relay_outbox'), { batchSize: 500 });
      expect(claimed.ok, JSON.stringify(claimed)).toBe(true);
      if (!claimed.ok) return;
      if (claimed.value.claimed.length === 0) break;
      claimedIds.push(...claimed.value.claimed.map((c) => c.eventId));
    }
    expect(claimedIds).toContain(eventId);

    // A claim alone deletes nothing: a failed queue send must retry, not lose the event.
    const stillPending = await h.sql<{ n: number }>('app_system', 'select count(*)::int as n from platform.outbox_pending where event_id = $1', [eventId]);
    expect(Number(stillPending[0]?.n)).toBe(1);

    const confirmed = await h.command(RelayOutbox, system('platform.relay_outbox'), { deliveredEventIds: [eventId], claimBatch: false });
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    expect(confirmed.value.deletedCount).toBe(1);
    const gone = await h.sql<{ n: number }>('app_system', 'select count(*)::int as n from platform.outbox_pending where event_id = $1', [eventId]);
    expect(Number(gone[0]?.n)).toBe(0);
  });
});
