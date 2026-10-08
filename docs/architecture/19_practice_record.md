# 19 · Practice Record & Levels

*Module 19 · Code REC · Schema `record` · Owner: Practitioner experience (Record) with Ops (levels and promotions) · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 14 Panels, Matching & Staffing (PL: `staffing.placement.started`, `staffing.placement.ended`, `staffing.panel_membership.admitted`; sync `GetEndingNotice`) · 12 Vetting & Qualification (PL: `vetting.qualification_result.issued`; sync `ListQualifications`) · 16 Quality (PL: `quality.review.approved`, `quality.challenge.decided`, `quality.calibration_round.completed`; sync `GetReviewRecord`) · 18 Standing & Appeals (OHS kernel `RecordDecision`; PL `standing.appeal.decided`, `standing.account_review.opened`, `standing.account_review.decided`) · 11 Practitioner Profile (C/S sync `GetProfile`, `GetVerificationStatus`, `GetTaxonomy`, `GetPseudonymousProfile`) · 13 Lab Accounts & Engagements (C/S sync `GetEngagementTerms`; PL `labs.engagement.opened`) · 17 Pay (C/S sync `GetPublicPaySheet`, `GetRateTables` for level pay steps) · 10 (actor, lab permissions) · 26 (SK: outbox, files, audit, config, clocks) · 22 (CF: notifications) · 20 (OHS: `GetLedgerFigure`) |
| Depended on by (downstream) | 16 (Referee eligibility from `record.level.changed`) · 17 (level pay steps on rate cards) · 14 (L-08/L-09 Record summary, E-40 "Your Record now includes …") · 18 (level and promotion events for Standing history; remedy fulfilment) · 20 (reporting views: counts by level, letters, verifications) · 23 (M-08 ladder, M-09 inline verify tool) · 10 (E-49 data export includes the Record) |
| Commitments enforced | C11 (Record written from facts, NDA-safe descriptions, per-entry visibility, verify codes, reference letters, opt-in named credit) · C18 (published ladder with pay steps; levels lowered only as an effect of a C4 decision) · C13 (client sector on every engagement entry; client name only where the client permits and the practitioner opts in) · C15 (owner controls exposure, revocable links, not indexed by default, minimum public data) · C10 (Referee and above decided by a field-qualified human; letters signed by a same-field Referee or Panel Lead) · C4 via 18 |
| Blueprint pages | Primary: E-35, E-36, E-37, E-38; D-66 candidates Public Practice Record (`/r/:handle`), Record verification page (`/r/verify/:code`), Reference letter document view (`/record/references/:id`) · Contributes: M-08, M-09, L-08, L-09, E-14, E-15, E-26, E-40, E-43, E-45, E-46, E-49, A-12 |
| Decisions referenced | D-08, D-16, D-17, D-18, D-19, D-30, D-40, D-57, D-64, D-66, D-69, D-73, D-74, D-78 |

## 1. Purpose

Module 19 keeps the **Practice Record**: a verified, portable, NDA-safe account of a practitioner's professional work with us (C11), written by the system from facts other modules have already decided (placements, qualification results, Referee review outcomes, level decisions, signed letters), never typed by staff. Every engagement is described at the level the client contract allows: a sector-only default, or a client-approved Record description, with opt-in named credit where the client permits it (C13). The practitioner controls exposure per entry and per link; anyone can check an entry, PDF or letter through a **verify code** without an account. The module also keeps the published **level ladder** (Practitioner → Senior Practitioner → Referee → Standards Author → Panel Lead) with its criteria and the pay step each level carries (C18), evaluates criteria, runs automatic and application-based promotions, and applies downward or restorative level changes only when 18 orders them.

It does not compute pay, rates or pay-step amounts (17), judge work (16), decide endings (14) or Standing (18), or hold professional identity and credentials (11). Pay never appears on the Record, not even privately (E-35 area rule, P4).

### 1.1 Responsibilities

- Create, finalise and supersede Record entries (`engagement`, `qualification`, `level`, `reference_letter`) from upstream events, with facts frozen at finalisation.
- Hold Record descriptions per engagement (sector default, proposed, client-approved) and the client's named-credit permission.
- Per-entry visibility (`private`, `link`, `public`), Record defaults, the public Record page at `/r/<handle>`, private share links with expiry and view caps, PDF snapshots.
- Issue, sign (Ed25519) and resolve verify codes for entries, letters and PDF snapshots; serve the public verify page with rate limits and honest states (valid, revoked, superseded, unavailable).
- Reference letters: eligibility, request wizard, draft generated from Record facts only, signer assignment (same-field Panel Lead or Referee, D-57), signing, decline with reason, reassignment.
- Levels: definitions, versioned criteria with pay-step references, nightly criteria evaluation, automatic promotion (Senior Practitioner), application-based promotion with calibration and a field-qualified human decision (Referee and above), level history (append-only, a DR per change), and restoration or change only through 18.
- Read models for labs (pseudonymous Record summary, L-08/L-09) and reporting views for the Ledger.

### 1.2 Out of scope

