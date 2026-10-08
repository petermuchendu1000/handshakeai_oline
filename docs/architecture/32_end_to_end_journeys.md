# 32 · End-to-end journeys

*Cross-cutting document · Status: baseline v1, integration round 1 applied (`35_integration_resolutions.md`) · Date: 8 October 2026 · Reads with: `03_domain_model.md` (module catalogue and context map), module documents `10_*`–`26_*` (the detail each step cites), `_integration_notes.md` (gaps reported by module writers)*

This document traces seven complete journeys through every module they touch, so that a reader can follow one practitioner, one lab project or one dollar from the first page to the last record without opening seventeen documents. It names the exact commands, events, queries and tables the module documents define; it introduces **no new names**. Where a module document proposes a name that `03_domain_model.md` does not list yet, the name is used as the module document spells it and marked †. Where two module documents disagree, §10 records the conflict with a proposed resolution. Where a producer emits an event that its named consumer does not handle (or the names differ), §11 records the **broken hand-off**; journey diagrams show the intended flow and label the broken step with its ID (for example `HO-01`).

Contents: 1 Notation · 2 System map · 3 Practitioner lifecycle · 4 Lab lifecycle · 5 Money flow · 6 Good Standing · 7 Engagement wind-down · 8 Account deletion and data export · 9 Incident during a pay run · 10 Cross-module conflicts · 11 Broken hand-offs · 12 Assumptions and open questions.

---

## 1. Notation

### 1.1 Participants

Sequence diagrams use the module codes from `03_domain_model.md` §1 (the three-letter code, never the schema name, so `LAB` is module 13 and `LED` is module 20).

| Code | Module | Code | Module | Code | Module |
|---|---|---|---|---|---|
| `IAM` | 10 Identity & Access | `QUA` | 16 Quality | `COM` | 22 Communications |
| `PRF` | 11 Practitioner Profile & Credentials | `PAY` | 17 Pay & Payouts | `CNT` | 23 Content & Benchmarks |
| `VET` | 12 Vetting & Qualification | `STD` | 18 Standing & Appeals | `SUP` | 24 Support |
| `LAB` | 13 Lab Accounts & Engagements | `REC` | 19 Practice Record & Levels | `OTS` | 25 Ops, Trust & Safety |
| `STF` | 14 Panels, Matching & Staffing | `LED` | 20 Open Ledger | `PLT` | 26 Platform |
| `WRK` | 15 Work Execution | `DLV` | 21 Delivery & Datasets | `OB` | the transactional outbox (`platform.outbox_events`) and its relay |

### 1.2 Arrow and box conventions

| Notation | Meaning | Rule it follows |
|---|---|---|
| `A->>B: Command` inside a shaded `rect` | A command, or a kernel command, executed inside one Postgres transaction | `00` §2, `03` §2.6 rule 3: only Standing kernel commands (`RecordDecision`, `AttachEvidence`, `OpenAccountReview`, `ImposeRestriction`, `LiftRestriction`) and Platform primitives (outbox append, `RecordAudit`, clock commands, `RegisterUpload`) cross a module boundary synchronously as writes |
| `A->>B: GetX` or `query GetX` | A synchronous read through B's public query surface | `03` §2.6 rule 2 |
| `A->>OB: event` then `OB-->>B: Handler` | The producer commits; the relay delivers at least once; B handles the event in its own transaction with a `platform.consumer_receipts` row | `00` §9.2, `26` §4.1 |
| `X->>PLT: webhook` | A provider callback stored raw in `platform.webhook_inbox` and mapped by the owning module's anticorruption layer | `26` §4.2 |
| `Note: HO-nn` | The step depends on a hand-off that is broken today (§11) | — |

Every event in this document is delivered through the outbox path in `26_platform.md` §4.1 (claim, `sendBatch` to Cloudflare Queues, `platform.deliver_event`, per-consumer receipt, per-aggregate ordering guard, retries, dead letter to A-29). That machinery is not repeated in the journey diagrams. Every consequential command writes a Decision Record through `RecordDecision` in the same transaction (`00` §12.1); diagrams show the DR only where it is the point of the step.

### 1.3 What "complete" means here

A journey is complete when every state a person can see has an owner, every promise has a clock or a guard, and every money or standing effect has an append-only row. For each journey the closing table lists the hand-offs (producer event, consumer handler, effect) so the integration test suite in `33` can assert them one by one.

---

## 2. System map

### 2.1 Master map: modules and main flows

The one diagram that shows all seventeen modules at once. It deliberately exceeds the "about 25 relationships" guideline in `00` §15 because its purpose is the whole picture; every arrow is expanded in a later section. Solid arrows are domain events through the outbox; dotted arrows are synchronous queries or reporting views; thick arrows are kernel commands.

```mermaid
flowchart LR
  subgraph found["Foundation"]
    IAM["10 IAM<br/>actor, sessions, closure, export"]
    PLT["26 Platform<br/>outbox, jobs, clocks, files, audit, incidents"]
  end
  subgraph supply["Supply"]
    PRF["11 Profile<br/>identity, credentials"]
    VET["12 Vetting<br/>applications, qualifications"]
    STF["14 Staffing<br/>panels, offers, placements, endings"]
  end
  subgraph client["Client"]
    LAB["13 Labs<br/>projects, SOWs, Standards, engagements, invoices"]
    DLV["21 Delivery<br/>batches, datasheets, acceptance"]
  end
  subgraph work["Work and quality"]
    WRK["15 Work<br/>items, briefs, Work log"]
    QUA["16 Quality<br/>review, challenges, agreement, verdicts"]
  end
  subgraph money["Money"]
    PAY["17 Pay<br/>lines, holds, runs, payouts, statements"]
  end
  subgraph trust["Accountability"]
    OTS["25 Ops T and S<br/>cases, fraud findings, welfare, Commitment Register"]
    STD["18 Standing<br/>DRs, account reviews, restrictions, appeals"]
    REC["19 Record<br/>entries, verify codes, levels"]
  end
  subgraph publish["Publishing and contact"]
    LED["20 Open Ledger"]
    CNT["23 Content"]
    COM["22 Comms"]
    SUP["24 Support"]
  end
  PRF -->|"profile.* verification events"| VET
  VET -->|"application.decided"| STF
  LAB -->|"engagement.opened, rate_raised"| STF
  STF -->|"placement.started, ready, ended"| WRK
  LAB -->|"standard_release.effective"| WRK
  LAB -->|"workflow_version.saved"| QUA
  WRK -->|"brief.submitted"| QUA
  QUA -->|"submission.accepted, review.rework_requested"| WRK
  WRK -->|"work_session.closed"| PAY
  QUA -->|"submission.accepted, challenge.decided"| PAY
  STF -->|"ending_notice_issued"| PAY
  QUA -->|"item.finalised"| DLV
  DLV -->|"batch.accepted"| LAB
  STF -->|"placement.started, ended"| REC
  VET -->|"qualification_result.issued"| REC
  REC -->|"level.changed"| QUA
  QUA -->|"investigation.finding_recorded"| OTS
  OTS ==>|"OpenAccountReview, ImposeRestriction"| STD
  STD -->|"restriction.imposed, appeal.decided"| WRK
  STD -->|"account_review.opened, appeal.decided"| PAY
  STD -->|"status.changed"| IAM
  PAY -.->|"GetPayOwed"| IAM
  PAY -.->|"CalculateWindDown"| STF
  work -.->|"reporting views"| LED
  money -.->|"reporting views"| LED
  LED -->|"quarter.published"| CNT
  OTS -->|"commitment.claimability_changed"| CNT
  trust -->|"rights notices"| COM
  COM -->|"bounced, inbound_reply"| SUP
  PLT -->|"sla_clock.*, incident.updated"| SUP
```

External systems sit at the edges of this map and are reached only through ports (`01` §5.3, `02`): Didit (11, identity), credential registries (11), Stripe Connect, Stripe Global Payouts and Wise (17, payouts), Stripe Invoicing (13, receivables), Documenso (13, 23, signatures), Resend (22, email), Better Stack (26, status and heartbeats), FreeTSA and OpenTimestamps (18, chain anchoring), Cloudflare Queues and Workflows (26, jobs).

### 2.2 Synchronous dependencies on the critical paths

Events carry facts; these synchronous reads and kernel writes are where one module's command cannot proceed without another module's answer. Each one is a fail-closed point (AP11): if the callee is unavailable the caller refuses, it never guesses.

```mermaid
flowchart LR
  VET["12 DecideApplication"] -.->|"GetPanelCapacity"| STF["14"]
  STFI["14 IssueEndingNotices"] -.->|"CalculateWindDown"| PAY["17"]
  STFO["14 SendOffers"] -.->|"GetRateCard, CalculateWindDown example"| PAY
  IAMD["10 ScheduleAccountDeletion"] -.->|"GetPayOwed"| PAY
  WRKR["15 ReserveNextBrief"] -.->|"GetActiveRestrictions"| STD["18"]
  WRKR -.->|"GetProtectedSettings"| OTS["25"]
  WRKR -.->|"GetPinnedStandard"| LAB["13"]
  PAYA["17 AccrueWorkTime"] -.->|"GetPlacementTerms"| STF
  QUAS["16 sampling subscriber"] -.->|"GetSubmissionForReview"| WRK["15"]
  RECF["19 FinaliseRecordEntry"] -.->|"GetPlacementSummary, GetRecordReviewFacts, GetEngagementTimeStats"| STF
  OTSA["25 ApproveRestriction"] ==>|"OpenAccountReview, ImposeRestriction"| STD
  DEC["Every deciding command"] ==>|"RecordDecision, AttachEvidence"| STD
  DEC ==>|"append_outbox, StartClock, RecordAudit"| PLT["26"]
```

### 2.3 Journey × module matrix

● = the journey changes state in the module; ○ = the journey reads from the module only.

| Journey | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 | 26 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| §3 Practitioner lifecycle | ● | ● | ● | ○ | ● | ● | ● | ● | ● | ● | ○ | — | ● | ○ | — | ○ | ● |
| §4 Lab lifecycle | ● | ○ | ○ | ● | ● | ● | ● | ○ | ● | ● | ● | ● | ● | ● | ● | ○ | ● |
| §5 Money flow | — | ○ | — | ● | ○ | ○ | ○ | ● | ● | — | ● | ○ | ● | ○ | — | ○ | ● |
| §6 Good Standing | ● | ○ | ● | — | ● | ● | ● | ● | ● | ● | ● | ○ | ● | — | ● | ● | ● |
| §7 Wind-down | — | — | — | ● | ● | ● | ● | ● | ● | ● | ● | ○ | ● | — | — | — | ● |
| §8 Deletion and export | ● | ● | ● | — | ● | ● | ● | ● | ● | ● | — | — | ● | ● | ● | — | ● |
| §9 Pay-run incident | — | — | — | — | — | ● | — | ● | — | — | ● | — | ● | ○ | ● | ○ | ● |

---

## 3. Journey 1: practitioner lifecycle

From a public listing to a promoted level. Commitments exercised along the way: C1 (every paid minute), C3 (Rate Lock, Rule Lock), C4 and C8 (human decisions with reasons), C7 (Work-First Intake), C9 (Work log only), C10 (second-Referee challenge), C11 (Practice Record), C17 and C18 (published pay method and ladder).

### 3.1 Stages at a glance

```mermaid
flowchart LR
  D["Discover<br/>M-04, M-05<br/>13 GetEngagementListing"] --> A["Apply<br/>E-01<br/>12 StartApplicationIntent"]
  A --> C["Checks<br/>E-03, E-06, E-08<br/>11 identity, credentials, work authorisation"]
  C --> Q["Paid qualification<br/>E-11, E-12, E-14<br/>12, 15, 16, 17"]
  Q --> AD["Admission<br/>A-02, A-03<br/>12 DecideApplication, 14 AdmitToPanel"]
  AD --> O["Offer and placement<br/>E-17, E-18<br/>14 SendOffers, StartPlacement"]
  O --> ON["Onboarding<br/>E-20, E-21, E-22, E-33<br/>14, 15, 16, 17"]
  ON --> B["Briefs<br/>E-23, W-01 to W-06<br/>15 ReserveNextBrief, SubmitBrief"]
  B --> R["Referee review, rework, challenge<br/>W-05, E-26 to E-28<br/>16"]
  R --> P["Pay line, statement, payout<br/>E-29, E-30<br/>17"]
  P --> RE["Practice Record entry<br/>E-35, E-36<br/>19 FinaliseRecordEntry"]
  RE --> L["Level promotion<br/>E-38<br/>19 PromoteLevel or DecidePromotion"]
  B -.->|"next brief"| B
```

| Stage | Owner of the state the practitioner sees | Promise clock (`00` §12.2) | Append-only record written |
|---|---|---|---|
| Apply | `vetting.applications` (E-05) | `SLA-APP-DECIDE` starts at `MarkApplicationComplete` | `vetting.application_events` |
| Checks | `profile.credentials`, `profile.identity_verifications`, `profile.work_authorisations` (E-07) | `SLA-CRED-VERIFY` | `profile.credential_verifications`, `standing.evidence_items` |
| Qualification | `vetting.qualification_attempts`, `vetting.qualification_results` (E-14) | `SLA-QUAL-RESULT` | `work.work_log_events`, `pay.pay_lines`, DR `QUAL-RESULT/*` |
| Admission | `vetting.vetting_decisions`, `staffing.panel_memberships` (E-05, E-19) | `SLA-APP-DECIDE` stops | DR `APP/*` (12) and DR `PANEL-*` (14, §10 CF-04) |
| Placement | `staffing.offers`, `staffing.placements`, `staffing.placement_onboarding_steps` (E-17, E-20) | — | `staffing.document_signatures`, DR `PLACEMENT/start` |
| Briefs and review | `work.briefs`, `quality.submission_assessments`, `quality.reviews` (W-06, E-26, E-27) | `SLA-CHALLENGE` on a challenge | `work.submissions`, `quality.issue_messages`, DR `REVIEW/*` |
| Pay | `pay.pay_lines`, `pay.statements` (E-29, E-30) | `SLA-PAY-RUN` | `pay.pay_line_events`, `pay.journal_entries`, `pay.statements` |
| Record and level | `record.record_entries`, `record.level_assignments` (E-35, E-38) | `SLA-PROMOTION` † (19) | `record.level_assignments`, verify codes |

### 3.2 Discover and apply

```mermaid
sequenceDiagram
  participant V as Visitor
  participant WEB as "M-05 listing and E-01 apply card"
  participant LAB as LAB
  participant STF as STF
  participant VET as VET
  participant IAM as IAM
  participant PRF as PRF
  participant OB as Outbox
  participant COM as COM
  V->>WEB: open /engagements/slug
  WEB->>LAB: GetEngagementListing
  WEB->>STF: GetPanelCapacity for the status line
  WEB->>VET: GetApplyCard
  VET->>LAB: GetEngagementTerms
  VET->>VET: CheckEligibility for the declared country
  V->>VET: StartApplicationIntent name, email, LinkedIn
  V->>IAM: RequestSignIn
  IAM-->>V: magic link S-02
  V->>IAM: CompleteSignIn
  rect rgb(235, 240, 250)
    IAM->>IAM: insert iam.users and contact point
    IAM->>OB: iam.user.created signup_host app
  end
  OB-->>PRF: CreatePractitioner
  rect rgb(235, 240, 250)
    PRF->>PRF: insert profile.practitioners
    PRF->>OB: profile.practitioner.created
  end
  OB-->>IAM: onPractitionerCreated adds actor kind
  OB-->>VET: ConvertApplicationIntent
  rect rgb(235, 240, 250)
    VET->>PRF: GetReusableSteps
    VET->>VET: insert vetting.applications and application_steps snapshot
    VET->>OB: vetting.application.started
  end
  OB-->>COM: S-25.1 received, schedule S-25.2 and S-25.4
```

