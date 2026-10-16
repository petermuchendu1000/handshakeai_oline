# 26 · Platform

*Module 26 · Code PLT · Schema `platform` · Owner: founder (architecture) · Status: draft (integration round 1 applied per `35_integration_resolutions.md`) · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | Supabase Postgres (`pg_cron`, full-text search, `pg_trgm`) and Storage; Cloudflare Cron Triggers, Queues, Workflows, KV, R2 and Browser Rendering (ADR-0020, which supersedes ADR-0003; ADR-0002; ADR-0028); Doppler-held KEKs and signing keys (ADR-0017, ADR-0018); Better Stack (status page, heartbeats, incident webhooks; ADR-0030); PostHog EU (analytics sink only; ADR-0008, ADR-0029); Sentry (error sink, second alert channel); 10 IAM (actor context and RLS helpers); 25 Ops (query `ops.GetCommitmentParameter` for C-prefixed parameters, sign-off references for clock definitions); 13 Labs (query `labs.ListProjects` for tiers on L-20); 23 Content (queries for diligence documents and subprocessors on L-20, S-17 policy version for consent); 17 Pay (query `pay.ListUpcomingPayRuns` for the maintenance guard and the S-12 pay-runs panel); events for the L-20 projection and integrity incidents (§5.4) |
| Depended on by (downstream) | Every module (SK): outbox, consumer receipts, `RecordAudit`, SLA clock commands, `RegisterUpload`/`IssueSignedUrl`, idempotency keys, `getParameter`, flags, search indexing, analytics, deletion receipts. 20 Open Ledger reads the clock-outcome reporting view (never subscribes, `35` R-033); consumers of `platform.*` events are listed in §5.3 as generated from their own §5.4 tables (`35` R-032); 19, 20 and 21 use the signing-key registry (`ArtifactSigner`, R-079) |
| Commitments enforced | C4, C2, C3, C5, C7, C8, C10, C14 SLA clocks that pause only with a DR and an allowed reason and cannot be silenced · C5 pay-day heartbeat (H2), composite critical-schedules heartbeat (H3) and maintenance guard · C6 one clock history feeding the Ledger; S-12 timeliness uses the Ledger definition · C9 no session replay, no keystroke or pointer telemetry, property allowlists · C15 retention schedule executed with deletion receipts, minimal analytics with consent · C16 tenant audit log that includes staff access, storage segregation by tenant prefix, tenant security status (L-20) |
| Blueprint pages | Primary: L-19, L-20, S-06, S-07, S-08, S-12 · Contributes: A-01 (at-risk clocks), A-29 (Access log tab), E-49 (retention schedule, deletion receipts), the audit trail drawer on every ops detail page (Ops §0.3), global search in the lab and ops headers, every page (flags, error references, incident card) |
| Decisions referenced | D-07, D-08, D-14, D-19, D-22, D-35, D-39, D-43, D-58, D-64, D-73, D-82 |

## 1. Purpose

Platform is the shared kernel: the small set of generic capabilities every module uses so that no module reinvents them and every promise has one mechanical implementation. It owns the transactional outbox and idempotent consumers; job runs and schedules; the append-only audit log with its tenant-visible slice (L-19); files and their classification, scanning and signed access; SLA clocks with business calendars; retention execution with deletion receipts and legal holds; full-text search; first-party, consent-gated analytics; feature flags; operational configuration parameters; reference data (countries, currencies, languages); error reference codes; idempotency keys; the raw inbound-webhook inbox; tenant security status (L-20); and incidents and maintenance windows for the system pages (S-07, S-08, S-12).

Platform makes no business decisions. It never decides what a clock's target is (25 owns commitment parameters, Ops owns operational ones), what may be deleted (Legal owns the retention schedule, D-08; each module owns its erase function), or what a figure means (20 Open Ledger). It never reads other modules' tables: modules push into it through kernel functions inside their own transactions.

### 1.1 Responsibilities

- **Outbox and delivery:** `AppendOutbox` inside the producer's transaction; the relay; per-consumer idempotent receipts; per-aggregate ordering guard; retries, dead letters and replay (`00` §9).
- **Jobs:** the single minute dispatcher over `platform.schedules`; `job_runs` for every run (no-op runs of short-cadence jobs rolled up, `35` R-139); the composite critical-schedules heartbeat and the monitor allocation (ADR-0030); two-phase release sync and the deploy guard (ADR-0032).
- **Audit:** `RecordAudit` for access and actions (views of client data, PII reveals, exports, downloads, permission and config changes, logins, key use); the client-visible slice and daily rollups for L-19; signed audit exports (Ops §0.3).
- **Files:** registration, direct-to-storage upload, hashing, type sniffing and structural scanning, classification by storage prefix, signed URLs after an RLS-checked read, `age` encryption of `pii:sensitive` objects with a decrypting read path, deletion with receipts; the bucket catalogue (ADR-0007, `35` R-093); the only holder of the Supabase Storage admin key (`StorageAdminPort`, ADR-0016).
- **SLA clocks:** definitions (Ops §0.4 catalogue), clocks per subject, start, pause (with DR), resume, stop, at-risk and breach sweeps, breach explanations, business-day arithmetic over calendars.
- **Retention:** policies (versioned, D-08) under the canonical category list of `34` §4.2 (`35` R-121), a registry of retention targets supplied by modules, legal holds checked by every erasure path through `IsUnderLegalHold` with deferrals (R-122), the daily executor running as `app_retention`, deletion receipts, lab deletion certificates (C16, L-20) and the deletion replay mirror to backups (ADR-0028).
- **Search:** one `search_documents` projection with RLS, fed by owning modules through `IndexDocument`.
- **Analytics:** the one consent store (`35` R-127), server-side `TrackEvent` with registered property schemas and `34` §7.4's refusal list, forwarding to PostHog with replay and autocapture off (C9, D-22).
- **Flags and configuration:** versioned feature flags (the only flag store, ADR-0029) and operational parameters with effective dates; `getParameter(key, at)` that also resolves commitment parameters from 25.
- **Keys, signing and documents:** the application-layer envelope-encryption library (`KeyWrapPort`, `encryptedFields.ts`, ADR-0017), the Ed25519 signing-key registry and `ArtifactSigner` (ADR-0018), and the `PdfRenderer` port (`35` R-152).
- **RLS helpers:** every helper in schema `app` is owned, migrated and tested by Platform (`35` R-086).
- **Service health:** SLO measurements and `GetOpsHealth` (R-147); personal-data breach assessments and their clocks (ADR-0019, R-131).
- **Reference data:** countries, currencies (minor units for money formatting, `00` §7.1), languages, business calendars.
- **Edge of the system:** rate limiting (edge binding plus exact Postgres counters for non-auth keys; IAM keeps its own auth throttles), two-person change proposals for platform settings, idempotency keys, error reference codes (`ERR-…`), the webhook inbox, incidents and maintenance windows, tenant security profiles, security findings and assessments.

### 1.2 Out of scope

