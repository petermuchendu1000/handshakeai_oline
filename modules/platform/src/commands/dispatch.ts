/**
 * The minute dispatcher, the outbox relay and the schedule sync (26 §4.1, §4.4, §5.1; ADR-0020).
 *
 * This is the layer a verification pass found entirely absent: `platform.schedules` held no rows, nothing
 * advanced `next_due_at`, and the jobs Worker's tick only pinged `/api/health`, so none of the declared jobs
 * could fire — and, because `TriggerJobManually` starts with a schedule lookup, none could be run by hand
 * either.
 *
 * The division of labour that makes it work without a command calling a provider (00 §10):
 *   - `SyncSchedules` upserts the declarations into `platform.schedules` and seeds `next_due_at`.
 *   - `DispatchDueJobs` claims every due slot in one transaction: a `running` `job_runs` row per job and
 *     `next_due_at` advanced past the slot, so a second tick in the same minute claims nothing. It returns the
 *     claims; **running** them is the dispatch route's job, because that needs the job registry.
 *   - `RelayOutbox` claims a batch of pending events and returns it; the queue send and the delete of the
 *     claimed pending rows are two further calls, so a lost send retries instead of dropping an event.
 */
import { defineCommand, isSystem, ok, type Instant } from '@pantheons/kernel';
import { z } from 'zod';
import { CronInvalidError, nextFireAfter, slotKey } from '../domain/cron';
import { sql } from '../infra/db';
import { ROLES, errorsOf, isStaffWith, pfail } from './_shared';

const ENVIRONMENTS = ['local', 'ci', 'preview', 'staging', 'production'] as const;

const declaration = z.object({
  // `ck_job_runs__job_name` admits lower-case letters and underscores only, so a job name with a digit could
  // never record a run: refuse it here rather than at the first tick.
  jobName: z.string().regex(/^[a-z_]+\.[a-z_]+$/),
  cron: z.string().min(9).max(120),
  kind: z.enum(['short', 'workflow']),
  maxRuntimeSeconds: z.number().int().min(1).max(3600),
  isCommitmentCritical: z.boolean(),
  environmentScope: z.enum(['production', 'all']),
  ownerModule: z.string().regex(/^[a-z_]+$/),
  graceSeconds: z.number().int().min(60).max(172_800).optional(),
  heartbeatRef: z.string().max(20).nullable().optional(),
});

/**
 * SyncSchedules (26 §5.1, §4.4 step 2, 35 R-140). Production takes every schedule; staging takes only
 * `environment_scope = 'all'`; a preview takes none, so a preview deploy can never start a job against shared
 * data. A declaration that disappears from the release is disabled rather than deleted, so its history stays.
 */
