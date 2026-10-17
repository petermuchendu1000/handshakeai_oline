# 15 · Work Execution

*Module 15 · Code WRK · Schema `work` · Owner: Delivery (engineering: founder + Claude) · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 13 Lab Accounts & Engagements (C/S: engagements, Standard versions and releases, training modules, project pause), 14 Panels, Matching & Staffing (C/S: placements with locked rates, endings), 18 Standing & Appeals (PL: restrictions), 25 Ops, Trust & Safety (PL: Protected opt-in, exposure caps, step-away), 12 Vetting & Qualification (C/S: qualification attempts), 16 Quality (PL: sampling, acceptance, rework, calibration rounds), 17 Pay & Payouts (PL: pay-line accrual with cycle cutoff), 26 Platform (SK: outbox, files, SLA clocks, config, audit, incidents), 10 Identity & Access (OHS: actor context) |
| Depended on by (downstream) | 16 Quality (submissions, item content, comparable verdicts), 17 Pay & Payouts (Work log sessions, time corrections, voids), 12 Vetting (qualification briefs submitted), 14 Staffing (training completed), 21 Delivery (item content, verdict export projection), 25 Ops (exposure minutes, harmful-content reports), 13 Labs (usage, problem reports for A-07), 20 Open Ledger (reporting views), 22 Communications (notifications) |
| Commitments enforced | C1 every terminal path closes the Work log session and emits paid time · C3 Standard, brief type and configuration pinned per brief, immutable · C5 accepted is terminal, no negative time path · C9 the Work log stores only the published event schema, no content or input capture · C14 Protected briefs blocked without opt-in or at the cap, step-away releases without penalty · C15 submission payloads and item content deletable at retention, qualification items never exported · C16 authenticity attestation and content-free process evidence · C20 no per-person time in lab views, no scheduling or minimum-activity controls |
| Blueprint pages | Primary: W-01, W-02, W-03, W-04, W-06, W-07, W-08, E-12, E-23, E-31, S-09 · Contributes: W-05, S-10, E-15, E-21, E-22, E-29, E-30, L-02, L-05, L-13, L-17, A-07, M-11, E-49 |
| Decisions referenced | D-04, D-06, D-07, D-08, D-09, D-12, D-19, D-26, D-34, D-35, D-41, D-45, D-48, D-55, D-62, D-65, D-68, D-72, D-83 |

## 1. Purpose

Work Execution runs the work. It holds the lab's **items** and the per-engagement queues, issues **briefs** to eligible practitioners (respecting placements, restrictions, project pauses and Protected exposure caps), autosaves drafts answer by answer with an offline queue and conflict handling, accepts immutable **submissions**, and keeps the **Work log**: the output-based, no-spyware record of focused time on an open brief (C1, C9). It also owns time corrections, skips, brief problem reports (W-08) and paid training progress (E-21), and the **brief-type plugin model** that lets preference, grading, authoring, code and multimodal briefs be defined as data plus a renderer plus a validator, so that a new brief type needs no database schema change.

It does not judge quality (16 decides sampling, review, rework, acceptance and item verdicts), price time (17 turns closed Work log sessions into pay lines and applies the overrun cap), staff people (14 owns placements and their locked rates), author Standards (13 owns Standard versions, releases and training content) or decide anything about Standing (18).

### 1.1 Responsibilities
- Import and validate items (upload, lab API, bucket) against the brief type's content schema; hold item content references and status.
- Maintain the brief-type registry (plugin versions) and per-engagement brief configurations (question sets, estimates, mobile and device-cache rules).
- Reserve the next brief for an eligible practitioner atomically, pinning Standard version, brief type version, configuration version, estimate range and rate snapshot (X2, X12).
- Serve the workspace (W-01–W-04, E-12): brief content, configuration, draft, pinned Standard reference, Work log state.
- Autosave drafts per answer with optimistic concurrency, a single-writer tab lease, idempotent client operations and an offline queue protocol (W §0.5, S-09).
- Accept submissions and rework resubmissions with authoritative server-side validation by the pinned plugin; record authenticity attestations.
- Record Work log events, compute logged time server-side with bounded client clocks, hold on idle, accept "Add time", credit our outages (D-35), and close a session on every terminal path.
- Handle time corrections (auto-accept under a threshold, otherwise a human decision with a DR), skips, problem reports with routing and acknowledgement SLA, and reservation expiry.
- Track paid Standards training progress and knowledge-check answers.
- Expose content-free process evidence to 16 for authenticity reviews, and comparable verdict projections to 16 (agreement) and 21 (delivery export).

### 1.2 Out of scope
- Sampling, Referee review, issues, rework caps, challenges, acceptance, item verdicts, agreement: **16 Quality** (`16_quality.md`). The W-05 review workspace is 16's page; this module supplies its Work log session and the brief-type renderer in review mode.
- Rates, rate cards, overrun caps, pay lines, cycles, holds, pay queries: **17 Pay & Payouts** (`17_pay_payouts.md`).
- Placements, locked rates, ending notices, onboarding steps, matching, panel outlook and forecasts shown on W-07: **14 Staffing** (`14_panels_matching.md`).
- Standards, clauses, releases and grace, training module content, workflows, engagement terms and pause decisions: **13 Labs** (`13_labs_engagements.md`).
- Restrictions and Decision Records: **18 Standing** (`18_standing_appeals.md`).
- Protected consents, exposure counters and caps, welfare requests: **25 Ops, Trust & Safety** (`25_ops_trust_safety.md`).
- Qualification definitions, attempts and results: **12 Vetting** (`12_vetting_qualification.md`).
- Files, signed URLs, SLA clocks, incidents, retention execution: **26 Platform** (`26_platform.md`).
- Any screen, camera, microphone, keystroke or pointer capture: **nobody**. Client-required proctoring (D-72, default "no" at MVP) would be a separate module behind an ADR; this module only renders the disclosure band that 13 supplies.

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C1 Whole-Time Pay | Every terminal brief transition (submitted, skipped, returned, voided, set aside) closes the open Work log session in the same transaction and emits `work.work_session.closed` with all counted, added and credited seconds; time past the estimate is counted, never truncated here (the cap is applied by 17) | `work.c1_every_terminal_path_closes_session`, `work.c1_over_estimate_counted` | LG-C1 estimate vs actual; median realised hourly pay (via 17) |
| C1 Whole-Time Pay | Hold on idle never deducts; "Add time" up to the uncounted gap; automatic outage credit (D-35) | `work.c1_hold_is_recoverable`, `work.c1_outage_credit_applied` | Over-estimate hours paid (E-31) |
| C3 Rule Lock | `standard_version_id`, `brief_type_version_id`, `brief_config_version_id` and the rate snapshot on a brief are set once at reservation and blocked from update by trigger; a configuration change on an open engagement only takes effect through a Standard release | `work.c3_brief_pin_immutable`, `work.c3_config_change_requires_release` | Share of reviews judged against the pinned version (via 16) |
| C5 Paid in Full | `accepted` is terminal; the module has no command that reduces logged time or deletes a session; corrections downward come only from the practitioner | `work.c5_accepted_terminal`, `work.c5_no_time_decrement_path` | — |
| C9 Output, Not Keystrokes | `work_log_events` and `work_process_events` have no content columns; event types are a closed check list published through `GetWorkLogPolicy` (M-11, E-49); paste-event logging is behind flag `work.paste_event_logging`, off until D-06 | `work.c9_event_schema_matches_policy`, `work.c9_no_content_columns` | — |
| C14 Protected Assignments | `ReserveNextBrief` refuses Protected items without opt-in or at the exposure cap (X12); `ops.protected.stepped_away` returns reserved Protected briefs with time paid; Protected media load blurred | `work.c14_reserve_blocked_at_cap`, `work.c14_step_away_no_penalty` | Exposure minutes (via 25) |
| C15 Your Data Stays Yours | Submission answers live in an erasable companion (`submission_payloads`); qualification-set items carry no tenant and are excluded from delivery projections; device cache disabled on Restricted projects | `work.c15_payload_erasable`, `work.c15_qualification_items_not_exportable` | — |
| C16 Authenticity | Attestation required by configuration is enforced by the validator; content-free process evidence (paste size, critic notes shown) available to 16 investigations only | `work.c16_attestation_enforced` | Attestation rate (L-11 via 16) |
| C20 Classification | Lab-facing views expose pseudonyms and no per-person time (X10, D-07); no minimum-activity, schedule or daily-hours enforcement exists except a contractual cap shown from the start | `work.c20_lab_views_no_time` | — |

## 2. Entities

### 2.1 Entity-relationship diagram

Three focused diagrams. Cross-module references (engagement, project, placement, Standard version, qualification attempt, calibration round, training module, files) are plain `uuid` columns validated by the owning module's query at command time; no foreign key crosses a schema (assumption A1, §11).

#### 2.1.1 Brief types, configuration and items

```mermaid
erDiagram
  BRIEF_TYPES ||--|{ BRIEF_TYPE_VERSIONS : "registered as"
  BRIEF_TYPE_VERSIONS ||--o{ BRIEF_CONFIG_VERSIONS : "configured by"
  BRIEF_TYPES ||--o{ ITEMS : "types"
  ITEM_IMPORTS ||--o{ ITEMS : "creates"
  BRIEF_CONFIG_VERSIONS ||--o{ ITEM_IMPORTS : "validates"
  ITEMS ||--o{ BRIEFS : "issued as"
  BRIEF_TYPES {
    uuid id PK
    text code UK "pairwise, rubric_grade, composite"
    text ui_label_key
    boolean mobile_capable
    uuid current_version_id FK
    text status "active deprecated retired"
  }
  BRIEF_TYPE_VERSIONS {
    uuid id PK
    uuid brief_type_id FK
    text version "semver"
    text plugin_sha256 "hash of schemas"
    jsonb content_schema "JSON Schema"
    jsonb config_schema "JSON Schema"
    jsonb answer_schema "JSON Schema"
    jsonb measures "agreement scales per question"
    text renderer_key
    text validator_key
    text status "registered active deprecated retired"
  }
  BRIEF_CONFIG_VERSIONS {
    uuid id PK
    uuid lab_org_id FK "tenant or null for platform sets"
    text scope_type "engagement qualification calibration_set"
    uuid scope_id "logical ref"
    uuid brief_type_version_id FK
    int version_no
    jsonb config "questions and options"
    int estimate_min_seconds
    int estimate_max_seconds
    text status "draft scheduled published superseded retired"
  }
  ITEM_IMPORTS {
    uuid id PK
    uuid lab_org_id FK "tenant"
    uuid engagement_id "logical ref"
    text source "upload api bucket"
    text status "see state machine"
    int accepted_count
    int rejected_count
  }
  ITEMS {
    uuid id PK
    uuid lab_org_id FK "tenant or null for platform sets"
    text pool_type "engagement qualification calibration"
    uuid pool_id "logical ref"
    uuid brief_type_id FK
    jsonb content_manifest "artefacts and file refs"
    text protected_category "null when not Protected"
    smallint authorings_required
    smallint authorings_reserved
    text status "see state machine"
  }
```

#### 2.1.2 Briefs, drafts and submissions

```mermaid
erDiagram
  ITEMS ||--o{ BRIEFS : "issued as"
  BRIEFS ||--o| BRIEF_DRAFTS : "drafts"
  BRIEF_DRAFTS ||--o{ BRIEF_DRAFT_ANSWERS : "holds"
  BRIEFS ||--o{ SUBMISSIONS : "revised as"
  SUBMISSIONS ||--|| SUBMISSION_PAYLOADS : "answers in"
  SUBMISSIONS ||--o| SUBMISSIONS : "supersedes"
  BRIEFS ||--o| SKIPS : "skipped by"
  BRIEFS ||--o{ PROBLEM_REPORTS : "reported in"
  BRIEFS {
    uuid id PK
    text ref UK "BR-XXXXXX"
    uuid lab_org_id FK "tenant or null"
    uuid item_id FK
    uuid practitioner_id "logical ref"
    text purpose "production qualification calibration"
    uuid standard_version_id "pinned, immutable"
    uuid brief_type_version_id FK "pinned"
    uuid brief_config_version_id FK "pinned"
    bigint rate_minor "snapshot"
    text status "see state machine"
    timestamptz reserved_until
    uuid current_submission_id FK
  }
  BRIEF_DRAFTS {
    uuid id PK
    uuid brief_id FK
    bigint draft_rev
    uuid lease_tab_id "single writer"
    timestamptz lease_seen_at
  }
  BRIEF_DRAFT_ANSWERS {
    uuid id PK
    uuid brief_draft_id FK
    text question_key
    jsonb value
    int rev "per answer"
    uuid last_client_op_id
  }
  SUBMISSIONS {
    uuid id PK
    uuid brief_id FK
    int revision_no
    text kind "initial rework"
    text answers_sha256
    timestamptz client_submitted_at
    timestamptz submitted_at
    boolean is_offline_queued
  }
  SUBMISSION_PAYLOADS {
    uuid id PK
    uuid submission_id FK
    jsonb answers "erasable"
  }
  SKIPS {
    uuid id PK
    uuid brief_id FK
    text reason_code
  }
  PROBLEM_REPORTS {
    uuid id PK
    text ref UK "RP-XXXXXX"
    uuid brief_id FK
    text category
    text route
    text status "sent acknowledged resolved"
  }
```

#### 2.1.3 Work log, corrections, training and projections

```mermaid
erDiagram
  BRIEFS ||--o{ WORK_SESSIONS : "timed by"
  WORK_SESSIONS ||--|{ WORK_LOG_EVENTS : "records"
  WORK_LOG_EVENTS }o--o| WORK_LOG_NOTES : "note by hash"
  WORK_SESSIONS ||--o{ WORK_PROCESS_EVENTS : "process evidence"
  WORK_SESSIONS ||--o{ TIME_CORRECTIONS : "corrected by"
  SUBMISSIONS ||--o{ TIME_CORRECTIONS : "scoped to"
  TRAINING_PROGRESS ||--o{ WORK_SESSIONS : "timed by"
  WORK_SESSIONS {
    uuid id PK
    uuid practitioner_id "logical ref"
    text subject_type "brief review training_module calibration_round screening_conversation"
    uuid subject_id
    smallint seq "rework round"
    text status "open closed"
    text meter_state "see state machine"
    int logged_seconds
    int added_seconds
    int outage_credit_seconds
    int cap_seconds "snapshot from pay"
  }
  WORK_LOG_EVENTS {
    uuid id PK
    uuid session_id FK
    bigint seq
    text type "closed list C9"
    text cause
    timestamptz occurred_at
    int seconds "time_added outage_credit"
    text note_sha256
  }
  WORK_LOG_NOTES {
    uuid id PK
    text note_sha256 UK
    text note "erasable"
  }
  WORK_PROCESS_EVENTS {
    uuid id PK
    uuid session_id FK
    text type "paste critic_note_shown"
    int char_count "size only"
  }
  TIME_CORRECTIONS {
    uuid id PK
    uuid session_id FK
    uuid submission_id FK
    int requested_seconds
    int delta_seconds
    text status "see state machine"
    uuid decision_record_id "18 DR"
  }
  TRAINING_PROGRESS {
    uuid id PK
    uuid practitioner_id
    uuid training_module_id "logical ref"
    jsonb lessons
    text status "in_progress completed"
  }
  WORK_ELIGIBILITY {
    uuid id PK
    uuid practitioner_id
    uuid engagement_id
    uuid placement_id
    bigint locked_rate_minor
    boolean new_briefs_blocked
  }
  BRIEF_QUEUE_COUNTS {
    uuid id PK
    uuid engagement_id
    uuid brief_type_id
    int ready_count
  }
```

### 2.2 Tables

**Typed ID prefixes registered by this module** (add to `00_conventions.md` §3.2): `bty` brief type · `btv` brief type version · `bcv` brief configuration version · `imp` item import · `drf` brief draft · `tcr` time correction · `skp` skip · `prb` problem report · `trp` training progress · `wle` Work log event. Existing prefixes used: `itm` item, `brf` brief, `sub` submission, `wss` work session. **Human reference** added: problem report `RP-<6 Crockford>` (add `RP` to the §3.3 prefix list).

**Common columns.** Every mutable aggregate below also has `created_at timestamptz not null default now()`, `created_by uuid null`, `updated_at timestamptz not null default now()`, `updated_by uuid null`, `lock_version int not null default 0`; every append-only table has `recorded_at timestamptz not null default now()` and `recorded_by uuid null` (actor user id, null for system). They are not repeated in each column table.

**Tenant rule.** `lab_org_id` is nullable only on rows that belong to a platform-owned qualification or calibration set (`03` §6.5 note 3, Q-3). A check `ck_<table>__tenant_or_platform_set` requires `lab_org_id is not null or pool_type in ('qualification','calibration')`. Tenant children use composite foreign keys `(lab_org_id, parent_id)`; with `MATCH SIMPLE` a null tenant skips the composite check, so platform-set rows additionally carry a plain FK on `parent_id`.

#### work.brief_types

The catalogue of brief types (the "task types"). Class: mutable aggregate (reference data, staff-maintained via deploy). Scope: public within the app (no tenant). Retention: permanent.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | typed prefix `bty` |
| code | text | no | UK `uq_brief_types__code`; `ck_brief_types__code_format` `code ~ '^[a-z][a-z0-9_]{2,40}$'` | **Format check only, not a value list**, so adding a type is a row, not a migration. Seeded: `pairwise`, `ranked`, `rubric_grade`, `rubric_author`, `reference_response`, `code`, `composite` |
| ui_label_key | text | no | | i18n key, e.g. `brief_type.rubric_grade` → "Standard grading" (never "rubric" in UI) |
| allowed_purposes | text[] | no | `ck_brief_types__purposes` `allowed_purposes <@ array['production','qualification','calibration','ceiling','realism','gold_check']` | Replaces `03`'s "flags qualification, calibration" (`35` R-010); `ceiling`, `realism`, `gold_check` serve 16 (`35` R-070) |
| mobile_capable | boolean | no | default false | Whether any configuration of this type may be marked Mobile OK (D-68) |
| current_version_id | uuid | yes | FK → work.brief_type_versions(id) deferrable | Version new configurations default to |
| available_from | text | no | `ck_brief_types__phase` in (`mvp`,`v1`,`v2`) | `reference_response`, `code`: v1 (W-04) |
| status | text | no | `ck_brief_types__status` in (`active`,`deprecated`,`retired`) | `deprecated`: no new configs; `retired`: no new briefs |

Indexes: `uq_brief_types__code`. PII: none.

#### work.brief_type_versions

One registered version of a brief-type plugin: the JSON Schemas exported from the plugin's zod schemas, its measures, and the keys of its renderer and validator (§2.3). Class: versioned document (immutable once registered except `status`). Scope: public within the app. Retention: permanent (submissions reference it forever).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `btv` |
| brief_type_id | uuid | no | FK → work.brief_types(id) | |
| version | text | no | `ck_btv__semver` `version ~ '^\d+\.\d+\.\d+$'`; UK `uq_brief_type_versions__type_version` (brief_type_id, version) | Major = breaking answer or config schema |
| major | int | no | | Generated from `version` (stored generated column) |
| plugin_sha256 | char(64) | no | | SHA-256 over canonical JSON of the four schemas + measures + keys. Registry sync fails the deploy if a registered version's hash changes |
| content_schema | jsonb | no | | JSON Schema for `items.content_manifest` (§2.3.4) |
| config_schema | jsonb | no | | JSON Schema for `brief_config_versions.config` |
| answer_schema | jsonb | no | | JSON Schema for the complete answers object; partial form derived for drafts |
| measures | jsonb | no | | Per question kind: scale (`nominal`, `ordinal`, `interval`, `ranking`, `set`, `none`) for 16's agreement (§2.3.6) |
| question_kinds | text[] | no | | Question primitives used (§2.3.3) |
| artefact_kinds | text[] | no | | Content variants supported (§2.3.4) |
| anchor_kinds | text[] | no | | Anchors citations and issue pins may use |
| capabilities | text[] | no | default '{}' | `code_runner`, `critic`, `live_chat`, `media_blur`, `reference_answer_tab`, `self_test` |
| renderer_key | text | no | | e.g. `pairwise@1`, resolved by the workspace renderer registry |
| validator_key | text | no | | e.g. `pairwise@1`, resolved by the server validator registry (same pure package as the client) |
| release | text | no | | Git SHA of the deploy that registered it |
| status | text | no | `ck_btv__status` in (`registered`,`active`,`deprecated`,`retired`) | `retired`: no new configs or briefs; renderer kept read-only while any submission references it |
| registered_at | timestamptz | no | default now() | |

Indexes: `uq_brief_type_versions__type_version`, `ix_brief_type_versions__type_status (brief_type_id, status)`. Trigger `brief_type_versions__immutable` blocks updates to every column except `status` and `updated_*`. PII: none.

#### work.brief_config_versions

The configured question set, options, estimate range and presentation rules for one brief type within one scope (an engagement, a platform qualification, or a calibration set). This is what the lab researcher and our Standards Author set up beside the Standard in L-05, and what Ops sets for a qualification. Class: versioned document (immutable from `published`). Scope: tenant (or platform set). Retention: life of the engagement + SOW retention (D-08), never before the last referencing submission's payload is deleted.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `bcv` |
| lab_org_id | uuid | yes | `ck_bcv__tenant_or_platform_set` | Null only for `scope_type` in (`qualification`,`calibration_set`) owned by us |
| scope_type | text | no | in (`engagement`,`qualification`,`calibration_set`) | |
| scope_id | uuid | no | | engagement (13), qualification (12) or gold set version (16); logical ref |
| brief_type_id | uuid | no | FK → work.brief_types(id) | |
| brief_type_version_id | uuid | no | FK → work.brief_type_versions(id) | Config validated against this version's `config_schema` |
| version_no | int | no | UK `uq_bcv__scope_type_version` (scope_type, scope_id, brief_type_id, version_no) | |
| status | text | no | in (`draft`,`scheduled`,`published`,`superseded`,`retired`) | `scheduled`: linked to a Standard release not yet effective |
| effective_at | timestamptz | yes | | When it becomes the version new reservations pin; = release effective time for `judgment` changes, publish time otherwise |
| change_class | text | yes | in (`initial`,`presentation_only`,`estimate_only`,`judgment`) | Set at publish. `judgment` = anything a verdict is judged by (questions, required evidence, scales); needs a Standard release on open engagements (C3) |
| standard_release_id | uuid | yes | | 13's release that carries a `judgment` change; logical ref |
| config | jsonb | no | | Validated by the plugin's `configSchema` |
| config_schema_version | int | no | | = plugin major |
| config_sha256 | char(64) | no | | |
| clause_ids | uuid[] | no | default '{}' | Standard clauses referenced by questions (contextual surfacing, W §0.8), validated against `validated_standard_version_id` |
| validated_standard_version_id | uuid | yes | | Standard version the clause references were checked against |
| estimate_min_seconds | int | no | `ck_bcv__estimate` `estimate_min_seconds > 0 and estimate_max_seconds >= estimate_min_seconds` | Range, never a single number (P5) |
| estimate_max_seconds | int | no | | |
| idle_hold_minutes | int | yes | `> 0` | Per-type override of `work.idle_hold_minutes` (D-48, W-01 Q1) |
| mobile_ok | boolean | no | default false | Only if `brief_types.mobile_capable`; plugin may still refuse per item (D-68) |
| requires_attestation | boolean | no | default false | C16 |
| allow_device_cache | boolean | no | default true | Forced false when the project's security tier is `restricted` (S-09 Q, D-12); build default per `35` R-084, value owned by D-12 |
| authorings_per_item | smallint | no | default 1, `between 1 and 5` | Dual authoring / overlap |
| published_at | timestamptz | yes | | |
| published_by | uuid | yes | | |
| decision_record_id | uuid | yes | | DR when publishing a `judgment` change on an open engagement |

Indexes: `uq_bcv__scope_type_version`; partial unique `uq_bcv__one_published (scope_type, scope_id, brief_type_id) where status = 'published'`; partial unique `uq_bcv__one_scheduled (…) where status = 'scheduled'`; `unique (lab_org_id, id)` for tenant children. Trigger `brief_config_versions__immutable_after_publish`. PII: none (`tenant:confidential` on `config`).

#### work.item_imports

A batch of items arriving by upload, lab API (`items:write`, L-17, v1) or bucket pull. Class: mutable aggregate. Scope: tenant. Retention: metadata 400 days; source file per SOW retention.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `imp` |
| lab_org_id | uuid | no | | |
| project_id | uuid | no | | 13; logical ref |
| engagement_id | uuid | no | | 13; logical ref |
| brief_config_version_id | uuid | no | FK (lab_org_id, brief_config_version_id) → work.brief_config_versions(lab_org_id, id) | Items validated against this config's plugin `contentSchema` and config rules |
| source | text | no | in (`upload`,`api`,`bucket`) | |
| source_file_id | uuid | yes | | `platform.files` (JSONL or Parquet); null for API rows posted inline |
| api_key_id | uuid | yes | | When `source = api` |
| idempotency_key | text | no | UK `uq_item_imports__idem` (lab_org_id, idempotency_key) | `Idempotency-Key` header or file SHA-256 |
| status | text | no | in (`received`,`validating`,`completed`,`completed_with_errors`,`failed`) | |
| row_count | int | no | default 0 | |
| accepted_count | int | no | default 0 | |
| rejected_count | int | no | default 0 | |
| error_report_file_id | uuid | yes | | Per-row errors (row number, path, code); no content echoed |
| failure_code | text | yes | | e.g. `WORK.IMPORT_FILE_UNREADABLE` |
| started_at | timestamptz | yes | | |
| completed_at | timestamptz | yes | | |

Indexes: `ix_item_imports__project_status (lab_org_id, project_id, status)`. PII: none expected; item content is `tenant:confidential` and may contain personal data the lab supplied (handled by W-08 `personal_data` reports and retention).

#### work.items

The unit of content under judgment. Class: mutable aggregate. Scope: tenant (or platform set). Retention: content per SOW retention (C16, L-20), then `content_deleted` with metadata kept.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `itm` |
| lab_org_id | uuid | yes | `ck_items__tenant_or_platform_set` | |
| pool_type | text | no | in (`engagement`,`qualification`,`calibration`) | Which queue the item feeds |
| pool_id | uuid | no | | engagement (13), qualification (12) or calibration round (16) |
| project_id | uuid | yes | | Null for platform sets |
| engagement_id | uuid | yes | | Null for platform sets |
| item_import_id | uuid | yes | FK → work.item_imports(id) | Null for items created by the system (e.g. calibration copies) |
| external_ref | text | yes | UK `uq_items__external_ref` (lab_org_id, project_id, external_ref) | Lab's own ID; makes re-import idempotent |
| brief_type_id | uuid | no | FK → work.brief_types(id) | |
| brief_config_version_id | uuid | no | FK → work.brief_config_versions(id) | Config at import; briefs re-pin the then-published config |
| content_manifest | jsonb | yes | | §2.3.4; null after content deletion |
| content_schema_version | int | no | | Plugin major |
| content_sha256 | char(64) | no | | Over canonical manifest + file hashes; kept after deletion as proof |
| protected_category | text | yes | | Category code from 25's catalogue (e.g. `graphic_injury`); null = not Protected (C14) |
| content_note_key | text | yes | | Content note shown before reveal ("Contains: graphic injury") |
| authorings_required | smallint | no | default 1, `>= 1` | From config `authorings_per_item` |
| authorings_reserved | smallint | no | default 0, `ck_items__slots` `authorings_reserved >= 0` | Active briefs holding a slot |
| authorings_submitted | smallint | no | default 0 | |
| priority | int | no | default 0 | Lab or delivery-lead ordering; higher first |
| status | text | no | in (`queued`,`in_work`,`authored`,`finalised`,`withdrawn`,`content_deleted`) | `03` values |
| withdrawn_reason | text | yes | `char_length <= 280` | Shown to affected practitioners (W-01 "withdrawn by the delivery team") |
| withdrawn_at | timestamptz | yes | | |
| content_deleted_at | timestamptz | yes | | |

