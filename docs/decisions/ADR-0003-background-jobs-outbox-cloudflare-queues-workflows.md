# ADR-0003: Background jobs on a Postgres outbox relayed into Cloudflare Queues and Workflows

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off.
- **Superseded by:** ADR-0020 (8 Oct 2026). The runtime choice stands; the mechanics in decisions 1–7 are replaced (`35_integration_resolutions.md` R-133).
- **Deciders:** Founder (architecture), with Claude
- **Related:** `01_system_overview.md` (K3 "free-tier job runner", §7.2 Job runner, §8 event, schedule and webhook paths, §3.4 pay-run target), `02_stack_and_services.md` §1 row 12, §3.2, §10.4; ADR-0001

## Context

The settled direction requires a **transactional outbox** for domain events and a **free-tier job runner** (K3). The runner must handle:

- **Outbox relay:** ordered per aggregate, at-least-once delivery, consumers made idempotent through a `platform.consumer_receipts` table.
- **Scheduled jobs:**
  - pay runs (A-16), which must go out on the published date (C5);
  - SLA clocks;
  - the daily DR-chain verification and timestamp anchor;
  - retention deletions (D-08);
  - Ledger snapshots.
- **Long or multi-step jobs:** wind-down schedules lasting weeks (A-10), dataset exports, PDF generation.
- **Provider webhooks:** store the raw payload, then process asynchronously.

All domain logic must stay in the monolith. Jobs call back through signed `/api/jobs/:job` endpoints as the `system` actor (`01` §8).

Options checked on 8 Oct 2026:

| Option | Free | Next step | Fit |
|---|---|---|---|
| **Cloudflare Cron + Queues + Workflows** | Workers Free: 10k queue ops/day, 3,000 Workflow steps/day, 5 crons. **Included in Workers Paid ($5, already required by ADR-0001):** 1 M queue ops/month (+$0.40/M), 500k Workflow steps/month (+$0.80/100k), 1 GB state, 250 crons, sleeps up to 365 days | Usage-based, cents | Same runtime and account as the app; no extra vendor |
| Inngest | 50k executions/month, 5 concurrent steps, 24 h traces | **$99/month** | Excellent developer experience; price cliff |
| Trigger.dev | $5 usage credit, 20 concurrent runs, 10 schedules, 1-day logs | $10/month | Good; another vendor and secret surface |
| Upstash QStash | 1,000 messages/day | $1 per 100k | HTTP delivery only, no durable steps |
| Supabase `pg_cron` + Queues (pgmq) | Included | – | Good for in-database work; puts external calls inside the database |

## Decision

1. **Outbox.**
   - Every module command writes its state change, its Decision Record (if consequential) and its outbox row(s) in **one Postgres transaction**.
   - Table: `platform.outbox_events (id uuid, aggregate_type, aggregate_id, seq bigint, type, payload jsonb, created_at, relayed_at)`, append-only apart from `relayed_at`.
2. **Relay.**
   - A Cron Trigger on `pantheons-jobs` runs every minute.
   - It reads unrelayed events through Hyperdrive with `FOR UPDATE SKIP LOCKED`, in `(aggregate_id, seq)` order.
   - It sends them to the Cloudflare Queue `domain-events`, then sets `relayed_at`.
3. **Consumers.**
   - Queue consumers in `pantheons-jobs` record `(consumer, event_id)` in a per-consumer `platform.consumer_receipts` table before acting, so re-delivery is a no-op.
   - Short work is a signed call to `/api/jobs/:job`.
   - Retries use exponential backoff. After the maximum retries the message goes to a dead-letter queue, which alerts through Sentry and Better Stack.
4. **Workflows.** Multi-step or long-waiting processes are Cloudflare Workflows. Each `step.do` calls `/api/jobs/:job` and is idempotent with a deterministic step key. Initial Workflows:
   - `PayRunWorkflow`
   - `WindDownWorkflow`
   - `DatasetExportWorkflow`
   - `LedgerFreezeWorkflow`
5. **Schedules.**
   - Cron Triggers on `pantheons-jobs` cover: outbox relay (every minute), SLA clock sweep (every 5 minutes), nightly backup (ADR-0002), daily DR-chain verify + anchor, daily retention sweep, and pay-run kickoff per the published schedule (D-25).
   - In-database maintenance (materialised-view refresh, partition rotation) uses Supabase `pg_cron` and makes no external calls.
6. **Webhooks.** `/api/webhooks/:provider` verifies the signature, appends the raw payload, and enqueues to `webhooks`. A consumer maps the payload to a module command (anticorruption layer).
7. **Operations.**
   - The pay-run Workflow sends a Better Stack heartbeat. A missed heartbeat pages the founder, and the manual runbook still pays the same day (`01` §3.4).
   - Every job writes a run record (`jobs.runs`) with inputs, outcome and duration.
8. **Ports.** Modules depend on `JobScheduler`, `EventBus` and `DurableProcess` interfaces, never on Cloudflare APIs. Adapters live in one infrastructure package.

## Consequences

**Positive**
- $0 on top of the $5 hosting plan at every size modelled in `02` §6. Usage stays far below 1 M queue operations and 500k Workflow steps a month.
- One runtime, one deploy, one secret store. Durable sleeps cover week-long wind-downs without polling.
- The outbox keeps "state + event" atomic. Delivery problems never lose events, because the relay can always re-read from Postgres.

**Negative**
- More plumbing than Inngest: the relay, consumer receipts and dead-letter handling are ours to build and test.
- Queue delivery is at-least-once, and ordering is only guaranteed by our per-aggregate relay ordering. Consumers must be idempotent; this is a code-review rule.
- Cloudflare Workflows step and storage billing began on 10 Aug 2026. Usage is metered and alerts at 70% of included steps.
- On K3: this is $0 inside a paid plan we already need, not a separate free tier. Flagged to the founder in `02` §11.

## Alternatives considered

- **Inngest Free.** Runner-up. Rejected because of the jump to $99/month after 50k executions, and because it adds another vendor and webhook surface.
- **Trigger.dev.** Rejected: no durable sleeps on par with Workflows at our cost point, and it adds a vendor.
- **QStash.** Rejected: 1,000 messages/day and no step state.
- **`pg_cron` + `pg_net` for everything.** Rejected: puts outbound HTTP and business logic inside the database, which the architecture forbids (`01` §8 schedule path).