- Pay-step amounts, rate cards and the Pay sheet: **17 Pay & Payouts** (this module stores only a reference to the step).
- Referee operational qualification (load caps, project assignment, calibration flags): **16 Quality**; it consumes `record.level.changed`.
- Account reviews, appeals and the decision to lower or restore a level or entry: **18 Standing & Appeals**.
- Practitioner name, handle string, verified credentials and their verification: **11 Practitioner Profile & Credentials** (`ClaimHandle` lives there; §11 Q-2).
- Ending notices and engagement terms: **14** and **13**.
- The marketing pages that explain the Record and the ladder (M-08, M-09): **23 Content & Benchmarks**; this module provides their data and the verify function.
- Data export and account deletion orchestration: **10 Identity & Access**.

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C11 Practice Record | Entries are created only by system commands from upstream events (no staff free-text entry path); final entries are immutable and corrected only by supersession with a new verify code; every final, shareable entry gets a signed verify code; letters are drafted only from Record facts with each claim linked to an entry | `record.entries_created_only_from_events`, `record.final_entry_immutable`, `record.verify_code_signature_valid`, `record.letter_claims_trace_to_entries` | Verify-code lookups per shared Record; letters per 100 completed engagements; median days to sign (internal, A-26) |
| C13 Client Clarity | Every engagement entry carries the sector label; the client name renders only when the effective description has `named_credit_allowed` and the practitioner's per-entry `show_client_name` is on | `record.client_name_requires_permission_and_opt_in` | Share of engagements with an approved Record description at end (internal) |
| C15 Your data stays yours | Default visibility `private`; public page `noindex` unless the owner opts in; share-link tokens looked up by hash; revoked and expired links return no details; account deletion revokes entry codes and disables public pages | `record.default_private`, `record.public_page_noindex_default`, `record.revoked_link_leaks_nothing`, `record.deletion_revokes_entry_codes` | Revocation rate (internal) |
| C18 Levels with Pay | `level_assignments` is append-only; the only downward path is `ApplyLevelChangeFromAppeal`, which requires an `authorised_by_dr_id` that is a published 18 appeal decision ordering that effect (X13); every level shows the pay step from 17's published method | `record.level_lowered_only_via_appeal_effect`, `record.level_assignment_append_only`, `record.level_pay_step_from_published_method` | Count of practitioners by level (LG, M-08); promotion decisions within SLA; share of promotions challenged and reversed |
| C10 Peer Review | Promotion to Referee and above needs a human decider qualified in the field (or its parent); a letter signer must hold Referee or Panel Lead in the practitioner's field and cannot be the practitioner | `record.promotion_decider_field_qualified`, `record.letter_signer_same_field` | — |
| C8 (by analogy, E-38 "reasons either way") | A declined promotion stores reasons per unmet criterion and is appealable through 18 | `record.promotion_decline_has_reasons_and_route` | — |

## 2. Entities

Same reference rules as every module: practitioner, user, engagement, field and lab IDs are values validated through the owning module's queries; no cross-schema foreign keys. Tables are practitioner-owned (no `lab_org_id`) except `record_descriptions`, which is tenant data (the client approves it).

Typed-ID prefixes added to `00_conventions.md` §3.2: `lvl` level assignment, `lcv` level criteria version, `pra` promotion application, `rds` Record description, `shl` share link, `rsp` Record snapshot (PDF), `vfc` verify code, `lrq` letter request, `sgk` signing key. Already registered: `rec` record entry, `ltr` reference letter. Human reference added to §3.3: `RC-<6 Crockford>` Record ID shown in the E-35 masthead.

Retention categories (D-08): `record_core` (entries, levels, codes: life of account, then per §4.9), `record_text` (erasable companion texts), `record_documents` (PDFs, letter files), `ephemeral` (expired links after 90 days).

### 2.1 Entity-relationship diagram

**Record entries, descriptions, sharing and verification.**

