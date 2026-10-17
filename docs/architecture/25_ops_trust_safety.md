# 25 · Ops, Trust & Safety

*Module 25 · Code OTS · Schema `ops` · Owner: Ops (T&S lead, Welfare lead, commitment owners) · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 10 IAM (OHS: actor context, `CheckPermission`, `ListStaffGrants`; PL: `iam.unrecognised_sign_in.reported`, `iam.mfa_factor.removed`, `iam.account_deletion.completed`) · 11 PRF (PL: `profile.credential.forgery_suspected`, `profile.identity_verification.failed`, `profile.identity_verification.referred`, `profile.credential.discipline_flag_found`, `profile.credential.duplicate_detected`; OHS: `GetTaxonomy`) · 14 STF (PL: `staffing.offer_parity.flagged`) · 15 WRK (PL: `work.work_session.closed`, `work.problem_report.submitted`) · 16 QUA (C/S: `quality.investigation.finding_recorded`) · 17 PAY (OHS queries: `ListHoldsForCase`, `GetPayoutFingerprintMatches`; PL: `pay.payout_method.changed`) · 18 STD (OHS kernel: `RecordDecision`, `AttachEvidence`, `OpenAccountReview`, `ImposeRestriction`, `LiftRestriction`; 18 command `ComputeConflictExclusions` and queries `GetConflictExclusions`, `GetAccountReview`, `ListRestrictions`, `ListRecentDecisions`, `GetEvidenceVisibility`; PL: `standing.appeal.*`, `standing.account_review.opened`/`.decided`, `standing.restriction.imposed`/`.lifted`) · 20 LED (OHS: `GetCommitmentHealthTiles`, `GetLedgerFigure`; PL: `ledger.metric_computation.completed`) · 22 COM (OHS: `PreviewTemplate`; CF downstream of our events) · 23 CNT (OHS: `ListCopyGates`; PL: `content.copy_gate.changed`) · 26 PLT (SK: outbox, `RecordAudit`, SLA clock commands, `RegisterUpload`, idempotency, `GetConfig`, `IsUnderLegalHold`, `RecordDeletionReceipt`; query `ListAtRiskClocks`) · A-01 tiles read 17 `ListPayRuns`, `ListDisputesAndHolds`, 12 `GetApplicantQueue`, 18 `ListRecentDecisions` through queries, never events (`35` R-035) |
| Depended on by (downstream) | 15 WRK (sync `GetExposureAllowance`; `ops.protected.*`, `ops.protective_lock.applied`/`.released`) · 14 STF (`ops.protected.opted_in`, `.settings_changed`, `.stepped_away`) · 17 PAY (`ops.case.fraud_finding_recorded` is the only forfeiture gateway; `ops.case.fraud_finding_reversed`, `ops.protective_lock.applied`/`.released`, `ops.welfare_request.referred` (v1), `ops.case.closed`, `ops.commitment.parameter_changed`) · 10 IAM (`ops.protective_lock.*`) · 24 SUP (`ops.signal.recorded`, `ops.welfare_request.opened` with `origin`, `35` R-162) · 22 COM (catalogue types for `ops.protective_lock.applied`, `ops.welfare_request.acknowledged`, `ops.enforcement_test.failed`) · 18 STD (restrictions arrive through kernel calls made by `ApproveRestriction`) · 23 CNT (`GetCommitmentStatus`, `ops.commitment.claimability_changed`) · 20 LED (parameter changes become method notes; register summary v1) · 26 PLT (promise-clock targets resolve to commitment parameters) · every module (`getParameter`, the separation-of-duties policy exported as a pure policy from `@pantheons/contracts/ops`, `35` R-145) · 10 exporter and eraser registries (`ops.ExportPractitionerData`, `ops.on_account_deleted`, `35` R-124, R-125) |
| Commitments enforced | **C4** no restriction leaves a case without specific reasons, evidence, least-restrictive scope, a review route and two-person approval · **C5** a two-person fraud finding is the only gateway to forfeiting held pay · **C9** the signal-input catalogue makes spyware inputs unrepresentable in a rule · **C14** opt-in, exposure caps enforced at reservation, step-away without penalty, `SLA-WELFARE` · **C15** welfare data minimal, separated, never individually visible to delivery leads; breach-notice windows are parameters (`C15.breach_notice_hours`, `C16.lab_breach_notice_hours`, D-84, `35` R-131) · **C16** detector-only evidence cannot advance a case · **C1–C22** (AP1) no commitment is claimable without owner, policy, passing enforcement tests, live metric, set parameters and sign-offs · **C12** (v2) moderation removals cite a published rule and are logged publicly |
| Blueprint pages | Primary: A-01, A-21, A-22, A-23, A-27, A-28, E-56 · Contributes: M-07, M-11, M-17, M-20, E-04, E-41, E-50, E-53, W-01, W-08, A-15, A-19, A-24, A-25, A-26, A-29, all commitment-gated copy |
| Decisions referenced | D-04, D-05, D-06, D-08, D-16, D-17, D-19, D-28, D-30, D-39, D-40, D-43, D-47, D-49, D-53, D-54, D-58, D-64, D-66, D-73, D-80 |

## 1. Purpose

This module holds the integrity and governance work that sits around, but is not itself, a practitioner's Decision Record. It turns **signals** (rule outputs, reports, escalations) into **T&S cases** with an evidence locker and structured findings, and only a case can propose a restriction, which a second person approves; the approval calls Standing's kernel commands (18), so the practitioner-facing account review, restriction and DR are written atomically there. It owns the **fraud finding**, the single exception to C5, and the **protective lock** for account takeover. It runs **Protected Assignments** (C14): consents, exposure caps checked before a brief is reserved, step-away without penalty, welfare requests and counselling referrals. It owns the **Commitment Register** (A-27): every commitment's version, owner, enforcing controls and their test results, its **parameters** (every "N" value, read by all modules through `getParameter`), sign-offs and claimability, which switches gated copy (23). It assembles the **ops queue overview** (A-01) from SLA clocks, and (v2) Open Floor moderation.

It does not own Decision Records, evidence items, reason codes, conflict exclusions, account reviews, restrictions or appeals (18 `18_standing_appeals.md`); staff grants and break-glass (10 `10_identity_access.md`); authenticity signals and investigations on submissions (16 `16_quality.md`); holds and forfeiture mechanics (17 `17_pay_payouts.md`); the Work log (15 `15_work_execution.md`); SLA clock mechanics (26 `26_platform.md`); copy gates and page content (23 `23_content_benchmarks.md`); or Ledger figures (20 `20_open_ledger.md`).

### 1.1 Responsibilities
- Signal intake from rules, reports, staff and other modules' events; triage, dismissal with a DR, attachment to cases.
- **Detection that respects the no-spyware stance**: every T&S rule declares its inputs, and every input must be in the signal-input catalogue with C9 class `allowed` (or `disclosure_required` and listed on M-11). Forbidden inputs (screen, webcam, audio, keystrokes, pointer, clipboard, other tabs, device fingerprinting) are seeded as `forbidden` so a rule that names them fails validation.
- T&S cases (A-21, A-22): assignment with conflict exclusions, evidence locker links, structured findings, the practitioner's account (requested, received or waived with Legal approval), proposed actions with the mandatory preview checklist, two-person approval, closure with outcome.
- Fraud findings: proposal, approval by Legal or T&S lead, reversal when an appeal overturns.
- Protective locks on account takeover: notify within `C4.protective_lock_notify_minutes`, human review within `C4.protective_lock_review_business_days`.
- Protected Assignments: consent ledger, categories, personal caps, engagement cap overrides (only downward), exposure counters, `GetExposureAllowance` for 15's reservation guard, step-away, welfare requests (`SLA-WELFARE`), counselling referrals, the quarterly no-penalty audit.
- The Commitment Register: commitments, versions, enforcement controls, CI and production probe results, parameters (versioned, effective-dated), sign-offs, claimability state machine, auto-revocation on objective control failure, staffing sufficiency for two-person controls (K4, D-73).
- The separation-of-duties policy catalogue (Ops §0.5) as a pure, versioned function exported for every module, with its enforcement tests registered here.
- The ops queue overview projection (A-01), "Open next item", and the weekly QA-of-ops decision sample.
- Open Floor moderation reports and actions (v2, C12).

### 1.2 Out of scope
- Writing DRs, evidence, account reviews, restrictions, appeals, remedies, Standing status: **18** (called through kernel commands only).
- Computing conflict exclusions: **18** `ComputeConflictExclusions` (we call it and display the result).
- Staff grants, access reviews, break-glass, session revocation: **10** (we consume `iam.break_glass.invoked`, `iam.staff_access.*`).
- Authenticity signals and investigations on submissions, the A-15 evidence-standard checklist: **16** (we receive `quality.investigation.finding_recorded` with outcome `restriction_proposed`).
- Creating, releasing and forfeiting holds: **17** (`CreateHold`, `ForfeitHeldLines` check our fraud finding).
- Work log capture, brief reservation, the exposure guard's call site: **15**.
- SLA clock storage, business calendars, breach explanations: **26**.
- Copy-gate strings and their rendering: **23**. Template rendering and sending: **22**.
- Ending an engagement at a client's request: **14** (A-10), never a T&S case.

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C4 Reasons and Review | `ApproveRestriction` refuses unless: ≥ 1 active finding, each with ≥ 1 linked evidence item that is not a rule output; reasoning ≥ `ops.min_reasoning_chars`; scope is the narrowest or carries a least-restrictive rationale; interim scope in `C4.permitted_interim_scopes`; practitioner's account received, window elapsed or waived by Legal; preview checklist all pass; approver ≠ proposer and neither excluded. Then 18's `OpenAccountReview` + `ImposeRestriction` run in the same transaction | `ops.c4.restriction_requires_evidence_reasoning_review_route`, `ops.c4.two_person_restriction`, `ops.c4.no_automated_restriction` | LG removals, appeals, outcomes; appeal SLA (via 18) |
| C4 (protective lock) | A lock can only be applied by a human (staff on confirmed takeover) or the practitioner themself; notify and review clocks start in the same transaction; the reviewer must differ from the applier | `ops.c4.protective_lock_human_review` | LG protective locks reviewed on time |
| C5 Paid in Full | Only an `approved` fraud finding emits `ops.case.fraud_finding_recorded`; approval needs a different person holding a role in `C5.fraud_approver_roles`, an open account review, the practitioner's account or elapsed window, and named pay lines | `ops.c5.fraud_finding_two_person`, `ops.c5.forfeit_requires_fraud_finding` (with 17) | LG on-time payment rate; held pay released vs forfeited |
| C9 Output, Not Keystrokes | `ts_rules.inputs` validated by trigger against `signal_input_catalogue`; `forbidden` inputs rejected; `disclosure_required` inputs rejected unless `disclosed_on_m11_version` is set | `ops.c9.rule_inputs_allowed_only`, `ops.c9.forbidden_inputs_seeded` | LG proctored briefs (via 15/13); none here |
| C14 Protected Assignments | `GetExposureAllowance` returns `allowed = false` without a current opt-in for the category or when logged + in-flight estimate exceeds the effective cap; engagement overrides can only lower the cap (DB check against the parameter); step-away writes no DR and emits no Standing, level or matching penalty event; `SLA-WELFARE` started on every welfare request | `ops.c14.cap_blocks_reservation`, `ops.c14.opt_in_required`, `ops.c14.override_only_lowers`, `ops.c14.step_away_no_penalty` | LG exposure vs cap; step-away rate; welfare acknowledgement on time |
| C15 Your Data Stays Yours | Welfare tables readable individually only with `welfare:read_individual` (Welfare lead); delivery leads get suppressed aggregates (n ≥ `ops.welfare_small_n`) | `ops.c15.welfare_individual_rls` | — |
| C16 Referee Standard (authenticity) | Case type `undisclosed_ai_use` needs ≥ 2 independent signals with ≥ 1 non-detector, plus a written human analysis finding, before `ProposeRestriction` | `ops.c16.detector_only_cannot_advance` | LG authenticity overturn rate (via 16) |
| C1–C22 (AP1, D-73) | Copy goes live only at `claimed`, which is a human announce decision; `claimable` means "ready to announce" (`35` R-116). Claimability becomes `claimable` only when owner set, effective version, all required controls have a passing production probe and CI result within `ops.enforcement_result_max_age_days`, metric live in 20, every parameter key approved, Ops/Legal/Finance sign-offs by ≥ `ops.signoff_min_distinct_people` people, and (two-person commitments) ≥ `ops.two_person_min_eligible_humans` eligible people per control, counting external contracted staff accounts (`iam.staff_members.is_external = true`, `35` R-087) | `ops.register.claimability_gate`, `ops.register.auto_revoke_on_failed_probe`, `ops.register.staffing_sufficiency` | LG commitments claimable vs claimed (internal; public v1, D-64) |
| C6 Open Ledger | Every approved parameter change emits `ops.commitment.parameter_changed`; 20 shows it as a method note on M-20 | `ops.c6.parameter_change_method_note` | — |
| C12 Open Floor (v2) | `DecideModerationReport` with action `remove` requires a rule in (legal, safety, confidentiality, harassment), a conflict check, and publishes a log entry | `ops.c12.removal_requires_rule` | LG removal rate by rule (v2) |

---

## 2. Entities

### 2.1 Entity-relationship diagrams

Split into four diagrams. Entities owned by other modules are shown only as reference boxes with their key, and are not redefined here.

**2.1.1 Signals, rules and the no-spyware input catalogue**

```mermaid
erDiagram
  SIGNAL_INPUT_CATALOGUE ||--o{ TS_RULE_INPUTS : "classifies"
  TS_RULES ||--|{ TS_RULE_INPUTS : "declares"
  TS_RULES ||--o{ TS_SIGNALS : "emits"
  TS_SIGNALS }o--o| TS_CASES : "triaged into"
  TS_CASES ||--o{ CASE_SIGNALS : "groups"
  TS_SIGNALS ||--o| CASE_SIGNALS : "attached as"
  SIGNAL_INPUT_CATALOGUE {
    uuid id PK
    text input_key UK "e.g. work_log.focus_events"
    text source_module "owning module schema"
    text c9_class "allowed disclosure_required forbidden"
    text disclosed_on_m11_version "policy version that lists it"
    text decision_ref "D-06 where pending"
  }
  TS_RULES {
    uuid id PK
    text rule_key "stable key"
    int version_no "unique with rule_key"
    text status "draft active retired"
    text signal_type "what it suggests"
    text severity_default "low medium high critical"
    jsonb params "thresholds, versioned schema"
  }
  TS_RULE_INPUTS {
    uuid id PK
    uuid rule_id FK
    text input_key FK "must exist in catalogue"
  }
  TS_SIGNALS {
    uuid id PK
    text source_kind "rule report staff module_event"
    uuid rule_id FK "null unless rule"
    uuid subject_practitioner_id "global practitioner"
    uuid lab_org_id "nullable tenant scope"
    text signal_type "see column table"
    text severity "low medium high critical"
    text status "new triaged_to_case dismissed merged"
    text dedupe_key UK "idempotent intake"
  }
  TS_CASES {
    uuid id PK
    text ref UK "TS-XXXXXX"
  }
  CASE_SIGNALS {
    uuid id PK
    uuid case_id FK
    uuid signal_id FK
  }
```

**2.1.2 Cases, findings, proposals and fraud findings**

```mermaid
erDiagram
  TS_CASES ||--o{ CASE_FINDINGS : "records"
  TS_CASES ||--o{ CASE_EVIDENCE_LINKS : "locker"
  CASE_FINDINGS ||--o{ CASE_EVIDENCE_LINKS : "supported by"
  EVIDENCE_ITEM ||--o{ CASE_EVIDENCE_LINKS : "18 owns"
  TS_CASES ||--o{ PROPOSED_ACTIONS : "proposes"
  TS_CASES ||--o{ FRAUD_FINDINGS : "may find"
  TS_CASES ||--o{ CASE_TEXTS : "erasable text"
  PROPOSED_ACTIONS }o--o| ACCOUNT_REVIEW : "opens in 18"
  PROPOSED_ACTIONS }o--o| RESTRICTION : "imposes in 18"
  DECISION_RECORD ||--o{ PROPOSED_ACTIONS : "18 owns"
  DECISION_RECORD ||--o{ FRAUD_FINDINGS : "18 owns"
  TS_CASES {
    uuid id PK
    text ref UK "TS-XXXXXX staff only"
    text case_type "fraud impersonation account_sharing undisclosed_ai_use confidentiality harassment"
    text stage "investigating restriction_proposed notice_sent under_review closed"
    uuid subject_practitioner_id "one subject per case"
    uuid lab_org_id "nullable tenant scope"
    uuid case_group_id "links multi-party cases"
    uuid assigned_investigator_id "staff user"
    text account_request_status "not_requested requested received waived"
    uuid account_review_id "18 account review"
    text outcome "set at close"
    int lock_version "optimistic concurrency"
  }
  CASE_FINDINGS {
    uuid id PK
    uuid case_id FK
    int finding_no "per case"
    text kind "assert withdraw"
    uuid supersedes_finding_id FK "for withdraw"
    text rule_ref_kind "agreement_clause community_rule engagement_policy standard_clause"
    text rule_ref "clause code"
    text statement_sha256 "text in case_texts"
  }
  CASE_EVIDENCE_LINKS {
    uuid id PK
    uuid case_id FK
    uuid finding_id FK "nullable"
    uuid evidence_item_id "18 evidence item"
    text evidence_role "rule_output corroborating primary practitioner_account analysis"
    bool is_detector_output "detector or similarity score"
    text action "link unlink"
  }
  CASE_TEXTS {
    char sha256 PK "hash of text"
    text body "erasable, pii direct"
  }
  PROPOSED_ACTIONS {
    uuid id PK
    uuid case_id FK
    int version_no "per case"
    text status "draft proposed approved rejected withdrawn superseded"
    text restriction_scope "engagement new_briefs referee account"
    bool is_interim "D-04 list"
    text pay_effect "none hold_lines fraud_finding_required"
    uuid proposed_by "staff"
    uuid approved_by "staff, differs"
    uuid decision_dr_id "18 DR"
  }
  FRAUD_FINDINGS {
    uuid id PK
    uuid case_id FK
    text status "proposed approved rejected withdrawn reversed"
    bigint amount_minor "named lines total"
    char currency "ISO 4217"
    uuid proposed_by "staff"
    uuid approved_by "legal or ts lead"
    uuid dr_id "18 DR on approval"
  }
  EVIDENCE_ITEM {
    uuid id PK "18 standing.evidence_items"
  }
  ACCOUNT_REVIEW {
    uuid id PK "18 standing.account_reviews"
  }
  RESTRICTION {
    uuid id PK "18 standing.restrictions"
  }
  DECISION_RECORD {
    uuid id PK "18 standing.decision_records"
  }
```

**2.1.3 Protective locks and Protected Assignments**

```mermaid
erDiagram
  PRACTITIONER ||--o{ PROTECTIVE_LOCKS : "protected by"
  PRACTITIONER ||--o{ PROTECTED_CONSENTS : "consents"
  PROTECTED_CATEGORIES ||--o{ EXPOSURE_CAP_OVERRIDES : "caps"
  PRACTITIONER ||--o{ EXPOSURE_SESSION_ENTRIES : "accrues"
  EXPOSURE_SESSION_ENTRIES }o--|| EXPOSURE_COUNTERS : "summed into"
  PRACTITIONER ||--o{ WELFARE_REQUESTS : "raises"
  WELFARE_REQUESTS ||--o{ COUNSELLING_REFERRALS : "leads to"
  NO_PENALTY_AUDITS ||--o{ PROTECTED_CATEGORIES : "covers"
  PRACTITIONER {
    uuid id PK "11 profile.practitioners"
  }
  PROTECTIVE_LOCKS {
    uuid id PK
    uuid practitioner_id "global"
    text trigger "self_report staff_confirmed_takeover"
    text status "active confirmed released"
    uuid applied_by "practitioner user or staff"
    uuid reviewed_by "differs from applied_by"
    uuid notify_clock_id "SLA-LOCK-NOTIFY"
    uuid review_clock_id "SLA-LOCK-REVIEW"
  }
  PROTECTED_CONSENTS {
    uuid id PK
    uuid practitioner_id "global"
    int version_no "per practitioner"
    text action "opt_in update step_away"
    text status "opted_in stepped_away"
    text categories "array of category keys"
    int personal_weekly_cap_seconds "nullable, lower only"
    bool warn_before_each "toggle"
  }
  PROTECTED_CATEGORIES {
    uuid id PK
    text category_key UK "e.g. graphic_medical"
    text severity "moderate high severe"
    text status "active retired"
  }
  EXPOSURE_CAP_OVERRIDES {
    uuid id PK
    uuid engagement_id "13 engagement"
    uuid lab_org_id "tenant"
    text category_key FK
    int weekly_cap_seconds "le C14 default"
    text status "proposed approved superseded rejected"
  }
  EXPOSURE_SESSION_ENTRIES {
    uuid id PK
    uuid work_session_id UK "15 work session"
    uuid practitioner_id "global"
    int focused_seconds "from Work log"
    date exposure_on "practitioner local day"
  }
  EXPOSURE_COUNTERS {
    uuid id PK
    uuid practitioner_id "global"
    date exposure_on "unique with practitioner"
    int exposure_seconds "projection"
  }
  WELFARE_REQUESTS {
    uuid id PK
    text ref UK "WF-XXXXXX"
    uuid practitioner_id "global"
    text kind "step_away counselling harmful_content_report talk_to_someone"
    text status "open acknowledged referred closed"
    uuid sla_clock_id "SLA-WELFARE"
  }
  COUNSELLING_REFERRALS {
    uuid id PK
    uuid welfare_request_id FK
    text status "referred declined_by_practitioner provider_unavailable"
    int sessions_offered "C14 parameter"
  }
  NO_PENALTY_AUDITS {
    uuid id PK
    date period_start_on "quarter"
    text result "no_difference difference_found insufficient_n"
  }
```

**2.1.4 Commitment Register, queues and moderation**

```mermaid
erDiagram
  COMMITMENTS ||--|{ COMMITMENT_VERSIONS : "versioned as"
  COMMITMENTS ||--o{ ENFORCEMENT_CONTROLS : "enforced by"
  ENFORCEMENT_CONTROLS ||--o{ ENFORCEMENT_TEST_RESULTS : "proven by"
  COMMITMENTS ||--o{ COMMITMENT_PARAMETERS : "parameterised by"
  COMMITMENT_VERSIONS ||--o{ COMMITMENT_SIGNOFFS : "signed as"
  COMMITMENTS ||--o{ COMMITMENT_STATUS_EVENTS : "history"
  COMMITMENTS ||--o{ COMMITMENT_CLAIMS : "claimed on"
  QUEUE_DEFINITIONS ||--o{ QUEUE_ITEMS : "lists"
  DECISION_SAMPLES ||--|{ DECISION_SAMPLE_ITEMS : "contains"
  MODERATION_REPORTS ||--o| MODERATION_ACTIONS : "decided by"
  COMMITMENTS {
    uuid id PK
    text code UK "C1 to C22"
    text claimability "not_claimable claimable claimed revoked"
    uuid owner_staff_id "named owner"
    uuid current_version_id FK "effective version"
  }
  COMMITMENT_VERSIONS {
    uuid id PK
    uuid commitment_id FK
    int version_no "per commitment"
    text status "draft in_signoff effective superseded"
    text policy_sha256 "hash of policy text"
  }
  ENFORCEMENT_CONTROLS {
    uuid id PK
    text control_key UK "e.g. C4.restriction_requires_evidence"
    text test_name UK "named test"
    text enforcing_module "schema"
    bool is_required_for_claim "gate"
  }
  ENFORCEMENT_TEST_RESULTS {
    uuid id PK
    uuid control_id FK
    text environment "ci staging production"
    text outcome "pass fail error skipped"
    text commit_sha "git sha"
  }
  COMMITMENT_PARAMETERS {
    uuid id PK
    text param_key "e.g. C4.appeal_sla_business_days"
    int version_no "unique with key"
    jsonb value "typed by value_type"
    text status "proposed approved rejected withdrawn"
    timestamptz effective_from "effective-at reads"
  }
  COMMITMENT_SIGNOFFS {
    uuid id PK
    uuid commitment_version_id FK
    text function "ops legal finance"
    text action "sign withdraw"
    uuid signer_id "staff"
    text parameter_set_sha256 "params at signing"
  }
  COMMITMENT_STATUS_EVENTS {
    uuid id PK
    uuid commitment_id FK
    text from_status "claimability"
    text to_status "claimability"
    text event_kind "why it moved"
  }
  COMMITMENT_CLAIMS {
    uuid id PK
    uuid commitment_id FK
    text copy_gate_key "23 copy gate"
    bool is_live_variant "rendering live copy"
  }
  QUEUE_DEFINITIONS {
    uuid id PK
    text queue_key UK "e.g. appeals"
    text page_id "A-xx"
    text permission "to see the queue"
  }
  QUEUE_ITEMS {
    uuid id PK
    text queue_key FK
    uuid sla_clock_id UK "26 clock"
    text state "open at_risk breached done"
    timestamptz due_at "from clock"
  }
  DECISION_SAMPLES {
    uuid id PK
    uuid drawn_by "lead"
  }
  DECISION_SAMPLE_ITEMS {
    uuid id PK
    uuid decision_record_id "18 DR"
    text verdict "sound concern reversal_recommended"
  }
  MODERATION_REPORTS {
    uuid id PK
    text status "v2 open decided"
  }
  MODERATION_ACTIONS {
    uuid id PK
    text action "v2 keep keep_and_respond remove redact"
  }
```

