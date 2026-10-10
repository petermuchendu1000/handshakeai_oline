/**
 * The staff and system commands behind A-29's Platform tab and A-01's platform tile (26 §5.1 "Events, jobs and
 * the edge", §4.1, §4.4, §7): manual job triggers, dead-letter replay, the stuck-run sweep, the audit rollup,
 * the SLO evaluation and the composite critical-schedules check.
 */
import { defineCommand, isSystem, ok, type Instant } from '@pantheons/kernel';
import { z } from 'zod';
import { rollupAuditDaily } from '../infra/audit';
import { criticalScheduleStates, appendSloMeasurement, opsHealthCounts } from '../infra/search';
import { scheduleByName } from '../infra/config';
import { sql } from '../infra/db';
import { startJobRun } from '../infra/job-runs';
import { ROLES, errorsOf, idempotencyKey, isStaffWith, onceForKey, pfail, reasonText } from './_shared';

/** TriggerJobManually (26 §5.1): records the `manual` run; the dispatcher's door executes it. */
export const TriggerJobManually = defineCommand({
  name: 'platform.TriggerJobManually',
  input: z.object({
    jobName: z.string().regex(/^[a-z_]+\.[a-z0-9_]+$/),
    slot: z.string().max(60).optional(),
    reason: reasonText,
    idempotencyKey,
  }),
  output: z.object({ runId: z.uuid(), jobName: z.string() }),
  consequential: false,
  errors: errorsOf('jobUnknown'),
  authorize: (actor) => isStaffWith(actor, ROLES.platformOps),
  handler: async (ctx, input) => {
    const schedule = await scheduleByName(ctx.tx, input.jobName);
    if (schedule === null) return pfail('jobUnknown', { jobName: input.jobName });
    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const runId = await startJobRun(w, {
          jobName: input.jobName,
          triggerKind: 'manual',
          idempotencyKey: input.slot ?? `manual:${ctx.actor.correlationId}`,
          correlationId: ctx.actor.correlationId,
        });
        await ctx.recordAudit({
          action: 'config_change',
          objectType: 'job_run',
          objectId: runId,
          objectRef: input.jobName,
          details: { job_name: input.jobName, trigger_kind: 'manual', reason: input.reason },
        });
        return ok({ runId, jobName: input.jobName });
      }),
    );
  },
});

/**
 * RequestEventReplay (26 §5.1, §4.1, 31 §10.3). Only `dead` or `failing` receipts may be replayed; the pending
 * row is re-inserted so the relay picks the event up again.
 */
export const RequestEventReplay = defineCommand({
  name: 'platform.RequestEventReplay',
  input: z.object({
    eventIds: z.array(z.uuid()).max(500).default([]),
    consumer: z.string().regex(/^[a-z_]+\.[a-z_.]+$/).optional(),
    reason: reasonText,
    idempotencyKey,
  }),
  output: z.object({ replayedCount: z.number().int(), eventIds: z.array(z.uuid()) }),
  consequential: false,
  errors: errorsOf('nothingToReplay'),
  authorize: (actor) => isStaffWith(actor, ROLES.platformOps),
  handler: async (ctx, input) => {
    if (input.eventIds.length === 0 && input.consumer === undefined) return pfail('nothingToReplay', { reason: 'no_selector' });
    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const s = sql(w);
        const receipts = await s.unsafe<{ event_id: string }[]>(
          `update platform.consumer_receipts
              set status = 'replay_requested', replay_requested_at = now(), replay_requested_by = $3::uuid
            where status in ('dead', 'failing')
              and ($1::uuid[] = array[]::uuid[] or event_id = any ($1::uuid[]))
              and ($2::text is null or consumer = $2::text)
           returning event_id`,
          [input.eventIds, input.consumer ?? null, ctx.actor.userId],
        );
        if (receipts.length === 0) return pfail('nothingToReplay', { eventIds: input.eventIds.length, consumer: input.consumer ?? null });
        const eventIds = [...new Set(receipts.map((r) => r.event_id))];
        await s`
          insert into platform.outbox_pending (event_id, available_at)
          select e.id, now() from platform.outbox_events e where e.id = any (${eventIds}::uuid[])
          on conflict (event_id) do update set available_at = now(), claimed_until = null`;
        await ctx.recordAudit({
          action: 'config_change',
          objectType: 'outbox_event',
          objectId: null,
          details: { phase: 'replay_requested', event_count: eventIds.length, consumer: input.consumer ?? null, reason: input.reason },
        });
        return ok({ replayedCount: receipts.length, eventIds });
      }),
    );
  },
});

