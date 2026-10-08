# 26 · Platform

*Module 26 · Code PLT · Schema `platform` · Owner: founder (architecture) · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | Supabase Postgres (`pg_cron`, full-text search, `pg_trgm`) and Storage; Cloudflare Cron Triggers, Queues, Workflows, KV and R2 (ADR-0003, ADR-0002); Better Stack (status page, heartbeats, incident webhooks); PostHog (analytics sink); Sentry (error sink); 10 IAM (actor context and RLS helpers); 25 Ops (query `ops.GetCommitmentParameter` for C-prefixed parameters, sign-off references for clock definitions); 13 Labs (query `labs.ListProjects` for tiers on L-20); 23 Content (queries for diligence documents and subprocessors on L-20, S-17 policy version for consent); 17 Pay (query `pay.ListUpcomingPayRuns` for the maintenance guard and the S-12 pay-runs panel) |
| Depended on by (downstream) | Every module (SK): outbox, consumer receipts, `RecordAudit`, SLA clock commands, `RegisterUpload`/`IssueSignedUrl`, idempotency keys, `getParameter`, flags, search indexing, analytics, deletion receipts. 20 Open Ledger reads the clock-outcome reporting view; 25 consumes `platform.sla_clock.*`; 24 consumes `platform.sla_clock.breached`; 15 consumes `platform.incident.updated` (outage credit, D-35) |
| Commitments enforced | C4, C2, C3, C5, C7, C8, C10, C14 SLA clocks that pause only with a DR and an allowed reason and cannot be silenced · C5 pay-run schedule heartbeat and maintenance guard · C6 one clock history feeding the Ledger; S-12 timeliness uses the Ledger definition · C9 no session replay, no keystroke or pointer telemetry, property allowlists · C15 retention schedule executed with deletion receipts, minimal analytics with consent · C16 tenant audit log that includes staff access, storage segregation by tenant prefix, tenant security status (L-20) |
| Blueprint pages | Primary: L-19, L-20, S-06, S-07, S-08, S-12 · Contributes: A-01 (at-risk clocks), A-29 (Access log tab), E-49 (retention schedule, deletion receipts), the audit trail drawer on every ops detail page (Ops §0.3), global search in the lab and ops headers, every page (flags, error references, incident card) |
| Decisions referenced | D-07, D-08, D-14, D-19, D-22, D-35, D-39, D-58, D-64, D-73, D-82 |

## 1. Purpose

Platform is the shared kernel: the small set of generic capabilities every module uses so that no module reinvents them and every promise has one mechanical implementation. It owns the transactional outbox and idempotent consumers; job runs and schedules; the append-only audit log with its tenant-visible slice (L-19); files and their classification, scanning and signed access; SLA clocks with business calendars; retention execution with deletion receipts and legal holds; full-text search; first-party, consent-gated analytics; feature flags; operational configuration parameters; reference data (countries, currencies, languages); error reference codes; idempotency keys; the raw inbound-webhook inbox; tenant security status (L-20); and incidents and maintenance windows for the system pages (S-07, S-08, S-12).

Platform makes no business decisions. It never decides what a clock's target is (25 owns commitment parameters, Ops owns operational ones), what may be deleted (Legal owns the retention schedule, D-08; each module owns its erase function), or what a figure means (20 Open Ledger). It never reads other modules' tables: modules push into it through kernel functions inside their own transactions.

### 1.1 Responsibilities

- **Outbox and delivery:** `AppendOutbox` inside the producer's transaction; the relay; per-consumer idempotent receipts; per-aggregate ordering guard; retries, dead letters and replay (`00` §9).
- **Jobs:** the single minute dispatcher over `platform.schedules`; `job_runs` for every run; heartbeats for commitment-critical jobs.
- **Audit:** `RecordAudit` for access and actions (views of client data, PII reveals, exports, downloads, permission and config changes, logins, key use); the client-visible slice and daily rollups for L-19; signed audit exports (Ops §0.3).
- **Files:** registration, direct-to-storage upload, hashing, type sniffing and scanning, classification by storage prefix, signed URLs after an RLS-checked read, deletion with receipts.
- **SLA clocks:** definitions (Ops §0.4 catalogue), clocks per subject, start, pause (with DR), resume, stop, at-risk and breach sweeps, breach explanations, business-day arithmetic over calendars.
- **Retention:** policies (versioned, D-08), a registry of retention targets supplied by modules, legal holds, the daily executor running as `app_retention`, deletion receipts and lab deletion certificates (C16, L-20).
- **Search:** one `search_documents` projection with RLS, fed by owning modules through `IndexDocument`.
- **Analytics:** consent records, server-side `TrackEvent` with registered property schemas, forwarding to PostHog with replay and autocapture off (C9, D-22).
- **Flags and configuration:** versioned feature flags and operational parameters with effective dates; `getParameter(key, at)` that also resolves commitment parameters from 25.
- **Reference data:** countries, currencies (minor units for money formatting, `00` §7.1), languages, business calendars.
- **Edge of the system:** idempotency keys, error reference codes (`ERR-…`), the webhook inbox, incidents and maintenance windows, tenant security profiles, security findings and assessments.

### 1.2 Out of scope