### 2.2 Tables

Common to every table unless stated: RLS enabled and forced (§6.2); mutable tables carry `created_at timestamptz not null default now()`, `created_by uuid not null`, `updated_at timestamptz not null default now()`, `updated_by uuid not null`, `lock_version int not null default 0`; append-only tables carry `recorded_at timestamptz not null default now()`, `recorded_by uuid not null` and trigger `<table>__append_only` calling `platform.forbid_mutation()`. `created_by` / `recorded_by` / `*_by` columns hold `iam.users.id` (staff, practitioner or the system user for jobs). Staff-facing text that may contain personal data is stored by hash in `ops.case_texts` (§8.4 of `00`). New typed prefixes and reference codes are listed in §2.3 for registration in `00_conventions.md` §3.

#### 2.2.1 `ops.signal_input_catalogue`

What a T&S rule may read. One row per input; forbidden inputs are seeded explicitly so they are rejected by name. Class: reference data (mutable, every change audited and a DR `COMMIT/monitoring_input`). Scope: staff-only, public summary rendered on M-11. Retention: permanent.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | |
| input_key | text | no | `uq_signal_input_catalogue__input_key`, `ck_…__key ~ '^[a-z_]+\.[a-z_]+$'` | e.g. `work_log.focus_events`, `auth.sign_in_region` |
| source_module | text | no | check in module schema list | Owning module whose query provides it |
| source_query | text | yes | | e.g. `work.GetWorkLog`, `iam.GetSecurityEvents` |
| description_key | text | no | | i18n key; plain description for M-11 |
| c9_class | text | no | check in (`allowed`,`disclosure_required`,`forbidden`) | |
| disclosed_on_m11_version | text | yes | required when `disclosure_required` and any active rule uses it (trigger) | M-11 policy version that lists the input |
| decision_ref | text | yes | | e.g. `D-06` for paste events |
| retention_category | text | no | | Joins `platform.retention_policies` (D-08) |
| is_active | boolean | no | default true | |
| + mutable audit columns | | | | |

Seed (initial version, MVP):

| input_key | c9_class | Source | Note |
|---|---|---|---|
| `work_log.session_intervals` | allowed | 15 | Open, focus, pause, hold, submit timestamps already collected for pay (W §0.4) |
| `work.submission_text_similarity` | allowed | 16/15 | Output-level comparison between submissions on the same item family |
| `auth.sign_in_events` | allowed | 10 | Time, coarse region, user-agent family, MFA factor; collected for account security |
| `auth.concurrent_sessions` | allowed | 10 | Count and coarse region of active sessions |
| `pay.payout_destination_fingerprint` | allowed | 17 | Provider-supplied destination fingerprint equality only, never the account number |
| `profile.identity_verification_result` | allowed | 11 | Provider result and duplicate-document flag |
| `profile.credential_verification_result` | allowed | 11 | Registry mismatch, forgery suspected |
| `reports.conduct_report` | allowed | 24/25 | A person's report |
| `quality.investigation_finding` | allowed | 16 | Human finding from A-15 |
| `work.paste_event_count` | disclosure_required | 15 | Count only, never content; usable only if D-06 keeps it and M-11 lists it (W-04 open question 1) |
| `screen.capture`, `screen.screenshot`, `media.webcam`, `media.microphone`, `input.keystrokes`, `input.keystroke_timing`, `input.pointer_movement`, `input.clipboard_content`, `browser.other_tabs`, `device.installed_apps`, `device.fingerprint_canvas`, `location.precise` | forbidden | — | C9, W §0.4 "What it never collects", M-11 table |

Indexes: `uq_signal_input_catalogue__input_key`; `ix_signal_input_catalogue__c9_class`. PII: none.

#### 2.2.2 `ops.ts_rules`

Versioned rule definitions. A rule produces signals only (AP4). Class: versioned document (mutable while `draft`; immutable from `active`). Scope: staff-only. Retention: permanent (rule precision is a Ledger input).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `tsr` |
| rule_key | text | no | `uq_ts_rules__rule_key_version_no (rule_key, version_no)` | e.g. `overlapping_focus_intervals` |
| version_no | int | no | check > 0 | |
| status | text | no | check in (`draft`,`active`,`retired`) | |
| signal_type | text | no | check in `ts_signals.signal_type` values | |
| severity_default | text | no | check in (`low`,`medium`,`high`,`critical`) | |
| detector_kind | text | no | check in (`heuristic`,`similarity`,`provider_flag`,`threshold`) | `similarity` outputs count as detector outputs (C16) |
| description_key | text | no | | i18n |
| params | jsonb | no | | Thresholds |
| params_schema_version | int | no | | zod schema per rule_key |
| evaluation_mode | text | no | check in (`event`,`batch`) | Event-driven or batch job |
| activated_at | timestamptz | yes | | |
| activated_by | uuid | yes | | `ts_lead` |
| retired_at | timestamptz | yes | | |
| + mutable audit columns | | | | |

Child table `ops.ts_rule_inputs` (append-only with the rule version; `id`, `rule_id uuid not null references ops.ts_rules`, `input_key text not null references ops.signal_input_catalogue (input_key)`, `uq_ts_rule_inputs__rule_id_input_key`).

Triggers: `ts_rules__immutable_after_draft` (blocks column changes except `status`, `retired_at` once `active`); `ts_rules__inputs_allowed` (on transition to `active`: every input is `allowed`, or `disclosure_required` with `disclosed_on_m11_version` not null; any `forbidden` input raises `OPS.RULE_INPUT_FORBIDDEN`). Indexes: `ix_ts_rules__status`; partial unique `uq_ts_rules__one_active_per_key (rule_key) where status = 'active'`.

#### 2.2.3 `ops.ts_signals`

Untriaged integrity indicators. Class: mutable aggregate (status only; signal facts immutable by trigger). Scope: staff-only, tenant-scoped when `lab_org_id` set. Retention: `ts_signal` category (provisional 2 years after closure of linked case, 180 days if dismissed, `is_provisional = true` until D-08, `35` R-132).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `tss` |
| source_kind | text | no | check in (`rule`,`report`,`staff`,`module_event`) | |
| rule_id | uuid | yes | FK `ops.ts_rules`; `ck_ts_signals__rule_source (source_kind <> 'rule' or rule_id is not null)` | |
| source_event_id | uuid | yes | | Outbox event that produced it (module_event) |
| source_ref | text | yes | | e.g. `qinv_…` from 16, `crd_…` from 11 |
| signal_type | text | no | check in (`identity_mismatch`,`account_sharing`,`payout_anomaly`,`impersonation_report`,`harassment_report`,`confidentiality_report`,`authenticity_escalation`,`credential_forgery`,`overlapping_work_sessions`,`takeover_suspected`,`other_report`) | |
| severity | text | no | check in (`low`,`medium`,`high`,`critical`) | |
| subject_practitioner_id | uuid | no | | `pii:indirect` |
| lab_org_id | uuid | yes | | Tenant scope for staff access |
| reporter_kind | text | yes | check in (`practitioner`,`lab_member`,`staff`,`public`) | |
| reporter_user_id | uuid | yes | | `pii:direct`; masked; auto-redaction reason on harassment (A-22 edge) |
| report_text | text | yes | check char_length ≤ 5000 | `pii:direct`; erasable by retention |
| facts | jsonb | no | default '{}' | Rule output facts (IDs, counts, intervals); no free text |
| facts_schema_version | int | no | | |
| detected_at | timestamptz | no | | |
| status | text | no | check in (`new`,`triaged_to_case`,`dismissed`,`merged`) | |
| case_id | uuid | yes | FK `ops.ts_cases` | Set on triage |
| merged_into_signal_id | uuid | yes | FK self | |
| dismissed_reason_code | text | yes | | `TS-SIGNAL/*` from 18 |
| dismissed_dr_id | uuid | yes | | 18 DR |
| dedupe_key | text | no | `uq_ts_signals__dedupe_key` | `<rule_key>:<subject>:<window>` or source event ID |
| + mutable audit columns | | | | |

Indexes: `ix_ts_signals__status_severity_detected_at`; `ix_ts_signals__subject_practitioner_id`; `ix_ts_signals__case_id`; `ix_ts_signals__lab_org_id`. Trigger `ts_signals__facts_immutable`.

#### 2.2.4 `ops.ts_cases`

The internal integrity investigation (glossary "T&S case"). Practitioners never see it; they see the resulting account review (18). Class: mutable aggregate. Scope: staff-only, tenant-scoped when `lab_org_id` set. Retention: `ts_case` (provisional 2 years after closure, `35` R-132); a case with an approved fraud finding follows `pay_tax_records` instead, so it is kept as long as the finding it cites (`35` R-129; D-08).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `cas` |
| ref | text | no | `uq_ts_cases__ref`, format `TS-<6 Crockford>` | Staff-only reference |
| case_type | text | no | check in (`fraud`,`impersonation`,`account_sharing`,`undisclosed_ai_use`,`confidentiality`,`harassment`) | |
| stage | text | no | check in (`investigating`,`restriction_proposed`,`notice_sent`,`under_review`,`closed`) | State machine §3.2 |
| subject_practitioner_id | uuid | no | | `pii:indirect` |
| lab_org_id | uuid | yes | | Set when the case concerns one tenant's work |
| case_group_id | uuid | yes | | Shared by linked cases (account sharing between two practitioners) |
| origin | text | no | check in (`signal`,`quality_investigation`,`credential_forgery`,`staff`) | |
| origin_ref | text | yes | | 16 investigation ID etc. |
| assigned_investigator_id | uuid | yes | | Staff; not in the case's conflict exclusions |
| conflict_exclusion_set_id | uuid | yes | | 18 `conflict_exclusions` set computed at open and at every assignment |
| account_request_status | text | no | default `not_requested`; check in (`not_requested`,`requested`,`received`,`waived`) | |
| account_requested_at | timestamptz | yes | | |
| account_response_due_at | timestamptz | yes | | From `C4.account_response_window_days` |
| account_waiver_dr_id | uuid | yes | | Legal-approved waiver (A-22) |
| account_review_id | uuid | yes | | 18 account review opened for this case |
| practitioner_informed_at | timestamptz | yes | | First notice to the practitioner |
| active_proposal_id | uuid | yes | FK `ops.proposed_actions` | |
| opened_dr_id | uuid | no | | 18 DR `TS-CASE/open` |
| outcome | text | yes | check in (`no_action`,`coaching`,`restriction_upheld`,`restriction_overturned`,`restriction_lifted`,`fraud_finding_upheld`,`fraud_finding_reversed`,`referred_to_ending`,`withdrawn`); `ck_ts_cases__outcome_when_closed ((stage = 'closed') = (outcome is not null))` | |
| closed_at | timestamptz | yes | | |
| closed_dr_id | uuid | yes | | 18 DR `TS-CASE/close` |
| + mutable audit columns | | | | |

Indexes: `ix_ts_cases__stage_created_at`; `ix_ts_cases__subject_practitioner_id`; `ix_ts_cases__assigned_investigator_id_stage`; `ix_ts_cases__case_group_id`; `ix_ts_cases__lab_org_id`.

#### 2.2.5 `ops.case_signals`

Signals grouped into a case. Class: append-only ledger. Scope: staff-only. Retention: `ts_case` (as the case).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| case_id | uuid | no | FK `ops.ts_cases` | |
| signal_id | uuid | no | FK `ops.ts_signals`; `uq_case_signals__case_id_signal_id` | |
| is_independent | boolean | no | default true | Investigator marks dependent signals (same root cause) for the C16 "≥ 2 independent" rule |
| + append-only audit columns | | | | |

#### 2.2.6 `ops.case_findings`

Structured findings (A-22 "what happened · which rule · evidence"). Class: append-only ledger; withdrawal is a new row with `kind = 'withdraw'`. Scope: staff-only. Retention: `ts_case` (as the case).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `fnd` |
| case_id | uuid | no | FK | |
| finding_no | int | no | `uq_case_findings__case_id_finding_no_kind` | |
| kind | text | no | check in (`assert`,`withdraw`) | |
| supersedes_finding_id | uuid | yes | FK self; required when `withdraw` | |
| finding_category | text | no | check in (`conduct`,`identity`,`payment`,`authenticity`,`confidentiality`,`analysis`) | `analysis` = a qualified human's written analysis (C16) |
| rule_ref_kind | text | yes | check in (`agreement_clause`,`community_rule`,`engagement_policy`,`standard_clause`) | Required for `assert` except `analysis` |
| rule_ref | text | yes | | e.g. `PA §7.2` |
| statement_sha256 | char(64) | no | FK `ops.case_texts (sha256)` | Becomes practitioner-facing reason text only through the preview step |
| + append-only audit columns | | | | |

#### 2.2.7 `ops.case_evidence_links`

The case's evidence locker: links to 18's immutable evidence items. Class: append-only ledger (`action` link/unlink). Scope: staff-only. Retention: `ts_case` (as the case).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| case_id | uuid | no | FK | |
| finding_id | uuid | yes | FK `ops.case_findings` | |
| evidence_item_id | uuid | no | | 18 `standing.evidence_items.id` (created via kernel `AttachEvidence`) |
| evidence_role | text | no | check in (`rule_output`,`corroborating`,`primary`,`practitioner_account`,`analysis`) | |
| is_detector_output | boolean | no | default false | True for rule outputs of `detector_kind` `similarity` and any third-party detector score |
| action | text | no | check in (`link`,`unlink`) | |
| unlink_reason_code | text | yes | | |
| + append-only audit columns | | | | |

Index: `ix_case_evidence_links__case_id_finding_id`. Current locker = latest action per `(case_id, evidence_item_id, finding_id)`, exposed as view `ops.case_evidence_current`.

#### 2.2.8 `ops.case_texts`

Erasable companion text for findings, reasoning and rationales. Class: ephemeral-by-retention companion (§8.4 of `00`). Scope: staff-only. Only `app_retention` may delete. Retention: `ts_case` (as the citing row).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| sha256 | char(64) | no | PK, check `~ '^[0-9a-f]{64}$'` | |
| body | text | no | check char_length ≤ 10000 | `pii:direct` |
| recorded_at | timestamptz | no | default now() | |

#### 2.2.9 `ops.proposed_actions`

A proposal to restrict, with its preview checklist and two-person approval. Class: mutable aggregate while `draft`; immutable after `proposed` except for status columns (trigger). Scope: staff-only. Retention: `ts_case` (as the case).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `pac` |
| case_id | uuid | no | FK | |
| version_no | int | no | `uq_proposed_actions__case_id_version_no` | |
| status | text | no | check in (`draft`,`proposed`,`approved`,`rejected`,`withdrawn`,`superseded`) | State machine §3.3 |
| restriction_scope | text | no | check in (`engagement`,`new_briefs`,`referee`,`account`) | Same values as 18 `restrictions.scope` |
| engagement_id | uuid | yes | `ck_…__engagement_scope ((restriction_scope = 'engagement') = (engagement_id is not null))` | |
| is_interim | boolean | no | default false | Must be in `C4.permitted_interim_scopes` |
| review_on | date | no | | Review date, interpreted in UTC |
| least_restrictive_rationale_sha256 | char(64) | yes | required unless scope is the narrowest that covers the findings | |
| reason_code | text | no | | `RESTRICT/*` current version (18) |
| reason_code_version | int | no | | |
| reasoning_sha256 | char(64) | no | FK `ops.case_texts` | |
| evidence_item_ids | uuid[] | no | check cardinality ≥ 1 | Practitioner-visible items or with redaction reason (18) |
| pay_effect | text | no | check in (`none`,`hold_lines`,`fraud_finding_required`) | |
| hold_ids | uuid[] | no | default '{}' | 17 holds linked to this case; required non-empty when `hold_lines` |
| notice_template_version_id | uuid | no | | 22 template version for E-41 / S-28 |
| practitioner_snapshot_sha256 | char(64) | yes | | Rendered preview text; becomes the DR snapshot |
| preview_checklist | jsonb | no | default '{}' | `{reason_specific, evidence_visible_or_redacted, review_route_shown, pay_effect_stated, no_banned_words, dr_id_placeholder}` |
| preview_checklist_schema_version | int | no | | |
| proposed_by | uuid | yes | | |
| proposed_at | timestamptz | yes | | |
| approved_by | uuid | yes | `ck_proposed_actions__two_person (approved_by is null or approved_by <> proposed_by)` | |
| approved_at | timestamptz | yes | | |
| decision_dr_id | uuid | yes | | 18 DR `RESTRICT/impose` with `second_approver_id` |
| account_review_id | uuid | yes | | From kernel `OpenAccountReview` |
| restriction_id | uuid | yes | | From kernel `ImposeRestriction` |
| rejected_reason_sha256 | char(64) | yes | | |
| + mutable audit columns | | | | |

Indexes: `ix_proposed_actions__status_proposed_at`; partial unique `uq_proposed_actions__one_open_per_case (case_id) where status in ('draft','proposed')`.

#### 2.2.10 `ops.fraud_findings`

The two-person human finding that is the only exception to C5 (D-05). Class: mutable aggregate (status), immutable facts after `proposed`. Scope: staff-only. Retention: `pay_tax_records` (`35` R-121, R-129; D-08).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `frf` |
| case_id | uuid | no | FK | |
| status | text | no | check in (`proposed`,`approved`,`rejected`,`withdrawn`,`reversed`) | State machine §3.4 |
| basis_finding_ids | uuid[] | no | check cardinality ≥ 1 | Active `assert` findings |
| affected_pay_line_ids | uuid[] | no | check cardinality ≥ 1 | 17 pay lines, all in active holds linked to the case |
| amount_minor | bigint | no | check ≥ 0 | Sum of the named lines (computed by 17 query, stored) |
| currency | char(3) | no | check `~ '^[A-Z]{3}$'` | |
| standard_of_proof_param_id | uuid | no | FK `ops.commitment_parameters` | `C5.fraud_standard_of_proof` version applied |
| reasoning_sha256 | char(64) | no | FK `ops.case_texts` | |
| proposed_by | uuid | no | | `ts_investigator` |
| proposed_at | timestamptz | no | | |
| approved_by | uuid | yes | `ck_fraud_findings__two_person (approved_by is null or approved_by <> proposed_by)` | |
| approver_role | text | yes | check in (`legal_approver`,`ts_lead`) | Must be in `C5.fraud_approver_roles` at approval |
| approved_at | timestamptz | yes | | |
| dr_id | uuid | yes | | 18 DR `FRAUD/find` |
| reversed_by_dr_id | uuid | yes | | Appeal overturn or correction |
| reversed_at | timestamptz | yes | | |
| + mutable audit columns | | | | |

Index: `ix_fraud_findings__case_id_status`.

#### 2.2.11 `ops.protective_locks`

Account-takeover protection (A-21 exception). Not a restriction and never changes Standing status. Class: mutable aggregate. Scope: staff-only; the practitioner reads their own lock state through `GetProtectiveLockStatus`. Retention: `security_event` (D-08).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `plk` |
| practitioner_id | uuid | no | | |
| trigger | text | no | check in (`self_report`,`staff_confirmed_takeover`) | A rule can only raise `takeover_suspected` signals |
| status | text | no | check in (`active`,`confirmed`,`released`) | State machine §3.5 |
| signal_id | uuid | yes | FK `ops.ts_signals` | |
| applied_by | uuid | no | | Practitioner's user ID or staff |
| applied_at | timestamptz | no | | |
| applied_dr_id | uuid | no | | 18 DR `PROTECT/lock` |
| notify_clock_id | uuid | no | | 26 clock `SLA-LOCK-NOTIFY` |
| notified_message_id | uuid | yes | | 22 message |
| review_clock_id | uuid | no | | 26 clock `SLA-LOCK-REVIEW` |
| reviewed_by | uuid | yes | `ck_protective_locks__reviewer_differs (reviewed_by is null or reviewed_by <> applied_by)` | |
| reviewed_at | timestamptz | yes | | |
| review_outcome | text | yes | check in (`takeover_confirmed`,`no_takeover`) | |
| review_dr_id | uuid | yes | | |
| recovery_requirements | text[] | no | default '{}' | Subset of (`reverify_identity`,`reset_mfa`,`confirm_payout_method`) |
| released_at | timestamptz | yes | | |
| release_dr_id | uuid | yes | | |
| + mutable audit columns | | | | |

Indexes: partial unique `uq_protective_locks__one_open (practitioner_id) where status in ('active','confirmed')`; `ix_protective_locks__status`.

#### 2.2.12 `ops.protected_categories`

The catalogue of sensitive-content categories (E-56 "What this is"). Class: reference data, changes are a DR `WELFARE/category`. Scope: public read (labels), staff write. Retention: `reference`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| category_key | text | no | `uq_protected_categories__category_key` | e.g. `graphic_medical`, `violent_content`, `self_harm`, `hate_speech`, `sexual_content_adult`, `chemical_biological` |
| label_key, description_key | text | no | | i18n; descriptions avoid graphic detail (E-56 a11y) |
| severity | text | no | check in (`moderate`,`high`,`severe`) | |
| required_training_module_key | text | yes | | 13 training module required before opt-in |
| clinical_signoff_ref | text | yes | | Q-5.9, D-54 |
| status | text | no | check in (`active`,`retired`) | |
| + mutable audit columns | | | | |

Default caps are commitment parameters (`C14.default_daily_exposure_cap_seconds`, `C14.default_weekly_exposure_cap_seconds`, optionally per category `C14.cap_weekly_seconds.<category_key>`), never columns here.

#### 2.2.13 `ops.protected_consents`

The opt-in ledger (proof of consent, C14). Class: **append-only, retention-deletable** (`00` §8.1 as amended by `35` R-126): insert-only, never updated, whole rows deleted by `app_retention` with a receipt at the end of the retention period; current state = latest row per practitioner (view `ops.protected_consents_current`). Scope: practitioner-private + Welfare lead. Retention: `welfare` (D-08).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `pcs` |
| practitioner_id | uuid | no | `uq_protected_consents__practitioner_id_version_no` | |
| version_no | int | no | | |
| action | text | no | check in (`opt_in`,`update`,`step_away`) | |
| status | text | no | check in (`opted_in`,`stepped_away`); `ck_…__status_matches_action ((action = 'step_away') = (status = 'stepped_away'))` | State after this row |
| categories | text[] | no | default '{}'; empty when `stepped_away` | Keys from `protected_categories` |
| personal_daily_cap_seconds | int | yes | check > 0 | Only lower than the effective default (domain check) |
| personal_weekly_cap_seconds | int | yes | check > 0 | |
| warn_before_each | boolean | no | default false | |
| consent_document_version_id | uuid | no | | 23 legal document version shown at consent |
| source_page_id | text | no | check in (`E-56`,`E-04`,`M-05`,`W-08`,`W-01`) | Where it was given or withdrawn |
| + append-only audit columns | | | | |

Index: `ix_protected_consents__practitioner_id_version_no_desc`. PII: `pii:sensitive` (categories reveal tolerance for harmful content).

#### 2.2.14 `ops.exposure_cap_overrides`

Engagement-level caps, which can only be lower than the C14 default. Class: versioned document. Scope: staff-only; tenant-scoped. Retention: `tenant_content`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| lab_org_id | uuid | no | | Tenant |
| engagement_id | uuid | no | | 13 engagement (`protected = true`) |
| category_key | text | yes | FK `protected_categories (category_key)` | Null = all categories |
| daily_cap_seconds | int | yes | check > 0 | |
| weekly_cap_seconds | int | yes | check > 0 | |
| status | text | no | check in (`proposed`,`approved`,`rejected`,`superseded`) | |
| effective_from | timestamptz | no | | |
| rationale_sha256 | char(64) | no | | |
| proposed_by, approved_by | uuid | | `ck_…__two_person (approved_by <> proposed_by)` | `welfare_lead` + `delivery_lead` or ops lead |
| dr_id | uuid | yes | | `WELFARE/cap_override` |
| + mutable audit columns | | | | |

Trigger `exposure_cap_overrides__not_above_default`: on approval, each cap ≤ the effective `C14.default_*` parameter at `effective_from`, else `OPS.CAP_OVERRIDE_ABOVE_DEFAULT`.

#### 2.2.15 `ops.exposure_session_entries`

Source rows for exposure, one per closed Protected work session. Class: **append-only, retention-deletable** (`35` R-126; whole-row delete by `app_retention` with a receipt, never edited). Scope: practitioner-private + Welfare lead; aggregates only to others. Retention: `welfare`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| work_session_id | uuid | no | `uq_exposure_session_entries__work_session_id` | 15 `work_sessions.id`; idempotency |
| practitioner_id | uuid | no | | |
| lab_org_id | uuid | no | | For per-project aggregates (A-23) |
| engagement_id | uuid | no | | |
| brief_id | uuid | yes | | |
| category_keys | text[] | no | | From the item's Protected category (15) |
| focused_seconds | int | no | check ≥ 0 | Work log focused time only (no other telemetry) |
| exposure_on | date | no | | Civil day in the practitioner's `iam.users.time_zone` at session start |
| corrects_entry_id | uuid | yes | FK self | Time corrections (15 `work.time_correction.decided`) |
| + append-only audit columns | | | | |

#### 2.2.16 `ops.exposure_counters`