export const SyncSchedules = defineCommand({
  name: 'platform.SyncSchedules',
  input: z.object({
    release: z.string().min(3).max(40),
    environment: z.enum(ENVIRONMENTS),
    declarations: z.array(declaration).max(500),
    /** A dry run reports what would change and writes nothing (used by `platform.release_preflight`). */
    dryRun: z.boolean().default(false),
  }),
  output: z.object({
    environment: z.string(),
    upsertedCount: z.number().int(),
    disabledCount: z.number().int(),
    skippedCount: z.number().int(),
    invalidCron: z.array(z.object({ jobName: z.string(), cron: z.string(), reason: z.string() })),
  }),
  consequential: false,
  errors: errorsOf('valueInvalid'),
  authorize: (actor) => isSystem(actor) || isStaffWith(actor, ROLES.configure),
  handler: async (ctx, input) => {
    // A preview never runs jobs (35 R-140): nothing is synced, so nothing can fire.
    if (input.environment === 'preview') {
      return ok({ environment: input.environment, upsertedCount: 0, disabledCount: 0, skippedCount: input.declarations.length, invalidCron: [] });
    }
    const wanted = input.declarations.filter((d) => input.environment === 'production' || d.environmentScope === 'all');
    const skippedCount = input.declarations.length - wanted.length;

    // Every cron is parsed before anything is written: a schedule that can never fire is a release defect, not a
    // row to store (26 §7 "a missed heartbeat pages the founder" only works if the expression is real).
    const invalidCron: { jobName: string; cron: string; reason: string }[] = [];
    const now = Date.parse(ctx.now);
    const nextDue = new Map<string, number | null>();
    for (const d of wanted) {
      try {
        nextDue.set(d.jobName, nextFireAfter(d.cron, now));
      } catch (error) {
        invalidCron.push({ jobName: d.jobName, cron: d.cron, reason: error instanceof CronInvalidError ? error.reason : 'unparsable' });
      }
    }
    if (invalidCron.length > 0) return pfail('valueInvalid', { invalidCron });
    if (input.dryRun) {
      return ok({ environment: input.environment, upsertedCount: wanted.length, disabledCount: 0, skippedCount, invalidCron: [] });
    }

    return ctx.asWriter('platform', async (w) => {
      const s = sql(w);
      let upsertedCount = 0;
      for (const d of wanted) {
        const due = nextDue.get(d.jobName) ?? null;
        const rows = await s<{ job_name: string }[]>`
          insert into platform.schedules
            (job_name, owner_module, cron_expression, is_enabled, environment_scope, is_commitment_critical,
             max_runtime_seconds, grace_seconds, heartbeat_ref, declared_in_release, next_due_at)
          values (${d.jobName}, ${d.ownerModule}, ${d.cron}, true, ${d.environmentScope}, ${d.isCommitmentCritical},
                  ${d.maxRuntimeSeconds}, ${d.graceSeconds ?? Math.max(600, d.maxRuntimeSeconds * 4)},
                  ${d.heartbeatRef ?? null}, ${input.release},
                  ${due === null ? null : new Date(due).toISOString()}::timestamptz)
          on conflict (job_name) do update
            set owner_module = excluded.owner_module,
                cron_expression = excluded.cron_expression,
                environment_scope = excluded.environment_scope,
                is_commitment_critical = excluded.is_commitment_critical,
                max_runtime_seconds = excluded.max_runtime_seconds,
                grace_seconds = excluded.grace_seconds,
                heartbeat_ref = excluded.heartbeat_ref,
                declared_in_release = excluded.declared_in_release,
                -- A schedule disabled on purpose stays disabled: re-enabling is a change proposal (§3.13).
                next_due_at = case
                  when platform.schedules.cron_expression is distinct from excluded.cron_expression
                       or platform.schedules.next_due_at is null
                  then excluded.next_due_at else platform.schedules.next_due_at end
          returning job_name`;
        if (rows.length > 0) upsertedCount += 1;
      }
      // Removed from the release: disabled, never deleted (the run history and the heartbeat expectation stay).
      const names = wanted.map((d) => d.jobName);
      const disabled = await s<{ job_name: string }[]>`
        update platform.schedules set is_enabled = false
         where is_enabled and declared_in_release is distinct from ${input.release}
           and not (job_name = any (${names}::text[]))
        returning job_name`;
      await ctx.recordAudit({
        action: 'config_change',
        objectType: 'schedule',
        objectId: null,
        details: { phase: 'synced', release: input.release, environment: input.environment, upserted: upsertedCount, disabled: disabled.length },
      });
      return ok({ environment: input.environment, upsertedCount, disabledCount: disabled.length, skippedCount, invalidCron: [] });
    });
  },
});

/**
 * DispatchDueJobs (26 §5.1, §4.4). One transaction per tick: claim every enabled schedule whose `next_due_at`
 * has passed, insert its `running` `job_runs` row keyed on the slot, and advance `next_due_at` past the slot.
 * The slot key makes a second tick in the same minute a no-op, and a run that is already `running` is never
 * claimed twice.
 *
 * It returns the claims rather than running them: the job registry lives in the composition root, and a command
 * may not reach it (37 §1). The dispatch route runs each claim and finishes its run.
 */
