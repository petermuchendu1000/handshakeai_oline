# 13 · Lab Accounts & Engagements

*Module 13 · Code LAB · Schema `labs` · Owner: Delivery (delivery leads), with Finance for lab billing · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 10 Identity & Access (OHS: actor context, `CheckPermission`, lab memberships, re-auth) · 11 Profile (OHS: `GetTaxonomy`, `CountVerifiedPool`) · 12 Vetting (OHS: `CheckEligibility`) · 14 Staffing (OHS sync reads `GetStaffing`, `GetPanelCapacity`, `GetPanelBuilder`; PL event `staffing.panel_spec.confirmed`) · 15 Work (PL: `work.work_session.closed`, `work.time_correction.decided`; OHS `GetEngagementQueue`, `CountTrainingInProgress`) · 16 Quality (PL: `quality.pilot.decided`, `quality.item.finalised`, `quality.lab_issue.resolved`) · 17 Pay (OHS: `GetRateCard`, `CalculateWindDown`; PL: `pay.pay_line.accepted` for `wind_down` lines only, per `35` R-094, R-100) · 18 Standing (OHS kernel: `RecordDecision`) · 20 Open Ledger (OHS: `GetLedgerFigure`) · 21 Delivery (PL: `delivery.batch.accepted`, `delivery.batch.rework_requested`, `delivery.batch.superseded`; OHS `ListDeliveries`) · 25 Ops (OHS: `GetCommitmentParameter`) · 26 Platform (SK) · Stripe Invoicing, Documenso, Cal.com, Turnstile (ACL) |
| Depended on by (downstream) | 14 (C/S: engagements, terms, phase), 15 (C/S: Standard versions, pinned Standard, training modules, pause), 16 (C/S: workflow and review policy, clauses, releases), 21 (C/S: SOW schedule and acceptance criteria), 20 (PL: reporting views), 22 (CF: events), 23 (OHS: listings), 12 (OHS: engagement requirements), 10 (PL: `labs.lab_org.created`), 24 (PL: project and org context) |
| Commitments enforced | C3 Rule Lock (release guards, immutable scheduled versions) and Rate Lock at engagement level (no decrease path) · C2 (minimum notice days on every engagement, SOW states the wind-down cost, pause decide-by) · C13 (sector label mandatory, client name only with written permission) · C9 (monitoring policy and proctoring disclosed before apply) · C14 (Protected flag requires categories and premium) · C1 (training modules carry a paid estimate; required refreshers published before release) · C10 (workflow validation: in-field Referees, challenge path) · C16 (tenant segregation, recipe access audited) · C5 (lab invoices never gate practitioner pay) · C17 (engagement rate from the published rate card) · C20 (labs direct the work, not the people) |
| Blueprint pages | Primary: M-04, M-05, M-43, E-21, E-24, E-25, E-46, L-01, L-02, L-03, L-04, L-05, L-06, L-22, A-06, A-07, A-09 · Contributes: E-16, E-17, E-20, E-23, L-07, L-10, M-03, W-01, W-05, A-08, A-10 |
| Decisions referenced | D-03, D-07, D-19, D-27, D-31, D-32, D-33, D-35, D-39, D-44, D-45, D-46, D-62, D-63, D-70, D-72, D-74, D-79, D-82 |

## 1. Purpose

Module 13 owns everything a lab owns or signs, and every offering a practitioner is shown. It holds the tenant (`lab_org`), the path from a public lead (M-43) through a co-edited scope (L-02) to a versioned, signed SOW (L-03), the project and its phase (L-04, A-07), the lab's Standards (the "recipe") with their release under Rule Lock (L-05, A-09, E-24), the paid training modules that teach each Standard version (E-21), the review workflow (L-06), the **engagements** practitioners are offered with their public listings (M-04, M-05) and their changelog of notices (E-25), and lab billing (L-22). It decides *what the work is and on which terms it is offered*; it never decides *who* does it.

### 1.1 Responsibilities
- Lab tenant root, sector label and client-naming permission (C13, D-74); data region and default security tier.
- Lead intake from M-43 and conversion into a tenant.
- Project scoping wizard with co-editing, live pool and ramp previews (read from 11, 14, 20), submission and scoping review.
- SOW lineage: versions immutable once sent, clause-anchored comments, change requests, typed signatures bound to a content hash, Documenso envelopes for external signers, countersignature.
- Project phase machine (`scoping` → `complete`) with an append-only phase history, plus the client-pause overlay with a decide-by date (D-03).
- Standards: clause-structured versions, approvals from both sides (D-44), releases with reason, effective date and grace (C3), withdrawal before effect, effectiveness job that pins new work to the new version.
- Training modules per Standard version with paid estimate ranges (C1).
- Workflow versions with blocking validation (C10, C20); the MVP default is seeded read-only.
- Engagements: terms (rate, unit, hours, length, notice, monitoring, sector, eligibility, Protected), opening and closing, upward-only rate changes, public listings, and the engagement notices changelog with acknowledgements.
- Lab billing: billing accounts, usage records, invoices and lines (no per-practitioner data), Stripe Invoicing sync, payments and overdue tracking.

### 1.2 Out of scope
- Lab memberships, roles, invitations, SSO, API keys → **10** (`10_identity_access.md`).
- Field and credential taxonomy, verified pool counts → **11**.
- Applications to an engagement, qualifications and `qualification_engagements` → **12**.
- Panel specs (L-07), matching, offers, placements, Rate Lock on placements (X1), ending notices, wind-down and partial endings from hour reductions → **14**.
- Items, briefs, Standard pinning on each brief (X2), training progress, Work log → **15**.
- Review policies derived from the workflow, pilots and the go/no-go decision (L-10), gold sets, lab issues (L-14) → **16**.
- Rate cards, rate method, wind-down amounts, practitioner pay → **17**.
- Decision Records and reason codes → **18** (13 calls `RecordDecision`).
- Delivery batches and acceptance → **21**; project Ledger (L-18) → **20**; messages and lab webhooks → **22**; diligence pack (L-26) and listing page rendering of marketing chrome → **23**; account teams (L-25) → **24**; audit log and security page (L-19, L-20), files, SLA clocks, search index → **26**.

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C3 Rule Lock | `standard_versions` immutable from `scheduled` (trigger); `PublishStandardRelease` rejects `effective_at` earlier than `C3.min_grace_days.<change_type>`; both-side approvals bound to the content hash; release becomes effective only through `MakeReleaseEffective`, which emits the event 15 uses to pin only *new* briefs (X2) | `labs.c3_release_rejects_grace_below_minimum`, `labs.c3_scheduled_version_is_immutable_for_every_role`, `labs.c3_approval_invalidated_by_content_change` | LG-RULE-GRACE (registered by `35` R-029; view `labs.rv_standard_releases`) |
| C3 Rate Lock (engagement) and "pays less" label | Trigger `engagements__rate_never_decreases` blocks any decrease, unit or currency change after `draft`; `RaiseEngagementRate` requires strictly greater rate and finance approval; `pays_less_than_predecessor` computed at definition and passed to 14's offer label | `labs.c3_engagement_rate_cannot_decrease_any_role`, `labs.c3_pays_less_flag_computed` | LG-RATE-CHG |
| C2 Notice and Wind-Down Pay | `DefineEngagement` rejects `notice_days` below `C2.min_notice_days.*` for the engagement length; trigger blocks notice-days decrease after open; `SendSow` blocked without a computed wind-down estimate; pause sets `pause_decide_by_at` and alerts at the deadline (D-03) | `labs.c2_notice_days_minimum_by_length`, `labs.c2_sow_requires_wind_down_estimate`, `labs.c2_pause_deadline_alert_fires` | LG-NOTICE (input) |
| C13 Client Clarity | `engagements.sector_label` not null; listing cannot go live without it; `client_name_shown` requires `lab_orgs.client_name_disclosure = 'permitted'` with a permission file | `labs.c13_listing_requires_sector`, `labs.c13_client_name_requires_permission_file` | LG-SECTOR |
| C9 Output, Not Keystrokes | `monitoring_policy` required; `proctored_disclosed` only when flag `labs.proctored_engagements` is on (D-72) and `proctoring_scope` is set, and the listing facts header renders it before Apply | `labs.c9_proctoring_requires_flag_and_scope` | none (disclosure audit in 25) |
| C14 Protected Assignments | `is_protected` requires `protected_categories` and a premium from 17's method; listing requires the consent line | `labs.c14_protected_requires_categories_and_premium` | none (25 owns welfare metrics) |
| C1 Whole-Time Pay | Training modules cannot publish without an estimate range and cap; a release that requires retraining cannot publish until its refresher module is published; no "unpaid" option exists in the schema | `labs.c1_training_module_requires_estimate`, `labs.c1_retraining_release_requires_published_module` | LG-QUAL-PAID (input) |
| C10 Peer Review | `SaveWorkflowVersion` validation: challenge path routes to a different Referee, Referee nodes are field-locked, rework capped then escalated | `labs.c10_workflow_requires_challenge_path`, `labs.c10_referee_node_field_lock` | LG-REF-REV (input) |
| C16 Referee Standard (labs) | Composite tenant FKs on every child table; RLS tenant policies; every lab or staff read of Standard content writes an audit event (L-19) | `labs.c16_cross_tenant_denial_<table>`, `labs.c16_standard_read_is_audited` | none |
| C5 Paid in Full, On Time | Architecture rule: no module subscribes to `labs.invoice.*` to change pay; overdue invoices never create holds (D-31) | `pay.c5.pay_independent_of_invoice` (owned by 17; 13 cites it, per `35` R-120) | LG-ONTIME |
| C17 Pay-Setting Method | `DefineEngagement` reads `pay.GetRateCard` (per `35` R-100); offered rate must be at or above the card amount for the brief type, field and level | `labs.c17_engagement_rate_at_or_above_rate_card` | LG-PAY-MED (indirect) |
| C20 Classification Review (AP12) | No lab-actor command accepts a practitioner identifier; invoices and lab read models carry no per-practitioner rows (X10) | `labs.c20_lab_commands_have_no_practitioner_inputs`, `labs.x10_lab_read_models_have_no_identifiers` | none |

---

## 2. Entities

### 2.1 Entity-relationship diagrams

Five focused diagrams. Columns shown are the keys and the columns that carry rules; §2.2 is authoritative. Entities owned by other modules appear only as references in §2.2 notes, never as boxes.

#### 2.1.1 Tenant, leads, projects and scope

```mermaid
erDiagram
  LEAD ||--o| LAB_ORG : "converted into"
  LAB_ORG ||--o{ PROJECT : "owns"
  PROJECT ||--o| PROJECT_SCOPE : "scoped by"
  PROJECT_SCOPE ||--|{ PROJECT_SCOPE_STEP : "answers in"
  PROJECT ||--|{ PROJECT_PHASE_CHANGE : "history"
  LEAD {
    uuid id PK "typed prefix lea"
    text ref UK "LD-XXXXXX"
    text work_email "pii direct"
    text organisation_type
    text status "see state machine"
    uuid converted_lab_org_id FK
  }
  LAB_ORG {
    uuid id PK "tenant root, prefix lab"
    text name "tenant confidential"
    text sector_label "C13 controlled vocabulary"
    text client_name_disclosure "withheld, after_contract, permitted"
    text default_security_tier
    text status "see state machine"
  }
  PROJECT {
    uuid id PK "prefix prj"
    uuid lab_org_id FK "tenant"
    text code_name UK "staff-facing mask"
    text phase "seven phases"
    boolean is_paused "pause overlay"
    timestamptz pause_decide_by_at "D-03"
    text security_tier
    int content_retention_days "from SOW"
  }
  PROJECT_SCOPE {
    uuid id PK "prefix scp"
    uuid lab_org_id FK "tenant"
    uuid project_id FK "one per project"
    text status "see state machine"
  }
  PROJECT_SCOPE_STEP {
    uuid id PK
    uuid scope_id FK
    text step_key "wizard step"
    jsonb answers "versioned schema"
    int lock_version
  }
  PROJECT_PHASE_CHANGE {
    uuid id PK "append-only, prefix phc"
    uuid project_id FK
    text from_phase
    text to_phase
    text change_kind "phase, pause, resume, archive"
    uuid decision_record_id "ref to 18"
  }
```

#### 2.1.2 Statements of work

```mermaid
erDiagram
  PROJECT ||--o{ SOW : "contracted by"
  SOW ||--|{ SOW_VERSION : "versioned as"
  SOW_VERSION ||--o{ SOW_SIGNATURE : "signed by"
  SOW_SIGNATURE }o--|| SOW_SIGNATURE_TEXT : "typed name in"
  SOW_VERSION ||--o{ SOW_COMMENT : "discussed in"
  SOW ||--o| SOW : "amends"
  SOW {
    uuid id PK "prefix sowd"
    uuid lab_org_id FK "tenant"
    uuid project_id FK
    text kind "initial or amendment"
    text status "negotiating, signed, void"
    uuid signed_version_id FK
  }
  SOW_VERSION {
    uuid id PK "prefix sow"
    uuid sow_id FK
    int version_no
    text status "see state machine"
    jsonb body "clauses with plain summaries"
    char64 content_sha256 "set at send"
    int practitioner_notice_days "C2 terms"
    text wind_down_billing "D-33"
    bigint wind_down_estimate_minor "C2 lab-side cost"
  }
  SOW_SIGNATURE {
    uuid id PK "append-only, prefix sig"
    uuid sow_version_id FK
    text party "lab or pantheons"
    text method "typed_in_app, documenso, lab_esign_upload"
    char64 signed_content_sha256 "must equal version hash"
    char64 typed_name_sha256 FK "erasable companion"
  }
  SOW_SIGNATURE_TEXT {
    char64 typed_name_sha256 PK
    text typed_name "pii direct"
  }
  SOW_COMMENT {
    uuid id PK "prefix swc"
    uuid sow_version_id FK
    text clause_key "anchor"
    uuid parent_comment_id FK
    timestamptz resolved_at
  }
```

#### 2.1.3 Standards, releases, training and workflow

```mermaid
erDiagram
  PROJECT ||--o{ STANDARD : "governed by"
  STANDARD ||--|{ STANDARD_VERSION : "versioned as"
  STANDARD_VERSION ||--|{ STANDARD_CLAUSE : "contains"
  STANDARD_VERSION ||--o{ STANDARD_VERSION_APPROVAL : "approved by"
  STANDARD_VERSION ||--o| STANDARD_RELEASE : "released by"
  STANDARD_VERSION ||--o{ STANDARD_CLAUSE_COMMENT : "discussed in"
  STANDARD_VERSION ||--o{ TRAINING_MODULE : "taught by"
  STANDARD_RELEASE }o--o| TRAINING_MODULE : "requires refresher"
  PROJECT ||--o| WORKFLOW : "routes by"
  WORKFLOW ||--|{ WORKFLOW_VERSION : "versioned as"
  STANDARD {
    uuid id PK "prefix stn"
    uuid lab_org_id FK "tenant"
    uuid project_id FK
    uuid live_version_id FK
    text status "active or retired"
  }
  STANDARD_VERSION {
    uuid id PK "prefix std"
    uuid standard_id FK
    int version_no
    text version_label "e.g. 3.2"
    text status "see state machine"
    char64 content_sha256 "set on submit"
  }
  STANDARD_CLAUSE {
    uuid id PK "prefix cls"
    uuid standard_version_id FK
    text clause_key "stable across versions"
    text number "display e.g. 4.2"
    text kind "criterion, definition, edge_case"
    jsonb body "normative text and scoring"
  }
  STANDARD_VERSION_APPROVAL {
    uuid id PK "append-only, prefix sva"
    uuid standard_version_id FK
    text approver_side "lab, platform, legal"
    text decision "approved or changes_requested"
    char64 content_sha256 "binds to exact content"
  }
  STANDARD_RELEASE {
    uuid id PK "prefix rel"
    uuid standard_version_id FK "one per version"
    text change_type "sets minimum grace"
    timestamptz effective_at "C3 grace end"
    timestamptz grace_ends_at "old pins still accepted"
    uuid second_approver_user_id "two-person"
    uuid decision_record_id "ref to 18"
    text status "published, effective, withdrawn"
  }
  STANDARD_CLAUSE_COMMENT {
    uuid id PK "prefix stc"
    uuid standard_version_id FK
    text clause_key
    text kind "comment, suggestion, clarification_request"
  }
  TRAINING_MODULE {
    uuid id PK "prefix trm"
    uuid standard_version_id FK
    text kind "onboarding or refresher"
    int estimate_min_seconds "C1"
    int estimate_max_seconds "C1"
    text status "draft, published, retired"
  }
  WORKFLOW {
    uuid id PK "prefix wfl"
    uuid project_id FK "one per project"
    uuid active_version_id FK
  }
  WORKFLOW_VERSION {
    uuid id PK "prefix wfv"
    uuid workflow_id FK
    jsonb graph "nodes and edges"
    int rework_cap_rounds
    text status "draft, active, superseded"
  }
```

#### 2.1.4 Engagements, listings and notices

```mermaid
erDiagram
  PROJECT ||--|{ ENGAGEMENT : "offers"
  STANDARD ||--o{ ENGAGEMENT : "governs"
  WORKFLOW ||--o{ ENGAGEMENT : "reviews"
  ENGAGEMENT ||--o| ENGAGEMENT : "succeeds"
  ENGAGEMENT ||--|| ENGAGEMENT_LISTING : "listed as"
  ENGAGEMENT ||--o{ ENGAGEMENT_NOTICE : "announces"
  STANDARD_RELEASE ||--o{ ENGAGEMENT_NOTICE : "announced by"
  ENGAGEMENT_NOTICE ||--o{ ENGAGEMENT_NOTICE_ACKNOWLEDGEMENT : "acknowledged in"
  ENGAGEMENT {
    uuid id PK "prefix eng"
    uuid lab_org_id FK "tenant"
    uuid project_id FK
    text status "draft, open, closed, ended"
    bigint rate_minor "never decreases"
    text rate_unit
    char3 currency
    int notice_days "C2 minimum"
    text monitoring_policy "C9"
    text sector_label "C13"
    boolean is_protected "C14"
    boolean pays_less_than_predecessor "C3 label"
    text wind_down_billing "absorbed or billed_at_cost, D-33"
  }
  ENGAGEMENT_LISTING {
    uuid id PK "prefix lst"
    uuid engagement_id FK "one per engagement"
    text slug UK "immutable after publish"
    text status "see state machine"
    boolean is_indexable
  }
  ENGAGEMENT_NOTICE {
    uuid id PK "prefix ntc"
    uuid engagement_id FK
    text notice_type
    timestamptz effective_at
    int notice_given_days
    uuid decision_record_id "ref to 18"
    text status "issued or withdrawn"
  }
  ENGAGEMENT_NOTICE_ACKNOWLEDGEMENT {
    uuid id PK "append-only, prefix nak"
    uuid engagement_notice_id FK
    uuid practitioner_id "ref to 11, never lab-visible"
    timestamptz recorded_at
  }
```

#### 2.1.5 Lab billing

```mermaid
erDiagram
  LAB_ORG ||--|| BILLING_ACCOUNT : "billed through"
  BILLING_ACCOUNT ||--o{ INVOICE : "receives"
  INVOICE ||--|{ INVOICE_LINE : "itemises"
  INVOICE ||--o{ INVOICE_PAYMENT : "settled by"
  INVOICE ||--o| INVOICE : "credit note corrects"
  PROJECT ||--o{ USAGE_RECORD : "accrues"
  USAGE_RECORD ||--o| USAGE_ALLOCATION : "billed once via"
  INVOICE_LINE ||--o{ USAGE_ALLOCATION : "aggregates"
  BILLING_ACCOUNT {
    uuid id PK "prefix bac"
    uuid lab_org_id FK "one per tenant"
    char3 default_currency
    int payment_terms_days
    text provider_customer_ref "Stripe token only"
  }
  INVOICE {
    uuid id PK "prefix inv"
    uuid billing_account_id FK
    text invoice_number UK "gapless per entity"
    text kind "invoice or credit_note"
    text status "see state machine"
    bigint total_minor
    date due_on
  }
  INVOICE_LINE {
    uuid id PK "prefix inl"
    uuid invoice_id FK
    uuid project_id FK
    text line_type "no per-practitioner lines"
    bigint amount_minor
    boolean is_zero_cost "rework at our cost"
  }
  INVOICE_PAYMENT {
    uuid id PK "append-only, prefix ipy"
    uuid invoice_id FK
    bigint amount_minor
    text provider_payment_ref UK
  }
  USAGE_RECORD {
    uuid id PK "append-only, prefix usg"
    uuid project_id FK
    text line_type
    text source_type
    uuid source_id
    bigint quantity
  }
  USAGE_ALLOCATION {
    uuid id PK "append-only"
    uuid usage_record_id FK "unique"
    uuid invoice_line_id FK
  }
```

### 2.2 Tables

Conventions for every table below unless stated: `id uuid primary key default app.uuid_v7()`; tenant tables carry `lab_org_id uuid not null` and expose `unique (lab_org_id, id)`; children reference parents with composite FKs `(lab_org_id, <parent>_id)`; mutable aggregates carry `created_at`, `created_by`, `updated_at`, `updated_by`, `lock_version int not null default 0`; append-only tables carry `recorded_at timestamptz not null default now()`, `recorded_by uuid` (null for system) and the trigger `<table>__append_only` executing `platform.forbid_mutation()`. References to other modules' tables are logical (typed ID checked through that module's query), never cross-schema FKs. Audit columns are omitted from the column tables for brevity.

**New typed ID prefixes** registered by this module (to be added to `00_conventions.md` §3.2): `lea` lead, `scp` project scope, `phc` phase change, `sowd` SOW, `sig` SOW signature, `swc` SOW comment, `stn` Standard, `cls` clause, `stc` Standard clause comment, `sva` Standard version approval, `trm` training module, `wfl` workflow, `wfv` workflow version, `lst` engagement listing, `ntc` engagement notice, `nak` notice acknowledgement, `bac` billing account, `usg` usage record, `inv` invoice, `inl` invoice line, `ipy` invoice payment. Already registered: `lab`, `prj`, `eng`, `sow` (SOW version), `std` (Standard version), `rel` (Standard release).

**Retention categories** (periods are parameters in `platform.retention_policies`, D-08): `lead_data` (`labs.lead_retention_days` after last activity for unconverted leads), `tenant_content` (SOW retention days after project `complete`, C16, L-20: content redacted, metadata kept, deletion certificate), `contract_records` (one period, `platform.contract_records_retention_years`, shared with 11, 14 and 23 per `35` R-129; replaces `labs.contract_retention_years`), `finance_records` (`labs.finance_retention_years`, tax law), `operational` (life of the tenant). Codes are from the canonical list in `34` §4.2 (`35` R-121).

**Shared enumerations** (reused by several tables; values are the check constraint lists):

| Name | Values |
|---|---|
| `sector_label` | `frontier_lab`, `ai_product_company`, `enterprise_legal`, `enterprise_health`, `enterprise_finance`, `enterprise_other`, `research_institution`, `public_sector` |
| `security_tier` | `standard`, `restricted`, `isolated` (`isolated` rejected by domain until v2, `00` §4) |
| `project_phase` | `scoping`, `contracting`, `panel_forming`, `pilot`, `production`, `winding_down`, `complete` |
| `change_type` | `initial`, `clarification`, `criterion_change`, `threshold_change`, `scope_change`, `safety_urgent` |
| `billing_line_type` | `production_items`, `production_hours`, `referee_review`, `pilot`, `calibration`, `qualification`, `standards_authoring`, `wind_down`, `rework_zero_cost`, `minimum_commitment_true_up`, `adjustment` |
| `rate_unit` | as `00` §7.1: `hour`, `brief`, `item`, `review`, `module` |

#### labs.lab_orgs
Tenant root. Class: mutable aggregate. Scope: tenant (row is its own tenant; RLS uses `id`). Retention: `operational`. Typed prefix `lab`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `lab`; the tenant key used as `lab_org_id` everywhere |
| name | text | no | `char_length <= 200` | `tenant:confidential`; never shown to practitioners unless `client_name_disclosure = 'permitted'` |
| legal_name | text | yes | `<= 300` | `tenant:confidential` |
| public_display_name | text | yes | required when disclosure is `permitted` | Name practitioners may see (C13) |
| sector_label | text | no | check `sector_label` | Default for new engagements; `public` |
| sector_region | text | yes | ISO 3166-1 alpha-2 | "Frontier AI lab, US" (E-17) |
| client_name_disclosure | text | no | check in (`withheld`,`after_contract`,`permitted`), default `withheld` | D-74 |
| disclosure_permission_file_id | uuid | yes | `ck_lab_orgs__permission_file`: not null when `permitted` | `platform.files` ref: the written permission |
| default_security_tier | text | no | check `security_tier`, default `standard` | |
| data_region | text | no | from `platform` reference data | One region per environment at MVP |
| status | text | no | check in (`onboarding`,`active`,`suspended`,`closed`) | §3.1 |
| source_lead_id | uuid | yes | FK `labs.leads` | |
| closed_at | timestamptz | yes | | |

Indexes: `ix_lab_orgs__status`. PII: none direct (lab org is a company).

#### labs.leads
M-43 progressive form submissions. Class: mutable aggregate. Scope: staff-only (pre-tenant). Retention: `lead_data`. Typed prefix `lea`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `lea` |
| ref | text | no | unique `uq_leads__ref` | `LD-XXXXXX` random Crockford, quoted in the confirmation email |
| work_email | text | no | lower-case, `<= 320` | `pii:direct` |
| email_domain | text | no | | derived; dedupe and enrichment |
| full_name | text | no | `<= 200` | `pii:direct` |
| role_title | text | yes | `<= 200` | `pii:indirect` |
| organisation_name | text | no | `<= 200` | enriched from domain, editable; `tenant:confidential` |
| organisation_type | text | no | check in (`frontier_lab`,`ai_product_company`,`enterprise_regulated`,`research_institution`,`other`) | the qualifying select |
| needs | text[] | no | `<@ array['evaluations_rubrics','preference_sft','environments_verifiers','pilot','rubric_audit','not_sure']` | |
| field_ids | uuid[] | no | default `'{}'` | 11 taxonomy refs |
| timeline | text | yes | check in (`now`,`within_month`,`within_quarter`,`exploring`) | |
| security_need | text | yes | check in (`standard`,`client_environment`,`air_gapped_request`) | |
| notes | text | yes | `<= 5000` | `pii:indirect` |
| prefill | jsonb | no | default `'{}'` | `service`, `type`, `segment` query parameters |
| consent_version_id | uuid | no | | 23 legal document version accepted |
| status | text | no | check in (`new`,`contacted`,`qualified`,`converted`,`disqualified`,`duplicate`) | §3.2 |
| duplicate_of_lead_id | uuid | yes | FK self | |
| disqualified_reason | text | yes | check in (`practitioner_misrouted`,`not_a_fit`,`no_response`,`spam`) | |
| owner_staff_user_id | uuid | yes | | delivery lead |
| booking_ref | text | yes | | Cal.com booking UID |
| sla_clock_id | uuid | yes | | `SLA-LEAD-REPLY` (seeded per `35` R-136) |
| converted_lab_org_id | uuid | yes | FK `labs.lab_orgs` | |
| submitted_at | timestamptz | no | | |

Indexes: `uq_leads__open_email` unique on `lower(work_email)` where `status in ('new','contacted','qualified')`; `ix_leads__status__submitted_at`; `ix_leads__email_domain`.

#### labs.project_scopes
The L-02 wizard draft. Class: mutable aggregate. Scope: tenant. Retention: `tenant_content`. Typed prefix `scp`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `scp` |
| lab_org_id | uuid | no | FK `labs.lab_orgs` | tenant |
| project_id | uuid | no | composite FK `(lab_org_id, project_id)` → `labs.projects`; unique | one scope per project |
| status | text | no | check in (`draft`,`submitted`,`in_review`,`returned`,`accepted`,`withdrawn`) | §3.3 |
| current_step | text | no | check in (`objective`,`brief_types`,`fields_credentials`,`volume_timeline`,`quality_targets`,`security_tier`,`review`) | resume point |
| completion_bps | int | no | `0..10000` | rail percentage |
| prefilled_from_lead_id | uuid | yes | FK `labs.leads` | |
| dpa_accepted_version_id | uuid | yes | | 23 DPA version; unlocks example uploads (L-02 Q2) |
| submitted_at, submitted_by | timestamptz, uuid | yes | | |
| reviewer_staff_user_id | uuid | yes | | delivery lead |
| returned_reason | text | yes | `<= 2000` | `tenant:confidential` |
| accepted_at | timestamptz | yes | | set by the first `DraftSowVersion` |
| sla_clock_id | uuid | yes | | `SLA-SOW-DRAFT` (seeded per `35` R-136) |

