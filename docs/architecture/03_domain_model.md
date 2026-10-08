# 03 · Domain model and bounded contexts

*Principal architecture · 8 October 2026 · Status: baseline v1 · Reads with: `00_conventions.md` (how), `01_system_overview.md` (why), module docs `10_*`–`26_*` (detail)*

This document fixes **the module list, what each module owns, how modules talk, the canonical vocabulary, and the global entity map**. Module documents (`10_*`–`26_*`) must not contradict it; when one needs to, it raises an open question here first.

Conventions used below (defined in `00_conventions.md`): schema = Postgres schema owned by the module; events are named `<schema>.<aggregate>.<past_tense_verb>`; commands are `VerbNoun`; queries are `GetX` / `ListX`. Page IDs are blueprint IDs; D-xx are decision-register rows; C-xx are playbook commitments.

---

## 1. Module catalogue

| # | Module | Code | Schema / event prefix | Responsibility in one line | Doc |
|---|---|---|---|---|---|
| 10 | Identity & Access | IAM | `iam` | Who the actor is and what they may do: sign-in, MFA, lab memberships and roles, staff grants, API keys, account closure | `10_identity_access.md` |
| 11 | Practitioner Profile & Credentials | PRF | `profile` | The practitioner's professional identity: profile, fields, credentials and their verification, identity/work-authorisation checks, availability, pseudonyms, expertise taxonomy | `11_practitioner_profile.md` |
| 12 | Vetting & Qualification | VET | `vetting` | Applications, paid qualifications, screening, human admission decisions with score bands, jurisdiction eligibility | `12_vetting_qualification.md` |
| 13 | Lab Accounts & Engagements | LAB | `labs` | Lab tenants, leads, projects and phases, SOWs, Standards and releases, training modules, workflows, engagements and public listings, engagement notices, lab billing | `13_labs_engagements.md` |
| 14 | Panels, Matching & Staffing | STF | `staffing` | Field panels and Work-First Intake, waitlists, panel specs, matching, offers, placements (locked terms), onboarding, ending notices and wind-down, referrals | `14_panels_matching.md` |
| 15 | Work Execution | WRK | `work` | Items and brief queues, briefs, drafts and submissions, the Work log, time corrections, skips, problem reports, training progress | `15_work_execution.md` |
| 16 | Quality | QUA | `quality` | Referee review, issues, challenges, Referee qualification, reference verdicts (gold), calibration, pilots, agreement metrics, item verdicts, authenticity, lab issues | `16_quality.md` |
| 17 | Pay & Payouts | PAY | `pay` | Rate methods and rate cards, pay lines, cycles, holds, disputes, pay runs, payouts, statements, late compensation, payout methods and tax | `17_pay_payouts.md` |
| 18 | Standing & Appeals | STD | `standing` | Decision Records and evidence (the accountability ledger), reason codes, account reviews, restrictions, appeals and outcomes, Standing history and status | `18_standing_appeals.md` |
| 19 | Practice Record & Levels | REC | `record` | Record entries and descriptions, sharing and verification, reference letters, the level ladder and promotions | `19_practice_record.md` |
| 20 | Open Ledger | LED | `ledger` | Metric definitions, computed figures, quarterly freeze and publication, restatements, project ledgers | `20_open_ledger.md` |
| 21 | Delivery & Datasets | DLV | `delivery` | Delivery destinations, batches, manifests and checksums, datasheets, lab acceptance | `21_delivery_datasets.md` |
| 22 | Communications | COM | `comms` | Templates and versions, email/in-app/SMS/push messages, preferences, notification centre, outbound webhooks | `22_communications.md` |
| 23 | Content & Benchmarks | CNT | `content` | CMS pages and articles, legal documents, copy gating, consents, benchmarks and research, diligence library, press and document requests, Open Floor (v2) | `23_content_benchmarks.md` |
| 24 | Support | SUP | `support` | Tickets and threads, contact routes with SLAs, lab account teams, Practitioner Advocate, privacy requests intake | `24_support.md` |
| 25 | Ops, Trust & Safety | OTS | `ops` | T&S signals and cases, fraud findings, Protected Assignments welfare and exposure caps, the Commitment Register and its parameters, ops queue overview, moderation (v2) | `25_ops_trust_safety.md` |
| 26 | Platform | PLT | `platform` | Outbox and consumer receipts, jobs, audit log, files, SLA clocks and calendars, retention, search, analytics, feature flags, config, reference data, inbound webhook inbox | `26_platform.md` |

**Changes from the brief's module list.** None to the numbering. Three placements are worth stating because they could have gone elsewhere: *lab billing* lives in 13 (receivables follow the SOW; extract to its own module if self-serve billing arrives in v2); *referrals and the pre-account panel waitlist* live in 14 (they are supply intake); *levels* live in 19 (the ladder is part of the Record and C18 says levels change only through C4, which 19 enforces with 18). *Identity, phone and credential verification* sit in 11 rather than 12 because their results are reused across applications ("Done for a previous application on 12 Sep", E-05).

---

## 2. Context map

### 2.1 Relationship types used

| Code | Relationship | Meaning here |
|---|---|---|
| OHS | Open Host Service | Upstream publishes a stable public API (commands/queries) for many consumers |
| PL | Published Language | Upstream publishes versioned event schemas or reporting views |
| C/S | Customer / Supplier | Downstream's needs shape upstream's API; both evolve together |
| CF | Conformist | Downstream adopts upstream's model as is |
| ACL | Anticorruption Layer | Downstream translates an external or foreign model into its own |
| SK | Shared Kernel | A small, jointly owned model (platform primitives) every module uses |

### 2.2 Core value stream

```mermaid
flowchart LR
  PRF["11 Profile and Credentials"]
  VET["12 Vetting and Qualification"]
  STF["14 Panels, Matching and Staffing"]
  LAB["13 Lab Accounts and Engagements"]
  WRK["15 Work Execution"]
  QUA["16 Quality"]
  PAY["17 Pay and Payouts"]
  DLV["21 Delivery and Datasets"]
  REC["19 Practice Record and Levels"]

  PRF -->|"C/S · verification status, pool"| VET
  PRF -->|"C/S · availability, pseudonyms"| STF
  VET -->|"C/S · application decided"| STF
  LAB -->|"C/S · engagements, terms"| STF
  LAB -->|"C/S · Standard versions, workflow, items config"| WRK
  LAB -->|"C/S · review policy, clauses"| QUA
  LAB -->|"C/S · SOW schedule"| DLV
  STF -->|"C/S · placements"| WRK
  STF -->|"C/S · locked rates, endings"| PAY
  STF -->|"PL · placement ended"| REC
  WRK -->|"C/S · submissions"| QUA
  WRK -->|"C/S · Work log time"| PAY
  QUA -->|"PL · accepted, overturned"| PAY
  QUA -->|"PL · item verdicts"| DLV
  QUA -->|"PL · review outcomes"| REC
  QUA -->|"C/S · grades, challenges"| VET
  VET -->|"PL · qualification results"| REC
```

### 2.3 Accountability and governance

```mermaid
flowchart LR
  STD["18 Standing and Appeals<br/>Decision Records · evidence · reviews · appeals"]
  OTS["25 Ops, Trust and Safety<br/>cases · welfare · Commitment Register"]
  IAM["10 Identity and Access"]
  PLT["26 Platform<br/>outbox · audit · files · SLA clocks · config"]
  DEC["Deciding modules<br/>12 · 13 · 14 · 16 · 17 · 19 · 10"]
  WRK["15 Work Execution"]
  PAY["17 Pay and Payouts"]
  REC["19 Practice Record"]
  STF["14 Staffing"]
  CNT["23 Content"]
  QUA["16 Quality"]

  DEC -->|"OHS · RecordDecision, AttachEvidence"| STD
  OTS -->|"C/S · restriction approved"| STD
  QUA -->|"C/S · authenticity finding"| OTS
  STD -->|"PL · restriction imposed, lifted"| WRK
  STD -->|"PL · restriction imposed, lifted"| STF
  STD -->|"PL · appeal decided, remedies"| PAY
  STD -->|"PL · appeal decided, remedies"| REC
  STD -->|"PL · status changed"| IAM
  OTS -->|"PL · exposure cap, step-away"| WRK
  OTS -->|"OHS · commitment status"| CNT
  IAM -->|"OHS · actor, permissions"| DEC
  PLT -->|"SK"| DEC
  PLT -->|"SK"| STD
```

### 2.4 Publishing, communications and support

```mermaid
flowchart LR
  ALL["All domain modules"]
  LED["20 Open Ledger"]
  COM["22 Communications"]
  CNT["23 Content and Benchmarks"]
  SUP["24 Support"]
  OTS["25 Commitment Register"]
  WEB["Marketing, app, lab and ops pages"]

  ALL -->|"PL · reporting views"| LED
  ALL -->|"PL · domain events, CF downstream"| COM
  LED -->|"OHS · Ledger figures"| WEB
  LED -->|"OHS · Ledger figures"| CNT
  OTS -->|"OHS · claimability"| CNT
  CNT -->|"OHS · articles"| SUP
  ALL -->|"OHS · linked context"| SUP
  COM -->|"PL · delivery status"| SUP
```

### 2.5 External systems

| External system | Module | Relationship | Notes |
|---|---|---|---|
| Supabase Auth | 10 | CF | We adopt its user, session and factor model; our `iam.users` mirrors `auth.users` 1:1 |
| Lab identity providers (SAML/OIDC/SCIM) | 10 | ACL | Assertions mapped to lab memberships and roles; paid trigger in `02` |
| Identity verification provider | 11 | ACL | Vendor statuses mapped to `identity_verifications.status`; raw payload kept in `platform.webhook_inbox` |
| Credential registries | 11 | ACL | Registry responses snapshotted as evidence files with hash and timestamp (A-04) |
| Background check provider | 11 | ACL | v1 |
| Payouts provider | 17 | ACL | Transfers, returns, tax forms mapped to payout attempts; tokens only |
| Lab payment collection | 13 | ACL | Invoice status |
| Resend and SMS/push providers | 22 | ACL | Delivery statuses mapped to `message_deliveries` |
| Lab buckets, webhook receivers, SIEM | 21, 22, 26 | ACL / OHS | We publish the delivery schema and webhook event catalogue (PL) |
| LLM provider | 12, 24 | ACL | Output stored as labelled, sourced artefacts; never a decision |
| Timestamping service | 18 | ACL | Daily chain-root receipt stored with the day |

### 2.6 Module dependency rules

1. A module reads another module's data only through that module's **queries** (in-process calls through the module's public surface, resolved via a query registry so modules never import each other in a cycle) or **reporting views** (for 20 Open Ledger and analytics). It never selects from another schema's tables directly.
2. Queries may be called in any direction and inside the caller's transaction (they are read-only). Listed per module as "sync calls" where a command depends on one (e.g. 14 reads 17's `CalculateWindDown`, 12 reads 14's `GetPanelCapacity`, 10 reads 17's `GetPayOwed`).
3. A module never calls another module's command synchronously, with one exception: the **kernel commands**, which must be atomic with the caller's decision and run inside the caller's transaction as `security definer` functions:
   - 18 Standing: `RecordDecision`, `AttachEvidence`, `OpenAccountReview`, `ImposeRestriction`, `LiftRestriction`;
   - 26 Platform: outbox append, `RecordAudit`, SLA clock commands, `RegisterUpload`, idempotency keys.
   These are the only cross-schema writes (`00_conventions.md` §2).