/**
 * Which jobs replay EVERY missed slot after an outage, and which replay only the latest (26 §4.6 step 3:
 * "missed slots after an outage are run once (catch-up of the latest missed slot only, except pay-run and
 * retention jobs, which catch up every missed slot because each slot has distinct work)").
 *
 * The distinction is real work, not bookkeeping: a pay cycle's close and a retention batch each have their own
 * day's rows, so skipping a slot loses that day; a per-minute sweep has nothing of its own in a past minute, so
 * replaying 500 missed minutes would do 500 times the work to reach the same state — and, for the minute
 * dispatcher itself, would never catch up.
 *
 * [decided in build] 26 §4.6 names the two FAMILIES but no list of job names, and `platform.schedules` has no
 * column for it, so the rule is a prefix test written here where it can be reviewed: every `pay.` job (the whole
 * pay-run pipeline, each slot a distinct cycle or deadline) and every job whose name contains `retention`
 * (`platform.execute_retention` today). A schedule that needs the every-slot rule and is not matched here
 * replays only its latest missed slot, which is the safe direction for everything except pay and retention —
 * so this list is the thing to extend, and a `catches_up_every_slot` column on `platform.schedules` is the
 * forward fix if a third family appears.
 */
export function catchesUpEverySlot(jobName: string): boolean {
  return jobName.startsWith('pay.') || jobName.includes('retention');
}

/** A per-minute cron missed for a fortnight is 20 160 slots; the walk is bounded well past that. */
const MAX_CATCH_UP_WALK = 50_000;

export const DispatchDueJobs = defineCommand({
  name: 'platform.DispatchDueJobs',
  input: z.object({
    /** At most this many jobs per tick (`platform.dispatch_max_concurrency`, R-141, read when absent). */
    maxJobs: z.number().int().min(1).max(50).optional(),
    /** The minute this tick is for; the cron's own slot, not the moment the request arrived. */
    tickAt: z.iso.datetime({ offset: true }).optional(),
  }),
  output: z.object({
    tickAt: z.string(),
    claims: z.array(z.object({
      jobName: z.string(),
      runId: z.uuid(),
      correlationId: z.uuid(),
      dueAt: z.string(),
      kind: z.enum(['short', 'workflow']),
      maxRuntimeSeconds: z.number().int(),
    })),
    dueCount: z.number().int(),
    /** Due rows whose cron could not be advanced: never silently dropped, so a bad cron is visible in the tick. */
    unschedulableCount: z.number().int(),
    changed: z.boolean(),
  }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const tickAt = (input.tickAt ?? ctx.now) as Instant;
    let maxJobs = input.maxJobs;
    if (maxJobs === undefined) {
      const resolved = await ctx.getParameter<unknown>('platform.dispatch_max_concurrency', ctx.now);
      maxJobs = resolved.ok && typeof resolved.value.value === 'number' ? resolved.value.value : 4;
    }
    return ctx.asWriter('platform', async (w) => {
      const s = sql(w);
      // `for update skip locked` so two ticks in flight never claim the same slot.
      const due = await s<{ job_name: string; cron_expression: string | null; next_due_at: Date; max_runtime_seconds: number }[]>`
        select job_name, cron_expression, next_due_at, max_runtime_seconds
          from platform.schedules
         where is_enabled and next_due_at is not null and next_due_at <= ${tickAt}::timestamptz
         order by next_due_at
         limit ${maxJobs}
         for update skip locked`;
      const claims: { jobName: string; runId: string; correlationId: string; dueAt: string; kind: 'short' | 'workflow'; maxRuntimeSeconds: number }[] = [];
      const tickAtMs = new Date(tickAt).getTime();
      let unschedulable = 0;
      for (const row of due) {
        if (row.cron_expression === null) {
          // `schedules.cron_expression` and `next_due_at` are both NOT NULL, so this is unreachable for a real
          // row — but writing a null `next_due_at` would abort the whole tick, so the row is left alone and
          // counted instead of taking every other due job down with it.
          unschedulable += 1;
          continue;
        }
        // Which slot this tick is actually for. A job that does not catch up every slot walks forward to the
        // LATEST missed slot (26 §4.6 step 3), so an outage costs one run, not one run per missed minute.
        let slotMs = row.next_due_at.getTime();
        let advance = nextFireAfter(row.cron_expression, slotMs);
        if (!catchesUpEverySlot(row.job_name)) {
          for (let steps = 0; advance !== null && advance <= tickAtMs && steps < MAX_CATCH_UP_WALK; steps += 1) {
            slotMs = advance;
            advance = nextFireAfter(row.cron_expression, slotMs);
          }
        }
        if (advance === null) {
          unschedulable += 1;
          continue;
        }
        const dueAt = new Date(slotMs).toISOString();
        const key = slotKey(row.job_name, slotMs);
        // The slot key is unique per (job, minute), so a redelivered tick inserts nothing.
        const inserted = await s<{ id: string; correlation_id: string }[]>`
          insert into platform.job_runs (job_name, trigger_kind, schedule_id, idempotency_key, status, started_at, correlation_id)
          select ${row.job_name}, 'cron', sc.id, ${key}, 'running', now(), app.uuid_v7()
            from platform.schedules sc where sc.job_name = ${row.job_name}
          on conflict (job_name, idempotency_key, attempt) do nothing
          returning id, correlation_id`;
        // Advance past this slot whether or not the run was claimed, so a duplicate slot cannot loop for ever.
        await s`
          update platform.schedules
             set next_due_at = ${new Date(advance).toISOString()}::timestamptz
           where job_name = ${row.job_name}`;
        const claimed = inserted[0];
        if (claimed === undefined) continue;
        claims.push({
          jobName: row.job_name,
          runId: claimed.id,
          correlationId: claimed.correlation_id,
          dueAt,
          kind: row.max_runtime_seconds > 120 ? 'workflow' : 'short',
          maxRuntimeSeconds: row.max_runtime_seconds,
        });
      }
      return ok({ tickAt, claims, dueCount: due.length, unschedulableCount: unschedulable, changed: claims.length > 0 });
    });
  },
});