#### labs.project_scope_steps
One row per wizard step, so co-editors conflict per step, not per wizard. Class: mutable aggregate (child). Scope: tenant. Retention: `tenant_content`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| lab_org_id | uuid | no | | tenant |
| scope_id | uuid | no | composite FK → `labs.project_scopes` | |
| step_key | text | no | as `current_step` minus `review`; `uq_project_scope_steps__scope_step` (`scope_id`,`step_key`) | |
| answers | jsonb | no | default `'{}'` | zod schema `ScopeStepAnswers.<step_key>` |
| answers_schema_version | int | no | | |
| is_complete | boolean | no | default false | step validation passed |
| lock_version | int | no | | optimistic concurrency per step |

Field-level "someone is typing" locks are Supabase Realtime presence only; nothing is persisted.

#### labs.projects
Class: mutable aggregate. Scope: tenant. Retention: `operational` (metadata); content per `tenant_content`. Typed prefix `prj`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK; `unique (lab_org_id, id)` | `prj` |
| lab_org_id | uuid | no | FK `labs.lab_orgs` | tenant |
| name | text | no | `<= 200` | `tenant:confidential` |
| code_name | text | no | unique `uq_projects__code_name` | staff-facing mask (A-06), e.g. "Kestrel" |
| origin | text | no | check in (`lab_portal`,`lead_conversion`,`internal`) | |
| phase | text | no | check `project_phase`, default `scoping` | §3.4 |
| phase_entered_at | timestamptz | no | | |
| is_paused | boolean | no | default false; `ck_projects__pause_consistent`: `is_paused = (paused_at is not null)` | overlay, §3.5 |
| paused_at | timestamptz | yes | | |
| pause_reason | text | yes | check in (`client_request`,`budget_review`,`data_issue`,`legal_hold`,`safety_review`) | |
| pause_expected_resume_on | date | yes | | in `time_zone` |
| pause_decide_by_at | timestamptz | yes | | `paused_at` + `C2.max_pause_business_days` on the contracting entity's calendar (D-03) |
| security_tier | text | no | check `security_tier` | |
| data_region | text | no | | |
| content_retention_days | int | no | `> 0` | from the signed SOW; default `labs.default_content_retention_days` before signature |
| content_deleted_at | timestamptz | yes | | set by retention; "content deleted on …" state |
| time_zone | text | no | IANA | civil-date columns of this project and its engagements default to it |
| planned_start_on, planned_end_on | date | yes | | in `time_zone` |
| delivery_lead_staff_user_id | uuid | yes | | |
| panel_spec_confirmed_at | timestamptz | yes | | from `staffing.panel_spec.confirmed` |
| current_sow_id | uuid | yes | composite FK → `labs.sows` | |
| po_number | text | yes | `<= 100` | lab's purchase order for this project (L-22) |
| archived_at | timestamptz | yes | | |
| archive_reason | text | yes | check in (`not_contracted`,`duplicate`,`lab_withdrew`) | only while `scoping` or `contracting` |

Indexes: `ix_projects__lab_org_id__phase`, `ix_projects__delivery_lead_staff_user_id`, `ix_projects__pause_decide_by_at` where `is_paused`. Trigger `projects__phase_transition_guard` rejects transitions not in §3.4 (mirrors the domain table).

#### labs.project_phase_changes
Append-only history of phase, pause, resume and archive. Class: append-only ledger. Scope: tenant. Retention: `operational`. Typed prefix `phc`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `phc` |
| lab_org_id | uuid | no | | tenant |
| project_id | uuid | no | composite FK → `labs.projects` | |
| change_kind | text | no | check in (`phase`,`pause`,`resume`,`archive`) | |
| from_phase | text | yes | check `project_phase` | |
| to_phase | text | yes | check `project_phase` | null for pause/resume |
| cause | text | no | check in (`command`,`sow_sent`,`sow_signed`,`pilot_decided`) | |
| cause_event_id | uuid | yes | | outbox event that caused it |
| reason_code | text | yes | | 18 reason code (required for winding_down, complete, pause) |
| decision_record_id | uuid | yes | `ck_project_phase_changes__dr_required` for `to_phase in ('winding_down','complete')` or `change_kind in ('pause','resume')` | 18 ref; reasoning lives in the DR's erasable text (`00` §8.4) |
| actor_kind | text | no | check in (`lab_member`,`staff`,`system`) | |
| recorded_at, recorded_by | | | | |

Index: `ix_project_phase_changes__project_id__recorded_at`. Trigger: `project_phase_changes__append_only`.

#### labs.sows
A contract lineage: the initial SOW or one amendment. Class: mutable aggregate. Scope: tenant. Retention: `contract_records`. Typed prefix `sowd`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `sowd` |
| lab_org_id | uuid | no | | tenant |
| project_id | uuid | no | composite FK → `labs.projects` | |
| kind | text | no | check in (`initial`,`amendment`) | |
| amends_sow_id | uuid | yes | composite FK self; required when `amendment` | |
| title | text | no | `<= 200` | |
| status | text | no | check in (`negotiating`,`signed`,`void`) | §3.6 |
| signed_version_id | uuid | yes | composite FK → `labs.sow_versions` | |
| signed_at | timestamptz | yes | | |

Index: `uq_sows__project_initial` unique (`project_id`) where `kind = 'initial' and status <> 'void'`.

#### labs.sow_versions
Class: versioned document (mutable while `draft`; immutable from `sent`, trigger `sow_versions__immutable_after_draft` permits only the status column moving along §3.7 and the one-time setting of `pdf_file_id`, `pdf_sha256`). Scope: tenant. Retention: `contract_records`. Typed prefix `sow`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `sow` |
| lab_org_id | uuid | no | | tenant |
| sow_id | uuid | no | composite FK → `labs.sows` | |
| version_no | int | no | `uq_sow_versions__sow_version` (`sow_id`,`version_no`) | shown as `v3` |
| status | text | no | check in (`draft`,`sent`,`changes_requested`,`signed`,`superseded`,`withdrawn`) | §3.7 |
| based_on_version_id | uuid | yes | composite FK self | redline base |
| body | jsonb | no | | `SowBody` v1: ordered clauses `{clause_key, section, heading, legal_text, plain_summary}`; required sections listed in §4.3 |
| body_schema_version | int | no | | |
| content_sha256 | char(64) | yes | not null from `sent` | SHA-256 of canonical JSON of `body` plus the term columns below |
| pdf_file_id, pdf_sha256 | uuid, char(64) | yes | | rendered by job after send |
| currency | char(3) | no | ISO 4217 | |
| price_model | text | no | check in (`per_item`,`per_hour`,`fixed_fee`,`mixed`) | |
| unit_prices | jsonb | no | | `{line_type: {unit, unit_price_minor}}` used by invoice preparation |
| price_total_minor | bigint | yes | `>= 0` | |
| price_range_min_minor, price_range_max_minor | bigint | yes | `min <= max` | |
| pilot_price_minor | bigint | yes | | |
| minimum_commitment_minor | bigint | yes | | |
| billing_cadence | text | no | check in (`monthly`,`milestone`) | |
| payment_terms_days | int | no | `> 0` | |
| planned_items_count | int | yes | | |
| planned_start_on, planned_end_on | date | yes | | project `time_zone` |
| agreement_target_bps | int | yes | `0..10000` | κ or α × 10,000; shown with the ceiling |
| review_depth_bps | int | yes | `1000..10000` | share of items Referee-reviewed |
| acceptance_criteria | jsonb | no | | `AcceptanceCriteria` v1, read by 21 |
| auto_accept_days | int | yes | | 21 auto-acceptance |
| delivery_schedule | jsonb | no | | planned batches, read by 21 on `labs.sow.signed` |
| security_tier | text | no | check `security_tier` | |
| content_retention_days | int | no | `> 0` | C16; copied to the project at signature |
| breach_notice_hours | int | no | | |
| practitioner_notice_days | int | no | `>= 0` | the C2 terms the lab buys into |
| monitoring_policy | text | no | check in (`output_only`,`proctored_disclosed`) | |
| has_protected_assignments | boolean | no | default false | |
| lab_ending_notice_days | int | no | `>= 0` | notice the lab must give us |
| wind_down_billing | text | no | check in (`billed_at_cost`,`absorbed`), default `absorbed` | D-33; the contractual clause, copied to `labs.engagements.wind_down_billing` (`35` R-104) |
| wind_down_estimate_minor | bigint | yes | not null from `sent` | "Ending with less than N days' notice costs up to …" (C2), from 17 |
| wind_down_estimate_as_of | timestamptz | yes | | |
| pay_share_disclosure | text | no | check in (`value`,`band`,`ledger_only`,`not_shown`) | D-32 |
| pay_share_bps | int | yes | required when `value` | |
| pay_share_band_min_bps, pay_share_band_max_bps | int | yes | required when `band` | |
| rework_at_our_cost | boolean | no | default true | L-03 Quality section |
| required_lab_signatures | int | no | `>= 1`, default 1 | |
| sent_at, sent_by | timestamptz, uuid | yes | | |
| signed_at | timestamptz | yes | | |
| withdrawn_reason | text | yes | `<= 2000` | |

Indexes: `uq_sow_versions__sow_version`, `ix_sow_versions__lab_org_id__status`; partial unique `uq_sow_versions__one_open` on (`sow_id`) where `status in ('draft','sent','changes_requested')`.

#### labs.sow_signatures
Class: append-only ledger. Scope: tenant. Retention: `contract_records`. Typed prefix `sig`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `sig` |
| lab_org_id | uuid | no | | tenant |
| sow_version_id | uuid | no | composite FK → `labs.sow_versions` | |
| party | text | no | check in (`lab`,`pantheons`) | |
| signer_user_id | uuid | yes | | `iam.users`; null for an external Documenso signer |
| signer_role | text | no | check in (`lab_signer`,`lab_guest_signer`,`company_signatory`) | |
| typed_name_sha256 | char(64) | no | FK → `labs.sow_signature_texts` | name and title live in the erasable companion (`00` §8.4) |
| method | text | no | check in (`typed_in_app`,`documenso`,`lab_esign_upload`) | |
| signed_content_sha256 | char(64) | no | trigger `sow_signatures__hash_matches_version` | must equal the version's `content_sha256` |
| reauth_at | timestamptz | yes | required for `typed_in_app`; within `labs.signature_reauth_max_age_seconds` | |
| envelope_ref | text | yes | | Documenso document ID |
| certificate_file_id | uuid | yes | | provider certificate |
| executed_copy_file_id | uuid | yes | required for `lab_esign_upload` | |
| verified_by_staff_user_id | uuid | yes | required for `lab_esign_upload` | hash of the executed copy checked against `pdf_sha256` |
| ip_region | text | yes | | coarse region only |

Index: `uq_sow_signatures__version_signer` (`sow_version_id`,`party`,`typed_name_sha256`). Trigger `sow_signatures__append_only`.

#### labs.sow_signature_texts
Erasable companion for signer identity. Class: append-only, erasable by `app_retention` only. Scope: tenant. Retention: `contract_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| typed_name_sha256 | char(64) | no | PK | SHA-256 of `typed_name` + `signer_title` + salt per tenant |
| lab_org_id | uuid | no | | tenant |
| typed_name | text | no | `<= 200` | `pii:direct` |
| signer_title | text | yes | `<= 200` | `pii:indirect` |

#### labs.sow_comments
Clause-anchored threads. Class: mutable aggregate where only `resolved_at`, `resolved_by` may change (trigger `sow_comments__only_resolution_mutable`). Scope: tenant. Retention: `contract_records`. Typed prefix `swc`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `swc` |
| lab_org_id | uuid | no | | tenant |
| sow_version_id | uuid | no | composite FK → `labs.sow_versions` | |
| clause_key | text | no | | stable across versions, so threads follow the clause |
| parent_comment_id | uuid | yes | composite FK self | |
| author_user_id | uuid | no | | |
| author_actor_kind | text | no | check in (`lab_member`,`staff`) | |
| body | text | no | `<= 5000` | `tenant:confidential`, may hold `pii:indirect` |
| is_change_request | boolean | no | default false | |
| resolved_at, resolved_by | timestamptz, uuid | yes | | |

Index: `ix_sow_comments__sow_version_id__clause_key`.

#### labs.standards
Class: mutable aggregate. Scope: tenant. Retention: `operational`. Typed prefix `stn`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `stn` |
| lab_org_id | uuid | no | | tenant |
| project_id | uuid | no | composite FK → `labs.projects` | |
| title | text | no | `<= 200` | practitioner-visible ("Clinical reasoning evaluation") |
| slug | text | no | `uq_standards__project_slug` (`project_id`,`slug`); immutable after first live | |
| field_id | uuid | no | | 11 taxonomy ref |
| live_version_id | uuid | yes | composite FK → `labs.standard_versions` | |
| status | text | no | check in (`active`,`retired`) | §3.8 |

#### labs.standard_versions
Class: versioned document; immutable from `scheduled` (trigger `standard_versions__immutable_after_review` allows only `status`, `effective_at`, `superseded_at`, `superseded_by_version_id` along §3.8, and `content_deleted_at` for `app_retention`). Scope: tenant content. Retention: `tenant_content`. Typed prefix `std`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `std` |
| lab_org_id | uuid | no | | tenant |
| standard_id | uuid | no | composite FK → `labs.standards` | |
| version_no | int | no | `uq_standard_versions__standard_version_no` | monotonic |
| version_label | text | no | `^[0-9]+\.[0-9]+$`; unique per standard | "Standard v3.2" |
| status | text | no | check in (`draft`,`in_review`,`scheduled`,`live`,`superseded`,`withdrawn`) | §3.9; `withdrawn` is an addition to `03` (§11 Q-1) |
| based_on_version_id | uuid | yes | composite FK self | diff base |
| scoring_scheme | jsonb | no | | house default per D-62 |
| scoring_scheme_schema_version | int | no | | |
| proposed_change_type | text | yes | check `change_type` | author's proposal; confirmed in the release |
| change_summary | text | yes | `<= 2000` | internal summary for approvers |
| content_sha256 | char(64) | yes | set at submit; cleared on return to draft | over canonical clauses + scoring scheme |
| submitted_at, submitted_by | timestamptz, uuid | yes | | |
| author_actor_kind | text | no | check in (`lab_member`,`staff`,`practitioner`) | `practitioner` = Standards Author level (v2, E-46) |
| scheduled_at, effective_at | timestamptz | yes | | |
| superseded_at | timestamptz | yes | | |
| superseded_by_version_id | uuid | yes | composite FK self | |
| content_deleted_at | timestamptz | yes | | after retention: clause bodies redacted, hashes kept |

Indexes: `uq_standard_versions__one_live` unique (`standard_id`) where `status = 'live'`; `uq_standard_versions__one_open` unique (`standard_id`) where `status in ('draft','in_review')`; `uq_standard_versions__one_scheduled` unique (`standard_id`) where `status = 'scheduled'`.

#### labs.standard_clauses
Class: part of the versioned document (immutability follows the parent, trigger `standard_clauses__parent_mutable`). Scope: tenant content (practitioner-visible to engaged practitioners). Retention: `tenant_content`. Typed prefix `cls`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `cls` |
| lab_org_id | uuid | no | | tenant |
| standard_version_id | uuid | no | composite FK → `labs.standard_versions` | |
| clause_key | text | no | `uq_standard_clauses__version_key` | stable identity across versions (diffs, citations by 16, deep links `#clause-2-3`) |
| number | text | no | `uq_standard_clauses__version_number` | display "§4.2" |
| parent_clause_id | uuid | yes | composite FK self (same version) | outline tree |
| kind | text | no | check in (`purpose`,`definition`,`criterion`,`scoring_scale`,`edge_case`,`example`,`prohibited`) | |
| title | text | no | `<= 300` | |
| body | jsonb | no | | `ClauseBody` v1: normative spans (must/should/may), score options with descriptors, example refs (item IDs with reference verdicts from 16) |
| body_schema_version | int | no | | |
| applies_to_brief_types | text[] | no | default `'{}'` | 15 `brief_types` codes |
| sort_order | int | no | | |
| body_sha256 | char(64) | no | | per-clause hash for diffs |
| change_marker | text | no | check in (`unchanged`,`added`,`modified`), default `added` | computed at submit against `based_on_version_id` |
| draft_revision | int | no | default 0 | per-clause optimistic concurrency while the version is `draft` |

#### labs.standard_clause_comments
Class: mutable aggregate where only resolution columns change. Scope: tenant content. Retention: `tenant_content`. Typed prefix `stc`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `stc` |
| lab_org_id | uuid | no | | tenant |
| standard_id | uuid | no | composite FK → `labs.standards` | |
| standard_version_id | uuid | no | composite FK → `labs.standard_versions` | |
| clause_key | text | yes | | null = whole-document comment |
| parent_comment_id | uuid | yes | composite FK self | |
| kind | text | no | check in (`comment`,`suggestion`,`clarification_request`) | `clarification_request` rows come from L-13 "Propose clarification" and from `quality.lab_issue.resolved` |
| source_lab_issue_id | uuid | yes | | 16 ref |
| author_user_id | uuid | yes | null for system-created requests | |
| author_actor_kind | text | no | check in (`lab_member`,`staff`,`practitioner`,`system`) | |
| body | text | no | `<= 5000` | |
| resolved_at, resolved_by | timestamptz, uuid | yes | | |

#### labs.standard_version_approvals
Class: append-only ledger. Scope: tenant. Retention: `tenant_content` (metadata kept after content deletion). Typed prefix `sva`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `sva` |
| lab_org_id | uuid | no | | tenant |
| standard_version_id | uuid | no | composite FK → `labs.standard_versions` | |
| approver_user_id | uuid | no | | |
| approver_side | text | no | check in (`lab`,`platform`,`legal`) | D-44: one `lab` + one `platform`; `legal` for `safety_urgent` |
| approver_role | text | no | check in (`lab_researcher`,`lab_admin`,`qa_lead`,`standards_author`,`legal_approver`) | |
| decision | text | no | check in (`approved`,`changes_requested`) | discussion lives in clause comments, not here (no free text in a ledger) |
| content_sha256 | char(64) | no | | approval is valid only while it equals the version's current hash |

Index: `uq_standard_version_approvals__once` (`standard_version_id`,`approver_user_id`,`content_sha256`,`decision`).

#### labs.standard_releases
Class: versioned document created at publish; columns immutable after insert except `status`, `withdrawn_*` along §3.10 (trigger `standard_releases__status_only`). Scope: tenant (practitioner-visible fields: reason, dates). Retention: `operational`. Typed prefix `rel`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `rel` |
| lab_org_id | uuid | no | | tenant |
| standard_id | uuid | no | composite FK → `labs.standards` | |
| standard_version_id | uuid | no | composite FK; unique | one release per version |
| previous_version_id | uuid | yes | composite FK → `labs.standard_versions` | the version being replaced |
| change_type | text | no | check `change_type` | sets the minimum grace |
| reason_for_practitioners | text | no | `1..2000`; lint (banned words, "business needs" alone) | shown verbatim on E-24, E-25, S-26 |
| published_at | timestamptz | no | | notice issued at this instant |
| effective_at | timestamptz | no | `>= published_at` | new briefs pin the new version from here |
| grace_ends_at | timestamptz | no | `>= effective_at` | briefs pinned to the old version may still be submitted until here; judged under their pin (X2) |
| min_grace_parameter_key | text | no | | e.g. `C3.min_grace_days.threshold_change` |
| min_grace_days_applied | int | no | | snapshot of the parameter value at publish (`00` §12.3) |
| grandfathering_rule | text | no | check (`= 'pinned_version'`) | cannot be turned off (A-09) |
| requires_retraining | boolean | no | default false | |
| refresher_training_module_id | uuid | yes | composite FK → `labs.training_modules`; required when `requires_retraining` | C1 |
| recalibration_requested | boolean | no | default false | 16 offers a paid calibration round |
| gold_set_impact | text | no | check in (`none`,`update_required`) | A-13 link |
| affected_engagement_ids | uuid[] | no | | snapshot |
| in_flight_brief_count | int | no | | snapshot from 15 for the impact panel |
| published_by_user_id | uuid | no | | delivery lead |
| second_approver_user_id | uuid | yes | `ck_standard_releases__two_person`: not null and `<> published_by_user_id` unless `change_type = 'initial'` and `affected_engagement_ids` have no placements or offers | QA lead |
| legal_approver_user_id | uuid | yes | required when `safety_urgent`; differs from both above | |
| decision_record_id | uuid | no | | 18 ref |
| sla_clock_id | uuid | yes | | `SLA-RULE-GRACE`; null for `initial` with no practitioners |
| status | text | no | check in (`published`,`effective`,`withdrawn`) | §3.10 |
| withdrawn_at | timestamptz | yes | | |
| withdrawal_reason | text | yes | `<= 2000` | practitioner-visible |
| withdrawal_decision_record_id | uuid | yes | | |

Indexes: `ix_standard_releases__status__effective_at` (for the effectiveness job).

#### labs.training_modules
Class: versioned document (immutable from `published`). Scope: tenant content. Retention: `tenant_content`. Typed prefix `trm`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `trm` |
| lab_org_id | uuid | no | | tenant |
| standard_version_id | uuid | no | composite FK → `labs.standard_versions` | the version taught is the version judged (C3) |
| kind | text | no | check in (`onboarding`,`refresher`) | |
| version_no | int | no | `uq_training_modules__version` (`standard_version_id`,`kind`,`version_no`) | |
| title | text | no | `<= 200` | |
| lessons | jsonb | no | | `TrainingLessons` v1: lessons with estimate seconds, blocks, worked examples citing `clause_key` |
| knowledge_check | jsonb | no | | formative questions with clause explanations; there is no pass mark column by design (E-21) |
| content_schema_version | int | no | | |
| estimate_min_seconds | int | no | `> 0` | P5 range |
| estimate_max_seconds | int | no | `>= estimate_min_seconds` | |
| cap_seconds | int | no | `>= estimate_max_seconds` | overrun cap snapshot from 17's published method (C1) |
| is_required | boolean | no | default true | required modules are paid (C1); optional modules are paid too (D-36 recommendation) |
| status | text | no | check in (`draft`,`published`,`retired`) | §3.11 |
| content_sha256 | char(64) | yes | set at publish | |
| published_at, published_by | timestamptz, uuid | yes | | |
| retired_at | timestamptz | yes | | |

#### labs.workflows
Class: mutable aggregate. Scope: tenant. Retention: `operational`. Typed prefix `wfl`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `wfl` |
| lab_org_id | uuid | no | | tenant |
| project_id | uuid | no | composite FK; unique | one workflow per project at MVP |
| active_version_id | uuid | yes | composite FK → `labs.workflow_versions` | |
| is_platform_default | boolean | no | default true | MVP: seeded default, read-only (L-06) |

#### labs.workflow_versions
Class: versioned document. Scope: tenant. Retention: `operational`. Typed prefix `wfv`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `wfv` |
| lab_org_id | uuid | no | | tenant |
| workflow_id | uuid | no | composite FK → `labs.workflows` | |
| version_no | int | no | unique per workflow | |
| status | text | no | check in (`draft`,`active`,`superseded`) | §3.12 |
| graph | jsonb | no | | `WorkflowGraph` v1: nodes (`author`, `referee_review`, `reference_check`, `rework`, `escalate`, `authenticity_check`, `accepted`) and labelled edges |
| graph_schema_version | int | no | | |
| sample_rate_bps | int | no | `1000..10000` | derived from the review node |
| rework_cap_rounds | int | no | `1..` `quality.rework_cap_rounds` max | then escalate (D-48) |
| dual_authoring_bps | int | no | `0..10000` | |
| blind_first | boolean | no | default true | D-62 house default |
| is_valid | boolean | no | | |
| validation_errors | jsonb | no | default `'[]'` | pinned to nodes in L-06 |
| change_note | text | yes | `<= 2000` | `tenant:confidential` |
| content_sha256 | char(64) | no | | |
| activated_at, activated_by | timestamptz, uuid | yes | | |
| decision_record_id | uuid | yes | required when activated while the project is in `pilot` or `production` | |

Index: `uq_workflow_versions__one_active` unique (`workflow_id`) where `status = 'active'`.

#### labs.engagements
Class: mutable aggregate with locked terms after `draft` (trigger `engagements__terms_locked`: after `draft`, `rate_minor` may only increase and only together with a matching `labs.engagement_notices` row in the same transaction; `rate_unit`, `currency`, `monitoring_policy`, `sector_label`, `is_protected`, `standard_id` are frozen; `notice_days` may only increase; `expected_end_on` may only move later). Scope: tenant (practitioner-visible terms). Retention: `operational`. Typed prefix `eng`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK; `unique (lab_org_id, id)` | `eng` |
| lab_org_id | uuid | no | | tenant |
| project_id | uuid | no | composite FK → `labs.projects` | |
| title | text | no | `<= 160` | sentence case |
| summary | text | no | `<= 400` | fixed formula (M-05) |
| status | text | no | check in (`draft`,`open`,`closed`,`ended`) | §3.13 |
| brief_type_codes | text[] | no | non-empty | 15 `brief_types` |
| requirements | jsonb | no | | `EngagementRequirements` v1: fields, credentials, years in practice, current practice, languages; read by 12 and 14 |
| requirements_schema_version | int | no | | |
| standard_id | uuid | no | composite FK → `labs.standards` | |
| workflow_id | uuid | yes | composite FK → `labs.workflows` | required to open |
| rate_card_id | uuid | no | | 17 ref |
| rate_method_version_id | uuid | no | | 17 ref |
| rate_minor | bigint | no | `> 0` | offered rate; placements lock their own copy (14) |
| rate_unit | text | no | check `rate_unit` | |
| currency | char(3) | no | ISO 4217 | |
| hours_per_week_min | int | no | `> 0` | |
| hours_per_week_max | int | no | `>= hours_per_week_min` | |
| expected_length_days | int | no | `> 0` | |
| expected_start_on | date | no | | in `time_zone` |
| expected_end_on | date | no | `> expected_start_on` | in `time_zone`; only moves later |
| time_zone | text | no | IANA | |
| notice_days | int | no | `>= 0`; domain guard `>=` C2 minimum | |
| monitoring_policy | text | no | check in (`output_only`,`proctored_disclosed`) | C9 |
| proctoring_scope | text | yes | `ck_engagements__proctoring_scope`: not null iff `proctored_disclosed`; `<= 1000` | shown in the facts header |
| sector_label | text | no | check `sector_label` | C13 |
| client_name_shown | boolean | no | default false | only with permission (C13, D-74) |
| eligible_country_codes | char(2)[] | no | non-empty | subset of 12's eligible countries |
| work_authorisation_required | boolean | no | default true | |
| visa_sponsorship_offered | boolean | no | default false | |
| places_count | int | yes | `> 0` | listing status line |
| closes_on | date | yes | | in `time_zone` |
| is_protected | boolean | no | default false | C14 |
| protected_categories | text[] | no | default `'{}'`; `ck_engagements__protected`: non-empty iff `is_protected` | |
| protected_premium_bps | int | yes | required iff `is_protected` | from 17's method |
| predecessor_engagement_id | uuid | yes | composite FK self | same work family |
| pays_less_than_predecessor | boolean | no | default false | computed at definition (C3 label input for 14) |
| wind_down_billing | text | no | check in (`absorbed`,`billed_at_cost`), default `absorbed` | D-33; copied from the signed SOW version at `DefineEngagement` and frozen after `draft`; `absorbed` until D-33 is decided; the SOW and L-22 show whichever is true (`35` R-104). Read by the wind-down billing handler (§5.4) |
| opened_at, closed_at, ended_at | timestamptz | yes | | |
| close_reason | text | yes | check in (`places_filled`,`closes_on_reached`,`client_paused`,`project_winding_down`,`staff_decision`) | |

Indexes: `ix_engagements__project_id__status`, `ix_engagements__standard_id`, `ix_engagements__status__closes_on` where `status = 'open'`.

