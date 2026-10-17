# 20 · Open Ledger

*Module 20 · Code LED · Schema `ledger` · Owner: Data (role `data_owner`), with Legal and Finance sign-off · Status: baseline v1, integration round 1 applied (`35_integration_resolutions.md`) · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | Every module's **reporting views** (PL): 11 Profile, 12 Vetting, 13 Labs, 14 Staffing, 15 Work, 16 Quality, 17 Pay, 18 Standing, 19 Record, 21 Delivery, 24 Support; 26 Platform (SK: SLA clock history, files, audit, job runs, config parameters); 18 Standing (OHS: `RecordDecision` kernel command); 25 Ops (OHS: `GetCommitmentParameter`, `GetCommitmentStatus`); 10 IAM (OHS: actor, permissions) |
| Depended on by (downstream) | 23 Content (OHS: `GetLedgerFigure`, consumes `ledger.quarter.published`); 25 Ops (consumes `ledger.metric_computation.completed` for commitment health); 22 Communications (only through notification types whose `trigger_events` include publication events, `35` R-034); every page that renders a Ledger figure (OHS) |
| Commitments enforced | C6 (freeze cannot omit a metric; snapshot hash binds the publication; restatements never edit); C15 (small-n and dominance suppression before any figure leaves the module); C20 (no per-person figure in any lab-facing output). Measures, but does not enforce, C1, C2, C3, C4, C5, C7, C8, C10, C13, C16, C17 |
| Blueprint pages | Primary: M-20, M-21, L-18, A-26 · Contributes: M-01, M-02, M-03, M-07, M-10, M-37, E-05, E-11, E-19, E-39, E-53, L-01, L-04, L-11, L-15, A-01, A-27, footer Ledger strip on every M-page |
| Decisions referenced | D-07, D-19, D-28, D-32, D-41, D-64, D-73, D-74; open questions Q-2 (03), OI-6 (01); constraint K4 (01) |

## 1. Purpose

The Open Ledger makes "a number is a promise" (AP7, C6) mechanically true. It owns one versioned definition per metric, a reproducible computation of each definition over other modules' published reporting views, the privacy rules that decide whether a figure may be shown to an audience (k-thresholds, complementary and dominance suppression), live internal figures for staff, per-project figures for labs, and the quarterly cycle of compute → check → sign off → freeze → publish → restate. Every number rendered anywhere in the product resolves through `GetLedgerFigure` to a metric definition version, an as-of time and an n (X11).

It does not own the facts it measures. Pay lines belong to 17, appeals to 18, agreement snapshots to 16, SLA clocks to 26, and so on; the Ledger reads them only through their reporting views, never their tables (03 §2.6 rule 1). It does not own the Commitment Register (25) or the CMS pages that embed figures (23), and it does not decide anything about a practitioner.

### 1.1 Responsibilities
- Metric registry: `LG-*` keys (canonical, Q-2), plain definitions, numerator and denominator, inclusion and exclusion rules, unit, privacy unit, targets, audiences, owner, consumers.
- Methodology versioning: per-metric definition versions with change notes, plus a module-wide method document version (sources, inclusion rules, suppression rules, agreement method (α under `AGR-1`, R-013), audit plan) referenced by every publication.
- Computation: hash-checked, set-based SQL functions run as of a fixed instant, with data-quality checks per run; live (hourly), weekly checkpoints, project (daily), freeze and restatement runs.
- Disclosure control: k-thresholds per audience and privacy unit, complementary suppression in breakdowns and nested periods, dominance suppression on money sums, one-dimensional breakdowns only.
- Quarterly freeze with checklist, three sign-offs and snapshot hashes; publication (M-20 page data, CSV, method PDF, static snapshot fallback); restatements with two-person approval.
- Project ledgers for labs (L-18) with signed exports; commitment health tiles for staff (A-01).
- The figure contract (`GetLedgerFigure`) and its states: live, pre-live, suppressed, not applicable, restated, stale, unavailable.

### 1.2 Out of scope
- The underlying facts and their corrections: owning modules (11–19, 21, 24). A wrong figure caused by a wrong pay line is fixed in 17 first, then restated here.
- Reporting view SQL: each view is defined and migrated by its owning module; this document states the contract it needs (§8.2). Catalogue in `34_data_lifecycle_analytics.md`.
- SLA clock mechanics and breach explanations: 26 (`ExplainBreach`); the Ledger only checks that every breach in the period has one.
- Commitment status and claimability (C1–C22 table on M-20 §8, A-27): 25 (`GetCommitmentStatus`).
- Page copy, articles and the "first edition by email" subscription form: 23 (copy) and 22 (sending); see Q-20.6.
- Agreement statistics (κ, α, CI): computed by 16 and stored in `quality.agreement_snapshots`; the Ledger aggregates them across projects.
- Product analytics: 26 / PostHog. Analytics are never a Ledger source (`02` trap 9).

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C6 Open Ledger | `FreezeQuarter` refuses unless every metric in status `published` (and every metric scheduled to first-publish that quarter) has a freeze computation for every required scope; no command exists to hide a metric from a publication | `ledger.freeze_requires_all_published_metrics` | All |
| C6 | Publication artefacts and `published_figures` must re-hash to the freeze's `public_snapshot_sha256`, or `PublishQuarter` fails | `ledger.publication_matches_snapshot_hash` | All |
| C6 | A computation refuses to run when the installed function's definition hash differs from the definition version's `query_sha256` | `ledger.computation_refuses_hash_mismatch` | All |
| C6 | Definition versions are immutable from `in_review`; published figures and frozen values are append-only; corrections are restatements that supersede, never edit | `ledger.definition_version_immutable_after_review`, `ledger.restatement_never_edits_published_row` | All |
| C6 | Every figure on any surface resolves through `GetLedgerFigure`; CI fails on a figure component with an unknown metric key or a raw number in content (shared with 23) | `ledger.no_unregistered_figure_keys` | All |
| C15, C20 | Suppression is applied when audience tables are written: no public row with fewer than `C6.public_min_n` contributors, no lab row with fewer than `ledger.project_min_n`, no money sum with a dominant contributor; anon and lab roles have no `SELECT` on raw `metric_values` | `ledger.public_figures_never_below_min_n`, `ledger.lab_figures_never_below_min_n`, `ledger.raw_values_not_readable_by_anon_or_lab` | — |
| C15 | Complementary suppression closes differencing attacks across breakdown cells and nested periods | `ledger.complementary_suppression_blocks_differencing` | — |
| C1, C2, C3, C4, C5, C7, C8, C10, C13, C16, C17 | Measured only; the control lives in the owning module. Each has a metric whose target breach is listed in the mandatory "Where we fell short" notes before freeze | `ledger.freeze_requires_shortfall_note_for_missed_target` | See §2.3 catalogue |

---

## 2. Entities

### 2.1 Entity-relationship diagram

Registry, methodology and computation:

```mermaid
erDiagram
  METRIC_DEFINITION ||--|{ METRIC_DEFINITION_VERSION : "versioned as"
  METHOD_VERSION ||--o{ METRIC_DEFINITION_VERSION : "governs"
  METRIC_DEFINITION_VERSION ||--o{ METRIC_COMPUTATION : "computed by"
  METRIC_COMPUTATION ||--|{ DATA_QUALITY_RESULT : "checked by"
  METRIC_COMPUTATION ||--o{ METRIC_VALUE : "produces"
  METRIC_DEFINITION ||--o{ METRIC_CONSUMER : "rendered by"
  METRIC_DEFINITION ||--o| METRIC_DEFINITION : "succeeded by"
  METRIC_DEFINITION {
    uuid id PK
    text key UK "LG key"
    text slug UK "M-21 route"
    text status "draft live_internal published retired"
    uuid current_version_id FK
    uuid successor_definition_id FK
  }
  METRIC_DEFINITION_VERSION {
    uuid id PK
    uuid metric_definition_id FK
    int version_no
    text status "draft in_review approved active superseded"
    text privacy_unit "practitioner case project pay_run item batch engagement"
    text computation_ref "installed SQL function name"
    char query_sha256 "hash of function definition"
    uuid method_version_id FK
  }
  METHOD_VERSION {
    uuid id PK
    int version_no
    text status "draft in_review published superseded"
    text effective_from_quarter
  }
  METRIC_COMPUTATION {
    uuid id PK
    uuid run_id FK "platform job run"
    uuid definition_version_id FK
    text kind "live checkpoint project freeze restatement dry_run"
    timestamptz as_of
    text status "running succeeded checks_failed failed"
  }
  DATA_QUALITY_RESULT {
    uuid id PK
    uuid computation_id FK
    text check_key
    text result "pass warn fail"
  }
  METRIC_VALUE {
    uuid id PK
    uuid computation_id FK
    text scope_type
    text scope_key
    uuid lab_org_id "tenant when project or lab scope"
    text component
    int n
    text public_disclosure "ok or suppression reason"
    text lab_disclosure "ok or suppression reason"
  }
  METRIC_CONSUMER {
    uuid id PK
    uuid metric_definition_id FK
    text page_id
    boolean is_active
  }
```

Freeze, publication and audience outputs:

```mermaid
erDiagram
  QUARTER_FREEZE ||--o{ FREEZE_SIGNOFF : "signed by"
  QUARTER_FREEZE ||--o{ SHORTFALL_NOTE : "explains"
  QUARTER_FREEZE ||--o{ METRIC_COMPUTATION : "computes"
  QUARTER_FREEZE ||--o| PUBLICATION : "published as"
  PUBLICATION ||--|{ PUBLICATION_ARTIFACT : "renders"
  PUBLICATION ||--|{ PUBLISHED_FIGURE : "contains"
  PUBLISHED_FIGURE ||--o| PUBLISHED_FIGURE : "supersedes"
  RESTATEMENT ||--|| PUBLISHED_FIGURE : "issues"
  QUARTER_FREEZE ||--o{ RESTATEMENT : "corrected by"
  METRIC_VALUE ||--o{ AUDIENCE_FIGURE : "projected as"
  METRIC_VALUE ||--o{ PUBLISHED_FIGURE : "published as"
  AUDIENCE_FIGURE }o--o{ PROJECT_LEDGER_EXPORT : "exported in"
  QUARTER_FREEZE {
    uuid id PK
    text quarter UK "YYYY-Qn"
    text status "open computing in_review frozen"
    timestamptz as_of
    char snapshot_sha256
    char public_snapshot_sha256
    uuid decision_record_id FK
  }
  FREEZE_SIGNOFF {
    uuid id PK
    uuid quarter_freeze_id FK
    uuid computation_run_id FK
    text signoff_role "data legal finance"
    text decision "approved rejected"
  }
  SHORTFALL_NOTE {
    uuid id PK
    uuid quarter_freeze_id FK
    uuid metric_definition_id FK
    text status "draft approved"
  }
  PUBLICATION {
    uuid id PK
    uuid quarter_freeze_id FK
    text status "preparing ready scheduled published"
    int revision_no
  }
  PUBLICATION_ARTIFACT {
    uuid id PK
    uuid publication_id FK
    int revision_no
    text kind "csv method_pdf snapshot_json"
    char sha256
  }
  PUBLISHED_FIGURE {
    uuid id PK
    uuid publication_id FK
    uuid metric_value_id FK
    text state "published suppressed not_applicable restated"
    uuid supersedes_id FK
  }
  RESTATEMENT {
    uuid id PK
    uuid metric_definition_id FK
    text status "proposed approved published rejected"
    uuid decision_record_id FK
  }
  AUDIENCE_FIGURE {
    uuid id PK
    text audience "public_live lab_project staff"
    uuid lab_org_id "tenant for lab_project"
    text state "live suppressed not_applicable"
  }
  PROJECT_LEDGER_EXPORT {
    uuid id PK
    uuid lab_org_id FK
    uuid project_id FK
    char sha256
    text signature
    text signing_key_ref FK
  }
```

**Additions to `03` §3.11.** `03` lists eight entities. This document keeps all eight unchanged in name and adds seven supporting tables that the eight need to be implementable: `method_versions` (methodology versioning), `data_quality_results` (the per-run checks `03` attaches to computations), `freeze_signoffs` and `shortfall_notes` (the freeze checklist), `publication_artifacts` and `published_figures` (immutable public output), `audience_figures` (suppressed projections for lab and live public audiences) and `project_ledger_exports` (L-18 signed exports). They are proposed for `03` §3.11 in Q-20.1; `03` §3.11 was regenerated from this document by `35` R-024.

### 2.2 Tables