/** MarkConsumerDead (26 §5.1): the dead-letter consumer's own command. */
export const MarkConsumerDead = defineCommand({
  name: 'platform.MarkConsumerDead',
  input: z.object({ eventId: z.uuid(), consumer: z.string().regex(/^[a-z_]+\.[a-z_.]+$/).optional() }),
  output: z.object({ deadCount: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('platform', async (w) => {
      const rows = await sql(w).unsafe<{ id: string }[]>(
        `update platform.consumer_receipts set status = 'dead', dead_at = now()
          where event_id = $1::uuid and status = 'failing' and ($2::text is null or consumer = $2::text)
         returning id`,
        [input.eventId, input.consumer ?? null],
      );
      return ok({ deadCount: rows.length });
    }),
});

/** SweepStuckJobRuns (26 §5.1, §7): a run still `running` past its job's `max_runtime_seconds` is `timed_out`. */
export const SweepStuckJobRuns = defineCommand({
  name: 'platform.SweepStuckJobRuns',
  input: z.object({}),
  output: z.object({ timedOutCount: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, 'platform.sweep_stuck_job_runs'),
  handler: async (ctx) =>
    ctx.asWriter('platform', async (w) => {
      const rows = await sql(w)<{ id: string }[]>`
        update platform.job_runs r
           set status = 'timed_out', finished_at = now(),
               duration_ms = greatest(0, (extract(epoch from now() - r.started_at) * 1000)::int)
          from platform.schedules s
         where r.job_name = s.job_name and r.status = 'running'
           and r.started_at < now() - make_interval(secs => greatest(s.max_runtime_seconds, 60) * 3)
        returning r.id`;
      return ok({ timedOutCount: rows.length });
    }),
});

/** RollupAuditDaily (26 §5.1, §7): the L-19 projection for one closed UTC day. */
export const RollupAuditDaily = defineCommand({
  name: 'platform.RollupAuditDaily',
  input: z.object({ dayOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
  output: z.object({ dayOn: z.string(), rowCount: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, 'platform.rollup_audit_daily'),
  handler: async (ctx, input) => {
    const dayOn = input.dayOn ?? new Date(Date.parse(ctx.now) - 86_400_000).toISOString().slice(0, 10);
    const rowCount = await rollupAuditDaily(ctx.tx, dayOn);
    return ok({ dayOn, rowCount });
  },
});

/**
 * CheckCriticalSchedules (26 §5.1, §4.4 step 5, ADR-0030). Returns the composite verdict: the heartbeat ping to
 * Better Stack is the job flow's business, because a command may not call a provider (00 §10). A-01 and A-29
 * read the same verdict and name the schedule that broke it.
 */
export const CheckCriticalSchedules = defineCommand({
  name: 'platform.CheckCriticalSchedules',
  /**
   * `expectedCriticalJobs` is the list of commitment-critical jobs the running release declares. The dispatch
   * tick passes it; without it the check still fails closed on an empty table, but it cannot name which job is
   * missing, so the tick always passes it.
   */
  input: z.object({ expectedCriticalJobs: z.array(z.string().regex(/^[a-z_]+\.[a-z_]+$/)).max(500).default([]) }),
  output: z.object({
    allPass: z.boolean(),
    schedules: z.array(z.object({ jobName: z.string(), isEnabled: z.boolean(), graceSeconds: z.number().int(), lastSucceededAt: z.string().nullable(), withinGrace: z.boolean() })),
    deadConsumerCount: z.number().int(),
    failures: z.array(z.string()),
  }),
  consequential: false,
  authorize: (actor) => isSystem(actor, 'platform.check_critical_schedules'),
  handler: async (ctx, input) => {
    const schedules = await criticalScheduleStates(ctx.tx);
    const counts = await opsHealthCounts(ctx.tx);
    const failures = schedules.filter((s) => !s.isEnabled || !s.withinGrace).map((s) => s.jobName);

    /*
     * FAIL CLOSED ON NOTHING TO WATCH. A verification pass found this check answering
     * `{"allPass": true, "schedules": []}` because `platform.schedules` was empty: the one control designed to
     * notice that a commitment-critical job had stopped was actively reassuring instead. An absent schedule and
     * a healthy schedule must never look the same, so:
     *   - no critical schedule registered at all is a failure (`schedules:none_registered`), and
     *   - any job the release declares critical but the table does not hold is named
     *     (`schedules:missing:<job>`).
     * Better Stack heartbeat H3 is only pinged when `allPass` is true (ADR-0030), so a missing dispatcher now
     * pages the founder instead of passing silently.
     */
    if (schedules.length === 0) failures.push('schedules:none_registered');
    const registered = new Set(schedules.map((s) => s.jobName));
    for (const jobName of input.expectedCriticalJobs) {
      if (!registered.has(jobName)) failures.push(`schedules:missing:${jobName}`);
    }
    if (counts.deadLetterCount > 0) failures.push('consumer_receipts:dead');
    return ok({
      allPass: failures.length === 0,
      schedules: schedules.map((s) => ({ ...s, lastSucceededAt: s.lastSucceededAt })),
      deadConsumerCount: counts.deadLetterCount,
      failures,
    });
  },
});

/** EvaluateSlos (26 §5.1, §7, 35 R-147): one hourly measurement per SLO from the facts Platform already holds. */
export const EvaluateSlos = defineCommand({
  name: 'platform.EvaluateSlos',
  input: z.object({ hourStart: z.iso.datetime({ offset: true }).optional() }),
  output: z.object({ windowStart: z.string(), measurements: z.array(z.object({ sloId: z.string(), sliValue: z.string(), met: z.boolean() })) }),
  consequential: false,
  authorize: (actor) => isSystem(actor, 'platform.evaluate_slos'),
  handler: async (ctx, input) => {
    const windowStart = (input.hourStart ?? new Date(Math.floor(Date.parse(ctx.now) / 3_600_000) * 3_600_000 - 3_600_000).toISOString()) as Instant;
    const windowEnd = new Date(Date.parse(windowStart) + 3_600_000).toISOString() as Instant;
    const counts = await opsHealthCounts(ctx.tx);
    const runs = await sql(ctx.tx)<{ total: bigint; failed: bigint }[]>`
      select count(*)::bigint as total, count(*) filter (where status in ('failed', 'timed_out'))::bigint as failed
        from platform.job_runs where started_at >= ${windowStart}::timestamptz and started_at < ${windowEnd}::timestamptz`;
    const total = Number(runs[0]?.total ?? 0n);
    const failed = Number(runs[0]?.failed ?? 0n);
    const jobSuccessRate = total === 0 ? 1 : (total - failed) / total;
    const measurements = [
      { sloId: 'platform.job_success_rate', sliValue: jobSuccessRate.toFixed(6), targetValue: '0.990000', met: jobSuccessRate >= 0.99, sampleCount: total },
      { sloId: 'platform.outbox_relay_lag_seconds', sliValue: counts.relayLagSeconds.toFixed(6), targetValue: '300.000000', met: counts.relayLagSeconds <= 300, sampleCount: counts.pendingOutboxCount },
      { sloId: 'platform.dead_letters', sliValue: counts.deadLetterCount.toFixed(6), targetValue: '0.000000', met: counts.deadLetterCount === 0, sampleCount: counts.deadLetterCount },
    ] as const;
    return ctx.asWriter('platform', async (w) => {
      for (const m of measurements) {
        const appended = await appendSloMeasurement(w, { ...m, windowStart, windowEnd });
        if (!appended.ok) return appended;
      }
      return ok({ windowStart, measurements: measurements.map((m) => ({ sloId: m.sloId, sliValue: m.sliValue, met: m.met })) });
    });
  },
});

/** RollupNoopJobRuns (26 §5.1, §7, 35 R-139): no-op runs older than 7 days become daily counts. */
export const RollupNoopJobRuns = defineCommand({
  name: 'platform.RollupNoopJobRuns',
  input: z.object({ olderThanDays: z.number().int().min(1).max(90).default(7) }),
  output: z.object({ rolledUpCount: z.number().int(), deletedCount: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, 'platform.rollup_noop_job_runs'),
  handler: async (ctx, input) =>
    ctx.asWriter('platform', async (w) => {
      const s = sql(w);
      // `job_run_daily_counts` is append-only and its `outcome` check admits `skipped` and `succeeded_empty`
      // only (26 §2.2), so a no-op run is counted as `succeeded_empty` and an existing day is left alone.
      const rolled = await s<{ job_name: string }[]>`
        insert into platform.job_run_daily_counts (job_name, day_on, outcome, run_count, total_duration_ms)
        select r.job_name, r.started_at::date,
               case when r.status = 'skipped' then 'skipped' else 'succeeded_empty' end,
               count(*)::int, coalesce(sum(r.duration_ms), 0)::bigint
          from platform.job_runs r
         where r.started_at < now() - make_interval(days => ${input.olderThanDays})
           and r.status in ('succeeded', 'skipped')
           and coalesce((r.output_summary ->> 'changed')::boolean, false) = false
         group by r.job_name, r.started_at::date, case when r.status = 'skipped' then 'skipped' else 'succeeded_empty' end
        on conflict (job_name, day_on, outcome) do nothing
        returning job_name`;
      // Only `app_retention` may delete `job_runs` (26 §6.2), so the rolled-up rows are deleted by the
      // retention path, not here: this command reports what is ready to go and the retention target removes it.
      return ok({ rolledUpCount: rolled.length, deletedCount: 0 });
    }),
});