#### labs.engagement_listings
Class: mutable aggregate. Scope: **public** when `status in ('live','closed')`. Retention: `operational`. Typed prefix `lst`. Facts (rate, hours, length, notice, eligibility, monitoring, sector, Protected) are read from `labs.engagements` at render time, never copied, so the listing cannot drift from the terms.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `lst` |
| lab_org_id | uuid | no | | tenant |
| engagement_id | uuid | no | composite FK → `labs.engagements`; unique | |
| slug | text | no | unique `uq_engagement_listings__slug`; immutable after first `live` | `/briefs/:slug` |
| status | text | no | check in (`unpublished`,`live`,`closed`,`archived`) | §3.14 |
| description | jsonb | no | | fixed sections `what_youll_do`, `good_verdict`, `who_for`, `how_reviewed`, `timeline`, `when_it_ends` (M-05) |
| contract_summary | jsonb | no | | six rows with clause references (C19) |
| content_schema_version | int | no | | |
| is_indexable | boolean | no | default true | D-70: limited-intake listings indexed |
| show_places_count | boolean | no | default true | false renders "Limited intake" without a number (D-70) |
| published_at | timestamptz | yes | | |
| closed_at | timestamptz | yes | | |
| archived_at | timestamptz | yes | | |
| redirect_to_path | text | yes | | field page (M-03) once archived |