```mermaid
erDiagram
  RECORD_SETTINGS ||--o{ RECORD_ENTRY : "defaults for"
  RECORD_DESCRIPTION ||--o{ RECORD_ENTRY : "describes"
  RECORD_ENTRY ||--o| RECORD_ENTRY : "superseded by"
  RECORD_ENTRY ||--o| ENTRY_VISIBILITY : "shown as"
  RECORD_ENTRY ||--o{ VERIFY_CODE : "verified by"
  PUBLIC_HANDLE ||--o| RECORD_SETTINGS : "publishes"
  SHARE_LINK ||--o{ SHARE_LINK_ITEM : "includes"
  RECORD_ENTRY ||--o{ SHARE_LINK_ITEM : "shared in"
  RECORD_SNAPSHOT ||--o| VERIFY_CODE : "verified by"
  SIGNING_KEY ||--o{ VERIFY_CODE : "signs"
  RECORD_TEXT ||--o{ VERIFY_CODE : "holds signed payload of"
  VERIFY_CODE ||--o{ VERIFY_LOOKUP_COUNT : "counted in"

  RECORD_SETTINGS {
    uuid id PK
    uuid practitioner_id UK
    text record_ref UK "RC-XXXXXX"
    text default_visibility "private"
    bool show_hours "off by default"
    bool pause_new_public_sharing
  }
  RECORD_DESCRIPTION {
    uuid id PK "rds"
    uuid lab_org_id "tenant"
    uuid engagement_id
    text kind "sector_default client_description"
    text status
    text title
    bool named_credit_allowed
  }
  RECORD_ENTRY {
    uuid id PK "rec"
    uuid lineage_id "stable across versions"
    int version_no
    uuid practitioner_id
    text entry_type "engagement qualification level reference_letter"
    text status "in_progress final superseded"
    uuid record_description_id FK
    jsonb facts "frozen at final"
    uuid supersedes_id FK
  }
  ENTRY_VISIBILITY {
    uuid id PK
    uuid lineage_id UK
    text visibility "private link public"
    bool show_client_name
    bool show_outcome_reason
  }
  PUBLIC_HANDLE {
    uuid id PK
    uuid practitioner_id UK
    text handle UK "copy of profile handle"
    text status "enabled disabled released"
    bool is_indexable
  }
  SHARE_LINK {
    uuid id PK "shl"
    uuid practitioner_id
    text kind "private_link pdf_only"
    char(64) token_sha256 UK
    timestamptz expires_at
    int max_views
    text status
  }
  SHARE_LINK_ITEM {
    uuid id PK
    uuid share_link_id FK
    text item_type
    uuid item_id
  }
  RECORD_SNAPSHOT {
    uuid id PK "rsp"
    uuid practitioner_id
    uuid file_id "PDF"
    uuid_array entry_ids
  }
  VERIFY_CODE {
    uuid id PK "vfc"
    char(9) code UK "Crockford"
    text target_type "record_entry reference_letter record_snapshot"
    uuid target_id
    text status "valid revoked superseded"
    uuid signing_key_id FK
    char(64) payload_sha256
  }
  SIGNING_KEY {
    uuid id PK "sgk"
    text key_ref UK
    text status
  }
  RECORD_TEXT {
    uuid id PK
    char(64) text_sha256 UK
    text kind
  }
  VERIFY_LOOKUP_COUNT {
    uuid id PK
    uuid verify_code_id FK
    date lookup_on
    int lookup_count
  }
```

(`uuid_array` in the diagram is `uuid[]` in the column tables.)

**Reference letters.**

```mermaid
erDiagram
  REFERENCE_LETTER_REQUEST ||--o| REFERENCE_LETTER : "produces"
  REFERENCE_LETTER ||--o| RECORD_ENTRY : "added to Record as"
  REFERENCE_LETTER ||--o| VERIFY_CODE : "verified by"
  RECORD_TEXT ||--o{ REFERENCE_LETTER : "holds body of"

  REFERENCE_LETTER_REQUEST {
    uuid id PK "lrq"
    uuid practitioner_id
    uuid field_id
    text purpose
    uuid_array covered_lineage_ids
    uuid signer_user_id
    text status
    date sign_by_on
  }
  REFERENCE_LETTER {
    uuid id PK "ltr"
    uuid request_id FK
    text status "draft signed"
    char(64) body_sha256
    uuid signed_dr_id "DR"
    uuid pdf_file_id
  }
  RECORD_ENTRY {
    uuid id PK
  }
  VERIFY_CODE {
    uuid id PK
  }
  RECORD_TEXT {
    uuid id PK
  }
```

**Levels and promotions.**

```mermaid
erDiagram
  LEVEL_DEFINITION ||--|{ LEVEL_CRITERIA_VERSION : "criteria versioned as"
  LEVEL_DEFINITION ||--o{ LEVEL_ASSIGNMENT : "assigned as"
  LEVEL_CRITERIA_VERSION ||--o{ LEVEL_ASSIGNMENT : "met under"
  LEVEL_ASSIGNMENT ||--o| CURRENT_LEVEL : "projected to"
  LEVEL_CRITERIA_VERSION ||--o{ LEVEL_PROGRESS : "evaluated as"
  LEVEL_CRITERIA_VERSION ||--o{ PROMOTION_APPLICATION : "applied under"
  PROMOTION_APPLICATION ||--o| LEVEL_ASSIGNMENT : "results in"
  LEVEL_ASSIGNMENT ||--o| RECORD_ENTRY : "recorded as"

  LEVEL_DEFINITION {
    uuid id PK
    text level_code UK "practitioner to panel_lead"
    int rank UK "1 to 5"
  }
  LEVEL_CRITERIA_VERSION {
    uuid id PK "lcv"
    text level_code FK
    int version_no
    text status "draft published superseded"
    text decision_mode "automatic application"
    jsonb criteria
    uuid pay_rate_method_version_id "pay method"
    text pay_step_key
  }
  LEVEL_ASSIGNMENT {
    uuid id PK "lvl"
    uuid practitioner_id
    uuid field_id
    text level_code FK
    text previous_level_code
    text direction
    text source
    uuid dr_id "DR"
    uuid authorised_by_dr_id "appeal DR for downward"
  }
  CURRENT_LEVEL {
    uuid id PK
    uuid practitioner_id
    uuid field_id
    text level_code
    uuid level_assignment_id FK
  }
  LEVEL_PROGRESS {
    uuid id PK
    uuid practitioner_id
    uuid field_id
    text target_level_code
    jsonb criteria_results
    bool all_met
  }
  PROMOTION_APPLICATION {
    uuid id PK "pra"
    uuid practitioner_id
    uuid field_id
    text target_level_code
    text status
    uuid decided_dr_id "DR"
  }
  RECORD_ENTRY {
    uuid id PK
  }
```

