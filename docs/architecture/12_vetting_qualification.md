# 12 · Vetting & Qualification

*Module 12 · Code VET · Schema `vetting` · Owner: Vetting operations (Ops), with Research for score bands · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 10 Identity & Access (CF: actor, `iam.contact_point.verified`, `iam.account_deletion.completed`) · 11 Practitioner Profile (C/S: `profile.GetReusableSteps`, `profile.EvaluateCredentialRequirements`, `profile.*` events) · 13 Lab Accounts & Engagements (C/S: `labs.GetEngagementTerms`, Standard versions, `labs.engagement.*`) · 14 Panels, Matching & Staffing (C/S: sync `staffing.GetPanelCapacity`, `staffing.panel.intake_changed`) · 15 Work Execution (C/S: qualification briefs, `work.brief.*`) · 16 Quality (C/S: grading reviews, `quality.GetReviewDetail`, `quality.challenge.decided`) · 17 Pay (C/S: qualification rate cards, query `pay.GetRateCard`) · 18 Standing (OHS kernel `RecordDecision`, `AttachEvidence`; `standing.ComputeConflictExclusions`; `standing.appeal.decided`) · 26 Platform (SK: SLA clocks, outbox, files, config) · Anthropic API (ACL, AI-assist summaries) · Cal.com and LiveKit (ACL, v1 screening) |
| Depended on by (downstream) | 14 (admission and waitlist from `vetting.application.decided`), 15 (active qualification attempt guard), 17 (qualification time is priced from 15's sessions; 12 supplies the rate card ref), 18 (review route for declines), 19 (passed qualifications as Record entries), 20 (reporting views), 22 (S-25 email set), 23 (M-13 content), 11 (eligibility snapshot) |
| Commitments enforced | C8 a field-qualified human makes every accept or decline, with a reason and score band · C7 no admission beyond published capacity, no forecast means waitlist only · C1 every required step over the unpaid threshold is paid and labelled · C10 qualification results can be challenged and are decided by a second Referee · C15 screening recordings deleted on schedule, qualification answers never training data · C4 declines carry a review route · C19 the agreement is readable before applying (link only) |
| Blueprint pages | Primary: E-01, E-05, E-11, E-13, E-14, A-02, A-03, M-13, S-11 · Contributes: E-12, S-25, M-05, E-16, W-05, A-01, E-28 |
| Decisions referenced | D-01, D-02, D-09, D-13, D-15, D-36, D-39, D-40, D-47, D-50, D-61, D-64, D-69, D-72, D-76 |

## 1. Purpose

Module 12 turns an applicant into an admitted, waitlisted or declined member of a field panel (or applicant to a specific engagement) through three things: a **checklist** of reusable steps that states time and pay per step (C1), **paid qualifications** graded by field-qualified Referees and issued as a score band with reasons per criterion (C8, C10), and a **human admission decision** by a field-qualified reviewer, recorded as a Decision Record and capped by published panel capacity (C7). It also owns **jurisdiction eligibility**: which countries and regions we can engage practitioners from, and why not elsewhere (M-13, S-11).

It does not own the verifications themselves (11), the work items and Work log behind a qualification brief (15), the Referee review of each qualification brief (16), pay for qualification time (17), panel memberships and waitlist order (14), or appeals against a decline (18).

### 1.1 Responsibilities
- Capture pre-account application intent (E-01) and start applications against an engagement or a panel.
- Build and refresh each application's checklist snapshot from engagement or panel requirements and the practitioner's reusable steps; label every step with requirement, estimate range and paid/unpaid.
- Start the `SLA-APP-DECIDE` clock when the application is complete; pause it only for requests to the applicant, each pause a DR.
- Define qualifications as versioned documents (format, Standard version, briefs, estimate, rate card, criteria, score-band scheme, threshold, attempts, cool-off), and link them to engagements ("used by N engagements").
- Run qualification attempts: open, submit, collect Referee grades from 16, propose a band, and have a human issue the result (`SLA-QUAL-RESULT`); re-issue results after challenges (16) or appeals (18).
- Screening conversations (v1): live person, AI-assisted (D-76) or written, with recording deletion dates.
- The applicant queue and case (A-02, A-03): demand banner, conflict checks, labelled AI-assist summaries, decision drafts with the practitioner preview, second reviewer where required (D-47), bulk capacity waitlisting confirmed by a human.
- Jurisdiction eligibility per country and region, versioned, with public reasons.

### 1.2 Out of scope
- Identity, credential, work-authorisation and background checks and their results: **11** (`11_practitioner_profile.md`). Phone verification: **10**.
- Qualification items, briefs, drafts, submissions, Work log: **15** (`15_work_execution.md`). E-12 runs in the W-01 shell.
- Referee review of each qualification brief, challenges and second Referees: **16** (`16_quality.md`).
- Pricing qualification time, rate cards, overrun caps: **17** (`17_pay_payouts.md`).
- Panels, intake settings, capacity, panel memberships, waitlist ordering, country waitlist subscriptions (M-19): **14** (`14_panels_matching.md`).
- Appeals against application decisions, Decision Records, reason-code taxonomy, conflict exclusions: **18** (`18_standing_appeals.md`).
- Email rendering and delivery of S-25: **22**. Practice Record entries for passed qualifications: **19**.

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C8 Human-decided screening | `DecideApplication` and `IssueQualificationResult` reject actor kinds other than `staff` (or a field-qualified Referee practitioner for results); DB check requires `decided_by` and a DR on every `vetting_decisions` and `qualification_results` row; AI-assist output has no write path to either table | `vet_c8_decision_requires_human_actor`, `vet_c8_ai_summary_cannot_decide` | `LG-APP-DECIDE` (proposed) |
| C8 Reason or score band | Every decision row requires `reason_code` and reasoning text; a decision on an application with a qualification result copies the band and cannot change it; declines and waitlists require "what would change this" | `vet_c8_decline_has_reason_band_and_change` | — |
| C8 Field qualification | The decider's grant field scope (or Referee qualification) must cover the application's field (A §0.5) | `vet_c8_decider_field_qualified` | — |
| C7 Work-First Intake | `DecideApplication(admit)` calls `staffing.GetPanelCapacity` in the transaction; zero places or no forecast fails with `VETTING.PANEL_AT_CAPACITY` and the reviewer chooses `waitlist` (X9) | `vet_c7_admit_blocked_at_capacity`, `vet_c7_no_forecast_waitlist_only` | `LG-WAIT` |
| C1 Whole-Time Pay labels | Checklist builder fails closed: a required step whose `estimate_max_seconds` exceeds `C1.unpaid_step_max_seconds` and `is_paid = false` cannot be snapshotted (D-01); qualification versions cannot publish without a rate card ref | `vet_c1_required_steps_over_threshold_paid` | `LG-QUAL-PAID`, `LG-EST-ACT` |
| C10 Second qualified reviewer | Every result has `challenge_deadline_on`; a revised result can only be written from `quality.challenge.decided` or `standing.appeal.decided` and carries that DR | `vet_c10_result_revision_only_from_challenge_or_appeal` | `LG-REF-REV` |
| C4 Review route on declines | A decline cannot be issued without `review_route = appeal` and its deadline in the practitioner snapshot (Q-4: band disputes go to 16, declines to 18) | `vet_c4_decline_has_review_route` | `LG-APPEALS` |
| C15 Screening data | Recording files carry `recording_delete_on`; the retention job deletes them and writes receipts; no lab-facing query selects screening data; D-09: qualification answers are not exported to gold sets | `vet_c15_recording_deleted_on_schedule`, `vet_c15_screening_not_lab_visible` | — |

## 2. Entities

### 2.1 Entity-relationship diagrams

Applications and decisions:

```mermaid
erDiagram
  APPLICATION_INTENTS ||--o| APPLICATIONS : "converted to"
  APPLICATIONS ||--|{ APPLICATION_STEPS : "requires"
  APPLICATIONS ||--|{ APPLICATION_EVENTS : "timeline"
  APPLICATIONS ||--o{ VETTING_DECISION_DRAFTS : "drafted in"
  VETTING_DECISION_DRAFTS ||--o| VETTING_DECISIONS : "issued as"
  APPLICATIONS ||--o{ VETTING_DECISIONS : "decided by"
  VETTING_DECISIONS ||--o| VETTING_DECISIONS : "supersedes"
  APPLICATIONS ||--o{ AI_ASSIST_SUMMARIES : "summarised by"
  APPLICATIONS ||--o{ CASE_NOTES : "noted in"
  APPLICATIONS {
    uuid id PK
    text ref UK "AP-XXXXXX"
    uuid practitioner_id "profile practitioners"
    text target_type "engagement or panel"
    uuid engagement_id "labs engagements"
    uuid panel_id "staffing panels"
    uuid field_id "profile fields"
    text status "see state machine"
    uuid sla_clock_id "SLA-APP-DECIDE"
    uuid current_decision_id FK
  }
  APPLICATION_STEPS {
    uuid id PK
    uuid application_id FK
    text kind
    text requirement "required or optional"
    text status
    bool is_paid
    int estimate_min_seconds
    int estimate_max_seconds
    timestamptz reused_done_at
  }
  VETTING_DECISIONS {
    uuid id PK
    uuid application_id FK
    text outcome "admit waitlist decline need_info"
    text reason_code
    text band_code
    uuid qualification_result_id FK
    uuid decided_by
    uuid second_approver_id
    uuid decision_record_id "standing DR"
  }
  VETTING_DECISION_DRAFTS {
    uuid id PK
    uuid application_id FK
    text origin "reviewer capacity_rule eligibility_rule"
    text outcome
    text status
  }
  AI_ASSIST_SUMMARIES {
    uuid id PK
    uuid application_id FK
    text status
    text model
    jsonb claims "each claim footnoted"
  }
```

Qualifications:

```mermaid
erDiagram
  QUALIFICATIONS ||--|{ QUALIFICATION_VERSIONS : "versioned as"
  SCORE_BAND_SCHEMES ||--o{ QUALIFICATION_VERSIONS : "bands"
  QUALIFICATIONS ||--o{ QUALIFICATION_ENGAGEMENTS : "used by"
  QUALIFICATION_VERSIONS ||--o{ QUALIFICATION_ATTEMPTS : "taken as"
  QUALIFICATION_ATTEMPTS ||--o{ QUALIFICATION_BRIEF_GRADES : "graded per brief"
  QUALIFICATION_ATTEMPTS ||--o{ QUALIFICATION_RESULTS : "yields"
  QUALIFICATION_RESULTS ||--|{ QUALIFICATION_RESULT_CRITERIA : "explains"
  QUALIFICATION_RESULTS ||--o| QUALIFICATION_RESULTS : "supersedes"
  QUALIFICATION_ATTEMPTS ||--o| SCREENING_CONVERSATIONS : "conducted as"
  QUALIFICATIONS {
    uuid id PK
    text slug UK
    uuid field_id
    text status "active or retired"
  }
  QUALIFICATION_VERSIONS {
    uuid id PK
    uuid qualification_id FK
    int version_no
    text format "written or conversation"
    uuid standard_version_id "labs standard versions"
    uuid rate_card_id "pay rate cards"
    int estimate_min_seconds
    int estimate_max_seconds
    text threshold_band_code
    text status
  }
  QUALIFICATION_ATTEMPTS {
    uuid id PK
    uuid practitioner_id
    uuid qualification_version_id FK
    uuid application_id
    int attempt_no
    text status
    uuid sla_clock_id "SLA-QUAL-RESULT"
  }
  QUALIFICATION_RESULTS {
    uuid id PK
    uuid attempt_id FK
    text outcome "qualified or not_qualified"
    text band_code
    text proposed_band_code
    text cause
    uuid decision_record_id
  }
  QUALIFICATION_RESULT_CRITERIA {
    uuid id PK
    uuid result_id FK
    text criterion_key
    text band_code
    char reason_sha256
  }
  SCORE_BAND_SCHEMES {
    uuid id PK
    text code
    int version_no
    jsonb bands
  }
```

Eligibility and screening:

```mermaid
erDiagram
  JURISDICTION_ELIGIBILITY ||--o| JURISDICTION_ELIGIBILITY : "superseded by"
  SCREENING_CONVERSATIONS ||--o{ APPLICATION_EVENTS : "reported in"
  JURISDICTION_ELIGIBILITY {
    uuid id PK
    char country_code
    text region_code "nullable, sub-national"
    int version_no
    text eligibility "eligible not_yet not_possible"
    text reason_category
    date expected_on
    text status "current or superseded"
  }
  SCREENING_CONVERSATIONS {
    uuid id PK
    uuid attempt_id FK
    text format "live_person ai_assisted written"
    timestamptz scheduled_at
    text status
    uuid transcript_file_id
    uuid recording_file_id
    date recording_delete_on
  }
```

### 2.2 Tables

Typed ID prefixes registered by this module (add to `00_conventions.md` §3.2): `apn` application and `qal` qualification are registered; new: `api` application intent, `aps` application step, `qav` qualification version, `qat` qualification attempt, `qgr` brief grade, `qrs` qualification result, `vdd` vetting decision draft, `vdc` vetting decision, `ais` AI-assist summary, `scn` screening conversation, `jel` jurisdiction eligibility, `sbs` score-band scheme. Human reference prefix `AP` (application, `AP-7K2QMA`) is added to the `00` §3.3 list.

Mutable tables carry the standard audit columns; append-only tables carry `recorded_at`, `recorded_by`. Free text in append-only rows is stored by hash in `vetting.vetting_texts` (erasable companion, `00` §8.4).

#### vetting.application_intents

E-01 form values before the account exists (D-13 "after confirmation" path). Class: **ephemeral** (hard-deleted after `vetting.intent_ttl_days`, 7). Scope: system only. Retention: 7 days or until converted.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `api` |
| email_sha256 | char(64) | no | | Lower-cased email hash; matched by 11 on `iam.user.created` |
| target_type | text | no | check in (`engagement`,`panel`) | |
| engagement_id | uuid | yes | | Required when target is engagement |
| panel_id | uuid | yes | | Required when target is panel (E-01 Q3: `engagementId = panel:<field>`) |
| display_name | text | no | `<= 120` | `pii:direct` |
| linkedin_url | text | yes | `^https://(www\.)?linkedin\.com/in/` | `pii:indirect` |
| declares_no_linkedin | bool | no | default false | |
| registry_url | text | yes | `^https://` | `pii:indirect` |
| agreement_version_id | uuid | no | | `content.legal_document_versions` shown beside the button (C19) |
| eligibility_ack | bool | no | default false | "I live and work in an eligible country" checkbox |
| converted_application_id | uuid | yes | | |
| expires_at | timestamptz | no | | |

Indexes: `ix_application_intents__email_sha256`, `ix_application_intents__expires_at`.

#### vetting.applications

Practitioner × target. Class: mutable aggregate (§3.1). Scope: practitioner-private; staff `applications:read` (field-scoped). Retention: D-08 "applicant evidence": decided applications kept for `vetting.application_retention_days` after decision, then reasoning texts erased; counts kept.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `apn` |
| ref | text | no | UK, `^AP-[0-9A-HJKMNP-TV-Z]{6}$` | Random |
| practitioner_id | uuid | no | | `profile.practitioners.id` |
| target_type | text | no | check in (`engagement`,`panel`) | |
| engagement_id | uuid | yes | `target_type = engagement` ⇒ not null | `labs.engagements.id` |
| panel_id | uuid | no | | Always set: the engagement's field panel, or the panel applied to |
| field_id | uuid | no | | Panel field; drives reviewer field scope |
| status | text | no | check in (`in_progress`,`under_review`,`information_requested`,`decided`,`withdrawn`) | §3.1 |
| blocked_reason | text | yes | check in (`jurisdiction`,`credential_unverifiable`,`ts_hold`) | Shown in A-02 filters; never auto-declines |
| checklist_version | int | no | default 1 | Incremented by `RefreshApplicationChecklist` when requirements change |
| completed_at | timestamptz | yes | | All required steps done |
| sla_clock_id | uuid | yes | | `platform.sla_clocks`, `SLA-APP-DECIDE` |
| decision_due_on | date | yes | | Mirror of the clock due date for display ("Yours by 21 Oct") |
| is_overdue | bool | no | default false | Set from `platform.sla_clock.breached` |
| assigned_to | uuid | yes | | Staff reviewer (non-consequential) |
| current_decision_id | uuid | yes | FK vetting_decisions | Latest decision |
| withdrawn_at | timestamptz | yes | | |
| source | text | no | check in (`listing`,`panel_page`,`referral`,`lab_outreach`,`direct`) | E-01 entry points |

Constraints: partial UK `uq_applications__active_target` on (`practitioner_id`, `panel_id`, coalesce(`engagement_id`, zero uuid)) where `status not in ('withdrawn','decided')`. Indexes: `ix_applications__status__field_id__decision_due_on` (A-02 default sort), `ix_applications__practitioner_id`.

#### vetting.application_steps

Checklist snapshot rows. Class: mutable (status machine §3.2). Scope: as applications.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `aps` |
| application_id | uuid | no | FK applications | |
| kind | text | no | check in (`profile`,`credentials`,`availability`,`identity`,`work_authorisation`,`phone`,`background_check`,`qualification`,`screening_conversation`,`decision`) | `decision` is always last and never an applicant action |
| position | int | no | | Display order within group |
| group_key | text | no | check in (`profile`,`verification`,`qualification`,`decision`) | E-05 rail groups |
| requirement | text | no | check in (`required`,`optional`,`client_required`) | |
| status | text | no | check in (`locked`,`not_started`,`in_progress`,`waiting_on_us`,`needs_attention`,`done`,`not_required`) | |
| lock_reason | text | yes | | "Unlocks after your profile" |
| is_paid | bool | no | | C1 label |
| pay_rate_minor | bigint | yes | | Display snapshot from 17 rate card (`Paid · $90/hr`) |
| pay_rate_currency | char(3) | yes | | |
| pay_rate_unit | text | yes | check in (`hour`) | |
| estimate_min_seconds | int | no | check `> 0` | Range always (P5) |
| estimate_max_seconds | int | no | check `>= estimate_min_seconds` | |
| subject_type | text | yes | check in (`credential_requirement`,`qualification`,`qualification_attempt`,`background_check`) | |
| subject_id | uuid | yes | | |
| reused_done_at | timestamptz | yes | | "Done for a previous application on 12 Sep" |
| reused_from_application_id | uuid | yes | | |
| done_at | timestamptz | yes | | |
| waiting_detail_key | text | yes | | Copy key, e.g. `checking_with_registry` |
| c1_threshold_seconds | int | no | | Snapshot of `C1.unpaid_step_max_seconds` (D-01) when the row was built |

Constraints: `uq_application_steps__application_id__kind__subject_id`; `ck_application_steps__c1_paid` check (`requirement = 'optional' or is_paid or estimate_max_seconds <= c1_threshold_seconds`), so an unpaid required step over the threshold cannot exist (C1).

#### vetting.application_events

The E-05 timeline ("Applied 9 Oct · Profile complete 9 Oct · Identity verified 10 Oct…"), including every email we sent (S-24 rule). Class: **append-only ledger**. Scope: owner + staff.

Columns: `id`, `application_id` FK, `kind text` (`applied`, `step_done`, `step_needs_attention`, `completed`, `information_requested`, `information_provided`, `decision_issued`, `decision_revised`, `withdrawn`, `message_sent`, `decision_date_moved`, `retargeted`), `step_kind`, `occurred_at`, `message_id` (22 `MSG-…` ref), `facts jsonb` (zod `ApplicationEventFactsV1`, IDs and dates only), `recorded_at`, `recorded_by`. Trigger `application_events__append_only`.

#### vetting.qualifications and vetting.qualification_versions

`qualifications` is the stable identity; `qualification_versions` is a **versioned document** (mutable while `draft`, immutable from `published`; trigger `qualification_versions__immutable_after_publish`). Scope: public read of `active` qualifications and `published` versions.

`qualifications`: `id` (`qal`), `slug` UK, `name <= 120`, `field_id`, `status check in ('active','retired')`, `retired_at`, `current_version_id`.

`qualification_versions`:

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `qav` |
| qualification_id | uuid | no | FK qualifications | |
| version_no | int | no | UK (`qualification_id`, `version_no`) | |
| status | text | no | check in (`draft`,`published`,`superseded`) | |
| format | text | no | check in (`written`,`conversation`) | |
| description | text | no | `<= 300` | "Grade five model answers to clinical vignettes against a standard" |
| standard_version_id | uuid | yes | | `labs.standard_versions.id`; required for `written` |
| item_set_ref | uuid | yes | | `work.item_imports.id` holding the qualification items (platform-owned unless client-provided, Q-3) |
| lab_org_id | uuid | yes | | Set only when the item set is client-provided (Q-3, D-09) |
| brief_count | int | no | check `> 0` | "Brief 2 of 5" |
| brief_type_ids | uuid[] | no | | `work.brief_types` |
| rate_card_id | uuid | no | | `pay.rate_cards.id` (qualification line type); required (C1) |
| estimate_min_seconds, estimate_max_seconds | int | no | min > 0, max ≥ min | |
| band_scheme_id | uuid | no | FK score_band_schemes | Published scheme only |
| threshold_band_code | text | no | must exist in scheme | |
| criteria | jsonb | no | | zod `QualificationCriteriaV1`: `[{key, label, clause_ids[], weight_bps}]`, 2–6 criteria |
| criteria_schema_version | int | no | | |
| aggregation_method | text | no | check in (`median_per_criterion_min_overall`,`weighted_mean_band`) | How proposed bands are computed (§4.3) |
| max_attempts | int | no | check 1..5 | |
| cooloff_days | int | no | check `>= 0` | Retake from date |
| valid_for_days | int | yes | | Recency required by a client; null = no expiry (D-36) |
| resume_window_days | int | no | default from `vetting.qualification_resume_days` | "Resume any time in the next 7 days" |
| ai_tools_policy | text | no | check in (`not_allowed`,`allowed_disclosed`) | Shown on the intro screen with the authenticity attestation (C16) |
| proctoring | text | no | check in (`none`,`client_required_disclosed`) default `none` | D-72 |
| published_at, published_by, approved_by | | | `approved_by <> published_by` | Two people (qa_lead approves) |

#### vetting.qualification_engagements

Which engagements accept which qualification (E-11 "Used by 6 open engagements"). Class: mutable link. Scope: tenant-linked (`lab_org_id`); public aggregate counts only.

Columns: `id`, `qualification_id` FK, `lab_org_id uuid not null`, `engagement_id uuid not null`, `accepted_band_code` (minimum band the engagement accepts, defaults to threshold), `linked_at`, `unlinked_at`. UK (`qualification_id`, `engagement_id`) where `unlinked_at is null`. Composite reference (`lab_org_id`, `engagement_id`) to 13 is checked by command (no cross-schema FK).

#### vetting.qualification_attempts

Practitioner × qualification version. Class: mutable aggregate (§3.3). Scope: owner; staff `applications:read`; grading Referees through queries only.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `qat` |
| practitioner_id | uuid | no | | |
| qualification_version_id | uuid | no | FK qualification_versions | Pinned at start (Rule Lock for qualifications) |
| application_id | uuid | yes | FK applications | Null for optional qualifications (D-36) |
| attempt_no | int | no | UK (`practitioner_id`, `qualification_id`, `attempt_no`) | Expired and withdrawn attempts do not count toward `max_attempts` (`counts_toward_limit`) |
| counts_toward_limit | bool | no | default true | False when expired, withdrawn, or voided by a problem on our side |
| status | text | no | check in (`in_progress`,`submitted`,`graded`,`result_issued`,`expired`,`withdrawn`) | |
| started_at | timestamptz | no | | |
| resume_by | timestamptz | no | | `started_at + resume_window_days` |
| submitted_at | timestamptz | yes | | |
| authenticity_attested_at | timestamptz | yes | | Required to submit |
| sla_clock_id | uuid | yes | | `SLA-QUAL-RESULT` |
| result_due_on | date | yes | | Displayed on E-14 pending |
| graded_brief_count | int | no | default 0 | |
| excluded_brief_count | int | no | default 0 | Briefs voided after a problem report (E-12) |
| proposed_band_code | text | yes | | Computed at `graded` |
| grader_id | uuid | yes | | The Referee or staff who will issue (first grading Referee by default) |

Indexes: `ix_qualification_attempts__practitioner_id__status`, `ix_qualification_attempts__status__resume_by` (expiry job).

#### vetting.qualification_brief_grades

Per-brief criterion grades ingested from 16's Referee reviews. Class: **append-only ledger** (a regrade after a challenge is a new row with `supersedes_id`). Scope: owner (through E-14 query), staff.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `qgr` |
| attempt_id | uuid | no | FK qualification_attempts | |
| brief_id | uuid | no | | `work.briefs.id` |
| submission_id | uuid | yes | | `work.submissions.id`; null when excluded |
| review_id | uuid | yes | | `quality.reviews.id` |
| status | text | no | check in (`graded`,`excluded`) | `excluded` when 15 voided the brief |
| criterion_bands | jsonb | yes | | zod `CriterionBandsV1`: `{criterion_key: band_code}` copied from `quality.GetReviewDetail` |
| referee_id | uuid | yes | | Practitioner ID of the grading Referee |
| supersedes_id | uuid | yes | FK self | |
| recorded_at, recorded_by | | | | |

UK (`attempt_id`, `brief_id`) where `supersedes_id is null` is not enforced; current = latest per brief (view `vetting.v_current_brief_grades`).

#### vetting.qualification_results

The issued result. Class: **append-only ledger**. Scope: owner; staff; 19 via event. Retention: account lifetime (Record fact) for qualified; D-08 for not-qualified evidence.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `qrs` |
| attempt_id | uuid | no | FK qualification_attempts | |
| practitioner_id | uuid | no | | |
| qualification_version_id | uuid | no | | |
| outcome | text | no | check in (`qualified`,`not_qualified`) | Never "pass/fail" in UI |
| band_code | text | no | | |
| proposed_band_code | text | no | | Mechanical aggregation; differs only with a written reason |
| threshold_band_code | text | no | | Snapshot |
| band_scheme_version | int | no | | |
| band_override_reason_sha256 | char(64) | yes | | Required when `band_code <> proposed_band_code` |
| summary_sha256 | char(64) | no | | Overall reason text (erasable) |
| is_partially_graded | bool | no | | Excluded briefs present |
| decided_by_kind | text | no | check in (`referee`,`staff`) | Never `system` (C8) |
| decided_by | uuid | no | | Practitioner ID (Referee) or staff user ID |
| decided_by_role_label | text | no | | "Panel Lead, Internal Medicine, Referee level" (D-40) |
| decision_record_id | uuid | no | | DR family `QUAL-RESULT` |
| cause | text | no | check in (`initial`,`challenge_outcome`,`appeal_outcome`) | |
| supersedes_result_id | uuid | yes | FK self | Required unless `initial` |
| challenge_deadline_on | date | no | | `issued + C10.challenge_window_days` |
| retake_available_on | date | yes | | `not_qualified` and attempts left |
| valid_until | date | yes | | From `valid_for_days` |
| issued_at | timestamptz | no | | |

Check: `ck_qualification_results__no_system` (`decided_by_kind in ('referee','staff')`); `ck_qualification_results__revision_has_cause` (`cause <> 'initial'` ⇒ `supersedes_result_id is not null`). Trigger `qualification_results__append_only`. View `vetting.v_current_results` (latest per attempt).

#### vetting.qualification_result_criteria

One row per criterion (E-14 Evidence cards). Class: **append-only**. Columns: `id`, `result_id` FK, `criterion_key`, `band_code`, `reason_sha256 char(64)` (text in `vetting_texts`), `evidence_submission_id uuid` (`work.submissions`), `evidence_anchor jsonb` (zod `AnchorV1`, span or step, as in 16), `clause_id uuid` (`labs.standard_clauses.id`), `recorded_at`, `recorded_by`. UK (`result_id`, `criterion_key`).

#### vetting.score_band_schemes

Versioned band scheme (D-61). Class: **versioned document**. Scope: public read.

Columns: `id` (`sbs`), `code text` (e.g. `four_band_standard`), `version_no int`, `status check in ('draft','published','superseded')`, `bands jsonb` (zod `BandSchemeV1`: ordered `[{code, label, rank, practitioner_label}]`, e.g. Below standard · Approaching · Meets · Exceeds; or A–E), `min_n_to_show int` (D-61 "whether a band shows when n is small"), `published_at`, `published_by`. UK (`code`, `version_no`).

#### vetting.screening_conversations (v1)

E-13. Class: mutable aggregate (§3.6). Scope: owner (schedule, status, deletion date); staff `screening:read` (transcript); recording only via `screening:reveal_pii` (A-03 "recording behind a reveal"). Never lab-visible (C15, L-09). Feature flag `vetting.screening_conversations`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `scn` |
| attempt_id | uuid | no | FK qualification_attempts, UK | Conversation format qualification |
| format | text | no | check in (`live_person`,`ai_assisted`,`written`) | Applicant's choice; written always available; `ai_assisted` behind D-76 flag |
| status | text | no | check in (`booked`,`ready`,`in_progress`,`interrupted`,`completed`,`cancelled`,`flagged`) | |
| scheduled_at | timestamptz | yes | | Live person only |
| booking_ref | text | yes | | Cal.com booking (`02` row 26) |
| room_ref | text | yes | | LiveKit room (`02` row 30) |
| interviewer_staff_id | uuid | yes | | Live person |
| question_set_version | int | no | | |
| current_question_no | int | no | default 0 | Resume from the same question |
| accommodation_requested | bool | no | default false | |
| flagged_reason | text | yes | check in (`inappropriate_question`,`interviewer_error`,`accessibility`) | Human review |
| transcript_file_id | uuid | yes | | Bucket `screening`, path `p/<practitioner_id>/vetting/screening_conversations/<id>/transcript.json`; `pii:sensitive` |
| recording_file_id | uuid | yes | | Same prefix; `pii:sensitive` |
| recording_delete_on | date | yes | | `completed + C15.screening_recording_retention_days`; shown to applicant and staff |
| recording_deleted_at | timestamptz | yes | | Deletion receipt |

#### vetting.vetting_decision_drafts

Decision in preparation: the A-03 decision panel, the preview sheet, the second-reviewer step, and rule proposals. Class: mutable aggregate (§3.4). Scope: staff only.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `vdd` |
| application_id | uuid | no | FK applications | |
| origin | text | no | check in (`reviewer`,`capacity_rule`,`eligibility_rule`) | Rules only propose (AP4) |
| rule_version | text | yes | | For rule origins |
| outcome | text | no | check in (`admit`,`waitlist`,`decline`,`need_info`) | |
| reason_code | text | yes | | From 18 `reason_codes`, family per outcome |
| reasoning | text | yes | `<= 5000`; ≥ 2 sentences for decline (domain) | `pii:indirect` |
| what_would_change | text | yes | `<= 1000` | Mandatory for decline and waitlist |
| band_code | text | yes | | Copied from the current qualification result; not editable |
| qualification_result_id | uuid | yes | | |
| requested_items | jsonb | yes | | `need_info`: zod `InformationRequestV1` (one named item each) |
| status | text | no | check in (`drafting`,`awaiting_second_review`,`issued`,`discarded`,`superseded`) | |
| requires_second_review | bool | no | | From `vetting.second_reviewer_decline_fields` (D-47) or a T&S flag |
| prepared_by | uuid | yes | | Null for rule origins until a human adopts it |
| second_reviewer_id | uuid | yes | check `<> prepared_by` | |
| preview_snapshot_sha256 | char(64) | yes | | Rendered E-14/E-05 and S-25 text and template versions at preview time |
| capacity_snapshot | jsonb | yes | | `GetPanelCapacity` result at preview |
| issued_decision_id | uuid | yes | | |

#### vetting.vetting_decisions

Issued decisions. Class: **append-only ledger**. Scope: owner reads through `vetting.v_my_decisions` (role, level and field of the decider only, D-40); staff `applications:read`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `vdc` |
| application_id | uuid | no | FK applications | |
| practitioner_id | uuid | no | | |
| field_id | uuid | no | | |
| outcome | text | no | check in (`admit`,`waitlist`,`decline`,`need_info`) | |
| reason_code | text | no | | Families `APP-ADMIT`, `APP-WAITLIST`, `APP-DECLINE`, `APP-INFO` |
| reasoning_sha256 | char(64) | no | | Text in `vetting_texts` |
| what_would_change_sha256 | char(64) | yes | | Required for `decline`, `waitlist` |
| band_code | text | yes | | Required when a qualification result exists |
| qualification_result_id | uuid | yes | | |
| capacity_snapshot | jsonb | yes | | Required for `admit` and capacity waitlists |
| decided_by | uuid | no | | Staff user ID (human, C8) |
| decided_by_role_label | text | no | | D-40 |
| second_approver_id | uuid | yes | check `<> decided_by` | |
| decision_record_id | uuid | no | | |
| draft_id | uuid | no | | |
| review_route | text | yes | check in (`appeal`,`challenge`,`none`) | `appeal` required for `decline` (C4) |
| review_deadline_on | date | yes | | |
| reapply_available_on | date | yes | | `vetting.reapply_cooloff_days` (S-25 open question) |
| cause | text | no | check in (`initial`,`appeal_outcome`,`information_provided`) | |
| supersedes_decision_id | uuid | yes | FK self | |
| issued_at | timestamptz | no | | |

Checks: `ck_vetting_decisions__decline_route` (`outcome = 'decline'` ⇒ `review_route = 'appeal'` and `what_would_change_sha256 is not null`); `ck_vetting_decisions__waitlist_change` (`outcome = 'waitlist'` ⇒ `what_would_change_sha256 is not null`). Trigger `vetting_decisions__append_only`. Index `ix_vetting_decisions__application_id__issued_at`.

#### vetting.ai_assist_summaries

Labelled AI summaries for reviewers (A-03). Class: mutable aggregate (`queued`, `generating`, `ready`, `failed`, `superseded`). Scope: staff `ai_assist:read` (field-scoped); never practitioner-facing except through data export (E-49); never lab-facing. Retention: deleted with the application's evidence under D-08.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `ais` |
| application_id | uuid | no | FK applications | |
| status | text | no | check in (`queued`,`generating`,`ready`,`failed`,`superseded`) | |
| model | text | yes | | e.g. `claude-opus-5-5` (`02` row 29) |
| prompt_version | text | yes | | |
| input_digest_sha256 | char(64) | yes | | Hash of the evidence bundle; a change supersedes the summary |
| claims | jsonb | yes | | zod `AssistClaimsV1`: `[{text, evidence_refs[]}]`; claims without refs are dropped before storage; `pii:indirect` |
| outcome_hint | text | yes | check in (`admit`,`waitlist`,`decline`,`need_info`) | Hidden until a decision is issued; used only to measure reviewer–assist disagreement (A-03 edge case, D-47) |
| reviewer_opened_at | timestamptz | yes | | A-03 metric |
| generated_at | timestamptz | yes | | |

#### vetting.case_notes

Internal notes thread on A-03. Class: mutable (edits keep history in `platform.audit_log`). Scope: staff only. Columns: `id`, `application_id` FK, `author_id`, `body text <= 2000` (`pii:indirect`), `created_at`, `deleted_at`.

#### vetting.jurisdiction_eligibility

Country and region eligibility (M-13, S-11, E-08). Class: **append-only versions** (status-only supersede allowed by trigger). Scope: public read of `current` rows; staff `eligibility:configure` write.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `jel` |
| country_code | char(2) | no | | `platform.countries` |
| region_code | text | yes | ISO 3166-2 | Sub-national rows (sanctioned regions, D-15; state rules v1) |
| version_no | int | no | UK (`country_code`, coalesce(`region_code`,''), `version_no`) | |
| eligibility | text | no | check in (`eligible`,`not_yet`,`not_possible`) | |
| reason_category | text | yes | check in (`no_entity`,`no_payout_rail`,`classification_review`,`sanctions`) | Required unless eligible |
| expected_on | date | yes | | "Expected: Q2 2027" or null ("No date yet") |
| contracting_entity_ref | text | yes | | D-02 (owned by 17 `contracting_entities`) |
| public_note_key | text | yes | | i18n key for the plain reason |
| waitlist_allowed | bool | no | | false for `sanctions` |
| status | text | no | check in (`current`,`superseded`) | One current per (country, region) |
| set_by | uuid | no | | `legal_approver` |
| effective_at | timestamptz | no | | |

#### vetting.vetting_texts

Erasable companion for free text referenced by hash from append-only rows (reasoning, what would change, criterion reasons, result summaries, band override reasons). Class: mutable (delete by `app_retention` only). Columns: `sha256 char(64)` PK, `body text <= 5000` (`pii:indirect`), `created_at`, `erased_at`. Scope: same visibility as the referencing row (policy joins on hash through a security-barrier view).

**Reporting views (PL for module 20).** `vetting.rv_application_decisions` (field, outcome, country group, business days to decision, within SLA, paused days), `vetting.rv_qualification_time` (estimate vs paid seconds per qualification version, feeding `LG-EST-ACT` with 15/17 data), `vetting.rv_qualification_outcomes` (band distribution by field and country group for fairness checks, suppressed at n < 30 publicly), `vetting.rv_eligibility_requests` (S-11 demand count by country, D-64). None exposes practitioner IDs.

## 3. State machines

### 3.1 Application

```mermaid
stateDiagram-v2
  [*] --> in_progress : StartApplication
  in_progress --> under_review : MarkApplicationComplete [all required steps done or blocked]
  in_progress --> withdrawn : WithdrawApplication
  under_review --> information_requested : RequestMoreInformation / PauseClock DR
  information_requested --> under_review : ProvideRequestedInformation / ResumeClock
  under_review --> decided : DecideApplication / StopClock DR
  information_requested --> withdrawn : WithdrawApplication
  under_review --> withdrawn : WithdrawApplication
  under_review --> in_progress : RefreshApplicationChecklist [new required step]
  decided --> decided : ApplyAppealOutcome or capacity reopening
  decided --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects (writes, events, DR, SLA clock, notifications) |
|---|---|---|---|---|
| — | `in_progress` | `StartApplication` (practitioner, or system from an intent on `profile.practitioner.created`) | Target open (engagement `open` or panel intake not `closed`); no active application for the same target | Build checklist (§4.2); `application_events(applied)`; emit `vetting.application.started` (22 sends S-25.1 with the expected decision date) |
| `in_progress` | `under_review` | `MarkApplicationComplete` (system, from `RefreshApplicationChecklist`) | Every `required` and `client_required` step is `done`, or a step is blocked with `blocked_reason` (jurisdiction, credential unverifiable) so a person must decide | `completed_at`; `StartClock('SLA-APP-DECIDE')` the first time, or `ResumeClock` if the checklist was reopened; `decision_due_on`; emit `vetting.application.completed`; optional `GenerateAiAssistSummary` |
| `under_review` | `information_requested` | `RequestMoreInformation` (staff) | One named item per request; reason code `APP-INFO/*` | `vetting_decisions(need_info)`; **DR** `APP/request_info`; `PauseClock(reason = waiting_for_applicant)`; emit `vetting.application.information_requested` (S-25.2 variant) |
| `information_requested` | `under_review` | `ProvideRequestedInformation` (practitioner) or the matching step event (e.g. `profile.credential.verified`) | Requested item satisfied | `ResumeClock`; `application_events(information_provided)` |
| `under_review` | `decided` | `DecideApplication` / `ApproveVettingDecision` / `ConfirmCapacityWaitlist` | §3.4 guards; C7 capacity check for `admit` | `vetting_decisions` row; **DR** (`APP/admit`, `APP/waitlist`, `APP/decline`); `StopClock`; emit `vetting.application.decided` (outcome in payload) |
| `under_review` | `in_progress` | `RefreshApplicationChecklist` (system) | A requirement was added to the target before decision (e.g. client-required background check) | `checklist_version + 1`; clock **paused** with reason `requirements_changed` (DR) rather than stopped, so elapsed time still counts; notify |
| `in_progress`, `under_review`, `information_requested` | `withdrawn` | `WithdrawApplication` (practitioner; system on `profile.practitioner.closed`) | — | `StopClock(reason = withdrawn)`; open attempts linked to the application stay open (paid, optional); emit `vetting.application.withdrawn` |
| `decided` | `decided` | `ApplyAppealOutcome` (system on `standing.appeal.decided`), `ReviseDecisionAfterResult` (system on a revised qualification result, human confirms) | New decision supersedes | New `vetting_decisions` row (`cause = appeal_outcome`); emit `vetting.application.decided` (version 1, `supersedes_decision_id` set) |

### 3.2 Application step

```mermaid
stateDiagram-v2
  [*] --> locked : checklist built [depends on earlier step]
  [*] --> not_started : checklist built
  [*] --> done : checklist built [reusable result exists]
  locked --> not_started : prerequisite done
  not_started --> in_progress : practitioner starts
  in_progress --> waiting_on_us : submitted, check pending
  waiting_on_us --> done : verification or result positive
  waiting_on_us --> needs_attention : practitioner action needed
  needs_attention --> waiting_on_us : practitioner resolves
  in_progress --> done : step finished
  done --> needs_attention : result expired or withdrawn
  not_started --> not_required : requirement removed
  locked --> not_required : requirement removed
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `locked`/`not_started`/`done` | `RefreshApplicationChecklist` | `profile.GetReusableSteps` says reusable and fresh enough for the target | `reused_done_at` set for reused steps; `done` rows show "Done for a previous application on …" |
| `not_started` | `in_progress` | `profile.cv.uploaded`, `profile.identity_verification.started`, `vetting.qualification_attempt.started`, … | — | — |
| `in_progress` | `waiting_on_us` | `profile.credential.added`, `vetting.qualification_attempt.submitted`, `profile.identity_verification.manual_review_requested` | — | `waiting_detail_key` ("Checking with the registry · usually 1 business day") |
| `waiting_on_us` | `done` | `profile.credential.verified`, `profile.identity_verification.passed`, `vetting.qualification_result.issued` (qualified) | Meets the target requirement | `done_at`; `application_events(step_done)`; may trigger `MarkApplicationComplete` |
| `waiting_on_us` | `needs_attention` | `profile.credential.needs_attention`, `profile.identity_verification.failed` | — | S-25.2 via `vetting.application_step.needs_attention` |
| `waiting_on_us` | `done` (blocked) | `profile.credential.unverifiable`, `vetting.qualification_result.issued` (not qualified) | — | Step `done` with `blocked_reason` on the application; the application still completes and a person decides |
| `done` | `needs_attention` | `profile.credential.expired`, `profile.credential.withdrawn` (before decision) | Application not decided | Application returns to `in_progress` if it was `under_review` (clock paused, DR) |
| any | `not_required` | requirement removed from the target | — | — |

### 3.3 Qualification attempt

```mermaid
stateDiagram-v2
  [*] --> in_progress : StartQualificationAttempt
  in_progress --> submitted : SubmitQualificationAttempt / StartClock
  in_progress --> expired : ExpireQualificationAttempt [resume_by passed]
  in_progress --> withdrawn : WithdrawQualificationAttempt
  submitted --> graded : RecordQualificationGrade [all included briefs graded]
  graded --> result_issued : IssueQualificationResult / StopClock DR
  result_issued --> result_issued : ReviseQualificationResult from challenge or appeal
  expired --> [*]
  withdrawn --> [*]
  result_issued --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `in_progress` | `StartQualificationAttempt` (practitioner) | Version `published`; attempts counted < `max_attempts`; cool-off passed; no open attempt for the same qualification; practitioner has no restriction on `new_briefs` (`standing.GetStandingStatus`) | Insert attempt (pinned version); emit `vetting.qualification_attempt.started`; the E-12 route then calls `work.ReserveNextBrief` for the first brief, which checks `vetting.GetActiveQualificationAttempt` (§4.3) |
| `in_progress` | `submitted` | `SubmitQualificationAttempt` (practitioner) | All briefs submitted or excluded; authenticity attestation given | `StartClock('SLA-QUAL-RESULT')`; `result_due_on`; emit `vetting.qualification_attempt.submitted` |
| `in_progress` | `expired` | `ExpireQualificationAttempt` (job) | `now() > resume_by` | `counts_toward_limit = false`; logged time is already paid by 15/17 (C1); emit `vetting.qualification_attempt.expired`; notify |
| `in_progress` | `withdrawn` | `WithdrawQualificationAttempt` (practitioner) | — | `counts_toward_limit = false`; time paid |
| `submitted` | `graded` | `RecordQualificationGrade` (system, consumer of `quality.review.approved`; and of `work.brief.voided` for exclusions) | Every included brief has a current grade | Compute `proposed_band_code` (§4.3); route the issue task to `grader_id` |
| `graded` | `result_issued` | `IssueQualificationResult` (Referee in field, or staff `qualification_results:decide`) | Human actor; not excluded; reasons per criterion; override reason if band differs | `qualification_results` + criteria; **DR** `QUAL-RESULT/issue`; `StopClock`; emit `vetting.qualification_result.issued`; step `done` |
| `result_issued` | `result_issued` | `ReviseQualificationResult` (system, on `quality.challenge.decided` with `revised`/`overturned`, or `standing.appeal.decided`) | Source DR present | New result (`cause = challenge_outcome` or `appeal_outcome`), DR ID from 16 or 18; emit `vetting.qualification_result.issued` (with `supersedes_result_id`) |

### 3.4 Vetting decision draft

```mermaid
stateDiagram-v2
  [*] --> drafting : DraftVettingDecision or rule proposal
  drafting --> drafting : edit and preview
  drafting --> issued : DecideApplication [no second review needed] / DR
  drafting --> awaiting_second_review : DecideApplication [second review required]
  awaiting_second_review --> issued : ApproveVettingDecision [approver differs] / DR
  awaiting_second_review --> drafting : ReturnVettingDecision with comment
  drafting --> discarded : DiscardVettingDecisionDraft
  drafting --> superseded : application state changed
  awaiting_second_review --> superseded : application state changed
  issued --> [*]
  discarded --> [*]
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `drafting` | `DraftVettingDecision` (staff), `ProposeCapacityWaitlist` / `ProposeEligibilityDecline` (system rule) | Application `under_review`; one open draft per application | Rule drafts carry `rule_version` and have no `prepared_by` until adopted |
| `drafting` | `issued` | `DecideApplication` | Actor staff with `applications:decide` covering `field_id`; not in `standing.ComputeConflictExclusions`; reason code from the outcome's family; reasoning (≥ 2 sentences for decline); `what_would_change` for decline/waitlist; band copied unchanged; preview rendered (A §0.7 checklist passes); for `admit`: `staffing.GetPanelCapacity` places > 0 and a forecast exists (C7); no open T&S hold on the applicant unless a `ts_lead` co-signs | `vetting_decisions` row; **DR** with practitioner snapshot = the preview; `StopClock`; emit `vetting.application.decided` |
| `drafting` | `awaiting_second_review` | `DecideApplication` | `requires_second_review` (decline in a D-47 field, or a T&S flag) | Two-person banner on A-03; queue item for eligible second reviewers |
| `awaiting_second_review` | `issued` | `ApproveVettingDecision` | Approver ≠ preparer; field-qualified; not excluded; for T&S-flagged cases the approver is `ts_lead` | As above, with `second_approver_id` on the DR |
| `awaiting_second_review` | `drafting` | `ReturnVettingDecision` | Comment required | Audit; preparer notified |
| `drafting`, `awaiting_second_review` | `superseded` | application withdrawn, information requested, checklist reopened | — | — |

### 3.5 Qualification version and score-band scheme

```mermaid
stateDiagram-v2
  [*] --> draft : DraftQualificationVersion
  draft --> published : PublishQualificationVersion [approver differs]
  published --> superseded : next version published
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `draft` | `DraftQualificationVersion` (staff `qualifications:configure`) | — | — |
| `draft` | `published` | `PublishQualificationVersion` | Rate card ref valid (`pay.GetRateCard`); Standard version `live` or `scheduled` (13); band scheme published; criteria 2–6 with clause IDs; estimate range set; `approved_by` (qa_lead) ≠ `published_by` | Immutable; **DR** `QUAL-DEF/publish` (it changes how practitioners are judged, Ops §0.2 "changes a Standard"); emit `vetting.qualification.published` |
| `published` | `superseded` | next publish | — | Attempts in flight keep their pinned version (Rule Lock applied to qualifications) |

`score_band_schemes` follows the same three states with `PublishScoreBandScheme` (Research owner, D-61), DR `QUAL-DEF/band_scheme`. Retiring a qualification (`RetireQualification`) sets `qualifications.status = retired`; results stay valid for engagements that accepted them (E-11 "Retired, still valid").

### 3.6 Screening conversation (v1)

```mermaid
stateDiagram-v2
  [*] --> booked : ScheduleScreeningConversation live person
  [*] --> ready : ChooseScreeningFormat written or ai_assisted
  booked --> ready : lobby device check passed
  ready --> in_progress : StartScreeningConversation
  in_progress --> interrupted : connection dropped
  interrupted --> in_progress : resume same question
  in_progress --> completed : CompleteScreeningConversation
  in_progress --> flagged : FlagScreeningConversation
  flagged --> completed : staff review done
  booked --> cancelled : CancelScreeningConversation
  ready --> cancelled : switch format
  completed --> [*]
  cancelled --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `booked` | `ScheduleScreeningConversation` | Cal.com slot booked (webhook) | Reminder (22) |
| — | `ready` | `ChooseScreeningFormat` | Written always available; `ai_assisted` only when flag `vetting.ai_screening` is on (D-76) | — |
| `in_progress` | `interrupted` → `in_progress` | room events | — | Time preserved; resume at `current_question_no` |
| `in_progress` | `completed` | `CompleteScreeningConversation` | — | Transcript and recording registered (`RegisterUpload`); `recording_delete_on`; attempt → `submitted` (§3.3) |
| `in_progress` | `flagged` | `FlagScreeningConversation` (practitioner: "a question seemed inappropriate", accommodation) | — | Human review before grading; accommodation switches format with no penalty |
| `booked`, `ready` | `cancelled` | `CancelScreeningConversation` or format switch | — | No attempt counted |

### 3.7 AI-assist summary and jurisdiction eligibility

```mermaid
stateDiagram-v2
  [*] --> queued : GenerateAiAssistSummary
  queued --> generating : job picks up
  generating --> ready : ApplyAiAssistSummary
  generating --> failed : provider error or schema invalid
  failed --> queued : retry
  ready --> superseded : evidence changed
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | `queued` | `GenerateAiAssistSummary` (system on `vetting.application.completed`, or staff) | Flag `vetting.ai_assist` on; evidence bundle exists | Enqueue `vetting.generate_ai_summary` |
| `generating` | `ready` | `ApplyAiAssistSummary` | Every stored claim has ≥ 1 evidence ref; unsourced claims removed | A-03 shows the labelled well; no event other than analytics |
| `ready` | `superseded` | input digest changed (new credential result, new qualification result) | — | New summary queued |

Jurisdiction eligibility rows have two states, `current` and `superseded`; `SetJurisdictionEligibility` (staff `legal_approver`) inserts a new `current` version and supersedes the previous one in the same transaction, then emits `vetting.jurisdiction.eligibility_changed`.

## 4. Key workflows

### 4.1 Apply from a listing (E-01) and build the checklist

```mermaid
sequenceDiagram
  participant U as Visitor
  participant E01 as "E-01 apply card"
  participant VET as "12 VET"
  participant LAB as "13 LAB"
  participant IAM as "10 IAM"
  participant PRF as "11 PRF"
  participant OB as Outbox
  U->>E01: open listing M-05
  E01->>VET: GetApplyCard engagement
  VET->>LAB: GetEngagementTerms
  VET-->>E01: checklist preview with minutes and paid labels, decision window
  U->>E01: Apply with name, email, LinkedIn
  E01->>VET: StartApplicationIntent
  E01->>IAM: RequestSignIn
  IAM-->>U: magic link email S-02
  U->>IAM: CompleteSignIn
  IAM->>OB: iam.user.created
  OB->>PRF: CreatePractitioner
  PRF->>OB: profile.practitioner.created
  OB->>VET: convert intent
  rect rgb(235, 240, 250)
    Note over VET: one transaction as writer_vetting
    VET->>PRF: query GetReusableSteps
    VET->>VET: insert application and step snapshot
    VET->>OB: vetting.application.started
  end
  OB->>U: S-25.1 Application received via 22
```

1. `GetApplyCard` renders the checklist preview and the published decision window from the `SLA-APP-DECIDE` definition (26) and the engagement's required steps; the date is never free text (E-01 footnote).
2. *Email already registered*: `StartApplicationIntent` still succeeds; 10 sends a sign-in link and the intent attaches on sign-in (E-01 "We'll attach this application to it").
3. *Panel closed between load and submit*: `StartApplication` fails with `VETTING.TARGET_CLOSED`; the card swaps to "This panel filled its places on [date]" with M-19 notify (14) and the published expected wait.
4. *Ineligible location*: eligibility is shown before the form; the declared country is checked at E-08, never by IP alone (S-11).
5. Failure: if intent conversion fails, the outbox retries; `uq_applications__active_target` makes it idempotent. Intents expire after 7 days (session storage keeps the form only in the browser, E-01 exit).

### 4.2 Checklist refresh and completion

```mermaid
flowchart TD
  EV["Step event from 10, 11, 12 or 15"] --> R["RefreshApplicationChecklist for open applications of the practitioner"]
  R --> Q1["query profile.GetReusableSteps and EvaluateCredentialRequirements"]
  R --> Q2["query labs.GetEngagementTerms or staffing.GetPanelOutlook for requirements"]
  Q1 --> M["Map facts to step statuses"]
  Q2 --> M
  M --> C1{"Required unpaid step over C1 threshold?"}
  C1 -->|yes| F["Fail closed: alert supply ops, step template blocked"]
  C1 -->|no| D{"All required steps done or blocked?"}
  D -->|no| E["Persist statuses, emit vetting.application_step events for 22"]
  D -->|yes| G["MarkApplicationComplete: start or resume SLA-APP-DECIDE"]
  G --> H["vetting.application.completed"]
  H --> I["GenerateAiAssistSummary and A-02 queue"]
```

1. The checklist is a snapshot: requirement changes on the target after the application starts add steps (`checklist_version + 1`) but never remove a completed one.
2. Step templates come from configuration per step kind (estimate range, paid flag, rate card for paid steps). The C1 check uses `C1.unpaid_step_max_seconds` (D-01); identity verification (about 3 minutes) is either paid inside qualification time or the threshold is published at 5 minutes; whichever D-01 decides, the snapshot stores the threshold and the label matches.
3. A blocked step (credential unverifiable, jurisdiction not supported) completes the application with `blocked_reason`, so a person decides and gives reasons (C8); nothing auto-declines.
4. Reminders: `vetting.nudge_open_steps` emits `vetting.application_step.reminder_due` for steps open longer than `vetting.step_reminder_hours` (S-25.2).

### 4.3 Paid qualification: attempt, grading and result (E-11, E-12, E-14)

```mermaid
sequenceDiagram
  participant U as Applicant
  participant VET as "12 VET"
  participant WRK as "15 WRK"
  participant QUA as "16 QUA"
  participant R as "Referee in field"
  participant PLT as "26 clocks"
  participant STD as "18 STD kernel"
  participant OB as Outbox
  U->>VET: StartQualificationAttempt
  VET->>OB: vetting.qualification_attempt.started
  U->>WRK: ReserveNextBrief with attempt id
  WRK->>VET: query GetActiveQualificationAttempt
  WRK-->>U: brief in W-01 shell, Work log running
  U->>WRK: SubmitBrief for each brief
  WRK->>OB: work.brief.submitted
  U->>VET: SubmitQualificationAttempt with attestation
  VET->>PLT: StartClock SLA-QUAL-RESULT
  OB->>QUA: work.brief.submitted, qualification flag means full sample
  R->>QUA: review with criterion grades in W-05
  QUA->>OB: quality.review.approved
  OB->>VET: RecordQualificationGrade
  VET->>QUA: query GetReviewDetail for criterion bands
  VET->>VET: all briefs graded, compute proposed band
  R->>VET: IssueQualificationResult with reasons per criterion
  rect rgb(235, 240, 250)
    VET->>STD: RecordDecision QUAL-RESULT issue
    VET->>PLT: StopClock
    VET->>OB: vetting.qualification_result.issued
  end
  OB->>U: S-25 result email via 22, link to E-14
```

1. **Brief issuing.** The E-12 route calls 12's command and then 15's `ReserveNextBrief` (two module commands from one route, no module-to-module command call). 15 guards with the sync query `vetting.GetActiveQualificationAttempt` (attempt `in_progress`, version pinned, brief count not exceeded) and takes items from `item_set_ref`. Qualification briefs carry brief-type flag `qualification` (15) and the rate snapshot from the version's rate card.
2. **Pay.** Time is logged by 15's Work log and priced by 17 at the qualification rate with the overrun cap (C1); 12 never prices time. The E-14 payment line reads 17's statement query.
3. **Grading.** 16's review policy for qualification briefs is sample 100%, rework cap 0, field-locked Referee (C10). Each review carries criterion bands; 12 copies them into `qualification_brief_grades`. A `quality.review.rework_requested` on a qualification brief is an invariant breach: the consumer dead-letters it and alerts the QA lead.
4. **Proposed band.** `median_per_criterion_min_overall`: each criterion's band is the median across included briefs (ties round down); the overall band is the lowest criterion band. `weighted_mean_band` uses `weight_bps`. The method version is stored.
5. **Issue.** The grader (first grading Referee, or a field Panel Lead or staff reviewer if the grader is unavailable within `vetting.grader_handover_hours`) confirms reasons per criterion with evidence anchor and clause, and may override the band only with a written reason (stored by hash). The DR's practitioner snapshot is the rendered E-14.
6. **Failure paths.** Brief reported as broken (W-08) → 15 voids it → `work.brief.voided` → grade row `excluded`; the result says "partially graded" (E-14). Attempt not submitted by `resume_by` → `expired` (time paid, attempt not counted). Grader conflict (grader knows the applicant) → `AssignQualificationGrader` to another field Referee. Clock breach → E-14 pending shows the honest overdue state.

### 4.4 Human admission decision (A-02, A-03)

```mermaid
sequenceDiagram
  participant S as "Vetting reviewer"
  participant A03 as "A-03 case"
  participant VET as "12 VET"
  participant STF as "14 STF"
  participant STD as "18 STD kernel"
  participant S2 as "Second reviewer"
  participant OB as Outbox
  S->>A03: Review next
  A03->>VET: GetApplicantCase
  VET->>STD: query ComputeConflictExclusions
  A03-->>S: summary, credentials, results, labelled AI summary
  S->>VET: DraftVettingDecision outcome, reason, reasoning, what would change
  VET->>STF: query GetPanelCapacity
  VET-->>A03: preview of E-14, E-05 and S-25 with band and review route
  S->>VET: DecideApplication
  alt admit with places and forecast
    rect rgb(235, 240, 250)
      VET->>STF: query GetPanelCapacity again
      VET->>STD: RecordDecision APP admit with snapshot
      VET->>OB: vetting.application.decided admit
    end
    OB->>STF: AdmitToPanel
  else admit but capacity zero or no forecast
    VET-->>A03: PANEL_AT_CAPACITY, choose waitlist
  else decline in a second-review field
    VET-->>A03: awaiting second review
    S2->>VET: ApproveVettingDecision
    VET->>STD: RecordDecision APP decline with second approver
    VET->>OB: vetting.application.decided decline
  end
```

1. The case loads evidence tabs from 11 (profile, credentials), 12 (results, screening), and the AI summary in a labelled well, collapsed for the reviewer's first `vetting.ai_summary_collapsed_first_n` decisions each day (D-47 A/B).
2. `Decide` is disabled until required evidence is present (A-03 "Credential check pending"); the server returns `VETTING.EVIDENCE_PENDING` with the missing items.
3. The capacity check runs at preview and again inside the transaction (C7). A race where capacity reaches zero after the decision is resolved by 14: `AdmitToPanel` places the practitioner on the waitlist and emits `staffing.panel_membership.waitlisted`; 12 records nothing new because the decision text already said admission depends on places (copy gate C7). See open question 6.
4. T&S-flagged applicants (`ops` signal on the practitioner) require a `ts_lead` co-signature (A-03 edge case).
5. Decline: `review_route = appeal` with deadline; S-25.6 email carries band, reason category, decider role and the route (C4, C8). Score-band disagreements go to a challenge in 16 (Q-4).
6. Every decision writes a DR in the same transaction and its ID appears in the email and on E-14.

### 4.5 Capacity waitlisting proposed by rule, confirmed by a person

```mermaid
flowchart TD
  A["staffing.panel.intake_changed to waitlist_only or closed"] --> B["ProposeCapacityWaitlist job for under_review applications in the field"]
  B --> C["Drafts with origin capacity_rule, reason APP-WAITLIST panel_capacity"]
  C --> D["A-02 bulk view: reviewed list with each applicant's band and what would change"]
  D --> E{"Reviewer confirms selection"}
  E -->|confirm| F["ConfirmCapacityWaitlist: one DR and one decision per applicant"]
  E -->|exclude some| G["Excluded drafts discarded, applicants stay in queue"]
  F --> H["vetting.application.decided waitlist"]
  H --> I["14 WaitlistForPanel with order rule"]
  H --> J["22 S-25.7 You qualified, the panel is full"]
```

1. The rule never decides (AP4, D-47): it only drafts. A human confirms in bulk, and each applicant still gets one DR, a band and "what would change this" ("the panel reopens, expected week of 19 Oct").
2. A practitioner who has not completed a qualification is not waitlisted by the rule; their application stays in progress with the panel outlook shown on E-05.

### 4.6 Request more information

```mermaid
sequenceDiagram
  participant S as "Vetting reviewer"
  participant VET as "12 VET"
  participant PLT as "26 clocks"
  participant STD as "18 STD kernel"
  participant U as Applicant
  participant OB as Outbox
  S->>VET: RequestMoreInformation with one named item
  rect rgb(235, 240, 250)
    VET->>STD: RecordDecision APP request_info
    VET->>PLT: PauseClock waiting_for_applicant
    VET->>OB: vetting.application.information_requested
  end
  OB->>U: email and E-05 needs-attention row
  U->>VET: ProvideRequestedInformation or completes the named step
  VET->>PLT: ResumeClock
  VET->>OB: vetting.application.information_provided
```

1. Each pause is a DR, shown on the A-02 row so pauses cannot hide breaches (A-02 edge case).
2. If the applicant does not respond within `vetting.information_response_days`, the application stays paused and reminders go out; it is never auto-declined. A reviewer may decline with a reason after the window, through the normal decision path.

### 4.7 Review routes: challenge a result, appeal a decline

```mermaid
sequenceDiagram
  participant U as Applicant
  participant QUA as "16 QUA challenge"
  participant STD as "18 STD appeal"
  participant VET as "12 VET"
  participant OB as Outbox
  alt disagree with a criterion band
    U->>QUA: SubmitChallenge scoped to qualification result
    QUA->>QUA: AssignSecondReferee, DecideChallenge with DR
    QUA->>OB: quality.challenge.decided
    OB->>VET: ReviseQualificationResult if revised or overturned
    VET->>OB: vetting.qualification_result.issued supersedes
    VET->>VET: if band now meets threshold, draft decision for human review
  else disagree with a decline
    U->>STD: SubmitAppeal subject application_decision
    STD->>STD: independent reviewer decides with DR
    STD->>OB: standing.appeal.decided
    OB->>VET: ApplyAppealOutcome
    VET->>OB: vetting.application.decided superseding decision
  end
```

1. Challenges are 16's (C10, Q-4); E-14 reuses the E-28 component scoped to the qualification result. 12 only records the superseding result, carrying 16's DR, and prompts a human decision when a changed band could change the admission (never automatic, C8).
2. Appeals are 18's (C4). On `overturned`, `ApplyAppealOutcome` writes the superseding decision with the appeal DR as its source; the remedy (admit or waitlist) still passes the C7 capacity check, and if the panel is full the remedy is a waitlist place at the front of the order rule (14), stated in the appeal outcome.
3. D-50: a challenge outcome does not escalate to an appeal unless the review led to a restriction or ending; a declined application can be appealed.

### 4.8 AI-assist summary (A-03)

```mermaid
sequenceDiagram
  participant OB as Outbox
  participant VET as "12 VET"
  participant JOB as "vetting.generate_ai_summary"
  participant LLM as "Anthropic API"
  OB->>VET: vetting.application.completed
  VET->>JOB: enqueue with evidence bundle digest
  JOB->>VET: query evidence bundle, IDs and facts only
  JOB->>LLM: summarise with citations to evidence IDs, no-training terms
  LLM-->>JOB: claims with evidence refs
  JOB->>VET: ApplyAiAssistSummary
  VET->>VET: drop unsourced claims, store, hide outcome hint until decision
```

1. The evidence bundle is built from queries (11 profile and verification status, 12 results, screening transcript text if any) and excludes contact details and identity documents.
2. The summary is staff-only and labelled "AI-generated summary. Check it against the evidence above. It does not decide." No command accepts an AI summary as an actor or as evidence for a DR (C8).
3. Failure: provider error or invalid output → `failed`, retried once; A-03 shows "No AI summary for this applicant", which is normal (A-03 states). Spend is metered against `02` row 29.

### 4.9 Jurisdiction eligibility change (M-13, S-11)

```mermaid
flowchart TD
  L["Legal approver: SetJurisdictionEligibility"] --> V["Insert current version, supersede previous"]
  V --> E["vetting.jurisdiction.eligibility_changed"]
  E --> C23["23 revalidates M-13 and S-11 pages"]
  E --> C14["14 notifies country waitlist subscribers when a country opens"]
  E --> C12["12 re-evaluates open applications from that country"]
  C12 --> K{"Now eligible?"}
  K -->|yes| K1["Clear blocked_reason, refresh checklist"]
  K -->|no| K2["Set blocked_reason jurisdiction, application goes to a person"]
```

1. `CheckEligibility(country, region)` is public, server-rendered, and returns `eligible`, `not_yet` or `not_possible` with the reason category, expected date and whether a waitlist is offered (none for sanctions, D-15).
2. Sub-national rows override the country row (sanctioned regions named precisely, S-11).
3. A practitioner already working in a country that becomes `not_possible` is not removed by this change: 14 and 18 handle any ending through C2 notice and wind-down; completed paid work is paid (C5).

### 4.10 Screening conversation (v1, E-13)

```mermaid
flowchart LR
  A["E-13 lobby: format choice"] -->|"live person"| B["Cal.com booking, reminder"]
  A -->|"written"| W["Written alternative, about 30 min"]
  A -->|"AI-assisted, if D-76 allows"| X["LiveKit room with caption-first UI"]
  B --> R["LiveKit room with interviewer"]
  R --> C["CompleteScreeningConversation"]
  X --> C
  W --> C
  C --> S["Attempt submitted, SLA-QUAL-RESULT starts"]
  S --> G["Field Panel Lead reviews transcript, issues result with bands"]
  C --> D["Recording deleted on recording_delete_on by retention job"]
```

1. The written alternative always exists and switching format for an accommodation carries no penalty (E-13).
2. The recording is only revealed to staff with a logged purpose and is never lab-visible (C15, L-09); the transcript is the primary medium for reviewers (A-03 accessibility).