#### labs.engagement_notices
The E-25 changelog. Class: versioned document (immutable after insert except `status` and `withdrawn_*`). Scope: tenant; visible to engaged practitioners and to the lab. Retention: `operational` (it is the practitioner's evidence of what was agreed). Typed prefix `ntc`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `ntc` |
| lab_org_id | uuid | no | | tenant |
| engagement_id | uuid | no | composite FK → `labs.engagements` | |
| notice_type | text | no | check in (`standard_release`,`rate_increase`,`hours_change`,`timeline_change`,`pause`,`resume`,`review_process`,`staffing_contact`,`general`) | ending notices are 14's and are merged into E-25 by query |
| title | text | no | `<= 200` | |
| what_changes | text | no | `<= 2000` | |
| why | text | no | `<= 2000`; lint | specific reason, never "business needs" alone |
| options | jsonb | no | | "what you can do": accept, ask a question, decline and end with wind-down pay where terms allow |
| effective_at | timestamptz | no | | |
| notice_given_days | int | no | | computed in the engagement's `time_zone`; Ledger input (LG-NOTICE) |
| requires_acknowledgement | boolean | no | | |
| standard_release_id | uuid | yes | composite FK → `labs.standard_releases`; required for `standard_release` | |
| previous_rate_minor, new_rate_minor | bigint | yes | required for `rate_increase`; `new > previous` | C3 |
| previous_end_on, new_end_on | date | yes | required for `timeline_change`; `new > previous` | extension only |
| author_role_label | text | no | | "Delivery lead" (role, not name) |
| decision_record_id | uuid | yes | required unless `notice_type in ('staffing_contact','general')` | 18 ref |
| recipient_count | int | no | | placements in scope at issue (from 14) |
| issued_at, issued_by | timestamptz, uuid | no | | |
| status | text | no | check in (`issued`,`withdrawn`) | §3.15 |
| withdrawn_at | timestamptz | yes | | |
| withdrawal_reason | text | yes | `<= 2000` | |

Index: `ix_engagement_notices__engagement_id__issued_at`.

#### labs.engagement_notice_acknowledgements
Class: append-only ledger. Scope: practitioner-private within tenant (never lab-visible, C20). Retention: `operational`. Typed prefix `nak`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `nak` |
| lab_org_id | uuid | no | | tenant |
| engagement_notice_id | uuid | no | composite FK → `labs.engagement_notices` | |
| practitioner_id | uuid | no | `uq_engagement_notice_acknowledgements__once` (`engagement_notice_id`,`practitioner_id`) | 11 ref; `pii:indirect` |

Disagreement with a notice ("I don't agree", E-25) is a 24 ticket linked to the notice, not a row here (§11 Q-11).

#### labs.billing_accounts
Class: mutable aggregate. Scope: tenant (finance). Retention: `finance_records`. Typed prefix `bac`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `bac` |
| lab_org_id | uuid | no | unique | tenant |
| billing_entity_name | text | no | `<= 300` | `tenant:confidential` |
| billing_address | jsonb | no | | `tenant:confidential` |
| tax_id_ciphertext | bytea | yes | | application-layer envelope encryption (`00` §14) |
| tax_id_last4 | text | yes | | display only |
| contracting_entity_id | uuid | no | | 17's `contracting_entities` ref (our selling entity; sets invoice numbering and tax) |
| default_currency | char(3) | no | | |
| payment_terms_days | int | no | `> 0`, default `labs.default_payment_terms_days` | |
| billing_contact_emails | text[] | no | non-empty | `pii:direct` |
| provider | text | no | check in (`stripe`) | |
| provider_customer_ref | text | yes | | Stripe customer ID |
| payment_method_summary | text | yes | | "ACH ending 6789"; token only, never bank numbers |

#### labs.usage_records
What happened that may be billed. Class: append-only ledger. Scope: staff-only (never lab-visible: rows can reference per-practitioner sources). Retention: `finance_records`. Typed prefix `usg`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `usg` |
| lab_org_id | uuid | no | | tenant |
| project_id | uuid | no | composite FK → `labs.projects` | |
| engagement_id | uuid | yes | composite FK → `labs.engagements` | |
| line_type | text | no | check `billing_line_type` | |
| source_type | text | no | check in (`work_session_closed`,`time_correction`,`item_finalised`,`batch_accepted`,`batch_rework_requested`,`batch_superseded`,`pay_line_accepted`,`milestone`,`manual`) | one source per line type, no double count (`35` R-094, R-041); `brief_submitted` and `ending_notice` are retired |
| source_id | uuid | no | `uq_usage_records__source` (`source_type`,`source_id`,`line_type`) | idempotent accrual |
| source_event_id | uuid | yes | | |
| quantity | bigint | no | `>= 0` | |
| quantity_unit | text | no | check in (`item`,`second`,`batch`,`fixed`) | hours: `focused_seconds + credited_seconds` from the closed work session, corrected by `work.time_correction.decided` |
| amount_minor | bigint | yes | `>= 0` | fixed amounts (wind-down from the accepted pay line, milestones) |
| currency | char(3) | yes | required with `amount_minor` | |
| occurred_at | timestamptz | no | | |
| billing_period_on | date | no | first day of the period in the contracting entity's zone | |
| decision_record_id | uuid | yes | required for `manual` | |

#### labs.usage_allocations
Ensures each usage record is billed at most once. Class: append-only ledger. Scope: staff-only. Retention: `finance_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| lab_org_id | uuid | no | | tenant |
| usage_record_id | uuid | no | composite FK → `labs.usage_records`; unique | |
| invoice_line_id | uuid | no | composite FK → `labs.invoice_lines` | |

A voided invoice releases its usage by inserting reversal allocations into a credit note's lines, never by deleting allocations (§4.13).

#### labs.invoices
Class: mutable aggregate while `draft`; after issue only `status`, `amount_paid_minor`, `paid_at`, `voided_*`, `provider_*`, `hosted_invoice_url`, `pdf_*` may change (trigger `invoices__immutable_after_issue`). Scope: tenant (finance). Retention: `finance_records`. Typed prefix `inv`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `inv` |
| lab_org_id | uuid | no | | tenant |
| billing_account_id | uuid | no | composite FK → `labs.billing_accounts` | |
| kind | text | no | check in (`invoice`,`credit_note`) | |
| corrects_invoice_id | uuid | yes | composite FK self; required for `credit_note` | |
| invoice_number | text | yes | unique; not null from `issued` | `INV-YYYY-NNNNNN`, gapless per contracting entity (legal numbering; an exception to random refs, `00` §3.3) |
| period_start_on, period_end_on | date | no | `start <= end` | contracting entity's zone |
| currency | char(3) | no | | |
| subtotal_minor, tax_minor, total_minor | bigint | no | `>= 0`; `total = subtotal + tax` from `issued` | sums of rounded lines (`00` §7.1) |
| amount_paid_minor | bigint | no | default 0; `<= total_minor` | maintained by `RecordLabPayment` |
| status | text | no | check in (`draft`,`issued`,`overdue`,`paid`,`void`) | §3.16 |
| issued_at, issued_by | timestamptz, uuid | yes | | |
| due_on | date | yes | not null from `issued` | |
| paid_at | timestamptz | yes | | |
| voided_at | timestamptz | yes | | |
| void_reason | text | yes | `<= 1000` | |
| provider_invoice_ref | text | yes | unique | Stripe invoice ID |
| hosted_invoice_url | text | yes | | Stripe hosted page ("Pay invoice") |
| pdf_file_id, pdf_sha256 | uuid, char(64) | yes | | |

Indexes: `ix_invoices__lab_org_id__status`, `ix_invoices__status__due_on` where `status = 'issued'`.

#### labs.invoice_lines
Class: mutable while the parent is `draft`, then immutable (trigger `invoice_lines__parent_draft_only`). Scope: tenant (finance). Retention: `finance_records`. Typed prefix `inl`. **There is no column that can hold a practitioner identifier, name or per-person amount** (X10, L-22 "What we deliberately do not show").

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `inl` |
| lab_org_id | uuid | no | | tenant |
| invoice_id | uuid | no | composite FK → `labs.invoices` | |
| project_id | uuid | no | composite FK → `labs.projects` | |
| engagement_id | uuid | yes | composite FK → `labs.engagements` | |
| line_type | text | no | check `billing_line_type` | |
| description | text | no | `<= 300` | lab-visible |
| quantity | bigint | no | `>= 0` | |
| quantity_unit | text | no | check in (`item`,`hour_milli`,`batch`,`fixed`) | hours carried as thousandths of an hour for display; amount computed from seconds per `00` §7.1 |
| unit_price_minor | bigint | no | `>= 0` | from the SOW's `unit_prices` |
| amount_minor | bigint | no | `>= 0`; `ck_invoice_lines__zero_cost`: `line_type <> 'rework_zero_cost' or amount_minor = 0` | |
| currency | char(3) | no | equals the invoice currency | |
| sow_version_id | uuid | no | composite FK → `labs.sow_versions` | |
| sow_clause_key | text | yes | required for `wind_down` | the "Ending early" clause |
| practitioner_count_band | text | yes | check in (`fewer_than_5`,`5_to_19`,`20_plus`) | wind-down lines only; small-n suppression (D-19) |
| is_zero_cost | boolean | no | default false | |
| sort_order | int | no | | |

#### labs.invoice_payments
Class: append-only ledger. Scope: tenant (finance). Retention: `finance_records`. Typed prefix `ipy`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `ipy` |
| lab_org_id | uuid | no | | tenant |
| invoice_id | uuid | no | composite FK → `labs.invoices` | |
| amount_minor | bigint | no | `> 0` | |
| currency | char(3) | no | | |
| method | text | no | check in (`ach_debit`,`card`,`bank_transfer`,`credit_note`) | |
| provider_payment_ref | text | yes | unique | idempotency for webhooks |
| webhook_inbox_id | uuid | yes | | `platform.webhook_inbox` ref |
| received_at | timestamptz | no | | |

#### Reporting views (`rv_*`)

Added per `35` R-008 to match the canonical catalogue in `34` §6.3. Each is created `with (security_invoker = true, security_barrier = true)`, granted `select` to `app_system` only, row grain (not pre-aggregated), pseudonymous, with a contract test that 20's `dry_run` runs in CI (`34` §6.1). 13 owns the sector fact, so 14's `rv_sector_disclosure` is dropped in favour of `labs.rv_engagements`.

| View | Grain | Key columns | Practitioner ID | Feeds |
|---|---|---|---|---|
| `labs.rv_engagements` | engagement | `engagement_id`, `lab_org_id`, `project_id`, `sector_label`, `client_name_shown`, `rate_unit`, `notice_days`, `expected_length_days`, `is_protected`, `opened_at`, `closed_at`, `ended_at` | no | `LG-SECTOR` (M-20, A-26) |
| `labs.rv_standard_releases` | release | `standard_release_id`, `lab_org_id`, `project_id`, `change_type`, `published_at`, `effective_at`, `grace_ends_at`, `min_grace_days_applied`, `status`, `withdrawn_at` | no | `LG-RULE-GRACE` (L-18, M-20, A-26) |
| `labs.rv_invoices` | invoice line | `invoice_line_id`, `invoice_id`, `lab_org_id`, `project_id`, `engagement_id`, `line_type`, `amount_minor`, `currency`, `status`, `issued_at`, `paid_at` | no | `LG-PAY-SHARE` (internal), revenue KPI (L-18 per D-32, staff) |

---
## 3. State machines

Transition labels read `command [guard] / effect`. Every transition is a conditional update `where id = $1 and status = $expected` (`00` §8.5); the allowed-transition tables live in `src/modules/labs/domain/` and are mirrored by the triggers named in §2.2.

### 3.1 Lab organisation (`lab_orgs.status`)

```mermaid
stateDiagram-v2
  [*] --> onboarding : ConvertLead or CreateProject for a new tenant
  onboarding --> active : SignSow first SOW fully executed
  active --> suspended : SuspendLabOrg [staff, reason] / audit
  suspended --> active : ReinstateLabOrg
  active --> closed : CloseLabOrg [no project before complete]
  onboarding --> closed : CloseLabOrg [no signed SOW]
  closed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `onboarding` | `ConvertLead`, `CreateProject` (new tenant) | delivery lead; lead in `contacted` or `qualified` | insert; `labs.lab_org.created` (10 sends first-admin invite; 24 assigns account team) |
| `onboarding` | `active` | inside `SignSow` | first SOW `signed` | audit |
| `active` | `suspended` | `SuspendLabOrg` (staff, `org:configure` grant) | reason recorded | lab users read-only (10 enforces through the status in `GetActorContext`); practitioner work and pay continue (C5) |
| `suspended` | `active` | `ReinstateLabOrg` | | audit |
| `active`, `onboarding` | `closed` | `CloseLabOrg` | every project `complete` or archived | retention schedule starts for `tenant_content` |

### 3.2 Lead (`leads.status`)

```mermaid
stateDiagram-v2
  [*] --> new : SubmitLead / start SLA-LEAD-REPLY
  [*] --> duplicate : SubmitLead [open lead exists for email]
  new --> contacted : RecordLeadContact / stop clock
  contacted --> qualified : QualifyLead
  new --> disqualified : DisqualifyLead [reason]
  contacted --> disqualified : DisqualifyLead [reason]
  qualified --> converted : ConvertLead / lab_org created
  contacted --> converted : ConvertLead
  disqualified --> [*]
  converted --> [*]
  duplicate --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `new` | `SubmitLead` | Turnstile token valid; rate limit; no open lead with the same email | insert; clock `SLA-LEAD-REPLY` (`35` R-136); `labs.lead.submitted` (22 confirmation email with the reply-by date and booking link; internal alert) |
| — | `duplicate` | `SubmitLead` | open lead exists | no new clock; response returns the existing ref and contact ("We already have your request from …", M-43) |
| `new` | `contacted` | `RecordLeadContact` | delivery lead | stop `SLA-LEAD-REPLY` |
| `contacted` | `qualified` | `QualifyLead` | | audit |
| `new`, `contacted` | `disqualified` | `DisqualifyLead` | reason code | stop clock (reason `practitioner_misrouted` sends the M-02 route email via 22) |
| `contacted`, `qualified` | `converted` | `ConvertLead` | org details complete | creates lab org, project (`lead_conversion`) and scope prefilled from the lead |

### 3.3 Project scope (`project_scopes.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : CreateProjectScope
  draft --> submitted : SubmitScopeForReview [all steps complete] / start SLA-SOW-DRAFT
  submitted --> in_review : StartScopeReview
  in_review --> returned : ReturnScopeForChanges [reason] / pause clock
  submitted --> returned : ReturnScopeForChanges [reason]
  returned --> submitted : SubmitScopeForReview / resume clock
  in_review --> accepted : DraftSowVersion first draft
  submitted --> accepted : DraftSowVersion first draft
  draft --> withdrawn : WithdrawScope / archive project
  returned --> withdrawn : WithdrawScope
  accepted --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `draft` | `CreateProjectScope` | lab `projects:write` | also creates the project (`scoping`); `labs.project.created` |
| `draft`, `returned` | `submitted` | `SubmitScopeForReview` | every step `is_complete`; harmful-content categories carry the C14 note acknowledgement | `labs.project_scope.submitted`; start or resume `SLA-SOW-DRAFT` |
| `submitted` | `in_review` | `StartScopeReview` | delivery lead assigned | audit |
| `submitted`, `in_review` | `returned` | `ReturnScopeForChanges` | reason ≥ 1 sentence | pause `SLA-SOW-DRAFT` (reason `waiting_on_lab`, a DR per `00` §12.2); `labs.project_scope.returned` |
| `submitted`, `in_review` | `accepted` | inside the first `DraftSowVersion` | | `accepted_at` |
| `draft`, `returned` | `withdrawn` | `WithdrawScope` | lab `projects:write` | project archived (`lab_withdrew`); stop clock |

### 3.4 Project phase (`projects.phase`)

```mermaid
stateDiagram-v2
  [*] --> scoping : CreateProjectScope or CreateProject
  scoping --> contracting : SendSow first version sent
  contracting --> panel_forming : SignSow fully executed
  panel_forming --> pilot : AdvanceProjectPhase [Standard live, workflow active, panel spec confirmed]
  panel_forming --> production : AdvanceProjectPhase [SOW waives pilot]
  pilot --> production : quality.pilot.decided go
  pilot --> winding_down : quality.pilot.decided stop / DR
  production --> winding_down : AdvanceProjectPhase / DR ENG-END
  panel_forming --> winding_down : AdvanceProjectPhase / DR ENG-END
  winding_down --> complete : AdvanceProjectPhase [no active placements, deliveries settled, final invoice] / DR
  scoping --> [*] : ArchiveProject
  contracting --> [*] : ArchiveProject [no signed SOW]
  complete --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `scoping` | `CreateProjectScope`, `CreateProject` | | `labs.project.created` |
| `scoping` | `contracting` | inside `SendSow` (first version) | | phase change row (`cause = sow_sent`); `labs.project.phase_changed` |
| `contracting` | `panel_forming` | inside `SignSow` / `ApplySignatureEnvelopeResult` | all lab signatures + countersignature | phase change row (`sow_signed`); `labs.sow.signed`, `labs.project.phase_changed` (21 plans the schedule, 14 the forecast) |
| `panel_forming` | `pilot` | `AdvanceProjectPhase` (delivery lead) | Standard has a `live` version; workflow `active`; `panel_spec_confirmed_at` not null; not paused | phase change row; event |
| `panel_forming` | `production` | `AdvanceProjectPhase` | signed SOW sets `pilot_price_minor` null and acceptance criteria say "no pilot" | as above |
| `pilot` | `production` | `quality.pilot.decided` (`go`) | event's DR present | system actor; phase change row references the event and the lab's pilot DR |
| `pilot` | `winding_down` | `quality.pilot.decided` (`stop`) | | as above; open engagements closed (`project_winding_down`); 14 prompts A-10 |
| `pilot` | `pilot` | `quality.pilot.decided` (`revise`) | | no phase change; audit only (L-10 new round) |
| `production`, `panel_forming` | `winding_down` | `AdvanceProjectPhase` | reason code in `ENG-END/*`; reasoning; idempotency key | **DR** (`ENG-END/project_wind_down`); open engagements closed; `labs.project.phase_changed` (14 builds the wind-down plan, A-10; endings themselves are 14's `IssueEndingNotices` with their own DRs and wind-down pay, C2) |
| `winding_down` | `complete` | `AdvanceProjectPhase` | `staffing.GetStaffing` shows no placement not `ended`; `delivery.ListDeliveries` shows no batch in `preparing`, `ready`, `delivered` or `rework_requested`; final invoice issued | **DR** (`ENG-END/project_complete`); engagements → `ended`; retention for `tenant_content` scheduled at `now + content_retention_days` |
| `scoping`, `contracting` | archived | `ArchiveProject` | no signed SOW | `archived_at`, `archive_reason`; phase change row `archive` |

### 3.5 Pause overlay (`projects.is_paused`)

The overlay is the boolean `is_paused`, shown as two states. It applies in `panel_forming`, `pilot` and `production`.

```mermaid
stateDiagram-v2
  [*] --> not_paused
  not_paused --> paused : PauseProject [phase allows, reason] / DR, notices, decide-by set
  paused --> not_paused : ResumeProject / DR, notices
  paused --> paused : pause_deadline job [decide-by passed] / alert, event
  paused --> not_paused : AdvanceProjectPhase to winding_down / pause cleared
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| `is_paused = false` | `true` | `PauseProject` (lab `projects:pause` or delivery lead on the lab's instruction) | phase in `panel_forming`, `pilot`, `production`; reason; expected resume date | `pause_decide_by_at` = `paused_at` + `C2.max_pause_business_days` (D-03 recommends 10 bd); **DR** (`ENG-TERMS/client_pause`, actor may be a lab member); one `pause` notice per engagement with placements; `labs.project.paused` (15 stops issuing briefs; 14 prompts wind-down review; 22) |
| `true` | `true` | job `labs.flag_pause_deadlines` | `now >= pause_decide_by_at` | `labs.project.pause_deadline_reached` (14 opens an A-10 review item; 22 alerts lab admin and delivery lead; A-07 banner). No automatic ending (AP4) |
| `true` | `false` | `ResumeProject` | | **DR** (`ENG-TERMS/client_resume`); `resume` notices; `labs.project.resumed` |
| `true` | `false` | `AdvanceProjectPhase` → `winding_down` | | pause cleared in the same transaction; the phase change DR covers it |

### 3.6 SOW lineage (`sows.status`)

```mermaid
stateDiagram-v2
  [*] --> negotiating : DraftSowVersion first draft
  negotiating --> signed : SignSow last required signature
  negotiating --> void : VoidSow [no version signed]
  signed --> [*]
  void --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `negotiating` | `DraftSowVersion` | scope accepted (initial) or project in `production` (amendment) | |
| `negotiating` | `signed` | completion inside `SignSow` | | `signed_version_id`, `signed_at`; `projects.current_sow_id` |
| `negotiating` | `void` | `VoidSow` | delivery lead; no version `signed` | open versions → `withdrawn` |

### 3.7 SOW version (`sow_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : DraftSowVersion
  draft --> sent : SendSow [lint, required clauses, wind-down estimate] / hash, PDF job
  sent --> changes_requested : RequestSowChanges
  sent --> signed : SignSow [all signatures over hash]
  sent --> withdrawn : WithdrawSowVersion [reason]
  changes_requested --> superseded : SendSow of the next version
  sent --> superseded : SendSow of the next version
  changes_requested --> withdrawn : WithdrawSowVersion
  signed --> [*]
  superseded --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `draft` | `DraftSowVersion` | no other open version; based on the last sent version | wind-down estimate from `pay.CalculateWindDown` (projection inputs) |
| `draft` | `sent` | `SendSow` | §4.3 checks | `content_sha256`; previous `sent`/`changes_requested` → `superseded`; `labs.sow.sent`; PDF job; Documenso envelope job for external signers; stop `SLA-SOW-DRAFT` |
| `sent` | `changes_requested` | `RequestSowChanges` | lab `sow:comment` | comment with `is_change_request`; `labs.sow.changes_requested`; Sign button locked with "Delivery lead is revising · expected by …" |
| `sent` | `signed` | `SignSow` / `ApplySignatureEnvelopeResult` | `required_lab_signatures` lab signatures and one `company_signatory` signature, all with `signed_content_sha256 = content_sha256` | lineage `signed`; phase → `panel_forming`; `labs.sow.signed` |
| `sent`, `changes_requested` | `withdrawn` | `WithdrawSowVersion` | reason | open Documenso envelopes voided by job |

### 3.8 Standard (`standards.status`)

```mermaid
stateDiagram-v2
  [*] --> active : DraftStandardVersion first draft
  active --> retired : RetireStandard [no engagement open or closed uses it]
  retired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `active` | `DraftStandardVersion` (new Standard) | | |
| `active` | `retired` | `RetireStandard` | every engagement using it is `ended` | audit |

### 3.9 Standard version (`standard_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : DraftStandardVersion
  draft --> in_review : SubmitStandardVersionForApproval / content hash
  in_review --> draft : ApproveStandardVersion changes_requested
  in_review --> scheduled : PublishStandardRelease [both sides approved hash, grace ok, 2p] / DR, notices, clock
  scheduled --> live : MakeReleaseEffective [effective_at reached] / pin new briefs
  scheduled --> withdrawn : WithdrawStandardRelease [before effect, 2p] / DR, notices withdrawn
  live --> superseded : MakeReleaseEffective of the next version
  superseded --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `draft` | `DraftStandardVersion` | no other open draft; copies clauses from `based_on_version_id` | |
| `draft` | `in_review` | `SubmitStandardVersionForApproval` | every `criterion` has scoring options; structure valid | `content_sha256`, `change_marker` per clause; `labs.standard_version.submitted` |
| `in_review` | `draft` | `ApproveStandardVersion` (`changes_requested`) | | hash cleared; earlier approvals become stale (hash differs) |
| `in_review` | `scheduled` | `PublishStandardRelease` | §4.6 guards | release row; **DR**; `SLA-RULE-GRACE`; notices; `labs.standard_release.published` |
| `scheduled` | `live` | `MakeReleaseEffective` (job) | `effective_at <= now`; release `published` | previous `live` → `superseded`; `standards.live_version_id`; `labs.standard_release.effective` |
| `scheduled` | `withdrawn` | `WithdrawStandardRelease` | release not yet effective; two-person | **DR**; notices `withdrawn`; clock stopped; `labs.standard_release.withdrawn` |

### 3.10 Standard release (`standard_releases.status`)

```mermaid
stateDiagram-v2
  [*] --> published : PublishStandardRelease / DR, SLA-RULE-GRACE started
  published --> effective : MakeReleaseEffective / clock stopped
  published --> withdrawn : WithdrawStandardRelease / DR
  effective --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `published` | `PublishStandardRelease` | §4.6 | as §3.9 |
| `published` | `effective` | `MakeReleaseEffective` | | `platform.StopClock` (met) |
| `published` | `withdrawn` | `WithdrawStandardRelease` | `now < effective_at` | `platform.StopClock` (reason `withdrawn`); `labs.engagement_notice.withdrawn` per notice |

### 3.11 Training module (`training_modules.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : DraftTrainingModule
  draft --> published : PublishTrainingModule [estimate range, cap, version scheduled or live or in review]
  published --> retired : RetireTrainingModule [version superseded or replaced]
  retired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `draft` | `DraftTrainingModule` | | |
| `draft` | `published` | `PublishTrainingModule` | estimate min/max and `cap_seconds` set; linked version not `withdrawn` or `superseded` | `content_sha256`; `labs.training_module.published` (22 notifies placements that must take a required refresher) |
| `published` | `retired` | `RetireTrainingModule` | no practitioner has it in progress (count from 15's `work.CountTrainingInProgress`, `35` R-070) | audit |

### 3.12 Workflow version (`workflow_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : SaveWorkflowVersion
  draft --> draft : SaveWorkflowVersion / revalidate
  draft --> active : SaveWorkflowVersion activate [is_valid, delivery lead] / DR when in pilot or production
  active --> superseded : activation of the next version
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `active` | system seed at project creation | platform default graph (MVP) | `labs.workflow_version.saved` |
| — / `draft` | `draft` | `SaveWorkflowVersion` (v1, flag `labs.workflow_designer`) | lab `workflow:write` or delivery lead | `validation_errors` recomputed |
| `draft` | `active` | `SaveWorkflowVersion` with `activate` | `is_valid`; delivery lead; during `pilot`/`production` a change request comment exists | previous `active` → `superseded`; **DR** (`STD-CHANGE/workflow_change`) and a `review_process` notice when sample rate, rework cap or blind-first change during `pilot`/`production`; `labs.workflow_version.saved` (16 rebuilds review policies) |

### 3.13 Engagement (`engagements.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : DefineEngagement
  draft --> open : OpenEngagement [facts complete, SOW signed, Standard live or scheduled, workflow active]
  closed --> open : OpenEngagement [same guards, project not winding down]
  open --> closed : CloseEngagement [reason] or closes_on job or project winding down
  closed --> ended : AdvanceProjectPhase to complete
  draft --> [*] : DiscardEngagement
  ended --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `draft` | `DefineEngagement` | §4.8 term guards | listing row `unpublished` |
| `draft`, `closed` | `open` | `OpenEngagement` | §4.8 open guards; project phase in `panel_forming`, `pilot`, `production`; not paused | listing `live`; `platform.IndexDocument`; `labs.engagement.opened` (14 matching and offers, 23 revalidates M-03/M-04, 12 accepts applications) |
| `open` | `closed` | `CloseEngagement` (delivery lead), job `labs.close_due_engagements` (`closes_on` reached), inside `AdvanceProjectPhase` → `winding_down` | | listing `closed` (kept read-only, D-70); `labs.engagement.closed`. Closing intake is not an ending: existing placements continue (endings are 14's, C2) |
| `closed` | `ended` | inside `AdvanceProjectPhase` → `complete` | every placement ended | `ended_at` |
| `draft` | discarded | `DiscardEngagement` | never opened | row kept with `close_reason = 'staff_decision'`, listing stays `unpublished` |

### 3.14 Engagement listing (`engagement_listings.status`)

```mermaid
stateDiagram-v2
  [*] --> unpublished : DefineEngagement
  unpublished --> live : OpenEngagement
  live --> closed : CloseEngagement
  closed --> live : OpenEngagement reopen
  closed --> archived : archive job [closed_listing_redirect_days elapsed]
  archived --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| `unpublished` | `live` | `OpenEngagement` | slug unique; description sections complete | `published_at`; search index |
| `live` | `closed` | `CloseEngagement` | | page renders "This brief closed on …" with similar listings and notify (M-05) |
| `closed` | `live` | `OpenEngagement` | | |
| `closed` | `archived` | job `labs.archive_closed_listings` | parameter `labs.closed_listing_redirect_days` is not null and elapsed | 301 to the field page (M-03); removed from the search index. With the parameter null (D-70 default), listings stay `closed` forever |

### 3.15 Engagement notice (`engagement_notices.status`)

```mermaid
stateDiagram-v2
  [*] --> issued : IssueEngagementNotice or internal from release, rate raise, pause
  issued --> withdrawn : WithdrawEngagementNotice or WithdrawStandardRelease [before effective_at]
  withdrawn --> [*]
  issued --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `issued` | `IssueEngagementNotice` or internal | §4.10 | **DR** for types with effect; `labs.engagement_notice.issued` (22 fans out to every placement in scope, S-26) |
| `issued` | `withdrawn` | `WithdrawEngagementNotice` | `now < effective_at`; reason | **DR** with `reverses_dr_id`; entry stays on E-25 marked superseded with the reason; `labs.engagement_notice.withdrawn` |

### 3.16 Invoice (`invoices.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : PrepareInvoiceDraft
  draft --> issued : IssueInvoice [lines, totals, billing account] / number, PDF, Stripe sync
  draft --> void : VoidInvoice
  issued --> paid : RecordLabPayment [amount_paid equals total]
  issued --> overdue : mark_overdue job [due_on passed]
  overdue --> paid : RecordLabPayment [amount_paid equals total]
  issued --> void : VoidInvoice [no payments, finance approver]
  overdue --> void : VoidInvoice [no payments, finance approver]
  paid --> [*]
  void --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `draft` | `PrepareInvoiceDraft` (job or finance preparer) | unallocated usage exists or milestone added | lines aggregated per project × engagement × line type |
| `draft` | `issued` | `IssueInvoice` | lines non-empty; totals consistent; billing account complete; no line without a SOW version | gapless number; `due_on`; usage allocations; `labs.invoice.issued` (Stripe sync job, PDF job, 22 email to billing contacts) |
| `issued`, `overdue` | `paid` | `RecordLabPayment` | cumulative payments equal `total_minor` | `paid_at`; `labs.invoice.paid` |
| `issued` | `overdue` | job `labs.mark_overdue_invoices` | `due_on` < today in the contracting entity's zone | `labs.invoice.overdue` (22 to lab finance and delivery lead). Never touches practitioner pay (C5, D-31) |
| `draft`, `issued`, `overdue` | `void` | `VoidInvoice` (finance approver) | no payments recorded; for issued invoices a credit note is issued instead when any payment exists | Stripe invoice voided by job; usage released through a zero-sum credit note (§4.13) |

---
## 4. Key workflows

Participants are modules by code (`LAB` = this module), surfaces, providers and the outbox (`OB`). A shaded `rect` is one Postgres transaction. No provider is called inside a transaction (`00` §10); provider calls run in jobs driven by outbox events (ADR-0003).

### 4.1 Lead intake and conversion (M-43 → tenant)

```mermaid
sequenceDiagram
  participant V as Visitor
  participant MK as M-43 form
  participant LAB as LAB
  participant TS as Turnstile
  participant PLT as PLT clocks
  participant OB as Outbox
  participant COM as COM
  participant CAL as Cal.com
  participant DL as Delivery lead A-06
  participant IAM as IAM
  V->>MK: steps 1 to 4 kept in session storage
  MK->>LAB: SubmitLead with Turnstile token
  LAB->>TS: verify token before the transaction
  alt token invalid or rate limit hit
    LAB-->>MK: validation or rate_limited error, answers kept
  else valid
    rect rgb(232, 238, 248)
      LAB->>LAB: dedupe on lower work_email among open leads
      LAB->>LAB: insert lead status new
      LAB->>PLT: StartClock SLA-LEAD-REPLY
      LAB->>OB: labs.lead.submitted
    end
    LAB-->>MK: confirmation with reply-by date and booking link
    OB-->>COM: labs.lead_received to the requester and staff.lab_lead_submitted
  end
  V->>CAL: books a scoping call
  CAL-->>LAB: booking webhook via platform inbox
  LAB->>LAB: AttachLeadBooking
  DL->>LAB: RecordLeadContact then ConvertLead
  rect rgb(232, 238, 248)
    LAB->>LAB: insert lab_org onboarding, project scoping, scope prefilled
    LAB->>LAB: lead converted
    LAB->>OB: labs.lab_org.created and labs.project.created
  end
  OB-->>IAM: first admin invite after GetLabOrgSetup
```

1. The form keeps answers client-side until **Send**; nothing personal is stored for abandoned forms (C15 minimum PII).
2. `SubmitLead` verifies Turnstile and the rate limit (Workers binding plus an exact Postgres counter per email) *before* opening the transaction.
3. In one transaction: dedupe (an open lead with the same email returns its `ref` and contact instead of a new row), insert, `platform.StartClock('SLA-LEAD-REPLY')` (operational clock, `35` R-136), outbox `labs.lead.submitted`.
4. The confirmation shows the reply-by **date** (from the clock's target, P5) and the Cal.com booking link (`02` row 26).
5. A Cal.com webhook lands in `platform.webhook_inbox`; the ACL calls `AttachLeadBooking`.
6. `ConvertLead` creates the tenant, a project (`origin = lead_conversion`) and a scope whose steps are prefilled from the lead's answers (organisation type → objective, needs → brief types, fields → fields step, security need → tier). 10 reacts to `labs.lab_org.created` by calling the system-only query `GetLabOrgSetup` and inviting the first admin (no email in the event payload, `00` §9.1).
7. Failure paths: Resend down → 22 retries, the page already showed the date; a practitioner who reaches the form uses the early fork to M-02, and a misrouted lead is disqualified with `practitioner_misrouted`.

### 4.2 Scoping wizard (L-02)

```mermaid
sequenceDiagram
  participant PM as Lab PM
  participant RL as Research lead
  participant LP as L-02 wizard
  participant LAB as LAB
  participant PRF as PRF
  participant STF as STF
  participant LED as LED
  participant RT as Realtime
  participant OB as Outbox
  PM->>LAB: CreateProjectScope
  LAB->>OB: labs.project.created
  PM->>LP: edits step 3 fields and credentials
  RL->>LP: edits step 5 quality targets
  LP->>LAB: SaveScopeStep with step lock_version
  alt stale lock_version
    LAB-->>LP: conflict with the newer answers, nothing overwritten
  else current
    LAB->>RT: signal scope step changed
  end
  LP->>LAB: GetScopeImpact
  LAB->>PRF: CountVerifiedPool for the criteria
  LAB->>STF: GetPanelCapacity for the ramp forecast
  LAB->>LED: GetLedgerFigure typical minutes, expert ceiling
  LAB-->>LP: pool counts, relaxations, ramp band, ceiling note
  PM->>LAB: SubmitScopeForReview
  rect rgb(232, 238, 248)
    LAB->>LAB: every step complete, status submitted
    LAB->>OB: labs.project_scope.submitted
  end
  Note over LAB: StartClock SLA-SOW-DRAFT target from labs.sow_draft_business_days
```

1. `CreateProjectScope` creates the project in `scoping` and seven step rows. Autosave per field goes through `SaveScopeStep`; the step's `lock_version` makes concurrent edits by two co-editors a visible conflict, never a silent overwrite.
2. The "What this means" panel calls `GetScopeImpact`, which composes 11 (`CountVerifiedPool`: verified, active in 30 days, available ≥ 10 h/week), 14 (`GetPanelCapacity`: ramp forecast with band and method note, C7) and 20 (`GetLedgerFigure`: typical minutes per item, expert ceiling). Each figure carries its as-of time; when a source fails the panel shows "unavailable since hh:mm" and the wizard keeps saving (AP13).
3. A quality target above the ceiling, a pool below the volume, or harmful-content categories (C14 note) produce advisories, not errors.
4. Example item uploads (`RegisterUpload` to `t/<lab_org_id>/labs/project_scope/...`) are refused with `LABS.DPA_REQUIRED` until `dpa_accepted_version_id` is set (L-02 Q2).
5. `SubmitScopeForReview` checks each step's zod schema and returns a checklist of missing items (`LABS.SCOPE_INCOMPLETE`). It starts the lab-facing operational clock `SLA-SOW-DRAFT` (`35` R-136) (L-02 "within 2 business days") and emits `labs.project_scope.submitted` (22 notifies the delivery lead; A-06 shows the project under "Scoping").
6. The delivery lead either returns the scope (`ReturnScopeForChanges`, clock paused with reason `waiting_on_lab`) or accepts it implicitly by creating the first SOW draft (§4.3).

### 4.3 SOW negotiation and signature (L-03)

```mermaid
sequenceDiagram
  participant DL as Delivery lead
  participant LAB as LAB
  participant PAY as PAY
  participant OB as Outbox
  participant JOB as Jobs
  participant DOC as Documenso
  participant LS as Lab signer L-03
  participant IAM as IAM
  participant CS as Company signatory
  DL->>LAB: DraftSowVersion
  LAB->>PAY: CalculateWindDown in projection mode
  PAY-->>LAB: estimate or failure
  DL->>LAB: SendSow
  alt lint, required clauses or wind-down estimate missing
    LAB-->>DL: precondition checklist, version stays draft
  else ready
    rect rgb(232, 238, 248)
      LAB->>LAB: content_sha256, version sent, previous superseded
      LAB->>LAB: phase scoping to contracting on first send
      LAB->>OB: labs.sow.sent and labs.project.phase_changed
    end
  end
  OB-->>JOB: render PDF and store pdf_sha256
  OB-->>JOB: create envelope for external signers
  JOB->>DOC: create document with the rendered PDF
  LS->>LAB: RequestSowChanges or SignSow
  LAB->>IAM: require fresh re-auth and MFA for Signer role
  alt displayed hash differs from version hash
    LAB-->>LS: conflict, newer version shown
  else matches
    rect rgb(232, 238, 248)
      LAB->>LAB: insert signature and erasable typed name
    end
  end
  CS->>LAB: SignSow as company_signatory
  rect rgb(232, 238, 248)
    LAB->>LAB: all signatures present, version and lineage signed
    LAB->>LAB: phase contracting to panel_forming, lab_org active
    LAB->>OB: labs.sow.signed and labs.project.phase_changed
  end
  DOC-->>LAB: completed webhook via platform inbox
  LAB->>LAB: ApplySignatureEnvelopeResult verifies document hash
```

1. **Draft.** `DraftSowVersion` builds the body from the accepted scope and the SOW template. It calls `pay.CalculateWindDown` in projection mode (planned panel size × expected hours × planned rate × shortfall between `lab_ending_notice_days` and `practitioner_notice_days`) to fill the "Ending the project early" clause. If 17 cannot compute, the estimate stays null and the draft can be saved but not sent (fail closed, AP11). The call is `pay.CalculateWindDown(mode = 'projection')` with planned panel size, expected hours, planned rate and shortfall days; the result is labelled "estimate" in the clause; `mode = 'notice'` remains the only input to an ending notice (`35` R-103; resolves §11 Q-7).
2. **Send.** `SendSow` checks: banned-word and placeholder lint; required clause sections present (scope, panel requirements, quality with ceiling and acceptance remedy, Standards governance citing C3 grace, security and data with retention and deletion date, practitioner terms, commercials, ending early with the wind-down estimate, provenance and IP); `practitioner_notice_days` at or above the C2 minimum for the planned engagement length; `pay_share_disclosure` set (D-32; `not_shown` allowed until Finance decides). It computes `content_sha256` over the canonical body plus term columns, supersedes the previous open version, moves the project to `contracting` on the first send, and stops `SLA-SOW-DRAFT`.
3. **Comment and request changes.** `CommentOnSowClause` threads are keyed by `clause_key`, so they carry across versions. `RequestSowChanges` locks Sign for that version and emits `labs.sow.changes_requested`.
4. **Sign in app.** `SignSow` requires a session re-authenticated within `labs.signature_reauth_max_age_seconds` and MFA (mandatory for the Signer role, `01` §3.1). The client submits the hash it rendered; a mismatch returns `conflict` with the newer version.
5. **Countersign.** The company signatory (staff with `sow:sign`) signs last. When `required_lab_signatures` lab signatures and the countersignature exist, the same transaction marks the version and lineage `signed`, moves the project to `panel_forming`, activates the lab org, copies `content_retention_days` and `security_tier` to the project, and emits `labs.sow.signed`. L-03 says signing moves the phase; here it moves on full execution, normally minutes later (§10.2).
6. **External signers.** A signer outside the portal (external counsel) gets either a guest link from 10 (typed in-app signature) or a Documenso envelope (`02` row 25). The Documenso webhook lands in the platform inbox; `ApplySignatureEnvelopeResult` accepts the signature only if the completed document's hash equals `pdf_sha256`. A lab's own e-sign tool returns an executed PDF that staff verify (`RecordExternalSignature`, `lab_esign_upload`).
7. **Failures.** Documenso unavailable → the page shows provider status and a retry, comments are untouched; Documenso free quota (5 documents/month) reached → envelope job fails with `dependency` and the delivery lead switches the signer to a guest link; PDF render failure → retried, signing is still possible because signatures bind to `content_sha256`, not to the PDF.

### 4.4 Project lifecycle

```mermaid
flowchart TB
  S["scoping<br/>scope drafted and reviewed"] -->|"SendSow first version"| C["contracting"]
  C -->|"SignSow fully executed"| PF["panel_forming<br/>panel spec in 14, Standard v1, workflow"]
  PF -->|"AdvanceProjectPhase<br/>Standard live, workflow active, spec confirmed"| PI["pilot<br/>16 runs pilot rounds"]
  PF -->|"AdvanceProjectPhase<br/>SOW waives pilot"| PR["production"]
  PI -->|"quality.pilot.decided go"| PR
  PI -->|"quality.pilot.decided revise"| PI
  PI -->|"quality.pilot.decided stop"| WD["winding_down"]
  PR -->|"AdvanceProjectPhase with DR"| WD
  PF -->|"AdvanceProjectPhase with DR"| WD
  WD -->|"AdvanceProjectPhase with DR<br/>no active placements, deliveries settled, final invoice"| CO["complete"]
  CO --> RET["retention job deletes tenant content<br/>after content_retention_days, certificate issued"]
  S -->|"ArchiveProject"| AR["archived"]
  C -->|"ArchiveProject, no signed SOW"| AR
  WD -.->|"labs.project.phase_changed"| A10["14 wind-down plan A-10<br/>ending notices with wind-down pay"]
  PI -.->|"stop also closes open engagements"| A10
```

1. Each arrow is one transaction that updates `projects.phase`, inserts a `project_phase_changes` row and emits `labs.project.phase_changed` with `from_phase`, `to_phase` and the cause.
2. Event-driven transitions (`quality.pilot.decided`) run as the `system` actor in 13's subscriber and reference the lab's pilot DR from the event envelope's `decision_record_id`; they never invent a decision (AP4).
3. Transitions into `winding_down` and `complete` are consequential (they lead to endings and to content deletion), so they carry a DR in the `ENG-END` family. Entering `winding_down` also closes every open engagement (intake stops), but **it does not end any placement**: endings, notice and wind-down pay are 14's `IssueEndingNotices` (C2, X8). 14 must subscribe to `labs.project.phase_changed` for this (§11 Q-3).
4. `complete` is blocked until 14 reports no placement other than `ended`, 21 reports no unsettled batch, and the final invoice is issued; the error lists what is outstanding (Ops §0.7 checklist pattern).

### 4.5 Client pause and the decide-by date (D-03)

```mermaid
sequenceDiagram
  participant LA as Lab admin L-04
  participant LAB as LAB
  participant STD as STD kernel
  participant STF as STF
  participant OB as Outbox
  participant WRK as WRK
  participant COM as COM
  participant JOB as pause deadline job
  participant DL as Delivery lead A-07
  LA->>LAB: PauseProject reason, expected resume date
  LAB->>STF: GetStaffing placements per engagement
  rect rgb(232, 238, 248)
    LAB->>LAB: is_paused, decide_by from C2.max_pause_business_days
    LAB->>STD: RecordDecision ENG-TERMS client_pause
    LAB->>LAB: pause notice per engagement with placements
    LAB->>OB: labs.project.paused and labs.engagement_notice.issued
  end
  OB-->>WRK: stop issuing new briefs, open briefs keep their time
  OB-->>STF: prompt wind-down review
  OB-->>COM: practitioner notices S-26 from engagement_notice.issued
  JOB->>LAB: hourly scan of pause_decide_by_at
  alt decide-by passed and still paused
    LAB->>OB: labs.project.pause_deadline_reached
    OB-->>STF: A-10 ending review prompt
  end
  DL->>LAB: ResumeProject or AdvanceProjectPhase to winding_down
```

1. The lab (or the delivery lead on the lab's written instruction) pauses; the DR records the lab member as actor (lab-actor DRs exist already, e.g. 16's `DecidePilot`).
2. `pause_decide_by_at` uses the contracting entity's business calendar (`platform.business_calendars`). The banner on L-04, A-07 and E-23 states the date, not a countdown (P5).
3. At the deadline, the job emits `labs.project.pause_deadline_reached`; nothing ends automatically. A human decides: resume, or wind down with notice and wind-down pay (C2). Whether paused time is paid standby is D-35; 17 does not subscribe to `labs.project.paused` until D-35 introduces standby pay (`35` R-046). 14 consumes `labs.project.pause_deadline_reached` and raises the ending review prompt on A-10 (`35` R-052).
4. Idempotency: the job's key is `pause_deadline:<project_id>:<paused_at>`, so a deadline fires once per pause.

### 4.6 Standards: authoring, approval and release under Rule Lock (L-05, A-09, E-24)

```mermaid
sequenceDiagram
  participant LR as Lab researcher L-05
  participant QA as QA lead A-09
  participant DL as Delivery lead A-09
  participant LAB as LAB
  participant STF as STF
  participant WRK as WRK
  participant STD as STD kernel
  participant PLT as PLT clocks
  participant OB as Outbox
  participant COM as COM
  LR->>LAB: DraftStandardVersion and clause edits
  LR->>LAB: SubmitStandardVersionForApproval
  LAB->>LAB: content_sha256 and change markers
  LR->>LAB: ApproveStandardVersion lab side
  QA->>LAB: ApproveStandardVersion platform side
  LAB->>OB: labs.standard_version.approved
  DL->>LAB: PublishStandardRelease with QA lead as second approver
  LAB->>STF: GetStaffing placements on affected engagements
  LAB->>WRK: GetEngagementQueue in-flight briefs on old version
  alt approvals stale, grace below minimum, same person, refresher missing
    LAB-->>DL: precondition checklist, nothing sent
  else all guards pass
    rect rgb(232, 238, 248)
      LAB->>LAB: version scheduled, insert release published
      LAB->>STD: RecordDecision STD-CHANGE with C3
      LAB->>PLT: StartClock SLA-RULE-GRACE target effective_at
      LAB->>LAB: standard_release notice per affected engagement
      LAB->>OB: labs.standard_release.published and notices issued
    end
    OB-->>COM: S-26 notices with diff link E-24
  end
  Note over LAB: job make_release_effective at effective_at
  rect rgb(232, 238, 248)
    LAB->>LAB: version live, previous superseded, release effective
    LAB->>PLT: StopClock met
    LAB->>OB: labs.standard_release.effective
  end
  OB-->>WRK: pin new briefs to the new version, old pins unchanged
```

1. **Entry points.** A draft starts from L-05 (lab researcher), A-09 (delivery lead or QA lead), E-46 (Standards Author, v2), L-13 "Propose clarification", or a `quality.lab_issue.resolved` event with resolution `standard_unclear`, which inserts a `clarification_request` clause comment on the live version so the next draft starts from it.
2. **Drafting.** Clause edits use `draft_revision` per clause for co-editing. Every lab or staff read of draft or published content writes `platform.RecordAudit` (recipe access, L-19, C16).
3. **Submit.** `SubmitStandardVersionForApproval` computes `content_sha256` and `change_marker` per clause against the base version and proposes a change type (clarification, criterion, threshold, scope).
4. **Approve (D-44).** One lab approver (`standards:approve`) and one platform approver (QA lead at MVP; Standards Author from v2) approve the *hash*. Any edit returns the version to `draft` and makes prior approvals stale.
5. **Publish (A-09, two-person).** `PublishStandardRelease` by the delivery lead with the QA lead as `second_approver_user_id` (different people, neither excluded by 18's conflict rules). Guards:
   - both-side approvals exist for the current `content_sha256`;
   - `effective_at >= now + C3.min_grace_days.<change_type>` (A-09 recommends 3 business days for clarifications and 7 days for threshold changes; values are parameters owned by 25); `initial` may be immediate only when 14 reports no placement and no outstanding offer on any engagement using the Standard;
   - `grace_ends_at >= effective_at` (default `effective_at + labs.old_version_overlap_days`);
   - `reason_for_practitioners` present and passing lint;
   - `requires_retraining` implies a **published** refresher module for the new version (C1);
   - `safety_urgent` requires a third, Legal approval and allows a zero grace, but the grandfathering rule still applies: work pinned to the old version is judged under it (X2, A-09 edge).
6. **Effects in one transaction:** version `scheduled`; release row; DR (`STD-CHANGE/<change_type>`, commitments C3, plus C1 when retraining); `SLA-RULE-GRACE` clock; one `standard_release` engagement notice per affected engagement with its `recipient_count`; events. A failure rolls back everything, so a draft is never half-published and no notice is sent for an unpublished change (L-05 "atomic").
7. **Effective.** Job `labs.make_release_effective` (every 5 minutes) calls `MakeReleaseEffective`, which makes the version `live`, supersedes the previous one and emits `labs.standard_release.effective`. 15 pins briefs reserved after `effective_at` to the new version and returns unsubmitted old-pinned reservations after `grace_ends_at` (time paid); 16 keeps reviewing each submission under its pin.
8. **Failure paths.** Notice delivery failures are 22's (A-09 lists them per practitioner from 22's delivery status); the release is still valid because the notice exists on E-25. A clock breach is impossible by construction; the clock exists so the Ledger can show grace given (LG-RULE-GRACE, proposed).

### 4.7 Urgent safety release and withdrawal

```mermaid
flowchart TB
  A["Harmful-content rule found in production"] --> B["Draft version, change type safety_urgent"]
  B --> C{"Lab and platform approvals<br/>plus Legal approval?"}
  C -- no --> X["PublishStandardRelease blocked<br/>LABS.URGENT_REQUIRES_LEGAL"]
  C -- yes --> D["PublishStandardRelease, grace may be zero<br/>DR STD-CHANGE safety_urgent, three distinct people"]
  D --> E["Notices say Urgent change and the specific reason<br/>submitted work judged on its pinned version"]
  E --> F["Project Ledger L-18 flags the urgent release"]
  G["Scheduled release found wrong before effective_at"] --> H{"now before effective_at?"}
  H -- no --> I["Not withdrawable<br/>publish a new release instead"]
  H -- yes --> J["WithdrawStandardRelease, two-person, DR reverses publish DR"]
  J --> K["Version withdrawn, notices withdrawn with reason<br/>clock stopped, labs.standard_release.withdrawn"]
```

1. An urgent change cannot fail work submitted earlier (X2); E-24 shows the "Urgent change" tag with its reason.
2. Withdrawal is allowed only before `effective_at`. After that, reverting is a new release with its own notice (no silent rollback).

### 4.8 Engagement definition, opening and listing (A-07, M-04, M-05)

```mermaid
sequenceDiagram
  participant DL as Delivery lead A-07
  participant LAB as LAB
  participant PAY as PAY
  participant VET as VET
  participant OTS as OTS params
  participant PLT as PLT search
  participant OB as Outbox
  participant STF as STF
  participant CNT as CNT
  DL->>LAB: DefineEngagement terms
  LAB->>PAY: GetRateCard for pay subject, field, level, location group
  LAB->>VET: CheckEligibility for each country
  LAB->>OTS: GetCommitmentParameter C2 minimum notice days
  alt rate below card, notice below minimum, sector missing, proctoring not allowed
    LAB-->>DL: precondition checklist
  else valid
    LAB->>LAB: insert engagement draft and listing unpublished
  end
  DL->>LAB: OpenEngagement
  rect rgb(232, 238, 248)
    LAB->>LAB: facts complete, SOW signed, Standard live or scheduled, workflow active
    LAB->>LAB: engagement open, listing live
    LAB->>PLT: IndexDocument listing
    LAB->>OB: labs.engagement.opened
  end
  OB-->>STF: matching and offers
  OB-->>CNT: revalidate M-03 and M-04 pages
```

1. **Terms guards (`DefineEngagement`).** Rate at or above the rate card resolved by `pay.GetRateCard(pay_subject, field_id, level, pay_location_group, at)` for the brief type, field and level, under the published method (C17; `pay.GetRateTables` is the A-20 table view only, `35` R-100); `wind_down_billing` copied from the signed SOW version (`35` R-104); unit and currency from the card; `notice_days >= C2.min_notice_days.long` when `expected_length_days > C2.long_engagement_threshold_days`, else `C2.min_notice_days.short` (D-39 recommends 7 days for engagements over 4 weeks); sector label present (C13); `client_name_shown` only if the lab org is `permitted`; every eligible country `eligible` in 12; `proctored_disclosed` only with flag `labs.proctored_engagements` (default off, D-72) and a scope; Protected requires categories and the premium from 17 (C14); `pays_less_than_predecessor` computed against the predecessor's rate in the same unit (C3 label, consumed by 14's offer composer).
2. **Open guards.** Listing facts complete (rate, hours, length, notice, eligibility, monitoring, sector: M-05 says a listing with "To be confirmed" cannot publish); description sections complete; project phase allows and not paused; SOW signed; Standard has a `live` or `scheduled` version; workflow `active`.
3. **Listing.** M-04 and M-05 render facts from the engagement row at request time (SSR, cached with tag `listing:<id>`; 23 revalidates on events). "New" (posted < `labs.listing_new_days`) and "Closing soon" (≤ `labs.listing_closing_soon_days`) are computed with the published rule. Status line counts come from 14 (`GetPanelCapacity`, places left); with `show_places_count = false` the line says "Limited intake" (D-70).
4. **Close.** `CloseEngagement` by the delivery lead, the `closes_on` job, or `winding_down`. Closed listings stay as read-only pages (D-70) unless `labs.closed_listing_redirect_days` is set (M-05 proposes 30 days then 301, §11 Q-6).
5. **Revise.** `ReviseEngagementListing` changes only non-term fields (description, places, closing date, indexability) and emits `labs.engagement_listing.revised`. Term changes after opening go only through `RaiseEngagementRate` and `IssueEngagementNotice`; anything that worsens terms is an ending or a new engagement (C3).

### 4.9 Upward-only rate change (C3 Rate Lock)

```mermaid
sequenceDiagram
  participant DL as Delivery lead
  participant FA as Finance approver
  participant LAB as LAB
  participant STD as STD kernel
  participant OB as Outbox
  participant STF as STF
  participant COM as COM
  DL->>LAB: RaiseEngagementRate new rate, effective date, second approver
  alt new rate not greater, unit or currency changed
    LAB-->>DL: LABS.RATE_DECREASE_FORBIDDEN or new engagement required
  else increase
    FA->>LAB: approve in the two-person banner
    rect rgb(232, 238, 248)
      LAB->>LAB: update rate_minor, trigger checks increase and notice row
      LAB->>LAB: rate_increase notice
      LAB->>STD: RecordDecision ENG-TERMS rate_increase
      LAB->>OB: labs.engagement.rate_raised and notice issued
    end
    OB-->>STF: RaisePlacementRate for active placements
    OB-->>COM: E-25 entry and email
  end
```

1. There is no command, API route or migration path that lowers `rate_minor`; the trigger raises `APPEND_ONLY_VIOLATION`-class error `LABS.RATE_DECREASE_FORBIDDEN` for every role, including `service_role` paths used by migrations (CI test `labs.c3_engagement_rate_cannot_decrease_any_role`).
2. A lower rate for the same work is a **new** engagement with `predecessor_engagement_id`, whose offers carry the "Pays less than your previous engagement" label (C3, A-08).
3. 14 consumes `labs.engagement.rate_raised` and runs `RaisePlacementRate` for every active placement on the engagement (upward only, C3), so the raise reaches people already working (`35` R-052; resolves §11 Q-3). 17 needs no handler: it prices each time line at the higher of the session's rate snapshot and the placement's locked rate at `closed_at` (`35` R-046).

### 4.10 Engagement notices and acknowledgement (E-25)

```mermaid
sequenceDiagram
  participant DL as Delivery lead A-07
  participant LAB as LAB
  participant STF as STF
  participant STD as STD kernel
  participant OB as Outbox
  participant COM as COM
  participant P as Practitioner E-25
  participant SUP as SUP
  DL->>LAB: IssueEngagementNotice type, what, why, effective date, options
  LAB->>STF: GetStaffing placements in scope
  alt shortening timeline or reducing hours above threshold
    LAB-->>DL: precondition, use 14 ending or ReducePlacementHours
  else allowed
    rect rgb(232, 238, 248)
      LAB->>LAB: insert notice with notice_given_days
      LAB->>STD: RecordDecision ENG-TERMS notice
      LAB->>OB: labs.engagement_notice.issued
    end
    OB-->>COM: S-26 email and Action needed item per placement
  end
  P->>LAB: ListEngagementNotices merged with 14 ending notices
  P->>LAB: AcknowledgeEngagementNotice
  LAB->>OB: labs.engagement_notice.acknowledged
  OB-->>COM: resolve the Action needed item
  P->>SUP: I don't agree, ticket linked to the notice
```

1. Types and rules: `timeline_change` only extends `expected_end_on` (shortening is an ending, 14); `hours_change` announces increases or reductions below `C2.hours_reduction_threshold_bps`, while larger reductions are partial endings through 14's `ReducePlacementHours` (D-03); `rate_increase`, `pause`, `resume`, `standard_release` and `review_process` notices are created only by their commands; `staffing_contact` and `general` carry no DR.
2. `why` is linted: banned words, and "business needs" or similar stand-alone phrases are rejected (E-25).
3. `ListEngagementNotices` merges this module's notices with 14's ending notices for the viewing practitioner (14 `GetEndingNotice`) and with 24 tickets linked to a notice ("disputed" state), so E-25 is one permanent record.
4. The lab sees notices for its engagements (L-04 Standards changes, A-07 Notices tab) and aggregated acknowledgement counts with small-n suppression; it never sees who acknowledged (C20).

### 4.11 Training module (E-21, E-20)

1. `DraftTrainingModule` (delivery lead or QA lead at MVP, D-45; Standards Authors from v2) attaches lessons and a formative knowledge check to a Standard version.
2. `PublishTrainingModule` requires `estimate_min_seconds`, `estimate_max_seconds` and `cap_seconds` (snapshot of 17's published overrun cap for training, C1). There is no unpaid flag: 15 opens a Work log session per module and 17 pays it.
3. A refresher for a release is published before `PublishStandardRelease` (guard in §4.6). E-21 inserts a "What changed" lesson generated from `GetStandardDiff`.
4. `labs.training_module.published` lets 22 notify placements whose onboarding (14, E-20 step 3) or refresher is waiting.

### 4.12 Workflow version (L-06, A-07)

```mermaid
flowchart TB
  A["Project created"] --> B["System seeds the platform default graph<br/>Author, Referee review, Rework, Escalate, Accepted"]
  B --> C["Version 1 active, read-only at MVP"]
  C --> D{"Flag labs.workflow_designer on? v1"}
  D -- no --> E["L-06 shows the graph read-only"]
  D -- yes --> F["SaveWorkflowVersion draft"]
  F --> G{"Validation"}
  G -- "path without Accepted" --> R["Blocked with node errors"]
  G -- "no challenge path or same Referee" --> R
  G -- "Referee node not field-locked" --> R
  G -- "rework loops above cap" --> R
  G -- "node routes to a named person" --> R
  G -- valid --> H{"Project in pilot or production?"}
  H -- no --> I["Delivery lead activates"]
  H -- yes --> J["Change request comment, delivery lead activates<br/>DR STD-CHANGE workflow_change, review_process notice"]
  I --> K["labs.workflow_version.saved to 16 review policies"]
  J --> K
```

Validation rules come from L-06 and C10/C20: every path ends in Accepted; a challenge path exists and routes to a Referee other than the original; Referee nodes carry the locked in-field constraint; rework is capped at `quality.rework_cap_rounds` (D-48) and then escalates; no node targets an individual.

### 4.13 Lab billing (L-22)

```mermaid
sequenceDiagram
  participant WRK as WRK and QUA events
  participant DLV as DLV events
  participant PAY as PAY events
  participant LAB as LAB
  participant FP as Finance preparer
  participant OB as Outbox
  participant JOB as Jobs
  participant STR as Stripe
  participant LF as Lab finance L-22
  WRK-->>LAB: work session closed, time correction decided, item finalised
  DLV-->>LAB: batch accepted, rework requested, superseded
  PAY-->>LAB: pay line accepted, wind_down lines only
  LAB->>LAB: RecordUsage idempotent on source
  JOB->>LAB: PrepareInvoiceDraft on the billing cadence
  LAB->>LAB: aggregate unallocated usage per project, engagement, line type
  FP->>LAB: IssueInvoice
  rect rgb(232, 238, 248)
    LAB->>LAB: lock counter row, assign gapless number
    LAB->>LAB: status issued, due date, usage allocations
    LAB->>OB: labs.invoice.issued
  end
  OB-->>JOB: sync to Stripe and render PDF
  JOB->>STR: create and finalise invoice, ACH or card
  STR-->>JOB: invoice ref and hosted URL
  LF->>STR: pays
  STR-->>LAB: invoice paid webhook via platform inbox
  LAB->>LAB: RecordLabPayment, status paid
  LAB->>OB: labs.invoice.paid
  Note over LAB: daily job marks overdue invoices, practitioner pay unaffected
```

1. **Usage.** Subscribers turn events into `usage_records` with `uq_usage_records__source`, so redelivery is harmless. One source per line, no double count (`35` R-094): **hours** from `work.work_session.closed` (`focused_seconds + credited_seconds`, `engagement_id`, `lab_org_id`, `is_rework`) and `work.time_correction.decided` (a corrected session adds a correcting usage row); rework sessions become zero-cost lines when the SOW says rework is our cost; **items** from `quality.item.finalised`; **batches** from `delivery.batch.accepted`; `delivery.batch.rework_requested` records a zero-cost rework line for L-22 and `delivery.batch.superseded` an invoice adjustment line (`35` R-041); **wind-down** only when the engagement's `wind_down_billing = 'billed_at_cost'` (D-33, `35` R-104), from `pay.pay_line.accepted` with `line_type = wind_down`, the amount actually owed to practitioners. The `work.brief.submitted` hours path and `staffing.placement.ending_notice_*` as a billing source are retired. `pay.ListBillableCost` is an L-22 reconciliation check, never an invoice source. Fixed fees (pilot, calibration, standards authoring, minimum true-up) are milestones added by `AddBillingMilestone` with the SOW clause.
2. **Draft.** `PrepareInvoiceDraft` groups unallocated usage per project, engagement and line type, prices it from `sow_versions.unit_prices` (hours: `amount = (unit_price × seconds + 1800) / 3600`, per line, `00` §7.1), adds zero-cost "Rework at our cost" lines for visibility, and bands the practitioner count on wind-down lines (`fewer_than_5`, D-19 small-n). No line identifies a practitioner (X10).
3. **Issue.** `IssueInvoice` takes a row lock on the contracting entity's counter for a gapless `INV-YYYY-NNNNNN`, sets `due_on`, inserts `usage_allocations` (each usage billed once), and emits `labs.invoice.issued`.
4. **Collect.** The sync job creates and finalises the Stripe invoice (ACH Direct Debit or card, `02` row 24), stores the provider ref and hosted URL, and renders the PDF. A Stripe failure leaves the invoice `issued` with "payment link pending" and retries; the PDF and bank-transfer details are still available.
5. **Pay.** Stripe webhooks go to `platform.webhook_inbox`, are signature-checked, and the ACL calls `RecordLabPayment` (idempotent on `provider_payment_ref`). Bank wires are recorded by the finance preparer.
6. **Overdue.** The daily job marks `overdue` and emits `labs.invoice.overdue`; L-22 shows the banner with a contact. Nothing in 17 reads invoice state: practitioner pay never waits for a lab (C5; D-31 decides whether this is said in UI copy).
7. **Corrections.** Issued invoices never change. `VoidInvoice` (no payments) or `IssueCreditNote` (finance approver, preparer ≠ approver) creates a `credit_note` whose negative effect is expressed as its own lines referencing the corrected invoice; released usage is re-billable through new allocations to a later invoice.

---
## 5. Commands, queries, events

### 5.1 Commands

"DR" means the command calls 18's kernel `RecordDecision` in the same transaction (reason-code family in brackets). "2p" means two-person: `second_approver_id` differs from the actor and passes 18's conflict exclusions. Error codes are `LABS.<REASON>`; generic `validation`, `forbidden` (404 for cross-tenant objects), `not_found` and `conflict` (stale `lock_version` or status) apply to every command and are not repeated. Idempotency: every command accepts an `idempotency_key` (UUID, stored 24 h in `platform.idempotency_keys`) unless stated.

#### 5.1.1 Leads and tenant

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `labs.SubmitLead` | anonymous | `work_email`, `full_name`, `role_title`, `organisation_type`, `needs[]`, `field_ids[]`, `timeline`, `security_need`, `notes`, `consent_version_id`, `prefill`, `turnstile_token` | Turnstile verified before the transaction; per-email and per-IP limits | lead `new` (or returns the open duplicate); `SLA-LEAD-REPLY` started; `labs.lead.submitted` | `LABS.BOT_CHECK_FAILED` (validation), `LABS.LEAD_RATE_LIMITED` (rate_limited) | form idempotency key + open-email unique index | M-43 |
| `labs.AttachLeadBooking` | system (Cal.com ACL) | `lead_ref`, `booking_ref`, `starts_at` | lead not `converted`/`disqualified` | `booking_ref` set | `LABS.LEAD_NOT_FOUND` | `booking_ref` | M-43 |
| `labs.RecordLeadContact` | delivery_lead | `lead_id`, `channel` | status `new` | `contacted`; `platform.StopClock(SLA-LEAD-REPLY)` | — | status check | A-06 (Leads view) |
| `labs.QualifyLead` / `labs.DisqualifyLead` | delivery_lead | `lead_id`, `reason` (disqualify) | per §3.2 | status; clock stopped if running | — | status check | A-06 |
| `labs.ConvertLead` | delivery_lead | `lead_id`, `lab_name`, `sector_label`, `sector_region`, `data_region`, `default_security_tier`, `project_name` | lead `contacted` or `qualified`; no active lab org with the same verified domain unless `confirm_new_tenant` | lab org `onboarding`, project `scoping` (`lead_conversion`), scope + steps prefilled, default workflow seeded; lead `converted`; `labs.lab_org.created`, `labs.project.created` | `LABS.TENANT_DOMAIN_EXISTS` (precondition) | idempotency key | A-06 |
| `labs.UpdateLabOrg` | lab_admin (`org:configure`), delivery_lead | `sector_label`, `sector_region`, `client_name_disclosure`, `disclosure_permission_file_id`, `public_display_name` | `permitted` requires the file (D-74); open engagements keep their stated sector (C13 "stated at the start") | update; audit | `LABS.CLIENT_NAME_NOT_PERMITTED` (precondition) | `lock_version` | L-21 settings, A-07 |
| `labs.SuspendLabOrg` / `labs.ReinstateLabOrg` / `labs.CloseLabOrg` | delivery_lead with `finance_approver` (2p for suspend) | `lab_org_id`, `reason` | §3.1 | status; audit; close starts retention | `LABS.ORG_HAS_OPEN_PROJECTS` | status check | A-06 |

#### 5.1.2 Scoping and projects

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `labs.CreateProjectScope` | lab_admin, lab_project_manager (`projects:write`) | `project_name`, `objective` | lab org not `suspended`/`closed` | project `scoping` (`lab_portal`), scope `draft`, seven steps, default workflow; `labs.project.created` | `LABS.ORG_NOT_ACTIVE` | idempotency key | L-02, L-01 |
| `labs.SaveScopeStep` | lab_admin, lab_project_manager, lab_researcher (`projects:write`) | `scope_id`, `step_key`, `answers`, `lock_version` | scope `draft` or `returned`; answers match `ScopeStepAnswers.<step>`; example uploads need DPA | step updated, `is_complete` recomputed, `completion_bps`; Realtime signal | `LABS.SCOPE_NOT_EDITABLE`, `LABS.DPA_REQUIRED` (precondition) | `lock_version` | L-02 |
| `labs.SubmitScopeForReview` | lab_admin, lab_project_manager | `scope_id` | all steps complete | `submitted`; start or resume `SLA-SOW-DRAFT`; `labs.project_scope.submitted` | `LABS.SCOPE_INCOMPLETE` (precondition, missing steps listed) | status check | L-02 |
| `labs.StartScopeReview` | delivery_lead | `scope_id` | `submitted` | `in_review`; `reviewer_staff_user_id` | — | status check | A-06, A-07 |
| `labs.ReturnScopeForChanges` | delivery_lead | `scope_id`, `reason` | `submitted` or `in_review` | `returned`; `PauseClock(SLA-SOW-DRAFT, waiting_on_lab)` with its DR `CLOCK/pause`; `labs.project_scope.returned` | — | status check | A-07 |
| `labs.WithdrawScope` | lab_admin, lab_project_manager | `scope_id` | `draft` or `returned` | `withdrawn`; project archived (`lab_withdrew`); clock stopped | — | status check | L-02 |
| `labs.CreateProject` | delivery_lead | `lab_org_id` or new tenant fields, `name`, `code_name`, `security_tier`, `time_zone` | A-06 "New internal project" | project `scoping` (`internal`), optional scope, default workflow; `labs.project.created` (+ `labs.lab_org.created` when new) | `LABS.CODE_NAME_TAKEN` | idempotency key | A-06 |
| `labs.AdvanceProjectPhase` | delivery_lead (`projects:decide`); system from events | `project_id`, `to_phase`, `reason_code`, `reasoning`, `cause_event_id` | transition in §3.4 with its guard; reason and reasoning required for `winding_down`/`complete` | phase, phase change row; closes open engagements on `winding_down`; engagements `ended` and retention scheduled on `complete`; **DR** for `winding_down` and `complete` (`ENG-END/project_wind_down`, `ENG-END/project_complete`, C2); `labs.project.phase_changed` (+ `labs.engagement.closed`) | `LABS.PHASE_TRANSITION_INVALID` (conflict), `LABS.PHASE_GUARD_FAILED` (precondition, outstanding items listed) | `(project_id, to_phase, cause_event_id)` | A-07, L-04 (read) |
| `labs.PauseProject` | lab_admin, lab_project_manager (`projects:pause`); delivery_lead on instruction | `project_id`, `pause_reason`, `expected_resume_on`, `reasoning` | phase in `panel_forming`, `pilot`, `production`; not paused | overlay on; `pause_decide_by_at`; phase change row; `pause` notices; **DR** (`ENG-TERMS/client_pause`, C2); `labs.project.paused`, `labs.engagement_notice.issued` | `LABS.PAUSE_ALREADY_ACTIVE`, `LABS.PHASE_GUARD_FAILED` | status check | L-04, A-07 |
| `labs.ResumeProject` | same as pause | `project_id`, `reasoning` | paused | overlay off; `resume` notices; **DR** (`ENG-TERMS/client_resume`); `labs.project.resumed` | `LABS.NOT_PAUSED` | status check | L-04, A-07 |
| `labs.ArchiveProject` | delivery_lead | `project_id`, `archive_reason` | `scoping` or `contracting`; no signed SOW | `archived_at`; phase change row | `LABS.PROJECT_HAS_SIGNED_SOW` | status check | A-06 |
| `labs.SetProjectBillingRef` | lab_finance, lab_admin (`billing:configure`) | `project_id`, `po_number` | | `po_number` | — | `lock_version` | L-22 |

#### 5.1.3 Statements of work

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `labs.DraftSowVersion` | delivery_lead (`sow:write`) | `project_id`, `sow_id` or `kind`, `body`, term columns | initial: scope `submitted`/`in_review`/`accepted`; amendment: initial SOW `signed`; no open version | new `draft`; scope `accepted` (first draft); wind-down estimate via `pay.CalculateWindDown` (projection) | `LABS.SOW_VERSION_OPEN` | idempotency key | A-07, L-03 |
| `labs.EditSowDraft` | delivery_lead | `sow_version_id`, `body`, terms | `draft` | update; estimate recomputed when panel size, hours, rate or notice inputs change | `LABS.SOW_IMMUTABLE` | `updated_at` match | A-07 |
| `labs.SendSow` | delivery_lead | `sow_version_id` | §4.3 step 2 | `sent`, hash, previous superseded; phase `scoping` → `contracting` on first send; `StopClock(SLA-SOW-DRAFT)`; `labs.sow.sent` (+ `labs.project.phase_changed`) | `LABS.SOW_LINT_FAILED`, `LABS.SOW_REQUIRED_CLAUSE_MISSING`, `LABS.WIND_DOWN_ESTIMATE_REQUIRED`, `LABS.NOTICE_DAYS_BELOW_MINIMUM` (precondition) | status check | A-07, L-03 |
| `labs.CommentOnSowClause` | lab_admin, lab_project_manager, lab_signer, lab_finance, lab_security_reviewer (`sow:comment`); delivery_lead | `sow_version_id`, `clause_key`, `body`, `parent_comment_id` | version not `withdrawn` | comment; Realtime signal | — | idempotency key | L-03 |
| `labs.ResolveSowComment` | comment author, delivery_lead | `comment_id` | unresolved | `resolved_at` | — | status check | L-03 |
| `labs.RequestSowChanges` | `sow:comment` holders | `sow_version_id`, `summary` | `sent` | `changes_requested`; change-request comment; `labs.sow.changes_requested` | `LABS.SOW_NOT_SENT` | status check | L-03 |
| `labs.SignSow` | lab_signer (`sow:sign`, MFA, fresh re-auth); company signatory (staff `sow:sign`) | `sow_version_id`, `typed_name`, `signer_title`, `displayed_content_sha256` | `sent`; signer not yet signed; hash matches; lab signer belongs to the tenant or holds a guest signer invite; company signs last | signature + text row; on completion: version and lineage `signed`, phase → `panel_forming`, lab org `active`, project retention and tier copied; `labs.sow.signed`, `labs.project.phase_changed` | `LABS.REAUTH_REQUIRED` (unauthenticated), `LABS.SIGNATURE_HASH_MISMATCH` (conflict), `LABS.SIGNER_NOT_AUTHORISED` (forbidden), `LABS.COUNTERSIGN_BEFORE_LAB` (precondition) | `(sow_version_id, signer)` unique | L-03 |
| `labs.ApplySignatureEnvelopeResult` | system (Documenso ACL) | `envelope_ref`, `signer_email_sha256`, `completed_file_id`, `completed_sha256` | envelope belongs to a `sent` version; document hash equals `pdf_sha256` | signature (`documenso`); completion as `SignSow` | `LABS.ENVELOPE_HASH_MISMATCH` (alert, no signature) | `envelope_ref` + signer | L-03 |
| `labs.RecordExternalSignature` | delivery_lead + verifying staff (2p) | `sow_version_id`, `executed_copy_file_id`, signer details | executed copy hash matches `pdf_sha256` after normalisation, verified by a second staff member | signature (`lab_esign_upload`); completion as `SignSow` | `LABS.EXECUTED_COPY_MISMATCH` | file hash | A-07 |
| `labs.WithdrawSowVersion` | delivery_lead | `sow_version_id`, `reason` | `sent` or `changes_requested` | `withdrawn`; envelopes voided by job | — | status check | A-07 |
| `labs.VoidSow` | delivery_lead | `sow_id`, `reason` | no version `signed` | lineage `void` | `LABS.SOW_ALREADY_SIGNED` | status check | A-07 |

#### 5.1.4 Standards, releases and training

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `labs.DraftStandardVersion` | lab_researcher, lab_admin (`standards:write`); delivery_lead, qa_lead; Standards Author practitioner assigned to the project (v2) | `standard_id` or new `title`, `field_id`; `based_on_version_id` | no open draft or in-review version | new `draft` with copied clauses (new Standard `active`) | `LABS.STANDARD_DRAFT_OPEN` | idempotency key | L-05, A-09, E-46 |
| `labs.SaveStandardClause` / `labs.ReorderStandardClauses` / `labs.RemoveStandardClause` | as above | `clause_key`, `title`, `body`, `kind`, `applies_to_brief_types`, `draft_revision` | version `draft` | clause rows updated; `draft_revision` + 1; audit | `LABS.STANDARD_VERSION_IMMUTABLE` (conflict) | `draft_revision` | L-05, E-46 |
| `labs.CommentOnStandardClause` | `standards:write` or `standards:read` holders; staff; Standards Author | `standard_version_id`, `clause_key`, `kind`, `body` | | comment | — | idempotency key | L-05, L-13, A-09 |
| `labs.SubmitStandardVersionForApproval` | author roles | `standard_version_id`, `proposed_change_type`, `change_summary` | `draft`; every criterion has score options; clause numbers unique | `in_review`; `content_sha256`; change markers; `labs.standard_version.submitted` | `LABS.STANDARD_STRUCTURE_INVALID` | status check | L-05, A-09 |
| `labs.ApproveStandardVersion` | lab side: `standards:approve` (lab_researcher, lab_admin); platform side: qa_lead (MVP) or Standards Author (v2); legal: legal_approver for `safety_urgent` | `standard_version_id`, `decision`, `content_sha256` | `in_review`; hash equals current; approver not already recorded for this hash | approval row; `changes_requested` returns to `draft`; when lab + platform approved: `labs.standard_version.approved` | `LABS.APPROVAL_HASH_STALE` (conflict) | unique approval index | L-05, A-09 |
| `labs.PublishStandardRelease` | delivery_lead (`standards:publish`) + qa_lead (2p; not required for an `initial` release while no placement or offer exists) [+ legal_approver for `safety_urgent`] | `standard_version_id`, `change_type`, `reason_for_practitioners`, `effective_at`, `grace_ends_at`, `requires_retraining`, `refresher_training_module_id`, `recalibration_requested`, `gold_set_impact`, `second_approver_id` | §4.6 step 5 | version `scheduled`; release `published`; notices per affected engagement; `StartClock(SLA-RULE-GRACE)`; **DR** (`STD-CHANGE/<change_type>`, C3, C1 when retraining); `labs.standard_release.published`, `labs.engagement_notice.issued` × n | `LABS.APPROVALS_MISSING`, `LABS.GRACE_BELOW_MINIMUM`, `LABS.SAME_PERSON_APPROVAL`, `LABS.RETRAINING_MODULE_MISSING`, `LABS.URGENT_REQUIRES_LEGAL`, `LABS.REASON_LINT_FAILED` (precondition) | idempotency key; one release per version | A-09 |
| `labs.MakeReleaseEffective` | system (`labs.make_release_effective`) | `standard_release_id` | release `published`; `effective_at <= now` | version `live`, previous `superseded`, release `effective`; `StopClock`; `labs.standard_release.effective` | — | status check | (job) |
| `labs.WithdrawStandardRelease` | delivery_lead + qa_lead (2p) | `standard_release_id`, `withdrawal_reason` | release `published`; `now < effective_at` | release and version `withdrawn`; notices `withdrawn`; `StopClock(withdrawn)`; **DR** reversing the publish DR (`STD-CHANGE/withdraw`); `labs.standard_release.withdrawn`, `labs.engagement_notice.withdrawn` × n | `LABS.RELEASE_ALREADY_EFFECTIVE` (precondition) | status check | A-09 |
| `labs.RetireStandard` | delivery_lead | `standard_id` | §3.8 | `retired` | `LABS.STANDARD_IN_USE` | status check | A-09 |
| `labs.DraftTrainingModule` / `labs.EditTrainingModule` | delivery_lead, qa_lead (`training:write`); Standards Author (v2) | `standard_version_id`, `kind`, `title`, `lessons`, `knowledge_check`, `estimate_min_seconds`, `estimate_max_seconds` | version not `withdrawn`/`superseded`; module `draft` | draft row | — | idempotency key | A-09 |
| `labs.PublishTrainingModule` | delivery_lead, qa_lead | `training_module_id` | estimate range and cap (from 17 method) set; lessons non-empty | `published`; `content_sha256`; `labs.training_module.published` | `LABS.TRAINING_ESTIMATE_REQUIRED` (precondition) | status check | A-09, E-21 |
| `labs.RetireTrainingModule` | delivery_lead | `training_module_id` | §3.11 | `retired` | `LABS.TRAINING_IN_PROGRESS` | status check | A-09 |

#### 5.1.5 Workflow, engagements and notices

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `labs.SaveWorkflowVersion` | v1: lab_project_manager, lab_researcher (`workflow:write`) save drafts; delivery_lead activates. MVP: system seed only | `workflow_id`, `graph`, `change_note`, `activate` | flag `labs.workflow_designer` for non-system saves; §4.12 validation for activation | draft upsert or activation (previous `superseded`); in `pilot`/`production`: **DR** (`STD-CHANGE/workflow_change`, C10, C1) + `review_process` notices; `labs.workflow_version.saved` on activation | `LABS.WORKFLOW_INVALID` (precondition, errors per node), `LABS.FEATURE_DISABLED` | content hash | L-06, A-07 |
| `labs.DefineEngagement` | delivery_lead (`engagements:write`) | all term columns, `requirements`, `standard_id`, `workflow_id`, `predecessor_engagement_id`, listing slug and description | §4.8 step 1; edits only while `draft` | engagement `draft` + listing `unpublished`; `pays_less_than_predecessor` | `LABS.RATE_BELOW_PUBLISHED_METHOD`, `LABS.NOTICE_DAYS_BELOW_MINIMUM`, `LABS.SECTOR_LABEL_REQUIRED`, `LABS.CLIENT_NAME_NOT_PERMITTED`, `LABS.PROCTORING_NOT_ALLOWED`, `LABS.PROTECTED_TERMS_INCOMPLETE`, `LABS.COUNTRY_NOT_ELIGIBLE` (precondition) | `lock_version` | A-07 |
| `labs.OpenEngagement` | delivery_lead | `engagement_id` | §4.8 step 2 | `open`, listing `live`, `IndexDocument`; `labs.engagement.opened` | `LABS.LISTING_FACTS_INCOMPLETE`, `LABS.ENGAGEMENT_NOT_OPENABLE` (precondition, items listed) | status check | A-07 |
| `labs.ReviseEngagementListing` | delivery_lead | `engagement_id`, `description`, `places_count`, `closes_on`, `show_places_count`, `is_indexable` | listing not `archived`; no term column in input | update; `labs.engagement_listing.revised` | `LABS.TERMS_CHANGE_NOT_ALLOWED` | `lock_version` | A-07 |
| `labs.CloseEngagement` | delivery_lead; system | `engagement_id`, `close_reason` | `open` | `closed`; listing `closed`; `labs.engagement.closed` | — | status check | A-07 |
| `labs.DiscardEngagement` | delivery_lead | `engagement_id` | `draft`, never opened | discarded marker | — | status check | A-07 |
| `labs.RaiseEngagementRate` | delivery_lead + finance_approver (2p, `engagements:approve`) | `engagement_id`, `new_rate_minor`, `effective_at`, `apply_to_active_placements`, `reasoning`, `second_approver_id` | strictly greater; same unit and currency; status `open` or `closed` | rate updated; `rate_increase` notice; **DR** (`ENG-TERMS/rate_increase`, C3); `labs.engagement.rate_raised`, `labs.engagement_notice.issued` | `LABS.RATE_DECREASE_FORBIDDEN`, `LABS.RATE_UNIT_CHANGE_REQUIRES_NEW_ENGAGEMENT` (precondition) | idempotency key | A-07, A-08 |
| `labs.IssueEngagementNotice` | delivery_lead | `engagement_id`, `notice_type` (`hours_change`, `timeline_change`, `staffing_contact`, `general`), `title`, `what_changes`, `why`, `effective_at`, `options`, `requires_acknowledgement`, `new_end_on` | §4.10; `effective_at - now >= C2.min_change_notice_days` for `hours_change`; lint | notice; `expected_end_on` moved for `timeline_change`; **DR** (`ENG-TERMS/notice`) except `staffing_contact`/`general`; `labs.engagement_notice.issued` | `LABS.TIMELINE_SHORTENING_IS_ENDING`, `LABS.HOURS_REDUCTION_IS_PARTIAL_ENDING`, `LABS.REASON_LINT_FAILED`, `LABS.NOTICE_TOO_SHORT` (precondition) | idempotency key | A-07 |
| `labs.WithdrawEngagementNotice` | delivery_lead | `engagement_notice_id`, `reason` | `issued`; `now < effective_at`; not a `standard_release` notice (withdraw the release instead) | `withdrawn`; **DR** `ENG-TERMS/withdraw_notice` reversing the notice DR; `labs.engagement_notice.withdrawn` | `LABS.NOTICE_ALREADY_EFFECTIVE` | status check | A-07 |
| `labs.AcknowledgeEngagementNotice` | practitioner (own, `app.is_engaged_on`) | `engagement_notice_id` | notice `issued`, `requires_acknowledgement` | ack row; `labs.engagement_notice.acknowledged` | — | unique (notice, practitioner) | E-25, E-24, E-23 |

#### 5.1.6 Billing

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `labs.SetBillingAccount` | lab_finance, lab_admin (`billing:configure`); finance_preparer | entity name, address, tax ID, contacts; staff only: `contracting_entity_id`, `payment_terms_days` | | upsert; tax ID encrypted; Stripe customer sync job | — | `lock_version` | L-22 |
| `labs.RecordUsage` | system (subscribers) | `project_id`, `engagement_id`, `line_type`, `source_type`, `source_id`, `quantity`, `amount_minor` | project has a signed SOW; SOW price model bills this source | usage row | — | `uq_usage_records__source` | (subscriber) |
| `labs.AddBillingMilestone` | finance_preparer, delivery_lead | `project_id`, `line_type`, `amount_minor`, `sow_clause_key`, `reasoning` | amount equals the SOW fixed fee, or a reasoning and **DR** (`BILLING/manual_line`) when it differs | usage row (`milestone` or `manual`) | `LABS.MILESTONE_NOT_IN_SOW` | idempotency key | A-07 |
| `labs.PrepareInvoiceDraft` | system (cadence job); finance_preparer | `billing_account_id`, `period_start_on`, `period_end_on` | unallocated usage or milestones exist | invoice `draft` with aggregated lines and zero-cost rework lines | `LABS.NOTHING_TO_INVOICE` | `(billing_account_id, period)` | (job), A-07 Pay tab |
| `labs.IssueInvoice` | finance_preparer (`invoices:write`) | `invoice_id` | `draft`; lines non-empty; billing account complete; totals consistent; every line has a SOW version | `issued`, number, `due_on`, allocations; `labs.invoice.issued` | `LABS.BILLING_ACCOUNT_INCOMPLETE`, `LABS.INVOICE_TOTALS_INCONSISTENT` | status check | A-07, L-22 |
| `labs.RecordLabPayment` | system (Stripe ACL); finance_preparer (wire) | `invoice_id`, `amount_minor`, `method`, `provider_payment_ref`, `received_at` | invoice `issued` or `overdue`; currency matches; cumulative ≤ total | payment row; `amount_paid_minor`; `paid` when settled; `labs.invoice.paid` | `LABS.OVERPAYMENT` (alert, held for finance) | `provider_payment_ref` | L-22 (read) |
| `labs.MarkInvoiceOverdue` | system (daily job) | `invoice_id` | `issued`; `due_on` passed | `overdue`; `labs.invoice.overdue` | — | status check | (job) |
| `labs.VoidInvoice` | finance_approver (`invoices:approve`) | `invoice_id`, `void_reason` | no payments | `void`; Stripe void job; allocations released by a zero-sum credit note | `LABS.INVOICE_HAS_PAYMENTS` | status check | A-07 |
| `labs.IssueCreditNote` | finance_preparer drafts, finance_approver issues (2p) | `corrects_invoice_id`, lines, `reasoning` | corrected invoice `issued`, `overdue` or `paid` | `credit_note` issued; `labs.invoice.issued` (`kind = credit_note`) | — | idempotency key | A-07, L-22 |

### 5.2 Queries

Lab-facing queries never select practitioner identities or per-person time (X10, D-07); aggregates pass through `suppressSmallN` (n < 5). Queries other modules call are part of the public surface (`35` R-070: `ListDemandSchedule`, `GetLabOrgSetup`, `GetEngagementTerms` with `client_name_disclosure`).

**Practitioner data export (`35` R-125).** 13 is not in the R-125 exporter list. Its only practitioner-keyed rows are `labs.engagement_notice_acknowledgements` (§11 Q-23).

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `labs.GetOrgHome` | lab members | Needs-your-decision rows (SOW to sign, Standards awaiting lab approval from 13; pilot go/no-go from 16 `GetPilot`; delivery acceptance from 21 `ListDeliveries`; clause escalations from 16 `ListLabIssues`), account-health Ledger figures (20), projects table (phase, panel active/planned from 14 `GetPanelBuilder`, throughput and agreement from 20, next delivery from 21, spend vs budget from `GetBillingSummary`, alerts), recent activity, account team (24) | tenant; spend columns only with `billing:read` (D-82) | L-01 |
| `labs.GetScopeImpact` | lab members with `projects:write` | Pool counts and relaxations (11 `CountVerifiedPool`), ramp forecast (14 `GetPanelCapacity`), ceiling and typical minutes (20), indicative price band only if flag `labs.scope_price_band` (D-79) | tenant | L-02 |
| `labs.GetProjectScope` | lab members (`projects:read`), delivery_lead | Scope with steps, completion, review status, returned reason | tenant; staff scoped | L-02, A-07 |
| `labs.GetProject` | lab members (`projects:read`), staff | Header (phase, Standard version pill, terms chip row from engagements), phase track with dates and owners, setup checklist, pause banner with decide-by and cost note, headline figures (20), delivery schedule (21 `GetDeliverySchedule`), panel status (14, small-n suppressed churn, D-19), open issues (16), Standards changes with effective and grace dates | tenant; project-scoped memberships | L-04 |
| `labs.GetSow` | `sow:read` holders, staff | Version with clauses and plain summaries, terms, signatures (names from the companion), comments by clause, pay-share disclosure per mode (D-32), wind-down estimate with as-of | tenant | L-03 |
| `labs.GetSowDiff` | as `GetSow` | Clause-level redline between two versions | tenant | L-03 |
| `labs.GetStandardVersion` | lab (`standards:read`), staff (`content:read` scoped), engaged practitioners (`app.can_read_standard`) | Version, clauses, scoring scheme, release info (reason, effective, grace), status; writes `RecordAudit` for lab and staff readers | per audience | L-05, E-24, A-09, E-46 |
| `labs.GetStandardDiff` | as above | Per-clause added/removed/modified with the release reason, notice, effective and grace dates | as above | E-24, A-09, L-05, E-21 |
| `labs.GetPinnedStandard` | 15, 16 (system or practitioner context) | The version pinned on a brief, by `standard_version_id`, with clause anchors | `app.can_read_standard` or Referee assignment | W-01, W-05 |
| `labs.GetStandardChangeImpact` | lab `standards:write`, staff | Clauses changed, practitioners to notify (count, 14), briefs in flight on the old version (15 `GetEngagementQueue`), proposed minimum grace and resulting dates, delivery-date effect | tenant; counts only | L-05, A-09 |
| `labs.ListStandardVersions` | lab, staff | Versions with state, effective date, author role, approvals | tenant | A-09, L-05 |
| `labs.GetTrainingModule` | engaged practitioners; staff | Lessons, knowledge check (no scoring), estimate range, paid basis, version taught, "What changed" lesson when a refresher | `app.can_read_standard` | E-21, E-20 |
| `labs.GetWorkflow` | lab `projects:read`; staff; 16 (system) | Active and draft versions, validation errors, live node counts (15, 16 aggregates) | tenant | L-06, A-07 |
| `labs.GetEngagementTerms` | engaged practitioners (offer or placement), lab `projects:read`, staff, 14, 12 and 19 (system) | All term facts with Rate Lock, notice, wind-down example inputs, `wind_down_billing`, monitoring, sector (client name only if permitted), the lab org's `client_name_disclosure` (19's Record-description approval, `35` R-159), Protected, Standard name and version, review rate from the workflow. For 12 and 14 it also carries the facts they gate on and cannot invent: `lab_org_id`; `field_id` (the head of `requirements.field_ids`, the same id `DefineEngagement` prices the card against) with `sub_field_ids`; the typed `requirements` (`EngagementRequirements` v1) and its schema version; the project's `security_tier` and delivery lead; `rate_method_version_id`; and the Standard version in force. `security_tier` is null rather than a default when the project cannot be read, so a consumer refuses instead of reading "not restricted" into a gap. `places_count` is the real cap for `app_system`, the tenant, staff and a practitioner already on the engagement — D-70 withholds the number from the *public listing*, not from the system that enforces the cap (14's I-7) — and only a caller reading because the listing is live or closed sees what the listing shows; `places_count_withheld_from_listing` tells "no cap stated" apart from "withheld from the listing" | `app.is_engaged_on` / tenant / staff | E-17, E-23, A-08, L-07, L-04 |
| `labs.ListEngagementListings` | anonymous, practitioners, 14 (E-16 twin) | Live listing cards with facts, Terms chips, computed badges, filters (field, commitment, country eligibility, pay basis, length, terms), "Recently closed" toggle | public rows only | M-04, M-03, E-16 |
| `labs.GetEngagementListing` | anonymous, practitioners | Listing with facts header, description, contract summary, status variant (open, limited, closing soon, closed, paused by client), similar listings by taxonomy, `JobPosting` structured data inputs | public rows only | M-05 |
| `labs.GetPublicEngagementFacts` | anonymous, practitioners, 12 | The apply gate of one public engagement **by engagement id**: listing status (`live`/`closed`), the engagement's own status, title, `closes_on`, `closed_at` and `work_authorisation_required`, from `labs.public_engagement_facts`. `null` when the engagement has no live or closed listing, so a caller learns "not applyable" without learning whether the id exists. Nothing here is absent from a listing card; the tenant, project, rate-card, requirements and panel facts stay on `GetEngagementTerms`. **Why it exists:** 12 §5.1 gives `vetting.StartApplicationIntent` the single precondition "Target open" and that command is anonymous (12 §6.1), but this table and §8 give anonymous no read of `GetEngagementTerms`, and the `anon` column grant denies `lab_org_id`, `project_id`, `rate_card_id` and `rate_method_version_id` outright (`20261008410200_labs_create_engagements.sql:437`) — which the terms' output shape requires. E-01's audience is a visitor with no account (blueprint E-01 "Audience"), so the gate it needs is a listing read, not a terms read | public rows only | E-01, M-05 |
| `labs.ListEngagementNotices` | engaged practitioners; lab `projects:read`; staff | Notices for the engagement merged with 14's ending notices for the viewer and 24's linked tickets (disputed); viewer's acknowledgement state; lab and staff see aggregated acknowledgement counts | per audience | E-25, E-23, A-07, L-04 |
| `labs.ListProjects` | staff (`projects:read` scoped) | Code name, client (masked unless assigned, A-29), sector, phase, practitioners active, throughput vs plan, κ vs target, notice exposure (14), Standards changes in grace, pay share (20 internal metric), delivery lead, flags | staff client scope | A-06 |
| `labs.ListLeads` / `labs.GetLead` | delivery_lead | Leads with status, SLA clock, booking | staff only | A-06 ("Leads" saved view, `35` R-158) |
| `labs.ListDemandSchedule` | 14 (system) | Planned hours per field and ISO week: each live engagement's places × hours per week, attributed to its Standard's field for every week it runs, split into signed (project with a signed SOW, 14's S(w)) and pipeline (`negotiating`). The hours come from the terms, not from `sow_versions.delivery_schedule`, which carries planned batches of items and no hours. `pipeline_weighting` is `weights_not_decided` while the probability weights are open (D-38), so `pipeline_weighted_seconds` is 0 and the real unweighted hours are published as `pipeline_seconds`; engagements whose places are withheld (D-70) add no seconds and are counted in `engagements_with_unknown_places`, so a floor reads as a floor. No practitioner data | `app.is_system()` | (14 capacity forecast, A-05) |
| `labs.GetControlRoom` | staff | Obligations timeline (practitioner lane: grace dates from 13, end dates and notice deadlines from 14 `GetWindDownPlan`, pay run dates from 17 `ListPayRuns`; client lane: batches from 21, pilot decision from 16, SOW milestones), health tiles (15, 16, 20), alerts, staffing summary (14), tabs (Standards, Workflow, Quality, Pay, Notices, Deliveries per `35` R-160, Audit) | staff client scope | A-07 |
| `labs.ListInvoices` / `labs.GetInvoice` | `billing:read` holders; finance staff | Invoices with lines by type, PDF link, hosted payment link | tenant | L-22 |
| `labs.GetBillingSummary` | `billing:read` holders; staff | Spend this month, committed (SOW totals), remaining, next invoice date and amount, spend by project and month | tenant | L-22, L-01 |
| `labs.GetLabOrgSetup` | 10 (system only) | The org's own name (and `legal_name` when set), first-admin (or signer) contact captured at conversion, data region, default security tier (replaces the earlier `GetFirstAdminContact`, `35` R-070). The name is what the first-admin invitation prints, so a new tenant is addressed by name rather than as "your organisation" | `app.is_system()` | (S-01 invite) |
| `labs.ExportPractitionerData` *(integration round 2)* | 10 (exporter registry, E-49) | Read-only `34` §9.4 part for one practitioner: their engagement-notice acknowledgements (notice type, engagement listing title and sector label, `effective_at`, acknowledged at); no tenant-confidential notice text beyond what E-25 showed them (`35` R-125) | `app_system`; actor-scoped to the requesting practitioner | E-49 |

### 5.3 Events published

Envelope per `00` §9.1; `tenant_id = lab_org_id` except for leads. Events marked **new** are additions to `03_domain_model.md` §3.4 (§11 Q-2).

**Consumers column (`35` R-032, R-033, R-035).** The column is informational and regenerated from the consumers' §5.4 tables; a consumer's handler list is normative. Links that no consumer handles were struck: 20 never subscribes and is shown as "(20) reporting view `rv_…`" (catalogue `34` §6.3); 25 for A-01 tiles and 26 for search indexing are struck (A-01 reads queries; indexing is the synchronous kernel `platform.IndexDocument`); 17 is struck from `labs.project.paused` (no standby pay until D-35) and `labs.invoice.overdue` (`35` R-046). Notices that 22 previously appeared to send from 13 events (lead confirmation and internal alert, scope submitted and returned, SOW changes requested, Standard version submitted and approved, training module published, notice acknowledged, invoice paid, project paused lab confirmation, pause deadline alert) now have notification types in 22's catalogue (`22` §2.2 "Catalogue additions, integration round 2"), and the column names each type; §11 Q-24 is resolved.

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `labs.lead.submitted` | 1 | `SubmitLead` | `lead_id`, `organisation_type`, `needs[]`, `sla_clock_id` | 22 (`labs.lead_received` to the requester, `staff.lab_lead_submitted`; integration round 2) |
| `labs.lab_org.created` | 1 | `ConvertLead`, `CreateProject` (new tenant) | `lab_org_id`, `sector_label`, `source_lead_id` (null for a tenant not converted from a lead) | 10 (first admin invite), 24 (account team) |
| `labs.project.created` | 1 | `CreateProjectScope`, `ConvertLead`, `CreateProject` | `project_id`, `lab_org_id`, `origin` | 26 (`RefreshTenantSecurityProfile`, `35` R-022) |
| `labs.project_scope.submitted` **new** | 1 | `SubmitScopeForReview` | `scope_id`, `project_id`, `sla_clock_id` | 22 (`staff.scope_submitted`) |
| `labs.project_scope.returned` **new** | 1 | `ReturnScopeForChanges` | `scope_id`, `project_id` | 22 (`lab.scope_returned`; resolves `staff.scope_submitted`) |
| `labs.project.phase_changed` | 1 | every phase transition | `project_id`, `from_phase`, `to_phase`, `cause`, `phase_change_id` | 14 (wind-down plan on `winding_down`, `35` R-052), 16, 21, 26 (`RefreshTenantSecurityProfile`, R-022), 22 (resolves `lab.pause_deadline_reached`) |
| `labs.project.paused` | 1 | `PauseProject` | `project_id`, `pause_reason`, `pause_decide_by_at` | 14, 15, 22 (`lab.project_paused`) |
| `labs.project.resumed` | 1 | `ResumeProject` | `project_id`, `paused_seconds` | 15, 14, 22 (`lab.project_paused`; resolves `lab.pause_deadline_reached`) |
| `labs.project.pause_deadline_reached` **new** | 1 | pause deadline job | `project_id`, `paused_at`, `pause_decide_by_at` | 14 (A-10 ending review prompt, `35` R-052), 22 (`lab.pause_deadline_reached`, `staff.pause_deadline_reached`) |
| `labs.sow.sent` | 1 | `SendSow` | `sow_id`, `sow_version_id`, `version_no`, `content_sha256` | 13 jobs (PDF, Documenso; own); 22 (resolves `staff.scope_submitted` and `staff.sow_changes_requested`; the signature request itself is sent by the e-signature provider) |
| `labs.sow.changes_requested` **new** | 1 | `RequestSowChanges` | `sow_id`, `sow_version_id` | 22 (`staff.sow_changes_requested`) |
| `labs.sow.signed` | 1 | SOW fully executed | `sow_id`, `sow_version_id`, `project_id`, `kind` | 14 (forecast), 21 (schedule and criteria via `GetSow`) |
| `labs.standard_version.submitted` **new** | 1 | `SubmitStandardVersionForApproval` | `standard_version_id`, `standard_id`, `proposed_change_type` | 22 (`staff.standard_approval_needed`, `lab.standard_approval_needed`) |
| `labs.standard_version.approved` | 1 | both sides approved the hash | `standard_version_id`, `content_sha256` | 22 (`lab.standard_version_approved`; resolves both approval items) |
| `labs.standard_release.published` | 1 | `PublishStandardRelease` | `standard_release_id`, `standard_version_id`, `previous_version_id` (null for an initial release), `change_type`, `effective_at`, `grace_ends_at`, `engagement_ids[]`, `requires_retraining`, `recalibration_requested` | 22 (S-26 via notices); (20) reporting view `labs.rv_standard_releases` |
| `labs.standard_release.effective` | 1 | `MakeReleaseEffective` | `standard_release_id`, `standard_version_id`, `superseded_version_id` (null for an initial release), `grace_ends_at`, `engagement_ids[]` | 15 (pin new briefs, return stale reservations after grace), 16 (grandfathering), 22 (`lab.standards_change`, S-30.5) |
| `labs.standard_release.withdrawn` **new** | 1 | `WithdrawStandardRelease` | `standard_release_id`, `standard_version_id` | 15, 22 (`labs.standards_change_withdrawn`, `35` R-045); (20) reporting view `labs.rv_standard_releases` |
| `labs.training_module.published` | 1 | `PublishTrainingModule` | `training_module_id`, `standard_version_id`, `kind`, `is_required` | 22 (`labs.training_required` to placements that must take a required refresher; integration round 2); 14 struck (see note) |
| `labs.workflow_version.saved` | 1 | workflow version activated | `workflow_version_id`, `project_id`, `sample_rate_bps`, `rework_cap_rounds`, `blind_first` | 16 (review policies) |
| `labs.engagement.opened` | 1 | `OpenEngagement` | `engagement_id`, `project_id`, `listing_slug`, `field_ids[]` | 14, 19, 23 (revalidate) |
| `labs.engagement.closed` | 1 | `CloseEngagement` | `engagement_id`, `close_reason` | 14, 12, 15, 23 |
| `labs.engagement_listing.revised` **new** | 1 | `ReviseEngagementListing` | `engagement_id`, `listing_id` | — (23 struck, see note) |
| `labs.engagement.rate_raised` | 1 | `RaiseEngagementRate` | `engagement_id`, `previous_rate`, `new_rate` (money), `rate_unit`, `effective_at`, `apply_to_active_placements` | 14 (`RaisePlacementRate`, `35` R-052); (20) reporting view `staffing.rv_rate_changes` (14) |
| `labs.engagement.requirements_changed` **new** | 1 | the engagement's `requirements` (client-required checks) change | `engagement_id`, `requirement_version_no` (aggregate `engagement`) | 12 (refresh open applications' checklists, `35` R-053) |
| `labs.engagement_notice.issued` | 1 | any notice created | `engagement_notice_id`, `engagement_id`, `notice_type`, `effective_at`, `requires_acknowledgement` | 22 (fan-out to placements), 14 |
| `labs.engagement_notice.withdrawn` **new** | 1 | notice withdrawn | `engagement_notice_id`, `engagement_id` | 22 (`labs.engagement_notice_withdrawn`, `35` R-045) |
| `labs.engagement_notice.acknowledged` **new** | 1 | `AcknowledgeEngagementNotice` | `engagement_notice_id`, `subject_practitioner_id` (envelope) | 22 (resolves the practitioner's `labs.engagement_notice` item) |
| `labs.invoice.issued` | 1 | `IssueInvoice`, `IssueCreditNote` | `invoice_id`, `kind`, `total` (money), `due_on` | 13 jobs (Stripe, PDF; own), 22 (billing contacts); (20) reporting view `labs.rv_invoices` |
| `labs.invoice.overdue` **new** | 1 | overdue job | `invoice_id`, `due_on` | 22 (`labs.invoice_overdue`, `lab_billing`, `35` R-045). Not consumed by 17 (C5, `35` R-046) |
| `labs.invoice.paid` | 1 | settled | `invoice_id`, `paid_at` | (20) reporting view `labs.rv_invoices`; 22 (`lab.invoice_paid`; resolves `labs.invoice_overdue`) |
| `labs.billing_account.changed` **new** | 1 | `SetBillingAccount` | `billing_account_id`, `lock_version` | internal only: `labs.sync_billing_customer` job (no other consumer; audit) |

### 5.4 Events consumed

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `quality.pilot.decided` | 16 | `onPilotDecided` | `go` → `AdvanceProjectPhase(production)`; `stop` → `AdvanceProjectPhase(winding_down)`; `revise` → audit only | Retries with backoff; a guard failure (e.g. project paused) dead-letters with an A-07 alert, never a silent skip |
| `staffing.panel_spec.confirmed` | 14 | `onPanelSpecConfirmed` | sets `projects.panel_spec_confirmed_at` (setup checklist; guard for `pilot`) | idempotent overwrite with the earliest confirmation |
| `pay.pay_line.accepted` | 17 | `onWindDownPayLineAccepted` | only `line_type = wind_down` and only when the engagement's `wind_down_billing = 'billed_at_cost'` (D-33): `RecordUsage(wind_down, amount_minor = the accepted line amount)`, so the lab is billed what we actually pay; every other line type is ignored (`35` R-094; replaces the former `staffing.placement.ending_notice_issued` handler, whose amended and withdrawn variants are no longer a billing source) | idempotent on pay line ID and revision; retries with backoff; dead letter alerts finance_preparer |
| `delivery.batch.accepted` | 21 | `onBatchAccepted` | `RecordUsage(production_items or batch)` for per-batch or accepted-item price models | idempotent on batch ID |
| `iam.account_deletion.completed` | 10 | `labs.on_account_deleted` (registered in 10's eraser registry, integration round 2) | `platform.IsUnderLegalHold(practitioner)` first (held → receipt `held`, `35` R-122); `labs.engagement_notice_acknowledgements` rows carry only the pseudonymous `practitioner_id` (no direct identifier, `00` §8.4), so they stay until their `operational` retention ends as evidence that a C3 notice was acknowledged and are then removed by `platform.execute_retention`; `platform.RecordDeletionReceipt(kind = 'account_deletion', closure_id, module = 'labs', status = 'scheduled', scheduled_for)` | Retry; a missing receipt is reported by 10's `iam.confirm_account_erasures` (`35` R-123) |
| `work.work_session.closed` | 15 | `onWorkSessionClosed` | per-hour SOWs: `RecordUsage(production_hours, focused_seconds + credited_seconds)` keyed on `work_session_id`; `is_rework = true` → `rework_zero_cost` line when the SOW has `rework_at_our_cost`; ignores sessions with `lab_org_id` null (platform-owned sets) (`35` R-094) | idempotent on `work_session_id`; retries with backoff |
| `work.time_correction.decided` | 15 | `onTimeCorrectionDecided` | per-hour SOWs: a correcting usage row for the corrected session (positive or zero-cost, never an edit of the original row); already-invoiced usage is corrected on the next invoice or a credit note (§4.13 step 7) (`35` R-094) | idempotent on correction ID |
| `delivery.batch.rework_requested` | 21 | `onBatchReworkRequested` | records a zero-cost rework line (`rework_zero_cost`) for L-22 visibility (`35` R-041) | idempotent on batch ID and rework round |
| `delivery.batch.superseded` | 21 | `onBatchSuperseded` | an `adjustment` usage line referencing the superseded batch, released into the next invoice or a credit note (`35` R-041) | idempotent on batch ID |
| `quality.item.finalised` | 16 | `onItemFinalised` | per-item SOWs: `RecordUsage(production_items, 1)` | idempotent on item verdict version |
| `quality.lab_issue.resolved` | 16 | `onLabIssueResolved` | resolution `standard_unclear` → `clarification_request` clause comment on the live version (L-05 outline dot) | idempotent on issue ID |
| Stripe webhooks (`invoice.paid`, `invoice.payment_failed`, `charge.refunded`) | Stripe via `platform.webhook_inbox` | `stripeInvoiceAcl` | `RecordLabPayment`; failed payment → note on the invoice and 22 alert; refunds → finance task (no automatic state change) | signature verified by 26 first; replay-safe on provider event ID |
| Documenso webhooks (`document.completed`, `document.rejected`) | Documenso via `platform.webhook_inbox` | `documensoAcl` | `ApplySignatureEnvelopeResult`; rejection → change-request comment from the external signer | hash mismatch → alert, no signature |
| Cal.com webhook (`booking.created`) | Cal.com via `platform.webhook_inbox` | `calcomAcl` | `AttachLeadBooking` | unknown lead → stored, ignored |

---
## 6. Permissions and RLS policies

### 6.1 Role × action matrix

**Permissions introduced by this module** (mapped to roles in 10's `role_permissions`; staff permissions are always further limited by the grant's client scope, A-29):

| Permission | Lab roles | Staff roles |
|---|---|---|
| `org:read` | every active lab role | — |
| `org:configure` | lab_admin | delivery_lead (sector, naming), finance_approver (suspend, 2p) |
| `leads:read`, `leads:write` | — | delivery_lead |
| `projects:read` | lab_admin, lab_project_manager, lab_researcher, lab_engineer, lab_security_reviewer, lab_finance, lab_signer, lab_guest (own projects) | delivery_lead, qa_lead, supply_ops, finance_preparer, finance_approver, legal_approver, support_agent |
| `projects:write` | lab_admin, lab_project_manager, lab_researcher (scope steps only) | delivery_lead |
| `projects:pause` | lab_admin, lab_project_manager | delivery_lead |
| `projects:decide` | — | delivery_lead |
| `sow:read`, `sow:comment` | lab_admin, lab_project_manager, lab_signer, lab_finance, lab_security_reviewer | delivery_lead, legal_approver, finance_preparer, finance_approver |
| `sow:write` | — | delivery_lead |
| `sow:sign` | lab_signer (and guest signer invites from 10) | legal_approver (company signatory) |
| `standards:read` (Standard content; recipe) | lab_admin, lab_project_manager, lab_researcher, lab_engineer | via `content:read` grant: delivery_lead, qa_lead |
| `standards:write` | lab_admin, lab_researcher | delivery_lead, qa_lead |
| `standards:approve` | lab_admin, lab_researcher | qa_lead (platform side); legal_approver (urgent) |
| `standards:publish` | — | delivery_lead (actor) with qa_lead (second approver) |
| `training:write` | — | delivery_lead, qa_lead |
| `workflow:write` | lab_project_manager, lab_researcher (v1) | delivery_lead |
| `engagements:write` | — | delivery_lead |
| `engagements:approve` | — | finance_approver (rate increases) |
| `billing:read` | lab_admin, lab_finance, lab_project_manager (read) | finance_preparer, finance_approver, delivery_lead |
| `billing:configure` | lab_admin, lab_finance | finance_preparer |
| `invoices:write` | — | finance_preparer |
| `invoices:approve` | — | finance_approver |

Lab-side and public actions (`✓` allowed, `own` own rows only, `proj` only on projects in the membership's project scope, `—` not allowed):

| Action | anonymous | practitioner | lab_admin | lab_project_manager | lab_researcher | lab_engineer | lab_security_reviewer | lab_finance | lab_signer | lab_guest |
|---|---|---|---|---|---|---|---|---|---|---|
| `SubmitLead` | ✓ | ✓ | — | — | — | — | — | — | — | — |
| `GetOrgHome` | — | — | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (spend) | ✓ | proj |
| `CreateProjectScope`, `SubmitScopeForReview`, `WithdrawScope` | — | — | ✓ | ✓ | — | — | — | — | — | — |
| `SaveScopeStep` | — | — | ✓ | ✓ | ✓ | — | — | — | — | proj |
| `GetProject`, `GetWorkflow` | — | — | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | proj |
| `PauseProject`, `ResumeProject` | — | — | ✓ | ✓ | — | — | — | — | — | — |
| `GetSow`, `CommentOnSowClause`, `RequestSowChanges` | — | — | ✓ | ✓ | — | — | ✓ | ✓ | ✓ | — |
| `SignSow` | — | — | — | — | — | — | — | — | ✓ | guest signer invite only |
| `GetStandardVersion`, `GetStandardDiff` | — | own (engaged) | ✓ | ✓ | ✓ | ✓ | — (metadata only) | — | — | proj |
| `DraftStandardVersion`, clause edits, `SubmitStandardVersionForApproval` | — | Standards Author on assigned project (v2) | ✓ | — | ✓ | — | — | — | — | — |
| `ApproveStandardVersion` (lab side) | — | — | ✓ | — | ✓ | — | — | — | — | — |
| `CommentOnStandardClause` | — | Standards Author (v2) | ✓ | ✓ | ✓ | ✓ | — | — | — | proj |
| `SaveWorkflowVersion` (draft, v1) | — | — | — | ✓ | ✓ | — | — | — | — | — |
| `GetEngagementTerms` | — | own (offer or placement) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | proj |
| `ListEngagementListings`, `GetEngagementListing`, `GetPublicEngagementFacts` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `ListEngagementNotices` | — | own | ✓ (counts) | ✓ (counts) | ✓ (counts) | ✓ (counts) | ✓ (counts) | — | — | proj |
| `AcknowledgeEngagementNotice` | — | own | — | — | — | — | — | — | — | — |
| `GetTrainingModule` | — | own (engaged) | — | — | — | — | — | — | — | — |
| `ListInvoices`, `GetInvoice`, `GetBillingSummary` | — | — | ✓ | ✓ (read) | — | — | — | ✓ | — | — |
| `SetBillingAccount`, `SetProjectBillingRef` | — | — | ✓ | — | — | — | — | ✓ | — | — |
| `UpdateLabOrg` | — | — | ✓ | — | — | — | — | — | — | — |

No lab action takes a practitioner identifier as input (C20, AP12); test `labs.c20_lab_commands_have_no_practitioner_inputs` walks every command schema whose `authorize` admits `lab_member`.

Staff and system actions (`scoped` within the grant's client scope, `2p` requires a second approver, `—` not allowed):

| Action | delivery_lead | qa_lead | finance_preparer | finance_approver | legal_approver | supply_ops | support_agent | system |
|---|---|---|---|---|---|---|---|---|
| Lead commands, `ListLeads` | ✓ | — | — | — | — | — | — | `AttachLeadBooking` |
| `ConvertLead`, `CreateProject`, `ArchiveProject` | ✓ | — | — | — | — | — | — | — |
| `SuspendLabOrg` | 2p (actor) | — | — | 2p (approver) | — | — | — | — |
| `StartScopeReview`, `ReturnScopeForChanges` | scoped | — | — | — | — | — | — | — |
| `AdvanceProjectPhase` | scoped | — | — | — | — | — | — | from 16 events |
| `PauseProject`, `ResumeProject` (on instruction) | scoped | — | — | — | — | — | — | — |
| `DraftSowVersion`, `EditSowDraft`, `SendSow`, `WithdrawSowVersion`, `VoidSow` | scoped | — | — | — | — | — | — | — |
| `SignSow` (company signatory) | — | — | — | — | scoped | — | — | — |
| `RecordExternalSignature` | 2p (actor) | — | — | — | 2p (verifier) | — | — | — |
| `ApplySignatureEnvelopeResult` | — | — | — | — | — | — | — | ✓ |
| `GetStandardVersion` (content) | scoped (`content:read`) | scoped (`content:read`) | — | — | — | — | — | ✓ |
| `DraftStandardVersion`, clause edits | scoped | scoped | — | — | — | — | — | — |
| `ApproveStandardVersion` (platform side) | — | scoped | — | — | urgent only | — | — | — |
| `PublishStandardRelease`, `WithdrawStandardRelease` | 2p (actor) | 2p (approver) | — | — | 3rd approver for `safety_urgent` | — | — | — |
| `MakeReleaseEffective` | — | — | — | — | — | — | — | ✓ |
| Training module commands | scoped | scoped | — | — | — | — | — | — |
| `SaveWorkflowVersion` (activate) | scoped | — | — | — | — | — | — | seed |
| `DefineEngagement`, `OpenEngagement`, `ReviseEngagementListing`, `CloseEngagement`, `DiscardEngagement` | scoped | — | — | — | — | — | — | `CloseEngagement` (closes_on) |
| `RaiseEngagementRate` | 2p (actor) | — | — | 2p (approver) | — | — | — | — |
| `IssueEngagementNotice`, `WithdrawEngagementNotice` | scoped | — | — | — | — | — | — | internal |
| `ListProjects`, `GetControlRoom` | scoped | scoped | scoped | scoped | scoped | scoped | scoped (read) | — |
| `PrepareInvoiceDraft`, `IssueInvoice`, `AddBillingMilestone` | `AddBillingMilestone` only | — | scoped | — | — | — | — | `PrepareInvoiceDraft` |
| `VoidInvoice` | — | — | — | scoped | — | — | — | — |
| `IssueCreditNote` | — | — | 2p (drafts) | 2p (issues) | — | — | — | — |
| `RecordLabPayment` | — | — | scoped (wire) | — | — | — | — | ✓ (Stripe) |
| `MarkInvoiceOverdue`, `RecordUsage` | — | — | — | — | — | — | — | ✓ |

Separation of duties: `standard_releases.second_approver_user_id <> published_by_user_id`, and a `legal_approver_user_id` distinct from both, are table checks as well as domain checks; 18's conflict exclusions additionally exclude the version's author from being the second approver. At MVP (one founder) these two-person controls need an external approver account (`01` K4, D-73); until two eligible humans exist, `PublishStandardRelease` cannot run except for `initial` releases with no practitioners, which need no second approver.

### 6.2 RLS policies

RLS helpers used here (schema `app`, owned and migrated by 26, `stable`, `security definer`, `set search_path = ''`, reading owner tables; `35` R-086, resolves §11 Q-4):
- `app.has_lab_permission(lab_org_id uuid, permission text, project_id uuid default null)`: honours project-scoped memberships (guests, project-restricted members); replaces `app.lab_project_in_scope`.
- `app.is_engaged_on(engagement_id uuid)`: the current practitioner holds an offer (any status after `sent`) or a placement (any status) on the engagement; reads 14's tables inside the helper.
- `app.can_read_standard(standard_id uuid)`: `is_engaged_on` any engagement whose `standard_id` matches, or the practitioner holds a brief pinned to one of its versions (15), or is an assigned Referee on the project (16), or is a Standards Author assigned to the project (v2).
- `app.is_standards_author_for(standard_id uuid)` (v2): the practitioner is the Standards Author assigned to the Standard's project.

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| `labs.lab_orgs` | `lab_orgs__select__tenant` | select | authenticated | `app.has_lab_permission(id, 'org:read')` |
| | `lab_orgs__select__staff` | select | authenticated | `app.staff_can('projects:read', id)` |
| | `lab_orgs__insert__writer`, `lab_orgs__update__writer` | insert, update | writer_labs | `true` |
| | `lab_orgs__select__system` | select | app_system | `true` |
| `labs.leads` | `leads__select__staff` | select | authenticated | `app.staff_can('leads:read')` |
| | `leads__insert__writer`, `leads__update__writer` | insert, update | writer_labs | `true` |
| `labs.project_scopes`, `labs.project_scope_steps` | `<t>__select__tenant` | select | authenticated | `app.has_lab_permission(lab_org_id, 'projects:read', project_id)` |
| | `<t>__select__staff` | select | authenticated | `app.staff_can('projects:read', lab_org_id)` |
| | writer and system policies | | writer_labs, app_system | as above |
| `labs.projects` | `projects__select__tenant` | select | authenticated | `app.has_lab_permission(lab_org_id, 'projects:read', id)` |
| | `projects__select__staff` | select | authenticated | `app.staff_can('projects:read', lab_org_id)` |
| `labs.project_phase_changes` | `project_phase_changes__select__tenant` / `__staff` | select | authenticated | as `projects` |
| | `project_phase_changes__insert__writer` | insert | writer_labs | `true` (no update or delete policy; append-only trigger) |
| `labs.sows`, `labs.sow_versions`, `labs.sow_comments` | `<t>__select__tenant` | select | authenticated | `app.has_lab_permission(lab_org_id, 'sow:read')` and, for `sow_versions`, `status <> 'draft'` (drafts are staff-only) |
| | `<t>__select__staff` | select | authenticated | `app.staff_can('sow:read', lab_org_id)` |
| `labs.sow_signatures`, `labs.sow_signature_texts` | `<t>__select__tenant` / `__staff` | select | authenticated | as `sow_versions` |
| | `<t>__insert__writer` | insert | writer_labs | `true` (append-only) |
| | `sow_signature_texts__delete__retention` | delete | app_retention | `true` |
| `labs.standards`, `labs.standard_releases`, `labs.standard_version_approvals` | `<t>__select__tenant` | select | authenticated | `app.has_lab_permission(lab_org_id, 'projects:read', project_id)` (metadata: titles, versions, dates, reasons) |
| | `<t>__select__staff` | select | authenticated | `app.staff_can('projects:read', lab_org_id)` |
| | `standards__select__practitioner`, `standard_releases__select__practitioner` | select | authenticated | `app.can_read_standard(standard_id)` |
| `labs.standard_versions`, `labs.standard_clauses`, `labs.standard_clause_comments` | `<t>__select__tenant_content` | select | authenticated | `app.has_lab_permission(lab_org_id, 'standards:read', <project_id via standard>)` |
| | `<t>__select__staff_content` | select | authenticated | `app.staff_can('content:read', lab_org_id)` |
| | `standard_versions__select__practitioner`, `standard_clauses__select__practitioner` | select | authenticated | `app.can_read_standard(standard_id)` and `status in ('scheduled','live','superseded')` (drafts never reach practitioners) |
| | `standard_clauses__select__standards_author` | select | authenticated | v2: `app.is_standards_author_for(<standard of version>)` |
| `labs.training_modules` | `training_modules__select__practitioner` | select | authenticated | `status = 'published'` and `app.can_read_standard(<standard of version>)` |
| | `__select__staff` | select | authenticated | `app.staff_can('content:read', lab_org_id)` |
| `labs.workflows`, `labs.workflow_versions` | `<t>__select__tenant` / `__staff` | select | authenticated | `projects:read` / `app.staff_can('projects:read', lab_org_id)` |
| `labs.engagements` | `engagements__select__tenant` / `__staff` | select | authenticated | `projects:read` / `app.staff_can('projects:read', lab_org_id)` |
| | `engagements__select__practitioner` | select | authenticated | `app.is_engaged_on(id)` |
| | `engagements__select__public` | select | anon, authenticated | `exists (select 1 from labs.engagement_listings l where l.engagement_id = id and l.status in ('live','closed'))`, through the view `labs.public_engagement_facts` that exposes only listing facts and never `lab_org_id` or the client name unless permitted |
| `labs.engagement_listings` | `engagement_listings__select__public` | select | anon, authenticated | `status in ('live','closed')` |
| | tenant and staff | select | authenticated | `projects:read` / staff scoped |
| `labs.engagement_notices` | `engagement_notices__select__practitioner` | select | authenticated | `app.is_engaged_on(engagement_id)` |
| | tenant and staff | select | authenticated | `projects:read` / staff scoped |
| `labs.engagement_notice_acknowledgements` | `engagement_notice_acknowledgements__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| | `engagement_notice_acknowledgements__select__staff` | select | authenticated | `app.staff_can('projects:read', lab_org_id)` |
| | `engagement_notice_acknowledgements__insert__owner` | insert | authenticated | `practitioner_id = (select app.practitioner_id()) and app.is_engaged_on(<engagement of notice>)` (self-service write; no lab policy exists) |
| `labs.billing_accounts`, `labs.invoices`, `labs.invoice_lines`, `labs.invoice_payments` | `<t>__select__tenant` | select | authenticated | `app.has_lab_permission(lab_org_id, 'billing:read')` |
| | `<t>__select__staff` | select | authenticated | `app.staff_can('billing:read', lab_org_id)` |
| `labs.usage_records`, `labs.usage_allocations` | `<t>__select__staff` | select | authenticated | `app.staff_can('billing:read', lab_org_id)` (no tenant policy) |
| every table | `<t>__select__system` | select | app_system | `true` |
| every append-only table | `<t>__append_only` trigger | update, delete | all | `platform.forbid_mutation()` |

SQL sketch for the two policies that carry the most risk:

```sql
-- Recipe protection: Standard clause content (C16, L-05, L-21 content note)
alter table labs.standard_clauses enable row level security;
alter table labs.standard_clauses force row level security;

create policy standard_clauses__select__tenant_content on labs.standard_clauses
  for select to authenticated
  using ((select app.has_lab_permission(
           lab_org_id, 'standards:read',
           (select s.project_id from labs.standard_versions v
              join labs.standards s on s.id = v.standard_id and s.lab_org_id = v.lab_org_id
             where v.id = standard_version_id))));

create policy standard_clauses__select__practitioner on labs.standard_clauses
  for select to authenticated
  using (exists (select 1 from labs.standard_versions v
                  where v.id = standard_version_id
                    and v.status in ('scheduled','live','superseded')
                    and (select app.can_read_standard(v.standard_id))));

create policy standard_clauses__insert__writer on labs.standard_clauses
  for insert to writer_labs with check (true);
create policy standard_clauses__update__writer on labs.standard_clauses
  for update to writer_labs using (true);   -- trigger standard_clauses__parent_mutable blocks non-draft parents

-- Rate Lock at engagement level (C3): enforced by trigger, not by policy
create function labs.engagements__terms_locked() returns trigger language plpgsql as $$
begin
  if old.status <> 'draft' then
    if new.rate_minor < old.rate_minor
       or new.rate_unit <> old.rate_unit or new.currency <> old.currency then
      raise exception using errcode = 'P0001', message = 'LABS.RATE_DECREASE_FORBIDDEN';
    end if;
    if new.notice_days < old.notice_days or new.expected_end_on < old.expected_end_on
       or new.monitoring_policy <> old.monitoring_policy or new.sector_label <> old.sector_label
       or new.is_protected <> old.is_protected or new.standard_id <> old.standard_id then
      raise exception using errcode = 'P0001', message = 'LABS.TERMS_LOCKED';
    end if;
    if new.rate_minor > old.rate_minor and not exists (
         select 1 from labs.engagement_notices n
          where n.engagement_id = new.id and n.notice_type = 'rate_increase'
            and n.new_rate_minor = new.rate_minor and n.issued_at = now()) then
      raise exception using errcode = 'P0001', message = 'LABS.RATE_INCREASE_REQUIRES_NOTICE';
    end if;
  end if;
  return new;
end $$;
```

(`now()` is constant within a transaction, so the notice inserted by `RaiseEngagementRate` in the same transaction satisfies the last check.)

---

## 7. Background jobs and schedules

Every schedule below is a `platform.schedules` row declared in 13's `jobs.ts`, not a Cron Trigger of its own; 26's one Cron Trigger dispatches due jobs to `/api/jobs/:job` as the `system` actor (ADR-0020, which supersedes ADR-0003; `35` R-140). Each run is recorded in `platform.job_runs`. Staging runs the `environment_scope = 'all'` schedules; the money-moving and external-effect jobs (`labs.sync_invoice_to_provider`, `labs.reconcile_provider_invoices`, `labs.sync_billing_customer`, `labs.manage_sow_envelopes`) are `environment_scope = 'production'`; preview Workers run none.

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `labs.make_release_effective` | `*/5 * * * *` | `release:<id>:effective` | `MakeReleaseEffective` for every release `published` with `effective_at <= now` | Retries; a release more than 15 minutes past `effective_at` and still `published` pages the delivery lead (15 would keep pinning the old version) |
| `labs.flag_pause_deadlines` | `0 * * * *` | `pause_deadline:<project_id>:<paused_at>` | Emits `labs.project.pause_deadline_reached` for paused projects past `pause_decide_by_at` | Retries; A-01 queue item |
| `labs.close_due_engagements` | `15 0 * * *` | `close:<engagement_id>:<closes_on>` | `CloseEngagement(closes_on_reached)` when `closes_on` has passed in the engagement's zone | Retries; failure leaves the listing open with the honest "Closing …" date |
| `labs.archive_closed_listings` | `30 1 * * *` | `archive:<listing_id>` | Archives closed listings after `labs.closed_listing_redirect_days` (if set); removes from search | Retries |
| `labs.render_sow_pdf` | event `labs.sow.sent` | `sow_pdf:<sow_version_id>` | Renders the version to PDF, `RegisterUpload`, stores `pdf_sha256` | Retries; signing remains possible (hash binds to content) |
| `labs.manage_sow_envelopes` | events `labs.sow.sent` (create), version withdrawn or superseded (void) | `envelope:<sow_version_id>:<signer>` | Documenso create/void for external signers | `dependency` error surfaced on L-03 with provider status; quota exhaustion alert |
| `labs.prepare_invoice_drafts` | `0 6 1 * *` (monthly cadence) plus milestone events | `invoice_draft:<billing_account_id>:<period>` | `PrepareInvoiceDraft` per billing account with unallocated usage | Alert to finance_preparer if a draft cannot be priced (SOW unit price missing) |
| `labs.sync_invoice_to_provider` | event `labs.invoice.issued`; void events | `stripe_invoice:<invoice_id>:<action>` | Creates and finalises (or voids) the Stripe invoice, stores refs and hosted URL; renders the PDF | Exponential backoff; L-22 shows "payment link pending"; dead letter alerts finance |
| `labs.mark_overdue_invoices` | `0 7 * * *` | `overdue:<invoice_id>` | `MarkInvoiceOverdue` | Retries |
| `labs.reconcile_provider_invoices` | `0 8 * * *` | `reconcile:<date>` | Compares Stripe invoice and payment states with ours; missing payments become finance tasks, never automatic state changes | Alert on any mismatch |
| `labs.sync_billing_customer` | `SetBillingAccount` outbox (`labs.billing_account.changed`, internal) | `stripe_customer:<billing_account_id>:<lock_version>` | Creates or updates the Stripe customer | Retries |
| `labs.schedule_content_deletion` | event `labs.project.phase_changed` with `to_phase = complete` | `content_deletion:<project_id>` | Registers the project's tenant content (scope answers, Standard clause bodies, SOW drafts' comments, training content, item content via 15) with `platform.ExecuteRetention` at `complete + content_retention_days`; on execution sets `content_deleted_at` and requests the deletion certificate (L-20) | Retention failures alert Security; a certificate is never issued before all owning modules report deletion |
| `labs.expire_stale_leads` | `0 3 * * 1` | `leads:<week>` | Hands unconverted leads past `labs.lead_retention_days` to `platform.ExecuteRetention` | Retries |

SLA clocks used: `SLA-RULE-GRACE` (catalogue, C3) started by `PublishStandardRelease`, stopped by `MakeReleaseEffective` or withdrawal. Lab-facing operational clocks `SLA-LEAD-REPLY` (M-43) and `SLA-SOW-DRAFT` (L-02) are seeded by 26 in the canonical clock catalogue (`31` §9.7) with no C-ID (`35` R-136; resolves §11 Q-9).

---

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| Stripe Invoicing + ACH Direct Debit | out (invoices), in (webhooks) | `LabBillingProvider` (`upsertCustomer`, `createInvoice`, `finalise`, `void`) | customer, invoice lines (aggregated, no practitioner data), hosted URL, payment events | Provider down → invoice stays `issued`, PDF and wire details available, retries; webhooks replayed from `platform.webhook_inbox` | No fixed fee; ACH 0.8% capped at $5, cards 2.9% + 30¢, invoicing fee 0.4% (`02` row 24) |
| Documenso Cloud | out (envelopes), in (webhooks) | `ESignatureProvider` (`createEnvelope`, `voidEnvelope`, `fetchCompleted`) | rendered SOW PDF, external signer email, completed document | Down or quota reached → guest-link typed signature in app | Free: 5 documents/month; > 5 → Documenso Teams $40/month or self-hosted DocuSeal (`02` row 25) |
| Cal.com | in (webhook), embed | `SchedulingProvider` | booking UID, time | Booking embed failure → plain email reply route with the reply-by date | Free for individuals; round-robin → Teams $12/user (`02` row 26) |
| Cloudflare Turnstile | in (token verify) | `BotCheck` | token | Verification outage → accept with stricter rate limit and flag the lead for review | Free (`02` row 14) |
| 10 Identity & Access | in (actor, re-auth), out (event) | `GetActorContext`, `CheckPermission`, `RequireRecentAuth` | memberships, roles, guest signer invites | Fail closed (no permission → 403/404) | — |
| 11 Profile | sync query | `CountVerifiedPool`, `GetTaxonomy` | counts by criteria, field tree | Pool panel shows "unavailable since" | — |
| 12 Vetting | sync query | `CheckEligibility` | country eligibility | `DefineEngagement` fails closed | — |
| 14 Staffing | sync query + events | `GetStaffing`, `GetPanelCapacity`, `GetPanelBuilder`, `GetEndingNotice`, `GetWindDownPlan` | placement counts, forecasts, ending notices | Phase guards fail closed; dashboards show stale-data banners | — |
| 15 Work | events + sync query | `GetEngagementQueue`, `CountTrainingInProgress`; events `work.work_session.closed`, `work.time_correction.decided` | in-flight brief counts, training in progress, billable session seconds (`35` R-094) | Impact panel shows "unavailable"; release publish still allowed (counts are informative) | — |
| 16 Quality | events + sync query | `GetPilot`, `ListLabIssues` | pilot decisions, lab issues | Event retries; A-07 alert on dead letter | — |
| 17 Pay | sync query + event | `GetRateCard` (`35` R-100), `CalculateWindDown` (`mode = 'projection'` or `'example'`, R-103); event `pay.pay_line.accepted` (`wind_down` lines only, R-094) | rate card amounts, wind-down estimate, wind-down amount owed | Fail closed: no engagement without a valid rate; no SOW sent without an estimate | — |
| 18 Standing | kernel command | `RecordDecision` | DRs for releases, notices, rate raises, phase changes, pauses | Transaction rolls back if the DR cannot be written | — |
| 20 Open Ledger | sync query | `GetLedgerFigure` | figures with definition, as-of, n | Figure shows "unavailable" with as-of; never a hand-typed number | — |
| 21 Delivery | events + sync query | `ListDeliveries`, `GetDeliverySchedule`; events `delivery.batch.accepted`, `.rework_requested`, `.superseded` (`35` R-041) | batch status, rework and supersession | `complete` guard fails closed | — |
| 22 Communications | events (CF) | — | notices, invoices, SOW emails | 22 retries; notices remain on E-25 regardless of email | Resend Free 100/day: a release notice to a large panel plus pay emails can exceed it; Pro $20/month when any day needs > 80 sends (`02` row 9) |
| 23 Content | events | — | listing revalidation | Stale page until revalidation; SSR fallback reads live rows | — |
| 25 Ops | sync query | `GetCommitmentParameter` | C2, C3 parameters | Fail closed (guard cannot evaluate → precondition error) | — |
| 26 Platform | kernel | `RecordAudit`, clocks, `RegisterUpload`, `IndexDocument`, `ExecuteRetention`, `IssueSignedUrl` | audit rows, files, search, retention | Transaction rolls back | Supabase Storage Free 1 GB (SOW PDFs and invoices are small) |

---
## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| M-03 | Field landing (template) | MVP (3 fields) | contributes (23 primary): open listing cards for the field | `ListEngagementListings` | — |
| M-04 | Open briefs board | MVP | primary | `ListEngagementListings` (filters, counts, computed badges; 14 for places left) | — (notify is 14's M-19) |
| M-05 | Engagement listing | MVP | primary | `GetEngagementListing` (facts from the engagement row, status variants, similar listings) | — (Apply starts 12's `StartApplication`) |
| M-43 | Scope a project (lead form) | MVP | primary | — | `SubmitLead` |
| E-16 | Briefs board (signed in) | MVP | contributes (14 primary): listing cards | `ListEngagementListings` | — |
| E-17 | Engagement offer | MVP | contributes (14 primary): facts, Standard name and version, review terms, monitoring, sector | `GetEngagementTerms`, `GetStandardVersion` (header only) | — |
| E-20 | Engagement onboarding wizard | MVP | contributes (14 primary): Standards training step | `GetTrainingModule` | — |
| E-21 | Standards training module | MVP | primary (content); 15 owns progress and the Work log | `GetTrainingModule`, `GetStandardVersion`, `GetStandardDiff` ("What changed" lesson) | — (15 `StartTrainingModule`, `CompleteTrainingModule`) |
| E-23 | Engagement overview | MVP | contributes (15 primary): facts header, Standard in force, recent notices, terms rail | `GetEngagementTerms`, `ListEngagementNotices`, `GetStandardVersion` | `AcknowledgeEngagementNotice` |
| E-24 | Standards and guidelines viewer | MVP | primary | `GetStandardVersion`, `GetStandardDiff` | `AcknowledgeEngagementNotice` |
| E-25 | Engagement changelog and notices | MVP | primary | `ListEngagementNotices` (merged with 14 ending notices and 24 linked tickets) | `AcknowledgeEngagementNotice` |
| E-46 | Standards authoring (level-gated) | v2 | primary | `ListStandardVersions`, `GetStandardVersion`, `GetStandardDiff`, `GetStandardChangeImpact` | `DraftStandardVersion`, `SaveStandardClause`, `CommentOnStandardClause`, `SubmitStandardVersionForApproval`, `ApproveStandardVersion` (platform side) |
| W-01 | Workspace standards panel | MVP | contributes (15 primary) | `GetPinnedStandard` | — |
| W-05 | Referee review mode | MVP | contributes (16 primary): clause list for citations | `GetPinnedStandard` | — |
| L-01 | Organisation home | MVP | primary (composite); v1: "Action needed" row for Record descriptions awaiting lab approval (19, `35` R-159) | `GetOrgHome`, `GetBillingSummary` (Finance only, D-82) | `CreateProjectScope` |
| L-02 | Scoping wizard | MVP | primary | `GetProjectScope`, `GetScopeImpact` | `CreateProjectScope`, `SaveScopeStep`, `SubmitScopeForReview`, `WithdrawScope` |
| L-03 | SOW and approval | MVP | primary | `GetSow`, `GetSowDiff` | `CommentOnSowClause`, `ResolveSowComment`, `RequestSowChanges`, `SignSow` |
| L-04 | Project overview | MVP | primary (composite); v1: "Record descriptions" panel backed by 19's `ApproveRecordDescription` (`35` R-159) | `GetProject`, `GetEngagementTerms`, `ListEngagementNotices` | `PauseProject`, `ResumeProject` |
| L-05 | Standards editor | MVP | primary | `ListStandardVersions`, `GetStandardVersion`, `GetStandardDiff`, `GetStandardChangeImpact` | `DraftStandardVersion`, `SaveStandardClause`, `ReorderStandardClauses`, `RemoveStandardClause`, `CommentOnStandardClause`, `SubmitStandardVersionForApproval`, `ApproveStandardVersion` (lab side) |
| L-06 | Workflow designer | v1 (MVP read-only) | primary | `GetWorkflow` | `SaveWorkflowVersion` (v1, flag `labs.workflow_designer`) |
| L-07 | Panel builder | MVP | contributes (14 primary): practitioner terms box, scope fields carried over | `GetEngagementTerms`, `GetProjectScope` | — |
| L-10 | Pilot / calibration batch | MVP | contributes (16 primary): exit criteria from the SOW, phase effect of the decision | `GetSow` | — (16 `DecidePilot`; 13 consumes `quality.pilot.decided`) |
| L-19 | Audit log | MVP | contributes (26 primary): recipe reads and every 13 command appear as audit rows | — | — (`RecordAudit` from 13 commands and Standard reads) |
| L-22 | Billing and invoices | MVP | primary | `ListInvoices`, `GetInvoice`, `GetBillingSummary` | `SetBillingAccount`, `SetProjectBillingRef` (pay via Stripe hosted page) |
| A-06 | Projects list (with the "Leads" saved view, `35` R-158) | MVP | primary | `ListProjects`, `ListLeads`, `GetLead` | `CreateProject`, `ConvertLead`, `RecordLeadContact`, `QualifyLead`, `DisqualifyLead`, `ArchiveProject`, `StartScopeReview` |
| A-07 | Project control room (tabs include "Deliveries": 21's `ListDeliveries` and its prepare, release and supersede commands, `35` R-160) | MVP | primary (composite) | `GetControlRoom`, `GetProject`, `GetProjectScope`, `GetSow`, `GetWorkflow`, `ListEngagementNotices`, 21 `ListDeliveries` | `ReturnScopeForChanges`, `DraftSowVersion`, `EditSowDraft`, `SendSow`, `WithdrawSowVersion`, `RecordExternalSignature`, `AdvanceProjectPhase`, `PauseProject`, `ResumeProject`, `DefineEngagement`, `OpenEngagement`, `ReviseEngagementListing`, `CloseEngagement`, `RaiseEngagementRate`, `IssueEngagementNotice`, `WithdrawEngagementNotice`, `SaveWorkflowVersion` (activate), `AddBillingMilestone`, `IssueInvoice`, `VoidInvoice`, `IssueCreditNote` |
| A-08 | Staffing and offers | MVP | contributes (14 primary): requirement bar, rate and terms, pays-less input | `GetEngagementTerms` | — |
| A-09 | Standards release manager | MVP | primary | `ListStandardVersions`, `GetStandardDiff`, `GetStandardChangeImpact`, `GetTrainingModule` | `ApproveStandardVersion` (platform side), `PublishStandardRelease`, `WithdrawStandardRelease`, `DraftTrainingModule`, `PublishTrainingModule`, `RetireTrainingModule`, `RetireStandard` |
| A-10 | Engagement wind-down planner | MVP | contributes (14 primary): lab-side ending terms and wind-down billing from the SOW, pause deadline | `GetSow`, `GetProject` | — |

---

## 10. Invariants and edge cases

### 10.1 Invariants

Test IDs use the canonical `<owner>.<segments>` form (`35` R-146, ADR-0027); the former `labs_…` spellings are renamed in place.

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| L1 | A Standard version is immutable from `scheduled`; its `content_sha256` equals the hash of its clauses (C3 Rule Lock) | DB triggers `standard_versions__immutable_after_review`, `standard_clauses__parent_mutable`; domain hash check | `labs.c3_scheduled_version_is_immutable_for_every_role` |
| L2 | No release becomes `published` with `effective_at` earlier than `published_at + C3.min_grace_days.<change_type>`, except `initial` with no placements or offers, and `safety_urgent` with Legal approval | Domain guard in `PublishStandardRelease`; `min_grace_days_applied` stored | `labs.c3_release_rejects_grace_below_minimum`, `labs.c3_urgent_release_requires_three_people` |
| L3 | At most one `live`, one `scheduled` and one open (`draft`/`in_review`) version per Standard | Partial unique indexes | `labs.standard_single_live_version` |
| L4 | Approvals count only for the version's current `content_sha256`, one lab side and one platform side, from different people | Domain + unique index on approvals | `labs.c3_approval_invalidated_by_content_change` |
| L5 | A release that requires retraining references a `published` refresher module for the new version (C1) | Domain guard | `labs.c1_retraining_release_requires_published_module` |
| L6 | Withdrawal is possible only before `effective_at`; after that, change is a new release | Domain guard + status trigger | `labs.c3_release_not_withdrawable_after_effect` |
| L7 | An engagement's `rate_minor` never decreases; unit and currency are fixed after `draft`; every increase has a same-transaction `rate_increase` notice and a DR (C3, mirrors X1) | Trigger `engagements__terms_locked`; domain `RaiseEngagementRate` | `labs.c3_engagement_rate_cannot_decrease_any_role`, `labs.c3_rate_increase_requires_notice` |
| L8 | `notice_days` is at least the C2 minimum for the engagement's length and never decreases after `draft`; `expected_end_on` only moves later through a notice | Domain guard + trigger | `labs.c2_notice_days_minimum_by_length`, `labs.c2_end_date_only_extends` |
| L9 | No listing is `live` without rate, hours, length, notice, eligibility, monitoring policy and sector label; proctoring appears in the facts header before Apply (C9, C13, M-05) | Domain guard in `OpenEngagement`; facts are read from the engagement, never copied | `labs.c13_listing_requires_sector`, `labs.c9_proctoring_requires_flag_and_scope` |
| L10 | A client name reaches practitioners only when the lab org is `permitted` with a stored permission file (C13, D-74) | Check constraint + domain + public view | `labs.c13_client_name_requires_permission_file` |
| L11 | A SOW version is immutable from `sent`; every signature's `signed_content_sha256` equals the version hash; the lineage is `signed` only with all required lab signatures and the countersignature | Triggers `sow_versions__immutable_after_draft`, `sow_signatures__hash_matches_version`; domain completion check | `labs.sow_signature_binds_to_hash`, `labs.sow_signed_requires_all_parties` |
| L12 | No SOW is sent without a computed wind-down estimate and the practitioner notice terms (C2 lab-side cost) | Domain guard in `SendSow` | `labs.c2_sow_requires_wind_down_estimate` |
| L13 | Project phase changes follow §3.4 only; each change has an append-only row; `winding_down`, `complete`, pause and resume carry a DR | Trigger `projects__phase_transition_guard`; check on `project_phase_changes` | `labs.project_phase_transitions_exhaustive`, `labs.phase_change_dr_required` |
| L14 | Entering `winding_down` never ends a placement by itself; endings go through 14 with notice or wind-down pay (C2, X8) | Module boundary: 13 has no write path to `staffing.*`; event only | `labs.c2_wind_down_phase_does_not_end_placements` |
| L15 | A pause always has a decide-by date, and the deadline produces an event and a human task, never an automatic ending (D-03, AP4) | Check constraint + job | `labs.c2_pause_deadline_alert_fires` |
| L16 | Lab-facing rows and read models never contain practitioner identifiers, per-person time or per-person amounts (X10, C20, D-07) | Schema (no such columns in lab-visible tables; acknowledgements and usage have no tenant policy); read-model contract tests | `labs.x10_lab_read_models_have_no_identifiers` |
| L17 | No lab-actor command accepts a practitioner identifier (AP12) | Command schema test | `labs.c20_lab_commands_have_no_practitioner_inputs` |
| L18 | Each usage record is billed at most once; invoice numbers are gapless per contracting entity; issued invoices never change except status and payment fields | Unique `usage_allocations.usage_record_id`; counter row lock; trigger `invoices__immutable_after_issue` | `labs.usage_billed_once`, `labs.invoice_numbers_gapless`, `labs.invoice_immutable_after_issue` |
| L19 | Practitioner pay never depends on invoice status (C5, D-31) | Module-graph test: 17 subscribes to no `labs.invoice.*` event and calls no billing query | `pay.c5.pay_independent_of_invoice` (one test owned by 17; 13 cites it, per `35` R-120) |
| L20 | Every child row's tenant equals its parent's (C16) | Composite FKs `(lab_org_id, parent_id)`; cross-tenant denial tests per table | `labs.c16_cross_tenant_denial_<table>` |
| L21 | Every lab or staff read of Standard content writes an audit event (recipe access, L-19) | `GetStandardVersion`, `GetStandardDiff`, `GetPinnedStandard` (non-practitioner actors) call `RecordAudit` | `labs.c16_standard_read_is_audited` |
| L22 | An active workflow version has a challenge path to a different Referee, field-locked Referee nodes and a rework cap within `quality.rework_cap_rounds` (C10, C1) | Validation in `SaveWorkflowVersion`; `is_valid` required for activation | `labs.c10_workflow_requires_challenge_path`, `labs.c10_referee_node_field_lock` |
| L23 | Training modules always carry an estimate range and a cap; there is no unpaid flag (C1) | Not-null columns + publish guard | `labs.c1_training_module_requires_estimate` |
| L24 | An engagement's rate is at or above the published rate card for its brief type, field and level (C17) | Domain guard with `pay.GetRateCard` (`35` R-100) | `labs.c17_engagement_rate_at_or_above_rate_card` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| Two co-editors change the same scope step at once | Second save returns `conflict` with the newer answers; the editor merges; nothing is overwritten | L-02 co-editing, `00` §8.5 |
| Lab uploads an example item before accepting the DPA | Upload refused with `LABS.DPA_REQUIRED`; the step shows a lock and the DPA link | L-02 Q2 |
| Quality target above the measured ceiling | Advisory note in the wizard and a scoping-call topic; not an error | L-02 step 5, D-60 |
| Signer views v3 while v4 is sent | `SignSow` with v3's hash returns `conflict` and opens v4 with the redline | L-03 |
| Lab signs but our countersignature is pending | Version stays `sent` with "Countersignature pending"; phase moves to `panel_forming` on countersignature (normally same day). Deviation from L-03 "Sign → Panel forming" stated in the UI | L-03 |
| External counsel must sign | Guest signer invite (10) with typed signature, or Documenso envelope; access logged in L-19 | L-03 edge |
| Documenso free quota exhausted | Envelope job fails `dependency`; delivery lead switches the signer to a guest link; paid trigger recorded | `02` row 25 |
| Wind-down estimate cannot be computed (17 down or inputs missing) | Draft saved; `SendSow` blocked with `LABS.WIND_DOWN_ESTIMATE_REQUIRED` | C2, AP11 |
| Lab wants an immediate Standard change | Only `clarification` with the minimum grace (which may be 0 days but still sends notice), or `safety_urgent` with Legal; anything else shows the earliest effective date | A-09 states |
| Release published, then found wrong before effect | `WithdrawStandardRelease` (2p); notices marked superseded with the reason on E-25 | E-25 superseded state |
| Release becomes effective while a practitioner has a brief open on the old version | Brief keeps its pin; may be submitted until `grace_ends_at`; judged under the old version (X2) | C3, A-09 grandfathering |
| First Standard version before any practitioner exists | `initial` release, effective immediately, no notice, no second approver | §4.6 |
| Pilot result `revise` | No phase change; L-05 draft with clause pre-selected; new pilot round in 16 | L-10 |
| Pilot result `stop` | Phase → `winding_down`; open engagements closed; 14 plans endings; pilot pay and notice per SOW (C1, C2) | L-10 exits |
| Client pause exceeds the decide-by date | Event and human task; banner on L-04/A-07/E-23 with the date; no automatic ending; standby pay per D-35 | D-03, A-07 |
| Project paused while a release is scheduled | Release still becomes effective on its date (notice was given); 15 issues no briefs while paused | C3 |
| Rate cut requested for the same work | Rejected; a new engagement with `predecessor_engagement_id` whose offers carry the "pays less" label | C3, A-08 |
| Client scope cut reduces hours | Above `C2.hours_reduction_threshold_bps`: 14 `ReducePlacementHours` (partial ending with wind-down on lost hours); below: `hours_change` notice with minimum notice | D-03, E-25 |
| Expected end date brought forward | `IssueEngagementNotice` rejects (`LABS.TIMELINE_SHORTENING_IS_ENDING`); 14 ending notices instead | C2 |
| Engagement listing reached after close | Read-only page "This brief closed on …" with similar listings and notify; kept (D-70) or redirected after the parameter's days (M-05) | M-05, D-70 |
| Client objects to public "places left" | `show_places_count = false`: "Limited intake" without a number | D-70, M-05 Q1 |
| Same work offered in several countries | One engagement with several `eligible_country_codes` renders one card | M-04 |
| Proctored engagement requested at MVP | Rejected while flag `labs.proctored_engagements` is off (D-72 default no) | D-72 |
| Lab changes its sector label while engagements are open | New engagements use the new label; open engagements keep the label stated at the start (C13) | C13 |
| Invoice overdue | Banner on L-22 with contact; no effect on practitioner pay or work | L-22, C5, D-31 |
| Wind-down line for one practitioner | Line shows the amount with `practitioner_count_band = fewer_than_5`; no name or per-person breakdown | L-22, D-19 |
| Lab disputes an issued invoice | Credit note (2p) or re-issue; issued invoices never edited | `00` §8 |
| Project completes | Content deletion scheduled at `complete + content_retention_days`; metadata kept with "content deleted on …"; deletion certificate on L-20 | C16, L-20, `00` §8.3 |
| Lead submitted twice | Returns the existing ref and contact; no second clock | M-43 |
| Practitioner fills the lab lead form | Early fork to M-02; if submitted, disqualified as `practitioner_misrouted` with a routing email | M-43 |

### 10.3 Parameters (N values) read by this module

All read through `getParameter(key, at)` (`00` §12.3); C-prefixed values live in 25's `ops.commitment_parameters`.

| Key | Meaning | Blueprint recommendation |
|---|---|---|
| `C3.min_grace_days.clarification`, `.criterion_change`, `.threshold_change`, `.scope_change`, `.safety_urgent` | Minimum days between publish and effect, per change type (unit set in the `SLA-RULE-GRACE` definition) | 3 bd minor, 7 days threshold change; urgent 0 with Legal (A-09, D-44) |
| `labs.old_version_overlap_days` | Default `grace_ends_at - effective_at` | none stated (proposal: 7 days) |
| `C2.min_notice_days.long`, `C2.min_notice_days.short`, `C2.long_engagement_threshold_days` | Minimum engagement notice days by length | ≥ 7 days for engagements over 4 weeks (D-39) |
| `C2.max_pause_business_days` | Pause decide-by | 10 bd (D-03) |
| `C2.hours_reduction_threshold_bps`, `C2.min_change_notice_days` | Hours reduction treated as a partial ending; minimum notice for other changes | "published threshold" (D-03) |
| `labs.sow_draft_business_days`, `labs.lead_response_business_days` | Proposed lab-facing clocks | 2 bd (L-02, M-43) |
| `labs.signature_reauth_max_age_seconds` | Re-auth freshness for signing | none stated (proposal: 300) |
| `labs.listing_new_days`, `labs.listing_closing_soon_days`, `labs.closed_listing_redirect_days` | Listing badges and closed-page policy | 7, 5, null (D-70) or 30 (M-05) |
| `labs.default_content_retention_days`, `platform.contract_records_retention_years` (26; replaces `labs.contract_retention_years`, `35` R-129), `labs.finance_retention_years`, `labs.lead_retention_days` | Retention | D-08 (Legal) |
| `labs.default_payment_terms_days` | Invoice terms | none stated |
| `quality.rework_cap_rounds` (16) | Workflow validation | 2 (L-06), D-48 |

---

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-1 | `03` lists Standard version states `draft`, `in_review`, `scheduled`, `live`, `superseded`. A scheduled release can be withdrawn before effect (E-25 "superseded … withdrawn with reason"), which needs a terminal state | E-25, A-09, `03` §3.4 | Add `withdrawn` to `standard_versions.status` and update `03` §3.4. **Resolved by `35` R-011** (`withdrawn` is terminal, from `scheduled` only). | No |
| Q-2 | New events not in `03` §3.4: `labs.project_scope.submitted`, `labs.project_scope.returned`, `labs.project.pause_deadline_reached`, `labs.sow.changes_requested`, `labs.standard_version.submitted`, `labs.standard_release.withdrawn`, `labs.engagement_listing.revised`, `labs.engagement_notice.withdrawn`, `labs.engagement_notice.acknowledged`, `labs.invoice.overdue`, `labs.billing_account.changed` (internal) | `03` §3.4, `31` | Add to `03` and to the merged catalogue in `31`. **Resolved by `35` R-031** (`31` §3 is the registry, regenerated from code) and R-024. | No |
| Q-3 | Consumer gaps in 14: `03` §3.5 does not list `labs.engagement.rate_raised` (raise placement rates), `labs.project.phase_changed` (wind-down planning on `winding_down`), `labs.project.pause_deadline_reached`; 13 would also consume `staffing.placement.ending_notice_amended` for wind-down billing | `03` §3.5, A-10, C2, C3 | Add these to 14's consumes list; until then a rate raise applies to new offers only and the notice says so. **Resolved by `35` R-052** (14 consumes all three) and **R-094** (wind-down billed from `pay.pay_line.accepted`, so 13 no longer consumes ending notices). | Yes (C3 rate raise for active placements; C2 wind-down after pilot stop) |
| Q-4 | RLS helpers needed beyond `00` §5.3: `app.is_engaged_on(engagement_id)`, `app.can_read_standard(standard_id)`, and a project-scoped overload of `app.has_lab_permission` for guests and project-restricted members | `00` §5.3, L-21, E-24 | Add to `00` §5.3; helpers owned by 26 and read 14/15/16 tables as `security definer`. **Resolved by `35` R-086** (helpers in `app`, owned by 26; `has_lab_permission` gains `project_id default null`). | Yes |
| Q-5 | Reason-code families used here are not in 18's list: `STD-CHANGE` (per change type, `withdraw`, `workflow_change`), `ENG-TERMS` (`client_pause`, `client_resume`, `rate_increase`, `notice`), `BILLING/manual_line`; `ENG-END` gains `project_wind_down`, `project_complete` | `07` §0.6, `18` | Register in `standing.reason_codes` with practitioner labels. **Resolved by `35` R-112** (families seeded as data in `standing.reason_code_families`). | Yes |
| Q-6 | Closed listings: M-05 says stay live 30 days then 301 to M-03; D-70 recommends keeping closed briefs as read-only pages | M-05, D-70 | Parameter `labs.closed_listing_redirect_days`, default null (keep), per D-70 | No |
| Q-7 | 17 must expose `CalculateWindDown` in projection mode (panel size, expected hours, planned rate, shortfall) for the SOW "Ending early" clause; `03` defines it per ending notice only | L-03, C2, D-27 | Add a projection input variant in 17; result labelled "estimate at planned panel size". **Resolved by `35` R-103** (`mode = projection` and `example`). | Yes (SOW is MVP) |
| Q-8 | Who pays wind-down pay: billed at cost or absorbed? Pay-share disclosure: value, band or Ledger-only? | D-33, D-32, L-03, L-22 | Model both (`wind_down_billing`, `pay_share_disclosure`); ship with `absorbed` and `not_shown` until Finance decides, and the SOW shows whichever is true. Wind-down part **resolved by `35` R-104** (`labs.engagements.wind_down_billing`, default `absorbed`); pay-share disclosure stays with D-32. | Yes |
| Q-9 | Lab-facing promise clocks are not in the Ops §0.4 catalogue: lead reply (M-43 "by [date]") and SOW draft (L-02 "within 2 business days") | M-43, L-02, Ops §0.4 | Add `SLA-LEAD-REPLY` and `SLA-SOW-DRAFT` to the catalogue as non-commitment clocks (like `SLA-SUPPORT-HUMAN`) **Resolved by `35` R-136** (both seeded as operational clocks in `31` §9.7). | No |
| Q-10 | Hourly lab billing needs `logged_seconds` and `is_rework` in `work.brief.submitted`, or a 15 billing query; retiring a training module needs a 15 count of in-progress training | `03` §3.6, L-22 | Add both fields to the event payload (facts only, no PII) and a `work.CountTrainingInProgress` query. **Resolved by `35` R-094** (hours from `work.work_session.closed` and `work.time_correction.decided`, not `work.brief.submitted`) and **R-070** (`work.CountTrainingInProgress`). | No (per-item SOWs need neither) |
| Q-11 | E-25 "I don't agree with this change" opens a thread; for terms changes the blueprint routes it "to the Standing centre" | E-25, D-53 | A 24 ticket linked to the notice (24 `ticket_links` gains link type `engagement_notice`); escalation to the Practitioner Advocate; 18 is involved only if a decision about the practitioner follows. **Resolved by `35` R-161** (`ticket_links.link_type` gains `engagement_notice`). | No |
| Q-12 | No Ledger metric measures Rule Lock compliance; E-24 says "C3 Ledger metric: target zero unannounced" | E-24, C3, C6, M §0.6 | Define `LG-RULE-GRACE` (share of releases with at least the minimum grace; count of urgent releases) and internal `LG-PAY-SHARE` for A-06. **Resolved by `35` R-029** and R-016 (`LG-RULE-GRACE`, `LG-PAY-SHARE` registered). | No |
| Q-13 | Minimum grace: one value or by change category? Who chooses the version during grace? Can labs publish directly? | D-44, L-05, A-09, E-24 | By category (parameters above); practitioners do not choose: the pin at reservation decides (X2), with `grace_ends_at` for old pins; labs draft and approve, never publish. Default adopted per `35` R-166 (D-44). | Yes |
| Q-14 | Maximum pause before wind-down, and whether paused time is paid standby | D-03, D-35, A-07 | 10 bd decide-by as a parameter; standby is 17's rule reading `labs.project.paused`. Default adopted per `35` R-166 (D-03); 17 does not subscribe to `labs.project.paused` until D-35 decides standby pay (`35` R-046). | Yes |
| Q-15 | Proctored engagements at MVP | D-72, M-05, C9 | Flag off by default; schema supports disclosure in the facts header. Default adopted per `35` R-166 (D-72). | Yes (copy) |
| Q-16 | Client naming at offer stage and on listings | D-74, C13, E-17 | Sector only unless written permission is stored on the lab org. Default adopted per `35` R-166 (D-74). | Yes (copy) |
| Q-17 | Indicative price band in L-02 and SOW turnaround copy | D-79, L-02 | Behind flag `labs.scope_price_band`, off at MVP | No |
| Q-18 | Who writes training at MVP, and are refreshers for minor changes paid? | D-45, E-21 | Delivery lead or QA lead at MVP; every required refresher is paid (C1), and the schema has no unpaid option | No |
| Q-19 | Leads have no ops page in the blueprint | M-43, A-06 | A "Leads" saved view on A-06 using `ListLeads`; promote to its own page if volume grows. **Resolved by `35` R-158** (A-06 "Leads" saved view). | No |
| Q-20 | Countersignature: L-03 moves the phase on the lab's signature; contracts normally need our signature too | L-03 | Phase moves on full execution; company signatory countersigns the same day; page shows "Countersignature pending". Default adopted per `35` R-166. | No |
| Q-21 | Spend on L-01 visible to all lab roles or Finance only? | D-82, L-01 Q1 | Finance and admin (`billing:read`); PM sees it read-only on L-22 only. Default adopted per `35` R-166 (D-82). | No |
| Q-22 | Separation of duties for releases and rate raises with one founder | D-73, `01` K4, Ops §0.5 | External approver account (contracted QA reviewer) before the first non-initial release; A-27 keeps C3 copy pre-live until two eligible humans exist. **Resolved by `35` R-087** (external contracted staff accounts; `ops.signoff_min_distinct_people = 2`; D-73 owns go-live). | Yes (C3 claim) |
| Q-23 | `35` R-125 lists the modules that implement `ExportPractitionerData`; 13 is not among them, but `labs.engagement_notice_acknowledgements` is keyed by `practitioner_id` (practitioner-private, C20) and is not in any eraser or exporter path | `35` R-123, R-125, `34` §9.4, E-49 | **Resolved in integration round 2:** 13 joins both registries: `labs.ExportPractitionerData` (§5.2) returns the practitioner's acknowledgements, and the registered eraser `labs.on_account_deleted` (§5.4) checks `platform.IsUnderLegalHold`, keeps the pseudonymous rows until their `operational` retention ends (no direct identifier, `00` §8.4) and writes a `scheduled` deletion receipt (`10` §4.8 registries, `34` §5 and §9.4, `31` §3) | No |
| Q-24 | Under `35` R-032 and R-034, 22 links from 13 events without a catalogue type were struck: lead confirmation and internal alert, scope submitted and returned, SOW changes requested, Standard version submitted and approved, training module published, notice acknowledged (resolve "Action needed"), invoice paid, project paused (lab confirmation), pause deadline reached (lab admin and delivery lead alert) | `35` R-034, `22` catalogue, M-43, L-02, L-03, A-09 | **Resolved in integration round 2:** 22 adds `labs.lead_received`, `staff.lab_lead_submitted`, `staff.scope_submitted`, `lab.scope_returned`, `staff.sow_changes_requested`, `staff.standard_approval_needed`, `lab.standard_approval_needed`, `lab.standard_version_approved`, `labs.training_required`, `lab.invoice_paid`, `lab.project_paused`, `lab.pause_deadline_reached` and `staff.pause_deadline_reached` (all MVP), and `labs.engagement_notice.acknowledged` resolves the practitioner's `labs.engagement_notice` item (`22` §2.2); `labs.sow.sent` needs no type (the e-signature provider sends the signing request) | No |
| Q-25 | Nothing stores or publishes whether an engagement requires a background check, and three modules are already written around it. `11` §3.6's `required` transition is guarded on "Engagement requires a check" and `11` §0 scopes background checks to "client-required engagements (E-10, v1)", while this module's integration row has them "Client-paid per check; ADR when E-10 is scheduled" (`02` row 34, D-20). Measured: the string appears in no document and no migration. `profile.on_offer_accepted` returns unless the `staffing.offer.accepted` payload carries `requires_background_check: true`, which 14 never sends, so `RequireBackgroundCheck` has never run and `profile.background_check.required` — which 14 itself subscribes to for the onboarding step — is never emitted; and `vetting`'s checklist hard-codes `backgroundCheckRequired: false`, so no application ever gets a background-check step. Each of the three is inert in the safe direction (no check is ever demanded), but for a client-required engagement that is a compliance gap, not a default. | `11` §3.6, `11` §0, `12` checklist, D-20, `02` row 34, E-10 | It belongs in the versioned `engagementRequirements` (`fieldIds`, `credentials`, `minYearsInPractice`, `currentPracticeRequired`, `languages`), set by `DefineEngagement` from the signed SOW and carried by `GetEngagementTerms`, with 14 publishing it on `staffing.offer.accepted` — one requirements-schema version bump rather than a new table. What needs deciding first is not the column: it is who may set it, whether a lab admin can demand a check on a live engagement, and what the practitioner is told when one appears, which is the ADR this row already owes. Not built in this pass; the three consumers now point here. | No (E-10 and background checks are v1), but yes before any engagement is sold as requiring a check |
