# 16 · Quality

*Module 16 · Code QUA · Schema `quality` · Owner: QA lead (Ops), with Research owning the measurement method (D-60) · Status: baseline v1 · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 15 Work Execution (C/S: submissions, items, required authorings, work sessions; queries `GetItemContent`, `GetBriefWorkspace`) · 13 Lab Accounts & Engagements (C/S: Standard versions and clauses, workflow versions, SOW exit criteria and quality targets) · 19 Practice Record & Levels (CF: `GetLevel` for Referee eligibility) · 18 Standing & Appeals (OHS: kernel `RecordDecision`, `AttachEvidence`; PL: `standing.appeal.decided`, `standing.restriction.imposed` / `lifted`) · 11 Profile (CF: taxonomy, pseudonyms) · 10 IAM (OHS: actor context, permissions) · 26 Platform (SK: outbox, SLA clocks, files, audit, config, job runs) |
| Depended on by (downstream) | 15 (acceptance, rework, challenge outcomes, overlap and gold-injection plans) · 17 (accepted / not accepted, challenge outcomes, calibration completed) · 12 (grading of qualification briefs, challenge outcomes on results) · 19 (review outcomes) · 21 (item verdicts, batch agreement) · 13 (pilot decisions, lab-issue resolutions) · 14 (calibration completed) · 20 (reporting views for LG-IAA, LG-GOLD, LG-REF-REV) · 25 (authenticity findings) · 22 (notifications, quality alerts) |
| Commitments enforced | C10 field-qualified Referees, every decisive review challengeable, second uninvolved Referee within SLA · C16 agreement and reference-verdict accuracy per project with CI, n and expert ceiling; authenticity evidence standard · C3 judged against the pinned Standard version · C5 accepted is terminal · C1 every Referee and calibration minute runs in a Work log session · C4 no automated adverse outcome · C9 authenticity signals only from allowed sources · C20/C15 lab views carry no per-person time and no identities · C6 reproducible, versioned inputs to Ledger metrics · C18 Referee capability only from levels |
| Blueprint pages | Primary: W-05, E-22, E-26, E-27, E-28, E-45, L-10, L-11, L-12, L-13, L-14, L-23, L-24, M-44, A-11, A-12, A-13, A-14, A-15 · Contributes: E-14, E-20, E-35, L-04, L-06, L-16, M-33 |
| Decisions referenced | D-06, D-07, D-09, D-19, D-26, D-34, D-39, D-40, D-44, D-48, D-50, D-55, D-57, D-60, D-61, D-62, D-63, D-64, D-65, D-79, D-80, D-82 |

## 1. Purpose

Quality decides whether a practitioner's verdict meets the Standard, and measures the platform's own quality honestly enough that a lab can cite the number in a paper. It owns Referee review of sampled submissions, clause-anchored issues and the paid rework loop, challenges decided by a second field-qualified Referee (C10), Referee qualification, assignment and calibration, reference verdicts (gold sets) with adjudication and disputes, calibration rounds, pilot rounds with a go / revise / stop decision, inter-rater agreement and reference-verdict accuracy with confidence intervals against a measured expert ceiling, the final verdict per item, authenticity signals and investigations, and lab issues routed through Referees. It never prices time (17), issues briefs or keeps the Work log (15), restricts an account (18 via 25), changes a level (19) or publishes a public figure (20). Every number it produces is an input to a Ledger metric or a lab-facing Quality figure and carries its method version, n, CI and as-of time.

### 1.1 Responsibilities

- Derive a versioned **review policy** per engagement from the lab's workflow version (sample rate, overlap rate, double-review rate, gold injection rate, blind-first, rework cap, issue categories, targets).
- Decide, for every submission revision, whether it is reviewed (reproducible, unpredictable, stratified sampling with recorded inclusion probability) or auto-accepted.
- Run Referee review: queue, reservation, blind-first own verdict, issues with mandatory clause citation and severity, threads, decision (approve, request rework, escalate), rework rounds with a cap and automatic escalation.
- Run challenges on reviews, qualification results (E-14) and calibration reference verdicts (E-22): conflict exclusion, field-locked assignment, SLA clock, per-point outcome, Decision Record, effects on acceptance, record and item verdict.
- Qualify, assign, load-cap and calibrate Referees; raise calibration flags as signals, never as sanctions.
- Maintain gold sets: adjudication by ≥ 2 qualified adjudicators plus a Standards Author, versions bound to Standard versions, dispute detection, re-adjudication and retirement that never retroactively penalises.
- Score calibration rounds against reference verdicts; run pilot rounds and record the lab's decision.
- Project every verdict into **rating observations** and compute agreement, accuracy, reversal and outcome rates with confidence intervals (§4.8), including the **expert ceiling** (§4.9).
- Finalise the item verdict and supersede it when a later outcome changes it.
- Record authenticity signals, run investigations to a written evidence standard, and hand restriction proposals to 25.
- Route lab issues to Referees and the delivery lead without exposing practitioners to the lab.

### 1.2 Out of scope

- Items, briefs, drafts, submissions, the Work log, skips, problem reports, re-issuing briefs → 15 Work Execution (`15_work_execution.md`).
- Pay for review, rework, calibration and accepted or not-accepted work → 17 Pay (`17_pay_payouts.md`); this module only emits the facts.
- Standards, clauses, workflows, SOW quality targets and exit criteria → 13 (`13_labs_engagements.md`).
- Qualification results and admission decisions → 12 (`12_vetting_qualification.md`); this module grades qualification briefs and decides challenges on results.
- Account reviews, restrictions, appeals, conflict-exclusion records, Decision Records → 18 (`18_standing_appeals.md`); T&S cases and fraud findings → 25 (`25_ops_trust_safety.md`).
- Levels and the Practice Record → 19 (`19_practice_record.md`).
- Public and lab Ledger figures, quarter freezes → 20 (`20_open_ledger.md`).
- Delivery batches and datasheets → 21 (`21_delivery_datasets.md`).
- Notifications and emails → 22 (`22_communications.md`).

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C10 Peer Review | `StartReview` and `AssignSecondReferee` require an active `referee_qualifications` row in the item's field (or its taxonomy parent with a disclosed fallback); the second Referee is never the original Referee, the author, or anyone in the case's conflict exclusions; every decisive review has a challenge route open for `C10.challenge_window_days`; `SLA-CHALLENGE` started on submit; `DecideChallenge` must give an outcome for every challenged point | `quality.c10.referee_must_be_field_qualified`, `quality.c10.second_referee_differs_and_is_unconflicted`, `quality.c10.every_decisive_review_is_challengeable`, `quality.c10.decision_addresses_every_point` | LG-REF-REV |
| C16 Referee Standard | Every lab-facing agreement figure is an `agreement_snapshots` row with coefficient, CI, n units, n raters, ceiling and method version, or an explicit `insufficient_n` / `not_computable` state; reference-verdict accuracy reported per project; `RecordInvestigationFinding` with outcome `restriction_proposed` fails unless the evidence standard (§4.10) is met | `quality.c16.lab_figure_has_ci_n_ceiling`, `quality.c16.restriction_proposal_requires_evidence_standard` | LG-IAA, LG-GOLD |
| C3 Rule Lock | A review, its issues, the gold items it is compared with and the challenge all use the submission's pinned `standard_version_id`; an issue's clause must belong to that version; gold accuracy compares only against a gold set version bound to the same Standard version | `quality.c3.clause_must_belong_to_pinned_version`, `quality.c3.gold_comparison_same_standard_version` | — |
| C5 Paid in full | `submission_assessments.status = accepted` is terminal: no transition leaves it; challenge outcomes can only move an assessment towards acceptance; this module emits no event that reduces pay | `quality.c5.accepted_is_terminal`, `quality.c5.challenge_never_moves_away_from_acceptance` | — |
| C1 Whole-Time Pay | Every review, challenge decision, adjudication, ceiling rating and calibration brief carries a `work_session_id` (15 opens it; 17 prices it); rework requests state that rework time is paid | `quality.c1.referee_work_has_work_session` | LG-QUAL-PAID |
| C4 Good Standing | No command in this module calls `ImposeRestriction` or `OpenAccountReview`; calibration flags, low agreement, low accuracy and authenticity signals create signals or human-decided proposals only; a review record below target never triggers anything automatically | `quality.c4.module_never_restricts` (static import check + runtime) | LG-REMOVALS (indirect) |
| C9 Output, not keystrokes | Authenticity signal types come from an allowlist (§4.10); `insertion_burst` is disabled unless parameter `D06.insertion_signal_enabled` is true; no signal reads anything but submissions, Work log totals and human reports | `quality.c9.signal_sources_allowlisted` | — |
| C20 / C15 / X10 | Lab-facing queries return pseudonyms only, never `practitioner_id`; no per-person time; cells below `quality.lab_min_cell_n` suppressed; no lab command targets an individual practitioner (L-14 routes to the Referee) | `quality.x10.lab_reads_pseudonymous_and_suppressed`, `quality.c20.no_lab_command_targets_individual` | — |
| C6 Open Ledger | Every snapshot stores `input_sha256` and `method_version_id`; recomputation from the same observations reproduces the value and CI bit for bit (seeded PRNG) | `quality.c6.agreement_run_is_reproducible` | LG-IAA, LG-GOLD, LG-REF-REV |
| C18 Levels | `QualifyReferee` requires `record.GetLevel` ≥ `referee`; this module never lowers a level | `quality.c18.referee_requires_level` | — |

## 2. Entities

Cross-module references (`item_id`, `submission_id`, `brief_id`, `engagement_id`, `standard_version_id`, `clause_id`, `practitioner_id`, `field_id`) are stored as `uuid` without database foreign keys, validated through the owning module's query inside the command, so the module can be extracted later (AP9). Foreign keys inside `quality` are real, and tenant children use composite keys `(lab_org_id, parent_id)` where the parent is tenant-scoped (`00_conventions.md` §4). `lab_org_id` is nullable only on rows that can belong to platform-owned qualification or calibration sets (03 Q-3).