- Decision Records, their hash chain and daily anchoring → 18 Standing (Platform only stores DR IDs on clock events and audit rows).
- Commitment parameters and claimability → 25 Ops (`ops.commitment_parameters`); Platform resolves them through a query.
- Ledger metric definitions, computations and publication → 20 Open Ledger (Platform publishes the reporting view of clock outcomes).
- Message templates, delivery and outbound lab webhooks → 22 Communications.
- Legal documents, the subprocessor list, cookie policy text, diligence documents and attestation files → 23 Content (L-20 reads them).
- Privacy requests with statutory clocks → 24 Support (it uses Platform's clock commands).
- Account deletion and data export orchestration → 10 IAM (Platform supplies files, signed URLs and receipts).
- Error monitoring, logs, backups, restore drills and CI → `33_observability_testing_devops.md` (vendors in `02`); this document names the jobs it schedules.

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C4 (and C2, C3, C5, C7, C8, C10, C14 through their clocks) | `PauseClock` requires a `decision_record_id` and a reason in the definition's `allowed_pause_reasons`; no command moves a clock out of `breached` except `StopClock` (outcome `missed`); `ExplainBreach` adds an explanation but never changes the outcome | `plt_pause_requires_dr_and_allowed_reason`, `plt_breach_cannot_be_cleared`, `plt_explain_keeps_outcome_missed` | LG-APPEALS (appeal decided within SLA), LG-NOTICE, LG-ONTIME; every clock's on-time rate via `rv_sla_clock_outcomes` |
| C5 Paid in Full, On Time | Pay-run schedules are `is_commitment_critical`: disabling needs two people and an audit row; their runs send Better Stack heartbeats; `ScheduleMaintenanceWindow` fails closed if it overlaps a scheduled pay run | `plt_critical_schedule_disable_requires_two_people`, `plt_maintenance_cannot_overlap_pay_run` | LG-ONTIME, LG-LATE-COMP |
| C6 Open Ledger | Clock history is append-only and exposed through one reporting view; S-12's "share paid on time" is rendered through `GetLedgerFigure`, never computed here | `plt_clock_events_append_only`, `plt_status_page_uses_ledger_definition` | (all clock-based LG metrics) |
| C9 Output, Not Keystrokes | `TrackEvent` accepts only registered event names with zod property schemas that reject free text, keystroke, pointer and timing-per-keystroke fields; PostHog replay and autocapture are off at project level and on `/w/*`; no third-party script in the workspace CSP | `plt_analytics_rejects_unregistered_properties`, `plt_no_replay_config` | — |
| C15 Your Data Stays Yours | Every retention category has a published policy; the executor deletes due data within `platform.retention_max_lag_days` (7) and writes a receipt for every run; analytics requires consent; analytics IDs are keyed hashes, never emails | `plt_retention_executes_within_lag`, `plt_every_deletion_has_receipt`, `plt_analytics_requires_consent` | Proposed internal metric "deletions executed on time" (A-26) |
| C16 Referee Standard (labs) | Storage paths and `files.lab_org_id` agree by check constraint; file reads require the same RLS helpers as tables; staff access to tenant data is a `client_visible` audit row in the same transaction; L-20 tenant status from live data | `plt_storage_prefix_matches_tenant`, `plt_signed_url_requires_rls_read`, `plt_staff_tenant_access_visible_in_l19` | — (L-19 justification coverage target 100%) |

## 2. Entities

### 2.1 Entity-relationship diagram

Events, jobs and the edge of the system:

```mermaid
erDiagram
  OUTBOX_EVENTS ||--o| OUTBOX_PENDING : "awaits relay"
  OUTBOX_EVENTS ||--o{ CONSUMER_RECEIPTS : "processed by"
  WEBHOOK_INBOX ||--o{ CONSUMER_RECEIPTS : "processed by"
  SCHEDULES ||--o{ JOB_RUNS : "fires"
  OUTBOX_EVENTS {
    uuid id PK "event id, UUIDv7"
    text type "schema.aggregate.verb"
    int version
    text aggregate_type
    uuid aggregate_id
    bigint aggregate_seq
    uuid tenant_id "lab_org_id or null"
    uuid subject_practitioner_id
    uuid decision_record_id
    uuid correlation_id
    text pii "none pseudonymous"
    jsonb payload
    boolean is_urgent
    timestamptz recorded_at
  }
  OUTBOX_PENDING {
    uuid event_id PK, FK
    timestamptz available_at
    timestamptz claimed_until
    int relay_attempts
  }
  CONSUMER_RECEIPTS {
    uuid id PK
    text consumer "module.handler"
    uuid event_id "outbox or inbox id"
    text status "failing processed dead replay_requested"
    int attempts
    text last_error_code
    timestamptz processed_at
  }
  WEBHOOK_INBOX {
    uuid id PK
    text provider
    text provider_event_id
    boolean signature_valid
    char64 raw_body_sha256
    jsonb payload "erasable by retention"
    timestamptz recorded_at
  }
  SCHEDULES {
    uuid id PK
    text job_name UK
    text cron_expression "UTC"
    boolean is_enabled
    boolean is_commitment_critical
    text heartbeat_ref
  }
  JOB_RUNS {
    uuid id PK
    text job_name
    text trigger_kind "cron event manual workflow_step after_commit"
    text idempotency_key
    text status "running succeeded failed skipped timed_out"
    int attempt
    timestamptz started_at
    timestamptz finished_at
  }
  IDEMPOTENCY_KEYS {
    uuid id PK
    text scope
    text command
    text key
    char64 request_sha256
    text status "in_progress completed"
    timestamptz expires_at
  }
  REFERENCE_CODES {
    uuid id PK
    text code UK "ERR-XXXXXX"
    uuid correlation_id
    text page_id
    timestamptz expires_at
  }
```

Audit, files, retention and tenant security:

```mermaid
erDiagram
  AUDIT_LOG }o--o| FILES : "may reference"
  AUDIT_LOG ||--o{ AUDIT_DAILY_ROLLUPS : "summarised in"
  RETENTION_POLICIES ||--o{ RETENTION_TARGETS : "applies to"
  RETENTION_POLICIES ||--o{ FILES : "governs"
  RETENTION_TARGETS ||--o{ DELETION_RECEIPTS : "evidenced by"
  LEGAL_HOLDS }o--o{ RETENTION_TARGETS : "suspends"
  FILES ||--o| DELETION_RECEIPTS : "deleted under"
  TENANT_SECURITY_PROFILES ||--o{ SECURITY_FINDINGS : "counts"
  INCIDENTS ||--|{ INCIDENT_UPDATES : "timeline"
  AUDIT_LOG {
    uuid id PK
    timestamptz recorded_at PK "partition key"
    text actor_kind
    uuid actor_user_id
    text actor_role
    text action
    text object_type
    uuid object_id
    uuid lab_org_id "tenant or null"
    uuid subject_practitioner_id
    text purpose_code
    text result "success denied"
    text client_visibility "none visible aggregate_only"
    jsonb details "registered schema, no PII"
  }
  AUDIT_DAILY_ROLLUPS {
    uuid id PK
    uuid lab_org_id
    date day_on "UTC"
    text actor_kind
    text action
    bigint event_count
  }
  FILES {
    uuid id PK
    text bucket
    text object_path
    text path_scope "tenant practitioner staff public"
    uuid lab_org_id
    uuid practitioner_id
    text owner_module
    text owner_type
    uuid owner_id
    text classification
    text access_permission
    char64 sha256
    bigint size_bytes
    text status "pending_upload uploaded scanning available quarantined rejected deletion_pending deleted"
    timestamptz retain_until
  }
  RETENTION_POLICIES {
    uuid id PK
    text category_code
    int version_no
    text status "draft published superseded"
    int retain_days
    text trigger_basis
    boolean is_provisional
  }
  RETENTION_TARGETS {
    uuid id PK
    text category_code
    text owner_module
    text target_kind "table bucket"
    text erase_function
  }
  DELETION_RECEIPTS {
    uuid id PK
    text ref UK "DEL-XXXXXX"
    text kind
    bigint row_count
    bigint object_count
    char64 scope_digest_sha256
    uuid certificate_file_id
    timestamptz recorded_at
  }
  LEGAL_HOLDS {
    uuid id PK
    text scope_type
    uuid scope_id
    text status "active released"
  }
  TENANT_SECURITY_PROFILES {
    uuid id PK
    uuid lab_org_id UK
    text data_region
    int open_findings_count
    text incident_state "none investigating affected"
  }
  SECURITY_FINDINGS {
    uuid id PK
    text severity
    text status "open mitigated resolved accepted"
    date due_on
  }
  INCIDENTS {
    uuid id PK
    text ref UK "INC-XXXXXX"
    text status "investigating identified monitoring resolved"
    text impact
    boolean affects_tenant_data
  }
  INCIDENT_UPDATES {
    uuid id PK
    uuid incident_id FK
    text status
    timestamptz recorded_at
  }
```

SLA clocks and calendars:

```mermaid
erDiagram
  SLA_DEFINITIONS ||--o{ SLA_CLOCKS : "instantiated as"
  BUSINESS_CALENDARS ||--o{ SLA_CLOCKS : "counts days by"
  BUSINESS_CALENDARS ||--o{ BUSINESS_CALENDAR_HOLIDAYS : "excludes"
  SLA_CLOCKS ||--|{ SLA_CLOCK_EVENTS : "history"
  COUNTRIES }o--|| BUSINESS_CALENDARS : "default calendar"
  SLA_DEFINITIONS {
    uuid id PK
    text clock_code "SLA-APPEAL"
    int version_no
    text status "draft active superseded"
    text unit "business_days business_hours hours calendar_days"
    text target_parameter_key
    int at_risk_fraction_bps
    text_arr allowed_pause_reasons
    text_arr commitment_ids
    text owner_module
  }
  SLA_CLOCKS {
    uuid id PK
    uuid definition_id FK
    text clock_code
    text subject_type
    uuid subject_id
    uuid lab_org_id
    uuid subject_practitioner_id
    uuid calendar_id FK
    text status "running paused breached stopped"
    int target_value "snapshot at start"
    timestamptz started_at
    timestamptz due_at
    boolean is_at_risk
    text outcome "met missed"
    int lock_version
  }
  SLA_CLOCK_EVENTS {
    uuid id PK
    uuid clock_id FK
    text event_type
    text reason_code
    uuid decision_record_id
    timestamptz due_at_after
    timestamptz recorded_at
  }
  BUSINESS_CALENDARS {
    uuid id PK
    text code UK
    text time_zone
    int_arr weekend_isodows
  }
  BUSINESS_CALENDAR_HOLIDAYS {
    uuid id PK
    uuid calendar_id FK
    date holiday_on
  }
  COUNTRIES {
    uuid id PK
    char2 code UK
    text region_group
  }
```

Flags, configuration, search, analytics and reference data:

```mermaid
erDiagram
  FEATURE_FLAGS ||--|{ FEATURE_FLAG_VERSIONS : "versioned as"
  CONFIG_PARAMETERS ||--|{ CONFIG_PARAMETER_VERSIONS : "versioned as"
  ANALYTICS_CONSENTS ||--o{ ANALYTICS_EVENTS : "permits"
  FEATURE_FLAGS {
    uuid id PK
    text key UK "schema.feature"
    text kind "release kill_switch experiment ops"
    text owner_module
    int current_version_no
  }
  FEATURE_FLAG_VERSIONS {
    uuid id PK
    uuid flag_id FK
    int version_no
    jsonb rules "FlagRulesV1"
    timestamptz recorded_at
  }
  CONFIG_PARAMETERS {
    uuid id PK
    text key UK "owner.name"
    text value_type
    text unit
    boolean is_consequential
    boolean requires_two_person
  }
  CONFIG_PARAMETER_VERSIONS {
    uuid id PK
    uuid parameter_id FK
    int version_no
    jsonb value
    timestamptz effective_from
    uuid decision_record_id
  }
  SEARCH_DOCUMENTS {
    uuid id PK
    text doc_type
    text source_module
    uuid source_id
    text visibility "public tenant staff practitioner"
    uuid lab_org_id
    text required_permission
    text title
    tsvector tsv
  }
  ANALYTICS_CONSENTS {
    uuid id PK
    char64 subject_sha256
    text state "granted denied withdrawn"
    uuid policy_document_version_id
    timestamptz recorded_at
  }
  ANALYTICS_EVENTS {
    uuid id PK
    text name
    text page_id
    char64 distinct_sha256
    jsonb properties
    timestamptz forwarded_at
  }
  CURRENCIES {
    uuid id PK
    char3 code UK
    smallint minor_units
  }
  LANGUAGES {
    uuid id PK
    text code UK "BCP 47"
    boolean is_ui_locale
  }
```

### 2.2 Tables

Typed prefixes added to the registry (`00` §3.2): `fil` (already registered) file, `evt` (already registered) outbox event, `job` job run, `sch` schedule, `aud` audit entry, `clk` SLA clock, `sld` SLA definition, `ret` retention policy, `del` deletion receipt, `hld`… is taken by pay holds, so legal holds use `lgh`; `whk` webhook inbox entry, `flg` feature flag, `cfg` config parameter, `inc` incident, `mnt` maintenance window, `sdc` search document, `sfd` security finding. Human references: `DEL-XXXXXX` (deletion receipts, shown on E-49, E-51 and L-20 certificates), `INC-XXXXXX` (incidents), `ERR-XXXXXX` (errors; six Crockford characters rather than the four in the `00` §3.3 example, so codes stay unique for the 90-day lookup window).

Audit columns follow `00` §6 and are listed once per table as "audit columns".

#### platform.outbox_events

The domain-event ledger (`00` §9.1 envelope, one column per field). Class: **append-only ledger**. Scope: system and staff (`outbox:read`). Retention: 400 days (`00` §9.2.5), then archived to R2 as JSON lines and deleted by `app_retention` with a receipt.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | UUIDv7 generated by `AppendOutbox`; the event ID and consumers' idempotency key; typed `evt` |
| type | text | no | check (`type ~ '^[a-z_]+\.[a-z_]+\.[a-z_]+$'`) | |
| version | int | no | check (`version >= 1`) | |
| producer_module | text | no | | Schema name |
| producer_release | text | no | | Git SHA of the deploy |
| aggregate_type | text | no | | |
| aggregate_id | uuid | no | | |
| aggregate_seq | bigint | no | check (`aggregate_seq >= 1`) | Allocated by `platform.append_outbox()` under `pg_advisory_xact_lock` on the aggregate |
| actor_kind | text | no | check in (`anonymous`,`practitioner`,`lab_member`,`staff`,`api_key`,`system`) | |
| actor_id | uuid | yes | | User or API key ID |
| actor_role | text | yes | | |
| actor_job | text | yes | check (`actor_kind <> 'system' or actor_job is not null`) | |
| tenant_id | uuid | yes | | `lab_org_id` for tenant events |
| subject_practitioner_id | uuid | yes | | |
| decision_record_id | uuid | yes | | |
| correlation_id | uuid | no | | |
| causation_id | uuid | yes | | |
| pii | text | no | check in (`none`,`pseudonymous`) | `personal` is rejected (`00` §9.1) |
| payload | jsonb | no | | Validated against the producer's registered zod schema before insert |
| is_urgent | boolean | no | default false | Triggers a post-commit relay nudge (§4.1) |
| occurred_at | timestamptz | no | | Domain time (`now()` of the command) |
| recorded_at | timestamptz | no | default `now()` | |

Constraints and indexes: `uq_outbox_events__aggregate` unique (`aggregate_type`, `aggregate_id`, `aggregate_seq`); `ix_outbox_events__recorded_at__id`; `ix_outbox_events__type__recorded_at`; `ix_outbox_events__tenant_id__recorded_at` (partial, not null); `ix_outbox_events__subject_practitioner_id__recorded_at` (partial, not null; used by E-49 export and Standing history rebuilds). Trigger: `outbox_events__append_only` (`platform.forbid_mutation()`); `app_retention` delete allowed only for rows older than 400 days whose archive receipt exists.

#### platform.outbox_pending

The relay's work queue, written in the same transaction as the event so the event ledger stays strictly insert-only (ADR-0003's `relayed_at` column is replaced by this table; §11 Q-26-2). Class: ephemeral. Scope: system only. Retention: row deleted once the event is handed to the queue.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| event_id | uuid | no | PK; FK `platform.outbox_events(id)` | |
| recorded_at | timestamptz | no | | Copied for ordering |
| available_at | timestamptz | no | default `now()` | Back-off after a failed hand-off |
| claimed_until | timestamptz | yes | | Relay lease; rows past their lease are reclaimed |
| claim_token | uuid | yes | | |
| relay_attempts | int | no | default 0 | Alert at `platform.relay_attempts_alert` |

