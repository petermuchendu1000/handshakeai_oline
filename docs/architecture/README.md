# Pantheons AI architecture

This folder is the source of truth for how the Pantheons AI platform is built. The product source of truth is the blueprint (`design_research/blueprint/`, 189 page IDs) and the playbook's commitments C1–C22 and lexicon (`competitor_research/Positioning and messaging playbook.md`). Significant choices are recorded as ADRs in `docs/decisions/` (ADR-NNNN).

**Settled direction:** TypeScript strict everywhere; PostgreSQL on Supabase (Postgres, Auth, Storage, Realtime, RLS) as the system of record; Next.js App Router web app; a modular monolith of 17 bounded contexts; append-only ledgers for pay, Standing and staff decisions with hash-chained Decision Records; a transactional outbox for domain events; background jobs on a free-tier job runner; email via Resend. Hosting, CDN and the remaining vendors are decided in `02_stack_and_services.md`.

## How to read this set

1. `01_system_overview.md`: what the system is for, its principles, quality targets, constraints, actors, and the C4 context and container diagrams.
2. `03_domain_model.md`: the module list, context map, glossary (one name per concept), page ownership and the global ERD.
3. `00_conventions.md`: the rules every module follows (IDs, tenancy, RLS, naming, money, time, mutability, events, API, errors, i18n) and the **module document template**.
4. The module document for the area you are working on (`10_*`–`26_*`), then the cross-cutting documents it references (`30_*`–`34_*`).
5. `02_stack_and_services.md` for vendors, free-tier limits and paid-upgrade triggers, and `90_roadmap.md` for build order.

## Document index

Status: **Baseline** = written and agreed as the starting point; **Planned** = placeholder, to be written using the template in `00_conventions.md` §16.

### Foundation

| File | Title | Description | Status |
|---|---|---|---|
| [`00_conventions.md`](00_conventions.md) | Conventions | Shared rules for IDs, multi-tenancy, roles and RLS, naming, money, time, append-only data, events and outbox, API style, errors, Decision Records, i18n, diagrams, and the module document template | Baseline |
| [`01_system_overview.md`](01_system_overview.md) | System overview | Purpose and scope, architecture principles AP1–AP14, quality-attribute targets, constraints, actors, C4 level 1 and level 2 diagrams | Baseline |
| [`02_stack_and_services.md`](02_stack_and_services.md) | Stack and services | Every vendor and library choice (hosting, CDN/DNS, job runner, identity verification, payouts, analytics, error monitoring, status page, timestamping), free-tier limits and the paid-upgrade trigger for each | Draft (separate author) |
| [`03_domain_model.md`](03_domain_model.md) | Domain model | Bounded-context map, module responsibilities, entities, commands, queries and events, page ownership index, canonical glossary, global ERD, cross-module invariants | Baseline |

### Module documents

| File | Module | Description | Status |
|---|---|---|---|
| [`10_identity_access.md`](10_identity_access.md) | 10 Identity & Access | Sign-in, MFA, sessions, lab memberships and roles, SSO, staff grants and access reviews, API keys, account closure, data export | Planned |
| [`11_practitioner_profile.md`](11_practitioner_profile.md) | 11 Practitioner Profile & Credentials | Profile and CV import, fields, credentials and primary-source verification, identity and work-authorisation checks, availability, pseudonyms, expertise taxonomy | Planned |
| [`12_vetting_qualification.md`](12_vetting_qualification.md) | 12 Vetting & Qualification | Applications and checklists, paid qualifications, screening conversations, human admission decisions with score bands, jurisdiction eligibility | Planned |
| [`13_labs_engagements.md`](13_labs_engagements.md) | 13 Lab Accounts & Engagements | Lab tenants and leads, project scoping and phases, SOWs, Standards and releases under Rule Lock, training modules, workflows, engagements and listings, notices, lab billing | Planned |
| [`14_panels_matching.md`](14_panels_matching.md) | 14 Panels, Matching & Staffing | Field panels and Work-First Intake, waitlists, panel specs, matching, offers, placements with Rate Lock, onboarding, ending notices and wind-down, referrals | Planned |
| [`15_work_execution.md`](15_work_execution.md) | 15 Work Execution | Items and queues, briefs, autosaved drafts, submissions, the Work log, time corrections, skips, problem reports, training progress | Planned |
| [`16_quality.md`](16_quality.md) | 16 Quality | Referee review and issues, rework, challenges, Referee qualification, reference verdicts, calibration, pilots, agreement metrics, item verdicts, authenticity, lab issues | Planned |
| [`17_pay_payouts.md`](17_pay_payouts.md) | 17 Pay & Payouts | Pay method and rate cards, pay lines, cycles, holds, pay queries, pay runs and payouts, statements, late compensation, payout methods and tax | Planned |
| [`18_standing_appeals.md`](18_standing_appeals.md) | 18 Standing & Appeals | Decision Records and evidence, reason codes, conflict checks, account reviews, restrictions, appeals and outcomes, Standing history and status | Planned |
| [`19_practice_record.md`](19_practice_record.md) | 19 Practice Record & Levels | Record entries and client-approved descriptions, sharing and verify codes, reference letters, level ladder and promotions | Planned |
| [`20_open_ledger.md`](20_open_ledger.md) | 20 Open Ledger | Metric definitions and versions, computation, suppression, quarterly freeze and publication, restatements, project ledgers | Planned |
| [`21_delivery_datasets.md`](21_delivery_datasets.md) | 21 Delivery & Datasets | Delivery destinations, batches, manifests and checksums, datasheets, acceptance against SOW criteria | Planned |
| [`22_communications.md`](22_communications.md) | 22 Communications | Template versions and lint, email, in-app, SMS and push messages, preferences, notification centre, outbound webhooks | Planned |
| [`23_content_benchmarks.md`](23_content_benchmarks.md) | 23 Content & Benchmarks | CMS pages and articles, legal documents, copy gating, consents, benchmarks and research, diligence library, press and document requests, Open Floor | Planned |
| [`24_support.md`](24_support.md) | 24 Support | Tickets, contact routes and human SLAs, labelled AI answers, lab account teams, Practitioner Advocate, privacy-request intake | Planned |
| [`25_ops_trust_safety.md`](25_ops_trust_safety.md) | 25 Ops, Trust & Safety | T&S signals and cases, fraud findings, protective locks, Protected Assignments welfare and exposure caps, the Commitment Register, ops queue overview, moderation | Planned |
| [`26_platform.md`](26_platform.md) | 26 Platform | Outbox and consumers, jobs, audit log, files, SLA clocks and calendars, retention, search, analytics, feature flags, config, reference data, webhook inbox | Planned |