Typed ID prefixes added by this module (register in `00_conventions.md` §3.2): `rvp` review policy, `sba` submission assessment, `rev` review (registered), `iss` review issue, `ism` issue message, `chl` challenge (registered), `chp` challenge point, `cdc` challenge decision, `rfq` Referee qualification, `rfl` Referee calibration flag, `rfa` Referee assignment, `gst` gold set, `gsv` gold set version, `gld` gold item, `gad` gold adjudication (declared `adj`; `adj` is 17's adjustment, `00` §3.2), `clr` calibration round, `clx` calibration result, `plt` pilot round, `pcr` pilot criterion result, `rda` reference-disagreement action, `rob` rating observation, `agm` agreement method version, `crf` ceiling reference, `agn` agreement run, `agr` agreement snapshot, `ivd` item verdict, `aus` authenticity signal, `aui` authenticity investigation, `lis` lab issue, `lim` lab-issue message, `qtx` quality text. Human refs: `CH-` challenge (registered), `LI-` lab issue (new).

### 2.1 Entity-relationship diagrams

#### 2.1.1 Review, issues and challenges

```mermaid
erDiagram
  REVIEW_POLICY ||--o{ SUBMISSION_ASSESSMENT : "governs"
  SUBMISSION_ASSESSMENT ||--o{ REVIEW : "reviewed in"
  SUBMISSION_ASSESSMENT ||--o| SUBMISSION_ASSESSMENT : "rework of"
  REVIEW ||--o{ REVIEW_ISSUE : "raises"
  REVIEW_ISSUE ||--o{ ISSUE_MESSAGE : "threads"
  ISSUE_MESSAGE }o--o| QUALITY_TEXT : "body stored in"
  REVIEW ||--o{ CHALLENGE : "challenged by"
  CHALLENGE ||--|{ CHALLENGE_POINT : "contests"
  CHALLENGE_POINT }o--o| REVIEW_ISSUE : "targets"
  CHALLENGE ||--o| CHALLENGE_DECISION : "decided by"
  CHALLENGE ||--o| REVIEW : "decision work in"
  REVIEW_POLICY {
    uuid id PK
    uuid lab_org_id FK "tenant"
    uuid engagement_id "logical FK labs"
    int version_no
    text status "draft active superseded"
    int sample_rate_bps
    int dual_author_rate_bps
    int rework_round_cap
  }
  SUBMISSION_ASSESSMENT {
    uuid id PK
    uuid lab_org_id FK "tenant or null"
    uuid submission_id UK "logical FK work"
    uuid author_practitioner_id
    text purpose
    text sampling_reason
    int inclusion_probability_bps
    char sampling_draw_hex
    text status "see state machine"
  }
  REVIEW {
    uuid id PK
    uuid assessment_id FK
    text review_kind
    boolean is_decisive
    uuid referee_practitioner_id
    uuid standard_version_id "pinned"
    text status "see state machine"
    text decision
    text band
  }
  REVIEW_ISSUE {
    uuid id PK
    uuid review_id FK
    text category_key
    uuid clause_id "required"
    text severity "must_fix or note"
    text status "see state machine"
  }
  ISSUE_MESSAGE {
    uuid id PK
    uuid issue_id FK
    text message_kind
    char body_sha256
  }
  QUALITY_TEXT {
    uuid id PK
    char text_sha256 UK
    text body "erasable"
  }
  CHALLENGE {
    uuid id PK
    text ref UK "CH code"
    text subject_type
    uuid practitioner_id "challenger"
    uuid second_referee_practitioner_id
    uuid sla_clock_id
    text status "see state machine"
  }
  CHALLENGE_POINT {
    uuid id PK
    uuid challenge_id FK
    text point_kind
    text outcome
  }
  CHALLENGE_DECISION {
    uuid id PK
    uuid challenge_id FK
    text outcome "upheld revised overturned"
    uuid decision_record_id "standing DR"
  }
```

#### 2.1.2 Referees, gold sets and calibration

```mermaid
erDiagram
  REFEREE_QUALIFICATION ||--o{ REFEREE_ASSIGNMENT : "assigned via"
  REFEREE_QUALIFICATION ||--o{ REFEREE_CALIBRATION_FLAG : "flagged by"
  REFEREE_QUALIFICATION ||--o{ CALIBRATION_ROUND : "calibrated in"
  GOLD_SET ||--|{ GOLD_SET_VERSION : "versioned as"
  GOLD_SET_VERSION ||--|{ GOLD_ITEM : "contains"
  GOLD_ITEM ||--o{ ADJUDICATION : "adjudicated by"
  GOLD_SET_VERSION ||--o{ CALIBRATION_ROUND : "scores"
  CALIBRATION_ROUND ||--|{ CALIBRATION_RESULT : "yields"
  GOLD_ITEM ||--o{ CALIBRATION_RESULT : "compared in"
  CALIBRATION_RESULT ||--o| CALIBRATION_RESULT : "supersedes"
  REFEREE_QUALIFICATION {
    uuid id PK
    uuid practitioner_id
    uuid field_id
    text level_source
    text status "see state machine"
    uuid decision_record_id
  }
  REFEREE_ASSIGNMENT {
    uuid id PK
    uuid lab_org_id FK "tenant"
    uuid project_id
    uuid referee_qualification_id FK
    boolean is_adjacent_field
    text status "active ended"
  }
  REFEREE_CALIBRATION_FLAG {
    uuid id PK
    uuid referee_qualification_id FK
    text flag_kind
    int metric_value_bps
    int n
  }
  GOLD_SET {
    uuid id PK
    uuid lab_org_id FK "tenant or null"
    uuid field_id
    text source "client adjudicated mixed"
    text purpose
  }
  GOLD_SET_VERSION {
    uuid id PK
    uuid gold_set_id FK
    int version_no
    uuid standard_version_id "bound"
    text status "draft published superseded"
    char content_sha256
  }
  GOLD_ITEM {
    uuid id PK
    uuid gold_set_version_id FK
    uuid item_id "logical FK work"
    jsonb reference_values
    text status "candidate active disputed retired"
  }
  ADJUDICATION {
    uuid id PK
    uuid gold_item_id FK
    uuid adjudicator_practitioner_id
    text adjudicator_role
    jsonb values
  }
  CALIBRATION_ROUND {
    uuid id PK
    uuid practitioner_id
    uuid gold_set_version_id FK
    int threshold_count
    text status "see state machine"
    text outcome
  }
  CALIBRATION_RESULT {
    uuid id PK
    uuid calibration_round_id FK
    uuid gold_item_id FK
    boolean is_match
    int result_version
  }
```

#### 2.1.3 Measurement

```mermaid
erDiagram
  AGREEMENT_METHOD ||--o{ AGREEMENT_RUN : "applied in"
  AGREEMENT_RUN ||--|{ AGREEMENT_SNAPSHOT : "produces"
  AGREEMENT_SNAPSHOT ||--o| AGREEMENT_SNAPSHOT : "compared with ceiling"
  CEILING_REFERENCE ||--o{ AGREEMENT_SNAPSHOT : "cited as ceiling"
  RATING_OBSERVATION }o--o{ AGREEMENT_RUN : "hashed into input of"
  SUBMISSION_ASSESSMENT ||--o{ RATING_OBSERVATION : "projects"
  REVIEW ||--o{ RATING_OBSERVATION : "projects"
  ADJUDICATION ||--o{ RATING_OBSERVATION : "projects"
  ITEM_VERDICT ||--o| ITEM_VERDICT : "supersedes"
  REVIEW ||--o{ ITEM_VERDICT : "decides"
  RATING_OBSERVATION {
    uuid id PK
    uuid lab_org_id FK "tenant or null"
    uuid item_id
    text unit_key
    text scale_kind "nominal ordinal interval"
    numeric value_num
    text value_cat
    uuid rater_practitioner_id
    text rater_role
    boolean is_independent
    boolean is_first_revision
  }
  AGREEMENT_METHOD {
    uuid id PK
    text method_key
    int version_no
    jsonb spec
    char spec_sha256
  }
  AGREEMENT_RUN {
    uuid id PK
    uuid method_version_id FK
    text trigger
    char input_sha256
    text status "queued running completed failed"
  }
  AGREEMENT_SNAPSHOT {
    uuid id PK
    uuid run_id FK
    text metric_kind
    text scope_kind
    text coefficient
    numeric value
    numeric ci_low
    numeric ci_high
    int n_units
    int n_raters
    uuid ceiling_snapshot_id FK
    text reporting_state
  }
  CEILING_REFERENCE {
    uuid id PK
    text citation
    int value_bps
    text statistic
  }
  ITEM_VERDICT {
    uuid id PK
    uuid lab_org_id FK "tenant"
    uuid item_id
    int version_no
    text how_reached
    jsonb verdict
  }
```

#### 2.1.4 Pilots, authenticity and lab issues

```mermaid
erDiagram
  PILOT_ROUND ||--|{ PILOT_CRITERION_RESULT : "checks"
  PILOT_ROUND ||--o{ REFERENCE_DISAGREEMENT_ACTION : "acts on"
  PILOT_ROUND }o--o| AGREEMENT_RUN : "results from"
  REFERENCE_DISAGREEMENT_ACTION }o--|| GOLD_ITEM : "concerns"
  AUTHENTICITY_INVESTIGATION ||--|{ AUTHENTICITY_SIGNAL : "groups"
  LAB_ISSUE ||--o{ LAB_ISSUE_ITEM : "affects"
  LAB_ISSUE ||--o{ LAB_ISSUE_MESSAGE : "threads"
  PILOT_ROUND {
    uuid id PK
    uuid lab_org_id FK "tenant"
    uuid project_id
    int round_no
    text status "see state machine"
    text decision "go revise stop"
    uuid decision_record_id
  }
  PILOT_CRITERION_RESULT {
    uuid id PK
    uuid pilot_round_id FK
    text criterion_key
    text status "met not_met not_measurable"
  }
  REFERENCE_DISAGREEMENT_ACTION {
    uuid id PK
    uuid gold_item_id FK
    text action
  }
  AUTHENTICITY_SIGNAL {
    uuid id PK
    uuid subject_practitioner_id
    text signal_type
    text signal_class "detector process human"
    text strength
    text status "see state machine"
    uuid investigation_id FK
  }
  AUTHENTICITY_INVESTIGATION {
    uuid id PK
    uuid subject_practitioner_id
    text status "see state machine"
    text outcome
    uuid decision_record_id
  }
  LAB_ISSUE {
    uuid id PK
    uuid lab_org_id FK "tenant"
    text ref UK "LI code"
    text category
    text status "see state machine"
    text resolution_type
  }
  LAB_ISSUE_ITEM {
    uuid id PK
    uuid lab_issue_id FK
    uuid item_id
  }
  LAB_ISSUE_MESSAGE {
    uuid id PK
    uuid lab_issue_id FK
    text author_kind
    char body_sha256
  }
```

### 2.2 Tables

Unless stated otherwise: mutable aggregates carry the audit columns `created_at timestamptz not null default now()`, `created_by uuid not null`, `updated_at timestamptz not null default now()`, `updated_by uuid not null`, `lock_version int not null default 0`; append-only tables carry `recorded_at timestamptz not null default now()` and `recorded_by uuid not null`, plus trigger `<table>__append_only` (`platform.forbid_mutation()`). These columns are not repeated below. Retention categories refer to D-08 (`platform.retention_policies`): `quality_tenant` (follows the SOW retention of the tenant's content; metadata kept), `quality_practitioner` (life of account + legal period), `quality_method` (permanent).

#### quality.review_policies

Per-engagement review configuration derived from the lab's workflow version (L-06; fixed default workflow at MVP). Versioned document · tenant · `quality_tenant`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | `rvp` |
| lab_org_id | uuid | no | | tenant |
| project_id | uuid | no | | logical FK `labs.projects` |
| engagement_id | uuid | no | | logical FK `labs.engagements` |
| version_no | int | no | `uq_review_policies__engagement_version` (engagement_id, version_no) | |
| status | text | no | check in (`draft`,`active`,`superseded`) | immutable from `active` (trigger) |
| source_workflow_version_id | uuid | yes | | logical FK `labs.workflow_versions`; null for the house default |
| sample_rate_bps | int | no | check between 1000 and 10000 | L-06 allows 10–100%; house default `quality.default_sample_rate_bps` = 2000 (E-26 "20% review rate") |
| ramp_up_full_review_count | int | no | check ≥ 0 | first N submissions per practitioner per engagement reviewed at π = 1; default `quality.ramp_up_full_review_count` = 10 |
| post_release_full_review_count | int | no | check ≥ 0 | first N submissions per practitioner after a Standard release takes effect; default 3 |
| dual_author_rate_bps | int | no | check between 0 and 10000 | share of items issued to ≥ 2 independent authors (agreement sample); default 1000; pilots 10000 |
| authors_per_overlap_item | int | no | check between 2 and 5 | default 2; pilots 3 |
| referee_double_review_rate_bps | int | no | check between 0 and 10000 | share of decisive standard reviews that also get a blind, non-decisive second review; default 500 |
| gold_injection_rate_bps | int | no | check between 0 and 2000 | share of production reservations served from the bound gold set; default 200 |
| gold_item_max_exposures | int | no | check ≥ 1 | a gold item served more than N times becomes a retirement candidate (leak risk); default 50 |
| blind_first | boolean | no | default true for `pairwise`/`ranked`, false otherwise | D-62 house default |
| rework_round_cap | int | no | check between 1 and 5 | D-48; default 2 |
| challenge_window_days | int | no | check between 1 and 60 | snapshot of `C10.challenge_window_days` at activation (default 7, D-39) |
| issue_categories | jsonb | no | | fixed list per engagement: `[{key, label, clause_family?}]`; zod `IssueCategoriesV1` |
| issue_categories_schema_version | int | no | default 1 | |
| agreement_target_kind | text | yes | check in (`absolute`,`ceiling_fraction`) | from SOW quality targets (`labs.GetSow`) |
| agreement_target_bps | int | yes | check between 0 and 10000 | α × 10,000, or fraction of ceiling × 10,000 |
| gold_accuracy_target_bps | int | yes | check between 0 and 10000 | |
| calibration_round_size | int | no | check between 3 and 50 | E-22 "10 briefs"; default 10 |
| calibration_threshold_count | int | no | check between 1 and calibration_round_size | E-22 "7 of 10"; default 7 |
| review_load_cap_per_day | int | yes | check ≥ 1 | A-12, D-34; null = `quality.referee_daily_review_cap` by brief type |
| sampling_key_version | int | no | | which HMAC sampling key (secret store) applies |
| effective_from | timestamptz | yes | | set on activation |

Indexes: `uq_review_policies__one_active` unique (engagement_id) where status = 'active'. Triggers: `review_policies__immutable_after_active`. PII: none.

#### quality.submission_assessments

Quality's view of one submission revision: how it was sampled and where it stands. Mutable aggregate · tenant (nullable for platform-owned qualification/calibration sets) · `quality_tenant`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `sba` |
| lab_org_id | uuid | yes | | tenant; null only for platform-owned sets |
| submission_id | uuid | no | `uq_submission_assessments__submission` | logical FK `work.submissions` (one per revision) |
| brief_id | uuid | no | | logical FK `work.briefs` |
| item_id | uuid | no | | logical FK `work.items` |
| engagement_id | uuid | yes | | null for qualification attempts |
| author_practitioner_id | uuid | no | | `pii:indirect` |
| field_id | uuid | no | | item's field (taxonomy, 11) |
| brief_type | text | no | check in (`pairwise`,`ranked`,`rubric_grade`,`rubric_author`,`reference_response`,`code`) | |
| purpose | text | no | check in (`production`,`pilot`,`qualification`,`calibration`,`ceiling`,`realism`,`gold_check`) | `gold_check` = injected gold item |
| standard_version_id | uuid | no | | copied from the brief's pin (C3, X2) |
| revision_no | int | no | check ≥ 1 | submission revision |
| previous_assessment_id | uuid | yes | FK self (lab_org_id, id) | rework chain |
| rework_round | int | no | default 0, check ≥ 0 | |
| review_policy_id | uuid | yes | FK review_policies | null for qualification and calibration (own rules) |
| sampling_reason | text | no | check in (`ramp_up`,`post_release`,`rework_resubmission`,`authenticity_signal`,`purpose_full_review`,`random`,`not_applicable`) | `not_applicable` for calibration and gold checks (auto-scored) |
| inclusion_probability_bps | int | no | check between 0 and 10000 | π × 10,000 used for this revision |
| sampling_draw_hex | char(16) | yes | check (~ '^[0-9a-f]{16}$') | first 8 bytes of the HMAC draw (§4.8.12) |
| is_sampled | boolean | no | | |
| status | text | no | check in (`awaiting_review`,`in_review`,`rework_requested`,`escalated`,`accepted`,`not_accepted`,`superseded`,`excluded`) | §3.1 |
| accepted_via | text | yes | check in (`auto_accept`,`referee_approval`,`challenge_outcome`,`escalation_approval`,`calibration_scored`) | |
| excluded_reason | text | yes | check in (`problem_report`,`brief_voided`,`item_withdrawn`) | |
| decided_at | timestamptz | yes | | terminal status time |
| challenge_window_closes_at | timestamptz | yes | | set when a decisive review is published |
| length_rate_ln | numeric(10,6) | yes | | ln((rationale and free-text characters + 1) / (focused minutes + 1)), set on `work.work_session.closed`; input to `time_length_anomaly` (§4.10) |

Indexes: `ix_submission_assessments__queue` (field_id, created_at) where status = 'awaiting_review'; `ix_submission_assessments__author` (author_practitioner_id, created_at desc); `ix_submission_assessments__tenant_engagement` (lab_org_id, engagement_id, status); `uq_submission_assessments__tenant_id` unique (lab_org_id, id). Triggers: `submission_assessments__sampling_immutable` (sampling columns cannot change after insert), `submission_assessments__accepted_terminal` (C5). PII: `author_practitioner_id` `pii:indirect`.

#### quality.reviews

One Referee's review of one submission revision. Mutable aggregate · tenant (nullable) · `quality_tenant`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `rev` |
| lab_org_id | uuid | yes | | tenant |
| assessment_id | uuid | no | FK submission_assessments (lab_org_id, id) | |
| submission_id | uuid | no | | denormalised |
| item_id | uuid | no | | denormalised |
| author_practitioner_id | uuid | no | | denormalised for RLS; `pii:indirect` |
| review_kind | text | no | check in (`standard`,`double_blind`,`item_adjudication`,`escalation`,`challenge`) | |
| is_decisive | boolean | no | check (is_decisive = (review_kind <> 'double_blind')) | double-blind reviews never affect the author |
| referee_practitioner_id | uuid | no | check (referee_practitioner_id <> author_practitioner_id) | `pii:indirect`; never returned to the author or a second Referee (D-40: pseudonymous Referee ID) |
| referee_qualification_id | uuid | no | FK referee_qualifications | field qualification used |
| field_id | uuid | no | | |
| is_adjacent_field | boolean | no | default false | |
| standard_version_id | uuid | no | check equals assessment's (trigger) | C3 |
| challenge_id | uuid | yes | FK challenges | set for `challenge` kind |
| escalation_reason | text | yes | check in (`standard_gap`,`outside_subspecialty`,`conflict_of_interest`,`rework_cap_reached`,`overlap_disagreement`) | |
| escalated_to | text | yes | check in (`second_referee`,`standards_author`) | |
| blind_first | boolean | no | | snapshot of policy |
| own_verdict | jsonb | yes | | Referee's own answers; zod `VerdictAnswersV1` |
| own_verdict_schema_version | int | yes | | |
| own_verdict_recorded_at | timestamptz | yes | | before reveal when blind-first |
| revealed_at | timestamptz | yes | | author's verdict shown |
| status | text | no | check in (`in_progress`,`decided`,`released`,`voided`) | §3.2 |
| decision | text | yes | check in (`approved`,`rework_requested`,`escalated`,`not_accepted`); `ck_reviews__decision_iff_decided`; `not_accepted` only when review_kind in (`escalation`,`challenge`) | |
| band | text | yes | check in (`exceeds`,`meets`,`approaching`,`below`) | D-61 score-band scheme; required when decided and decisive |
| outcome_type | text | yes | check in (`approved`,`approved_with_notes`,`returned_for_rework`,`not_accepted`,`escalated`) | E-27 header |
| cover_message | text | yes | check (char_length ≤ 5000) | to the author on rework |
| is_exemplary | boolean | no | default false | W-05 "Mark as exemplary" |
| rework_round | int | no | default 0 | |
| work_session_id | uuid | yes | | logical FK `work.work_sessions` (C1) |
| reserved_until | timestamptz | yes | | `quality.review_reservation_minutes` (default 120) |
| started_at | timestamptz | no | default now() | |
| decided_at | timestamptz | yes | | |

Indexes: `uq_reviews__one_active_decisive` unique (assessment_id) where is_decisive and status in ('in_progress','decided') and review_kind in ('standard','escalation'); `ix_reviews__referee` (referee_practitioner_id, status, started_at desc); `ix_reviews__tenant_item` (lab_org_id, item_id); `ix_reviews__reservation` (reserved_until) where status = 'in_progress'. Triggers: `reviews__pin_matches_assessment`, `reviews__decided_immutable` (decision columns frozen once decided). PII: practitioner IDs `pii:indirect`; `cover_message` `pii:indirect`.

#### quality.review_issues

A clause-cited problem pinned to part of a submission. Mutable aggregate (child of review) · tenant · `quality_tenant`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `iss` |
| lab_org_id | uuid | yes | | |
| review_id | uuid | no | FK reviews (lab_org_id, id) | |
| issue_no | int | no | `uq_review_issues__review_no` (review_id, issue_no) | display "Issue 1 of 3" |
| anchor_kind | text | no | check in (`question`,`span`,`step`,`criterion`,`region`,`time_range`,`general`) | W §0.10 |
| anchor | jsonb | no | | zod `IssueAnchorV1` (question key, offsets, box, time range) |
| anchor_schema_version | int | no | default 1 | |
| category_key | text | no | must be in the policy's `issue_categories` (domain check) | |
| clause_id | uuid | no | | logical FK `labs.standard_clauses`; must belong to `standard_version_id` (C3) |
| standard_version_id | uuid | no | | equals review's |
| severity | text | no | check in (`must_fix`,`note`) | |
| comment | text | no | check (char_length between 1 and 5000); `ck_review_issues__must_fix_min_words`: severity <> 'must_fix' or array_length(regexp_split_to_array(btrim(comment), '\s+'), 1) ≥ 15 | W-05 |
| suggested_correction | text | yes | check (char_length ≤ 2000) | |
| status | text | no | check in (`draft`,`open`,`replied`,`addressed`,`accepted`,`challenged`,`resolved`,`withdrawn`) | §3.3 |
| withdrawn_reason | text | yes | check (status <> 'withdrawn' or char_length(withdrawn_reason) ≥ 10) | |
| carried_from_issue_id | uuid | yes | FK self | issue re-checked in the next rework round |
| deleted_at | timestamptz | yes | | only while `draft` |
| resolved_at | timestamptz | yes | | |

Indexes: `ix_review_issues__review` (review_id, status); `ix_review_issues__clause` (lab_org_id, clause_id) for "clauses most cited" (E-26) and weak-clause analysis (L-05, A-09). PII: `comment`, `suggested_correction` `pii:indirect`.

#### quality.issue_messages

Thread entries on an issue, with visible edit history (an edit is a new row pointing at the edited one). Append-only ledger · tenant · `quality_tenant` (bodies erasable).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `ism` |
| lab_org_id | uuid | yes | | |
| issue_id | uuid | no | FK review_issues | |
| author_kind | text | no | check in (`referee`,`author`,`second_referee`,`qa_staff`,`system`) | |
| author_user_id | uuid | yes | | null for system |
| message_kind | text | no | check in (`reply`,`edit`,`mark_addressed`,`accept_as_noted`,`withdraw`,`challenge_link`,`report_comment`,`system_note`) | |
| edits_message_id | uuid | yes | FK self | for `edit` |
| body_sha256 | char(64) | yes | FK quality_texts (text_sha256) deferrable | §8.4 erasure |

Indexes: `ix_issue_messages__issue` (issue_id, recorded_at). Trigger: `issue_messages__append_only`.

#### quality.quality_texts

Erasable companion for free text referenced by append-only rows (`00_conventions.md` §8.4). Projection of text · inherits the referencing row's scope · retention per referencing row; only `app_retention` deletes.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `qtx` |
| text_sha256 | char(64) | no | `uq_quality_texts__sha` | SHA-256 of the UTF-8 body |
| lab_org_id | uuid | yes | | for tenant RLS |
| body | text | no | check (char_length ≤ 20000) | `pii:indirect` |
| erased_at | timestamptz | yes | | retention executor sets, then deletes body via redaction |

#### quality.challenges

A practitioner's written challenge to a decisive review, a qualification result or a calibration reference verdict. Mutable aggregate · tenant (nullable) · `quality_practitioner`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `chl` |
| ref | text | no | `uq_challenges__ref`; check (~ '^CH-[0-9A-HJKMNP-TV-Z]{6}$') | |
| lab_org_id | uuid | yes | | |
| subject_type | text | no | check in (`review`,`qualification_result`,`calibration_reference`) | E-28 component scopes |
| review_id | uuid | yes | FK reviews | for `review` |
| qualification_result_id | uuid | yes | | logical FK `vetting.qualification_results` |
| calibration_result_id | uuid | yes | FK calibration_results | for `calibration_reference` |
| gold_item_id | uuid | yes | FK gold_items | for `calibration_reference` |
| practitioner_id | uuid | no | | challenger; `pii:indirect` |
| field_id | uuid | no | | |
| standard_version_id | uuid | no | | version that applied (C3) |
| statement | text | yes | check (char_length ≤ 5000); on submit ≥ 50 words (W-05) | `pii:indirect`; frozen on submit |
| attachment_file_ids | uuid[] | no | default '{}' | `platform.files`, evidence bucket; max 10 |
| status | text | no | check in (`draft`,`submitted`,`assigned`,`decided`,`withdrawn`,`expired`) | §3.4 |
| second_referee_practitioner_id | uuid | yes | check (≠ practitioner_id) | |
| assignment_rule | text | yes | check in (`same_field`,`parent_field`,`standards_author`) | A-14 fallback disclosed |
| assignment_note | text | yes | | practitioner-visible when not `same_field` |
| conflict_exclusions | jsonb | no | default '[]' | `[{user_id, rule}]` computed at assignment (Ops §0.5) |
| sla_clock_id | uuid | yes | | `platform.sla_clocks`, definition `SLA-CHALLENGE` |
| window_closes_at | timestamptz | no | | |
| submitted_at, assigned_at, decided_at | timestamptz | yes | | |

Constraint `ck_challenges__one_subject`: exactly the subject column(s) matching `subject_type` are non-null (`calibration_reference` sets both `calibration_result_id` and `gold_item_id`). Indexes: `uq_challenges__one_open_per_review` unique (review_id) where status in ('submitted','assigned'); `ix_challenges__queue` (field_id, submitted_at) where status in ('submitted','assigned'); `ix_challenges__practitioner` (practitioner_id, created_at desc); `ix_challenges__second_referee` (second_referee_practitioner_id, status). Triggers: `challenges__statement_frozen_after_submit`.

#### quality.challenge_points

Each thing the practitioner contests, with its per-point outcome. Mutable child; frozen when the challenge is decided.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `chp` |
| lab_org_id | uuid | yes | | |
| challenge_id | uuid | no | FK challenges | |
| point_kind | text | no | check in (`overall_outcome`,`issue`,`clause_applied`,`criterion_band`,`reference_verdict`) | E-28 §3 |
| issue_id | uuid | yes | FK review_issues | for `issue` |
| criterion_key | text | yes | | for `criterion_band` (E-14) |
| outcome | text | yes | check in (`upheld`,`revised`,`overturned`) | required for every point at decision |
| outcome_reasoning | text | yes | check (char_length ≤ 5000) | per-point, practitioner-visible |

Indexes: `uq_challenge_points__natural` unique (challenge_id, point_kind, coalesce(issue_id::text, criterion_key, '')). Trigger: `challenge_points__frozen_after_decision`.

#### quality.challenge_decisions

The second Referee's decision. Append-only ledger · tenant (nullable) · `quality_practitioner`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `cdc` |
| lab_org_id | uuid | yes | | |
| challenge_id | uuid | no | `uq_challenge_decisions__challenge` | |
| outcome | text | no | check in (`upheld`,`revised`,`overturned`) | overall: `overturned` if the overall outcome point is overturned; `revised` if any point is revised or overturned; else `upheld` |
| decided_by_practitioner_id | uuid | no | | |
| decided_by_role | text | no | check in (`second_referee`,`cross_panel_referee`,`standards_author`) | |
| new_decision | text | yes | check in (`approved`,`rework_requested`,`not_accepted`) | revised review outcome |
| new_band | text | yes | check in (`exceeds`,`meets`,`approaching`,`below`) | |
| effect_on_assessment | text | no | check in (`none`,`accepted`,`rework_withdrawn`,`rework_reduced`,`result_revised`,`reference_corrected`) | |
| decision_record_id | uuid | no | | `standing.decision_records`; reasoning text lives there (§8.4) |
| on_time | boolean | no | | from the SLA clock at decision |

#### quality.referee_qualifications

A practitioner's capability to referee one field. Mutable aggregate · practitioner-global · `quality_practitioner`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `rfq` |
| practitioner_id | uuid | no | | |
| field_id | uuid | no | | |
| level_source | text | no | check in (`referee`,`standards_author`,`panel_lead`) | level at qualification (C18) |
| basis | jsonb | no | | `{credential_ids[], calibration_round_id, criteria_version}` |
| status | text | no | check in (`proposed`,`active`,`calibration_required`,`suspended`,`lapsed`,`withdrawn`) | §3.5 |
| load_cap_per_day | int | yes | check ≥ 1 | override; else policy or parameter |
| qualified_at | timestamptz | yes | | |
| last_calibrated_at | timestamptz | yes | | |
| last_calibration_round_id | uuid | yes | FK calibration_rounds | |
| suspended_by_restriction_id | uuid | yes | | logical FK `standing.restrictions` (scope `referee`) |
| decision_record_id | uuid | yes | | DR of the last status change |

Indexes: `uq_referee_qualifications__live` unique (practitioner_id, field_id) where status not in ('lapsed','withdrawn'); `ix_referee_qualifications__field_active` (field_id) where status = 'active'.

#### quality.referee_calibration_flags

Signals that a Referee should recalibrate (A-12, A-14). Never a sanction. Append-only ledger · staff-only · `quality_practitioner`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `rfl` |
| referee_qualification_id | uuid | no | FK | |
| practitioner_id | uuid | no | | |
| flag_kind | text | no | check in (`reversal_burst`,`reversal_rate_high`,`gold_accuracy_low`,`double_review_disagreement`,`comment_reported`,`self_requested`) | rules in §4.12 |
| metric_value_bps | int | yes | | observed value |
| comparison_value_bps | int | yes | | field reference value |
| n | int | yes | | |
| window_start, window_end | timestamptz | yes | | |
| rule_version | text | no | | |
| calibration_round_id | uuid | yes | FK calibration_rounds | scheduled paid round, if any |

#### quality.referee_assignments

Referee × project, field-locked (A-12). Mutable aggregate · tenant · `quality_tenant`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `rfa` |
| lab_org_id | uuid | no | | |
| project_id | uuid | no | | |
| engagement_id | uuid | yes | | null = all engagements of the project in the field |
| referee_qualification_id | uuid | no | FK referee_qualifications | |
| practitioner_id | uuid | no | | |
| field_id | uuid | no | | |
| is_adjacent_field | boolean | no | default false | |
| adjacent_reason | text | yes | check (not is_adjacent_field or char_length(adjacent_reason) ≥ 20) | shown on E-27 |
| approved_by_user_id | uuid | no | | QA lead |
| status | text | no | check in (`active`,`ended`) | |
| started_at | timestamptz | no | | |
| ended_at | timestamptz | yes | | |
| end_reason | text | yes | check in (`project_complete`,`referee_request`,`calibration_required`,`suspended`,`reassigned`,`conflict`) | |
| decision_record_id | uuid | yes | | required when adjacent |

Indexes: `uq_referee_assignments__active` unique (project_id, practitioner_id, coalesce(engagement_id, '00000000-0000-0000-0000-000000000000')) where status = 'active'; `uq_referee_assignments__tenant_id` (lab_org_id, id).

#### quality.gold_sets

A named reference-verdict set. Mutable aggregate · tenant (null for platform-owned) · `quality_tenant`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `gst` |
| lab_org_id | uuid | yes | | |
| project_id | uuid | yes | | |
| field_id | uuid | no | | |
| brief_type | text | no | same check as assessments | |
| name | text | no | check (char_length ≤ 200) | |
| source | text | no | check in (`client`,`adjudicated`,`mixed`) | A-13 |
| purpose | text | no | check in (`production_reference`,`calibration`,`qualification`,`referee_calibration`) | |
| status | text | no | check in (`active`,`archived`) | |

#### quality.gold_set_versions

Versioned document · scope of its set · `quality_tenant` / `quality_method`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `gsv` |
| lab_org_id | uuid | yes | | |
| gold_set_id | uuid | no | FK gold_sets | |
| version_no | int | no | `uq_gold_set_versions__set_version` | |
| standard_version_id | uuid | no | | bound (C3); comparisons only within this version |
| status | text | no | check in (`draft`,`published`,`superseded`) | §3.6 |
| item_count | int | no | default 0 | active items at publication |
| content_sha256 | char(64) | yes | | canonical JSON of (item_id, reference_values) sorted; set on publish |
| supersedes_version_id | uuid | yes | FK self | |
| published_at | timestamptz | yes | | |
| decision_record_id | uuid | yes | | `GOLD/publish` |

Triggers: `gold_set_versions__immutable_after_publish`.

#### quality.gold_items

One reference verdict. Content immutable once its version is published; only `status` and dispute/retire columns may change afterwards (trigger allows exactly those columns). Mutable child · `quality_tenant`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `gld` |
| lab_org_id | uuid | yes | | |
| gold_set_version_id | uuid | no | FK gold_set_versions | |
| item_id | uuid | no | `uq_gold_items__version_item` (gold_set_version_id, item_id) | logical FK `work.items`; must not originate from a qualification submission while `D09.qualification_answers_as_gold` = `never` |
| reference_values | jsonb | yes | | `{unit_key: value}`; zod `ReferenceValuesV1`; null while candidate |
| rationale | text | yes | check (char_length ≤ 5000); required when status ≠ `candidate` | shown on E-22 |
| adjudicator_count | int | no | default 0 | |
| adjudication_agreement_bps | int | yes | | observed pairwise agreement among adjudicators |
| status | text | no | check in (`candidate`,`active`,`disputed`,`retired`) | §3.7 |
| exposure_count | int | no | default 0 | gold-check serves |
| disputed_at | timestamptz | yes | | |
| retired_at | timestamptz | yes | | |
| retire_reason | text | yes | check in (`incorrect_reference`,`leaked`,`standard_changed`,`ambiguous`,`over_exposed`) | |
| retire_decision_record_id | uuid | yes | | `GOLD/retire` |

Indexes: `ix_gold_items__item` (item_id); `ix_gold_items__version_status` (gold_set_version_id, status).

#### quality.adjudications

One adjudicator's independent verdict on a gold candidate or a re-adjudication. Append-only ledger · `quality_tenant`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `gad` |
| lab_org_id | uuid | yes | | |
| gold_item_id | uuid | no | FK gold_items | |
| adjudicator_practitioner_id | uuid | yes | | null for `lab_reference` |
| adjudicator_user_id | uuid | no | | |
| adjudicator_role | text | no | check in (`referee`,`standards_author`,`lab_reference`) | |
| round | text | no | check in (`initial`,`re_adjudication`) | |
| values | jsonb | no | | `{unit_key: value}` |
| rationale_sha256 | char(64) | no | FK quality_texts | |
| work_session_id | uuid | yes | | C1 |

Index: `uq_adjudications__one_per_round` unique (gold_item_id, adjudicator_user_id, round, recorded_at::date).

#### quality.calibration_rounds

A paid set of calibration briefs for one practitioner (E-20 step 4, E-22) or one Referee (A-12). Mutable aggregate · practitioner-global (tenant when the set is client-provided) · `quality_practitioner`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `clr` |
| lab_org_id | uuid | yes | | |
| engagement_id | uuid | yes | | |
| purpose | text | no | check in (`practitioner_onboarding`,`practitioner_recalibration`,`referee_calibration`) | |
| practitioner_id | uuid | no | | |
| field_id | uuid | no | | |
| gold_set_version_id | uuid | no | FK gold_set_versions | |
| round_no | int | no | `uq_calibration_rounds__natural` (practitioner_id, coalesce(engagement_id, field_id), purpose, round_no) | |
| item_count | int | no | | |
| threshold_count | int | no | | snapshot from policy |
| status | text | no | check in (`issued`,`in_progress`,`scoring`,`completed`,`cancelled`) | §3.8 |
| outcome | text | yes | check in (`calibrated`,`below_threshold`) | |
| matched_count | int | yes | | over scored items |
| scored_count | int | yes | | excludes disputed / retired / problem-reported |
| pending_dispute_count | int | no | default 0 | E-22 "pending reference review" |
| first_completed_outcome | text | yes | | outcome at first completion; recalculation never lowers it (§10.1 Q-INV-9) |
| completed_at | timestamptz | yes | | |

#### quality.calibration_results

Per-brief comparison with the reference verdict; recalculation writes a new version. Append-only ledger · `quality_practitioner`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `clx` |
| lab_org_id | uuid | yes | | |
| calibration_round_id | uuid | no | FK calibration_rounds | |
| gold_item_id | uuid | no | FK gold_items | |
| brief_id | uuid | no | | |
| submission_id | uuid | no | | first revision only |
| unit_results | jsonb | no | | `{unit_key: {given, reference, match}}` |
| is_match | boolean | no | | all primary units match (§4.8.8) |
| deciding_clause_id | uuid | yes | | E-22 "the deciding clause" |
| status | text | no | check in (`scored`,`excluded_disputed`,`excluded_retired`,`excluded_problem_report`) | |
| result_version | int | no | `uq_calibration_results__version` (calibration_round_id, gold_item_id, result_version) | |
| supersedes_id | uuid | yes | FK self | |

#### quality.pilot_rounds

A lab's calibration batch with a go / revise / stop decision (L-10). Mutable aggregate · tenant · `quality_tenant`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `plt` |
| lab_org_id | uuid | no | | |
| project_id | uuid | no | `uq_pilot_rounds__project_round` (project_id, round_no) | |
| engagement_id | uuid | no | | |
| round_no | int | no | check ≥ 1 | `/pilot/:round` |
| standard_version_id | uuid | no | | |
| gold_set_version_id | uuid | yes | FK gold_set_versions | lab reference verdicts, if provided |
| planned_item_count | int | no | check > 0 | D-63 pilot size by brief type |
| practitioner_count | int | no | | |
| referee_count | int | no | | |
| status | text | no | check in (`planned`,`in_progress`,`results_ready`,`decided`,`cancelled`) | §3.9 |
| results_run_id | uuid | yes | FK agreement_runs | snapshot set shown on L-10 |
| decision | text | yes | check in (`go`,`revise`,`stop`) | |
| decision_note | text | yes | check (char_length between 20 and 5000) when decided | required (L-10) |
| decided_by_user_id | uuid | yes | | lab member with `pilots:decide` |
| decision_record_id | uuid | yes | | `PILOT/decide` |
| started_at, results_ready_at, decided_at | timestamptz | yes | | |

#### quality.pilot_criterion_results

SOW exit criteria evaluated for a pilot round. Mutable child; frozen when the pilot is decided.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `pcr` |
| lab_org_id | uuid | no | | |
| pilot_round_id | uuid | no | FK pilot_rounds (lab_org_id, id) | |
| sow_version_id | uuid | no | | logical FK `labs.sow_versions` |
| criterion_key | text | no | `uq_pilot_criterion_results__natural` (pilot_round_id, criterion_key) | |
| criterion_text | text | no | | snapshot of the SOW wording |
| metric | text | no | check in (`agreement`,`ceiling_fraction`,`gold_accuracy`,`referee_reversal_rate`,`minutes_per_item`,`realism_share`,`manual`) | |
| target | jsonb | no | | `{op, value}` with op `gte` or `lte` |
| observed | jsonb | yes | | `{value, ci_low, ci_high, n}` |
| evidence_snapshot_id | uuid | yes | FK agreement_snapshots | |
| status | text | no | check in (`met`,`not_met`,`not_measurable`) | `met` only if the whole CI satisfies the target, `not_met` if the whole CI fails it; otherwise `not_measurable` with "inconclusive at n" (§4.8.10) |

#### quality.reference_disagreement_actions

L-10 row actions on items where practitioners disagree with the lab's reference verdicts. Append-only ledger · tenant.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `rda` |
| lab_org_id | uuid | no | | |
| pilot_round_id | uuid | yes | FK pilot_rounds | |
| gold_item_id | uuid | no | FK gold_items | |
| action | text | no | check in (`reference_wrong`,`clarify_standard`,`practitioners_wrong`) | |
| note_sha256 | char(64) | yes | FK quality_texts | |
| acted_by_user_id | uuid | no | | lab researcher |
| follow_up_id | uuid | yes | | new gold item version, or 13's draft Standard version (returned by 13 via event) |

#### quality.rating_observations

Every judgment that can be compared, normalised to one value per (item, unit, rater, source). The only input to agreement and accuracy computation. Projection (rebuildable from 15's submissions and this module's reviews and adjudications) · tenant (nullable) · `quality_tenant`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `rob` |
| lab_org_id | uuid | yes | | |
| project_id | uuid | yes | | |
| engagement_id | uuid | yes | | |
| item_id | uuid | no | | |
| unit_key | text | no | check (~ '^(pref\|rank:[0-9]+>[0-9]+\|crit:[a-z0-9_.-]+\|total\|decision\|check:[a-z0-9_.-]+\|realism)$') | §4.8.2 |
| scale_kind | text | no | check in (`nominal`,`ordinal`,`interval`) | |
| scale_key | text | no | | e.g. `pref_dir3`, `pref7`, `rubric_0135`, `rubric_1to5`, `binary`, `review_decision` |
| value_num | numeric(10,4) | yes | | ordinal position or interval value |
| value_cat | text | yes | | nominal category |
| rater_practitioner_id | uuid | yes | | null only for `lab_reference` |
| rater_role | text | no | check in (`author`,`referee`,`double_blind_referee`,`adjudicator`,`ceiling_rater`,`lab_reference`) | |
| source_type | text | no | check in (`submission`,`review`,`adjudication`,`gold_reference`) | |
| source_id | uuid | no | `uq_rating_observations__source` (source_type, source_id, unit_key) | |
| submission_revision_no | int | yes | | |
| is_first_revision | boolean | no | | true for an author's first submitted revision |
| is_final | boolean | no | | true for the revision that was accepted |
| is_independent | boolean | no | | §4.8.3: author first revisions, blind-first Referee verdicts recorded before reveal, double-blind reviews, ceiling ratings, adjudications |
| purpose | text | no | same check as assessments | |
| standard_version_id | uuid | no | | |
| field_id | uuid | no | | |
| brief_type | text | no | | |
| clause_id | uuid | yes | | clause the unit is anchored to (criterion units) |
| excluded | boolean | no | default false | problem report, voided brief, withdrawn item |
| observed_at | timestamptz | no | | submission or decision time |

Constraint `ck_rating_observations__one_value`: exactly one of `value_num`, `value_cat` is non-null, matching `scale_kind`. Indexes: `ix_rating_observations__compute` (lab_org_id, project_id, unit_key, item_id) where not excluded; `ix_rating_observations__item` (item_id); `ix_rating_observations__rater` (rater_practitioner_id, observed_at). PII: `rater_practitioner_id` `pii:indirect`. Volume: about 6 rows per submission (1 preference + ~5 criteria); 100k submissions ≈ 600k rows ≈ 90 MB with indexes (upgrade trigger, §8).

#### quality.agreement_methods

The versioned statistical method (§4.8). Versioned document · public (method note on M-33, L-11 method card) · `quality_method`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `agm` |
| method_key | text | no | `uq_agreement_methods__key_version` (method_key, version_no) | `AGR` |
| version_no | int | no | | `AGR-1` at MVP |
| status | text | no | check in (`draft`,`active`,`superseded`) | one active |
| spec | jsonb | no | | zod `AgreementMethodSpecV1` (§4.8.11) |
| spec_schema_version | int | no | default 1 | |
| spec_sha256 | char(64) | no | | |
| plain_summary | text | no | | method note text |
| approved_by_user_id | uuid | yes | | `data_owner` |
| decision_record_id | uuid | yes | | `METHOD/publish` (changes Ledger inputs, so consequential) |
| activated_at | timestamptz | yes | | |

#### quality.ceiling_references

Published external human–human agreement figures, displayed only as labelled references (L-11 "published reference ceiling"). Reference data · public · `quality_method`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `crf` |
| label | text | no | | e.g. "GDPval human–human agreement" |
| citation | text | no | | full citation; never displayed without it |
| source_url | text | yes | | |
| statistic | text | no | check in (`percent_agreement`,`krippendorff_alpha`,`cohen_kappa`,`fleiss_kappa`,`other`) | |
| value_bps | int | no | | |
| n_items | int | yes | | |
| task_family | text | no | | brief type and domain it describes |
| status | text | no | check in (`active`,`retired`) | |

#### quality.agreement_runs

One computation over a frozen set of observations. Mutable aggregate (job record) · tenant (nullable) · `quality_method`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `agn` |
| lab_org_id | uuid | yes | | null for network-scope runs |
| project_id | uuid | yes | | |
| trigger | text | no | check in (`schedule_daily`,`schedule_weekly`,`batch_prepared`,`pilot_results`,`ceiling_measurement`,`gold_change`,`manual_recompute`,`ledger_freeze`) | |
| method_version_id | uuid | no | FK agreement_methods | |
| as_of | timestamptz | no | | observations with observed_at ≤ as_of |
| input_sha256 | char(64) | yes | | SHA-256 over canonical sorted observation tuples (§4.8.12) |
| observation_count | int | yes | | |
| seed_hex | char(32) | no | | 128-bit PRNG seed (§4.8.12) |
| status | text | no | check in (`queued`,`running`,`completed`,`failed`) | §3.12 |
| error_code | text | yes | | |
| job_run_id | uuid | yes | | `platform.job_runs` |
| started_at, completed_at | timestamptz | yes | | |

#### quality.agreement_snapshots

One computed figure for one scope. Append-only ledger (frozen figures feed `ledger.metric_values`) · tenant (nullable) · `quality_method`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `agr` |
| run_id | uuid | no | FK agreement_runs | |
| lab_org_id | uuid | yes | | |
| metric_kind | text | no | check in (`panel_agreement`,`expert_ceiling`,`referee_agreement`,`referee_author_agreement`,`adjudicator_agreement`,`gold_accuracy`,`observed_agreement`,`review_outcome_rate`,`challenge_rate`,`reversal_rate`,`realism_share`,`cohort_disparity`) | |
| scope_kind | text | no | check in (`network`,`field`,`project`,`engagement`,`standard_version`,`clause`,`criterion`,`batch`,`pilot_round`,`gold_set_version`,`referee`,`practitioner`,`cohort`) | |
| scope_key | text | no | | canonical `k=v;` string of all scope values, sorted |
| project_id, field_id, standard_version_id, clause_id, delivery_batch_id, pilot_round_id, subject_practitioner_id | uuid | yes | | hot filter columns mirroring scope |
| unit_key | text | yes | | null = all primary units pooled |
| period_start | timestamptz | yes | | null = cumulative to `as_of` |
| period_end | timestamptz | no | | = run's as_of for cumulative |
| coefficient | text | no | check in (`krippendorff_alpha`,`cohen_kappa`,`fleiss_kappa`,`gwet_ac1`,`percent_agreement`,`proportion`,`hajek_proportion`,`difference`) | |
| scale_kind | text | yes | | |
| value | numeric(9,6) | yes | | null when not computable |
| ci_low, ci_high | numeric(9,6) | yes | | |
| ci_method | text | no | check in (`bootstrap_bca`,`bootstrap_percentile`,`wilson`,`wilson_kish`,`none`) | |
| confidence_bps | int | no | default 9500 | |
| bootstrap_replicates | int | yes | | |
| n_units | int | no | | pairable units (agreement) or scored units (accuracy) |
| n_pairable_values | int | yes | | Krippendorff n |
| n_raters | int | yes | | distinct raters contributing |
| n_items | int | no | | |
| n_eff | numeric(12,2) | yes | | Kish effective n for weighted proportions |
| observed_disagreement, expected_disagreement | numeric(12,8) | yes | | D_o, D_e |
| prevalence_flag | boolean | no | default false | §4.8.5 |
| ceiling_kind | text | no | check in (`project_measured`,`pooled_task_family`,`published_reference`,`none`) | |
| ceiling_snapshot_id | uuid | yes | FK self | |
| ceiling_reference_id | uuid | yes | FK ceiling_references | |
| delta_vs_ceiling, delta_ci_low, delta_ci_high | numeric(9,6) | yes | | §4.9.4 |
| ceiling_status | text | yes | check in (`above`,`consistent`,`below`,`no_ceiling`) | §4.9.4 |
| target_value | numeric(9,6) | yes | | |
| target_status | text | no | check in (`meets`,`below`,`inconclusive`,`not_set`) | |
| reporting_state | text | no | check in (`reportable`,`preliminary`,`insufficient_n`,`not_computable`) | §4.8.10 |
| method_version_id | uuid | no | | |
| input_sha256 | char(64) | no | | |

Indexes: `ix_agreement_snapshots__lookup` (lab_org_id, project_id, metric_kind, scope_kind, period_end desc); `ix_agreement_snapshots__run` (run_id); `uq_agreement_snapshots__run_scope` unique (run_id, metric_kind, scope_key, coalesce(unit_key,''), coalesce(period_start, '-infinity')).

#### quality.item_verdicts

The final accepted verdict per item; each change is a new version. Append-only ledger · tenant · `quality_tenant` (content deleted with tenant content; metadata kept).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `ivd` |
| lab_org_id | uuid | no | | |
| item_id | uuid | no | `uq_item_verdicts__item_version` (item_id, version_no) | |
| version_no | int | no | check ≥ 1 | |
| supersedes_id | uuid | yes | FK self (lab_org_id, id) | |
| verdict | jsonb | no | | `{unit_key: value, rationale_submission_ids[]}`; zod `ItemVerdictV1` |
| verdict_schema_version | int | no | default 1 | |
| how_reached | text | no | check in (`single_author`,`unanimous`,`majority`,`referee`,`escalated`) | §4.4 (`single_author` added, see §11 Q-2) |
| source_submission_ids | uuid[] | no | | accepted final revisions |
| deciding_review_id | uuid | yes | FK reviews | for `referee`, `escalated` |
| standard_version_id | uuid | no | | |
| finalised_reason | text | no | check in (`initial`,`challenge_outcome`,`reference_correction`,`lab_issue_rework`) | |

#### quality.authenticity_signals

A non-decisive indicator of possible AI substitution or fraud. Mutable aggregate · practitioner (tenant column for project context) · `quality_practitioner`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `aus` |
| lab_org_id | uuid | yes | | |
| subject_practitioner_id | uuid | no | | |
| submission_id, brief_id, item_id | uuid | yes | | |
| signal_type | text | no | check in (`referee_suspicion`,`client_flag`,`time_length_anomaly`,`near_duplicate_text`,`stylistic_shift`,`model_output_similarity`,`insertion_burst`) | allowlist (C9) |
| signal_class | text | no | check: `detector` for `stylistic_shift`, `model_output_similarity`; `process` for `time_length_anomaly`, `near_duplicate_text`, `insertion_burst`; `human` for `referee_suspicion`, `client_flag` | |
| strength | text | no | check in (`weak`,`moderate`,`strong`) | rule output; human signals default `moderate` |
| score | numeric(10,4) | yes | | e.g. robust z |
| rule_id | text | yes | | |
| rule_version | text | yes | | |
| details | jsonb | no | default '{}' | statistics only; never content, never keystrokes |
| status | text | no | check in (`recorded`,`suppressed`,`linked`,`closed`) | §3.10 |
| suppressed_reason | text | yes | check in (`policy_allows_tool`,`duplicate`,`rule_retired`) | A-15 "project allowed grammar tools" |
| investigation_id | uuid | yes | FK authenticity_investigations | |
| reported_by_user_id | uuid | yes | | human signals |

Indexes: `ix_authenticity_signals__subject` (subject_practitioner_id, created_at desc); `ix_authenticity_signals__queue` (status, created_at) where status = 'recorded'.

#### quality.authenticity_investigations

Investigation to the A-15 evidence standard. Mutable aggregate · staff-only · `quality_practitioner`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `aui` |
| lab_org_id | uuid | yes | | project context |
| subject_practitioner_id | uuid | no | | |
| project_id | uuid | yes | | |
| status | text | no | check in (`open`,`needs_corroboration`,`awaiting_account`,`analysis`,`decided`) | §3.11 |
| independent_signal_count | int | no | default 0 | distinct signal types with independent sources |
| has_non_detector_signal | boolean | no | default false | |
| analysis_sha256 | char(64) | yes | FK quality_texts | qualified human's written analysis |
| analyst_user_id | uuid | yes | | |
| account_requested_at | timestamptz | yes | | practitioner asked for their account |
| account_received_at | timestamptz | yes | | |
| account_request_waived | boolean | no | default false | |
| waiver_legal_approver_id | uuid | yes | check (not account_request_waived or waiver_legal_approver_id is not null) | Legal approval |
| evidence_item_ids | uuid[] | no | default '{}' | `standing.evidence_items` via `AttachEvidence` |
| outcome | text | yes | check in (`cleared`,`coaching`,`restriction_proposed`) | |
| decision_record_id | uuid | yes | | `AUTH/<outcome>` |
| decided_at | timestamptz | yes | | |

#### quality.lab_issues

Lab feedback routed through Referees (L-14; v1; MVP uses tagged support threads). Mutable aggregate · tenant · `quality_tenant`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `lis` |
| ref | text | no | `uq_lab_issues__ref`; check (~ '^LI-[0-9A-HJKMNP-TV-Z]{6}$') | |
| lab_org_id | uuid | no | | |
| project_id | uuid | no | | |
| category | text | no | check in (`standard_unclear`,`systematic_error`,`item_level_error`,`content_problem`,`delivery_format`) | |
| title | text | no | check (char_length between 3 and 200) | |
| description | text | no | check (char_length ≤ 5000) | lab wording; visible to the Referee, not the practitioner |
| linked_clause_id | uuid | yes | | |
| is_about_one_practitioner | boolean | no | default false | |
| routed_practitioner_id | uuid | yes | | resolved server-side from a pseudonym; never returned to the lab |
| owner_kind | text | no | check in (`referee`,`delivery_lead`,`standards_author`) | |
| owner_practitioner_id | uuid | yes | | |
| owner_user_id | uuid | yes | | |
| status | text | no | check in (`open`,`awaiting_lab`,`in_progress`,`resolved`) | §3.13 |
| resolution_type | text | yes | check in (`standard_clarified`,`items_reworked`,`practitioner_feedback_given`,`no_change_explained`,`escalated`); required when resolved | |
| resolution_note | text | yes | check (char_length ≤ 5000) | |
| resolution_standard_version_id | uuid | yes | | |
| reworked_item_count | int | yes | | |
| raised_by_user_id | uuid | no | | |
| first_response_due_at | timestamptz | yes | | `quality.lab_issue_first_response_hours` (see §11 Q-11) |
| resolved_at | timestamptz | yes | | |

#### quality.lab_issue_items

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| lab_org_id | uuid | no | | |
| lab_issue_id | uuid | no | FK lab_issues (lab_org_id, id) | |
| item_id | uuid | no | `uq_lab_issue_items__natural` (lab_issue_id, item_id) | |

#### quality.lab_issue_messages

Append-only ledger · tenant.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `lim` |
| lab_org_id | uuid | no | | |
| lab_issue_id | uuid | no | FK lab_issues (lab_org_id, id) | |
| author_kind | text | no | check in (`lab_member`,`referee`,`delivery_lead`,`standards_author`,`system`) | shown as role, never name or email (L-14) |
| author_user_id | uuid | yes | | |
| visibility | text | no | check in (`lab_and_staff`,`internal`) | `internal` = Referee and staff only |
| body_sha256 | char(64) | no | FK quality_texts | |

#### Deferred tables (v2)

`quality.ablation_studies` (L-23, M-44: project, conditions, base model, eval sets, pre-registration hash and date, status `requested`, `pre_registered`, `training`, `evaluating`, `reported`, result file, delta per eval with CI) and `quality.model_error_findings` (L-24: failure mode, field, n items, model agreement on the wrong answer, practitioner agreement snapshot ID, severity, example item IDs). Both are tenant tables designed when L-23/L-24 are scheduled; the pre-registration hash must be stored before any result row (append-only).

#### Reporting views (published language for 20 Open Ledger)

| View | Grain | Feeds | Rule |
|---|---|---|---|
| `quality.rv_project_agreement` | project × period (week, quarter) × unit_key | LG-IAA | Latest `panel_agreement` snapshot per scope from completed runs; includes value, CI, n_units, n_raters, ceiling_kind, ceiling value, reporting_state, method version |
| `quality.rv_project_gold_accuracy` | project × period | LG-GOLD | `gold_accuracy` snapshots, Wilson or bootstrap CI as recorded |
| `quality.rv_review_challenges` | field × period | LG-REF-REV | counts: decisive reviews published, challenges submitted, decided, revised, overturned, on time; rates derived in 20 |
| `quality.rv_review_coverage` | engagement × period | L-11, A-11 | sampled share by stratum, π, Hájek-weighted rework rate |

Views are `security_invoker`, readable by `app_system` only; 20 applies its own suppression (n ≥ 30 public, ≥ 5 lab). These views are row-grain and keep their owner names; `34` §6.3 is the canonical reporting-view catalogue and lists them under these names (`35` R-008). 20 pre-aggregates nothing it cannot recompute from them.

## 3. State machines

All transitions use `where id = $1 and status = $expected` and increment `lock_version` (`00_conventions.md` §8.5). Events are written to the outbox in the same transaction.

### 3.1 Submission assessment (`quality.submission_assessments.status`)

```mermaid
stateDiagram-v2
  [*] --> awaiting_review : SampleSubmission [sampled]
  [*] --> accepted : AutoAcceptSubmission [not sampled] or RecordCalibrationResult
  [*] --> escalated : SampleSubmission [rework round over cap]
  awaiting_review --> in_review : StartReview
  in_review --> awaiting_review : ReleaseReview or reservation expired
  in_review --> accepted : ApproveSubmission [no open must_fix]
  in_review --> rework_requested : RequestRework [at least one must_fix, round below cap]
  in_review --> escalated : EscalateReview or RequestRework [round at cap]
  escalated --> accepted : ApproveSubmission by escalation reviewer
  escalated --> not_accepted : DecideEscalation [not_accepted]
  escalated --> rework_requested : RequestRework [reason is not rework_cap_reached]
  rework_requested --> superseded : work.brief.resubmitted
  rework_requested --> accepted : DecideChallenge [rework withdrawn]
  not_accepted --> accepted : DecideChallenge [overturned or revised to approved]
  awaiting_review --> excluded : ExcludeAssessment
  in_review --> excluded : ExcludeAssessment
  rework_requested --> excluded : ExcludeAssessment
  accepted --> [*]
  superseded --> [*]
  excluded --> [*]
```

| From | To | Command or event | Guard | Side effects (writes, events, DR, SLA clock, notifications) |
|---|---|---|---|---|
| — | awaiting_review | `SampleSubmission` (handler of `work.brief.submitted` / `work.brief.resubmitted`) | draw u < π (§4.8.12) or a forced stratum applies | insert assessment with sampling columns; upsert rating observations; `quality.submission.sampled` |
| — | accepted | `AutoAcceptSubmission` | not sampled; purpose ≠ qualification | `accepted_via = auto_accept`; `quality.submission.accepted`; triggers `FinaliseItemVerdict` check |
| — | accepted | `RecordCalibrationResult` (system) | purpose in (`calibration`, `gold_check`) | auto-scored, never Referee-gated; `accepted_via = calibration_scored`; `quality.submission.accepted` |
| — | escalated | `SampleSubmission` | `rework_round > review_policies.rework_round_cap` | escalation review requested (`escalation_reason = rework_cap_reached`) for a second Referee; `quality.review.escalated` |
| awaiting_review | in_review | `StartReview` | Referee field-qualified, unconflicted, under load cap, not the author | review row `in_progress`; `quality.review.started`, on which 15 runs `OpenReviewSession` (subject `review`, `review_kind = review`; `35` R-038) |
| in_review | awaiting_review | `ReleaseReview` / job `quality.release_stale_reviews` | reservation expired or Referee releases | review `released`; time already logged stays paid |
| in_review | accepted | `ApproveSubmission` | no `must_fix` issue in `draft`/`open`/`replied`/`addressed`; band set | drafts → `open`; `quality.review.approved`, `quality.submission.accepted`; challenge window starts; notification to author (S-30 "A Referee reviewed your brief") |
| in_review | rework_requested | `RequestRework` | ≥ 1 `must_fix`; `rework_round < cap` | `quality.review.rework_requested` (15 reopens the brief for paid rework); challenge window starts |
| in_review | escalated | `EscalateReview`, or `RequestRework` at cap | reason required | `quality.review.escalated`; queued for second Referee or Standards Author |
| escalated | accepted / not_accepted / rework_requested | decision on the `escalation` review | `not_accepted` requires every `must_fix` issue to stay open with a reason; DR `REVIEW/not_accepted` | `quality.submission.accepted` or `quality.submission.not_accepted` (17 applies D-26); challenge window starts |
| rework_requested | superseded | `work.brief.resubmitted` | — | new assessment for the new revision, `rework_round + 1`, `sampling_reason = rework_resubmission` (π = 1), same Referee preferred |
| rework_requested, not_accepted | accepted | `DecideChallenge` | outcome withdraws all must-fix points or overturns the outcome | `accepted_via = challenge_outcome`; `quality.submission.accepted` (17 pays per D-26 / C5); item verdict re-evaluated |
| awaiting_review, in_review, rework_requested | excluded | `ExcludeAssessment` (handlers of `work.problem_report.submitted` on that brief, `work.brief.voided`) | — | observations `excluded = true`; open review `voided`; time stays paid (15/17) |

`accepted` is terminal (C5, trigger `submission_assessments__accepted_terminal`). A later challenge on an accepted submission can change the band and the Review record, never acceptance.

### 3.2 Review (`quality.reviews.status`)

```mermaid
stateDiagram-v2
  [*] --> in_progress : StartReview
  in_progress --> decided : ApproveSubmission or RequestRework or EscalateReview or DecideChallenge or SubmitDoubleBlindReview
  in_progress --> released : ReleaseReview or reservation expired
  in_progress --> voided : ExcludeAssessment
  decided --> [*]
  released --> [*]
  voided --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | in_progress | `StartReview` | see §5.1; if `blind_first`, the author's verdict is withheld from the response until `RecordOwnVerdict` | `reserved_until = now() + quality.review_reservation_minutes`; `quality.review.started` |
| in_progress | in_progress | `RecordOwnVerdict` | blind-first; before reveal | sets `own_verdict`, `own_verdict_recorded_at`, `revealed_at`; observation with `is_independent = true` |
| in_progress | decided | decision commands | decision-specific guards (§5.1) | decision columns frozen; events per decision |
| in_progress | released | `ReleaseReview`, job | — | assessment back to `awaiting_review`; draft issues soft-deleted |
| in_progress | voided | `ExcludeAssessment` | — | — |

### 3.3 Review issue (`quality.review_issues.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : RaiseReviewIssue
  draft --> open : review decided
  open --> replied : ReplyToIssue
  replied --> replied : ReplyToIssue
  open --> addressed : MarkIssueAddressed
  replied --> addressed : MarkIssueAddressed
  addressed --> resolved : ResolveIssue on re-review
  addressed --> open : ReopenIssue on re-review
  open --> accepted : AcceptIssue
  replied --> accepted : AcceptIssue
  open --> challenged : SubmitChallenge
  replied --> challenged : SubmitChallenge
  challenged --> resolved : DecideChallenge [point upheld]
  challenged --> withdrawn : DecideChallenge [point overturned]
  open --> withdrawn : WithdrawIssue
  replied --> withdrawn : WithdrawIssue
  accepted --> [*]
  resolved --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | draft | `RaiseReviewIssue` | review `in_progress`; category in policy list; clause in pinned version; must-fix comment ≥ 15 words; tone lint passes (banned words, unqualified judgments without a clause) | issue row; draft may be edited or soft-deleted until decision |
| draft | open | review decided | — | visible to author (E-27) and on L-13 after the item clears review |
| open, replied | replied | `ReplyToIssue` | author, Referee or second Referee | `issue_messages` row (append-only, edits visible) |
| open, replied | addressed | `MarkIssueAddressed` | author; assessment `rework_requested` | re-review shows "Changed since your review" |
| addressed | resolved / open | `ResolveIssue` / `ReopenIssue` | same review chain, next round | reopen carries the issue forward (`carried_from_issue_id`) |
| open, replied | accepted | `AcceptIssue` ("Accept as noted" / "Mark as understood") | author | closes the author's side |
| open, replied | challenged | `SubmitChallenge` including this issue | challenge window open | locked; shows "With second Referee" |
| challenged | resolved / withdrawn | `DecideChallenge` | per-point outcome | overturned points become `withdrawn` with reason `overturned_on_challenge` |
| open, replied | withdrawn | `WithdrawIssue` | Referee; reason ≥ 10 chars | issues seen by the author are never deleted, only withdrawn (W-05) |

### 3.4 Challenge (`quality.challenges.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : SaveChallengeDraft
  draft --> submitted : SubmitChallenge [window open]
  draft --> expired : window closed
  submitted --> assigned : AssignSecondReferee [eligible and unconflicted]
  assigned --> submitted : DeclineChallengeAssignment
  submitted --> withdrawn : WithdrawChallenge
  assigned --> withdrawn : WithdrawChallenge
  assigned --> decided : DecideChallenge
  decided --> [*]
  withdrawn --> [*]
  expired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | draft | `SaveChallengeDraft` | subject is a decisive review, a qualification result or a calibration reference; practitioner is its author | draft autosaved; persists until the window closes |
| draft | submitted | `SubmitChallenge` | `now() < window_closes_at`; ≥ 1 point; statement ≥ 50 words, ≤ 5,000 chars; no other open challenge on the subject | `StartClock(SLA-CHALLENGE, business days = C10.challenge_sla_business_days)`; challenged issues → `challenged`; `quality.challenge.submitted`; auto-assignment attempted in the same transaction |
| draft | expired | job `quality.expire_challenge_drafts` | window closed | none to the practitioner beyond E-28's closed-window copy |
| submitted | assigned | `AssignSecondReferee` | eligible set (§4.3) non-empty; candidate not in `conflict_exclusions` | `quality.challenge.assigned` (Referee ID and decision date to the practitioner); work session for the challenge review |
| assigned | submitted | `DeclineChallengeAssignment` | second Referee declares a conflict or is unavailable | reassignment; clock continues (no pause reason exists for this) |
| submitted, assigned | withdrawn | `WithdrawChallenge` | practitioner | `StopClock`; issues back to previous status |
| assigned | decided | `DecideChallenge` | decider is the assigned second Referee; every point has an outcome and reasoning; DR | `challenge_decisions` row; DR `REVIEW/upheld`, `REVIEW/revised` or `REVIEW/overturned`; `StopClock`; effects §4.3; `quality.challenge.decided` |

### 3.5 Referee qualification (`quality.referee_qualifications.status`)

```mermaid
stateDiagram-v2
  [*] --> proposed : ProposeRefereeQualification
  proposed --> active : QualifyReferee [level at least referee and calibrated]
  proposed --> withdrawn : WithdrawRefereeQualification
  active --> calibration_required : SetRefereeStatus by QA lead
  calibration_required --> active : calibration round calibrated
  active --> suspended : standing.restriction.imposed [scope referee or account]
  calibration_required --> suspended : standing.restriction.imposed
  suspended --> active : standing.restriction.lifted
  active --> lapsed : record.level.changed below referee
  calibration_required --> lapsed : record.level.changed below referee
  suspended --> lapsed : record.level.changed below referee
  active --> withdrawn : WithdrawRefereeQualification
  lapsed --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | proposed | `ProposeRefereeQualification` (handler of `record.level.changed` to ≥ `referee`, or QA lead) | field credential verified (`profile.GetVerificationStatus`) | paid Referee calibration round scheduled |
| proposed | active | `QualifyReferee` | `record.GetLevel ≥ referee`; latest `referee_calibration` round `calibrated`; actor `qa_lead` field-qualified | DR `REFEREE/qualify`; `quality.referee.qualified` |
| active | calibration_required | `SetRefereeStatus` | human QA lead decision citing a flag; DR `REFEREE/calibration_required` (pauses new assignments, does not end any engagement or lower any level) | `quality.referee.status_changed`; paid round scheduled; open reviews finish normally |
| calibration_required | active | `quality.calibration_round.completed` (own) | outcome `calibrated` | `quality.referee.status_changed` |
| any live | suspended / active | `standing.restriction.imposed` / `lifted` | restriction scope `referee` or `account` | assignments ended with `end_reason = suspended`; open reviews released |
| any live | lapsed | `record.level.changed` | new level < `referee` (only via C4, X13) | assignments ended; `quality.referee.status_changed` |
| proposed, active | withdrawn | `WithdrawRefereeQualification` | the practitioner | assignments ended |

### 3.6 Gold set version (`quality.gold_set_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : CreateGoldSet or DraftGoldSetVersion
  draft --> published : PublishGoldSetVersion
  published --> superseded : PublishGoldSetVersion of a newer version
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | draft | `CreateGoldSet` / `DraftGoldSetVersion` | gold set's Standard version exists; D-09 guard on qualification-derived items | — |
| draft | published | `PublishGoldSetVersion` | every non-retired item `active`, adjudicated by ≥ `quality.min_adjudicators` (default 2, D-63 per field) plus a Standards Author resolution where they disagreed; rationale present; actor `qa_lead` or Standards Author with `gold_sets:approve`, different from the only adjudicator of any item | `content_sha256`; DR `GOLD/publish`; `quality.gold_set.published`; previous published version → `superseded` |

### 3.7 Gold item (`quality.gold_items.status`)

```mermaid
stateDiagram-v2
  [*] --> candidate : AddGoldCandidate
  candidate --> active : AdjudicateGoldItem [consensus reached]
  active --> disputed : FlagGoldDispute
  disputed --> active : AdjudicateGoldItem [reference confirmed]
  disputed --> retired : RetireGoldItem
  active --> retired : RetireGoldItem
  candidate --> retired : RetireGoldItem
  retired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | candidate | `AddGoldCandidate` | item is in scope; not a qualification answer while D-09 = `never` | — |
| candidate | active | `AdjudicateGoldItem` | ≥ min adjudicators submitted independently; consensus rule (§4.5) or Standards Author resolution | `reference_values`, `rationale`, `adjudication_agreement_bps` |
| active | disputed | `FlagGoldDispute` (job rule §4.5, upheld `calibration_reference` challenge, or L-10 `reference_wrong`) | — | excluded from new scoring immediately; affected calibration results get `pending_dispute_count`; `quality.gold_item.disputed` |
| disputed | active | `AdjudicateGoldItem` (`re_adjudication`) | ≥ min fresh adjudicators who did not set the original reference | scoring resumes |
| any | retired | `RetireGoldItem` | DR `GOLD/retire` | `quality.gold_item.retired`; recalculation job removes it from every score it was in, never lowering a pass (§10.1) |

### 3.8 Calibration round (`quality.calibration_rounds.status`)

```mermaid
stateDiagram-v2
  [*] --> issued : StartCalibrationRound
  issued --> in_progress : first calibration brief submitted
  in_progress --> scoring : last calibration brief submitted
  scoring --> completed : RecordCalibrationResult [all briefs scored or excluded]
  completed --> completed : ReviseCalibrationResult
  issued --> cancelled : CancelCalibrationRound
  in_progress --> cancelled : CancelCalibrationRound
  completed --> [*]
  cancelled --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | issued | `StartCalibrationRound` (handler of `work.training.completed` when calibration is required, D-45, `35` R-099; handler of `record.promotion.submitted` for `referee_calibration`, R-058; or `SetRefereeStatus`; or practitioner "Start another round") | active gold set version with ≥ `calibration_round_size` active items the practitioner has not seen | `quality.calibration_round.issued` (15 issues the paid calibration briefs) |
| issued, in_progress | in_progress, scoring | `work.brief.submitted` (calibration) | — | per-brief `RecordCalibrationResult` |
| scoring | completed | `RecordCalibrationResult` | all briefs scored or excluded | outcome = `calibrated` iff `matched_count ≥ threshold_count` scaled per §4.6; `quality.calibration_round.completed` (14 onboarding step, 17 pay, Referee status) |
| completed | completed | `ReviseCalibrationResult` (system, after a reference correction) | — | new result versions; outcome may only improve; notification "reference corrected" (E-22 banner) |
| issued, in_progress | cancelled | `CancelCalibrationRound` | placement ended or engagement closed | time already worked stays paid |

### 3.9 Pilot round (`quality.pilot_rounds.status`)

```mermaid
stateDiagram-v2
  [*] --> planned : StartPilotRound
  planned --> in_progress : first pilot item issued
  in_progress --> results_ready : ComputeAgreement pilot_results
  results_ready --> decided : DecidePilot
  planned --> cancelled : CancelPilotRound
  in_progress --> cancelled : CancelPilotRound
  decided --> [*]
  cancelled --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | planned | `StartPilotRound` (delivery lead) | project phase `pilot` (`labs.project.phase_changed`); policy with `dual_author_rate_bps = 10000` and `authors_per_overlap_item ≥ 3` | review policy version for the pilot |
| planned | in_progress | `work.brief.reserved` on a pilot item | — | L-10 progress state |
| in_progress | results_ready | `ComputeAgreement` (trigger `pilot_results`) | all pilot items finalised, or the pilot end date passed with ≥ `quality.agreement_min_units` units | `pilot_criterion_results` evaluated; notification to lab (S-30 "Pilot results ready") |
| results_ready | decided | `DecidePilot` | lab member with `pilots:decide`; note ≥ 20 chars | DR `PILOT/go`, `PILOT/revise` or `PILOT/stop`; `quality.pilot.decided` (13 changes phase; `stop` triggers wind-down in 14 per SOW) |
| planned, in_progress | cancelled | `CancelPilotRound` | project paused or stopped | — |

### 3.10 Authenticity signal (`quality.authenticity_signals.status`)

```mermaid
stateDiagram-v2
  [*] --> recorded : RecordAuthenticitySignal
  [*] --> suppressed : RecordAuthenticitySignal [project policy allows the tool]
  recorded --> linked : OpenInvestigation or LinkSignal
  recorded --> closed : CloseSignal
  linked --> closed : RecordInvestigationFinding
  suppressed --> [*]
  closed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | recorded | `RecordAuthenticitySignal` | signal type allowlisted and enabled (C9) | `quality.authenticity.signal_recorded`; submission forced into review if not yet reviewed |
| — | suppressed | same | project AI-use policy allows the detected tool | kept for audit; never shown |
| recorded | linked | `OpenInvestigation` / `LinkSignal` | — | — |
| recorded | closed | `CloseSignal` | staff with `authenticity:decide`; reason | audit entry; no practitioner notice (nothing happened) |
| linked | closed | finding recorded | — | — |

### 3.11 Authenticity investigation (`quality.authenticity_investigations.status`)

```mermaid
stateDiagram-v2
  [*] --> open : OpenInvestigation
  open --> needs_corroboration : only detector signals linked
  needs_corroboration --> open : non-detector signal linked
  open --> awaiting_account : RequestInvestigationAccount
  awaiting_account --> analysis : account received or response window ended
  open --> analysis : account request waived with Legal approval
  analysis --> decided : RecordInvestigationFinding
  open --> decided : RecordInvestigationFinding [cleared or coaching]
  needs_corroboration --> decided : RecordInvestigationFinding [cleared]
  decided --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | open | `OpenInvestigation` | ≥ 1 linked signal; staff `authenticity:decide` | — |
| open | needs_corroboration | automatic on link | all linked signals are `detector` class | A-15 "Needs corroboration"; cannot reach `restriction_proposed` |
| open | awaiting_account | `RequestInvestigationAccount` | — | message to the practitioner via 22 using a Legal-approved template; response window `quality.investigation_account_days` (default 7) |
| open | analysis | waiver | Legal approver recorded (prejudice to an active fraud investigation) | — |
| analysis, open, needs_corroboration | decided | `RecordInvestigationFinding` | `restriction_proposed` requires the evidence standard (§4.10); DR `AUTH/cleared`, `AUTH/coaching` or `AUTH/restriction_proposed` | `quality.investigation.finding_recorded` (25 opens a T&S case when proposed); coaching → paid rework via a Referee issue; cleared → no notice |

### 3.12 Agreement run (`quality.agreement_runs.status`)

```mermaid
stateDiagram-v2
  [*] --> queued : ComputeAgreement
  queued --> running : job step started
  running --> completed : all scopes written
  running --> failed : error
  failed --> queued : retry
  completed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | queued | `ComputeAgreement` (schedule, event or manual) | one queued or running run per (project, trigger) | — |
| queued | running | job | — | `input_sha256` computed over the frozen observation set |
| running | completed | job | — | snapshots inserted; `quality.agreement.computed`; alert evaluation (§4.8.10) |
| running | failed | job | — | `error_code`; retried with backoff; after 3 failures an ops alert; L-11 shows the previous snapshot with its as-of time |

### 3.13 Lab issue (`quality.lab_issues.status`)

```mermaid
stateDiagram-v2
  [*] --> open : RaiseLabIssue
  open --> in_progress : ReplyToLabIssue by owner
  in_progress --> awaiting_lab : RequestLabClarification
  awaiting_lab --> in_progress : ReplyToLabIssue by lab
  open --> resolved : ResolveLabIssue
  in_progress --> resolved : ResolveLabIssue
  resolved --> in_progress : ReopenLabIssue
  resolved --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | open | `RaiseLabIssue` | `lab_issues:write`; linked items in tenant | owner routed (§4.11); `quality.lab_issue.raised` |
| open | in_progress | `ReplyToLabIssue` (owner) | — | first-response time recorded |
| in_progress | awaiting_lab | `RequestLabClarification` | — | L-01 decision row for the lab |
| open, in_progress | resolved | `ResolveLabIssue` | resolution type required; `items_reworked` requires a count; `standard_clarified` requires a Standard version | `quality.lab_issue.resolved` (13 may draft a clarification) |
| resolved | in_progress | `ReopenLabIssue` | lab, within `quality.lab_issue_reopen_days` (default 14) | — |

### 3.14 Review policy and Referee assignment

Review policy: `draft → active` (`ActivateReviewPolicy`, system on `labs.workflow_version.saved` or delivery lead) and `active → superseded` (next activation). Assessments keep the policy version they were sampled under. Referee assignment: `active → ended` (`EndRefereeAssignment`, or automatic on qualification `suspended`, `lapsed`, `withdrawn`, `calibration_required`).

## 4. Key workflows

### 4.1 Submission intake and sampling

```mermaid
sequenceDiagram
  participant WRK as 15 Work Execution
  participant OB as Outbox relay
  participant QUA as 16 Quality subscriber
  participant DB as quality schema
  participant PAY as 17 Pay
  WRK->>OB: work.brief.submitted
  OB->>QUA: deliver at least once
  rect rgb(235, 242, 250)
    note over QUA,DB: one transaction, consumer receipt inserted first
    QUA->>WRK: GetSubmissionForReview, sync query
    WRK-->>QUA: answers, citations, pin, author, purpose, revision
    QUA->>DB: load active review policy for engagement
    QUA->>QUA: choose stratum, compute HMAC draw, decide
    QUA->>DB: insert submission_assessment
    QUA->>DB: upsert rating_observations
    QUA->>OB: quality.submission.sampled or quality.submission.accepted
  end
  OB->>PAY: quality.submission.accepted
  OB->>WRK: quality.submission.accepted
  OB->>QUA: own handler runs FinaliseItemVerdict check
```

1. `work.brief.submitted` (or `work.brief.resubmitted`) reaches the subscriber. The `platform.consumer_receipts` insert makes redelivery a no-op.
2. The subscriber calls 15's `GetSubmissionForReview` (sync query; see §11 Q-6) for answers, clause citations, the pinned `standard_version_id`, `purpose`, revision and author.
3. **Purpose rules first.** `qualification` → π = 1 (`purpose_full_review`; graded by a Referee, 12 consumes the review events). `calibration`, `gold_check` → `not_applicable`; scored automatically against the gold item (§4.6), then accepted. `ceiling` and `realism` → accepted on submission (they are measurement ratings, not graded work), observations marked `ceiling_rater` or `realism`.
4. **Production and pilot strata**, evaluated in this order; the first that applies sets π: `rework_resubmission` (π = 1) → `authenticity_signal` on this brief or an open investigation on the author (π = 1) → `ramp_up` (the author's first `ramp_up_full_review_count` submissions on the engagement; π = 1) → `post_release` (first `post_release_full_review_count` submissions after a Standard release took effect; π = 1) → `random` (π = `sample_rate_bps` / 10,000).
5. Draw: `u = uint64(HMAC-SHA256(K_v, "review|" ‖ submission_id)[0..8]) / 2^64` with key version `sampling_key_version`; sampled iff `u < π` (§4.8.12). The draw is recorded, so an auditor holding the key can reproduce every sampling decision, and practitioners cannot predict which briefs are reviewed.
6. Not sampled → `AutoAcceptSubmission` in the same transaction. Sampled → `awaiting_review`; it enters the field's Referee queue.
7. Rating observations are written for every unit of the verdict (§4.8.2). The author's first revision is flagged `is_first_revision`; later revisions only update `is_final`.
8. **Failure paths.** 15's query unavailable → handler fails, the event is retried with backoff; nothing is lost because pay accrues from 15's own event (D-26, 17). No active review policy → the house default policy (`quality.default_*` parameters) applies and an ops alert fires. Unknown brief type → assessment created as `awaiting_review` (π = 1) and an alert fires; never auto-accepted on unknown input. Dead-lettered after N attempts → visible in A-29 tooling and A-11 as "submissions not yet assessed".

### 4.2 Referee review and the rework loop

```mermaid
sequenceDiagram
  participant R as Referee in W-05
  participant QUA as 16 Quality
  participant WRK as 15 Work Execution
  participant OB as Outbox
  participant A as Author in W-01 and E-27
  R->>QUA: StartReview, next in qualified fields
  QUA->>QUA: guards: qualification, conflicts, load cap, not own work
  QUA->>OB: quality.review.started
  OB->>WRK: OpenReviewSession review_kind review, paid
  alt blind-first on
    R->>QUA: RecordOwnVerdict
    QUA-->>R: author verdict revealed
  end
  R->>QUA: RaiseReviewIssue with clause, category, severity
  alt no open must_fix
    R->>QUA: ApproveSubmission with band
    QUA->>OB: quality.review.approved and quality.submission.accepted
  else at least one must_fix and round below cap
    R->>QUA: RequestRework with cover message
    QUA->>OB: quality.review.rework_requested
    OB->>WRK: reopen brief for paid rework
    A->>WRK: ResubmitBrief
    WRK->>OB: work.brief.resubmitted
    OB->>QUA: new assessment, pi 1, same Referee preferred
  else round at cap or outside scope
    R->>QUA: EscalateReview with reason
    QUA->>OB: quality.review.escalated
  end
```

1. **Queue and pick.** `StartReview` selects the oldest `awaiting_review` assessment in the Referee's active qualified fields and active project assignments, `FOR UPDATE SKIP LOCKED`, excluding: the Referee's own submissions (D-55), authors the Referee referred or was referred by, co-authors on the same item, declared conflicts, and assessments the Referee reviewed in a previous round only when a different Referee is required. A rework resubmission is offered first to the original Referee for `quality.same_referee_hold_hours` (default 24), then to any eligible Referee.
2. **Load cap.** Decisive reviews started by the Referee in the trailing 24 h must be below the cap (policy, else `quality.referee_daily_review_cap[brief_type]`, D-34); otherwise `QUALITY.REVIEW_LOAD_CAP` (A-12 "unhurried").
3. **Double-blind sample.** When a standard review is decided, with probability `referee_double_review_rate_bps` (independent HMAC draw, domain `double|`) a `double_blind` review is queued for a different eligible Referee, blind-first forced on, non-decisive and invisible to the author. It is paid like any review and feeds inter-Referee agreement (§4.8.9).
4. **Issues.** Each issue cites a clause from the pinned version (C3) and a category from the policy list; tone lint runs before save.
5. **Decision.** `ApproveSubmission` requires no open `must_fix`; `RequestRework` requires ≥ 1 `must_fix` and states that rework time is paid; at `rework_round = cap` a rework request becomes an escalation with reason `rework_cap_reached` (no endless ping-pong, W-05). The band (D-61) is required on every decisive review.
6. **Re-review** shows only changed answers and issue statuses; addressed issues are resolved or reopened.
7. **Failure paths.** Reservation expiry → released, time already logged stays paid. Item withdrawn or brief voided → review voided, time paid. A Referee declares a conflict mid-review → escalation `conflict_of_interest`, never counted against the Referee.

### 4.3 Challenge decided by a second Referee (C10)

```mermaid
sequenceDiagram
  participant P as Practitioner in E-28
  participant QUA as 16 Quality
  participant PLT as 26 Platform clocks
  participant STD as 18 Standing kernel
  participant R2 as Second Referee in W-05 challenge mode
  participant OB as Outbox
  P->>QUA: SubmitChallenge with points and statement
  rect rgb(235, 242, 250)
    note over QUA,OB: one transaction
    QUA->>PLT: StartClock SLA-CHALLENGE
    QUA->>QUA: compute conflict exclusions, pick eligible Referee
    QUA->>OB: quality.challenge.submitted and quality.challenge.assigned
  end
  R2->>QUA: StartReview kind challenge, blind-first default on for preference briefs
  R2->>QUA: DecideChallenge with outcome and reasoning per point
  rect rgb(235, 242, 250)
    note over QUA,OB: one transaction
    QUA->>STD: RecordDecision REVIEW outcome
    QUA->>PLT: StopClock
    QUA->>QUA: apply effects to assessment, issues, item verdict
    QUA->>OB: quality.challenge.decided
  end
  OB-->>P: E-27 timeline updated via 22
```

1. **Window.** A challenge can be opened on any decisive review until `challenge_window_closes_at` (`decided_at + challenge_window_days`), on a qualification result until 12's stated review deadline, and on a calibration reference until the round's completion + `challenge_window_days`.
2. **Conflict exclusions** (rule set `R-CH-1`, recorded on the challenge with the rule that excluded each person): the original Referee and every Referee who reviewed any revision of the submission chain; the author; co-authors of the same item; Referees with a declared conflict with the author; Referees in a referral relationship with the author; for qualification results, the decider of the result and its second reviewer; for calibration references, every adjudicator of that gold item. (See §11 Q-5 on sharing this with 18's conflict model.)
3. **Eligibility and selection.** Eligible = active Referee qualification in the item's field, not excluded, under load cap. Pick the eligible Referee with the fewest open challenge assignments, ties broken by HMAC draw (`chal|` ‖ challenge_id). None eligible → parent field (`assignment_rule = parent_field`, disclosed to the practitioner on E-28) → Standards Author in the field → QA lead alert; the SLA clock keeps running (A-14). The second Referee never sees the original Referee's identity (A-14), and the original Referee sees the outcome, not the challenger's name (D-40 default).
4. **Decision.** Every point needs an outcome and reasoning (`QUALITY.DECISION_MUST_ADDRESS_EVERY_POINT`). Overall outcome per `challenge_decisions.outcome` rule. DR action `REVIEW/<outcome>`, reason code from 18's `REVIEW` family, commitments `C10` (+ `C5` when acceptance changes), review route recorded as "second Referee outcome stands; Standing review available only if this review contributed to a restriction or ending" (D-50).
5. **Effects by subject.**
   - Review on `rework_requested` or `not_accepted`: overturned overall point, or all `must_fix` points overturned → assessment `accepted` (`challenge_outcome`), rework withdrawn (15 consumes), pay per D-26/C5 (17 consumes). Revised → band and issue set changed; rework narrowed to remaining must-fix issues.
   - Review on `accepted`: band and Review record change only (C5).
   - Qualification result: 12 consumes `quality.challenge.decided` and issues a revised result (E-14).
   - Calibration reference: upheld point against the reference → gold item `disputed`, re-adjudication scheduled; practitioner's result recalculated when resolved (E-22).
   - Second Referee's own verdict (blind-first) is an independent observation; the original Referee's reversal statistics update (§4.8.9).
6. **Failure paths.** Clock `at_risk` → QA lead notified (A-14). Breach → practitioner told automatically with the date the QA lead commits to (`ExplainBreach`, E-28 "Your challenge is late"); breaches are never silenced. Second Referee declines → reassignment, clock continues. Practitioner withdraws → clock stopped, no record of the challenge counts against them (C10 "challenging never counts against you": challenges are never inputs to any practitioner-level metric except the practitioner's own E-26 summary).

### 4.4 Item verdict finalisation

```mermaid
flowchart TD
  T["Trigger: all required authorings terminal<br/>or a challenge or reference change"] --> A{"Accepted final revisions"}
  A -->|"none"| N["No verdict; 15 re-issues per required authorings"]
  A -->|"one"| S["Verdict = that submission<br/>how_reached single_author"]
  A -->|"two or more"| U["Per primary unit: compare accepted values"]
  U --> C{"Consensus rule met for every unit"}
  C -->|"all equal"| UN["how_reached unanimous"]
  C -->|"strict majority or ordinal spread within tolerance"| MJ["how_reached majority"]
  C -->|"no"| ADJ["Queue item_adjudication review<br/>Referee sees all accepted verdicts"]
  ADJ --> RD{"Referee decides or escalates"}
  RD -->|"decides"| RF["how_reached referee"]
  RD -->|"escalates"| ES["Standards Author decides<br/>how_reached escalated"]
  S --> W["Insert item_verdicts version n+1<br/>emit quality.item.finalised"]
  UN --> W
  MJ --> W
  RF --> W
  ES --> W
```

Rules (method `AGR-1` consensus block): nominal units → strict majority (> m/2) of accepted authors; ordinal units → if `max − min ≤ quality.ordinal_consensus_steps` (default 1 scale step) the verdict is the lower median, else adjudication; interval units → mean if range ≤ tolerance, else adjudication. Overall `how_reached` is the most involved method used by any unit (`single_author` < `unanimous` < `majority` < `referee` < `escalated`). Items with `purpose = gold_check` are measurement copies and never produce a delivered verdict. A change after delivery (challenge outcome, reference correction, lab-issue rework) inserts a new version with `supersedes_id`; 21 decides batch supersession.

### 4.5 Gold set lifecycle, disputes and re-adjudication

```mermaid
flowchart TD
  CR["CreateGoldSet bound to Standard version"] --> CA["AddGoldCandidate items"]
  CA --> AJ["Independent adjudication<br/>at least min_adjudicators Referees, blind to each other"]
  AJ --> CS{"Adjudicators agree"}
  CS -->|"yes"| AC["Item active with rationale"]
  CS -->|"no"| SA["Standards Author resolves with rationale"] --> AC
  AC --> PB["PublishGoldSetVersion<br/>DR GOLD publish"]
  PB --> USE["Used by calibration rounds,<br/>gold checks, pilots"]
  USE --> DD{"Dispute rule fires<br/>or challenge upheld<br/>or lab says reference wrong"}
  DD -->|"no"| USE
  DD -->|"yes"| DS["Item disputed<br/>excluded from new scoring"]
  DS --> RA["Re-adjudication by fresh adjudicators"]
  RA --> RC{"Reference confirmed"}
  RC -->|"yes"| AC2["Item active again"] --> USE
  RC -->|"no"| RT["RetireGoldItem DR<br/>replacement in next version"]
  RT --> RCALC["Recalculate affected scores<br/>never lower a pass"]
```

1. **Adjudication.** At least `quality.min_adjudicators` (default 2; D-63 may raise it per field, e.g. 3 for medicine) field-qualified Referees adjudicate independently, each paid in a work session: `AssignGoldAdjudicators` emits `quality.adjudication.assigned` per adjudicator, 15 opens a `review` work session with `review_kind = adjudication` (`OpenReviewSession`), and `quality.gold_item.adjudicated` closes it (`35` R-038). Consensus: every primary unit identical across adjudicators. Otherwise a Standards Author in the field decides and writes the rationale. `adjudication_agreement_bps` = observed pairwise agreement among adjudicators on the item; across a version, adjudicator agreement is also reported as α (`metric_kind = adjudicator_agreement`).
2. **Client gold (`source = client`).** The lab's value is stored as a `lab_reference` adjudication. Our adjudicators still adjudicate. Where all of our adjudicators agree with each other and disagree with the lab's value, the item is `disputed`: excluded from practitioner scoring and raised with the lab as a reference discussion (A-13, L-14), so practitioners are never measured against a reference our own experts unanimously dispute.
3. **Dispute rule** (job `quality.detect_gold_disputes`, rule `GD-1`): for an active item with independent ratings from n ≥ `quality.gold_dispute_min_raters` (default 8) distinct raters on first revisions, let x = ratings matching the reference. Flag if the Wilson 95% upper bound of x/n is < `quality.gold_dispute_max_upper_bps` / 10,000 (default 0.50) **and** the most common non-reference value accounts for ≥ `quality.gold_dispute_modal_share_bps` / 10,000 (default 0.60) of the non-matching ratings. The rule flags; humans re-adjudicate.
4. **Re-adjudication** uses ≥ min adjudicators who did not set the original reference. Confirmed → `active`. Not confirmed → `RetireGoldItem` (DR `GOLD/retire`), and a corrected copy can enter the next version.
5. **Retroactive effect.** Retirement removes the item from every score it entered (calibration results get a new `excluded_retired` version; accuracy snapshots are recomputed at the next run). A calibration outcome can only improve on recalculation (`first_completed_outcome` kept; Q-INV-9). This is the A-13 rule "retroactively remove, never retroactively penalise".
6. **Exposure and leaks.** `exposure_count ≥ gold_item_max_exposures` → retirement candidate (`over_exposed`); a reported leak → `leaked` retirement.
7. **D-09 guard.** While `D09.qualification_answers_as_gold = never`, `AddGoldCandidate` rejects items whose source is a qualification submission (`QUALITY.QUALIFICATION_ANSWERS_NOT_GOLD`).

### 4.6 Calibration round

```mermaid
sequenceDiagram
  participant STF as 14 Staffing
  participant QUA as 16 Quality
  participant WRK as 15 Work Execution
  participant P as Practitioner
  participant OB as Outbox
  STF->>OB: staffing.placement.started
  OB->>QUA: record calibration need only
  WRK->>OB: work.training.completed
  OB->>QUA: StartCalibrationRound if required
  QUA->>OB: quality.calibration_round.issued
  OB->>WRK: issue paid calibration briefs from unseen active gold items
  P->>WRK: SubmitBrief for each calibration brief
  WRK->>OB: work.brief.submitted purpose calibration
  OB->>QUA: RecordCalibrationResult per brief
  QUA->>QUA: score against reference, exclude disputed
  QUA->>OB: quality.calibration_round.completed with outcome
  OB->>STF: onboarding step Calibration done
  OB-->>P: E-22 results with compare view and Disagree route
```

0. **Start.** The onboarding round starts on `work.training.completed` for the engagement's Standard version; `staffing.placement.started` only records that the engagement requires calibration (`35` R-099).
1. **Selection.** `calibration_round_size` active items from the bound gold set version that the practitioner has never been served (as calibration or gold check), stratified by clause where the set records clause coverage, order randomised by HMAC draw (`calib|` ‖ round_id).
2. **Scoring a brief.** Compare the first revision with `reference_values` on each primary unit (§4.8.2): nominal → exact match; ordinal → `|given − reference| ≤ quality.calibration_ordinal_tolerance_steps` (default 0, i.e. exact); `is_match` = all primary units match. The deciding clause is the clause of the first non-matching unit (or of the primary unit).
3. **Outcome.** Let k = threshold_count, m = item_count, s = scored_count, x = matched_count. If s = m: `calibrated` iff x ≥ k. If items were excluded (disputed, retired, problem report), up to `quality.calibration_max_replacements` (default 3) replacement briefs are issued; if s < m remains: `calibrated` iff x / s ≥ k / m. The page states the counts exactly ("8 of 10; threshold 7 of 10"); no statistical test is applied to an individual's onboarding outcome, because the threshold is a published count.
4. **Below threshold.** Another paid round is offered, plus an optional walkthrough with a Referee (E-22). Never a restriction (C4).
5. **Engagement context figure** (E-22 note): median of x/s over practitioners' first rounds on the engagement, shown only when n ≥ `quality.lab_min_cell_n` (5).
6. **Reference disagreement.** "I think the reference verdict is wrong" opens a `calibration_reference` challenge (§4.3), decided by a Standards Author or a Referee who did not adjudicate the item; upheld → item disputed → re-adjudication → recalculation (only improving).
7. **Referee calibration** (`purpose = referee_calibration`) uses a `referee_calibration` gold set; additionally the Referee's issue decisions on seeded flawed submissions may be scored (v1).

### 4.7 Pilot round and go / revise / stop

```mermaid
sequenceDiagram
  participant DL as Delivery lead in A-07
  participant QUA as 16 Quality
  participant WRK as 15 Work Execution
  participant LAB as 13 Labs
  participant R as Lab researcher in L-10
  participant OB as Outbox
  DL->>QUA: StartPilotRound with size and policy overrides
  WRK->>QUA: GetOverlapPlan at item import returns 3 authors per pilot item
  WRK->>OB: pilot briefs issued and submitted
  OB->>QUA: assessments, reviews, item verdicts
  QUA->>QUA: ComputeAgreement trigger pilot_results
  QUA->>LAB: GetSow exit criteria, sync query
  QUA->>QUA: evaluate pilot_criterion_results
  QUA->>OB: notification pilot results ready
  R->>QUA: ActOnReferenceDisagreement per row
  R->>QUA: DecidePilot go or revise or stop with note
  QUA->>OB: quality.pilot.decided with DR
  OB->>LAB: advance phase or redraft Standard or wind down
```

1. Pilot items are fully overlapped (`dual_author_rate_bps = 10000`, `authors_per_overlap_item = 3` default) and reviewed at π = 1, so the pilot measures panel agreement, Referee behaviour and minutes per item on the same items.
2. L-10 figures: panel agreement vs ceiling vs target; accuracy against the lab's reference verdicts (when a gold set version is attached); Referee reversal rate; median minutes per item vs estimate (from 15's aggregate `GetEngagementTimeStats`, cohort-level only, C9/C20); realism share (§4.8.2 `realism` unit) with n.
3. **Disagreement map:** per clause, observed disagreement among authors `1 − P_o` and disagreement with reference `1 − accuracy`, each with n; sorted worst first; cells with n < `quality.agreement_min_units` shown as "insufficient n".
4. **Exit criteria** are evaluated against the CI, not the point estimate (§4.8.10): `met` when the whole interval satisfies the target, `not_met` when the whole interval fails it, `not_measurable` ("inconclusive at n = …") otherwise.
5. **Row actions** (`ActOnReferenceDisagreement`): `reference_wrong` → gold item `disputed` and re-adjudication (logged); `clarify_standard` → event for 13 to open a Standard draft with the clause pre-selected (L-05); `practitioners_wrong` → item added as a calibration example candidate.
6. **Decision.** `DecidePilot` by a lab member with `pilots:decide` (lab researcher by default), required note, DR `PILOT/<decision>`. `stop`: pilot is paid in full and 14 applies notice/wind-down per SOW (C1, C2).

### 4.8 Agreement and accuracy computation (statistical specification, method `AGR-1`)

This subsection is the method behind every Quality figure (L-11, L-10, L-04, L-16, A-11, A-12, E-45) and the Ledger metrics LG-IAA, LG-GOLD and LG-REF-REV. It is stored as `quality.agreement_methods` version `AGR-1` (§4.8.11); changing any rule below is a new method version with a DR and a method note on M-33 and M-21. Research owns it (D-60); values marked *default* are parameters (`00_conventions.md` §12.3).

```mermaid
flowchart TD
  TR["Trigger: daily 02:20 UTC, weekly, batch prepared,<br/>pilot results, ceiling measured, gold change, freeze"] --> RUN["Create agreement_run<br/>freeze as_of, method version"]
  RUN --> SEL["Select rating_observations in scope<br/>apply inclusion rules 4.8.3"]
  SEL --> HASH["Canonicalise and hash input<br/>derive PRNG seed"]
  HASH --> UNITS["Group into units item x unit_key<br/>keep pairable units"]
  UNITS --> STAT["Point estimates:<br/>alpha, P_o, AC1, accuracy, rates"]
  STAT --> BOOT["Bootstrap over items, B = 2000<br/>BCa interval, jackknife acceleration"]
  BOOT --> CEIL["Attach ceiling, delta and its CI"]
  CEIL --> STATE["Set reporting_state, target_status,<br/>ceiling_status, prevalence_flag"]
  STATE --> WRITE["Insert agreement_snapshots<br/>emit quality.agreement.computed"]
  WRITE --> ALERT{"Point below target on<br/>3 consecutive daily runs"}
  ALERT -->|"yes"| QA["quality.quality_alert.raised<br/>lab and QA lead at the same time, D-82"]
  ALERT -->|"no"| DONE["Done"]
```

Execution: the job `quality.compute_agreement` runs as a Cloudflare Workflow (ADR-0003); each `step.do` computes one project and calls `/api/jobs/quality.compute_agreement` with the run ID and project ID, keeping every step under the Workers CPU limit (`02` row 1; §8). Statistics are pure TypeScript in `src/modules/quality/domain/stats/` (no I/O), so the same code runs in tests, jobs and the Ledger freeze recomputation.

#### 4.8.1 Notation

- A **unit** u is one judged question on one item: `(item_id, unit_key)`.
- A **rater** is a practitioner (or the lab's reference); each rater contributes at most one **independent value** per unit (the earliest, if more exist).
- m_u = number of independent values in unit u. A unit is **pairable** when m_u ≥ 2. Unpairable units are ignored by agreement statistics (they still count for accuracy if a reference exists).
- A unit belongs to the period (ISO week, quarter, or cumulative) in which it became pairable, i.e. the `observed_at` of its second independent value; this makes weekly figures stable once a week closes.
- c, k range over the categories (nominal) or ordered scale positions (ordinal) or values (interval) of the unit's `scale_key`; K is the number of categories.

#### 4.8.2 Rating units by brief type

| Brief type | `unit_key` | Scale | Headline unit set | Notes |
|---|---|---|---|---|
| `pairwise` | `pref` | ordinal on the Standard's preference scale (`pref7`: −3…+3, or `pref5`), position = scale index | `pref` | Direction agreement (sign: A, B, tie) reported as a secondary nominal figure computed from the same observations |
| `ranked` (k responses) | `rank:i>j` for each response pair i < j | nominal {`i`, `j`, `tie`} | all `rank:*` units pooled | A ranking of k responses yields k(k−1)/2 units |
| `rubric_grade` | `crit:<criterion_key>` | ordinal on the Standard's score scale (`rubric_0135`, `rubric_1to5`) | all `crit:*` units sharing the Standard's primary scale, pooled | `total` (weighted total, interval) secondary; binary criteria `check:<key>` nominal, reported separately |
| `rubric_author`, `reference_response`, `code` | `decision` from double-blind Referee reviews; `crit:*` when a grading Standard exists for the artefact | nominal {`approve`, `rework`} | `decision` | Labelled "Referee agreement on acceptability"; there is no author-to-author agreement on free-form artefacts |
| realism review (L-10) | `realism` | nominal {`realistic`, `not_realistic`} | n/a | Reported as a share with a Wilson CI, not as agreement |
| Referee decisions (all types) | `decision` | nominal {`approve`, `rework`} | n/a | Escalations are excluded from agreement |

#### 4.8.3 Inclusion and independence rules

1. **First revisions only.** An author's value is their **first submitted revision** (`is_first_revision`). Rework revisions are made after Referee feedback and are not independent; they never enter agreement or accuracy.
2. **Blind Referee values only.** A Referee's own verdict counts as independent only for `double_blind` reviews, or for blind-first reviews where `own_verdict_recorded_at < revealed_at`. Referee verdicts formed after seeing the author's are excluded (anchoring).
3. **Purposes.** Panel agreement uses `production` and `pilot`. Accuracy uses `production`, `pilot` and `gold_check` against the bound gold set version. Ceiling uses `ceiling` only. Calibration and qualification observations feed calibration results and qualification grading only.
4. **Exclusions.** `excluded = true` rows (problem report on the brief, voided brief, withdrawn item); gold items `disputed` or `retired` (for accuracy); items whose content was deleted under retention keep their observations (values only) until the snapshot that covers them is frozen.
5. **Version.** Units pool only within one `standard_version_id`. A project-cumulative figure pools across versions only when the unit's scale is unchanged; otherwise it is reported per version, and the trend chart marks the release date (A-11, L-11).
6. **Lab-internal reviewers** (D-80, L-06 open question) are a separate `rater_role` when introduced and are never pooled into panel or Referee figures.

#### 4.8.4 Coefficient selection

| `metric_kind` | Design | Primary coefficient | Secondary (method detail) | CI |
|---|---|---|---|---|
| `panel_agreement` | Overlap items, 2–5 authors, raters vary by item, missing by design | Krippendorff's α, distance metric = `scale_kind` | Pairwise percent agreement P_o; Gwet's AC1 when `prevalence_flag`; Fleiss' κ when every unit has exactly m raters and the scale is nominal | BCa bootstrap over items |
| `expert_ceiling` | Ceiling set, ≥ 3 blind experts per item | Same coefficient and metric as the panel figure it is compared with | P_o | BCa bootstrap over items |
| `referee_agreement` | Double-blind pairs | α nominal on `decision`; α on verdict units where both reviews were blind | P_o | BCa bootstrap |
| `referee_author_agreement` | Blind-first Referee vs the author's first revision | α (2 values per unit) | P_o | BCa bootstrap |
| `adjudicator_agreement` | Gold adjudication | α | Cohen's κ (quadratic weights for ordinal) when exactly two fixed adjudicators rated every item | BCa bootstrap |
| `gold_accuracy` | Rater × unit with a reference | Proportion matching | Confusion matrix counts | Project and field: bootstrap over items (percentile); one practitioner: Wilson |
| `observed_agreement` | Per clause or criterion (L-10 disagreement map) | 1 − P_o (disagreement rate) | — | Bootstrap over items |
| `review_outcome_rate`, `challenge_rate`, `reversal_rate`, `realism_share` | Counts | Proportion; Hájek-weighted when inclusion probabilities differ | — | Wilson; Wilson with Kish n_eff when weighted |

Why α is primary: it handles any number of raters, missing values from sampled overlap, and nominal, ordinal and interval data in one framework, so the panel figure and the expert ceiling are measured with the same statistic on the same scale (D-60). UI labels show the coefficient actually used ("Agreement α = 0.71"). UI and LG-IAA say "agreement coefficient (α)"; κ appears only where Cohen's or Fleiss' κ is the statistic actually shown. D-60 may change the method only by publishing a new method version, never by relabelling (`35` R-013; §11 Q-1).

#### 4.8.5 Formulas

**Krippendorff's α.** For each pairable unit u and each ordered pair of values (v_ui, v_uj) from different raters i ≠ j, add 1/(m_u − 1) to the coincidence cell o_{v_ui, v_uj}. Then

- n_c = Σ_k o_ck, n = Σ_c n_c (the number of pairable values);
- observed disagreement D_o = (1/n) Σ_c Σ_k o_ck δ²_ck;
- expected disagreement D_e = (1/(n(n − 1))) Σ_c Σ_k n_c n_k δ²_ck;
- **α = 1 − D_o / D_e.**

Distance metrics: nominal δ²_ck = 0 if c = k, else 1; ordinal δ²_ck = (Σ_{g between c and k inclusive} n_g − (n_c + n_k)/2)²; interval δ²_ck = (c − k)². α is **not computable** (stored `value = null`, `reporting_state = not_computable`, UI "No variation in this scope") when n < 2 or D_e = 0; it is never reported as 1 in that case.

**Pairwise percent agreement.** P_o = Σ_u Σ_c n_uc(n_uc − 1) / Σ_u m_u(m_u − 1), where n_uc is the number of values c in unit u (nominal; for ordinal and interval units "equal" means the same scale position).

**Gwet's AC1** (nominal only). π_c = (1/U) Σ_u n_uc / m_u; P_e = (1/(K − 1)) Σ_c π_c(1 − π_c); AC1 = (P_o − P_e)/(1 − P_e). `prevalence_flag = true` when max_c π_c > `quality.prevalence_flag_bps`/10,000 (default 0.90); the method card then explains that α can be low while raters agree on almost every unit.

**Fleiss' κ** (complete nominal designs, m raters on each of N units). P̄ = (1/N) Σ_u Σ_c n_uc(n_uc − 1)/(m(m − 1)); p_c = Σ_u n_uc/(N m); P̄_e = Σ_c p_c²; κ = (P̄ − P̄_e)/(1 − P̄_e).

**Cohen's κ, weighted** (two fixed raters, K ordered positions). κ_w = 1 − Σ_ij w_ij o_ij / Σ_ij w_ij e_ij, with w_ij = (i − j)²/(K − 1)², o the observed and e the expected (product of marginals) proportions.

**Accuracy.** For rater r on unit u with reference ref_u: match = [v_ur = ref_u] (nominal), or [|pos(v_ur) − pos(ref_u)| ≤ t] for ordinal with t = `quality.calibration_ordinal_tolerance_steps` (default 0). Accuracy = matches / scored rater-units.

**Hájek estimator** for population rates under unequal sampling. For reviewed submissions i ∈ S with inclusion probability π_i and outcome y_i ∈ {0, 1}: p̂ = Σ_{i∈S} (y_i / π_i) / Σ_{i∈S} (1/π_i). Kish effective sample size n_eff = (Σ w_i)² / Σ w_i², w_i = 1/π_i.

#### 4.8.6 Confidence intervals

**Item-cluster bootstrap with BCa (default for every coefficient and for project-level accuracy).**

```text
input: pairable units grouped by item (an item may hold several units); B; seed
precompute per item g: its coincidence contributions C_g = list of (c, k, weight)   // sparse, usually 2 pairs per unit
theta_hat = statistic(all items)
for b in 1..B:
    draw |G| item indices with replacement using xoshiro128** (Lemire bounded integers)
    o* = sum of C_g over drawn items; recompute n*_c, n*, ordinal deltas from n*_c
    theta*_b = statistic(o*); if D_e* = 0 then mark replicate degenerate
if degenerate replicates > 1% of B: ci_method = none, reporting_state at most preliminary, card says "interval unstable"
z0 = Phi^-1( (#{theta*_b < theta_hat} + 0.5 * #{theta*_b = theta_hat}) / B_valid )
jackknife: theta_(-g) for every item g by subtracting C_g from the full matrix   // O(G * K^2)
a = sum((mean_jk - theta_(-g))^3) / (6 * (sum((mean_jk - theta_(-g))^2))^(3/2))
for q in {0.025, 0.975}: q' = Phi( z0 + (z0 + Phi^-1(q)) / (1 - a * (z0 + Phi^-1(q))) )
ci = type-7 quantiles of theta* at q'          // falls back to percentile (q' = q) if a or z0 is not finite
```

- Default B = `quality.bootstrap_replicates` = 2,000; confidence `quality.confidence_bps` = 9,500. Cost is O(B · G) with sparse contributions (≈ 2 × 10⁷ operations for 10,000 items), well inside one Workflow step.
- **Resampling unit = item**, because several units of one item (criteria, rank pairs) are correlated. The interval reflects which items were sampled, treating raters as fixed. When a scope has fewer than `quality.min_raters_for_generalisation` (default 5) distinct raters, the method card says "describes these practitioners; not a panel-wide estimate".
- **Wilson score interval** for a single proportion x/n (one practitioner's accuracy, reversal and challenge rates, realism share): with z = 1.959964, centre = (p̂ + z²/2n)/(1 + z²/n), half-width = z·√(p̂(1 − p̂)/n + z²/4n²)/(1 + z²/n).
- **Wilson–Kish** for Hájek-weighted rates: Wilson with p̂ = Hájek estimate and n = n_eff.
- **Difference to the ceiling** (§4.9.4): joint bootstrap over the union of panel and ceiling items, Δ*_b = θ*_panel,b − θ*_ceiling,b, percentile interval.

#### 4.8.7 Headline figures and breakdowns

- **Headline agreement** (L-11 tile, L-04, L-16, LG-IAA): α over the brief type's headline unit set (§4.8.2), pooled, cumulative for the project and per ISO week; with ceiling, target, n units, n raters, CI and method version.
- **Breakdowns** (L-11 §5, A-11 detail): per `unit_key` (criterion), per clause (`clause_id` of the unit), per sub-field, per Standard version, per delivery batch (on `delivery.batch.prepared`), per pilot round. Each breakdown cell is its own snapshot with its own n and state; cells below `quality.agreement_min_units` are shown as "insufficient n", never coloured (L-11).
- **Over time**: weekly snapshots form the trend line with its CI band; the ceiling is drawn as a band (its CI), the target as a dashed line, Standard releases as vertical annotations (L-11 §3).
- **Network and field figures** (A-11 matrix, M-33 distribution): per project values only; the distribution across projects is computed by 20 from `rv_project_agreement` with its own suppression and client-consent rules (D-60, D-64).

#### 4.8.8 Reference-verdict accuracy

- Unit-level: accuracy over (rater, unit) pairs with an active reference from a gold set version bound to the same Standard version (C3); first revisions only.
- Item-level (calibration): an item matches when all its primary units match (§4.6).
- Project figure: unit-level accuracy, item-cluster bootstrap CI, n gold items and n rater-units shown (L-11 "% with n gold items, CI").
- Per practitioner (A-11, L-12 v1): Wilson CI, shown only when the practitioner has ≥ `quality.per_practitioner_min_items` (default 20) scored items; lab view pseudonymous and suppressed below 5 practitioners.
- Confusion matrix (L-11 §6): counts of (given, reference) for nominal and preference units, with the table alternative.

#### 4.8.9 Review, challenge and Referee metrics

| Metric | Definition | CI | Where |
|---|---|---|---|
| Review coverage | reviewed ÷ submitted, by stratum and overall | Wilson | L-11 §7, A-11 |
| Rework rate (population) | Hájek estimate of the share of first revisions that received `rework_requested` on review | Wilson–Kish | L-11, A-11 |
| Accepted on first review (per practitioner, L-12) | share of the practitioner's `random`-stratum reviewed first revisions approved without rework (ramp-up strata excluded so new practitioners are not compared unfairly) | Wilson; n ≥ 20 | L-12 v1 |
| Challenge rate (LG-REF-REV) | challenges submitted in period ÷ decisive reviews published in period | Wilson | E-26, L-11, A-11, M-33 |
| Reversal rate (LG-REF-REV) | (revised + overturned) ÷ challenges decided in period; overturn rate = overturned ÷ decided | Wilson | E-26, L-11, A-11, A-14 |
| Challenge SLA on-time | decided within `SLA-CHALLENGE` ÷ decided | Wilson | A-14, 20 |
| Referee reversal rate | per Referee: reversed ÷ decided challenges on their reviews, trailing 90 days | Wilson | A-12, E-45 own record |
| Inter-Referee agreement | α nominal on `decision` over double-blind pairs (field, project); per Referee: P_o against the paired Referee, α when n ≥ 30 | BCa / Wilson | A-11, A-12, L-12 Reviewing tab |
| Referee–author agreement | α between blind-first Referee verdict and the author's first revision | BCa | A-11 "per-Referee agreement with the panel" |
| Referee gold accuracy | accuracy on `referee_calibration` rounds | Wilson | A-12, E-45 |

A Referee whose challenge reversal rate is low is not automatically "good": L-11 shows reversal with challenge rate, because a low reversal rate with a near-zero challenge rate may mean challenges are not being made or heard (L-11 §2).

#### 4.8.10 Reporting states, targets and alerts

| Parameter | Default | Source | Effect |
|---|---|---|---|
| `quality.agreement_min_units` | 30 pairable units | L-11 §5, A-11 | below → `insufficient_n` ("n = 18, too few to report") |
| `quality.agreement_preliminary_units` | 200 pairable units | L-11 states | below → `preliminary` ("Preliminary, n = 63") |
| `quality.min_raters_for_generalisation` | 5 | method | method-card caveat |
| `quality.lab_min_cell_n` | 5 practitioners | `00` §4, L-12 | lab per-practitioner tables hidden below |
| `quality.per_practitioner_min_items` | 20 | L-12 | rate cells "insufficient n" below |
| `quality.review_record_min_reviews` | 5 per week | E-26 trend | weeks below are faded "Too few reviews to show a band" |
| Public Ledger suppression | n ≥ 30 | `00` §4, M-20 | applied by 20 |
| `quality.alert_consecutive_days` | 3 daily runs | L-11 "below target for 3+ days" | quality alert |

- **Target.** T = `agreement_target_bps`/10,000 for `absolute`; T = f × ceiling point estimate for `ceiling_fraction` (f = `agreement_target_bps`/10,000). `target_status = meets` if ci_low ≥ T; `below` if ci_high < T; otherwise `inconclusive`. Exit criteria for pilots use the same three-way rule (§4.7).
- **Quality alert** (`quality.quality_alert.raised`): point estimate < T on `alert_consecutive_days` consecutive daily runs with `reporting_state = reportable`. The alert goes to the lab and to the QA lead at the same time (D-82) and opens the L-11 banner that the delivery lead completes with a diagnosis and action plan (named author, date). An alert never acts on any practitioner.
- **Band on E-26** (period band): the median band of the practitioner's decisive reviews in the period on the ordered scale below < approaching < meets < exceeds (lower median for even counts), shown only when ≥ `quality.review_record_min_reviews` reviews; the basis line states n reviews, n briefs and the review rate.

#### 4.8.11 Method specification `AGR-1` (stored in `agreement_methods.spec`)

```json
{
  "method_key": "AGR", "version_no": 1,
  "primary_coefficient": "krippendorff_alpha",
  "distance_metric_by_scale": { "nominal": "nominal", "ordinal": "ordinal", "interval": "interval" },
  "headline_units": { "pairwise": ["pref"], "ranked": ["rank:*"], "rubric_grade": ["crit:*@primary_scale"],
                      "rubric_author": ["decision"], "reference_response": ["decision"], "code": ["decision"] },
  "independence": { "author_revision": "first", "referee": "blind_only", "one_value_per_rater_unit": "earliest" },
  "ci": { "method": "bootstrap_bca", "fallback": "bootstrap_percentile", "resample_unit": "item",
          "replicates": 2000, "confidence": 0.95, "quantile_type": 7, "degenerate_max_share": 0.01 },
  "proportion_ci": "wilson", "weighted_proportion_ci": "wilson_kish",
  "prng": { "algorithm": "xoshiro128**", "seed": "sha256(run_id|scope_key|spec_sha256)[0..16]", "bounded_int": "lemire" },
  "thresholds": { "min_units": 30, "preliminary_units": 200, "min_raters_for_generalisation": 5,
                  "prevalence_flag": 0.90, "lab_min_cell_n": 5, "per_practitioner_min_items": 20 },
  "accuracy": { "ordinal_tolerance_steps": 0, "exclude_gold_status": ["disputed", "retired"] },
  "consensus": { "nominal": "strict_majority", "ordinal_max_spread_steps": 1, "ordinal_pick": "lower_median" },
  "ceiling": { "default_design": "project_measured", "items": 100, "min_items": 60, "raters_per_item": 3,
               "remeasure_days": 90, "comparison": "joint_item_bootstrap_difference" },
  "period": { "week": "iso_week_utc", "unit_period_rule": "second_independent_value" }
}
```

#### 4.8.12 Reproducibility and random draws

- **Input hash.** Canonical tuples `(item_id, unit_key, rater_id or "lab", rater_role, value, is_independent)` sorted lexicographically, one per line, UTF-8, SHA-256 → `input_sha256` on the run and on each snapshot.
- **Seed.** First 16 bytes of SHA-256(`run_id` ‖ `|` ‖ `scope_key` ‖ `|` ‖ `spec_sha256`) → four uint32 words → xoshiro128** state (all-zero state replaced by a fixed non-zero constant). Bounded integers by Lemire's multiply-shift with rejection. Same inputs and method ⇒ identical value and CI.
- **Freeze check.** 20's quarter freeze calls `ComputeAgreement` with trigger `ledger_freeze` over the frozen `as_of`; any difference from the stored snapshot (beyond 1e-9) blocks the freeze (C6).
- **Sampling draws** use HMAC-SHA256 with keys held in the secret store (`QUALITY_SAMPLING_KEY_V<n>`), message `<domain>|<id>`, domains `review`, `double`, `overlap`, `gold`, `chal`, `calib`, `ceiling`. u = first 8 bytes as uint64 / 2⁶⁴. Practitioners cannot predict draws; the `data_owner` (key escrow) and the year-two auditor (C6) can reproduce them. Key rotation creates a new `sampling_key_version` used by new policy versions only.

#### 4.8.13 Sampling design and rates

| Sample | Parameter (default) | Selection unit and draw | Purpose | Notes |
|---|---|---|---|---|
| Referee review | `sample_rate_bps` (2000) + forced strata | submission revision, `review` | Acceptance, Review record, rework rate | L-06 range 10–100%; forced strata at π = 1 (§4.1) |
| Overlap authoring | `dual_author_rate_bps` (1000), `authors_per_overlap_item` (2) | item at import (15 calls `GetOverlapPlan`), `overlap` | Panel agreement | Pilots 100% × 3 authors |
| Double-blind Referee review | `referee_double_review_rate_bps` (500) | decided standard review, `double` | Inter-Referee agreement | Non-decisive, invisible to the author |
| Gold check | `gold_injection_rate_bps` (200), max `quality.gold_checks_per_practitioner_week` (5) | reservation (15 calls `GetGoldInjection`), `gold` | Production reference accuracy | Disclosed in policy (E-24, M-11), never which briefs; paid like any brief (C1); never a Protected item without opt-in (15 checks) |
| Expert ceiling | 100 items × 3 raters (`quality.ceiling_items`, `quality.ceiling_raters_per_item`) | stratified item sample, `ceiling` | Expert ceiling | §4.9 |

**Precision guide** (shown in the L-06 inspector; Research to replace with pilot data, D-60). A simulation under assumed conditions (nominal 3-category verdicts, each rater correct with probability 0.85, α ≈ 0.6) gave mean 95% CI half-widths of about **±0.24 at 30 items × 2 raters, ±0.13 at 60 × 3, ±0.10 at 100 × 3, ±0.09 at 120 × 3 and ±0.09 at 200 × 2**. These are why the preliminary threshold is 200 pairable units and the ceiling default is 100 × 3. Days to preliminary for an engagement = 200 ÷ (items per day × `dual_author_rate`).

**Detection probability** (L-06 inspector sentence "At 30% review, expected detection of a 5% error rate within 2 batches: 92%"). With review rate r, true error rate p and N submissions across b batches, the number of reviewed errors is X ~ Binomial(N, r·p) under Bernoulli sampling, so P(detect ≥ k errors) = 1 − Σ_{j<k} C(N, j)(rp)^j(1 − rp)^{N−j}; for k = 1, P = 1 − (1 − rp)^N. Example: r = 0.30, p = 0.05, N = 168 (two batches of 84) → 1 − 0.985¹⁶⁸ = 0.921.

#### 4.8.14 Test vectors (unit tests in `quality/domain/stats`)

| Test | Input | Expected |
|---|---|---|
| `alpha_nominal_vector` | units [a,a], [a,b], [b,b], [a,a,b], [b] | o_aa = 3, o_ab = o_ba = 2, o_bb = 2; n = 9; D_o = 0.444444; D_e = 0.555556; **α = 0.200000** (the single-value unit is ignored) |
| `alpha_ordinal_vector` | categories 0 < 1 < 3 < 5; units [0,0], [0,1], [3,3], [5,3], [1,1,3], [5,5] | n = 13; D_o = 5.153846; D_e = 28.500000; **α = 0.819163** |
| `alpha_interval_vector` | same units, interval metric | D_o = 1.384615; D_e = 7.461538; **α = 0.814433** |
| `alpha_no_variation` | units [a,a], [a,a] | `not_computable` |
| `wilson_8_of_10` | x = 8, n = 10 | [0.4902, 0.9433] |
| `wilson_33_of_34` | x = 33, n = 34 | [0.8508, 0.9948] |
| `kish_neff` | 40 reviewed at π = 0.2, 10 at π = 1 | n_eff = 43.66 |
| `detection_probability` | r = 0.3, p = 0.05, N = 168 | 0.9211 |
| `bootstrap_reproducible` | same run_id, scope, spec | identical CI bounds |

#### 4.8.15 Review fairness across cohorts (A-11 §5)

For each engagement and field, the rework rate in the `random` stratum is compared between each cohort (field, sub-field, level, country group from `profile.GetCohortAttributes`) and the rest, using a two-proportion z-test; p-values across all cohort tests in one run are adjusted with Benjamini–Hochberg at q = `quality.fairness_fdr_q` (default 0.10); cohorts with n < 30 reviewed submissions are skipped. Results are `cohort_disparity` snapshots, visible to QA leads only, pseudonymous, and lead to a human look at a Referee or a Standard clause, never to an action on a practitioner.

### 4.9 Expert ceiling measurement

**Definition.** The expert ceiling is the agreement achieved by independent, qualified experts judging the same items under the same Standard version, measured with the same coefficient, distance metric and unit set as the panel figure it is compared with. It is the realistic upper reference for panel agreement: a panel is not expected to agree more than experts do, and a panel that does is checked for shared bias, herding (D-65) or leakage rather than celebrated. The UI never shows an agreement figure without its ceiling, or without saying that none exists yet (L-11 Quality figure).

#### 4.9.1 Project-measured ceiling (default, `ceiling_kind = project_measured`)

```mermaid
sequenceDiagram
  participant J as Job quality.schedule_ceiling
  participant QUA as 16 Quality
  participant OB as Outbox
  participant WRK as 15 Work Execution
  participant R as Ceiling raters, Referees
  J->>QUA: StartCeilingMeasurement for project and Standard version
  QUA->>QUA: stratified HMAC sample of items, eligibility per item
  QUA->>OB: quality.ceiling_sample.requested
  OB->>WRK: issue ceiling briefs, role ceiling_rater, paid at Referee rate
  R->>WRK: submit blind verdicts
  WRK->>OB: work.brief.submitted purpose ceiling
  OB->>QUA: observations with rater_role ceiling_rater
  QUA->>QUA: ComputeAgreement trigger ceiling_measurement
  QUA->>OB: quality.agreement.computed metric expert_ceiling
```

1. **Sample.** `quality.ceiling_items` items (default 100; minimum `ceiling.min_items` 60) from the project's production or pilot items in the Standard version, stratified by brief type and criterion family in proportion to volume; within each stratum the items with the smallest HMAC draws (`ceiling|item_id`) are taken. Gold-check copies are excluded.
2. **Raters.** `quality.ceiling_raters_per_item` (default 3) per item, each with an active Referee qualification in the field (Referee, Standards Author or Panel Lead), who did not author, review or adjudicate that item, rating blind to every other verdict in the normal workspace for the brief type. At least 5 distinct raters across the set, and no rater on more than `quality.ceiling_max_rater_share_bps` (default 4000, 40%) of items, so one expert cannot set the ceiling.
3. **Paid** at the Referee rate through ordinary briefs (C1).
4. **When.** At the end of every pilot round (before `results_ready`), on any Standard release whose change type alters thresholds or scales (13's release change type), and every `ceiling.remeasure_days` (default 90) for production projects. The ceiling used by a panel snapshot is the most recent completed ceiling for the same project, Standard version and headline unit set.
5. **Precision.** 100 × 3 gives a CI half-width of about ±0.10 under the assumptions in §4.8.13; the method card states the ceiling's own CI.

#### 4.9.2 Pooled task-family ceiling (`pooled_task_family`)

Used while a project has no measured ceiling. Value = median of project-measured ceilings with the same brief type, field and scale over the last 365 days, from at least `quality.pooled_ceiling_min_projects` (default 3) projects, with their range shown; labelled "pooled from n projects". Only numbers cross tenants, never content (C16), and only from projects whose SOW permits use of aggregate quality statistics (§11 Q-8). No CI is claimed for a pooled ceiling; `delta_ci_*` then reflect the panel's interval only and the card says so.

#### 4.9.3 Published reference (`published_reference`)

A `ceiling_references` row (for example the GDPval human–human agreement cited in L-11 and M-33) may be drawn as a labelled reference line with its citation, statistic and task family. It is never used for `ceiling_status` or `target_status`, because it measures a different task and often a different statistic (percent agreement, not α); the card says "reference from a different task; not comparable".

#### 4.9.4 Panel versus ceiling

- Δ = α_panel − α_ceiling, with a joint item-cluster bootstrap over the union of panel and ceiling items (each replicate recomputes both coefficients on the drawn items), percentile interval.
- `ceiling_status = below` if Δ_ci_high < 0; `above` if Δ_ci_low > 0 (prompts a QA check for shared bias or leakage); otherwise `consistent`.
- The ratio α_panel / α_ceiling is shown only when α_ceiling ≥ 0.20 (unstable near zero).
- Lab targets of kind `ceiling_fraction` use the ceiling's point estimate (§4.8.10).

### 4.10 Authenticity: signals, investigation and evidence standard (C16, C9, C4)

```mermaid
flowchart TD
  S1["Referee pin: possible AI substitution"] --> SIG["RecordAuthenticitySignal"]
  S2["Lab flag from L-13"] --> SIG
  S3["Rule on Work log totals and submission length"] --> SIG
  S4["Near-duplicate text rule"] --> SIG
  S5["Detector rules, v1, off at MVP"] --> SIG
  SIG --> POL{"Project AI-use policy allows the tool"}
  POL -->|"yes"| SUP["suppressed, kept for audit"]
  POL -->|"no"| REC["recorded; submission forced into review"]
  REC --> TRI{"QA or T and S triage"}
  TRI -->|"weak, isolated"| CLS["CloseSignal with reason"]
  TRI -->|"investigate"| INV["OpenInvestigation"]
  INV --> DET{"Only detector signals"}
  DET -->|"yes"| NC["needs_corroboration<br/>cannot propose restriction"]
  DET -->|"no"| ACC["RequestInvestigationAccount<br/>or Legal waiver"]
  ACC --> AN["Written analysis by a qualified human"]
  AN --> CHK{"Evidence standard met"}
  CHK -->|"no"| OUT1["cleared or coaching"]
  CHK -->|"yes"| OUT2["restriction_proposed<br/>evidence attached via 18 kernel"]
  OUT2 --> OTS["quality.investigation.finding_recorded<br/>25 opens T and S case, 18 decides"]
```

**Signal rules (allowlist, C9).** Nothing below uses screenshots, keystrokes, pointer data, clipboard contents, other tabs or audio.

| Signal type | Class | Rule (version `AU-1`) | Enabled at MVP |
|---|---|---|---|
| `referee_suspicion` | human | Referee issue with category `possible_ai_substitution` and a written note ≥ 30 words | yes |
| `client_flag` | human | Lab flag on an item in L-13 with a reason | yes |
| `time_length_anomaly` | process | x = ln((characters in rationale and free-text answers + 1) / (focused minutes + 1)) from 15's session total and the submission; robust z = (x − median) / (1.4826 · MAD) against the engagement × brief type distribution of the trailing 30 days (n ≥ 50); z ≥ 3.5 → `weak`, z ≥ 5 → `moderate` | yes |
| `near_duplicate_text` | process | MinHash estimate of Jaccard similarity on word 5-gram shingles ≥ 0.80 with another practitioner's rationale on the same engagement (possible sharing), excluding quoted Standard text and the item's own content | yes |
| `stylistic_shift` | detector | Shift against the practitioner's own baseline of accepted rationales; vendor or model TBD | no (v1, ADR needed) |
| `model_output_similarity` | detector | Similarity to model outputs generated for the same prompt | no (v1, ADR needed) |
| `insertion_burst` | process | Large insertions between autosave revisions; needs per-revision length stats from 15 | no, until `D06.insertion_signal_enabled` (D-06) |

**Evidence standard** (rule `AE-1`, A-15; checked by `RecordInvestigationFinding` for `restriction_proposed`):

1. ≥ 2 independent signals (distinct signal types from distinct sources);
2. ≥ 1 of them is not a detector (`process` or `human`);
3. a written analysis by a qualified human (staff with `authenticity:decide`; for expert content, co-signed by a field-qualified Referee who is not the reporting Referee);
4. the practitioner was asked for their account through the template and either answered or `quality.investigation_account_days` passed, unless Legal approved a waiver (prejudice to an active fraud investigation);
5. evidence attached through 18's `AttachEvidence` (immutable, hashed, practitioner-visible unless a redaction reason is given);
6. the project's AI-use policy version cited.

Outcomes: `cleared` (DR staff-side; no practitioner notice when nothing was restricted or changed, A-15 recommendation), `coaching` (a Referee issue or rework request; paid as normal), `restriction_proposed` (event to 25; any restriction follows C4 through 18). Funnel metrics: signals → investigations → findings; false-positive rate = cleared ÷ investigated; restriction proposals; appeal overturn rate on authenticity cases (from 18). Aggregates are publishable on M-33 and in L-11 §8 as counts, never as a "score".

### 4.11 Lab issue routed through Referees (L-14)

```mermaid
sequenceDiagram
  participant L as Lab researcher in L-14
  participant QUA as 16 Quality
  participant R as Referee or delivery lead
  participant OB as Outbox
  participant A as Practitioner
  L->>QUA: RaiseLabIssue with category, items, clause
  QUA->>QUA: route: one practitioner to their Referee, systematic to delivery lead, unclear Standard to Standards Author
  QUA->>OB: quality.lab_issue.raised
  R->>QUA: ReplyToLabIssue or RequestLabClarification
  opt feedback about one practitioner
    R->>QUA: RaiseReviewIssue in a review of the affected submission
    QUA-->>A: Referee restatement with clause, never the lab wording
  end
  R->>QUA: ResolveLabIssue with resolution type
  QUA->>OB: quality.lab_issue.resolved
```

1. The lab sees roles only ("Referee, Cardiology", "Delivery lead"); the practitioner never sees the lab's wording (L-14 recommendation) and the lab never learns which practitioner beyond "addressed", unless delivered data changed (then the item verdict version changes and 21 reports it).
2. An issue about one practitioner's work is routed to a Referee assigned to the project (preferably one who did not review the affected submissions), resolved by a review issue or rework on the affected items. "Raise with Referee" (L-12) uses the same command with the pseudonym resolved server-side.
3. MVP fallback: until L-14 ships (v1), lab issues arrive as tagged support threads (24) and the delivery lead records them here manually.
4. Failure paths: no Referee assigned in the field → delivery lead owns the issue; first response overdue → A-07 and A-11 at-risk lists (no platform clock definition exists yet, §11 Q-11).

### 4.12 Referee qualification, assignment and calibration flags (C10, C18)

```mermaid
flowchart TD
  PS["record.promotion.submitted<br/>requires_calibration"] --> CAL0["StartCalibrationRound<br/>purpose referee_calibration"]
  CAL0 --> LV["record.level.changed to Referee or above"]
  LV --> PR["ProposeRefereeQualification per verified field"]
  PR --> VD{"Completed referee_calibration round<br/>within valid days"}
  VD -->|"yes"| OK
  VD -->|"no"| CAL["Paid Referee calibration round"]
  CAL --> OK{"Calibrated"}
  OK -->|"no"| CAL
  OK -->|"yes"| QF["QualifyReferee by QA lead, DR REFEREE qualify"]
  QF --> AS["AssignRefereeToProject, field-locked<br/>adjacent field needs QA lead reason and DR"]
  AS --> WORK["Reviews, challenges, adjudication, ceiling ratings"]
  WORK --> RULES{"Flag rules run daily"}
  RULES -->|"none"| WORK
  RULES -->|"flag"| FL["referee_calibration_flags row, a signal"]
  FL --> QA{"QA lead decides"}
  QA -->|"dismiss with note"| WORK
  QA -->|"calibration required, DR"| CR["New assignments paused, paid round scheduled"]
  CR --> CAL2["Calibration round"]
  CAL2 --> WORK
```

Referee promotion (v1): 19 emits `record.promotion.submitted` with `requires_calibration`; 16 runs the paid `referee_calibration` round and 19 consumes `quality.calibration_round.completed` before deciding (`35` R-058). After `record.level.changed`, `ProposeRefereeQualification` accepts that completed round if it is within `quality.referee_calibration_valid_days`, so no duplicate paid round is scheduled; `quality.referee.qualified` updates 19's capability cache and E-38 note but creates no Record entry (`35` R-057). Referee work is paid hourly through `review` work sessions (R-038) with the C1 overrun cap per brief type; per-review cards remain a rate-method option in 17 (`35` R-117, D-34 confirms).

**Flag rules** (job `quality.scan_referee_calibration`, rule `RF-1`):

| Flag | Rule |
|---|---|
| `reversal_burst` | ≥ 3 challenges with outcome `overturned` on the Referee's reviews in the trailing 7 days (A-14) |
| `reversal_rate_high` | trailing 90 days, ≥ 10 decided challenges on the Referee's reviews, and the Wilson 95% **lower** bound of their reversal rate exceeds the field's reversal rate over the same window computed without them |
| `double_review_disagreement` | trailing 90 days, ≥ 30 double-blind pairs, and the Wilson 95% **upper** bound of the Referee's P_o with their paired Referees is below the field's P_o without them |
| `gold_accuracy_low` | latest `referee_calibration` round `below_threshold` |
| `comment_reported` | a report of an unprofessional comment upheld by the QA lead (E-27 "Report this comment") |
| `self_requested` | the Referee asks for a calibration round |

Flags are signals. Only a QA lead's decision with a DR can set `calibration_required`; no flag ever lowers a level, ends an engagement or reduces pay (C18 via C4, X13). Load: the daily cap (D-34) and a fair-share rule (no Referee takes more than `quality.referee_max_queue_share_bps`, default 5000, of a project's reviews in a week while others are available) protect review quality (A-12, P5).

## 5. Commands, queries, events

Error codes are `QUALITY.<REASON>` (`00_conventions.md` §11). "DR" means the command calls 18's kernel `RecordDecision` in its transaction, with the action and reason-code family shown (§11 Q-4 lists the families this module needs added to 18's taxonomy). Commands marked *system* run as actor kind `system` from a subscriber or job.

### 5.1 Commands

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `ActivateReviewPolicy` | system (on `labs.workflow_version.saved`), delivery lead | engagementId, workflowVersionId?, overrides | values within ranges (§2.2); challenge path present (L-06 validation); rework cap ≥ 1 | new `review_policies` version `active`, previous `superseded`; audit | `POLICY_OUT_OF_RANGE`, `NO_CHALLENGE_PATH` | (engagement, workflowVersionId) | L-06, A-07 |
| `SampleSubmission` | system | submissionId | not yet assessed | assessment `awaiting_review` or `escalated`; observations; `quality.submission.sampled` | `SUBMISSION_NOT_FOUND` (retry) | event ID + unique submission_id | — |
| `AutoAcceptSubmission` | system | submissionId | not sampled; purpose allows | `accepted`; `quality.submission.accepted` | — | unique submission_id | — |
| `ExcludeAssessment` | system | submissionId, reason | not terminal | `excluded`; observations excluded; open review voided | — | (submission, reason) | W-08 |
| `StartReview` | referee; second Referee; Standards Author for escalations | engagementId? or assessmentId, kind | active qualification in field (or parent with fallback); assignment to project; not author; not excluded; under load cap; no other open decisive review on the assessment | review `in_progress`; assessment `in_review`; `quality.review.started` (15 `OpenReviewSession`, `review_kind = review`; R-038) | `REFEREE_NOT_QUALIFIED`, `CONFLICT_OF_INTEREST`, `SELF_REVIEW`, `REVIEW_LOAD_CAP`, `QUEUE_EMPTY` | idempotency key | W-05, E-45, A-14 |
| `RecordOwnVerdict` | referee | reviewId, answers | blind-first; not yet revealed | own verdict stored; reveal; independent observation | `ALREADY_REVEALED` | reviewId | W-05 |
| `ReleaseReview` | referee, system | reviewId | `in_progress` | `released`; assessment back to queue | — | reviewId | W-05 |
| `RaiseReviewIssue` / `UpdateDraftIssue` / `DeleteDraftIssue` | referee | reviewId, anchor, categoryKey, clauseId, severity, comment, suggestedCorrection | review `in_progress`; clause in pinned version (C3); category in policy; must-fix ≥ 15 words; tone lint | issue `draft` (or soft-deleted) | `CLAUSE_NOT_IN_PINNED_VERSION`, `UNKNOWN_CATEGORY`, `COMMENT_TOO_SHORT`, `TONE_LINT` | client key | W-05 |
| `ReplyToIssue` | author, referee, second Referee | issueId, body | issue visible to actor; not `withdrawn` | `issue_messages` row; issue `replied` | `ISSUE_CLOSED` | client key | W-05, E-27 |
| `MarkIssueAddressed` | author | issueId | assessment `rework_requested`; issue must_fix | `addressed` | `NOT_IN_REWORK` | issueId | W-01, E-27 |
| `AcceptIssue` | author | issueId | `open` or `replied` | `accepted` | — | issueId | E-27 |
| `ResolveIssue` / `ReopenIssue` | referee (re-review) | issueId | issue `addressed`; same chain | `resolved` / `open` with carry-forward | — | issueId | W-05 |
| `WithdrawIssue` | referee | issueId, reason | not `challenged`; reason ≥ 10 chars | `withdrawn` | `ISSUE_UNDER_CHALLENGE` | issueId | W-05 |
| `ReportIssueComment` | author | messageId, reason | — | pending report for QA lead; possible `comment_reported` flag | — | (messageId, actor) | E-27, A-12 |
| `ApproveSubmission` | referee, escalation reviewer | reviewId, band, exemplary? | no open must_fix; band required | review `decided/approved`; assessment `accepted`; drafts → `open`; `quality.review.approved`, `quality.submission.accepted`; double-blind draw | `MUST_FIX_OPEN`, `BAND_REQUIRED` | reviewId | W-05 |
| `RequestRework` | referee, escalation reviewer | reviewId, band, coverMessage | ≥ 1 must_fix; round < cap (else converts to escalation) | `rework_requested`; `quality.review.rework_requested` | `REWORK_REQUIRES_MUST_FIX` | reviewId | W-05 |
| `EscalateReview` | referee | reviewId, reason, to | reason in list | `escalated`; `quality.review.escalated` | — | reviewId | W-05 |
| `DecideEscalatedReview` | second Referee, Standards Author | reviewId, decision, band, reasoning | escalation review; `not_accepted` keeps every must-fix open with reasoning | outcome per §3.1; `not_accepted` → DR `REVIEW/not_accepted` (C1, C5 noted), `quality.submission.not_accepted` | `INVALID_DECISION` | reviewId | W-05 |
| `SubmitDoubleBlindReview` | referee | reviewId, answers, decision | kind `double_blind` | `decided`; observations | — | reviewId | W-05 |
| `SaveChallengeDraft` | practitioner (author) | subject, points, statement, attachments | actor is the subject's author; window open | `draft` | `NOT_SUBJECT_AUTHOR`, `CHALLENGE_WINDOW_CLOSED` | client key | E-28, E-14, E-22 |
| `SubmitChallenge` | practitioner | challengeId | window open; ≥ 1 point; statement ≥ 50 words; no open challenge on subject | `submitted`; `StartClock(SLA-CHALLENGE)`; issues `challenged`; `quality.challenge.submitted`; `AssignSecondReferee` attempted | `CHALLENGE_WINDOW_CLOSED`, `CHALLENGE_ALREADY_OPEN`, `STATEMENT_TOO_SHORT` | challengeId | E-28 |
| `WithdrawChallenge` | practitioner | challengeId | not decided | `withdrawn`; `StopClock` | — | challengeId | E-28 |
| `AssignSecondReferee` | system, QA lead | challengeId, practitionerId? | eligible (§4.3); not excluded; field-locked or disclosed fallback | `assigned`; exclusions stored; `quality.challenge.assigned` (15 `OpenReviewSession`, `review_kind = challenge`; R-038) | `NO_ELIGIBLE_SECOND_REFEREE` (QA alert; clock continues) | challengeId + attempt | A-14 |
| `DeclineChallengeAssignment` | second Referee | challengeId, reason | assigned to actor | back to `submitted`; reassign | — | challengeId | A-14, E-45 |
| `DecideChallenge` | assigned second Referee | challengeId, overall, points[{id, outcome, reasoning}], newBand?, newDecision? | every point decided; reasoning ≥ 1 sentence; decider ≠ original Referee and author (X6) | decision row; DR `REVIEW/<outcome>` (C10, C5 if acceptance changes); `StopClock`; effects §4.3; `quality.challenge.decided` | `DECISION_MUST_ADDRESS_EVERY_POINT`, `CONFLICT_OF_INTEREST` | challengeId | A-14, W-05 |
| `ProposeRefereeQualification` | system, QA lead | practitionerId, fieldId | level ≥ referee; verified field credential | `proposed`; accepts a completed `referee_calibration` round within `quality.referee_calibration_valid_days` (for example the one 19 requested before the level decision) and schedules a new paid round only when none exists (`35` R-057) | `LEVEL_TOO_LOW` | (practitioner, field) | A-12 |
| `QualifyReferee` | QA lead (field-qualified) | qualificationId | calibrated; level ≥ referee (C18) | `active`; DR `REFEREE/qualify`; `quality.referee.qualified` | `NOT_CALIBRATED`, `LEVEL_TOO_LOW` | qualificationId | A-12 |
| `SetRefereeStatus` | QA lead | qualificationId, status (`calibration_required` or `active`), flagIds, reasoning | human decision citing ≥ 1 flag or a self-request | status change; DR `REFEREE/calibration_required` or `REFEREE/reinstate`; `quality.referee.status_changed`; paid round | `FLAG_REQUIRED` | (qualificationId, lock_version) | A-12 |
| `WithdrawRefereeQualification` | the Referee | qualificationId | — | `withdrawn`; assignments ended | — | qualificationId | E-45 |
| `AssignRefereeToProject` / `EndRefereeAssignment` | QA lead, delivery lead | qualificationId, projectId, engagementId?, adjacentReason? | field match, or adjacent with QA lead + reason (A-12) | assignment `active` / `ended`; DR `REFEREE/assign_adjacent` when adjacent | `FIELD_MISMATCH` | (qualification, project) | A-12, A-07 |
| `FlagRefereeCalibration` | system | qualificationId, kind, metrics | rule fired (§4.12) | `referee_calibration_flags` row; `quality.referee.calibration_flagged` | — | (qualification, kind, window_end) | A-12 |
| `CreateGoldSet` / `DraftGoldSetVersion` | QA lead, Standards Author | fieldId, briefType, source, purpose, standardVersionId | Standard version exists | set and `draft` version | — | client key | A-13 |
| `AddGoldCandidate` | QA lead, Standards Author, lab researcher (client set via L-10) | versionId, itemIds, labReference? | D-09 guard; item in scope | `candidate` items; `lab_reference` adjudication when supplied | `QUALIFICATION_ANSWERS_NOT_GOLD` | (version, item) | A-13, L-10 |
| `AssignGoldAdjudicators` | system, QA lead | goldItemId, round, practitionerIds | each adjudicator field-qualified; fresh adjudicators for re-adjudication; not the item's original reference setter | assignment recorded; `quality.adjudication.assigned` per adjudicator (15 opens the paid `adjudication` work session; `35` R-038) | `ADJUDICATOR_NOT_ELIGIBLE` | (item, adjudicator, round) | A-13 |
| `AdjudicateGoldItem` | referee (field-qualified), Standards Author | goldItemId, values, rationale, round | independent (adjudicator cannot see others' values before submitting); fresh adjudicators for re-adjudication | `adjudications` row; consensus → `active`; `quality.gold_item.adjudicated` (closes the adjudicator's work session, R-038) | `ADJUDICATOR_NOT_ELIGIBLE` | (item, adjudicator, round) | A-13 |
| `PublishGoldSetVersion` | QA lead, Standards Author with `gold_sets:approve` | versionId | §3.6 guards | `published`; DR `GOLD/publish`; `quality.gold_set.published` | `ADJUDICATORS_INSUFFICIENT` | versionId | A-13, A-09 |
| `FlagGoldDispute` | system, QA lead | goldItemId, source | item `active` | `disputed`; `quality.gold_item.disputed` | — | (item, source) | A-13 |
| `RetireGoldItem` | QA lead | goldItemId, reason, reasoning | — | `retired`; DR `GOLD/retire`; `quality.gold_item.retired`; recalculation | — | goldItemId | A-13 |
| `StartCalibrationRound` | system (on `work.training.completed`, R-099; on `record.promotion.submitted` with `requires_calibration`, R-058), practitioner (another round), QA lead | practitionerId, engagementId?, purpose | enough unseen active gold items | `issued`; `quality.calibration_round.issued` | `GOLD_SET_EXHAUSTED` | (practitioner, scope, round_no) | E-20, E-22, A-12 |
| `RecordCalibrationResult` | system | submissionId | calibration brief of the round | result row; round completion; `quality.calibration_round.completed` | — | (round, gold item, version) | E-22 |
| `ReviseCalibrationResult` | system | roundId, goldItemId | reference changed | new result version; outcome only improves | — | (round, item, version) | E-22 |
| `CancelCalibrationRound` | system | roundId | placement ended | `cancelled` | — | roundId | — |
| `StartPilotRound` / `CancelPilotRound` | delivery lead | projectId, size, policy overrides | project phase `pilot` | `planned` / `cancelled`; pilot policy version | `PHASE_NOT_PILOT` | (project, round_no) | A-07, L-10 |
| `ActOnReferenceDisagreement` | lab researcher (`content:read`) | goldItemId, action, note | item disagreement shown on L-10 | action row; `reference_wrong` → `FlagGoldDispute`; `clarify_standard` → `quality.reference_disagreement.acted` (shown to Standards staff on A-13; no 13 subscriber, R-032) | — | (item, action, actor) | L-10 |
| `DecidePilot` | lab member with `pilots:decide` | pilotRoundId, decision, note | `results_ready`; note ≥ 20 chars | `decided`; DR `PILOT/<decision>`; `quality.pilot.decided` | `PILOT_NOT_READY` | pilotRoundId | L-10 |
| `ComputeAgreement` | system, QA lead, data owner | scope, trigger | method version active | run and snapshots; `quality.agreement.computed`; alerts | `RUN_IN_PROGRESS` | (project, trigger, as_of) | A-11, L-11 |
| `StartCeilingMeasurement` | system, QA lead | projectId, standardVersionId | ≥ 5 eligible raters in field | sample; `quality.ceiling_sample.requested` | `INSUFFICIENT_CEILING_RATERS` | (project, version, as_of date) | A-11 |
| `PublishAgreementMethodVersion` | data owner (Research) | spec, summary | spec validates; tests pass on vectors | new active method; DR `METHOD/publish` (C6); `quality.method.published` | `SPEC_INVALID` | spec_sha256 | A-26, M-33 |
| `RegisterCeilingReference` | data owner | label, citation, statistic, value | citation present | reference row | — | (label, citation) | A-11 |
| `FinaliseItemVerdict` | system; Referee or Standards Author via adjudication review | itemId | §4.4 trigger | `item_verdicts` version; `quality.item.finalised` | — | (item, version) | L-13 |
| `RecordAuthenticitySignal` | system, referee (pin), lab member (L-13 flag) | subject, type, strength, details | type allowlisted and enabled (C9) | `recorded` or `suppressed`; forces review; `quality.authenticity.signal_recorded` | `SIGNAL_TYPE_DISABLED` | (rule_id, submission) or client key | W-05, L-13, A-15 |
| `CloseSignal` / `LinkSignal` / `OpenInvestigation` | staff `authenticity:decide` | signalIds, reason | — | statuses per §3.10–3.11 | — | client key | A-15 |
| `RequestInvestigationAccount` / `RecordInvestigationAccount` | staff | investigationId, templateVersion / accountText | Legal-approved template | `awaiting_account` / `analysis`; message via 22 | — | investigationId | A-15 |
| `RecordInvestigationFinding` | staff `authenticity:decide` | investigationId, outcome, analysis, evidenceFileIds | `restriction_proposed` requires `AE-1` | `decided`; `AttachEvidence`; DR `AUTH/<outcome>`; `quality.investigation.finding_recorded` | `EVIDENCE_STANDARD_NOT_MET`, `DETECTOR_ONLY` | investigationId | A-15 |
| `RaiseLabIssue` | lab researcher, lab PM (`lab_issues:write`); system (`onBatchReworkRequested`, `35` R-041); support staff (escalation) | projectId, category, title, description, itemIds, clauseId?, pseudonym?, origin? `{module, ref}` (optional, echoed in `quality.lab_issue.raised`, `35` R-162) | items in tenant; no command targets a practitioner directly (pseudonym only routes) | `open`; routing; `quality.lab_issue.raised` | `ITEM_NOT_IN_PROJECT` | client key | L-14, L-12, L-13 |
| `ReplyToLabIssue` / `RequestLabClarification` / `ReopenLabIssue` | lab, owner | issueId, body, visibility | — | message; status per §3.13 | — | client key | L-14 |
| `ResolveLabIssue` | owner (Referee, delivery lead, Standards Author) | issueId, resolutionType, note, counts | §3.13 guards | `resolved`; `quality.lab_issue.resolved` | `RESOLUTION_INCOMPLETE` | issueId | L-14 |

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `GetReviewWorkspace` | referee, second Referee | submission (author as pseudonym + level), own verdict state, issues, policy categories, pinned Standard, author's last 5 review outcomes on the engagement (pseudonym) | reviewer of the review only; author verdict withheld until own verdict when blind-first; original Referee identity hidden from a second Referee | W-05 |
| `GetRefereeQueue` | referee | queue cards per engagement (waiting, oldest age, Standard version, estimate range), challenge assignments with SLA dates, own refereeing record, upcoming calibration, conflict-excluded count | own fields and assignments | E-45 |
| `GetReviewRecord` | practitioner | period band (§4.8.10), basis (n reviews, n briefs, review rate), band distribution, weekly trend with n, clauses most cited, review list, own challenge summary, engagement challenge and reversal Ledger figures (via 20) | own | E-26 |
| `GetReviewDetail` | practitioner (author) | evidence card (reason, clause, Referee ID `RF-…`, level, field, version used), compare panes, pins and threads, pay statement line (from 17), challenge window and timeline | own decisive reviews, after decision | E-27 |
| `GetChallenge` | practitioner, second Referee, QA lead | challenge, points, timeline, decision and DR reference | challenger; assigned second Referee (original Referee redacted); staff scoped | E-28, A-14 |
| `GetChallengeQueue` | QA lead, second Referee | queue with SLA clocks, assignment, conflict check result | QA lead sees original Referee pseudonym; second Referee does not | A-14 |
| `GetCalibrationResults` | practitioner | round summary, per-brief compare, deciding clause, reference rationale and setter role, pay line, engagement first-round median (n ≥ 5) | own | E-22, E-20 |
| `GetQaOverview` | QA lead, delivery lead (read), data owner | headline tiles, project × field matrix, detail panel, fairness panel | `staff_can('quality:read', lab, field)` | A-11 |
| `GetRefereeRoster` | QA lead | roster, detail, flags, load, calibration history | `quality:decide` | A-12 |
| `GetGoldSets` | QA lead, Standards Author | sets, versions, items, adjudications, dispute view | staff scoped; Standards Author for own field | A-13 |
| `GetInvestigations` | QA lead, T&S | signal queue, investigation view with Work log totals timeline (from 15), checklist | `authenticity:read` | A-15 |
| `GetPilot` | lab researcher, lab PM, delivery lead | round, Quality figures, criteria results, disagreement map, reference disagreements, realism | tenant `quality:read`; item rows `content:read` | L-10 |
| `GetQualityDashboard` | lab researcher, lab PM | filters, headline figures with ceiling and CI, trend, method card, breakdowns, confusion matrix, review activity, authenticity counts | tenant `quality:read`; suppression per §4.8.10 | L-11 |
| `GetPerformanceTables` | lab PM, research lead (v1) | authoring and reviewing tables by pseudonym, no time columns, distribution | `practitioner_quality:read`; hidden when panel < 5; rate cells n ≥ 20 | L-12 |
| `GetSample` | lab researcher, ML engineer | item list with statuses and flags; detail tabs (item, verdicts with pseudonyms and rationales labelled "not accepted" where overturned, review, provenance), clause panel | `content:read`; verdicts hidden until the item clears review; content-deleted state | L-13 |
| `ListLabIssues` / `GetLabIssue` | lab, owners | issues, threads (lab-visible messages), affected items | tenant; internal messages hidden from lab | L-14 |
| `GetQualityHeadline` | 13 (`GetProject`) | agreement, accuracy figures with CI, ceiling, n | tenant `quality:read` | L-04 |
| `GetBatchQualitySummary` | 21 (`GenerateDatasheet`) | batch agreement by criterion, reference accuracy, rework rate, challenge outcomes, authenticity counts, known limitations | system | L-16 |
| `GetOverlapPlan` | 15 (`ImportItems`) | required authorings per item (HMAC overlap draw) | system | — |
| `GetGoldInjection` | 15 (`ReserveNextBrief`) | whether to serve a gold check, which gold item (unseen, unexposed beyond cap) | system | — |
| `GetCeilingEligibility` | 15 (ceiling brief reservation) | whether a Referee may take a ceiling brief for an item | system | — |
| `GetReviewOutcomesForAttempt` | 12 (`IssueQualificationResult`) | per-criterion bands, reasons, clauses, Referee roles for a qualification attempt | system | E-14, A-03 |
| `GetMethod` | anyone | active method spec, plain summary, version history | public | M-33, M-21, L-11 |
| `GetRefereeEligibilityForField` | 12, 19 | count of active Referees per field (for capacity and letters) | system | A-05 |
| `GetRecordReviewFacts` | 19 (Record entries, E-35) | per practitioner and engagement: decisive review counts, band distribution, challenge outcomes, Referee activity counts | system; pseudonymous toward labs (`35` R-070) | E-35 |
| `GetLevelCriteriaFacts` | 19 (`record.evaluate_level_criteria`) | agreement, gold accuracy and review-band facts per practitioner and field for level criteria | system (`35` R-070, R-141) | — |
| `ListDeliverableVerdicts` | 21 (batch preparation and supersession) | current item verdict versions for the items of a deliverable, with `how_reached` and version | system (`35` R-041, R-070) | L-16 |
| `ListRefereeRelationships` | 18 (`ComputeConflictExclusions`), 24 (Advocate assignment) | pairs (Referee, author) with recent decisive reviews or challenge decisions between them, within the conflict look-back window | system (`35` R-085) | A-14 |
| `ListOpenChallenges` | 18, 24 | open challenges by practitioner (as challenger or as Referee of the subject) | system (`35` R-085) | A-14 |
| `ExportPractitionerData` | 10 (exporter registry) | `34` §9.4 parts for one practitioner: own reviews (as author), issues and replies, challenges and decisions, calibration rounds and results, Referee qualifications, flags and assignments, adjudications | read-only; system (`35` R-125) | E-49 |

### 5.3 Events published

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `quality.submission.sampled` | 1 | assessment `awaiting_review` | assessment_id, submission_id, brief_id, item_id, engagement_id, sampling_reason, inclusion_probability_bps | 15 (W-06 "will be reviewed" state), analytics |
| `quality.submission.accepted` | 1 | assessment `accepted` | assessment_id, submission_id, brief_id, item_id, engagement_id, accepted_via, purpose | 15, 17 (C5), 14 (`35` R-032: handler exists; 13 struck, item usage comes from `quality.item.finalised`, R-094) |
| `quality.submission.not_accepted` | 1 | assessment `not_accepted` | assessment_id, submission_id, brief_id, decision_record_id | 15 (`MarkBriefNotAccepted`, item re-queued per required authorings; closes the review session), 17 (applies `pay.submitted_time_payable_policy`, default `on_submission`: no money change, R-101), 22 (type `quality.submission_not_accepted`, p2) (`35` R-039) |
| `quality.review.started` | 1 | review `in_progress` | review_id, assessment_id, referee_practitioner_id, review_kind | 15 (`OpenReviewSession`, `review_kind = review`; qualification grading included; `35` R-038) |
| `quality.review.approved` | 1 | decisive review approved | review_id, submission_id, band, is_exemplary, purpose | 12 (grading), 19 (record), 15 (closes the review session, R-038), 22 (`quality.review_completed`, not for qualification purpose) |
| `quality.review.rework_requested` | 1 | rework requested | review_id, submission_id, brief_id, must_fix_count, rework_round | 15 (reopen, paid; closes the review session), 12, 22 (type `quality.rework_requested`, resolved by `work.brief.resubmitted`, R-045) |
| `quality.review.escalated` | 1 | escalated | review_id, reason, escalated_to | 15 (closes the review session, R-038), 22 (`staff.review_escalated`), analytics |
| `quality.challenge.submitted` | 1 | challenge submitted | challenge_id, subject_type, subject_id, sla_clock_id | 22 (`quality.challenge_update`), 15, 19 (handlers exist, R-032), analytics; 18 struck (no handler, R-032) |
| `quality.challenge.assigned` | 1 | second Referee assigned | challenge_id, assignment_rule, decision_due_at | 22 (`quality.challenge_update`, E-28 timeline), 15 (`OpenReviewSession`, `review_kind = challenge`, R-038) |
| `quality.challenge.decided` | 1 | challenge decided | challenge_id, subject_type, subject_id, outcome, effect_on_assessment, new_band, decision_record_id, on_time | 15 (also closes the challenge session, R-038), 17, 12, 19, 18, 22 |
| `quality.referee.qualified` | 1 | qualification `active` | qualification_id, practitioner_id, field_id | 19 (capability cache and E-38 note; no Record entry, the level entry is the fact, `35` R-057), 14, 22 (`quality.referee_status`, v1) |
| `quality.referee.status_changed` | 1 | any later status change | qualification_id, from, to, decision_record_id? | 15 (`RecheckEligibility`, R-047), 22 (`quality.referee_status`, v1) |
| `quality.referee.calibration_flagged` | 1 | flag row | flag_id, qualification_id, kind | 22 (`staff.referee_calibration_flagged` for the QA lead, v1) |
| `quality.gold_set.published` | 1 | version published | gold_set_version_id, standard_version_id, item_count | 15 (`RefreshGoldCheckPool`, R-047), analytics |
| `quality.gold_item.disputed` | 1 | item disputed | gold_item_id, source | 22 (`staff.gold_item_disputed` for the QA lead) |
| `quality.gold_item.retired` | 1 | item retired | gold_item_id, reason, decision_record_id | own recalculation, 15 (`RefreshGoldCheckPool`, R-047) |
| `quality.calibration_round.issued` | 1 | round issued | round_id, practitioner_id, engagement_id, purpose, gold_item_ids | 15 (`IssueCalibrationBriefs`, `35` R-037) |
| `quality.calibration_round.completed` | 1 | round completed or outcome revised | round_id, practitioner_id, engagement_id, purpose, outcome, matched_count, scored_count | 14 (onboarding), 17 (pay), 19 (Referee promotion, `35` R-058), own Referee status, 22 (`quality.calibration_result`) |
| `quality.pilot.decided` | 1 | pilot decided | pilot_round_id, project_id, decision, decision_record_id | 13 (phase), 14 (stop → wind-down), 22 |
| `quality.reference_disagreement.acted` | 1 | L-10 row action | gold_item_id, action, clause_id? | analytics only; 13 struck (no handler, `35` R-032): the `clarify_standard` action is visible to Standards staff on A-13 and L-10 |
| `quality.agreement.computed` | 1 | run completed | run_id, project_id (null when the run is not project-scoped), as_of, scope_kind, delivery_batch_id (null when the run is not batch-scoped), snapshot_count | 21 (datasheet), 23 (handler exists, R-032); (20) reporting view `rv_project_agreement` (R-033); 13 struck (L-04 reads `GetQualityHeadline`, R-032) |
| `quality.quality_alert.raised` | 1 | alert rule fired | project_id, metric_kind, snapshot_id, consecutive_days | 22 (S-30 lab alert and QA lead, D-82; 22 subscribes to this exact name, `35` R-044); 13 struck (L-01 reads queries, R-032) |
| `quality.quality_alert.recovered` | 1 | alert condition cleared | project_id, metric_kind, snapshot_id, consecutive_days, recovered_at | 22 (S-30.2 follow-up and webhook `state`, `35` R-044) |
| `quality.ceiling_sample.requested` | 1 | ceiling measurement started | run_id, project_id, standard_version_id, item_ids, raters_per_item, field_id | 15 (`IssueCeilingBriefs`, role `ceiling_rater`, purpose `ceiling`, R-047) |
| `quality.method.published` | 1 | method version active | method_version_id, spec_sha256 | none subscribed: 20 and 23 (M-33) read `GetMethod` (R-033; 23 struck, R-032) |
| `quality.item.finalised` | 1 | item verdict version written | item_verdict_id, item_id, version_no, how_reached, supersedes_id | 21, 13 (usage), 15 (item `finalised`) |
| `quality.authenticity.signal_recorded` | 1 | signal recorded | signal_id, subject_practitioner_id, signal_type, signal_class | audit/analytics only |
| `quality.investigation.finding_recorded` | 1 | finding recorded | investigation_id, subject_practitioner_id, outcome, evidence_item_ids, decision_record_id | 25 (case on `restriction_proposed`), 21 (`35` R-041), 22 |
| `quality.lab_issue.raised` | 1 | lab issue opened | lab_issue_id, project_id, category, owner_kind, origin? `{module, ref}` (`35` R-162) | 22 (`quality.lab_issue_raised` to the owner, v1), 24 (handler exists, R-032; closes an escalated ticket when `origin` echoes it) |
| `quality.lab_issue.resolved` | 1 | lab issue resolved | lab_issue_id, resolution_type, resolution_standard_version_id? | 13, 22 (`lab.lab_issue_resolved`, v1) |
| `quality.adjudication.assigned` | 1 | an adjudicator is assigned to a gold item (`AssignGoldAdjudicators`) | gold_item_id, round, adjudicator_practitioner_id, field_id, lab_org_id? | 15 (`OpenReviewSession`, `review_kind = adjudication`; `35` R-038) |
| `quality.gold_item.adjudicated` | 1 | an adjudicator submits (`AdjudicateGoldItem`) | gold_item_id, round, adjudicator_practitioner_id, consensus_reached | 15 (closes the adjudication session, R-038) |

Events added beyond `03_domain_model.md` §3.7 are listed in §11 Q-3.

The Consumers column is informational: the consumer's §5.4 (in code its `subscribers.ts`) is normative, and this column is regenerated from the subscriber registries (`35` R-032). Links no consumer handles were struck; handlers that consumers run but this table did not list were added. "22" means a notification type in 22's catalogue lists the event in `trigger_events` or `resolve_on_events` (R-034); 20 never subscribes and reads the reporting views in §2.2 (R-033).

### 5.4 Events consumed

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `work.brief.submitted` | 15 | `onBriefSubmitted` | `SampleSubmission` / `AutoAcceptSubmission` / `RecordCalibrationResult`; observations | retry with backoff; dead letter → A-11 "not yet assessed" list |
| `work.brief.resubmitted` | 15 | `onBriefResubmitted` | previous assessment `superseded`; new assessment (π = 1) | as above |
| `work.item.authored` | 15 | `onItemAuthored` | `FinaliseItemVerdict` check | retry |
| `work.problem_report.submitted` | 15 | `onProblemReported` | `ExcludeAssessment` for that brief; calibration item excluded | retry |
| `work.brief.voided` | 15 | `onBriefVoided` | `ExcludeAssessment` | retry |
| `work.work_session.closed` | 15 | `onSessionClosed` | `time_length_anomaly` rule for brief sessions | best effort; a missed signal is not retried beyond 24 h |
| `labs.workflow_version.saved` | 13 | `onWorkflowSaved` | `ActivateReviewPolicy` | retry; alert if invalid |
| `labs.standard_release.effective` | 13 | `onReleaseEffective` | starts `post_release` strata; ceiling re-measure if threshold change; new gold set version required before gold checks resume on the new version | retry |
| `labs.project.phase_changed` | 13 | `onPhaseChanged` | pilot round enablement; ceiling schedule | retry |
| `record.level.changed` | 19 | `onLevelChanged` | propose or lapse Referee qualifications; `ProposeRefereeQualification` reuses a completed `referee_calibration` round within `quality.referee_calibration_valid_days` (`35` R-057) | retry |
| `record.promotion.submitted` | 19 | `onPromotionSubmitted` | when `requires_calibration`: `StartCalibrationRound(purpose = referee_calibration)`; 19 waits for `quality.calibration_round.completed` (`35` R-058; replaces 19's synchronous call) | retry; v1, before the first Referee promotion |
| `standing.restriction.imposed` / `standing.restriction.lifted` | 18 | `onRestriction` | suspend / reinstate Referee qualifications for scope `referee` or `account`; release open reviews | retry; restrictive direction first |
| `standing.appeal.decided` | 18 | `onAppealDecided` | restore review record entries or reverse an authenticity-based finding's effects listed in the remedies | retry |
| `staffing.placement.started` | 14 | `onPlacementStarted` | records the calibration need when the engagement requires calibration (D-45); starts nothing (`35` R-099) | retry |
| `work.training.completed` | 15 | `onTrainingCompleted` | `StartCalibrationRound` for the engagement's Standard version when the calibration need is recorded; order is documents → verification → training → calibration (E-20, `35` R-099) | retry |
| `staffing.placement.ended` | 14 | `onPlacementEnded` | cancel open calibration rounds | retry |
| `delivery.batch.prepared` | 21 | `onBatchPrepared` | `ComputeAgreement` with scope `batch` (batch-scope agreement, `35` R-041) | retry; datasheet waits for `quality.agreement.computed` |
| `delivery.batch.rework_requested` | 21 | `onBatchReworkRequested` | `RaiseLabIssue` per failing SOW criterion with item links and `origin = {module: delivery, ref: batch_id}`; Referee rework then follows the normal lab-issue path (§4.11) (`35` R-041) | retry; dead letter → A-11 and the delivery lead |
| `ops.case.restriction_approved` / `ops.case.closed` | 25 | `onCaseConcluded` | closes the linked `authenticity_investigations` with the case outcome, so an open investigation never blocks Record sharing (E-35) indefinitely (`35` R-062) | retry |
| `platform.sla_clock.at_risk` / `platform.sla_clock.breached` | 26 | `onChallengeClock` | QA lead alert; practitioner breach notice via 22 | retry |
| `iam.account_deletion.completed` | 10 | `onAccountDeleted` | erase the practitioner's `quality_texts` bodies (statements, replies) per D-08; keep pseudonymous rows | retention executor |

Consumed events not in 03 §3.7 (`work.item.authored`, `work.brief.voided`, `work.work_session.closed`, `labs.project.phase_changed`, `standing.restriction.*`, `staffing.placement.ended`, `delivery.batch.prepared`, `platform.sla_clock.*`, `iam.account_deletion.completed`) are listed in §11 Q-3.

This table is normative for 16's subscriptions (`35` R-032). Producers that listed 16 for `labs.standard_release.published`, `labs.standard_release.withdrawn`, `ops.case.opened`, `platform.file.scanned`, `vetting.qualification_result.issued`, `work.brief.reported` or `work.item.withdrawn` strike 16: no handler exists and none is resolved in `35` §3.2. The `iam.account_deletion.completed` handler is a registered eraser: it calls `platform.IsUnderLegalHold` before erasing and writes `platform.RecordDeletionReceipt(kind = 'account_deletion', closure_id, …)` (`35` R-122, R-123).

## 6. Permissions and RLS policies

Permissions introduced (`00_conventions.md` §5.5): lab — `quality:read` (aggregates, statuses), `practitioner_quality:read` (v1, L-12 pseudonymous rows), `pilots:decide`, `lab_issues:write`, plus the existing `content:read` for item-level verdicts and rationales; staff — `quality:read`, `quality:decide` (challenge assignment, Referee status, assignments), `gold_sets:write`, `gold_sets:approve`, `authenticity:read`, `authenticity:decide`, `quality_methods:approve`. Practitioner capabilities come from levels and `quality.referee_qualifications` (checked with `app.is_referee_for(field_id)`), never from permissions.

### 6.1 Role × action matrix

Cells: `✓` allowed, `own` own rows only, `scoped` within field qualification, project assignment or grant scope, `2p` requires a second approver, `—` not allowed. "Author" is the practitioner whose work is concerned.

| Action | Author (practitioner) | Referee | Standards Author | Lab researcher | Lab PM | Lab security reviewer | QA lead | Delivery lead | T&S investigator | Data owner | system |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `StartReview`, decisions, issues | — | scoped (never own work) | scoped (escalations) | — | — | — | — | — | — | — | — |
| `ReplyToIssue`, `AcceptIssue`, `MarkIssueAddressed`, `ReportIssueComment` | own | own reviews | own reviews | — | — | — | — | — | — | — | — |
| `SaveChallengeDraft`, `SubmitChallenge`, `WithdrawChallenge` | own | — | — | — | — | — | — | — | — | — | — |
| `AssignSecondReferee` | — | — | — | — | — | — | scoped | — | — | — | ✓ |
| `DecideChallenge` | — | scoped (assigned only) | scoped (assigned fallback) | — | — | — | — | — | — | — | — |
| `ProposeRefereeQualification` | — | — | — | — | — | — | scoped | — | — | — | ✓ |
| `QualifyReferee`, `SetRefereeStatus` | — | — | — | — | — | — | scoped | — | — | — | — |
| `AssignRefereeToProject` | — | — | — | — | — | — | scoped | scoped (same field only) | — | — | — |
| `CreateGoldSet`, `AddGoldCandidate` | — | — | scoped | own tenant (client sets) | — | — | scoped | — | — | — | — |
| `AdjudicateGoldItem` | — | scoped | scoped | own tenant (`lab_reference`) | — | — | — | — | — | — | — |
| `PublishGoldSetVersion`, `RetireGoldItem` | — | — | scoped (publish) | — | — | — | scoped | — | — | — | — |
| `StartCalibrationRound` | own (another round) | own (Referee round) | — | — | — | — | scoped | — | — | — | ✓ |
| `StartPilotRound` | — | — | — | — | — | — | — | scoped | — | — | — |
| `DecidePilot`, `ActOnReferenceDisagreement` | — | — | — | ✓ | — (grantable) | — | — | — | — | — | — |
| `ComputeAgreement`, `StartCeilingMeasurement` | — | — | — | — | — | — | scoped | — | — | ✓ | ✓ |
| `PublishAgreementMethodVersion`, `RegisterCeilingReference` | — | — | — | — | — | — | — | — | — | ✓ | — |
| `RecordAuthenticitySignal` | — | scoped (pin) | — | ✓ (client flag) | ✓ (client flag) | — | — | — | — | — | ✓ |
| Investigations and `RecordInvestigationFinding` | — | — | — | — | — | — | scoped | — | scoped | — | — |
| `RaiseLabIssue` | — | — | — | ✓ | ✓ | — | — | — | — | — | — |
| `ResolveLabIssue` | — | scoped (owner) | scoped (owner) | — | — | — | — | scoped (owner) | — | — | — |
| `GetReviewRecord`, `GetReviewDetail`, `GetCalibrationResults` | own | own (as author) | own (as author) | — | — | — | — | — | — | — | — |
| `GetReviewWorkspace`, `GetRefereeQueue` | — | scoped | scoped | — | — | — | — | — | — | — | — |
| `GetQualityDashboard`, `GetPilot` | — | — | — | ✓ | ✓ | ✓ (aggregates only) | scoped | scoped | — | ✓ | — |
| `GetSample` (item content and rationales) | — | — | — | ✓ (`content:read`) | if `content:read` | — | scoped | scoped | — | — | — |
| `GetPerformanceTables` (v1) | — | — | — | ✓ (`practitioner_quality:read`) | ✓ | — | scoped | scoped | — | — | — |
| `GetQaOverview`, `GetRefereeRoster`, `GetGoldSets`, `GetChallengeQueue` | — | — | own field (gold) | — | — | — | scoped | read | — | ✓ | — |
| `GetInvestigations` | — | — | — | — | — | — | scoped | — | scoped | — | — |

The two-person rule (Ops §0.5) does not apply to any Quality command directly: the restriction a finding may lead to is two-person in 18/25, and a gold-set publish is single-actor with the adjudication itself requiring ≥ 2 independent experts. Separation of duties is enforced by the conflict and "not the same person" guards (X6).

### 6.2 RLS policies

Every table: `enable` and `force row level security`; `<table>__select__system` (`for select to app_system using (true)`); `<table>__insert__writer` (`to writer_quality with check (true)`); mutable tables also `<table>__update__writer` (`to writer_quality using (true)`); append-only tables (`issue_messages`, `challenge_decisions`, `referee_calibration_flags`, `adjudications`, `calibration_results`, `reference_disagreement_actions`, `agreement_snapshots`, `item_verdicts`, `lab_issue_messages`) have no update or delete policy for any role and the `forbid_mutation` trigger. Only `app_retention` may delete `quality_texts` bodies. The table below lists the audience-specific `select` policies. Helper functions live in schema `app`, owned and migrated by 26 like every RLS helper (`stable`, `security definer`, `set search_path = ''`, reading 16's tables, wrapped in `(select …)`; `35` R-086): `app.can_read_review(review_id)`, `app.can_read_challenge(challenge_id)`, `app.is_second_referee_for(challenge_id)`, `app.has_scored_calibration_on(gold_item_id)`, `app.can_read_text(text_sha256)`, plus the shared `app.can_review_submission(submission_id)` (replaces `quality.referee_review_access`; 15 uses it for the Referee's read of the submission and its items) and `app.has_lab_permission(lab_org_id, permission, project_id default null)` (replaces `app.lab_project_in_scope`).

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| review_policies | `review_policies__select__lab` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'quality:read'))` |
| review_policies | `review_policies__select__staff` | select | authenticated | `(select app.staff_can('quality:read', lab_org_id))` |
| submission_assessments | `submission_assessments__select__author` | select | authenticated | `author_practitioner_id = (select app.practitioner_id())` |
| submission_assessments | `submission_assessments__select__reviewer` | select | authenticated | `exists (select 1 from quality.reviews r where r.assessment_id = id and r.referee_practitioner_id = (select app.practitioner_id()))` |
| submission_assessments | `submission_assessments__select__lab` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'quality:read'))` (query layer never projects `author_practitioner_id`) |
| submission_assessments | `submission_assessments__select__staff` | select | authenticated | `(select app.staff_can('quality:read', lab_org_id, field_id))` |
| reviews | `reviews__select__author` | select | authenticated | `author_practitioner_id = (select app.practitioner_id()) and is_decisive and status = 'decided'` |
| reviews | `reviews__select__referee` | select | authenticated | `referee_practitioner_id = (select app.practitioner_id())` |
| reviews | `reviews__select__second_referee` | select | authenticated | `exists (select 1 from quality.challenges c where c.review_id = id and c.second_referee_practitioner_id = (select app.practitioner_id()) and c.status = 'assigned')` |
| reviews | `reviews__select__lab_content` | select | authenticated | `status = 'decided' and is_decisive and (select app.has_lab_permission(lab_org_id, 'content:read'))` |
| reviews | `reviews__select__staff` | select | authenticated | `(select app.staff_can('quality:read', lab_org_id, field_id))` |
| review_issues, issue_messages | `<t>__select__by_review` | select | authenticated | `(select app.can_read_review(review_id))` (for messages, via the issue's review) and, for authors, `status <> 'draft'` |
| quality_texts | `quality_texts__select__by_reference` | select | authenticated | `(select app.can_read_text(text_sha256))` |
| challenges, challenge_points, challenge_decisions | `<t>__select__party` | select | authenticated | `(select app.can_read_challenge(challenge_id))`: challenger, assigned second Referee, or `app.staff_can('quality:read', lab_org_id, field_id)` |
| referee_qualifications, referee_calibration_flags | `<t>__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| referee_qualifications, referee_calibration_flags | `<t>__select__staff` | select | authenticated | `(select app.staff_can('quality:read', null, field_id))` |
| referee_assignments | `referee_assignments__select__owner_lab_staff` | select | authenticated | `practitioner_id = (select app.practitioner_id()) or (select app.has_lab_permission(lab_org_id, 'quality:read')) or (select app.staff_can('quality:read', lab_org_id, field_id))` |
| gold_sets, gold_set_versions | `<t>__select__staff_author` | select | authenticated | `(select app.staff_can('gold_sets:write', lab_org_id))` or Standards Author `app.is_referee_for(field_id)` with level ≥ standards_author (checked in helper) |
| gold_items | `gold_items__select__adjudicator` | select | authenticated | `status in ('candidate','disputed') and (select app.is_referee_for((select field_id from quality.gold_sets s join quality.gold_set_versions v on v.gold_set_id = s.id where v.id = gold_set_version_id)))` |
| gold_items | `gold_items__select__calibrated` | select | authenticated | `(select app.has_scored_calibration_on(id))` (references only for items already scored for this practitioner; prevents leaks) |
| gold_items | `gold_items__select__lab` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'content:read'))` (client sets) |
| gold_items, adjudications | `<t>__select__staff` | select | authenticated | `(select app.staff_can('gold_sets:write', lab_org_id))` |
| adjudications | `adjudications__select__own` | select | authenticated | `adjudicator_user_id = (select app.uid())` |
| calibration_rounds, calibration_results | `<t>__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` (results via the round) |
| calibration_rounds, calibration_results | `<t>__select__staff` | select | authenticated | `(select app.staff_can('quality:read', lab_org_id))` |
| pilot_rounds, pilot_criterion_results, reference_disagreement_actions | `<t>__select__lab` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'quality:read'))` |
| pilot_rounds, pilot_criterion_results, reference_disagreement_actions | `<t>__select__staff` | select | authenticated | `(select app.staff_can('quality:read', lab_org_id))` |
| rating_observations, agreement_runs | `<t>__select__staff` | select | authenticated | `(select app.staff_can('quality:read', lab_org_id))` |
| agreement_snapshots | `agreement_snapshots__select__lab` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'quality:read')) and (scope_kind not in ('referee','practitioner','cohort') or (scope_kind = 'practitioner' and (select app.has_lab_permission(lab_org_id, 'practitioner_quality:read'))))` |
| agreement_snapshots | `agreement_snapshots__select__subject` | select | authenticated | `subject_practitioner_id = (select app.practitioner_id()) and scope_kind in ('practitioner','referee')` |
| agreement_snapshots | `agreement_snapshots__select__staff` | select | authenticated | `(select app.staff_can('quality:read', lab_org_id, field_id))` |
| agreement_methods, ceiling_references | `<t>__select__public` | select | anon, authenticated | `status <> 'draft'` (methods) / `true` (references) |
| item_verdicts | `item_verdicts__select__lab_content` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'content:read'))` |
| item_verdicts | `item_verdicts__select__staff` | select | authenticated | `(select app.staff_can('content:read', lab_org_id))` |
| authenticity_signals, authenticity_investigations | `<t>__select__staff` | select | authenticated | `(select app.staff_can('authenticity:read', lab_org_id))` |
| authenticity_signals | `authenticity_signals__select__lab_flag` | select | authenticated | `signal_type = 'client_flag' and (select app.has_lab_permission(lab_org_id, 'quality:read'))` |
| lab_issues, lab_issue_items | `<t>__select__lab` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'quality:read'))` (query layer never projects `routed_practitioner_id`) |
| lab_issues, lab_issue_items | `<t>__select__owner_staff` | select | authenticated | `owner_practitioner_id = (select app.practitioner_id()) or (select app.staff_can('quality:read', lab_org_id))` |
| lab_issue_messages | `lab_issue_messages__select__lab` | select | authenticated | `visibility = 'lab_and_staff' and (select app.has_lab_permission(lab_org_id, 'quality:read'))` |
| lab_issue_messages | `lab_issue_messages__select__owner_staff` | select | authenticated | owner of the issue or `app.staff_can('quality:read', lab_org_id)` |

Policy sketch for the leak-sensitive gold policy:

```sql
create function app.has_scored_calibration_on(p_gold_item_id uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from quality.calibration_results r
    join quality.calibration_rounds c on c.id = r.calibration_round_id
    where r.gold_item_id = p_gold_item_id
      and r.status <> 'excluded_problem_report'
      and c.practitioner_id = (select app.practitioner_id())
  );