Index: `ix_outbox_pending__available_at__recorded_at`.

#### platform.consumer_receipts

One row per (consumer, event) once the consumer has acted or given up. Class: mutable (status only). Scope: system and staff (`outbox:read`). Retention: 400 days, matching the outbox.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| consumer | text | no | check (`consumer ~ '^[a-z_]+\.[a-z_.]+$'`) | `<module>.<handler>`; webhook processors use `<module>.webhook.<provider>` |
| event_id | uuid | no | | `outbox_events.id` or `webhook_inbox.id` |
| source | text | no | check in (`outbox`,`webhook_inbox`) | |
| aggregate_type | text | yes | | Copied for the ordering guard |
| aggregate_id | uuid | yes | | |
| aggregate_seq | bigint | yes | | |
| status | text | no | check in (`failing`,`processed`,`dead`,`replay_requested`) | |
| attempts | int | no | default 0 | Failed attempts only |
| last_error_code | text | yes | | `AppError.code` |
| last_error_ref | text | yes | | `ERR-…` |
| first_failed_at | timestamptz | yes | | |
| processed_at | timestamptz | yes | check (`status <> 'processed' or processed_at is not null`) | |
| dead_at | timestamptz | yes | | |
| replay_requested_by | uuid | yes | | Staff user |
| replay_requested_at | timestamptz | yes | | |
| audit columns | | | | |

Indexes: `uq_consumer_receipts__consumer__event_id`; `ix_consumer_receipts__status` (partial, `status in ('failing','dead','replay_requested')`); `ix_consumer_receipts__consumer__aggregate` on (`consumer`, `aggregate_type`, `aggregate_id`, `aggregate_seq`).

#### platform.job_runs

Every job execution with its outcome (ADR-0003 calls this `jobs.runs`; the schema is `platform`). Class: append-mostly (a run row is inserted at start and updated once at finish). Scope: staff (`jobs:read`). Retention: 400 days.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `job` |
| job_name | text | no | check (`job_name ~ '^[a-z_]+\.[a-z_]+$'`) | `<schema>.<verb_noun>` |
| trigger_kind | text | no | check in (`cron`,`event`,`manual`,`workflow_step`,`after_commit`) | |
| schedule_id | uuid | yes | FK `platform.schedules(id)` | |
| idempotency_key | text | no | | e.g. scheduled slot `2026-10-16T09:00Z`, event ID, workflow step key |
| attempt | int | no | default 1 | |
| workflow_instance_id | text | yes | | Cloudflare Workflow instance |
| step_key | text | yes | | |
| status | text | no | check in (`running`,`succeeded`,`failed`,`skipped`,`timed_out`) | `skipped` = idempotent re-run found work already done |
| started_at | timestamptz | no | | |
| finished_at | timestamptz | yes | | |
| duration_ms | int | yes | | |
| input_summary | jsonb | no | default `'{}'` | IDs and counts only, no PII |
| output_summary | jsonb | no | default `'{}'` | |
| error_code | text | yes | | |
| error_ref | text | yes | | `ERR-…` |
| correlation_id | uuid | no | | |
| triggered_by_user_id | uuid | yes | | Manual runs |