Notes:
1. The listing, the apply card and the checklist preview render from the same rows that later bind the offer (`labs.engagements`, the step templates, the `SLA-APP-DECIDE` definition), so nothing the visitor reads is free text (`12` §4.1, `13` §4.8).
2. `StartApplication` fails with `VETTING.TARGET_CLOSED` if the panel filled between load and submit; the card switches to the M-19 waitlist from 14 (`SubscribeToWaitlist`).
3. If `ConvertApplicationIntent` dead-letters, the applicant has an account but no application; the dead-letter alert is commitment-critical (`12` §5.4).

### 3.3 Identity, credential and eligibility checks

```mermaid
sequenceDiagram
  participant P as Applicant
  participant PRF as PRF
  participant IDV as "Didit"
  participant REG as "Registry adapter"
  participant PLT as PLT
  participant STD as "STD kernel"
  participant OB as Outbox
  participant VET as VET
  participant PAY as PAY
  P->>PRF: StartIdentityVerification with session ref
  P->>IDV: capture document and selfie
  IDV->>PLT: signed webhook to webhook_inbox
  PLT->>PRF: ApplyIdentityVerificationResult
  PRF->>OB: profile.identity_verification.passed
  P->>PRF: AddCredential
  rect rgb(235, 240, 250)
    PRF->>PLT: StartClock SLA-CRED-VERIFY
    PRF->>OB: profile.credential.added
  end
  OB-->>PRF: StartCredentialCheck, job profile.run_registry_lookup
  PRF->>REG: lookup outside any transaction
  rect rgb(235, 240, 250)
    PRF->>STD: AttachEvidence registry snapshot
    PRF->>STD: RecordDecision CRED verify
    PRF->>PLT: StopClock
    PRF->>OB: profile.credential.verified
  end
  P->>PRF: DeclareWorkAuthorisation
  PRF->>OB: profile.work_authorisation.declared
  OB-->>VET: RefreshApplicationChecklist for each event
  OB-->>PAY: EnsurePayee, rail and contracting entity from the country
  rect rgb(235, 240, 250)
    VET->>VET: all required steps done or blocked
    VET->>PLT: StartClock SLA-APP-DECIDE via MarkApplicationComplete
    VET->>OB: vetting.application.completed
  end
  OB-->>VET: GenerateAiAssistSummary, labelled, never decides
```

1. Partial matches go to the practitioner (`profile.credential.needs_attention`, clock paused with reason); discipline flags and duplicates become T&S signals (`profile.credential.discipline_flag_found`, `.duplicate_detected` → 25 `RecordSignal`), never automatic declines (`11` §4.3).
2. A blocked step (credential `unverifiable`, country `not_yet`) still completes the application with `blocked_reason` so a person decides (C8, `12` §4.2).
3. Identity and credential results are reused by later applications and by placement onboarding (`profile.GetReusableSteps`; 14 completes onboarding step `verification` from `profile.identity_verification.passed`).

### 3.4 Paid qualification

```mermaid
sequenceDiagram
  participant P as Applicant
  participant VET as VET
  participant WRK as WRK
  participant QUA as QUA
  participant R as "Field Referee"
  participant PAY as PAY
  participant PLT as PLT
  participant STD as "STD kernel"
  participant OB as Outbox
  participant REC as REC
  participant COM as COM
  P->>VET: StartQualificationAttempt
  VET->>OB: vetting.qualification_attempt.started
  OB-->>WRK: IssueQualificationBriefs
  WRK->>VET: GetQualificationRunSpec
  P->>WRK: OpenBrief, SaveDraftAnswer, SubmitBrief per brief
  WRK->>OB: work.brief.submitted purpose qualification, work.work_session.closed
  OB-->>PAY: AccrueWorkTime at the rate card, accepted regardless of result
  OB-->>QUA: onBriefSubmitted, purpose rule pi equals 1
  P->>VET: SubmitQualificationAttempt with attestation
  VET->>PLT: StartClock SLA-QUAL-RESULT
  R->>QUA: StartReview, ApproveSubmission with criterion bands
  QUA->>OB: quality.review.approved
  OB-->>VET: RecordQualificationGrade
  R->>VET: IssueQualificationResult with reasons per criterion
  rect rgb(235, 240, 250)
    VET->>STD: RecordDecision QUAL-RESULT issue
    VET->>PLT: StopClock
    VET->>OB: vetting.qualification_result.issued
  end
  OB-->>REC: CreateRecordEntry qualification when qualified
  OB-->>COM: result email, link to E-14
  OB-->>QUA: challenge window opens
```

1. Qualification time is priced by 17 from the Work log, never by 12 (C1, `12` §4.3 step 2; `17` §4.1 step 4). E-14's payment line reads `pay.GetPayOverview`.
2. Rework on a qualification brief is an invariant breach (`quality.review.rework_requested` with purpose `qualification` dead-letters and alerts the QA lead).
3. A challenge on a band runs in 16 (§3.7); `quality.challenge.decided` makes 12 issue a superseding result and 19 supersede the qualification entry (`SupersedeRecordEntry`, reason `challenge_outcome`).

### 3.5 Admission into a panel

```mermaid
sequenceDiagram
  participant S as "Vetting reviewer"
  participant VET as VET
  participant STF as STF
  participant STD as "STD kernel"
  participant PLT as PLT
  participant OB as Outbox
  participant COM as COM
  participant REC as REC
  S->>VET: DraftVettingDecision, preview of E-14, E-05 and S-25
  VET->>STF: GetPanelCapacity, advisory
  S->>VET: DecideApplication admit
  rect rgb(235, 240, 250)
    VET->>STF: GetPanelCapacity again
    VET->>STD: RecordDecision APP admit with snapshot
    VET->>PLT: StopClock SLA-APP-DECIDE
    VET->>OB: vetting.application.decided outcome admit
  end
  OB-->>STF: AdmitToPanel
  rect rgb(235, 240, 250)
    STF->>STF: lock staffing.panels row FOR UPDATE
    alt places remaining
      STF->>STF: insert panel_memberships admitted
      STF->>OB: staffing.panel_membership.admitted
    else capacity race lost
      STF->>STF: insert panel_memberships waitlisted with position
      STF->>OB: staffing.panel_membership.waitlisted, staffing.panel.intake_changed
    end
  end
  OB-->>COM: admission or in-line message from the membership event
  Note over COM: HO-05 Comms still keys S-25.5 on vetting.application.decided
  OB-->>REC: AssignInitialLevel in the panel field
  OB-->>VET: RecordMembershipOutcome
  OB-->>STD: Standing event, review route for declines
```

A decline goes through the same command with `review_route = appeal` (C4, C8): `vetting.application.decided` with `outcome = decline` reaches 22 (S-25.6, rights-locked) and 18 (`onApplicationDecided`), and the applicant can appeal (§6). A capacity waitlist decided by rule is only a draft: `ProposeCapacityWaitlist` then `ConfirmCapacityWaitlist`, one DR per applicant (`12` §4.5).

### 3.6 Offer, signature and placement

```mermaid
sequenceDiagram
  participant DL as "Delivery lead A-08"
  participant STF as STF
  participant LAB as LAB
  participant PAY as PAY
  participant PRF as PRF
  participant P as Practitioner
  participant STD as "STD kernel"
  participant OB as Outbox
  participant COM as COM
  participant WRK as WRK
  participant QUA as QUA
  participant REC as REC
  LAB->>OB: labs.engagement.opened
  OB-->>STF: ComputeMatches, NotifyWaitlist
  DL->>STF: GetStaffing then SendOffers
  STF->>LAB: GetEngagementTerms
  STF->>PAY: GetRateCard, CalculateWindDown example mode
  rect rgb(235, 240, 250)
    STF->>STF: validate terms, count places, pays_less label
    STF->>OB: staffing.offer.sent per offer
  end
  OB-->>PRF: EnsurePseudonym for the tenant
  OB-->>COM: S-26.1 offer, E-15 Action needed
  P->>STF: AcceptOffer offerId, revisionNo
  STF->>OB: staffing.offer.accepted
  P->>STF: SignEngagementDocuments, typed name equals legal name
  rect rgb(235, 240, 250)
    STF->>STF: StartPlacement copies locked terms, creates onboarding steps
    STF->>STD: RecordDecision PLACEMENT start with rate and terms hash
    STF->>OB: staffing.placement.started
  end
  OB-->>WRK: UpsertEligibilityFromPlacement
  OB-->>QUA: StartCalibrationRound when the engagement requires it
  OB-->>REC: CreateRecordEntry engagement in_progress
```

1. The offer is a frozen `OfferTerms` snapshot (`14` §4.7); the placement copies it, and no later command can lower `locked_rate_minor` (C3, trigger and domain guard, `14` §4.9).
2. A stale `revisionNo` returns `conflict` with the diff; a republished legal document returns `STAFFING.DOCUMENT_CHANGED` (`14` §4.7).

### 3.7 Onboarding to ready

```mermaid
sequenceDiagram
  participant P as Practitioner
  participant WRK as WRK
  participant QUA as QUA
  participant PAY as PAY
  participant STF as STF
  participant OB as Outbox
  participant COM as COM
  P->>WRK: StartTrainingModule, CompleteTrainingModule
  WRK->>OB: work.training.completed, work.work_session.closed
  OB-->>STF: CompleteOnboardingStep standards_training, unlocks calibration
  OB-->>PAY: AccrueWorkTime training_time
  QUA->>OB: quality.calibration_round.issued
  OB-->>WRK: IssueCalibrationBriefs
  Note over WRK: HO-02 15 subscribes to quality.calibration_round.started
  P->>WRK: calibration briefs, paid
  QUA->>OB: quality.calibration_round.completed outcome calibrated
  OB-->>STF: CompleteOnboardingStep calibration
  OB-->>PAY: verify calibration lines accepted
  P->>PAY: SubmitTaxForm, SetupPayoutMethod
  PAY->>OB: pay.payout_method.ready after the change hold
  OB-->>STF: CompleteOnboardingStep pay_setup, group before_first_payout
  rect rgb(235, 240, 250)
    STF->>STF: MarkPlacementReady when before_first_brief steps are done and start_on reached
    STF->>OB: staffing.placement.ready
  end
  OB-->>WRK: open the production queue
  Note over WRK: HO-01 15 does not consume staffing.placement.ready
  OB-->>COM: S-26.3 engagement starts
```

Pay setup is never a precondition for earning: lines accrue and wait, and a pay run excludes the item with `no_ready_method` (`17` §4.13 step 3). The order of training and calibration is a cross-module conflict today (§10 CF-07).

### 3.8 Brief, submission and sampling

```mermaid
sequenceDiagram
  participant P as Practitioner
  participant WRK as WRK
  participant STD as STD
  participant OTS as OTS
  participant LAB as LAB
  participant OB as Outbox
  participant QUA as QUA
  participant PAY as PAY
  P->>WRK: ReserveNextBrief engagementId, idempotencyKey
  rect rgb(235, 240, 250)
    WRK->>WRK: work_eligibility projection, placement active, project not paused
    WRK->>STD: GetActiveRestrictions
    WRK->>OTS: GetProtectedSettings for Protected items
    WRK->>LAB: GetPinnedStandard
    WRK->>WRK: insert work.briefs with pins and rate snapshot
    WRK->>OB: work.brief.reserved
  end
  P->>WRK: OpenBrief, SaveDraftAnswer per answer, Work log events
  P->>WRK: SubmitBrief answers hash, attestation
  rect rgb(235, 240, 250)
    WRK->>WRK: insert work.submissions, delete draft, close work session
    WRK->>OB: work.brief.submitted, work.work_session.closed
  end
  OB-->>PAY: AccrueWorkTime, line submitted or accepted per D-26 policy
  OB-->>QUA: onBriefSubmitted, GetSubmissionForReview
  rect rgb(235, 240, 250)
    QUA->>QUA: stratum, HMAC draw, insert submission_assessments
    QUA->>OB: quality.submission.sampled or quality.submission.accepted
  end
  OB-->>WRK: MarkBriefInReview or MarkBriefAccepted
  OB-->>PAY: MarkLinesAccepted, JE 2010 to 2020
  OB-->>LAB: RecordUsage, see CF-01
```

The Work log carries only the ten event types of `work.work_log_events`; time is server-bounded and never deducted (C9, `15` §4.5). W-06 shows logged time against the estimate and "All N min are paid" from `pay.GetPayOverview` (C1).

### 3.9 Referee review, rework and challenge

```mermaid
sequenceDiagram
  participant R as "Referee W-05"
  participant QUA as QUA
  participant WRK as WRK
  participant P as "Author W-01, E-27, E-28"
  participant R2 as "Second Referee"
  participant PLT as PLT
  participant STD as "STD kernel"
  participant OB as Outbox
  participant PAY as PAY
  participant REC as REC
  R->>QUA: StartReview, guards qualification, conflicts, load cap
  QUA->>OB: quality.review.started
  OB-->>WRK: open a review work session
  Note over WRK: HO-03 no 15 handler opens Referee sessions
  R->>QUA: RaiseReviewIssue with clause, RequestRework
  QUA->>OB: quality.review.rework_requested
  OB-->>WRK: MarkBriefRework
  Note over OB: HO-10 no Comms consumer for the rework Action needed
  P->>WRK: OpenBrief rework round, ResubmitBrief
  WRK->>OB: work.brief.resubmitted, work.work_session.closed
  OB-->>QUA: new assessment, pi equals 1
  R->>QUA: ApproveSubmission with band
  QUA->>OB: quality.review.approved, quality.submission.accepted
  OB-->>PAY: MarkLinesAccepted
  OB-->>REC: RefreshEntryFacts, EvaluateLevelCriteria debounced
  P->>QUA: SubmitChallenge within the window
  rect rgb(235, 240, 250)
    QUA->>PLT: StartClock SLA-CHALLENGE
    QUA->>QUA: conflict exclusions R-CH-1, AssignSecondReferee
    QUA->>OB: quality.challenge.submitted, quality.challenge.assigned
  end
  R2->>QUA: DecideChallenge every point addressed
  rect rgb(235, 240, 250)
    QUA->>STD: RecordDecision REVIEW outcome
    QUA->>PLT: StopClock
    QUA->>OB: quality.challenge.decided
  end
  OB-->>WRK: UpdateChallengeState, rework withdrawn if overturned
  OB-->>PAY: MarkLinesAccepted when the outcome accepts the submission
  OB-->>REC: supersede a final entry if facts change
  OB-->>STD: Standing history event
```

