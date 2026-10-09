# Pantheons AI architecture

This folder is the source of truth for how the Pantheons AI platform is built. The product source of truth is the blueprint (`design_research/blueprint/`, 189 page IDs) and the playbook's commitments C1–C22 and lexicon (`competitor_research/Positioning and messaging playbook.md`). Significant choices are recorded as ADRs in `docs/decisions/` (ADR-NNNN).

**Settled direction:** TypeScript strict everywhere; PostgreSQL on Supabase (Postgres, Auth, Storage, Realtime, RLS) as the system of record, reached only from the server (ADR-0016); Next.js App Router web app on Cloudflare Workers (ADR-0001); a modular monolith of 17 bounded contexts in one pnpm/Turborepo monorepo (ADR-0026); append-only ledgers for pay, Standing and staff decisions with hash-chained Decision Records; a transactional outbox for domain events (ADR-0020); background jobs on Cloudflare Queues and Workflows driven by one cron; email via Resend. Hosting, CDN and the remaining vendors are decided in `02_stack_and_services.md`.

## How to read this set

1. `01_system_overview.md`: what the system is for, its principles, quality targets, constraints, actors, and the C4 context and container diagrams.
2. `03_domain_model.md`: the module list, context map, glossary (one name per concept), page ownership and the global ERD.
3. `00_conventions.md`: the rules every module follows (IDs, tenancy, RLS, naming, money, time, mutability, events, API, errors, i18n) and the **module document template**.
4. `35_integration_resolutions.md`: the binding decisions (R-001 to R-166) that settle every conflict found when the documents were merged. Where a document and `35` disagree, `35` wins until the document is edited.
5. The module document for the area you are working on (`10_*`–`26_*`), then the cross-cutting documents it references (`30_*`–`35_*`).
6. `02_stack_and_services.md` for vendors, free-tier limits and paid-upgrade triggers, and `90_roadmap.md` for build order.

## Document index

Status: **Complete** = written in full (baseline v1), integrated in round 1 (`35`, 8 Oct 2026) and awaiting founder sign-off where its header says "proposed". Every document in the set is complete; later changes go through the change-control rules in `00_conventions.md` §1 and are recorded in the change log below.

### Foundation

| File | Title | Description | Status |
|---|---|---|---|
| [`00_conventions.md`](00_conventions.md) | Conventions | Shared rules for IDs, multi-tenancy, roles and RLS, naming, money, time, append-only data, events and outbox, API style, errors, Decision Records, i18n, diagrams, and the module document template | Complete |
| [`01_system_overview.md`](01_system_overview.md) | System overview | Purpose and scope, architecture principles AP1–AP14, quality-attribute targets, constraints, actors, C4 level 1 and level 2 diagrams | Complete |
| [`02_stack_and_services.md`](02_stack_and_services.md) | Stack and services | Every vendor and library choice (hosting, CDN/DNS, job runner, identity verification, payouts, analytics, error monitoring, status page, timestamping), free-tier limits and the paid-upgrade trigger for each | Complete |
| [`03_domain_model.md`](03_domain_model.md) | Domain model | Bounded-context map, module responsibilities, entities, commands, queries and events, page ownership index, canonical glossary, global ERD, cross-module invariants | Complete |

### Module documents