### 2.2 Tables

#### record.level_definitions

The five ladder steps (glossary §5.1). Class: reference data (seeded by migration). Scope: public.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| level_code | text | no | UK, ck in (`practitioner`, `senior_practitioner`, `referee`, `standards_author`, `panel_lead`) | |
| rank | int | no | UK, ck between 1 and 5 | |
| label_key | text | no | | i18n key; glossary-locked names |
| capabilities | text[] | no | | e.g. `{review_briefs}` for `referee`, `{author_standards}`, `{sign_letters, decide_promotions}` for `panel_lead`; `referee` also `{sign_letters}` (D-57) |

#### record.level_criteria_versions

Published entry criteria for a level, the decision mode and the pay-step reference (M-08 ladder, E-38). Class: versioned document (immutable once `published`). Scope: public when published. Retention: `record_core`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `lcv` |
| level_code | text | no | FK `level_definitions(level_code)` | |
| version_no | int | no | UK `(level_code, version_no)` | |
| status | text | no | ck in (`draft`, `published`, `superseded`) | one `published` per level (partial unique) |
| decision_mode | text | no | ck in (`automatic`, `application`) | D-57: automatic for `senior_practitioner`; application for `referee` and above |
| requires_calibration | bool | no | default false | application levels: a paid calibration round (16) |
| criteria | jsonb | no | | zod `LevelCriteriaV1`: list of `{key, label_key, source (quality.accepted_briefs_in_field, quality.referee_agreement, work.training_completed, quality.calibration_passed, record.time_in_level_days, record.completed_engagements), comparator, threshold, window, min_n}`; every criterion renders as a Ledger-style figure with definition (E-38) |
| criteria_schema_version | int | no | default 1 | |
| decider_rule | text | yes | ck in (`panel_lead_in_field`, `qa_lead_in_field`, `panel_lead_or_qa_lead_in_field`); required for `application` | who decides (E-38 "Decision route") |
| pay_rate_method_version_id | uuid | yes | | `pay.rate_method_versions`; null for `practitioner` |
| pay_step_key | text | yes | ck not null iff `pay_rate_method_version_id` not null | the step in 17's published method; the amount is read from 17, never stored here |
| effective_from | timestamptz | yes | required when published | |
| published_dr_id | uuid | yes | | DR `LEVEL/publish_criteria` (two-person: `data_owner` + `finance_approver`; C17/C18) |
| created_at, created_by, updated_at, updated_by | | | | |

Trigger: `level_criteria_versions__freeze` (immutable once not `draft`, except `published → superseded`).

#### record.level_assignments

Append-only level history per practitioner and field; every row has a DR. Class: append-only ledger (`00` §8.1 lists it). Scope: practitioner-private (owner reads), staff scoped; 16 and 17 read through `GetLevel`. Retention: `record_core`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `lvl` |
| practitioner_id | uuid | no | | |
| field_id | uuid | no | | levels are held per field (§11 Q-1); the headline level is the highest across fields |
| level_code | text | no | FK `level_definitions(level_code)` | |
| previous_level_code | text | yes | | null for the initial assignment |
| direction | text | no | ck in (`initial`, `promotion`, `demotion`, `restoration`) | |
| source | text | no | ck in (`panel_admission`, `criteria_automatic`, `promotion_decision`, `appeal_decision`) | |
| criteria_version_id | uuid | yes | FK `level_criteria_versions(id)`; required for `criteria_automatic` and `promotion_decision` | |
| promotion_application_id | uuid | yes | FK `promotion_applications(id)` | |
| dr_id | uuid | no | | DR `LEVEL/initial`, `LEVEL/promote_auto`, `LEVEL/promote`, `LEVEL/apply_from_appeal` |
| authorised_by_dr_id | uuid | yes | ck not null when `direction in ('demotion','restoration')` | the published 18 appeal-decision DR (X13) |
| remedy_id | uuid | yes | | 18 remedy fulfilled by this row |
| effective_at | timestamptz | no | | |
| recorded_at, recorded_by | | | | |

Indexes: `ix_level_assignments__practitioner_id__field_id__effective_at`. Triggers: `level_assignments__append_only`; `level_assignments__direction_check` (`BEFORE INSERT`: `demotion` requires rank below previous and `source = 'appeal_decision'`; `promotion` requires rank above previous). PII: none direct.

#### record.current_levels

Projection of the latest assignment per practitioner and field. Class: projection (rebuilt from `level_assignments`). Scope: owner, staff, `app_system`; labs read level through `GetRecordSummary` only.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | UK `(practitioner_id, field_id)` | |
| field_id | uuid | no | | |
| level_code | text | no | | |
| level_rank | int | no | | for "highest level" |
| level_assignment_id | uuid | no | FK `level_assignments(id)` | |
| since | timestamptz | no | | time in level |