The rework cap ends ping-pong: at `rework_round = cap` a rework request becomes `EscalateReview` (`16` §4.2). An escalation can end in `not_accepted`; its event has no consumer in 15, 17 or 22 today (§11 HO-04). A challenge outcome is not appealable to 18 unless the review contributed to a restriction or an ending (D-50).

### 3.10 Pay line to payout (summary)

The money side of a brief is traced in full in §5. In one line: `work.work_session.closed` → `pay.AccrueWorkTime` (line `pay.pay_lines`, event `pay.pay_line_events`, journal `pay.journal_entries`) → `quality.submission.accepted` → `MarkLinesAccepted` → `CloseCycle` at cutoff → `PreparePayRun` → `ApprovePayRun` (statements published in the same transaction) → `SendPayRun` → `ApplyPayoutResult` → `pay.payout.succeeded` → S-27.2 "Paid".

### 3.11 Practice Record entry and level promotion

```mermaid
sequenceDiagram
  participant STF as STF
  participant OB as Outbox
  participant REC as REC
  participant Q as "Sync queries STF, LAB, WRK, QUA"
  participant QUA as QUA
  participant D as "Decider Panel Lead or QA lead"
  participant STD as "STD kernel"
  participant PLT as PLT
  STF->>OB: staffing.placement.ended
  OB-->>REC: onPlacementEnded
  REC->>Q: GetPlacementSummary, GetEngagementTerms, GetEngagementTimeStats, GetRecordReviewFacts
  rect rgb(235, 240, 250)
    REC->>REC: FinaliseRecordEntry, freeze facts, IssueVerifyCode when the description is resolved
    REC->>OB: record.entry.finalised
  end
  OB-->>STF: E-40 shows Your Record now includes
  Note over REC: nightly record.evaluate_level_criteria
  alt automatic step, Senior Practitioner
    REC->>STD: RecordDecision LEVEL promote_auto
    REC->>OB: record.level.changed
  else application step, Referee and above
    REC->>OB: record.promotion.submitted
    REC->>QUA: request a referee_calibration round
    Note over REC,QUA: HO-11 19 calls StartCalibrationRound directly
    QUA->>OB: quality.calibration_round.completed
    OB-->>REC: onCalibrationCompleted, AssignPromotionDecider, StartClock SLA-PROMOTION
    D->>REC: DecidePromotion with reasons per criterion
    rect rgb(235, 240, 250)
      REC->>STD: RecordDecision LEVEL promote or decline_promotion
      REC->>PLT: StopClock
      REC->>OB: record.promotion.decided, record.level.changed
    end
  end
  OB-->>QUA: propose Referee qualification, then QualifyReferee by a QA lead
  OB-->>STF: refreshFeatures level
  OB-->>STD: Standing history, declines reviewable as level_change
```

1. Pay follows the level from the next reservation: 17 reads `record.GetLevel` when it quotes a brief rate (`17` §4.1, integration note from 17); no existing line is repriced.
2. A level never goes down except through 18 (`ApplyLevelChangeFromAppeal`, C18); staff have no "remove from Record" action (`19` §4.10).
3. Referee calibration happens once: 16 should accept the round 19 requested within `quality.referee_calibration_valid_days` (integration note Q-7, §10 CF-06).

### 3.12 Hand-off checklist (journey 1)

| # | Producer event or call | Consumer and handler | Effect | Status |
|---|---|---|---|---|
| 1 | `iam.user.created` | 11 `CreatePractitioner` | Practitioner aggregate | OK |
| 2 | `profile.practitioner.created` | 12 `ConvertApplicationIntent`; 10 `onPractitionerCreated` | Application; actor kind | OK |
| 3 | `profile.*` verification events, `iam.contact_point.verified` | 12 `RefreshApplicationChecklist` | Step statuses | OK |
| 4 | `profile.work_authorisation.declared` | 17 `EnsurePayee`; 14 `refreshFeatures` | Payee country and rail | OK († in 03) |
| 5 | `vetting.qualification_attempt.started` | 15 `IssueQualificationBriefs` | Paid briefs | OK |
| 6 | `quality.review.approved` (purpose `qualification`) | 12 `RecordQualificationGrade` | Grade rows | OK |
| 7 | `vetting.qualification_result.issued` | 19 `onQualificationResult`; 14 `refreshFeatures`; 22 | Record entry; features; email | OK |
| 8 | `vetting.application.decided` | 14 `AdmitToPanel` / `WaitlistForPanel`; 18; 22 | Membership; history; decline notice | Admission message source broken (HO-05) |
| 9 | `staffing.panel_membership.admitted` | 19 `AssignInitialLevel`; 12 `RecordMembershipOutcome`; 22 | Level; E-05 state; admission message | 22 missing (HO-05) |
| 10 | `staffing.offer.sent` | 11 `EnsurePseudonym`; 22 S-26.1 | Pseudonym; offer notice | OK |
| 11 | `staffing.placement.started` | 15 eligibility; 16 calibration; 19 entry | Training and calibration access | OK |
| 12 | `quality.calibration_round.issued` | 15 `IssueCalibrationBriefs` | Calibration briefs | Broken name (HO-02) |
| 13 | `work.training.completed`, `quality.calibration_round.completed`, `pay.payout_method.ready` | 14 `CompleteOnboardingStep` | Onboarding steps | OK |
| 14 | `staffing.placement.ready` | 15 production queue | Production briefs only after onboarding | Broken (HO-01) |
| 15 | `work.brief.submitted` | 16 sampling; 17 `AccrueUnitPay`; 13 usage | Assessment; unit line; usage | 13 usage source disputed (CF-01) |
| 16 | `work.work_session.closed` | 17 `AccrueWorkTime`; 25 exposure; 16 time anomaly | Time line | OK |
| 17 | `quality.review.started` | 15 opens a `review` session | Referee time paid (C1) | Broken (HO-03) |
| 18 | `quality.review.rework_requested` | 15 `MarkBriefRework`; 22 Action needed | Rework reopened and notified | 22 missing (HO-10) |
| 19 | `quality.submission.accepted` | 15 `MarkBriefAccepted`; 17 `MarkLinesAccepted` | Acceptance | OK |
| 20 | `quality.submission.not_accepted` | 15, 17, 22 | Brief terminal, pay per D-26, notice | Broken (HO-04) |
| 21 | `quality.challenge.decided` | 15, 17, 12, 19, 18, 22 | Effects by subject | OK |
| 22 | `staffing.placement.ended` | 19 `FinaliseRecordEntry`; 15 `EndPlacementWork`; 18; 10 | Final entry; briefs returned; history; closure re-check | OK |
| 23 | `record.promotion.submitted` | 16 `StartCalibrationRound` (`referee_calibration`) | Promotion calibration | Broken (HO-11) |
| 24 | `record.level.changed` | 16, 14, 17 (via `GetLevel`), 18, 22 | Referee proposal; features; rate; history; notice | 22 missing (HO-10) |

---

## 4. Journey 2: lab lifecycle

From a contact form to a signed-off, deleted, diligence-ready project. Commitments exercised: C3 (Rule Lock on Standards), C13 (sector label), C16 (provenance, recipe protection, deletion certificates), C20 (labs never see individuals), C6 (project Ledger), C2 (wind-down when the lab ends early).

### 4.1 Project phase and the module that moves it

```mermaid
stateDiagram-v2
  [*] --> scoping : ConvertLead or CreateProjectScope
  scoping --> contracting : SendSow first version
  contracting --> panel_forming : SignSow fully executed / labs.sow.signed
  panel_forming --> pilot : AdvanceProjectPhase [Standard live, workflow active, spec confirmed]
  panel_forming --> production : AdvanceProjectPhase [SOW waives pilot]
  pilot --> production : quality.pilot.decided go
  pilot --> pilot : quality.pilot.decided revise
  pilot --> winding_down : quality.pilot.decided stop
  production --> winding_down : AdvanceProjectPhase with DR
  panel_forming --> winding_down : AdvanceProjectPhase with DR
  winding_down --> complete : AdvanceProjectPhase [no live placements, batches settled, final invoice]
  scoping --> archived : ArchiveProject
  contracting --> archived : ArchiveProject [no signed SOW]
  complete --> [*]
```

| Phase change | Driven by | Consumers of `labs.project.phase_changed` and their effect |
|---|---|---|
| `contracting` → `panel_forming` | 13 `SignSow` | 14 forecast from `labs.sow.signed` (`ComputeDemandForecasts`); 21 `planScheduleFromSow` |
| → `pilot` | 13 `AdvanceProjectPhase` after 14 `staffing.panel_spec.confirmed` | 16 pilot rounds enabled (`onPhaseChanged`) |
| `pilot` → `production` / `winding_down` | 16 `DecidePilot` (lab, DR `PILOT/*`) → 13 `onPilotDecided` | 21 schedule `in_production`; 14 A-10 prompt on stop |
| → `winding_down` | 13 `AdvanceProjectPhase` (DR `ENG-END/*`) | 14 A-10 wind-down plan (§7); 21 final and correction batches; engagements closed |
| → `complete` | 13 `AdvanceProjectPhase` | 21 confirms `retention_until`; 26 retention later deletes tenant content |

A client pause is a flag, not a phase: `PauseProject` emits `labs.project.paused` (15 `FreezeProjectWork`, 14 decide-by banner, 17 standby per D-35) and `ResumeProject` reverses it; a pause beyond `C2.max_client_pause_business_days` prompts a wind-down, never an automatic ending (`14` §4.11).

### 4.2 Inquiry to tenant

```mermaid
sequenceDiagram
  participant V as "Lab visitor M-43"
  participant LAB as LAB
  participant PLT as PLT
  participant OB as Outbox
  participant COM as COM
  participant CAL as "Cal.com"
  participant DL as "Delivery lead A-06"
  participant IAM as IAM
  participant SUP as SUP
  V->>LAB: SubmitLead with Turnstile token
  rect rgb(235, 240, 250)
    LAB->>LAB: dedupe on work email, insert labs.leads
    LAB->>PLT: StartClock SLA-LEAD-REPLY
    LAB->>OB: labs.lead.submitted
  end
  OB-->>COM: confirmation with reply-by date, internal alert
  V->>CAL: book scoping call
  CAL->>PLT: webhook to webhook_inbox
  PLT->>LAB: AttachLeadBooking
  DL->>LAB: RecordLeadContact, ConvertLead
  rect rgb(235, 240, 250)
    LAB->>LAB: insert labs.lab_orgs, labs.projects scoping, prefilled scope
    LAB->>OB: labs.lab_org.created, labs.project.created
  end
  OB-->>IAM: onLabOrgCreated, GetFirstAdminContact, InviteLabMember
  IAM->>OB: iam.lab_member.invited
  OB-->>COM: invitation email
  OB-->>SUP: SetAccountTeam, empty team alert until a delivery lead is set
  V->>IAM: AcceptLabInvitation
  IAM->>OB: iam.lab_member.joined
```

### 4.3 Scoping, SOW and signature

```mermaid
sequenceDiagram
  participant PM as "Lab PM L-02"
  participant LAB as LAB
  participant PRF as PRF
  participant STF as STF
  participant LED as LED
  participant PAY as PAY
  participant DL as "Delivery lead"
  participant SG as "Lab signer L-03"
  participant IAM as IAM
  participant OB as Outbox
  participant DLV as DLV
  PM->>LAB: CreateProjectScope, SaveScopeStep with lock_version
  PM->>LAB: GetScopeImpact
  LAB->>PRF: CountVerifiedPool
  LAB->>STF: GetPanelCapacity
  LAB->>LED: GetLedgerFigure typical minutes, expert ceiling
  PM->>LAB: SubmitScopeForReview
  LAB->>OB: labs.project_scope.submitted, SLA-SOW-DRAFT started
  DL->>LAB: DraftSowVersion
  LAB->>PAY: CalculateWindDown projection mode for the early-ending clause
  DL->>LAB: SendSow
  rect rgb(235, 240, 250)
    LAB->>LAB: lint, required clauses, content_sha256, phase contracting
    LAB->>OB: labs.sow.sent, labs.project.phase_changed
  end
  SG->>LAB: SignSow with displayed hash
  LAB->>IAM: fresh re-auth and MFA for the Signer role
  DL->>LAB: SignSow as company_signatory
  rect rgb(235, 240, 250)
    LAB->>LAB: version signed, phase panel_forming, lab org active
    LAB->>OB: labs.sow.signed, labs.project.phase_changed
  end
  OB-->>STF: ComputeDemandForecasts
  OB-->>DLV: planScheduleFromSow, acceptance and retention settings
```

The SOW cannot be sent without a computed wind-down estimate (fail closed, `13` §4.3 step 1): the lab sees the cost of ending early before signing, which is what makes C2 affordable later.

### 4.4 Standards, workflow and Rule Lock

```mermaid
sequenceDiagram
  participant LR as "Lab researcher L-05"
  participant QA as "QA lead A-09"
  participant DL as "Delivery lead"
  participant LAB as LAB
  participant STF as STF
  participant WRK as WRK
  participant QUA as QUA
  participant OB as Outbox
  participant COM as COM
  LR->>LAB: DraftStandardVersion, SubmitStandardVersionForApproval
  LR->>LAB: ApproveStandardVersion lab side
  QA->>LAB: ApproveStandardVersion platform side
  LAB->>OB: labs.standard_version.approved
  DL->>LAB: PublishStandardRelease, QA lead second approver
  LAB->>STF: GetStaffing placements on affected engagements
  LAB->>WRK: GetEngagementQueue in-flight briefs
  rect rgb(235, 240, 250)
    LAB->>LAB: version scheduled, release published, grace at least the minimum
    LAB->>OB: labs.standard_release.published
  end
  OB-->>COM: S-26.4 standards change notice, rights-locked C3
  OB-->>QUA: calibration offer, gold set impact
  Note over LAB: job MakeReleaseEffective at effective_at
  LAB->>OB: labs.standard_release.effective
  OB-->>WRK: ActivateScheduledConfigs, new briefs pin the new version, in-flight grandfathered
  OB-->>QUA: post_release strata, new gold set version required
  DL->>LAB: SaveWorkflowVersion
  LAB->>OB: labs.workflow_version.saved
  OB-->>QUA: ActivateReviewPolicy sample rate, rework cap, blind-first
```

### 4.5 Staffing: panel spec, engagement, offers and pilot

```mermaid
sequenceDiagram
  participant PM as "Lab PM L-07, L-10"
  participant DL as "Delivery lead A-07"
  participant STF as STF
  participant LAB as LAB
  participant PAY as PAY
  participant VET as VET
  participant QUA as QUA
  participant OB as Outbox
  participant CNT as CNT
  PM->>STF: DraftPanelSpec, ConfirmPanelSpec
  STF->>OB: staffing.panel_spec.confirmed
  OB-->>LAB: onPanelSpecConfirmed, panel_spec_confirmed_at
  DL->>LAB: DefineEngagement
  LAB->>PAY: rate card for brief type, field, level
  LAB->>VET: CheckEligibility per country
  DL->>LAB: OpenEngagement
  rect rgb(235, 240, 250)
    LAB->>LAB: engagement open, listing live
    LAB->>OB: labs.engagement.opened
  end
  OB-->>STF: ComputeMatches, NotifyWaitlist
  OB-->>CNT: revalidate M-03 and M-04
  OB-->>VET: applications may target the engagement
  Note over STF: offers and placements as in section 3.6
  DL->>QUA: StartPilotRound
  QUA-->>PM: GetPilot exit criteria results on L-10
  PM->>QUA: DecidePilot go, revise or stop
  rect rgb(235, 240, 250)
    QUA->>QUA: DR PILOT decision
    QUA->>OB: quality.pilot.decided
  end
  OB-->>LAB: AdvanceProjectPhase production or winding_down
  OB-->>STF: stop prompts A-10 wind-down
```