| File | Module | Description | Status |
|---|---|---|---|
| [`10_identity_access.md`](10_identity_access.md) | 10 Identity & Access | Sign-in, MFA, sessions, lab memberships and roles, SSO, staff grants and access reviews, API keys, account closure, data export | Complete |
| [`11_practitioner_profile.md`](11_practitioner_profile.md) | 11 Practitioner Profile & Credentials | Profile and CV import, fields, credentials and primary-source verification, identity and work-authorisation checks, availability, pseudonyms, expertise taxonomy | Complete |
| [`12_vetting_qualification.md`](12_vetting_qualification.md) | 12 Vetting & Qualification | Applications and checklists, paid qualifications, screening conversations, human admission decisions with score bands, jurisdiction eligibility | Complete |
| [`13_labs_engagements.md`](13_labs_engagements.md) | 13 Lab Accounts & Engagements | Lab tenants and leads, project scoping and phases, SOWs, Standards and releases under Rule Lock, training modules, workflows, engagements and listings, notices, lab billing | Complete |
| [`14_panels_matching.md`](14_panels_matching.md) | 14 Panels, Matching & Staffing | Field panels and Work-First Intake, waitlists, panel specs, matching, offers, placements with Rate Lock, onboarding, ending notices and wind-down, referrals | Complete |
| [`15_work_execution.md`](15_work_execution.md) | 15 Work Execution | Items and queues, briefs, autosaved drafts, submissions, the Work log, time corrections, skips, problem reports, training progress | Complete |
| [`16_quality.md`](16_quality.md) | 16 Quality | Referee review and issues, rework, challenges, Referee qualification, reference verdicts, calibration, pilots, agreement metrics, item verdicts, authenticity, lab issues | Complete |
| [`17_pay_payouts.md`](17_pay_payouts.md) | 17 Pay & Payouts | Pay method and rate cards, pay lines, cycles, holds, pay queries, pay runs and payouts, statements, late compensation, payout methods and tax | Complete |
| [`18_standing_appeals.md`](18_standing_appeals.md) | 18 Standing & Appeals | Decision Records and evidence, reason codes, conflict checks, account reviews, restrictions, appeals and outcomes, Standing history and status | Complete |
| [`19_practice_record.md`](19_practice_record.md) | 19 Practice Record & Levels | Record entries and client-approved descriptions, sharing and verify codes, reference letters, level ladder and promotions | Complete |
| [`20_open_ledger.md`](20_open_ledger.md) | 20 Open Ledger | Metric definitions and versions, computation, suppression, quarterly freeze and publication, restatements, project ledgers | Complete |
| [`21_delivery_datasets.md`](21_delivery_datasets.md) | 21 Delivery & Datasets | Delivery destinations, batches, manifests and checksums, datasheets, acceptance against SOW criteria | Complete |
| [`22_communications.md`](22_communications.md) | 22 Communications | Template versions and lint, email, in-app, SMS and push messages, preferences, notification centre, outbound webhooks | Complete |
| [`23_content_benchmarks.md`](23_content_benchmarks.md) | 23 Content & Benchmarks | CMS pages and articles, legal documents, copy gating, consents, benchmarks and research, diligence library, press and document requests, Open Floor | Complete |
| [`24_support.md`](24_support.md) | 24 Support | Tickets, contact routes and human SLAs, labelled AI answers, lab account teams, Practitioner Advocate, privacy-request intake | Complete |
| [`25_ops_trust_safety.md`](25_ops_trust_safety.md) | 25 Ops, Trust & Safety | T&S signals and cases, fraud findings, protective locks, Protected Assignments welfare and exposure caps, the Commitment Register, ops queue overview, moderation | Complete |
| [`26_platform.md`](26_platform.md) | 26 Platform | Outbox and consumers, jobs, audit log, files, SLA clocks and calendars, retention, search, analytics, feature flags, config, reference data, webhook inbox | Complete |

### Cross-cutting documents

| File | Title | Description | Status |
|---|---|---|---|
| [`30_security_privacy_compliance.md`](30_security_privacy_compliance.md) | Security, privacy and compliance | Threat model, authentication and MFA policy, PII inventory and classification, encryption, staff access, tenant isolation tests, retention schedule (D-08), breach response, SOC 2 readiness mapping | Complete |
| [`31_audit_ledger_events_jobs.md`](31_audit_ledger_events_jobs.md) | Audit, ledgers, events and jobs | Decision Record chain and anchoring, audit log, merged event catalogue and consumer matrix, outbox relay, job inventory and schedules, SLA clock catalogue | Complete |
| [`32_end_to_end_journeys.md`](32_end_to_end_journeys.md) | End-to-end journeys | Cross-module sequences: apply → qualify → admit; scope → SOW → panel → pilot → production; brief → review → challenge → pay; ending with wind-down; account review → appeal → outcome; quarterly Ledger | Complete |
| [`33_observability_testing_devops.md`](33_observability_testing_devops.md) | Observability, testing and DevOps | Environments, CI checks (RLS lint, module boundaries, banned words), test strategy incl. commitment-control tests, logging and tracing, backups and restore drills, runbooks, release process | Complete |
| [`34_data_lifecycle_analytics.md`](34_data_lifecycle_analytics.md) | Data lifecycle and analytics | Retention and deletion per data category, erasure in append-only data, data export, reporting views for the Ledger, first-party analytics and consent | Complete |
| [`35_integration_resolutions.md`](35_integration_resolutions.md) | Integration resolutions | Integration round 1: 166 binding resolutions (R-001 to R-166) of every cross-module conflict, broken hand-off and open question raised by `10`–`34`, the ADRs they produced, and the edit plan applied to every document | Complete |
| [`37_implementation_patterns.md`](37_implementation_patterns.md) | Implementation patterns | The recipe every module build follows, written from the IAM and Platform reference vertical: file layout, commands, queries, events, Decision Records, subscribers, jobs, flows, the composition root, Server Actions, pages, route handlers, integration/unit/pgTAP/E2E tests, the build checklist and the gaps still open | In force |