4. Every other cross-module state change is event-driven through the outbox: the producer commits, the consumer reacts in its own transaction.
5. Kernel commands themselves call only 26 (and 18's own tables), so the synchronous command graph is acyclic.

---

## 3. Modules

Each subsection lists: responsibility; owned entities (detailed columns are in the module doc); public commands and queries; events published and consumed; pages served (**primary** owner of the page's state, then *contributing* modules); upstream and downstream.

### 3.1 Module 10 · Identity & Access (`iam`)

**Responsibility.** Authenticate every actor; resolve them to an actor context (practitioner, lab member, staff, system, API key); answer "may this actor do this here?"; manage lab memberships, staff grants, API keys, MFA policy, account closure and data export. It owns *access*, not professional identity (11) or decisions about Standing (18).

| Entity | Notes |
|---|---|
| `users` | 1:1 with `auth.users`; actor kinds held, locale, time zone, status (`active`, `limited`, `deletion_scheduled`, `deleted`) |
| `contact_points` | Emails and phone numbers with verification time and channel (E-09); phone never used for auth (D-52) |
| `lab_memberships` | User × lab org × role × project scope; status `invited`, `active`, `suspended` |
| `lab_invitations` | Time-limited invites; guest links (L-03 external signer) |
| `sso_connections` | Per lab org: protocol, domain verification, enforced flag (paid trigger) |
| `staff_members` | Staff profile, team, field qualifications, `is_external` (independent reviewers, auditor) |
| `roles`, `role_permissions` | Catalogue of lab and staff roles and permission verbs |
| `access_grants` | Staff × role × client scope × field scope × expiry; append-only history of grant/revoke |
| `access_requests`, `access_reviews` | Request/approve workflow; quarterly confirmations (A-29) |
| `api_keys` | Lab org, hashed secret, scopes, project restriction, expiry (required), IP allowlist, last used |
| `account_closures` | Scheduled deletions with cooling-off (D-23), blocked-by-pay-owed state (E-51) |
| `data_export_requests` | E-49 exports, 48 h promise, 7-day download link |

- **Commands:** `RequestSignIn`, `CompleteSignIn` (creates the user on first link click, S-01), `EnrollMfaFactor`, `RemoveMfaFactor`, `RevokeSession`, `RevokeOtherSessions`, `InviteLabMember`, `AcceptLabInvitation`, `ChangeLabMemberRole`, `SuspendLabMember`, `ConfigureSso`, `CreateApiKey`, `RotateApiKey`, `RevokeApiKey`, `RequestStaffAccess`, `GrantStaffAccess` (two-person above "read"), `RevokeStaffAccess`, `InvokeBreakGlass`, `VerifyContactPoint`, `RequestDataExport`, `ScheduleAccountDeletion`, `CancelAccountDeletion`, `ExecuteAccountDeletion` (system).
- **Queries:** `GetActorContext`, `CheckPermission`, `ListSessions`, `ListLabMembers`, `ListApiKeys`, `ListStaffGrants`, `GetAccountClosureStatus`, `GetSecurityEvents`.
- **Publishes:** `iam.user.created`, `iam.mfa_factor.enrolled`, `iam.mfa_factor.removed`, `iam.lab_member.invited`, `iam.lab_member.joined`, `iam.lab_member.role_changed`, `iam.lab_member.suspended`, `iam.api_key.created`, `iam.api_key.revoked`, `iam.staff_access.granted`, `iam.staff_access.revoked`, `iam.staff_access.expired`, `iam.break_glass.invoked`, `iam.contact_point.verified`, `iam.data_export.ready`, `iam.account_deletion.scheduled`, `iam.account_deletion.cancelled`, `iam.account_deletion.completed`.
- **Consumes:** `labs.lab_org.created` (first admin invite), `standing.status.changed` (limited-access shell flag), `pay.balance.settled` (unblock scheduled deletion).
- **Sync calls:** `pay.GetPayOwed` before `ScheduleAccountDeletion` (C5 closure guard).
- **Pages:** primary S-01, S-02, S-03, S-04, S-05, S-10, E-09, E-49, E-50, E-51, L-17, L-21, A-29. *Contributes:* every authenticated page (actor context).
- **Upstream:** Supabase Auth (CF), lab IdPs (ACL), 26. **Downstream:** every module (OHS).

### 3.2 Module 11 · Practitioner Profile & Credentials (`profile`)

**Responsibility.** Hold the practitioner's professional identity and the verifications that are reused across applications: CV-derived profile, fields and years, credentials and how each was verified against a primary record (C16), identity verification, work authorisation and tax residency declaration, background checks (v1), availability and private minimum rate, "looking for work" snooze, per-audience pseudonyms, and the shared expertise taxonomy (D-46).

| Entity | Notes |
|---|---|
| `practitioners` | Aggregate root; `user_id`, handle, professional name (D-69), status `active`, `closed` |
| `practitioner_identities` | Legal name, country of residence, date of birth only if a provider requires it; the PII table (erasable) |
| `cv_documents` | Uploaded file ref, parse status, parser version; no training use (C15) |
| `experience_entries`, `education_entries` | Parsed then confirmed by the practitioner |
| `practitioner_fields` | Field / sub-field, years in practice (computed or declared, D-69), current practice flag |
| `credentials` | Claim: type, issuer, jurisdiction, number (encrypted), dates, status `submitted`, `checking`, `verified`, `needs_attention`, `unverifiable`, `expired` |
| `credential_verifications` | Append-only attempts: method (`registry_api`, `registry_manual`, `issuer_email`, `document_review`), result, evidence file, verified by, registry timestamp |
| `identity_verifications` | Provider session, status, result, document country, biometric retention date (D-08) |
| `work_authorisations` | Country of residence, tax residency, right-to-work declaration (D-02), status |
| `background_checks` | v1: consent, provider ref, result `clear` / `review`, reuse policy (D-20) |
| `availability` | Hours/week, time zone, start date; private minimum rate (money); looking-for-work snooze until |
| `pseudonyms` | Practitioner × audience scope (lab org, or `referee` network) → stable code (`P-7Q2K`, `RF-…`) |
| `fields`, `credential_types`, `registries`, `languages` | Taxonomy and registry coverage (A-04 coverage tab); reference data published to other modules |

- **Commands:** `CreatePractitioner`, `ImportCv`, `ConfirmParsedProfile`, `UpdateProfile`, `SetFields`, `AddCredential`, `UpdateCredential` (re-verification), `RecordCredentialVerification` (staff or registry job), `ExpireCredential` (job), `StartIdentityVerification`, `ApplyIdentityVerificationResult` (ACL), `RequestManualIdentityReview`, `DeclareWorkAuthorisation`, `StartBackgroundCheck`, `ApplyBackgroundCheckResult`, `SetAvailability`, `SetPrivateMinimumRate`, `PauseLookingForWork`, `ResumeLookingForWork`, `ClaimHandle`, `PublishTaxonomyVersion` (staff).
- **Queries:** `GetProfile`, `GetVerificationStatus` (E-07), `GetReusableSteps` (for E-05/E-20), `GetPseudonymousProfile` (lab view, L-09), `CountVerifiedPool` (criteria → counts, for L-02/L-07/M-37), `ListCredentialQueue` (A-04), `GetTaxonomy`.
- **Publishes:** `profile.practitioner.created`, `profile.cv.parsed`, `profile.profile.updated`, `profile.credential.added`, `profile.credential.verified`, `profile.credential.needs_attention`, `profile.credential.unverifiable`, `profile.credential.forgery_suspected`, `profile.credential.expired`, `profile.identity_verification.passed`, `profile.identity_verification.failed`, `profile.work_authorisation.declared`, `profile.background_check.completed`, `profile.availability.changed`, `profile.looking_for_work.paused`, `profile.looking_for_work.resumed`.
- **Consumes:** `iam.user.created` (create practitioner for practitioner sign-ups), `iam.account_deletion.completed` (erase PII tables), `staffing.offer.accepted` (client-required checks, E-10).
- **Pages:** primary E-02, E-03, E-04, E-06, E-07, E-08, E-10, E-47, A-04. *Contributes:* E-05, E-20, L-08, L-09, M-37.
- **Upstream:** 10, IDV provider (ACL), registries (ACL). **Downstream:** 12, 14, 19, 20.

### 3.3 Module 12 · Vetting & Qualification (`vetting`)

**Responsibility.** Turn an applicant into an admitted (or waitlisted, or declined) panel member through a checklist of reusable steps, paid qualifications (C1) and a human decision with a score band and reasons (C8). Owns jurisdiction eligibility (who we can engage, from where).

| Entity | Notes |
|---|---|
| `applications` | Practitioner × target (engagement or panel); status; `ref`; SLA clock `SLA-APP-DECIDE` |
| `application_steps` | Required checklist snapshot with status, `paid`/`unpaid`, estimate, reused-from |
| `qualifications` | Definition: field, format (`written`, `conversation`), Standard version, rate card ref, estimate range, threshold band, attempts, cool-off, status `active`/`retired` |
| `qualification_engagements` | Which engagements accept which qualification ("used by N engagements") |
| `qualification_attempts` | Practitioner × qualification; links to its briefs (15); status |
| `qualification_results` | Overall band and per-criterion bands, reasons, decided by, DR; `SLA-QUAL-RESULT` |
| `score_band_schemes` | Versioned band scheme (D-61) |
| `screening_conversations` | v1: format, schedule, transcript file, recording deletion date (C15) |
| `vetting_decisions` | Outcome `admit`, `waitlist`, `decline`, `need_info`; reason code; band; "what would change this"; second reviewer where required (D-47); DR |
| `ai_assist_summaries` | Labelled, every claim footnoted to evidence; never decides (A-03) |
| `jurisdiction_eligibility` | Country → `eligible`, `not_yet`, `not_possible`; reason category; expected date (M-13, S-11, D-15) |

- **Commands:** `StartApplication`, `WithdrawApplication`, `RefreshApplicationChecklist` (system), `MarkApplicationComplete` (system; starts clock), `StartQualificationAttempt`, `SubmitQualificationAttempt`, `IssueQualificationResult` (human, DR), `DecideApplication` (field-qualified human, DR), `RequestMoreInformation` (pauses clock with reason), `ProposeCapacityWaitlist` (rule) and `ConfirmCapacityWaitlist` (human, one DR each), `GenerateAiAssistSummary`, `ScheduleScreeningConversation` (v1), `SetJurisdictionEligibility` (Legal).
- **Queries:** `GetApplicationStatus` (E-05), `ListApplications`, `ListQualifications` (E-11), `GetQualificationResult` (E-14), `GetApplicantQueue` (A-02), `GetApplicantCase` (A-03), `CheckEligibility` (M-13).
- **Publishes:** `vetting.application.started`, `vetting.application.completed`, `vetting.application.withdrawn`, `vetting.application.information_requested`, `vetting.application.decided` (outcome in payload), `vetting.qualification_attempt.started`, `vetting.qualification_attempt.submitted`, `vetting.qualification_result.issued`, `vetting.jurisdiction.eligibility_changed`.
- **Consumes:** `profile.*` step events, `iam.contact_point.verified`, `work.brief.submitted` (qualification briefs), `quality.review.approved` / `quality.review.rework_requested` (grading), `quality.challenge.decided` (result review, C10), `staffing.panel.intake_changed` (admit becomes waitlist at capacity, C7), `standing.appeal.decided` (overturned decline).
- **Sync calls:** `staffing.GetPanelCapacity` inside `DecideApplication`; `standing.RecordDecision`.
- **Pages:** primary E-01, E-05, E-11, E-13, E-14, A-02, A-03, M-13, S-11. *Contributes:* E-12 (with 15), S-25.
- **Upstream:** 10, 11, 14 (capacity), 16 (grading). **Downstream:** 14, 17, 19, 18.

### 3.4 Module 13 · Lab Accounts & Engagements (`labs`)

**Responsibility.** Everything the lab owns or signs: the tenant, the path from lead to scoped project to signed SOW, the project's phase, its Standards (the lab's "recipe") and their release under Rule Lock (C3), training modules, workflow configuration, and the **engagements** practitioners are offered (terms template, public listing, changelog). Also issues lab invoices.

| Entity | Notes |
|---|---|
| `lab_orgs` | Tenant root; sector label (C13), default security tier, data region, status |
| `leads` | M-43 progressive form; pre-tenant; converted to a lab org |
| `project_scopes` | L-02 wizard answers (draft, co-edited), submitted for scoping review |
| `projects` | Phase `scoping`, `contracting`, `panel_forming`, `pilot`, `production`, `winding_down`, `complete`; paused flag with decide-by date (D-03); security tier; retention |
| `project_phase_changes` | Append-only history with actor and DR |
| `sows`, `sow_versions`, `sow_signatures`, `sow_comments` | Versioned SOW; immutable once sent; clause-anchored comments; signatures with re-auth |
| `standards`, `standard_versions`, `standard_clauses` | Clause-structured Standard; version states `draft`, `in_review`, `scheduled`, `live`, `superseded`; immutable once scheduled; content hash |
| `standard_releases` | Change type, practitioner-facing reason, effective date, grace, grandfathering, retraining flag, approvals (lab approver + our Standards Author, D-44; two-person) |
| `training_modules` | Lessons and knowledge checks per Standard version; paid estimate (C1) |
| `workflows`, `workflow_versions` | Review routing graph (default read-only at MVP, editable v1) |
| `engagements` | Offering within a project: required fields/credentials, brief types, rate card ref, hours/week, expected length, notice days, monitoring policy (C9), sector label, eligible countries, places, Protected flag (C14), proctoring disclosure (D-72); status `draft`, `open`, `closed`, `ended` |
| `engagement_listings` | Public slug, SEO indexability, status line ("Open · 12 places"), closed-at; closed pages kept read-only (D-70) |
| `engagement_notices` | E-25 changelog: Standard release, rate increase, timeline change, pause; date and reason |
| `billing_accounts`, `invoices`, `invoice_lines` | L-22; line types incl. wind-down (D-33) and zero-cost rework lines |

- **Commands:** `SubmitLead`, `ConvertLead`, `CreateProjectScope`, `SaveScopeStep`, `SubmitScopeForReview`, `CreateProject`, `DraftSowVersion`, `SendSow`, `CommentOnSowClause`, `RequestSowChanges`, `SignSow`, `AdvanceProjectPhase`, `PauseProject`, `ResumeProject`, `DraftStandardVersion`, `SubmitStandardVersionForApproval`, `ApproveStandardVersion`, `PublishStandardRelease` (two-person, grace ≥ minimum), `MakeReleaseEffective` (job), `PublishTrainingModule`, `SaveWorkflowVersion`, `DefineEngagement`, `OpenEngagement`, `CloseEngagement`, `RaiseEngagementRate` (upward only, C3), `IssueEngagementNotice`, `IssueInvoice`, `RecordLabPayment`.
- **Queries:** `GetOrgHome` (L-01), `GetProject` (L-04), `GetSow`, `GetStandardVersion`, `GetStandardDiff`, `GetPinnedStandard` (for a brief), `ListEngagementListings` (M-04), `GetEngagementListing` (M-05), `GetEngagementTerms`, `ListEngagementNotices` (E-25), `ListInvoices` (L-22), `ListProjects` (A-06), `GetControlRoom` (A-07).
- **Publishes:** `labs.lead.submitted`, `labs.lab_org.created`, `labs.project.created`, `labs.project.phase_changed`, `labs.project.paused`, `labs.project.resumed`, `labs.sow.sent`, `labs.sow.signed`, `labs.standard_version.approved`, `labs.standard_release.published`, `labs.standard_release.effective`, `labs.training_module.published`, `labs.workflow_version.saved`, `labs.engagement.opened`, `labs.engagement.closed`, `labs.engagement.rate_raised`, `labs.engagement_notice.issued`, `labs.invoice.issued`, `labs.invoice.paid`.
- **Consumes:** `quality.pilot.decided` (phase), `staffing.panel_spec.confirmed` (phase), `delivery.batch.accepted` (billing), `staffing.placement.ending_notice_issued` (wind-down billing if D-33 = billed), `quality.lab_issue.resolved` (clarification drafts), `work.brief.submitted` / `quality.item.finalised` (usage for invoices).
- **Pages:** primary M-04, M-05, M-43, E-21, E-24, E-25, E-46, L-01, L-02, L-03, L-04, L-05, L-06, L-22, A-06, A-07, A-09. *Contributes:* E-17, E-23, L-07, L-10, M-03.
- **Upstream:** 10, 11 (taxonomy), 17 (rate cards), 26. **Downstream:** 14, 15, 16, 21, 20, 22, 23.

### 3.5 Module 14 · Panels, Matching & Staffing (`staffing`)

**Responsibility.** Keep supply honest and turn admitted practitioners into staffed engagements on locked terms: field **panels** with Work-First Intake (C7) and published expected waits, the pre-account waitlist, project **panel specs**, matching with stated reasons, **offers**, **placements** (accepted participation with Rate Lock, C3), onboarding, **ending notices** with wind-down pay (C2), and referrals.

| Entity | Notes |
|---|---|
| `panels` | Field / sub-field pool; intake status `open`, `waitlist_only`, `closed`; published expected wait (never shorter than computed) |
| `panel_memberships` | Practitioner × panel: `admitted`, `waitlisted`, `inactive`; source vetting decision |
| `intake_settings` | Versioned: places, recommended vs set, waitlist order rule, reason, approver (A-05) |
| `demand_forecasts` | Per field per week: signed-SOW hours, weighted pipeline hours, method version (D-38, D-41) |
| `waitlist_subscriptions` | M-19 pre-account email subscriptions, double opt-in, field, country |
| `panel_specs` | Per project: requirement rows (must/preferred), composition targets, confirmed flag (L-07) |
| `match_candidates` | Computed candidates with text match reasons (no hidden score, E-16, A-08) |
| `offers` | Practitioner × engagement; terms snapshot; `pays_less` label (C3); expiry; status; revisions |
| `placements` | Accepted offer → locked rate (money + unit), expected hours, notice days, wind-down formula version, start/end, status |
| `placement_onboarding_steps` | Documents · Verification · Standards training · Calibration · Pay setup · Ready (E-20) |
| `document_signatures` | Typed signature over a document version hash (E-18) |
| `ending_notices` | Scope, reason code (`ENG-END/*`), end date, notice days given, shortfall, expected-hours basis (D-27), wind-down amount (from 17), contact, acknowledgement, amendments |
| `referral_codes`, `referrals` | v1: invite, attribution, status, bonus eligibility (D-56) |

- **Commands:** `SetPanelIntake` (DR), `PublishExpectedWait`, `SubscribeToWaitlist`, `ConfirmWaitlistSubscription`, `NotifyWaitlist` (job), `AdmitToPanel` / `WaitlistForPanel` (from vetting events), `ConfirmPanelSpec` (lab), `ComputeMatches` (job), `SendOffers`, `ReviseOffer`, `AcceptOffer`, `DeclineOffer`, `ExpireOffer` (job), `SignEngagementDocuments`, `CompleteOnboardingStep`, `StartPlacement` (locks rate; DR), `RaisePlacementRate` (upward only, finance approval), `ReducePlacementHours` (treated as a partial ending, D-03), `IssueEndingNotices` (A-10; two-person for early endings; fails closed if wind-down cannot be calculated), `AmendEndingNotice`, `AcknowledgeEndingNotice`, `EndPlacement` (job at end date), `CreateReferralLink`, `AttributeReferral`, `QualifyReferral`.
- **Queries:** `GetPractitionerHome` (E-15), `ListBoardForPractitioner` (E-16 with fit reasons), `GetOffer` (E-17), `GetPanelOutlook` (E-19, W-07), `GetOnboarding` (E-20), `GetEndingNotice` (E-40), `GetCapacityPlanner` (A-05), `GetStaffing` (A-08), `GetWindDownPlan` (A-10), `GetPanelBuilder` (L-07), `GetDirectory` (L-08/L-09, v1), `GetReferrals` (E-44), `GetInvite` (M-18), `GetPanelCapacity`.
- **Publishes:** `staffing.panel.intake_changed`, `staffing.panel.expected_wait_published`, `staffing.panel_membership.admitted`, `staffing.panel_membership.waitlisted`, `staffing.waitlist.subscribed`, `staffing.panel_spec.confirmed`, `staffing.offer.sent`, `staffing.offer.revised`, `staffing.offer.accepted`, `staffing.offer.declined`, `staffing.offer.expired`, `staffing.placement.started`, `staffing.placement.ready`, `staffing.placement.rate_raised`, `staffing.placement.ending_notice_issued`, `staffing.placement.ending_notice_amended`, `staffing.placement.ended`, `staffing.referral.attributed`, `staffing.referral.qualified`.
- **Consumes:** `vetting.application.decided`, `labs.engagement.opened`, `labs.engagement.closed`, `labs.project.paused` (prompt wind-down review), `labs.sow.signed` (forecast), `profile.availability.changed`, `profile.looking_for_work.paused`, `work.training.completed`, `quality.calibration_round.completed`, `pay.payout_method.ready` (onboarding steps), `standing.restriction.imposed` / `lifted` (matching exclusion by scope), `ops.protected.stepped_away`.
- **Sync calls:** `pay.CalculateWindDown` inside `IssueEndingNotices`; `standing.RecordDecision`.
- **Pages:** primary E-15, E-16, E-17, E-18, E-19, E-20, E-40, E-44, M-18, M-19, L-07, L-08, L-09, A-05, A-08, A-10. *Contributes:* E-05, E-23, W-07, L-04, M-03, M-04.
- **Upstream:** 11, 12, 13, 17 (wind-down calc). **Downstream:** 15, 17, 18, 19, 20.

### 3.6 Module 15 · Work Execution (`work`)

**Responsibility.** Run the work: hold the lab's **items** and the per-engagement queue, issue **briefs** to eligible practitioners (respecting placements, restrictions and Protected exposure caps), autosave drafts, accept **submissions**, keep the **Work log** (C1, C9), time corrections, skips and brief problem reports (W-08), and track paid training progress. It does not judge quality (16) or price time (17).

| Entity | Notes |
|---|---|
| `items` | Tenant-scoped unit of content under judgment: project, engagement, brief type, content file ref, required authorings, Protected category, status `queued`, `in_work`, `authored`, `finalised`, `withdrawn`, `content_deleted` |
| `item_imports` | Batches of items from upload, API or bucket |
| `brief_types` | Catalogue: `pairwise`, `ranked`, `rubric_grade`, `rubric_author`, `reference_response`, `code`, plus flags `qualification`, `calibration`; Mobile-OK flag (D-68) |
| `briefs` | One item issued to one practitioner in one role; `ref` `BR-…`; estimate range, rate snapshot, pinned Standard version, reservation expiry; status machine (W §0.11) |
| `brief_drafts` | Latest answers per question with revision counter (per-answer autosave) |
| `submissions` | Immutable revision of a brief's verdict: answers, clause citations, authenticity attestation, submitted at |
| `work_sessions` | Time container per subject (`brief`, `review`, `training_module`, `calibration`), totals logged, paused, held, added, paid cap |
| `work_log_events` | Append-only: `opened`, `focus_gained`, `focus_lost`, `paused`, `resumed`, `held_idle`, `time_added`, `submitted`, `closed`, `outage_credit` |
| `time_corrections` | Submission-scoped edit with reason; auto-accepted under threshold, otherwise reviewed by the engagement lead (D-48) |
| `skips` | Reason; never scored; time paid |
| `problem_reports` | W-08: category (`broken_content`, `unclear_standard`, `harmful_content`, `technical`, `accessibility`), route, status `sent`, `acknowledged`, `resolved`, SLA |
| `training_progress` | Module × practitioner: lessons, knowledge-check answers, completion |

- **Commands:** `ImportItems`, `ReserveNextBrief` (checks placement, restriction, exposure cap, conflict), `OpenBrief`, `SaveDraftAnswer`, `RecordWorkLogEvent`, `PauseWorkLog`, `ResumeWorkLog`, `AddHeldTime`, `SkipBrief`, `ReportProblem`, `AcknowledgeProblemReport`, `ResolveProblemReport`, `SubmitBrief`, `ResubmitBrief` (rework), `RequestTimeCorrection`, `DecideTimeCorrection`, `ReturnExpiredReservation` (job), `VoidBrief` (time paid), `StartTrainingModule`, `CompleteTrainingModule`, `CreditOutageTime` (system, D-35).
- **Queries:** `GetBriefWorkspace` (W-01–W-04), `GetSubmissionConfirmation` (W-06), `GetEngagementQueue` (E-23), `GetWorkLog` (E-31), `GetEmptyState` (W-07), `GetItemContent` (for 16 and 21, RLS-checked), `ListProblemReports`.
- **Publishes:** `work.item_import.completed`, `work.brief.reserved`, `work.brief.opened`, `work.brief.submitted`, `work.brief.resubmitted`, `work.brief.skipped`, `work.brief.returned`, `work.brief.voided`, `work.brief.reported`, `work.work_session.closed`, `work.time_correction.requested`, `work.time_correction.decided`, `work.problem_report.submitted`, `work.problem_report.acknowledged`, `work.problem_report.resolved`, `work.training.completed`, `work.item.authored`.
- **Consumes:** `quality.submission.accepted`, `quality.review.rework_requested`, `quality.challenge.decided`, `labs.standard_release.effective` (pin new briefs to the new version; grandfather in-flight ones), `staffing.placement.started` / `ended`, `standing.restriction.imposed` / `lifted`, `ops.protected.cap_reached` / `stepped_away`, `labs.project.paused` / `resumed`.
- **Pages:** primary W-01, W-02, W-03, W-04, W-06, W-07, W-08, E-12, E-23, E-31, S-09. *Contributes:* E-15, E-21, L-13.
- **Upstream:** 13, 14, 18, 25. **Downstream:** 16, 17, 20, 21.

### 3.7 Module 16 · Quality (`quality`)

**Responsibility.** Decide whether work meets the Standard and measure that honestly: sampling for Referee review, issues anchored to clauses, rework loops with caps, challenges decided by a second field-qualified Referee (C10), Referee qualification and calibration, reference verdicts (gold sets) with disputes, calibration rounds, pilots with go/no-go, agreement metrics against the expert ceiling, the final verdict per item, authenticity signals and investigations (evidence before restriction, C16), and lab issues routed through Referees.

| Entity | Notes |
|---|---|
| `review_policies` | Per engagement from the workflow: sample rate, blind-first, rework cap (D-48), issue categories |
| `reviews` | Referee × submission; status; decision `approved`, `rework_requested`, `escalated`; Referee time via a work session |
| `review_issues` | Anchor (span, step, criterion, region, timestamp), category, clause (required), severity `must_fix`/`note`, comment, suggested correction, status |
| `issue_messages` | Thread with visible edit history; issues withdrawn with reason, never deleted |
| `challenges` | Practitioner's written challenge to a review or qualification result; SLA `SLA-CHALLENGE` |
| `challenge_decisions` | `upheld`, `revised`, `overturned`; reasoning; second Referee; effect on pay and record; DR |
| `referee_qualifications` | Practitioner × field × level source; load cap; status |
| `referee_assignments` | Referee × project, field-locked; adjacent-field exception with reason |
| `gold_sets`, `gold_set_versions`, `gold_items`, `adjudications` | Reference verdicts with rationale, ≥ 2 adjudicators, disputed and retired flags |
| `calibration_rounds`, `calibration_results` | Paid rounds; practitioner verdict vs reference with explanation (E-22) |
| `pilot_rounds` | L-10: size, exit criteria results, realism review, decision `go`, `revise`, `stop` with note and DR |
| `agreement_snapshots` | κ/α, CI, n items, n raters, ceiling, scope (project, field, clause, batch, period, Standard version), method version |
| `item_verdicts` | Final accepted verdict per item, how reached (`unanimous`, `majority`, `referee`, `escalated`), version |
| `authenticity_signals`, `authenticity_investigations` | Signals (never decisive alone), evidence checklist, outcome `cleared`, `coaching`, `restriction_proposed` |
| `lab_issues`, `lab_issue_messages` | L-14 issues with categories, linked items/clauses, resolution type |
| `ablation_studies`, `model_error_findings` | v2 (L-23, L-24, M-44) |

- **Commands:** `SampleSubmission`, `AutoAcceptSubmission`, `StartReview`, `RaiseReviewIssue`, `ReplyToIssue`, `MarkIssueAddressed`, `AcceptIssue`, `WithdrawIssue`, `ApproveSubmission`, `RequestRework`, `EscalateReview`, `SubmitChallenge`, `AssignSecondReferee` (conflict-checked, field-locked), `DecideChallenge` (DR), `QualifyReferee`, `AssignRefereeToProject`, `FlagRefereeCalibration`, `CreateGoldSet`, `AdjudicateGoldItem`, `PublishGoldSetVersion`, `RetireGoldItem` (DR), `StartCalibrationRound`, `RecordCalibrationResult`, `StartPilotRound`, `DecidePilot` (lab, DR), `ActOnReferenceDisagreement` (L-10 row actions), `ComputeAgreement` (job), `FinaliseItemVerdict`, `RecordAuthenticitySignal`, `OpenInvestigation`, `RecordInvestigationFinding`, `RaiseLabIssue`, `ReplyToLabIssue`, `ResolveLabIssue`.
- **Queries:** `GetReviewWorkspace` (W-05), `GetRefereeQueue` (E-45), `GetReviewRecord` (E-26), `GetReviewDetail` (E-27), `GetChallenge` (E-28), `GetCalibrationResults` (E-22), `GetQaOverview` (A-11), `GetRefereeRoster` (A-12), `GetGoldSets` (A-13), `GetChallengeQueue` (A-14), `GetInvestigations` (A-15), `GetPilot` (L-10), `GetQualityDashboard` (L-11), `GetPerformanceTables` (L-12), `GetSample` (L-13), `ListLabIssues` (L-14).
- **Publishes:** `quality.submission.sampled`, `quality.submission.accepted`, `quality.review.started`, `quality.review.approved`, `quality.review.rework_requested`, `quality.review.escalated`, `quality.challenge.submitted`, `quality.challenge.assigned`, `quality.challenge.decided`, `quality.referee.qualified`, `quality.referee.calibration_flagged`, `quality.gold_set.published`, `quality.gold_item.retired`, `quality.calibration_round.completed`, `quality.pilot.decided`, `quality.agreement.computed`, `quality.item.finalised`, `quality.authenticity.signal_recorded`, `quality.investigation.finding_recorded`, `quality.lab_issue.raised`, `quality.lab_issue.resolved`.
- **Consumes:** `work.brief.submitted`, `work.brief.resubmitted`, `work.problem_report.submitted` (exclude from grading), `labs.workflow_version.saved`, `labs.standard_release.effective` (grandfathering), `record.level.changed` (Referee eligibility), `standing.appeal.decided` (restore review record), `staffing.placement.started` (calibration need).
- **Pages:** primary W-05, E-22, E-26, E-27, E-28, E-45, L-10, L-11, L-12, L-13, L-14, L-23, L-24, M-44, A-11, A-12, A-13, A-14, A-15. *Contributes:* E-14, E-35, L-04, L-16, M-33.
- **Upstream:** 13, 15, 19, 18. **Downstream:** 12, 15, 17, 19, 21, 20, 25.

### 3.8 Module 17 · Pay & Payouts (`pay`)

**Responsibility.** Turn work and commitments into money, append-only (AP2): the published pay method and rate cards (C17, C18), pay lines for every paid minute (C1), wind-down (C2), holds tied to reviews and disputes (C5), pay cycles and runs with two-person approval, payouts through the provider, statements published with or before the money, automatic late compensation, payout methods and tax forms, and the closure guard (no account closed with pay owed).

| Entity | Notes |
|---|---|
| `rate_methods`, `rate_method_versions` | Published, diffable method (parity or location method, premiums, level steps, wind-down and late formulas); immutable once published |
| `rate_cards` | Brief type × field × level → amount and unit, effective dates, method version |
| `contracting_entities`, `pay_rails` | Per jurisdiction (D-02) and per country (D-29) |
| `payout_methods` | Provider token, rail, status, `changed_at` for the 48 h hold (D-29) |
| `tax_profiles` | Form type, provider ref, status, expiry |
| `pay_cycles` | Period, cutoff, scheduled pay date (D-25), status `open`, `closed`, `paid` |
| `pay_lines` | **Append-only.** Practitioner, placement/engagement, type, source ref, quantity, rate snapshot, amount, currency, cycle |
| `pay_line_events` | **Append-only** status transitions: `submitted`, `accepted`, `held`, `released`, `included`, `paid`, `forfeited` (fraud only), `carried_forward` |
| `holds` | Specific lines held; linked case, review or dispute (required); SLA `SLA-HOLD-REVIEW` |
| `pay_disputes`, `pay_dispute_messages` | UI "pay query" (`PQ-…`); SLA `SLA-DISPUTE`; second-level route |
| `pay_runs`, `pay_run_items` | Run status `draft`, `ready`, `approved`, `sending`, `sent`, `partially_failed`, `late`; preparer and approver differ |
| `payout_attempts` | Provider transfer ID, status, failure reason, retries |
| `statements` | Immutable once published: cycle × practitioner, totals, document hash, PDF file |
| `wind_down_calculations` | Inputs and result for each ending notice (notice shortfall × expected hours × locked rate) |
| `fx_rates` | Rate, source, timestamp; locked per run |

- **Commands:** `AccrueWorkTime`, `MarkLinesAccepted`, `AccrueWindDown`, `AccrueReferralBonus`, `CreateHold` (two-person, linked case required), `ReleaseHold`, `ForfeitHeldLines` (requires a fraud-finding DR), `OpenPayDispute`, `DecidePayDispute`, `CreateAdjustment` (DR; negative only with fraud DR), `CloseCycle` (job), `PreparePayRun` (job, pre-run checks), `ApprovePayRun` (second approver), `SendPayRun`, `ApplyPayoutResult` (ACL), `IssueLateCompensation` (job), `PublishStatements`, `SetupPayoutMethod`, `SubmitTaxForm`, `PublishRateMethodVersion` (two approvals).
- **Queries:** `CalculateWindDown`, `GetPayOwed`, `GetPayOverview` (E-29), `GetStatement` (E-30), `ListPayDisputes` (E-32), `GetPaySetup` (E-33), `GetLateCompensationLog` (E-34), `ListPayRuns` (A-16), `GetPayRun` (A-17), `GetPractitionerPayLedger` (A-18), `ListDisputesAndHolds` (A-19), `GetRateTables` (A-20), `GetPublicPaySheet` (M-10).
- **Publishes:** `pay.pay_line.accrued`, `pay.pay_line.accepted`, `pay.hold.created`, `pay.hold.released`, `pay.hold.forfeited`, `pay.dispute.opened`, `pay.dispute.decided`, `pay.cycle.closed`, `pay.pay_run.prepared`, `pay.pay_run.approved`, `pay.pay_run.sent`, `pay.pay_run.late`, `pay.payout.succeeded`, `pay.payout.failed`, `pay.payout.returned`, `pay.statement.published`, `pay.late_compensation.issued`, `pay.payout_method.changed`, `pay.payout_method.ready`, `pay.tax_form.submitted`, `pay.rate_method.published`, `pay.balance.settled`.
- **Consumes:** `work.work_session.closed`, `work.brief.submitted`, `work.brief.voided`, `work.time_correction.decided`, `work.training.completed`, `quality.submission.accepted`, `quality.challenge.decided`, `quality.calibration_round.completed`, `staffing.placement.ending_notice_issued`, `staffing.referral.qualified`, `standing.account_review.opened` (hold proposal surfaced to finance), `standing.appeal.decided` (release or confirm), `ops.case.fraud_finding_recorded` (forfeit permitted), `iam.account_deletion.scheduled`.
- **Pages:** primary E-29, E-30, E-32, E-33, E-34, A-16, A-17, A-18, A-19, A-20. *Contributes:* M-10, E-15, E-31, E-40, E-41, E-43, W-06, L-22.
- **Upstream:** 14, 15, 16, 18, 25. **Downstream:** 10, 18, 20, 22.

### 3.9 Module 18 · Standing & Appeals (`standing`)

**Responsibility.** The accountability core (AP3) and Good Standing (C4, C5): the hash-chained **Decision Record** ledger used by every deciding module; immutable **evidence**; the controlled **reason-code** taxonomy; conflict-of-interest exclusions; **account reviews** shown to the practitioner with reasons and evidence; **restrictions** (least restrictive, interim only from an approved list, D-04); **appeals** ("request a review") decided by an uninvolved human within the published SLA; remedies; and the practitioner's Standing history and status.

| Entity | Notes |
|---|---|
| `decision_records` | **Append-only, hash-chained per day.** `ref` `DR-YYYY-MM-DD-NNNNNN`; actor, second approver, subject, action, reason code, reasoning, evidence refs, commitments touched, practitioner-visible snapshot, review route + SLA clock, reversal link |
| `decision_chain_days` | Daily root hash, external timestamp receipt, verification status |
| `evidence_items` | **Immutable.** File ref + SHA-256, captured by, source, practitioner-visible flag, redaction reason (A-22) |
| `reason_codes` | Versioned taxonomy: family (`ENG-END`, `RESTRICT`, `APP-DECLINE`, `PAY-HOLD`, `REVIEW`, …), code, practitioner label, required evidence types; banned stand-alone codes enforced |
| `conflict_exclusions` | Per case: excluded people and the rule that excluded them (Ops §0.5) |
| `account_reviews` | `AR-…`; category; status; response window; decision due; scope summary; held amount ref |
| `account_review_reasons` | One per reason: specific sentence, clause, evidence items, method, what would resolve it |
| `restrictions` | Scope `engagement`, `new_briefs`, `referee`, `account`; `interim`/`final`; review date; lifted at; DR |
| `appeals` | Subject type `account_review`, `ending`, `application_decision`, `level_change`, `pay_dispute`; statement; per-reason responses; attachments; SLA `SLA-APPEAL` |
| `appeal_messages` | "Add information" thread |
| `appeal_decisions` | `upheld`, `partly_upheld`, `overturned`; reasoning published verbatim; remedies; DR |
| `remedies` | Release pay, restore access, restore level, restore record entry, compensation |
| `standing_events` | **Append-only** practitioner history (E-39) |
| `standing_statuses` | Projection: `good_standing`, `notice`, `review`, `restricted` |

- **Commands:** kernel commands callable in a caller's transaction: `RecordDecision`, `AttachEvidence`, `OpenAccountReview`, `ImposeRestriction` (two-person), `LiftRestriction`; own commands: `ComputeConflictExclusions`, `RequestPractitionerInformation`, `RecordPractitionerResponse`, `AcceptFinding`, `SubmitAppeal`, `AddAppealInformation`, `AssignAppealReviewer` (take next eligible), `ExtendAppealDeadline` (practitioner agreement recorded), `PublishAppealDecision` (DR, remedies), `AnchorChainDay` (job), `VerifyChain` (job), `PublishReasonCodeVersion`.
- **Queries:** `GetStandingCentre` (E-39), `GetAccountReview` (E-41), `GetAppealDraft` (E-42), `GetAppealOutcome` (E-43), `GetAppealsQueue` (A-24), `GetAppealCase` (A-25), `GetDecisionRecord`, `GetDecisionTrail` (audit drawer), `GetStandingStatus`.
- **Publishes:** `standing.decision.recorded`, `standing.account_review.opened`, `standing.account_review.decided`, `standing.restriction.imposed`, `standing.restriction.lifted`, `standing.appeal.submitted`, `standing.appeal.assigned`, `standing.appeal.decided`, `standing.status.changed`, `standing.chain.anchored`.
- **Consumes:** `staffing.placement.ending_notice_issued` (history and status `notice`), `staffing.placement.ended`, `quality.challenge.decided` (history), `pay.dispute.decided` (history, second-level route), `vetting.application.decided` (review route), `record.promotion.decided` (downward changes via C4).
- **Pages:** primary E-39, E-41, E-42, E-43, A-24, A-25. *Contributes:* E-40, every ops decision page (DR card, audit drawer), E-15 (Standing tile).
- **Upstream:** 10, 25, 26. **Downstream:** 10, 14, 15, 17, 19, 20, 22.

### 3.10 Module 19 · Practice Record & Levels (`record`)

**Responsibility.** The portable, verifiable, NDA-safe record (C11) and the published level ladder with pay steps (C18): record entries written from facts, client-approved descriptions, per-entry visibility, share links and public handles, verify codes, reference letters signed by a field Panel Lead or Referee, level criteria evaluation, promotions, and level changes only through C4.

| Entity | Notes |
|---|---|
| `record_entries` | Type `engagement`, `qualification`, `level`, `reference_letter`; facts; status `in_progress`, `final`, `superseded`; version |
| `record_descriptions` | Proposed, client-approved, or sector-only default (D-18) |
| `entry_visibilities` | `private`, `link`, `public` per entry |
| `public_handles` | `/r/<handle>`, indexable flag (default off) |
| `share_links` | Scope, expiry, view count, revoked at |
| `verify_codes` | Code → entry or letter version, signature fingerprint, status `valid`, `revoked`, `superseded` |
| `reference_letter_requests`, `reference_letters` | Request → draft from Record facts → signed (immutable) or declined with reason |
| `level_definitions` | Ladder, criteria version, pay step ref (17) |
| `level_assignments` | **Append-only** history with DR |
| `promotion_applications` | Application-based steps (Referee and above, D-57) |

- **Commands:** `CreateRecordEntry` (system), `SupersedeRecordEntry`, `ProposeRecordDescription`, `ApproveRecordDescription` (lab), `SetEntryVisibility`, `CreateShareLink`, `RevokeShareLink`, `RequestReferenceLetter`, `GenerateLetterDraft`, `SignReferenceLetter`, `DeclineReferenceLetter`, `EvaluateLevelCriteria` (job), `PromoteLevel` (DR), `ApplyForLevel`, `DecidePromotion` (DR), `ApplyLevelChangeFromAppeal` (only from 18).
- **Queries:** `GetRecord` (E-35), `GetSharingSettings` (E-36), `GetPublicRecord`, `VerifyCode`, `ListReferenceLetters` (E-37), `GetLevelProgress` (E-38), `GetRecordSummary` (L-09), `GetLevel`.
- **Publishes:** `record.entry.created`, `record.entry.superseded`, `record.description.approved`, `record.share_link.created`, `record.share_link.revoked`, `record.letter.requested`, `record.letter.signed`, `record.letter.declined`, `record.level.changed`, `record.promotion.decided`.
- **Consumes:** `staffing.placement.started`, `staffing.placement.ended`, `vetting.qualification_result.issued`, `quality.review.approved`, `quality.challenge.decided`, `standing.appeal.decided`, `iam.account_deletion.completed` (D-08, Q-2.5).
- **Pages:** primary E-35, E-36, E-37, E-38; public Practice Record and verify page (D-66 candidates). *Contributes:* M-09, L-09, E-40, E-43.
- **Upstream:** 12, 14, 16, 18. **Downstream:** 16 (Referee eligibility), 17 (level pay steps), 20.

### 3.11 Module 20 · Open Ledger (`ledger`)

**Responsibility.** "A number is a promise" (AP7, C6): one versioned definition per metric, reproducible computation over module reporting views, n and suppression rules, live internal figures, the quarterly freeze with sign-offs and a snapshot hash, publication (M-20, CSV, method), restatements, and per-project ledgers for labs (L-18). Every figure on any page comes through `GetLedgerFigure`.

| Entity | Notes |
|---|---|
| `metric_definitions`, `metric_definition_versions` | `LG-*` key, plain definition, source views, owner, suppression threshold, status `draft`, `live_internal`, `published` |
| `metric_computations` | Run, definition version, source query hash, data-quality check results |
| `metric_values` | Metric × scope (`network`, `field`, `country_group`, `level`, `project`, `lab`) × period: value, unit, n, CI, as-of, suppressed |
| `quarter_freezes` | Checklist, sign-offs (Data, Legal, Finance), snapshot hash |
| `publications` | Quarter, published at, CSV file, method file |
| `restatements` | Metric, period, old/new value, reason, link |
| `metric_consumers` | Pages and components rendering each metric |

- **Commands:** `DefineMetric`, `ReviseMetricDefinition`, `ComputeMetrics` (job), `RunDataQualityChecks`, `SignOffFreeze`, `FreezeQuarter`, `PublishQuarter`, `Restate`.
- **Queries:** `GetLedgerFigure` (value + definition + as-of + n), `GetPublicLedger` (M-20), `GetMetricDetail` (M-21), `GetProjectLedger` (L-18), `GetMetricsConsole` (A-26), `GetCommitmentHealthTiles` (A-01).
- **Publishes:** `ledger.metric_computation.completed`, `ledger.metric_definition.revised`, `ledger.quarter.frozen`, `ledger.quarter.published`, `ledger.metric.restated`.
- **Consumes:** none as commands; reads every module's published **reporting views** (PL) and SLA clock history (26).
- **Pages:** primary M-20, M-21, L-18, A-26. *Contributes:* every Ledger figure (M-01, M-02, M-03, M-10, M-37, E-05, E-11, E-19, E-39, L-01, L-11, A-01, …).
- **Upstream:** all modules (reporting views). **Downstream:** 23, 25, all pages.

### 3.12 Module 21 · Delivery & Datasets (`delivery`)

**Responsibility.** Get accepted data out to the lab reliably and provably: destinations, planned schedule, batches of finalised item verdicts, manifests with checksums, datasheets (who, how, quality, authenticity, provenance, labour terms), acceptance against SOW criteria, rework requests, supersession, and download expiry at the end of retention.

| Entity | Notes |
|---|---|
| `delivery_destinations` | `download`, `api`, `bucket` (S3/GCS/Azure); verification status; format; schema version |
| `delivery_schedules` | Planned batches from the SOW |
| `delivery_batches` | `ref`; status `preparing`, `ready`, `delivered`, `accepted`, `rework_requested`, `superseded` |
| `batch_items` | Item verdict versions included |
| `delivery_files` | Manifest rows: file, rows, schema version, SHA-256, size |
| `datasheets` | Versioned JSON + PDF + HTML; draft until delivery |
| `batch_acceptances` | Lab decision per SOW criterion; auto-acceptance after N days if the SOW says so |
| `export_schemas` | Versioned delivery schema with changelog |

- **Commands:** `ConfigureDestination`, `VerifyDestination`, `PrepareBatch` (job), `GenerateDatasheet`, `MarkBatchReady`, `DeliverBatch`, `AcceptBatch`, `RequestBatchRework`, `AutoAcceptBatch` (job), `SupersedeBatch`, `ExpireBatchDownloads` (retention).
- **Queries:** `ListDeliveries` (L-15), `GetBatch` (L-16), `GetDatasheet`, `GetDeliverySchedule` (L-04).
- **Publishes:** `delivery.batch.prepared`, `delivery.batch.ready`, `delivery.batch.delivered`, `delivery.batch.accepted`, `delivery.batch.rework_requested`, `delivery.batch.superseded`, `delivery.datasheet.generated`, `delivery.destination.verified`, `delivery.destination.failed`.
- **Consumes:** `quality.item.finalised`, `quality.agreement.computed`, `labs.sow.signed`, `labs.project.phase_changed`.
- **Pages:** primary L-15, L-16. *Contributes:* L-01, L-04.
- **Upstream:** 13, 15, 16. **Downstream:** 13 (billing), 20, 22.

### 3.13 Module 22 · Communications (`comms`)

**Responsibility.** Every message we send, and only through versioned, linted templates (A-30): channel routing by preference with locked "rights" categories, rendering facts from the same queries as the target page, sending through providers, delivery tracking, the in-app notification centre (Action needed pinned until resolved), quiet hours and dedupe, and outbound lab webhooks.

| Entity | Notes |
|---|---|
| `templates`, `template_versions` | Channel, category, linked page, commitments, variables, lint result, approver; Legal approval for C2/C4/C5 templates |
| `messages` | Recipient, template version, channel, rendered snapshot, facts, `ref` `MSG-…`, triggering event |
| `message_deliveries` | Provider ID, status `queued`, `sent`, `delivered`, `bounced`, `complained`, `clicked` |
| `in_app_notifications` | Group `action_needed`, `pay`, `standing`, `engagements`; read at; resolved at |
| `notification_preferences` | Channel × category; rights categories locked on (E-48) |
| `quiet_hours`, `suppressions` | Recipient-local quiet hours; bounces and complaints |
| `webhook_endpoints`, `webhook_deliveries` | Lab endpoints, signing secrets, events, retries (L-17) |

- **Commands:** `PublishTemplateVersion`, `SendTestMessage`, `Notify` (called by event consumers), `DeliverMessage` (job), `ApplyProviderStatus` (ACL), `MarkNotificationRead`, `ResolveActionNotification`, `SetNotificationPreferences`, `Unsubscribe`, `RegisterWebhookEndpoint`, `RotateWebhookSecret`, `DeliverWebhook` (job).
- **Queries:** `ListNotifications` (E-55), `GetNotificationPreferences` (E-48), `ListTemplates` (A-30), `PreviewTemplate`, `GetMessageSnapshot`.
- **Publishes:** `comms.message.sent`, `comms.message.delivered`, `comms.message.bounced`, `comms.message.complained`, `comms.notification.resolved`, `comms.template.published`, `comms.webhook.delivered`, `comms.webhook.failed`.
- **Consumes:** the notification catalogue of S-25–S-30 (application, offer, standards change, ending notice, pay statement, pay late, account review, outcome, delivery ready, quality alert …) from 12, 13, 14, 16, 17, 18, 19, 21, 24.
- **Pages:** primary E-48, E-55, A-30, S-24, S-25, S-26, S-27, S-28, S-29, S-30.
- **Upstream:** all publishers (CF to their event schemas). **Downstream:** 24 (bounces), 18 (snapshots on DRs).

### 3.14 Module 23 · Content & Benchmarks (`content`)

**Responsibility.** Everything published as content: marketing and service pages, field pages, stories (with consent), guides, research articles and benchmarks, case studies, press, help articles and FAQ, the legal hub with versioned documents, the diligence document library, copy gating by commitment status, redirects, and the Open Floor community (v2). Content never contains a hand-typed statistic: figures are Ledger figure embeds.

| Entity | Notes |
|---|---|
| `documents`, `document_versions` | Type `page`, `field_page`, `service_page`, `story`, `guide`, `research_article`, `case_study`, `press_release`, `help_article`, `faq_entry`; slug; locale; owner; review-by date; immutable versions |
| `legal_documents`, `legal_document_versions` | Effective date, plain summary, diff, PDF; every version kept |
| `copy_gates` | String key → commitment → live and pre-live variants |
| `media_assets`, `consents` | Consented portraits and quotes; revocable |
| `benchmarks` | Published research datasets and evaluation results with method and n |
| `diligence_documents`, `document_requests` | L-26 library with access mode; NDA requests and questionnaires |
| `press_requests` | M-23 Open Door requests (C21) |
| `redirects` | Retired templates (M §0.4) |
| `floor_threads`, `floor_posts` | v2 (C12) |

- **Commands:** `DraftDocument`, `PublishDocument` (lint: banned words, unresolved placeholders, raw numbers), `RetireDocument`, `PublishLegalDocumentVersion` (Legal), `RecordConsent`, `RevokeConsent`, `PublishBenchmark`, `UploadDiligenceDocument`, `RequestDocument`, `SubmitPressRequest`, `PostToFloor` (v2).
- **Queries:** `GetPageByRoute`, `ListDocuments`, `GetLegalDocument`, `GetCopyGate`, `SearchHelpArticles`, `ListDiligenceDocuments`.
- **Publishes:** `content.document.published`, `content.document.retired`, `content.legal_document.published`, `content.copy_gate.changed`, `content.consent.revoked`, `content.press_request.submitted`, `content.document_request.submitted`.
- **Consumes:** `ops.commitment.claimability_changed`, `ledger.quarter.published`, `labs.engagement.opened` / `closed` (revalidate listing pages).
- **Pages:** primary M-01, M-02, M-03, M-06, M-07, M-08, M-09, M-10, M-11, M-12, M-14, M-15, M-16, M-17, M-22, M-23, M-24, M-30–M-42, S-13–S-23, L-26.
- **Upstream:** 20, 25, 13. **Downstream:** 24, marketing site.

### 3.15 Module 24 · Support (`support`)

**Responsibility.** Reach a person with a stated SLA: tickets for practitioners, labs and visitors, context links to the item in question, labelled optional AI answers (never in place of a person), lab account teams with deputies, the named Practitioner Advocate (D-49), and intake of privacy requests (E-49) with statutory clocks. Standing items are never tickets (D-53); they live in 18.

| Entity | Notes |
|---|---|
| `tickets` | `ref` `TK-…`; requester; topic; priority (labs P1–P4); status `open`, `waiting_on_requester`, `resolved`, `reopened`; SLA `SLA-SUPPORT-HUMAN` |
| `ticket_messages` | Author kind `staff`, `requester`, `ai` (labelled) |
| `ticket_links` | Statement line, brief, review, record entry, delivery batch |
| `ticket_ratings` | 1–5 and comment |
| `account_teams` | Lab org: delivery lead, research liaison, security contact, account executive, deputies, hours |
| `advocate_assignments` | Practitioner Advocate per practitioner or field |
| `privacy_requests` | Type `access`, `correct`, `restrict`, `object`, `erase`; statutory SLA |

- **Commands:** `OpenTicket`, `ReplyToTicket`, `DraftAiAnswer`, `AssignTicket`, `ResolveTicket`, `ReopenTicket`, `RateTicket`, `SetAccountTeam`, `AssignAdvocate`, `OpenPrivacyRequest`.
- **Queries:** `GetHelpHome` (E-52), `GetContactOptions` (E-53, with the SLA as a Ledger figure), `ListTickets` (E-54), `GetTicket`, `GetLabSupport` (L-25), `GetSupportQueue`.
- **Publishes:** `support.ticket.opened`, `support.ticket.replied`, `support.ticket.resolved`, `support.ticket.reopened`, `support.privacy_request.opened`.
- **Consumes:** `platform.sla_clock.breached`, `comms.message.bounced`, `iam.data_export.ready`.
- **Pages:** primary E-52, E-53, E-54, L-25. *Contributes:* M-16, S-06, S-07 (human route), E-39 (advocate card).
- **Upstream:** 23 (articles), 10. **Downstream:** 10 (privacy requests), 20.

### 3.16 Module 25 · Ops, Trust & Safety (`ops`)

**Responsibility.** Integrity and governance work that is not itself a practitioner-facing decision record: T&S signals and cases with evidence lockers and least-restrictive proposals (A-21, A-22), fraud findings (two-person, Legal, D-05), the protective-lock exception, Protected Assignments welfare (consents, exposure caps, step-away without penalty, counselling referrals, C14), the **Commitment Register** (C1–C22 owners, policies, parameters such as N days, sign-offs, claimability, enforcement test results, A-27), the ops queue overview (A-01), and Open Floor moderation (v2).

| Entity | Notes |
|---|---|
| `ts_signals` | Rule ID + version or report source, severity, subject; dismissal with DR |
| `ts_cases` | Type (`fraud`, `impersonation`, `account_sharing`, `undisclosed_ai_use`, `confidentiality`, `harassment`); stage `investigating`, `restriction_proposed`, `notice_sent`, `under_review`, `closed` |
| `case_findings`, `case_evidence_links` | Structured findings linked to evidence items (18) |
| `proposed_actions` | Scope, duration, pay effect, template; approval |
| `fraud_findings` | Two-person (Legal or T&S lead approver); the only gateway to forfeiting held pay |
| `protective_locks` | Account-takeover exception; notify ≤ 1 h; human review ≤ 1 bd |
| `protected_consents` | Categories, personal cap, warn-before flag (E-56) |
| `exposure_counters` | Minutes per practitioner per week on Protected briefs (from work sessions) |
| `welfare_requests`, `counselling_referrals` | Step-away, counselling, harmful-content reports; `SLA-WELFARE` |
| `commitments`, `commitment_parameters`, `commitment_signoffs`, `commitment_status_events`, `enforcement_test_results` | The register; parameters versioned; claimability `not_claimable`, `claimable`, `claimed`, `revoked` |
| `moderation_reports`, `moderation_actions` | v2, public log (C12) |

- **Commands:** `RecordSignal`, `DismissSignal`, `OpenCase`, `RequestPractitionerAccount`, `AddFinding`, `ProposeRestriction`, `ApproveRestriction` (calls 18's kernel commands `OpenAccountReview` and `ImposeRestriction` in the same transaction), `RecordFraudFinding`, `CloseCase`, `ApplyProtectiveLock`, `OptIntoProtectedAssignments`, `StepAwayFromProtected`, `RequestCounselling`, `AcknowledgeWelfareRequest`, `SetExposureCap`, `DefineCommitment`, `SetCommitmentParameter`, `SignOffCommitment`, `RevokeClaimability`, `RecordEnforcementTestResult`, `DecideModerationReport` (v2).
- **Queries:** `GetOpsHome` (A-01), `ListSignalsAndCases` (A-21), `GetCase` (A-22), `GetWelfareOverview` (A-23), `GetCommitmentRegister` (A-27), `GetCommitmentStatus` (copy gating), `GetCommitmentParameter`, `GetProtectedSettings` (E-56), `GetModerationLog` (A-28).
- **Publishes:** `ops.signal.recorded`, `ops.case.opened`, `ops.case.restriction_proposed`, `ops.case.restriction_approved`, `ops.case.fraud_finding_recorded`, `ops.case.closed`, `ops.protective_lock.applied`, `ops.protected.opted_in`, `ops.protected.stepped_away`, `ops.protected.cap_reached`, `ops.welfare_request.opened`, `ops.welfare_request.acknowledged`, `ops.commitment.parameter_changed`, `ops.commitment.claimability_changed`, `ops.moderation.action_published`.
- **Consumes:** `quality.investigation.finding_recorded`, `profile.credential.forgery_suspected`, `work.problem_report.submitted` (harmful content), `work.work_session.closed` (exposure), `platform.sla_clock.*` (queue overview), `ledger.metric_computation.completed` (commitment health), `iam.break_glass.invoked`.
- **Pages:** primary A-01, A-21, A-22, A-23, A-27, A-28, E-56. *Contributes:* M-07 and all gated copy (claimability), M-17.
- **Upstream:** 15, 16, 11, 20, 26. **Downstream:** 18, 15, 14, 23, 17.

### 3.17 Module 26 · Platform (`platform`)

**Responsibility.** Generic capabilities every module uses (the shared kernel): transactional outbox and idempotent consumers, job runs and schedules, the audit log (access and actions, mirrored per tenant), files and their classification and retention, SLA clocks with business calendars, retention execution with deletion receipts, search, first-party analytics, feature flags, configuration, reference data (countries, currencies, languages), reference codes, idempotency keys, the raw inbound-webhook inbox, and tenant security status (L-20).

| Entity | Notes |
|---|---|
| `outbox_events` | Envelope per `00_conventions.md` §8; append-only; relay cursor |
| `consumer_receipts` | Consumer × event ID processed (idempotent inbox) |
| `job_runs`, `schedules` | Every job run recorded with outcome; schedules declared in code and mirrored here |
| `audit_log` | **Append-only.** Actor, action, object, tenant, purpose, result, IP region; client slice exposed to L-19 |
| `files` | Bucket, path, SHA-256, size, MIME, classification, tenant, retention policy, scan status, deleted at, deletion receipt |
| `retention_policies`, `deletion_receipts` | Category → period, legal basis (D-08); receipt per executed deletion |
| `sla_definitions`, `sla_clocks`, `sla_clock_events` | Catalogue (Ops §0.4), clocks per subject, start/pause/resume/stop/breach with reasons |
| `business_calendars` | Jurisdiction holidays for business-day clocks |
| `feature_flags`, `config_parameters` | Versioned; commitment parameters live in 25 |
| `countries`, `currencies`, `languages` | Reference data |
| `reference_codes`, `idempotency_keys` | `ERR-…`; request de-duplication |
| `webhook_inbox` | Raw inbound provider payloads, signature result, processing status |
| `analytics_events`, `search_documents` | First-party events (consent-gated); full-text index |
| `tenant_security_profiles` | L-20: tier per project, region, pen-test date, attestation statuses |

- **Commands:** `AppendOutbox` (internal), `RelayOutbox` (job), `RecordAudit`, `RegisterUpload`, `FinaliseUpload`, `IssueSignedUrl`, `StartClock`, `PauseClock`, `ResumeClock`, `StopClock`, `ExplainBreach`, `SetFeatureFlag`, `SetConfigParameter`, `ExecuteRetention` (job), `IndexDocument`, `TrackEvent`, `ReceiveWebhook`.
- **Queries:** `GetAuditLog` (L-19, A-29), `GetAuditTrail` (object drawer), `GetClock`, `ListAtRiskClocks` (A-01), `GetTenantSecurity` (L-20), `Search`, `GetFlag`, `GetConfig`.
- **Publishes:** `platform.sla_clock.started`, `platform.sla_clock.paused`, `platform.sla_clock.resumed`, `platform.sla_clock.stopped`, `platform.sla_clock.at_risk`, `platform.sla_clock.breached`, `platform.file.scanned`, `platform.retention.executed`, `platform.incident.updated`.
- **Consumes:** none at domain level.
- **Pages:** primary L-19, L-20, S-06, S-07, S-08, S-12. *Contributes:* A-01, A-29, every page (flags, errors, audit drawer).
- **Upstream:** Supabase, job runner, providers. **Downstream:** every module (SK).

---

## 4. Page ownership index

Every one of the 189 blueprint pages has exactly one primary module (the owner of the state it renders and the commands it issues). Composite pages (E-15 Home, A-01 Ops home, L-01 Org home) are owned by the module listed and assemble other modules' queries.

| Module | Primary pages |
|---|---|
| 10 Identity & Access | S-01, S-02, S-03, S-04, S-05, S-10, E-09, E-49, E-50, E-51, L-17, L-21, A-29 |
| 11 Practitioner Profile & Credentials | E-02, E-03, E-04, E-06, E-07, E-08, E-10, E-47, A-04 |
| 12 Vetting & Qualification | E-01, E-05, E-11, E-13, E-14, A-02, A-03, M-13, S-11 |
| 13 Lab Accounts & Engagements | M-04, M-05, M-43, E-21, E-24, E-25, E-46, L-01, L-02, L-03, L-04, L-05, L-06, L-22, A-06, A-07, A-09 |
| 14 Panels, Matching & Staffing | E-15, E-16, E-17, E-18, E-19, E-20, E-40, E-44, M-18, M-19, L-07, L-08, L-09, A-05, A-08, A-10 |
| 15 Work Execution | W-01, W-02, W-03, W-04, W-06, W-07, W-08, E-12, E-23, E-31, S-09 |
| 16 Quality | W-05, E-22, E-26, E-27, E-28, E-45, L-10, L-11, L-12, L-13, L-14, L-23, L-24, M-44, A-11, A-12, A-13, A-14, A-15 |
| 17 Pay & Payouts | E-29, E-30, E-32, E-33, E-34, A-16, A-17, A-18, A-19, A-20 |
| 18 Standing & Appeals | E-39, E-41, E-42, E-43, A-24, A-25 |
| 19 Practice Record & Levels | E-35, E-36, E-37, E-38 |
| 20 Open Ledger | M-20, M-21, L-18, A-26 |
| 21 Delivery & Datasets | L-15, L-16 |
| 22 Communications | E-48, E-55, A-30, S-24, S-25, S-26, S-27, S-28, S-29, S-30 |
| 23 Content & Benchmarks | M-01, M-02, M-03, M-06, M-07, M-08, M-09, M-10, M-11, M-12, M-14, M-15, M-16, M-17, M-22, M-23, M-24, M-30, M-31, M-32, M-33, M-34, M-35, M-36, M-37, M-38, M-39, M-40, M-41, M-42, S-13, S-14, S-15, S-16, S-17, S-18, S-19, S-20, S-21, S-22, S-23, L-26 |
| 24 Support | E-52, E-53, E-54, L-25 |
| 25 Ops, Trust & Safety | E-56, A-01, A-21, A-22, A-23, A-27, A-28 |
| 26 Platform | S-06, S-07, S-08, S-12, L-19, L-20 |

Counts: 13 + 9 + 9 + 17 + 16 + 11 + 19 + 10 + 6 + 4 + 4 + 2 + 10 + 42 + 4 + 7 + 6 = **189**. Unnumbered candidate pages (D-66): Public Practice Record and Record verification page → 19; Reference letter document view → 19; Limited-access shell → 10 (shell state driven by 18); Settings index → 10; Annual tax documents → 17.

---

## 5. Canonical glossary

One name per concept. **Code name** is the identifier used in tables, events and TypeScript (singular). **UI label** is what users see, following the playbook lexicon (§5, §7.1). Words in the "Avoid" column must not appear in UI strings (A-30 lint) and should not appear in code either.

### 5.1 People and roles

| Term | Definition | Code name | UI label and notes | Avoid |
|---|---|---|---|---|
| Practitioner | A person who does expert work through us; global, not owned by any lab | `practitioner` | "Practitioner" | contributor, tasker, labeler, annotator, fellow, AI tutor, worker (in UI) |
| Applicant | A practitioner whose admission to a panel is not yet decided; a status, not a separate entity | `application.status` | "Applicant" on pre-admission pages | candidate (to practitioners) |
| Level | A step on the published ladder: Practitioner → Senior Practitioner → Referee → Standards Author → Panel Lead (C18) | `level` (`practitioner`, `senior_practitioner`, `referee`, `standards_author`, `panel_lead`) | Level names as written | rank, tier, badge |
| Referee | A practitioner at Referee level or above, qualified in a field, who reviews peers' work (C10) | `referee_qualification` | "Referee"; shown to practitioners as role + level + stable pseudonymous Referee ID (D-40) | QM, reviewer (alone), grader |
| Second Referee | A different field-qualified Referee who decides a challenge | `challenge.second_referee_id` | "a second Referee in your field" | — |
| Standards Author | Level that drafts and versions Standards with labs | `level = standards_author` | "Standards Author" | rubric writer |
| Panel Lead | Top level; leads a field panel, signs reference letters | `level = panel_lead` | "Panel Lead" | manager, supervisor |
| Lab | A client organisation; the tenant | `lab_org` | Practitioners see the **sector** ("Frontier AI lab") unless the client may be named (C13, D-74) | customer (in practitioner UI) |
| Lab user | A person acting for a lab, with a lab role | `lab_membership` | Role names per L-21 | — |
| Staff | A person acting for Pantheons AI in the ops console, with time-bound grants | `staff_member` | Role names per A-29 ("Delivery lead", "Vetting reviewer"…) | "our team" in classification-sensitive copy (playbook §10.2) |
| Independent reviewer | Staff (possibly external) eligible to decide an appeal because they were not involved | `staff_member` with `appeals_reviewer` grant | "a person who was not involved in the original decision" | — |
| Practitioner Advocate | Named staff role who helps practitioners and never decides their case (D-49) | `advocate_assignment` | "Practitioner Advocate" | — |
| Actor | Whoever performs a command: practitioner, lab member, staff, API key, system | `actor` | not shown | user (ambiguous) |
| Pseudonym | Stable per-audience code standing in for a practitioner's identity | `pseudonym` | `P-7Q2K` for labs; `RF-…` Referee ID for practitioners | initials avatars |

### 5.2 Work

| Term | Definition | Code name | UI label and notes | Avoid |
|---|---|---|---|---|
| Project | A lab's contracted body of work, governed by a SOW, with a phase | `project` | Labs see "Project"; practitioners never see the word | — |
| Engagement | A staffed offering of work within a project, with stated terms: rate and unit, hours/week, expected length, notice days, monitoring policy, sector; a project has one or more | `engagement` | "Engagement" to practitioners, always with length and notice terms | project (to practitioners), job, gig, role |
| Engagement listing | The public page for an open engagement (M-05) | `engagement_listing` | Marketing board and cards are labelled "Open briefs" (blueprint M-04); see open question Q-1 | job post |
| Panel | A field-based pool of admitted practitioners; opens only when forecast work supports it (C7) | `panel` | "Panel" | talent pool, network (for the pool), waiting list |
| Panel spec | A project's requirements for its practitioners (L-07) | `panel_spec` | "Panel requirements" | — |
| Project panel | The practitioners placed on a project's engagements; derived from placements, not stored | (query) | "Panel" in the lab portal | team |
| Admission | Acceptance into a panel (or onto its waitlist) by a human decision (C8) | `vetting_decision` (`admit`, `waitlist`) | "admitted", "in line for the next opening" | approved, hired |
| Waitlist | Ordered admitted-but-waiting entries when a panel is at capacity, or pre-account subscriptions (M-19) | `panel_membership.status = waitlisted`; `waitlist_subscription` | "You're in line for the next opening" / "Notify me" | "waiting list" (banned), empty queue |
| Offer | A proposal to a specific practitioner to join an engagement on a terms snapshot | `offer` | "Offer" | instant offer (without reason) |
| Placement | A practitioner's accepted participation in an engagement on locked terms; the subject of Rate Lock, notice and wind-down | `placement` | **Internal only.** Practitioners see "your engagement"; never show "placement" | contract (ambiguous with agreement), assignment |
| Item | The unit of lab content under judgment (a prompt with responses, a document, a code task) | `item` | Labs: "item"; practitioners never see it | data row, task |
| Brief | One item issued to one practitioner in one role, with its estimate, rate and pinned Standard version (`BR-…`); the brief *is* the assignment | `brief` | "Brief" | task (to practitioners), job, HIT, assignment |
| Brief type | The kind of judgment: pairwise, ranked, rubric grading, rubric authoring, reference response, code; flags for qualification and calibration | `brief_type` | "Pairwise preference", "Standard grading", … | — |
| Verdict | A practitioner's judgment on a specific output: the answers to a brief's questions | `submission.answers` | "Verdict" | label, rating |
| Submission | An immutable revision of a brief's verdict at the moment it was submitted (rework creates a new revision) | `submission` | "Submitted" | — |
| Item verdict | The final accepted verdict for an item, and how it was reached | `item_verdict` | Labs: "accepted verdict" | final label |
| Work log | The output-based record of time on a brief or other paid subject (C9) | `work_session`, `work_log_event` | "Work log" | timer, time tracking, monitoring, activity |
| Hold (Work log) | Automatic stop of the Work log after idle, recoverable with "Add time" | `work_log_event.type = held_idle` | "Work log held" | idle penalty |
| Skip | Leaving a brief unanswered with a reason; never scored; time paid | `skip` | "Skip brief" | — |
| Problem report | A practitioner's report that a brief is broken, unclear, harmful or inaccessible (W-08) | `problem_report` | "Report a problem" | ticket (it is not support) |
| Standard | The lab's versioned, clause-structured guideline and scoring scheme | `standard`, `standard_version`, `standard_clause` | "Standard v3.2", clauses shown as "§4.2" | rubric (in UI), guidelines (alone), instructions |
| Standard release | Publishing a new Standard version with reason, effective date and grace (C3) | `standard_release` | "Standards change notice" | silent update |
| Rule Lock | Work is judged against the Standard version it started under; changes need notice, reason and grace (C3) | rule, enforced in 13/15/16 | "Rule Lock" | — |
| Training module | Paid lesson and knowledge check on a Standard (E-21) | `training_module` | "Standards training" | course |
| Workflow | The routing graph from authoring to acceptance (L-06) | `workflow_version` | "Workflow" | pipeline (of people) |

### 5.3 Quality

| Term | Definition | Code name | UI label and notes | Avoid |
|---|---|---|---|---|
| Referee review | A Referee's decision on a submission: approve, request rework, escalate | `review` | "Review" (practitioner side, E-26/E-27) | QA check, audit |
| Review issue | A clause-cited problem pinned to part of a submission, must-fix or note | `review_issue` | "Issue" | flag (ambiguous) |
| Rework | A request to revise a submission, paid (C1), capped in rounds | `review.decision = rework_requested` | "Rework" | rejection |
| Challenge | A practitioner's written response to a Referee review, decided by a second Referee (C10) | `challenge` | "Challenge a review" | dispute (that is pay), appeal (that is Standing) |
| Review record | A practitioner's history of Referee review outcomes with evidence (E-26) | (query over `reviews`) | "Review record" | quality score, performance |
| Reference verdict | An adjudicated correct verdict used for accuracy and calibration | `gold_item` | "Reference verdict"; "gold set" allowed only in method notes | golden answer, ground truth (in UI) |
| Calibration round | A paid set of briefs comparing a practitioner's verdicts with reference verdicts | `calibration_round` | "Calibration round" | test, exam |
| Pilot | A lab's calibration batch with a go/no-go decision (L-10) | `pilot_round` | "Pilot" | — |
| Agreement | Inter-rater agreement (κ or α) with CI and n, reported against the expert ceiling | `agreement_snapshot` | "Agreement"; always with ceiling, n and method | accuracy (when meaning agreement) |
| Expert ceiling | Human–human agreement on the same task, the reference line for agreement | `agreement_snapshot.ceiling` | "Expert ceiling" | — |
| Authenticity signal | A non-decisive indicator of possible AI substitution or fraud | `authenticity_signal` | Not shown to practitioners unless it becomes evidence in an account review | detector result, "irregular activity" |
| Lab issue | Lab feedback routed through Referees (L-14) | `lab_issue` | "Issue" in the lab portal | complaint |

### 5.4 Pay

| Term | Definition | Code name | UI label and notes | Avoid |
|---|---|---|---|---|
| Pay | Money owed and paid to practitioners | `pay_line`, `payout` | "Pay" | payout (in UI), earnings opportunity, "up to $X" |
| Pay sheet | The published pay-setting method and rates (C17) | `rate_method_version`, `rate_card` | "Pay sheet" | rate card (in UI) |
| Rate Lock | No rate reduction during a placement (C3) | `placement.locked_rate` | "Rate Lock" | — |
| Whole-Time Pay | Every required minute is paid, overrun included up to a published cap (C1) | rule in 17 | "Whole-Time Pay" | — |
| Pay line | An append-only entitlement line of a given type | `pay_line` | Statement "line" (Brief · Paid qualification · Standards training · Calibration · Referee review · Wind-down · Late-pay credit · Adjustment · Held aside) | — |
| Pending | Pay accrued but not yet in a sent run; sub-states "Submitted (awaiting review)" and "Accepted (will be paid)" (D-26) | `pay_line_event` status | "Pending" with sub-state | — |
| Hold / held aside | Specific disputed lines kept aside, never forfeited without a human fraud finding (C5) | `hold` | "Held aside" | withheld, frozen, clawed back |
| Pay query | A practitioner's dispute about specific statement lines | `pay_dispute` | "Pay query" (`PQ-…`) | dispute (in UI), complaint |
| Pay cycle | A period with a published cutoff and pay date | `pay_cycle` | "Pay cycle" | — |
| Pay run | The batch that sends a cycle's pay; two-person approval | `pay_run` | Staff only | payroll (classification risk) |
| Statement | The immutable per-cycle document of a practitioner's lines | `statement` | "Pay statement" | invoice (practitioners are not invoicing at MVP) |
| Wind-down pay | Pay in lieu of the notice shortfall: shortfall days × expected hours × locked rate (C2, D-27) | `pay_line.type = wind_down` | "Wind-down pay" | severance (D-11) |
| Late-pay credit | Automatic compensation when pay misses the published date (C5, D-28) | `pay_line.type = late_credit` | "Late-pay credit" | — |

### 5.5 Standing and accountability

| Term | Definition | Code name | UI label and notes | Avoid |
|---|---|---|---|---|
| Good Standing | The due-process package: Notice · Reasons · Review · Paid in full (C2, C4, C5); also the default status | `standing_status = good_standing` | "Good Standing" (not "guarantee" until counsel confirms, playbook §7.1) | — |
| Standing status | Projection with four states matching the four colours | `standing_status` | `good_standing` (standing), `notice` (notice), `review` (review), `restricted` (restricted) | — |
| Ending notice | Notice that a placement ends, with days, wind-down amount, reason and contact (C2) | `ending_notice` | "Engagement notice" / "Your engagement ends on …" | offboarding, termination, deactivation |
| Change notice | Notice of a Standard, rate (up) or timeline change on an engagement (E-25) | `engagement_notice` | "Notice" with date and reason | — |
| Account review | A case shown to the practitioner with specific reasons, evidence, scope and pay effect (C4) | `account_review` | "Account review" (`AR-…`) | investigation (to practitioners), suspension, "irregular activity" |
| Restriction | A scoped limit on access, the least restrictive that addresses the risk | `restriction` | "What's restricted / what's not" | ban, removal, deactivation |
| Appeal | A practitioner's request for an independent human to review a decision (C4) | `appeal` | "Request a review" / "Ask for a review" | appeal (in UI headings is allowed but prefer the lexicon), final decision, no appeal |
| Decision Record (DR) | The append-only, hash-chained record of a consequential action (`DR-…`) | `decision_record` | "Decision reference DR-…" | — |
| Evidence item | An immutable, hashed artefact supporting a decision, visible to the practitioner unless a redaction reason applies | `evidence_item` | "Evidence" | — |
| Reason code | A controlled code with a practitioner label; never a stand-alone "quality" or "fit" | `reason_code` | The practitioner label | quality (alone), fit, calibration drift, irregular activity, performance (alone) |
| T&S case | An internal integrity investigation that may propose a restriction | `ts_case` | Staff only; practitioners see the resulting account review | — |
| Fraud finding | A two-person human finding; the only exception to C5 | `fraud_finding` | Named in the account review when it exists | — |
| SLA clock | A visible timer on a promise, in business days or hours | `sla_clock` | "Decision by Fri 25 Oct" (dates, not countdowns) | countdown |

### 5.6 Record, Ledger, governance, communications

| Term | Definition | Code name | UI label and notes | Avoid |
|---|---|---|---|---|
| Practice Record | The practitioner's verified, portable, NDA-safe record (C11) | `record_entry` set | "Practice Record", "Record" | profile, CV, portfolio |
| Record entry | One fact on the Record (engagement, qualification, level, letter) | `record_entry` | "Entry" | badge, achievement |
| Verify code | A code that lets anyone verify an entry or letter without an account | `verify_code` | `R7K-2QM-9XD` | — |
| Reference letter | A letter drafted from Record facts and signed by a field Panel Lead or Referee | `reference_letter` | "Reference letter" | recommendation |
| Open Ledger | The published, quarterly set of metrics (C6) | `ledger` module | "The Open Ledger" | transparency report, "transparent" |
| Ledger metric | A defined, versioned figure; canonical IDs are `LG-*` (blueprint M §0.6) | `metric_definition.key` | Ledger figure with definition, as-of and n | KPI (in public UI) |
| Ledger figure | The UI component rendering a metric value with definition, as-of and n | (component) | — | hand-typed numbers |
| Commitment | One of C1–C22 | `commitment` | Named commitment ("Rate Lock and Rule Lock") | promise (vague) |
| Commitment Register | Status of each commitment: owner, policy, enforcing system, metric, sign-offs, claimability | `commitments` (25) | Staff (A-27); public summary v1 (D-64) | — |
| Copy gate | A string variant switched by a commitment's claimability | `copy_gate` | Pre-live vs live copy | — |
| Protected Assignment | Opt-in sensitive work, premium-paid, exposure-capped, with counselling (C14) | `engagement.protected`, `protected_consent` | "Protected Assignment" | harmful tasks |
| Notification | An in-app message in the centre (E-55) | `in_app_notification` | Groups: Action needed · Pay · Standing · Engagements | — |
| Message | Any outbound email, SMS, push or in-app copy rendered from a template version | `message` | — | — |
| Template | A versioned, linted message definition | `template_version` | Staff only (A-30) | — |
| Tenant | A lab organisation as the unit of data segregation | `lab_org_id` | Labs see "tenant `<id>`" on L-20 | — |
| Security tier | Standard, Restricted, Isolated (L-02) | `project.security_tier` | Tier names | — |

---

## 6. Global high-level ERD

Entities and cardinalities across modules, split into four focused diagrams. Attributes are omitted (module docs hold the detailed ERDs, which are authoritative for columns). Each entity name here is the singular code name in upper case; its owning module is the one listing it in §3. Polymorphic references (`subject_type`, `subject_id`, e.g. on Decision Records, SLA clocks, files, audit log, work sessions) are noted in §6.5 rather than drawn.

### 6.1 Accounts, supply and admission

```mermaid
erDiagram
  USER ||--o| PRACTITIONER : "is"
  USER ||--o{ LAB_MEMBERSHIP : "holds"
  USER ||--o| STAFF_MEMBER : "is"
  LAB_ORG ||--o{ LAB_MEMBERSHIP : "has"
  STAFF_MEMBER ||--o{ ACCESS_GRANT : "receives"
  LAB_ORG ||--o{ API_KEY : "issues"
  PRACTITIONER ||--|| PRACTITIONER_IDENTITY : "has PII in"
  PRACTITIONER ||--o{ PRACTITIONER_FIELD : "practises"
  FIELD ||--o{ PRACTITIONER_FIELD : "classifies"
  PRACTITIONER ||--o{ CREDENTIAL : "claims"
  CREDENTIAL_TYPE ||--o{ CREDENTIAL : "types"
  CREDENTIAL ||--o{ CREDENTIAL_VERIFICATION : "verified by"
  PRACTITIONER ||--o{ IDENTITY_VERIFICATION : "completes"
  PRACTITIONER ||--o{ WORK_AUTHORISATION : "declares"
  PRACTITIONER ||--o{ PSEUDONYM : "is known as"
  PRACTITIONER ||--o{ APPLICATION : "submits"
  APPLICATION ||--o{ APPLICATION_STEP : "requires"
  APPLICATION }o--o| ENGAGEMENT : "targets"
  APPLICATION }o--o| PANEL : "targets"
  QUALIFICATION ||--o{ QUALIFICATION_ATTEMPT : "taken as"
  PRACTITIONER ||--o{ QUALIFICATION_ATTEMPT : "takes"
  QUALIFICATION_ATTEMPT ||--o| QUALIFICATION_RESULT : "yields"
  APPLICATION ||--o{ VETTING_DECISION : "decided by"
  FIELD ||--o{ PANEL : "defines"
  PANEL ||--o{ PANEL_MEMBERSHIP : "admits"
  PRACTITIONER ||--o{ PANEL_MEMBERSHIP : "belongs to"
  VETTING_DECISION ||--o| PANEL_MEMBERSHIP : "creates"
  PANEL ||--o{ WAITLIST_SUBSCRIPTION : "collects"
```

### 6.2 Labs, engagements and staffing

```mermaid
erDiagram
  LAB_ORG ||--o{ LEAD : "converted from"
  LAB_ORG ||--o{ PROJECT : "owns"
  PROJECT ||--o| PROJECT_SCOPE : "scoped by"
  PROJECT ||--o{ SOW_VERSION : "contracted by"
  SOW_VERSION ||--o{ SOW_SIGNATURE : "signed by"
  PROJECT ||--o{ STANDARD : "governed by"
  STANDARD ||--|{ STANDARD_VERSION : "versioned as"
  STANDARD_VERSION ||--|{ STANDARD_CLAUSE : "contains"
  STANDARD_VERSION ||--o| STANDARD_RELEASE : "released by"
  STANDARD_VERSION ||--o{ TRAINING_MODULE : "taught by"
  PROJECT ||--o{ WORKFLOW_VERSION : "routes by"
  PROJECT ||--|{ ENGAGEMENT : "offers"
  ENGAGEMENT ||--o| ENGAGEMENT_LISTING : "listed as"
  ENGAGEMENT ||--o{ ENGAGEMENT_NOTICE : "announces"
  PROJECT ||--o| PANEL_SPEC : "requires"
  ENGAGEMENT ||--o{ OFFER : "proposed in"
  PRACTITIONER ||--o{ OFFER : "receives"
  OFFER ||--o| PLACEMENT : "accepted as"
  PRACTITIONER ||--o{ PLACEMENT : "holds"
  ENGAGEMENT ||--o{ PLACEMENT : "staffed by"
  PLACEMENT ||--|{ PLACEMENT_ONBOARDING_STEP : "onboards via"
  PLACEMENT ||--o{ ENDING_NOTICE : "ended by"
  LAB_ORG ||--o{ INVOICE : "billed by"
  INVOICE ||--|{ INVOICE_LINE : "itemises"
```

### 6.3 Work, quality and delivery

```mermaid
erDiagram
  PROJECT ||--o{ ITEM : "holds"
  ENGAGEMENT ||--o{ ITEM : "queues"
  ITEM ||--o{ BRIEF : "issued as"
  PRACTITIONER ||--o{ BRIEF : "works"
  STANDARD_VERSION ||--o{ BRIEF : "pins"
  BRIEF ||--o| BRIEF_DRAFT : "drafts"
  BRIEF ||--o{ SUBMISSION : "revised as"
  BRIEF ||--o{ WORK_SESSION : "timed by"
  WORK_SESSION ||--|{ WORK_LOG_EVENT : "records"
  SUBMISSION ||--o{ TIME_CORRECTION : "corrected by"
  BRIEF ||--o{ PROBLEM_REPORT : "reported in"
  SUBMISSION ||--o{ REVIEW : "reviewed in"
  PRACTITIONER ||--o{ REVIEW : "referees"
  REVIEW ||--o{ REVIEW_ISSUE : "raises"
  STANDARD_CLAUSE ||--o{ REVIEW_ISSUE : "cited by"
  REVIEW ||--o{ CHALLENGE : "challenged by"
  CHALLENGE ||--o| CHALLENGE_DECISION : "decided by"
  PROJECT ||--o{ GOLD_SET : "measured by"
  GOLD_SET ||--|{ GOLD_SET_VERSION : "versioned as"
  GOLD_SET_VERSION ||--|{ GOLD_ITEM : "contains"
  ITEM ||--o| GOLD_ITEM : "referenced by"
  ENGAGEMENT ||--o{ CALIBRATION_ROUND : "calibrates"
  PROJECT ||--o{ PILOT_ROUND : "pilots"
  PROJECT ||--o{ AGREEMENT_SNAPSHOT : "measured in"
  ITEM ||--o| ITEM_VERDICT : "finalised as"
  PROJECT ||--o{ LAB_ISSUE : "raises"
  PROJECT ||--o{ DELIVERY_BATCH : "delivers"
  DELIVERY_BATCH ||--|{ BATCH_ITEM : "includes"
  ITEM_VERDICT ||--o{ BATCH_ITEM : "shipped as"
  DELIVERY_BATCH ||--o| DATASHEET : "documented by"
  DELIVERY_BATCH ||--|{ DELIVERY_FILE : "manifests"
```

### 6.4 Pay, Standing, Record and Ledger

```mermaid
erDiagram
  PRACTITIONER ||--o{ PAY_LINE : "is owed"
  PLACEMENT ||--o{ PAY_LINE : "generates"
  WORK_SESSION ||--o{ PAY_LINE : "priced as"
  RATE_CARD ||--o{ PAY_LINE : "rates"
  RATE_METHOD_VERSION ||--|{ RATE_CARD : "publishes"
  PAY_LINE ||--|{ PAY_LINE_EVENT : "moves through"
  PAY_CYCLE ||--o{ PAY_LINE : "collects"
  HOLD ||--|{ PAY_LINE : "holds aside"
  PAY_DISPUTE ||--o{ HOLD : "may create"
  PAY_CYCLE ||--o| PAY_RUN : "paid by"
  PAY_RUN ||--|{ PAY_RUN_ITEM : "contains"
  PAY_RUN_ITEM ||--o{ PAYOUT_ATTEMPT : "sent as"
  PRACTITIONER ||--o{ PAYOUT_METHOD : "registers"
  PAY_CYCLE ||--o{ STATEMENT : "summarised in"
  ENDING_NOTICE ||--o| WIND_DOWN_CALCULATION : "priced by"
  DECISION_RECORD }o--o{ EVIDENCE_ITEM : "cites"
  DECISION_RECORD ||--o| DECISION_RECORD : "reverses"
  TS_CASE ||--o{ DECISION_RECORD : "decided in"
  PRACTITIONER ||--o{ ACCOUNT_REVIEW : "subject of"
  ACCOUNT_REVIEW ||--|{ ACCOUNT_REVIEW_REASON : "states"
  ACCOUNT_REVIEW ||--o{ RESTRICTION : "imposes"
  ACCOUNT_REVIEW ||--o{ APPEAL : "reviewed by"
  APPEAL ||--o| APPEAL_DECISION : "decided by"
  APPEAL_DECISION ||--o{ REMEDY : "orders"
  PRACTITIONER ||--o{ STANDING_EVENT : "history"
  PRACTITIONER ||--o{ RECORD_ENTRY : "records"
  RECORD_ENTRY ||--o{ VERIFY_CODE : "verified by"
  PRACTITIONER ||--o{ REFERENCE_LETTER : "receives"
  PRACTITIONER ||--o{ LEVEL_ASSIGNMENT : "climbs"
  METRIC_DEFINITION ||--|{ METRIC_DEFINITION_VERSION : "versioned as"
  METRIC_DEFINITION_VERSION ||--o{ METRIC_VALUE : "computes"
  QUARTER_FREEZE ||--|{ METRIC_VALUE : "freezes"
```

### 6.5 Cardinality and reference notes

1. **Practitioner ↔ lab** is many-to-many only through placements (and briefs). No table links a practitioner to a lab directly; this keeps practitioners global and pseudonymous per tenant.
2. **Project → engagement is 1..n.** At MVP most projects have one engagement; split engagements when rate, field or brief type differ.
3. **Item → brief is 1..n** (dual authoring, rework issues new submissions, not new briefs). Calibration and qualification briefs use items owned by the qualification or calibration set, not by a lab project, so they carry `lab_org_id` only when the set is client-provided.
4. **Brief → submission is 1..n revisions;** at most one revision is "current". Review is per submission revision.
5. **Pay line → source** is polymorphic (`source_type`: `work_session`, `brief`, `calibration_round`, `training_module`, `review`, `ending_notice`, `referral`, `late_compensation`, `adjustment`, `hold_release`) with a unique constraint on (`source_type`, `source_id`, `line_type`) to make accrual idempotent.
6. **Decision Record → subject** is polymorphic (`subject_type`, `subject_id`) plus `subject_practitioner_id` when a practitioner is affected, so the practitioner's DRs can be listed without joins across schemas.
7. **Work session → subject** is polymorphic (`brief`, `review`, `training_module`, `calibration_round`, `screening_conversation`).
8. **SLA clock → subject**, **file → owner**, **audit log → object** are polymorphic by (`type`, `id`) and owned by 26.
9. **Tenant keys.** Every tenant-owned row carries `lab_org_id`; child tables reference the parent with a composite foreign key (`lab_org_id`, `parent_id`) so a row cannot point across tenants (see `00_conventions.md` §4).

---

## 7. Cross-module invariants

These are owned by one module but checked at module boundaries; each module doc restates the ones it enforces with its test name.

| # | Invariant | Owner | Enforced at |
|---|---|---|---|
| X1 | A placement's locked rate can never decrease; no command, API or migration path exists to lower it (C3) | 14 | Domain + DB check (`new >= old`) + no UPDATE grant on the rate column except via `RaisePlacementRate` |
| X2 | A brief is judged against the Standard version pinned at reservation; a later release cannot fail work submitted under an earlier version (C3, A-09) | 15, 16 | Brief pin immutable; review reads the pin |
| X3 | Every accepted submission keeps its pay; negative adjustments require a fraud-finding DR (C5) | 17 | Pay line append-only; `CreateAdjustment` guard |
| X4 | No hold without a linked case, review or dispute; no hold outlives its review (C5) | 17 | DB FK not null + SLA clock |
| X5 | No restriction without a reason code, ≥ 1 evidence item (or redaction reason), a review route and its SLA clock (C4) | 18 | `ImposeRestriction` guard + DR schema |
| X6 | No decision on an application, challenge or appeal by an automated actor or by an excluded person (C4, C8, C10) | 12, 16, 18 | Conflict exclusions + actor-kind check on DR |
| X7 | No account closes while pay is owed (C5) | 10 with 17 | `ScheduleAccountDeletion` → `GetPayOwed` |
| X8 | No ending notice is sent without a computed wind-down amount when notice is short (C2) | 14 with 17 | `IssueEndingNotices` fails closed |
| X9 | Admission beyond published intake becomes waitlist (C7); no forecast means waitlist only | 14, 12 | `DecideApplication` reads capacity |
| X10 | Lab-facing read models never expose direct identifiers or per-person time (C15, C20, D-07) | 13, 16, 14 | Read-model contract tests |
| X11 | Every published figure resolves to a Ledger metric definition version (C6) | 20, 23 | `GetLedgerFigure` is the only number source; content lint |
| X12 | Assignment of a Protected brief is blocked at the exposure cap and without opt-in (C14) | 15 with 25 | `ReserveNextBrief` guard |
| X13 | A level can be lowered only by an appeal decision or account review outcome (C18 via C4) | 19 with 18 | `ApplyLevelChangeFromAppeal` is the only downward path |

---

## 8. Open questions and naming decisions

| # | Question | Refs | Proposed answer | Needs |
|---|---|---|---|---|
| Q-1 | The public board (M-04) calls engagement listings "briefs", while the lexicon defines a brief as a unit of work. Keep the marketing shorthand or relabel the board "Open engagements"? | M-04, M-05, E-16, playbook §5.1 | Keep URLs (`/briefs`) and the "Open briefs" heading (it is the lexicon's recruiting word), but cards and listing pages say "engagement" for the offering and "brief" only for units of work. Code always uses `engagement_listing` | Design (D-70 family) |
| Q-2 | Two Ledger metric ID schemes (`LG-*` in M §0.6, `LED-*` in A-26) | M-20, A-26 | `LG-*` is canonical; A-26 examples map 1:1 | Research/Data (D-64) |
| Q-3 | Is a client-provided calibration or qualification set tenant data? | D-09, D-19 | Yes when client-provided (carries `lab_org_id`); our own qualification sets are platform-owned. Qualification answers never become gold items until D-09 is decided | Legal (D-09) |
| Q-4 | Does a challenge outcome on an application (E-14) go to 16 (challenge) or 18 (appeal)? | E-14, A-24, D-50 | Score-band disputes are challenges (16, C10); a decline decision itself is appealable (18, A-24 lists "application decline") | Ops (D-50) |
| Q-5 | Who owns the field and credential taxonomy? | D-46 | Module 11 holds it; Ops edits it; other modules read it | Ops (D-46) |
| Q-6 | Pay for submitted but not accepted briefs | D-26 | Model supports both: time accrues at submission as `submitted`, becomes payable on acceptance or (if D-26 adopts "pay all submitted time") on submission | Finance (D-26) |
| Q-7 | Wind-down expected-hours basis | D-27 | `wind_down_calculations` stores both inputs and the rule version; default rule: higher of offer hours and trailing 4-week average | Finance (D-27) |
| Q-8 | Separation of duties with a tiny team | C4, Ops §0.5, `01` K4 | External reviewer accounts in 10; claimability gate in 25 | Exec (D-73) |
| Q-9 | Lab billing inside 13 | L-22 | Keep in 13 until self-serve billing (v2) | Architecture |
