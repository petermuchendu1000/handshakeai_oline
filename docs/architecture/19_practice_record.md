# 19 · Practice Record & Levels

*Module 19 · Code REC · Schema `record` · Owner: Practitioner experience (Record) with Ops (levels and promotions) · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 14 Panels, Matching & Staffing (PL: `staffing.placement.started`, `staffing.placement.extended`, `staffing.placement.ended`, `staffing.panel_membership.admitted`; sync `GetPlacementSummary`*, `ListReferralLinks`) · 12 Vetting & Qualification (PL: `vetting.qualification_result.issued`; sync `ListQualifications`) · 16 Quality (PL: `quality.review.approved`, `quality.challenge.submitted`, `quality.challenge.decided`, `quality.calibration_round.completed`, `quality.referee.qualified`; sync `GetRecordReviewFacts`*, `GetLevelCriteriaFacts`*; no cross-module command: 19 emits `record.promotion.submitted` and 16 starts the calibration round, `35` R-058) · 18 Standing & Appeals (OHS kernel `RecordDecision`; sync `GetDecisionRecord`, `GetActiveRestrictions`; PL `standing.appeal.decided`, `standing.remedy.retry_requested`, `standing.account_review.opened`, `standing.account_review.decided`, `standing.restriction.imposed`/`lifted`) · 11 Practitioner Profile (PL `profile.handle.claimed`, `profile.credential.verified`/`expired`/`withdrawn`; C/S sync `ListRecordCredentials`*, `GetTaxonomy`, `GetPseudonymousProfile`) · 13 Lab Accounts & Engagements (C/S sync `GetEngagementTerms`, which exposes `client_name_disclosure` (`35` R-159); PL `labs.engagement.opened`) · 17 Pay (C/S sync `GetPublicPaySheet` for level pay steps; PL `pay.rate_method.published`) · 15 Work Execution (C/S sync `GetEngagementTimeStats`, `ListCompletedTraining`*) · 12 sync `GetQualificationResult`* · 10 (actor, lab permissions) · 26 (SK: outbox, files, audit, config, clocks, `IsUnderLegalHold`, `RecordDeletionReceipt`; library `ArtifactSigner` with registry `platform.signing_keys` (`35` R-079) and `PdfRenderer` (`35` R-152); PL `platform.signing_key.compromised`) · 22 (CF: notifications) · 20 (OHS: `GetLedgerFigure`) |
| Depended on by (downstream) | 16 (Referee eligibility from `record.level.changed`) · 17 (level pay steps on rate cards) · 14 (L-08/L-09 Record summary, E-40 "Your Record now includes …") · 18 (level and promotion events for Standing history; remedy fulfilment) · 20 (reporting views: counts by level, letters, verifications) · 23 (M-08 ladder, M-09 inline verify tool) · 10 (E-49 data export includes the Record) |
| Commitments enforced | C11 (Record written from facts, NDA-safe descriptions, per-entry visibility, verify codes, reference letters, opt-in named credit) · C18 (published ladder with pay steps; levels lowered only as an effect of a C4 decision) · C13 (client sector on every engagement entry; client name only where the client permits and the practitioner opts in) · C15 (owner controls exposure, revocable links, not indexed by default, minimum public data) · C10 (Referee and above decided by a field-qualified human; letters signed by a same-field Referee or Panel Lead) · C4 via 18 |
| Blueprint pages | Primary: E-35, E-36, E-37, E-38; D-66 candidates Public Practice Record (`/r/:handle`), Record verification page (`/r/verify/:code`), Reference letter document view (`/record/references/:id`) · Contributes: M-08, M-09, L-01, L-04, L-08, L-09, E-14, E-15, E-26, E-40, E-43, E-45, E-46, E-49, E-51, E-54, A-07, A-12 |
| Decisions referenced | D-03, D-04, D-08, D-16, D-17, D-18, D-19, D-30, D-40, D-49, D-57, D-64, D-66, D-69, D-73, D-74, D-78 |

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

Typed-ID prefixes added to `00_conventions.md` §3.2: `lvl` level assignment, `lcv` level criteria version, `pra` promotion application, `rds` Record description, `shl` share link, `rsp` Record snapshot (PDF), `vfc` verify code, `lrq` letter request. (`sgk` signing key is withdrawn: signing keys live in the kernel registry `platform.signing_keys`, `35` R-079.) Already registered: `rec` record entry, `ltr` reference letter. Human reference added to §3.3: `RC-<6 Crockford>` Record ID shown in the E-35 masthead.