### Plan

| File | Title | Description | Status |
|---|---|---|---|
| [`90_roadmap.md`](90_roadmap.md) | Roadmap | Build plan from an empty repository to MVP launch and beyond: milestone order and content, gates, the business decisions (D-xx) each milestone needs, and when each free tier becomes a bill; follows `35` where a module document has not caught up | Complete |
| [`91_fast_track_plan.md`](91_fast_track_plan.md) | Delivery option | Founding Beta in week 24 and public MVP in week 36 by concierge operations and a narrower first engagement; superseded in pace by `docs/working_agreement.md` (one-week build target) | Proposed |
| [`36_infrastructure_setup_plan.md`](36_infrastructure_setup_plan.md) | Infrastructure | Current vs target state of every external service, and the exact ordered API calls to configure them | Awaiting founder approval |

### Architecture decision records (`docs/decisions/`)

All ADRs are **Proposed** and become Accepted on founder sign-off. ADR-0006, 0009, 0012, 0013, 0014 and 0015 are reserved for the remaining `02` §11 topics (`35` R-156).

| ADR | Decision | Status note |
|---|---|---|
| [ADR-0001](../decisions/ADR-0001-app-hosting-cloudflare-workers-opennext.md) | Host the Next.js app on Cloudflare Workers via OpenNext; week-1 spike checklist | Amended by `35` R-157 and ADR-0016 |
| [ADR-0002](../decisions/ADR-0002-supabase-tier-plan-and-backups.md) | Supabase tier plan, off-platform backups, no keep-alive | Decision 4 superseded by ADR-0028 |
| [ADR-0003](../decisions/ADR-0003-background-jobs-outbox-cloudflare-queues-workflows.md) | Background jobs on a Postgres outbox relayed into Cloudflare Queues and Workflows | Superseded by ADR-0020 |
| [ADR-0004](../decisions/ADR-0004-practitioner-payouts-stripe-connect-global-payouts-wise.md) | Practitioner payouts through Stripe Connect, Stripe Global Payouts and Wise; tax forms in-app | Rail table is `pay.pay_rails` (`35` R-002) |
| [ADR-0005](../decisions/ADR-0005-identity-verification-didit.md) | Identity verification with Didit behind a vendor-neutral port | Amended by ADR-0025 |
| [ADR-0007](../decisions/ADR-0007-object-storage-split-and-bucket-catalogue.md) | Object storage split and bucket catalogue | `35` R-005, R-076, R-078, R-091, R-093 |
| [ADR-0008](../decisions/ADR-0008-analytics-consent-and-posthog-region.md) | Analytics, consent and PostHog EU region | `35` R-019, R-127, R-128, R-155 |
| [ADR-0010](../decisions/ADR-0010-secrets-doppler-source-of-truth.md) | Secrets: Doppler as the source of truth, one secret per purpose | Delivery amended by ADR-0031 |
| [ADR-0011](../decisions/ADR-0011-ops-console-access-mfa-and-step-up.md) | Ops console access, MFA requirements and step-up | `35` R-080 to R-084 |
| [ADR-0016](../decisions/ADR-0016-database-access-model-and-admin-keys.md) | Database access model, login roles and Supabase admin keys | Amends `00` §5.2, §5.3, §10 |
| [ADR-0017](../decisions/ADR-0017-application-layer-encryption-and-key-management.md) | Application-layer encryption and key management without a cloud KMS | Amends `00` §14 |
| [ADR-0018](../decisions/ADR-0018-signing-key-registry.md) | One Ed25519 signing-key registry for Record and artifacts | `35` R-079 |
| [ADR-0019](../decisions/ADR-0019-incident-and-breach-notification.md) | Incident and personal-data breach notification model | `35` R-064, R-131; D-84 |
| [ADR-0020](../decisions/ADR-0020-outbox-relay-jobs-and-run-records.md) | Outbox, relay, jobs and run records | Supersedes ADR-0003 |
| [ADR-0021](../decisions/ADR-0021-built-in-support-desk.md) | Built-in support desk; no third-party helpdesk at MVP | Amends `02` row 10 |
| [ADR-0022](../decisions/ADR-0022-event-registry-and-consumer-contract.md) | Event registry and consumer contract | Amends `00` §9.3 |
| [ADR-0023](../decisions/ADR-0023-retention-catalogue-erasure-and-legal-holds.md) | Retention catalogue, erasure orchestration and legal holds | Amends `00` §8 |
| [ADR-0024](../decisions/ADR-0024-conventions-amendments-integration-round-1.md) | Amendments to the conventions and domain model (integration round 1) | Amends `00`, `03` |
| [ADR-0025](../decisions/ADR-0025-identity-verification-data-minimisation.md) | Identity verification data minimisation | Amends ADR-0005 |
| [ADR-0026](../decisions/ADR-0026-monorepo-and-module-packages.md) | Monorepo and module packages | Amends `00` §2 |
| [ADR-0027](../decisions/ADR-0027-test-ids-as-evidence.md) | Test IDs as commitment evidence | `35` R-120, R-146 |
| [ADR-0028](../decisions/ADR-0028-backups-restore-drills-and-deletion-replay.md) | Backups, restore drills and deletion replay | Supersedes ADR-0002 decision 4 |
| [ADR-0029](../decisions/ADR-0029-feature-flags-in-platform.md) | Feature flags live in Platform only | Amends `02` row 16 |
| [ADR-0030](../decisions/ADR-0030-monitoring-allocation.md) | Monitoring allocation on free plans | `35` R-138, R-150 |
| [ADR-0031](../decisions/ADR-0031-secrets-delivery-without-config-syncs.md) | Secrets delivery without Doppler config syncs | Amends ADR-0010 delivery |
| [ADR-0032](../decisions/ADR-0032-release-process.md) | Release process | Amends `02` §5 |
| [ADR-0033](../decisions/ADR-0033-module-graph-check-reconciliation.md) | Module-graph check reconciliation: kernel list adds `StreamDecryptedFile` and `RemoveDocument`; test ID `platform.ids_prefixes_unique`; `(20), a/a only` mark | Amends `00` §2, §3.2 and `03` §2.6 |