Per-practitioner per-day exposure totals (A-23 monitor, E-56 meter). Class: projection (rebuildable from §2.2.15). Scope: practitioner-private + Welfare lead. Retention: `projection`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | `uq_exposure_counters__practitioner_id_exposure_on` | |
| exposure_on | date | no | | Practitioner's local day |
| exposure_seconds | int | no | check ≥ 0 | |
| session_count | int | no | check ≥ 0 | |
| cap_reached_daily_at | timestamptz | yes | | When `ops.protected.cap_reached` was emitted for the day |
| cap_reached_weekly_at | timestamptz | yes | | For the ISO week containing the day |
| updated_at | timestamptz | no | | |

#### 2.2.17 `ops.welfare_requests`

Step-away, counselling, harmful-content and "talk to someone" requests (A-23 queue). Class: mutable aggregate. Scope: practitioner-own + Welfare lead. Retention: `welfare` (D-08).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `wfr` |
| ref | text | no | `uq_welfare_requests__ref`, `WF-<6 Crockford>` | Practitioner-facing |
| practitioner_id | uuid | no | | |
| kind | text | no | check in (`step_away`,`counselling`,`harmful_content_report`,`talk_to_someone`) | |
| source_page_id | text | no | check in (`E-56`,`W-08`,`E-53`,`W-01`) | |
| problem_report_id | uuid | yes | | 15 problem report (W-08) |
| brief_id | uuid | yes | | |
| lab_org_id | uuid | yes | | For aggregate project alerts only; never shown individually to delivery leads (D-54) |
| message_text | text | yes | check char_length ≤ 2000 | `pii:sensitive`; erasable |
| status | text | no | check in (`open`,`acknowledged`,`referred`,`closed`) | State machine §3.7 |
| sla_clock_id | uuid | no | | 26 clock `SLA-WELFARE` |
| acknowledged_by | uuid | yes | | |
| acknowledged_at | timestamptz | yes | | |
| closed_at | timestamptz | yes | | |
| close_reason | text | yes | check in (`resolved`,`practitioner_declined`,`no_response`,`referred_elsewhere`) | |
| + mutable audit columns | | | | |

Indexes: `ix_welfare_requests__status_created_at`; `ix_welfare_requests__practitioner_id`.

#### 2.2.18 `ops.counselling_referrals`

That a referral was made, never what was discussed (E-56 "Confidential"). Class: mutable aggregate. Scope: practitioner-own + Welfare lead. Retention: `welfare`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `csr` |
| welfare_request_id | uuid | no | FK | |
| practitioner_id | uuid | no | | |
| provider_key | text | no | | D-54 provider (manual at MVP) |
| attendance_attested_at | timestamptz | yes | | Practitioner's attestation that a session took place (no provider data); with `ops.welfare_request.referred` it is the source of 17's fixed paid `counselling_session` unit (v1, `35` R-111) |
| mode | text | no | check in (`provider_portal`,`manual`) | Manual path when the provider is down (A-23 state) |
| sessions_offered | int | no | check ≥ 0 | From `C14.counselling_sessions_offered` |
| provider_reference_enc | bytea | yes | | Application-layer encrypted (`00` §14) |
| status | text | no | check in (`referred`,`declined_by_practitioner`,`provider_unavailable`) | State machine §3.8 |
| referred_by | uuid | no | | |
| referred_at | timestamptz | no | | |
| + mutable audit columns | | | | |

#### 2.2.19 `ops.no_penalty_audits`

Quarterly evidence that stepping away carries no penalty (A-23 §3). Class: append-only ledger. Scope: Welfare lead, T&S lead, commitment owner of C14; aggregate result published internally. Retention: `permanent` (aggregates only).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| period_start_on, period_end_on | date | no | | UTC quarter |
| method_version | int | no | | Comparison method (review approval rate, offers received, median hourly pay; matched by field and level) |
| stepped_away_n, comparison_n | int | no | | |
| result | text | no | check in (`no_difference`,`difference_found`,`insufficient_n`) | `insufficient_n` below `ops.welfare_small_n` |
| metrics | jsonb | no | | Aggregates only |
| report_file_id | uuid | yes | | `platform.files` |
| + append-only audit columns | | | | |

#### 2.2.20 `ops.commitments`

One row per commitment C1–C22 (A-27 register row). Class: mutable aggregate. Scope: staff read; public summary v1 (D-64). Retention: `permanent`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `cmt` |
| code | text | no | `uq_commitments__code`, check `~ '^C([1-9]|1[0-9]|2[0-2])$'` | |
| name_key | text | no | | i18n, e.g. "Reasons and Review" |
| phase | text | no | check in (`mvp`,`v1`,`v2`) | |
| owner_staff_id | uuid | yes | | Named owner; claimability blocked while null |
| owner_function | text | no | check in (`ops`,`legal`,`finance`,`research`,`exec`) | |
| claimability | text | no | default `not_claimable`; check in (`not_claimable`,`claimable`,`claimed`,`revoked`) | State machine §3.9; only `claimed` switches copy gates to live; `claimable` = "ready to announce" (`35` R-116) |
| current_version_id | uuid | yes | FK `ops.commitment_versions` | |
| requires_two_person_controls | boolean | no | default false | True for C4, C5 (K4) |
| fallback_copy_key | text | no | | 23 copy gate pre-live variant used on revocation |
| last_breach_at | timestamptz | yes | | From SLA clock and metric events |
| + mutable audit columns | | | | |

#### 2.2.21 `ops.commitment_versions`

Versioned policy for a commitment. Class: versioned document. Scope: staff-only. Retention: `permanent`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| commitment_id | uuid | no | FK; `uq_commitment_versions__commitment_id_version_no` | |
| version_no | int | no | | |
| status | text | no | check in (`draft`,`in_signoff`,`effective`,`superseded`) | State machine §3.10 |
| operational_definition_key | text | no | | i18n key of the playbook §3.4 definition |
| policy_document_version_id | uuid | yes | | 23 legal or policy document version |
| policy_sha256 | char(64) | no | | Hash of the policy text signed |
| metric_keys | text[] | no | | `LG-*` keys in 20 |
| parameter_keys | text[] | no | default '{}' | Must all have an approved parameter before sign-off counts |
| enforcing_pages | text[] | no | | A-xx IDs (A-27 "enforcing system") |
| effective_at | timestamptz | yes | | |
| + mutable audit columns | | | | |

Trigger `commitment_versions__immutable_after_draft`.

#### 2.2.22 `ops.enforcement_controls`

The appendix "commitment → enforcing control" map as data, one row per hard control with its named test. Class: reference data (changes audited). Scope: staff-only. Retention: `permanent`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| commitment_id | uuid | no | FK | |
| control_key | text | no | `uq_enforcement_controls__control_key` | e.g. `C4.restriction_requires_evidence` |
| description_key | text | no | | |
| enforcing_module | text | no | | Schema name |
| command_name | text | yes | | e.g. `ops.ApproveRestriction`, `pay.CreateAdjustment` |
| test_name | text | no | `uq_enforcement_controls__test_name`; canonical form `<owner>.<segments>` only (ADR-0027, `35` R-146) | Same string as the test in the repo; the test registry normalises the seven legacy prefixes (`iam_`, `prf_`, `vet_`, `labs_`, `wrk_`, `plt_`, `sec_`) with a warning, but this column stores canonical names only |
| probe_kind | text | no | check in (`ci_only`,`prod_probe`,`both`) | |
| two_person_rule_key | text | yes | | Key in the SoD catalogue (§4.12) when the control is a two-person rule |
| is_required_for_claim | boolean | no | default true | |
| status | text | no | check in (`active`,`retired`) | |
| + mutable audit columns | | | | |

#### 2.2.23 `ops.enforcement_test_results`

Evidence that each control exists (A-27 "enforcement test results"). Class: append-only ledger. Scope: staff-only. Retention: `operational_log_400d` (400 days, Ledger audit window).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `etr` |
| control_id | uuid | no | FK | |
| test_name | text | no | | Denormalised for audit |
| environment | text | no | check in (`ci`,`staging`,`production`) | |
| run_kind | text | no | check in (`ci`,`probe`) | |
| commit_sha | char(40) | no | check `~ '^[0-9a-f]{40}$'` | Release under test |
| outcome | text | no | check in (`pass`,`fail`,`error`,`skipped`) | A registered test missing from a CI run is recorded as `error` (`35` R-146) |
| run_at | timestamptz | no | | |
| job_run_id | uuid | yes | | 26 job run (probes) |
| ci_run_url | text | yes | | GitHub Actions run |
| + append-only audit columns | | | | |

Index: `ix_enforcement_test_results__control_id_environment_run_at_desc`.

#### 2.2.24 `ops.commitment_parameters`

Every "N value" behind a commitment (`00` §12.3). Read by all modules through `getParameter(key, at)`. Class: versioned document; immutable once `approved`. Retention: `permanent`. Scope: staff read/write by permission; `GetCommitmentParameter` is callable by every module and by public pages (values that appear in copy).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `cpv` |
| param_key | text | no | `uq_commitment_parameters__param_key_version_no`; check `~ '^C([1-9]|1[0-9]|2[0-2])\.[a-z0-9_.]+$'` | |
| commitment_id | uuid | no | FK; must match the key prefix | |
| version_no | int | no | | |
| value | jsonb | no | validated by `value_type` | |
| value_type | text | no | check in (`integer`,`business_days`,`calendar_days`,`hours`,`minutes`,`seconds`,`bps`,`money`,`enum`,`list`,`text`) | |
| unit_key | text | yes | | i18n for display |
| allowed_values | jsonb | yes | | For `enum`/`list` |
| is_weakening | boolean | no | | Computed by domain: lowers a protection vs the previous approved version (e.g. longer SLA, fewer notice days) |
| effective_from | timestamptz | no | | Not before approval time; weakening changes not before `now() + ops.weakening_notice_days` (default per commitment) |
| status | text | no | check in (`proposed`,`approved`,`rejected`,`withdrawn`) | State machine §3.11 |
| rationale_sha256 | char(64) | no | FK `ops.case_texts` | |
| proposed_by | uuid | no | | |
| proposed_at | timestamptz | no | | |
| approved_by | uuid | yes | `ck_commitment_parameters__two_person (approved_by is null or approved_by <> proposed_by)` | Commitment owner, or a sign-off holder of another function when the owner proposed |
| approved_at | timestamptz | yes | | |
| dr_id | uuid | yes | | 18 DR `COMMIT/parameter` |
| decision_ref | text | yes | | e.g. `D-39` |
| + mutable audit columns | | | | |

Indexes: `ix_commitment_parameters__param_key_effective_from_desc where status = 'approved'` (the `getParameter` path, cached per request); trigger `commitment_parameters__immutable_after_approval`. Operational parameters that are not tied to a commitment (`ops.*`, `work.*`) live in `platform.config_parameters` (26).

**`C19.terms_change_notice_days` is shadowed by a 23 stopgap (build note, 10 Oct 2026).** The commitment parameter is
seeded `proposed`, and `getParameter` fails closed on a `proposed` parameter, so 23 could not publish a legal version
at all; 23 therefore seeded the shadow key in `platform.config_parameters` (30 days, `content.` namespace) and reads
that. 25 never reads the shadow key.
The commitment parameter remains the authoritative key (`00` §12.3) and takes over at its A-27 approval (§3.11), which
is also when 23 switches its read and a reference migration retires the shadow key. Both values are 30: changing one
without the other is a drift bug. Full note in `23` §4.4 "Duplicated parameter, stopgap".

Operational parameters this module reads from `platform.config_parameters` (26; changed by `SetConfigParameter`, audited, not commitment-gated): `ops.min_reasoning_chars` (rec. 80), `ops.signal_triage_business_days` (rec. 2), `ops.enforcement_result_max_age_days` (rec. 7), `ops.weakening_notice_days` (rec. 14), `ops.signoff_min_distinct_people` (2, set by `35` R-087), `ops.two_person_min_eligible_humans` (rec. 2), `ops.claim_breach_alert_threshold_bps` (rec. 500), `ops.welfare_small_n` (default 5, `00` §4), `ops.decision_sample_size` (default 5, A-01), `ops.harmful_report_rate_alert_bps` (v1). All "rec." values are proposals pending Ops sign-off.

