# 01 · System overview

*Principal architecture · 8 October 2026 · Status: baseline v1, amended by integration round 1 (`35_integration_resolutions.md`) · Owner: founder (architecture) · Reads with: `00_conventions.md`, `03_domain_model.md`, `02_stack_and_services.md`*

This document says what the Pantheons AI platform is, what it must be good at, what limits it, who uses it, and how it splits into containers. It does not choose vendors: where a box below says "provider", `02_stack_and_services.md` names it and records the free-tier limit and the paid-upgrade trigger.

Sources: product blueprint (`design_research/blueprint/00`–`09`, 189 page IDs), playbook commitments C1–C22 and lexicon (`competitor_research/Positioning and messaging playbook.md` §3.4, §5, §7.1), decision register D-01–D-83 (`blueprint/09_decision_register.md`), and `CLAUDE.md`.

---

## 1. Purpose and scope

### 1.1 Purpose

Pantheons AI supplies **expert judgment for AI**: vetted practitioners (physicians, lawyers, engineers, scientists, linguists…) produce verdicts, preference rankings, rubric (Standard) grades and reference responses for AI labs. The product competes on **trust**, so the system's job is not only to move work and money, but to make the platform's promises *mechanically true and checkable*:

| Promise | What the system must do |
|---|---|
| Good Standing (C2, C4, C5) | No ending without notice or wind-down pay; no restriction without written reasons, evidence and an independent human review; no account closed with pay owed; disputed pay held aside, not lost |
| Whole-Time Pay (C1) | Every required minute (qualification, training, calibration, overrun up to a cap) becomes a pay line |
| Rate Lock and Rule Lock (C3) | No code path can lower a locked rate; Standards changes carry notice, reason and grace, and work is judged against the version it started on |
| Peer Review (C10) | Field-qualified Referees; every review can be challenged and is decided by a second, uninvolved Referee |
| The Open Ledger (C6) | Every published number comes from one versioned metric definition, frozen and hashed each quarter |
| The Practice Record (C11) | A verifiable, NDA-safe, portable record with verify codes |
| Output, not keystrokes (C9) | Work log counts focused time on an open brief; no screen, webcam, audio or keystroke capture |
| Independent and secure (C15, C16) | Per-lab data segregation, least-privilege staff access visible to the lab, pseudonymous practitioners by default |

### 1.2 Scope of this architecture

In scope: every surface in the blueprint sitemap (189 pages) across six shells, the data and processes behind them, and the integrations they need.

| Shell | Host (placeholder `company.com` → `pantheonsai.com`) | Page IDs | MVP / v1 / v2 |
|---|---|---|---|
| Marketing site | `pantheonsai.com` | M-01–M-24, M-30–M-44, S-06, S-11, S-13–S-23 | 22 / 15 / 2 (M) |
| Practitioner app | `app.pantheonsai.com` | E-01–E-56, S-01–S-05, S-10 | 42 / 13 / 1 |
| Workspace | `app.pantheonsai.com/w/…` | W-01–W-08, S-09 | 7 / 1 / 0 |
| Lab portal | `labs.pantheonsai.com` | L-01–L-26 | 16 / 8 / 2 |
| Ops console | `ops.pantheonsai.com` | A-01–A-30 | 24 / 5 / 1 |
| Public Practice Record | `pantheonsai.com/r/<handle>`, `/r/verify/:code` | candidates under D-66 | v1 |
| Status page | `status.pantheonsai.com` | S-12 | v1 |
| Email and notifications | `mail.pantheonsai.com` sender | S-24–S-30 | MVP/v1 |

Release phasing follows the blueprint: **MVP** = recruit, qualify, run, pay and wind down one paid engagement with one lab, and say C1–C5 truthfully; **v1** = 10+ concurrent engagements and the first published Open Ledger; **v2** = scale, self-serve, network effects (`01_recommendation_and_architecture.md` §2.1). The phased build plan is `90_roadmap.md`.

Out of scope for now: native mobile apps (D-81; PWA first), client-hosted "Isolated" security tier (L-02 step 6), model training or hosting, a marketplace where labs pick individuals (C20, L-08 gated by D-78).

---

## 2. Architecture principles

Each principle traces to a product principle in `CLAUDE.md`, a design principle (P1–P8, blueprint `01` §3.1) or a commitment.