Indexes: `uq_job_runs__job_name__idempotency_key__attempt`; `ix_job_runs__job_name__started_at`; `ix_job_runs__status` (partial, `status in ('running','failed','timed_out')`).

#### platform.schedules

Schedules declared in code (`jobs.ts` of each module) and mirrored here at deploy by `SyncSchedules`. Class: mutable aggregate. Scope: staff. Retention: lifetime.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `sch` |
| job_name | text | no | unique | |
| owner_module | text | no | | |
| cron_expression | text | no | | 5-field, UTC |
| is_enabled | boolean | no | default true | |
| environment_scope | text | no | check in (`production`,`all`) | Preview crons are disabled (`02` §4) |
| is_commitment_critical | boolean | no | default false | Pay runs, clock sweep, DR anchoring, retention, relay, dispatcher |
| max_runtime_seconds | int | no | | `timed_out` beyond this |
| heartbeat_ref | text | yes | | Better Stack heartbeat ID |
| declared_in_release | text | no | | |
| last_run_id | uuid | yes | | |
| last_succeeded_at | timestamptz | yes | | |
| next_due_at | timestamptz | no | | Computed by the dispatcher |
| audit columns | | | | |

#### platform.webhook_inbox

Raw inbound provider payloads (`00` §14). Class: **append-only ledger** (processing state lives in `consumer_receipts`). Scope: staff (`webhooks:read`). Retention: per provider policy (`webhook_payload_<provider>`; Didit results follow the IDV evidence rule in D-08), then `app_retention` deletes with a receipt.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `whk` |
| provider | text | no | check in (`stripe`,`didit`,`resend`,`better_stack`,`documenso`,`cal_com`,`help_scout`) | Supabase auth hooks are not stored (they carry OTPs; `10_identity_access.md` §4.1) |
| endpoint | text | no | | Route that received it |
| provider_event_id | text | yes | | |
| provider_event_type | text | yes | | |
| signature_valid | boolean | no | | Verified before parsing |
| signature_scheme | text | no | | e.g. `stripe-v1`, `svix` |
| raw_body_sha256 | char(64) | no | | Plain SHA-256 of the exact bytes received |
| payload | jsonb | yes | check (`signature_valid or payload is null`) | Parsed body; null for invalid signatures (counted, not trusted); may contain personal data (**pii:sensitive** for IDV) |
| headers | jsonb | no | default `'{}'` | Allowlisted, non-secret headers only |
| lab_org_id | uuid | yes | | When attributable to a tenant |
| recorded_at | timestamptz | no | default `now()` | |

Indexes: `uq_webhook_inbox__provider__provider_event_id` unique where `provider_event_id is not null` (duplicates are acknowledged with 200 and not re-inserted); `ix_webhook_inbox__provider__recorded_at`. Trigger: `webhook_inbox__append_only`.

#### platform.idempotency_keys

Client-supplied keys for retried commands (`00` §8.5, lab API `Idempotency-Key`). Class: ephemeral. Scope: system only. Retention: 24 h (`platform.idempotency_ttl_hours`).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| scope | text | no | | `user:<id>`, `api_key:<id>` or `system` |
| command | text | no | | e.g. `pay.ApprovePayRun` |
| key | text | no | check (`char_length(key) between 8 and 255`) | |
| request_sha256 | char(64) | no | | Hash of the canonical input |
| status | text | no | check in (`in_progress`,`completed`) | |
| response | jsonb | yes | | Serialised `Result`; no PII beyond what the caller already sees |
| response_status | int | yes | | HTTP status for the lab API |
| created_at | timestamptz | no | default `now()` | |
| completed_at | timestamptz | yes | | |
| expires_at | timestamptz | no | | |

Index: `uq_idempotency_keys__scope__command__key`.

#### platform.reference_codes

Error references shown on S-07 and in every error response (`AppError.refCode`), so support can find the correlation ID from a code the user reads out. Class: ephemeral. Scope: staff (`support:read`). Retention: 90 days.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| code | text | no | unique; check (`code ~ '^ERR-[0-9A-HJKMNP-TV-Z]{6}$'`) | Crockford |
| kind | text | no | check in (`error`) | Reserved for future kinds |
| correlation_id | uuid | no | | Also the Sentry tag |
| page_id | text | yes | | Blueprint ID |
| component | text | yes | | Section that failed (S-07 section variant) |
| error_code | text | no | | `AppError.code` |
| http_status | int | no | | |
| actor_kind | text | yes | | |
| recorded_at | timestamptz | no | default `now()` | |
| expires_at | timestamptz | no | | |

Written in its own short transaction (never inside the failed one).

#### platform.audit_log

Access and action log (Ops §0.3 audit drawer, A-29 Access log, L-19). Class: **append-only ledger**, range-partitioned by month on `recorded_at`. Scope: staff by grant; tenant slice for lab `audit:read`; own entries for users (E-50 security events). Retention: `platform.audit_retention_years` (L-19 states "kept N years regardless of content deletion"; placeholder 7), then whole partitions dropped by `app_retention` with a receipt.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK (`id`, `recorded_at`) | `aud` |
| recorded_at | timestamptz | no | default `now()`; partition key | |
| actor_kind | text | no | check in (`anonymous`,`practitioner`,`lab_member`,`staff`,`api_key`,`system`) | |
| actor_user_id | uuid | yes | | |
| actor_staff_member_id | uuid | yes | | For staff rows (display name resolved at read time through IAM, so a renamed or erased staff name is not frozen here) |
| actor_role | text | yes | | Role code under which the action was allowed |
| actor_api_key_id | uuid | yes | | |
| actor_job | text | yes | | |
| access_grant_id | uuid | yes | | Grant that authorised a staff action (A-29) |
| action | text | no | check in (`view`,`view_masked`,`reveal_pii`,`search`,`export`,`download`,`upload`,`create`,`edit`,`publish`,`delete`,`permission_change`,`config_change`,`flag_change`,`login`,`logout`,`key_use`,`webhook_received`,`retention_execute`) | Matches L-19's action filter |
| object_type | text | no | | e.g. `standard_version`, `item`, `delivery_batch`, `user`, `api_key`, `access_grant` |
| object_id | uuid | yes | | |
| object_ref | text | yes | | Human ref if any (`BT-…`) |
| lab_org_id | uuid | yes | | Tenant affected (null for non-tenant objects) |
| project_id | uuid | yes | | |
| subject_practitioner_id | uuid | yes | | |
| subject_user_id | uuid | yes | | For account-security events (E-50) |
| purpose_code | text | yes | check in (`verification`,`payment`,`legal_request`,`safety`,`project_support`,`security_review`,`support_request`,`incident`,`break_glass`,`appeal_review`,`audit`); check (`action <> 'reveal_pii' or purpose_code is not null`) | Ops §0.8 purposes; L-19 shows it as the reason for staff access |
| justification_ref | text | yes | | Ticket or request reference |
| result | text | no | check in (`success`,`denied`) | |
| denial_code | text | yes | check (`result = 'success' or denial_code is not null`) | |
| ip_region | text | yes | | Country and region only (e.g. `US-NY`), from the edge; never the IP |
| correlation_id | uuid | no | | |
| decision_record_id | uuid | yes | | |
| client_visibility | text | no | check in (`none`,`visible`,`aggregate_only`); check (`client_visibility = 'none' or lab_org_id is not null`) | `visible` for staff and lab actions on tenant data; `aggregate_only` for practitioner item views (D-19) |
| details | jsonb | no | default `'{}'` | Registered schema per `action`/`object_type`; IDs, field names and counts only, never values or free text |
| details_schema_version | int | no | default 1 | |
| recorded_by | uuid | yes | | Same as `actor_user_id`; kept for the append-only column convention |

Indexes (per partition, created from the parent): `ix_audit_log__lab_org_id__recorded_at` (partial, `client_visibility <> 'none'`); `ix_audit_log__object_type__object_id__recorded_at`; `ix_audit_log__actor_user_id__recorded_at`; `ix_audit_log__subject_practitioner_id__recorded_at` (partial); `ix_audit_log__subject_user_id__recorded_at` (partial); `ix_audit_log__action__recorded_at` where `action in ('reveal_pii','export','permission_change')`. Trigger: `audit_log__append_only`. Partitions are created three months ahead by `pg_cron` (`platform.create_audit_partitions`).

