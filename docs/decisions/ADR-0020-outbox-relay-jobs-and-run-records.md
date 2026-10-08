# ADR-0020: Outbox, relay, jobs and run records (supersedes ADR-0003)

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off. **Supersedes ADR-0003.**
- **Deciders:** Founder (architecture), with Claude
- **Related:** `26_platform.md` §2.2, §4.1–§4.4, Q-26-2, Q-26-3; `31_audit_ledger_events_jobs.md` §5, §9, X-14 to X-19, X-24, X-27; `02_stack_and_services.md` row 12, §3.2; `33_observability_testing_devops.md` §8.7; `35_integration_resolutions.md` R-020, R-133 to R-135, R-139, R-140; ADR-0001, ADR-0022, ADR-0030

## Context

ADR-0003 chose a Postgres outbox relayed by Cloudflare Cron into Queues and Workflows. That choice stands. Its mechanics did not survive detailed design: an outbox "append-only apart from `relayed_at`" cannot use the mutation-blocking trigger; Queues does not preserve order across retries, so relay order cannot guarantee consumer order; payloads in queue messages put tenant data in the queue; receipts written "before acting" lose effects on a crash; several crons exceed Workers Free and need a redeploy per job; and recording every run for 400 days would overflow the 500 MB Supabase Free database.

## Decision

The runtime (Postgres outbox, Cloudflare Cron, Queues, Workflows, `/api/jobs/:job` callbacks, ports `JobScheduler`, `EventBus`, `DurableProcess`) is unchanged from ADR-0003. The mechanics are:

1. **Outbox.** `platform.outbox_events` is strictly insert-only (trigger `forbid_mutation`, statement-level `BEFORE TRUNCATE` guard). `platform.append_outbox()` also inserts a row in the ephemeral work table `platform.outbox_pending` (event id, `recorded_at`, `available_at`, lease, `relay_attempts`), deleted once the id is handed to the queue. Aggregates with natural keys use `app.uuid_v5(namespace, natural_key)`.
2. **Relay.** Claims pending rows in `(recorded_at, id)` order with `FOR UPDATE SKIP LOCKED` and a 60 s lease, and sends **event ids only**. Events marked `is_urgent` trigger an after-commit relay nudge.
3. **Consumers.** `DeliverEvent` loads the payload from Postgres; the `(consumer, event_id)` receipt is the first statement of the handler's own transaction; failures are recorded in a separate short transaction. Per-aggregate order is enforced at the consumer by the ordering guard, which applies each subscriber's declarative filter. `maxAttempts ≤ 10` per consumer; then `MarkConsumerDead`, alert, A-01 tile, `RequestEventReplay`. An unknown event id is a no-op (after a restore).
4. **Schedules.** One Cron Trigger (`* * * * *`) on `pantheons-jobs` runs `RelayOutbox` and `DispatchDueJobs`. Every schedule is a `platform.schedules` row declared in `jobs.ts` and synced at deploy; `environment_scope` decides staging vs production; the dispatcher caps concurrency (`platform.dispatch_max_concurrency = 4`) and skips jobs not in the running release. GitHub Actions workflows (`backup.yml`, `restore-drill.yml`) are the only schedules outside it.
5. **Queues.** `domain-events`, `iam-after-commit`, `email`, `webhooks-in`, `webhooks-out`, each with its own DLQ; every enqueue is backed by a sweepable database fact.
6. **Workflows** are named after the job that starts them (PascalCase + `Workflow`); `PayRunWorkflow` and `DataExportWorkflow` remain as aliases.
7. **Run records.** `platform.job_runs` (unique `job_name, idempotency_key, attempt`). No-op runs of jobs with a cadence under one hour are kept 7 days and rolled into `platform.job_run_daily_counts`; failed, timed-out and non-empty runs are kept 400 days.
8. **Monitoring** follows ADR-0030. **Pay-day promise:** if the pay run fails, the founder runs it by hand the same day whenever the database is available; if it is not, the run is late and compensation applies (C5, D-28).

## Consequences

**Positive**
- Ledger stays strictly append-only; queue holds no personal or tenant data; "processed" means "effects committed".
- One cron fits every plan; adding a job needs no Worker redeploy; run history fits the free database.

**Negative**
- The ordering guard adds a lookup per delivery; filtered consumers must declare filters correctly.

## Alternatives considered

- **Keep ADR-0003 as written.** Rejected for the reasons in Context.
- **Inngest.** Still rejected for the $99/month cliff (ADR-0003).