| # | Principle | Derived from | What it forces in the design |
|---|---|---|---|
| AP1 | **Commitments are code.** Every commitment has an owner, an enforcing control that cannot be bypassed in UI *or* API, an automated test proving the control exists, and a Ledger metric | Playbook §3.4; A-27; CLAUDE.md principle 1 | Hard controls live in the domain layer and, for money and Standing, also in database constraints/triggers. Public copy that states a commitment is gated by the Commitment Register status (A-27) |
| AP2 | **Append-only for pay, Standing and staff decisions.** Never update or delete those records; a correction is a new record that points to the one it corrects | CLAUDE.md principle 2; A-02 §0.2 | Ledger tables have no UPDATE/DELETE grants or policies, plus a mutation-blocking trigger. Balances and statuses are projections |
| AP3 | **Every consequential action writes a Decision Record (DR)** in the same transaction: actor, reason code, reasoning, evidence, review route, practitioner-visible snapshot | Ops §0.2; C4, C8, C10 | One `RecordDecision` primitive used by every module; DRs hash-chained per day and anchored externally |
| AP4 | **No automated adverse decisions.** Rules and models create *signals*; a named human decides. AI output is labelled and sourced | C4, C8, C16; A-03, A-21 | No code path from a rule or model to a restriction, decline, deduction or level change without a human actor on the DR. One exception: a protective lock on confirmed account takeover, reviewed within 1 business day (A-21) |
| AP5 | **Pseudonymous by default, least privilege, segregated per lab.** | CLAUDE.md principle 4; C15, C16; A-29 | Lab-facing read models carry pseudonyms only; PII in a small number of tables; staff access by time-bound grants scoped to client and field; every PII reveal logged with purpose and mirrored to the lab's audit log |
| AP6 | **Output, not keystrokes.** Collect the minimum telemetry needed to pay fairly | CLAUDE.md principle 3; C9, C20; W §0.4 | The Work log records only open/focus/pause/hold/submit events. No screenshots, webcam, audio, keystroke or pointer capture, ever, for routine work. No per-person time in lab views (D-07) |
| AP7 | **A number is a promise.** One definition per figure, computed reproducibly, with n, method and as-of time | P3; C6; A-26 | All public and lab-facing figures render from Open Ledger metric definitions; no hand-typed statistics anywhere in UI or content (CLAUDE.md principle 5) |
| AP8 | **Renders without faith.** Facts are server-rendered and work with JavaScript off; emails point to an in-app page rendered from the same query | P7; S-24 | Server Components for reads, Server Actions with progressive-enhancement forms for writes; email facts boxes reuse the page's query |
| AP9 | **Modular monolith, explicit boundaries.** One deployable, 17 bounded contexts, each with its own schema, public API and events | Settled direction | Cross-module calls only through a module's public surface or its domain events via the transactional outbox; no cross-schema writes; lint-enforced |
| AP10 | **Free tier first, portable by design.** Every external provider sits behind a port (interface) with one adapter | Zero budget; CLAUDE.md | Swapping email, IDV, payouts, job runner or analytics is an adapter change; quotas monitored with upgrade triggers in `02` |
| AP11 | **Fail closed on promises.** When a precondition for keeping a promise is unknown, the system refuses the action rather than guessing | A-05, A-10, A-17, A-22 | No forecast → intake "waitlist only"; wind-down calculation fails → notice not sent; evidence missing → restriction blocked; Work log mismatch → pay run approval blocked |
| AP12 | **Labs direct the work, not the people.** | C20; L §0.4 rule 2 | No lab-facing control assigns, ranks-to-remove or messages an individual practitioner; feedback routes through Referees |
| AP13 | **Honest state everywhere.** Every async or derived value carries an as-of time; every SLA has a visible clock; breaches are recorded, never silenced | P3, P5; Ops §0.4 | SLA clock service with pause reasons as DRs; stale-data banners; no infinite spinners |
| AP14 | **Evolvable, not speculative.** Build MVP depth on MVP pages only, but shape tables, events and IDs so v1/v2 add rows and modules, not rewrites | 132 MVP pages, solo founder | Versioned entities (Standards, SOW, templates, rate methods, metric definitions) from day one; feature flags for v1 surfaces |

---

## 3. Quality attributes and targets

Targets apply from MVP launch unless marked. "Measured by" names the control or job that proves it. Cross-cutting detail lives in `30_security_privacy_compliance.md`, `31_audit_ledger_events_jobs.md`, `33_observability_testing_devops.md` and `34_data_lifecycle_analytics.md`.

### 3.1 Security