#### record.level_progress

Latest evaluation of the next level's criteria per practitioner and field (E-38 next-step card). Class: projection (overwritten by the evaluation job). Scope: owner, staff.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | UK `(practitioner_id, field_id, target_level_code)` | |
| field_id | uuid | no | | |
| target_level_code | text | no | | |
| criteria_version_id | uuid | no | FK | |
| criteria_results | jsonb | no | | per criterion: `{key, value, n, threshold, met, as_of, source_query, what_would_meet}` |
| all_met | bool | no | | |
| evaluated_at | timestamptz | no | | |
| under_review_note | text | yes | ck in (`challenge_open`, `account_review_open`) | E-35 "Under review: may change" |

#### record.promotion_applications

Application-based promotion (Referee and above, D-57). Class: mutable aggregate. Scope: owner, staff scoped, decider. Retention: `record_core`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `pra` |
| practitioner_id | uuid | no | | |
| field_id | uuid | no | | |
| target_level_code | text | no | FK `level_definitions(level_code)` | |
| criteria_version_id | uuid | no | FK | |
| criteria_snapshot | jsonb | no | | `level_progress.criteria_results` at submission |
| status | text | no | ck in (`submitted`, `calibration_pending`, `under_review`, `decided`, `withdrawn`) | §3.5 |
| calibration_round_id | uuid | yes | | `quality.calibration_rounds` |
| assigned_decider_user_id | uuid | yes | | |
| sla_clock_id | uuid | yes | | proposed `SLA-PROMOTION` (§11 Q-8) |
| decision_due_on | date | yes | | |
| outcome | text | yes | ck in (`promoted`, `declined`); required when `decided` | |
| decline_reasons | jsonb | yes | required when `declined` | per unmet criterion: `{key, value, threshold, what_would_meet, reason_text_sha256}` |
| decided_dr_id | uuid | yes | | DR `LEVEL/promote` or `LEVEL/decline_promotion` (route `appeal`) |
| decided_at | timestamptz | yes | | |
| created_at, created_by, updated_at, updated_by, lock_version | | | | |

Indexes: `uq_promotion_applications__open` on `(practitioner_id, field_id, target_level_code)` where status not in (`decided`, `withdrawn`); `ix_promotion_applications__assigned_decider_user_id__status`.

#### record.record_settings

Per-practitioner Record defaults. Class: mutable aggregate. Scope: practitioner-private.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | UK | |
| record_ref | text | no | UK, ck `^RC-[0-9A-HJKMNP-TV-Z]{6}$` | masthead Record ID |
| default_visibility | text | no | default `'private'`, ck in (`private`, `link`, `public`) | applied to new entries |
| public_sections | text[] | no | default `{masthead}` | subset of (`masthead`, `credentials`, `levels`, `engagements`, `review_outcomes`, `reference_letters`, `qualifications`) for `/r/<handle>`; masthead always |
| show_hours | bool | no | default false | Q-2.1, D-18 |
| show_review_summaries_publicly | bool | no | default false | D-18 default visibility of review summaries |
| pause_new_public_sharing | bool | no | default false | set while an `authenticity` account review is open (E-35 state); new entries cannot become `public`/`link` |
| pause_reason_account_review_id | uuid | yes | | |
| created_at, updated_at, lock_version | | | | |

#### record.record_descriptions

The NDA-safe description of an engagement, approved by the client, plus the client's named-credit permission (C11, C13, Q-2.3). One effective description per engagement. Class: versioned document (immutable once `approved`, `declined` or `lapsed`). Scope: **tenant** (`lab_org_id`); practitioners read effective descriptions of their own entries; staff scoped. Retention: `record_core`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `rds` |
| lab_org_id | uuid | no | | tenant |
| engagement_id | uuid | no | UK `(lab_org_id, engagement_id, version_no)` | |
| version_no | int | no | | |
| kind | text | no | ck in (`sector_default`, `client_description`) | |
| status | text | no | ck in (`proposed`, `approved`, `declined`, `lapsed`, `superseded`) | §3.2; `sector_default` rows are created `approved` |
| title | text | no | ck char_length between 10 and 140 | e.g. "Clinical reasoning evaluation, emergency medicine" |
| sector_label | text | no | | from 13 (C13), e.g. "Frontier AI lab" |
| scope_note | text | yes | ck ≤ 400 | optional extra line; linted (no client name unless named credit) |
| named_credit_allowed | bool | no | default false | |
| client_display_name | text | yes | ck not null iff `named_credit_allowed` | `tenant:confidential` until approved |
| proposed_by_user_id | uuid | yes | | delivery lead |
| decided_by_user_id | uuid | yes | | lab member with `record_descriptions:approve` |
| decided_at | timestamptz | yes | | |
| decision_dr_id | uuid | yes | | DR `RECORD/approve_description` (lab member actor) |
| decline_note | text | yes | ck ≤ 500 | |
| approval_due_on | date | yes | | proposed + `C11.description_approval_business_days` |
| created_at, created_by, updated_at, updated_by, lock_version | | | | |