$$;

create policy gold_items__select__calibrated on quality.gold_items
  for select to authenticated
  using ((select app.has_scored_calibration_on(id)));
```

Lab-facing reads additionally pass the read-model contract tests of X10: no `practitioner_id`, `author_practitioner_id`, `referee_practitioner_id`, `routed_practitioner_id`, names, emails or per-person durations in any lab response; pseudonyms come from 11's `GetPseudonymousProfile` batch lookup for the tenant scope. Module schemas are not exposed through the Supabase Data API (all access goes through server-side module queries, `01` command path), so RLS is defence in depth. Cross-tenant denial tests exist for every tenant table.

Storage: challenge attachments in bucket `evidence` at `p/<practitioner_id>/quality/challenges/<challenge_id>/<file>`; investigation evidence through 18's evidence locker; exported quality reports (L-11) at `t/<lab_org_id>/quality/reports/<id>/<file>`.

## 7. Background jobs and schedules

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `quality.release_stale_reviews` | `*/15 * * * *` | review_id + reserved_until | releases `in_progress` reviews past `reserved_until`; assessment back to queue | retried next tick; alert if > 50 stale |
| `quality.expire_challenge_drafts` | `5 * * * *` | challenge_id | drafts past window → `expired` | next tick |
| `quality.compute_agreement` (daily) | `20 2 * * *`, Workflow fan-out, one step per active project | (project_id, `schedule_daily`, as_of date) | daily run: weekly-to-date and cumulative snapshots, alerts | step retries ×3 with backoff; run `failed` → ops alert; pages keep the previous snapshot with its as-of |
| `quality.compute_agreement` (weekly) | `10 3 * * 1` | (project_id, `schedule_weekly`, ISO week) | closes the previous ISO week; network and field snapshots; reporting views refreshed | as above |
| `quality.compute_agreement` (event) | `delivery.batch.prepared`, pilot completion, ceiling completion, gold change, freeze | (scope, trigger, source ID) | batch, pilot, ceiling, recompute, freeze checks | freeze mismatch blocks 20's freeze and alerts the data owner |
| `quality.detect_gold_disputes` | `40 3 * * *` | (gold_item_id, date) | rule GD-1; over-exposure candidates | next day |
| `quality.recalculate_after_gold_change` | `quality.gold_item.retired`, re-adjudication confirmed | (gold_item_id, change seq) | new calibration result versions; only-improve rule; notifications (E-22 banner); marks affected snapshots for recompute | retry; alert after 3 |
| `quality.scan_referee_calibration` | `5 4 * * *` | (qualification_id, kind, window_end) | rule RF-1 flags | next day |
| `quality.schedule_ceiling` | `25 4 * * *` | (project_id, standard_version_id, due date) | starts ceiling measurements due (pilot end, release, 90 days) | alert if raters insufficient |
| `quality.cohort_fairness` | `40 3 * * 1` | (engagement_id, ISO week) | §4.8.15 tests, `cohort_disparity` snapshots | next week |
| `quality.time_anomaly_check` | `work.work_session.closed` | (session_id) | sets `length_rate_ln`; `time_length_anomaly` rule | skipped after 24 h |
| `quality.lab_issue_response_watch` | `15 * * * *` | (lab_issue_id, due) | flags overdue first responses on A-07, A-11 | next tick |
| `quality.verify_observation_projection` | `0 5 * * 0` | week | compares observation counts with 15's submission counts per engagement; rebuilds missing rows | alert on any repaired row |

Cron jobs run from the `pantheons-jobs` Worker and call `/api/jobs/<job>` (ADR-0003); each run is recorded in `platform.job_runs`.

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| 15 Work Execution | in (events), sync queries both ways | `work.GetSubmissionForReview`, `work.GetItemContent`, `work.GetEngagementTimeStats`; 15 calls `GetOverlapPlan`, `GetGoldInjection`, `GetCeilingEligibility` | submissions, items, Work log totals (aggregate), plans | retry via outbox; overlap plan failure → 15 imports with 1 author and logs a coverage gap | — |
| 13 Labs | in | `labs.GetStandardVersion`, `labs.GetPinnedStandard`, `labs.GetSow`, `labs.GetProject` | clauses, scales, quality targets, exit criteria, phases | command fails closed (no clause validation → no issue saved) | — |
| 18 Standing | out (kernel) / in (events, queries) | `RecordDecision`, `AttachEvidence`; queries `standing.GetConflictRules()` and `standing.GetConflictExclusions(caseType, caseId)` used by `AssignSecondReferee`, which keeps its computed list on `challenges.conflict_exclusions` (`ComputeConflictExclusions` stays an 18 command, `35` R-085) | DRs, evidence, conflict rules | kernel failure aborts the command transaction; conflict query failure → assignment fails closed, clock continues, QA alert | — |
| 19 Record | in | `record.GetLevel` | level for Referee eligibility | fail closed (`LEVEL_TOO_LOW`) | — |
| 11 Profile | in | `profile.GetTaxonomy`, `profile.GetPseudonymousProfile` (batch), `profile.GetVerificationStatus`, `profile.GetCohortAttributes` | field tree, pseudonyms, cohort attributes | lab page section fails independently ("unavailable since hh:mm") | — |
| 14 Staffing | in | `staffing.ListReferralLinks` (conflicts), events | referral pairs, placements | conflict lookup failure → assignment deferred, clock continues, QA alert | — |
| 17 Pay | in | `pay.GetBriefPayStatus` (E-27 right rail) | paid minutes and amount for a brief | rail shows "pay status unavailable", never a guess | — |
| 20 Open Ledger | out (reporting views) / in (`GetLedgerFigure`) | `quality.rv_*` views | per-project agreement, accuracy, challenge counts | 20 keeps last frozen figure | — |
| 21 Delivery | out | `GetBatchQualitySummary`, `quality.agreement.computed` | batch quality section | datasheet waits; batch not marked ready without it | — |
| 22 Communications | out (events) | outbox | notifications (S-30, E-55) | 22's retries | Resend 100/day free cap: challenge and review notifications are in-app first; email per preferences (`02` row 9) |
| 25 Ops, T&S | out | `quality.investigation.finding_recorded` | findings, evidence IDs | outbox retry | — |
| 26 Platform | out (kernel) | clocks, `RegisterUpload`, `RecordAudit`, `getParameter`, job runs | SLA, files, audit, parameters | kernel failure aborts the command | — |
| Cloudflare Workflows and Cron (job runtime) | out | job port `/api/jobs/quality.*` | compute steps | step retry; previous snapshot shown | Included in Workers Paid: 500k steps/month; expected < 5k/month at 50 projects. CPU per invocation: Paid default 30 s (assumption, configurable to 5 min); each step is one project, split by scope if a project exceeds 50k items |
| Supabase Postgres | storage | — | ≈ 6 observation rows per submission | — | Pro trigger at DB > 350 MB (`02` row 5); `rating_observations` is the largest table; archive frozen quarters' observations to R2 as JSON lines (hash kept) when > 5M rows |
| Secret store (Doppler → Workers secrets) | in | `QUALITY_SAMPLING_KEY_V<n>` | HMAC keys | missing key → sampling falls back to π = 1 for all (fail closed toward more review) and alerts | Doppler free (`02` row 19) |
| Detector vendor or LLM (v1 only) | out | `AuthenticityDetectorPort` | rationale text of a flagged submission | off at MVP; when enabled, failure = no signal | ADR required; Anthropic API pricing `02` row 29; never decides (C8, C16) |

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| W-05 | Referee review mode | MVP | primary | `GetReviewWorkspace`, `GetChallenge` (challenge header) | `StartReview`, `RecordOwnVerdict`, `RaiseReviewIssue`, `UpdateDraftIssue`, `DeleteDraftIssue`, `ApproveSubmission`, `RequestRework`, `EscalateReview`, `DecideEscalatedReview`, `SubmitDoubleBlindReview`, `ResolveIssue`, `ReopenIssue`, `WithdrawIssue`, `ReplyToIssue`, `DecideChallenge`, `ReleaseReview`, `RecordAuthenticitySignal` |
| E-22 | Calibration round results | v1 (MVP summary in E-20) | primary | `GetCalibrationResults` | `StartCalibrationRound`, `SaveChallengeDraft`/`SubmitChallenge` (calibration reference) |
| E-26 | Review record | MVP | primary | `GetReviewRecord` | — |
| E-27 | Review detail and evidence | MVP | primary | `GetReviewDetail` (+ 17 `GetBriefPayStatus`) | `ReplyToIssue`, `AcceptIssue`, `MarkIssueAddressed`, `ReportIssueComment` |
| E-28 | Challenge a review | MVP | primary | `GetChallenge` | `SaveChallengeDraft`, `SubmitChallenge`, `WithdrawChallenge` |
| E-45 | Referee workspace entry | v1 | primary | `GetRefereeQueue` | `StartReview`, `StartCalibrationRound` (Referee), `DeclineChallengeAssignment`, `WithdrawRefereeQualification` |
| L-10 | Pilot / calibration batch | MVP | primary | `GetPilot` | `DecidePilot`, `ActOnReferenceDisagreement`, `AddGoldCandidate` (build reference verdicts) |
| L-11 | Quality dashboard | MVP | primary | `GetQualityDashboard`, `GetMethod` | export (report file via 26) |
| L-12 | Performance tables | v1 | primary | `GetPerformanceTables` | `RaiseLabIssue` ("Raise with Referee") |
| L-13 | Sample inspector | MVP | primary | `GetSample` | `RaiseLabIssue` (v1), `RecordAuthenticitySignal` (client flag) |
| L-14 | Issues and feedback to practitioners | v1 | primary | `ListLabIssues`, `GetLabIssue` | `RaiseLabIssue`, `ReplyToLabIssue`, `ReopenLabIssue` |
| L-23 | Ablation results | v2 | primary (deferred tables) | — (v2) | — (v2) |
| L-24 | Model-error findings | v2 | primary (deferred tables) | — (v2) | — (v2) |
| M-44 | Blind ablation request | v2 | primary (intake; MVP routes to M-43) | — | — (v2) |
| A-11 | QA overview | MVP | primary | `GetQaOverview` | `ComputeAgreement` (manual), `StartCeilingMeasurement` |
| A-12 | Referee management | v1 | primary | `GetRefereeRoster` | `ProposeRefereeQualification`, `QualifyReferee`, `SetRefereeStatus`, `AssignRefereeToProject`, `EndRefereeAssignment` |
| A-13 | Gold set manager | MVP | primary | `GetGoldSets` | `CreateGoldSet`, `DraftGoldSetVersion`, `AddGoldCandidate`, `AdjudicateGoldItem`, `PublishGoldSetVersion`, `FlagGoldDispute`, `RetireGoldItem` |
| A-14 | Review challenges queue | MVP | primary | `GetChallengeQueue`, `GetChallenge` | `AssignSecondReferee`, `DecideChallenge` |
| A-15 | Authenticity investigations | v1 | primary | `GetInvestigations` | `OpenInvestigation`, `LinkSignal`, `CloseSignal`, `RequestInvestigationAccount`, `RecordInvestigationAccount`, `RecordInvestigationFinding` |
| E-14 | Qualification result | MVP | contributes (12 primary) | `GetReviewOutcomesForAttempt`, `GetChallenge` | `SubmitChallenge` (qualification scope) |
| E-20 | Engagement onboarding wizard | MVP | contributes (14 primary): calibration step | `GetCalibrationResults` (summary) | `StartCalibrationRound` |
| E-35 | My Practice Record | MVP | contributes (19 primary) via `quality.review.approved`, `quality.challenge.decided`, `quality.referee.qualified` | — | — |
| L-04 | Project overview | MVP | contributes (13 primary) | `GetQualityHeadline` | — |
| L-06 | Workflow designer | v1 (MVP read-only) | contributes (13 primary): sampling inspector maths (§4.8.13) | `GetMethod`, review policy | `ActivateReviewPolicy` (on save) |
| L-16 | Delivery detail and datasheet | MVP | contributes (21 primary) | `GetBatchQualitySummary` | — |
| M-33 | The Referee Standard | MVP | contributes (23 primary): method text and, once live, distributions via 20 | `GetMethod` | — |

## 10. Invariants and edge cases

### 10.1 Invariants

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| Q-INV-1 | Every decisive review is made by a practitioner with an active Referee qualification in the item's field (or a disclosed parent-field fallback) and never by the author (C10, D-55) | domain guard in `StartReview`; DB check `referee_practitioner_id <> author_practitioner_id` | `quality.c10.referee_must_be_field_qualified` |
| Q-INV-2 | A challenge is decided only by its assigned second Referee, who is not the original Referee of any revision, not the author and not in `conflict_exclusions` (C10, X6) | domain; DR actor check | `quality.c10.second_referee_differs_and_is_unconflicted` |
| Q-INV-3 | `accepted` is terminal; nothing in this module reduces pay (C5, X3) | trigger `submission_assessments__accepted_terminal`; event catalogue review | `quality.c5.accepted_is_terminal` |
| Q-INV-4 | Reviews, issues, challenges and gold comparisons use the submission's pinned Standard version; an issue's clause belongs to it (C3, X2) | trigger `reviews__pin_matches_assessment`; domain clause check via 13 | `quality.c3.clause_must_belong_to_pinned_version` |
| Q-INV-5 | Every lab-facing or Ledger-bound agreement figure carries coefficient, CI method, n units, n raters, ceiling kind and method version, or an explicit non-reportable state (C16, C6) | NOT NULL columns; read-model contract tests | `quality.c16.lab_figure_has_ci_n_ceiling` |
| Q-INV-6 | Recomputing a snapshot from the same observations and method yields the same value and CI | seeded PRNG; freeze check | `quality.c6.agreement_run_is_reproducible` |
| Q-INV-7 | A non-decisive (double-blind) review never changes the author's assessment, Review record or pay, and is never shown to the author | DB check `is_decisive`; RLS `reviews__select__author` | `quality.double_blind_is_non_decisive` |
| Q-INV-8 | Only first revisions and blind Referee verdicts enter agreement statistics | `is_independent`, `is_first_revision` filters in the stats module | `quality.stats.independence_rules` |
| Q-INV-9 | A calibration outcome or a gold-based score is never lowered by a reference correction or retirement | `ReviseCalibrationResult` keeps `first_completed_outcome`; outcome = max | `quality.gold.retroactive_never_penalises` |
| Q-INV-10 | While D-09 = `never`, no gold item originates from a qualification submission | `AddGoldCandidate` guard | `quality.d09.qualification_answers_not_gold` |
| Q-INV-11 | A practitioner can read a reference verdict only for gold items already scored for them | RLS `gold_items__select__calibrated` | `quality.gold.no_reference_leak` |
| Q-INV-12 | Lab-facing responses contain no practitioner IDs, identities or per-person time; per-practitioner rows only with `practitioner_quality:read`, panel ≥ 5 and n ≥ 20 (C15, C20, X10, D-07) | query layer + contract tests + RLS | `quality.x10.lab_reads_pseudonymous_and_suppressed` |
| Q-INV-13 | This module never imposes a restriction, opens an account review or changes a level; `restriction_proposed` requires evidence standard AE-1 (C4, C16, AP4) | static import rule; domain guard | `quality.c4.module_never_restricts`, `quality.c16.restriction_proposal_requires_evidence_standard` |
| Q-INV-14 | An issue seen by the author is never deleted, only withdrawn with a reason; messages are append-only with visible edits | trigger; status machine | `quality.issues.never_deleted_after_seen` |
| Q-INV-15 | Rework rounds never exceed the policy cap; at the cap the review escalates | domain | `quality.rework.cap_escalates` |
| Q-INV-16 | Challenging never counts against the practitioner: challenge counts appear only in the practitioner's own E-26 summary and aggregate Ledger rates (C10) | no practitioner-scoped metric reads challenges except `GetReviewRecord` | `quality.c10.challenge_never_penalises` |
| Q-INV-17 | Sampling decisions are immutable and reproducible from the recorded draw and key version | trigger `submission_assessments__sampling_immutable` | `quality.sampling.immutable_and_reproducible` |
| Q-INV-18 | Item verdict versions are append-only; the current verdict is the highest version | append-only trigger; unique (item_id, version_no) | `quality.item_verdict.append_only` |
| Q-INV-19 | Every Referee, adjudication, ceiling and calibration activity runs in a paid work session (C1) | 15's `OpenReviewSession` on `quality.review.started`, `quality.challenge.assigned` and `quality.adjudication.assigned` (idempotent per `(review_kind, subject_id)`, `35` R-038); 17 accrues `review_time` from `work.work_session.closed`; reconciliation | `quality.c1.referee_work_has_work_session` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| Field with only one active Referee, who reviewed the work, and a challenge arrives | Parent-field Referee, then a Standards Author in the field, disclosed on E-28; clock keeps running; QA lead alerted | A-14 |
| Referee would request a third rework round with cap 2 | Converted to escalation `rework_cap_reached`; author sees "With a second Referee" | W-05, D-48 |
| Practitioner challenges an approved review (band "approaching") | Allowed; outcome can change band and Review record; acceptance and pay unchanged (C5) | E-27, E-28 |
| Challenge on a review whose item verdict was already delivered | Outcome writes a new item verdict version; 21 decides supersession; the lab sees a changed verdict, not who challenged | §4.4 |
| Practitioner submits a problem report after a review requested rework | Assessment `excluded`; issues closed as "brief reported"; rework time already logged is paid | W-08, W §0.11 |
| Standard release takes effect while a brief is in review | Review continues on the pinned version (grandfathered); new briefs use the new version; `post_release` stratum begins | C3, A-09 |
| Gold item leaked in a community post | `RetireGoldItem` (`leaked`); scores recalculated without it, never lowered | A-13 |
| Lab's reference verdict disagrees with all our adjudicators | Item `disputed`, excluded from practitioner scoring, L-14 thread with the lab; both values shown on A-13 | A-13, L-10 |
| Practitioner corrects a reference on E-22 and is right | Reference corrected in the next gold set version; their result recalculated; banner "corrected after your note" | E-22 |
| All authors on an overlap item agree but a Referee review requests rework for one | Assessment follows the review; item verdict waits for the reworked revision; agreement uses first revisions only, so the disagreement data stays honest | §4.8.3 |
| Scope has α not computable (everyone chose the same option) | Shown as "No variation in this scope", with P_o; never shown as 1.0 | §4.8.5 |
| Very high prevalence (95% of units "A is better") | `prevalence_flag`; AC1 shown alongside α with an explanation on the method card | §4.8.5 |
| Panel agreement significantly above the ceiling | `ceiling_status = above`; QA check for shared bias, leakage or herding; not presented as "better than experts" | §4.9.4, D-65 |
| No ceiling yet in a new project | Pooled ceiling if ≥ 3 comparable projects (labelled), else "Ceiling not yet measured; measurement scheduled for <date>"; external reference only as a labelled line | L-11, D-60 |
| Only detector signals on a practitioner | Investigation stuck at `needs_corroboration`; cannot propose restriction; may be cleared | A-15, C16 |
| Project policy allows grammar tools | Matching signals `suppressed`, kept for audit | A-15 |
| Referee has 3 overturned reviews in a week | `reversal_burst` flag; QA lead decides whether calibration is required; no automatic demotion | A-12, A-14 |
| Referee restricted (scope `referee`) mid-review | Open reviews released, time paid; qualification `suspended`; reinstated when lifted | 18, D-04 |
| Lab asks to see one practitioner's hours | Not available in L-12; auditor export only under D-07 via 13/26, logged in L-19 | L-12, D-07 |
| Small panel (< 5) on L-12 | Table hidden; distribution only, with the anonymity sentence | L-12 |
| Second Referee misses the SLA | Breach recorded, practitioner told with the committed new date, Ledger on-time rate reflects it | E-28, Ops §0.4 |
| Gold check served to a practitioner on a Protected item without opt-in | Prevented by 15's reservation guard (X12); `GetGoldInjection` only proposes items the practitioner may receive | C14 |
| Agreement job fails for a day | L-11 shows the last snapshot with its as-of time in `notice`; alert days counter does not advance on missing runs | L-11 states, AP13 |
| HMAC sampling key missing or rotated incorrectly | π = 1 for all submissions (more review, never less) and an alert | AP11 |
| Account deleted | Challenge statements, replies and analyses erased from `quality_texts`; pseudonymous rows and figures remain; frozen figures unchanged | D-08, `00` §8.4 |

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-1 | The blueprint labels agreement "κ" (L-11, A-11, M-33, LG-IAA). Method `AGR-1` uses Krippendorff's α as primary. Relabel UI and the Ledger definition as "agreement coefficient (α)", keeping κ only where Cohen's or Fleiss' κ is the statistic shown? | D-60, L-11, A-11, M-33, M-20 | Yes; Research confirms in D-60; 20 updates LG-IAA wording **Resolved by `35` R-013:** UI and LG-IAA say "agreement coefficient (α)"; κ only where Cohen's or Fleiss' κ is shown; D-60 changes the method only by a new method version (§4.8.4). | Yes (copy on L-11) |
| Q-2 | Additions to 03 vocabulary: `item_verdicts.how_reached` gains `single_author`; `reviews.decision` gains `not_accepted` (escalation and challenge kinds only); `challenges.subject_type` gains `calibration_reference`; new tables beyond 03 §3.7: `submission_assessments`, `challenge_points`, `referee_calibration_flags`, `pilot_criterion_results`, `reference_disagreement_actions`, `rating_observations`, `agreement_methods`, `ceiling_references`, `agreement_runs`, `quality_texts`, `lab_issue_items` | `03` §3.7, §5.3 | Amend 03 §3.7 entity list and glossary (`single_author`, "Expert ceiling" definition per §4.9) **Resolved by `35` R-012** (03 §3.7 and glossary amended by the `03` editor). | No |
| Q-3 | Events added beyond 03: published `quality.submission.not_accepted`, `quality.referee.status_changed`, `quality.gold_item.disputed`, `quality.calibration_round.issued`, `quality.reference_disagreement.acted`, `quality.quality_alert.raised`, `quality.ceiling_sample.requested`, `quality.method.published`; consumed `work.item.authored`, `work.brief.voided`, `work.work_session.closed`, `labs.project.phase_changed`, `standing.restriction.*`, `staffing.placement.ended`, `delivery.batch.prepared`, `platform.sla_clock.*`, `iam.account_deletion.completed` | `03` §3.7, `31` | Add to 03 and to the merged catalogue in `31_audit_ledger_events_jobs.md`; 15, 13, 21, 22 add the matching handlers **Resolved by `35` R-031, R-032:** `31` §3 is the registry; this module's §5.4 is normative for its subscriptions and §5.3's Consumers column is regenerated from subscriber registries. | No |
| Q-4 | 18's reason-code taxonomy has a `REVIEW` family but no families for Referee status, gold sets, pilots, authenticity findings or method changes | Ops §0.6, `18` | Add `REFEREE/*`, `GOLD/*`, `PILOT/*`, `AUTH/*`, `METHOD/*`, and `REVIEW/not_accepted` **Resolved by `35` R-112:** families become seeded rows of `standing.reason_code_families` (`REFEREE`, `GOLD`, `PILOT`, `METHOD`, `REVIEW` with `not_accepted`; authenticity findings use `FRAUD` or the seeded family 18 assigns). | Yes (DRs need codes) |
| Q-5 | Conflict exclusions: 18 owns `conflict_exclusions` and `ComputeConflictExclusions`, but that command is not a kernel command, so 16 cannot call it inside `AssignSecondReferee` | `03` §2.6, §3.9, Ops §0.5, X6 | Either make `ComputeConflictExclusions` a kernel command, or let 18 publish a pure rules query (`standing.GetConflictRules`) and keep the computed list on `challenges.conflict_exclusions` (current design) **Resolved by `35` R-085:** `ComputeConflictExclusions` stays an 18 command; 18 adds `standing.GetConflictRules()` and `standing.GetConflictExclusions(caseType, caseId)`; 16 keeps its computed list on `challenges.conflict_exclusions` and adds `ListRefereeRelationships`, `ListOpenChallenges` (§5.2, §8). | No (current design works) |
| Q-6 | Queries this module needs from other modules that 03 does not list: `work.GetSubmissionForReview`, `work.GetEngagementTimeStats`, `profile.GetCohortAttributes`, `staffing.ListReferralLinks`, `pay.GetBriefPayStatus`; and 15 must support brief role `ceiling_rater` and purposes `ceiling`, `realism`, `gold_check`, plus the `work.work_session.closed` payload carrying `subject_type`, `subject_id`, `focused_seconds` | `03` §3.6, §3.8, §3.2, §3.5 | Add to the owning modules' public surfaces **Resolved by `35` R-070, R-051:** the owners add the queries to their §5.2; 15 supports role `ceiling_rater` and purposes `ceiling`, `realism`, `gold_check`; `work.work_session.closed` carries `work_session_id`, `subject_type`, `subject_id`, `review_kind`, `engagement_id`, `lab_org_id`, `focused_seconds`, `credited_seconds`, `is_rework`, `closed_at`. | Yes (W-05, E-27) |
| Q-7 | Not-accepted work: is it paid? | D-26, E-27 | 16 emits `quality.submission.not_accepted` either way; 17 applies D-26 (recommendation: pay all submitted time except proven fraud) **Resolved by `35` R-039, R-101:** build default `pay.submitted_time_payable_policy = on_submission` (no money change on `not_accepted`); 15 `MarkBriefNotAccepted`, 17 applies the policy, 22 sends `quality.submission_not_accepted`; D-26 confirms and launch copy is gated until it does. | Yes (17) |
| Q-8 | May numeric agreement figures from one client's project contribute to a pooled ceiling or a published distribution used for another client? | D-60, D-64, C16, L-24 | Only with an SOW clause permitting aggregate methodology statistics; never content; pooled ceilings labelled; default off | No |
| Q-9 | Gold checks inside production: disclose the practice (not which briefs) in E-24 and M-11? Interaction with D-09 for client sets | D-09, D-65, C9, C16 | Disclose in policy; default rate 2%; paid like any brief Default adopted per `35` R-166 (D-09, D-65; copy stays `prelive` until A-27 signs). | Yes (copy) |
| Q-10 | Who are "experts" for the ceiling: Referees (current design) or an independent sample of panel-level practitioners? | D-60, L-11 open question 1 | Referee-level raters by default, labelled "Referee ceiling"; Research may add a panel-level ceiling as a second labelled figure Default adopted per `35` R-166 (D-60). | Yes (method) |
| Q-11 | L-14 has a response SLA timer but the SLA catalogue has no lab-issue clock | Ops §0.4, L-14 | Add `SLA-LAB-ISSUE` (first response, hours) in v1 with L-14; until then an operational parameter and at-risk list **Resolved by `35` R-136:** `SLA-LAB-ISSUE` is seeded for v1 in `31` §9.7. | No (v1) |
| Q-12 | How does a practitioner give their account in an authenticity investigation (no page exists), and when are they told an investigation exists? | D-04, D-06, A-15 | Template message with a reply route through 24 at v1; disclosure timing per D-04 Disclosure timing **resolved by `35` R-108** (`C4.investigation_disclosure_mode`, per case type; D-04 owns the values); the account route stays v1 with A-15. | No (v1, A-15) |
| Q-13 | Score-band scheme, band display at small n, and whether "Note" issues count in the Review record | D-61, D-62, E-26 | Four bands (below, approaching, meets, exceeds) as stored; band hidden below 5 reviews per period; notes do not affect band Default adopted per `35` R-166 (D-61, D-62). | Yes |
| Q-14 | Rework cap 2 or 3; Referee pay per review or hourly; review caps per day | D-48, D-34 | Cap 2; hourly through the Work log with caps per brief type as parameters **Resolved by `35` R-117:** hourly through `review` work sessions (R-038) with the C1 overrun cap per brief type; per-review cards remain a rate-method option; D-34 confirms. | Yes (D-34) |
| Q-15 | Referee naming and challenger pseudonymity | D-40 | `RF-` pseudonymous Referee IDs; the original Referee sees outcomes, not the challenger's name Default adopted per `35` R-166 (D-40). | Yes |
| Q-16 | Pilot size per brief type; minimum adjudicators per field; clients seeing our adjudication rationale | D-63 | 200 items, 3 authors; 2 adjudicators (3 for medicine and law); rationale shared for client sets only with consent | No |
| Q-17 | Individual reviews are not Decision Records (only `not_accepted`, challenge decisions, Referee status, gold publish and retire, pilot decisions, method changes and authenticity findings are). Confirm this reading of "consequential" | Ops §0.2, `00` §12.1 | Reviews are peer judgments with full evidence in this module, challengeable, and (with D-26) do not change pay; a DR per review would add volume without accountability gain **Resolved by `35` R-027:** confirmed; `00` §12.1 carries this list as its example. | No |
| Q-18 | Lab-internal reviewers as a workflow node | D-80, L-06, L-11 | Separate `rater_role`, reported separately, never pooled | No (v1) |
| Q-19 | Calibration learning versus herding: may practitioners see peers' calibration verdicts? | D-65, E-22 | Not at MVP; revisit with the `above` ceiling-status data | No |
| Q-20 | `GetReviewOutcomesForAttempt` does not answer what §5.2 says it answers, and 12 cannot grade a qualification without it. §5.2 lists it as "per-criterion bands, reasons, clauses, Referee roles for a qualification attempt" for 12's `IssueQualificationResult`; the published descriptor takes `{submissionIds}` and answers per-submission `decision`, `band`, `outcomeType` and `issues`. 12 holds no submission ids at that point and needs the criterion bands by brief with the Referee who gave them, to copy into `qualification_brief_grades.criterion_bands` (`12` §4.3 item 3, §5.2, the `CriterionBandsV1` column). Measured: every call from `modules/vetting/src/infra/upstream.ts` fails input validation inside 16 and `RecordQualificationGrade` refuses with `dependency`, so the qualification-grading path is closed. Underneath it, this module stores no per-criterion band on a review at all — `quality.reviews` has one overall `band`, and `criterion_key` appears only on `review_issues.anchor_kind`, `challenge_points` and `pilot_criterion_results`. | `12` §4.3, §5.2, `12` §2 `qualification_brief_grades`, E-14, A-03 | Two decisions, in order: whether a decisive review CAPTURES per-criterion bands (a schema and reviewer-surface change here, not a query change), and then the attempt-scoped shape to publish. Proposal: add `quality.review_criterion_bands` (review_id, criterion_key, band_code) written by the decisive review on a qualification brief, and publish an attempt-scoped overload reading it through the briefs of the attempt; keep the submission-scoped answer for its existing callers. Not built in this pass — a query cannot answer a fact nothing records. | Yes for qualification grading (E-14, A-03) |
| Q-21 | `GetRefereeEligibilityForField` answers a count where 12 asks about a person. §5.2 lists it for 12 and 19 as "count of active Referees per field (for capacity and letters)", and the implementation answers `{activeReferees}` accordingly. 12 needs "is THIS practitioner an active Referee in this field or its parent" to admit a grader (`AssignQualificationGrader`, `IssueQualificationResult`); today that fact is only inside the staff-facing `GetRefereeRoster`, which carries load caps, flags and challenge statistics that 12 may not read, so both call sites fail closed. | `12` §5.2, A-05, X10 | Proposal: publish a narrow `quality.GetRefereeEligibility({practitionerId, fieldId})` answering `{eligible, levelLabel}` from `quality.referee_qualifications` including the field's parent, and leave `GetRefereeEligibilityForField` as the capacity count it is documented to be. Two names, two questions — collapsing them is what produced the mismatch. | Yes for qualification grading |