Indexes: `uq_items__external_ref`; `unique (lab_org_id, id)`; queue index `ix_items__queue (pool_type, pool_id, brief_type_id, priority desc, id) where status = 'queued'`; `ix_items__engagement_status (engagement_id, status)`. PII: `content_manifest` tagged `tenant:confidential` (may contain lab-supplied personal data).

#### work.briefs

One item issued to one practitioner (`03` glossary: the brief *is* the assignment). Class: mutable aggregate with immutable pin columns. Scope: practitioner-private + tenant. Retention: permanent metadata (pay and Record provenance); no content in this table.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `brf` |
| ref | text | no | UK `uq_briefs__ref`; `ck_briefs__ref` `ref ~ '^BR-[0-9A-HJKMNP-TV-Z]{6}$'` | `BR-7K2QMA` |
| lab_org_id | uuid | yes | `ck_briefs__tenant_or_platform_set` | |
| item_id | uuid | no | FK (lab_org_id, item_id) → work.items; plus FK item_id → work.items(id) | |
| practitioner_id | uuid | no | | 11; logical ref |
| purpose | text | no | in (`production`,`qualification`,`calibration`,`ceiling`,`realism`,`gold_check`); within `brief_types.allowed_purposes` | `ceiling`, `realism`, `gold_check` are 16's study and check purposes (`35` R-070) |
| role | text | no | default `author`; in (`author`,`ceiling_rater`) | `ceiling_rater` for 16's expert-ceiling samples (`IssueCeilingBriefs`, `35` R-047, R-070) |
| slot_no | smallint | no | default 1 | Which authoring slot of the item |
| engagement_id | uuid | yes | | Production and engagement calibration |
| placement_id | uuid | yes | `ck_briefs__placement` `purpose <> 'production' or placement_id is not null` | 14 |
| qualification_attempt_id | uuid | yes | `ck_briefs__qual` `purpose <> 'qualification' or qualification_attempt_id is not null` | 12 |
| calibration_round_id | uuid | yes | `ck_briefs__calib` `purpose <> 'calibration' or calibration_round_id is not null` | 16 |
| brief_type_version_id | uuid | no | FK → work.brief_type_versions(id) | **Pinned** |
| brief_config_version_id | uuid | no | FK → work.brief_config_versions(id) | **Pinned** |
| standard_version_id | uuid | no | | **Pinned** Standard version (13 `GetPinnedStandard`), X2 |
| estimate_min_seconds | int | no | | Snapshot from config |
| estimate_max_seconds | int | no | | |
| rate_minor | bigint | no | `>= 0` | **Snapshot**: placement locked rate (14) or qualification/calibration rate (12/16 via 17) |
| rate_unit | text | no | in (`hour`,`brief`,`item`,`review`,`module`) | |
| currency | char(3) | no | `~ '^[A-Z]{3}$'` | |
| cap_seconds | int | yes | | Overrun cap snapshot from 17's rate card (C1); 17 applies it |
| protected_category | text | yes | | Copied from item at reservation |
| status | text | no | see §3.3 | |
| reserved_at | timestamptz | no | | |
| reserved_until | timestamptz | no | | Sliding: last activity + window (§4.1) |
| reservation_frozen_at | timestamptz | yes | | Set while the project is paused; expiry suspended |
| last_activity_at | timestamptz | no | | Last draft save or counting Work log event |
| first_opened_at | timestamptz | yes | | |
| first_submitted_at | timestamptz | yes | | |
| current_submission_id | uuid | yes | FK → work.submissions(id) deferrable | Latest revision |
| rework_round | smallint | no | default 0 | Incremented on each rework open |
| challenge_state | text | no | default `none`, in (`none`,`open`,`decided`) | Display only; outcomes come from 16 |
| accepted_at | timestamptz | yes | | |
| returned_at | timestamptz | yes | | |
| return_cause | text | yes | in (`reservation_expired`,`restriction`,`placement_ended`,`stepped_away`,`problem_resolved`,`project_ended`) | |
| voided_at | timestamptz | yes | | |
| void_cause | text | yes | in (`item_withdrawn`,`broken_content`,`duplicate`,`personal_data`,`ops_decision`) | |
| is_late_offline | boolean | no | default false | Submitted from an offline queue after the reservation lapsed (§4.4) |

Indexes: `uq_briefs__ref`; `uq_briefs__item_practitioner (item_id, practitioner_id)` (a practitioner gets an item at most once, ever; a returned brief is re-opened, not duplicated); `ix_briefs__practitioner_status (practitioner_id, status)`; `ix_briefs__expiry (reserved_until) where status in ('reserved','in_progress') and reservation_frozen_at is null`; `ix_briefs__engagement_status (engagement_id, status)`; `unique (lab_org_id, id)`. Triggers: `briefs__pin_immutable` (raises `WORK.PIN_IMMUTABLE` on any change to the pinned and snapshot columns, X1/X2 support); `briefs__transition_guard` (rejects transitions not in §3.3). PII: `practitioner_id` is `pii:indirect`.

#### work.brief_drafts