Initial parameter keys owned or read by this module (values pending the cited decisions; "rec." values are the blueprint's recommendations, not decisions):

| Key | Type | Rec. value | Decision |
|---|---|---|---|
| `C4.appeal_sla_business_days` | business_days | 10 | D-39 |
| `C4.account_response_window_days` | calendar_days | 7 | D-39 |
| `C4.permitted_interim_scopes` (renamed from `C4.permitted_interim_restriction_scopes`, `35` R-108) | list | `["engagement","new_briefs","referee"]` (build default; `account` only as `final` or `protective`) | D-04 |
| `C4.investigation_disclosure_mode` | list of `{case_type, mode}`, mode in `at_opening`,`at_proposal` | `at_proposal` for `fraud`, `account_sharing`, `impersonation`; `at_opening` otherwise (build default, `35` R-108) | D-04 |
| `C4.interim_breach_action` | enum | `auto_lift_unless_renewed` (a `ts_lead` may renew an interim restriction once, with a DR, within one business day of breach; `35` R-106) | D-04 |
| `C4.protective_lock_notify_minutes` | minutes | 60 | A-21 |
| `C4.protective_lock_review_business_days` | business_days | 1 | A-21 |
| `C5.fraud_standard_of_proof` | enum `balance_of_probabilities`,`clear_and_convincing` | build default per `35` R-108; D-05 sets the value | D-05 |
| `C5.fraud_approver_roles` | list with amount threshold | `legal_approver` above a threshold, `ts_lead` below (build default, `35` R-108) | D-05 |
| `C5.hold_max_unnotified_hours` | hours | 24: a case-linked hold with no open account review auto-releases with a DR (`35` R-095) | D-05 |
| `C5.hold_breach_action` | enum | `auto_release_unless_renewed` (a `finance_approver` may renew once with a DR citing new evidence; `35` R-106) | D-05 |
| `C15.breach_notice_hours` | hours | — (Legal) | D-84 (`35` R-131) |
| `C16.lab_breach_notice_hours` | hours | — (never longer than a signed DPA) | D-84 (`35` R-131) |
| `C14.default_daily_exposure_cap_seconds` | seconds | — | D-54, Q-5.9 |
| `C14.default_weekly_exposure_cap_seconds` | seconds | — | D-54, Q-5.9 |
| `C14.welfare_ack_hours` | hours | 24 | Ops §0.4 `SLA-WELFARE` |
| `C14.counselling_sessions_offered` | integer | — | D-54 |

#### 2.2.25 `ops.commitment_signoffs`

Ops / Legal / Finance sign-offs per commitment version. Class: append-only ledger (withdrawal is a new row). Scope: staff-only. Retention: `permanent`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `cso` |
| commitment_id | uuid | no | FK | |
| commitment_version_id | uuid | no | FK | |
| function | text | no | check in (`ops`,`legal`,`finance`) | |
| action | text | no | check in (`sign`,`withdraw`) | |
| signer_id | uuid | no | | Holds the function's sign-off role (`data_owner`/ops lead, `legal_approver`, `finance_approver`) |
| parameter_set_sha256 | char(64) | no | | Hash of `(key, version_no)` of every parameter in the version's `parameter_keys` at signing |
| dr_id | uuid | no | | `COMMIT/signoff` |
| + append-only audit columns | | | | |

A sign-off counts only while its `parameter_set_sha256` equals the current effective set and its version is `effective` or `in_signoff`.

#### 2.2.26 `ops.commitment_status_events`

Why claimability moved. Class: append-only ledger. Scope: staff-only; feeds A-27 history and the v1 public register. Retention: `permanent`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| commitment_id | uuid | no | FK | |
| from_status, to_status | text | no | check in claimability values | |
| event_kind | text | no | check in (`signoff_complete`,`signoff_withdrawn`,`announced`,`announcement_withdrawn`,`claim_detected`,`claim_withdrawn`,`revoked_by_holder`,`auto_revoked_test_failed`,`auto_revoked_staffing`,`auto_revoked_parameter_missing`,`breach_threshold_alert`,`re_signed`) | |
| cause_ref | text | yes | | Test result ID, staff grant event, metric computation ID |
| dr_id | uuid | yes | | Required for revocations |
| + append-only audit columns | | | | |

#### 2.2.27 `ops.commitment_claims`

Where a commitment is stated publicly (A-27 "Claimed on N pages"). Class: projection from 23's copy gates. Scope: staff-only. Retention: `projection`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| commitment_id | uuid | no | FK | |
| copy_gate_key | text | no | `uq_commitment_claims__commitment_id_copy_gate_key` | |
| page_ids | text[] | no | | |
| is_live_variant | boolean | no | | |
| observed_at | timestamptz | no | | |

#### 2.2.28 `ops.queue_definitions`

The A-01 queue catalogue. Class: reference data. Scope: staff read. Retention: `reference`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| queue_key | text | no | `uq_queue_definitions__queue_key` | `applicants`, `credentials`, `qualification_results`, `challenges`, `appeals`, `pay_disputes`, `holds`, `ts_signals`, `ts_cases`, `lock_reviews`, `welfare`, `problem_reports`, `break_glass_reviews`, `support_human` |
| label_key | text | no | | |
| page_id | text | no | | A-02, A-04, A-14, A-24, A-19, A-21, A-23, A-07, A-29 … |
| owning_module | text | no | | |
| sla_definition_ids | text[] | no | | e.g. `{SLA-APPEAL}` |
| permission | text | no | | Permission needed to see it, e.g. `appeals:read` |
| assign_route | text | yes | | Path the owning page uses for "assign to me" |
| sort_order | int | no | | |
| + mutable audit columns | | | | |

#### 2.2.29 `ops.queue_items`

Cross-queue projection for A-01 (one row per open promise clock), fed only by 26's own `platform.sla_clock.*` events and rebuilt nightly from 26's query `platform.ListAtRiskClocks` (A-01 reads no other module's events; tiles are queries, `35` R-035). Class: projection. Scope: staff-only, tenant- and field-scoped. Retention: `projection`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| queue_key | text | no | FK `queue_definitions (queue_key)` | |
| sla_clock_id | uuid | no | `uq_queue_items__sla_clock_id` | |
| sla_definition_id | text | no | | |
| subject_type | text | no | | From the clock |
| subject_id | uuid | no | | |
| subject_ref | text | yes | | e.g. `AR-3XH9PQ` |
| subject_practitioner_id | uuid | yes | | Shown as pseudonym only |
| lab_org_id | uuid | yes | | |
| field_id | uuid | yes | | |
| state | text | no | check in (`open`,`at_risk`,`breached`,`done`) | State machine §3.12 |
| opened_at | timestamptz | no | | |
| due_at | timestamptz | no | | |
| paused | boolean | no | default false | |
| assignee_id | uuid | yes | | From owning-module events where they exist (`standing.appeal.assigned`, `quality.challenge.assigned`) |
| breached_at | timestamptz | yes | | |
| breach_explained | boolean | no | default false | From `platform.sla_clock.*` breach explanation |
| claimed_publicly | boolean | no | default false | Clock's commitment is `claimed` (A-01 "Claimed publicly" chip) |
| last_event_id | uuid | no | | Ordering guard |
| updated_at | timestamptz | no | | |

Indexes: `ix_queue_items__queue_key_state_due_at`; `ix_queue_items__assignee_id_state`; partial `ix_queue_items__breached_unexplained where state = 'breached' and not breach_explained`.

#### 2.2.30 `ops.decision_samples` and `ops.decision_sample_items`

Weekly QA-of-ops: leads pull random DRs for a second look (A-01 §5). Retention: `standing_case` (was unspecified, `35` R-121). Class: append-only ledger for samples; items are insert-only except `reviewer_id`, `verdict`, `note_sha256`, `reviewed_at`, which a trigger allows to be set exactly once. Scope: staff leads.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| decision_samples.id | uuid | no | PK | typed prefix `dsm` |
| decision_samples.scope | jsonb | no | | Queue keys, DR action families, date window |
| decision_samples.seed | bigint | no | | Reproducible draw |
| decision_samples.size | int | no | | `ops.decision_sample_size` (default 5) |
| decision_samples.drawn_by | uuid | no | | |
| decision_sample_items.id | uuid | no | PK | |
| decision_sample_items.sample_id | uuid | no | FK | |
| decision_sample_items.decision_record_id | uuid | no | `uq_decision_sample_items__sample_id_decision_record_id` | 18 DR |
| decision_sample_items.reviewer_id | uuid | yes | must not be the DR's actor or second approver | |
| decision_sample_items.verdict | text | yes | check in (`sound`,`concern`,`reversal_recommended`); set once | |
| decision_sample_items.note_sha256 | char(64) | yes | | |
| decision_sample_items.reviewed_at | timestamptz | yes | | |

`reversal_recommended` never reverses anything by itself; it opens a queue item for the DR's owning module lead.

#### 2.2.31 `ops.moderation_reports` and `ops.moderation_actions` (v2)

Deferred to v2 with M-17 and A-28; columns fixed now so the public log is stable. Retention: `ts_case` (was unspecified, `35` R-121). `moderation_reports`: `id` (`mrp`), `floor_post_id` (23), `reporter_user_id` (`pii:direct`, masked), `rule_cited` check in (`legal`,`safety`,`confidentiality`,`harassment`,`other`), `status` check in (`open`,`decided`), mutable audit. `moderation_actions` (append-only): `id`, `report_id`, `action` check in (`keep`,`keep_and_respond`,`remove`,`redact`), `rule` (required for `remove`/`redact`, never "criticism"), `public_summary_key`, `decided_by`, `dr_id` (`MODERATE/*`), `published_at`.

### 2.3 Typed IDs and reference codes to register in `00_conventions.md` §3

| Prefix | Entity | Ref code |
|---|---|---|
| `cas` (exists) | `ts_cases` | `TS-XXXXXX` (staff only) |
| `tss` (declared `sig`; `sig` is 13's SOW signature, `00` §3.2) | `ts_signals` | — |
| `tsr` | `ts_rules` | — |
| `fnd` | `case_findings` | — |
| `pac` | `proposed_actions` | — |
| `frf` | `fraud_findings` | — |
| `plk` | `protective_locks` | — |
| `pcs` | `protected_consents` | — |
| `wfr` | `welfare_requests` | `WF-XXXXXX` (practitioner-facing) |
| `csr` (declared `crf`; `crf` is 16's ceiling reference) | `counselling_referrals` | — |
| `cmt` | `commitments` | the `C#` code |
| `cpv` | `commitment_parameters` | — |
| `cso` | `commitment_signoffs` | — |
| `etr` | `enforcement_test_results` | — |
| `dsm` | `decision_samples` | — |
| `mrp` | `moderation_reports` (v2) | — |

**Entity count:** 34 tables in `ops`: 32 at MVP/v1 (including the companion `case_texts` and the child tables `ts_rule_inputs` and `decision_sample_items`) plus 2 deferred to v2 (`moderation_reports`, `moderation_actions`).

---

## 3. State machines

Transitions use `where id = $1 and <status> = $expected` (`00` §8.5). Every row that says "DR" writes a Decision Record through 18's kernel `RecordDecision` in the same transaction; the reason-code family is given in brackets. Reason-code families `TS-SIGNAL`, `TS-CASE`, `FRAUD`, `PROTECT`, `WELFARE`, `COMMIT` and `MODERATE` are seeded in 18's `standing.reason_code_families` table with `RESTRICT` (`35` R-112; §11 Q-25-03 resolved).

### 3.1 `ts_signals.status`

```mermaid
stateDiagram-v2
  [*] --> new : RecordSignal [dedupe_key unseen]
  new --> triaged_to_case : OpenCase or AttachSignalToCase
  new --> dismissed : DismissSignal [reason code and DR]
  new --> merged : MergeSignal [target signal open]
  dismissed --> new : ReopenSignal [ts_lead and DR]
  triaged_to_case --> [*]
  merged --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | new | `RecordSignal` (rule job, consumer, staff, report intake; optional `origin {module, ref}` echoed in the event, `35` R-162) | `dedupe_key` unique; rule version `active`; rule inputs pass C9 check | Insert; `ops.signal.recorded`; queue item via a 26 clock `SLA-TS-TRIAGE` (operational target `ops.signal_triage_business_days`, no C-ID; seeded by 26, `35` R-136) |
| new | triaged_to_case | `OpenCase` / `AttachSignalToCase` | Actor `ts_investigator`; not in subject's conflict exclusions | `case_id` set; `case_signals` row; triage clock stopped |
| new | dismissed | `DismissSignal` (bulk allowed for `low` severity) | Reason code `TS-SIGNAL/*`; one DR per signal | DR [TS-SIGNAL]; `ops.signal.dismissed`; clock stopped |
| new | merged | `MergeSignal` | Target is `new` or `triaged_to_case`, same subject | `merged_into_signal_id`; clock stopped |
| dismissed | new | `ReopenSignal` | `ts_lead`; new evidence named | DR [TS-SIGNAL] reversing the dismissal DR (`reverses_dr_id`) |

### 3.2 `ts_cases.stage`

```mermaid
stateDiagram-v2
  [*] --> investigating : OpenCase / DR, conflict exclusions computed
  investigating --> restriction_proposed : ProposeRestriction [evidence, findings, account, checklist]
  restriction_proposed --> investigating : RejectProposal or WithdrawProposal
  restriction_proposed --> notice_sent : ApproveRestriction [second person] / kernel OpenAccountReview and ImposeRestriction
  notice_sent --> under_review : standing.appeal.submitted
  notice_sent --> closed : CloseCase [appeal window elapsed or restriction lifted]
  under_review --> closed : standing.appeal.decided / outcome set
  investigating --> closed : CloseCase no_action, coaching, referred_to_ending, withdrawn
  closed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | investigating | `OpenCase` | Actor `ts_investigator` (or system consumer for `quality.investigation.finding_recorded` with `restriction_proposed`, which opens the case unassigned); ≥ 1 signal or origin ref; subject not the actor | Insert; 18 `ComputeConflictExclusions` stored as `conflict_exclusion_set_id`; DR [TS-CASE/open]; `ops.case.opened`; if `C4.investigation_disclosure_mode = at_opening` then `RequestPractitionerAccount` is required before any other step |
| investigating | investigating | `AssignCase`, `AddFinding`, `WithdrawFinding`, `LinkCaseEvidence`, `RequestPractitionerAccount`, `WaiveAccountRequest` | Assignee not excluded; waiver needs `legal_approver` second person | Findings and links appended; account request calls 18 `OpenAccountReview` with `kind = information_request` (no restriction) so the practitioner sees it on E-41; waiver DR [TS-CASE/account_waiver] |
| investigating | restriction_proposed | `ProposeRestriction` | See §4.2 guard list (G1–G9) | `proposed_actions.status = proposed`; `ops.case.restriction_proposed`; approver queue item |
| restriction_proposed | investigating | `RejectProposal` (approver) / `WithdrawProposal` (proposer) | Rejection reason ≥ 1 sentence | Proposal `rejected`/`withdrawn`; audit |
| restriction_proposed | notice_sent | `ApproveRestriction` | Approver holds `ts_cases:approve`; ≠ proposer; not excluded; G1–G9 re-checked at approval time; holds exist when `pay_effect = hold_lines` | In one transaction: 18 `OpenAccountReview` with `linked_hold_ids` = the proposal's `hold_ids` (or reuse the information-request review; `35` R-095), `AttachEvidence` for any locker items not yet evidence, `ImposeRestriction` (two-person fields set), DR [RESTRICT/impose] with practitioner snapshot and review route + `SLA-APPEAL` clock; `ops.case.restriction_approved`; `practitioner_informed_at` |
| notice_sent | under_review | `standing.appeal.submitted` (subject = the case's account review) | — | Stage set; queue item moves to appeals (18) |
| notice_sent | closed | `CloseCase` | Appeal window elapsed with no appeal, or `standing.restriction.lifted` received | Outcome `restriction_upheld` or `restriction_lifted`; DR [TS-CASE/close] |
| under_review | closed | `standing.appeal.decided` | — | Outcome from appeal: `upheld`→`restriction_upheld`, `overturned`→`restriction_overturned`; overturn also reverses any approved fraud finding (§3.4); DR [TS-CASE/close] written by system with the appeal DR as cause; `ops.case.closed` |
| investigating | closed | `CloseCase` | Outcome in (`no_action`,`coaching`,`referred_to_ending`,`withdrawn`); if an information-request account review is open, 18 closes it with "no action" text via the case-close DR | DR [TS-CASE/close]; signals stay linked; `ops.case.closed` |

### 3.3 `proposed_actions.status`

```mermaid
stateDiagram-v2
  [*] --> draft : DraftProposal
  draft --> proposed : ProposeRestriction [G1 to G9]
  draft --> withdrawn : WithdrawProposal
  proposed --> approved : ApproveRestriction [second person, not excluded]
  proposed --> rejected : RejectProposal
  proposed --> withdrawn : WithdrawProposal
  proposed --> superseded : ProposeRestriction new version
  approved --> [*]
  rejected --> [*]
  withdrawn --> [*]
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | draft | `DraftProposal` | Case `investigating` | Insert `version_no = max + 1` |
| draft | proposed | `ProposeRestriction` | G1–G9 (§4.2); preview rendered and checklist stored | Immutable from here; case stage `restriction_proposed` |
| proposed | approved | `ApproveRestriction` | Two-person, conflict-checked, G1–G9 re-run | Kernel calls; `decision_dr_id`, `account_review_id`, `restriction_id` set |
| proposed | rejected | `RejectProposal` | Approver; reason | Case back to `investigating` |
| draft or proposed | withdrawn | `WithdrawProposal` | Proposer or `ts_lead` | Case back to `investigating` |
| proposed | superseded | `ProposeRestriction` (new version) | Proposer | Old version `superseded` in the same transaction |

### 3.4 `fraud_findings.status`

```mermaid
stateDiagram-v2
  [*] --> proposed : RecordFraudFinding [account review open, lines held]
  proposed --> approved : ApproveFraudFinding [role in C5.fraud_approver_roles, differs, not excluded]
  proposed --> rejected : RejectFraudFinding
  proposed --> withdrawn : WithdrawFraudFinding
  approved --> reversed : standing.appeal.decided overturned or ReverseFraudFinding
  approved --> [*]
  rejected --> [*]
  withdrawn --> [*]
  reversed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | proposed | `RecordFraudFinding` | Case type any; ≥ 1 active finding of category `payment`, `conduct` or `authenticity`; account review open (`account_review_id`); practitioner's account received or window elapsed or waived; every `affected_pay_line_id` is in an active 17 hold linked to this case (sync `pay.ListHoldsForCase`); standard of proof parameter resolved | Insert; queue item for approvers; audit |
| proposed | approved | `ApproveFraudFinding` | Approver role in `C5.fraud_approver_roles`; ≠ proposer; not excluded; holds still active | DR [FRAUD/find] with `second_approver_id`, evidence IDs, `C5` commitment; `ops.case.fraud_finding_recorded` (17 may forfeit only after `standing.appeal.decided` with outcome `upheld` or `partly_upheld` whose findings cover the lines, guard `PAY.FORFEIT_APPEAL_PENDING`; silence at window close opens a default review, so every account review reaches an appeal decision); 18 account review receives the finding as a reason via the DR; S-28 outcome notice through 22 |
| proposed | rejected / withdrawn | `RejectFraudFinding` / `WithdrawFraudFinding` | Approver / proposer | Audit |
| approved | reversed | `standing.appeal.decided` (overturned or partly upheld removing the fraud reason) or `ReverseFraudFinding` (`ts_lead` + `legal_approver`) | — | DR [FRAUD/reverse] with `reverses_dr_id`; `ops.case.fraud_finding_reversed`; 17 `RestoreForfeitedLines` writes credit lines with a DR citing the reversal (`35` R-046) |

### 3.5 `protective_locks.status`

```mermaid
stateDiagram-v2
  [*] --> active : ApplyProtectiveLock [human actor] / clocks SLA-LOCK-NOTIFY and SLA-LOCK-REVIEW
  active --> confirmed : ReviewProtectiveLock takeover_confirmed [reviewer differs]
  active --> released : ReviewProtectiveLock no_takeover [reviewer differs]
  confirmed --> released : ReleaseProtectiveLock [recovery requirements met]
  released --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | active | `ApplyProtectiveLock` | Actor is the practitioner (self-report from E-50 or the S-24 "Not you?" link) or `ts_investigator` with a `takeover_suspected` signal; never `system` | DR [PROTECT/lock]; start `SLA-LOCK-NOTIFY` (`C4.protective_lock_notify_minutes`) and `SLA-LOCK-REVIEW` (`C4.protective_lock_review_business_days`); `ops.protective_lock.applied` (10 revokes all sessions and requires recovery sign-in; 17 `FreezeRecentPayoutMethods` for methods changed within `pay.method_change_hold_hours`, never pay owed; 15 suspends reservations, in-flight briefs keep their time, paid; 22 sends `ops.protective_lock_applied` to verified contact points not changed in the last 72 h; `35` R-043) |
| active | confirmed | `ReviewProtectiveLock` | `ts_lead`; reviewer ≠ applier | DR [PROTECT/review]; stop review clock; `recovery_requirements` set; `ops.protective_lock.reviewed` (10 sets the recovery requirements, `35` R-043) |
| active | released | `ReviewProtectiveLock` (`no_takeover`) | Same | DR [PROTECT/review]; `ops.protective_lock.released` |
| confirmed | released | `ReleaseProtectiveLock` | All recovery requirements met (11 identity re-verification, 10 MFA reset, 17 payout confirmation, read by sync queries) | DR [PROTECT/release]; `ops.protective_lock.released` (10 allows sign-in, 15 resumes reservations, 17 `ResumePayoutMethods`; `35` R-043) |

The notify clock stops when 22 reports the lock message sent (`comms.message.sent` with `type_key = ops.protective_lock_applied`, `35` R-043). A lock never changes Standing status, never creates a restriction, and Pay and Standing pages stay readable after recovery sign-in (D-04).

### 3.6 Protected participation (`protected_consents.status` of the latest row)

```mermaid
stateDiagram-v2
  [*] --> opted_in : OptIntoProtectedAssignments [eligible, consent shown]
  opted_in --> opted_in : UpdateProtectedSettings [caps only lower]
  opted_in --> stepped_away : StepAwayFromProtected / no penalty
  stepped_away --> opted_in : OptIntoProtectedAssignments [eligible]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| none or stepped_away | opted_in | `OptIntoProtectedAssignments` | Practitioner; categories ⊆ active categories; required training complete (sync `work.GetTrainingStatus`); consent document version current | Append row; audit (no DR: the practitioner's own choice); `ops.protected.opted_in` (14 matching may offer Protected engagements) |
| opted_in | opted_in | `UpdateProtectedSettings` | Personal caps ≤ effective default; categories subset | Append row; `ops.protected.settings_changed` |
| opted_in | stepped_away | `StepAwayFromProtected` | Always allowed, any device (E-56 mobile parity), also from W-08 | Append row; `ops.protected.stepped_away` (15 releases in-flight Protected briefs with time paid; 14 removes from Protected matching); optional `talk_to_someone` welfare request; **no DR, no Standing, level, review-record or offer side effect** (C14) |

### 3.7 `welfare_requests.status`

```mermaid
stateDiagram-v2
  [*] --> open : OpenWelfareRequest / SLA-WELFARE started
  open --> acknowledged : AcknowledgeWelfareRequest / clock stopped
  acknowledged --> referred : RecordCounsellingReferral
  acknowledged --> closed : CloseWelfareRequest
  referred --> closed : CloseWelfareRequest
  open --> closed : CloseWelfareRequest [practitioner withdrew]
  closed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | open | `OpenWelfareRequest` (practitioner via E-56, E-53; system from `work.problem_report.submitted` with category `harmful_content`) | — | Insert; `SLA-WELFARE` clock (`C14.welfare_ack_hours`, hours); `ops.welfare_request.opened` (the A-01 `welfare` queue shows it at once; 22 alerts the Welfare lead through `staff.welfare_request_opened`, integration round 2; 24 links an escalation by `origin`; 15 already hid the content) |
| open | acknowledged | `AcknowledgeWelfareRequest` | `welfare_lead`; allowed on mobile | Stop clock; `ops.welfare_request.acknowledged` (22 tells the practitioner who will follow up) |
| acknowledged | referred | `RecordCounsellingReferral` | `welfare_lead`; provider or manual path | `counselling_referrals` row; `ops.welfare_request.referred` (17 `AccrueCounsellingSession`: a fixed paid `counselling_session` unit from its rate card once the practitioner attests attendance, no work session, v1; C1, `35` R-111) |
| acknowledged or referred | closed | `CloseWelfareRequest` | `welfare_lead` | Close reason |
| open | closed | `CloseWelfareRequest` | Practitioner withdrew | Clock stopped with reason `withdrawn_by_requester` (a defined stop reason, not a pause) |

### 3.8 `counselling_referrals.status`

```mermaid
stateDiagram-v2
  [*] --> referred : RecordCounsellingReferral
  [*] --> provider_unavailable : RecordCounsellingReferral [provider down]
  provider_unavailable --> referred : RecordCounsellingReferral manual
  referred --> declined_by_practitioner : RecordReferralDeclined
  referred --> [*]
  declined_by_practitioner --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | referred / provider_unavailable | `RecordCounsellingReferral` | `welfare_lead` | Provider reference encrypted; nothing about content stored |
| provider_unavailable | referred | `RecordCounsellingReferral` (`mode = manual`) | — | Manual path (A-23 state) |
| referred | declined_by_practitioner | `RecordReferralDeclined` | Practitioner or `welfare_lead` on their word | No effect on anything else |

### 3.9 `commitments.claimability`

```mermaid
stateDiagram-v2
  [*] --> not_claimable
  not_claimable --> claimable : RecomputeClaimability [all gate conditions]
  claimable --> claimed : AnnounceCommitment [owner decision] / DR, 23 switches gates live
  claimed --> claimable : WithdrawCommitmentAnnouncement / 23 swaps to pre-live
  claimable --> revoked : RevokeClaimability or auto revocation
  claimed --> revoked : RevokeClaimability or auto revocation
  claimable --> not_claimable : SignOff withdrawn or parameter set changed
  revoked --> claimable : RecomputeClaimability [re-signed after cause fixed]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| not_claimable | claimable | `RecomputeClaimability` (after `SignOffCommitment`, `ApproveCommitmentParameter`, `RecordEnforcementTestResult`, `iam.staff_access.*`) | **Gate:** owner set; current version `effective`; every `parameter_keys` entry has an approved, effective value; every required control has a `pass` in `ci` and a `pass` in `production` (for `prod_probe`/`both`) newer than `ops.enforcement_result_max_age_days`, and no newer `fail`; metric keys `live_internal` or `published` in 20 (sync `ledger.GetMetricStatus`); Ops, Legal, Finance sign-offs valid for the current parameter set, by ≥ `ops.signoff_min_distinct_people` distinct people; if `requires_two_person_controls`, every SoD rule the commitment's controls name has ≥ `ops.two_person_min_eligible_humans` eligible people (sync `iam.ListStaffGrants`) | `commitment_status_events` (`signoff_complete`); DR [COMMIT/claimable]; `ops.commitment.claimability_changed`. `claimable` means "ready to announce" on A-27: copy gates stay on their pre-live variants (`35` R-116, D-73). Eligible people for two-person rules include external contracted staff (`iam.staff_members.is_external = true`, scoped grants, MFA; `35` R-087) |
| claimable | claimed | `AnnounceCommitment` (commitment owner, with a sign-off holder of another function; announcing is a decision, not a side effect, `35` R-116) | Gate still passes; D-73 lists the commitment for launch | Status event `announced`; DR [COMMIT/announce]; `ops.commitment.claimability_changed` (23 switches the commitment's gates to live variants); `content.copy_gate.changed` later upserts `commitment_claims` (`claim_detected`, no DR) |
| claimed | claimable | `WithdrawCommitmentAnnouncement` (owner) | — | Status event `announcement_withdrawn`; DR [COMMIT/announce]; `ops.commitment.claimability_changed` (23 swaps to pre-live variants) |
| claimable or claimed | revoked | `RevokeClaimability` (any sign-off holder or owner, reason required) or system auto-revocation on: production probe `fail`; required parameter withdrawn; two-person staffing below minimum | Reason required; auto cases cite the rule ID | DR [COMMIT/revoke] (actor system with rule ID for auto cases, AP4 does not apply: this protects practitioners from untrue claims); `ops.commitment.claimability_changed` (23 swaps to `fallback_copy_key` variants); owner sees it on A-27 and A-01 (22 alerts the owner through `staff.claimability_changed` from v1) |
| claimable | not_claimable | Sign-off withdrawn, or an approved parameter change alters the signed parameter set | — | Status event `signoff_withdrawn`; claimability event emitted |
| revoked | claimable | `RecomputeClaimability` | Full gate again, with new sign-offs dated after the revocation | Status event `re_signed`; DR [COMMIT/claimable] |

A breach-rate alert (`ledger.metric_computation.completed` over `ops.claim_breach_alert_threshold_bps`) records `breach_threshold_alert` and notifies holders; revocation for breach rate is a human decision (A-27 §3).

### 3.10 `commitment_versions.status`

```mermaid
stateDiagram-v2
  [*] --> draft : DraftCommitmentVersion
  draft --> in_signoff : SubmitCommitmentVersionForSignoff [policy hash, metrics, parameter keys]
  in_signoff --> draft : ReturnCommitmentVersion
  in_signoff --> effective : SignOffCommitment completes three functions
  effective --> superseded : next version becomes effective
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | draft | `DraftCommitmentVersion` | Owner or `data_owner` | — |
| draft | in_signoff | `SubmitCommitmentVersionForSignoff` | `policy_sha256` set; ≥ 1 metric key; parameter keys exist | Immutable from here |
| in_signoff | draft | `ReturnCommitmentVersion` | Any sign-off holder with reason | Sign-offs on that version void |
| in_signoff | effective | third valid `SignOffCommitment` | Distinct-people rule | Previous effective version → `superseded`; `RecomputeClaimability` |
| effective | superseded | Next version effective | — | Claimability recomputed against the new version (a claimable commitment stays claimable only if the new version passes the gate) |

### 3.11 `commitment_parameters.status`

```mermaid
stateDiagram-v2
  [*] --> proposed : SetCommitmentParameter
  proposed --> approved : ApproveCommitmentParameter [second person, owner sign-off]
  proposed --> rejected : RejectCommitmentParameter
  proposed --> withdrawn : WithdrawCommitmentParameter
  approved --> [*]
  rejected --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | proposed | `SetCommitmentParameter` | Holds `commitment_parameters:configure`; value validates against `value_type` and `allowed_values`; `is_weakening` computed; weakening `effective_from` ≥ now + `ops.weakening_notice_days` | Insert; approver queue item |
| proposed | approved | `ApproveCommitmentParameter` | Approver ≠ proposer; approver is the commitment owner, or (owner proposed) a sign-off holder of another function | DR [COMMIT/parameter] (consequential: it changes notice, SLA or cap promises); `ops.commitment.parameter_changed` (17 refreshes parameter-dependent pay rules; 20 shows the method note on M-20 by reading the parameter history, it does not subscribe; 23 and 26 read `getParameter(key, at)` at render or clock start, so they need no subscriber; `35` R-032, R-033); `RecomputeClaimability` |
| proposed | rejected / withdrawn | Reject / Withdraw | — | Audit |

An approved value is never edited; a change is a new version. `getParameter(key, at)` returns the approved version with the greatest `effective_from ≤ at`; with none it returns `PARAMETER_NOT_SET`, which every consuming command treats as a fail-closed precondition (AP11).

### 3.12 `queue_items.state`

```mermaid
stateDiagram-v2
  [*] --> open : platform.sla_clock.started
  open --> at_risk : platform.sla_clock.at_risk
  open --> breached : platform.sla_clock.breached
  at_risk --> breached : platform.sla_clock.breached
  at_risk --> open : platform.sla_clock.paused
  open --> done : platform.sla_clock.stopped
  at_risk --> done : platform.sla_clock.stopped
  breached --> done : platform.sla_clock.stopped
  done --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | open | `platform.sla_clock.started` (26's own clock events; filter by `clock_code` declared in `subscribers.ts`, `35` R-135) | Clock definition maps to a queue in `queue_definitions` | Insert |
| open | at_risk / breached | `platform.sla_clock.at_risk` / `.breached` | `last_event_id` ordering | `breached_at`; if commitment `claimed`, `claimed_publicly = true` |
| any open state | done | `platform.sla_clock.stopped` | — | Row kept 30 days for A-01 "median time to decision", then deleted by the projection job |

### 3.13 `ts_rules.status`

```mermaid
stateDiagram-v2
  [*] --> draft : DefineTsRule
  draft --> active : ActivateTsRule [inputs pass C9 check]
  active --> retired : RetireTsRule
  retired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | draft | `DefineTsRule` | `ts_lead` | — |
| draft | active | `ActivateTsRule` | Trigger `ts_rules__inputs_allowed`; previous active version of the key retired in the same transaction | Audit; rule becomes evaluable |
| active | retired | `RetireTsRule` | `ts_lead`; reason (e.g. low precision) | Audit; open signals from it stay |

### 3.14 `moderation_reports.status` (v2)

```mermaid
stateDiagram-v2
  [*] --> open : ReportFloorPost
  open --> decided : DecideModerationReport [rule cited for remove or redact, conflict check]
  decided --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | open | `ReportFloorPost` (23 surface) | — | Insert |
| open | decided | `DecideModerationReport` | Moderator not mentioned in the post; `remove`/`redact` cites `legal`, `safety`, `confidentiality` or `harassment` | `moderation_actions` row; DR [MODERATE/*]; `ops.moderation.action_published` (M-17 reads the public log through `ops.GetModerationLog`; 23 is struck from the event, `35` R-032) |

---

## 4. Key workflows

### 4.1 Signal intake and detection under the no-spyware stance

Rules create signals only (AP4). A rule can read only inputs in the catalogue whose C9 class allows it; anything the workspace does not already collect for pay or security cannot become a fraud input. The flow below covers event-driven rules (run in the consumer of the triggering event) and batch rules (`ops.evaluate_batch_rules`, hourly).

```mermaid
flowchart TB
  SRC["Inputs<br/>module events · batch window · report · staff"] --> R{"Rule version active?"}
  R -->|"no"| X1["Skip, log rule_inactive"]
  R -->|"yes"| IN{"Every declared input<br/>allowed, or disclosure_required<br/>with M-11 version set?"}
  IN -->|"no"| X2["Fail closed<br/>OPS.RULE_INPUT_FORBIDDEN<br/>alert ts_lead, rule not evaluated"]
  IN -->|"yes"| Q["Read inputs only through<br/>owning modules' queries"]
  Q --> EV["Evaluate thresholds in params"]
  EV -->|"no hit"| X3["No signal"]
  EV -->|"hit"| DD{"dedupe_key seen?"}
  DD -->|"yes"| X4["No new signal<br/>append facts to audit only"]
  DD -->|"no"| SIG["RecordSignal<br/>status new · ops.signal.recorded<br/>triage clock started, origin echoed"]
  SIG --> TRI{"Investigator triage"}
  TRI -->|"no concern"| DIS["DismissSignal<br/>reason code + DR per signal"]
  TRI -->|"same root as open case"| ATT["AttachSignalToCase"]
  TRI -->|"needs investigation"| OC["OpenCase<br/>conflict exclusions computed"]
  TRI -->|"duplicate"| MRG["MergeSignal"]
```

Detection catalogue at MVP (each is a `ts_rules` row; none reads a forbidden input):

| Rule key | Inputs | What it flags | Why it is not spyware |
|---|---|---|---|
| `overlapping_focus_intervals` | `work_log.session_intervals` | Focused intervals on two briefs overlapping beyond `params.min_overlap_seconds` (double-claimed time) | Uses only the open/focus/pause/submit events collected for pay (W §0.4) |
| `submission_near_duplicate_across_accounts` | `work.submission_text_similarity` | Two practitioners' submissions on different briefs above a similarity threshold | Output comparison, not process capture; `detector_kind = similarity`, so a detector output (C16) |
| `shared_payout_destination` | `pay.payout_destination_fingerprint` | Same provider fingerprint on two practitioners | Provider-supplied equality flag; no bank number stored (`00` §14) |
| `duplicate_identity_document` | `profile.identity_verification_result` | IDV provider duplicate-document flag | Provider result we already receive (E-06) |
| `concurrent_distant_sessions` | `auth.sign_in_events`, `auth.concurrent_sessions` | Simultaneous sessions from distant coarse regions; raises `account_sharing` or `takeover_suspected` | Account-security metadata from sign-in, not device fingerprinting |
| `credential_forgery_suspected` | `profile.credential_verification_result` | 11's `forgery_suspected` | Registry evidence |
| `authenticity_escalation` | `quality.investigation_finding` | 16's finding with `restriction_proposed` | Human A-15 finding with its own evidence standard |
| `paste_volume` (inactive until D-06) | `work.paste_event_count` | Count above threshold on a writing brief | `disclosure_required`: cannot activate until D-06 keeps it and M-11 lists it |

Failure handling: a rule that throws is marked failing in `platform.job_runs` and alerts Sentry; the batch job never writes partial signals (one transaction per rule per window). Rule precision (cleared ÷ investigated per `rule_key` version) is computed weekly (§7) and feeds A-21's instrument and the Ledger's removals method note.

### 4.2 Case to restriction: proposal, preview, two-person approval

Guards for `ProposeRestriction`, re-run inside `ApproveRestriction` (A-22 "Evidence incomplete → Propose disabled with checklist"):

| # | Guard | Error |
|---|---|---|
| G1 | Case `investigating`; actor is the assignee or `ts_lead`; actor not excluded | `OPS.CASE_NOT_ASSIGNED_TO_ACTOR`, `OPS.ACTOR_EXCLUDED` |
| G2 | ≥ 1 active `assert` finding with `rule_ref`; each cited finding has ≥ 1 linked evidence item with `evidence_role` ≠ `rule_output` | `OPS.FINDING_REQUIRES_EVIDENCE` |
| G3 | `undisclosed_ai_use`: ≥ 2 independent signals, ≥ 1 non-detector evidence item, ≥ 1 `analysis` finding by a staff member qualified in the field (C16, A-15) | `OPS.DETECTOR_ONLY_EVIDENCE` |
| G4 | Practitioner's account `received`, `waived` (Legal DR), or `requested` with `account_response_due_at` passed | `OPS.PRACTITIONER_ACCOUNT_MISSING` |
| G5 | Scope is the narrowest covering the findings, or `least_restrictive_rationale` present; interim scope ∈ `C4.permitted_interim_scopes` | `OPS.SCOPE_NOT_LEAST_RESTRICTIVE`, `OPS.INTERIM_SCOPE_NOT_PERMITTED` |
| G6 | Reason code `RESTRICT/*` current and not a banned stand-alone code; reasoning ≥ `ops.min_reasoning_chars` | `STANDING.REASON_CODE_INVALID` (from 18 validation), `OPS.REASONING_TOO_SHORT` |
| G7 | Every evidence item practitioner-visible or carrying a redaction reason (sync `standing.GetEvidenceVisibility`) | `STANDING.RESTRICTION_REQUIRES_EVIDENCE` |
| G8 | `hold_lines` ⇒ every `hold_id` is active and linked to this case (sync `pay.ListHoldsForCase`); no deduction is ever stated | `OPS.HOLD_NOT_LINKED` |
| G9 | Preview checklist all true: specific reason, evidence visible or redacted, review route and dated SLA shown, pay effect stated, no banned words (22 lint), DR ID placeholder | `OPS.PREVIEW_CHECKLIST_INCOMPLETE` |
| G10 (approve only) | Approver ≠ proposer; approver not excluded; approver holds `ts_cases:approve` scoped to `lab_org_id`; every required parameter set | `OPS.SECOND_APPROVER_REQUIRED`, `OPS.ACTOR_EXCLUDED`, `PLATFORM.PARAMETER_NOT_SET` |

Every blocked attempt is counted as a control-bypass attempt (Ops §0.10).

```mermaid
sequenceDiagram
  autonumber
  participant INV as Investigator A-22
  participant LEAD as T&S lead A-22
  participant OTS as OTS ops
  participant STD as STD kernel
  participant PAY as PAY queries
  participant COM as COM preview
  participant PLT as PLT clocks and outbox
  INV->>OTS: RequestPractitionerAccount
  rect rgb(235,235,235)
  Note over OTS,PLT: one transaction
  OTS->>STD: OpenAccountReview kind information_request, no restriction
  STD-->>OTS: account_review_id
  OTS->>PLT: RecordAudit account request, account_request_status requested
  end
  Note over INV: practitioner responds on E-41 through 18
  INV->>OTS: AddFinding and LinkCaseEvidence
  OTS->>STD: AttachEvidence per new artefact
  INV->>COM: PreviewTemplate E-41 and S-28 with draft facts
  COM-->>INV: rendered text and lint result
  INV->>OTS: ProposeRestriction with checklist
  OTS->>PAY: ListHoldsForCase when pay_effect is hold_lines
  OTS->>STD: GetAccountReview, GetEvidenceVisibility
  alt any of G1 to G9 fails
    OTS-->>INV: 412 with checklist of what is missing
  else all pass
    OTS->>PLT: outbox ops.case.restriction_proposed
    OTS-->>INV: proposed, waiting for approver
  end
  LEAD->>OTS: ApproveRestriction
  rect rgb(235,235,235)
  Note over OTS,PLT: one transaction, all or nothing
  OTS->>OTS: re-run G1 to G10
  OTS->>STD: OpenAccountReview with linked_hold_ids, or reuse the open review
  OTS->>STD: ImposeRestriction scope, interim, second approver, review route
  STD->>STD: RecordDecision RESTRICT/impose with snapshot and SLA-APPEAL clock
  STD-->>OTS: restriction_id, decision_dr_id
  OTS->>PLT: outbox ops.case.restriction_approved
  end
  alt kernel precondition fails
    STD-->>OTS: STANDING error
    OTS-->>LEAD: transaction rolled back, case stays restriction_proposed
  else committed
    PLT-->>COM: standing.restriction.imposed drives S-28 email and E-41
    OTS-->>LEAD: notice_sent with DR reference
  end
```

Steps and failure handling:
1. **Disclosure timing (D-04).** If `C4.investigation_disclosure_mode = at_opening`, `OpenCase` requires `RequestPractitionerAccount` in the same request. If `at_proposal`, the account request may come later but G4 still requires it before a proposal, unless Legal waives it (`WaiveAccountRequest`, two-person `ts_lead` + `legal_approver`, DR `TS-CASE/account_waiver`) because asking would prejudice an active fraud investigation (A-15, A-22).
2. **Holds** (`35` R-095, §11 Q-25-06 resolved). If pay is at risk, Finance creates the hold on A-19 with basis `ts_case` **before** `ProposeRestriction` (17 `CreateHold`, two-person); G8 then sees it. `ApproveRestriction` passes the case's holds to 18's `OpenAccountReview` as `linked_hold_ids`, and 17's handler for `standing.account_review.opened` re-links those holds to the review (no second proposal) and aligns `SLA-HOLD-REVIEW` with `SLA-APPEAL`. `SLA-HOLD-REVIEW` starts at hold creation. The practitioner sees a held amount only once the account review is open; if no account review opens within `C5.hold_max_unnotified_hours` (default 24) the hold auto-releases with a DR. A breach of `SLA-HOLD-REVIEW` follows `C5.hold_breach_action` (auto-release unless a `finance_approver` renews once with a DR citing new evidence, `35` R-106).
3. **Approval transaction.** If the information-request review exists, the restriction is attached to it; otherwise `OpenAccountReview` and `ImposeRestriction` both run. Any kernel error rolls back everything, including the proposal's `approved` status. Interim restrictions use only `C4.permitted_interim_scopes` (`engagement`, `new_briefs`, `referee` by default; `account` only as `final` or `protective`), and a breach of `SLA-APPEAL` on an interim restriction follows `C4.interim_breach_action` (auto-lift unless a `ts_lead` renews once with a DR within one business day; `35` R-106, R-108).
4. **Notice.** 22 sends S-28 from `standing.restriction.imposed`; the DR snapshot is the preview the approver saw. The practitioner sees the role, not the name, of T&S decision-makers (D-40).
5. **Client asks to remove someone.** Not a case. `CloseCase` with `referred_to_ending` and the staff member is shown the A-10 route (§4.13).

### 4.3 Fraud finding: the only gateway to forfeiture

```mermaid
sequenceDiagram
  autonumber
  participant INV as Investigator
  participant APR as Legal approver or T&S lead
  participant OTS as OTS ops
  participant STD as STD kernel
  participant PAY as PAY
  participant PLT as Outbox
  INV->>OTS: RecordFraudFinding lines, findings, reasoning
  OTS->>PAY: ListHoldsForCase and line totals
  alt lines not all held under this case
    OTS-->>INV: 412 OPS.LINES_NOT_HELD_FOR_CASE
  else account review missing or practitioner account missing
    OTS-->>INV: 412 OPS.ACCOUNT_REVIEW_REQUIRED
  else ok
    OTS-->>INV: proposed
  end
  APR->>OTS: ApproveFraudFinding
  rect rgb(235,235,235)
  Note over OTS,PLT: one transaction
  OTS->>OTS: role in C5.fraud_approver_roles, differs, not excluded, holds still active
  OTS->>STD: RecordDecision FRAUD/find, second approver, evidence, C5
  OTS->>PLT: ops.case.fraud_finding_recorded
  end
  PLT-->>PAY: consumer marks lines forfeitable
  Note over PAY: ForfeitHeldLines only after an upheld or partly upheld appeal decision covering the lines
  PLT-->>STD: account review reason updated through the DR, notice S-28
  Note over STD: practitioner appeals, A-24 and A-25
  STD-->>PLT: standing.appeal.decided overturned
  PLT-->>OTS: consumer
  rect rgb(235,235,235)
  OTS->>STD: RecordDecision FRAUD/reverse with reverses_dr_id
  OTS->>PLT: ops.case.fraud_finding_reversed
  end
  PLT-->>PAY: RestoreForfeitedLines credit lines, release holds, late-pay credit per D-28
```

1. Standard of proof is the parameter version stored on the finding (`C5.fraud_standard_of_proof`, D-05). The approver UI shows it verbatim.
2. A fraud finding never deducts accepted pay that is not held: `affected_pay_line_ids` must already be in holds linked to the case (X3, X4).
3. Reversal is automatic on an overturning appeal decision (system actor with the appeal DR as cause); `ReverseFraudFinding` exists for corrections found by a lead.

### 4.4 Appeal outcomes flowing back into the case

```mermaid
sequenceDiagram
  autonumber
  participant STD as STD
  participant PLT as Outbox
  participant OTS as OTS consumer
  STD->>PLT: standing.appeal.submitted
  PLT->>OTS: subject is the case's account review
  OTS->>OTS: stage notice_sent to under_review
  STD->>PLT: standing.appeal.decided outcome and remedies
  PLT->>OTS: consumer
  alt overturned
    OTS->>OTS: close case restriction_overturned, reverse approved fraud finding
  else partly_upheld
    OTS->>OTS: close case restriction_upheld, reverse fraud finding if its reason was removed
  else upheld
    OTS->>OTS: close case restriction_upheld or fraud_finding_upheld
  end
  OTS->>PLT: ops.case.closed
  STD->>PLT: standing.restriction.lifted at review date
  PLT->>OTS: close case restriction_lifted if still notice_sent
```

Failure handling: consumer is idempotent through `platform.consumer_receipts`; an event for a case already `closed` is a no-op; an unknown account review ID is ignored (reviews not originated by a case).

### 4.5 Protective lock on account takeover

```mermaid
sequenceDiagram
  autonumber
  participant P as Practitioner E-50 or S-24 link
  participant INV as T&S investigator
  participant OTS as OTS
  participant PLT as Platform clocks and outbox
  participant IAM as IAM
  participant PAY as PAY
  participant COM as COM
  participant LEAD as T&S lead
  alt self report
    P->>OTS: ApplyProtectiveLock self_report
  else staff confirmed takeover
    INV->>OTS: ApplyProtectiveLock with takeover_suspected signal
  end
  rect rgb(235,235,235)
  Note over OTS,PLT: one transaction
  OTS->>OTS: insert lock active, DR PROTECT/lock
  OTS->>PLT: StartClock SLA-LOCK-NOTIFY and SLA-LOCK-REVIEW
  OTS->>PLT: outbox ops.protective_lock.applied
  end
  PLT-->>IAM: revoke all sessions, require recovery sign-in
  PLT-->>PAY: FreezeRecentPayoutMethods changed within pay.method_change_hold_hours
  PLT-->>COM: ops.protective_lock_applied to verified contact points not changed in 72 h
  COM-->>PLT: comms.message.sent
  PLT-->>OTS: stop SLA-LOCK-NOTIFY
  LEAD->>OTS: ReviewProtectiveLock within 1 business day
  alt takeover confirmed
    OTS->>OTS: confirmed, recovery requirements, DR PROTECT/review
  else no takeover
    OTS->>OTS: released, DR PROTECT/review
  end
  OTS->>PLT: ops.protective_lock.reviewed and stop SLA-LOCK-REVIEW
```

1. No rule applies a lock; `concurrent_distant_sessions` only raises a `takeover_suspected` signal.
2. If the notify clock breaches (provider down), the breach shows on A-01 with "Claimed publicly" if C4 is claimed; the manual path is a staff phone or alternate-email contact recorded as an audit event.
3. Pay owed is never withheld by a lock (C5); only payouts to a destination changed within `pay.method_change_hold_hours` are paused, and 17's `ResumePayoutMethods` resumes them on `ops.protective_lock.released`; 15 resumes reservations on the same event (`35` R-043).

### 4.6 Protected Assignments: opt-in, reservation guard, exposure, step-away

```mermaid
sequenceDiagram
  autonumber
  participant P as Practitioner E-56
  participant OTS as OTS
  participant WRK as WRK
  participant PLT as Outbox
  participant STF as STF
  P->>OTS: OptIntoProtectedAssignments categories, caps
  OTS->>WRK: GetTrainingStatus for required modules
  alt training missing
    OTS-->>P: not eligible, link to paid training
  else eligible
    OTS->>PLT: ops.protected.opted_in
    PLT-->>STF: Protected engagements may be offered
  end
  P->>WRK: ReserveNextBrief on a Protected engagement
  WRK->>OTS: GetExposureAllowance practitioner, engagement, categories, in-flight estimate max
  OTS-->>WRK: allowed, remaining daily and weekly seconds, warn_before_each
  alt not allowed
    WRK-->>P: Protected briefs hidden until reset date, W-07 state
  else allowed
    WRK-->>P: brief reserved, disclosure band shown
  end
  WRK->>PLT: work.work_session.closed with protected categories
  PLT->>OTS: RecordExposure
  OTS->>OTS: insert session entry, update counters
  opt cap reached
    OTS->>PLT: ops.protected.cap_reached
    PLT-->>WRK: release reservations beyond cap, time paid
  end
  P->>OTS: StepAwayFromProtected from E-56 or W-08
  OTS->>PLT: ops.protected.stepped_away
  PLT-->>WRK: release in-flight Protected briefs, time paid
  PLT-->>STF: remove from Protected matching only
```

1. **Allowance formula.** `effective_cap = min(C14 default for category, engagement override, personal cap)` per day and per ISO week (practitioner time zone). `allowed = opted_in ∧ categories ⊆ consented ∧ logged + in_flight_estimate_max ≤ effective_cap`. Using the estimate's upper bound means a brief cannot be started that would cross the cap; actual overrun (C1) is paid and still counted.
2. **Fail closed.** If the allowance query errors or a C14 cap parameter is unset, 15 must refuse the Protected reservation (X12) and show an honest unavailable state.
3. **No penalty.** Step-away emits nothing that 14, 16, 17, 18 or 19 treat as negative. The quarterly no-penalty audit (§7) checks the outcome statistically.
4. Time corrections on a Protected session (`work.time_correction.decided`) append a correcting entry, never update one.

### 4.7 Harmful-content report to welfare

```mermaid
sequenceDiagram
  autonumber
  participant P as Practitioner W-08
  participant WRK as WRK
  participant PLT as Outbox and clocks
  participant OTS as OTS
  participant COM as COM
  participant WL as Welfare lead A-23
  P->>WRK: ReportProblem harmful_content, send and step away
  WRK->>PLT: work.problem_report.submitted
  PLT->>OTS: consumer
  rect rgb(235,235,235)
  OTS->>OTS: OpenWelfareRequest kind harmful_content_report
  OTS->>PLT: StartClock SLA-WELFARE hours
  OTS->>PLT: ops.welfare_request.opened
  end
  Note over PLT,COM: A-01 welfare queue shows the request, 22 sends staff.welfare_request_opened
  WL->>OTS: AcknowledgeWelfareRequest
  OTS->>PLT: stop clock, ops.welfare_request.acknowledged
  WL->>OTS: RecordCounsellingReferral provider or manual
  OTS->>PLT: ops.welfare_request.referred
  opt project report rate above threshold
    OTS->>PLT: aggregate alert to delivery lead and standards review, no individual data
  end
```

At MVP (W-08 is MVP, A-23 is v1) the request appears in A-01's `welfare` queue and a minimal list view; the full A-23 monitor ships in v1.

### 4.8 Changing a commitment parameter

```mermaid
sequenceDiagram
  autonumber
  participant PR as Proposer A-27
  participant OW as Commitment owner
  participant OTS as OTS
  participant STD as STD kernel
  participant PLT as Outbox
  participant LED as LED
  participant CNT as CNT
  PR->>OTS: SetCommitmentParameter key, value, effective_from, rationale
  OTS->>OTS: validate type, compute is_weakening, enforce notice for weakening
  OW->>OTS: ApproveCommitmentParameter
  rect rgb(235,235,235)
  OTS->>OTS: approver differs, owner or other-function holder
  OTS->>STD: RecordDecision COMMIT/parameter
  OTS->>PLT: ops.commitment.parameter_changed
  OTS->>OTS: RecomputeClaimability, signed parameter set changed
  end
  LED->>OTS: method note for M-20 read from parameter history, no subscription
  CNT->>OTS: getParameter at render time
  Note over OTS: getParameter key at time returns the version effective at that time
```

1. Rows effective in the past are never created: `effective_from ≥ approved_at`.
2. Values locked into a placement at start (notice days, 14) are not changed by a later parameter version; consumers pass the placement's start time or locked value, never `now()`.
3. Changing a signed parameter set moves a `claimable` commitment to `not_claimable` until re-signed. Proposers see this consequence on the confirm sheet.

### 4.9 Sign-off, the claimability gate and auto-revocation

```mermaid
flowchart TB
  T["Trigger<br/>sign-off · parameter approved · test result · staff grant change · nightly"] --> G0["RecomputeClaimability C#"]
  G0 --> G1{"Owner set and<br/>version effective?"}
  G1 -->|"no"| NC["not_claimable"]
  G1 -->|"yes"| G2{"All parameter keys<br/>approved and effective?"}
  G2 -->|"no"| NC
  G2 -->|"yes"| G3{"Every required control<br/>passing in CI and production<br/>within max age?"}
  G3 -->|"no"| NC
  G3 -->|"yes"| G4{"Metrics live in 20?"}
  G4 -->|"no"| NC
  G4 -->|"yes"| G5{"Ops, Legal, Finance sign-offs<br/>valid for this parameter set,<br/>enough distinct people?"}
  G5 -->|"no"| NC
  G5 -->|"yes"| G6{"Two-person commitment?"}
  G6 -->|"no"| OK["claimable, ready to announce,<br/>or stays claimed"]
  G6 -->|"yes"| G7{"Enough eligible humans<br/>per two-person rule?"}
  G7 -->|"no"| NC
  G7 -->|"yes"| OK
  NC --> W{"Was it claimable or claimed?"}
  W -->|"yes, objective failure"| RV["Auto revoke<br/>DR COMMIT/revoke · claimability_changed<br/>23 swaps to fallback copy"]
  W -->|"yes, sign-off withdrawn"| NC2["not_claimable<br/>claimability_changed"]
  W -->|"no"| NOP["No change"]
  OK --> EM["If changed: DR COMMIT/claimable<br/>ops.commitment.claimability_changed"]
```

This is how K4 and D-73 are enforced: with one founder, C4 and C5 cannot pass G7, so their gated copy stays on the pre-live variant. External contracted people get staff accounts in 10 (`iam.staff_members.is_external = true`, scoped grants, MFA): one `appeals_reviewer`, one `finance_approver` (fractional bookkeeper), one QA/Standards approver, and the Practitioner Advocate when C4 is claimed; `ops.signoff_min_distinct_people = 2`. A-27 keeps each affected commitment `not_claimable` until two eligible humans exist for every two-person rule it depends on, and D-73 owns which commitments go live (`35` R-087). Even when the gate passes, the commitment is only `claimable` ("ready to announce"); copy goes live only after `AnnounceCommitment` moves it to `claimed` (`35` R-116).

### 4.10 Enforcement tests: CI results and production probes

```mermaid
sequenceDiagram
  autonumber
  participant CI as GitHub Actions
  participant API as POST api jobs ops.record_enforcement_tests
  participant OTS as OTS
  participant JOB as Cron ops.run_control_probes
  participant MOD as Module commands
  CI->>API: signed token, commit sha, test results JSON
  API->>OTS: RecordEnforcementTestResult per control test_name
  alt unknown test_name
    OTS-->>API: rejected, alert data_owner, never silently ignored
  else known
    OTS->>OTS: append result, RecomputeClaimability on fail
  end
  JOB->>OTS: list prod_probe controls
  loop each control
    JOB->>MOD: invoke command with a deliberately incomplete input in a transaction that always rolls back
    MOD-->>JOB: expected precondition error code or not
    JOB->>OTS: RecordEnforcementTestResult production pass or fail
  end
  OTS->>OTS: on fail, auto revoke claimability, ops.enforcement_test.failed
```

Test names are canonical `<owner>.<segments>` IDs (ADR-0027, `35` R-146): owners are the 17 schema names plus `sec` and `e2e`; CI first calls the job `ops.list_enforcement_tests` (with `CI_JOB_TOKEN_SECRET`, accepted only for this and `ops.record_enforcement_tests` among ops jobs) to learn which registered tests must appear, and a registered test missing from the run is recorded as `error`. 32's journeys and hand-offs register as `e2e.j1_…`–`e2e.j7_…` and `e2e.handoff_<nn>`.

Probes run as a dedicated `system` actor `ops.control_probe` against a synthetic practitioner and tenant created for probing, inside a transaction that ends in `ROLLBACK`, so nothing persists except the result row (written in a separate transaction). Probe examples: `ImposeRestriction` without evidence → `STANDING.RESTRICTION_REQUIRES_EVIDENCE`; `CreateAdjustment` negative without fraud DR → `PAY.NEGATIVE_ADJUSTMENT_REQUIRES_FRAUD_FINDING`; `RaisePlacementRate` with a lower rate → `STAFFING.RATE_DECREASE_FORBIDDEN`; `ApproveRestriction` by the proposer → `OPS.SECOND_APPROVER_REQUIRED`; activating a rule with input `input.keystrokes` → `OPS.RULE_INPUT_FORBIDDEN`.

### 4.11 Ops home (A-01): queue projection and "Open next item"

```mermaid
sequenceDiagram
  autonumber
  participant PLT as Platform clocks
  participant OTS as OTS projection
  participant S as Staff A-01
  participant LED as LED
  participant OWN as Owning page and module
  PLT->>OTS: platform.sla_clock.started, at_risk, breached, stopped
  OTS->>OTS: upsert queue_items by clock id, ordered by last_event_id
  S->>OTS: GetOpsHome
  OTS->>PLT: ListAtRiskClocks
  OTS->>OWN: ListPayRuns, ListDisputesAndHolds, GetApplicantQueue, ListRecentDecisions
  OTS->>LED: GetCommitmentHealthTiles
  OTS-->>S: tiles with as-of, queue table filtered by permissions and scopes
  S->>OTS: GetNextQueueItem
  OTS-->>S: oldest at-risk item in permitted queues, not excluded
  S->>OWN: redirect to owning page with assign intent
  OWN->>OWN: owning module's assign command, conflict check
```

1. The projection never assigns work; assignment stays with the owning module (AP9). "Open next item" is a query plus redirect. A-01 tiles and A-27 evidence read the owning modules' queries (`platform.ListAtRiskClocks`, `pay.ListPayRuns`, `pay.ListDisputesAndHolds`, `vetting.GetApplicantQueue`, `standing.ListRecentDecisions`) at request time; 25 subscribes to no producer event for A-01, and producers strike 25 from their "A-01" consumer links (`35` R-035).
2. If 20 is unavailable, tiles render "Unavailable since hh:mm, figures not shown rather than estimated" and the queue table still renders (A-01 error state).
3. Visibility: a staff member sees a queue only with its `permission`, and items only within client and field scope (`app.staff_can(permission, lab_org_id, field_id)`). Users with no queues (Legal) see tiles and the A-27 link only.
4. "Recent decisions feed" reads 18's `ListRecentDecisions` (added by `35` R-109; Q-25-04 resolved); "Sample for second look" calls `DrawDecisionSample`.

### 4.12 Separation of duties and the two-person rule

The Ops §0.5 catalogue is a versioned, pure TypeScript policy exported from `@pantheons/contracts/ops` (`sodPolicy`, `assertSeparationOfDuties`; modules import only contracts packages, ADR-0026, `35` R-145). Eligible approvers include external contracted staff accounts (`iam.staff_members.is_external = true`, `35` R-087). Every module's command calls it with the action key, the actor, the second approver and the case's conflict exclusion set from 18. It holds no state, so calling it is not a cross-module write. Each rule has an enforcement control and test in §2.2.22.

```mermaid
flowchart TB
  C["Command with sod action key"] --> P["sodPolicy.get action key"]
  P --> F{"Field qualification gate?"}
  F -->|"yes"| FQ{"Actor qualified in field<br/>or taxonomy parent?"}
  FQ -->|"no"| E1["OPS.FIELD_QUALIFICATION_REQUIRED"]
  FQ -->|"yes"| X
  F -->|"no"| X{"Actor in conflict exclusions?"}
  X -->|"yes"| E2["OPS.ACTOR_EXCLUDED"]
  X -->|"no"| TP{"Two-person rule?"}
  TP -->|"no"| OK["Proceed, DR actor only"]
  TP -->|"yes"| A{"Second approver present,<br/>differs, holds approver role?"}
  A -->|"no"| E3["OPS.SECOND_APPROVER_REQUIRED"]
  A -->|"yes"| AX{"Approver excluded or<br/>same team where required?"}
  AX -->|"yes"| E4["OPS.APPROVER_NOT_INDEPENDENT"]
  AX -->|"no"| OK2["Proceed, DR records second_approver_id"]
```

| SoD rule key | Action (owning module) | Actor role | Second approver role | Different team | Field gate |
|---|---|---|---|---|---|
| `restriction.impose` | `ops.ApproveRestriction` → `standing.ImposeRestriction` | `ts_investigator` | `ts_lead` or `legal_approver` | yes | no |
| `fraud.find` | `ops.ApproveFraudFinding` | `ts_investigator` | role in `C5.fraud_approver_roles` | yes | no |
| `case.account_waiver` | `ops.WaiveAccountRequest` | `ts_investigator` or `ts_lead` | `legal_approver` | yes | no |
| `protective_lock.review` | `ops.ReviewProtectiveLock` | (applier) | `ts_lead` reviews after the fact | no | no |
| `commitment.parameter` | `ops.ApproveCommitmentParameter` | any `commitment_parameters:configure` | commitment owner or other-function sign-off holder | yes when owner proposed | no |
| `exposure_cap.override` | `ops.ApproveExposureCapOverride` | `delivery_lead` | `welfare_lead` | yes | no |
| `signal_input.reclassify` | `ops.SetSignalInputClass` | `data_owner` | `legal_approver` | yes | no |
| `pay.hold` | `pay.CreateHold` | `finance_preparer` | `finance_approver` | no | no |
| `pay.run` | `pay.ApprovePayRun` | `finance_preparer` | `finance_approver` | no | no |
| `pay.clawback` | `pay.ForfeitHeldLines` | `finance_approver` | (requires approved fraud finding) | — | no |
| `standards.publish` | `labs.PublishStandardRelease` | lab approver | `standards_author` (ours) | yes | yes |
| `engagement.end_early` | `staffing.IssueEndingNotices` (early) | `delivery_lead` | `supply_ops` lead | yes | no (yes when reason is quality) |
| `ledger.freeze` | `ledger.FreezeQuarter` | `data_owner` | Legal + Finance sign-off | yes | no |
| `staff_access.grant_above_read` | `iam.GrantStaffAccess` | `security_admin` | manager of grantee | yes | no |
| `vetting.decide` | `vetting.DecideApplication` | `vetting_reviewer` | second reviewer in medicine and law (D-47) | no | yes |
| `challenge.decide` | `quality.DecideChallenge` | second Referee | — | — | yes |
| `appeal.decide` | `standing.PublishAppealDecision` | `appeals_reviewer` | — (independence via exclusions) | — | where quality-based |

### 4.13 A client asks for a practitioner to be removed

```mermaid
flowchart LR
  REQ["Lab asks to remove a practitioner"] --> Q{"Rule breach with evidence?"}
  Q -->|"no"| END["Engagement ending on A-10<br/>notice or wind-down pay, C2<br/>reason ENG-END client scope"]
  Q -->|"yes, evidence exists"| CASE["OpenCase with findings and evidence<br/>normal G1 to G10 path"]
  Q -->|"lab request is the only basis"| END
```

The lab's request alone is never evidence (A-22 edge case). A staff member who tries to propose a restriction citing only a lab issue gets `OPS.FINDING_REQUIRES_EVIDENCE`.

---

## 5. Commands, queries, events

### 5.1 Commands

Names follow `03` §3.16, with three refinements that keep the two-person rule explicit: `03`'s `RecordFraudFinding` (two-person) is split into `RecordFraudFinding` (propose) + `ApproveFraudFinding`; `SetExposureCap` is split into `ProposeExposureCapOverride` + `ApproveExposureCapOverride` (network defaults are `C14.*` parameters set through `SetCommitmentParameter`); `RequestCounselling` is `OpenWelfareRequest` with `kind = counselling`. `AssignCase`, `ReviewProtectiveLock`, `ReleaseProtectiveLock`, `ApproveCommitmentParameter` and the rule, sample and version commands are additions.

"DR [family]" means the command calls 18's `RecordDecision` in its transaction with that reason-code family. All staff commands take an `idempotencyKey` (UUID) and store the result in `platform.idempotency_keys` for 24 h unless "natural" is stated.

**Signals and rules**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `ops.DefineTsRule` | ts_lead | ruleKey, signalType, detectorKind, inputs[], params | Inputs exist in catalogue | `ts_rules` draft + inputs | `OPS.UNKNOWN_INPUT` | key | A-21 (rules tab) |
| `ops.ActivateTsRule` | ts_lead | ruleId | Draft; C9 trigger passes | active; previous version retired | `OPS.RULE_INPUT_FORBIDDEN`, `OPS.RULE_INPUT_NOT_DISCLOSED` | natural (status) | A-21 |
| `ops.RetireTsRule` | ts_lead | ruleId, reason | Active | retired | `CONFLICT` | natural | A-21 |
| `ops.SetSignalInputClass` | data_owner + legal_approver (2p) | inputKey, c9Class, disclosedOnM11Version, decisionRef | Downgrade from `forbidden` impossible for seeded spyware keys | Catalogue row updated; DR [COMMIT/monitoring_input]; active rules using a newly `forbidden` input are retired in the same transaction | `OPS.SPYWARE_INPUT_IMMUTABLE`, `OPS.SECOND_APPROVER_REQUIRED` | key | A-27 (C9 detail) |
| `ops.RecordSignal` | system (rule job, consumers), ts_investigator, support_agent (report from a ticket) | sourceKind, ruleId?, signalType, severity, subjectPractitionerId, labOrgId?, facts, reporter?, reportText?, dedupeKey, `origin {module, ref}?` (echoed in `ops.signal.recorded`, `35` R-162) | Rule active if `rule`; subject exists (sync `profile.GetProfile`) | `ts_signals` new; triage clock; `ops.signal.recorded` | `OPS.RULE_INACTIVE` | `dedupe_key` | A-21, E-53 (via 24) |
| `ops.DismissSignal` | ts_investigator | signalIds[] (bulk only if all `low`), reasonCode, reasoning | Status `new`; actor not excluded | dismissed; DR [TS-SIGNAL/dismiss] per signal; `ops.signal.dismissed` | `OPS.BULK_DISMISS_SEVERITY` | key | A-21 |
| `ops.ReopenSignal` | ts_lead | signalId, reasoning | Dismissed | new; DR [TS-SIGNAL] reversing dismissal | — | key | A-21 |
| `ops.MergeSignal` | ts_investigator | signalId, intoSignalId | Same subject | merged | `OPS.MERGE_SUBJECT_MISMATCH` | natural | A-21 |

**Cases**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `ops.OpenCase` | ts_investigator; system (from 16 finding, 11 forgery) | caseType, signalIds[] or originRef, labOrgId?, caseGroupId? | Actor not the subject; signals `new` | `ts_cases` investigating; signals triaged; 18 `ComputeConflictExclusions`; DR [TS-CASE/open]; `ops.case.opened`; if disclosure `at_opening`, requires `RequestPractitionerAccount` in same request | `OPS.ACTOR_EXCLUDED`, `OPS.SIGNAL_NOT_OPEN` | key | A-21, A-15 |
| `ops.AssignCase` | ts_lead, ts_investigator (take next) | caseId, assigneeId | Assignee not excluded; holds `ts_cases:write` scoped to `lab_org_id` | assignee set; exclusions recomputed; audit | `OPS.ACTOR_EXCLUDED` | natural | A-21, A-22 |
| `ops.AttachSignalToCase` | ts_investigator | caseId, signalId, isIndependent | Case not closed | `case_signals`; signal triaged | — | natural | A-22 |
| `ops.LinkCaseEvidence` | ts_investigator | caseId, findingId?, fileId or existing evidenceItemId, role, isDetectorOutput, practitionerVisible, redactionReason? | File registered (26 `RegisterUpload`) | 18 `AttachEvidence` kernel (immutable hashed copy); `case_evidence_links` link | `STANDING.REDACTION_REASON_REQUIRED` | key | A-22 |
| `ops.UnlinkCaseEvidence` | ts_investigator | caseId, evidenceItemId, reasonCode | Case `investigating` | unlink row (evidence item itself stays) | `CONFLICT` | key | A-22 |
| `ops.AddFinding` | ts_investigator | caseId, category, ruleRefKind, ruleRef, statement | Case `investigating` | `case_findings` assert; text in `case_texts` | `VALIDATION` | key | A-22 |
| `ops.WithdrawFinding` | ts_investigator | findingId, reason | Not cited by an approved proposal | withdraw row | `OPS.FINDING_IN_APPROVED_ACTION` | key | A-22 |
| `ops.RequestPractitionerAccount` | ts_investigator | caseId, questions (template version) | No open request | 18 `OpenAccountReview` kind `information_request`; `account_request_status = requested`; due date from `C4.account_response_window_days`; practitioner sees E-41 | `PLATFORM.PARAMETER_NOT_SET` | key | A-22, E-41 |
| `ops.WaiveAccountRequest` | ts_lead + legal_approver (2p) | caseId, reasoning | Case type in (`fraud`,`account_sharing`,`impersonation`) | `waived`; DR [TS-CASE/account_waiver] | `OPS.SECOND_APPROVER_REQUIRED` | key | A-22 |
| `ops.DraftProposal` | ts_investigator | caseId, scope, engagementId?, isInterim, reviewOn, reasonCode, reasoning, evidenceItemIds, payEffect, holdIds, templateVersionId | Case `investigating` | `proposed_actions` draft | — | key | A-22 |
| `ops.ProposeRestriction` | ts_investigator | proposalId, previewChecklist, practitionerSnapshotSha256 | G1–G9 | proposed; case `restriction_proposed`; `ops.case.restriction_proposed` | see §4.2 | natural | A-22 |
| `ops.WithdrawProposal` / `ops.RejectProposal` | proposer / approver | proposalId, reason | proposed or draft | withdrawn / rejected; case `investigating` | `CONFLICT` | natural | A-22 |
| `ops.ApproveRestriction` | ts_lead or legal_approver (2p) | proposalId | G1–G10 | approved; 18 `OpenAccountReview` (if none; carries `linked_hold_ids`, `35` R-095) + `ImposeRestriction`; DR [RESTRICT/impose] with second approver, snapshot, review route, `SLA-APPEAL`; case `notice_sent`; `ops.case.restriction_approved` | §4.2; any 18 kernel error | natural | A-22 |
| `ops.RecordFraudFinding` | ts_investigator | caseId, basisFindingIds, payLineIds, reasoning | §3.4 | proposed | `OPS.LINES_NOT_HELD_FOR_CASE`, `OPS.ACCOUNT_REVIEW_REQUIRED`, `OPS.PRACTITIONER_ACCOUNT_MISSING` | key | A-22 |
| `ops.ApproveFraudFinding` | legal_approver or ts_lead (2p, per `C5.fraud_approver_roles`) | fraudFindingId | §3.4 | approved; DR [FRAUD/find]; `ops.case.fraud_finding_recorded` | `OPS.SECOND_APPROVER_REQUIRED`, `OPS.APPROVER_ROLE_NOT_PERMITTED` | natural | A-22 |
| `ops.RejectFraudFinding` / `ops.WithdrawFraudFinding` | approver / proposer | fraudFindingId, reason | proposed | rejected / withdrawn | — | natural | A-22 |
| `ops.ReverseFraudFinding` | system (appeal consumer); ts_lead + legal_approver (2p) | fraudFindingId, causeDrId or reasoning | approved | reversed; DR [FRAUD/reverse]; `ops.case.fraud_finding_reversed` | — | natural | A-22, A-25 |
| `ops.CloseCase` | ts_investigator, ts_lead; system (appeal consumer) | caseId, outcome, reasoning | §3.2 | closed; DR [TS-CASE/close]; `ops.case.closed`; closes an information-only account review through 18 | `OPS.CASE_HAS_OPEN_PROPOSAL` | natural | A-22 |

**Protective locks**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `ops.ApplyProtectiveLock` | practitioner (self), ts_investigator | practitionerId, trigger, signalId? | No open lock; actor kind ≠ system | active; DR [PROTECT/lock]; clocks `SLA-LOCK-NOTIFY`, `SLA-LOCK-REVIEW`; `ops.protective_lock.applied` | `OPS.LOCK_ALREADY_OPEN`, `OPS.AUTOMATED_LOCK_FORBIDDEN` | natural (one open lock) | E-50, A-21 |
| `ops.ReviewProtectiveLock` | ts_lead | lockId, outcome, recoveryRequirements | Reviewer ≠ applier | confirmed or released; DR [PROTECT/review]; stop review clock; `ops.protective_lock.reviewed` (+ `.released`) | `OPS.REVIEWER_MUST_DIFFER` | natural | A-21 |
| `ops.ReleaseProtectiveLock` | ts_lead; system after recovery steps | lockId | Requirements met (sync queries 10, 11, 17) | released; DR [PROTECT/release]; `ops.protective_lock.released` | `OPS.RECOVERY_INCOMPLETE` | natural | A-21 |

**Protected Assignments and welfare**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `ops.OptIntoProtectedAssignments` | practitioner | categories[], personalCaps?, warnBeforeEach, consentDocumentVersionId, sourcePageId | Eligible (training); categories active | consent row `opted_in`; `ops.protected.opted_in` | `OPS.PROTECTED_NOT_ELIGIBLE`, `OPS.CONSENT_VERSION_STALE` | key | E-56, E-04, M-05 |
| `ops.UpdateProtectedSettings` | practitioner | categories[], personalCaps, warnBeforeEach | Opted in; caps ≤ effective default | consent row `update`; `ops.protected.settings_changed` | `OPS.PERSONAL_CAP_ABOVE_DEFAULT` | key | E-56 |
| `ops.StepAwayFromProtected` | practitioner | sourcePageId, talkToSomeone? | Opted in | consent row `step_away`; `ops.protected.stepped_away`; optional welfare request | — | natural | E-56, W-08, W-01 |
| `ops.ProposeExposureCapOverride` / `ops.ApproveExposureCapOverride` | delivery_lead / welfare_lead (2p) | engagementId, categoryKey?, caps, effectiveFrom, rationale | Engagement `protected`; caps ≤ default | override approved; DR [WELFARE/cap_override] | `OPS.CAP_OVERRIDE_ABOVE_DEFAULT` | key | A-23, A-07 |
| `ops.RecordExposure` | system (consumer of `work.work_session.closed`, `work.time_correction.decided`) | workSessionId, practitionerId, engagementId, categoryKeys, focusedSeconds, startedAt | Session is Protected | entry + counters; `ops.protected.cap_reached` when crossing | — | `work_session_id` unique | — |
| `ops.OpenWelfareRequest` | practitioner; system (W-08 consumer); support staff from a ticket | kind, sourcePageId, problemReportId?, briefId?, message?, `origin {module, ref}?` (echoed in `ops.welfare_request.opened`, `35` R-162) | — | open; `SLA-WELFARE`; `ops.welfare_request.opened` | `PLATFORM.PARAMETER_NOT_SET` | key / `problem_report_id` | E-56, E-53, W-08 |
| `ops.AcknowledgeWelfareRequest` | welfare_lead | welfareRequestId, note? | open | acknowledged; stop clock; `ops.welfare_request.acknowledged` | `CONFLICT` | natural | A-23, A-01 |
| `ops.RecordCounsellingReferral` | welfare_lead | welfareRequestId, providerKey, mode, providerReference? | acknowledged | referral; request `referred`; `ops.welfare_request.referred` | — | key | A-23 |
| `ops.AttestCounsellingAttendance` (v1) | practitioner | referralId, sessionNo | referred | `attendance_attested_at`; the attestation is part of 17's paid `counselling_session` source (`35` R-111) | `CONFLICT` | natural | E-56 |
| `ops.RecordReferralDeclined` | practitioner, welfare_lead | referralId | referred | declined | — | natural | E-56, A-23 |
| `ops.CloseWelfareRequest` | welfare_lead; practitioner (withdraw) | welfareRequestId, closeReason | not closed | closed | — | natural | A-23, E-56 |

**Commitment Register**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `ops.DefineCommitment` | data_owner | code, nameKey, phase, ownerFunction, fallbackCopyKey | Code unused | commitment `not_claimable` | `CONFLICT` | natural (code) | A-27 |
| `ops.SetCommitmentOwner` | data_owner + exec sign-off holder (2p) | commitmentId, ownerStaffId | Owner holds a staff grant | owner set; DR [COMMIT/owner]; recompute | — | key | A-27 |
| `ops.DraftCommitmentVersion` / `ops.SubmitCommitmentVersionForSignoff` / `ops.ReturnCommitmentVersion` | owner, data_owner | commitmentId, policyDocumentVersionId, metricKeys, parameterKeys, enforcingPages | §3.10 | version state changes | `OPS.METRIC_UNKNOWN` (sync `ledger.GetMetricStatus`) | key | A-27 |
| `ops.DefineEnforcementControl` | data_owner | commitmentId, controlKey, testName, enforcingModule, commandName, probeKind, twoPersonRuleKey? | Test name unique | control active | `CONFLICT` | natural | A-27 |
| `ops.SetCommitmentParameter` | holder of `commitment_parameters:configure` (owner, ops, finance) | paramKey, value, effectiveFrom, rationale, decisionRef | §3.11 | proposed | `OPS.PARAMETER_TYPE_INVALID`, `OPS.WEAKENING_NOTICE_TOO_SHORT` | key | A-27 |
| `ops.ApproveCommitmentParameter` / `ops.RejectCommitmentParameter` / `ops.WithdrawCommitmentParameter` | owner or other-function holder (2p) / same / proposer | parameterId | §3.11 | approved: DR [COMMIT/parameter], `ops.commitment.parameter_changed`, recompute | `OPS.SECOND_APPROVER_REQUIRED` | natural | A-27 |
| `ops.SignOffCommitment` / `ops.WithdrawSignOff` | ops lead (`data_owner`), `legal_approver`, `finance_approver` | commitmentVersionId, function | Signer holds the function's role; version `in_signoff` or `effective` | sign-off row; DR [COMMIT/signoff]; recompute | `OPS.SIGNER_ROLE_MISMATCH` | natural (version, function, signer) | A-27 |
| `ops.AnnounceCommitment` / `ops.WithdrawCommitmentAnnouncement` | commitment owner + a sign-off holder of another function (2p) / owner | commitmentId, reasoning | `claimable` (announce) or `claimed` (withdraw); gate re-checked | `claimed` / `claimable`; DR [COMMIT/announce]; `ops.commitment.claimability_changed` (23 switches gates live or back to pre-live). Announcing is a decision, not a side effect (`35` R-116) | `OPS.NOT_CLAIMABLE` | natural | A-27 |
| `ops.RevokeClaimability` | any sign-off holder, owner; system (auto) | commitmentId, reason | claimable or claimed | revoked; DR [COMMIT/revoke]; `ops.commitment.claimability_changed` | `CONFLICT` | natural | A-27, A-01 |
| `ops.RecomputeClaimability` | system | commitmentId | — | §4.9; may emit `ops.commitment.claimability_changed` | — | natural (pure recompute) | — |
| `ops.RecordEnforcementTestResult` | system (CI job endpoint with `CI_JOB_TOKEN_SECRET`, probe job) | testName (canonical `<owner>.<segments>`, `35` R-146), environment, runKind, commitSha, outcome, runAt | Test name registered | result row; on `fail` in production: recompute (auto-revoke) and `ops.enforcement_test.failed` | `OPS.UNKNOWN_TEST_NAME` | `(test_name, environment, commit_sha, run_at)` | A-27 |

**Queues, QA-of-ops, moderation**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `ops.ApplyClockEventToQueue` | system (consumer of 26's clock events only) | clock event | Clock maps to a queue | upsert `queue_items` | — | `last_event_id` ordering | A-01 |
| `ops.EraseOnAccountDeletion` | system (`ops.on_account_deleted`, registered eraser, `35` R-123, R-124) | practitionerId, closureId | `platform.IsUnderLegalHold(practitioner)` first; held rows get a `held` receipt | Deletes welfare requests and counselling referrals per the `welfare` policy, protected consents and exposure entries (retention-deletable rows, whole-row delete); case records kept under `ts_case`; `platform.RecordDeletionReceipt(kind = 'account_deletion', closure_id, module = 'ops', status)` | — | `closure_id` | E-51 |
| `ops.DrawDecisionSample` | any `*_lead` role | scope, size | — | sample + items (seeded random from 18 `ListRecentDecisions`) | — | key | A-01 |
| `ops.RecordSampleReview` | lead | itemId, verdict, note | Reviewer not the DR actor or approver | verdict set once; `reversal_recommended` opens a queue item for the owning lead | `OPS.ACTOR_EXCLUDED` | natural | A-01 |
| `ops.DecideModerationReport` (v2) | community moderator; legal_approver for legal removals | reportId, action, rule, publicSummary | §3.14 | action; DR [MODERATE/<action>]; `ops.moderation.action_published` | `OPS.REMOVAL_REQUIRES_RULE`, `OPS.ACTOR_EXCLUDED` | natural | A-28 |

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `ops.GetOpsHome` | staff | Commitment tiles (20 `GetCommitmentHealthTiles`), queue table counts (open, mine, unassigned, due today, breached, oldest age, 7-day median) and at-risk clocks (26 `ListAtRiskClocks`), breaches needing explanation, incoming load (12 `GetApplicantQueue`, 17 `ListDisputesAndHolds`), upcoming irreversible events (17 `ListPayRuns`, 14, 20 queries), recent decisions (18 `ListRecentDecisions`); all through queries, no event subscriptions (`35` R-035) | Queues by permission; items by client/field scope; tiles for all staff (D-58) | A-01 |
| `ops.ListQueueItems` | staff | Items for a queue with SLA pill data | Same | A-01, nav counts |
| `ops.GetNextQueueItem` | staff | Oldest at-risk permitted item where actor not excluded, plus owning page route | Same | A-01 |
| `ops.ListSignalsAndCases` | ts_investigator, ts_lead | Tabs: signals (untriaged), open cases (stage, informed?, pay held?, clocks), active restrictions (18 `ListRestrictions`, case-originated and other), closed 90 days | `ts_cases:read` scoped to tenant | A-21 |
| `ops.GetCase` | ts_investigator, ts_lead, legal_approver, appeals_reviewer (read-only, for A-25 context) | Header, conflict panel (18 exclusions with rule), evidence locker, findings, account status, proposals with checklist, fraud findings, context rail (prior cases, 16 review summary), audit drawer (26) | `ts_cases:read`; PII masked; reveals logged | A-22, A-25 |
| `ops.GetProposalPreview` | ts_investigator, approver | Rendered E-41 and S-28 (22 `PreviewTemplate`) with computed dates and lint | Same | A-22 |
| `ops.GetProtectiveLockStatus` | practitioner (own), ts staff | Lock state, recovery steps, review due date | Owner or `protective_locks:read` | E-50, S-05, A-21 |
| `ops.GetProtectedSettings` | practitioner (own) | Categories, terms (premium from 17 `GetRateTables`, caps from parameters), personal settings, this week's exposure, cap reset date, eligibility reason, counselling info | Owner | E-56, W-01 |
| `ops.GetExposureAllowance` | 15 (sync inside `ReserveNextBrief`), 14 (matching filter) | `{allowed, reason, remaining_daily_seconds, remaining_weekly_seconds, warn_before_each, reset_at}` | System or owner | W-01, E-23 |
| `ops.GetWelfareOverview` | welfare_lead (individual); delivery_lead (aggregate) | Requests queue, per-project exposure vs cap (suppressed below `ops.welfare_small_n`), override log, no-penalty audit results | Individual rows only with `welfare:read_individual` | A-23, A-07 |
| `ops.GetCommitmentRegister` | all staff (read); marketing/comms (read) | Rows C1–C22: owner, policy version, enforcing pages, controls pass/fail, metric status, sign-off ticks, claimability, claimed-on pages, last breach | `commitments:read` | A-27 |
| `ops.GetCommitmentDetail` | same | Parameters with history, test results, breaches 90 days, public pages | Same | A-27 |
| `ops.GetCommitmentStatus` | 23 (copy gating, server-side), public pages | `{code, claimability, as_of}` | Public (no internal detail) | All gated copy, M-07 |
| `ops.GetCommitmentParameter` (`getParameter`) | every module, public pages | Value, unit, version, effective_from for (key, at) | Public for keys flagged `public_copy`; otherwise system/staff | Any page stating a value (E-40, E-42, M-07, M-10) |
| `ops.GetSignalInputCatalogue` | 23 (M-11), staff | Inputs with class and description | Public summary of `allowed`/`disclosure_required`/`forbidden` | M-11, A-27 |
| `ops.ListSeparationOfDutiesRules` | staff, A-29 | SoD catalogue version with eligible-people counts | `commitments:read` | A-27, A-29 |
| `ops.GetModerationLog` (v2) | public (log), moderators (queue) | Public log entries; queue | Public log rows only | A-28, M-17 |
| `ops.ExportPractitionerData` | 10 exporter registry | `34` §9.4 parts: the practitioner's welfare requests and referrals, protected consents, exposure entries and counters, protective locks; T&S case data only as the practitioner-visible DRs already exported by 18 (`35` R-124, R-125) | System, for the subject only | E-49 |

### 5.3 Events published

All events are `pii: pseudonymous` with IDs only; `subject_practitioner_id` set where a practitioner is affected. Events marked † are additions to `03_domain_model.md` §3.16, now in the `31` §3 registry (`35` R-067; Q-25-01 resolved). The Consumers column is informational and regenerated from consumers' subscriber registries (`35` R-032); 20 appears only as "(20) reporting view" (`35` R-033).

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `ops.signal.recorded` | 1 | Signal created | signal_id, signal_type, severity, source_kind, rule_key, rule_version, `origin?` (`35` R-162) | 24 (`LinkEscalationResult` when `origin` is a ticket), 22 (`staff.critical_signal` for `critical`, v1), analytics |
| `ops.signal.dismissed` † | 1 | Signal dismissed | signal_id, reason_code, decision_record_id | Audit/analytics only (rule precision) |
| `ops.case.opened` | 1 | Case opened | case_id, case_type, origin, lab_org_id (null when the case concerns no one tenant) | analytics (16 struck, `35` R-032: 16 closes investigations on `.restriction_approved` and `.closed`, R-062) |
| `ops.case.restriction_proposed` | 1 | Proposal submitted | case_id, proposal_id, scope, pay_effect | 22 (`staff.restriction_approval_needed`, v1; the approver queue item is on A-01/A-22), analytics |
| `ops.case.restriction_approved` | 1 | Approval committed | case_id, proposal_id, account_review_id, restriction_id, decision_record_id | 16 (close linked investigation, `35` R-062), (20) reporting view (removals funnel) |
| `ops.case.fraud_finding_recorded` | 1 | Fraud finding approved | case_id, fraud_finding_id, pay_line_ids, amount, decision_record_id | 17 (forfeit permitted after the appeal decision), 18 (Standing history), (20) reporting view |
| `ops.case.fraud_finding_reversed` † | 1 | Fraud finding reversed | case_id, fraud_finding_id, reverses_decision_record_id | 17 (`RestoreForfeitedLines`, `35` R-046), (20) reporting view |
| `ops.case.closed` | 1 | Case closed | case_id, outcome, decision_record_id | 16 (close linked investigation, `35` R-062), 17, 18, (20) reporting view (funnel), analytics |
| `ops.protective_lock.applied` | 1 | Lock applied | lock_id, trigger, decision_record_id | 10 (revoke sessions), 17 (`FreezeRecentPayoutMethods`), 15 (suspend reservations), 22 (`ops.protective_lock_applied`, p0, `contact_point:verified`) (`35` R-043) |
| `ops.protective_lock.reviewed` † | 1 | Lock reviewed | lock_id, outcome, recovery_requirements | 10 (recovery requirements, `35` R-043), 22 (`ops.protective_lock_update`, integration round 2) |
| `ops.protective_lock.released` † | 1 | Lock released | lock_id | 10 (sign-in allowed), 15 (resume reservations), 17 (`ResumePayoutMethods`) (`35` R-043), 22 (`ops.protective_lock_update`, integration round 2) |
| `ops.protected.opted_in` | 1 | Opt-in | practitioner_id, categories | 14 (Protected matching, `35` R-067), 15 |
| `ops.protected.settings_changed` † | 1 | Settings updated | practitioner_id, categories | 14 (`35` R-067), 15 (`RecheckEligibility`, `35` R-047) |
| `ops.protected.stepped_away` | 1 | Step-away | practitioner_id, source_page_id | 15 (release briefs, time paid), 14 (matching), 22 (`ops.protected_status`, in-app, v1) |
| `ops.protected.cap_reached` | 1 | Counter crosses a cap | practitioner_id, period (`day`,`week`), reset_at | 15 (hide Protected briefs, release reservations), 22 (`ops.protected_status`, in-app, v1) |
| `ops.welfare_request.opened` | 1 | Request opened | welfare_request_id, kind, `origin?` (`35` R-162) | 24 (`LinkEscalationResult` when `origin` is a ticket), 22 (`staff.welfare_request_opened` to the Welfare lead, MVP, C14; integration round 2) |
| `ops.welfare_request.acknowledged` | 1 | Acknowledged | welfare_request_id | 22 (practitioner message) |
| `ops.welfare_request.referred` † | 1 | Referral recorded | welfare_request_id, referral_id, sessions_offered | 17 (`AccrueCounsellingSession`, v1, `35` R-046, R-111) (22 struck, `35` R-032) |
| `ops.commitment.parameter_changed` | 1 | Parameter approved | commitment_code, param_key, version_no, effective_from, is_weakening, decision_record_id | 17; (20) reporting view (method note); other modules read `getParameter(key, at)` and invalidate in-process caches (23 and 26 struck, `35` R-032) |
| `ops.commitment.claimability_changed` | 1 | Claimability moved | commitment_code, from, to, event_kind | 23 (copy gates: live only on `claimed`, `35` R-116), (20) reporting view (public register v1), 22 (`staff.claimability_changed` to the commitment owner, v1) |
| `ops.enforcement_test.failed` † | 1 | Probe or CI fail | control_key, test_name, environment, commit_sha | 22 (`staff.enforcement_test_failed` to the commitment owner, `35` R-050); A-01 query tile (26 struck, `35` R-032) |
| `ops.moderation.action_published` (v2) | 1 | Moderation decided | report_id, action, rule | analytics (23 struck, `35` R-032: M-17 reads `GetModerationLog`) |

### 5.4 Events consumed

Events marked † are additions to 25's consumed list in `03` §3.16 (Q-25-01, resolved by `35` R-024, R-067). 25 subscribes to no producer event for A-01 tiles or search indexing: A-01 and A-27 read the owners' queries (`35` R-035); every other producer link to 25 not listed below is struck. `comms.message.failed` for rights messages goes to 24 (system ticket), not 25 (`35` R-048).

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `quality.investigation.finding_recorded` | 16 | `onAuthenticityFinding` | Outcome `restriction_proposed` → `RecordSignal` (`authenticity_escalation`) + `OpenCase` with evidence bundle linked (unassigned); other outcomes ignored | Retry; dead-letter alert to ts_lead |
| `profile.credential.forgery_suspected` | 11 | `onForgerySuspected` | `RecordSignal` `credential_forgery` (severity high) | Retry; dedupe by event ID |
| `profile.identity_verification.failed` † | 11 | `onIdvFailed` | `RecordSignal` `identity_mismatch` only when the provider flags duplicate or mismatch (not ordinary failure) | Retry |
| `iam.unrecognised_sign_in.reported` | 10 | `RecordSignal` | `takeover_suspected` signal (a human then decides on a lock; no automated lock, AP4) (`35` R-048) | Retry; dedupe by event ID |
| `iam.mfa_factor.removed` | 10 | `RecordSignal` | `takeover_suspected` signal when the removal follows a sign-in from a new region (rule params) (`35` R-048) | Retry |
| `profile.identity_verification.referred` | 11 | `RecordSignal` | `identity_mismatch` signal (`35` R-048) | Retry |
| `profile.credential.discipline_flag_found` | 11 | `RecordSignal` | `credential_forgery` or `other_report` signal per flag kind (`35` R-048) | Retry |
| `profile.credential.duplicate_detected` | 11 | `RecordSignal` | `identity_mismatch` signal (`35` R-048) | Retry |
| `staffing.offer_parity.flagged` | 14 | `RecordSignal` | `other_report` governance signal (`35` R-048) | Retry |
| `pay.payout_method.changed` † | 17 | `onPayoutMethodChanged` | Evaluate `shared_payout_destination` rule | Retry; rule errors logged |
| `work.problem_report.submitted` | 15 | `onProblemReport` | Category `harmful_content` → `OpenWelfareRequest` (idempotent on `problem_report_id`) | Retry; on dead letter, A-01 welfare queue shows "intake failed" item from the dead-letter alert |
| `work.work_session.closed` | 15 | `onWorkSessionClosed` | Protected sessions → `RecordExposure`; all sessions → evaluate `overlapping_focus_intervals` | Retry; nightly reconciliation (§7) |
| `work.time_correction.decided` † | 15 | `onTimeCorrection` | Correcting exposure entry | Retry |
| `standing.appeal.submitted` † | 18 | `onAppealSubmitted` | Case stage `under_review` | No-op if no matching case |
| `standing.appeal.decided` † | 18 | `onAppealDecided` | Close case with outcome; reverse fraud finding where overturned | Retry; idempotent |
| `standing.restriction.lifted` † | 18 | `onRestrictionLifted` | Close case `restriction_lifted` if `notice_sent` | No-op otherwise |
| `standing.account_review.opened`, `standing.account_review.decided`, `standing.restriction.imposed`, `standing.appeal.escalated`, `standing.appeal.withdrawn` | 18 | `SyncCaseStage` | Only when the subject links to a `ts_case` (declarative filter in `subscribers.ts`, `35` R-135): records the stage on the case (`practitioner_informed_at`, review linkage, escalation or withdrawal note) (`35` R-048) | No-op when no case links; retry |
| `iam.account_deletion.completed` | 10 | `ops.on_account_deleted` (registered eraser) | `EraseOnAccountDeletion` (§5.1): legal-hold check, welfare, consent and exposure erasure, receipt with `closure_id` (`35` R-123, R-124) | Retry; a missing receipt is reported by 10's `iam.confirm_account_erasures` |
| `platform.sla_clock.started` / `.at_risk` / `.breached` / `.paused` / `.resumed` / `.stopped` | 26 | `ApplyClockEventToQueue` | Queue projection (26's own clock events, not producer domain events) | Ordered by `last_event_id`; nightly rebuild from `platform.ListAtRiskClocks` |
| `comms.message.sent` † | 22 | `onMessageSent` | `type_key = ops.protective_lock_applied` → stop `SLA-LOCK-NOTIFY` for that lock (`35` R-043) | Retry; clock breach visible if never sent |
| `content.copy_gate.changed` † | 23 | `onCopyGateChanged` | Upsert `commitment_claims` (where a commitment is stated); never moves claimability, which only `AnnounceCommitment` does (`35` R-116) | Retry; nightly `ListCopyGates` reconcile |
| `ledger.metric_computation.completed` | 20 | `onMetricComputed` | Commitment health: `breach_threshold_alert` status events; `last_breach_at` | Retry |
| `iam.staff_access.granted` / `.revoked` / `.expired` † | 10 | `onStaffAccessChanged` | `RecomputeClaimability` for two-person commitments | Retry; nightly recompute |
| `iam.break_glass.invoked` | 10 | `onBreakGlass` | Queue item in `break_glass_reviews` linked to A-29's post-hoc review clock | Retry |

---

## 6. Permissions and RLS policies

### 6.1 Role × action matrix

Permissions introduced by this module (registered in 10's `role_permissions`): `ops_queues:read`, `ts_signals:read`, `ts_signals:write`, `ts_signals:decide`, `ts_rules:configure`, `ts_cases:read_masked`, `ts_cases:reveal_pii`, `ts_cases:write`, `ts_cases:approve`, `fraud_findings:decide`, `fraud_findings:approve`, `protective_locks:write`, `protective_locks:approve`, `welfare:read` (aggregate), `welfare:read_individual`, `welfare:write`, `exposure_caps:configure`, `exposure_caps:approve`, `commitments:read`, `commitments:configure`, `commitments:approve` (sign-off), `commitment_parameters:configure`, `commitment_parameters:approve`, `signal_inputs:configure`, `moderation:decide` (v2). Staff grants are client- and field-scoped and time-bound (10, A-29).

Columns: INV `ts_investigator`, LEAD `ts_lead`, LEG `legal_approver`, WEL `welfare_lead`, DLV `delivery_lead`, OPSO `data_owner` (Ops sign-off holder), FIN `finance_approver`, OWN commitment owner (any staff role named as owner), STF any other staff, PRC practitioner, SYS system.

| Action | INV | LEAD | LEG | WEL | DLV | OPSO | FIN | OWN | STF | PRC | SYS |
|---|---|---|---|---|---|---|---|---|---|---|---|
| GetOpsHome / ListQueueItems / GetNextQueueItem | scoped | scoped | scoped | scoped | scoped | scoped | scoped | scoped | scoped | — | — |
| DefineTsRule / ActivateTsRule / RetireTsRule | — | ✓ | — | — | — | — | — | — | — | — | — |
| SetSignalInputClass | — | — | 2p | — | — | ✓ | — | — | — | — | — |
| RecordSignal | ✓ | ✓ | — | — | — | — | — | — | support_agent | — | ✓ |
| DismissSignal / MergeSignal | scoped | scoped | — | — | — | — | — | — | — | — | — |
| ReopenSignal | — | ✓ | — | — | — | — | — | — | — | — | — |
| ListSignalsAndCases / GetCase | scoped | scoped | scoped | — | — | — | — | — | appeals_reviewer read (A-25) | — | — |
| OpenCase / AssignCase / AddFinding / LinkCaseEvidence / RequestPractitionerAccount | scoped | scoped | — | — | — | — | — | — | — | — | OpenCase only |
| WaiveAccountRequest | — | ✓ | 2p | — | — | — | — | — | — | — | — |
| DraftProposal / ProposeRestriction | scoped | scoped | — | — | — | — | — | — | — | — | — |
| ApproveRestriction | — | 2p | 2p | — | — | — | — | — | — | — | — |
| RecordFraudFinding | scoped | scoped | — | — | — | — | — | — | — | — | — |
| ApproveFraudFinding | — | 2p | 2p | — | — | — | — | — | — | — | — |
| ReverseFraudFinding | — | 2p | 2p | — | — | — | — | — | — | — | ✓ (appeal) |
| CloseCase | scoped | scoped | — | — | — | — | — | — | — | — | ✓ (appeal) |
| ApplyProtectiveLock | ✓ | ✓ | — | — | — | — | — | — | — | own | — |
| ReviewProtectiveLock / ReleaseProtectiveLock | — | ✓ (not applier) | — | — | — | — | — | — | — | — | Release only |
| GetProtectiveLockStatus | ✓ | ✓ | — | — | — | — | — | — | support_agent masked | own | ✓ |
| Opt in / Update / StepAway / GetProtectedSettings | — | — | — | read | — | — | — | — | — | own | — |
| GetExposureAllowance | — | — | — | ✓ | — | — | — | — | — | own | ✓ |
| ProposeExposureCapOverride | — | — | — | ✓ | scoped | — | — | — | — | — | — |
| ApproveExposureCapOverride | — | — | — | 2p | — | — | — | — | — | — | — |
| OpenWelfareRequest | — | — | — | ✓ | — | — | — | — | — | own | ✓ |
| Acknowledge / Refer / Close welfare request | — | — | — | ✓ | — | — | — | — | — | own (withdraw, decline, attest attendance) | — |
| EraseOnAccountDeletion / ExportPractitionerData | — | — | — | — | — | — | — | — | — | — | ✓ |
| GetWelfareOverview (individual) | — | — | — | ✓ | — | — | — | — | — | — | — |
| GetWelfareOverview (aggregate, n-suppressed) | — | ✓ | — | ✓ | scoped | ✓ | — | C14 owner | — | — | — |
| GetCommitmentRegister / Detail | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | ✓ |
| DefineCommitment / DefineEnforcementControl / Draft version | — | — | — | — | — | ✓ | — | ✓ | — | — | — |
| SetCommitmentOwner | — | — | — | — | — | 2p | — | — | exec holder 2p | — | — |
| SetCommitmentParameter | — | — | ✓ | ✓ (C14) | — | ✓ | ✓ | ✓ | — | — | — |
| ApproveCommitmentParameter | — | — | 2p | — | — | 2p | 2p | 2p | — | — | — |
| SignOffCommitment / WithdrawSignOff | — | — | ✓ (legal) | — | — | ✓ (ops) | ✓ (finance) | — | — | — | — |
| AnnounceCommitment / WithdrawCommitmentAnnouncement | — | — | 2p | — | — | 2p | 2p | ✓ (owner) | — | — | — |
| RevokeClaimability | — | — | ✓ | — | — | ✓ | ✓ | ✓ | — | — | ✓ (auto) |
| RecordEnforcementTestResult / RecomputeClaimability | — | — | — | — | — | — | — | — | — | — | ✓ |
| GetCommitmentStatus / GetCommitmentParameter (public keys) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| DrawDecisionSample / RecordSampleReview | — | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | any `*_lead` | — | — |
| DecideModerationReport (v2) | — | — | legal removals | — | — | — | — | — | moderator | — | — |

"scoped" means the grant's client scope covers `lab_org_id` when set (and field scope where the case is field-bound). Conflict exclusions apply on top of every cell: an excluded person is refused regardless of role. A user who is both practitioner and staff (D-17) can never act on their own case, lock or welfare request.

### 6.2 RLS policies

All tables: `enable row level security; force row level security;`. Writes to every `ops.*` table go only through `writer_ops` (command handlers); append-only tables have `insert` only and the `platform.forbid_mutation()` trigger. `app_system` gets `select` everywhere (`<table>__select__system … using (true)`), not repeated below. `app_retention` may delete from `case_texts`, `ts_signals.report_text` (redaction update via retention function), `welfare_requests.message_text`, expired projection rows, and whole rows of the append-only, retention-deletable tables `protected_consents` and `exposure_session_entries` (`35` R-126), always after `platform.IsUnderLegalHold`.

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| `signal_input_catalogue` | `signal_input_catalogue__select__public` | select | anon, authenticated | `is_active` (summary columns only through view `ops.signal_inputs_public`) |
| `signal_input_catalogue` | `signal_input_catalogue__update__writer` | update | writer_ops | `true`; trigger blocks changing seeded `forbidden` keys |
| `ts_rules`, `ts_rule_inputs` | `ts_rules__select__staff` | select | authenticated | `(select app.staff_can('ts_signals:read'))` |
| `ts_signals` | `ts_signals__select__staff` | select | authenticated | `(select app.staff_can('ts_signals:read', lab_org_id))`; `reporter_user_id`, `report_text` exposed only through view `ops.ts_signals_masked` unless `app.staff_can('ts_cases:reveal_pii', lab_org_id)`, and every reveal calls `RecordAudit` |
| `ts_signals` | `ts_signals__insert__writer`, `ts_signals__update__writer` | insert, update | writer_ops | `true` (facts immutable by trigger) |
| `ts_cases` | `ts_cases__select__staff` | select | authenticated | `(select app.staff_can('ts_cases:read_masked', lab_org_id)) and not (select ops.is_excluded_from_case(id))` |
| `ts_cases` | `ts_cases__select__appeal_reviewer` | select | authenticated | `(select app.staff_can('appeals:read')) and account_review_id in (select standing.reviews_assigned_to_me())` (18 helper, security definer) |
| `ts_cases` | `ts_cases__insert__writer`, `ts_cases__update__writer` | insert, update | writer_ops | `true` |
| `case_signals`, `case_findings`, `case_evidence_links` | `<table>__select__staff` | select | authenticated | `exists (select 1 from ops.ts_cases c where c.id = case_id)` (inherits the case policy) |
| `case_signals`, `case_findings`, `case_evidence_links` | `<table>__insert__writer` | insert | writer_ops | `true`; append-only trigger |
| `case_texts` | `case_texts__select__staff` | select | authenticated | `(select app.staff_can('ts_cases:read_masked')) or (select app.staff_can('commitments:read'))` (parameter rationales) |
| `case_texts` | `case_texts__insert__writer` | insert | writer_ops | `true`; delete only by `app_retention` |
| `proposed_actions`, `fraud_findings` | `<table>__select__staff` | select | authenticated | case visible (as above) |
| `proposed_actions`, `fraud_findings` | `<table>__insert__writer`, `<table>__update__writer` | insert, update | writer_ops | `true`; immutability triggers after `proposed` |
| `protective_locks` | `protective_locks__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` (status, review due, requirements only, through view `ops.my_protective_lock`) |
| `protective_locks` | `protective_locks__select__staff` | select | authenticated | `(select app.staff_can('protective_locks:write'))` |
| `protected_categories` | `protected_categories__select__public` | select | anon, authenticated | `status = 'active'` |
| `protected_consents` | `protected_consents__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| `protected_consents` | `protected_consents__select__welfare` | select | authenticated | `(select app.staff_can('welfare:read_individual'))` |
| `protected_consents` | `protected_consents__insert__writer` | insert | writer_ops | `true`; append-only |
| `exposure_cap_overrides` | `exposure_cap_overrides__select__staff` | select | authenticated | `(select app.staff_can('welfare:read', lab_org_id))` |
| `exposure_session_entries`, `exposure_counters` | `<table>__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| `exposure_session_entries`, `exposure_counters` | `<table>__select__welfare` | select | authenticated | `(select app.staff_can('welfare:read_individual'))`; aggregates for others only through security-definer function `ops.exposure_by_project(lab_org_id)` which applies `suppressSmallN(n, ops.welfare_small_n)` |
| `welfare_requests`, `counselling_referrals` | `<table>__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| `welfare_requests`, `counselling_referrals` | `<table>__select__welfare` | select | authenticated | `(select app.staff_can('welfare:read_individual'))` (never `delivery_lead`, D-54) |
| `welfare_requests` | `welfare_requests__insert__writer`, `__update__writer` | insert, update | writer_ops | `true` |
| `no_penalty_audits` | `no_penalty_audits__select__staff` | select | authenticated | `(select app.staff_can('welfare:read'))` |
| `commitments`, `commitment_versions`, `enforcement_controls`, `enforcement_test_results`, `commitment_signoffs`, `commitment_status_events`, `commitment_claims` | `<table>__select__staff` | select | authenticated | `(select app.staff_can('commitments:read'))` |
| `commitments` | `commitments__select__public` | select | anon, authenticated | Through view `ops.commitment_status_public (code, claimability, updated_at)` only |
| `commitment_parameters` | `commitment_parameters__select__staff` | select | authenticated | `(select app.staff_can('commitments:read'))` |
| `commitment_parameters` | `commitment_parameters__select__public` | select | anon, authenticated | `status = 'approved' and param_key in (select key from ops.public_parameter_keys)` (values rendered in copy) |
| `enforcement_test_results`, `commitment_signoffs`, `commitment_status_events` | `<table>__insert__writer` | insert | writer_ops | `true`; append-only |
| `queue_definitions` | `queue_definitions__select__staff` | select | authenticated | `(select app.actor_kind()) = 'staff'` |
| `queue_items` | `queue_items__select__staff` | select | authenticated | `(select app.staff_can((select permission from ops.queue_definitions d where d.queue_key = queue_items.queue_key), lab_org_id, field_id))` |
| `decision_samples`, `decision_sample_items` | `<table>__select__leads` | select | authenticated | `(select app.staff_can('ops_queues:read'))` and role is a lead (`ops.is_lead()`) |
| `moderation_reports`, `moderation_actions` (v2) | `moderation_actions__select__public` | select | anon, authenticated | `published_at is not null` through view with non-identifying summary only |

Helper functions (schema `ops`, `stable security definer set search_path = ''`): `ops.is_excluded_from_case(case_id)` (reads 18's exclusion set through 18's exported security-definer function `standing.is_excluded(set_id, uid)`), `ops.is_lead()`, `ops.exposure_by_project(lab_org_id)`. Each table also gets the CI cross-tenant denial test where `lab_org_id` exists.

---

## 7. Background jobs and schedules

Every job is a `platform.schedules` row declared in `jobs.ts`, dispatched by 26's single cron and dispatcher through signed `/api/jobs/<job>` (`02` §3.2, ADR-0020, which supersedes ADR-0003). Every job runs as `system` with the job name. No 25 job sends its own heartbeat: `ops.run_control_probes` is covered by H3, the composite `platform.check_critical_schedules` (`35` R-138, ADR-0030).

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `ops.evaluate_batch_rules` | `7 * * * *` (hourly) | `(rule_version_id, window_start)` | For each active `batch` rule: reads its declared inputs through the owning modules' queries for the last window; writes signals | Per-rule transaction; failing rule marked in job run; Sentry alert after 3 consecutive failures |
| `ops.reconcile_exposure` | `17 3 * * *` | `(practitioner_id, exposure_on)` | Rebuilds `exposure_counters` from `exposure_session_entries`; compares entries with 15's `ListProtectedSessionTotals` for the last 8 days; inserts missing entries | Mismatch > 0 alerts Welfare lead and founder; never lowers counters silently (corrections are entries) |
| `ops.rebuild_queue_items` | `27 2 * * *` | run date | Re-derives `queue_items` from 26 `ListAtRiskClocks` (`35` R-035); deletes `done` rows older than 30 days | Projection; on failure A-01 keeps last good projection and shows its as-of time |
| `ops.recompute_claimability` | `37 4 * * *` | run date | `RecomputeClaimability` for C1–C22 (catches expired test results, expired staff grants) | Any auto-revocation shows on A-27 and A-01 (22 alerts the owner through `staff.claimability_changed` from v1) |
| `ops.run_control_probes` | `47 1 * * *` | `(control_id, release_sha, run_date)` | §4.10 production probes in rolled-back transactions | A `fail` triggers auto-revocation and `ops.enforcement_test.failed`; schedule health covered by H3 (`platform.check_critical_schedules`, `35` R-138) |
| `ops.list_enforcement_tests` | Job endpoint called by CI with `CI_JOB_TOKEN_SECRET` before reporting (`35` R-090, R-146) | commit sha | Returns the registered canonical test names CI must report | — |
| `ops.record_enforcement_tests` | Job endpoint called by GitHub Actions on `main` and release tags with `CI_JOB_TOKEN_SECRET` | `(test_name, environment, commit_sha)` | Ingests CI results; a registered test missing from the run is recorded `error` (`35` R-146) | Unknown test names rejected loudly; missing results simply age out and block claimability |
| `ops.compute_rule_precision` | `57 5 * * 1` (Mondays) | ISO week | Precision per rule version (signals that led to findings ÷ signals triaged); writes a reporting view for A-21 and 20 | Analytics only |
| `ops.draw_weekly_decision_sample` | `3 6 * * 1` | ISO week | Suggests a sample per lead (`DrawDecisionSample`, seeded) and notifies | Non-critical; retry next hour |
| `ops.no_penalty_audit` (v1) | `13 6 2 1,4,7,10 *` (quarterly) | quarter | Compares stepped-away vs comparison group on review approval rate, offers, median hourly pay (via 16, 14, 17 reporting views); writes `no_penalty_audits` | `difference_found` alerts the C14 owner and Welfare lead; it is not auto-revocation (needs human analysis) |
| `ops.signal_triage_ageing` | `23 * * * *` | hour | Escalates `critical` signals untriaged > 1 h and others past `ops.signal_triage_business_days` to `ts_lead` | Alert only; signals never auto-dismissed (AP13) |
| `ops.project_report_rate_alert` (v1) | `33 7 * * *` | date | Per project harmful-content reports per 100 Protected briefs above `ops.harmful_report_rate_alert_bps` → aggregate alert to delivery lead and standards review (A-23 edge) | Aggregate only; suppressed below n |
| Retention of ops data | 26 `platform.execute_retention` | policy × date | Deletes `case_texts`, report text, welfare message text, expired signals and retention-deletable consent and exposure rows per the canonical categories (`34` §4.2; periods provisional until D-08, `35` R-121, R-132); legal holds checked; deletion receipts | Owned by 26 |

---

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| 18 Standing kernel | out (sync, same transaction) | `standing` kernel functions | `RecordDecision`, `AttachEvidence`, `OpenAccountReview` (with `linked_hold_ids`, `kind = information_request`), `ImposeRestriction`, `ComputeConflictExclusions`; queries `GetConflictExclusions`, `ListRecentDecisions`, `GetEvidenceVisibility` | Any error rolls back our transaction; nothing half-done | — |
| 17 Pay | in (sync queries), out (events) | `pay.ListHoldsForCase`, `pay.GetPayoutFingerprintMatches`, `GetRateTables` | Hold IDs and line totals; fingerprint equality booleans | Query failure → command fails closed (`DEPENDENCY`) | — |
| 15 Work | in (sync, they call us) | `ops.GetExposureAllowance` | Allowance tuple | 15 refuses Protected reservation on error (X12) | — |
| 20 Ledger | in | `GetCommitmentHealthTiles`, `GetMetricStatus` | Tiles, metric status | A-01 shows "unavailable since"; claimability recompute treats unknown as not live (fail closed) | — |
| 22 Communications | out (events), in (`PreviewTemplate`) | Template preview port | Rendered preview; lint result | Preview failure blocks `ProposeRestriction` (G9) | Resend 100/day free cap (`02` row 9): T&S and welfare messages are low volume; lock notifications are priority messages |
| 23 Content | in/out | `ListCopyGates`, events | Copy gate state | Nightly reconcile | — |
| 26 Platform | SK | Clock commands, outbox, audit, files, config, `IsUnderLegalHold`, `RecordDeletionReceipt`, `ListAtRiskClocks` | Clocks `SLA-WELFARE`, `SLA-LOCK-NOTIFY`, `SLA-LOCK-REVIEW`, `SLA-TS-TRIAGE`, `SLA-BREACH-AUTHORITY`, `SLA-BREACH-NOTICE` (seeded from the `31` §9.7 catalogue, `35` R-136; breach clocks with 26, `35` R-131) | Owned by 26 | Cloudflare Workers Paid ($5) covers cron/queues (`02` row 12) |
| GitHub Actions | in | `POST /api/jobs/ops.list_enforcement_tests` and `ops.record_enforcement_tests` with `CI_JOB_TOKEN_SECRET` (never valid for `pay.*`, `standing.*` or retention jobs, `35` R-090) | Canonical test IDs and results JSON (`35` R-146) | Missing results age out (fail closed) | 2,000 min/month (`02` row 20) |
| Counselling provider (v1, D-54) | out | `CounsellingReferralPort` with `manual` adapter at launch (single-consumer adapter in the module's `infra/`, `35` R-145) | Referral made, sessions offered; never content; sessions are paid to the practitioner as fixed `counselling_session` units by 17 (`35` R-111) | Provider down → manual path; status `provider_unavailable` | Procurement; paid per session (not infrastructure). Trigger: first Protected engagement (C14 copy gated until contracted, D-43/D-54) |
| Identity verification (Didit) | in (via 11 events) | — | Duplicate-document flag | 11's ACL | 500 checks/month free (`02` row 21) |
| Stripe Connect (via 17) | in (via 17 query) | — | Destination fingerprint equality | 17's ACL | Variable only (`02` row 22) |
| Sentry, Better Stack | out | Observability | Job failures; no 25 heartbeat of its own (probes and rule jobs are covered by H3, `35` R-138) | — | Sentry 5k errors; Better Stack 7 of 10 monitors allocated (ADR-0030, `02` rows 15, 17) |
| LLM provider | none | — | **Not used** in T&S, welfare or the register: no model output may become a signal or a finding (AP4); revisit only with a labelled-summary ADR | — | — |

---

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| A-01 | Ops home (queues overview) | MVP | Primary | `GetOpsHome`, `ListQueueItems`, `GetNextQueueItem`; 26 `ListAtRiskClocks`; 20 `GetCommitmentHealthTiles`; 18 `ListRecentDecisions`; 17 `ListPayRuns`, `ListDisputesAndHolds`; 12 `GetApplicantQueue`; 14 upcoming endings (all queries, `35` R-035) | `DrawDecisionSample`, `RecordSampleReview` (redirects to owning pages for assignment) |
| A-21 | T&S cases | MVP | Primary | `ListSignalsAndCases`; 18 `ListRestrictions` | `RecordSignal`, `DismissSignal`, `MergeSignal`, `ReopenSignal`, `OpenCase`, `AssignCase`, `ApplyProtectiveLock`, `ReviewProtectiveLock`, `ReleaseProtectiveLock`, rule commands |
| A-22 | Case detail | MVP | Primary | `GetCase`, `GetProposalPreview`; 18 `GetAccountReview`, `GetDecisionTrail`; 17 `ListHoldsForCase`; 26 `GetAuditTrail` | `AttachSignalToCase`, `LinkCaseEvidence`, `UnlinkCaseEvidence`, `AddFinding`, `WithdrawFinding`, `RequestPractitionerAccount`, `WaiveAccountRequest`, `DraftProposal`, `ProposeRestriction`, `WithdrawProposal`, `RejectProposal`, `ApproveRestriction`, `RecordFraudFinding`, `ApproveFraudFinding`, `RejectFraudFinding`, `WithdrawFraudFinding`, `ReverseFraudFinding`, `CloseCase` |
| A-23 | Protected Assignments welfare | v1 (intake queue at MVP via A-01) | Primary | `GetWelfareOverview` | `AcknowledgeWelfareRequest`, `RecordCounsellingReferral`, `CloseWelfareRequest`, `ProposeExposureCapOverride`, `ApproveExposureCapOverride` |
| A-27 | Commitment Register status | MVP | Primary | `GetCommitmentRegister`, `GetCommitmentDetail`, `ListSeparationOfDutiesRules`, `GetSignalInputCatalogue` | `DefineCommitment`, `SetCommitmentOwner`, version commands, `DefineEnforcementControl`, `SetCommitmentParameter`, `ApproveCommitmentParameter`, `SignOffCommitment`, `WithdrawSignOff`, `AnnounceCommitment`, `WithdrawCommitmentAnnouncement`, `RevokeClaimability`, `SetSignalInputClass` |
| A-28 | Community moderation log | v2 | Primary | `GetModerationLog` | `DecideModerationReport` |
| E-56 | Protected Assignments settings | v1 | Primary | `GetProtectedSettings` | `OptIntoProtectedAssignments`, `UpdateProtectedSettings`, `StepAwayFromProtected`, `OpenWelfareRequest` (counselling, talk to someone), `RecordReferralDeclined`, `AttestCounsellingAttendance` |
| E-04 | Profile preferences (Protected opt-in card) | MVP | Contributes (11 primary) | `GetProtectedSettings` | `OptIntoProtectedAssignments` |
| E-41 | Account review notice | MVP | Contributes (18 primary): reviews and restrictions opened by `ApproveRestriction` and `RequestPractitionerAccount`; fraud finding named | — | — |
| E-50 | Sessions and security | MVP | Contributes (10 primary): "This wasn't me" self-lock, lock status | `GetProtectiveLockStatus` | `ApplyProtectiveLock` (self) |
| E-49, E-51 | Privacy and data, delete account | MVP | Contributes (10 primary): ops exporter and eraser (`35` R-124, R-125) | `ExportPractitionerData` | — |
| E-53 | Contact a person | MVP | Contributes (24 primary): safety and welfare route | — | `OpenWelfareRequest`; conduct reports become `RecordSignal` via support staff |
| W-01 | Brief workspace shell | MVP | Contributes (15 primary): Protected disclosure band, exposure counter, step-away | `GetExposureAllowance`, `GetProtectedSettings` | `StepAwayFromProtected` |
| W-08 | Report a problem | MVP | Contributes (15 primary): harmful content → welfare | — | (via `work.problem_report.submitted`) `OpenWelfareRequest`; `StepAwayFromProtected` |
| A-15 | Authenticity investigations | v1 | Contributes (16 primary): escalation opens a case | — | `OpenCase` (system consumer) |
| A-19 | Disputes and holds | MVP | Contributes (17 primary): holds linked to a case show the case ref | `GetCase` (header only) | — |
| A-24, A-25 | Appeals queue, appeal decision | MVP | Contributes (18 primary): case context for the reviewer, read-only | `GetCase` | — |
| A-26 | Ledger metrics console | MVP | Contributes (20 primary): parameter change method notes, register links | `GetCommitmentDetail` | — |
| A-29 | Staff access and audit | MVP | Contributes (10 primary): SoD catalogue, eligible-people counts | `ListSeparationOfDutiesRules` | — |
| M-07 | Good Standing | MVP | Contributes (23 primary): only `claimed` C2, C4, C5 switch copy to live (`35` R-116); parameter values rendered | `GetCommitmentStatus`, `GetCommitmentParameter` | — |
| M-11 | Monitoring policy | MVP | Contributes (23 primary): "captured / never captured" rows agree with the signal-input catalogue | `GetSignalInputCatalogue` | — |
| M-17 | Open Floor | v2 | Contributes (23 primary): public moderation log | `GetModerationLog` | — |
| M-20 | Open Ledger | v1 | Contributes (20 primary): parameter-change method notes; public register summary (D-64) | `GetCommitmentStatus` | — |
| All gated copy | Any page with a `copy_gate` | MVP | Contributes: claimability | `GetCommitmentStatus` | — |

---

## 10. Invariants and edge cases

### 10.1 Invariants

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| OTS-1 | No restriction originates from a case without ≥ 1 finding backed by ≥ 1 non-rule-output evidence item, reasoning, a least-restrictive scope check, a review route and an approval by a second, non-excluded person (C4, X5) | Domain G1–G10; DB `ck_proposed_actions__two_person`; 18 kernel guard | `ops.c4.restriction_requires_evidence_reasoning_review_route`, `ops.c4.two_person_restriction` |
| OTS-2 | No code path turns a rule output into a restriction, lock, fraud finding or dismissal without a human actor (AP4) | Domain: actor kind `system` refused on those commands; review of `ts_rules` effects (signals only) | `ops.c4.no_automated_restriction`, `ops.c4.no_automated_lock` |
| OTS-3 | A T&S rule can read only catalogue inputs whose class permits it; spyware inputs cannot be activated or reclassified (C9) | DB trigger `ts_rules__inputs_allowed`; `SetSignalInputClass` refuses seeded spyware keys | `ops.c9.rule_inputs_allowed_only`, `ops.c9.forbidden_inputs_seeded` |
| OTS-4 | `undisclosed_ai_use` cases cannot propose a restriction on detector outputs alone (C16) | Domain G3 | `ops.c16.detector_only_cannot_advance` |
| OTS-5 | Held pay can be forfeited only after an approved fraud finding naming those exact lines, approved by a different person in `C5.fraud_approver_roles` (C5, X3) | Domain; DB two-person check; 17's `ForfeitHeldLines` reads the finding | `ops.c5.fraud_finding_two_person`, `pay.c5.forfeit_requires_fraud_finding` |
| OTS-6 | An approved fraud finding is reversed whenever an appeal overturns the decision that cited it | Consumer of `standing.appeal.decided` | `ops.c5.fraud_finding_reversed_on_overturn` |
| OTS-7 | A protective lock is applied only by a human, notifies within the parameter, and is reviewed by a different person within the parameter; it never changes Standing or withholds pay owed | Domain; DB `ck_protective_locks__reviewer_differs`; clocks; event consumers in 10/17 | `ops.c4.protective_lock_human_review`, `ops.c5.lock_never_withholds_pay_owed` |
| OTS-8 | No Protected brief is reserved without a current opt-in for its category, or when logged + in-flight estimate exceeds the effective cap (C14, X12) | `GetExposureAllowance` + 15's guard; fail closed | `ops.c14.cap_blocks_reservation`, `ops.c14.opt_in_required` |
| OTS-9 | Engagement and personal caps can only be lower than the C14 default | DB trigger on overrides; domain on consents | `ops.c14.override_only_lowers` |
| OTS-10 | Step-away emits no event that any module treats as a penalty, and writes no DR | Event contract test across 14, 16, 17, 18, 19 subscribers; quarterly audit | `ops.c14.step_away_no_penalty` |
| OTS-11 | Individual welfare data is readable only by the practitioner and the Welfare lead (C15, D-54) | RLS; aggregate function with small-n suppression | `ops.c15.welfare_individual_rls` |
| OTS-12 | Every commitment parameter read is effective-dated; approved versions are never edited; a missing parameter fails closed | DB trigger; `getParameter` contract | `ops.params.effective_at_reads`, `ops.params.immutable_after_approval` |
| OTS-13 | A commitment is claimable only when the full gate passes; a failing production probe or insufficient two-person staffing revokes it automatically (AP1, K4, D-73); copy goes live only when a human announces it (`claimed`), never as a side effect of becoming `claimable` (`35` R-116) | `RecomputeClaimability`; probe job; `AnnounceCommitment` | `ops.register.claimability_gate`, `ops.register.auto_revoke_on_failed_probe`, `ops.register.staffing_sufficiency`, `ops.register.live_copy_only_when_claimed` |
| OTS-14 | Every DR written by this module carries a reason code from the families listed in §3 and the C-IDs touched | Command wrapper (`consequential: true`) | `ops.dr.reason_families` |
| OTS-15 | No person acts on a case, lock, welfare request or sample where they are the subject, an excluded person, or (for approvals) the proposer | `assertSeparationOfDuties`; RLS `ops.is_excluded_from_case` | `ops.sod.self_and_excluded_refused` |
| OTS-16 | Lab-facing read models never include ops data about an individual (C20, X10) | No lab policy on any `ops` table; contract test on lab queries | `ops.c20.no_lab_access` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| A rule suggests "suspend" | Only a signal is created; there is no automated restriction command | A-21 states |
| Two practitioners share one account | Two linked cases (`case_group_id`), one account review each; the evidence locker redacts the other person's data with a redaction reason | A-21, A-22 |
| Harassment report | Reporter identity hidden; redaction reason auto-filled on evidence that identifies them; T&S decision-maker names withheld from the practitioner (D-40) | A-22 edge, D-40 |
| Client demands removal without a rule breach | Case closed `referred_to_ending`; A-10 ending with notice or wind-down pay | A-22 edge, §4.13 |
| Practitioner does not answer the account request | After `account_response_due_at` G4 passes; the notice states that no account was received and the appeal route remains open | A-22, D-39 |
| Asking for an account would prejudice an active fraud investigation | `WaiveAccountRequest` (T&S lead + Legal, DR); waiver is shown to the appeal reviewer | A-22, A-15 |
| Approver is also the delivery lead on the practitioner's engagement | Excluded by 18's conflict rule; `ApproveRestriction` refused | Ops §0.5 |
| Only one T&S-capable person exists | Proposals can be drafted but not approved; C4 cannot be claimable (G7) and gated copy stays pre-live until an external contracted reviewer has a staff account (`35` R-087) | K4, D-73 |
| Restricted practitioner | Keeps Pay, Standing, Help and Data access through the limited-access shell (10/18) | D-04, D-66 |
| Appeal overturns after pay was forfeited | Fraud finding reversed; 17 `RestoreForfeitedLines` (credit lines with a DR citing the reversal) and pays late-pay credit per D-28 | C5, D-28, `35` R-046 |
| Account-takeover lock while a pay run is approved | Pay owed is still sent to the pre-takeover payout method; only methods changed within `pay.method_change_hold_hours` are paused (`FreezeRecentPayoutMethods`) and resumed on release | C5, A-21, `35` R-043 |
| Takeover suspected but practitioner unreachable | Lock applied by staff; notify clock may breach; breach explained with reason; manual contact logged | A-21, Ops §0.4 |
| Exposure cap reached mid-brief | The reservation guard used the estimate's upper bound, so this happens only on overrun; the brief may be finished and is paid (C1); new Protected briefs hidden until reset | E-56 states, C1 |
| Practitioner lowers personal cap below current week's exposure | Allowed; further Protected briefs blocked until reset; no penalty | E-56 |
| Counselling provider down | Manual referral path; referral status `provider_unavailable` then `referred` manually | A-23 states |
| Harmful-content report from someone not opted in | Welfare request still opened; content hidden by 15; delivery lead and standards review alerted (aggregate) because unexpected sensitive content reached a non-Protected engagement | W-08, A-23 |
| Delivery lead asks who stepped away | Not possible; aggregates only, suppressed below n | D-54, A-23 |
| Parameter value weakened (longer appeal SLA) | Allowed only with notice (`ops.weakening_notice_days`), two-person, DR, method note on M-20; in-flight clocks keep the target they started with | A-27, Ops §0.4, C6 |
| Parameter not set at launch | Every command reading it fails closed; copy that states it renders the pre-live variant | A-27 states, K6 |
| CI result for a test name not registered | Rejected and alerted; never silently counts as coverage | A-27 |
| Production probe accidentally succeeds in writing | Impossible by construction: probe transaction always rolls back; a probe that passes the command's guards counts as `fail` | §4.10 |
| Legal has not confirmed "guarantee" wording | 23 uses the non-guarantee variant even when claimable (copy gate variant per D-16) | A-27, D-16 |
| A staff member who is also a practitioner (D-17) | Separate actor kind per host; excluded from any case, lock or welfare request about themself | `00` §5.1 |
| Paste-event logging decision pending | `paste_volume` rule stays `draft`; activation blocked until D-06 and M-11 listing | D-06, W-04 |
| Moderation (v2): staff member mentioned in the reported post | Conflict check excludes them | A-28 |
| Practitioner deletes their account while a case is open | Welfare, consent and exposure rows erased (retention-deletable rows deleted whole, with receipts) unless under a legal hold; the case itself is kept under `ts_case` (or `pay_tax_records` with a fraud finding) | E-51, `35` R-122, R-124, R-129 |

---

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-25-01 | `03` §3.16 lists fewer events than this design needs. Add published: `ops.signal.dismissed`, `ops.case.fraud_finding_reversed`, `ops.protective_lock.reviewed`, `ops.protective_lock.released`, `ops.protected.settings_changed`, `ops.welfare_request.referred`, `ops.enforcement_test.failed`. Add consumed: `standing.appeal.submitted`, `standing.appeal.decided`, `standing.restriction.lifted`, `profile.identity_verification.failed`, `pay.payout_method.changed`, `work.time_correction.decided`, `comms.message.sent`, `content.copy_gate.changed`, `iam.staff_access.*`. 14 should also consume `ops.protected.opted_in` / `settings_changed`; 17 should consume `ops.case.fraud_finding_reversed` | `03` §3.16, §3.5, §3.8 | **Resolved by `35` R-024, R-067** (registry additions in `31` §3; 14 consumes `ops.protected.opted_in`/`.settings_changed`; 17 consumes `ops.case.fraud_finding_reversed`). Amend `03` | No (additive) |
| Q-25-02 | New promise clocks `SLA-LOCK-NOTIFY` (minutes) and `SLA-LOCK-REVIEW` (business days) and the operational `SLA-TS-TRIAGE` are not in the `00` §12.2 catalogue | A-21, `00` §12.2 | **Resolved by `35` R-136** (`SLA-LOCK-NOTIFY`, `SLA-LOCK-REVIEW`, `SLA-TS-TRIAGE` seeded from the `31` §9.7 catalogue). Add the two lock clocks to the catalogue under C4; register `SLA-TS-TRIAGE` as an internal (non-Ledger) clock | Yes (A-21 MVP) |
| Q-25-03 | Reason-code families needed in 18's taxonomy: `TS-SIGNAL`, `TS-CASE`, `FRAUD`, `PROTECT`, `WELFARE`, `COMMIT`, `MODERATE` (v2) | Ops §0.6, `18` | **Resolved by `35` R-112** (families are rows of `standing.reason_code_families`). 18 adds them with staff-only labels; only `RESTRICT` and `FRAUD` have practitioner labels | Yes |
| Q-25-04 | 18 kernel `OpenAccountReview` must support `kind = information_request` with no restriction (for `RequestPractitionerAccount`), and 18 needs a `ListRecentDecisions` query (A-01 feed) and `GetEvidenceVisibility` | A-22, A-01, D-04 | **Resolved by `35` R-109.** Specify in `18_standing_appeals.md` | Yes |
| Q-25-05 | When is the practitioner told an investigation exists? | D-04, A-21 | **Resolved by `35` R-108** (build default per case type behind the parameter; D-04 owns the value). Parameter `C4.investigation_disclosure_mode`; recommend `at_proposal` for fraud, account sharing and impersonation, `at_opening` for all others, which needs the parameter to be per case type (list value) | Yes |
| Q-25-06 | Hold sequencing: should 17 show a case-linked hold to the practitioner before the account review notice exists? | C5, A-19, A-22 | **Resolved by `35` R-095.** Hold created before approval but rendered in E-32/E-29 only once the account review is opened; `SLA-HOLD-REVIEW` starts at creation either way | Yes (17 decision) |
| Q-25-07 | Standard of proof and who approves a fraud finding | D-05, A-22 | **Resolved by `35` R-108** (build defaults; D-05 owns the values). Parameters `C5.fraud_standard_of_proof`, `C5.fraud_approver_roles`; recommend Legal approval required for any amount above a threshold, T&S lead otherwise | Yes |
| Q-25-08 | Paste-event counts as a T&S or authenticity input | D-06, W-04, M-11, C9 | Default adopted per `35` R-166 (D-06). Keep as `disclosure_required`, inactive; activate only if Legal keeps it and M-11 lists it | Yes (M-11 copy) |
| Q-25-09 | Is counselling time paid through the Work log, a fixed per-session line, or by the provider directly? | C1, C14, D-54, E-56 | **Resolved by `35` R-111** (fixed paid `counselling_session` unit, v1). Fixed per-session pay line accrued by 17 on `ops.welfare_request.referred` plus attendance attestation by the practitioner (no provider data shared) | No (v1) |
| Q-25-10 | Exposure caps and categories need clinical sign-off | Q-5.9, D-54, E-56 | Default adopted per `35` R-166 (D-54). `C14.*` parameters stay unset (C14 not claimable) until a clinical advisor signs; recorded as `clinical_signoff_ref` | No (v1) |
| Q-25-11 | Distinct-people rule for sign-offs with a tiny team | K4, D-73, A-27 | **Resolved by `35` R-087** (external contracted staff accounts; `ops.signoff_min_distinct_people = 2`; D-73 owns which commitments go live). `ops.signoff_min_distinct_people = 2` (external counsel can hold `legal_approver`); C4/C5 additionally need two eligible humans per two-person rule | Yes (D-73) |
| Q-25-12 | Should the Commitment Register be public? | D-64, A-27, M-20 | v1: public view `ops.commitment_status_public` (code, claimability, as-of, last breach month) rendered by 23/20 | No (v1) |
| Q-25-13 | Exposure day boundary: practitioner's time zone or UTC? | E-56, C14 | Practitioner's IANA zone at session start (shown on E-56 with the reset date); weekly cap uses ISO weeks in the same zone | No |
| Q-25-14 | Should production control probes run in production or only in staging? | AP1, A-27 | Production, in rolled-back transactions, because claimability is about the live system; staging results are informative only | No |
| Q-25-15 | Retention of signals, cases, welfare data and security sign-in metadata used by rules | D-08, C15 | **Resolved by `35` R-121, R-129, R-132** (canonical categories; fraud-finding cases follow `pay_tax_records`; periods provisional until D-08). Proposed categories in §2.2 (`ts_signal`, `ts_case`, `welfare`, `security_event`); Legal to set periods | Yes (E-49, M-11 retention lines) |
| Q-25-16 | Typed prefixes and the `TS-` / `WF-` reference codes need registering in `00` §3.2–3.3 | `00` §3 | Registration is done in `00` §3.2–3.3 by `35` R-018. Register as listed in §2.3 | No |
| Q-25-17 | After `35` R-032, 22's catalogue has no type for the Welfare-lead alert on `ops.welfare_request.opened` (an `SLA-WELFARE` promise, C14), the approver alert on `ops.case.restriction_proposed`, `critical` signal alerts, the practitioner's step-away and cap-reached confirmations, protective-lock review and release notices, or the owner alert on claimability changes | C14, C4, `35` R-032, R-034, R-050 | **Resolved in integration round 2:** 22 adds `staff.welfare_request_opened` (`p1_rights`, ignores quiet hours, resolved by `ops.welfare_request.acknowledged`) and `ops.protective_lock_update` (lock review and release, `p0`) at MVP, and `staff.restriction_approval_needed`, `staff.critical_signal`, `ops.protected_status` (in-app) and `staff.claimability_changed` at v1 (`22` §2.2). C14's Welfare-lead alert dependency is met once the type's template is published | Yes for the Welfare-lead alert before C14 is claimed (now covered) |
| Q-25-18 | The A-27 breach-rate alert cannot fire. `ops.on_metric_computed` runs `RecordMetricComputed`, whose first line returns `{alerted: []}` unless the event carries `breach_rate_bps` — and `ledger.metric_computation.completed` has never declared or emitted that key (measured: the descriptor declares `as_of, computation_id, definition_version_id, kind, metric_key, period, status, computations`, and 20's emitter sends no figure of any kind). A computation's figures live in `ledger.metric_values`, one row per scope and component, so there is no single scalar on the computation to send. The handler is therefore wired and inert: it has never written a `breach_threshold_alert` status event and holders have never been notified, while `ops.claim_breach_alert_threshold_bps` (rec. 500) reads as a live control. | A-27 §3, C-codes, `20` Q-20.14 | Needs a decision 20 and 25 own jointly, because it sets what the alert MEANS: which metric key counts as a commitment's breach rate, at which scope (network, lab, project) and in which unit. Proposal — 25's handler queries the NETWORK-scope value for each metric key on the commitment's effective version and converts by the metric's own unit, rather than 20 publishing one scalar that would be wrong for every other scope; alerting on a per-lab figure would page the owner for one lab's run. Deliberately not built: choosing the metric and the scope is the decision, not the code. | Yes before any commitment is claimed — A-27 §3 makes the alert part of claimability |