#### platform.audit_daily_rollups

Per-tenant daily counts for the L-19 summary strip and the aggregated practitioner line ("Practitioners on project (aggregated): 412 item views"). Class: projection (rebuildable from `audit_log`). Scope: tenant `audit:read`, staff. Retention: same as the audit log.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| lab_org_id | uuid | no | | |
| project_id | uuid | yes | | |
| day_on | date | no | | UTC day |
| actor_kind | text | no | | |
| action | text | no | | |
| object_type | text | no | | |
| result | text | no | | |
| event_count | bigint | no | | |
| distinct_actor_count | int | no | | Suppressed in the UI below the small-n threshold for practitioner rows (`suppressSmallN`, threshold 5) |
| computed_at | timestamptz | no | | |

Index: `uq_audit_daily_rollups__key` unique (`lab_org_id`, `project_id`, `day_on`, `actor_kind`, `action`, `object_type`, `result`) with nulls not distinct.

#### platform.files

Metadata for every stored object (`00` §7.3 "files never in the database"). Class: mutable aggregate (status lifecycle). Scope: by `path_scope` (tenant, practitioner-private, staff-only, public). Retention: by `retention_policy_id`; row kept after object deletion with `deleted_at` and receipt.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `fil` |
| bucket | text | no | check in (`cv-documents`,`evidence`,`item-content`,`deliveries`,`statements`,`data-exports`,`identity-documents`,`attachments`,`audit-exports`,`certificates`,`public-assets`) | Supabase Storage buckets, all private except `public-assets` |
| object_path | text | no | | `t/<lab_org_id>/<schema>/<entity>/<id>/<file>`, `p/<practitioner_id>/…`, `s/<schema>/…`, `public/…` (`00` §4) |
| path_scope | text | no | check in (`tenant`,`practitioner`,`staff`,`public`) | |
| lab_org_id | uuid | yes | check (`(path_scope = 'tenant') = (lab_org_id is not null)`) | |
| practitioner_id | uuid | yes | check (`(path_scope = 'practitioner') = (practitioner_id is not null)`) | |
| owner_module | text | no | | Module that registered the file |
| owner_type | text | no | | e.g. `statement`, `evidence_item`, `item`, `data_export_request` |
| owner_id | uuid | no | | Polymorphic owner (`03` §6.5 note 8) |
| classification | text | no | check in (`public`,`internal`,`tenant_confidential`,`pii_direct`,`pii_sensitive`) | `00` §14 tags |
| access_permission | text | yes | check (`path_scope in ('practitioner','public') or access_permission is not null`) | Permission needed by lab users or staff, e.g. `content:read`, `deliveries:read`, `billing:read`, `evidence:read` |
| declared_mime_type | text | no | | From the uploader |
| sniffed_mime_type | text | yes | | Magic-byte detection at finalise |
| size_bytes | bigint | yes | check (`size_bytes >= 0`) | |
| max_size_bytes | bigint | no | | From `platform.max_upload_bytes.<bucket>` at registration |
| sha256 | char(64) | yes | | Computed at finalise; required for evidence and deliveries |
| original_filename | text | yes | check (`char_length(original_filename) <= 255`) | **pii:indirect** (CV file names often contain names); erased with the owner |
| status | text | no | check in (`pending_upload`,`uploaded`,`scanning`,`available`,`quarantined`,`rejected`,`deletion_pending`,`deleted`) | |
| scan_status | text | no | default `pending`, check in (`pending`,`clean`,`blocked`,`not_applicable`) | |
| scan_engine | text | yes | | `structural_v1` at MVP (§4.3) |
| scan_detail_code | text | yes | | e.g. `pdf_javascript`, `office_macro`, `mime_mismatch`, `archive_bomb` |
| retention_policy_id | uuid | yes | FK `platform.retention_policies(id)` | |
| retain_until | timestamptz | yes | | Computed from the policy and the owner's trigger date; recomputed when the trigger date becomes known |
| uploaded_by_user_id | uuid | yes | | |
| upload_expires_at | timestamptz | yes | | Signed upload URL lifetime |
| available_at | timestamptz | yes | | |
| deleted_at | timestamptz | yes | | |
| deletion_receipt_id | uuid | yes | FK `platform.deletion_receipts(id)` | |
| audit columns | | | | |

Constraints: `uq_files__bucket__object_path`; check `ck_files__prefix_matches_scope`: (`path_scope = 'tenant' and object_path like 't/' || lab_org_id::text || '/%'`) or (`path_scope = 'practitioner' and object_path like 'p/' || practitioner_id::text || '/%'`) or (`path_scope = 'staff' and object_path like 's/%'`) or (`path_scope = 'public' and object_path like 'public/%'`). Indexes: `ix_files__owner` on (`owner_module`, `owner_type`, `owner_id`); `ix_files__lab_org_id` (partial); `ix_files__practitioner_id` (partial); `ix_files__retain_until` where `status = 'available'`; `ix_files__status` where `status in ('pending_upload','uploaded','scanning','deletion_pending')`.

#### platform.retention_policies

