# 03 · Domain model and bounded contexts

*Principal architecture · 8 October 2026 · Status: baseline v1, amended by integration round 1 (`35_integration_resolutions.md`; ADR-0022, ADR-0024, ADR-0026) · Reads with: `00_conventions.md` (how), `01_system_overview.md` (why), module docs `10_*`–`26_*` (detail)*

This document fixes **the module list, what each module owns, how modules talk, the canonical vocabulary, and the global entity map**. Module documents (`10_*`–`26_*`) must not contradict its rules (§2, §5, §7); when one needs to, it raises an open question here first. For each module's own entities, statuses, commands and queries the module document is authoritative, and the §3 lists here are regenerated from the module documents (later from code manifests); the canonical event registry is `31` §3 (per `35` R-024, R-031, ADR-0022, ADR-0024).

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

1. A module reads another module's data only through that module's **queries** (in-process calls resolved via the query registry wired by the composition root; modules import only `@pantheons/contracts/<schema>` and never each other's packages, per `35` R-145, ADR-0026) or **reporting views** (`rv_<name>`, catalogue `34` §6.3; for 20 Open Ledger and analytics). It never selects from another schema's tables directly, and no foreign key crosses a module schema except into the shared kernel (`platform.files`, `platform.sla_clocks`, `platform.signing_keys`; R-021).
2. Queries may be called in any direction and inside the caller's transaction (they are read-only). Listed per module as "sync calls" where a command depends on one (e.g. 14 reads 17's `CalculateWindDown`, 12 reads 14's `GetPanelCapacity`, 10 reads 17's `GetPayOwed`).
3. A module never calls another module's command synchronously, with one exception: the **kernel commands**, which must be atomic with the caller's decision and run inside the caller's transaction as `security definer` functions:
   - 18 Standing: `RecordDecision`, `AttachEvidence`, `OpenAccountReview`, `ImposeRestriction`, `LiftRestriction`;
   - 26 Platform (synchronous, in the caller's transaction, `security definer`, writing only `platform` tables; per `35` R-026): outbox append, `RecordAudit`, clock commands (`StartClock`, `PauseClock`, `ResumeClock`, `StopClock`, `ExtendClock`), `RegisterUpload`, `FinaliseUpload`, `IssueSignedUrl`, `RequestFileDeletion`, `SetFileRetention`, `RecordDeletionReceipt`, `IndexDocument`, `RemoveDocument`, `CheckRateLimit`, idempotency keys, and `StreamDecryptedFile` (the decrypting read route for `age`-encrypted objects, R-078; added to this list with `RemoveDocument` in integration round 3, ADR-0033); kernel read helpers `platform.IsUnderLegalHold(scope)`, `platform.PreviewDueAt`, `app.uuid_v5`.
   These are the only cross-schema writes (`00_conventions.md` §2); the module-boundary lint allows exactly this list.
4. Every other cross-module state change is event-driven through the outbox: the producer commits, the consumer reacts in its own transaction.
5. Kernel commands themselves call only 26 (and 18's own tables), and none of them calls a module, so the synchronous command graph is acyclic.

---

## 3. Modules

Each subsection lists: responsibility; owned entities (detailed columns are in the module doc); public commands and queries; events published and consumed; pages served (**primary** owner of the page's state, then *contributing* modules); upstream and downstream.

**Regenerated 8 Oct 2026 (integration round 1); Publishes and Consumes lines regenerated again from `31` §3 in integration round 2** (the registry after all round-1 batches landed and round-2 consumer links were added; events are listed in `31` §3 order; 20's line stays prose because it never subscribes). Commands and Queries lines were regenerated in the same round from each module's §5.1 and §5.2 (names only, in table order); entity tables remain the round-1 snapshot until code manifests exist. Entity tables and the Commands, Queries, Publishes and Consumes lines were regenerated from each module document's §2.2, §5.1, §5.2, §5.3 and §5.4, with the decisions of `35_integration_resolutions.md` applied (R-024 entity and status acceptances, R-031 producer names win, R-032 consumer §5.4 is normative, R-033 to R-069 individual links, R-070 owed queries). Where this list and a module document disagree, the module document wins (R-024); once code exists, `pnpm events:catalogue` regenerates these lines from `events.ts`, `subscribers.ts` and the command and query manifests. Annotations that used to sit on these lines (why a module consumes an event) now live in the consumer's §5.4.

### 3.1 Module 10 · Identity & Access (`iam`)

**Responsibility.** Authenticate every actor; resolve them to an actor context (practitioner, lab member, staff, system, API key); answer "may this actor do this here?"; manage lab memberships, staff grants, API keys, MFA policy, account closure and data export. It owns *access*, not professional identity (11) or decisions about Standing (18).

| Entity | Notes |
|---|---|
| `users` | 1:1 with `auth.users`; actor kinds held, locale, time zone, status (`active`, `limited`, `deletion_scheduled`, `deleted`) |
| `contact_points` | Emails and phone numbers with verification time and channel (E-09); phone never used for auth (D-52) |
| `lab_memberships` | User × lab org × role × project scope; status `invited`, `active`, `suspended` |
| `lab_invitations` | Time-limited invites; guest links (L-03 external signer) |
| `sso_connections` | Per lab org: protocol, domain verification, enforced flag (paid trigger) |
| `staff_members` | Staff profile, team, field qualifications, `is_external` (contracted reviewers, approvers, auditor; R-087), `github_login` (unique, maps MDX publish approvers; R-089) |
| `roles`, `role_permissions` | Catalogue of lab and staff roles and permission verbs |
| `access_grants` | Staff × role × client scope × field scope × expiry; append-only history of grant/revoke |
| `access_requests`, `access_reviews` | Request/approve workflow; quarterly confirmations (A-29) |
| `api_keys` | Lab org, hashed secret, scopes, project restriction, expiry (required), IP allowlist, last used |
| `account_closures` | Scheduled deletions with cooling-off (D-23), blocked-by-pay-owed state (E-51); status moves `erasing` → `closed` only when every registered eraser has a receipt (R-123) |
| `data_export_requests` | E-49 exports, 48 h promise, 7-day download link |
| `contact_point_challenges` | One-time codes for phone verification (E-09) |
| `session_contexts` | Our view of each Supabase session: which actor kind it carries, its policy expiry and its revocation |
| `mfa_recovery_codes` | Ten single-use recovery codes per batch (S-04) |
| `auth_throttles` | Exact per-key attempt counters for **auth throttles only** (sign-in, OTP, MFA, recovery, phone codes); every other rate limit in the product is a 26 policy behind `RateLimitPort` and the kernel command… |
| `sign_in_attempts` | One row per "Continue" (S-01) so S-03 can resend without retyping and S-02 can notice a completion on another device |
| `permissions` | The catalogue of roles and `<resource>:<verb>` permissions (`00` §5.5) |
| `lab_access_policies` | Per-tenant sign-in policy (L-21 SSO and provisioning card) |
| `lab_membership_projects` | Project restriction for `project_scope = 'selected'` |
| `sso_connection_domains` | Per-tenant SAML or OIDC connection, mapped to a Supabase SSO provider (paid trigger, `02` row 6, OI-2) |
| `access_grant_revocations` | **Append-only.** Ends a grant before its expiry |
| `access_review_items` | Quarterly access review (A-29 Reviews tab; 01 §3.1 "quarterly access review completed on time") |
| `conflict_declarations` | **Append-only.** A person's own declaration of a relationship that must exclude them from decisions (Ops §0.5): a staff member, Panel Lead or Referee declares a personal, financial or employment link with another… |
| `api_key_projects` | Lab API credentials (L-17, v1; schema shipped at MVP so `ActorKind = 'api_key'` is real from day one) |

- **Commands:** `RequestSignIn`, `CompleteSignIn`, `SelectLabOrg`, `EnrollMfaFactor`, `RemoveMfaFactor`, `UseRecoveryCode`, `RegenerateRecoveryCodes`, `ResetMfaForUser`, `RevokeSession`, `RevokeOtherSessions`, `ReportUnrecognisedSignIn`, `ExtendSession`, `AddContactPoint`, `VerifyContactPoint`, `RemoveContactPoint`, `InviteLabMember`, `ResendLabInvitation`, `RevokeLabInvitation`, `AcceptLabInvitation`, `ChangeLabMemberRole`, `SuspendLabMember`, `ReinstateLabMember`, `RemoveLabMember`, `SetLabAccessPolicy`, `ConfigureSso`, `SubmitSsoConnection`, `VerifySsoDomain`, `SetSsoEnforcement`, `DisableSso`, `CreateApiKey`, `RotateApiKey`, `RevokeApiKey`, `AuthenticateApiKey`, `CreateStaffMember`, `OffboardStaffMember`, `RequestStaffAccess`, `WithdrawStaffAccessRequest`, `GrantStaffAccess`, `ApproveStaffAccessSecond`, `DenyStaffAccess`, `RevokeStaffAccess`, `InvokeBreakGlass`, `OpenQuarterlyAccessReview`, `ConfirmAccessReviewItem`, `RevokeAccessReviewItem`, `RequestDataExport`, `MarkDataExportReady`, `MarkDataExportFailed`, `DownloadDataExport`, `ScheduleAccountDeletion`, `CancelAccountDeletion`, `ReevaluateAccountClosure`, `ExecuteAccountDeletion`, `CompleteAccountDeletion`, `ConfirmAccountErasures`, `SetAccessLimited`, `ClearAccessLimited`, `DeclareConflict`, `EndConflictDeclaration`, `MarkContactPointBouncing`, `RecordProtectiveLockRequirements`.
- **Queries:** `GetActorContext`, `CheckPermission`, `GetSignInStatus`, `GetGatedRouteContext`, `GetSessionExpiry`, `ListSessions`, `GetMfaStatus`, `GetSecurityEvents`, `GetPrivacyOverview`, `GetDataExportStatus`, `GetAccountClosureStatus`, `ListLabMembers`, `GetLabAccessSettings`, `ListStaffWithTenantAccess`, `ListApiKeys`, `ListStaffGrants`, `ListAccessRequests`, `GetAccessReview`, `GetRolesMatrix`, `ListEligibleStaff`, `GetContactPointConsents`, `GetDeliveryAddress`, `ExportPractitionerData`, `RequireRecentMfa`, `FindUserByContactHash`, `GetReportingLine`, `ListDeclaredConflicts`.
- **Publishes:** `iam.access_request.submitted`, `iam.access_review.opened`, `iam.account_deletion.cancelled`, `iam.account_deletion.completed`, `iam.account_deletion.erasure_confirmed`, `iam.account_deletion.scheduled`, `iam.api_key.created`, `iam.api_key.revoked`, `iam.auth_email.sent`, `iam.break_glass.invoked`, `iam.contact_point.verified`, `iam.data_export.ready`, `iam.data_export.requested`, `iam.lab_member.invited`, `iam.lab_member.joined`, `iam.lab_member.role_changed`, `iam.lab_member.suspended`, `iam.mfa_factor.enrolled`, `iam.mfa_factor.removed`, `iam.sign_in.new_device`, `iam.sso_connection.changed`, `iam.staff_access.expired`, `iam.staff_access.granted`, `iam.staff_access.revoked`, `iam.unrecognised_sign_in.reported`, `iam.user.created`.
- **Consumes:** `profile.practitioner.created`, `labs.lab_org.created`, `staffing.placement.ended`, `pay.balance.settled`, `pay.payout_method.changed`, `standing.status.changed`, `comms.message.bounced`, `ops.protective_lock.applied`, `ops.protective_lock.released`, `ops.protective_lock.reviewed`; own: `iam.data_export.requested`.
- **Sync calls:** `pay.GetPayOwed` before `ScheduleAccountDeletion` (C5 closure guard; includes held lines, R-114); `platform.IsUnderLegalHold` in `ExecuteAccountDeletion` (R-122).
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
| `identity_verifications` | Provider session reference, status, check outcomes, biometric retention date (D-08); no identity-document images are stored (R-091) |
| `work_authorisations` | Country of residence, tax residency, right-to-work declaration (D-02), status |
| `background_checks` | v1: consent, provider ref, result `clear` / `review`, reuse policy (D-20) |
| `availability` | Hours/week, time zone, start date; private minimum rate (money); looking-for-work snooze until |
| `pseudonyms` | Practitioner × audience scope (lab org, or `referee` network) → stable code (`P-7Q2K`, `RF-…`) |
| `fields`, `credential_types`, `registries` | Taxonomy and registry coverage (A-04 coverage tab); reference data published to other modules. Languages are reference data in `platform.languages`; 11 owns only `practitioner_languages` (per `35` R-006) |
| `practitioner_languages` | Language and level (E-02) |
| `professional_links` | LinkedIn, ORCID, registry listing, portfolio (E-01, E-47) |
| `taxonomy_versions` | Versioned expertise taxonomy (`draft`, `published`, `superseded`; D-46) |
| `registry_coverages` | Primary sources and what they cover (A-04 coverage tab, E-03 method row, M-37 "How we verify") |
| `taxonomy_suggestions` | "Can't find your field? Describe it" (E-02) |
| `pool_index` | Projection for pool counts (L-02, L-07, L-08) and Ledger reporting views |
| `work_authorisation_texts` | Companion text table for typed declaration details, keyed by hash (R-126) |

- **Commands:** `CreatePractitioner`, `ImportCv`, `ApplyCvParseResult`, `RetryCvParse`, `ConfirmParsedProfile`, `UpdateProfile`, `SetFields`, `SuggestTaxonomyEntry`, `AddCredential`, `UpdateCredential`, `WithdrawCredential`, `ResolveCredentialAttention`, `StartCredentialCheck`, `RecordCredentialVerification`, `ProposeForgeryReferral`, `ApproveForgeryReferral`, `ExpireCredential`, `StartIdentityVerification`, `ApplyIdentityVerificationResult`, `RequestManualIdentityReview`, `DecideManualIdentityReview`, `RequestLegalNameChange`, `ApplyLegalNameChange`, `DeclareWorkAuthorisation`, `RequireBackgroundCheck`, `StartBackgroundCheck`, `DeclineBackgroundCheck`, `ApplyBackgroundCheckResult`, `DecideBackgroundCheckReview`, `SetAvailability`, `SetPrivateMinimumRate`, `PauseLookingForWork`, `ResumeLookingForWork`, `ClaimHandle`, `EnsurePseudonym`, `DraftTaxonomyVersion`, `PublishTaxonomyVersion`, `ResolveTaxonomySuggestion`, `UpsertRegistry`, `SetRegistryCoverage`, `RetireRegistry`, `RevealPii`, `ClosePractitioner`, `ErasePractitionerPii`.
- **Queries:** `GetProfile`, `GetVerificationStatus`, `GetReusableSteps`, `EvaluateCredentialRequirements`, `GetCredentialCase`, `ListCredentialQueue`, `ListIdentityReviews`, `GetRegistryCoverage`, `GetAvailability`, `GetPseudonyms`, `GetPseudonymousProfile`, `CountVerifiedPool`, `GetTaxonomy`, `GetIdentitySummary`, `ListRecordCredentials`, `GetCohortAttributes`, `GetCredentialMix`, `ExportPractitionerData`.
- **Publishes:** `profile.availability.changed`, `profile.background_check.completed`, `profile.background_check.declined`, `profile.background_check.expired`, `profile.background_check.required`, `profile.background_check.started`, `profile.credential.added`, `profile.credential.discipline_flag_found`, `profile.credential.duplicate_detected`, `profile.credential.expired`, `profile.credential.forgery_suspected`, `profile.credential.needs_attention`, `profile.credential.unverifiable`, `profile.credential.updated`, `profile.credential.verified`, `profile.credential.withdrawn`, `profile.cv.parse_failed`, `profile.cv.parsed`, `profile.cv.uploaded`, `profile.handle.claimed`, `profile.identity_verification.failed`, `profile.identity_verification.manual_review_requested`, `profile.identity_verification.passed`, `profile.identity_verification.referred`, `profile.identity_verification.started`, `profile.looking_for_work.paused`, `profile.looking_for_work.resumed`, `profile.practitioner.closed`, `profile.practitioner.created`, `profile.profile.updated`, `profile.registry_coverage.changed`, `profile.taxonomy_version.published`, `profile.work_authorisation.declared`.
- **Consumes:** `iam.account_deletion.completed`, `iam.user.created`, `staffing.offer.accepted`, `staffing.offer.sent`, `pay.pay_line.accrued`, `platform.file.scanned`.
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
| `application_intents` | E-01 form values before the account exists (D-13 "after confirmation" path) |
| `application_events` | The E-05 timeline ("Applied 9 Oct · Profile complete 9 Oct · Identity verified 10 Oct…"), including every email we sent (S-24 rule) |
| `qualification_versions` | `qualifications` is the stable identity; `qualification_versions` is a **versioned document** (mutable while `draft`, immutable from `published`; trigger `qualification_versions__immutable_after_publish`) |
| `qualification_brief_grades` | Per-brief criterion grades ingested from 16's Referee reviews |
| `qualification_result_criteria` | One row per criterion (E-14 Evidence cards) |
| `vetting_decision_drafts` | Decision in preparation: the A-03 decision panel, the preview sheet, the second-reviewer step, and rule proposals |
| `case_notes` | Internal notes thread on A-03 |
| `eligibility_check_counts` | Daily counter of eligibility checks (S-11 region-request demand, D-64) |
| `vetting_texts` | Erasable companion for free text referenced by hash from append-only rows (reasoning, what would change, criterion reasons, result summaries, band override reasons) |

- **Commands:** `StartApplicationIntent`, `ConvertApplicationIntent`, `StartApplication`, `WithdrawApplication`, `RefreshApplicationChecklist`, `MarkApplicationComplete`, `AssignApplication`, `AddCaseNote`, `RequestMoreInformation`, `ProvideRequestedInformation`, `DraftVettingDecision`, `DecideApplication`, `ApproveVettingDecision`, `ReturnVettingDecision`, `DiscardVettingDecisionDraft`, `ProposeCapacityWaitlist`, `ConfirmCapacityWaitlist`, `ProposeEligibilityDecline`, `ApplyAppealOutcome`, `ProposeDecisionAfterResultRevision`, `DraftQualificationVersion`, `PublishQualificationVersion`, `RetireQualification`, `LinkQualificationToEngagement`, `UnlinkQualificationFromEngagement`, `PublishScoreBandScheme`, `StartQualificationAttempt`, `SubmitQualificationAttempt`, `WithdrawQualificationAttempt`, `ExpireQualificationAttempt`, `RecordQualificationGrade`, `AssignQualificationGrader`, `IssueQualificationResult`, `ReviseQualificationResult`, `ChooseScreeningFormat`, `ScheduleScreeningConversation`, `StartScreeningConversation`, `CompleteScreeningConversation`, `FlagScreeningConversation`, `ResolveScreeningFlag`, `CancelScreeningConversation`, `RevealScreeningRecording`, `GenerateAiAssistSummary`, `ApplyAiAssistSummary`, `SetJurisdictionEligibility`.
- **Queries:** `GetApplyCard`, `GetPendingApplicationIntent`, `GetApplicationStatus`, `ListApplications`, `ListQualifications`, `GetQualification`, `GetQualificationRunSpec`, `GetQualificationResult`, `GetResultIssueForm`, `GetApplicantQueue`, `GetApplicantCase`, `GetVettingQueueCounts`, `GetScreeningConversation`, `CheckEligibility`, `ListJurisdictionEligibility`, `ExportPractitionerData`.
- **Publishes:** `vetting.application.checklist_reopened`, `vetting.application.completed`, `vetting.application.decided`, `vetting.application.information_provided`, `vetting.application.information_requested`, `vetting.application.started`, `vetting.application.withdrawn`, `vetting.jurisdiction.eligibility_changed`, `vetting.qualification.invited`, `vetting.qualification.published`, `vetting.qualification.retired`, `vetting.qualification_attempt.expired`, `vetting.qualification_attempt.started`, `vetting.qualification_attempt.submitted`, `vetting.qualification_attempt.withdrawn`, `vetting.qualification_result.issued`, `vetting.screening_conversation.booked`, `vetting.screening_conversation.completed`.
- **Consumes:** `iam.account_deletion.completed`, `iam.contact_point.verified`, `profile.background_check.completed`, `profile.background_check.declined`, `profile.background_check.expired`, `profile.background_check.required`, `profile.background_check.started`, `profile.credential.added`, `profile.credential.expired`, `profile.credential.needs_attention`, `profile.credential.unverifiable`, `profile.credential.updated`, `profile.credential.verified`, `profile.credential.withdrawn`, `profile.cv.parsed`, `profile.identity_verification.failed`, `profile.identity_verification.manual_review_requested`, `profile.identity_verification.passed`, `profile.practitioner.closed`, `profile.practitioner.created`, `profile.profile.updated`, `profile.work_authorisation.declared`, `labs.engagement.closed`, `labs.engagement.requirements_changed`, `staffing.panel.intake_changed`, `staffing.panel_membership.admitted`, `staffing.panel_membership.waitlisted`, `work.brief.reported`, `work.brief.returned`, `work.brief.submitted`, `work.brief.voided`, `quality.challenge.decided`, `quality.review.approved`, `quality.review.rework_requested`, `standing.appeal.decided`, `platform.file.scanned`, `platform.sla_clock.breached`.
- **Sync calls:** `staffing.GetPanelCapacity` inside `DecideApplication`; `pay.GetRateCard` for qualification rate snapshots (R-100); `standing.RecordDecision`.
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
| `standards`, `standard_versions`, `standard_clauses` | Clause-structured Standard; version states `draft`, `in_review`, `scheduled`, `live`, `superseded`, `withdrawn` (terminal, from `scheduled` only, DR `STD-CHANGE/withdraw`; per `35` R-011); immutable once scheduled; content hash |
| `standard_releases` | Change type, practitioner-facing reason, effective date, grace, grandfathering, retraining flag, approvals (lab approver + our Standards Author, D-44; two-person) |
| `training_modules` | Lessons and knowledge checks per Standard version; paid estimate (C1) |
| `workflows`, `workflow_versions` | Review routing graph (default read-only at MVP, editable v1) |
| `engagements` | Offering within a project: required fields/credentials, brief types, rate card ref, hours/week, expected length, notice days, monitoring policy (C9), sector label, eligible countries, places, Protected flag (C14), proctoring disclosure (D-72), `wind_down_billing` (`absorbed` default, `billed_at_cost`; R-104); status `draft`, `open`, `closed`, `ended` |
| `engagement_listings` | Public slug, SEO indexability, status line ("Open · 12 places"), closed-at; closed pages kept read-only (D-70) |
| `engagement_notices` | E-25 changelog: Standard release, rate increase, timeline change, pause; date and reason |
| `billing_accounts`, `invoices`, `invoice_lines` | L-22; line types incl. wind-down (D-33) and zero-cost rework lines |
| `project_scope_steps` | One row per wizard step, so co-editors conflict per step, not per wizard |
| `sow_signature_texts` | Erasable companion for signer identity |
| `standard_clause_comments` | Clause-anchored comment threads on a Standard version; only resolution columns change |
| `standard_version_approvals` | Append-only approvals of a Standard version (lab approver and our Standards Author, D-44) |
| `engagement_notice_acknowledgements` | Append-only practitioner acknowledgements of E-25 notices |
| `usage_records` | What happened that may be billed |
| `usage_allocations` | Ensures each usage record is billed at most once |
| `invoice_payments` | Append-only lab payments recorded against invoices |

- **Commands:** `SubmitLead`, `AttachLeadBooking`, `RecordLeadContact`, `QualifyLead`, `DisqualifyLead`, `ConvertLead`, `UpdateLabOrg`, `SuspendLabOrg`, `ReinstateLabOrg`, `CloseLabOrg`, `CreateProjectScope`, `SaveScopeStep`, `SubmitScopeForReview`, `StartScopeReview`, `ReturnScopeForChanges`, `WithdrawScope`, `CreateProject`, `AdvanceProjectPhase`, `PauseProject`, `ResumeProject`, `ArchiveProject`, `SetProjectBillingRef`, `DraftSowVersion`, `EditSowDraft`, `SendSow`, `CommentOnSowClause`, `ResolveSowComment`, `RequestSowChanges`, `SignSow`, `ApplySignatureEnvelopeResult`, `RecordExternalSignature`, `WithdrawSowVersion`, `VoidSow`, `DraftStandardVersion`, `SaveStandardClause`, `ReorderStandardClauses`, `RemoveStandardClause`, `CommentOnStandardClause`, `SubmitStandardVersionForApproval`, `ApproveStandardVersion`, `PublishStandardRelease`, `MakeReleaseEffective`, `WithdrawStandardRelease`, `RetireStandard`, `DraftTrainingModule`, `EditTrainingModule`, `PublishTrainingModule`, `RetireTrainingModule`, `SaveWorkflowVersion`, `DefineEngagement`, `OpenEngagement`, `ReviseEngagementListing`, `CloseEngagement`, `DiscardEngagement`, `RaiseEngagementRate`, `IssueEngagementNotice`, `WithdrawEngagementNotice`, `AcknowledgeEngagementNotice`, `SetBillingAccount`, `RecordUsage`, `AddBillingMilestone`, `PrepareInvoiceDraft`, `IssueInvoice`, `RecordLabPayment`, `MarkInvoiceOverdue`, `VoidInvoice`, `IssueCreditNote`.
- **Queries:** `GetOrgHome`, `GetScopeImpact`, `GetProjectScope`, `GetProject`, `GetSow`, `GetSowDiff`, `GetStandardVersion`, `GetStandardDiff`, `GetPinnedStandard`, `GetStandardChangeImpact`, `ListStandardVersions`, `GetTrainingModule`, `GetWorkflow`, `GetEngagementTerms`, `ListEngagementListings`, `GetEngagementListing`, `ListEngagementNotices`, `ListProjects`, `ListLeads`, `GetLead`, `ListDemandSchedule`, `GetControlRoom`, `ListInvoices`, `GetInvoice`, `GetBillingSummary`, `GetLabOrgSetup`, `ExportPractitionerData`.
- **Publishes:** `labs.billing_account.changed`, `labs.engagement.closed`, `labs.engagement.opened`, `labs.engagement.rate_raised`, `labs.engagement.requirements_changed`, `labs.engagement_listing.revised`, `labs.engagement_notice.acknowledged`, `labs.engagement_notice.issued`, `labs.engagement_notice.withdrawn`, `labs.invoice.issued`, `labs.invoice.overdue`, `labs.invoice.paid`, `labs.lab_org.created`, `labs.lead.submitted`, `labs.project.created`, `labs.project.pause_deadline_reached`, `labs.project.paused`, `labs.project.phase_changed`, `labs.project.resumed`, `labs.project_scope.returned`, `labs.project_scope.submitted`, `labs.sow.changes_requested`, `labs.sow.sent`, `labs.sow.signed`, `labs.standard_release.effective`, `labs.standard_release.published`, `labs.standard_release.withdrawn`, `labs.standard_version.approved`, `labs.standard_version.submitted`, `labs.training_module.published`, `labs.workflow_version.saved`.
- **Consumes:** `iam.account_deletion.completed`, `staffing.panel_spec.confirmed`, `work.time_correction.decided`, `work.work_session.closed`, `quality.item.finalised`, `quality.lab_issue.resolved`, `quality.pilot.decided`, `pay.pay_line.accepted`, `delivery.batch.accepted`, `delivery.batch.rework_requested`, `delivery.batch.superseded`.
- **Sync calls:** `pay.GetRateCard` for engagement rate snapshots (R-100); `pay.CalculateWindDown` with `mode = 'projection'` for the SOW "Ending early" clause (R-103).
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
| `expected_wait_publications` | Every published expected wait (A-05 → M-19, E-05, E-19, W-07) |
| `waitlist_notifications` | One row per subscription per opening it was told about ("one email when briefs open", M-19) |
| `panel_spec_requirements` | Requirement rows of a spec version |
| `panel_spec_composition_targets` | Optional practice-setting mix targets (L-07 §3) |
| `matching_policy_versions` | The published matching method (factor order and parameters, no weights) |
| `candidate_features` | Projection: one row per practitioner with the facts matching needs, refreshed from owning modules' queries when their events arrive, plus a nightly full rebuild |
| `match_runs` | One evaluation of one engagement against the candidate pool under one policy version |
| `offer_revisions` | Immutable terms snapshots |
| `placement_rate_changes` | Every change to a placement's locked rate (upward only) and hours |
| `ending_notice_batches` | One A-10 operation: scope, reason, calculator snapshot, approvals |
| `ending_notice_amendments` | Changes after issue: only later end dates, larger amounts or added information (E-40 "Notice changed") |
| `document_signature_texts` | Companion text table for typed signature names, keyed by hash (R-126) |

- **Commands:** `CreatePanel`, `SetPanelIntake`, `PublishExpectedWait`, `ComputeDemandForecasts`, `AdmitToPanel`, `WaitlistForPanel`, `PromoteFromWaitlist`, `LeavePanel`, `SubscribeToWaitlist`, `ConfirmWaitlistSubscription`, `UnsubscribeFromWaitlist`, `NotifyWaitlist`, `DraftPanelSpec`, `SavePanelSpecDraft`, `ConfirmPanelSpec`, `RequestPanelSpecChange`, `DraftMatchingPolicy`, `PublishMatchingPolicy`, `RefreshCandidateFeatures`, `ComputeMatches`, `ComposeOffer`, `SendOffers`, `ReviseOffer`, `WithdrawOffer`, `AcceptOffer`, `DeclineOffer`, `ExpireOffer`, `SignEngagementDocuments`, `CountersignDocument`, `StartPlacement`, `CompleteOnboardingStep`, `MarkPlacementReady`, `RaisePlacementRate`, `ReducePlacementHours`, `ExtendPlacement`, `RequestPlacementEnd`, `PrepareEndingNotices`, `IssueEndingNotices`, `ApproveEndingNotices`, `RejectEndingNotices`, `IssueEndingNotice`, `RetryBlockedNotices`, `CancelEndingNotices`, `AmendEndingNotice`, `AcknowledgeEndingNotice`, `WithdrawEndingNotice`, `EndPlacement`, `IssuePlannedEndNotices`, `CreateReferralLink`, `RevokeReferralLink`, `SendReferralInvite`, `AttributeReferral`, `QualifyReferral`, `DisqualifyReferral`.
- **Queries:** `GetPractitionerHome`, `ListBoardForPractitioner`, `GetMatchExplanation`, `GetOffer`, `GetSigningDocuments`, `GetPanelOutlook`, `GetPanelStatus`, `GetOnboarding`, `GetPlacementTerms`, `ListActivePlacements`, `ListLivePlacements`, `GetPlacementSummary`, `CountDirectoryViews`, `ListReferralLinks`, `ExportPractitionerData`, `GetEndingNotice`, `GetCapacityPlanner`, `GetPanelCapacity`, `GetStaffing`, `ReplayMatchRun`, `GetWindDownPlan`, `GetPanelBuilder`, `GetEngagementStaffingCounts`, `GetDirectory`, `GetReferrals`, `GetInvite`, `GetWaitlistContact`.
- **Publishes:** `staffing.match_run.completed`, `staffing.matching_policy.published`, `staffing.offer.accepted`, `staffing.offer.declined`, `staffing.offer.expired`, `staffing.offer.revised`, `staffing.offer.sent`, `staffing.offer.withdrawn`, `staffing.offer_parity.flagged`, `staffing.panel.expected_wait_published`, `staffing.panel.forecast_computed`, `staffing.panel.intake_changed`, `staffing.panel_membership.admitted`, `staffing.panel_membership.expected_wait_slipped`, `staffing.panel_membership.left`, `staffing.panel_membership.waitlisted`, `staffing.panel_spec.confirmed`, `staffing.placement.ended`, `staffing.placement.ending_notice_amended`, `staffing.placement.ending_notice_issued`, `staffing.placement.ending_notice_withdrawn`, `staffing.placement.extended`, `staffing.placement.rate_raised`, `staffing.placement.ready`, `staffing.placement.started`, `staffing.referral.attributed`, `staffing.referral.not_eligible`, `staffing.referral.qualified`, `staffing.referral_link.created`, `staffing.waitlist.confirmed`, `staffing.waitlist.demand_signal`, `staffing.waitlist.notified`, `staffing.waitlist.subscribed`.
- **Consumes:** `iam.account_deletion.cancelled`, `iam.account_deletion.completed`, `iam.account_deletion.scheduled`, `iam.mfa_factor.enrolled`, `iam.user.created`, `profile.availability.changed`, `profile.background_check.completed`, `profile.background_check.declined`, `profile.background_check.expired`, `profile.background_check.required`, `profile.background_check.started`, `profile.credential.expired`, `profile.credential.needs_attention`, `profile.credential.verified`, `profile.identity_verification.passed`, `profile.looking_for_work.paused`, `profile.looking_for_work.resumed`, `profile.practitioner.created`, `profile.profile.updated`, `profile.work_authorisation.declared`, `vetting.application.decided`, `vetting.jurisdiction.eligibility_changed`, `vetting.qualification_result.issued`, `labs.engagement.closed`, `labs.engagement.opened`, `labs.engagement.rate_raised`, `labs.engagement_notice.issued`, `labs.project.pause_deadline_reached`, `labs.project.paused`, `labs.project.phase_changed`, `labs.project.resumed`, `labs.sow.signed`, `work.training.completed`, `quality.calibration_round.completed`, `quality.pilot.decided`, `quality.referee.qualified`, `quality.submission.accepted`, `pay.payout_method.ready`, `standing.appeal.decided`, `standing.restriction.imposed`, `standing.restriction.lifted`, `record.level.changed`, `comms.message.bounced`, `comms.message.complained`, `ops.protected.opted_in`, `ops.protected.settings_changed`, `ops.protected.stepped_away`; own: `staffing.panel.intake_changed`, `staffing.panel_membership.admitted`, `staffing.panel_spec.confirmed`.
- **Sync calls:** `pay.CalculateWindDown` inside `IssueEndingNotices`; `standing.RecordDecision`.
- **Pages:** primary E-15, E-16, E-17, E-18, E-19, E-20, E-40, E-44, M-18, M-19, L-07, L-08, L-09, A-05, A-08, A-10. *Contributes:* E-05, E-23, W-07, L-04, M-03, M-04.
- **Upstream:** 11, 12, 13, 17 (wind-down calc). **Downstream:** 15, 17, 18, 19, 20.

### 3.6 Module 15 · Work Execution (`work`)

**Responsibility.** Run the work: hold the lab's **items** and the per-engagement queue, issue **briefs** to eligible practitioners (respecting placements, restrictions and Protected exposure caps), autosave drafts, accept **submissions**, keep the **Work log** (C1, C9), time corrections, skips and brief problem reports (W-08), and track paid training progress. It does not judge quality (16) or price time (17).

| Entity | Notes |
|---|---|
| `items` | Tenant-scoped unit of content under judgment: project, engagement, brief type, content file ref, required authorings, Protected category, status `queued`, `in_work`, `authored`, `finalised`, `withdrawn`, `content_deleted` |
| `item_imports` | Batches of items from upload, API or bucket |
| `brief_types` | Catalogue: `pairwise`, `ranked`, `rubric_grade`, `rubric_author`, `reference_response`, `code` (canonical codes; route mapping in 15 §2.3.7, R-009); `allowed_purposes` (a brief's purpose is `briefs.purpose`); `mobile_capable` gates `brief_config_versions.mobile_ok` (D-68; per `35` R-010) |
| `briefs` | One item issued to one practitioner in one role; `purpose` within `brief_types.allowed_purposes` (R-010); pinned Standard version, rate snapshot, estimate |
| `brief_drafts` | Latest answers per question with revision counter (per-answer autosave) |
| `submissions` | Immutable revision of a brief's verdict: answers, clause citations, authenticity attestation, submitted at |
| `work_sessions` | Time container per subject (`brief`, `review`, `training_module`, `calibration`), totals logged, paused, held, added, paid cap |
| `work_log_events` | Append-only: `opened`, `focus_gained`, `focus_lost`, `paused`, `resumed`, `held_idle`, `time_added`, `submitted`, `closed`, `outage_credit` |
| `time_corrections` | Submission-scoped edit with reason; auto-accepted under threshold, otherwise reviewed by the engagement lead (D-48) |
| `skips` | Reason; never scored; time paid |
| `problem_reports` | W-08 report; nine categories `broken_content`, `unclear_standard`, `harmful_content`, `technical`, `accessibility`, `identical_or_empty`, `outside_field_or_conflict`, `personal_data`, `other` (R-010) |
| `training_progress` | Module × practitioner: lessons, knowledge-check answers, completion |
| `brief_type_versions` | One registered version of a brief-type plugin: the JSON Schemas exported from the plugin's zod schemas, its measures, and the keys of its renderer and validator (§2.3) |
| `brief_config_versions` | Configured question set, options, estimate range and presentation rules per scope; `mobile_ok` gated by `brief_types.mobile_capable` (R-010) |
| `brief_draft_answers` | One row per (brief, question): the per-answer autosave unit |
| `submission_payloads` | Erasable companion holding the answers of a submission |
| `work_log_notes` | Erasable companion for optional "Add time" notes (W-01 Q2, D-06) |
| `work_process_events` | Content-free process evidence for authenticity (C16, A-15): size of large pastes (flag-gated, D-06), reference-answer tab opened (W-03), critic enabled and notes shown or dismissed (W-04), code runs |
| `work_eligibility` | Projection of who may reserve what; `ready_at` (production pools require it, R-040), `ends_on`; restrictions are checked live through `standing.GetActiveRestrictions` (R-096) |
| `brief_queue_counts` | Projection of available work per engagement and brief type (E-23 queue table, W-01 "about 26 left this week", Realtime counts) |

- **Commands:** `ImportItems`, `RetryItemImport`, `WithdrawItems`, `DraftBriefConfigVersion`, `PublishBriefConfigVersion`, `ActivateBriefTypeVersion`, `DeprecateBriefTypeVersion`, `RetireBriefTypeVersion`, `ReserveNextBrief`, `IssueQualificationBriefs`, `IssueCalibrationBriefs`, `IssueCeilingBriefs`, `RefreshGoldCheckPool`, `OpenReviewSession`, `CloseReviewSession`, `MarkBriefNotAccepted`, `ExtendReservation`, `ClaimDraftLease`, `OpenBrief`, `SaveDraftAnswer`, `SyncDraft`, `RecordWorkLogEvent`, `RecordHeartbeat`, `PauseWorkLog`, `ResumeWorkLog`, `AddHeldTime`, `RecordProcessEvent`, `SkipBrief`, `ReportProblem`, `AcknowledgeProblemReport`, `ResolveProblemReport`, `SubmitBrief`, `ResubmitBrief`, `RequestTimeCorrection`, `WithdrawTimeCorrection`, `DecideTimeCorrection`, `ReturnExpiredReservation`, `ReturnBrief`, `VoidBrief`, `StartTrainingModule`, `SaveTrainingProgress`, `CompleteTrainingModule`, `CreditOutageTime`, `ApplyRestrictionToWork`, `LiftRestrictionFromWork`, `EndPlacementWork`, `ReleaseProtectedBriefs`, `MarkExposureCap`, `FreezeProjectWork`, `UnfreezeProjectWork`, `SuspendReservationsForLock`, `ResumeReservationsAfterLock`, `SetEligibilityEnd`, `RecheckEligibility`, `ShiftDeadlinesForMaintenance`, `SyncBriefTypeRegistry`.
- **Queries:** `GetBriefWorkspace`, `GetSubmissionConfirmation`, `GetEngagementQueue`, `GetEmptyState`, `GetWorkLog`, `GetWorkLogPolicy`, `GetQualificationRun`, `GetTrainingProgress`, `GetItemContent`, `ListComparableVerdicts`, `GetVerdictExport`, `GetSubmissionForReview`, `ListProblemReports`, `ListPendingTimeCorrections`, `ListPractitionersWithWorkInWindow`, `GetItemImport`, `GetProcessEvidence`, `GetWorkLogTotalsForCycle`, `GetWorkLogReconciliation`, `GetEstimateAccuracy`, `GetBriefTypeCatalogue`, `ListCompletedTraining`, `GetWeeklyHoursByField`, `GetEngagementTimeStats`, `CountTrainingInProgress`, `ExportPractitionerData`.
- **Publishes:** `work.brief.opened`, `work.brief.reported`, `work.brief.reserved`, `work.brief.resubmitted`, `work.brief.returned`, `work.brief.skipped`, `work.brief.submitted`, `work.brief.voided`, `work.brief_config.published`, `work.item.authored`, `work.item.withdrawn`, `work.item_import.completed`, `work.item_import.failed`, `work.problem_report.acknowledged`, `work.problem_report.resolved`, `work.problem_report.submitted`, `work.time_correction.decided`, `work.time_correction.requested`, `work.training.completed`, `work.work_session.closed`, `work.work_session.credited`.
- **Consumes:** `iam.account_deletion.completed`, `profile.credential.expired`, `vetting.application.withdrawn`, `vetting.qualification.retired`, `vetting.qualification_attempt.expired`, `vetting.qualification_attempt.started`, `vetting.qualification_attempt.withdrawn`, `labs.engagement.closed`, `labs.project.paused`, `labs.project.resumed`, `labs.standard_release.effective`, `labs.standard_release.withdrawn`, `staffing.placement.ended`, `staffing.placement.ending_notice_issued`, `staffing.placement.rate_raised`, `staffing.placement.ready`, `staffing.placement.started`, `quality.adjudication.assigned`, `quality.calibration_round.issued`, `quality.ceiling_sample.requested`, `quality.challenge.assigned`, `quality.challenge.decided`, `quality.challenge.submitted`, `quality.gold_item.adjudicated`, `quality.gold_item.retired`, `quality.gold_set.published`, `quality.item.finalised`, `quality.referee.status_changed`, `quality.review.approved`, `quality.review.escalated`, `quality.review.rework_requested`, `quality.review.started`, `quality.submission.accepted`, `quality.submission.not_accepted`, `quality.submission.sampled`, `pay.pay_line.accrued`, `standing.restriction.imposed`, `standing.restriction.lifted`, `ops.protected.cap_reached`, `ops.protected.opted_in`, `ops.protected.settings_changed`, `ops.protected.stepped_away`, `ops.protective_lock.applied`, `ops.protective_lock.released`, `platform.file.scanned`, `platform.incident.updated`, `platform.maintenance_window.changed`, `platform.retention.executed`.
- **Sync calls:** `standing.GetActiveRestrictions` inside `ReserveNextBrief`, same transaction (R-096); `pay.GetRateCard` for the rate snapshot (R-100).
- **Pages:** primary W-01, W-02, W-03, W-04, W-06, W-07, W-08, E-12, E-23, E-31, S-09. *Contributes:* E-15, E-21, L-13.
- **Upstream:** 13, 14, 18, 25. **Downstream:** 16, 17, 20, 21.

### 3.7 Module 16 · Quality (`quality`)

**Responsibility.** Decide whether work meets the Standard and measure that honestly: sampling for Referee review, issues anchored to clauses, rework loops with caps, challenges decided by a second field-qualified Referee (C10), Referee qualification and calibration, reference verdicts (gold sets) with disputes, calibration rounds, pilots with go/no-go, agreement metrics against the expert ceiling, the final verdict per item, authenticity signals and investigations (evidence before restriction, C16), and lab issues routed through Referees.

| Entity | Notes |
|---|---|
| `review_policies` | Per engagement from the workflow: sample rate, blind-first, rework cap (D-48), issue categories |
| `reviews` | One Referee review of one submission revision; `decision` adds `not_accepted` for escalation and challenge kinds (R-012); individual reviews are not DRs (R-027) |
| `review_issues` | Anchor (span, step, criterion, region, timestamp), category, clause (required), severity `must_fix`/`note`, comment, suggested correction, status |
| `issue_messages` | Thread with visible edit history; issues withdrawn with reason, never deleted |
| `challenges` | Practitioner challenge decided by a second Referee (C10); `subject_type` includes `calibration_reference` (R-012); `conflict_exclusions` computed via 18 (R-085) |
| `challenge_decisions` | `upheld`, `revised`, `overturned`; reasoning; second Referee; effect on pay and record; DR |
| `referee_qualifications` | Practitioner × field × level source; load cap; status |
| `referee_assignments` | Referee × project, field-locked; adjacent-field exception with reason |
| `gold_sets`, `gold_set_versions`, `gold_items`, `adjudications` | Reference verdicts with rationale, ≥ 2 adjudicators, disputed and retired flags |
| `calibration_rounds`, `calibration_results` | Paid rounds; practitioner verdict vs reference with explanation (E-22) |
| `pilot_rounds` | L-10: size, exit criteria results, realism review, decision `go`, `revise`, `stop` with note and DR |
| `agreement_snapshots` | Agreement coefficient named by method (α under `AGR-1`; κ only where Cohen's or Fleiss' κ is computed, R-013), CI, n items, n raters, ceiling, scope (project, field, clause, batch, period, Standard version), method version |
| `item_verdicts` | Final accepted verdict per item; `how_reached` includes `single_author` (R-012) |
| `authenticity_signals`, `authenticity_investigations` | Signals (never decisive alone), evidence checklist, outcome `cleared`, `coaching`, `restriction_proposed` |
| `lab_issues`, `lab_issue_messages` | L-14 issues with categories, linked items/clauses, resolution type |
| `ablation_studies`, `model_error_findings` | v2 (L-23, L-24, M-44); designed when scheduled |
| `submission_assessments` | Quality's view of one submission revision: how it was sampled and where it stands |
| `quality_texts` | Erasable companion for free text referenced by append-only rows (`00_conventions.md` §8.4) |
| `challenge_points` | Each thing the practitioner contests, with its per-point outcome |
| `referee_calibration_flags` | Signals that a Referee should recalibrate (A-12, A-14) |
| `pilot_criterion_results` | SOW exit criteria evaluated for a pilot round |
| `reference_disagreement_actions` | L-10 row actions on items where practitioners disagree with the lab's reference verdicts |
| `rating_observations` | Every judgment that can be compared, normalised to one value per (item, unit, rater, source) |
| `agreement_methods` | The versioned statistical method (§4.8) |
| `ceiling_references` | Published external human–human agreement figures, displayed only as labelled references (L-11 "published reference ceiling") |
| `agreement_runs` | One computation over a frozen set of observations |
| `lab_issue_items` | Items linked to a lab issue |

- **Commands:** `ActivateReviewPolicy`, `SampleSubmission`, `AutoAcceptSubmission`, `ExcludeAssessment`, `StartReview`, `RecordOwnVerdict`, `ReleaseReview`, `RaiseReviewIssue`, `UpdateDraftIssue`, `DeleteDraftIssue`, `ReplyToIssue`, `MarkIssueAddressed`, `AcceptIssue`, `ResolveIssue`, `ReopenIssue`, `WithdrawIssue`, `ReportIssueComment`, `ApproveSubmission`, `RequestRework`, `EscalateReview`, `DecideEscalatedReview`, `SubmitDoubleBlindReview`, `SaveChallengeDraft`, `SubmitChallenge`, `WithdrawChallenge`, `AssignSecondReferee`, `DeclineChallengeAssignment`, `DecideChallenge`, `ProposeRefereeQualification`, `QualifyReferee`, `SetRefereeStatus`, `WithdrawRefereeQualification`, `AssignRefereeToProject`, `EndRefereeAssignment`, `FlagRefereeCalibration`, `CreateGoldSet`, `DraftGoldSetVersion`, `AddGoldCandidate`, `AssignGoldAdjudicators`, `AdjudicateGoldItem`, `PublishGoldSetVersion`, `FlagGoldDispute`, `RetireGoldItem`, `StartCalibrationRound`, `RecordCalibrationResult`, `ReviseCalibrationResult`, `CancelCalibrationRound`, `StartPilotRound`, `CancelPilotRound`, `ActOnReferenceDisagreement`, `DecidePilot`, `ComputeAgreement`, `StartCeilingMeasurement`, `PublishAgreementMethodVersion`, `RegisterCeilingReference`, `FinaliseItemVerdict`, `RecordAuthenticitySignal`, `CloseSignal`, `LinkSignal`, `OpenInvestigation`, `RequestInvestigationAccount`, `RecordInvestigationAccount`, `RecordInvestigationFinding`, `RaiseLabIssue`, `ReplyToLabIssue`, `RequestLabClarification`, `ReopenLabIssue`, `ResolveLabIssue`.
- **Queries:** `GetReviewWorkspace`, `GetRefereeQueue`, `GetReviewRecord`, `GetReviewDetail`, `GetChallenge`, `GetChallengeQueue`, `GetCalibrationResults`, `GetQaOverview`, `GetRefereeRoster`, `GetGoldSets`, `GetInvestigations`, `GetPilot`, `GetQualityDashboard`, `GetPerformanceTables`, `GetSample`, `ListLabIssues`, `GetLabIssue`, `GetQualityHeadline`, `GetBatchQualitySummary`, `GetOverlapPlan`, `GetGoldInjection`, `GetCeilingEligibility`, `GetReviewOutcomesForAttempt`, `GetMethod`, `GetRefereeEligibilityForField`, `GetRecordReviewFacts`, `GetLevelCriteriaFacts`, `ListDeliverableVerdicts`, `ListRefereeRelationships`, `ListOpenChallenges`, `ExportPractitionerData`.
- **Publishes:** `quality.adjudication.assigned`, `quality.agreement.computed`, `quality.authenticity.signal_recorded`, `quality.calibration_round.completed`, `quality.calibration_round.issued`, `quality.ceiling_sample.requested`, `quality.challenge.assigned`, `quality.challenge.decided`, `quality.challenge.submitted`, `quality.gold_item.adjudicated`, `quality.gold_item.disputed`, `quality.gold_item.retired`, `quality.gold_set.published`, `quality.investigation.finding_recorded`, `quality.item.finalised`, `quality.lab_issue.raised`, `quality.lab_issue.resolved`, `quality.method.published`, `quality.pilot.decided`, `quality.quality_alert.raised`, `quality.quality_alert.recovered`, `quality.referee.calibration_flagged`, `quality.referee.qualified`, `quality.referee.status_changed`, `quality.reference_disagreement.acted`, `quality.review.approved`, `quality.review.escalated`, `quality.review.rework_requested`, `quality.review.started`, `quality.submission.accepted`, `quality.submission.not_accepted`, `quality.submission.sampled`.
- **Consumes:** `iam.account_deletion.completed`, `labs.project.phase_changed`, `labs.standard_release.effective`, `labs.workflow_version.saved`, `staffing.placement.ended`, `staffing.placement.started`, `work.brief.resubmitted`, `work.brief.submitted`, `work.brief.voided`, `work.item.authored`, `work.problem_report.submitted`, `work.training.completed`, `work.work_session.closed`, `standing.appeal.decided`, `standing.restriction.imposed`, `standing.restriction.lifted`, `record.level.changed`, `record.promotion.submitted`, `delivery.batch.prepared`, `delivery.batch.rework_requested`, `ops.case.closed`, `ops.case.restriction_approved`, `platform.sla_clock.at_risk`, `platform.sla_clock.breached`; own: `quality.calibration_round.completed`, `quality.gold_item.retired`.
- **Pages:** primary W-05, E-22, E-26, E-27, E-28, E-45, L-10, L-11, L-12, L-13, L-14, L-23, L-24, M-44, A-11, A-12, A-13, A-14, A-15. *Contributes:* E-14, E-35, L-04, L-16, M-33.
- **Upstream:** 13, 15, 19, 18. **Downstream:** 12, 15, 17, 19, 21, 20, 25.

### 3.8 Module 17 · Pay & Payouts (`pay`)

**Responsibility.** Turn work and commitments into money, append-only (AP2): the published pay method and rate cards (C17, C18), pay lines for every paid minute (C1), wind-down (C2), holds tied to reviews and disputes (C5), pay cycles and runs with two-person approval, payouts through the provider, statements published with or before the money, automatic late compensation, payout methods and tax forms, and the closure guard (no account closed with pay owed).

| Entity | Notes |
|---|---|
| `rate_methods`, `rate_method_versions` | Published, diffable method (parity or location method, premiums, level steps, wind-down and late formulas); immutable once published |
| `rate_cards` | Card per pay subject, field, level and `pay_location_group` (renamed from `country_group`, R-004); resolved only by `GetRateCard` (R-100) |
| `contracting_entities`, `pay_rails` | Per jurisdiction (D-02) and per country (D-29) |
| `payout_methods` | Provider token, rail, status, `changed_at` for the 48 h hold (D-29) |
| `tax_profiles` | Form type, provider ref, status, expiry |
| `pay_cycles` | Period, cutoff, scheduled pay date (D-25), status `open`, `closed`, `paid` |
| `pay_lines` | **Append-only.** Practitioner, placement/engagement, type, source ref, quantity, rate snapshot, amount, currency, cycle |
| `pay_line_events` | Append-only state moves of a pay line, including `superseded` (R-024) |
| `holds` | Specific lines held; linked case, review or dispute (required); SLA `SLA-HOLD-REVIEW` |
| `pay_disputes`, `pay_dispute_messages` | UI "pay query" (`PQ-…`); SLA `SLA-DISPUTE`; second-level route |
| `pay_runs`, `pay_run_items` | Run status `draft`, `ready`, `approved`, `sending`, `sent`, `partially_failed`, `late`, `settled` (per `35` R-024); preparer and approver differ; `SendPayRun` honours flag `pay.payouts_enabled` (R-119) |
| `payout_attempts` | Provider transfer ID, status, failure reason, retries |
| `statements` | Immutable once published: cycle × practitioner, totals, document hash, PDF file |
| `wind_down_calculations` | Inputs and result for each ending notice (notice shortfall × expected hours × locked rate) |
| `fx_rates` | Rate, source, timestamp; locked per run |
| `provider_accounts` | Our accounts at the payout providers (one row per balance currency) |
| `payees` | The practitioner's pay profile: contracting entity, pay country, contract currency, closure state |
| `tax_documents` | Annual tax documents (1099-NEC via Stripe; annual pay summary for non-US) |
| `pay_line_states` | Projection of each line's current status; rebuilt from events by `pay.rebuild_projections` |
| `adjustments` | **Append-only.** A staff-created correction or remedy that produces one `adjustment_credit` or `adjustment_debit` line |
| `late_pay_incidents` | A missed published pay date for a run item or a released hold, and its credit (C5, D-28) |
| `hold_lines` | **Append-only** membership of lines in a hold |
| `pay_dispute_lines` | **Append-only** link between a query and the lines it questions |
| `pay_dispute_message_texts` | Erasable companion holding message text (may contain personal data) |
| `pay_run_item_lines` | **Append-only** lines bundled into an item (written at approval) |
| `pay_run_exceptions` | Lines or items needing a human decision before approval (A-17 §4) |
| `payout_attempt_events` | **Append-only** provider-facing history of an attempt (command, webhook, poll, reconciliation) |
| `statement_lines` | **Append-only** snapshot of each line as shown |
| `statement_documents` | **Append-only** renderings (PDF, CSV) of a statement; may be re-rendered with a new renderer version, never with new content |
| `gl_accounts` | Chart of accounts plus sub-ledger accounts |
| `journal_entries` | **Append-only.** Header of one balanced accounting event |
| `journal_postings` | **Append-only.** The debit and credit legs |
| `gl_account_balances` | Projection of balances, updated by the posting function; rebuilt and compared nightly |
| `accounting_periods` | Monthly periods for export to the company's accounting system |
| `reconciliation_runs` | One reconciliation pass of a given kind over a time window |
| `provider_report_lines` | **Append-only** normalised rows from provider reports (Stripe balance transactions, connected-account payouts, outbound payments; Wise balance statements) |
| `reconciliation_matches` | **Append-only** matches found by a run |
| `reconciliation_exceptions` | A difference that must be explained or corrected |
| `provider_balance_snapshots` | **Append-only** provider-reported balance vs our `1020` balance at the same instant |

- **Commands:** `AccrueWorkTime`, `AccrueUnitPay`, `MarkLinesAccepted`, `SupersedePayLine`, `AccrueWindDown`, `AccrueReferralBonus`, `CreateAdjustment`, `CreateHold`, `ApproveHold`, `RejectHold`, `ReleaseHold`, `ForfeitHeldLines`, `OpenPayDispute`, `AcknowledgePayDispute`, `RequestDisputeInformation`, `AddDisputeInformation`, `WithdrawPayDispute`, `DecidePayDispute`, `RequestDisputeSecondReview`, `OpenCycle`, `CloseCycle`, `PreparePayRun`, `CreateAdHocPayRun`, `ResolveRunException`, `MarkPayRunReady`, `ApprovePayRun`, `SendPayRun`, `ExecutePayoutAttempt`, `ApplyPayoutResult`, `ResolveUnknownPayout`, `RetryPayout`, `DetectLatePay`, `IssueLateCompensation`, `ClassifyLateIncident`, `PublishStatements`, `RenderStatementDocuments`, `ReconcilePayRun`, `EnsurePayee`, `SetupPayoutMethod`, `ApplyPayeeStatus`, `SetPrimaryPayoutMethod`, `RemovePayoutMethod`, `SubmitTaxForm`, `ApplyTaxFormStatus`, `RecordTaxDocument`, `DraftRateMethodVersion`, `SubmitRateMethodForApproval`, `PublishRateMethodVersion`, `SetPayRail`, `RecordFunding`, `IngestProviderReport`, `ReconcileProviderAccount`, `ReconcileInternal`, `ResolveReconciliationException`, `ReverseJournalEntry`, `CloseAccountingPeriod`, `RevealPayoutDetail`, `SettlePayeeBalance`, `AccrueOutageCredit`, `FreezeRecentPayoutMethods`, `ResumePayoutMethods`, `RestoreForfeitedLines`, `AccrueFixedUnit`.
- **Queries:** `GetPayOverview`, `GetPayTile`, `ListStatements`, `GetStatement`, `ListPayDisputes`, `GetPayDispute`, `GetPaySetup`, `ListRailsForCountry`, `ListPayeesOnRail`, `GetPayeeReadiness`, `GetLateCompensationLog`, `GetWorkLogPayAnnotations`, `GetBriefRateQuote`, `CalculateWindDown`, `GetPayOwed`, `ListPayRuns`, `GetPayRun`, `GetPractitionerPayLedger`, `GetJournal`, `GetReconciliationStatus`, `ListDisputesAndHolds`, `GetRateTables`, `GetPublicPaySheet`, `ListBillableCost`, `ListAnnualTaxDocuments`, `GetRateCard`, `GetReferenceFxRate`, `GetBriefPayStatus`, `ExportPractitionerData`.
- **Publishes:** `pay.balance.settled`, `pay.cycle.closed`, `pay.dispute.acknowledged`, `pay.dispute.decided`, `pay.dispute.information_requested`, `pay.dispute.opened`, `pay.hold.created`, `pay.hold.forfeited`, `pay.hold.released`, `pay.late_compensation.issued`, `pay.late_pay.detected`, `pay.pay_line.accepted`, `pay.pay_line.accrued`, `pay.pay_line.superseded`, `pay.pay_rail.changed`, `pay.pay_run.approved`, `pay.pay_run.late`, `pay.pay_run.prepared`, `pay.pay_run.sent`, `pay.pay_run.settled`, `pay.payout.failed`, `pay.payout.returned`, `pay.payout.succeeded`, `pay.payout_method.changed`, `pay.payout_method.needs_attention`, `pay.payout_method.ready`, `pay.rate_method.published`, `pay.reconciliation.exception_raised`, `pay.statement.published`, `pay.tax_document.ready`, `pay.tax_form.status_changed`, `pay.tax_form.submitted`.
- **Consumes:** `iam.account_deletion.cancelled`, `iam.account_deletion.completed`, `iam.account_deletion.scheduled`, `profile.background_check.completed`, `profile.work_authorisation.declared`, `staffing.placement.ending_notice_amended`, `staffing.placement.ending_notice_issued`, `staffing.placement.ending_notice_withdrawn`, `staffing.referral.qualified`, `work.brief.submitted`, `work.brief.voided`, `work.time_correction.decided`, `work.training.completed`, `work.work_session.closed`, `work.work_session.credited`, `quality.calibration_round.completed`, `quality.challenge.decided`, `quality.submission.accepted`, `quality.submission.not_accepted`, `standing.account_review.decided`, `standing.account_review.opened`, `standing.appeal.decided`, `standing.appeal.submitted`, `record.letter.declined`, `record.letter.signed`, `content.contribution.accepted`, `ops.case.closed`, `ops.case.fraud_finding_recorded`, `ops.case.fraud_finding_reversed`, `ops.commitment.parameter_changed`, `ops.protective_lock.applied`, `ops.protective_lock.released`, `ops.welfare_request.referred`, `platform.sla_clock.at_risk`, `platform.sla_clock.breached`.
- **Pages:** primary E-29, E-30, E-32, E-33, E-34, A-16, A-17, A-18, A-19, A-20. *Contributes:* M-10, E-15, E-31, E-40, E-41, E-43, W-06, L-22.
- **Upstream:** 14, 15, 16, 18, 25. **Downstream:** 10, 18, 20, 22.

### 3.9 Module 18 · Standing & Appeals (`standing`)

**Responsibility.** The accountability core (AP3) and Good Standing (C4, C5): the hash-chained **Decision Record** ledger used by every deciding module; immutable **evidence**; the controlled **reason-code** taxonomy; conflict-of-interest exclusions; **account reviews** shown to the practitioner with reasons and evidence; **restrictions** (least restrictive, interim only from an approved list, D-04); **appeals** ("request a review") decided by an uninvolved human within the published SLA; remedies; and the practitioner's Standing history and status.

| Entity | Notes |
|---|---|
| `decision_records` | **Append-only, hash-chained per day.** `ref` `DR-YYYY-MM-DD-NNNNNN`; actor, second approver, subject, action, reason code, reasoning, evidence refs, commitments touched, practitioner-visible snapshot, review route + SLA clock, reversal link |
| `decision_chain_days` | Daily root hash, external timestamp receipt, verification status |
| `evidence_items` | Immutable, hashed artefacts; `is_legal_hold` removed: holds are `object`-scope rows in `platform.legal_holds` (R-122) |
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
| `reason_code_versions` | A published version of the whole reason-code taxonomy (Ops §0.6) |
| `decision_action_types` | Catalogue of consequential actions and their rules; mirrors a TypeScript constant and is seeded by migration (no runtime writes) |
| `decision_record_texts` | Erasable companion for every free text referenced by hash from an append-only row in this module (DR reasoning, practitioner snapshots, reason sentences, appeal statements and responses, decision reasoning, message… |
| `evidence_citations` | Binds an evidence item to the thing that relies on it, with the practitioner-visibility decision made at that moment |
| `decision_chain_anchors` | An external timestamp request and its receipt for a chain day |
| `decision_chain_verifications` | Result of re-computing a day's hashes |
| `appeal_reason_responses` | The practitioner's stance and response per reason (E-42 step 1) |
| `appeal_attachments` | Files the practitioner attaches, or system records they point to ("Ask us to look at something we have") |
| `appeal_drafts` | E-42 per-step autosave ("Saved 14:20"; drafts kept 30 days) |
| `appeal_decision_findings` | Per-reason finding ("Reason 1: not upheld because …") |
| `outcome_feedback` | E-43 "Was this explained clearly?" (1–5 plus comment) |
| `reason_code_families` | Seeded families (`code`, staff label, practitioner label, `owner_module`, `requires_evidence`) replacing the family check constraint (R-112) |

- **Commands:** `RecordDecision`, `AttachEvidence`, `OpenAccountReview`, `ImposeRestriction`, `LiftRestriction`, `SaveAppealDraft`, `SubmitAppeal`, `SubmitFurtherReview`, `AcceptFinding`, `AddAppealInformation`, `RecordPractitionerResponse`, `WithdrawAppeal`, `RequestPractitionerInformation`, `OpenDefaultReview`, `AssignAppealReviewer`, `ReassignAppealReviewer`, `EscalateAppeal`, `ExtendAppealDeadline`, `AgreeAppealExtension`, `SaveAppealDecisionDraft`, `PublishAppealDecision`, `WithdrawAccountReview`, `CloseInformationRequest`, `RetryRemedy`, `MarkRemedyNotApplicable`, `RecordOutcomeFeedback`, `ComputeConflictExclusions`, `RecomputeStandingStatus`, `SealChainDay`, `AnchorChainDay`, `UpgradeOtsReceipt`, `VerifyChain`, `DraftReasonCodeVersion`, `PublishReasonCodeVersion`, `ExportDecisionTrail`.
- **Queries:** `GetStandingCentre`, `GetAccountReview`, `GetAppealDraft`, `GetReviewableDecision`, `GetAppealOutcome`, `GetAppealsQueue`, `GetAppealCase`, `GetDecisionRecord`, `GetDecisionTrail`, `GetStandingStatus`, `GetActiveRestrictions`, `ListReasonCodes`, `GetEvidenceItem`, `VerifyChainDay`, `GetConflictRules`, `GetConflictExclusions`, `ListRecentDecisions`, `GetEvidenceVisibility`, `ExportPractitionerData`.
- **Publishes:** `standing.account_review.decided`, `standing.account_review.information_requested`, `standing.account_review.opened`, `standing.account_review.responded`, `standing.account_review.response_due_soon`, `standing.appeal.assigned`, `standing.appeal.deadline_extended`, `standing.appeal.decided`, `standing.appeal.escalated`, `standing.appeal.extension_requested`, `standing.appeal.information_added`, `standing.appeal.submitted`, `standing.appeal.withdrawn`, `standing.chain.anchored`, `standing.chain.verification_failed`, `standing.decision.recorded`, `standing.reason_codes.published`, `standing.remedy.retry_requested`, `standing.restriction.imposed`, `standing.restriction.lifted`, `standing.status.changed`.
- **Consumes:** `iam.account_deletion.completed`, `iam.staff_access.expired`, `iam.staff_access.revoked`, `vetting.application.decided`, `staffing.placement.ended`, `staffing.placement.ending_notice_amended`, `staffing.placement.ending_notice_issued`, `quality.challenge.decided`, `pay.dispute.decided`, `pay.hold.created`, `pay.hold.released`, `pay.late_compensation.issued`, `record.entry.superseded`, `record.level.changed`, `record.promotion.decided`, `comms.message.sent`, `ops.case.closed`, `ops.case.fraud_finding_recorded`, `platform.sla_clock.at_risk`, `platform.sla_clock.breached`.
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
| `level_assignments` | **Append-only** history with DR, per practitioner and field (`field_id`); the headline level is the highest across fields. `GetLevel(practitioner_id, field_id)` returns the field level; `GetLevelLadder` serves the public M-08 ladder (per `35` R-028) |
| `promotion_applications` | Application-based steps (Referee and above, D-57) |
| `level_criteria_versions` | Published entry criteria for a level, the decision mode and the pay-step reference (M-08 ladder, E-38) |
| `current_levels` | Projection of the latest assignment per practitioner and field |
| `level_progress` | Latest evaluation of the next level's criteria per practitioner and field (E-38 next-step card) |
| `record_settings` | Per-practitioner Record defaults |
| `share_link_items` | Entries and letters included in a share link (fixed at creation; a new scope is a new link) |
| `record_snapshots` | An issued PDF of a selected scope (E-35 "Download PDF", E-36 "PDF only") |
| `record_texts` | Erasable companion for personal text referenced by hash (letter bodies, addressees, notes, signed verify payloads) |
| `verify_lookup_counts` | Daily counts of verify lookups per code and result, without IP or referrer (E-35/E-36 metrics) |

- **Commands:** `CreateSectorDefault`, `CreateRecordEntry`, `RefreshEntryFacts`, `FinaliseRecordEntry`, `SupersedeRecordEntry`, `RestoreRecordEntry`, `ProposeRecordDescription`, `ApproveRecordDescription`, `DeclineRecordDescription`, `WithdrawNamedCredit`, `LapseRecordDescriptions`, `UpdateRecordSettings`, `SetEntryVisibility`, `EnablePublicRecord`, `DisablePublicRecord`, `SetIndexable`, `CreateShareLink`, `RevokeShareLink`, `RequestRecordPdf`, `IssueVerifyCode`, `RevokeVerifyCode`, `RequestReferenceLetter`, `GenerateLetterDraft`, `AssignLetterSigner`, `ReassignLetterSigner`, `OpenLetterDraft`, `SaveLetterDraft`, `SignReferenceLetter`, `DeclineReferenceLetter`, `WithdrawLetterRequest`, `DraftLevelCriteria`, `SaveLevelCriteria`, `PublishLevelCriteria`, `AssignInitialLevel`, `EvaluateLevelCriteria`, `PromoteLevel`, `ApplyForLevel`, `RequestPromotionCalibration`, `StartAnotherCalibrationRound`, `AssignPromotionDecider`, `ReassignPromotionDecider`, `DecidePromotion`, `WithdrawPromotionApplication`, `ApplyLevelChangeFromAppeal`, `ApplyRecordSharingPause`, `LiftRecordSharingPause`, `EraseOnAccountDeletion`.
- **Queries:** `GetRecord`, `GetSharingSettings`, `GetPublicRecord`, `ResolveShareLink`, `VerifyCode`, `GetSigningKeys`, `ListReferenceLetters`, `GetReferenceLetter`, `ListLetterRequestsForSigner`, `GetLevelProgress`, `GetLevel`, `GetLevelLadder`, `GetRecordSummary`, `ListPromotionQueue`, `GetPromotionApplication`, `ExportPractitionerData`.
- **Publishes:** `record.criteria.published`, `record.description.approved`, `record.description.declined`, `record.description.lapsed`, `record.description.proposed`, `record.entry.created`, `record.entry.finalised`, `record.entry.superseded`, `record.entry.visibility_changed`, `record.letter.declined`, `record.letter.requested`, `record.letter.signed`, `record.letter.signer_assigned`, `record.letter.withdrawn`, `record.level.changed`, `record.promotion.assigned`, `record.promotion.decided`, `record.promotion.submitted`, `record.promotion.withdrawn`, `record.public_handle.changed`, `record.share_link.created`, `record.share_link.revoked`, `record.snapshot.requested`, `record.verify_code.revoked`.
- **Consumes:** `iam.account_deletion.completed`, `profile.credential.expired`, `profile.credential.verified`, `profile.credential.withdrawn`, `profile.handle.claimed`, `vetting.qualification_result.issued`, `labs.engagement.opened`, `staffing.panel_membership.admitted`, `staffing.placement.ended`, `staffing.placement.extended`, `staffing.placement.started`, `quality.calibration_round.completed`, `quality.challenge.decided`, `quality.challenge.submitted`, `quality.referee.qualified`, `quality.review.approved`, `pay.rate_method.published`, `standing.account_review.decided`, `standing.account_review.opened`, `standing.appeal.decided`, `standing.remedy.retry_requested`, `standing.restriction.imposed`, `standing.restriction.lifted`, `platform.signing_key.compromised`, `platform.sla_clock.at_risk`, `platform.sla_clock.breached`; own: `record.criteria.published`, `record.entry.finalised`, `record.letter.requested`, `record.promotion.submitted`, `record.snapshot.requested`.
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
| `method_versions` | The module-wide methodology document (M-20 §7 "Method summary", the Method PDF) |
| `data_quality_results` | Per-computation check outcomes (A-26 "data-quality checks (pass/fail)") |
| `audience_figures` | Suppressed, audience-ready projection for live audiences (`public_live`, `lab_project`, `staff` tiles) |
| `freeze_signoffs` | Sign-offs by Data, Legal and Finance (A-26 "Freeze quarter (Data + Legal + Finance)") |
| `shortfall_notes` | "Where we fell short" (M-20 §5): mandatory for every metric that missed its target in the quarter |
| `publication_artifacts` | Files rendered for a publication revision |
| `published_figures` | The public, post-suppression figures of a publication revision |
| `project_ledger_exports` | Signed exports of a project Ledger (L-18 primary action) |

- **Commands:** `DefineMetric`, `ReviseMetricDefinition`, `SubmitDefinitionVersion`, `ReturnDefinitionVersion`, `ApproveDefinitionVersion`, `ActivateDefinitionVersion`, `PublishMetric`, `RetireMetric`, `SubmitMethodVersion`, `PublishMethodVersion`, `ComputeMetrics`, `RunDataQualityChecks`, `OpenQuarter`, `StartFreezeComputation`, `RecomputeFreeze`, `WriteShortfallNote`, `EditShortfallNote`, `ApproveShortfallNote`, `SignOffFreeze`, `FreezeQuarter`, `MarkPublicationReady`, `SchedulePublication`, `UnschedulePublication`, `PublishQuarter`, `ProposeRestatement`, `Restate`, `RejectRestatement`, `ExportProjectLedger`, `SyncMetricConsumers`, `ResignArtifacts`.
- **Queries:** `GetLedgerFigure`, `GetLedgerFigures`, `GetPublicLedger`, `GetMetricDetail`, `GetProjectLedger`, `GetMetricsConsole`, `GetFreezePanel`, `GetCommitmentHealthTiles`, `ListPublications`, `GetPublicationArtifact`.
- **Publishes:** `ledger.metric.restated`, `ledger.metric_computation.completed`, `ledger.metric_definition.revised`, `ledger.quarter.frozen`, `ledger.quarter.published`.
- **Consumes:** none from other modules (R-033): 20 reads producers' reporting views (`34` §6.3) and never subscribes; only its own self-subscriptions `ledger.quarter.frozen` and `ledger.metric.restated`.
- **Pages:** primary M-20, M-21, L-18, A-26. *Contributes:* every Ledger figure (M-01, M-02, M-03, M-10, M-37, E-05, E-11, E-19, E-39, L-01, L-11, A-01, …).
- **Upstream:** all modules (reporting views). **Downstream:** 23, 25, all pages.

### 3.12 Module 21 · Delivery & Datasets (`delivery`)

**Responsibility.** Get accepted data out to the lab reliably and provably: destinations, planned schedule, batches of finalised item verdicts, manifests with checksums, datasheets (who, how, quality, authenticity, provenance, labour terms), acceptance against SOW criteria, rework requests, supersession, and download expiry at the end of retention.

| Entity | Notes |
|---|---|
| `delivery_destinations` | `download`, `api`, `bucket` (S3/GCS/Azure); verification status; format; schema version |
| `delivery_schedules` | Planned batches from the SOW |
| `delivery_batches` | Aggregate root of a delivery; `kind` and status including `cancelled` (R-024); `ready` freezes the content |
| `batch_items` | Item verdict versions included |
| `delivery_files` | Manifest rows: file, rows, schema version, SHA-256, size |
| `datasheets` | Versioned JSON + PDF + HTML; draft until delivery |
| `batch_acceptances` | Lab decision per SOW criterion; auto-acceptance after N days if the SOW says so |
| `export_schemas` | Versioned delivery schema with changelog |
| `batch_item_exclusions` | Items eligible by cutoff but left out, with the reason (L-16 Authenticity section, S-30.3 "Excluded from delivery?") |
| `delivery_attempts` | Pushes of a batch to a bucket or API-visible state change |
| `batch_criterion_results` | Measured value per SOW acceptance criterion (L-15 acceptance modal) |
| `batch_rework_items` | Items the lab marked as failing in a rework request |

- **Commands:** `ConfigureDestination`, `ApproveDestination`, `VerifyDestination`, `DisableDestination`, `PublishExportSchema`, `DeprecateExportSchema`, `PlanScheduleFromSow`, `ReviseScheduledDelivery`, `CancelScheduledDelivery`, `PrepareBatch`, `ExcludeItemFromBatch`, `RecordCriterionResults`, `GenerateDatasheet`, `MarkBatchReady`, `CancelBatch`, `DeliverBatch`, `RetryDelivery`, `RequestBatchDownload`, `AcceptBatch`, `RequestBatchRework`, `AutoAcceptBatch`, `SupersedeBatch`, `CorrectDatasheet`, `ExpireBatchDownloads`.
- **Queries:** `ListDeliveries`, `GetBatch`, `GetDatasheet`, `GetDeliverySchedule`, `GetNextDeliveries`, `ListDestinations`, `GetBatchItemIds`, `GetDeliveryControlRoom`, `ListDeletionCertificates`.
- **Publishes:** `delivery.batch.accepted`, `delivery.batch.cancelled`, `delivery.batch.content_deleted`, `delivery.batch.delivered`, `delivery.batch.prepared`, `delivery.batch.ready`, `delivery.batch.rework_requested`, `delivery.batch.superseded`, `delivery.datasheet.generated`, `delivery.destination.failed`, `delivery.destination.verified`, `delivery.schedule.revised`.
- **Consumes:** `labs.project.phase_changed`, `labs.sow.signed`, `quality.agreement.computed`, `quality.investigation.finding_recorded`, `quality.item.finalised`, `platform.signing_key.compromised`.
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
| `notification_types` | Catalogue of message kinds declared in `comms/catalogue.ts`, with `trigger_events`, `resolve_on_events`, `recipient_rule`, `facts_query`, `condition_query`; staff alerts are types with `audience = staff`, key prefix `staff.` (R-034) |
| `message_bodies` | Erasable companion holding the rendered text (§8.4 of `00`) |
| `send_budgets` | Free-tier send counters (Resend Free: 100/day, 3,000/month, `02` row 9) |
| `scheduled_notifications` | Delayed, conditional sends: reminders and nudges (S-25.2 step open > 48 h, S-25.4 waiting update every 14 days, S-26.2 offer reminder, S-27.4 payout setup) |
| `reply_routes` | Address tokens that let a person reply to an email (S-24 human line; E-54 at MVP "email replies carry the ticket thread"), plus one **static inbound route** for new support mail (`35` R-149, ADR-0021):… |
| `inbound_messages` | Parsed inbound replies |
| `webhook_delivery_attempts` | Append-only attempt log per outbound webhook delivery |

- **Commands:** `Notify`, `ScheduleNotification`, `DeliverMessage`, `RecordAuthEmailDelivery`, `ApplyProviderStatus`, `ReceiveInboundEmail`, `SaveTemplateDraft`, `SubmitTemplateVersion`, `RequestTemplateChanges`, `PublishTemplateVersion`, `RetireTemplate`, `SendTestMessage`, `MarkNotificationRead`, `MarkAllNotificationsRead`, `ResolveActionNotification`, `SetNotificationPreferences`, `SetQuietHours`, `Unsubscribe`, `LiftSuppression`, `RegisterWebhookEndpoint`, `VerifyWebhookEndpoint`, `RotateWebhookSecret`, `DisableWebhookEndpoint`, `EnableWebhookEndpoint`, `RevokeWebhookEndpoint`, `ReplayWebhookDelivery`, `DeliverWebhook`, `SendDigest`.
- **Queries:** `ListNotifications`, `GetNotificationPreferences`, `GetDeliverabilityStatus`, `ListTemplates`, `PreviewTemplate`, `RenderPractitionerNotice`, `GetMessageSnapshot`, `ListMessagesForSubject`, `GetSendCapacity`, `GetInboundMessage`, `RenderAuthEmail`, `ExportPractitionerData`, `ListWebhookEndpoints`, `ListWebhookDeliveries`, `GetWebhookCatalogue`.
- **Publishes:** `comms.inbound_reply.received`, `comms.message.bounced`, `comms.message.complained`, `comms.message.delivered`, `comms.message.failed`, `comms.message.sent`, `comms.notification.resolved`, `comms.send_budget.threshold_reached`, `comms.template.published`, `comms.webhook.delivered`, `comms.webhook.failed`, `comms.webhook_endpoint.disabled`.
- **Consumes:** one catalogue-driven subscriber `comms.notify_from_catalogue` over the union of the active notification types' `trigger_events` and `resolve_on_events` (22 §5.4 is generated from `comms/catalogue.ts`; R-034). Current union: `iam.access_request.submitted`, `iam.access_review.opened`, `iam.account_deletion.cancelled`, `iam.account_deletion.completed`, `iam.account_deletion.scheduled`, `iam.api_key.created`, `iam.api_key.revoked`, `iam.auth_email.sent`, `iam.break_glass.invoked`, `iam.data_export.ready`, `iam.lab_member.invited`, `iam.lab_member.joined`, `iam.lab_member.role_changed`, `iam.lab_member.suspended`, `iam.mfa_factor.enrolled`, `iam.mfa_factor.removed`, `iam.sign_in.new_device`, `iam.sso_connection.changed`, `iam.staff_access.expired`, `iam.staff_access.granted`, `iam.staff_access.revoked`, `iam.unrecognised_sign_in.reported`, `profile.background_check.completed`, `profile.background_check.declined`, `profile.background_check.expired`, `profile.background_check.required`, `profile.background_check.started`, `profile.credential.expired`, `profile.credential.needs_attention`, `profile.credential.unverifiable`, `profile.credential.verified`, `profile.credential.withdrawn`, `profile.cv.parse_failed`, `profile.identity_verification.manual_review_requested`, `profile.identity_verification.passed`, `vetting.application.checklist_reopened`, `vetting.application.completed`, `vetting.application.decided`, `vetting.application.information_provided`, `vetting.application.information_requested`, `vetting.application.started`, `vetting.application.withdrawn`, `vetting.qualification.invited`, `vetting.qualification_attempt.expired`, `vetting.qualification_attempt.submitted`, `vetting.qualification_attempt.withdrawn`, `vetting.qualification_result.issued`, `vetting.screening_conversation.booked`, `vetting.screening_conversation.completed`, `labs.engagement_notice.acknowledged`, `labs.engagement_notice.issued`, `labs.engagement_notice.withdrawn`, `labs.invoice.issued`, `labs.invoice.overdue`, `labs.invoice.paid`, `labs.lead.submitted`, `labs.project.pause_deadline_reached`, `labs.project.paused`, `labs.project.phase_changed`, `labs.project.resumed`, `labs.project_scope.returned`, `labs.project_scope.submitted`, `labs.sow.changes_requested`, `labs.sow.sent`, `labs.standard_release.effective`, `labs.standard_release.published`, `labs.standard_release.withdrawn`, `labs.standard_version.approved`, `labs.standard_version.submitted`, `labs.training_module.published`, `staffing.offer.accepted`, `staffing.offer.declined`, `staffing.offer.expired`, `staffing.offer.revised`, `staffing.offer.sent`, `staffing.offer.withdrawn`, `staffing.panel_membership.admitted`, `staffing.panel_membership.expected_wait_slipped`, `staffing.panel_membership.left`, `staffing.panel_membership.waitlisted`, `staffing.placement.ended`, `staffing.placement.ending_notice_amended`, `staffing.placement.ending_notice_issued`, `staffing.placement.ending_notice_withdrawn`, `staffing.placement.extended`, `staffing.placement.rate_raised`, `staffing.placement.ready`, `staffing.referral.attributed`, `staffing.referral.not_eligible`, `staffing.referral.qualified`, `staffing.waitlist.notified`, `staffing.waitlist.subscribed`, `work.brief.resubmitted`, `work.brief.returned`, `work.brief.voided`, `work.item_import.completed`, `work.item_import.failed`, `work.problem_report.acknowledged`, `work.problem_report.resolved`, `work.problem_report.submitted`, `work.time_correction.decided`, `work.time_correction.requested`, `work.training.completed`, `quality.calibration_round.completed`, `quality.challenge.assigned`, `quality.challenge.decided`, `quality.challenge.submitted`, `quality.gold_item.disputed`, `quality.investigation.finding_recorded`, `quality.lab_issue.raised`, `quality.lab_issue.resolved`, `quality.pilot.decided`, `quality.quality_alert.raised`, `quality.quality_alert.recovered`, `quality.referee.calibration_flagged`, `quality.referee.qualified`, `quality.referee.status_changed`, `quality.review.approved`, `quality.review.escalated`, `quality.review.rework_requested`, `quality.submission.not_accepted`, `pay.cycle.closed`, `pay.dispute.acknowledged`, `pay.dispute.decided`, `pay.dispute.information_requested`, `pay.dispute.opened`, `pay.hold.created`, `pay.hold.forfeited`, `pay.hold.released`, `pay.late_compensation.issued`, `pay.late_pay.detected`, `pay.pay_rail.changed`, `pay.pay_run.late`, `pay.payout.failed`, `pay.payout.returned`, `pay.payout.succeeded`, `pay.payout_method.changed`, `pay.payout_method.needs_attention`, `pay.payout_method.ready`, `pay.reconciliation.exception_raised`, `pay.statement.published`, `pay.tax_document.ready`, `pay.tax_form.status_changed`, `pay.tax_form.submitted`, `standing.account_review.decided`, `standing.account_review.information_requested`, `standing.account_review.opened`, `standing.account_review.response_due_soon`, `standing.appeal.deadline_extended`, `standing.appeal.decided`, `standing.appeal.escalated`, `standing.appeal.extension_requested`, `standing.appeal.information_added`, `standing.appeal.submitted`, `standing.appeal.withdrawn`, `standing.chain.verification_failed`, `standing.restriction.imposed`, `standing.restriction.lifted`, `standing.status.changed`, `record.description.approved`, `record.description.declined`, `record.description.lapsed`, `record.description.proposed`, `record.entry.finalised`, `record.entry.superseded`, `record.letter.declined`, `record.letter.signed`, `record.letter.signer_assigned`, `record.level.changed`, `record.promotion.assigned`, `record.promotion.decided`, `record.promotion.submitted`, `record.promotion.withdrawn`, `ledger.quarter.published`, `delivery.batch.accepted`, `delivery.batch.content_deleted`, `delivery.batch.delivered`, `delivery.batch.ready`, `delivery.batch.rework_requested`, `delivery.batch.superseded`, `delivery.datasheet.generated`, `delivery.destination.failed`, `delivery.schedule.revised`, `content.benchmark.published`, `content.diligence_document.published`, `content.document.published`, `content.document_request.fulfilled`, `content.document_request.submitted`, `content.legal_document.published`, `content.open_door.forwarded`, `content.press_request.submitted`, `support.account_team.changed`, `support.advocate.assigned`, `support.advocate.case_notified`, `support.privacy_request.decided`, `support.privacy_request.opened`, `support.ticket.assigned`, `support.ticket.escalated`, `support.ticket.opened`, `support.ticket.overdue`, `support.ticket.replied`, `support.ticket.resolved`, `ops.case.restriction_proposed`, `ops.commitment.claimability_changed`, `ops.enforcement_test.failed`, `ops.protected.cap_reached`, `ops.protected.stepped_away`, `ops.protective_lock.applied`, `ops.protective_lock.released`, `ops.protective_lock.reviewed`, `ops.signal.recorded`, `ops.welfare_request.acknowledged`, `ops.welfare_request.opened`, `platform.incident.updated`, `platform.maintenance_window.changed`, `platform.sla_clock.at_risk`, `platform.sla_clock.breached`; own: `comms.send_budget.threshold_reached`, `comms.webhook_endpoint.disabled`. Non-notification handlers: `iam.account_deletion.completed` (eraser), `iam.auth_email.sent` (`RecordAuthEmailDelivery`) and webhook fan-out (§5.3.1).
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
| `legal_acceptances` | Acknowledgements of general terms (S-01 consent line, lab sign-up, pending-change acknowledgement in E-25 / L-01) |
| `copy_gate_usages` | Projection: where each gate is rendered, for targeted revalidation |
| `article_feedback` | "Was this helpful?" on help articles, FAQ entries and guides (E-52, M-16, M-22) |
| `update_subscriptions` | Double-opt-in email subscriptions to content topics: research newsletter (M-41), subprocessor changes (S-18), ownership changes (L-26, M-31), legal changes |
| `benchmark_versions` | Versioned benchmark definition and method; immutable from `published`; retracted versions stay with a notice |
| `benchmark_results` | One row per subject × metric on a benchmark version: the leaderboard data |
| `document_request_items` | Documents requested within one diligence request |
| `floor_threads`, `floor_posts` | v2 (C12) |

- **Commands:** `SyncContentRelease`, `DraftDocument`, `PublishDocument`, `RetireDocument`, `CreateRedirect`, `PublishLegalDocumentVersion`, `WithdrawLegalDocumentVersion`, `RecordLegalAcceptance`, `RecordConsent`, `RevokeConsent`, `RecordArticleFeedback`, `Subscribe`, `ConfirmSubscription`, `Unsubscribe`, `DefineBenchmark`, `DraftBenchmarkVersion`, `RecordBenchmarkResults`, `PublishBenchmark`, `RetractBenchmarkVersion`, `UploadDiligenceDocument`, `WithdrawDiligenceDocument`, `RequestDocument`, `AssignDocumentRequest`, `RecordNdaSigned`, `FulfilDocumentRequest`, `DeclineDocumentRequest`, `SubmitPressRequest`, `AcknowledgePressRequest`, `ForwardOpenDoorRequest`, `ClosePressRequest`, `DeclinePressRequest`, `AcceptContribution`, `PostToFloor`.
- **Queries:** `GetPageByRoute`, `ListDocuments`, `GetLegalDocument`, `GetLegalDocumentDiff`, `GetLegalAcceptanceStatus`, `GetCopyGate`, `SearchHelpArticles`, `GetHelpArticle`, `ListBenchmarks`, `GetLeaderboard`, `ListDiligenceDocuments`, `ListDocumentRequests`, `ListPressRequests`, `GetConsents`, `GetSitemap`, `GetContentHealth`, `ListTopicSubscribers`, `ExportPractitionerData`.
- **Publishes:** `content.benchmark.published`, `content.consent.recorded`, `content.consent.revoked`, `content.contribution.accepted`, `content.copy_gate.changed`, `content.diligence_document.published`, `content.document.published`, `content.document.retired`, `content.document_request.fulfilled`, `content.document_request.submitted`, `content.legal_document.effective`, `content.legal_document.published`, `content.open_door.forwarded`, `content.press_request.submitted`.
- **Consumes:** `iam.account_deletion.completed`, `labs.engagement.closed`, `labs.engagement.opened`, `staffing.placement.started`, `quality.agreement.computed`, `ledger.metric.restated`, `ledger.quarter.published`, `ops.commitment.claimability_changed`.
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
| `contact_routes` | The topic catalogue (E-53 topic picker, L-25 categories, public and system routes) |
| `ticket_events` | Append-only status and routing history; the replayable source for the reporting view (20 §2.4 rule 4) |
| `ticket_escalations` | A hand-off from a ticket to the module that decides |
| `ai_answers` | Labelled AI output: the requester's optional instant answer (E-53) and staff reply drafts |
| `account_team_members` | Named contacts and deputies (L-25 cards) |
| `advocate_current` | Projection of the current advocate per scope, rebuilt from `advocate_assignments` in the same transaction as each insert (and by `support.rebuild_advocate_current`) |
| `privacy_request_events` | Append-only history (status, identity checks, extension notice, fulfilment links) |

- **Commands:** `OpenTicket`, `OpenPublicTicket`, `OpenSystemTicket`, `ReplyToTicket`, `AddInternalNote`, `DraftAiAnswer`, `RecordAiAnswerFeedback`, `AssignTicket`, `RerouteTicket`, `SetTicketPriority`, `LinkTicketItem`, `UnlinkTicketItem`, `EscalateTicket`, `LinkEscalationResult`, `RecordEscalationDeclined`, `WithdrawEscalation`, `ResolveTicket`, `ReopenTicket`, `RateTicket`, `RevealTicketRequester`, `BroadcastIncidentUpdate`, `OpenTicketFromEmail`, `SetAccountTeam`, `ArchiveAccountTeam`, `SetAccountTeamMember`, `EndAccountTeamMember`, `SetAwayPeriod`, `UpdateMemberHours`, `SetSharedChannel`, `AssignAdvocate`, `EndAdvocateAssignment`, `SetAdvocateRule`, `OpenPrivacyRequest`, `RequestPrivacyIdentityCheck`, `VerifyPrivacyRequester`, `StartPrivacyRequest`, `ExtendPrivacyRequest`, `RecordPrivacyFulfilment`, `DecidePrivacyRequest`, `WithdrawPrivacyRequest`.
- **Queries:** `GetHelpHome`, `GetHelpForPage`, `GetHelpArticleView`, `GetContactOptions`, `PreviewTicketContext`, `ListTickets`, `GetTicket`, `GetLabSupport`, `GetSupportQueue`, `GetSupportHealth`, `GetTicketNotificationFacts`, `ListTicketsLinkedTo`, `GetAdvocate`, `ListPrivacyRequests`, `GetPrivacyRequest`, `ExportPractitionerData`.
- **Publishes:** `support.account_team.changed`, `support.advocate.assigned`, `support.advocate.case_notified`, `support.privacy_request.decided`, `support.privacy_request.extended`, `support.privacy_request.opened`, `support.ticket.assigned`, `support.ticket.escalated`, `support.ticket.opened`, `support.ticket.overdue`, `support.ticket.rated`, `support.ticket.reopened`, `support.ticket.replied`, `support.ticket.resolved`.
- **Consumes:** `iam.account_deletion.completed`, `iam.data_export.ready`, `iam.lab_member.suspended`, `iam.staff_access.expired`, `iam.staff_access.revoked`, `labs.lab_org.created`, `quality.lab_issue.raised`, `pay.dispute.opened`, `standing.account_review.opened`, `comms.inbound_reply.received`, `comms.message.bounced`, `comms.message.failed`, `comms.webhook_endpoint.disabled`, `content.document.published`, `content.document.retired`, `ops.signal.recorded`, `ops.welfare_request.opened`, `platform.incident.updated`, `platform.sla_clock.at_risk`, `platform.sla_clock.breached`.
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
| `signal_input_catalogue` | What a T&S rule may read |
| `ts_rules` | Versioned rule definitions |
| `case_signals` | Signals grouped into a case |
| `case_texts` | Erasable companion text for findings, reasoning and rationales |
| `protected_categories` | The catalogue of sensitive-content categories (E-56 "What this is") |
| `exposure_cap_overrides` | Engagement-level caps, which can only be lower than the C14 default |
| `exposure_session_entries` | Source rows for exposure, one per closed Protected work session |
| `no_penalty_audits` | Quarterly evidence that stepping away carries no penalty (A-23 §3) |
| `commitment_versions` | Versioned policy for a commitment |
| `enforcement_controls` | The appendix "commitment → enforcing control" map as data, one row per hard control with its named test |
| `commitment_claims` | Where a commitment is stated publicly (A-27 "Claimed on N pages") |
| `queue_definitions` | The A-01 queue catalogue |
| `queue_items` | Cross-queue projection for A-01 (one row per open promise clock) |
| `decision_samples` | Weekly QA-of-ops: leads pull random DRs for a second look (A-01 §5) |
| `decision_sample_items` | Weekly QA-of-ops: leads pull random DRs for a second look (A-01 §5) |

- **Commands:** `DefineTsRule`, `ActivateTsRule`, `RetireTsRule`, `SetSignalInputClass`, `RecordSignal`, `DismissSignal`, `ReopenSignal`, `MergeSignal`, `OpenCase`, `AssignCase`, `AttachSignalToCase`, `LinkCaseEvidence`, `UnlinkCaseEvidence`, `AddFinding`, `WithdrawFinding`, `RequestPractitionerAccount`, `WaiveAccountRequest`, `DraftProposal`, `ProposeRestriction`, `WithdrawProposal`, `RejectProposal`, `ApproveRestriction`, `RecordFraudFinding`, `ApproveFraudFinding`, `RejectFraudFinding`, `WithdrawFraudFinding`, `ReverseFraudFinding`, `CloseCase`, `ApplyProtectiveLock`, `ReviewProtectiveLock`, `ReleaseProtectiveLock`, `OptIntoProtectedAssignments`, `UpdateProtectedSettings`, `StepAwayFromProtected`, `ProposeExposureCapOverride`, `ApproveExposureCapOverride`, `RecordExposure`, `OpenWelfareRequest`, `AcknowledgeWelfareRequest`, `RecordCounsellingReferral`, `AttestCounsellingAttendance`, `RecordReferralDeclined`, `CloseWelfareRequest`, `DefineCommitment`, `SetCommitmentOwner`, `DraftCommitmentVersion`, `SubmitCommitmentVersionForSignoff`, `ReturnCommitmentVersion`, `DefineEnforcementControl`, `SetCommitmentParameter`, `ApproveCommitmentParameter`, `RejectCommitmentParameter`, `WithdrawCommitmentParameter`, `SignOffCommitment`, `WithdrawSignOff`, `AnnounceCommitment`, `WithdrawCommitmentAnnouncement`, `RevokeClaimability`, `RecomputeClaimability`, `RecordEnforcementTestResult`, `ApplyClockEventToQueue`, `EraseOnAccountDeletion`, `DrawDecisionSample`, `RecordSampleReview`, `DecideModerationReport`.
- **Queries:** `GetOpsHome`, `ListQueueItems`, `GetNextQueueItem`, `ListSignalsAndCases`, `GetCase`, `GetProposalPreview`, `GetProtectiveLockStatus`, `GetProtectedSettings`, `GetExposureAllowance`, `GetWelfareOverview`, `GetCommitmentRegister`, `GetCommitmentDetail`, `GetCommitmentStatus`, `GetCommitmentParameter`, `GetSignalInputCatalogue`, `ListSeparationOfDutiesRules`, `GetModerationLog`, `ExportPractitionerData`.
- **Publishes:** `ops.case.closed`, `ops.case.fraud_finding_recorded`, `ops.case.fraud_finding_reversed`, `ops.case.opened`, `ops.case.restriction_approved`, `ops.case.restriction_proposed`, `ops.commitment.claimability_changed`, `ops.commitment.parameter_changed`, `ops.enforcement_test.failed`, `ops.moderation.action_published`, `ops.protected.cap_reached`, `ops.protected.opted_in`, `ops.protected.settings_changed`, `ops.protected.stepped_away`, `ops.protective_lock.applied`, `ops.protective_lock.released`, `ops.protective_lock.reviewed`, `ops.signal.dismissed`, `ops.signal.recorded`, `ops.welfare_request.acknowledged`, `ops.welfare_request.opened`, `ops.welfare_request.referred`.
- **Consumes:** `iam.account_deletion.completed`, `iam.break_glass.invoked`, `iam.mfa_factor.removed`, `iam.staff_access.expired`, `iam.staff_access.granted`, `iam.staff_access.revoked`, `iam.unrecognised_sign_in.reported`, `profile.credential.discipline_flag_found`, `profile.credential.duplicate_detected`, `profile.credential.forgery_suspected`, `profile.identity_verification.failed`, `profile.identity_verification.referred`, `staffing.offer_parity.flagged`, `work.problem_report.submitted`, `work.time_correction.decided`, `work.work_session.closed`, `quality.investigation.finding_recorded`, `pay.payout_method.changed`, `standing.account_review.decided`, `standing.account_review.opened`, `standing.appeal.decided`, `standing.appeal.escalated`, `standing.appeal.submitted`, `standing.appeal.withdrawn`, `standing.restriction.imposed`, `standing.restriction.lifted`, `ledger.metric_computation.completed`, `comms.message.sent`, `content.copy_gate.changed`, `platform.sla_clock.at_risk`, `platform.sla_clock.breached`, `platform.sla_clock.paused`, `platform.sla_clock.resumed`, `platform.sla_clock.started`, `platform.sla_clock.stopped`.
- **Pages:** primary A-01, A-21, A-22, A-23, A-27, A-28, E-56. *Contributes:* M-07 and all gated copy (claimability), M-17.
- **Upstream:** 15, 16, 11, 20, 26. **Downstream:** 18, 15, 14, 23, 17.

### 3.17 Module 26 · Platform (`platform`)

**Responsibility.** Generic capabilities every module uses (the shared kernel): transactional outbox and idempotent consumers, job runs and schedules, the audit log (access and actions, mirrored per tenant), files and their classification and retention, SLA clocks with business calendars, retention execution with deletion receipts, search, first-party analytics, feature flags, configuration, reference data (countries, currencies, languages), reference codes, idempotency keys, the raw inbound-webhook inbox, and tenant security status (L-20). Platform consumes events only for projections and system pages (per `35` R-025): `pay.pay_run.*` (S-12), `delivery.batch.content_deleted` (certificates), `iam.account_deletion.completed` (analytics erasure), `standing.chain.verification_failed` (integrity incident, R-050) and the `tenant_security_profiles` refresh events (R-022); it makes no domain decisions.

| Entity | Notes |
|---|---|
| `outbox_events` | Envelope per `00` §9.1; strictly insert-only; relay work lives in `outbox_pending`, claimed in `(recorded_at, id)` order (ADR-0020) |
| `consumer_receipts` | Consumer × event ID processed (idempotent inbox) |
| `job_runs`, `schedules` | Every job run recorded with outcome (unique `job_name, idempotency_key, attempt`); no-op short-cadence runs kept 7 days then rolled into `job_run_daily_counts` (R-139); every schedule is a `schedules` row declared in `jobs.ts` (R-140) |
| `audit_log` | **Append-only.** Actor, action, object, tenant, purpose, result, IP region; client slice exposed to L-19 |
| `files` | Bucket (catalogue R-093), path, SHA-256, size, MIME, classification (`pii_direct`, `pii_sensitive`, `pii_indirect`, `tenant_confidential`, `internal`, `public`), tenant, retention policy, structural scan status (`clean`, `blocked`), deleted at, deletion receipt |
| `retention_policies`, `deletion_receipts` | Category (`34` §4.2 code list, per `35` R-121) → period, legal basis (D-08), `is_provisional`; receipt per executed deletion, including `account_deletion` receipts per closure with status `erased`, `scheduled` or `held` (R-122, R-123) |
| `sla_definitions`, `sla_clocks`, `sla_clock_events` | Catalogue (Ops §0.4), clocks per subject, start/pause/resume/stop/breach with reasons |
| `business_calendars` | Jurisdiction holidays for business-day clocks |
| `feature_flags`, `config_parameters` | Versioned; commitment parameters live in 25 |
| `countries`, `currencies`, `languages` | Reference data |
| `reference_codes`, `idempotency_keys` | `ERR-…`; request de-duplication |
| `webhook_inbox` | Raw inbound provider payloads, signature result, processing status |
| `analytics_events`, `search_documents` | First-party events (consent-gated); full-text index |
| `tenant_security_profiles` | L-20 projection refreshed by `RefreshTenantSecurityProfile` from 13 tiers, 23 attestations and 10 SSO events; no module reads tiers from it (R-022) |
| `outbox_pending` | The relay's work queue, written in the same transaction as the event so the event ledger stays strictly insert-only (ADR-0003's `relayed_at` column is replaced by this table; §11 Q-26-2) |
| `audit_daily_rollups` | Per-tenant daily counts for the L-19 summary strip and the aggregated practitioner line ("Practitioners on project (aggregated): 412 item views") |
| `retention_targets` | Registry of what each category deletes and which module function does it (keeps erase logic inside the owning module, `00` §2) |
| `legal_holds` | Suspends retention for a scope (litigation, regulator request, open case) |
| `business_calendar_holidays` | Jurisdiction calendars for business-day clocks |
| `feature_flag_versions` | Release gates, kill switches and experiments, evaluated server-side (SSR and JS-off safe) |
| `config_parameter_versions` | Operational "N values" (`00` §12.3): every number a module reads that is not a commitment parameter (`work.idle_hold_minutes`, `iam.otp_ttl_seconds`, `platform.signed_url_ttl_seconds` …) |
| `analytics_consents` | Consent state for first-party analytics (D-22, S-17) |
| `security_assessments` | Platform-wide assessments (pen tests, readiness reviews) and findings with tenant impact |
| `security_findings` | Platform-wide assessments (pen tests, readiness reviews) and findings with tenant impact |
| `incidents` | Service state for S-07 (incident card), S-08 (maintenance) and S-12 (status page, v1) |
| `incident_updates` | Service state for S-07 (incident card), S-08 (maintenance) and S-12 (status page, v1) |
| `maintenance_windows` | Service state for S-07 (incident card), S-08 (maintenance) and S-12 (status page, v1) |
| `rate_limit_counters` | Exact per-key counters for non-authentication limits (`02` row 13): lab API per key, search and 404 suggestions per client, verify-code and Record lookups, exports, broken-link reports, analytics ingest |
| `change_proposals` | Pending two-person changes to platform settings: a config parameter with `requires_two_person`, disabling or re-timing an `is_commitment_critical` schedule, and kill switches on flags owned by commitment-critical paths |
| `signing_keys` | One Ed25519 registry with purposes `record` and `artifact`; status `active`, `retired`, `compromised` (R-079, ADR-0018) |
| `retention_deferrals` | Rows held from erasure by a legal hold, erased on release (R-122) |
| `job_run_daily_counts` | Daily rollup of no-op short-cadence job runs (R-139) |
| `breach_assessments` | Risk assessment, regimes, decision to notify and DR per `personal_data_breach` incident (R-131) |
| `slo_measurements` | Append-only SLI per SLO and window (R-147) |

- **Commands:** `AppendOutbox`, `RelayOutbox`, `DeliverEvent`, `MarkConsumerDead`, `RequestEventReplay`, `ReceiveWebhook`, `ProcessWebhook`, `SyncSchedules`, `ReleasePreflight`, `ReleaseSync`, `DeployGuard`, `RecordRestoreDrill`, `DispatchDueJobs`, `TriggerJobManually`, `SetScheduleEnabled`, `SweepStuckJobRuns`, `ClaimIdempotencyKey`, `CompleteIdempotencyKey`, `CheckRateLimit`, `CheckCriticalSchedules`, `RollupNoopJobRuns`, `RecordErrorReference`, `RecordAudit`, `ExportAuditLog`, `RollupAuditDaily`, `RegisterUpload`, `FinaliseUpload`, `ScanFile`, `QuarantineFile`, `ResolveQuarantine`, `IssueSignedUrl`, `StreamDecryptedFile`, `RequestFileDeletion`, `DeleteFileObject`, `ExpireAbandonedUploads`, `SetFileRetention`, `DraftRetentionPolicy`, `PublishRetentionPolicy`, `PlaceLegalHold`, `ReleaseLegalHold`, `ExecuteRetention`, `MirrorDeletionReceipt`, `RecordDeletionReceipt`, `IssueDeletionCertificate`, `StartClock`, `ExtendClock`, `PauseClock`, `ResumeClock`, `StopClock`, `ExplainBreach`, `SweepClocks`, `ActivateSlaDefinition`, `UpsertCalendarHolidays`, `SetFeatureFlag`, `ArchiveFeatureFlag`, `SetConfigParameter`, `ProposeChange`, `ApproveChange`, `RejectChange`, `WithdrawChange`, `IndexDocument`, `RemoveDocument`, `RecordAnalyticsConsent`, `TrackEvent`, `ForwardAnalytics`, `DeclareIncident`, `PostIncidentUpdate`, `ResolveIncident`, `RecordBreachAssessment`, `ApplyStatusProviderUpdate`, `ScheduleMaintenanceWindow`, `ExtendMaintenanceWindow`, `CancelMaintenanceWindow`, `StartMaintenanceWindow`, `CompleteMaintenanceWindow`, `SetTenantSecurityProfile`, `RotateSigningKey`, `MarkSigningKeyCompromised`, `RewrapCiphertexts`, `EvaluateSlos`, `RecordSecurityAssessment`, `RecordSecurityFinding`, `UpdateSecurityFinding`, `AcceptSecurityRisk`.
- **Queries:** `GetAuditLog`, `GetAuditSummary`, `GetAuditTrail`, `LookupErrorReference`, `GetClock`, `ListClocksForSubject`, `ListAtRiskClocks`, `GetSlaDefinition`, `ComputeDueAt`, `PreviewDueAt`, `IsUnderLegalHold`, `GetTenantSecurity`, `ListRetentionPolicies`, `ListDeletionReceipts`, `GetDeletionReceipt`, `Search`, `SuggestForMissingRoute`, `EvaluateFlags`, `GetFlag`, `GetConfig`, `GetServiceStatus`, `GetOpsHealth`, `ListSigningKeys`, `GetPayRunStatusPanel`, `ListJobRuns`, `ListSchedules`, `ListDeadLetters`, `GetReferenceData`, `GetAnalyticsConsent`.
- **Publishes:** `platform.config_parameter.changed`, `platform.feature_flag.changed`, `platform.file.scanned`, `platform.incident.updated`, `platform.maintenance_window.changed`, `platform.retention.executed`, `platform.signing_key.compromised`, `platform.signing_key.rotated`, `platform.sla_clock.at_risk`, `platform.sla_clock.breach_explained`, `platform.sla_clock.breached`, `platform.sla_clock.paused`, `platform.sla_clock.resumed`, `platform.sla_clock.started`, `platform.sla_clock.stopped`.
- **Consumes:** `iam.account_deletion.completed`, `iam.sso_connection.changed`, `labs.project.created`, `labs.project.phase_changed`, `pay.pay_run.approved`, `pay.pay_run.late`, `pay.pay_run.sent`, `standing.chain.verification_failed`, `delivery.batch.content_deleted`, `content.diligence_document.published`; own: `platform.config_parameter.changed`, `platform.feature_flag.changed`, `platform.incident.updated`, `platform.retention.executed`.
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
| Brief type | The kind of judgment: pairwise, ranked, rubric grading, rubric authoring, reference response, code; the purpose of a brief (production, qualification, calibration, training, ceiling, realism, gold check) is `briefs.purpose` | `brief_type` (`pairwise`, `ranked`, `rubric_grade`, `rubric_author`, `reference_response`, `code`) | "Pairwise preference", "Standard grading", …. The codes are canonical in schema and code; blueprint W-02–W-04 route names map to them in 15 §2.3.7 (per `35` R-009) | "rubric" in UI labels |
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
| Agreement | Inter-rater agreement with CI and n, reported against the expert ceiling; method `AGR-1` computes Krippendorff's α | `agreement_snapshot` | "Agreement coefficient (α)"; κ only where Cohen's or Fleiss' κ is the statistic actually shown; always with ceiling, n and method (per `35` R-013) | accuracy (when meaning agreement), "κ" for an α figure |
| Expert ceiling | Human–human agreement on the same task, the reference line for agreement (16 §4.9 definition; per `35` R-012) | `agreement_snapshot.ceiling`, `ceiling_references` | "Expert ceiling" | — |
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
| Ledger metric | A defined, versioned figure; canonical IDs are `LG-*` only (blueprint M §0.6); A-26 `LED-*` examples map 1:1; the registry is `20` §2.3 (per `35` R-016) | `metric_definition.key` | Ledger figure with definition, as-of and n | KPI (in public UI), `LED-*` IDs |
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
5. **Pay line → source** is polymorphic (`source_type`: `work_session`, `brief`, `calibration_round`, `training_module`, `review`, `ending_notice`, `referral`, `late_compensation`, `adjustment`, `hold_release`, and v1 fixed units `background_check`, `reference_letter`, `counselling_session`, `contribution` per R-111) with a unique constraint on (`source_type`, `source_id`, `line_type`, `revision`) to make accrual idempotent while allowing a superseding revision (per `35` R-024).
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
| X11 | Every published figure resolves to a Ledger metric definition version, a published benchmark result row (method version, n, CI), or an export-schema datasheet field definition, and carries `definition_ref`; the Ledger stays the only source for operational figures about practitioners, pay and quality (C6; per `35` R-030) | 20, 21, 23 | `GetLedgerFigure` is the only operational number source; content lint checks `definition_ref` |
| X12 | Assignment of a Protected brief is blocked at the exposure cap and without opt-in (C14) | 15 with 25 | `ReserveNextBrief` guard |
| X13 | A level can be lowered only by an appeal decision or account review outcome (C18 via C4) | 19 with 18 | `ApplyLevelChangeFromAppeal` is the only downward path |

---

## 8. Open questions and naming decisions

| # | Question | Refs | Proposed answer | Needs |
|---|---|---|---|---|
| Q-1 | The public board (M-04) calls engagement listings "briefs", while the lexicon defines a brief as a unit of work. Keep the marketing shorthand or relabel the board "Open engagements"? | M-04, M-05, E-16, playbook §5.1 | Keep URLs (`/briefs`) and the "Open briefs" heading (it is the lexicon's recruiting word), but cards and listing pages say "engagement" for the offering and "brief" only for units of work. Code always uses `engagement_listing` | Design (D-70 family) |
| Q-2 | Two Ledger metric ID schemes (`LG-*` in M §0.6, `LED-*` in A-26) | M-20, A-26 | **Resolved by `35` R-016.** `LG-*` only; A-26 examples map 1:1; new keys registered in `20` §2.3 | Research/Data (D-64) |
| Q-3 | Is a client-provided calibration or qualification set tenant data? | D-09, D-19 | Yes when client-provided (carries `lab_org_id`); our own qualification sets are platform-owned. Qualification answers never become gold items until D-09 is decided | Legal (D-09) |
| Q-4 | Does a challenge outcome on an application (E-14) go to 16 (challenge) or 18 (appeal)? | E-14, A-24, D-50 | Score-band disputes are challenges (16, C10); a decline decision itself is appealable (18, A-24 lists "application decline") | Ops (D-50) |
| Q-5 | Who owns the field and credential taxonomy? | D-46 | Module 11 holds it; Ops edits it; other modules read it | Ops (D-46) |
| Q-6 | Pay for submitted but not accepted briefs | D-26 | **Resolved by `35` R-101.** Build default `pay.submitted_time_payable_policy = on_submission`: all submitted time is paid except where a fraud finding forfeits it after appeal (R-097); `on_acceptance` stays a parameter value. D-26 confirms; launch copy is gated until it does | Finance (D-26) |
| Q-7 | Wind-down expected-hours basis | D-27 | **Default adopted per `35` R-105.** `wind_down_calculations` stores both inputs and the rule version; default rule `higher_of` (offer hours vs trailing 4-week average); per-unit hourly equivalent = locked unit rate × 3600 ÷ midpoint of the card's estimate range | Finance (D-27) |
| Q-8 | Separation of duties with a tiny team | C4, Ops §0.5, `01` K4 | **Resolved by `35` R-087.** External contracted staff accounts in 10 (`is_external`): `appeals_reviewer`, `finance_approver`, QA/Standards approver, Advocate when C4 is claimed; `ops.signoff_min_distinct_people = 2`; A-27 keeps affected commitments `not_claimable` until two eligible humans exist | Exec (D-73) |
| Q-9 | Lab billing inside 13 | L-22 | Keep in 13 until self-serve billing (v2) | Architecture |