| Attribute | Target | Measured by |
|---|---|---|
| Row-level security | 100% of tables have RLS enabled and at least one explicit policy; a table with RLS off fails CI | Migration linter in CI (`33`) |
| Authentication | Passwordless (email link or 6-digit code), Google OAuth, passkeys (v1); no SMS for authentication (D-12 recommendation) | Auth config review |
| MFA | `iam.lab_access_policies.requires_mfa` covers 100% of staff roles; lab roles `lab_admin`, `lab_signer`, `lab_security_reviewer`, `lab_project_manager`, `lab_engineer`, `lab_researcher`, `lab_auditor`; `lab_guest` only when granted `content:read`; `lab_finance` nudged, not required. Practitioners: required on Restricted-tier engagements and for Referees; nudged otherwise. Every role that can read tenant content needs MFA; D-12 may widen this, never narrow it (per `35` R-080, ADR-0011) | Access review job (monthly) |
| Staff access | 100% of grants time-bound (default 90 days), client- and field-scoped; quarterly access review completed on time | A-29 report |
| Secrets | 0 secrets in the repository; secret scanning on every push | CI secret scan |
| Supply chain | Lockfile pinned; SBOM generated per release and downloadable from L-20 | Release pipeline |
| Vulnerability response | Critical: fix or mitigate ≤ 72 h; high ≤ 14 days | Dependency alerts log |
| Breach notification | Practitioners notified within `C15.breach_notice_hours` and labs within `C16.lab_breach_notice_hours` (never longer than a signed DPA); supervisory authority within `platform.breach_authority_notice_hours` (72, statutory default). Tracked by clocks `SLA-BREACH-NOTICE` and `SLA-BREACH-AUTHORITY`, with a `platform.breach_assessments` record per `personal_data_breach` incident; notices sent through 22. Window values are a legal decision (D-84) (per `35` R-131, ADR-0019) | Incident runbook (`30` §12); breach clocks |
| Tenant isolation | 0 cross-tenant reads in automated RLS tests (every tenant table has a "foreign tenant cannot read" test) | RLS test suite |

### 3.2 Auditability

| Attribute | Target | Measured by |
|---|---|---|
| Decision coverage | 100% of consequential actions (Ops §0.2 definition) write a DR in the same transaction | Command wrapper + contract tests per command |
| Tamper evidence | DR chain verified daily; daily root hash anchored to an external timestamping service within 24 h; 0 unexplained mismatches | `standing.verify_chain` job (`31`) |
| Pay reproducibility | 100% of published statements re-derivable from pay lines; nightly reconciliation of Work log totals vs pay lines | 17's reconciliation jobs `pay.reconcile_ledger_integrity`, `pay.reconcile_subledger`, `pay.reconcile_work_log`, `pay.rederive_statements` (per `35` R-142) |
| Access logging | 100% of PII reveals, exports and staff views of client data logged with purpose; L-19 rows are committed in the same transaction as the action, so they are visible immediately; daily rollups are fresh within 1 hour (per `35` R-142) | `platform.rollup_audit_daily` freshness |
| Practitioner-visible snapshot | 100% of notices store the exact rendered text and template version sent | DR schema constraint |
| Ledger freeze | Each quarter's published figures match the frozen snapshot hash | A-26 freeze check |

### 3.3 Privacy

| Attribute | Target | Measured by |
|---|---|---|
| Pseudonymity | 0 direct identifiers (name, email, photo, country of residence) in lab-facing read models or API responses by default | Contract tests on lab read models |
| Small-n suppression | Lab views suppress cells with n < 5 (L-08, L-12, L-18); public Ledger suppresses n < 30 (M-20) | Shared suppression helper + tests |
| Minimum PII | PII stored only in the tables listed in `30`; payout and tax identifiers held by the provider as tokens, never raw bank numbers in our database | Schema review |
| Retention | Each data category has a retention period (D-08); deletions executed ≤ 7 days after due, each with a deletion receipt | Retention job report |
| Data subject requests | Export ready ≤ 48 h (E-49 promise); statutory requests tracked with SLA clocks | `iam.data_export` job; Support SLA |
| Tracking | No third-party ad trackers, no session replay on any surface; first-party, consent-gated analytics, cookieless where possible (D-22) | CSP report-only audit; page review |
| Screening data | Never shown to labs, never used for training (C15, L-09) | RLS + absence from lab read models |

### 3.4 Availability and resilience

| Attribute | Target | Notes |
|---|---|---|
| App and API availability | 99.5% monthly (measured, best effort) | Free tiers carry no provider SLA; this is an internal objective, not a public promise |
| Marketing pages | 99.9% monthly via CDN cache and static fallback | Ledger figures fall back to the last published snapshot (M §0.4) |
| Workspace data loss | 0 lost verdicts; client-side draft loss ≤ 1 field (per-answer autosave, IndexedDB mirror) | W §0.5 |
| Work log integrity | 0 lost time on our outages; automatic credit for our outages (D-35 recommendation) | W-01, S-09, S-10 |
| Pay runs | 100% of runs sent on the published date (C5); if the job runner fails, the manual runbook still sends the same day | A-16; `33` runbook |
| Backups | RPO ≤ 24 h, RTO ≤ 8 h, monthly restore test | Nightly logical dump to separate storage (assumption: free-tier database plan has no usable backups; see §5) |
| Degradation | Each lab or practitioner page module fails independently and shows "unavailable since hh:mm" | Per-section error boundaries |

### 3.5 Performance

