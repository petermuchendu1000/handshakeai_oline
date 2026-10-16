# 14 · Panels, Matching & Staffing

*Module 14 · Code STF · Schema `staffing` · Owner: Supply ops (panels, intake, matching) with Delivery (offers, placements, endings) · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 11 Profile (C/S: fields, verified credentials, availability, private minimum, snooze, pseudonyms, taxonomy) · 12 Vetting (C/S: `vetting.application.decided`, qualification results, `CheckEligibility`) · 13 Labs (C/S: engagements and terms, projects, SOW schedule, engagement notices, rate raises) · 17 Pay (C/S, sync query `pay.CalculateWindDown`; payout-method readiness) · 15 Work (PL: training completion, weekly hours actuals) · 16 Quality (PL: calibration results, Referee qualification) · 18 Standing (OHS kernel `RecordDecision`, `OpenAccountReview`; PL restrictions) · 19 Record (PL: level) · 25 Ops (PL: Protected opt-in and step-away; OHS commitment parameters) · 26 Platform (SK: outbox, audit, SLA clocks, config, files) |
| Depended on by (downstream) | 12 (sync `GetPanelCapacity`; `staffing.panel.intake_changed`) · 13 (`panel_spec.confirmed`; wind-down billing now reads 17's accepted pay lines, `35` R-094) · 15 (placements gate brief issue) · 17 (locked rates via `GetPlacementTerms`, wind-down accrual, referral bonus) · 18 (ending notices into Standing history) · 19 (placement started/ended into the Record) · 20 (reporting views for LG-OFFERED, LG-WAIT, LG-NOTICE, LG-TTFE, LG-RATE-CHG; LG-SECTOR is 13's, `35` R-008) · 22 (offer, notice, waitlist emails) · 11 (`offer.accepted` triggers client-required checks) |
| Commitments enforced | C2 notice or wind-down pay, fail closed · C3 Rate Lock (no decrease path), "pays less" label, offer revisions never worsen terms · C7 Work-First Intake, no forecast means waitlist only, published wait never shorter than computed, referrals only into panels with work · C13 sector label on every offer · C14 Protected opt-in gate in matching · C17 offer rate only from the published rate card, per-practitioner overrides upward only · C20 labs specify requirements, never pick or rank individuals · C9 monitoring policy and proctoring disclosure carried from the listing into the offer · C4 quality-based endings routed through an account review · C19 signatures over the hash of the exact document text |
| Blueprint pages | Primary: E-15, E-16, E-17, E-18, E-19, E-20, E-40, E-44, M-18, M-19, L-07, L-08, L-09, A-05, A-08, A-10 · Contributes: E-05, E-23, W-07, L-04, M-03, M-04 |
| Decisions referenced | D-02, D-03, D-07, D-11, D-17, D-27, D-33, D-38, D-39, D-41, D-47, D-56, D-69, D-70, D-74, D-78 |

## 1. Purpose

This module keeps supply honest and turns admitted practitioners into staffed engagements on locked terms. It owns the field **panels** and their Work-First Intake (C7): how many places are open, the waitlist order, the demand forecast behind the decision and the expected wait we publish. It owns the pre-account "notify me" list (M-19) and referrals (v1). On the demand side it owns the lab's **panel spec** (L-07) and the **matching** that proposes, with stated reasons and no hidden score, which admitted practitioners should be offered which engagement. It then owns the **offer** (terms snapshot, revisions, expiry), the **placement** (accepted participation with Rate Lock, C3), the onboarding checklist that gets a practitioner to their first paid brief, and the **ending notice** with wind-down pay (C2).

It does not decide admission (12 decides; this module only applies capacity), does not define engagements or their terms template (13), does not issue briefs (15), does not price anything (17 owns rate cards and computes wind-down), and does not restrict anyone (18). It never lets a lab choose, rank or remove an individual practitioner (C20, AP12).

### 1.1 Responsibilities

- Panels per field / sub-field, panel memberships (`admitted`, `waitlisted`, `inactive`) created from human vetting decisions, with atomic capacity accounting.
- Versioned intake settings (places, waitlist order rule) with a recommendation computed from the demand forecast, a reason and approver above recommendation, and a Decision Record (DR) on every change.
- Weekly demand forecasts per field (signed-SOW hours + weighted pipeline hours) and capacity; recommended places; the published expected wait (LG-WAIT) and slip notifications (D-41).
- Pre-account waitlist subscriptions with double opt-in, one notification per opening, one-click leave.
- Panel specs per project (requirement rows `must` / `preferred`, composition targets), confirmation and change requests.
- The matching method: a published, versioned matching policy; a candidate-features projection; match runs that evaluate hard eligibility gates and order eligible practitioners by published tiers; fairness constraints; structured, renderable reasons for practitioners, staff and (in aggregate) labs.
- Offers with immutable terms revisions, the "pays less" label, expiry and a place reservation per open offer.
- Typed document signatures over the exact document hash (E-18).
- Placements with Rate Lock, upward-only rate changes, hours reductions treated as partial endings, onboarding steps and readiness.
- Ending notice batches and per-placement ending notices with wind-down amounts from 17, two-person approval for early endings, amendments that can only favour the practitioner, acknowledgement, and the end-of-placement job.
- Referral codes and referrals (v1), attribution and qualification for a bonus that 17 pays.
- Reporting views for the Open Ledger.

### 1.2 Out of scope

