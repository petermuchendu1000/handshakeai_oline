# 12 · Vetting & Qualification

*Module 12 · Code VET · Schema `vetting` · Owner: Vetting operations (Ops), with Research for score bands · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 10 Identity & Access (CF: actor, `iam.contact_point.verified`, `iam.account_deletion.completed`) · 11 Practitioner Profile (C/S: `profile.GetReusableSteps`, `profile.EvaluateCredentialRequirements`, `profile.*` events) · 13 Lab Accounts & Engagements (C/S: `labs.GetEngagementTerms`, Standard versions, `labs.engagement.*`) · 14 Panels, Matching & Staffing (C/S: sync `staffing.GetPanelCapacity`, `staffing.panel.intake_changed`) · 15 Work Execution (C/S: qualification briefs, `work.brief.*`) · 16 Quality (C/S: grading reviews, sync `quality.GetReviewOutcomesForAttempt`, `quality.challenge.decided`) · 17 Pay (C/S: qualification and screening rate cards, sync `pay.GetRateCard(pay_subject, field_id, level, pay_location_group, at)`, `35` R-100) · 18 Standing (OHS kernel `RecordDecision`, `AttachEvidence`; `standing.ComputeConflictExclusions`; `standing.appeal.decided`) · 26 Platform (SK: SLA clocks, outbox, files, config) · Anthropic API (ACL, AI-assist summaries) · Cal.com and LiveKit (ACL, v1 screening) |
| Depended on by (downstream) | 14 (admission and waitlist from `vetting.application.decided`; 22 sends the admitted and in-line messages from 14's membership events, `35` R-036), 15 (active qualification attempt guard), 17 (qualification time is priced from 15's sessions; 12 supplies the rate card ref), 18 (review route for declines), 19 (passed qualifications as Record entries), 20 (reporting views), 22 (S-25 email set), 23 (M-13 content through `ListJurisdictionEligibility`), 11 (eligibility snapshot), 10 (`ExportPractitionerData`, eraser registry) |
| Commitments enforced | C8 a field-qualified human makes every accept or decline, with a reason and score band · C7 no admission beyond published capacity, no forecast means waitlist only · C1 every required step over the unpaid threshold is paid and labelled · C10 qualification results can be challenged and are decided by a second Referee · C15 screening recordings deleted on schedule, qualification answers never training data · C4 declines carry a review route · C19 the agreement is readable before applying (link only) |
| Blueprint pages | Primary: E-01, E-05, E-11, E-13, E-14, A-02, A-03, M-13, S-11 · Contributes: E-12, S-25, M-05, E-16, W-05, A-01, E-28, E-08, E-39, E-49 |
| Decisions referenced | D-01, D-02, D-08, D-09, D-13, D-15, D-36, D-39, D-40, D-47, D-50, D-61, D-64, D-69, D-72, D-76 |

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
| C8 Human-decided screening | `DecideApplication` and `IssueQualificationResult` reject actor kinds other than `staff` (or a field-qualified Referee practitioner for results); DB check requires `decided_by` and a DR on every `vetting_decisions` and `qualification_results` row; AI-assist output has no write path to either table | `vetting.c8_decision_requires_human_actor`, `vetting.c8_ai_summary_cannot_decide` | `LG-APP-SLA` |
| C8 Reason or score band | Every decision row requires `reason_code` and reasoning text; a decision on an application with a qualification result copies the band and cannot change it; declines and waitlists require "what would change this" | `vetting.c8_decline_has_reason_band_and_change` | — |
| C8 Field qualification | The decider's grant field scope (or Referee qualification) must cover the application's field (A §0.5) | `vetting.c8_decider_field_qualified` | — |
| C7 Work-First Intake | `DecideApplication(admit)` calls `staffing.GetPanelCapacity` in the transaction; zero places or no forecast fails with `VETTING.PANEL_AT_CAPACITY` and the reviewer chooses `waitlist` (X9) | `vetting.c7_admit_blocked_at_capacity`, `vetting.c7_no_forecast_waitlist_only` | `LG-WAIT` |
| C1 Whole-Time Pay labels | Checklist builder fails closed: a required step whose `estimate_max_seconds` exceeds `C1.unpaid_step_max_seconds` and `is_paid = false` cannot be snapshotted (D-01); qualification versions cannot publish without a rate card ref | `vetting.c1_required_steps_over_threshold_paid` | `LG-QUAL-PAID`, `LG-EST-ACT` |
| C10 Second qualified reviewer | Every result has `challenge_deadline_on`; a revised result can only be written from `quality.challenge.decided` or `standing.appeal.decided` and carries that DR | `vetting.c10_result_revision_only_from_challenge_or_appeal` | `LG-REF-REV` |
| C4 Review route on declines | A decline cannot be issued without `review_route = appeal` and its deadline in the practitioner snapshot (Q-4: band disputes go to 16, declines to 18) | `vetting.c4_decline_has_review_route` | `LG-APPEALS` |
| C15 Screening data | Recording files carry `recording_delete_on`; the retention job deletes them and writes receipts; no lab-facing query selects screening data; D-09: qualification answers are not exported to gold sets | `vetting.c15_recording_deleted_on_schedule`, `vetting.c15_screening_not_lab_visible` | — |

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

Columns: `id`, `application_id` FK, `kind text` (`applied`, `step_done`, `step_needs_attention`, `completed`, `information_requested`, `information_provided`, `decision_issued`, `decision_revised`, `withdrawn`, `message_sent`, `decision_date_moved`, `retargeted`, `checklist_reopened`, `panel_admitted`, `panel_waitlisted`), `step_kind`, `occurred_at`, `message_id` (22 `MSG-…` ref), `facts jsonb` (zod `ApplicationEventFactsV1`, IDs and dates only), `recorded_at`, `recorded_by`. Trigger `application_events__append_only`.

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
| item_set_ref | uuid | yes | | 15's item pool for this qualification (`work.items.pool_type = qualification`, `pool_id` = this qualification); platform-owned unless client-provided (Q-3) |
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
| qualification_id | uuid | no | FK qualifications | Denormalised from the version for the uniqueness rules |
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

Indexes: `ix_qualification_attempts__practitioner_id__status`, `ix_qualification_attempts__status__resume_by` (expiry job); partial UK `uq_qualification_attempts__open` on (`practitioner_id`, `qualification_id`) where `status = 'in_progress'`.

#### vetting.qualification_brief_grades

Per-brief criterion grades ingested from 16's Referee reviews. Class: **append-only ledger** (a regrade after a challenge is a new row with `supersedes_id`). Scope: owner (through E-14 query), staff.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `qgr` |
| attempt_id | uuid | no | FK qualification_attempts | |
| brief_id | uuid | no | | `work.briefs.id` |
| submission_id | uuid | yes | | `work.submissions.id`; null when excluded |
| review_id | uuid | yes | | `quality.reviews.id` |
| status | text | no | check in (`graded`,`excluded`) | `excluded` when 15 voided or set the brief aside (`work.brief.voided`, `work.brief.reported`) |
| criterion_bands | jsonb | yes | | zod `CriterionBandsV1`: `{criterion_key: band_code}` copied from `quality.GetReviewOutcomesForAttempt` |
| referee_id | uuid | yes | | Practitioner ID of the grading Referee |
| supersedes_id | uuid | yes | FK self | |
| recorded_at, recorded_by | | | | |

UK (`attempt_id`, `brief_id`) where `supersedes_id is null` is not enforced; current = latest per brief (access view `vetting.current_brief_grades_v`; `35` R-007 naming).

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

Check: `ck_qualification_results__no_system` (`decided_by_kind in ('referee','staff')`); `ck_qualification_results__override_reason` (`band_code = proposed_band_code or band_override_reason_sha256 is not null`); `ck_qualification_results__revision_has_cause` (`cause <> 'initial'` ⇒ `supersedes_result_id is not null`). Trigger `qualification_results__append_only`. Access view `vetting.current_results_v` (latest per attempt; `35` R-007 naming).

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
| transcript_file_id | uuid | yes | | Bucket `screening`, path `p/<practitioner_id>/vetting/screening_conversations/<id>/transcript.json`; `pii:sensitive`; stored `age`-encrypted to `FILES_AGE_IDENTITY_V<n>` (`35` R-078) |
| recording_file_id | uuid | yes | | Same prefix; `pii:sensitive`; LiveKit writes to a staging prefix, the server encrypts with `age` and deletes the staging copy; read only through the decrypting route `platform.StreamDecryptedFile`, never a signed URL to ciphertext (R-078) |
| recording_delete_on | date | yes | | `completed + C15.screening_recording_retention_days` (provisional 30 days, `is_provisional = true`, E-49 says "pending legal review"; `35` R-132, D-08); shown to applicant and staff |
| recording_deleted_at | timestamptz | yes | | Deletion receipt |

#### vetting.vetting_decision_drafts

Decision in preparation: the A-03 decision panel, the preview sheet, the second-reviewer step, and rule proposals. Class: mutable aggregate (§3.4). Scope: staff only.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `vdd` |
| application_id | uuid | no | FK applications | |
| origin | text | no | check in (`reviewer`,`capacity_rule`,`eligibility_rule`,`appeal_remedy`,`result_revision`) | Rules and remedies only propose (AP4); `appeal_remedy` is 18's `reconsider_application`, `result_revision` follows a revised qualification result |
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

Issued decisions. Class: **append-only ledger**. Scope: owner reads through `vetting.my_decisions_v` (renamed from `v_my_decisions`, `35` R-007; role, level and field of the decider only, D-40); staff `applications:read`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `vdc` |
| application_id | uuid | no | FK applications | |
| practitioner_id | uuid | no | | |
| field_id | uuid | no | | |
| outcome | text | no | check in (`admit`,`waitlist`,`decline`,`need_info`) | |
| reason_code | text | no | | Family `APP` in 18's seeded `standing.reason_code_families` (actions admit, waitlist, decline, request_info; replaces `APP-ADMIT`, `APP-WAITLIST`, `APP-DECLINE`, `APP-INFO`, `35` R-112) |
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
| cause | text | no | check in (`initial`,`appeal_outcome`,`result_revision`) | `appeal_outcome` carries `remedy_id` from 18 |
| remedy_id | uuid | yes | | `standing.remedies.id` when written for an appeal remedy; copied into the event so 18 marks it fulfilled |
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

#### vetting.eligibility_check_counts