| Attribute | Target |
|---|---|
| Marketing pages | LCP p75 ≤ 2.0 s on a 4G profile; CLS < 0.1; INP p75 ≤ 200 ms; ≤ 150 KB JS on content pages |
| App reads (server time) | p95 ≤ 500 ms; p99 ≤ 1.5 s |
| Workspace | Brief open p75 ≤ 1.5 s; autosave round trip p95 ≤ 300 ms; no main-thread work > 50 ms during typing |
| Lab dashboards | p95 ≤ 2 s using precomputed quality snapshots (L-11 "updated 2 h ago" pattern) |
| JS off | Every MVP read page renders its facts; every MVP form posts without JS |
| Email | Transactional email accepted by provider ≤ 60 s after the triggering event (p95) |

### 3.6 Cost

| Attribute | Target |
|---|---|
| Fixed infrastructure at MVP | **$0/month** (free tiers and generous trials only), plus the domain registration |
| Variable costs | Per-transaction provider fees (identity verification, payout rails, registry lookups) are budgeted per practitioner and approved before launch; none is incurred before a practitioner reaches the step that needs it |
| Quota headroom | Every free-tier quota (DB size, storage, MAU, emails/day, job runs, function invocations) is metered; at 70% of any quota the paid-upgrade trigger in `02` fires an ops alert |
| Upgrade discipline | No paid service without a recorded trigger in `02_stack_and_services.md` and an ADR in `docs/decisions/` |

### 3.7 Maintainability and accessibility

| Attribute | Target |
|---|---|
| Module boundaries | 0 imports of another module's internals (lint rule); 0 cross-schema writes (DB grants) |
| Tests | Money, Standing and RLS code: ≥ 90% branch coverage; every commitment control has a named test referenced from A-27 |
| Migrations | 100% of schema changes are versioned migrations, reviewed, reversible where possible |
| Accessibility | WCAG 2.2 AA on every page (blueprint baseline); text contrast ≥ 4.5:1 including meta |
| Copy | Banned-word lint (playbook §5.2) on UI strings and templates in CI; 0 violations |

---

## 4. Constraints

| # | Constraint | Consequence for the architecture |
|---|---|---|
| K1 | **One founder plus Claude.** No ops team, no on-call rota at launch | One deployable and one database; managed services only; boring technology; runbooks for every irreversible operation (pay runs, Ledger freeze); every job idempotent and safely re-runnable |
| K2 | **Zero budget: free tiers and generous trials first**, with a recorded paid-upgrade trigger for each service | Ports and adapters (AP10); quota metering; vendor choices in `02`. Some blueprint features are paid on most vendors (SAML SSO, SCIM, SIEM streaming, PITR backups) and are scheduled behind triggers |
| K3 | **Settled stack:** TypeScript strict everywhere; PostgreSQL on Supabase (Postgres, Auth, Storage, Realtime, RLS) as the system of record; Next.js App Router; modular monolith; append-only ledgers; transactional outbox; free-tier job runner; email via Resend | Not relitigated here. Hosting, CDN, job runner, IDV, payouts, analytics and error monitoring are chosen in `02` |
| K4 | **Separation of duties needs more than one human.** C4 requires a reviewer "not involved in the original decision"; Ops §0.5 requires two-person approval for restrictions, holds, fraud findings, pay runs, standards publishes and early endings | **Flagged blocker for claiming C4/C5 publicly.** The system supports external reviewer and approver accounts (contracted independent reviewer, advisory Panel Lead) with scoped access. A-27 cannot mark C4 or C5 claimable until at least two eligible humans exist per two-person control. Until then the gated copy renders its pre-live variant (D-73). Resolved by `35` R-087: external contracted people get staff accounts (`iam.staff_members.is_external = true`, scoped grants, MFA): one `appeals_reviewer`, one `finance_approver` (fractional bookkeeper), one QA/Standards approver, and an Advocate when C4 is claimed; `ops.signoff_min_distinct_people = 2` |
| K5 | **Jurisdictions and contracting model are undecided** (D-02, C20) | Eligibility, contracting entity, tax forms and pay rails are data (per-jurisdiction configuration), not code branches |
| K6 | **Many MVP-blocking business decisions are open** (43 blocking rows in `09`) | Every N value (SLA days, notice days, grace periods, caps, thresholds) is a versioned configuration parameter with an owner, read at runtime and shown in UI from the same source (Ops §0.4, A-27) |
| K7 | **English only at v1** | i18n-ready message catalogues from day one; glossary-locked terms; no locale ships without human-reviewed C2/C4/C5 templates (D-58) |
| K8 | **No worker spyware; SSR; JS-off support** | Constrains workspace telemetry, analytics tooling and front-end architecture (AP6, AP8) |
| K9 | **Free database tier behaviour** (confirmed in `02` §2): 500 MB, no automatic backups, no point-in-time recovery, pausing after a week of inactivity | Own nightly backups from day one; production database moves to a paid tier at the first signed SOW (proposed trigger, recorded in `02`) |
| K10 | **Hosting terms** (confirmed in `02` §2): some free hosting tiers forbid commercial use, and some free compute tiers are too small for server rendering | `02` picks a host that permits commercial traffic and records the small fixed launch cost it implies |