Labs never pick individuals (C20): the panel spec funnel shows suppressed counts from 11 (`CountVerifiedPool`, `suppressSmallN(n, 5)`), and offers are sent by our delivery lead (`14` §4.4).

### 4.6 Production and the quality dashboard

```mermaid
sequenceDiagram
  participant LE as "Lab engineer or PM"
  participant WRK as WRK
  participant QUA as QUA
  participant LAB as LAB
  participant LED as LED
  participant OB as Outbox
  participant COM as COM
  LE->>WRK: ImportItems by upload, lab API or bucket
  WRK->>OB: work.item_import.completed
  OB-->>LAB: L-04 progress
  Note over WRK,QUA: briefs, submissions and reviews as in sections 3.8 and 3.9
  WRK->>OB: work.item.authored
  OB-->>QUA: FinaliseItemVerdict
  QUA->>OB: quality.item.finalised
  OB-->>LAB: RecordUsage per item SOWs
  Note over QUA: job ComputeAgreement, method AGR-1
  QUA->>OB: quality.agreement.computed
  OB-->>LAB: L-04 cache
  LE->>QUA: GetQualityDashboard L-11, GetSample L-13
  LE->>LED: GetProjectLedger L-18
  QUA->>OB: quality.quality_alert.raised
  OB-->>COM: S-30.2 lab alert and webhook
  Note over COM: HO-09 Comms subscribes to quality.alert.raised
  LE->>QUA: RaiseLabIssue L-14
  QUA->>OB: quality.lab_issue.raised
  QUA->>OB: quality.lab_issue.resolved
  OB-->>LAB: clarification draft when the Standard was unclear
```

Every L-11 figure is inspectable down to L-13 items, pseudonymous, suppressed below n (`16` §4.8.10); lab issues go to Referees, never to a named practitioner (AP12).

### 4.7 Delivery batch and acceptance

```mermaid
sequenceDiagram
  participant DL as "Delivery lead or scheduler"
  participant DLV as DLV
  participant QUA as QUA
  participant WRK as WRK
  participant PRF as PRF
  participant OB as Outbox
  participant COM as COM
  participant LU as "Lab user L-15, L-16"
  participant LAB as LAB
  DL->>DLV: PrepareBatch project, schedule entry
  DLV->>QUA: ListDeliverableVerdicts project, cutoff
  DLV->>WRK: GetItemContent
  DLV->>PRF: per-tenant pseudonyms
  DLV->>OB: delivery.batch.prepared
  OB-->>QUA: ComputeAgreement scope batch
  QUA->>OB: quality.agreement.computed
  OB-->>DLV: resume the preparation Workflow, criterion results, datasheet draft
  DLV->>OB: delivery.batch.ready
  DL->>DLV: DeliverBatch
  rect rgb(235, 240, 250)
    DLV->>DLV: status delivered, datasheet final, acceptance_due_at
    DLV->>OB: delivery.batch.delivered
  end
  OB-->>COM: S-30.1 email, delivery.ready webhook with a short-lived signed URL
  alt lab accepts or auto-acceptance per SOW
    LU->>DLV: AcceptBatch
    DLV->>OB: delivery.batch.accepted
    OB-->>LAB: RecordUsage per batch or accepted items
  else lab requests rework
    LU->>DLV: RequestBatchRework failing criteria
    DLV->>OB: delivery.batch.rework_requested
    OB-->>QUA: lab issue and paid Referee rework
    Note over QUA: HO-06 16 does not consume this event
  end
```

Rework never reverses practitioner pay: 17 consumes no delivery event (X3, `21` §4.7 rule 2).

### 4.8 Invoice and collection

```mermaid
sequenceDiagram
  participant SRC as "Usage events 15, 16, 21, 14"
  participant LAB as LAB
  participant FP as "Finance preparer"
  participant OB as Outbox
  participant JOB as "Jobs"
  participant STR as "Stripe Invoicing"
  participant PLT as PLT
  participant LF as "Lab finance L-22"
  participant COM as COM
  SRC-->>LAB: RecordUsage idempotent on source, see CF-01
  JOB->>LAB: PrepareInvoiceDraft on the billing cadence
  FP->>LAB: IssueInvoice
  rect rgb(235, 240, 250)
    LAB->>LAB: gapless INV number, usage_allocations, due_on
    LAB->>OB: labs.invoice.issued
  end
  OB-->>JOB: sync to Stripe, render PDF
  JOB->>STR: create and finalise invoice
  OB-->>COM: S-30.8 invoice ready to the Finance role
  LF->>STR: pays by ACH or card
  STR->>PLT: invoice.paid webhook
  PLT->>LAB: RecordLabPayment
  LAB->>OB: labs.invoice.paid
  Note over LAB: daily job labs.invoice.overdue, practitioner pay unaffected
```

### 4.9 Diligence and assurance

Diligence runs alongside every phase, most heavily before the SOW and at renewal.

| Need | Page | Owner command or query | Evidence produced |
|---|---|---|---|
| Security pack, policies, questionnaires, NDA | L-26, M-32 | 23 `RequestDocument` → `content.document_request.submitted` → staff `AssignDocumentRequest`, Documenso NDA, `FulfilDocumentRequest` → `content.document_request.fulfilled` | Signed URLs per item, `RecordAudit` mirrored to L-19 |
| Ownership changes | L-26 | 23 `content.diligence_document.published` (`category = ownership`) | 22 notifies every lab admin |
| Tenant security status | L-20 | 26 `GetTenantSecurity` (tiers from 13, deletion certificates from 21 and 26, attestations from 23, signing keys) | Deletion certificates, incident state |
| Access log | L-19 | 26 `GetAuditLog` (client slice) | Every staff access, reveal and export on tenant data |
| Project figures | L-18 | 20 `GetProjectLedger`, `ExportProjectLedger` (Ed25519-signed PDF and CSV) | Signed export with definitions and reconciliation line |
| Provenance of delivered data | L-16 | 21 `GetDatasheet`, signed `MANIFEST.json` | Who, how, quality, authenticity, labour terms |

`content.document_request.submitted` lists 24 as a consumer (account team context on L-25); 24 does not consume it (§11 HO-15, low).

### 4.10 Close-out, retention and the deletion certificate

```mermaid
sequenceDiagram
  participant DL as "Delivery lead"
  participant LAB as LAB
  participant STF as STF
  participant DLV as DLV
  participant PLT as PLT
  participant WRK as WRK
  participant OB as Outbox
  DL->>LAB: AdvanceProjectPhase winding_down with DR
  LAB->>OB: labs.project.phase_changed, labs.engagement.closed
  OB-->>STF: A-10 wind-down plan, endings as in section 7
  OB-->>DLV: final and correction batches
  DL->>LAB: AdvanceProjectPhase complete
  LAB->>STF: no placement other than ended
  LAB->>DLV: no unsettled batch
  LAB->>OB: labs.project.phase_changed to complete
  Note over PLT: RetentionWorkflow after content_retention_days
  PLT->>PLT: ExecuteRetention category tenant content, deletion receipt
  PLT->>OB: platform.retention.executed
  OB-->>WRK: MarkContentDeleted items content_deleted
  DLV->>PLT: ExecuteRetention tenant_delivery_content
  DLV->>OB: delivery.batch.content_deleted
  OB-->>PLT: RefreshTenantSecurityProfile, certificate on L-20
```

### 4.11 Hand-off checklist (journey 2)

| # | Producer event | Consumer and handler | Effect | Status |
|---|---|---|---|---|
| 1 | `labs.lab_org.created` | 10 `onLabOrgCreated`; 24 `support.on_lab_org_created` | First admin invite; account team | OK |
| 2 | `labs.sow.signed` | 14 `onSowSigned`; 21 `planScheduleFromSow` | Forecast; delivery schedule | OK |
| 3 | `staffing.panel_spec.confirmed` | 13 `onPanelSpecConfirmed` | Pilot guard | OK |
| 4 | `labs.standard_release.published` / `.effective` | 22 S-26.4; 15 `ActivateScheduledConfigs`; 16 `onReleaseEffective` | Notice; pins; strata | OK |
| 5 | `labs.workflow_version.saved` | 16 `onWorkflowSaved` | Review policy | OK |
| 6 | `labs.engagement.opened` | 14 `onEngagementOpened`; 23; 19 `CreateSectorDefault` | Matches; listing pages; default description | OK |
| 7 | `quality.pilot.decided` | 13 `onPilotDecided`; 14 `onPilotDecided` | Phase; A-10 prompt | OK |
| 8 | `labs.project.phase_changed` | 14 `onPhaseChanged`; 21 `onPhaseChanged`; 16 `onPhaseChanged` | Wind-down prompt; schedule; pilot | OK |
| 9 | `quality.item.finalised` | 21 `onItemFinalised`; 13 usage; 15 `MarkItemFinalised` | Batch eligibility; billing | OK |
| 10 | `delivery.batch.prepared` | 16 `onBatchPrepared` | Batch agreement | OK |
| 11 | `quality.agreement.computed` | 21 `onAgreementComputed` | Datasheet resumes | OK |
| 12 | `quality.quality_alert.raised` | 22 S-30.2 and webhook | Lab alert | Broken name (HO-09) |
| 13 | `delivery.batch.accepted` | 13 `onBatchAccepted` | Usage | OK |
| 14 | `delivery.batch.rework_requested` | 16 lab issue and Referee rework; 13 zero-cost record | Rework | Broken (HO-06) |
| 15 | `delivery.batch.superseded` | 13 invoice adjustment | Credit or re-bill | Broken (HO-06) |
| 16 | Stripe `invoice.paid` | 13 `RecordLabPayment` | `labs.invoice.paid` | OK |
| 17 | `record.description.proposed` | 22 to lab approvers (C11) | Lab can approve the Record description | Broken (HO-10) |
| 18 | `platform.retention.executed`, `delivery.batch.content_deleted` | 15 `MarkContentDeleted`; 26 `RefreshTenantSecurityProfile` | Items deleted; certificate | OK |

---

## 5. Journey 3: money flow

Two loops that never gate each other. **Receivables** (13) bill the lab from usage and collect through Stripe Invoicing. **Payables** (17) turn work into pay lines, runs, payouts and statements, booked in a double-entry journal (`17` §2.2.7). The loops meet only where the business funds the payout provider balance (`3010 pay_funding` → `1010 bank_operating` → `1040 funding_in_transit` → `1020 provider_balance`) and in the Open Ledger's pay-share and on-time figures. Practitioner pay never waits for a lab payment (C5, `17` §4.16 rule 3, `13` §4.13 step 6).

### 5.1 Both loops

```mermaid
flowchart LR
  subgraph recv["Receivables, module 13"]
    U["usage_records<br/>RecordUsage from 15, 16, 21, 14 or 17 events"] --> INV["IssueInvoice<br/>labs.invoice.issued"]
    INV --> STRI["Stripe Invoicing<br/>ACH or card"]
    STRI --> PAID["RecordLabPayment<br/>labs.invoice.paid"]
  end
  subgraph fund["Funding, finance"]
    BANK["1010 bank_operating"] --> RF["RecordFunding<br/>JE 1040 from 1010"]
    RF --> PB["1020 provider_balance<br/>top-up landed per provider report"]
  end
  subgraph payb["Payables, module 17"]
    ACC["AccrueWorkTime, AccrueUnitPay, AccrueWindDown<br/>pay_lines, JE E to 2010 or 2020"] --> ACP["MarkLinesAccepted<br/>JE 2010 to 2020"]
    ACP --> CC["CloseCycle, PreparePayRun<br/>checks, exceptions, inputs_sha256"]
    CC --> AP["ApprovePayRun two-person<br/>JE 2020 to 2040, statements published"]
    AP --> SND["SendPayRun, ExecutePayoutAttempt<br/>JE 1030 from 1020"]
    SND --> PD["ApplyPayoutResult paid<br/>JE 2040 to 1030"]
    PD --> REC2["ReconcileProviderAccount, ReconcilePayRun<br/>pay.pay_run.settled"]
  end
  subgraph led["Open Ledger, module 20"]
    LG["ComputeMetrics over pay.rv_pay_lines, rv_pay_runs, rv_pay_cycles, labs.rv_invoices<br/>LG-ONTIME, LG-LATE-COMP, LG-PAY-SHARE, LG-PAY-MED"]
  end
  PAID -.->|"cash arrives in"| BANK
  PB -.->|"funds"| SND
  REC2 --> LG
  PAID --> LG
  INV -. "never gates" .-> AP
```

### 5.2 Lab invoice to receipt to funding

```mermaid
sequenceDiagram
  participant LAB as LAB
  participant FP as "Finance preparer"
  participant STR as "Stripe Invoicing"
  participant PLT as PLT
  participant OB as Outbox
  participant PAY as PAY
  participant PRV as "Stripe or Wise payout balance"
  participant LED as LED
  FP->>LAB: IssueInvoice from usage_allocations
  LAB->>OB: labs.invoice.issued
  OB-->>STR: invoice sync job, PDF render
  STR->>PLT: invoice.paid webhook
  PLT->>LAB: RecordLabPayment idempotent on provider_payment_ref
  LAB->>OB: labs.invoice.paid
  Note over FP: cash in 1010 bank_operating, manual bank reconciliation in v1
  FP->>PAY: RecordFunding provider account, amount, bank ref
  PAY->>PAY: JE funding 1040 from 1010
  FP->>PRV: bank transfer to the provider balance
  Note over PAY: pay.ingest_provider_reports sees the top-up
  PAY->>PAY: JE funding 1020 from 1040
  LED->>LAB: reads labs.rv_invoices for the internal pay share figure
```

Funding is the only hand-off between the loops and it is a human action recorded as journal entries in 17; a shortfall shows up as the blocking `funding_shortfall` check on the next run (`17` §4.3 step 3), never as unpaid lines.

### 5.3 Accrual and acceptance

```mermaid
sequenceDiagram
  participant WRK as WRK
  participant QUA as QUA
  participant STF as STF
  participant OB as Outbox
  participant PAY as PAY
  participant LAB as LAB
  participant WRK2 as "WRK consumer"
  WRK->>OB: work.work_session.closed credited_seconds, estimate, rate_quote_id
  OB-->>PAY: AccrueWorkTime
  PAY->>STF: GetPlacementTerms at work time
  rect rgb(235, 240, 250)
    PAY->>PAY: price, cap, overrun top-up, protected premium
    PAY->>PAY: insert pay_lines and pay_line_events
    PAY->>PAY: post_journal_entry accrual
    PAY->>OB: pay.pay_line.accrued
  end
  OB-->>WRK2: RecordCycleCutoff on the session
  QUA->>OB: quality.submission.accepted
  OB-->>PAY: MarkLinesAccepted
  rect rgb(235, 240, 250)
    PAY->>PAY: event accepted, JE acceptance 2010 to 2020
    PAY->>OB: pay.pay_line.accepted with billable_class
  end
  OB-->>LAB: billing usage, see CF-01
```