The retention schedule (D-08): one versioned policy per data category. Class: **versioned document** (immutable once `published`). Scope: public read of published practitioner- and lab-visible fields (E-49, L-20, S-14); staff full. Retention: every version kept.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `ret` |
| category_code | text | no | check (`category_code ~ '^[a-z_]+$'`) | e.g. `identity_document`, `biometric_result`, `screening_recording`, `cv_document`, `qualification_answer`, `brief_submission`, `work_log`, `pay_record`, `tax_record`, `evidence_item`, `message`, `audit_log`, `outbox_event`, `webhook_payload_didit`, `analytics_event`, `data_export`, `tenant_item_content`, `tenant_delivery`, `session_context` |
| version_no | int | no | check (`version_no >= 1`) | |
| status | text | no | check in (`draft`,`published`,`superseded`) | |
| data_description | text | no | | |
| practitioner_label | text | yes | | E-49 "Data category" text |
| practitioner_example | text | yes | | E-49 "Example" |
| purpose_text | text | yes | | E-49 "Why we hold it" |
| visible_to_text | text | yes | | E-49 "Who can see it" |
| retain_days | int | yes | check (`retain_days is null or retain_days >= 0`) | Null = "for the life of the account" or until a trigger |
| trigger_basis | text | no | check in (`created`,`decision`,`account_deleted`,`placement_ended`,`sow_retention_end`,`last_activity`,`statutory_period_end`) | |
| legal_basis | text | no | | |
| is_provisional | boolean | no | default true | True until Legal closes D-08; E-49 labels provisional values "pending legal review" |
| is_practitioner_visible | boolean | no | default false | |
| is_lab_visible | boolean | no | default false | L-20 retention table |
| effective_from | timestamptz | yes | | |
| published_by | uuid | yes | | `legal_approver` |
| second_approver | uuid | yes | check (`second_approver is distinct from published_by`) | `data_owner` |
| decision_record_id | uuid | yes | | Publishing a retention change is consequential (it changes practitioner records' lifetime) |
| audit columns | | | | |

Constraints: `uq_retention_policies__category_code__version_no`; `uq_retention_policies__published` unique (`category_code`) where `status = 'published'`. Trigger: `retention_policies__immutable_after_publish`.

#### platform.retention_targets

Registry of what each category deletes and which module function does it (keeps erase logic inside the owning module, `00` §2). Seeded by each module's migration. Class: reference data. Scope: staff.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| category_code | text | no | | |
| owner_module | text | no | | |
| target_kind | text | no | check in (`table`,`bucket`,`partition`) | |
| target_name | text | no | | `profile.cv_documents`, bucket `cv-documents`, `platform.audit_log` |
| candidates_function | text | no | | e.g. `profile.retention_candidates(p_policy_id uuid, p_as_of timestamptz, p_limit int)` returning IDs |
| erase_function | text | no | | e.g. `profile.retention_erase(p_ids uuid[])`; `security definer`, owned by `app_retention` |
| erase_mode | text | no | check in (`delete`,`redact`,`object_delete`,`drop_partition`) | |
| batch_size | int | no | default 500 | |
| is_enabled | boolean | no | default true | |
| created_at | timestamptz | no | default `now()` | |

Index: `uq_retention_targets__category_code__target_name`.

#### platform.legal_holds

Suspends retention for a scope (litigation, regulator request, open case). Class: mutable aggregate. Scope: staff (`retention:configure`). Retention: 7 years after release.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `lgh` |
| scope_type | text | no | check in (`practitioner`,`lab_org`,`project`,`object`,`category`) | |
| scope_id | uuid | yes | check (`scope_type = 'category' or scope_id is not null`) | |
| category_codes | text[] | no | default `'{}'` | Empty = all categories in scope |
| reason_code | text | no | check in (`litigation`,`regulator_request`,`open_case`,`law_enforcement`,`internal_investigation`) | |
| reference | text | no | | Case or matter reference |
| status | text | no | check in (`active`,`released`) | |
| placed_by_staff_member_id | uuid | no | | `legal_approver` |
| placed_at | timestamptz | no | | |
| released_by_staff_member_id | uuid | yes | | |
| released_at | timestamptz | yes | | |
| audit columns | | | | |

Index: `ix_legal_holds__scope` on (`scope_type`, `scope_id`) where `status = 'active'`.

#### platform.deletion_receipts

Proof of every executed deletion or erasure (`00` §8.3). Class: **append-only ledger**. Scope: staff; tenant rows with `is_lab_visible` to lab `security:read` (L-20 certificates); subject rows to the practitioner (E-49 "Deleted on … with receipt ID"). Retention: permanent (contains no personal data).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `del` |
| ref | text | no | unique; check (`ref ~ '^DEL-[0-9A-HJKMNP-TV-Z]{6}$'`) | |
| kind | text | no | check in (`retention`,`account_deletion`,`tenant_content_deletion`,`privacy_request`,`outbox_archive`,`manual_legal`) | |
| category_code | text | yes | | |
| policy_id | uuid | yes | FK `platform.retention_policies(id)` | |
| retention_target_id | uuid | yes | FK `platform.retention_targets(id)` | |
| owner_module | text | no | | |
| subject_practitioner_id | uuid | yes | | |
| lab_org_id | uuid | yes | | |
| executed_at | timestamptz | no | | |
| job_run_id | uuid | yes | | |
| row_count | bigint | no | default 0 | |
| object_count | bigint | no | default 0 | |
| bytes_deleted | bigint | no | default 0 | |
| scope_digest_sha256 | char(64) | no | | SHA-256 over the sorted deleted IDs, so a later audit can confirm what was covered without keeping the data |
| certificate_file_id | uuid | yes | | Lab deletion certificate PDF (C16, L-20) |
| is_lab_visible | boolean | no | default false | |
| is_practitioner_visible | boolean | no | default false | |
| recorded_at | timestamptz | no | default `now()` | |
| recorded_by | uuid | yes | | |

Trigger: `deletion_receipts__append_only`. Insert function `platform.record_deletion_receipt(...)` is `security definer`, executable by `app_retention` and by writer roles (kernel addition, §11 Q-26-1).

#### platform.sla_definitions

The clock catalogue (Ops §0.4: `SLA-APP-DECIDE`, `SLA-CRED-VERIFY`, `SLA-QUAL-RESULT`, `SLA-CHALLENGE`, `SLA-APPEAL`, `SLA-NOTICE`, `SLA-RULE-GRACE`, `SLA-PAY-RUN`, `SLA-HOLD-REVIEW`, `SLA-RELEASE`, `SLA-DISPUTE`, `SLA-WELFARE`, `SLA-SUPPORT-HUMAN`, plus proposed `SLA-BREAK-GLASS-REVIEW`). Class: **versioned document**. Scope: authenticated read (pages explain clocks); staff write via migration with a 25 sign-off reference. Retention: every version kept.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `sld` |
| clock_code | text | no | check (`clock_code ~ '^SLA-[A-Z-]+$'`) | |
| version_no | int | no | | |
| status | text | no | check in (`draft`,`active`,`superseded`) | |
| name | text | no | | |
| starts_on | text | no | | Plain description ("Appeal submitted") |
| stops_on | text | no | | ("Independent reviewer's decision DR") |
| unit | text | no | check in (`business_days`,`business_hours`,`hours`,`calendar_days`,`same_day`) | |
| target_parameter_key | text | no | | e.g. `C4.appeal_sla_business_days`, `ops.challenge_sla_business_days`; resolved by `getParameter` at start |
| at_risk_fraction_bps | int | no | default 8000, check (`at_risk_fraction_bps between 1 and 9999`) | At-risk when this share of the target has elapsed ("Due in 1 bd" state) |
| calendar_rule | text | no | check in (`contracting_entity`,`practitioner_residence`,`lab_org`,`fixed`) | Default `contracting_entity` (`00` §7.2) |
| fixed_calendar_id | uuid | yes | FK `platform.business_calendars(id)`; check (`calendar_rule <> 'fixed' or fixed_calendar_id is not null`) | |
| allowed_pause_reasons | text[] | no | default `'{}'` | e.g. `{waiting_for_practitioner_documents}`; empty = never pausable |
| commitment_ids | text[] | no | | e.g. `{C4}` |
| owner_module | text | no | | Only this module's commands may start or stop it |
| practitioner_page_id | text | yes | | E-05, E-42… |
| ledger_metric_key | text | yes | | `LG-*` |
| signoff_ref | text | yes | | 25 `commitment_signoffs` ID for C-linked clocks (A-27) |
| effective_from | timestamptz | yes | | |
| audit columns | | | | |

Constraints: `uq_sla_definitions__clock_code__version_no`; `uq_sla_definitions__active` unique (`clock_code`) where `status = 'active'`. Trigger: immutable after `active`.

#### platform.sla_clocks

One clock per (definition, subject). Class: mutable aggregate. Scope: owner module's subject visibility rules (practitioner sees clocks on their own subjects; lab sees tenant clocks; staff by grant). Retention: 7 years (Ledger audit window and appeals history).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `clk` |
| definition_id | uuid | no | FK `platform.sla_definitions(id)` | Version pinned at start |
| clock_code | text | no | | Denormalised for queries |
| owner_module | text | no | | |
| subject_type | text | no | | e.g. `appeal`, `application`, `hold`, `pay_run`, `ticket` |
| subject_id | uuid | no | | |
| lab_org_id | uuid | yes | | |
| subject_practitioner_id | uuid | yes | | |
| calendar_id | uuid | yes | FK `platform.business_calendars(id)`; check (`unit not in business units or calendar_id is not null`, enforced in domain) | |
| status | text | no | check in (`running`,`paused`,`breached`,`stopped`) | |
| target_value | int | no | check (`target_value >= 0`) | Parameter value snapshot at start (later parameter changes do not move running clocks) |
| target_unit | text | no | | Copied from the definition |
| parameter_version_ref | text | no | | Version of the parameter used (re-explainability, `00` §12.3) |
| started_at | timestamptz | no | | |
| start_decision_record_id | uuid | yes | | When the start is itself a decision |
| due_at | timestamptz | no | | Recomputed on resume |
| paused_at | timestamptz | yes | check (`(status = 'paused') = (paused_at is not null)`) | |
| paused_reason | text | yes | | |
| paused_total_seconds | bigint | no | default 0 | Business-time seconds excluded |
| is_at_risk | boolean | no | default false | |
| at_risk_at | timestamptz | yes | | |
| breached_at | timestamptz | yes | check (`status <> 'breached' or breached_at is not null`) | |
| stopped_at | timestamptz | yes | | |
| outcome | text | yes | check in (`met`,`missed`); check (`(status = 'stopped') = (outcome is not null)`) | `missed` whenever `breached_at` is set |
| stop_reason | text | yes | | e.g. `decided`, `withdrawn_by_practitioner`, `superseded` |
| breach_explanation_code | text | yes | | |
| breach_explained_at | timestamptz | yes | | |
| audit columns | | | | |

Constraints: `uq_sla_clocks__open_subject` unique (`clock_code`, `subject_type`, `subject_id`) where `status <> 'stopped'`; check `ck_sla_clocks__missed_if_breached` (`breached_at is null or outcome is distinct from 'met'`). Indexes: `ix_sla_clocks__status__due_at` where `status in ('running','breached')` (sweep, A-01); `ix_sla_clocks__subject` on (`subject_type`, `subject_id`); `ix_sla_clocks__subject_practitioner_id` (partial); `ix_sla_clocks__lab_org_id` (partial).

#### platform.sla_clock_events

Append-only history of every clock transition. Class: **append-only ledger**. Scope: as the clock. Retention: as the clock.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| clock_id | uuid | no | FK `platform.sla_clocks(id)` | |
| event_type | text | no | check in (`started`,`paused`,`resumed`,`at_risk`,`breached`,`stopped`,`breach_explained`) | |
| reason_code | text | yes | check (`event_type not in ('paused','breach_explained') or reason_code is not null`) | |
| note | text | yes | check (`char_length(note) <= 500`) | Breach explanation footnote for the Ledger (Ops §0.4); content lint forbids personal data |
| decision_record_id | uuid | yes | check (`event_type not in ('paused','resumed') or decision_record_id is not null`) | Pauses and resumes are DRs (`00` §12.2) |
| due_at_after | timestamptz | yes | | |
| actor_kind | text | no | | |
| actor_id | uuid | yes | | |
| recorded_at | timestamptz | no | default `now()` | |
| recorded_by | uuid | yes | | |

Index: `ix_sla_clock_events__clock_id__recorded_at`. Trigger: `sla_clock_events__append_only`.

#### platform.business_calendars · platform.business_calendar_holidays

Jurisdiction calendars for business-day clocks. Class: reference data (holidays added yearly). Scope: authenticated read. Retention: lifetime.

`platform.business_calendars`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| code | text | no | unique | e.g. `US-FED`, `GB-ENG`, `PT` |
| name | text | no | | |
| time_zone | text | no | | IANA; day boundaries for this calendar |
| weekend_isodows | int[] | no | default `'{6,7}'` | |
| business_hours_start | time | no | default `'09:00'` | For `business_hours` units |
| business_hours_end | time | no | default `'17:00'` | |
| status | text | no | check in (`active`,`retired`) | |
| audit columns | | | | |

`platform.business_calendar_holidays`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| calendar_id | uuid | no | FK `platform.business_calendars(id)` | |
| holiday_on | date | no | | Civil date in the calendar's time zone |
| name | text | no | | |
| source | text | no | | e.g. "OPM 2027 schedule" |
| created_at | timestamptz | no | default `now()` | |

Index: `uq_business_calendar_holidays__calendar_id__holiday_on`. A missing next-year holiday list raises an ops alert on 1 November (`platform.check_calendar_coverage`).

#### platform.feature_flags · platform.feature_flag_versions

Release gates, kill switches and experiments, evaluated server-side (SSR and JS-off safe). Class: mutable header + **append-only** versions. Scope: staff; evaluation results are returned to callers, never the rules. Retention: lifetime.

`platform.feature_flags`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `flg` |
| key | text | no | unique; check (`key ~ '^[a-z_]+\.[a-z_]+$'`) | `<schema>.<feature_snake>` (`00` §6), e.g. `iam.lab_sso`, `labs.workflow_designer` |
| owner_module | text | no | | |
| kind | text | no | check in (`release`,`kill_switch`,`experiment`,`ops`) | |
| description | text | no | | |
| current_version_no | int | no | default 1 | |
| archived_at | timestamptz | yes | | Archived flags evaluate to their last default and fail CI if still referenced |
| audit columns | | | | |

`platform.feature_flag_versions`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| flag_id | uuid | no | FK `platform.feature_flags(id)` | |
| version_no | int | no | | |
| rules | jsonb | no | | `FlagRulesV1`: `default` (bool or variant), per-environment overrides, `actor_kinds`, `lab_org_ids`, `user_ids` (staff and named testers only), `rollout_bps`, `variants` with `weight_bps` |
| rules_schema_version | int | no | default 1 | |
| reason | text | no | check (`char_length(reason) between 5 and 500`) | |
| set_by_user_id | uuid | no | | |
| recorded_at | timestamptz | no | default `now()` | |

Index: `uq_feature_flag_versions__flag_id__version_no`. Trigger: append-only.

#### platform.config_parameters · platform.config_parameter_versions

Operational "N values" (`00` §12.3): every number a module reads that is not a commitment parameter (`work.idle_hold_minutes`, `iam.otp_ttl_seconds`, `platform.signed_url_ttl_seconds` …). Class: mutable header + **append-only** versions. Scope: authenticated read of `is_public` parameters (UI copy renders them); staff otherwise. Retention: lifetime.

`platform.config_parameters`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `cfg` |
| key | text | no | unique; check (`key ~ '^[a-z_]+\.[a-z0-9_.]+$' and key !~ '^C[0-9]+\.'`) | C-prefixed keys live in 25 and are rejected here |
| owner_module | text | no | | |
| value_type | text | no | check in (`int`,`bigint`,`bool`,`text`,`seconds`,`bps`,`money`,`json`) | |
| unit | text | yes | | e.g. `minutes`, `days` |
| description | text | no | | |
| constraints | jsonb | no | default `'{}'` | `min`, `max`, `allowed` |
| is_public | boolean | no | default false | Readable by pages for copy |
| is_consequential | boolean | no | default false | Changes practitioner money or access (e.g. idle hold, rework cap) → DR on change |
| requires_two_person | boolean | no | default false | |
| current_version_no | int | no | default 1 | |
| audit columns | | | | |

`platform.config_parameter_versions`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| parameter_id | uuid | no | FK `platform.config_parameters(id)` | |
| version_no | int | no | | |
| value | jsonb | no | | Validated against `value_type` and `constraints` |
| effective_from | timestamptz | no | | May be in the future (scheduled change) |
| reason | text | no | check (`char_length(reason) between 5 and 500`) | |
| set_by_user_id | uuid | no | | |
| second_approver_user_id | uuid | yes | check (`second_approver_user_id is distinct from set_by_user_id`) | |
| decision_record_id | uuid | yes | | Required when `is_consequential` (domain) |
| recorded_at | timestamptz | no | default `now()` | |

Indexes: `uq_config_parameter_versions__parameter_id__version_no`; `ix_config_parameter_versions__parameter_id__effective_from`. Trigger: append-only.

#### platform.countries · platform.currencies · platform.languages

Reference data seeded by migration; changes by migration only. Class: reference data. Scope: public read.

| Table | Columns (all `not null` unless noted) |
|---|---|
| `platform.countries` | `id uuid PK`, `code char(2) unique` (ISO 3166-1 alpha-2), `name text`, `region_group text` (Ledger `country_group` scope, e.g. `north_america`, `eu_eea`, `south_asia`), `default_currency char(3)` FK by code, `default_calendar_id uuid` null FK, `is_active boolean`. Eligibility lives in 12 (`jurisdiction_eligibility`), never here |
| `platform.currencies` | `id uuid PK`, `code char(3) unique` (`check (code ~ '^[A-Z]{3}$')`), `name text`, `minor_units smallint` (`check (minor_units between 0 and 4)`), `is_active boolean` |
| `platform.languages` | `id uuid PK`, `code text unique` (BCP 47), `name text`, `native_name text`, `is_ui_locale boolean` (only `en` at v1, `00` §13) |

#### platform.search_documents

The full-text index (`02` row 28: Postgres FTS + `pg_trgm`). Class: projection (rebuildable by asking owning modules to re-index). Scope: by `visibility`. Retention: removed when the source is retired or deleted.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `sdc` |
| doc_type | text | no | check in (`engagement_listing`,`field_page`,`help_article`,`guide`,`legal_document`,`ledger_metric`,`research_article`,`standard_clause`,`lab_issue`,`delivery_batch`,`project`,`ops_queue_item`) | |
| source_module | text | no | | |
| source_type | text | no | | |
| source_id | uuid | no | | |
| source_version | int | no | default 1 | Stale writes (lower version) are ignored |
| visibility | text | no | check in (`public`,`tenant`,`staff`,`practitioner`) | |
| lab_org_id | uuid | yes | check (`(visibility = 'tenant') = (lab_org_id is not null)`) | |
| required_permission | text | yes | check (`visibility in ('public','practitioner') or required_permission is not null`) | e.g. `content:read` for standard clauses |
| locale | text | no | default `'en'` | |
| title | text | no | check (`char_length(title) <= 300`) | |
| body_text | text | no | check (`char_length(body_text) <= 20000`) | Searchable text; **no personal data** (owning modules index pseudonyms and refs only) |
| url_path | text | no | | Route to open |
| field_ids | uuid[] | no | default `'{}'` | Facet |
| tags | text[] | no | default `'{}'` | |
| tsv | tsvector | no | generated always as (`setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', body_text), 'B')`) stored | |
| published_at | timestamptz | yes | | |
| updated_at | timestamptz | no | | |

Indexes: `uq_search_documents__source` unique (`source_module`, `source_type`, `source_id`, `locale`); `ix_search_documents__tsv` GIN; `ix_search_documents__title_trgm` GIN (`title gin_trgm_ops`); `ix_search_documents__visibility__lab_org_id`.

#### platform.analytics_consents

Consent state for first-party analytics (D-22, S-17). Class: **append-only ledger** (latest row per subject wins). Scope: own subject; staff `analytics:read`. Retention: 3 years after the last row (consent evidence).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| subject_kind | text | no | check in (`user`,`device`) | `device` for signed-out visitors (first-party cookie ID) |
| subject_sha256 | char(64) | no | | Keyed hash of the user ID or device ID |
| surface | text | no | check in (`marketing`,`app`,`labs`,`ops`) | |
| state | text | no | check in (`granted`,`denied`,`withdrawn`) | |
| policy_document_version_id | uuid | no | | 23 `legal_document_versions` ID of S-17 shown |
| recorded_at | timestamptz | no | default `now()` | |

Index: `ix_analytics_consents__subject_sha256__recorded_at`. Trigger: append-only.

#### platform.analytics_events

A short-lived outbound buffer: events are validated here, forwarded to PostHog, then deleted. Nothing in the Ledger reads it (`02` trap 9). Class: ephemeral. Scope: system only. Retention: deleted `platform.analytics_buffer_days` (7) after `forwarded_at`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| name | text | no | check (`name ~ '^[a-z0-9_]+\.[a-z0-9_]+\.[a-z0-9_]+$'`) | `<area>.<page_or_component>.<event>` (`00` §6) |
| page_id | text | yes | | Blueprint ID |
| distinct_sha256 | char(64) | no | | Keyed hash (`ANALYTICS_ID_PEPPER`); never an email or user ID in clear |
| session_sha256 | char(64) | yes | | |
| actor_kind | text | no | | |
| environment | text | no | check in (`preview`,`production`) | |
| properties | jsonb | no | default `'{}'` | Validated by the registered schema for `name` |
| properties_schema_version | int | no | | |
| consent_basis | text | no | check in (`consented`,`aggregate_only`) | `aggregate_only` events carry no distinct ID downstream (strictly necessary counters such as dead-end rate) |
| occurred_at | timestamptz | no | | |
| forwarded_at | timestamptz | yes | | |
| forward_batch_id | uuid | yes | | |

Index: `ix_analytics_events__forwarded_at` (partial, null).

#### platform.tenant_security_profiles

Tenant-specific facts for L-20 and the portal footer line. Class: mutable aggregate (partly projection). Scope: tenant `security:read`; staff. Retention: tenant lifetime.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| lab_org_id | uuid | no | unique; FK `labs.lab_orgs(id)` | Created on first L-20 read or by `SetTenantSecurityProfile` |
| data_region | text | no | | e.g. `us-east-1` (`02` §3.1); per-tenant pinning is a v1+ trigger (`00` §4) |
| storage_region | text | no | | |
| security_contact_staff_member_id | uuid | yes | | L-20 "Named security contact" (read through IAM) |
| last_security_review_on | date | yes | | Footer "Last security review <date>" |
| open_findings_count | int | no | default 0 | Projection from `security_findings` |
| incident_state | text | no | default `none`, check in (`none`,`investigating`,`affected`) | Projection from `incidents` |
| audit columns | | | | |

#### platform.security_assessments · platform.security_findings

Platform-wide assessments (pen tests, readiness reviews) and findings with tenant impact. Class: mutable aggregate. Scope: staff; lab sees assessment summaries and the count of findings affecting them. Retention: 7 years.

`platform.security_assessments`: `id uuid PK`, `kind text check in ('pen_test','soc2_readiness','vulnerability_scan','dependency_audit')`, `performed_on date`, `performed_by text` (firm), `scope text`, `summary_file_id uuid null` (bucket `attachments`, `s/` prefix; shared on request), `status text check in ('planned','completed')`, audit columns.

`platform.security_findings`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `sfd` |
| assessment_id | uuid | yes | FK `platform.security_assessments(id)` | |
| source | text | no | check in (`pen_test`,`dependency_alert`,`responsible_disclosure`,`internal`) | S-21 disclosures land here |
| severity | text | no | check in (`critical`,`high`,`medium`,`low`) | |
| title | text | no | check (`char_length(title) <= 200`) | Never contains tenant data |
| status | text | no | check in (`open`,`mitigated`,`resolved`,`accepted`) | |
| affected_scope | text | no | check in (`all_tenants`,`listed`,`none`) | |
| affected_lab_org_ids | uuid[] | no | default `'{}'` | |
| discovered_on | date | no | | |
| due_on | date | no | | `discovered_on` + `platform.vuln_fix_days_<severity>` (critical 3 days ≈ 72 h, high 14 days; `01` §3.1) |
| resolved_on | date | yes | | |
| audit columns | | | | |

#### platform.incidents · platform.incident_updates · platform.maintenance_windows

Service state for S-07 (incident card), S-08 (maintenance) and S-12 (status page, v1). Incidents and maintenance are authored in Better Stack and mirrored here through its webhook (one place to write, two places to read). Class: incidents and windows mutable; updates **append-only**. Scope: public read of `public` fields; tenant read of `affected_lab_org_ids` rows for L-20. Retention: 3 years.

`platform.incidents`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `inc` |
| ref | text | no | unique; check (`ref ~ '^INC-[0-9A-HJKMNP-TV-Z]{6}$'`) | |
| provider_incident_id | text | yes | unique | Better Stack ID |
| title | text | no | check (`char_length(title) <= 200`) | |
| status | text | no | check in (`investigating`,`identified`,`monitoring`,`resolved`) | |
| impact | text | no | check in (`none`,`minor`,`major`,`critical`) | |
| affected_components | text[] | no | check (`affected_components <@ array['sign_in','workspace','work_log','pay_pages','notifications','pay_runs','client_portal','deliveries_api','data_downloads','public_site']`) | S-12 component list |
| what_it_means | text | no | check (`char_length(what_it_means) <= 500`) | "Pay is not affected" / "Work log time lost will be credited" (S-12) |
| work_log_credit | boolean | no | default false | When true, 15 credits Work log time for the window (D-35 automatic credit) |
| affects_tenant_data | boolean | no | default false | |
| affected_lab_org_ids | uuid[] | no | default `'{}'` | Drives L-20 incident status and breach-window notices |
| started_at | timestamptz | no | | |
| resolved_at | timestamptz | yes | check (`(status = 'resolved') = (resolved_at is not null)`) | |
| lock_version | int | no | default 0 | plus audit columns |

`platform.incident_updates`: `id uuid PK`, `incident_id uuid FK`, `status text` (same check), `body text check (char_length(body) <= 2000)`, `provider_update_id text null unique`, `recorded_at timestamptz`, `recorded_by uuid null`; trigger append-only.

`platform.maintenance_windows`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `mnt` |
| provider_ref | text | yes | unique | |
| title | text | no | | |
| status | text | no | check in (`scheduled`,`in_progress`,`overrunning`,`completed`,`cancelled`) | |
| starts_at | timestamptz | no | | |
| ends_at | timestamptz | no | check (`ends_at > starts_at`) | |
| expected_end_at | timestamptz | no | | Updated when overrunning (S-08 "New estimate 05:00") |
| affected_components | text[] | no | | |
| affected_hosts | text[] | no | check (`affected_hosts <@ array['app','labs','ops','api']`) | Marketing and legal pages are never in a window (S-08) |
| announce_from | timestamptz | no | | `starts_at - platform.maintenance_notice_hours` (72) |
| deadline_shift_seconds | int | no | default 0 | Brief deadlines in the window move by this much (S-08); 15 consumes `platform.incident.updated` |
| audit columns | | | | |