---

## 5. Actors

### 5.1 Human actors

| Actor | Sub-roles | Primary surfaces | Notes |
|---|---|---|---|
| **Visitor** | Prospective practitioner, lab buyer, journalist, researcher, sceptic | Marketing site, Open Ledger, legal pages | Unauthenticated; consent-gated first-party analytics only |
| **Practitioner** | Applicant (pre-admission) · Practitioner · Senior Practitioner · **Referee** · **Standards Author** · **Panel Lead** (C18 ladder) | Practitioner app, Workspace | Global (not tenant-scoped). Level gates capabilities: Referees review in qualified fields (W-05, E-45); second Referees decide challenges (A-14); Standards Authors draft Standards (E-46, v2); Panel Leads sign reference letters (E-37) and may decide applications in their field |
| **Record verifier** | Employer, licensing body, anyone with a link | Public Practice Record, verify page | Unauthenticated, read-only, rate-limited |
| **Lab user** | Admin · Project manager · Researcher (content access) · Engineer (API, deliveries) · Security reviewer (audit, no content) · Finance (billing, no content) · Signer (SOW) · Guest (single project, time-limited) · Auditor (v1, D-07) | Lab portal, lab API | Tenant-scoped to one or more lab organisations (L-21) |
| **Ops staff** | Vetting reviewer (field-qualified) · Verification officer · Supply ops · Delivery lead · QA lead · Finance ops (preparer) · Finance approver · T&S investigator · T&S lead · Welfare lead · Independent appeal reviewer · Appeals lead · Data owner · Comms editor · Legal approver · Security admin · Support agent · Practitioner Advocate (D-49) · Content designer | Ops console | Cloudflare Access with verified JWT plus TOTP at MVP (IdP at the first hire, R-083), MFA mandatory, time-bound scoped grants (A-29). At launch one person may hold several roles, but conflict checks still exclude them per case (K4) |
| **External reviewer / approver** | Contracted independent appeal reviewer; external auditor (C6, year two) | Ops console (scoped) | Exists so C4's independence and the two-person rule can be met by a small team |

### 5.2 System actors

| Actor | Responsibility |
|---|---|
| Scheduler | Fires time-based jobs: pay cycle close, pay run preparation, SLA clock ticks, reservation expiry, notice reminders, retention, Ledger computation, chain anchoring |
| Outbox relay | Delivers committed domain events to in-process consumers and external webhooks, at least once |
| Rule engine | Produces *signals* only (T&S, authenticity, SLA risk, capacity); never a decision (AP4) |
| Computation jobs | Agreement (κ), Ledger metrics, forecasts, datasheets, statements, PDFs |
| Retention executor | Deletes or redacts data at the end of its retention period and writes deletion receipts |

Every system action records `actor.kind = 'system'` with the job name and rule version; where a rule proposes and a human confirms, both appear on the DR (Ops §0.2).

### 5.3 External systems

| External system | Used for | Vendor decided in |
|---|---|---|
| Identity provider for our users | Email link/code, Google OAuth, MFA, passkeys | Settled: Supabase Auth |
| Lab identity providers | SAML/OIDC SSO, SCIM provisioning for lab users (L-21) | Lab-owned; our side in `02` (paid trigger) |
| Email delivery | Transactional email (S-24–S-28, S-30) | Settled: Resend |
| SMS / WhatsApp / push | Phone verification and optional alerts (E-09, S-29, v1) | `02` |
| Identity verification provider | Document + liveness check with stated biometric retention (E-06) | `02` (D-43) |
| Credential registries | Licence and bar lookups; manual lookups captured as evidence (A-04) | Per field and country (D-42) |
| Background check provider | Client-required checks (E-10, v1) | `02` (D-20, D-43) |
| Payouts provider(s) | Rails per country, payout tokens, tax forms (E-33, A-16) | `02` (D-29) |
| Lab payment collection | Invoices and card/ACH payment (L-22) | `02` |
| E-signature | Typed signature in-house at MVP; provider optional (E-18, L-03) | `02` (D-43) |
| Document parsing | CV import with a no-training contract (E-02, C15) | `02` |
| LLM provider (optional) | Labelled AI-assist summaries for staff (A-03) and labelled support answers (E-53); never decides | `02` |
| Job runner | Background and scheduled jobs | `02` (settled: a free-tier runner) |
| Analytics | First-party, consent-gated product analytics | `02` |
| Error monitoring | Exceptions, performance traces, with PII scrubbing | `02` |
| CDN / DNS / hosting | Edge caching, TLS, DNS for five hosts | `02` |
| Status page | S-12 incident and pay-run status | `02` |
| Timestamping service | External anchor for the daily DR chain root | `02` |
| Lab storage and receivers | Client buckets (S3/GCS/Azure), webhook endpoints, SIEM streaming (L-15, L-17, L-19) | Lab-owned |
| Counselling provider | Protected Assignments support (E-56, A-23, v1) | Ops procurement (D-54) |
| Calendar booking | Scoping calls (M-43), diligence calls | `02` |