- Decision Records, their hash chain and daily anchoring → 18 Standing (Platform only stores DR IDs on clock events and audit rows).
- Commitment parameters and claimability → 25 Ops (`ops.commitment_parameters`); Platform resolves them through a query.
- Ledger metric definitions, computations and publication → 20 Open Ledger (Platform publishes the reporting view of clock outcomes).
- Message templates, delivery and outbound lab webhooks → 22 Communications.
- Legal documents, the subprocessor list, cookie policy text, diligence documents and attestation files → 23 Content (L-20 reads them).
- Privacy requests with statutory clocks → 24 Support (it uses Platform's clock commands).
- Account deletion and data export orchestration → 10 IAM (Platform supplies files, signed URLs and receipts).
- Error monitoring, logs, backups, restore drills and CI → `33_observability_testing_devops.md` (vendors in `02`); `34` owns what is backed up and erasure semantics (ADR-0028, `35` R-130). This document names the jobs it schedules and owns the deletion replay consumer `platform.mirror_deletion_receipt` and the drill-result endpoint.

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C4 (and C2, C3, C5, C7, C8, C10, C14 through their clocks) | `PauseClock` requires a `decision_record_id` and a reason in the definition's `allowed_pause_reasons`; no command moves a clock out of `breached` except `StopClock` (outcome `missed`); `ExplainBreach` adds an explanation but never changes the outcome | `platform.pause_requires_dr_and_allowed_reason`, `platform.breach_cannot_be_cleared`, `platform.explain_keeps_outcome_missed` | LG-APPEALS (appeal decided within SLA), LG-NOTICE, LG-ONTIME; every clock's on-time rate via `rv_sla_clock_history` |
| C5 Paid in Full, On Time | Pay-run schedules are `is_commitment_critical`: disabling needs two people and an audit row; they are watched by the pay-day heartbeat H2 and the composite heartbeat H3 (ADR-0030); `ScheduleMaintenanceWindow` fails closed if it overlaps a scheduled pay run | `platform.critical_schedule_disable_requires_two_people`, `platform.maintenance_cannot_overlap_pay_run` | LG-ONTIME, LG-LATE-COMP |
| C6 Open Ledger | Clock history is append-only and exposed through one reporting view; S-12's "share paid on time" is rendered through `GetLedgerFigure`, never computed here | `platform.clock_events_append_only`, `platform.status_page_uses_ledger_definition` | (all clock-based LG metrics) |
| C9 Output, Not Keystrokes | `TrackEvent` accepts only registered event names with zod property schemas that reject free text, keystroke, pointer and timing-per-keystroke fields; PostHog replay and autocapture are off at project level and on `/w/*`; no third-party script in the workspace CSP | `platform.analytics_rejects_unregistered_properties`, `platform.no_replay_config` | — |
| C15 Your Data Stays Yours | Every retention category has a published policy; the executor deletes due data within `platform.retention_max_lag_days` (7) and writes a receipt for every run; analytics requires consent; analytics IDs are keyed hashes, never emails | `platform.retention_executes_within_lag`, `platform.every_deletion_has_receipt`, `platform.analytics_requires_consent` | Proposed internal metric "deletions executed on time" (A-26) |
| C16 Referee Standard (labs) | Storage paths and `files.lab_org_id` agree by check constraint; file reads require the same RLS helpers as tables; staff access to tenant data is a `client_visible` audit row in the same transaction; L-20 tenant status from live data | `platform.storage_prefix_matches_tenant`, `platform.signed_url_requires_rls_read`, `platform.staff_tenant_access_visible_in_l19` | — (L-19 justification coverage target 100%) |

## 2. Entities

### 2.1 Entity-relationship diagram

Events, jobs and the edge of the system:

```mermaid
erDiagram
  OUTBOX_EVENTS ||--o| OUTBOX_PENDING : "awaits relay"
  OUTBOX_EVENTS ||--o{ CONSUMER_RECEIPTS : "processed by"
  WEBHOOK_INBOX ||--o{ CONSUMER_RECEIPTS : "processed by"
  SCHEDULES ||--o{ JOB_RUNS : "fires"
  JOB_RUNS }o--o{ JOB_RUN_DAILY_COUNTS : "no-op runs rolled into"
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
    text environment_scope "production all"
    boolean is_commitment_critical
    int grace_seconds "read by H3"
    text heartbeat_ref "H1 H2 only"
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
  JOB_RUN_DAILY_COUNTS {
    uuid id PK
    text job_name
    date day_on
    text outcome
    int run_count
    bigint total_duration_ms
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
  RATE_LIMIT_COUNTERS {
    uuid id PK
    text policy_key
    text subject_key "hashed"
    timestamptz window_started_at
    int hit_count
    timestamptz blocked_until
  }
  CHANGE_PROPOSALS {
    uuid id PK
    text target_kind "config_parameter feature_flag schedule"
    text target_key
    jsonb proposed_change
    text status "pending approved rejected withdrawn expired"
    uuid proposed_by_user_id
    uuid approved_by_user_id
  }
  SIGNING_KEYS {
    uuid id PK
    text key_ref UK
    text purpose "record artifact"
    text public_key
    text status "active retired compromised"
  }
  SLO_MEASUREMENTS {
    uuid id PK
    text slo_id
    timestamptz window_start
    numeric sli_value
    boolean met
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
  LEGAL_HOLDS ||--o{ RETENTION_DEFERRALS : "defers"
  RETENTION_DEFERRALS }o--|| DELETION_RECEIPTS : "held receipt"
  FILES ||--o| DELETION_RECEIPTS : "deleted under"
  TENANT_SECURITY_PROFILES ||--o{ SECURITY_FINDINGS : "counts"
  INCIDENTS ||--|{ INCIDENT_UPDATES : "timeline"
  INCIDENTS ||--o{ BREACH_ASSESSMENTS : "assessed in"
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
    text classification "public internal tenant_confidential pii_direct pii_sensitive pii_indirect"
    text access_permission
    text age_identity_ref "set when age-encrypted"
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
    text status "executed held"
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
  RETENTION_DEFERRALS {
    uuid id PK
    uuid legal_hold_id FK
    text category_code
    uuid held_receipt_id FK
    timestamptz recorded_at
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
    text kind "service pay_run integrity personal_data_breach"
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
  BREACH_ASSESSMENTS {
    uuid id PK
    uuid incident_id FK
    text risk_level
    boolean notify_authority
    boolean notify_subjects
    uuid decision_record_id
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
    text surface "marketing app labs ops"
    text state "granted denied withdrawn"
    boolean gpc_signal
    timestamptz expires_at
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

Typed prefixes added to the registry (`00` §3.2): `fil` (already registered) file, `evt` (already registered) outbox event, `job` job run, `sch` schedule, `aud` audit entry, `clk` SLA clock, `sld` SLA definition, `ret` retention policy, `del` deletion receipt, `hld`… is taken by pay holds, so legal holds use `lgh`; `whk` webhook inbox entry, `flg` feature flag, `cfg` config parameter, `inc` incident, `mnt` maintenance window, `sdc` search document, `sfd` security finding, `cpr` change proposal. Human references: `DEL-XXXXXX` (deletion receipts, shown on E-49, E-51 and L-20 certificates), `INC-XXXXXX` (incidents), `ERR-XXXXXX` (errors; six Crockford characters rather than the four in the `00` §3.3 example, so codes stay unique for the 90-day lookup window).

Audit columns follow `00` §6 and are listed once per table as "audit columns".

#### platform.outbox_events

The domain-event ledger (`00` §9.1 envelope, one column per field). Class: **append-only ledger**, strictly insert-only (ADR-0020, `35` R-133). Scope: system and staff (`outbox:read`). Retention: category `outbox_event`, 400 days (`00` §9.2.5), then archived to R2 as JSON lines and deleted by `app_retention` with a receipt. The event registry is `31` §3, generated from each module's `events.ts` (ADR-0022).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | UUIDv7 generated by `AppendOutbox`; the event ID and consumers' idempotency key; typed `evt` |
| type | text | no | check (`type ~ '^[a-z_]+\.[a-z_]+\.[a-z_]+$'`) | |
| version | int | no | check (`version >= 1`) | |
| producer_module | text | no | | Schema name |
| producer_release | text | no | | Git SHA of the deploy |
| aggregate_type | text | no | | |
| aggregate_id | uuid | no | | Aggregates with natural keys set it with the kernel helper `app.uuid_v5('<schema>.<aggregate>', natural_key)` and keep the natural key in the payload (`35` R-020) |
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
| is_urgent | boolean | no | default false | Triggers a post-commit relay nudge (§4.1); declared per event type in the registry (e.g. `iam.user.created`, `35` R-069) |
| occurred_at | timestamptz | no | | Domain time (`now()` of the command) |
| recorded_at | timestamptz | no | default `now()` | |

Constraints and indexes: `uq_outbox_events__aggregate` unique (`aggregate_type`, `aggregate_id`, `aggregate_seq`); `ix_outbox_events__recorded_at__id`; `ix_outbox_events__type__recorded_at`; `ix_outbox_events__tenant_id__recorded_at` (partial, not null); `ix_outbox_events__subject_practitioner_id__recorded_at` (partial, not null; used by E-49 export and Standing history rebuilds). Trigger: `outbox_events__append_only` (`platform.forbid_mutation()`); `app_retention` delete allowed only for rows older than 400 days whose archive receipt exists.

#### platform.outbox_pending

The relay's work queue, written in the same transaction as the event so the event ledger stays strictly insert-only (ADR-0003's `relayed_at` column is replaced by this table; §11 Q-26-2, resolved by ADR-0020 and `35` R-133). Class: ephemeral. Scope: system only. Retention: row deleted once the event is handed to the queue.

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

One row per (consumer, event) once the consumer has acted or given up. Class: mutable (status only). Scope: system and staff (`outbox:read`). Retention: category `outbox_event`, 400 days, matching the outbox. Consumers are declared in each module's `subscribers.ts`, which is normative (ADR-0022, `35` R-032), with an optional declarative filter (`owner_module`, `clock_code`, purpose …) that the ordering guard also applies (R-135) and `maxAttempts ≤ 10` (`platform.consumer_max_attempts`, R-134).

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

Every job execution with its outcome (ADR-0003 called this `jobs.runs`; ADR-0020 fixes `platform.job_runs`). Class: append-mostly (a run row is inserted at start and updated once at finish). Scope: staff (`jobs:read`). Retention: category `operational_log_400d`: failed, timed-out and non-empty runs 400 days; runs of jobs with a cadence under one hour that did no work (`skipped`, or `succeeded` with `output_summary.items = 0`) are kept 7 days (target `noop_short_cadence`), then rolled into `platform.job_run_daily_counts` and deleted (`35` R-139).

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
| status | text | no | check in (`running`,`succeeded`,`failed`,`skipped`,`timed_out`) | `skipped` = idempotent re-run found work already done, or `not_in_release` (the running release does not register the job, `35` R-143) |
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

#### platform.job_run_daily_counts

Daily rollup of no-op runs of short-cadence jobs, so the run history fits the 500 MB Supabase Free database (`35` R-139, ADR-0020). Class: append-only (one row per key, written once by `platform.rollup_noop_job_runs`). Scope: staff (`jobs:read`). Retention: category `operational_log_400d`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| job_name | text | no | | |
| day_on | date | no | | UTC day |
| outcome | text | no | check in (`skipped`,`succeeded_empty`) | |
| run_count | int | no | check (`run_count >= 0`) | |
| total_duration_ms | bigint | no | default 0 | |
| recorded_at | timestamptz | no | default `now()` | |

Index: `uq_job_run_daily_counts__job_name__day_on__outcome`. Trigger: append-only.

#### platform.schedules

Schedules declared in code (`jobs.ts` of each module) and mirrored here by the release sync (`SyncSchedules` inside `platform.release_sync`, ADR-0032). Every schedule in the system is a row here; the only exceptions are the GitHub Actions workflows `backup.yml` and `restore-drill.yml` (`35` R-140). Class: mutable aggregate. Scope: staff. Retention: lifetime.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `sch` |
| job_name | text | no | unique | |
| owner_module | text | no | | |
| cron_expression | text | no | | 5-field, UTC |
| is_enabled | boolean | no | default true | |
| environment_scope | text | no | check in (`production`,`all`) | Staging's jobs Worker runs `all` schedules; money-moving and external-effect jobs are `production`; preview Workers run no crons (`35` R-140) |
| is_commitment_critical | boolean | no | default false | Pay runs, clock sweep, DR sealing, anchoring and verification, retention, relay, dispatcher, control probes |
| max_runtime_seconds | int | no | | `timed_out` beyond this |
| grace_seconds | int | yes | check (`not is_commitment_critical or grace_seconds is not null`) | Composite heartbeat H3 (`platform.check_critical_schedules`) pings only when every critical schedule's latest due slot succeeded within this grace (ADR-0030, `35` R-138) |
| heartbeat_ref | text | yes | | Better Stack heartbeat ID; only the dispatcher (H1) and pay day (`pay.prepare_deadline_check`, H2) have one; every other critical schedule is covered by H3 |
| declared_in_release | text | no | | |
| last_run_id | uuid | yes | | |
| last_succeeded_at | timestamptz | yes | | |
| next_due_at | timestamptz | no | | Computed by the dispatcher |
| audit columns | | | | |

#### platform.webhook_inbox

Raw inbound provider payloads (`00` §14). Class: **append-only, retention-deletable** (`00` §8.1, `35` R-126; processing state lives in `consumer_receipts`). Scope: staff (`webhook_inbox:read`). Retention: per provider category (`webhook_payload_<provider>`; `webhook_payload_didit` is short, D-08), then `app_retention` deletes whole rows with a receipt.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `whk` |
| provider | text | no | check in (`stripe`,`wise`,`didit`,`resend`,`better_stack`,`documenso`,`cal_com`) (no helpdesk vendor, ADR-0021) | Supabase auth hooks are not stored (they carry OTPs; `10_identity_access.md` §4.1) |
| endpoint | text | no | | Route that received it |
| provider_event_id | text | yes | | |
| provider_event_type | text | yes | | |
| signature_valid | boolean | no | | Verified before parsing |
| signature_scheme | text | no | | e.g. `stripe-v1`, `svix` |
| raw_body_sha256 | char(64) | no | | Plain SHA-256 of the exact bytes received |
| payload | jsonb | yes | check (`signature_valid or payload is null`) | Parsed body; null for invalid signatures (counted, not trusted). For providers marked `pii:sensitive` (Didit) an ingest-time allowlist keeps only the session reference, status, event ID and check outcomes; the ACL fetches full detail from the vendor API when needed and never persists it (`35` R-092, ADR-0025) |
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

Access and action log (Ops §0.3 audit drawer, A-29 Access log, L-19). Class: **append-only ledger**, range-partitioned by month on `recorded_at`. Scope: staff by grant; tenant slice for lab `audit:read`; own entries for users (E-50 security events). Retention: category `audit_log`, `platform.audit_retention_years` (L-19 states "kept N years regardless of content deletion"; 7, provisional with `is_provisional = true` until D-08, `35` R-132), then whole partitions dropped by `app_retention` with a receipt.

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
| bucket | text | no | check in (`cv-documents`,`screening`,`evidence`,`item-content`,`deliveries`,`statements`,`tax-forms`,`record-documents`,`data-exports`,`ledger-exports`,`audit-exports`,`certificates`,`diligence`,`support-attachments`,`public-assets`) | Canonical bucket catalogue (ADR-0007, `35` R-093, R-005); all private Supabase Storage except `public-assets` (R2, source in git). No `identity-documents` bucket: no identity-document images are stored (R-091); `attachments` is `support-attachments` |
| object_path | text | no | | `t/<lab_org_id>/<schema>/<entity>/<id>/<file>`, `p/<practitioner_id>/…`, `s/<schema>/…`, `public/…` (`00` §4) |
| path_scope | text | no | check in (`tenant`,`practitioner`,`staff`,`public`) | |
| lab_org_id | uuid | yes | check (`(path_scope = 'tenant') = (lab_org_id is not null)`) | |
| practitioner_id | uuid | yes | check (`(path_scope = 'practitioner') = (practitioner_id is not null)`) | |
| owner_module | text | no | | Module that registered the file |
| owner_type | text | no | | e.g. `statement`, `evidence_item`, `item`, `data_export_request` |
| owner_id | uuid | no | | Polymorphic owner (`03` §6.5 note 8) |
| classification | text | no | check in (`public`,`internal`,`tenant_confidential`,`pii_direct`,`pii_sensitive`,`pii_indirect`) | 1:1 underscore form of `00` §14's colon tags (`pii:direct` → `pii_direct`, …; `35` R-023) |
| access_permission | text | yes | check (`path_scope in ('practitioner','public') or access_permission is not null`) | Permission needed by lab users or staff, e.g. `content:read`, `deliveries:read`, `billing:read`, `evidence:read` |
| declared_mime_type | text | no | | From the uploader |
| sniffed_mime_type | text | yes | | Magic-byte detection at finalise |
| size_bytes | bigint | yes | check (`size_bytes >= 0`) | |
| max_size_bytes | bigint | no | | From `platform.max_upload_bytes.<bucket>` at registration |
| age_identity_ref | text | yes | check (`classification <> 'pii_sensitive' or bucket not in ('tax-forms','screening') or age_identity_ref is not null`) | Set when the object was encrypted by us with `age` to recipient `FILES_AGE_IDENTITY_V<n>` before upload (`tax-forms`, `screening`, and `evidence` objects tagged `pii_sensitive`); such objects are read only through `StreamDecryptedFile` (`35` R-078) |
| sha256 | char(64) | yes | | Computed at finalise; required for evidence and deliveries |
| original_filename | text | yes | check (`char_length(original_filename) <= 255`) | **pii:indirect** (CV file names often contain names); erased with the owner |
| status | text | no | check in (`pending_upload`,`uploaded`,`scanning`,`available`,`quarantined`,`rejected`,`deletion_pending`,`deleted`) | |
| scan_status | text | no | default `pending`, check in (`pending`,`clean`,`blocked`,`not_applicable`) | Structural scan status (`00` §14); 11 maps `blocked` to its `malware` failure code; copy never says "antivirus" (`35` R-023) |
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
| category_code | text | no | check (`category_code ~ '^[a-z_]+$' and category_code <> 'unspecified'`) | One of the canonical codes in `34` §4.2 (78 codes plus `deletion_replay`), seeded by 26's migration (ADR-0023, `35` R-121). The earlier illustrative codes (`identity_document`, `pay_record`, `tax_record`, `evidence_item`, …) are deleted. `unspecified` is a build-time placeholder only: CI (DQ-S4) fails a production migration that uses it or a table line without `Retention:` |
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

Registry of what each category deletes and which module function does it (keeps erase logic inside the owning module, `00` §2). Seeded by each module's migration. Class: reference data. Scope: staff. A pgTAP test asserts that every registered `erase_function` calls `platform.IsUnderLegalHold` before erasing (DQ-P3, `35` R-122).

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

Suspends retention and every other erasure path for a scope (litigation, regulator request, open case). It is the only legal-hold mechanism: `standing.evidence_items.is_legal_hold` is removed and replaced by an `object`-scope hold (`35` R-122, ADR-0023). Class: mutable aggregate. Scope: staff (`retention:configure`). Retention: category `legal_hold_record`, 7 years after release.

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

#### platform.retention_deferrals

Erasures that were due but deferred because a legal hold covered them (`35` R-122). Written by the erasing path (retention executor, `RequestFileDeletion`, `iam.account_deletion.completed` handlers, 24's privacy erasure, owner self-deletes, tenant-content deletion) together with a `held` deletion receipt; the executor erases the deferred rows when the hold is released and writes a normal receipt. Class: **append-only** (the erasure is recorded as a new receipt, never as an update). Scope: staff (`retention:read`). Retention: category `legal_hold_record`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| legal_hold_id | uuid | no | FK `platform.legal_holds(id)` | |
| category_code | text | no | | |
| owner_module | text | no | | |
| retention_target_id | uuid | yes | FK `platform.retention_targets(id)` | Null for in-command erasures |
| erase_function | text | no | | Function the executor calls on release |
| target_ids | uuid[] | no | | IDs to erase on release; pseudonymous, no matter reference |
| held_receipt_id | uuid | no | FK `platform.deletion_receipts(id)` | The `held` receipt written at deferral |
| recorded_at | timestamptz | no | default `now()` | |

Index: `ix_retention_deferrals__legal_hold_id`. Trigger: append-only. Completion is derived: a later receipt of `kind = retention` citing the deferral in `deferral_id`.

#### platform.deletion_receipts

Proof of every executed deletion or erasure (`00` §8.3), and of every erasure deferred by a legal hold (`status = 'held'`, counts only, no matter reference; `35` R-122). Class: **append-only ledger**. Scope: staff; tenant rows with `is_lab_visible` to lab `security:read` (L-20 certificates); subject rows to the practitioner (E-49 "Deleted on … with receipt ID"). Retention: permanent (contains no personal data). After each receipt commits, `platform.mirror_deletion_receipt` writes one JSON line to the backup deletion replay log (ADR-0028, `35` R-130).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `del` |
| ref | text | no | unique; check (`ref ~ '^DEL-[0-9A-HJKMNP-TV-Z]{6}$'`) | |
| kind | text | no | check in (`retention`,`account_deletion`,`tenant_content_deletion`,`privacy_request`,`outbox_archive`,`manual_legal`) | |
| status | text | no | default `executed`, check in (`executed`,`held`) | `held`: a legal hold deferred the erasure; counts only (R-122) |
| deferral_id | uuid | yes | | Set when this receipt completes a deferred erasure after release |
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

Trigger: `deletion_receipts__append_only`. Insert function `platform.record_deletion_receipt(...)` is `security definer`, executable by `app_retention` and by writer roles (kernel addition, §11 Q-26-1, resolved by `35` R-026). The L-20 deletion certificate is a receipt page rendered from this table, signed with `ArtifactSigner` and downloadable as PDF (R-165).

#### platform.sla_definitions

The clock definitions. `31` §9.7 is the canonical clock catalogue (`00` §12.2 points to it; `35` R-136). Ops §0.4: `SLA-APP-DECIDE`, `SLA-CRED-VERIFY` (gains pause reason `referred_to_trust_and_safety`, a DR, reported separately), `SLA-QUAL-RESULT`, `SLA-CHALLENGE`, `SLA-APPEAL`, `SLA-NOTICE`, `SLA-RULE-GRACE`, `SLA-PAY-RUN`, `SLA-HOLD-REVIEW`, `SLA-RELEASE`, `SLA-DISPUTE`, `SLA-WELFARE`, `SLA-SUPPORT-HUMAN`. 26's seed migration also adds `SLA-IDV-REVIEW` (11), `SLA-LEAD-REPLY`, `SLA-SOW-DRAFT` (13), `SLA-PROBLEM-ACK` (15), `SLA-BREAK-GLASS-REVIEW` (10), `SLA-TS-TRIAGE`, `SLA-LOCK-NOTIFY`, `SLA-LOCK-REVIEW` (25), `SLA-SUPPORT-URGENT`, `SLA-SUPPORT-LAB-P1` to `-P4`, `SLA-PRIVACY-RESPONSE`, `SLA-PRIVACY-EXTENSION` (24), `SLA-BREACH-AUTHORITY`, `SLA-BREACH-NOTICE` (26 with 25), and for v1 `SLA-LAB-ISSUE` (16), `SLA-PROMOTION` (19), `SLA-LEDGER-PUBLISH` (20). Operational clocks carry no C-ID; C-linked clocks need A-27 sign-off before `active`. Class: **versioned document**. Scope: authenticated read (pages explain clocks); staff write via migration with a 25 sign-off reference. Retention: every version kept.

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
| allows_explicit_due_at | boolean | no | default false | The owner passes `due_at` instead of a duration (e.g. `SLA-RULE-GRACE` due at a release's `effective_at`, 13) |
| allowed_pause_reasons | text[] | no | default `'{}'` | e.g. `{waiting_for_practitioner_documents}`; empty = never pausable |
| allowed_extension_reasons | text[] | no | default `'{}'` | Reasons for which `ExtendClock` may move `due_at` (e.g. `SLA-APPEAL`: `practitioner_agreed_extension`, which requires the practitioner's agreement DR, `35` R-113); empty = never extendable |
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
| event_type | text | no | check in (`started`,`paused`,`resumed`,`extended`,`at_risk`,`breached`,`stopped`,`breach_explained`) | `extended` from `ExtendClock` (`35` R-113) |
| reason_code | text | yes | check (`event_type not in ('paused','breach_explained','extended') or reason_code is not null`) | |
| note | text | yes | check (`char_length(note) <= 500`) | Breach explanation footnote for the Ledger (Ops §0.4); content lint forbids personal data |
| decision_record_id | uuid | yes | check (`event_type not in ('paused','resumed','extended') or decision_record_id is not null`) | Pauses, resumes and extensions are DRs (`00` §12.2) |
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

Release gates, kill switches and experiments, evaluated server-side (SSR and JS-off safe). This is the only flag store: PostHog is analytics only and experiment exposure is a `TrackEvent` (ADR-0029, `35` R-144). Class: mutable header + **append-only** versions. Scope: staff; evaluation results are returned to callers, never the rules. Retention: lifetime.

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

Operational "N values" (`00` §12.3): every number a module reads that is not a commitment parameter (`work.idle_hold_minutes`, `iam.otp_ttl_seconds`, `platform.signed_url_ttl_seconds` …). Platform's own include `platform.consumer_max_attempts` (≤ 10, R-134), `platform.dispatch_max_concurrency` (4, R-141), `platform.breach_authority_notice_hours` (72, statutory default, R-131), `platform.backup_daily_copies` (30) and `platform.backup_monthly_copies` (12) (rendered in the backup disclosure, R-130), and `platform.deploy_freeze_before_pay_hours` (12). Class: mutable header + **append-only** versions. Scope: authenticated read of `is_public` parameters (UI copy renders them); staff otherwise. Retention: lifetime.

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
| `platform.countries` | `id uuid PK`, `code char(2) unique` (ISO 3166-1 alpha-2), `name text`, `region_group text` (Ledger metric scope `region_group`, UI label "Region group", e.g. `north_america`, `eu_eea`, `south_asia`; changed only with a published Ledger method version; not the pay location group, which is 17's `pay.rate_cards.pay_location_group`; `35` R-004), `default_currency char(3)` FK by code, `default_calendar_id uuid` null FK, `is_active boolean`. Eligibility lives in 12 (`jurisdiction_eligibility`), never here |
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

The one consent store for analytics and cookies (D-22, S-17; `content.cookie_consents` is dropped and 23's S-17 page calls `RecordAnalyticsConsent`; `35` R-127, ADR-0008). Class: **append-only ledger** (latest unexpired row per subject and surface wins). Scope: own subject; staff `analytics:read`. Retention: category `analytics_consent`, 3 years after the last row; on account deletion the rows are kept only until that evidence period ends.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| subject_kind | text | no | check in (`user`,`device`) | `device` for signed-out visitors (first-party cookie ID) |
| subject_sha256 | char(64) | no | | Keyed hash of the user ID or device ID |
| surface | text | no | check in (`marketing`,`app`,`labs`,`ops`) | |
| state | text | no | check in (`granted`,`denied`,`withdrawn`) | |
| policy_document_version_id | uuid | no | | 23 `legal_document_versions` ID of S-17 shown |
| gpc_signal | boolean | no | default false | Global Privacy Control header present; a GPC signal records `denied` for person-level analytics |
| expires_at | timestamptz | no | | `recorded_at + content.cookie_consent_months` (12); the banner re-prompts after it |
| recorded_at | timestamptz | no | default `now()` | |

Index: `ix_analytics_consents__subject_sha256__recorded_at`. Trigger: append-only.

#### platform.analytics_events

A short-lived outbound buffer: events are validated here, forwarded to PostHog, then deleted. Nothing in the Ledger reads it (`02` trap 9). `34` §7.4's refusal list is binding: no per-answer, shortcut, time-to-first-answer, scroll-depth or query-text events (`35` R-128). Class: ephemeral. Scope: system only. Retention: deleted `platform.analytics_buffer_days` (7) after `forwarded_at`.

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

Tenant-specific facts for L-20 and the portal footer line. Class: mutable aggregate (partly projection, rebuildable). It is a projection for L-20 only: project tiers stay owned by 13, attestation documents by 23 and SSO by 10, and no module reads tiers from it; `platform.RefreshTenantSecurityProfile` refreshes it on `labs.project.created`, `labs.project.phase_changed`, `content.diligence_document.published` and `iam.sso_connection.changed` (`35` R-022) and on the events in §5.4. Scope: tenant `security:read`; staff. Retention: tenant lifetime.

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

`platform.security_assessments`: `id uuid PK`, `kind text check in ('pen_test','soc2_readiness','vulnerability_scan','dependency_audit')`, `performed_on date`, `performed_by text` (firm), `scope text`, `summary_file_id uuid null` (bucket `diligence`, prefix `s/platform/`; shared on request; `35` R-093), `status text check in ('planned','completed')`, audit columns.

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
| kind | text | no | default `service`, check in (`service`,`pay_run`,`integrity`,`personal_data_breach`) | `integrity` from `OpenIntegrityIncident` on a broken DR chain (P1, `35` R-050); `personal_data_breach` starts the breach assessment and clocks (ADR-0019, R-131) |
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

`platform.breach_assessments` (`35` R-131, ADR-0019). One row per assessment of an incident of `kind = 'personal_data_breach'`; a revised assessment is a new row. Class: **append-only** (staff decisions, CLAUDE.md principle 2). Scope: staff (`security:configure`, `legal_approver`). Retention: category `incident_record`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| incident_id | uuid | no | FK `platform.incidents(id)` | Incident `kind = 'personal_data_breach'` |
| supersedes_assessment_id | uuid | yes | FK `platform.breach_assessments(id)` | Revised assessment |
| detected_at | timestamptz | no | | Starts `SLA-BREACH-AUTHORITY` (`platform.breach_authority_notice_hours`, 72) |
| risk_level | text | no | check in (`unlikely`,`risk`,`high_risk`) | |
| regimes | text[] | no | | Applicable regimes (e.g. `gdpr`, `uk_gdpr`, `us_state`) |
| categories_affected | text[] | no | | Retention category codes; no personal data |
| affected_practitioner_count | int | no | default 0 | |
| affected_lab_org_ids | uuid[] | no | default `'{}'` | |
| notify_authority | boolean | no | | |
| notify_subjects | boolean | no | | Practitioners within `C15.breach_notice_hours`; labs within `C16.lab_breach_notice_hours` (never longer than a signed DPA); clock `SLA-BREACH-NOTICE`; notices go through 22 (R-064) |
| rationale_code | text | no | | Reason family `BREACH` |
| decision_record_id | uuid | no | | DR [BREACH] |
| assessed_by_staff_member_id | uuid | no | | `security_admin` |
| approved_by_staff_member_id | uuid | yes | check (`approved_by_staff_member_id is distinct from assessed_by_staff_member_id`) | `legal_approver` |
| recorded_at | timestamptz | no | default `now()` | |

Trigger: append-only. The window values are a legal decision (**D-84**); they are parameters, so changing them needs no schema change.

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

#### platform.rate_limit_counters

Exact per-key counters for non-authentication limits (`02` row 13): lab API per key, search and 404 suggestions per client, verify-code and Record lookups, exports, broken-link reports, analytics ingest. The Workers rate-limit binding is the cheap, eventually consistent first gate at the edge; this table is authoritative for limits that protect money, data or quotas. Sign-in, OTP, MFA and recovery throttles stay in `iam.auth_throttles` (`10_identity_access.md` §2.2); every other limit is a Platform policy behind one `RateLimitPort`, and `CheckRateLimit` is a kernel command (`35` R-088, R-026). Class: ephemeral. Scope: system only. Retention: purged hourly once the window and any block have passed.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| policy_key | text | no | check (`policy_key ~ '^[a-z_]+\.[a-z0-9_]+$'`) | Registered policy, e.g. `api.requests_per_key`, `ledger.project_export`, `record.verify_lookup`, `platform.search_anon` |
| subject_key | text | no | | `<kind>:<id or keyed hash>`, e.g. `api_key:<id>`, `ip:<sha256>`, `user:<id>`; never a raw IP or email |
| window_started_at | timestamptz | no | | Fixed window aligned to the policy's `window_seconds` |
| hit_count | int | no | default 0 | |
| blocked_until | timestamptz | yes | | Returned as an absolute retry time (`RATE_LIMITED`, `00` §11) |
| updated_at | timestamptz | no | | |

Index: `uq_rate_limit_counters__policy_key__subject_key__window_started_at`. Policy limits are config parameters `platform.rate_limit.<policy_key>.limit` and `.window_seconds`, so they are versioned and visible to ops.

#### platform.change_proposals

Pending two-person changes to platform settings: a config parameter with `requires_two_person`, disabling or re-timing an `is_commitment_critical` schedule, and kill switches on flags owned by commitment-critical paths. The proposal stores the exact change; approval by a different person applies it in the same transaction. Class: mutable aggregate (status lifecycle). Scope: staff (`config:read`). Retention: 7 years (staff decision evidence).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | typed `cpr` |
| target_kind | text | no | check in (`config_parameter`,`feature_flag`,`schedule`) | |
| target_key | text | no | | Parameter key, flag key or job name |
| proposed_change | jsonb | no | | `ChangeProposalV1`: new value or rules, `effective_from`, or `{is_enabled, cron_expression}` |
| proposed_change_schema_version | int | no | default 1 | |
| base_version_no | int | yes | | Version the proposal was made against; approval fails with `CONFLICT` if the target moved |
| reason | text | no | check (`char_length(reason) between 5 and 500`) | |
| status | text | no | check in (`pending`,`approved`,`rejected`,`withdrawn`,`expired`) | |
| proposed_by_user_id | uuid | no | | |
| proposed_at | timestamptz | no | | |
| expires_at | timestamptz | no | | `proposed_at + platform.change_proposal_ttl_hours` (72) |
| approved_by_user_id | uuid | yes | check (`approved_by_user_id is distinct from proposed_by_user_id`) | |
| decided_at | timestamptz | yes | | |
| rejection_reason | text | yes | | |
| decision_record_id | uuid | yes | | Set when the applied change is consequential (`is_consequential` parameter, critical schedule) |
| audit columns | | | | |

Indexes: `uq_change_proposals__pending_target` unique (`target_kind`, `target_key`) where `status = 'pending'`; `ix_change_proposals__status__expires_at`.

#### platform.signing_keys

The one Ed25519 signing-key registry (ADR-0018, `35` R-079). Purposes stay separate so a compromise is contained: `record` (Practice Record verify codes and PDFs, 19) and `artifact` (Ledger artefacts 20, delivery manifests 21, audit exports, deletion certificates, PDFs). Private keys live in Doppler as `RECORD_SIGNING_KEY_<key_ref>` and `ARTIFACT_SIGNING_KEY_<key_ref>`, never here. 19 drops `record.signing_keys`; 20 and 21 store `signing_key_ref` (FK into this kernel table, allowed by R-021). Class: mutable aggregate (status lifecycle; every change is audited and carries a DR). Scope: public read of public columns (publication); staff `security:configure`. Retention: permanent (verification of old signatures).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| key_ref | text | no | unique | e.g. `rec-2026-10`, `art-2026-10` |
| purpose | text | no | check in (`record`,`artifact`) | |
| public_key | text | no | | Base64url raw Ed25519 public key |
| fingerprint_sha256 | char(64) | no | unique | |
| status | text | no | check in (`active`,`retired`,`compromised`) | |
| activated_at | timestamptz | yes | | |
| retired_at | timestamptz | yes | | |
| compromised_at | timestamptz | yes | | |
| activation_decision_record_id | uuid | yes | | |
| compromise_decision_record_id | uuid | yes | check (`status <> 'compromised' or compromise_decision_record_id is not null`) | Two-person (`security_admin` + `legal_approver`) |
| audit columns | | | | |

Constraint: `uq_signing_keys__active_per_purpose` unique (`purpose`) where `status = 'active'`. Publication: `/.well-known/pantheons-signing-keys.json` lists all keys with `purpose` and status; `/r/keys.json` is a permanent filtered alias (`purpose = record`) because it is printed on PDFs.

#### platform.slo_measurements

Hourly SLO results written by `platform.evaluate_slos` and read by `GetOpsHealth` for A-01, A-29 and `/api/health/deep` (`33` §9.1, `35` R-147). Class: **append-only ledger**. Scope: staff (`jobs:read`). Retention: category `sla_history`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| slo_id | text | no | check (`slo_id ~ '^SLO-[0-9]{2}$'`) | `33` §9.1 |
| window_start | timestamptz | no | | |
| window_end | timestamptz | no | | |
| sli_value | numeric | no | | |
| target | numeric | no | | |
| met | boolean | no | | |
| recorded_at | timestamptz | no | default `now()` | |

Index: `uq_slo_measurements__slo_id__window_start`. Trigger: append-only.

#### Reporting views and kernel functions

| Object | Kind | Readers | Contents |
|---|---|---|---|
| `platform.rv_sla_clock_history` | reporting view (`security_invoker`, `security_barrier`) | 20 Open Ledger (`20_open_ledger.md` §8), 25 A-01 health, A-26 | One row per clock: `clock_id`, `clock_code`, definition version, `ledger_metric_key`, `subject_type`, `subject_id`, `lab_org_id`, `started_at`, `due_at`, `stopped_at`, `breached_at`, `outcome`, `paused_total_seconds`, `pause_count`, `has_breach_explanation`, `calendar_code`. No practitioner ID (the Ledger aggregates; 20 applies small-n) |
| `platform.audit_log_tenant_v` (was `v_audit_log_tenant`, `35` R-007) | access view (`security_invoker`, `security_barrier`) over `audit_log` | L-19 through `GetAuditLog` | Rows with `client_visibility = 'visible'`, staff actor shown as display name and role resolved through IAM; practitioner rows never appear individually (they arrive through `audit_daily_rollups`) |
| `platform.append_outbox(...)` | `security definer` function | every `writer_<schema>` | Validates `pii`, allocates `aggregate_seq` under `pg_advisory_xact_lock(hashtext(aggregate_type), hashtext(aggregate_id::text))`, inserts the event and its `outbox_pending` row |
| `platform.record_audit(...)` | `security definer` function | every writer role; `profile.reveal_identity` (11) | Inserts one audit row; rejects `details` keys outside the registered schema for the action |
| `platform.record_deletion_receipt(...)` | `security definer` function | writer roles, `app_retention` | Allocates the `DEL-` ref and inserts the receipt (§11 Q-26-1) |
| `platform.start_clock(...)` and siblings | `security definer` functions | writer roles of each definition's `owner_module` | Clock commands (§5.1); check the caller's writer role equals `owner_module` |
| `platform.add_business_time(calendar_id, from_at, amount, unit)` | `stable` SQL function | clock functions, sweep, any query | Business-day and business-hour arithmetic over `business_calendars` and holidays (§4.5) |
| `platform.forbid_mutation()` | trigger function | every append-only table in every schema | Raises `APPEND_ONLY_VIOLATION` (`00` §8.2) |
| `app.uuid_v5(namespace text, natural_key text)` | `immutable` kernel helper | producers with natural-key aggregates | Deterministic `aggregate_id`; namespace `'<schema>.<aggregate>'` (`35` R-020) |
| `platform.is_under_legal_hold(scope_type, scope_id, category_code?)` (`IsUnderLegalHold`) | `stable`, `security definer` kernel read helper | every erasure path (executor, `RequestFileDeletion`, `iam.account_deletion.completed` handlers, 24's privacy erasure, owner self-deletes, tenant-content deletion) | True when an active hold covers the scope (`practitioner`, `lab_org`, `project`, `object`, `category`) (`35` R-122) |
| `platform.preview_due_at(clock_code, at, jurisdiction?)` (`PreviewDueAt`) | `stable` pure query | any module, pages | Due instant by the same business calendar as the clock, no writes (`35` R-137) |
| RLS helpers in schema `app` | `stable`, `security definer`, `set search_path = ''`; owned and migrated by 26 | RLS policies in every schema | `00` §5.3's helpers plus `app.has_lab_permission(lab_org_id, permission, project_id default null)` (replaces `app.lab_project_in_scope`), `app.is_engaged_on(engagement_id)`, `app.can_read_standard(standard_id)`, `app.is_standards_author_for(standard_id)`, `app.can_review_submission(submission_id)` (replaces `quality.referee_review_access`), `app.is_assigned_to_case(subject_type, subject_id)` (replaces `standing.is_assigned_to_subject`), `app.is_advocate_for(practitioner_id)`, `app.practitioner_id_for_user(user_id)`; one pgTAP suite (`35` R-086). `app.actor_kind()` returns `anonymous` when the session in the JWT is revoked (R-075) |

Every view in the system is created `with (security_invoker = true, security_barrier = true)`; reporting views are `rv_<name>`, access (masking or narrowing) views are `<name>_v` (`35` R-007).

## 3. State machines

Platform has thirteen stateful entities with a `status` column (the twelve below plus `signing_keys`, §3.14), plus the guarded enabled flag on `schedules` (§3.13). `deletion_receipts.status` (`executed`, `held`) is fixed at insert on an append-only table and has no machine. Ephemeral counters (`rate_limit_counters`), reference data with only `active`/`retired` (`business_calendars`, `security_assessments` `planned → completed`) and append-only ledgers whose "state" is the latest row (`analytics_consents`: latest of `granted`/`denied`/`withdrawn` wins; `feature_flags` and `config_parameters`: current version) have no machine beyond that sentence. `schedules` carries `is_enabled` rather than a status; its changes are covered by §3.13.

### 3.1 consumer_receipts

The absence of a row means "not yet processed by this consumer". A receipt is only ever created by a delivery attempt.

```mermaid
stateDiagram-v2
  [*] --> processed : DeliverEvent [handler committed]
  [*] --> failing : DeliverEvent [handler threw] / attempts 1
  failing --> failing : DeliverEvent [threw again] / attempts plus 1
  failing --> processed : DeliverEvent [handler committed]
  failing --> dead : MarkConsumerDead [attempts at max or DLQ]
  dead --> replay_requested : RequestEventReplay [outbox write]
  replay_requested --> processed : DeliverEvent [handler committed]
  replay_requested --> failing : DeliverEvent [handler threw]
  processed --> [*]
```

| From | To | Command or event | Guard | Side effects (writes, events, DR, SLA clock, notifications) |
|---|---|---|---|---|
| — | processed | `DeliverEvent` | Handler transaction commits; receipt inserted in that same transaction | `processed_at`; a concurrent duplicate delivery hits `uq_consumer_receipts__consumer__event_id` and rolls back as "already processed" |
| — / failing / replay_requested | failing | `DeliverEvent` | Handler threw or returned a non-retryable `Result` error | Separate short transaction: upsert `attempts + 1`, `last_error_code`, `last_error_ref`, `first_failed_at`; Sentry event tagged with consumer and event ID |
| failing | dead | `MarkConsumerDead` (DLQ consumer) | `attempts >=` the consumer's `maxAttempts` (≤ `platform.consumer_max_attempts` = 10, declared in `subscribers.ts` and enforced by `DeliverEvent`; 22's `comms.notify` uses 8; `35` R-134) or the queue gave up | `dead_at`; Better Stack and Sentry alert naming the consumer; A-01 platform tile; for commitment-critical consumers (`pay.*`, `standing.*`, `comms.notify` for C2/C4/C5 templates) the alert pages the founder |
| dead | replay_requested | `RequestEventReplay` (staff `outbox:write`) | Root cause recorded in `reason` | `replay_requested_by/at`; re-insert `outbox_pending` for the event (only consumers without a `processed` receipt act); audit `config_change` |
| replay_requested | processed / failing | `DeliverEvent` | as above | as above |

### 3.2 job_runs

```mermaid
stateDiagram-v2
  [*] --> running : DispatchDueJobs, DeliverEvent, TriggerJobManually, Workflow step / insert run
  [*] --> skipped : slot already succeeded or job not in release
  running --> succeeded : handler returned ok / finished_at, last_succeeded_at read by H3
  running --> failed : handler returned error or threw / error_ref
  running --> timed_out : SweepStuckJobRuns [now past started_at plus max_runtime]
  failed --> [*]
  timed_out --> [*]
  succeeded --> [*]
  skipped --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | running | Any job start | Insert succeeds on `uq_job_runs__job_name__idempotency_key__attempt` | `started_at`, `correlation_id`; schedule `last_run_id` |
| — | skipped | Any job start | A `succeeded` run with the same `job_name` and `idempotency_key` exists, or the running release does not register the job (`output_summary.reason = 'not_in_release'`, `35` R-143) | Row recorded so the dispatcher's history shows the duplicate trigger; no-op runs of short-cadence jobs are rolled into `job_run_daily_counts` after 7 days (R-139) |
| running | succeeded | Handler `ok` | — | `finished_at`, `duration_ms`, `output_summary`; schedule `last_succeeded_at` (read by the composite heartbeat H3); a Better Stack ping only for the schedules with a `heartbeat_ref` (H1 dispatcher, H2 pay day; ADR-0030) |
| running | failed | Handler error | — | `error_code`, `error_ref`; a retry is a new row with `attempt + 1`; after `platform.job_max_attempts` (5) alert |
| running | timed_out | `SweepStuckJobRuns` | `now() > started_at + max_runtime_seconds` | Alert; the next slot proceeds (handlers are idempotent) |

### 3.3 idempotency_keys

```mermaid
stateDiagram-v2
  [*] --> in_progress : ClaimIdempotencyKey [no live row]
  in_progress --> completed : CompleteIdempotencyKey / store Result
  in_progress --> [*] : command rolled back / row removed with the transaction
  completed --> [*] : PurgeEphemeral [expires_at passed]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | in_progress | `ClaimIdempotencyKey` | No row for (`scope`, `command`, `key`); if a row exists with a different `request_sha256` → `PLATFORM.IDEMPOTENCY_KEY_REUSED` (422); if `in_progress` → `CONFLICT` (409, "still processing") | Row inside the command's transaction, so a rollback removes it |
| in_progress | completed | `CompleteIdempotencyKey` | Same transaction as the command's writes | `response`, `response_status`, `completed_at`; later calls with the same key and hash return the stored `Result` |

### 3.4 files

```mermaid
stateDiagram-v2
  [*] --> pending_upload : RegisterUpload / signed upload URL
  pending_upload --> uploaded : FinaliseUpload [object exists, size within limit]
  pending_upload --> rejected : ExpireAbandonedUploads [upload_expires_at passed]
  uploaded --> scanning : ScanFile started
  scanning --> available : ScanFile [clean] / emit platform.file.scanned
  scanning --> quarantined : ScanFile [blocked] / emit platform.file.scanned
  quarantined --> rejected : ResolveQuarantine reject or 72h lapse
  quarantined --> available : ResolveQuarantine release [security_admin, 2p]
  available --> quarantined : QuarantineFile [security_admin, later report]
  available --> deletion_pending : RequestFileDeletion or ExecuteRetention [IsUnderLegalHold false]
  available --> available : RequestFileDeletion or ExecuteRetention [held] / held receipt, deferral
  rejected --> deletion_pending : ExecuteRetention
  deletion_pending --> deleted : DeleteFileObject [storage delete ok] / receipt
  deleted --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | pending_upload | `RegisterUpload` (kernel, owner module) | Bucket allowed for the owner; declared MIME in the bucket's allowlist; declared size ≤ `platform.max_upload_bytes.<bucket>`; path built by Platform from scope | Row; signed upload URL valid `platform.upload_url_ttl_seconds` (600) |
| pending_upload | uploaded | `FinaliseUpload` | Storage object exists at `object_path`; actual size ≤ `max_size_bytes` | `size_bytes`, `sha256` (streamed), `sniffed_mime_type`; enqueue `platform.scan_file` |
| pending_upload | rejected | `ExpireAbandonedUploads` | `upload_expires_at` + 1 h passed | Object (if any) deleted; no receipt (nothing was accepted) |
| uploaded | scanning | `ScanFile` | — | `scan_engine` |
| scanning | available | `ScanFile` | All structural checks pass; sniffed type matches declared family | `scan_status = clean`, `available_at`; emit `platform.file.scanned` (`result = clean`) |
| scanning | quarantined | `ScanFile` | Any check fails | `scan_status = blocked`, `scan_detail_code`; object moved to `quarantine/` prefix of the same bucket (no signed URL can be issued); emit `platform.file.scanned` (`result = blocked`) |
| available | quarantined | `QuarantineFile` | `security_admin`; a report or new detection names the file | Object moved under `quarantine/`; already issued signed URLs lapse within their TTL (≤ 300 s); emit `platform.file.scanned` (`result = blocked`, `detail_code = reported`) |
| quarantined | available | `ResolveQuarantine(release)` | `security_admin` + second approver; documented false positive | Audit; event re-emitted with `result = clean` |
| quarantined | rejected | `ResolveQuarantine(reject)` or lapse after `platform.quarantine_hold_hours` (72) | — | Object kept until retention deletes it (evidence for S-21 style reports) |
| available, rejected | deletion_pending | `RequestFileDeletion` (owner module) or `ExecuteRetention` | `platform.IsUnderLegalHold` false for the file's object, owner, practitioner, tenant and category (`35` R-122) | `retain_until` ignored for explicit owner deletions (account deletion, lab-requested deletion) |
| available | available (held) | `RequestFileDeletion` or `ExecuteRetention` | A hold covers the file | Not erased: `held` deletion receipt (counts only) and a `retention_deferrals` row; erased when the hold is released (R-122) |
| deletion_pending | deleted | `DeleteFileObject` (job) | Storage delete returned success or 404 | `deleted_at`, `deletion_receipt_id`; `original_filename` nulled |

### 3.5 retention_policies

```mermaid
stateDiagram-v2
  [*] --> draft : DraftRetentionPolicy
  draft --> draft : DraftRetentionPolicy edit
  draft --> published : PublishRetentionPolicy [legal_approver and data_owner differ] / DR, recompute retain_until
  published --> superseded : PublishRetentionPolicy of next version
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | draft | `DraftRetentionPolicy` (`legal_approver`, `data_owner`) | Category registered in `retention_targets` or a new category with its target migration merged | Row `version_no = max + 1` |
| draft | published | `PublishRetentionPolicy` | Publisher `legal_approver`; `second_approver` `data_owner`, different people; `legal_basis` filled; a shortening change gives at least `platform.retention_shortening_notice_days` (30) before `effective_from` if practitioner-visible | Previous version `superseded`; **DR** `RETENTION/publish` (it changes how long practitioner records live); `RecomputeRetainUntil` job for the category; E-49/L-20/S-14 revalidated; `is_provisional` may be cleared only here |

### 3.6 legal_holds

```mermaid
stateDiagram-v2
  [*] --> active : PlaceLegalHold [legal_approver]
  active --> released : ReleaseLegalHold [legal_approver, reason]
  released --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | active | `PlaceLegalHold` | `legal_approver`; `reference` present | Audit; the retention executor skips every candidate the hold covers from the next run; no event (holds are confidential; audit only) |
| active | released | `ReleaseLegalHold` | `legal_approver` | Audit; overdue data becomes due at the next daily run (its lag clock starts at release, so C15's lag metric is not falsely breached); the executor erases this hold's `retention_deferrals` and writes normal receipts citing them (`35` R-122) |

### 3.7 sla_definitions

```mermaid
stateDiagram-v2
  [*] --> draft : migration inserts version
  draft --> active : ActivateSlaDefinition [signoff_ref for C-linked clocks]
  active --> superseded : ActivateSlaDefinition of next version
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| draft | active | `ActivateSlaDefinition` (migration seed, then `data_owner` for ops clocks) | For a definition whose `commitment_ids` is not empty: `signoff_ref` names an approved 25 sign-off (A-27); the parameter key resolves through `getParameter` | Previous version `superseded`; running clocks keep their pinned version and snapshot target |

### 3.8 sla_clocks

`is_at_risk` is a flag on `running` clocks, not a state; `breached` is terminal except for `StopClock`.

```mermaid
stateDiagram-v2
  [*] --> running : StartClock / due_at computed, emit started
  running --> paused : PauseClock [reason allowed, DR] / emit paused
  paused --> running : ResumeClock [DR] / due_at extended, emit resumed
  running --> running : ExtendClock [reason allowed, DR] / new due_at, event extended
  running --> running : SweepClocks [elapsed over at-risk fraction] / is_at_risk, emit at_risk
  running --> breached : SweepClocks [now past due_at] / emit breached
  running --> stopped : StopClock / outcome met
  paused --> stopped : StopClock / outcome met
  breached --> stopped : StopClock / outcome missed
  breached --> breached : ExplainBreach / emit breach_explained
  stopped --> stopped : ExplainBreach [outcome missed]
  stopped --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | running | `StartClock` (owner module's command, kernel) | Caller's writer role = definition `owner_module`; no open clock for (`clock_code`, `subject_type`, `subject_id`); target resolved by `getParameter(target_parameter_key, now)` (or explicit `due_at` when `allows_explicit_due_at`) | Clock row (target snapshot, `parameter_version_ref`, calendar), `sla_clock_events(started)`; emit `platform.sla_clock.started` |
| running | paused | `PauseClock` | `reason_code ∈ allowed_pause_reasons`; `decision_record_id` of the caller's DR present (`00` §12.2); never for an empty list | `paused_at`, `paused_reason`; event row with DR; emit `platform.sla_clock.paused` |
| paused | running | `ResumeClock` | DR present | `paused_total_seconds += business time paused`; `due_at` recomputed; event row; emit `platform.sla_clock.resumed` |
| running | running (extended) | `ExtendClock(clock_id, new_due_at, reason, dr_id)` (kernel, owner module) | `reason ∈ allowed_extension_reasons`; `new_due_at > due_at`; DR present; for `SLA-APPEAL` the DR is the practitioner's agreement (`standing.appeal.deadline_extended`) (`35` R-113) | `due_at = new_due_at`; `sla_clock_events(extended)` with DR; breach time is measured against the extended date, so the record shows the extension rather than a pause |
| running | running (flag) | `SweepClocks` | `elapsed ≥ target × at_risk_fraction_bps / 10000` and not yet flagged | `is_at_risk`, `at_risk_at`; event row; emit `platform.sla_clock.at_risk` |
| running | breached | `SweepClocks` | `now() > due_at` | `breached_at`; event row; emit `platform.sla_clock.breached` (24, 25, 17 consume; practitioner-facing "late" copy comes from the owning module) |
| running, paused | stopped | `StopClock` | Caller is owner module | `stopped_at`, `outcome = met`, `stop_reason`; event row; emit `platform.sla_clock.stopped` |
| breached | stopped | `StopClock` | — | `outcome = missed` (the check `ck_sla_clocks__missed_if_breached` makes `met` impossible) |
| breached, stopped (missed) | same | `ExplainBreach` | Staff of the owner module's queue; `reason_code` from `sla_breach_explanation` codes; `note` ≤ 500 | `breach_explanation_code`, `breach_explained_at`; event row; emit `platform.sla_clock.breach_explained`; outcome unchanged |

A clock that breaches while `paused` cannot exist: the sweep only reads `running` clocks, and a paused clock's `due_at` is extended on resume. A `running` clock whose subject is withdrawn is stopped with `stop_reason = withdrawn`; its outcome is still computed (met if before `due_at`) and 20 decides whether withdrawn subjects count (`ledger_metric_key` method).

### 3.9 incidents

```mermaid
stateDiagram-v2
  [*] --> investigating : DeclareIncident or provider webhook
  investigating --> identified : PostIncidentUpdate
  identified --> monitoring : PostIncidentUpdate
  investigating --> monitoring : PostIncidentUpdate
  monitoring --> identified : PostIncidentUpdate [regressed]
  investigating --> resolved : ResolveIncident
  identified --> resolved : ResolveIncident
  monitoring --> resolved : ResolveIncident
  resolved --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | investigating | `DeclareIncident` (staff `incidents:write`), `ApplyStatusProviderUpdate` (Better Stack webhook), `pay.pay_run.late` (system, `kind = pay_run`), or `standing.chain.verification_failed` (system, `kind = integrity`, P1, `35` R-050) | `what_it_means` filled (S-12 "What this means for you"); components from the S-12 list | `INC-` ref; first `incident_updates` row; emit `platform.incident.updated`; push to Better Stack when declared here (one place to read, `ref` cross-linked) |
| any open | any open | `PostIncidentUpdate` | Body ≤ 2,000 chars; no personal or tenant data (lint) | Update row; emit `platform.incident.updated` |
| any open | any open | `RecordBreachAssessment` (`security_admin`, approved by `legal_approver`) | Incident `kind = personal_data_breach` | `breach_assessments` row with DR [BREACH]; starts `SLA-BREACH-AUTHORITY` from `detected_at` and, when notifying, `SLA-BREACH-NOTICE`; notices through 22 (`35` R-131, R-064) |
| any open | resolved | `ResolveIncident` | `resolved_at ≥ started_at` | `resolved_at`; emit `platform.incident.updated` (`status = resolved`; 15 credits Work log time when `work_log_credit`, D-35); post-incident summary required within `platform.postmortem_days` (5) when duration > 30 min (S-12) |

### 3.10 maintenance_windows

```mermaid
stateDiagram-v2
  [*] --> scheduled : ScheduleMaintenanceWindow [notice met, no pay run overlap]
  scheduled --> cancelled : CancelMaintenanceWindow
  scheduled --> in_progress : StartMaintenanceWindow [now at starts_at]
  in_progress --> overrunning : SweepMaintenance [now past ends_at] / new expected_end_at
  in_progress --> completed : CompleteMaintenanceWindow
  overrunning --> completed : CompleteMaintenanceWindow
  completed --> [*]
  cancelled --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | scheduled | `ScheduleMaintenanceWindow` (`security_admin`) | `starts_at - now() ≥ platform.maintenance_notice_hours` (72); `affected_hosts` never includes the public site; **no `pay.ListUpcomingPayRuns` run date or send window overlaps** (C5, S-08; fail closed if 17 is unreachable; Platform owns the rule, Finance owns the pay calendar, an override is a two-person change proposal with a DR; `35` R-148) | Emit `platform.maintenance_window.changed` (15 `ShiftDeadlinesForMaintenance` moves reservation expiries and due dates past the window, R-047; 22 sends notification type `platform.maintenance_scheduled`, R-063); S-08 banner from `announce_from` |
| scheduled | in_progress | `StartMaintenanceWindow` (job or staff) | — | KV key `maintenance:<host>` written so the edge serves S-08 even if Postgres is the thing under maintenance; Work log counting suspended by 15 via the event |
| in_progress | overrunning | `SweepMaintenance` or `ExtendMaintenanceWindow` | `now() > ends_at` | `expected_end_at` (S-08 "New estimate 05:00"); event; if a pay run now falls inside, page the founder (manual runbook) |
| in_progress, overrunning | completed | `CompleteMaintenanceWindow` | — | KV key removed; "We're back" banner for 1 h; event |
| scheduled | cancelled | `CancelMaintenanceWindow` | — | Event (15 restores deadlines that had been moved) |

### 3.11 security_findings

```mermaid
stateDiagram-v2
  [*] --> open : RecordSecurityFinding
  open --> mitigated : UpdateSecurityFinding
  open --> resolved : UpdateSecurityFinding
  mitigated --> resolved : UpdateSecurityFinding
  open --> accepted : AcceptSecurityRisk [security_admin and legal_approver]
  mitigated --> open : UpdateSecurityFinding [regressed]
  resolved --> [*]
  accepted --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | open | `RecordSecurityFinding` (`security_admin`; S-21 disclosure intake) | Title contains no tenant data | `due_on` from `platform.vuln_fix_days_<severity>`; recompute affected `tenant_security_profiles.open_findings_count` |
| open | mitigated, resolved | `UpdateSecurityFinding` | Evidence note | Count recomputed; overdue findings appear on A-27 (C16 evidence) |
| open | accepted | `AcceptSecurityRisk` | Two people: `security_admin` + `legal_approver`; never for `critical` | Count still shows the finding to affected tenants as "accepted risk" on L-20 (never hidden) |

### 3.12 change_proposals

```mermaid
stateDiagram-v2
  [*] --> pending : ProposeChange
  pending --> approved : ApproveChange [different person, base version unchanged] / apply change
  pending --> rejected : RejectChange
  pending --> withdrawn : WithdrawChange [proposer]
  pending --> expired : ExpireChangeProposals [expires_at passed]
  approved --> [*]
  rejected --> [*]
  withdrawn --> [*]
  expired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | pending | `ProposeChange` | Proposer holds the target's configure permission; no other pending proposal for the target | Audit `config_change` (`details.phase = proposed`) |
| pending | approved | `ApproveChange` | Approver ≠ proposer, holds the configure permission, not excluded; target's current version = `base_version_no` | Applies the change in the same transaction (new parameter/flag version with `second_approver_user_id`, or schedule update); **DR** `CONFIG/change` when the parameter `is_consequential` or the schedule is commitment-critical; audit |
| pending | rejected / withdrawn / expired | `RejectChange` / `WithdrawChange` / `ExpireChangeProposals` | — | Audit |

### 3.13 schedules (enabled flag)

Not a status column, but the transitions are guarded: `is_enabled` true → false for a schedule with `is_commitment_critical` only through an approved change proposal (§3.12), and a disabled critical schedule stops succeeding, so the composite heartbeat H3 (which pings only when every critical schedule's latest due slot succeeded within its `grace_seconds`) withholds its ping and the founder is paged, unless H3's expectation is adjusted as part of the same approved change (ADR-0030). Non-critical schedules toggle with `jobs:configure` and an audit row.

### 3.14 signing_keys

One `active` key per purpose (ADR-0018, `35` R-079).

```mermaid
stateDiagram-v2
  [*] --> active : RotateSigningKey [probe sign and verify ok] / previous active retired
  active --> retired : RotateSigningKey of the same purpose
  active --> compromised : MarkSigningKeyCompromised [security_admin and legal_approver]
  retired --> compromised : MarkSigningKeyCompromised [security_admin and legal_approver]
  retired --> [*]
  compromised --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | active | `RotateSigningKey(purpose)` (`security_admin`) | The new private key is in Doppler under `<PURPOSE>_SIGNING_KEY_<key_ref>`; a probe signature verifies against the registered public key | Previous `active` key of that purpose becomes `retired` (still published for verification); DR [ACCESS]; audit; emit `platform.signing_key.rotated`; publication files regenerated |
| active, retired | compromised | `MarkSigningKeyCompromised(key_ref)` | Two people: `security_admin` + `legal_approver`; DR | `compromised_at`; emit `platform.signing_key.compromised` (19 runs `record.resign_codes` for `purpose = record`; 21 re-signs current manifests; 20 does not subscribe (`35` R-033): RB-14 step 3 starts 20's job `ledger.resign_artifacts` for `purpose = artifact`, a command call, integration round 2); a compromised active key needs a `RotateSigningKey` in the same change; `30` incident; runbook RB-14 (`33`) |

## 4. Key workflows

Participants: `MOD` is any producing or consuming module; `PLT` is this module's code in the Next.js deployable; `JOBS` is the `pantheons-jobs` Worker (one cron, queue consumers, Workflows; ADR-0020, which supersedes ADR-0003); `PG` is Supabase Postgres; `CFQ` is Cloudflare Queues.

### 4.1 Outbox append, relay to Cloudflare Queues, delivery and replay

```mermaid
sequenceDiagram
  autonumber
  participant MOD as "MOD command"
  participant PG as "PG platform"
  participant JOBS as "JOBS relay"
  participant CFQ as "CFQ domain-events"
  participant API as "PLT /api/jobs"
  participant CON as "MOD subscriber"
  rect rgb(235,235,235)
    note over MOD,PG: producer transaction
    MOD->>PG: state change and DR
    MOD->>PG: append_outbox inserts event and outbox_pending
  end
  opt is_urgent
    MOD->>JOBS: after commit, relay nudge via service binding
  end
  JOBS->>PG: claim pending rows SKIP LOCKED, lease 60 s
  JOBS->>CFQ: sendBatch event ids in recorded_at order
  alt send ok
    JOBS->>PG: delete claimed outbox_pending rows
  else send failed
    JOBS->>PG: relay_attempts plus 1, available_at backoff
  end
  CFQ->>JOBS: consumer batch
  JOBS->>API: POST platform.deliver_event signed, event id
  loop each subscriber registered for the type
    API->>PG: ordering guard and receipt check
    alt earlier event of same aggregate unprocessed
      API-->>JOBS: deferred
    else already processed
      API-->>JOBS: skip
    else run
      rect rgb(235,235,235)
        note over CON,PG: consumer transaction
        API->>CON: handler
        CON->>PG: consumer writes and receipt processed
      end
    end
  end
  alt all processed or skipped
    JOBS->>CFQ: ack
  else any failed or deferred
    JOBS->>CFQ: retry with delay
    API->>PG: receipt failing with attempts
  end
  CFQ->>JOBS: after max retries to domain-events-dlq
  JOBS->>API: MarkConsumerDead, alert
```

1. **Append (kernel).** A producing command calls `ctx.emit(...)`, which calls `platform.append_outbox()` inside the command's transaction (writer role, `security definer`). The function validates the envelope against the producer's registered zod schema (done in TypeScript before the call) and `pii in ('none','pseudonymous')`, takes `pg_advisory_xact_lock` on the aggregate, sets `aggregate_seq = max + 1`, and inserts both `outbox_events` and `outbox_pending`. If the transaction rolls back, neither exists. Aggregates with natural keys derive `aggregate_id` with `app.uuid_v5` (`35` R-020).
2. **Nudge.** Events marked `is_urgent` (sign-in follow-ups, `iam.user.created` for E-01 practitioner creation by 11 with a short "setting up" state, `35` R-069; `standing.restriction.imposed`, `pay.payout.failed`) trigger, after commit, a fire-and-forget call through the `RELAY` service binding that runs one relay pass immediately (`10_identity_access.md` Q-10-19). Losing the nudge only delays delivery to the next minute.
3. **Relay.** The minute cron (§4.4) runs `RelayOutbox`: `update platform.outbox_pending set claimed_until = now() + 60 s, claim_token = $t where event_id in (select event_id from platform.outbox_pending where available_at <= now() and (claimed_until is null or claimed_until < now()) order by recorded_at, event_id limit platform.relay_batch_size for update skip locked)`. It sends the IDs (not payloads, which stay in Postgres and keep queue messages tiny) to `domain-events` with `sendBatch` (≤ 100 per call), then deletes the claimed pending rows by `claim_token`. A crash between send and delete re-sends: harmless, receipts dedupe. A failed send sets `available_at = now() + least(2^relay_attempts, 300) s`; `relay_attempts >= platform.relay_attempts_alert` (5) alerts. Lag alarm: oldest pending row older than `platform.relay_lag_alert_seconds` (300).
4. **Deliver.** The queue consumer in `pantheons-jobs` receives a batch (max 10, `max_batch_timeout` 5 s) and calls `POST /api/jobs/platform.deliver_event` with a signed job token per message. `DeliverEvent` loads the event and the subscribers registered in code for its `type` (each module's `subscribers.ts`), and runs each subscriber in its **own** transaction as actor `system` with `job = <consumer>`.
5. **Receipt and idempotency.** Inside each subscriber transaction the first statement is `insert into platform.consumer_receipts (consumer, event_id, status, ...) values (..., 'processed', ...) on conflict (consumer, event_id) do update set status = 'processed', processed_at = now() where consumer_receipts.status in ('failing','replay_requested') returning id`. No row returned means already processed: the transaction is rolled back and the subscriber is skipped. Otherwise the handler's writes commit together with the receipt. Two concurrent deliveries serialise on the unique index; the loser sees no row and skips.
6. **Ordering guard.** Consumers that declare `ordered: true` (most do; 25's queue projection, 22's notify) first check that no earlier event of the same aggregate, of a type this consumer subscribes to **and that passes the consumer's declarative filter in `subscribers.ts`** (by `owner_module`, `clock_code`, purpose …; filtered-out events never block, `35` R-135), lacks a `processed` or `dead` receipt for this consumer (index `ix_consumer_receipts__consumer__aggregate` plus `uq_outbox_events__aggregate`). If one does, the result is `deferred` and the message is retried with `platform.ordering_retry_seconds` (30). After `platform.ordering_max_wait_seconds` (900) the consumer proceeds and logs an ordering warning, because the earlier event is itself failing and will dead-letter on its own.
7. **Failure and retries.** A thrown handler rolls back its transaction; `DeliverEvent` writes `failing` with `attempts + 1` in a separate transaction. The Worker calls `message.retry({ delaySeconds: min(30 × 2^attempts, 3600) })`. Queue `max_retries = platform.consumer_max_attempts` (10, about 9 hours of back-off); each consumer's own `maxAttempts ≤ 10` in the subscriber registry is enforced by `DeliverEvent` (22's `comms.notify` uses 8; `35` R-134). Subscribers that already processed are unaffected by retries of the same message.
8. **Dead letters.** After the last retry Cloudflare moves the message to `domain-events-dlq`. After a restore, `DeliverEvent` treats an unknown event id as a no-op with a log line (ADR-0028). Its consumer calls `MarkConsumerDead` for every subscriber without a `processed` receipt, alerts Sentry and Better Stack, and raises the A-01 platform tile. Commitment-critical consumers page the founder.
9. **Replay.** Staff with `outbox:write` (`security_admin`, founder) call `RequestEventReplay(eventIds | consumer + time range, reason)` from the ops tooling (A-29 Platform tab): receipts move to `replay_requested` and `outbox_pending` rows are re-inserted. Only consumers without a `processed` receipt act. A whole-history rebuild of a projection (e.g. 25's queue projection) uses the consumer's own `Rebuild` job, not replay.
10. **Long work.** A subscriber that needs minutes or waits starts a Cloudflare Workflow through the `DurableProcess` port **after** its transaction commits, with the Workflow instance ID derived from the event ID so a redelivery cannot start a second instance.
11. **Archive.** `platform.archive_outbox` (daily) writes events older than 400 days to R2 as gzip JSON lines per day, records a deletion receipt (`kind = outbox_archive`) with the scope digest, then `app_retention` deletes those rows and their receipts.

### 4.2 Inbound provider webhooks

```mermaid
sequenceDiagram
  autonumber
  participant P as Provider
  participant WH as "PLT /api/webhooks/provider"
  participant PG as "PG webhook_inbox"
  participant CFQ as "CFQ webhooks-in"
  participant JOBS as JOBS
  participant ACL as "Owning module ACL"
  P->>WH: POST raw body and signature
  WH->>WH: verify signature over exact bytes
  alt signature invalid
    WH->>PG: insert row, signature_valid false, payload null
    WH-->>P: 401
  else duplicate provider_event_id
    WH-->>P: 200, nothing new
  else valid
    WH->>PG: insert row, payload after provider allowlist
    WH->>CFQ: send inbox id
    WH-->>P: 200 within 2 s
  end
  CFQ->>JOBS: batch
  JOBS->>ACL: POST platform.process_webhook, inbox id
  ACL->>ACL: map provider payload to module command
  ACL->>PG: command writes and receipt module.webhook.provider
```

1. `ReceiveWebhook` runs in the route handler `/api/webhooks/<provider>` with no session. It reads the raw body once, verifies the provider signature (`stripe-v1`, Wise RSA public key, Svix for Resend and Documenso, Didit HMAC, Better Stack shared secret, Cal.com HMAC) with keys from Doppler, then inserts `webhook_inbox`. For providers marked `pii:sensitive` (Didit) an ingest-time allowlist stores only the verified envelope with session reference, status, event ID and check outcomes (`35` R-092). Invalid signatures are stored without a payload and counted (a spike alerts `security_admin`), and answer 401.
2. Duplicates by `provider_event_id` answer 200 without a new row, so providers stop retrying. Providers without event IDs are deduplicated downstream by the ACL's natural key (`payout_attempt_events.provider_event_ref`, 17).
3. The inbox ID goes to the `webhooks-in` queue (separate from `domain-events` so a flood of provider events cannot delay domain events). If the enqueue fails after the insert, `platform.requeue_webhooks` (every 5 minutes) re-sends inbox rows without any receipt older than 2 minutes.
4. `ProcessWebhook` looks up the provider's registered ACL (`stripe` → 17 pay and 13 invoicing by event type; `wise` → 17; `didit` → 11; `resend` → 22; `documenso` → 13; `cal_com` → 13 and 12; `better_stack` → 26 itself; there is no helpdesk provider: inbound support mail arrives through 22's Resend inbound route, ADR-0021) and runs it exactly like a subscriber (§4.1 steps 5 and 7), consumer name `<module>.webhook.<provider>`.
5. Payload retention follows the provider's category (`webhook_payload_<provider>`; `webhook_payload_didit` is short, D-08); the ACL fetches full Didit detail from the vendor API when needed and never persists it. Supabase Auth hooks are never stored (they carry OTPs).

### 4.3 Files: register, upload, scan, signed access

```mermaid
sequenceDiagram
  autonumber
  participant U as "Browser"
  participant MOD as "Owning module command"
  participant PLT as PLT
  participant ST as "Supabase Storage"
  participant JOBS as JOBS
  participant OB as Outbox
  U->>MOD: start upload, declared type and size
  MOD->>PLT: RegisterUpload in module transaction
  PLT-->>U: signed upload URL, 10 min
  U->>ST: PUT object direct to storage
  U->>MOD: confirm upload
  MOD->>PLT: FinaliseUpload
  PLT->>ST: HEAD and stream to hash and sniff type
  alt missing or too large
    PLT-->>U: validation error with limit
  else ok
    PLT->>OB: enqueue scan
  end
  OB->>JOBS: platform.scan_file
  JOBS->>PLT: ScanFile
  PLT->>ST: stream object through structural checks
  alt clean
    PLT->>OB: platform.file.scanned clean
  else blocked
    PLT->>ST: move to quarantine prefix
    PLT->>OB: platform.file.scanned blocked
  end
  U->>MOD: download request
  MOD->>PLT: IssueSignedUrl after RLS read of owner row
  PLT->>PLT: RecordAudit download, tenant mirror if tenant file
  alt object age-encrypted by us
    PLT->>ST: stream ciphertext via StorageAdminPort
    PLT-->>U: StreamDecryptedFile, 64 KiB chunks
  else plain object
    PLT-->>U: 302 to signed URL, ttl from parameter
  end
```

1. **Register (kernel).** The owning module's command calls `RegisterUpload({ bucket, scope, ownerType, ownerId, classification, accessPermission, declaredMime, declaredSize, filename })` in its transaction. Platform builds `object_path` from the scope (`t/<lab_org_id>/<schema>/<entity>/<id>/<uuid>.<ext>` and so on, `00` §4); callers never pass a path, so the prefix check constraint can only fail on a bug. Per-bucket limits come from `platform.max_upload_bytes.<bucket>` (Supabase Free caps uploads at 50 MB, `02` row 7) and `platform.allowed_mime.<bucket>`. Signed upload and download URLs, `HEAD`, hash and scan streaming, quarantine moves and deletes go through `StorageAdminPort`, the only holder of `SUPABASE_STORAGE_ADMIN_KEY`, called only by these kernel file commands; every call writes `RecordAudit`; a CI import fence fails if the key name or the admin client constructor appears outside the adapter (ADR-0016, `35` R-072).
2. **Upload.** The browser uploads directly to Supabase Storage with the signed upload URL (no file bytes pass through the Worker, keeping CPU and memory inside Workers limits); this is one of the three ways a browser reaches Supabase (`35` R-071). JS-off forms post to a route handler that streams to storage. Objects for `pii:sensitive` buckets are never uploaded in plaintext: they are encrypted with `age` to `FILES_AGE_IDENTITY_V<n>` before upload (`tax-forms`: the server renders and encrypts the W-8BEN; `screening` (v1): staging prefix, encrypt, delete the staging copy; `evidence` objects the registering module tags `pii_sensitive`), and `files.age_identity_ref` records the recipient (R-078).
3. **Finalise.** `FinaliseUpload` (called by the owning module when the user confirms, or by the upload route) checks the object, streams it once to compute SHA-256 and sniff magic bytes, and moves the row to `uploaded`. Deliveries and evidence require the hash before anything references them.
4. **Scan (`structural_v1`).** `ScanFile` streams the object in the jobs Worker and rejects: magic bytes outside the declared family (`mime_mismatch`); PDFs with `/JavaScript`, `/JS`, `/Launch`, `/EmbeddedFile` or `/OpenAction` to a script (`pdf_javascript`); OOXML containing `vbaProject.bin` and any legacy OLE Office file (`office_macro`); archives whose expansion ratio exceeds `platform.archive_max_ratio` (100) or nesting depth 2 (`archive_bomb`); executables and scripts by magic number (`executable`). Images are accepted only as PNG, JPEG, WebP or GIF and are re-encoded when served publicly. `00` §14 calls this the structural scan status (`clean`, `blocked`); signature antivirus is added by ADR when the first lab requires it or S-21 accepts attachments (no free option runs in Workers); copy never says "antivirus" (§8, §11 Q-26-5, resolved by `35` R-023).
5. **Result.** Clean → `available` and `platform.file.scanned` (`result = clean`). Blocked → `quarantined`, the object moves under `quarantine/` so no signed URL can reach it, and the event carries `result = blocked` with `detail_code`. Owning modules react (11 CV → `rejected` "Try another file"; 15 media → item not queued; 22 attachments not linked).
6. **Read.** A download is always: the owning module's query reads the owner row under RLS (proving the actor may see it) → `IssueSignedUrl(fileId, purpose)` checks `status = 'available'`, re-checks `access_permission` for lab users and staff with `app.has_lab_permission` / `app.staff_can`, and returns a URL valid `platform.signed_url_ttl_seconds` (60 s; 300 s for delivery files; 120 s for Restricted-tier content; `35` R-071). Objects with `age_identity_ref` never get a signed URL: they are read through the decrypting Route Handler `platform.StreamDecryptedFile` (64 KiB chunks, the same `download` audit row as `IssueSignedUrl`; R-078). Every issuance writes `RecordAudit(action = download)`; tenant files are `client_visibility = visible` (L-19). Practitioner-private files are readable only by the owner and by staff holding the owner module's read permission with a purpose.
7. **Storage RLS.** `storage.objects` policies mirror the prefix rules (§6.2), so even a leaked anon key cannot list or read another tenant's prefix. Signed URLs (and `StreamDecryptedFile` for encrypted objects) are the only read paths for private buckets.
8. **Failure paths.** Upload URL expired → `ExpireAbandonedUploads` rejects the row and deletes any partial object. Storage unavailable → `dependency` error with retry (S-07 section variant). Scan job failure → retried; a file in `scanning` for more than `platform.scan_max_minutes` (30) alerts.

### 4.4 Minute dispatcher, jobs, Workflows and heartbeats

```mermaid
flowchart TB
  CRON["Cron Trigger every minute<br/>pantheons-jobs"] --> RELAY["RelayOutbox pass"]
  CRON --> DISP["DispatchDueJobs"]
  CRON --> HB0["Better Stack H1<br/>dispatcher alive, withheld on relay lag"]
  DISP --> READ["select schedules where is_enabled<br/>and next_due_at at or before now<br/>at most 4 concurrent"]
  READ --> CLAIM{"insert job_runs<br/>job_name plus slot key"}
  CLAIM -->|"unique violation"| SKIP["skipped, already claimed"]
  CLAIM -->|"inserted"| REL{"job in running release?"}
  REL -->|"no"| SKIPR["skipped, not_in_release"]
  REL -->|"yes"| KIND{"job kind"}
  KIND -->|"short"| CALL["POST /api/jobs/job signed token<br/>system actor"]
  KIND -->|"long or waits"| WF["create Workflow instance<br/>id equals job plus slot"]
  WF --> STEP["step.do calls /api/jobs/job/step<br/>idempotent step key"]
  CALL --> FIN["finish job_runs row"]
  STEP --> FIN
  FIN -->|"ok"| LS["schedule last_succeeded_at"]
  LS --> H3["check_critical_schedules every 5 min<br/>Better Stack H3 when all critical ok"]
  FIN -->|"failed"| RETRY["retry as attempt plus 1<br/>alert after max attempts"]
  DISP --> NEXT["advance next_due_at<br/>from cron expression"]
  PGC["Supabase pg_cron<br/>in-database only"] --> PART["create_audit_partitions<br/>refresh projections"]
```

1. **One cron, one dispatcher** (ADR-0020, `35` R-133). `pantheons-jobs` declares a single Cron Trigger `* * * * *` (fits the 5-cron Free limit and needs no redeploy to add jobs). Each tick runs `RelayOutbox` and `DispatchDueJobs`, then pings the dispatcher heartbeat H1. The dispatcher runs at most `platform.dispatch_max_concurrency` (4) jobs at once; new daily jobs use jittered minutes between 00:00 and 06:00 UTC (R-141).
2. **Schedules are code.** Each module's `jobs.ts` declares `{ jobName, cron (UTC), kind: 'short' | 'workflow', maxRuntimeSeconds, isCommitmentCritical, graceSeconds, environmentScope }` (`heartbeatRef` only for the dispatcher and pay day). Every schedule is a `platform.schedules` row; modules never declare their own Cron Triggers, and the only schedules outside the table are the GitHub Actions workflows `backup.yml` and `restore-drill.yml` (`35` R-140). `SyncSchedules` runs inside `platform.release_sync` after the traffic switch, preceded by `platform.release_preflight` before it (ADR-0032, R-143), in production and in staging; in staging it registers only `environment_scope = 'all'` schedules, so staging exercises event flows while money-moving and external-effect jobs (`production`) stay off. Preview Workers run no crons. A schedule removed from code is disabled, never deleted.
3. **Claim.** For each due schedule the dispatcher inserts a `job_runs` row with `idempotency_key` = the slot instant (`2026-10-16T09:00Z`); a schedule whose job the running release does not register (after a rollback) is recorded `skipped` with reason `not_in_release` (R-143). The unique index makes double dispatch (two overlapping ticks, a retried tick) a `skipped` row instead of a second run. `next_due_at` is advanced from the cron expression; missed slots after an outage are run once (catch-up of the latest missed slot only, except pay-run and retention jobs, which catch up every missed slot because each slot has distinct work).
4. **Run.** Short jobs: `POST /api/jobs/<job>` with a signed job token (HMAC over job name, run ID and expiry; secret `JOB_TOKEN_SECRET` in Doppler). A separate `CI_JOB_TOKEN_SECRET` signs CI tokens that `/api/jobs` accepts only for `content.preflight`, `ops.list_enforcement_tests`, `ops.record_enforcement_tests`, `platform.release_preflight`, `platform.release_sync`, `platform.deploy_guard` and `platform.record_restore_drill`, never for `pay.*`, `standing.*` or retention jobs (`35` R-090). A third secret, `BACKUP_JOB_TOKEN_SECRET` (Doppler `backup` only), signs tokens accepted only for `platform.issue_backup_urls` (integration round 2, `30` §4.6). The route handler resolves actor `system` with `job = <job>` and calls module commands; it never runs raw SQL that bypasses domain rules (`01` §8). Long jobs are Workflow instances named after the job that starts them (PascalCase of the job name + `Workflow`, e.g. `staffing.issue_ending_notices` → `IssueEndingNoticesWorkflow`; `PayRunWorkflow` and `DataExportWorkflow` stay as aliases; `WindDownWorkflow`, `DatasetExportWorkflow` and `LedgerFreezeWorkflow` are retired; Platform's own are `ExportAuditLogWorkflow` (job `platform.export_audit_log`, formerly `AuditExportWorkflow`), `ExecuteRetentionWorkflow` (job `platform.execute_retention`, formerly `RetentionWorkflow`) and `BuildSecurityPackWorkflow` (job `platform.build_security_pack`, formerly `SecurityPackWorkflow`); R-134). They are Workflow instances with instance ID `<job>:<slot>`; every `step.do` calls `/api/jobs/<job>/<step>` with a deterministic step key, recorded as a `job_runs` row with `trigger_kind = workflow_step`.
5. **Heartbeats** (ADR-0030, `35` R-138; replaces this section's earlier six-heartbeat allocation). Better Stack Free has 10 monitors; 7 are used: uptime U1 `pantheonsai.com` keyword, U2 `app.…/api/health/deep`, U3 `labs.…/api/health`; heartbeats **H1** dispatcher (every minute; it also covers the relay, which runs in the same tick, and is withheld when relay lag exceeds `platform.relay_lag_alert_seconds`), **H2** pay day (`pay.prepare_deadline_check`), **H3** composite `platform.check_critical_schedules` (every 5 minutes; pings only when every `is_commitment_critical` schedule's latest due slot succeeded within its `grace_seconds` and no critical consumer is `dead`; covers `platform.sweep_clocks`, `standing.seal_chain_day`, `standing.anchor_chain_day`, `standing.verify_chain`, `platform.execute_retention`, `pay.close_cycle`, `pay.resolve_unknown_payouts`, `pay.detect_late_pay`, `pay.enforce_hold_limits`, `ops.run_control_probes` and the restore drill), **H4** nightly backup (sent by `backup.yml`). Three slots are spare. Sentry's free cron monitor watches the dispatcher and its uptime monitor watches U2's target as a second channel. A missed heartbeat pages the founder. If the pay run fails, the founder runs it by hand the same day (RB-01) whenever the database is available; if it is not, the run is late and late-pay compensation applies automatically (C5, D-28; `35` R-118).
6. **Manual runs.** `TriggerJobManually` (staff `jobs:write`) inserts `trigger_kind = manual` with `idempotency_key = manual:<uuid>` unless the job declares slot semantics, in which case the operator picks the slot and the same uniqueness applies (a manual pay-run kick cannot double-pay).
7. **In-database maintenance** stays in `pg_cron` with no outbound calls: audit partition creation, `audit_daily_rollups` refresh, purge of ephemeral tables. Each `pg_cron` job writes its own `job_runs` row through `platform.record_job_run()`.
8. **Stuck runs.** `SweepStuckJobRuns` (every 5 minutes) marks `running` rows past `max_runtime_seconds` as `timed_out` and alerts.
9. **Queues.** Platform owns the one queue declaration (`35` R-134): `domain-events`, `iam-after-commit`, `email`, `webhooks-in`, `webhooks-out`, each with its own DLQ; every enqueue is backed by a sweepable database fact (a pending outbox row, an inbox row without a receipt, a job run).
10. **Deploy guard.** `platform.deploy_guard` (CI token) refuses deploys inside pay-run and Ledger-freeze windows, maintenance windows and open `critical` incidents (ADR-0032, R-143).
11. **CI-token endpoints** (ADR-0041, added in build). The rows of §7 whose trigger is a CI token are not schedules, so they are not in `jobs.ts` and the dispatcher's resolution never finds them; the door carries its own registry of them (`apps/web/src/server/job-endpoints.ts`). Two shapes: a **query endpoint** is `GET /api/jobs/<job>` (`platform.deploy_guard`, `ops.list_enforcement_tests`) with no `job_runs` row, no write and the query's own JSON as the body; a **command endpoint** is a `POST` like any job, except that the door opens the `job_runs` row itself (`<issuer>:<run id>`, `trigger_kind = manual`, one past the highest attempt) because a GitHub Actions workflow cannot — its `x-run-id` is a GitHub run id, not a `job_runs` id. Token verification is unchanged in both (§4.4 step 4, `36` §3, `35` R-090); what a GET drops is only `30` §6.2's run-row lookup, which a read has no reason to create. One successful run per caller run id (PLT-6): a re-post of a run id that already succeeded answers `PLATFORM.CONFLICT`.

### 4.5 SLA clocks

```mermaid
sequenceDiagram
  autonumber
  participant MOD as "Owner module command"
  participant PLT as "PLT clock functions"
  participant OPS as "25 getParameter"
  participant OB as Outbox
  participant SW as "JOBS sweep every 5 min"
  rect rgb(235,235,235)
    note over MOD,OB: owner transaction
    MOD->>PLT: StartClock code, subject, calendar context
    PLT->>OPS: getParameter target key at now
    OPS-->>PLT: value and version
    PLT->>PLT: due_at from add_business_time
    PLT->>OB: platform.sla_clock.started
  end
  rect rgb(235,235,235)
    note over MOD,OB: later owner transaction with DR
    MOD->>PLT: PauseClock reason, DR id
    PLT->>PLT: reason in allowed_pause_reasons
    PLT->>OB: platform.sla_clock.paused
  end
  SW->>PLT: SweepClocks
  PLT->>PLT: running clocks past at-risk fraction
  PLT->>OB: platform.sla_clock.at_risk
  PLT->>PLT: running clocks past due_at
  PLT->>OB: platform.sla_clock.breached
  MOD->>PLT: StopClock reason
  PLT->>OB: platform.sla_clock.stopped outcome met or missed
```

1. **Start.** The owning module's command calls `StartClock({ clockCode, subjectType, subjectId, labOrgId?, subjectPractitionerId?, calendarContext, dueAt? })` in its transaction. Platform pins the active definition version, resolves the target with `getParameter(target_parameter_key, now())` (C-prefixed keys come from 25's `ops.commitment_parameters`; a missing parameter fails closed with `PLATFORM.PARAMETER_MISSING`), snapshots it, and picks the calendar by `calendar_rule`: the contracting entity's calendar by default (`00` §7.2), the practitioner's residence country's `default_calendar_id`, the lab org's, or a fixed one.
2. **Due time.** `platform.add_business_time(calendar, started_at, target, unit)`: `business_days` counts whole business days in the calendar's time zone and sets `due_at` to the **end** of the last business day (23:59:59.999 local), so "within 10 business days" includes the tenth day; `business_hours` walks `business_hours_start`–`end` windows; `hours` and `calendar_days` are plain arithmetic; `same_day` is the end of the start day in the calendar zone (used by `SLA-PAY-RUN` with an explicit `due_at` at the end of `scheduled_pay_on`). Weekends come from `weekend_isodows`; holidays from `business_calendar_holidays`. A calendar with no holiday list for a year the clock spans fails closed (`PLATFORM.CALENDAR_INCOMPLETE`) and alerts, so a missing holiday list can never silently shorten a promise.
3. **Pause and resume.** Only for reasons in `allowed_pause_reasons`, each carrying the caller's DR (`00` §12.2). Resume adds the paused business time to `due_at`. A definition with no allowed reasons cannot be paused (C4 appeal clock, C2 notice clock).
3a. **Extend.** `ExtendClock(clock_id, new_due_at, reason, dr_id)` (kernel) moves `due_at` later only for reasons in `allowed_extension_reasons`; for `SLA-APPEAL` it requires the practitioner's agreement DR (`standing.appeal.deadline_extended`). Pause-and-resume would misreport breach time, so an agreed extension is recorded as itself (`35` R-113).
4. **Sweep.** `SweepClocks` (every 5 minutes, commitment-critical, covered by the composite heartbeat H3) reads `running` clocks through `ix_sla_clocks__status__due_at`, flags at-risk ones and breaches overdue ones, one transaction per clock, emitting the events. 25 projects them into A-01 queues; 24, 17 and owning modules react to `breached` (escalation, "Your challenge is late" copy in 16).
5. **Stop.** The owning module's deciding command calls `StopClock` in the same transaction as its DR. Outcome is computed, never passed: `met` if never breached, else `missed`.
6. **Explain.** `ExplainBreach` adds a reason code and a ≤ 500-character note (content lint forbids names and free personal detail) that 20 publishes as the Ledger footnote; the outcome stays `missed` (C6: "breaches are never silenced, only explained").
7. **Changing a target.** A new parameter version applies to clocks started after its `effective_from`; running clocks keep their snapshot (re-explainability, `00` §12.3).
8. **Previews.** `PreviewDueAt(clock_code, at, jurisdiction?)` computes the due instant a clock would get, with the same business calendar and no writes, so a page can promise "Reply by Mon 09:00 your time" before a clock exists (E-53; `35` R-137). A clock code missing from the catalogue fails closed at `StartClock`; the catalogue is `31` §9.7 (R-136).

### 4.6 Audit: record, L-19 view, export

```mermaid
sequenceDiagram
  autonumber
  participant ACT as "Staff, lab user, API key or job"
  participant MOD as "Module query or command"
  participant PLT as "PLT audit"
  participant L19 as "L-19 page"
  participant WF as "JOBS ExportAuditLogWorkflow"
  participant ST as "Storage audit-exports"
  ACT->>MOD: view, reveal, export, download or change
  MOD->>PLT: RecordAudit in same transaction
  PLT->>PLT: client_visibility from actor kind and tenant
  L19->>PLT: GetAuditLog filters, cursor
  PLT-->>L19: tenant rows plus practitioner rollups
  L19->>PLT: ExportAuditLog CSV or JSON
  PLT->>WF: start after commit
  WF->>PLT: read pages of audit_log_tenant_v
  WF->>ST: write file under tenant prefix
  WF->>PLT: RegisterUpload and audit export row
  PLT-->>L19: export ready, signed URL on click
```

1. **What is recorded.** Every read of tenant data by staff, every PII reveal (`RevealPii` in owning modules calls `platform.record_audit` with a `purpose_code`), every export and download, every permission, config and flag change, logins, API key use, and denied attempts (`result = denied`, `denial_code`). Reads of a practitioner's own data by that practitioner are not audited (no self-surveillance); a lab user's view of their own tenant's object is recorded as `view` with `client_visibility = visible`.
2. **Same transaction.** For commands, the audit row commits with the change. For reads (queries are read-only), the query path calls `RecordAudit` in its own short transaction **before** returning data; if the audit insert fails the data is not returned (fail closed, C16).
3. **Client visibility.** `RecordAudit` sets `client_visibility`: `visible` when `lab_org_id` is set and the actor is staff, a lab member, an API key or a system job acting on tenant data; `aggregate_only` for practitioner item views (D-19 aggregated by default); `none` otherwise. 10's references to `client_visible = true` mean `client_visibility = 'visible'`.
4. **L-19.** `GetAuditLog(labOrgId, filters, cursor)` reads `audit_log_tenant_v` for individual rows and `audit_daily_rollups` for the "Practitioners on project (aggregated): 412 item views" lines, with `suppressSmallN` on distinct-practitioner counts. Staff actors show display name and role (D-82, read through IAM) and the purpose code as "Delivery lead · project support". `GetAuditSummary` feeds the summary strip (staff access by reason, exports, permission changes, denied attempts this month).
5. **Export.** `ExportAuditLog` (lab `audit:export`, recent MFA per `iam.RequireRecentMfa` with `iam.step_up_max_age_seconds` = 600, `35` R-081) starts `ExportAuditLogWorkflow`, which pages the view and writes CSV or JSON Lines to bucket `audit-exports` under the tenant prefix, signs the file with `ArtifactSigner.sign('artifact', …)` (ADR-0018, `35` R-079), and records an audit `export` row (itself visible in L-19). The file expires under retention category `audit_export` (`platform` default 30 days).
6. **SIEM streaming** (L-19 "stream to SIEM") is v1: a cursor-paginated lab API `GET /api/v1/audit-events` with API key scope `audit:read`, so the lab pulls; no push channel to build (§11 Q-26-6, accepted per `35` R-165).
7. **Staff audit drawer** (Ops §0.3): `GetAuditTrail(objectType, objectId)` merges with 18's `GetDecisionTrail`.
8. **Retention.** Monthly partitions older than `platform.audit_retention_years` (7, provisional until D-08, `35` R-132) are dropped by `app_retention` with a receipt; content deletion never removes audit rows (L-19 "kept N years regardless of content deletion").

### 4.7 Retention execution with legal holds and receipts

```mermaid
flowchart TB
  START["ExecuteRetentionWorkflow daily 02:17 UTC"] --> POL["for each published policy<br/>with enabled targets"]
  RELH["legal hold released"] --> DEF["erase its retention_deferrals<br/>normal receipt citing deferral"]
  DEF --> REC
  POL --> CAND["call target candidates_function<br/>policy, as_of, limit"]
  CAND --> HOLD{"IsUnderLegalHold?"}
  HOLD -->|"yes"| SKIPH["held receipt, counts only<br/>retention_deferrals row"]
  HOLD -->|"no"| ERASE["erase_function as app_retention<br/>delete, redact, object_delete<br/>or drop_partition"]
  ERASE --> OBJ{"storage objects?"}
  OBJ -->|"yes"| FILES["files to deletion_pending<br/>DeleteFileObject"]
  OBJ -->|"no"| REC
  FILES --> REC["record_deletion_receipt<br/>counts and scope digest"]
  REC --> MIR["mirror_deletion_receipt<br/>JSON line to R2 deletion-replay"]
  REC --> EVT["emit platform.retention.executed"]
  EVT --> CERT{"tenant content?"}
  CERT -->|"yes"| PDF["render deletion certificate<br/>signed, L-20 link"]
  CERT -->|"no"| NEXTB["next batch until none due"]
  PDF --> NEXTB
  NEXTB --> LAG["check oldest due item<br/>against retention_max_lag_days"]
  LAG -->|"over"| ALERT["alert data_owner<br/>C15 internal metric"]
```

1. `ExecuteRetention` runs as `ExecuteRetentionWorkflow` (daily, commitment-critical, covered by H3). Category codes are the canonical list in `34` §4.2 (ADR-0023, `35` R-121); periods stay `is_provisional` until D-08, with the provisional values of R-132 (ticket bodies 13 months after resolution, ticket metadata 36 months, unattached AI answers 90 days, privacy records 3 years, reasoning on non-admitted applicants 365 days, recordings 30 days, audit log 7 years, letters after deletion "valid at issue" with signer role only). For each `published` policy and each enabled `retention_targets` row of its category it calls the owning module's `candidates_function(policy_id, as_of, limit)`, which returns IDs whose trigger date + `retain_days` has passed (trigger dates are the owning module's facts, e.g. 13's SOW retention end, 10's account deletion date).
2. Candidates for which `platform.IsUnderLegalHold` is true (an active hold by practitioner, lab org, project, object or category) are not erased: the executor writes a receipt with `status = 'held'` (counts only, no matter reference) and a `platform.retention_deferrals` row; when the hold is released it erases them and writes a normal receipt (`35` R-122).
3. The owning module's `erase_function` (`security definer`, owned by `app_retention`) deletes or redacts rows in batches of `batch_size`; modules keep their erase logic (`00` §2). File rows move to `deletion_pending`, and `DeleteFileObject` deletes the objects.
4. Each batch writes one `deletion_receipts` row (`kind = retention`, counts, bytes, `scope_digest_sha256` over the sorted IDs) and emits `platform.retention.executed` (`category_code`, `owner_module`, `receipt_id`, `lab_org_id`, `subject_practitioner_id` when single-subject, `object_ids` capped at 500 per event). 15 marks items `content_deleted`; 21 marks batches; 22 sends lab notices.
5. Tenant-content categories also produce a deletion certificate: a receipt page rendered from `deletion_receipts`, downloadable as a PDF produced by `PdfRenderer` and signed with `ArtifactSigner` (`35` R-165, R-152), stored in bucket `certificates` under the tenant prefix and linked from L-20 and L-15 (`21_delivery_datasets.md` Q-21.12).
6. Practitioner-visible receipts appear on E-49 ("Deleted on … with receipt ID DEL-…") through `ListDeletionReceipts`.
7. The C15 control: if the oldest due candidate is older than `platform.retention_max_lag_days` (7) the workflow alerts `data_owner`, and the internal metric "deletions executed on time" (A-26) records the miss.
8. Account deletion (10), privacy requests (24), owner self-deletes ("delete my CV") and lab-requested deletions do not wait for the daily run: the owning module erases inside its own command and calls `RecordDeletionReceipt` with the matching `kind`. Every one of these paths calls `platform.IsUnderLegalHold(scope)` first and defers held rows exactly as in step 2; a pgTAP test asserts that every registered `erase_function` calls the check (DQ-P3, R-122).
9. **Deletion replay.** After every deletion receipt commits, `platform.mirror_deletion_receipt` writes one JSON line (receipt id, target, erase function, pseudonymous ids or object keys, `executed_at`) to `pantheons-backups/deletion-replay/YYYY/MM/DD/` in R2, kept 400 days (category `deletion_replay`), retried like any consumer; a sweep re-sends receipts with no succeeded `job_runs` row keyed by the receipt id. Every restore and drill replays it before reopening (ADR-0028, `35` R-130).

### 4.8 Two-person changes: config parameters, flags, critical schedules

```mermaid
sequenceDiagram
  autonumber
  participant S1 as "Staff A"
  participant S2 as "Staff B"
  participant PLT as PLT
  participant STD as "18 RecordDecision"
  participant OB as Outbox
  S1->>PLT: SetConfigParameter key, value, effective_from, reason
  alt requires_two_person false
    PLT->>PLT: insert version, audit config_change
  else requires_two_person true
    PLT->>PLT: ProposeChange pending, audit
    S2->>PLT: ApproveChange proposal id
    PLT->>PLT: check approver differs and base version unchanged
    rect rgb(235,235,235)
      note over PLT,OB: one transaction
      PLT->>PLT: insert version with second approver
      opt is_consequential
        PLT->>STD: RecordDecision CONFIG change
      end
      PLT->>PLT: RecordAudit config_change
      PLT->>OB: platform.config_parameter.changed
    end
  end
```

1. `SetConfigParameter` validates the value against `value_type` and `constraints`; a C-prefixed key is rejected (`PLATFORM.COMMITMENT_PARAMETER_IN_25`): commitment parameters change only in 25 with sign-off (A-27).
2. Parameters with `requires_two_person` (rework caps, idle hold, retention lag, rate limits on money paths) and every `is_commitment_critical` schedule change go through `ProposeChange` → `ApproveChange` (§3.12). Consequential ones record a DR with reason family `CONFIG`.
3. `effective_from` may be in the future; `getParameter(key, at)` returns the version with the greatest `effective_from ≤ at`, so a scheduled change appears on the right day and past decisions stay re-explainable.
4. **Flags.** All flags live here; PostHog flags are never used (ADR-0029, `35` R-144). `SetFeatureFlag(key, rules, reason)` appends a version; evaluation is server-side only (`EvaluateFlags(actor, keys)`), deterministic per subject (`hash(flag_key, user_id or lab_org_id) mod 10000 < rollout_bps`), and returns booleans or variants to Server Components, never the rules. Kill switches on commitment-critical paths are two-person to turn **off** a protective behaviour, one-person to turn it **on** (fail safe).
5. **Caching.** Both resolvers cache per request and per isolate for `platform.config_cache_seconds` (30). `platform.config_parameter.changed` and `platform.feature_flag.changed` write a version stamp to KV that isolates compare on each request, so a kill switch propagates within seconds, not 30 s.
6. **Copy.** UI copy that states a parameter renders the same resolved value (`00` §12.3); public parameters are readable through `GetConfig` by pages.

### 4.9 Request pipeline: rate limits, idempotency keys and error references

```mermaid
flowchart TB
  REQ["Request at edge"] --> MW{"maintenance key<br/>in KV for host?"}
  MW -->|"yes"| S08["serve S-08 page 503"]
  MW -->|"no"| RL1{"Workers rate-limit binding<br/>policy for route"}
  RL1 -->|"over"| R429["429 with retry time"]
  RL1 -->|"ok"| ACT["resolve actor, open transaction"]
  ACT --> RL2{"money, data or quota path?<br/>CheckRateLimit in Postgres"}
  RL2 -->|"blocked"| R429
  RL2 -->|"ok"| IDK{"idempotency key<br/>supplied?"}
  IDK -->|"completed same hash"| REPLAY["return stored Result"]
  IDK -->|"different hash"| R422["422 key reused"]
  IDK -->|"in progress"| R409["409 still processing"]
  IDK -->|"new or none"| CMD["run command"]
  CMD -->|"ok"| DONE["CompleteIdempotencyKey, commit"]
  CMD -->|"error"| ERR["rollback, RecordErrorReference<br/>own transaction"]
  ERR --> S07["S-07 or inline error with ERR code"]
```

1. **Edge.** Middleware (edge runtime, `02` trap 3) first checks KV `maintenance:<host>`; then the Workers rate-limit binding with the route's policy (per IP hash for anonymous routes, per user or API key otherwise).
2. **Exact counters.** Paths that touch money, data export or vendor quotas call `CheckRateLimit(policyKey, subjectKey)` inside the request: an upsert on `rate_limit_counters` for the current fixed window that returns `blocked_until` when `hit_count` exceeds `platform.rate_limit.<policy>.limit`. Responses give an absolute retry time (`00` §11, P5). Denied lab API calls also write an audit `denied` row (L-19 shows them).
3. **Idempotency.** Commands that clients retry (all lab API POSTs with `Idempotency-Key`, staff commands per 25's rule, pay approvals) call `ClaimIdempotencyKey(scope, command, key, request_sha256)` first in the command transaction and `CompleteIdempotencyKey` last. Keys live `platform.idempotency_ttl_hours` (24).
4. **Errors.** Any `internal` or `dependency` error, and any 5xx, produces `RecordErrorReference` in its own short transaction (never the failed one): a fresh `ERR-XXXXXX` code, the correlation ID (also the Sentry tag), page ID and component. S-07 shows the code; "Contact a person" pre-fills it; support resolves it with `LookupErrorReference` (`support:read`). If even that insert fails (database down), the code is generated in the Worker and logged to Sentry and Workers Logs only; S-07 still shows it.
5. **S-07 safety line** is chosen by the page from facts it can verify (`AppError.details.safety`), e.g. the workspace's last autosave time from 15; Platform supplies the incident card (`GetServiceStatus(component)`).

### 4.10 Search

1. Owning modules index their own public or scoped documents through the kernel command `IndexDocument({ docType, sourceType, sourceId, sourceVersion, visibility, labOrgId?, requiredPermission?, title, bodyText, urlPath, fieldIds, tags })`, called synchronously inside the command that publishes, changes or retires the source (`RemoveDocument`) (`35` R-026, R-035). Platform subscribes to no event for indexing; producers do not list 26 as a consumer for it. Platform never reads other schemas. Stale writes (lower `source_version`) are ignored.
2. `Search(q, scope, filters, cursor)` builds a `websearch_to_tsquery('english', q)`, ranks with `ts_rank_cd` plus a `similarity(title, q)` boost from `pg_trgm` for typos, and runs **under the caller's RLS** (`authenticated` or `anon`), so visibility and tenant filters are database-enforced. Results carry `url_path` and a highlighted snippet (`ts_headline`).
3. S-06: `SuggestForMissingRoute(path)` asks route resolvers registered by owning modules (13 retired listings → closed M-05 page or M-19 panel waitlist; 19 revoked Record link; 23 moved content) and, failing that, searches the URL tokens for three suggestions. Lab hosts return the same 404 for "not found" and "no access" (S-06; `00` §11).
4. Ops queues search (A-01 family) and lab-side search (projects, batches, lab issues) use the same table with `staff` and `tenant` visibility.
5. Rate limit `platform.search_anon` protects anonymous search. Upgrade trigger: > 200k documents or typo-tolerant faceting → Meilisearch (`02` row 28).

### 4.11 Analytics with consent

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant PLT as "PLT TrackEvent"
  participant PG as "PG analytics_events"
  participant JOBS as "JOBS forwarder"
  participant PH as "PostHog via our domain"
  B->>PLT: consent choice on S-17 banner
  PLT->>PG: analytics_consents row, keyed hash
  B->>PLT: event name, page_id, properties
  PLT->>PLT: registered schema check, consent check
  alt unregistered or forbidden property
    PLT-->>B: 204, dropped and counted
  else no consent
    PLT->>PG: aggregate_only event, no distinct id downstream
  else consented
    PLT->>PG: event with keyed distinct hash
  end
  JOBS->>PG: batch unforwarded events every 5 min
  JOBS->>PH: capture batch, replay and autocapture off
  JOBS->>PG: forwarded_at, delete after buffer days
```

1. **Consent.** `RecordAnalyticsConsent` appends the choice with the S-17 version shown (23's `legal_document_versions`), the `gpc_signal` and `expires_at` (re-prompt after `content.cookie_consent_months` = 12). `platform.analytics_consents` is the only consent store; 23's S-17 page calls this command (`35` R-127). Default for practitioner and workspace surfaces is no product analytics until granted; marketing uses Cloudflare Web Analytics (cookieless, no banner, D-22).
2. **Events.** `TrackEvent` accepts only event names registered in code (`<area>.<page_or_component>.<event>`, `00` §6) with a zod schema per name. Schemas forbid free-text strings beyond enumerations, and the registry rejects any property named or shaped like keystrokes, pointer positions, per-keystroke timing, clipboard content, form values or screen recordings (C9). The workspace (`/w/*`) registers only coarse lifecycle events (brief opened, submitted, autosave conflict shown). `34` §7.4's refusal list is binding: no per-answer, shortcut, time-to-first-answer, scroll-depth or query-text events; domain facts are measured from the database through 20; registered marketing events are forwarded `aggregate_only` (no cookie, no ID), person-level only after consent (`35` R-128).
3. **Identity.** `distinct_sha256 = HMAC(ANALYTICS_ID_PEPPER, user_id)`; never an email or raw ID. `aggregate_only` events (strictly necessary counters such as 404 rate) carry no distinct ID downstream.
4. **Forwarding.** `platform.forward_analytics` (every 5 minutes) sends batches to PostHog through our reverse-proxied domain with `environment` set (`02` trap 9: one PostHog project), then deletes buffered rows after `platform.analytics_buffer_days`. PostHog project settings: session replay off, autocapture off, IP capture off. Nothing in the Ledger or any published figure reads PostHog (C6).
5. **Deletion.** On `iam.account_deletion.completed` Platform deletes the person in PostHog by distinct hash and erases that subject's consent rows after the consent-evidence period, writing a receipt (`kind = account_deletion`).

### 4.12 Incidents, maintenance and status (S-07, S-08, S-12)

```mermaid
sequenceDiagram
  autonumber
  participant BS as "Better Stack"
  participant PLT as PLT
  participant PAY as "17 Pay"
  participant OB as Outbox
  participant WRK as "15 Work"
  participant COM as "22 Comms"
  participant S12 as "S-12 status page"
  BS->>PLT: incident webhook, signed
  PLT->>PLT: ApplyStatusProviderUpdate upsert incident and update
  PLT->>OB: platform.incident.updated
  PAY->>OB: pay.pay_run.late
  OB->>PLT: OpenPayRunIncident, component pay_runs
  PLT->>BS: create incident via API after commit
  OB->>WRK: incident resolved with work_log_credit
  WRK->>WRK: CreditOutageTime per D-35
  OB->>COM: incident updates, tenant incident notice when affects_tenant_data
  S12->>BS: hosted page renders components and incidents
  S12->>PLT: GET public status JSON for pay runs panel
  PLT->>PAY: ListUpcomingPayRuns and recent runs
  PLT->>PLT: GetLedgerFigure share paid on time, C6
```

1. **One place to write.** Incidents and maintenance are authored in Better Stack (its status page is S-12 at `status.pantheonsai.com`, hosted off our stack so it stays up when we are down) or declared here by staff and pushed to Better Stack after commit. Better Stack webhooks mirror every change into `incidents`, `incident_updates` and `maintenance_windows` through `ApplyStatusProviderUpdate`, keyed by provider IDs so retries are idempotent.
2. **Pay runs are a component.** On `pay.pay_run.late` Platform opens an incident (`kind = pay_run`) on component `pay_runs` with "What this means for you" text from the pay template ("Your pay is late; late-payment compensation applies", gated by C5 copy gate) and links E-34. `pay.pay_run.sent` resolves it.
3. **Pay-runs panel.** Better Stack cannot render it, so S-12 embeds a small panel served from `GET /status/pay-runs.json` (public, cached 60 s at the edge): next 2 and last 6 runs from 17's `pay.ListUpcomingPayRuns` and run history, and "Share paid on time" through 20's `GetLedgerFigure` (never computed here, C6). Until 25 marks C5 live, the panel renders signed-in only (S-12 open question; copy gate through 23).
4. **Work log credit.** `platform.incident.updated` with `status = resolved` and `work_log_credit = true` drives 15's automatic outage credit (D-35, `15_work_execution.md` §4.13). When `affects_tenant_data = true`, 22's notification type `platform.tenant_incident_notice` informs lab security contacts (`35` R-064).
4a. **Integrity incidents.** On `standing.chain.verification_failed` Platform's handler `OpenIntegrityIncident` opens an S-12 incident of `kind = integrity` at P1: a broken DR chain is an incident, not a log line (C4, C6; `35` R-050).
5. **Maintenance.** `ScheduleMaintenanceWindow` refuses any overlap with a pay run (C5, D-58: Platform owns the rule because it owns the window; Finance owns the pay calendar; an override is a two-person change with a DR, `35` R-148). 17 does not subscribe to window changes (R-046, R-063). The S-08 advance banner reads `GetServiceStatus` from `announce_from`; during the window the edge serves S-08 from the KV key; `platform.maintenance_window.changed` lets 15 move brief deadlines by `deadline_shift_seconds` (`ShiftDeadlinesForMaintenance`, R-047) and 22 send `platform.maintenance_scheduled` to practitioners holding reservations in the window (S-08 subscribers are notified by Better Stack; R-063).
6. **S-07 incident card.** Error pages call `GetServiceStatus(component)` and show the open incident for that component, if any.
7. **Static fallback.** If Better Stack itself is down, `status.pantheonsai.com` fails over (DNS) to a static page on R2 that the forwarder rewrites every 5 minutes with the last known state.

### 4.13 Tenant security status (L-20)

1. `GetTenantSecurity(labOrgId)` composes: `tenant_security_profiles` (region, contact, last review, open findings count, incident state), project tiers from 13's `labs.ListProjects`, the retention table (`retention_policies` with `is_lab_visible` plus per-tenant deletion dates from owners' queries, e.g. 21's `ListDeletionCertificates`), deletion certificates (`deletion_receipts` with `is_lab_visible`), attestations, the subprocessor list and policy documents from 23, and the public signing keys (`ArtifactSigner`).
2. The profile projection is maintained by `RefreshTenantSecurityProfile` on `delivery.batch.content_deleted`, `platform.retention.executed`, `labs.project.created`, `labs.project.phase_changed`, `content.diligence_document.published`, `iam.sso_connection.changed` (`35` R-022), finding changes and incident changes, and nightly in full. No module reads tiers from the projection; 13 stays the owner.
3. Honest status: an attestation that does not exist renders the pre-live copy variant (D-14, copy gate from 25's register); an expired one shows `notice` with its renewal date, never hidden. Incident state reads "No incidents affecting your data" only when no open incident lists the tenant and `affects_tenant_data` is false for all open incidents; the breach-notification window comes from the commitment parameter `C16.lab_breach_notice_hours` (C16; never longer than a signed DPA; value set under D-84, `35` R-131).
4. "Download security pack" builds a zip through `BuildSecurityPackWorkflow` from 23's diligence documents, the tenant's certificates and the current release SBOM (`35` R-147); the download is audited (`client_visibility = visible`).
5. **Personal-data breaches** (ADR-0019, `35` R-131). An incident of `kind = personal_data_breach` gets a `platform.breach_assessments` row (risk assessment, regimes, decision to notify, DR with reason family `BREACH`). Clock `SLA-BREACH-AUTHORITY` runs from `detected_at` for `platform.breach_authority_notice_hours` (72, statutory default); `SLA-BREACH-NOTICE` runs for `C15.breach_notice_hours` (practitioners) and `C16.lab_breach_notice_hours` (labs). Notices go through 22 (R-064). The window values are a legal decision (D-84); `30` owns the incident and breach runbook (R-147).
6. **Signing keys on L-20.** The public keys shown are the `artifact` and `record` rows of `platform.signing_keys`, as published at `/.well-known/pantheons-signing-keys.json` (R-079).

### 4.14 Realtime private channels

Realtime is the only browser channel to Supabase besides Storage signed URLs and Auth's own sign-in endpoints; the Data API exposes no schema (ADR-0016, `35` R-071, R-075).

1. **All channels are private.** Platform's migration defines the `realtime.messages` policies, which admit only the topics `user:<app.uid()>`, `practitioner:<app.practitioner_id()>`, `brief:<id>` (with `app.has_active_brief_on(id)`) and `lab:<lab_org_id>` (with `app.has_lab_permission(lab_org_id, 'projects:read')`). Browsers subscribe with the user's JWT and the publishable key.
2. **Broadcast source.** Owning modules broadcast with `realtime.send()` inside the writer transaction, so the message is delivered on commit and never for a rolled-back change **[verify in the week-1 spike, ADR-0001; fallback: a server broadcast with the acting user's JWT, never an admin key]**.
3. **Revocation.** `app.actor_kind()` returns `anonymous` when the session in the JWT is revoked, so a revoked session loses its private channels at the next authorisation check (`00` §5.3 amended).
4. Messages carry IDs and status only, never personal data; the page re-reads facts through a Server Component.

### 4.15 Keys, signing and PDFs

1. **Envelope encryption without a cloud KMS** (ADR-0017, `35` R-077). The Platform library encrypts each value with a fresh AES-256-GCM DEK in the Worker (WebCrypto), wraps the DEK with AES-KW under a KEK held in Doppler and bound to the Workers as a secret. Two KEK families: `KEK_PII_V<n>` (`pii:sensitive` columns) and `KEK_SECRETS_V<n>` (third-party credentials: delivery destinations, webhook secrets, share-link tokens). Envelope (`bytea`): format byte, KEK id (e.g. `kek_pii_v1`), wrapped DEK, IV, ciphertext and tag; AAD = `<schema>.<table>.<column>:<row id>`. 22's `secret_key_id` and 21's "module KEK" both mean the KEK id. The registry `encryptedFields.ts` lists every encrypted column; CI fails on an unregistered `*_ciphertext` column. All wrapping goes through `KeyWrapPort`, so AWS KMS can replace it when a lab contract or SOC 2 control requires HSM-backed keys (paid trigger in `02` row 19).
2. **Rotation.** A new KEK version is added in Doppler; job `platform.rewrap_ciphertexts` re-wraps every DEK under it; the old KEK is destroyed after 30 days with DR `ACCESS/key_destroyed`. Each KEK version is escrowed by encrypting it to the offline backup `age` identity.
3. **Object encryption.** `age` (X25519) to `FILES_AGE_IDENTITY_V<n>` for `pii:sensitive` objects (§4.3, R-078); reads through `StreamDecryptedFile`.
4. **Signing** (ADR-0018, R-079). One port `ArtifactSigner.sign(purpose, canonicalPayload)` returns `{key_ref, signature}` using the `active` key of the purpose in `platform.signing_keys`. `RotateSigningKey(purpose)` probes sign and verify before activation; `MarkSigningKeyCompromised(key_ref)` is two-person (§3.14). Publication: `/.well-known/pantheons-signing-keys.json` (all keys with `purpose`) and the permanent filtered alias `/r/keys.json` (`purpose = record`). Runbook RB-14 (`33`).
5. **PDFs** (`35` R-152). Port `PdfRenderer` (library, no table) with one adapter: Cloudflare Browser Rendering (headless Chromium from a Worker, called from a Workflow step) rendering our own HTML templates **[verify the Workers Paid included browser time]**; fallback adapter `pdf-lib` for simple tabular documents. HTML is canonical; PDFs are signed with `ArtifactSigner`. Used for statements, notices, Record and Ledger PDFs, audit exports and deletion certificates.

## 5. Commands, queries, events

"Kernel" commands run inside the caller's transaction as `security definer` functions (`03` §2.6 rule 3); they are listed with the calling module as actor. "DR" means the command calls 18's `RecordDecision` in its transaction with the reason family in brackets. Commands marked *(added)* are not in `03` §3.17 and are proposed for the merged catalogue in `31`. Error codes are prefixed `PLATFORM.`.

### 5.1 Commands

**Events, jobs and the edge**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `AppendOutbox` (kernel) | any writer role | envelope fields (§2.2) | Registered `type`/`version`; payload passes its zod schema; `pii ≠ personal` | `outbox_events` + `outbox_pending`; `aggregate_seq` allocated | `PLATFORM.EVENT_SCHEMA_INVALID`, `PLATFORM.PII_IN_EVENT` | Event `id` | — |
| `RelayOutbox` (job) | system `platform.relay_outbox` | batch size | — | Claims, sends to `domain-events`, deletes pending rows | `DEPENDENCY` (queue) → backoff | `claim_token` | — |
| `DeliverEvent` (job) *(added)* | system `platform.deliver_event` | `eventId` | Event exists | Runs each subscriber in its own transaction with receipt (§4.1) | per subscriber | receipt unique index | — |
| `MarkConsumerDead` (job) *(added)* | system (DLQ consumer) | `eventId` | — | Receipts `dead`; alert | — | receipt status | A-01 tile |
| `RecordConsumerFailure` *(added in build, 37)* | system (`platform.deliver_event`) | `consumer`, event (id, aggregate), `errorCode` | The subscriber's own transaction rolled back | In a separate short transaction: receipt `failing`, `attempts + 1`, `last_error_code`, `first_failed_at` kept (§4.1 step 7) | — | (consumer, event id) | — |
| `FinishJobRun` *(added in build, 37)* | system (the `/api/jobs/<job>` handler) | `runId`, `status` (`succeeded`/`failed`), `outputSummary`, `errorCode?`, `errorRef?` | A `running` `job_runs` row for the run | `job_runs` row finished: status, `finished_at`, `duration_ms`, output summary, error code and `ERR-` ref (§4.4 step 4) | — | only a `running` row changes | — |
| `RequestEventReplay` *(added)* | staff `outbox:write` | `eventIds[]` or `consumer` + range, `reason` | Receipts `dead` or `failing` | `replay_requested`; pending rows re-inserted; audit | `PLATFORM.NOTHING_TO_REPLAY` | `idempotencyKey` | A-29 Platform tab |
| `ReceiveWebhook` | provider (unauthenticated route) | provider, raw body, headers | Signature verified first | `webhook_inbox` row (Didit payload allowlisted, `35` R-092); enqueue `webhooks-in` | 401 invalid signature | `provider_event_id` | — |
| `ProcessWebhook` (job) *(added)* | system | `inboxId` | `signature_valid` | Owning module's ACL command; receipt `<module>.webhook.<provider>` | per ACL | receipt | — |
| `SyncSchedules` *(added)* | system (step of `platform.release_sync`) | schedules from code, release | Production: all schedules; staging: `environment_scope = 'all'` only; never in preview (`35` R-140) | Upsert `schedules`; removed ones disabled; audit | — | release SHA | — |
| `ReleasePreflight` / `ReleaseSync` *(added)* | CI token (`platform.release_preflight`, `platform.release_sync`) | release manifest, SHA | Preflight before the traffic switch, read-only; sync after it | Preflight validates every catalogue (brief types, metric consumers, notification types, contact routes, schedules, flags, content) against production and can fail the deploy cleanly; sync applies them in order, and a failure rolls the Worker back (ADR-0032, `35` R-143) | `PLATFORM.RELEASE_PREFLIGHT_FAILED` | release SHA | — |
| `DeployGuard` *(added, query endpoint; implemented as the **query** `platform.DeployGuard` in §5.2, ADR-0041 — it writes nothing and §7 calls it a query, so it never was a command)* | CI token (`platform.deploy_guard`) | — | — | Returns blocking windows: pay runs near or in flight, Ledger freeze, maintenance, open `critical` incident (R-143) | — | — | — |
| `RecordRestoreDrill` *(added)* | CI token (`platform.record_restore_drill`) | drill results | Called by `restore-drill.yml` | `job_runs` row for `platform.restore_drill`; H3 breaks when no successful drill in 35 days (`35` R-130) | — | run id | A-29 |
| `DispatchDueJobs` (job) *(added)* | system (minute cron) | — | — | `job_runs` claims; calls or Workflow starts; `next_due_at` advanced | — | slot key | — |
| `TriggerJobManually` *(added)* | staff `jobs:write` | `jobName`, `slot?`, `reason` | Job registered; slot jobs need a slot | `job_runs` (`manual`); audit | `PLATFORM.JOB_UNKNOWN` | slot or `manual:<uuid>` | A-29 Platform tab |
| `SetScheduleEnabled` *(added)* | staff `jobs:configure`; 2p via `ProposeChange` when critical | `jobName`, `isEnabled`, `reason` | Critical → proposal | `schedules.is_enabled`; audit; DR [CONFIG] when critical | `PLATFORM.TWO_PERSON_REQUIRED` | `lock_version` | A-29 |
| `SweepStuckJobRuns` (job) *(added)* | system | — | — | `timed_out`; alert | — | run id | — |
| `ClaimIdempotencyKey` / `CompleteIdempotencyKey` (kernel) | any command | `scope`, `command`, `key`, `requestSha256`; result | §3.3 | Row in caller's transaction | `PLATFORM.IDEMPOTENCY_KEY_REUSED` (422), `CONFLICT` (409) | — | — |
| `CheckRateLimit` (kernel) *(added)* | any request path | `policyKey`, `subjectKey` | Policy registered | Counter upsert | `RATE_LIMITED` (429) with `retry_at` | window key | all |
| `CheckCriticalSchedules` (job) *(added)* | system `platform.check_critical_schedules` | — | Every 5 minutes | Pings Better Stack H3 only when every `is_commitment_critical` schedule's latest due slot succeeded within its `grace_seconds` and no critical consumer is `dead`; otherwise A-01/A-29 show which one broke it (ADR-0030, `35` R-138) | — | slot | A-01, A-29 |
| `RollupNoopJobRuns` (job) *(added)* | system `platform.rollup_noop_job_runs` | day | Runs older than 7 days | Inserts `job_run_daily_counts`, deletes the rolled-up no-op runs as `app_retention` with a receipt (`35` R-139) | — | (job, day) | — |
| `RecordErrorReference` *(added)* | any request path, own transaction | `correlationId`, `errorCode`, `pageId`, `component`, `httpStatus` | — | `reference_codes` row | — (falls back to log-only code) | correlation id | S-07, every page |

**Audit**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `RecordAudit` (kernel) | any module; queries in a short own transaction | actor, `action`, object, `labOrgId?`, `subjectPractitionerId?`, `purposeCode?`, `justificationRef?`, `result`, `details` | `details` matches the registered schema; `reveal_pii` needs a purpose | `audit_log` row with computed `client_visibility` | `PLATFORM.AUDIT_DETAILS_INVALID` (aborts caller) | — (append) | L-19, A-29, audit drawer, E-50 |
| `ExportAuditLog` | lab `audit:export` (recent MFA, `iam.step_up_max_age_seconds` = 600, `35` R-081); staff `audit_log:export` | filters, format (`csv`, `jsonl`) | Range ≤ `platform.audit_export_max_days` (366); rate limit `platform.audit_export` | `ExportAuditLogWorkflow`; file in `audit-exports`; audit `export` | `RATE_LIMITED`, `PLATFORM.EXPORT_RANGE_TOO_LARGE` | `idempotencyKey` | L-19, A-29 |
| `RollupAuditDaily` (job) *(added)* | system | day | Day closed | Upsert `audit_daily_rollups` (projection) | — | day | L-19 |

**Files**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `RegisterUpload` (kernel) | owning module | bucket, scope ids, owner, classification, `accessPermission`, declared MIME and size, filename | MIME allowed for bucket; size ≤ limit; owner exists (caller's responsibility) | `files` row `pending_upload`; signed upload URL | `PLATFORM.FILE_TYPE_NOT_ALLOWED` (422), `PLATFORM.FILE_TOO_LARGE` (422) | owner + client upload id | every upload page (E-02, E-03, E-06, E-49, L-04, L-15, A-22…) |
| `FinaliseUpload` (kernel) | owning module or upload route | `fileId` | Status `pending_upload`; object present; size ≤ max | `uploaded`, hash, sniffed type; enqueue scan | `PLATFORM.UPLOAD_MISSING`, `PLATFORM.FILE_TOO_LARGE` | status check | same |
| `ScanFile` (job) *(added)* | system | `fileId` | Status `uploaded` | `available` or `quarantined`; `platform.file.scanned` | `DEPENDENCY` → retry | file id | — |
| `QuarantineFile` *(added)* | `security_admin` | `fileId`, `reason` | Status `available` | `quarantined`; `platform.file.scanned` (`blocked`); audit | — | status check | A-29 Platform tab |
| `ResolveQuarantine` *(added)* | `security_admin` + second approver (release) | `fileId`, `decision`, `reason` | Status `quarantined` | `available` (re-emit clean) or `rejected`; audit | `PLATFORM.TWO_PERSON_REQUIRED` | status check | A-29 Platform tab |
| `IssueSignedUrl` (kernel) | owning module query path | `fileId`, `purpose`, `disposition` | Status `available`; permission re-check for lab and staff actors; not for objects with `age_identity_ref` | Signed URL (60 s; 300 s delivery files; 120 s Restricted tier, `35` R-071) via `StorageAdminPort`; `RecordAudit(download)` | `NOT_FOUND` (404, also for no access), `PLATFORM.FILE_NOT_AVAILABLE` (409, scanning) | — | every download |
| `StreamDecryptedFile` (kernel) *(added; Route Handler; kernel list in `03` §2.6 since integration round 3, ADR-0033)* | owning module query path | `fileId`, `purpose` | As `IssueSignedUrl`; object has `age_identity_ref` | Streams and decrypts in 64 KiB chunks; same `download` audit row; no signed URL to ciphertext is ever issued to a browser (`35` R-078) | as `IssueSignedUrl` | — | E-33 (W-8BEN), A-22 evidence |
| `RequestFileDeletion` (kernel) *(added)* | owning module | `fileId` or owner, `kind` | `platform.IsUnderLegalHold` checked first (`35` R-122) | Not held: `deletion_pending`. Held: no deletion; `held` receipt (counts only) and a `retention_deferrals` row; returns `deferred` so the page can say the file is kept under a legal obligation | — | status check | E-51, L-15 |
| `DeleteFileObject` (job) *(added)* | system as `app_retention` | `fileId` | `deletion_pending` | Storage delete; `deleted`; receipt (batched) | `DEPENDENCY` → retry | file id | — |
| `ExpireAbandonedUploads` (job) *(added)* | system | — | `upload_expires_at` + 1 h passed | `rejected`; partial object deleted | — | file id | — |
| `SetFileRetention` (kernel) *(added)* | owning module | `fileId` or owner, `triggerAt` | Policy published | `retain_until` recomputed | — | — | — |

**Retention**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `DraftRetentionPolicy` *(added)* | `legal_approver`, `data_owner` | category, texts, `retainDays`, `triggerBasis`, `legalBasis`, visibility flags | Category registered | `draft` version | `PLATFORM.CATEGORY_UNKNOWN` | `lock_version` | (ops settings) |
| `PublishRetentionPolicy` *(added)* | `legal_approver` + `data_owner` (2p) | `policyId`, `effectiveFrom` | §3.5 guards | `published`; previous `superseded`; **DR** [RETENTION]; recompute job | `PLATFORM.TWO_PERSON_REQUIRED`, `PLATFORM.NOTICE_TOO_SHORT` | status check | E-49, L-20, S-14 |
| `PlaceLegalHold` / `ReleaseLegalHold` *(added)* | `legal_approver` | scope, categories, reason, reference | — | Hold row; audit | — | `lock_version` | (ops legal tools) |
| `ExecuteRetention` (job) | system as `app_retention` | `asOf` | — | §4.7; `IsUnderLegalHold` per candidate, `held` receipts and deferrals; releases erase deferrals; receipts; `platform.retention.executed` | per target, retried | (policy, target, as-of day, batch) | E-49, L-20 |
| `MirrorDeletionReceipt` (job) *(added)* | system `platform.mirror_deletion_receipt` | `receiptId` | Receipt committed | One JSON line to R2 `pantheons-backups/deletion-replay/YYYY/MM/DD/` (ADR-0028, `35` R-130) | `DEPENDENCY` → retry; sweep re-sends unmirrored receipts | receipt id | — |
| `RecordDeletionReceipt` (kernel) | writer roles, `app_retention` | kind, category, counts, digest, subject or tenant, visibility flags | — | Receipt with `DEL-` ref | — | caller's natural key | E-49, E-51, L-15, L-20 |
| `IssueDeletionCertificate` *(added)* | system | `receiptId` | Receipt `is_lab_visible` | Pre-allocates the receipt ID and `DEL-` ref, renders and signs the PDF, registers it in `certificates` (`owner_type = deletion_receipt`), then inserts the receipt with `certificate_file_id` in the same step. If rendering fails the receipt is inserted without it and the certificate is attached later as a file owned by the receipt (L-20 reads files by owner; receipts stay append-only) | `DEPENDENCY` (signer) → retry | receipt id | L-20, L-15 |
| `CheckLegalHold` (kernel) *(added in build, 37)* | owning module's erasure path; `legal_approver`, `data_owner` | scope type, `scopeId?`, `categoryCode?` | — | None: the same answer as `IsUnderLegalHold`, as a command, for the erasure paths that already run inside another module's transaction and cannot open a query of their own | — | read-only | E-49, L-20 |

**SLA clocks and calendars**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `StartClock` (kernel) | owner module (writer role must match `owner_module`) | `clockCode`, subject, `labOrgId?`, `subjectPractitionerId?`, `calendarContext`, `dueAt?`, `startDecisionRecordId?` | Active definition; no open clock for subject; parameter resolves; calendar complete | Clock `running`; event row; `platform.sla_clock.started` | `PLATFORM.CLOCK_ALREADY_OPEN` (409), `PLATFORM.PARAMETER_MISSING` (412), `PLATFORM.CALENDAR_INCOMPLETE` (412), `PLATFORM.CLOCK_OWNER_MISMATCH` (403) | open-subject unique index | E-05, E-14, E-28, E-32, E-41, E-42, A-01… |
| `ExtendClock` (kernel) *(added)* | owner module | `clockId`, `newDueAt`, `reasonCode`, `decisionRecordId` | `running`; reason in `allowed_extension_reasons`; `newDueAt > due_at`; DR present (for `SLA-APPEAL`, the practitioner's agreement DR) | `due_at` moved; event row `extended` (`35` R-113) | `PLATFORM.EXTENSION_REASON_NOT_ALLOWED` (412), `PLATFORM.PAUSE_REQUIRES_DR` (412) | status check | E-42, A-24 |
| `PauseClock` (kernel) | owner module | `clockId`, `reasonCode`, `decisionRecordId` | `running`; reason allowed; DR present | `paused`; `platform.sla_clock.paused` | `PLATFORM.PAUSE_REASON_NOT_ALLOWED` (412), `PLATFORM.PAUSE_REQUIRES_DR` (412) | status check | same |
| `ResumeClock` (kernel) | owner module | `clockId`, `decisionRecordId` | `paused` | `running`; `due_at` extended; `platform.sla_clock.resumed` | `CONFLICT` | status check | same |
| `StopClock` (kernel) | owner module | `clockId` or subject, `stopReason` | Not `stopped` | `stopped`, computed outcome; `platform.sla_clock.stopped` | `CONFLICT` | status check | same |
| `ExplainBreach` | staff of the owner's queue (`<owner>:decide`); `qa_lead`, `appeals_lead`, `finance_approver`… | `clockId`, `reasonCode`, `note` | `breached_at` set; note lint passes | Explanation fields; event row; `platform.sla_clock.breach_explained` | `PLATFORM.NOT_BREACHED`, `PLATFORM.NOTE_CONTAINS_PERSONAL_DATA` | `lock_version` | A-01, A-14, A-24, E-28 |
| `SweepClocks` (job) *(added)* | system | — | — | at-risk and breach events (§4.5) | — | (clock, event type) | A-01 |
| `ActivateSlaDefinition` *(added)* | migration seed; `data_owner` for non-C clocks | `definitionId`, `signoffRef?` | §3.7 | `active`; previous `superseded`; audit | `PLATFORM.SIGNOFF_REQUIRED` | status check | A-27 |
| `UpsertCalendarHolidays` *(added)* | `data_owner`; migration | `calendarCode`, year, dates, source | Year complete | Holiday rows; audit | — | (calendar, date) | — |
| `CheckCalendarCoverage` (job) *(added in build, 37)* | system `platform.check_calendar_coverage` | `year?` (default: next year) | Runs on 1 November, before clocks in that year would need it | Lists active calendars with no holidays for that year; a clock in that year fails closed until they are filled, so this is the warning that comes first | — | read-only | A-29 |

**Flags, configuration and change proposals**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `SetFeatureFlag` | staff `flags:configure` (owner module's lead or founder) | `key`, `rules`, `reason` | Rules pass `FlagRulesV1`; turning off a protective kill switch → proposal | New version; audit `flag_change`; `platform.feature_flag.changed` | `PLATFORM.FLAG_RULES_INVALID`, `PLATFORM.TWO_PERSON_REQUIRED` | `current_version_no` | A-29 Platform tab |
| `ArchiveFeatureFlag` *(added)* | staff `flags:configure` | `key` | No reference in code (CI check) | `archived_at` | — | — | — |
| `SetConfigParameter` | staff `config:configure` | `key`, `value`, `effectiveFrom`, `reason` | Not C-prefixed; value valid; two-person → proposal | New version; audit; DR [CONFIG] if consequential; `platform.config_parameter.changed` | `PLATFORM.COMMITMENT_PARAMETER_IN_25`, `PLATFORM.VALUE_INVALID` | `current_version_no` | A-29, A-27 (read) |
| `ProposeChange` / `ApproveChange` / `RejectChange` / `WithdrawChange` *(added)* | staff with the target's configure permission; approver ≠ proposer | `targetKind`, `targetKey`, `proposedChange`, `reason`; `proposalId` | §3.12 | Apply on approval; DR [CONFIG] if consequential; audit | `PLATFORM.SELF_APPROVAL`, `CONFLICT` (base moved) | status check | A-29 |
| `ExpireChangeProposals` (job) *(added in build, 37)* | system `platform.expire_change_proposals` | — | Proposal still `pending` past its `expires_at` (§3.12) | `expired`; the target is left exactly as it was, so a lapsed proposal is never applied by default | — | status check | A-29 |

**Search, analytics, incidents, security**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `IndexDocument` / `RemoveDocument` (kernel) | owning module commands, synchronously (`35` R-026, R-035) | §4.10 fields | `body_text` contains no personal data (owner's contract test) | Upsert or delete `search_documents` | `PLATFORM.SEARCH_DOC_INVALID` | `source_version` | S-06, M-04, M-16, E-52… |
| `RecordAnalyticsConsent` *(added)* | anonymous, any user; called by 23's S-17 page | `surface`, `state`, `policyDocumentVersionId`, `gpcSignal` | — | Consent row with `expires_at` (`35` R-127) | — | (subject, recorded second) | S-17 banner, E-50 privacy settings |
| `TrackEvent` | any page (server or beacon) | `name`, `pageId`, `properties` | Registered schema; consent | Buffered event or drop | — (always 204) | client event id | every page |
| `ForwardAnalytics` (job) *(added)* | system | — | — | PostHog batch; `forwarded_at` | `DEPENDENCY` → retry; drop after buffer | batch id | — |
| `DeclareIncident` / `PostIncidentUpdate` / `ResolveIncident` *(added)* | staff `incidents:write`; system for pay-run and integrity incidents | `kind`, title, components, impact, `whatItMeans`, `workLogCredit`, `affectsTenantData`, `affectedLabOrgIds` | Text lint (no personal or tenant data) | §3.9; `platform.incident.updated`; Better Stack sync after commit | `PLATFORM.COMPONENT_UNKNOWN` | `lock_version` | S-07, S-12, L-20 |
| `RecordBreachAssessment` *(added)* | `security_admin`, approved by `legal_approver` | `incidentId`, risk level, regimes, categories, counts, notify decisions, rationale | Incident `kind = personal_data_breach` | Append `breach_assessments`; **DR** [BREACH]; starts `SLA-BREACH-AUTHORITY` and, when notifying, `SLA-BREACH-NOTICE`; notices through 22 (`35` R-131, R-064) | `PLATFORM.TWO_PERSON_REQUIRED` | (incident, version) | A-29 |
| `ApplyStatusProviderUpdate` *(added)* | system (Better Stack ACL) | provider incident or maintenance payload | Signature valid | Upsert incident, update, window; events | — | provider IDs | S-12 |
| `ScheduleMaintenanceWindow` / `ExtendMaintenanceWindow` / `CancelMaintenanceWindow` *(added)* | `security_admin` | times, hosts, components, `deadlineShiftSeconds` | §3.10 (notice, no pay-run overlap; override only by a two-person change proposal with DR, `35` R-148) | Window; `platform.maintenance_window.changed` | `PLATFORM.MAINTENANCE_OVERLAPS_PAY_RUN` (412), `PLATFORM.NOTICE_TOO_SHORT` (412) | `lock_version` | S-08, S-12 |
| `StartMaintenanceWindow` / `CompleteMaintenanceWindow` *(added)* | system (job) or `security_admin` | `windowId` | §3.10 | KV key set or cleared; event | — | status check | S-08 |
| `SetTenantSecurityProfile` *(added)* | `security_admin` | region, contact, last review date | — | Profile; audit (client-visible) | — | `lock_version` | L-20 |
| `RotateSigningKey` *(added)* | `security_admin` | `purpose` | New key in Doppler; probe sign and verify | §3.14; `platform.signing_key.rotated`; publication regenerated (`35` R-079) | `PLATFORM.SIGNING_PROBE_FAILED` | (purpose, key_ref) | — |
| `MarkSigningKeyCompromised` *(added)* | `security_admin` + `legal_approver` (2p) | `keyRef`, reason | Key `active` or `retired` | §3.14; **DR** [ACCESS]; `platform.signing_key.compromised` | `PLATFORM.TWO_PERSON_REQUIRED` | key_ref | — |
| `RewrapCiphertexts` (job) *(added)* | system `platform.rewrap_ciphertexts` | KEK family, target version | New KEK version present | Re-wraps every DEK in registered columns; old KEK destroyed after 30 days with DR `ACCESS/key_destroyed` (`35` R-077) | `DEPENDENCY` → retry; resumable by cursor | (column, row id, version) | — |
| `EvaluateSlos` (job) *(added)* | system `platform.evaluate_slos` | hour | — | Append `slo_measurements` (`35` R-147) | retry | (slo, window) | A-01, A-29 |
| `RecordSecurityAssessment` / `RecordSecurityFinding` / `UpdateSecurityFinding` / `AcceptSecurityRisk` *(added)* | `security_admin` (+ `legal_approver` to accept) | §2.2 fields | §3.11 | Rows; profile counts | `PLATFORM.CANNOT_ACCEPT_CRITICAL` | `lock_version` | L-20, A-27 |
| `EraseAnalyticsSubject` *(added in build, 37)* | system (`platform.on_account_deletion_completed`) | `subjectSha256` | The hash is HMAC(`ANALYTICS_ID_PEPPER`, user id), which only the runtime can compute, so the subscriber refuses without that port rather than erasing nothing (§4.11 item 5, C15) | Deletes the subject's `analytics_consents` and `analytics_events`; deletion receipt; audit `delete` | `PLATFORM.DEPENDENCY_UNAVAILABLE` (no hash port) → retried | subject hash | E-49, E-51 |
| `BumpConfigStamp` *(added in build, 37)* | system (the §5.4 handler for 26's own config and flag events) | `kind`, `key`, `versionNo` | — | Returns the KV version stamp its consumer flow writes; a command may not call KV itself (00 §10), and `platform.config_cache_seconds` bounds the staleness until the stamp is wired (§4.8 item 5) | — | (kind, key, version) | A-29 |
| `OpenPayRunIncident` / `ResolvePayRunIncident` *(added in build, 37)* | system (on `pay.pay_run.late` and `pay.pay_run.sent`) | `payRunId` | One open `pay_run` incident at a time; public text names the component only, never a run, a person or an amount (§5.1 "Text lint", C16) | Opens or resolves the S-12 incident with its first update; `platform.incident.updated` | — | the open incident of that kind | S-12 |
| `OpenIntegrityIncident` *(added in build, 37)* | system (on `standing.chain.verification_failed`) | `detail?` | One open `integrity` incident at a time (§4.12 item 4a, `35` R-050) | A `critical` incident on `public_site` saying recorded decisions are unchanged and the check itself is under investigation; `platform.incident.updated` | — | the open incident of that kind | S-12 |
| `SweepMaintenance` (job) *(added in build, 37)* | system `platform.sweep_maintenance` | — | §3.10 | Due windows started, overrunning ones marked, ended ones completed; `platform.maintenance_window.changed` | — | `lock_version` | S-08, S-12 |
| `RefreshTenantSecurityProfile` *(added in build, 37)* | system (the §5.4 handler for `platform.incident.updated`; every tenant on the nightly run) | `labOrgId?` (null = every tenant) | — | Recomputes the L-20 tenant security projection | — | (lab org) | L-20 |

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `GetAuditLog` | lab `audit:read`; staff `audit_log:read` | Paged rows (filters: date, actor type, action, object, result) + aggregated practitioner lines | Tenant: `audit_log_tenant_v` for own `lab_org_id`; staff: grant scope | L-19, A-29 Access log |
| `GetAuditSummary` *(added)* | lab `audit:read` | Month counts: staff access by purpose, exports, permission changes, denied | as above | L-19 |
| `GetAuditTrail` | staff (object's read permission); owner for own account events | Audit rows for one object, time-ordered | Staff scope; user: `subject_user_id = self` | Audit drawer (Ops §0.3), E-50 |
| `LookupErrorReference` *(added)* | `support_agent`, `security_admin` | Correlation ID, page, component, time | `support:read` | E-53, A-29 |
| `GetClock` / `ListClocksForSubject` | owning modules; pages via owners | Clock with due date, pause history, outcome | Owner module's subject rule; practitioner own subjects; tenant own | E-05, E-14, E-28, E-32, E-41, E-42 |
| `ListAtRiskClocks` | staff (queue permission) | Running clocks at risk or breached, by queue | Staff scope by `lab_org_id` | A-01 |
| `GetSlaDefinition` *(added)* | any authenticated | Active definition text for "how this clock works" copy | Public fields | E-41, E-42, A-27 |
| `ComputeDueAt` *(added, pure)* | any module | Due instant for (calendar, start, amount, unit) | — | E-05 "decision by" previews |
| `PreviewDueAt(clock_code, at, jurisdiction?)` *(added, pure; `35` R-137, R-070)* | any module, pages | Due instant a clock of that code would get if started at `at`, by the same business calendar; no writes | — | E-53 "Reply by Mon 09:00 your time", E-05, E-14 |
| `IsUnderLegalHold(scope)` *(added, kernel read helper; `35` R-122, R-070)* | every erasure path; staff | Whether an active hold covers the scope (`practitioner`, `lab_org`, `project`, `object`, `category`); never the matter reference | System and staff only | — |
| `GetTenantSecurity` | lab `security:read`; public subset for M-32 | §4.13 composite | Tenant own; public subset has no tenant data | L-20, M-32, portal footer |
| `ListRetentionPolicies` | public (`is_practitioner_visible` or `is_lab_visible`), staff | Published policies with provisional flags | Public read of published visible fields | E-49, L-20, S-14 |
| `ListDeletionReceipts` / `GetDeletionReceipt` | practitioner (own), lab `security:read` (own tenant), staff | Receipts with refs and counts | `is_practitioner_visible` own / `is_lab_visible` tenant | E-49, E-51, L-15, L-20 |
| `Search` | anon, any user | Ranked results with snippets | RLS on `search_documents` | S-06, M-04, M-16, E-16, E-52, lab and ops headers |
| `SuggestForMissingRoute` *(added)* | S-06 | Reason variant + 3 suggestions | Same 404 for no access on lab hosts | S-06 |
| `EvaluateFlags` (`GetFlag`) | server code | Booleans or variants for the actor | Rules never returned | every page |
| `getParameter` (`GetConfig`) | server code; pages for `is_public` | Value + version effective at `at`; C-prefixed via `ops.GetCommitmentParameter` | Public params to all; others server-side | every page stating a parameter |
| `GetServiceStatus(component?, lab_org_id?)` *(added; `35` R-137, R-070)* | any page, edge middleware, 24 (ticket tagging) | Open incidents by component, upcoming and active maintenance; with `lab_org_id`, whether an open incident affects that tenant | Public fields; tenant flag only for the tenant's own members and staff | S-07, S-08 banner, S-12, E-53 |
| `GetOpsHealth` *(added; `35` R-147, R-070)* | staff `jobs:read`; `/api/health/deep` (summary only) | Latest `slo_measurements`, relay lag, dead letters, critical schedules' state (the H3 inputs) | Staff; health endpoint returns `ok` and component booleans only | A-01 platform tile, A-29 |
| `ListSigningKeys` *(added; `35` R-079)* | public | Public keys with `key_ref`, `purpose`, status and dates; served as `/.well-known/pantheons-signing-keys.json` and `/r/keys.json` (`purpose = record`) | Public columns only | L-20, M-09, verify pages |
| `GetPayRunStatusPanel` *(added)* | S-12 panel JSON | Next 2 and last 6 runs, Ledger on-time figure | Public after C5 is live; signed-in before | S-12 |
| `ListJobRuns` / `ListSchedules` / `ListDeadLetters` *(added)* | staff `jobs:read`, `outbox:read` | Runs, schedules, failing and dead receipts | Staff | A-29 Platform tab, A-01 tile |
| `GetReferenceData` *(added)* | any | Countries, currencies with minor units, languages, calendars | Public | every form with a country or currency |
| `GetAnalyticsConsent` *(added)* | own subject | Current consent per surface | Own | S-17 banner, E-50 |
| `BusinessDaysBetween(calendar, from, to)` *(added in build, 37; pure read)* | owner modules; any page that states a working-day promise | Whole business days between two instants, in the calendar's own zone | — | E-42, A-24 |
| `ListSlaDefinitions` *(added in build, 37)* | staff; the A-27 catalogue and the clock-health tile | Every clock definition with code, version, status, name, unit and target parameter key | Reference data; no tenant or personal fields | A-01, A-27 |
| `ListIncidents` *(added in build, 37)* | anon, any user | Recent incidents, newest first, public fields only | Public columns only, as `GetServiceStatus`; never a person, a pay run or an amount | S-12 |
| `ListConfigParameters` *(added in build, 37)* | staff `config:read` | A-29's parameter table: key, owner module, value type, unit, description, public flag, current version | Staff only; the public ones are also readable through `GetConfig` | A-29 |
| `ListChangeProposals` *(added in build, 37)* | staff `config:read` | Two-person change proposals and their state (§3.12, §4.8) | Staff only | A-29 |
| `DeployGuard` *(moved here in build, ADR-0041)* | CI token (`platform.deploy_guard`), `GET /api/jobs/platform.deploy_guard` | `windows[]` with `kind`, `blocking`, `ref`, `title`, `reason`, end time and `unavailable`, for the four freeze windows of `33` §11.2; a fact it cannot read is reported `unavailable` **and** blocking | System actor for that job only; no person, amount or tenant in any field. Reads pay runs through 17's queries and the freeze through 20's, never across schemas | — (the `deploy-production.yml` gate, `33` §5.4) |

### 5.3 Events published

The "Consumers" column is informational and regenerated from the consumers' own §5.4 tables (in code, their `subscribers.ts`), which are normative (`35` R-032, ADR-0022); links a consumer does not list were struck. 20 never subscribes: it reads `rv_sla_clock_history` (R-033). 22's single catalogue-driven subscriber covers every notification type whose `trigger_events` include the event (R-034). 25's A-01 tiles read queries, not events (R-035).

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `platform.sla_clock.started` | 1 | `StartClock` | `clock_id`, `clock_code`, `definition_version`, `subject_type`, `subject_id`, `lab_org_id` (null when the clock has no tenant), `due_at`, `target_value`, `target_unit` | 25 (`ApplyClockEventToQueue`, queue projection); (20) reporting view `rv_sla_clock_history` |
| `platform.sla_clock.paused` | 1 | `PauseClock` | `clock_id`, `clock_code`, `subject_type`, `subject_id`, `due_at`, `reason_code`; the pause's Decision Record id is on the outbox envelope and not in the payload | 25 (`ApplyClockEventToQueue`); 22 where a catalogue type lists it |
| `platform.sla_clock.resumed` | 1 | `ResumeClock` | `clock_id`, `clock_code`, `subject_type`, `subject_id`, `due_at` | 25 (`ApplyClockEventToQueue`); 22 where a catalogue type lists it |
| `platform.sla_clock.at_risk` | 1 | Sweep | `clock_id`, `clock_code`, `subject_type`, `subject_id`, `due_at` | 25 (`ApplyClockEventToQueue`), 16 (`onChallengeClock`), 17 (holds, queries, runs), 18 (`onAppealClock`), 19 (`onPromotionClock`, v1), 24 (`support.on_clock_at_risk`), 22 (`staff.ticket_at_risk` for support clocks, `staff.promotion_decision_at_risk` for `SLA-PROMOTION`; v1, integration round 2) |
| `platform.sla_clock.breached` | 1 | Sweep | `clock_id`, `clock_code`, `subject_type`, `subject_id`, `due_at`, `breached_at`, `commitment_ids` | 25 (`ApplyClockEventToQueue`), 12 (`MarkOverdue`), 16 (`onChallengeClock`), 17, 18 (`onAppealClock`), 19 (`onPromotionClock`, v1), 22 (`standing.review_late` for `SLA-APPEAL`), 24 (`support.on_clock_breached`) |
| `platform.sla_clock.stopped` | 1 | `StopClock` | `clock_id`, `clock_code`, `subject_type`, `subject_id`, `due_at`, `outcome`, `stop_reason`, `stopped_at` | 25 (`ApplyClockEventToQueue`); (20) reporting view `rv_sla_clock_history` |
| `platform.sla_clock.breach_explained` *(added)* | 1 | `ExplainBreach` | `clock_id`, `clock_code`, `subject_type`, `subject_id`, `due_at`, `reason_code` (no note) | 25 (`ops.on_sla_clock_breach_explained` → `ApplyClockEventToQueue`); (20) reads `has_breach_explanation` from `rv_sla_clock_history` |
| `platform.file.scanned` | 1 | Scan completes or quarantine released | `file_id`, `owner_module`, `owner_type`, `owner_id`, `result` (`clean`, `blocked`), `detail_code` | 11 (CV and credential documents), 12 (`OnRequestedFileScanned`), 15 (item-import file status, R-047); each filters by `owner_module` |
| `platform.retention.executed` | 1 | Each executed retention batch | `receipt_id`, `category_code`, `owner_module`, `lab_org_id` (null when the batch is not a single tenant's), `subject_practitioner_id` (null when the batch is not a single practitioner's), `object_ids[]` (≤ 500), `row_count` | 15 (`MarkContentDeleted`), 26 (`RefreshTenantSecurityProfile`); 22 where a catalogue type lists it |
| `platform.incident.updated` | 1 | Any incident change | `incident_id`, `ref`, `kind`, `status`, `impact`, `affected_components`, `started_at`, `resolved_at`, `work_log_credit`, `affects_tenant_data`, `affected_lab_org_ids` | 15 (`CreditOutageTime`, D-35), 22 (`platform.tenant_incident_notice` when `affects_tenant_data`, R-064), 24 (`support.on_incident_updated`), 26 (`RefreshTenantSecurityProfile`) |
| `platform.maintenance_window.changed` *(added)* | 1 | Window scheduled, extended, started, completed, cancelled | `window_id`, `status`, `starts_at`, `ends_at`, `expected_end_at`, `affected_hosts`, `affected_components`, `deadline_shift_seconds` | 15 (`ShiftDeadlinesForMaintenance`, R-047), 22 (`platform.maintenance_scheduled`, R-063). 17 struck (R-046, R-063: `ScheduleMaintenanceWindow` refuses overlap) |
| `platform.config_parameter.changed` *(added)* | 1 | New parameter version | `key`, `version_no`, `effective_from`, `decision_record_id` | 26 (`BumpConfigStamp`) |
| `platform.feature_flag.changed` *(added)* | 1 | New flag version | `key`, `version_no`, `kind` | 26 (`BumpConfigStamp`) |
| `platform.signing_key.rotated` *(added)* | 1 | `RotateSigningKey` | `key_ref`, `purpose`, `previous_key_ref`, `activated_at` | none subscribe (publication is regenerated by the command) |
| `platform.signing_key.compromised` *(added)* | 1 | `MarkSigningKeyCompromised` | `key_ref`, `purpose`, `compromised_at`, `decision_record_id` | 19 (`onSigningKeyCompromised`, filter `purpose = record`, runs `record.resign_codes`); 21 (`onArtifactKeyCompromised`, filter `purpose = artifact`) (`35` R-079). 20 is not a consumer: RB-14 starts `ledger.resign_artifacts` (integration round 2, keeps `35` R-033 without exception) |

### 5.4 Events consumed

`03` §3.17 said "none at domain level". Platform consumes the following to keep projections and system pages current (§11 Q-26-4, resolved by `35` R-025). This table is normative for 26's subscriptions (R-032). Platform does not subscribe for search indexing (`IndexDocument` is a synchronous kernel command, R-035) nor for A-01 tiles (they read queries such as `ListAtRiskClocks`, R-035); `comms.send_budget.threshold_reached`, `ops.enforcement_test.failed` and `pay.reconciliation.exception_raised` are 22 staff alert types, not 26 handlers (R-050). The deletion replay mirror `platform.mirror_deletion_receipt` is not an event subscription: it runs after commit for each deletion receipt, with a sweep for missed ones (§4.7 step 9, `35` R-130).

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `pay.pay_run.late` | 17 | `OpenPayRunIncident` | Incident on `pay_runs` (S-12 "pay run late", auto-opened) | Retry; dead letter pages the founder (C5 visibility) |
| `pay.pay_run.sent` | 17 | `ResolvePayRunIncident` | Resolves the auto-incident if one is open; revalidates S-12 panel | Retry |
| `pay.pay_run.approved` | 17 | `RevalidateStatusPanel` | Edge cache purge for `/status/pay-runs.json` | Retry; harmless if lost (60 s TTL) |
| `delivery.batch.content_deleted` | 21 | `RefreshTenantSecurityProfile` | L-20 certificate list and deletion dates | Retry; nightly full refresh |
| `labs.project.created`, `labs.project.phase_changed` | 13 | `RefreshTenantSecurityProfile` | L-20 project list and tier display (13 stays the owner of tiers; `35` R-022) | Retry; nightly full refresh |
| `content.diligence_document.published` | 23 | `RefreshTenantSecurityProfile` | L-20 attestation cards (R-022) | Retry; nightly full refresh |
| `iam.sso_connection.changed` | 10 | `RefreshTenantSecurityProfile` | L-20 SSO status (R-022) | Retry; nightly full refresh |
| `standing.chain.verification_failed` | 18 | `OpenIntegrityIncident` | S-12 incident `kind = integrity`, P1; founder paged (`35` R-050) | Retry; dead letter is itself a P1 alert |
| `iam.account_deletion.completed` | 10 | `EraseAnalyticsSubject` | PostHog person deletion; consent rows erased after evidence period; receipt | Exponential retry 24 h; dead letter is a C15 incident |
| `platform.incident.updated`, `platform.retention.executed` | 26 | `RefreshTenantSecurityProfile` | `incident_state`, deletion dates | Retry |
| `platform.config_parameter.changed`, `platform.feature_flag.changed` | 26 | `BumpConfigStamp` | KV version stamp | Retry; 30 s TTL bounds staleness |

## 6. Permissions and RLS policies

### 6.1 Role × action matrix

Columns: `anon` anonymous; `prac` practitioner; `l_sec` lab_admin, lab_security_reviewer and lab_auditor (the roles holding `audit:read`/`audit:export`/`security:read`, `10_identity_access.md` §2.2); `l_oth` other lab roles (`security:read` only where 10's matrix grants it); `sup` support_agent; `sec` security_admin; `dat` data_owner; `leg` legal_approver; `own` the staff role that owns a clock's queue (e.g. `appeals_lead`, `qa_lead`, `finance_approver`, `vetting_reviewer`); `fnd` founder (holds `security_admin` and `data_owner` grants, but is still subject to two-person rules); `mod` an owning module's command (kernel call under its writer role); `system`.

| Action | anon | prac | l_sec | l_oth | sup | sec | dat | leg | own | mod | system |
|---|---|---|---|---|---|---|---|---|---|---|---|
| AppendOutbox, RecordAudit, ClaimIdempotencyKey, CheckRateLimit | — | — | — | — | — | — | — | — | — | ✓ | ✓ |
| RelayOutbox, DeliverEvent, MarkConsumerDead, DispatchDueJobs, SweepStuckJobRuns, SweepClocks, ExecuteRetention, ScanFile, ForwardAnalytics, CheckCriticalSchedules, RollupNoopJobRuns, MirrorDeletionReceipt, RewrapCiphertexts, EvaluateSlos | — | — | — | — | — | — | — | — | — | — | ✓ |
| ReleasePreflight, ReleaseSync, DeployGuard, RecordRestoreDrill | — | — | — | — | — | — | — | — | — | — | CI token only (`35` R-090) |
| RequestEventReplay | — | — | — | — | — | ✓ | — | — | — | — | — |
| TriggerJobManually | — | — | — | — | — | ✓ | ✓ (non-critical) | — | — | — | — |
| SetScheduleEnabled (critical) | — | — | — | — | — | 2p | 2p | — | — | — | — |
| ReceiveWebhook | provider signature | — | — | — | — | — | — | — | — | — | — |
| RegisterUpload, FinaliseUpload, IssueSignedUrl, StreamDecryptedFile, RequestFileDeletion, SetFileRetention | — | via owner | via owner | via owner | via owner | via owner | — | — | via owner | ✓ | ✓ |
| IsUnderLegalHold | — | — | — | — | — | ✓ | ✓ | ✓ | — | ✓ | ✓ |
| QuarantineFile | — | — | — | — | — | ✓ | — | — | — | — | — |
| ResolveQuarantine | — | — | — | — | — | 2p | — | — | — | — | lapse |
| ExportAuditLog | — | — | ✓ (own tenant) | — | — | ✓ | — | ✓ | — | — | — |
| GetAuditLog, GetAuditSummary | — | — | ✓ (own tenant) | — | scoped (masked) | ✓ | — | ✓ | — | — | ✓ |
| GetAuditTrail | — | own account events | — | — | scoped | ✓ | — | ✓ | scoped | — | ✓ |
| DraftRetentionPolicy | — | — | — | — | — | — | ✓ | ✓ | — | — | — |
| PublishRetentionPolicy | — | — | — | — | — | — | 2p | 2p | — | — | — |
| PlaceLegalHold, ReleaseLegalHold | — | — | — | — | — | — | — | ✓ | — | — | — |
| ListRetentionPolicies | ✓ (visible) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | ✓ |
| ListDeletionReceipts | — | own | own tenant | — | masked | ✓ | ✓ | ✓ | — | — | ✓ |
| StartClock, PauseClock, ResumeClock, ExtendClock, StopClock | — | — | — | — | — | — | — | — | — | ✓ (owner module only) | ✓ |
| PreviewDueAt, ComputeDueAt | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| ExplainBreach | — | — | — | — | — | — | — | — | ✓ | — | — |
| ListAtRiskClocks | — | — | — | — | scoped | ✓ | ✓ | — | scoped | — | ✓ |
| GetClock | — | own subjects | own tenant | own tenant (`projects:read`) | scoped | ✓ | ✓ | — | scoped | ✓ | ✓ |
| ActivateSlaDefinition | — | — | — | — | — | — | ✓ (non-C; C needs 25 sign-off) | — | — | — | migration |
| UpsertCalendarHolidays | — | — | — | — | — | — | ✓ | — | — | — | migration |
| SetFeatureFlag | — | — | — | — | — | ✓ | ✓ | — | — | — | — |
| SetConfigParameter, ProposeChange | — | — | — | — | — | ✓ | ✓ | — | — | — | — |
| ApproveChange | — | — | — | — | — | 2p (not own) | 2p (not own) | — | — | — | — |
| EvaluateFlags, getParameter | ✓ (public) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| IndexDocument, RemoveDocument | — | — | — | — | — | — | — | — | — | ✓ | ✓ |
| Search | ✓ (public) | ✓ | ✓ (tenant) | ✓ (tenant) | ✓ (staff docs) | ✓ | ✓ | ✓ | ✓ | — | — |
| RecordAnalyticsConsent, TrackEvent | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | — |
| DeclareIncident, PostIncidentUpdate, ResolveIncident | — | — | — | — | — | ✓ | — | — | — | — | pay-run incidents |
| Schedule/Extend/CancelMaintenanceWindow | — | — | — | — | — | ✓ | — | — | — | — | — |
| GetServiceStatus | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| GetTenantSecurity | public subset | — | ✓ | ✓ (`security:read`) | scoped | ✓ | ✓ | ✓ | — | — | ✓ |
| SetTenantSecurityProfile, RecordSecurityFinding, UpdateSecurityFinding | — | — | — | — | — | ✓ | — | — | — | — | — |
| AcceptSecurityRisk | — | — | — | — | — | 2p | — | 2p | — | — | — |
| RecordBreachAssessment | — | — | — | — | — | ✓ (assesses) | — | ✓ (approves) | — | — | — |
| RotateSigningKey | — | — | — | — | — | ✓ | — | — | — | — | — |
| MarkSigningKeyCompromised | — | — | — | — | — | 2p | — | 2p | — | — | — |
| ListSigningKeys | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| GetOpsHealth | — | — | — | — | — | ✓ | ✓ | — | — | — | ✓ |
| LookupErrorReference | — | — | — | — | ✓ | ✓ | — | — | — | — | — |
| ListJobRuns, ListSchedules, ListDeadLetters | — | — | — | — | — | ✓ | ✓ | — | — | — | ✓ |

"via owner" means the actor never calls the file command directly: the owning module's command or query authorises them and then calls the kernel function. Staff permissions introduced by this module (added to `iam.permissions` by 26's migration, mapped to roles by 10): `audit_log:read`, `audit_log:export`, `outbox:read`, `outbox:write`, `jobs:read`, `jobs:write`, `jobs:configure`, `webhook_inbox:read`, `retention:read`, `retention:configure`, `legal_holds:write`, `flags:configure`, `config:read`, `config:configure`, `incidents:write`, `security:configure`, `analytics:read`, `support:read`. Mapping: `security_admin` holds all except `retention:configure` and `legal_holds:write`; `data_owner` holds `retention:configure`, `config:*`, `flags:configure`, `jobs:*`, `analytics:read`; `legal_approver` holds `retention:configure`, `legal_holds:write`, `audit_log:read`, `audit_log:export`; `support_agent` holds `support:read` and `audit_log:read` (masked, scoped). Lab permissions used: `audit:read`, `audit:export`, `security:read` (defined in 10). API key scope added in v1: `audit:read` (§4.6 step 6). CI calls only the allowlisted job endpoints with a `CI_JOB_TOKEN_SECRET` token, never `pay.*`, `standing.*` or retention jobs (`35` R-090).

### 6.2 RLS policies

Browsers never query these tables: the Data API exposes no schema, and the Storage admin key is used only inside `StorageAdminPort` for object operations, never for PostgREST, RPC, SQL or Realtime (R-072); and every read and write runs server-side under `db.withActor`, which is the only code allowed to `set local role` (ADR-0016, `35` R-071, R-073), so the policies below apply to every server query. All RLS helpers (`app.*`) are owned, migrated and tested by Platform (R-086); every view is `security_invoker` and `security_barrier` (R-007). Every table: `enable row level security` and `force row level security`. Writes come only through `security definer` kernel functions (owned by role `platform_owner`, which no login uses) or through `writer_platform` for Platform's own commands; no `authenticated` insert/update policy exists on any Platform table except the two self-service ones listed. `app_system` has `select using (true)` on every Platform table. Append-only tables (`outbox_events`, `webhook_inbox` (append-only, retention-deletable, R-126), `audit_log`, `deletion_receipts`, `retention_deferrals`, `sla_clock_events`, `feature_flag_versions`, `config_parameter_versions`, `analytics_consents`, `incident_updates`, `breach_assessments`, `job_run_daily_counts`, `slo_measurements`) have only insert grants and the `platform.forbid_mutation()` trigger; `app_retention` is the only role with `DELETE`, and only on the erasable tables named in §2.2.

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| outbox_events, outbox_pending, consumer_receipts | `<table>__select__staff` | select | authenticated | `(select app.staff_can('outbox:read'))` |
| outbox_events | outbox_events__insert__kernel | insert | platform_owner | `true` (only through `platform.append_outbox`) |
| job_runs, schedules | `<table>__select__staff` | select | authenticated | `(select app.staff_can('jobs:read'))` |
| webhook_inbox | webhook_inbox__select__staff | select | authenticated | `(select app.staff_can('webhook_inbox:read'))`; `payload` column grant withheld for `provider = 'didit'` rows through access view `webhook_inbox_masked_v` |
| idempotency_keys, rate_limit_counters | `<table>__select__none` | select | authenticated, anon | `false` |
| job_run_daily_counts, slo_measurements | `<table>__select__staff` | select | authenticated | `(select app.staff_can('jobs:read'))` |
| retention_deferrals | retention_deferrals__select__staff | select | authenticated | `(select app.staff_can('retention:read'))` |
| breach_assessments | breach_assessments__select__staff | select | authenticated | `(select app.staff_can('security:configure')) or (select app.staff_can('legal_holds:write'))` (`security_admin` and `legal_approver`) |
| signing_keys | signing_keys__select__public | select | anon, authenticated | `true` on public columns (`key_ref`, `purpose`, `public_key`, `fingerprint_sha256`, `status`, dates); DR columns by column grant to staff `security:configure` |
| realtime.messages | messages__select__private_topics | select | authenticated | Topic is `user:<app.uid()>`, `practitioner:<app.practitioner_id()>`, `brief:<id>` with `app.has_active_brief_on(id)`, or `lab:<lab_org_id>` with `app.has_lab_permission(lab_org_id, 'projects:read')`; all channels private (`35` R-075, §4.14) |
| reference_codes | reference_codes__select__support | select | authenticated | `(select app.staff_can('support:read'))` |
| audit_log | audit_log__select__tenant | select | authenticated | `client_visibility = 'visible' and lab_org_id is not null and (select app.has_lab_permission(lab_org_id, 'audit:read'))` (read through `audit_log_tenant_v`) |
| audit_log | audit_log__select__staff | select | authenticated | `(select app.staff_can('audit_log:read', lab_org_id))` (null `lab_org_id` needs a grant with client scope `all`) |
| audit_log | audit_log__select__own_security | select | authenticated | `subject_user_id = (select app.uid()) and action in ('login','logout','permission_change','key_use','export')` (E-50 security events) |
| audit_log | audit_log__insert__kernel | insert | platform_owner | `true` |
| audit_daily_rollups | audit_daily_rollups__select__tenant | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'audit:read'))` |
| files | files__select__practitioner_owner | select | authenticated | `path_scope = 'practitioner' and practitioner_id = (select app.practitioner_id())` |
| files | files__select__tenant | select | authenticated | `path_scope = 'tenant' and (select app.has_lab_permission(lab_org_id, access_permission))` |
| files | files__select__staff | select | authenticated | `(select app.staff_can(access_permission, lab_org_id))` |
| files | files__select__public | select | anon, authenticated | `path_scope = 'public' and status = 'available'` |
| storage.objects (private buckets) | objects__select__none | select | anon, authenticated | `false` — private objects are reachable only through signed URLs issued by `IssueSignedUrl` |
| storage.objects (private buckets) | objects__insert__signed | insert | authenticated | Upload only with a signed upload token whose path equals a `pending_upload` row for the caller (`app.upload_token_matches(name)`) |
| storage.objects (`public-assets`) | objects__select__public | select | anon | `bucket_id = 'public-assets'` |
| retention_policies | retention_policies__select__public | select | anon, authenticated | `status in ('published','superseded') and (is_practitioner_visible or is_lab_visible)` |
| retention_policies, retention_targets, legal_holds | `<table>__select__staff` | select | authenticated | `(select app.staff_can('retention:read'))`; legal holds: `(select app.staff_can('legal_holds:write'))` |
| deletion_receipts | deletion_receipts__select__practitioner | select | authenticated | `is_practitioner_visible and subject_practitioner_id = (select app.practitioner_id())` |
| deletion_receipts | deletion_receipts__select__tenant | select | authenticated | `is_lab_visible and (select app.has_lab_permission(lab_org_id, 'security:read'))` |
| deletion_receipts | deletion_receipts__select__staff | select | authenticated | `(select app.staff_can('retention:read', lab_org_id))` |
| deletion_receipts | deletion_receipts__select__closed_account | select | anon | none; the signed-out E-51 confirmation renders the ref from the closing request, not from a table read |
| sla_definitions, business_calendars, business_calendar_holidays | `<table>__select__authenticated` | select | authenticated | `true` (definitions: `status <> 'draft'`) |
| sla_clocks, sla_clock_events | sla_clocks__select__practitioner | select | authenticated | `subject_practitioner_id = (select app.practitioner_id())` (events: via `clock_id` join) |
| sla_clocks, sla_clock_events | sla_clocks__select__tenant | select | authenticated | `lab_org_id is not null and (select app.has_lab_permission(lab_org_id, 'projects:read'))` |
| sla_clocks, sla_clock_events | sla_clocks__select__staff | select | authenticated | `(select app.staff_can(owner_module || ':read', lab_org_id))` |
| sla_clocks | sla_clocks__write__kernel | insert, update | platform_owner | `true`; update allowed only by the clock functions (column grants) |
| feature_flags, feature_flag_versions, config_parameters, config_parameter_versions, change_proposals | `<table>__select__staff` | select | authenticated | `(select app.staff_can('config:read'))` |
| config_parameters, config_parameter_versions | config__select__public | select | anon, authenticated | `is_public` (versions via parameter join) |
| countries, currencies, languages | `<table>__select__public` | select | anon, authenticated | `true` |
| search_documents | search_documents__select__public | select | anon, authenticated | `visibility = 'public' and published_at <= now()` |
| search_documents | search_documents__select__practitioner | select | authenticated | `visibility = 'practitioner' and (select app.actor_kind()) = 'practitioner'` |
| search_documents | search_documents__select__tenant | select | authenticated | `visibility = 'tenant' and (select app.has_lab_permission(lab_org_id, required_permission))` |
| search_documents | search_documents__select__staff | select | authenticated | `visibility = 'staff' and (select app.staff_can(required_permission, lab_org_id))` |
| analytics_consents | analytics_consents__select__own | select | authenticated | `subject_sha256 = (select app.analytics_subject_hash())` |
| analytics_consents | analytics_consents__insert__self | insert | anon, authenticated | `subject_sha256 = (select app.analytics_subject_hash())` (self-service; the hash is computed server-side from the session or first-party device cookie) |
| analytics_events | analytics_events__select__none | select | anon, authenticated | `false` (system only; staff analyse in PostHog) |
| analytics_events | analytics_events__insert__system | insert | app_system | `true` (`TrackEvent` runs as system after validation) |
| tenant_security_profiles | tenant_security_profiles__select__tenant | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'security:read'))` |
| security_assessments, security_findings | `<table>__select__staff` | select | authenticated | `(select app.staff_can('security:configure'))`; tenants read counts and summaries through `GetTenantSecurity` only |
| incidents, incident_updates, maintenance_windows | `<table>__select__public` | select | anon, authenticated | `true` for public columns (`affected_lab_org_ids` withheld by column grant; tenant-specific state via `GetTenantSecurity`) |

Cross-tenant denial tests: `audit_log`, `audit_daily_rollups`, `files` (and `storage.objects` by prefix), `deletion_receipts`, `sla_clocks`, `search_documents`, `tenant_security_profiles`, `realtime.messages` (`lab:` topics). Helper `app.analytics_subject_hash()` (stable, security definer) returns the keyed hash for the current session or device cookie; `app.upload_token_matches(name)` checks a signed upload against `files`.

## 7. Background jobs and schedules

All jobs below are registered in `platform.schedules` (or are queue consumers) and run through the minute dispatcher (§4.4) as actor `system`; Platform declares no other Cron Trigger and the only schedules outside the table are GitHub Actions `backup.yml` and `restore-drill.yml` (`35` R-140). Cron expressions are UTC; new daily jobs use jittered minutes between 00:00 and 06:00, and the dispatcher runs at most `platform.dispatch_max_concurrency` (4) at once (R-141). ★ marks commitment-critical jobs (two-person disable; watched by the composite heartbeat H3 through `grace_seconds`, except the dispatcher, which has its own heartbeat H1; ADR-0030, R-138).

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `platform.dispatch_due_jobs` ★ | Cloudflare Cron `* * * * *` (the only cron trigger) | slot minute | §4.4 dispatcher; skips jobs `not_in_release` | Heartbeat H1 every minute (and Sentry cron monitor); a missed heartbeat pages the founder |
| `platform.relay_outbox` ★ | same tick, plus after-commit nudge | `claim_token` | §4.1 relay | Shares H1 (withheld when lag > 300 s); `relay_attempts ≥ 5` alerts |
| `platform.check_critical_schedules` ★ | `*/5 * * * *` | slot | Composite check of every critical schedule's latest due slot and of dead critical consumers (§4.4 step 5) | Pings Better Stack H3 only when all pass; A-01 and A-29 name the schedule that broke it |
| `platform.deliver_event` | queue `domain-events` | (consumer, event id) | Runs subscribers with receipts | Backoff; each consumer's `maxAttempts ≤ 10` (`35` R-134); `domain-events-dlq` |
| `platform.mark_consumer_dead` | queue `domain-events-dlq` | event id | Receipts `dead`; alert | Founder paged for critical consumers |
| `platform.process_webhook` | queue `webhooks-in` | (consumer, inbox id) | Provider ACLs | Backoff, 10 attempts, `webhooks-in-dlq` |
| `platform.requeue_webhooks` | `*/5 * * * *` | inbox id | Re-enqueues inbox rows with no receipt after 2 min | Alert if > 0 for 15 min |
| `platform.sweep_clocks` ★ | `*/5 * * * *` | (clock id, event type) | At-risk and breach detection | Covered by H3; a sweep gap > 15 min alerts (clock events would be late) |
| `platform.sweep_stuck_job_runs` | `*/5 * * * *` | run id | `timed_out` | Alert |
| `platform.scan_file` | event (after `FinaliseUpload`) | file id | Structural scan | 3 retries; `scanning` > 30 min alerts |
| `platform.delete_file_objects` | `*/10 * * * *` | file id | Storage deletes for `deletion_pending` | Retry; > 24 h pending alerts `data_owner` |
| `platform.expire_abandoned_uploads` | `23 * * * *` | file id | Rejects stale `pending_upload` | Retry |
| `platform.execute_retention` (`ExecuteRetentionWorkflow`) ★ | `17 2 * * *` | (policy, target, as-of day, batch) | §4.7, including `held` receipts, deferrals and erasure of released deferrals | Per-step retry; covered by H3; lag over `platform.retention_max_lag_days` alerts `data_owner` |
| `platform.mirror_deletion_receipt` | after commit of each deletion receipt; hourly sweep `37 * * * *` for receipts with no succeeded run | receipt id | One JSON line to R2 `deletion-replay/` (ADR-0028, `35` R-130) | Retry like any consumer; unmirrored receipts older than 1 h alert (a restore would resurrect erased data) |
| `platform.rollup_noop_job_runs` | `43 0 * * *` | day | Rolls no-op runs of short-cadence jobs older than 7 days into `job_run_daily_counts` and deletes them (R-139) | Retry |
| `platform.recompute_retain_until` | event (policy published, owner trigger date set) | (policy id, owner) | Recomputes `files.retain_until` | Retry |
| `platform.archive_outbox` | `41 3 * * *` | day | Archive and delete outbox and receipts older than 400 days | Retry; never deletes without an R2 object and receipt |
| `platform.forward_analytics` | `*/5 * * * *` | batch id | PostHog capture | Retry; events older than buffer days dropped and counted |
| `platform.rollup_audit_daily` | `pg_cron` `11 0 * * *` | day | `audit_daily_rollups` for yesterday; today's partial row every hour (`pg_cron` `5 * * * *`) | Retry; L-19 shows "as of" time |
| `platform.create_audit_partitions` | `pg_cron` `0 4 1 * *` | month | Creates partitions three months ahead | Alert if fewer than two future partitions exist |
| `platform.purge_ephemeral` | `pg_cron` `47 * * * *` | table + hour | Deletes expired `idempotency_keys`, `rate_limit_counters`, `reference_codes`, `outbox_pending` orphans | Retry |
| `platform.expire_change_proposals` | `13 * * * *` | proposal id | `pending` past `expires_at` → `expired` | Retry |
| `platform.sweep_maintenance` | `* * * * *` (dispatcher) | window id + minute | Starts due windows, marks overruns, completes ended ones on provider signal | Alert on overrun; founder paged if a pay run is now inside |
| `platform.refresh_tenant_security_profiles` | `29 1 * * *` and on events (§5.4) | lab org id + day | Rebuild projection | Retry |
| `platform.write_status_fallback` | `*/5 * * * *` | minute | Static S-12 fallback page to R2 | Alert after 3 failures |
| `platform.check_calendar_coverage` | `7 9 1 11 *` | year | Lists calendars without next-year holidays | Alert `data_owner`; clocks fail closed in that year until filled |
| `platform.check_quota_usage` | `53 6 * * *` | day | Reads usage and alerts at 70% of each budget (`01` §3.6; `02` §6.4; `35` R-150): Supabase `pg_database_size` (alert at 350 MB, the Pro trigger, R-139), Better Stack slots (7 of 10 allocated), GitHub Actions minutes (1,400 of 2,000), Resend daily and monthly sends (incl. sign-in and inbound support mail), R2 storage (7 GB), Sentry errors and monitors, Cloudflare Queues and Workflows, PostHog events | Alert to founder |
| `platform.evaluate_slos` | `7 * * * *` | (slo, window) | Writes `slo_measurements` (`35` R-147) | Retry; feeds `GetOpsHealth` |
| `platform.rewrap_ciphertexts` | manual or event (new KEK version) | (column, row id, KEK version) | Re-wraps DEKs under the new KEK; old KEK destroyed after 30 days with DR (`35` R-077) | Resumable; alert on failure |
| `platform.reconcile_files` | `3 5 * * 0` | week | Storage objects without `files` rows and rows without objects | Report; never auto-deletes tenant objects |
| `platform.release_preflight` | CI token, before the traffic switch | release SHA | Validates every catalogue against production (ADR-0032, `35` R-143) | Deploy stops before any traffic moves; a critical schedule removed without a change proposal fails here |
| `platform.release_sync` (includes `platform.sync_schedules`) | CI token, after the traffic switch | release SHA | Applies schedules, flags and module catalogues in order (§4.4 step 2) | Failure rolls the Worker back (content keeps 23's "blocks the next deploy") |
| `platform.deploy_guard` | CI token, query | — | Blocking windows for deploys (R-143) | Deploy refused with the window and its end time |
| `platform.record_restore_drill` | CI token, from `restore-drill.yml` | run id | Records the drill result as a `job_runs` row for `platform.restore_drill` (R-130) | H3 breaks when no successful drill in 35 days |
| `platform.issue_backup_urls` *(integration round 2)* | Backup token (`BACKUP_JOB_TOKEN_SECRET`), from `backup.yml` | request id | Read-only: for up to 500 file IDs in the seven backed-up buckets (`35` R-130) returns signed download URLs (TTL 900 s) through `IssueSignedUrl` and `StorageAdminPort`; one `download` audit entry per batch, actor `ci:backup`; refuses any other bucket. Replaces a Storage S3 key in CI (`30` §4.6 item 3) | Refusal or error fails that night's object copy; H4 is not sent, so the backup heartbeat alerts |

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| Supabase Postgres (`pg_cron`, FTS, `pg_trgm`) | internal | `db` | All Platform tables | Down → S-07 / S-08; outbox keeps events safe | `02` row 5: Pro at first SOW or first pay run; DB > 350 MB (alert from `check_quota_usage`). Audit log, outbox and job runs are the largest tables; partitioning, the 400-day archive and the no-op job-run rollup keep them in budget (`35` R-139, R-150) |
| Supabase Storage | out | `StorageAdminPort` (the only holder of `SUPABASE_STORAGE_ADMIN_KEY`; ADR-0016, `35` R-072) | Objects in the catalogued private buckets (R-093); signed upload and download URLs, `HEAD`, hash and scan streaming, quarantine move, delete; every call audited | Dependency error with retry; scan job retries | Free 1 GB, 50 MB max upload; Pro 100 GB (`02` row 7). Move a bucket class to R2 if egress > 200 GB/month |
| Cloudflare Queues (`domain-events`, `iam-after-commit`, `email`, `webhooks-in`, `webhooks-out`, each with a DLQ; one declaration owned here, `35` R-134) | out and in | `EventBus` | Event and inbox IDs only | Send failure → pending row kept, backoff; consumer failure → retry, DLQ | Included in Workers Paid: 1 M operations/month, then $0.40/M (`02` row 12). Roughly 3 operations per message; alert at 70% |
| Cloudflare Workflows | out | `DurableProcess` | Instance per long job, step calls to `/api/jobs` | Step retry; instance ID dedupes | 500k steps/month included, then $0.80/100k; billing active since 10 Aug 2026 (`02` trap 13) |
| Cloudflare Cron Triggers | in | `JobScheduler` | One trigger per minute (ADR-0020) | Missed tick → next tick catches up; H1 pages | 5 crons on Free, 250 on Paid; we use 1 |
| Cloudflare Browser Rendering | out | `PdfRenderer` (fallback adapter `pdf-lib`) | Our HTML templates in, PDF out; called from a Workflow step (`35` R-152) | Render failure → retry; HTML stays canonical and available | Included browser time on Workers Paid **[verify]** (`02` row 35) |
| Cloudflare KV | internal | `EdgeState` | `maintenance:<host>`, config version stamp, rate-limit config snapshot | Read failure → treat as no maintenance, fall back to DB check | Paid: 10 M reads, 1 M writes included (`02` row 13) |
| Cloudflare Workers rate-limit binding | internal | `RateLimitPort` (one port for every non-auth policy; auth throttles stay in 10, `35` R-088) | Per-route counters at the edge | Eventual consistency; Postgres counters authoritative for money and data paths | Included (`02` row 13); Upstash pay-as-you-go if exact global counters are needed at high rates |
| Cloudflare R2 | out | `ArchiveStore` | Outbox archive, deletion replay log (`deletion-replay/`, 400 days), static status fallback, public assets; database and object backups are written by GitHub Actions `backup.yml`, not by Platform (ADR-0028, `35` R-130) | Retry; archive never deletes source without object; unmirrored deletion receipts alert | 10 GB-month free (`02` row 8); alert at 7 GB (R-150) |
| Better Stack | out and in | `StatusPort`, `HeartbeatPort` | Incidents, maintenance, status page components; heartbeats; incident webhooks | Better Stack down → static R2 fallback page; heartbeats lost → Sentry's cron monitor (dispatcher) and uptime monitor (U2's target) as the second channel | Free: 10 monitors and heartbeats, 1 status page (`02` row 17). Allocation per ADR-0030 (`35` R-138), 7 used: uptime U1–U3, heartbeats H1 dispatcher, H2 pay day, H3 composite critical schedules, H4 nightly backup; three spare. Paid trigger: the 11th monitor or a lab 24×7 SLA → responder licence $29/month. Free-plan commercial wording is a risk (`02` trap 12; fallback OpenStatus) |
| PostHog EU Cloud (analytics only; no feature flags, ADR-0029) | out | `AnalyticsSink` | Validated events with keyed IDs; person deletion | Down → buffer up to `platform.analytics_buffer_days`, then drop (analytics is never a source of truth) | 1 M events/month, one project (`02` row 16, trap 9). > 800k/month → PostHog for Startups. DPA via D-43 |
| Sentry | out | `ErrorSink` | Errors tagged with correlation ID and `ERR-` code; DLQ alerts | Down → Workers Logs only | Developer free: 5k errors (`02` row 15); > 4k/month for two months → Team $26 |
| Signature-based malware scanning | out (v1) | `MalwareScanner` | File stream or hash | Not at MVP; `structural_v1` only (structural scan status `clean`, `blocked`; copy never says "antivirus", `35` R-023) | Trigger: the first lab that requires it, or S-21 accepting attachments → signature antivirus by ADR (§11 Q-26-5) |
| `ArtifactSigner` (Ed25519; registry `platform.signing_keys`, private keys in Doppler) | internal | `ArtifactSigner.sign(purpose, canonicalPayload)` | Signatures for Record codes and PDFs (19, `record`), Ledger artefacts (20), delivery manifests (21), audit exports, deletion certificates and PDFs (`artifact`) | Signing failure blocks the export or certificate, retried | $0 (home: Platform; ADR-0018, `35` R-079) |
| Envelope encryption (Doppler-held KEKs) | internal | `KeyWrapPort`; registry `encryptedFields.ts` | DEKs wrapped with AES-KW under `KEK_PII_V<n>` / `KEK_SECRETS_V<n>` | KEK missing → command fails closed; rotation by `platform.rewrap_ciphertexts` | $0; HSM-backed keys required by a lab or SOC 2 control → AWS KMS behind the same port (`02` row 19; ADR-0017, `35` R-077) |
| Supabase Realtime | out | `RealtimePort` (`realtime.send()` in the writer transaction) | IDs and status on private topics (§4.14) | Delivery is best effort; pages re-read facts | Included in the Supabase plan (`02` row 5) |
| 25 Ops | sync query | `ops.GetCommitmentParameter` | C-prefixed parameter values and versions for `getParameter` | Missing or unreachable → fail closed (`PLATFORM.PARAMETER_MISSING`) | — |
| 17 Pay | sync query + events | `pay.ListUpcomingPayRuns`; `pay.pay_run.*` | Run dates and windows for the maintenance guard; S-12 panel | Unreachable → `ScheduleMaintenanceWindow` refuses (fail closed); S-12 panel shows "unavailable" with as-of | — |
| 20 Open Ledger | sync query + view | `GetLedgerFigure`; reads `rv_sla_clock_history` | S-12 "share paid on time"; clock outcomes | Figure unavailable → the cell shows "—" with the definition link, never a computed number | — |
| 13 Labs | sync query | `labs.ListProjects` | Project tiers for L-20 | L-20 shows tiers unavailable | — |
| 23 Content | sync query | diligence documents, subprocessors, `legal_document_versions`, copy gates | L-20 cards, consent policy version, S-12 gated copy | Fallback to pre-live copy variant | — |
| 10 IAM | sync query | `GetActorContext`, staff display names for L-19, `app.*` helpers | Actor, grants | Fail closed | — |
| 18 Standing | kernel | `RecordDecision` | DRs for consequential config, retention publish and critical schedule changes | Kernel failure aborts the command | — |

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| L-19 | Audit log | MVP | Primary | `GetAuditLog`, `GetAuditSummary`, `GetAuditTrail` (event drawer related events) | `ExportAuditLog`; v1 SIEM pull API |
| L-20 | Security and data handling | MVP | Primary | `GetTenantSecurity`, `ListRetentionPolicies`, `ListDeletionReceipts`, `ListSigningKeys`; 13 `ListProjects`; 21 `ListDeletionCertificates`; 23 diligence and subprocessors | `IssueSignedUrl` (certificates, pack), security pack workflow; "Request under NDA" is 23's `RequestDocument` |
| S-06 | 404 | MVP | Primary | `SuggestForMissingRoute`, `Search` | `TrackEvent` (`system.not_found.broken_link_reported`, aggregate-only, rate-limited) |
| S-07 | 500 / something broke | MVP | Primary | `GetServiceStatus(component)` | `RecordErrorReference`, `TrackEvent` (safety line variant shown) |
| S-08 | Maintenance | v1 | Primary | `GetServiceStatus` (banner from `announce_from`, page during window from KV) | — (subscribe is Better Stack's subscription) |
| S-12 | Status page | v1 | Primary | Better Stack page + `GetPayRunStatusPanel` (17 runs, 20 figure) | `DeclareIncident`, `PostIncidentUpdate`, `ResolveIncident`, `ApplyStatusProviderUpdate` (ops side) |
| A-01 | Ops home (queues overview) | MVP | Contributes (at-risk clocks, platform health tile: relay lag, dead letters, failed critical jobs) | `ListAtRiskClocks`, `ListDeadLetters`, `ListJobRuns`, `GetOpsHealth` | `ExplainBreach` |
| A-29 | Staff access and audit | MVP | Contributes (Access log tab; Platform tab for jobs, dead letters, flags, parameters, proposals) | `GetAuditLog`, `ListJobRuns`, `ListSchedules`, `ListDeadLetters` | `RequestEventReplay`, `TriggerJobManually`, `SetFeatureFlag`, `SetConfigParameter`, `ProposeChange`, `ApproveChange` |
| A-27 | Commitment Register status | MVP | Contributes (operational parameter log, clock definitions and sign-off refs, overdue security findings) | `GetSlaDefinition`, `getParameter` | `ActivateSlaDefinition` (after 25 sign-off) |
| A-26 | Ledger metrics console | MVP | Contributes (internal metric "deletions executed on time") | `ListDeletionReceipts`, retention lag | — |
| E-49 | Settings: privacy and data | MVP | Contributes (retention schedule, deletion receipts) | `ListRetentionPolicies`, `ListDeletionReceipts` | — |
| E-50 | Settings: security (MFA, sessions) | MVP | Contributes (security events, analytics consent) | `GetAuditTrail(object = user)`, `GetAnalyticsConsent` | `RecordAnalyticsConsent` |
| E-51 | Delete account | MVP | Contributes (receipt shown after deletion) | `GetDeletionReceipt` | `RecordDeletionReceipt` (by 10) |
| M-32 | Security and trust centre | MVP | Contributes (public subset of tenant security, incident badge) | `GetTenantSecurity` public subset, `GetServiceStatus` | — |
| S-17 | Cookie policy and preferences | MVP | Contributes (consent records) | `GetAnalyticsConsent` | `RecordAnalyticsConsent` |
| Ops detail pages (A-03, A-14, A-17, A-22, A-24…) | Audit trail drawer (Ops §0.3) | MVP | Contributes | `GetAuditTrail` (merged with 18's `GetDecisionTrail`) | — |
| E-05, E-14, E-28, E-32, E-41, E-42, E-53 | Pages stating a clock's due date | MVP | Contributes (due dates, pause and extension history through the owning module's query; previews before a clock exists) | `GetClock`, `ComputeDueAt`, `PreviewDueAt` | — |
| Lab and ops headers, M-04, M-16, E-16, E-52 | Global and section search | MVP | Contributes | `Search` | — |
| Every page | Flags, parameters in copy, error references, incident card | MVP | Contributes | `EvaluateFlags`, `getParameter`, `GetServiceStatus` | `TrackEvent`, `RecordErrorReference` |
| Every upload or download | Files | MVP | Contributes | — | `RegisterUpload`, `FinaliseUpload`, `IssueSignedUrl` (through owners) |

## 10. Invariants and edge cases

### 10.1 Invariants

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| PLT-1 | A state change and its outbox event commit together or not at all; no event exists for a rolled-back change | DB (`append_outbox` inside the caller's transaction) | `platform.outbox_atomic_with_state` |
| PLT-2 | `outbox_events`, `webhook_inbox`, `audit_log`, `deletion_receipts`, `retention_deferrals`, `sla_clock_events`, flag and parameter versions, `analytics_consents`, `incident_updates`, `breach_assessments`, `job_run_daily_counts`, `slo_measurements` are never updated; only `app_retention` deletes, and only past retention with a receipt | DB (grants, no policies, `forbid_mutation` trigger) | `platform.append_only_tables_reject_update_delete` (per table, every role), `platform.clock_events_append_only` |
| PLT-3 | A consumer acts on an event at most once: its writes and its `processed` receipt share one transaction | DB unique index + handler wrapper | `platform.redelivery_is_noop`, `platform.concurrent_delivery_single_effect` |
| PLT-4 | Per aggregate, an ordered consumer never processes event `n+1` before event `n` of a subscribed type that passes its declarative filter, unless `n` is dead or the wait limit passed (logged); filtered-out events never block (`35` R-135) | Domain (ordering guard) | `platform.ordering_guard_defers_out_of_order` |
| PLT-5 | Event payloads never carry `personal` data | Domain (zod + `pii` check) + DB check | `platform.event_pii_personal_rejected` |
| PLT-6 | A scheduled slot runs at most once successfully, however many ticks or manual triggers fire | DB (`uq_job_runs__job_name__idempotency_key__attempt` + skipped rule) | `platform.dispatcher_no_double_run` |
| PLT-7 | A commitment-critical schedule cannot be disabled or re-timed by one person | Domain (change proposal) + DB (approver ≠ proposer) | `platform.critical_schedule_disable_requires_two_people` |
| PLT-8 | A clock pause carries a DR and a reason in the definition's allowed list; a definition with no reasons is never paused | Domain + DB check on `sla_clock_events` | `platform.pause_requires_dr_and_allowed_reason` |
| PLT-9 | A breached clock's outcome is `missed`; explanation never changes it | DB `ck_sla_clocks__missed_if_breached` + domain | `platform.breach_cannot_be_cleared`, `platform.explain_keeps_outcome_missed` |
| PLT-10 | Only the definition's owner module can start, pause, resume or stop a clock | Kernel function checks caller's writer role | `platform.clock_owner_enforced` |
| PLT-11 | A running clock's target never changes when its parameter changes | Snapshot at start | `platform.parameter_change_does_not_move_running_clock` |
| PLT-12 | Business-day due dates never fall short because of a missing holiday list | Domain (fail closed `CALENDAR_INCOMPLETE`) + yearly coverage job | `platform.missing_holidays_fail_closed` |
| PLT-13 | A file's storage prefix always matches its scope and tenant | DB `ck_files__prefix_matches_scope`; paths built only by Platform | `platform.storage_prefix_matches_tenant` |
| PLT-14 | No signed URL is issued for a file that is not `available`, or without an RLS-checked read of its owner and a permission re-check | Domain + `IssueSignedUrl` | `platform.signed_url_requires_rls_read`, `platform.no_url_for_quarantined_file` |
| PLT-15 | Every staff read of tenant data produces a `visible` audit row before data is returned | Domain (query wrapper) + fail closed | `platform.staff_tenant_access_visible_in_l19` |
| PLT-16 | Labs never see individual practitioner audit rows; practitioner activity appears only as rollups with small-n suppression | View `audit_log_tenant_v` + `suppressSmallN` | `platform.l19_practitioner_rows_aggregated` |
| PLT-17 | No deletion happens without a receipt; no deletion touches data under an active legal hold, on any erasure path (executor, `RequestFileDeletion`, account deletion, privacy erasure, owner self-deletes, tenant-content deletion); held rows get a `held` receipt and a deferral | Executor + kernel receipt; `IsUnderLegalHold` in every registered `erase_function` (pgTAP DQ-P3, `35` R-122) | `platform.every_deletion_has_receipt`, `platform.legal_hold_blocks_deletion`, `platform.erase_functions_check_legal_hold` |
| PLT-18 | Due data is deleted within `platform.retention_max_lag_days` | Daily executor + lag alert | `platform.retention_executes_within_lag` |
| PLT-19 | Analytics events contain only registered properties, keyed IDs, and require consent unless aggregate-only | Domain registry + zod | `platform.analytics_rejects_unregistered_properties`, `platform.analytics_requires_consent` |
| PLT-20 | No session replay, autocapture or third-party script on any surface; nothing published reads PostHog | Config test against PostHog project API + CSP test + lint on Ledger sources | `platform.no_replay_config`, `platform.csp_blocks_third_party_on_workspace` |
| PLT-21 | Commitment parameters are never stored in `platform.config_parameters` | DB check on key | `platform.c_prefixed_key_rejected` |
| PLT-22 | A maintenance window never overlaps a scheduled pay run | Domain guard, fail closed when 17 is unreachable | `platform.maintenance_cannot_overlap_pay_run` |
| PLT-23 | S-12's "share paid on time" comes from the Ledger definition, never from Platform arithmetic | `GetPayRunStatusPanel` only calls `GetLedgerFigure` | `platform.status_page_uses_ledger_definition` |
| PLT-24 | An idempotency key reused with a different request never executes a second command | Domain (hash compare) | `platform.idempotency_key_reuse_rejected` |
| PLT-25 | Search never returns a document the caller could not read directly | RLS on `search_documents` | `platform.search_respects_rls_cross_tenant` |
| PLT-26 | The Supabase Storage admin key is used only inside `StorageAdminPort`, never for PostgREST, RPC, SQL or Realtime, and every call is audited | CI import fence; adapter wrapper (ADR-0016, `35` R-072) | `sec.admin_keys_only_in_ports` |
| PLT-27 | At most one `active` signing key per purpose; a compromised key never signs | DB partial unique index; `ArtifactSigner` reads only `active` (R-079) | `platform.one_active_signing_key_per_purpose`, `platform.compromised_key_never_signs` |
| PLT-28 | Every `*_ciphertext` column is registered in `encryptedFields.ts` and stored as an envelope bound to its column and row (AAD) | CI catalogue check; library (R-077) | `platform.encrypted_columns_registered`, `platform.envelope_aad_binds_row` |
| PLT-29 | No signed URL to an `age`-encrypted object is issued; such objects are read only through `StreamDecryptedFile` | `IssueSignedUrl` guard (R-078) | `platform.no_signed_url_for_encrypted_object` |
| PLT-30 | Every deletion receipt reaches the backup deletion replay log, so a restore cannot resurrect erased data | `mirror_deletion_receipt` + sweep + alert; drill fails without replay (ADR-0028, R-130) | `platform.every_receipt_mirrored`, `platform.drill.deletion_replay_applied` |
| PLT-31 | A clock's `due_at` moves later only through `ResumeClock` or `ExtendClock` with an allowed reason and a DR | Kernel functions + DB checks on `sla_clock_events` (R-113) | `platform.extend_requires_allowed_reason_and_dr` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| Relay sends to the queue, then crashes before deleting pending rows | Next pass re-sends; receipts make it a no-op | ADR-0020 |
| Queue is down for an hour | Pending rows accumulate with backoff; lag alert at 5 min; nothing is lost because Postgres holds the events | ADR-0020 |
| A consumer's bug dead-letters 2,000 events | Fix deployed, then one `RequestEventReplay` by consumer and time range; consumers that already processed are untouched | §4.1 step 9 |
| An event schema version 2 ships while version-1 consumers exist | Producer dual-publishes for one release (`00` §9.1); each consumer registers the versions it reads | `00` §9.1 |
| Provider retries a webhook we already stored | 200 without a new row (provider event ID) or ACL natural-key dedupe | `00` §14 |
| Webhook with an invalid signature floods the endpoint | Rows stored without payload, counted; edge rate limit per IP; `security_admin` alerted | §4.2 |
| Two cron ticks overlap after a slow minute | Second claim hits the unique index → `skipped` | §4.4 |
| Jobs Worker is down over a pay day | Dispatcher heartbeat H1 misses → founder paged within minutes; catch-up runs every missed pay-run slot on recovery; if the pay run fails, the founder runs it by hand the same day (RB-01) whenever the database is available; if it is not, the run is late and late-pay compensation applies automatically (C5, D-28); no out-of-band payouts | C5, `02` §3.2, `35` R-118 |
| Clock start on a Friday evening in the reference zone | Business days start counting from the next business day; due at end of the Nth business day | `00` §7.2 |
| Clock spans New Year and next year's holidays are missing | `StartClock` fails closed with `CALENDAR_INCOMPLETE`; the owning command fails; alert since 1 November | PLT-12 |
| Practitioner's appeal clock breaches while the reviewer is drafting | `breached` stays; the decision still stops it as `missed`; E-42 shows the committed date from `ExplainBreach` | C4, Ops §0.4 |
| Owner withdraws the subject (application withdrawn) | `StopClock(stop_reason = withdrawn)`; outcome computed; Ledger method decides inclusion | §3.8 |
| A file passes the structural scan but is later reported malicious | `QuarantineFile` moves it to `quarantined`; signed URLs already issued lapse within their TTL (≤ 300 s); owners are notified by `platform.file.scanned` (`blocked`) | §3.4, §4.3 |
| Upload larger than the Supabase Free 50 MB cap | `RegisterUpload` refuses using the bucket parameter; delivery files above it go to R2-backed buckets after the upgrade trigger | `02` row 7 |
| Tenant content retention date passes while a legal hold exists | Skipped and counted; L-20 shows "Deletion on hold" without the matter reference | C16, §4.7 |
| Account deleted: analytics, audit, receipts | PostHog person deleted; audit rows keep pseudonymous IDs only (no names to erase); receipts stay (no personal data) | C15, `00` §8.3 |
| Lab asks for practitioner-level item views in L-19 | Not available by default; v1 incident release requires Legal sign-off and is itself a visible audit row | D-19, L-19 open question |
| Staff member renamed or erased | L-19 resolves names at read time through IAM, so old rows show the current name or "former staff" | §2.2 audit_log |
| Maintenance overruns into a pay run | `sweep_maintenance` pages the founder; RB-01 manual pay run once the database is available, otherwise late-pay compensation applies (R-118); S-08 shows new estimate | C5, S-08 |
| A practitioner asks to delete a CV that is under a legal hold | No deletion; `held` receipt and a deferral; the request is acknowledged and the file is kept, with no matter reference shown; erased with a normal receipt when the hold is released | `35` R-122 |
| Database restored from last night's dump after erasures today | Before reopening, the restore replays every deletion-replay entry after the dump time as `app_retention`, runs retention once, then integrity checks; queue messages naming unknown events are no-ops | ADR-0028, `35` R-130 |
| A signing key is suspected compromised | Two-person `MarkSigningKeyCompromised`; new key rotated in; 19 re-signs Record codes and 21 re-signs manifests on the event; RB-14 starts 20's `ledger.resign_artifacts` (command call, not a subscription); old signatures show as made with a compromised key on verify pages | ADR-0018, RB-14 |
| Better Stack status page down | DNS failover to the static R2 page updated every 5 minutes | S-12 states |
| Kill switch flipped while a request is mid-flight | The request finishes with the value it read; the next request reads the new stamp from KV | §4.8 |
| Config change scheduled for the future | Visible in A-29 with its `effective_from`; `getParameter` returns the old value until then | `00` §12.3 |
| Same `Idempotency-Key` sent by a lab for two different payloads | 422 `IDEMPOTENCY_KEY_REUSED`; nothing executed | §3.3 |
| Error page cannot reach the database | `ERR-` code generated in the Worker, logged to Sentry; S-07 still shows it | §4.9 |
| 404 on `labs.` for another tenant's project ID | Same 404 copy as "doesn't exist". A `denied` audit row is written with `client_visibility = none` for security review; neither tenant's L-19 shows it, so existence leaks to nobody | S-06, `00` §11 |

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-26-1 | The kernel list in `03` §2.6 and `00` §2 names outbox append, `RecordAudit`, clock commands, `RegisterUpload` and idempotency keys. Modules also call `FinaliseUpload`, `IssueSignedUrl`, `RecordDeletionReceipt` (10), `RequestFileDeletion`, `SetFileRetention` and `CheckRateLimit` inside their transactions | `03` §2.6, `00` §2 | Add them to the kernel list (all write only `platform` tables, so the synchronous graph stays acyclic). **Resolved by `35` R-026** | Yes (amend `03`) |
| Q-26-2 | ADR-0003 puts `relayed_at` on `outbox_events` ("append-only apart from `relayed_at`"), names the run table `jobs.runs`, and relays in `(aggregate_id, seq)` order | ADR-0003, `02` §3.2 | Amend ADR-0003: `outbox_pending` work table keeps the ledger strictly insert-only; `platform.job_runs`; relay in `(recorded_at, id)` order and enforce per-aggregate order at the consumer (§4.1 step 6), because Cloudflare Queues does not preserve order across retries anyway. **Resolved by `35` R-133 (ADR-0020)** | No (doc fix) |
| Q-26-3 | ADR-0003 lists several Cron Triggers (relay, sweep, backup, anchor, retention, pay-run kickoff) | ADR-0003 decision 5 | One minute cron and the `platform.schedules` dispatcher; fits the Free plan's 5 crons, needs no redeploy per job, and keeps every run in `job_runs`. **Resolved by `35` R-133 (ADR-0020)** | No |
| Q-26-4 | `03` §3.17 says Platform consumes no events; 17 lists 26 as a consumer of `pay.pay_run.*`, 21 of `delivery.batch.content_deleted`, and Platform needs `iam.account_deletion.completed` for analytics erasure | `03` §3.17, `17` §5.3, `21` §5.3 | Amend `03`: Platform consumes these for system pages and projections only (§5.4). **Resolved by `35` R-025** | No |
| Q-26-5 | No signature-based malware scanning at MVP (`structural_v1` only) | `00` §14, C16, D-43 | Accept for MVP (uploads come from vetted practitioners and lab members); ADR for a scanning API when the first lab asks or S-21 accepts attachments. **Resolved by `35` R-023** | No |
| Q-26-6 | L-19 "stream to SIEM": push or pull? | L-19 | v1 pull API `GET /api/v1/audit-events` with cursor and API key scope `audit:read`; push via 22 outbound webhooks only if a lab requires it. **Resolved by `35` R-165 (accepted as proposed)** | No (v1) |
| Q-26-7 | Home of the `ArtifactSigner` port and signing keys (raised as Q-20.9) | `20` Q-20.9, `21` Q-21.12, L-20 | Platform owns the port, the key rotation runbook and `/.well-known/pantheons-signing-keys.json`; 20 and 21 consume it. **Resolved by `35` R-079 (ADR-0018) and R-152** | No |
| Q-26-8 | 10 writes "`client_visible = true`"; this document's column is `client_visibility` with three values | `10` §4.5 | Keep `client_visibility` (needs `aggregate_only` for D-19); 10's wording means `visible`. **Resolved by `35` R-003** | No |
| Q-26-9 | 11 reads `platform.file.scanned` results as `clean`/`infected`; this module emits `clean`/`blocked` (structural checks are not infection detection) | `11` §3, §4 | 11 maps `blocked` to its `malware` failure code; no rename. **Resolved by `35` R-023** | No |
| Q-26-10 | Country grouping column: 11 reads `platform.countries.region_group`; 20 proposes `ledger_country_group` | `11` §2.2, `20` Q-20.10 | One column, `region_group`, changed only with a published Ledger method version; 20 reads it under that name. **Resolved by `35` R-004** | No |
| Q-26-11 | Clocks used by modules but missing from the Ops §0.4 catalogue: `SLA-LEAD-REPLY`, `SLA-SOW-DRAFT` (13), `SLA-BREAK-GLASS-REVIEW` (10), `SLA-LOCK-NOTIFY`, `SLA-LOCK-REVIEW`, `SLA-TS-TRIAGE` (25) | Ops §0.4, D-39 | Add them as definitions (operational, no C-ID) seeded by 26's migration; C-linked clocks still need A-27 sign-off before `active`. **Resolved by `35` R-136 (full seed list in §2.2 `sla_definitions`)** | Yes (seed data) |
| Q-26-12 | Audit log retention N years stated on L-19 | L-19, D-08 | Placeholder 7 years (`platform.audit_retention_years`), provisional until Legal closes D-08. **Resolved by `35` R-132 (provisional 7 years until D-08)** | Yes (copy) |
| Q-26-13 | Pseudonymous practitioner-level item views for labs during an incident | D-19, L-19 | Aggregated only at MVP; v1 `ReleaseIncidentAuditDetail` with Legal sign-off, DR, and a visible audit row; never names. **Resolved by `35` R-165 (aggregated only at MVP)** | No |
| Q-26-14 | Show the S-12 pay-runs panel publicly before C5 is live? | S-12, D-73, C5 | Signed-in only until A-27 marks C5 live (copy gate), then public. **Resolved by `35` R-164** | No (S-12 is v1) |
| Q-26-15 | Who owns the "no pay run in a maintenance window" rule? | S-08, D-58 | Platform enforces it in `ScheduleMaintenanceWindow` (it owns windows); Finance owns the pay calendar; any override is a two-person change proposal with DR. **Resolved by `35` R-148** | No |
| Q-26-16 | Better Stack Free is "for personal projects" and the 10-monitor limit is fully used | `02` row 17, trap 12 | Keep, with OpenStatus as fallback; responder licence at the 11th monitor or first lab SLA. **Resolved by `35` R-138 (ADR-0030: 7 of 10 slots used)** | No |
| Q-26-17 | Analytics on practitioner and workspace surfaces: consent banner or none? | D-22, S-17, C9 | Cookieless Cloudflare Web Analytics on marketing (no banner); product analytics in the app only after opt-in; workspace limited to lifecycle events. **Resolved by `35` R-127 (ADR-0008)** | No |
| Q-26-18 | Rate-limit policy ownership between IAM (`auth_throttles`) and Platform (`rate_limit_counters`) | `10` §2.2, `02` row 13 | IAM keeps auth throttles (sign-in, OTP, MFA, recovery); every other limit is a Platform policy with parameters, one `RateLimitPort` adapter shared. **Resolved by `35` R-088** | No |