### Cross-cutting documents

| File | Title | Description | Status |
|---|---|---|---|
| [`30_security_privacy_compliance.md`](30_security_privacy_compliance.md) | Security, privacy and compliance | Threat model, authentication and MFA policy, PII inventory and classification, encryption, staff access, tenant isolation tests, retention schedule (D-08), breach response, SOC 2 readiness mapping | Planned |
| [`31_audit_ledger_events_jobs.md`](31_audit_ledger_events_jobs.md) | Audit, ledgers, events and jobs | Decision Record chain and anchoring, audit log, merged event catalogue and consumer matrix, outbox relay, job inventory and schedules, SLA clock catalogue | Planned |
| [`32_end_to_end_journeys.md`](32_end_to_end_journeys.md) | End-to-end journeys | Cross-module sequences: apply → qualify → admit; scope → SOW → panel → pilot → production; brief → review → challenge → pay; ending with wind-down; account review → appeal → outcome; quarterly Ledger | Planned |
| [`33_observability_testing_devops.md`](33_observability_testing_devops.md) | Observability, testing and DevOps | Environments, CI checks (RLS lint, module boundaries, banned words), test strategy incl. commitment-control tests, logging and tracing, backups and restore drills, runbooks, release process | Planned |
| [`34_data_lifecycle_analytics.md`](34_data_lifecycle_analytics.md) | Data lifecycle and analytics | Retention and deletion per data category, erasure in append-only data, data export, reporting views for the Ledger, first-party analytics and consent | Planned |

### Plan

| File | Title | Description | Status |
|---|---|---|---|
| [`90_roadmap.md`](90_roadmap.md) | Roadmap | Build order by milestone (MVP, v1, v2), module and page sequencing, the decisions each milestone needs, and free-tier upgrade checkpoints | Planned |

## Numbering

- `00`–`09` foundation · `10`–`29` bounded-context modules (one file per module, numbered as in `03_domain_model.md` §1) · `30`–`39` cross-cutting concerns · `90`–`99` plans.
- Module numbers are stable identifiers. A new module takes the next free number (27, 28, …); a retired module keeps its number with a "retired" note.

## Contributing to this set

- Write module documents with the template in `00_conventions.md` §16 and tick its definition-of-done list.
- Use the glossary in `03_domain_model.md` §5; add a term there before using it.
- Reference blueprint page IDs (M-, E-, W-, L-, A-, S-), decisions (D-xx) and commitments (C-xx) wherever a rule comes from them.
- Diagrams are Mermaid only (`00_conventions.md` §15).
- Record significant choices as ADRs in `docs/decisions/`.

## Change log

| Date | Change |
|---|---|
| 8 Oct 2026 | Baseline: `00`, `01`, `03`, README. Module list and numbering fixed at 10–26 with no changes from the brief; lab billing placed in 13, referrals and waitlist in 14, levels in 19 |