- Application checklist, qualification results and the admit / waitlist / decline decision itself: 12 Vetting.
- Engagement definitions, public listings (M-05), terms templates, Standards, engagement notices (E-25), lab billing of wind-down (D-33): 13 Labs.
- Brief reservation, Work log, training-module content and progress: 15 Work.
- Calibration rounds and their results, Referee qualification: 16 Quality.
- Rate cards, the wind-down calculation formula, accrual of wind-down and referral bonus lines, payout setup: 17 Pay.
- Restrictions, account reviews, appeals, conflict exclusions, the DR ledger: 18 Standing.
- Record entries written when a placement starts or ends: 19 Record.
- Rendering and sending of emails and in-app notifications: 22 Communications.
- Protected Assignment consent and exposure caps: 25 Ops.
- Pseudonym generation and the pseudonymous profile (L-09 credentials tab): 11 Profile.

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C2 Notice and Wind-Down Pay | `IssueEndingNotices` calls `pay.CalculateWindDown` in the same transaction and refuses to issue (`STAFFING.WIND_DOWN_UNAVAILABLE`) if it fails; `end_on` defaults to issue date + notice days; shortfall > 0 requires a wind-down amount > 0 and a second approver; amendments may only extend `end_on` or raise the amount | `staffing.ending_notice_fails_closed_without_wind_down`, `staffing.ending_amendment_never_worsens_terms` | LG-NOTICE |
| C3 Rate Lock | `placements.locked_rate_minor` can only increase: domain guard, trigger `placements__rate_never_decreases`, column-level `UPDATE` grant only to the `RaisePlacementRate` function | `staffing.placement_rate_never_decreases` | LG-RATE-CHG |
| C3 "pays less" label | `SendOffers` computes `pays_less` against the practitioner's most recent placement in the same field and rate unit; the flag and comparison are stored on the offer revision and cannot be cleared | `staffing.offer_pays_less_label_mandatory` | LG-RATE-CHG (footnote) |
| C3 offer revisions | `ReviseOffer` rejects any revision that lowers rate, notice days or maximum wind-down, or removes a document summary | `staffing.offer_revision_never_lowers_terms` | — |
| C7 Work-First Intake | `AdmitToPanel` takes a row lock on the panel and converts an admit beyond `places_remaining` into `waitlisted`; no current forecast ⇒ intake forced to `waitlist_only`; published expected wait `>=` computed wait (check constraint) | `staffing.admit_beyond_intake_becomes_waitlist`, `staffing.no_forecast_forces_waitlist_only`, `staffing.published_wait_never_shorter` | LG-WAIT, LG-OFFERED |
| C7 referrals | `CreateReferralLink` only for panels with intake `open` or an open engagement; links pause automatically when intake closes | `staffing.referral_only_into_panels_with_work` | — |
| C13 Client Clarity | Offer terms schema requires `sector_label`; `SendOffers` rejects a terms snapshot without it | `staffing.offer_requires_sector_label` | LG-SECTOR (13's `labs.rv_engagements`) |
| C14 Protected Assignments | Matching gate G9: Protected engagements only match practitioners with an active opt-in for the category and no step-away | `staffing.protected_requires_opt_in` | — |
| C17 Pay-Setting Method | Offer rate equals the rate card amount for (brief type, field, level) or more; overrides below the card are rejected; location differences only through the published method version | `staffing.offer_rate_not_below_rate_card` | LG-PAY-MED (input) |
| C20 / AP12 Labs direct work, not people | No lab-callable command takes a practitioner ID except v1 shortlist under a named-panel contract (D-78); lab read models return pseudonyms and suppressed counts only | `staffing.lab_commands_never_target_individuals`, `staffing.lab_read_models_pseudonymous` | — |
| C9 Output, not keystrokes | Offer terms carry the engagement's monitoring policy; a proctoring term not disclosed on the listing is rejected | `staffing.offer_monitoring_matches_listing` | — |
| C4 Reasons and Review | `ENG-END/quality` endings must reference evidence and open an account review through the 18 kernel in the same transaction | `staffing.quality_ending_opens_account_review` | LG-REMOVALS (input) |
| C19 Plain Contract | A signature row stores the SHA-256 of the exact rendered text and the plain-summary version; signing a document whose hash changed since the offer revision is rejected | `staffing.signature_binds_document_hash` | — |

## 2. Entities

All tables live in schema `staffing`. Typed ID prefixes this module adds to `00_conventions.md` §3.2 (`ofr` and `plc` already exist):

| Prefix | Entity | Prefix | Entity | Prefix | Entity |
|---|---|---|---|---|---|
| `pnl` | panel | `pmb` | panel membership | `ins` | intake setting |
| `dfc` | demand forecast | `ewp` | expected wait publication | `wls` | waitlist subscription |
| `psp` | panel spec | `mpv` | matching policy version | `mrn` | match run |
| `mca` | match candidate | `ofv` | offer revision | `onb` | onboarding step |
| `dsg` | document signature | `enb` | ending notice batch | `enn` | ending notice |
| `rfc` | referral code | `rfr` | referral | `cfp` | candidate features row |

Human reference codes added to §3.3: `OF-` offer, `EN-` ending notice (6 Crockford chars, random).

**Assumption A1 (cross-schema foreign keys).** ~~Foreign keys to other modules' tables (for example `profile.practitioners`, `labs.engagements`) are declared for referential integrity only (`on delete restrict`).~~ **Resolved by `35` R-021:** no foreign key crosses a module schema. References to other modules' tables (`profile.practitioners`, `profile.fields`, `labs.engagements`, `labs.projects`) are plain `uuid` columns validated through the owner's query at command time; tenant composite keys stay within `staffing`. Foreign keys into the shared kernel (`platform.files`, `platform.sla_clocks`, and reference data such as `platform.countries`) are allowed. All reads go through the owning module's queries (`03` §2.6).

### 2.1 Entity-relationship diagram

Supply: panels, intake, forecasts, waitlists.

```mermaid
erDiagram
  PANELS ||--o{ PANEL_MEMBERSHIPS : "admits"
  PANELS ||--|{ INTAKE_SETTINGS : "versioned intake"
  PANELS ||--o{ DEMAND_FORECASTS : "forecast by week"
  PANELS ||--o{ EXPECTED_WAIT_PUBLICATIONS : "publishes"
  PANELS ||--o{ WAITLIST_SUBSCRIPTIONS : "collects"
  WAITLIST_SUBSCRIPTIONS ||--o{ WAITLIST_NOTIFICATIONS : "notified by"
  PANELS {
    uuid id PK
    uuid field_id "ref profile.fields, no FK"
    text slug UK
    text intake_status "open waitlist_only closed"
    int places_remaining "atomic counter"
    uuid current_intake_setting_id FK
    date published_expected_on "LG-WAIT"
  }
  PANEL_MEMBERSHIPS {
    uuid id PK
    uuid panel_id FK
    uuid practitioner_id "logical ref, no FK"
    text status "admitted waitlisted inactive"
    uuid vetting_decision_id "source decision"
    int waitlist_position
    timestamptz admitted_at
  }
  INTAKE_SETTINGS {
    uuid id PK
    uuid panel_id FK
    int version_no
    text intake_status
    int places_recommended
    int places_set
    text waitlist_order_rule
    uuid decision_record_id
  }
  DEMAND_FORECASTS {
    uuid id PK
    uuid panel_id FK
    date week_on "ISO week start"
    bigint signed_sow_seconds
    bigint pipeline_weighted_seconds
    bigint capacity_seconds
    text method_version
  }
  EXPECTED_WAIT_PUBLICATIONS {
    uuid id PK
    uuid panel_id FK
    date computed_on
    date published_on
    text reason
  }
  WAITLIST_SUBSCRIPTIONS {
    uuid id PK
    uuid panel_id FK
    text email "pii direct erasable"
    char country_code
    text status
  }
  WAITLIST_NOTIFICATIONS {
    uuid id PK
    uuid subscription_id FK
    text trigger_ref UK
  }
```

Demand: panel specs, matching policy, runs and candidates.

```mermaid
erDiagram
  PANEL_SPECS ||--|{ PANEL_SPEC_REQUIREMENTS : "states"
  PANEL_SPECS ||--o{ PANEL_SPEC_COMPOSITION_TARGETS : "targets"
  MATCHING_POLICY_VERSIONS ||--o{ MATCH_RUNS : "governs"
  MATCH_RUNS ||--|{ MATCH_CANDIDATES : "evaluates"
  CANDIDATE_FEATURES ||--o{ MATCH_CANDIDATES : "snapshotted into"
  PANEL_SPECS ||--o{ MATCH_RUNS : "preferences for"
  PANEL_SPECS {
    uuid id PK
    uuid lab_org_id "tenant, no FK"
    uuid project_id "logical ref, no FK"
    int version_no
    text status "draft confirmed superseded"
    timestamptz confirmed_at
  }
  PANEL_SPEC_REQUIREMENTS {
    uuid id PK
    uuid lab_org_id FK
    uuid panel_spec_id FK
    text kind "field credential years language"
    text strength "must preferred"
    jsonb criterion
  }
  PANEL_SPEC_COMPOSITION_TARGETS {
    uuid id PK
    uuid lab_org_id FK
    uuid panel_spec_id FK
    text dimension
    text category
    int target_share_bps
  }
  MATCHING_POLICY_VERSIONS {
    uuid id PK
    int version_no
    text status "draft published superseded"
    jsonb gates
    jsonb tiers
    jsonb parameters
  }
  MATCH_RUNS {
    uuid id PK
    uuid lab_org_id FK
    uuid engagement_id "logical ref, no FK"
    uuid policy_version_id FK
    text status
    char input_sha256
  }
  MATCH_CANDIDATES {
    uuid id PK
    uuid lab_org_id FK
    uuid match_run_id FK
    uuid practitioner_id "logical ref, no FK"
    text eligibility "eligible ineligible"
    int rank_position
    jsonb gate_results
    jsonb reasons
    text status
  }
  CANDIDATE_FEATURES {
    uuid id PK
    uuid practitioner_id UK
    jsonb fields
    jsonb verified_credentials
    int available_weekly_seconds
    timestamptz last_offered_at
  }
```

Offers, placements, onboarding and signatures.

```mermaid
erDiagram
  MATCH_CANDIDATES ||--o| OFFERS : "offered as"
  OFFERS ||--|{ OFFER_REVISIONS : "terms revised as"
  OFFERS ||--o| PLACEMENTS : "accepted as"
  OFFERS ||--o{ DOCUMENT_SIGNATURES : "signed for"
  PLACEMENTS ||--|{ PLACEMENT_ONBOARDING_STEPS : "onboards via"
  PLACEMENTS ||--o{ PLACEMENT_RATE_CHANGES : "rate history"
  PLACEMENTS ||--o{ ENDING_NOTICES : "ended by"
  OFFERS {
    uuid id PK
    uuid lab_org_id "tenant, no FK"
    uuid engagement_id "logical ref, no FK"
    uuid practitioner_id "logical ref, no FK"
    text ref UK "OF-"
    text status
    int current_revision_no
    timestamptz expires_at
  }
  OFFER_REVISIONS {
    uuid id PK
    uuid lab_org_id FK
    uuid offer_id FK
    int revision_no
    jsonb terms
    char terms_sha256
    boolean pays_less
  }
  PLACEMENTS {
    uuid id PK
    uuid lab_org_id FK
    uuid offer_id FK "unique"
    uuid practitioner_id "logical ref, no FK"
    uuid engagement_id "logical ref, no FK"
    text status
    bigint locked_rate_minor "never decreases"
    char currency
    int notice_days
    date start_on
    date planned_end_on
  }
  PLACEMENT_RATE_CHANGES {
    uuid id PK
    uuid placement_id FK
    bigint old_rate_minor
    bigint new_rate_minor
    uuid decision_record_id
  }
  PLACEMENT_ONBOARDING_STEPS {
    uuid id PK
    uuid placement_id FK
    text kind
    text step_group
    text status
  }
  DOCUMENT_SIGNATURES {
    uuid id PK
    uuid offer_id FK
    text document_kind
    char document_sha256
    text signer_kind "practitioner company"
    timestamptz signed_at
  }
  ENDING_NOTICES {
    uuid id PK
    uuid placement_id FK
    text status
  }
```

Endings and referrals.

```mermaid
erDiagram
  ENDING_NOTICE_BATCHES ||--|{ ENDING_NOTICES : "issues"
  ENDING_NOTICES ||--o{ ENDING_NOTICE_AMENDMENTS : "amended by"
  REFERRAL_CODES ||--o{ REFERRALS : "attributes"
  PANELS ||--o{ REFERRAL_CODES : "targets"
  ENDING_NOTICE_BATCHES {
    uuid id PK
    uuid lab_org_id "tenant, no FK"
    uuid project_id "logical ref, no FK"
    text scope "project cohort named"
    text reason_code "ENG-END"
    text status
    uuid approval_dr_id
  }
  ENDING_NOTICES {
    uuid id PK
    uuid lab_org_id FK
    uuid batch_id FK
    uuid placement_id FK
    text ref UK "EN-"
    text kind
    text status
    date end_on
    int notice_days_required
    int notice_days_given
    int shortfall_days
    bigint wind_down_minor
    char currency
    uuid decision_record_id
  }
  ENDING_NOTICE_AMENDMENTS {
    uuid id PK
    uuid ending_notice_id FK
    date old_end_on
    date new_end_on
    bigint old_wind_down_minor
    bigint new_wind_down_minor
    uuid decision_record_id
  }
  REFERRAL_CODES {
    uuid id PK
    uuid referrer_practitioner_id "logical ref, no FK"
    uuid panel_id FK
    uuid engagement_id "logical ref, no FK"
    text code UK
    text status
  }
  REFERRALS {
    uuid id PK
    uuid referral_code_id FK
    uuid invitee_practitioner_id "logical ref, no FK"
    text status
    timestamptz attributed_at
  }
```

### 2.2 Tables

Common columns are not repeated in every table below: **mutable aggregates** also carry `created_at timestamptz not null default now()`, `created_by uuid null` (actor user, null for system), `updated_at timestamptz not null default now()`, `updated_by uuid null`, `lock_version int not null default 0`. **Append-only** tables carry `recorded_at timestamptz not null default now()` and `recorded_by uuid null`. Every table has RLS enabled and forced (§6.2). PII tags per `00_conventions.md` §14 are given where a column holds personal data; columns not tagged are `public` or `tenant:confidential` as stated per table.

#### staffing.panels

A field-based pool of admitted practitioners and its current intake state. Class: mutable aggregate. Scope: public (status, published wait) with staff-only operational columns. Retention: `permanent` (`35` R-121; stated before as: business record, kept).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | typed prefix `pnl` |
| field_id | uuid | no | logical ref `profile.fields` (no FK, R-021) | Field or sub-field from the 11 taxonomy (D-46) |
| parent_panel_id | uuid | yes | FK staffing.panels(id) | Sub-field panel under a field panel |
| slug | text | no | UK `uq_panels__slug`; kebab-case | `/panels/:field/notify` (M-19) |
| display_name_key | text | no | | i18n key, glossary-locked "Panel" |
| intake_status | text | no | ck in (`open`,`waitlist_only`,`closed`) | State machine §3.1 |
| places_remaining | int | no | ck `>= 0`, default 0 | Decremented atomically by `AdmitToPanel`; reset by `SetPanelIntake` |
| current_intake_setting_id | uuid | yes | FK staffing.intake_settings(id) | Latest effective version |
| forecast_status | text | no | ck in (`current`,`stale`,`none`), default `none` | `none` or `stale` forces `waitlist_only` (X9) |
| forecast_as_of | timestamptz | yes | | Last successful `staffing.compute_demand_forecasts` |
| computed_expected_on | date | yes | | Earliest forecast week a new applicant would be admitted (UTC week start) |
| published_expected_on | date | yes | ck `published_expected_on >= computed_expected_on` when both set | LG-WAIT; never shorter than computed (C7) |
| published_expected_as_of | timestamptz | yes | | |
| is_listed | boolean | no | default false | Shown on M-03/M-19/E-19 |

Indexes: `uq_panels__slug`, `uq_panels__field_id (field_id)`, `ix_panels__intake_status`. Triggers: `panels__set_updated_at`.

#### staffing.panel_memberships

Practitioner × panel. Created only from a human vetting decision (C8) or by promotion from the waitlist under a published order rule. Class: mutable aggregate (status history in `platform.audit_log` and DRs). Scope: practitioner-private + staff. Retention: `account_core` (`35` R-121; stated before as: practitioner lifetime; on account deletion the row is kept with the pseudonymous practitioner ID (`00` §8.3)).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `pmb` |
| panel_id | uuid | no | FK staffing.panels(id) | |
| practitioner_id | uuid | no | logical ref `profile.practitioners` (no FK, R-021) | |
| status | text | no | ck in (`admitted`,`waitlisted`,`inactive`) | §3.2 |
| vetting_decision_id | uuid | no | | ID of the `vetting.vetting_decisions` row (event payload) |
| application_id | uuid | no | | `vetting.applications` |
| waitlisted_at | timestamptz | yes | | |
| waitlist_position | int | yes | ck `> 0` when status = `waitlisted` | Recomputed by `staffing.reorder_waitlist`; never shown to the practitioner (D-69: expected date, not position) |
| waitlist_sub_field_ids | uuid[] | no | default `{}` | For the `sub_field_need` order rule |
| expected_admission_on | date | yes | | Per-member expected date (E-05) |
| expected_admission_notified_on | date | yes | | Last date told to the practitioner, for slip detection (D-41) |
| admitted_at | timestamptz | yes | | |
| inactive_reason | text | yes | ck in (`practitioner_left`,`account_closed`,`panel_retired`) | Never a staff removal: that is a C4 restriction (18) |
| decision_record_id | uuid | no | | DR of the last status change |

Indexes: `uq_panel_memberships__panel_practitioner (panel_id, practitioner_id)`, `ix_panel_memberships__practitioner (practitioner_id)`, `ix_panel_memberships__waitlist (panel_id, waitlist_position) where status = 'waitlisted'`. PII: `practitioner_id` pii:indirect.

#### staffing.intake_settings

Versioned intake decision per panel (A-05). Class: append-only ledger (each change is a new version; consequential, DR). Scope: staff-only. Retention: `permanent` (`35` R-121; stated before as: kept).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `ins` |
| panel_id | uuid | no | FK staffing.panels(id) | |
| version_no | int | no | UK (panel_id, version_no) | |
| intake_status | text | no | ck in (`open`,`waitlist_only`,`closed`) | |
| places_recommended | int | no | ck `>= 0` | From the forecast at decision time |
| places_set | int | no | ck `>= 0`; ck `intake_status = 'open' or places_set = 0` | |
| above_recommendation | boolean | no | generated `places_set > places_recommended` | Requires `second_approver_id` |
| idle_practitioners_n | int | no | ck `>= 0` | Snapshot of idle admitted practitioners at decision time (A-05 check) |
| idle_override_reason | text | yes | ck length 20–1000 | Required when opening places while `idle_practitioners_n > 0` |
| waitlist_order_rule | text | no | ck in (`first_come`,`sub_field_need`) | |
| forecast_id_basis | uuid | yes | | Forecast run used for the recommendation |
| reason_sha256 | char(64) | no | | Reasoning text stored in `standing.decision_record_texts` (§8.4) |
| actor_id | uuid | no | | Staff user |
| second_approver_id | uuid | yes | ck `second_approver_id <> actor_id`; required when `above_recommendation` | |
| decision_record_id | uuid | no | | DR action `INTAKE/set` |
| effective_at | timestamptz | no | | |

Triggers: `intake_settings__append_only` (`platform.forbid_mutation()`).

#### staffing.demand_forecasts

One row per panel × ISO week × forecast run. Class: append-only ledger (forecast accuracy must be reproducible). Scope: staff-only; aggregated figures public via Ledger. Retention: `staffing_forecast` (`35` R-121; stated before as: 3 years).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `dfc` |
| forecast_run_id | uuid | no | | Groups rows of one run (= `platform.job_runs.id`) |
| panel_id | uuid | no | FK staffing.panels(id) | |
| week_on | date | no | ck `extract(isodow from week_on) = 1` | Monday, UTC |
| horizon_week | smallint | no | ck between 1 and 26 | Weeks ahead of the run |
| signed_sow_seconds | bigint | no | ck `>= 0` | From signed SOW schedules (13) |
| pipeline_weighted_seconds | bigint | no | ck `>= 0` | Σ probability × hours (D-38 weights) |
| capacity_seconds | bigint | no | ck `>= 0` | Σ declared hours × availability factor over admitted active members |
| availability_factor_bps | int | no | ck between 0 and 10000 | Calibrated factor used |
| median_weekly_seconds_per_active | int | no | ck `> 0` | `h_med` |
| new_places_forecast | int | no | ck `>= 0` | Places that week's gap supports |
| method_version | text | no | | e.g. `wfi-1.0` |
| actual_worked_seconds | bigint | yes | | Filled when the week closes (accuracy) |

Indexes: `uq_demand_forecasts__run_panel_week (forecast_run_id, panel_id, week_on)`, `ix_demand_forecasts__panel_week (panel_id, week_on)`. Trigger: append-only except `actual_worked_seconds`, which is written once by a `security definer` function (`demand_forecasts__actual_once`).

#### staffing.expected_wait_publications

Every published expected wait (A-05 → M-19, E-05, E-19, W-07). Class: append-only. Scope: public values; staff-only reason. Retention: `staffing_forecast` (`35` R-121; stated before as: 3 years (published wait vs realised wait is reported)).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `ewp` |
| panel_id | uuid | no | FK | |
| computed_expected_on | date | yes | | Null means "no forecast within horizon" |
| published_expected_on | date | yes | ck `published_expected_on >= computed_expected_on` | Null means show "No forecast yet" |
| horizon_weeks | smallint | no | | `C7.forecast_horizon_weeks` value used |
| reason_sha256 | char(64) | yes | required when published ≠ computed | |
| actor_kind | text | no | ck in (`staff`,`system`) | |
| decision_record_id | uuid | yes | | DR only when staff lengthens the published wait |

#### staffing.waitlist_subscriptions

M-19 pre-account "Notify me". Class: mutable aggregate. Scope: staff-only (masked), subscriber via token. Retention: `subscriber_contact` (`35` R-121; stated before as: unconfirmed rows hard-deleted after `staffing.waitlist_unconfirmed_ttl_hours`; confirmed rows until unsubscribe or `staffing.waitlist_retention_months` after last confirmation (D-08), then deleted by `app_retention`).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `wls` |
| panel_id | uuid | yes | FK staffing.panels(id) | Null when the field was free text |
| field_free_text | text | yes | ck length ≤ 200 | Routed to supply ops as a demand signal |
| sub_field_ids | uuid[] | no | default `{}` | |
| email | text | no | ck length ≤ 320 | **pii:direct**, erasable |
| email_hmac | char(64) | no | | HMAC-SHA-256 with a secret pepper; dedupe and suppression lookups |
| country_code | char(2) | no | FK platform.countries | pii:indirect |
| weekly_hours_band | text | yes | ck in (`lt_10`,`10_20`,`gt_20`) | |
| consent_opening_alerts | boolean | no | must be true to insert | Unticked by default on the form |
| consent_updates | boolean | no | default false | Separate consent (M-19) |
| consent_text_version | text | no | | Copy version shown |
| status | text | no | ck in (`pending_confirmation`,`confirmed`,`unsubscribed`,`suppressed`) | §3.4 |
| confirm_token_sha256 | char(64) | yes | | Double opt-in; token itself only in the email |
| confirm_expires_at | timestamptz | yes | | |
| confirmed_at | timestamptz | yes | | |
| unsubscribed_at | timestamptz | yes | | |
| converted_practitioner_id | uuid | yes | logical ref `profile.practitioners` (no FK, R-021) | Set when the subscriber signs up with the same verified email |
| source_page_id | text | no | ck in (`M-19`,`M-03`,`M-04`,`M-05`,`M-13`) | |

Indexes: `uq_waitlist_subscriptions__panel_email (panel_id, email_hmac) where status in ('pending_confirmation','confirmed')`, `ix_waitlist_subscriptions__panel_country (panel_id, country_code) where status = 'confirmed'`.

#### staffing.waitlist_notifications

One row per subscription per opening it was told about ("one email when briefs open", M-19). Class: append-only. Scope: staff-only. Retention: `subscriber_contact` (`35` R-121; stated before as: with the subscription).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| subscription_id | uuid | no | FK, `on delete cascade` (retention only) | |
| trigger_type | text | no | ck in (`intake_opened`,`engagement_opened`) | |
| trigger_ref | text | no | UK (subscription_id, trigger_ref) | `ins_…` or `eng_…` |
| scheduled_for | date | no | | Spread over days to respect the email budget (§8) |
| outbox_event_id | uuid | yes | | `staffing.waitlist.notified` |

#### staffing.panel_specs

A project's practitioner requirements (L-07), one row per version. Class: versioned document (immutable from `confirmed`). Scope: tenant. Retention: `tenant_content` (`35` R-121; stated before as: SOW retention (C16)).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `psp` |
| lab_org_id | uuid | no | | tenant; `uq_panel_specs__tenant_id (lab_org_id, id)` |
| project_id | uuid | no | logical ref `labs.projects` (no FK, R-021) | |
| version_no | int | no | UK (project_id, version_no) | |
| status | text | no | ck in (`draft`,`confirmed`,`superseded`) | §3.5 |
| places_needed | int | no | ck `> 0` | "Ready for pilot: 18 of 20 needed" |
| target_ready_on | date | yes | | Lab's desired ready date; project time zone |
| change_request_note_sha256 | char(64) | yes | | "Request change" after confirmation |
| confirmed_at | timestamptz | yes | | |
| confirmed_by | uuid | yes | | Lab user with `panel_specs:write` |
| supersedes_id | uuid | yes | FK staffing.panel_specs(id) | |

Indexes: `uq_panel_specs__one_confirmed (project_id) where status = 'confirmed'`. Trigger: `panel_specs__immutable_after_confirm`.

#### staffing.panel_spec_requirements

Requirement rows of a spec version. Class: versioned document child (immutable with its parent). Scope: tenant. Retention: `tenant_content` (with the parent spec, `35` R-121).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| lab_org_id | uuid | no | | tenant |
| panel_spec_id | uuid | no | FK (lab_org_id, panel_spec_id) → panel_specs | |
| position | smallint | no | UK (panel_spec_id, position) | Order shown in L-07 and the funnel |
| kind | text | no | ck in (`field`,`credential`,`years_in_practice`,`current_practice`,`language`,`availability`,`region`,`qualification_band`,`level`) | `region` only where legally required (L-07) |
| strength | text | no | ck in (`must`,`preferred`) | |
| criterion | jsonb | no | zod `PanelSpecCriterion` v1 | e.g. `{"credential_type_id":"…","jurisdiction":"US-*","verified":true}` |
| criterion_schema_version | int | no | default 1 | |
| verification_method_label_key | text | yes | | Shown in L-07 ("checked against the issuing board register") |

#### staffing.panel_spec_composition_targets

Optional practice-setting mix targets (L-07 §3). Targets, never quotas on individuals. Class: versioned document child. Scope: tenant. Retention: `tenant_content` (with the parent spec, `35` R-121).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| lab_org_id | uuid | no | | tenant |
| panel_spec_id | uuid | no | FK (lab_org_id, panel_spec_id) | |
| dimension | text | no | ck in (`practice_setting`) | Extensible; protected characteristics are never a dimension (we do not collect them) |
| category | text | no | | e.g. `community_hospital`, `academic_hospital`, `in_house`, `private_practice` (taxonomy in 11, open question Q-7) |
| target_share_bps | int | no | ck between 1 and 10000 | Σ per dimension ≤ 10000 |

#### staffing.matching_policy_versions

The published matching method (factor order and parameters, no weights). Class: versioned document (immutable from `published`). Scope: public summary, staff detail. Retention: `permanent` (`35` R-121; stated before as: kept (re-explainability)).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `mpv` |
| version_no | int | no | UK | |
| status | text | no | ck in (`draft`,`published`,`superseded`) | §3.6 |
| gates | jsonb | no | zod `MatchGateList` v1 | Ordered list of gate codes G1–G13 (§4.5) |
| tiers | jsonb | no | zod `MatchTierList` v1 | Ordered tier codes T1–T6 |
| parameters | jsonb | no | zod `MatchParameters` v1 | Snapshot of the `staffing.*` parameters in force |
| public_summary_key | text | no | | Content key rendered on E-16 "How Best match works" and M-06 |
| change_summary_sha256 | char(64) | yes | | |
| effective_at | timestamptz | yes | | |
| published_by | uuid | yes | | `data_owner` |
| second_approver_id | uuid | yes | ck differs from `published_by` | `supply_ops` lead |
| decision_record_id | uuid | yes | | DR `MATCH-POLICY/publish` |

#### staffing.candidate_features

Projection: one row per practitioner with the facts matching needs, refreshed from owning modules' queries when their events arrive, plus a nightly full rebuild. Contains no direct identifiers. Class: projection (truncate-and-rebuild allowed). Scope: system and writer only; staff and practitioners read it only through queries that mask it. Retention: `projection` (`35` R-121; stated before as: deleted on account deletion).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `cfp` |
| practitioner_id | uuid | no | UK; logical ref `profile.practitioners` (no FK, R-021) | pii:indirect |
| practitioner_status | text | no | ck in (`active`,`closed`) | From 11 |
| country_code | char(2) | yes | | pii:indirect; eligibility only, never a ranking factor |
| time_zone | text | yes | | IANA |
| fields | jsonb | no | | `[{field_id, sub_field_ids, years, current_practice, practice_setting}]` |
| verified_credentials | jsonb | no | | `[{credential_type_id, jurisdiction, verified_on, method, expires_on}]` (status `verified` only) |
| languages | jsonb | no | | `[{language, proficiency}]` |
| work_authorisation_countries | char(2)[] | no | default `{}` | Declared and accepted (11, D-02) |
| level | text | no | ck in level codes | From 19 |
| qualification_bands | jsonb | no | | `[{qualification_id, band, issued_at}]` from 12 |
| trained_standard_ids | uuid[] | no | default `{}` | Completed training modules' Standard IDs (15) |
| calibrated_standard_ids | uuid[] | no | default `{}` | Calibration passed (16) |
| available_weekly_seconds | int | yes | ck `>= 0` | Declared availability (11) |
| committed_weekly_seconds | int | no | default 0 | Σ expected hours of `onboarding`/`active`/`ending` placements + open offers |
| available_from_on | date | yes | | |
| private_min_rate_minor | bigint | yes | | **Sensitive to the practitioner**: readable only by `app_system`; staff see a boolean |
| private_min_currency | char(3) | yes | | |
| private_min_rate_unit | text | yes | ck in (`hour`) | |
| looking_for_work_paused_until | date | yes | | |
| offer_restricted | boolean | no | default false | An active restriction whose scope covers new offers (`new_briefs` or `account`) |
| restriction_review_ref | text | yes | | `AR-…` for the practitioner's own explanation link |
| protected_categories | text[] | no | default `{}` | Active opt-ins (25) |
| protected_stepped_away_until | timestamptz | yes | | |
| declared_conflicts | jsonb | no | default `[]` | `[{kind:'lab_org'|'sector', ref}]` from 11 |
| mfa_enrolled | boolean | no | default false | From 10 (Restricted-tier onboarding step) |
| is_deletion_pending | boolean | no | default false | Set on `iam.account_deletion.scheduled`, cleared on `.cancelled`; a pending deletion fails eligibility, so no offer is sent during cooling-off (`35` R-059) |
| admitted_panel_ids | uuid[] | no | default `{}` | Own data, denormalised |
| first_admitted_at | timestamptz | yes | | |
| last_offered_at | timestamptz | yes | | Any offer sent; declines and acceptances count the same (F5) |
| offers_last_30d | smallint | no | default 0 | |
| idle_since | timestamptz | yes | | Admitted, free capacity, no offer since |
| source_versions | jsonb | no | | Per-source `{module, as_of, event_id}` for staleness checks |
| refreshed_at | timestamptz | no | | |

Indexes: GIN on `fields`, `verified_credentials`, `admitted_panel_ids`; `ix_candidate_features__idle (idle_since) where idle_since is not null`.

#### staffing.match_runs

One evaluation of one engagement against the candidate pool under one policy version. Class: mutable aggregate (status only; results immutable once `completed`). Scope: tenant + staff. Retention: `match_run` (`35` R-121; stated before as: 2 years, then summarised).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `mrn` |
| lab_org_id | uuid | no | | tenant |
| engagement_id | uuid | no | logical ref `labs.engagements` (no FK, R-021) | |
| project_id | uuid | no | | |
| panel_spec_id | uuid | yes | FK (lab_org_id, panel_spec_id) | Confirmed spec version used |
| policy_version_id | uuid | no | FK matching_policy_versions | |
| trigger | text | no | ck in (`engagement_opened`,`spec_confirmed`,`place_freed`,`scheduled`,`manual`) | |
| status | text | no | ck in (`running`,`completed`,`failed`,`superseded`) | §3.7 |
| places_open | int | no | ck `>= 0` | Places − placements − open offers at run start |
| input_sha256 | char(64) | yes | | Hash of engagement terms snapshot + spec + policy + candidate rows used |
| evaluated_n | int | no | default 0 | |
| eligible_n | int | no | default 0 | |
| gate_failure_counts | jsonb | no | default `{}` | `{G2: 41, G8: 3, …}` for A-08 "3 not offered: rate below their private minimum" |
| error_code | text | yes | | |
| started_at | timestamptz | no | | |
| completed_at | timestamptz | yes | | |

Indexes: `ix_match_runs__engagement_started (engagement_id, started_at desc)`, `uq_match_runs__one_running (engagement_id) where status = 'running'`.

#### staffing.match_candidates

One practitioner's evaluation in a run, with every factor value and the rendered reasons. Class: mutable aggregate (only `status`, `skip_*`, `offer_id` change). Scope: tenant (never exposed to lab users), staff, practitioner (own row through `GetMatchExplanation`). Retention: `match_run` (`35` R-121; stated before as: with the run).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `mca` |
| lab_org_id | uuid | no | | tenant |
| match_run_id | uuid | no | FK (lab_org_id, match_run_id) | |
| practitioner_id | uuid | no | logical ref `profile.practitioners` (no FK, R-021) | pii:indirect |
| eligibility | text | no | ck in (`eligible`,`ineligible`) | |
| gate_results | jsonb | no | zod `GateResult[]` | `[{gate:'G2', passed:false, reason:{code:'needs_credential', params:{…}}}]` |
| t2_preferred_met | smallint | no | default 0 | Count of preferred rows met |
| t2_preferred_total | smallint | no | default 0 | |
| t2_band | smallint | no | ck between 0 and 3 | 3 all, 2 most (≥ ⅔), 1 some, 0 none |
| t3_idle_priority | boolean | no | default false | Idle ≥ `staffing.idle_priority_days` |
| t3_days_waiting | int | no | default 0 | Days since `last_offered_at` or admission |
| t4_steps_done | smallint | no | default 0 | Onboarding steps already satisfiable (reuse) |
| t4_steps_total | smallint | no | default 0 | |
| t5_capacity_fit | boolean | no | default false | Free hours ≥ expected hours |
| t6_tiebreak | char(64) | no | | `sha256(run_id ‖ practitioner_id)`; deterministic, unbiased |
| rank_position | int | yes | ck `> 0` when eligible | 1 = first to offer |
| composition_promoted | boolean | no | default false | Moved up within its T2 band to meet a composition target |
| composition_category | text | yes | | |
| reasons | jsonb | no | zod `MatchReason[]` | Ordered, rendered by i18n keys `component.match_reason.<code>` |
| status | text | no | ck in (`proposed`,`offered`,`skipped`,`lapsed`) | §3.8 |
| skip_reason_code | text | yes | ck in `MATCH-SKIP/*` codes | Required when a lower-ranked candidate was offered first |
| skip_note_sha256 | char(64) | yes | | |
| decided_by | uuid | yes | | Staff user |
| decided_at | timestamptz | yes | | |
| offer_id | uuid | yes | FK staffing.offers(id) | |

Indexes: `uq_match_candidates__run_practitioner (match_run_id, practitioner_id)`, `ix_match_candidates__run_rank (match_run_id, rank_position) where eligibility = 'eligible'`, `ix_match_candidates__practitioner (practitioner_id, match_run_id)`.

#### staffing.offers

A proposal to one practitioner to join one engagement. Class: mutable aggregate (terms are in append-only revisions). Scope: tenant + practitioner (own) + staff. Retention: `placement_record` (`35` R-121; stated before as: 7 years with the placement or 2 years if never accepted; period `platform.contract_records_retention_years`, the same value as `contract_records` (`35` R-129, D-08)).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `ofr` |
| ref | text | no | UK, ck `^OF-[0-9A-HJKMNP-TV-Z]{6}$` | |
| lab_org_id | uuid | no | | tenant; `uq_offers__tenant_id (lab_org_id, id)` |
| engagement_id | uuid | no | logical ref `labs.engagements` (no FK, R-021) | |
| project_id | uuid | no | | |
| practitioner_id | uuid | no | logical ref `profile.practitioners` (no FK, R-021) | pii:indirect |
| match_candidate_id | uuid | yes | FK staffing.match_candidates | Null for a manual offer (reason required) |
| manual_reason_code | text | yes | ck in `MATCH-SKIP/*`; required when `match_candidate_id is null` | |
| status | text | no | ck in (`draft`,`sent`,`accepted`,`declined`,`expired`,`withdrawn`) | §3.9 |
| current_revision_no | int | no | default 1 | |
| accepted_revision_no | int | yes | ck `= current_revision_no` at acceptance | |
| expires_at | timestamptz | yes | required when status = `sent` | `sent_at + staffing.offer_expiry_days`; signing deadline after acceptance (E-18) |
| sent_at, sent_by | timestamptz, uuid | yes | | |
| accepted_at | timestamptz | yes | | |
| declined_at | timestamptz | yes | | |
| decline_reason_codes | text[] | no | default `{}`; values in (`rate`,`hours`,`timing`,`content`,`other`) | Optional (E-17); never used by matching (F5) |
| withdrawn_reason_code | text | yes | ck in (`engagement_closed`,`places_filled_by_error`,`terms_correction`,`practitioner_ineligible`) | `terms_correction` requires a new offer |
| below_private_minimum | boolean | no | default false | |
| below_minimum_override_reason_sha256 | char(64) | yes | required when `below_private_minimum` | E-17 "shouldn't happen" state |
| place_reserved | boolean | no | default false | True while `sent` or `accepted` without placement (I-7) |
| question_ticket_id | uuid | yes | | E-17 "Ask a question" → 24 |
| monitoring_policy_ack_version_ref | text | yes | required from `accepted` | M-11 monitoring policy version acknowledged at acceptance (consent kind `monitoring_policy_ack`, `35` R-161) |

Indexes: `uq_offers__ref`, `uq_offers__open_per_practitioner_engagement (practitioner_id, engagement_id) where status in ('draft','sent','accepted')`, `ix_offers__practitioner_status (practitioner_id, status)`, `ix_offers__expires (expires_at) where status in ('sent','accepted')`.

#### staffing.offer_revisions

Immutable terms snapshots. Class: append-only ledger. Scope: as offers. Retention: `placement_record` (`35` R-121; stated before as: as offers; period `platform.contract_records_retention_years`, the same value as `contract_records` (`35` R-129, D-08)).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `ofv` |
| lab_org_id | uuid | no | | tenant |
| offer_id | uuid | no | FK (lab_org_id, offer_id) → offers | |
| revision_no | int | no | UK (offer_id, revision_no) | |
| terms | jsonb | no | zod `OfferTerms` v1 (§4.7) | Rate, unit, currency, rate card ID, rate-method version, hours expected/max, start, planned end, notice days, wind-down example, monitoring policy, proctoring disclosure, sector label, client name if allowed, Standard version, review rate, documents (version IDs + SHA-256), payout schedule, contacts, Protected flag |
| terms_schema_version | int | no | default 1 | |
| terms_sha256 | char(64) | no | | Canonical JSON hash; bound into signatures |
| changed_fields | text[] | no | default `{}` | Diff vs previous revision for the E-17 banner |
| change_reason_sha256 | char(64) | yes | required for revision_no > 1 | |
| pays_less | boolean | no | | C3 label |
| pays_less_compared_placement_id | uuid | yes | | |
| pays_less_compared_rate_minor | bigint | yes | | |
| wind_down_example_minor | bigint | no | ck `>= 0` | "at 15 h/week, that's about $2,850" (from 17's formula, notice days × expected hours × rate) |

Trigger: `offer_revisions__append_only`.

#### staffing.document_signatures

Typed signatures over an exact document version (E-18, C19). Class: append-only ledger. Scope: practitioner (own) + staff; tenant-visible only as "signed" boolean. Retention: `placement_record` (`35` R-121; stated before as: 7 years after the placement ends; period `platform.contract_records_retention_years`, the same value as `contract_records` (`35` R-129, D-08)).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `dsg` |
| lab_org_id | uuid | no | | tenant |
| offer_id | uuid | no | FK (lab_org_id, offer_id) | |
| placement_id | uuid | yes | | Set for re-signature after a terms change (E-25 route) |
| document_kind | text | no | ck in (`engagement_terms`,`confidentiality`,`client_terms`,`ip_assignment`) | |
| document_version_ref | text | no | | `content.legal_document_versions` ID or `labs` client-terms version ID |
| document_sha256 | char(64) | no | | Hash of the exact rendered HTML text |
| summary_version_ref | text | yes | | Plain-language summary version shown beside it (C19) |
| offer_terms_sha256 | char(64) | no | | Binds the signature to the accepted revision |
| signer_kind | text | no | ck in (`practitioner`,`company`) | Countersignature is its own row |
| signer_user_id | uuid | no | | |
| typed_name_sha256 | char(64) | no | | Hash of the typed name; the text is in `staffing.document_signature_texts` (`35` R-126). The typed name must equal the legal name in 11 (locked, E-18) |
| profile_confirmation_sha256 | char(64) | yes | | Hash of the "Your profile says you currently work at…" answer; text in the companion (`35` R-126) |
| signed_at | timestamptz | no | | |
| ip_region | text | yes | | Region only, never the IP |
| decision_record_id | uuid | no | | DR action `SIGN/engagement_document` (C19, `02` row 25) |

Indexes: `uq_document_signatures__offer_doc_signer (offer_id, document_kind, signer_kind, document_sha256)`. Trigger: append-only.

#### staffing.document_signature_texts

Erasable companion for signer-entered text (`35` R-126, as `labs.sow_signature_texts` does). Class: append-only, erasable by `app_retention` only (`00` §8.4). Scope: practitioner (own) + staff. Retention: `placement_record` (same period as `contract_records`, `35` R-129).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| sha256 | char(64) | no | PK | Hash referenced by `document_signatures.typed_name_sha256` or `profile_confirmation_sha256` |
| lab_org_id | uuid | no | | tenant |
| kind | text | no | ck in (`typed_name`,`profile_confirmation`) | |
| body | text | yes | | **pii:direct** (typed name) or pii:indirect; nulled by `app_retention` at retention end or erasure |

#### staffing.placements

A practitioner's accepted participation in an engagement on locked terms. Internal name only; practitioners see "your engagement". Class: mutable aggregate with append-only rate history. Scope: tenant (lab sees pseudonymous counts only), practitioner (own), staff. Retention: `placement_record` (`35` R-121; stated before as: 7 years after end (pay and tax evidence); period `platform.contract_records_retention_years`, the same value as `contract_records` (`35` R-129, D-08)).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `plc` |
| lab_org_id | uuid | no | | tenant; `uq_placements__tenant_id` |
| offer_id | uuid | no | UK, FK (lab_org_id, offer_id) | |
| accepted_revision_id | uuid | no | FK staffing.offer_revisions | The locked terms |
| practitioner_id | uuid | no | logical ref `profile.practitioners` (no FK, R-021) | pii:indirect |
| engagement_id | uuid | no | FK (lab_org_id, engagement_id) | |
| project_id | uuid | no | | |
| field_id | uuid | no | | For "pays less" comparisons |
| status | text | no | ck in (`onboarding`,`active`,`ending`,`ended`) | §3.10 |
| locked_rate_minor | bigint | no | ck `> 0` | **Never decreases** (X1, trigger) |
| rate_unit | text | no | ck in (`hour`,`brief`,`item`,`review`,`module`) | |
| currency | char(3) | no | ck `~ '^[A-Z]{3}$'` | |
| rate_card_id | uuid | no | | `pay.rate_cards` row at lock |
| rate_method_version_id | uuid | no | | `pay.rate_method_versions` (wind-down and late formulas) |
| expected_weekly_seconds | int | no | ck `> 0` | Offer's stated hours (D-27 input) |
| max_weekly_seconds | int | no | ck `>= expected_weekly_seconds` | |
| notice_days | int | no | ck `>= 0` | ≥ `C2.notice_days_min` for the engagement length at lock |
| time_zone | text | no | | Engagement IANA zone; defines `*_on` day boundaries |
| start_on | date | no | | |
| planned_end_on | date | yes | | Null for open-ended |
| ready_at | timestamptz | yes | | All `before_first_brief` steps done |
| ended_on | date | yes | | |
| end_kind | text | yes | ck in (`planned_end`,`early_end`,`immediate_stop`,`practitioner_request`,`cancel_before_start`) | |
| active_ending_notice_id | uuid | yes | FK staffing.ending_notices | |
| protected | boolean | no | | Copied from engagement (C14) |
| locked_at | timestamptz | no | | |
| lock_decision_record_id | uuid | no | | DR `PLACEMENT/start` ("Locked 3 Oct (DR-…)", A-08) |

Indexes: `ix_placements__practitioner_status (practitioner_id, status)`, `ix_placements__engagement_status (engagement_id, status)`, `ix_placements__end (planned_end_on) where status in ('onboarding','active')`. Triggers: `placements__rate_never_decreases` (`before update of locked_rate_minor`: raise `STAFFING.RATE_DECREASE_FORBIDDEN` if `new < old`), `placements__terms_immutable` (rate unit, currency, notice days cannot decrease; `start_on` only before `active`). Column grant: `UPDATE (locked_rate_minor)` only to the `staffing.raise_placement_rate()` `security definer` function.

#### staffing.placement_rate_changes

Every change to a placement's locked rate (upward only) and hours. Class: append-only ledger. Scope: practitioner (own), staff, tenant (aggregated). Retention: `placement_record` (`35` R-121; stated before as: as placements; period `platform.contract_records_retention_years`, the same value as `contract_records` (`35` R-129, D-08)).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| lab_org_id | uuid | no | | tenant |
| placement_id | uuid | no | FK (lab_org_id, placement_id) | |
| change_kind | text | no | ck in (`rate_raise`,`hours_reduction`) | Hours reductions are partial endings (D-03) and link a notice |
| old_rate_minor | bigint | yes | | |
| new_rate_minor | bigint | yes | ck `new_rate_minor > old_rate_minor` when `rate_raise` | |
| old_expected_weekly_seconds | int | yes | | |
| new_expected_weekly_seconds | int | yes | ck `<` old when `hours_reduction` | |
| effective_on | date | no | | Engagement time zone |
| source | text | no | ck in (`engagement_rate_raised`,`individual_raise`,`scope_cut`) | |
| ending_notice_id | uuid | yes | required for `hours_reduction` | |
| decision_record_id | uuid | no | | |

#### staffing.placement_onboarding_steps

The E-20 checklist for one placement. Class: mutable aggregate. Scope: practitioner (own), staff; tenant sees stage counts only. Retention: `placement_record` (`35` R-121; stated before as: as placements; period `platform.contract_records_retention_years`, the same value as `contract_records` (`35` R-129, D-08)).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `onb` |
| lab_org_id | uuid | no | | tenant |
| placement_id | uuid | no | FK (lab_org_id, placement_id) | |
| kind | text | no | ck in (`documents`,`verification`,`client_checks`,`mfa`,`standards_training`,`calibration`,`pay_setup`) | `client_checks` v1 (E-10); `mfa` for Restricted tier |
| step_group | text | no | ck in (`before_first_brief`,`before_first_payout`) | |
| position | smallint | no | UK (placement_id, position) | |
| status | text | no | ck in (`locked`,`not_started`,`in_progress`,`done`,`reused`,`not_required`) | §3.11 |
| locked_reason_key | text | yes | | "Unlocks after standards training" |
| is_paid | boolean | no | | Label "Paid · $95/h · about 25 min" (C1); pay itself is 17 |
| estimate_min_seconds | int | yes | | |
| estimate_max_seconds | int | yes | ck `>=` min | |
| subject_ref | text | yes | | `training_module` ID, calibration round ID, verification ID |
| reused_from_on | date | yes | | "Reused from 10 Oct" |
| due_at | timestamptz | yes | | Pay setup: payout cutoff for the first pay run (E-20) |
| completed_at | timestamptz | yes | | |

#### staffing.ending_notice_batches

One A-10 operation: scope, reason, calculator snapshot, approvals. Class: mutable aggregate until `approved`, then only status moves. Scope: staff; tenant sees counts. Retention: `placement_record` (`35` R-121; stated before as: 7 years; period `platform.contract_records_retention_years`, the same value as `contract_records` (`35` R-129, D-08)).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `enb` |
| lab_org_id | uuid | no | | tenant |
| project_id | uuid | no | | |
| engagement_id | uuid | yes | | |
| scope | text | no | ck in (`project`,`cohort`,`named`) | |
| cohort_criterion | jsonb | yes | | e.g. `{"sub_field_id":"…"}` |
| reason_code | text | no | ck `like 'ENG-END/%'` | From 18's current taxonomy version |
| reasoning_sha256 | char(64) | no | | ≥ 1 specific sentence (A-30 lint) |
| proposed_end_on | date | no | | Default today + notice days (A-10) |
| status | text | no | ck in (`draft`,`pending_approval`,`approved`,`issuing`,`issued`,`partially_blocked`,`cancelled`) | §3.12 |
| requires_second_approver | boolean | no | | True when any row has shortfall > 0, reason is `quality`, or total wind-down ≥ `staffing.wind_down_finance_threshold_minor` |
| total_wind_down_minor | bigint | no | default 0 | Σ notice amounts |
| currency | char(3) | no | | |
| contact_staff_id | uuid | no | | Named contact (C2) |
| prepared_by | uuid | no | | `delivery_lead` |
| approved_by | uuid | yes | ck `<> prepared_by` | `finance_approver` (or `qa_lead` for quality) |
| approval_dr_id | uuid | yes | | DR `ENG-END/approve_batch` |
| template_version_id | uuid | no | | 22 template for E-40/S-26 |

#### staffing.ending_notices

The per-placement notice the practitioner reads on E-40. Class: mutable aggregate for `status` and `acknowledged_at`; every term change is an amendment row. Scope: practitioner (own), staff, tenant (counts and pseudonymous status only). Retention: `placement_record` (`35` R-121; stated before as: 7 years; period `platform.contract_records_retention_years`, the same value as `contract_records` (`35` R-129, D-08)).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `enn` |
| ref | text | no | UK, `EN-` format | |
| lab_org_id | uuid | no | | tenant |
| batch_id | uuid | no | FK (lab_org_id, batch_id) | |
| placement_id | uuid | no | FK (lab_org_id, placement_id) | |
| practitioner_id | uuid | no | | pii:indirect |
| kind | text | no | ck in (`planned_end`,`early_end`,`immediate_stop`,`hours_reduction`,`practitioner_request`,`cancel_before_start`) | |
| reason_code | text | no | ck `like 'ENG-END/%'` | Category shown on E-40 |
| status | text | no | ck in (`pending`,`blocked`,`issued`,`effective`,`withdrawn`) | §3.13 |
| blocked_error_code | text | yes | | e.g. `STAFFING.WIND_DOWN_UNAVAILABLE` |
| issued_at | timestamptz | yes | | |
| issued_on | date | yes | | In placement time zone |
| end_on | date | no | | Last day of briefs, placement time zone |
| notice_days_required | int | no | | From the placement |
| notice_days_given | int | no | generated `end_on - issued_on` (when issued) | |
| shortfall_days | int | no | ck `>= 0` | `max(0, required - given)` |
| lost_weekly_seconds | int | yes | required for `hours_reduction` | |
| expected_hours_basis | text | no | ck in (`offer_hours`,`trailing_4w_avg`,`higher_of`) | D-27 rule version used |
| expected_weekly_seconds_offer | int | no | | Input 1 |
| expected_weekly_seconds_trailing | int | yes | | Input 2 (from 15 via 17) |
| wind_down_minor | bigint | no | ck `>= 0`; ck `shortfall_days = 0 or wind_down_minor > 0` | From `pay.CalculateWindDown` |
| currency | char(3) | no | | |
| wind_down_calc_sha256 | char(64) | yes | required when shortfall > 0 | Hash of 17's inputs and result; 17 verifies on accrual |
| wind_down_rule_version | text | no | | |
| evidence_ids | uuid[] | no | default `{}`; non-empty when reason `ENG-END/quality` | `standing.evidence_items` |
| account_review_id | uuid | yes | required when reason `ENG-END/quality` | Opened through 18's kernel |
| contact_staff_id | uuid | no | | |
| practitioner_snapshot_sha256 | char(64) | yes | | Rendered E-40 text and template version (in the DR) |
| acknowledged_at | timestamptz | yes | | Receipt, not agreement; never gates pay |
| reminder_sent_at | timestamptz | yes | | |
| sla_clock_id | uuid | yes | | `SLA-NOTICE` |
| decision_record_id | uuid | yes | required when status ≠ `pending`/`blocked` | DR `ENG-END/<code>` |

Indexes: `uq_ending_notices__ref`, `uq_ending_notices__one_live_per_placement (placement_id) where status in ('pending','issued')`, `ix_ending_notices__end (end_on) where status = 'issued'`.

#### staffing.ending_notice_amendments

Changes after issue: only later end dates, larger amounts or added information (E-40 "Notice changed"). Class: append-only ledger. Scope: as notices. Retention: `placement_record` (as notices, `35` R-121, R-129).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| lab_org_id | uuid | no | | tenant |
| ending_notice_id | uuid | no | FK | |
| amendment_no | int | no | UK (ending_notice_id, amendment_no) | |
| old_end_on, new_end_on | date | no | ck `new_end_on >= old_end_on` | |
| old_wind_down_minor, new_wind_down_minor | bigint | no | ck `new_wind_down_minor >= old_wind_down_minor` | Extending the date may reduce shortfall, but the promised amount never falls (I-11) |
| reason_sha256 | char(64) | no | | |
| decision_record_id | uuid | no | | DR `ENG-END/amend` |

#### staffing.referral_codes (v1)

Class: mutable aggregate. Scope: practitioner (own) + staff. Retention: `account_core` (`35` R-121).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `rfc` |
| referrer_practitioner_id | uuid | no | logical ref `profile.practitioners` (no FK, R-021) | pii:indirect |
| panel_id | uuid | yes | FK staffing.panels | One of panel or engagement |
| engagement_id | uuid | yes | | ck exactly one of `panel_id`, `engagement_id` |
| code | text | no | UK, 10 Crockford chars | `/invite/:code` (M-18) |
| status | text | no | ck in (`active`,`paused`,`revoked`) | §3.14; `paused` while the target has no forecast work (C7) |
| referrer_display | text | no | ck in (`name`,`colleague_in_field`) | Anonymity option (M-18) |
| note | text | yes | ck length ≤ 500 | Referrer's note, pii:indirect, erasable |
| monthly_use_cap | int | no | | `staffing.referral_link_monthly_cap` at creation, shown as a fact |
| bonus_terms_version_ref | text | no | | S-20 version; bonus amount shown to invitees (D-56) |

#### staffing.referrals (v1)

Class: mutable aggregate. Scope: practitioner (own) + staff. Retention: `placement_record` (`35` R-121, R-129); `invitee_email` and `invitee_email_hmac` are erased under `subscriber_contact`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `rfr` |
| referral_code_id | uuid | no | FK | |
| invitee_email | text | yes | | **pii:direct**; only for "email invite" sends; erased after `staffing.referral_attribution_days` if no sign-up |
| invitee_email_hmac | char(64) | yes | | |
| invitee_practitioner_id | uuid | yes | UK where not null (first-touch attribution) | |
| status | text | no | ck in (`invited`,`signed_up`,`applied`,`admitted`,`started`,`qualified`,`not_eligible`,`expired`) | §3.15 |
| not_eligible_reason_code | text | yes | ck in `REFERRAL/*` | Reason always given (E-44) |
| attributed_at | timestamptz | yes | | |
| qualified_at | timestamptz | yes | | Bonus condition met; 17 accrues |
| decision_record_id | uuid | yes | | DR for `qualified` and `not_eligible` (money) |
| self_rating | smallint | yes | ck between 1 and 5 | "Know them well?" optional, never shown to the invitee, never used in vetting (signal only) |

#### Reporting views (`rv_*`)

Row-grain views per the canonical catalogue in `34` §6.3 (`35` R-008). Each is created `with (security_invoker = true, security_barrier = true)`, granted `select` to `app_system` only (so `practitioner_id` is allowed), with a contract test that 20's `dry_run` runs in CI (`34` §6.1). Aggregates (weekly counts, compliance rates, wait accuracy) are metric definitions in 20, not views. Dropped: `rv_offers_weekly` (→ `rv_offers`), `rv_ending_notice_compliance` (→ `rv_placement_endings`), `rv_wait_published_vs_realised` (→ `rv_expected_waits`), `rv_sector_disclosure` (13 owns the sector fact: `labs.rv_engagements`) and `rv_time_to_first_engagement` (20 computes LG-TTFE from 12 and the views below).

| View | Grain | Key columns | Practitioner ID | Feeds |
|---|---|---|---|---|
| `staffing.rv_offers` | offer | `offer_id`, `engagement_id`, `lab_org_id`, `practitioner_id`, `status`, `sent_at`, `accepted_at`, `declined_at`, `pays_less` (current revision), `below_private_minimum` | yes | `LG-OFFERED` (M-20, A-05) |
| `staffing.rv_panel_memberships` | membership × status change | `membership_id`, `panel_id`, `practitioner_id`, `status`, `waitlisted_at`, `admitted_at`, `inactive_reason`, `recorded_at` | yes | `LG-OFFERED` denominator, admissions KPI |
| `staffing.rv_placements` | placement | `placement_id`, `engagement_id`, `lab_org_id`, `field_id`, `practitioner_id`, `start_on`, `ready_at`, `ended_on`, `end_kind` | yes | `LG-TTFE`, fill-time KPI |
| `staffing.rv_placement_endings` | ended placement | `placement_id`, `ending_notice_id`, `practitioner_id`, `kind`, `reason_code`, `notice_days_required`, `notice_days_given`, `shortfall_days`, `wind_down_minor`, `currency`, `issued_on`, `end_on` | yes | `LG-NOTICE` (M-20, L-18) |
| `staffing.rv_rate_changes` | locked-rate change | `placement_rate_change_id`, `placement_id`, `change_kind`, `old_rate_minor`, `new_rate_minor`, `effective_on`, `source` | no | `LG-RATE-CHG` (M-20, L-18) |
| `staffing.rv_expected_waits` | publication | `publication_id`, `panel_id`, `computed_expected_on`, `published_expected_on`, `horizon_weeks`, `actor_kind`, `recorded_at` | no | `LG-WAIT`, wait accuracy (M-19, M-20) |

## 3. State machines

Transitions are enforced in `domain/` with `where id = $1 and status = $expected` (`00` §8.5). Every transition that changes a practitioner's access, money, terms or notice writes a DR in the same transaction.

### 3.1 Panel intake (`panels.intake_status`)

```mermaid
stateDiagram-v2
  [*] --> waitlist_only : CreatePanel
  waitlist_only --> open : SetPanelIntake [forecast current and places_set > 0] / DR INTAKE-set
  open --> waitlist_only : AdmitToPanel [places_remaining reaches 0] / event intake_changed
  open --> waitlist_only : ForecastLapsed [forecast_status none or stale] / DR system
  open --> closed : SetPanelIntake [reason] / DR
  waitlist_only --> closed : SetPanelIntake / DR
  closed --> waitlist_only : SetPanelIntake / DR
  open --> open : SetPanelIntake [new places] / DR
```

| From | To | Command or event | Guard | Side effects (writes, events, DR, SLA clock, notifications) |
|---|---|---|---|---|
| — | `waitlist_only` | `CreatePanel` | Field exists in published taxonomy | Panel row; `forecast_status = none`; no event consumers yet beyond audit |
| `waitlist_only` / `closed` | `open` | `SetPanelIntake` | `forecast_status = current`; `places_set > 0`; second approver if above recommendation; `idle_override_reason` if idle practitioners exist | New `intake_settings` version; `places_remaining = places_set`; DR `INTAKE/set`; `staffing.panel.intake_changed`; promotion of waitlisted members (§4.2) before any new applicant; waitlist subscribers notified (§4.3) |
| `open` | `waitlist_only` | `AdmitToPanel` consuming the last place | `places_remaining = 0` after decrement | `staffing.panel.intake_changed` (`reason = places_filled`); 12 converts pending admits to waitlist |
| `open` | `waitlist_only` | `staffing.compute_demand_forecasts` sets `forecast_status` to `none`/`stale` | Forecast older than `C7.forecast_max_age_days` or no demand source | System DR `INTAKE/forecast_lapsed` (rule ID + version); event; ops alert (fail closed, AP11) |
| any | `closed` | `SetPanelIntake` | Reason required | DR; event; M-03 panel card shows "Closed" with next intake if forecast |
| `open` | `open` | `SetPanelIntake` | Same as above | New version; `places_remaining` reset to the new `places_set` minus admissions since the version took effect |

### 3.2 Panel membership (`panel_memberships.status`)

```mermaid
stateDiagram-v2
  [*] --> admitted : AdmitToPanel [places_remaining > 0] / DR PANEL-admit
  [*] --> waitlisted : AdmitToPanel [no place] or WaitlistForPanel / DR PANEL-waitlist
  waitlisted --> admitted : PromoteFromWaitlist [place open, order rule] / DR system
  waitlisted --> inactive : LeavePanel or account closed
  admitted --> inactive : LeavePanel or account closed
  inactive --> waitlisted : RejoinPanel [new vetting decision]
  inactive --> admitted : RejoinPanel [new vetting decision and place]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `admitted` | `AdmitToPanel` (subscriber of `vetting.application.decided`, outcome `admit`) | Row lock on panel; `intake_status = open`; `places_remaining > 0` | Decrement; DR `PANEL/admit` (actor = the vetting decider, rule = capacity version); `staffing.panel_membership.admitted`; `candidate_features` refresh; match runs for open engagements in the field (§4.5) |
| — | `waitlisted` | `AdmitToPanel` with no place, or `WaitlistForPanel` (outcome `waitlist`, C7 capacity decline confirmed by a human, D-47) | — | Position by order rule; `expected_admission_on`; DR `PANEL/waitlist`; `staffing.panel_membership.waitlisted`; 22 tells the practitioner "You're in line for the next opening, expected …" (never "waiting list") |
| `waitlisted` | `admitted` | `PromoteFromWaitlist` (system, after `SetPanelIntake` opens places) | Published order rule; still `active` in 11; not `offer_restricted` is **not** a guard (restriction scope is 18's, admission is not an offer) | DR (system actor, rule `waitlist-order` version, causation = intake DR); event `admitted` with `from_waitlist = true`; realised wait recorded for the Ledger |
| `admitted`/`waitlisted` | `inactive` | `LeavePanel` (practitioner) or `iam.account_deletion.completed` | Practitioner's own choice only; staff cannot make a member inactive (that would be a removal, C4) | DR `PANEL/leave` (actor practitioner or system); open offers on that panel's engagements stay valid until expiry |
| `inactive` | `admitted`/`waitlisted` | `RejoinPanel` from a new `vetting.application.decided` | New human decision | As first admission |

### 3.3 Panel forecast freshness (`panels.forecast_status`)

```mermaid
stateDiagram-v2
  [*] --> none
  none --> current : compute_demand_forecasts [demand source exists]
  current --> stale : age > C7.forecast_max_age_days
  stale --> current : compute_demand_forecasts succeeds
  current --> none : no signed SOW and no pipeline in horizon
  stale --> none : no demand source
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| `none`/`stale` | `current` | Job `staffing.compute_demand_forecasts` | At least one signed-SOW or weighted pipeline source in horizon | `demand_forecasts` rows; recommended places; `computed_expected_on`; `staffing.panel.forecast_computed` |
| `current` | `stale` | Job sees `forecast_as_of` older than `C7.forecast_max_age_days` | — | Intake forced to `waitlist_only` if `open` (§3.1); A-05 banner "Forecast stale since …" |
| `current`/`stale` | `none` | Job finds no demand | — | Intake forced to `waitlist_only`; M-19/E-19 show "No forecast yet" |

### 3.4 Waitlist subscription (`waitlist_subscriptions.status`)

```mermaid
stateDiagram-v2
  [*] --> pending_confirmation : SubscribeToWaitlist
  pending_confirmation --> confirmed : ConfirmWaitlistSubscription [token valid and unexpired]
  pending_confirmation --> [*] : purge after TTL
  confirmed --> unsubscribed : Unsubscribe one click
  confirmed --> suppressed : comms bounce or complaint
  unsubscribed --> pending_confirmation : SubscribeToWaitlist again
  unsubscribed --> [*] : retention delete
  suppressed --> [*] : retention delete
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `pending_confirmation` | `SubscribeToWaitlist` (anonymous, M-19) | Turnstile token valid; rate limit; consent box ticked; not already `confirmed` for the same panel and email (then "You're already on this list") | Token hash; `staffing.waitlist.subscribed` → 22 sends the double opt-in email |
| `pending_confirmation` | `confirmed` | `ConfirmWaitlistSubscription` | Token matches, `confirm_expires_at > now()` | `staffing.waitlist.confirmed`; counted in A-05 demand signal |
| `pending_confirmation` | deleted | `staffing.purge_unconfirmed_waitlist` (`app_retention`) | Older than TTL | Deletion receipt |
| `confirmed` | `unsubscribed` | `UnsubscribeFromWaitlist` (token link) | — | Email kept only as HMAC for suppression until retention end |
| `confirmed` | `suppressed` | `comms.message.bounced` / `comms.message.complained` | Recipient HMAC matches | No further sends |

### 3.5 Panel spec version (`panel_specs.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : DraftPanelSpec
  draft --> confirmed : ConfirmPanelSpec [must rows valid and in engagement terms]
  confirmed --> superseded : ConfirmPanelSpec on a newer version
  draft --> [*] : DiscardPanelSpecDraft
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `draft` | `DraftPanelSpec` (lab PM) or `RequestPanelSpecChange` (copies the confirmed version) | Project phase ∈ (`contracting`,`panel_forming`,`pilot`,`production`) | Row; editable by lab users with `panel_specs:write` |
| `draft` | `confirmed` | `ConfirmPanelSpec` | ≥ 1 `must` row of kind `field`; every `must` row maps to a requirement published in the engagement terms (13), otherwise `STAFFING.SPEC_MUST_NOT_ON_LISTING` (a hidden must-have would make the public listing untrue); composition shares ≤ 100% | `staffing.panel_spec.confirmed` (13 moves phase to `panel_forming`); match runs for the project's open engagements; A-08 requirement bar refreshes |
| `confirmed` | `superseded` | Confirmation of a newer version | — | In-flight offers keep their terms; new runs use the new version |

### 3.6 Matching policy version (`matching_policy_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : DraftMatchingPolicy
  draft --> published : PublishMatchingPolicy [two approvers] / DR MATCH-POLICY-publish
  published --> superseded : PublishMatchingPolicy on a newer version
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `draft` | `DraftMatchingPolicy` (`data_owner`) | — | — |
| `draft` | `published` | `PublishMatchingPolicy` | Publisher `data_owner`, approver `supply_ops` with `matching:approve`, different people; public summary content key exists and is published (23); no tier refers to a forbidden factor (§4.5.5) | DR; `staffing.matching_policy.published`; E-16/M-06 method text changes; the version ID appears on every later match run |
| `published` | `superseded` | Next publish | — | Old runs remain explainable under their version |

### 3.7 Match run (`match_runs.status`)

```mermaid
stateDiagram-v2
  [*] --> running : ComputeMatches
  running --> completed : all candidates evaluated
  running --> failed : dependency error or input mismatch
  completed --> superseded : newer run for the same engagement
  failed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `running` | `ComputeMatches` (job or `delivery_lead`) | Engagement `open` (13); no other `running` run for it | Snapshot hash |
| `running` | `completed` | Same command | — | Candidate rows; `staffing.match_run.completed`; previous `completed` run → `superseded`; its `proposed` candidates → `lapsed` |
| `running` | `failed` | Same command | Spec/listing mismatch, stale features beyond `staffing.features_max_age_hours`, query failure | `error_code`; ops alert; previous run stays `completed` |

### 3.8 Match candidate (`match_candidates.status`)

```mermaid
stateDiagram-v2
  [*] --> proposed : ComputeMatches
  proposed --> offered : SendOffers
  proposed --> skipped : SendOffers on a lower rank [skip reason]
  proposed --> lapsed : run superseded or engagement closed
  skipped --> offered : SendOffers later
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `proposed` | `ComputeMatches` | — | Ineligible rows are written too (for "why not" explanations) but never move past `proposed` |
| `proposed` | `offered` | `SendOffers` | `eligibility = eligible` (or manual offer with reason) | `offer_id` set |
| `proposed` | `skipped` | `SendOffers` that offers a lower-ranked eligible candidate first | `skip_reason_code` from `MATCH-SKIP/*` (`practitioner_asked_to_pause`, `start_date_conflict_confirmed`, `composition_target`, `language_variant_needed`, `other_with_note`) | Audit event; counted in the override-rate metric (§4.5.6 F9) |
| `proposed`/`skipped` | `lapsed` | Newer run or `labs.engagement.closed` | — | — |

### 3.9 Offer (`offers.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : ComposeOffer
  draft --> sent : SendOffers [terms valid, place reserved]
  sent --> sent : ReviseOffer [never lowers terms] / new revision
  sent --> accepted : AcceptOffer [latest revision read]
  sent --> declined : DeclineOffer
  sent --> expired : ExpireOffer job [expires_at passed]
  sent --> withdrawn : WithdrawOffer [reason]
  accepted --> expired : ExpireOffer job [signatures incomplete at deadline]
  accepted --> withdrawn : WithdrawOffer [engagement closed before signature]
  accepted --> [*] : StartPlacement
  declined --> [*]
  expired --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `draft` | `ComposeOffer` (A-08 composer) | Engagement `open`; terms from `labs.GetEngagementTerms` and `pay` rate card | Draft revision 1 |
| `draft` | `sent` | `SendOffers` | Terms schema valid incl. `sector_label` (C13), monitoring matches listing (C9), rate ≥ rate card (C17), notice days ≥ minimum (C2); a free place exists (I-7); practitioner eligible or manual reason; not below private minimum unless override reason | `place_reserved = true`; `pays_less` computed; `expires_at`; `candidate_features.last_offered_at`; `staffing.offer.sent` → 22 (S-26 offer email, E-15 Action needed) |
| `sent` | `sent` | `ReviseOffer` | New revision does not lower rate, notice days or wind-down example; reason given | `staffing.offer.revised`; practitioner must re-read; `accepted_revision_no` must match the new number |
| `sent` | `accepted` | `AcceptOffer` (practitioner) | `revision_no = current_revision_no`; not expired; still eligible on hard gates G3, G5, G11 (re-checked) | `staffing.offer.accepted` → 11 starts client-required checks (E-10); signing deadline = `expires_at` (unchanged) |
| `sent` | `declined` | `DeclineOffer` | — | Place released; optional reasons stored; `staffing.offer.declined`; copy "This doesn't affect your standing or future offers" |
| `sent`/`accepted` | `expired` | `ExpireOffer` (job) | `now() > expires_at`; extended automatically by `staffing.signing_outage_extension_hours` when the signing failure is ours (E-18) | Place released; `staffing.offer.expired`; practitioner told (A-08: "told, not left pending"); E-17 "This offer closed on …" |
| `sent`/`accepted` | `withdrawn` | `WithdrawOffer` (`delivery_lead`) | Reason code; if `accepted`, only for `engagement_closed` and the practitioner is told; never to replace with worse terms (use a new offer labelled "pays less") | Place released; `staffing.offer.withdrawn` |
| `accepted` | (placement) | `StartPlacement` | All required `practitioner` signatures present for `offer_terms_sha256` of the accepted revision | Placement created (§3.10) |

### 3.10 Placement (`placements.status`)

```mermaid
stateDiagram-v2
  [*] --> onboarding : StartPlacement [all documents signed] / DR PLACEMENT-start, rate locked
  onboarding --> active : MarkPlacementReady [before_first_brief steps done and start_on reached]
  onboarding --> ending : IssueEndingNotices cancel_before_start
  active --> ending : IssueEndingNotices / DR ENG-END
  active --> active : RaisePlacementRate up only / DR
  active --> active : ReducePlacementHours / partial ending notice
  ending --> active : WithdrawEndingNotice [practitioner agreed]
  ending --> ended : EndPlacement job [end_on passed]
  ended --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `onboarding` | `StartPlacement` (system, on last signature) | Offer `accepted`; signatures complete; engagement still `open` | Rate locked from accepted revision; onboarding steps created with reuse (§4.8); DR `PLACEMENT/start`; offer `place_reserved` → placement holds the place; `staffing.placement.started` → 15 (allow training/calibration briefs), 19 (Record entry `in_progress`), 16 (calibration need); 17 reads terms through `GetPlacementTerms` and does not subscribe (`35` R-046) |
| `onboarding` | `active` | `MarkPlacementReady` (system, step events) | All `before_first_brief` steps `done`/`reused`/`not_required`; `start_on <= today` in placement time zone | `ready_at`; `staffing.placement.ready` → 15 issues production briefs |
| `onboarding`/`active` | `ending` | `IssueEndingNotices` | §4.10 guards (wind-down computed, two-person when short) | Notice issued; `SLA-NOTICE` clock started; `staffing.placement.ending_notice_issued` |
| `active` | `active` | `RaisePlacementRate` | `new > old`; finance approval for individual raises; automatic for `labs.engagement.rate_raised` | Rate change row; DR; `staffing.placement.rate_raised` |
| `active` | `active` | `ReducePlacementHours` | Lost hours > `C2.hours_reduction_threshold_bps` of expected ⇒ partial ending notice with wind-down on the lost hours (D-03) | `hours_reduction` notice + rate-change row |
| `ending` | `active` | `WithdrawEndingNotice` | Practitioner's recorded agreement (`practitioner_agreement_dr_id`, `35` R-060; resolves Q-4) | Notice `withdrawn`; clock stopped with reason; DR |
| `ending` | `ended` | `EndPlacement` (job) | `end_on` < today in placement time zone | `ended_on`, `end_kind`; clock stopped; `staffing.placement.ended` → 15 (stop briefs), 19 (Record entry final), 18 (history); 17 does not subscribe (closure covers final pay, `35` R-046) and 13 does not bill from it (`35` R-094) |

### 3.11 Onboarding step (`placement_onboarding_steps.status`)

```mermaid
stateDiagram-v2
  [*] --> locked : created with prerequisite
  [*] --> not_started : created
  [*] --> reused : created [satisfied earlier]
  [*] --> not_required : created [engagement does not need it]
  locked --> not_started : prerequisite done
  not_started --> in_progress : step started event
  in_progress --> done : step completed event
  not_started --> done : step completed event
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `reused` | `StartPlacement` | e.g. identity verification passed (11 `GetReusableSteps`), training already completed on the same Standard version | `reused_from_on` |
| `locked` | `not_started` | `CompleteOnboardingStep` on the prerequisite | Order: documents → verification → training → calibration | — |
| `not_started` | `in_progress` | `work.training.started` (if published), calibration brief opened, `profile.background_check.started` (`client_checks`) | — | — |
| any open | `done` | `CompleteOnboardingStep` (system) from `work.training.completed`, `quality.calibration_round.completed` with `result = calibrated`, `pay.payout_method.ready`, `profile.identity_verification.passed`, `iam.mfa_factor.enrolled`, `profile.background_check.completed` with status `clear` (v1, `client_checks`, integration round 2) | Subject matches the placement's engagement | `MarkPlacementReady` re-evaluated; E-20 updates |

A calibration round below threshold leaves the step `in_progress` and offers another paid round (E-20); it never ends the placement without the C4 route.

### 3.12 Ending notice batch (`ending_notice_batches.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : PrepareEndingNotices
  draft --> pending_approval : IssueEndingNotices [requires_second_approver]
  draft --> approved : IssueEndingNotices [no second approver needed] / DR
  pending_approval --> approved : ApproveEndingNotices [approver differs] / DR
  pending_approval --> draft : RejectEndingNotices [reason]
  approved --> issuing : workflow starts
  issuing --> issued : every notice issued
  issuing --> partially_blocked : some notices blocked
  partially_blocked --> issued : RetryBlockedNotices succeeds
  draft --> cancelled : CancelEndingNotices
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `draft` | `PrepareEndingNotices` (A-10) | Placements in scope are `onboarding`/`active`; reason code valid | Calculator rows (`ending_notices.status = pending`) with wind-down from `pay.CalculateWindDown` |
| `draft` | `approved` / `pending_approval` | `IssueEndingNotices` | Preview checklist (Ops §0.7) passed; quality reason ⇒ evidence and `qa_lead` field qualification | DR `ENG-END/approve_batch` when approved |
| `pending_approval` | `approved` | `ApproveEndingNotices` (`finance_approver`, or `qa_lead` for quality) | Different person; not in conflict exclusions | DR with `second_approver_id` |
| `approved` | `issuing` → `issued` / `partially_blocked` | `IssueEndingNoticesWorkflow` (job `staffing.issue_ending_notices`, `35` R-134) | Each notice re-computes wind-down at issue time and fails closed | Per-notice DR and events |

### 3.13 Ending notice (`ending_notices.status`)

```mermaid
stateDiagram-v2
  [*] --> pending : PrepareEndingNotices
  pending --> blocked : IssueEndingNotice [wind-down unavailable]
  blocked --> pending : RetryBlockedNotices
  pending --> issued : IssueEndingNotice [wind-down computed] / DR, SLA-NOTICE started
  issued --> issued : AmendEndingNotice [later date or higher amount] / DR
  issued --> issued : AcknowledgeEndingNotice / receipt only
  issued --> effective : EndPlacement job
  issued --> withdrawn : WithdrawEndingNotice [practitioner agreed] / DR
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `pending` | `PrepareEndingNotices` | — | Calculator snapshot |
| `pending` | `blocked` | `IssueEndingNotice` | `pay.CalculateWindDown` error, missing trailing hours, or amount 0 with shortfall > 0 | `blocked_error_code`; A-10 shows it; nothing is sent (X8) |
| `pending` | `issued` | `IssueEndingNotice` (workflow step, system actor carrying the batch approval DR as causation) | Batch `approved`; placement still `onboarding`/`active`; quality reason ⇒ `standing.OpenAccountReview` succeeds in the same transaction | DR `ENG-END/<code>` with practitioner snapshot; `platform.StartClock('SLA-NOTICE')`; placement → `ending`; `staffing.placement.ending_notice_issued` → 17 accrues wind-down, 18 Standing `notice`, 15 `work_eligibility.ends_on`, 22 S-26 + E-40 Action needed (13 bills wind-down from `pay.pay_line.accepted`, `35` R-094) |
| `issued` | `issued` | `AmendEndingNotice` | `new_end_on >= old_end_on`; `new_wind_down_minor >= old_wind_down_minor` (a reduction is possible only by withdrawal with the practitioner's agreement, `35` R-060) | Amendment row; DR; `staffing.placement.ending_notice_amended` with `practitioner_agreement_dr_id`; E-40 version banner |
| `issued` | `issued` | `AcknowledgeEndingNotice` (practitioner) | — | `acknowledged_at`; no effect on pay (E-40) |
| `issued` | `effective` | `EndPlacement` | `end_on` passed | Clock stopped `met` |
| `issued` | `withdrawn` | `WithdrawEndingNotice` | Practitioner agreement recorded (E-40 "Keep my engagement"); otherwise the notice stands | Clock stopped `withdrawn`; DR; event carries `practitioner_agreement_dr_id`; 17 supersedes the unpaid wind-down line only when that field is present (`35` R-060) |

### 3.14 Referral code (`referral_codes.status`, v1)

```mermaid
stateDiagram-v2
  [*] --> active : CreateReferralLink [panel open or engagement open]
  active --> paused : target has no forecast work
  paused --> active : target reopens
  active --> revoked : RevokeReferralLink
  paused --> revoked : RevokeReferralLink
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `active` | `CreateReferralLink` | Referrer eligible (D-56, Q-4.1); target panel `open` or engagement `open` (C7) | `staffing.referral_link.created` |
| `active` | `paused` | `staffing.panel.intake_changed` to not open, `labs.engagement.closed` | — | M-18 shows "This brief closed… here's what's open"; E-44 "Not accepting referrals: panel full" |
| `paused` | `active` | Intake reopens | — | — |
| any | `revoked` | Referrer or `supply_ops` (spam) | — | — |

### 3.15 Referral (`referrals.status`, v1)

```mermaid
stateDiagram-v2
  [*] --> invited : SendReferralInvite or link opened
  invited --> signed_up : AttributeReferral on iam.user.created
  invited --> expired : attribution window passed
  signed_up --> applied : vetting.application.started
  applied --> admitted : staffing.panel_membership.admitted
  admitted --> started : staffing.placement.started
  started --> qualified : bonus condition met / DR
  signed_up --> not_eligible : DisqualifyReferral [human, reason] / DR
  applied --> not_eligible : DisqualifyReferral / DR
  admitted --> not_eligible : DisqualifyReferral / DR
  started --> not_eligible : DisqualifyReferral / DR
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `invited` | `SendReferralInvite` (email) or M-18 visit with code | Code `active`; monthly cap not exceeded | Email via 22 under the referrer's name |
| `invited` | `signed_up` | `AttributeReferral` (subscriber of `iam.user.created` with `ref` attribution) | Within `staffing.referral_attribution_days`; first touch wins; invitee ≠ referrer | `staffing.referral.attributed` |
| … | `admitted`, `started` | Own events | — | Status tiles on E-44 |
| `started` | `qualified` | `QualifyReferral` (system) | Invitee has `staffing.referral_bonus_condition_accepted_briefs` accepted submissions (from `quality.submission.accepted`) | DR `REFERRAL/qualify`; `staffing.referral.qualified` → 17 `AccrueReferralBonus` |
| any open | `not_eligible` | `DisqualifyReferral` (`supply_ops`) | Human; reason code (`REFERRAL/self_referral`, `REFERRAL/spam`, `REFERRAL/outside_window`); self-referral signals are only signals | DR; reason shown to the referrer on E-44; never affects the invitee's application or anyone's Standing |

## 4. Key workflows

Participant codes: `VET` 12, `LAB` 13, `WRK` 15, `QUA` 16, `PAY` 17, `STD` 18, `REC` 19, `COM` 22, `OPS` 25, `PLT` 26, `STF` this module, `OB` outbox. A grey `rect` marks one database transaction.

### 4.1 Admission into a panel (capacity applied atomically)

12 decides admission (C8); this module applies capacity at the moment the decision lands, so two concurrent admits can never both take the last place (C7, X9).

```mermaid
sequenceDiagram
  participant VET as 12 Vetting
  participant OB as Outbox
  participant STF as 14 Staffing
  participant COM as 22 Comms
  VET->>STF: GetPanelCapacity panelId, sync query
  STF-->>VET: intake_status, places_remaining, as_of
  VET->>OB: vetting.application.decided outcome admit
  OB->>STF: deliver event
  rect rgb(235,235,235)
    STF->>STF: lock panel row FOR UPDATE
    alt places_remaining greater than 0
      STF->>STF: insert membership admitted, decrement places
      STF->>OB: staffing.panel_membership.admitted carrying 12's DR id
    else no place left
      STF->>STF: insert membership waitlisted with position
      STF->>STF: RecordDecision PANEL-waitlist, capacity rule version, related_dr_id = 12's DR
      STF->>OB: staffing.panel_membership.waitlisted
      STF->>OB: staffing.panel.intake_changed reason places_filled
    end
  end
  OB->>COM: membership event
  COM-->>COM: S-25.5 on admitted or S-25.7 on waitlisted, never both
  OB->>VET: staffing.panel.intake_changed
  VET-->>VET: later decisions read capacity as waitlist
```

1. `vetting.DecideApplication` reads `GetPanelCapacity` (sync) to choose between "admit" and "waitlist"; the read is advisory.
2. `AdmitToPanel` (subscriber) locks the panel row, re-checks `places_remaining`, and writes the membership and the event in one transaction. **One decision, one DR (`35` R-098):** a straight admit writes no second DR; `staffing.panel_membership.admitted` carries 12's `APP/admit` DR id. Only when the outcome differs from 12's decision (capacity race) does 14 write `PANEL/waitlist`, citing the capacity rule version and 12's DR as `related_dr_id`. The conversion is favourable-neutral (admitted to the line, not declined), so E-14 shows one decision, or one decision plus the capacity outcome.
3. **The practitioner is told the outcome from this module's event**, not from `vetting.application.decided`, so a race never produces "admitted" followed by "actually waitlisted": 22 sends S-25.5 on `staffing.panel_membership.admitted` and S-25.7 on `staffing.panel_membership.waitlisted`; `vetting.application.decided` only triggers S-25.6 (decline) and resolves the S-25.2/S-25.4 schedules (`35` R-036; resolves Q-1).
4. Failure: if the membership insert fails (unique violation, practitioner already a member), the consumer receipt is written and the duplicate is ignored; any other failure retries with backoff, then dead-letters with an ops alert. The vetting decision itself is unaffected.
5. `vetting.application.decided` with `outcome = waitlist` (human-confirmed capacity waitlist, D-47) calls `WaitlistForPanel` directly. Waitlist decisions are appealable (route `appeal`, `35` R-165).

### 4.2 Forecast, intake and promotion from the waitlist (A-05)

```mermaid
sequenceDiagram
  participant JOB as Scheduler
  participant STF as 14 Staffing
  participant LAB as 13 Labs
  participant WRK as 15 Work
  participant OPS as Supply ops
  participant OB as Outbox
  JOB->>STF: staffing.compute_demand_forecasts daily
  STF->>LAB: ListDemandSchedule by field and week, sync query
  STF->>WRK: GetWeeklyHoursByField trailing 8 weeks, sync query
  rect rgb(235,235,235)
    STF->>STF: insert demand_forecasts rows, recommended places, computed wait
    STF->>STF: forecast_status current or none
    STF->>OB: staffing.panel.forecast_computed
  end
  OPS->>STF: SetPanelIntake places_set, order rule, reason
  rect rgb(235,235,235)
    STF->>STF: guards: forecast current, approver if above recommendation, idle check
    STF->>STF: insert intake_settings version, RecordDecision INTAKE-set
    STF->>STF: PromoteFromWaitlist in order rule until places used, one DR each
    STF->>OB: staffing.panel.intake_changed
    STF->>OB: staffing.panel_membership.admitted from_waitlist
  end
  OB->>STF: intake_changed consumed by staffing.notify_waitlist
  STF->>OB: staffing.waitlist.notified per subscriber, spread by daily budget
```

**Forecast method `wfi-1.0` (Work-First Intake).** All N values are parameters (`00` §12.3).

| Symbol | Definition | Source |
|---|---|---|
| H | Horizon in weeks, `C7.forecast_horizon_weeks` (default 8, D-41) | 25 |
| S(w) | Signed-SOW hours for the panel's field in week w | `labs.ListDemandSchedule` |
| P(w) | Σ over pipeline deals of probability × hours in week w; if S(w) = 0 for every w, P is multiplied by `C7.pipeline_only_places_fraction` | 13 (probability weights owned per D-38) |
| D(w) | S(w) + P(w) | |
| α | Availability factor: median over members with ≥ 4 weeks of history of actual ÷ declared weekly hours, trailing 8 weeks, clamped to [`staffing.availability_factor_floor_bps`, 10000]; `staffing.availability_factor_default_bps` when fewer than `staffing.availability_factor_min_n` members have history | 15 actuals, 11 declared |
| C(w) | α × Σ declared weekly hours of `admitted` members who are active, not snoozed in week w and available from week w | `candidate_features` |
| h_med | Median worked weekly hours per active member, trailing 8 weeks (fallback α × median declared) | 15 |
| N(w) | max(0, floor((D(w) − C(w)) ÷ h_med)) | |
| A(w) | Expected departures by week w = round(w × trailing 12-week weekly departure rate × admitted count) | own memberships |
| O(w) | Cumulative places the forecast supports by week w = max over u ≤ w of N(u), plus A(w); non-decreasing | |
| R | Recommended places now = O(`C7.intake_lookahead_weeks`) (default 4) | |

- **Fail closed.** No S and no P in horizon ⇒ `forecast_status = none` ⇒ intake `waitlist_only` (X9). A recommendation is never above zero without a forecast.
- **Idle check.** Opening places while `idle_n > 0` (admitted, free capacity, no offer for `staffing.idle_priority_days`) requires `idle_override_reason` (A-05 §3), because the gap estimate already counts their hours.
- **Above recommendation** requires a second approver with `intake:approve`.
- **Expected wait, per waitlisted member at position k:** W(k) = smallest w in 1..H with `places_remaining + O(w) >= k`; `expected_admission_on` = Monday of the current UTC week + 7 × W(k) days; none ⇒ null ("We don't have a date yet", plus the 7-day update promise from W-07).
- **Expected next intake for a new applicant (M-19, M-03, LG-WAIT):** W(L + 1) with L = current waitlist length. `computed_expected_on` is that date; `published_expected_on` = max(computed, staff-set) and is never earlier (check constraint, C7). Dates beyond H are not shown (D-41).
- **Slip notice:** when a member's new `expected_admission_on` is later than the last date told by more than `C7.wait_slip_notify_days` (default 7, D-41), or becomes null, emit `staffing.panel_membership.expected_wait_slipped` (22 notifies). Improvements are shown in-app without a message.
- **Promotion order:** `first_come` = `waitlisted_at` ascending; `sub_field_need` = members whose `waitlist_sub_field_ids` intersect the sub-fields with the largest gap first, then `waitlisted_at`. The rule in force is shown on E-05 ("in line for the next opening") and A-05.
- **Accuracy:** when a forecast week closes, `actual_worked_seconds` is written once; forecast vs actual by horizon is an A-05 metric and a candidate Ledger metric (E-19 open question). The "8 of the last 10 times" confidence line ships only after accuracy is measured (D-41).

Failure paths: a sync query failure leaves the previous forecast in place, marks the run failed in `platform.job_runs`, and after `C7.forecast_max_age_days` the panel goes `stale` and intake closes to `waitlist_only`. `SetPanelIntake` with a stale forecast fails with `STAFFING.FORECAST_NOT_CURRENT`.

### 4.3 Pre-account waitlist and "notify me" (M-19)

```mermaid
sequenceDiagram
  participant V as Visitor
  participant WEB as M-19 page
  participant STF as 14 Staffing
  participant OB as Outbox
  participant COM as 22 Comms
  V->>WEB: Notify me with email, field, country, consent
  WEB->>STF: SubscribeToWaitlist with Turnstile token
  alt rate limited or token invalid
    STF-->>WEB: rate_limited or validation error with retry time
  else already confirmed for this panel
    STF-->>WEB: already on this list, change preferences link
  else new
    rect rgb(235,235,235)
      STF->>STF: insert pending_confirmation, token hash
      STF->>OB: staffing.waitlist.subscribed
    end
    OB->>COM: send double opt-in email
    V->>STF: ConfirmWaitlistSubscription token
    STF->>OB: staffing.waitlist.confirmed
  end
  Note over STF,COM: Later, on intake opened or engagement opened in field and country
  STF->>OB: staffing.waitlist.notified, one per subscription per trigger
  OB->>COM: one email per subscriber, unsubscribe in one click
```

1. Minimum data only: email, field (or free text), sub-fields, country, optional hours band, two separate consents.
2. The status card above the form renders the panel's `published_expected_on` (LG-WAIT, labelled "forecast") and LG-OFFERED from 20; "No forecast yet" when null.
3. `staffing.notify_waitlist` selects confirmed subscriptions for the panel whose country is eligible for the opening (12 `CheckEligibility` for the country, engagement `eligible_countries`), inserts `waitlist_notifications` with `unique (subscription_id, trigger_ref)` (so a replay never sends twice), and schedules them at most `staffing.max_waitlist_emails_per_day` per day, oldest confirmation first, so the email budget (Resend Free 100/day, `02` row 9) is never exceeded by a waitlist burst while C2/C5 notices are pending (§8).
4. Joining never implies admission; the email says "briefs are open in your field; apply here", never "you're in".
5. Free-text fields create a `staffing.waitlist.demand_signal` event for supply ops (A-05) and no panel.

### 4.4 Panel spec (L-07)

```mermaid
sequenceDiagram
  participant L as Lab PM
  participant STF as 14 Staffing
  participant PRF as 11 Profile
  participant LAB as 13 Labs
  participant OB as Outbox
  L->>STF: DraftPanelSpec rows must and preferred, composition targets
  STF->>PRF: CountVerifiedPool per cumulative must prefix, sync query
  STF-->>L: GetPanelBuilder funnel, pool figures suppressed below 5, ramp forecast
  L->>STF: ConfirmPanelSpec
  STF->>LAB: GetEngagementTerms for the project's engagements
  alt a must row is not on the published listing
    STF-->>L: STAFFING.SPEC_MUST_NOT_ON_LISTING with the row to relax or add to terms
  else valid
    rect rgb(235,235,235)
      STF->>STF: status confirmed, previous confirmed superseded
      STF->>OB: staffing.panel_spec.confirmed
    end
    OB->>LAB: phase panel_forming
    OB->>STF: ComputeMatches for open engagements
  end
```

- The funnel shows how each must row narrows the verified pool (11 counts) and then the staffing-owned stages: admitted to the panel, with availability, already qualified on a similar Standard. Every count passes `suppressSmallN(n, 5)` (X10).
- "Pool too small" shows the relaxations with their pool gain and the expected recruitment lead time (LG-TTFE); it never shows individuals.
- Labs never select individuals here (C20). The named-panel shortlist (L-08/L-09) is v1 behind D-78 and a Restricted-tier contract; even then a shortlist entry becomes a `preferred` factor with the practitioner's consent, never a must or an exclusion (open question Q-6).

### 4.5 Matching

Matching answers one question per open engagement: **in what order should the eligible admitted practitioners be offered the open places, and why?** It is a proposal for a human delivery lead (A-08) to act on; no offer is sent by the algorithm at MVP. Auto-offers (E-17 "instant offers") are v1 behind flag `staffing.auto_offers` and use the same order.

Design rules, from the blueprint and commitments:
- **No hidden score** (E-16, A-08). The order is a published lexicographic sequence of factors (D-69: publish factors and their order). There are no weights to hide.
- **Stated requirements only.** Every factor that can push a practitioner up or down is either a requirement the lab stated in the listing or spec, or a published fairness rule.
- **Same function everywhere.** The board fit reasons (E-16), the offer's "why you got this offer" (E-17), the staff candidate table (A-08) and the "why not yet" explanation (E-19) are rendered from one evaluator in `domain/matching.ts`.
- **Reproducible.** Each run stores its inputs' hash, policy version and every candidate's factor values.

#### 4.5.1 Inputs

| Input | Fields used | Source (query) | Snapshot |
|---|---|---|---|
| Engagement | field and sub-fields; must-have credentials, years, current practice, languages; accepted qualifications and threshold band; brief types; expected and max weekly hours; start and planned end; eligible countries; places; Protected category; rate card ID, rate, unit, currency; security tier; monitoring policy; conflict policy flags | `labs.GetEngagementTerms` | Hash in `input_sha256` |
| Panel spec | must rows (subset of the listing), preferred rows, composition targets | own `panel_specs` (confirmed) | ID on run |
| Candidate features | per §2.2 `candidate_features` | own projection, refreshed from 10, 11, 12, 15, 16, 18, 19, 25 queries | `refreshed_at` ≤ `staffing.features_max_age_hours` or the run fails |
| Commitments in flight | committed weekly hours, open offers per practitioner | own `placements`, `offers` | — |
| Policy | gates, tiers, parameters | own `matching_policy_versions` (published) | ID on run |
| Jurisdiction | country eligibility | `vetting.CheckEligibility` | per country, cached per run |
| FX (only when currencies differ) | indicative rate | `pay.GetReferenceFxRate` | per run |

#### 4.5.2 Pipeline

```mermaid
flowchart TB
  A["Trigger: engagement opened, spec confirmed, place freed, nightly"] --> B["Load engagement terms, confirmed spec, published policy"]
  B --> C{"Spec must rows all on listing?"}
  C -->|no| F1["Run failed: SPEC_MUST_NOT_ON_LISTING, alert"]
  C -->|yes| D["Pool: admitted members of the engagement field panel"]
  D --> E{"Features fresh?"}
  E -->|no| F2["Refresh stale rows, else run failed"]
  E -->|yes| G["Evaluate all gates G1 to G13 for every candidate, no short circuit"]
  G --> H["Ineligible rows stored with every unmet reason"]
  G --> I["Eligible rows: compute T2 to T7 factor values"]
  I --> J["Lexicographic order T2 band, T3 idle, T4 readiness, T5 capacity, T6 days waiting, T7 hash"]
  J --> K["Select places_open slots: composition and idle-floor promotions within allowed bands"]
  K --> L["Write rank_position and reasons, run completed"]
  L --> M["A-08 shows ordered candidates with reasons, delivery lead sends offers"]
```

#### 4.5.3 Hard eligibility gates

All gates are evaluated for every candidate (so an explanation lists every unmet requirement, not only the first). A candidate is `eligible` only if every gate passes.

| Gate | Passes when | Reason code if not | Who may see the reason |
|---|---|---|---|
| G1 Panel | Practitioner is `admitted` to the engagement field's panel (or its parent, if the engagement accepts the parent field) | `needs_panel_admission` {panel} | Practitioner, staff |
| G2 Must requirements | Every `must` row holds: credential `verified`, unexpired on `start_on`, jurisdiction pattern matches; years ≥ N; current practice; language at proficiency; level ≥ stated; qualification band ≥ stated | `needs_credential` {type, jurisdiction, held}, `needs_years` {required, have}, `needs_current_practice`, `needs_language` {language, level}, `needs_level` {level}, `needs_qualification_band` {qualification, band} | Practitioner, staff |
| G3 Jurisdiction | Country ∈ engagement `eligible_countries`, `CheckEligibility = eligible`, work authorisation declared for it (D-02) | `country_not_eligible` {country}, `needs_work_authorisation` | Practitioner, staff |
| G4 Qualification | A result with band ≥ threshold on one of the accepted qualifications | `needs_qualification` {qualification, paid estimate range} | Practitioner, staff |
| G5 Offer restriction | No active restriction whose scope covers new offers (`new_briefs` or `account`, 18) | `offers_paused_restriction` {account_review_ref} | Practitioner (links E-41), staff with `standing:read` |
| G6 Own pause | Not snoozed ("looking for work" paused) across `start_on` | `paused_by_you` {until} | Practitioner, staff |
| G7 Capacity | available − committed ≥ expected hours × `staffing.min_free_capacity_fraction_bps` | `availability_short` {free, needed} | Practitioner, staff |
| G8 Private minimum | Offer rate ≥ private minimum (same unit; other currency converted with a `staffing.fx_tolerance_bps` margin counted as "below") | `below_private_minimum` | Practitioner only; staff see "Rate below their private minimum: yes" (A-08), never the amount |
| G9 Protected | Engagement not Protected, or the practitioner has an active opt-in for its category and no current step-away (C14) | `protected_not_opted_in` | Practitioner, staff |
| G10 Start date | `available_from_on` ≤ `start_on` + `staffing.start_date_slack_days` | `start_date_late` {available_from} | Practitioner, staff |
| G11 No duplicate | No open offer and no live placement on this engagement | `already_on_engagement` | Practitioner, staff |
| G12 Open-offer cap (F2) | Open offers < `staffing.max_open_offers_per_practitioner` | `open_offer_limit` {limit} | Practitioner, staff |
| G13 Conflicts | No declared conflict with the lab org or sector; if the engagement sets `exclude_concurrent_task_family`, no live placement on the same task family for another lab in the same sector (L-07 neutrality default) | `conflict_declared`, `concurrent_task_family` | Practitioner (own declaration), staff; never names the other lab |

A closed account (`practitioner_status = closed`) is excluded silently from the pool, and so is an account in deletion cooling-off (`is_deletion_pending`, `35` R-059). Rival-lab neutrality uses the default G13 rule only (`35` R-165).

#### 4.5.4 Ordering among eligible candidates (the published "Best match" rule for offers)

Eligible candidates are sorted lexicographically by the tiers below, in this order. Each tier is a fact the practitioner can see about themselves.

| Tier | Factor | Values (better first) | Why it is here |
|---|---|---|---|
| T2 | Preferred requirements met | band 3 = all, 2 = at least two-thirds, 1 = some, 0 = none (all candidates are band 3 when the spec has no preferred rows) | The lab stated these in the spec; banding stops one marginal row dominating |
| T3 | Waiting for work (idle priority) | idle ≥ `staffing.idle_priority_days` (default 14, A-05) first | C7 and the Ledger utilisation figure (LG-OFFERED): people already admitted get work before intake grows |
| T4 | Steps already done | more onboarding steps already satisfied (identity reused, trained on this Standard version, calibrated on it) first | Shorter time to first paid brief; fewer repeated steps (E-16 "3 of 4 steps done") |
| T5 | Full capacity | free weekly hours ≥ the engagement's expected hours first | Stable panels; avoids partial availability |
| T6 | Days waiting | longer since last offer (or since admission if never offered) first | Rotation: the same people are not offered every time |
| T7 | Tie-break | ascending `sha256(run_id ‖ practitioner_id)` | Deterministic and unbiased; no hidden preference |

Selection of the first K = `places_open` positions then applies two bounded promotions:

1. **Composition targets (L-07 §3).** If the projected mix (placed + reserved + selected so far) of a composition category is below its target share × places needed, the next slot goes to the highest-ranked candidate of that category **within the same T2 band** as the candidate it displaces. Promotion never crosses a gate or a T2 band. Reason shown: `composition_target` {category}.
2. **Idle floor (F3).** At least ceil(K × `staffing.idle_floor_share_bps` / 10000) of the K slots go to idle-priority candidates when such candidates exist with a T2 band no more than one below the candidate displaced. Reason shown: `idle_floor` {days_waiting}.

Ranks after K continue in plain tier order (the queue for places that free up later).

#### 4.5.5 Factors that are never used

Enforced by type (the evaluator's `MatchInput` type has no such fields), by a CI test that the evaluator reads only allow-listed `candidate_features` columns, and by `PublishMatchingPolicy` rejecting unknown tier codes (test `staffing.matching_uses_only_allowlisted_factors`).

| Never used to rank or exclude | Reason |
|---|---|
| The private minimum amount (gate G8 only) | Ranking by it would favour cheaper practitioners and anchor pay down (E-04 "never lowers an offer") |
| Country, region, time zone beyond legal eligibility (G3) | C17 parity; no location preference without the published method |
| Review-record agreement, approval or rework rates; challenge, appeal or pay-query history; support tickets | Quality enters only as stated requirements (qualification band, level); the rest would be a hidden score and a deterrent to using C4/C5/C10 rights |
| Previous declines, expiries and decline reasons | E-17 promise: "Declining doesn't affect your standing or future offers". For rotation (T6) a declined offer counts exactly like an accepted one |
| Standing status other than an active offer-scoped restriction (G5) | An open review without a restriction must not silently reduce offers (least restrictive, C4) |
| Referral source and referrer self-rating | Referrals never affect matching (E-44) |
| Work log speed, hours worked, earnings | C9 and C20 (no performance-by-time management) |
| Name, photo, age, gender, ethnicity, nationality or any protected characteristic | Not collected; never inferred |
| Years in practice or level beyond what a requirement states | Avoids seniority bias the lab did not ask for |
| AI-generated summaries | Never decide (C8, AP4) |

#### 4.5.6 Fairness constraints

| ID | Constraint | Parameter | Control |
|---|---|---|---|
| F1 | Work-share rotation: idle-first (T3) and longest-waiting (T6) inside each requirement band | `staffing.idle_priority_days` | Ordering |
| F2 | No hoarding: max open offers per practitioner; committed hours (placements + open offers) never exceed declared availability | `staffing.max_open_offers_per_practitioner` (3), `staffing.overcommit_factor_bps` (10000) | Gates G7, G12 |
| F3 | Idle floor: a published minimum share of each run's offers goes to practitioners waiting longest | `staffing.idle_floor_share_bps` (2500) | Selection step 2 |
| F4 | One place per offer: open offers + placements never exceed places, so an acceptance never loses a race ("after that the place goes to the next practitioner", E-15) | — | Invariant I-7 |
| F5 | Neutral declines (see §4.5.5) | — | Type allowlist |
| F6 | Private minimum is a gate, never a sort key | — | Type allowlist |
| F7 | Human sends offers at MVP; overriding the order needs a `MATCH-SKIP/*` reason | — | `SendOffers` guard |
| F8 | Labs specify requirements only, never individuals (C20); spec must rows must be public on the listing | — | `ConfirmPanelSpec` guard |
| F9 | Override monitoring: share of offers sent out of order, per delivery lead and per panel, shown on A-08 and A-01 | `staffing.override_rate_alert_bps` (2000) | Weekly job |
| F10 | Offer-parity monitoring: per panel and cohort (country group, level, admission month, referred or not, primary language), offer rate among eligible candidates; flag when a cohort's rate is below `staffing.parity_ratio_floor_bps` (8000, the four-fifths rule) of the panel rate and the cohort has ≥ `staffing.parity_min_n` eligible candidates | as named | `staffing.compute_offer_parity` → `staffing.offer_parity.flagged` → 25 records a T&S-free governance signal for `data_owner`; never an automatic correction |

#### 4.5.7 Reference implementation (domain, pure TypeScript)

```ts
// src/modules/staffing/domain/matching.ts  (no I/O; inputs are snapshots)
export type GateCode = 'G1'|'G2'|'G3'|'G4'|'G5'|'G6'|'G7'|'G8'|'G9'|'G10'|'G11'|'G12'|'G13';
export interface MatchReason { code: string; params: Record<string, string | number>; audience: 'practitioner'|'staff'|'both' }
export interface GateResult { gate: GateCode; passed: boolean; reasons: MatchReason[] }

export interface MatchInput {             // allow-listed facts only (§4.5.5)
  practitionerId: string;
  admittedPanelIds: string[];
  fields: FieldFact[]; verifiedCredentials: CredentialFact[]; languages: LanguageFact[];
  level: Level; qualificationBands: BandFact[];
  countryCode: string | null; workAuthorisationCountries: string[];
  availableWeeklySeconds: number | null; committedWeeklySeconds: number; availableFromOn: string | null;
  privateMinimum: Money & { unit: 'hour' } | null;
  offerRestricted: boolean; restrictionReviewRef: string | null;
  lookingForWorkPausedUntil: string | null;
  protectedCategories: string[]; protectedSteppedAwayUntil: string | null;
  declaredConflicts: ConflictFact[]; liveTaskFamilies: TaskFamilyFact[];
  trainedStandardIds: string[]; calibratedStandardIds: string[]; identityVerified: boolean;
  openOfferCount: number; hasOfferOrPlacementOnEngagement: boolean;
  lastOfferedAt: string | null; firstAdmittedAt: string; practiceSetting: string | null;
}

export function evaluateGates(e: EngagementSnapshot, s: SpecSnapshot, p: MatchInput, pol: Policy, ctx: RunContext): GateResult[] {
  return pol.gates.map((g) => GATES[g](e, s, p, pol.parameters, ctx));   // every gate, no short circuit
}

export function tierValues(e: EngagementSnapshot, s: SpecSnapshot, p: MatchInput, pol: Policy, ctx: RunContext): Tiers {
  const preferred = s.rows.filter((r) => r.strength === 'preferred');
  const met = preferred.filter((r) => holds(r, p, e)).length;
  const band = preferred.length === 0 ? 3 : met === preferred.length ? 3 : met * 3 >= preferred.length * 2 ? 2 : met > 0 ? 1 : 0;
  const since = p.lastOfferedAt ?? p.firstAdmittedAt;
  const daysWaiting = wholeDaysBetween(since, ctx.now);
  const steps = reusableSteps(e, p);
  return {
    t2Band: band, t2Met: met, t2Total: preferred.length,
    t3Idle: daysWaiting >= pol.parameters.idlePriorityDays && freeSeconds(p) > 0,
    t4StepsDone: steps.done, t4StepsTotal: steps.total,
    t5CapacityFit: freeSeconds(p) >= e.expectedWeeklySeconds,
    t6DaysWaiting: daysWaiting,
    t7Tiebreak: sha256Hex(`${ctx.runId}|${p.practitionerId}`),
  };
}

export const compareTiers = (a: Tiers, b: Tiers): number =>
  (b.t2Band - a.t2Band) || (Number(b.t3Idle) - Number(a.t3Idle)) || (b.t4StepsDone - a.t4StepsDone)
  || (Number(b.t5CapacityFit) - Number(a.t5CapacityFit)) || (b.t6DaysWaiting - a.t6DaysWaiting)
  || a.t7Tiebreak.localeCompare(b.t7Tiebreak);

export function selectForPlaces(sorted: Ranked[], k: number, targets: CompositionTarget[], mix: MixCounts, pol: Policy): Ranked[] {
  const out: Ranked[] = []; const pool = [...sorted];
  const idleQuota = Math.ceil((k * pol.parameters.idleFloorShareBps) / 10000);
  while (out.length < k && pool.length > 0) {
    let pick = pool[0];
    const deficit = mostUnderTarget(targets, mix, out);                      // category or null
    if (deficit && pick.practiceSetting !== deficit) {
      const alt = pool.find((c) => c.practiceSetting === deficit && c.t2Band === pick.t2Band);
      if (alt) pick = { ...alt, promoted: { kind: 'composition_target', category: deficit } };
    }
    const idleTaken = out.filter((c) => c.t3Idle).length;
    if (!pick.promoted && !pick.t3Idle && k - out.length <= idleQuota - idleTaken) {
      const alt = pool.find((c) => c.t3Idle && c.t2Band >= pick.t2Band - 1);
      if (alt) pick = { ...alt, promoted: { kind: 'idle_floor' } };
    }
    out.push(pick); pool.splice(pool.findIndex((c) => c.practitionerId === pick.practitionerId), 1);
    addToMix(mix, pick);
  }
  return [...out, ...pool];                                                  // rank_position = index + 1
}
```

#### 4.5.8 Explainability

| Audience and page | What is shown | Built from | Never shown |
|---|---|---|---|
| Practitioner, E-16 card line 4 | "Matches: Internal Medicine, board-certified, 10+ years. You have 3 of 4 steps done." or "Needs: an active UK licence (you have a US licence)". Ineligible cards (toggle off) show "Why can't I apply?" with every unmet gate | `evaluateGates` live against the listing for the signed-in practitioner | The words "fit" or "may not be the best fit" (banned); other practitioners' data |
| Practitioner, E-16 sort "Best match" | Order rule published in "How Best match works" (§4.5.9) | `ListBoardForPractitioner` | Weights (there are none) |
| Practitioner, E-17 "Why you got this offer" | Must rows met, the tier facts that placed them in the offered group ("You meet all 3 preferred requirements · You had waited 21 days since your last offer"), promotion reason if any, or "Offered by the delivery lead: start date confirmed with you" for a manual offer | `match_candidates.reasons` of the run that produced the offer | Rank number, other candidates |
| Practitioner, E-19 panel card and E-16 "Why no offer yet?" | For each open engagement in their fields: latest run outcome for them. Ineligible: the unmet reasons with links to fix them at source (E-07 credentials, E-11 qualifications, E-04 availability). Eligible, not offered: "Offers went to 6 practitioners for 6 places. Everyone offered meets all preferred requirements; you meet 1 of 3." or "You're next in line if a place frees up." | `GetMatchExplanation` over own `match_candidates` row plus run counts | Other practitioners' identities, counts below 5 per band |
| Practitioner, private facts | Below private minimum: "Hidden because it pays below your private minimum. Show it". Restriction: "New offers are paused while account review AR-… is open" | Gates G5, G8 | Shown to anyone else |
| Staff, A-08 candidate table | Per row: pseudonym, level, match reason text ("Board-certified cardiology; qualification band A; waiting 21 days; 2 of 4 steps done"), availability, private minimum met yes/no, already qualified tick, Protected opt-in, last offered; header shows gate failure counts ("3 not offered: rate below their private minimum") | `GetStaffing` | A numeric score; the private minimum amount; identity unless revealed with purpose (Ops §0.8) |
| Lab, L-07 | Funnel counts by must row, forming stages, ramp forecast, all `suppressSmallN(5)` | `GetPanelBuilder` | Any per-practitioner match fact (X10, C20) |
| Auditor / data owner | Replay of any run with identical output, policy version, input hash | `ReplayMatchRun` | — |

Matching outcomes are not consequential decisions (no access, money, level, record or terms change), so they are not DRs; a practitioner who believes a fact is wrong fixes it at the source page, and can ask a person (E-53), whose answer comes from the stored explanation. Excluding a person through a restriction remains a C4 decision in 18.

#### 4.5.9 Practitioner-side "Best match" (E-16 board)

The board orders **engagements for one practitioner**. Sort key, published beside the sort control:

1. Eligibility class: `0` eligible and every step done ("Join · all steps done") → `1` eligible, steps remaining → `2` one or more unmet requirements the practitioner can act on (qualification, credential) → `3` not open to them (country, Protected not opted in). Classes 2–3 are hidden while "Open to me" is on.
2. Preferred requirements met, descending.
3. Steps remaining, ascending.
4. Posted date, newest first.

Engagements below the private minimum are hidden by default with the footer count (E-16). The "pays less" label (C3) is computed against the practitioner's current engagement in the same field. Ledger figures on the board come from 20.

The public method text (content key `matching_policy.public_summary`, rendered with parameters from the published policy version, no hand-typed numbers) reads, in substance: "We offer places in this order: practitioners who meet all of the client's stated requirements first, then those who have waited longest for work, then those with the fewest new steps. We never use your private minimum, your country beyond legal eligibility, your review history, your past declines or anything about who you are."

#### 4.5.10 Reproducibility and audit

- `input_sha256` = SHA-256 over the canonical JSON of the engagement snapshot, spec version, policy version and the ordered `candidate_features` rows read (with their `refreshed_at`).
- `ReplayMatchRun(runId)` re-evaluates from stored snapshots (kept with the run) and must return identical `rank_position` values; test `staffing.match_run_replay_is_identical`.
- Every `SendOffers` records which candidates were skipped and why (F7, F9).

### 4.6 Sending offers (A-08)

```mermaid
sequenceDiagram
  participant DL as Delivery lead
  participant STF as 14 Staffing
  participant LAB as 13 Labs
  participant PAY as 17 Pay
  participant OB as Outbox
  participant COM as 22 Comms
  DL->>STF: GetStaffing engagementId
  STF-->>DL: requirement bar, ranked candidates with reasons, places open
  DL->>STF: SendOffers selected candidates, composer terms, skip reasons
  STF->>LAB: GetEngagementTerms
  STF->>PAY: GetRateCard and CalculateWindDown mode example
  rect rgb(235,235,235)
    STF->>STF: validate terms: sector label, monitoring equals listing, rate not below card, notice not below minimum
    STF->>STF: count places: placements plus open offers plus new must not exceed places
    STF->>STF: per offer: compute pays_less, insert offer and revision 1, reserve place
    STF->>STF: mark candidates offered or skipped with reason
    STF->>OB: staffing.offer.sent per offer
  end
  OB->>COM: S-26 offer email and E-15 Action needed
  alt places exceeded or terms invalid
    STF-->>DL: precondition error with checklist, nothing sent
  end
```

1. `SendOffers` is all-or-nothing per call; a precondition failure returns a checklist (Ops §0.7) and sends nothing.
2. Rate: the rate card amount for (brief type, field, level) from 17, or higher; a per-practitioner override is upward only and recorded (C17). Location differences only through the published method version.
3. Notice days: at least `C2.notice_days_min` for the expected length (D-39 recommendation: ≥ 7 days for engagements over 4 weeks); the composer can raise it.
4. `pays_less`: true when the offered rate (per hour equivalent, same unit) is below the locked rate of the practitioner's most recent placement in the same field that is live or ended within `staffing.pays_less_lookback_days`. The label "Pays less than your previous engagement ($80 vs $95)" is mandatory on E-17 and the email (C3).
5. Wind-down example on the offer: `pay.CalculateWindDown(mode = 'example')` for one placement, labelled "estimate"; `mode = 'notice'` is used only when a notice is issued (`35` R-103). The expected-hours basis is the default `higher_of` rule (offer hours vs trailing 4-week average, D-27); for per-unit placements the hourly equivalent is locked unit rate × 3600 ÷ midpoint of the card's estimate range, shown on the offer, the Pay sheet and the notice (`35` R-105).
6. Expiry: `sent_at + staffing.offer_expiry_days`; a reminder at `staffing.offer_expiry_warning_hours` before (neutral colour, no countdown, E-17).

### 4.7 Accepting, signing and starting a placement (E-17 → E-18 → E-20)

`OfferTerms` (zod, `terms_schema_version = 1`):

```ts
const OfferTerms = z.object({
  engagement: z.object({ id: typedId('eng'), title: z.string(), sectorLabel: z.string().min(1), clientName: z.string().nullable() }),
  rate: z.object({ amountMinor: z.string(), currency: CurrencyCode, unit: z.enum(['hour','brief','item','review','module']),
                   rateCardId: z.string().uuid(), rateMethodVersionId: z.string().uuid(), rateLock: z.literal(true) }),
  hours: z.object({ expectedWeeklySeconds: z.number().int().positive(), maxWeeklySeconds: z.number().int().positive() }),
  dates: z.object({ startOn: IsoDate, plannedEndOn: IsoDate.nullable(), timeZone: IanaZone }),
  ending: z.object({ noticeDays: z.number().int().min(0), windDownExampleMinor: z.string(), windDownRuleVersion: z.string() }),
  work: z.object({ briefTypes: z.array(z.string()).min(1), standardVersionId: z.string().uuid(), refereeReviewRateBps: z.number().int() }),
  monitoring: z.object({ policy: z.literal('output_only_work_log').or(z.literal('client_proctoring')), proctoringDisclosureRef: z.string().nullable() }),
  pay: z.object({ payoutSchedule: z.string(), paidActivities: z.array(z.string()), overrunCapBps: z.number().int() }),
  documents: z.array(z.object({ kind: z.string(), versionRef: z.string(), sha256: Sha256, summaryVersionRef: z.string(), pages: z.number().int() })).min(1),
  protected: z.object({ category: z.string() }).nullable(),
  contacts: z.object({ engagementLeadStaffId: z.string().uuid(), supportRoute: z.string() }),
});
```

```mermaid
sequenceDiagram
  participant P as Practitioner
  participant STF as 14 Staffing
  participant PRF as 11 Profile
  participant STD as 18 Standing kernel
  participant OB as Outbox
  P->>STF: AcceptOffer offerId, revisionNo
  alt revision is not current or offer expired
    STF-->>P: conflict, show newer terms with diff or closed state
  else ok
    rect rgb(235,235,235)
      STF->>STF: re-check gates G3, G5, G11, status accepted
      STF->>STF: record monitoring_policy_ack with the M-11 version shown
      STF->>OB: staffing.offer.accepted
    end
    OB->>PRF: start client-required checks if any
    P->>STF: SignEngagementDocuments per document, typed name
    rect rgb(235,235,235)
      STF->>STF: verify document sha256 equals the revision's document hash
      STF->>STD: RecordDecision SIGN-engagement_document
      STF->>STF: insert signature row and its typed-name text row
    end
    Note over STF: after the last practitioner signature
    rect rgb(235,235,235)
      STF->>STF: StartPlacement: copy locked terms, create onboarding steps with reuse
      STF->>STD: RecordDecision PLACEMENT-start with rate and terms hash
      STF->>OB: staffing.placement.started
    end
  end
```

- **Monitoring policy acknowledgement (`35` R-161).** `AcceptOffer` records the M-11 monitoring policy version the practitioner acknowledged (consent kind `monitoring_policy_ack` in 23's consent vocabulary) on the offer (`offers.monitoring_policy_ack_version_ref`); 14 is the recorder.
- **Typed names (`35` R-126).** The typed signature name lives in the erasable companion `staffing.document_signature_texts`, keyed by hash; `staffing.document_signatures` stays append-only and holds only the hash.

Failure paths:
- **Revised after sending:** `AcceptOffer` with a stale `revisionNo` returns `conflict`; E-17 shows the diff and requires re-reading.
- **Document changed:** if a document's hash differs from the accepted revision (a legal document was republished), signing fails with `STAFFING.DOCUMENT_CHANGED`; the delivery lead issues a revision (diff shown) and the signing deadline extends by `staffing.signing_outage_extension_hours`.
- **Signing service unavailable (ours):** deadline extends automatically; the outage is recorded (E-18).
- **Name mismatch:** typed name must equal the legal name in 11; otherwise the page links to the work-authorisation details (E-18).
- **Engagement closed between acceptance and last signature:** `StartPlacement` fails, the offer is `withdrawn` (`engagement_closed`), and the practitioner gets an E-40-style notice; if the offer's start date was within its notice window, wind-down applies (E-20 "cancelled before start").
- **Countersignature** (company) is a separate signature row written by the job `staffing.countersign_documents`; the placement does not wait for it.

### 4.8 Onboarding to ready (E-20)

```mermaid
sequenceDiagram
  participant WRK as 15 Work
  participant QUA as 16 Quality
  participant PAY as 17 Pay
  participant PRF as 11 Profile
  participant STF as 14 Staffing
  participant OB as Outbox
  Note over STF: placement onboarding, steps: documents done, verification reused or open, training, calibration, pay setup
  PRF->>STF: profile.identity_verification.passed
  STF->>STF: CompleteOnboardingStep verification
  WRK->>STF: work.training.completed for the Standard version
  STF->>STF: CompleteOnboardingStep standards_training, unlock calibration
  QUA->>STF: quality.calibration_round.completed result calibrated
  STF->>STF: CompleteOnboardingStep calibration
  rect rgb(235,235,235)
    STF->>STF: MarkPlacementReady if before_first_brief steps done and start_on reached
    STF->>OB: staffing.placement.ready
  end
  OB->>WRK: issue production briefs
  PAY->>STF: pay.payout_method.ready
  STF->>STF: CompleteOnboardingStep pay_setup, before_first_payout group
```

- Steps are created from the engagement configuration: `calibration` is `not_required` when the engagement has no reference set (E-20 open question, default required when one exists); `mfa` only for Restricted tier; `client_checks` only when the client requires them (v1, E-10).
- Pay setup is in the `before_first_payout` group with `due_at` = the first pay cycle's cutoff from 17; missing it never loses pay (C5): the E-20 copy "Your pay is held safely until then; nothing is lost" is rendered from 17's dates.
- A calibration below threshold keeps the step open and offers another paid round; no ending at this stage without the C4 route.
- Job `staffing.mark_ready_on_start_date` (daily) activates placements whose steps were done before `start_on`.
- Client postpones start (`labs.engagement_notice.issued` with `timeline_change`): `start_on` moves later only (never earlier without consent); training time is paid regardless (C1, 17).

### 4.9 Rate raises and hours reductions

```mermaid
flowchart LR
  A["labs.engagement.rate_raised"] --> B["RaisePlacementRate system for every live placement where new rate is higher"]
  C["Finance approves an individual raise"] --> D["RaisePlacementRate with second approver"]
  B --> E["placement_rate_changes row, DR PLACEMENT-rate_raise, staffing.placement.rate_raised"]
  D --> E
  F["Client scope cut or lead reduces hours"] --> G{"Lost hours above C2.hours_reduction_threshold_bps?"}
  G -->|no| H["Record hours change, engagement notice via 13, no wind-down"]
  G -->|yes| I["ReducePlacementHours creates an hours_reduction ending notice"]
  I --> J["pay.CalculateWindDown on lost hours, fail closed"]
  J --> K["Notice issued with DR ENG-END-hours_reduced, rate unchanged"]
  X["Any attempt to lower locked_rate_minor"] --> Y["Rejected: domain guard, trigger, no grant. LG-RATE-CHG stays 0"]
```

### 4.10 Ending notices (A-10 → E-40)

```mermaid
sequenceDiagram
  participant DL as Delivery lead
  participant FA as Finance approver
  participant STF as 14 Staffing
  participant PAY as 17 Pay
  participant STD as 18 Standing kernel
  participant PLT as 26 Platform clocks
  participant OB as Outbox
  DL->>STF: PrepareEndingNotices scope, reason ENG-END, end date
  loop each placement in scope
    STF->>PAY: CalculateWindDown placement, end_on, issue date
    PAY-->>STF: shortfall, expected hours basis, amount, calc hash, or error
  end
  STF-->>DL: calculator table, earliest date with full notice, preview of E-40 and S-26
  DL->>STF: IssueEndingNotices
  alt shortfall, quality reason or total above finance threshold
    FA->>STF: ApproveEndingNotices
  end
  STF->>STD: RecordDecision ENG-END approve_batch with second approver
  loop workflow step per notice, own transaction
    rect rgb(235,235,235)
      STF->>PAY: CalculateWindDown again at issue time
      alt calculation fails or amount missing with shortfall
        STF->>STF: notice blocked, nothing sent
      else ok
        opt reason ENG-END quality
          STF->>STD: OpenAccountReview with evidence, review route
        end
        STF->>STD: RecordDecision ENG-END code, practitioner snapshot
        STF->>PLT: StartClock SLA-NOTICE
        STF->>STF: notice issued, placement ending
        STF->>OB: staffing.placement.ending_notice_issued
      end
    end
  end
  OB->>PAY: AccrueWindDown at the notice amount
  OB->>STD: Standing history and status notice
```

1. **Default end date** = today + notice days in the placement's time zone (never earlier by default); choosing an earlier date shows wind-down growing live (A-10). "Choose 22 Oct and no wind-down pay is owed" is computed, not typed.
2. **Two-person rule** (Ops §0.5): early endings (any shortfall), quality-based endings, or a batch total ≥ `staffing.wind_down_finance_threshold_minor` need a second approver who is not the preparer and not in conflict exclusions.
3. **Fail closed** (X8, AP11): the per-notice step recomputes wind-down; any error blocks that notice (`blocked`), the batch becomes `partially_blocked`, and A-10 lists it with retry. A notice is never sent with a wrong or missing number.
4. **Quality endings** (`ENG-END/quality`) are individual only, need review-record evidence (E-26) and a `qa_lead` with the field qualification, and open an account review through 18's kernel in the same transaction so E-40 embeds the Evidence card and the review route (C4).
5. **Open account review** for a practitioner in scope: the A-10 row warns; the ending may wait, or proceed with only the disputed items held by 17 (A-10 edge).
6. **Planned end** (`kind = planned_end`, §4.11): shortfall 0, wind-down "Not applicable: this engagement reached its planned end date (stated in your offer)".
7. **Immediate stop** (legal hold, D-03): `end_on = issued_on`, full wind-down in lieu of notice.
8. 17 accrues **the amount stated on the notice** (the practitioner was promised it). The notice amount is a floor: a higher recomputation adds a top-up line and an alert; a lower one changes nothing (`35` R-102; resolves Q-3).
9. Acknowledgement is a receipt only; job `staffing.remind_unacknowledged_notices` sends one reminder after `C2.ending_ack_reminder_days` (E-40).
10. **Withdrawal or reduction (`35` R-060).** A notice can be withdrawn, or its amount reduced, only with the practitioner's agreement, recorded as a DR whose id travels as `practitioner_agreement_dr_id` on `staffing.placement.ending_notice_withdrawn` and `.ending_notice_amended`; otherwise the notice stands.

### 4.11 Planned ends, end of placement and client pauses

```mermaid
flowchart TB
  A["Daily: staffing.issue_planned_end_notices"] --> B{"planned_end_on minus notice_days is today or past, and no live notice?"}
  B -->|yes| C["System issues planned_end notice, DR with rule ID, wind-down 0"]
  B -->|no| D["Nothing"]
  E["Hourly: staffing.end_placements"] --> F{"end_on before today in placement time zone?"}
  F -->|yes| G["EndPlacement: placement ended, notice effective, SLA-NOTICE stopped"]
  G --> H["staffing.placement.ended to 10, 15, 16, 18, 19, 22"]
  I["labs.project.paused"] --> J["Flag placements, A-07 and A-10 banner with decide-by date"]
  J --> K{"labs.project.pause_deadline_reached before resume?"}
  K -->|yes| L["Ending review prompt in A-10: start wind-down, no automatic ending"]
  K -->|no| M["labs.project.resumed clears the flag"]
  W["labs.project.phase_changed to winding_down"] --> L
  N["quality.pilot.decided stop or labs.engagement.closed"] --> L
```

- An engagement closing (`labs.engagement.closed`) does not end placements by itself; it withdraws open offers and prompts A-10, because every ending needs notice or wind-down (C2).
- If the delivery lead extends an engagement, `AmendEndingNotice` (later date) or a planned-end change on the placement (`ExtendPlacement`, later only) applies.

### 4.12 Referrals (v1, E-44 → M-18)

```mermaid
sequenceDiagram
  participant R as Referrer
  participant STF as 14 Staffing
  participant I as Invitee
  participant OB as Outbox
  participant PAY as 17 Pay
  R->>STF: CreateReferralLink panel or engagement
  STF-->>R: link, monthly cap shown as a fact, bonus terms
  I->>STF: GetInvite code on M-18
  STF-->>I: referrer display, terms, bonus disclosure, or expired or closed state
  I->>OB: iam.user.created with ref attribution
  OB->>STF: AttributeReferral first touch within window
  Note over STF: status follows vetting, membership and placement events
  OB->>STF: quality.submission.accepted for the invitee
  rect rgb(235,235,235)
    STF->>STF: QualifyReferral when accepted count reaches the condition
    STF->>STF: RecordDecision REFERRAL-qualify
    STF->>OB: staffing.referral.qualified
  end
  OB->>PAY: AccrueReferralBonus
```

- Links exist only for targets with forecast work (C7); a closed target pauses the code.
- The invitee sees exactly what the referrer receives (D-56 recommendation) and that their own pay is unaffected.
- Referrals never influence vetting, matching (§4.5.5) or Standing. Self-referral signals (same verified contact point or identity) create a review item; only a human `DisqualifyReferral` with a reason denies a bonus.

## 5. Commands, queries, events

### 5.1 Commands

Every command validates with its zod schema, authorises in the domain layer (§6.1), writes with `writer_staffing`, and appends outbox events in the same transaction. "DR" means `standing.RecordDecision` is called in the transaction with the stated reason family; reason codes this module needs beyond Ops §0.6 are listed in open question Q-2.

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `CreatePanel` | supply_ops | fieldId, parentPanelId?, slug | Field in published taxonomy; one panel per field | Panel `waitlist_only`; audit | `STAFFING.PANEL_EXISTS` | natural key field_id | A-05 |
| `SetPanelIntake` | supply_ops (+ second approver with `intake:approve`) | panelId, intakeStatus, placesSet, waitlistOrderRule, reasoning, idleOverrideReason?, secondApproverId? | Forecast `current` to open; approver if above recommendation; idle reason if idle > 0 | New `intake_settings` version; panel status; promotions (§4.2); **DR `INTAKE/set`**; `staffing.panel.intake_changed` | `STAFFING.FORECAST_NOT_CURRENT`, `STAFFING.SECOND_APPROVER_REQUIRED`, `STAFFING.IDLE_OVERRIDE_REASON_REQUIRED`, `conflict` | idempotency_key | A-05 |
| `PublishExpectedWait` | supply_ops; system (daily) | panelId, publishedExpectedOn?, reasoning? | `published >= computed`; lengthening by staff needs a reason | `expected_wait_publications` row; panel cache; DR `INTAKE/publish_wait` when staff lengthen; `staffing.panel.expected_wait_published` | `STAFFING.PUBLISHED_WAIT_SHORTER_THAN_COMPUTED` | (panel, computed_on, published_on) | A-05, M-19, E-05, E-19, W-07 |
| `ComputeDemandForecasts` | system (`staffing.compute_demand_forecasts`) | runId | — | `demand_forecasts` rows; `forecast_status`; forced `waitlist_only` when none/stale (system **DR `INTAKE/forecast_lapsed`**); `staffing.panel.forecast_computed` | `dependency` (retry) | run id | A-05 |
| `AdmitToPanel` | system (from `vetting.application.decided` admit) | applicationId, vettingDecisionId, panelId, practitionerId, deciderId | Row lock; places > 0 else waitlist | Membership; straight admit: no DR of its own, `admitted` carries 12's `APP/admit` DR id; capacity race: **DR `PANEL/waitlist`** (capacity rule version, `related_dr_id` = 12's DR) (`35` R-098); events `admitted`/`waitlisted`, maybe `intake_changed` | — | (panel, practitioner, vetting_decision_id) | E-05, E-14 |
| `WaitlistForPanel` | system (from `vetting.application.decided` waitlist) | as above | — | Membership `waitlisted`; **DR `PANEL/waitlist`**; `staffing.panel_membership.waitlisted` | — | as above | E-05 |
| `PromoteFromWaitlist` | system | panelId, intakeSettingId | Places available; order rule | `admitted`; **DR `PANEL/admit_from_waitlist`** (system, rule version, causation = intake DR); `admitted` with `from_waitlist` | — | (membership, intake_setting) | E-05, E-19 |
| `LeavePanel` | practitioner (own) | panelId | Member | `inactive`; DR `PANEL/leave` (practitioner actor); `staffing.panel_membership.left` | `not_found` | membership | E-19 |
| `SubscribeToWaitlist` | anonymous | panelSlug or fieldFreeText, email, subFieldIds, countryCode, hoursBand?, consents, turnstileToken | Turnstile; rate limit `staffing.waitlist_subscribe_rate`; consent ticked | `pending_confirmation`; `staffing.waitlist.subscribed` | `validation`, `rate_limited`, `STAFFING.ALREADY_SUBSCRIBED` (soft) | (panel, email_hmac) | M-19, M-03, M-04, M-05, M-13 |
| `ConfirmWaitlistSubscription` | anonymous (token) | token | Valid, unexpired | `confirmed`; `staffing.waitlist.confirmed` | `STAFFING.TOKEN_INVALID` | token | M-19 |
| `UnsubscribeFromWaitlist` | anonymous (token) | token | — | `unsubscribed` | — | token | M-19 |
| `NotifyWaitlist` | system | triggerType, triggerRef, panelId, countryCodes | Trigger is an opening | `waitlist_notifications`; `staffing.waitlist.notified` per subscription | — | (subscription, trigger_ref) | — |
| `DraftPanelSpec` / `SavePanelSpecDraft` | lab_project_manager, lab_admin, lab_researcher | projectId, rows, compositionTargets, placesNeeded | Project phase allows; draft only | Draft version | `validation`, `conflict` | lock_version | L-07 |
| `ConfirmPanelSpec` | lab_project_manager, lab_admin | panelSpecId | §3.5 guards | `confirmed`; previous `superseded`; `staffing.panel_spec.confirmed` | `STAFFING.SPEC_MUST_NOT_ON_LISTING`, `STAFFING.SPEC_NEEDS_FIELD` | spec id | L-07 |
| `RequestPanelSpecChange` | lab_project_manager, lab_admin | panelSpecId, note | Confirmed exists | New draft copy; note to delivery lead (22) | — | idempotency_key | L-07 |
| `DraftMatchingPolicy` | data_owner | gates, tiers, parameters, publicSummaryKey | — | Draft | `validation` | lock_version | A-08 (method tab) |
| `PublishMatchingPolicy` | data_owner + supply_ops approver | policyVersionId, secondApproverId, reasoning | Two people; allow-listed factors only; public summary published | `published`; **DR `MATCH-POLICY/publish`**; `staffing.matching_policy.published` | `STAFFING.FORBIDDEN_FACTOR`, `STAFFING.SECOND_APPROVER_REQUIRED` | version id | A-08, E-16, M-06 |
| `RefreshCandidateFeatures` | system | practitionerId, causationEventId | — | Upsert projection row from source queries | `dependency` (retry, row marked stale) | (practitioner, event id) | — |
| `ComputeMatches` | system; delivery_lead | engagementId, trigger | Engagement `open`; no run running; features fresh | Run + candidates (§4.5); `staffing.match_run.completed` | `STAFFING.SPEC_MUST_NOT_ON_LISTING`, `STAFFING.FEATURES_STALE`, `dependency` | (engagement, trigger, minute) | A-08 |
| `ComposeOffer` | delivery_lead | engagementId, candidateIds or practitionerId + manualReasonCode, term overrides | Engagement `open` | Draft offers | `validation` | lock_version | A-08 |
| `SendOffers` | delivery_lead | offerIds, skipReasons[] | §4.6 guards; places; skip reasons for out-of-order | `sent`; place reserved; `pays_less`; candidates `offered`/`skipped`; `staffing.offer.sent` | `STAFFING.PLACES_EXCEEDED`, `STAFFING.SECTOR_LABEL_REQUIRED`, `STAFFING.RATE_BELOW_RATE_CARD`, `STAFFING.NOTICE_BELOW_MINIMUM`, `STAFFING.MONITORING_NOT_ON_LISTING`, `STAFFING.SKIP_REASON_REQUIRED`, `STAFFING.BELOW_MINIMUM_REASON_REQUIRED` | idempotency_key | A-08 |
| `ReviseOffer` | delivery_lead | offerId, termChanges, reasoning | `sent`; no worsening of rate, notice or wind-down | New revision; `staffing.offer.revised` | `STAFFING.REVISION_WORSENS_TERMS`, `conflict` | (offer, revision_no) | A-08, E-17 |
| `WithdrawOffer` | delivery_lead; system (engagement closed) | offerId, reasonCode | §3.9 | `withdrawn`; place released; `staffing.offer.withdrawn` | `precondition` | offer id | A-08, E-17 |
| `AcceptOffer` | practitioner (own) | offerId, revisionNo, monitoringPolicyVersionRef | §3.9 | `accepted`; `monitoring_policy_ack_version_ref` recorded (`35` R-161); `staffing.offer.accepted` | `conflict` (stale revision), `STAFFING.OFFER_CLOSED`, `STAFFING.NO_LONGER_ELIGIBLE` | offer id | E-17 |
| `DeclineOffer` | practitioner (own) | offerId, reasonCodes? | `sent` | `declined`; place released; `staffing.offer.declined` | `STAFFING.OFFER_CLOSED` | offer id | E-17 |
| `ExpireOffer` | system | offerId | `expires_at` passed | `expired`; `staffing.offer.expired` | — | offer id | E-17, E-15 |
| `SignEngagementDocuments` | practitioner (own) | offerId, [{documentKind, documentSha256, typedName, profileConfirmation?}] | Offer `accepted`; hashes equal the accepted revision; name matches legal name | Signature rows; **DR `SIGN/engagement_document`** each; triggers `StartPlacement` after the last | `STAFFING.DOCUMENT_CHANGED`, `STAFFING.NAME_MISMATCH`, `STAFFING.OFFER_CLOSED` | (offer, document_kind, sha256) | E-18 |
| `CountersignDocument` | system | signatureId | Practitioner signature exists | Company signature row | — | (offer, kind) | E-18 |
| `StartPlacement` | system | offerId | Signatures complete; engagement open | Placement `onboarding`; steps; **DR `PLACEMENT/start`** (rate lock); `staffing.placement.started` | `STAFFING.ENGAGEMENT_CLOSED` | offer id (unique placement) | E-18, E-20, A-08 |
| `CompleteOnboardingStep` | system | placementId, kind, subjectRef, sourceEventId | Subject matches | Step `done`; maybe `MarkPlacementReady` | — | (placement, kind, event id) | E-20 |
| `MarkPlacementReady` | system | placementId | §3.10 | `active`; `staffing.placement.ready` | — | placement id | E-20, E-23 |
| `RaisePlacementRate` | system (engagement raise); finance_approver + delivery_lead (individual) | placementId, newRateMinor, effectiveOn, sourceDrId? | `new > old`; individual raise is two-person | Rate change row; **DR `PLACEMENT/rate_raise`**; `staffing.placement.rate_raised` | `STAFFING.RATE_DECREASE_FORBIDDEN` | (placement, new rate, effective_on) | A-08, E-23, E-25 |
| `ReducePlacementHours` | delivery_lead + finance_approver | placementId, newExpectedWeeklySeconds, effectiveOn, reasonCode, reasoning | Notice or wind-down on lost hours (D-03) | Hours-reduction notice (via §4.10 path); rate-change row (`hours_reduction`); **DR `ENG-END/hours_reduced`** | `STAFFING.WIND_DOWN_UNAVAILABLE` | idempotency_key | A-08, A-10, E-40 |
| `ExtendPlacement` | delivery_lead | placementId, newPlannedEndOn | Later only | `planned_end_on`; DR `PLACEMENT/extend`; `staffing.placement.extended`; amends a live planned-end notice | `STAFFING.END_DATE_EARLIER` | idempotency_key | A-07, E-23 |
| `RequestPlacementEnd` | practitioner (own); delivery_lead recording a practitioner's request | placementId, endOn | — | Notice `practitioner_request`, no wind-down; DR `ENG-END/practitioner_request` | — | idempotency_key | E-23 |
| `PrepareEndingNotices` | delivery_lead | projectId, scope, criterion, placementIds?, reasonCode, reasoning, endOn, contactStaffId, templateVersionId | Placements live; reason valid | Batch `draft`; notices `pending` with calculator values | `STAFFING.WIND_DOWN_UNAVAILABLE` (row-level, shown), `validation` | idempotency_key | A-10 |
| `IssueEndingNotices` | delivery_lead | batchId | Preview checklist passed; quality ⇒ evidence and `qa_lead` | `approved` (DR `ENG-END/approve_batch`) or `pending_approval`; starts workflow | `STAFFING.PREVIEW_CHECKLIST_FAILED`, `STAFFING.EVIDENCE_REQUIRED` | batch id | A-10 |
| `ApproveEndingNotices` / `RejectEndingNotices` | finance_approver; qa_lead (quality) | batchId, reasoning | Approver ≠ preparer; not excluded | `approved` + **DR** `ENG-END/approve_batch` with second approver / back to `draft` | `STAFFING.SECOND_APPROVER_CONFLICT` | batch id | A-10 |
| `IssueEndingNotice` (workflow step) | system | endingNoticeId | §3.13 | Notice `issued`; placement `ending`; **DR `ENG-END/<code>`**; `SLA-NOTICE` started; quality ⇒ `OpenAccountReview`; `staffing.placement.ending_notice_issued` | `STAFFING.WIND_DOWN_UNAVAILABLE` (→ `blocked`) | notice id | E-40 |
| `RetryBlockedNotices` | delivery_lead | batchId | Blocked notices exist | Re-run step | as above | batch id | A-10 |
| `CancelEndingNotices` | delivery_lead | batchId | `draft`/`pending_approval` | `cancelled` | — | batch id | A-10 |
| `AmendEndingNotice` | delivery_lead | endingNoticeId, newEndOn, reasoning, practitionerAgreementDrId? | Later date, amount not lower (check constraints); any change that reduces the notice goes only through `WithdrawEndingNotice` with the practitioner's agreement (`35` R-060); `practitionerAgreementDrId` is carried on the event when given | Amendment; **DR `ENG-END/amend`**; `staffing.placement.ending_notice_amended` | `STAFFING.AMENDMENT_WORSENS_TERMS` | (notice, amendment_no) | A-10, E-40 |
| `AcknowledgeEndingNotice` | practitioner (own) | endingNoticeId | `issued` | `acknowledged_at` | — | notice id | E-40 |
| `WithdrawEndingNotice` | delivery_lead with practitioner agreement | endingNoticeId, practitionerAgreementDrId | Agreement recorded as a DR (`35` R-060) | `withdrawn`; placement `active`; clock stopped; **DR `ENG-END/withdraw`**; `staffing.placement.ending_notice_withdrawn` | `STAFFING.PRACTITIONER_AGREEMENT_REQUIRED` | notice id | A-10, E-40 |
| `EndPlacement` | system | placementId | `end_on` passed | `ended`; notice `effective`; clock stopped; `staffing.placement.ended` | — | placement id | E-40 |
| `IssuePlannedEndNotices` | system | date | §4.11 | Planned-end notices with system **DR `ENG-END/engagement_complete`** | — | (placement, planned_end_on) | E-40, A-06 |
| `CreateReferralLink` (v1) | practitioner (eligible) | panelId or engagementId, referrerDisplay, note? | C7 target check; eligibility (D-56) | Code `active`; `staffing.referral_link.created` | `STAFFING.REFERRAL_TARGET_HAS_NO_WORK`, `STAFFING.REFERRER_NOT_ELIGIBLE` | (referrer, target) | E-44 |
| `RevokeReferralLink` (v1) | practitioner (own); supply_ops | codeId | — | `revoked` | — | code id | E-44 |
| `SendReferralInvite` (v1) | practitioner (own) | codeId, inviteeEmail, message | Monthly cap; no contact import | Referral `invited`; 22 sends | `rate_limited` | (code, email_hmac) | E-44 |
| `AttributeReferral` (v1) | system | userId, code | Window; first touch; not self | `signed_up`; `staffing.referral.attributed` | — | invitee | M-18 |
| `QualifyReferral` (v1) | system | referralId | Condition met | `qualified`; **DR `REFERRAL/qualify`**; `staffing.referral.qualified` | — | referral id | E-44 |
| `DisqualifyReferral` (v1) | supply_ops | referralId, reasonCode, reasoning | Human | `not_eligible`; **DR `REFERRAL/disqualify`**; `staffing.referral.not_eligible` | — | referral id | E-44 |

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `GetPractitionerHome` | practitioner | Composite: Action needed (offers, signatures, onboarding, notices) + active engagements with Terms chips from `placements`, offers, applications (12 `ListApplications`), panel outlook, Standing (18 `GetStandingStatus`), this week (17 `GetPayOverview`), review snapshot (16), level (19) | Own rows only; each section fails independently with as-of | E-15 |
| `ListBoardForPractitioner` | practitioner | Open listings (13 `ListEngagementListings`) with `MatchExplanation` per card, eligibility class, `pays_less`, hidden-below-minimum count | Own facts only; private reasons only to self | E-16 |
| `GetMatchExplanation` | practitioner (own); support_agent, practitioner_advocate (scoped, masked) | For an engagement: latest run outcome for the practitioner, unmet reasons with fix links, band-level summary of who was offered (counts ≥ 5 only) | Never other practitioners' data | E-16, E-19 |
| `GetOffer` | practitioner (own); delivery_lead | Offer, current revision terms, diff vs previous, wind-down example, documents with summaries, "why you got this offer", expiry | Own; staff scoped to client | E-17 |
| `GetSigningDocuments` | practitioner (own) | Documents with HTML text, plain summaries, hashes, signature status, countersignature status | Own | E-18 |
| `GetPanelOutlook` | practitioner; anonymous (public subset) | Per panel: status, 6-week forecast strip (actual solid, forecast hatched), confidence note, Ledger figures (20 `GetLedgerFigure` LG-OFFERED, LG-HRS-MED, LG-PAY-MED), engagements open, adjacent panels with the stated gap, own membership status and expected date | Public figures pass n ≥ 30; own status only to self | E-19, W-07, E-05, E-15 |
| `GetPanelStatus` | anonymous | Intake status, published expected wait (labelled forecast), open engagements count, reason sentence | Public | M-03, M-04, M-19, M-18 |
| `GetOnboarding` | practitioner (own); delivery_lead | Steps with status, paid labels and estimates, deadlines, Terms chips, "3 of 6 steps · about 55 min left · 55 min of it paid" | Own; staff scoped | E-20 |
| `GetPlacementTerms` | 15, 17, 16 (in-process); practitioner (own); used by 17 to price at the higher of snapshot and locked rate (`35` R-046) | Locked rate, unit, currency, rate method version, expected hours, notice days, start, planned end, status | Module callers: system; practitioner own | E-23, W-01 (via 15), E-29 (via 17) |
| `ListActivePlacements` (renamed from `ListLivePlacements`, `35` R-070) | 10, 15, 17, 25 (in-process); delivery_lead | Placements by engagement or practitioner with status (`onboarding`, `active`, `ending`) | System / staff scoped | A-07, E-51 (via 10) |
| `GetPlacementSummary` | 19 (in-process) | Role, field, engagement, start and end dates, end kind, ending reason category, for Record finalisation | System only; pseudonymous | E-38 (via 19) |
| `CountDirectoryViews` (v1) | 19 (in-process) | Count of lab directory views of a practitioner's card per period (no viewer identities) | System only | E-38 (via 19) |
| `ListReferralLinks` | 16 (conflict checks), 19 (decider exclusions) | Referrer and invitee pairs (`referrer_practitioner_id`, `invitee_practitioner_id`, status) | System only | — |
| `ExportPractitionerData` | 10 (exporter registry) | Read-only `34` §9.4 parts for one practitioner: memberships, waitlist links, offers and revisions, signatures (texts included), placements, rate changes, onboarding steps, ending notices and amendments, referrals (`35` R-125) | `app_system`; actor-scoped to the requesting practitioner | E-49 (via 10) |
| `GetEndingNotice` | practitioner (own); delivery_lead; support_agent (masked) | Notice with key facts, timeline, wind-down formula inputs, reason category and text, amendments, Record preview line read through 19's `record.GetRecord` (14 does not subscribe to `record.entry.finalised`, `35` R-065), next-work cards (via `ListBoardForPractitioner`) | Own; staff scoped | E-40 |
| `GetCapacityPlanner` | supply_ops; delivery_lead (read); comms_editor (published waits) | Field table (active, admitted never offered, forecast 4/12 weeks, hours per active, utilisation, intake, published wait), field detail (forecast series by source, capacity line, gap), recommendation, idle list (pseudonyms), copy preview | Staff with `panels:read`; idle list masked | A-05 |
| `GetPanelCapacity` | 12 (sync) | intake_status, places_remaining, as_of | System | — |
| `GetStaffing` | delivery_lead, supply_ops | Requirement bar, places needed vs filled, latest run candidates with reasons and factor words, gate failure counts, composer defaults, accepted roster with lock DRs | Staff scoped to client (A-29); pseudonyms | A-08 |
| `ReplayMatchRun` | data_owner; external_auditor | Re-evaluated run and diff (must be empty) | Staff | A-08 (method tab) |
| `GetWindDownPlan` | delivery_lead, finance_approver, qa_lead | Calculator rows (start, notice days, proposed end, given, shortfall, expected hours basis, rate, wind-down, outstanding accepted pay and holds from 17 `GetPayOwed`, final pay date), summary rail, earliest full-notice date, preview | Staff scoped | A-10 |
| `GetPanelBuilder` | lab_project_manager, lab_admin, lab_researcher | Spec (draft or confirmed), funnel counts per must row, pool figures, ramp forecast, credential mix, forming stages (invited → qualification → calibration → ready → active) with median days, practitioner terms box | Tenant; `suppressSmallN(5)`; no individuals | L-07, L-04 |
| `GetEngagementStaffingCounts` | lab users; 13 (listing status) | Places, open offers, onboarding, active, notice given, churn by category | Tenant; counts suppressed below 5 for churn reasons | L-04, M-04, M-05 |
| `GetDirectory` (v1) | lab users with `network:read` | Pseudonymous cards (11 `GetPseudonymousProfile`, 19 `GetRecordSummary`) and aggregate strip; at MVP lab directory cards are aggregates only via 11's `CountVerifiedPool` (`35` R-165) | Named-panel contract only (D-78); `suppressSmallN(5)`; no country by default | L-08, L-09 |
| `GetReferrals` (v1) | practitioner (own) | Open targets with bonus terms and Terms chips, link and cap, status tiles, table with bonus status (17 lines by source `referral`) | Own; invitee names as given by the referrer | E-44 |
| `GetInvite` (v1) | anonymous | Referrer display, target status and terms, bonus disclosure, state (valid, expired, closed, invalid) | Public; never the invitee's data | M-18 |
| `GetWaitlistContact` | 22 (system) | Email for a subscription ID at send time | `app_system` only | — |

### 5.3 Events published

All payloads carry IDs and facts only (`pii: pseudonymous`); money per `00` §7.1. `subject_practitioner_id` is set on every practitioner event.

**Consumers column (`35` R-032, R-033, R-035).** Informational, regenerated from the consumers' §5.4 tables (a consumer's handler list is normative). 20 never subscribes and appears as "(20) reporting view `rv_…`" (§2.2 Reporting views, catalogue `34` §6.3); 25 for A-01 and 26 for indexing are struck; 17 is struck from `staffing.placement.started`, `.ended` and `.rate_raised` (`35` R-046); 13 is struck from every ending-notice event (it bills wind-down from `pay.pay_line.accepted`, `35` R-094). Notices previously listed for 22 without a catalogue type (membership left, waitlist opening email, offer withdrawn, placement extended, referral status) now have types in 22's catalogue and the column names each (`22` §2.2, integration round 2; §11 Q-25 resolved).

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `staffing.panel.intake_changed` | 1 | Intake status or places change | panel_id, field_id, intake_status, places_remaining, reason (`set`, `places_filled`, `forecast_lapsed`), intake_setting_id | 12 (admit → waitlist at capacity); own (`staffing.notify_waitlist`, referral codes) |
| `staffing.panel.forecast_computed` | 1 | Forecast run per panel | panel_id, run_id, forecast_status, places_recommended, computed_expected_on | — (own A-05 refresh, no subscription; analytics); audit/analytics only, no subscriber |
| `staffing.panel.expected_wait_published` | 1 | Published wait changes | panel_id, published_expected_on, computed_expected_on | (20) reporting view `staffing.rv_expected_waits`; audit/analytics only, no subscriber (22 struck: S-26.8 fires on `staffing.panel_membership.expected_wait_slipped`, `35` R-054) |
| `staffing.panel_membership.admitted` | 1 | Member admitted | membership_id, panel_id, practitioner_id, from_waitlist, decision_record_id (12's `APP/admit` DR on a straight admit; 14's `PANEL/admit_from_waitlist` DR on promotion, `35` R-098) | 22 (S-25.5, `35` R-036), 19 (qualification entry context), 12 (application closed as admitted); (20) reporting view `staffing.rv_panel_memberships`; own matching |
| `staffing.panel_membership.waitlisted` | 1 | Member waitlisted | membership_id, panel_id, expected_admission_on | 22 (S-25.7, `35` R-036); (20) reporting view `staffing.rv_panel_memberships` |
| `staffing.panel_membership.expected_wait_slipped` | 1 | Expected date later by more than the threshold or now unknown | membership_id, old_on, new_on | 22 (D-41 notification; 22 applies no threshold of its own, `35` R-054) |
| `staffing.panel_membership.left` | 1 | Member leaves | membership_id, panel_id | (20) reporting view `staffing.rv_panel_memberships`; 22 (`staffing.panel_left`, v1) |
| `staffing.waitlist.subscribed` | 1 | M-19 submit | subscription_id, panel_id | 22 (double opt-in) |
| `staffing.waitlist.confirmed` | 1 | Opt-in confirmed | subscription_id, panel_id, country_code | — (analytics only) |
| `staffing.waitlist.notified` | 1 | Opening notification due | subscription_id, trigger_type, trigger_ref, scheduled_for | 22 (`staffing.waitlist_opening`, the M-19 email; integration round 2) |
| `staffing.waitlist.demand_signal` | 1 | Free-text field | subscription_id, field_free_text_sha256 | — (analytics only) |
| `staffing.panel_spec.confirmed` | 1 | Spec confirmed | panel_spec_id, project_id, version_no, places_needed | 13 (phase `panel_forming`), own matching |
| `staffing.matching_policy.published` | 1 | Policy published | policy_version_id, version_no, decision_record_id | — (audit; 23 and 20 struck) |
| `staffing.match_run.completed` | 1 | Run completed | match_run_id, engagement_id, eligible_n, places_open | Audit/analytics only; A-08 refresh |
| `staffing.offer.sent` | 1 | Offer sent | offer_id, engagement_id, practitioner_id, revision_no, expires_at, pays_less | 22 (S-26 offer, E-15 Action needed), 11; (20) reporting view `staffing.rv_offers` |
| `staffing.offer.revised` | 1 | New revision | offer_id, revision_no, changed_fields | 22 (re-read notice) |
| `staffing.offer.accepted` | 1 | Accepted | offer_id, engagement_id, practitioner_id, revision_no | 11 (client-required checks, E-10), 22 (resolve offer item); (20) reporting view `staffing.rv_offers` |
| `staffing.offer.declined` | 1 | Declined | offer_id, reason_codes | 22 (resolve offer item); (20) reporting view `staffing.rv_offers` |
| `staffing.offer.expired` | 1 | Expired | offer_id, phase (`unanswered`, `unsigned`) | 22 |
| `staffing.offer.withdrawn` | 1 | Withdrawn | offer_id, reason_code | (20) reporting view `staffing.rv_offers`; 22 (`staffing.offer_withdrawn`; resolves `staffing.offer`) |
| `staffing.placement.started` | 1 | Placement created, rate locked | placement_id, engagement_id, practitioner_id, locked_rate {amount_minor, currency}, rate_unit, notice_days, start_on, decision_record_id | 15 (training and calibration access), 16 (calibration need), 19 (Record entry); (20) reporting view `staffing.rv_placements`. 17 struck (`35` R-046); 23 does not consume it (23 §5.4) |
| `staffing.placement.ready` | 1 | Ready for production briefs | placement_id, ready_at | 15 (production pools require `ready_at`, `35` R-040), 22 (S-26.3) |
| `staffing.placement.rate_raised` | 1 | Rate up | placement_id, old_rate {amount_minor, currency}, new_rate {amount_minor, currency}, effective_on, decision_record_id | 15 (rate snapshot on new briefs), 22; (20) reporting view `staffing.rv_rate_changes`. 17 struck: it prices each time line at the higher of the session snapshot and the placement's locked rate at `closed_at` (`35` R-046) |
| `staffing.placement.extended` | 1 | Planned end later | placement_id, old_planned_end_on, new_planned_end_on | 19; 22 (`staffing.placement_extended`) |
| `staffing.placement.ending_notice_issued` | 1 | Notice issued | ending_notice_id, placement_id, kind, reason_code, notice_on (the date the notice was issued in the placement's time zone, `issued_on`), end_on, notice_days_required, notice_days_given, shortfall_days, wind_down {amount_minor, currency}, wind_down_calc_sha256, decision_record_id | 17 (accrue wind-down), 18 (history, status `notice`), 22 (S-26 + E-40), 15 (`work_eligibility.ends_on`, `35` R-047); (20) reporting view `staffing.rv_placement_endings`. 13 struck (`35` R-094) |
| `staffing.placement.ending_notice_amended` | 1 | Amended | ending_notice_id, placement_id, notice_on (the issue date of the notice being amended, unchanged by an amendment), old_end_on, new_end_on, old_wind_down {amount_minor, currency}, new_wind_down {amount_minor, currency}, practitioner_agreement_dr_id (null unless the practitioner agreed, `35` R-060) | 17 (top-up line), 18, 22. 13 struck (`35` R-094) |
| `staffing.placement.ending_notice_withdrawn` | 1 | Withdrawn with agreement | ending_notice_id, placement_id, decision_record_id, practitioner_agreement_dr_id (`35` R-060) | 17, 22 (`staffing.ending_notice_withdrawn`, `35` R-045). 13 struck (`35` R-094) |
| `staffing.placement.ended` | 1 | End date passed | placement_id, ended_on, end_kind, ending_notice_id | 10, 15, 16, 18, 19 (Record entry final), 22; (20) reporting views `staffing.rv_placements`, `rv_placement_endings`. 17 struck (closure covers final pay, `35` R-046); 13 struck |
| `staffing.offer_parity.flagged` | 1 | F10 threshold crossed | panel_id, cohort_dimension, cohort_key, eligible_n, offered_n, panel_rate_bps, cohort_rate_bps, period | 25 (`RecordSignal`, `35` R-048) |
| `staffing.referral_link.created` (v1) | 1 | Link created | referral_code_id, target | Audit/analytics only |
| `staffing.referral.attributed` (v1) | 1 | Invitee signed up via link | referral_id, referral_code_id | 22 (`staffing.referral_update`, v1) |
| `staffing.referral.qualified` (v1) | 1 | Bonus condition met | referral_id, referrer_practitioner_id, bonus_terms_version_ref, decision_record_id | 17 (`AccrueReferralBonus`); 22 (`staffing.referral_update`, v1) |
| `staffing.referral.not_eligible` (v1) | 1 | Human disqualification | referral_id, reason_code, decision_record_id | 22 (`staffing.referral_update`, v1) |

### 5.4 Events consumed

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `vetting.application.decided` | 12 | `onApplicationDecided` | `admit` → `AdmitToPanel` (no second DR on a straight admit; `PANEL/waitlist` with `related_dr_id` only on a capacity race, `35` R-098); `waitlist` → `WaitlistForPanel`; `decline` → none | Retry; dead-letter alert (admission must not be lost) |
| `vetting.qualification_result.issued` | 12 | `refreshFeatures` | Qualification bands per field: the payload carries no `field_id` (`35` R-001), so the handler re-reads `vetting.GetQualificationResult(qualification_result_id)` for `field_id`, `panel_id`, `outcome` and `band_code` as the system actor; a superseding result (`supersedes_result_id`) replaces the earlier band (integration round 2) | Mark row stale, retry |
| `vetting.jurisdiction.eligibility_changed` | 12 | `onEligibilityChanged` | Re-run matches for open engagements; cancel waitlist notifications for newly ineligible countries | Retry |
| `labs.engagement.opened` | 13 | `onEngagementOpened` | `ComputeMatches`; `NotifyWaitlist` for the field and eligible countries; referral targets active | Retry |
| `labs.engagement.closed` | 13 | `onEngagementClosed` | Withdraw `sent` offers and unsigned `accepted` offers (`engagement_closed`); lapse candidates; pause referral codes; prompt A-10 for live placements (no automatic ending) | Retry |
| `labs.engagement.rate_raised` | 13 | `onEngagementRateRaised` | `RaisePlacementRate` (system) for every active placement on the engagement below the new rate (upward only, C3); revise `sent` offers upward (`35` R-052) | Retry; alert if any placement fails (C3 parity) |
| `labs.engagement_notice.issued` | 13 | `onEngagementNotice` | `timeline_change`: move `start_on` later on onboarding placements; E-20 banner | Retry |
| `labs.project.paused` / `labs.project.resumed` | 13 | `onProjectPaused` | Pause flag and decide-by date on A-07/A-10; reminder job (§4.11) | Retry |
| `labs.project.phase_changed` | 13 | `onPhaseChanged` | `to_phase = winding_down` → wind-down plan on A-10 (`35` R-052) | Retry |
| `labs.project.pause_deadline_reached` | 13 | `onPauseDeadlineReached` | Ending review prompt on A-10 with the decide-by date; never an automatic ending (C2, D-03; `35` R-052) | Retry; dead-letter alert to the delivery lead |
| `labs.sow.signed` | 13 | `onSowSigned` | Trigger `ComputeDemandForecasts` for affected fields | Retry; nightly run covers misses |
| `profile.practitioner.created`, `profile.profile.updated`, `profile.credential.verified`, `profile.credential.expired`, `profile.credential.needs_attention`, `profile.work_authorisation.declared`, `profile.identity_verification.passed` | 11 | `refreshFeatures`; identity → `CompleteOnboardingStep(verification)` | Projection; onboarding | Mark stale, retry; nightly rebuild |
| `profile.background_check.required`, `.started`, `.completed`, `.declined`, `.expired` (v1) | 11 | `onBackgroundCheckChanged` (integration round 2; E-10 depends on it) | For the placement on the payload's `engagement_id`: `.required` → `client_checks` step `not_started` with `subject_ref` = the check (created at `StartPlacement` as `not_required` when the engagement needs no check, or `reused` under D-20); `.started` → `in_progress`; `.completed` with status `clear` → `CompleteOnboardingStep(client_checks)`; `needs_review` keeps the step `in_progress` (E-20 shows "with a person"; any adverse action goes through 18, C4); `.declined` keeps the step open, E-20 says other engagements are unaffected and A-08 shows the delivery lead an ending-review prompt (never an automatic ending, C2); `.expired` → `refreshFeatures` (a reusable check no longer counts for new offers) | Retry; idempotent per (placement, event id); dead-letter alert to supply ops |
| `profile.availability.changed` | 11 | `refreshFeatures` | Capacity; re-run matches if a live run includes the practitioner | Retry |
| `profile.looking_for_work.paused` / `resumed` | 11 | `refreshFeatures` | Gate G6 | Retry |
| `work.training.completed` | 15 | `onTrainingCompleted` | `CompleteOnboardingStep(standards_training)`; features (`trained_standard_ids`) | Retry |
| `quality.calibration_round.completed` | 16 | `onCalibrationCompleted` | `calibrated` → `CompleteOnboardingStep(calibration)`; features | Retry |
| `quality.referee.qualified` | 16 | `refreshFeatures` | Requirement kind `level`/Referee | Retry |
| `quality.submission.accepted` | 16 | `onSubmissionAccepted` (v1) | Referral qualification counter | Retry |
| `quality.pilot.decided` | 16 | `onPilotDecided` | `stop` → A-10 prompt; `go` → forming status | Retry |
| `pay.payout_method.ready` | 17 | `onPayoutMethodReady` | `CompleteOnboardingStep(pay_setup)` | Retry |
| `standing.restriction.imposed` / `lifted` | 18 | `refreshFeatures` | Gate G5 (`offer_restricted`, review ref); does not touch live placements (18/15 handle scope) | Retry; matching runs fail closed on stale rows |
| `standing.appeal.decided` | 18 | `onAppealDecided` | Remedy "restore access" → features refresh; an overturned quality ending → A-10 alert to offer reinstatement | Retry |
| `record.level.changed` | 19 | `refreshFeatures` | Level | Retry |
| `ops.protected.opted_in` / `stepped_away` / `settings_changed` | 25 | `refreshFeatures` | Gate G9; matching for Protected engagements uses the current settings (`35` R-067) | Retry |
| `iam.user.created` | 10 | `onUserCreated` (v1) | `AttributeReferral`; link waitlist subscriptions by verified email | Retry |
| `iam.mfa_factor.enrolled` | 10 | `onMfaEnrolled` | `CompleteOnboardingStep(mfa)` | Retry |
| `iam.account_deletion.scheduled` | 10 | `onAccountDeletionScheduled` | Set `candidate_features.is_deletion_pending = true`; excluded from matching (no offers during cooling-off, `35` R-059) | Retry |
| `iam.account_deletion.cancelled` | 10 | `onAccountDeletionCancelled` | Clear `candidate_features.is_deletion_pending` (`35` R-059) | Retry |
| `iam.account_deletion.completed` | 10 | `onAccountDeleted` | Delete features row; erase waitlist emails and referral emails/notes; memberships `inactive`; placements kept pseudonymously | Retry; deletion receipt |
| `comms.message.bounced` / `complained` | 22 | `onBounce` | Waitlist subscription `suppressed` | Retry |

## 6. Permissions and RLS policies

Permissions introduced by this module (`00` §5.5 format) and their default role mapping:

| Permission | Granted to |
|---|---|
| `panels:read` | supply_ops, delivery_lead, comms_editor, data_owner, support_agent, practitioner_advocate |
| `panels:configure` | supply_ops |
| `intake:approve` | supply_ops (lead grant), delivery_lead (lead grant) |
| `waitlist:read_masked` | supply_ops |
| `matching:read` | delivery_lead, supply_ops, data_owner, external_auditor |
| `matching:configure` | data_owner |
| `matching:approve` | supply_ops (lead grant) |
| `offers:read` / `offers:write` | delivery_lead, supply_ops (read and write); support_agent, practitioner_advocate (read, masked) |
| `placements:read` | delivery_lead, supply_ops, finance_preparer, finance_approver, qa_lead, support_agent (masked), practitioner_advocate (masked) |
| `placement_rates:approve` | finance_approver |
| `endings:write` | delivery_lead |
| `endings:approve` | finance_approver; qa_lead for `ENG-END/quality` (field-qualified) |
| `referrals:decide` | supply_ops |
| Lab: `panel_specs:read` | lab_admin, lab_project_manager, lab_researcher, lab_guest (project-scoped) |
| Lab: `panel_specs:write` | lab_admin, lab_project_manager |
| Lab: `staffing:read` (counts) | lab_admin, lab_project_manager, lab_researcher, lab_finance |
| Lab: `network:read` (v1) | lab_admin, lab_project_manager, lab_researcher, only with a named-panel contract (D-78) |

### 6.1 Role × action matrix

Columns: **Prac** practitioner · **LAdm** lab_admin · **LPM** lab_project_manager · **LRes** lab_researcher · **SOps** supply_ops · **DL** delivery_lead · **FinA** finance_approver · **QA** qa_lead · **DO** data_owner · **Sup** support_agent / practitioner_advocate · **Anon** anonymous · **Sys** system.

| Action | Prac | LAdm | LPM | LRes | SOps | DL | FinA | QA | DO | Sup | Anon | Sys |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `CreatePanel` | — | — | — | — | ✓ | — | — | — | — | — | — | — |
| `SetPanelIntake` | — | — | — | — | ✓ (2p above recommendation) | — | — | — | — | — | — | — |
| `PublishExpectedWait` | — | — | — | — | ✓ (lengthen only) | — | — | — | — | — | — | ✓ |
| `ComputeDemandForecasts` | — | — | — | — | — | — | — | — | — | — | — | ✓ |
| `AdmitToPanel`, `WaitlistForPanel`, `PromoteFromWaitlist` | — | — | — | — | — | — | — | — | — | — | — | ✓ |
| `LeavePanel` | own | — | — | — | — | — | — | — | — | — | — | ✓ (account closed) |
| `SubscribeToWaitlist`, `Confirm…`, `Unsubscribe…` | — | — | — | — | — | — | — | — | — | — | ✓ | — |
| `NotifyWaitlist` | — | — | — | — | — | — | — | — | — | — | — | ✓ |
| `DraftPanelSpec`, `SavePanelSpecDraft` | — | ✓ | ✓ | ✓ | — | ✓ (on lab's behalf, audited) | — | — | — | — | — | — |
| `ConfirmPanelSpec`, `RequestPanelSpecChange` | — | ✓ | ✓ | — | — | — | — | — | — | — | — | — |
| `DraftMatchingPolicy` | — | — | — | — | — | — | — | — | ✓ | — | — | — |
| `PublishMatchingPolicy` | — | — | — | — | 2p approver | — | — | — | ✓ 2p | — | — | — |
| `ComputeMatches` | — | — | — | — | ✓ | ✓ scoped | — | — | — | — | — | ✓ |
| `ComposeOffer`, `SendOffers`, `ReviseOffer`, `WithdrawOffer` | — | — | — | — | scoped | scoped | — | — | — | — | — | ✓ (withdraw on close) |
| `AcceptOffer`, `DeclineOffer`, `SignEngagementDocuments` | own | — | — | — | — | — | — | — | — | — | — | — |
| `ExpireOffer`, `CountersignDocument`, `StartPlacement`, `CompleteOnboardingStep`, `MarkPlacementReady` | — | — | — | — | — | — | — | — | — | — | — | ✓ |
| `RaisePlacementRate` (individual) | — | — | — | — | — | proposes | 2p approves | — | — | — | — | ✓ (engagement raise) |
| `ReducePlacementHours` | — | — | — | — | — | ✓ 2p | 2p approves | — | — | — | — | — |
| `ExtendPlacement` | — | — | — | — | — | scoped | — | — | — | — | — | — |
| `RequestPlacementEnd` | own | — | — | — | — | records on behalf | — | — | — | — | — | — |
| `PrepareEndingNotices`, `IssueEndingNotices`, `RetryBlockedNotices`, `CancelEndingNotices`, `AmendEndingNotice` | — | — | — | — | — | scoped | — | — | — | — | — | — |
| `ApproveEndingNotices` / `RejectEndingNotices` | — | — | — | — | — | — | 2p | 2p (quality, field-qualified) | — | — | — | — |
| `IssueEndingNotice` (step), `EndPlacement`, `IssuePlannedEndNotices` | — | — | — | — | — | — | — | — | — | — | — | ✓ |
| `WithdrawEndingNotice` | agrees | — | — | — | — | scoped | — | — | — | — | — | — |
| `AcknowledgeEndingNotice` | own | — | — | — | — | — | — | — | — | — | — | — |
| `CreateReferralLink`, `SendReferralInvite`, `RevokeReferralLink` (v1) | own | — | — | — | revoke | — | — | — | — | — | — | — |
| `AttributeReferral`, `QualifyReferral` (v1) | — | — | — | — | — | — | — | — | — | — | — | ✓ |
| `DisqualifyReferral` (v1) | — | — | — | — | ✓ | — | — | — | — | — | — | — |
| `GetPractitionerHome`, `ListBoardForPractitioner`, `GetOffer`, `GetSigningDocuments`, `GetOnboarding`, `GetEndingNotice`, `GetReferrals` | own | — | — | — | scoped | scoped | — | — | — | masked | — | — |
| `GetMatchExplanation` | own | — | — | — | scoped | scoped | — | — | ✓ | masked | — | — |
| `GetPanelOutlook`, `GetPanelStatus`, `GetInvite` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (public subset) | ✓ |
| `GetCapacityPlanner` | — | — | — | — | ✓ | read | — | — | ✓ | — | — | — |
| `GetStaffing` | — | — | — | — | scoped | scoped | — | — | read | — | — | — |
| `ReplayMatchRun` | — | — | — | — | — | — | — | — | ✓ | — | — | — |
| `GetWindDownPlan` | — | — | — | — | — | scoped | scoped | scoped | — | — | — | — |
| `GetPanelBuilder`, `GetEngagementStaffingCounts` | — | own tenant | own tenant | own tenant | scoped | scoped | — | — | — | — | — | ✓ |
| `GetDirectory` (v1) | — | contract | contract | contract | — | — | — | — | — | — | — | — |
| `GetPanelCapacity`, `GetPlacementTerms`, `ListActivePlacements`, `GetPlacementSummary`, `CountDirectoryViews`, `ListReferralLinks`, `ExportPractitionerData`, `GetWaitlistContact` | own (`GetPlacementTerms`) | — | — | — | scoped | scoped | — | — | — | — | — | ✓ |

"Scoped" means the staff grant's client scope covers the row's `lab_org_id` (A-29). No lab role can call any command that takes a practitioner ID (C20).

### 6.2 RLS policies

Every table: `enable` and `force row level security`. Writer policies (`for insert to writer_staffing with check (true)`, and `for update to writer_staffing using (true)` on mutable tables) and a system read policy (`for select to app_system using (true)`) exist on every table and are not repeated below. Append-only tables (`intake_settings`, `demand_forecasts`, `expected_wait_publications`, `waitlist_notifications`, `offer_revisions`, `document_signatures`, `placement_rate_changes`, `ending_notice_amendments`) have no update or delete policy for any role and the `platform.forbid_mutation()` trigger.

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| `panels` | `panels__select__public` | select | anon, authenticated | `is_listed` (public columns exposed through the access view `staffing.public_panels_v` only, created `with (security_invoker = true, security_barrier = true)`; renamed from `v_public_panels` per `35` R-007) |
| `panels` | `panels__select__staff` | select | authenticated | `(select app.staff_can('panels:read'))` |
| `panel_memberships` | `panel_memberships__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| `panel_memberships` | `panel_memberships__select__staff` | select | authenticated | `(select app.staff_can('panels:read'))` |
| `panel_memberships` | `panel_memberships__update__owner_leave` | — | — | None: `LeavePanel` runs as writer after domain authorisation |
| `intake_settings`, `demand_forecasts`, `expected_wait_publications` | `<table>__select__staff` | select | authenticated | `(select app.staff_can('panels:read'))` |
| `waitlist_subscriptions` | `waitlist_subscriptions__select__staff` | select | authenticated | `(select app.staff_can('waitlist:read_masked'))`; the `email` column is revoked from `authenticated` (column grant) and read only by `app_system` |
| `waitlist_notifications` | `waitlist_notifications__select__staff` | select | authenticated | `(select app.staff_can('waitlist:read_masked'))` |
| `panel_specs`, `panel_spec_requirements`, `panel_spec_composition_targets` | `<table>__select__tenant` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'panel_specs:read'))` |
| same | `<table>__select__staff` | select | authenticated | `(select app.staff_can('matching:read', lab_org_id))` |
| same | `<table>__update__tenant_draft` | — | — | None: drafts are saved through `SavePanelSpecDraft` as writer (lab self-service through a command keeps the immutability trigger the single source of truth) |
| `matching_policy_versions` | `matching_policy_versions__select__public` | select | anon, authenticated | `status in ('published','superseded')` |
| `matching_policy_versions` | `matching_policy_versions__select__staff` | select | authenticated | `(select app.staff_can('matching:read'))` |
| `candidate_features` | `candidate_features__select__system` | select | app_system | `true` (no `authenticated` policy: staff and practitioners see derived, masked facts through queries) |
| `match_runs` | `match_runs__select__staff` | select | authenticated | `(select app.staff_can('matching:read', lab_org_id))` |
| `match_candidates` | `match_candidates__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` (columns limited by the `v_own_match_explanations` view: reasons with `audience in ('practitioner','both')`, `t2_*`, `t3_*`, `t4_*`, status) |
| `match_candidates` | `match_candidates__select__staff` | select | authenticated | `(select app.staff_can('matching:read', lab_org_id))` |
| `offers`, `offer_revisions` | `<table>__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` (revisions via join on `offer_id` in a `security definer` view keyed by owner) |
| `offers`, `offer_revisions` | `<table>__select__staff` | select | authenticated | `(select app.staff_can('offers:read', lab_org_id))` |
| `document_signatures` | `document_signatures__select__owner` | select | authenticated | `signer_user_id = (select app.uid())` or the offer belongs to the practitioner |
| `document_signatures` | `document_signatures__select__staff` | select | authenticated | `(select app.staff_can('offers:read', lab_org_id))`; `typed_name` masked unless revealed (Ops §0.8) |
| `placements`, `placement_rate_changes`, `placement_onboarding_steps` | `<table>__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` (steps and changes through the parent placement) |
| same | `<table>__select__staff` | select | authenticated | `(select app.staff_can('placements:read', lab_org_id))` |
| `placements` | `placements__select__tenant` | — | — | None: labs read `GetEngagementStaffingCounts` (aggregate, suppressed) only (X10) |
| `ending_notice_batches` | `ending_notice_batches__select__staff` | select | authenticated | `(select app.staff_can('placements:read', lab_org_id))` |
| `ending_notices`, `ending_notice_amendments` | `<table>__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| same | `<table>__select__staff` | select | authenticated | `(select app.staff_can('placements:read', lab_org_id))` |
| `referral_codes` | `referral_codes__select__owner` | select | authenticated | `referrer_practitioner_id = (select app.practitioner_id())` |
| `referral_codes` | `referral_codes__select__public_code` | — | — | None: `GetInvite` runs a `security definer` lookup by code, rate-limited, returning display fields only |
| `referrals` | `referrals__select__referrer` | select | authenticated | `exists (select 1 from staffing.referral_codes c where c.id = referral_code_id and c.referrer_practitioner_id = (select app.practitioner_id()))`; `invitee_email` column not granted |
| `referrals` | `referrals__select__staff` | select | authenticated | `(select app.staff_can('referrals:decide'))` |

Rate-lock enforcement in SQL (sketch):

```sql
create function staffing.placements__rate_never_decreases() returns trigger
language plpgsql as $$
begin
  if new.locked_rate_minor < old.locked_rate_minor then
    raise exception using errcode = 'P0001', message = 'STAFFING.RATE_DECREASE_FORBIDDEN';
  end if;
  if new.currency <> old.currency or new.rate_unit <> old.rate_unit or new.notice_days < old.notice_days then
    raise exception using errcode = 'P0001', message = 'STAFFING.LOCKED_TERMS_IMMUTABLE';
  end if;
  return new;
end $$;

create trigger placements__rate_never_decreases
  before update on staffing.placements
  for each row execute function staffing.placements__rate_never_decreases();

revoke update (locked_rate_minor) on staffing.placements from writer_staffing;
grant execute on function staffing.raise_placement_rate(uuid, bigint, date, uuid) to writer_staffing;  -- security definer, inserts placement_rate_changes in the same statement
```

## 7. Background jobs and schedules

Every schedule below is a `platform.schedules` row declared in 14's `jobs.ts`; 26's single Cron Trigger dispatches due jobs to `/api/jobs/:job` (ADR-0020, superseding ADR-0003; `35` R-140). Staging runs `environment_scope = 'all'` schedules so event flows are exercised; money-moving and external-effect jobs are `environment_scope = 'production'` (14 has none of its own: its messages go out through 22); preview Workers run none. Long multi-step jobs are Cloudflare Workflows named by the PascalCase of the starting job (`staffing.issue_ending_notices` → `IssueEndingNoticesWorkflow`; `WindDownWorkflow` is retired, `35` R-134). All times UTC. Every job is idempotent and safely re-runnable (`01` K1).

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `staffing.refresh_candidate_features` | Events in §5.4 | (consumer, event_id) | Re-queries owning modules for one practitioner and upserts the projection | Retry with backoff; row marked stale in `source_versions`; dead-letter alert |
| `staffing.rebuild_candidate_features` | `15 2 * * *` | date | Full rebuild for all admitted or waitlisted practitioners; diff count logged | Partial failure keeps previous rows; alert if > 1% stale |
| `staffing.compute_demand_forecasts` | `10 3 * * *`, and `labs.sow.signed` | (date, panel) | Forecast rows, recommendation, `forecast_status`, forced `waitlist_only` when none or stale | Alert to supply ops; panel stays at last forecast until stale |
| `staffing.publish_expected_waits` | `40 3 * * *` | (date, panel) | Computed waits, `PublishExpectedWait` (system, never shorter), per-member expected dates, slip events | Alert; published values unchanged on failure |
| `staffing.close_forecast_weeks` | `5 0 * * 1` | ISO week | Writes `actual_worked_seconds` for the closed week (15 query) | Retry next day |
| `staffing.compute_matches` | Events (`labs.engagement.opened`, `staffing.panel_spec.confirmed`, place freed); `30 4 * * *` for every open engagement | (engagement, trigger, minute) | Match run (§4.5) | Run `failed`, previous run kept; alert to delivery lead |
| `staffing.expire_offers` | `*/15 * * * *` | offer id | `ExpireOffer` past `expires_at` (with outage extension) | Retry; nothing expires early |
| `staffing.remind_offer_expiry` | `0 * * * *` | (offer, window) | Event for 22 at `staffing.offer_expiry_warning_hours` before expiry | Skip if missed (expiry still accurate on page) |
| `staffing.countersign_documents` | Event (signature recorded) | signature id | Company countersignature row | Retry; E-18 shows "waiting for countersignature" |
| `staffing.mark_ready_on_start_date` | `5 * * * *` | (placement, date) | Activates ready placements whose `start_on` arrived in their time zone | Retry hourly |
| `staffing.issue_planned_end_notices` | `20 * * * *` | (placement, planned_end_on) | Planned-end notices at `planned_end_on − notice_days` in the placement time zone | Alert to delivery lead; A-06 "End date without notice" flag |
| `staffing.issue_ending_notices` | `IssueEndingNoticesWorkflow` on batch `approved` (`35` R-134) | (batch, notice) | One step per notice in its own transaction (§4.10) | Blocked notices listed; batch `partially_blocked`; alert |
| `staffing.end_placements` | `25 * * * *` | (placement, end_on) | `EndPlacement` after `end_on` in the placement time zone | Retry; A-07 alert if a placement is past end and still `ending` |
| `staffing.remind_unacknowledged_notices` | `0 9 * * *` | notice id | One reminder after `C2.ending_ack_reminder_days` | Skip on failure (acknowledgement never gates pay) |
| `staffing.check_client_pauses` | Retired: replaced by the handler for `labs.project.pause_deadline_reached` (§5.4), so the decide-by rule lives only in 13 (`35` R-052) | — | — | — |
| `staffing.notify_waitlist` | `staffing.panel.intake_changed` (to open), `labs.engagement.opened`; drain `50 7 * * *` | (subscription, trigger_ref) | Schedules and emits `staffing.waitlist.notified` within the daily budget | Retry; budget overflow rolls to next day |
| `staffing.purge_unconfirmed_waitlist` | `35 1 * * *` (as `app_retention`) | date | Hard-deletes unconfirmed subscriptions past TTL and expired confirmed ones; deletion receipts | Alert on failure (retention ≤ 7 days late, `01` §3.3) |
| `staffing.expire_referral_attributions` (v1) | `45 1 * * *` | referral id | `expired`; erases invitee email | Retry |
| `staffing.compute_offer_parity` | `20 4 * * 1` | (ISO week, panel) | F10 cohort rates; `staffing.offer_parity.flagged` | Alert to data_owner on failure |
| `staffing.compute_override_rates` | `25 4 * * 1` | ISO week | F9 out-of-order offer share per delivery lead and panel | Alert |
| `staffing.reorder_waitlist` | `staffing.panel.intake_changed`; `45 3 * * *` | (panel, date) | Recomputes `waitlist_position` per order rule | Retry |

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| 11 Profile | in (queries, events) | `profile.GetProfile`, `GetReusableSteps`, `CountVerifiedPool`, `GetPseudonymousProfile`, `GetTaxonomy` | Features, pool counts, pseudonyms | Stale rows fail match runs closed; board shows "unavailable since" | — |
| 12 Vetting | in/out | `vetting.CheckEligibility`; events; we serve `GetPanelCapacity` | Decisions, eligibility | Admission events retried; never lost (dead-letter alert) | — |
| 13 Labs | in | `labs.GetEngagementTerms`, `ListEngagementListings`, `ListDemandSchedule` (`35` R-070), `GetProject` | Terms, listings, demand | Offers cannot be composed without terms (fail closed) | — |
| 15 Work | in | `work.GetWeeklyHoursByField` (`35` R-070), events | Actual hours, training completion | Forecast falls back to declared × default α, flagged in method note | — |
| 16 Quality | in | events | Calibration, Referee qualification | Onboarding step stays open | — |
| 17 Pay | in (sync) | `pay.CalculateWindDown` (`mode = 'example'` and `'notice'`, `35` R-103), `GetRateCard`, `GetReferenceFxRate` (new), `GetPayOwed`, `GetPayOverview` | Wind-down, rates, FX | **Fail closed**: no notice without a computed amount (X8); no offer without a rate card | — |
| 18 Standing | out (kernel), in (events) | `RecordDecision`, `OpenAccountReview`, `GetStandingStatus` | DRs, reviews, restrictions | Kernel failure aborts the transaction | — |
| 22 Communications (Resend) | out (events) | `Notify` via event consumers | Offer, revision, expiry, admission, waitlist, ending-notice, slip, referral messages | Per-day budget: C2 notices take priority over waitlist mail; waitlist drains over days | Resend Free 100/day, 3,000/month: **Resend Pro ($20/month) before the first engagement with more than 60 practitioners or the first waitlist larger than 80 confirmed subscribers per field** (`02` row 9, R5) |
| 26 Platform | out | `StartClock`/`StopClock` (`SLA-NOTICE`), `RecordAudit`, outbox, config parameters | Clocks, audit | Kernel; aborts on failure | — |
| 25 Ops | in/out | `GetProtectedSettings`, `GetCommitmentParameter`; event `offer_parity.flagged` | Opt-ins, C-parameters | Missing parameter ⇒ command fails with `precondition` | — |
| 20 Open Ledger | out (reporting views) | `staffing.rv_offers`, `rv_panel_memberships`, `rv_placements`, `rv_placement_endings`, `rv_rate_changes`, `rv_expected_waits` (§2.2; `35` R-008 replaced `rv_offers_weekly`, `rv_wait_published_vs_realised`, `rv_ending_notice_compliance`, `rv_time_to_first_engagement`, `rv_sector_disclosure`) | LG-OFFERED, LG-WAIT, LG-NOTICE, LG-TTFE, LG-RATE-CHG (LG-SECTOR moves to 13's `labs.rv_engagements`) | Views are read-only; schema changes versioned | — |
| Cloudflare Turnstile | in | `BotCheck.verify(token)` | M-19, M-18 form tokens | Fail closed with "try again" (no silent accept) | Free, unlimited (`02` row 14) |
| Cloudflare Workers Rate Limiting + Postgres counters | in | `RateLimiter` | Subscribe, invite lookups, referral sends | Postgres exact counter is authoritative | Included in Workers Paid (`02` row 13) |
| Cloudflare Cron Triggers, Queues, Workflows | in | job runner port (ADR-0020) | Schedules in §7 as `platform.schedules` rows, `IssueEndingNoticesWorkflow` | Missed slot re-runs idempotently; Workflow resumes | One platform Cron Trigger for all modules (`35` R-140); this module adds ~20 schedule rows, not crons; 1 M queue ops, 500k Workflow steps/month (`02` row 12) |
| Supabase Postgres | — | — | All tables | — | Free 500 MB; `candidate_features` and `match_candidates` are the largest tables here: estimate ≈ 2 KB per candidate row; prune runs older than 2 years (summaries kept) |

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| E-15 | Home (dashboard) | MVP | Primary (composite) | `GetPractitionerHome`, `GetPanelOutlook` | — (links to E-17, E-20, E-40) |
| E-16 | Briefs board (signed-in) | MVP | Primary | `ListBoardForPractitioner`, `GetMatchExplanation`, `GetPanelOutlook` | — (Apply goes to 12 `StartApplication`) |
| E-17 | Engagement offer | MVP | Primary | `GetOffer` | `AcceptOffer`, `DeclineOffer` |
| E-18 | Sign documents | MVP | Primary | `GetSigningDocuments` | `SignEngagementDocuments` |
| E-19 | Panel outlook | v1 | Primary | `GetPanelOutlook`, `GetMatchExplanation` | `LeavePanel` |
| E-20 | Engagement onboarding wizard | MVP | Primary | `GetOnboarding` | — (steps complete through other modules' events) |
| E-40 | Engagement ending notice | MVP | Primary | `GetEndingNotice`, `ListBoardForPractitioner` (next work) | `AcknowledgeEndingNotice`, `WithdrawEndingNotice` (agreement) |
| E-44 | Referrals | v1 | Primary | `GetReferrals` | `CreateReferralLink`, `SendReferralInvite`, `RevokeReferralLink` |
| M-18 | Referral invite landing | v1 | Primary | `GetInvite`, `GetPanelStatus` | — (attribution on sign-up) |
| M-19 | Panel waitlist / notify me | MVP | Primary | `GetPanelStatus` | `SubscribeToWaitlist`, `ConfirmWaitlistSubscription`, `UnsubscribeFromWaitlist` |
| L-07 | Expert sourcing: panel builder | MVP | Primary | `GetPanelBuilder` | `DraftPanelSpec`, `SavePanelSpecDraft`, `ConfirmPanelSpec`, `RequestPanelSpecChange` |
| L-08 | Practitioner directory (anonymised) | v1 | Primary (aggregates MVP inside L-07) | `GetDirectory` | — (shortlist v1, Q-6) |
| L-09 | Practitioner profile (client view) | v1 | Primary (shell; credentials from 11, record from 19) | `GetDirectory` | — |
| A-05 | Panel capacity planner | MVP | Primary | `GetCapacityPlanner` | `SetPanelIntake`, `PublishExpectedWait`, `CreatePanel` |
| A-08 | Staffing and offers | MVP | Primary | `GetStaffing`, `ReplayMatchRun` | `ComputeMatches`, `ComposeOffer`, `SendOffers`, `ReviseOffer`, `WithdrawOffer`, `RaisePlacementRate`, `ReducePlacementHours`, `PublishMatchingPolicy` (method tab) |
| A-10 | Engagement wind-down planner | MVP | Primary | `GetWindDownPlan` | `PrepareEndingNotices`, `IssueEndingNotices`, `ApproveEndingNotices`, `RejectEndingNotices`, `RetryBlockedNotices`, `CancelEndingNotices`, `AmendEndingNotice` |
| E-05 | Application status (waiting room) | MVP | Contributes (panel outlook, "in line for the next opening, expected …") | `GetPanelOutlook` | — |
| E-23 | Engagement overview | MVP | Contributes (facts header, terms, ending banner) | `GetPlacementTerms`, `GetEndingNotice` | `RequestPlacementEnd` |
| W-07 | No briefs available state | MVP | Contributes (outlook card, terms during the gap) | `GetPanelOutlook`, `GetPlacementTerms` | — |
| L-04 | Project overview | MVP | Contributes (panel status card) | `GetEngagementStaffingCounts`, `GetPanelBuilder` (forming status) | — |
| M-03 | Field landing | MVP | Contributes (panel status card, LG-WAIT) | `GetPanelStatus` | — |
| M-04 | Open briefs board (public) | MVP | Contributes (panel teaser, empty-state expected date, places) | `GetPanelStatus`, `GetEngagementStaffingCounts` | — |

## 10. Invariants and edge cases

### 10.1 Invariants

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| I-1 (X1) | A placement's locked rate never decreases; currency, unit and notice days never worsen | Domain guard; trigger; column grant only to `raise_placement_rate()` | `staffing.placement_rate_never_decreases` |
| I-2 (X8) | No ending notice is issued without a computed wind-down amount when notice is short | `IssueEndingNotice` sync call, check `shortfall_days = 0 or wind_down_minor > 0` | `staffing.ending_notice_fails_closed_without_wind_down` |
| I-3 (X9) | Admissions never exceed open places; no forecast ⇒ `waitlist_only` | Row lock in `AdmitToPanel`; `places_remaining >= 0` check; forecast job | `staffing.admit_beyond_intake_becomes_waitlist`, `staffing.no_forecast_forces_waitlist_only` |
| I-4 | Published expected wait is never earlier than the computed wait | Check constraints on `panels` and `expected_wait_publications` | `staffing.published_wait_never_shorter` |
| I-5 (X10) | Lab-facing read models expose no direct identifiers, no per-person time and no per-practitioner match facts; counts below 5 suppressed | Read-model contract tests; no tenant RLS on `placements`, `match_candidates` | `staffing.lab_read_models_pseudonymous` |
| I-6 | No lab command targets an individual practitioner (C20) | Command schemas; lint test over lab-actor commands | `staffing.lab_commands_never_target_individuals` |
| I-7 | Open offers + live placements ≤ places for every engagement | `SendOffers` count under `select … for update` on the engagement's offer set; reservation flag | `staffing.offers_never_exceed_places` |
| I-8 | An offer revision never lowers rate, notice days or wind-down example; acceptance binds to the current revision | `ReviseOffer` guard; `accepted_revision_no` check | `staffing.offer_revision_never_lowers_terms` |
| I-9 | Every sent offer has a sector label, the listing's monitoring policy, a rate ≥ the rate card and notice ≥ the minimum | `SendOffers` validation | `staffing.offer_requires_sector_label`, `staffing.offer_monitoring_matches_listing`, `staffing.offer_rate_not_below_rate_card` |
| I-10 | A "pays less" offer always carries the label and its comparison | `SendOffers`; revision columns not null when `pays_less` | `staffing.offer_pays_less_label_mandatory` |
| I-11 | Ending-notice amendments only extend the end date and never lower the promised amount | Check constraints on amendments | `staffing.ending_amendment_never_worsens_terms` |
| I-12 | One live ending notice per placement; one placement per offer; one open offer per practitioner per engagement | Partial unique indexes | `staffing.uniqueness_constraints` |
| I-13 | Matching uses only allow-listed factors; private minimum and country are never sort keys | `MatchInput` type; CI allowlist test; policy publish validation | `staffing.matching_uses_only_allowlisted_factors` |
| I-14 | A match run is reproducible from its stored inputs | `ReplayMatchRun` | `staffing.match_run_replay_is_identical` |
| I-15 | Spec must-haves are a subset of the published listing requirements | `ConfirmPanelSpec`, `ComputeMatches` | `staffing.spec_must_rows_on_listing` |
| I-16 | Quality-based endings open an account review with evidence in the same transaction | `IssueEndingNotice` | `staffing.quality_ending_opens_account_review` |
| I-17 | Signatures bind the exact document hash and the accepted terms hash | `SignEngagementDocuments` | `staffing.signature_binds_document_hash` |
| I-18 | Referral links exist only for targets with forecast work; referrals never alter matching or vetting | `CreateReferralLink`; type allowlist | `staffing.referral_only_into_panels_with_work` |
| I-19 | Staff cannot make a member inactive or remove them from a panel; only the practitioner, account closure, or an 18 restriction (C4) changes access | No such command; DR action list | `staffing.no_staff_panel_removal` |
| I-20 | Every N value is read from `ops.commitment_parameters` or `platform.config_parameters` at the effective time | `getParameter`; lint rule against numeric literals in `domain/` policy code | `staffing.no_literal_parameters` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| Two admits race for the last place | Second becomes `waitlisted` at position 1; practitioner hears only the final outcome | C7, §4.1, Q-1 |
| Panel has no forecast (new field) | Intake `waitlist_only`; M-19 "No forecast yet"; A-05 recommendation 0 | A-05 states, D-41 |
| Pipeline-only demand | Places capped by `C7.pipeline_only_places_fraction` | A-05 |
| Opening intake while practitioners are idle | Allowed only with `idle_override_reason`, shown on the DR | A-05 §3 |
| Waitlisted applicant's expected date slips by > 7 days | Automatic notification with the new date or "no date yet" | D-41, A-05 open question |
| Waitlist subscriber in a country that becomes ineligible | Not notified for openings there; status card explains eligibility (M-13) | M-19, D-15 |
| Burst of 500 waitlist notifications on Resend Free | Spread over days within `staffing.max_waitlist_emails_per_day`; ending notices keep priority | `02` R5 |
| Practitioner's private minimum in another currency | Converted with tolerance; ambiguous counts as below (hidden by default, never offered without override reason) | E-04, E-16 |
| Practitioner set no minimum | Gate G8 passes | E-04 |
| Ops offers below a practitioner's minimum | Requires override reason; E-17 shows "This rate is below the minimum you set" | E-17 |
| Practitioner has an open account review but no restriction | Still matched and offered (least restrictive); only an offer-scoped restriction pauses offers | E-15, C4 |
| Offer-scoped restriction lifted | Features refresh; next run includes them | 18 events |
| Lab wants a must-have that is not on the listing | `STAFFING.SPEC_MUST_NOT_ON_LISTING`: add it to the engagement terms (13) or make it preferred | §3.5 |
| Lab wants named individuals | v1 only, Restricted tier, practitioner consent, preferred factor not exclusion | L-07 edge, D-78 |
| Lab asks to exclude people who worked for a rival lab | Offer only the default "no concurrent work for another frontier lab on the same task family" (G13), invisible at individual level | L-07 open question, Q-19 |
| Offer revised while practitioner is reading | Accept fails with `conflict`; diff shown; must re-read | E-17 |
| Legal document republished after offer sent | Signing fails with `DOCUMENT_CHANGED`; revision issued; deadline extended | E-18 |
| Signing service outage (ours) | Deadline extends automatically | E-18 |
| Engagement closes before signatures complete | Offer `withdrawn`; if start was within the notice window, `cancel_before_start` notice with wind-down | E-20 |
| Client postpones start | `start_on` later; training paid regardless; banner on E-20 | E-20 |
| Calibration below threshold | Another paid round; never an ending at this stage without C4 | E-20, E-22 |
| Engagement rate raised by 13 | All live placements below it raised automatically; sent offers revised upward | C3, E-25 |
| Client cuts scope by reducing hours | Partial ending with notice or wind-down on lost hours above the threshold | D-03, A-08 open question |
| Client pauses the project | No ending; pause flag and decide-by date; alert after the maximum pause | D-03, A-07 |
| Ending date chosen earlier than notice allows | Wind-down grows live; second approver required | A-10 |
| Wind-down calculation fails for one practitioner in a batch | That notice `blocked`; others issued; retry | A-10, X8 |
| Practitioner has an open account review when an ending is prepared | Warning; ending may wait, or proceed with disputed items held only | A-10 edge |
| Performance-based ending | Individual only; evidence; `qa_lead` field-qualified approver; account review opened; Reasons and Review nodes on E-40 | E-40, A-10, C4 |
| Practitioner asks to leave | `RequestPlacementEnd`; no wind-down; Record entry and final pay | A-10 edge |
| Planned end reached | Automatic planned-end notice `notice_days` before; "ending as planned" tone | E-40 |
| Notice not acknowledged after 3 days | One reminder; pay unaffected | E-40 |
| Notice extended | Amendment banner with old and new date; amount never falls | E-40 |
| Practitioner on a Protected engagement steps away | No penalty; excluded from Protected matching; placement continues unless they ask to end | C14, E-56 |
| Practitioner closes their account | Features erased; memberships inactive; placements kept pseudonymously; closure guarded by 17 for pay owed | E-51, X7 |
| Self-referral suspected | Signal only; human `DisqualifyReferral` with reason | E-44, M-18 |
| Referral target panel closes | Code paused; invitee sees what is open instead | M-18 |
| Two offers on different engagements accepted with overlapping hours | G7 at send and G11/G7 re-check at acceptance; second acceptance fails with `NO_LONGER_ELIGIBLE` and the place is released | F2 |
| Clock change or time-zone edge on `end_on` | All `_on` dates interpreted in the placement's `time_zone`; jobs run hourly | `00` §7.2 |

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-1 | Which event drives the admission message: `vetting.application.decided` or `staffing.panel_membership.*`? | 03 §3.3/§3.5, E-05, E-14, C7 | 22 sends admission and "in line" messages only from `staffing.panel_membership.admitted` / `waitlisted`; 12's event drives only the E-14 result page. Needs agreement in `12_*` and `22_*`. **Resolved by `35` R-036** (22 sends S-25.5 and S-25.7 from the membership events). | Yes |
| Q-2 | Reason-code families this module needs beyond Ops §0.6: `INTAKE/*` (set, publish_wait, forecast_lapsed), `PANEL/*` (admit, waitlist, admit_from_waitlist, leave), `PLACEMENT/*` (start, rate_raise, extend), `MATCH-POLICY/publish`, `MATCH-SKIP/*`, `SIGN/engagement_document`, `REFERRAL/*`, `ENG-END/*` additions (hours_reduced, approve_batch, amend, withdraw, practitioner_request) | Ops §0.6, 18 | Add to `standing.reason_codes` v1 in `18_*`. **Resolved by `35` R-112** (families seeded in `standing.reason_code_families`, including `INTAKE`, `PANEL`, `PLACEMENT`, `MATCH-POLICY`, `MATCH-SKIP`, `SIGN`, `REFERRAL` and the `ENG-END` additions). | Yes |
| Q-3 | If 17's recomputation of wind-down differs from the amount on the notice, which wins? | C2, X8, D-27 | The notice amount is a promise: 17 accrues it, raises an alert, and never accrues less; a higher recomputation is added as a top-up. **Resolved by `35` R-102** (the notice amount is a floor; top-up and alert when higher; nothing when lower). | Yes |
| Q-4 | May an issued ending notice be withdrawn? | C2, E-40, D-03 | Only with the practitioner's recorded agreement; otherwise it stands and they keep working until the end date. **Resolved by `35` R-060** (`practitioner_agreement_dr_id` on amended and withdrawn notices). | No |
| Q-5 | New cross-module queries needed: `labs.ListDemandSchedule`, `work.GetWeeklyHoursByField`, `pay.GetReferenceFxRate`, `pay.CalculateWindDown` example mode, `pay.GetRateCard` | 03 §2.6, 13, 15, 17 | Add to `13_*`, `15_*`, `17_*` public surfaces. **Resolved by `35` R-070** (owners add the queries) and **R-103** (`CalculateWindDown` modes). | Yes |
| Q-6 | Named-panel shortlist for labs (L-08/L-09) | D-78, C20, D-17 | v1 only, Restricted tier, practitioner consent; shortlist is a preferred factor, never an exclusion or an assignment | No (v1) |
| Q-7 | Practice-setting attribute for composition targets | L-07, D-46 | Add `practice_setting` to `profile.practitioner_fields` taxonomy (11); until then composition targets are hidden in L-07. **Resolved by `35` R-165** (accepted as proposed). | No |
| Q-8 | Expected-hours basis for wind-down | D-27, E-17, E-40, A-10 | Higher of offer hours and trailing 4-week average (stored as `higher_of`), computed by 17. **Resolved by `35` R-105** (`higher_of` default stored with the rule version; per-unit hourly equivalent); D-27 may change the rule by version. | Yes |
| Q-9 | Is wind-down billed to the lab? | D-33, L-03 | Product shows whichever is true; 13 consumes `ending_notice_issued` either way. **Resolved by `35` R-104** (`labs.engagements.wind_down_billing`, default `absorbed`) and **R-094** (13 bills wind-down from `pay.pay_line.accepted`, not from `ending_notice_issued`). | Yes (13) |
| Q-10 | Minimum notice days by engagement length; acknowledgement reminder days; hours-reduction threshold; maximum client pause | D-39, D-03, C2 | `C2.notice_days_min` ≥ 7 for engagements > 4 weeks; reminder 3 days; reduction threshold 20%; max pause 10 business days. Default adopted per `35` R-166 (D-39, D-03). | Yes |
| Q-11 | Forecast policy: minimum data before a forecast shows; briefs or hours | D-41, E-15, E-19 | Hours internally, shown as "briefs expected" only where brief length is stable; no forecast shown for panels with < 4 weeks of demand history. Default adopted per `35` R-166 (D-41). | Yes |
| Q-12 | Owner of pipeline probability weights | D-38 | Finance | No |
| Q-13 | Referral eligibility, bonus disclosure, cap, and classification fit | D-56, D-17, E-44, M-18 | Standing-based eligibility (no open restriction) plus ≥ 1 accepted brief; exact amount shown to invitees; Legal confirms per jurisdiction before v1. Default adopted per `35` R-166 (D-56). | No (v1) |
| Q-14 | "Show me everything" below the private minimum | D-69, E-04, E-16 | Board reveal only; offers below the minimum still need an ops override reason | No |
| Q-15 | Client name at offer stage under NDA | D-74, C13, E-17 | Sector only by default; `client_name` in terms only when the contract allows. Default adopted per `35` R-166 (D-74). | Yes |
| Q-16 | Tier order and idle floor: should "waiting for work" outrank lab-preferred requirements? | C7, D-69, L-07 | Keep preferred band first, idle second, plus a 25% idle floor; review after the first quarter with parity and override metrics | No |
| Q-17 | Events consumed beyond `03` §3.5's list (`vetting.qualification_result.issued`, `vetting.jurisdiction.eligibility_changed`, `labs.engagement.rate_raised`, `labs.engagement_notice.issued`, `labs.project.resumed`, `labs.project.phase_changed`, `profile.credential.*`, `profile.identity_verification.passed`, `quality.referee.qualified`, `quality.submission.accepted`, `quality.pilot.decided`, `standing.appeal.decided`, `record.level.changed`, `ops.protected.opted_in`, `iam.user.created`, `iam.mfa_factor.enrolled`, `iam.account_deletion.completed`, `comms.message.bounced/complained`) and events published beyond it (§5.3) | 03 §3.5 | Update `03` §3.5 and `31_*` consumer matrix. **Resolved by `35` R-031** (`31` §3 registry, generated from code) and **R-032** (consumer §5.4 is normative); `03` is regenerated under R-024. | No |
| Q-18 | `ending_notices` "scope" moved to a batch table; `03` lists only `ending_notices` | 03 §3.5 | Accept `ending_notice_batches` as a new entity in `03`. **Resolved by `35` R-024** (`staffing.ending_notice_batches` accepted into `03`). | No |
| Q-19 | Rival-lab neutrality rule | L-07 open question, C13 | Default G13 rule only (same task family, same sector, concurrent); no historical exclusions. **Resolved by `35` R-165** (default G13 rule only). | No |
| Q-20 | Paid standby during a client pause | A-07, C2 | Finance/Legal; until decided, W-07 states "Waiting time isn't paid on this engagement". Default adopted per `35` R-166 (D-35). | No |
| Q-21 | Cross-schema foreign keys (Assumption A1) | `00` §2, `03` §6.5 | Allowed for integrity, never for reads; confirm in `00`. **Resolved by `35` R-021:** no cross-module-schema FKs; plain `uuid` references validated through the owner's query; kernel FKs allowed (A1 updated) | No |
| Q-22 | Reference-code prefixes `OF-` and `EN-` and typed prefixes in §2 | `00` §3.2, §3.3 | Register in `00`. **Resolved by `35` R-018** (registered in `00` §3.2 and §3.3). | No |
| Q-23 | Does LG-TTFE start at application or admission, and do waitlisted days count? | LG-TTFE, M-20 | Starts at application submission (12) and includes waitlist time, so waiting is visible | No |
| Q-24 | Capacity waitlist when 12's rule proposes and a human confirms (D-47) vs 14 converting an admit at capacity automatically | D-47, C8 | Conversion is favourable-neutral (admitted to the line, not declined) and carries the decider's DR as causation; confirm with Ops. **Resolved by `35` R-098** (one DR for a straight admit; `PANEL/waitlist` with `related_dr_id` only on a capacity race). | No |
| Q-25 | Under `35` R-032 and R-034, 22 links from 14 events without a catalogue type were struck: `staffing.panel_membership.left`, `staffing.waitlist.notified` (the M-19 "one email when briefs open" message), `staffing.offer.withdrawn`, `staffing.placement.extended`, `staffing.referral.attributed`, `.qualified`, `.not_eligible` (v1) | `35` R-034, `22` catalogue, M-19, E-17, E-23, E-44 | **Resolved in integration round 2:** 22 adds `staffing.waitlist_opening` (M-19 email, `requester` rule reading `GetWaitlistContact`, MVP), `staffing.offer_withdrawn` (MVP; also resolves the offer item), `staffing.placement_extended` (MVP), `staffing.panel_left` (v1) and `staffing.referral_update` (v1) (`22` §2.2) | Yes (M-19 copy; now covered) |