/**
 * RelayOutbox (26 §5.1, §4.1 steps 2–3). Claims a batch of pending events for `claimSeconds` and returns them
 * for the queue send. A second call with `deliveredEventIds` deletes those pending rows; anything not confirmed
 * becomes available again when the claim lapses, so a failed send retries rather than losing an event.
 */
export const RelayOutbox = defineCommand({
  name: 'platform.RelayOutbox',
  input: z.object({
    batchSize: z.number().int().min(1).max(500).default(100),
    claimSeconds: z.number().int().min(10).max(600).default(60),
    deliveredEventIds: z.array(z.uuid()).max(500).default([]),
    claimBatch: z.boolean().default(true),
  }),
  output: z.object({
    deletedCount: z.number().int(),
    claimed: z.array(z.object({ eventId: z.uuid(), type: z.string(), version: z.number().int(), isUrgent: z.boolean(), attempts: z.number().int() })),
    lagSeconds: z.number().int(),
    changed: z.boolean(),
  }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('platform', async (w) => {
      const s = sql(w);
      const deleted = input.deliveredEventIds.length === 0
        ? []
        : await s<{ event_id: string }[]>`
            delete from platform.outbox_pending where event_id = any (${input.deliveredEventIds}::uuid[]) returning event_id`;
      const claimed = input.claimBatch
        ? await s<{ event_id: string; type: string; version: number; is_urgent: boolean; relay_attempts: number }[]>`
            with due as (
              select p.event_id from platform.outbox_pending p
               where p.available_at <= now() and (p.claimed_until is null or p.claimed_until < now())
               order by p.available_at
               limit ${input.batchSize}
               for update skip locked
            )
            update platform.outbox_pending p
               set claimed_until = now() + make_interval(secs => ${input.claimSeconds}),
                   relay_attempts = p.relay_attempts + 1
              from due, platform.outbox_events e
             where p.event_id = due.event_id and e.id = p.event_id
            returning p.event_id, e.type, e.version, e.is_urgent, p.relay_attempts`
        : [];
      const lag = await s<{ lag: number }[]>`
        select coalesce(extract(epoch from now() - min(available_at))::int, 0) as lag from platform.outbox_pending`;
      return ok({
        deletedCount: deleted.length,
        claimed: claimed.map((c) => ({ eventId: c.event_id, type: c.type, version: c.version, isUrgent: c.is_urgent, attempts: c.relay_attempts })),
        lagSeconds: lag[0]?.lag ?? 0,
        changed: deleted.length > 0 || claimed.length > 0,
      });
    }),
});