Typed ID prefixes registered by this module (to add to `00` §3.2): `mdf` metric definition, `mdv` metric definition version, `mth` method version, `mcm` metric computation, `mvl` metric value, `qfz` quarter freeze, `pub` publication, `rsm` restatement (declared `rst`, which 18's restriction holds; renamed at registration per `35` R-018), `ple` project ledger export.

Enum glossary used by several tables:

| Enum | Values |
|---|---|
| `scope_type` | `network`, `field`, `region_group` (UI label "Region group"; from `platform.countries.region_group`, per `35` R-004), `level`, `engagement_length_band`, `panel`, `project`, `lab` (adds `engagement_length_band` for M-20's "By engagement length" tab and `panel` for LG-WAIT to the `03` list) |
| `period_type` | `rolling_30d`, `week`, `month`, `quarter`, `project_to_date` |
| `value_kind` | `count`, `ratio_bps`, `money_minor`, `money_minor_per_hour`, `seconds`, `days`, `coefficient` |
| `privacy_unit` | `practitioner`, `case`, `project`, `pay_run`, `item`, `batch`, `engagement` |
| `audience` | `staff`, `lab_project`, `public_live`, `public_quarterly` |
| `disclosure` | `ok`, `below_min_n`, `complementary`, `dominance`, `not_applicable` |

Period boundaries are civil dates in **UTC** (`period_start` inclusive, `period_end` inclusive); a quarter is calendar `YYYY-Q1` = 1 Jan–31 Mar UTC. `as_of` is the instant after which no source row is read.

#### ledger.metric_definitions

One row per metric key; the aggregate root of the registry. Class: mutable aggregate. Scope: staff-only for drafts; public once `published` (definition text only). Retention: permanent (public method record).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | typed prefix `mdf` |
| key | text | no | UK `uq_metric_definitions__key`; `ck_metric_definitions__key` `key ~ '^LG-[A-Z0-9]+(-[A-Z0-9]+)*$'` | canonical `LG-*` (Q-2); immutable |
| slug | text | no | UK; kebab-case ASCII | M-21 route `/ledger/:metric`, e.g. `realised-pay`; immutable after first publication (redirect on change, `00` §3.3) |
| name | text | no | `char_length(name) <= 120` | "Median realised hourly pay" |
| group_key | text | no | check in (`work`, `pay`, `fair_endings`, `quality`, `delivery`, `operations`, `network`) | M-20 headline grid rows; A-26 grouping |
| commitment_ids | text[] | no | each element `~ '^C([1-9]|1[0-9]|2[0-2])$'` | "Which commitment this proves" (M-21) |
| owner_user_id | uuid | no | FK `iam.users(id)` | data owner accountable for the metric |
| status | text | no | check in (`draft`, `live_internal`, `published`, `retired`); default `draft` | see §3.1 |
| current_version_id | uuid | yes | FK `metric_definition_versions(id)` deferrable | the `active` version for new periods |
| first_published_quarter | text | yes | `~ '^[0-9]{4}-Q[1-4]$'` | set by `PublishMetric` |
| retired_reason | text | yes | `char_length <= 1000`; required when `status = 'retired'` (check) | public on M-21 |
| successor_definition_id | uuid | yes | FK self | M-21 "retired (reason, last value, successor)" |
| display_order | int | no | default 100 | |
| created_at, created_by, updated_at, updated_by, lock_version | — | no | `00` §6 | |

Indexes: `ix_metric_definitions__status`, `ix_metric_definitions__group_key__display_order`. Trigger `metric_definitions__no_unretire` blocks `retired → *`. PII: none.

#### ledger.metric_definition_versions

One immutable version of a metric's definition and computation. Class: versioned document (mutable while `draft`; immutable from `in_review`, trigger `metric_definition_versions__freeze_on_review`). Scope: staff-only while `draft`/`in_review`; public once the metric is `published`. Retention: permanent.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `mdv` |
| metric_definition_id | uuid | no | FK `metric_definitions(id)` | |
| version_no | int | no | UK (`metric_definition_id`, `version_no`); `> 0` | |
| status | text | no | check in (`draft`, `in_review`, `approved`, `active`, `superseded`) | §3.2 |
| plain_definition | text | no | `<= 600` | the bold sentence on M-21 and the ⓘ popover |
| numerator | text | no | `<= 1000` | |
| denominator | text | yes | `<= 1000` | null for counts and medians |
| inclusion_rules | text | no | `<= 2000` | e.g. "active = at least one pay line paid in the last 30 days" |
| exclusion_rules | text | no | `<= 2000` | with the reason for each exclusion (A-26 detail) |
| components | jsonb | no | zod `MetricComponents.v1`; `components_schema_version int not null default 1` | array of `{key, label, value_kind, is_primary}`; e.g. LG-APPEALS: `requested` (count), `decided_in_sla` (ratio_bps), `reversed` (ratio_bps) |
| unit_label | text | no | `<= 40` | "per hour", "%", "days" (display only) |
| privacy_unit | text | no | check in privacy_unit enum | what `n` counts and what the k-threshold protects |
| min_n_public | int | yes | `>= 1` | null → parameter for the privacy unit (§2.4) |
| min_n_lab | int | yes | `>= 1` | null → `ledger.project_min_n` |
| dominance_applies | boolean | no | default false | true for money sums (LG-LATE-COMP amount) |
| allowed_scopes | text[] | no | each in scope_type enum | breakdowns this version may produce |
| audiences | text[] | no | each in audience enum | where values may flow |
| period_types | text[] | no | each in period_type enum | |
| is_forecast | boolean | no | default false | LG-WAIT: labelled "forecast", never mixed with measured figures |
| computation_ref | text | no | `~ '^ledger\.fn_[a-z0-9_]+_v[0-9]+$'` | installed SQL function, e.g. `ledger.fn_lg_pay_med_v2` |
| query_sha256 | char(64) | no | lowercase hex | `sha256(pg_get_functiondef(computation_ref::regproc))` at approval |
| source_views | text[] | no | each `~ '^[a-z_]+\.rv_[a-z0-9_]+$'` | pinned reporting view versions (§8.2) |
| target_direction | text | no | check in (`at_least`, `at_most`, `equal`, `none`) | |
| target_component | text | yes | must name a component | |
| target_value_int | bigint | yes | | e.g. 10000 bps for LG-QUAL-PAID; 0 for LG-RATE-CHG |
| target_value_dec | numeric(18,6) | yes | exactly one of int/dec when direction ≠ `none` | |
| refresh_cadence | text | no | check in (`hourly`, `daily`, `weekly`, `quarterly_only`) | |
| method_version_id | uuid | no | FK `method_versions(id)` | |
| change_note | text | yes | `<= 2000`; required when `version_no > 1` | M-21 change log; method note for mid-quarter changes |
| effective_from_quarter | text | no | `~ '^[0-9]{4}-Q[1-4]$'` | first quarter computed with this version |
| submitted_by, submitted_at | uuid, timestamptz | yes | | |
| approved_by, second_approver_id, approved_at | uuid, uuid, timestamptz | yes | `ck_…__two_person` `approved_by <> second_approver_id` | |
| decision_record_id | uuid | yes | FK `standing.decision_records(id)` | set on approval |
| created_at, created_by, updated_at, updated_by | — | no | | versioned documents use `version_no`, not `lock_version` |

Indexes: `uq_metric_definition_versions__one_active` partial unique on (`metric_definition_id`) where `status = 'active'` — except during a dual-run quarter, which is represented by the superseded version keeping `superseded_after_quarter` (column below) ≥ the current quarter. Additional column: `superseded_after_quarter text null` (last quarter in which the old version is still computed; set when a newer version activates mid-quarter, §10.2). `ix_metric_definition_versions__status`. PII: none.

#### ledger.method_versions

The module-wide methodology document (M-20 §7 "Method summary", the Method PDF). Class: versioned document. Scope: public once `published`. Retention: permanent.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `mth` |
| version_no | int | no | UK; `> 0` | |
| status | text | no | check in (`draft`, `in_review`, `published`, `superseded`) | §3.3 |
| title | text | no | `<= 200` | |
| body_md | text | no | `<= 60000`; lint: banned words, no digits outside `{{figure:…}}`, `{{param:…}}` tokens or dates | rendered to HTML and PDF; parameters (k, settle days) are tokens, never typed |
| body_sha256 | char(64) | no | | |
| pdf_file_id | uuid | yes | FK `platform.files(id)` | rendered at publication |
| effective_from_quarter | text | no | | |
| change_note | text | yes | required when `version_no > 1` | |
| approved_by, second_approver_id, approved_at, decision_record_id | — | yes | two-person (data_owner + legal_approver) | |
| created_at, created_by, updated_at, updated_by | — | no | | |

Trigger `method_versions__freeze_on_review`. PII: none.

#### ledger.metric_computations

One execution of one definition version over one period, as of one instant. Class: append-only ledger (status recorded as a final insert, see note). Scope: staff-only. Retention: freeze, restatement and checkpoint computations permanent; `live` and `project` computations purged after `ledger.live_value_retention_days` with their values (by `app_retention`, receipt in `platform.deletion_receipts`).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `mcm` |
| run_id | uuid | no | FK `platform.job_runs(id)` | one run computes many versions |
| definition_version_id | uuid | no | FK `metric_definition_versions(id)` | |
| kind | text | no | check in (`live`, `checkpoint`, `project`, `freeze`, `restatement`, `dry_run`) | |
| quarter_freeze_id | uuid | yes | FK; required when `kind = 'freeze'` | |
| restatement_id | uuid | yes | FK; required when `kind = 'restatement'` | |
| period_type | text | no | period_type enum | |
| period_start, period_end | date | no | `period_end >= period_start` | UTC civil dates |
| as_of | timestamptz | no | `as_of >= (period_end + 1)::timestamptz` for `freeze` | the replay instant |
| query_sha256 | char(64) | no | must equal the version's `query_sha256` (checked before insert) | proof of what ran |
| code_release | text | no | | git SHA of the deploy |
| source_row_count | bigint | no | `>= 0` | rows read from source views |
| input_digest_sha256 | char(64) | no | | hash of the function's ordered pre-aggregation rows (§4.2 step 5) |
| status | text | no | check in (`succeeded`, `checks_failed`, `failed`) | final outcome |
| started_at, finished_at | timestamptz | no | | |
| error_code | text | yes | `LEDGER.*` | |
| recorded_at, recorded_by | — | no | | |

Note: a computation row is inserted once, at the end of the run, with its final status (a running run is tracked in `platform.job_runs`), which keeps the table insert-only. Indexes: `ix_metric_computations__definition_version_id__period_start`, `ix_metric_computations__quarter_freeze_id`, `ix_metric_computations__kind__as_of`. Trigger `metric_computations__append_only`. PII: none.

#### ledger.data_quality_results

Per-computation check outcomes (A-26 "data-quality checks (pass/fail)"). Class: append-only ledger. Scope: staff-only. Retention: as its computation.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| computation_id | uuid | no | FK | |
| check_key | text | no | from the check catalogue (§4.2) | e.g. `source_nonempty`, `reconciles_with_owner_total`, `period_closed`, `currency_present`, `breaches_explained`, `n_stable_vs_last_run` |
| severity | text | no | check in (`blocking`, `warning`) | blocking failures stop a freeze |
| result | text | no | check in (`pass`, `warn`, `fail`) | |
| observed | text | yes | `<= 500` | no PII; counts and IDs only |
| expected | text | yes | `<= 500` | |
| details | jsonb | yes | zod `DqDetails.v1` | |
| recorded_at, recorded_by | — | no | | |

UK (`computation_id`, `check_key`). Trigger `data_quality_results__append_only`.

#### ledger.metric_values

Raw computed values, one row per (computation, scope, component). Class: append-only ledger (frozen rows are part of the quarter snapshot). Scope: **staff-only and system**; anon and lab roles have no policy (C15). Tenant column present for project and lab scopes. Retention: as its computation.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `mvl` |
| computation_id | uuid | no | FK | |
| metric_definition_id | uuid | no | FK | denormalised for reads |
| definition_version_id | uuid | no | FK | |
| scope_type | text | no | scope_type enum | |
| scope_key | text | no | `network` → `'all'`; `field` → field typed ID; `region_group` → code; `level` → level code; `panel` → panel typed ID; `project` → project typed ID | |
| lab_org_id | uuid | yes | required when `scope_type in ('project','lab')` (check) | `tenant:confidential` |
| project_id | uuid | yes | required when `scope_type = 'project'` | |
| period_type, period_start, period_end, as_of | — | no | copied from the computation | |
| component | text | no | must exist in the version's `components` | `value` for single-component metrics |
| value_kind | text | no | value_kind enum | |
| value_int | bigint | yes | exactly one of `value_int`, `value_dec` non-null unless `not_applicable` | counts, bps, minor units, seconds |
| value_dec | numeric(18,6) | yes | | agreement coefficients, ratios of times, fractional days |
| currency | char(3) | yes | required for money kinds; `~ '^[A-Z]{3}$'` | always `ledger.reporting_currency` at v1 |
| ci_low_dec, ci_high_dec | numeric(18,6) | yes | | 95% CI where the method defines one |
| n | int | no | `>= 0` | count of `privacy_unit` behind the value |
| n_secondary | int | yes | | e.g. raters for an agreement coefficient, lines for LG-LATE-COMP |
| max_contributor_share_bps | int | yes | 0–10000 | for dominance checks on sums |
| distinct_contributors | int | no | `>= 0` | distinct practitioners behind the cell (equals `n` when `privacy_unit = 'practitioner'`) |
| max_single_tenant_n | int | yes | `<= n` | largest single-tenant share of `n`, for the cross-audience differencing rule (§4.3 rule 7) |
| public_disclosure | text | no | disclosure enum | result of §4.3 for the public audience |
| lab_disclosure | text | no | disclosure enum | result of §4.3 for the lab audience |
| recorded_at, recorded_by | — | no | | |

UK `uq_metric_values__cell` (`computation_id`, `scope_type`, `scope_key`, `component`). Indexes: `ix_metric_values__metric__scope__period` (`metric_definition_id`, `scope_type`, `scope_key`, `period_type`, `period_end desc`); `ix_metric_values__lab_org_id__project_id` partial where `lab_org_id is not null`. Trigger `metric_values__append_only`. PII: none direct; `lab_org_id` tagged `tenant:confidential`.

#### ledger.audience_figures

Suppressed, audience-ready projection for live audiences (`public_live`, `lab_project`, `staff` tiles). Class: projection (rebuilt by each computation run; may be truncated and rebuilt from `metric_values`). Scope: by audience (public rows to anon; lab rows by tenant; staff rows to staff). Retention: replaced on rebuild.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| audience | text | no | check in (`public_live`, `lab_project`, `staff`) | |
| metric_definition_id, definition_version_id | uuid | no | FK | |
| source_metric_value_id | uuid | no | FK `metric_values(id)` | provenance |
| scope_type, scope_key | text | no | | |
| lab_org_id | uuid | yes | required when `audience = 'lab_project'` | tenant |
| project_id | uuid | yes | required when `audience = 'lab_project'` | composite FK not possible across schemas; validated by the computation function |
| period_type, period_start, period_end, as_of | — | no | | |
| component | text | no | | |
| state | text | no | check in (`live`, `suppressed`, `not_applicable`) | |
| suppression_reason | text | yes | disclosure enum minus `ok`; required when `suppressed` | |
| value_int, value_dec, currency, ci_low_dec, ci_high_dec | — | yes | **all null when `state = 'suppressed'`** (check `ck_audience_figures__suppressed_has_no_value`) | |
| n | int | yes | null when suppressed (UI shows "fewer than k") | |
| display_mode | text | no | check in (`value`, `band`); default `value` | LG-PAY-SHARE per D-32 |
| band_label | text | yes | required when `display_mode = 'band'` | e.g. "55–65%" |
| refreshed_at | timestamptz | no | | |

UK (`audience`, `metric_definition_id`, `scope_type`, `scope_key`, `period_type`, `period_start`, `component`). Index `ix_audience_figures__lab_org_id__project_id`.

#### ledger.quarter_freezes

The quarterly freeze aggregate. Class: mutable aggregate until `frozen`, then immutable (trigger `quarter_freezes__immutable_when_frozen`). Scope: staff-only; the published hashes are public through `publications`. Retention: permanent.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `qfz` |
| quarter | text | no | UK; `~ '^[0-9]{4}-Q[1-4]$'` | |
| period_start, period_end | date | no | | UTC |
| status | text | no | check in (`open`, `computing`, `in_review`, `frozen`) | §3.5 |
| settle_on | date | no | `period_end` + `C6.freeze_settle_business_days` | earliest freeze computation date |
| due_on | date | no | `period_end` + `C6.freeze_due_business_days` | A-01 "upcoming irreversible events" |
| method_version_id | uuid | yes | FK; set at `computing` | |
| current_run_id | uuid | yes | FK `platform.job_runs(id)` | the freeze computation run under review; sign-offs bind to it |
| as_of | timestamptz | yes | set at `computing` | |
| check_all_metrics_present | boolean | no | default false | checklist item (C6) |
| check_dq_blocking_passed | boolean | no | default false | |
| check_breaches_explained | boolean | no | default false | every SLA breach in the period has a reason (26) |
| check_definitions_noted | boolean | no | default false | every version change in the quarter has a change note |
| check_shortfalls_written | boolean | no | default false | every missed target has an approved shortfall note |
| snapshot_sha256 | char(64) | yes | set at `frozen` | hash of canonical JSON of all raw freeze values |
| public_snapshot_sha256 | char(64) | yes | set at `frozen` | hash of canonical JSON of the post-suppression public figures |
| frozen_at, frozen_by | timestamptz, uuid | yes | | |
| decision_record_id | uuid | yes | FK | `LEDGER/freeze` |
| created_at, created_by, updated_at, updated_by, lock_version | — | no | | |

Canonical JSON: keys sorted, numbers as decimal strings, one object per value ordered by (`metric key`, `scope_type`, `scope_key`, `component`, `period_start`), UTF-8, no whitespace. The serialiser is a pure function in `domain/` shared by freeze, publication and verification.

#### ledger.freeze_signoffs

Sign-offs by Data, Legal and Finance (A-26 "Freeze quarter (Data + Legal + Finance)"). Class: append-only ledger. Scope: staff-only. Retention: permanent.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| quarter_freeze_id | uuid | no | FK | |
| computation_run_id | uuid | no | FK `platform.job_runs(id)` | a recompute makes earlier sign-offs stale |
| signoff_role | text | no | check in (`data`, `legal`, `finance`) | mapped to staff roles `data_owner`, `legal_approver`, `finance_approver` |
| user_id | uuid | no | FK `iam.users(id)` | |
| decision | text | no | check in (`approved`, `rejected`) | |
| comment | text | yes | `<= 2000`; required when `rejected` | staff-only, no PII by policy (lint for emails/names is best effort) |
| recorded_at, recorded_by | — | no | | |

UK (`quarter_freeze_id`, `computation_run_id`, `signoff_role`, `recorded_at`); `uq_freeze_signoffs__user_per_run` (`quarter_freeze_id`, `computation_run_id`, `user_id`) where `decision = 'approved'` — one person cannot approve in two roles for the same run. Trigger `freeze_signoffs__append_only`.

#### ledger.shortfall_notes

"Where we fell short" (M-20 §5): mandatory for every metric that missed its target in the quarter. Class: mutable while `draft`; immutable once its freeze is `frozen` (trigger). Scope: public after publication. Retention: permanent.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| quarter_freeze_id | uuid | no | FK | |
| metric_definition_id | uuid | no | FK | UK (`quarter_freeze_id`, `metric_definition_id`) |
| status | text | no | check in (`draft`, `approved`) | |
| body_md | text | no | `<= 2000`; lint: no digits outside `{{figure:LG-…}}` tokens and dates; banned words | "On-time payment was {{figure:LG-ONTIME}}. Two pay runs in February were a day late …" |
| what_changes | text | no | `<= 1000` | the remediation sentence |
| author_id, approved_by | uuid | no / yes | approver ≠ author | approver role `legal_approver` or `data_owner` |
| approved_at | timestamptz | yes | | |
| created_at, created_by, updated_at, updated_by, lock_version | — | no | | |

#### ledger.publications

One per quarter: the public report. Class: mutable aggregate (status, revision), artefacts are append-only children. Scope: public when `published`. Retention: permanent.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `pub` |
| quarter_freeze_id | uuid | no | FK, UK | |
| quarter | text | no | UK | archive route `/ledger/2027-q1` |
| status | text | no | check in (`preparing`, `ready`, `scheduled`, `published`) | §3.6 |
| revision_no | int | no | default 1; increments per published restatement | |
| method_version_id | uuid | no | FK | |
| audit_status | text | no | check in (`unaudited`, `audited`); default `unaudited` | gated by C6 in A-27; "Audited by …" only when 25 says so |
| auditor_name | text | yes | required when `audited` | |
| publish_at | timestamptz | yes | required when `scheduled` | embargo support (D-64) |
| published_at, published_by | timestamptz, uuid | yes | | |
| decision_record_id | uuid | yes | FK | `LEDGER/publish` |
| created_at, created_by, updated_at, updated_by, lock_version | — | no | | |

#### ledger.publication_artifacts

Files rendered for a publication revision. Class: append-only ledger. Scope: public for `published` publications. Retention: permanent.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| publication_id | uuid | no | FK | |
| revision_no | int | no | | |
| kind | text | no | check in (`csv`, `method_pdf`, `snapshot_json`, `signature`) | |
| signing_key_ref | text | yes | FK `platform.signing_keys(key_ref)`; not null when `kind = 'signature'` | Per `35` R-079 |
| file_id | uuid | no | FK `platform.files(id)` | public assets go to R2 `public/ledger/<quarter>/r<rev>/…` |
| sha256 | char(64) | no | | |
| recorded_at, recorded_by | — | no | | |

UK (`publication_id`, `revision_no`, `kind`). Trigger `publication_artifacts__append_only`.

#### ledger.published_figures

The public, post-suppression figures of a publication revision. Class: append-only ledger. Scope: public (`anon`) for published publications. Retention: permanent.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| publication_id | uuid | no | FK | |
| revision_no | int | no | | first revision in which this row is current |
| metric_definition_id, definition_version_id | uuid | no | FK | |
| metric_value_id | uuid | no | FK `metric_values(id)` | not readable by anon; provenance for staff |
| scope_type, scope_key, period_type, period_start, period_end, as_of, component | — | no | | |
| state | text | no | check in (`published`, `suppressed`, `not_applicable`, `restated`) | `restated` marks the superseding row |
| suppression_reason | text | yes | required when `suppressed` | |
| value_int, value_dec, currency, ci_low_dec, ci_high_dec, n | — | yes | all null when `suppressed` | |
| supersedes_id | uuid | yes | FK self | set on restatement rows |
| restatement_id | uuid | yes | FK | |
| recorded_at, recorded_by | — | no | | |

UK `uq_published_figures__cell_rev` (`publication_id`, `metric_definition_id`, `scope_type`, `scope_key`, `component`, `revision_no`). Index `ix_published_figures__metric__scope` (`metric_definition_id`, `scope_type`, `scope_key`, `period_end desc`). Trigger `published_figures__append_only`. The current figure for a cell is the row with the highest `revision_no`.

#### ledger.restatements

A correction of a published figure (M-20 "restated" state, change log). Class: mutable aggregate (two-person workflow); effects are append-only rows. Scope: public once `published`. Retention: permanent.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `rsm` (R-018) |
| metric_definition_id | uuid | no | FK | |
| quarter_freeze_id | uuid | no | FK | the quarter corrected |
| publication_id | uuid | no | FK | |
| status | text | no | check in (`proposed`, `approved`, `published`, `rejected`) | §3.7 |
| cause | text | no | check in (`source_correction`, `late_records`, `computation_defect`, `definition_defect`) | |
| reason_public | text | no | `<= 2000`; same lint as shortfall notes | shown with the asterisk |
| old_published_figure_ids | uuid[] | no | non-empty | |
| recomputation_id | uuid | yes | FK `metric_computations(id)` (`kind = 'restatement'`) | |
| proposed_by | uuid | no | FK `iam.users` | `data_owner` |
| decided_by | uuid | yes | ≠ `proposed_by` | `legal_approver` |
| decided_at | timestamptz | yes | | |
| rejection_reason | text | yes | required when `rejected` | |
| decision_record_id | uuid | yes | FK | `LEDGER/restate` |
| published_at | timestamptz | yes | | |
| created_at, created_by, updated_at, updated_by, lock_version | — | no | | |

#### ledger.metric_consumers

Where each metric renders (A-26 "Consumers list", M-21 §6). Class: projection, rebuilt on every deploy from the build manifest. Scope: public (M-21 lists pages) for published metrics; staff otherwise. Retention: replaced on rebuild; history in git.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| metric_definition_id | uuid | no | FK | |
| page_id | text | no | blueprint ID `~ '^(M|E|W|L|A|S)-[0-9]{2}$'` or `email:<template_key>` | |
| component | text | no | e.g. `LedgerFigure`, `QualityFigure`, `LedgerStrip`, `CommitmentTile` | |
| surface | text | no | check in (`marketing`, `app`, `workspace`, `labs`, `ops`, `email`, `content`) | |
| source | text | no | check in (`code`, `mdx`, `template`) | |
| release | text | no | git SHA | |
| is_active | boolean | no | | |

UK (`metric_definition_id`, `page_id`, `component`, `source`).

#### ledger.project_ledger_exports

Signed exports of a project Ledger (L-18 primary action). Class: append-only ledger. Scope: tenant. Retention: SOW retention date of the project (then deleted by `app_retention` with the project's tenant content, receipt kept).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `ple` |
| lab_org_id | uuid | no | | tenant |
| project_id | uuid | no | | validated through `labs.GetProject` |
| period_type, period_start, period_end | — | no | | |
| format | text | no | check in (`csv`, `pdf`) | |
| file_id | uuid | no | FK `platform.files(id)`; path `t/<lab_org_id>/ledger/project_ledger_exports/<id>/…` | |
| sha256 | char(64) | no | | |
| signature | text | no | base64 Ed25519 over `sha256` | verifiable with the key published on L-20 |
| signing_key_ref | text | no | FK `platform.signing_keys(key_ref)` (kernel table, allowed by `35` R-021, R-079) | Key used; replaces the free-text `signing_key_id` |
| requested_by | uuid | no | FK `iam.users` | |
| recorded_at, recorded_by | — | no | | |

Trigger `project_ledger_exports__append_only`. Every export also writes `platform.audit_log` (mirrored to L-19).

### 2.3 Metric catalogue (initial definitions, version 1)

The blueprint list (M §0.6) is canonical for keys. Each row becomes a `metric_definitions` row plus a version-1 `metric_definition_versions` row before v1 launch; text here is the draft `plain_definition` for Data, Legal and Finance review. Source views follow §8.2. "Pub k" is the public k for the privacy unit (§2.4).

| Key | Metric | Components (value kind) | Numerator / rule | Denominator / population | Privacy unit · Pub k | Scopes | Target | Proves |
|---|---|---|---|---|---|---|---|---|
| LG-ACTIVE | Practitioners paid in the last 30 days | `value` (count) | Distinct practitioners with ≥ 1 pay line `paid` in (`period_end` − 29 d, `period_end`] | — | practitioner · 30 | network, field, region_group, level | none | C6 |
| LG-OFFERED | Share of available panel members offered work | `value` (ratio_bps) | Members with ≥ 1 offer sent or ≥ 1 brief reserved in the week | Practitioners with an `admitted` panel membership during the week who had not paused looking for work (see Q-20.4) | practitioner · 30 | network, field, region_group | none | C6, C7 |
| LG-HRS-MED | Median paid hours per active practitioner per week | `value` (seconds) | Median over practitioner-weeks of paid seconds | Practitioner-weeks with > 0 paid seconds | practitioner · 30 | network, field, level | none | C6 |
| LG-PAY-MED | Median realised hourly pay, including all required time | `value` (money_minor_per_hour) | Per practitioner: Σ amount of work-time and per-unit lines incl. qualification, training, calibration and Referee review lines, excluding wind-down, referral, late credit and adjustments; converted at each run's locked FX | ÷ Σ paid seconds of the same lines (unpaid required time counts in the denominator); median across practitioners with ≥ `ledger.pay_med_min_paid_seconds` | practitioner · 30 | network, field, region_group, level, engagement_length_band | none | C6, C1, C17 |
| LG-PAY-RANGE | Interquartile range of realised hourly pay | `p25`, `p75` (money_minor_per_hour) | As LG-PAY-MED, 25th and 75th percentiles | As LG-PAY-MED | practitioner · 30 | field | none | C6, C17 |
| LG-TTFE | Median days from application to first paid engagement | `value` (days) | Days from `vetting.application.started` to the first `paid` pay line on a placement | Practitioners whose first paid placement line was paid in the period | practitioner · 30 | network, field | none | C6, C7 |
| LG-WAIT | Expected wait to first brief, per panel | `value` (days) | Published expected wait (14) | — (forecast) | — · n/a | panel | none | C7 |
| LG-ONTIME | Share of pay runs paid on the published date | `value` (ratio_bps) | Pay runs whose payouts were all `sent` by the cycle's scheduled pay date (rail delays count, D-28 recommendation) | Pay runs scheduled in the period | pay_run · 1 | network | ≥ 10000 | C5 |
| LG-LATE-COMP | Late-payment compensation paid | `amount` (money_minor), `lines` (count) | Σ and count of `late_credit` lines paid in the period | — | practitioner · 30, dominance | network | none | C5 |
| LG-QUAL-PAID | Share of required qualification, training and calibration time paid | `value` (ratio_bps) | Paid seconds on lines for those subjects | Logged seconds on those work sessions, up to the published cap | practitioner · 30 | network, field | ≥ 10000 | C1 |
| LG-EST-ACT | Actual ÷ estimated time on required steps | `value` (coefficient) | Median of logged seconds ÷ estimate midpoint per completed required step | Completed qualification, training and calibration sessions | practitioner · 30 | network, field | none | C1 |
| LG-NOTICE | Notice-period compliance | `value` (ratio_bps) | Ended placements with notice days given ≥ placement notice days, or with a wind-down line equal to the calculation | Placements ended in the period | practitioner · 30 | network, field | ≥ 10000 | C2 |
| LG-REMOVALS | Account restrictions | `count` (count), `rate_per_1000` (coefficient) | Restrictions imposed in the period, by scope and interim/final | ÷ LG-ACTIVE at period end × 1000 | practitioner · 30 | network | none | C4 |
| LG-APPEALS | Reviews requested, decided within SLA, reversed | `requested` (count), `decided_in_sla` (ratio_bps), `reversed` (ratio_bps) | Appeals submitted; decided before `SLA-APPEAL` due without breach; outcome `overturned` or `partly_upheld` | Appeals decided in the period (for the two shares) | case · 30 | network | `decided_in_sla` ≥ `C4.appeal_sla_target_bps` | C4 |
| LG-RATE-CHG | Mid-engagement rate reductions | `value` (count) | Locked-rate decreases recorded on placements | — | engagement · 1 | network | = 0 | C3 |
| LG-IAA | Project-level inter-rater agreement vs expert ceiling, labelled "agreement coefficient (α)" under method `AGR-1` (κ only where Cohen's or Fleiss' κ is the statistic computed; a method change is a new method version, never a relabel; per `35` R-013) | `median_coefficient`, `median_ceiling` (coefficient) | Median across projects of the latest project-scope agreement snapshot in the period | Projects in production with a snapshot | project · `C6.public_min_projects` | network, field | none | C16 |
| LG-GOLD | Reference-verdict accuracy, median by project | `value` (ratio_bps) | Median across projects of reference accuracy | Projects with a published gold set | project · `C6.public_min_projects` | network, field | none | C16 |
| LG-REF-REV | Referee review challenge and reversal rates | `challenged` (ratio_bps), `reversed` (ratio_bps) | Reviews challenged ÷ reviews decided; challenge decisions `revised` or `overturned` ÷ challenges decided | As stated | case · 30 | network, field | none | C10 |
| LG-SECTOR | Engagements with client sector disclosed at start | `value` (ratio_bps) | Engagements opened with a sector label | Engagements opened in the period | engagement · 1 | network | ≥ 10000 | C13 |
| LG-CRED-VER | Listed credentials verified against a primary record | `value` (ratio_bps) | Credentials `verified` by `registry_api`, `registry_manual` or `issuer_email` | Credentials displayed on profiles or lab views at period end | practitioner · 30 | network, field | none | C16 |

Registered additions (needed by A-01, L-01, L-18, E-53, A-26; not in M §0.6). **Registered by `35` R-016** (Q-20.2): `LG-*` is the only ID scheme and A-26's `LED-*` examples map 1:1 to these keys. `LG-APP-SLA`, `LG-CHAL-SLA` and `LG-HOLD-AGED` ship at MVP as `live_internal` for A-01 tiles; the rest follow their owners' milestones. The last four rows are 34's keys (`34` §8.3, §8.4):

| Key | Metric | Components | Rule | Privacy unit · k | Audiences | Proves |
|---|---|---|---|---|---|---|
| LG-APP-SLA | Applications decided within SLA | `value` (ratio_bps) | Applications decided before `SLA-APP-DECIDE` due without breach ÷ decided | case · 30 | staff, public_quarterly | C8 |
| LG-CHAL-SLA | Challenges decided within SLA | `value` (ratio_bps) | As above with `SLA-CHALLENGE` | case · 30 | staff, public_quarterly | C10 |
| LG-HOLD-AGED | Holds older than their review SLA | `value` (count) | Open holds whose `SLA-HOLD-REVIEW` is breached at as-of | case · 1 (staff only) | staff | C5 |
| LG-RULE-GRACE | Standard changes with full notice and grace | `value` (ratio_bps), `urgent_releases` (count) | Share of releases with at least the minimum grace (releases effective with grace ≥ minimum ÷ releases effective); count of urgent releases. E-24 copy cites this metric for Rule Lock (per `35` R-029) | engagement · 1 | staff, lab_project, public_quarterly | C3 |
| LG-DLV-ONTIME | On-time delivery rate | `value` (ratio_bps) | Batches `delivered` by the scheduled date (21) ÷ batches due | batch · 1 | lab_project, staff | C6 |
| LG-DLV-REWORK | Rework at our cost | `value` (ratio_bps) | Batches with rework requested ÷ batches delivered | batch · 1 | lab_project, staff | C16 |
| LG-PAY-SHARE | Practitioner pay share of project spend | `value` (ratio_bps) | Practitioner pay lines on the project ÷ invoiced amount (13) | project · 1 | staff (internal, per `35` R-029); lab_project value or band only once D-32 decides | C17 |
| LG-ITEMS-ACC | Items accepted | `value` (count) | Items in accepted batches | item · 1 | lab_project, staff | — |
| LG-SUPPORT-SLA | First human reply within SLA | `value` (ratio_bps) | Tickets with a human reply before `SLA-SUPPORT-HUMAN` due ÷ tickets | case · 30 | public_live, staff | — (no commitment tag: the support SLA has no C-ID, Ops §0.4; per `35` R-017). The contrast line "a human answers when you write in" is a `copy_gate` that goes live only when A-27 signs the `SLA-SUPPORT-HUMAN` target and this metric is `live_internal` |
| LG-TTFD | Time to first delivery | `median`, `p25`, `p75` (days) | Days from SOW signature to first `delivered` batch | project · `C6.public_min_projects` | public_live (L-01 empty state, after 10 completed projects), staff | — |
| LG-DELETE-ONTIME | Deletions on time | `value` (ratio_bps), `oldest_overdue` (days) | Share of due retention candidates deleted within `platform.retention_max_lag_days`; age of the oldest overdue candidate (`platform.rv_deletion_receipts`) | case · 1 (staff only) | staff (public from v1 per `34` Q-34-7) | C15 |
| LG-EXPORT-ONTIME | Data exports on time | `value` (ratio_bps) | E-49 exports ready by `due_at` ÷ exports due (`iam.rv_data_export_requests`) | case · 30 | staff (public from v1 per `34` Q-34-7) | C15 |
| LG-PRESS-FORWARDED | Press requests forwarded in time | `value` (ratio_bps) | Press requests forwarded to opted-in practitioners within the stated time ÷ requests received (`content.rv_press_requests`) | case · 1 (staff only) | staff | C21 (the C21 metric, per `35` R-017) |
| LG-LEVELS | Practitioners per level | `count` per level (count) | Practitioners holding each level at period end (headline level, `record.rv_levels`) | practitioner · 30 | staff, public_quarterly (M-08 counts) | C18 |

Project Ledger (L-18) renders, for `scope_type = 'project'`: LG-HRS-MED, LG-PAY-SHARE (internal at MVP; shown to the lab only once D-32 decides value or band, `35` R-029), LG-PAY-MED, LG-NOTICE, LG-RATE-CHG, LG-RULE-GRACE, LG-REMOVALS (`count` only), LG-APPEALS, LG-ONTIME (as the practitioner-weighted variant over this project's practitioners, Q-20.5), LG-DLV-ONTIME, LG-DLV-REWORK, and the quality figures (agreement vs ceiling, reference accuracy, reversal rate) read from 16's project snapshots through the same contract.

### 2.4 Parameters

All N values are versioned parameters (`00` §12.3). C6-prefixed values live in `ops.commitment_parameters` (25); the rest in `platform.config_parameters` (26). Values are proposals **[assumption]** until signed off.

| Parameter | Proposed value | Used by |
|---|---|---|
| `C6.public_min_n` | 30 | k for person-based privacy units (`practitioner`, `case`) in public audiences (M-20 §7) |
| `C6.public_min_projects` | 3 | k for `project` privacy unit in public audiences, so one client's agreement coefficient can never be read off the network median |
| `ledger.project_min_n` | 5 | k for person-based units in lab audiences (L-18, `00` §4) |
| `ledger.nonperson_min_n` | 1 | k for `pay_run`, `item`, `batch`, `engagement` units (n still shown) |
| `ledger.dominance_max_share_bps` | 5000 | money sums suppressed when one practitioner contributes more than this share |
| `ledger.reporting_currency` | `USD` | conversion target, using each pay run's locked FX (17) |
| `ledger.pay_med_min_paid_seconds` | 18000 | minimum paid time in the period for inclusion in LG-PAY-MED/RANGE |
| `C6.freeze_settle_business_days` | 10 | wait after quarter end before the freeze computation |
| `C6.freeze_due_business_days` | 20 | freeze due date (A-01, reminders) |
| `C6.publish_due_business_days` | 25 | publication due date |
| `ledger.stale_after_days` | 120 | Ledger figure "Older than one quarter" state (M §0.2) |
| `ledger.live_value_retention_days` | 35 | purge of `live` and `project` computations |
| `ledger.computation_timeout_ms` | 60000 | `statement_timeout` per metric function |
| `ledger.signoff_reminder_business_days` | 3 | reminder before `due_on` |

---

## 3. State machines

### 3.1 Metric definition (`metric_definitions.status`)

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> live_internal : ApproveDefinitionVersion first version / activate v1 at effective quarter
  live_internal --> published : PublishMetric [legal and data approval, method version published] / DR LEDGER-definition
  live_internal --> retired : RetireMetric [reason] / DR
  published --> retired : RetireMetric [reason, successor or explanation, two-person] / DR, change log entry
  retired --> [*]
```

| From | To | Command or event | Guard | Side effects (writes, events, DR, SLA clock, notifications) |
|---|---|---|---|---|
| draft | live_internal | `ApproveDefinitionVersion` (first version) | Version 1 approved by two people | `current_version_id` set when the version activates; computed for staff only; `ledger.metric_definition.revised` |
| live_internal | published | `PublishMetric` | Version is `active`; the method version naming it is `published`; data_owner + legal_approver | DR `LEDGER/publish_metric`; `first_published_quarter` = next freeze quarter; from then on, freeze requires it (C6) |
| live_internal | retired | `RetireMetric` | Reason | DR; never computed again |
| published | retired | `RetireMetric` | Reason; successor or a published explanation; data_owner + legal_approver; not during a quarter whose freeze is `in_review` | DR `LEDGER/retire`; the next publication still contains the retired metric for the quarter in which it was published last; M-21 shows "retired" with last value and successor |

There is no transition back from `published` to `live_internal`: a published metric can only be retired in public, never quietly unpublished (C6 "we don't drop a metric because it's unflattering").

### 3.2 Metric definition version (`metric_definition_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> in_review : SubmitDefinitionVersion [function installed, hash computed, dry run passed]
  in_review --> draft : ReturnDefinitionVersion [reason]
  in_review --> approved : ApproveDefinitionVersion [two different approvers] / DR
  approved --> active : ActivateDefinitionVersion [effective quarter started] / previous version superseded
  active --> superseded : ActivateDefinitionVersion of newer version / dual run if mid quarter
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| draft | in_review | `SubmitDefinitionVersion` | `computation_ref` installed by migration; `query_sha256` matches `pg_get_functiondef`; a `dry_run` computation succeeded; `change_note` present if `version_no > 1` | Row becomes immutable (trigger) |
| in_review | draft | `ReturnDefinitionVersion` | Reason | A new draft row is created as a copy (immutability preserved); the returned row is marked `superseded` with `change_note` "returned" |
| in_review | approved | `ApproveDefinitionVersion` | `approved_by` ≠ `second_approver_id`; roles data_owner and (legal_approver or finance_approver for pay metrics) | DR `LEDGER/definition`; `ledger.metric_definition.revised` |
| approved | active | `ActivateDefinitionVersion` (job at quarter start, or immediately if `effective_from_quarter` is current) | Effective quarter has started | Previous `active` version → `superseded`; if activation is mid-quarter, the previous version's `superseded_after_quarter` = current quarter so both are computed and published with a method note (A-26 state) |
| active | superseded | as above | — | Consumers notified via event; 23 revalidates M-21 |

Note on "returned": because a version is immutable from `in_review`, returning it to the author creates a fresh `draft` (`version_no` + 1) and closes the returned row as `superseded`. The diagram's `in_review --> draft` edge denotes that net effect.

### 3.3 Method version (`method_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> in_review : SubmitMethodVersion [lint passes]
  in_review --> published : PublishMethodVersion [data owner and legal approver] / DR, render PDF
  published --> superseded : PublishMethodVersion of newer version
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| draft | in_review | `SubmitMethodVersion` | Banned-word lint, token lint (no hand-typed figures or parameters) | Immutable |
| in_review | published | `PublishMethodVersion` | Two-person (data_owner + legal_approver) | DR `LEDGER/method`; PDF rendered to `public/ledger/method/v<N>.pdf`; event `ledger.metric_definition.revised` with `method_version_id` (one event type for all methodology changes) |
| published | superseded | `PublishMethodVersion` (newer) | — | Old PDF stays at its URL |

### 3.4 Metric computation (`metric_computations.status`)

Rows are inserted with their final status (§2.2), so the machine describes the outcome classification of a run.

```mermaid
stateDiagram-v2
  [*] --> running : ComputeMetrics job step starts
  running --> succeeded : all blocking checks pass / values written, audience figures rebuilt
  running --> checks_failed : a blocking check fails / values written but not projected
  running --> failed : hash mismatch, timeout or SQL error / no values written
  succeeded --> [*]
  checks_failed --> [*]
  failed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| running (job state) | succeeded | `ComputeMetrics` | Hash matches; all `blocking` checks pass | Insert computation, values, DQ results; rebuild `audience_figures` for the version; `ledger.metric_computation.completed` |
| running | checks_failed | `ComputeMetrics` | A `blocking` check fails | Values kept for inspection (A-26) but **not projected**; the previous live projection stays with its older `as_of` (honest state); event with `status = checks_failed`; ops alert |
| running | failed | `ComputeMetrics` | Hash mismatch (`LEDGER.QUERY_HASH_MISMATCH`), timeout, SQL error | No values; computation row with `error_code`; Sentry alert; next scheduled run retries |

### 3.5 Quarter freeze (`quarter_freezes.status`)

```mermaid
stateDiagram-v2
  [*] --> open
  open --> computing : StartFreezeComputation [today on or after settle_on] / as_of fixed
  computing --> in_review : freeze run completes / checklist evaluated
  in_review --> computing : RecomputeFreeze [source corrected] / prior signoffs become stale
  in_review --> frozen : FreezeQuarter [checklist complete, three signoffs on current run] / hashes, DR
  frozen --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | open | `OpenQuarter` (job on the first day of each quarter) | Previous quarter exists or first quarter configured | Row with `settle_on`, `due_on` from parameters |
| open | computing | `StartFreezeComputation` (job on `settle_on`, or data_owner earlier never) | `today >= settle_on` | `as_of = now()`; `method_version_id` = latest published; Workflow `ledger.freeze_quarter` starts |
| computing | in_review | Workflow completion (`CompleteFreezeComputation`, system) | All required computations inserted (any status) | Checklist booleans evaluated; `current_run_id` set; sign-off owners notified (22) |
| in_review | computing | `RecomputeFreeze` | data_owner; reason | New `as_of`; previous sign-offs no longer count (bound to the old run) |
| in_review | frozen | `FreezeQuarter` | All five checklist booleans true; approved sign-offs for `data`, `legal`, `finance` on `current_run_id` by three distinct users, none excluded by conflict rules; no `rejected` sign-off on the current run | `snapshot_sha256`, `public_snapshot_sha256` computed; DR `LEDGER/freeze` with both hashes in the reasoning (anchored by 18's daily chain, `02` row 31); `publications` row created in `preparing`; `ledger.quarter.frozen` |

A freeze past `due_on` is not a state: it is a breach visible on A-01 and A-27 (`SLA-LEDGER-PUBLISH`, seeded by 26 for v1 per `35` R-136, Q-20.3).

### 3.6 Publication (`publications.status`)

```mermaid
stateDiagram-v2
  [*] --> preparing
  preparing --> ready : artefacts rendered and hash verified
  preparing --> preparing : render failure / retry
  ready --> scheduled : SchedulePublication [publish_at in future] / embargo
  ready --> published : PublishQuarter / DR, event
  scheduled --> published : publish_at reached / event
  scheduled --> ready : UnschedulePublication
  published --> published : Restate / revision_no plus one
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| preparing | ready | Workflow `ledger.render_publication` (`MarkPublicationReady`, system) | CSV, snapshot JSON and method PDF rendered; `published_figures` inserted; their canonical hash equals `public_snapshot_sha256` | Artefacts stored (R2 public prefix, not yet linked) |
| preparing | preparing | render failure | — | Retry with backoff; alert after 3 failures (`LEDGER.PUBLICATION_RENDER_FAILED`) |
| ready | scheduled | `SchedulePublication` | comms_editor; `publish_at > now()` | none public |
| ready | published | `PublishQuarter` | comms_editor + data_owner (two-person); C6 claimability read from 25 for the audit chip copy | DR `LEDGER/publish`; `ledger.quarter.published`; 23 revalidates M-20/M-21 and every consumer page |
| scheduled | published | job at `publish_at` (`PublishQuarter` as system on behalf of the scheduling DR) | — | as above; DR references the scheduling approval |
| published | published | `Restate` (published) | — | `revision_no` + 1; new artefacts; `ledger.metric.restated` |

### 3.7 Restatement (`restatements.status`)

```mermaid
stateDiagram-v2
  [*] --> proposed
  proposed --> approved : Restate [decider differs from proposer, recomputation succeeded] / DR
  proposed --> rejected : RejectRestatement [reason]
  approved --> published : publication revision rendered / event
  rejected --> [*]
  published --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | proposed | `ProposeRestatement` | data_owner; target figures belong to a `published` publication; cause and reason given | `restatement` computation run at a new `as_of` |
| proposed | approved | `Restate` | legal_approver ≠ proposer; recomputation `succeeded` | DR `LEDGER/restate`; new `published_figures` rows with `state = 'restated'`, `supersedes_id`; Workflow re-renders artefacts at `revision_no` + 1 |
| proposed | rejected | `RejectRestatement` | Reason | Audit only |
| approved | published | Workflow completion | Artefacts re-hash | `ledger.metric.restated`; M-20 asterisk and change log |

### 3.8 Shortfall note (`shortfall_notes.status`)

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> approved : ApproveShortfallNote [approver differs from author, lint passes]
  approved --> draft : EditShortfallNote [freeze not frozen]
  approved --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | draft | `WriteShortfallNote` | Metric missed its target in the freeze run, or author chooses to add one | — |
| draft | approved | `ApproveShortfallNote` | Approver ≠ author; lint | Re-evaluates `check_shortfalls_written` |
| approved | draft | `EditShortfallNote` | Freeze not `frozen` | Re-evaluates checklist |

---

## 4. Key workflows

### 4.1 Define or revise a metric

```mermaid
sequenceDiagram
  participant DO as Data owner A-26
  participant LED as LED commands
  participant DB as Postgres ledger schema
  participant CI as CI and migrations
  participant STD as STD RecordDecision
  participant OB as Outbox
  DO->>CI: PR adds ledger.fn_lg_x_v2 SQL function and tests
  CI->>DB: migration installs function
  DO->>LED: ReviseMetricDefinition text, components, scopes, audiences
  LED->>DB: insert version draft
  DO->>LED: SubmitDefinitionVersion
  LED->>DB: compute hash of pg_get_functiondef
  LED->>DB: dry_run computation as app_system
  alt dry run fails or hash missing
    LED-->>DO: PRECONDITION LEDGER.DRY_RUN_FAILED with check list
  else ok
    LED->>DB: status in_review, row immutable
  end
  DO->>LED: ApproveDefinitionVersion by second approver
  rect rgb(235,235,235)
    note over LED,OB: one transaction
    LED->>DB: status approved, approvers
    LED->>STD: RecordDecision LEDGER/definition
    LED->>OB: ledger.metric_definition.revised
  end
```

1. The computation is code: a `stable`, `security invoker` SQL function `ledger.fn_<key>_v<N>(p_period_type, p_period_start, p_period_end, p_as_of)` returning `setof ledger.metric_result` (`scope_type`, `scope_key`, `lab_org_id`, `project_id`, `component`, `value_int`, `value_dec`, `currency`, `ci_low_dec`, `ci_high_dec`, `n`, `n_secondary`, `max_contributor_share_bps`, `distinct_contributors`, `max_single_tenant_n`). It reads only the `source_views` it declares (a CI test parses the function body and compares).
2. `ReviseMetricDefinition` creates a `draft` with `version_no` + 1; text fields are linted (banned words, glossary terms).
3. `SubmitDefinitionVersion` stores `query_sha256` and runs a `dry_run` computation over the last full quarter; it fails with `LEDGER.DRY_RUN_FAILED` and the failing checks.
4. `ApproveDefinitionVersion` is two-person and consequential (changes a Ledger figure, `00` §12.1): one transaction writes the status, the DR and the outbox event.
5. Activation is a job at the start of `effective_from_quarter`; mid-quarter activation (urgent defect) sets dual-run on the old version.

### 4.2 Computation run (live, checkpoint, project, freeze)

```mermaid
flowchart TB
  S["Trigger: cron or freeze Workflow"] --> P["Select versions to compute<br/>status active, or superseded with dual run<br/>audience and cadence filter"]
  P --> H{"Function hash equals<br/>query_sha256?"}
  H -->|"no"| F1["Insert computation failed<br/>LEDGER.QUERY_HASH_MISMATCH<br/>alert, no values"]
  H -->|"yes"| R["Read-only transaction as app_system<br/>statement_timeout<br/>call fn with period and as_of"]
  R -->|"error or timeout"| F2["Insert computation failed<br/>retry next schedule"]
  R --> D["Compute input digest<br/>ordered pre-aggregation rows"]
  D --> Q["Run data-quality checks<br/>blocking and warning"]
  Q --> X["Disclosure control<br/>public and lab verdict per cell"]
  X --> W["Write transaction as writer_ledger<br/>computation, values, DQ results"]
  W --> B{"Any blocking check failed?"}
  B -->|"yes"| CF["Status checks_failed<br/>do not project<br/>event and ops alert"]
  B -->|"no"| PR["Rebuild audience_figures<br/>for this version and period"]
  PR --> EV["Outbox ledger.metric_computation.completed"]
```

1. The job (`ledger.compute_live_metrics` etc., §7) opens a **read-only** transaction as `app_system` (cross-tenant reads through `to app_system` policies on source tables, `00` §5.2). No external call happens inside it.
2. Before calling the function the job checks `sha256(pg_get_functiondef(...)) = query_sha256`; a mismatch is a hard failure (a migration changed a function without a new version).
3. The function filters every source row by `recorded_at <= p_as_of` (reporting views must expose it, §8.2), which makes a re-run at the same `as_of` return identical results.
4. Data-quality checks (catalogue, each `blocking` unless noted): `source_nonempty`; `period_closed` (all pay cycles ending in the period are `closed`, from `pay.rv_pay_cycles`); `reconciles_with_owner_total` (Σ amount in the view equals 17's control total for the period, tolerance 0); `currency_present`; `fx_locked` (every converted amount has a locked run FX); `breaches_explained` (every `platform.rv_sla_clock_history` breach in the period has an explanation, blocking for freeze runs only); `n_stable_vs_last_run` (warning when n moves > 20% between consecutive live runs); `no_future_rows` (no event time after `as_of`).
5. `input_digest_sha256` = SHA-256 over the canonical serialisation of the function's pre-aggregation rows, returned by a companion function `ledger.fn_<key>_v<N>_inputs` that emits per-unit tuples (pseudonymous IDs and measures). It lets an auditor confirm a replay used the same inputs without the Ledger storing per-person data.
6. Disclosure control (§4.3) runs in pure TypeScript (`domain/disclosure.ts`) over the result set.
7. The write transaction uses `writer_ledger`; projection rebuild replaces rows for (audience, metric, period) atomically (`delete … where` + `insert` inside one transaction; the table is a projection, so this is allowed).

### 4.3 Disclosure control (k-thresholds, complementary and dominance suppression)

```mermaid
flowchart TB
  C["Result cells for one version, period and component"] --> A1{"Audience allowed<br/>by version audiences?"}
  A1 -->|"no"| NA["disclosure not_applicable"]
  A1 -->|"yes"| K{"n below k for audience<br/>and privacy unit?"}
  K -->|"yes"| S1["below_min_n"]
  K -->|"no"| DM{"Money sum and top<br/>contributor share above limit?"}
  DM -->|"yes"| S2["dominance"]
  DM -->|"no"| OK["ok"]
  S1 --> CS["Complementary pass<br/>per breakdown and per nested period"]
  S2 --> CS
  OK --> CS
  CS --> R1{"Additive metric and exactly one<br/>suppressed cell in a breakdown<br/>whose total is published?"}
  R1 -->|"yes"| S3["suppress next smallest cell<br/>complementary"]
  R1 -->|"no"| R2{"Nested periods: published parent<br/>minus published children<br/>between 1 and k minus 1?"}
  R2 -->|"yes"| S4["suppress parent or smallest child<br/>complementary"]
  R2 -->|"no"| DONE["Write verdicts to metric_values"]
  S3 --> DONE
  S4 --> DONE
```

Rules (all pure functions with property-based tests):

1. **k by audience and privacy unit.** Public: `C6.public_min_n` for `practitioner` and `case`, `C6.public_min_projects` for `project`, `ledger.nonperson_min_n` otherwise. Lab: `ledger.project_min_n` for person units, 1 otherwise. Staff: no suppression (staff already hold the underlying data under their grants), but the staff UI still flags small n.
2. **n counts distinct contributors**, never events: 40 appeals by 12 practitioners is n = 40 cases for `case` units, but a breakdown cell whose cases come from fewer than k distinct practitioners is also suppressed (`distinct_contributors` returned by the inputs function) so one person's many cases cannot form a cell.
3. **Dominance** (money sums only, `dominance_applies`): suppress when `max_contributor_share_bps > ledger.dominance_max_share_bps`.
4. **One-dimensional breakdowns only.** Versions may list several scopes, but never a cross-tab (field × region group). This keeps the number of cells, and the differencing surface, small. A cross-tab needs a new version and Legal approval (Q-20.7).
5. **Complementary suppression in a breakdown.** For additive components (counts, sums), if a breakdown has exactly one suppressed cell and the network total is published, the next-smallest cell is also suppressed (its n may be large; the reason is `complementary`). Medians, shares and coefficients are not additive and skip this rule.
6. **Nested periods** (lab audience: month, quarter, project-to-date). For additive components, if a published parent minus the sum of its published children (or a published sibling period) leaves a remainder with 1 ≤ n < k, the parent is suppressed for that component.
7. **Cross-audience differencing.** Public figures are network-wide; lab figures are one tenant's project. For additive components, a lab can subtract its own project count or sum from the public cell and learn the remainder for everyone else. The public cell is therefore suppressed (`complementary`) when `n − max_single_tenant_n` lies between 1 and `C6.public_min_n − 1`, using `max_single_tenant_n` returned by the inputs function. A remainder of 0 (one tenant only) reveals nothing new to that tenant and is allowed; medians and shares are not differenced this way **[assumption: simple and testable; Data to confirm]**.
8. **Lab-specific exclusions.** LG-REMOVALS on L-18 shows `count` only, with the lab k (L-18 "count only, n ≥ 5 rule"); no restriction reasons, scopes or dates go to labs (D-19).
9. **No per-person rows to labs**, ever (C20, D-07): the lab audience receives only aggregates; per-pseudonym hours exist only in the D-07 audit export owned by 15/16, never here.

### 4.4 Quarterly freeze

```mermaid
sequenceDiagram
  participant SCH as Scheduler
  participant WF as Workflow ledger.freeze_quarter
  participant LED as LED
  participant PLT as PLT clocks and audit
  participant DO as Data owner
  participant LG as Legal approver
  participant FI as Finance approver
  participant STD as STD RecordDecision
  participant OB as Outbox
  SCH->>LED: StartFreezeComputation on settle_on
  LED->>WF: start with quarter and as_of
  loop every required metric version and scope
    WF->>LED: ComputeMetrics kind freeze
  end
  WF->>LED: CompleteFreezeComputation
  LED->>PLT: read breach explanations for period
  LED->>LED: evaluate checklist
  LED->>OB: notify sign-off owners via COM
  DO->>LED: WriteShortfallNote for missed targets
  LG->>LED: ApproveShortfallNote
  alt blocking check failed
    DO->>LED: correct source in owning module, then RecomputeFreeze
  end
  DO->>LED: SignOffFreeze data approved
  LG->>LED: SignOffFreeze legal approved
  FI->>LED: SignOffFreeze finance approved
  DO->>LED: FreezeQuarter
  rect rgb(235,235,235)
    note over LED,OB: one transaction
    LED->>LED: canonical JSON, snapshot hashes
    LED->>STD: RecordDecision LEDGER/freeze with hashes
    LED->>OB: ledger.quarter.frozen
  end
```

1. `OpenQuarter` creates the freeze row at quarter start; `StartFreezeComputation` runs on `settle_on` (job; staff cannot start earlier, which stops a convenient early cut-off).
2. The Workflow computes every version that is `active` (or dual-running) for every metric in `published` status plus those with `first_published_quarter` = this quarter, for every scope in `allowed_scopes`, for `period_type = quarter`. Each step is retried by the Workflow; a metric whose computation keeps failing leaves `check_all_metrics_present = false`, which blocks the freeze (C6: the freeze cannot skip a metric).
3. Checklist evaluation reads 26's SLA history through its reporting view: every breach in the quarter must carry an explanation (`platform.ExplainBreach`); missing ones are listed on A-26 and A-01 "Breaches needing an explanation".
4. A metric whose primary component misses its target needs an `approved` shortfall note (M-20 §5).
5. Sign-offs bind to `current_run_id`. A `rejected` sign-off requires a comment and blocks; fixing it means correcting the source in its owning module and `RecomputeFreeze`, which produces a new run and requires fresh sign-offs.
6. Separation of duties: three distinct users; any user who authored a shortfall note may still sign (authoring is not deciding), but the conflict rule excludes a signer who approved the same note they authored. With one founder this cannot complete; see K4 and Q-20.8.
7. `FreezeQuarter` computes both hashes with the shared canonical serialiser, writes the DR (`commitments: ['C6']`), creates the publication in `preparing`, and emits `ledger.quarter.frozen`.

Failure paths: Workflow step failures retry; persistent failure leaves the freeze `in_review` with the checklist false and an alert. Freeze past `due_on` is shown as a breach on A-01 and A-27; it is never auto-frozen.

### 4.5 Publication

```mermaid
sequenceDiagram
  participant OB as Outbox
  participant WF as Workflow ledger.render_publication
  participant LED as LED
  participant R2 as R2 public prefix
  participant CE as Comms editor
  participant DO as Data owner
  participant STD as STD RecordDecision
  participant CNT as CNT
  participant COM as COM
  OB->>WF: ledger.quarter.frozen
  WF->>LED: build public figures from freeze values and public verdicts
  WF->>LED: insert published_figures revision 1
  WF->>R2: write CSV, snapshot JSON, method PDF, signature
  WF->>LED: MarkPublicationReady with artefact hashes
  alt canonical hash differs from public_snapshot_sha256
    LED-->>WF: LEDGER.PUBLICATION_HASH_MISMATCH, stays preparing, alert
  end
  CE->>LED: PublishQuarter
  DO->>LED: second approval
  rect rgb(235,235,235)
    note over LED,COM: one transaction
    LED->>LED: status published
    LED->>STD: RecordDecision LEDGER/publish
    LED->>OB: ledger.quarter.published
  end
  OB->>CNT: revalidate M-20, M-21 and consumer pages
  OB->>COM: email first-edition subscribers and lab contacts
```

1. Public figures are derived deterministically: for each freeze value, public verdict `ok` → value copied; otherwise `suppressed` with nulls; versions without `public_quarterly` audience are excluded.
2. Artefacts: `ledger-<quarter>-r<rev>.csv` (one row per cell, with key, version, scope, period, component, value, unit, n, state, as-of, definition URL), `snapshot.json` (the canonical JSON used for the hash, which M-20 renders when the database is unreachable, `01` §3.4), method PDF, and `SHA256SUMS` + Ed25519 signature.
3. M-20 is an immutable, versioned build per quarter (M-20 "Error" state): the page reads `GetPublicLedger`, and the static snapshot is the fallback.
4. `PublishQuarter` reads `ops.GetCommitmentStatus('C6')` to decide the audit chip ("Unaudited (audit begins year two)" vs "Audited by …"); 23's copy gate renders it.

### 4.6 Restatement

```mermaid
sequenceDiagram
  participant DO as Data owner
  participant LED as LED
  participant LG as Legal approver
  participant STD as STD RecordDecision
  participant WF as Workflow
  participant OB as Outbox
  DO->>LED: ProposeRestatement figure ids, cause, reason
  LED->>LED: ComputeMetrics kind restatement at new as_of
  alt recomputation failed
    LED-->>DO: LEDGER.RECOMPUTATION_FAILED
  end
  LG->>LED: Restate approve
  rect rgb(235,235,235)
    note over LED,OB: one transaction
    LED->>LED: insert published_figures state restated with supersedes_id
    LED->>STD: RecordDecision LEDGER/restate
    LED->>OB: ledger.metric.restated
  end
  OB->>WF: render revision n plus one artefacts
  WF->>LED: MarkRestatementPublished
```

Rules: the original rows and artefacts are never edited or removed; the new revision's CSV includes both the original and restated rows with a `restated_from` column; disclosure control re-runs on the recomputed values (a restated value can become suppressed); a restatement never changes the freeze's `snapshot_sha256` (the freeze records what was known), and the publication revision records its own artefact hashes.

### 4.7 Resolving a Ledger figure (`GetLedgerFigure`)

```mermaid
flowchart TB
  IN["GetLedgerFigure key, scope, period, component<br/>audience from actor and surface"] --> DEF{"Metric registered?"}
  DEF -->|"no"| ER["Error: CI should have caught it<br/>render unavailable state"]
  DEF -->|"yes"| ST{"Metric status"}
  ST -->|"draft or live_internal<br/>and audience not staff"| PL["pre_live: definition plus first publication quarter"]
  ST -->|"retired"| RT["retired: last value, successor"]
  ST -->|"published or staff audience"| SRC{"Audience"}
  SRC -->|"public"| PUB["Latest published_figures row<br/>or public_live audience figure if allowed"]
  SRC -->|"lab_project"| LAB["audience_figures lab_project<br/>tenant RLS"]
  SRC -->|"staff"| STF["latest metric_values with disclosure flags"]
  PUB --> FR{"State"}
  LAB --> FR
  STF --> FR
  FR -->|"suppressed"| SUP["suppressed: fewer than k cases"]
  FR -->|"restated"| RS["value with restatement note"]
  FR -->|"as_of older than stale_after_days"| SL["stale: Older than one quarter"]
  FR -->|"live or published"| OK["value, unit, definition, as_of, n, link M-21"]
  PUB -->|"database unreachable"| FB["static snapshot JSON of last publication<br/>else pre_live"]
```

Return type (`domain/figure.ts`):

```ts
type LedgerFigure = {
  key: `LG-${string}`; slug: string; name: string; component: string;
  state: 'live' | 'published' | 'pre_live' | 'suppressed' | 'not_applicable'
       | 'restated' | 'stale' | 'retired' | 'unavailable';
  value?: { kind: ValueKind; int?: string; dec?: string; currency?: CurrencyCode };
  ci?: { low: string; high: string };
  n?: number; kThreshold?: number;            // shown as "fewer than k" when suppressed
  isForecast: boolean; asOf?: string;           // ISO instant
  period: { type: PeriodType; start: string; end: string };
  definition: { versionId: string; versionNo: number; plain: string };
  target?: { direction: TargetDirection; value: string };
  firstPublicationQuarter?: string;            // pre_live
  restatement?: { id: string; reason: string };
  href: string;                                // /ledger/<slug>
};
```

The component renders every state listed in M §0.2 (loading, live, pre-live, stale, error). The query never returns a value for a suppressed cell, so the UI cannot leak one.

### 4.8 Project Ledger and signed export (L-18)

```mermaid
sequenceDiagram
  participant LU as Lab user L-18
  participant LED as LED
  participant IAM as IAM CheckPermission
  participant LAB as LAB GetProject
  participant PLT as PLT files, audit, signed URL
  LU->>LED: GetProjectLedger project, period
  LED->>IAM: project_ledger:read on lab_org
  LED->>LAB: GetProject phase and Ledger start date
  alt project started before v1 reporting
    LED-->>LU: state Ledger reporting starts on date
  else
    LED-->>LU: audience_figures lab_project with suppression applied
  end
  LU->>LED: ExportProjectLedger format pdf
  LED->>LED: render from the same query, hash, sign Ed25519
  LED->>PLT: RegisterUpload tenant path, RecordAudit export
  LED-->>LU: signed URL, valid briefly
```

The PDF and CSV carry the period, as-of, definitions (version numbers), the reconciliation line per figure (project share of the network figure, L-18 §5) and the signature fingerprint; L-20 publishes the verification key.

---

## 5. Commands, queries, events

### 5.1 Commands

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `ledger.DefineMetric` | data_owner | key, slug, name, group_key, commitment_ids, v1 fields | Key unused; lint | `metric_definitions` `draft` + version 1 `draft` | `LEDGER.KEY_TAKEN`, `LEDGER.LINT_FAILED` | idempotency key | A-26 |
| `ledger.ReviseMetricDefinition` | data_owner | metricId, version fields | Metric not `retired`; no other `draft`/`in_review` version | New `draft` version | `LEDGER.DRAFT_EXISTS` | idempotency key | A-26 |
| `ledger.SubmitDefinitionVersion` | data_owner | versionId | Function installed; hash; dry run succeeded; change note when `version_no > 1` | `in_review` | `LEDGER.FUNCTION_MISSING`, `LEDGER.DRY_RUN_FAILED` | state check | A-26 |
| `ledger.ReturnDefinitionVersion` | data_owner, legal_approver, finance_approver | versionId, reason | `in_review` | Closes row, new draft | — | state check | A-26 |
| `ledger.ApproveDefinitionVersion` | second approver (data_owner + legal or finance) | versionId | Approver ≠ submitter; conflict check | `approved`; **DR** `LEDGER/definition`; `ledger.metric_definition.revised` | `LEDGER.SAME_APPROVER` | state check | A-26 |
| `ledger.ActivateDefinitionVersion` | system | versionId | Effective quarter reached | `active`; old `superseded` (dual run if mid-quarter) | — | state check | — |
| `ledger.PublishMetric` | data_owner + legal_approver | metricId | `live_internal`; active version; method published | `published`; **DR** `LEDGER/publish_metric` | `LEDGER.METHOD_NOT_PUBLISHED` | state check | A-26 |
| `ledger.RetireMetric` | data_owner + legal_approver | metricId, reason, successorId? | Not during `in_review` freeze | `retired`; **DR** `LEDGER/retire`; event `ledger.metric_definition.revised` | `LEDGER.FREEZE_IN_REVIEW` | state check | A-26, M-21 |
| `ledger.SubmitMethodVersion` / `ledger.PublishMethodVersion` | data_owner / + legal_approver | body, change note | Lint; two-person | `published`; **DR** `LEDGER/method`; PDF render | `LEDGER.LINT_FAILED` | state check | A-26, M-20 |
| `ledger.ComputeMetrics` | system | kind, versions?, period, as_of | §4.2 | computation, values, DQ, projection; `ledger.metric_computation.completed` | `LEDGER.QUERY_HASH_MISMATCH`, `LEDGER.COMPUTATION_TIMEOUT` | (`definition_version_id`, `kind`, `period_start`, `as_of`) unique | — |
| `ledger.RunDataQualityChecks` | system, data_owner (manual re-check) | computationId | — | DQ rows for added checks | — | (`computation_id`, `check_key`) | A-26 |
| `ledger.OpenQuarter` | system | quarter | Not exists | `open` | — | UK quarter | — |
| `ledger.StartFreezeComputation` | system | quarter | `today >= settle_on` | `computing`; Workflow | `LEDGER.TOO_EARLY` | state check | A-26 |
| `ledger.RecomputeFreeze` | data_owner | freezeId, reason | `in_review` | `computing`; sign-offs stale | — | state check | A-26 |
| `ledger.WriteShortfallNote` / `EditShortfallNote` / `ApproveShortfallNote` | data_owner, comms_editor / legal_approver, data_owner | freezeId, metricId, body, what_changes | Freeze not `frozen`; lint; approver ≠ author | note state | `LEDGER.LINT_FAILED` | UK (freeze, metric) | A-26 |
| `ledger.SignOffFreeze` | data_owner, legal_approver, finance_approver | freezeId, runId, role, decision, comment | `in_review`; run = `current_run_id`; user not already approved for this run | `freeze_signoffs` row | `LEDGER.STALE_RUN`, `LEDGER.ALREADY_SIGNED` | (freeze, run, role, user) | A-26 |
| `ledger.FreezeQuarter` | data_owner | freezeId | Checklist complete; three distinct approvals | `frozen`; hashes; **DR** `LEDGER/freeze`; publication `preparing`; `ledger.quarter.frozen` | `LEDGER.CHECKLIST_INCOMPLETE` (details list items) | state check | A-26 |
| `ledger.MarkPublicationReady` | system | publicationId, artefact hashes | Hash equals `public_snapshot_sha256` | `ready` | `LEDGER.PUBLICATION_HASH_MISMATCH` | state check | — |
| `ledger.SchedulePublication` / `UnschedulePublication` | comms_editor | publicationId, publish_at | `ready` | `scheduled` / `ready` | — | state check | A-26 |
| `ledger.PublishQuarter` | comms_editor + data_owner; system at `publish_at` | publicationId | `ready` or `scheduled` | `published`; **DR** `LEDGER/publish`; `ledger.quarter.published` | `LEDGER.NOT_READY` | state check | A-26, M-20 |
| `ledger.ProposeRestatement` | data_owner | figure IDs, cause, reason | Publication `published` | `proposed`; restatement computation | `LEDGER.RECOMPUTATION_FAILED` | idempotency key | A-26 |
| `ledger.Restate` | legal_approver | restatementId | ≠ proposer; recomputation succeeded | `approved`; new published rows; **DR** `LEDGER/restate`; `ledger.metric.restated` | `LEDGER.SAME_APPROVER` | state check | A-26, M-20, M-21 |
| `ledger.RejectRestatement` | legal_approver | restatementId, reason | `proposed` | `rejected` | — | state check | A-26 |
| `ledger.ExportProjectLedger` | lab_admin, lab_project_manager, lab_researcher, lab_auditor | projectId, period, format | `project_ledger:export` | `project_ledger_exports` row; file; audit (L-19) | `LEDGER.EXPORT_RATE_LIMITED` | idempotency key | L-18 |
| `ledger.SyncMetricConsumers` | system (deploy) | manifest | Every key in manifest registered | Rebuild `metric_consumers` | `LEDGER.UNKNOWN_KEY` (fails `platform.release_preflight` before the traffic switch, R-143) | release SHA | — |
| `ledger.ResignArtifacts` *(integration round 2)* | `security_admin` (from RB-14, through job `ledger.resign_artifacts`) | `keyRef` (a `compromised` key of purpose `artifact`) | `platform.signing_keys` shows `keyRef` `compromised` and a new `active` artifact key (read through 26's `ListSigningKeys`) | Re-signs the current quarter's publication artefacts and every unexpired project Ledger export signed with `keyRef` through `ArtifactSigner.sign('artifact', …)`; the new signature is appended beside the old one (the old signature and `signing_key_ref` stay as history); audit `permission_change` | `LEDGER.KEY_NOT_COMPROMISED` | (`keyRef`, artefact id) | A-26 |

DR reason-code family `LEDGER` (`LEDGER/definition`, `LEDGER/method`, `LEDGER/publish_metric`, `LEDGER/retire`, `LEDGER/freeze`, `LEDGER/publish`, `LEDGER/restate`) must be added to `standing.reason_codes` (18). These DRs have no `subject_practitioner_id`; their subject is the metric or quarter.

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `ledger.GetLedgerFigure` | every surface; 23 MDX embeds; 22 templates | `LedgerFigure` (§4.7) | Audience from actor and host: anon/practitioner → public; lab member → lab_project for own tenant; staff → staff | all figure consumers |
| `ledger.GetLedgerFigures` | batch variant for strips and grids | `LedgerFigure[]` | as above | M-01 strip, M-20 grid, A-01 |
| `ledger.GetPublicLedger` | M-20 | publication (quarter, revision, audit status, method link, artefact URLs), headline figures with change vs previous quarter and 4-quarter sparkline, breakdown tables, shortfall notes, previous quarters, citation string | Published only; interim state when none | M-20 |
| `ledger.GetMetricDetail` | M-21 | definition (current and history with change notes), quarterly history, breakdowns, consumers list, caveats, restatements, related metrics | Metric `published` or `retired` (or `live_internal` → definition-only pre-live) | M-21 |
| `ledger.GetProjectLedger` | L-18 | lab_project figures by section (quality, terms delivered, delivery), reconciliation lines, audit status | `project_ledger:read` on tenant; suppressed cells have no value | L-18 |
| `ledger.GetMetricsConsole` | A-26 | registry rows (key, definition, sources, owner, current and last-quarter values, status), detail (version diff, SQL ref and hash, n, breakdowns, exclusions, DQ results, breach reasons), freeze panel (checklist, sign-offs, hashes), consumers | `ledger_metrics:read` | A-26 |
| `ledger.GetFreezePanel` | A-26, A-01 | freeze status, checklist, missing items, sign-offs, due date | `ledger_metrics:read`; all staff see due date | A-26, A-01 |
| `ledger.GetCommitmentHealthTiles` | A-01, A-27 | six tiles (LG-APP-SLA, LG-APPEALS `decided_in_sla`, LG-NOTICE, LG-ONTIME, LG-HOLD-AGED, LG-CHAL-SLA) rolling 30 d with target, n, as-of, 8-week sparkline from checkpoints | any staff | A-01, A-27 |
| `ledger.ListPublications` | M-20 archive | quarters with dates and revision | public | M-20 |
| `ledger.GetPublicationArtifact` | M-20 download | signed/public URL to CSV, PDF, signature | public | M-20 |

### 5.3 Events published

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `ledger.metric_computation.completed` | 1 | each computation inserted | `computation_id`, `metric_key`, `definition_version_id`, `kind`, `status`, `period`, `as_of`, `computations[]` (the run's computations, one entry each carrying `computationId`, `metricKey` and `status` — camelCase as the command builds them; the scalar `computation_id` and `metric_key` beside it describe the run, not a metric, and are the first entry's id and the literal `run` prefixed to the run kind) | 25 (commitment health, A-27 claimability evidence); batch-coalesced per run (one event per run with a list) to save queue operations. 26 struck (job health is read from `platform.job_runs`; `35` R-032, R-035) |
| `ledger.metric_definition.revised` | 1 | version approved or activated, metric published or retired, method version published | `metric_key?`, `definition_version_id?`, `method_version_id?`, `change` (`approved`, `activated`, `published`, `retired`, `method_published`) | a/a only: 23 and 25 read definitions through `GetLedgerFigure` and queries; both struck from this column (no §5.4 handler; `35` R-032, R-035) |
| `ledger.quarter.frozen` | 1 | `FreezeQuarter` | `quarter_freeze_id`, `quarter`, `snapshot_sha256`, `public_snapshot_sha256`, `decision_record_id` | own (render Workflow). 25 and 22 struck (no §5.4 handler; C6 evidence is read through queries, `35` R-032, R-035) |
| `ledger.quarter.published` | 1 | `PublishQuarter` | `publication_id`, `quarter`, `revision_no`, `published_at` | 23 (revalidate), 22 (`ledger.first_edition`, the M-20 "first edition by email" topic subscription, v1, `35` R-161; integration round 2); 25 struck (`35` R-035) |
| `ledger.metric.restated` | 1 | restatement approved and published | `restatement_id`, `metric_key`, `quarter`, `revision_no`, `cause` | 23, own (re-render). 22 struck in integration round 2 (M-20 and M-21 show the restatement marker); 25 struck (`35` R-032, R-035) |

### 5.4 Events consumed

None as domain triggers (**20 never subscribes**, `35` R-033, ADR-0022, without exception since integration round 2: re-signing after an `artifact` key compromise is the job `ledger.resign_artifacts`, started by runbook RB-14 as a command call, not a `platform.signing_key.compromised` handler): the Ledger is pull-based over reporting views on a schedule; producers write "(20) reporting view `rv_…`" in their consumer columns instead of naming 20, which keeps it decoupled from every producer's event schema and makes a re-run reproducible. Two operational inputs are read, not consumed: SLA clock history (26 reporting view) and commitment parameters/status (25 queries). Its own `ledger.quarter.frozen` starts the render Workflow (self-subscription through the outbox, so rendering happens after commit).

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `ledger.quarter.frozen` | 20 | `renderPublication` | Starts Workflow `ledger.render_publication` | Workflow retries; publication stays `preparing`; alert after 3 failures |
| `ledger.metric.restated` | 20 | `renderRestatement` | Re-renders artefacts | same |

---

## 6. Permissions and RLS policies

### 6.1 Role × action matrix

Permissions introduced: `ledger_metrics:read`, `ledger_metrics:write`, `ledger_metrics:approve`, `ledger_freezes:approve`, `ledger_publications:approve`, `ledger_restatements:approve`, `project_ledger:read`, `project_ledger:export`.

| Action | data_owner | legal_approver | finance_approver | comms_editor | external_auditor | other staff | lab_admin / lab_project_manager / lab_researcher | lab_auditor (v1) | lab_finance | lab_security_reviewer, lab_guest | anon / practitioner | system |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| DefineMetric, ReviseMetricDefinition, SubmitDefinitionVersion | ✓ | — | — | — | — | — | — | — | — | — | — | — |
| ApproveDefinitionVersion | 2p | 2p | 2p (pay metrics) | — | — | — | — | — | — | — | — | — |
| PublishMetric, RetireMetric, PublishMethodVersion | 2p | 2p | — | — | — | — | — | — | — | — | — | — |
| ComputeMetrics, OpenQuarter, StartFreezeComputation, ActivateDefinitionVersion | — | — | — | — | — | — | — | — | — | — | — | ✓ |
| RecomputeFreeze | ✓ | — | — | — | — | — | — | — | — | — | — | — |
| Write/Approve ShortfallNote | ✓ / ✓ | — / ✓ | — | ✓ / — | — | — | — | — | — | — | — | — |
| SignOffFreeze | ✓ data | ✓ legal | ✓ finance | — | — | — | — | — | — | — | — | — |
| FreezeQuarter | ✓ | — | — | — | — | — | — | — | — | — | — | — |
| Schedule/PublishQuarter | 2p | — | — | 2p | — | — | — | — | — | — | — | ✓ at publish_at |
| ProposeRestatement / Restate | ✓ / — | — / 2p | — | — | — | — | — | — | — | — | — | — |
| GetMetricsConsole, GetFreezePanel | ✓ | ✓ | ✓ | ✓ | ✓ read (year two) | read due date only | — | — | — | — | — | ✓ |
| GetCommitmentHealthTiles | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | — | — | — | — | ✓ |
| GetProjectLedger | scoped | scoped | scoped | — | — | delivery_lead scoped | ✓ own tenant | ✓ | ✓ (pay share band only, D-32) | — | — | ✓ |
| ExportProjectLedger | — | — | — | — | — | — | ✓ | ✓ | — | — | — | — |
| GetPublicLedger, GetMetricDetail, GetLedgerFigure (public) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

`2p`: the command needs two different people from the listed roles, checked against conflict exclusions (`00` §5.5). `scoped`: staff with a client-scoped grant covering the tenant.

### 6.2 RLS policies

All tables: `enable` + `force row level security`. Writer role `writer_ledger`. Append-only tables carry `<table>__append_only` triggers and no update/delete policy.

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| metric_definitions | `metric_definitions__select__public` | select | anon, authenticated | `status in ('published','retired')` |
| metric_definitions | `metric_definitions__select__staff` | select | authenticated | `(select app.staff_can('ledger_metrics:read'))` |
| metric_definition_versions | `metric_definition_versions__select__public` | select | anon, authenticated | `status in ('active','superseded') and exists (select 1 from ledger.metric_definitions d where d.id = metric_definition_id and d.status in ('published','retired'))` |
| metric_definition_versions | `metric_definition_versions__select__staff` | select | authenticated | `(select app.staff_can('ledger_metrics:read'))` |
| method_versions | `method_versions__select__public` | select | anon, authenticated | `status in ('published','superseded')` |
| metric_computations, data_quality_results | `<t>__select__staff` | select | authenticated | `(select app.staff_can('ledger_metrics:read'))` |
| metric_values | `metric_values__select__staff` | select | authenticated | `(select app.staff_can('ledger_metrics:read')) and (lab_org_id is null or (select app.staff_can('ledger_metrics:read', lab_org_id)))` — **no anon or lab policy** |
| audience_figures | `audience_figures__select__public` | select | anon, authenticated | `audience = 'public_live'` |
| audience_figures | `audience_figures__select__tenant` | select | authenticated | `audience = 'lab_project' and (select app.has_lab_permission(lab_org_id, 'project_ledger:read'))` |
| audience_figures | `audience_figures__select__staff` | select | authenticated | `(select app.staff_can('ledger_metrics:read', lab_org_id))` or any staff for `audience = 'staff'` |
| quarter_freezes, freeze_signoffs | `<t>__select__staff` | select | authenticated | `(select app.staff_can('ledger_metrics:read'))` |
| shortfall_notes | `shortfall_notes__select__public` | select | anon, authenticated | `status = 'approved' and exists (published publication for quarter_freeze_id)` |
| publications, publication_artifacts, published_figures | `<t>__select__public` | select | anon, authenticated | publication `status = 'published'` (via `exists` on `ledger.publications`) |
| restatements | `restatements__select__public` | select | anon, authenticated | `status = 'published'` |
| metric_consumers | `metric_consumers__select__public` | select | anon, authenticated | metric published |
| project_ledger_exports | `project_ledger_exports__select__tenant` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'project_ledger:export'))` |
| every table | `<t>__select__system` | select | app_system | `true` |
| every table | `<t>__insert__writer` | insert | writer_ledger | `true` |
| mutable tables (`metric_definitions`, `metric_definition_versions` draft, `method_versions` draft, `quarter_freezes`, `shortfall_notes`, `publications`, `restatements`) | `<t>__update__writer` | update | writer_ledger | `true` (state guards in domain + triggers) |
| audience_figures, metric_consumers | `<t>__delete__writer` | delete | writer_ledger | `true` (projections only) |
| metric_values, metric_computations, data_quality_results | `<t>__delete__retention` | delete | app_retention | `kind in ('live','project','dry_run')` computations older than `ledger.live_value_retention_days` |

Storage: public artefacts in R2 under `public/ledger/…` (immutable keys, versioned by revision); project exports in Supabase Storage bucket `ledger-exports`, path `t/<lab_org_id>/ledger/project_ledger_exports/<id>/…`, read only through signed URLs issued after `GetProjectLedger`'s permission check.

Example:

```sql
create policy audience_figures__select__tenant on ledger.audience_figures
  for select to authenticated
  using (audience = 'lab_project'
         and (select app.has_lab_permission(lab_org_id, 'project_ledger:read')));

alter table ledger.audience_figures add constraint ck_audience_figures__suppressed_has_no_value
  check (state <> 'suppressed' or (value_int is null and value_dec is null and n is null
         and ci_low_dec is null and ci_high_dec is null));

create trigger published_figures__append_only
  before update or delete on ledger.published_figures
  for each row execute function platform.forbid_mutation();
```

---

## 7. Background jobs and schedules

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `ledger.compute_live_metrics` | `7 * * * *` (hourly; staff tiles and `public_live`) | (`definition_version_id`, `kind=live`, `period_start`, hour bucket of `as_of`) | Computes `rolling_30d` and current-week values for versions with cadence `hourly`; rebuilds staff and public_live projections | Failed computation → next hour; 3 consecutive failures for one metric → Sentry + A-26 banner "unavailable since" |
| `ledger.compute_project_ledgers` | `20 3 * * *` (daily) | (`version`, `project`, `period`, date) | Project-scope values for month, quarter, project-to-date for projects in `pilot` and later | per-project retry; L-18 shows last as-of |
| `ledger.checkpoint_weekly` | `40 2 * * 1` (Mondays) | (`version`, ISO week) | `checkpoint` computations for the previous ISO week (A-01 sparklines, M-20 history between quarters) | retry next hour until success that day |
| `ledger.open_quarter` | `5 0 1 1,4,7,10 *` | quarter | `OpenQuarter` | alert on failure |
| `ledger.start_freeze` | `15 4 * * *` (daily check) | quarter | `StartFreezeComputation` when `today >= settle_on` and status `open` | alert |
| `ledger.freeze_quarter` | Workflow `FreezeQuarterWorkflow` (PascalCase of the job name; ADR-0003's `LedgerFreezeWorkflow` is retired, `35` R-134), started by `StartFreezeComputation` / `RecomputeFreeze` | (`freeze`, run) | Steps per metric version × scope; then `CompleteFreezeComputation` | per-step retries (5, exponential); persistent failure leaves checklist false |
| `ledger.freeze_reminders` | `0 13 * * 1-5` | (freeze, date) | Notifies sign-off owners and A-01 when `due_on` is within `ledger.signoff_reminder_business_days` or passed | — |
| `ledger.render_publication` | Workflow `RenderPublicationWorkflow` (R-134) on `ledger.quarter.frozen` / `ledger.metric.restated` | (publication, revision) | Builds published figures, CSV, JSON snapshot, PDF, signature; `MarkPublicationReady` / `MarkRestatementPublished` | retries; hash mismatch → stop and alert |
| `ledger.publish_scheduled` | `* * * * *` piggybacks on the outbox relay tick | publication | Publishes when `publish_at <= now()` | alert if late by > 5 min |
| `ledger.activate_definition_versions` | `10 0 1 1,4,7,10 *` | version | `ActivateDefinitionVersion` for `approved` versions whose quarter starts | alert |
| `ledger.verify_frozen_snapshots` | `30 5 * * 0` (weekly) | (freeze, week) | Re-runs freeze computations at the freeze `as_of` as `dry_run`, re-hashes, compares to `snapshot_sha256` | Mismatch → Sentry + A-26 red banner + C6 enforcement test result `fail` (25); investigate source mutation |
| `ledger.purge_live_values` | `50 3 * * *` | date | `app_retention` deletes expired `live`/`project`/`dry_run` computations and values, writes deletion receipts | alert on failure; DB size watch (`02` row 5 trigger) |
| `ledger.sync_metric_consumers` | two-phase release sync (ADR-0032, `35` R-143): validated by `platform.release_preflight` before the traffic switch, applied by `platform.release_sync` after it | release SHA | `SyncMetricConsumers` | An unknown key fails the preflight, so the deploy stops cleanly before traffic moves; a failure in the post-switch sync rolls the Worker back |
| `ledger.resign_artifacts` *(integration round 2)* | Manual: started by RB-14 step 3 after `platform.MarkSigningKeyCompromised` for purpose `artifact` (no event subscription, `35` R-033) | (`key_ref`, artefact id) | `ResignArtifacts` in batches; reports counts to RB-14's checklist on A-29 | Resumable; P1 alert to `security_admin` until every artefact is re-signed |

Every schedule above is a `platform.schedules` row declared in 20's `jobs.ts` and run by 26's one Cron Trigger and dispatcher, not a Cron Trigger of its own (`35` R-140). Staging keeps the dispatcher on for `environment_scope = 'all'` schedules; `ledger.publish_scheduled` and anything with an external effect are `environment_scope = 'production'`. Free-tier fit: one Cron Trigger in total; hourly computation of ~30 metrics is ~30 statements per run; Workflow steps per freeze ≈ metrics × scopes ≈ 150, far below 500k/month (`02` row 12).

---

## 8. Integrations

### 8.1 Systems and modules

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| Source modules 11–19, 21, 24 | in (read) | Reporting views `<schema>.rv_*` (§8.2) | Pseudonymous facts with event time and `recorded_at` | View missing or changed → hash/dry-run fail → computation `failed`, previous projection stays | — |
| 26 Platform | in/out | `platform.rv_sla_clock_history`, `RegisterUpload`, `RecordAudit`, `IssueSignedUrl`, `getParameter`, job runs | Breaches and explanations; files; audit | Kernel calls in-transaction; failure aborts the command | — |
| 18 Standing | out | `standing.RecordDecision` (kernel) | DRs for definition, method, freeze, publish, restate | Fails the command (atomic) | — |
| 25 Ops | in | `ops.GetCommitmentParameter`, `ops.GetCommitmentStatus` | Parameters, C6 claimability, audit status | Parameter read failure → command fails closed (AP11) | — |
| 23 Content | out | `GetLedgerFigure`; event `ledger.quarter.published` | Figures for MDX embeds; revalidation | 23 renders last static snapshot | — |
| 22 Communications | out | events | Sign-off reminders, subscriber and lab emails | 22's retry | Resend 100/day on Free (`02` row 9): quarterly subscriber email is the trigger to move to Pro before first publication |
| Cloudflare Workflows and Cron (`02` row 12) | runtime | job runner | Freeze and render Workflows | Workflow retries; manual runbook to run `/api/jobs/ledger.*` | 500k steps/month included |
| Cloudflare R2 (`02` row 8) | out | `PublicAssetStore` | CSV, snapshot JSON, method PDF, signatures under `public/ledger/` | Write retry; publication stays `preparing` | 10 GB free; artefacts are KB–MB |
| Supabase Storage (`02` row 7) | out | `FileStore` via `RegisterUpload` | L-18 exports (tenant path) | retry | 1 GB Free; Pro at first pay run |
| PDF renderer | out | `PdfRenderer` port in 26 (library, no table; shared with 17 statements and 21 datasheets) with one adapter, Cloudflare Browser Rendering rendering our own HTML templates from a Workflow step, and a `pdf-lib` fallback for simple tabular documents (per `35` R-152) | Method PDF, L-18 PDF | HTML is canonical; HTML and CSV remain available (M-20, L-16 pattern) | **[verify the Workers Paid included browser time]** (ADR-0001 spike) |
| Artefact signer | out | `ArtifactSigner.sign('artifact', canonicalPayload)` in 26 returns `{key_ref, signature}`; keys in the one registry `platform.signing_keys` (purpose `artifact`), private keys in Doppler as `ARTIFACT_SIGNING_KEY_<key_ref>`, all public keys at `/.well-known/pantheons-signing-keys.json` and L-20 (per `35` R-079, ADR-0018) | Signatures for CSV, PDFs | Signing failure blocks publication; on `platform.signing_key.compromised` (purpose `artifact`) current artefacts are re-signed | $0 |
| Timestamping (`02` row 31) | indirect | via 18's daily DR chain anchor | Freeze DR carries both snapshot hashes, so FreeTSA and OpenTimestamps anchor them daily | — | free |
| Static build / ISR cache | out | Next.js on Workers | Per-quarter immutable M-20 build | Serves last snapshot when DB down (`01` §3.4) | — |

### 8.2 Reporting view contract (required from source modules)

Rules for every `rv_*` view the Ledger reads. **The canonical catalogue is `34` §6.3** (per `35` R-008): owners keep naming authority where their view is row-grain, and the Ledger pre-aggregates nothing it cannot recompute. Each view is defined in its owner's migrations:

1. Named `<schema>.rv_<name>`; a breaking change creates `rv_<name>_v2` and the old view stays until no active definition version pins it.
2. Created `with (security_invoker = true, security_barrier = true)` (`00` §6, `35` R-007), `select` granted to `app_system` only; never exposed to `anon`, `authenticated` or lab roles. A view that carries `practitioner_id` is allowed only on that grant (R-008).
3. Pseudonymous: internal UUIDs, no names, emails, free text or country of residence; dimensions as keys (`field_id`, `level`, `region_group`, `lab_org_id`, `project_id`, `engagement_length_band`).
4. Replayable: every row exposes its event instant and `recorded_at`; for mutable sources the view is built from the owner's append-only history (events, `*_events`, status-history tables), so "state as of T" is computable.
5. Money as `amount_minor` + `currency` plus `reporting_amount_minor` converted at the owning pay run's locked FX (17).
6. Tested by the owner with a contract test that the Ledger's `dry_run` exercises in CI.

Views needed at v1 (names per `34` §6.3, resolved by `35` R-008):

| View | Owner | Columns the Ledger needs | Metrics |
|---|---|---|---|
| `pay.rv_pay_lines` | 17 | practitioner_id, line_type, source_type, paid_seconds, amount_minor, currency, reporting_amount_minor, status history (`accepted_at`, `in_transit_at`, `paid_at`; 17's column names, R-008), cycle_id, `pay_run_id`, placement_id, project_id, lab_org_id, field_id, level | LG-ACTIVE, HRS-MED, PAY-MED, PAY-RANGE, LATE-COMP, QUAL-PAID, PAY-SHARE |
| `pay.rv_pay_runs`, `pay.rv_pay_cycles` | 17 | run_id, cycle_id, scheduled_pay_on, sent_at, status, late flag, cycle status, control totals | LG-ONTIME, DQ `period_closed`, `reconciles_with_owner_total` |
| `work.rv_work_sessions` | 15 | session subject type, practitioner_id, logged_seconds, cap_seconds, estimate_min/max_seconds, closed_at, project_id | LG-QUAL-PAID, LG-EST-ACT |
| `work.rv_brief_reservations` | 15 | practitioner_id, reserved_at, engagement_id | LG-OFFERED |
| `staffing.rv_offers`, `staffing.rv_panel_memberships`, `staffing.rv_placements`, `staffing.rv_placement_endings`, `staffing.rv_rate_changes`, `staffing.rv_expected_waits` (all row-grain; 14 drops `rv_offers_weekly`, `rv_ending_notice_compliance`, `rv_wait_published_vs_realised` and `rv_sector_disclosure`, R-008) | 14 | offers sent, membership status history, looking-for-work snooze (`profile.rv_availability`, 11), placement start/end, notice days given vs required, wind-down calc ref, locked-rate history, published waits | LG-OFFERED, TTFE, NOTICE, RATE-CHG, WAIT |
| `vetting.rv_applications` | 12 | application_id, practitioner_id, started_at, decided_at, field_id | LG-TTFE, LG-APP-SLA |
| `standing.rv_restrictions`, `standing.rv_appeals` | 18 | restriction scope, interim/final, imposed_at, project_id (if engagement-scoped); appeal submitted/decided, outcome, clock id | LG-REMOVALS, LG-APPEALS |
| `quality.rv_project_agreement`, `quality.rv_project_gold_accuracy`, `quality.rv_review_challenges` (16's names kept; one row per decisive review and challenge with `clock_id`, R-008) | 16 | project-scope agreement coefficient (named by method version), CI, ceiling, n items/raters, method version; accuracy; reviews decided, challenged, challenge outcome, clock id | LG-IAA, GOLD, REF-REV, CHAL-SLA |
| `labs.rv_engagements`, `labs.rv_standard_releases`, `labs.rv_invoices` | 13 | engagement opened_at, sector label at open, expected length band; release effective dates, grace given vs minimum, change type; invoiced amounts per project | LG-SECTOR, RULE-GRACE, PAY-SHARE |
| `profile.rv_credentials`, `profile.rv_practitioner_dimensions`, `profile.rv_availability` (practitioner IDs allowed, granted to `app_system` only, R-008) | 11 | credential status history and method; practitioner primary field, `region_group` (never country) | LG-CRED-VER, breakdowns |
| `record.rv_levels` | 19 | level assignment history | level breakdowns, LG-LEVELS |
| `iam.rv_data_export_requests` | 10 | export request, `due_at`, ready at | LG-EXPORT-ONTIME |
| `content.rv_press_requests` | 23 | press request, received at, forwarded at | LG-PRESS-FORWARDED |
| `platform.rv_deletion_receipts` | 26 | receipt, category, due at, executed at | LG-DELETE-ONTIME |
| `delivery.rv_batch_timeliness` | 21 | batch_id, project_id, lab_org_id, scheduled_on, delivered_at, rework_requested_at, item counts | LG-DLV-ONTIME, DLV-REWORK, ITEMS-ACC, TTFD |
| `support.rv_ticket_first_reply` | 24 | ticket opened, first human reply, clock id | LG-SUPPORT-SLA |
| `platform.rv_sla_clock_history` | 26 | clock id, definition key, subject type/id, started/stopped/breached at, pauses, breach explanation present | all SLA-based metrics, DQ `breaches_explained` |

**Region group** (resolved by `35` R-004): the country → group mapping is the single column `platform.countries.region_group` (26 reference data), which 11's view reads without depending on 20 and which changes only with a published Ledger method version. The metric scope value is `region_group` (UI label "Region group"). 17's pay-location grouping is a different concept and lives in `pay.rate_cards.pay_location_group`.

---

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| M-20 | Open Ledger (public report) | v1 (interim MVP) | Primary | `GetPublicLedger`, `ListPublications`, `GetPublicationArtifact`; 25 `GetCommitmentStatus` for §8; interim: definitions + `first_published_quarter` | — |
| M-21 | Ledger figure detail | v1 | Primary | `GetMetricDetail`, `GetPublicationArtifact` | — |
| L-18 | Open Ledger: project view | v1 | Primary | `GetProjectLedger` | `ExportProjectLedger` |
| A-26 | Ledger metrics console | v1 (MVP: definitions and live computation) | Primary | `GetMetricsConsole`, `GetFreezePanel` | all registry, freeze, publication and restatement commands |
| A-01 | Ops home | MVP | Contributes (commitment health strip; freeze date in "upcoming irreversible events") | `GetCommitmentHealthTiles`, `GetFreezePanel` | — |
| A-27 | Commitment Register | MVP | Contributes (metric per commitment, enforcement evidence) | `GetLedgerFigures`, `GetCommitmentHealthTiles` | — |
| M-01, M-02, M-03, M-07, M-10, M-37 and every M-page footer strip | Marketing | MVP/v1 | Contributes (figures; pre-live states until first publication) | `GetLedgerFigure(s)` | — |
| E-05, E-11, E-19, E-39, E-53 | Practitioner app | MVP | Contributes (decision-time medians, LG-WAIT forecast, appeal SLA, support SLA) | `GetLedgerFigure` | — |
| L-01 | Organisation home | MVP | Contributes (on-time delivery rate, items accepted, LG-TTFD empty state) | `GetLedgerFigure` (lab_project / public_live) | — |
| L-04, L-11, L-15 | Lab project pages | MVP | Contributes (figures rendered through the Ledger figure component; quality figures themselves come from 16) | `GetLedgerFigure` | — |

---

## 10. Invariants and edge cases

### 10.1 Invariants

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| LED-1 | Every operational figure on any surface resolves to a metric definition version, an as-of and an n (X11 as amended by `35` R-030: research figures may instead resolve to a benchmark result row or a datasheet field definition, each with `definition_ref`) | Figure component requires a key; build manifest; `SyncMetricConsumers` fails the release preflight on an unknown key (R-143); 23 content lint | `ledger.no_unregistered_figure_keys` |
| LED-2 | A definition version is immutable from `in_review` | Trigger | `ledger.definition_version_immutable_after_review` |
| LED-3 | A computation runs only the function whose hash its version recorded | Pre-run hash check | `ledger.computation_refuses_hash_mismatch` |
| LED-4 | Re-running a freeze computation at its `as_of` reproduces `snapshot_sha256` | Replayable views; weekly verify job | `ledger.freeze_replay_matches_hash` |
| LED-5 | No anon or lab role can read a raw `metric_values` row | RLS (no policy) + test as each role | `ledger.raw_values_not_readable_by_anon_or_lab` |
| LED-6 | A suppressed audience or published row carries no value, n or CI | Check constraints | `ledger.public_figures_never_below_min_n`, `ledger.lab_figures_never_below_min_n` |
| LED-7 | Complementary suppression leaves no remainder 1 ≤ n < k derivable from published additive cells | Pure function + property tests | `ledger.complementary_suppression_blocks_differencing` |
| LED-8 | A freeze cannot complete without every published metric and every scheduled first-publication metric | `FreezeQuarter` guard | `ledger.freeze_requires_all_published_metrics` |
| LED-9 | Three distinct people approve each freeze run | Unique index + domain | `ledger.freeze_requires_three_distinct_signers` |
| LED-10 | Published figures and artefacts are never edited; restatements supersede | Append-only triggers | `ledger.restatement_never_edits_published_row` |
| LED-11 | The published report re-hashes to the freeze's public hash | `MarkPublicationReady` guard | `ledger.publication_matches_snapshot_hash` |
| LED-12 | A published metric can only leave publication by public retirement with a reason | State machine (no `published → live_internal`) | `ledger.published_metric_cannot_be_unpublished` |
| LED-13 | No per-person figure reaches a lab audience (C20, D-07) | Audience projection writes aggregates only; contract test on `GetProjectLedger` | `ledger.lab_read_model_has_no_person_rows` |
| LED-14 | Forecast figures (LG-WAIT) are always labelled as forecasts and never shown in measured-figure grids | `is_forecast` drives component state | `ledger.forecast_figures_labelled` |
| LED-15 | Every parameter value used in a computation or copy is read through `getParameter(…, at)` | Lint: no numeric literal thresholds in `domain/disclosure.ts` | `ledger.no_literal_thresholds` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| Definition changed mid-quarter | New version activates immediately with `change_note`; old version dual-runs to quarter end; publication shows both values with a method note; M-21 history annotates the change | A-26 states |
| Unfavourable movement | No control exists to hold a metric back; shortfall note required if the target is missed | A-26, M-20 §5, C6 |
| Too few practitioners at first publication (n < 30 everywhere) | Figures render `suppressed` with "fewer than 30 cases"; the metric is still listed with its definition | M-20 states |
| Only one or two projects in production | LG-IAA and LG-GOLD public cells suppressed (`C6.public_min_projects`); labs still see their own project figure on L-18/L-11 | D-64 "per-client figures aggregated only" |
| Late corrections after freeze (pay line correction, appeal overturned after quarter end) | Freeze stays as recorded; Data decides on a restatement (cause `late_records`) if the published figure moves; the next quarter includes the late rows by event time | M-20 restated state |
| Practitioner account erased (E-51) | Pay lines keep the pseudonymous ID (`00` §8.3), so counts and replays are unchanged; reporting views never carried PII | `00` §8.3, D-08 |
| Tenant content deleted at SOW retention | Project figures already frozen remain (aggregates, no content); `project_ledger_exports` files deleted with receipt | C16, L-20 |
| Source view changed by a migration without a new version | Hash/dry-run fails; computation `failed`; live projection keeps older as-of and shows it | AP13 |
| Ledger database unreachable during a marketing request | Figure renders from the last static snapshot with its as-of; otherwise pre-live; never a spinner | M §0.4 |
| Pre-v1 project on L-18 | "Ledger reporting starts `<date>`" from `labs.GetProject` and the Ledger start parameter | L-18 states |
| Pay share is commercially sensitive | `display_mode = band` per D-32 decision; lab_finance sees the band | L-18 open question, D-32 |
| Multiple currencies | Converted at each run's locked FX to `ledger.reporting_currency`; the method states it | `00` §7.1 |
| Referee review time in realised hourly pay | Included in v1 draft (it is required work); breakdown "excluding Referee review" offered as a component if D-64 decides otherwise | A-26 open question, D-64 |
| Embargoed exclusive | `SchedulePublication` with `publish_at`; nothing public until then | M-20 open question, D-64 |
| A-01 tile when computation failed | "Unavailable since hh:mm, figures not shown rather than estimated" from the last computation status | A-01 states |
| Restated value becomes suppressed | Restated row has `state = 'suppressed'`; the asterisk note explains | §4.6 |

---

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-20.1 | Add the seven supporting tables (§2.1) and the `panel` and `engagement_length_band` scopes to `03` §3.11 | 03 §3.11 | **Resolved by `35` R-024 (`03` §3.11 regenerated from this document).** Accept; no rename of existing entities | No |
| Q-20.2 | Register proposed metric keys (LG-APP-SLA, CHAL-SLA, HOLD-AGED, RULE-GRACE, DLV-ONTIME, DLV-REWORK, PAY-SHARE, ITEMS-ACC, SUPPORT-SLA, TTFD) | A-01, L-01, L-18, E-53, Q-2 | **Resolved by `35` R-016 (keys registered in §2.3, plus 34's four).** Accept as `LG-*`; A-26 `LED-*` examples map 1:1 | No (A-01 tiles are MVP: needs LG-APP-SLA, LG-CHAL-SLA, LG-HOLD-AGED at MVP as `live_internal`) |
| Q-20.3 | Should freeze and publication have a promise clock (`SLA-LEDGER-PUBLISH`) in the 26 catalogue? | A-01, C6 | **Resolved by `35` R-136 (`SLA-LEDGER-PUBLISH` seeded by 26 for v1).** Yes from v1; business days from quarter end; pause reasons limited to "source correction in progress" | No |
| Q-20.4 | LG-OFFERED denominator: "active practitioners" (paid last 30 days) makes the share near 100% by construction | M §0.6, playbook C6 | **Default adopted per `35` R-166.** Use available admitted panel members (§2.3); keep the playbook wording in copy only after Research confirms | No (v1) |
| Q-20.5 | LG-ONTIME on L-18: run-level or practitioner-weighted for one project's practitioners? | L-18 | **Default adopted per `35` R-166.** Practitioner-weighted component `practitioners_paid_on_time` added in version 1 | No |
| Q-20.6 | Who owns "Get the first edition by email" subscriptions (anonymous emails)? | M-20 interim | **Resolved by `35` R-161.** 22 Communications topic subscription with double opt-in (same pattern as 14's waitlist) | No |
| Q-20.7 | Allow cross-tab breakdowns (field × country group) later? | M-20 §6, C15 | **Default adopted per `35` R-166 (breakdowns by `region_group`, R-004).** Not before n supports it; requires a new version and Legal approval | No |
| Q-20.8 | Three-signer freeze with a solo founder | K4, D-73, A-26 | **Resolved by `35` R-087 (external contracted staff accounts; A-27 gate).** External Finance or Legal reviewer accounts (10) before the first publication; until then A-26 runs live internal only (MVP scope) | No (publication is v1) |
| Q-20.9 | Home of the `ArtifactSigner` and `PdfRenderer` ports used by 17, 20, 21 | `03` §3.17 | **Resolved by `35` R-079 and R-152 (`ArtifactSigner` and `PdfRenderer` are 26 library ports; one signing-key registry).** Add to 26 as library ports (no table); key rotation documented in `30` | No |
| Q-20.10 | Where does the country → `country_group` mapping live? | M-20 §6, C15 | **Resolved by `35` R-004: `platform.countries.region_group`.** `platform.countries.ledger_country_group`, changed only with a published method version | No (v1) |
| Q-20.11 | Year-two audit partner and scope; auditor read access | D-64, C6 | **Default adopted per `35` R-166 (D-64).** `external_auditor` grant with `ledger_metrics:read`; `audit_status` switched by 25 claimability | No |
| Q-20.12 | Public metric JSON API | M-21, D-64 | **Default adopted per `35` R-166 (D-64).** v2; would read `published_figures` only | No |
| Q-20.13 | Do datasheet quantities (21) count as "published figures" under X11? | X11, L-16 | **Resolved by `35` R-030 (X11 amended: datasheet field definitions and benchmark result rows also count, with `definition_ref`).** They resolve to a definition: Ledger version where one exists, otherwise the export schema's datasheet field definition (see `21` Q-21.5) | No |
| Q-20.14 | `ledger.metric_computation.completed` carries no computed figure, and 25 reads one. The event is execution-only (`computation_id`, `metric_key`, `definition_version_id`, `kind`, `status`, `period`, `as_of`, plus the run's `computations` list), while `ops.on_metric_computed` reads `breach_rate_bps` from it for the A-27 breach-rate alert and so does nothing on every delivery (`25` Q-25-18). One computation produces many `ledger.metric_values` rows across scopes and components, so a single scalar on the event would have to pick one scope and would be wrong for the rest. | A-27 §3, `25` Q-25-18, §2.2 | Proposal: keep the event execution-only and let 25 query the figure it needs, which also keeps the scope choice where the alert's meaning lives. Decided with 25; until then the alert does not exist, and that is recorded in both handlers rather than implied by a parameter. | Yes before any commitment is claimed |