Other accrual sources follow the same path: `work.brief.submitted` (`AccrueUnitPay`), `staffing.placement.ending_notice_issued` (`AccrueWindDown`, §7), `staffing.referral.qualified` (v1), dispute and appeal remedies (`CreateAdjustment` credit), late pay (`IssueLateCompensation`). A time correction never edits a line: `work.time_correction.decided` → `SupersedePayLine` (reversal plus a new revision) or, after payment, a credit `CreateAdjustment` (`17` §4.11). There is no path that deducts pay without a fraud-finding DR (C5, `PAY.NEGATIVE_ADJUSTMENT_REQUIRES_FRAUD_FINDING`).

### 5.4 Pay line state and the journal

```mermaid
stateDiagram-v2
  [*] --> submitted : accrual under on_acceptance policy / JE E to 2010
  [*] --> accepted : accrual otherwise / JE E to 2020
  submitted --> accepted : MarkLinesAccepted / JE 2010 to 2020
  submitted --> held : ApproveHold / JE 2010 to 2030
  accepted --> held : ApproveHold / JE 2020 to 2030
  held --> released : ReleaseHold / JE 2030 to 2020
  released --> included : ApprovePayRun
  accepted --> included : ApprovePayRun / JE 2020 to 2040
  carried_forward --> included : ApprovePayRun
  included --> paid : ApplyPayoutResult paid / JE 2040 to 1030
  included --> carried_forward : payout failed / JE 2040 to 2020
  paid --> carried_forward : payout returned / JE 1020 to 2020
  held --> forfeited : ForfeitHeldLines with fraud finding / JE 2030 to 5900
  accepted --> superseded : SupersedePayLine / reversal JE
  submitted --> superseded : SupersedePayLine / reversal JE
  paid --> [*]
  forfeited --> [*]
  superseded --> [*]
```

The states are the values of `pay.pay_line_events.status` and the projection `pay.pay_line_states`; `superseded` is the addition 17 asks `03` to make (integration note from 17).

### 5.5 Pay run: cycle close to statements

```mermaid
sequenceDiagram
  participant CR as "Cron 26"
  participant PAY as PAY
  participant WF as "PayRunWorkflow"
  participant PRV as "Provider adapters"
  participant WRK as WRK
  participant FP as "Finance preparer"
  participant FA as "Finance approver"
  participant STD as "STD kernel"
  participant PLT as PLT
  participant OB as Outbox
  participant COM as COM
  CR->>PAY: CloseCycle at cutoff_at
  PAY->>OB: pay.cycle.closed
  OB-->>WF: start PayRunWorkflow for the cycle
  OB-->>COM: schedule S-27.4 when no ready payout method
  WF->>PRV: getBalances per provider account
  WF->>PAY: PreparePayRun with balances and FX
  PAY->>WRK: ListClosedSessions for work_log_vs_lines
  rect rgb(235, 240, 250)
    PAY->>PAY: payable lines, items, checks, exceptions, inputs_sha256
    PAY->>PLT: StartClock SLA-PAY-RUN
    PAY->>OB: pay.pay_run.prepared
  end
  FP->>PAY: ResolveRunException, MarkPayRunReady
  FA->>PAY: ApprovePayRun with inputsSha256
  rect rgb(235, 240, 250)
    PAY->>PAY: approver differs from ready_by, hash unchanged, checks pass
    PAY->>PAY: items included, JE inclusion, statements and statement_lines
    PAY->>STD: RecordDecision PAY-RUN approve, second approver
    PAY->>OB: pay.pay_run.approved, pay.statement.published per practitioner
  end
  OB-->>COM: S-27.1 statement ready
  OB-->>PLT: RevalidateStatusPanel pay runs JSON
  OB-->>PAY: RenderStatementDocuments PDF and CSV
```

Statements are written in the approval transaction, so a practitioner can always see the statement before or with the money (C5, `17` §4.4). A `ready` run whose inputs change drops back to `draft`; approval binds to exactly what was reviewed.

### 5.6 Payout, reconciliation and settlement

```mermaid
sequenceDiagram
  participant WF as "PayRunWorkflow"
  participant PAY as PAY
  participant AD as "PayoutRail adapter"
  participant PRV as "Stripe Connect, Global Payouts or Wise"
  participant PLT as PLT
  participant OB as Outbox
  participant COM as COM
  participant CR as "Cron 26"
  WF->>PAY: SendPayRun at send_not_before_at
  PAY->>PAY: run sending, one payout_attempts row per item, status created
  loop each item
    WF->>PAY: ExecutePayoutAttempt, created to submitting, commit
    PAY->>AD: send with idempotency key derived from the attempt id
    AD->>PRV: create transfer or outbound payment
    PRV-->>AD: provider ref, status
    AD->>PAY: ApplyPayoutResult in_transit, JE 1030 from 1020
  end
  PRV->>PLT: webhook paid
  PLT->>PAY: ApplyPayoutResult paid, deduped by provider event id
  PAY->>OB: pay.payout.succeeded
  OB-->>COM: S-27.2 Paid
  PAY->>OB: pay.pay_run.sent when every item is sent or failed
  OB-->>PLT: ResolvePayRunIncident if one is open
  CR->>PAY: pay.ingest_provider_reports, IngestProviderReport
  PAY->>PAY: ReconcileProviderAccount, fee JEs, exceptions by dedupe_key
  PAY->>PAY: ReconcileInternal ledger_integrity, subledger_vs_lines, statement_rederivation
  PAY->>OB: pay.reconciliation.exception_raised for blocking ones
  PAY->>PAY: ReconcilePayRun when all attempts are final and matched
  PAY->>OB: pay.pay_run.settled
```

### 5.7 From settled money to the Open Ledger

```mermaid
sequenceDiagram
  participant SCH as "Scheduler"
  participant LED as LED
  participant V as "Reporting views pay.rv_pay_runs, rv_pay_lines, rv_pay_cycles, platform.rv_sla_clock_history"
  participant DO as "Data owner, Legal, Finance"
  participant STD as "STD kernel"
  participant OB as Outbox
  participant CNT as CNT
  participant COM as COM
  SCH->>LED: ComputeMetrics live, read-only as app_system
  LED->>V: fn per metric version with as_of
  LED->>LED: data-quality checks period_closed, reconciles_with_owner_total, fx_locked
  LED->>LED: disclosure control, write metric_values
  LED->>OB: ledger.metric_computation.completed
  SCH->>LED: StartFreezeComputation on settle_on
  DO->>LED: SignOffFreeze data, legal, finance
  DO->>LED: FreezeQuarter
  rect rgb(235, 240, 250)
    LED->>STD: RecordDecision LEDGER freeze with snapshot hashes
    LED->>OB: ledger.quarter.frozen
  end
  OB-->>LED: render publication artefacts, CSV, snapshot, signature
  DO->>LED: PublishQuarter, second approval
  LED->>OB: ledger.quarter.published
  OB-->>CNT: revalidate M-20, M-21 and every page embedding a figure
  OB-->>COM: subscriber and lab quarterly emails
```

The freeze cannot proceed while any pay cycle in the quarter is still open (`period_closed`) or while the view total differs from 17's control total (`reconciles_with_owner_total`, tolerance 0), so a published on-time or pay-share figure is always reconcilable to the journal (C6, `20` §4.2).

### 5.8 Money invariants across modules

| ID | Invariant | Where enforced |
|---|---|---|
| M1 | No pay line is created, changed or removed except by an append to `pay.pay_lines` / `pay.pay_line_events` with a balanced journal entry in the same transaction | 17 `post_journal_entry`, triggers, grants |
| M2 | Invoice state never reaches a pay decision | 17 consumes no `labs.invoice.*` event; 13 consumes no pay state except usage (CF-01) |
| M3 | Statement published no later than the money | `ApprovePayRun` writes statements in its transaction |
| M4 | One live payout attempt per item; every provider call keyed by the attempt | partial unique index on `pay.payout_attempts`; idempotency keys |
| M5 | Every late item earns a credit unless a DR classifies it non-compensable | `DetectLatePay`, `IssueLateCompensation`, `ClassifyLateIncident` |
| M6 | Ledger money figures equal the journal at freeze | 20 `reconciles_with_owner_total` check |
| M7 | Forfeiture only with a fraud-finding DR from 25 and after the appeal is decided | 17 `ForfeitHeldLines` guard plus §10 CF-05 |

---

## 6. Journey 4: Good Standing

From a signal to a remedy, with pay protected throughout. Commitments: C4 (notice, reasons, evidence, human review by someone uninvolved within the SLA), C5 (pay is never withheld beyond the specific lines held, and never forfeited without a fraud finding), C16 (evidence before restriction, detector output alone is not evidence), C10 (challenges never count against you).

### 6.1 Routes into Standing

```mermaid
flowchart TB
  S1["Detection rules and reports<br/>25 RecordSignal"] --> CASE["25 OpenCase<br/>ts_cases investigating"]
  S2["16 RecordInvestigationFinding<br/>restriction_proposed"] -->|"quality.investigation.finding_recorded"| CASE
  S3["11 forgery referral<br/>profile.credential.forgery_suspected"] --> S1
  CASE --> AR["18 OpenAccountReview<br/>kernel, from 25 ApproveRestriction or RequestPractitionerAccount"]
  Q["14 IssueEndingNotices<br/>ENG-END quality"] --> AR
  APPD["12 DecideApplication decline"] --> APL["18 SubmitAppeal<br/>subject application_decision"]
  LVL["19 DecidePromotion decline or level change"] --> APL
  PQ["17 pay query after level 2"] --> APL
  END["14 ending notice"] --> APL
  AR --> APL2["18 SubmitAppeal or default review<br/>subject account_review"]
  APL --> DEC["18 PublishAppealDecision<br/>remedies"]
  APL2 --> DEC
```

### 6.2 Signal to case to account review and restriction

```mermaid
sequenceDiagram
  participant SRC as "Rule, report or 16 finding"
  participant OTS as OTS
  participant INV as "T and S investigator A-22"
  participant FP as "Finance A-19"
  participant PAY as PAY
  participant COM as "COM PreviewTemplate"
  participant LEAD as "T and S lead"
  participant STD as "STD kernel"
  participant OB as Outbox
  SRC->>OTS: RecordSignal
  OTS->>OB: ops.signal.recorded
  INV->>OTS: OpenCase, conflict exclusions computed
  INV->>OTS: RequestPractitionerAccount
  rect rgb(235, 240, 250)
    OTS->>STD: OpenAccountReview kind information_request, no restriction
    OTS->>OB: standing.account_review.opened
  end
  opt pay at risk
    FP->>PAY: CreateHold basis ts_case, specific lines
    FP->>PAY: ApproveHold second approver
    PAY->>OB: pay.hold.created
  end
  INV->>OTS: AddFinding, LinkCaseEvidence, AttachEvidence per artefact
  INV->>COM: preview E-41 and S-28 with draft facts
  INV->>OTS: ProposeRestriction, guards G1 to G9
  OTS->>PAY: ListHoldsForCase
  OTS->>OB: ops.case.restriction_proposed
  LEAD->>OTS: ApproveRestriction
  rect rgb(235, 240, 250)
    OTS->>OTS: re-run G1 to G10
    OTS->>STD: ImposeRestriction interim, actor proposer, second approver lead
    STD->>STD: RecordDecision RESTRICT impose, Standing events, status restricted
    STD->>OB: standing.restriction.imposed, standing.status.changed
    OTS->>OB: ops.case.restriction_approved
  end
```

### 6.3 Fan-out of a restriction

| Event | Consumer | Handler and effect | Status |
|---|---|---|---|
| `standing.restriction.imposed` | 15 | `ApplyRestrictionToWork`: `new_briefs` returns reserved briefs; `engagement`/`account` return in-flight briefs, time paid | OK (and the sync read in `ReserveNextBrief`, CF-03) |
| `standing.restriction.imposed` | 14 | `refreshFeatures` gate G5 (no new offers in scope); live placements untouched | OK |
| `standing.restriction.imposed` | 16 | `onRestriction`: suspend Referee qualifications for `referee`/`account` scope, release open reviews | OK |
| `standing.restriction.imposed` | 19 | re-check letter signers and promotion deciders; defer automatic promotion while `account` | OK |
| `standing.restriction.imposed` | 22 | restriction notice | Broken when the restriction joins an existing review (HO-07) |
| `standing.account_review.opened` | 22 | S-28.1, rights-locked, snapshot verified against the DR (`comms.message.sent` → 18 `verifyNoticeSnapshot`) | OK |
| `standing.account_review.opened` | 17 | hold proposal | Conflicts with the T&S-case hold path (CF-02) |
| `standing.account_review.opened` | 19 | `ApplyRecordSharingPause` | OK |
| `standing.account_review.opened` | 24 | ensure a non-excluded Practitioner Advocate, `support.advocate.case_notified` | OK |
| `standing.status.changed` | 10 | `SetAccessLimited` (limited-access shell, D-04) | OK |
| `pay.hold.created` | 18, 22 | Standing event `pay_held`; held-aside notice | OK |

### 6.4 Response, appeal and independent review

```mermaid
sequenceDiagram
  participant P as "Practitioner E-41, E-42"
  participant STD as STD
  participant PLT as PLT
  participant RV as "Appeals reviewer A-24, A-25"
  participant Q as "Sync queries IAM, QUA, STF, SUP, OTS"
  participant LEAD as "Appeals lead"
  participant OB as Outbox
  participant OTS as OTS
  participant PAY as PAY
  P->>STD: SaveAppealDraft per step
  P->>STD: SubmitAppeal per-reason responses, files
  rect rgb(235, 240, 250)
    STD->>STD: AttachEvidence for uploads, conflict exclusions
    STD->>PLT: StartClock SLA-APPEAL
    STD->>OB: standing.appeal.submitted
  end
  OB-->>OTS: case stage under_review
  OB-->>PAY: pay query escalated when the subject is a pay dispute
  Note over STD: silence or AcceptFinding opens the default review at respond_by_at
  RV->>STD: AssignAppealReviewer take_next
  rect rgb(235, 240, 250)
    STD->>Q: reporting line, declared conflicts, Referee and Panel Lead relations, advocate
    STD->>STD: ComputeConflictExclusions, union only grows
    STD->>STD: oldest held-pay-first eligible appeal
  end
  alt nobody eligible
    STD->>OB: standing.appeal.escalated
    LEAD->>STD: AssignAppealReviewer external reviewer
  end
  opt reviewer needs more time
    RV->>STD: ExtendAppealDeadline request
    P->>STD: AgreeAppealExtension
  end
```

