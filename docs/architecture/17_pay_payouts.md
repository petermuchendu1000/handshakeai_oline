# 17 · Pay & Payouts

*Module 17 · Code PAY · Schema `pay` · Owner: Finance · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 14 Staffing (C/S: locked rates, ending notices, sync `staffing.GetPlacementTerms`) · 15 Work Execution (C/S: Work log time, submissions, time corrections) · 16 Quality (PL: submission accepted, challenge decided, calibration round completed) · 18 Standing (OHS kernel `RecordDecision`, `AttachEvidence`; PL account review opened/decided, appeal submitted/decided) · 25 Ops, Trust & Safety (PL fraud finding; OHS commitment parameters) · 11 Profile (PL work authorisation and country) · 10 IAM (OHS actor context; PL account deletion) · 26 Platform (SK: outbox, SLA clocks, files, webhook inbox, idempotency keys, audit) · Stripe Connect, Stripe Global Payouts, Wise Business (ACL) |
| Depended on by (downstream) | 10 (`GetPayOwed`, `pay.balance.settled`) · 13 (`ListBillableCost` as an L-22 reconciliation check, `GetRateCard`, `CalculateWindDown` projection, `pay.pay_line.accepted` for `wind_down` lines only, `35` R-094) · 14 (`CalculateWindDown`, `GetPayeeReadiness`, `pay.payout_method.ready`) · 15 (`GetBriefRateQuote`, `GetRateCard`, `GetWorkLogPayAnnotations`) · 16 (`GetBriefPayStatus`) · 18 (DRs, `pay.dispute.decided` for history and the second-level route) · 20 (reporting views) · 22 (pay notifications S-27) · 24 (ticket links to statement lines) · 25 (commitment health; A-01 reads 17's queries, `35` R-035) |
| Commitments enforced | C1 every required minute becomes a pay line, overrun paid to the published cap · C2 wind-down pay computed before a short notice can be sent and accrued from it · C3 no line priced below the placement's locked rate · C5 no clawback without a fraud finding, holds tied to a case, closure blocked while owed, automatic late credit, statements with or before the money · C6 reproducible reporting views for pay metrics · C14 Protected premium line · C15 provider tokens only, no bank numbers or TINs · C17 published, versioned pay method · C18 level pay steps in rate cards · C20 contracting entity and rails per jurisdiction as data |
| Blueprint pages | Primary: E-29, E-30, E-32, E-33, E-34, A-16, A-17, A-18, A-19, A-20 · Contributes: M-10, M-13, E-15, E-20, E-31, E-40, E-41, E-43, E-51, W-06, L-22, A-01, A-10, S-12, S-27, candidate page "Annual tax documents" (D-66) |
| Decisions referenced | D-01, D-02, D-03, D-05, D-08, D-17, D-25, D-26, D-27, D-28, D-29, D-30, D-31, D-32, D-33, D-34, D-35, D-36, D-39, D-48, D-56, D-66, D-73; ADR-0002, ADR-0003, ADR-0004 |

## 1. Purpose

Pay & Payouts turns work and commitments into money that is owed, held, paid and proven. It prices every paid minute and every promised amount (Work log time, per-brief units, paid qualifications, training, calibration, Referee review, wind-down, late-pay credit, adjustments) as append-only **pay lines** against a published, versioned **pay method** (the Pay sheet), and carries each line through acceptance, holds, pay runs and payouts. Underneath the lines sits a proper **double-entry pay journal**: every movement of money between states (accrued, accepted, held, in payment, in transit, paid, returned, forfeited) is a balanced, immutable journal entry, so that every balance a practitioner or auditor sees is the sum of postings and every correction is a reversal, never an edit. Payouts are executed idempotently through the rails chosen in ADR-0004 (Stripe Connect, Stripe Global Payouts, Wise) and reconciled daily against the providers' own reports. The module also publishes statements, compensates late pay automatically, manages payout methods and tax forms, and guards account closure while pay is owed.

It does **not** own: the Work log or time corrections (15), review outcomes (16), placements, locked rates and ending notices (14), Decision Records, account reviews and appeals (18), fraud findings and T&S cases (25), lab invoices and collection (13), message rendering and sending (22), or SLA clock mechanics (26).

### 1.1 Responsibilities

- Publish the pay method (`rate_method_versions`) and rate cards by brief type × field × level, with two approvals (A-20, C17, C18).
- Quote the rate, estimate and overrun cap for a brief at reservation (`GetBriefRateQuote`, used by 15).
- Accrue pay lines idempotently from upstream events: closed work sessions, per-unit submissions, wind-down, referral bonuses, late credits, adjustments.
- Move lines through acceptance, holds, inclusion, payment, carry-forward, forfeiture (fraud only) and supersession, each as an append-only line event with a balanced journal entry.
- Run the double-entry pay journal: chart of accounts, journal entries and postings, balance projections, accounting periods, reversals.
- Operate pay cycles and pay runs: close at cutoff, prepare with pre-run checks and exceptions, two-person approval, send on the published date, settle.
- Execute payouts exactly once per run item through the `PayoutRail` port, with crash-safe recovery, retries and returns.
- Reconcile the journal against provider balance and transaction reports, and the lines against the Work log, every day.
- Publish immutable statements (and their PDF/CSV renderings) with or before the money.
- Detect late pay and issue late-pay credits automatically (C5, D-28).
- Manage payees, payout methods (provider tokens only, 48 h change hold), tax forms (W-9 via Stripe, in-app W-8BEN) and annual tax documents (v1).
- Hold specific lines aside only with a linked case, review or dispute, two-person approved, inside `SLA-HOLD-REVIEW`; release within `SLA-RELEASE`.
- Run pay queries (UI "pay query", `PQ-…`) with an SLA and a second-level route.
- Compute wind-down pay (`CalculateWindDown`) for 14 and accrue it from the issued notice.
- Answer `GetPayOwed` for the closure guard and emit `pay.balance.settled`.
- Expose billable cost by lab, project and line type to 13 (lab invoicing linkage) and pay reporting views to 20.

### 1.2 Out of scope

- Work log events, focus time, pauses, idle holds, outage credits and time-correction decisions: **15 Work Execution** (`15_work_execution.md`). Pay consumes their totals.
- Whether a submission is accepted, and challenge outcomes: **16 Quality** (`16_quality.md`).
- Placements, the locked rate (Rate Lock storage, X1), ending notices and their DRs, referral attribution: **14 Panels, Matching & Staffing** (`14_panels_matching.md`).
- Decision Records, evidence, reason codes, account reviews, restrictions, appeals and remedies: **18 Standing & Appeals** (`18_standing_appeals.md`). Pay calls the kernel commands and consumes outcomes.
- Fraud findings (the only gateway to forfeiture) and T&S cases: **25 Ops, Trust & Safety** (`25_ops_trust_safety.md`). Commitment parameters (C1/C2/C5 values) also live in 25.
- Lab invoices, receivables and collection through Stripe Invoicing: **13 Lab Accounts & Engagements** (`13_labs_engagements.md`). Pay supplies cost facts only.
- Email, in-app and status-page messages: **22 Communications** (`22_communications.md`); S-12 status updates via 26.
- SLA clock storage and business calendars, files, webhook inbox, outbox relay: **26 Platform** (`26_platform.md`).
- Published Ledger figures (LG-*): **20 Open Ledger** (`20_open_ledger.md`). Pay publishes reporting views only.

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C1 Whole-Time Pay | Every `work.work_session.closed` for a paid subject accrues exactly one line set (idempotent key); paid seconds = min(credited seconds, published cap); qualification, training and calibration lines are accepted on accrual regardless of result; the nightly Work-log-vs-lines reconciliation re-accrues any gap | `pay.c1.every_closed_session_accrues_lines` · `pay.c1.overrun_paid_to_cap` · `pay.c1.qualification_paid_regardless_of_result` · `pay.c1.reconcile_reaccrues_missing` | LG-QUAL-PAID, LG-EST-ACT, LG-PAY-MED |
| C2 Notice and Wind-Down Pay | `CalculateWindDown` is deterministic and returns a calculation hash; `AccrueWindDown` accrues max(promised, recomputed) and never less than the amount in the notice | `pay.c2.wind_down_accrued_for_short_notice` · `pay.c2.never_below_promised_amount` | notice-period compliance (owned by 20 from 14 + 17 views) |
| C3 Rate Lock | A line whose rate source is a placement is rejected if its rate is below `staffing.GetPlacementTerms(...).locked_rate` at accrual; rate-method publication cannot lower any existing placement's rate | `pay.c3.line_rate_never_below_locked_rate` · `pay.c3.method_publish_cannot_lower_placements` | — |
| C5 Paid in Full, On Time | No `adjustment_debit` or forfeiture without a fraud-finding DR (DB check + domain guard); holds require a basis and two people; a hold auto-releases when its basis closes without a finding; account closure blocked while owed > 0; late incidents auto-credited; statements published in the approval transaction, before any payout is sent; pay never waits on lab payment | `pay.c5.no_negative_without_fraud_finding` · `pay.c5.hold_requires_basis_and_two_people` · `pay.c5.no_hold_outlives_basis` · `pay.c5.closure_blocked_while_owed` · `pay.c5.late_credit_auto_issued` · `pay.c5.statement_before_money` · `pay.c5.pay_independent_of_invoice` | LG-ONTIME, LG-LATE-COMP; proposed: hold age, dispute decision SLA |
| C6 Open Ledger | Pay figures come only from versioned reporting views over the journal and lines; statement totals are re-derived nightly and must hash-match | `pay.c6.statement_rederivation_matches` · `pay.c6.views_are_reproducible` | LG-ONTIME, LG-PAY-MED, LG-LATE-COMP |
| C14 Protected Assignments | Protected briefs accrue a separate `protected_premium` line at the method's premium bps | `pay.c14.premium_line_accrued` | — |
| C15 Your Data Stays Yours | Payout and tax identity live at the provider; only provider tokens and a display hint are stored; W-8BEN is a signed file, never parsed into columns | `pay.c15.no_bank_or_tin_columns` (schema lint) | — |
| C17 Pay-Setting Method | A rate card is usable only from a `published` method version; drafts never quote | `pay.c17.draft_method_never_quotes` | — |
| C18 Levels with Pay | Rate cards carry a level dimension; the quote uses the practitioner's level at reservation from 19 | `pay.c18.level_step_applied` | LG-PAY-MED by level (D-30) |
| C20 Classification Review | Contracting entity, rails and tax form type are per-country data; no country branches in code | `pay.c20.rails_from_table_only` (lint) | — |

## 2. Entities

All mutable tables carry `created_at`, `created_by`, `updated_at`, `updated_by` and `lock_version` (`00_conventions.md` §6); append-only tables carry `recorded_at timestamptz not null default now()` and `recorded_by uuid null` (null = system actor; the job name is on the outbox envelope and audit log). These columns are not repeated below. Money is `bigint` minor units plus `currency char(3)` (§7.1). Every table has RLS enabled and forced (§6.2).

Two layers, deliberately separate:

- **Entitlement layer** (what the practitioner sees): `pay_lines` and `pay_line_events`. One line per priced fact; its status is a projection of its events.
- **Accounting layer** (what proves the money adds up): `gl_accounts`, `journal_entries`, `journal_postings`. Every money-moving line event and every provider cash movement posts one balanced entry. Balances are projections of postings.

### 2.1 Entity-relationship diagrams

#### 2.1.1 Pay method, rails and provider accounts

```mermaid
erDiagram
  RATE_METHOD ||--|{ RATE_METHOD_VERSION : "versioned as"
  RATE_METHOD_VERSION ||--|{ RATE_CARD : "publishes"
  CONTRACTING_ENTITY ||--o{ PAY_RAIL : "pays through"
  CONTRACTING_ENTITY ||--o{ PROVIDER_ACCOUNT : "holds"
  PROVIDER_ACCOUNT ||--o{ PAY_RAIL : "serves"
  RATE_METHOD {
    uuid id PK
    text key UK "pay_sheet"
    uuid current_version_id FK
    text status
  }
  RATE_METHOD_VERSION {
    uuid id PK
    uuid rate_method_id FK
    int version_no
    text status "draft in_review published superseded"
    text location_policy "parity or location_table"
    jsonb parameter_snapshot "C1 C2 C5 values"
    char content_sha256
  }
  RATE_CARD {
    uuid id PK
    uuid rate_method_version_id FK
    text pay_subject "brief type or paid activity"
    uuid field_id "11 taxonomy, null for all"
    text level "C18 step, null for all"
    text pay_location_group "global under parity"
    bigint rate_minor
    text rate_unit
    char currency
  }
  CONTRACTING_ENTITY {
    uuid id PK
    text legal_name
    char country_code
    char base_currency
  }
  PAY_RAIL {
    uuid id PK
    char country_code
    text rail "stripe_connect stripe_global_payouts wise"
    char payout_currency
    uuid provider_account_id FK
    text status
  }
  PROVIDER_ACCOUNT {
    uuid id PK
    text provider "stripe or wise"
    text product
    text external_account_ref
    char currency
    text mode "test or live"
  }
```

#### 2.1.2 Payees, payout methods and tax

```mermaid
erDiagram
  PAYEE ||--o{ PAYOUT_METHOD : "registers"
  PAYEE ||--o{ TAX_PROFILE : "files"
  PAYEE ||--o{ TAX_DOCUMENT : "receives"
  PAY_RAIL ||--o{ PAYOUT_METHOD : "used by"
  CONTRACTING_ENTITY ||--o{ PAYEE : "contracts"
  PAYEE {
    uuid id PK
    uuid practitioner_id UK "11 practitioner"
    uuid contracting_entity_id FK
    char country_code
    char contract_currency
    text status "active closure_pending closed"
  }
  PAYOUT_METHOD {
    uuid id PK
    uuid practitioner_id FK
    uuid pay_rail_id FK
    text provider_payee_ref "token only"
    text display_hint "masked"
    text status
    int priority
    timestamptz eligible_from_at "48h change hold"
  }
  TAX_PROFILE {
    uuid id PK
    uuid practitioner_id FK
    text form_type "w9 w8ben"
    text status
    date valid_until_on
    uuid file_id "signed PDF"
    char document_sha256
  }
  TAX_DOCUMENT {
    uuid id PK
    uuid practitioner_id FK
    int tax_year
    text form
    uuid file_id
  }
```

#### 2.1.3 Lines, cycles, holds and pay queries

```mermaid
erDiagram
  PAY_CYCLE ||--o{ PAY_LINE : "accrues"
  PAY_LINE ||--|{ PAY_LINE_EVENT : "moves through"
  PAY_LINE ||--|| PAY_LINE_STATE : "projected as"
  PAY_LINE ||--o| PAY_LINE : "corrects"
  RATE_CARD ||--o{ PAY_LINE : "prices"
  ADJUSTMENT ||--o| PAY_LINE : "creates"
  WIND_DOWN_CALCULATION ||--o| PAY_LINE : "creates"
  LATE_PAY_INCIDENT ||--o| PAY_LINE : "credits"
  HOLD ||--|{ HOLD_LINE : "covers"
  PAY_LINE ||--o{ HOLD_LINE : "held in"
  PAY_DISPUTE ||--|{ PAY_DISPUTE_LINE : "queries"
  PAY_LINE ||--o{ PAY_DISPUTE_LINE : "queried in"
  PAY_DISPUTE ||--o{ PAY_DISPUTE_MESSAGE : "thread"
  PAY_DISPUTE ||--o{ HOLD : "may be basis of"
  PAY_LINE {
    uuid id PK
    uuid practitioner_id
    text line_type
    text source_type
    uuid source_id
    int revision
    uuid corrects_line_id FK
    uuid cycle_id FK
    bigint amount_minor
    char currency
    text direction "credit or debit"
  }
  PAY_LINE_EVENT {
    uuid id PK
    uuid pay_line_id FK
    int seq
    text event_type
    uuid journal_entry_id FK
  }
  PAY_LINE_STATE {
    uuid pay_line_id PK
    text status
    bool is_accepted
    uuid hold_id
  }
  HOLD {
    uuid id PK
    text basis_type
    uuid basis_id "required"
    text status
  }
  PAY_DISPUTE {
    uuid id PK
    text ref UK "PQ code"
    text status
    text outcome
  }
```

#### 2.1.4 Pay runs, payouts and statements

```mermaid
erDiagram
  PAY_CYCLE ||--o| PAY_RUN : "paid by scheduled run"
  PAY_RUN ||--|{ PAY_RUN_ITEM : "contains"
  PAY_RUN ||--o{ PAY_RUN_EXCEPTION : "raises"
  PAY_RUN_ITEM ||--|{ PAY_RUN_ITEM_LINE : "bundles"
  PAY_LINE ||--o{ PAY_RUN_ITEM_LINE : "included as"
  PAY_RUN_ITEM ||--o{ PAYOUT_ATTEMPT : "sent as"
  PAYOUT_ATTEMPT ||--|{ PAYOUT_ATTEMPT_EVENT : "history"
  PAYOUT_METHOD ||--o{ PAY_RUN_ITEM : "destination"
  PAY_RUN ||--o{ FX_RATE : "locks"
  PAY_RUN ||--o{ STATEMENT : "publishes"
  STATEMENT ||--|{ STATEMENT_LINE : "itemises"
  STATEMENT ||--o{ STATEMENT_DOCUMENT : "rendered as"
  PAY_LINE ||--o{ STATEMENT_LINE : "shown as"
  PAY_RUN {
    uuid id PK
    text kind "scheduled or ad_hoc"
    uuid cycle_id FK
    date scheduled_pay_on
    text status
    uuid prepared_by
    uuid approved_by
  }
  PAY_RUN_ITEM {
    uuid id PK
    uuid pay_run_id FK
    uuid practitioner_id
    uuid payout_method_id FK
    bigint net_amount_minor
    text status
  }
  PAYOUT_ATTEMPT {
    uuid id PK
    uuid pay_run_item_id FK
    int attempt_no
    text idempotency_key UK
    text provider_transfer_ref
    text status
  }
  STATEMENT {
    uuid id PK
    text ref UK "ST code"
    uuid practitioner_id
    bigint net_minor
    char document_sha256
  }
```

#### 2.1.5 Pay journal (double entry)

```mermaid
erDiagram
  GL_ACCOUNT ||--o{ JOURNAL_POSTING : "posted to"
  JOURNAL_ENTRY ||--|{ JOURNAL_POSTING : "balanced set of"
  JOURNAL_ENTRY ||--o| JOURNAL_ENTRY : "reverses"
  GL_ACCOUNT ||--|| GL_ACCOUNT_BALANCE : "projected as"
  ACCOUNTING_PERIOD ||--o{ JOURNAL_ENTRY : "contains"
  PAY_LINE_EVENT ||--o| JOURNAL_ENTRY : "posts"
  PAYOUT_ATTEMPT_EVENT ||--o| JOURNAL_ENTRY : "posts"
  PAY_LINE ||--o{ JOURNAL_POSTING : "traced by"
  GL_ACCOUNT {
    uuid id PK
    text code "chart of accounts"
    text account_class
    text normal_side "debit or credit"
    uuid practitioner_id "subledger, nullable"
    uuid provider_account_id "subledger, nullable"
    char currency
  }
  JOURNAL_ENTRY {
    uuid id PK
    text entry_type
    timestamptz effective_at
    text period_key "YYYY-MM"
    uuid reverses_entry_id FK "UK"
    text idempotency_key UK
    char row_sha256
  }
  JOURNAL_POSTING {
    uuid id PK
    uuid journal_entry_id FK
    int line_no
    uuid gl_account_id FK
    text direction
    bigint amount_minor "always positive"
    char currency
    uuid pay_line_id FK
  }
  GL_ACCOUNT_BALANCE {
    uuid gl_account_id PK
    bigint debit_total_minor
    bigint credit_total_minor
    bigint balance_minor
  }
  ACCOUNTING_PERIOD {
    text period_key PK
    text status
  }
```

#### 2.1.6 Reconciliation

```mermaid
erDiagram
  PROVIDER_ACCOUNT ||--o{ PROVIDER_REPORT_LINE : "reports"
  PROVIDER_ACCOUNT ||--o{ PROVIDER_BALANCE_SNAPSHOT : "balances"
  RECONCILIATION_RUN ||--o{ RECONCILIATION_MATCH : "produces"
  RECONCILIATION_RUN ||--o{ RECONCILIATION_EXCEPTION : "raises"
  PROVIDER_REPORT_LINE ||--o{ RECONCILIATION_MATCH : "matched in"
  PAYOUT_ATTEMPT ||--o{ RECONCILIATION_MATCH : "matched to"
  JOURNAL_ENTRY ||--o{ RECONCILIATION_MATCH : "matched to"
  RECONCILIATION_EXCEPTION ||--o| JOURNAL_ENTRY : "corrected by"
  RECONCILIATION_RUN {
    uuid id PK
    text kind
    uuid provider_account_id FK
    timestamptz window_start_at
    timestamptz window_end_at
    text status
  }
  PROVIDER_REPORT_LINE {
    uuid id PK
    uuid provider_account_id FK
    text external_id "UK per account"
    text entry_type
    bigint amount_minor
    text our_reference "typed id from metadata"
  }
  RECONCILIATION_MATCH {
    uuid id PK
    uuid provider_report_line_id FK
    uuid payout_attempt_id FK
    text match_method
  }
  RECONCILIATION_EXCEPTION {
    uuid id PK
    text exception_type
    text severity
    text status
    text dedupe_key UK
  }
  PROVIDER_BALANCE_SNAPSHOT {
    uuid id PK
    uuid provider_account_id FK
    bigint available_minor
    bigint ledger_balance_minor
    bigint difference_minor
  }
```

### 2.2 Tables

**Typed ID prefixes added by this module** (to register in `00_conventions.md` §3.2; `pln`, `cyc`, `run`, `stm`, `hld`, `pqy` are already registered):

| Prefix | Entity | Prefix | Entity | Prefix | Entity |
|---|---|---|---|---|---|
| `rmt` | rate method | `rmv` | rate method version | `rcd` | rate card |
| `cen` | contracting entity | `rail` | pay rail | `pva` | provider account |
| `pye` | payee | `pom` | payout method | `txp` | tax profile |
| `txd` | tax document | `adj` | adjustment | `wdc` | wind-down calculation |
| `lpi` | late pay incident | `pri` | pay run item | `pyt` | payout attempt |
| `gla` | GL account | `jre` | journal entry | `rcn` | reconciliation run |
| `rex` | reconciliation exception | `prl` | provider report line | — | — |

**Retention categories** (values set by D-08): `pay_tax_records` (lines, events, journal, statements, tax forms: the statutory period of the contracting entity's jurisdiction, assumed 7 years after the tax year), `pay_operational` (attempts, report lines, reconciliation: same as `pay_tax_records`), `pay_dispute_text` (dispute message bodies: erasable on account deletion after the statutory period for related records; the hash stays), `pay_reference` (method, rails: permanent, public).

#### 2.2.1 Pay method and reference data

##### pay.rate_methods
The named pay method (the public "Pay sheet"). Mutable aggregate · public · `pay_reference`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | prefix `rmt` |
| key | text | no | unique `uq_rate_methods__key`; check `key ~ '^[a-z_]{3,40}$'` | `pay_sheet` at MVP (one method) |
| name | text | no | check length ≤ 120 | "Pay sheet" |
| current_version_id | uuid | yes | FK → pay.rate_method_versions(id) deferrable | The `published` version in force |
| status | text | no | check in (`active`,`retired`) | |

##### pay.rate_method_versions
Versioned method document: location policy, premium, level steps, overrun cap, wind-down and late formulas. Versioned document · public once `published` · `pay_reference`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `rmv` |
| rate_method_id | uuid | no | FK → pay.rate_methods(id) | |
| version_no | int | no | unique (rate_method_id, version_no) | "Pay sheet v4" |
| status | text | no | check in (`draft`,`in_review`,`published`,`superseded`) | Immutable from `in_review` except status (trigger `rate_method_versions__freeze`) |
| location_policy | text | no | check in (`parity`,`location_table`) | D-30; parity recommended |
| overrun_cap_kind | text | no | check in (`multiple_of_estimate_max`,`fixed_per_subject`) | C1 published cap |
| overrun_cap_multiple_bps | int | yes | check > 10000 | e.g. 20000 = 2× estimate max; required when kind = multiple |
| protected_premium_bps | int | no | default 0, check ≥ 0 | C14 (D-30) |
| unit_overrun_rule | text | no | check in (`hourly_equivalent_to_cap`,`none`) | W-01 per-brief rule ("paid at hourly equivalent if it runs long, to cap") |
| wind_down_formula_version | text | no | check in (`wd_v1`) | `shortfall_days × expected_seconds_per_week ÷ 7 × locked hourly rate` (C2, D-27) |
| late_credit_formula_version | text | no | check in (`lc_v1`) | Formula in §4.7; values from parameters |
| parameter_snapshot | jsonb | no | | `[{key, parameter_version_id, value}]` for every C1/C2/C5 parameter the method renders; zod `RateMethodParameterSnapshotV1` |
| parameter_snapshot_schema_version | int | no | default 1 | |
| body | jsonb | no | | Method text sections (Markdown blocks, clause anchors for M-10/E-30 "Rules applied"); zod `RateMethodBodyV1` |
| body_schema_version | int | no | default 1 | |
| changelog | text | yes | check length ≤ 4000 | Public changelog entry for M-10 |
| content_sha256 | char(64) | yes | set on submit for review | Hash of canonical body + cards + snapshot |
| effective_from_at | timestamptz | yes | required when `published` | Applies to new offers and briefs from this instant; never to existing placements downward (C3) |
| published_at | timestamptz | yes | | |
| publish_dr_id | uuid | yes | | DR (`RATE/publish`), actor + second approver |

Indexes: `ix_rate_method_versions__method_status (rate_method_id, status)`; partial unique `uq_rate_method_versions__one_published (rate_method_id) where status = 'published'`.

##### pay.rate_cards
Rate rows of a method version. Versioned document (immutable with its version) · public when version published · `pay_reference`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `rcd` |
| rate_method_version_id | uuid | no | FK → pay.rate_method_versions(id) | |
| pay_subject | text | no | check in (`pairwise`,`ranked`,`rubric_grade`,`rubric_author`,`reference_response`,`code`,`qualification`,`training`,`calibration`,`referee_review`,`screening`,`standby`,`background_check`,`reference_letter`,`counselling_session`,`contribution`) | Brief types from 15's catalogue plus paid activities. `referee_review` is hourly through `review` work sessions with the C1 overrun cap per brief type (`35` R-117, D-34). The last four are fixed paid units with no work session, all v1 (`35` R-111, §5.4) |
| field_id | uuid | yes | | 11 taxonomy; null = all fields |
| level | text | yes | check in (`practitioner`,`senior_practitioner`,`referee`,`standards_author`,`panel_lead`) | C18 step; null = all levels |
| pay_location_group | text | no | default `global`; check (pay_location_group = `global`) or location_policy = `location_table` (trigger) | C17 pay location group; `global` under the parity method (D-30). Renamed from `country_group` so it is never confused with `platform.countries.region_group`, the Ledger's grouping (`35` R-004) |
| rate_minor | bigint | no | check > 0 | |
| rate_unit | text | no | check in (`hour`,`brief`,`item`,`review`,`module`,`unit`) | `unit` for the fixed paid units of R-111 |
| currency | char(3) | no | check `^[A-Z]{3}$` | Contract currency |
| estimate_min_seconds | int | yes | check ≥ 0 | Default estimate range for per-unit cards (W-01) |
| estimate_max_seconds | int | yes | check ≥ estimate_min_seconds | |
| cap_seconds | int | yes | check ≥ estimate_max_seconds | Required when `overrun_cap_kind = fixed_per_subject` |

Unique `uq_rate_cards__dims (rate_method_version_id, pay_subject, coalesce(field_id,'00000000-0000-0000-0000-000000000000'), coalesce(level,''), pay_location_group, rate_unit)`. Lookup picks the most specific row (field + level + pay location group, then wildcards) with a deterministic precedence documented in `domain/rateLookup.ts`.

##### pay.contracting_entities
Our legal entity per jurisdiction (D-02, C20). Mutable aggregate · public (name, address) · `pay_reference`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `cen` |
| legal_name | text | no | check length ≤ 200 | `public` |
| country_code | char(2) | no | FK → platform.countries | |
| base_currency | char(3) | no | | Currency of the books for this entity |
| registered_address | text | no | check length ≤ 500 | `public`; printed on statements |
| statement_legal_text_key | text | no | | Copy key in 23 for jurisdiction-specific statement footer (E-30 Q-1.4) |
| business_calendar_code | text | no | | 26 calendar for business-day clocks |
| status | text | no | check in (`active`,`retired`) | |

##### pay.pay_rails
Which rail pays which country in which currency (ADR-0004 rail table). Mutable reference · public · `pay_reference`. A change to an active row is consequential (it changes a practitioner's fees or method) and needs a DR plus a 30-day notice (E-33 "rail changed by us").

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `rail` |
| country_code | char(2) | no | FK → platform.countries | Residence country of the payee |
| rail | text | no | check in (`stripe_connect`,`stripe_global_payouts`,`wise`) | ADR-0004 |
| provider_account_id | uuid | no | FK → pay.provider_accounts(id) | Sending account |
| contracting_entity_id | uuid | no | FK → pay.contracting_entities(id) | |
| source_currency | char(3) | no | | Currency we send |
| payout_currency | char(3) | no | | Currency the practitioner receives |
| fee_formula | jsonb | no | | `{fixed_minor, fixed_currency, bps, fx_bps}`; zod `RailFeeFormulaV1`; published on M-10 and E-33 |
| fee_formula_schema_version | int | no | default 1 | |
| fee_borne_by | text | no | check in (`platform`,`practitioner`) | Default `platform` ("Fees: none from us", E-33) |
| speed_min_business_days | int | no | check ≥ 0 | |
| speed_max_business_days | int | no | check ≥ speed_min_business_days | |
| priority | int | no | default 1 | Lower = offered first |
| status | text | no | check in (`planned`,`active`,`suspended`,`retiring`,`retired`) | `retiring` triggers 30-day notices |
| retire_on | date | yes | required when `retiring`; UTC | |
| change_dr_id | uuid | yes | | DR for the last consequential change |

Unique `uq_pay_rails__country_rail_ccy (country_code, rail, payout_currency)`. Index `ix_pay_rails__country_status (country_code, status)`.

##### pay.provider_accounts
Our accounts at the payout providers (one row per balance currency). Mutable reference · staff-only · `pay_reference`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `pva` |
| provider | text | no | check in (`stripe`,`wise`) | |
| product | text | no | check in (`connect`,`global_payouts`,`wise_business`) | |
| external_account_ref | text | no | | Stripe platform account / financial account ID; Wise profile ID + balance ID. `tenant:confidential`-equivalent (internal) |
| currency | char(3) | no | | Balance currency |
| contracting_entity_id | uuid | no | FK | |
| mode | text | no | check in (`test`,`live`) | Preview uses `test` only (02 §4) |
| status | text | no | check in (`active`,`suspended`,`closed`) | |
| secrets_ref | text | no | | Name of the secret in Doppler (never the secret) |

Unique `uq_provider_accounts__ref (provider, product, external_account_ref, currency)`.

#### 2.2.2 Payees, payout methods and tax

##### pay.payees
The practitioner's pay profile: contracting entity, pay country, contract currency, closure state. Created by `EnsurePayee` on the first accrual or the first visit to E-33. Mutable aggregate · practitioner-private · `pay_tax_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `pye` |
| practitioner_id | uuid | no | unique `uq_payees__practitioner` | 11 practitioner (no cross-schema FK; validated by query) |
| contracting_entity_id | uuid | no | FK → pay.contracting_entities(id) | From country of residence (D-02) |
| country_code | char(2) | no | | Pay country from 11's work-authorisation declaration; `pii:indirect` |
| contract_currency | char(3) | no | | Currency of rate cards and lines |
| status | text | no | check in (`active`,`closure_pending`,`closed`) | §3.11 |
| closure_requested_at | timestamptz | yes | | From `iam.account_deletion.scheduled` |
| account_closure_ref | uuid | yes | | 10's `account_closures.id` |
| settled_at | timestamptz | yes | | When owed reached zero after closure request |
| paid_this_year_basis | text | no | default `calendar_year`; check in (`calendar_year`,`tax_year`) | E-29 Q-1.3, D-25 |

PII: `country_code` `pii:indirect`.

##### pay.payout_methods
A provider-hosted payout destination. We store only the provider's token and a masked hint (C15, `01` §3.3). Mutable aggregate · practitioner-private · `pay_tax_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `pom` |
| practitioner_id | uuid | no | | Owner |
| pay_rail_id | uuid | no | FK → pay.pay_rails(id) | |
| provider_account_id | uuid | no | FK → pay.provider_accounts(id) | |
| provider_payee_ref | text | yes | unique (provider_account_id, provider_payee_ref) | Stripe connected account `acct_…`, Global Payouts recipient ID, Wise recipient ID; `pii:indirect`. Null while `pending_setup` |
| display_hint | text | yes | check length ≤ 80 | "Bank ••4421 · EUR"; `pii:indirect` |
| payout_currency | char(3) | no | | |
| status | text | no | check in (`pending_setup`,`verifying`,`ready`,`needs_attention`,`disabled`,`removed`) | §3.8 |
| priority | int | no | check in (1,2) | 1 primary, 2 backup (D-29) |
| changed_at | timestamptz | no | | Last change of destination (D-29) |
| eligible_from_at | timestamptz | no | | `changed_at + pay.method_change_hold_hours`; payouts to this method wait until then |
| provider_requirements | text[] | no | default '{}' | Normalised outstanding requirement codes (no PII) |
| status_reason_code | text | yes | | e.g. `provider_requirements_due`, `payout_returned_invalid_account` |
| removed_at | timestamptz | yes | | |
| frozen_by_lock_id | uuid | yes | | 25 protective lock that froze this recently changed method (`FreezeRecentPayoutMethods`, `35` R-043); cleared by `ResumePayoutMethods` |

Partial unique `uq_payout_methods__priority (practitioner_id, priority) where status <> 'removed'`. Index `ix_payout_methods__practitioner_status (practitioner_id, status)`.

##### pay.tax_profiles
One tax form submission and its validity. Mutable aggregate · practitioner-private · `pay_tax_records`. No TIN or address column exists: the signed PDF (W-8BEN) or the provider (W-9 on Stripe Connect onboarding) is the record (C15).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `txp` |
| practitioner_id | uuid | no | | |
| form_type | text | no | check in (`w9`,`w8ben`,`none_required`) | Per country from the rail table's entity (D-29); more types by ADR |
| collected_via | text | no | check in (`stripe_connect`,`in_app`) | ADR-0004 §2, §5 |
| status | text | no | check in (`submitted`,`validating`,`valid`,`invalid`,`expiring`,`expired`,`superseded`) | §3.9 |
| signed_at | timestamptz | yes | required for `in_app` | |
| signature_dr_id | uuid | yes | | Typed signature recorded as a DR over the document hash (02 row 25) |
| file_id | uuid | yes | | platform.files, bucket `tax-forms`, path `p/<practitioner_id>/pay/tax_profiles/<id>/w8ben.pdf.age`; object classified `pii_sensitive`. The server renders the W-8BEN and encrypts it with `age` to recipient `FILES_AGE_IDENTITY_V<n>` before upload; no plaintext is ever uploaded. Reads (E-33, `RevealPayoutDetail`) go through the decrypting Route Handler `platform.StreamDecryptedFile`, never a signed URL to the ciphertext (`35` R-078) |
| document_sha256 | char(64) | yes | | Hash of the signed PDF; also on the DR |
| provider_ref | text | yes | | Stripe tax-information status reference for `w9` |
| treaty_claimed | boolean | no | default false | D-29; any `true` routes to Finance review |
| valid_until_on | date | yes | UTC calendar | W-8BEN: 31 Dec of the third year after signing (assumption, Legal to confirm D-29) |
| supersedes_id | uuid | yes | FK → pay.tax_profiles(id) | |
| invalid_reason_code | text | yes | | |

Partial unique `uq_tax_profiles__current (practitioner_id) where status in ('submitted','validating','valid','expiring')`.

##### pay.tax_documents (v1)
Annual tax documents (1099-NEC via Stripe; annual pay summary for non-US). Append-only, retention-deletable (`00` §8.1: insert-only, never edited, whole-row delete by `app_retention` with a receipt at the end of the retention period; `35` R-126) · practitioner-private · `pay_tax_records`. Serves **E-57** Annual tax documents (`/pay/tax-documents`, v1; provisional ID, D-85, `35` R-158).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `txd` |
| practitioner_id | uuid | no | | |
| tax_year | int | no | check between 2026 and 2100 | |
| form | text | no | check in (`1099_nec`,`annual_pay_summary`) | |
| provider_ref | text | yes | | Stripe tax form ID |
| file_id | uuid | no | | platform.files |
| document_sha256 | char(64) | no | | |
| issued_at | timestamptz | no | | |
| corrects_id | uuid | yes | FK → pay.tax_documents(id) | Corrected form |

Unique `uq_tax_documents__year_form (practitioner_id, tax_year, form) where corrects_id is null`. Trigger `tax_documents__append_only` (no update; delete only by `app_retention`) and the statement-level `BEFORE TRUNCATE` guard (`35` R-115).

#### 2.2.3 Cycles, lines and their events

##### pay.pay_cycles
A pay period with a published cutoff and pay date (D-25). Mutable aggregate · public (schedule only) · `pay_tax_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `cyc` |
| cadence | text | no | check in (`weekly`,`biweekly`) | D-25 (bi-weekly recommended in ADR-0004) |
| period_start_at | timestamptz | no | | |
| cutoff_at | timestamptz | no | check > period_start_at | "Fri 17:00 UTC" |
| scheduled_pay_on | date | no | unique `uq_pay_cycles__pay_on` | Civil date in `pay.reference_time_zone` (default UTC) |
| send_not_before_at | timestamptz | no | | Instant on the pay day when sending starts (`pay.send_time_local`) |
| schedule_parameter_version_id | uuid | no | | 25 parameter version that generated the cycle |
| status | text | no | check in (`open`,`closed`,`paid`) | §3.2 |
| closed_at | timestamptz | yes | | |
| paid_at | timestamptz | yes | | |

Exclusion `ex_pay_cycles__no_overlap exclude using gist (tstzrange(period_start_at, cutoff_at, '[)') with &&)` (extension `btree_gist`). Partial unique `uq_pay_cycles__one_open ((true)) where status = 'open'`.

##### pay.pay_lines
**Append-only.** One priced fact owed to (credit) or, with a fraud finding only, offset from (debit) a practitioner. Append-only ledger · practitioner-private · `pay_tax_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `pln` |
| practitioner_id | uuid | no | | |
| line_type | text | no | check in (`brief_time`,`brief_unit`,`overrun_top_up`,`qualification_time`,`training_time`,`calibration_time`,`review_time`,`screening_time`,`standby_time`,`outage_credit`,`fixed_unit`,`protected_premium`,`wind_down`,`late_credit`,`referral_bonus`,`adjustment_credit`,`adjustment_debit`) | Statement pills in E-30 map from these (§9). `outage_credit` is accrued by `AccrueOutageCredit` from `work.work_session.credited` (C1, D-35, `35` R-046); `fixed_unit` pays the R-111 fixed units (v1) |
| direction | text | no | check (direction = 'debit') = (line_type = 'adjustment_debit') | §7.1: sign by type |
| source_type | text | no | check in (`work_session`,`brief`,`calibration_round`,`training_module`,`review`,`ending_notice`,`referral`,`late_compensation`,`adjustment`,`hold_release`,`background_check`,`reference_letter`,`welfare_referral`,`contribution`) | `03` §6.5; `hold_release` reserved, unused at MVP (release is a line event, §3.1) |
| source_id | uuid | no | | Polymorphic |
| revision | int | no | default 0, check ≥ 0 | Bumped by supersession |
| corrects_line_id | uuid | yes | FK → pay.pay_lines(id); check (revision = 0) = (corrects_line_id is null) | The line this one replaces |
| cycle_id | uuid | no | FK → pay.pay_cycles(id) | Cycle open at accrual (earned cycle) |
| work_date_on | date | no | | Day of the work in the practitioner's IANA zone at accrual |
| placement_id | uuid | yes | | 14 placement; required when rate_source = `placement_locked` |
| engagement_id | uuid | yes | | 13 |
| project_id | uuid | yes | | 13 |
| lab_org_id | uuid | yes | | Attribute for billing linkage, **not** a tenant key; labs never read pay tables |
| brief_id | uuid | yes | | 15 brief (for E-30 "Item" column) |
| field_id | uuid | yes | | |
| level | text | yes | | Level at reservation (C18) |
| rate_source | text | no | check in (`placement_locked`,`rate_card`,`fixed_amount`,`formula`) | |
| rate_card_id | uuid | yes | FK → pay.rate_cards(id) | |
| rate_method_version_id | uuid | no | FK → pay.rate_method_versions(id) | Pay sheet version shown on E-30 (C17) |
| rate_minor | bigint | yes | check > 0 | Snapshot |
| rate_unit | text | yes | check in (`hour`,`brief`,`item`,`review`,`module`,`unit`) | |
| logged_seconds | int | yes | check ≥ 0 | Credited seconds from 15 (focus + added + outage credit) |
| paid_seconds | int | yes | check ≥ 0 and paid_seconds ≤ logged_seconds | |
| cap_seconds | int | yes | check (cap_seconds is null) or paid_seconds ≤ cap_seconds | Cap applied (C1) |
| estimate_min_seconds | int | yes | | Snapshot of brief estimate |
| estimate_max_seconds | int | yes | | |
| units | int | yes | check > 0 | For per-unit lines |
| premium_bps | int | yes | check > 0 | For `protected_premium` |
| base_line_id | uuid | yes | FK → pay.pay_lines(id) | For `protected_premium`, `overrun_top_up` |
| amount_minor | bigint | no | check ≥ 0 | |
| currency | char(3) | no | check `^[A-Z]{3}$` | Contract currency |
| billable_class | text | no | check in (`billable`,`non_billable`,`billed_at_cost`,`absorbed`) | Lab invoicing linkage (§4.16, D-33) |
| explanation_code | text | yes | | Message key for the E-30 rule note, e.g. `paid_actual_to_cap` |
| decision_record_id | uuid | yes | | Required for `adjustment_*`, `wind_down` (14's notice DR), supersession by staff |
| fraud_finding_id | uuid | yes | | 25; required for `adjustment_debit` |

Checks:
- `ck_pay_lines__hourly_amount`: `rate_unit <> 'hour' or line_type in ('wind_down','overrun_top_up','protected_premium') or amount_minor = (rate_minor * paid_seconds + 1800) / 3600` (§7.1 integer rounding, enforced in the database).
- `ck_pay_lines__debit_needs_fraud`: `line_type <> 'adjustment_debit' or (fraud_finding_id is not null and decision_record_id is not null)` (C5, X3).

Indexes: unique `uq_pay_lines__source (source_type, source_id, line_type, revision)` (idempotent accrual, `03` §6.5 plus `revision`); `ix_pay_lines__practitioner_cycle (practitioner_id, cycle_id)`; `ix_pay_lines__lab_project (lab_org_id, project_id, work_date_on) where lab_org_id is not null`; `ix_pay_lines__corrects (corrects_line_id)`. Trigger `pay_lines__append_only`. PII: none direct; `practitioner_id` is pseudonymous.

##### pay.pay_line_events
**Append-only** status transitions of a line (`03` §3.8 list plus `superseded`). Append-only ledger · practitioner-private · `pay_tax_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| pay_line_id | uuid | no | FK → pay.pay_lines(id) | |
| seq | int | no | unique (pay_line_id, seq) | 1, 2, … gapless (insert function) |
| event_type | text | no | check in (`submitted`,`accepted`,`held`,`released`,`included`,`paid`,`forfeited`,`carried_forward`,`superseded`) | |
| from_status | text | yes | | Null for the first event |
| to_status | text | no | | Equals `event_type` except `accepted` while held (stays `held`) |
| hold_id | uuid | yes | FK → pay.holds(id) | For `held`, `released`, `forfeited` |
| pay_run_id | uuid | yes | FK → pay.pay_runs(id) | For `included`, `paid`, `carried_forward` |
| payout_attempt_id | uuid | yes | FK → pay.payout_attempts(id) | For `paid`, `carried_forward` |
| superseded_by_line_id | uuid | yes | FK → pay.pay_lines(id) | For `superseded` |
| decision_record_id | uuid | yes | | Required for `held`, `released` by staff, `forfeited`, staff `superseded` |
| journal_entry_id | uuid | yes | FK → pay.journal_entries(id); not null for every type except `accepted` while held | §2.2.7 |
| cause_event_id | uuid | yes | | Outbox event that caused it |
| idempotency_key | text | no | unique `uq_pay_line_events__idem` | e.g. `accept:<line>:<cause_event_id>` |
| occurred_at | timestamptz | no | | Business time (e.g. acceptance time) |

Trigger `pay_line_events__append_only`; trigger `pay_line_events__transition_check` validates `from_status` against `pay_line_states` and the allowed table (§3.1) and updates the projection in the same statement.

##### pay.pay_line_states
Projection of each line's current status; rebuilt from events by `pay.rebuild_projections`. Projection · practitioner-private.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| pay_line_id | uuid | no | PK, FK → pay.pay_lines(id) | |
| practitioner_id | uuid | no | | Denormalised |
| line_type | text | no | | |
| direction | text | no | | |
| amount_minor | bigint | no | | |
| currency | char(3) | no | | |
| cycle_id | uuid | no | | |
| status | text | no | check in event types | §3.1 |
| is_accepted | boolean | no | default false | Acceptance recorded even while held |
| hold_id | uuid | yes | | Active hold; at most one |
| pay_run_id | uuid | yes | | Run that last included it |
| last_seq | int | no | | |
| updated_at | timestamptz | no | | |

Indexes: `ix_pay_line_states__payable (practitioner_id, currency) where status in ('accepted','released','carried_forward')`; `ix_pay_line_states__status (status)`.

##### pay.adjustments
**Append-only.** A staff-created correction or remedy that produces one `adjustment_credit` or `adjustment_debit` line. Append-only ledger · practitioner-private · `pay_tax_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `adj` |
| practitioner_id | uuid | no | | |
| direction | text | no | check in (`credit`,`debit`) | |
| amount_minor | bigint | no | check > 0 | |
| currency | char(3) | no | | |
| reason_code | text | no | | Family `PAY-ADJ` (new family, to add to 18's taxonomy): `time_underpaid`, `rate_underpaid`, `work_missing`, `remedy_compensation`, `dispute_outcome`, `fraud_offset` |
| related_line_id | uuid | yes | FK → pay.pay_lines(id) | |
| pay_dispute_id | uuid | yes | FK → pay.pay_disputes(id) | |
| remedy_id | uuid | yes | | 18 `remedies.id` |
| fraud_finding_id | uuid | yes | check (direction = 'credit') or fraud_finding_id is not null | 25 |
| decision_record_id | uuid | no | | `PAY-ADJ/*` DR |
| requested_by | uuid | no | | |
| approved_by | uuid | yes | check approved_by <> requested_by | Required for debit and for credits above `pay.adjustment_two_person_threshold_minor` |

Trigger `adjustments__append_only`.

##### pay.wind_down_calculations
**Append-only.** Inputs and result of each wind-down calculation for an ending notice (C2, D-27). Append-only ledger · practitioner-private · `pay_tax_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `wdc` |
| ending_notice_id | uuid | no | | 14 |
| placement_id | uuid | no | | 14 |
| practitioner_id | uuid | no | | |
| revision | int | no | unique (ending_notice_id, revision) | Amendments add revisions |
| as_of_at | timestamptz | no | | Instant the inputs were read |
| notice_days_required | int | no | check ≥ 0 | From placement terms |
| notice_days_given | int | no | check ≥ 0 | |
| shortfall_days | int | no | check = greatest(notice_days_required - notice_days_given, 0) | Calendar days |
| hours_reduction_bps | int | yes | check between 1 and 10000 | Partial ending (D-03): share of hours lost; null = full ending |
| expected_hours_rule | text | no | check in (`offer_hours`,`trailing_4_week_average`,`higher_of`) | From parameter `C2.wind_down_expected_hours_rule` (D-27, default `higher_of`: offer hours vs trailing 4-week average, `35` R-105) |
| expected_hours_rule_version | int | no | | Version of the rule parameter used, so D-27 can change the rule by version without rewriting history (R-105) |
| offer_seconds_per_week | int | no | check ≥ 0 | From placement terms |
| trailing_seconds_per_week | int | no | check ≥ 0 | From this module's paid lines for the placement over the last 28 days |
| expected_seconds_per_week | int | no | | Per the rule |
| shortfall_expected_seconds | bigint | no | | `(expected_seconds_per_week × shortfall_days × reduction + 3) / 7` |
| locked_rate_minor | bigint | no | check > 0 | Hourly locked rate; per-unit placements use the hourly equivalent = locked unit rate × 3600 ÷ midpoint of the card's estimate range, shown on the Pay sheet and the notice (`35` R-105) |
| currency | char(3) | no | | |
| amount_minor | bigint | no | check ≥ 0 | `(locked_rate_minor × shortfall_expected_seconds + 1800) / 3600` |
| formula_version | text | no | | `wd_v1` |
| calculation_sha256 | char(64) | no | | Hash of canonical inputs + result; returned by `CalculateWindDown` and echoed in 14's event |
| promised_amount_minor | bigint | yes | | Amount stated in the issued notice |
| mismatch | boolean | no | default false | Recomputed ≠ promised; alert. The notice amount is a floor: higher recomputation → top-up line; lower → nothing changes (`35` R-102) |
| practitioner_agreement_dr_id | uuid | yes | | From 14's amended or withdrawn notice; required for any reduction or withdrawal (`35` R-060) |
| accrued_line_id | uuid | yes | | Line created from this revision |
| billable_class | text | no | check in (`billed_at_cost`,`absorbed`) | From `labs.engagements.wind_down_billing` (`absorbed` default until D-33 is decided, `35` R-104) |

Trigger `wind_down_calculations__append_only`.

##### pay.late_pay_incidents
A missed published pay date for a run item or a released hold, and its credit (C5, D-28). Mutable aggregate · practitioner-private · `pay_tax_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `lpi` |
| practitioner_id | uuid | no | | |
| subject_type | text | no | check in (`pay_run_item`,`hold_release`) | |
| pay_run_item_id | uuid | yes | unique where not null | |
| hold_id | uuid | yes | unique where not null | Released hold paid later than the date it would have been paid (D-28 recommendation) |
| scheduled_pay_on | date | no | | The published date missed |
| paid_on | date | yes | | Date funds were sent to the rail |
| business_days_late | int | no | default 0 | Business calendar of the contracting entity |
| affected_amount_minor | bigint | no | check > 0 | |
| currency | char(3) | no | | |
| cause | text | no | check in (`our_processing`,`funding_shortfall`,`provider_outage`,`rail_delay`,`practitioner_details`,`fraud_hold_with_finding`,`released_hold`) | Plain categories shown on E-34 |
| compensable | boolean | no | | False only for `practitioner_details` and `fraud_hold_with_finding` (needs DR) |
| parameter_snapshot | jsonb | no | | Late-credit parameter values and versions at detection |
| accrued_credit_minor | bigint | no | default 0 | Live while `open` ("credit accrues daily", E-34) |
| credit_line_id | uuid | yes | FK → pay.pay_lines(id) | |
| classification_dr_id | uuid | yes | | Required when `compensable = false` |
| status | text | no | check in (`open`,`credited`,`not_compensable`) | §3.12 |

#### 2.2.4 Holds and pay queries

##### pay.holds
Specific lines kept aside while a named basis is reviewed (C5, X4). Mutable aggregate · practitioner-private · `pay_tax_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `hld` |
| practitioner_id | uuid | no | | |
| reason_code | text | no | | `PAY-HOLD/*` (A §0.6): `open_fraud_investigation`, `disputed_time_on_submission`, `rail_failure` |
| basis_type | text | no | check in (`account_review`,`ts_case`,`pay_dispute`,`review`) | |
| basis_id | uuid | no | | 18 account review, 25 case, own pay dispute, 16 review. **Not null** (X4) |
| status | text | no | check in (`proposed`,`active`,`resolved`,`rejected`) | §3.3 |
| resolution | text | yes | check in (`released_in_full`,`partly_forfeited`,`forfeited_in_full`); required when `resolved` | |
| proposed_by | uuid | no | | Staff user (or the approver of 25's restriction, carried on 18's event) |
| proposed_dr_id | uuid | no | | |
| approved_by | uuid | yes | check approved_by <> proposed_by | Second person (A §0.5); conflict-checked through 18's exclusions |
| approved_dr_id | uuid | yes | | |
| held_amount_minor | bigint | no | default 0 | Sum at activation, informational |
| currency | char(3) | no | | |
| hold_sla_clock_id | uuid | yes | | `SLA-HOLD-REVIEW` (26) |
| release_sla_clock_id | uuid | yes | | `SLA-RELEASE`, started at release |
| activated_at | timestamptz | yes | | |
| resolved_at | timestamptz | yes | | |
| resolved_dr_id | uuid | yes | | |

Indexes: `ix_holds__practitioner_status (practitioner_id, status)`; `ix_holds__basis (basis_type, basis_id)`.

##### pay.hold_lines
**Append-only** membership of lines in a hold. Append-only ledger · practitioner-private.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| hold_id | uuid | no | FK → pay.holds(id) | |
| pay_line_id | uuid | no | FK → pay.pay_lines(id) | |
| amount_minor | bigint | no | | Snapshot |

Unique `uq_hold_lines__hold_line (hold_id, pay_line_id)`. "One active hold per line" is enforced by `pay_line_states.hold_id` in the transition trigger.

##### pay.pay_disputes
A practitioner's (or staff-opened) query about specific lines; UI "Pay query" `PQ-…` (E-32, A-19). Mutable aggregate · practitioner-private · `pay_tax_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `pqy` |
| ref | text | no | unique `uq_pay_disputes__ref`; check `^PQ-[0-9A-HJKMNP-TV-Z]{6}$` | Random Crockford (§3.3) |
| practitioner_id | uuid | no | | |
| opened_by_kind | text | no | check in (`practitioner`,`staff`) | Staff-opened when a run exception is sent for review (A-17) |
| category | text | no | check in (`time_wrong`,`rate_wrong`,`work_missing`,`held_amount`,`other`) | E-30 query panel |
| statement_id | uuid | yes | FK → pay.statements(id) | |
| amount_in_question_minor | bigint | yes | check ≥ 0 | |
| expected_amount_minor | bigint | yes | check ≥ 0 | "What should it be?" |
| currency | char(3) | no | | |
| status | text | no | check in (`received`,`with_finance`,`needs_input`,`resolved`,`in_second_review`,`escalated`,`withdrawn`) | §3.4; UI labels per E-32 |
| decision_level | int | no | default 0, check between 0 and 3 | 1 finance, 2 second-line finance, 3 appeal (18) |
| outcome | text | yes | check in (`paid_in_full`,`paid_in_part`,`no_change`) | |
| assigned_to | uuid | yes | | Finance owner (role + first name shown, E-32) |
| decided_by | uuid | yes | | |
| decision_dr_id | uuid | yes | | |
| second_reviewer_id | uuid | yes | check second_reviewer_id <> decided_by | |
| appeal_id | uuid | yes | | 18 appeal when escalated |
| sla_clock_id | uuid | yes | | `SLA-DISPUTE` |
| acknowledge_by_at | timestamptz | yes | | ≤ `C5.dispute_ack_business_days` |
| decide_by_on | date | yes | | Shown as a date (P5) |
| second_review_window_ends_at | timestamptz | yes | | `C5.dispute_second_review_window_days` after decision |

Index `ix_pay_disputes__practitioner_status (practitioner_id, status)`; `ix_pay_disputes__queue (status, decide_by_on)`.

##### pay.pay_dispute_lines
**Append-only** link between a query and the lines it questions.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| pay_dispute_id | uuid | no | FK | |
| pay_line_id | uuid | no | FK | Unique (pay_dispute_id, pay_line_id) |

##### pay.pay_dispute_messages
**Append-only** thread ("Add information", finance replies, decision notice). Bodies are stored by hash (§8.4).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| pay_dispute_id | uuid | no | FK | |
| author_kind | text | no | check in (`practitioner`,`staff`,`system`) | |
| author_user_id | uuid | yes | | |
| kind | text | no | check in (`message`,`information_request`,`decision_notice`) | |
| body_sha256 | char(64) | no | FK → pay.pay_dispute_message_texts(body_sha256) | |
| attachment_file_ids | uuid[] | no | default '{}', check cardinality ≤ 5 | E-32: ≤ 5 files, 10 MB, PDF/PNG/JPG |

##### pay.pay_dispute_message_texts
Erasable companion holding message text (may contain personal data). Only `app_retention` may delete. · `pay_dispute_text`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| body_sha256 | char(64) | no | PK | |
| body | text | no | check length between 1 and 5000 | `pii:direct` possible |

#### 2.2.5 Pay runs and payouts

##### pay.pay_runs
The batch that pays a cycle (scheduled) or a release, retry or closure (ad hoc). Mutable aggregate · staff-only · `pay_tax_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `run` |
| kind | text | no | check in (`scheduled`,`ad_hoc`) | |
| cycle_id | uuid | yes | FK; check (kind = 'scheduled') = (cycle_id is not null) | |
| ad_hoc_purpose | text | yes | check in (`hold_release`,`retry`,`closure_final_pay`,`late_remediation`); required when ad hoc | |
| scheduled_pay_on | date | no | | Published date (ad hoc: target date) |
| send_not_before_at | timestamptz | no | | |
| status | text | no | check in (`draft`,`ready`,`approved`,`sending`,`sent`,`partially_failed`,`late`,`settled`) | §3.5 |
| prepared_at | timestamptz | yes | | Last `PreparePayRun` |
| inputs_sha256 | char(64) | yes | | Hash of the selected line IDs and amounts; approval binds to it |
| ready_by | uuid | yes | | `finance_preparer` who marked ready |
| ready_at | timestamptz | yes | | |
| approved_by | uuid | yes | check approved_by <> ready_by | Two-person (A-16, C5) |
| approved_at | timestamptz | yes | | |
| approval_dr_id | uuid | yes | | `PAY-RUN/approve` |
| sending_started_at | timestamptz | yes | | |
| sent_at | timestamptz | yes | | All items sent to the rail or definitively failed |
| settled_at | timestamptz | yes | | |
| was_late | boolean | no | default false | Sticky once set |
| late_business_days | int | no | default 0 | |
| sla_clock_id | uuid | yes | | `SLA-PAY-RUN` |
| checks | jsonb | no | default '{}' | Pre-run check results (A-16 §4); zod `PayRunChecksV1` |
| funding | jsonb | no | default '[]' | Per provider account: required, available, as of; zod `PayRunFundingV1` |
| totals | jsonb | no | default '[]' | Per currency and line type; projection for A-16/A-17 |
| item_count | int | no | default 0 | |

Partial unique `uq_pay_runs__scheduled_cycle (cycle_id) where kind = 'scheduled'`. Index `ix_pay_runs__status_date (status, scheduled_pay_on)`.

##### pay.pay_run_items
One payout per practitioner × payout method × currency in a run. Mutable aggregate · staff-only (practitioner reads own via query) · `pay_tax_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `pri` |
| pay_run_id | uuid | no | FK | |
| practitioner_id | uuid | no | | |
| payout_method_id | uuid | yes | FK → pay.payout_methods(id) | Null when excluded for no method |
| provider_account_id | uuid | yes | FK | |
| currency | char(3) | no | | Source currency |
| credit_minor | bigint | no | check ≥ 0 | Sum of credit lines |
| debit_minor | bigint | no | default 0, check ≥ 0 and debit_minor ≤ credit_minor | Fraud offsets only |
| net_amount_minor | bigint | no | check = credit_minor - debit_minor | |
| line_count | int | no | | |
| status | text | no | check in (`proposed`,`excluded`,`included`,`sending`,`in_transit`,`paid`,`failed`,`returned`) | §3.6 |
| exclusion_reason | text | yes | check in (`no_ready_method`,`method_change_hold`,`below_minimum`,`tax_profile_missing`,`exception_unresolved`,`payee_closed`) | Lines stay payable; never forfeited |
| estimated_destination_amount_minor | bigint | yes | | From locked FX (display only) |
| destination_currency | char(3) | yes | | |
| fx_rate_id | uuid | yes | FK → pay.fx_rates(id) | |

Unique `uq_pay_run_items__key (pay_run_id, practitioner_id, currency, coalesce(payout_method_id,'00000000-0000-0000-0000-000000000000'))`.

##### pay.pay_run_item_lines
**Append-only** lines bundled into an item (written at approval).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| pay_run_item_id | uuid | no | FK | |
| pay_line_id | uuid | no | FK | Unique (pay_run_item_id, pay_line_id) |
| amount_minor | bigint | no | | |
| direction | text | no | | |

"A line is in at most one live item" is enforced by the `included` transition (only from payable statuses) and test `pay.run.line_included_once`.

##### pay.pay_run_exceptions
Lines or items needing a human decision before approval (A-17 §4). Mutable · staff-only.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| pay_run_id | uuid | no | FK | |
| pay_run_item_id | uuid | yes | FK | |
| pay_line_id | uuid | yes | FK | |
| exception_type | text | no | check in (`time_edit_over_threshold`,`amount_over_median_multiple`,`work_log_mismatch`,`rate_below_lock`,`method_not_ready`,`tax_profile_missing`,`below_minimum`,`hold_sla_at_risk`,`funding_shortfall`,`reconciliation_blocking`,`fx_missing`) | |
| severity | text | no | check in (`blocking`,`warning`) | Blocking types listed in §10.1 PAY-I12 |
| status | text | no | check in (`open`,`resolved`) | |
| resolution | text | yes | check in (`pay`,`hold_for_review`,`exclude_carry`,`explained`) | Exceptions cannot be silently dropped (A-17) |
| resolved_by | uuid | yes | | |
| resolution_dr_id | uuid | yes | | Required for `pay` and `hold_for_review` |
| resolution_note | text | yes | check length ≤ 1000 | Staff text; `pii:indirect` |

Unique `uq_pay_run_exceptions__key (pay_run_id, exception_type, coalesce(pay_line_id, pay_run_item_id))`.

##### pay.payout_attempts
One instruction to a provider for a run item. Mutable aggregate (guarded transitions; history in `payout_attempt_events`) · staff-only · `pay_operational`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `pyt` |
| pay_run_item_id | uuid | no | FK | |
| attempt_no | int | no | unique (pay_run_item_id, attempt_no) | |
| idempotency_key | text | no | unique `uq_payout_attempts__idem` | `pyt_<typed id>`; sent as Stripe `Idempotency-Key` / Wise `customerTransactionId` (UUID form) |
| provider_account_id | uuid | no | FK | |
| rail | text | no | | |
| provider_object_type | text | no | check in (`stripe_transfer`,`stripe_outbound_payment`,`wise_transfer`) | |
| provider_transfer_ref | text | yes | unique (provider_account_id, provider_transfer_ref) where not null | `tr_…`, outbound payment ID, Wise transfer ID |
| provider_payout_ref | text | yes | | Connect connected-account payout `po_…` (manual payouts, §4.5) |
| our_reference | text | no | | Typed ID put in provider metadata / Wise reference |
| amount_minor | bigint | no | check > 0 | Equals item net |
| currency | char(3) | no | | |
| destination_amount_minor | bigint | yes | | From provider |
| destination_currency | char(3) | yes | | |
| provider_fx_rate | numeric(20,10) | yes | | Actual rate from provider |
| fee_minor | bigint | yes | | From provider/report |
| fee_currency | char(3) | yes | | |
| status | text | no | check in (`created`,`submitting`,`unknown`,`submitted`,`in_transit`,`paid`,`failed`,`returned`,`cancelled`) | §3.7 |
| failure_code | text | yes | check in (`account_closed`,`invalid_account`,`payee_restricted`,`insufficient_platform_balance`,`provider_outage`,`rate_limited`,`compliance_review`,`currency_unsupported`,`other`) | Normalised by the ACL |
| failure_class | text | yes | check in (`retryable`,`definitive`,`practitioner_action`) | |
| provider_failure_code | text | yes | | Raw, for support |
| next_retry_at | timestamptz | yes | | |
| submitted_at | timestamptz | yes | | |
| in_transit_at | timestamptz | yes | | Funds left our balance: stops `SLA-PAY-RUN` for this item |
| paid_at | timestamptz | yes | | |
| failed_at | timestamptz | yes | | |
| returned_at | timestamptz | yes | | |

Partial unique `uq_payout_attempts__one_live (pay_run_item_id) where status not in ('failed','cancelled')` — at most one attempt that could still move money. Index `ix_payout_attempts__status_retry (status, next_retry_at)`.

##### pay.payout_attempt_events
**Append-only** provider-facing history of an attempt (command, webhook, poll, reconciliation).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| payout_attempt_id | uuid | no | FK | |
| from_status | text | yes | | |
| to_status | text | no | | |
| source | text | no | check in (`command`,`webhook`,`poll`,`reconciliation`) | |
| webhook_inbox_id | uuid | yes | | 26 raw payload |
| provider_event_ref | text | yes | unique (payout_attempt_id, provider_event_ref) where not null | Dedupe of provider events |
| journal_entry_id | uuid | yes | FK → pay.journal_entries(id) | |
| occurred_at | timestamptz | no | | Provider time |

##### pay.fx_rates
**Append-only** FX rates: reference rates for display and the provider's actual rate.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| base_currency | char(3) | no | | |
| quote_currency | char(3) | no | check <> base_currency | |
| rate | numeric(20,10) | no | check > 0 | §7.1 |
| source | text | no | check in (`ecb_reference`,`stripe_quote`,`wise_quote`,`provider_actual`) | ECB reference rates are free (assumption; no FX vendor in `02`) |
| fetched_at | timestamptz | no | | |
| pay_run_id | uuid | yes | FK | Locked for a run (A-16 pre-run check) |

Index `ix_fx_rates__pair_time (base_currency, quote_currency, fetched_at desc)`.

#### 2.2.6 Statements

##### pay.statements
**Append-only.** The immutable per-cycle (or supplementary) document of a practitioner's lines. Inserted only at publication, in the run approval transaction (§4.4). Append-only ledger · practitioner-private · `pay_tax_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `stm` |
| ref | text | no | unique; check `^ST-[0-9A-HJKMNP-TV-Z]{6}$` | "Statement no." (E-30) |
| practitioner_id | uuid | no | | |
| kind | text | no | check in (`cycle`,`supplementary`,`correction`) | Ad-hoc runs publish `supplementary` |
| cycle_id | uuid | yes | FK | |
| pay_run_id | uuid | no | FK | |
| corrects_statement_id | uuid | yes | FK → pay.statements(id); required when `correction` | |
| contracting_entity_id | uuid | no | FK | |
| rate_method_version_id | uuid | no | FK | Pay sheet version (C17) |
| payout_method_id | uuid | yes | | |
| payout_display_hint | text | yes | | Snapshot "Bank ••4421 · EUR"; `pii:indirect` |
| tax_profile_id | uuid | yes | | Form on file |
| currency | char(3) | no | | |
| gross_minor | bigint | no | check ≥ 0 | Credit lines paid in this statement (excl. credits below) |
| credits_minor | bigint | no | check ≥ 0 | Late credits, released holds, adjustment credits |
| held_minor | bigint | no | check ≥ 0 | Held aside at publication (shown, not deducted) |
| debits_minor | bigint | no | check ≥ 0 | Fraud offsets |
| net_minor | bigint | no | check = gross_minor + credits_minor - debits_minor | "Net paid" |
| line_count | int | no | | |
| fx_rate_id | uuid | yes | | Rate, source and timestamp printed (E-30 footer) |
| content_schema_version | int | no | default 1 | |
| document_sha256 | char(64) | no | | Hash of the canonical statement JSON (header + lines); re-derived nightly |
| published_at | timestamptz | no | | |

Unique `uq_statements__run_practitioner (pay_run_id, practitioner_id, currency) where kind <> 'correction'`. Index `ix_statements__practitioner_published (practitioner_id, published_at desc)`.

##### pay.statement_lines
**Append-only** snapshot of each line as shown.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| statement_id | uuid | no | FK | |
| line_no | int | no | unique (statement_id, line_no) | |
| pay_line_id | uuid | no | FK | |
| presentation_group | text | no | | Engagement ID or `qualification_and_training` (E-30) |
| line_type | text | no | | |
| status_at_publication | text | no | check in (`paid`,`held`,`released`,`carried_forward`,`pending`) | `pending` = shown for information, not in net |
| amount_minor | bigint | no | | |
| direction | text | no | | |
| logged_seconds | int | yes | | |
| paid_seconds | int | yes | | |
| cap_seconds | int | yes | | |
| estimate_min_seconds | int | yes | | |
| estimate_max_seconds | int | yes | | |
| rate_minor | bigint | yes | | |
| rate_unit | text | yes | | |
| explanation_code | text | yes | | |
| related_statement_id | uuid | yes | FK | "Released on [date] in statement [no.]" |

##### pay.statement_documents
**Append-only** renderings (PDF, CSV) of a statement; may be re-rendered with a new renderer version, never with new content.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| statement_id | uuid | no | FK | |
| format | text | no | check in (`pdf`,`csv`) | |
| file_id | uuid | no | | Bucket `statements`, path `p/<practitioner_id>/pay/statements/<id>/…` |
| file_sha256 | char(64) | no | | |
| content_sha256 | char(64) | no | check = statement's `document_sha256` (trigger) | Proves the rendering is of the published content |
| renderer_version | text | no | | |

Unique (statement_id, format, renderer_version).

#### 2.2.7 Pay journal (double-entry accounting)

The journal is the module's books for practitioner pay: a chart of accounts with a practitioner sub-ledger and a provider-account sub-ledger, balanced immutable journal entries, and balance projections. It does not hold lab receivables or revenue (13 owns invoices); the boundary is the `pay_funding` equity/clearing account that the business funds. Rules:

1. **Double entry.** Every entry has ≥ 2 postings; for each currency in the entry, Σ debits = Σ credits. Cross-currency movements post two balanced single-currency legs through FX accounts.
2. **Positive amounts, explicit side.** `amount_minor > 0` with `direction` `debit` or `credit` (§7.1 "signs by type").
3. **One path in.** Only `pay.post_journal_entry(entry jsonb, postings jsonb)` (security definer, owned by `pay_journal_owner`) inserts entries and postings. `writer_pay` has `EXECUTE` on it and no `INSERT` on the journal tables. The function validates balance per currency, account currency, account status, period status, non-negative rules, and idempotency; it updates `gl_account_balances` in the same transaction with row locks taken in `gl_account_id` order (deadlock-free).
4. **Immutability.** Entries and postings are append-only (trigger `platform.forbid_mutation()`, no update/delete grants or policies).
5. **Corrections by reversal.** A wrong entry is never edited: `reverse_journal_entry(entry_id, reason)` posts the mirror image with `reverses_entry_id` set (unique: an entry is reversed at most once; a reversal is never itself reversed — the correct entry is posted fresh). Line-level corrections (supersession, §4.11) reverse the line's current position and post the replacement.
6. **No backdating into closed periods.** `effective_at` must fall in an `open` accounting period; corrections of closed periods post in the current period with `corrects_period_key` set.
7. **Practitioner balances never go negative.** Accounts flagged `allow_negative = false` (all practitioner liabilities) reject postings that would overdraw them; the domain must order events so they never do.
8. **Hash per entry; chain in v1.** `row_sha256` = SHA-256 of the canonical entry + postings JSON. In v1 `prev_sha256` links entries in a daily chain anchored with the DR chain (`00` §8.2 item 4, ADR-0013).

**Chart of accounts** (seeded by migration; practitioner and provider sub-accounts opened lazily by the posting function):

| Code | Name | Class | Normal | Sub-ledger | Allow negative | Purpose |
|---|---|---|---|---|---|---|
| 1010 | `bank_operating` | asset | debit | contracting entity × currency | yes | Business bank account; reconciled manually from bank CSV (v1) |
| 1020 | `provider_balance` | asset | debit | provider account | no | Platform balance at Stripe / Stripe financial account / Wise balance |
| 1030 | `payouts_in_transit` | asset | debit | provider account | no | Left our provider balance, not yet confirmed paid |
| 1040 | `funding_in_transit` | asset | debit | provider account | no | Top-up initiated from bank, not yet landed at the provider |
| 1090 | `fx_clearing` | asset | debit | currency | yes | Two-leg cross-currency conversions (v1; at MVP we send in the source currency and the provider converts, so no conversion entries arise) |
| 2010 | `payable_pending_review` | liability | credit | practitioner × currency | no | Submitted, awaiting acceptance (D-26 sub-state "Submitted") |
| 2020 | `payable_accepted` | liability | credit | practitioner × currency | no | Accepted, released or carried forward: "will be paid" |
| 2030 | `payable_held` | liability | credit | practitioner × currency | no | Held aside (C5) |
| 2040 | `payable_in_payment` | liability | credit | practitioner × currency | no | Included in an approved run; payout instructed |
| 2900 | `suspense_unmatched` | liability | credit | provider account | yes | Provider credits we cannot attribute yet (reconciliation only) |
| 3010 | `pay_funding` | equity | credit | contracting entity × currency | yes | Money the business commits to pay (boundary to 13 / accounting) |
| 4200 | `fx_gain` | income | credit | currency | yes | |
| 5010–5095 | `pay_expense_<line_type>` | expense | debit | currency | yes | One account per credit line type (5010 brief_time, 5011 brief_unit, 5012 overrun_top_up, 5020 qualification_time, 5030 training_time, 5040 calibration_time, 5050 review_time, 5060 screening_time, 5065 standby_time, 5066 outage_credit, 5067 fixed_unit, 5070 protected_premium, 5080 wind_down, 5090 late_credit, 5091 referral_bonus, 5095 adjustment_credit) |
| 5100 | `payout_fees` | expense | debit | provider account | yes | Provider fees (rail, FX, account fees) |
| 5200 | `fx_loss` | expense | debit | currency | yes | |
| 5900 | `pay_forfeited` | expense (contra) | credit | currency | yes | Forfeited held lines and fraud offsets; only entries carrying a fraud-finding DR may post here |

**Posting rules** (pure function `domain/postingRules.ts`; each row is one journal entry; `E(t)` = the expense account for line type `t`; practitioner accounts are the line's practitioner and currency):

| Trigger (line event or cash event) | Debit | Credit | `entry_type` |
|---|---|---|---|
| Line accrued awaiting acceptance (`submitted`) | `E(type)` | 2010 | `accrual` |
| Line accrued already accepted (first event `accepted`) | `E(type)` | 2020 | `accrual` |
| `accepted` from `submitted` | 2010 | 2020 | `acceptance` |
| `accepted` while `held` | — (no entry; flag only) | — | — |
| `held` from `accepted`/`released`/`carried_forward` | 2020 | 2030 | `hold` |
| `held` from `submitted` | 2010 | 2030 | `hold` |
| `released`, line accepted | 2030 | 2020 | `release` |
| `released`, line not yet accepted (→ `submitted`) | 2030 | 2010 | `release` |
| `included` (credit line, run approved) | 2020 | 2040 | `inclusion` |
| `included` (debit line, fraud offset) | 2040 | 5900 | `inclusion` |
| `adjustment_debit` accrued (first event `accepted`, offset) | — no entry until inclusion (it only reduces the item net) | — | — |
| Payout attempt `in_transit` (provider debited our balance) | 1030 | 1020 | `payout_sent` |
| Payout attempt `paid` (line event `paid` for every line in the item) | 2040 | 1030 | `payout_settled` |
| Attempt `failed` before any debit | — cash; lines `carried_forward`: 2040 → 2020 | — | `payout_failed` |
| Attempt `failed` after debit (funds back to balance) | 1020 | 1030; plus 2040 → 2020 | `payout_failed` |
| Attempt `returned` after `paid` (liability revives) | 1020 | 2020 | `payout_returned` |
| `forfeited` (fraud finding, two-person) | 2030 | 5900 | `forfeiture` |
| `superseded` | reverse the line's current position: status account (2010/2020/2030) | `E(type)` | `reversal` |
| Provider fee reported | 5100 | 1020 | `fee` |
| Top-up initiated (finance records it) | 1040 | 1010 | `funding` |
| Top-up landed (provider report) | 1020 | 1040 | `funding` |
| Business commits funds to the bank operating account (manual, v1) | 1010 | 3010 | `funding` |
| FX conversion inside a provider (v1, e.g. a Wise balance conversion USD→EUR) | leg USD: 1090(USD); leg EUR: 1020(EUR) | leg USD: 1020(USD); leg EUR: 1090(EUR) | `fx_conversion` |
| Period-end FX revaluation of 1090 (v1) | 5200 or 1090 | 1090 or 4200 | `fx_conversion` |

Derived practitioner figures (E-29, A-18): Pending "Submitted" = 2010; Pending "Accepted" = 2020; Held aside = 2030; Processing = 2040; Paid to date = Σ debits to 2040 from `payout_settled` − Σ `payout_returned` credits to 2020. The nightly reconciliation proves these equal the line-state sums (§4.12).

##### pay.gl_accounts
Chart of accounts plus sub-ledger accounts. Mutable reference (append + status only) · staff-only.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `gla` |
| code | text | no | check `^[0-9]{4}$` | From the chart |
| name | text | no | | |
| account_class | text | no | check in (`asset`,`liability`,`equity`,`income`,`expense`) | |
| normal_side | text | no | check in (`debit`,`credit`) | |
| is_contra | boolean | no | default false | 5900 |
| allow_negative | boolean | no | | Per chart |
| subledger_type | text | no | check in (`none`,`practitioner`,`provider_account`,`contracting_entity`) | |
| practitioner_id | uuid | yes | check (subledger_type = 'practitioner') = (practitioner_id is not null) | |
| provider_account_id | uuid | yes | FK → pay.provider_accounts(id) | |
| contracting_entity_id | uuid | yes | FK | |
| currency | char(3) | no | | Single currency per account |
| status | text | no | check in (`open`,`closed`) | Closed only at zero balance |

Unique `uq_gl_accounts__key (code, currency, coalesce(practitioner_id, provider_account_id, contracting_entity_id, '00000000-0000-0000-0000-000000000000'))`.

##### pay.journal_entries
**Append-only.** Header of one balanced accounting event. Append-only ledger · staff-only · `pay_tax_records`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `jre` |
| entry_type | text | no | check in (`accrual`,`acceptance`,`hold`,`release`,`inclusion`,`payout_sent`,`payout_settled`,`payout_failed`,`payout_returned`,`forfeiture`,`reversal`,`fee`,`funding`,`fx_conversion`,`correction`) | |
| effective_at | timestamptz | no | | Accounting time |
| period_key | text | no | FK → pay.accounting_periods(period_key) | `YYYY-MM` (UTC) of `effective_at` |
| corrects_period_key | text | yes | | For corrections of a closed period |
| source_type | text | no | check in (`pay_line_event`,`payout_attempt_event`,`provider_report_line`,`reconciliation_exception`,`manual`) | |
| source_id | uuid | no | | |
| reverses_entry_id | uuid | yes | unique `uq_journal_entries__reverses`; FK → pay.journal_entries(id) | |
| decision_record_id | uuid | yes | | Required for `forfeiture`, `correction`, `manual` sources |
| idempotency_key | text | no | unique `uq_journal_entries__idem` | e.g. `ple:<pay_line_event_id>`, `pae:<payout_attempt_event_id>`, `prl:<report_line_id>:fee` |
| description_code | text | no | | Message key; no free text |
| posting_count | int | no | check ≥ 2 | |
| row_sha256 | char(64) | no | | |
| prev_sha256 | char(64) | yes | | v1 chain |

Indexes: `ix_journal_entries__source (source_type, source_id)`; `ix_journal_entries__period (period_key, effective_at)`. Trigger `journal_entries__append_only`.

##### pay.journal_postings
**Append-only.** The debit and credit legs.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| journal_entry_id | uuid | no | FK | |
| line_no | int | no | unique (journal_entry_id, line_no) | |
| gl_account_id | uuid | no | FK → pay.gl_accounts(id) | |
| direction | text | no | check in (`debit`,`credit`) | |
| amount_minor | bigint | no | check > 0 | |
| currency | char(3) | no | | Must equal the account's currency (function + trigger) |
| pay_line_id | uuid | yes | FK → pay.pay_lines(id) | Sub-ledger traceability |
| practitioner_id | uuid | yes | | Denormalised from the account |
| payout_attempt_id | uuid | yes | FK | |

Indexes: `ix_journal_postings__account (gl_account_id, journal_entry_id)`; `ix_journal_postings__line (pay_line_id)`; `ix_journal_postings__practitioner (practitioner_id, currency)`. Trigger `journal_postings__append_only`. Constraint trigger `journal_postings__balanced` (`deferrable initially deferred`, after insert, per statement) re-checks Σ per (entry, currency) at commit as a backstop to the function.

##### pay.gl_account_balances
Projection of balances, updated by the posting function; rebuilt and compared nightly. Projection · staff-only (practitioners read derived figures through queries).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| gl_account_id | uuid | no | PK, FK | |
| debit_total_minor | bigint | no | default 0 | |
| credit_total_minor | bigint | no | default 0 | |
| balance_minor | bigint | no | | Signed by normal side: normal debit → debits − credits |
| last_journal_entry_id | uuid | yes | | |
| updated_at | timestamptz | no | | |

Check `ck_gl_account_balances__non_negative` enforced in the function for `allow_negative = false` accounts.

##### pay.accounting_periods
Monthly periods for export to the company's accounting system. Mutable · staff-only.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| period_key | text | no | PK, check `^[0-9]{4}-[0-9]{2}$` | |
| status | text | no | check in (`open`,`closing`,`closed`) | §3.13 |
| closed_by | uuid | yes | | `finance_approver` |
| close_dr_id | uuid | yes | | |
| export_file_id | uuid | yes | | Journal CSV export in R2 (`02` row 8) |
| trial_balance_sha256 | char(64) | yes | | Hash of the trial balance at close |

#### 2.2.8 Reconciliation

##### pay.reconciliation_runs
One reconciliation pass of a given kind over a time window. Mutable · staff-only · `pay_operational`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `rcn` |
| kind | text | no | check in (`provider_transactions`,`provider_balance`,`ledger_integrity`,`subledger_vs_lines`,`work_log_vs_lines`,`statement_rederivation`) | §4.12 |
| provider_account_id | uuid | yes | FK; required for provider kinds | |
| window_start_at | timestamptz | no | | |
| window_end_at | timestamptz | no | check > window_start_at | |
| attempt | int | no | default 1 | Re-runs of the same window increment |
| status | text | no | check in (`running`,`completed`,`completed_with_exceptions`,`failed`) | |
| matched_count | int | no | default 0 | |
| exception_count | int | no | default 0 | |
| job_run_id | uuid | yes | | 26 |
| started_at | timestamptz | no | | |
| finished_at | timestamptz | yes | | |

Unique `uq_reconciliation_runs__window (kind, coalesce(provider_account_id,'00000000-0000-0000-0000-000000000000'), window_start_at, window_end_at, attempt)`.

##### pay.provider_report_lines
**Append-only** normalised rows from provider reports (Stripe balance transactions, connected-account payouts, outbound payments; Wise balance statements).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `prl` |
| provider_account_id | uuid | no | FK | |
| report_source | text | no | check in (`stripe_balance_transactions`,`stripe_connected_payouts`,`stripe_outbound_payments`,`wise_balance_statement`) | |
| external_id | text | no | unique (provider_account_id, external_id) | `txn_…`, statement reference number |
| entry_type | text | no | check in (`transfer`,`transfer_reversal`,`payout`,`payout_failure`,`outbound_payment`,`outbound_return`,`fee`,`topup`,`fx_conversion`,`adjustment`,`other`) | |
| direction | text | no | check in (`debit`,`credit`) | From our balance's point of view |
| amount_minor | bigint | no | check ≥ 0 | Gross |
| fee_minor | bigint | no | default 0 | |
| net_minor | bigint | no | | |
| currency | char(3) | no | | |
| provider_object_ref | text | yes | | `tr_…`, transfer ID |
| our_reference | text | yes | | Typed attempt ID from metadata |
| occurred_at | timestamptz | no | | |
| available_on | date | yes | | |
| raw_sha256 | char(64) | no | | Raw row kept in storage `s/pay/provider_reports/…` |
| ingested_by_run_id | uuid | no | FK → pay.reconciliation_runs(id) | |

Index `ix_provider_report_lines__ref (provider_account_id, provider_object_ref)`; `ix_provider_report_lines__our_ref (our_reference)`.

##### pay.reconciliation_matches
**Append-only** matches found by a run.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| reconciliation_run_id | uuid | no | FK | |
| provider_report_line_id | uuid | no | FK | Unique (reconciliation_run_id, provider_report_line_id) |
| payout_attempt_id | uuid | yes | FK | |
| journal_entry_id | uuid | yes | FK | |
| match_method | text | no | check in (`provider_ref`,`our_reference`,`amount_date_fuzzy`,`manual`) | Fuzzy matches need `confirmed_by` before they count |
| confirmed_by | uuid | yes | | |

##### pay.reconciliation_exceptions
A difference that must be explained or corrected. Mutable aggregate · staff-only · `pay_operational`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | prefix `rex` |
| reconciliation_run_id | uuid | no | FK | First run that saw it |
| exception_type | text | no | check in (`unmatched_provider_line`,`unmatched_attempt`,`amount_mismatch`,`currency_mismatch`,`status_mismatch`,`balance_mismatch`,`unbooked_fee`,`duplicate_payout_suspected`,`ledger_unbalanced`,`projection_drift`,`subledger_mismatch`,`work_log_missing_accrual`,`statement_hash_mismatch`) | |
| severity | text | no | check in (`blocking`,`warning`) | `duplicate_payout_suspected`, `balance_mismatch`, `ledger_unbalanced` are blocking |
| dedupe_key | text | no | unique `uq_reconciliation_exceptions__dedupe` | Type + object; recurrence updates `last_seen_at` |
| provider_account_id | uuid | yes | FK | |
| payout_attempt_id | uuid | yes | FK | |
| provider_report_line_id | uuid | yes | FK | |
| practitioner_id | uuid | yes | | |
| expected_minor | bigint | yes | | |
| actual_minor | bigint | yes | | |
| currency | char(3) | yes | | |
| status | text | no | check in (`open`,`investigating`,`resolved`,`explained`) | §3.14 |
| resolution | text | yes | check in (`auto_matched`,`journal_correction_posted`,`provider_claim_opened`,`timing_difference`,`explained_other`) | |
| correcting_journal_entry_id | uuid | yes | FK | |
| resolution_dr_id | uuid | yes | | Required when a correction is posted (money) |
| resolved_by | uuid | yes | | |
| resolution_note | text | yes | check length ≤ 1000 | |
| first_seen_at | timestamptz | no | | |
| last_seen_at | timestamptz | no | | |

##### pay.provider_balance_snapshots
**Append-only** provider-reported balance vs our `1020` balance at the same instant.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| provider_account_id | uuid | no | FK | |
| as_of_at | timestamptz | no | | |
| available_minor | bigint | no | | Provider |
| pending_minor | bigint | no | default 0 | Provider |
| ledger_balance_minor | bigint | no | | Our 1020 balance for this provider account at `as_of_at` (postings with `effective_at ≤ as_of_at`); 1030 is excluded because in-transit money has already left the provider balance |
| difference_minor | bigint | no | | |
| reconciliation_run_id | uuid | no | FK | |

Unique (provider_account_id, as_of_at).

## 3. State machines

Statements, journal entries, postings, adjustments, wind-down calculations, report lines and all other append-only tables have no state machine: they are written once. Their "status" in the UI (for example a statement's Processing / Paid / Returned pill) is derived from the attempts and line events that reference them.

### 3.1 Pay line (`pay_line_states.status`, driven by `pay_line_events`)

```mermaid
stateDiagram-v2
  [*] --> submitted : AccrueWorkTime or AccrueUnitPay [needs acceptance under D-26 policy] / JE accrual to 2010
  [*] --> accepted : Accrue any line [no acceptance gate] / JE accrual to 2020
  submitted --> accepted : MarkLinesAccepted / JE 2010 to 2020
  submitted --> held : ApproveHold [basis linked, 2p] / JE 2010 to 2030
  accepted --> held : ApproveHold [basis linked, 2p] / JE 2020 to 2030
  released --> held : ApproveHold [new basis] / JE 2020 to 2030
  carried_forward --> held : ApproveHold [new basis] / JE 2020 to 2030
  held --> held : MarkLinesAccepted / is_accepted true, no JE
  held --> released : ReleaseHold [is_accepted] / JE 2030 to 2020
  held --> submitted : ReleaseHold [not yet accepted] / JE 2030 to 2010
  held --> forfeited : ForfeitHeldLines [fraud finding DR, 2p] / JE 2030 to 5900
  accepted --> included : ApprovePayRun / JE 2020 to 2040
  released --> included : ApprovePayRun / JE 2020 to 2040
  carried_forward --> included : ApprovePayRun / JE 2020 to 2040
  included --> paid : ApplyPayoutResult paid / JE 2040 to 1030
  included --> carried_forward : ApplyPayoutResult failed definitive / JE 2040 to 2020
  paid --> carried_forward : ApplyPayoutResult returned / JE 1020 to 2020
  submitted --> superseded : SupersedePayLine [guard S] / JE reversal
  accepted --> superseded : SupersedePayLine [guard S] / JE reversal
  released --> superseded : SupersedePayLine [guard S] / JE reversal
  carried_forward --> superseded : SupersedePayLine [guard S] / JE reversal
  paid --> [*]
  forfeited --> [*]
  superseded --> [*]
```

Guard S (supersession, §4.11): the line is not `held`, `included` or `paid`; and either the replacement amount is ≥ the original, or the decrease is the practitioner's own time correction (`work.time_correction.decided` on their request), or a fraud-finding DR is attached. Otherwise the change must be an additive `adjustment_credit` (increase) and a decrease is refused with `PAY.NEGATIVE_ADJUSTMENT_REQUIRES_FRAUD_FINDING`.

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | submitted | `AccrueWorkTime` (`work.work_session.closed`, subject brief), `AccrueUnitPay` (`work.brief.submitted`) | Placement active at work time; rate ≥ locked rate (C3); policy `pay.submitted_time_payable_policy = on_acceptance` | Line + event + JE accrual (Dr E(type), Cr 2010); `pay.pay_line.accrued` |
| — | accepted | Accrual of qualification, training, calibration, review, screening, standby, premium (follows its base), wind-down, late credit, referral bonus, adjustment credit; brief time when policy = `on_submission` | As above | JE accrual (Dr E(type), Cr 2020); `pay.pay_line.accrued` + `pay.pay_line.accepted` |
| submitted | accepted | `MarkLinesAccepted` on `quality.submission.accepted`, `quality.challenge.decided` (overturn of rework), `work.brief.voided` (time paid), or cutoff policy | Line not superseded | JE 2010→2020; `pay.pay_line.accepted` (carries `lab_org_id`, `billable_class` for 13) |
| submitted, accepted, released, carried_forward | held | `ApproveHold` | Hold `proposed` → `active` with basis; approver ≠ proposer; line not in an approved run | JE to 2030; hold SLA clock started; `pay.hold.created` |
| held | held | `MarkLinesAccepted` | — | `accepted` event, `is_accepted = true`, no JE |
| held | released / submitted | `ReleaseHold` (staff, or system when the basis closes without a fraud finding) | Hold `active` | JE 2030→2020 or →2010; `SLA-RELEASE` clock; late incident if past the date it would have been paid (D-28); `pay.hold.released` |
| held | forfeited | `ForfeitHeldLines` | Fraud finding recorded (`ops.case.fraud_finding_recorded`) covering these lines; DR with second approver | JE 2030→5900; `pay.hold.forfeited` |
| accepted, released, carried_forward | included | `ApprovePayRun` | Line in the run's bound input set (`inputs_sha256`); no active hold | JE 2020→2040 |
| included | paid | `ApplyPayoutResult` (`paid`) | Attempt for the line's item `paid` | JE 2040→1030; statement status derived Paid |
| included | carried_forward | `ApplyPayoutResult` (`failed`, definitive or retries exhausted) | — | JE 2040→2020 (+ cash reversal if debited); practitioner notified; `pay.payout.failed` |
| paid | carried_forward | `ApplyPayoutResult` (`returned`) | — | JE 1020→2020; `pay.payout.returned`; late incident cause per failure class |
| submitted, accepted, released, carried_forward | superseded | `SupersedePayLine` | Guard S | Reversal JE; replacement line (revision + 1) accrued in the same transaction; `pay.pay_line.superseded` |

### 3.2 Pay cycle

```mermaid
stateDiagram-v2
  [*] --> open : OpenCycle [schedule parameter, no overlap]
  open --> closed : CloseCycle [now at or after cutoff_at] / open next cycle, emit pay.cycle.closed
  closed --> paid : scheduled run reaches sent, partially_failed or settled / paid_at set
  paid --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | open | `OpenCycle` (job keeps 6 cycles ahead, A-16 schedule strip) | Exactly one `open` cycle; no overlap | Row; schedule visible on M-10, E-29, A-16 |
| open | closed | `CloseCycle` (job) | `now() ≥ cutoff_at` | Next cycle opened in the same transaction (lines accrued after cutoff land in it); `pay.cycle.closed` triggers `PreparePayRun` |
| closed | paid | Run status change | Scheduled run `sent`, `partially_failed` or `settled` | `paid_at` |

### 3.3 Hold

```mermaid
stateDiagram-v2
  [*] --> proposed : CreateHold [basis linked, PAY-HOLD reason, specific lines]
  proposed --> active : ApproveHold [approver differs, not conflict excluded] / lines held, SLA-HOLD-REVIEW, DR, pay.hold.created
  proposed --> rejected : RejectHold / DR
  active --> active : ReleaseHold partial / some lines released
  active --> resolved : ReleaseHold all or ForfeitHeldLines last lines / resolution set, clock stopped
  active --> resolved : basis closed without fraud finding / system release, DR
  active --> resolved : no account review within hold_max_unnotified_hours, or SLA breach not renewed / system release, DR
  rejected --> [*]
  resolved --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | proposed | `CreateHold` (finance with basis `ts_case` before `ProposeRestriction`, G8; or system from `standing.account_review.opened` when the review states a pay effect and carries no `linked_hold_ids`, `35` R-095) | `basis_type` + `basis_id` resolve to an open case, review or dispute (`PAY.HOLD_REQUIRES_CASE`); lines belong to the practitioner and are unpaid; lines only, never "the whole balance" (A-19 hold rules) | DR `PAY-HOLD/*` (proposal); A-19 queue item |
| proposed | active | `ApproveHold` | Second person with `pay_holds:approve`; differs from proposer; not in 18's conflict exclusions for the basis | Line events `held`; `SLA-HOLD-REVIEW` started (target ≤ the basis's own SLA); DR with second approver; `pay.hold.created`; practitioner notice via 22 (E-32/E-41 "held aside") |
| proposed | rejected | `RejectHold` | Approver role | DR; lines untouched |
| active | active / resolved | `ReleaseHold` | — | Line events `released`; `SLA-RELEASE` clock (release in next run, or an ad-hoc run if the next run is later than the SLA); `pay.hold.released` |
| active | resolved | `ForfeitHeldLines` | Fraud finding DR in 25 for this practitioner and these lines (D-05); `standing.appeal.decided` `upheld` or `partly_upheld` covering the lines (`PAY.FORFEIT_APPEAL_PENDING`, `35` R-097); two-person | Line events `forfeited`; DR; `pay.hold.forfeited` |
| active | resolved | `standing.account_review.decided` / `standing.appeal.decided` / `pay.dispute.decided` / `ops.case.closed` without a fraud finding | Basis is closed | System `ReleaseHold` with DR (X4 "no hold outlives its review") |
| active | active | `platform.sla_clock.breached` for `SLA-HOLD-REVIEW` | — | Escalation to `finance_approver` and A-01 tile; `C5.hold_breach_action = auto_release_unless_renewed`: system `ReleaseHold` with DR unless a `finance_approver` renewed once with a DR citing new evidence (`35` R-106) |
| active | resolved | `pay.enforce_hold_limits`: a `ts_case` hold with no account review open after `C5.hold_max_unnotified_hours` (default 24) | No `standing.account_review.opened` linked the hold | System `ReleaseHold` with DR (`35` R-095) |
| active | active (re-linked) | `standing.account_review.opened` with `linked_hold_ids` | Hold basis `ts_case` | Basis re-linked to the account review; `SLA-HOLD-REVIEW` aligned with `SLA-APPEAL` (R-095) |

### 3.4 Pay query (`pay_disputes.status`)

```mermaid
stateDiagram-v2
  [*] --> received : OpenPayDispute / SLA-DISPUTE started
  received --> with_finance : AcknowledgePayDispute [within ack target]
  with_finance --> needs_input : RequestDisputeInformation / clock paused with reason, DR
  needs_input --> with_finance : AddDisputeInformation / clock resumed
  with_finance --> resolved : DecidePayDispute level 1 / DR, adjustments or release
  resolved --> in_second_review : RequestDisputeSecondReview [inside window, level 1]
  in_second_review --> resolved : DecidePayDispute level 2 [different person] / DR
  resolved --> escalated : standing.appeal.submitted [level 2 decided]
  escalated --> resolved : standing.appeal.decided / remedies applied, level 3
  received --> withdrawn : WithdrawPayDispute
  with_finance --> withdrawn : WithdrawPayDispute
  needs_input --> withdrawn : WithdrawPayDispute
  withdrawn --> [*]
  resolved --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | received | `OpenPayDispute` | Lines belong to the practitioner; ≤ `C5.dispute_max_open_per_practitioner` open; within `C5.dispute_window_days` of the statement | `SLA-DISPUTE` started; ack due; `pay.dispute.opened`; no line is held by opening a query (§10.2) |
| received | with_finance | `AcknowledgePayDispute` | Staff `pay_disputes:decide` | `pay.dispute.acknowledged`; E-32 timeline node |
| with_finance | needs_input | `RequestDisputeInformation` | Pause reason `waiting_for_practitioner` (allowed in the clock definition) | Clock paused (DR per §12.2); `pay.dispute.information_requested`; E-55 action item |
| needs_input | with_finance | `AddDisputeInformation` | Practitioner owner | Clock resumed |
| with_finance / in_second_review | resolved | `DecidePayDispute` | Level 2 decider ≠ level 1 decider; decider not conflict-excluded | DR; outcome; `CreateAdjustment` (credit) or `ReleaseHold` in the same transaction; clock stopped; `pay.dispute.decided` (18 history; 22 notice) |
| resolved | in_second_review | `RequestDisputeSecondReview` | Before `second_review_window_ends_at`; decision level 1 | Clock restarted for level 2 |
| resolved | escalated | `standing.appeal.submitted` (subject `pay_dispute`) | Level 2 decided | `appeal_id` set |
| escalated | resolved | `standing.appeal.decided` | — | Remedies (`release_pay`, `compensation`) applied via `CreateAdjustment` / `ReleaseHold` (system, DR referencing 18's DR) |
| received, with_finance, needs_input | withdrawn | `WithdrawPayDispute` | Practitioner owner | Clock stopped (reason withdrawn) |

### 3.5 Pay run

```mermaid
stateDiagram-v2
  [*] --> draft : PreparePayRun / select payable lines, checks, exceptions
  draft --> draft : PreparePayRun refresh / inputs_sha256 recomputed
  draft --> ready : MarkPayRunReady [blocking exceptions resolved, human preparer]
  ready --> draft : PreparePayRun [inputs changed]
  ready --> approved : ApprovePayRun [approver differs, checks pass, funding covered] / lines included, statements published, DR
  approved --> sending : SendPayRun [now at or after send_not_before_at] / attempts created
  sending --> sent : all items in_transit or paid
  sending --> partially_failed : any item failed definitively
  draft --> late : DetectLatePay [pay day ended unsent]
  ready --> late : DetectLatePay [pay day ended unsent]
  approved --> late : DetectLatePay [pay day ended unsent]
  sending --> late : DetectLatePay [items unsent at day end]
  late --> ready : MarkPayRunReady
  late --> approved : ApprovePayRun
  late --> sending : SendPayRun
  sent --> settled : ReconcilePayRun [all items final and matched]
  partially_failed --> settled : ReconcilePayRun [failed lines carried forward]
  settled --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | draft | `PreparePayRun` (on `pay.cycle.closed`; ad hoc via `CreateAdHocPayRun`) | Scheduled: one per cycle | Items `proposed`; exceptions; checks; funding requirement; FX locked; `SLA-PAY-RUN` started (due end of `scheduled_pay_on`); `pay.pay_run.prepared` |
| draft / ready | draft | `PreparePayRun` | Not yet approved | Recompute; `ready` drops back if `inputs_sha256` changed |
| draft / late | ready | `MarkPayRunReady` | Actor `finance_preparer` (human); all `blocking` exceptions resolved | `ready_by` |
| ready / late | approved | `ApprovePayRun` | Actor `finance_approver`, ≠ `ready_by`; `inputs_sha256` unchanged since ready; holds inside SLA; funding covered per provider account; no open blocking reconciliation exception on the run's provider accounts; Work log reconciliation clean | Line events `included` + JEs; items `included`; **statements published** (§4.4); DR `PAY-RUN/approve` with second approver; `pay.pay_run.approved`, `pay.statement.published` |
| approved / late | sending | `SendPayRun` (Workflow step at `send_not_before_at`, or immediately if later) | — | One `payout_attempts` row per item (status `created`) in one transaction; then provider calls outside it (§4.5) |
| sending | sent | Last item reaches `in_transit` or `paid` | — | `sent_at`; `SLA-PAY-RUN` stopped; `pay.pay_run.sent`; S-12 run status |
| sending | partially_failed | Any item `failed` definitively | — | Lines carried forward; `pay.pay_run.sent` with failure counts |
| draft, ready, approved, sending | late | `DetectLatePay` | End of `scheduled_pay_on` in the reference zone passed with unsent items | `was_late = true`; late incidents per unsent item; `pay.pay_run.late`; S-12 incident; S-27 "delayed" email |
| sent / partially_failed | settled | `ReconcilePayRun` | Every attempt `paid`, `failed` or `returned` and matched to a provider report line | `settled_at`; `pay.pay_run.settled` (new) |

### 3.6 Pay run item

```mermaid
stateDiagram-v2
  [*] --> proposed : PreparePayRun
  proposed --> excluded : PreparePayRun or ResolveRunException [exclusion reason] / lines stay payable
  excluded --> proposed : PreparePayRun [reason cleared]
  proposed --> included : ApprovePayRun
  included --> sending : SendPayRun / attempt created
  sending --> in_transit : ApplyPayoutResult in_transit
  sending --> sending : retryable failure [attempts left] / new attempt after backoff
  sending --> failed : definitive failure or retries exhausted / lines carried_forward
  in_transit --> paid : ApplyPayoutResult paid
  in_transit --> failed : ApplyPayoutResult failed before paid
  paid --> returned : ApplyPayoutResult returned
  failed --> [*]
  returned --> [*]
  paid --> [*]
  excluded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | proposed | `PreparePayRun` | Net > 0 | |
| proposed | excluded | `PreparePayRun` / `ResolveRunException` (`exclude_carry`) | Reason from the list; `below_minimum` never applies when the payee is `closure_pending` (D-29) | Lines remain payable for the next run; E-29 strip explains why |
| proposed | included | `ApprovePayRun` | — | `pay_run_item_lines` written |
| included | sending | `SendPayRun` | Payout method `ready` and `now ≥ eligible_from_at` re-checked | Attempt `created` |
| sending | sending | `ApplyPayoutResult` retryable | `attempt_no < pay.payout_max_attempts` | Next attempt scheduled (`next_retry_at`, exponential) |
| sending / in_transit | failed | `ApplyPayoutResult` | Definitive or exhausted | Line events `carried_forward`; `pay.payout.failed`; method `needs_attention` if `practitioner_action` |
| sending | in_transit | `ApplyPayoutResult` | — | `pay.payout.succeeded` is **not** yet emitted |
| in_transit | paid | `ApplyPayoutResult` | — | Line events `paid`; `pay.payout.succeeded` |
| paid | returned | `ApplyPayoutResult` | — | Line events `carried_forward`; `pay.payout.returned` |

### 3.7 Payout attempt

```mermaid
stateDiagram-v2
  [*] --> created : SendPayRun / intent row committed before any provider call
  created --> submitting : ExecutePayoutAttempt / call provider with idempotency key
  created --> cancelled : item excluded before submit
  submitting --> submitted : provider accepted / provider ref stored
  submitting --> unknown : timeout or crash
  submitting --> failed : provider rejected synchronously
  unknown --> submitted : ResolveUnknownPayout found by reference
  unknown --> failed : ResolveUnknownPayout confirms none exists
  submitted --> in_transit : ApplyPayoutResult balance debited / JE 1030 from 1020
  submitted --> failed : ApplyPayoutResult failed
  in_transit --> paid : ApplyPayoutResult paid / JE 2040 to 1030
  in_transit --> failed : ApplyPayoutResult failed / JE 1020 from 1030
  paid --> returned : ApplyPayoutResult returned / JE 1020 to 2020
  failed --> [*]
  cancelled --> [*]
  returned --> [*]
  paid --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | created | `SendPayRun` | No other live attempt for the item (partial unique index) | Row committed **before** the provider call |
| created | submitting | `ExecutePayoutAttempt` | Row locked `for update skip locked` | Provider call made after commit |
| submitting | submitted / failed / unknown | Provider response or timeout | — | Store refs; synchronous rejection → `failed` with class |
| unknown | submitted / failed | `ResolveUnknownPayout` (job) | Lookup by our reference at the provider (Stripe: same idempotency key replay within 24 h, else list transfers by `transfer_group`/metadata; Wise: list transfers by `customerTransactionId`) | A new attempt is created only after `failed` is confirmed |
| submitted | in_transit | Webhook / poll | — | JE `payout_sent`; item `in_transit`; `SLA-PAY-RUN` met for the item |
| in_transit | paid | Webhook / poll | — | JE `payout_settled`; line events `paid` |
| in_transit / submitted | failed | Webhook / poll | — | JE back to balance if debited; item per §3.6 |
| paid | returned | Webhook / report | — | JE `payout_returned`; lines `carried_forward` |

### 3.8 Payout method

```mermaid
stateDiagram-v2
  [*] --> pending_setup : SetupPayoutMethod / provider onboarding link
  pending_setup --> verifying : ApplyPayeeStatus details submitted
  verifying --> ready : ApplyPayeeStatus payouts enabled / eligible_from_at set
  verifying --> needs_attention : ApplyPayeeStatus requirements due
  ready --> needs_attention : requirements due or payout returned invalid account
  needs_attention --> verifying : ApplyPayeeStatus resubmitted
  ready --> disabled : provider disabled or rail retired
  needs_attention --> disabled : provider disabled
  pending_setup --> removed : RemovePayoutMethod
  ready --> removed : RemovePayoutMethod [another ready method or nothing owed]
  needs_attention --> removed : RemovePayoutMethod [another ready method or nothing owed]
  disabled --> removed : RemovePayoutMethod
  removed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | pending_setup | `SetupPayoutMethod` | Country has an `active` rail; ≤ 2 non-removed methods | Provider account/recipient created by the adapter before the transaction; onboarding URL returned |
| pending_setup / needs_attention | verifying | `ApplyPayeeStatus` (Stripe `account.updated`, Global Payouts recipient update, Wise recipient check) | — | `provider_requirements` updated |
| verifying | ready | `ApplyPayeeStatus` | Provider reports payouts enabled | `changed_at`, `eligible_from_at = changed_at + pay.method_change_hold_hours`; `pay.payout_method.changed` (security notice, E-50); `pay.payout_method.ready` emitted by job when `eligible_from_at` passes |
| ready | needs_attention | Provider requirements due, or `invalid_account` return | — | E-29 action strip; `pay.payout_method.needs_attention` |
| ready / needs_attention | disabled | Provider disabled, rail `retired` | — | Notice 30 days ahead when we retire a rail (E-33) |
| any | removed | `RemovePayoutMethod` | Not the only usable method while owed > 0 (E-33 "Removal is blocked…") | `removed_at` |

### 3.9 Tax profile

```mermaid
stateDiagram-v2
  [*] --> submitted : SubmitTaxForm / signed PDF, hash, DR
  submitted --> validating : ApplyTaxFormStatus
  validating --> valid : ApplyTaxFormStatus accepted
  validating --> invalid : ApplyTaxFormStatus rejected
  valid --> expiring : TaxFormExpiryJob [valid_until_on within 60 days]
  expiring --> expired : TaxFormExpiryJob [past valid_until_on]
  valid --> superseded : SubmitTaxForm new form valid
  expiring --> superseded : SubmitTaxForm new form valid
  invalid --> [*]
  expired --> [*]
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | submitted | `SubmitTaxForm` (in-app W-8BEN) or `ApplyTaxFormStatus` (Stripe W-9) | Form type matches the payee's entity rules | File registered (26), typed-signature DR over the hash; `pay.tax_form.submitted` |
| submitted | validating → valid / invalid | `ApplyTaxFormStatus` (Stripe status, or in-app completeness and name-match checks) | — | `pay.tax_form.status_changed` (new) |
| valid | expiring / expired | `pay.tax_form_expiry_notices` | 60 and 14 days ahead (E-33) | Notices via 22; never blocks earning, only the first payout after expiry (D-29) |
| valid / expiring | superseded | New submission becomes `valid` | — | |

### 3.10 Rate method version

```mermaid
stateDiagram-v2
  [*] --> draft : DraftRateMethodVersion
  draft --> in_review : SubmitRateMethodForApproval / content_sha256 frozen
  in_review --> draft : RequestRateMethodChanges
  in_review --> published : PublishRateMethodVersion [finance and legal approvals, snapshot current, C3 simulation clean] / previous superseded, DR
  published --> superseded : next version published
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | draft | `DraftRateMethodVersion` | Finance editor | Mutable while draft; never quotes (C17) |
| draft | in_review | `SubmitRateMethodForApproval` | Lint: no "up to", all cards positive | Hash frozen; diff on A-20 |
| in_review | published | `PublishRateMethodVersion` | Two approvals: `finance_approver` + `legal_approver`, both ≠ editor; parameter snapshot equals current 25 values; impact simulation shows no existing placement below its locked rate (C3) | Previous version `superseded`; `effective_from_at`; M-10 changelog; DR `RATE/publish`; `pay.rate_method.published` |

### 3.11 Payee

```mermaid
stateDiagram-v2
  [*] --> active : EnsurePayee
  active --> closure_pending : iam.account_deletion.scheduled / owed lines made payable now
  closure_pending --> active : iam.account_deletion.cancelled
  closure_pending --> closed : SettlePayeeBalance [owed zero, no open query or hold] / pay.balance.settled
  closed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | active | `EnsurePayee` | — | Entity, country, currency from 11's declaration and the rail table |
| active | closure_pending | `iam.account_deletion.scheduled` | — | Minimum-payout exclusion disabled for this payee; ad-hoc `closure_final_pay` run scheduled if the next run is later than the cooling-off end (D-23) |
| closure_pending | active | `iam.account_deletion.cancelled` | — | |
| closure_pending | closed | `SettlePayeeBalance` (job, after each settlement) | `GetPayOwed = 0`, no open query, no active hold | `pay.balance.settled` (10 unblocks deletion); payout methods `removed` |

### 3.12 Late pay incident

```mermaid
stateDiagram-v2
  [*] --> open : DetectLatePay or ReleaseHold past original date
  open --> open : daily accrual update
  open --> credited : IssueLateCompensation [sent to rail] / late_credit line, pay.late_compensation.issued
  open --> not_compensable : ClassifyLateIncident [cause practitioner_details or fraud finding] / DR
  not_compensable --> credited : ClassifyLateIncident reversed by query or appeal / credit line
  credited --> [*]
  not_compensable --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | open | `DetectLatePay` (item unsent at the end of its published date) or `ReleaseHold` (released hold paid after the date it would have been paid, if `C5.late_credit_applies_to_released_holds`) | — | Default `compensable = true`; cause from the failure class; `pay.late_pay.detected` (new; drives S-27 "delayed") |
| open | credited | `IssueLateCompensation` | Item reached `in_transit` (or the hold release was sent) | `late_credit` line (accepted) paid in the next run or the same ad-hoc run; `pay.late_compensation.issued` |
| open | not_compensable | `ClassifyLateIncident` | Cause `practitioner_details` (returned for wrong details) or `fraud_hold_with_finding`; DR | E-34 row "not compensated, see why" with a query route |
| not_compensable | credited | `ClassifyLateIncident` (after `pay.dispute.decided` or appeal) | DR reversing the classification | Credit line |

### 3.13 Accounting period

```mermaid
stateDiagram-v2
  [*] --> open : OpenAccountingPeriod
  open --> closing : CloseAccountingPeriod started [month ended]
  closing --> open : reconciliation exceptions found
  closing --> closed : CloseAccountingPeriod [recon clean, trial balance hashed] / export to R2, DR
  closed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | open | `OpenAccountingPeriod` (job, 1st of month) | — | |
| open | closing → closed | `CloseAccountingPeriod` (`finance_approver`) | Month ended; no blocking reconciliation exception with `effective_at` in the period; trial balance per currency balances | Journal CSV export to R2; `trial_balance_sha256`; DR |

### 3.14 Reconciliation exception

```mermaid
stateDiagram-v2
  [*] --> open : reconciliation run detects difference
  open --> investigating : AssignReconciliationException
  open --> resolved : later run matches automatically / auto_matched
  investigating --> resolved : ResolveReconciliationException correction posted [DR, 2p for money]
  investigating --> explained : ResolveReconciliationException timing or provider claim
  explained --> resolved : later run matches
  resolved --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | open | Reconciliation run | `dedupe_key` new | `pay.reconciliation.exception_raised` (new) → ops alert (Better Stack/Sentry via 26) |
| open | investigating | `AssignReconciliationException` | `pay_reconciliation:decide` | |
| open / explained | resolved | Next run matches (`auto_matched`) | — | |
| investigating | resolved | `ResolveReconciliationException` with `journal_correction_posted` | Correction JE (or reversal) with DR; two-person when it moves money between practitioner and company accounts | |
| investigating | explained | `ResolveReconciliationException` (`timing_difference`, `provider_claim_opened`, `explained_other`) | Note required | Blocking exceptions stay blocking until `resolved`, except `timing_difference` with an expected date |

## 4. Key workflows

Conventions for every workflow below: events arrive at least once through the outbox relay (ADR-0003); each handler runs in its own transaction and writes `platform.consumer_receipts` in that transaction, so a redelivery is a no-op; every state change, line event, journal entry, DR and outbox row of one command commit together; provider calls never happen inside a transaction (`00` §10).

### 4.1 Accruing Work log time and accepting it (C1, D-26)

```mermaid
sequenceDiagram
  participant WRK as 15 Work
  participant OB as Outbox
  participant PAY as 17 Pay
  participant STF as 14 Staffing
  participant QUA as 16 Quality
  WRK->>OB: work.work_session.closed with credited seconds, estimate, rate snapshot
  OB-->>PAY: deliver
  PAY->>STF: GetPlacementTerms sync query, read only
  rect rgb(235, 245, 255)
    note over PAY: one transaction
    PAY->>PAY: price line, cap, premium, overrun top-up
    PAY->>PAY: insert pay_lines, first event submitted or accepted
    PAY->>PAY: post_journal_entry accrual
    PAY->>OB: pay.pay_line.accrued
  end
  QUA->>OB: quality.submission.accepted
  OB-->>PAY: deliver
  rect rgb(235, 245, 255)
    note over PAY: one transaction
    PAY->>PAY: MarkLinesAccepted, event accepted, JE 2010 to 2020
    PAY->>OB: pay.pay_line.accepted with lab_org_id and billable_class
  end
```

1. 15 publishes `work.work_session.closed` with (`35` R-051): `work_session_id`, `subject_type` (`brief`, `review`, `training_module`, `calibration_round`, `screening_conversation`), `subject_id`, `review_kind` (`review`, `challenge`, `adjudication`; reviews only, R-038), `is_rework`, `focused_seconds`, `practitioner_id`, `placement_id`, `engagement_id`, `project_id`, `lab_org_id`, `field_id`, `pay_subject`, `credited_seconds` (focus + added + outage credit, D-35), `estimate_min_seconds`, `estimate_max_seconds`, `rate_quote_id` (from `GetBriefRateQuote` at reservation), `protected`, `closed_at`.
2. `AccrueWorkTime` resolves the rate: for placement work, every time line is priced at the **higher of** the session's rate snapshot and the placement's locked rate at `closed_at` (`staffing.GetPlacementTerms(placement_id, at = closed_at)`), so a `staffing.placement.rate_raised` applies to work closed after its `effective_at` without a handler; rates only rise (X1), so "higher of" is always right (`35` R-046). A quote below the locked rate also raises a `rate_below_lock` exception for the next run. Non-placement work (qualification, optional calibration) uses `pay.GetRateCard` for the card in force at reservation, with the field level from `record.GetLevel(practitioner_id, field_id)` (R-028, R-100). Sessions with `subject_type = review` accrue `review_time` (Referee review, challenge and gold adjudication), hourly with the C1 overrun cap per brief type (R-038, R-117).
3. `cap_seconds` per the method (`multiple_of_estimate_max` × `estimate_max_seconds`, or the card's fixed cap). `paid_seconds = min(credited_seconds, cap_seconds)`. `amount = (rate × paid_seconds + 1800) / 3600`. For per-unit cards the `brief_unit` line accrues on `work.brief.submitted` (`AccrueUnitPay`); if `credited_seconds > estimate_max_seconds` and `unit_overrun_rule = hourly_equivalent_to_cap`, an `overrun_top_up` line pays `hourly_equivalent × min(credited, cap) − unit amount` (W-01 per-brief rule). Protected briefs add a `protected_premium` line = `(base × premium_bps + 5000) / 10000`.
4. First event: `accepted` for every subject except brief time under `pay.submitted_time_payable_policy = on_acceptance` (then `submitted`). The build default is `on_submission`: all submitted time is paid except where a fraud finding forfeits it after appeal (R-097); `on_acceptance` stays a parameter value; D-26 confirms and launch copy is gated until it does (`35` R-101). Qualification time is accepted regardless of the result (C1); review time is accepted on accrual.
5. Idempotency: unique `(source_type, source_id, line_type, revision)`; a duplicate delivery finds the existing line and returns its ID.
6. Acceptance arrives from `quality.submission.accepted`, from `quality.challenge.decided` when a rework request is overturned, from `work.brief.voided` (time paid), or, under `on_submission` policy, never needed. `quality.submission.not_accepted` applies `pay.submitted_time_payable_policy`: under `on_submission` it changes no money; under `on_acceptance` the `submitted` lines stay pending until the appeal path ends (`35` R-039). Rework time arrives as its own `work.work_session.closed` (`is_rework = true`); 17 does not subscribe to `work.brief.resubmitted` (R-046).
6a. **Outage credit.** `work.work_session.credited` (D-35 automatic credit) → `AccrueOutageCredit`: an `outage_credit` line for the credited seconds at the session's rate, keyed `(work_session, id, outage_credit, revision)` (C1, `35` R-046).
6b. **Fixed paid units (v1).** Background checks, reference letters, counselling sessions and accepted contributions are paid as `fixed_unit` lines from 17 rate cards with no work session (`pay_subject` `background_check`, `reference_letter`, `counselling_session`, `contribution`); sources in §5.4 (`35` R-111). A line still `submitted` at cycle cutoff stays pending; it is not dropped (E-29 "Submitted (awaiting review)").
7. Failure paths: `GetPlacementTerms` unavailable → handler fails and retries (no line is priced on a guess, AP11); unknown `pay_subject` with no card → line accrued at the most general card for the subject and a `rate_card_missing` alert (never zero); dead-lettered events are re-driven, and the nightly `work_log_vs_lines` reconciliation re-accrues any missing line (§4.12).

### 4.2 Posting a line event to the journal

```mermaid
flowchart TB
  CMD["Command handler<br/>domain guard passes"] --> RULE["postingRules.ts<br/>event type and from status to postings"]
  RULE --> FN["pay.post_journal_entry<br/>security definer"]
  FN --> C1{"Idempotency key<br/>already posted?"}
  C1 -->|"yes"| RET["Return existing entry id"]
  C1 -->|"no"| C2{"Balanced per currency,<br/>account currency matches,<br/>period open?"}
  C2 -->|"no"| ERR["Raise PAY.JOURNAL_UNBALANCED<br/>transaction rolls back"]
  C2 -->|"yes"| LOCK["Lock balance rows<br/>in account id order"]
  LOCK --> C3{"Any no-negative account<br/>would go below zero?"}
  C3 -->|"yes"| ERR2["Raise PAY.BALANCE_WOULD_GO_NEGATIVE"]
  C3 -->|"no"| INS["Insert entry and postings<br/>update balances, row_sha256"]
  INS --> EV["Insert pay_line_event with journal_entry_id<br/>trigger updates pay_line_states"]
  EV --> OUT["Outbox row, same transaction"]
```

1. The domain decides *whether* a transition is allowed (§3.1); `postingRules.ts` decides *which accounts*; the database function decides *whether the entry is valid*. All three run in the same transaction.
2. `PAY.BALANCE_WOULD_GO_NEGATIVE` indicates a domain ordering bug (for example, an `included` event for a line that is still `held`); it is an `internal` error with an alert, never a user-facing state.
3. The deferred constraint trigger re-checks balance at commit, so a bypass of the function (which grants prevent) would still fail.

### 4.3 Cycle close and pay run preparation (A-16, A-17)

```mermaid
sequenceDiagram
  participant CR as Cron 26
  participant PAY as 17 Pay
  participant OB as Outbox
  participant WF as PayRunWorkflow
  participant PRV as Provider adapters
  participant FP as Finance preparer
  CR->>PAY: pay.close_cycle at cutoff_at
  rect rgb(235, 245, 255)
    PAY->>PAY: CloseCycle, OpenCycle next
    PAY->>OB: pay.cycle.closed
  end
  OB-->>WF: start PayRunWorkflow for cycle
  WF->>PRV: getBalances per provider account
  WF->>PAY: PreparePayRun with balances and FX
  rect rgb(235, 245, 255)
    PAY->>PAY: select payable lines, group items, checks, exceptions
    PAY->>PAY: inputs_sha256, SLA-PAY-RUN start
    PAY->>OB: pay.pay_run.prepared
  end
  FP->>PAY: ResolveRunException pay or hold_for_review or exclude
  FP->>PAY: MarkPayRunReady
  alt inputs changed after ready
    PAY-->>FP: run back to draft, re-review
  end
```

1. `CloseCycle` runs at `cutoff_at`; lines accrued after it belong to the next cycle.
2. `PreparePayRun` selects lines in `accepted`, `released` or `carried_forward` (any earlier cycle), not held, not in another live item. It groups by practitioner × currency × payout method (primary if `ready` and past `eligible_from_at`, else backup, else excluded `no_ready_method` / `method_change_hold`). Debit lines offset credits in the same item; an item whose net would be ≤ 0 is excluded and its debit waits.
3. Pre-run checks (A-16 §4), each stored in `checks`: unresolved holds inside SLA (holds at risk become `hold_sla_at_risk` exceptions); payout methods; tax profile `valid` before the first pay date (D-29: never before work starts) → `tax_profile_missing` excludes the item, money waits; minimum payout (`pay.minimum_payout_minor`, skipped for `closure_pending`); FX locked (`fx_rates` row per pair); Work log reconciliation for the cycle (`work_log_vs_lines` clean, else `work_log_mismatch` blocking — A-17 "Mismatch … blocks approval"); exception rules: practitioner time edits above `pay.exception_time_edit_threshold_seconds`, item net > `pay.exception_amount_median_multiple_bps` × practitioner's trailing median; `rate_below_lock`; funding: required per provider account vs available balance (`funding_shortfall`, blocking).
4. The Workflow refreshes the draft daily until approval; each refresh recomputes `inputs_sha256`. A `ready` run whose inputs change drops back to `draft` (approval binds to exactly what was reviewed).
5. Exceptions are resolved one by one: `pay` (DR), `hold_for_review` (opens a staff pay query as the basis, then `CreateHold`, DR), `exclude_carry` (lines wait), `explained` (warnings only). They cannot be dropped (A-17).
6. Failure paths: provider balance API down → funding check `unknown` → blocking until it succeeds or finance records a manual balance with evidence (DR); preparation not finished by `pay.prepare_deadline_hours` before `send_not_before_at` → page the founder (Better Stack heartbeat, `02` §3.2).

### 4.4 Approval and statement publication (two-person, C5)

```mermaid
sequenceDiagram
  participant FA as Finance approver
  participant PAY as 17 Pay
  participant STD as 18 Standing kernel
  participant PLT as 26 Platform
  participant OB as Outbox
  participant COM as 22 Comms
  FA->>PAY: ApprovePayRun run id, idempotency key
  PAY->>PAY: guards: approver differs from preparer, inputs_sha256 unchanged, checks pass
  rect rgb(235, 245, 255)
    note over PAY,PLT: one transaction
    PAY->>PAY: run approved, items included, item lines written
    PAY->>PAY: line events included, JE 2020 to 2040 per line
    PAY->>PAY: insert statements and statement_lines, document_sha256
    PAY->>STD: RecordDecision PAY-RUN approve with second approver
    PAY->>OB: pay.pay_run.approved, pay.statement.published per practitioner
  end
  OB-->>COM: statement ready S-27 for each practitioner
  OB-->>PAY: RenderStatementDocuments PDF and CSV
  alt approver equals preparer or conflict excluded
    PAY-->>FA: PAY.SECOND_APPROVER_REQUIRED
  else funding not covered
    PAY-->>FA: PAY.RUN_CHECKS_FAILED with checklist
  end
```

1. Statements are inserted in the approval transaction, so practitioners can see the statement before or with the money, never after (A-17). If a payout later fails, the statement is not changed; its status pill is derived ("Returned · carried forward to ST-…").
2. Statement content: lines included in this run (paid in this statement), lines held at publication (shown as "Held aside", not in net), released lines (with links to the statement that held them), and pending lines for information. Totals per §2.2.6 check constraint. `document_sha256` is the SHA-256 of the canonical JSON (RFC 8785 JCS).
3. PDF/CSV rendering happens after commit in the jobs Worker; the PDF records `content_sha256` equal to the statement's hash. E-30 serves the PDF when present, otherwise renders on demand from the same content (E-30 "generated server-side and still works").
4. Errors: `PAY.SECOND_APPROVER_REQUIRED`, `PAY.RUN_INPUTS_CHANGED` (conflict, re-review), `PAY.RUN_CHECKS_FAILED` (precondition, checklist), `PAY.HOLD_OUTSIDE_SLA`.

### 4.5 Idempotent payout execution

```mermaid
sequenceDiagram
  participant WF as PayRunWorkflow
  participant PAY as 17 Pay
  participant AD as PayoutRail adapter
  participant PRV as Stripe or Wise
  participant PLT as 26 webhook inbox
  WF->>PAY: SendPayRun at send_not_before_at
  rect rgb(235, 245, 255)
    note over PAY: transaction 1
    PAY->>PAY: run sending, one attempt created per item
  end
  loop each item, step.do with retries
    WF->>PAY: ExecutePayoutAttempt attempt id
    rect rgb(235, 245, 255)
      note over PAY: transaction 2
      PAY->>PAY: lock attempt, created to submitting
    end
    PAY->>AD: send instruction with idempotency key
    AD->>PRV: create transfer, Idempotency-Key or customerTransactionId
    PRV-->>AD: provider ref and status
    rect rgb(235, 245, 255)
      note over PAY: transaction 3
      AD->>PAY: ApplyPayoutResult submitted or in_transit
      PAY->>PAY: attempt event, JE 1030 from 1020
    end
  end
  PRV->>PLT: webhook status change
  PLT->>PAY: ApplyPayoutResult via ACL, deduped by provider event id
```

```mermaid
flowchart TB
  S["Attempt in submitting or unknown<br/>older than the lookup delay"] --> L["Adapter lookupByReference<br/>our_reference and idempotency key"]
  L --> F{"Provider object<br/>found?"}
  F -->|"yes"| U["Record provider ref<br/>status from provider<br/>continue normally"]
  F -->|"no, provider definitive"| X["Mark attempt failed, class retryable<br/>no money moved"]
  F -->|"provider unreachable"| W["Stay unknown<br/>retry lookup with backoff<br/>alert after N tries"]
  X --> N{"Attempts left and<br/>pay day not over?"}
  N -->|"yes"| NA["Create attempt n plus 1<br/>new idempotency key"]
  N -->|"no"| CF["Item failed<br/>lines carried_forward<br/>late incident if past date"]
```

1. **Intent before action.** Every attempt row is committed (`created`) before the provider is called. The provider call carries a key derived from the attempt ID, so replays of the same attempt can never create a second transfer.
2. **Exactly one live attempt per item**: the partial unique index on `payout_attempts (pay_run_item_id) where status not in ('failed','cancelled')`. A new attempt (new key) is created only when the previous attempt is `failed` with confirmation that no money moved.
3. **Unknown outcomes** (timeout, Worker eviction after the call) are resolved by `ResolveUnknownPayout` looking up the object by our reference before anything else happens. Stripe: replaying the same idempotency key within 24 h returns the original result; after that, list transfers filtered by `transfer_group = <run typed id>` and match `metadata.payout_attempt_id`. Wise: `customerTransactionId` is unique per profile, so re-creating returns the existing transfer; also list transfers by reference. (API specifics to be verified in the integration spike.)
4. **Rail specifics** (adapter, ADR-0004 port):
   - *Stripe Connect (Express)*: `POST /v1/transfers` (platform balance → connected account, `transfer_group`, metadata) → `submitted` and `in_transit` together (platform balance debited at creation). Connected accounts use manual payouts so the adapter creates the connected-account payout (`Stripe-Account` header, own idempotency key `<attempt>:payout`) and maps `payout.paid` / `payout.failed` 1:1 to the attempt (assumption to verify: transferred funds are immediately available on the connected account).
   - *Stripe Global Payouts*: outbound payment from our Stripe financial account to the stored recipient; statuses processing → posted (`paid`) / failed / returned (API names to verify against Stripe's v2 money-management docs).
   - *Wise Business*: quote → transfer (`customerTransactionId`) → fund from balance (`in_transit`) → `outgoing_payment_sent` (`paid`); `bounced_back`, `funds_refunded`, `cancelled` → `failed`/`returned`. If funding by API is blocked by strong customer authentication on our profile, the adapter falls back to a Wise batch group funded manually in the Wise UI, still keyed by `customerTransactionId` (manual runbook in `33`).
5. **Webhooks** are verified (Stripe signature header; Wise signature with Wise's public key), stored raw in `platform.webhook_inbox`, and mapped by the ACL to `ApplyPayoutResult`; `payout_attempt_events.provider_event_ref` dedupes them. Polling (`pay.poll_payouts`, every 15 minutes on pay days) covers missed webhooks.
6. **Out-of-order events** (e.g. `paid` before `submitted` was recorded): `ApplyPayoutResult` applies the transition path in order (`submitted` → `in_transit` → `paid`) in one transaction, posting each entry once by idempotency key.

### 4.6 Payout failure, return and retry

```mermaid
flowchart TB
  R["ApplyPayoutResult failed or returned"] --> C{"Failure class"}
  C -->|"retryable: outage, rate limit,<br/>platform balance short"| RT["Keep item sending<br/>schedule next attempt<br/>alert finance if balance short"]
  C -->|"practitioner_action: invalid or closed account"| PA["Item failed, lines carried_forward<br/>method needs_attention<br/>E-29 restricted strip, S-27 email"]
  C -->|"definitive other"| DF["Item failed, lines carried_forward<br/>ops alert, A-16 failures column"]
  RT --> EX{"Attempts exhausted?"}
  EX -->|"no"| RT2["Attempt n plus 1 at next_retry_at"]
  EX -->|"yes"| DF
  PA --> NX["Lines join the next scheduled run,<br/>or an ad-hoc retry run when<br/>the method is fixed"]
  DF --> NX
  NX --> LT{"Paid after the<br/>published date?"}
  LT -->|"yes, cause ours or rail"| LC["Late incident compensable<br/>credit on send"]
  LT -->|"yes, practitioner details"| NC["ClassifyLateIncident not_compensable<br/>DR, E-34 explains, query route"]
```

1. Returned payouts (after `paid`) revive the liability (JE 1020 Dr, 2020 Cr) and the lines become `carried_forward`; nothing is ever written off. E-29 "Money is never lost".
2. A rail outage in one country (A-16 edge) leaves other items unaffected; the affected items keep retrying on the same day and are compensated if they go out late.
3. Platform balance short at send (`insufficient_platform_balance`) is retryable after finance funds the account; it is our cause, so late credit is due.

### 4.7 Late pay detection and compensation (C5, D-28)

```mermaid
sequenceDiagram
  participant CR as Cron 26
  participant PAY as 17 Pay
  participant OB as Outbox
  participant COM as 22 Comms
  participant PLT as 26 Status page
  CR->>PAY: DetectLatePay at end of scheduled_pay_on, then daily
  rect rgb(235, 245, 255)
    PAY->>PAY: run late, incidents open per unsent item
    PAY->>OB: pay.pay_run.late, pay.late_pay.detected
  end
  OB-->>COM: S-27 delayed email with cause and new date
  OB-->>PLT: S-12 incident update
  note over PAY: items go out later, attempt in_transit
  PAY->>PAY: IssueLateCompensation on item in_transit
  rect rgb(235, 245, 255)
    PAY->>PAY: compute credit, late_credit line accepted, JE accrual
    PAY->>OB: pay.late_compensation.issued
  end
  OB-->>COM: credit notice, E-34 row
```

1. An item is late when it reaches `in_transit` after the end of `scheduled_pay_on` in the reference time zone (SLA-PAY-RUN target: "same day as published schedule"). Rail-side delays count when the published date is missed (D-28 recommendation); `practitioner_details` returns and fraud holds with a finding are the only non-compensable causes, each classified with a DR.
2. Formula `lc_v1` (values from 25 parameters, snapshotted on the incident): `credit = min(cap, max(minimum, (affected × C5.late_credit_bps_per_business_day × business_days_late + 5000) / 10000))`, with `cap = (affected × C5.late_credit_cap_bps + 5000) / 10000`. Business days use the contracting entity's calendar. While open, `accrued_credit_minor` is updated daily for E-34 ("Still pending, credit accrues daily").
3. Released holds: when `C5.late_credit_applies_to_released_holds` is true (D-28 recommendation), a released hold paid after the date the held lines would otherwise have been paid gets an incident with cause `released_hold`.
4. The credit line is `accepted` immediately and joins the next scheduled run, or the same ad-hoc run when one is created for the late items.

### 4.8 Holds: from account review to release or forfeiture (C4, C5)

Two origins, one rule each (`35` R-095):

```mermaid
sequenceDiagram
  participant OTS as 25 Ops T and S
  participant STD as 18 Standing
  participant OB as Outbox
  participant PAY as 17 Pay
  participant FA as Finance approver
  participant COM as 22 Comms
  alt origin T and S case
    FA->>PAY: CreateHold basis ts_case and ApproveHold before ProposeRestriction, guard G8
    PAY->>PAY: hold active, line events held, JE 2020 to 2030, DR PAY-HOLD, SLA-HOLD-REVIEW starts
    OTS->>STD: ApproveRestriction calls OpenAccountReview with linked_hold_ids
    STD->>OB: standing.account_review.opened with linked_hold_ids
    OB-->>PAY: re-link holds to the review, align SLA-HOLD-REVIEW with SLA-APPEAL, no second proposal
  else no T and S case, quality ending or authenticity escalation
    STD->>OB: standing.account_review.opened with pay effect
    OB-->>PAY: CreateHold proposed, basis account_review
    FA->>PAY: ApproveHold, hold active, DR PAY-HOLD with second approver, SLA-HOLD-REVIEW starts
  end
  PAY->>OB: pay.hold.created
  OB-->>COM: held aside notice once the account review is open, links E-41 and E-32
  alt review decided in practitioner favour, or no review open within hold_max_unnotified_hours
    STD->>OB: standing.account_review.decided or standing.appeal.decided
    OB-->>PAY: ReleaseHold system, DR
    PAY->>OB: pay.hold.released, release in next run or ad-hoc within SLA-RELEASE
  else fraud finding upheld on appeal
    OTS->>OB: ops.case.fraud_finding_recorded with line scope
    STD->>OB: standing.appeal.decided upheld or partly_upheld, findings cover the lines
    OB-->>PAY: enables ForfeitHeldLines
    FA->>PAY: ForfeitHeldLines with second approver
    PAY->>OB: pay.hold.forfeited, JE 2030 to 5900
  end
```

1. A hold covers only the specific lines named; all other pay continues in normal runs (A-19 hold rules). E-29 shows "$X is held aside while your account review is open".
2. **Origins** (`35` R-095). *T&S case:* finance creates the hold on A-19 with basis `ts_case` before `ProposeRestriction` (guard G8 stays); `OpenAccountReview` carries `linked_hold_ids`; the handler for `standing.account_review.opened` re-links those holds to the review (no second proposal) and aligns `SLA-HOLD-REVIEW` with `SLA-APPEAL`. *No T&S case* (14 quality endings, 16 authenticity escalations): the proposal path above. The practitioner sees a held amount only once the account review is open; if no account review opens within `C5.hold_max_unnotified_hours` (default 24) the hold auto-releases with a DR. `SLA-HOLD-REVIEW` starts at hold creation either way, so a hold can be neither secret for long (C5) nor exist without a review (X4).
3. `SLA-HOLD-REVIEW` target is ≤ the basis's own SLA (`C5.hold_review_sla_business_days`); when the basis closes without a fraud finding, `pay.enforce_hold_limits` releases automatically even if no human acts (X4). On breach, `C5.hold_breach_action = auto_release_unless_renewed`: the hold is released unless a `finance_approver` renews it once with a DR citing new evidence; the breach is recorded and counted either way (`35` R-106).
4. Forfeiture requires, together (guard `PAY.FORFEIT_APPEAL_PENDING`, `35` R-097): `ops.case.fraud_finding_recorded` naming the practitioner and the lines (or the submissions they priced) with its fraud-finding DR; `standing.appeal.decided` with outcome `upheld` or `partly_upheld` whose findings cover the lines; and two-person approval. Without the finding `ForfeitHeldLines` fails with `PAY.FORFEIT_REQUIRES_FRAUD_FINDING`; before the appeal decision it fails with `PAY.FORFEIT_APPEAL_PENDING`. Silence at window close opens a default review (18 Q-1), so every account review reaches an appeal decision. Accepting a finding never forfeits by itself (R-107).
5. Release is due within `SLA-RELEASE` (rec. 2 business days): if the next scheduled run is later, `pay.release_due_holds` creates an ad-hoc `hold_release` run.
6. A reversed fraud finding (`ops.case.fraud_finding_reversed`) runs `RestoreForfeitedLines`: a credit line with a DR citing the reversal (`35` R-046, R-067).

### 4.9 Pay query (E-32, A-19)

```mermaid
sequenceDiagram
  participant P as Practitioner
  participant PAY as 17 Pay
  participant PLT as 26 SLA clocks
  participant F1 as Finance level 1
  participant F2 as Finance level 2
  participant STD as 18 Appeals
  participant OB as Outbox
  P->>PAY: OpenPayDispute lines, category, description
  rect rgb(235, 245, 255)
    PAY->>PLT: StartClock SLA-DISPUTE
    PAY->>OB: pay.dispute.opened
  end
  F1->>PAY: AcknowledgePayDispute
  opt more information needed
    F1->>PAY: RequestDisputeInformation, clock paused with reason
    P->>PAY: AddDisputeInformation, clock resumed
  end
  F1->>PAY: DecidePayDispute paid_in_part with reasoning
  rect rgb(235, 245, 255)
    PAY->>PAY: CreateAdjustment credit, line accepted
    PAY->>OB: pay.dispute.decided, DR
  end
  P->>PAY: RequestDisputeSecondReview
  F2->>PAY: DecidePayDispute level 2, different person
  opt still disagrees
    P->>STD: SubmitAppeal subject pay_dispute in E-42
    STD->>OB: standing.appeal.submitted
    OB-->>PAY: dispute escalated
    STD->>OB: standing.appeal.decided with remedies
    OB-->>PAY: apply remedies, dispute resolved level 3
  end
```

1. A query never holds the queried lines: they keep flowing unless we already hold them (category `held_amount`, in which case the query links the existing hold). E-32's "Amount held aside" card shows only actual holds.
2. Decisions always show the calculation, the rule cited and the amount (Evidence card), and the review route is always present (E-32 "never says closed without an action available").
3. Breach of `SLA-DISPUTE` escalates to `finance_approver` and counts in the Ledger (E-32 "Overdue by 2 days").

### 4.10 Wind-down calculation and accrual (C2, D-27)

```mermaid
sequenceDiagram
  participant DL as Delivery lead A-10
  participant STF as 14 Staffing
  participant PAY as 17 Pay
  participant OB as Outbox
  DL->>STF: IssueEndingNotices
  STF->>PAY: CalculateWindDown placement, end date, as_of, sync query
  PAY-->>STF: amount, inputs, calculation_sha256
  alt calculation fails
    PAY-->>STF: error, notice not sent, fail closed
  end
  rect rgb(235, 245, 255)
    note over STF: 14 transaction
    STF->>OB: staffing.placement.ending_notice_issued with amount and hash
  end
  OB-->>PAY: AccrueWindDown
  rect rgb(235, 245, 255)
    PAY->>PAY: recompute at as_of, compare hash
    PAY->>PAY: wind_down_calculations row, wind_down line accepted at the notice amount, top-up line if recomputed is higher
    PAY->>OB: pay.pay_line.accrued, accepted
  end
```

1. `CalculateWindDown` is pure given its inputs and `as_of`: notice days required (placement terms), notice days given (end date − notice date), shortfall, hours reduction share (D-03), expected hours per `C2.wind_down_expected_hours_rule` (default `higher_of` offer hours and the trailing 28-day average of this placement's paid seconds), locked hourly rate. It returns `calculation_sha256` so 14 can quote the exact figure (E-40 "Expected 10 h/week × 2 weeks × $56/hr = $1,120").
2. `AccrueWindDown` recomputes with the same inputs; a hash mismatch (for example a late-arriving line changed the trailing average) sets `mismatch = true` and raises an alert. The notice amount is a floor (C2, `35` R-102): 17 accrues at least the notice amount; a higher recomputation adds a top-up `wind_down` line; a lower one changes nothing — never less than the practitioner was told.
3. The line is `accepted` immediately, `billable_class` from `labs.engagements.wind_down_billing` (`absorbed` or `billed_at_cost`; default `absorbed` until D-33 is decided; the SOW and L-22 show whichever is true, `35` R-104), `work_date_on` = the end date, and is paid in the run for the cycle containing the end date (E-40 "Wind-down pay … in the statement paying 6 Nov").
4. `staffing.placement.ending_notice_amended` / `.ending_notice_withdrawn`: an amendment that increases the amount accrues a delta line; a reduction or withdrawal supersedes the unpaid `wind_down` line only when the event carries `practitioner_agreement_dr_id` (null unless the practitioner agreed); otherwise the notice stands (§10.2, `35` R-060).
5. Estimates before any notice exists use `CalculateWindDown` with `mode = 'projection'` (SOW "Ending early" clause: planned panel size, expected hours, planned rate, shortfall days) or `mode = 'example'` (one placement, for offers); both return amounts labelled "estimate"; `mode = 'notice'` is the only input to a notice (`35` R-103).

### 4.11 Corrections by reversal

```mermaid
flowchart TB
  T["work.time_correction.decided<br/>new credited seconds"] --> S{"Original line status"}
  S -->|"submitted, accepted,<br/>released, carried_forward"| D{"Increase or decrease?"}
  S -->|"held"| HQ["Queue the correction<br/>apply when the hold resolves"]
  S -->|"included"| WAIT["Defer until payout outcome<br/>then re-evaluate"]
  S -->|"paid"| P{"Increase or decrease?"}
  D -->|"increase or practitioner's own decrease"| SUP["SupersedePayLine in one transaction:<br/>event superseded on the old line,<br/>reversal JE of its current position,<br/>new line revision plus 1 with corrects_line_id,<br/>accrual JE"]
  D -->|"decrease not requested by practitioner"| BLK["Refuse<br/>PAY.NEGATIVE_ADJUSTMENT_REQUIRES_FRAUD_FINDING"]
  P -->|"increase"| ADJ["CreateAdjustment credit for the delta<br/>linked to the paid line"]
  P -->|"decrease"| KEEP["No clawback; record correction_not_applied<br/>Work log shows the corrected time, pay unchanged"]
```

1. Supersession keeps both lines forever: the statement and E-31 audit drawer show "Edited time, by you, 3 Oct: 'timer left running over lunch'" (E-30) with the original value.
2. Journal entries are never edited; a misposted non-line entry (e.g. a fee booked to the wrong provider account) is corrected by `ReverseJournalEntry` plus a fresh correct entry, both carrying the reconciliation exception's DR.

### 4.12 Reconciliation against provider reports and internal books

```mermaid
sequenceDiagram
  participant CR as Cron 26
  participant PAY as 17 Pay
  participant AD as PayoutRail adapter
  participant PRV as Stripe or Wise
  participant ST as Storage
  participant OB as Outbox
  CR->>PAY: pay.ingest_provider_reports daily per provider account
  PAY->>AD: listReportLines window, getBalances at window end
  AD->>PRV: balance transactions, connected payouts, outbound payments, Wise statement
  PRV-->>AD: rows and balances
  AD->>ST: raw rows archived, hashed
  rect rgb(235, 245, 255)
    PAY->>PAY: insert provider_report_lines, dedupe by external_id
  end
  PAY->>PAY: ReconcileProviderAccount
  rect rgb(235, 245, 255)
    PAY->>PAY: match rows to attempts and journal entries
    PAY->>PAY: post fee entries for matched fees, balance snapshot
    PAY->>PAY: open or auto-resolve exceptions by dedupe_key
    PAY->>OB: pay.reconciliation.exception_raised for new blocking ones
  end
```

```mermaid
flowchart TB
  R["Provider report line"] --> M1{"provider_object_ref equals<br/>an attempt's transfer or payout ref?"}
  M1 -->|"yes"| A1["Match provider_ref"]
  M1 -->|"no"| M2{"our_reference metadata<br/>equals an attempt id?"}
  M2 -->|"yes"| A2["Match our_reference<br/>store provider ref on attempt"]
  M2 -->|"no"| M3{"Fee, top-up or FX row?"}
  M3 -->|"fee linked to a matched transfer"| FE["Post fee JE 5100 from 1020"]
  M3 -->|"top-up"| TU["Post funding JE 1020 from 1040"]
  M3 -->|"no"| FZ{"Unique attempt with same amount,<br/>currency and day?"}
  FZ -->|"yes"| A3["Fuzzy match, needs human confirm"]
  FZ -->|"no"| EX["Exception unmatched_provider_line"]
  A1 --> CHK{"Amount, currency, status agree?"}
  A2 --> CHK
  CHK -->|"no"| EX2["Exception amount, currency or status mismatch"]
  CHK -->|"yes"| OK["Matched; drives attempt status if behind"]
```

Reconciliation kinds and what each proves:

| Kind | Schedule | Compares | Typical exceptions | Blocking? |
|---|---|---|---|---|
| `provider_transactions` | Daily 03:15 UTC per provider account; hourly on pay days | Every provider row ↔ an attempt or a fee/top-up entry; every attempt `in_transit`/`paid` ↔ a provider row within `pay.recon_match_window_hours` | `unmatched_provider_line`, `unmatched_attempt`, `amount_mismatch`, `status_mismatch`, `duplicate_payout_suspected` (two provider transfers for one item) | `duplicate_payout_suspected` yes |
| `provider_balance` | With the above | Provider available + pending at window end ↔ our 1020 at the same instant | `balance_mismatch` (difference > `pay.recon_tolerance_minor`, default 0) | Yes, for runs on that provider account |
| `ledger_integrity` | Nightly 02:30 UTC | Σ debits = Σ credits per entry and currency; `gl_account_balances` = Σ postings; hash of each entry | `ledger_unbalanced`, `projection_drift` | Yes |
| `subledger_vs_lines` | Nightly | Per practitioner and currency: 2010/2020/2030/2040 balances = Σ line amounts by status in `pay_line_states` | `subledger_mismatch` | Yes for that practitioner's items |
| `work_log_vs_lines` | Nightly and at prepare | Every closed paid work session in the window (15's `work.ListClosedSessions` query) has its line set; credited seconds agree | `work_log_missing_accrual` (auto re-accrues, then resolves), mismatch | Mismatch blocks the run (A-17) |
| `statement_rederivation` | Nightly for statements published in the last 2 days; weekly sample of older | Recompute canonical JSON from `statement_lines` and lines ↔ `document_sha256` | `statement_hash_mismatch` | Yes (stops publication of further statements until explained) |

A duplicate payout (two provider transfers for one item, which the idempotency design should make impossible) is handled by the runbook: stop the run's remaining sends, request a provider reversal of the duplicate, post `payout_returned`-style entries when the funds return; never deduct from the practitioner without a fraud finding.

### 4.13 Payout method and tax setup (E-33, E-20 "Pay setup")

```mermaid
sequenceDiagram
  participant P as Practitioner E-33
  participant PAY as 17 Pay
  participant AD as PayoutRail adapter
  participant PRV as Stripe or Wise hosted step
  participant PLT as 26 Files and webhook inbox
  participant OB as Outbox
  P->>PAY: ListRailsForCountry country
  PAY-->>P: rails with fees, speed, currency, what the vendor asks
  P->>PAY: SubmitTaxForm W-8BEN typed signature
  rect rgb(235, 245, 255)
    PAY->>PLT: RegisterUpload signed PDF, sha256
    PAY->>PAY: tax profile submitted, signature DR
    PAY->>OB: pay.tax_form.submitted
  end
  P->>PAY: SetupPayoutMethod rail
  PAY->>AD: createPayee and onboarding link, outside transaction
  AD->>PRV: create connected account or recipient
  PRV-->>AD: payee token, hosted URL
  rect rgb(235, 245, 255)
    PAY->>PAY: payout method pending_setup with token
  end
  PAY-->>P: interstitial then redirect to vendor, return URL
  PRV->>PLT: account updated webhook
  PLT->>PAY: ApplyPayeeStatus ready
  rect rgb(235, 245, 255)
    PAY->>PAY: method ready, eligible_from_at plus hold
    PAY->>OB: pay.payout_method.changed
  end
  note over PAY: job at eligible_from_at
  PAY->>OB: pay.payout_method.ready for 14 onboarding step
```

1. The country comes from 11's work-authorisation declaration (`profile.work_authorisation.declared`); the rail list, fees and speed are read from `pay_rails` (no country logic in code, C20/K5). No active rail → honest state with a waitlist link (E-33, M-13).
2. For Stripe Connect, W-9/TIN collection happens inside Stripe's hosted onboarding; `ApplyTaxFormStatus` maps Stripe's tax information status. For non-US payees, the W-8BEN is rendered in our tokens and signed in place; the PDF is the only copy of its contents (C15).
3. Pay setup is never a precondition for earning: lines accrue and wait (E-33 "pay will wait for you"); runs exclude the item with `no_ready_method` and the E-29 strip explains it.
4. A changed destination (new or replaced method) waits `pay.method_change_hold_hours` (D-29: 48 h if stated on the Pay sheet) before it can receive money; the practitioner gets a security notice (E-50).

### 4.14 Pay method publication (A-20, C17, C18, C3)

```mermaid
sequenceDiagram
  participant FE as Finance editor
  participant FAP as Finance approver
  participant LAP as Legal approver
  participant PAY as 17 Pay
  participant OTS as 25 Commitment parameters
  participant OB as Outbox
  FE->>PAY: DraftRateMethodVersion, rate cards
  FE->>PAY: SubmitRateMethodForApproval
  PAY->>OTS: GetCommitmentParameter for C1 C2 C5 keys
  PAY-->>FE: diff, impact simulation on offers and placements
  FAP->>PAY: approve
  LAP->>PAY: PublishRateMethodVersion second approval
  rect rgb(235, 245, 255)
    PAY->>PAY: guards: two distinct approvers, snapshot equals current, no placement lowered
    PAY->>PAY: published, previous superseded, effective_from_at
    PAY->>OB: pay.rate_method.published
  end
  OB-->>OB: 23 revalidates M-10, 13 and 14 pick new cards for new offers
```

1. A published version applies to quotes and offers from `effective_from_at`; existing placements keep their locked rates (C3); increases for existing placements go through 14's `RaisePlacementRate`.
2. If a 25 parameter changes after a method is published, the method's snapshot is stale: A-20 shows "re-publish required" and M-10 renders values from 25 (the source of truth), so copy never shows a wrong number.

### 4.15 Account closure guard and final pay (C5, X7)

```mermaid
sequenceDiagram
  participant P as Practitioner E-51
  participant IAM as 10 IAM
  participant PAY as 17 Pay
  participant OB as Outbox
  P->>IAM: ScheduleAccountDeletion
  IAM->>PAY: GetPayOwed sync query
  PAY-->>IAM: owed by status, open queries, holds, next pay date
  IAM->>OB: iam.account_deletion.scheduled, blocked by pay owed if any
  OB-->>PAY: payee closure_pending, minimum payout off, final pay run planned
  note over PAY: final lines paid in next run or ad-hoc closure run
  PAY->>PAY: SettlePayeeBalance after settlement
  PAY->>OB: pay.balance.settled
  OB-->>IAM: unblock deletion
```

1. `GetPayOwed` = Σ of 2010 + 2020 + 2030 + 2040 balances per currency (everything not yet paid that could become payable: submitted, accepted, held), plus open queries and active holds as flags. It is read inside 10's transaction (read-only). A review with a hold blocks deletion until decided (E-51: "Pay held aside while AR-… is open, review by <date>"); deletion never forfeits pay (C5, `35` R-114).
2. Pay and tax records are retained after deletion for the legal period (`00` §8.3); the payee row keeps the pseudonymous `practitioner_id` so the books stay consistent.

### 4.16 Lab invoicing linkage (13, L-22, D-31, D-33)

One source per invoice line, so the lab is billed what we actually pay and nothing is counted twice (`35` R-094):

```mermaid
flowchart LR
  WS["work.work_session.closed<br/>focused + credited seconds, engagement_id,<br/>lab_org_id, is_rework"] --> LAB["13 Lab billing<br/>usage for invoice lines"]
  TC["work.time_correction.decided"] --> LAB
  IT["quality.item.finalised,<br/>delivery.batch.accepted"] --> LAB
  PL["pay.pay_line.accepted<br/>line_type wind_down only,<br/>when wind_down_billing is billed_at_cost"] --> LAB
  Q["pay.ListBillableCost<br/>aggregated, no per-person amounts"] -.->|"L-22 reconciliation check only"| LAB
  LAB --> INV["labs.IssueInvoice<br/>line types incl. wind-down at cost,<br/>zero-cost rework"]
  INV -.->|"never gates pay"| X["pay runs ignore invoice status"]
  PL2["pay.rv_pay_lines"] --> LED["20 Open Ledger<br/>pay share views, D-32"]
```

1. Pay lines carry `lab_org_id` and `project_id` as attributes, plus `billable_class`: `billable` (brief, review, calibration and training time on a client engagement), `billed_at_cost` (wind-down when `labs.engagements.wind_down_billing = billed_at_cost`), `absorbed` (wind-down when `wind_down_billing = absorbed`, the default until D-33 is decided; platform qualifications), `non_billable` (late credits, referral bonuses, adjustments for our errors) (`35` R-104).
2. 13 bills **hours** from `work.work_session.closed` (`focused_seconds + credited_seconds`; rework sessions become zero-cost lines when the SOW says rework is our cost) and `work.time_correction.decided`; **items and batches** from `quality.item.finalised` and `delivery.batch.accepted`; **wind-down** (only when billed) from `pay.pay_line.accepted` with `line_type = wind_down`, the amount actually owed. `pay.ListBillableCost` (aggregated per project and line type; never per practitioner, L-22 "What we deliberately do not show") is a reconciliation check on L-22, not an invoice source. 17 lists 13 as a consumer of `pay.pay_line.accepted` for `wind_down` lines only (`35` R-094).
3. Pay never consumes `labs.invoice.paid`, `labs.invoice.overdue` or any receivable state: practitioner pay is independent of client payment timing (L-22, C5; D-31 must confirm this is financially safe before the line appears in UI copy). One control test proves it: `pay.c5.pay_independent_of_invoice`, owned by 17; 13 cites it (`35` R-120).

## 5. Commands, queries, events

### 5.1 Commands

"DR" = the command calls 18's `RecordDecision` in its transaction (reason-code family in brackets). "2p" = second approver recorded on the DR, different from the actor and not conflict-excluded. Commands marked *(new)* are not in `03` §3.8 and are proposed additions. All commands that mutate are idempotent on their natural key or on a client `idempotencyKey` stored in `platform.idempotency_keys` (24 h).

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `pay.AccrueWorkTime` | system (on `work.work_session.closed`) | `workSessionId`, totals, `rateQuoteId`, placement/engagement/project/lab, `pay_subject`, `protected` | Payee exists (`EnsurePayee`); rate = higher of the session's rate snapshot and the placement's locked rate at `closed_at` (C3, `35` R-046); published method version | Line(s) `brief_time`/`qualification_time`/`review_time` (sessions with `subject_type = review`, R-038)/…, `overrun_top_up`, `protected_premium`; first event; JE accrual; `pay.pay_line.accrued` (+`accepted`) | `PAY.RATE_BELOW_LOCK` (internal alert, priced at lock), `DEPENDENCY` on 14 query | `(work_session, id, line_type, 0)` | E-29, E-30, E-31, W-06 |
| `pay.AccrueUnitPay` *(new)* | system (on `work.brief.submitted`) | `briefId`, `submissionId`, units, rate quote | Card `rate_unit` in (`brief`,`item`) | `brief_unit` line; JE; event | as above | `(brief, id, brief_unit, 0)` | E-30 |
| `pay.MarkLinesAccepted` | system | `lineIds` or source refs, `causeEventId` | Lines `submitted` or `held` | Events `accepted`; JE 2010→2020 (none while held); `pay.pay_line.accepted` | — | `accept:<line>:<cause>` | E-29 |
| `pay.SupersedePayLine` *(new)* | system (time correction, wind-down amendment); `finance_preparer` (staff correction, DR [`PAY-ADJ`]) | `lineId`, new quantities/amount, `reason`, `fraudFindingId?` | Guard S (§3.1) | Event `superseded`; reversal JE; replacement line revision+1; `pay.pay_line.superseded` | `PAY.LINE_NOT_SUPERSEDABLE`, `PAY.NEGATIVE_ADJUSTMENT_REQUIRES_FRAUD_FINDING` | `supersede:<line>:<cause>` | E-30, E-31, A-18 |
| `pay.AccrueWindDown` | system (on `staffing.placement.ending_notice_issued` / `_amended`) | `endingNoticeId`, `placementId`, promised amount, `calculationSha256`, `asOf`, `billing`, `practitionerAgreementDrId?` | Notice active; a reduction or withdrawal applies only when `practitionerAgreementDrId` is present (`35` R-060) | `wind_down_calculations` row; `wind_down` line (accepted) at the notice amount, which is a floor: a higher recomputation adds a top-up `wind_down` line and an alert, a lower one changes nothing (`35` R-102); JE | — | `(ending_notice, id, wind_down, revision)` | E-40, E-30, A-10 |
| `pay.AccrueReferralBonus` (v1) | system (on `staffing.referral.qualified`) | `referralId`, amount | Programme active (D-56); C20 review (D-17) | `referral_bonus` line accepted | — | `(referral, id, referral_bonus, 0)` | E-44 |
| `pay.CreateAdjustment` | `finance_preparer`; system (dispute/appeal remedy) | `practitionerId`, direction, amount, `reasonCode`, `relatedLineId?`, `disputeId?`, `remedyId?`, `fraudFindingId?` | Credit: reason ≥ 1 sentence; 2p above `pay.adjustment_two_person_threshold_minor`. Debit: fraud finding for this practitioner + 2p; amount ≤ unpaid credit balance | `adjustments` row + line; JE; DR [`PAY-ADJ`] | `PAY.NEGATIVE_ADJUSTMENT_REQUIRES_FRAUD_FINDING`, `PAY.SECOND_APPROVER_REQUIRED`, `PAY.DEBIT_EXCEEDS_UNPAID_BALANCE` | client key | A-18, A-19 |
| `pay.CreateHold` | `finance_preparer`, `ts_lead` (basis `ts_case`, before `ProposeRestriction`, G8); system (from `standing.account_review.opened` when no T&S case links holds, `35` R-095) | `practitionerId`, `basisType`, `basisId`, `lineIds`, `reasonCode`, reasoning | Basis open; lines unpaid, not in an approved run, not already held | Hold `proposed`; DR [`PAY-HOLD`]; a `ts_case` hold auto-releases with a DR if no account review opens within `C5.hold_max_unnotified_hours` | `PAY.HOLD_REQUIRES_CASE`, `PAY.LINE_ALREADY_HELD`, `PAY.LINE_IN_APPROVED_RUN` | `(basis, lineIds)` hash | A-19, A-22 |
| `pay.ApproveHold` *(new; 2p half of `CreateHold`)* | `finance_approver` | `holdId` | ≠ proposer; not conflict-excluded | Hold `active`; events `held`; JE; `SLA-HOLD-REVIEW` start; DR [`PAY-HOLD`] 2p; `pay.hold.created` | `PAY.SECOND_APPROVER_REQUIRED`, `CONFLICT` | `holdId` | A-19 |
| `pay.RejectHold` *(new)* | `finance_approver` | `holdId`, reasoning | `proposed` | `rejected`; DR [`PAY-HOLD`] | — | `holdId` | A-19 |
| `pay.ReleaseHold` | `finance_preparer`, `finance_approver`; system (basis closed, appeal remedy) | `holdId`, `lineIds?` (default all) | Hold `active` | Events `released`; JE; `SLA-HOLD-REVIEW` stop, `SLA-RELEASE` start; late incident if due; DR [`PAY-HOLD`]; `pay.hold.released` | — | `release:<hold>:<lines hash>` | A-19, E-32, E-41, E-43 |
| `pay.ForfeitHeldLines` | `finance_approver` + 2p (`ts_lead` or `legal_approver`) | `holdId`, `lineIds`, `fraudFindingId` | `ops.case.fraud_finding_recorded` received for this practitioner and scope with its DR (D-05) **and** `standing.appeal.decided` with outcome `upheld` or `partly_upheld` whose findings cover the lines (guard `PAY.FORFEIT_APPEAL_PENDING`, `35` R-097) | Events `forfeited`; JE 2030→5900; hold resolved; DR [`PAY-HOLD/forfeit`] 2p; `pay.hold.forfeited` | `PAY.FORFEIT_REQUIRES_FRAUD_FINDING`, `PAY.FORFEIT_APPEAL_PENDING` | `forfeit:<hold>:<lines hash>` | A-19, A-22, E-41 |
| `pay.OpenPayDispute` | practitioner (own lines); `finance_preparer` (staff-opened from a run exception, or from a support escalation) | `lineIds`, `category`, `expectedAmount?`, description, attachments (≤ 5), `origin? {module, ref}` (optional, echoed in `pay.dispute.opened` so 24 can close the escalated ticket, `35` R-162) | Lines owned; within `C5.dispute_window_days` of publication; open count < limit | Dispute `received`, `ref`; message; `SLA-DISPUTE`; `pay.dispute.opened` | `VALIDATION`, `RATE_LIMITED` | client key | E-30, E-31, E-32 |
| `pay.AcknowledgePayDispute` *(new)* | `finance_preparer` | `disputeId` | `received` | `with_finance`, `assigned_to`; `pay.dispute.acknowledged` | — | state | A-19 |
| `pay.RequestDisputeInformation` *(new)* | `finance_preparer` | `disputeId`, message | `with_finance` | `needs_input`; clock paused (DR [`CLOCK`]); `pay.dispute.information_requested` | — | client key | A-19, E-32 |
| `pay.AddDisputeInformation` *(new)* | practitioner | `disputeId`, message, attachments | Owner; not resolved | Message; `with_finance` if `needs_input`; clock resumed | — | client key | E-32 |
| `pay.WithdrawPayDispute` *(new)* | practitioner | `disputeId` | Not resolved | `withdrawn`; clock stopped | — | state | E-32 |
| `pay.DecidePayDispute` | `finance_preparer` (level 1), `finance_approver` (level 2) | `disputeId`, outcome, reasoning, amounts | Level 2 decider ≠ level 1; not conflict-excluded | `resolved`; adjustments / release in same transaction; clock stop; DR [`PAY-ADJ`] (code `dispute_outcome`; `PAY-DISPUTE` is not a seeded family, integration round 3); `pay.dispute.decided` | `PAY.SECOND_REVIEWER_REQUIRED` | client key | A-19, E-32 |
| `pay.RequestDisputeSecondReview` *(new)* | practitioner | `disputeId`, statement | Inside window; level 1 decided | `in_second_review`; clock restart | `PAY.REVIEW_WINDOW_CLOSED` | state | E-32 |
| `pay.OpenCycle` *(new)* | system | schedule parameter version | No overlap | Cycle `open` | — | `pay_on` date | A-16 |
| `pay.CloseCycle` | system (job) | `cycleId` | `now ≥ cutoff_at` | `closed`; next opened; `pay.cycle.closed` | — | state | A-16, E-29 |
| `pay.PreparePayRun` | system (job); `finance_preparer` (refresh) | `cycleId` or ad-hoc run id, balances, FX | Run not approved | Draft run, items, checks, exceptions, `inputs_sha256`; `SLA-PAY-RUN` start; `pay.pay_run.prepared` | `DEPENDENCY` (balances) | `cycleId` | A-16, A-17 |
| `pay.CreateAdHocPayRun` *(new)* | `finance_preparer`; system (release SLA, closure, retry) | purpose, `lineIds` or practitioner | Lines payable | Ad-hoc draft run | — | purpose + inputs hash | A-16 |
| `pay.ResolveRunException` *(new)* | `finance_preparer` | `exceptionId`, resolution, note | Exception `open` | `resolved`; for `pay` / `hold_for_review` DR [`PAY-RUN`]; may call `OpenPayDispute` (staff) + `CreateHold` | — | `exceptionId` | A-17 |
| `pay.MarkPayRunReady` *(new)* | `finance_preparer` (human) | `payRunId` | No open blocking exception | `ready`, `ready_by` | `PAY.RUN_HAS_BLOCKING_EXCEPTIONS` | state | A-17 |
| `pay.ApprovePayRun` | `finance_approver` | `payRunId`, `inputsSha256` | ≠ `ready_by`; hash unchanged; checks pass; funding covered; no blocking recon exception | `approved`; events `included`; JEs; statements published; DR [`PAY-RUN`] 2p; `pay.pay_run.approved`, `pay.statement.published` | `PAY.SECOND_APPROVER_REQUIRED`, `PAY.RUN_INPUTS_CHANGED`, `PAY.RUN_CHECKS_FAILED` | client key | A-16, A-17 |
| `pay.SendPayRun` | system (Workflow) | `payRunId` | `approved` or `late`; `now ≥ send_not_before_at`; flag `pay.payouts_enabled` on (`35` R-119) | `sending`; attempts `created` | `PAY.PAYOUTS_PAUSED` (run waits; late-pay compensation still applies) | state | A-16 |
| `pay.ExecutePayoutAttempt` *(new, internal)* | system | `payoutAttemptId` | `created`; method still ready and not frozen (R-043); flag `pay.payouts_enabled` on (R-119) | `submitting`; provider call after commit; the provider's actual FX rate is stored on the attempt (R-153) | `DEPENDENCY`, `PAY.PAYOUTS_PAUSED`, `PAY.PAYOUT_METHOD_FROZEN` | attempt key | A-17 |
| `pay.ApplyPayoutResult` | system (ACL from webhook, poll, recon) | attempt ref, provider status, refs, fees, FX | Valid transition path | Attempt/item/line transitions; JEs; `pay.payout.succeeded` / `failed` / `returned`; run `sent` / `partially_failed` | — | provider event ID | A-16, A-17, E-29 |
| `pay.ResolveUnknownPayout` *(new)* | system | `payoutAttemptId` | `unknown` or stale `submitting` | `submitted` or `failed` (confirmed) | `DEPENDENCY` | attempt | A-17 |
| `pay.RetryPayout` *(new)* | system; `finance_preparer` | `payRunItemId` | Last attempt `failed`, attempts left | New attempt `created` | `PAY.RETRIES_EXHAUSTED` | `(item, attempt_no)` | A-17 |
| `pay.DetectLatePay` *(new)* | system (job) | date | — | Run `late`; incidents; `pay.pay_run.late`, `pay.late_pay.detected` | — | `(run, date)` | A-16, E-34 |
| `pay.IssueLateCompensation` | system | `incidentId` | Incident `open`, compensable, item sent | `late_credit` line; `credited`; `pay.late_compensation.issued` | — | `incidentId` | E-34, E-30 |
| `pay.ClassifyLateIncident` *(new)* | `finance_approver` | `incidentId`, compensable, cause, reasoning | — | Status; DR [`PAY-RUN`] (`PAY-RUN/late_classify`; `PAY-LATE` is not a seeded family, integration round 3) | — | client key | A-16, E-34 |
| `pay.PublishStatements` | system (inside `ApprovePayRun`) | `payRunId` | — | Statements + lines; `pay.statement.published` | — | `(run, practitioner, currency)` | E-30 |
| `pay.RenderStatementDocuments` *(new)* | system | `statementId` | — | PDF/CSV files; `statement_documents` | `DEPENDENCY` (retry) | `(statement, format, renderer)` | E-30 |
| `pay.ReconcilePayRun` *(new)* | system | `payRunId` | All attempts final and matched | `settled`; `pay.pay_run.settled` | — | state | A-16 |
| `pay.EnsurePayee` *(new)* | system | `practitionerId` | Work authorisation declared (11) | Payee row | `PAY.NO_CONTRACTING_ENTITY` (country not eligible) | `practitionerId` | E-33 |
| `pay.SetupPayoutMethod` | practitioner | `railId`, `priority` | Active rail for payee country; ≤ 2 methods | Method `pending_setup` with provider token; hosted onboarding URL | `PAY.RAIL_NOT_AVAILABLE`, `DEPENDENCY` | client key | E-33, E-20 |
| `pay.ApplyPayeeStatus` *(new)* | system (ACL) | provider payee ref, status, requirements | — | Method transitions; `pay.payout_method.changed` / `.needs_attention` | — | provider event ID | E-33, E-29 |
| `pay.SetPrimaryPayoutMethod` *(new)* | practitioner | `payoutMethodId` | Method `ready` | Priorities swapped; counts as a change (48 h hold) | — | state | E-33 |
| `pay.RemovePayoutMethod` *(new)* | practitioner | `payoutMethodId` | Not the only usable method while owed > 0 | `removed` | `PAY.LAST_METHOD_WITH_PAY_OWED` | state | E-33 |
| `pay.SubmitTaxForm` | practitioner | form type, typed signature, rendered document hash | Form type required for payee's entity | Tax profile `submitted`; file; DR [`SIGN`] (signature); `pay.tax_form.submitted` | `VALIDATION` | client key | E-33 |
| `pay.ApplyTaxFormStatus` *(new)* | system (ACL / validation) | profile, status | — | Transition; `pay.tax_form.status_changed` | — | provider event ID | E-33 |
| `pay.RecordTaxDocument` (v1) *(new)* | system | year, form, provider ref, file | — | `tax_documents` row; `pay.tax_document.ready` (S-27.7, `35` R-066) | — | `(practitioner, year, form)` | E-57 |
| `pay.DraftRateMethodVersion` *(new)* | `finance_preparer` (editor) | body, cards | — | Draft | `VALIDATION` | client key | A-20 |
| `pay.SubmitRateMethodForApproval` *(new)* | editor | `versionId` | Lint passes | `in_review`, hash | `PAY.METHOD_LINT_FAILED` | state | A-20 |
| `pay.PublishRateMethodVersion` | `finance_approver` + `legal_approver` | `versionId` | Two distinct approvers ≠ editor; snapshot current; C3 simulation clean | `published`; DR [`RATE`] 2p; `pay.rate_method.published` | `PAY.METHOD_WOULD_LOWER_LOCKED_RATE`, `PAY.PARAMETER_SNAPSHOT_STALE` | state | A-20, M-10 |
| `pay.SetPayRail` *(new)* | `finance_approver` + `legal_approver` | rail row | Retiring requires `retire_on ≥ today + C5.rail_change_notice_days` | Row; DR [`TERMS-CHANGE`]; notices via event `pay.pay_rail.changed` *(new)* | — | client key | A-20, E-33, M-10, M-13 |
| `pay.RecordFunding` *(new)* | `finance_preparer` | provider account, amount, bank ref | — | JE `funding` 1040←1010 | — | client key | A-16 |
| `pay.IngestProviderReport` *(new)* | system | provider account, window | — | `provider_report_lines` | `DEPENDENCY` | `(account, external_id)` | A-16 |
| `pay.ReconcileProviderAccount` *(new)* | system | provider account, window | Ingest done | Matches, fee JEs, snapshot, exceptions; `pay.reconciliation.exception_raised` | — | window + attempt | A-16 |
| `pay.ReconcileInternal` *(new)* | system | kind, window | — | Exceptions; auto re-accrual for missing lines | — | window + attempt | A-16, A-18 |
| `pay.ResolveReconciliationException` *(new)* | `finance_preparer`; 2p for money-moving corrections | `exceptionId`, resolution, correction entry | — | Status; correction/reversal JE; DR [`PAY-ADJ`] | — | client key | A-16 |
| `pay.ReverseJournalEntry` *(new)* | `finance_approver` + 2p | `journalEntryId`, reasoning | Not a line-event entry (those reverse via supersession); not already reversed | Mirror entry; DR [`PAY-ADJ/journal_correction`] | `PAY.ENTRY_ALREADY_REVERSED` | `entryId` | A-18 |
| `pay.CloseAccountingPeriod` *(new)* | `finance_approver` | `periodKey` | Recon clean for the period | `closed`; export; DR [`PAY-ADJ`] (`PAY-ADJ/period_close`) | `PAY.PERIOD_HAS_EXCEPTIONS` | state | A-16 |
| `pay.RevealPayoutDetail` *(new)* | `finance_approver` (`pay:reveal_pii`) | `payoutMethodId` or `taxProfileId`, `purposeCode` | Purpose from the list; not own record | Returns the unmasked hint / provider ref, or streams the W-8BEN through the decrypting route `platform.StreamDecryptedFile` (no signed URL to ciphertext, `35` R-078); `platform.record_audit` with purpose; no state change. Listed as a public read-only surface by `35` R-070 | `FORBIDDEN` | none (read with audit) | A-18 |
| `pay.SettlePayeeBalance` *(new)* | system | `practitionerId` | `closure_pending`; owed = 0; no open query/hold | `closed`; `pay.balance.settled` | — | state | E-51, A-18 |
| `pay.AccrueOutageCredit` *(new)* | system (on `work.work_session.credited`) | `workSessionId`, credited seconds, rate snapshot | Session accrued; credit not already accrued at this revision | `outage_credit` line (accepted); JE; `pay.pay_line.accrued` (C1, D-35, `35` R-046) | — | `(work_session, id, outage_credit, revision)` | E-30, E-31 |
| `pay.FreezeRecentPayoutMethods` *(new)* | system (on `ops.protective_lock.applied`) | `practitionerId`, `lockId` | — | Payout methods changed within `pay.method_change_hold_hours` (the parameter `35` calls `pay.method_change_hold_hours`) get `frozen_by_lock_id`; attempts to them wait; earlier methods keep paying (`35` R-043) | — | `(lockId, payoutMethodId)` | E-33, A-18 |
| `pay.ResumePayoutMethods` *(new)* | system (on `ops.protective_lock.released`) | `practitionerId`, `lockId` | Methods frozen by this lock | Freeze cleared; waiting attempts proceed; late-pay rules apply if a pay date passed (R-043) | — | `lockId` | E-33 |
| `pay.RestoreForfeitedLines` *(new)* | system (on `ops.case.fraud_finding_reversed`) | `fraudFindingId` | Lines forfeited under this finding | Credit line (`adjustment_credit`, reason `remedy_compensation`) for the forfeited amount with a DR [`PAY-ADJ`] citing the reversal; late incident with cause `released_hold` (`35` R-046, R-067) | — | `fraudFindingId` | E-30, E-34, A-19 |
| `pay.AccrueFixedUnit` (v1) *(new)* | system (on `profile.background_check.completed`, `record.letter.signed` / `.declined`, `ops.welfare_request.referred` plus the practitioner's attendance attestation, `content.contribution.accepted`) | source type and id, `pay_subject` | Rate card exists for the `pay_subject` (`background_check`, `reference_letter`, `counselling_session`, `contribution`) | `fixed_unit` line (accepted) priced from the card; JE (C1, `35` R-111). `AccrueCounsellingSession` is this command with `pay_subject = counselling_session` (R-046) | `rate_card_missing` alert, never zero | `(source_type, source_id, fixed_unit, 0)` | E-30 |

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `pay.GetPayOverview` | practitioner | Next pay (amount, date, rail hint, status), pending (submitted / accepted), held, paid this year, hours this cycle, on-time status, chart series per cycle and line type, action strip (one), recent statements | Own rows; figures from journal balances cross-checked with lines | E-29, E-15 (tile), W-06 |
| `pay.GetPayTile` *(new)* | 14 (`GetPractitionerHome`) | Pending, next pay date, action needed flag | Own | E-15 |
| `pay.ListStatements` | practitioner | Statements with derived status (Scheduled, Processing, Paid, Late · credited, Returned) | Own | E-30 index, E-29 |
| `pay.GetStatement` | practitioner; staff `pay:read`; `appeals_reviewer` | Header, groups by engagement (NDA-safe name and sector from 13 query), lines with rules notes, held/released links, tax footer, FX | Own; staff scoped; masked hint for support | E-30, A-18 |
| `pay.ListPayDisputes` / `pay.GetPayDispute` | practitioner; staff | Queries, timeline with SLA dates, thread, held card, decision evidence card | Own; staff `pay:read` | E-32, A-19 |
| `pay.GetPaySetup` | practitioner | Payee country, rails, methods (masked), tax profile, readiness, next pay date | Own | E-33, E-20 |
| `pay.ListRailsForCountry` *(new)* | anon, practitioner, 12 (`CheckEligibility`) | Active rails, fees, speed, currencies | Public | M-10, M-13, E-33 |
| `pay.ListPayeesOnRail` *(new, integration round 2)* | 22 (`recipient_query` of `pay.pay_rail_changed`) | Practitioner IDs whose default or ready payout method uses the rail (`pay_rail_id`), for the 30-day rail notices | `app_system` only; IDs only | E-33 |
| `pay.GetPayeeReadiness` *(new)* | 14 (onboarding step "Pay setup") | `ready`, missing steps | System | E-20 |
| `pay.GetLateCompensationLog` | practitioner | Incidents, causes, credits, statement links, rule card | Own | E-34 |
| `pay.GetWorkLogPayAnnotations` *(new)* | 15 (`GetWorkLog`) | Per session: paid seconds, cap, line status, statement ref | Own | E-31 |
| `pay.GetBriefRateQuote` *(new)* | 15 (`ReserveNextBrief`) | Rate, unit, currency, estimate range, cap, method version, `rateQuoteId` | System | W-01, W-06, E-23 |
| `pay.CalculateWindDown` (`mode = 'notice'`) | 14 (`IssueEndingNotices`, `GetWindDownPlan`) | Amount, inputs, formula, expected-hours rule and version (default `higher_of`, R-105), `calculationSha256` | System, staff; `mode = 'notice'` is the only input to an ending notice (`35` R-103) | A-10, E-40 |
| `pay.GetPayOwed` | 10 (`ScheduleAccountDeletion`); 18 (account review pay effect); 14 (A-10 "pay for accepted work outstanding") | Owed per status and currency, open queries, active holds | System, staff, own | E-51, A-10, A-18 |
| `pay.ListPayRuns` | staff `pay:read`; 25 (`ops.GetOpsHome`, A-01 tiles, A-27 evidence) | Runs, statuses, schedule strip, on-time panel, pre-run checks for the next run, reconciliation status | Staff | A-16, A-01 (tiles read this query instead of subscribing to pay events, `35` R-035) |
| `pay.GetPayRun` | staff | Header, line-type summary, items with pseudonym, country, rail, exceptions, approval checklist, per-item rail status | Staff; pseudonyms only (`00` §5.4 masked) | A-17 |
| `pay.GetPractitionerPayLedger` | staff `pay:read` / `pay:read_masked` (support) / `appeals_reviewer` | Balance tiles, lines with events, holds with DR and SLA, closure guard, Work log cross-check | Masked payout details unless `pay:reveal_pii` with purpose (audit) | A-18 |
| `pay.GetJournal` *(new)* | `finance_*`, `external_auditor` | Entries and postings by account, practitioner or period; trial balance | Staff `pay_journal:read` | A-18, A-16 (export) |
| `pay.GetReconciliationStatus` *(new)* | staff | Latest runs per kind and account, open exceptions | Staff | A-16, A-01 |
| `pay.ListDisputesAndHolds` | staff; 25 (A-01 tiles, R-035) | Tabs: queries, holds; SLA, basis, amounts | Staff | A-19, A-01 |
| `pay.GetRateTables` | staff (read: `delivery_lead`) | Method versions, diff, cards, impact simulation | Staff | A-20, A-08 |
| `pay.GetPublicPaySheet` | anon | Published method, cards by field and level, schedule, rails, late rule (figures from 20 for medians) | Public (published only) | M-10, M-05 |
| `pay.ListBillableCost` *(new)* | 13 (L-22 reconciliation check) | Aggregated cost by project, line type, period, billable class | System; never per practitioner. A reconciliation check on L-22, **not** an invoice source: 13 bills hours from `work.work_session.closed` and wind-down from `pay.pay_line.accepted` with `line_type = wind_down` (`35` R-094) | L-22 (via 13) |
| `pay.ListAnnualTaxDocuments` (v1) *(new)* | practitioner | Tax documents per year | Own | E-57 (`35` R-158) |
| `pay.GetRateCard(pay_subject, field_id, level, pay_location_group, at)` *(new; requested by 14 Q-5)* | 12 (qualification pay), 13 (`DefineEngagement`, L24), 14 (offers), 15 (cap and rate at reservation) | The one card that applies in the published version at an instant, with cap and estimate range. The single resolution path for every rate snapshot; `GetRateTables` is the A-20 table view only (`35` R-100, R-070) | System; public data | A-08, E-17, W-01 |
| `pay.GetReferenceFxRate` *(new; requested by 14)* | 14 (matching floor comparison), 22 (display) | Latest `ecb_reference` rate for a pair with `fetched_at` | System; ECB daily reference rates (free) for display and estimates only; never used to price a line; the provider's actual rate is stored on each payout attempt (`35` R-153, R-070) | — |
| `pay.GetBriefPayStatus` *(new; requested by 16 Q-6)* | 16 (`GetReviewDetail`, E-27 right rail) | Paid minutes, amount, line status and statement ref for one brief of the caller | Own (runs under the practitioner's actor) | E-27 |
| `pay.CalculateWindDown` `mode = 'projection'` / `mode = 'example'` *(extension)* | 13 (`DraftSowVersion`, SOW "Ending early" clause), 14 (offers, E-17 worked example) | Same formula: `projection` takes planned panel size, expected hours, planned rate and shortfall days; `example` takes one placement's terms; both return amounts labelled "estimate", flagged `projection = true`, never accrued and never input to a notice (`35` R-103). Per-unit placements show the hourly equivalent = locked unit rate × 3600 ÷ midpoint of the card's estimate range (R-105) | System | L-03, E-17 |
| `pay.ExportPractitionerData(practitioner_id)` *(new)* | 10 (exporter registry, E-49) | `34` §9.4 parts: payee, payout methods (masked hints only), tax profiles (status; the W-8BEN as an encrypted part or a separate short-lived download), pay lines with events, adjustments, holds, disputes with messages, statements, late incidents | Read-only; system; the 48-hour export promise depends on it (`35` R-125) | E-49 |

### 5.3 Events published

All payloads are IDs and facts (`pii: pseudonymous`); money per `00` §7.1. The Consumers column is informational: each consumer's §5.4 (in code its `subscribers.ts`) is normative and this column is regenerated from the subscriber registries (`35` R-032). "22" means a notification type in 22's catalogue lists the event in `trigger_events` or `resolve_on_events` (R-034); 20 never subscribes and reads the reporting views in §8 (R-033); A-01 tiles read queries, so 25 is not a consumer for them (R-035). 17 also no longer lists 13 for anything but `wind_down` lines (R-094).

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `pay.pay_line.accrued` | 1 | Line created | `pay_line_id`, `line_type`, `source_type`, `source_id`, `amount`, `status`, `cycle_id`, `cutoff_at`, `placement_id?` (`35` R-051) | 11, 15 (handlers exist, R-032), analytics; (20) reporting view `rv_pay_lines` (R-033). 22 struck in integration round 2: W-06 shows "Pay credited" synchronously (`GetBriefPayStatus`); a notice per brief would flood E-55 and the email budget |
| `pay.pay_line.accepted` | 1 | Line becomes accepted | `pay_line_id`, `line_type`, `amount`, `lab_org_id?`, `project_id?`, `engagement_id?`, `billable_class`, `work_date_on` | 13 (`line_type = wind_down` only, when billed at cost; struck for every other line type, `35` R-094); (20) reporting view `rv_pay_lines` |
| `pay.pay_line.superseded` *(new)* | 1 | Line replaced | `pay_line_id`, `replacement_line_id`, `delta` | (20) reporting view `rv_pay_lines`; audit/analytics only, no subscriber. 22 struck in integration round 2: E-31 shows the edit and `work.time_correction_decided` tells the practitioner |
| `pay.hold.created` | 1 | Hold active | `hold_id`, `basis_type`, `basis_id`, `amount`, `line_count`, `dr_id`, `sla_due_on` | 22 (S-27/S-28 held-aside notice, sent once the account review is open, R-095), 18 (history); 25 struck: A-01 reads `pay.ListDisputesAndHolds` (`35` R-035) |
| `pay.hold.released` | 1 | Lines released | `hold_id`, `amount_released`, `release_due_on` | 22, 18; (20) reporting view `rv_holds` |
| `pay.hold.forfeited` | 1 | Lines forfeited | `hold_id`, `amount`, `fraud_finding_id`, `dr_id` | 22 (type `pay.hold_forfeited`, p1, rights-locked C5, `35` R-045); (20) reporting view `rv_holds`; 18 struck (no handler, R-032) |
| `pay.dispute.opened` | 1 | Query opened | `pay_dispute_id`, `ref`, `category`, `amount_in_question?`, `decide_by_on` (null until the C5 dispute-decision SLA parameter is seeded — "we will publish the date" is honest, an invented date is not), `origin? {module, ref}` (`35` R-162) | 22 (acknowledgement), 24 (handler exists, R-032; closes an escalated ticket when `origin` echoes it); 25 struck: A-01 reads `pay.ListDisputesAndHolds` (R-035) |
| `pay.dispute.acknowledged` *(new)* | 1 | Finance owns it | `pay_dispute_id` | 22 (trigger of type `pay.dispute_update`, `35` R-045) |
| `pay.dispute.information_requested` *(new)* | 1 | Needs input | `pay_dispute_id` | 22 (E-55 action needed; trigger of type `pay.dispute_update`, R-045) |
| `pay.dispute.decided` | 1 | Decision at any level | `pay_dispute_id`, `level`, `outcome`, `amount_changed`, `dr_id` | 18 (history, second-level route), 22; (20) reporting view `rv_pay_disputes` |
| `pay.cycle.closed` | 1 | Cutoff passed | `cycle_id`, `scheduled_pay_on` | 17 (Workflow start), 22 (optional "cycle closed") |
| `pay.pay_run.prepared` | 1 | Draft ready for review | `pay_run_id`, `exceptions`, `funding_shortfall?` | 26 (S-12 status, R-025); ops alert if shortfall; 25 struck: A-01 reads `pay.ListPayRuns` (`35` R-035) |
| `pay.pay_run.approved` | 1 | Approved | `pay_run_id`, `totals[]` (one entry per currency, the `pay.pay_runs.totals` jsonb value passed through as stored, whose entries carry `currency` and `amountMinor`), `dr_id` | 26 (S-12 status), audit |
| `pay.pay_run.sent` | 1 | All items sent or failed | `pay_run_id`, `sent_count`, `failed_count`, `was_late` | 26 (S-12); (20) reporting view `rv_pay_runs`; 25 struck (R-035) |
| `pay.pay_run.late` | 1 | Pay day ended unsent | `pay_run_id`, `unsent_count`, `cause` | 26 (S-12 incident), 22; 25 struck: the A-01 restricted tile reads `pay.ListPayRuns` (R-035) |
| `pay.pay_run.settled` *(new)* | 1 | Reconciled | `pay_run_id` | (20) reporting view `rv_pay_runs`; audit/analytics only, no subscriber (26 struck in integration round 3: 26 §5.4, normative per R-032, handles `pay.pay_run.approved`, `.sent` and `.late` only) |
| `pay.payout.succeeded` | 1 | Item paid | `pay_run_item_id`, `amount`, `rail`, `paid_at` | 22 (S-27 "Paid"); (20) reporting view `rv_pay_runs` |
| `pay.payout.failed` | 1 | Item failed definitively | `pay_run_item_id`, `failure_class`, `retry_on?` | 22 (S-27 failed, E-29 strip); 25 struck (R-035) |
| `pay.payout.returned` | 1 | Paid item returned | `pay_run_item_id`, `amount` | 22; 25 struck (R-035) |
| `pay.statement.published` | 1 | Statement inserted | `statement_id`, `ref`, `cycle_id?`, `net`, `scheduled_pay_on` | 22 (S-27 "Statement ready"), 17 (render) |
| `pay.late_pay.detected` *(new)* | 1 | Incident opened | `incident_id`, `scheduled_pay_on`, `cause`, `expected_send_on?` | 22 (S-27 "delayed": type `pay.pay_delayed` gains this trigger, `35` R-045); 25 struck (R-035) |
| `pay.late_compensation.issued` | 1 | Credit line accrued | `incident_id`, `credit`, `business_days_late` | 22, 18 (handler exists, R-032); (20) reporting view `rv_late_incidents` (LG-LATE-COMP) |
| `pay.payout_method.changed` | 1 | Destination changed | `payout_method_id`, `eligible_from_at` | 22 (security notice E-50), 10 (security event row, `35` R-049), 25 (handler exists, R-032) |
| `pay.payout_method.ready` | 1 | Method ready and past hold | `payout_method_id`, `practitioner_id` | 14 (onboarding step), 22 (resolves `pay.payout_method_needs_attention`, R-045) |
| `pay.payout_method.needs_attention` *(new)* | 1 | Requirements due / invalid | `payout_method_id`, `reason_code` | 22 (E-29 strip, email; type `pay.payout_method_needs_attention`, action needed, resolved by `pay.payout_method.ready`, R-045) |
| `pay.tax_form.submitted` | 1 | Form submitted | `tax_profile_id`, `form_type` | 22 (resolves `pay.tax_form_status`; E-33 confirms the submission) |
| `pay.tax_form.status_changed` *(new)* | 1 | Valid / invalid / expiring / expired | `tax_profile_id`, `status`, `valid_until_on?` | 22 (`pay.tax_form_status`, 60/14-day notices) |
| `pay.rate_method.published` | 1 | Method published | `rate_method_version_id`, `version_no`, `effective_from_at` | 19 (handler exists, R-032); 23, 13 and 14 struck (no handler; M-10 reads `GetPublicPaySheet`, offers read `GetRateCard` at use time, R-032, R-100); 20 reads the published method through queries (R-033) |
| `pay.pay_rail.changed` *(new)* | 1 | Rail status/fees change | `pay_rail_id`, `country_code`, `status`, `retire_on?` | 22 (`pay.pay_rail_changed`, 30-day notices to payees on the rail through `pay.ListPayeesOnRail`); 23 and 12 struck (no handler; M-10 and `CheckEligibility` read `ListRailsForCountry`, R-032) |
| `pay.reconciliation.exception_raised` *(new)* | 1 | New exception | `exception_id`, `type`, `severity`, `provider_account_id?`, `practitioner_id?` (only when the exception names a practitioner) | 22 (staff type `staff.reconciliation_exception` → `finance_approver`, `35` R-050); A-01 tile reads `pay.GetReconciliationStatus`; 25 and 26 struck (R-035, R-050) |
| `pay.balance.settled` | 1 | Closure-pending payee owed reaches 0 | `practitioner_id`, `settled_at` | 10 (unblock deletion) |
| `pay.tax_document.ready` *(new; requested by 22)* (v1) | 1 | Annual tax document recorded | `tax_document_id`, `tax_year`, `form` | 22 (S-27.7); producer row confirmed by `35` R-066 |

### 5.4 Events consumed

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `work.work_session.closed` | 15 | `AccrueWorkTime` | Time lines, priced at the higher of the session's rate snapshot and the placement's locked rate at `closed_at` (R-046); sessions with `subject_type = review` and a `review_kind` (`review`, `challenge`, `adjudication`) accrue `review_time` (`35` R-038) | Retry with backoff; dead-letter alerts; nightly re-accrual |
| `work.work_session.credited` | 15 | `AccrueOutageCredit` | `outage_credit` line (C1, D-35 automatic credit, `35` R-046) | Retry; idempotent per `(work_session, outage_credit, revision)` |
| `work.brief.submitted` | 15 | `AccrueUnitPay` | Per-unit line | As above |
| `work.brief.voided` | 15 | `MarkLinesAccepted` | Time paid | Retry |
| `work.time_correction.decided` | 15 | `SupersedePayLine` / `CreateAdjustment` (system) | §4.11 | Retry; if the line is held/included, queued in `pay_line_events`-driven follow-up |
| `work.training.completed` | 15 | No-op for pay (time comes from the session); verifies a training line exists | Exception if missing | Recon |
| `quality.submission.accepted` | 16 | `MarkLinesAccepted` | Acceptance | Retry |
| `quality.challenge.decided` | 16 | `MarkLinesAccepted` when the outcome accepts the submission; records "effect on pay" | — | Retry |
| `quality.calibration_round.completed` | 16 | Verifies calibration lines accepted; fixed-amount rounds accrue here | Line | Retry |
| `quality.submission.not_accepted` | 16 | `ApplySubmittedTimePolicy` | Applies `pay.submitted_time_payable_policy`: default `on_submission` changes no money (R-101); under `on_acceptance` lines stay `submitted` pending the appeal path (`35` R-039) | Retry |
| `staffing.placement.ending_notice_issued` | 14 | `AccrueWindDown` | Wind-down line | Retry; mismatch alert |
| `staffing.placement.ending_notice_amended` *(add to 03)* | 14 | `AccrueWindDown` (revision) | Increase → delta line; reduction supersedes the unpaid line only when `practitioner_agreement_dr_id` is present, otherwise the notice stands (`35` R-060, R-102) | Retry |
| `staffing.referral.qualified` (v1) | 14 | `AccrueReferralBonus` | Line | Retry |
| `standing.account_review.opened` | 18 | `LinkOrProposeHold` | When the event carries `linked_hold_ids` (T&S-case origin): re-links those holds to the review and aligns `SLA-HOLD-REVIEW` with `SLA-APPEAL`, no second proposal. Otherwise (14 quality endings, 16 authenticity escalations) and the review has a pay effect: `CreateHold` proposal for finance (`35` R-095) | Retry; if lines are already in an approved run, proposal notes them for the next action |
| `standing.account_review.decided` *(add to 03)* | 18 | `ReleaseHold` (system) when no fraud finding | Release | Retry |
| `standing.appeal.submitted` *(add to 03)* | 18 | Dispute → `escalated` when subject is a pay query | Status | Retry |
| `standing.appeal.decided` | 18 | Release holds, apply `release_pay` / `compensation` remedies (`CreateAdjustment` system), resolve escalated query; with outcome `upheld` or `partly_upheld` whose findings cover held lines, records the appeal condition of `ForfeitHeldLines` (`35` R-097) | Money remedies | Retry; remedies idempotent by remedy ID |
| `ops.case.fraud_finding_recorded` | 25 | Record the finding condition for `ForfeitHeldLines` / debit adjustments (no automatic forfeiture: still a two-person command, and forfeiture also waits for the appeal decision, guard `PAY.FORFEIT_APPEAL_PENDING`, `35` R-097) | Enables | Retry |
| `ops.case.closed` *(add to 03)* | 25 | `ReleaseHold` for holds with basis `ts_case` and no finding | Release | Retry |
| `iam.account_deletion.scheduled` | 10 | Payee `closure_pending`; plan final pay | §4.15 | Retry |
| `iam.account_deletion.cancelled` *(add to 03)* | 10 | Payee `active` | — | Retry |
| `profile.work_authorisation.declared` *(add to 03)* | 11 | `EnsurePayee` / update pay country (method re-setup if the rail changes) | Payee | Retry |
| `platform.sla_clock.breached` / `at_risk` *(add to 03)* | 26 | Escalate holds, queries, runs; on `SLA-HOLD-REVIEW` breach apply `C5.hold_breach_action = auto_release_unless_renewed` (`35` R-106) | Alerts; A-01 reads them through queries | Retry |
| `staffing.placement.ending_notice_withdrawn` *(add to 03)* | 14 | `SupersedePayLine` (system) on the unpaid `wind_down` line, only when the event carries `practitioner_agreement_dr_id` (14 §3 `WithdrawEndingNotice`, `35` R-060) | Wind-down line superseded to zero; paid lines untouched | Retry; if the line is `included`/`paid`, nothing is reversed (no clawback) |
| `ops.case.fraud_finding_reversed` *(registered by `35` R-067)* | 25 | `RestoreForfeitedLines`: removes forfeiture eligibility; for lines already forfeited, a credit line (`CreateAdjustment` system, reason `remedy_compensation`) with a DR citing the reversal, plus a late incident with cause `released_hold` (`35` R-046) | Money restored | Retry; idempotent by finding ID |
| `ops.commitment.parameter_changed` | 25 | Marks the published method's `parameter_snapshot` stale (A-20 "re-publish required"); refreshes cached C1/C2/C5 values | Flag | Retry |
| `iam.account_deletion.completed` | 10 | Payee keeps the pseudonymous ID; payout methods `removed`; dispute texts become erasable when D-08 allows | — | Retry |
| `ops.protective_lock.applied` | 25 | `FreezeRecentPayoutMethods` | Methods changed within `pay.method_change_hold_hours` frozen; attempts to them wait (`35` R-043) | Retry; idempotent per lock |
| `ops.protective_lock.released` | 25 | `ResumePayoutMethods` | Freeze cleared; waiting attempts proceed (R-043) | Retry |
| `ops.welfare_request.referred` (v1) | 25 | `AccrueCounsellingSession` (= `AccrueFixedUnit`, `pay_subject = counselling_session`) | `fixed_unit` line once the practitioner's attendance attestation is recorded (`35` R-046, R-111) | Retry |
| `profile.background_check.completed`, `record.letter.signed` / `.declined`, `content.contribution.accepted` (v1) | 11, 19, 23 | `AccrueFixedUnit` | `fixed_unit` line for `background_check`, `reference_letter`, `contribution` (`35` R-111) | Retry; `rate_card_missing` alert |

This table is normative for 17's subscriptions (`35` R-032). 17 does **not** subscribe to, and producers strike 17 from: `work.brief.resubmitted` (rework time arrives as `work.work_session.closed`), `staffing.placement.started` / `.ended` (closure covers final pay), `staffing.placement.rate_raised` (the "higher of" pricing rule in `AccrueWorkTime` applies a raise to work closed after its `effective_at`), `labs.project.paused` (no standby pay until D-35), `labs.invoice.overdue` (pay is independent of client payment, D-31), `record.level.changed` (level read at accrual) and `platform.maintenance_window.changed` (26 refuses windows that overlap a pay run, R-148) (`35` R-046, R-063). Handlers 17 runs that producers did not list (`ops.case.closed`, `ops.commitment.parameter_changed`) are added to 25's column.

## 6. Permissions and RLS policies

### 6.1 Role × action matrix

Permissions introduced by this module (to add to the catalogue in `00_conventions.md` §5.5 and map to roles in 10's grant templates):

| Permission | Meaning | Default roles |
|---|---|---|
| `pay:read` | Full read of practitioner pay rows (lines, statements, holds, queries, runs) | `finance_preparer`, `finance_approver`; `appeals_reviewer` only for practitioners in an assigned case |
| `pay:read_masked` | Same reads through masked views: payout destination hints, provider refs and query message bodies hidden | `support_agent`, `ts_investigator`, `ts_lead`, `practitioner_advocate` (assigned practitioners only) |
| `pay:reveal_pii` | Reveal a masked payout hint or provider ref with a stated purpose (audit event, `00` §14) | `finance_approver` |
| `pay_runs:write` | Prepare and refresh runs, resolve exceptions, mark ready, create ad-hoc runs, retry payouts, record funding | `finance_preparer`, `finance_approver` |
| `pay_runs:approve` | Approve a run (second person) and classify late incidents | `finance_approver` |
| `pay_holds:write` | Propose and release holds | `finance_preparer`, `finance_approver`, `ts_lead` (propose only) |
| `pay_holds:approve` | Approve or reject a proposed hold | `finance_approver` |
| `pay_holds:forfeit` | Forfeit held lines after a fraud finding (two people) | `finance_approver` (actor), `ts_lead` or `legal_approver` (second) |
| `pay_disputes:decide` | Acknowledge, request information, decide pay queries | `finance_preparer` (level 1), `finance_approver` (levels 1 and 2) |
| `pay_adjustments:write` / `pay_adjustments:approve` | Create adjustments / approve debits and credits above threshold | preparer / approver |
| `pay_rates:write` / `pay_rates:approve` | Draft pay method versions / approve and publish them; set rails | preparer / `finance_approver` + `legal_approver` |
| `pay_journal:read` | Read journal, balances, trial balance and reconciliation | finance roles, `external_auditor` |
| `pay_journal:approve` | Reverse journal entries, resolve money-moving reconciliation exceptions (second person), close periods | `finance_approver` |
| `pay_journal:export` | Export journal and trial balance | `finance_approver`, `external_auditor` |
| `pay_reconciliation:decide` | Assign and resolve reconciliation exceptions | finance roles |

Labs have no pay permission: lab users never read `pay.*` (`lab_org_id` on pay lines is a billing attribute, not a tenant key); L-22 gets aggregated cost through 13. Cells: `✓` allowed, `own` own rows only, `scoped` within grant scope and not conflict-excluded, `masked` through masked views, `2p` requires a second approver, `—` not allowed.

| Action | practitioner | anon | support_agent | finance_preparer | finance_approver | legal_approver | ts_lead | appeals_reviewer | delivery_lead | external_auditor | system |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `AccrueWorkTime`, `AccrueUnitPay`, `MarkLinesAccepted`, `AccrueWindDown`, `AccrueReferralBonus` | — | — | — | — | — | — | — | — | — | — | ✓ |
| `SupersedePayLine` | — | — | — | ✓ (DR; decrease only under guard S) | ✓ | — | — | — | — | — | ✓ (time correction, notice change) |
| `CreateAdjustment` credit | — | — | — | ✓ (2p above threshold) | ✓ | — | — | — | — | — | ✓ (remedies, dispute outcomes) |
| `CreateAdjustment` debit (fraud offset) | — | — | — | proposes | 2p | — | — | — | — | — | — |
| `CreateHold` | — | — | — | ✓ | ✓ | — | scoped (own cases) | — | — | — | ✓ (proposal from account review) |
| `ApproveHold`, `RejectHold` | — | — | — | — | 2p (≠ proposer) | — | — | — | — | — | — |
| `ReleaseHold` | — | — | — | ✓ | ✓ | — | — | — | — | — | ✓ (basis closed, remedy) |
| `ForfeitHeldLines` | — | — | — | — | ✓ actor | 2p | 2p | — | — | — | — |
| `OpenPayDispute` | own | — | — | ✓ (staff-opened from a run exception) | ✓ | — | — | — | — | — | — |
| `AddDisputeInformation`, `WithdrawPayDispute`, `RequestDisputeSecondReview` | own | — | — | — | — | — | — | — | — | — | — |
| `AcknowledgePayDispute`, `RequestDisputeInformation` | — | — | — | ✓ | ✓ | — | — | — | — | — | — |
| `DecidePayDispute` level 1 / level 2 | — | — | — | L1 | L1, L2 (≠ L1 decider) | — | — | — | — | — | — |
| `OpenCycle`, `CloseCycle` | — | — | — | — | — | — | — | — | — | — | ✓ |
| `PreparePayRun`, `CreateAdHocPayRun` | — | — | — | ✓ | ✓ | — | — | — | — | — | ✓ |
| `ResolveRunException`, `MarkPayRunReady` | — | — | — | ✓ (human) | ✓ (then cannot approve) | — | — | — | — | — | — |
| `ApprovePayRun` | — | — | — | — | 2p (≠ `ready_by`) | — | — | — | — | — | — |
| `SendPayRun`, `ExecutePayoutAttempt`, `ApplyPayoutResult`, `ResolveUnknownPayout`, `ReconcilePayRun` | — | — | — | — | — | — | — | — | — | — | ✓ |
| `RetryPayout` | — | — | — | ✓ | ✓ | — | — | — | — | — | ✓ |
| `DetectLatePay`, `IssueLateCompensation`, `PublishStatements`, `RenderStatementDocuments` | — | — | — | — | — | — | — | — | — | — | ✓ |
| `ClassifyLateIncident` | — | — | — | — | ✓ (DR) | — | — | — | — | — | — |
| `EnsurePayee`, `SettlePayeeBalance`, `ApplyPayeeStatus`, `ApplyTaxFormStatus`, `RecordTaxDocument` | — | — | — | — | — | — | — | — | — | — | ✓ |
| `SetupPayoutMethod`, `SetPrimaryPayoutMethod`, `RemovePayoutMethod`, `SubmitTaxForm` | own | — | — | — | — | — | — | — | — | — | — |
| `DraftRateMethodVersion`, `SubmitRateMethodForApproval` | — | — | — | ✓ | ✓ | — | — | — | — | — | — |
| `PublishRateMethodVersion`, `SetPayRail` | — | — | — | — | ✓ (≠ editor) | 2p | — | — | — | — | — |
| `RecordFunding` | — | — | — | ✓ | ✓ | — | — | — | — | — | — |
| `IngestProviderReport`, `ReconcileProviderAccount`, `ReconcileInternal` | — | — | — | ✓ (manual re-run) | ✓ | — | — | — | — | — | ✓ |
| `ResolveReconciliationException` | — | — | — | ✓ (no money moved) | 2p (money moved) | — | — | — | — | — | ✓ (`auto_matched`) |
| `ReverseJournalEntry` | — | — | — | proposes | 2p | — | — | — | — | — | — |
| `CloseAccountingPeriod` | — | — | — | — | ✓ (DR) | — | — | — | — | — | — |
| `RevealPayoutDetail` | — | — | — | — | ✓ (purpose, audit) | — | — | — | — | — | — |
| `GetPayOverview`, `ListStatements`, `GetStatement`, `GetPaySetup`, `GetLateCompensationLog`, `ListPayDisputes`, `GetPayDispute`, `ListAnnualTaxDocuments` | own | — | masked | ✓ | ✓ | — | masked, scoped | scoped (case subject) | — | — | ✓ |
| `GetPayTile`, `GetWorkLogPayAnnotations`, `GetBriefPayStatus` (called by 14, 15, 16 under the practitioner's actor) | own | — | — | — | — | — | — | — | — | — | ✓ |
| `GetPublicPaySheet`, `ListRailsForCountry` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `ListPayRuns`, `GetPayRun` | — | — | — | ✓ | ✓ | — | — | — | — | scoped (sample) | ✓ |
| `GetPractitionerPayLedger` | — | — | masked | ✓ | ✓ (+ reveal) | — | masked, scoped | scoped (case subject) | — | scoped (sample) | ✓ |
| `ListDisputesAndHolds` | — | — | — | ✓ | ✓ | — | scoped (holds on own cases) | scoped | — | — | ✓ |
| `GetJournal`, `GetReconciliationStatus` | — | — | — | ✓ | ✓ | — | — | — | — | ✓ | ✓ |
| `GetRateTables`, `GetRateCard` | — | — | — | ✓ | ✓ | ✓ | — | — | ✓ (read) | — | ✓ (13, 14, 15) |
| `CalculateWindDown`, `GetPayOwed` | own (`GetPayOwed` via E-51) | — | — | ✓ | ✓ | — | — | — | ✓ (A-10) | — | ✓ (10, 13, 14, 18) |
| `GetBriefRateQuote`, `GetPayeeReadiness`, `ListBillableCost`, `GetReferenceFxRate` | — | — | — | — | — | — | — | — | — | — | ✓ |

Separation of duties (Ops §0.5, `00` §5.5) is enforced in the domain layer and recorded on the DR: `ready_by ≠ approved_by` on runs, `proposed_by ≠ approved_by` on holds, `requested_by ≠ approved_by` on adjustments, level-2 dispute decider ≠ level-1 decider, rate-method editor ∉ {finance approver, legal approver}, and no staff member acts on their own pay (`actor.userId` never equals the subject practitioner's user) or on a practitioner in their conflict exclusions (18).

### 6.2 RLS policies

Every `pay.*` table has RLS enabled and forced. Append-only tables (`pay_lines`, `pay_line_events`, `adjustments`, `wind_down_calculations`, `tax_documents`, `hold_lines`, `pay_dispute_lines`, `pay_dispute_messages`, `pay_run_item_lines`, `payout_attempt_events`, `fx_rates`, `statements`, `statement_lines`, `statement_documents`, `journal_entries`, `journal_postings`, `provider_report_lines`, `reconciliation_matches`, `provider_balance_snapshots`) have `INSERT` policies only and the `<table>__append_only` trigger (`platform.forbid_mutation()`). The journal tables have **no** `writer_pay` insert policy: rows enter only through `pay.post_journal_entry`, a `security definer` function owned by the non-login role `pay_journal_owner`, on which `writer_pay` has `EXECUTE`.

Helper functions live in schema `app`, owned and migrated by 26 like every RLS helper (`stable`, `security definer`, `set search_path = ''`, reading 17's tables, wrapped in `(select …)` in policies; `35` R-086). The `pay.` names below are kept as the policy-text aliases of `app.pay_is_own`, `app.pay_staff_full`, `app.pay_staff_case`, `app.pay_dispute_owner` and `app.pay_line_owner`:

| Function | Returns |
|---|---|
| `pay.is_own(practitioner_id uuid)` | `practitioner_id = app.practitioner_id()` |
| `pay.staff_full()` | `app.staff_can('pay:read')` and the subject is not the actor themself |
| `pay.staff_case(practitioner_id uuid)` | `app.staff_can('pay:read_masked')` or `app.staff_can('pay:read')` limited to grants scoped to a case, and the practitioner is the subject of a case or appeal assigned to the actor, and not conflict-excluded (calls `app.is_assigned_to_case(subject_type, subject_id)`, which replaces 18's `standing.is_assigned_to_subject`, and 18's exclusions through `standing.GetConflictExclusions`; `35` R-086, R-085) |
| `pay.dispute_owner(pay_dispute_id uuid)` | The dispute's `practitioner_id` |
| `pay.line_owner(pay_line_id uuid)` | The line's `practitioner_id` |

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| rate_methods, rate_method_versions, rate_cards | `<table>__select__public` | select | anon, authenticated | `rate_method_versions.status in ('published','superseded')` (rate_cards and rate_methods via their version); drafts invisible to the public |
| rate_methods, rate_method_versions, rate_cards | `<table>__select__staff` | select | authenticated | `(select app.staff_can('pay:read')) or (select app.staff_can('pay_rates:write')) or (select app.staff_can('pay_rates:approve'))` |
| rate_methods, rate_method_versions, rate_cards | `<table>__insert__writer`, `<table>__update__writer` | insert, update | writer_pay | `true`; trigger `rate_method_versions__freeze` blocks non-status updates from `in_review` on, and blocks any change to cards of a non-draft version |
| contracting_entities, pay_rails | `<table>__select__public` | select | anon, authenticated | `status <> 'planned'` (and for rails `status <> 'retired'` on public pages; staff see all) |
| contracting_entities, pay_rails, provider_accounts | `<table>__select__staff` | select | authenticated | `(select app.staff_can('pay:read'))` |
| provider_accounts | `provider_accounts__select__system` | select | app_system | `true` (no practitioner or public access; `secrets_ref` is a name, never a secret) |
| pay_cycles | `pay_cycles__select__public` | select | anon, authenticated | `true` (schedule is public on M-10) |
| payees | `payees__select__owner` | select | authenticated | `(select pay.is_own(practitioner_id))` |
| payees | `payees__select__staff` | select | authenticated | `(select pay.staff_full()) or (select pay.staff_case(practitioner_id))` |
| payout_methods | `payout_methods__select__owner` | select | authenticated | `(select pay.is_own(practitioner_id))` and `status <> 'removed'` |
| payout_methods | `payout_methods__select__staff` | select | authenticated | `(select pay.staff_full())`; masked readers use `pay.payout_methods_masked_v` (security-barrier view: `display_hint` reduced to rail and currency, `provider_payee_ref` null) |
| tax_profiles | `tax_profiles__select__owner` | select | authenticated | `(select pay.is_own(practitioner_id))` |
| tax_profiles | `tax_profiles__select__staff` | select | authenticated | `(select pay.staff_full())`; the `age`-encrypted W-8BEN is read only through `platform.StreamDecryptedFile` after `pay:reveal_pii` with purpose; no signed URL to ciphertext (`35` R-078) |
| tax_documents | `tax_documents__select__owner`, `__staff` | select | authenticated | owner `pay.is_own`; staff `pay.staff_full()` |
| tax_documents | `tax_documents__delete__retention` | delete | app_retention | `true`, whole rows only at the end of the retention period, with a deletion receipt (append-only, retention-deletable class, `35` R-126) |
| pay_lines, pay_line_states, adjustments, wind_down_calculations, late_pay_incidents | `<table>__select__owner` | select | authenticated | `(select pay.is_own(practitioner_id))` |
| pay_lines, pay_line_states, adjustments, wind_down_calculations, late_pay_incidents | `<table>__select__staff` | select | authenticated | `(select pay.staff_full()) or (select pay.staff_case(practitioner_id))` |
| pay_line_events | `pay_line_events__select__owner` | select | authenticated | `(select pay.line_owner(pay_line_id)) = (select app.practitioner_id())` |
| pay_line_events | `pay_line_events__select__staff` | select | authenticated | `(select pay.staff_full()) or (select pay.staff_case(pay.line_owner(pay_line_id)))` |
| pay_line_states | `pay_line_states__all__writer` | insert, update | writer_pay | `true` (only the transition trigger writes; `pay.rebuild_projections` may truncate and rebuild as `writer_pay`) |
| holds, hold_lines | `<table>__select__owner` | select | authenticated | owner via `practitioner_id` (hold_lines via the hold); the practitioner sees amount, basis type and the linked review, never staff notes |
| holds, hold_lines | `<table>__select__staff` | select | authenticated | `(select pay.staff_full()) or (select app.staff_can('pay_holds:write')) or (select pay.staff_case(practitioner_id))` |
| pay_disputes, pay_dispute_lines | `<table>__select__owner` | select | authenticated | `(select pay.is_own(practitioner_id))` (lines via dispute owner) |
| pay_disputes, pay_dispute_lines | `<table>__select__staff` | select | authenticated | `(select pay.staff_full()) or (select pay.staff_case(practitioner_id))` |
| pay_disputes | `pay_disputes__insert__owner` | insert | — | none: practitioners open queries only through `OpenPayDispute` (writer); no self-service insert policy |
| pay_dispute_messages | `pay_dispute_messages__select__owner` | select | authenticated | `(select pay.dispute_owner(pay_dispute_id)) = (select app.practitioner_id())` |
| pay_dispute_messages | `pay_dispute_messages__select__staff` | select | authenticated | `(select pay.staff_full())` (masked readers see metadata only through `pay.pay_dispute_messages_masked_v`) |
| pay_dispute_message_texts | `pay_dispute_message_texts__select__owner_or_staff` | select | authenticated | `exists (select 1 from pay.pay_dispute_messages m where m.body_sha256 = body_sha256 and (pay.dispute_owner(m.pay_dispute_id) = (select app.practitioner_id()) or (select pay.staff_full())))` |
| pay_dispute_message_texts | `pay_dispute_message_texts__delete__retention` | delete | app_retention | `true` (deletion receipt; hash stays on the message) |
| pay_runs, pay_run_items, pay_run_item_lines, pay_run_exceptions, payout_attempts, payout_attempt_events, fx_rates | `<table>__select__staff` | select | authenticated | `(select app.staff_can('pay:read'))`; `external_auditor` reads through `pay.audit_sample_v` |
| pay_run_items, payout_attempts | `practitioner_payouts_v` (security-barrier view) | select | authenticated | `practitioner_id = (select app.practitioner_id())`; exposes item status, net, currency, rail, latest attempt status and dates; never provider refs or failure raw codes |
| statements, statement_lines, statement_documents | `<table>__select__owner` | select | authenticated | `(select pay.is_own(practitioner_id))` (lines and documents via the statement) |
| statements, statement_lines, statement_documents | `<table>__select__staff` | select | authenticated | `(select pay.staff_full()) or (select pay.staff_case(practitioner_id))`; `payout_display_hint` masked for `pay:read_masked` via `pay.statements_masked_v` |
| gl_accounts, journal_entries, journal_postings, gl_account_balances, accounting_periods | `<table>__select__staff` | select | authenticated | `(select app.staff_can('pay_journal:read'))` |
| journal_entries, journal_postings | `<table>__insert__journal_owner` | insert | pay_journal_owner | `true` (only reached through `pay.post_journal_entry`); `writer_pay` has no insert policy |
| gl_account_balances | `gl_account_balances__update__journal_owner` | insert, update | pay_journal_owner | `true` (posting function); rebuild by `pay.rebuild_projections` as `pay_journal_owner` |
| reconciliation_runs, provider_report_lines, reconciliation_matches, reconciliation_exceptions, provider_balance_snapshots | `<table>__select__staff` | select | authenticated | `(select app.staff_can('pay_journal:read')) or (select app.staff_can('pay_reconciliation:decide'))` |
| every table | `<table>__select__system` | select | app_system | `true` |
| every mutable table | `<table>__insert__writer`, `<table>__update__writer` | insert, update | writer_pay | `true` (transitions guarded by `where status = $expected` and `lock_version`, `00` §8.5) |
| every append-only table except the journal | `<table>__insert__writer` | insert | writer_pay | `true` |

Practitioner-derived figures (E-29 tiles) are computed by queries from the practitioner's own sub-ledger accounts through the security-barrier view `pay.my_balances_v` (`gl_accounts.practitioner_id = app.practitioner_id()` joined to `gl_account_balances`), because the journal tables themselves are staff-only.

Storage policies: bucket `statements` (path `p/<practitioner_id>/pay/statements/…`) is read only through signed URLs issued after the row policies above pass; bucket `tax-forms` (path `p/<practitioner_id>/pay/tax_profiles/…`, `age`-encrypted objects) is read only through the decrypting route `platform.StreamDecryptedFile` (same `download` audit row; `35` R-078); raw provider reports (`s/pay/provider_reports/…`) are staff-only (`pay_journal:read`).

## 7. Background jobs and schedules

All schedules are rows in `platform.schedules` run by 26's single minute dispatcher (UTC cron); jobs marked **critical** set `is_commitment_critical = true` and send a Better Stack heartbeat. Preview environments run none of these crons (`02` §4: no duplicate pay runs). Every job calls module commands under a `system` actor and is safe to re-run.

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `pay.open_cycles` | `10 0 * * *` | `scheduled_pay_on` | `OpenCycle` until 6 future cycles exist from the schedule parameters (`pay.cycle_cadence`, `pay.cycle_cutoff_weekday`, `pay.cycle_cutoff_time_utc`, `pay.pay_day_offset_business_days`); pay dates that fall on a non-business day move to the previous business day of the contracting entity's calendar | Retry; alert if fewer than 2 future cycles exist |
| `pay.close_cycle` **critical** | `*/5 * * * *` | `cycle_id` | `CloseCycle` for the open cycle whose `cutoff_at ≤ now()`; opens the next in the same transaction | Retry each run; covered by heartbeat H3 (`platform.check_critical_schedules`, `35` R-138); page if a cycle is open > 30 min past cutoff |
| `PayRunWorkflow` **critical** (Cloudflare Workflow) | `pay.cycle.closed`; ad hoc on `CreateAdHocPayRun` | `pay_run_id` (Workflow instance ID) | Steps: fetch balances and FX → `PreparePayRun` → daily refresh until `approved` (`step.sleep` 24 h, refresh at 06:00 UTC) → `step.sleepUntil(send_not_before_at)` → `SendPayRun` → one `step.do` per attempt (`ExecutePayoutAttempt`) → poll until all items final → `ReconcilePayRun`. `SendPayRun` and `ExecutePayoutAttempt` honour flag `pay.payouts_enabled`: when off they refuse with `PAY.PAYOUTS_PAUSED`, the run waits and late-pay compensation still applies (a safe stop that never cancels a promise, `35` R-119) | Each step retries with backoff; a step failure never repeats a provider call without the attempt's idempotency key; the pay-day heartbeat is H2, sent by `pay.prepare_deadline_check` (R-138); manual runbook RB-01 in `33` |
| `pay.prepare_deadline_check` **critical** | `0 * * * *` | `pay_run_id + hour` | Alerts when a run is not `approved` `pay.prepare_deadline_hours` before `send_not_before_at`, or is blocked by a funding shortfall. Pings heartbeat **H2** daily when no run is due, and on pay day only when every due run is `sent` (`35` R-119, R-138) | Page finance approver and founder; a missing H2 ping pages through Better Stack |
| `pay.execute_due_attempts` | `*/5 * * * *` | `payout_attempt_id` | Backstop to the Workflow: `ExecutePayoutAttempt` for attempts `created` > 10 min; `RetryPayout` for items with `next_retry_at ≤ now()` | Retry; alert on attempts `created` > 1 h |
| `pay.resolve_unknown_payouts` **critical** | `*/10 * * * *` | `payout_attempt_id + try_no` | `ResolveUnknownPayout` for attempts `unknown` or `submitting` older than `pay.unknown_lookup_delay_minutes` | Backoff; alert after `pay.unknown_max_lookups`; never creates a new attempt while unresolved; covered by H3 (R-138) |
| `pay.poll_payouts` | `*/15 * * * *` (only acts when non-final attempts exist) | `payout_attempt_id + poll window` | Fetch provider status for non-final attempts; `ApplyPayoutResult` (`source = poll`) | Retry; alert if an attempt is non-final > `pay.payout_max_transit_business_days` |
| `pay.detect_late_pay` **critical** | `5 * * * *` | `pay_run_id + scheduled_pay_on` | `DetectLatePay` once the end of `scheduled_pay_on` has passed in `pay.reference_time_zone`; also for released holds past the date they would have been paid | Retry; covered by H3 (R-138) |
| `pay.accrue_late_credit_daily` | `20 0 * * *` | `incident_id + date` | Updates `accrued_credit_minor` on open incidents (E-34 "credit accrues daily"); `IssueLateCompensation` for incidents whose item is now `in_transit` | Retry |
| `pay.enforce_hold_limits` **critical** | `*/15 * * * *` | `hold_id + basis_status` | Backstop to events: system `ReleaseHold` for active holds whose basis is closed without a fraud finding (X4); auto-release with a DR for holds with no account review open within `C5.hold_max_unnotified_hours` (default 24, `35` R-095); `hold_sla_at_risk` exceptions; on `SLA-HOLD-REVIEW` breach, `C5.hold_breach_action = auto_release_unless_renewed`: the hold is released unless a `finance_approver` renewed it once with a DR citing new evidence; breaches are recorded and counted either way (`35` R-106) | Alert finance approver; A-01 breach tile (read through `pay.ListDisputesAndHolds`, R-035); covered by H3 (R-138) |
| `pay.release_due_holds` | `0 * * * *` | `hold_id + release_due_on` | For released lines whose next scheduled run is after the `SLA-RELEASE` due date, `CreateAdHocPayRun` (`hold_release`) | Retry; page if release would breach in < 1 business day |
| `pay.render_statement_documents` | `pay.statement.published` | `statement_id + format + renderer_version` | `RenderStatementDocuments` (PDF, CSV) | Retry; E-30 renders on demand meanwhile; alert after 6 h |
| `pay.mark_payout_methods_eligible` | `*/15 * * * *` | `payout_method_id + eligible_from_at` | Emits `pay.payout_method.ready` when `eligible_from_at` passes for a `ready` method | Retry |
| `pay.sync_payee_status` | `0 5 * * *` | `payout_method_id + date` | Backstop for missed provider account webhooks: fetch status for `pending_setup`, `verifying`, `needs_attention` methods; `ApplyPayeeStatus` | Retry; dependency alert |
| `pay.tax_form_expiry_notices` | `0 6 * * *` | `tax_profile_id + threshold` | `valid` → `expiring` at 60 days, notices at 60 and 14 days, `expired` after `valid_until_on` | Retry |
| `pay.snapshot_fx_rates` | `30 16 * * 1-5` | `pair + reference date` | Fetch ECB reference rates for configured pairs into `fx_rates` (`ecb_reference`) | Retry; stale rate (> 3 business days) raises `fx_missing` at prepare |
| `pay.fund_check` | `0 12 * * *` | `provider_account_id + scheduled_pay_on` | For runs due within `pay.funding_lead_business_days`: forecast required vs available per provider account; alert finance to top up (`RecordFunding` after the bank transfer) | Alert; shortfall at approval is blocking |
| `pay.ingest_provider_reports` | `15 3 * * *` per provider account; `15 * * * *` on pay days and the 3 days after | `provider_account_id + window` | `IngestProviderReport` then `ReconcileProviderAccount` (transactions + balance) | Retry; `DEPENDENCY` → run `failed`, alert if no successful ingest for 36 h |
| `pay.reconcile_ledger_integrity` | `30 2 * * *` | `date + attempt` | `ReconcileInternal(ledger_integrity)` | P1 alert on `ledger_unbalanced`; blocks approvals |
| `pay.reconcile_subledger` | `40 2 * * *` | `date + attempt` | `ReconcileInternal(subledger_vs_lines)` | Alert; blocks the affected practitioners' items |
| `pay.reconcile_work_log` | `50 2 * * *` and inside `PreparePayRun` | `window + attempt` | `ReconcileInternal(work_log_vs_lines)`; auto re-accrues missing lines (C1) | Alert on mismatch; blocks the run |
| `pay.rederive_statements` | `0 4 * * *` (last 2 days); `0 5 * * 0` (weekly 2% sample of older, `pay.statement_sample_bps`) | `statement_id + date` | `ReconcileInternal(statement_rederivation)` | P1 alert on mismatch; stops further publication until explained |
| `pay.rebuild_projections` | `0 3 * * 0` | `date` | Rebuilds `pay_line_states` and `gl_account_balances` into shadow tables, compares, swaps only when equal; otherwise raises `projection_drift` | Alert; never swaps a drifting projection silently |
| `pay.settle_payee_balances` | `pay.payout.succeeded` for `closure_pending` payees; `30 5 * * *` | `practitioner_id + date` | `SettlePayeeBalance` | Retry; 10's daily re-evaluation is the second backstop |
| `pay.open_accounting_period` | `5 0 1 * *` | `period_key` | `OpenAccountingPeriod` for the new month | Retry |
| `pay.period_close_reminder` | `0 9 3 * *` | `period_key` | Reminds finance approver to `CloseAccountingPeriod` for last month; lists blocking exceptions | — |
| `pay.export_journal` | on `CloseAccountingPeriod` | `period_key` | Journal and trial balance CSV to R2 (`02` row 8); `export_file_id` | Retry; alert |
| `pay.issue_annual_tax_documents` (v1) | `0 6 10 1 *` | `practitioner_id + tax_year + form` | Annual pay summary PDFs for non-US payees; 1099 status from Stripe webhooks (`RecordTaxDocument`) | Retry; alert before the statutory deadline (31 Jan for 1099-NEC) |

**Parameters read by this module** (`00` §12.3; commitment parameters live in 25, operational ones in `platform.config_parameters`): `C2.wind_down_expected_hours_rule`, `C5.late_credit_bps_per_business_day`, `C5.late_credit_minimum_minor`, `C5.late_credit_cap_bps`, `C5.late_credit_applies_to_released_holds`, `C5.hold_review_sla_business_days`, `C5.hold_breach_action` (`auto_release_unless_renewed`, R-106), `C5.hold_max_unnotified_hours` (24, R-095), `C5.release_sla_business_days`, `C5.dispute_ack_business_days`, `C5.dispute_decision_business_days`, `C5.dispute_second_review_window_days`, `C5.dispute_window_days`, `C5.dispute_max_open_per_practitioner`, `C5.rail_change_notice_days`; `pay.cycle_cadence`, `pay.cycle_cutoff_weekday`, `pay.cycle_cutoff_time_utc`, `pay.pay_day_offset_business_days`, `pay.reference_time_zone`, `pay.send_time_local`, `pay.submitted_time_payable_policy` (build default `on_submission`, R-101), `pay.payouts_enabled` (feature flag in `platform.feature_flags`, R-119), `pay.submitted_time_max_pending_days`, `pay.minimum_payout_minor`, `pay.minimum_payout_max_carry_cycles`, `pay.method_change_hold_hours`, `pay.payout_max_attempts`, `pay.payout_retry_base_minutes`, `pay.unknown_lookup_delay_minutes`, `pay.unknown_max_lookups`, `pay.payout_max_transit_business_days`, `pay.prepare_deadline_hours`, `pay.funding_lead_business_days`, `pay.exception_time_edit_threshold_seconds`, `pay.exception_amount_median_multiple_bps`, `pay.adjustment_two_person_threshold_minor`, `pay.recon_match_window_hours`, `pay.recon_tolerance_minor`, `pay.statement_sample_bps`.

## 8. Integrations

External providers sit behind the `PayoutRail` port (ADR-0004 §8) implemented in `src/modules/pay/infra/rails/` with adapters `stripe-connect`, `stripe-global-payouts` and `wise`. The port, as used by this module:

```ts
interface PayoutRail {
  rail: 'stripe_connect' | 'stripe_global_payouts' | 'wise';
  onboard(input: { payeeId: string; country: string; currency: string; returnUrl: string }): Promise<{ providerPayeeRef: string; hostedUrl: string }>;
  payeeStatus(providerPayeeRef: string): Promise<{ status: 'pending' | 'verifying' | 'ready' | 'needs_attention' | 'disabled'; requirements: string[] }>;
  send(input: { attemptId: string; idempotencyKey: string; providerPayeeRef: string; amount: Money; ourReference: string; group: string }): Promise<SendResult>;
  lookupByReference(input: { idempotencyKey: string; ourReference: string; group: string }): Promise<SendResult | 'not_found'>;
  getStatus(providerTransferRef: string): Promise<SendResult>;
  listReportLines(window: { from: string; to: string }): AsyncIterable<NormalisedReportLine>;
  getBalances(): Promise<Array<{ currency: string; availableMinor: bigint; pendingMinor: bigint; asOf: string }>>;
  parseWebhook(rawBody: string, headers: Record<string, string>): Promise<NormalisedProviderEvent>; // signature verified first
}
```

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| Stripe Connect (Express) | out (API), in (webhooks `account.updated`, `transfer.*`, `payout.*` on connected accounts, tax-form status) | `PayoutRail` `stripe-connect`; webhooks at `/api/webhooks/stripe` via 26 inbox | Connected account IDs, onboarding links, transfers with `transfer_group` and metadata, connected-account payouts, W-9 status, 1099 status | API down → attempt `unknown`/retryable, resolved by lookup (§4.5); webhooks missed → poll and daily status sync | No fixed fee; $2 per monthly active account + 0.25% + $0.25 per payout (`02` row 22); 1099 $2.99 + $1.49 state per form (row 23). Variable only |
| Stripe Global Payouts | out, in (webhooks) | `PayoutRail` `stripe-global-payouts` | Recipient IDs, outbound payments from our financial account, statuses, returns | As above; country removed from Stripe's list → rail `retiring` with 30-day notice (E-33) | $1.50 per payout + 0.25–1.25% cross-border + 1% FX (row 22); requires US or UK Stripe account (D-02, ADR-0015) |
| Wise Business | out, in (webhooks, signature by Wise public key) | `PayoutRail` `wise` | Recipient IDs, quotes, transfers keyed by `customerTransactionId`, balance statements | API funding blocked by strong customer authentication → batch group funded in the Wise UI, still keyed (runbook `33`) | One-time $31 setup, fees from 0.23% (row 22). Opened only when the first practitioner in a gap country is engaged |
| ECB euro foreign exchange reference rates | out (HTTP GET, daily) | `FxReferencePort.fetch(pairs)` | Reference rates for display and estimates only | Unavailable → last rate kept with as-of; > 3 business days stale → `fx_missing` at prepare | Free, no key; recorded as a row in `02` §1 (`35` R-153). Display and estimates only; the provider's actual rate is stored on each payout attempt |
| Business bank account | manual | `RecordFunding` (finance enters bank reference); v1 bank CSV import | Top-ups to provider balances | Missing top-up → `funding_shortfall` blocks approval; `pay.fund_check` alerts a day ahead | — (`02` §5 row 14) |
| 26 Platform | in-transaction, events | outbox, `consumer_receipts`, `webhook_inbox`, `StartClock`/`PauseClock`/`ResumeClock`/`StopClock`, `RegisterUpload`, `IssueSignedUrl`, `StreamDecryptedFile` (W-8BEN reads, R-078), `platform.schedules`, `getParameter`, `platform.feature_flags` (`pay.payouts_enabled`), `platform.business_calendars` | Events, clocks `SLA-PAY-RUN`, `SLA-HOLD-REVIEW`, `SLA-RELEASE`, `SLA-DISPUTE`, files. Maintenance windows: 26 enforces "no pay run inside a maintenance window" in `ScheduleMaintenanceWindow` (it owns windows); Finance owns the pay calendar; an override is a two-person change with a DR. 17 does not subscribe to `platform.maintenance_window.changed` (`35` R-148, R-063, R-046) | Same database | — |
| Cloudflare Workflows, Queues, Cron (via 26) | in | `PayRunWorkflow`, queue consumers, minute dispatcher | Long-running pay run with sleeps and per-attempt steps | Step retries; heartbeat; manual runbook | Workflows 500,000 steps/month included in Workers Paid; a run uses about 6 steps per item, so the trigger is ~80,000 payout items/month (`02` row 12) |
| Supabase Storage (`statements`, `tax-forms` buckets; staff path for raw provider reports) | out | `platform.RegisterUpload` | Statement PDF/CSV, signed W-8BEN PDFs, raw report rows | Upload failure → retry; E-30 renders on demand | Free 1 GB; Supabase Pro is required before the first pay run anyway (ADR-0002) |
| Cloudflare R2 | out | `platform` export store | Monthly journal and trial-balance exports | Retry | 10 GB free (`02` row 8) |
| PDF renderer (26) | out | `PdfRenderer` port in 26 (adapter: Cloudflare Browser Rendering from a Workflow step; fallback `pdf-lib` for tabular documents), signed with `ArtifactSigner` (`35` R-152) | Statement and W-8BEN HTML → tagged PDF; the W-8BEN is `age`-encrypted before upload (R-078) | Unavailable → E-30 serves the HTML statement (canonical content, same hash) | Browser Rendering included time on Workers Paid **[verify]** (`02` §1) |
| Better Stack, Sentry (via 26) | out | heartbeats, alerts | Heartbeat **H2** (pay day, from `pay.prepare_deadline_check`); every **critical** job is covered by the composite **H3** (`platform.check_critical_schedules`), not its own monitor; P1 reconciliation alerts become staff type `staff.reconciliation_exception` in 22 (`35` R-138, R-050) | — | Free plans (`02` rows 15, 17); 7 of 10 Better Stack slots used platform-wide (ADR-0030) |
| Doppler | in (deploy) | env vars | Provider API keys and webhook secrets named by `provider_accounts.secrets_ref` | Missing secret → adapter refuses to start; no payout attempted | Free (`02` row 19) |
| 14 Staffing | sync query, events in/out | `staffing.GetPlacementTerms`; we serve `CalculateWindDown`, `GetPayeeReadiness`, `GetPayTile`, `GetRateCard`, `GetReferenceFxRate`, `GetPayOwed` | Locked rate, notice terms; wind-down amounts; readiness | Query down → accrual retries (never priced on a guess, AP11); our `CalculateWindDown` failing makes 14 fail closed (X8) | — |
| 15 Work Execution | events in, sync query | `work.work_session.closed` (including `review` sessions with `review_kind`, R-038), `work.work_session.credited`, `work.brief.submitted`, `work.brief.voided`, `work.time_correction.decided`; `work.ListClosedSessions`; we serve `GetBriefRateQuote`, `GetRateCard` (R-100), `GetWorkLogPayAnnotations`, `GetPayOverview` | Credited seconds, estimates, rate quote IDs | Missed events → nightly `work_log_vs_lines` re-accrual | — |
| 16 Quality | events in; we serve `GetBriefPayStatus` | `quality.submission.accepted`, `quality.submission.not_accepted` (R-039), `quality.challenge.decided`, `quality.calibration_round.completed` | Acceptance facts | Retry; on-submission policy makes acceptance non-blocking | — |
| 18 Standing | kernel calls, events in/out | `RecordDecision`, `AttachEvidence`; `standing.account_review.*`, `standing.appeal.*`; we serve `GetPayOverview`, `ListDisputesAndHolds`, `GetStatement` | DRs for every consequential pay action; hold bases; remedies | Kernel failure rolls back the pay transaction (no DR, no action) | — |
| 25 Ops, T&S | events in, sync query | `ops.GetCommitmentParameter`, `ops.case.fraud_finding_recorded` / `_reversed`, `ops.case.closed`, `ops.commitment.parameter_changed`, `ops.protective_lock.applied` / `.released` (R-043), `ops.welfare_request.referred` (v1, R-111) | C1/C2/C5 values; fraud findings (the only forfeiture gateway) | Parameter missing → fail closed (`precondition`) | — |
| 19 Practice Record | sync query | `record.GetLevel(practitioner_id, field_id)` (levels are per field; the headline level is the highest across fields, `35` R-028) | Field level at reservation for the C18 card lookup | Unavailable → quote fails closed (reservation retried by 15) | — |
| 10 IAM, 11 Profile | events in; we serve `GetPayOwed` | `iam.account_deletion.*`, `profile.work_authorisation.declared` | Closure state; residence and tax residence country | Retry | — |
| 13 Labs | out (events, query) | `pay.pay_line.accepted` with `line_type = wind_down` only, when the engagement's `wind_down_billing = billed_at_cost` (R-094, R-104); `ListBillableCost` (L-22 reconciliation check), `GetRateCard`, `CalculateWindDown` (`projection`, R-103) | Aggregated billable cost; never per practitioner; pay never reads invoice status (one C5 test, `pay.c5.pay_independent_of_invoice`, owned by 17, R-120) | — | Lab collection fees are 13's (`02` row 24) |
| 20 Open Ledger | out (reporting views) | `pay.rv_pay_lines`, `pay.rv_pay_runs`, `pay.rv_pay_cycles`, `pay.rv_late_incidents`, `pay.rv_holds`, `pay.rv_pay_disputes` | See below | Contract tests in CI (20's `dry_run`) | — |
| 22 Communications | out (events), sync query | `pay.*` events; facts via `GetStatement`, `GetLateCompensationLog`, `GetPaySetup` | S-27 set, security notice, held-aside notice | Send failures handled in 22; rights-locked templates (C5) | Resend limits in 22 |

**Reporting views for 20** (versioned, pseudonymous, replayable, `00` §9 and 20 §2.3 contract; each has a contract test). They are row-grain and keep 17's names and columns; `34` §6.3 is the canonical catalogue and 20 adopts `pay_run_id`, `in_transit_at` and `paid_at` (`35` R-008):

| View | Grain | Columns | Feeds |
|---|---|---|---|
| `pay.rv_pay_lines` | one row per line revision | `pay_line_id`, `practitioner_id`, `line_type`, `source_type`, `revision`, `superseded_at`, `paid_seconds`, `logged_seconds`, `cap_seconds`, `estimate_max_seconds`, `amount_minor`, `currency`, `reporting_amount_minor` (USD at the run's locked FX), `accepted_at`, `included_at`, `paid_at`, `held_at`, `released_at`, `cycle_id`, `pay_run_id`, `placement_id`, `project_id`, `lab_org_id`, `field_id`, `level`, `billable_class`, `recorded_at` | LG-PAY-MED, LG-PAY-RANGE, LG-QUAL-PAID, LG-EST-ACT, LG-PAY-SHARE (internal, D-32), LG-LATE-COMP |
| `pay.rv_pay_runs` | one row per run item (20 adopts these column names, `35` R-008) | `pay_run_id`, `cycle_id`, `kind`, `scheduled_pay_on`, `item_status`, `in_transit_at`, `paid_at`, `was_late`, `business_days_late`, `net_amount_minor`, `currency`, `reporting_amount_minor` | LG-ONTIME, `reconciles_with_owner_total` |
| `pay.rv_pay_cycles` | one row per cycle | `cycle_id`, `period_start_at`, `cutoff_at`, `scheduled_pay_on`, `status`, control totals per currency | DQ `period_closed` |
| `pay.rv_late_incidents` | one row per incident | `incident_id`, `cause`, `compensable`, `business_days_late`, `affected_amount_minor`, `credit_minor`, `credited_at` | LG-LATE-COMP |
| `pay.rv_holds`, `pay.rv_pay_disputes` | one row per hold / query | basis type, opened/activated/resolved instants, resolution or outcome, SLA met | Proposed C5 metrics (hold age, query decision SLA) |

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| E-29 | Pay overview | MVP | Primary | `GetPayOverview`, `ListStatements`, `GetPaySetup` (action strip) | — (links to E-32, E-33) |
| E-30 | Pay statements (per cycle) | MVP | Primary | `GetStatement`, `ListStatements` | `OpenPayDispute` (query panel); download via signed URL |
| E-32 | Pay disputes | MVP | Primary | `ListPayDisputes`, `GetPayDispute` | `OpenPayDispute`, `AddDisputeInformation`, `WithdrawPayDispute`, `RequestDisputeSecondReview` |
| E-33 | Payout methods and tax | MVP | Primary | `GetPaySetup`, `ListRailsForCountry` | `SetupPayoutMethod`, `SetPrimaryPayoutMethod`, `RemovePayoutMethod`, `SubmitTaxForm` |
| E-34 | Late-payment compensation log | v1 | Primary | `GetLateCompensationLog` | `OpenPayDispute` (classification query) |
| A-16 | Pay runs | MVP | Primary | `ListPayRuns`, `GetReconciliationStatus` | `CreateAdHocPayRun`, `RecordFunding`, `ClassifyLateIncident`, `ResolveReconciliationException`, `CloseAccountingPeriod`, export |
| A-17 | Pay run detail | MVP | Primary | `GetPayRun` | `PreparePayRun` (refresh), `ResolveRunException`, `MarkPayRunReady`, `ApprovePayRun`, `RetryPayout` |
| A-18 | Practitioner pay ledger | MVP | Primary | `GetPractitionerPayLedger`, `GetJournal`, `GetPayOwed` | `CreateAdjustment`, `SupersedePayLine`, `CreateHold`, `ReverseJournalEntry`, `RevealPayoutDetail` |
| A-19 | Disputes and holds | MVP | Primary | `ListDisputesAndHolds`, `GetPayDispute` | `AcknowledgePayDispute`, `RequestDisputeInformation`, `DecidePayDispute`, `CreateHold`, `ApproveHold`, `RejectHold`, `ReleaseHold`, `ForfeitHeldLines`, `CreateAdjustment` |
| A-20 | Rate tables and pay method | v1 (MVP for the first published version, created by migration and approved by DR) | Primary | `GetRateTables` | `DraftRateMethodVersion`, `SubmitRateMethodForApproval`, `PublishRateMethodVersion`, `SetPayRail` |
| M-10 | Pay sheet and method | MVP | Contributes (data; page owned by 23) | `GetPublicPaySheet`, `ListRailsForCountry` | — |
| M-13 | Eligibility / "Can I work from…?" | MVP | Contributes (rails, fees, speed per country) | `ListRailsForCountry` | — |
| M-05 | Engagement listing (public) | MVP | Contributes (rate card reference, Pay sheet version) | `GetPublicPaySheet` | — |
| E-15 | Home (dashboard) | MVP | Contributes (pay tile via 14) | `GetPayTile` | — |
| E-17 | Engagement offer | MVP | Contributes (rate card and wind-down worked example via 14) | `GetRateCard`, `CalculateWindDown` (example mode) | — |
| E-20 | Engagement onboarding wizard | MVP | Contributes ("Pay setup" step) | `GetPayeeReadiness`, `GetPaySetup` | `SetupPayoutMethod`, `SubmitTaxForm` (E-33 flow embedded) |
| E-23 | Engagement overview | MVP | Contributes (rate and Pay sheet version via 14/13) | `GetRateCard` | — |
| E-27 | Review detail and evidence | MVP | Contributes (pay status rail via 16) | `GetBriefPayStatus` | — |
| E-31 | Work log | MVP | Contributes (paid seconds, cap, statement links; primary 15) | `GetWorkLogPayAnnotations` | `OpenPayDispute` ("Query this line" after cutoff) |
| E-40 | Engagement ending notice | MVP | Contributes (wind-down amount and pay date; primary 14) | `CalculateWindDown` (via 14), `GetPayOverview` | — |
| E-41 | Account review notice | MVP | Contributes (held-aside card; primary 18) | `GetPayOverview`, `ListDisputesAndHolds` (via 18) | — |
| E-43 | Review outcome | MVP | Contributes (released pay and its date; primary 18) | `GetPayOverview` | — |
| E-44 | Referrals | v1 | Contributes (bonus line status) | `GetPayOverview` | — |
| E-50 | Settings: security | MVP | Contributes (payout-method change security event, via 10/22) | — | — |
| E-51 | Delete account | MVP | Contributes (closure guard, owed amount; primary 10) | `GetPayOwed` | — |
| E-55 | Notifications centre | MVP | Contributes (pay group items, via 22) | — | — |
| W-01 | Brief workspace shell | MVP | Contributes (rate, estimate range, cap shown before start) | `GetBriefRateQuote` (via 15) | — |
| W-06 | Submission confirmation | MVP | Contributes ("All N min are paid", pending pay) | `GetPayOverview`, `GetWorkLogPayAnnotations` (via 15) | — |
| L-03 | Statement of work and approval | MVP | Contributes (wind-down projection; primary 13) | `CalculateWindDown` (projection) | — |
| L-22 | Billing and invoices | MVP | Contributes (aggregated cost; primary 13) | `ListBillableCost` (via 13) | — |
| A-01 | Ops home | MVP | Contributes (next run, late items, holds at risk, open queries, reconciliation exceptions) | `ListPayRuns`, `ListDisputesAndHolds`, `GetReconciliationStatus` (counts) | — |
| A-08 | Staffing and offers | MVP | Contributes (rate cards for offers; primary 14) | `GetRateTables`, `GetRateCard` | — |
| A-10 | Engagement wind-down planner | MVP | Contributes (wind-down calculator, owed pay; primary 14) | `CalculateWindDown`, `GetPayOwed` | — |
| A-22 | Case detail | MVP | Contributes (pay effect of a proposed restriction; primary 25) | `GetPractitionerPayLedger` (masked) | `CreateHold` (proposal) |
| S-12 | Status page | v1 | Contributes (pay-run status and incidents, via 26) | — (events `pay.pay_run.*`) | — |
| S-27 | Email set: pay | MVP | Contributes (facts; primary 22) | `GetStatement`, `GetLateCompensationLog`, `GetPaySetup` | — |
| S-28 | Email set: Standing | MVP | Contributes (held-aside and release facts) | `GetPayOverview` | — |
| E-57 | Annual tax documents (`/pay/tax-documents`; provisional ID, D-85, `35` R-158) | v1 | Primary | `ListAnnualTaxDocuments` | — |

## 10. Invariants and edge cases

### 10.1 Invariants

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| PAY-I1 | Pay lines, line events, adjustments, wind-down calculations, statements (and their lines and documents), journal entries and postings, hold and dispute links, attempt events and provider report lines are never updated or deleted by any role; corrections are new rows (`corrects_line_id`, `reverses_entry_id`, `corrects_statement_id`) | DB grants + `<table>__append_only` triggers + no update/delete policies | `pay.append_only_all_roles` |
| PAY-I2 | Every journal entry has ≥ 2 postings, every posting amount is > 0, and Σ debits = Σ credits per (entry, currency); each posting's currency equals its account's | `pay.post_journal_entry` + deferred constraint trigger `journal_postings__balanced` + nightly `ledger_integrity` | `pay.journal.entry_balanced_per_currency`, `pay.journal.bypass_function_fails_at_commit` |
| PAY-I3 | `gl_account_balances` equals the fold of postings; accounts with `allow_negative = false` (all practitioner liabilities, provider balance, in-transit) never go below zero | Posting function (row locks in account order) + weekly shadow rebuild | `pay.journal.balance_projection_matches_postings`, `pay.journal.practitioner_liability_never_negative` |
| PAY-I4 | Per practitioner and currency, balances of 2010/2020/2030/2040 equal the sums of lines in `submitted` / `accepted+released+carried_forward` / `held` / `included` | Posting rules + nightly `subledger_vs_lines` | `pay.journal.subledger_equals_line_states` |
| PAY-I5 | A line's status equals the fold of its events; transitions follow §3.1 only; `seq` is gapless; at most one active hold per line; a line is in at most one live run item | Transition trigger + partial unique indexes + `pay.rebuild_projections` | `pay.line.status_is_fold_of_events`, `pay.line.one_active_hold`, `pay.run.line_included_once` |
| PAY-I6 | Corrections are by reversal: a superseded line's position is reversed by a `reversal` entry and its replacement is a new line with `revision + 1`; an entry is reversed at most once and a reversal is never reversed | `uq_journal_entries__reverses`, `ck_pay_lines` revision check, `SupersedePayLine` | `pay.journal.reversal_mirrors_entry`, `pay.journal.reversed_at_most_once`, `pay.line.supersession_keeps_both_rows` |
| PAY-I7 | No journal entry has `effective_at` in a `closed` accounting period | Posting function | `pay.journal.no_posting_into_closed_period` |
| PAY-I8 | (C1) Every closed work session for a paid subject has exactly one line set; `paid_seconds = min(credited_seconds, cap_seconds)`; hourly amounts equal `(rate × paid_seconds + 1800) / 3600`; qualification, training and calibration lines are accepted whatever the result | Unique `uq_pay_lines__source`, `ck_pay_lines__hourly_amount`, `work_log_vs_lines` re-accrual | `pay.c1.every_closed_session_accrues_lines`, `pay.c1.overrun_paid_to_cap`, `pay.c1.qualification_paid_regardless_of_result`, `pay.c1.reconcile_reaccrues_missing` |
| PAY-I9 | (C3, X1) No line whose rate source is a placement is priced below that placement's locked rate; publishing a method version never lowers an existing placement | `AccrueWorkTime` guard + `PublishRateMethodVersion` simulation | `pay.c3.line_rate_never_below_locked_rate`, `pay.c3.method_publish_cannot_lower_placements` |
| PAY-I10 | (C5, X3) No `adjustment_debit`, debit inclusion or forfeiture exists without a fraud-finding ID and a DR with a second approver; no supersession lowers an amount except under guard S | `ck_pay_lines__debit_needs_fraud`, `adjustments` check, domain guards, 5900 posting restricted to fraud DRs | `pay.c5.no_negative_without_fraud_finding`, `pay.line.supersede_decrease_requires_guard_s` |
| PAY-I11 | (C5, X4) Every hold has a non-null basis and two different people; no hold stays `active` for longer than one `pay.enforce_hold_limits` interval after its basis closes without a fraud finding | Not-null columns + `ApproveHold` guard + event handlers + job | `pay.c5.hold_requires_basis_and_two_people`, `pay.c5.no_hold_outlives_basis` |
| PAY-I12 | A run can be approved only with no `open` blocking exception. Blocking run exceptions: `work_log_mismatch`, `rate_below_lock`, `time_edit_over_threshold`, `amount_over_median_multiple`, `hold_sla_at_risk`, `funding_shortfall`, `reconciliation_blocking`, `fx_missing`. Warnings (the item is excluded and its lines wait): `method_not_ready`, `tax_profile_missing`, `below_minimum`. Blocking reconciliation exceptions (raise `reconciliation_blocking` on runs using the affected provider account or practitioner): `duplicate_payout_suspected`, `balance_mismatch`, `ledger_unbalanced`, `projection_drift`, `subledger_mismatch`, `statement_hash_mismatch` | `ApprovePayRun` guard + `MarkPayRunReady` guard | `pay.run.blocking_exception_prevents_approval` |
| PAY-I13 | (C5) Approval requires `approved_by ≠ ready_by`, both human, neither conflict-excluded, and `inputs_sha256` unchanged since ready | Domain guard + DR second approver + check constraint | `pay.run.two_person_approval`, `pay.run.inputs_changed_requires_re_review` |
| PAY-I14 | (C5) Every included item has its published statement in the same transaction as approval; no payout attempt exists for an item without one | Approval transaction; `SendPayRun` and `ExecutePayoutAttempt` refuse an item whose lines have no `statement_lines` row | `pay.c5.statement_before_money` |
| PAY-I15 | At most one payout attempt per item can move money (`status not in ('failed','cancelled')`); every attempt carries a unique idempotency key sent to the provider; a new attempt is created only after the previous one is confirmed `failed` | Partial unique index + `uq_payout_attempts__idem` + `RetryPayout` guard | `pay.payout.one_live_attempt_per_item`, `pay.payout.crash_after_call_does_not_duplicate`, `pay.payout.unknown_resolved_before_retry` |
| PAY-I16 | Money is never written off: a failed or returned payout returns its lines to a payable status (`carried_forward`) and revives the liability | Posting rules + `ApplyPayoutResult` | `pay.payout.failure_carries_forward`, `pay.payout.return_revives_liability` |
| PAY-I17 | (C5, D-28) Every item that reaches `in_transit` after the end of its published date has a late incident, and every compensable incident ends `credited`; `not_compensable` needs a DR | `DetectLatePay` + `IssueLateCompensation` + classification guard | `pay.c5.late_credit_auto_issued`, `pay.c5.not_compensable_requires_dr` |
| PAY-I18 | (C5, X7) A payee is never `closed`, and `GetPayOwed` never reports zero, while any 2010/2020/2030/2040 balance, open query or active hold exists | `SettlePayeeBalance` guard; `GetPayOwed` derived from balances | `pay.c5.closure_blocked_while_owed` |
| PAY-I19 | (C5) Pay runs never read invoice or receivable state; the `pay` module imports nothing from 13's invoicing surface | Module-boundary lint + test | `pay.c5.pay_independent_of_invoice` (the single test for this C5 control, owned by 17; 13's L19 cites it, `35` R-120) |
| PAY-I20 | (C2) The accrued wind-down amount is ≥ the amount stated in the issued notice (the notice is a floor; a higher recomputation adds a top-up line, R-102); a reduction or withdrawal needs `practitioner_agreement_dr_id` (R-060); `CalculateWindDown` is deterministic for its inputs | `AccrueWindDown` floor rule + property test | `pay.c2.wind_down_accrued_for_short_notice`, `pay.c2.never_below_promised_amount` |
| PAY-I21 | (C6) Each statement's `document_sha256` re-derives from its lines; every statement document's `content_sha256` equals it | Insert trigger + nightly rederivation | `pay.c6.statement_rederivation_matches` |
| PAY-I22 | A payout is sent only to a `ready` method whose `eligible_from_at ≤ now()` at the moment of `SendPayRun` and `ExecutePayoutAttempt` | Guards in both commands | `pay.payout_method.change_hold_respected` |
| PAY-I23 | (C15) No column stores bank account numbers, IBANs, card numbers or TINs; payout destinations are provider tokens; W-8BEN contents live only in the signed PDF | Schema lint on column names and PII tags | `pay.c15.no_bank_or_tin_columns` |
| PAY-I24 | (C17) Only a `published` method version quotes or prices; at most one `published` version per method | Partial unique index + quote guard | `pay.c17.draft_method_never_quotes` |
| PAY-I25 | Every provider report line is ingested once (`external_id` unique per account) and every `in_transit`/`paid` attempt is matched to a provider line within `pay.recon_match_window_hours`, or an exception exists | Unique index + `provider_transactions` reconciliation | `pay.recon.every_sent_attempt_matched_or_excepted` |
| PAY-I27 | (C5) No forfeiture before the appeal decision: `ForfeitHeldLines` requires the fraud-finding DR, `standing.appeal.decided` with outcome `upheld` or `partly_upheld` covering the lines, and two-person approval (`35` R-097) | `PAY.FORFEIT_APPEAL_PENDING` guard | `pay.c5.forfeit_requires_appeal_decision` |
| PAY-I28 | (C5) No hold stays unnotified: a hold with no open account review after `C5.hold_max_unnotified_hours` is released with a DR; a breached `SLA-HOLD-REVIEW` auto-releases unless renewed once with a DR (`35` R-095, R-106) | `pay.enforce_hold_limits` | `pay.c5.hold_auto_released_when_unnotified_or_breached` |
| PAY-I29 | (C5) With `pay.payouts_enabled` off, no payout attempt moves money and every late item is still compensated (`35` R-119) | `SendPayRun` and `ExecutePayoutAttempt` guards | `pay.c5.kill_switch_never_cancels_late_credit` |
| PAY-I30 | Append-only pay tables, including `pay.journal_entries` (the v1 hash chain anchored with 18's decision chain in one daily root), also carry a statement-level `BEFORE TRUNCATE` trigger; CI fails a migration that sets `session_replication_role` (`35` R-115) | Triggers + migration lint | `pay.journal.truncate_forbidden` |
| PAY-I26 | Every consequential pay command (hold, release by staff, forfeiture, adjustment, supersession by staff, run approval, dispute decision, late classification, method publication, rail change, journal reversal, period close) writes a DR in its transaction | `defineCommand({ consequential: true })` + test per command | `pay.consequential_commands_write_dr` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| Worker evicted after the provider accepted a transfer but before we stored the result | Attempt stays `submitting`; `ResolveUnknownPayout` finds the transfer by idempotency key or metadata and records it; no second transfer | §4.5, ADR-0003 |
| Stripe idempotency key older than 24 h when the lookup runs | Lookup lists transfers by `transfer_group` (run ID) and matches `metadata.payout_attempt_id`; only a confirmed absence marks the attempt `failed` | §4.5 |
| Webhook arrives before the synchronous response is recorded, or twice | `ApplyPayoutResult` applies the path in order in one transaction; duplicates are dropped by `provider_event_ref` | §4.5 |
| Two provider transfers exist for one item despite the design | `duplicate_payout_suspected` (blocking): stop remaining sends on that provider account, request reversal from the provider, book the return when it lands; never deduct from the practitioner without a fraud finding | §4.12 |
| Provider balance short on pay day | Approval blocked by `funding_shortfall`; if detected only at send, attempts are retryable after `RecordFunding`; any item sent after its date is late and compensated (our cause) | A-16, D-28 |
| Rail outage in one country | Only that rail's items retry; others proceed; late items credited | A-16 edge |
| Practitioner changed payout method within 48 h of pay day | Item pays to the backup method if `ready` and past its own hold; otherwise excluded `method_change_hold` and paid in the next run or an ad-hoc run once eligible. Late classification of this case is open (§11 Q-PAY-05) | D-29, E-33 |
| No payout method or tax form yet | Lines accrue and wait; item excluded (`no_ready_method` / `tax_profile_missing`); E-29 strip and S-27.4 reminder before the pay date; not a late incident when the practitioner has been told in time (§11 Q-PAY-05) | E-33, D-29 |
| Net below the minimum payout | Item excluded `below_minimum`, lines carried; paid regardless after `pay.minimum_payout_max_carry_cycles` cycles and always for `closure_pending` payees | D-29 |
| Debit offset larger than the item's credits | Item net would be ≤ 0 → excluded; the debit waits for future credits; never collected from the practitioner by other means | §4.3 |
| Line accrued after cutoff for work done before it | Lands in the open (next) cycle; `work_date_on` keeps the true day; statement shows it in the next cycle | §3.2 |
| Practitioner's time correction inside the edit window, line not yet paid | `SupersedePayLine` (increase or the practitioner's own decrease) with reversal entries | 15 §4.9, E-31 |
| Time correction after cutoff, or for a line already `included` or `paid` | 15 closes the edit window at cutoff and routes the practitioner to E-32; increases become an `adjustment_credit`; decreases are recorded as "correction not applied" (no clawback) | 15 §5.4, C5 |
| Submission not accepted under the `on_acceptance` policy and no fraud finding | Line stays `submitted` at most `pay.submitted_time_max_pending_days`, then is accepted (C1 time is paid); the build default is `on_submission`, under which `not_accepted` changes no money (`35` R-101, R-039) | D-26, `03` Q-6 |
| Challenge overturns a review after the line was accepted | No pay effect (accepted pay is kept, X3); records "effect on pay: none" | 16, X3 |
| Wind-down recomputation differs from the notice | The notice is a floor: a higher recomputation adds a top-up line and an alert to delivery lead and finance; a lower one changes nothing (`35` R-102) | §4.10, C2 |
| Notice withdrawn with the practitioner's agreement | Unpaid wind-down line superseded to zero only when the event carries `practitioner_agreement_dr_id`; without it the notice stands; a paid one is never reversed (`35` R-060) | 14 `WithdrawEndingNotice` |
| Fraud finding reversed after forfeiture | `RestoreForfeitedLines`: credit line for the forfeited amount with a DR citing the reversal, and a late incident (`released_hold`) (`35` R-046) | `ops.case.fraud_finding_reversed` |
| Account review decided in the practitioner's favour while a run is being approved | Release events land; lines join the next run or an ad-hoc `hold_release` run inside `SLA-RELEASE`; the run being approved is unaffected (its inputs hash excludes held lines) | §4.8 |
| Hold SLA breached with no human action | Escalation and A-01 breach; `C5.hold_breach_action = auto_release_unless_renewed`: released unless a `finance_approver` renews once with a DR citing new evidence; breach recorded and counted (`35` R-106); never silent | X4 |
| Protective lock applied to a practitioner (25) | `FreezeRecentPayoutMethods`: methods changed within `pay.method_change_hold_hours` stop receiving payouts; older methods keep paying; `ResumePayoutMethods` on release; any late item is compensated (`35` R-043) | A-22, C5 |
| Founder pauses payouts with the kill switch | `pay.payouts_enabled` off: runs wait with `PAY.PAYOUTS_PAUSED`; late-pay compensation still applies; H2 does not ping on pay day (`35` R-119) | `33` RB-01 |
| Pay run fails and the database is unavailable | No out-of-band payouts: the run is late and late-pay compensation applies automatically once it goes out (C5, D-28, `35` R-118) | `33` RB-01 |
| Account deletion requested with pay owed | 10 keeps the closure `blocked`; payee `closure_pending`; minimum payout off; final ad-hoc run if needed; `pay.balance.settled` unblocks | E-51, X7 |
| Payout returned after the account was deleted | Liability revives on the pseudonymous payee; finance contacts the retained legal contact channel; unclaimed-funds handling per Legal (§11 Q-PAY-18) | D-08 |
| Practitioner moves country mid-cycle | Lines keep their contract currency and entity until the next `profile.work_authorisation.declared` is processed; a new rail requires a new payout method; the old one is disabled only if its rail no longer serves the new country | 11, E-33 |
| Rail retired by us with pay pending | 30-day notice; method `disabled` on `retire_on`; lines wait for the new method; not late if the notice was given (§11 Q-PAY-05) | E-33, ADR-0004 |
| Pay date falls on a holiday of the contracting entity's calendar | Schedule generation moves it to the previous business day; the date is published at least 6 cycles ahead | D-25 |
| Late-arriving acceptance for a line already carried forward | `accepted` applies only from `submitted`/`held`; carried lines are already accepted; duplicate event is a no-op | §3.1 |
| Two runs on the same day (scheduled + ad hoc) | A line can be included once (PAY-I5); ad-hoc runs select only lines not in a live item | §4.3 |
| Preparer and approver are the same person (tiny team) | Approval refused; an external contracted `finance_approver` account (fractional bookkeeper, `iam.staff_members.is_external = true`) is required before live payouts; A-27 keeps C5 `not_claimable` until two eligible humans exist (`35` R-087) | D-73, `03` Q-8 |
| Provider reports a different amount or fee than expected | `amount_mismatch` or `unbooked_fee` exception; fee entries posted from the report, never guessed | §4.12 |
| Statement re-derivation mismatch | P1 alert; publication of further statements paused until explained; the published statement is never edited; a `correction` statement is issued if content was wrong | C6, §4.12 |
| Lab never pays its invoice | Practitioner pay is unaffected (C5; D-31 to confirm before UI copy says so) | L-22, D-31 |
| Practitioner restricted to the limited-access shell | E-29–E-34 stay reachable; pay continues for all unheld lines | 18 STD-9, D-04 |
| Staff member is also a practitioner | Cannot open their own A-18 ledger, approve their own lines or decide their own query (self-exclusion) | `00` §5.1 |

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-PAY-01 | Pay for submitted briefs that are not accepted, and the meaning of "Pending" | D-26, E-29, E-30, W-06, C1, C5 | `pay.submitted_time_payable_policy = on_submission` (pay all submitted time except proven fraud); keep the two Pending sub-states for display; the model also supports `on_acceptance` **Resolved by `35` R-101:** build default `on_submission` (all submitted time paid except where a fraud finding forfeits it after appeal, R-097); `on_acceptance` stays a parameter value; D-26 confirms and launch copy is gated until it does. | Yes |
| Q-PAY-02 | Pay schedule: cadence, cutoff day and time, reference time zone, pay-day offset, "Paid this year" basis | D-25, M-10, E-29, A-16 | Bi-weekly (ADR-0004 fee argument), cutoff Friday 17:00 UTC, pay on the following Wednesday, reference zone UTC, calendar year Default adopted per `35` R-166 (D-25). | Yes |
| Q-PAY-03 | Late-pay credit formula values (bps per business day, minimum, cap), whether rail delays count, and released holds | D-28, E-34, M-10, C5 | Rail delays count if the published date is missed; applies to released holds; values set by Finance and published on M-10 before C5 goes live Default adopted per `35` R-166 (D-28). | Yes |
| Q-PAY-04 | What happens when `SLA-HOLD-REVIEW` is breached (`C5.hold_breach_action`) | C5, X4, A-19, 18 Q-4 | Auto-release at breach unless a `finance_approver` renews the hold with a DR citing new evidence (at most once); breach recorded and counted either way **Resolved by `35` R-106:** `C5.hold_breach_action = auto_release_unless_renewed`, signed in A-27 (§4.8, §7). | Yes |
| Q-PAY-05 | Missed pay date caused by practitioner-side state (method change hold, missing tax form, invalid details, rail retirement after notice): compensable or not? | D-28, D-29, E-33, E-34 | Not compensable only for returns caused by wrong details entered by the practitioner and for a missing method or tax form after at least one reminder before cutoff; the 48 h change hold is our security rule, so it is compensable unless a backup method was available Default adopted per `35` R-166 (D-28, D-29). | Yes |
| Q-PAY-06 | Tax forms: W-8BEN validity, treaty claims, withholding, any 1042-S duty; annual pay summary for non-US payees | D-29, E-33, ADR-0004 §5, `02` row 23 | Treaty claims routed to Finance review; no withholding at MVP pending Legal; Trolley Tax trigger at > 200 treaty claims/year Default adopted per `35` R-166 (D-29); the W-8BEN is server-rendered and `age`-encrypted per `35` R-078. | Yes (before the first non-US payout) |
| Q-PAY-07 | Wind-down for per-unit placements needs an hourly equivalent of the locked rate | D-27, C2, E-40, A-10 | Hourly equivalent = locked unit rate × 3600 ÷ midpoint of the card's estimate range, stated on the Pay sheet and in the notice **Resolved by `35` R-105:** as proposed, stored with the rule version on `pay.wind_down_calculations`; D-27 confirms. | No (MVP engagements are hourly by default) |
| Q-PAY-08 | Wind-down billed to the lab at cost or absorbed | D-33, L-03, A-10 | Engagement-level setting carried as `billable_class`; product shows whichever is true **Resolved by `35` R-104:** `labs.engagements.wind_down_billing` in (`absorbed`, `billed_at_cost`), default `absorbed` until D-33 is decided; R-094's billing path exists either way. | Yes (before the first SOW) |
| Q-PAY-09 | Is "pay independent of client payment timing" financially safe, and how large must the float be | D-31, L-22, M-07 | Keep the control (PAY-I19); float sized to two cycles of forecast pay; copy gated until Finance confirms Default adopted per `35` R-166 (D-31); one control test `pay.c5.pay_independent_of_invoice` (R-120). | Yes (copy) |
| Q-PAY-10 | Contracting entity and Stripe account country | D-02, ADR-0015, ADR-0004 | Blocks live payouts and Global Payouts access; test mode proceeds Default adopted per `35` R-166 (D-02). | Yes |
| Q-PAY-11 | Pay-setting method: parity or location table, level steps as amounts or percentages, Protected premium | D-30, A-20, M-10, C17, C18, C14 | Parity; level steps as absolute amounts per card; premium as bps on the method Default adopted per `35` R-166 (D-30); rate cards carry `pay_location_group = global` under parity (R-004). | Yes |
| Q-PAY-12 | Referee review pay basis and caps | D-34, W-05, E-45 | Hourly through the Work log (`review_time`) with the C1 cap; per-review cards remain possible **Resolved by `35` R-117:** hourly through `review` work sessions (R-038) with the C1 overrun cap per brief type; per-review cards remain a rate-method option; D-34 confirms. | Yes |
| Q-PAY-13 | Standby and outage time | D-35, W-07, S-09 | Outage credit arrives inside 15's credited seconds; paid standby uses `standby_time` lines when an engagement discloses it Outage credit **resolved by `35` R-046:** `work.work_session.credited` → `AccrueOutageCredit` (`outage_credit` line); standby stays with D-35. | No |
| Q-PAY-14 | Separation of duties with one founder: who is the second person for runs, holds and forfeiture | D-73, `03` Q-8, Ops §0.5 | An external approver account (fractional bookkeeper with `finance_approver`, scoped, MFA) before the first live run; until then C5 copy stays pre-live **Resolved by `35` R-087:** external contracted staff accounts (`is_external = true`) including one `finance_approver`; `ops.signoff_min_distinct_people = 2`; A-27 keeps C5 `not_claimable` until two eligible humans exist; D-73 owns which commitments go live. | Yes |
| Q-PAY-15 | Provider API details to verify in the integration spike: Connect manual payouts and availability of transferred funds; Global Payouts object and status names; Wise funding under strong customer authentication; report endpoints | ADR-0004, §4.5 | Spike before Phase "first pay run"; adapter contract tests against test mode Default adopted per `35` R-166; spike items join the week-1 checklist in ADR-0001 (R-157). | Yes |
| Q-PAY-16 | Hash-chain the journal (`prev_sha256`) and anchor it with the DR chain | `00` §8.2, ADR-0013 | v1, after the DR chain is live **Resolved by `35` R-115(a):** `00` §8.2 names `pay.journal_entries` as the v1 chain; the v1 anchor is one daily root over both chains (`anchor_root_sha256` on `standing.decision_chain_days`, `hash_version` 2); every append-only pay table also gets a `BEFORE TRUNCATE` trigger (PAY-I30). | No |
| Q-PAY-17 | Accounting system integration | `02`, A-16 export | Monthly CSV export to R2 at MVP; accounting connector when an accountant asks (paid trigger to record in `02`) | No |
| Q-PAY-18 | Payout returned after account deletion: unclaimed funds | D-08, E-51 | Keep liability on the pseudonymous payee; Legal defines the escheat route per jurisdiction | No |
| Q-PAY-19 | Page ID and route for "Annual tax documents" | D-66 | Number it E-57 (`/pay/tax-documents`) **Resolved by `35` R-158:** provisional **E-57** Annual tax documents (`/pay/tax-documents`, v1); D-85 records it for D-66. | No (v1) |
| Q-PAY-20 | Cross-module alignment with `03_domain_model.md` and sibling docs | `03` §3.8, §6.5; ADR-0004; 13, 14, 15, 16, 18, 20, 22 | (a) Add `superseded` to the `pay_line_events` list and `revision` to the idempotent accrual key (`03` §6.5); (b) add run status `settled` and the item/attempt statuses; (c) ADR-0004 names the rail table `pay.rails`; this module uses `pay.pay_rails` (table names must be unique across schemas, `00` §6) — amend the ADR text; (d) add the events, commands and queries marked *(new)* / *(add to 03)*, including 14's `GetRateCard`, `GetReferenceFxRate` and wind-down example mode, 13's projection mode, 16's `GetBriefPayStatus`, 22's `pay.tax_document.ready`, 20's reporting views; (e) 18 must expose `standing.is_assigned_to_subject` for case-scoped pay reads; (f) 19 must expose a current-level query (`record.GetCurrentLevel`, assumed) **Resolved by `35`:** (a) R-024; (b) R-024; (c) R-002 (ADR-0004 reworded to `pay.pay_rails`); (d) R-031, R-070, R-103, R-066; (e) R-086: `app.is_assigned_to_case(subject_type, subject_id)` replaces `standing.is_assigned_to_subject`; (f) R-028: `record.GetLevel(practitioner_id, field_id)`, levels per field (§8). | No (documentation) |
| Q-PAY-21 | Reference FX source | §7.1 of `00`, `02` | ECB daily reference rates (free) for display and estimates only; provider actual rate on the attempt; add a row to `02` **Resolved by `35` R-153:** as proposed; the row is added to `02` §1 (§8). | No |
| Q-PAY-22 | Pay-share disclosure from billable cost | D-32, L-03, E-23 | `rv_pay_lines` plus 13's invoice lines give 20 the inputs; disclosure format decided by D-32 | No |
| Q-PAY-23 | Optional qualifications not tied to an engagement | D-36, E-11 | Paid via the `qualification` card in every case (C1) | No |