Retention categories (canonical codes from `34` §4.2, `35` R-121; periods provisional until D-08, R-132): `record_core` (entries, levels, codes: life of account, then per §4.9), `record_text` (erasable companion texts), `record_documents` (PDFs, letter files), `ephemeral` (the shared code, with the period set per target: expired and revoked share links 90 days after revoke or expiry).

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
  PLATFORM_SIGNING_KEY ||--o{ VERIFY_CODE : "signs"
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
    text signing_key_ref FK "kernel platform.signing_keys"
    char(64) payload_sha256
  }
  PLATFORM_SIGNING_KEY {
    text key_ref PK "kernel table owned by 26"
    text purpose "record"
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

The five ladder steps (glossary §5.1). Class: reference data (seeded by migration). Scope: public. Retention: `reference`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| level_code | text | no | UK, ck in (`practitioner`, `senior_practitioner`, `referee`, `standards_author`, `panel_lead`) | |
| rank | int | no | UK, ck between 1 and 5 | |
| label_key | text | no | | i18n key; glossary-locked names |
| capabilities | text[] | no | | e.g. `{review_briefs}` for `referee`, `{author_standards}`, `{sign_letters, decide_promotions}` for `panel_lead`; `referee` also `{sign_letters}` (D-57); capabilities are cumulative by rank, so `standards_author` and `panel_lead` hold every lower level's capabilities (`GetLevel` returns the union) |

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
| authorised_by_dr_id | uuid | yes | ck not null when `direction in ('demotion','restoration')` or `source = 'appeal_decision'` | the published 18 appeal-decision DR (X13) |
| remedy_id | uuid | yes | | 18 remedy fulfilled by this row |
| effective_at | timestamptz | no | | |
| recorded_at, recorded_by | | | | |

Indexes: `ix_level_assignments__practitioner_id__field_id__effective_at`. Triggers: `level_assignments__append_only`; `level_assignments__direction_check` (`BEFORE INSERT`: `demotion` requires rank below previous and `source = 'appeal_decision'`; `promotion` requires rank above previous). PII: none direct.

#### record.current_levels

Projection of the latest assignment per practitioner and field. Class: projection (rebuilt from `level_assignments`). Scope: owner, staff, `app_system`; labs read level through `GetRecordSummary` only. Retention: `projection`.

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

Latest evaluation of the next level's criteria per practitioner and field (E-38 next-step card). Class: projection (overwritten by the evaluation job). Scope: owner, staff. Retention: `projection`.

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
| sla_clock_id | uuid | yes | | `SLA-PROMOTION` (v1; seeded by 26 from the `31` §9.7 catalogue, `35` R-136; §11 Q-8) |
| decision_due_on | date | yes | | |
| outcome | text | yes | ck in (`promoted`, `declined`); required when `decided` | |
| decline_reasons | jsonb | yes | required when `declined` | per unmet criterion: `{key, value, threshold, what_would_meet, reason_text_sha256}` |
| decided_dr_id | uuid | yes | | DR `LEVEL/promote` or `LEVEL/decline_promotion` (route `appeal`) |
| decided_at | timestamptz | yes | | |
| created_at, created_by, updated_at, updated_by, lock_version | | | | |

Indexes: `uq_promotion_applications__open` on `(practitioner_id, field_id, target_level_code)` where status not in (`decided`, `withdrawn`); `ix_promotion_applications__assigned_decider_user_id__status`.

#### record.record_settings

Per-practitioner Record defaults. Class: mutable aggregate. Scope: practitioner-private. Retention: `record_core`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | UK | |
| record_ref | text | no | UK, ck `^RC-[0-9A-HJKMNP-TV-Z]{6}$` | masthead Record ID |
| default_visibility | text | no | default `'private'`, ck in (`private`, `link`, `public`) | applied to new entries |
| public_sections | text[] | no | default `{masthead}` | subset of (`masthead`, `credentials`, `levels`, `engagements`, `review_outcomes`, `reference_letters`, `qualifications`) for `/r/<handle>`; masthead always |
| show_hours | bool | no | default false | Q-2.1, D-18 |
| show_review_summaries_publicly | bool | no | default false | D-18 default visibility of review summaries |
| hidden_credential_ids | uuid[] | no | default `{}` | verified credentials (11) the owner hides from shared views while 11 keeps using them for matching (D-18, 11 §11 Q-13) |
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

Per-entry (per lineage) visibility and display opt-ins. Class: mutable aggregate. Scope: practitioner-private. Retention: `record_core`.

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

Publication state of `/r/<handle>`. The handle string is owned by 11 (`profile.ClaimHandle`, uniqueness and format) and copied here on `profile.handle.claimed` (§11 Q-2). Class: mutable aggregate. Scope: public (through the resolver function), owner. Retention: `record_core`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | UK | |
| handle | text | no | UK (case-insensitive), ck `^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$` (mirrors 11's `ck_practitioners__handle`, so a valid 11 handle never dead-letters here; `35` R-014) | 3–30 chars as E-36 says; 11 owns the string and its uniqueness, 19 owns publication, indexability and redirects (§11 Q-2, Q-3 resolved by `35` R-014) |
| status | text | no | ck in (`enabled`, `disabled`, `released`) | §3.4 |
| is_indexable | bool | no | default false | Q-2.4, D-18: opt-in; otherwise `X-Robots-Tag: noindex` |
| previous_handles | text[] | no | default `{}` | 301 redirects for `record.handle_redirect_days` |
| enabled_at, disabled_at | timestamptz | yes | | |
| created_at, updated_at, lock_version | | | | |

#### record.share_links

Private links and PDF-only shares (E-36). The public profile is not a share link; it is the handle plus `public` visibilities. Class: mutable aggregate. Scope: owner; resolution through function. Retention: `ephemeral` (period for this target: 90 days after revoke or expiry; `35` R-121).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `shl` |
| practitioner_id | uuid | no | | |
| kind | text | no | ck in (`private_link`, `pdf_only`) | |
| token_sha256 | char(64) | no | UK | lookup key; the token is ≥ 128 bits random |
| token_ciphertext | bytea | no | | app-layer envelope encryption under the `KEK_SECRETS_V<n>` family (per-value DEK, AAD `record.share_links.token_ciphertext:<id>`; registered in `encryptedFields.ts`; `35` R-077, ADR-0017) so "Copy link" works later (`00` §14) |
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

Entries and letters included in a share link (fixed at creation; a new scope is a new link). Class: append-only. Scope: owner. Retention: `ephemeral` (deleted with the parent link).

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
| signing_key_ref | text | no | FK `platform.signing_keys(key_ref)` (kernel FK allowed by `35` R-021) | key with `purpose = 'record'` that signed this code (`35` R-079) |
| payload_schema_version | int | no | default 1 | |
| payload_sha256 | char(64) | no | | sha256 of the RFC 8785 canonical payload |
| payload_text_sha256 | char(64) | yes | | key into `record_texts` (payload JSON, erasable because it contains the name) |
| signature | bytea | no | | Ed25519 over the canonical payload bytes |
| fingerprint | text | no | | first 20 bytes of `sha256(signature)`, Crockford, grouped (shown on the verify page) |
| valid_at_issue_only | bool | no | default false | letters after account deletion: shown as "valid at issue" with the signer role only (provisional, `35` R-132; D-08, Q-2.5) |
| created_at, updated_at, lock_version | | | | |

Indexes: `ix_verify_codes__practitioner_id`, `ix_verify_codes__lineage_id`. Trigger: `verify_codes__terminal` (no change once `revoked` or `superseded`; signature columns immutable always).

#### record.signing_keys (removed, `35` R-079)

Removed. Record signing keys live in the kernel registry `platform.signing_keys` (26) with `purpose = 'record'` (one `active` key per purpose; statuses `active`, `retired`, `compromised`; `fingerprint_sha256`; DR ids). Private keys are held in Doppler as `RECORD_SIGNING_KEY_<key_ref>` and used only through 26's `ArtifactSigner.sign('record', canonicalPayload)`, which returns `{key_ref, signature}`. Publication is `/.well-known/pantheons-signing-keys.json`; `https://pantheonsai.com/r/keys.json` stays as a permanent filtered alias (`purpose = record`) because it is printed on PDFs. Retired keys stay published for verification (ADR-0018).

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

Daily counts of verify lookups per code and result, without IP or referrer (E-35/E-36 metrics). Class: projection (counter upserts). Scope: owner (own codes), staff aggregates. Retention: `record_core`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| verify_code_id | uuid | yes | FK | null for `not_found` |
| lookup_on | date | no | | UTC |
| result | text | no | ck in (`valid`, `revoked`, `superseded`, `unavailable`, `not_found`, `rate_limited`) | |
| lookup_count | int | no | default 0 | |

Unique `(verify_code_id, lookup_on, result)` (with a sentinel for null code).

### 2.3 Reporting views (Published Language for 20)

These names and grains match the canonical reporting-view catalogue in `34` §6.3 (`35` R-008). 20 reads them and never subscribes to `record.*` events (`35` R-033).

| View | Grain | Feeds |
|---|---|---|
| `record.rv_levels` | practitioner × field × current level (pseudonymous), time in level | M-08 "How many practitioners hold it" (n, suppression via 20), A-26 |
| `record.rv_promotions` | promotion application: level, mode, submitted, decided, outcome, within SLA, later reversed | E-38 metrics, C18 health |
| `record.rv_letters` | letter request: purpose, assigned, signed/declined, business days to sign | "median days to sign vs the 5-day promise" |
| `record.rv_sharing` | practitioner: has ≥ 1 active share link or public handle, revocations | share rate, revocation rate |
| `record.rv_verifications` | day × result counts | verifications per month, verify-code lookups per shared Record |
| `record.rv_descriptions` | engagement: description resolved at end (approved, lapsed, sector default) | C11 operational health |


## 3. State machines

Transitions use `where id = $1 and status = $expected` (`00_conventions.md` §8.5). "DR" means the command calls `standing.RecordDecision` in the same transaction (`18_standing_appeals.md` §4.1); "event" means an outbox row in the same transaction. Reason-code families used here: `LEVEL` and `RECORD` (18 §2.2 `reason_codes.family`).

### 3.1 Record entry (`record_entries.status`)

Engagement entries open as `in_progress` when the placement starts; qualification, level and letter entries are created `final` because their source fact is already decided.

```mermaid
stateDiagram-v2
  [*] --> in_progress : CreateRecordEntry [engagement, placement started]
  [*] --> final : CreateRecordEntry [qualification, level or letter] / verify code issued
  in_progress --> in_progress : RefreshEntryFacts [placement still running]
  in_progress --> final : FinaliseRecordEntry [placement ended] / facts frozen, verify code if description resolved
  final --> superseded : SupersedeRecordEntry [challenge outcome, description resolved, appeal remedy, data correction] / new version, old code superseded
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects (writes, events, DR, SLA clock, notifications) |
|---|---|---|---|---|
| — | `in_progress` | `CreateRecordEntry` (system, on `staffing.placement.started`) | no entry for `(placement, placement_id, 1)`; engagement has an effective description (sector default exists from `labs.engagement.opened`, else created now) | Entry v1 with `lineage_id = id`; `entry_visibilities` row from `record_settings.default_visibility` (an in-progress entry is never shown outside the owner view whatever its visibility); event `record.entry.created` (no notice: 22 has no notification type for it and is struck per `35` R-032; the E-15 tile reads `GetRecord`) |
| — | `final` | `CreateRecordEntry` (system, on `vetting.qualification_result.issued` with `outcome = qualified`, on a `level_assignments` insert, on `SignReferenceLetter`) | source exists and belongs to the practitioner; facts pass the per-type zod schema (no pay keys) | Entry `final`, `finalised_at`; `IssueVerifyCode` (§4.4); visibility row; events `record.entry.created`, `record.entry.finalised`. No DR: the source decision already has one (qualification result DR in 12, level DR here, letter DR here) |
| `in_progress` | `in_progress` | `RefreshEntryFacts` (system, debounced job) | entry `in_progress`; `lock_version` matches | Facts recomputed from upstream queries (§4.1); no event |
| `in_progress` | `final` | `FinaliseRecordEntry` (system, on `staffing.placement.ended`) | placement `ended`; facts computed in the handler before the transaction (sync queries to 13, 14, 15, 16) | Facts frozen; `ended_on`, `finalised_at`; `record_description_id` bound to the effective description; `description_state` = `resolved` if that description is `approved` (client or sector default with no proposal pending), else `pending_client`; verify code issued only when `resolved`; event `record.entry.finalised` (22 type `record.entry_finalised`, in-app only, p3, `35` R-045; 20 through `rv_descriptions`; E-40 "Your Record now includes …" reads `record.GetRecord`, so 14 does not subscribe, `35` R-065) |
| `final` | `superseded` | `SupersedeRecordEntry` (system on `quality.challenge.decided`, `record.description.*` resolution, named-credit change, `standing.appeal.decided` remedy; staff `data_correction`) | new facts differ from the frozen ones, or the bound description changed; `data_correction` needs `record:correct`, a source reference (ticket `TK-…` from E-54) and a second approver, and **re-derives** facts from upstream (no free-text facts) | New version (`version_no + 1`, same `lineage_id`, `supersedes_id`); old row `superseded`, `superseded_by_id`; DR `RECORD/supersede` (C11; `authorised_by_dr_id` = the challenge, appeal or description DR when system); old verify code `superseded` → new code; share links keep pointing at the lineage (they show the new version); event `record.entry.superseded` (18 fulfils `restore_record_entry`; no 22 notice: struck per `35` R-032, the owner sees the change on E-35) |

### 3.2 Record description (`record_descriptions.status`)

```mermaid
stateDiagram-v2
  [*] --> approved : CreateSectorDefault [engagement opened]
  [*] --> proposed : ProposeRecordDescription [delivery lead, lint passes]
  proposed --> approved : ApproveRecordDescription [lab member with record_descriptions approve] / DR
  proposed --> declined : DeclineRecordDescription [lab member, note] / DR
  proposed --> lapsed : lapse_record_descriptions job [approval_due_on passed]
  approved --> superseded : ProposeRecordDescription approved later, or named credit withdrawn / new version
  declined --> [*]
  lapsed --> [*]
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `approved` | `CreateSectorDefault` (system, on `labs.engagement.opened`) | none yet for the engagement | `kind = sector_default`, title from the template "Expert evaluation engagement, [sector]" (E-35 state) and the field label; `named_credit_allowed = false`; no DR (no practitioner effect yet) |
| — | `proposed` | `ProposeRecordDescription` (delivery lead) | engagement belongs to the tenant; title and scope note pass the lint (no client name unless `named_credit_allowed`, no item content, no banned words, length); `named_credit_allowed` only if 13 reports `lab_orgs.client_name_disclosure = 'permitted'` (D-74); no other `proposed` row for the engagement | `approval_due_on` = today + `C11.description_approval_business_days` (lab's business calendar); event `record.description.proposed` (22 type `record.description_approval_needed` to lab members holding `record_descriptions:approve`, action needed, resolved by `record.description.approved`/`.declined`/`.lapsed`; v1, `35` R-045, R-159) |
| `proposed` | `approved` | `ApproveRecordDescription` (lab member) | `app.has_lab_permission(lab_org_id, 'record_descriptions:approve')`; row still `proposed` | `decided_by_user_id`, `decided_at`; DR `RECORD/approve_description` (lab actor; C11, C13); previous effective row → `superseded`; event `record.description.approved`; every `final` entry bound to the engagement with a different description is superseded (§3.1); `pending_client` entries resolved |
| `proposed` | `declined` | `DeclineRecordDescription` (lab member) | same permission; `decline_note` 1–500 chars | DR `RECORD/decline_description`; event `record.description.declined` (A-07 delivery lead may propose again); entries stay on the sector default and become `resolved` (superseding version with a verify code) |
| `proposed` | `lapsed` | job `record.lapse_record_descriptions` | `approval_due_on` < today | No DR (no decision was made; the sector default simply remains); event `record.description.lapsed`; `pending_client` entries resolved on the sector default (E-35 "usually 5 business days") |
| `approved` | `superseded` | a later approval, or `WithdrawNamedCredit` (lab admin) | — | `WithdrawNamedCredit` is a new approved version with `named_credit_allowed = false` (DR `RECORD/approve_description`); entries showing the client name are superseded and the name disappears from shared views at once (C13) |

### 3.3 Share link (`share_links.status`)

```mermaid
stateDiagram-v2
  [*] --> active : CreateShareLink [scope not empty, sharing not paused]
  active --> revoked : RevokeShareLink [owner] or account deletion or pause rule
  active --> expired : expire_share_links job [expires_at passed] or view cap reached
  revoked --> [*]
  expired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `active` | `CreateShareLink` (owner) | ≥ 1 section or item; items are own `final` entries or own signed letters; `record_settings.pause_new_public_sharing = false` or every item predates the pause (E-35 "new entries" only); `pdf_only` → snapshot rendered first | Token generated (≥ 128 bits, base64url); `token_sha256`, `token_ciphertext`; items fixed; event `record.share_link.created` (analytics, 20) |
| `active` | `revoked` | `RevokeShareLink` (owner); system on `iam.account_deletion.completed` | — | `revoked_at`; the resolver returns "This link was withdrawn by its owner" with no details (C15); event `record.share_link.revoked`; edge cache purged for the link path |
| `active` | `expired` | job `record.expire_share_links`; the resolver on the view that reaches `max_views` | `expires_at` ≤ now, or `view_count` = `max_views` after this view | No event beyond analytics; the visitor sees the "expired" pattern |

### 3.4 Public handle (`public_handles.status`)

```mermaid
stateDiagram-v2
  [*] --> disabled : profile.handle.claimed / row created, not indexable
  disabled --> enabled : EnablePublicRecord [owner, at least masthead]
  enabled --> disabled : DisablePublicRecord [owner]
  enabled --> enabled : profile.handle.claimed [new handle] / old handle redirected
  disabled --> released : iam.account_deletion.completed
  enabled --> released : iam.account_deletion.completed
  released --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `disabled` | `profile.handle.claimed` (11) | — | Row with `is_indexable = false` (D-18, Q-2.4) |
| `disabled` | `enabled` | `EnablePublicRecord` (owner, E-36) | handle present; `public_sections` contains `masthead`; at least the masthead renders | `enabled_at`; event `record.public_handle.changed` (edge cache revalidation) |
| `enabled` | `disabled` | `DisablePublicRecord` (owner) | — | `/r/<handle>` returns the "not shared" page (no details); cache purged |
| `enabled`/`disabled` | same | `profile.handle.claimed` with a new handle | — | Old handle appended to `previous_handles` (301 for `record.handle_redirect_days`, then free in 11 only after that window); event `record.public_handle.changed` |
| any | `released` | `iam.account_deletion.completed` | — | `/r/<handle>` and previous handles return "Record no longer available at the owner's request" |

`SetIndexable` (owner) flips `is_indexable` without a state change; the page renders `X-Robots-Tag: noindex` and `<meta name="robots" content="noindex">` whenever it is false.

### 3.5 Promotion application (`promotion_applications.status`)

Application-based levels (`decision_mode = application`: Referee, Standards Author, Panel Lead; D-57). Automatic levels never create an application (§4.7).

```mermaid
stateDiagram-v2
  [*] --> submitted : ApplyForLevel [criteria met except calibration, no open application]
  submitted --> calibration_pending : RequestPromotionCalibration [requires_calibration] / 16 starts paid round
  submitted --> under_review : AssignPromotionDecider [no calibration needed] / SLA-PROMOTION starts
  calibration_pending --> under_review : quality.calibration_round.completed [calibrated] / decider assigned, clock starts
  calibration_pending --> under_review : quality.calibration_round.completed [below threshold, attempts exhausted] / human decides, result as evidence
  calibration_pending --> calibration_pending : StartAnotherCalibrationRound [retake allowed]
  under_review --> under_review : ReassignPromotionDecider [decider unavailable or conflicted]
  under_review --> decided : DecidePromotion [field-qualified human, reasons] / DR, level assignment if promoted
  submitted --> withdrawn : WithdrawPromotionApplication [owner]
  calibration_pending --> withdrawn : WithdrawPromotionApplication [owner]
  under_review --> withdrawn : WithdrawPromotionApplication [owner] / clock stopped
  decided --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `submitted` | `ApplyForLevel` (practitioner, E-38) | target is the next rank in that field; published criteria version for the target has `decision_mode = application`; `level_progress.all_met` for every criterion except `quality.calibration_passed`; no open application for `(practitioner, field, target)`; no active restriction with scope `account` (an `account` restriction keeps the practitioner in the limited shell, D-04) | `criteria_snapshot` = current `level_progress.criteria_results`; event `record.promotion.submitted` with `requires_calibration` (16 starts the calibration round, `35` R-058; A-12 reads `ListPromotionQueue`; 22 and 25 struck per `35` R-032, R-035) |
| `submitted` | `calibration_pending` | `RequestPromotionCalibration` (system, same transaction as submit) | `requires_calibration` | Sets `calibration_pending` only; no cross-module command (`03` §2.6 rule 3). 16 consumes `record.promotion.submitted` with `requires_calibration = true` and runs `StartCalibrationRound(purpose = referee_calibration)` for the field (`35` R-058); `calibration_round_id` is stored from `quality.calibration_round.completed` (correlated by `promotion_application_id`); the round is paid work (C1, 15 issues briefs, 17 prices them) |
| `calibration_pending` | `under_review` | `quality.calibration_round.completed` | `outcome = calibrated`, round id matches | `AssignPromotionDecider`; `StartClock SLA-PROMOTION` (target `C18.promotion_decision_business_days`, §11 Q-8); `decision_due_on`; S-message "With [role], decision by [date]" |
| `calibration_pending` | `calibration_pending` | `StartAnotherCalibrationRound` (practitioner) | last round `below_threshold`; rounds used < `C18.promotion_calibration_attempts_max` | Event `record.promotion.submitted` re-emitted with `requires_calibration` and `attempt_no` (16 starts the next round, `35` R-058) |
| `calibration_pending` | `under_review` | `quality.calibration_round.completed` | `below_threshold` and attempts exhausted | The system never declines (X6, C8 style): the application goes to the decider with the calibration result as evidence, and only a human may decline; clock starts as above. Test `record.no_automated_promotion_decline` |
| `submitted` | `under_review` | `AssignPromotionDecider` | not `requires_calibration` | as above |
| `under_review` | `under_review` | `ReassignPromotionDecider` (system on staff access end, new conflict, or `qa_lead`) | — | New decider; clock continues |
| `under_review` | `decided` | `DecidePromotion` | actor = assigned decider; actor satisfies `decider_rule` in the field or its taxonomy parent (C10); actor ≠ applicant; not in the applicant's referral or declared-conflict set; outcome `declined` needs `decline_reasons` for every unmet or contested criterion with "what would meet it" (E-38 "reasons either way"); `promoted` needs every criterion met at decision time (re-evaluated in the command) | DR `LEVEL/promote` (C18, C10) or `LEVEL/decline_promotion` (C18, C10, C8; review route `appeal`, 18 subject `level_change`); `StopClock`; on promote: `level_assignments` row (direction `promotion`, source `promotion_decision`), `current_levels` updated, level Record entry created `final`; events `record.promotion.decided`, `record.level.changed` (16 proposes Referee qualification; 14 features; 18 history; 22 `record.level_changed`; 17 reads the level at accrual through `GetLevel` and does not subscribe, `35` R-046) |
| `submitted`/`calibration_pending`/`under_review` | `withdrawn` | `WithdrawPromotionApplication` (owner) | not `decided` | `StopClock` if running; calibration round already paid stays paid; event `record.promotion.withdrawn` |

A declined application is closed; a new application needs the criteria met again under the then-published version (time-in-level and calibration results carry over within their windows).

### 3.6 Verify code (`verify_codes.status`)

```mermaid
stateDiagram-v2
  [*] --> valid : IssueVerifyCode [target final or signed, description resolved] / Ed25519 signature
  valid --> superseded : SupersedeRecordEntry / pointer to new code
  valid --> revoked : RevokeVerifyCode [owner withdrew, account deleted, issued in error]
  revoked --> [*]
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `valid` | `IssueVerifyCode` (internal, inside `CreateRecordEntry`, `FinaliseRecordEntry`, `SupersedeRecordEntry`, `SignReferenceLetter`, snapshot render) | target is a `final` entry with `description_state = resolved`, a `signed` letter or a `rendered` non-MVP snapshot; one `active` signing key | Random 45-bit code, retried on collision; canonical payload signed (§4.4); payload text stored in `record_texts` (`verify_payload`); no event (audit only) |
| `valid` | `superseded` | `SupersedeRecordEntry` | target entry superseded | `superseded_by_id`, `status_changed_at`; the verify page shows the current version and "Updated on [date]; earlier version superseded" |
| `valid` | `revoked` | `RevokeVerifyCode` (owner for a PDF snapshot code; system on account deletion; staff `issued_in_error` with DR `RECORD/revoke_code`, two-person) | owners cannot revoke entry or letter codes one by one (they control exposure with visibility and links; a code proves a fact rather than shares it) | `revoked_reason`, `status_changed_at`; the verify page shows the honest revoked state without facts |

Account deletion turns letter codes into `valid_at_issue_only = true` ("valid at issue", signer role only) instead of revoking them; the policy is provisional until D-08 (§4.9, §11 Q-4 resolved by `35` R-132).

### 3.7 Reference letter request (`reference_letter_requests.status`)

```mermaid
stateDiagram-v2
  [*] --> unassigned : RequestReferenceLetter [eligible, coverage valid]
  unassigned --> with_signer : AssignLetterSigner [eligible signer found]
  with_signer --> drafting : OpenLetterDraft [assigned signer]
  with_signer --> with_signer : ReassignLetterSigner [signer unavailable or past sign_by_on]
  drafting --> with_signer : ReassignLetterSigner
  drafting --> signed : SignReferenceLetter [claims trace to entries] / DR, letter entry, verify code
  with_signer --> declined : DeclineReferenceLetter [reason code, text, alternative] / DR
  drafting --> declined : DeclineReferenceLetter / DR
  unassigned --> withdrawn : WithdrawLetterRequest [owner]
  with_signer --> withdrawn : WithdrawLetterRequest [owner]
  drafting --> withdrawn : WithdrawLetterRequest [owner]
  signed --> [*]
  declined --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `unassigned` | `RequestReferenceLetter` (practitioner, E-37) | eligible: ≥ 1 `final` engagement entry, or `record.letter_min_active_days` since admission (E-37 "or 3 months active"); `covered_lineage_ids` are own `final` engagement or level entries in `field_id`; ≤ `record.letter_open_requests_max` open requests; texts within limits | Request + texts (`record_texts`); a `reference_letters` row `draft` with the generated body (`GenerateLetterDraft`, §4.6) is created in the same transaction; event `record.letter.requested` |
| `unassigned` | `with_signer` | `AssignLetterSigner` (system, subscriber of `record.letter.requested`; job retry) | candidate holds `panel_lead` (preferred) or a level of rank ≥ `referee` in the field or its taxonomy parent (D-57, Q-2.6), is not the practitioner, has no declared conflict, no active `referee`/`account` restriction, load < `record.letter_signer_max_open`; least-loaded first | `signer_user_id`, `signer_assigned_at`, `sign_by_on` = + `C11.letter_sign_business_days`; event `record.letter.signer_assigned` (22 sends the signer `record.letter_signer_task`, v1, integration round 2; the signer also sees the task on E-45 and the practitioner sees "With [name], [field] Panel Lead" on E-37) |
| `with_signer` | `drafting` | `OpenLetterDraft` (signer) | actor = assigned signer | Signer may now edit `draft_body`; practitioner sees "Drafting" |
| `with_signer`/`drafting` | `with_signer` | `ReassignLetterSigner` (system at `sign_by_on` + `record.letter_reassign_grace_business_days`, on signer restriction or access end; `qa_lead`) | another eligible signer exists, else stays and alerts | `reassignment_count + 1`; draft body reset to the generated draft (no previous signer text carries over); practitioner told who (E-37 "Signer unavailable") |
| `drafting` | `signed` | `SignReferenceLetter` (signer) | §4.6 guards: body passes the claim tracer (every factual sentence maps to a `claims` row whose entry version is still `final` or whose lineage's current version supports it), banned-word lint, typed signature equals the signer's verified professional name (D-69) | Body moved to `record_texts`, `body_sha256`; `draft_body` nulled; letter `signed`; DR `RECORD/sign_letter` (signer practitioner actor; C11, C10); `reference_letter` entry created `final`, private (E-37 "private by default"); verify code; PDF render queued; event `record.letter.signed` (22 `record.letter_update`; 17 accrues the signer's fixed paid unit, v1, `35` R-111) |
| `with_signer`/`drafting` | `declined` | `DeclineReferenceLetter` (signer) | `decline_reason_code` + text ≥ 1 sentence + `alternative_offered` (E-37 "always with a reason, plus an alternative") | DR `RECORD/decline_letter` (C11; review route `support` because no right is removed; the practitioner may request again or take the alternative); event `record.letter.declined` (22 `record.letter_update`; 17 accrues the signer's fixed paid unit, v1, `35` R-111) |
| `unassigned`/`with_signer`/`drafting` | `withdrawn` | `WithdrawLetterRequest` (owner) | — | Draft deleted; event `record.letter.withdrawn` (audit/analytics only) |

### 3.8 Reference letter (`reference_letters.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : GenerateLetterDraft [request created or signer reassigned]
  draft --> draft : SaveLetterDraft [assigned signer, lock_version matches]
  draft --> signed : SignReferenceLetter / body frozen, DR
  signed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — / `draft` | `draft` | `GenerateLetterDraft` (system), `SaveLetterDraft` (signer) | template version current; every generated sentence carries its claim key | Working copy only; no event |
| `draft` | `signed` | `SignReferenceLetter` | §3.7 | Trigger `reference_letters__freeze`; a signed letter is never edited; a mistake is handled by a new request and the old letter's entry superseded (`data_correction`) |

### 3.9 Level criteria version (`level_criteria_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : DraftLevelCriteria [data_owner]
  draft --> draft : SaveLevelCriteria
  draft --> published : PublishLevelCriteria [data_owner and finance_approver, pay step resolves in 17] / DR LEVEL/publish_criteria
  published --> superseded : PublishLevelCriteria [next version of same level] / DR
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `draft` | `DraftLevelCriteria` | `levels:configure` | Copy of the published version |
| `draft` | `published` | `PublishLevelCriteria` | two different approvers (`data_owner` actor, `finance_approver` second, C17/C18); every criterion `source` is in the registry and computable; thresholds have `min_n`; `decision_mode` per D-57 (`automatic` only for `senior_practitioner`); `decider_rule` set for `application`; `pay_step_key` resolves to a published 17 rate card at this level (`pay.GetPublicPaySheet`); `effective_from` ≥ now; copy lint (A-30) | DR `LEVEL/publish_criteria`; previous version `superseded`; event `record.criteria.published` (own evaluation only; M-08 reads `GetLevelLadder` at request time, so 23 and 20 are struck per `35` R-032, R-033); `level_progress` re-evaluated by the next job run; in-flight applications keep the version they applied under (grandfathered) |

### 3.10 Record snapshot (`record_snapshots.render_status`)

```mermaid
stateDiagram-v2
  [*] --> queued : RequestRecordPdf [owner, scope not empty]
  queued --> rendered : render_record_pdf job / file stored, verify code unless MVP basic
  queued --> failed : renderer failed after retries / owner told, HTML stays canonical
  rendered --> [*]
  failed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `queued` | `RequestRecordPdf` (owner, E-35, E-36 "PDF only") | scope references own final entries and signed letters only | Row; event `record.snapshot.requested` (job) |
| `queued` | `rendered` | job `record.render_record_pdf` | file scanned and registered (`platform.RegisterUpload`/`FinaliseUpload`) | `file_id`; `IssueVerifyCode` (target `record_snapshot`) unless `is_mvp_basic`; QR encodes `/r/verify/<code>` |
| `queued` | `failed` | job after `record.pdf_render_max_attempts` | — | Owner sees "PDF couldn't be prepared, try again" (renderer is 26's `PdfRenderer` port, `35` R-152) |

### 3.11 Level per practitioner and field (`current_levels.level_code`, projection of `level_assignments`)

`level_assignments` is append-only and has no status; the projection's allowed moves are the ladder's:

```mermaid
stateDiagram-v2
  [*] --> practitioner : panel admission / LEVEL initial
  practitioner --> senior_practitioner : PromoteLevel automatic / LEVEL promote_auto
  senior_practitioner --> referee : DecidePromotion promoted / LEVEL promote
  referee --> standards_author : DecidePromotion promoted
  standards_author --> panel_lead : DecidePromotion promoted
  senior_practitioner --> practitioner : ApplyLevelChangeFromAppeal [published 18 effect]
  referee --> senior_practitioner : ApplyLevelChangeFromAppeal [published 18 effect]
  standards_author --> referee : ApplyLevelChangeFromAppeal [published 18 effect]
  panel_lead --> standards_author : ApplyLevelChangeFromAppeal [published 18 effect]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `practitioner` | `AssignInitialLevel` (system, on `staffing.panel_membership.admitted`) | no assignment yet in that field | Row `initial`/`panel_admission`; DR `LEVEL/initial` (favourable system action, C18); level entry `final`; event `record.level.changed` |
| rank n | rank n+1 | `PromoteLevel` (system, automatic levels) or `DecidePromotion` (human) | §3.5, §4.7; one rank at a time | Row `promotion`; DR; entry; event `record.level.changed` |
| rank n | any lower rank | `ApplyLevelChangeFromAppeal` (system, on `standing.appeal.decided`) | **only path down** (X13, C18): remedy `effect_type = level_change` with `direction = confirmed_effect` on a `published` appeal decision; `authorised_by_dr_id` = that decision's DR, verified through `standing.GetDecisionRecord` (action `REVIEW/decide_appeal`, subject practitioner matches, remedy params name this field and level) | Row `demotion`/`appeal_decision` with `remedy_id`; DR `LEVEL/apply_from_appeal`; entry; event `record.level.changed` carrying `remedy_id` (18 marks the remedy fulfilled; 16 lapses Referee qualification) |
| lower rank | restored rank | `ApplyLevelChangeFromAppeal` | remedy `restore_level` (overturned) | Row `restoration`; otherwise as above |
| rank n | rank n+1 | `ApplyLevelChangeFromAppeal` | remedy `restore_level` whose subject is a declined promotion (overturned decline) | Row `promotion` with `source = appeal_decision`, `authorised_by_dr_id` |

Trigger `level_assignments__direction_check` enforces the rank arithmetic; a `demotion` row without `source = 'appeal_decision'` and a non-null `authorised_by_dr_id` cannot be inserted by any role (`record.level_lowered_only_via_appeal_effect`).

## 4. Key workflows

Participants: `REC` this module; `PRF` 11; `VET` 12; `LAB` 13; `STF` 14; `WRK` 15; `QUA` 16; `PAY` 17; `STD` 18; `LED` 20; `COM` 22; `CNT` 23; `IAM` 10; `PLT` 26 (files, clocks, parameters, outbox relay); `OB` the outbox. A shaded `rect` marks one database transaction. Queries marked `*` were missing from the owning module's public surface and are added there by `35` R-070 (§11 Q-9 resolved).

### 4.1 Engagement entry: from placement start to a verifiable, NDA-safe entry

```mermaid
sequenceDiagram
  participant LAB as LAB 13
  participant STF as STF 14
  participant OB as Outbox
  participant REC as REC
  participant Q as Sync queries LAB STF WRK QUA
  participant PLT as PLT files
  LAB->>OB: labs.engagement.opened
  OB-->>REC: CreateSectorDefault description
  STF->>OB: staffing.placement.started
  OB-->>REC: onPlacementStarted
  rect rgb(235, 240, 250)
  note over REC: one transaction
  REC->>REC: CreateRecordEntry engagement in_progress, visibility row
  REC->>OB: record.entry.created
  end
  STF->>OB: staffing.placement.ended
  OB-->>REC: onPlacementEnded
  REC->>Q: GetPlacementSummary, GetEngagementTerms, GetEngagementTimeStats, GetRecordReviewFacts
  Q-->>REC: role, dates, end kind, notice days, sector, Standard versions, hours, briefs accepted, agreement with n, challenges
  rect rgb(235, 240, 250)
  note over REC: one transaction
  REC->>REC: FinaliseRecordEntry, bind effective description, freeze facts
  alt description approved or sector default only
    REC->>REC: IssueVerifyCode, sign canonical payload
  else client proposal pending
    REC->>REC: description_state pending_client, no code yet
  end
  REC->>OB: record.entry.finalised
  end
  STF->>REC: E-40 reads GetRecord for Your Record now includes
```

1. **Default description first.** On `labs.engagement.opened` the module creates an `approved` `sector_default` description for the engagement ("Expert evaluation engagement, [sector]" with the field label), so no entry is ever without an NDA-safe title (C11, C13).
2. **Start.** `staffing.placement.started` creates the `in_progress` entry (idempotent on `(placement, placement_id, 1)`). The owner sees it on E-35 in `notice` style "In progress · started 3 Sep"; it is never shareable and no code exists (E-35 state).
3. **Facts while running.** `quality.review.approved`, `quality.challenge.decided`, `staffing.placement.extended` and a nightly sweep enqueue `record.refresh_entry_facts` (debounced per entry by `record.fact_refresh_debounce_minutes`) so the owner view stays current. Events carry IDs only; the job re-reads facts through the owners' queries (`00` §9.1 `pii` rule).
4. **End.** On `staffing.placement.ended` the handler gathers facts **before** opening the transaction (no external calls inside, `00` §10): role and dates from `staffing.GetPlacementSummary`*; sector code, Standard version labels from `labs.GetEngagementTerms`; hours and accepted briefs from `work.GetEngagementTimeStats`; Referee agreement (bps with n), challenges upheld and reversed from `quality.GetRecordReviewFacts`*. Then it finalises in one transaction. The outcome is a neutral category mapped from 14's `end_kind` (`completed_as_planned`, `ended_early_by_client_with_notice`, `ended_by_practitioner`, `ended_with_wind_down`); a C4-upheld performance ending adds `ended_after_review`, which renders only on the owner view and only if `show_outcome_reason` is on (Q-2.2, D-18).
5. **Description resolution.** If a client proposal is pending, the entry is `final` with `description_state = pending_client` and renders the sector default with "Description awaiting client approval (usually [N] business days)". Approval, decline or lapse supersedes it into a `resolved` version that gets a code (§3.1, §3.2).
6. **Failure paths.** A sync query unavailable → the handler fails and the outbox retries with backoff; after N attempts the receipt is `dead`, ops is alerted, and the nightly `record.finalise_sweep` retries every `in_progress` entry whose placement is `ended`. The entry never finalises with partial facts. Facts failing the zod schema (for example a pay key) → `internal` error and alert; nothing is written.

### 4.2 Record description and named credit (client approval, C11, C13)

```mermaid
sequenceDiagram
  participant DL as Delivery lead
  participant REC as REC
  participant LAB as LAB queries
  participant LM as Lab member with approve permission
  participant STD as STD RecordDecision
  participant OB as Outbox
  participant COM as COM
  DL->>REC: ProposeRecordDescription title, scope note, named credit
  REC->>LAB: GetEngagementTerms and client name disclosure state
  REC->>REC: lint title and note, named credit only if disclosure permitted
  REC->>OB: record.description.proposed
  OB-->>COM: notify lab approvers
  alt approves within approval window
    LM->>REC: ApproveRecordDescription
    rect rgb(235, 240, 250)
    note over REC,OB: one transaction
    REC->>STD: RecordDecision RECORD approve_description, lab actor
    REC->>REC: previous description superseded, affected entries superseded, new codes
    REC->>OB: record.description.approved, record.entry.superseded
    end
  else declines with note
    LM->>REC: DeclineRecordDescription
    REC->>STD: RecordDecision RECORD decline_description
    REC->>OB: record.description.declined
  else no answer by approval_due_on
    REC->>REC: lapse_record_descriptions job, sector default stays
    REC->>OB: record.description.lapsed
  end
```

1. The proposal is drafted by the delivery lead (A-07 project control room, contributes) under the SOW's Record clause (L-03, Q-2.3). The lint rejects client names when named credit is off, item or prompt content, the banned-word list and claims that cannot be checked ("best", "top").
2. Named credit needs both sides (C13): the lab's org-level disclosure must be `permitted` with a permission file (13, D-74), **and** this description must carry `named_credit_allowed`; the practitioner then opts in per entry (`SetEntryVisibility.show_client_name`). Any of the three switched off removes the name from every shared view at once.
3. Approval is a consequential decision about the practitioner's Record by a lab member, so it is a DR with a lab actor (18 allows lab DRs). Lab approvers act from the lab portal: an "Action needed" row on L-01 and an L-04 "Record descriptions" panel (approve, edit, decline) backed by `ApproveRecordDescription`, with the email link from 22's `record.description_approval_needed`; the SOW Record clause defaults to "approve within `record.description_approval_business_days`, else sector-only", and 13's `labs.GetEngagementTerms` exposes `client_name_disclosure` (v1; §11 Q-5 resolved by `35` R-159).
4. Lapse is not a decision: the sector default simply remains. The `rv_descriptions` view counts approved vs lapsed at engagement end (C11 operational health, E-35 metric).

### 4.3 Sharing: visibility, private links, public page and PDF (E-35, E-36)

```mermaid
flowchart TB
  O["Owner on E-35 or E-36"] --> V["SetEntryVisibility<br/>private, link or public per lineage"]
  O --> H["EnablePublicRecord<br/>handle from 11, sections, indexable opt-in"]
  O --> L["CreateShareLink<br/>private link or PDF only, expiry, view cap"]
  O --> P["RequestRecordPdf<br/>snapshot of selected scope"]
  V --> G{"Pause rule<br/>authenticity review open?"}
  G -->|"yes and entry created after pause"| X["Refused for new entries<br/>RECORD.VISIBILITY_PAUSED"]
  G -->|"no"| OK["Saved, live preview updates"]
  H --> PUB["/r/handle<br/>public sections plus entries with visibility public"]
  L --> LINK["/r/s/token<br/>fixed items, any visibility except private in progress"]
  P --> PDF["PDF in record-documents bucket<br/>verify code and QR"]
  PUB --> VER["/r/verify/code"]
  LINK --> VER
  PDF --> VER
```

1. **Visibility** is per lineage, so a superseding version inherits it. `public` entries appear on `/r/<handle>` when the handle is `enabled`; `link` entries appear only through share links that include them; `private` entries appear nowhere outside the owner view (C15 default `private`). `show_client_name` is refused unless the bound description has `named_credit_allowed` (`RECORD.NAMED_CREDIT_NOT_PERMITTED`).
2. **Public page** (`/r/<handle>`, D-66 candidate). Server-rendered, no JavaScript needed, through `GetPublicRecord`, which runs as `anon` via the `security definer` function `record.public_record(handle)`; it returns only `public_sections`, `public` entries (current versions), signed letters marked public, credentials from `profile.ListRecordCredentials`* minus `hidden_credential_ids`, and the masthead (name as verified, D-69 professional name if set; current headline level; fields). Pay never appears (P4). Response headers: `X-Robots-Tag: noindex` unless `is_indexable`; `Cache-Control` short with tag-based revalidation on `record.public_handle.changed`, `record.entry.*` and visibility changes. Footer: "This Record is issued by Pantheons AI. Each entry can be verified at …" with the as-of date; one quiet link to M-09.
3. **Private links** (`/r/s/<token>`, D-66 candidate). The resolver hashes the token, finds an `active` link, increments `view_count` (and expires it on reaching `max_views`), and renders the fixed items at their current versions. Revoked and expired links render the same minimal page with no name or facts (`record.revoked_link_leaks_nothing`). Owners can copy an existing link later because the token is kept encrypted (`token_ciphertext`, envelope-encrypted under `KEK_SECRETS_V<n>` held in Doppler, `00` §14, `35` R-077).
4. **PDF** snapshots are rendered from the same HTML as the public page through 26's `PdfRenderer` port (Cloudflare Browser Rendering, fallback `pdf-lib`; HTML canonical, `35` R-152) (tagged PDF, print stylesheet, E-35 accessibility), stored at `p/<practitioner_id>/record/snapshots/<id>.pdf`, and carry their own verify code and a QR with the URL printed beside it (E-36 accessibility). The MVP subset (E-35 "MVP subset") renders `is_mvp_basic` PDFs without codes.
5. **Pause rule.** While an account review with `pauses_new_record_sharing` is open (an authenticity concern, E-35 state), `record_settings.pause_new_public_sharing` is true: entries finalised after the pause cannot become `link` or `public`, and new links cannot include them; existing shares stay as they were, and the owner view says exactly that. Levels are never hidden or withdrawn by the pause (C18).

### 4.4 Verify codes: issue, sign and look up

```mermaid
sequenceDiagram
  participant V as Visitor or employer
  participant EDGE as Edge rate limit and Turnstile
  participant WEB as Verify page or M-09 tool
  participant FN as record.verify_code function
  participant KEYS as keys.json
  V->>EDGE: GET /r/verify/R7K-2QM-9XD
  EDGE->>EDGE: per-IP limit, Turnstile after repeated misses
  alt over limit
    EDGE-->>V: 429 with retry time
  else allowed
    EDGE->>WEB: request
    WEB->>FN: normalise code, uppercase, strip dashes, map I L O
    FN->>FN: lookup by code, count by day and result
    FN-->>WEB: state and facts as allowed by state
    WEB-->>V: valid, superseded, revoked, unavailable or not found
  end
  V->>KEYS: optional offline check of signature with published key
```

**Issuing** (inside the owning transaction):
1. Draw 45 random bits (`crypto.getRandomValues`), encode 9 Crockford characters; insert with the unique index; retry on collision (expected never at our volume).
2. Build the canonical payload (zod `VerifyPayloadV1`, serialised with RFC 8785 JCS): `{v:1, code, issuer:"pantheonsai.com", key_ref, target_type, target_id (typed ID), lineage_id, version_no, record_ref, holder_name (verified name at issue), issued_at, facts}`; `facts` is the public rendering of the entry (title, sector, dates, role, outcome category, Standard versions, review summary if shown) or, for a letter, `{signer_name, signer_role_label, signed_on, purpose, body_sha256}`, or, for a snapshot, `{entry_count, letter_count, as_of, entry_codes[]}` (M-09 "entries count, last updated"). No pay, no hours unless `show_hours`, no client name unless permitted and opted in.
3. Sign through 26's `ArtifactSigner.sign('record', canonicalPayload)`, which uses the `active` key of purpose `record` in `platform.signing_keys` and returns `{key_ref, signature}` (WebCrypto Ed25519 in the Worker; the private key `RECORD_SIGNING_KEY_<key_ref>` is a Workers secret from Doppler, never in the database or logs; `35` R-079). Store `signing_key_ref`, `payload_sha256`, `signature`, `fingerprint` and the payload text in `record_texts` (erasable because it contains the name).

**Looking up** (`VerifyCode`, public):
1. Input is normalised (`00` §3.3: case-insensitive; `I`→`1`, `L`→`1`, `O`→`0`); a malformed code returns `not_found` without a database hit.
2. `record.verify_code(code)` (`security definer`, `stable` except the counter upsert into `verify_lookup_counts`) returns one of: `valid` (holder name, facts, issued date, issuer, fingerprint with a collapsible "What is this?"); `superseded` (the current version's facts and "Updated on [date]; earlier version superseded", E-36); `revoked` ("This record was withdrawn from sharing by its holder", no facts); `unavailable` ("Record no longer available at the owner's request" after deletion, or "Reference letter issued [date], valid at issue" for letters under D-08, §4.9); `not_found` ("We couldn't find this code. Check for typos (codes look like R7K-2QM-9XD)").
3. Entry visibility does **not** gate verification: a code is a proof the holder chose to hand out; it shows only the signed facts, never other entries. `private` entries still get codes so the owner can use them selectively (E-35 shows the code on every final entry).
4. Rate limits: the Workers Rate Limiting binding allows `record.verify_rate_limit_per_minute` lookups per IP (IP not stored); after `record.verify_turnstile_after_misses` consecutive `not_found` results the page requires Turnstile. A 45-bit space at these limits makes enumeration impractical.
5. **Offline check.** `https://pantheonsai.com/r/keys.json` is the permanent filtered alias (`purpose = record`) of `/.well-known/pantheons-signing-keys.json` and lists every record-purpose row of `platform.signing_keys` (active, retired and compromised, with status; `35` R-079); a third party can verify the signature over the JCS payload returned by `GET /r/verify/<code>.json`. A `compromised` key triggers §4.11.

### 4.5 Corrections: challenge outcomes, appeal remedies and data corrections

```mermaid
sequenceDiagram
  participant QUA as QUA 16
  participant STD as STD 18
  participant OB as Outbox
  participant REC as REC
  participant Q as Sync queries
  QUA->>OB: quality.challenge.submitted
  OB-->>REC: set under_review_note on affected entry and progress
  QUA->>OB: quality.challenge.decided
  OB-->>REC: onChallengeDecided
  REC->>Q: GetRecordReviewFacts for the engagement
  rect rgb(235, 240, 250)
  note over REC: one transaction
  alt facts changed
    REC->>REC: SupersedeRecordEntry challenge_outcome, new code
    REC->>OB: record.entry.superseded
  else unchanged
    REC->>REC: clear under_review_note only
  end
  end
  STD->>OB: standing.appeal.decided with remedies
  OB-->>REC: restore_record_entry or level effects
  REC->>REC: RestoreRecordEntry or ApplyLevelChangeFromAppeal
  REC->>OB: record.entry.superseded or record.level.changed with remedy_id
  OB-->>STD: remedy fulfilled
```

1. An open challenge on a review that feeds an entry's agreement figure marks the entry and `level_progress` with `under_review_note = challenge_open` (E-35 "Under review: may change" in `review` blue). Challenge outcomes can only move work towards acceptance (16 §1.3 C5), so a superseding entry never looks worse because of a challenge.
2. `RestoreRecordEntry` (18 remedy `restore_record_entry` or `remove_review_from_record`): re-derives facts excluding the review or reason named in the remedy and supersedes with reason `appeal_remedy`, `authorised_by_dr_id` = the appeal decision DR, and the `remedy_id` copied into `record.entry.superseded` so 18 marks the remedy fulfilled.
3. **Data correction** (E-35 "Something's wrong on my Record" → E-54 ticket): support confirms the upstream fact was wrong and fixed at its source (e.g. 14 corrected an end date); a staff member with `record:correct` runs `SupersedeRecordEntry` (`data_correction`) which **re-derives** facts from the sources, with a second approver (`qa_lead` or `delivery_lead`) and DR `RECORD/supersede`. There is no field-level edit path (C11 "written from facts, never typed by staff").
4. Every supersession issues a new code and marks the old one `superseded`; links and the public page follow the lineage; a PDF snapshot is **not** re-rendered (it stays a dated document whose code now reports "superseded" for the changed entry via the snapshot payload's `entry_codes`).

### 4.6 Reference letters (E-37, letter view)

```mermaid
sequenceDiagram
  participant P as Practitioner
  participant REC as REC
  participant OB as Outbox
  participant S as Signer Panel Lead or Referee
  participant STD as STD RecordDecision
  participant COM as COM
  participant PLT as PLT renderer and files
  P->>REC: RequestReferenceLetter purpose, coverage, emphasis, note
  rect rgb(235, 240, 250)
  note over REC,OB: one transaction
  REC->>REC: eligibility, coverage are own final entries
  REC->>REC: GenerateLetterDraft from Record facts, claims list
  REC->>OB: record.letter.requested
  end
  OB-->>REC: AssignLetterSigner, least loaded eligible signer
  REC->>OB: record.letter.signer_assigned
  note over REC,COM: no 22 notice for signer assignment, E-37 and E-45 show it
  S->>REC: OpenLetterDraft, SaveLetterDraft
  alt signs
    S->>REC: SignReferenceLetter typed signature
    rect rgb(235, 240, 250)
    note over REC,OB: one transaction
    REC->>REC: claim tracer, lint, freeze body
    REC->>STD: RecordDecision RECORD sign_letter
    REC->>REC: letter entry final and private, verify code
    REC->>OB: record.letter.signed
    end
    OB-->>REC: render_letter_pdf job
    REC->>PLT: PdfRenderer renders letter PDF from HTML
    OB-->>COM: record.letter_update notice
  else declines
    S->>REC: DeclineReferenceLetter reason, text, alternative
    REC->>STD: RecordDecision RECORD decline_letter
    REC->>OB: record.letter.declined
  else no action by sign_by_on plus grace
    REC->>REC: ReassignLetterSigner, practitioner told who
  end
```

1. **Draft from facts only (P2).** `GenerateLetterDraft` uses a deterministic, versioned template (no LLM): one paragraph per covered entry built from its frozen facts, the purpose-specific opening, and a closing sentence that states the signer's basis ("I have not reviewed every brief personally; this letter relies on Referee records kept by Pantheons AI", Q-2.6, D-57). Every factual sentence carries a `claim_key` → entry version in `claims`; E-37 step 3 renders each claim as a link to its entry. The practitioner cannot edit the text; they may add a note to the signer.
2. **Signer.** Eligibility is checked at assignment and again at signing (level in field from `current_levels`; no active `referee`/`account` restriction via `standing.GetActiveRestrictions`; no declared conflict via `iam.ListDeclaredConflicts`*). A signer is shown with name, level and field (D-40 allows names for non-T&S roles).
3. **Signer edits** are free text but pass the claim tracer: any sentence with a number, date, client or engagement reference must map to a claim; sentences of opinion are allowed and are marked as the signer's in the claims list (`claim_key = signer_opinion`). An edit that names a client is refused unless the covered entry allows named credit and the owner opted in.
4. **Signing** freezes the body, records DR `RECORD/sign_letter`, creates the `reference_letter` Record entry (`private`), issues the letter's verify code, and queues the PDF (letter view is HTML first, E-37 accessibility). The signer's typed name must equal their verified professional name (ADR-0006 in-house typed signature).
5. **Decline** always has a reason code, a sentence and an alternative (`sector_only_letter` regenerates a draft limited to sector facts for a new request; `other_signer` reassigns). The practitioner may request again; a decline removes no right, so its review route is support (E-54), not an appeal.
6. **Paid work.** Drafting and signing is professional time (C1): a fixed paid unit through a 17 rate card (`pay_subject = reference_letter`, no work session), accrued by 17 from `record.letter.signed` and `record.letter.declined` (v1; §11 Q-6 resolved by `35` R-111). No letter workflow step is unpaid for the signer.

### 4.7 Level criteria evaluation and automatic promotion (Senior Practitioner)

```mermaid
flowchart TB
  CRON["record.evaluate_level_criteria<br/>nightly 05:10 UTC, plus on relevant events"] --> LOAD["For each practitioner and field below top level<br/>published criteria for next rank"]
  LOAD --> SRC["Collect criterion values<br/>QUA accepted briefs, agreement, calibration<br/>WRK training completed<br/>own time in level, completed engagements"]
  SRC --> EVAL["Compare with threshold and min_n<br/>write level_progress with what_would_meet"]
  EVAL --> MODE{"decision_mode"}
  MODE -->|"application"| CARD["E-38 shows Apply for review<br/>no automatic step"]
  MODE -->|"automatic"| ALL{"all criteria met<br/>and no account restriction"}
  ALL -->|"no"| WAIT["E-38 checklist with evidence"]
  ALL -->|"yes"| PRO["PromoteLevel system actor<br/>DR LEVEL promote_auto"]
  PRO --> EV["record.level.changed<br/>entry final, E-38 history, notification"]
```

1. The criteria registry maps each `source` to a module query: `quality.accepted_briefs_in_field` and `quality.referee_agreement` and `quality.calibration_passed` → `quality.GetLevelCriteriaFacts`* (counts and rates with n over the window); `work.training_completed` → `work.ListCompletedTraining`*; `record.time_in_level_days` and `record.completed_engagements` → own tables. Every value is stored with `n`, `as_of` and the query name so E-38 can render it as a Ledger-style figure with its definition (E-38 "each criterion is a Ledger figure").
2. Thresholds below `min_n` count as "not yet met: needs [n] more" (never a vague "keep going", E-38).
3. Automatic promotion is a favourable system action: DR `LEVEL/promote_auto` with `proposedByRule` = criteria version; 18's guard on system actors applies only to adverse actions (STD-6). It is skipped (not refused) while an `account`-scope restriction is active; time in level keeps accruing.
4. Event-triggered evaluation (`quality.submission.accepted` is not consumed; instead `quality.review.approved`, `quality.calibration_round.completed`, `quality.challenge.decided` and `record.entry.finalised` enqueue `record.evaluate_level_criteria` for one practitioner, debounced by `record.criteria_debounce_minutes`) keeps E-38 fresh without per-brief work.

### 4.8 Application-based promotion (Referee and above, D-57)

```mermaid
sequenceDiagram
  participant P as Practitioner E-38
  participant REC as REC
  participant OB as Outbox
  participant QUA as QUA 16
  participant D as Decider Panel Lead or QA lead
  participant STD as STD RecordDecision
  participant PLT as PLT clocks
  P->>REC: ApplyForLevel referee in field
  rect rgb(235, 240, 250)
  note over REC,OB: one transaction
  REC->>REC: re-evaluate criteria, snapshot, no open application
  REC->>OB: record.promotion.submitted
  end
  OB-->>QUA: record.promotion.submitted requires_calibration
  QUA->>QUA: StartCalibrationRound purpose referee_calibration
  QUA->>OB: quality.calibration_round.completed
  OB-->>REC: onCalibrationCompleted
  rect rgb(235, 240, 250)
  note over REC,PLT: one transaction
  REC->>REC: AssignPromotionDecider, field-qualified, not conflicted
  REC->>PLT: StartClock SLA-PROMOTION
  end
  D->>REC: DecidePromotion promoted or declined with reasons
  rect rgb(235, 240, 250)
  note over REC,PLT: one transaction
  REC->>REC: re-check criteria and decider eligibility
  REC->>STD: RecordDecision LEVEL promote or decline_promotion
  REC->>REC: level assignment, current level, level entry if promoted
  REC->>PLT: StopClock
  REC->>OB: record.promotion.decided, record.level.changed
  end
  OB-->>QUA: ProposeRefereeQualification, calibration already passed
```

1. Apply is the single primary action on E-38 when every non-calibration criterion is met (E-38 "There is only ever one").
2. Calibration is a paid 16 round (`referee_calibration`); 19 only emits `record.promotion.submitted` with `requires_calibration`, which 16 consumes to start the round, and waits for `quality.calibration_round.completed` (no cross-module command, `35` R-058). To avoid a second round after promotion, 16's `ProposeRefereeQualification` accepts a completed `referee_calibration` round within `quality.referee_calibration_valid_days` and schedules a new one only when none exists; `quality.referee.qualified` then updates 19's capability cache and the E-38 note and creates no Record entry, because the level entry is the fact (§11 Q-7 resolved by `35` R-057).
3. Decider assignment: users satisfying the criteria version's `decider_rule` (a practitioner Panel Lead in the field through E-45, or a staff `qa_lead` with field scope through A-12), excluding the applicant, their referrer or referees (`staffing.ListReferralLinks`), declared conflicts (`iam.ListDeclaredConflicts`*), and anyone who decided this practitioner's last declined application for the same level; least loaded first. Nobody eligible → alert `qa_lead` (A-12), clock continues.
4. A decline lists, per criterion, the value, threshold, n and what would meet it, plus the reasoning (E-38 Evidence card). The DR route is `appeal` with 18 subject `level_change` (subject id = the application); E-38 links "Ask for a review" through 18's `GetReviewableDecision`.
5. Failure paths: decider becomes conflicted or loses the grant → `ReassignPromotionDecider`; criteria no longer met at decision time (e.g. a restriction scope `referee` imposed) → `RECORD.CRITERIA_NOT_MET` and the decider must decline with that reason or wait; clock breach → `platform.sla_clock.breached` → practitioner told the new date with `ExplainBreach` (breaches are never silenced).

### 4.9 Account deletion and data export (C15, D-08, E-49, E-51)

```mermaid
sequenceDiagram
  participant IAM as IAM 10
  participant OB as Outbox
  participant REC as REC
  participant RET as app_retention executor
  participant PLT as PLT kernel
  IAM->>REC: ExportPractitionerData query during E-49 export
  REC-->>IAM: JSON parts entries, levels, letters, links metadata, verify counts, PDF file ids
  IAM->>OB: iam.account_deletion.completed
  OB-->>REC: onAccountDeleted
  rect rgb(235, 240, 250)
  note over REC: one transaction
  REC->>REC: revoke entry and snapshot codes, reason account_deleted
  REC->>REC: letter codes valid_at_issue_only
  REC->>REC: revoke share links, release public handle, cancel open requests and applications
  REC->>PLT: IsUnderLegalHold practitioner scope
  REC->>REC: schedule erasure of record_texts and record documents
  REC->>PLT: RecordDeletionReceipt account_deletion, closure_id, status scheduled
  end
  RET->>REC: delete record_texts, PDFs, deletion receipts
```

1. **Export.** `record.ExportPractitionerData(practitioner_id)` is a read-only query (moved from Commands to Queries, `35` R-125; registered exporter in 10's §4.8 registry) and returns the `34` §9.4 parts: every entry version with facts, level history with DR refs, letters (signed PDFs), share-link metadata (never tokens), and verify lookup counts.
2. **Deletion.** Entry, snapshot and verify payload texts become unverifiable at once: entry and snapshot codes are revoked (`account_deleted`); the verify page answers "Record no longer available at the owner's request" (E-36). Letter codes stay resolvable as "Reference letter issued [date], valid at issue" with the signer's role but no holder name (`valid_at_issue_only`), a provisional policy (`is_provisional = true`, E-49 says "pending legal review") until D-08 (§11 Q-4 resolved by `35` R-132); if Legal says no, they are revoked like the rest.
3. `record_texts` (names, letter bodies, payload JSON) and `record-documents` files are deleted by `app_retention` with deletion receipts; `record_entries`, `level_assignments` and `verify_codes` rows stay pseudonymous (`record_core`) so Ledger level counts and datasheet provenance remain consistent (L-09 "No longer active", `00` §8.3).
4. Deletion is blocked upstream while pay is owed (X7); open letter requests and promotion applications are withdrawn by the handler.

### 4.10 Standing effects on the Record and levels (C4, C18 via 18)

1. `standing.account_review.opened` with `pauses_new_record_sharing` → `record_settings.pause_new_public_sharing = true`, `pause_reason_account_review_id`; `level_progress.under_review_note = account_review_open`. Nothing already shared is withdrawn; no level changes.
2. `standing.account_review.decided` (any outcome) → pause lifted for that review (unless another pausing review is open).
3. `standing.appeal.decided` → for each remedy addressed to 19: `restore_level` / `level_change` → `ApplyLevelChangeFromAppeal` (§3.11); `restore_record_entry` / `remove_review_from_record` → `RestoreRecordEntry` (§4.5). The handler validates the DR through `standing.GetDecisionRecord` and copies `remedy_id` into its event; an unknown or unpublished DR → `RECORD.AUTHORISING_DR_INVALID`, dead letter, alert to the appeals lead (18 marks the remedy `failed` from its watch job).
4. `standing.remedy.retry_requested` re-runs the same handler idempotently (key `remedy_id`).
5. There is no other command that lowers a level or hides a final entry: staff have no "remove from Record" action (C18, C11).

### 4.11 Signing-key rotation and compromise

Signing keys are the kernel registry `platform.signing_keys` (purpose `record`), rotated and marked compromised by 26's commands; 19 owns no key table or key command (`35` R-079, ADR-0018, runbook RB-14).

1. Rotation: `platform.RotateSigningKey('record')` (`security_admin`, annual or on staff change) probes sign and verify before activation, activates the new key and retires the previous one (still published). Existing codes keep their `signing_key_ref`; nothing is re-signed.
2. Compromise: `platform.MarkSigningKeyCompromised(key_ref)` (two-person: `security_admin` + `legal_approver`, DR) sets `compromised` and emits `platform.signing_key.compromised`. 19 consumes it when `purpose = record` and runs the job `record.resign_codes`, which re-signs every `valid` code of that key through `ArtifactSigner` with the new active key (same code, new signature, `payload_schema_version` unchanged; the old signature is kept in `record_texts` for audit). keys.json shows the compromise date; verify pages for those codes show "re-signed on [date]".

### 4.12 Publishing level criteria and the ladder (M-08, E-38)

1. `data_owner` drafts a criteria version per level; `finance_approver` approves the pay-step reference (17 owns the amount). Publication is two-person with DR `LEVEL/publish_criteria`; copy states commitments through copy gates (C18 pre-live: "Levels launch in [quarter]. This is the ladder we will publish.", M-08).
2. `GetLevelLadder` (public) returns, per level: name, criteria with definitions, decision mode and decider role, what changes in the work (from `capabilities`), the pay step read live from `pay.GetPublicPaySheet` (field-specific when a field is given), and "How many practitioners hold it" through `ledger.GetLedgerFigure` (count by level with n; "Fewer than 10" below the M-08 threshold).
3. `pay.rate_method.published` → the handler checks every published criteria version's level still has a rate card in the new method; a missing step raises an alert to `finance_approver` and `data_owner` and E-38/M-08 show the previous published step with its as-of date rather than nothing (§11 Q-14).

## 5. Commands, queries, events

### 5.1 Commands

Error codes are `RECORD.<REASON>`; categories per `00` §11 (guards are `precondition` unless stated). Every DR names its family (`LEVEL` or `RECORD`).

**Record entries and descriptions**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `record.CreateSectorDefault` | system (`labs.engagement.opened`) | `engagementId`, `labOrgId` | none existing | Description `approved` (`sector_default`) | — | `(engagement_id, kind)` | — |
| `record.CreateRecordEntry` | system (placement started, qualification result, level assignment, letter signed) | `sourceType`, `sourceId`, `practitionerId` | §3.1 | Entry `in_progress` or `final`; visibility row; verify code for `final`; events `record.entry.created` (+ `record.entry.finalised`) | `RECORD.FACTS_SCHEMA_INVALID` (internal) | `(source_type, source_id, 1)` unique | E-35, E-14, E-40 |
| `record.RefreshEntryFacts` | system (job) | `entryId` | `in_progress` | Facts updated; no event | `conflict` (retried) | `lock_version` | E-35 |
| `record.FinaliseRecordEntry` | system (`staffing.placement.ended`; finalise sweep) | `placementId`, `facts` (pre-computed) | placement `ended`; entry `in_progress` | `final`; description bound; verify code if `resolved`; event `record.entry.finalised` | `RECORD.ENTRY_NOT_IN_PROGRESS` (no-op if already final) | `(entry_id, status)` | E-35, E-40 |
| `record.SupersedeRecordEntry` | system (challenge, description, appeal remedy, named credit); staff `record:correct` (`data_correction`, 2p) | `lineageId`, `reason`, `authorisedByDrId`, `remedyId`, `ticketRef`, `secondApproverUserId` | §3.1; facts re-derived differ, or description changed; staff path needs ticket and second approver ≠ actor | New version; old `superseded`; codes; DR `RECORD/supersede` (C11); event `record.entry.superseded` (with `remedy_id`) | `RECORD.ENTRY_NOT_FINAL`, `.NO_CHANGE`, `.SECOND_APPROVER_REQUIRED`, `.TICKET_REQUIRED`, plus `RecordDecision` errors | `(lineage_id, reason, authorised_by_dr_id or ticket)` | A-29 tooling, E-54 (via support) |
| `record.RestoreRecordEntry` | system (`standing.appeal.decided`) | `remedyId`, `appealDecisionDrId`, `target{type,id}` | DR published and names the target; target belongs to the practitioner | `SupersedeRecordEntry` with `appeal_remedy`; event carries `remedy_id` | `RECORD.AUTHORISING_DR_INVALID` | `remedy_id` | E-43 (what changes now) |
| `record.ProposeRecordDescription` | `delivery_lead` (`record_descriptions:propose`, client scope) | `engagementId`, `title`, `scopeNote`, `namedCreditAllowed`, `clientDisplayName` | §3.2 lint and disclosure check | Row `proposed`; `approval_due_on`; event `record.description.proposed` | `RECORD.DESCRIPTION_LINT_FAILED` (validation), `.NAMED_CREDIT_NOT_PERMITTED`, `.PROPOSAL_PENDING` | `idempotency_key` | A-07 |
| `record.ApproveRecordDescription` | lab member (`record_descriptions:approve`) | `descriptionId`, `lockVersion` | `proposed`; tenant permission | `approved`; DR `RECORD/approve_description` (lab actor; C11, C13); previous effective `superseded`; affected entries superseded; event `record.description.approved` | `RECORD.DESCRIPTION_NOT_PENDING`, `conflict` | `lock_version` | L-04 panel, L-01 (v1, `35` R-159) |
| `record.DeclineRecordDescription` | lab member (`record_descriptions:approve`) | `descriptionId`, `declineNote` | `proposed`; note 1–500 | `declined`; DR `RECORD/decline_description`; pending entries resolved on the sector default; event `record.description.declined` | `RECORD.DESCRIPTION_NOT_PENDING`, `.DECLINE_NOTE_REQUIRED` | `lock_version` | L-04 (v1, `35` R-159) |
| `record.WithdrawNamedCredit` | lab member (`lab_admin`, `record_descriptions:approve`) | `engagementId` | effective description has named credit | New approved version without credit; DR `RECORD/withdraw_named_credit`; entries superseded; event `record.description.approved` | — | `idempotency_key` | L-04 (v1, `35` R-159) |
| `record.LapseRecordDescriptions` | system (job) | `asOf` | `proposed` past `approval_due_on` | `lapsed`; event `record.description.lapsed` | — | `(description_id)` | — |

**Sharing and verification**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `record.UpdateRecordSettings` | practitioner | `defaultVisibility`, `publicSections`, `showHours`, `showReviewSummariesPublicly`, `hiddenCredentialIds`, `lockVersion` | own; `masthead` always in sections; hidden credentials are own | Settings updated; event `record.public_handle.changed` when public output changes | `conflict`, `RECORD.CREDENTIAL_NOT_OWN` | `lock_version` | E-36 |
| `record.SetEntryVisibility` | practitioner | `lineageId`, `visibility`, `showClientName`, `showOutcomeReason`, `showHours`, `lockVersion` | own; entry current version `final` for `link`/`public`; named credit permitted for `showClientName`; pause rule (§4.3) | Visibility row; event `record.entry.visibility_changed` (cache revalidation; analytics `record.entry.visibility_change`) | `RECORD.ENTRY_NOT_SHAREABLE`, `.NAMED_CREDIT_NOT_PERMITTED`, `.VISIBILITY_PAUSED`, `conflict` | `lock_version` | E-35, E-36 |
| `record.EnablePublicRecord` / `record.DisablePublicRecord` | practitioner | — | handle claimed (11) | §3.4; event `record.public_handle.changed` | `RECORD.HANDLE_NOT_CLAIMED` | state check | E-36 |
| `record.SetIndexable` | practitioner | `isIndexable` | handle `enabled` | Flag; event `record.public_handle.changed` | `RECORD.PUBLIC_RECORD_NOT_ENABLED` | `lock_version` | E-36 |
| `record.CreateShareLink` | practitioner | `kind`, `sections[]`, `items[{type, id, showClientName}]`, `expiresInDays` (7/30/90/none), `maxViews` | §3.3 | Link `active`; items; returns the URL once (and later through `GetSharingSettings` decrypt); event `record.share_link.created` | `RECORD.SHARE_SCOPE_EMPTY`, `.ITEM_NOT_OWN`, `.VISIBILITY_PAUSED`, `.EXPIRY_NOT_ALLOWED` (validation) | `idempotency_key` | E-36 |
| `record.RevokeShareLink` | practitioner; system (deletion) | `shareLinkId` | `active` | `revoked`; cache purge; event `record.share_link.revoked` | `RECORD.LINK_NOT_ACTIVE` | state check | E-36 |
| `record.RequestRecordPdf` | practitioner | `sections[]`, `entryLineageIds[]`, `letterIds[]` | own final entries, signed letters | Snapshot `queued`; event `record.snapshot.requested` | `RECORD.SNAPSHOT_SCOPE_EMPTY` | `idempotency_key` | E-35, E-36 |
| `record.IssueVerifyCode` | internal | `targetType`, `targetId` | §3.6 | Code row + signature through `ArtifactSigner.sign('record', …)` (`35` R-079) | `RECORD.NO_ACTIVE_SIGNING_KEY` (internal, alert) | `(target_type, target_id)` | — |
| `record.RevokeVerifyCode` | practitioner (snapshot codes); system (deletion); staff `record:correct` + 2p (`issued_in_error`) | `verifyCodeId`, `reason` | §3.6 | `revoked`; DR `RECORD/revoke_code` for staff; event `record.verify_code.revoked` (audit/analytics only) | `RECORD.CODE_NOT_REVOCABLE_BY_OWNER` | state check | E-36 |
| ~~`record.RotateSigningKey`~~ | — | — | Removed by `35` R-079: rotation is 26's `platform.RotateSigningKey('record')` | — | — | — | A-29 tooling (26) |
| ~~`record.MarkSigningKeyCompromised`~~ | — | — | Removed by `35` R-079: 26's `platform.MarkSigningKeyCompromised(key_ref)` (two-person `security_admin` + `legal_approver`, DR) emits `platform.signing_key.compromised`, which 19 handles with `record.resign_codes` | — | — | — | A-29 tooling (26) |

**Reference letters**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `record.RequestReferenceLetter` | practitioner | `fieldId`, `purpose`, `addressee`, `coveredLineageIds[]`, `emphasis`, `noteToSigner`, `idempotencyKey` | §3.7 eligibility and coverage | Request `unassigned`; `GenerateLetterDraft`; event `record.letter.requested` | `RECORD.LETTER_NOT_ELIGIBLE`, `.LETTER_COVERAGE_INVALID`, `.TOO_MANY_OPEN_REQUESTS`, `.TEXT_TOO_LONG` (validation) | `idempotency_key` | E-37 |
| `record.GenerateLetterDraft` | internal; system on reassignment or `sector_only_letter` | `requestId`, `templateVersion` | covered entries `final` | Letter `draft` with `claims` | `RECORD.LETTER_COVERAGE_INVALID` | `(request_id, reassignment_count)` | E-37 step 3 |
| `record.AssignLetterSigner` / `record.ReassignLetterSigner` | system; `qa_lead` (`letters:assign`) | `requestId`, `signerUserId?` | §3.7 signer eligibility | `with_signer`; `sign_by_on`; event `record.letter.signer_assigned` | `RECORD.SIGNER_NOT_ELIGIBLE`, `.NO_ELIGIBLE_SIGNER` (stays `unassigned`, alert) | `(request_id, reassignment_count)` | E-37, A-12 |
| `record.OpenLetterDraft`, `record.SaveLetterDraft` | assigned signer (practitioner Panel Lead or Referee) | `letterId`, `draftBody`, `lockVersion` | actor = signer; ≤ 20,000 chars | `drafting`; working copy | `RECORD.NOT_ASSIGNED_SIGNER`, `conflict` | `lock_version` | Letter view (signer mode), E-45 |
| `record.SignReferenceLetter` | assigned signer | `letterId`, `typedSignature`, `lockVersion`, `idempotencyKey` | §3.7; claim tracer; lint; typed name equals verified professional name; signer still eligible | `signed`; DR `RECORD/sign_letter` (C11, C10); letter entry; verify code; PDF queued; event `record.letter.signed` | `RECORD.LETTER_CLAIM_UNTRACEABLE`, `.BANNED_WORDS`, `.SIGNATURE_NAME_MISMATCH`, `.SIGNER_NOT_ELIGIBLE` | `idempotency_key` | Letter view (signer mode) |
| `record.DeclineReferenceLetter` | assigned signer | `requestId`, `reasonCode`, `text`, `alternative` | reason, text and alternative present | `declined`; DR `RECORD/decline_letter`; event `record.letter.declined` | `RECORD.DECLINE_REASON_REQUIRED`, `.ALTERNATIVE_REQUIRED` | `idempotency_key` | Letter view (signer mode) |
| `record.WithdrawLetterRequest` | practitioner | `requestId` | not `signed`/`declined` | `withdrawn`; event `record.letter.withdrawn` | `RECORD.LETTER_ALREADY_DECIDED` | state check | E-37 |

**Levels and promotions**

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `record.DraftLevelCriteria`, `record.SaveLevelCriteria` | `data_owner` (`levels:configure`) | `levelCode`, `criteria`, `decisionMode`, `requiresCalibration`, `deciderRule`, `payStepKey` | draft only | Draft row | `RECORD.CRITERIA_SOURCE_UNKNOWN` (validation) | `lock_version` | A-12 (levels tab, proposed) |
| `record.PublishLevelCriteria` | `data_owner` + `finance_approver` (2p) | `criteriaVersionId`, `effectiveFrom`, `secondApproverUserId` | §3.9 | `published`; previous `superseded`; DR `LEVEL/publish_criteria` (C18, C17); event `record.criteria.published` | `RECORD.PAY_STEP_MISSING`, `.DECISION_MODE_NOT_ALLOWED`, `.SECOND_APPROVER_REQUIRED`, `.LINT_FAILED` | `version_no` | A-12 (proposed) |
| `record.AssignInitialLevel` | system (`staffing.panel_membership.admitted`) | `practitionerId`, `fieldId`, `membershipId` | no assignment in field | Assignment `initial`; DR `LEVEL/initial`; entry; event `record.level.changed` | — | `(practitioner_id, field_id, source = panel_admission)` | E-38, E-35 |
| `record.EvaluateLevelCriteria` | system (job, debounced trigger) | `practitionerId?`, `fieldId?` | published criteria exist | `level_progress` upserts; `PromoteLevel` for automatic levels when all met | `dependency` (source query down: keeps last values with as-of) | `(practitioner_id, field_id, run_id)` | E-38 |
| `record.PromoteLevel` | system (automatic levels only) | `practitionerId`, `fieldId`, `criteriaVersionId` | `decision_mode = automatic`; all met; no `account` restriction; next rank only | Assignment `promotion`/`criteria_automatic`; DR `LEVEL/promote_auto` (C18); entry; event `record.level.changed` | `RECORD.CRITERIA_NOT_MET`, `.NOT_AUTOMATIC_LEVEL` | `(practitioner_id, field_id, criteria_version_id)` | E-38 |
| `record.ApplyForLevel` | practitioner | `fieldId`, `targetLevelCode`, `idempotencyKey` | §3.5 | Application `submitted`; event `record.promotion.submitted` | `RECORD.CRITERIA_NOT_MET`, `.APPLICATION_OPEN`, `.NOT_NEXT_LEVEL`, `.NOT_APPLICATION_LEVEL` | `idempotency_key` | E-38 |
| `record.RequestPromotionCalibration`, `record.StartAnotherCalibrationRound` | system; practitioner (retake) | `applicationId` | §3.5 | `calibration_pending`; event `record.promotion.submitted` with `requires_calibration` (and `attempt_no` on a retake), which 16 consumes to run `StartCalibrationRound` (no cross-module command, `35` R-058) | `RECORD.CALIBRATION_ATTEMPTS_EXHAUSTED` | `(application_id, attempt_no)` | E-38, E-22 (16) |
| `record.AssignPromotionDecider`, `record.ReassignPromotionDecider` | system; `qa_lead` | `applicationId`, `deciderUserId?` | §4.8 step 3 | `under_review`; `StartClock SLA-PROMOTION` (first assignment only); event `record.promotion.assigned` | `RECORD.NO_ELIGIBLE_DECIDER` (alert, stays) | `(application_id, lock_version)` | A-12, E-45 |
| `record.DecidePromotion` | assigned decider (`panel_lead` practitioner in field, or staff `qa_lead` with `levels:decide` and field scope) | `applicationId`, `outcome`, `reasoning`, `declineReasons[]`, `evidenceIds[]`, `snapshot`, `lockVersion` | §3.5; decider eligible and not conflicted; human actor (X6) | `decided`; DR `LEVEL/promote` or `LEVEL/decline_promotion` (C18, C10, C8; decline route `appeal`); `StopClock`; on promote: assignment, entry, events `record.promotion.decided`, `record.level.changed`; on decline: `record.promotion.decided` | `RECORD.DECIDER_NOT_FIELD_QUALIFIED`, `.DECIDER_CONFLICTED`, `.DECLINE_REASONS_REQUIRED`, `.CRITERIA_NOT_MET`, `.BREACH_EXPLANATION_REQUIRED`, plus `RecordDecision` errors | `idempotency_key` | A-12, E-45 |
| `record.WithdrawPromotionApplication` | practitioner | `applicationId` | not `decided` | `withdrawn`; `StopClock`; event `record.promotion.withdrawn` | `RECORD.APPLICATION_ALREADY_DECIDED` | state check | E-38 |
| `record.ApplyLevelChangeFromAppeal` | system (`standing.appeal.decided`, `standing.remedy.retry_requested`) — **only from 18** | `remedyId`, `appealDecisionDrId`, `practitionerId`, `fieldId`, `levelCode` | §3.11: DR published, action `REVIEW/decide_appeal`, remedy effect `restore_level` or `level_change`, params match | Assignment (`demotion`/`restoration`/`promotion`, source `appeal_decision`, `authorised_by_dr_id`, `remedy_id`); DR `LEVEL/apply_from_appeal` (C18, C4); entry; event `record.level.changed` (with `remedy_id`) | `RECORD.AUTHORISING_DR_INVALID`, `.LEVEL_DOWNWARD_REQUIRES_APPEAL_EFFECT`, `.REMEDY_PARAMS_MISMATCH` | `remedy_id` | E-38, E-43 |
| `record.ApplyRecordSharingPause` / `record.LiftRecordSharingPause` | system (`standing.account_review.opened` / `.decided`) | `practitionerId`, `accountReviewId` | `pauses_new_record_sharing` | Settings flag; no DR (18's account-review decision covers it) | — | `account_review_id` | E-35 |
| `record.EraseOnAccountDeletion` | system (`iam.account_deletion.completed`) | `practitionerId`, `closureId` | `platform.IsUnderLegalHold` checked first (held rows deferred) | §4.9; `platform.RecordDeletionReceipt(kind = 'account_deletion', closure_id, module = 'record', status)`; erasure via `app_retention` | — | `closure_id` | E-51 |

`record.ExportPractitionerData` moved to §5.2 Queries (`35` R-125).

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `GetRecord` | practitioner (own); `support_agent`, `practitioner_advocate` (masked, scoped) | Masthead (name, headline level and fields, practitioner since, credentials from `profile.ListRecordCredentials`*, `record_ref`, last updated), summary figures (engagements completed, briefs accepted, Referee agreement with n linking E-26, fields; hours if `show_hours`), engagement entries (current versions with description state, sector chip, dates, role, Standard versions, outcome line, review summary, verify code, visibility, under-review note), level history and qualifications ("Used by N engagements"), reference letters, sharing pause notice, aggregated "profile viewed by N labs this month" (D-19, from 14 `CountDirectoryViews`*) | owner; staff masked | E-35, E-15 (new entry tile) |
| `GetSharingSettings` | practitioner | Settings, handle state and indexable flag, entries with visibility and named-credit availability (what the client allowed), active links (scope summary, created, expiry, views; link URL decrypted on request), live preview model identical to `GetPublicRecord` output, verify URL pattern | owner | E-36 |
| `GetPublicRecord` | anon (`record.public_record(handle)`), owner preview | Public sections and public entries at current versions, credentials not hidden, signed public letters, as-of date, robots flag | handle `enabled`; entries `public`; no pay; client name only with permission and opt-in | Public Practice Record (`/r/:handle`) |
| `ResolveShareLink` | anon (`record.share_link(token)`) | Items of an `active` link at current versions; or the withdrawn/expired pattern with no details | token hash matches; status `active`; view counted | `/r/s/:token` |
| `VerifyCode` | anon (`record.verify_code(code)`) | State (`valid`, `superseded`, `revoked`, `unavailable`, `not_found`) with signed facts per state, issued date, issuer, fingerprint; JSON variant with payload and signature | rate-limited; facts only for `valid`/`superseded`/letter `unavailable` | `/r/verify/:code`, M-09 inline tool |
| `GetSigningKeys` | anon | `keys.json`: the `purpose = record` rows of `platform.signing_keys` (key_ref, algorithm, public key, fingerprint, status, dates); filtered alias of `/.well-known/pantheons-signing-keys.json` (`35` R-079) | public | `/r/keys.json` |
| `ListReferenceLetters` | practitioner | Eligibility (and the date the first engagement ends if not eligible), requests with purpose, signer (name, level, field), status, sign-by date, decline reason and alternative, letters with verify codes | owner | E-37 |
| `GetReferenceLetter` | practitioner (own); assigned signer; anyone with the letter's code via `VerifyCode` (facts only) | Letter document: letterhead, body (draft for signer, signed body for owner), claims with entry links, signature block, verify code and QR, PDF link | owner or signer | Reference letter document view (`/record/references/:id`), E-37 |
| `ListLetterRequestsForSigner` | practitioner Panel Lead or Referee | Assigned requests with sign-by dates and covered entries | `signer_user_id = app.uid()` | E-45 (contributes), letter view |
| `GetLevelProgress` | practitioner (own) | Ladder (5 nodes, current with since date, past dated, future outlined, pay step per node from `pay.GetPublicPaySheet` for the field), next-step card (criteria with value, n, threshold, met, definition, what would meet), single primary action, decision route (decider role, SLA from parameter), open application state with decision date, declined application Evidence card with route, history with decision-makers (role and level; names per D-40), "Levels aren't withdrawn" copy gate | owner | E-38, E-15 |
| `GetLevel` | 14, 15, 16, 17 (sync, `app_system` and writer roles); practitioner own | Signature `record.GetLevel(practitioner_id, field_id)` (`35` R-028, R-070): the field level `{level_code, rank, since}`; without `field_id`, `{field_id → level_code, rank, since}` and the headline level (highest across fields), capability flags (`review_briefs`, `author_standards`, `sign_letters`, `decide_promotions`) | system and own | E-45, E-46 gating (16, 13), rate quotes (17) |
| `GetLevelLadder` | anon; 23 (M-08 cites this query, not `GetLevel`, `35` R-028) | Published criteria per level, decision mode, decider role, capabilities, pay step (live from 17), holder counts through `ledger.GetLedgerFigure` | published only | M-08, E-38 |
| `GetRecordSummary` | 14 `GetDirectory` (lab users with `network:read`, named-panel contracts, D-78) | By pseudonym: level per field, engagements completed by brief type and field (counts), Referee agreement with n, challenge outcomes (upheld / reversed counts), qualifications held; client names only for the viewer's own tenant entries; public Record link only if the practitioner consented to named credit for that tenant | pseudonymous (X10); no other tenant's client names or sector detail beyond counts | L-08, L-09 |
| `ListPromotionQueue` | `qa_lead` (field scope); Panel Leads (own assignments) | Applications with criteria snapshot, calibration result, SLA state, conflicts | scoped; excluded rows masked | A-12 (promotions tab), E-45 |
| `GetPromotionApplication` | assigned decider; `qa_lead`; owner (own, without internal notes) | Application, criteria evidence links (16 review record summaries), calibration outcome, decision draft | decider/lead; owner masked | A-12, E-38 |
| `ExportPractitionerData` | 10 (system, exporter registry) | `34` §9.4 parts (§4.9): entries with facts, level history with DR refs, letters, share-link metadata, verify counts, PDF file IDs; read-only query (`35` R-125) | system | E-49 |

### 5.3 Events published

All payloads hold IDs and facts only (`pii = pseudonymous`); `subject_practitioner_id` is always set; `decision_record_id` is set where a DR was written.

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `record.entry.created` | 1 | Entry created | `entry_id`, `lineage_id`, `entry_type`, `status`, `source{type,id}`, `field_id` | (20) reporting view `rv_sharing`; audit/analytics only, no subscriber (22 struck, `35` R-032) |
| `record.entry.finalised` *(new)* | 1 | Engagement entry final, or a final entry created | `entry_id`, `lineage_id`, `entry_type`, `engagement_id?`, `description_state` | 22 (`record.entry_finalised`, in-app, p3, `35` R-045), (20) reporting view `rv_descriptions`, own criteria evaluation (14 struck: E-40 reads `record.GetRecord`, `35` R-065) |
| `record.entry.superseded` | 1 | New version | `entry_id` (new), `superseded_id`, `lineage_id`, `reason`, `remedy_id?`, `authorised_by_dr_id?` | 18 (fulfil `restore_record_entry`), (20) reporting view `rv_descriptions`, 22 (`record.entry_updated`, v1; integration round 2) |
| `record.entry.visibility_changed` *(new)* | 1 | Visibility or display flags changed | `lineage_id`, `from`, `to` | audit/analytics only (cache revalidation is in-module) |
| `record.description.proposed` *(new)* | 1 | Proposal | `description_id`, `engagement_id`, `approval_due_on` | 22 (`record.description_approval_needed`, lab approvers, action needed; v1, `35` R-045) |
| `record.description.approved` | 1 | Approved, or named credit withdrawn | `description_id`, `engagement_id`, `named_credit_allowed` | 22 (resolves `record.description_approval_needed`), (20) reporting view `rv_descriptions` |
| `record.description.declined` *(new)* | 1 | Declined | `description_id`, `engagement_id` | 22 (resolves `record.description_approval_needed`), (20) reporting view `rv_descriptions` |
| `record.description.lapsed` *(new)* | 1 | Window passed | `description_id`, `engagement_id` | 22 (resolves `record.description_approval_needed`), (20) reporting view `rv_descriptions` |
| `record.share_link.created` | 1 | Link created | `share_link_id`, `kind`, `item_count`, `expires_at`, `max_views` | (20) reporting view `rv_sharing`, analytics |
| `record.share_link.revoked` | 1 | Link revoked | `share_link_id`, `by` | (20) reporting view `rv_sharing`, analytics |
| `record.public_handle.changed` *(new)* | 1 | Enabled, disabled, released, handle changed, indexable or sections changed | `practitioner_id`, `status`, `is_indexable` | audit/analytics only, no subscriber: the command revalidates the edge cache itself; (20) reporting view `rv_sharing` (26 struck: indexing is synchronous through `platform.IndexDocument`, `35` R-035) |
| `record.snapshot.requested` *(new)* | 1 | PDF requested | `snapshot_id` | own job `record.render_record_pdf` |
| `record.verify_code.revoked` *(new)* | 1 | Code revoked | `verify_code_id`, `reason` | audit/analytics only |
| `record.letter.requested` | 1 | Request created | `request_id`, `field_id`, `purpose` | own signer assignment, analytics (no 22 type: the requester started it on E-37 and is told on signed or declined, integration round 2) |
| `record.letter.signer_assigned` *(new)* | 1 | Signer assigned or reassigned | `request_id`, `signer_user_id`, `sign_by_on`, `reassignment_count` | 22 (`record.letter_signer_task` to the signer, v1; integration round 2), analytics |
| `record.letter.signed` | 1 | Letter signed | `letter_id`, `request_id`, `entry_id`, `business_days_to_sign` | 22 (`record.letter_update`), 17 (signer's fixed paid unit, `pay_subject = reference_letter`, v1, `35` R-111), (20) reporting view `rv_letters` |
| `record.letter.declined` | 1 | Letter declined | `request_id`, `reason_code`, `alternative` | 22 (`record.letter_update`), 17 (signer's fixed paid unit, v1, `35` R-111), (20) reporting view `rv_letters` |
| `record.letter.withdrawn` *(new)* | 1 | Practitioner withdrew | `request_id` | audit/analytics only |
| `record.level.changed` | 1 | Any `level_assignments` insert | `level_assignment_id`, `practitioner_id`, `field_id`, `from_level`, `to_level`, `direction`, `source`, `remedy_id?`, `authorised_by_dr_id?` | 16 (propose or lapse Referee qualification), 14 (matching features), 18 (Standing history, fulfil level remedies), 22 (`record.level_changed`, p2, `35` R-045), (20) reporting view `rv_levels` (17 struck: level read at accrual through `GetLevel`, `35` R-046; 13 struck, `35` R-032) |
| `record.promotion.submitted` *(new)* | 1 | Application submitted, or a calibration retake requested | `application_id`, `practitioner_id`, `field_id`, `target_level`, `requires_calibration`, `attempt_no` | 16 (`StartCalibrationRound(purpose = referee_calibration)` when `requires_calibration`, `35` R-058), 22 (`record.promotion_update`, v1) (25 struck, A-01 reads queries, `35` R-035) |
| `record.promotion.assigned` *(new)* | 1 | Decider assigned | `application_id`, `decider_kind`, `decision_due_on` | 22 (`record.promotion_update`, v1), analytics |
| `record.promotion.decided` | 1 | Decided | `application_id`, `outcome`, `target_level`, `dr_id`, `on_time` | 18 (declines reviewable as `level_change`; history), (20) reporting view `rv_promotions`, 22 (`record.promotion_decided`, v1; not for `promoted`) |
| `record.promotion.withdrawn` *(new)* | 1 | Withdrawn | `application_id` | 22 (`record.promotion_update`, v1), analytics |
| `record.criteria.published` *(new)* | 1 | Criteria version published | `criteria_version_id`, `level_code`, `version_no`, `effective_from` | own evaluation (23 and 20 struck: M-08 reads `GetLevelLadder`, `35` R-032, R-033) |

Events added beyond `03_domain_model.md` §3.10 are marked *(new)*; `31` §3 is the canonical registry and `03` is regenerated from it (§11 Q-10 resolved by `35` R-024, R-031). Per `35` R-032 the Consumers column is informational and regenerated from consumers' subscriber registries; a consumer is listed only where its §5.4 has a handler, and 20 appears only as "(20) reporting view" (`35` R-033).

### 5.4 Events consumed

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `labs.engagement.opened` | 13 | `onEngagementOpened` | `CreateSectorDefault` | Outbox retry with backoff; dead → alert; `CreateRecordEntry` also creates the default if missing |
| `staffing.placement.started` | 14 | `onPlacementStarted` | `CreateRecordEntry` (`in_progress`) | same |
| `staffing.placement.extended` | 14 | `onPlacementExtended` | enqueue `RefreshEntryFacts` | same |
| `staffing.placement.ended` | 14 | `onPlacementEnded` | gather facts, `FinaliseRecordEntry` | same; nightly `record.finalise_sweep` |
| `staffing.panel_membership.admitted` | 14 | `onMembershipAdmitted` | `AssignInitialLevel` in the panel's field | same |
| `vetting.qualification_result.issued` | 12 | `onQualificationResult` | Reads `qualification_result_id` from the payload and the DR from the envelope `decision_record_id` (`35` R-001). `qualified` → `CreateRecordEntry` (`qualification`, final); with `supersedes_result_id` → `SupersedeRecordEntry` (`challenge_outcome`) on the lineage of the superseded result | same |
| `quality.review.approved` | 16 | `onReviewApproved` | enqueue `RefreshEntryFacts` for the submission's engagement entry and `EvaluateLevelCriteria` (debounced) | same |
| `quality.challenge.submitted` *(new for 19)* | 16 | `onChallengeSubmitted` | `under_review_note = challenge_open` on affected entry and progress | same |
| `quality.challenge.decided` | 16 | `onChallengeDecided` | supersede final entry if facts change (§4.5); clear note; re-evaluate criteria | same |
| `quality.calibration_round.completed` | 16 | `onCalibrationCompleted` | filter: `purpose = referee_calibration` with a `promotion_application_id`; stores `calibration_round_id`; promotion application `calibration_pending` → `under_review` (or stays for retake); criteria re-evaluation (`35` R-058) | same |
| `quality.referee.qualified` | 16 | `onRefereeQualified` | refresh `GetLevel` capability cache and E-38 history note ("Referee duties started in [field]"); no new entry (the level entry is the Record fact, `35` R-057, §11 Q-13) | same |
| `standing.account_review.opened` | 18 | `onAccountReviewOpened` | `ApplyRecordSharingPause` if `pauses_new_record_sharing`; progress note | same |
| `standing.account_review.decided` | 18 | `onAccountReviewDecided` | `LiftRecordSharingPause`; clear note | same |
| `standing.restriction.imposed`, `standing.restriction.lifted` | 18 | `onRestriction` | scope `referee`/`account`: re-check open letter signers and promotion deciders (reassign); defer automatic promotion while `account` | same |
| `standing.appeal.decided` | 18 | `onAppealDecided` | `ApplyLevelChangeFromAppeal`, `RestoreRecordEntry` per remedy | same; invalid DR → dead letter + alert; 18 remedy `failed` |
| `standing.remedy.retry_requested` | 18 | `onRemedyRetry` | re-run the remedy handler (idempotent on `remedy_id`) | same |
| `profile.handle.claimed` | 11 | `onHandleClaimed` | create or update `public_handles` (§3.4) | same |
| `profile.credential.verified`, `profile.credential.expired`, `profile.credential.withdrawn` | 11 | `onCredentialChanged` | revalidate public page and share-link caches; remove withdrawn IDs from `hidden_credential_ids` | same |
| `pay.rate_method.published` | 17 | `onRateMethodPublished` | check each published level has a rate card; revalidate E-38 and M-08 | same; alert on missing step |
| `platform.sla_clock.at_risk`, `platform.sla_clock.breached` | 26 | `onPromotionClock` | for `SLA-PROMOTION`: alert `qa_lead`; on breach the decider must explain (`ExplainBreach`) and E-38 shows the practitioner the new date (the `qa_lead` alert is 22's `staff.promotion_decision_at_risk`, v1) | same |
| `iam.account_deletion.completed` | 10 | `onAccountDeleted` (registered eraser) | `EraseOnAccountDeletion` (§4.9): `platform.IsUnderLegalHold` first, then `RecordDeletionReceipt(kind = 'account_deletion', closure_id, status)` | same; a missing receipt is caught by 10's `iam.confirm_account_erasures` |
| `platform.signing_key.compromised` | 26 | `onSigningKeyCompromised` | filter `purpose = record`: start job `record.resign_codes` for every `valid` code with that `signing_key_ref` (`35` R-079) | same; resumable Workflow; P1 alert until complete |

## 6. Permissions and RLS policies

### 6.1 Role × action matrix

Permissions introduced: staff `record:read` (masked), `record:correct`, `record_descriptions:propose`, `levels:configure`, `levels:decide`, `letters:assign` (`signing_keys:configure` withdrawn: keys are 26's, `35` R-079); lab `record_descriptions:approve` (default on `lab_admin` and `lab_signer`). Practitioner capabilities come from level (`GetLevel`): `sign_letters` (rank ≥ `referee`), `decide_promotions` (`panel_lead`). "Signer" is the assigned signer of a request; "decider" is the assigned promotion decider. Cells: `✓` allowed, `own` own rows only, `scoped` within grant scope (client and field) and not conflicted, `2p` second approver required, `—` not allowed.

| Action | practitioner | signer (Referee or Panel Lead) | panel_lead decider | lab approver | lab `network:read` | delivery_lead | qa_lead | data_owner | finance_approver | support_agent | security_admin | anon | system |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `CreateRecordEntry`, `FinaliseRecordEntry`, `RefreshEntryFacts`, `CreateSectorDefault`, `AssignInitialLevel`, `PromoteLevel`, `EvaluateLevelCriteria` | — | — | — | — | — | — | — | — | — | — | — | — | ✓ |
| `SupersedeRecordEntry` (`data_correction`) | — | — | — | — | — | 2p (approver) | scoped, 2p | — | — | proposes via ticket | — | — | ✓ (system reasons) |
| `ProposeRecordDescription` | — | — | — | — | — | scoped | — | — | — | — | — | — | — |
| `ApproveRecordDescription`, `DeclineRecordDescription`, `WithdrawNamedCredit` | — | — | — | tenant | — | — | — | — | — | — | — | — | — |
| `UpdateRecordSettings`, `SetEntryVisibility`, `EnablePublicRecord`, `DisablePublicRecord`, `SetIndexable`, `CreateShareLink`, `RevokeShareLink`, `RequestRecordPdf` | own | own | own | — | — | — | — | — | — | — | — | — | revoke on deletion |
| `RevokeVerifyCode` | own (snapshot codes) | — | — | — | — | — | 2p (`issued_in_error`) | — | — | — | — | — | on deletion |
| `record.resign_codes` (on `platform.signing_key.compromised`; key commands are 26's, `35` R-079) | — | — | — | — | — | — | — | — | — | — | — (26 `RotateSigningKey`, 2p `MarkSigningKeyCompromised`) | — | re-sign job |
| `RequestReferenceLetter`, `WithdrawLetterRequest` | own | own | own | — | — | — | — | — | — | — | — | — | — |
| `AssignLetterSigner`, `ReassignLetterSigner` | — | — | — | — | — | — | ✓ (`letters:assign`) | — | — | — | — | — | ✓ |
| `OpenLetterDraft`, `SaveLetterDraft`, `SignReferenceLetter`, `DeclineReferenceLetter` | — | assigned | assigned | — | — | — | — | — | — | — | — | — | — |
| `DraftLevelCriteria`, `PublishLevelCriteria` | — | — | — | — | — | — | — | ✓ (actor) | 2p (approver) | — | — | — | — |
| `ApplyForLevel`, `StartAnotherCalibrationRound`, `WithdrawPromotionApplication` | own | own | own | — | — | — | — | — | — | — | — | — | — |
| `AssignPromotionDecider`, `ReassignPromotionDecider` | — | — | — | — | — | — | scoped | — | — | — | — | — | ✓ |
| `DecidePromotion` | — | — | assigned, field | — | — | — | assigned, scoped (`levels:decide`) | — | — | — | — | — | — (X6) |
| `ApplyLevelChangeFromAppeal`, `RestoreRecordEntry`, sharing pause | — | — | — | — | — | — | — | — | — | — | — | — | ✓ (only from 18 events) |
| `GetRecord`, `GetSharingSettings`, `ListReferenceLetters`, `GetLevelProgress` | own | own | own | — | — | — | scoped (`record:read`, masked) | — | — | scoped (masked) | — | — | ✓ |
| `GetReferenceLetter` | own | assigned | assigned | — | — | — | scoped | — | — | — | — | facts via code | ✓ |
| `GetPublicRecord`, `ResolveShareLink`, `VerifyCode`, `GetSigningKeys`, `GetLevelLadder` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GetRecordSummary` | — | — | — | — | tenant (named-panel contract) | scoped | scoped | — | — | — | — | — | ✓ |
| `GetLevel` | own | own | own | — | — | scoped | scoped | — | — | — | — | — | ✓ |
| `ListPromotionQueue`, `GetPromotionApplication` | own (application) | — | assigned | — | — | — | scoped | — | — | — | — | — | ✓ |

The Practitioner Advocate (`practitioner_advocate`, D-49) reads `GetRecord` and `GetLevelProgress` for assigned practitioners (masked) and never decides.

### 6.2 RLS policies

Every table: RLS enabled and forced. Writes go through `writer_record` only (no self-service policies: every owner change goes through a command so the C13, C15 and pause guards run). Append-only tables (`level_assignments`, `share_link_items`, `record_snapshots` except the guarded `render_status`, `record_texts`) carry `platform.forbid_mutation()` (or the narrower guard) and have no `update`/`delete` policies except `record_texts__delete__retention`. Helpers: `record.is_signer_for(request_id)` = `exists (select 1 from record.reference_letter_requests r where r.id = $1 and r.signer_user_id = (select app.uid()))`; `record.is_decider_for(application_id)` likewise on `assigned_decider_user_id`; both `stable security definer set search_path = ''`.

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| level_definitions | `level_definitions__select__public` | select | anon, authenticated, app_system | `true` |
| level_criteria_versions | `level_criteria_versions__select__public` | select | anon, authenticated | `status in ('published','superseded')` |
| level_criteria_versions | `level_criteria_versions__select__staff` | select | authenticated | `(select app.staff_can('levels:configure'))` (drafts) |
| level_criteria_versions | `level_criteria_versions__insert__writer`, `__update__writer` | insert, update | writer_record | `true` (freeze trigger guards) |
| level_assignments | `level_assignments__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| level_assignments | `level_assignments__select__staff` | select | authenticated | `(select app.staff_can('record:read', null, field_id))` |
| level_assignments | `level_assignments__select__system` | select | app_system | `true` |
| level_assignments | `level_assignments__insert__writer` | insert | writer_record | `with check (direction not in ('demotion','restoration') or (source = 'appeal_decision' and authorised_by_dr_id is not null))`; trigger `level_assignments__append_only` + `__direction_check` |
| current_levels, level_progress | `<table>__select__owner` / `__staff` / `__system` | select | authenticated, app_system | owner `practitioner_id = app.practitioner_id()`; staff `record:read` with field scope; system `true`; writes writer_record (projection, truncatable by rebuild) |
| promotion_applications | `promotion_applications__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| promotion_applications | `promotion_applications__select__decider` | select | authenticated | `(select record.is_decider_for(id))` |
| promotion_applications | `promotion_applications__select__staff` | select | authenticated | `(select app.staff_can('levels:decide', null, field_id))` |
| promotion_applications | `promotion_applications__insert__writer`, `__update__writer` | insert, update | writer_record | `true` |
| record_settings, entry_visibilities | `<table>__select__owner` / `__staff` | select | authenticated | owner; staff `record:read`; writes writer_record |
| record_descriptions | `record_descriptions__select__tenant` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'record_descriptions:approve')) or (select app.has_lab_permission(lab_org_id, 'projects:read'))` |
| record_descriptions | `record_descriptions__select__staff` | select | authenticated | `(select app.staff_can('record_descriptions:propose', lab_org_id))` |
| record_descriptions | `record_descriptions__select__owner_bound` | select | authenticated | `status in ('approved','superseded') and exists (select 1 from record.record_entries e where e.record_description_id = id and e.practitioner_id = (select app.practitioner_id()))` (practitioners never see proposals or decline notes) |
| record_descriptions | `record_descriptions__insert__writer`, `__update__writer` | insert, update | writer_record | `true` (freeze trigger) |
| record_entries | `record_entries__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| record_entries | `record_entries__select__staff` | select | authenticated | `(select app.staff_can('record:read', null, field_id))` |
| record_entries | `record_entries__select__system` | select | app_system | `true` |
| record_entries | `record_entries__insert__writer`, `__update__writer` | insert, update | writer_record | `true` (freeze trigger allows only `status → superseded`, `superseded_by_id` on final rows) |
| public_handles, share_links, share_link_items, record_snapshots | `<table>__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` (items via parent link) |
| public_handles, share_links | — (anon access) | — | anon | none: anon reaches them only through `record.public_record(handle)` and `record.share_link(token)` (`security definer`, return only the public projection) |
| verify_codes | `verify_codes__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| verify_codes | `verify_codes__select__staff` | select | authenticated | `(select app.staff_can('record:read'))` |
| verify_codes | — (anon access) | — | anon | only `record.verify_code(code)` (`security definer`); no table select |
| ~~signing_keys~~ | — (table removed, `35` R-079) | — | — | policies live on 26's `platform.signing_keys` |
| reference_letter_requests | `reference_letter_requests__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| reference_letter_requests | `reference_letter_requests__select__signer` | select | authenticated | `signer_user_id = (select app.uid())` |
| reference_letter_requests | `reference_letter_requests__select__staff` | select | authenticated | `(select app.staff_can('letters:assign', null, field_id))` |
| reference_letters | `reference_letters__select__owner` | select | authenticated | `exists (select 1 from record.reference_letter_requests r where r.id = request_id and r.practitioner_id = (select app.practitioner_id()))` |
| reference_letters | `reference_letters__select__signer` | select | authenticated | `(select record.is_signer_for(request_id))` |
| record_texts | `record_texts__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id()) and kind <> 'typed_signature'` (the signed letter body already shows the signature block) |
| record_texts | `record_texts__select__signer` | select | authenticated | `kind in ('letter_body','addressee','emphasis','note_to_signer') and exists (select 1 from record.reference_letter_requests r where r.practitioner_id = record_texts.practitioner_id and r.signer_user_id = (select app.uid()) and r.status in ('with_signer','drafting'))` |
| record_texts | `record_texts__insert__writer` | insert | writer_record | `true` |
| record_texts | `record_texts__delete__retention` | delete | app_retention | `true` (deletion receipt) |
| verify_lookup_counts | `verify_lookup_counts__select__owner` | select | authenticated | `exists (select 1 from record.verify_codes c where c.id = verify_code_id and c.practitioner_id = (select app.practitioner_id()))` |
| verify_lookup_counts | `verify_lookup_counts__select__staff` | select | authenticated | `(select app.staff_can('record:read'))` |
| `rv_*` views | `security_barrier` views | select | app_system (20's computation role) | pseudonymous; no names, handles or texts |

Storage (bucket `record-documents`, prefix `p/<practitioner_id>/record/…`): no direct `select` for `authenticated`; files are served by short-lived signed URLs issued after `GetRecord`, `GetReferenceLetter` or a valid share link passes. Public PDFs (a `pdf_only` link) stream through the share-link resolver, never as a public object.

## 7. Background jobs and schedules

All jobs are `platform.schedules` rows dispatched by 26's single cron and dispatcher, or queue/Workflow steps, calling `/api/jobs/:job` with a system actor (ADR-0020, which supersedes ADR-0003); each is idempotent on the key shown. Cron times are UTC; daily jobs use jittered minutes between 00:00 and 06:00 and the dispatcher caps concurrency at `platform.dispatch_max_concurrency` (`35` R-141).

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `record.refresh_entry_facts` | Queue, enqueued by `quality.review.approved`, `quality.challenge.decided`, `staffing.placement.extended` (debounce `record.fact_refresh_debounce_minutes` per entry); sweep `0 1 * * *` | `entry_id + window` | `RefreshEntryFacts` for `in_progress` entries | Retry with backoff; stale facts show their as-of time on E-35 |
| `record.finalise_sweep` | `15 1 * * *` | `entry_id` | Finalises any `in_progress` entry whose placement is `ended` (missed or dead-lettered event) | Alert if an entry stays `in_progress` > 24 h after its placement ended |
| `record.evaluate_level_criteria` | `10 5 * * *` (all; moved from 02:20 so it reads that night's `quality.compute_agreement` figures through `quality.GetLevelCriteriaFacts`, `35` R-141), plus Queue per practitioner (debounce `record.criteria_debounce_minutes`) on 16 events and `record.entry.finalised` | `practitioner_id + field_id + run_date` | §4.7: writes `level_progress`; `PromoteLevel` for automatic levels | Source query down → keep last values with as-of, no promotion that night; alert after 2 consecutive failed nights |
| `record.lapse_record_descriptions` | `10 6 * * *` | `description_id` | Lapses proposals past `approval_due_on`; resolves pending entries | Retry |
| `record.remind_description_approvers` | `0 9 * * 1-5` | `description_id + date` | Reminder to lab approvers `record.description_reminder_business_days` before `approval_due_on` (22) | Retry |
| `record.assign_letter_signers` | Queue on `record.letter.requested`; sweep `*/30 * * * *` for `unassigned` | `request_id + reassignment_count` | `AssignLetterSigner` | Nobody eligible for > `record.letter_unassigned_alert_hours` → alert `qa_lead` (A-12) |
| `record.letter_signing_watch` | `0 8 * * 1-5` | `request_id + date` | Reminder to signer 1 business day before `sign_by_on`; `ReassignLetterSigner` at `sign_by_on` + `record.letter_reassign_grace_business_days` | Alert on second reassignment |
| `record.render_letter_pdf` | Queue on `record.letter.signed` | `letter_id` | Renders the HTML letter to a tagged PDF through `PdfRenderer` (`35` R-152); `RegisterUpload`/`FinaliseUpload`; sets `pdf_file_id` | Retry up to `record.pdf_render_max_attempts`; HTML stays canonical |
| `record.render_record_pdf` | Queue on `record.snapshot.requested` | `snapshot_id` | §3.10 | as above; owner told on failure |
| `record.expire_share_links` | `5 * * * *` | `share_link_id` | `active` → `expired` past `expires_at`; edge cache purge | Retry |
| `record.purge_ephemeral_links` | `0 5 * * *` | `date` | As `app_retention`: hard-deletes links (and items) revoked or expired more than `record.ephemeral_link_retention_days` ago, keeps counts; deletion receipt | Retry |
| `record.rebuild_level_projections` | `40 3 * * *` | `date` | Recomputes `current_levels` from `level_assignments`; compares; reports drift | Alert on drift > 0 (P2) |
| `record.verify_signature_sample` | `0 4 * * 1` | `week` | Re-verifies a random sample of `record.signature_sample_size` valid codes against published keys and `payload_sha256`; checks keys.json matches the `purpose = record` rows of `platform.signing_keys` | Any failure → P1 incident (signing or storage integrity) |
| `record.resign_codes` | On `platform.signing_key.compromised` with `purpose = record` (Workflow, batches of `record.resign_batch_size`; `35` R-079) | `verify_code_id + new_key_ref` | Re-signs valid codes of the compromised key | Resumable; progress on A-29 tooling |
| `record.erase_after_deletion` | On `iam.account_deletion.completed` (as `app_retention`, after the D-08 window per kind; periods provisional, `35` R-132) | `closure_id + kind` | Deletes `record_texts` and `record-documents` files for the practitioner unless `platform.IsUnderLegalHold`; receipts | Retry; alert if not done by the D-08 due date |
| `record.promotion_clock_watch` | On `platform.sla_clock.at_risk` / `breached` for `SLA-PROMOTION` | `clock_id + event` | Alerts `qa_lead`; E-38 shows the practitioner the explained date | Retry |

Parameters read by these jobs and the commands above (`00` §12.3; commitment parameters in `ops.commitment_parameters`, the rest in `platform.config_parameters`; proposed defaults in brackets, never literals in code):

| Parameter | Used by | Proposed default |
|---|---|---|
| `C11.description_approval_business_days` | §3.2 lapse, E-35 copy | 5 |
| `C11.letter_sign_business_days` | `sign_by_on`, E-37 copy | 5 |
| `C18.promotion_decision_business_days` | `SLA-PROMOTION` (`35` R-136; §11 Q-8) | 10 |
| `C18.promotion_calibration_attempts_max` | §3.5 retakes | 2 |
| `record.letter_min_active_days` | letter eligibility without a completed engagement | 90 |
| `record.letter_open_requests_max`, `record.letter_signer_max_open` | request and signer load limits | 3, 10 |
| `record.letter_reassign_grace_business_days`, `record.letter_unassigned_alert_hours` | signer watch | 2, 24 |
| `record.description_reminder_business_days` | approver reminder | 2 |
| `record.handle_redirect_days` | old-handle redirects | 180 |
| `record.verify_rate_limit_per_minute`, `record.verify_turnstile_after_misses` | verify edge controls | 20, 5 |
| `record.public_cache_seconds` | public page `max-age` | 300 |
| `record.fact_refresh_debounce_minutes`, `record.criteria_debounce_minutes` | refresh and evaluation queues | 15, 60 |
| `record.pdf_render_max_attempts` | PDF jobs | 5 |
| `record.signature_sample_size`, `record.resign_batch_size` | integrity jobs | 200, 500 |
| `record.ephemeral_link_retention_days` | link purge (`ephemeral` category) | 90 |

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| Ed25519 signing through 26's `ArtifactSigner` (WebCrypto in the Worker; registry `platform.signing_keys`, private key `RECORD_SIGNING_KEY_<key_ref>` in Doppler → Workers secret; `35` R-079) | in-process | `ArtifactSigner.sign('record', canonicalPayload)` → `{key_ref, signature}` | Canonical payload bytes → signature | No active `record` key or probe fails → `RECORD.NO_ACTIVE_SIGNING_KEY`; entries finalise without a code and a backfill job issues codes when fixed (alert P1) | Doppler Developer free (`02` row 19); none |
| Cloudflare Workers Rate Limiting binding + Turnstile | in | edge middleware on `/r/verify/*`, `/r/s/*` | Per-IP counters (not stored), challenge tokens | Binding unavailable → fall back to a Postgres per-minute counter keyed by a salted, daily-rotated IP hash (not retained beyond the day) | Included (`02` rows 13, 14) |
| Edge cache / ISR for `/r/:handle` | out | tag revalidation on Record events | Rendered public pages | Purge failure → short `max-age` bounds staleness to `record.public_cache_seconds` | Workers Paid included (`02` row 1) |
| Supabase Storage bucket `record-documents` | in/out | `platform.RegisterUpload`, `FinaliseUpload`, `IssueSignedUrl` | Record and letter PDFs | Upload failure → render retried | 1 GB Free → Pro (`02` row 7); PDFs are ~100 KB each, so ~10,000 snapshots fit before the trigger |
| PDF renderer | out | 26's `PdfRenderer` port (shared with 17 statements, 18 notices, 20 Ledger PDFs): Cloudflare Browser Rendering from a Workflow step, fallback `pdf-lib`; output signed with `ArtifactSigner` | HTML → tagged PDF | Unavailable → "PDF is being prepared" with retry; HTML is canonical | Browser Rendering included time **[verify]** (`02`; `35` R-152; §11 Q-11 resolved) |
| QR code generation | in-process library | `QrPort.svg(url)` | Verify URL → SVG | — | No vendor |
| 22 Communications (Resend underneath) | out (events; 22's catalogue-driven subscriber, `35` R-034) | notification types `record.entry_finalised`, `record.letter_update`, `record.description_approval_needed` (v1), `record.level_changed` (`35` R-045); `record.letter_signer_task`, `record.promotion_update`, `record.promotion_decided`, `record.entry_updated` and `staff.promotion_decision_at_risk` (v1, integration round 2; `record.entry_added` has no type: E-35 shows new entries and `record.entry_finalised` tells the practitioner) | Notifications (in-app first; email per S-24 preferences) | Send failures handled in 22 | Resend 100/day (`02` row 9) |
| 26 Platform | in-transaction | `StartClock`/`StopClock`/`ExplainBreach` (`SLA-PROMOTION`), `getParameter`, `RecordAudit`, outbox | Clocks, N values, audit | — (same database) | — |
| 18 Standing | in (kernel) / in (events) / sync | `RecordDecision`, `standing.GetDecisionRecord`, `standing.GetActiveRestrictions`, `standing.GetReviewableDecision` (E-38 route) | DRs, remedy validation, restriction checks | Kernel failure aborts the command; remedy DR lookup failure → retry, then dead letter | — |
| 16 Quality | sync / events | `quality.GetRecordReviewFacts`*, `quality.GetLevelCriteriaFacts`*, `quality.GetReviewRecord` (E-26 link); calibration through `record.promotion.submitted` → 16 and `quality.calibration_round.completed` → 19 (no command, `35` R-058) | Review figures with n, calibration rounds | Facts unavailable → finalisation retried; criteria keep last values | — |
| 14 Staffing | sync | `staffing.GetPlacementSummary`*, `staffing.ListReferralLinks`, `staffing.CountDirectoryViews`* | Role, dates, end kind; conflict facts; profile-view counts | Finalisation retried; decider assignment deferred | — |
| 13 Labs | sync | `labs.GetEngagementTerms` (sector, Standard versions, client-name release flag, `client_name_disclosure`, `35` R-159) | Terms | Description proposal refused (fail closed) | — |
| 15 Work | sync | `work.GetEngagementTimeStats`, `work.ListCompletedTraining`* | Hours, briefs, training | Hours omitted with as-of; criteria keep last values | — |
| 12 Vetting | events / sync | `vetting.GetQualificationResult`* | Qualification label, band, date | Entry creation retried | — |
| 11 Profile | sync | `profile.ListRecordCredentials`*, `profile.GetPseudonymousProfile`, `profile.GetTaxonomy` | Verified credentials for the masthead; field labels and parents | Section-level degradation on E-35 and the public page ("Credentials unavailable since hh:mm"); never shows unverified claims | — |
| 17 Pay | sync | `pay.GetPublicPaySheet` | Rate cards by field and level (pay steps) | E-38 shows the last read step with as-of | — |
| 20 Open Ledger | out (views) / sync | §2.3 views; `ledger.GetLedgerFigure` | Level counts, letters, verifications; figures for E-38 and M-08 | 20 keeps the last frozen figure | — |
| 10 Identity | sync / events | `iam.CheckPermission`, `iam.ListDeclaredConflicts`*, export registry | Grants, conflicts, export | Conflict lookup down → assignment refused (fail closed) | — |

`*` marks a query this module needs that the owning module now lists on its §5.2 under `35` R-070 (§11 Q-9 resolved).

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| E-35 | My Practice Record | v1 (MVP subset: masthead, engagements list, basic PDF) | Primary | `GetRecord` | `SetEntryVisibility`, `RequestRecordPdf` |
| E-36 | Record sharing and verification | v1 | Primary | `GetSharingSettings`, `GetPublicRecord` (preview) | `UpdateRecordSettings`, `EnablePublicRecord`, `DisablePublicRecord`, `SetIndexable`, `CreateShareLink`, `RevokeShareLink`, `RequestRecordPdf`, `RevokeVerifyCode` (PDF codes) |
| E-37 | Reference letter request | v1 | Primary | `ListReferenceLetters`, `GetReferenceLetter` | `RequestReferenceLetter`, `WithdrawLetterRequest` |
| E-38 | Levels and progress | v1 | Primary | `GetLevelProgress`, `GetLevelLadder`, 18 `GetReviewableDecision` (declined route) | `ApplyForLevel`, `StartAnotherCalibrationRound`, `WithdrawPromotionApplication` |
| Public Practice Record (`/r/:handle`, D-66 candidate) | Public Record | v1 | Primary | `GetPublicRecord` | — |
| Private share link (`/r/s/:token`, state of the D-66 public page) | Shared Record | v1 | Primary | `ResolveShareLink` | — |
| Record verification page (`/r/verify/:code`, D-66 candidate) | Verify | v1 | Primary | `VerifyCode`, `GetSigningKeys` | — |
| Reference letter document view (`/record/references/:id`, D-66 candidate) | Letter view (owner and signer modes) | v1 | Primary | `GetReferenceLetter`, `ListLetterRequestsForSigner` | `OpenLetterDraft`, `SaveLetterDraft`, `SignReferenceLetter`, `DeclineReferenceLetter` |
| M-08 | Levels and Referees | v1 | Contributes (data; primary 23) | `GetLevelLadder` (23 cites it instead of `GetLevel`, `35` R-028) | — |
| M-09 | The Practice Record | v1 | Contributes (inline verify tool; primary 23) | `VerifyCode` | — |
| L-08 | Practitioner directory | v1 | Contributes (Record summary on cards; primary 14) | `GetRecordSummary` (through 14 `GetDirectory`) | — |
| L-09 | Practitioner profile (client view) | v1 | Contributes (Record tab, level badge; primary 14) | `GetRecordSummary` | — |
| L-04, L-01 | Project overview, Organisation home | MVP/v1 | Contributes (L-01 "Action needed" row and L-04 "Record descriptions" panel, v1, `35` R-159; primary 13) | description list via `record_descriptions__select__tenant` | `ApproveRecordDescription`, `DeclineRecordDescription`, `WithdrawNamedCredit` |
| A-07 | Project control room | MVP | Contributes (Record description proposal; primary 13) | — | `ProposeRecordDescription` |
| A-12 | Referee management | v1 | Contributes (promotions tab, letter signer assignment, levels configuration; primary 16) | `ListPromotionQueue`, `GetPromotionApplication` | `AssignPromotionDecider`, `ReassignPromotionDecider`, `DecidePromotion`, `ReassignLetterSigner`, `DraftLevelCriteria`, `PublishLevelCriteria` |
| E-14 | Qualification result | MVP | Contributes ("Added to your Record"; primary 12) | `GetRecord` (entry link) | — |
| E-15 | Home | MVP | Contributes (new entry tile, level; primary 14) | `GetLevel`, `GetRecord` (latest entry) | — |
| E-26 | Review record | MVP | Contributes (link from E-35; primary 16) | — | — |
| E-40 | Engagement ending notice | MVP | Contributes ("Your Record now includes …", "Request a reference letter"; primary 14) | `GetRecord` (entry preview; 14 does not subscribe to `record.entry.finalised`, `35` R-065) | — (E-37 entry) |
| E-43 | Review outcome | MVP | Contributes ("what changes now" for Record and level; primary 18) | `GetRecord`, `GetLevelProgress` (history) | — |
| E-45 | Referee workspace entry | v1 | Contributes (letter signing tasks, Panel Lead promotion reviews; gating by level; primary 16) | `GetLevel`, `ListLetterRequestsForSigner`, `ListPromotionQueue` | `DecidePromotion` |
| E-46 | Standards authoring | v2 | Contributes (level gate; primary 13) | `GetLevel` | — |
| E-49 | Settings: privacy and data | MVP | Contributes (Record exporter; primary 10) | `ExportPractitionerData` | — |
| E-51 | Delete account | MVP | Contributes (Record consequences shown before confirm; primary 10) | `GetRecord` (counts of shared links and letters) | — |
| E-54 | Support tickets | MVP | Contributes ("Something's wrong on my Record" ticket category; primary 24) | — | — (support proposes `data_correction`) |

## 10. Invariants and edge cases

### 10.1 Invariants

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| REC-1 | Record entries are created only by system commands handling upstream events or signed letters; no command accepts free-text facts from staff or the practitioner (C11) | Command catalogue (no such input) + static check that only subscribers call `CreateRecordEntry` | `record.entries_created_only_from_events` |
| REC-2 | A `final` entry never changes; corrections are new versions in the same lineage with a DR and a new verify code | Trigger `record_entries__freeze` + supersede command | `record.final_entry_immutable` |
| REC-3 | Facts never contain pay: the facts schema rejects keys matching `amount|rate|pay|earn`, and no query of this module joins `pay.*` except `GetPublicPaySheet` for the ladder (P4). The one pay event this module hears, `pay.rate_method.published`, belongs to that ladder exception: `onRateMethodPublished` only checks ladder coverage and revalidates E-38 and M-08, and writes nothing into facts (the module-graph check allows exactly this subscription) | zod schema + module-graph test | `record.no_pay_on_record` |
| REC-4 | Every valid verify code's signature verifies against its key's public key over the stored canonical payload, and `payload_sha256` matches | Issue path + weekly sample job | `record.verify_code_signature_valid` |
| REC-5 | A client name appears in any shared or public output only when the bound description has `named_credit_allowed`, the lab's disclosure is `permitted`, and the owner's `show_client_name` is on (C13) | Query projection + command guard | `record.client_name_requires_permission_and_opt_in` |
| REC-6 | New entries default to `private`; the public page is `noindex` unless the owner opted in (C15, D-18) | Defaults + header middleware | `record.default_private`, `record.public_page_noindex_default` |
| REC-7 | Revoked or expired links and released handles return no name, entry or count | Resolver function returns the fixed pattern | `record.revoked_link_leaks_nothing` |
| REC-8 | (X13, C18) A level is lowered only by `ApplyLevelChangeFromAppeal` with a published 18 appeal-decision DR naming that effect; `level_assignments` is append-only | Insert policy check + direction trigger + `forbid_mutation` + DR validation | `record.level_lowered_only_via_appeal_effect`, `record.level_assignment_append_only` |
| REC-9 | Every level shown with a pay step reads it from 17's published method in force; this module stores no amount | Schema (no money columns) + `PublishLevelCriteria` guard | `record.level_pay_step_from_published_method` |
| REC-10 | Promotions to Referee and above are decided by a human who satisfies the decider rule in the field (or its parent), is not the applicant and is not conflicted; the system never declines (C10, X6) | `DecidePromotion` guard + `RecordDecision` field gate + no system path | `record.promotion_decider_field_qualified`, `record.no_automated_promotion_decline` |
| REC-11 | A declined promotion stores reasons per unmet criterion with what would meet it, and has an appeal route (C8 style, C18) | Check constraint on `decline_reasons` + DR review route | `record.promotion_decline_has_reasons_and_route` |
| REC-12 | A letter signer holds a level of rank ≥ `referee` in the practitioner's field, is not the practitioner, and is not restricted; every factual claim in a signed letter traces to a Record entry (C10, C11, P2) | Assign and sign guards + claim tracer | `record.letter_signer_same_field`, `record.letter_claims_trace_to_entries` |
| REC-13 | One open promotion application per practitioner, field and target level; one effective description per engagement; one `active` signing key per purpose (enforced by 26's `platform.signing_keys` partial unique index) | Partial unique indexes | `record.one_open_application`, `record.one_effective_description`, `record.one_active_signing_key` |
| REC-14 | `current_levels` equals the latest `level_assignments` row per practitioner and field | Rebuild job drift check | `record.current_levels_match_history` |
| REC-15 | Account deletion revokes entry and snapshot codes and disables public output in the same transaction as the handler; texts are erased by `app_retention` with receipts (C15, D-08) | Handler + retention job | `record.deletion_revokes_entry_codes` |
| REC-16 | An in-progress entry is never visible outside the owner view and has no verify code | Resolver filters + `IssueVerifyCode` guard | `record.in_progress_not_shareable` |
| REC-17 | Verify lookups store no IP, referrer or user agent; counts only | Function signature + schema | `record.verify_lookup_stores_no_personal_data` |
| REC-18 | Lab-facing Record summaries are pseudonymous and never include another tenant's client names (X10, D-19) | Read-model contract test | `record.lab_summary_pseudonymous` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| New practitioner with nothing yet | E-35 shows masthead and verified credentials; honest empty state with the "safe to share under your NDA" line; no fake entries | E-35 |
| MVP subset | E-35 renders masthead, engagements (title, sector, dates, outcome) and a basic PDF (`is_mvp_basic`, no codes); seals, codes and per-item visibility arrive in v1; "Shareable links coming in [quarter]" only when the date is committed (copy gate) | E-35, D-73 |
| Engagement still running | Entry `in_progress`, owner view only, no code | E-35 |
| Client never answers the description proposal | Lapses after `C11.description_approval_business_days`; sector default stays; entry resolved and verifiable | E-35, Q-2.3 |
| Client withdraws named credit after sharing | New approved version without credit; entries superseded; the name disappears from every link and the public page at once; old codes say "superseded" | C13 |
| Early ending | Neutral outcome category ("Ended by client, notice given"); reason category only if the owner opts in; a performance label only when upheld through C4, and then owner-only | Q-2.2, D-18, D-03 |
| Challenge open on a review counted in the entry | "Under review: may change"; the entry stays shareable; a changed outcome supersedes it with a new code | E-35, E-28 |
| Account review about authenticity | New entries cannot be shared publicly or by link until it closes; existing shares stay; levels untouched; the owner view says exactly that | E-35, C18 |
| Practitioner restricted at `account` scope | Record and level stay visible to the owner in the limited shell; automatic promotion deferred; applications refused with the reason | D-04, C18 |
| Level changed by an appeal decision | History shows the change with a link to E-43; entry for the new level; 16 lapses Referee qualification if below `referee` | E-38, X13 |
| Overturned promotion decline | Remedy `restore_level` → promotion with `source = appeal_decision`; history links E-43 | E-38, 18 §4.5 |
| Panel Lead is also staff (D-17) | Acts as decider only on the host whose actor kind matches the rule; never decides their own or a conflicted application | D-17, `00` §5.1 |
| Only one field-qualified decider exists and is conflicted | Application stays `under_review`, alert to `qa_lead`; external reviewer route as in 18; clock continues and any breach is explained | D-73, K4 |
| Signer unavailable or past the sign-by date | Reassigned to another eligible signer; the practitioner is told who; draft resets to the generated draft | E-37 |
| No eligible signer in a small field | Request stays `unassigned`; `qa_lead` alerted; the parent field's Panel Lead may sign (taxonomy parent), and the letter says so | E-37, Q-2.6 |
| Signer declines because the client terms limit detail | Reason "We can't describe [engagement] beyond its sector under the client's terms" with a sector-only alternative | E-37 |
| Signer edits the draft to add a claim with no entry | Sign refused with the untraceable sentences highlighted | P2, E-37 |
| Practitioner wants to edit the letter | Not possible; they add a note to the signer | E-37 |
| Handle changed | Old handle 301-redirects for `record.handle_redirect_days`; 11 cannot reassign it to someone else within that window | E-36, 11 |
| Code typed in lower case or with `O` for `0` | Normalised; found (M-09 copy fixed to "Codes are not case-sensitive; check with the practitioner", `35` R-015, §11 Q-15) | `00` §3.3, M-09 |
| Brute-force guessing of codes | Per-IP rate limit, Turnstile after repeated misses, 45-bit space; `rate_limited` page shows the actual retry time | S-01, M-09 |
| Superseded entry looked up | Current version's facts and "Updated on [date]; earlier version superseded" | E-36 |
| Account deleted, letter code looked up | "Reference letter issued [date], valid at issue" without the holder's name (provisional policy, `35` R-132; D-08); entry codes "no longer available at the owner's request" | E-36, Q-2.5, D-08 |
| PDF looked up after an entry it contains was superseded | Snapshot code stays `valid` for the document as issued; the page lists which contained entries were later superseded | E-36 |
| Signing key compromised | 26 marks the key compromised; 19 re-signs its codes on `platform.signing_key.compromised`; verify page shows "re-signed on [date]"; keys.json lists the compromise | §4.11, `35` R-079 |
| Credential expires after a PDF was issued | The PDF stays as issued; live views show "Was active until [date]" (D-18, 11) | D-18 |
| Practitioner hides a verified credential publicly | `hidden_credential_ids`; 11 still uses it for matching | D-18, 11 Q-13 |
| Hours | Stored, never shown unless the owner turns on `show_hours` (globally) and the entry flag | Q-2.1, D-18 |
| Lab views a profile in L-09 | Pseudonymous summary; client names only for the viewer's own engagements; public Record link only with consent | L-09, D-19, D-78 |
| Pay-step copy before counsel signs off | Gated copy renders the pre-live variant (D-16, D-17); the ladder can still show criteria marked "Draft" | M-08, D-16 |
| Rate method published without a step for a level | Alert; E-38 and M-08 show the last published step with its as-of date; never a blank or a guess | REC-9 |
| Practitioner admitted to two fields | Two level histories; headline level is the highest; criteria evaluated per field | §11 Q-1 |
| Mobile and no JavaScript | E-35–E-38 and the public, link and verify pages work at 390 px; forms are Server Actions; the public page is SSR with no JS | E-35, E-36 |

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-1 | Are levels held per field or globally? | D-57, E-38, M-08, 16 (field-scoped Referee) | **Resolved by `35` R-028.** Per field (`level_assignments.field_id`); the headline level is the highest across fields; 17 rate cards and 16 eligibility read the field's level | No (v1) |
| Q-2 | Handle ownership is split between 11 (`ClaimHandle`) and 19 (`public_handles`) | `03` §3.2, §3.10, 11 §11 Q-11 | **Resolved by `35` R-014.** 11 owns the string and uniqueness; 19 owns publication, indexability and redirects, created from `profile.handle.claimed` | No |
| Q-3 | Handle length: E-36 says 3–30 characters, 11 allows 3–40 | E-36, 11 `ck_practitioners__handle` | **Resolved by `35` R-014** (11 tightens `ck_practitioners__handle`; 19 mirrors it in `public_handles`). Tighten 11's check to `^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$`; 19 mirrors whatever 11 enforces | No |
| Q-4 | Do reference letters remain verifiable after account deletion? | D-08, Q-2.5, C15 | **Resolved by `35` R-132** (built as a provisional policy, `is_provisional = true`; D-08 sets the value). "Issued [date], valid at issue", signer role only, no holder name; Legal to confirm against GDPR erasure; otherwise revoke | Yes for v1 (not MVP) |
| Q-5 | Where and how does the client approve Record descriptions? No blueprint page exists, and the SOW clause is not drafted | Q-2.3, D-18, L-03, L-04 | **Resolved by `35` R-159** (v1; 13 exposes `client_name_disclosure` in `GetEngagementTerms`). SOW Record clause with a default "approve within N business days, else sector-only"; L-01 Action-needed row and an L-04 "Record descriptions" panel; email link to L-04 | No (v1) |
| Q-6 | Is the signer's time on a reference letter paid, and how? | C1, E-37, 15, 17 | **Resolved by `35` R-111** (fixed paid unit, sources `record.letter.signed`/`.declined`; v1). Yes: a fixed paid unit per signed or declined letter via a 17 rate card (`pay_subject = reference_letter`) until 15 adds a `reference_letter` work subject | No (v1) |
| Q-7 | Calibration sequencing with 16: 16 schedules a `referee_calibration` round after `record.level.changed`, 19 requires it before the decision | D-57, 16 §3.5, E-38 | **Resolved by `35` R-057, R-058** (19 emits `record.promotion.submitted`; 16 starts the round and reuses it). 19 requests the round before the decision; 16's `ProposeRefereeQualification` accepts a calibrated round within `quality.referee_calibration_valid_days` and does not schedule another | No (v1) |
| Q-8 | `SLA-PROMOTION` is not in the `00` §12.2 catalogue | E-38 "decision by [date]", C18 | **Resolved by `35` R-136** (`SLA-PROMOTION` seeded for v1 from the `31` §9.7 catalogue). Add `SLA-PROMOTION` (target `C18.promotion_decision_business_days`, no pauses) to 26's clock definitions and the Ops catalogue | No (v1) |
| Q-9 | Sync queries not yet on owners' surfaces: `staffing.GetPlacementSummary`, `staffing.CountDirectoryViews`, `quality.GetRecordReviewFacts`, `quality.GetLevelCriteriaFacts`, `work.ListCompletedTraining`, `vetting.GetQualificationResult`, `profile.ListRecordCredentials`, `iam.ListDeclaredConflicts` | `03` §3 | **Resolved by `35` R-070** (all eight queries added to the owners' §5.2; R-001 settles the qualification-result payload names). Add to the owning modules (all read-only, practitioner-scoped, pseudonymous where returned to labs) | Yes for the MVP subset: `GetPlacementSummary` and `GetRecordReviewFacts` |
| Q-10 | Events and names beyond `03` §3.10 | `03` §3.10, 23 §9 | **Resolved by `35` R-024, R-028, R-031** (`03` is regenerated from module documents and `31` §3). Add the *(new)* events in §5.3 and `RestoreRecordEntry`, `GetLevelLadder` to `03`; 23's page map should cite `GetLevelLadder` rather than `GetLevel` | No |
| Q-11 | PDF renderer for Record snapshots and letters | `02`, 18 §11 Q-14 | **Resolved by `35` R-152** (26's `PdfRenderer`: Cloudflare Browser Rendering, fallback `pdf-lib`). One shared platform renderer for statements, notices and Record PDFs; HTML is canonical until chosen | No (HTML canonical; MVP basic PDF can use the same path) |
| Q-12 | What may labs see in L-09's Record tab without the practitioner's consent? | D-19, D-78, C15, L-09 | Counts by brief type and field, Referee agreement with n, challenge counts, qualifications and level; no other tenant's client names or engagement titles; named view only with named-credit consent | No (v1) |
| Q-13 | Credentials as Record facts: 11 expects 19 to write credential facts and supersede them on withdrawal, while 19 renders credentials live from 11 | 11 §1.3 C11, 11 `profile.credential.withdrawn` consumers | **Resolved by `35` R-068, R-057.** Render live from 11 (no entries, no per-credential code); a PDF snapshot's signed payload includes the credentials shown at issue; `quality.referee.qualified` likewise adds no entry because the level entry is the fact | No |
| Q-14 | Pay-step display and employment-indicator risk of level pay steps | D-16, D-17, D-30, C18, C20 | Default adopted per `35` R-166 (D-16, D-17). Show the published step from 17 behind a C18 copy gate; counsel wording first; 17 should refuse to publish a method that lacks a card for a level with published criteria | Yes for v1 copy |
| Q-15 | M-09 says verify codes are case-sensitive; `00` §3.3 says case-insensitive | M-09, `00` §3.3 | **Resolved by `35` R-015.** Fix M-09 copy: "Codes are not case-sensitive; check with the practitioner." | No |
| Q-16 | Promotion decider: Panel Lead (practitioner) or staff QA lead, per level | D-57, M-08 "a Panel Lead reviews the evidence", D-17 | `decider_rule`: Referee → `panel_lead_or_qa_lead_in_field`; Standards Author and Panel Lead → `panel_lead_in_field` with a QA lead fallback while a field has no Panel Lead | No (v1) |
| Q-17 | Should an open authenticity review pause sharing of new entries at all? | E-35 state, C4, C11 | Keep the E-35 rule (new entries only, existing shares untouched); 18's `pauses_new_record_sharing` is set only for authenticity reasons | No |
| Q-18 | Who may correct a Record entry when an upstream fact was wrong? | C11, E-35 "Something's wrong" | Fix at source first; then `data_correction` re-derivation, two-person (`qa_lead` or `delivery_lead` + second), DR `RECORD/supersede`; never a free-text edit | No |
| Q-19 | After `35` R-032, 22 has no notification type for `record.letter.signer_assigned`, `record.letter.requested`, `record.promotion.submitted`, `.assigned`, `.decided`, `.withdrawn` or `record.entry.superseded`, so the signer's task, the practitioner's "With [name]" line, promotion progress and the "entry was updated" notice are page-only (E-37, E-38, E-45, E-35) | E-37, E-38, C11, C18, `35` R-032, R-034 | **Resolved in integration round 2:** 22 adds `record.letter_signer_task` (signer, `event_user:signer_user_id`, action needed), `record.promotion_update` (in-app), `record.promotion_decided` (not for `promoted`, which `record.level_changed` tells), `record.entry_updated` (in-app) and `staff.promotion_decision_at_risk` (all v1, `22` §2.2); `record.letter.requested` and the requester's "With [name]" line stay page-only (E-37) | No (v1) |