"Independent review" is an assignment rule, not a separate system: the reviewer is any `appeals_reviewer` (internal or `is_external = true`, D-73) outside the case's conflict exclusions (the original deciders, the investigator, the requesting delivery lead, the subject's Referee or Panel Lead, anyone reporting to the original decider, the Advocate). A level-2 further review (`SubmitFurtherReview`) excludes the level-1 reviewer (`decided_earlier_level`).

### 6.5 Decision, remedies and pay protection

```mermaid
sequenceDiagram
  participant RV as "Assigned reviewer"
  participant COM as COM
  participant STD as STD
  participant PLT as PLT
  participant OB as Outbox
  participant PAY as PAY
  participant REC as REC
  participant QUA as QUA
  participant VET as VET
  participant STF as STF
  participant IAM as IAM
  participant OTS as OTS
  RV->>COM: PreviewTemplate E-43 and S-28.4
  RV->>STD: PublishAppealDecision outcome, findings per reason, reasoning
  rect rgb(235, 240, 250)
    STD->>STD: re-check eligibility, remedy set matches outcome
    STD->>STD: RecordDecision REVIEW decide_appeal, reverses original DR when overturned
    STD->>STD: lift, narrow or finalise restrictions, remedies ordered
    STD->>PLT: StopClock SLA-APPEAL
    STD->>OB: standing.appeal.decided, standing.account_review.decided, standing.restriction.lifted, standing.status.changed
  end
  OB-->>PAY: ReleaseHold system, SLA-RELEASE, CreateAdjustment for compensation remedies
  OB-->>REC: ApplyLevelChangeFromAppeal, RestoreRecordEntry
  OB-->>QUA: restore review record entries
  OB-->>VET: ApplyAppealOutcome for application decisions
  OB-->>STF: restore engagement access, A-10 reinstatement alert
  OB-->>IAM: ClearAccessLimited via standing.status.changed
  OB-->>OTS: close case, reverse fraud finding when overturned
  OB-->>COM: S-28.4 outcome, S-28.5 Standing restored
  PAY->>OB: pay.hold.released
  OB-->>STD: remedy release_pay fulfilled
  REC->>OB: record.level.changed or record.entry.superseded
  OB-->>STD: level or record remedy fulfilled
```

Pay protection from signal to remedy:

| Moment | What happens to pay | Rule and owner |
|---|---|---|
| Signal, case open | Nothing; all lines keep flowing | 25 records signals only (AP4) |
| Hold | Only the named lines move to `held` (2030); everything else is paid in normal runs; practitioner told "$X is held aside" | 17 `CreateHold` + `ApproveHold` two-person, `SLA-HOLD-REVIEW` (C5) |
| Restriction | Briefs returned are paid for the time worked (`work.brief.returned`, sessions closed) | 15 §4.15 |
| Review undecided at the hold SLA | Hold released automatically even if nobody acts | 17 `pay.enforce_hold_limits` (X4) |
| Decision `overturned` or `partly_upheld` | `release_pay` remedies within `SLA-RELEASE`, ad-hoc run if the next run is later; late-release credit if missed | 17 `ReleaseHold`, `pay.release_due_holds`, `C5.late_credit_applies_to_released_holds` |
| Decision `upheld` without a fraud finding | Held lines released anyway: no hold outlives its review | 18 remedy table, 17 consumer |
| Fraud finding recorded and appeal upheld | `ForfeitHeldLines` (finance approver + `ts_lead` or `legal_approver`), JE 2030 → 5900 | 25 `RecordFraudFinding` → `ops.case.fraud_finding_recorded`; 17 guard (CF-05) |
| Fraud finding later reversed | Forfeited amount restored as a credit adjustment plus a `released_hold` late incident | 25 `ops.case.fraud_finding_reversed` → 17 |

### 6.6 Standing status projection

```mermaid
stateDiagram-v2
  [*] --> good_standing
  good_standing --> notice : staffing.placement.ending_notice_issued
  notice --> good_standing : staffing.placement.ended
  good_standing --> review : standing.account_review.opened
  notice --> review : standing.account_review.opened
  review --> restricted : ImposeRestriction
  good_standing --> restricted : ImposeRestriction or protective lock
  restricted --> review : restriction lifted while a review is open
  review --> good_standing : account review decided, nothing active
  restricted --> good_standing : PublishAppealDecision lifts every restriction
  review --> notice : review decided, a notice still active
```

States are `standing.standing_statuses.status` with precedence `restricted` > `review` > `notice` > `good_standing` (`18` §2); every change emits `standing.status.changed`, which drives 10's limited-access shell and 22's S-28.5.

---

## 7. Journey 5: engagement wind-down with notice and wind-down pay

Every ending gives notice or pays for the shortfall (C2), is decided by a named person with a reason code (C4), and is quoted to the practitioner with the exact amount before it is sent. The calculation is 17's (`CalculateWindDown`); the notice is 14's (`IssueEndingNotices`); nobody else can end a placement.

### 7.1 What can start a wind-down

```mermaid
flowchart TB
  T1["13 AdvanceProjectPhase winding_down"] -->|"labs.project.phase_changed"| A10["14 A-10 wind-down plan<br/>PrepareEndingNotices"]
  T2["16 DecidePilot stop"] -->|"quality.pilot.decided"| A10
  T3["13 CloseEngagement"] -->|"labs.engagement.closed, offers withdrawn"| A10
  T4["13 project paused beyond C2.max_client_pause_business_days"] -->|"labs.project.pause_deadline_reached"| A10
  T5["Delivery lead, client scope cut"] --> RH["14 ReducePlacementHours<br/>partial ending above C2.hours_reduction_threshold_bps"]
  T6["Performance concern with review-record evidence"] --> QE["14 IssueEndingNotices ENG-END quality<br/>individual, qa_lead, OpenAccountReview"]
  T7["Daily job staffing.issue_planned_end_notices"] --> PE["planned_end notice<br/>wind-down 0 by rule"]
  T8["Client asks to remove a person"] --> NC["Not a T and S case<br/>25 CloseCase referred_to_ending, A-10 route"]
  RH --> A10
  QE --> A10
  NC --> A10
  A10 --> ISS["IssueEndingNotices<br/>fail closed on CalculateWindDown"]
  PE --> ISS
```

### 7.2 Issue, accrue, end and pay

```mermaid
sequenceDiagram
  participant DL as "Delivery lead A-10"
  participant FA as "Finance approver"
  participant STF as STF
  participant PAY as PAY
  participant STD as "STD kernel"
  participant PLT as PLT
  participant OB as Outbox
  participant COM as COM
  participant LAB as LAB
  participant WRK as WRK
  participant REC as REC
  participant QUA as QUA
  participant IAM as IAM
  DL->>STF: PrepareEndingNotices scope, reason ENG-END, end date
  STF->>PAY: CalculateWindDown per placement
  PAY-->>STF: shortfall, expected hours basis, amount, calculation_sha256
  DL->>STF: IssueEndingNotices
  opt shortfall, quality reason or batch total above threshold
    FA->>STF: ApproveEndingNotices
  end
  loop each notice in its own transaction
    STF->>PAY: CalculateWindDown again at issue time
    rect rgb(235, 240, 250)
      STF->>STD: RecordDecision ENG-END code, practitioner snapshot
      STF->>PLT: StartClock SLA-NOTICE
      STF->>STF: ending_notices issued, placement ending
      STF->>OB: staffing.placement.ending_notice_issued with amount and hash
    end
  end
  OB-->>PAY: AccrueWindDown, accepted line at the higher of promised and recomputed
  OB-->>STD: onEndingNoticeIssued, status notice
  OB-->>COM: S-26.6 ending notice, rights-locked C2 and C4, E-40
  OB-->>LAB: RecordUsage wind_down when the SOW bills at cost
  Note over STF: hourly staffing.end_placements at end_on
  rect rgb(235, 240, 250)
    STF->>STF: EndPlacement, placement ended, notice effective
    STF->>PLT: StopClock SLA-NOTICE
    STF->>OB: staffing.placement.ended
  end
  OB-->>WRK: EndPlacementWork, unsubmitted briefs returned, time paid
  OB-->>REC: FinaliseRecordEntry
  OB-->>STD: engagement_ended, moot engagement restrictions lifted
  OB-->>QUA: cancel open calibration rounds
  OB-->>IAM: ReevaluateAccountClosure
  OB-->>COM: S-26.7 engagement ended with the final statement facts
```

1. **Fail closed.** If `CalculateWindDown` fails at issue time the notice is `blocked`, nothing is sent, the batch is `partially_blocked` and A-10 offers a retry (`14` §4.10 step 3, X8). A notice is never sent with a wrong or missing number.
2. **Promised amount wins.** `AccrueWindDown` recomputes; on a hash mismatch it alerts and accrues the higher amount (`17` §4.10 step 2, `14` §4.10 step 8). The line is `accepted` immediately, `work_date_on` = end date, and is paid in the run for the cycle containing the end date.
3. **Quality endings** open an account review through 18's kernel in the same transaction, so E-40 carries the Evidence card and the review route (§6). If the appeal is `overturned`, the remedy `restore_engagement_access` makes 14 reinstate or re-issue the ending as non-performance with full wind-down.
4. **Billing.** Only when the engagement's `wind_down_billing = billed_at_cost` (default `absorbed` until D-33 is decided; per `35` R-104) does 13 bill the wind-down, from `pay.pay_line.accepted` with `line_type = wind_down`, so the billed figure is 17's accrued amount, not the notice's (§10 CF-01, `35` R-094).

### 7.3 Amend, withdraw, extend

| Change | Command (14) | Event | 17 effect | 18 effect | 13 effect |
|---|---|---|---|---|---|
| Later end date or higher amount | `AmendEndingNotice` | `staffing.placement.ending_notice_amended` | Delta line (`AccrueWindDown` revision) | End date updated | Should re-bill; not consumed (HO-14) |
| Lower amount | `AmendEndingNotice` with the practitioner's acknowledgement | same | Supersede the unpaid line only if the event carries the agreement; otherwise the promised amount stands | — | as above |
| Withdraw with agreement | `WithdrawEndingNotice` | `staffing.placement.ending_notice_withdrawn` | `SupersedePayLine` to zero on the unpaid line only with the agreement; paid lines untouched (no clawback) | Status recomputed | as above |
| Extend the engagement | `ExtendPlacement` (later only) | `staffing.placement.extended` | — | — | — (19 `RefreshEntryFacts`) |

The agreement flag that 17 needs is not in 14's event payloads (§11 HO-13). The failure mode is safe for the practitioner (the promised amount is paid), but a withdrawn notice would still pay wind-down.

### 7.4 Placement and ending notice states

```mermaid
stateDiagram-v2
  [*] --> onboarding : StartPlacement
  onboarding --> active : MarkPlacementReady
  onboarding --> ending : IssueEndingNotices, cancelled before start
  active --> ending : IssueEndingNotices or planned end notice
  ending --> active : WithdrawEndingNotice with agreement
  ending --> ended : EndPlacement at end_on
  ended --> [*]
```

`staffing.ending_notices.status` runs `pending` → `issued` → `effective`, or `pending` → `blocked` (calculation failed), or `issued` → `withdrawn`. A practitioner can also end a placement themselves (`ended_by_practitioner`); that path needs no wind-down and is the route E-51 points to when an active engagement blocks account deletion.

---

## 8. Journey 6: account deletion and data export

Two practitioner rights on two timetables: an export within 48 hours (E-49) and deletion after a cooling-off period, never while pay is owed (E-51, C5, C15, D-08, D-23). Append-only ledgers keep the pseudonymous practitioner ID; companion text tables and files are erased (`00` §8.3, §8.4).

### 8.1 Data export within 48 hours

```mermaid
sequenceDiagram
  participant P as Practitioner
  participant IAM as IAM
  participant OB as Outbox
  participant WF as "DataExportWorkflow"
  participant MOD as "Exporters 11, 12, 14, 15, 16, 17, 18, 19, 22, 24"
  participant PLT as PLT
  participant COM as COM
  participant SUP as SUP
  P->>IAM: RequestDataExport
  IAM->>OB: iam.data_export.requested due_at 48 h
  OB-->>WF: start, instance id from the event id
  loop each registered exporter
    WF->>MOD: ExportPractitionerData practitionerId
    MOD-->>WF: JSON parts and file ids, retried with backoff
  end
  WF->>PLT: RegisterUpload, FinaliseUpload zip with sha256
  WF->>IAM: MarkDataExportReady
  IAM->>OB: iam.data_export.ready
  OB-->>COM: notice with a link to E-49, never a file link
  OB-->>SUP: RecordPrivacyFulfilment for a linked access request
  P->>IAM: DownloadDataExport, re-auth within 10 minutes
  IAM->>PLT: IssueSignedUrl short TTL, RecordAudit export
```

Lab item content is never exported (C16 recipe protection); submissions include only the practitioner's own answers and clause citations (`10` §4.8 step 2). A miss of `due_at` is shown honestly ("taking longer than promised; expected by …").

### 8.2 Deletion with the closure guard

```mermaid
sequenceDiagram
  participant P as Practitioner
  participant IAM as IAM
  participant PAY as PAY
  participant STF as STF
  participant OB as Outbox
  participant COM as COM
  participant STD as "STD kernel"
  participant JOB as "Jobs"
  P->>IAM: ScheduleAccountDeletion, recent re-auth, typed confirmation
  IAM->>PAY: GetPayOwed
  IAM->>STF: ListActivePlacements, assumed by 10 Q-10-17
  alt pay owed, pay unknown or active engagement
    IAM->>IAM: account_closures blocked with blockers
  else nothing owed
    IAM->>IAM: account_closures scheduled, cooling_off_ends_at
  end
  IAM->>OB: iam.account_deletion.scheduled
  OB-->>PAY: payee closure_pending, minimum payout off, final run planned
  OB-->>COM: confirmation with the date and Cancel deletion
  OB-->>STF: stop new offers
  Note over STF: HO-12 14 does not consume this event
  PAY->>PAY: final lines paid in the next run or an ad-hoc closure run
  PAY->>PAY: SettlePayeeBalance when owed is 0, no open query or hold
  PAY->>OB: pay.balance.settled
  OB-->>IAM: ReevaluateAccountClosure, blocked to scheduled
  JOB->>IAM: ExecuteAccountDeletion after cooling off
  rect rgb(235, 240, 250)
    IAM->>PAY: GetPayOwed re-check
    IAM->>IAM: executing, revoke sessions, erase contact values
    IAM->>STD: RecordDecision ACCOUNT delete_on_request
    IAM->>OB: iam.account_deletion.completed
  end
  JOB->>IAM: CompleteAccountDeletion after AuthAdminPort deleteUser
```

### 8.3 Erasure fan-out

Every consumer runs in its own transaction, erases what D-08 allows, keeps what the law or the ledgers need, and records a receipt through `platform.RecordDeletionReceipt` (or schedules `app_retention` when a legal-defence period applies).