---

## 6. C4 level 1: system context

```mermaid
flowchart TB
  subgraph people["People"]
    V["Visitor<br/>practitioner prospect · lab buyer · press"]
    P["Practitioner<br/>applicant · Referee · Standards Author · Panel Lead"]
    L["Lab user<br/>PM · researcher · engineer · security · finance · signer"]
    S["Ops staff<br/>vetting · delivery · QA · finance · trust and safety · appeals · support · admin"]
    X["External reviewer or auditor"]
    RV["Record verifier<br/>employer · licensing body"]
  end

  SYS["Pantheons AI platform<br/>marketing site · practitioner app · workspace<br/>lab portal · ops console · API · data"]

  subgraph ext["External systems · vendors named in 02_stack_and_services.md"]
    AUTH["Auth and MFA<br/>Supabase Auth"]
    LIDP["Lab identity providers<br/>SAML · OIDC · SCIM"]
    MAIL["Email delivery<br/>Resend"]
    MSG["SMS · WhatsApp · push provider"]
    IDV["Identity verification provider"]
    REG["Credential registries"]
    BGC["Background check provider"]
    PAYP["Payouts provider<br/>rails · tax forms"]
    BILL["Lab payment collection"]
    LLM["LLM provider · optional"]
    TSA["Timestamping service"]
    LABSYS["Lab systems<br/>buckets · webhooks · SIEM"]
    OBS["Analytics · error monitoring · status page"]
  end

  V -->|"reads public pages, Open Ledger, legal; applies; scopes a project"| SYS
  P -->|"applies, qualifies, works briefs, reviews, gets paid, manages Standing and Record"| SYS
  L -->|"scopes projects, signs SOWs, sets Standards, inspects quality, receives deliveries"| SYS
  S -->|"vets, staffs, runs QA, pays, decides cases and appeals, governs commitments"| SYS
  X -->|"decides appeals or audits Ledger and decisions, scoped access"| SYS
  RV -->|"verifies Record entries and letters"| SYS

  SYS --> AUTH
  SYS <-->|"SSO assertions, provisioning"| LIDP
  SYS -->|"transactional email"| MAIL
  SYS -->|"codes, alerts"| MSG
  SYS <-->|"verification sessions, results by webhook"| IDV
  SYS -->|"licence lookups"| REG
  SYS <-->|"checks, results"| BGC
  SYS <-->|"payout instructions, status webhooks, tax forms"| PAYP
  SYS <-->|"invoices, payment status"| BILL
  SYS -->|"summaries, labelled drafts"| LLM
  SYS -->|"daily DR chain root"| TSA
  SYS <-->|"item import, deliveries, webhooks, audit stream"| LABSYS
  SYS -->|"events, errors, incidents"| OBS
```

---

## 7. C4 level 2: containers

### 7.1 Container diagram