## Numbering

- `00`–`09` foundation · `10`–`29` bounded-context modules (one file per module, numbered as in `03_domain_model.md` §1) · `30`–`39` cross-cutting concerns · `90`–`99` plans.
- Module numbers are stable identifiers. A new module takes the next free number (27, 28, …); a retired module keeps its number with a "retired" note.

## Contributing to this set

- Write module documents with the template in `00_conventions.md` §16 and tick its definition-of-done list.
- A new cross-module conflict goes into `_integration_notes.md` below its "resolved" line; the next integration round settles it in a document like `35`.
- Use the glossary in `03_domain_model.md` §5; add a term there before using it.
- Reference blueprint page IDs (M-, E-, W-, L-, A-, S-), decisions (D-xx) and commitments (C-xx) wherever a rule comes from them.
- Diagrams are Mermaid only (`00_conventions.md` §15).
- Record significant choices as ADRs in `docs/decisions/`.

## Change log

| Date | Change |
|---|---|
| 8 Oct 2026 | Baseline: `00`, `01`, `03`, README. Module list and numbering fixed at 10–26 with no changes from the brief; lab billing placed in 13, referrals and waitlist in 14, levels in 19 |
| 8 Oct 2026 | Module documents `10`–`26`, cross-cutting documents `30`–`34`, `02` and `90` written |
| 8 Oct 2026 | Integration round 1 (`35`): 166 resolutions applied to every document, ADR-0007, 0008, 0010, 0011 and ADR-0016 to ADR-0032 written (ADR-0003 superseded by ADR-0020; ADR-0002 decision 4 superseded by ADR-0028; ADR-0005 amended by ADR-0025); `00` and `03` amended per ADR-0016, 0017, 0020, 0022, 0023, 0024, 0026 (the change record `00` §1.2 requires); `03` §3 lists and `31` §3 event registry regenerated; decision-register rows D-84 and D-85 added. All documents marked Complete |
| 8 Oct 2026 | Integration round 3 (module-graph check, `_integration_notes.md`): the 70 errors and 25 warnings of `pnpm --filter @pantheons/arch check` resolved in the documents (reason-code families, audit-only marks, consumer rows, ordering-key payloads, provisional page IDs in the blueprint index); `00` and `03` amended per ADR-0033 |