| Consumer | Handler | Erased | Kept (pseudonymous) |
|---|---|---|---|
| 11 | `ClosePractitioner` → `ErasePractitionerPii` (+ Didit `deleteSubjectData`) | `practitioner_identities`, professional name, CV files, parsed experience, credential numbers and documents, pool index | `practitioners.id`, credential type, field, verification results (verify codes "valid at issue"), DR references |
| 12 | `EraseApplicantTexts` | `vetting_texts`, free-text columns | Counts, hashes, decisions |
| 14 | `onAccountDeleted` | Features row, waitlist and referral emails and notes; memberships `inactive` | Placements |
| 15 | `EraseWorkPersonalData` | Drafts, Work log notes, time-correction reasons, problem-report descriptions | Submissions, sessions, Work log events |
| 16 | `onAccountDeleted` | `quality_texts` bodies (challenge statements, replies) | Reviews, assessments, verdicts |
| 17 | `iam.account_deletion.completed` handler | Payout methods `removed`; dispute texts when D-08 allows | Pay lines, statements, journal, tax records for the legal period |
| 18 | `onAccountDeleted` | Drafts now; `decision_record_texts` by `app_retention` when the legal-defence period ends | DRs, evidence hashes, Standing events |
| 19 | `EraseOnAccountDeletion` | `record_texts`, record PDFs; entry and snapshot verify codes revoked (`account_deleted`); share links revoked; handle released | `record_entries`, `level_assignments`, `verify_codes` rows; letter codes `valid_at_issue_only` pending Legal |
| 22 | erasure handler | Queued messages cancelled, preferences, quiet hours, in-app notifications, message bodies | Message metadata with hashes, suppression hashes |
| 23 | `content.on_account_deleted` | Consents revoked, subscriptions, feedback links | `legal_acceptances` for the legal period |
| 24 | `support.on_account_deleted` | Ticket bodies, subjects, requester email, AI answer texts (unless under a legal hold) | Ticket metadata and hashes |
| 26 | `EraseAnalyticsSubject` | PostHog person, consent rows after the evidence period | Deletion receipts |

### 8.4 Privacy requests that are not self-service

`support.OpenPrivacyRequest` (24) covers correct, restrict, object, requests from people without an account, lab users and authorised agents. It starts `SLA-PRIVACY-RESPONSE` † (calendar days per regime), verifies identity without collecting new documents, routes fulfilment to the owning module's own command (24 never edits another module's data), and records every outcome as a DR in the `PRIVACY` family † (two-person for refusal or partial, `24` §4.10). An `access` request closes on `iam.data_export.ready`; an `erase` request closes on `iam.account_deletion.completed`.

### 8.5 Closure states

```mermaid
stateDiagram-v2
  [*] --> blocked : ScheduleAccountDeletion [pay owed, pay unknown or active engagement]
  [*] --> scheduled : ScheduleAccountDeletion [nothing owed]
  blocked --> scheduled : ReevaluateAccountClosure on pay.balance.settled or staffing.placement.ended
  blocked --> cancelled : CancelAccountDeletion
  scheduled --> cancelled : CancelAccountDeletion
  scheduled --> executing : ExecuteAccountDeletion after cooling off
  executing --> completed : CompleteAccountDeletion
  completed --> [*]
  cancelled --> [*]
```

Open account reviews and appeals do not block deletion (E-51), but held pay does, because `GetPayOwed` includes held lines and `SettlePayeeBalance` requires no open hold (§10 CF-09).

---

## 9. Journey 7: incident during a pay run

A pay run is the one operation where a platform or provider failure turns directly into a broken promise (C5: paid on the published date, statement no later than the money, automatic late credit). The design answer is: intent recorded before every provider call, idempotent retries, an honest public status, and compensation that needs nobody to ask.

### 9.1 Failure scenarios and the built-in response

| Scenario | Detection | Automatic response | Human action | Practitioner sees |
|---|---|---|---|---|
| Our Worker or database unavailable mid-send | Workflow step fails; Better Stack heartbeat | `PayRunWorkflow` retries the step; attempts already `submitting` resolved by `ResolveUnknownPayout` lookup before any retry | None unless past pay day | Statement already published; E-29 "Processing" |
| Provider timeout after the call | Attempt stays `submitting` or `unknown` | Lookup by `our_reference` and idempotency key; never a second transfer for the same attempt | Alert after N lookups | "Processing" |
| Provider or rail outage (one country) | `ApplyPayoutResult` failed, class `retryable` | Next attempt at `next_retry_at`; other items unaffected | Finance watches A-17 | "Processing", then S-27.3 if late |
| Platform balance short | `insufficient_platform_balance` | Retryable; our cause, so late credit is due | `RecordFunding`, top-up | S-27.3 if late |
| Invalid or closed payout account | `practitioner_action` failure | Item failed, lines `carried_forward`, method `needs_attention` | — | E-29 strip, S-27.5 |
| Pay day ends with items unsent | `DetectLatePay` at end of `scheduled_pay_on` | Run `late`, `pay.late_pay.detected`, incident on S-12, credit accrues daily | `ClassifyLateIncident` only for non-compensable causes | S-27.3 with cause and new date; E-34 credit |
| Duplicate payout suspected | `provider_transactions` reconciliation | Blocking exception; remaining sends stop | Runbook: provider reversal; never deduct from the practitioner | Nothing changes for them |
| Planned maintenance | `ScheduleMaintenanceWindow` | Refused if it overlaps a pay run (C5, D-58) | Choose another window | — |

### 9.2 Sequence: outage on pay day

```mermaid
sequenceDiagram
  participant WF as "PayRunWorkflow"
  participant PAY as PAY
  participant PRV as "Payout provider"
  participant CR as "Cron 26"
  participant OB as Outbox
  participant PLT as PLT
  participant BS as "Better Stack S-12"
  participant COM as COM
  participant SUP as SUP
  participant LED as LED
  WF->>PAY: ExecutePayoutAttempt
  PAY->>PRV: create transfer
  PRV-->>PAY: 503 or timeout
  PAY->>PAY: attempt failed retryable or unknown, ResolveUnknownPayout
  WF->>WF: retry with backoff through the day
  CR->>PAY: DetectLatePay at end of scheduled_pay_on
  rect rgb(235, 240, 250)
    PAY->>PAY: run late, late_pay_incidents open per unsent item
    PAY->>OB: pay.pay_run.late, pay.late_pay.detected
  end
  OB-->>PLT: OpenPayRunIncident component pay_runs
  PLT->>BS: create incident after commit
  OB-->>COM: S-27.3 pay delayed, rights-locked C5
  Note over COM: HO-10 Comms keys S-27.3 on pay.pay_run.late, not the per-item incident
  BS->>PLT: incident webhook, ApplyStatusProviderUpdate
  PLT->>OB: platform.incident.updated
  OB-->>SUP: tag new pay tickets with the incident, BroadcastIncidentUpdate
  Note over SUP,COM: HO-19 Comms does not consume platform.incident.updated
  PRV-->>PAY: service restored
  WF->>PAY: RetryPayout, new attempt and key
  PAY->>PAY: ApplyPayoutResult in_transit
  PAY->>PAY: IssueLateCompensation per incident, late_credit line accepted
  PAY->>OB: pay.late_compensation.issued, pay.pay_run.sent was_late
  OB-->>PLT: ResolvePayRunIncident
  OB-->>COM: credit notice, E-34 row
  LED->>LED: LG-ONTIME and LG-LATE-COMP from pay.rv_pay_runs at the next computation
```

### 9.3 Unknown outcome: the only path to a double payment, closed

```mermaid
flowchart TB
  A["Attempt submitting or unknown<br/>older than pay.unknown_lookup_delay_minutes"] --> L["ResolveUnknownPayout<br/>lookup by our_reference and idempotency key"]
  L --> F{"Provider object found?"}
  F -->|"yes"| U["Record provider ref and status<br/>continue, no new attempt"]
  F -->|"no, provider definitive"| X["Attempt failed, no money moved<br/>RetryPayout creates attempt n plus 1"]
  F -->|"provider unreachable"| W["Stay unknown<br/>retry lookup, alert after pay.unknown_max_lookups"]
  W --> L
  X --> LATE{"Past the pay date?"}
  LATE -->|"yes"| INC["late_pay_incidents, credit on send"]
  LATE -->|"no"| OK["Paid on time"]
```

### 9.4 What must stay true during any incident

| ID | Invariant | Evidence |
|---|---|---|
| I1 | The published statement never changes; its status pill is derived | `pay.statements` append-only, `statement_rederivation` reconciliation |
| I2 | At most one provider transfer per pay run item | partial unique index on `pay.payout_attempts`; `duplicate_payout_suspected` is blocking |
| I3 | No money is written off: failed and returned items become `carried_forward` and join the next run | posting rules (§5.4) |
| I4 | Every late item gets an incident and a credit unless a DR says why not | `DetectLatePay`, `ClassifyLateIncident` |
| I5 | Status is honest and off-platform | S-12 on Better Stack with static R2 fallback; pay-runs panel from `GET /status/pay-runs.json` |
| I6 | The Work log is not involved: pay-run incidents never credit work time | 15 credits only incidents with `work_log_credit = true` on workspace components (`26` §4.12 step 4) |

---

## 10. Cross-module conflicts

Places where two module documents describe the same step differently. **All are resolved by `35_integration_resolutions.md`** (R-id in each row; the original proposal is kept as history).

| ID | Conflict | Where | Proposed resolution | Blocks MVP? |
|---|---|---|---|---|
| CF-01 | **Source of lab billing usage.** 13 builds usage from `work.brief.submitted` (per-hour SOWs, needing `logged_seconds` and `is_rework` that 15's payload does not carry), `quality.item.finalised`, `delivery.batch.accepted`, and wind-down from 14's notice amount (`GetEndingNotice`). 17 says 13 builds invoice lines from `pay.pay_line.accepted` (with `billable_class`) and `pay.ListBillableCost`, and 17 accrues wind-down at the *higher* of promised and recomputed, so 13 can bill a different wind-down figure than we pay | `13` §4.13 step 1, §5.4, §11 Q-10; `17` §4.16; `15` §5.3 | **Resolved by `35` R-051, R-094.** Hours: 13 consumes `work.work_session.closed` (authoritative seconds, subject, engagement, `lab_org_id`; rework sessions flagged) plus `work.time_correction.decided`; drop the `work.brief.submitted` hours path. Items and batches: unchanged. Wind-down billed at cost: from `pay.pay_line.accepted` with `line_type = wind_down` (the amount actually owed). `pay.ListBillableCost` becomes a reconciliation check on L-22, not an invoice source. 15 adds `is_rework` to `work.work_session.closed` | Yes (first invoice) |
| CF-02 | **When and against what a hold is created.** 17 creates a hold *proposal* on `standing.account_review.opened` (basis `account_review`) for finance to approve. 25 and 18 create the hold earlier in A-19 against the T&S case (basis `ts_case`), and 25's guard G8 requires it to exist before `ProposeRestriction`; 17 also releases `ts_case` holds on `ops.case.closed` | `17` §4.8, §5.4; `18` §4.2 step 2; `25` §4.2 G8 and step 2 | **Resolved by `35` R-095.** One path per origin. T&S cases: finance creates the hold on A-19 with basis `ts_case` before the proposal (25 G8 stays); `OpenAccountReview` carries `linked_hold_ids`, and 17's `standing.account_review.opened` handler only re-links those holds to the review (no second proposal) and aligns `SLA-HOLD-REVIEW` with `SLA-APPEAL`. Reviews with no T&S case (14 quality endings, 16 authenticity escalations) use 17's proposal path. 17 documents both in §4.8 | Yes (C5) |
| CF-03 | **How a restriction stops new briefs.** 18 says `ReserveNextBrief` calls `standing.GetActiveRestrictions` synchronously so a restriction is effective at commit; 15 reads its `work_eligibility` projection (event-fed) and falls back to owners' queries only when stale | `18` §4.2 step 4, §5.2; `15` §4.1 step 2 | **Resolved by `35` R-096.** 15 calls `standing.GetActiveRestrictions` inside `ReserveNextBrief` (indexed, read-only) and keeps the projection for UI and for the "restricted" banner; the same applies to the restriction-lifted direction so a lifted person is not blocked by a stale projection | Yes (C4) |
| CF-04 | **Two Decision Records for one admission.** 12 writes `APP/admit` in `DecideApplication`; 14 writes `PANEL-admit` or `PANEL-waitlist` in `AdmitToPanel` for the same applicant | `12` §4.4 step 6; `14` §4.1 | **Resolved by `35` R-098.** 14 writes a DR only when its outcome differs from 12's decision (capacity race → waitlist, citing the capacity rule version and 12's DR as `related_dr_id`); a straight admit carries 12's DR ID in `staffing.panel_membership.admitted` without a second DR. E-14's trail then shows one decision, or a decision plus the capacity outcome | No |
| CF-05 | **When held lines can be forfeited.** 17 allows `ForfeitHeldLines` once `ops.case.fraud_finding_recorded` arrives (two-person); 25 says only after the appeal window or an upheld appeal; 18's remedy table says an upheld appeal releases holds unless a fraud finding covers them | `17` §4.8 step 3, §5.1; `25` §4.3 note; `18` §4.5 remedy table | **Resolved by `35` R-097.** Add guard `PAY.FORFEIT_APPEAL_PENDING` to `ForfeitHeldLines`: allowed only after `standing.appeal.decided` with outcome `upheld` or `partly_upheld` whose findings cover the lines. Because silence opens a default review (18 §4.3), every account review reaches an appeal decision, so this is always reachable | Yes (C5) |
| CF-06 | **Referee calibration before or after promotion.** 19 runs a `referee_calibration` round before `DecidePromotion`; 16 schedules another after `record.level.changed` | `19` §4.8 step 2, §11 Q-7; `16` §4.12 | **Resolved by `35` R-057.** As in the integration note: 16's Referee proposal accepts a calibrated `referee_calibration` round within `quality.referee_calibration_valid_days` | No |
| CF-07 | **Calibration before training.** 14's onboarding order is documents → verification → training → calibration (calibration `locked` until training is done); 16 starts the calibration round on `staffing.placement.started`, so calibration briefs can be issued before the practitioner has read the Standard | `14` §3.11, §4.8; `16` §5.4 (`onPlacementStarted`) | **Resolved by `35` R-099.** 16 starts the onboarding calibration round on `work.training.completed` for the engagement's Standard version (or when 14 reports the step unlocked); `staffing.placement.started` only records the calibration need | No (but E-20 copy depends on it) |
| CF-08 | **When an account deletion is complete.** 10 completes the closure after the auth user is deleted and shows its receipt listing categories kept; 22, 23 and 24 say their failed erasure "blocks 26's deletion receipt"; 26 has no aggregation of per-module erasure | `10` §4.7 step 3; `22`, `23`, `24` §5.4; `26` §4.7 step 8 | **Resolved by `35` R-123.** 10 keeps a registry of erasers (as it does for exporters). `account_closures` stays `executing` until every registered eraser has called `platform.RecordDeletionReceipt` with the `closure_id` (or scheduled an `app_retention` erasure with a date); then `CompleteAccountDeletion`. The user-facing receipt lists per-category receipts or scheduled dates (D-08) | Yes (C15) |
| CF-09 | **Do open account reviews block deletion?** 10 says no (E-51); 17's `GetPayOwed` includes held lines (2030) and `SettlePayeeBalance` requires no open hold, so a review with a hold blocks deletion until it is decided | `10` §4.7 step 1; `17` §4.15, §5.1 | **Resolved by `35` R-114, R-164.** Keep 17's rule (C5: held pay is still owed) and change E-51 copy and 10's blocker list to "pay held aside while AR-… is open" with the hold's review date; a review without a hold still does not block | No |
| CF-10 | **Rate card query name.** 13 (`DefineEngagement`) and 15 (`ReserveNextBrief` cap) call `pay.GetRateTables`; 14 (`SendOffers`) and 17 use `pay.GetRateCard` | `13` §4.8; `15` §4.1 step 5; `14` §4.6; `17` §5.2 | **Resolved by `35` R-100.** Single-card resolution is `GetRateCard`; `GetRateTables` stays the A-20 table view. 13 and 15 change their calls | No |