```mermaid
flowchart TB
  subgraph users["Users"]
    U1["Visitors"]
    U2["Practitioners and Referees"]
    U3["Lab users and lab pipelines"]
    U4["Ops staff"]
  end

  CDN["CDN · DNS · TLS<br/>provider in 02"]

  subgraph web["Next.js web application · one deployable, host-routed · TypeScript"]
    MKT["Marketing site<br/>pantheonsai.com<br/>SSR + ISR · JS-off safe"]
    APP["Practitioner app<br/>app.pantheonsai.com"]
    WS["Workspace<br/>app.pantheonsai.com/w<br/>autosave · Work log meter · IndexedDB mirror"]
    LAB["Lab portal<br/>labs.pantheonsai.com"]
    OPS["Ops console<br/>ops.pantheonsai.com<br/>Cloudflare Access plus TOTP"]
    API["API layer<br/>Server Actions · Route Handlers<br/>/api/v1 lab API · /api/webhooks · /api/jobs"]
    CORE["Domain modules · modular monolith<br/>17 bounded contexts<br/>commands · queries · outbox writer"]
  end

  subgraph supa["Supabase · system of record"]
    PG[("PostgreSQL<br/>schema per module · RLS on every table<br/>append-only ledgers · outbox · audit log")]
    AUTHS["Supabase Auth<br/>email link and code · Google · MFA · passkeys<br/>SAML SSO behind paid trigger"]
    STO[("Supabase Storage<br/>tenant-prefixed buckets<br/>CVs · evidence · item content · deliveries · PDFs")]
    RT["Supabase Realtime<br/>in-app notifications · presence"]
  end

  JOBS["Job runner · provider in 02<br/>outbox relay · schedules · long jobs"]
  MAIL["Email · Resend"]
  IDV["Identity verification provider"]
  PAYP["Payouts provider"]
  AN["Analytics · first-party"]
  ERR["Error monitoring"]
  TSA["Timestamping service"]
  LABX["Lab buckets · webhook receivers · SIEM"]

  U1 --> CDN
  U2 --> CDN
  U3 --> CDN
  U4 --> CDN
  CDN --> MKT
  CDN --> APP
  CDN --> WS
  CDN --> LAB
  CDN --> OPS
  CDN --> API

  MKT --> CORE
  APP --> CORE
  WS --> CORE
  LAB --> CORE
  OPS --> CORE
  API --> CORE

  CORE -->|"SQL in actor-bound transactions"| PG
  CORE -->|"signed URLs"| STO
  APP --> AUTHS
  WS --> AUTHS
  LAB --> AUTHS
  OPS --> AUTHS
  CORE -->|"broadcast"| RT
  APP -.->|"subscribe"| RT
  WS -.->|"subscribe"| RT

  JOBS -->|"signed calls to /api/jobs"| API
  CORE -->|"enqueue"| JOBS
  CORE -->|"send"| MAIL
  CORE <-->|"sessions, webhooks"| IDV
  CORE <-->|"payouts, webhooks"| PAYP
  CORE -->|"events"| AN
  web -->|"errors, traces"| ERR
  JOBS -->|"daily root"| TSA
  CORE <-->|"deliveries, webhooks, audit stream"| LABX
```

### 7.2 Container responsibilities

| Container | Responsibility | Key rules |
|---|---|---|
| **Marketing site** | M-pages, legal hub (S-13–S-23), public Ledger (M-20, M-21), public engagement listings (M-04, M-05), public Practice Record and verify pages | Statically generated or ISR with short revalidation; every figure from the Ledger with as-of date; commitment copy gated by A-27 status; works with JS off |
| **Practitioner app** | E-pages, auth (S-01–S-05), notifications | Server Components; forms are Server Actions with progressive enhancement; restricted accounts use the limited-access shell (D-04, D-66) |
| **Workspace** | W-01–W-08, qualification briefs (E-12) | Desktop-first focus mode; per-answer autosave through a Route Handler; Work log events only (W §0.4); offline queue in IndexedDB (S-09) |
| **Lab portal** | L-pages | Tenant-scoped; pseudonymous practitioner data; every figure inspectable to items (L-11 → L-13); exports logged (L-19) |
| **Ops console** | A-pages | Staff-only host (edge middleware rejects non-staff sessions); compact density; preview sheet and DR on every consequential action; PII masked by default with logged reveal |
| **API layer** | Server Actions (in-app mutations); Route Handlers for the lab API (`/api/v1`, API keys, v1), inbound provider webhooks (`/api/webhooks/:provider`), job callbacks (`/api/jobs/:job`), autosave, downloads | Conventions in `00_conventions.md` §10 |
| **Domain modules** | The 17 bounded contexts of `03_domain_model.md` | Each owns a Postgres schema; public API = commands, queries, events; writes its events to the outbox in the same transaction |
| **PostgreSQL** | System of record for all modules, outbox, audit log, DR chain, SLA clocks, Ledger snapshots | RLS everywhere; append-only enforcement by grants + triggers; schema per module |
| **Supabase Auth** | Identity for practitioners, lab users and staff | Custom access-token claims carry actor kind and IDs only; memberships and grants are read from tables (never trusted from stale tokens) |
| **Supabase Storage** | Binary objects | Private buckets only, except public marketing assets; paths prefixed by tenant and module; access by short-lived signed URLs issued after an RLS-checked query |
| **Supabase Realtime** | Push of in-app notifications, autosave conflict signals, live queue counts | Never the only channel for a fact; the page re-reads on reconnect |
| **Job runner** | Outbox relay, scheduled jobs, long-running jobs (PDF, exports, datasheets, metric computation) | Every job idempotent, re-runnable, with a run record; jobs call back into the app through signed `/api/jobs` endpoints so all logic stays in the monolith |

### 7.3 Module-to-container placement

All 17 domain modules (`10`–`26`) run inside the single web deployable and share one Postgres database, isolated by schema and grants. Extraction path (v2+): a module that needs independent scaling (most likely Work Execution autosave or Open Ledger computation) can move to its own service because it already communicates only through its public API and outbox events.