Indexes: `ix_record_descriptions__engagement_id__status`, `ix_record_descriptions__lab_org_id__status`. Unique `(lab_org_id, id)` for composite tenant FKs (`00` §4). Trigger: `record_descriptions__freeze`.

#### record.record_entries

One fact on the Record. Class: versioned document (mutable only while `in_progress`; immutable from `final`; a correction is a new version in the same lineage). Scope: practitioner-private (owner), public via visibility rules, staff scoped. Retention: `record_core`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `rec` |
| lineage_id | uuid | no | | stable across versions (first version's `id`) |
| version_no | int | no | UK `(lineage_id, version_no)` | |
| practitioner_id | uuid | no | | |
| entry_type | text | no | ck in (`engagement`, `qualification`, `level`, `reference_letter`) | |
| status | text | no | ck in (`in_progress`, `final`, `superseded`) | §3.1 |
| source_type | text | no | ck in (`placement`, `qualification_result`, `level_assignment`, `reference_letter`) | |
| source_id | uuid | no | UK `(source_type, source_id, version_no)` | idempotent creation from events |
| field_id | uuid | yes | | |
| engagement_id | uuid | yes | ck not null iff `entry_type = 'engagement'` | internal reference; never rendered |
| record_description_id | uuid | yes | FK `record_descriptions(id)` | the description version bound at finalisation |
| description_state | text | yes | ck in (`pending_client`, `resolved`); engagement entries only | verify code issued only when `resolved` |
| role | text | yes | ck in (`practitioner`, `referee`, `standards_author`, `panel_lead`) | role on the engagement |
| started_on | date | yes | | engagement time zone |
| ended_on | date | yes | | |
| facts | jsonb | no | | zod per type: engagement `{sector_label, standard_version_labels[], outcome_category, notice_days, briefs_accepted, review_agreement_bps, review_n, challenges_upheld, challenges_reversed, hours_logged}`; qualification `{qualification_label, band_label, passed_on, used_by_engagements}`; level `{level_code, field_label, criteria_summary[]}`; letter `{signer_role, signer_level, signed_on}`; **no pay fields** (schema rejects keys matching `amount|rate|pay|earn`) |
| facts_schema_version | int | no | default 1 | |
| supersedes_id | uuid | yes | FK `record_entries(id)` | |
| superseded_by_id | uuid | yes | FK `record_entries(id)` | |
| supersede_reason | text | yes | ck in (`challenge_outcome`, `description_approved`, `named_credit_changed`, `appeal_remedy`, `data_correction`) | |
| supersede_dr_id | uuid | yes | | DR `RECORD/supersede` (system-authorised or staff for `data_correction`) |
| finalised_at | timestamptz | yes | | |
| created_at, created_by, updated_at, updated_by, lock_version | | | | |

Indexes: `ix_record_entries__practitioner_id__status`, `ix_record_entries__lineage_id__version_no`, `ix_record_entries__engagement_id` (partial). Trigger: `record_entries__freeze` (no update once `final` except `status → superseded` and `superseded_by_id`). PII: none direct; `facts.hours_logged` only stored, rendered only when `show_hours`.

#### record.entry_visibilities

Per-entry (per lineage) visibility and display opt-ins. Class: mutable aggregate. Scope: practitioner-private.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | | |
| lineage_id | uuid | no | UK | |
| visibility | text | no | default from settings, ck in (`private`, `link`, `public`) | |
| show_client_name | bool | no | default false | allowed only when the effective description has `named_credit_allowed` (C13) |
| show_outcome_reason | bool | no | default false | Q-2.2: reason category for early endings, owner opt-in |
| show_hours | bool | no | default false | |
| updated_at, lock_version | | | | |

#### record.public_handles

Publication state of `/r/<handle>`. The handle string is owned by 11 (`profile.ClaimHandle`) and copied here on `profile.profile.updated` (§11 Q-2). Class: mutable aggregate. Scope: public (through the resolver function), owner.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | UK | |
| handle | text | no | UK (case-insensitive), ck `^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$` | 3–30 chars (E-36) |
| status | text | no | ck in (`enabled`, `disabled`, `released`) | §3.4 |
| is_indexable | bool | no | default false | Q-2.4, D-18: opt-in; otherwise `X-Robots-Tag: noindex` |
| previous_handles | text[] | no | default `{}` | 301 redirects for `record.handle_redirect_days` |
| enabled_at, disabled_at | timestamptz | yes | | |
| created_at, updated_at, lock_version | | | | |

#### record.share_links

Private links and PDF-only shares (E-36). The public profile is not a share link; it is the handle plus `public` visibilities. Class: mutable aggregate. Scope: owner; resolution through function. Retention: `ephemeral` 90 days after revoke or expiry.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `shl` |
| practitioner_id | uuid | no | | |
| kind | text | no | ck in (`private_link`, `pdf_only`) | |
| token_sha256 | char(64) | no | UK | lookup key; the token is ≥ 128 bits random |
| token_ciphertext | bytea | no | | app-layer encrypted (envelope key in the secret store) so "Copy link" works later (`00` §14) |
| sections | text[] | no | | sections included at creation |
| expires_at | timestamptz | yes | | 7 / 30 / 90 days or none |
| max_views | int | yes | ck > 0 | |
| view_count | int | no | default 0 | |
| last_viewed_at | timestamptz | yes | | |
| status | text | no | ck in (`active`, `revoked`, `expired`) | §3.3 |
| revoked_at | timestamptz | yes | | |
| record_snapshot_id | uuid | yes | FK `record_snapshots(id)` | for `pdf_only` |
| created_at, updated_at, lock_version | | | | |

Indexes: `ix_share_links__practitioner_id__status`, `ix_share_links__expires_at` (partial active).

#### record.share_link_items

Entries and letters included in a share link (fixed at creation; a new scope is a new link). Class: append-only. Scope: owner.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| share_link_id | uuid | no | FK | |
| item_type | text | no | ck in (`record_entry_lineage`, `reference_letter`) | lineage so a superseding version is shown |
| item_id | uuid | no | UK `(share_link_id, item_type, item_id)` | |
| show_client_name | bool | no | default false | |
| recorded_at, recorded_by | | | | |

#### record.record_snapshots

An issued PDF of a selected scope (E-35 "Download PDF", E-36 "PDF only"). Class: append-only. Scope: owner. Retention: `record_documents`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `rsp` |
| practitioner_id | uuid | no | | |
| sections | text[] | no | | |
| entry_ids | uuid[] | no | | entry *versions* included |
| letter_ids | uuid[] | no | default `{}` | |
| file_id | uuid | yes | | `platform.files` in bucket `record-documents` at `p/<practitioner_id>/record/snapshots/<id>.pdf`; null until rendered |
| render_status | text | no | ck in (`queued`, `rendered`, `failed`) | |
| is_mvp_basic | bool | no | default false | MVP subset PDF has no verify code |
| recorded_at, recorded_by | | | | |

`render_status` is the one mutable column (trigger-guarded `queued → rendered|failed`).

#### record.verify_codes

Code → entry version, letter or PDF snapshot, with an Ed25519 signature over the canonical payload (E-36 verify page; M-09 tool). Class: mutable aggregate (status only; terminal states). Scope: public through `record.verify_code()`; owner; staff scoped. Retention: `record_core`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `vfc` |
| code | char(9) | no | UK, ck `^[0-9A-HJKMNP-TV-Z]{9}$` | stored without dashes; displayed `R7K-2QM-9XD`; 45 bits (`00` §3.3); never reused |
| practitioner_id | uuid | no | | |
| target_type | text | no | ck in (`record_entry`, `reference_letter`, `record_snapshot`) | |
| target_id | uuid | no | UK `(target_type, target_id)` | one code per target version |
| lineage_id | uuid | yes | | for entries: find the current version when superseded |
| status | text | no | ck in (`valid`, `revoked`, `superseded`) | §3.6 |
| revoked_reason | text | yes | ck in (`owner_withdrew`, `account_deleted`, `issued_in_error`); required when `revoked` | |
| superseded_by_id | uuid | yes | FK `verify_codes(id)` | |
| status_changed_at | timestamptz | yes | | "Updated on [date]; earlier version superseded" |
| issued_at | timestamptz | no | | |
| signing_key_id | uuid | no | FK `signing_keys(id)` | |
| payload_schema_version | int | no | default 1 | |
| payload_sha256 | char(64) | no | | sha256 of the RFC 8785 canonical payload |
| payload_text_sha256 | char(64) | yes | | key into `record_texts` (payload JSON, erasable because it contains the name) |
| signature | bytea | no | | Ed25519 over the canonical payload bytes |
| fingerprint | text | no | | first 20 bytes of `sha256(signature)`, Crockford, grouped (shown on the verify page) |
| valid_at_issue_only | bool | no | default false | letters after account deletion (D-08, Q-2.5) |
| created_at, updated_at, lock_version | | | | |

Indexes: `ix_verify_codes__practitioner_id`, `ix_verify_codes__lineage_id`. Trigger: `verify_codes__terminal` (no change once `revoked` or `superseded`; signature columns immutable always).

#### record.signing_keys

Public half of the Record signing keys; the private key lives in the secret store (Doppler → Workers secret), never in the database. Published at `https://pantheonsai.com/r/keys.json`. Class: reference data. Scope: public.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `sgk` |
| key_ref | text | no | UK | e.g. `rec-2026-10` |
| algorithm | text | no | ck = `Ed25519` | |
| public_key | bytea | no | | 32 bytes |
| status | text | no | ck in (`active`, `retired`, `compromised`) | one `active` |
| activated_at | timestamptz | no | | |
| retired_at | timestamptz | yes | | retired keys stay published for verification |

#### record.reference_letter_requests

E-37 request: purpose, coverage, signer, status. Class: mutable aggregate. Scope: owner; assigned signer; staff scoped. Retention: `record_core`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `lrq` |
| practitioner_id | uuid | no | | |
| field_id | uuid | no | | signer field |
| purpose | text | no | ck in (`job_application`, `licensing_body`, `academic`, `general`) | |
| addressee_text_sha256 | char(64) | yes | | optional addressee name and organisation (`record_texts`) |
| covered_lineage_ids | uuid[] | no | ck cardinality ≥ 1 | engagement and level entries chosen in step 2 |
| emphasis_text_sha256 | char(64) | yes | | "Highlight my rubric authoring work" |
| note_to_signer_sha256 | char(64) | yes | | edit requests (the practitioner cannot edit signer text) |
| signer_user_id | uuid | yes | | assigned signer (a practitioner user at Referee or Panel Lead in the field) |
| signer_assigned_at | timestamptz | yes | | |
| reassignment_count | int | no | default 0 | |
| status | text | no | ck in (`unassigned`, `with_signer`, `drafting`, `signed`, `declined`, `withdrawn`) | §3.7 |
| sign_by_on | date | yes | | `signer_assigned_at` + `C11.letter_sign_business_days` (E-37 "usually signs within 5 business days") |
| decline_reason_code | text | yes | ck in (`client_terms_limit_detail`, `insufficient_shared_work`, `conflict_of_interest`, `other`); required when `declined` | |
| decline_text_sha256 | char(64) | yes | required when `declined` | |
| alternative_offered | text | yes | ck in (`sector_only_letter`, `other_signer`) | E-37 "always with a reason, plus an alternative" |
| decided_dr_id | uuid | yes | | DR `RECORD/sign_letter` or `RECORD/decline_letter` |
| created_at, updated_at, lock_version | | | | |

Indexes: `ix_reference_letter_requests__signer_user_id__status`, `ix_reference_letter_requests__practitioner_id`.

#### record.reference_letters

The letter document: draft generated from Record facts, then signed and frozen. Class: versioned document (`draft` mutable by signer, `signed` immutable). Scope: owner; signer; public verify through codes. Retention: `record_documents` (body erasable).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `ltr` |
| request_id | uuid | no | FK, UK | |
| status | text | no | ck in (`draft`, `signed`) | |
| template_version | text | no | | letter template (no LLM; deterministic from facts) |
| draft_body | text | yes | ck ≤ 20000 | working copy; nulled at signing |
| claims | jsonb | no | | `[{claim_key, entry_lineage_id, entry_version_id}]`: every factual claim links to an entry (E-37, P2) |
| body_sha256 | char(64) | yes | required when `signed` | body in `record_texts` |
| signer_user_id | uuid | yes | required when `signed` | |
| signer_role_label | text | yes | | e.g. "Panel Lead, Cardiology" (name rendered from the signer's verified professional name at signing and frozen in the body) |
| signature_typed_name_sha256 | char(64) | yes | | typed signature (ADR-0006 in-house typed signature) |
| signed_at | timestamptz | yes | | |
| signed_dr_id | uuid | yes | | |
| pdf_file_id | uuid | yes | | rendered from the HTML (letter view is HTML first) |
| record_entry_lineage_id | uuid | yes | | the `reference_letter` entry created at signing |
| created_at, updated_at, lock_version | | | | |

Trigger: `reference_letters__freeze` once `signed`.

#### record.record_texts

Erasable companion for personal text referenced by hash (letter bodies, addressees, notes, signed verify payloads). Same pattern as `standing.decision_record_texts` (salted hash). Class: append-only, deletable by `app_retention` only. Scope: owner and signer through queries; staff scoped. Retention: `record_text`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| text_sha256 | char(64) | no | UK | `sha256(salt ‖ body)` |
| salt | bytea | no | | |
| kind | text | no | ck in (`letter_body`, `addressee`, `emphasis`, `note_to_signer`, `decline_text`, `verify_payload`, `typed_signature`, `promotion_reason`) | |
| body | text | no | | `pii:direct` |
| practitioner_id | uuid | yes | | erasure key |
| recorded_at, recorded_by | | | | |

#### record.verify_lookup_counts

Daily counts of verify lookups per code and result, without IP or referrer (E-35/E-36 metrics). Class: projection (counter upserts). Scope: owner (own codes), staff aggregates.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| verify_code_id | uuid | yes | FK | null for `not_found` |
| lookup_on | date | no | | UTC |
| result | text | no | ck in (`valid`, `revoked`, `superseded`, `unavailable`, `not_found`, `rate_limited`) | |
| lookup_count | int | no | default 0 | |

Unique `(verify_code_id, lookup_on, result)` (with a sentinel for null code).

### 2.3 Reporting views (Published Language for 20)

| View | Grain | Feeds |
|---|---|---|
| `record.rv_levels` | practitioner × field × current level (pseudonymous), time in level | M-08 "How many practitioners hold it" (n, suppression via 20), A-26 |
| `record.rv_promotions` | promotion application: level, mode, submitted, decided, outcome, within SLA, later reversed | E-38 metrics, C18 health |
| `record.rv_letters` | letter request: purpose, assigned, signed/declined, business days to sign | "median days to sign vs the 5-day promise" |
| `record.rv_sharing` | practitioner: has ≥ 1 active share link or public handle, revocations | share rate, revocation rate |
| `record.rv_verifications` | day × result counts | verifications per month, verify-code lookups per shared Record |
| `record.rv_descriptions` | engagement: description resolved at end (approved, lapsed, sector default) | C11 operational health |