Daily counter of eligibility checks (S-11 region-request demand, D-64). Class: projection (upsert-increment by `CheckEligibility`'s writer function; rebuildable only forward). Scope: staff `eligibility:configure` and 20's reader. Retention: 400 days, then rolled up by month. No personal data: no IP, no user ID.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| day | date | no | PK part | UTC day |
| country_code | char(2) | no | PK part | |
| region_code | text | no | PK part, default `''` | |
| result | text | no | PK part, check in (`eligible`,`not_yet`,`not_possible`) | |
| source | text | no | PK part, check in (`m13`,`s11`,`e08`,`e01`) | Page that asked |
| count | int | no | check `>= 0` | Incremented by `vetting.bump_eligibility_count(...)` `security definer` |

#### vetting.vetting_texts

Erasable companion for free text referenced by hash from append-only rows (reasoning, what would change, criterion reasons, result summaries, band override reasons). Class: mutable (delete by `app_retention` only). Columns: `sha256 char(64)` PK, `body text <= 5000` (`pii:indirect`), `created_at`, `erased_at`. Scope: same visibility as the referencing row (policy joins on hash through a security-barrier view).

**Reporting views (PL for module 20).** Every view is created `with (security_invoker = true, security_barrier = true)`; reporting views are `rv_<name>`, access views `<name>_v` (`35` R-007). `vetting.rv_applications` (application_id, practitioner_id, field_id, started_at, completed_at, decided_at, outcome, within_sla; the shape `20_open_ledger.md` reads for `LG-TTFE` and `LG-APP-SLA`; granted to 20's reader role only, never to `authenticated`), `vetting.rv_application_decisions` (field, outcome, country group, business days to decision, within SLA, paused days), `vetting.rv_qualification_time` (estimate vs paid seconds per qualification version, feeding `LG-EST-ACT` with 15/17 data), `vetting.rv_qualification_outcomes` (band distribution by field and country group for fairness checks, suppressed at n < 30 publicly), `vetting.rv_eligibility_requests` (S-11 demand: daily counts of `CheckEligibility` answers other than `eligible`, by country and region, from `vetting.eligibility_check_counts`, D-64; the "tell me when" subscriber counts are 14's). Apart from `rv_applications` (which 20 needs to join to 17's first paid line for `LG-TTFE`), none exposes practitioner IDs.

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
| `under_review` | `information_requested` | `RequestMoreInformation` (staff) | One named item per request; reason code in family `APP` (`request_info`, `35` R-112) | `vetting_decisions(need_info)`; **DR** `APP/request_info`; `PauseClock(reason = waiting_for_applicant)`; emit `vetting.application.information_requested` (S-25.2 variant) |
| `information_requested` | `under_review` | `ProvideRequestedInformation` (practitioner) or the matching step event (e.g. `profile.credential.verified`) | Requested item satisfied | `ResumeClock`; `application_events(information_provided)` |
| `under_review` | `decided` | `DecideApplication` / `ApproveVettingDecision` / `ConfirmCapacityWaitlist` | §3.4 guards; C7 capacity check for `admit` | `vetting_decisions` row; **DR** (`APP/admit`, `APP/waitlist`, `APP/decline`); `StopClock`; emit `vetting.application.decided` (outcome in payload) |
| `under_review` | `in_progress` | `RefreshApplicationChecklist` (system) | A requirement was added to the target before decision (e.g. client-required background check) | `checklist_version + 1`; clock **paused** with reason `requirements_changed` (DR) rather than stopped, so elapsed time still counts; notify |
| `in_progress`, `under_review`, `information_requested` | `withdrawn` | `WithdrawApplication` (practitioner; system on `profile.practitioner.closed`) | — | `StopClock(reason = withdrawn)`; open attempts linked to the application stay open (paid, optional); emit `vetting.application.withdrawn` |
| `decided` | `decided` | `ApplyAppealOutcome` (system on `standing.appeal.decided` with remedy `reinstate_application`); or `DecideApplication` / `ApproveVettingDecision` on a draft with origin `appeal_remedy` (`reconsider_application`) or `result_revision` (a revised qualification result, `ProposeDecisionAfterResultRevision`) | Reinstatement: the appeal DR is human (18, C8) and the C7 check still runs; reconsideration and result revision: a human decides through §3.4 | New `vetting_decisions` row (`cause = appeal_outcome` or `result_revision`, `supersedes_decision_id` set, `remedy_id` when from 18); emit `vetting.application.decided` |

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
| `not_started` | `in_progress` | `profile.cv.parsed`, `profile.profile.updated` (unconfirmed), `profile.identity_verification.manual_review_requested`, `vetting.qualification_attempt.started`, `iam.contact_point.verified` (pending) | — | — |
| `in_progress` | `waiting_on_us` | `profile.credential.added`, `vetting.qualification_attempt.submitted`, `profile.identity_verification.manual_review_requested` | — | `waiting_detail_key` ("Checking with the registry · usually 1 business day") |
| `waiting_on_us` | `done` | `profile.credential.verified`, `profile.identity_verification.passed`, `vetting.qualification_result.issued` (qualified) | Meets the target requirement | `done_at`; `application_events(step_done)`; may trigger `MarkApplicationComplete` |
| `waiting_on_us` | `needs_attention` | `profile.credential.needs_attention`, `profile.identity_verification.failed` | — | `application_events(step_needs_attention)`; 22 notifies from 11's own event (no second event from 12) |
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
| — | `in_progress` | `StartQualificationAttempt` (practitioner) | Version `published`; attempts counted < `max_attempts`; cool-off passed; no open attempt for the same qualification; practitioner has no restriction on `new_briefs` (`standing.GetStandingStatus`) | Insert attempt (pinned version); emit `vetting.qualification_attempt.started`; 15's `IssueQualificationBriefs` consumes it and reads `vetting.GetQualificationRunSpec` to issue the N briefs (§4.3) |
| `in_progress` | `submitted` | `SubmitQualificationAttempt` (practitioner) | All briefs submitted or excluded; authenticity attestation given | `StartClock('SLA-QUAL-RESULT')`; `result_due_on`; emit `vetting.qualification_attempt.submitted` |
| `in_progress` | `expired` | `ExpireQualificationAttempt` (job) | `now() > resume_by` | `counts_toward_limit = false`; logged time is already paid by 15/17 (C1); emit `vetting.qualification_attempt.expired`; notify |
| `in_progress` | `withdrawn` | `WithdrawQualificationAttempt` (practitioner) | — | `counts_toward_limit = false`; time paid |
| `submitted` | `graded` | `RecordQualificationGrade` (system, consumer of `quality.review.approved`; and of `work.brief.voided` / `work.brief.reported` for exclusions) | Every included brief has a current grade | Compute `proposed_band_code` (§4.3); route the issue task to `grader_id` |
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
| — | `drafting` | `DraftVettingDecision` (staff), `ProposeCapacityWaitlist` / `ProposeEligibilityDecline` (system rule), `ApplyAppealOutcome` (`reconsider_application`), `ProposeDecisionAfterResultRevision` (system) | Application `under_review`, or `decided` for origins `appeal_remedy` and `result_revision`; one open draft per application | Rule and remedy drafts carry `rule_version` or `remedy_id` and have no `prepared_by` until a human adopts them; a reconsideration excludes the original decider |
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
| `draft` | `published` | `PublishQualificationVersion` | Rate card ref valid (`pay.GetRateCard`, `35` R-100); Standard version `live` or `scheduled` (13); band scheme published; criteria 2–6 with clause IDs; estimate range set; `approved_by` (qa_lead) ≠ `published_by` | Immutable; **DR** `QUAL-DEF/publish` (it changes how practitioners are judged, Ops §0.2 "changes a Standard"); emit `vetting.qualification.published` |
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
4. Reminders belong to 22: on `vetting.application.started` it schedules S-25.2 (+48 h, condition: `GetApplicationStatus` still has an open required step) and S-25.4 (every 14 days while undecided). When the qualification step unlocks, 12 emits `vetting.qualification.invited` for S-25.3.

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
  OB->>WRK: IssueQualificationBriefs
  WRK->>VET: query GetQualificationRunSpec
  WRK-->>U: N briefs in W-01 shell, Work log running
  U->>WRK: SubmitBrief for each brief
  WRK->>OB: work.brief.submitted
  U->>VET: SubmitQualificationAttempt with attestation
  VET->>PLT: StartClock SLA-QUAL-RESULT
  OB->>QUA: work.brief.submitted, qualification flag means full sample
  R->>QUA: review with criterion grades in W-05
  QUA->>OB: quality.review.approved
  OB->>VET: RecordQualificationGrade
  VET->>QUA: query GetReviewOutcomesForAttempt
  VET->>VET: all briefs graded, compute proposed band
  R->>VET: IssueQualificationResult with reasons per criterion
  rect rgb(235, 240, 250)
    VET->>STD: RecordDecision QUAL-RESULT issue
    VET->>PLT: StopClock
    VET->>OB: vetting.qualification_result.issued
  end
  OB->>U: S-25 result email via 22, link to E-14
```

1. **Brief issuing** (as `15_work_execution.md` §4.12). 15's `IssueQualificationBriefs` consumes `vetting.qualification_attempt.started` and calls the sync query `vetting.GetQualificationRunSpec` (attempt `in_progress`, pinned version, item pool, brief count, brief config version, rate snapshot, overrun cap, estimate). It issues N briefs with `purpose = qualification` and a `work.qualification_reservation_days` reservation. Pool exhaustion (`POOL_EXHAUSTED`) alerts 12's owners and E-12 shows "Preparing your briefs"; the attempt's `resume_by` is extended by the delay (our problem, not the applicant's).
2. **Pay.** Time is logged by 15's Work log and priced by 17 at the qualification rate with the overrun cap (C1); 12 never prices time. The E-14 payment line reads 17's statement query.
3. **Grading.** 16's purpose rule for qualification briefs is full review (π = 1), rework cap 0, field-locked Referee (C10). Each review carries criterion bands; 12 copies them from `quality.GetReviewOutcomesForAttempt` into `qualification_brief_grades`. A `quality.review.rework_requested` on a qualification brief is an invariant breach: the consumer dead-letters it and alerts the QA lead.
4. **Proposed band.** `median_per_criterion_min_overall`: each criterion's band is the median across included briefs (ties round down); the overall band is the lowest criterion band. `weighted_mean_band` uses `weight_bps`. The method version is stored.
5. **Issue.** The grader (first grading Referee, or a field Panel Lead or staff reviewer if the grader is unavailable within `vetting.grader_handover_hours`) confirms reasons per criterion with evidence anchor and clause, and may override the band only with a written reason (stored by hash). The DR's practitioner snapshot is the rendered E-14.
6. **Failure paths.** Brief reported as broken (W-08) → `work.brief.reported` or `work.brief.voided` → grade row `excluded`; the result says "partially graded" (E-14). Attempt not submitted by `resume_by` → `expired` (time paid, attempt not counted). Grader conflict (grader knows the applicant) → `AssignQualificationGrader` to another field Referee. Clock breach → E-14 pending shows the honest overdue state.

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
3. The capacity check runs at preview and again inside the transaction (C7). A race where capacity reaches zero after the decision is resolved by 14: `AdmitToPanel` places the practitioner on the waitlist and emits `staffing.panel_membership.waitlisted`; 12 records `application_events(panel_waitlisted)` and E-14 shows the in-line state. The admission (S-25.5) or in-line (S-25.7) message is sent by 22 from 14's `staffing.panel_membership.admitted` / `.waitlisted`, never from `vetting.application.decided`, which triggers only the decline notice S-25.6 and resolves the S-25.2/S-25.4 schedules for `admit` and `waitlist` (`35` R-036; §11 Q-1 resolved). E-14 still reads 12's decision.
4. T&S-flagged applicants (`ops` signal on the practitioner) require a `ts_lead` co-signature (A-03 edge case).
5. Decline: `review_route = appeal` with deadline; S-25.6 email carries band, reason category, decider role and the route (C4, C8). Score-band disagreements go to a challenge in 16 (Q-4).
6. Every decision writes a DR in the same transaction and its ID appears in the email and on E-14.

### 4.5 Capacity waitlisting proposed by rule, confirmed by a person

```mermaid
flowchart TD
  A["staffing.panel.intake_changed to waitlist_only or closed"] --> B["ProposeCapacityWaitlist job for under_review applications in the field"]
  B --> C["Drafts with origin capacity_rule, reason APP panel_capacity"]
  C --> D["A-02 bulk view: reviewed list with each applicant's band and what would change"]
  D --> E{"Reviewer confirms selection"}
  E -->|confirm| F["ConfirmCapacityWaitlist: one DR and one decision per applicant"]
  E -->|exclude some| G["Excluded drafts discarded, applicants stay in queue"]
  F --> H["vetting.application.decided waitlist"]
  H --> I["14 WaitlistForPanel with order rule"]
  I --> K["staffing.panel_membership.waitlisted"]
  K --> J["22 S-25.7 You qualified, the panel is full"]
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

## 5. Commands, queries, events

Error codes use the prefix `VETTING.`. All commands validate input with zod and check `lock_version` on mutable aggregates (`00` §8.5). "DR" means the command calls `standing.RecordDecision` in the same transaction. DR actions and reason-code families used by this module:

| DR action | Reason-code family | Two-person | Review route on the DR |
|---|---|---|---|
| `APP/admit` | `APP` | no | none (14 writes a `PANEL/waitlist` DR only when its capacity outcome differs, `35` R-098) |
| `APP/waitlist` | `APP` | no | `appeal` (as decline: being held back is reviewable; `35` R-165) |
| `APP/decline` | `APP` | yes in `vetting.second_reviewer_decline_fields` (D-47) or with a T&S flag | `appeal` (C4) |
| `APP/request_info` | `APP` | no | none |
| `CLOCK/pause` (`SLA-APP-DECIDE` pauses) | `CLOCK` | no | none |
| `QUAL-RESULT/issue`, `QUAL-RESULT/revise` | `QUAL-RESULT` | no | `challenge` (16, C10) |
| `QUAL-DEF/publish`, `QUAL-DEF/retire`, `QUAL-DEF/band_scheme` | `QUAL-DEF` | yes (approver ≠ publisher) | none |
| `ELIGIBILITY/set` | `ELIGIBILITY` | no (Legal) | none |

`APP` (admit, waitlist, decline, request_info; it replaces `APP-DECLINE`, `APP-ADMIT`, `APP-WAITLIST`, `APP-INFO`), `CLOCK`, `QUAL-RESULT`, `QUAL-DEF` and `ELIGIBILITY` are seeded rows of 18's `standing.reason_code_families` table (`35` R-112; §11 Q-2 resolved).

### 5.1 Commands

Application and decision commands:

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `vetting.StartApplicationIntent` | anonymous (Turnstile token) | target (engagement or panel), `display_name`, `email`, `linkedin_url` or `declares_no_linkedin`, `registry_url?`, `agreement_version_id`, `eligibility_ack`, `source` | Target open (`labs.GetEngagementTerms` or `staffing.GetPanelOutlook`); agreement version is the current one rendered beside the button (C19); `eligibility_ack = true`; rate limit per email hash and IP bucket | Insert `application_intents` (ephemeral); 10's `RequestSignIn` is called by the route, not by 12; no event (personal data) | `VETTING.TARGET_CLOSED` (precondition, with M-19 link), `VETTING.AGREEMENT_VERSION_STALE`, `VETTING.LINKEDIN_OR_DECLARATION_REQUIRED` (validation), rate_limited | Upsert on (`email_sha256`, target) while unexpired | E-01, M-05 |
| `vetting.ConvertApplicationIntent` | system (consumer of `profile.practitioner.created`) | `practitioner_id`, `email_sha256` from 10's contact point | Unexpired intent for the hash | Calls `StartApplication` with the intent's target and source; sets `converted_application_id` | none (no intent → no-op) | intent `id` | S-02 → E-05 |
| `vetting.StartApplication` | practitioner; system (from an intent) | target, `source`, `idempotency_key` | Target open; no active application for the same target (`uq_applications__active_target`); practitioner not closed; not restricted from `applications` scope (`standing.GetStandingStatus`) | Application `in_progress`; checklist built (§4.2) with C1 check; jurisdiction from `vetting.CheckEligibility` on the declared residence (if any) sets `blocked_reason`; `application_events(applied)`; emit `vetting.application.started` | `VETTING.TARGET_CLOSED`, `VETTING.ALREADY_APPLIED` (returns the existing `AP-` ref), `VETTING.C1_STEP_TEMPLATE_INVALID` (internal, alerts supply ops) | `idempotency_key`; natural key active target | E-01, E-16, M-05 |
| `vetting.WithdrawApplication` | practitioner (own); system (on `profile.practitioner.closed`) | `application_id`, `reason_key?` | Status in (`in_progress`,`under_review`,`information_requested`) | `withdrawn`; `StopClock(withdrawn)`; open drafts `superseded`; emit `vetting.application.withdrawn` | `VETTING.INVALID_STATE` (conflict) | `lock_version` | E-05 |
| `vetting.RefreshApplicationChecklist` | system | `application_id` or `practitioner_id`, `cause_event_id` | Application not `decided` or `withdrawn` | Recompute step statuses from 11, 12, 13, 14, 15 queries; add steps (`checklist_version + 1`) but never remove a `done` step; on a new required step while `under_review` → `in_progress`, `PauseClock(requirements_changed)` with DR `CLOCK/pause`, emit `vetting.application.checklist_reopened`; when the qualification step unlocks emit `vetting.qualification.invited`; may call `MarkApplicationComplete` | `VETTING.C1_UNPAID_STEP_OVER_THRESHOLD` (fails closed; alert; step template blocked) | (`application_id`, `cause_event_id`) | E-05 |
| `vetting.MarkApplicationComplete` | system | `application_id`, `checklist_version` | Every `required`/`client_required` step `done` or blocked | `under_review`; first time `StartClock('SLA-APP-DECIDE')`, else `ResumeClock`; `decision_due_on`; emit `vetting.application.completed` | — | (`application_id`, `checklist_version`) | E-05, A-02 |
| `vetting.AssignApplication` | vetting_reviewer (`applications:assign` for others; self-claim with `applications:decide`) | `application_id`, `assignee_id` or "review next" | Assignee field-scoped for the application; not in conflict exclusions | `assigned_to`; audit (non-consequential) | `VETTING.ASSIGNEE_NOT_FIELD_QUALIFIED`, `VETTING.ACTOR_EXCLUDED_BY_CONFLICT` | `lock_version` | A-02, A-03 |
| `vetting.AddCaseNote` | vetting_reviewer, ts_lead, qa_lead | `application_id`, `body` | Staff can read the application | `case_notes` row; audit | validation | `idempotency_key` | A-03 |
| `vetting.RequestMoreInformation` | vetting_reviewer (field-scoped) | `application_id`, `reason_code` (family `APP`, `request_info` codes), `requested_item` (one named item, zod `InformationRequestV1`), `reasoning` | `under_review`; decider field-qualified; not conflicted | `vetting_decisions(need_info)`; **DR `APP/request_info`**; `PauseClock(waiting_for_applicant)` with DR `CLOCK/pause`; open drafts `superseded`; `information_requested`; emit `vetting.application.information_requested` | `VETTING.ONE_ITEM_PER_REQUEST`, `VETTING.DECIDER_NOT_FIELD_QUALIFIED`, `VETTING.ACTOR_EXCLUDED_BY_CONFLICT`, `VETTING.INVALID_STATE` | `idempotency_key` | A-03 |
| `vetting.ProvideRequestedInformation` | practitioner (own); system (when the named step completes) | `application_id`, `response_text?`, `file_ids?` | `information_requested`; item matches the request | `ResumeClock`; `under_review`; `application_events(information_provided)`; emit `vetting.application.information_provided` | `VETTING.REQUESTED_ITEM_MISSING` | `idempotency_key` | E-05 |
| `vetting.DraftVettingDecision` | vetting_reviewer | `application_id`, `outcome`, `reason_code`, `reasoning`, `what_would_change?`; or `draft_id` to adopt a rule draft | Application `under_review` (or `decided` with an `appeal_remedy`/`result_revision` draft); one open draft; band copied from `v_current_results`, never typed | Draft `drafting`; preview rendered (E-14, E-05, S-25 texts and template versions → `preview_snapshot_sha256`); `capacity_snapshot` from `staffing.GetPanelCapacity` | `VETTING.DRAFT_EXISTS`, validation | `lock_version` | A-03 |
| `vetting.DecideApplication` | vetting_reviewer (`applications:decide`, field-scoped) | `draft_id`, `preview_snapshot_sha256`, `lock_version` | §3.4 guards: human staff actor; field-qualified; not conflicted; reason family matches outcome; decline reasoning ≥ 2 sentences; `what_would_change` for decline and waitlist; band unchanged; evidence present; preview not stale; for `admit` `intake_status = open` and `places_remaining > 0` (14 opens intake only with a current forecast, so no forecast means waitlist, C7); T&S flag → `ts_lead` co-sign | Without second review: `vetting_decisions` row; **DR `APP/admit`, `APP/waitlist` or `APP/decline`** (practitioner snapshot = preview, review route); `StopClock(met or missed)`; `decided`; emit `vetting.application.decided`. With second review: draft `awaiting_second_review` | `VETTING.PANEL_AT_CAPACITY`, `VETTING.EVIDENCE_PENDING` (missing items), `VETTING.REASON_REQUIRED`, `VETTING.WHAT_WOULD_CHANGE_REQUIRED`, `VETTING.BAND_MISMATCH`, `VETTING.PREVIEW_STALE`, `VETTING.DECIDER_NOT_FIELD_QUALIFIED`, `VETTING.ACTOR_EXCLUDED_BY_CONFLICT`, `VETTING.TS_COSIGN_REQUIRED` (all precondition) | `draft_id` | A-03 |
| `vetting.ApproveVettingDecision` | vetting_reviewer (second, field-qualified) or ts_lead (T&S-flagged) | `draft_id`, `lock_version` | Draft `awaiting_second_review`; approver ≠ preparer; not conflicted | As `DecideApplication` with `second_approver_id` on the decision and the DR (`APP/<outcome>`) | `VETTING.SAME_PERSON_CANNOT_APPROVE`, plus the `DecideApplication` set | `draft_id` | A-03 |
| `vetting.ReturnVettingDecision` | second reviewer | `draft_id`, `comment` | `awaiting_second_review` | Draft `drafting`; preparer notified (in-app); audit | `VETTING.COMMENT_REQUIRED` | `lock_version` | A-03 |
| `vetting.DiscardVettingDecisionDraft` | preparer, vetting_reviewer | `draft_id` | `drafting` | `discarded`; audit | — | `lock_version` | A-03 |
| `vetting.ProposeCapacityWaitlist` | system (on `staffing.panel.intake_changed` to `waitlist_only` or `closed`) | `panel_id`, `intake_setting_id` | Applications `under_review` in the panel's field with a current qualification result that meets the threshold | Drafts `origin = capacity_rule`, reason code `panel_capacity` (family `APP`), `what_would_change` rendered from 14's published expected wait | — | (`application_id`, `intake_setting_id`) | A-02 |
| `vetting.ConfirmCapacityWaitlist` | vetting_reviewer (field-scoped) | `draft_ids[]` (≤ `vetting.bulk_confirm_max`), `confirmation_text_hash` | Each draft `capacity_rule`, still `drafting`; reviewer field-qualified and not conflicted for each | Per applicant: `vetting_decisions(waitlist)`, **one DR `APP/waitlist` each**, `StopClock`, emit `vetting.application.decided`; excluded drafts `discarded` | `VETTING.BULK_LIMIT_EXCEEDED`, per-item failures returned in `details` | (`draft_id`) per item | A-02 |
| `vetting.ProposeEligibilityDecline` | system (on `vetting.jurisdiction.eligibility_changed` or at completion with `blocked_reason = jurisdiction`) | `application_id`, `eligibility_id` | Eligibility `not_possible` for the declared residence | Draft `origin = eligibility_rule`, outcome `decline` (or `waitlist` when `not_yet` and waitlist allowed); a human must adopt it | — | (`application_id`, `eligibility_id`) | A-02, A-03 |
| `vetting.ApplyAppealOutcome` | system (on `standing.appeal.decided`, subject `application_decision`) | `appeal_id`, `outcome`, `remedies[]`, `dr_id` | Remedy targets a decision of this module | `reinstate_application`: new decision `admit` (or front-of-order `waitlist` when 14 reports no place) with `cause = appeal_outcome`, `decided_by` = appeal reviewer from 18's Decision Record, `decision_record_id` = 18's appeal Decision Record (no DR of its own, §4.7 step 2), `remedy_id`; `reconsider_application`: draft `origin = appeal_remedy` for a different reviewer, new `SLA-APP-DECIDE` clock; emit `vetting.application.decided` with `remedy_id` | `VETTING.REMEDY_TARGET_UNKNOWN` (dead-letter, alert appeals lead) | `remedy_id` | E-14, A-25 |
| `vetting.ProposeDecisionAfterResultRevision` | system (on a revised `vetting.qualification_result.issued`) | `application_id`, `result_id` | Application `decided` with outcome `decline` or `waitlist`, and the new band meets the threshold (or `under_review`: the open draft is superseded) | Draft `origin = result_revision` for a human; never an automatic change (C8) | — | (`application_id`, `result_id`) | A-02 |

Qualification and screening commands:

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `vetting.DraftQualificationVersion` | qa_lead, supply_ops (`qualifications:configure`) | `qualification_id` or new (slug, name, field), version fields | Only one `draft` per qualification | Draft version (mutable) | validation | `lock_version` | A-13 (config tab, via 16's console) |
| `vetting.PublishQualificationVersion` | publisher (`qualifications:configure`) + approver qa_lead (`qualifications:approve`) | `version_id`, `approved_by` | §3.5 guards: rate card valid (`pay.GetRateCard(pay_subject, field_id, level, pay_location_group, at)`, `35` R-100), Standard version `live`/`scheduled`, band scheme published, 2–6 criteria with clauses, estimate range, approver ≠ publisher, `proctoring = none` unless D-72 allows | `published`; previous `superseded`; `qualifications.current_version_id`; **DR `QUAL-DEF/publish`** (2p); emit `vetting.qualification.published` | `VETTING.RATE_CARD_REQUIRED` (C1), `VETTING.STANDARD_VERSION_NOT_LIVE`, `VETTING.CRITERIA_INVALID`, `VETTING.SAME_PERSON_CANNOT_APPROVE` | `version_id` | A-13 |
| `vetting.RetireQualification` | qa_lead | `qualification_id`, `reasoning` | No open attempts started in the last `vetting.qualification_resume_days` | `retired`; results remain valid for linked engagements; **DR `QUAL-DEF/retire`**; emit `vetting.qualification.retired` | `VETTING.ATTEMPTS_IN_FLIGHT` | `qualification_id` | E-11 |
| `vetting.LinkQualificationToEngagement` / `UnlinkQualificationFromEngagement` | delivery_lead, supply_ops | `qualification_id`, `lab_org_id`, `engagement_id`, `accepted_band_code` | Engagement exists in that tenant (`labs.GetEngagementTerms`); band in scheme | Link row; refresh checklists of open applications to that engagement | `VETTING.ENGAGEMENT_NOT_FOUND` (404 cross-tenant) | (`qualification_id`, `engagement_id`) | L-05 (via 13), E-11 |
| `vetting.PublishScoreBandScheme` | data_owner (Research) + qa_lead approver | scheme fields | ≥ 2 bands, ranks unique; approver ≠ publisher | `published`; **DR `QUAL-DEF/band_scheme`**; never changes issued results | `VETTING.BAND_SCHEME_INVALID` | `version_id` | — |
| `vetting.StartQualificationAttempt` | practitioner | `qualification_id`, `application_id?`, `idempotency_key` | §3.3 guards: version published; counted attempts < `max_attempts`; cool-off passed; no open attempt; not restricted from `new_briefs` | Attempt `in_progress` (pinned version, `resume_by`); emit `vetting.qualification_attempt.started` (15 issues briefs) | `VETTING.QUALIFICATION_RETIRED`, `VETTING.ATTEMPTS_EXHAUSTED`, `VETTING.COOLOFF_ACTIVE` (with retake date), `VETTING.ATTEMPT_ALREADY_OPEN`, `VETTING.RESTRICTED` | `idempotency_key` | E-11, E-14 (retake) |
| `vetting.SubmitQualificationAttempt` | practitioner | `attempt_id`, `attestation_copy_sha256` | `in_progress`; every brief `submitted`, `set_aside` or `voided` (`work.GetQualificationRun`); attestation given (C16) | `submitted`; `StartClock('SLA-QUAL-RESULT')`; `result_due_on`; emit `vetting.qualification_attempt.submitted` | `VETTING.BRIEFS_OUTSTANDING`, `VETTING.ATTESTATION_REQUIRED` | `attempt_id` | E-12 (final screen) |
| `vetting.WithdrawQualificationAttempt` | practitioner | `attempt_id` | `in_progress` | `withdrawn`, `counts_toward_limit = false`; emit `vetting.qualification_attempt.withdrawn` (15 returns briefs, time paid) | `VETTING.INVALID_STATE` | `attempt_id` | E-11 |
| `vetting.ExpireQualificationAttempt` | system (`vetting.expire_qualification_attempts`) | `attempt_id` | `in_progress` and `now() > resume_by` | `expired`, not counted; emit `vetting.qualification_attempt.expired` | — | `attempt_id` | E-11 |
| `vetting.RecordQualificationGrade` | system (on `quality.review.approved`, `quality.challenge.decided` for a brief, `work.brief.voided`, `work.brief.reported`) | `attempt_id`, `brief_id`, `review_id?` | Brief belongs to the attempt; review purpose `qualification` | `qualification_brief_grades` row (`graded` or `excluded`); when all included briefs are graded: `graded`, `proposed_band_code` (§4.3), grader task | `VETTING.REWORK_ON_QUALIFICATION` (dead-letter, alert QA lead) | (`attempt_id`, `brief_id`, `review_id`) | — |
| `vetting.AssignQualificationGrader` | qa_lead; system (`vetting.grader_handover`) | `attempt_id`, `grader_id` | Grader is a Referee in the field (`app.is_referee_for`) or staff with `qualification_results:decide`; not conflicted | `grader_id`; audit | `VETTING.GRADER_NOT_FIELD_QUALIFIED`, `VETTING.ACTOR_EXCLUDED_BY_CONFLICT` | `lock_version` | A-02 (results queue) |
| `vetting.IssueQualificationResult` | grader: Referee practitioner in field, or staff `qualification_results:decide` | `attempt_id`, `criteria[{key, band_code, reason, evidence_submission_id, evidence_anchor, clause_id}]`, `summary`, `band_code`, `band_override_reason?` | `graded`; human actor (never `system`); one reason per criterion; override reason when band ≠ proposed; not conflicted | `qualification_results` + criteria; **DR `QUAL-RESULT/issue`** (snapshot = rendered E-14, route `challenge`); `StopClock`; `result_issued`; step update; emit `vetting.qualification_result.issued` | `VETTING.NOT_GRADED`, `VETTING.CRITERION_REASON_REQUIRED`, `VETTING.BAND_OVERRIDE_REASON_REQUIRED`, `VETTING.GRADER_NOT_FIELD_QUALIFIED`, `VETTING.ACTOR_EXCLUDED_BY_CONFLICT` | `attempt_id` + `cause` | W-05 (result form), A-03 |
| `vetting.ReviseQualificationResult` | system (on `quality.challenge.decided` with outcome `revised`/`overturned` and subject `qualification_result`; on `standing.appeal.decided` remedy for a result) | `result_id`, source `decision_record_id`, `new_band`, criteria changes | Source DR present; result is current | New result row (`cause = challenge_outcome` or `appeal_outcome`, `supersedes_result_id`), decision reference (`QUAL-RESULT/revise`) = the source Decision Record, 16's challenge decision or 18's appeal decision (no DR of its own, §4.7 step 1); emit `vetting.qualification_result.issued` | `VETTING.SOURCE_DR_REQUIRED` | source DR ID | E-14 |
| `vetting.ChooseScreeningFormat` (v1) | practitioner | `attempt_id`, `format`, `accommodation_requested?` | Attempt `in_progress`, conversation format; `ai_assisted` only with flag `vetting.ai_screening` (D-76) | Conversation `ready` (written, AI-assisted) or booking link (live person) | `VETTING.FORMAT_UNAVAILABLE` | `attempt_id` | E-13 |
| `vetting.ScheduleScreeningConversation` (v1) | system (Cal.com webhook) | `attempt_id`, `booking_ref`, `scheduled_at`, `interviewer_staff_id` | Signature valid; attempt `in_progress` | `booked`; emit `vetting.screening_conversation.booked` (22 reminders) | `VETTING.BOOKING_UNKNOWN` | `booking_ref` | E-13 |
| `vetting.StartScreeningConversation` / `CompleteScreeningConversation` (v1) | practitioner, interviewer; system (room events) | `conversation_id` | Device check passed; state machine §3.6 | LiveKit room token issued outside the transaction; on complete: files registered (`platform.RegisterUpload`, bucket `screening`), `recording_delete_on`, attempt `submitted` via `SubmitQualificationAttempt` | `VETTING.INVALID_STATE`, dependency | `conversation_id` + state | E-13 |
| `vetting.FlagScreeningConversation` / `ResolveScreeningFlag` (v1) | practitioner / vetting_reviewer | `conversation_id`, `flagged_reason` / resolution | `in_progress` / `flagged` | `flagged` → human review; accommodation switches format, nothing counted | — | `conversation_id` | E-13, A-03 |
| `vetting.CancelScreeningConversation` (v1) | practitioner; system (Cal.com cancel) | `conversation_id` | `booked` or `ready` | `cancelled`; no attempt counted | — | `conversation_id` | E-13 |
| `vetting.RevealScreeningRecording` (v1) | staff `screening:reveal_pii` | `conversation_id`, `purpose` | Recording not deleted | Stream through 26's decrypting route `platform.StreamDecryptedFile` (64 KiB chunks; the same `download` audit row as `IssueSignedUrl`), never a signed URL to the `age` ciphertext (`35` R-078); `platform.RecordAudit` with purpose | `VETTING.RECORDING_DELETED` | none (each reveal audited) | A-03 |
| `vetting.GenerateAiAssistSummary` | system (on `vetting.application.completed`); vetting_reviewer (regenerate) | `application_id` | Flag `vetting.ai_assist`; evidence bundle exists | Summary `queued`; enqueue job | `VETTING.AI_ASSIST_DISABLED` | (`application_id`, `input_digest_sha256`) | A-03 |
| `vetting.ApplyAiAssistSummary` | system (`vetting.generate_ai_summary`) | `summary_id`, claims, model, prompt version | `generating`; zod valid | Unsourced claims dropped; `ready` or `failed`; no domain event | `VETTING.AI_OUTPUT_INVALID` | `summary_id` | A-03 |
| `vetting.SetJurisdictionEligibility` | legal_approver (`eligibility:configure`) | `country_code`, `region_code?`, `eligibility`, `reason_category`, `expected_on?`, `public_note_key`, `waitlist_allowed`, `contracting_entity_ref?` | Reason required unless eligible; `sanctions` ⇒ `waitlist_allowed = false` | New `current` version, previous `superseded`; **DR `ELIGIBILITY/set`**; emit `vetting.jurisdiction.eligibility_changed` | `VETTING.ELIGIBILITY_REASON_REQUIRED` | (`country_code`, `region_code`, `version_no`) | M-13 (admin), S-11 |

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `vetting.GetApplyCard` | anonymous, practitioner | Target summary, checklist preview (step kinds, estimate ranges, paid/unpaid labels with rate from 17), decision window from the `SLA-APP-DECIDE` definition, agreement version link, eligibility prompt, closed state with M-19 link | Public (no personal data); signed-in variant marks reused steps | E-01, M-05, E-16 |
| `vetting.GetPendingApplicationIntent` | 11 (sync, `CreatePractitioner`) | Display name, LinkedIn URL, registry URL, target for an email hash | System only | — |
| `vetting.GetApplicationStatus` | practitioner (own); 22 (send conditions, S-25 facts); 18 (`GetStandingCentre` applicant variant) | Header (ref, target, decision-by date, overdue state, pauses), step groups with status, labels, reuse dates, waiting text, timeline from `application_events`, current decision (outcome, reason label, band, what would change, decider role and level per D-40, review route and deadline), panel membership state from 14 | Owner; system | E-05, E-39, S-25 |
| `vetting.ListApplications` | practitioner (own) | Applications with status and next step | Owner | E-05 (list), E-15 tile |
| `vetting.ListQualifications` | practitioner; 19 (sync, Record entries); anonymous (public subset) | Available, in progress, results (band, valid until, retake from), "used by N engagements", estimate, pay label | Owner for attempts and results; public for definitions | E-11, E-35 (via 19) |
| `vetting.GetQualification` | practitioner, anonymous | Version description, format, briefs, estimate, rate label, AI-tools policy, proctoring disclosure, attestation copy, D-09 answer text | Public (published) | E-11, E-12 intro |
| `vetting.GetQualificationRunSpec` | 15 (sync, `IssueQualificationBriefs`; public surface per `35` R-070) | Attempt state, pinned version, item pool, brief count, brief config version, rate snapshot ref, overrun cap, estimate, `resume_by` | System | E-12 |
| `vetting.GetQualificationResult` | practitioner (own); 22; 14 (`field_id`, `panel_id` and band for matching features, since the event payload has no `field_id`, `35` R-001; integration round 2); 16 (challenge window and subject facts); 19 (Record entry facts); staff `applications:read` (public surface per `35` R-070) | Outcome, band, field and panel, per-criterion bands with reasons, evidence anchors and clauses, partial grading note, decider role (D-40), DR ref, challenge deadline, retake date, pay line from `pay.GetStatement` | Owner; staff scoped; system | E-14, E-28, S-25 |
| `vetting.GetResultIssueForm` | grader (Referee or staff) | Attempt briefs, current grades per criterion, proposed band and method, threshold, template reasons | Assigned grader only (`grader_id`) | W-05 (result step), A-02 |
| `vetting.GetApplicantQueue` | vetting_reviewer, ts_lead, qa_lead (read) | Rows: ref, field, target, waiting days, decision-by, overdue, pauses (with DR links), blocked reason, assigned to, band; demand banner from `staffing.GetPanelCapacity`; filters; capacity-rule bulk drafts | Staff `applications:read` field-scoped | A-02 |
| `vetting.GetApplicantCase` | vetting_reviewer, ts_lead | Summary, profile and credentials (from 11, masked), results and screening, labelled AI summary, conflict exclusions, case notes, draft and preview, capacity snapshot, history | Staff `applications:read` field-scoped; transcript needs `screening:read`; recording needs reveal | A-03 |
| `vetting.GetVettingQueueCounts` | 25 (`ops.GetOpsHome`) | Counts and oldest age per queue: applicants, results to issue, second reviews, information pauses | Staff | A-01 |
| `vetting.GetScreeningConversation` (v1) | practitioner (own), interviewer | State, format, schedule, current question, accommodation, recording deletion date | Owner; assigned interviewer | E-13 |
| `vetting.CheckEligibility` | anonymous, practitioner; 11, 13, 14 (sync) | `eligible`/`not_yet`/`not_possible`, reason category label key, expected date, waitlist allowed, rule `version_no` | Public; increments `eligibility_check_counts` when called from a page | M-13, S-11, E-08, E-01 |
| `vetting.ListJurisdictionEligibility` | anonymous | Current rows grouped by status, with reasons and expected dates | Public | M-13 |
| `vetting.ExportPractitionerData(practitioner_id)` | 10 (`DataExportWorkflow`) | This module's `34` §9.4 parts: applications, steps and events, decisions with reasons, qualification attempts, grades and results with criterion reasons, AI-assist summaries about the practitioner, and screening transcripts and recordings still held (as an encrypted part, or a separate short-lived download through the decrypting route) (`35` R-125) | System | E-49 |

### 5.3 Events published

**Consumers columns follow `35` R-032 to R-035:** the consumer's §5.4 (`subscribers.ts`) is normative and this column is informational, regenerated from the subscriber registries; links with no handler in the consumer were struck and handlers the consumer runs were added. "(20)" means 20 reads a reporting view and does not subscribe (R-033). "22" means a notification type in 22's catalogue lists the event in `trigger_events` or `resolve_on_events` (R-034). 25's A-01 counts read `vetting.GetVettingQueueCounts` / `GetApplicantQueue`, not events (R-035).

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `vetting.application.started` | 1 | Application created | `application_id`, `ref`, `target_type`, `engagement_id?`, `panel_id`, `field_id`, `source`, `decision_window_business_days` | 22 (S-25.1, schedules S-25.2 and S-25.4), (20) `vetting.rv_applications` (`LG-TTFE` start) |
| `vetting.application.completed` | 1 | All required steps done or blocked | `application_id`, `panel_id`, `field_id`, `decision_due_on`, `blocked_reason?` | own (`GenerateAiAssistSummary`), 22 (resolves S-25.2) |
| `vetting.application.checklist_reopened` † | 1 | New required step after completion | `application_id`, `step_kind`, `checklist_version` | 22 (`vetting.checklist_reopened`, in-app action needed; integration round 2) |
| `vetting.application.information_requested` | 1 | Reviewer asked for one item | `application_id`, `vetting_decision_id`, `item_kind`, `respond_by` | 22 (action-needed notice, pinned) |
| `vetting.application.information_provided` † | 1 | Item provided | `application_id` | 22 (resolves `vetting.information_requested`) |
| `vetting.application.withdrawn` | 1 | Withdrawn | `application_id`, `by` (`practitioner`, `system`) | 15 (`VoidBrief` for open qualification briefs, time paid, `35` R-047), 22 (resolves schedules) |
| `vetting.application.decided` | 1 | Any issued decision except `need_info` | `application_id`, `vetting_decision_id`, `outcome`, `reason_code`, `band_code?`, `qualification_result_id?`, `panel_id`, `engagement_id?`, `field_id`, `cause`, `supersedes_decision_id?`, `remedy_id?`, `review_route`, `review_deadline_on?`; DR in envelope | 14 (`AdmitToPanel`, `WaitlistForPanel`), 18 (Standing event, review route, remedy fulfilment), 22 (S-25.6 decline only, rights-locked C4/C8; for `admit` and `waitlist` it only resolves the S-25.2/S-25.4 schedules; S-25.5 and S-25.7 come from 14's membership events, `35` R-036), (20) `vetting.rv_applications`, `rv_application_decisions` |
| `vetting.qualification.invited` † | 1 | Qualification step unlocked on a checklist | `application_id`, `qualification_id`, `estimate_min_seconds`, `estimate_max_seconds` | 22 (S-25.3; registered per `35` R-066) |
| `vetting.qualification.published` † | 1 | Version published | `qualification_id`, `version_id`, `field_id`, `format` | audit/analytics only |
| `vetting.qualification.retired` † | 1 | Qualification retired | `qualification_id` | 15 (`VoidBrief` for open qualification briefs, R-047) |
| `vetting.qualification_attempt.started` | 1 | Attempt opened | `attempt_id`, `qualification_version_id`, `application_id?`, `brief_count` | 15 (`IssueQualificationBriefs`) |
| `vetting.qualification_attempt.submitted` | 1 | Attempt submitted | `attempt_id`, `result_due_on` | 22 (`vetting.qualification_submitted`, confirmation with date) |
| `vetting.qualification_attempt.expired` † / `.withdrawn` † | 1 | Ended without result | `attempt_id`, `counts_toward_limit` | 15 (`VoidBrief`, return unsubmitted briefs, time paid, R-047), 22 (`vetting.qualification_ended`) |
| `vetting.qualification_result.issued` | 1 | Result issued or revised | `qualification_result_id`, `application_id` (null when the result is not tied to an application), `practitioner_id`, `qualification_id`, `outcome`, `band_code`, `supersedes_result_id` (null on a first result); DR in the envelope `decision_record_id`, no payload copy (`35` R-001; consumers read other facts through `GetQualificationResult`) | 19 (Record entry for `qualified`), 14 (matching features; reads `field_id` and `panel_id` through `GetQualificationResult`, integration round 2), 22 (`vetting.qualification_result`), own (step update, result revision) |
| `vetting.screening_conversation.booked` † / `.completed` † (v1) | 1 | Booking made / conversation done | `conversation_id`, `attempt_id`, `scheduled_at?`, `recording_delete_on?` | 22 (`vetting.screening_update`: confirmation and reminder, v1) |
| `vetting.jurisdiction.eligibility_changed` | 1 | New eligibility version | `country_code`, `region_code?`, `eligibility`, `previous_eligibility`, `waitlist_allowed`, `version_no` | 14 (country waitlist, matches), own (re-evaluate open applications) |

† Not in `03_domain_model.md` §3.3 at writing; `31` §3 is now the canonical registry and lists them (`35` R-031; §11 Q-3 resolved).

Struck per R-032 and R-035 (no handler in the consumer): 14 from `vetting.application.started` and `.withdrawn`; 25 from `vetting.application.completed`, `.information_provided` and `vetting.qualification_attempt.submitted` (A-01 reads queries); 15 from `vetting.qualification.published` (R-047); 23 from `vetting.qualification.published`, `.retired` and `vetting.jurisdiction.eligibility_changed` (pages read `ListQualifications` and `ListJurisdictionEligibility` at render); 13 from `vetting.jurisdiction.eligibility_changed`; 16 from `vetting.qualification_result.issued` (16 reads the challenge window through `GetQualificationResult`).

### 5.4 Events consumed

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `profile.practitioner.created` | 11 | `ConvertApplicationIntent` | Intent → application (§4.1) | Retry; idempotent on intent; dead letter alerts (applicant would see no application) |
| `profile.practitioner.closed` | 11 | `WithdrawApplication` for open applications; withdraw open attempts | §3.1 | Retry |
| `profile.cv.parsed`, `profile.profile.updated`, `profile.credential.added` / `.updated` / `.verified` / `.needs_attention` / `.unverifiable` / `.expired` / `.withdrawn`, `profile.identity_verification.passed` / `.failed` / `.manual_review_requested`, `profile.work_authorisation.declared`, `profile.background_check.required` / `.started` / `.declined` / `.completed` / `.expired` (v1) | 11 | `RefreshApplicationChecklist` | Step statuses (§3.2); `work_authorisation.declared` also re-evaluates `blocked_reason` | Retry; nightly refresh job corrects drift |
| `iam.contact_point.verified` | 10 | `RefreshApplicationChecklist` | Phone step `done` | Retry |
| `iam.account_deletion.completed` | 10 | `EraseApplicantTexts` | Registered eraser (`35` R-123): `platform.IsUnderLegalHold(practitioner)` first (held rows deferred with a `held` receipt, R-122); erase `vetting_texts`, free-text columns and screening files for the practitioner per D-08 (counts and hashes kept); `platform.RecordDeletionReceipt(kind = 'account_deletion', closure_id, module = 'vetting', status)` | Resumable; alert at deadline; a missing receipt keeps 10's closure in `erasing` |
| `labs.engagement.closed` | 13 | `OnTargetClosed` | Open applications to that engagement retarget to the field panel (`application_events(retargeted)`), never withdrawn silently | Retry |
| `labs.engagement.requirements_changed` | 13 | `RefreshApplicationChecklist` | Adds client-required steps (13 publishes it with `engagement_id`, `requirement_version_no`, `35` R-053) | Retry |
| `staffing.panel.intake_changed` | 14 | `ProposeCapacityWaitlist` (to `waitlist_only`/`closed`); discard rule drafts (to `open`) | §4.5 | Retry |
| `staffing.panel_membership.admitted` / `.waitlisted` | 14 | `RecordMembershipOutcome` | `application_events(panel_admitted or panel_waitlisted)`; E-05 and E-14 show the membership state | Retry |
| `work.brief.submitted` (purpose `qualification`) | 15 | `OnQualificationBriefSubmitted` | Attempt progress for E-11 ("3 of 5 submitted") | Retry |
| `work.brief.voided`, `work.brief.reported`, `work.brief.returned` (qualification) | 15 | `RecordQualificationGrade` (excluded) / progress | Exclusion; partial grading | Retry |
| `quality.review.approved` (purpose `qualification`) | 16 | `RecordQualificationGrade` | Grade row; maybe `graded` | Retry; missing review detail → retry with backoff |
| `quality.review.rework_requested` (qualification) | 16 | `RejectQualificationRework` | Invariant breach: dead-letter and alert QA lead (rework cap is 0) | Alert |
| `quality.challenge.decided` (subject `qualification_result`) | 16 | `ReviseQualificationResult` (`revised`, `overturned`); no-op for `upheld` (history only) | §4.7 | Retry; dead letter alerts (a revised band must not be lost) |
| `standing.appeal.decided` (subject `application_decision`) | 18 | `ApplyAppealOutcome` | §4.7; remedy ID copied to our event so 18 marks it fulfilled | Retry; dead letter → remedy `failed` in 18 |
| `platform.sla_clock.breached` | 26 | `MarkOverdue` | `is_overdue = true` on the application or attempt; E-05/E-14 show the honest overdue state | Retry |
| `platform.file.scanned` | 26 | `OnRequestedFileScanned` | Information-request uploads available to A-03 | Retry |

## 6. Permissions and RLS policies

### 6.1 Role × action matrix

Permissions introduced by this module: `applications:read`, `applications:assign`, `applications:decide`, `qualifications:configure`, `qualifications:approve`, `qualification_results:decide`, `score_bands:configure`, `screening:read`, `screening:conduct`, `screening:reveal_pii`, `ai_assist:read`, `eligibility:configure`. Staff permissions are field-scoped where the row has a `field_id` (`app.staff_can(permission, null, field_id)`); a Referee issues results through `app.is_referee_for(field_id)`. Conflict exclusions (`standing.ComputeConflictExclusions`, case type `application`) apply to every human decision.

| Action | anon | practitioner | referee (field) | vetting_reviewer | qa_lead | supply_ops | ts_lead | legal_approver | data_owner | support_agent | appeals_reviewer | system |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| StartApplicationIntent | ✓ | — | — | — | — | — | — | — | — | — | — | — |
| StartApplication, WithdrawApplication, ProvideRequestedInformation | — | own | own | — | — | — | — | — | — | — | — | ✓ (from intent, closure) |
| RefreshApplicationChecklist, MarkApplicationComplete | — | — | — | — | — | — | — | — | — | — | — | ✓ |
| AssignApplication | — | — | — | scoped | — | — | scoped | — | — | — | — | ✓ (handover) |
| AddCaseNote | — | — | — | scoped | scoped | — | scoped | — | — | — | — | — |
| RequestMoreInformation, DraftVettingDecision | — | — | — | scoped | — | — | scoped | — | — | — | — | — |
| DecideApplication (admit, waitlist; decline outside D-47 fields) | — | — | — | scoped | — | — | — | — | — | — | — | — |
| DecideApplication (decline in D-47 fields, or T&S-flagged) | — | — | — | 2p | — | — | 2p (T&S) | — | — | — | — | — |
| ApproveVettingDecision, ReturnVettingDecision | — | — | — | scoped (≠ preparer) | — | — | scoped (T&S) | — | — | — | — | — |
| ProposeCapacityWaitlist, ProposeEligibilityDecline, ProposeDecisionAfterResultRevision | — | — | — | — | — | — | — | — | — | — | — | ✓ (draft only) |
| ConfirmCapacityWaitlist | — | — | — | scoped | — | — | — | — | — | — | — | — |
| ApplyAppealOutcome | — | — | — | — | — | — | — | — | — | — | (decides in 18) | ✓ |
| Draft/PublishQualificationVersion, RetireQualification | — | — | — | — | 2p (approver) | ✓ (draft, publish) | — | — | — | — | — | — |
| LinkQualificationToEngagement | — | — | — | — | ✓ | ✓ | — | — | — | — | — | — |
| PublishScoreBandScheme | — | — | — | — | 2p (approver) | — | — | — | ✓ | — | — | — |
| Start/Submit/WithdrawQualificationAttempt | — | own | own | — | — | — | — | — | — | — | — | — |
| ExpireQualificationAttempt, RecordQualificationGrade, ReviseQualificationResult | — | — | — | — | — | — | — | — | — | — | — | ✓ |
| AssignQualificationGrader | — | — | — | — | scoped | — | — | — | — | — | — | ✓ (handover) |
| IssueQualificationResult | — | — | assigned grader | scoped (`qualification_results:decide`) | scoped | — | — | — | — | — | — | — |
| Screening: Choose/Start/Complete/Flag/Cancel (v1) | — | own | own | conduct (interviewer) | — | — | — | — | — | — | — | ✓ (webhooks) |
| RevealScreeningRecording (v1) | — | — | — | scoped (with purpose) | — | — | scoped | — | — | — | — | — |
| GenerateAiAssistSummary | — | — | — | scoped | — | — | — | — | — | — | — | ✓ |
| SetJurisdictionEligibility | — | — | — | — | — | — | — | ✓ | — | — | — | — |
| GetApplyCard, GetQualification, CheckEligibility, ListJurisdictionEligibility | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| GetApplicationStatus, ListApplications, GetQualificationResult | — | own | own | scoped | scoped | — | scoped | — | — | status only (masked) | case-linked | ✓ |
| GetApplicantQueue, GetApplicantCase | — | — | — | scoped | read | read (counts) | scoped | — | — | — | case-linked | — |
| GetResultIssueForm | — | — | assigned grader | scoped | scoped | — | — | — | — | — | — | — |
| GetQualificationRunSpec, GetPendingApplicationIntent, GetVettingQueueCounts, ExportPractitionerData | — | — | — | — | — | — | — | — | — | — | — | ✓ |

`appeals_reviewer` "case-linked" means read access only to the application and result that are the subject of an appeal assigned to them, through 18's case view (A-25). Lab actors have no access to any vetting table or query (L-09: labs never see screening or applicant data; C15).

### 6.2 RLS policies

Every table: `enable` and `force row level security`. Writer role `writer_vetting` gets `INSERT`/`UPDATE` on mutable tables and `INSERT` only on append-only tables (`application_events`, `qualification_brief_grades`, `qualification_results`, `qualification_result_criteria`, `vetting_decisions`, `jurisdiction_eligibility` with the status-only supersede trigger). `app_retention` gets `DELETE` on `application_intents`, `vetting_texts` (erase), `ai_assist_summaries` and `case_notes`. The Data API exposes no schema, so browsers never query `vetting` directly; server reads still go through RLS because `db.withActor` sets role and claims (`35` R-071). Every view is created `with (security_invoker = true, security_barrier = true)`; access views use the `<name>_v` suffix (`35` R-007).

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| application_intents | `application_intents__select__system` | select | app_system | `true` (no `authenticated` or `anon` policy: the form posts to a Server Action) |
| application_intents | `application_intents__insert__writer` | insert | writer_vetting | `true` |
| applications | `applications__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| applications | `applications__select__staff` | select | authenticated | `(select app.staff_can('applications:read', null, field_id))` |
| applications | `applications__insert__writer`, `__update__writer` | insert, update | writer_vetting | `true` |
| application_steps, application_events | `<table>__select__owner` | select | authenticated | `exists (select 1 from vetting.applications a where a.id = application_id and a.practitioner_id = (select app.practitioner_id()))` |
| application_steps, application_events | `<table>__select__staff` | select | authenticated | `exists (select 1 from vetting.applications a where a.id = application_id and (select app.staff_can('applications:read', null, a.field_id)))` |
| application_steps | `application_steps__insert__writer`, `__update__writer` | insert, update | writer_vetting | `true` |
| application_events | `application_events__insert__writer` | insert | writer_vetting | `true`; trigger `application_events__append_only` |
| qualifications, qualification_versions, score_band_schemes | `<table>__select__public` | select | anon, authenticated | `status in ('active','retired')` / `status in ('published','superseded')` |
| same | `<table>__select__staff` | select | authenticated | `(select app.staff_can('qualifications:configure'))` (drafts) |
| same | `<table>__insert__writer`, `__update__writer` | insert, update | writer_vetting | `true`; trigger `qualification_versions__immutable_after_publish` |
| qualification_engagements | `qualification_engagements__select__staff` | select | authenticated | `(select app.staff_can('qualifications:configure', lab_org_id))` |
| qualification_engagements | (no lab or public row policy) | — | — | Public "used by N engagements" comes from `vetting.qualification_usage_counts(qualification_id)` `security definer`, counts only |
| qualification_attempts | `qualification_attempts__select__owner` | select | authenticated | owner pattern |
| qualification_attempts | `qualification_attempts__select__staff` | select | authenticated | `(select app.staff_can('applications:read'))` joined to version field via `vetting.attempt_field_id(id)` |
| qualification_attempts | `qualification_attempts__select__grader` | select | authenticated | `grader_id = (select app.practitioner_id())` |
| qualification_attempts | `qualification_attempts__insert__writer`, `__update__writer` | insert, update | writer_vetting | `true` |
| qualification_brief_grades | `qualification_brief_grades__select__owner`, `__select__grader`, `__select__staff` | select | authenticated | owner via attempt; assigned grader via attempt; staff `applications:read` |
| qualification_brief_grades | `qualification_brief_grades__insert__writer` | insert | writer_vetting | `true`; trigger `qualification_brief_grades__append_only` |
| qualification_results, qualification_result_criteria | `<table>__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` (criteria via result) |
| same | `<table>__select__staff` | select | authenticated | `(select app.staff_can('applications:read'))` |
| same | `<table>__insert__writer` | insert | writer_vetting | `true`; triggers `qualification_results__append_only`, `qualification_result_criteria__append_only`; check `ck_qualification_results__no_system` |
| screening_conversations (v1) | `screening_conversations__select__owner` | select | authenticated | owner via attempt; `transcript_file_id`, `recording_file_id` excluded by column grant |
| screening_conversations | `screening_conversations__select__staff` | select | authenticated | `(select app.staff_can('screening:read'))`; recording access only through `RevealScreeningRecording` (signed URL, audited) |
| screening_conversations | `screening_conversations__insert__writer`, `__update__writer` | insert, update | writer_vetting | `true` |
| vetting_decision_drafts | `vetting_decision_drafts__select__staff` | select | authenticated | `exists (… applications a … (select app.staff_can('applications:read', null, a.field_id)))` |
| vetting_decision_drafts | `vetting_decision_drafts__insert__writer`, `__update__writer` | insert, update | writer_vetting | `true` |
| vetting_decisions | `vetting_decisions__select__owner` | select | authenticated | No direct policy; owner reads `vetting.my_decisions_v` (security invoker and barrier: no `decided_by`, no `second_approver_id`, role label only, D-40) |
| vetting_decisions | `vetting_decisions__select__staff` | select | authenticated | `(select app.staff_can('applications:read', null, field_id))` |
| vetting_decisions | `vetting_decisions__insert__writer` | insert | writer_vetting | `true`; trigger `vetting_decisions__append_only`; checks `ck_vetting_decisions__decline_route`, `ck_vetting_decisions__waitlist_change` |
| ai_assist_summaries | `ai_assist_summaries__select__staff` | select | authenticated | `(select app.staff_can('ai_assist:read', null, vetting.application_field_id(application_id)))`; `outcome_hint` revoked from `authenticated` by column grant |
| ai_assist_summaries | `ai_assist_summaries__insert__writer`, `__update__writer` | insert, update | writer_vetting | `true` |
| case_notes | `case_notes__select__staff` | select | authenticated | `(select app.staff_can('applications:read', null, vetting.application_field_id(application_id)))` and `deleted_at is null` |
| case_notes | `case_notes__insert__writer`, `__update__writer` | insert, update | writer_vetting | `true` |
| jurisdiction_eligibility | `jurisdiction_eligibility__select__public` | select | anon, authenticated | `status = 'current'` |
| jurisdiction_eligibility | `jurisdiction_eligibility__select__staff` | select | authenticated | `(select app.staff_can('eligibility:configure'))` (history) |
| jurisdiction_eligibility | `jurisdiction_eligibility__insert__writer` | insert | writer_vetting | `true`; trigger allows only `current → superseded` |
| eligibility_check_counts | `eligibility_check_counts__select__staff` | select | authenticated | `(select app.staff_can('eligibility:configure'))` |
| vetting_texts | `vetting_texts__select__via_view` | select | authenticated | No direct policy; read through `vetting.texts_owner_v` and `vetting.texts_staff_v` (security invoker and barrier views joining on hash to a row the caller can see) |
| vetting_texts | `vetting_texts__insert__writer` | insert | writer_vetting | `true`; `DELETE`/erase only by `app_retention` |
| all tables | `<table>__select__system` | select | app_system | `true` |

Example (decision visibility and append-only):

```sql
create policy vetting_decisions__select__staff on vetting.vetting_decisions
  for select to authenticated
  using ((select app.staff_can('applications:read', null, field_id)));

create view vetting.my_decisions_v with (security_invoker = true, security_barrier = true) as
  select d.id, d.application_id, d.outcome, d.reason_code, d.band_code,
         d.decided_by_role_label, d.review_route, d.review_deadline_on,
         d.reapply_available_on, d.decision_record_id, d.issued_at
  from vetting.vetting_decisions d
  where d.practitioner_id = (select app.practitioner_id());

create trigger vetting_decisions__append_only
  before update or delete on vetting.vetting_decisions
  for each row execute function platform.forbid_mutation();
```

## 7. Background jobs and schedules

Every schedule is a `platform.schedules` row declared in `jobs.ts` and run by 26's single Cron Trigger and dispatcher (ADR-0020, `35` R-140); each entry below is a dispatcher schedule, not its own trigger.

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `vetting.convert_intent` | `profile.practitioner.created` | intent `id` | `ConvertApplicationIntent` | Retry; dead letter alerts supply ops |
| `vetting.purge_application_intents` | cron `20 * * * *` | intent `id` | Hard-deletes intents past `expires_at` (`app_retention`) | Retry next hour |
| `vetting.refresh_checklists_nightly` | cron `5 5 * * *` | (`application_id`, date) | Re-runs `RefreshApplicationChecklist` for every open application (drift safety net) | Diff count > 1% alerts |
| `vetting.reconcile_application_clocks` | cron `25 4 * * *` | (`application_id`, date) | Every `under_review` application has a running `SLA-APP-DECIDE` clock; every `information_requested` one is paused with a DR; every `result_issued` attempt's clock stopped | Mismatch alerts the vetting lead; never auto-corrects a clock |
| `vetting.expire_qualification_attempts` | cron `10 * * * *` | `attempt_id` | `ExpireQualificationAttempt` for attempts past `resume_by` | Retry |
| `vetting.grader_handover` | cron `35 * * * *` | (`attempt_id`, `grader_id`) | Attempts `graded` without a result after `vetting.grader_handover_hours` → `AssignQualificationGrader` to a field Panel Lead or staff queue | Alert QA lead when no eligible grader |
| `vetting.generate_ai_summary` | `vetting.application.completed`; staff regenerate | (`application_id`, `input_digest_sha256`) | Builds the evidence bundle, calls `AiAssist.summarise`, then `ApplyAiAssistSummary` | One retry; then `failed`; spend metered (`02` row 29) |
| `vetting.propose_capacity_waitlist` | `staffing.panel.intake_changed` | (`application_id`, `intake_setting_id`) | `ProposeCapacityWaitlist` | Retry |
| `vetting.reevaluate_jurisdiction` | `vetting.jurisdiction.eligibility_changed` | (`application_id`, `version_no`) | Clears or sets `blocked_reason`; `ProposeEligibilityDecline` drafts | Retry |
| `vetting.delete_screening_recordings` (v1) | cron `40 3 * * *` | `conversation_id` | Deletes recordings with `recording_delete_on <= today` via `app_retention` after `platform.IsUnderLegalHold(object)` (`35` R-122); sets `recording_deleted_at`; deletion receipt | Missed deletion = A-27 C15 enforcement failure alert |
| `vetting.redact_decided_applications` | cron `50 3 * * *` | `application_id` | After `vetting.application_retention_days` (D-08; provisional 365 days for reasoning on non-admitted applicants, `35` R-132), and only when `platform.IsUnderLegalHold` is false: erases `vetting_texts` of reasoning and notes, transcript files, AI summaries; keeps counts, outcome, band, DR IDs | Resumable; alert at deadline − 2 days |
| `vetting.reconcile_screening_bookings` (v1) | cron `*/30 * * * *` | `booking_ref` | Reconciles Cal.com bookings with `screening_conversations` | Alert after 3 failures |

Parameters (`00` §12.3; commitment parameters in `ops.commitment_parameters`, others in `platform.config_parameters`):

| Parameter | Default | Used by |
|---|---|---|
| `C1.unpaid_step_max_seconds` | 120 (D-01 open: 120 or 300) | Checklist builder, `ck_application_steps__c1_paid` |
| `C10.challenge_window_days` | from 16 | `challenge_deadline_on` |
| `C15.screening_recording_retention_days` | 30, provisional (`is_provisional = true`, `35` R-132; D-08 sets the value) | `recording_delete_on` |
| `SLA-APP-DECIDE` business days | D-39 open (proposed 10) | Clock definition in 26 |
| `SLA-QUAL-RESULT` business days | D-39 open (proposed 5) | Clock definition in 26 |
| `vetting.intent_ttl_days` | 7 | Intents |
| `vetting.qualification_resume_days` | 7 | `resume_window_days` default |
| `vetting.grader_handover_hours` | 48 | Handover job |
| `vetting.second_reviewer_decline_fields` | medicine, law (D-47) | `requires_second_review` |
| `vetting.ai_summary_collapsed_first_n` | 5 (D-47 A/B) | A-03 |
| `vetting.information_response_days` | 14 | Reminders (22), A-02 flag |
| `vetting.reapply_cooloff_days` | D-61 open (proposed 90) | `reapply_available_on` |
| `vetting.bulk_confirm_max` | 50 | `ConfirmCapacityWaitlist` |
| `vetting.application_retention_days` | 365, provisional (`is_provisional = true`, E-49 "pending legal review", `35` R-132; D-08 sets the value) | Redaction job |
| Flags `vetting.ai_assist`, `vetting.ai_screening` (D-76), `vetting.screening_conversations` (v1) | off, off, off | §3.6, §3.7 |

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| Anthropic API (A-03 AI-assist summary) | out | `AiAssist` (`summarise(bundle) → AssistClaimsV1`), ADR-0012 | Evidence bundle of IDs and facts (no contact data, no identity documents); claims with evidence refs | Error or invalid output → `failed`, one retry; A-03 shows "No AI summary", decisions unaffected | No free tier; Opus 5.5 $4/$20 per M tokens; spend > $50/month → caching, Batches or a smaller model (`02` row 29) |
| Cal.com (E-13 live-person booking, v1) | out (embed) / in (webhook) | `Scheduling` (`bookingLink`, `handleWebhook`, `getBooking`) | Event type, slot, booking ref, cancellation | Down → written format offered; reconcile job | Free for individuals; round-robin across staff needs Teams (`02` row 26) |
| LiveKit Cloud (E-13 room, v1) | out | `ScreeningRoom` (`createRoom`, `issueToken`, `startRecording`, `stopRecording`, `handleWebhook`) | Room, tokens, recording file to our storage | Dropped connection → `interrupted`, resume at the same question; outage → written format, no penalty | 5,000 WebRTC min and 1,000 agent min per month free; > 80% for two months → paid plan (`02` row 30) |
| Cloudflare Turnstile | in | Server Action token check | Token | Fail → "try again" with the form kept in the browser | Free (`02` row 14) |
| 10 Identity & Access | in-process | `RequestSignIn` (called by the E-01 route), events | Email, sign-in; contact point verified | — | — |
| 11 Practitioner Profile | in-process queries + events | `GetReusableSteps`, `EvaluateCredentialRequirements`, `GetVerificationStatus`, `GetIdentitySummary`, `GetProfile`; we serve `CheckEligibility`, `GetPendingApplicationIntent` | Step facts, verification status | Query failure → checklist refresh retried; E-05 shows last known status with as-of | — |
| 13 Labs & Engagements | in-process | `labs.GetEngagementTerms`; events | Requirements, open/closed, Standard versions | Fail closed: application not started | — |
| 14 Panels & Staffing | in-process | sync `staffing.GetPanelCapacity`, `GetPanelOutlook`; events both ways | Capacity, outlook, membership outcome | Capacity unavailable → `DecideApplication(admit)` fails `dependency`; reviewer may still waitlist or decline | — |
| 15 Work Execution | in-process | we serve `GetQualificationRunSpec`; consume brief events; read `work.GetQualificationRun` | Briefs, submissions, voids | Pool exhausted → alert; attempt deadline extended | — |
| 16 Quality | in-process | `quality.GetReviewOutcomesForAttempt`; events | Criterion bands, challenge outcomes | Retry; result waits (clock keeps running) | — |
| 17 Pay | in-process | `pay.GetRateCard(pay_subject, field_id, level, pay_location_group, at)` (`35` R-100; `pay.GetRateTables` is the A-20 table view only), `pay.GetStatement` (E-14 pay line), `GetPublicPaySheet` (labels) | Rate labels; paid time for qualification and screening subjects | Publish blocked without a rate card (C1) | — |
| 18 Standing | in-process kernel | `RecordDecision`, `AttachEvidence`, `ComputeConflictExclusions`, `GetStandingStatus`; events | DRs (§5 families), exclusions, appeal outcomes | Kernel failure aborts the command | — |
| 22 Communications | events | S-25 templates from our events and `GetApplicationStatus` / `GetQualificationResult` facts | Notifications | Outbox retry; decline path is rights-locked | Resend 100/day free (`02` row 9) |
| 25 Ops, Trust & Safety | in-process | `ops.GetCommitmentStatus` (copy gates C1, C7, C8, C10), queue counts, T&S flag query | Gates, flags | Gate unknown → prelive copy | — |
| 26 Platform | in-process | SLA clocks, `RegisterUpload` (bucket `screening`, categories `screening_recording`, `qualification_answer`; screening objects `age`-encrypted before upload and read through `platform.StreamDecryptedFile`, `35` R-078), `IsUnderLegalHold`, `RecordDeletionReceipt`, `getParameter`, audit, flags | Clocks, files, params | — | Storage 1 GB on Free; recordings are the largest item → Pro trigger when screening launches (`02` row 7) |

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| E-01 | Start application | MVP | primary | `GetApplyCard`, `CheckEligibility` | `StartApplicationIntent` (anon), `StartApplication` (signed in) |
| E-05 | Application status (waiting room) | MVP | primary | `GetApplicationStatus`, `ListApplications`, 11 `GetReusableSteps`, 14 `GetPanelOutlook` | `ProvideRequestedInformation`, `WithdrawApplication` |
| E-11 | Qualification hub | MVP | primary | `ListQualifications`, `GetQualification` | `StartQualificationAttempt`, `WithdrawQualificationAttempt` |
| E-12 | Qualification brief (in workspace) | MVP | contributes (15 primary) | `GetQualification` (intro), `GetQualificationRunSpec` (15) | `SubmitQualificationAttempt` (final screen) |
| E-13 | Screening conversation | v1 | primary | `GetScreeningConversation` | `ChooseScreeningFormat`, `StartScreeningConversation`, `CompleteScreeningConversation`, `FlagScreeningConversation`, `CancelScreeningConversation` |
| E-14 | Qualification result | MVP | primary | `GetQualificationResult`, `GetApplicationStatus` (decision card) | `StartQualificationAttempt` (retake); challenge via 16 `SaveChallengeDraft`; appeal via 18 `SubmitAppeal` |
| A-02 | Applicant queue | MVP | primary | `GetApplicantQueue`, 14 `GetPanelCapacity` (demand banner) | `AssignApplication`, `ConfirmCapacityWaitlist`, `AssignQualificationGrader` |
| A-03 | Applicant review | MVP | primary | `GetApplicantCase`, 11 `GetProfile` / `GetVerificationStatus`, 18 `ComputeConflictExclusions` | `DraftVettingDecision`, `DecideApplication`, `ApproveVettingDecision`, `ReturnVettingDecision`, `RequestMoreInformation`, `AddCaseNote`, `GenerateAiAssistSummary`, `RevealScreeningRecording`, `IssueQualificationResult` (staff grader) |
| M-13 | Eligibility / "Can I work from…?" | MVP | primary | `CheckEligibility`, `ListJurisdictionEligibility` | — (notify-me goes to 14 `SubscribeToWaitlist`) |
| S-11 | Region not supported | MVP | primary | `CheckEligibility` | — (14 `SubscribeToWaitlist` where `waitlist_allowed`) |
| S-25 | Email set: application | MVP | contributes (22 primary) | `GetApplicationStatus`, `GetQualificationResult` | — |
| M-05 | Engagement listing (public) | MVP | contributes (apply card) | `GetApplyCard` | — |
| E-16 | Briefs board (signed-in) | MVP | contributes (Apply) | `GetApplyCard` | `StartApplication` |
| W-05 | Referee review mode | MVP | contributes (result step for qualification attempts) | `GetResultIssueForm` | `IssueQualificationResult` |
| A-01 | Ops home | MVP | contributes (queue counts) | `GetVettingQueueCounts` | — |
| E-28 | Challenge a review | MVP | contributes (scoped to a qualification result) | `GetQualificationResult` | — (16 owns the challenge) |
| E-08 | Work authorisation and tax residency | MVP | contributes (eligibility answer) | `CheckEligibility` | — |
| E-39 | Standing centre | MVP | contributes (applicant variant) | `GetApplicationStatus` | — |
| E-49 | Settings: privacy and data | MVP | contributes (data export includes applications, results, AI summaries and screening data about the practitioner; deletion dates, provisional until D-08) | `ExportPractitionerData` (`35` R-125) | — |

## 10. Invariants and edge cases

### 10.1 Invariants

Test IDs use the canonical `<owner>.<segments>` form (`vetting.…`, `work.…`, `platform.…`; ADR-0027, `35` R-146); the registry normalises the legacy `vet_`, `wrk_` and `plt_` spellings with a warning.

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| VET-1 | Every `vetting_decisions` and `qualification_results` row has a human decider (`staff` or Referee) and a DR; no system actor and no AI output can write either | Domain actor check; DB checks `ck_qualification_results__no_system`, not-null `decided_by` and `decision_record_id`; AI module has no writer grant | `vetting.c8_decision_requires_human_actor`, `vetting.c8_ai_summary_cannot_decide` |
| VET-2 | Declines carry reason, reasoning, what would change, band (when a result exists) and the appeal route with deadline | DB `ck_vetting_decisions__decline_route`; domain | `vetting.c8_decline_has_reason_band_and_change`, `vetting.c4_decline_has_review_route` |
| VET-3 | An admit is issued only when 14 reports `intake_status = open` and `places_remaining > 0` at commit time | Domain guard in the transaction; 14's row lock is the final word | `vetting.c7_admit_blocked_at_capacity`, `vetting.c7_no_forecast_waitlist_only` |
| VET-4 | No required, unpaid step exceeds the C1 threshold | DB `ck_application_steps__c1_paid`; builder fails closed | `vetting.c1_required_steps_over_threshold_paid` |
| VET-5 | A qualification version cannot be published without a rate card and becomes immutable once published | Domain guard; trigger `qualification_versions__immutable_after_publish` | `vetting.c1_qualification_requires_rate_card`, `vetting.qualification_version_immutable` |
| VET-6 | An attempt is graded and its result issued against the version pinned at start | FK + domain | `vetting.rule_lock_attempt_pinned_version` |
| VET-7 | A result's band differs from the proposed band only with a stored override reason | Domain; DB check (`band_code = proposed_band_code or band_override_reason_sha256 is not null`) | `vetting.band_override_requires_reason` |
| VET-8 | A revised result exists only with a source DR from 16 or 18 and supersedes exactly one result | DB `ck_qualification_results__revision_has_cause`; domain | `vetting.c10_result_revision_only_from_challenge_or_appeal` |
| VET-9 | Decisions, results, grades and application events are never updated or deleted | Triggers; no update/delete policies | `vetting.append_only_ledgers` |
| VET-10 | At most one active application per practitioner and target, and one open attempt per practitioner and qualification | Partial unique indexes | `vetting.one_active_application_per_target`, `vetting.one_open_attempt` |
| VET-11 | Every `under_review` application has a running `SLA-APP-DECIDE` clock; every pause has a DR | Clock commands from transitions; reconciliation job | `vetting.app_clock_consistency`, `platform.pause_requires_dr_and_allowed_reason` |
| VET-12 | Rules (capacity, eligibility) and remedies only draft; a human issues | `origin` drafts have no `prepared_by`; `DecideApplication` requires a human actor | `vetting.ap4_rule_drafts_only` |
| VET-13 | Second-review declines have two different, field-qualified, non-conflicted people | Domain; DB check `second_approver_id <> decided_by` | `vetting.d47_second_reviewer_distinct` |
| VET-14 | Screening recordings are deleted on or before `recording_delete_on`; no lab-facing query selects screening or applicant data | Job + receipt; read-model contract tests | `vetting.c15_recording_deleted_on_schedule`, `vetting.c15_screening_not_lab_visible` |
| VET-15 | Qualification answers are never exported or used as gold items while D-09 is undecided | 15 `GetVerdictExport` filter; 16 `AddGoldCandidate` guard; 12 exposes no export query | `work.c15_qualification_items_not_exportable`, `vetting.c15_answers_not_training_data` |
| VET-16 | One `current` eligibility row per country and region | Partial unique index; supersede trigger | `vetting.one_current_eligibility` |
| VET-17 | The practitioner never sees a decider's name for vetting decisions, only role, level and field (D-40) | `my_decisions_v` column list | `vetting.d40_decider_role_only` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| Applicant submits E-01 with an email that already has an account | Intent saved; sign-in link sent; intent attaches on sign-in | E-01 |
| Panel fills between page load and submit | `VETTING.TARGET_CLOSED`; card offers M-19 notify with the published expected wait | E-01, C7 |
| Engagement closes while the application is open | Application retargets to the field panel with an event and a note; never withdrawn silently | E-05 |
| Client adds a required background check after completion | Checklist reopens, clock paused with a DR (`requirements_changed`); elapsed time still counts | E-05, Ops §0.4 |
| Credential cannot be verified | Step done with `blocked_reason`; application goes to a person who decides with reasons; never auto-declined | A-03, C8 |
| Applicant's residence becomes `not_possible` mid-review | Eligibility-rule decline drafted; a reviewer decides; sanctions wording per D-15 | S-11, D-15 |
| Capacity reaches zero between preview and decide | `VETTING.PANEL_AT_CAPACITY`; reviewer chooses waitlist; if the race happens after commit, 14 waitlists and 22 sends the in-line message only | A-03, C7, 14 Q-1 |
| No forecast for the panel | Intake not `open`; only waitlist or decline are possible | X9, C7 |
| Reviewer disagrees with the AI summary | Reviewer decides; disagreement measured after decision for the D-47 A/B | A-03, D-47 |
| Grader knows the applicant | Conflict exclusion; `AssignQualificationGrader` to another field Referee | W-05, C10 |
| No field Referee available to issue a result | Handover to a Panel Lead or staff grader after `vetting.grader_handover_hours`; clock keeps running | E-14 |
| Qualification brief reported broken | Brief excluded; result says "partially graded"; time paid | E-12, E-14 |
| 16 requests rework on a qualification brief | Dead-letter and alert: rework cap is 0 for qualifications | §5.4 |
| Attempt not finished within 7 days | Expired, not counted, time paid; can start again without waiting for cool-off | E-11 |
| Applicant runs out of attempts | `VETTING.ATTEMPTS_EXHAUSTED` with the reapply date if any; application can still be decided on other evidence | E-11, D-61 |
| Challenge raises the band above threshold after a decline | New result; a draft decision for a human (`result_revision`); never automatic | E-14, C8, C10 |
| Appeal overturns a decline but the panel is full | Remedy is a front-of-order waitlist place (14), stated in the appeal outcome | E-14, C4, C7 |
| Optional qualification without an application | Paid (D-36 recommendation); result valid per `valid_for_days` | E-11, D-36 |
| Screening interrupted by connection loss | Resume at the same question; time preserved; no penalty | E-13 |
| Applicant reports an inappropriate screening question | `flagged`; human review before grading; format switch without penalty | E-13 |
| Practitioner also holds a staff grant | Conflict exclusion blocks any decision on their own application | `00` §5.1 |
| Practitioner deletes their account during review | Application withdrawn; texts erased per D-08 unless a legal hold applies (then a `held` receipt); DR IDs and counts kept; 12 reports its deletion receipt for the closure (`35` R-122, R-123) | E-49, D-08 |
| Information request unanswered | Clock stays paused (DR visible on A-02); reminders; never auto-declined; reviewer may decide with a reason after `vetting.information_response_days` | A-02 |

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-1 | Which event drives the admission and in-line messages: `vetting.application.decided` (as `22_communications.md` maps S-25.5 and S-25.7) or 14's membership events (as `14_panels_matching.md` Q-1 proposes)? | `03` §3.3, §3.5, S-25, C7 | 14's `staffing.panel_membership.admitted` / `.waitlisted`, so a capacity race never sends "admitted" then "waitlisted". 22 keeps `vetting.application.decided` for declines (S-25.6) and capacity waitlists confirmed in 12. Update 22's consumer table. **Resolved by `35` R-036**: S-25.5 on `staffing.panel_membership.admitted`, S-25.7 on `.waitlisted` (including waitlists confirmed in 12, which reach 14 first); `vetting.application.decided` triggers only S-25.6 and resolves the S-25.2/S-25.4 schedules | Yes |
| Q-2 | Reason-code families `APP-ADMIT`, `APP-WAITLIST`, `APP-INFO`, `QUAL-RESULT`, `QUAL-DEF`, `ELIGIBILITY` are not in 18's `reason_codes.family` check (only `APP-DECLINE` and `CLOCK` exist) | `18_standing_appeals.md` §2.2, A §0.6 | Add them to 18's family list and seed codes before go-live. **Resolved by `35` R-112**: seeded table `standing.reason_code_families` with `APP` (admit, waitlist, decline, request_info), `QUAL-RESULT`, `QUAL-DEF`, `ELIGIBILITY`, `CLOCK` | Yes |
| Q-3 | Events added beyond `03` §3.3 (marked † in §5.3) and the consumed `labs.engagement.requirements_changed` (not yet in 13) | `03` §3.3, `31_*` | Add to `03` and the merged catalogue; 13 to publish requirement changes or 12 polls `GetEngagementTerms` nightly. **Resolved by `35` R-031** (`31` §3 is the registry) **and R-053** (13 publishes `labs.engagement.requirements_changed`) | No |
| Q-4 | `pay.GetRateCard` does not exist in 17; 15 gets rate snapshots through `GetQualificationRunSpec` | `17_pay_payouts.md` §5.2, C1 | 17 adds `pay.GetRateCard(pay_subject, field, level, country_group)`; until then publish validates through `pay.GetRateTables`. **Resolved by `35` R-100**: `pay.GetRateCard(pay_subject, field_id, level, pay_location_group, at)`; `GetRateTables` is the A-20 view only | Yes (publish guard) |
| Q-5 | C1 threshold and identity time | D-01 | Snapshot whatever D-01 decides in `c1_threshold_seconds`; labels render from the parameter. Default adopted per `35` R-166 (D-01) | Yes |
| Q-6 | Applicant decision and result SLA days | D-39 | 10 business days to decide (placeholder), 5 for results; show the SLA as a date, not a number, before volume (E-05). Default adopted per `35` R-166 (D-39) | Yes |
| Q-7 | Score-band scheme, small-n display, band expiry, reapply cool-down | D-61, D-36 | Four-band scheme (Below standard · Approaching · Meets · Exceeds) with per-criterion bands; bands do not expire unless a client sets `valid_for_days`; reapply after 90 days. Default adopted per `35` R-166 (D-61) | Yes |
| Q-8 | May qualification answers become reference verdicts or gold items? | D-09, C15 | "Never" until Legal decides; the E-12 intro copy renders the decided text. Default adopted per `35` R-166 (D-09) | Yes |
| Q-9 | Account creation at E-01 submit or after confirmation | D-13 | Intent table supports both; default "after confirmation". Default adopted per `35` R-166 (D-13) | Yes |
| Q-10 | Retention of evidence on applicants not admitted, transcripts and screening recordings | D-08, C15 | 365 days for reasoning, 30 days for recordings; values from parameters; E-49 shows dates. **Resolved by `35` R-132**: built as provisional policies (`is_provisional = true`, E-49 says "pending legal review"); default adopted per R-166 (D-08 sets the values) | Yes |
| Q-11 | Jurisdictions and sub-national rules at MVP; sanctions wording | D-02, D-15 | Country rows at MVP; sub-national rows only for sanctioned regions; S-11 wording from Legal. Default adopted per `35` R-166 (D-02, D-15) | Yes |
| Q-12 | Decider naming on E-14 and S-25 | D-40 | Role, level and field; no names for vetting decisions. Default adopted per `35` R-166 (D-40) | Yes |
| Q-13 | Second reviewer fields and AI summary default | D-47 | Medicine and law at MVP; A/B the collapsed default, measured by overturn rate | No |
| Q-14 | AI-assisted screening format | D-76 | Launch person + written; AI-assisted behind a flag after a score-parity audit | No (v1) |
| Q-15 | Proctored qualifications for client-provided item sets | D-72 | `proctoring = none` at MVP; publish guard rejects `client_required_disclosed` until D-72 says otherwise | No |
| Q-16 | Region-request counts on the Ledger | D-64 | Keep `eligibility_check_counts` from day one; publish in v1 if D-64 says so | No (v1) |
| Q-17 | Should a waitlist decision be appealable? It is a held-back outcome but not a decline | C4, D-50 | Yes: route `appeal` on the DR; reason "panel capacity" appeals are decided on whether capacity was applied correctly. **Resolved by `35` R-165** (accepted as proposed) | No |
| Q-18 | Who issues qualification results when the grader is a practitioner Referee: is that Referee's time paid as review time? | C1, `16_quality.md`, `17_pay_payouts.md` | Yes: 15 opens a Referee work session for the result step, priced by 17 as `review_time`. **Resolved by `35` R-038**: qualification grading is a review of a qualification submission, so 15's `OpenReviewSession` on `quality.review.started` covers it and 17 accrues `review_time` from `work.work_session.closed` | No |