Per-brief draft header: revision counter, single-writer tab lease, small cross-device UI state. Class: ephemeral (deleted at submission commit; returned briefs' drafts deleted after `work.returned_draft_retention_days`). Scope: practitioner-private (tenant column for policy). Retention: ephemeral.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `drf` |
| brief_id | uuid | no | UK `uq_brief_drafts__brief`, FK → work.briefs(id) | 1:0..1 per `03` ERD |
| lab_org_id | uuid | yes | | |
| practitioner_id | uuid | no | | |
| draft_rev | bigint | no | default 0 | +1 per accepted answer operation |
| lease_tab_id | uuid | yes | | Random per browser tab (sessionStorage); the only writer |
| lease_claimed_at | timestamptz | yes | | |
| lease_seen_at | timestamptz | yes | | Refreshed by every save and heartbeat |
| ui_state | jsonb | no | default '{}' | `{active_question_key, standards_panel_open}` only; scroll position stays on device |
| expires_at | timestamptz | yes | | Set when the brief is returned |

Indexes: `uq_brief_drafts__brief`; `ix_brief_drafts__expires (expires_at) where expires_at is not null`. PII: none beyond the practitioner reference.

#### work.brief_draft_answers

One row per (brief, question): the per-answer autosave unit. Class: ephemeral. Scope: practitioner-private. Retention: ephemeral.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| brief_draft_id | uuid | no | FK → work.brief_drafts(id) on delete cascade | |
| brief_id | uuid | no | UK `uq_brief_draft_answers__question` (brief_id, question_key) | |
| question_key | text | no | `~ '^[a-z0-9_.-]{1,64}$'` | From the pinned config |
| value | jsonb | no | `ck_bda__size` `pg_column_size(value) <= 262144` | Partial answer, validated by the plugin's partial answer schema |
| value_schema_version | int | no | | |
| rev | int | no | default 0 | Optimistic concurrency per answer |
| last_client_op_id | uuid | yes | | Idempotency of resent operations |
| last_writer_tab_id | uuid | yes | | Which tab wrote the current value (conflict UI) |
| client_saved_at | timestamptz | yes | | Device time of the edit (display only) |
| saved_at | timestamptz | no | default now() | |

PII: `value` is `tenant:confidential` and may contain practitioner free text (`pii:indirect`).

#### work.submissions

An immutable revision of a brief's verdict. Class: **append-only ledger** (`03`, `00` §8.1). Scope: practitioner-private + tenant (via views). Retention: row permanent (pay, Record and DR provenance); answers in the erasable companion.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `sub` |
| lab_org_id | uuid | yes | | |
| brief_id | uuid | no | FK → work.briefs(id) | |
| practitioner_id | uuid | no | | |
| revision_no | int | no | UK `uq_submissions__brief_revision` (brief_id, revision_no) | 1 = initial |
| kind | text | no | in (`initial`,`rework`) | |
| supersedes_submission_id | uuid | yes | FK → work.submissions(id) | Previous revision |
| rework_review_id | uuid | yes | | 16's review that requested the rework; logical ref |
| brief_type_version_id | uuid | no | | Copied pin (self-describing row) |
| brief_config_version_id | uuid | no | | |
| standard_version_id | uuid | no | | |
| answers_sha256 | char(64) | no | | Canonical JSON hash; the companion holds the answers |
| answers_schema_version | int | no | | |
| clause_citation_ids | uuid[] | no | default '{}' | Clauses cited anywhere in the answers (for 16 and L-13 filters) |
| anchor_count | int | no | default 0 | |
| attestation_key | text | yes | | Template key and version of the attestation text the practitioner accepted (C16) |
| attested_at | timestamptz | yes | `ck_submissions__attestation` attested_at not null iff attestation_key not null | |
| validation_advice | jsonb | no | default '[]' | Non-blocking advice codes shown at submit (no text) |
| client_submitted_at | timestamptz | yes | | Device time when Submit was pressed (offline queue) |
| submitted_at | timestamptz | no | default now() | Server commit time |
| is_offline_queued | boolean | no | default false | |
| idempotency_key | uuid | no | UK `uq_submissions__idem` | Client-generated at Submit; survives offline replays |
| logged_seconds_at_submit | int | no | | Session total at submit (W-06 time card) |
| work_session_id | uuid | no | FK → work.work_sessions(id) | The round's session |

Indexes: `uq_submissions__brief_revision`, `uq_submissions__idem`, `ix_submissions__lab_submitted (lab_org_id, submitted_at)`. Trigger `submissions__append_only` → `platform.forbid_mutation()`. PII: `practitioner_id` `pii:indirect`; no free text in the row (§8.4 pattern).

#### work.submission_payloads

Erasable companion holding the answers of a submission. Class: erasable companion of an append-only ledger (`00` §8.4); insert-only for writers, delete only by `app_retention`. Scope: practitioner-private + tenant content. Retention: SOW retention for tenant items (C16, L-20); qualification payloads per D-08 (C15); deleted with a deletion receipt.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| submission_id | uuid | no | UK `uq_submission_payloads__submission`, FK → work.submissions(id) | |
| lab_org_id | uuid | yes | | |
| answers | jsonb | no | `ck_sp__size` `pg_column_size(answers) <= 1048576` | Full answers, validated by the pinned plugin |
| answers_sha256 | char(64) | no | `ck_sp__hash` equals submission's (checked by insert function) | |

Trigger `submission_payloads__no_update` (forbids UPDATE for all roles; DELETE allowed only to `app_retention`). PII: `answers` `tenant:confidential`, `pii:indirect` (free-text reasons).

#### work.work_sessions

The time container per subject (brief round, Referee review, training module, calibration round, screening conversation). Totals are a projection of `work_log_events`, rebuilt by the reconcile job. Class: mutable aggregate (totals = projection). Scope: practitioner-private; staff scoped; never lab (D-07). Retention: pay-record period (D-08).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `wss` |
| lab_org_id | uuid | yes | | |
| practitioner_id | uuid | no | | |
| subject_type | text | no | in (`brief`,`review`,`training_module`,`calibration_round`,`screening_conversation`) | `03` §6.5 note 7 |
| subject_id | uuid | no | | |
| review_kind | text | yes | in (`review`,`challenge`,`adjudication`); required iff `subject_type = 'review'` | Set by `OpenReviewSession`; unique open session per (`review_kind`, `subject_id`) (`35` R-038) |
| seq | smallint | no | default 1; UK `uq_work_sessions__subject_seq` (subject_type, subject_id, seq) | Brief: one per round (initial = 1, each rework +1) |
| brief_id | uuid | yes | FK → work.briefs(id) | When `subject_type = 'brief'` |
| engagement_id | uuid | yes | | |
| placement_id | uuid | yes | | |
| protected_category | text | yes | | For 25's exposure counter |
| status | text | no | in (`open`,`closed`) | |
| meter_state | text | no | in (`running`,`paused`,`held`,`unfocused`,`suspended`,`stopped`) | §3.6 |
| lead_tab_id | uuid | yes | | Tab allowed to emit counting events (= draft lease holder for briefs) |
| counting_since | timestamptz | yes | | Start of the current counting interval; null when not counting |
| counting_since_mono_ms | bigint | yes | | Client monotonic clock at interval start |
| last_heartbeat_at | timestamptz | yes | | Server receive time of the last heartbeat or event |
| uncounted_since | timestamptz | yes | | Start of the current gap (hold, unfocus, offline); bounds "Add time" |
| logged_seconds | int | no | default 0 | Counted focused time |
| paused_seconds | int | no | default 0 | Explicit pauses (shown on E-31, not paid) |
| held_seconds | int | no | default 0 | Uncounted gap after idle holds |
| added_seconds | int | no | default 0 | `time_added` total |
| outage_credit_seconds | int | no | default 0 | `outage_credit` total (D-35) |
| cap_seconds | int | yes | | Snapshot from brief or subject rate |
| estimate_min_seconds | int | yes | | |
| estimate_max_seconds | int | yes | | |
| last_event_seq | bigint | no | default 0 | Last applied `work_log_events.seq` |
| opened_at | timestamptz | no | | |
| closed_at | timestamptz | yes | | |
| close_reason | text | yes | in (`submitted`,`skipped`,`returned`,`voided`,`set_aside`,`completed`,`abandoned`,`decided`) | `decided` for review sessions closed by 16's decision |
| pay_cycle_cutoff_at | timestamptz | yes | | From `pay.pay_line.accrued`; ends the correction window |

Indexes: `uq_work_sessions__subject_seq`; `ix_work_sessions__practitioner_open (practitioner_id) where status = 'open'`; partial unique `uq_work_sessions__one_counting (practitioner_id) where counting_since is not null` (**at most one counting session per practitioner at any instant**, invariant I5); `ix_work_sessions__heartbeat (last_heartbeat_at) where counting_since is not null`. PII: `pii:indirect` (time is personal data under worker-monitoring rules, D-06).

#### work.work_log_events

The Work log itself. Class: **append-only ledger**. Scope: practitioner-private; staff scoped; never lab. Retention: pay-record period (D-08).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `wle` |
| session_id | uuid | no | FK → work.work_sessions(id) | |
| lab_org_id | uuid | yes | | |
| practitioner_id | uuid | no | | |
| seq | bigint | no | UK `uq_wle__session_seq` (session_id, seq) | Assigned by the insert function |
| client_event_id | uuid | yes | UK `uq_wle__session_client_event` (session_id, client_event_id) | Idempotent replay of queued events |
| type | text | no | `ck_wle__type` in (`opened`,`focus_gained`,`focus_lost`,`paused`,`resumed`,`held_idle`,`time_added`,`submitted`,`closed`,`outage_credit`) | **The published C9 list** (`03` values); M-11 and E-49 render it from `GetWorkLogPolicy` |
| cause | text | yes | `ck_wle__cause` in (`manual`,`tab_hidden`,`window_blur`,`idle`,`offline`,`heartbeat_timeout`,`lease_lost`,`other_session_focused`,`session_expired`,`project_paused`,`protected_reveal_pending`,`hold_gap`,`offline_gap`,`incident`,`system`) | Why the state changed; never content |
| source | text | no | in (`client`,`server`,`system`) | |
| tab_id | uuid | yes | | |
| occurred_at | timestamptz | no | | Server-adjusted instant (§4.5) |
| client_occurred_at | timestamptz | yes | | Device clock, display and audit only |
| client_mono_ms | bigint | yes | | `performance.now()`-based monotonic offset for the tab |
| received_at | timestamptz | no | default now() | |
| seconds | int | yes | `ck_wle__seconds` (type in ('time_added','outage_credit')) = (seconds is not null and seconds > 0) | Positive only; no negative events exist (C5) |
| refers_to_gap_from | timestamptz | yes | | For `time_added`: start of the uncounted gap it fills |
| note_sha256 | char(64) | yes | | Optional "Add time" note, text in `work_log_notes` |
| incident_ref | text | yes | | For `outage_credit`: platform incident ID |
| decision_record_id | uuid | yes | | For `outage_credit` (system DR) |

Indexes: `uq_wle__session_seq`, `uq_wle__session_client_event`, `ix_wle__practitioner_occurred (practitioner_id, occurred_at)`. Trigger `work_log_events__append_only`. Insert only through `work.append_work_log_event(...)` (security definer, serialises per session with `select … for update` on the session row). PII: `pii:indirect`.

#### work.work_log_notes

Erasable companion for optional "Add time" notes (W-01 Q2, D-06). Class: erasable companion. Scope: practitioner-private; staff scoped. Retention: pay-record period or erasure.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| note_sha256 | char(64) | no | UK | |
| practitioner_id | uuid | no | | |
| note | text | no | `char_length(note) between 1 and 280` | `pii:indirect` |

#### work.work_process_events

Content-free process evidence for authenticity (C16, A-15): size of large pastes (flag-gated, D-06), reference-answer tab opened (W-03), critic enabled and notes shown or dismissed (W-04), code runs. Never a Work log input and never a score. Class: **append-only ledger**. Scope: practitioner-private (visible on E-49 export); staff with `authenticity:read`; never lab except as a summary inside an investigation (D-19). Retention: SOW retention or 400 days, whichever is shorter.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| session_id | uuid | no | FK → work.work_sessions(id) | |
| brief_id | uuid | no | FK → work.briefs(id) | |
| lab_org_id | uuid | yes | | |
| practitioner_id | uuid | no | | |
| type | text | no | in (`paste`,`reference_answer_opened`,`critic_enabled`,`critic_disabled`,`critic_note_shown`,`critic_note_dismissed`,`code_run`) | `paste` rows rejected while `work.paste_event_logging` is off |
| question_key | text | yes | | |
| char_count | int | yes | `>= 0` | Paste size only; never content |
| outcome | text | yes | in (`pass`,`fail`,`error`,`timeout`) | For `code_run` |
| critic_note_id | text | yes | | Opaque ID of a critic note (no text) |
| occurred_at | timestamptz | no | | |
| client_event_id | uuid | yes | UK (session_id, client_event_id) | |

Trigger `work_process_events__append_only`. PII: `pii:indirect`.

#### work.time_corrections

A practitioner's correction of the time on one submission (E-31, W-06). Class: mutable aggregate. Scope: practitioner-private; staff scoped (delivery lead). Retention: pay-record period.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `tcr` |
| lab_org_id | uuid | yes | | |
| session_id | uuid | no | FK → work.work_sessions(id) | |
| submission_id | uuid | no | FK → work.submissions(id) | Submission-scoped (`03`) |
| brief_id | uuid | no | FK → work.briefs(id) | |
| practitioner_id | uuid | no | | |
| logged_seconds | int | no | | Session counted + added + credited at request time |
| requested_seconds | int | no | `> 0` | New total requested |
| delta_seconds | int | no | | requested − logged; negative allowed (practitioner lowering own time) |
| reason | text | no | `char_length(reason) between 10 and 280` | `pii:indirect` |
| threshold_bps | int | no | | `work.time_correction_review_threshold_bps` effective at request |
| status | text | no | in (`pending`,`auto_accepted`,`accepted`,`rejected`,`withdrawn`) | |
| decided_by | uuid | yes | | Staff user; null for auto |
| decided_at | timestamptz | yes | | |
| decision_reason | text | yes | `char_length <= 1000` | Required when rejected; shown to the practitioner (E-31) |
| decision_record_id | uuid | yes | `ck_tcr__dr` status in ('accepted','rejected') implies not null | DR `TIME-CORR/*` |
| review_due_at | timestamptz | yes | | Request + `work.time_correction_review_business_days` |
| cycle_cutoff_at | timestamptz | yes | | Copied from the session; edits blocked after it |

Indexes: partial unique `uq_time_corrections__one_pending (session_id) where status = 'pending'`; `ix_time_corrections__pending (lab_org_id, review_due_at) where status = 'pending'`. PII: `reason`, `decision_reason` `pii:indirect`.

#### work.skips

A brief left unanswered with a reason; never scored; time paid. Class: **append-only ledger**. Scope: practitioner-private; staff scoped. Retention: 400 days.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `skp` |
| lab_org_id | uuid | yes | | |
| brief_id | uuid | no | UK `uq_skips__brief`, FK → work.briefs(id) | |
| practitioner_id | uuid | no | | |
| reason_code | text | no | in (`outside_field`,`conflict_of_interest`,`rather_not_review`,`something_broken`,`other`) | W-01 skip sheet; `something_broken` also opens W-08 |
| note_sha256 | char(64) | yes | | Optional "Other" text in `work_log_notes` (same erasable store) |
| problem_report_id | uuid | yes | FK → work.problem_reports(id) | |
| logged_seconds_at_skip | int | no | | Shown in "Your 6 min on this brief are paid" |

Trigger `skips__append_only`. PII: none in the row.

#### work.problem_reports

W-08 reports that a brief is broken, unclear, harmful, inaccessible or otherwise wrong. Distinct from Referee issues (16). Class: mutable aggregate. Scope: practitioner-private + staff by route; lab sees categories and counts only, raw text only with consent (D-19). Retention: 400 days; description per SOW retention.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `prb` |
| ref | text | no | UK; `~ '^RP-[0-9A-HJKMNP-TV-Z]{6}$'` | Shown on E-23 notices and E-55 |
| lab_org_id | uuid | yes | | |
| brief_id | uuid | no | FK → work.briefs(id) | |
| item_id | uuid | no | FK → work.items(id) | |
| reporter_practitioner_id | uuid | no | | |
| reporter_role | text | no | in (`author`,`referee`) | Referees report from W-05 |
| category | text | no | in (`broken_content`,`identical_or_empty`,`unclear_standard`,`outside_field_or_conflict`,`harmful_content`,`personal_data`,`technical`,`accessibility`,`other`) | W-08 tiles; superset of `03`'s five (§11 Q-C2) |
| route | text | no | in (`delivery_lead`,`standards_author`,`welfare`,`support`,`security`) | Primary route; `harmful_content` also notifies `delivery_lead`; `personal_data` → `security` + `delivery_lead` |
| anchor | jsonb | yes | | One anchor (§2.3.5); no content copied |
| description | text | yes | `char_length <= 2000`; required (≥ 10 words, domain check) for `other`, `unclear_standard` | `pii:indirect`, `tenant:confidential` |
| clause_id | uuid | yes | | For `unclear_standard` |
| attachment_file_id | uuid | yes | | Practitioner-uploaded only; never captured by us (C9) |
| brief_handling | text | no | in (`keep_working`,`set_aside`,`released`,`hidden_and_held`) | Default per category (W-08 table) |
| consent_share_text_with_lab | boolean | no | default false | D-19 |
| status | text | no | in (`sent`,`acknowledged`,`resolved`) | `03` values |
| acknowledged_by | uuid | yes | | Staff or Standards Author |
| acknowledged_at | timestamptz | yes | | |
| resolution | text | yes | in (`voided`,`returned_to_queue`,`fixed_continue`,`standard_clarified`,`routed_to_support`,`no_action`) | |
| resolution_note | text | yes | `char_length <= 1000` | Shown to the reporter |
| resolved_by | uuid | yes | | |
| resolved_at | timestamptz | yes | | |
| sla_clock_id | uuid | yes | | `SLA-PROBLEM-ACK` (proposed, §11 Q-C3) |
| client_reported_at | timestamptz | yes | | Offline-queued reports |
| idempotency_key | uuid | no | UK | |

Indexes: `ix_problem_reports__route_status (route, status, created_at)`; `ix_problem_reports__item (item_id)` (duplicate count "3 other practitioners reported this"); `ix_problem_reports__brief (brief_id)`. PII: `description` `pii:indirect`.

#### work.training_progress

Practitioner progress through a paid Standards training module (E-21). Class: mutable aggregate. Scope: practitioner-private; staff scoped; lab aggregates only. Retention: life of placement + 400 days.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `trp` |
| practitioner_id | uuid | no | UK `uq_training_progress__module` (practitioner_id, training_module_id) | |
| training_module_id | uuid | no | | 13; logical ref |
| standard_version_id | uuid | no | | Version taught (C3) |
| engagement_id | uuid | no | | |
| placement_id | uuid | yes | | |
| lab_org_id | uuid | no | | |
| status | text | no | in (`in_progress`,`completed`) | |
| lessons | jsonb | no | default '{}' | `{lesson_key: {completed_at}}` |
| knowledge_check_answers | jsonb | no | default '{}' | Formative only, never scored (E-21) |
| resume_point | text | yes | | Lesson key |
| started_at | timestamptz | no | | |
| completed_at | timestamptz | yes | | |
| current_session_id | uuid | yes | FK → work.work_sessions(id) | |

PII: `pii:indirect`.

#### work.work_eligibility

Projection that answers "may this practitioner reserve on this engagement now?", built from 14, 18, 25 and 13 events. Restriction columns serve the UI and the "restricted" banner only; `ReserveNextBrief` reads restrictions synchronously from `standing.GetActiveRestrictions` (`35` R-096). Class: projection (rebuildable from the owners' queries). Scope: practitioner-private; system. Retention: rebuilt.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | UK `uq_work_eligibility__pair` (practitioner_id, engagement_id) | |
| engagement_id | uuid | no | | |
| lab_org_id | uuid | no | | |
| placement_id | uuid | yes | | |
| placement_status | text | no | in (`active`,`ended`,`none`) | |
| ready_at | timestamptz | yes | | From `staffing.placement.ready`; production pools require it not null; training and calibration pools need only a started placement (`35` R-040) |
| ends_on | date | yes | | From `staffing.placement.ending_notice_issued` (`35` R-047) |
| locked_rate_minor | bigint | yes | | From `staffing.placement.started` / `rate_raised` |
| rate_unit | text | yes | | |
| currency | char(3) | yes | | |
| new_briefs_blocked | boolean | no | default false | Restriction scope `new_briefs`, `engagement` or `account` |
| in_flight_blocked | boolean | no | default false | Restriction scope `engagement` or `account` |
| restriction_ids | uuid[] | no | default '{}' | |
| protected_opted_in | boolean | no | default false | From 25 |
| protected_cap_reached_until | timestamptz | yes | | End of the cap week (25) |
| project_paused | boolean | no | default false | |
| protective_lock_active | boolean | no | default false | Set on `ops.protective_lock.applied`, cleared on `.released`; reservations suspended while set, in-flight briefs keep their time, paid (`35` R-043) |
| source_event_id | uuid | no | | Last applied outbox event |
| updated_at | timestamptz | no | | |

#### work.brief_queue_counts

Projection of available work per engagement and brief type (E-23 queue table, W-01 "about 26 left this week", Realtime counts). Class: projection. Scope: practitioners with an active placement on the engagement; staff. Retention: rebuilt.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| engagement_id | uuid | no | UK (engagement_id, brief_type_id) | |
| lab_org_id | uuid | no | | |
| brief_type_id | uuid | no | | |
| ready_count | int | no | | Open slots on `queued` items |
| in_progress_count | int | no | | |
| as_of | timestamptz | no | | Shown as "as of" (AP13) |

#### Reporting views (`rv_*`)

Added per `35` R-008 to match the canonical catalogue in `34` §6.3. Each is created `with (security_invoker = true, security_barrier = true)`, granted `select` to `app_system` only (so `practitioner_id` is allowed; never lab roles, D-07), row grain, with a contract test that 20's `dry_run` runs in CI (`34` §6.1).

| View | Grain | Key columns | Practitioner ID | Feeds |
|---|---|---|---|---|
| `work.rv_work_sessions` | work session | `work_session_id`, `practitioner_id`, `subject_type`, `review_kind`, `engagement_id`, `lab_org_id`, `purpose` (from the brief), `logged_seconds`, `added_seconds`, `outage_credit_seconds`, `estimate_min_seconds`, `estimate_max_seconds`, `close_reason`, `opened_at`, `closed_at` | yes | `LG-QUAL-PAID`, `LG-EST-ACT` (M-20, A-26) |
| `work.rv_brief_reservations` | reservation | `brief_id`, `practitioner_id`, `engagement_id`, `purpose`, `reserved_at`, `first_opened_at`, `returned_at`, `return_cause`, `status` | yes | `LG-OFFERED` numerator (20) |

### 2.3 Brief-type plugin model (task types as data + renderer + validator)

**Goal.** Preference (pairwise, ranked), Standard grading, Standard authoring, reference response, code and multimodal briefs, and any type a lab asks for later, are added **without a database migration**. The database stores types, versions, configurations, content and answers as validated `jsonb`; the code adds a plugin; the deploy registers it. Only a change to a *cross-cutting* column (for example a new brief `status`) needs a migration.

#### 2.3.1 The three layers

```mermaid
flowchart TB
  subgraph data["Data · rows, no DDL"]
    BT["work.brief_types<br/>code, label, purposes"]
    BTV["work.brief_type_versions<br/>JSON Schemas, measures, renderer_key, validator_key"]
    BCV["work.brief_config_versions<br/>questions and options per engagement"]
    IT["work.items.content_manifest<br/>artefacts and file refs"]
    ANS["drafts and submission_payloads<br/>answers per question key"]
  end
  subgraph code["Code · one folder per plugin, pure TypeScript"]
    PL["BriefTypePlugin<br/>schemas · completeness · validate · measures · export"]
    QK["Question-kind library<br/>choice, rank, criteria, text, code"]
    AV["Artefact-variant library<br/>prose, image, audio, video, code"]
  end
  subgraph ui["Workspace renderer · client component, lazy loaded"]
    RN["Renderer for renderer_key<br/>modes: author, rework, review, calibration_reveal, lab_inspect"]
  end
  PL -->|"deploy-time registry sync exports schemas and hash"| BTV
  BTV --> BCV
  PL -->|"configSchema validates at publish"| BCV
  PL -->|"contentSchema validates at import"| IT
  PL -->|"answerSchema validates at autosave and submit"| ANS
  QK --> PL
  AV --> RN
  QK --> RN
  BTV -->|"renderer_key"| RN
```

| Layer | Lives in | Changes how | Who |
|---|---|---|---|
| **Plugin** (schemas, rules, measures, export projection) | `src/modules/work/brief-types/<code>/v<major>/` (pure TS in `domain/`, no I/O, shared with the browser bundle) | Code PR → deploy → `work.sync_brief_type_registry` inserts a `brief_type_versions` row | Engineering |
| **Renderer** | `app/(workspace)/w/_brief-types/<renderer_key>/` client component, dynamically imported | Code PR | Engineering / design |
| **Configuration** | `work.brief_config_versions.config` | L-05 (lab researcher + our Standards Author), A-09 for platform sets; publish rules in §3.4 | Labs + Standards Authors |
| **Content** | `work.items.content_manifest` + `platform.files` | Item import (§4.10) | Lab or delivery lead |
| **Answers** | `brief_draft_answers.value`, `submission_payloads.answers` | Practitioner in the workspace | Practitioner |

Two tiers of extensibility:
1. **Data-only types** use the generic `composite` plugin: its config lists question kinds and artefact layout from the libraries below. A lab's "custom" brief type from the L-02 wizard is a `composite` configuration. No code, no migration.
2. **Specialised types** (`pairwise`, `ranked`, `rubric_grade`, `rubric_author`, `reference_response`, `code`) are plugins with their own renderer and validator because their layout or rules are richer (synced compare panes, weighted totals, criteria lint, code runner). Code, no migration.

#### 2.3.2 Plugin contract

```ts
// src/modules/work/brief-types/contract.ts  (domain layer: pure, no I/O)
export interface BriefTypePlugin<TConfig, TContent, TAnswers> {
  code: string;                          // matches work.brief_types.code
  version: `${number}.${number}.${number}`;
  purposes: Array<'production' | 'qualification' | 'calibration'>;
  questionKinds: QuestionKind[];          // §2.3.3
  artefactKinds: ArtefactKind[];          // §2.3.4
  anchorKinds: AnchorKind[];              // §2.3.5
  capabilities: Capability[];             // 'code_runner' | 'critic' | 'live_chat' | 'media_blur' | ...
  configSchema: z.ZodType<TConfig>;       // exported to JSON Schema at registry sync
  contentSchema: (config: TConfig) => z.ZodType<TContent>;      // e.g. pairwise needs exactly 2 artefacts
  answerSchema: (config: TConfig) => z.ZodType<TAnswers>;       // complete answers
  partialAnswerSchema: (config: TConfig, questionKey: string) => z.ZodType<unknown>; // one draft answer
  completeness(config: TConfig, answers: Partial<TAnswers>): Completeness;            // "3 of 5 answered"
  validateSubmission(ctx: ValidationContext<TConfig, TContent>, answers: TAnswers): ValidationIssue[];
  derive?(config: TConfig, answers: TAnswers): DerivedValues;   // weighted total, overall pass (labelled computed)
  mobileOk(config: TConfig, content: TContent): boolean;        // D-68 rules, e.g. <= 600 words
  measures(config: TConfig): Measure[];                         // for 16 agreement, §2.3.6
  toComparable(config: TConfig, answers: TAnswers): ComparableVerdict;  // normalised values per question
  toExportRecord(ctx: ExportContext, answers: TAnswers): unknown;      // delivery row for 21, schema-versioned
  migrateAnswers?: Record<number, (old: unknown) => unknown>;          // read-old-majors adapters only
}

interface ValidationContext<C, T> {
  config: C; content: T;
  standard: { versionId: string; clauseIds: Set<string> };  // pinned Standard version clause IDs
  attestationRequired: boolean;
}

interface ValidationIssue {
  questionKey: string | null;      // null = brief-level (e.g. attestation)
  code: string;                    // 'WORK.ANSWER_REQUIRED', 'WORK.EVIDENCE_REQUIRED_BELOW_TOP_BAND', ...
  messageKey: string;              // i18n
  severity: 'blocking' | 'advice'; // advice = soft guide (reason length), never a gate (W §0.9)
}
```

Rules for every plugin:
- `validateSubmission` is **deterministic and pure**; the same function runs in the browser (pre-submit checklist, W §0.9) and on the server (authoritative, inside the submit transaction). The server never trusts a client "valid" flag.
- Validators never call an LLM or score quality; they check shape and Standard-defined rules only (C16: no AI writes or judges the practitioner's work).
- A plugin version is immutable. A breaking change to config or answer shape is a new **major** (new `brief_type_versions` row); existing briefs and submissions keep their pinned version, and the old renderer stays shipped read-only while any submission references it (`retired` status forbids only new configs).
- `migrateAnswers` adapters exist only for *reading* old majors in new tools (16 review, 21 export); stored payloads are never rewritten.

#### 2.3.3 Question-kind library

Every question in a configuration has a stable `key`, a `kind`, a `label_key` or authored label, `required`, optional `clause_ids` (contextual surfacing in the Standards panel, W §0.8) and kind options. Draft and submission answers are `{ [questionKey]: AnswerValue }`.

| Kind | Config options | Answer shape | Submission rules (validator) | Measure | Used by |
|---|---|---|---|---|---|
| `preference_choice` | `options` (response keys), `allow_tie`, `allow_both_unacceptable` | `{choice: 'A'\|'B'\|…\|'tie'\|'both_unacceptable'}` | Choice in allowed set | nominal | pairwise |
| `preference_strength` | `points` (5 or 7, D-62), end labels | `{value: 1..points}` | In range | ordinal | pairwise |
| `rank_order` | `allow_ties` | `{order: string[][]}` (tiers) | Permutation of all artefact keys; ties only if allowed | ranking | ranked |
| `dimension_ratings` | `dimensions[{key,label,mode:'ab'\|'scale',scale}]` | `{ratings:{[dim]: value}}` | Required dimensions set | ordinal per dimension | pairwise, ranked |
| `criteria_scores` | `criteria[{key,statement,weight,chips[{value,label}],binary,must_pass,na_allowed,evidence_below_top_band}]` | `{scores:{[c]:{value\|null, na?:true, na_reason?, evidence: Anchor[]}}}` | Every criterion scored or N/A (only if allowed, with reason); evidence anchor required below top band when configured (W-03) | interval per criterion + weighted total | rubric_grade |
| `step_ratings` | `labels` (Correct / Partly / Incorrect), `allow_rewrite` | `{steps:{[stepKey]:{rating, rewrite_md?}}}` | Every step rated | ordinal per step | rubric_grade (process supervision) |
| `criteria_builder` | `min`,`max`, `weight_range`, `lint_rules` (rule-set ID from the Standard's authoring guide) | `{criteria:[{statement,type,weight,must_pass,examples,clause_id}]}` | Count within range; non-empty statements; lint warnings are *advice* with dismissal reason | none | rubric_author |
| `free_text` | `min_words`, `max_words`, `citations: 'optional'\|'required'`, `quote_anchors` | `{text, clause_chips: uuid[], quotes: Anchor[]}` | Required and minimum words met; cited clause IDs exist in the pinned Standard | none | all |
| `flags` | `flags[{key,label,needs_anchor}]` | `{selected: string[], anchors:{[flag]: Anchor[]}}` | Anchors present where `needs_anchor` | set | pairwise, grading |
| `confidence` | `levels` | `{value}` | In set | ordinal | any |
| `overall_pass` | `rule` (`derived_from_criteria` or `manual`) | `{value: boolean, override_reason?}` | Override of a derived value needs a reason | nominal | rubric_grade |
| `markdown_response` | `min_words`,`max_words`,`citation_helper`, `mode: 'response'\|'prompt_and_response'\|'rewrite'` | `{prompt_md?, response_md, references:[{url\|doi,title}]}` | Lengths within range (hard limits only if the Standard says so) | none | reference_response |
| `code_response` | `languages`, `provided_tests`, `runner` (`off`,`browser_wasm`), `allow_custom_tests` | `{language, source, custom_tests[], last_run:{passed,failed,errored,at}}` | Language allowed; source non-empty; test results are advice, never a gate ("you can still submit", W-04) | none (Referee tools re-run) | code |
| `live_chat_turns` | `turn_limit`, `responses_per_turn` | `{turns:[{user_msg, response_refs[], verdict}]}` | Turn verdicts complete | per turn | v2 (needs a model gateway, D-83) |
| `attestation` | `text_key` (versioned copy) | `{attested: true}` | Required where `requires_attestation` (C16) | none | reference_response, code, qualification |

A new question kind is a code addition to the library (plus renderer control); configurations that use it register under a new plugin version. Still no migration.

#### 2.3.4 Artefact variants and the item content manifest

The **Artefact card** (W §0.6) renders anything under judgment. Item content is a manifest validated by the plugin's `contentSchema`; binary media live in `platform.files` (bucket `item-content`, path `t/<lab_org_id>/work/items/<item_id>/<file>`; platform sets under `s/work/sets/…`) and are served by short-lived signed URLs after an RLS-checked query.

```json
{
  "schema": "item-content/1",
  "prompt": { "kind": "conversation", "turns": [ { "role": "user", "text": "…" } ] },
  "system_context": { "kind": "prose", "text": "…", "collapsed": true },
  "artefacts": [
    { "key": "A", "kind": "markdown", "text": "…" },
    { "key": "B", "kind": "audio", "file_id": "fil_01J…", "duration_ms": 18400,
      "transcript_file_id": "fil_01J…", "alt_text": null }
  ],
  "reference_answer": { "kind": "markdown", "text": "…" },
  "attachments": [ { "file_id": "fil_01J…", "label": "Lab report.pdf" } ],
  "display": { "randomise_order": true, "hide_source_model": true }
}
```

| Artefact kind | Manifest fields | Renderer behaviour (client only, no server processing) | Anchor kinds |
|---|---|---|---|
| `prose`, `markdown` | `text` | Serif reading text, "Show source", diff toggle | `span` |
| `conversation` | `turns[{role,text}]` | Turn bubbles, collapse earlier turns | `turn`, `span` |
| `code` | `text`, `language` | Mono, highlight, line numbers, diff | `line_range` |
| `image` | `file_id`, `width`, `height`, `alt_text` | Zoom 1–8×, synced pan, flicker compare | `region` (normalised x, y, w, h) |
| `audio` | `file_id`, `duration_ms`, `transcript_file_id` | Waveform, exclusive playback, shared loop, loudness match via Web Audio | `time_range` |
| `video` | `file_id`, `duration_ms`, `captions_file_id` | Frame-step, synced playback | `time_range` |
| `document` | `file_id`, `page_count` | Paged viewer with page cite | `page`, `span` |
| `step_structured` | `steps[{key,text}]` | One card per step | `step` |

Rules: **order randomisation** (`display.randomise_order`) is applied at reservation with a per-brief seed stored in the brief's config snapshot (`briefs.brief_config_version_id` + a seed derived from `brief_id`), so the same practitioner always sees the same order and the Referee sees the author's order (W-05). **Model identity** is never in the manifest unless the lab sets `hide_source_model: false`. **Protected media** render blurred with the item's `content_note_key` until reveal; reveal emits nothing to the Work log (C9) and nothing to the server except a `protected_reveal` analytics event when consented. A media file whose `platform.files.scan_status` is not `clean` is not served; the pane shows the artefact-failed state ("Response B didn't load", W-01) and the Work log keeps counting.

#### 2.3.5 Anchors (citations and issue pins)

One anchor grammar is shared by highlight-to-cite (W-02), evidence per criterion (W-03), flags, W-08 "Point to where", and 16's review issue pins (W-05):

```ts
type Anchor =
  | { kind: 'span'; artefact: string; start: number; end: number; quote_sha256: string }
  | { kind: 'turn'; artefact: string; turn: number }
  | { kind: 'line_range'; artefact: string; from: number; to: number }
  | { kind: 'region'; artefact: string; x: number; y: number; w: number; h: number }   // 0..1
  | { kind: 'time_range'; artefact: string; start_ms: number; end_ms: number }
  | { kind: 'page'; artefact: string; page: number }
  | { kind: 'step'; artefact: string; step: string }
  | { kind: 'criterion'; question: string; criterion: string }
  | { kind: 'answer'; question: string };
```

`quote_sha256` lets a renderer detect a "source changed" citation (W-02 states) without storing the quoted text twice. Validators check anchors point to existing artefacts and in-range positions.

#### 2.3.6 Measures and comparable verdicts (for 16 and 21)

`measures(config)` tells 16 how to compute agreement per question without knowing the brief type: `nominal` (Cohen/Fleiss κ), `ordinal` (weighted κ or Krippendorff α ordinal), `interval` (α interval), `ranking` (Kendall's W or pairwise-preference expansion), `set` (Jaccard / per-flag κ), `none` (not aggregated). `toComparable` returns `{question_key, scale, value}` tuples per submission; 16 calls `work.ListComparableVerdicts(item_ids)` and never parses answers itself. `toExportRecord` produces the delivery row for 21 (`work.GetVerdictExport`), versioned with the plugin major, so the delivery schema changelog (21 `export_schemas`) can map plugin majors to export schema versions.

#### 2.3.7 Seeded types (mapping blueprint names to code names)

The blueprint's route type names (W-02–W-04) differ from `03`'s catalogue codes; `03` codes are canonical in schema and code (`pairwise`, `ranked`, `rubric_grade`, `rubric_author`, `reference_response`, `code`), this table is the route mapping, and UI labels follow the lexicon ("Standard grading", never "rubric") (`35` R-009; resolves §11 Q-C1).

| `brief_types.code` | Blueprint name | UI label | Question kinds (default config) | Artefacts | Capabilities | Phase |
|---|---|---|---|---|---|---|
| `pairwise` | `preference` (W-02) | "Pairwise preference" | `preference_choice`, `preference_strength`?, `dimension_ratings`?, `free_text` (reason, required), `flags`?, `confidence`? | 2 of prose, markdown, conversation, code, image, audio, video | `media_blur` | MVP |
| `ranked` | `preference` rank-N (W-02) | "Ranked preference" | `rank_order`, `dimension_ratings`?, `free_text` | 3+ of the above | `media_blur` | MVP |
| `rubric_grade` | `standard_grade` (W-03) | "Standard grading" | `criteria_scores`, `step_ratings`?, `overall_pass`, `free_text` | 1 response (+ optional `reference_answer`) | `reference_answer_tab`, `media_blur` | MVP |
| `rubric_author` | `standard_author` (W-03) | "Standard authoring" | `criteria_builder`, `free_text`? | prompt + 0–3 sample responses | `self_test` | MVP |
| `reference_response` | `author_response`, `author_prompt_response` (W-04) | "Reference response" | `markdown_response` (mode), `attestation` | brief card (+ original for `rewrite`) | `critic` (v1 flag) | v1 |
| `code` | `code_response` (W-04) | "Code" | `code_response`, `free_text`?, `attestation` | brief card + starter code + tests | `code_runner`, `critic` | v1 |
| `composite` | "custom" (L-02) | Configured label | Any from the library | Any | Per config | v1 |

"Multimodal" is not a brief type: image, audio, video and document are artefact variants available to any plugin whose `artefactKinds` include them. Calibration (E-22) and qualification (E-12) are **purposes**, not types: the same plugins run with `purpose = calibration` (reference-verdict reveal mode after submit, W-03) or `purpose = qualification` (qualification chip, attestation shown up front).

#### 2.3.8 Renderer contract

```ts
interface BriefRendererProps<TConfig, TContent, TAnswers> {
  mode: 'author' | 'rework' | 'review' | 'calibration_reveal' | 'lab_inspect';
  config: TConfig; content: TContent;                 // content with signed URLs resolved
  answers: Partial<TAnswers>;                          // draft (author, rework) or submission (others)
  readOnly: boolean;                                   // true for review, reveal, lab_inspect
  onAnswerChange(questionKey: string, value: unknown): void;   // feeds the autosave queue (§4.3)
  anchors: { create(a: Anchor): void; highlight(a: Anchor[]): void };
  issues?: ReviewIssuePin[];                          // from 16 in rework and review modes
  reference?: TAnswers;                               // calibration reveal (16 supplies)
  device: { mobile: boolean; reducedMotion: boolean; screenReader: boolean };
}
```

One renderer serves five surfaces: the workspace (W-01–W-04, E-12), rework (W-01 rework banner), Referee review (W-05, 16's page), calibration reveal (E-22, W-03) and the lab Sample inspector (L-13, 16's page, read-only and pseudonymous). The renderer never calls the network itself: it receives data from the page's server query and reports changes through `onAnswerChange`; the shell owns autosave and the Work log.

## 3. State machines

Transitions are enforced in `domain/` (allowed-transition tables) and mirrored by `*__transition_guard` triggers; updates use `where id = $1 and status = $expected` (`00` §8.5).

### 3.1 Item (`work.items.status`)

```mermaid
stateDiagram-v2
  [*] --> queued : ImportItems row accepted
  [*] --> queued : AddQualificationItems row accepted [platform set, no tenant]
  queued --> in_work : ReserveNextBrief [last open slot taken]
  in_work --> queued : brief returned or voided [slot freed]
  queued --> authored : all required authorings submitted
  in_work --> authored : SubmitBrief [authorings_submitted = authorings_required]
  authored --> finalised : quality.item.finalised
  authored --> in_work : quality.review.rework_requested [rework reopens a slot holder only]
  queued --> withdrawn : WithdrawItems
  in_work --> withdrawn : WithdrawItems / void active briefs, time paid
  authored --> withdrawn : WithdrawItems / submissions kept, excluded downstream
  finalised --> content_deleted : platform.retention.executed
  withdrawn --> content_deleted : platform.retention.executed
  authored --> content_deleted : platform.retention.executed
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `queued` | `ImportItems` (row) | Content valid against plugin `contentSchema(config)`; files scanned `clean`; `external_ref` unique | Insert; counts on import; `brief_queue_counts` refresh |
| — | `queued` | `AddQualificationItems` (row) | Configuration `published` with `scope_type = qualification`, `scope_id` = the qualification and **no tenant** (C15); content valid against plugin `contentSchema(config)`; no `external_ref` (its unique index is tenant+project scoped, so on a platform set it would constrain nothing) | Insert with `lab_org_id`, `project_id`, `engagement_id` and `item_import_id` all null (§2.2: "Null for items created by the system"); de-duplicated on `content_sha256` within the pool; audit. No `brief_queue_counts` row — that projection is keyed per engagement |
| `queued` | `in_work` | `ReserveNextBrief` | `authorings_reserved + 1 = authorings_required` | `authorings_reserved += 1` |
| `in_work` | `queued` | `work.brief.returned` / `work.brief.voided` (internal) | Item not withdrawn | `authorings_reserved -= 1` |
| `queued`/`in_work` | `authored` | `SubmitBrief` | `authorings_submitted = authorings_required` | Emit `work.item.authored` (consumed by 16 for multi-author aggregation and finalisation) |
| `authored` | `in_work` | `quality.review.rework_requested` | Only affects the brief under rework; item returns to `authored` on resubmit | No slot change |
| `authored` | `finalised` | `quality.item.finalised` | — | Record `finalised` (no content change) |
| any active | `withdrawn` | `WithdrawItems` (delivery lead, lab PM via A-07/L-04) | Reason required | Void reserved and in-progress briefs (time paid, C1); audit; emit `work.item.withdrawn` |
| `finalised`/`withdrawn`/`authored` | `content_deleted` | `platform.retention.executed` (category `item_content`) | SOW retention date passed | `content_manifest := null`; `content_deleted_at`; `content_sha256` kept as proof (C15, L-13 "Content deleted on …") |

### 3.2 Item import (`work.item_imports.status`)

```mermaid
stateDiagram-v2
  [*] --> received : ImportItems
  received --> validating : work.process_item_import job starts
  validating --> completed : all rows accepted
  validating --> completed_with_errors : some rows rejected
  validating --> failed : file unreadable or config invalid
  failed --> received : RetryItemImport
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `received` | `ImportItems` | Caller has `items:write` (lab API key scope or lab role `lab_project_manager`/`lab_engineer`) or staff `work:write`; config `published`; idempotency key new | Store source file; enqueue `work.process_item_import` |
| `received` | `validating` | Job | — | — |
| `validating` | `completed` / `completed_with_errors` | Job | — | Items inserted in chunks of 500 per transaction; error report file; emit `work.item_import.completed` (accepted, rejected counts) |
| `validating` | `failed` | Job | — | `failure_code`; emit `work.item_import.failed`; lab notified (S-30) |
| `failed` | `received` | `RetryItemImport` | Same idempotency key | Re-enqueue |

### 3.3 Brief (`work.briefs.status`)

The W §0.11 machine, made exact. `in_review` and `accepted` are driven only by 16's events; Work never decides quality.

```mermaid
stateDiagram-v2
  [*] --> reserved : ReserveNextBrief or IssueQualificationBriefs or IssueCalibrationBriefs
  reserved --> in_progress : OpenBrief
  reserved --> returned : ReturnBrief [expired, restriction, placement ended, stepped away]
  reserved --> voided : VoidBrief [item withdrawn]
  in_progress --> submitted : SubmitBrief
  in_progress --> skipped : SkipBrief
  in_progress --> set_aside : ReportProblem [handling set_aside or hidden_and_held]
  in_progress --> returned : ReturnBrief [expired after warning, in-flight restriction]
  in_progress --> voided : VoidBrief
  set_aside --> voided : ResolveProblemReport [voided]
  set_aside --> returned : ResolveProblemReport [returned_to_queue]
  set_aside --> in_progress : ResolveProblemReport [fixed_continue]
  returned --> reserved : ReserveNextBrief [same practitioner draws the item again]
  returned --> submitted : SubmitBrief [queued offline submission, plausible]
  submitted --> in_review : quality.submission.sampled
  submitted --> accepted : quality.submission.accepted
  in_review --> accepted : quality.submission.accepted
  in_review --> rework_requested : quality.review.rework_requested
  submitted --> not_accepted : MarkBriefNotAccepted on quality.submission.not_accepted
  in_review --> not_accepted : MarkBriefNotAccepted on quality.submission.not_accepted
  rework_requested --> in_progress : OpenBrief [rework round + 1]
  rework_requested --> accepted : quality.submission.accepted [challenge overturned]
  submitted --> voided : VoidBrief [item withdrawn after submit]
  in_review --> voided : VoidBrief [item withdrawn after submit]
  accepted --> [*]
  not_accepted --> [*]
  skipped --> [*]
  voided --> [*]
```

| From | To | Command or event | Guard | Side effects (writes, events, DR, SLA clock, notifications) |
|---|---|---|---|---|
| — | `reserved` | `ReserveNextBrief` | §4.1 guards (placement active, not restricted, project not paused, Protected opt-in and under cap, item never issued to this practitioner) | Pin Standard / type / config versions, estimate, rate snapshot, cap; set `reserved_until`; create empty `brief_drafts`; emit `work.brief.reserved` |
| — | `reserved` | `IssueQualificationBriefs` (system, from `vetting.qualification_attempt.started`) | Attempt active; qualification item set has items | N briefs, `purpose = qualification`, reservation `work.qualification_reservation_days`; emit `work.brief.reserved` each |
| — | `reserved` | `IssueCalibrationBriefs` (system, from `quality.calibration_round.issued`, `35` R-037) | Placement started | Briefs over the round's gold items, `purpose = calibration` |
| `reserved` | `in_progress` | `OpenBrief` | Actor owns brief; reservation not lapsed; lease claimed (§4.3) | Open `work_sessions` (seq 1), first `opened` event; `first_opened_at`; emit `work.brief.opened` |
| `reserved`/`in_progress` | `returned` | `ReturnBrief` (system: `work.return_expired_reservations`; or restriction, placement ended, stepped away) | Expiry: `reserved_until < now()` and not frozen | Close session (`returned`, time paid); free item slot; `brief_drafts.expires_at = now() + work.returned_draft_retention_days`; emit `work.brief.returned` (+ `work.work_session.closed`); notify (in-app) "went back to the queue … Your N min are paid" |
| `in_progress` | `submitted` | `SubmitBrief` | Lease holder or idempotent replay; plugin `validateSubmission` has no blocking issue; attestation if required; reservation valid or offline plausibility (§4.4) | Insert `submissions` + `submission_payloads`; delete draft; close session (`submitted`); item counters; emit `work.brief.submitted` and `work.work_session.closed` |
| `in_progress` | `skipped` | `SkipBrief` | Reason in list | Insert `skips`; close session (`skipped`, paid); free slot; emit `work.brief.skipped`, `work.work_session.closed` |
| `in_progress` | `set_aside` | `ReportProblem` with handling `set_aside`/`hidden_and_held` | — | Insert `problem_reports`; close session (`set_aside`, paid); slot held until resolution; emit `work.brief.reported`, `work.problem_report.submitted`; start `SLA-PROBLEM-ACK` |
| `set_aside` | `voided` | `ResolveProblemReport` (resolution `voided`) | Resolver on the report's route | Emit `work.brief.voided`; slot freed or item withdrawn |
| `set_aside` | `returned` | `ResolveProblemReport` (`returned_to_queue`) | — | Emit `work.brief.returned` (cause `problem_resolved`) |
| `set_aside` | `in_progress` | `ResolveProblemReport` (`fixed_continue`) then `OpenBrief` | Reservation re-set to a fresh window | New session `seq + 1`; notify "fixed, you can continue" |
| `returned` | `reserved` | `ReserveNextBrief` | Same practitioner draws the same item while the draft is retained | Reuse the brief row and draft; pins **re-taken** (a returned brief is new work: it pins the then-live Standard version, C3 is about work in progress) |
| `returned` | `submitted` | `SubmitBrief` replayed from an offline queue | Plausibility rules §4.6.1; draft hash matches | `is_late_offline = true`; session not reopened; surplus authoring possible |
| `submitted` | `in_review` | `quality.submission.sampled` | Submission is current | — (E-31 status "In review") |
| `submitted`/`in_review`/`rework_requested` | `accepted` | `quality.submission.accepted` | Submission is current | `accepted_at`; terminal (C5) |
| `in_review` | `rework_requested` | `quality.review.rework_requested` | — | `rework_review_id` noted; Action-needed notification via 22; reservation **not** applied (rework window is 16's rework policy) |
| `submitted`/`in_review` | `not_accepted` | `MarkBriefNotAccepted` (system, from `quality.submission.not_accepted`) | Submission is current | Terminal; item slot re-queued per required authorings; no money change under `pay.submitted_time_payable_policy = on_submission` (17); 22 sends `quality.submission_not_accepted` (`35` R-039) |
| `rework_requested` | `in_progress` | `OpenBrief` | — | `rework_round += 1`; new session `seq = round + 1` (paid, C1) |
| `in_progress` (rework) | `submitted` | `ResubmitBrief` | As `SubmitBrief`; `kind = rework` | Submission `revision_no + 1`, `supersedes_submission_id`; emit `work.brief.resubmitted` |
| `reserved`/`in_progress`/`submitted`/`in_review` | `voided` | `VoidBrief` (delivery lead; or `WithdrawItems`) | Reason code | Close session if open (`voided`, paid); submissions kept; emit `work.brief.voided` (17 pays, 16 excludes) |

`challenge_state` changes on `quality.challenge.submitted` (`open`) and `quality.challenge.decided` (`decided`) without a status change; the only path to `accepted` remains `quality.submission.accepted` (16 emits it when a challenge overturns a rework request).

### 3.4 Brief configuration version (`work.brief_config_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : DraftBriefConfigVersion
  draft --> published : PublishBriefConfigVersion [valid, no release needed]
  draft --> scheduled : PublishBriefConfigVersion [judgment change on open engagement, release linked]
  scheduled --> published : labs.standard_release.effective
  scheduled --> draft : labs release withdrawn before effect
  published --> superseded : a newer version becomes published
  published --> retired : RetireBriefConfigVersion [engagement closed]
  superseded --> [*]
  retired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `draft` | `DraftBriefConfigVersion` | Staff `brief_configs:write` or lab `standards:write` (13 permission) on the project | — |
| `draft` | `published` | `PublishBriefConfigVersion` | Config passes `configSchema`; clause IDs exist in `validated_standard_version_id`; engagement not yet open, or `change_class` in (`presentation_only`,`estimate_only`) | Immutable from here; previous `published` → `superseded`; `effective_at = now()`; emit `work.brief_config.published` |
| `draft` | `scheduled` | `PublishBriefConfigVersion` | Engagement `open` and `change_class = judgment`: `standard_release_id` must reference a release published by 13 with notice and grace (C3); otherwise `WORK.CONFIG_CHANGE_REQUIRES_RELEASE` | Immutable; **DR** `CONFIG/publish` (consequential: changes what work is judged by); `effective_at` = release effective time |
| `scheduled` | `published` | `labs.standard_release.effective` | Release ID matches | Previous `published` → `superseded`; new reservations pin it; in-flight briefs keep theirs (X2) |
| `scheduled` | `draft` | Release withdrawn by 13 before effect (consumes `labs.standard_release.withdrawn`, §11 Q-C4) | — | Back to editable |
| `published` | `retired` | `RetireBriefConfigVersion` | No queued items reference it | — |

### 3.5 Brief type version (`work.brief_type_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> registered : work.sync_brief_type_registry on deploy
  registered --> active : ActivateBriefTypeVersion
  active --> deprecated : DeprecateBriefTypeVersion
  deprecated --> active : ActivateBriefTypeVersion
  deprecated --> retired : RetireBriefTypeVersion [no published configs]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `registered` | Registry sync (system) | `(brief_type, version)` new, or identical `plugin_sha256` (no-op); a different hash for an existing version **fails the deploy** | Insert row with exported schemas |
| `registered` | `active` | `ActivateBriefTypeVersion` (staff `brief_types:configure`) | Renderer and validator keys resolvable in this release | `brief_types.current_version_id` may move |
| `active` | `deprecated` | `DeprecateBriefTypeVersion` | — | New configs warned |
| `deprecated` | `retired` | `RetireBriefTypeVersion` | No `published` config references it | Renderer kept read-only while submissions reference it |

### 3.6 Work session (`work.work_sessions.status` and `meter_state`)

`status` is `open` or `closed`. `meter_state` is what the Work log meter shows; only `running` counts time.

```mermaid
stateDiagram-v2
  [*] --> running : opened in focused lease tab
  running --> paused : paused manual
  paused --> running : resumed
  running --> unfocused : focus_lost tab_hidden or window_blur or other_session_focused
  unfocused --> running : focus_gained
  running --> held : held_idle after idle hold minutes
  held --> running : focus_gained or input after hold, offer Add time
  running --> suspended : focus_lost offline or lease_lost or session_expired or project_paused or heartbeat_timeout
  suspended --> running : resumed after reconnect or re-auth or unpause
  running --> stopped : submitted or closed
  paused --> stopped : closed
  unfocused --> stopped : closed
  held --> stopped : closed
  suspended --> stopped : closed
  stopped --> [*]
```

| From | To | Event (type / cause) | Guard | Side effects |
|---|---|---|---|---|
| — | `running` | `opened` (+ implicit `focus_gained`) | Lead tab = draft lease holder; no other counting session for this practitioner (else that one gets `focus_lost/other_session_focused` first) | `counting_since := occurred_at` |
| `running` | `paused` | `paused/manual` (`⏸`, `Alt+P`) | — | Close counting interval; `paused_seconds` accrues on resume |
| `running` | `unfocused` | `focus_lost/tab_hidden`, `window_blur`, `other_session_focused` | — | Close interval; `uncounted_since := occurred_at` |
| `running` | `held` | `held_idle/idle` | No input event in the brief for `idle_hold_minutes` (client-detected: "an event happened", never what or where, D-06) | Close interval at the **last input instant** (not the hold instant); banner "Work log held at 22 min" |
| `held`/`unfocused`/`suspended` | `running` | `focus_gained` or `resumed` | Lead tab | Open interval; UI offers "Add time" for the gap (`time_added`, up to the gap, §4.5) |
| `running` | `suspended` | `focus_lost/offline`, `lease_lost`, `session_expired`, `project_paused`; server `heartbeat_timeout` | — | Close interval at min(client time adjusted, last heartbeat + tolerance) |
| any | `stopped` | `submitted`, `closed` | Terminal brief transition or module completion | `status = closed`; totals final; emit `work.work_session.closed` |

`time_added` and `outage_credit` never change `meter_state`; they add seconds.

### 3.7 Time correction (`work.time_corrections.status`)

```mermaid
stateDiagram-v2
  [*] --> auto_accepted : RequestTimeCorrection [delta within threshold or negative]
  [*] --> pending : RequestTimeCorrection [delta above threshold]
  pending --> accepted : DecideTimeCorrection accept
  pending --> rejected : DecideTimeCorrection reject with reason
  pending --> withdrawn : WithdrawTimeCorrection
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `auto_accepted` | `RequestTimeCorrection` | Before `cycle_cutoff_at`; `delta_seconds <= logged_seconds × threshold_bps / 10000`, or delta negative; no pending correction | Audit; emit `work.time_correction.decided` (outcome `auto_accepted`) → 17 adjusts the pay line |
| — | `pending` | `RequestTimeCorrection` | Above threshold | `review_due_at`; emit `work.time_correction.requested` (22 notifies the delivery lead; A-07 alert) |
| `pending` | `accepted` | `DecideTimeCorrection` | Staff `time_corrections:decide` scoped to the tenant; decider ≠ practitioner (D-55 self-exclusion) | **DR** `TIME-CORR/accept`; emit `work.time_correction.decided` |
| `pending` | `rejected` | `DecideTimeCorrection` | Reason ≥ 1 sentence | **DR** `TIME-CORR/reject` with practitioner snapshot; E-31 shows the reason and "Query this line" (17 pay query) |
| `pending` | `withdrawn` | `WithdrawTimeCorrection` | Practitioner | — |

### 3.8 Problem report (`work.problem_reports.status`)

```mermaid
stateDiagram-v2
  [*] --> sent : ReportProblem
  sent --> acknowledged : AcknowledgeProblemReport
  sent --> resolved : ResolveProblemReport
  acknowledged --> resolved : ResolveProblemReport
  resolved --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `sent` | `ReportProblem` | Reporter holds the brief (author) or reviews it (Referee) | Brief handling per category (§4.8); start clock `SLA-PROBLEM-ACK` (`work.problem_report_ack_business_hours`); emit `work.problem_report.submitted`; `harmful_content` hides content instantly client-side, then 25 consumes for welfare (C14) |
| `sent` | `acknowledged` | `AcknowledgeProblemReport` | Actor on the route (delivery lead, Standards Author, welfare lead, support, security) | Stop the ack clock; emit `work.problem_report.acknowledged` (reporter sees name and role) |
| `sent`/`acknowledged` | `resolved` | `ResolveProblemReport` | Resolution chosen; note required except `no_action` on duplicates | Apply resolution to the brief (§3.3); emit `work.problem_report.resolved` |

### 3.9 Training progress (`work.training_progress.status`)

```mermaid
stateDiagram-v2
  [*] --> in_progress : StartTrainingModule
  in_progress --> in_progress : SaveTrainingProgress
  in_progress --> completed : CompleteTrainingModule [all lessons done]
  completed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `in_progress` | `StartTrainingModule` | Placement active or onboarding (14); module published for the pinned Standard version | Session `subject_type = training_module`; emit none (audit) |
| `in_progress` | `in_progress` | `SaveTrainingProgress` | — | Lesson completion, knowledge-check answers, resume point |
| `in_progress` | `completed` | `CompleteTrainingModule` | Every required lesson completed (knowledge check answered, not graded) | Close session (`completed`, paid, C1); emit `work.training.completed` (14 onboarding step, 17 pay) |

A refresher module for a new Standard version is a new `training_module_id` and therefore a new row (D-45: refreshers are paid when required).

## 4. Key workflows

Participants used below: **PR** practitioner (browser), **WS** workspace shell (client code in the tab), **IDB** the tab's IndexedDB, **API** Next.js Server Action or Route Handler, **WRK** this module's commands and queries, **LAB** 13, **STF** 14, **QUA** 16, **PAY** 17, **STD** 18, **OPS** 25, **PLT** 26, **OB** outbox, **RT** Supabase Realtime, **JOB** the job runner (Cloudflare Cron, Queues, Workflows per `02` row 12).

### 4.1 Reserve and open the next brief

```mermaid
sequenceDiagram
  participant PR as Practitioner
  participant API as API Server Action
  participant WRK as WRK
  participant LAB as LAB query
  participant STD as STD query
  participant OPS as OPS query
  participant OB as Outbox
  PR->>API: Open next brief on E-23 or W-06
  API->>WRK: ReserveNextBrief engagementId, idempotencyKey
  rect rgb(235, 240, 248)
  note over WRK: one transaction, actor practitioner then writer_work
  WRK->>WRK: read work_eligibility for practitioner and engagement
  WRK->>STD: GetActiveRestrictions practitionerId, same transaction
  STD-->>WRK: active restrictions and scopes
  alt no ready placement for production, restricted, locked, or project paused
    WRK-->>API: precondition WORK.NOT_ELIGIBLE or WORK.RESTRICTED or WORK.PROJECT_PAUSED
  end
  WRK->>WRK: existing reserved or in_progress brief on this engagement? return it
  WRK->>WRK: select item FOR UPDATE SKIP LOCKED where queued, slot open, never issued to practitioner
  alt item is Protected
    WRK->>OPS: GetProtectedSettings practitionerId
    OPS-->>WRK: opted in, minutes this week, cap
    WRK->>WRK: skip item if not opted in or cap reached, try next
  end
  alt no item found
    WRK-->>API: ok, none available
    API-->>PR: W-07 honest empty state
  end
  WRK->>LAB: GetPinnedStandard engagementId at now
  LAB-->>WRK: standard_version_id
  WRK->>WRK: insert brief with pins and rate snapshot, item slot plus 1, empty draft
  WRK->>OB: work.brief.reserved
  end
  API-->>PR: redirect to /w/briefId
  PR->>API: GET /w/briefId Server Component
  API->>WRK: GetBriefWorkspace briefId
  WRK-->>API: brief, config, content with signed URLs, draft, pinned Standard ref, session state
  PR->>API: POST lease claim and opened event
  API->>WRK: ClaimDraftLease then OpenBrief
  WRK->>OB: work.brief.opened
```

Steps and failure handling:
1. `ReserveNextBrief` first returns the practitioner's existing `reserved`/`in_progress` brief on the engagement, if any ("Continue brief"), so double clicks and two tabs never reserve twice (one-active-brief-per-engagement rule, param `work.max_active_briefs_per_engagement`, default 1).
2. Eligibility comes from the `work_eligibility` projection (14, 25, 13 events, §5.4) for placement, Protected and pause state; production pools require `ready_at is not null` (the placement finished onboarding, `staffing.placement.ready`), while training and calibration pools need only `started` (`35` R-040). **Restrictions are read synchronously:** `ReserveNextBrief` calls `standing.GetActiveRestrictions(practitioner_id)` (indexed, read-only, same transaction) in both directions, so a restriction is effective at commit and so is a lift (C4, `35` R-096); the projection's restriction columns serve the UI banner only. A protective lock (`ops.protective_lock.applied`, until `.released`) also refuses reservations (`35` R-043). If the projection is older than `work.eligibility_max_staleness_seconds` or missing, the command falls back to the owners' queries (fail closed, AP11).
3. Item selection: `select … from work.items where pool_type = 'engagement' and pool_id = $eng and status = 'queued' and authorings_reserved < authorings_required and not exists (select 1 from work.briefs b where b.item_id = items.id and b.practitioner_id = $prc) order by priority desc, id limit 1 for update skip locked`. Concurrency is handled by `SKIP LOCKED`; no two practitioners take the same slot.
4. Protected items (X12): opt-in and remaining exposure are checked against 25's authoritative query; the projection only short-circuits obvious refusals. A Protected brief is never offered to a practitioner who has not opted in; the item stays queued for someone who has.
5. Rate snapshot: `placement.locked_rate` from the projection (fed by `staffing.placement.started` and `staffing.placement.rate_raised`); `cap_seconds` from 17's published rate card for the brief type (`pay.GetRateCard(pay_subject, field_id, level, pay_location_group, at)`, the single resolution path, read once per engagement and cached for `work.rate_card_cache_seconds`; `35` R-100). If no cap can be resolved the reservation fails closed (`WORK.RATE_UNRESOLVED`) rather than issuing a brief whose overrun pay is unknown (C1, AP11).
6. The response navigates to `/w/:briefId`; the Server Component renders facts with JavaScript off (AP8). With JS on, the shell claims the draft lease (§4.3) and sends `opened`.
7. Mobile: if `brief_config_versions.mobile_ok` is false or the plugin's `mobileOk(config, content)` is false on a small viewport, the page renders the "needs a larger screen" interstitial with "Email me a link"; the reservation stays (W §0.12).

### 4.2 Autosave protocol (per answer, single writer, idempotent)

**Endpoints** (Route Handlers, `00` §10; session-authenticated; rate-limited per practitioner with the Workers rate-limit binding, `02` row 13):

| Method and path | Purpose | Body (JSON) | Responses |
|---|---|---|---|
| `POST /api/work/briefs/:briefId/lease` | Claim or take over the single-writer lease | `{tab_id, force: boolean}` | `200 {lease: 'granted', draft_rev, answers_revs}` · `409 WORK.LEASE_HELD_ELSEWHERE {held_since, last_seen_at}` |
| `PATCH /api/work/briefs/:briefId/draft` | Save **one** answer (W §0.5) | `{tab_id, op_id, question_key, base_rev, value, client_saved_at}` | `200 {rev, draft_rev, saved_at}` · `409 WORK.DRAFT_CONFLICT {server_value, server_rev, server_writer: 'this_tab'\|'other_tab', server_saved_at}` · `409 WORK.LEASE_LOST` · `422 WORK.ANSWER_INVALID {issues}` · `412 WORK.BRIEF_NOT_OPEN {status}` |
| `POST /api/work/briefs/:briefId/sync` | Offline flush: ordered batch of answer ops and Work log events | `{tab_id, ops: [...], events: [...]}` (≤ 200 entries) | `200 {results: [{op_id, status: 'applied'\|'duplicate'\|'conflict'\|'invalid', …}], events: [{client_event_id, status}]}` |
| `POST /api/work/sessions/:sessionId/events` | Work log events (online) | `{tab_id, events: [{client_event_id, type, cause, client_occurred_at, client_mono_ms, seconds?, note?}]}` | `200 {meter_state, logged_seconds, counting_since}` |
| `POST /api/work/sessions/:sessionId/heartbeat` | Liveness while counting | `{tab_id, client_mono_ms, visible: true}` | `200 {meter_state, reserved_until}` · `409 WORK.LEASE_LOST` |
| Server Action `submitBrief` (form post) | Submit (§4.6) | `{brief_id, idempotency_key, answers_sha256, attestation?, client_submitted_at?}` | Redirect to W-06 · `422 WORK.SUBMISSION_INVALID {issues}` · `409 WORK.STALE_DRAFT_HASH` |

**Client cadence** (W §0.5): debounce `work.autosave_debounce_ms` (800 ms) after the last change to an answer, plus on blur, pane switch and every `work.autosave_dirty_interval_seconds` (15 s) while dirty. At most **one request in flight per answer**; newer edits to the same answer coalesce into the next request. `Ctrl/Cmd+S` forces a flush.

```mermaid
sequenceDiagram
  participant WS as Workspace shell
  participant IDB as IndexedDB
  participant API as API draft route
  participant WRK as WRK
  participant RT as Realtime
  WS->>IDB: write answer value, dirty, base_rev, op_id
  WS->>API: PATCH draft question_key, base_rev, op_id, value
  API->>WRK: SaveDraftAnswer
  rect rgb(235, 240, 248)
  note over WRK: one short transaction
  WRK->>WRK: check brief status in_progress and lease_tab_id equals tab_id
  WRK->>WRK: partialAnswerSchema validates value
  WRK->>WRK: update answer set rev plus 1 where rev equals base_rev
  WRK->>WRK: draft_rev plus 1, lease_seen_at, brief last_activity_at and reserved_until slide
  end
  alt applied
    WRK-->>WS: 200 rev, saved_at
    WS->>IDB: mark clean with rev
    WS-->>WS: indicator Saved at time
  else same op_id already applied
    WRK-->>WS: 200 duplicate with current rev
  else rev moved and last writer was another tab
    WRK-->>WS: 409 DRAFT_CONFLICT with server value
    WS-->>WS: per-answer choice, newer first, never silent
  else lease taken by another tab
    WRK-->>WS: 409 LEASE_LOST
    RT-->>WS: broadcast lease_lost on work brief channel
    WS-->>WS: read-only, offer Use this tab
  end
```

Rules:
1. **Single writer.** Only the tab holding `brief_drafts.lease_tab_id` may save answers or emit counting Work log events. A second tab or device that opens the brief gets `LEASE_HELD_ELSEWHERE` if the holder was seen within `work.draft_lease_ttl_seconds` (45 s) and shows "This brief is open in another tab. Use this tab / Use the other one" (W §0.5). "Use this tab" re-claims with `force: true`: the server moves the lease, appends `focus_lost/lease_lost` to the old tab's counting interval, and broadcasts `lease_lost` on the private Realtime channel `work:brief:<briefId>` (RLS-authorised, signals only, `00` §10). The old tab becomes read-only and keeps its unsynced edits locally; if the person returns to it and re-claims, those edits flush as conflicts, never as silent overwrites.
2. **Optimistic concurrency per answer.** `update work.brief_draft_answers set value = $v, rev = rev + 1, last_client_op_id = $op, last_writer_tab_id = $tab where brief_id = $b and question_key = $q and rev = $base_rev`. A first save inserts with `rev = 1` (`on conflict do nothing`, then treated as a conflict if a row appeared).
3. **Idempotency without an op log.** Autosave is high-frequency, so it does not use `platform.idempotency_keys` (row volume on the free database tier, `02` row 5). Each answer row stores `last_client_op_id`: a resent op with that ID is acknowledged as `duplicate`. Because one op per answer is in flight at a time, an older op can only arrive after a newer one from the **same** tab during a retry; the server detects `last_writer_tab_id = tab_id and rev > base_rev` and acknowledges it as `superseded` instead of reporting a conflict.
4. **Validation.** Drafts are validated leniently (the plugin's per-question partial schema: right shape, size limits); completeness and Standard rules are checked only at submit. An invalid draft value (e.g. a tampered client) returns `422` and is not stored.
5. **Failure.** A failed save keeps the value dirty in IndexedDB and retries with exponential backoff (1 s, 2 s, 4 s … 60 s). The indicator shows "Couldn't save question 3. Retrying. Your text is safe on this device." After `work.offline_detect_seconds` (5 s latency, S-09) or `navigator.onLine = false`, the shell enters offline mode (§4.3).
6. **Restore.** Re-opening `/w/:briefId` merges server answers with device answers: device values that are dirty and whose `base_rev` equals the server `rev` are re-sent; dirty device values whose `base_rev` is older become conflicts; clean device values are discarded in favour of the server. A toast "Restored your draft from 14:02 · Undo restore" appears when device values were applied.
7. **No drafts without consent of the tier.** If `brief_config_versions.allow_device_cache = false` (Restricted security tier, D-12, S-09 Q), the shell keeps unsynced values only in memory and the offline state reads "This brief can't be stored on your device. Reconnect to continue; your time is paused."

### 4.3 Offline and reconnect protocol (S-09)

**Device store** (per origin, per brief), only when `allow_device_cache = true`:

| IndexedDB store | Key | Value | Notes |
|---|---|---|---|
| `drafts` | `briefId` | `{iv, ciphertext}` of `{answers: {[questionKey]: {value, base_rev, dirty, op_id, edited_at}}, ui_state, scroll}` | AES-GCM 256 with a **non-extractable** WebCrypto key created at sign-in and stored as a `CryptoKey` in IndexedDB, bound to the auth session ID. On sign-out, account switch or session ID change the key is deleted, which makes the cache unreadable; it is then purged. This protects against casual disk inspection, not a compromised device (stated in M-11) |
| `outbox` | auto-increment `seq` | `{kind: 'answer'\|'event'\|'submit'\|'problem_report', brief_id, payload, client_id}` | Ordered; answers coalesced (latest value per answer kept) |
| `meta` | `briefId` | `{lease_tab_id, last_server_rev, created_at}` | Purged after `work.device_draft_ttl_days` (7) or on submit |

```mermaid
flowchart TB
  ON["Online · Saved"] -->|"save fails or navigator offline or latency over 5 s"| OFF["Offline · saving on this device<br/>pill in notice colour, count of pending changes"]
  OFF -->|"Work log: emit focus_lost cause offline locally"| PAUSE["Meter suspended<br/>paused time noted, not lost"]
  OFF -->|"Submit pressed"| QSUB["Submit when online<br/>Queued chip, idempotency key fixed"]
  OFF -->|"Report a problem"| QREP["Report queued"]
  OFF -->|"probe succeeds"| REC["Reconnecting"]
  REC -->|"1 claim lease"| L{"Lease free or ours?"}
  L -->|"held elsewhere"| TAB["Use this tab or the other one"]
  L -->|"granted"| FL["2 flush outbox in order via sync route<br/>events first, then answers"]
  FL --> C{"Any answer conflicts?"}
  C -->|"yes"| CF["Per answer: Keep this device, Keep the other, Compare"]
  C -->|"no"| S3["3 send queued submit with hash"]
  CF --> S3
  S3 --> SY["Synced · offer Add time for the offline gap"]
  SY --> ON
```

Protocol steps on reconnect:
1. **Probe** `GET /api/health` with back-off; on success claim the lease (`force: false`).
2. **Flush** the outbox through `POST /api/work/briefs/:id/sync` in `seq` order: Work log events first (so the server closes the counting interval at the offline instant), then coalesced answer ops. Each op is processed exactly as §4.2 and gets its own result; the batch is not atomic, so a single conflict does not block the rest.
3. **Conflicts** are presented per answer with the newer revision first; the choice is sent as a normal op with `base_rev = server_rev` and `resolution: 'keep_local'` (audit field), or by discarding the local value.
4. **Queued submission**: after answers are clean, the shell recomputes `answers_sha256` over the server draft and sends `submitBrief` with the **same** idempotency key it generated when Submit was pressed and `client_submitted_at`. The server's checks are in §4.6 (plausibility for late offline submissions).
5. **Time while offline** is not counted automatically (S-09: "Work log paused … the paused time is noted, not lost"). The Synced state offers "Add the N min you worked offline" (`time_added`, cause `offline_gap`), bounded by the server-measured gap (§4.5). If the gap overlaps a declared incident, the system credits it automatically instead (§4.13).
6. **Storage full or unavailable** (private window): the indicator says "Saving to Pantheons AI only"; "Download a copy of my draft" exports a plain JSON of the answers the practitioner typed (their own work).
7. **Unload guard** appears only when there are unsynced changes and the tab is offline (W §0.5).

### 4.4 Draft conflict between devices (S-09 conflict state)

```mermaid
sequenceDiagram
  participant D1 as Laptop tab
  participant D2 as Phone tab
  participant WRK as WRK
  participant RT as Realtime
  D1->>WRK: claim lease, granted
  D1->>WRK: save q3 rev 4 to 5
  D1-->>D1: goes offline, edits q3 locally on base rev 5
  D2->>WRK: claim lease, D1 not seen for 45 s, granted
  D2->>WRK: save q3 rev 5 to 6
  WRK->>RT: lease_lost for D1
  D1-->>D1: back online, receives lease_lost, read-only
  D1->>WRK: claim lease force true, Use this tab
  WRK->>RT: lease_lost for D2
  D1->>WRK: sync q3 base rev 5
  WRK-->>D1: conflict, server rev 6 written by other tab
  D1-->>D1: show Keep this device, Keep the other, Compare
  D1->>WRK: save q3 base rev 6 resolution keep_local
  WRK-->>D1: applied rev 7
```

The Work log follows the lease: when D2 took the lease, the server closed D1's counting interval (`focus_lost/lease_lost`) before D2's `focus_gained` opened one, so the two devices never count the same minutes (invariant I5).

### 4.5 Work log ingestion and time computation (no spyware)

**What the client sends** and nothing else: the ten event types of `work_log_events.type`, each with a cause from the closed list, the tab's monotonic clock (`performance.now()` offset), the device wall clock (display only), and, for `time_added`, seconds and an optional note. The idle detector listens for "an input event happened inside the brief" (keydown, pointerdown, wheel, focus change inside the workspace) and keeps **only the timestamp of the last one in memory**; no key, position, target, content or count leaves the tab (C9, D-06). Heartbeats carry no state beyond "visible and counting".

**Server algorithm** (inside `work.append_work_log_event`, serialised per session):

```ts
// pure domain function; inputs are the session row and the new event
function apply(session: Session, e: IncomingEvent, now: Instant, p: Params): Applied {
  if (e.tabId !== session.leadTabId && isCounting(e.type)) return reject('WORK.LEASE_LOST');
  const startsCounting = ['opened', 'focus_gained', 'resumed'].includes(e.type);
  const endsCounting = ['focus_lost', 'paused', 'held_idle', 'submitted', 'closed'].includes(e.type);
  if (endsCounting && session.countingSince) {
    const clientDelta = (e.clientMonoMs - session.countingSinceMonoMs) / 1000;   // same tab only
    const lastSeen = max(session.lastHeartbeatAt, session.countingSince);
    const serverBound = secondsBetween(session.countingSince,
                          e.deliveredLate ? lastSeen.plus(p.heartbeatTimeout) : now) + p.skewTolerance;
    // held_idle: the client reports the instant of the last input; counting ends there
    const counted = clamp(0, min(clientDelta, serverBound));
    session.loggedSeconds += Math.floor(counted);
    session.uncountedSince = session.countingSince.plus(counted);                // gap starts here
    session.countingSince = null;
  }
  if (startsCounting) {
    endOtherCountingSessions(session.practitionerId, 'other_session_focused');    // I5
    if (session.uncountedSince) session.heldSeconds += secondsBetween(session.uncountedSince, now);
    session.countingSince = now; session.countingSinceMonoMs = e.clientMonoMs;
  }
  if (e.type === 'time_added') {
    const gap = session.lastGap();                       // server-measured uncounted gap being filled
    if (e.seconds > gap.seconds - gap.alreadyAdded) return reject('WORK.TIME_ADDED_EXCEEDS_GAP');
    session.addedSeconds += e.seconds;
  }
  return { session, event: withSeq(e, ++session.lastEventSeq, occurredAt(e, session, now)) };
}
```

Rules:
1. **Server-bounded clocks.** A counted interval is the smaller of the tab's monotonic delta and the server-observed span (plus `work.clock_skew_tolerance_seconds`). Changing the device clock cannot inflate time, and a late-delivered offline event cannot count time beyond the last heartbeat plus `work.heartbeat_timeout_seconds`.
2. **Heartbeats** every `work.heartbeat_interval_seconds` (60 s) while counting and visible. The job `work.close_stale_counting_intervals` appends `focus_lost/heartbeat_timeout` at `last_heartbeat_at + work.heartbeat_grace_seconds` for sessions that stopped beating (crash, closed lid, network loss). The practitioner can "Add time" for that gap on return; if our outage caused it, §4.13 credits it.
3. **Idle hold** after `idle_hold_minutes` (config override or `work.idle_hold_minutes`, 10, D-48): counting ends at the last input instant; on return the banner reads "Work log held at 22 min while you were away. Add the time if you were working offline (reading a source, thinking)." "Add time" is one click, optional note (required only above `work.time_added_note_threshold_minutes` if D-06 decides so; default: never required). Idle never triggers enforcement and is never a quality signal.
4. **One counting session per practitioner** (partial unique index `uq_work_sessions__one_counting`): focusing a second brief or a review ends the first interval with cause `other_session_focused`.
5. **No deduction path.** There is no event that removes time; corrections downward are practitioner-requested only (`RequestTimeCorrection` with a negative delta, auto-accepted).
6. **Totals are a projection.** `logged_seconds`, `held_seconds`, `added_seconds`, `outage_credit_seconds` are recomputed nightly from events by `work.reconcile_work_log`; any mismatch raises an ops alert and is exposed through `work.GetWorkLogReconciliation`, which 17's pre-run checks read (AP11: a Work log mismatch blocks pay run approval until explained).
7. **Policy is data.** `work.GetWorkLogPolicy` returns the event types, causes, process-event types (with whether paste logging is on), retention and "never collected" list; M-11 and E-49 render their tables from it, so the published policy cannot drift from the schema (C9). A CI test compares the check-constraint lists with the policy constant.

```mermaid
sequenceDiagram
  participant WS as Workspace shell
  participant API as API events route
  participant WRK as WRK
  participant OB as Outbox
  WS->>API: opened, focus_gained mono 1000
  API->>WRK: append, counting starts
  loop every 60 s while focused
    WS->>API: heartbeat
    API->>WRK: last_heartbeat_at, lease_seen_at, reserved_until slide
  end
  WS-->>WS: no input for 10 min, last input at mono 9000
  WS->>API: held_idle cause idle, last input mono 9000
  API->>WRK: counted equals min of 8 s client delta and server span
  WRK-->>WS: meter held at 22 min
  WS-->>WS: practitioner returns, banner Add time
  WS->>API: focus_gained, then time_added 12 min refers to gap
  API->>WRK: check 12 min within server-measured gap
  WRK-->>WS: meter 34 min running
  WS->>API: submitted
  API->>WRK: close session inside SubmitBrief transaction
  WRK->>OB: work.work_session.closed totals
```

### 4.6 Submit, review outcome and rework loop

```mermaid
sequenceDiagram
  participant PR as Practitioner
  participant API as API submitBrief
  participant WRK as WRK
  participant OB as Outbox
  participant QUA as QUA
  participant PAY as PAY
  PR->>API: Submit, idempotency key, answers hash, attestation
  API->>WRK: SubmitBrief
  rect rgb(235, 240, 248)
  note over WRK: one transaction
  WRK->>WRK: idempotency key seen? return the existing submission
  WRK->>WRK: lock brief, status in_progress, actor owns it, lease or queued replay
  WRK->>WRK: hash of server draft equals answers hash else STALE_DRAFT_HASH
  WRK->>WRK: pinned plugin validateSubmission with pinned Standard clause IDs
  alt blocking issues
    WRK-->>API: 422 SUBMISSION_INVALID issues
    API-->>PR: stay on W-01, focus first incomplete question
  end
  WRK->>WRK: insert submission and payload, delete draft, close session, item counters
  WRK->>OB: work.brief.submitted and work.work_session.closed
  end
  API-->>PR: W-06 confirmation, time card and pending pay
  OB-->>QUA: work.brief.submitted
  OB-->>PAY: work.work_session.closed
  alt sampled for review
    QUA->>OB: quality.submission.sampled
    OB-->>WRK: brief in_review
    QUA->>OB: quality.review.rework_requested
    OB-->>WRK: brief rework_requested, Action needed via COM
    PR->>API: OpenBrief, rework round 1, new session seq 2
    PR->>API: ResubmitBrief revision 2
    WRK->>OB: work.brief.resubmitted and work.work_session.closed
  else auto accepted or approved
    QUA->>OB: quality.submission.accepted
    OB-->>WRK: brief accepted, terminal
  else not accepted
    QUA->>OB: quality.submission.not_accepted
    OB-->>WRK: MarkBriefNotAccepted, slot re-queued, time stays paid
  end
```

Steps:
1. The client computes `answers_sha256` over canonical JSON of its last-acknowledged draft; the server recomputes over `brief_draft_answers`. A mismatch (`409 WORK.STALE_DRAFT_HASH`) means an unsynced or conflicting edit exists; the shell flushes and retries, so **what the practitioner saw is exactly what is submitted**.
2. Validation uses the **pinned** plugin version (`briefs.brief_type_version_id`) and the pinned Standard version's clause IDs (from `labs.GetStandardVersion`, cached per version since versions are immutable). Advice-level issues are stored as codes in `validation_advice` (W-03 "40 words; the Standard suggests 30–80").
3. The submission row and payload are inserted through `work.insert_submission(...)` (security definer) which checks the payload hash, assigns `revision_no`, and appends `submitted` to the session before closing it with `close_reason = submitted`.
4. Item counters update; when `authorings_submitted = authorings_required` the item becomes `authored` and `work.item.authored` is emitted.
5. W-06 renders from `GetSubmissionConfirmation`: logged time vs estimate, over-estimate line "That's 6 min over the estimate. All 24 min are paid." (C1), held time added as its own line, pending pay from `pay.GetPayOverview` (Ledger figure), next brief preview from `GetEngagementQueue`.
6. Failure paths: server error → stays on W-01 with an assertive error and Retry; the same idempotency key makes the retry safe. Offline → §4.3 queued submit. Brief no longer `in_progress` (returned while offline) → §4.6.1.
7. Rework: `OpenBrief` on a `rework_requested` brief loads the latest submission's answers into a **new draft** (so rework is editable and autosaved), increments `rework_round`, and opens session `seq = rework_round + 1` (rework time paid, C1). Issue pins and the rework banner come from 16's `GetReviewDetail`. The rework cap and auto-escalation are 16's.
8. **Not accepted (`35` R-039).** On `quality.submission.not_accepted`, `MarkBriefNotAccepted` moves the brief to `not_accepted` and re-queues the item slot per required authorings; 17 applies `pay.submitted_time_payable_policy` (default `on_submission`: no money change, R-101) and 22 sends `quality.submission_not_accepted`.
9. **Referee time (`35` R-038).** The Referee's own review runs in a `review` work session opened by `OpenReviewSession` on 16's assignment events and closed on the deciding event; its `work.work_session.closed` (with `review_kind`) is what 17 accrues as `review_time`.

#### 4.6.1 Late offline submission (plausibility)

S-09: "If the brief's deadline passes while offline, the queued submission is still accepted with its local timestamp (server checks plausibility)." A queued submit whose brief is `returned` (reservation expired while offline) is accepted when all hold:
- `client_submitted_at` ≥ the brief's last server-observed activity and ≤ server receive time;
- `client_submitted_at` ≤ `returned_at + work.offline_submission_grace_minutes` **or** the last heartbeat before the gap was within the reservation window (the person was working when they lost connection);
- receive time − `client_submitted_at` ≤ `work.offline_submission_max_age_hours`;
- the server draft hash equals the submitted hash (the draft is kept for 7 days after return, §3.3).

Then the brief transitions `returned → submitted` (allowed only on this path, flagged `is_late_offline`), the session that was closed at return is not reopened (its time was already paid; offline time can be added through a correction), and if the item slot was meanwhile re-issued the extra submission is kept as a surplus authoring (`authorings_submitted` may exceed `authorings_required`; 16 decides whether to use it, §11 Q-7). Otherwise `412 WORK.OFFLINE_SUBMISSION_IMPLAUSIBLE` with the facts shown, and the answers remain downloadable.

### 4.7 Reservation expiry and warnings

```mermaid
sequenceDiagram
  participant JOB as JOB cron every minute
  participant WRK as WRK
  participant RT as Realtime
  participant OB as Outbox
  JOB->>WRK: work.warn_reservation_expiry
  WRK->>RT: broadcast reservation_warning for briefs expiring within 10 min
  JOB->>WRK: work.return_expired_reservations
  rect rgb(235, 240, 248)
  note over WRK: per brief transaction, FOR UPDATE SKIP LOCKED, batch of 100
  WRK->>WRK: status reserved or in_progress, reserved_until before now, not frozen
  WRK->>WRK: close session cause returned, free slot, draft expires in 7 days
  WRK->>OB: work.brief.returned and work.work_session.closed
  end
  OB-->>WRK: COM notifies went back to the queue, N min paid
```

- `reserved_until = last_activity_at + work.reservation_window_minutes` (120, D-48); qualification briefs use `work.qualification_reservation_days` (7, E-12 "Resume any time in the next 7 days"). Activity = an accepted draft save or a counting Work log event; a paused or held meter does not extend the window, matching "2 h idle" (W §0.11).
- "Keep holding" on the warning toast calls `ExtendReservation`, which sets `reserved_until = now() + work.reservation_extend_minutes` (W §0.13 WCAG 2.2.1: timing adjustable). There is no limit on extensions while the practitioner is present.
- Frozen reservations (project paused) never expire; on resume `reserved_until` is shifted by the paused duration.
- The returned-brief page on next visit: "This brief went back to the queue at 16:40. Your 6 min are paid. Your draft is kept for 7 days if it comes back to you." (W-01 reservation state).

### 4.8 Skip and report a problem (W-08)

```mermaid
sequenceDiagram
  participant PR as Practitioner
  participant WRK as WRK
  participant OB as Outbox
  participant OPS as OPS welfare
  participant DL as Delivery lead on A-07
  PR->>WRK: ReportProblem category harmful_content
  note over PR: content hidden on tile selection, before sending
  rect rgb(235, 240, 248)
  WRK->>WRK: insert problem report, handling hidden_and_held
  WRK->>WRK: brief set_aside, close session paid, start SLA-PROBLEM-ACK
  WRK->>OB: work.brief.reported and work.problem_report.submitted
  end
  WRK-->>PR: sent, counselling link and Take a break
  OB-->>OPS: welfare request opened, urgent
  OB-->>DL: alert on the route queue
  DL->>WRK: AcknowledgeProblemReport
  WRK->>OB: work.problem_report.acknowledged
  DL->>WRK: ResolveProblemReport voided with note
  WRK->>WRK: brief voided, item withdrawn if confirmed harmful outside opt-in
  WRK->>OB: work.problem_report.resolved and work.brief.voided
```

Category handling (W-08 table):

| Category | Route | Default brief handling | Brief transition | Notes |
|---|---|---|---|---|
| `broken_content`, `identical_or_empty` | `delivery_lead` | `set_aside` | `in_progress → set_aside` | Duplicate counter from other reports on the item ("3 other practitioners reported this") |
| `unclear_standard` | `standards_author` | practitioner chooses `keep_working` or `set_aside` | none or `set_aside` | Clause required; posts to the engagement Q&A thread (E-25, 13); feeds L-05 |
| `outside_field_or_conflict` | `delivery_lead` | `released` (one-tap) | `in_progress → returned` (cause `problem_resolved`) at once | Never scored; item never re-offered to this practitioner (unique index) |
| `harmful_content` | `welfare` + `delivery_lead` | `hidden_and_held` (one-tap "Send and step away") | `set_aside` | C14; 25 consumes; counselling link |
| `personal_data` | `security` + `delivery_lead` | `hidden_and_held` | `set_aside` | Item content access restricted until resolved |
| `technical` | `support` | `keep_working` or `set_aside` | none or `set_aside` | Diagnostic bundle: browser family, app release, error ref codes; **never** a screenshot unless the person attaches one (C9) |
| `accessibility` | `delivery_lead` + `support` | `set_aside` | `set_aside` | "I need a transcript" (W §0.13) |
| `other` | `delivery_lead` | practitioner chooses | either | Description ≥ 10 words |

`SkipBrief` writes a `skips` row and closes the session as paid; the sheet copy "Skipping is never scored. Your 6 min on this brief are paid." renders `logged_seconds_at_skip`. `something_broken` opens W-08 and links the report. Skips and reports never appear in any scoring input (16 excludes reported briefs from grading; 12 excludes them from qualification grading, E-12).

### 4.9 Time correction (E-31, W-06)

```mermaid
sequenceDiagram
  participant PR as Practitioner on E-31
  participant WRK as WRK
  participant STD as STD RecordDecision kernel
  participant OB as Outbox
  participant PAY as PAY
  participant DL as Delivery lead
  PR->>WRK: RequestTimeCorrection submission, requested 22 min, reason
  WRK->>WRK: before cycle cutoff, no pending correction
  alt delta within threshold or negative
    WRK->>WRK: status auto_accepted
    WRK->>OB: work.time_correction.decided auto_accepted
  else above threshold
    WRK->>WRK: status pending, review due date
    WRK->>OB: work.time_correction.requested
    DL->>WRK: DecideTimeCorrection accept or reject with reason
    WRK->>STD: RecordDecision TIME-CORR, practitioner snapshot
    WRK->>OB: work.time_correction.decided with DR id
  end
  OB-->>PAY: adjust pay line for the session
  alt after cutoff
    WRK-->>PR: EDIT_WINDOW_CLOSED, Query this line opens E-32
  end
```

- The window is the session's `pay_cycle_cutoff_at`, learned from `pay.pay_line.accrued` (§5.4). Before 17 has accrued the line (seconds after close) the cutoff is unknown and the edit is allowed.
- Threshold: `work.time_correction_review_threshold_bps` (5000 = +50%, W-06; D-48). Downward corrections are always auto-accepted (the practitioner's own statement).
- Rejection reasons are shown verbatim in the E-31 audit drawer with the DR reference; staff edits are never invisible (E-31).

### 4.10 Item import (upload, lab API, bucket)

```mermaid
sequenceDiagram
  participant LB as Lab user or API key
  participant API as API
  participant WRK as WRK
  participant PLT as PLT files
  participant JOB as JOB queue and workflow
  participant OB as Outbox
  LB->>API: upload JSONL or POST /api/v1/items, Idempotency-Key
  API->>PLT: RegisterUpload, scan
  API->>WRK: ImportItems engagement, config version, file or rows
  WRK->>WRK: item_import received, idempotency checked
  WRK->>JOB: enqueue work.process_item_import
  JOB->>WRK: chunk of 500 rows per transaction
  WRK->>WRK: plugin contentSchema of config validates each row
  WRK->>PLT: referenced media files exist, scanned clean, same tenant prefix
  WRK->>WRK: insert items queued, external_ref upsert-ignore
  JOB->>WRK: finalise counts, error report file
  WRK->>OB: work.item_import.completed
```

- Rows are validated with the plugin's `contentSchema(config)` (e.g. pairwise: exactly two artefacts of allowed kinds; audio artefact has `duration_ms`). Errors are recorded per row with JSON path and code, never echoing content.
- `external_ref` makes re-imports idempotent; a changed row with the same `external_ref` is rejected (`WORK.ITEM_CHANGED_AFTER_IMPORT`) rather than silently mutating content under work.
- Media referenced by path must sit under the tenant's prefix (`t/<lab_org_id>/…`); cross-tenant references are rejected (`00` §4).
- Free tier: chunked inserts keep transactions short; a Workflow instance handles files over `work.import_inline_max_rows` with durable steps and retries (`02` row 12).

### 4.11 Standard release takes effect (Rule Lock, X2)

```mermaid
sequenceDiagram
  participant LAB as LAB
  participant OB as Outbox
  participant WRK as WRK
  participant PR as Practitioner in W-01
  LAB->>OB: labs.standard_release.effective new version, engagements
  OB-->>WRK: handler
  WRK->>WRK: scheduled brief configs linked to the release become published
  WRK->>WRK: nothing changes on reserved or in_progress briefs, pins immutable
  PR->>WRK: ReserveNextBrief after effect
  WRK->>LAB: GetPinnedStandard returns new version
  WRK->>WRK: new brief pins new Standard and config versions
  PR->>WRK: open in-flight brief started before effect
  WRK-->>PR: chip says judged against v3.2, the version it started on
```

- In-flight briefs (and their rework rounds) keep the version they were reserved under; 16 reviews against `briefs.standard_version_id` (X2, L-05 grace rule).
- The Standards panel shows the grace strip from `labs.GetStandardDiff` ("v3.3 takes effect 21 Oct. 3 clauses change"); that is 13's data rendered in the workspace.
- A returned brief that is re-drawn after the effective time re-pins (it is new work, §3.3).

### 4.12 Paid qualification run (E-12)

```mermaid
sequenceDiagram
  participant VET as VET
  participant OB as Outbox
  participant WRK as WRK
  participant PR as Applicant
  VET->>OB: vetting.qualification_attempt.started
  OB-->>WRK: IssueQualificationBriefs
  WRK->>VET: GetQualificationRunSpec qualification
  VET-->>WRK: item pool, brief count, config version, rate snapshot, cap, estimate
  WRK->>WRK: pick unseen items, create N briefs purpose qualification, 7 day reservation
  WRK->>OB: work.brief.reserved for each
  PR->>WRK: GetQualificationRun attempt, intro, Brief 2 of 5
  PR->>WRK: work each brief in W-01 shell, autosave, Work log
  PR->>WRK: SubmitBrief per brief
  WRK->>OB: work.brief.submitted purpose qualification
  OB-->>VET: attempt progress, grading routed through QUA
```

- The attestation is shown on the intro screen, not sprung at submit (C16); the overrun rule comes from the rate snapshot ("we pay the actual time, up to 2× the estimate").
- The final "Submit qualification" is 12's `SubmitQualificationAttempt`; it requires every brief of the attempt to be `submitted`, `set_aside` or `voided` (`work.GetQualificationRun` provides the state).
- Qualification items live in a platform pool (`lab_org_id` null) unless client-provided (Q-3); `toExportRecord` is never invoked for `purpose = qualification` (C15, D-09 pending).
- The pool is authored by `work.AddQualificationItems` (§5.1), not by `ImportItems`: 12 owns the qualification and points at the pool through `qualification_versions.item_set_ref` ("15's item pool for this qualification", 12 §2.2) but names no command of its own, and 12 §1.2 puts "Qualification items, briefs, drafts, submissions, Work log" in 15. `ImportItems` is the lab's engagement-scoped, tenant-matched, API-key import (L-17, A-07) and a qualification item carries no tenant at all (C15), so it is the wrong door by design. The two halves of what §2.2 calls "what Ops sets for a qualification" are the configuration (`DraftBriefConfigVersion` / `PublishBriefConfigVersion` at `scope_type = qualification`) and the item set, authorised alike by staff `brief_configs:write` at platform scope. **Until this command existed no qualification pool could be created, so `IssueQualificationBriefs` always answered `POOL_EXHAUSTED` and E-12 and E-14 were unreachable.**

### 4.13 Outage credit (D-35)

```mermaid
sequenceDiagram
  participant PLT as PLT incidents
  participant OB as Outbox
  participant WRK as WRK
  participant STD as STD RecordDecision
  participant PAY as PAY
  PLT->>OB: platform.incident.updated resolved, components workspace or api, window
  OB-->>WRK: CreditOutageTime system
  WRK->>WRK: find gaps closed by heartbeat_timeout or offline that overlap the window
  WRK->>WRK: credit equals overlap minus time already added for that gap, capped
  WRK->>STD: RecordDecision TIME-CREDIT outage, actor system
  WRK->>WRK: append outage_credit events
  WRK->>OB: work.work_session.credited
  OB-->>PAY: AccrueOutageCredit, per 35 R-046
```

- Automatic, never on request (D-35 recommendation). Credit per gap is bounded by `work.outage_credit_max_minutes` and never double-pays time the practitioner already added.
- If D-35 is decided differently, the handler is disabled by flag `work.outage_auto_credit` and copy on S-09/S-10 switches through its copy gate.

### 4.14 Session expired mid-brief (S-10)

1. The access token expires or is revoked; the next save returns `401`. The shell keeps all edits in memory and IndexedDB and appends a local `focus_lost/session_expired` event.
2. The S-10 modal re-authenticates in place (10's flow). On success the shell re-claims the lease (same `tab_id`), flushes the outbox (§4.3) and sends `resumed`.
3. If re-auth is as a different account, the device key bound to the old session is deleted and local state is discarded after the confirm dialog (S-10). The server draft and Work log of the original account are unaffected.
4. Server side, the session's counting interval was already closed by heartbeat timeout; "Add time" covers the gap if the person kept working offline.

### 4.15 Upstream changes: restriction, placement end, step-away, project pause

| Event | Handler | Effect on reservations | Effect on in-flight briefs | Work log |
|---|---|---|---|---|
| `standing.restriction.imposed`, template `in_flight_policy = finish_and_pay` (default for scope `new_briefs`) | `ApplyRestrictionToWork` | Blocked on the scoped engagements (or all); the reservation check itself reads `standing.GetActiveRestrictions` synchronously (`35` R-096) | `reserved` (not yet opened) returned, cause `restriction`; `in_progress` may be finished and submitted, time paid | Unchanged |
| `standing.restriction.imposed`, template `in_flight_policy = return_and_pay` (scope `engagement` or `account`) | same | Blocked | `reserved` and `in_progress` returned, time paid, drafts retained 7 days (D-04 least restrictive; `35` R-110 resolves §11 Q-4) | Sessions closed `returned` |
| `standing.restriction.lifted` | `LiftRestrictionFromWork` | Restored | — | — |
| `staffing.placement.ended` | `EndPlacementWork` | Blocked | All unsubmitted briefs returned, cause `placement_ended`, time paid | Closed |
| `ops.protected.stepped_away` | `ReleaseProtectedBriefs` | Protected items skipped until opted in again | Reserved and in-progress Protected briefs returned, cause `stepped_away`, **no skip record, never scored** (C14) | Closed, paid |
| `ops.protected.cap_reached` | `MarkExposureCap` | Protected items skipped until `cap_reached_until` | In-flight brief may finish (cap is checked at reservation, X12) | — |
| `labs.project.paused` | `FreezeProjectWork` | Blocked, W-01 and W-07 "Engagement paused" with reason and expected resume | `reservation_frozen_at` set; open sessions get `focus_lost/project_paused` | Suspended |
| `labs.project.resumed` | `UnfreezeProjectWork` | Restored | `reserved_until += pause duration` | Shell may resume |
| `ops.protective_lock.applied` | `SuspendReservationsForLock` | Suspended (`work_eligibility.protective_lock_active`) | In-flight briefs keep their time and are paid (`35` R-043) | Sessions closed by the sign-out; time kept |
| `ops.protective_lock.released` | `ResumeReservationsAfterLock` | Restored | — | — |
| `staffing.placement.ending_notice_issued` | `SetEligibilityEnd` | Reservations allowed until `work_eligibility.ends_on` | — | — |
| `quality.referee.status_changed`, `ops.protected.settings_changed`, `profile.credential.expired` | `RecheckEligibility` | Re-evaluated against the engagement's requirements | In-flight briefs finish and are paid (`35` R-047) | — |
| `platform.maintenance_window.changed` | `ShiftDeadlinesForMaintenance` | Reservation expiries and due dates inside the window move past it (D-58, `35` R-047) | Same | — |
| `vetting.qualification.retired`, `vetting.qualification_attempt.expired`, `.withdrawn`, `vetting.application.withdrawn` | `VoidBrief` (qualification briefs) | — | Open qualification briefs voided, time paid (C1, `35` R-047) | Closed, paid |

Restriction templates carry `in_flight_policy` in (`finish_and_pay`, `return_and_pay`); time is always paid, and 18's scope catalogue never covers Help, Contact, Pay, Standing or Data routes (`35` R-110). All handlers are idempotent through `platform.consumer_receipts` and write `work_eligibility.source_event_id`.

### 4.16 Paid Standards training (E-21)

1. E-20 step 3 (14's page) links to E-21; the page calls `StartTrainingModule`, which creates `training_progress` and a session with `subject_type = training_module` (Work log meter "Paid · Work log: 12 min").
2. `SaveTrainingProgress` records lesson completion, knowledge-check answers (formative, "This check helps you, it isn't graded") and the resume point; it slides nothing (training has no reservation).
3. "Save and exit" pauses the meter; resume reopens the same session.
4. `CompleteTrainingModule` closes the session and emits `work.training.completed`; 14 ticks the onboarding step and 17 pays the module time (C1).

## 5. Commands, queries, events

Commands marked † are additions to the `03` §3.6 list (§11 Q-C5). Every command validates input with zod, runs in `db.withActor`, writes through `writer_work`, and appends outbox events in the same transaction. Error codes are `WORK.<REASON>`.

### 5.1 Commands

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `ImportItems` | lab PM, lab engineer, API key `items:write` (v1), delivery lead | engagementId, briefConfigVersionId, fileId or rows[], idempotencyKey | Config `published` for the engagement; project not `complete`; file scanned | `item_imports` `received`; job enqueued | `CONFIG_NOT_PUBLISHED`, `IMPORT_FILE_UNREADABLE`, `FORBIDDEN` | `uq_item_imports__idem` | L-04 (13), L-17, A-07 |
| `RetryItemImport` † | same | importId | Status `failed` | Back to `received` | `INVALID_TRANSITION` | Status guard | A-07 |
| `WithdrawItems` † | delivery lead, lab PM | itemIds[] or importId, reason | Items not `content_deleted` | Items `withdrawn`; active briefs voided (time paid); `work.item.withdrawn` (one per item); audit | `INVALID_TRANSITION` | Status guard | A-07, L-04 |
| `AddQualificationItems` † | staff `brief_configs:write` (platform scope, `app.staff_can(…, null)`) | qualificationId, briefConfigVersionId, rows[], idempotencyKey | Configuration `published`, `scope_type = qualification`, `scope_id` = the qualification, `lab_org_id` null (C15; a client-provided set is 12 Q-3 / D-09 and is refused until decided); each row valid against the plugin's `contentSchema(config)` | Items `queued` in the `qualification` pool with no tenant, project, engagement or import row; audit. The other door into `work.items`: `ImportItems` is the lab's engagement-scoped API import and stays so | `CONFIG_NOT_PUBLISHED` (unmet condition in `details`), `CONFIG_INVALID`, `FORBIDDEN` | `platform.idempotency_keys`; a row whose `content_sha256` is already in the pool counts as present | E-12, A-13 |
| `DraftBriefConfigVersion` † | staff `brief_configs:write`, lab `standards:write` | scope, briefTypeVersionId, config | Plugin `configSchema` passes | Draft row | `CONFIG_INVALID` | `lock_version` | L-05, A-09 |
| `PublishBriefConfigVersion` † | staff Standards Author + lab approver (same two as a Standard release, D-44) | configVersionId, changeClass, standardReleaseId? | §3.4 guards (C3) | `published` or `scheduled`; DR `CONFIG/publish` for judgment changes on open engagements; `work.brief_config.published` | `CONFIG_CHANGE_REQUIRES_RELEASE`, `CLAUSE_NOT_IN_STANDARD` | Status guard | L-05, A-09 |
| `ActivateBriefTypeVersion` / `DeprecateBriefTypeVersion` / `RetireBriefTypeVersion` † | staff `brief_types:configure` | versionId | §3.5 | Status change; audit | `RENDERER_UNRESOLVED`, `CONFIGS_STILL_PUBLISHED` | Status guard | A-09 |
| `ReserveNextBrief` | practitioner | engagementId, idempotencyKey | X12, placement active, not restricted, project not paused, rate and cap resolvable | Brief `reserved` with pins and snapshots; draft; item slot; `work.brief.reserved` | `NOT_ELIGIBLE`, `RESTRICTED`, `PROJECT_PAUSED`, `PROTECTED_OPT_IN_REQUIRED`, `PROTECTED_CAP_REACHED`, `RATE_UNRESOLVED` (no briefs is an `ok` empty result → W-07) | `platform.idempotency_keys`; existing active brief returned | E-23, W-06, W-07, E-15 |
| `IssueQualificationBriefs` † | system | attemptId | Attempt active; pool has unseen items | N briefs `reserved`; events | `POOL_EXHAUSTED` (12 alerted) | `(qualification_attempt_id, slot_no)` unique | E-12 |
| `IssueCalibrationBriefs` † | system (on `quality.calibration_round.issued`, `35` R-037) | calibrationRoundId, practitionerId | Placement started (training and calibration pools do not need `ready_at`) | Briefs `purpose = calibration` | `NOT_ELIGIBLE` | `(calibration_round_id, item_id, practitioner_id)` | E-20, E-22 |
| `IssueCeilingBriefs` † | system (on `quality.ceiling_sample.requested`) | sampleRequestId, practitionerIds[], itemIds[] | Practitioners eligible as `ceiling_rater` | Briefs with role `ceiling_rater`, `purpose = ceiling` (`35` R-047, R-070) | `NOT_ELIGIBLE` | `(sample_request_id, item_id, practitioner_id)` | (16 ceiling study) |
| `RefreshGoldCheckPool` † | system (on `quality.gold_set.published`, `quality.gold_item.retired`) | goldSetId | — | `gold_check` items added to or removed from engagement pools (`35` R-047) | — | `(gold_set_id, version)` | — |
| `OpenReviewSession` † | system (on `quality.review.started` → `review_kind = review`, `quality.challenge.assigned` → `challenge`, `quality.adjudication.assigned` → `adjudication`) | reviewKind, subjectId, refereePractitionerId, engagementId?, labOrgId? | Referee assigned in 16 | `work_sessions` row with `subject_type = review`, `review_kind`; Referee time is logged by the same Work log rules; qualification grading is a review of a qualification submission and uses this path (`35` R-038) | — | `(review_kind, subject_id)` unique (idempotent) | W-05, E-27 |
| `CloseReviewSession` † | system (on `quality.review.approved`, `.rework_requested`, `.escalated`, `quality.submission.not_accepted`, `quality.challenge.decided`, `quality.gold_item.adjudicated`) or idle rules | reviewKind, subjectId | Session open | Session closed `decided`; `work.work_session.closed` with `subject_type = review` and `review_kind` reaches 17, which accrues `review_time` (`35` R-038) | — | Status guard | W-05 |
| `MarkBriefNotAccepted` † | system (on `quality.submission.not_accepted`) | submissionId | Brief `in_review` or `submitted`, submission current | Brief → `not_accepted`; the item slot is re-queued per required authorings; time already logged stays paid under `pay.submitted_time_payable_policy = on_submission` (`35` R-039, R-101) | — | Status guard | W-06, E-31 |
| `ExtendReservation` † | practitioner | briefId | Status `reserved`/`in_progress`; not frozen | `reserved_until = now() + work.reservation_extend_minutes` | `RESERVATION_EXPIRED` | Natural | W-01 |
| `ClaimDraftLease` † | practitioner | briefId, tabId, force | Owns brief; status allows editing | Lease moved; old tab's counting interval ended (`lease_lost`); Realtime broadcast | `LEASE_HELD_ELSEWHERE` | Natural (same tab) | W-01–W-04, S-09 |
| `OpenBrief` | practitioner | briefId, tabId | Status `reserved`, `rework_requested` or `set_aside` (after `fixed_continue`); lease held | `in_progress`; session opened (`seq`); rework draft seeded from last submission; `work.brief.opened` | `RESERVATION_EXPIRED`, `INVALID_TRANSITION` | Re-open of `in_progress` is a no-op | W-01, E-12 |
| `SaveDraftAnswer` | practitioner | briefId, tabId, opId, questionKey, baseRev, value | Lease held; `in_progress`; partial answer schema | Answer rev+1; `draft_rev`+1; reservation slides | `DRAFT_CONFLICT`, `LEASE_LOST`, `ANSWER_INVALID`, `BRIEF_NOT_OPEN` | `last_client_op_id` per answer | W-01–W-04, E-12 |
| `SyncDraft` † | practitioner | briefId, tabId, ops[], events[] | As above per entry | Per-entry results | Per entry | Per entry | S-09 |
| `RecordWorkLogEvent` | practitioner (client), system | sessionId, tabId, events[] (type, cause, mono, client time) | Lead tab for counting events; type and cause in the published lists | `work_log_events` appended; session totals; no outbox event per event (volume) | `LEASE_LOST`, `EVENT_TYPE_UNKNOWN` | `(session_id, client_event_id)` | W-01–W-05, E-12, E-21 |
| `RecordHeartbeat` † | practitioner (client) | sessionId, tabId, mono | Lead tab, counting | `last_heartbeat_at`, lease and reservation slide (not stored as an event) | `LEASE_LOST` | Natural | W-01–W-05 |
| `PauseWorkLog` / `ResumeWorkLog` | practitioner | sessionId | Session open | `paused`/`resumed` events | `SESSION_CLOSED` | client_event_id | W-01, E-12, E-21 |
| `AddHeldTime` | practitioner | sessionId, seconds, note?, gapFrom | Session open; seconds ≤ unfilled gap | `time_added` event (+ note in companion) | `TIME_ADDED_EXCEEDS_GAP`, `NOTE_REQUIRED` | client_event_id | W-01, S-09, S-10 |
| `RecordProcessEvent` † | practitioner (client) | sessionId, type, questionKey?, charCount?, outcome? | Type allowed; `paste` only when flag on (D-06) | `work_process_events` row | `PROCESS_EVENT_DISABLED` | client_event_id | W-03, W-04 |
| `SkipBrief` | practitioner | briefId, reasonCode, note? | `in_progress` | `skips`; session closed paid; slot freed; `work.brief.skipped`, `work.work_session.closed` | `INVALID_TRANSITION` | Unique skip per brief | W-01 |
| `ReportProblem` | practitioner, Referee | briefId, category, anchor?, description?, clauseId?, attachmentFileId?, handling, idempotencyKey | Holds or reviews the brief; description rules per category | `problem_reports` `sent`; brief handling (§4.8); `SLA-PROBLEM-ACK` started; `work.problem_report.submitted`, `work.brief.reported` | `DESCRIPTION_REQUIRED`, `FORBIDDEN` | `problem_reports.idempotency_key` | W-08, W-05 |
| `AcknowledgeProblemReport` | delivery lead, Standards Author, welfare lead, support agent, security admin (by route) | reportId | Actor on route, scoped to tenant | `acknowledged`; clock stopped; event | `NOT_ON_ROUTE` | Status guard | A-07, A-23 (25), support queue |
| `ResolveProblemReport` | same | reportId, resolution, note | Note unless `no_action` duplicate | `resolved`; brief transition (§3.3); events | `INVALID_TRANSITION` | Status guard | A-07 |
| `SubmitBrief` | practitioner (or offline replay) | briefId, idempotencyKey, answersSha256, attestation?, clientSubmittedAt? | §4.6 guards; plausibility (§4.6.1) | Submission + payload; draft deleted; session closed; item counters; `work.brief.submitted`, `work.work_session.closed`, maybe `work.item.authored` | `SUBMISSION_INVALID`, `STALE_DRAFT_HASH`, `ATTESTATION_REQUIRED`, `OFFLINE_SUBMISSION_IMPLAUSIBLE`, `LEASE_LOST` | `uq_submissions__idem` | W-01–W-04, W-06, E-12 |
| `ResubmitBrief` | practitioner | as SubmitBrief | `in_progress` with `rework_round > 0` | Revision n+1; `work.brief.resubmitted` | as above | as above | W-01 rework |
| `RequestTimeCorrection` | practitioner | submissionId, requestedSeconds, reason | Before cutoff; no pending; owns submission | `auto_accepted` or `pending`; events | `EDIT_WINDOW_CLOSED`, `CORRECTION_PENDING` | `uq_time_corrections__one_pending` | E-31, W-06 |
| `WithdrawTimeCorrection` † | practitioner | correctionId | `pending` | `withdrawn` | `INVALID_TRANSITION` | Status guard | E-31 |
| `DecideTimeCorrection` | delivery lead (staff `time_corrections:decide`, tenant-scoped) | correctionId, outcome, reason | Decider ≠ subject; `pending` | **DR** `TIME-CORR/accept` or `TIME-CORR/reject`; `work.time_correction.decided` | `CONFLICT_OF_INTEREST`, `REASON_REQUIRED` | Status guard | A-07 queue (13 page), E-31 |
| `ReturnExpiredReservation` | system | — (batch) | `reserved_until < now()`; not frozen | `returned`; session closed; events | — | Status guard | — |
| `ReturnBrief` † | system (handlers in §4.15) | briefId, cause | Status `reserved`/`in_progress`/`set_aside` | `returned`; session closed; events | — | Status guard | — |
| `VoidBrief` | delivery lead; system (from `WithdrawItems`, `ResolveProblemReport`) | briefId, voidCause | Status not terminal | `voided`; session closed paid; `work.brief.voided` | `INVALID_TRANSITION` | Status guard | A-07 |
| `StartTrainingModule` | practitioner | trainingModuleId | Placement or onboarding active; module published (13) | `training_progress`; session | `MODULE_NOT_AVAILABLE` | `uq_training_progress__module` | E-21 |
| `SaveTrainingProgress` † | practitioner | progressId, lessonKey, kcAnswers?, resumePoint | `in_progress` | Progress updated | — | `lock_version` | E-21 |
| `CompleteTrainingModule` | practitioner | progressId | All required lessons done | `completed`; session closed; `work.training.completed` | `LESSONS_INCOMPLETE` | Status guard | E-21 |
| `CreditOutageTime` | system | incidentId, window | Flag `work.outage_auto_credit` on | `outage_credit` events; **DR** `TIME-CREDIT/outage` (system actor, favourable); `work.work_session.credited` | — | `(session_id, incident_ref)` unique on events | S-09, S-10, S-12 |
| `ApplyRestrictionToWork` / `LiftRestrictionFromWork` / `EndPlacementWork` / `ReleaseProtectedBriefs` / `MarkExposureCap` / `FreezeProjectWork` / `UnfreezeProjectWork` / `SuspendReservationsForLock` / `ResumeReservationsAfterLock` / `SetEligibilityEnd` / `RecheckEligibility` / `ShiftDeadlinesForMaintenance` † | system (event handlers) | event payload | — | §4.15 (`35` R-043, R-047) | — | `platform.consumer_receipts` | — |
| `SyncBriefTypeRegistry` † | system (`platform.release_preflight` validates, `platform.release_sync` applies; `35` R-143) | plugin manifests | Hash unchanged for existing versions | `brief_type_versions` rows | `PLUGIN_HASH_CHANGED` (fails preflight, before the traffic switch) | Natural | — |

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `GetBriefWorkspace` | practitioner | Brief facts (ref, type label, purpose chips, estimate range, rate snapshot as Ledger figure input, reservation), pinned config, item content with signed URLs (blurred flag for Protected), draft answers + revs, session meter state, rework issues link, disclosure band inputs (Protected, qualification; proctoring from 13) | Owner only (RLS owner + `has_active_brief_on`) | W-01–W-04, E-12 |
| `GetSubmissionConfirmation` | practitioner | Logged vs estimate, over-estimate seconds, added and credited lines, correction state, next brief preview, purpose-specific next steps | Owner | W-06 |
| `GetEngagementQueue` | practitioner | Per brief type: ready count (as-of), estimate range, rate basis; in-progress and returned-for-rework briefs | Active placement on the engagement | E-23, W-06, E-15 |
| `GetEmptyState` | practitioner | Reason category (empty, all reserved, paused, not eligible, protected cap) for W-07; forecast and outlook come from 14 `GetPanelOutlook` | Owner | W-07, W-06, E-23 |
| `GetWorkLog` | practitioner | Rows per session (date, brief ref, engagement, estimate range, logged, pauses count and total, added, credited, paid-time placeholder from 17, status, correction state, audit trail), summary figures | Owner | E-31, E-29, E-30, E-23 |
| `GetWorkLogPolicy` | anyone (public) | Event types, causes, process-event types and their on/off state (paste logging off, D-06), the pause-capture method M-11 states (`35` R-164), retention, "never collected" list | Public | M-11, E-49, W-01 tooltip |
| `GetQualificationRun` † | practitioner | Attempt briefs with states, total logged, pay preview inputs | Owner | E-12 |
| `GetTrainingProgress` † | practitioner | Lessons, resume point, logged time | Owner | E-21, E-20 |
| `GetItemContent` | 16 (review, L-13), 21 (delivery) | Content manifest with signed URLs | RLS: tenant `content:read`, assigned Referee via `has_active_brief_on`, staff `content:read` scoped | W-05, L-13, L-16 |
| `ListComparableVerdicts` † | 16 | Per item: submission ID, pseudonymous author key, `toComparable` tuples, measures | System or staff `quality:read`; no practitioner IDs to labs | L-11, L-12 (via 16) |
| `GetVerdictExport` † | 21 | `toExportRecord` rows per finalised item verdict; never qualification purpose | System | L-15, L-16 |
| `GetSubmissionForReview` † (`35` R-070, MVP) | 16 | Submission answers, anchors, pinned versions, randomised order seed | Assigned Referee or second Referee | W-05, E-27 |
| `ListProblemReports` | staff by route; practitioner (own) | Reports with status, SLA clock, duplicates count; lab: categories and counts per item (raw text only with consent, D-19) | Route scope; owner; lab aggregate view | A-07, E-23 notices, E-55, L-13, L-14 |
| `ListPendingTimeCorrections` † | delivery lead | Pending corrections with due dates | Staff tenant-scoped | A-07 |
| `ListPractitionersWithWorkInWindow` *(new, integration round 2)* | 22 (`recipient_query` of `platform.maintenance_scheduled`, `22` Q-COM-12) | Practitioner IDs holding a reservation whose `reserved_until`, or an open brief or training module whose due date, falls inside `[startsAt, endsAt)`, with the earliest affected instant per practitioner; input `startsAt`, `endsAt` from `platform.maintenance_window.changed` | `app_system` only; IDs only, no brief content | — (S-08 notice) |
| `GetItemImport` *(new, integration round 2)* | lab members with `items:write` on the project; staff `work:read`; 22 (facts for `lab.item_import_result`) | Import status, accepted and rejected counts, failure code, first rejection reasons (row numbers and codes, no item content) | Tenant; project scope | L-04, A-07 |
| `GetProcessEvidence` † | 16 investigations, 25 | Content-free process events for a submission | Staff `authenticity:read`; logged to audit | A-15 |
| `GetWorkLogTotalsForCycle` † | 17 | Session totals by practitioner for a cycle window | System | A-16, A-17 (17) |
| `GetWorkLogReconciliation` † | 17, ops | Mismatches from the nightly reconcile | Staff `work:read` | A-17 |
| `GetEstimateAccuracy` † | 13 (A-07 tile), 20 | Actual ÷ estimate upper bound per brief type and config version (aggregates, n ≥ 5) | Staff; lab aggregate only | A-07, L-04 |
| `GetBriefTypeCatalogue` † | 13 (L-02 card picker), staff | Types, labels, phases, capabilities, preview fixtures | Authenticated | L-02, A-09 |
| `ListCompletedTraining` † | 19 (Record), 14 | Completed training modules per practitioner with Standard version and dates (`35` R-070) | System | E-38 (via 19), E-20 |
| `GetWeeklyHoursByField` † | 14 (forecast α and h_med) | Worked weekly seconds per field and ISO week, trailing window; aggregates, no per-person rows to callers other than 14's capacity job (`35` R-070) | System | A-05 (via 14) |
| `GetEngagementTimeStats` † | 16, 19 | Per engagement: median and range of session seconds by brief type, rework share (aggregates, n ≥ 5) (`35` R-070) | System | E-38 (via 19), L-11 (via 16) |
| `CountTrainingInProgress` † | 13 (`RetireTrainingModule` guard) | Count of `training_progress` rows `in_progress` for a module (`35` R-070) | System | A-09 (via 13) |
| `ExportPractitionerData` † | 10 (exporter registry) | Read-only `34` §9.4 parts for one practitioner: briefs, submissions (answers), Work log sessions and events, notes, time corrections, skips, problem reports, training progress (`35` R-125) | `app_system`; actor-scoped to the requesting practitioner | E-49 (via 10) |

### 5.3 Events published

All events follow `00` §9.1; `subject_practitioner_id` is set whenever a practitioner is affected; `pii = pseudonymous`.

**Consumers column (`35` R-032, R-033, R-035).** Informational, regenerated from the consumers' §5.4 tables (a consumer's handler list is normative). 20 never subscribes and appears as "(20) reporting view `rv_…`" (§2.2 Reporting views, `34` §6.3). Links no consumer handles are struck: 13 for item, problem-report and import events (13 bills hours from `work.work_session.closed` and `work.time_correction.decided` only, `35` R-094), 17 for `work.brief.resubmitted` (`35` R-046), 14 for skips, 21 for withdrawn items, 24 for technical problem reports. Practitioner and lab notices that 22 was listed for (import completed or failed, brief returned or voided, time correction requested or decided, problem report sent, acknowledged and resolved) now have types in 22's catalogue and the column names each (`22` §2.2, integration round 2; §11 Q-C8 resolved).

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `work.item_import.completed` | 1 | Import finished | import_id, project_id, engagement_id, accepted_count, rejected_count | 22 (`lab.item_import_result`, v1; integration round 2) (13 struck, see note) |
| `work.item_import.failed` † | 1 | Import failed | import_id, failure_code | 22 (`lab.item_import_result`, v1); ops alert from the job |
| `work.item.withdrawn` † | 1 | Item withdrawn (one event per item, so the `item` aggregate orders it) | item_id, engagement_id (null for platform-owned qualification or calibration work, which has no engagement), reason_code | — (16, 21, 13 struck: none has a handler) |
| `work.item.authored` | 1 | Required authorings submitted | item_id, engagement_id (null for platform-owned qualification or calibration work, which has no engagement), submission_ids[] | 16 (aggregate, finalise). 13 struck (`35` R-094) |
| `work.brief_config.published` † | 1 | Config published or scheduled→published | config_version_id, scope, brief_type, change_class, standard_release_id (null when the config was published without a standard release) | — (13, 22 struck) |
| `work.brief.reserved` | 1 | Brief reserved | brief_id, item_id, purpose, engagement_id (null for platform-owned qualification or calibration work, which has no engagement), qualification_attempt_id?, calibration_round_id?, standard_version_id, reserved_until | (20) reporting view `work.rv_brief_reservations`; 12 struck |
| `work.brief.opened` | 1 | First open or rework open | brief_id, session_id, rework_round | — (analytics; 12 struck) |
| `work.brief.submitted` | 1 | Initial submission | brief_id, submission_id, revision_no, item_id, engagement_id (null for platform-owned qualification or calibration work, which has no engagement), brief_type_code, purpose, pay_subject (the 17 pay subject the unit prices under; null when the purpose is not priced), qualification_attempt_id?, calibration_round_id?, standard_version_id, submitted_at, client_submitted_at (null when the submission was made online rather than queued offline), is_offline_queued, is_late_offline | 16 (sample or auto-accept), 12 (qualification), 17 (pending line D-26). 13 struck: hours are billed from `work.work_session.closed` (`35` R-094) |
| `work.brief.resubmitted` | 1 | Rework submission | brief_id, submission_id, revision_no, item_id, engagement_id (null for platform-owned qualification or calibration work, which has no engagement), brief_type_code, purpose, pay_subject (the 17 pay subject the unit prices under; null when the purpose is not priced), qualification_attempt_id?, calibration_round_id?, standard_version_id, submitted_at, client_submitted_at (null when the submission was made online rather than queued offline), is_offline_queued, is_late_offline (as `work.brief.submitted`), rework_round, supersedes_submission_id (null when this revision supersedes no earlier submission), rework_review_id (null when the rework was not requested by a review) | 16, 22 (resolves `quality.rework_requested`, `35` R-045). 17 struck: rework time arrives as `work.work_session.closed` (`35` R-046) |
| `work.brief.skipped` | 1 | Skip | brief_id, item_id, reason_code | — (analytics; 14 struck) |
| `work.brief.returned` | 1 | Returned to queue | brief_id, cause, session_id (null when the brief was returned before it was ever opened, so no session exists) | 12 (if qualification); 22 (`work.brief_returned`, v1) |
| `work.brief.voided` | 1 | Voided | brief_id, cause, problem_report_id? | 17 (time paid), 16 (exclude), 12; 22 (`work.brief_returned`, v1) |
| `work.brief.reported` | 1 | Problem report set the brief aside | brief_id, problem_report_id, category | 12 (exclude from grading); 16 struck |
| `work.work_session.closed` | 1 | Session closed on any terminal path | `35` R-051 contract: work_session_id, subject_type, subject_id, review_kind (reviews only), engagement_id (null for a review session opened without one), lab_org_id (null for platform-owned sets), focused_seconds (`logged_seconds + added_seconds`), credited_seconds (`outage_credit_seconds`), is_rework (`seq > 1` on a brief), closed_at; plus placement_id (null for a review session), protected_category, close_reason, pay_subject (the 17 pay subject the time prices under; null when the work is not priced), paused_seconds, held_seconds, estimate_min_seconds (null when the session has no estimate — review and training sessions), estimate_max_seconds (null when the session has no estimate), cap_seconds (null when the session has no overrun cap), purpose (brief sessions only), rate{amount_minor, currency, unit} (the snapshot, priced sessions only); facts only, no PII — the practitioner is the envelope's `subject_practitioner_id` | 17 (`AccrueWorkTime`; `review_time` for `subject_type = review`, `35` R-038), 16, 25 (exposure counter), 13 (billable hours, `35` R-094); (20) reporting view `work.rv_work_sessions` |
| `work.work_session.credited` † | 1 | Outage credit on a closed session | session_id, seconds, incident_ref, decision_record_id | 17 (`AccrueOutageCredit`, `35` R-046) |
| `work.time_correction.requested` | 1 | Pending correction | correction_id, session_id, delta_seconds, review_due_at | 22 (`staff.time_correction_review` to the delivery lead); A-07 queue reads `ListPendingTimeCorrections` |
| `work.time_correction.decided` | 1 | Auto or human decision | correction_id, session_id, submission_id, outcome, delta_seconds (signed — a negative value is the practitioner lowering their own time, C5, per the `time_corrections` column table), decision_record_id? | 17 (adjust line), 25, 13 (correcting usage row, `35` R-094); 22 (`work.time_correction_decided`; resolves `staff.time_correction_review`) |
| `work.problem_report.submitted` | 1 | Report sent | report_id, brief_id, item_id, category, route, brief_handling, is_protected | 16 (exclude from grading), 25 (`harmful_content`, `personal_data`); 22 (`work.problem_report_update`, W-08 acknowledgement); 24, 13 struck, see note |
| `work.problem_report.acknowledged` | 1 | Acknowledged | report_id, acknowledged_by_role | 22 (`work.problem_report_update`) |
| `work.problem_report.resolved` | 1 | Resolved | report_id, resolution | 22 (`work.problem_report_update`) (13 struck, see note) |
| `work.training.completed` | 1 | Module completed | progress_id, training_module_id, standard_version_id, engagement_id (null for platform-owned qualification or calibration work, which has no engagement), placement_id (null when the training is not tied to a placement), session_id | 14 (onboarding), 17 (pay), 16 (starts the onboarding calibration round, `35` R-099), 22 (resolves `labs.training_required`) |

### 5.4 Events consumed

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `staffing.placement.started` | 14 | `UpsertEligibilityFromPlacement` | `work_eligibility` active with locked rate; training and calibration pools open | Retry with backoff; dead-letter alert; reservations fail closed while missing |
| `staffing.placement.ready` † | 14 | `MarkEligibilityReady` | `work_eligibility.ready_at` set; production pools open (`35` R-040) | as above |
| `staffing.placement.ending_notice_issued` † | 14 | `SetEligibilityEnd` | `work_eligibility.ends_on` (`35` R-047) | as above |
| `staffing.placement.rate_raised` | 14 | same | Locked rate up (new briefs only; in-flight snapshots are a floor, 17 pays the higher, X1) | as above |
| `staffing.placement.ended` | 14 | `EndPlacementWork` | §4.15 | as above |
| `standing.restriction.imposed` / `standing.restriction.lifted` | 18 | `ApplyRestrictionToWork` / `LiftRestrictionFromWork` | §4.15: in-flight handling per the template's `in_flight_policy` (`35` R-110); projection columns for the UI banner only, since `ReserveNextBrief` reads `standing.GetActiveRestrictions` synchronously (`35` R-096) | as above |
| `ops.protected.opted_in` † | 25 | `MarkProtectedOptIn` | Projection | as above |
| `ops.protective_lock.applied` / `ops.protective_lock.released` † | 25 | `SuspendReservationsForLock` / `ResumeReservationsAfterLock` | §4.15; in-flight briefs keep their time, paid (`35` R-043) | as above |
| `ops.protected.settings_changed`, `quality.referee.status_changed`, `profile.credential.expired` † | 25, 16, 11 | `RecheckEligibility` | §4.15; in-flight briefs finish and are paid (`35` R-047) | as above |
| `ops.protected.cap_reached` / `ops.protected.stepped_away` | 25 | `MarkExposureCap` / `ReleaseProtectedBriefs` | §4.15 | as above |
| `labs.project.paused` / `labs.project.resumed` | 13 | `FreezeProjectWork` / `UnfreezeProjectWork` | §4.15 | as above |
| `labs.standard_release.effective` | 13 | `ActivateScheduledConfigs` | §4.11 | as above |
| `labs.standard_release.withdrawn` † | 13 | `UnscheduleConfigs` | `scheduled → draft` | as above |
| `labs.engagement.closed` | 13 | `CloseEngagementQueue` † | Remaining `queued` items stay; no new reservations; configs retirable | as above |
| `vetting.qualification_attempt.started` | 12 | `IssueQualificationBriefs` | §4.12 | 12 alerted on `POOL_EXHAUSTED` |
| `quality.calibration_round.issued` † | 16 | `IssueCalibrationBriefs` | Calibration briefs (producer's name; replaces the earlier `quality.calibration_round.started`, `35` R-037) | as above |
| `quality.ceiling_sample.requested` † | 16 | `IssueCeilingBriefs` | Briefs with role `ceiling_rater`, purpose `ceiling` (`35` R-047) | as above |
| `quality.gold_set.published`, `quality.gold_item.retired` † | 16 | `RefreshGoldCheckPool` | `gold_check` pool refreshed (`35` R-047) | as above |
| `quality.review.started` (`review_kind = review`), `quality.challenge.assigned` (`challenge`), `quality.adjudication.assigned` (`adjudication`) † | 16 | `OpenReviewSession` | Referee work session opened, idempotent per (`review_kind`, `subject_id`) (`35` R-038) | as above; dead-letter alert (Referee time must be paid, C1) |
| `quality.review.approved`, `quality.review.escalated`, `quality.challenge.decided`, `quality.gold_item.adjudicated` † | 16 | `CloseReviewSession` | Session closed `decided`; `work.work_session.closed` reaches 17 (`35` R-038) | as above |
| `quality.submission.not_accepted` † | 16 | `MarkBriefNotAccepted`; `CloseReviewSession` | Brief → `not_accepted`; item slot re-queued; review session closed (`35` R-039) | Ignored if submission not current |
| `quality.submission.sampled` † | 16 | `MarkBriefInReview` | `submitted → in_review` | Out-of-order safe: ignored if brief already `accepted` or `rework_requested` |
| `quality.submission.accepted` | 16 | `MarkBriefAccepted` | → `accepted` | Ignored if submission not current |
| `quality.review.rework_requested` | 16 | `MarkBriefRework`; `CloseReviewSession` | → `rework_requested`; the Referee's review session closes (`35` R-038) | as above |
| `quality.challenge.submitted` † / `quality.challenge.decided` | 16 | `UpdateChallengeState` | `challenge_state` | as above |
| `quality.item.finalised` | 16 | `MarkItemFinalised` | Item → `finalised` | as above |
| `pay.pay_line.accrued` † | 17 | `RecordCycleCutoff` | `work_sessions.pay_cycle_cutoff_at` for source `work_session` | Missing cutoff only widens the correction window until 17 closes the cycle (17 rejects post-cutoff adjustments as pay queries) |
| `platform.incident.updated` † | 26 | `CreditOutageTime` | §4.13 | Idempotent per (session, incident) |
| `platform.maintenance_window.changed` † | 26 | `ShiftDeadlinesForMaintenance` | Reservation expiries and due dates inside the window move past it (D-58, `35` R-047) | as above |
| `platform.file.scanned` † | 26 | `UpdateItemImportFileStatus` | Item-import file status; items queue only when clean (`35` R-047) | as above |
| `vetting.qualification.retired`, `vetting.qualification_attempt.expired`, `vetting.qualification_attempt.withdrawn`, `vetting.application.withdrawn` † | 12 | `VoidBrief` (open qualification briefs) | Voided, time paid (C1, `35` R-047). 15 does not consume `vetting.qualification.published` | as above |
| `platform.retention.executed` † | 26 | `MarkContentDeleted` | Items `content_deleted`; payload deletion receipts linked | as above |
| `iam.account_deletion.completed` † | 10 | `EraseWorkPersonalData` | Delete drafts, `work_log_notes`, `time_corrections.reason` text, problem-report descriptions (replaced by "erased"); ledgers keep pseudonymous IDs (`00` §8.3) | as above |

## 6. Permissions and RLS policies

**Permissions introduced** (`00` §5.5 format): `items:write` (lab role and API scope, already in L-17), `items:read` (metadata, no content), `work:read`, `work:write` (staff: withdraw, void, resolve), `work_log:read` (staff, per-person time; never granted to lab roles, D-07), `time_corrections:decide`, `problem_reports:read`, `problem_reports:write`, `brief_configs:write`, `brief_types:configure`. Used from other modules: `content:read` (tenant content: lab content roles per 10 §2.2, and staff `delivery_lead` and `qa_lead` through client-scoped grants; it is the code `GetItemContent` and the items, submissions and payloads staff policies check, and it never opens 23's own records, which use `content_records:read`), `standards:write` (13), `authenticity:read` (16), `quality:read` (16).

### 6.1 Role × action matrix

Cells: `✓` allowed · `own` own rows · `scoped` within grant client/field scope · `agg` aggregates only (n ≥ 5) · `2p` second approver · `—` not allowed.

| Action | practitioner | referee | standards_author | lab_project_manager | lab_researcher | lab_engineer / API key | delivery_lead | qa_lead | welfare_lead | support_agent | system |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ImportItems`, `RetryItemImport` | — | — | — | ✓ | — | ✓ | scoped | — | — | — | — |
| `WithdrawItems` | — | — | — | ✓ | — | — | scoped | — | — | — | ✓ |
| `DraftBriefConfigVersion` | — | — | ✓ (staff grant) | — | ✓ (`standards:write`) | — | scoped | — | — | — | — |
| `PublishBriefConfigVersion` (judgment change) | — | — | 2p with lab approver | — | 2p with Standards Author | — | — | — | — | — | — |
| Brief type version lifecycle | — | — | — | — | — | — | — | ✓ (`brief_types:configure`) | — | — | ✓ (registry sync) |
| `ReserveNextBrief`, `OpenBrief`, `ExtendReservation`, `ClaimDraftLease` | own | own | own | — | — | — | — | — | — | — | — |
| `SaveDraftAnswer`, `SyncDraft`, `SubmitBrief`, `ResubmitBrief`, `SkipBrief` | own | own | own | — | — | — | — | — | — | — | replay only |
| `RecordWorkLogEvent`, `RecordHeartbeat`, `Pause`/`Resume`, `AddHeldTime` | own | own (review sessions) | own | — | — | — | — | — | — | — | ✓ (system causes) |
| `RecordProcessEvent` | own | — | own | — | — | — | — | — | — | — | — |
| `ReportProblem` | own | own (reviewing) | own | — | — | — | — | — | — | — | — |
| `Acknowledge`/`ResolveProblemReport` | — | — | ✓ (route `standards_author`, own engagements) | — | — | — | scoped | — | ✓ (route `welfare`) | ✓ (route `support`) | — |
| `VoidBrief` | — | — | — | — | — | — | scoped | — | — | — | ✓ |
| `RequestTimeCorrection`, `WithdrawTimeCorrection` | own | own | own | — | — | — | — | — | — | — | — |
| `DecideTimeCorrection` | — | — | — | — | — | — | scoped (not own) | — | — | — | — (auto only) |
| `CreditOutageTime`, upstream handlers, `ReturnExpiredReservation` | — | — | — | — | — | — | — | — | — | — | ✓ |
| Training commands | own | own | own | — | — | — | — | — | — | — | — |
| `GetBriefWorkspace`, `GetSubmissionConfirmation`, `GetWorkLog`, `GetQualificationRun` | own | own | own | — | — | — | scoped (support view, `work_log:read`) | — | — | scoped (read, masked) | — |
| `GetEngagementQueue`, `GetEmptyState` | own (placed) | own | own | — | — | — | scoped | — | — | — | — |
| `GetItemContent` | own (active brief) | assigned review | own | ✓ (`content:read`) | ✓ (`content:read`) | ✓ (`content:read` scope) | scoped | scoped | scoped (reported harmful only) | — | ✓ |
| `ListComparableVerdicts`, `GetSubmissionForReview` | — | assigned | — | agg (pseudonymous, via 16) | agg (via 16) | — | scoped | scoped | — | — | ✓ |
| `ListProblemReports` | own | own | own engagements | agg | agg (+ raw text with consent, D-19) | — | scoped | scoped | scoped (route) | scoped (route) | ✓ |
| `GetProcessEvidence` | own (E-49 export) | — | — | — | — | — | — | scoped (`authenticity:read`) | — | — | ✓ |
| `GetEstimateAccuracy` | — | — | ✓ (own engagements) | agg | agg | — | scoped | scoped | — | — | ✓ |
| `GetWorkLogPolicy` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (also `anon`) |

Notes: Standards Authors and Referees are practitioner levels (`00` §5.5) acting on the practitioner host; a Referee may also take briefs on the same engagement but never reviews their own (D-55, enforced by 16). No lab role can read per-person time, practitioner IDs or Work log rows (X10, D-07, C20). An auditor export of per-pseudonym hours (D-07 recommendation) is a v1 query owned here, behind a Legal sign-off flag, logged to L-19.

### 6.2 RLS policies

All tables: `enable` and `force row level security`. Writers: `writer_work` gets `insert`/`update` on mutable tables, `insert` only on append-only tables. `app_system` gets `select` on all `work` tables. `app_retention` gets `delete` on `submission_payloads`, `brief_drafts`, `brief_draft_answers`, `work_log_notes`, and `update (content_manifest, status, content_deleted_at)` on `items`.

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| brief_types, brief_type_versions | `brief_types__select__authenticated` | select | authenticated | `true` (catalogue; no tenant data) |
| brief_config_versions | `bcv__select__tenant` | select | authenticated | `lab_org_id is not null and (select app.has_lab_permission(lab_org_id, 'projects:read'))` |
| | `bcv__select__practitioner` | select | authenticated | `exists (select 1 from work.briefs b where b.brief_config_version_id = id and b.practitioner_id = (select app.practitioner_id()))` |
| | `bcv__select__staff` | select | authenticated | `(select app.staff_can('work:read', lab_org_id))` |
| item_imports | `item_imports__select__tenant` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'items:write'))` or `projects:read` |
| | `item_imports__select__staff` | select | authenticated | `(select app.staff_can('work:read', lab_org_id))` |
| items | `items__select__tenant_content` | select | authenticated | `lab_org_id is not null and (select app.has_lab_permission(lab_org_id, 'content:read'))` |
| | `items__select__assigned` | select | authenticated | `(select app.has_active_brief_on(id))` |
| | `items__select__staff` | select | authenticated | `(select app.staff_can('content:read', lab_org_id))` (null tenant: `app.staff_can('content:read')`) |
| briefs | `briefs__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| | `briefs__select__staff` | select | authenticated | `(select app.staff_can('work:read', lab_org_id))` |
| | (no lab policy) | — | — | Labs read only through `work.lab_brief_status_v` (below) |
| brief_drafts, brief_draft_answers | `brief_drafts__select__owner`, `bda__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` (answers via join to draft) |
| | (no staff policy) | — | — | Drafts are the practitioner's working notes; support sees "draft exists" only through a query that returns counts |
| submissions | `submissions__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| | `submissions__select__referee` | select | authenticated | `(select app.can_review_submission(id))` (assigned Referee or second Referee; replaces `quality.referee_review_access`, `35` R-086) |
| | `submissions__select__staff` | select | authenticated | `(select app.staff_can('content:read', lab_org_id))` |
| | `submissions__append_only` | — | — | Trigger `platform.forbid_mutation()`; no update/delete policy |
| submission_payloads | same three as submissions | select | authenticated | Lab access only via `work.lab_submission_v` |
| | `submission_payloads__delete__retention` | delete | app_retention | `true` |
| work_sessions | `work_sessions__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| | `work_sessions__select__staff` | select | authenticated | `(select app.staff_can('work_log:read', lab_org_id))` |
| work_log_events, work_log_notes | `wle__select__owner`, `wln__select__owner` | select | authenticated | owner |
| | `wle__select__staff` | select | authenticated | `(select app.staff_can('work_log:read', lab_org_id))` |
| | `wle__insert__writer` | insert | writer_work | `true` (only via `work.append_work_log_event`) |
| work_process_events | `wpe__select__owner` | select | authenticated | owner |
| | `wpe__select__staff` | select | authenticated | `(select app.staff_can('authenticity:read', lab_org_id))` |
| time_corrections | `tcr__select__owner` | select | authenticated | owner |
| | `tcr__select__staff` | select | authenticated | `(select app.staff_can('time_corrections:decide', lab_org_id)) or (select app.staff_can('work_log:read', lab_org_id))` |
| skips | `skips__select__owner`, `skips__select__staff` | select | authenticated | owner; `app.staff_can('work:read', lab_org_id)` |
| problem_reports | `prb__select__owner` | select | authenticated | `reporter_practitioner_id = (select app.practitioner_id())` |
| | `prb__select__route_staff` | select | authenticated | `(select app.staff_can('problem_reports:read', lab_org_id))` |
| | `prb__select__standards_author` | select | authenticated | `route = 'standards_author' and (select app.is_standards_author_for(<standard of the brief's pinned version>))` (helper owned by 26, `35` R-086) |
| training_progress | `trp__select__owner`, `trp__select__staff` | select | authenticated | owner; `app.staff_can('work:read', lab_org_id)` |
| work_eligibility | `we__select__owner` | select | authenticated | owner (shows "why can't I reserve" facts) |
| brief_queue_counts | `bqc__select__placed` | select | authenticated | `exists` active eligibility row for the practitioner and engagement; staff `work:read` |
| every table | `<table>__select__system` | select | app_system | `true` |
| every mutable table | `<table>__insert__writer`, `<table>__update__writer` | insert / update | writer_work | `true` (domain authorisation already done) |

Helper and lab views:

```sql
-- 00 §5.3 helper; owned and migrated by 26 like every app.* helper (35 R-086); it reads work.briefs as security definer
create function app.has_active_brief_on(p_item_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from work.briefs b
    where b.item_id = p_item_id
      and b.practitioner_id = (select app.practitioner_id())
      and b.status in ('reserved','in_progress','set_aside','rework_requested','submitted','in_review')
  ) or exists (                                    -- assigned Referee: app.can_review_submission (35 R-086)
    select 1 from work.submissions s2
    join work.briefs b2 on b2.id = s2.brief_id
    where b2.item_id = p_item_id and (select app.can_review_submission(s2.id))
  );
$$;

-- Lab-facing read model: pseudonyms, no practitioner_id, no time (X10, D-07, C20)
-- Lab-scoped definer view: the one documented exception to security_invoker = true (00 §6, 30 §4.4 item 8)
create view work.lab_submission_v with (security_barrier = true, security_invoker = false) as
  select s.id as submission_id, s.lab_org_id, b.item_id, b.ref as brief_ref, s.revision_no,
         s.submitted_at, s.standard_version_id, s.clause_citation_ids, s.attested_at is not null as attested,
         p.code as pseudonym                                 -- via profile's published pseudonym query view
  from work.submissions s
  join work.briefs b on b.id = s.brief_id
  join profile.lab_pseudonyms_v p on p.practitioner_id = b.practitioner_id and p.lab_org_id = s.lab_org_id
  where s.lab_org_id is not null
    and (select app.has_lab_permission(s.lab_org_id, 'content:read'));
-- answers for lab view are fetched through GetItemContent / 16's GetSample, which also gate in-progress items (L-13)
alter view work.lab_submission_v owner to work_lab_reader;   -- non-login, owns nothing else
grant select on work.submissions, work.briefs to work_lab_reader;
create policy submissions__select__lab_reader on work.submissions for select to work_lab_reader using (true);
create policy briefs__select__lab_reader on work.briefs for select to work_lab_reader using (true);
revoke all on work.lab_submission_v from public;
grant select on work.lab_submission_v to authenticated;
```

The cross-schema view reads `profile.lab_pseudonyms_v`, a reporting view published by 11 (PL), not its tables (`03` §2.6 rule 1); `work_lab_reader` therefore also needs `select` on that view and a `pseudonyms__select__lab_reader` policy on its base table, both granted by 11 (`11` §2.2). A CI contract test asserts `lab_submission_v` exposes no column named `practitioner_id`, `*_seconds`, or any `pii:direct` column. The view is the single entry in the CI allowlist `views.definer_allowlist` (`00` §6 "Lab-scoped definer view", integration round 2), and pgTAP test `work.lab_submission_v_denies_other_tenants` proves that a member of another tenant, and a member of the same tenant without `content:read`, read zero rows.

## 7. Background jobs and schedules

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `work.return_expired_reservations` | `* * * * *` | Brief status guard | Returns lapsed reservations in batches of 100 (§4.7) | Retries next minute; alert if a brief stays lapsed > 10 min (C1 time paid on return) |
| `work.warn_reservation_expiry` | `* * * * *` | `(brief_id, reserved_until)` | Realtime `reservation_warning` 10 min before expiry (`work.reservation_warning_minutes`) | Best effort; the client also warns from its own copy of `reserved_until` |
| `work.close_stale_counting_intervals` | `*/2 * * * *` | `(session_id, last_heartbeat_at)` | Appends `focus_lost/heartbeat_timeout` for silent counting sessions | Alert if > 1% of counting sessions time out within 5 min (possible outage → incident) |
| `work.process_item_import` | Queue message on `ImportItems`; Workflow for large files | `import_id` + chunk index | Validate and insert items (§4.10) | Per-chunk retry ×5; then `failed` + lab notice |
| `work.refresh_brief_queue_counts` | On item/brief state change (debounced 5 s) + `*/5 * * * *` sweep | `(engagement_id, brief_type_id)` | Recompute `brief_queue_counts`; Realtime `queue_counts` broadcast | Stale counts show their as-of time (AP13) |
| `work.reconcile_work_log` | `15 2 * * *` | Date | Rebuild session totals from events; compare; write mismatches | Any mismatch → ops alert and `GetWorkLogReconciliation` blocks 17's pay-run approval (AP11) |
| `work.purge_expired_drafts` | `30 3 * * *` (`app_retention`) | Date | Delete drafts of returned briefs past `expires_at`; orphan answers | Deletion receipt via 26 |
| `work.rebuild_eligibility` | Manual and `0 4 * * 0` | Run ID | Rebuild `work_eligibility` from 14/18/25/13 queries | Reservations fall back to sync queries during rebuild |
| `work.sync_brief_type_registry` | Two-phase release sync (ADR-0032, `35` R-143): validated by `platform.release_preflight` before the traffic switch, applied by `platform.release_sync` after it | `(code, version, plugin_sha256)` | Upsert plugin versions (§2.3) | A hash change for an existing version fails preflight, so the deploy stops cleanly before traffic moves; a failure in the post-switch apply rolls the Worker back |
| `work.credit_outage_time` | `platform.incident.updated` (resolved) | `(session_id, incident_ref)` | §4.13 | Retry; alert on DR failure (credit not applied without its DR) |
| `work.expire_problem_report_slas` | Via 26 SLA clocks (`SLA-PROBLEM-ACK`) | Clock ID | At-risk and breached signals to A-07 / A-01 | Breaches recorded, never silenced (AP13) |
| `work.estimate_accuracy_alert` | `0 6 * * *` | Date | Actual ÷ estimate upper bound > `work.estimate_alert_ratio` (1.3, W-01) over ≥ 50 submissions → A-07 alert to re-estimate (new config version, `estimate_only`) | — |

Supabase `pg_cron` is not used for these (logic stays in the monolith, `02` §3.2); all jobs call `/api/jobs/<job>` with a signed token as `system`.

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| Supabase Postgres via Hyperdrive | out | `db.withActor` | All module state | Autosave fails → device queue (§4.3) | DB 500 MB Free (`02` row 5). Ephemeral drafts deleted at submit keep growth to submissions + events; estimate ≈ 2–4 KB per brief incl. events. Pro at first pay run regardless |
| Cloudflare Workers (route handlers) | in | Next.js Route Handlers | Autosave, events, heartbeats | Error 1102 on Free CPU limit | Autosave is the request-heavy path (≈ 30–100 requests per brief). Workers Paid 10 M requests/month included (`02` row 1); > 7 M/month → raise debounce or batch heartbeats with saves |
| Workers rate-limit binding | in | `RateLimiter` | Per practitioner: draft PATCH ≤ 5/s, events ≤ 2/s, heartbeat ≤ 1/30 s | 429 with retry time; client backs off | Included (`02` row 13) |
| Supabase Realtime | out | `Broadcast` | `lease_lost`, `reservation_warning`, `queue_counts`, `brief_status_changed` (signals only) | Missed signal → next request returns the truth (409, status) | Included in Supabase plan; channel per brief, closed on leave |
| Supabase Storage | out | `FileStore` via 26 `IssueSignedUrl` | Item media, problem-report attachments | Artefact-failed state; Work log keeps counting | Storage 1 GB Free, 100 GB Pro (`02` row 7); media-heavy labs → R2 for `item-content` (`02` row 7 trigger) |
| Cloudflare Queues and Workflows | out/in | `JobQueue`, `DurableWorkflow` | Item import, outage credit, purge | Retries, DLQ alert (`02` §3.2) | 1 M queue ops/month included (`02` row 12) |
| Browser IndexedDB + WebCrypto | local | `DeviceDraftStore` | Encrypted drafts, outbox | Unavailable → "Saving to Pantheons AI only" | None |
| Code runner (v1, W-04) | local | `CodeRunnerPort`; adapter `browser_wasm` (Pyodide / QuickJS in a sandboxed iframe Web Worker, no network) **[assumption, D-83]** | Source + provided tests → pass/fail counts (stored as `code_run` process events and `last_run` summary) | "Run is unavailable; you can still submit" | $0. A server-side sandbox is a paid upgrade trigger when a lab needs languages WASM can't run (new ADR) |
| AI critic (v1, W-04) | out | `CriticPort` (behind flag `work.code_critic`, off per practitioner by default) | Code or text → note IDs + locations ("point, not write") | "The checker is unavailable right now. Your work isn't affected." | Anthropic API (`02` row 29), spend counted per route; not MVP |
| 13 Labs | sync query | `labs.GetPinnedStandard`, `GetStandardVersion`, `GetStandardDiff`, `GetEngagementTerms` | Pins, clause IDs, diffs, disclosure band | Fail closed on reserve (`WORK.STANDARD_UNRESOLVED`) | — |
| 18 Standing | sync query | `standing.GetActiveRestrictions` (`35` R-096) | Active restrictions and scopes, read inside `ReserveNextBrief` | Fail closed: no reservation if the query fails | — |
| 25 Ops | sync query | `ops.GetProtectedSettings` | Opt-in, minutes this week, cap | Fail closed for Protected items only | — |
| 12 Vetting | sync query | `vetting.GetQualificationRunSpec` † (proposed to 12) | Pool, count, config, rate, cap | Retry; attempt shows "Preparing your briefs" | — |
| 17 Pay | sync query | `pay.GetRateCard` (`35` R-100), `pay.GetPayOverview` | Overrun cap per brief type; pending pay for W-06 | Reserve fails closed without cap; W-06 shows "Pay details unavailable since hh:mm" | — |
| 16 Quality | sync query + events | `app.can_review_submission` (RLS helper owned by 26, `35` R-086), `GetReviewDetail`; review-session events (`35` R-038) | Referee access, rework issues | — | — |
| 26 Platform | kernel | `RegisterUpload`, `IssueSignedUrl`, clock commands, `RecordAudit`, `getParameter` | Files, SLA clocks, audit, parameters | Kernel failure aborts the command | — |
| PostHog (analytics) | out | `TrackEvent` via 26 | `ws_*` events of W §0.14 (consented, no autocapture, no session replay on workspace routes, `02` §7 step 8) | Dropped silently | 1 M events/month Free (`02` row 16) |

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| W-01 | Brief workspace: general shell | MVP | Primary | `GetBriefWorkspace`, `GetEngagementQueue`, `GetWorkLogPolicy` (tooltip); 13 `GetStandardDiff`; 16 `GetReviewDetail` (rework) | `ClaimDraftLease`, `OpenBrief`, `SaveDraftAnswer`, `RecordWorkLogEvent`, `RecordHeartbeat`, `PauseWorkLog`, `ResumeWorkLog`, `AddHeldTime`, `ExtendReservation`, `SkipBrief`, `SubmitBrief`, `ResubmitBrief` |
| W-02 | Pairwise / ranked preference | MVP | Primary (plugins `pairwise`, `ranked`) | `GetBriefWorkspace` | as W-01 |
| W-03 | Standard authoring and grading | MVP | Primary (plugins `rubric_grade`, `rubric_author`) | `GetBriefWorkspace`; calibration reveal via 16 | as W-01; `RecordProcessEvent` (`reference_answer_opened`) |
| W-04 | Prompt + reference response / code | v1 | Primary (plugins `reference_response`, `code`) | `GetBriefWorkspace` | as W-01; `RecordProcessEvent` (`paste` if D-06, `code_run`, critic events) |
| W-05 | Referee review mode | MVP | Contributes (16 primary): renderer in `review` mode, Work log session `subject_type = review`, W-08 for Referees | `GetSubmissionForReview`, `GetItemContent` | `RecordWorkLogEvent`, `RecordHeartbeat`, `ReportProblem` |
| W-06 | Submission confirmation | MVP | Primary | `GetSubmissionConfirmation`, `GetEngagementQueue`; 17 `GetPayOverview` | `RequestTimeCorrection`, `ReserveNextBrief` |
| W-07 | No briefs available | MVP | Primary (reason state); 14 supplies outlook and forecast | `GetEmptyState`; 14 `GetPanelOutlook`; 20 `GetLedgerFigure` | — (notify preference is 22) |
| W-08 | Report a problem with a brief | MVP | Primary | `ListProblemReports` (duplicates count) | `ReportProblem`, `SkipBrief` (`something_broken`) |
| E-12 | Qualification brief (in workspace) | MVP | Primary (12 owns attempt and result) | `GetQualificationRun`, `GetBriefWorkspace` | as W-01; 12 `SubmitQualificationAttempt` on the final screen |
| E-23 | Engagement overview | MVP | Primary for the brief queue, in-progress and rework lists, Work log summary; facts and terms from 13/14/17 | `GetEngagementQueue`, `GetWorkLog` (summary), `ListProblemReports` (own) | `ReserveNextBrief` |
| E-31 | Work log | MVP | Primary | `GetWorkLog`, `GetWorkLogPolicy` | `RequestTimeCorrection`, `WithdrawTimeCorrection` |
| S-09 | Offline / poor connection | v1 | Primary (state layer); MVP ships the per-answer autosave and conflict UI, v1 adds the full device queue | — (client) | `SyncDraft`, `ClaimDraftLease`, `SubmitBrief` (queued) |
| S-10 | Session expired mid-brief | MVP | Contributes (10 primary): work and time preserved | — | `ClaimDraftLease`, `SyncDraft`, `ResumeWorkLog` |
| E-15 | Home | MVP | Contributes: "Continue brief", rework Action-needed items | `GetEngagementQueue` | `ReserveNextBrief` |
| E-21 | Standards training module | MVP | Contributes (13 primary for content): progress and Work log | `GetTrainingProgress` | `StartTrainingModule`, `SaveTrainingProgress`, `CompleteTrainingModule`, `PauseWorkLog` |
| E-22 | Calibration round results | v1 | Contributes: calibration briefs and reveal mode | `GetBriefWorkspace` | — |
| E-29, E-30 | Pay overview, statement | MVP | Contributes: logged hours and over-estimate figures through 17 | `GetWorkLog` (via 17) | — |
| L-02 | Scoping wizard | MVP | Contributes: brief type cards | `GetBriefTypeCatalogue` | — |
| L-05 | Standards editor | MVP | Contributes: brief configuration beside the Standard; practitioner-view preview uses the renderer | `GetBriefTypeCatalogue` | `DraftBriefConfigVersion`, `PublishBriefConfigVersion` |
| L-13 | Sample inspector | MVP | Contributes: item rendering (`lab_inspect` mode), problem-report categories | `GetItemContent`, `lab_submission_v`, `ListProblemReports` | — |
| L-17 | API keys | v1 | Contributes: `items:write` endpoint | — | `ImportItems` |
| A-07 | Project control room | MVP | Contributes: estimate accuracy tile, problem-report and time-correction queues, withdraw items | `GetEstimateAccuracy`, `ListProblemReports`, `ListPendingTimeCorrections` | `WithdrawItems`, `VoidBrief`, `AcknowledgeProblemReport`, `ResolveProblemReport`, `DecideTimeCorrection` |
| M-11, E-49 | Work log policy; privacy and data | MVP | Contributes: the "what we log" table | `GetWorkLogPolicy` | — |

## 10. Invariants and edge cases

### 10.1 Invariants

Test IDs use the canonical `<owner>.<segments>` form (`35` R-146, ADR-0027); the legacy `wrk_…` spellings are renamed in place.

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| I1 | A practitioner is issued a given item at most once, ever; a returned brief is re-opened, never duplicated | DB `uq_briefs__item_practitioner`; reserve query `not exists` | `work.i1_item_once_per_practitioner` |
| I2 | A brief's Standard, brief-type and configuration versions and its rate snapshot never change after reservation (X2; supports X1) | DB trigger `briefs__pin_immutable`; no command writes them | `work.c3_brief_pin_immutable` |
| I3 | A `judgment` configuration change on an open engagement takes effect only with a Standard release (notice, reason, grace) (C3) | Domain guard in `PublishBriefConfigVersion`; `scheduled` state | `work.c3_config_change_requires_release` |
| I4 | Submissions are append-only; `briefs.current_submission_id` is the highest revision; payload hash equals the row hash | Trigger `forbid_mutation`; insert function | `work.i4_submission_append_only`, `work.i4_payload_hash_matches` |
| I5 | At most one counting Work log interval per practitioner at any instant, and only from the lease-holding tab | Partial unique `uq_work_sessions__one_counting`; `append_work_log_event` | `work.i5_single_counting_interval`, `work.i5_lease_gates_counting` |
| I6 | Session totals equal the fold of their events | Nightly `work.reconcile_work_log`; 17 pre-run check | `work.i6_totals_match_events` |
| I7 | No counted interval exceeds the server-observed span plus skew tolerance | Domain `apply()`; property tests with skewed clocks | `work.i7_client_clock_cannot_inflate` |
| I8 | No event or command reduces counted time; `seconds` is positive; only the practitioner can lower their own time (C5) | DB checks; no decrement command exists | `work.c5_no_time_decrement_path` |
| I9 | Every terminal brief transition closes the open session in the same transaction and emits `work.work_session.closed` (C1) | Domain transition table; contract test over all transitions | `work.c1_every_terminal_path_closes_session` |
| I10 | `accepted` is terminal; only `quality.submission.accepted` leads there (C5; Work never judges) | Transition guard trigger | `work.c5_accepted_terminal` |
| I11 | No reservation without a ready placement for production (`ready_at`, `35` R-040), outside a restriction scope (read synchronously from `standing.GetActiveRestrictions`, `35` R-096), without a protective lock, on an unpaused project, with a resolvable rate and cap; Protected only with opt-in and under cap (X12) | `ReserveNextBrief` guards; fail closed on missing projection | `work.x12_reserve_blocked_at_cap`, `work.i11_reserve_fails_closed` |
| I12 | Work log and process-event tables hold no content, keystrokes, pointer data or free text other than the optional practitioner note (C9) | Schema CI test: column whitelist; `GetWorkLogPolicy` equals check lists | `work.c9_no_content_columns`, `work.c9_event_schema_matches_policy` |
| I13 | Lab-facing reads expose pseudonyms only and no per-person time (X10, D-07, C20) | No lab RLS on base tables; `lab_submission_v` contract test | `work.c20_lab_views_no_time` |
| I14 | A submission's answers validate against its pinned plugin version's answer schema and the pinned Standard's clause IDs | Server `validateSubmission` in the submit transaction | `work.i14_server_validation_authoritative` |
| I15 | A registered plugin version's schemas never change | `plugin_sha256` check in registry sync; immutability trigger | `work.i15_plugin_version_immutable` |
| I16 | Only the lease holder writes drafts; no draft write is silently overwritten (per-answer `rev`) | Draft route guard; `rev` compare-and-set | `work.i16_no_silent_overwrite` |
| I17 | `authorings_reserved ≤ authorings_required`; surplus submissions only via the late-offline path and flagged | DB check + domain | `work.i17_slots_bounded` |
| I18 | "Add time" never exceeds the server-measured uncounted gap it refers to | Domain `apply()` | `work.i18_time_added_bounded_by_gap` |
| I19 | Qualification-purpose submissions are never returned by `GetVerdictExport` (C15, D-09) | Query filter + test | `work.c15_qualification_items_not_exportable` |
| I20 | Every N value used here is read through `getParameter` with the effective time | Lint rule against numeric literals in `domain/` policies | `work.i20_no_literal_parameters` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| Same brief open in two tabs | Second tab gets "This brief is open in another tab. Use this tab / Use the other one"; only the lease holder saves and counts time | W §0.5, I5, I16 |
| Same brief edited on two devices, one offline | Conflicts per answer on reconnect: "Keep this device's version / Keep the other / Compare", newer first | S-09, §4.4 |
| Practitioner opens a second brief or a review while one is counting | First interval ends with `other_session_focused`; time never double-counted | I5 |
| Device clock changed or tampered | Monotonic deltas bounded by server spans; device time used for display only | I7 |
| Laptop sleeps mid-brief | Heartbeat timeout closes the interval at last heartbeat + grace; on wake, "Add time" offered for the gap | §4.5 |
| Our outage interrupts work | Automatic outage credit with a system DR; never needs a request | D-35, §4.13 |
| Session expires mid-brief | S-10 in-place re-auth; edits kept; meter suspended then resumed | S-10, §4.14 |
| Reservation expires while offline, then queued submit arrives | Accepted if plausible (§4.6.1), flagged `is_late_offline`; else answers kept and downloadable | S-09 |
| Item withdrawn while a practitioner is mid-brief | Full-pane notice "withdrawn by the delivery team (reason …). Your 9 min are paid."; brief voided; session closed | W-01 states |
| Project paused mid-brief | Reservation frozen; meter suspended; full-pane notice with reason and expected resume; pay unaffected | W-01, A-07, `labs.project.paused` |
| Standard v3.3 becomes effective mid-brief | Brief stays on v3.2; chip says so; rework rounds also on v3.2 | X2, L-05 grace |
| A returned brief is drawn again after a Standard change | Re-pinned to the live version (new work) and the draft shows a "Standard changed since you started" notice | §3.3 |
| Response B fails to load | Pane shows retry and "Report a problem"; the Work log keeps counting; never the practitioner's fault | W-01, W-02 |
| A and B identical | System banner; "About the same" or report `identical_or_empty` | W-02 |
| Harmful content outside a Protected engagement | One-tap report hides content instantly, sets aside, routes to welfare (25) and delivery lead; time paid; no penalty | W-08, C14 |
| Exposure cap reached mid-brief | Current brief may finish; next reservation skips Protected items until the cap week ends | X12 |
| Practitioner steps away from Protected work | Reserved and in-progress Protected briefs returned, no skip record, never scored | C14, §4.15 |
| Restriction imposed mid-brief | `new_briefs`: may submit current brief; `engagement`/`account`: brief returned with time paid, draft kept 7 days | D-04, §4.15 |
| Placement ends with briefs unsubmitted | Returned, time paid; wind-down is 14/17's | C1, C2 |
| Private window, IndexedDB unavailable | "Saving to Pantheons AI only"; nothing breaks | W §0.5 |
| Restricted-tier project goes offline | "This brief can't be stored on your device. Reconnect to continue; your time is paused." | S-09 Q, D-12 |
| Very large answer (code or long Markdown) | Client warns at 80% of `work.max_answer_bytes`; server rejects above it with `WORK.ANSWER_TOO_LARGE` and keeps the device copy | §2.2 |
| Practitioner chooses within 15 s on a long pair | One gentle helper per session; never scored | W-02 |
| Plugin major retired while briefs are in flight | Pinned version still renders and validates; retirement only blocks new configs | §2.3.2 |
| Configuration republished with new estimates | New reservations use new estimates; in-flight briefs keep theirs; A-07 alert source cleared | §3.4 `estimate_only` |
| Same import file uploaded twice | Same idempotency key → same import returned | §4.10 |
| Lab item changed after import with the same `external_ref` | Rejected (`ITEM_CHANGED_AFTER_IMPORT`); lab must withdraw and re-import | §4.10 |
| Media not yet scanned | Item not queued until `platform.file.scanned` clean | §4.10 |
| Time correction after the cycle cut-off | Edit replaced by "Query this line" (17) | E-31 |
| Correction above threshold not decided by due date | Stays pending; A-07 overdue alert; practitioner sees the due date (no silent expiry) | E-31, AP13 |
| Duplicate problem reports on one item | Each reporter told "N other practitioners reported this"; one resolution can resolve all linked reports | W-08 |
| Account deletion scheduled with briefs in flight | Briefs returned with time paid before deletion executes; personal text erased; pseudonymous ledgers kept | E-51, `00` §8.3 |
| Practitioner is also a Referee on the engagement | May take briefs; 16 never assigns their own submissions for review | D-55 |
| Weekly contractual hour cap (rare) | Shown from the start in the header ("12 of 20 h this week"); soft notice otherwise; never sprung at the end (§11 Q-14) | W-01 edge, C20 |
| Qualification attempt left for more than 7 days | Unsubmitted qualification briefs returned with time paid; 12 decides the attempt | E-12 |

### 10.3 Parameters read by this module

All through `getParameter(name, at)` (`00` §12.3); operational parameters in `platform.config_parameters`, owner Ops unless noted. Defaults are the blueprint's placeholders.

| Parameter | Default | Decision | Used in |
|---|---|---|---|
| `work.reservation_window_minutes` | 120 | D-48 | §4.7 |
| `work.reservation_warning_minutes` | 10 | W §0.13 | §4.7 |
| `work.reservation_extend_minutes` | 120 | W §0.13 | `ExtendReservation` |
| `work.qualification_reservation_days` | 7 | E-12 | §4.12 |
| `work.max_active_briefs_per_engagement` | 1 | W-01 Q3 | §4.1 |
| `work.idle_hold_minutes` | 10 | D-48, D-06 | §4.5 |
| `work.heartbeat_interval_seconds` / `work.heartbeat_timeout_seconds` / `work.heartbeat_grace_seconds` | 60 / 150 / 30 | Engineering | §4.5 |
| `work.clock_skew_tolerance_seconds` | 5 | Engineering | §4.5 |
| `work.draft_lease_ttl_seconds` | 45 | Engineering | §4.2 |
| `work.autosave_debounce_ms` / `work.autosave_dirty_interval_seconds` | 800 / 15 | W §0.5 | §4.2 |
| `work.offline_detect_seconds` | 5 | S-09 | §4.3 |
| `work.device_draft_ttl_days` / `work.returned_draft_retention_days` | 7 / 7 | W §0.5, W §0.11 | §4.3, §3.3 |
| `work.time_correction_review_threshold_bps` | 5000 | D-48, W-06 | §4.9 |
| `work.time_correction_review_business_days` | 2 | D-48 | §3.7 |
| `work.time_added_note_threshold_minutes` | null (never required) | D-06 | §4.5 |
| `work.offline_submission_grace_minutes` / `work.offline_submission_max_age_hours` | 30 / 72 | S-09 | §4.6.1 |
| `work.problem_report_ack_business_hours` | 4 | D-48, W-08 | §3.8 |
| `work.outage_credit_max_minutes` | 240 | D-35 (Finance) | §4.13 |
| `work.max_answer_bytes` | 262144 | Engineering | §2.2 |
| `work.estimate_alert_ratio` | 1.3 (≥ 50 submissions) | W-01, A-07 | §7 |
| `work.eligibility_max_staleness_seconds` | 300 | Engineering | §4.1 |
| `work.import_inline_max_rows` | 5000 | Engineering | §4.10 |
| Flags: `work.paste_event_logging` (off), `work.outage_auto_credit` (on), `work.code_critic` (off), `work.code_runner` (v1) | — | D-06, D-35, D-83 | §2.3, §4.13 |

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-C1 | **Naming conflict.** Blueprint W-02–W-04 route type names (`preference`, `standard_grade`, `standard_author`, `author_response`, `author_prompt_response`, `code_response`) differ from `03` §3.6 brief-type codes (`pairwise`, `ranked`, `rubric_grade`, `rubric_author`, `reference_response`, `code`) | W-02–W-04, `03` §3.6 | `03` codes in code and schema (mapping in §2.3.7); UI labels from the lexicon ("Standard grading", never "rubric"). **Resolved by `35` R-009** (mapping in §2.3.7). | No |
| Q-C2 | **Problem-report categories.** `03` lists five (`broken_content`, `unclear_standard`, `harmful_content`, `technical`, `accessibility`); W-08 has nine tiles | W-08, `03` §3.6 | Adopt the nine in §2.2 (`identical_or_empty`, `outside_field_or_conflict`, `personal_data`, `other` added); update `03`. **Resolved by `35` R-010** (nine W-08 categories adopted; `03` §3.6 updated). | No |
| Q-C3 | **SLA clock not in the catalogue.** W-08's acknowledgement promise needs `SLA-PROBLEM-ACK`, absent from `00` §12.2 | W-08, D-48 | Add `SLA-PROBLEM-ACK` (business hours, route-owner clock) to `00` §12.2 and 26's catalogue. **Resolved by `35` R-136** (`SLA-PROBLEM-ACK` seeded in the canonical clock catalogue `31` §9.7). | No |
| Q-C4 | **Events not in `03`.** Work needs `quality.calibration_round.started`, `labs.standard_release.withdrawn`, `ops.protected.opted_in`, and consumes `quality.submission.sampled`, `quality.challenge.submitted`, `pay.pay_line.accrued`, `platform.incident.updated`, `platform.retention.executed`, `iam.account_deletion.completed`; it publishes `work.item.withdrawn`, `work.item_import.failed`, `work.brief_config.published`, `work.work_session.credited` | `03` §3.6, §3.7, §3.13, §3.16, §3.17 | Add to the producers' lists and `31` consumer matrix; `pay.pay_line.accrued` payload must include `source_type`, `source_id`, `cycle_id`, `cutoff_at`. **Resolved by `35` R-037** (15 subscribes to the producer's `quality.calibration_round.issued`), **R-031** (`31` §3 is the registry) and **R-051** (`pay.pay_line.accrued` payload adds `source_type`, `source_id`, `cycle_id`, `cutoff_at`). | Yes (16 and 17 contracts) |
| Q-C5 | **Entities, commands and queries added** (marked †): `brief_type_versions`, `brief_config_versions`, `brief_draft_answers`, `submission_payloads`, `work_log_notes`, `work_process_events`, `work_eligibility`, `brief_queue_counts`; commands such as `ExtendReservation`, `ClaimDraftLease`, `WithdrawItems`, `PublishBriefConfigVersion` | `03` §3.6, `00` §16.1 | Add to `03` §3.6; add glossary terms "Brief configuration" (UI: "Brief setup" in L-05) and "Brief type version" (staff only) to `03` §5.2. **Resolved by `35` R-024** (module documents are authoritative; `03` is regenerated from them). | No |
| Q-C6 | `03` describes `brief_types` with "flags `qualification`, `calibration`" and a Mobile-OK flag | `03` §3.6, D-68 | Purposes are `briefs.purpose` + `brief_types.allowed_purposes`; Mobile OK is per configuration (`mobile_ok`) gated by `brief_types.mobile_capable` and the plugin rule. **Resolved by `35` R-010.** | No |
| Q-C7 | Proposed helpers and queries owned elsewhere: `vetting.GetQualificationRunSpec` (12), `quality.referee_review_access` (16, RLS helper), `profile.lab_pseudonyms_v` (11, reporting view), `app.is_standards_author_for` (26) | 12, 16, 11, 26 | Owners add them in their docs. **Resolved by `35` R-070** (owners add `GetQualificationRunSpec`, `lab_pseudonyms_v`) and **R-086** (`app.can_review_submission` replaces `quality.referee_review_access`; `app.is_standards_author_for` owned by 26). | Yes (E-12, W-05) |
| Q-C8 | Under `35` R-032 and R-034, 22 links from 15 events without a catalogue type were struck: item import completed and failed (S-30 lab notice), brief returned and voided (in-app "went back to the queue … your N min are paid"), time correction requested (lead) and decided (rejection notice), problem report submitted, acknowledged and resolved (reporter notices) | `35` R-034, `22` catalogue, W-06, W-08, E-31 | **Resolved in integration round 2:** 22 adds `work.problem_report_update` (W-08 acknowledgement, acknowledgement and resolution; MVP), `staff.time_correction_review` and `work.time_correction_decided` (MVP), `work.brief_returned` (in-app, v1) and `lab.item_import_result` (v1, facts from the new `work.GetItemImport`) (`22` §2.2) | Yes (W-08 acknowledgement promise; now covered) |
| Q-C9 | `35` R-007 says every view is created `with (security_invoker = true, security_barrier = true)`; `work.lab_submission_v` is `security_invoker = false` on purpose, because labs have no policy on `work.briefs` or `work.submissions` and would read nothing through an invoker view | `35` R-007, §6.2, D-07, X10 | **Resolved in integration round 2:** an exception, not a lab policy on base tables (a base-table policy would expose `practitioner_id` and time columns to any lab path that forgets the view). `00` §6 and `30` §4.4 now allow a lab-scoped definer view under five conditions (explicit `app.has_lab_permission` predicate, dedicated non-login owner `work_lab_reader`, `select` to `authenticated` only, CI `views.definer_allowlist` entry, pgTAP denial test plus the no-identifier contract test); `work.lab_submission_v` meets them (§6.2) | No |
| A1 | **Assumption:** cross-module references are plain `uuid` columns validated by the owner's query at command time; no foreign key crosses a schema (keeps modules extractable). `00` does not state this explicitly | `00` §2, §4 | Confirm in `00` §4. **Resolved by `35` R-021** (no FK crosses a module schema; kernel FKs allowed). | No |
| Q-1 | How are pauses captured (explicit, auto after N idle minutes, tab visibility), and is paste-size logging kept? Is an "Add time" note ever required? | D-06, W-01 Q1–Q2, W-04 Q1, E-31 Q-1.6, C9, C20 | Explicit pause + auto-hold after N minutes of no input + tab-visibility unfocus, all published via `GetWorkLogPolicy`; paste logging off (flag) until Legal decides; no mandatory note. Default adopted per `35` R-166 (D-06). | **Yes** (M-11 copy) |
| Q-2 | Operating defaults: idle hold, reservation window, correction review threshold, rework cap (16), acknowledgement SLA | D-48 | Ship the placeholders as parameters (§10.3); research thinking time with senior practitioners | No |
| Q-3 | Outage and standby time: automatic credit for our outages; standby on live-queue engagements (W-07 variant) | D-35, W-07, S-09, S-10 | Automatic outage credit (§4.13). Live-queue standby not built at MVP; if adopted, a `standby` subject type for work sessions (data change only). Default adopted per `35` R-166 (D-35). | **Yes** (S-09/S-10 copy) |
| Q-4 | Restriction effect on in-flight briefs by scope | D-04, C4 | §4.15 table; 18 to confirm per restriction template whether in-flight work may finish. **Resolved by `35` R-110** (`in_flight_policy` on restriction templates; time always paid). | **Yes** |
| Q-5 | May drafts be cached on device for Restricted-tier projects? Session length for practitioners | D-12, S-09 Q, S-10 Q | No device cache on Restricted (`allow_device_cache = false`); 12 h sliding session with pre-expiry warning. **Resolved by `35` R-084** (build defaults; D-12 owns the values). | **Yes** |
| Q-6 | Pay for submitted but not accepted briefs determines whether 17 accrues on `work.work_session.closed` (all time) or on acceptance | D-26, Q-6 in `03` | Work emits the same events either way; 17 decides. **Resolved by `35` R-101** (`pay.submitted_time_payable_policy = on_submission` by default; D-26 confirms). | **Yes** (17) |
| Q-7 | Late offline submissions that over-fill an item: keep and pay (time is paid regardless), but should 16 use the surplus verdict? | S-09 | Keep, flag `is_late_offline`; 16 treats as overlap for agreement, not as an extra deliverable | No |
| Q-8 | Referee pay basis: hourly via a `review` work session (supported) or per review with an overrun guarantee | D-34, W-05 Q5 | Sessions are recorded either way; 17 prices. **Resolved by `35` R-117** (hourly through `review` work sessions, R-038; D-34 confirms). | **Yes** (17, 16) |
| Q-9 | May qualification answers become reference verdicts or gold items? | D-09, E-12, C15 | Not until decided; `GetVerdictExport` excludes qualification purpose; no path from qualification submissions to 16 gold sets. Default adopted per `35` R-166 (D-09). | **Yes** |
| Q-10 | Code sandbox (our runtime vs provider) and whether the AI critic exists for prose briefs | D-83, W-04 Q2–Q3 | v1: in-browser WASM runner (no server sandbox, no cost); critic code-only behind a flag, point-not-write | No (v1) |
| Q-11 | Proctored engagements at MVP | D-72, C9 | None at MVP; Work holds no capture capability; any future proctoring is a separate module + ADR. Default adopted per `35` R-166 (D-72). | **Yes** (Exec) |
| Q-12 | House defaults for scales (7 vs 5-point strength, 0/1/3/5 vs 1–5, evidence for top band, weighted total hidden) | D-62, W-02, W-03 | Plugin config defaults set per house default; every option configurable per Standard. Default adopted per `35` R-166 (D-62). | **Yes** (Research) |
| Q-13 | Mobile OK list at MVP | D-68 | `pairwise` (text ≤ 400 words, audio), `rubric_grade` (≤ 6 criteria, ≤ 600 words) | No |
| Q-14 | Where does a contractual weekly hour cap live and is it enforced at reservation? | W-01 edge, W-06, C20 | Cap stored on the engagement terms (13) and placement (14); Work reads it into `work_eligibility` and refuses reservations past it with the date it resets; no cap → soft notice only. Legal to confirm C20 impact | No |
| Q-15 | Calibration: may practitioners see others' verdicts after submit on calibration briefs? | D-65, W-02 Q2 | Not at MVP; supported later by a `calibration_reveal` mode option | No |
| Q-16 | Per-pseudonym hours for a lab auditor role (audit export only) | D-07, L-12, L-19 | v1 query `GetAuditorHoursExport` here, behind Legal sign-off, logged to L-19 | No (v1) |
| Q-17 | Long free-text merges across devices: per-answer conflict choice is coarse for long reference responses | S-09, W-04 | MVP: whole-answer choice with Compare; v2: character-level CRDT for `markdown_response` and `code_response` only | No |
| Q-18 | One active brief per engagement may limit throughput for some labs | W-01 Q3 | Parameter `work.max_active_briefs_per_engagement` (default 1); raise per engagement only with I5 still holding | No |
