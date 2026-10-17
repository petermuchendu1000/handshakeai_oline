# 18 · Standing & Appeals

*Module 18 · Code STD · Schema `standing` · Owner: Trust & governance (appeals lead; Decision Record chain owned by architecture) · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 10 Identity & Access (OHS: actor context, `CheckPermission`, staff grants with client and field scope, external reviewer accounts) · 26 Platform (SK: outbox, `RecordAudit`, `RegisterUpload`/`FinaliseUpload`, `IssueSignedUrl`, SLA clock commands, business calendars, config parameters, idempotency keys) · 25 Ops, Trust & Safety (C/S: `ApproveRestriction` calls this module's kernel commands; `GetCommitmentParameter` for C4/C5 N values; fraud findings) · 22 Communications (CF: `PreviewTemplate` to render the practitioner-visible snapshot, `GetMessageSnapshot` to verify what was sent) · 17 Pay & Payouts (C/S sync queries: `GetPayOverview`, `ListDisputesAndHolds`) · 14, 16, 12, 19 (PL: their decision events feed Standing history) |
| Depended on by (downstream) | Every deciding module through the kernel commands (OHS: 10, 11, 12, 13, 14, 16, 17, 19, 20, 25) · 10 (status → limited-access shell) · 14 and 15 (restrictions) · 17 (appeal remedies, account reviews) · 19 (level and record remedies) · 16 (restore review record) · 12 (overturned declines) · 20 (reporting views) · 22 (notifications) |
| Commitments enforced | C4 (no restriction without reason, evidence, review route and clock; uninvolved human decides within N business days; reasoning published verbatim) · C5 (pay effect shown on every notice; remedies release held pay; restricted accounts keep Pay and Standing) · C6 (reporting views for removals, appeals and outcomes; tamper-evident DR chain) · C8 (application-decision appeals decided by a human) · C10 (field-qualified reviewer when the original decision rests on reviews) · C11 (record restoration remedy) · C16 (non-detector evidence for AI-use restrictions) · C18 (level changes only as an effect of a C4 decision); contributes to C2 (Standing history and `notice` status; the control is in 14) |
| Blueprint pages | Primary: E-39, E-41, E-42, E-43, A-24, A-25 · Contributes: E-15, E-40, E-14, E-32, A-01, A-10, A-14, A-19, A-22, every ops decision page (Decision Record card, audit drawer), limited-access shell (D-66 candidate), S-28 |
| Decisions referenced | D-03, D-04, D-05, D-08, D-10, D-39, D-40, D-47, D-49, D-50, D-53, D-58, D-64, D-66, D-73 |

## 1. Purpose

Module 18 is the accountability core of the platform (AP3) and the system behind Good Standing (C4, C5). It owns the **Decision Record** ledger: one append-only, hash-chained record for every consequential action in any module, written in the deciding module's own transaction through the kernel command `RecordDecision`, sealed per UTC day and anchored to two external timestamping services. It owns immutable **evidence items**, the controlled **reason-code** taxonomy, per-case **conflict exclusions**, **account reviews** (the case a practitioner sees, with specific reasons and evidence), **restrictions** (the least restrictive scope, interim only from an approved list), **appeals** ("request a review") decided by an uninvolved, eligible human within the published SLA, the decision's **remedies**, and the practitioner's **Standing history and status**.

It does not investigate: T&S signals, cases, findings and fraud findings belong to 25 Ops, Trust & Safety, which calls this module's kernel when a restriction is approved. It does not own ending notices or wind-down pay (14 Staffing, 17 Pay), review challenges (16 Quality), pay disputes and holds (17), level assignments (19), or message delivery (22). It records their decisions, shows their effects on the Standing timeline, and carries the review route when a practitioner asks for one.

### 1.1 Responsibilities

- Provide the kernel commands `RecordDecision`, `AttachEvidence`, `OpenAccountReview`, `ImposeRestriction` and `LiftRestriction`, callable inside any module's transaction, with the guards that make C4 mechanical.
- Keep the Decision Record chain: per-day hash chain, daily seal, external anchors (FreeTSA RFC 3161 and OpenTimestamps), daily verification, and the audit drawer query (`GetDecisionTrail`).
- Keep the reason-code taxonomy and the action catalogue (which actions are C4/C10, two-person, field-gated or notify the practitioner).
- Compute conflict exclusions per case and enforce them on assignment, reads and decisions.
- Run account reviews from opening to outcome: response window, information requests, the practitioner's per-reason response, acceptance of a finding, the default review when the practitioner stays silent.
- Run appeals for every reviewable decision type (account review, ending, application decision, level change, second-level pay query): drafts, submission, assignment by "take next eligible", escalation when nobody is eligible, deadline extension with the practitioner's agreement, decision publication with remedies.
- Hold the practitioner's Standing history and the `standing_statuses` projection that drives E-39, the E-15 tile, the app's restricted banner and the limited-access shell (via 10).
- Publish reporting views for the Open Ledger (removals, appeals, outcomes, time to decision, decided within SLA).

### 1.2 Out of scope

- T&S signals, cases, findings, proposed actions, fraud findings, protective locks: **25 Ops, Trust & Safety** (`25_ops_trust_safety.md`).
- Ending notices, notice days, wind-down amounts and acknowledgements: **14 Panels, Matching & Staffing** and **17 Pay & Payouts**. E-40 is primary in 14.
- Holds, releases, forfeits, pay disputes (first level), late-release compensation: **17 Pay & Payouts**.
- Review challenges decided by a second Referee (C10): **16 Quality**. A challenge escalates to an appeal here only when the review led to a restriction or ending (D-50).
- Level assignments, promotions and Record entries: **19 Practice Record & Levels**. This module only orders level and record effects.
- Rendering and sending emails and in-app notifications: **22 Communications**. Practitioner Advocate assignment and contact: **24 Support** (D-49, D-53: Standing items are never tickets).
- The SLA clock engine, files, audit log and outbox: **26 Platform**. Commitment parameters and claimability: **25** (A-27).

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C4 Reasons and Review | `ImposeRestriction` refuses without reason code, ≥ 1 practitioner-visible evidence citation (or a recorded redaction reason), an open account review as review route, and two different approvers (X5); `RecordDecision` refuses a C4 action without a review route; appeals are decided only by a human holding an `appeals_reviewer` grant who is not in the case's conflict exclusions (X6); `SLA-APPEAL` starts in the same transaction as `SubmitAppeal`; decision reasoning is published byte-for-byte as written (hash on the DR equals hash of the text shown on E-43) | `standing.restriction_requires_reason_evidence_route`, `standing.c4_action_requires_review_route`, `standing.appeal_decider_not_excluded`, `standing.no_automated_appeal_decision`, `standing.appeal_clock_started_on_submit`, `standing.reasoning_published_verbatim` | LG-REMOVALS, LG-APPEALS (requested, decided within SLA, reversal rate) |
| C5 Paid in Full | Every account review notice carries the pay effect from 17 in its snapshot; `AcceptFinding` never forfeits pay (forfeit needs a 25 fraud-finding DR and an `upheld` or `partly_upheld` appeal decision covering the lines, enforced in 17, `35` R-097, R-107); an `overturned` or `partly_upheld` outcome orders a `release_pay` remedy for every hold linked to the overturned reasons; an `account`-scope restriction sets `access_mode = limited_shell`, never `none` (D-04) | `standing.notice_snapshot_states_pay_effect`, `standing.accept_finding_does_not_forfeit`, `standing.overturn_orders_pay_release`, `standing.restricted_keeps_pay_and_standing_access` | Held-aside value and duration (internal, A-26); accounts closed with pay outstanding (owned by 10/17) |
| C6 Open Ledger | Reporting views are the only source of LG-REMOVALS and LG-APPEALS; the DR chain is sealed, anchored and verified daily so sampled decisions can be proven unaltered | `standing.dr_chain_verifies`, `standing.reporting_views_match_cases` | LG-APPEALS, LG-REMOVALS |
| C8 Human-decided screening | An appeal whose subject is an `application_decision` can be decided only by a staff actor (never `system`), with the field gate applied | `standing.application_appeal_human_only` | — |
| C10 Peer Review | When the original DR's action type is `requires_field_qualification`, the appeal reviewer must hold the field (or its taxonomy parent) in their grant scope | `standing.review_based_appeal_requires_field_qualified_reviewer` | — |
| C11 Practice Record | An outcome that clears a reason linked to a Record effect orders `restore_record_entry`; Record visibility is never changed by this module | `standing.overturn_orders_record_restoration` | — |
| C16 Authenticity controls | Reason code `RESTRICT/undisclosed_ai_use` requires at least one evidence item whose `source` is not `authenticity_detector` | `standing.ai_use_restriction_requires_non_detector_evidence` | — |
| C18 Levels with Pay | A downward level effect exists only as a `level_change` effect on a published appeal decision; 19's `ApplyLevelChangeFromAppeal` validates the `authorised_by_dr_id` against this module (X13) | `standing.level_change_only_via_decision_effect` | — |

## 2. Entities

All practitioner references (`practitioner_id`, `subject_practitioner_id`) and user references (`*_user_id`) point to `profile.practitioners` and `iam.users` by value. Like every module, this one has **no cross-schema foreign keys**: other schemas are reached through their queries (`03_domain_model.md` §2.6), and existence is validated in the command. Tables in this schema are practitioner-owned (no `lab_org_id`), except `decision_records` and `evidence_items`, which carry `lab_org_id` when the decision or artefact concerns tenant data.

### 2.1 Entity-relationship diagram

**Decision Record ledger, evidence and chain.**

```mermaid
erDiagram
  REASON_CODE_VERSION ||--|{ REASON_CODE : "contains"
  REASON_CODE_FAMILY ||--o{ REASON_CODE : "groups"
  DECISION_ACTION_TYPE ||--o{ DECISION_RECORD : "types"
  REASON_CODE ||--o{ DECISION_RECORD : "justifies"
  DECISION_RECORD ||--o| DECISION_RECORD : "reverses or authorises"
  DECISION_RECORD ||--o{ DECISION_RECORD_TEXT : "reasoning and snapshot in"
  DECISION_RECORD ||--o{ EVIDENCE_CITATION : "cites"
  EVIDENCE_ITEM ||--o{ EVIDENCE_CITATION : "cited in"
  DECISION_CHAIN_DAY ||--|{ DECISION_RECORD : "seals"
  DECISION_CHAIN_DAY ||--o{ DECISION_CHAIN_ANCHOR : "anchored by"
  DECISION_CHAIN_DAY ||--o{ DECISION_CHAIN_VERIFICATION : "verified by"
  DECISION_CHAIN_DAY ||--o| DECISION_CHAIN_DAY : "follows"

  DECISION_RECORD {
    uuid id PK "dcr"
    text ref UK "DR-YYYY-MM-DD-NNNNNN"
    date chain_day "UTC day"
    int chain_seq "per day"
    char(64) prev_sha256 "previous row in day"
    char(64) row_sha256 UK "canonical v1"
    text action FK "FAMILY slash action"
    uuid reason_code_id FK
    text actor_kind "practitioner lab_member staff system api_key"
    uuid actor_user_id "iam user"
    uuid second_approver_user_id "differs from actor"
    uuid authorised_by_dr_id FK "human DR a system action executes"
    text subject_type
    uuid subject_id
    uuid subject_practitioner_id
    uuid lab_org_id "tenant decisions only"
    char(64) reasoning_sha256 "salted, text erasable"
    char(64) snapshot_sha256 "what the practitioner saw"
    text_array commitments "C-IDs"
    text review_route_type
    uuid reverses_dr_id FK
    jsonb facts "structured facts, no free text"
    uuid command_execution_id UK "idempotent re-entry"
  }
  DECISION_RECORD_TEXT {
    uuid id PK
    char(64) text_sha256 UK "sha256 of salt and body"
    text kind
    text body "erasable"
  }
  EVIDENCE_ITEM {
    uuid id PK "evd"
    uuid file_id "platform files"
    char(64) content_sha256
    text source
    uuid subject_practitioner_id
    uuid lab_org_id
  }
  EVIDENCE_CITATION {
    uuid id PK
    text cited_by_type
    uuid cited_by_id
    uuid evidence_item_id FK
    bool is_practitioner_visible
    text redaction_reason_code
  }
  DECISION_CHAIN_DAY {
    uuid id PK
    date chain_day UK
    int dr_count
    char(64) last_row_sha256
    char(64) day_root_sha256 UK
    text status
  }
  DECISION_CHAIN_ANCHOR {
    uuid id PK
    uuid chain_day_id FK
    text provider "freetsa opentimestamps"
    text status
  }
  DECISION_CHAIN_VERIFICATION {
    uuid id PK
    uuid chain_day_id FK
    text result
  }
  REASON_CODE_VERSION {
    uuid id PK
    int version_no UK
    text status
  }
  REASON_CODE_FAMILY {
    text code PK
    text owner_module
    bool requires_evidence
  }
  REASON_CODE {
    uuid id PK
    uuid reason_code_version_id FK
    text family FK
    text code
  }
  DECISION_ACTION_TYPE {
    uuid id PK
    text action UK
    bool is_c4
  }
```

(`text_array` in the diagram is `text[]` in the column tables.)

**Account reviews, restrictions and appeals.**

```mermaid
erDiagram
  ACCOUNT_REVIEW ||--|{ ACCOUNT_REVIEW_REASON : "states"
  ACCOUNT_REVIEW ||--o{ RESTRICTION : "imposes"
  RESTRICTION ||--o| RESTRICTION : "superseded by"
  ACCOUNT_REVIEW ||--o{ APPEAL : "reviewed by"
  APPEAL ||--o| APPEAL : "further review of"
  APPEAL ||--o{ APPEAL_REASON_RESPONSE : "responds"
  ACCOUNT_REVIEW_REASON ||--o{ APPEAL_REASON_RESPONSE : "answered by"
  APPEAL ||--o{ APPEAL_ATTACHMENT : "attaches"
  APPEAL ||--o{ APPEAL_MESSAGE : "threads"
  ACCOUNT_REVIEW ||--o{ APPEAL_MESSAGE : "threads"
  APPEAL ||--o| APPEAL_DECISION : "decided by"
  APPEAL_DECISION ||--|{ APPEAL_DECISION_FINDING : "finds per reason"
  ACCOUNT_REVIEW_REASON ||--o{ APPEAL_DECISION_FINDING : "judged in"
  APPEAL_DECISION ||--o{ REMEDY : "orders"
  APPEAL_DECISION ||--o| OUTCOME_FEEDBACK : "rated by"
  ACCOUNT_REVIEW ||--o{ CONFLICT_EXCLUSION : "excludes"
  APPEAL ||--o{ CONFLICT_EXCLUSION : "excludes"

  ACCOUNT_REVIEW {
    uuid id PK "arv"
    text ref UK "AR-XXXXXX"
    uuid practitioner_id
    text kind "review information_request"
    text category
    text status "see state machine"
    uuid opened_dr_id "DR"
    timestamptz respond_by_at
    text outcome
  }
  ACCOUNT_REVIEW_REASON {
    uuid id PK
    uuid account_review_id FK
    int position
    uuid reason_code_id "reason code"
    char(64) sentence_sha256
  }
  RESTRICTION {
    uuid id PK "rst"
    uuid account_review_id FK
    text scope "engagement new_briefs referee account"
    text kind "interim final protective"
    text status
    uuid supersedes_id FK
  }
  APPEAL {
    uuid id PK "apl"
    text ref UK
    text subject_type
    uuid subject_id
    uuid account_review_id FK
    uuid original_dr_id "DR under review"
    int review_level "1 or 2"
    text origin "practitioner_request default_review"
    text status
    uuid assigned_reviewer_user_id
    uuid sla_clock_id "SLA-APPEAL"
  }
  APPEAL_REASON_RESPONSE {
    uuid id PK
    uuid appeal_id FK
    uuid account_review_reason_id FK
    text stance "agree disagree partly"
  }
  APPEAL_ATTACHMENT {
    uuid id PK
    uuid appeal_id FK
    text kind "file system_record"
    uuid evidence_item_id "evidence"
  }
  APPEAL_MESSAGE {
    uuid id PK
    text thread_type "account_review appeal"
    uuid account_review_id FK
    uuid appeal_id FK
    text visibility
  }
  APPEAL_DECISION {
    uuid id PK "ard"
    uuid appeal_id FK
    text outcome "upheld partly_upheld overturned"
    text status "draft published"
    uuid dr_id "DR"
  }
  APPEAL_DECISION_FINDING {
    uuid id PK
    uuid appeal_decision_id FK
    uuid account_review_reason_id FK
    text finding
  }
  REMEDY {
    uuid id PK "rmd"
    uuid appeal_decision_id FK
    text effect_type
    text status
  }
  OUTCOME_FEEDBACK {
    uuid id PK
    uuid appeal_decision_id FK
    int clarity_score
  }
  CONFLICT_EXCLUSION {
    uuid id PK
    text case_type
    uuid case_id
    uuid excluded_user_id
    text rule
  }
```

**Standing history and status.** `APPEAL_DRAFT` is ephemeral and stands alone (one per practitioner per subject).

```mermaid
erDiagram
  STANDING_STATUS ||--o{ STANDING_EVENT : "derived from"
  DECISION_RECORD ||--o{ STANDING_EVENT : "explains"
  ACCOUNT_REVIEW ||--o{ STANDING_EVENT : "appears as"
  RESTRICTION ||--o{ STANDING_EVENT : "appears as"
  APPEAL ||--o{ STANDING_EVENT : "appears as"

  STANDING_STATUS {
    uuid id PK
    uuid practitioner_id UK
    text status "good_standing notice review restricted"
    text access_mode "full limited_shell"
    int open_item_count
    timestamptz computed_at
  }
  STANDING_EVENT {
    uuid id PK "sev"
    uuid practitioner_id
    text event_type
    timestamptz occurred_at
    uuid dr_id "DR when consequential"
    uuid source_event_id UK "outbox id"
  }
  DECISION_RECORD {
    uuid id PK
  }
  ACCOUNT_REVIEW {
    uuid id PK
  }
  RESTRICTION {
    uuid id PK
  }
  APPEAL {
    uuid id PK
  }
  APPEAL_DRAFT {
    uuid id PK
    uuid practitioner_id
    text subject_type
    uuid subject_id
    int revision
    timestamptz expires_at
  }
```

### 2.2 Tables

Typed-ID prefixes added by this module to `00_conventions.md` §3.2: `rst` restriction, `ard` appeal decision, `rmd` remedy, `rcv` reason-code version, `sev` Standing event, `cxd` chain day. Already registered: `dcr`, `evd`, `arv`, `apl`. Human reference added to §3.3: `RV-<6 Crockford>` for a reviewable decision that has no account review (endings, application decisions, level changes, pay queries); appeal refs are `<subject ref>-R<level>` (`AR-3XH9PQ-R1`, `RV-7K2QMA-R2`), matching E-42's "Reference AR-1182-R1".

Retention categories (values set by D-08, read from `platform.retention_policies`): `standing_ledger` (DRs, chain, citations, Standing events: kept for the life of the platform; pseudonymous by construction), `standing_text` (erasable companion texts), `standing_evidence` (evidence files), `standing_case` (account reviews, appeals, decisions), `ephemeral_draft` (appeal drafts).

#### standing.reason_code_versions

A published version of the whole reason-code taxonomy (Ops §0.6). Class: versioned document. Scope: staff-only (read by every module through `ListReasonCodes`). Retention: `standing_ledger`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | typed prefix `rcv` |
| version_no | int | no | UK `uq_reason_code_versions__version_no`, ck > 0 | |
| status | text | no | ck in (`draft`, `published`, `superseded`) | one `published` at a time (partial unique index) |
| change_summary | text | no | ck char_length ≤ 2000 | staff-facing, no personal data |
| effective_from | timestamptz | yes | required when `published` | |
| published_dr_id | uuid | yes | FK `decision_records(id)` | DR `REASON-CODES/publish` |
| created_at, created_by, updated_at, updated_by | | | | draft only |

Indexes: `uq_reason_code_versions__published` on `(status)` where `status = 'published'`. Trigger: `reason_code_versions__freeze` blocks updates once `status <> 'draft'` except `published → superseded`.

#### standing.reason_code_families

The reason-code families as seeded data, replacing the former check constraint on `reason_codes.family`, so a new module adds a family by seed migration rather than by changing 18's check (`35` R-112). Class: reference data (seeded by migration; changes are a reason-code version publish). Scope: staff-only. Retention: `standing_ledger`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| code | text | no | PK; ck `^[A-Z][A-Z0-9-]{1,31}$` | e.g. `RESTRICT`, `PAY-HOLD` |
| staff_label | text | no | ck ≤ 120 | |
| practitioner_label_key | text | yes | | i18n key; present for families that reach a practitioner (C4 wording reviewed by Legal); null otherwise |
| owner_module | text | no | | schema that owns the family's actions |
| requires_evidence | bool | no | default false | |

Seed (`35` R-112): `ACCESS` (grant, revoke, confirm, break_glass, mfa_reset, db_break_glass, key_destroyed), `ACCOUNT`, `APP` (admit, waitlist, decline, request_info; replaces `APP-DECLINE`, `APP-ADMIT`, `APP-WAITLIST`, `APP-INFO`), `AUTH`, `BGC`, `BILLING`, `BREACH` (`35` R-131), `CLOCK`, `COMMIT`, `CONFIG` (absorbs `PLATFORM-CONFIG`), `CRED` (absorbs `CRED-VERIFY`), `ELIGIBILITY`, `ENG-END` (adds project_wind_down, project_complete, hours_reduced, approve_batch, amend, withdraw, practitioner_request), `ENG-TERMS`, `FRAUD`, `GOLD`, `IDV`, `INTAKE`, `LEDGER`, `LEVEL`, `MATCH-POLICY`, `MATCH-SKIP`, `METHOD`, `MODERATE` (v2), `PANEL`, `PAY-ADJ`, `PAY-HOLD`, `PAY-RUN`, `PILOT`, `PLACEMENT`, `PRIVACY`, `PROTECT`, `QUAL-DEF`, `QUAL-RESULT`, `RATE`, `REASON-CODES`, `RECORD`, `REFEREE`, `REFERRAL`, `RESTRICT`, `RETENTION`, `REVIEW` (adds not_accepted), `SIGN`, `STD-CHANGE`, `TERMS-CHANGE`, `TIME-CORR`, `TIME-CREDIT`, `TS-CASE`, `TS-SIGNAL`, `WELFARE`. Former families `STD-RELEASE` and `OTHER` are not seeded (`STD-RELEASE` actions use `STD-CHANGE`).

#### standing.reason_codes

One controlled code. Class: versioned document (rows belong to a version and freeze with it). Scope: staff-only; practitioner labels are public through notices.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| reason_code_version_id | uuid | no | FK `reason_code_versions(id)` | |
| family | text | no | FK `reason_code_families(code)` (replaces the former check list, `35` R-112) | families beyond Ops §0.6 cover non-practitioner consequential actions (Standards, rates, Ledger, staff access, clock pauses, breaches) |
| code | text | no | ck `^[a-z][a-z0-9_]{1,63}$`; UK `(reason_code_version_id, family, code)` | e.g. `undisclosed_ai_use` |
| practitioner_label_key | text | yes | | i18n key; null for codes never shown to practitioners |
| description | text | no | ck ≤ 1000 | staff guidance |
| required_evidence_types | text[] | no | default `{}` | values from `evidence_items.source` |
| min_evidence_count | int | no | default 0, ck ≥ 0 | |
| excluded_sole_evidence_sources | text[] | no | default `{}` | e.g. `{authenticity_detector}` for C16 |
| standalone_banned | bool | no | default false | Ops §0.6: `quality`, `fit`, `calibration_drift`, `irregular_activity`, `performance` can only be used with an evidence block |
| allowed_scopes | text[] | no | default `{}` | restriction scopes this code may justify |
| default_commitments | text[] | no | default `{}` | auto-suggested on the DR |
| is_active | bool | no | default true | retired codes stay for history |
| in_flight_policy | text | yes | ck in (`finish_and_pay`, `return_and_pay`); required when `allowed_scopes` is not empty | restriction template: what happens to briefs already in flight; time is always paid (`35` R-110) |

Indexes: `ix_reason_codes__version_family`. PII: none.

#### standing.decision_action_types

Catalogue of consequential actions and their rules; mirrors a TypeScript constant and is seeded by migration (no runtime writes). Class: reference data. Scope: staff-only.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| action | text | no | UK, ck `^[A-Z][A-Z0-9-]+/[a-z][a-z0-9_]+$` | e.g. `RESTRICT/impose`, `ENG-END/notice`, `REVIEW/decide_appeal` |
| owning_module | text | no | | schema that may record it |
| allowed_families | text[] | no | | reason-code families accepted |
| is_c4 | bool | no | default false | requires evidence (or redaction reason) and a review route |
| is_c10 | bool | no | default false | requires review route `challenge` or `appeal` |
| is_adverse | bool | no | default false | adverse to the practitioner: actor must be human, or `system` with `authorised_by_dr_id` |
| requires_second_approver | bool | no | default false | Ops §0.5 two-person list |
| requires_field_qualification | bool | no | default false | Ops §0.5 field gate |
| requires_snapshot | bool | no | default false | practitioner is notified |
| min_reasoning_chars | int | no | default 40 | overridable by parameter `standing.reasoning_min_chars.<family>` |
| default_commitments | text[] | no | default `{}` | |
| allowed_actor_kinds | text[] | no | | e.g. `{staff}`, `{staff,system}`, `{lab_member}` |

#### standing.decision_records

The append-only, hash-chained ledger of consequential actions (Ops §0.2, `00_conventions.md` §12.1). Class: append-only ledger (hash-chained). Scope: staff-only base table; practitioners read their own through `standing.practitioner_decision_records_v`; lab members read tenant decisions with no practitioner subject. Retention: `standing_ledger`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | typed prefix `dcr` |
| ref | text | no | UK `uq_decision_records__ref`, ck `^DR-\d{4}-\d{2}-\d{2}-\d{6}$` | set by chain trigger from `chain_day` and `chain_seq` |
| chain_day | date | no | | UTC calendar day of `clock_timestamp()` at insert, under the day lock |
| chain_seq | int | no | ck > 0; UK `(chain_day, chain_seq)` | gapless per day |
| hash_version | smallint | no | default 1 | canonical serialisation version |
| prev_sha256 | char(64) | no | ck lowercase hex | first row of a day: `sha256('pantheons-dr-genesis:' ‖ chain_day)` |
| row_sha256 | char(64) | no | UK | `sha256(prev_sha256 ‖ standing.dr_canonical_v1(row))` |
| action | text | no | FK `decision_action_types(action)` | |
| producer_module | text | no | ck in schema list (`00` §6) | must equal the action's `owning_module` |
| reason_code_id | uuid | no | FK `reason_codes(id)` | must be in the published version at `recorded_at` |
| reason_code | text | no | | denormalised `FAMILY/code` for search and exports |
| reason_code_version_no | int | no | | |
| actor_kind | text | no | ck in (`practitioner`, `lab_member`, `staff`, `system`, `api_key`) | |
| actor_user_id | uuid | yes | ck not null unless `actor_kind in ('system','api_key')` | |
| actor_role | text | yes | | role code at decision time (`ts_lead`, `appeals_reviewer`, `panel_lead`…) |
| actor_field_id | uuid | yes | | field qualification used for the C10 gate |
| system_job | text | yes | ck not null iff `actor_kind = 'system'` | e.g. `standing.open_default_reviews` |
| api_key_id | uuid | yes | ck not null iff `actor_kind = 'api_key'` | |
| proposed_by_rule_id | text | yes | | AP4: rule that proposed, human confirmed |
| proposed_by_rule_version | text | yes | ck both rule columns null or both set | |
| authorised_by_dr_id | uuid | yes | FK `decision_records(id)` | for system actions that execute a human decision |
| second_approver_user_id | uuid | yes | ck `<> actor_user_id` | |
| second_approver_role | text | yes | | |
| subject_type | text | no | ck in (`practitioner`, `account_review`, `restriction`, `appeal`, `application`, `qualification_result`, `placement`, `ending_notice`, `offer`, `review`, `challenge`, `hold`, `pay_dispute`, `pay_run`, `adjustment`, `rate_method_version`, `standard_release`, `level_assignment`, `promotion_application`, `reference_letter`, `record_entry`, `metric_definition_version`, `quarter_freeze`, `access_grant`, `ts_case`, `fraud_finding`, `sla_clock`, `reason_code_version`, `other`) | polymorphic (`03` §6.5 note 6) |
| subject_id | uuid | no | | |
| subject_practitioner_id | uuid | yes | | set whenever a practitioner is affected |
| lab_org_id | uuid | yes | | set for decisions about tenant objects |
| case_type | text | yes | ck in (`account_review`, `appeal`, `ts_case`, `application`, `challenge`, `pay_dispute`, `promotion_application`) | conflict-exclusion scope |
| case_id | uuid | yes | ck both case columns null or both set | |
| reasoning_sha256 | char(64) | no | | key into `decision_record_texts` |
| snapshot_sha256 | char(64) | yes | ck not null when the action `requires_snapshot` | rendered practitioner-visible text |
| snapshot_template_version_id | uuid | yes | ck null iff `snapshot_sha256` null | `comms.template_versions` |
| snapshot_channel | text | yes | ck in (`page`, `email`, `in_app`, `pdf`) | the canonical rendering (the page) |
| commitments | text[] | no | ck every element matches `^C([1-9]|1[0-9]|2[0-2])$` | ⊇ the action's and reason code's defaults |
| review_route_type | text | yes | ck in (`appeal`, `challenge`, `pay_dispute`, `further_review`) | required for `is_c4` / `is_c10` actions |
| review_sla_code | text | yes | ck not null iff route set | e.g. `SLA-APPEAL` (the clock instance starts when the route is used) |
| reverses_dr_id | uuid | yes | FK `decision_records(id)` | |
| reversal_kind | text | yes | ck in (`reverse`, `supersede`, `correct`); ck null iff `reverses_dr_id` null | |
| facts | jsonb | no | default `'{}'` | action-specific structured facts (scope, amounts as `{amount_minor, currency}`, dates); zod schema per action; no free text |
| facts_schema_version | int | no | default 1 | |
| command_name | text | no | | e.g. `ops.ApproveRestriction` |
| command_execution_id | uuid | no | UK `uq_decision_records__command_execution_id` | caller's idempotency; a retried command finds the existing DR |
| correlation_id | uuid | no | | |
| causation_event_id | uuid | yes | | outbox event that triggered the command |
| recorded_at | timestamptz | no | default now() | |
| recorded_by | uuid | yes | | equals `actor_user_id` |

Indexes: `ix_decision_records__subject_practitioner_id__recorded_at` (desc), `ix_decision_records__subject_type__subject_id`, `ix_decision_records__case_type__case_id`, `ix_decision_records__actor_user_id__recorded_at`, `ix_decision_records__lab_org_id__recorded_at` (partial, not null), `ix_decision_records__reverses_dr_id` (partial), `ix_decision_records__action__recorded_at`.

Triggers:
- `decision_records__chain` (`BEFORE INSERT`, `security definer`): takes `pg_advisory_xact_lock(hashtextextended('standing.dr_chain:' ‖ chain_day, 0))` for the UTC day of `clock_timestamp()`; refuses the insert if that day's `decision_chain_days` row already exists (sealed; the caller retries and lands on the next day); sets `chain_seq = coalesce(max(chain_seq), 0) + 1`, `ref`, `prev_sha256` (last row of the day, or the day genesis), and `row_sha256`.
- `decision_records__append_only` (`BEFORE UPDATE OR DELETE`): `platform.forbid_mutation()`.
- `decision_records__no_truncate` (`BEFORE TRUNCATE`, statement-level): raises; every append-only table in this schema has the same guard, and CI fails a migration that sets `session_replication_role` (`35` R-115d).
- `standing.SealChainDay` takes the same `pg_advisory_xact_lock` as the DR insert before reading the day's last row, so a DR committing at the boundary cannot be missed and raise a false integrity alarm (`35` R-115b).

**Canonical serialisation `standing.dr_canonical_v1`.** The fields `hash_version, ref, chain_day, chain_seq, action, producer_module, reason_code, reason_code_version_no, actor_kind, actor_user_id, actor_role, actor_field_id, system_job, api_key_id, proposed_by_rule_id, proposed_by_rule_version, authorised_by_dr_id, second_approver_user_id, second_approver_role, subject_type, subject_id, subject_practitioner_id, lab_org_id, case_type, case_id, reasoning_sha256, snapshot_sha256, snapshot_template_version_id, snapshot_channel, commitments (sorted, comma-joined), review_route_type, review_sla_code, reverses_dr_id, reversal_kind, facts (RFC 8785 JSON canonicalisation, computed in TypeScript and passed in; the trigger re-checks it with `standing.jcs(jsonb)`), facts_schema_version, command_name, command_execution_id, recorded_at (ISO 8601 UTC, microseconds)` are joined in this order with the unit separator `U+001F`; null is the two characters `\N`. Evidence is bound through `evidence_citations` rows, whose own hashes are folded into `facts.evidence_digest` (sha256 of the sorted `evidence_item_id:content_sha256:visible` triples). The TypeScript verifier (`31_audit_ledger_events_jobs.md`) implements the same function; a change is a new `hash_version`.

PII: no direct identifiers. `actor_user_id` and `second_approver_user_id` are `pii:indirect`; all free text is behind a hash (§8.4).

#### standing.decision_record_texts

Erasable companion for every free text referenced by hash from an append-only row in this module (DR reasoning, practitioner snapshots, reason sentences, appeal statements and responses, decision reasoning, message bodies, redaction notes). Class: append-only, erasable by `app_retention` only. Scope: staff-only base table; practitioners read their own texts through the module's queries. Retention: `standing_text`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| text_sha256 | char(64) | no | UK | `sha256(salt ‖ body)`; salted so an erased short text cannot be confirmed by guessing |
| salt | bytea | no | 16 random bytes | erased with the body |
| kind | text | no | ck in (`dr_reasoning`, `practitioner_snapshot`, `reason_sentence`, `reason_method`, `resolution_hint`, `appeal_statement`, `appeal_response`, `late_reason`, `message_body`, `decision_reasoning`, `finding_reasoning`, `next_steps`, `redaction_note`, `evidence_description`, `feedback_comment`) | |
| body | text | no | ck ≤ 100000 | `pii:direct` possible |
| locale | text | no | default `'en'` | |
| subject_practitioner_id | uuid | yes | | drives erasure on account deletion |
| recorded_at, recorded_by | | | | |

Indexes: `ix_decision_record_texts__subject_practitioner_id`. Trigger: `decision_record_texts__no_update` (`BEFORE UPDATE`) forbids updates; `DELETE` granted to `app_retention` only, which writes a `platform.deletion_receipts` row. PII: `body` is `pii:direct`.

#### standing.evidence_items

An immutable, hashed artefact supporting a decision (A-22 evidence locker). Files live in Supabase Storage bucket `evidence` at `p/<practitioner_id>/standing/evidence/<id>/<file>` (or `t/<lab_org_id>/standing/evidence/<id>/<file>` when the artefact is tenant content, e.g. a submission excerpt). Class: append-only ledger. Scope: staff-only base table; practitioner reads go through citations. Retention: `standing_evidence`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `evd` |
| file_id | uuid | no | | `platform.files`; scan status must be `clean` |
| content_sha256 | char(64) | no | | must equal the file's SHA-256 |
| media_kind | text | no | ck in (`document`, `image`, `json_snapshot`, `text_excerpt`, `archive`, `audio`, `video`) | |
| source | text | no | ck in (`ts_case`, `authenticity_investigation`, `authenticity_detector`, `credential_check`, `registry_snapshot`, `work_log`, `submission`, `review`, `challenge`, `pay_line`, `practitioner_upload`, `external_report`, `staff_note_export`, `system_snapshot`) | C16: detector output is `authenticity_detector` |
| source_ref_type | text | yes | | e.g. `submission`, `work_session`, `ts_case` |
| source_ref_id | uuid | yes | | |
| captured_by_kind | text | no | ck in (`staff`, `practitioner`, `system`) | |
| captured_by_user_id | uuid | yes | ck not null unless `system` | |
| captured_at | timestamptz | no | | when the artefact was captured (may precede `recorded_at`) |
| description_sha256 | char(64) | yes | ck not null when `media_kind in ('image','audio','video')` | A-22: required text description or alt text |
| subject_practitioner_id | uuid | yes | | |
| lab_org_id | uuid | yes | | tenant artefacts |
| ~~is_legal_hold~~ | — | — | removed | Removed by `35` R-122: a mutable flag on an append-only table duplicated `platform.legal_holds`; an `object`-scope hold replaces it, and every erasure path calls `platform.IsUnderLegalHold(scope)` |
| recorded_at, recorded_by | | | | |

Indexes: `ix_evidence_items__subject_practitioner_id`, `ix_evidence_items__source__source_ref_id`, `uq_evidence_items__file_id`. Trigger: `evidence_items__append_only`.

#### standing.evidence_citations

Binds an evidence item to the thing that relies on it, with the practitioner-visibility decision made at that moment. Class: append-only ledger. Scope: staff-only base table; practitioner reads through queries (visible rows only). Retention: `standing_ledger`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| cited_by_type | text | no | ck in (`decision_record`, `account_review_reason`, `appeal_attachment`, `appeal_message`, `appeal_decision_finding`) | |
| cited_by_id | uuid | no | | |
| evidence_item_id | uuid | no | FK `evidence_items(id)` | |
| position | int | no | default 1 | |
| is_practitioner_visible | bool | no | default true | default visible (A-22) |
| redaction_reason_code | text | yes | ck not null iff not visible; ck in (`third_party_personal_data`, `reporter_protection`, `legal_restriction`, `law_enforcement_request`, `security_control_detail`) | |
| redaction_note_sha256 | char(64) | yes | | staff explanation |
| recorded_at, recorded_by | | | | |

Indexes: `uq_evidence_citations__cited_by_type__cited_by_id__evidence_item_id`, `ix_evidence_citations__evidence_item_id`. Trigger: `evidence_citations__append_only`.

#### standing.decision_chain_days

One sealed day of the DR chain. Class: append-only ledger for the hash columns; `status` is the only mutable column (trigger-guarded). Scope: staff-only; `external_auditor` reads. Retention: `standing_ledger`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `cxd` |
| chain_day | date | no | UK | UTC |
| dr_count | int | no | ck ≥ 0 | a day with no DRs is still sealed |
| first_dr_id | uuid | yes | FK `decision_records(id)` | |
| last_dr_id | uuid | yes | FK `decision_records(id)` | |
| last_row_sha256 | char(64) | no | | genesis hash when `dr_count = 0` |
| prev_day_root_sha256 | char(64) | no | | previous day's `day_root_sha256`; first day: 64 zeros |
| day_root_sha256 | char(64) | no | UK | `sha256(prev_day_root_sha256 ‖ chain_day ‖ dr_count ‖ last_row_sha256)` |
| status | text | no | ck in (`sealed`, `anchor_pending`, `anchored`, `confirmed`, `anchor_failed`) | see §3.6 |
| hash_version | int | no | default 1 | 2 from v1, when the anchor covers both chains (`35` R-115a) |
| anchor_root_sha256 | char(64) | yes | required when `hash_version = 2` | v1: one daily root over the DR chain day root and the pay journal chain (`pay.journal_entries`) for the same day; this is what is anchored (`35` R-115a) |
| sealed_at | timestamptz | no | | |
| recorded_at, recorded_by | | | | |

Trigger: `decision_chain_days__guard` allows only `status` updates along §3.6 transitions; everything else raises `APPEND_ONLY_VIOLATION`.

#### standing.decision_chain_anchors

An external timestamp request and its receipt for a chain day. Class: append-only ledger (a retry or upgrade is a new row). Scope: staff-only; auditor reads. Retention: `standing_ledger`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| chain_day_id | uuid | no | FK `decision_chain_days(id)` | |
| provider | text | no | ck in (`freetsa_rfc3161`, `opentimestamps`) | `02` row 31, ADR-0013 |
| attempt_no | int | no | ck ≥ 1 | |
| status | text | no | ck in (`requested`, `granted`, `pending_confirmation`, `confirmed`, `failed`) | OTS receipts are upgraded later; each upgrade is a new row |
| receipt_file_id | uuid | yes | | `.tsr` or `.ots` file in bucket `evidence` under `s/standing/chain/…` |
| receipt_sha256 | char(64) | yes | | |
| provider_time | timestamptz | yes | | genTime in the TSR, or block time for OTS |
| failure_reason | text | yes | ck ≤ 500 | no secrets |
| recorded_at, recorded_by | | | | |

Indexes: `ix_decision_chain_anchors__chain_day_id__provider`.

#### standing.decision_chain_verifications

Result of re-computing a day's hashes. Class: append-only ledger. Scope: staff-only; auditor reads. Retention: `standing_ledger`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| chain_day_id | uuid | no | FK | |
| run_kind | text | no | ck in (`daily`, `sample`, `full`, `auditor`) | |
| result | text | no | ck in (`ok`, `row_mismatch`, `day_root_mismatch`, `anchor_mismatch`, `gap`) | |
| first_bad_dr_id | uuid | yes | | |
| checked_rows | int | no | | |
| verifier_version | text | no | | release hash of the verifier |
| recorded_at, recorded_by | | | | |

#### standing.conflict_exclusions

People who may not decide, approve or read a case, and the rule that excluded them (Ops §0.5). Class: append-only ledger (exclusions are never removed; the effective set is the union of all rows for the case). Scope: staff-only. Retention: `standing_case`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| case_type | text | no | ck in (`account_review`, `appeal`, `promotion_application`) | 16, 12 and 17 keep their own exclusion lists using the same rule names |
| case_id | uuid | no | | |
| excluded_user_id | uuid | no | | |
| rule | text | no | ck in (`is_subject`, `made_or_approved_original_dr`, `made_or_approved_related_dr`, `investigated_ts_case`, `current_referee_or_panel_lead`, `requesting_delivery_lead`, `reports_to_original_decider`, `declared_conflict`, `practitioner_advocate_for_subject`, `decided_earlier_level`) | |
| source_ref_type | text | yes | | e.g. `decision_record` |
| source_ref_id | uuid | yes | | the DR or relationship that triggered the rule |
| computed_by_job | text | no | | |
| recorded_at, recorded_by | | | | |

Indexes: `uq_conflict_exclusions__case_type__case_id__excluded_user_id__rule`, `ix_conflict_exclusions__excluded_user_id`.

#### standing.account_reviews

The case shown to the practitioner (E-41), opened only through the kernel command `OpenAccountReview`. Class: mutable aggregate. Scope: practitioner-private (owner reads), staff scoped. Retention: `standing_case`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `arv` |
| ref | text | no | UK, ck `^AR-[0-9A-HJKMNP-TV-Z]{6}$` | random |
| practitioner_id | uuid | no | | |
| kind | text | no | ck in (`review`, `information_request`) | the information-request variant has no restriction and no adverse finding (E-41 state) |
| category | text | no | ck in (`authenticity`, `identity`, `account_sharing`, `credential_mismatch`, `confidentiality`, `harassment`, `payment_fraud`, `quality_pattern`, `policy`, `information_request`) | drives the H1 ("We're reviewing … for [category]") |
| origin_module | text | no | ck in (`ops`, `quality`, `profile`, `staffing`, `pay`) | who opened it through the kernel |
| origin_ref_type | text | no | | `ts_case`, `authenticity_investigation`, `credential`, `ending_notice` |
| origin_ref_id | uuid | no | | |
| status | text | no | ck in (`open`, `responded`, `in_review`, `decided`, `withdrawn`, `closed`) | §3.1 |
| opened_dr_id | uuid | no | FK `decision_records(id)` | DR `REVIEW/open` |
| opened_at | timestamptz | no | | |
| opened_by_role | text | no | | shown as "Opened … by [role, level]" (D-40) |
| respond_by_at | timestamptz | no | | `opened_at` + `C4.response_window_days` (calendar), end of day in the practitioner's time zone |
| decision_promised_on | date | no | | `respond_by_at` + `C4.appeal_sla_business_days` on the contracting entity's calendar; shown on E-41; interpreted in the practitioner's time zone |
| linked_hold_ids | uuid[] | no | default `{}` | `pay.holds` cited at opening; live amounts come from 17 |
| pauses_new_record_sharing | bool | no | default false | true for `authenticity` (E-35 state); read by 19 |
| accepted_finding_at | timestamptz | yes | | practitioner chose "Accept the finding" |
| deciding_appeal_id | uuid | yes | FK `appeals(id)` | the level-1 appeal that decides it |
| outcome | text | yes | ck in (`cleared`, `partly_upheld`, `upheld`, `withdrawn`, `information_confirmed`); required when status in (`decided`, `withdrawn`, `closed`) | |
| outcome_dr_id | uuid | yes | FK `decision_records(id)` | |
| decided_at | timestamptz | yes | | |
| created_at, created_by, updated_at, updated_by, lock_version | | | | |

Indexes: `ix_account_reviews__practitioner_id__status`, `ix_account_reviews__status__respond_by_at` (for the default-review job), `ix_account_reviews__origin_ref_type__origin_ref_id`. PII: none direct; `practitioner_id` `pii:indirect`.

#### standing.account_review_reasons

One reason on an account review: a specific sentence, the clause, the evidence, the method and what would resolve it (E-41 Evidence card). Class: append-only ledger (frozen at opening). Scope: practitioner-private, staff scoped. Retention: `standing_case`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| account_review_id | uuid | no | FK `account_reviews(id)` | |
| position | int | no | ck between 1 and 10; UK `(account_review_id, position)` | E-41 "usually 1–3" |
| reason_code_id | uuid | no | FK `reason_codes(id)` | |
| sentence_sha256 | char(64) | no | | one specific sentence; linted (A-30 banned words) |
| clause_ref | text | no | ck ≤ 120 | e.g. `M-12 §7.2` |
| policy_document_version_id | uuid | yes | | `content.legal_document_versions` |
| method_sha256 | char(64) | yes | | "flagged by …, then examined by [role]" |
| resolution_hint_sha256 | char(64) | no | | "What would resolve it" |
| affects_record | bool | no | default false | links to Record effects for C11 remedies |
| recorded_at, recorded_by | | | | |

Trigger: `account_review_reasons__append_only`. Evidence: `evidence_citations` with `cited_by_type = 'account_review_reason'`.

#### standing.restrictions

A scoped limit on access, the least restrictive that addresses the risk. Created only by the kernel `ImposeRestriction`. Class: mutable aggregate with immutable scope (trigger); narrowing or converting creates a new row that supersedes. Scope: practitioner-private, staff scoped. Retention: `standing_case`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `rst` |
| practitioner_id | uuid | no | | |
| account_review_id | uuid | no | FK `account_reviews(id)` | every restriction has an account review as its review route (X5) |
| scope | text | no | ck in (`engagement`, `new_briefs`, `referee`, `account`) | |
| engagement_id | uuid | yes | ck not null iff `scope = 'engagement'` | |
| field_id | uuid | yes | | optional narrowing of `referee` |
| kind | text | no | ck in (`interim`, `final`, `protective`) | `protective` only from 25's `ApplyProtectiveLock` (A-21 exception) |
| status | text | no | ck in (`active`, `lifted`, `superseded`) | §3.2 |
| reason_code_id | uuid | no | FK `reason_codes(id)` | scope must be in `allowed_scopes` |
| least_restrictive_note_sha256 | char(64) | yes | ck not null when `scope = 'account'` | why a narrower scope does not address the risk |
| in_flight_policy | text | no | ck in (`finish_and_pay`, `return_and_pay`) | copied from the reason code's template; in-flight briefs finish or are returned, and time is always paid (`35` R-110) |
| effective_from | timestamptz | no | | |
| review_on | date | no | | practitioner time zone; ≤ `account_reviews.decision_promised_on` for `interim` |
| imposed_dr_id | uuid | no | FK `decision_records(id)` | DR `RESTRICT/impose` (two-person) |
| supersedes_id | uuid | yes | FK `restrictions(id)` | |
| superseded_by_id | uuid | yes | FK `restrictions(id)` | |
| lifted_at | timestamptz | yes | | |
| lifted_dr_id | uuid | yes | FK `decision_records(id)` | DR `RESTRICT/lift` |
| created_at, created_by, updated_at, updated_by, lock_version | | | | |

Indexes: `ix_restrictions__practitioner_id__status`, `ix_restrictions__engagement_id` (partial active), `ix_restrictions__review_on` (partial active). Trigger: `restrictions__immutable_scope` blocks changes to every column except `status`, `superseded_by_id`, `lifted_at`, `lifted_dr_id`, audit columns.

#### standing.appeals

A request for an independent human to review a decision (C4), plus the default review the platform opens when a practitioner says nothing. Class: mutable aggregate. Scope: practitioner-private (owner reads), staff scoped and conflict-filtered. Retention: `standing_case`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `apl` |
| ref | text | no | UK, ck `^(AR|RV)-[0-9A-HJKMNP-TV-Z]{6}-R[1-9]$` | |
| practitioner_id | uuid | no | | |
| subject_type | text | no | ck in (`account_review`, `ending`, `application_decision`, `level_change`, `pay_dispute`) | `03` §3.9; challenges are not appealable here except through the restriction or ending they caused (D-50) |
| subject_id | uuid | no | | `account_reviews.id`, `staffing.ending_notices.id`, `vetting.vetting_decisions.id`, `record.promotion_applications.id` or `record.level_assignments.id`, `pay.pay_disputes.id` |
| account_review_id | uuid | yes | FK `account_reviews(id)`; ck not null iff `subject_type = 'account_review'` | |
| original_dr_id | uuid | no | FK `decision_records(id)` | the decision under review; its action must have `review_route_type` in (`appeal`, `further_review`) |
| review_level | int | no | ck in (1, 2) | 2 = further review on new evidence (Q-3.8, `C4.appeal_levels_max`) |
| parent_appeal_id | uuid | yes | FK `appeals(id)`; ck not null iff `review_level = 2` | |
| origin | text | no | ck in (`practitioner_request`, `default_review`) | |
| status | text | no | ck in (`submitted`, `assigned`, `escalated`, `decided`, `withdrawn`) | §3.3 |
| statement_sha256 | char(64) | yes | | overall statement (optional) |
| has_new_evidence | bool | no | default false | required true for level 2 |
| is_late | bool | no | default false | submitted after `respond_by_at` |
| late_reason_sha256 | char(64) | yes | ck not null when `is_late` and `origin = 'practitioner_request'` | |
| wants_call | bool | no | default false | Q-3.7 (v1 hearing) |
| field_id | uuid | yes | | practitioner's field for the C10 gate |
| requires_field_qualification | bool | no | | copied from the original DR's action type |
| held_amount_minor | bigint | yes | ck ≥ 0 | sort key only ("appeals with held pay sort first"); refreshed on `pay.hold.*` |
| held_currency | char(3) | yes | ck `^[A-Z]{3}$` | |
| submitted_at | timestamptz | no | | |
| sla_clock_id | uuid | no | | `platform.sla_clocks`, definition `SLA-APPEAL` |
| decision_due_at | timestamptz | no | | projection of the clock's due time, refreshed on clock events |
| assigned_reviewer_user_id | uuid | yes | | |
| assigned_at | timestamptz | yes | | |
| escalated_at | timestamptz | yes | | |
| extended_until | timestamptz | yes | | after `ExtendAppealDeadline` |
| withdrawn_at | timestamptz | yes | | |
| withdrawn_by_kind | text | yes | ck in (`practitioner`, `origin_team`) | |
| created_at, created_by, updated_at, updated_by, lock_version | | | | |

Indexes: `uq_appeals__subject_type__subject_id__review_level` (partial: status not `withdrawn`; one live appeal per subject and level), `ix_appeals__status__decision_due_at`, `ix_appeals__assigned_reviewer_user_id__status`, `ix_appeals__practitioner_id`. PII: none direct.

#### standing.appeal_reason_responses

The practitioner's stance and response per reason (E-42 step 1). Class: append-only (frozen at submission; later information goes to `appeal_messages`). Scope: practitioner-private, staff scoped. Retention: `standing_case`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| appeal_id | uuid | no | FK `appeals(id)` | |
| account_review_reason_id | uuid | yes | FK `account_review_reasons(id)` | null for subjects without reasons (endings, application decisions), where `position` refers to the original DR's single reason |
| position | int | no | UK `(appeal_id, position)` | |
| stance | text | no | ck in (`agree`, `disagree`, `partly`) | |
| response_sha256 | char(64) | yes | | text ≤ `standing.appeal_statement_max_chars` (5,000), no minimum |
| recorded_at, recorded_by | | | | |

#### standing.appeal_attachments

Files the practitioner attaches, or system records they point to ("Ask us to look at something we have"). Class: append-only. Scope: practitioner-private, staff scoped. Retention: `standing_case`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| appeal_id | uuid | no | FK `appeals(id)` | |
| kind | text | no | ck in (`file`, `system_record`) | |
| evidence_item_id | uuid | yes | FK `evidence_items(id)`; ck not null when `kind = 'file'` | upload → `AttachEvidence` with `source = 'practitioner_upload'` |
| record_type | text | yes | ck in (`work_log_entry`, `brief_draft`, `submission`, `review_outcome`, `challenge_outcome`, `pay_line`); not null when `system_record` | |
| record_id | uuid | yes | | |
| captured_evidence_item_id | uuid | yes | FK `evidence_items(id)` | filled by `standing.capture_system_record_evidence` as a new row, see note |
| caption_sha256 | char(64) | yes | | |
| recorded_at, recorded_by | | | | |

Constraint: `ck_appeal_attachments__count` enforced in the command (≤ `standing.appeal_max_attachments`, 10; files ≤ `standing.appeal_max_file_bytes`, 20 MB; MIME in PDF, PNG, JPEG, DOCX, TXT, ZIP). Note: because the table is append-only, a captured snapshot is recorded as a second row (`kind = 'system_record'`, same `record_id`, `captured_evidence_item_id` set); the query reads the latest row per `record_id`.

#### standing.appeal_messages

The "Add information" thread on E-41/E-42, information requests to the practitioner or to the original team, extension requests and reviewer notes. Class: append-only ledger (messages are never edited; a correction is a new message). Scope: practitioner sees `practitioner_visible` rows of their own cases; staff scoped and conflict-filtered. Retention: `standing_case`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| thread_type | text | no | ck in (`account_review`, `appeal`) | |
| account_review_id | uuid | yes | FK; ck exactly one of `account_review_id`, `appeal_id` set | |
| appeal_id | uuid | yes | FK | |
| kind | text | no | ck in (`add_information`, `information_request`, `information_response`, `reviewer_note`, `original_team_reply`, `extension_request`, `extension_agreement`, `extension_refusal`, `acceptance_statement`, `system_notice`) | |
| author_kind | text | no | ck in (`practitioner`, `reviewer`, `original_team`, `advocate`, `system`) | the Advocate may post on the practitioner's behalf, labelled |
| author_user_id | uuid | yes | | |
| visibility | text | no | ck in (`practitioner_visible`, `internal`) | `reviewer_note` and `original_team_reply` default internal |
| addressed_to | text | yes | ck in (`practitioner`, `original_team`) | for `information_request` |
| due_at | timestamptz | yes | | for `information_request` |
| in_reply_to_id | uuid | yes | FK `appeal_messages(id)` | |
| body_sha256 | char(64) | no | | ≤ 5,000 chars |
| extension_business_days | int | yes | ck between 1 and `C4.appeal_extension_max_business_days` | for extension rows |
| recorded_at, recorded_by | | | | |

Indexes: `ix_appeal_messages__account_review_id__recorded_at`, `ix_appeal_messages__appeal_id__recorded_at`.

#### standing.appeal_drafts

E-42 per-step autosave ("Saved 14:20"; drafts kept 30 days). Class: ephemeral. Scope: practitioner-private. Retention: `ephemeral_draft` (`standing.appeal_draft_retention_days`, 30).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | | |
| subject_type | text | no | same check as `appeals` | |
| subject_id | uuid | no | UK `(practitioner_id, subject_type, subject_id, review_level)` | |
| review_level | int | no | default 1 | |
| current_step | int | no | ck between 1 and 3 | |
| content | jsonb | no | | zod `AppealDraftV1`: responses per reason, statement, captions, pointers, call preference, late reason; `pii:direct` possible |
| content_schema_version | int | no | default 1 | |
| pending_file_ids | uuid[] | no | default `{}` | uploaded, not yet attached as evidence |
| revision | int | no | default 1 | autosave conflict check |
| expires_at | timestamptz | no | | `updated_at` + 30 days |
| created_at, updated_at | | | | |

#### standing.appeal_decisions

The independent reviewer's decision (A-25), published verbatim to E-43. Class: versioned document (mutable while `draft`; immutable from `published`; one row per appeal). Scope: practitioner reads own published decisions; staff scoped. Retention: `standing_case`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `ard` |
| appeal_id | uuid | no | FK `appeals(id)`, UK | |
| status | text | no | ck in (`draft`, `published`) | |
| outcome | text | yes | ck in (`upheld`, `partly_upheld`, `overturned`); required when published | |
| grounds | text | yes | ck in (`merits`, `process`); required when published | process overturn flags the original team (A-25) |
| reasoning_text | text | yes | ck ≤ 20000 | draft working copy; cleared to null on publish (the published text lives in `decision_record_texts`) |
| reasoning_sha256 | char(64) | yes | required when published | equals the DR's `reasoning_sha256` |
| next_steps_sha256 | char(64) | yes | required when outcome is `upheld` or `partly_upheld` | "what happens next" |
| decided_by_user_id | uuid | yes | required when published | |
| published_at | timestamptz | yes | | |
| dr_id | uuid | yes | FK `decision_records(id)` | DR `REVIEW/decide_appeal` |
| created_at, created_by, updated_at, updated_by, lock_version | | | | |

Trigger: `appeal_decisions__freeze` blocks every update once `status = 'published'`. PII: `reasoning_text` (draft) `pii:direct`.

#### standing.appeal_decision_findings

Per-reason finding ("Reason 1: not upheld because …"). Class: versioned document (freezes with the decision). Retention: `standing_case`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| appeal_decision_id | uuid | no | FK | |
| account_review_reason_id | uuid | yes | FK | null for single-reason subjects |
| position | int | no | UK `(appeal_decision_id, position)` | |
| finding | text | no | ck in (`upheld`, `not_upheld`) | "upheld" = the original reason stands |
| reasoning_text | text | yes | | draft working copy |
| reasoning_sha256 | char(64) | yes | required on publish | |
| redaction_justified | bool | yes | | the reviewer's judgement on hidden evidence (A-25) |

Evidence considered: `evidence_citations` with `cited_by_type = 'appeal_decision_finding'`. Trigger: `appeal_decision_findings__freeze`.

#### standing.remedies

Effects ordered by a published decision, executed by their owning modules and tracked to fulfilment. "Remedies" here also include the rare adverse effect a decision *confirms* (`direction = 'confirmed_effect'`, e.g. a level change upheld on review), because that effect may only happen as an output of a C4 decision (C18). Class: mutable aggregate (status only). Retention: `standing_case`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `rmd` |
| appeal_decision_id | uuid | no | FK | |
| direction | text | no | ck in (`remedy`, `confirmed_effect`) | |
| effect_type | text | no | ck in (`release_pay`, `compensate_late_release`, `lift_restriction`, `narrow_restriction`, `finalise_restriction`, `restore_access`, `restore_level`, `level_change`, `restore_record_entry`, `remove_review_from_record`, `reinstate_application`, `reconsider_application`, `restore_engagement_access`, `none`) | |
| target_module | text | no | ck in (`standing`, `pay`, `record`, `quality`, `vetting`, `staffing`, `iam`) | |
| target_ref_type | text | yes | | e.g. `hold`, `level_assignment`, `record_entry`, `review`, `vetting_decision` |
| target_ref_id | uuid | yes | | |
| amount_minor | bigint | yes | ck ≥ 0 | for pay effects |
| currency | char(3) | yes | | |
| params | jsonb | no | default `'{}'` | e.g. `{field_id, level}` for level effects |
| due_on | date | yes | | e.g. `SLA-RELEASE` target for `release_pay` (clock owned by 17) |
| status | text | no | ck in (`ordered`, `fulfilled`, `failed`, `not_applicable`) | §3.5 |
| fulfilled_at | timestamptz | yes | | |
| fulfilment_event_id | uuid | yes | | outbox event that confirmed it |
| created_at, created_by, updated_at, updated_by, lock_version | | | | |

Indexes: `ix_remedies__status__due_on`, `ix_remedies__target_ref_type__target_ref_id`.

#### standing.outcome_feedback

E-43 "Was this explained clearly?" (1–5 plus comment). Feeds reasoning quality, never the decision. Class: append-only. Scope: practitioner writes own; staff (`appeals_lead`) reads aggregates. Retention: `standing_case`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| appeal_decision_id | uuid | no | FK, UK | one per decision |
| practitioner_id | uuid | no | | |
| clarity_score | int | no | ck between 1 and 5 | |
| comment_sha256 | char(64) | yes | | |
| recorded_at, recorded_by | | | | |

#### standing.standing_events

The practitioner's Standing history (E-39 History; never deleted from their own view). Written by this module's commands and by subscribers to other modules' events. Class: append-only ledger. Scope: practitioner-private (owner reads), staff scoped. Retention: `standing_ledger`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `sev` |
| practitioner_id | uuid | no | | |
| event_type | text | no | ck in (`ending_notice_issued`, `ending_notice_amended`, `engagement_ended`, `account_review_opened`, `information_requested`, `restriction_imposed`, `restriction_lifted`, `restriction_narrowed`, `appeal_submitted`, `appeal_decided`, `account_review_decided`, `account_review_withdrawn`, `challenge_decided`, `pay_dispute_decided`, `pay_held`, `pay_released`, `level_changed`, `promotion_decided`, `application_decided`, `sla_missed`) | E-39 History "Event" column |
| occurred_at | timestamptz | no | | |
| engagement_id | uuid | yes | | |
| subject_type | text | no | | |
| subject_id | uuid | no | | |
| dr_id | uuid | yes | | DR ref shown in the row |
| outcome_code | text | yes | ck ≤ 40 | e.g. `overturned`, `upheld`, `ended_as_planned` |
| facts | jsonb | no | default `'{}'` | display facts (dates, amounts, notice days); no free text |
| link_route | text | no | | E-40/E-41/E-43/E-28/E-32/E-38 route |
| source_event_id | uuid | no | UK | outbox event ID (idempotent subscriber) or this module's own event |
| recorded_at, recorded_by | | | | |

Indexes: `ix_standing_events__practitioner_id__occurred_at` (desc).

#### standing.standing_statuses

Projection with the four Standing states (glossary §5.5) and the access mode. Updated inline by this module's commands and subscribers; rebuildable from `restrictions`, `account_reviews`, `appeals` and the latest ending-notice facts. Class: projection. Scope: practitioner-private (owner reads), staff scoped; 10 and 15 read through `GetStandingStatus` / `GetActiveRestrictions`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | UK | |
| status | text | no | ck in (`good_standing`, `notice`, `review`, `restricted`) | precedence: `restricted` > `review` > `notice` > `good_standing` |
| access_mode | text | no | ck in (`full`, `limited_shell`) | `limited_shell` iff an active `account` or `protective` restriction exists (D-04, D-66) |
| active_scopes | text[] | no | default `{}` | |
| open_account_review_count | int | no | default 0 | |
| open_appeal_count | int | no | default 0 | |
| active_notice_count | int | no | default 0 | from `staffing.placement.ending_notice_*` until `staffing.placement.ended` |
| next_notice_end_on | date | yes | | hero subline |
| most_urgent_type | text | yes | ck in (`account_review`, `appeal`, `ending_notice`) | E-39 "account reviews always sort first" |
| most_urgent_id | uuid | yes | | |
| computed_at | timestamptz | no | | |
| source_event_id | uuid | yes | | last event applied |
| projection_version | int | no | default 1 | |

Index: `ix_standing_statuses__status` (A-01 counts).

### 2.3 Reporting views (Published Language for 20 Open Ledger)

Read-only views in schema `standing`, granted to the Ledger computation role; pseudonymous; no text bodies.

| View | Grain | Feeds |
|---|---|---|
| `standing.rv_account_reviews` | account review: category, kind, opened, respond-by, outcome, decided, held amount bucket, had interim restriction | LG-REMOVALS, held-aside duration |
| `standing.rv_restrictions` | restriction: scope, kind, imposed, lifted, superseded, reason family | LG-REMOVALS (scope `account` and final) |
| `standing.rv_appeals` | appeal: subject type, origin, level, submitted, decided, outcome, grounds, within SLA (from clock), escalated, external reviewer used, original team | LG-APPEALS (requested, decided within SLA, reversal rate, median business days to decision) |
| `standing.rv_decision_counts` | day × action × producer module | A-26 DR coverage checks, A-27 control-bypass reconciliation |
| `standing.rv_outcome_feedback` | decision: clarity score bucket | internal reasoning-quality metric |

## 3. State machines

Transitions use `where id = $1 and status = $expected` (`00_conventions.md` §8.5). Every transition marked DR writes a Decision Record in the same transaction; every transition marked "event" appends to the outbox in the same transaction.

### 3.1 Account review (`account_reviews.status`)

Kind `review` (the C4 case):

```mermaid
stateDiagram-v2
  [*] --> open : OpenAccountReview [kernel, reasons and evidence, snapshot] / DR REVIEW/open
  open --> in_review : SubmitAppeal [practitioner] / appeal, SLA-APPEAL starts
  open --> in_review : AcceptFinding [practitioner] / default review opened now
  open --> in_review : OpenDefaultReview [respond_by passed, no appeal] / default review
  open --> withdrawn : WithdrawAccountReview [origin team lead, in practitioner favour] / DR, lift restrictions
  in_review --> withdrawn : WithdrawAccountReview / DR, appeal withdrawn
  in_review --> decided : PublishAppealDecision [level 1 appeal] / DR, remedies
  decided --> decided : PublishAppealDecision [level 2 further review] / DR, outcome revised
  withdrawn --> [*]
  decided --> [*]
```

Kind `information_request` (no restriction, no adverse finding; E-41 "We need to confirm your [licence]"):

```mermaid
stateDiagram-v2
  [*] --> open : OpenAccountReview [kind information_request] / DR REVIEW/request_information
  open --> responded : RecordPractitionerResponse / message, event
  responded --> open : RequestPractitionerInformation [more needed] / message, event
  open --> closed : CloseInformationRequest [origin team] / DR, outcome information_confirmed
  responded --> closed : CloseInformationRequest [origin team] / DR
  open --> withdrawn : WithdrawAccountReview / DR
  responded --> withdrawn : WithdrawAccountReview / DR
  closed --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects (writes, events, DR, SLA clock, notifications) |
|---|---|---|---|---|
| — | `open` | `OpenAccountReview` (kernel, from 25 `ApproveRestriction`, 16 `RecordInvestigationFinding` with restriction proposal approved, 11 credential re-check, 14 `IssueEndingNotices` for `ENG-END/quality`) | ≥ 1 reason; each reason has a code from the published version, a specific sentence, clause, resolution hint and ≥ the code's `min_evidence_count` visible citations (or redaction reasons); snapshot rendered from the S-28.1 / E-41 template version; practitioner exists and is not `closed` | Insert review + reasons + citations; DR `REVIEW/open` (C4, snapshot, review route `appeal`/`SLA-APPEAL`); Standing event `account_review_opened`; status → `review`; event `standing.account_review.opened` (22 sends S-28.1; 17 surfaces hold proposals; 19 pauses public sharing if `pauses_new_record_sharing`) |
| `open` | `in_review` | `SubmitAppeal` | practitioner owns review; no live level-1 appeal | Appeal `submitted` (§3.3); `deciding_appeal_id` set; clock `SLA-APPEAL` started; event `standing.appeal.submitted` (S-28.3) |
| `open` | `in_review` | `AcceptFinding` | practitioner owns review; confirm dialog acknowledged | Message `acceptance_statement`; `accepted_finding_at`; a `default_review` appeal is opened at once so an uninvolved person still decides (the acceptance is evidence, not a decision); **no pay is forfeited** (§10.2) |
| `open` | `in_review` | `OpenDefaultReview` (job) | `respond_by_at` < now; no appeal; not withdrawn | `default_review` appeal; clock started; event `standing.appeal.submitted` (origin `default_review`) |
| `open`/`in_review` | `withdrawn` | `WithdrawAccountReview` | actor holds `account_reviews:decide` in the origin team (`ts_lead` for T&S reviews), not excluded; outcome is in the practitioner's favour | DR `REVIEW/withdraw`; all active restrictions lifted (`LiftRestriction`, DR each); open appeal → `withdrawn` (`origin_team`), clock stopped; remedies `release_pay` for linked holds recorded on the DR facts and emitted in `standing.account_review.decided` (outcome `withdrawn`); status recomputed; S-28.5 |
| `in_review` | `decided` | `PublishAppealDecision` (level 1) | see §3.3 | `outcome` = `cleared` (appeal `overturned`), `partly_upheld`, `upheld`; `outcome_dr_id`; event `standing.account_review.decided` |
| `decided` | `decided` | `PublishAppealDecision` (level 2) | `has_new_evidence`; reviewer not excluded (includes `decided_earlier_level`) | Outcome revised; previous outcome remains in DRs and Standing history; event `standing.account_review.decided` (with `revises_dr_id`) |
| `open` | `responded` | `RecordPractitionerResponse` | `kind = information_request` | Message `information_response` + evidence; event `standing.account_review.responded` (origin module re-checks) |
| `open`/`responded` | `closed` | `CloseInformationRequest` | actor in origin team | DR `REVIEW/close_information_request`; outcome `information_confirmed`; S-28.5 if anything was restricted (never for this kind) |

### 3.2 Restriction (`restrictions.status`)

```mermaid
stateDiagram-v2
  [*] --> active : ImposeRestriction [kernel, two-person, evidence, open account review] / DR RESTRICT/impose
  active --> lifted : LiftRestriction [decision, withdrawal, moot engagement, protective lock cleared] / DR RESTRICT/lift
  active --> lifted : SLA-APPEAL breached, interim, not renewed / system LiftRestriction, DR RESTRICT/lift
  active --> superseded : ImposeRestriction [supersedes this, narrower or interim to final] / DR
  lifted --> [*]
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `active` | `ImposeRestriction` (kernel) | account review `open` or `in_review` with same practitioner; reason code allows the scope; `kind = interim` → scope ∈ `C4.permitted_interim_scopes` (build default `{engagement, new_briefs, referee}`, D-04, `35` R-108); `kind = protective` → caller is `ops.ApplyProtectiveLock` and `review_on` ≤ `C4.protective_lock_review_business_days`; `scope = account` → least-restrictive note; `second_approver_user_id` ≠ actor, neither excluded (two-person, Ops §0.5) except `protective` (system + rule, human confirmation within 1 bd); ≥ 1 visible evidence or redaction reason (X5); C16 check for `undisclosed_ai_use` | DR `RESTRICT/impose` (C4, C5); Standing event; status → `restricted`, `access_mode` → `limited_shell` when scope `account`/`protective`; event `standing.restriction.imposed` (14 excludes from matching, 15 blocks reservation by reading `GetActiveRestrictions` in its own transaction, R-096, 16 pauses Referee assignment for `referee`, 10 limited-access shell via `standing.status.changed`); in-flight briefs follow `in_flight_policy`, time always paid (R-110) |
| `active` | `lifted` | `LiftRestriction` (kernel) | caller is `PublishAppealDecision`, `WithdrawAccountReview`, 25 `CloseCase` in favour, 25 protective-lock review (cleared), or system job when the restricted engagement has ended (`RESTRICT/lift_moot`, favourable, no human needed) | DR `RESTRICT/lift`; `lifted_at`; Standing event; status recomputed; event `standing.restriction.lifted`; S-28.5 when status returns to `good_standing` |
| `active` | `lifted` | `platform.sla_clock.breached` for `SLA-APPEAL` (interim only) | `C4.interim_breach_action = auto_lift_unless_renewed` and no `ts_lead` renewal DR within one business day of the breach (at most one renewal) | System `LiftRestriction` with DR `RESTRICT/lift`; breach recorded and counted either way (`35` R-106) |
| `active` | `superseded` | `ImposeRestriction` with `supersedes_id` | new scope is narrower or equal (`partly_upheld` narrowing, `upheld` interim → final, protective → interim on human confirmation) | New row `active`; old row `superseded_by_id`; events `standing.restriction.lifted` (old, `reason = superseded`) and `standing.restriction.imposed` (new) |

### 3.3 Appeal (`appeals.status`)

```mermaid
stateDiagram-v2
  [*] --> submitted : SubmitAppeal or OpenDefaultReview or SubmitFurtherReview / SLA-APPEAL starts
  submitted --> assigned : AssignAppealReviewer [eligible, not excluded, field gate] / DR-free, event
  submitted --> escalated : EscalateAppeal [no eligible reviewer, or unassigned too long] / alert appeals lead
  escalated --> assigned : AssignAppealReviewer [appeals lead assigns eligible or external reviewer]
  assigned --> assigned : ReassignAppealReviewer [reviewer unavailable or newly excluded]
  assigned --> escalated : EscalateAppeal [reassignment found nobody eligible]
  assigned --> decided : PublishAppealDecision [assigned reviewer, checklist passes] / DR, remedies, clock stopped
  submitted --> withdrawn : WithdrawAppeal or WithdrawAccountReview / clock stopped
  assigned --> withdrawn : WithdrawAppeal or WithdrawAccountReview / clock stopped
  escalated --> withdrawn : WithdrawAppeal or WithdrawAccountReview / clock stopped
  decided --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `submitted` | `SubmitAppeal` (practitioner) | subject is reviewable: original DR action has route `appeal`; subject belongs to practitioner; no live appeal at that level; `subject_type = 'pay_dispute'` only after 17 decided the first level; `subject_type = 'ending'` only when the ending DR's reason is in a C4 family or the practitioner disputes the facts (E-40); late → late reason required (never refused, E-41 "the page never shuts the door"); responses ≤ 5,000 chars; ≤ 10 files | Rows in `appeals`, `appeal_reason_responses`, `appeal_attachments`; uploads registered as evidence (`AttachEvidence`); draft deleted; clock `SLA-APPEAL` started (`StartClock`, target `C4.appeal_sla_business_days`); `ComputeConflictExclusions`; Standing event; status `review`; event `standing.appeal.submitted` (S-28.3) |
| — | `submitted` | `OpenDefaultReview` (job) | account review `open`, `respond_by_at` passed | `origin = default_review`; clock started; same events |
| — | `submitted` | `SubmitFurtherReview` (practitioner) | parent appeal `decided`; `has_new_evidence = true` with ≥ 1 new attachment or message; `review_level` < `C4.appeal_levels_max` + 1 | `review_level = 2`; reviewers of level 1 excluded (`decided_earlier_level`) |
| `submitted`/`escalated` | `assigned` | `AssignAppealReviewer` ("Take next eligible", or lead assignment) | actor holds `appeals:decide` (or lead assigns a user who does); not in `conflict_exclusions` for the appeal or its account review; if `requires_field_qualification`, grant field scope covers `field_id` (C10); reviewer is not `system` (X6); reviewer's load < `standing.reviewer_max_open_appeals` | `assigned_reviewer_user_id`; audit; event `standing.appeal.assigned` (S-28.3 already sent; no new email) |
| `submitted`/`assigned` | `escalated` | `EscalateAppeal` (system) | zero eligible reviewers, or unassigned > `standing.appeal_unassigned_escalation_hours` | Alert to `appeals_lead` (A-01, A-24); event `standing.appeal.escalated`; **clock continues** (A-24) |
| `assigned` | `decided` | `PublishAppealDecision` | actor = assigned reviewer; still eligible (re-check exclusions); decision `draft` complete: outcome, grounds, reasoning (lint: no "final", "no appeal", §5.2 words), one finding per reason, next steps when not overturned; preview of E-43 rendered (snapshot); remedies consistent with outcome (§4.5) | Decision `published`; DR `REVIEW/decide_appeal` (C4, C5, + C10/C11/C18 as applicable; snapshot; `reverses_dr_id` = original DR when overturned, `reversal_kind = reverse` or `supersede` when partly); remedies inserted; in-module effects executed (lift, narrow, finalise restrictions); account review `decided`; clock stopped; Standing events; status recomputed; events `standing.appeal.decided`, `standing.account_review.decided` (S-28.4, S-28.5) |
| `submitted`/`assigned`/`escalated` | `withdrawn` | `WithdrawAppeal` (practitioner, own `practitioner_request` only) or `WithdrawAccountReview` | default reviews cannot be withdrawn by the practitioner | Clock stopped (`StopClock`, reason `withdrawn`); event `standing.appeal.withdrawn`; a withdrawn practitioner request on an account review falls back to a default review if the response window has passed |

Deadline extension (`ExtendAppealDeadline`) does not change `status`: the reviewer posts an `extension_request` (≤ `C4.appeal_extension_max_business_days`), the practitioner answers with `extension_agreement` or `extension_refusal` on E-41/E-42; only an agreement extends the clock (`PauseClock` reason `practitioner_agreed_extension` with scheduled `ResumeClock`, each a DR `CLOCK/extend`, see §11 Q-10). New information from the practitioner never restarts the clock (A-24).

### 3.4 Appeal decision (`appeal_decisions.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : SaveAppealDecisionDraft [assigned reviewer]
  draft --> draft : SaveAppealDecisionDraft [lock_version matches]
  draft --> published : PublishAppealDecision [checklist passes] / DR REVIEW/decide_appeal
  published --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — / `draft` | `draft` | `SaveAppealDecisionDraft` | actor is assigned reviewer; appeal `assigned` | Working copy (`reasoning_text`, findings); no event |
| `draft` | `published` | `PublishAppealDecision` | §3.3 | Texts moved to `decision_record_texts` (hash on DR, decision and findings); working copies nulled; trigger freezes the row; publish is irreversible (A-25), corrections only through a new DR or a further review |

### 3.5 Remedy (`remedies.status`)

```mermaid
stateDiagram-v2
  [*] --> ordered : PublishAppealDecision or WithdrawAccountReview
  ordered --> fulfilled : fulfilment event from owning module, or in-module effect done in same transaction
  ordered --> failed : failure event, or overdue past due_on
  failed --> ordered : RetryRemedy [appeals lead] / event re-emitted
  ordered --> not_applicable : MarkRemedyNotApplicable [appeals lead, target already in remedied state] / DR
  fulfilled --> [*]
  not_applicable --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `ordered` | `PublishAppealDecision` | outcome-consistent set (§4.5) | Row per effect; carried in `standing.appeal.decided` payload |
| `ordered` | `fulfilled` | `pay.hold.released`, `pay.late_compensation.issued`, `record.level.changed`, `record.entry.superseded` (restoration), `vetting.application.decided` (reconsidered); for effects with no confirming event (`remove_review_from_record` in 16, `restore_engagement_access` in 14) the `standing.watch_remedies` job reads the owning consumer's receipt for the `standing.appeal.decided` event (`platform` consumer receipt `processed`); in-module lift/narrow/finalise in the same transaction | event payload carries `remedy_id` (the owning module copies it from `standing.appeal.decided`) | `fulfilled_at`, `fulfilment_event_id`; Standing event `pay_released` for pay |
| `ordered` | `failed` | failure event or `standing.watch_remedies` job | `due_on` passed | Alert to appeals lead and owning team; A-01 breach count |
| `failed` | `ordered` | `RetryRemedy` | actor `appeals_lead` | Re-emit `standing.remedy.retry_requested` |
| `ordered` | `not_applicable` | `MarkRemedyNotApplicable` | target already remedied by another path | DR `REVIEW/remedy_not_applicable` |

### 3.6 Chain day (`decision_chain_days.status`)

```mermaid
stateDiagram-v2
  [*] --> sealed : SealChainDay [day ended plus grace] / day root computed
  sealed --> anchor_pending : AnchorChainDay / requests to FreeTSA and OpenTimestamps
  anchor_pending --> anchored : RFC 3161 token granted or OTS pending receipt stored
  anchor_pending --> anchor_failed : all providers failed after retries / alert
  anchor_failed --> anchor_pending : AnchorChainDay [retry]
  anchored --> confirmed : UpgradeOtsReceipt [Bitcoin attestation present] / event standing.chain.anchored
  confirmed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `sealed` | `SealChainDay` (job) | `now() ≥ chain_day + 1 day + standing.chain_seal_grace_minutes`; previous day sealed | Row with `day_root_sha256`; from now on the chain trigger refuses inserts for that day |
| `sealed` | `anchor_pending` | `AnchorChainDay` (job) | — | Anchor rows `requested` per provider (outside any DB transaction; result written after) |
| `anchor_pending` | `anchored` | provider response | at least one provider returned a verifiable receipt whose message imprint equals `day_root_sha256` | Receipt file stored; anchor row `granted` / `pending_confirmation` |
| `anchor_pending`/`anchor_failed` | `anchor_failed` / `anchor_pending` | retries | `standing.anchor_max_attempts` | Alert at 24 h without any anchor (`01` §3.2 target) |
| `anchored` | `confirmed` | `UpgradeOtsReceipt` (job) | OTS receipt upgraded with a Bitcoin attestation and the RFC 3161 token verifies | Event `standing.chain.anchored` |

Verification (`VerifyChain`) never changes `status`; it writes `decision_chain_verifications` and, on any non-`ok` result, raises a P1 incident and emits `standing.chain.verification_failed`.

### 3.7 Reason-code version (`reason_code_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : DraftReasonCodeVersion
  draft --> published : PublishReasonCodeVersion [ts_lead and legal_approver, two-person, lint passes] / DR REASON-CODES/publish
  published --> superseded : PublishReasonCodeVersion [next version] / DR
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `draft` | `DraftReasonCodeVersion` | `reason_codes:configure` | Copy of the published codes |
| `draft` | `published` | `PublishReasonCodeVersion` | two different approvers (`ts_lead`, `legal_approver`); banned stand-alone labels flagged `standalone_banned`; every practitioner label passes the A-30 lint; every `RESTRICT/*` code has `allowed_scopes` | DR; previous version `superseded`; event `standing.reason_codes.published` (22 re-lints templates; 25 refreshes A-22 pickers) |

### 3.8 Standing status (`standing_statuses.status`, projection)

```mermaid
stateDiagram-v2
  [*] --> good_standing : practitioner created
  good_standing --> notice : ending notice issued
  good_standing --> review : account review opened or appeal submitted
  good_standing --> restricted : restriction imposed
  notice --> good_standing : engagement ended and nothing open
  notice --> review : account review opened
  notice --> restricted : restriction imposed
  review --> restricted : restriction imposed
  review --> notice : review decided or withdrawn, notice still running
  review --> good_standing : review decided or withdrawn, nothing open
  restricted --> review : last restriction lifted, review still open
  restricted --> notice : last restriction lifted, notice still running
  restricted --> good_standing : last restriction lifted, nothing open
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| any | any | `RecomputeStandingStatus` (called inline by every command in this module and by subscribers) | computed, never set directly; precedence `restricted` > `review` > `notice` > `good_standing` | If `status` or `access_mode` changed: event `standing.status.changed` (10 toggles the limited-access shell; 22 S-28.5 when entering `good_standing` from `review`/`restricted`) |

Open review challenges (16) and pay queries (17) appear in E-39 Open items but do not change `standing_status` (a challenge is about one review, not the account; §10.2).

## 4. Key workflows

Participants: `STD` this module; `OTS` 25; `PAY` 17; `STF` 14; `WRK` 15; `QUA` 16; `VET` 12; `REC` 19; `IAM` 10; `COM` 22; `PLT` 26 (clocks, files, outbox relay); `OB` the outbox. Kernel calls run inside the caller's transaction as `security definer` functions owned by `writer_standing`.

### 4.1 Recording a decision (kernel `RecordDecision`, used by every module)

```mermaid
sequenceDiagram
  participant UI as Ops console or app page
  participant M as Deciding module
  participant COM as COM PreviewTemplate
  participant STD as STD RecordDecision
  participant DB as Postgres chain trigger
  participant OB as Outbox
  UI->>M: consequential command with reason code, reasoning, evidence ids, second approver
  M->>COM: render practitioner-visible snapshot, before the transaction
  COM-->>M: rendered text, template version, sha256
  rect rgb(235, 240, 250)
  note over M,OB: one transaction, actor-bound
  M->>M: own state change, as writer_module
  M->>STD: RecordDecision with commandExecutionId
  STD->>STD: validate action, reason code, evidence, route, approver, conflicts, field gate, actor kind
  STD->>DB: insert texts, citations, decision record
  DB->>DB: day advisory lock, seq, ref, prev and row hashes
  DB-->>STD: dcr id and DR ref
  STD->>OB: standing.decision.recorded
  M->>OB: module event carrying decision_record_id
  end
  M-->>UI: Result with DR ref, page re-renders from a query
```

1. Before opening the transaction, the caller renders the practitioner-visible snapshot through `comms.PreviewTemplate` (no external call happens inside the transaction, `00` §10). The ops preview sheet (Ops §0.7) shows the same render; its checklist is the client-side mirror of the guards below.
2. Inside the caller's transaction, `RecordDecision` checks, in order, and returns the first failure as `precondition` (counted as a control-bypass attempt, Ops §0.10): action registered for the producer module (`STANDING.UNKNOWN_ACTION`); reason code in the published version, family allowed for the action (`STANDING.REASON_CODE_NOT_CURRENT`, `STANDING.REASON_CODE_FAMILY_MISMATCH`); reasoning ≥ the action's minimum and passes the banned-word lint (`STANDING.REASONING_TOO_SHORT`, `STANDING.BANNED_WORDS`); stand-alone-banned codes carry an evidence block (`STANDING.STANDALONE_REASON_BANNED`); C4 actions have ≥ 1 citation, visible or with a redaction reason (`STANDING.EVIDENCE_REQUIRED`, `STANDING.REDACTION_REASON_REQUIRED`) and a review route (`STANDING.REVIEW_ROUTE_REQUIRED`); two-person actions have a different, non-excluded second approver (`STANDING.SECOND_APPROVER_REQUIRED`, `STANDING.SECOND_APPROVER_SAME_AS_ACTOR`, `STANDING.ACTOR_EXCLUDED_BY_CONFLICT`); adverse actions have a human actor or a system actor with `authorised_by_dr_id` pointing at a human DR (`STANDING.AUTOMATED_ACTOR_NOT_ALLOWED`, X6); field-gated actions have a covering field qualification (`STANDING.FIELD_QUALIFICATION_REQUIRED`); notifying actions carry a snapshot (`STANDING.SNAPSHOT_REQUIRED`); commitments include every default (`STANDING.COMMITMENTS_REMOVED`); a reversal targets an existing DR of the same subject (`STANDING.REVERSAL_TARGET_INVALID`).
3. The insert trigger serialises per UTC day, assigns `chain_seq` and `ref`, and computes the hashes (§2.2). If the day was already sealed (a transaction straddling midnight plus grace), the insert raises `STANDING.CHAIN_DAY_SEALED` and the command wrapper retries once; the retry lands on the new day.
4. A retried command with the same `command_execution_id` gets the existing DR back (idempotent), so the caller's own idempotency key is enough.
5. The DR ID goes into the caller's outbox event (`decision_record_id`) and into the practitioner-facing notice ("Decision reference DR-…").

### 4.2 Restriction with an account review (A-22 → E-41, S-28.1)

```mermaid
sequenceDiagram
  participant INV as T and S investigator
  participant LEAD as T and S lead approver
  participant OTS as OTS module 25
  participant PAY as PAY queries
  participant COM as COM PreviewTemplate
  participant STD as STD kernel
  participant OB as Outbox
  participant C as Consumers WRK STF QUA IAM COM PAY REC
  INV->>OTS: ProposeRestriction with scope, reasons, evidence, pay effect
  LEAD->>OTS: ApproveRestriction
  OTS->>PAY: GetPayOverview and ListDisputesAndHolds for linked holds
  OTS->>COM: render E-41 page and S-28.1 email snapshot
  rect rgb(235, 240, 250)
  note over OTS,OB: one transaction
  OTS->>STD: OpenAccountReview with reasons, citations, holds, snapshot
  STD->>STD: ComputeConflictExclusions for the new review
  STD->>STD: RecordDecision REVIEW open
  OTS->>STD: ImposeRestriction interim, actor proposer, second approver lead
  STD->>STD: guards X5, D-04 interim list, C16, two-person
  STD->>STD: RecordDecision RESTRICT impose, Standing events, status restricted
  STD->>OB: standing.account_review.opened, standing.restriction.imposed, standing.status.changed
  OTS->>OB: ops.case.restriction_approved
  end
  OB-->>C: relay at least once
  C->>C: WRK blocks reservation, STF excludes matching, QUA pauses Referee work, IAM limited shell, COM sends S-28.1, PAY re-links held lines, REC pauses public sharing
```

1. The investigator proposes in A-22 (25). Evidence items were captured into this module earlier through `AttachEvidence` (each with hash, captured-by and description); A-22 sets per-item visibility and redaction reasons, which become `evidence_citations` here.
2. The approver approves. 25 reads the pay effect from 17 (holds already created in A-19 against the T&S case before `ProposeRestriction`, two-person, C5, guard G8) and renders the E-41 snapshot and S-28.1 email (D-10: reason category in email, full reasons in app). `OpenAccountReview` carries those holds as `linked_hold_ids`; 17 re-links them to the review on `standing.account_review.opened` and aligns `SLA-HOLD-REVIEW` with `SLA-APPEAL` (no second proposal). Without a T&S case (14 quality endings, 16 authenticity escalations) 17 proposes the hold itself; either way the practitioner sees a held amount only once the account review is open (`35` R-095). When the practitioner is first told an investigation exists follows `C4.investigation_disclosure_mode` per case type (`at_proposal` for fraud, account sharing and impersonation; `at_opening` otherwise; D-04 owns the values, `35` R-108).
3. In one transaction 25 calls `OpenAccountReview` then `ImposeRestriction`. The DR for the restriction has `actor_user_id` = proposer and `second_approver_user_id` = approver.
4. 15 must not wait for the relay to stop new briefs: its `ReserveNextBrief` calls `standing.GetActiveRestrictions(practitioner_id)` synchronously (indexed, read-only, same transaction) in both directions, so a restriction is effective at commit and so is a lift; 15's `work_eligibility` projection is kept only for UI and the "restricted" banner (`35` R-096). Events update caches and other modules. Briefs already in flight follow the restriction's `in_flight_policy` (`finish_and_pay` or `return_and_pay`); their time is always paid. No scope in the catalogue ever covers Help, Contact, Pay, Standing or Data routes (E-49 to E-56, E-29 to E-34, E-39 to E-43), so a restricted person can still appeal, get help and be paid (`35` R-110).
5. 22 sends S-28.1 from the same template version and facts; 22's `comms.message.sent` triggers `standing.verify_notice_snapshot`, which compares the sent body hash with the DR's `snapshot_sha256` and raises an alert on mismatch.

Failure paths:
- No visible evidence and no redaction reason, scope not in `C4.permitted_interim_scopes` (build default `{engagement, new_briefs, referee}`; `account` only as `final` or `protective`; D-04 owns the value, `35` R-108), approver = proposer, approver excluded, `undisclosed_ai_use` backed only by detector output → `precondition` error; nothing is written; A-22 shows the checklist (AP11 fail closed).
- Snapshot rendering fails (22 unavailable) → `dependency` error before the transaction; nothing is written; the practitioner is never restricted without the notice that explains it.
- 25 records only signals until a human approves; there is no automated restriction path except the protective lock (§10.2).

### 4.3 Practitioner response: request a review, accept, or stay silent (E-41 → E-42)

```mermaid
flowchart TB
  N["Account review open<br/>E-41 notice with reasons, evidence, pay, dates"] --> Q{"Practitioner chooses"}
  Q -->|"Ask for a review"| D["E-42 wizard<br/>SaveAppealDraft autosave per step"]
  D --> S["SubmitAppeal<br/>per-reason stance and response, files, pointers"]
  Q -->|"Accept the finding"| A["AcceptFinding<br/>acceptance recorded as evidence"]
  Q -->|"Add information only"| I["AddAppealInformation<br/>thread on E-41"]
  Q -->|"No action by respond-by date"| J["standing.open_default_reviews job"]
  I --> Q
  S --> R["Appeal submitted<br/>SLA-APPEAL starts, S-28.3"]
  A --> DR2["Default review opened now"]
  J --> DR2
  DR2 --> R
  R --> AS["Assignment, section 4.4"]
  S -.->|"after respond-by date"| L["Late request accepted<br/>late reason required, never refused"]
  L --> R
```

1. `GetAccountReview` renders E-41 from the account review, its reasons and visible citations (signed URLs from `platform.IssueSignedUrl` after the RLS-checked query), restrictions ("what's restricted / what's not", the "not" list is fixed copy plus the practitioner's other active engagements from 14), the pay card from `pay.GetPayOverview`, the right-rail roles (D-40) and the advocate card (`support.GetContactOptions`).
2. E-42 saves each step with `SaveAppealDraft` (revision check; a stale revision returns `conflict` and the page shows the newer draft). Uploads go through `platform.RegisterUpload` → scan → `FinaliseUpload`; failed files show a per-file retry with the reason (size, type).
3. `SubmitAppeal` in one transaction: appeal + responses + attachments; uploads become evidence items (`AttachEvidence`, `source = practitioner_upload`); system-record pointers stored for later capture; clock `SLA-APPEAL` started; conflict exclusions computed; account review `in_review`; Standing event; draft deleted; event `standing.appeal.submitted` (S-28.3 "We've received your review request", decision due date from the clock).
4. Late request (after `respond_by_at`): accepted with a late reason. If a default review was already opened, the practitioner's submission attaches to it (statement, responses and files are added to the existing appeal, `origin` stays `default_review`) instead of creating a second appeal.
5. `AcceptFinding` records the acceptance and opens the default review at once; held pay is **not** forfeited (§10.2).
6. Silence: at `respond_by_at` the job opens the default review, so a person who was not involved still decides by the date promised on E-41.
7. Practitioner input is idempotent per `idempotency_key`; a double submit returns the existing appeal.

### 4.4 Assignment and conflict exclusions (A-24)

```mermaid
sequenceDiagram
  participant RV as Appeals reviewer
  participant UI as A-24 queue
  participant STD as STD
  participant Q as Sync queries IAM QUA STF SUP
  participant LEAD as Appeals lead
  RV->>UI: open queue
  UI->>STD: GetAppealsQueue
  STD-->>UI: rows, eligibility per row, excluded rows show existence only
  RV->>UI: Take next eligible
  UI->>STD: AssignAppealReviewer take_next
  rect rgb(235, 240, 250)
  note over STD,Q: one transaction
  STD->>Q: reporting line, declared conflicts, current Referee and Panel Lead relations, advocate assignment
  STD->>STD: ComputeConflictExclusions, union with earlier rows
  STD->>STD: pick oldest held-pay-first appeal where viewer eligible and field gate passes
  STD->>STD: set assigned reviewer, audit
  end
  STD-->>UI: assigned appeal id, open A-25
  alt nobody eligible
    STD->>STD: EscalateAppeal, clock continues
    STD-->>LEAD: alert in A-01 and A-24
    LEAD->>STD: AssignAppealReviewer to eligible or external reviewer
  end
```

0. `ComputeConflictExclusions` stays an 18 command (not kernel). Other modules read the rules and results through 18's public queries `standing.GetConflictRules()` (pure rules) and `standing.GetConflictExclusions(caseType, caseId)`; 16 keeps its own computed list on `challenges.conflict_exclusions`; 24 reads the set before assigning an Advocate and fails closed (`35` R-085). The owners supply the facts through queries: `iam.GetReportingLine`, `iam.ListDeclaredConflicts`, `quality.ListRefereeRelationships`, `quality.ListOpenChallenges`, and the helper `app.is_advocate_for(practitioner_id)`.
1. Exclusion rules (Ops §0.5): `is_subject`; `made_or_approved_original_dr` and `made_or_approved_related_dr` (any DR on the same case or the T&S case that opened it, read from `decision_records` by `case_type/case_id` and `subject`); `investigated_ts_case` (from `ops.GetCase` participants); `current_referee_or_panel_lead` (`quality.ListRefereeRelationships`, `staffing.GetStaffing`); `requesting_delivery_lead` (from the ending notice or case); `reports_to_original_decider` (`iam.GetReportingLine`); `declared_conflict` (`iam.ListDeclaredConflicts`); `practitioner_advocate_for_subject` (`support` advocate assignment, D-49: the Advocate never decides); `decided_earlier_level`.
2. Exclusions only grow; the effective set is the union. Every assignment and every decision publish re-runs the computation.
3. Ordering: appeals with held pay first (C5), then earliest `decision_due_at`.
4. Excluded reviewers see that the appeal exists (ID, type, SLA state) and the rule that excludes them ("Excluded: you approved DR-…"), never its content: the queue query returns masked rows; RLS blocks the case tables.
5. External independent reviewers are ordinary staff accounts with `is_external = true` and an `appeals_reviewer` grant scoped by client and field (10, K4, D-73).

### 4.5 Publishing a decision and its remedies (A-25 → E-43, S-28.4)

```mermaid
sequenceDiagram
  participant RV as Assigned reviewer
  participant UI as A-25
  participant COM as COM PreviewTemplate
  participant STD as STD
  participant PLT as PLT clocks
  participant OB as Outbox
  participant PAY as PAY
  participant REC as REC
  participant OTH as QUA VET STF IAM COM
  RV->>UI: SaveAppealDecisionDraft, outcome, findings per reason, reasoning
  UI->>COM: render E-43 and S-28.4 preview
  RV->>UI: Publish decision
  UI->>STD: PublishAppealDecision
  rect rgb(235, 240, 250)
  note over STD,OB: one transaction
  STD->>STD: re-check eligibility, lint, findings complete, remedy set matches outcome
  STD->>STD: publish decision, texts to companion table, freeze
  STD->>STD: RecordDecision REVIEW decide_appeal, reverses original DR when overturned
  STD->>STD: lift, narrow or finalise restrictions, each with DR
  STD->>STD: account review decided, remedies ordered, Standing events, status recomputed
  STD->>PLT: StopClock SLA-APPEAL
  STD->>OB: standing.appeal.decided, standing.account_review.decided, standing.restriction.lifted, standing.status.changed
  end
  OB-->>PAY: release holds, start SLA-RELEASE, late-release credit if due
  OB-->>REC: ApplyLevelChangeFromAppeal, RestoreRecordEntry
  OB-->>OTH: QUA restores review record, VET reconsiders application, STF restores access, IAM leaves limited shell, COM sends S-28.4 and S-28.5
  PAY-->>STD: pay.hold.released marks release_pay fulfilled
  REC-->>STD: record.level.changed marks level remedy fulfilled
```

Remedy set by outcome (validated in the command; the reviewer can add, not remove, auto-listed remedies, A-25):

| Outcome | Restrictions | Pay | Level and Record | Other |
|---|---|---|---|---|
| `overturned` | `lift_restriction` for every active restriction on the account review | `release_pay` for every linked hold; `compensate_late_release` is ordered by 17 automatically if release misses `SLA-RELEASE` | `restore_level` if a level effect existed; `restore_record_entry` for reasons with `affects_record`; `remove_review_from_record` when the original decision rested on a review | `reinstate_application` (application decision); `restore_engagement_access` (performance ending: 14 reinstates or re-issues the ending as non-performance with full wind-down) |
| `partly_upheld` | `narrow_restriction` (new scope chosen by the reviewer) or `lift_restriction` | `release_pay` for holds linked to `not_upheld` reasons | restore effects for `not_upheld` reasons | as above for the parts overturned |
| `upheld` | `finalise_restriction` (interim → final, with a `review_on` stated in next steps) | `release_pay` for every linked hold **unless** a 25 fraud-finding DR covers those lines (its ID is in the decision facts; 17 may then `ForfeitHeldLines`, two-person, and only because this appeal decision is `upheld` or `partly_upheld` with findings covering the lines, guard `PAY.FORFEIT_APPEAL_PENDING`, `35` R-097), because no hold may outlive its review (X4) and only proven fraud forfeits (C5) | `level_change` (confirmed effect) only if the original proposal included one | — |

Failure paths:
- Reviewer became excluded since assignment (new DR, new relation) → `STANDING.ACTOR_EXCLUDED_BY_CONFLICT`; the appeal is reassigned (`ReassignAppealReviewer`), the draft stays with the appeal for the next reviewer to read but is marked "draft by excluded reviewer, not used".
- Clock already breached → publish still allowed; `ExplainBreach` is required in the same publish form (breaches cannot be silenced, Ops §0.4); S-28.6 was already sent at breach.
- Remedy consumer fails → outbox retry; after N attempts the receipt is `dead`, the remedy watch job marks `failed`, the appeals lead sees it in A-01.

### 4.6 Information requests, added information and deadline extension

1. **To the practitioner.** `RequestPractitionerInformation` (reviewer, or the origin team on an `information_request` review) posts an `information_request` message with the exact items and `due_at`, emits `standing.account_review.information_requested` (S-28.2: in-app upload only, never by email reply). The practitioner answers with `RecordPractitionerResponse` (message + evidence). The appeal clock is not paused by an information request (A-24 rules).
2. **To the original team.** Same command with `addressed_to = original_team`; message is `internal`; the team replies with `original_team_reply` (internal). The original team never sees the reviewer's notes.
3. **Added information.** `AddAppealInformation` (practitioner) any time before the decision is published; after publication the composer is replaced by "Ask for a further review if you have new evidence".
4. **Extension.** `ExtendAppealDeadline` is two-step: the reviewer posts an `extension_request` (≤ `C4.appeal_extension_max_business_days`, with a reason); the practitioner agrees or refuses on E-41/E-42 (`AgreeAppealExtension`); only an agreement moves the due date through the kernel clock command `platform.ExtendClock(clock_id, new_due_at, reason, dr_id)` (allowed only for reasons in the clock definition; for `SLA-APPEAL` it requires the practitioner's agreement DR `CLOCK/extend`, and emits `standing.appeal.deadline_extended`), and the new date is shown everywhere the old one was. Pause-and-resume is not used, because it would misreport breach time (`35` R-113).

### 4.7 Sealing, anchoring and verifying the Decision Record chain

```mermaid
sequenceDiagram
  participant CR as Cron trigger
  participant WF as Workflow standing anchor
  participant STD as STD jobs
  participant DB as Postgres
  participant ST as Storage evidence bucket
  participant TSA as FreeTSA RFC 3161
  participant OTS as OpenTimestamps calendars
  CR->>STD: standing.seal_chain_day at 00:15 UTC
  STD->>DB: SealChainDay for yesterday, compute day root
  CR->>WF: start anchor workflow for the sealed day
  WF->>STD: AnchorChainDay, request rows
  WF->>TSA: timestamp query with day root imprint
  TSA-->>WF: TSR token
  WF->>OTS: submit day root digest
  OTS-->>WF: pending OTS receipt
  WF->>ST: store tsr and ots receipt files
  WF->>STD: record anchors, status anchored
  WF->>WF: sleep 6 h, upgrade OTS receipt, repeat until attested
  WF->>STD: UpgradeOtsReceipt, status confirmed, event standing.chain.anchored
  CR->>STD: standing.verify_chain at 02:30 UTC
  STD->>DB: recompute yesterday plus a random sample of older days
  STD->>DB: write verification rows, alert on any mismatch
```

1. Sealing waits `standing.chain_seal_grace_minutes` after midnight UTC so straddling transactions commit; `SealChainDay` takes the same `pg_advisory_xact_lock` as the DR insert before reading the day's last row (no false integrity alarm at the boundary, `35` R-115b); the chain trigger then refuses inserts for the sealed day. From v1 the anchored digest is `anchor_root_sha256`, one daily root over this day root and the pay journal chain (`hash_version` 2, R-115a).
2. Each provider call happens outside a database transaction; results are written in short transactions. If FreeTSA is down, OpenTimestamps alone is acceptable for `anchored`; if both fail, retries continue and an alert fires at 24 h (`01` §3.2).
3. Verification recomputes every row hash and the day root, checks the RFC 3161 token signature and message imprint, and checks that OTS receipts commit to the day root. Weekly, it verifies the full chain. Any mismatch is a P1 incident: DRs are never "fixed"; the incident runbook (`33`) compares with the off-platform backup and records a finding.
4. `VerifyChainDay` may be called by `security_admin`, `legal_approver`, `external_auditor`, `appeals_lead` (read-only) and `system` (`35` R-115c). The three chain jobs are covered by the composite heartbeat H3 (`platform.check_critical_schedules`, `35` R-138); a non-`ok` verification emits `standing.chain.verification_failed`, on which 26 runs `OpenIntegrityIncident` (S-12, kind `integrity`, P1, `35` R-050).
5. Auditor and Legal exports (`ExportDecisionTrail`) include DR rows, their companion texts (or "erased on … under policy …"), citations with evidence hashes, the day rows and the receipt files, so a third party can verify without our code (verifier spec in `31`).

### 4.8 Standing history and status from other modules

```mermaid
flowchart LR
  subgraph producers["Producers"]
    E1["staffing.placement.ending_notice_issued and amended"]
    E2["staffing.placement.ended"]
    E3["quality.challenge.decided"]
    E4["pay.dispute.decided"]
    E5["pay.hold.created and released"]
    E6["vetting.application.decided"]
    E7["record.promotion.decided and record.level.changed"]
    E8["platform.sla_clock.breached for SLA-APPEAL"]
  end
  H["standing subscribers<br/>idempotent by source_event_id"]
  SE[("standing_events")]
  SS[("standing_statuses")]
  OB["standing.status.changed"]
  E1 --> H
  E2 --> H
  E3 --> H
  E4 --> H
  E5 --> H
  E6 --> H
  E7 --> H
  E8 --> H
  H --> SE
  H --> SS
  SS -->|"status or access mode changed"| OB
```

1. Each subscriber inserts one `standing_events` row (unique `source_event_id`) and calls `RecomputeStandingStatus` in the same transaction.
2. Ending notices set `notice` (with `next_notice_end_on`) until `staffing.placement.ended`; amendments update the date. A performance ending also arrives as an account review through the kernel (14 calls `OpenAccountReview`), so its reasons and review route are the same as E-41's.
3. `platform.sla_clock.breached` for an `SLA-APPEAL` clock appends `sla_missed`; 22 sends S-28.6 from the clock event.
4. `standing.rebuild_standing_statuses` recomputes every projection nightly and alerts on any drift between the projection and a fresh computation.

### 4.9 Further review on new evidence (level 2)

1. E-43 shows "Ask for a further review if you have new evidence" (never "final", playbook §5.2). It opens E-42 in further-review mode ("Why the first review got it wrong" prompts).
2. `SubmitFurtherReview` requires `has_new_evidence` and at least one new attachment or a statement of the new facts; level-1 reviewers are excluded (`decided_earlier_level`); a new `SLA-APPEAL` clock starts.
3. The level-2 decision may revise the account review outcome (self-transition in §3.1). Both decisions remain visible on E-43 ("Reversed after further review" banner with both decisions).
4. Beyond level 2 there is no in-product route at MVP (Q-3.8, D-50); the E-43 page still lists data export, reference letters for past work, and the Advocate (§11 Q-6).

## 5. Commands, queries, events

### 5.1 Commands

Kernel commands (run inside the caller's transaction, `03` §2.6 rule 3):

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `standing.RecordDecision` | any module's consequential command (staff, practitioner, lab member, system, API key) | `action`, `reasonCode`, `reasoning`, `evidence[{evidenceItemId, visible, redactionReasonCode, redactionNote}]`, `subject{type,id}`, `subjectPractitionerId`, `labOrgId`, `case{type,id}`, `secondApproverUserId`, `commitments[]`, `snapshot{templateVersionId, channel, text, sha256}`, `reviewRoute{type, slaCode}`, `reversesDrId`, `reversalKind`, `authorisedByDrId`, `proposedByRule`, `actorFieldId`, `facts`, `commandExecutionId` | §4.1 step 2 | DR + texts + citations; event `standing.decision.recorded` | `STANDING.UNKNOWN_ACTION`, `.REASON_CODE_NOT_CURRENT`, `.REASON_CODE_FAMILY_MISMATCH`, `.REASONING_TOO_SHORT`, `.BANNED_WORDS`, `.STANDALONE_REASON_BANNED`, `.EVIDENCE_REQUIRED`, `.REDACTION_REASON_REQUIRED`, `.REVIEW_ROUTE_REQUIRED`, `.SECOND_APPROVER_REQUIRED`, `.SECOND_APPROVER_SAME_AS_ACTOR`, `.ACTOR_EXCLUDED_BY_CONFLICT`, `.AUTOMATED_ACTOR_NOT_ALLOWED`, `.FIELD_QUALIFICATION_REQUIRED`, `.SNAPSHOT_REQUIRED`, `.COMMITMENTS_REMOVED`, `.REVERSAL_TARGET_INVALID`, `.CHAIN_DAY_SEALED` (retried) | `command_execution_id` | every ops decision page; E-17, E-18, L-05, L-10 (lab and practitioner DRs) |
| `standing.AttachEvidence` | 25, 16, 11, 17, 14 commands (staff); this module's practitioner commands; system snapshot job | `fileId`, `source`, `sourceRef`, `capturedAt`, `mediaKind`, `description`, `subjectPractitionerId`, `labOrgId` (legal holds are `object`-scope rows in `platform.legal_holds`, not an input, `35` R-122) | file scanned `clean`; SHA-256 equals `platform.files.sha256`; description for image/audio/video | `evidence_items` row; audit event (no domain event) | `STANDING.FILE_NOT_CLEAN`, `.HASH_MISMATCH`, `.DESCRIPTION_REQUIRED` | `file_id` unique | A-22, A-15, A-04, E-42 |
| `standing.OpenAccountReview` | 25 `ApproveRestriction`; 25 information requests with no restriction (`kind = 'information_request'`, `35` R-109); 16 (authenticity outcome approved through 25); 11 credential re-check (`information_request`); 14 `IssueEndingNotices` for `ENG-END/quality` | `practitionerId`, `kind`, `category`, `origin{module, refType, refId}`, `reasons[{reasonCode, sentence, clauseRef, policyDocumentVersionId, method, resolutionHint, affectsRecord, evidence[]}]`, `linkedHoldIds[]`, `pausesNewRecordSharing`, `snapshot`, `commandExecutionId` | §3.1; `linkedHoldIds` exist and are linked to the origin T&S case (`pay.ListDisputesAndHolds`; 17 re-links them to the review, `35` R-095); `kind = 'information_request'` carries no restriction and no adverse finding (R-109) | Review + reasons + citations; exclusions computed; DR `REVIEW/open` (C4; route `appeal`, `SLA-APPEAL`); Standing event; status; event `standing.account_review.opened` | `STANDING.REASON_REQUIRED`, `.HOLD_NOT_LINKED`, plus `RecordDecision` errors | `(origin_ref_type, origin_ref_id, command_execution_id)` | A-22, A-10, A-04, E-41 |
| `standing.ImposeRestriction` | 25 `ApproveRestriction`, 25 `ApplyProtectiveLock`, this module's `PublishAppealDecision` (narrow, finalise) | `accountReviewId`, `scope`, `engagementId`, `fieldId`, `kind`, `effectiveFrom`, `reviewOn`, `reasonCode`, `reasoning`, `leastRestrictiveNote`, `evidence[]`, `secondApproverUserId`, `supersedesId`, `snapshot` | §3.2; `kind = interim` → scope ∈ `C4.permitted_interim_scopes` (R-108) | Restriction with `in_flight_policy` from the reason code's template (R-110); DR `RESTRICT/impose` (C4, C5); Standing event; status; event `standing.restriction.imposed` | `STANDING.RESTRICTION_REQUIRES_EVIDENCE`, `.INTERIM_SCOPE_NOT_PERMITTED`, `.SCOPE_NOT_ALLOWED_FOR_REASON`, `.REVIEW_ROUTE_REQUIRED`, `.LEAST_RESTRICTIVE_NOTE_REQUIRED`, `.DETECTOR_ONLY_EVIDENCE`, `.SUPERSEDE_MUST_NARROW` | `command_execution_id` | A-22, A-25 |
| `standing.LiftRestriction` | 25 `CloseCase` / protective-lock review; this module's decision and withdrawal; system (`RESTRICT/lift_moot`) | `restrictionId`, `reasonCode`, `reasoning`, `authorisedByDrId` | restriction `active` | DR `RESTRICT/lift`; Standing event; status; event `standing.restriction.lifted` | `STANDING.RESTRICTION_NOT_ACTIVE` | `command_execution_id` | A-22, A-25 |

Own commands:

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `standing.SaveAppealDraft` | practitioner | `subject{type,id}`, `reviewLevel`, `step`, `content`, `revision` | subject reviewable and owned | Upsert `appeal_drafts`; no event | `STANDING.SUBJECT_NOT_REVIEWABLE`, `conflict` on revision | `revision` | E-42 |
| `standing.SubmitAppeal` | practitioner | `subject`, `responses[{reasonId, stance, text}]`, `statement`, `attachments[{fileId, caption}]`, `pointers[{recordType, recordId}]`, `wantsCall`, `lateReason`, `idempotencyKey` | §3.3 | Appeal `submitted`; `AttachEvidence` per file; `StartClock SLA-APPEAL`; exclusions; account review `in_review`; Standing event; status; draft deleted; event `standing.appeal.submitted` | `STANDING.SUBJECT_NOT_REVIEWABLE`, `.APPEAL_ALREADY_OPEN`, `.LATE_REASON_REQUIRED`, `.TOO_MANY_ATTACHMENTS`, `.FILE_TOO_LARGE`, `.RESPONSE_TOO_LONG` | `idempotency_key` | E-42 |
| `standing.SubmitFurtherReview` | practitioner | `parentAppealId`, `statement`, `attachments[]`, `idempotencyKey` | parent `decided`; new evidence; levels not exhausted | Level-2 appeal; clock; exclusions incl. `decided_earlier_level`; event `standing.appeal.submitted` | `STANDING.NEW_EVIDENCE_REQUIRED`, `.REVIEW_LEVELS_EXHAUSTED` | `idempotency_key` | E-42, E-43 |
| `standing.AcceptFinding` | practitioner | `accountReviewId`, `confirmed: true`, `statement` | own; `open`; `kind = review` | Message `acceptance_statement`; `accepted_finding_at`; default review appeal; event `standing.appeal.submitted` (origin `default_review`) | `STANDING.ALREADY_IN_REVIEW` | `idempotency_key` | E-41 |
| `standing.AddAppealInformation` | practitioner; Practitioner Advocate on the practitioner's behalf (labelled) | `accountReviewId` or `appealId`, `body`, `attachments[]` | decision not published | Message `add_information` + evidence; event `standing.appeal.information_added` | `STANDING.DECISION_ALREADY_PUBLISHED` | `idempotency_key` | E-41, E-42 |
| `standing.RecordPractitionerResponse` | practitioner | `accountReviewId`, `inReplyToId`, `body`, `attachments[]` | own; open request | Message `information_response`; info-kind review → `responded`; event `standing.account_review.responded` | `STANDING.THREAD_CLOSED` | `idempotency_key` | E-41 |
| `standing.WithdrawAppeal` | practitioner | `appealId` | own `practitioner_request`; not decided | `withdrawn`; `StopClock`; default review if window passed; event `standing.appeal.withdrawn` | `STANDING.DEFAULT_REVIEW_NOT_WITHDRAWABLE` | — | E-42 |
| `standing.RequestPractitionerInformation` | assigned `appeals_reviewer`; origin team on `information_request` reviews | `thread{type,id}`, `addressedTo`, `body`, `dueAt` | actor eligible on the case; thread open | Message `information_request`; event `standing.account_review.information_requested` (practitioner only) | `STANDING.THREAD_CLOSED`, `.REVIEWER_EXCLUDED` | `idempotency_key` | A-25, A-04, E-41 |
| `standing.OpenDefaultReview` | system (`standing.open_default_reviews`) | `accountReviewId` | §3.1 | Appeal `default_review`; clock; event `standing.appeal.submitted` | — | `(account_review_id, review_level)` unique | — |
| `standing.AssignAppealReviewer` | `appeals_reviewer` (`take_next`); `appeals_lead` (`assign`) | `mode`, `appealId`, `reviewerUserId` | §3.3 | `assigned`; audit; event `standing.appeal.assigned` | `STANDING.NO_ELIGIBLE_APPEAL`, `.REVIEWER_EXCLUDED`, `.FIELD_QUALIFICATION_REQUIRED`, `.REVIEWER_AT_CAPACITY`, `.AUTOMATED_ACTOR_NOT_ALLOWED` | `(appeal_id, lock_version)` | A-24 |
| `standing.ReassignAppealReviewer` | `appeals_lead`; system on `iam.staff_access.revoked`/`expired` or new exclusion | `appealId`, `reason` | `assigned` | Unassign; next eligible or `escalated`; audit | — | `lock_version` | A-24 |
| `standing.EscalateAppeal` | system | `appealId`, `reason` | §3.3 | `escalated`; event `standing.appeal.escalated` | — | `(appeal_id, reason)` | A-24, A-01 |
| `standing.ExtendAppealDeadline` | assigned reviewer (request) | `appealId`, `businessDays`, `reason` | ≤ `C4.appeal_extension_max_business_days`; no pending request | Message `extension_request`; event `standing.appeal.extension_requested` | `STANDING.EXTENSION_TOO_LONG`, `.EXTENSION_PENDING` | `idempotency_key` | A-25 |
| `standing.AgreeAppealExtension` | practitioner | `appealId`, `requestMessageId`, `agree` | own; pending request | Message `extension_agreement` / `extension_refusal`; on agree: kernel `platform.ExtendClock(clock_id, new_due_at, reason = practitioner_agreed_extension, dr_id)` with DR `CLOCK/extend` (`35` R-113), `extended_until`; event `standing.appeal.deadline_extended` | `STANDING.NO_PENDING_EXTENSION` | `requestMessageId` | E-41, E-42 |
| `standing.SaveAppealDecisionDraft` | assigned reviewer | `appealId`, `outcome`, `grounds`, `reasoning`, `findings[]`, `nextSteps`, `extraRemedies[]`, `lockVersion` | reviewer still eligible | Draft upsert | `conflict` | `lock_version` | A-25 |
| `standing.PublishAppealDecision` | assigned reviewer (`appeals:decide`) | `appealId`, `lockVersion`, `snapshot`, `breachExplanation`, `narrowedScope` | §3.3, §4.5 | §4.5: decision, DR `REVIEW/decide_appeal`, restriction changes (kernel), account review `decided`, remedies, `StopClock`, `ExplainBreach` when breached, status; events `standing.appeal.decided`, `standing.account_review.decided` | `STANDING.DECISION_INCOMPLETE`, `.BANNED_WORDS`, `.REMEDY_SET_INCONSISTENT`, `.ACTOR_EXCLUDED_BY_CONFLICT`, `.BREACH_EXPLANATION_REQUIRED`, `conflict` | `idempotency_key` | A-25 |
| `standing.WithdrawAccountReview` | origin-team lead with `account_reviews:decide` (e.g. `ts_lead`); system subscriber on `ops.case.closed` (outcome cleared, `authorisedByDrId` = 25's DR) | `accountReviewId`, `reasonCode`, `reasoning` | not `decided`; favourable to the practitioner | §3.1 | `STANDING.NOT_ORIGIN_TEAM`, `.ALREADY_DECIDED` | `command_execution_id` | A-22 (via 25) |
| `standing.CloseInformationRequest` | origin team (`verification_officer`, `ts_investigator`) | `accountReviewId`, `reasoning` | `kind = information_request` | DR `REVIEW/close_information_request`; event `standing.account_review.decided` (`information_confirmed`) | — | `command_execution_id` | A-04, A-22 |
| `standing.RetryRemedy` | `appeals_lead` | `remedyId` | `failed` | `ordered`; event `standing.remedy.retry_requested` | — | `lock_version` | A-24 |
| `standing.MarkRemedyNotApplicable` | `appeals_lead` | `remedyId`, `reasoning` | target already remedied | DR `REVIEW/remedy_not_applicable` | — | `lock_version` | A-24 |
| `standing.RecordOutcomeFeedback` | practitioner | `appealDecisionId`, `clarityScore`, `comment` | own; published | `outcome_feedback` row | `STANDING.FEEDBACK_EXISTS` | unique per decision | E-43 |
| `standing.ComputeConflictExclusions` | internal (assignment, publish, opening); system. Stays an 18 command, not kernel; other modules read results through `GetConflictExclusions` (`35` R-085) | `caseType`, `caseId` | sync queries available (`iam.GetReportingLine`, `iam.ListDeclaredConflicts`, `quality.ListRefereeRelationships`, `quality.ListOpenChallenges`, `app.is_advocate_for`), else **fail closed** (no assignment) | New exclusion rows | `dependency` | natural key unique | A-24, A-25 |
| `standing.RecomputeStandingStatus` | internal; subscribers; rebuild job | `practitionerId` | — | Projection; event `standing.status.changed` when changed | — | `source_event_id` | — |
| `standing.SealChainDay`, `standing.AnchorChainDay`, `standing.UpgradeOtsReceipt`, `standing.VerifyChain` | system | `chainDay` | §3.6; `SealChainDay` takes the DR insert's advisory lock before reading the last row (`35` R-115b) | §4.7 | `dependency` (providers) | `chain_day` | — |
| `standing.DraftReasonCodeVersion`, `standing.PublishReasonCodeVersion` | `ts_lead` (draft, publish), `legal_approver` (second approver) | codes, change summary | §3.7 | DR `REASON-CODES/publish` (two-person); event `standing.reason_codes.published` | `STANDING.LINT_FAILED`, `.SECOND_APPROVER_REQUIRED` | `version_no` | Governance list beside A-30 |
| `standing.ExportDecisionTrail` | `legal_approver`, `external_auditor`, assigned `appeals_reviewer` (own case), `appeals_lead` | scope (`subject`, `case`, `day range`), `purpose` | permission; purpose from list | Job renders signed PDF + JSON (§4.7 step 4); audit `export` event; client-relevant exports mirrored to L-19 | — | `idempotency_key` | audit drawer (Ops §0.3) |

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `GetStandingCentre` | practitioner | Status hero (status, specific sentence, most urgent item), open items (account reviews first, then appeals, ending notices from `staffing.GetEndingNotice`, challenges from `quality.ListOpenChallenges`, pay queries from `pay.ListPayDisputes`), pay status card (`pay.GetPayOverview`), rights card (commitment parameters + copy gates via `ops.GetCommitmentStatus`), advocate card (`support.GetContactOptions`), history page (`standing_events`), network figures (`ledger.GetLedgerFigure` LG-NOTICE, LG-APPEALS) | owner only; applicant variant reads `vetting.GetApplicationStatus` | E-39, E-15 (tile subset) |
| `GetAccountReview` | practitioner; staff scoped | Header, Standing timeline nodes with dates, restricted / not restricted, reasons with visible citations and redaction notices, pay card, respond options, thread (`practitioner_visible` messages), right rail roles (D-40) | owner sees visible citations only; staff with `account_reviews:read` and not excluded see all | E-41 |
| `GetAppealDraft` | practitioner | Draft content and step, reasons to answer, limits (parameters), who reads it (role, decision due date as it would be if sent now) | owner | E-42 |
| `GetReviewableDecision` | practitioner | For non-account-review subjects: the original DR's practitioner-visible snapshot and reason label, review route, whether an appeal is open | owner; DR must be `subject_practitioner_id` = caller | E-42 entry from E-40, E-14, E-32, E-38 |
| `GetAppealOutcome` | practitioner | Outcome hero, timeline completed, per-reason findings with reasoning verbatim, "what changes now" (restrictions, Record, level), pay (`pay.GetPayOverview` released/paid lines), what you can still do, feedback state; both decisions when level 2 revised level 1 | owner; published decisions only | E-43 |
| `GetAppealsQueue` | `appeals_reviewer`, `appeals_lead` | Header figures (`ledger.GetLedgerFigure` decided within N bd, last 90 days), open and at-risk counts, rows (ID, original decision type, field, submitted, clock state, held amount, assigned, eligibility text) | grant scope (client, field); excluded rows masked to existence + exclusion rule | A-24, A-01 |
| `GetAppealCase` | assigned reviewer; `appeals_lead` | Original DR with snapshot and **all** evidence including hidden items with redaction reasons; practitioner statement and attachments; thread (internal and visible); conflict panel; decision draft; remedy auto-list; E-43 preview inputs | assigned or lead; never an excluded user | A-25 |
| `GetDecisionRecord` | staff (`decision_records:read`, client/field scope); practitioner (own, through `practitioner_decision_records_v`); lab member (`audit:read`, tenant DRs with no practitioner subject) | DR card: ref, action, reason label, actor (role, level; name per D-40), second approver, commitments, evidence list, review route, reversal links | per audience; practitioner view hides internal facts, actor name for T&S actions, hidden citations | every ops decision page; E-40, E-41, E-43; L-05, L-10 |
| `GetDecisionTrail` | staff; auditor | DRs for an object in time order, merged with `platform.GetAuditTrail` rows (views, reveals, exports, messages) | staff scope | audit drawer (Ops §0.3) |
| `GetStandingStatus` | practitioner (own); 10 (`GetActorContext` for the limited shell); 14, 15, 16 (sync); staff | `status`, `access_mode`, `active_scopes`, counts | owner, staff, `app_system` | E-15, every app page banner, limited-access shell |
| `GetActiveRestrictions(practitioner_id)` | 15 `ReserveNextBrief` (in its transaction, both directions, `35` R-096), 14 `ComputeMatches`/`SendOffers`, 16 Referee assignment (sync, read-only) | Active restrictions with scope, engagement, field, `in_flight_policy` | `app_system` and writer roles of 14, 15, 16 via `security definer` function; indexed (`ix_restrictions__practitioner_id__status`) | — |
| `ListReasonCodes` | every module's ops forms | Codes of the published version with labels, evidence requirements, allowed scopes | staff | A-02, A-03, A-10, A-14, A-19, A-22, A-25 |
| `GetEvidenceItem` | practitioner (visible citations on own cases), staff scoped | Metadata + short-lived signed URL (`platform.IssueSignedUrl`) | citation visibility; PII reveal logged | E-41, E-42, E-43, A-22, A-25 |
| `VerifyChainDay` | `security_admin`, `legal_approver`, `external_auditor`, `appeals_lead` (read-only), `system` (`35` R-115c) | Day row, anchors, latest verification, receipt URLs | staff/auditor | A-26 (audit readiness), audit exports |
| `GetConflictRules()` | 16 (`AssignSecondReferee`), 24 (Advocate assignment), any module with its own exclusion list | The pure exclusion rules (rule names, sources, look-back windows) | system; no case data (`35` R-085) | — |
| `GetConflictExclusions(caseType, caseId)` | 16, 17 (case-scoped pay reads), 24 (Advocate assignment, fails closed) | The effective exclusion set for a case (user ids and rules) | system (`35` R-085, R-070) | A-24 |
| `ListRecentDecisions` | 25 (`ops.GetOpsHome` for A-01, A-27 evidence) | Recent DRs by action, producer module and commitment, with counts; no texts | staff; replaces subscribing to `standing.decision.recorded` (`35` R-109, R-035) | A-01, A-27 |
| `GetEvidenceVisibility` | 25 (A-22) | For a case: each cited evidence item's practitioner visibility and redaction reason | staff scoped, not excluded (`35` R-109) | A-22 |
| `ExportPractitionerData(practitioner_id)` | 10 (exporter registry, E-49) | `34` §9.4 parts: own DRs through `practitioner_decision_records_v`, account reviews, reasons, visible citations, restrictions, appeals, messages (practitioner-visible), decisions, remedies, Standing events | read-only; system (`35` R-125) | E-49 |

### 5.3 Events published

All events carry `subject_practitioner_id` where a practitioner is affected and `decision_record_id` where a DR was written; payloads hold IDs and facts only (`pii = pseudonymous`). The Consumers column is informational: each consumer's §5.4 (in code its `subscribers.ts`) is normative and this column is regenerated from the subscriber registries (`35` R-032). "22" means a notification type in 22's catalogue lists the event in `trigger_events` or `resolve_on_events` (R-034); 20 never subscribes (R-033); A-01 and A-27 read 18's queries, so 25 is listed only where it runs `SyncCaseStage` (R-035, R-048).

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `standing.decision.recorded` | 1 | Any DR inserted | `dr_id`, `ref`, `action`, `reason_code`, `producer_module`, `subject{type,id}`, `case{type,id}`, `commitments[]`, `review_route_type` | (20) reporting view `rv_decision_counts` (R-033); audit/analytics only, no subscriber; 25 struck: A-27 evidence and A-01 read `standing.ListRecentDecisions` (`35` R-035, R-109) |
| `standing.account_review.opened` | 1 | `OpenAccountReview` | `account_review_id`, `ref`, `kind`, `category`, `origin{module,ref}`, `respond_by_at`, `decision_promised_on`, `linked_hold_ids[]`, `restriction_ids[]`, `pauses_new_record_sharing` | 22 (S-28.1 / S-28.2), 17 (re-links `linked_hold_ids`, else hold proposal, `35` R-095), 19 (pause public sharing), 25 (`SyncCaseStage` `notice_sent`, R-048), 24 (Advocate is told a case exists, no content) |
| `standing.account_review.information_requested` | 1 | Information request to the practitioner | `account_review_id` or `appeal_id`, `message_id`, `due_at` | 22 (S-28.2; producer row confirmed by `35` R-066) |
| `standing.account_review.responded` | 1 | Practitioner responded to an information request | `account_review_id`, `message_id` | origin module (11, 25) |
| `standing.account_review.decided` | 1 | Decided, withdrawn or closed | `account_review_id`, `outcome`, `appeal_id` (null when no appeal decided it — a withdrawal or an information close), `dr_id`, `revises_dr_id` (null unless this decision revises an earlier one), `release_hold_ids[]` (only on a withdrawal, which lifts the review's linked holds) | 25 (`SyncCaseStage`, R-048), 19 (resume sharing), 17 (holds without remedies), 22 (S-28.5 when restored) |
| `standing.restriction.imposed` | 1 | `ImposeRestriction` | `restriction_id`, `account_review_id`, `scope`, `engagement_id`, `field_id`, `kind`, `effective_from`, `review_on`, `supersedes_id` | 14 (matching exclusion), 15 (UI projection and banner; reservation reads `GetActiveRestrictions`, R-096), 16 (Referee assignment for `referee`), 19 (handler exists, R-032), 22 (type `standing.restriction_imposed`, rights-locked C4, p1, dedupe with S-28.1 on `account_review:<id>`, `35` R-042), 25 (`SyncCaseStage` when the subject links to a `ts_case`, R-048) |
| `standing.restriction.lifted` | 1 | `LiftRestriction` or superseded | `restriction_id`, `reason` (`decision`, `withdrawn`, `moot`, `superseded`, `protective_cleared`), `superseded_by_id` | 14, 15, 16, 25, 19, 22 (handlers exist, R-032) |
| `standing.appeal.submitted` | 1 | Practitioner request, default review, further review | `appeal_id`, `ref`, `subject{type,id}`, `origin`, `review_level`, `decision_due_at`, `original_dr_id` | 22 (S-28.3), 25 (case stage `under_review`), 17 (second-level pay query moves to A-24 pool) |
| `standing.appeal.assigned` | 1 | Reviewer assigned | `appeal_id`, `reviewer_kind` (`internal`, `external`) | audit/analytics only (A-24 counts, external reviewer usage metric) |
| `standing.appeal.escalated` | 1 | No eligible reviewer / unassigned too long | `appeal_id`, `reason` | 22 (`staff.appeal_escalated`, integration round 2), 25 (`SyncCaseStage` only when the subject links to a `ts_case`, R-048; A-01 reads queries, R-035) |
| `standing.appeal.withdrawn` | 1 | Withdrawn | `appeal_id`, `by` | 22 (resolves `standing.appeal_extension_requested`), 25 (`SyncCaseStage` only when the subject links to a `ts_case`, R-048) |
| `standing.appeal.information_added` | 1 | Practitioner added information | `appeal_id` or `account_review_id`, `message_id` | 22 (`staff.appeal_information_added` to the assigned reviewer) |
| `standing.appeal.extension_requested` | 1 | Reviewer asks for more time | `appeal_id`, `message_id`, `business_days` | 22 (type `standing.appeal_extension_requested`, action needed, p1, resolved by `standing.appeal.deadline_extended`, `35` R-045) |
| `standing.appeal.deadline_extended` | 1 | Practitioner agreed | `appeal_id`, `new_due_at` | 22 (resolves the extension request, R-045) |
| `standing.appeal.decided` | 1 | `PublishAppealDecision` | `appeal_id`, `subject{type,id}`, `outcome`, `grounds`, `dr_id`, `original_dr_id`, `fraud_finding_dr_id` (null unless the decision carries a fraud finding), `remedies[{remedy_id, direction, effect_type, target{type,id}, amount, params}]` | 17 (release, SLA-RELEASE, late credit), 19 (`ApplyLevelChangeFromAppeal`, `RestoreRecordEntry`), 16 (restore review record), 12 (reconsider application), 14 (restore engagement access), 22 (S-28.4), 25 (feedback to original team; process-ground overturn flag in A-01) |
| `standing.status.changed` | 1 | Projection status or access mode changed | `practitioner_id`, `from`, `to`, `access_mode` | 10 (limited-access shell), 22 (S-28.5); 14 struck (no handler; E-15 reads `GetStandingStatus`, R-032) |
| `standing.account_review.response_due_soon` | 1 | Reminder job | `account_review_id`, `respond_by_at` | 22 (type `standing.response_due_soon`, p1, C4, `35` R-045) |
| `standing.remedy.retry_requested` | 1 | `RetryRemedy` | `remedy_id`, `effect_type`, `target` | target module; 19 (handler exists, R-032) |
| `standing.chain.anchored` | 1 | Day confirmed | `chain_day`, `day_root_sha256`, `providers[]` | audit/analytics; 20 reads chain status through `VerifyChainDay` and views, never subscribes (R-033) |
| `standing.chain.verification_failed` | 1 | Non-`ok` verification | `chain_day`, `result`, `first_bad_dr_id` (null when the failure names no single row) | 26 (`OpenIntegrityIncident`: S-12 incident, kind `integrity`, P1, `35` R-050), 22 (`staff.chain_verification_failed`); 25 struck (A-27 C6 health reads queries, R-050, R-035) |
| `standing.reason_codes.published` | 1 | New taxonomy version | `version_no` | — (22 struck in integration round 2: A-30 lint reads `ListReasonCodes` when a template version is submitted; 25 struck: A-22 pickers read `ListReasonCodes`, R-032) |

Events not in `03_domain_model.md` §3.9 (additions to its catalogue): `standing.account_review.information_requested`, `standing.account_review.responded`, `standing.account_review.response_due_soon`, `standing.appeal.escalated`, `standing.appeal.withdrawn`, `standing.appeal.information_added`, `standing.appeal.extension_requested`, `standing.appeal.deadline_extended`, `standing.remedy.retry_requested`, `standing.chain.verification_failed`, `standing.reason_codes.published`.

### 5.4 Events consumed

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `staffing.placement.ending_notice_issued` | 14 | `onEndingNoticeIssued` | Standing event; `active_notice_count`, `next_notice_end_on`; status `notice` | Outbox retry; dead → alert; nightly rebuild repairs |
| `staffing.placement.ending_notice_amended` | 14 | `onEndingNoticeAmended` | Standing event; update end date | same |
| `staffing.placement.ended` | 14 | `onPlacementEnded` | Standing event `engagement_ended`; decrement notice; lift active `engagement`-scope restrictions on that engagement (`RESTRICT/lift_moot`, system, favourable) | same |
| `quality.challenge.decided` | 16 | `onChallengeDecided` | Standing event (E-39 history) | same |
| `pay.dispute.decided` | 17 | `onPayDisputeDecided` | Standing event; the dispute becomes appealable at second level when its DR route says so | same |
| `pay.hold.created`, `pay.hold.released` | 17 | `onHoldChanged` | Standing events `pay_held` / `pay_released`; refresh `appeals.held_amount_minor`; mark `release_pay` remedies fulfilled | same |
| `pay.late_compensation.issued` | 17 | `onLateCompensation` | Fulfil `compensate_late_release` remedies | same |
| `vetting.application.decided` | 12 | `onApplicationDecided` | Standing event; declines reviewable (route from the DR); fulfil `reconsider_application` remedies | same |
| `record.promotion.decided`, `record.level.changed` | 19 | `onLevelEvent` | Standing events; declines reviewable (`level_change`); fulfil level remedies | same |
| `record.entry.superseded` | 19 | `onRecordEntrySuperseded` | Fulfil `restore_record_entry` remedies | same |
| `ops.case.fraud_finding_recorded` | 25 | `onFraudFinding` | Attach fraud-finding DR ID to the open account review's case context (A-25 shows it; outcome facts carry it) | same |
| `ops.case.closed` | 25 | `onCaseClosed` | If outcome is cleared and the account review is not decided: `WithdrawAccountReview` (system, `authorised_by_dr_id` = 25's closing DR) | same |
| `comms.message.sent` | 22 | `verifyNoticeSnapshot` | Compare `comms.GetMessageSnapshot` body hash with the DR `snapshot_sha256` | Mismatch → P2 alert; never re-sent automatically |
| `platform.sla_clock.at_risk`, `platform.sla_clock.breached` | 26 | `onAppealClock` | For `SLA-APPEAL`: refresh `decision_due_at`; Standing event `sla_missed` on breach; A-24 at-risk count | same |
| `iam.staff_access.revoked`, `iam.staff_access.expired` | 10 | `onStaffAccessEnded` | `ReassignAppealReviewer` for that reviewer's open appeals | same |
| `iam.account_deletion.completed` | 10 | `onAccountDeleted` | Registered eraser: calls `platform.IsUnderLegalHold` for the practitioner scope (held rows deferred with a `held` receipt); delete drafts; schedule erasure of `decision_record_texts` per D-08 (the retention executor deletes when the legal-defence period ends); DRs, citations and events stay (pseudonymous); `platform.RecordDeletionReceipt(kind = 'account_deletion', closure_id, …)` (`35` R-122, R-123) | same |

This table is normative for 18's subscriptions (`35` R-032). Producers that listed 18 for `pay.hold.forfeited`, `platform.file.scanned`, `quality.challenge.submitted`, `staffing.placement.ending_notice_withdrawn` or `support.advocate.assigned` strike 18 (no handler; none resolved in `35` §3.2). Handlers 18 runs that producers did not list (`comms.message.sent`, `iam.account_deletion.completed`, `iam.staff_access.expired` / `.revoked`, `ops.case.closed`, `pay.late_compensation.issued`, `platform.sla_clock.at_risk`) are added to the producers' columns.

## 6. Permissions and RLS policies

### 6.1 Role × action matrix

Permissions introduced: `decision_records:read`, `decision_records:export`, `evidence:read`, `evidence:reveal_pii`, `account_reviews:read`, `account_reviews:decide`, `restrictions:decide`, `appeals:read`, `appeals:decide`, `appeals:assign`, `reason_codes:configure`, `chain:read`. Cells: `✓` allowed, `own` own rows only, `scoped` within grant scope and not excluded, `2p` second approver required, `—` not allowed. "Lab" is a lab member with `audit:read`.

| Action | practitioner | practitioner_advocate | support_agent | ts_investigator | ts_lead | appeals_reviewer | appeals_lead | legal_approver | external_auditor | lab | system |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `RecordDecision` (kernel) | own actions (sign, accept) | — | — | via module commands | via module commands | via `PublishAppealDecision` | via lead commands | via module commands | — | via lab commands (tenant) | with `authorised_by_dr_id` or favourable only |
| `AttachEvidence` | own (appeal files) | own-on-behalf (labelled) | — | scoped | scoped | — | — | scoped | — | — | ✓ (snapshots) |
| `OpenAccountReview` / `ImposeRestriction` (kernel, via 25) | — | — | — | proposes | 2p approves | — | — | 2p (fraud) | — | — | protective lock only |
| `LiftRestriction` (kernel) | — | — | — | — | scoped | via decision | — | — | — | — | moot / authorised |
| `WithdrawAccountReview` | — | — | — | — | scoped | — | — | — | — | — | on `ops.case.closed` |
| `SaveAppealDraft`, `SubmitAppeal`, `SubmitFurtherReview`, `AcceptFinding`, `WithdrawAppeal` | own | — | — | — | — | — | — | — | — | — | — |
| `AddAppealInformation`, `RecordPractitionerResponse`, `AgreeAppealExtension` | own | own-on-behalf (`AddAppealInformation` only) | — | — | — | — | — | — | — | — | — |
| `RequestPractitionerInformation` | — | — | — | scoped (info reviews) | scoped | scoped (assigned) | — | — | — | — | — |
| `AssignAppealReviewer` | — | — | — | — | — | scoped (take next) | ✓ (assign) | — | — | — | — |
| `ReassignAppealReviewer`, `RetryRemedy`, `MarkRemedyNotApplicable` | — | — | — | — | — | — | ✓ | — | — | — | reassign on access end |
| `ExtendAppealDeadline`, `SaveAppealDecisionDraft`, `PublishAppealDecision` | — | — | — | — | — | scoped (assigned) | scoped (when assigned) | — | — | — | — |
| `PublishReasonCodeVersion` | — | — | — | — | ✓ | — | — | 2p | — | — | — |
| `ExportDecisionTrail` | — | — | — | — | — | scoped (own case) | ✓ | ✓ | scoped (sample) | — | — |
| `GetStandingCentre`, `GetAccountReview`, `GetAppealOutcome` | own | scoped (assigned practitioners, read) | status only | scoped | scoped | scoped | scoped | scoped | — | — | ✓ |
| `GetAppealsQueue`, `GetAppealCase` | — | — | — | — | — | scoped | ✓ | — | — | — | — |
| `GetDecisionRecord`, `GetDecisionTrail` | own (masked) | — | — | scoped | scoped | scoped | scoped | scoped | scoped (sample) | tenant, no practitioner subject | ✓ |
| `VerifyChainDay` | — | — | — | — | — | — | ✓ | ✓ | ✓ | — | ✓ |

### 6.2 RLS policies

Every table: RLS enabled and forced. Append-only tables (`decision_records`, `decision_record_texts`, `evidence_items`, `evidence_citations`, `decision_chain_anchors`, `decision_chain_verifications`, `conflict_exclusions`, `account_review_reasons`, `appeal_reason_responses`, `appeal_attachments`, `appeal_messages`, `outcome_feedback`, `standing_events`) have `INSERT` policies only, the `platform.forbid_mutation()` trigger and a statement-level `BEFORE TRUNCATE` guard (`35` R-115d). Helpers used below live in schema `app`, owned and migrated by 26 like every RLS helper (`stable`, `security definer`, `set search_path = ''`, reading 18's tables; `35` R-086): `app.is_excluded_from_case(case_type, case_id)` = `exists (select 1 from standing.conflict_exclusions where case_type = $1 and case_id = $2 and excluded_user_id = (select app.uid()))`; `app.cited_object_owner`, `app.standing_thread_owner` and `app.appeal_owner` (owner lookups); `app.is_advocate_for(practitioner_id)` (replaces `support.is_advocate_for`); and `app.is_assigned_to_case(subject_type, subject_id)` (replaces `standing.is_assigned_to_subject`; used by 17's case-scoped pay reads).

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| decision_records | `decision_records__select__staff` | select | authenticated | `(select app.actor_kind()) = 'staff' and (select app.staff_can('decision_records:read', lab_org_id)) and not (select app.is_excluded_from_case(case_type, case_id))` |
| decision_records | `decision_records__select__lab` | select | authenticated | `lab_org_id is not null and subject_practitioner_id is null and (select app.has_lab_permission(lab_org_id, 'audit:read'))` |
| decision_records | `decision_records__select__system` | select | app_system | `true` |
| decision_records | `decision_records__insert__writer` | insert | writer_standing | `with check (true)` (only reached through the kernel function; other writers have `EXECUTE` on it, not `INSERT`) |
| practitioner_decision_records_v (view, `security_barrier`) | — | select | authenticated | `subject_practitioner_id = (select app.practitioner_id())`; projects ref, action label, reason label, recorded_at, actor role (name only when D-40 allows), snapshot hash, review route, reversal links |
| decision_record_texts | `decision_record_texts__select__staff` | select | authenticated | `(select app.staff_can('decision_records:read'))` |
| decision_record_texts | `decision_record_texts__insert__writer` | insert | writer_standing | `true` |
| decision_record_texts | `decision_record_texts__delete__retention` | delete | app_retention | `true` (with deletion receipt) |
| evidence_items | `evidence_items__select__staff` | select | authenticated | `(select app.staff_can('evidence:read', lab_org_id))` |
| evidence_items | `evidence_items__select__owner_visible` | select | authenticated | `subject_practitioner_id = (select app.practitioner_id()) and exists (select 1 from standing.evidence_citations c where c.evidence_item_id = id and c.is_practitioner_visible)` |
| evidence_citations | `evidence_citations__select__owner_visible` | select | authenticated | `is_practitioner_visible and app.cited_object_owner(cited_by_type, cited_by_id) = (select app.practitioner_id())` |
| account_reviews | `account_reviews__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| account_reviews | `account_reviews__select__staff` | select | authenticated | `(select app.staff_can('account_reviews:read')) and not (select app.is_excluded_from_case('account_review', id))` |
| account_reviews | `account_reviews__select__advocate` | select | authenticated | `(select app.staff_can('account_reviews:read')) and (select app.is_advocate_for(practitioner_id))` (read only, never decide) |
| account_reviews | `account_reviews__insert__writer`, `account_reviews__update__writer` | insert, update | writer_standing | `true` |
| account_review_reasons | `account_review_reasons__select__owner` / `__staff` | select | authenticated | via parent: `exists (select 1 from standing.account_reviews r where r.id = account_review_id and (r.practitioner_id = (select app.practitioner_id()) or ((select app.staff_can('account_reviews:read')) and not app.is_excluded_from_case('account_review', r.id))))` |
| restrictions | `restrictions__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| restrictions | `restrictions__select__staff` | select | authenticated | `(select app.staff_can('account_reviews:read'))` (existence of restrictions is not conflict-masked: A-21 "Nothing restricted is invisible here") |
| restrictions | `restrictions__select__system` | select | app_system | `true` |
| appeals | `appeals__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| appeals | `appeals__select__staff` | select | authenticated | `(select app.staff_can('appeals:read')) and not (select app.is_excluded_from_case('appeal', id)) and not (select app.is_excluded_from_case('account_review', account_review_id))` |
| appeals | `appeals__insert__writer`, `appeals__update__writer` | insert, update | writer_standing | `true` |
| appeal_messages | `appeal_messages__select__owner` | select | authenticated | `visibility = 'practitioner_visible' and app.standing_thread_owner(thread_type, coalesce(appeal_id, account_review_id)) = (select app.practitioner_id())` |
| appeal_messages | `appeal_messages__select__staff` | select | authenticated | `(select app.staff_can('appeals:read')) and not app.is_excluded_from_case(thread_type, coalesce(appeal_id, account_review_id))` |
| appeal_drafts | `appeal_drafts__all__owner` | select, insert, update, delete | authenticated | `practitioner_id = (select app.practitioner_id())` (self-service ephemeral; `delete` also `app_retention`) |
| appeal_decisions, appeal_decision_findings | `appeal_decisions__select__owner` | select | authenticated | `status = 'published' and app.appeal_owner(appeal_id) = (select app.practitioner_id())` |
| appeal_decisions, appeal_decision_findings | `appeal_decisions__select__staff` | select | authenticated | `(select app.staff_can('appeals:read')) and not app.is_excluded_from_case('appeal', appeal_id)` |
| remedies | `remedies__select__owner`, `__staff`, `__system` | select | authenticated, app_system | owner via appeal; staff `appeals:read`; system `true` |
| conflict_exclusions | `conflict_exclusions__select__staff` | select | authenticated | `(select app.staff_can('appeals:read')) or excluded_user_id = (select app.uid())` |
| outcome_feedback | `outcome_feedback__insert__owner` | insert | authenticated | `with check (practitioner_id = (select app.practitioner_id()))` (self-service) |
| standing_events | `standing_events__select__owner` / `__staff` / `__system` | select | authenticated, app_system | owner `practitioner_id = app.practitioner_id()`; staff `account_reviews:read`; system `true` |
| standing_statuses | `standing_statuses__select__owner` / `__staff` / `__system` | select | authenticated, app_system | as above; `update`/`insert` writer_standing; truncatable by rebuild job |
| reason_code_versions, reason_codes, decision_action_types | `<table>__select__staff`, `<table>__select__system` | select | authenticated, app_system | `(select app.actor_kind()) = 'staff'`; system `true` |
| decision_chain_days, decision_chain_anchors, decision_chain_verifications | `<table>__select__auditor` | select | authenticated | `(select app.staff_can('chain:read'))` |

Storage policy (bucket `evidence`): read only through signed URLs issued by `GetEvidenceItem` after the row policies above pass; no direct `select` on `storage.objects` for `authenticated`.

## 7. Background jobs and schedules

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `standing.seal_chain_day` | `15 0 * * *` | `chain_day` | `SealChainDay` for yesterday (and any unsealed earlier day, in order) | Retry every 5 min; alert if a day is unsealed at 01:00; covered by heartbeat H3 (`platform.check_critical_schedules`, `35` R-138) |
| `standing.anchor_chain_day` | after seal (Workflow `standing-anchor`) | `chain_day + provider + attempt_no` | Requests FreeTSA token and OTS receipt; stores receipts; sleeps 6 h and upgrades OTS until attested (`UpgradeOtsReceipt`) | Exponential retry up to `standing.anchor_max_attempts`; alert at 24 h without any anchor (`01` §3.2); covered by H3 (R-138) |
| `standing.verify_chain` | `30 2 * * *` (daily: yesterday + `standing.chain_verify_sample_days` random days); `30 3 * * 0` (full) | `chain_day + run_kind + date` | Recompute row hashes and day roots; verify receipts | Any non-`ok`: P1 alert (Sentry + Better Stack), event `standing.chain.verification_failed` (26 opens the integrity incident, R-050); job covered by heartbeat H3 (`35` R-138) |
| `standing.open_default_reviews` | `*/15 * * * *` | `account_review_id + level` | `OpenDefaultReview` for reviews past `respond_by_at` with no appeal | Retry; alert if any review is > 1 h past its window without a review |
| `standing.remind_response_window` | `0 * * * *` | `account_review_id + reminder_no` | Emits `standing.account_review.response_due_soon` `standing.response_reminder_days_before` days before `respond_by_at` for reviews still `open` with no appeal; 22 sends the reminder by the practitioner's chosen channel | Retry |
| `standing.escalate_unassigned_appeals` | `*/15 * * * *` | `appeal_id + reason` | `EscalateAppeal` when zero eligible reviewers or unassigned > `standing.appeal_unassigned_escalation_hours` | Alert to appeals lead |
| `standing.capture_system_record_evidence` | on `standing.appeal.submitted` with pointers | `appeal_attachment_id` | Reads the pointed record through its owner's query (`work.GetWorkLog`, `quality.GetReviewDetail`, `pay.GetStatement`), renders a JSON snapshot file, `AttachEvidence` (`system_snapshot`), appends the captured row | Retry; on permanent failure posts a `system_notice` so the reviewer reads the record directly |
| `standing.watch_remedies` | `0 * * * *` | `remedy_id + hour` | Marks remedies fulfilled from consumer receipts; `failed` when past `due_on` | Alert appeals lead and owning team; A-01 breach count |
| `standing.restriction_review_due` | `0 7 * * *` | `restriction_id + date` | Active restrictions whose `review_on` ≤ today: alert T&S lead and appeals lead; interim restriction past its review date with no decision is listed on A-01 as a C4 risk. On `SLA-APPEAL` breach, `C4.interim_breach_action = auto_lift_unless_renewed`: the interim restriction is lifted (system `LiftRestriction`, `RESTRICT/lift`, authorised by the parameter's A-27 sign-off) unless a `ts_lead` renewed it once with a DR within one business day of the breach; breaches are recorded and counted either way (`35` R-106) | Alert |
| `standing.rebuild_standing_statuses` | `0 3 * * *` | `date` | Recompute every projection; report drift | Alert on drift > 0 |
| `standing.verify_notice_snapshot` | on `comms.message.sent` for Standing templates | `message_id` | Compare sent body hash with DR snapshot | P2 alert on mismatch |
| `standing.expire_appeal_drafts` | `0 4 * * *` | `date` | Delete drafts past `expires_at` (run as `app_retention`, deletion receipt) | Retry |
| `standing.export_decision_trail` | on `ExportDecisionTrail` | `export_id` | Renders signed PDF + JSON bundle to R2 (`02` row 8) with 7-day link | Retry; audit failure |

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| FreeTSA.org (RFC 3161) | out | `TimestampAnchorPort.requestToken(digest)` | SHA-256 day root → TSR token | Down → OTS alone counts as anchored; retry; alert at 24 h | Free; a lab requiring a qualified (eIDAS) timestamp → paid TSP (`02` row 31, ADR-0013) |
| OpenTimestamps calendars | out | `TimestampAnchorPort.submit(digest)`, `.upgrade(receipt)` | Digest → pending/attested `.ots` receipt | Calendar down → try other calendars; FreeTSA alone counts | Free, no key (`02` row 31) |
| Cloudflare Workflows / Cron / Queues | in | job runner via `/api/jobs/:job` | Anchoring workflow with sleeps; cron jobs; event consumers | Missed run → next run catches up (jobs are idempotent per day) | Included in Workers Paid (`02` row 12) |
| Supabase Storage bucket `evidence` | in/out | `platform.RegisterUpload`, `IssueSignedUrl` | Evidence files, receipts | Upload failure → per-file retry (E-42) | 1 GB Free → Pro (`02` row 7) |
| Cloudflare R2 | out | `platform` export store | Decision-trail exports | Retry | 10 GB free (`02` row 8) |
| 22 Communications (Resend underneath) | out (events), sync query | `comms.PreviewTemplate`, `comms.GetMessageSnapshot` | Snapshots; S-28.1–28.6 | Preview unavailable → command refused (`dependency`); send failures handled in 22 | Resend 100/day cap (`02` row 9, R5) |
| 26 Platform clocks | in-transaction | `StartClock`, `PauseClock`, `ResumeClock`, `StopClock`, `ExtendClock` (practitioner-agreed appeal extensions, `35` R-113), `ExplainBreach`, `GetClock` | `SLA-APPEAL` | — (same database) | — |
| 25 Ops, T&S | in (kernel calls), sync query | `ops.GetCommitmentParameter`, `ops.GetCommitmentStatus`, `ops.GetCase` | C4/C5 N values; claimability for rights copy; case participants | Parameter missing → fail closed (`precondition`) | — |
| 10 Identity & Access | sync query | `iam.CheckPermission`, `iam.GetActorContext`, `iam.GetReportingLine`, `iam.ListDeclaredConflicts` (`35` R-085, R-070) | Grants (client and field scope), external reviewer flag, reporting lines | Unavailable → assignment refused | — |
| 16 Quality, 14 Staffing, 24 Support | sync query | `quality.ListRefereeRelationships`, `quality.ListOpenChallenges` (R-085), `staffing.GetStaffing`, `staffing.GetEndingNotice`, `support.GetContactOptions`, helper `app.is_advocate_for` (R-086) | Conflict facts, E-39 open items, Advocate card | Section-level degradation on E-39 ("unavailable since hh:mm") | — |
| 17 Pay | sync query | `pay.GetPayOverview`, `pay.ListDisputesAndHolds`, `pay.ListPayDisputes` | Pay card, holds | E-41 pay card shows last known value with as-of; opening a review with holds refused if unavailable | — |
| 20 Open Ledger | out (views) | reporting views §2.3 | Removals, appeals, outcomes | — | — |
| PDF rendering (E-41, E-43 "Download PDF", exports) | out | `PdfRenderer` port in 26: Cloudflare Browser Rendering from a Workflow step rendering our HTML templates; fallback `pdf-lib` for tabular documents; PDFs signed with `ArtifactSigner` (`35` R-152) | HTML → tagged PDF | Unavailable → "PDF is being prepared" with retry; HTML page is the canonical copy | Browser Rendering included time on Workers Paid **[verify]** (`02` §1) |

The queries formerly marked as missing from `03_domain_model.md` are now on their owners' public surfaces (`35` R-085, R-070; §11 Q-11).

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| E-39 | Standing centre | MVP | Primary | `GetStandingCentre`, `GetStandingStatus` | — |
| E-41 | Account review notice | MVP | Primary | `GetAccountReview`, `GetEvidenceItem` | `AcceptFinding`, `AddAppealInformation`, `RecordPractitionerResponse`, `AgreeAppealExtension` |
| E-42 | Request a review (appeal) | MVP | Primary | `GetAppealDraft`, `GetReviewableDecision`, `GetAccountReview` | `SaveAppealDraft`, `SubmitAppeal`, `SubmitFurtherReview`, `WithdrawAppeal`, `AddAppealInformation` |
| E-43 | Review outcome | MVP | Primary | `GetAppealOutcome`, `GetEvidenceItem` | `RecordOutcomeFeedback`, `SubmitFurtherReview` (entry) |
| A-24 | Appeals queue | MVP | Primary | `GetAppealsQueue` | `AssignAppealReviewer`, `ReassignAppealReviewer`, `RetryRemedy`, `MarkRemedyNotApplicable` |
| A-25 | Appeal decision | MVP | Primary | `GetAppealCase`, `GetDecisionRecord`, `GetDecisionTrail` | `SaveAppealDecisionDraft`, `PublishAppealDecision`, `RequestPractitionerInformation`, `ExtendAppealDeadline`, `ExportDecisionTrail` |
| E-15 | Home | MVP | Contributes (Standing tile) | `GetStandingStatus` | — |
| E-40 | Engagement ending notice | MVP | Contributes (Standing timeline, DR ref, "Ask for a review" route; primary 14) | `GetDecisionRecord`, `GetReviewableDecision` | — (E-42 entry) |
| E-14 | Qualification result | MVP | Contributes ("Ask for a review" on a decline; primary 12) | `GetReviewableDecision` | — |
| E-32 | Pay disputes | MVP | Contributes (second-level route; primary 17) | `GetReviewableDecision` | — |
| E-38 | Levels and progress | v1 | Contributes (declined promotion → review route; primary 19) | `GetReviewableDecision` | — |
| A-22 | Case detail | MVP | Contributes (kernel through 25: evidence locker, review and restriction) | `ListReasonCodes`, `GetDecisionTrail` | via 25: `OpenAccountReview`, `ImposeRestriction`, `AttachEvidence` |
| A-21 | T&S cases | MVP | Contributes ("Restrictions active" tab) | `GetActiveRestrictions` (staff variant) | — |
| A-10, A-14, A-19, A-02, A-03, A-04, A-09, A-16, A-17, A-20, A-26, A-27, A-29 | Ops decision pages | MVP/v1 | Contributes (DR card, audit drawer, reason codes) | `GetDecisionRecord`, `GetDecisionTrail`, `ListReasonCodes` | `RecordDecision` (kernel, via the owning module) |
| A-01 | Ops home | MVP | Contributes (appeal queue counts, breaches, escalations, failed remedies, overdue restriction reviews) | `GetAppealsQueue` (counts) | — |
| Limited-access shell | (D-66 candidate) | MVP | Contributes (state source; shell owned by 10) | `GetStandingStatus` | — |
| S-28 | Standing emails | MVP | Contributes (facts; primary 22) | `GetAccountReview`, `GetAppealOutcome` (same queries as the landing pages, AP8) | — |
| M-07 | Good Standing | MVP | Contributes (worked example uses the same Standing timeline component; figures via 20) | — | — |

## 10. Invariants and edge cases

### 10.1 Invariants

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| STD-1 | No Decision Record is ever updated or deleted; corrections are new DRs with `reverses_dr_id` | DB grants + `forbid_mutation` trigger + no policies | `standing.dr_append_only_all_roles` |
| STD-2 | Every DR row hash equals `sha256(prev ‖ canonical_v1(row))`; every sealed day root chains to the previous day | Insert trigger + `verify_chain` job | `standing.dr_chain_verifies` |
| STD-3 | (X5) No restriction without reason code, ≥ 1 visible citation or redaction reason, an account review as route with `SLA-APPEAL` and two different approvers (protective lock excepted, with 1-bd human review) | `ImposeRestriction` guard + check constraints | `standing.restriction_requires_reason_evidence_route` |
| STD-4 | (X6) No appeal is decided by a `system` actor or by a user in the case's exclusions; exclusions only grow | Domain + RLS + DR actor-kind check | `standing.appeal_decider_not_excluded`, `standing.no_automated_appeal_decision` |
| STD-5 | Every C4/C10 DR has a review route | `RecordDecision` guard + DR check | `standing.c4_action_requires_review_route` |
| STD-6 | An adverse system action has `authorised_by_dr_id` pointing to a human DR | `RecordDecision` guard | `standing.adverse_system_action_authorised` |
| STD-7 | `SLA-APPEAL` is started in the same transaction as every appeal and stopped only by publish or withdrawal; pauses only by practitioner-agreed extension | Command + platform clock definition | `standing.appeal_clock_started_on_submit`, `standing.appeal_clock_pause_requires_agreement` |
| STD-8 | Published reasoning hash on the DR equals the hash of the text E-43 renders | Publish command + query test | `standing.reasoning_published_verbatim` |
| STD-9 | An `account` or `protective` restriction yields `access_mode = limited_shell`; Pay, Standing, Help and data export stay reachable (D-04) | Projection + 10 shell + route test | `standing.restricted_keeps_pay_and_standing_access` |
| STD-10 | Every account review in `open` past `respond_by_at` has a level-1 appeal within one job interval | Job + monitor | `standing.default_review_opened_after_window` |
| STD-11 | No hold linked to an account review survives its decision without either a `release_pay` remedy or a fraud-finding DR (X4) | Publish command remedy-set check | `standing.overturn_orders_pay_release`, `standing.upheld_without_fraud_releases_pay` |
| STD-12 | Excluded reviewers never read case content | RLS + queue masking | `standing.excluded_reviewer_cannot_read_case` |
| STD-13 | Practitioners see only citations marked visible; every hidden citation has a redaction reason the reviewer can see | Check constraint + RLS | `standing.hidden_evidence_has_redaction_reason` |
| STD-14 | One live appeal per subject and level | Partial unique index | `standing.one_live_appeal_per_subject_level` |
| STD-15 | Restriction scope never changes in place; narrowing creates a superseding row | Trigger | `standing.restriction_scope_immutable` |
| STD-16 | `RESTRICT/undisclosed_ai_use` is never supported by detector evidence alone (C16) | Reason-code rule + guard | `standing.ai_use_restriction_requires_non_detector_evidence` |
| STD-17 | Free text in append-only rows is stored only by salted hash; erasure leaves the chain verifiable | Schema + retention test | `standing.erasure_keeps_chain_verifiable` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| Practitioner chooses "Accept the finding" | Acceptance is recorded as a statement; a default review still decides; accepting a finding never forfeits by itself: held pay is released at decision unless a 25 fraud-finding DR covers the lines and the appeal decision upholds it (17 guard `PAY.FORFEIT_APPEAL_PENDING`). E-41 copy: "Held pay is decided with the review; only a fraud finding can stop it being paid" (`35` R-107, R-097) | E-41, C5, D-05, D-26 |
| Practitioner never responds | Default review at `respond_by_at`; decided by the promised date | E-41 "A decision will follow by …" |
| Late request after the window | Accepted with a late reason; merged into the default review if one exists | E-41, E-42 "page never shuts the door" |
| Late request after the decision | Only as a further review with new evidence | E-42, Q-3.8 |
| New evidence added mid-review | Clock does not restart; extension only with the practitioner's agreement | A-24 |
| Nobody eligible (tiny team, everyone excluded) | Escalate to appeals lead to bring an external reviewer (contracted `appeals_reviewer`, `iam.staff_members.is_external = true`, `35` R-087); clock continues; breach is recorded and explained, never silenced; A-27 keeps C4 pre-live until two eligible humans exist | A-24, K4, D-73, OI-1 |
| Reviewer becomes excluded after assignment (new relation or DR) | Reassigned; their draft is kept but labelled not used | Ops §0.5 |
| One person holds T&S and appeals grants | Excluded per case by rule; never decides their own case | `01` §5.1, K4 |
| Practitioner Advocate | Reads assigned practitioners' cases, may add information on their behalf (labelled), never decides (`practitioner_advocate_for_subject` exclusion) | D-49 |
| Engagement-scoped restriction and the engagement ends | Restriction lifted as moot (system, favourable) when `staffing.placement.ended`; review continues if other reasons stand | — |
| T&S closes the case in the practitioner's favour | `ops.case.closed` → `WithdrawAccountReview` (system, authorised by 25's DR); restrictions lifted; holds released by 17; S-28.5 | A-22 |
| Protective lock on account takeover | 25 `ApplyProtectiveLock` → kernel restriction `protective` (system + rule), notify ≤ 1 h, human confirms (supersede to `interim` with full C4 checks) or lifts within `C4.protective_lock_review_business_days` | A-21 exception |
| Client demands a practitioner's removal | Not a restriction: `RESTRICT/*` has no client-request code; it is an ending (14, A-10) unless evidence of a rule breach exists | A-22 edge |
| Harassment case | Reporter identity redacted automatically (`reporter_protection`) | A-22 edge |
| Legal hold / law-enforcement limits | Citation hidden with `legal_restriction`; reviewer sees it and judges whether the redaction is justified | E-41 state, A-25 |
| Fraud with a human finding | Account review names the finding (role, date) and evidence; review route still exists; on upheld or partly upheld, 17 may forfeit only the covered lines, two-person; standard of proof and approver roles are parameters `C5.fraud_standard_of_proof` and `C5.fraud_approver_roles` (Legal above a threshold, `ts_lead` below; D-05 owns the values, `35` R-108) | E-41, C5, D-05 |
| Performance-based ending | 14 opens an account review through the kernel; the ending's reasons and review follow E-41/E-42; overturn orders `restore_engagement_access` and record correction | E-40, D-03 |
| Second-level pay query | After 17 decides the dispute, the practitioner may appeal (`pay_dispute`), decided by the A-24 pool | D-39, E-32 |
| Challenge outcome | Not appealable here unless it caused a restriction or ending (D-50) | D-50 |
| Application decline | Appealable (`application_decision`), human-only, field gate; score-band disputes are challenges in 16 (`03` Q-4) | E-14, C8 |
| Open challenge or pay query only | Shown in E-39 Open items; status stays `good_standing` (or `notice`) | E-39 |
| Applicant without admission | E-39 applicant variant; status `good_standing`; terms apply from acceptance | E-39 |
| Account deletion requested during an open review | 10 blocks closure while pay is owed (X7); after deletion DRs stay pseudonymous, texts erased when D-08 allows | E-51, D-08 |
| DR insert at midnight UTC | Lands on the day of `clock_timestamp()` under the lock; a sealed day refuses and the command retries into the next day | §4.1 |
| Chain verification mismatch | P1 incident; no row is "repaired"; finding recorded; Ledger audit informed | `01` §3.2 |
| Sent email differs from the DR snapshot | Alert; never auto-resent; the in-app page (rendered from the same query) stays canonical | AP8, S-24 |
| Restriction review date reached with no decision | Alert and A-01 C4 risk listing; at `SLA-APPEAL` breach an interim restriction auto-lifts unless a `ts_lead` renews it once with a DR within one business day (`C4.interim_breach_action = auto_lift_unless_renewed`, `35` R-106) | — |
| Restriction applied while briefs are in flight | The restriction's `in_flight_policy` applies (`finish_and_pay` or `return_and_pay`); all time is paid; Help, Contact, Pay, Standing and Data routes stay open (`35` R-110) | D-04, C1 |
| Restriction lifted while the practitioner is reserving | 15 reads `GetActiveRestrictions` in the reservation transaction, so the lift is effective at commit with no relay delay (`35` R-096) | C4 |
| Information request with no restriction (25) | `OpenAccountReview(kind = 'information_request')`; no restriction, no adverse finding; asking is not a restriction (`35` R-109) | C4, E-41 |
| Mobile practitioner | E-41/E-42/E-43 work at 390 px and with JavaScript off (Server Actions forms, autosave enhancement only) | AP8 |

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-1 | Who decides an account review when the practitioner neither asks for a review nor accepts? | E-41, A-24, C4, D-39 | Default review by the A-24 pool at window close (this document); E-41 copy already promises a decision date Default adopted per `35` R-166 (D-39); `35` R-097 relies on it: silence at window close opens a default review, so every account review reaches an appeal decision. | Yes |
| Q-2 | E-41 says accepting a finding means held pay "is then not released"; C5 and D-26 allow forfeiture only after a human fraud finding | E-41, C5, D-05, D-26 | Acceptance never forfeits by itself; change E-41 copy to "held pay is decided with the review; only a fraud finding can stop it being paid" **Resolved by `35` R-107:** accepting a finding never forfeits by itself; E-41 copy: "Held pay is decided with the review; only a fraud finding can stop it being paid" (§10.2). | Yes (copy) |
| Q-3 | Permitted interim restriction scopes and when a practitioner is told an investigation exists | D-04, E-41 Q-3.6, A-21 | Parameter `C4.permitted_interim_scopes` = `engagement`, `new_briefs`, `referee`; `account` only as `final` or `protective`; an account review exists only from opening **Resolved by `35` R-108:** build defaults as parameters: `C4.permitted_interim_scopes = {engagement, new_briefs, referee}` (`account` only as `final` or `protective`); `C4.investigation_disclosure_mode` per case type (`at_proposal` for fraud, account sharing, impersonation; `at_opening` otherwise); D-04 owns the values. | Yes |
| Q-4 | Should an interim restriction lift automatically if `SLA-APPEAL` is breached or its review date passes? | C4, A-24 | Recommend auto-lift of `interim` restrictions at breach unless a T&S lead renews it with a DR; decide with Legal **Resolved by `35` R-106:** `C4.interim_breach_action = auto_lift_unless_renewed` (a `ts_lead` may renew once with a DR within one business day of breach), signed in A-27; breaches recorded and counted either way (§3.2, §7). | No (alert-only at MVP) |
| Q-5 | Deciding-person naming on E-41/E-43 | D-40, Q-3.5 | Role + level always; name for non-T&S decisions; never for T&S Default adopted per `35` R-166 (D-40). | Yes |
| Q-6 | Number of review levels; any external route after level 2 | Q-3.8, D-50, A-25 | One independent review + one further review on new evidence (`C4.appeal_levels_max = 1` further); external ombuds later | No |
| Q-7 | Optional call before decision | Q-3.7 | Capture `wants_call` at MVP; scheduling (Cal.com) in v1 for account-scope reviews | No |
| Q-8 | Publish anonymised reasoning samples in the Ledger | Q-3.9, D-64 | v1, consent flag on `outcome_feedback`, redaction step in 20 | No |
| Q-9 | Route and ref for appeals of decisions that have no account review | E-42, D-66 | `/standing/reviews/:id/appeal` accepts an account review ID or a DR typed ID; refs `RV-…-R1` | No |
| Q-10 | `SLA-APPEAL` extension needs an "extend" clock operation | A-24, `00` §12.2 | Ask 26 for `ExtendClock`; until then pause with scheduled resume (each a DR) **Resolved by `35` R-113:** kernel `platform.ExtendClock(clock_id, new_due_at, reason, dr_id)`; for appeals it requires the practitioner's agreement DR (§4.6). | No |
| Q-11 | Sync queries not yet in `03`: `iam.GetReportingLine`, `iam.ListDeclaredConflicts`, `quality.ListRefereeRelationships`, `quality.ListOpenChallenges`, `support.is_advocate_for` | Ops §0.5, E-39 | Add to the owning modules' public surfaces **Resolved by `35` R-085, R-070:** the owners add `iam.GetReportingLine`, `iam.ListDeclaredConflicts`, `quality.ListRefereeRelationships`, `quality.ListOpenChallenges`; the Advocate check is helper `app.is_advocate_for(practitioner_id)` (R-086); 18 adds `GetConflictRules` and `GetConflictExclusions`. | Yes (conflict checks) |
| Q-12 | Retention for DR texts, evidence and case records; erasure timing after account deletion | D-08, C15 | Texts and evidence kept for the legal-defence period, then erased; DRs and Standing events kept pseudonymously Default adopted per `35` R-166 (D-08); values ship as provisional policies (`35` R-132). | Yes |
| Q-13 | Reporting line and supply of independent reviewers; minimum two eligible humans per two-person control | A-24, K4, D-73, OI-1 | External contracted reviewer before launch; A-27 gate **Resolved by `35` R-087:** external contracted `appeals_reviewer` with `is_external = true`; A-27 keeps C4 `not_claimable` until two eligible humans exist; D-73 owns which commitments go live. | Yes |
| Q-14 | PDF renderer for notices, outcomes and exports is not chosen in `02` | E-40, E-41, E-43, Ops §0.3 | Decide in `02` (shared with statements and Record PDFs) **Resolved by `35` R-152:** `PdfRenderer` port in 26 (Cloudflare Browser Rendering; fallback `pdf-lib`); HTML stays canonical (§8). | No (HTML canonical) |
| Q-15 | How much the S-28 emails say | D-10 | Reason category in email; full reasons in app; per-user opt-in to full text by email Default adopted per `35` R-166 (D-10). | Yes |
| Q-16 | Machine-assisted translation of notices | E-41 a11y, D-58 | English only at v1; human-reviewed C4/C5 templates before any locale | No |