---

## 11. Broken hand-offs

A producer names a consumer that does not handle the event, or the two use different names, or a payload lacks a field the consumer needs. Each row is also recorded in `_integration_notes.md` under "From 32". **All are resolved by `35`** (R-id in each row). Each row becomes the end-to-end contract test `e2e.handoff_<nn>` (`HO-01` → `e2e.handoff_01`), which asserts that the named consumer is registered in `subscribers.ts` for the event and version and that the payload carries the fields it reads (per `35` R-146).

| ID | Producer → consumer | Event or call | What breaks | Fix | Journey | Blocks MVP? |
|---|---|---|---|---|---|---|
| HO-01 | 14 → 15 | `staffing.placement.ready` | 15 consumes only `staffing.placement.started` (`UpsertEligibilityFromPlacement` marks eligibility active), so production briefs can be reserved during onboarding, before training, calibration and `start_on` | **Resolved by `35` R-040.** 15 consumes `staffing.placement.ready`; `work_eligibility` gains `ready_at`; production pools require it, training and calibration pools need only `started` | §3.7 | Yes |
| HO-02 | 16 → 15 | `quality.calibration_round.issued` vs `quality.calibration_round.started` | 15 subscribes to a name 16 never emits; calibration briefs are never issued, so onboarding and Referee promotion stall | **Resolved by `35` R-037.** 15 renames its handler's event to `quality.calibration_round.issued` (16 owns the name) | §3.7, §3.11 | Yes |
| HO-03 | 16 → 15 | `quality.review.started`, `quality.challenge.assigned` (and adjudication, ceiling ratings) | 16 relies on 15 to open a `review` work session; 15 has no handler and no command for it, so Referee time is never logged or paid (C1) | **Resolved by `35` R-038.** 15 adds `OpenReviewSession` (handler for both events, idempotent per review) and closes it on the review decision; `work.work_session.closed` with `subject_type = review` reaches 17 | §3.9 | Yes |
| HO-04 | 16 → 15, 17, 22 | `quality.submission.not_accepted` | No consumer: the brief stays `in_review` in 15 and the slot is never re-issued; under `pay.submitted_time_payable_policy = on_acceptance` its line stays in 2010 forever; no notice | **Resolved by `35` R-039.** 15 `MarkBriefNotAccepted` and re-issue per required authorings; 17 handler applies D-26 (with the recommended `on_submission` policy, no money change); 22 notification type | §3.9 | Yes |
| HO-05 | 14 → 22 | `staffing.panel_membership.admitted` / `.waitlisted` | 12 and 14 agreed the admission or in-line message comes from 14's event; 22 still sends S-25.5 and S-25.7 from `vetting.application.decided` and consumes neither membership event (already in the notes, still unresolved in 22) | **Resolved by `35` R-036.** 22 moves S-25.5 / S-25.7 to the membership events; `vetting.application.decided` keeps only decline (S-25.6) | §3.5 | Yes |
| HO-06 | 21 → 16, 13 | `delivery.batch.rework_requested`, `delivery.batch.superseded` | 16 does not consume the rework request (no lab issue, no Referee rework); 13 consumes neither (no zero-cost rework record, no invoice adjustment) | **Resolved by `35` R-041.** 16 `onBatchReworkRequested` → `RaiseLabIssue` per failing criterion with item links; 13 consumes both | §4.7 | Yes (16); No (13) |
| HO-07 | 18 / 25 → 22 | `standing.restriction.imposed` | 25 attaches a restriction to an existing information-request account review (no new `standing.account_review.opened`); 22 sends S-28.1 only from `account_review.opened` and does not consume `restriction.imposed`, so the practitioner is restricted without a notice (C4) | **Resolved by `35` R-042.** 22 consumes `standing.restriction.imposed` (rights-locked restriction notice, deduped within 1 h with S-28.1 on the same `account_review_id`) | §6.3 | Yes |
| HO-08 | 25 → 10, 15, 17, 22 | `ops.protective_lock.applied`, `.reviewed`, `.released` | 10 waits for `ops.protective_lock.lifted` (an assumed name 25 never emits), so a locked user can never sign in again; 15, 17 and 22 are named consumers of `.applied` but have no handler (reservations not suspended, recently changed payout methods not paused, no notice so `SLA-LOCK-NOTIFY` always breaches) | **Resolved by `35` R-043.** 10 renames to `.released` and handles `.reviewed` for recovery; 15 eligibility; 17 `FreezeRecentPayoutMethods` / resume; 22 notice type via verified contact points | §6 | Yes |
| HO-09 | 16, 10 → 22 | `quality.quality_alert.raised` vs `quality.alert.raised`; `iam.sign_in.new_device` vs `iam.session.new_device` | 22 subscribes to names the producers do not emit: no S-30.2 lab quality alert or webhook, no "New sign-in" security email | **Resolved by `35` R-044.** 22 adopts the producers' names (16 adds `quality.quality_alert.recovered` if the "it recovered" follow-up stays) | §4.6 | Yes |
| HO-10 | 15, 16, 17, 18, 19, 13 → 22 | Notifications promised by producers with no row in 22 §5.4 | Missing: `quality.review.rework_requested` (rework Action needed), `record.description.proposed` (lab approval, C11), `record.level.changed`, `record.entry.created` / `.finalised`, `pay.late_pay.detected`, `pay.hold.forfeited`, `pay.payout_method.needs_attention`, `labs.invoice.overdue`, `standing.account_review.response_due_soon`, `standing.appeal.extension_requested` | **Resolved by `35` R-034, R-045.** 22 adds a subscriber per event or the producer changes its consumer column to "in-app via query only" | §3.9, §4.11, §9 | Yes for rework, description approval and extension requests |
| HO-11 | 19 → 16 | `record.promotion.submitted` | 19 calls `quality.StartCalibrationRound` synchronously, a cross-module command call that `03` §2.6 rule 3 forbids; 16 does not consume the event | **Resolved by `35` R-058.** 16 consumes `record.promotion.submitted` [`requires_calibration`] → `StartCalibrationRound(purpose referee_calibration)` | §3.11 | Yes before the first Referee promotion |
| HO-12 | 10 → 14 | `iam.account_deletion.scheduled` / `.cancelled` | 10 lists 14 as consumer (stop new offers); 14 consumes only `.completed`, so a practitioner in cooling-off can receive offers | **Resolved by `35` R-059.** 14 handler sets a matching gate on `candidate_features` and clears it on `.cancelled` | §8.2 | No |
| HO-13 | 14 → 17 | `staffing.placement.ending_notice_amended` (decrease), `.ending_notice_withdrawn` | 17 supersedes the unpaid wind-down line only if the event carries the practitioner's agreement; 14's payloads have no such field, so a withdrawn notice still pays wind-down (safe for the practitioner, wrong for the books) | **Resolved by `35` R-060.** 14 adds `practitioner_agreement_dr_id` to both payloads | §7.3 | No |
| HO-14 | 14 → 13 | `staffing.placement.ending_notice_amended`, `.ending_notice_withdrawn` | 13 bills wind-down from the original notice only (13 §11 Q-3) | **Resolved by `35` R-060, R-094.** Resolved by CF-01 (bill from `pay.pay_line.accepted`) | §7.3 | No |
| HO-15 | 23 → 24 | `content.document_request.submitted` | 23 names 24 (account-team context on L-25); 24 does not consume it | **Resolved by `35` R-061.** 24 consumer links the request to the lab's tickets view, or 23 drops 24 from its consumer column | §4.9 | No |
| HO-16 | 17 → 25 | `pay.pay_run.prepared`, `.sent`, `.late`, `pay.payout.failed`, `.returned`, `pay.late_pay.detected`, `pay.reconciliation.exception_raised`, `pay.hold.created`, `pay.dispute.opened` | 17 names 25 (A-01 tiles); 25 consumes none of them and builds A-01 from SLA clock events | **Resolved by `35` R-035.** Decide one source: either 25 consumes the pay events, or 17 drops 25 from its columns and A-01 reads `pay.ListPayRuns` / `ListDisputesAndHolds` | §5, §9 | No |
| HO-17 | 25 → 16 | `ops.case.restriction_approved`, `ops.case.closed` | 25 names 16 (close the A-15 investigation); 16 consumes neither, so investigations stay open after the case closes | **Resolved by `35` R-062.** 16 consumes both and closes the linked `authenticity_investigations` | §6 | No |
| HO-18 | 26 → 17, 22 | `platform.maintenance_window.changed` | 26 names 17 (sanity alert near a run) and 22 (notices); neither consumes it. Low risk because `ScheduleMaintenanceWindow` refuses overlaps with pay runs | **Resolved by `35` R-063.** Add the consumers or drop them from 26's column | §9 | No |
| HO-19 | 26 → 22 | `platform.incident.updated` | 26 names 22 (lab and subscriber incident notices); 22 does not consume it. Better Stack's own subscriptions cover public subscribers, but tenant notices for `affects_tenant_data` incidents (C16 breach-notification window) are missing | **Resolved by `35` R-064, R-131.** 22 consumes it for tenant-affecting incidents | §9.2 | Yes if C16 breach notice is claimed |
| HO-20 | 13 → 12 | `labs.engagement.requirements_changed` | 12 consumes an event 13 does not publish (already in the notes, still open), so client-required steps added after opening never reach open applications | **Resolved by `35` R-053.** 13 publishes it from engagement requirement changes (or 12 drops the handler and refreshes from `labs.engagement_listing.revised`) | §3.3 | No |

---

## 12. Assumptions, open questions and test hooks

### 12.1 Assumptions this document relies on

| # | Assumption | Source | Effect if it changes |
|---|---|---|---|
| A1 | `pay.submitted_time_payable_policy = on_submission` (pay all submitted time except proven fraud) | `17` §11 Q-PAY-01, D-26 | With `on_acceptance`, HO-04 becomes a C1 breach and §3.8 lines start in 2010 **Settled by `35` R-101.** |
| A2 | Wind-down billing follows the engagement field `labs.engagements.wind_down_billing` (`absorbed` default until D-33 is decided, or `billed_at_cost`); the SOW and L-22 show whichever is true, and R-094's billing path from `pay.pay_line.accepted` (`line_type = wind_down`) exists either way (per `35` R-104) | D-33 | With `absorbed` (the build default), §7.2 step 4 bills nothing and CF-01's wind-down path is idle |
| A3 | Outage credit for work time is automatic | D-35 | §9.4 I6 unchanged; 15's handler is disabled by flag |
| A4 | A challenge outcome is not appealable unless it led to a restriction or ending | D-50 | §3.9 and §6.1 gain a route |
| A5 | At least one external `appeals_reviewer` and one second finance approver exist before launch | `01` OI-1, D-73, K4 | Without them, §5.5, §6.2, §6.4 and the Ledger freeze cannot complete their two-person steps **Settled by `35` R-087.** |
| A6 | Every journey uses the Platform outbox exactly as `26` §4.1 defines it, including the per-aggregate ordering guard | ADR-0020 (supersedes ADR-0003) | Ordering-sensitive steps (restriction then lift, hold then release) would need explicit sequence checks **Settled by `35` R-133.** |

### 12.2 Open questions

| # | Question | Refs | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-32-1 | Should the integrator turn §3.12, §4.11 and the fan-out tables into contract tests owned by `33`? | `33`, `31` | **Resolved by `35` R-146.** Yes: one test per row, asserting that the named consumer has a registered subscriber for the event type and that the payload contains the fields it reads; run in CI against `subscribers.ts` registrations | No |
| Q-32-2 | Who owns E-40's "Your Record now includes…" line: 14 by consuming `record.entry.finalised`, or a 19 query read by E-40? | `19` §4.1, `14` §5.4 | **Resolved by `35` R-065.** E-40 reads `record.GetRecord` for the entry (no event needed); 19 drops 14 from the event's consumers | No |
| Q-32-3 | `staffing.placement.ended` lists 17 for "final pay"; 17 has no final-pay concept outside account closure | `14` §5.3, `17` §4.15 | **Resolved by `35` R-046.** Remove 17 from that consumer column; lines accrue normally and the closure path covers final pay on deletion | No |

### 12.3 End-to-end test suites

Each journey becomes one end-to-end suite in `33` (seeded tenant, practitioner and staff; outbox drained synchronously in tests; providers faked through their ports). Test IDs use the canonical form `<owner>.<segments>` with owner `e2e` (ADR-0027, per `35` R-146): the journeys are `e2e.j1_…` to `e2e.j7_…` below, and every hand-off row in §3.12, §4.11 and §11 becomes `e2e.handoff_<nn>`, asserting that the consumer is registered and that the payload carries the fields it reads.

| Suite | Asserts |
|---|---|
| `e2e.j1_practitioner_lifecycle` | Listing to promoted level: every hand-off in §3.12 fires once; DR count per step; pay lines exist for qualification, training, calibration, brief and review time; Record entry final with a verify code |
| `e2e.j2_lab_lifecycle` | Lead to complete: phases in order; invoice lines equal usage; deletion certificate on L-20 after retention |
| `e2e.j3_money_flow` | Journal balanced after each step; statement before payout; Ledger freeze `reconciles_with_owner_total` passes |
| `e2e.j4_good_standing` | Restriction only with evidence and two people; notice sent; held lines only; release within `SLA-RELEASE`; forfeiture refused before the appeal decision |
| `e2e.j5_wind_down` | Notice blocked when `CalculateWindDown` fails; accrued amount ≥ promised; placement ended; Record entry final |
| `e2e.j6_deletion_export` | Export within the due time; deletion blocked while pay is owed; every registered eraser has a receipt (`erased`, `scheduled` or `held`) before `iam.confirm_account_erasures` moves the closure to `closed` and emits `iam.account_deletion.erasure_confirmed` (`35` R-123) |
| `e2e.j7_pay_run_incident` | Provider fault injected: no duplicate transfer; late incident and credit; S-12 incident opened and resolved |

---

## Change log

| Date | Change |
|---|---|
| 8 Oct 2026 | First version: system map, seven journeys, 10 cross-module conflicts (CF-01–CF-10), 20 broken hand-offs (HO-01–HO-20) |
| 8 Oct 2026 | Integration round 1 (`35`): every CF, HO and Q-32 row marked with its resolution; A2 follows `wind_down_billing` (R-104); test IDs `e2e.j<n>_…` and `e2e.handoff_<nn>` (R-146) |