```mermaid
flowchart LR
  subgraph surfaces["Surfaces"]
    MKT["Marketing"]
    APP["Practitioner app"]
    WS["Workspace"]
    LAB["Lab portal"]
    OPS["Ops console"]
  end
  subgraph modules["Domain modules"]
    IAM["10 Identity and Access"]
    PRF["11 Practitioner Profile and Credentials"]
    VET["12 Vetting and Qualification"]
    LBS["13 Lab Accounts and Engagements"]
    STF["14 Panels, Matching and Staffing"]
    WRK["15 Work Execution"]
    QUA["16 Quality"]
    PAY["17 Pay and Payouts"]
    STD["18 Standing and Appeals"]
    REC["19 Practice Record and Levels"]
    LED["20 Open Ledger"]
    DLV["21 Delivery and Datasets"]
    COM["22 Communications"]
    CNT["23 Content and Benchmarks"]
    SUP["24 Support"]
    OTS["25 Ops, Trust and Safety"]
    PLT["26 Platform"]
  end
  MKT --> CNT
  MKT --> LED
  MKT --> LBS
  MKT --> STF
  APP --> PRF
  APP --> VET
  APP --> STF
  APP --> PAY
  APP --> STD
  APP --> REC
  APP --> SUP
  APP --> COM
  WS --> WRK
  WS --> QUA
  LAB --> LBS
  LAB --> QUA
  LAB --> DLV
  LAB --> IAM
  OPS --> VET
  OPS --> STF
  OPS --> QUA
  OPS --> PAY
  OPS --> STD
  OPS --> OTS
  OPS --> LED
```

---

## 8. Cross-cutting runtime flows (summary)

Detailed sequences live in module docs and `32_end_to_end_journeys.md`. The flows every module must respect:

1. **Command path.** Request → authenticate (Supabase session) → resolve actor (practitioner, lab member, staff, system) → open an actor-bound transaction (RLS claims set) → module command validates input and invariants → writes state + DR (if consequential) + outbox event(s) → commit → response renders from a fresh query. No external call happens inside the transaction; outbound effects are driven by outbox events.
2. **Event path.** Outbox relay (job runner) reads committed events in order per aggregate → invokes registered consumers (other modules' handlers, Communications, webhooks) → each consumer records the event ID as processed (idempotent inbox).
3. **Notification path.** Domain event → Communications chooses template version + channels from preferences → renders facts from the same query as the target page → sends → stores the rendered snapshot (for Standing and pay messages, also on the DR).
4. **Provider webhook path.** `/api/webhooks/:provider` verifies the signature → stores the raw payload (append-only) → enqueues processing → an anticorruption layer maps it to a module command.
5. **Schedule path.** Scheduler → `/api/jobs/:job` with a signed token → job runs as `system` actor through module commands, never with raw SQL that bypasses domain rules.

---

## 9. Open issues raised by this document

| # | Issue | Refs | Proposed handling |
|---|---|---|---|
| OI-1 | Separation of duties with one founder (K4) blocks honest C4/C5 claims | C4, C5, D-73, A-24, Ops §0.5 | **Resolved by `35` R-087.** External contracted staff accounts (`iam.staff_members.is_external = true`): one `appeals_reviewer`, one `finance_approver`, one QA/Standards approver, an Advocate when C4 is claimed; `ops.signoff_min_distinct_people = 2`. A-27 keeps each affected commitment `not_claimable` (copy pre-live) until two eligible humans exist for every two-person rule it depends on; D-73 owns which commitments go live |
| OI-2 | SAML SSO for labs is MVP in L-21 but not on the free auth tier | L-21, D-12 | MVP: email link + MFA for lab users; SSO switched on when the first lab requires it (paid trigger in `02` row 6) |
| OI-3 | Ops console "SSO-only, hardware keys" (A §0.1) on free tiers | A §0.1, D-12 | **Resolved by `35` R-083 (and R-082, ADR-0011).** MVP: Cloudflare Access (one-time PIN to an allowlisted address) in front of `ops.`, with the `Cf-Access-Jwt-Assertion` signature, audience, issuer and expiry verified by middleware and the Access email bound to the staff user, plus Supabase TOTP; hardware keys required when the second staff member joins; an IdP (Google Workspace) at the first hire |
| OI-4 | Free database tier lacks PITR and may pause | K9 | Nightly dumps from day one; paid tier at first signed SOW |
| OI-5 | Isolated security tier (client-hosted) | L-02 | Not offered until v2; the scoping wizard shows it as "on request" |
| OI-6 | Two Ledger metric ID schemes in the blueprint (`LG-*` in M §0.6, `LED-*` in A-26) | M §0.6, A-26 | **Resolved by `35` R-016.** Canonical IDs are `LG-*`; A-26 `LED-*` examples map 1:1; registry in `20` §2.3; see `03_domain_model.md` glossary |
