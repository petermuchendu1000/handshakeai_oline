# 34 · Data lifecycle and analytics

*Cross-cutting document 34 · Owner: data owner (staff role `data_owner`) with the founder · Status: baseline v1 · Date: 8 October 2026*

| | |
|---|---|
| Reads from | `00_conventions.md` (§4 tenancy, §6 naming, §8 mutability, §9 events, §14 PII tags), `01_system_overview.md` §3.4, `02_stack_and_services.md` (rows 5, 7, 8, 16, 18; traps 4, 9; risks R2, R10, R11), `03_domain_model.md`, module documents `10`–`26`, ADR-0002, ADR-0003 |
| Owns | The physical data map; the retention category catalogue and deletion schedule (values are D-08's); backup, restore and residency rules; the reporting-view (`rv_*`) catalogue (`20` §1.2 and §8.2 delegate it here); the product analytics event taxonomy; metric definitions for business KPIs and for C1–C22 with their sources; export formats; the data-quality check list |
| Does not own | Column definitions (each module's §2.2); the retention executor, legal-hold commands and analytics pipeline (26); metric computation, disclosure control and publication (20); commitment status (25); delivery packaging (21) |
| Commitments served | C6 (every number traceable to a source view), C9 (analytics without surveillance), C11 (portable Record), C15 (minimum data, published deletion schedule, export, erasure), C16 (tenant segregation, deletion certificates), C20 (no performance telemetry that implies control) |
| Decisions referenced | D-02, D-06, D-07, D-08, D-19, D-22, D-23, D-32, D-43, D-60, D-64, D-73 |

Contents: 1 Purpose and method · 2 Data map overview · 3 Physical data map (every table) · 4 Retention and deletion schedule · 5 Backup, restore and residency · 6 Reporting views · 7 Product analytics taxonomy · 8 Metric definitions · 9 Export formats · 10 Data-quality and consistency checks · 11 Cross-module conflicts and naming mismatches · 12 Open questions.

---

## 1. Purpose and method

This document is the one place that answers, for any piece of data Pantheons AI holds: *where does it live, who owns it, how sensitive is it, can it change, how long do we keep it, how is it backed up, who may read it in aggregate, and how does it leave the system.* It exists because the product's promises are data promises. "We delete on a published schedule" (C15), "your data is segregated and deleted when the SOW says" (C16), "every number is defined and reproducible" (C6) and "we measure output, not keystrokes" (C9) are true only if every table has a category, every category has a period, every figure has a source view, and every analytics event has a schema that cannot carry surveillance data.

### 1.1 How the data map was produced

The table catalogue in §3 is **generated from the module documents**, not written by hand:

1. Every `####`/`#####` heading inside §2 (Entities) of `10_*`–`26_*` that names `<schema>.<table>` is one table (414 tables, 17 schemas). Combined headings ("`iam.roles` · `iam.permissions`") yield one row per table.
2. Class, scope and retention come from each table's description line (`Class: … Scope: … Retention: …`, or the `class · scope · category` short form used by 16 and 17). PII class comes from the column tags required by `00` §14 (`pii:sensitive`, `pii:direct`, `pii:indirect`, `tenant:confidential`).
3. Where a table's own description line leaves a field blank, the value is inferred (child tables inherit their parent or the module's category list; companion text tables are at least `D`) and marked ¹ in the Retention column. **105 of 414 tables state no retention on their own description line**; each ¹ is a finding that the owning module must confirm (§11 X-14).
4. Retention texts were normalised to the category codes of §4.2. Codes a module declared are kept verbatim; free-text periods were mapped to the closest category and the mapping is listed in §4.2's "Declared by" column.

The generator is a CI job (`docs:data-map`, proposed in `33`) that re-runs the extraction and fails when a module document adds, renames or drops a table without this document being regenerated, or when a table has no category. This is the documentation counterpart of the database CI checks in `00` §5.4 (RLS forced, append-only triggers, PII tags) and the runtime check DQ-S4 in §10.

### 1.2 Legend used in §3

| Column | Values |
|---|---|
| Owner | Module number and code (`03` §1). A module writes only its own schema plus the kernel writes in `00` §2 |
| Write | **A** append-only ledger (insert only; `forbid_mutation` trigger; corrections are new rows) · **A·e** append-only erasable companion (insert only for writers; only `app_retention` deletes or nulls the body, `00` §8.4) · **V** versioned document (mutable while `draft`, frozen from the first non-draft status) · M mutable aggregate (`lock_version`, status machine, no hard delete) · P projection (rebuildable, may be truncated) · E ephemeral (hard-deleted by TTL) · R reference data (seeded by migration or deploy sync) |
| Scope | T tenant (`lab_org_id`, lab roles by permission) · O owner (practitioner or user-private) · S staff by grant · Pub public (`anon`) · Auth any authenticated user · Sys `app_system` only · inherit (same as the referencing row) |
| PII | **S** sensitive (`pii:sensitive`: identity documents, tax IDs, biometrics results, welfare, screening) · **D** direct (names, emails, phone, free text that may name people) · I indirect (`pii:indirect`: city, employer, career facts, coarse location, ratings) · Ps pseudonymous (typed IDs of people only: `practitioner_id`, `user_id`, `staff_member_id`; no tag needed under `00` §14) · T tenant-confidential (client content or terms, no personal data) · N none |
| Retention category | A code from §4.2; ¹ = not stated on the table's own line, inferred from its parent or the module's category list |
| Src | `<module doc>:<line>` of the table's heading at generation time |

---

## 2. Data map overview

### 2.1 Where data lives

```mermaid
flowchart LR
  subgraph PG["Supabase Postgres, one project per environment, us-east-1"]
    subgraph SUPPLY["Supply and identity"]
      IAM["iam 26"]
      PRF["profile 22"]
      VET["vetting 20"]
    end
    subgraph DEMAND["Demand"]
      LAB["labs 30"]
      STF["staffing 25"]
    end
    subgraph WORKQ["Work and quality"]
      WRK["work 20"]
      QUA["quality 32"]
      DLV["delivery 12"]
    end
    subgraph ACCT["Money and accountability"]
      PAY["pay 43"]
      STD["standing 25"]
      REC["record 20"]
    end
    subgraph SERVE["Publication and service"]
      LED["ledger 16"]
      COM["comms 17"]
      CNT["content 20"]
      SUP["support 15"]
      OTS["ops 33"]
    end
    PLT["platform 38<br/>outbox, audit, files,<br/>clocks, retention"]
    AUTH["auth, storage schemas<br/>managed by Supabase"]
  end
  ST[("Supabase Storage<br/>16 private buckets")]
  R2[("Cloudflare R2<br/>backups, outbox archive,<br/>public Ledger artefacts")]
  PH["PostHog Cloud<br/>keyed IDs, no replay"]
  SUPPLY -->|"kernel writes"| PLT
  DEMAND -->|"kernel writes"| PLT
  WORKQ -->|"kernel writes"| PLT
  ACCT -->|"kernel writes"| PLT
  SERVE -->|"kernel writes"| PLT
  SUPPLY -->|"RecordDecision"| STD
  WORKQ -->|"RecordDecision"| STD
  OTS -->|"RecordDecision"| STD
  PLT -->|"files rows"| ST
  PLT -->|"nightly encrypted dump"| R2
  PLT -->|"TrackEvent forwarder"| PH
  ACCT -->|"rv_ views"| LED
  WORKQ -->|"rv_ views"| LED
```

Numbers are table counts from §3. The only cross-schema writes are the kernel functions of `00` §2 (platform primitives and the Standing kernel); every other arrow between schemas is a query, an event, or a reporting view read by 20 as `app_system`.

### 2.2 Where personal data concentrates

```mermaid
flowchart TB
  subgraph SENS["S sensitive, 12 tables"]
    S1["profile.practitioner_identities,<br/>credentials, identity_verifications"]
    S2["pay.tax_profiles, pay.tax_documents"]
    S3["vetting.screening_conversations"]
    S4["ops welfare: welfare_requests,<br/>protected_consents, counselling_referrals,<br/>exposure_session_entries, exposure_counters"]
    S5["platform.webhook_inbox<br/>raw provider payloads"]
  end
  subgraph DIRECT["D direct, 32 tables"]
    D1["iam.contact_points, staff_members"]
    D2["companion texts: decision_record_texts,<br/>record_texts, quality_texts, vetting_texts,<br/>case_texts, message_bodies,<br/>pay_dispute_message_texts"]
    D3["support.tickets, ticket_messages,<br/>privacy_requests, ai_answers"]
    D4["contacts: labs.leads,<br/>staffing.waitlist_subscriptions,<br/>content.press_requests"]
  end
  subgraph LEDGERS["Append-only ledgers hold Ps only"]
    L1["standing.decision_records"]
    L2["pay.pay_lines, pay_line_events"]
    L3["record.level_assignments"]
    L4["platform.audit_log, outbox_events"]
  end
  D2 -.->|"referenced by sha256"| LEDGERS
  SENS -->|"erased or vendor-deleted<br/>per D-08"| RET["app_retention executor<br/>with deletion receipts"]
  DIRECT --> RET
```

Rule (`00` §8.4): append-only rows carry no direct identifiers; free text that may name a person sits in an **A·e** companion keyed by hash, so erasure never breaks a hash chain. The generated map finds six **A** tables that do carry `D` or `S` columns: `profile.work_authorisations`, `staffing.document_signatures`, `pay.tax_documents`, `ops.protected_consents`, `ops.exposure_session_entries` and `platform.webhook_inbox`. Each needs either a companion table or a documented `app_retention` redaction exception (§11 X-13); DQ-S3 enforces the rule once resolved.

### 2.3 Summary by schema

| Schema | Owner | Tables | A | A·e | V | M | P | E | R | Highest PII class |
|---|---|---|---|---|---|---|---|---|---|---|
| `iam` | 10 Identity & Access | 26 | 2 | 0 | 0 | 18 | 0 | 3 | 3 | D (3) |
| `profile` | 11 Practitioner Profile & Credentials | 22 | 2 | 0 | 1 | 14 | 1 | 0 | 4 | S (3) |
| `vetting` | 12 Vetting & Qualification | 20 | 6 | 1 | 2 | 9 | 1 | 1 | 0 | S (1) |
| `labs` | 13 Lab Accounts & Engagements | 30 | 7 | 1 | 7 | 15 | 0 | 0 | 0 | D (3) |
| `staffing` | 14 Panels, Matching & Staffing | 25 | 8 | 0 | 4 | 12 | 1 | 0 | 0 | D (3) |
| `work` | 15 Work Execution | 20 | 4 | 2 | 2 | 7 | 2 | 2 | 1 | I (11) |
| `quality` | 16 Quality | 32 | 10 | 1 | 4 | 15 | 1 | 0 | 1 | D (1) |
| `pay` | 17 Pay & Payouts | 43 | 19 | 1 | 2 | 16 | 2 | 0 | 3 | S (2) |
| `standing` | 18 Standing & Appeals | 25 | 13 | 1 | 4 | 4 | 1 | 1 | 1 | D (3) |
| `record` | 19 Practice Record & Levels | 20 | 3 | 1 | 4 | 7 | 3 | 0 | 2 | D (1) |
| `ledger` | 20 Open Ledger | 16 | 7 | 0 | 3 | 4 | 2 | 0 | 0 | Ps (1) |
| `delivery` | 21 Delivery & Datasets | 12 | 6 | 0 | 2 | 4 | 0 | 0 | 0 | T (11) |
| `comms` | 22 Communications | 17 | 2 | 2 | 1 | 9 | 0 | 2 | 1 | D (2) |
| `content` | 23 Content & Benchmarks | 20 | 4 | 0 | 4 | 11 | 1 | 0 | 0 | D (4) |
| `support` | 24 Support | 15 | 5 | 2 | 0 | 6 | 1 | 0 | 1 | D (4) |
| `ops` | 25 Ops, Trust & Safety | 33 | 12 | 1 | 4 | 9 | 3 | 0 | 4 | S (5) |
| `platform` | 26 Platform | 38 | 9 | 0 | 2 | 14 | 2 | 5 | 6 | S (1) |
| **Total** | 17 modules | **414** | 119 | 13 | 46 | 174 | 21 | 14 | 27 | S 12 · D 32 · I 48 · Ps 79 · T 86 · N 157 |

Reading the summary: 132 of 414 tables (32%) are append-only (A or A·e), which is what principle 2 of `CLAUDE.md` predicts for a platform whose pay, standing and staff decisions are ledgers. Sensitive data is confined to 12 tables in five schemas: five welfare tables in `ops`, three identity and credential tables in `profile`, two tax tables in `pay`, screening in `vetting` and raw provider payloads in `platform`.

### 2.4 Storage buckets

This is the canonical bucket catalogue (`35` R-093): the files check constraint in 26, the backup job (§5.1) and E-49 all read it. All buckets are private Supabase Storage buckets except `public-assets` (R2). Object paths follow `00` §4 (`t/<lab_org_id>/…`, `p/<practitioner_id>/…`, `s/<schema>/…`, `public/…`) and every object has a `platform.files` row carrying `retention_policy_id` and `retain_until`.

| Bucket | Owner | Path scope | Holds | Retention category | In nightly backup (§5.1) |
|---|---|---|---|---|---|
| `cv-documents` | 11 | p | CV files | `cv_document` | Yes (practitioner-held, re-uploadable, but parse results depend on it) |
| `screening` | 12 | p | Screening recordings (v1); `age`-encrypted (staging prefix, encrypt, delete staging copy) | `screening_recording` | No (deliberately unrecoverable after deletion) |
| `evidence` | 18 | p / t | Evidence locker objects; objects the registering module tags `pii_sensitive` are `age`-encrypted | `standing_evidence` | Yes |
| `item-content` | 15 | t | Lab item content | `item_content` | No (lab re-supplies; SOW retention would be undermined) |
| `deliveries` | 21 | t | Delivered shards, manifests, datasheets | `delivery_content` | No (rebuildable from source by a `reissue` batch, 21 §4.7) |
| `statements` | 17 | p | Statement PDFs and CSVs | `pay_tax_records` | Yes |
| `tax-forms` | 17 | p | W-8BEN and tax documents, `age`-encrypted (server-rendered; no plaintext upload) | `pay_tax_records` | Yes |
| `record-documents` | 19 | p | Record PDFs, signed letters | `record_documents` | Yes |
| `data-exports` | 10 | p | E-49 export bundles | `data_export` | No (regenerable on request) |
| `ledger-exports` | 20 | t | Signed project Ledger exports | `tenant_content` | No (regenerable from frozen values) |
| `audit-exports` | 26 | t / s | Signed audit log exports | `audit_log` | No (regenerable) |
| `certificates` | 26 | t | Lab deletion certificates | `permanent` | Yes |
| `diligence` | 23 | s | Diligence library documents; also holds 26's `security_assessments` summaries under `s/platform/` | `permanent` | Yes |
| `support-attachments` | 24 | p / t / s | Ticket attachments | `support_ticket_body` | No |
| `public-assets` | 23 | public | Images, public Ledger artefacts | `permanent` | Source in git; Ledger artefacts re-renderable |

Resolved by `35` R-093 (and R-005, R-091): the name is `support-attachments`; `identity-documents` and `attachments` are removed from 26's check list (no identity-document images are stored by us). Reads of `age`-encrypted objects go through the decrypting route `platform.StreamDecryptedFile`, never a signed URL to ciphertext (R-078).

### 2.5 Copies outside our database (processors)

Retention of processor copies is part of the C15 promise and is shown on S-18 (subprocessor list) and E-49. Each needs a DPA with retention and no-training terms before go-live (D-43, `02` risk R10).

| Processor | What it holds | Its retention | How we erase | Region |
|---|---|---|---|---|
| Supabase (Postgres, Auth, Storage) | System of record | Ours (this document); Pro keeps 7 daily platform backups | Retention executor; platform backups age out in 7 days | `us-east-1` [assumption, `02` §3.1] |
| Cloudflare R2 | Encrypted dumps and object copies, deletion replay log, outbox archive, public artefacts | 30 daily + 12 monthly copies under a 30-day bucket lock; replay log 400 days (ADR-0028, `35` R-130) | Age-out; deletion replay on restore (§5.3) | R2 location hint ENAM [assumption] |
| Cloudflare Workers Logs | Structured logs, typed IDs only (`00` §14) | 3 days (Free) / 7 days (Paid) | Age-out | Global edge |
| PostHog Cloud | Consented product events with keyed IDs | 1 year (`02` row 16) | Person deletion by distinct hash on account deletion (26 §4.11) | EU Cloud (ADR-0008, `35` R-155) |
| Resend | Rendered emails | 30 days (`02` row 9) | Age-out | US |
| Sentry | Errors with scrubbed bodies | Plan default | Age-out; no PII by policy | US |
| Didit | ID documents, liveness, face match | Vendor policy; we request deletion on `vendor_data_delete_on` | API deletion (11) | Vendor |
| Stripe, Wise | Payee onboarding, payouts, tax forms | Statutory (their obligations) | Not erasable by us; disclosed on E-49 | Vendor |
| ~~Help Scout~~ | Removed: no third-party helpdesk at MVP; support mail lands in 24's own tickets through 22's inbound route (ADR-0021, `35` R-149) | — | — | — |
| Anthropic API | Prompts for labelled AI assist (CV import, summaries, support answers) | Per API terms; no training (D-43) | Not stored by us beyond our tables | US |

---

## 3. Physical data map

Every Postgres table across the 17 module schemas, grouped by schema. Helper functions live in schema `app`; Supabase-managed schemas (`auth`, `storage`) are not listed. Deferred tables named only in prose (`quality.ablation_studies`, `quality.model_error_findings`, `content.floor_posts`, `content.floor_threads`, v2) are not rows until their module documents specify them.

### 3.1 `iam` · 10 Identity & Access (26 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `users` | 10 IAM | M | O+S | I | `account_core` | 10:293 |
| `contact_points` | 10 IAM | M | O+S | D | `account_pii` | 10:314 |
| `contact_point_challenges` | 10 IAM | E | Sys | N | `ephemeral` | 10:337 |
| `session_contexts` | 10 IAM | M | O+S | I | `session_context` | 10:354 |
| `mfa_recovery_codes` | 10 IAM | M | Sys | Ps | `ephemeral` | 10:381 |
| `auth_throttles` | 10 IAM | E | Sys | N | `ephemeral` | 10:397 |
| `sign_in_attempts` | 10 IAM | E | Sys | N | `ephemeral` | 10:410 |
| `roles` | 10 IAM | R | Auth | N | `reference` ¹ | 10:426 |
| `permissions` | 10 IAM | R | Auth | N | `reference` ¹ | 10:426 |
| `role_permissions` | 10 IAM | R | Auth | N | `reference` ¹ | 10:426 |
| `lab_access_policies` | 10 IAM | M | T | T | `operational` | 10:491 |
| `lab_memberships` | 10 IAM | M | T | Ps | `operational` | 10:506 |
| `lab_membership_projects` | 10 IAM | M | T | T | `operational` ¹ | 10:528 |
| `lab_invitations` | 10 IAM | M | T | D | `invitation` | 10:542 |
| `sso_connections` | 10 IAM | M | T | T | `operational` | 10:566 |
| `sso_connection_domains` | 10 IAM | M | T | T | `operational` | 10:566 |
| `staff_members` | 10 IAM | M | S | D | `staff_record` | 10:598 |
| `access_requests` | 10 IAM | M | S | Ps | `access_history` | 10:619 |
| `access_grants` | 10 IAM | **A** | T+S | Ps | `access_history` | 10:646 |
| `access_grant_revocations` | 10 IAM | **A** | S | Ps | `access_history` | 10:677 |
| `access_reviews` | 10 IAM | M | S | Ps | `access_history` | 10:694 |
| `access_review_items` | 10 IAM | M | S | Ps | `access_history` | 10:694 |
| `api_keys` | 10 IAM | M | T | T | `api_credential` | 10:726 |
| `api_key_projects` | 10 IAM | M | T | T | `api_credential` | 10:726 |
| `account_closures` | 10 IAM | M | O+S | I | `closure_record` | 10:765 |
| `data_export_requests` | 10 IAM | M | O+S | Ps | `data_export` | 10:791 |
| `conflict_declarations` | 10 IAM | **A** | O+S | I | `access_history` | 10:744 (adopted in integration round 2) |

### 3.2 `profile` · 11 Practitioner Profile & Credentials (22 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `practitioners` | 11 PRF | M | O | D | `account_core` | 11:234 |
| `practitioner_identities` | 11 PRF | M | O+S | S | `account_pii` | 11:253 |
| `cv_documents` | 11 PRF | M | O+S | D | `cv_document` | 11:273 |
| `experience_entries` | 11 PRF | M | O+S | I | `account_pii` | 11:293 |
| `education_entries` | 11 PRF | M | O+S | I | `account_pii` | 11:293 |
| `practitioner_fields` | 11 PRF | M | O | Ps | `account_core` | 11:316 |
| `practitioner_languages` | 11 PRF | M | O | Ps | `account_core` ¹ | 11:334 |
| `professional_links` | 11 PRF | M | O | I | `account_pii` ¹ | 11:338 |
| `credentials` | 11 PRF | M | T+O+S | S | `credential_evidence` | 11:351 |
| `credential_verifications` | 11 PRF | **A** | O+S | N | `credential_evidence` | 11:383 |
| `identity_verifications` | 11 PRF | M | O+S | S | `biometric_result` | 11:409 |
| `work_authorisations` | 11 PRF | **A** | O+S | D | `contract_records` | 11:440 |
| `background_checks` (v1) | 11 PRF | M | O+S | Ps | `credential_evidence` | 11:464 |
| `availability` | 11 PRF | M | O | Ps | `account_core` ¹ | 11:484 |
| `pseudonyms` | 11 PRF | M | Sys | Ps | `account_core` ¹ | 11:504 |
| `taxonomy_versions` | 11 PRF | **V** | Pub | N | `reference` ¹ | 11:519 |
| `fields` | 11 PRF | R | Pub | N | `reference` ¹ | 11:519 |
| `credential_types` | 11 PRF | R | Pub | N | `reference` ¹ | 11:519 |
| `registries` | 11 PRF | R | S+Pub | N | `reference` ¹ | 11:541 |
| `registry_coverages` | 11 PRF | R | S+Pub | N | `reference` ¹ | 11:541 |
| `taxonomy_suggestions` | 11 PRF | M | O+S | I | `account_pii` ¹ | 11:561 |
| `pool_index` | 11 PRF | P | Sys | Ps | `projection` ¹ | 11:565 |

### 3.3 `vetting` · 12 Vetting & Qualification (20 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `application_intents` | 12 VET | E | Sys | D | `ephemeral` | 12:216 |
| `applications` | 12 VET | M | O+S | Ps | `applicant_evidence` | 12:238 |
| `application_steps` | 12 VET | M | O | N | `applicant_evidence` ¹ | 12:265 |
| `application_events` | 12 VET | **A** | O+S | N | `applicant_evidence` ¹ | 12:295 |
| `qualifications` | 12 VET | M | Pub | N | `reference` ¹ | 12:301 |
| `qualification_versions` | 12 VET | **V** | Pub | N | `reference` ¹ | 12:301 |
| `qualification_engagements` | 12 VET | M | T+Pub | T | `operational` ¹ | 12:337 |
| `qualification_attempts` | 12 VET | M | O+S | Ps | `qualification_answer` ¹ | 12:343 |
| `qualification_brief_grades` | 12 VET | **A** | O+S | N | `qualification_answer` ¹ | 12:370 |
| `qualification_results` | 12 VET | **A** | O+S | Ps | `record_core` | 12:389 |
| `qualification_result_criteria` | 12 VET | **A** | O+S | N | `record_core` ¹ | 12:420 |
| `score_band_schemes` | 12 VET | **V** | Pub | N | `reference` ¹ | 12:424 |
| `screening_conversations` (v1) | 12 VET | M | O+S | S | `screening_recording` ¹ | 12:430 |
| `vetting_decision_drafts` | 12 VET | M | S | I | `applicant_evidence` ¹ | 12:453 |
| `vetting_decisions` | 12 VET | **A** | O+S | Ps | `applicant_evidence` ¹ | 12:478 |
| `ai_assist_summaries` | 12 VET | M | O+S | I | `applicant_evidence` | 12:510 |
| `case_notes` | 12 VET | M | S | I | `applicant_evidence` ¹ | 12:527 |
| `jurisdiction_eligibility` | 12 VET | **A** | S+Pub | N | `reference` ¹ | 12:531 |
| `eligibility_check_counts` | 12 VET | P | S | N | `operational_log_400d` | 12:551 |
| `vetting_texts` | 12 VET | **A·e** | O | D | `applicant_evidence` ¹ | 12:564 |

### 3.4 `labs` · 13 Lab Accounts & Engagements (30 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `lab_orgs` | 13 LAB | M | T+O | T | `operational` | 13:381 |
| `leads` | 13 LAB | M | T+S | D | `lead_data` | 13:402 |
| `project_scopes` | 13 LAB | M | T | T | `tenant_content` | 13:433 |
| `project_scope_steps` | 13 LAB | M | T | T | `tenant_content` | 13:452 |
| `projects` | 13 LAB | M | T | T | `operational` | 13:468 |
| `project_phase_changes` | 13 LAB | **A** | T | T | `operational` | 13:500 |
| `sows` | 13 LAB | M | T | T | `contract_records` | 13:520 |
| `sow_versions` | 13 LAB | **V** | T | T | `contract_records` | 13:537 |
| `sow_signatures` | 13 LAB | **A** | T | T | `contract_records` | 13:589 |
| `sow_signature_texts` | 13 LAB | **A·e** | T | D | `contract_records` | 13:612 |
| `sow_comments` | 13 LAB | M | T | I | `contract_records` | 13:622 |
| `standards` | 13 LAB | M | T | T | `operational` | 13:640 |
| `standard_versions` | 13 LAB | **V** | T | T | `tenant_content` | 13:654 |
| `standard_clauses` | 13 LAB | **V** | T+O | T | `tenant_content` | 13:680 |
| `standard_clause_comments` | 13 LAB | M | T | T | `tenant_content` | 13:701 |
| `standard_version_approvals` | 13 LAB | **A** | T | T | `tenant_content` | 13:719 |
| `standard_releases` | 13 LAB | **V** | T+O | T | `operational` | 13:735 |
| `training_modules` | 13 LAB | **V** | T | T | `tenant_content` | 13:771 |
| `workflows` | 13 LAB | M | T | T | `operational` | 13:794 |
| `workflow_versions` | 13 LAB | **V** | T | T | `operational` | 13:805 |
| `engagements` | 13 LAB | M | T+O | T | `operational` | 13:830 |
| `engagement_listings` | 13 LAB | M | Pub | N | `operational` | 13:877 |
| `engagement_notices` | 13 LAB | **V** | T+O | T | `operational` | 13:897 |
| `engagement_notice_acknowledgements` | 13 LAB | **A** | T+O | I | `operational` | 13:926 |
| `billing_accounts` | 13 LAB | M | T | D | `finance_records` | 13:938 |
| `usage_records` | 13 LAB | **A** | O+S | N | `finance_records` | 13:957 |
| `usage_allocations` | 13 LAB | **A** | S | N | `finance_records` | 13:978 |
| `invoices` | 13 LAB | M | T | T | `finance_records` | 13:990 |
| `invoice_lines` | 13 LAB | M | T | T | `finance_records` | 13:1017 |
| `invoice_payments` | 13 LAB | **A** | T | T | `finance_records` | 13:1040 |

### 3.5 `staffing` · 14 Panels, Matching & Staffing (25 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `panels` | 14 STF | M | S+Pub | N | `permanent` | 14:358 |
| `panel_memberships` | 14 STF | M | O+S | I | `account_core` | 14:381 |
| `intake_settings` | 14 STF | **A** | S | N | `permanent` | 14:404 |
| `demand_forecasts` | 14 STF | **A** | S+Pub | N | `staffing_forecast` | 14:429 |
| `expected_wait_publications` | 14 STF | **A** | S+Pub | N | `staffing_forecast` | 14:451 |
| `waitlist_subscriptions` | 14 STF | M | S | D | `subscriber_contact` | 14:466 |
| `waitlist_notifications` | 14 STF | **A** | S | N | `subscriber_contact` | 14:493 |
| `panel_specs` | 14 STF | **V** | T | T | `tenant_content` | 14:506 |
| `panel_spec_requirements` | 14 STF | **V** | T | T | `tenant_content` ¹ | 14:526 |
| `panel_spec_composition_targets` | 14 STF | **V** | T | T | `tenant_content` ¹ | 14:542 |
| `matching_policy_versions` | 14 STF | **V** | S+Pub | N | `permanent` | 14:555 |
| `candidate_features` | 14 STF | P | O+S | I | `projection` | 14:574 |
| `match_runs` | 14 STF | M | T+S | T | `match_run` | 14:616 |
| `match_candidates` | 14 STF | M | T+O+S | I | `match_run` | 14:641 |
| `offers` | 14 STF | M | T+O+S | I | `placement_record` | 14:675 |
| `offer_revisions` | 14 STF | **A** | T+O+S | T | `placement_record` | 14:705 |
| `document_signatures` | 14 STF | **A** | T+O+S | D | `placement_record` | 14:727 |
| `placements` | 14 STF | M | T+O+S | I | `placement_record` | 14:752 |
| `placement_rate_changes` | 14 STF | **A** | T+O+S | T | `placement_record` | 14:788 |
| `placement_onboarding_steps` | 14 STF | M | T+O+S | T | `placement_record` | 14:807 |
| `ending_notice_batches` | 14 STF | M | T+S | T | `placement_record` | 14:829 |
| `ending_notices` | 14 STF | M | T+O+S | I | `placement_record` | 14:854 |
| `ending_notice_amendments` | 14 STF | **A** | T+O+S | T | `placement_record` ¹ | 14:895 |
| `referral_codes` (v1) | 14 STF | M | O+S | I | `account_core` (`35` R-121) | 14:910 |
| `referrals` (v1) | 14 STF | M | O+S | D | `placement_record`; invitee email hash erased under `subscriber_contact` (`35` R-121) | 14:925 |

### 3.6 `work` · 15 Work Execution (20 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `brief_types` | 15 WRK | R | T+Pub | N | `reference` | 15:285 |
| `brief_type_versions` | 15 WRK | **V** | Pub | N | `reference` | 15:302 |
| `brief_config_versions` | 15 WRK | **V** | T | T | `tenant_content` | 15:329 |
| `item_imports` | 15 WRK | M | T | T | `operational_log_400d` | 15:364 |
| `items` | 15 WRK | M | T | T | `item_content` | 15:390 |
| `briefs` | 15 WRK | M | T+O | I | `provenance_metadata` | 15:422 |
| `brief_drafts` | 15 WRK | E | T+O | Ps | `ephemeral` | 15:468 |
| `brief_draft_answers` | 15 WRK | E | O | I | `ephemeral` | 15:487 |
| `submissions` | 15 WRK | **A** | T+O | I | `provenance_metadata` | 15:507 |
| `submission_payloads` | 15 WRK | **A·e** | T+O | I | `brief_submission` | 15:540 |
| `work_sessions` | 15 WRK | M | T+O+S | I | `work_log` | 15:554 |
| `work_log_events` | 15 WRK | **A** | O+S | I | `work_log` | 15:593 |
| `work_log_notes` | 15 WRK | **A·e** | O+S | I | `work_log` | 15:621 |
| `work_process_events` | 15 WRK | **A** | T+O+S | I | `operational_log_400d` | 15:632 |
| `time_corrections` | 15 WRK | M | O+S | I | `work_log` | 15:653 |
| `skips` | 15 WRK | **A** | O+S | Ps | `operational_log_400d` | 15:680 |
| `problem_reports` | 15 WRK | M | T+O+S | I | `operational_log_400d` | 15:697 |
| `training_progress` | 15 WRK | M | T+O+S | I | `placement_record` | 15:731 |
| `work_eligibility` | 15 WRK | P | O | Ps | `projection` | 15:754 |
| `brief_queue_counts` | 15 WRK | P | O+S | N | `projection` | 15:778 |

### 3.7 `quality` · 16 Quality (32 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `review_policies` | 16 QUA | **V** | T | T | `quality_tenant` | 16:381 |
| `submission_assessments` | 16 QUA | M | T+O | I | `quality_tenant` | 16:418 |
| `reviews` | 16 QUA | M | T | I | `quality_tenant` | 16:452 |
| `review_issues` | 16 QUA | M | T | I | `quality_tenant` | 16:493 |
| `issue_messages` | 16 QUA | **A** | T | T | `quality_tenant` | 16:520 |
| `quality_texts` | 16 QUA | **A·e** | inherit | D | `quality_practitioner` | 16:537 |
| `challenges` | 16 QUA | M | T | I | `quality_practitioner` | 16:549 |
| `challenge_points` | 16 QUA | M | T+O | T | `quality_practitioner` ¹ | 16:579 |
| `challenge_decisions` | 16 QUA | **A** | T | T | `quality_practitioner` | 16:596 |
| `referee_qualifications` | 16 QUA | M | O | Ps | `quality_practitioner` | 16:614 |
| `referee_calibration_flags` | 16 QUA | **A** | S | Ps | `quality_practitioner` | 16:635 |
| `referee_assignments` | 16 QUA | M | T | Ps | `quality_tenant` | 16:652 |
| `gold_sets` | 16 QUA | M | T+O | T | `quality_tenant` | 16:676 |
| `gold_set_versions` | 16 QUA | **V** | T | T | `quality_tenant` | 16:692 |
| `gold_items` | 16 QUA | **V** | T | T | `quality_tenant` ¹ | 16:712 |
| `adjudications` | 16 QUA | **A** | T | T | `quality_tenant` ¹ | 16:735 |
| `calibration_rounds` | 16 QUA | M | T+O | Ps | `quality_practitioner` | 16:754 |
| `calibration_results` | 16 QUA | **A** | O+S | N | `quality_practitioner` ¹ | 16:778 |
| `pilot_rounds` | 16 QUA | M | T | T | `quality_tenant` | 16:797 |
| `pilot_criterion_results` | 16 QUA | M | T | T | `quality_tenant` ¹ | 16:821 |
| `reference_disagreement_actions` | 16 QUA | **A** | T | T | `quality_tenant` ¹ | 16:839 |
| `rating_observations` | 16 QUA | P | T | I | `quality_tenant` | 16:854 |
| `agreement_methods` | 16 QUA | **V** | Pub | N | `quality_method` | 16:888 |
| `ceiling_references` | 16 QUA | R | Pub | N | `quality_method` | 16:906 |
| `agreement_runs` | 16 QUA | M | T | T | `quality_method` | 16:922 |
| `agreement_snapshots` | 16 QUA | **A** | T | Ps | `quality_method` | 16:942 |
| `item_verdicts` | 16 QUA | **A** | T | T | `quality_tenant` | 16:985 |
| `authenticity_signals` | 16 QUA | M | T+O | Ps | `quality_practitioner` | 16:1004 |
| `authenticity_investigations` | 16 QUA | M | S | Ps | `quality_practitioner` | 16:1028 |
| `lab_issues` | 16 QUA | M | T | T | `quality_tenant` | 16:1052 |
| `lab_issue_items` | 16 QUA | **A** | T | T | `quality_tenant` ¹ | 16:1080 |
| `lab_issue_messages` | 16 QUA | **A** | T | T | `quality_tenant` ¹ | 16:1089 |

### 3.8 `pay` · 17 Pay & Payouts (43 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `rate_methods` | 17 PAY | M | Pub | N | `pay_reference` | 17:409 |
| `rate_method_versions` | 17 PAY | **V** | Pub | N | `pay_reference` | 17:420 |
| `rate_cards` | 17 PAY | **V** | Pub | N | `pay_reference` | 17:448 |
| `contracting_entities` | 17 PAY | M | Pub | N | `pay_reference` | 17:468 |
| `pay_rails` | 17 PAY | R | Pub | N | `pay_reference` | 17:482 |
| `provider_accounts` | 17 PAY | R | S | T | `pay_reference` | 17:506 |
| `payees` | 17 PAY | M | O | I | `pay_tax_records` | 17:525 |
| `payout_methods` | 17 PAY | M | O | I | `pay_tax_records` | 17:543 |
| `tax_profiles` | 17 PAY | M | O | S | `pay_tax_records` | 17:565 |
| `tax_documents` (v1) | 17 PAY | **A** | O | S | `pay_tax_records` | 17:587 |
| `pay_cycles` | 17 PAY | M | Pub | N | `pay_tax_records` | 17:606 |
| `pay_lines` | 17 PAY | **A** | O | Ps | `pay_tax_records` | 17:624 |
| `pay_line_events` | 17 PAY | **A** | O | N | `pay_tax_records` | 17:672 |
| `pay_line_states` | 17 PAY | P | O+S | Ps | `projection` ¹ | 17:695 |
| `adjustments` | 17 PAY | **A** | O | Ps | `pay_tax_records` | 17:716 |
| `wind_down_calculations` | 17 PAY | **A** | O | Ps | `pay_tax_records` | 17:737 |
| `late_pay_incidents` | 17 PAY | M | O | Ps | `pay_tax_records` | 17:769 |
| `holds` | 17 PAY | M | O | Ps | `pay_tax_records` | 17:794 |
| `hold_lines` | 17 PAY | **A** | O+S | N | `pay_tax_records` ¹ | 17:820 |
| `pay_disputes` | 17 PAY | M | O | Ps | `pay_tax_records` | 17:832 |
| `pay_dispute_lines` | 17 PAY | **A** | O+S | N | `pay_tax_records` ¹ | 17:861 |
| `pay_dispute_messages` | 17 PAY | **A** | O+S | N | `pay_tax_records` ¹ | 17:870 |
| `pay_dispute_message_texts` | 17 PAY | **A·e** | O+S | D | `pay_dispute_text` ¹ | 17:883 |
| `pay_runs` | 17 PAY | M | S | N | `pay_tax_records` | 17:893 |
| `pay_run_items` | 17 PAY | M | O+S | Ps | `pay_tax_records` | 17:925 |
| `pay_run_item_lines` | 17 PAY | **A** | S | N | `pay_tax_records` ¹ | 17:948 |
| `pay_run_exceptions` | 17 PAY | M | S | I | `pay_operational` ¹ | 17:961 |
| `payout_attempts` | 17 PAY | M | S | N | `pay_operational` | 17:980 |
| `payout_attempt_events` | 17 PAY | **A** | S | N | `pay_operational` ¹ | 17:1015 |
| `fx_rates` | 17 PAY | **A** | S+Pub | N | `pay_tax_records` ¹ | 17:1030 |
| `statements` | 17 PAY | **A** | O | I | `pay_tax_records` | 17:1047 |
| `statement_lines` | 17 PAY | **A** | O+S | N | `pay_tax_records` ¹ | 17:1078 |
| `statement_documents` | 17 PAY | **A** | O+S | Ps | `pay_tax_records` ¹ | 17:1102 |
| `gl_accounts` | 17 PAY | R | S | Ps | `pay_reference` ¹ | 17:1182 |
| `journal_entries` | 17 PAY | **A** | S | N | `pay_tax_records` | 17:1203 |
| `journal_postings` | 17 PAY | **A** | S | Ps | `pay_tax_records` ¹ | 17:1225 |
| `gl_account_balances` | 17 PAY | P | S | N | `projection` ¹ | 17:1243 |
| `accounting_periods` | 17 PAY | M | S | N | `pay_tax_records` ¹ | 17:1257 |
| `reconciliation_runs` | 17 PAY | M | S | N | `pay_operational` | 17:1271 |
| `provider_report_lines` | 17 PAY | **A** | S | N | `pay_operational` ¹ | 17:1291 |
| `reconciliation_matches` | 17 PAY | **A** | S | N | `pay_operational` ¹ | 17:1315 |
| `reconciliation_exceptions` | 17 PAY | M | S | Ps | `pay_operational` | 17:1328 |
| `provider_balance_snapshots` | 17 PAY | **A** | S | N | `pay_operational` ¹ | 17:1354 |

### 3.9 `standing` · 18 Standing & Appeals (25 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `reason_code_versions` | 18 STD | **V** | S | N | `standing_ledger` | 18:328 |
| `reason_codes` | 18 STD | **V** | O+S+Pub | N | `standing_ledger` ¹ | 18:344 |
| `decision_action_types` | 18 STD | R | S | N | `reference` ¹ | 18:366 |
| `decision_records` | 18 STD | **A** | T+O+S | I | `standing_ledger` | 18:386 |
| `decision_record_texts` | 18 STD | **A·e** | O+S | D | `standing_text` | 18:449 |
| `evidence_items` | 18 STD | **A** | O+S | I | `standing_evidence` | 18:466 |
| `evidence_citations` | 18 STD | **A** | O+S | N | `standing_ledger` | 18:490 |
| `decision_chain_days` | 18 STD | **A** | S | N | `standing_ledger` | 18:508 |
| `decision_chain_anchors` | 18 STD | **A** | S | N | `standing_ledger` | 18:528 |
| `decision_chain_verifications` | 18 STD | **A** | S | N | `standing_ledger` | 18:547 |
| `conflict_exclusions` | 18 STD | **A** | S | N | `standing_case` | 18:562 |
| `account_reviews` | 18 STD | M | O+S | I | `standing_case` | 18:580 |
| `account_review_reasons` | 18 STD | **A** | O+S | N | `standing_case` | 18:611 |
| `restrictions` | 18 STD | M | O+S | Ps | `standing_case` | 18:631 |
| `appeals` | 18 STD | M | O+S | Ps | `standing_case` | 18:658 |
| `appeal_reason_responses` | 18 STD | **A** | O+S | N | `standing_case` | 18:697 |
| `appeal_attachments` | 18 STD | **A** | O+S | N | `standing_case` | 18:711 |
| `appeal_messages` | 18 STD | **A** | O+S | N | `standing_case` | 18:729 |
| `appeal_drafts` | 18 STD | E | O | D | `ephemeral_draft` | 18:752 |
| `appeal_decisions` | 18 STD | **V** | O+S | D | `standing_case` | 18:771 |
| `appeal_decision_findings` | 18 STD | **V** | O+S | N | `standing_case` | 18:792 |
| `remedies` | 18 STD | M | S | N | `standing_case` | 18:809 |
| `outcome_feedback` | 18 STD | **A** | O+S | Ps | `standing_case` | 18:833 |
| `standing_events` | 18 STD | **A** | O+S | Ps | `standing_ledger` | 18:846 |
| `standing_statuses` | 18 STD | P | O+S | Ps | `projection` ¹ | 18:868 |

### 3.10 `record` · 19 Practice Record & Levels (20 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `level_definitions` | 19 REC | R | Pub | N | `reference` ¹ | 19:276 |
| `level_criteria_versions` | 19 REC | **V** | Pub | N | `record_core` | 19:288 |
| `level_assignments` | 19 REC | **A** | O+S | Ps | `record_core` | 19:311 |
| `current_levels` | 19 REC | P | O+S | Ps | `projection` ¹ | 19:334 |
| `level_progress` | 19 REC | P | O+S | Ps | `projection` ¹ | 19:348 |
| `promotion_applications` | 19 REC | M | O+S | Ps | `record_core` | 19:364 |
| `record_settings` | 19 REC | M | O | Ps | `account_pii` ¹ | 19:389 |
| `record_descriptions` | 19 REC | **V** | T+O+S | T | `record_core` | 19:407 |
| `record_entries` | 19 REC | **V** | O+S+Pub | Ps | `record_core` | 19:434 |
| `entry_visibilities` | 19 REC | M | O | Ps | `record_core` ¹ | 19:466 |
| `public_handles` | 19 REC | M | O+Pub | Ps | `record_core` ¹ | 19:481 |
| `share_links` | 19 REC | M | O | Ps | `ephemeral` | 19:496 |
| `share_link_items` | 19 REC | **A** | O | N | `ephemeral` ¹ | 19:519 |
| `record_snapshots` | 19 REC | **A** | O | Ps | `record_documents` | 19:532 |
| `verify_codes` | 19 REC | M | O+S+Pub | Ps | `record_core` | 19:550 |
| `signing_keys` | 19 REC | R | Pub | N | `permanent` ¹ | 19:578 |
| `reference_letter_requests` | 19 REC | M | O+S | Ps | `record_core` | 19:592 |
| `reference_letters` | 19 REC | **V** | O+Pub | N | `record_documents` | 19:619 |
| `record_texts` | 19 REC | **A·e** | O+S | D | `record_text` | 19:643 |
| `verify_lookup_counts` | 19 REC | P | O+S | N | `projection` ¹ | 19:657 |

### 3.11 `ledger` · 20 Open Ledger (16 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `metric_definitions` | 20 LED | M | S+Pub | N | `ledger_permanent` | 20:222 |
| `metric_definition_versions` | 20 LED | **V** | S+Pub | N | `ledger_permanent` | 20:245 |
| `method_versions` | 20 LED | **V** | Pub | N | `ledger_permanent` | 20:288 |
| `metric_computations` | 20 LED | **A** | S | N | `ledger_live` | 20:308 |
| `data_quality_results` | 20 LED | **A** | S | N | `ledger_live` | 20:334 |
| `metric_values` | 20 LED | **A** | T+S+Pub | T | `ledger_live` | 20:352 |
| `audience_figures` | 20 LED | P | T+S+Pub | T | `projection` | 20:384 |
| `quarter_freezes` | 20 LED | M | S+Pub | N | `ledger_permanent` | 20:409 |
| `freeze_signoffs` | 20 LED | **A** | S | Ps | `ledger_permanent` | 20:437 |
| `shortfall_notes` | 20 LED | **V** | Pub | N | `ledger_permanent` | 20:454 |
| `publications` | 20 LED | M | Pub | N | `ledger_permanent` | 20:470 |
| `publication_artifacts` | 20 LED | **A** | Pub | N | `ledger_permanent` | 20:489 |
| `published_figures` | 20 LED | **A** | Pub | N | `ledger_permanent` | 20:505 |
| `restatements` | 20 LED | M | Pub | N | `ledger_permanent` | 20:526 |
| `metric_consumers` | 20 LED | P | S+Pub | N | `projection` | 20:549 |
| `project_ledger_exports` | 20 LED | **A** | T | T | `tenant_content` | 20:566 |

### 3.12 `delivery` · 21 Delivery & Datasets (12 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `delivery_destinations` | 21 DLV | M | T | T | `operational` | 21:183 |
| `export_schemas` | 21 DLV | **V** | Pub | N | `reference` | 21:223 |
| `delivery_schedules` | 21 DLV | M | T | T | `delivery_metadata` | 21:243 |
| `delivery_batches` | 21 DLV | M | T | T | `delivery_metadata` | 21:266 |
| `batch_items` | 21 DLV | **A** | T | T | `delivery_metadata` | 21:317 |
| `batch_item_exclusions` | 21 DLV | **A** | T | T | `delivery_metadata` ¹ | 21:340 |
| `delivery_files` | 21 DLV | **A** | T | T | `delivery_content` | 21:353 |
| `delivery_attempts` | 21 DLV | M | T | T | `operational_log_400d` | 21:375 |
| `datasheets` | 21 DLV | **V** | T | T | `delivery_metadata` | 21:396 |
| `batch_criterion_results` | 21 DLV | **A** | T | T | `delivery_metadata` ¹ | 21:420 |
| `batch_acceptances` | 21 DLV | **A** | T | T | `delivery_metadata` | 21:441 |
| `batch_rework_items` | 21 DLV | **A** | T | T | `delivery_metadata` ¹ | 21:459 |

### 3.13 `comms` · 22 Communications (17 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `notification_types` | 22 COM | R | O+S+Pub | N | `reference` | 22:215 |
| `templates` | 22 COM | M | S | N | `permanent` | 22:245 |
| `template_versions` | 22 COM | **V** | S | N | `permanent` | 22:263 |
| `messages` | 22 COM | M | O+S | I | `message_evidence` | 22:302 |
| `message_bodies` | 22 COM | **A·e** | O+S | D | `message` | 22:342 |
| `message_deliveries` | 22 COM | **A** | O+S | N | `message_evidence` | 22:361 |
| `in_app_notifications` | 22 COM | M | O | I | `message` | 22:380 |
| `notification_preferences` | 22 COM | M | O | Ps | `account_pii` | 22:404 |
| `quiet_hours` | 22 COM | M | O | Ps | `account_pii` | 22:423 |
| `suppressions` | 22 COM | M | S | Ps | `suppression` | 22:438 |
| `send_budgets` | 22 COM | M | S | N | `operational_log_400d` | 22:457 |
| `scheduled_notifications` | 22 COM | E | S | Ps | `ephemeral` | 22:477 |
| `reply_routes` | 22 COM | E | Sys | N | `ephemeral` | 22:497 |
| `inbound_messages` | 22 COM | **A·e** | S | D | `ephemeral` | 22:514 |
| `webhook_endpoints` | 22 COM | M | T | T | `operational` | 22:530 |
| `webhook_deliveries` | 22 COM | M | T | T | `webhook_delivery_log` | 22:554 |
| `webhook_delivery_attempts` | 22 COM | **A** | T | T | `webhook_delivery_log` | 22:577 |

### 3.14 `content` · 23 Content & Benchmarks (20 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `documents` | 23 CNT | M | Pub | N | `permanent` | 23:224 |
| `document_versions` | 23 CNT | **V** | Pub | N | `permanent` | 23:257 |
| `redirects` | 23 CNT | M | Pub | N | `permanent` | 23:294 |
| `legal_documents` | 23 CNT | M | Pub | N | `permanent` | 23:311 |
| `legal_document_versions` | 23 CNT | **V** | Pub | N | `permanent` | 23:328 |
| `legal_acceptances` | 23 CNT | **A** | O+S | Ps | `contract_records` | 23:356 |
| `copy_gates` | 23 CNT | M | Pub | N | `permanent` | 23:373 |
| `copy_gate_usages` | 23 CNT | P | S | N | `projection` | 23:392 |
| `consents` | 23 CNT | M | O+S | D | `consent_record` | 23:407 |
| `media_assets` | 23 CNT | M | S+Pub | N | `consent_record` | 23:436 |
| `article_feedback` | 23 CNT | **A** | S | Ps | `content_feedback` | 23:454 |
| ~~`cookie_consents`~~ (dropped: one store `platform.analytics_consents`, `35` R-127) | 23 CNT | — | — | — | — | 23:471 |
| `update_subscriptions` | 23 CNT | M | O+S | D | `subscriber_contact` | 23:487 |
| `benchmarks` | 23 CNT | M | Pub | N | `permanent` | 23:505 |
| `benchmark_versions` | 23 CNT | **V** | Pub | N | `permanent` | 23:523 |
| `benchmark_results` | 23 CNT | **A** | Pub | N | `permanent` | 23:548 |
| `diligence_documents` | 23 CNT | **V** | T+Pub | N | `permanent` | 23:573 |
| `document_requests` | 23 CNT | M | T+S | D | `contact_request` | 23:596 |
| `document_request_items` | 23 CNT | M | T+S | N | `contact_request` ¹ | 23:623 |
| `press_requests` | 23 CNT | M | S | D | `contact_request` | 23:636 |

### 3.15 `support` · 24 Support (15 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `contact_routes` | 24 SUP | R | Pub | N | `reference` | 24:276 |
| `tickets` | 24 SUP | M | T+O+S | D | `support_ticket_metadata` | 24:303 |
| `ticket_messages` | 24 SUP | **A·e** | T+O+S+Pub | D | `support_ticket_body` | 24:350 |
| `ticket_links` | 24 SUP | M | O+S | N | `support_ticket_metadata` | 24:381 |
| `ticket_events` | 24 SUP | **A** | T+O+S | T | `support_ticket_metadata` | 24:401 |
| `ticket_ratings` | 24 SUP | **A** | O+S | I | `support_ticket_metadata` | 24:424 |
| `ticket_escalations` | 24 SUP | **A** | O+S | N | `support_ticket_metadata` | 24:440 |
| `ai_answers` | 24 SUP | **A·e** | O+S | D | `support_ai_answer` | 24:463 |
| ~~`helpdesk_conversations`~~ (dropped with the third-party helpdesk, `35` R-149, R-024) | 24 SUP | — | — | — | — | 24:493 |
| `account_teams` | 24 SUP | M | T+S | T | `operational` | 24:516 |
| `account_team_members` | 24 SUP | M | T+S | Ps | `operational` | 24:531 |
| `advocate_assignments` | 24 SUP | **A** | O+S | Ps | `permanent` | 24:562 |
| `advocate_current` | 24 SUP | P | S | Ps | `projection` | 24:580 |
| `privacy_requests` | 24 SUP | M | O+S | D | `privacy_request_record` | 24:597 |
| `privacy_request_events` | 24 SUP | **A** | O+S | N | `privacy_request_record` | 24:629 |

### 3.16 `ops` · 25 Ops, Trust & Safety (33 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `signal_input_catalogue` | 25 OTS | R | S+Pub | N | `permanent` | 25:397 |
| `ts_rules` | 25 OTS | **V** | S | N | `permanent` | 25:433 |
| `ts_signals` | 25 OTS | M | T+S | D | `ts_signal` | 25:459 |
| `ts_cases` | 25 OTS | M | T+S | I | `ts_case` | 25:490 |
| `case_signals` | 25 OTS | **A** | S | N | `ts_case` ¹ | 25:522 |
| `case_findings` | 25 OTS | **A** | S | N | `ts_case` ¹ | 25:534 |
| `case_evidence_links` | 25 OTS | **A** | S | N | `ts_case` ¹ | 25:551 |
| `case_texts` | 25 OTS | **A·e** | S | D | `ts_case` ¹ | 25:569 |
| `proposed_actions` | 25 OTS | M | S | N | `ts_case` ¹ | 25:579 |
| `fraud_findings` | 25 OTS | M | S | N | `pay_tax_records` | 25:616 |
| `protective_locks` | 25 OTS | M | O+S | Ps | `security_event` | 25:643 |
| `protected_categories` | 25 OTS | R | S+Pub | N | `reference` ¹ | 25:671 |
| `protected_consents` | 25 OTS | **A** | O+S | S | `welfare` | 25:688 |
| `exposure_cap_overrides` | 25 OTS | **V** | T+S | T | `tenant_content` ¹ | 25:709 |
| `exposure_session_entries` | 25 OTS | **A** | O+S | S | `welfare` ¹ | 25:730 |
| `exposure_counters` | 25 OTS | P | O+S | S | `projection` ¹ | 25:748 |
| `welfare_requests` | 25 OTS | M | O+S | S | `welfare` | 25:763 |
| `counselling_referrals` | 25 OTS | M | O+S | S | `welfare` ¹ | 25:788 |
| `no_penalty_audits` | 25 OTS | **A** | O+S | N | `permanent` ¹ | 25:806 |
| `commitments` | 25 OTS | M | S+Pub | N | `permanent` ¹ | 25:821 |
| `commitment_versions` | 25 OTS | **V** | S | N | `permanent` ¹ | 25:840 |
| `enforcement_controls` | 25 OTS | R | S | N | `permanent` ¹ | 25:861 |
| `enforcement_test_results` | 25 OTS | **A** | S | N | `operational_log_400d` | 25:880 |
| `commitment_parameters` | 25 OTS | **V** | S+Pub | N | `permanent` ¹ | 25:900 |
| `commitment_signoffs` | 25 OTS | **A** | S | N | `permanent` ¹ | 25:947 |
| `commitment_status_events` | 25 OTS | **A** | S+Pub | N | `permanent` ¹ | 25:965 |
| `commitment_claims` | 25 OTS | P | S | N | `projection` ¹ | 25:979 |
| `queue_definitions` | 25 OTS | R | S | N | `reference` ¹ | 25:992 |
| `queue_items` | 25 OTS | P | T+S | Ps | `projection` ¹ | 25:1009 |
| `decision_samples` | 25 OTS | **A** | O+S | N | `standing_case` (`35` R-121) | 25:1038 |
| `decision_sample_items` | 25 OTS | **A** | O+S | N | `standing_case` (`35` R-121) | 25:1038 |
| `moderation_reports` (v2) | 25 OTS | M | S+Pub | I | `ts_case` (`35` R-121) | 25:1059 |
| `moderation_actions` (v2) | 25 OTS | **A** | S+Pub | Ps | `ts_case` (`35` R-121) | 25:1059 |

### 3.17 `platform` · 26 Platform (38 tables)

| Table | Owner | Write | Scope | PII | Retention category | Src |
|---|---|---|---|---|---|---|
| `outbox_events` | 26 PLT | **A** | S | Ps | `outbox_event` | 26:420 |
| `outbox_pending` | 26 PLT | E | Sys | N | `ephemeral` | 26:451 |
| `consumer_receipts` | 26 PLT | M | S | N | `operational_log_400d` | 26:466 |
| `job_runs` | 26 PLT | M | S | N | `operational_log_400d`; no-op runs of sub-hourly jobs: target `noop_short_cadence`, 7 days (`35` R-139) | 26:492 |
| `job_run_daily_counts` | 26 PLT | M | S | N | `operational_log_400d` (rollup of no-op runs: job, day, outcome, count, total duration) | `35` R-139 |
| `retention_deferrals` | 26 PLT | M | S | Ps | `legal_hold_record` (rows held back from erasure by a legal hold, `35` R-122) | `35` R-122 |
| `schedules` | 26 PLT | M | S | N | `permanent` | 26:519 |
| `webhook_inbox` | 26 PLT | **A** | S | S | `webhook_payload_<provider>` | 26:540 |
| `idempotency_keys` | 26 PLT | E | Sys | N | `ephemeral` | 26:561 |
| `reference_codes` | 26 PLT | E | S | N | `ephemeral` | 26:581 |
| `audit_log` | 26 PLT | **A** | T+O+S | Ps | `audit_log` | 26:601 |
| `audit_daily_rollups` | 26 PLT | P | T+S | T | `audit_log` | 26:638 |
| `files` | 26 PLT | M | T+O+S+Pub | I | `per_owner_policy` | 26:658 |
| `retention_policies` | 26 PLT | **V** | O+S+Pub | N | `permanent` | 26:696 |
| `retention_targets` | 26 PLT | R | S | N | `reference` ¹ | 26:725 |
| `legal_holds` | 26 PLT | M | S | Ps | `legal_hold_record` | 26:745 |
| `deletion_receipts` | 26 PLT | **A** | T+O+S | Ps | `permanent` | 26:766 |
| `sla_definitions` | 26 PLT | **V** | S+Auth | N | `permanent` | 26:795 |
| `sla_clocks` | 26 PLT | M | T+O+S | Ps | `sla_history` | 26:825 |
| `sla_clock_events` | 26 PLT | **A** | O+T+S | N | `sla_history` | 26:862 |
| `business_calendars` | 26 PLT | R | Auth | N | `reference` | 26:882 |
| `business_calendar_holidays` | 26 PLT | R | Auth | N | `reference` | 26:882 |
| `feature_flags` | 26 PLT | M | S | N | `permanent` | 26:913 |
| `feature_flag_versions` | 26 PLT | **A** | S | N | `permanent` | 26:913 |
| `config_parameters` | 26 PLT | M | S+Pub | N | `permanent` | 26:945 |
| `config_parameter_versions` | 26 PLT | **A** | S+Pub | N | `permanent` | 26:945 |
| `countries` | 26 PLT | R | Pub | N | `reference` ¹ | 26:983 |
| `currencies` | 26 PLT | R | Pub | N | `reference` ¹ | 26:983 |
| `languages` | 26 PLT | R | Pub | N | `reference` ¹ | 26:983 |
| `search_documents` | 26 PLT | P | Pub+O+T+S | T | `projection` | 26:993 |
| `analytics_consents` | 26 PLT | **A** | O+S | Ps | `analytics_consent` | 26:1020 |
| `analytics_events` | 26 PLT | E | Sys | Ps | `analytics_event` | 26:1036 |
| `tenant_security_profiles` | 26 PLT | M | T+S | Ps | `operational` | 26:1058 |
| `security_assessments` | 26 PLT | M | T+S | T | `security_record` | 26:1074 |
| `security_findings` | 26 PLT | M | T+S | T | `security_record` | 26:1074 |
| `incidents` | 26 PLT | M | T+Pub | T | `incident_record` | 26:1097 |
| `incident_updates` | 26 PLT | **A** | T+Pub | T | `incident_record` | 26:1097 |
| `maintenance_windows` | 26 PLT | M | T+Pub | T | `incident_record` | 26:1097 |
| `rate_limit_counters` | 26 PLT | E | Sys | N | `ephemeral` | 26:1139 |
| `change_proposals` | 26 PLT | M | S | N | `security_record` | 26:1155 |


---

## 4. Retention and deletion schedule

### 4.1 Rules

1. **Every table has exactly one retention category** (§3), and every category has exactly one published row in `platform.retention_policies` (26) with `trigger_basis`, `retain_days` (or null = life of account or a trigger), `legal_basis`, and E-49 / L-20 / S-14 texts. Values are D-08's; until Legal closes D-08 every policy carries `is_provisional = true` and E-49 labels it "pending legal review".
2. **Owning modules erase their own data.** Each category's `platform.retention_targets` rows name the owner's `candidates_function` and `erase_function` (`00` §2); 26 only schedules, checks legal holds and writes receipts (26 §4.7).
3. **Erase modes:** `delete` (row gone), `redact` (personal or content columns nulled or replaced by "erased", pseudonymous row kept so ledgers stay consistent, `00` §8.3), `object_delete` (storage object deleted, `files` row kept with `deleted_at` and receipt), `drop_partition` (monthly partitions of `platform.audit_log` and the outbox archive).
4. **Append-only tables are never edited to erase.** Their personal text sits in an **A·e** companion that `app_retention` deletes; the ledger keeps the hash (`00` §8.4).
5. **Every deletion has a receipt** in `platform.deletion_receipts` (counts, bytes, scope digest, no personal data). Receipts are permanent. Practitioner-visible receipts appear on E-49; tenant-content receipts produce a signed deletion certificate on L-20 (C16).
6. **Lag is a promise.** Due data is deleted within `platform.retention_max_lag_days` (7); the oldest overdue candidate is an internal metric (`LG-DELETE-ONTIME`, §8.4) and an alert to `data_owner`.
7. **Shortening a practitioner-visible period** needs `platform.retention_shortening_notice_days` (30) of notice; lengthening one is a DR (`RETENTION/publish`, 26 §3.5) because it changes how long records live.
8. **Projections** (category `projection`) hold no independent data: when a source row is erased the projection is rebuilt or its row deleted by the same handler. A projection that outlives its source is a defect (DQ-L5).
9. **Backups** contain erased data until they age out (13 months maximum). Restores replay deletions before the database is reopened (§5.3). E-49, S-14 and L-20 certificates say so in plain words, rendered from the backup parameters; Legal confirms the period under D-08 (`35` R-130).
10. **Legal holds win over erasure in every path** (`35` R-122): the retention executor, `RequestFileDeletion`, every `iam.account_deletion.completed` handler, 24's privacy erasure path, owner self-deletes and tenant-content deletion all call the kernel query `platform.IsUnderLegalHold(scope)` first. Held rows are not erased: the handler writes a receipt with `status = 'held'` (counts only, no matter reference) and a `platform.retention_deferrals` row; the executor erases them when the hold is released, writing a normal receipt.
11. **Provisional values ship** (`35` R-132, R-166): each period below is built as a policy with `is_provisional = true` and E-49 says "pending legal review"; D-08 changes values without a schema change.

### 4.2 Category catalogue

The codes below are the canonical `platform.retention_policies.category_code` values (`35` R-121, ADR-0023), seeded by 26. Module-declared codes are kept verbatim; 26's illustrative list (`identity_document`, `pay_record`, `tax_record`, `evidence_item` and others) is deleted, see §11 X-1. `unspecified` is a build-time placeholder only: CI (DQ-S4) fails a production migration that uses it or a table line without `Retention:`. Periods are proposals or module statements pending D-08; parameter names are those of the owning module. Trigger basis values are 26's `retention_policies.trigger_basis` enum; text in brackets says which instant applies.

| Family | Category code | Tables | Trigger basis | Period (parameter) | Erase mode | Shown on | Declared by |
|---|---|---|---|---|---|---|---|
| Account and access | `account_core` | 8 | account_deleted | Life of account; at deletion PII columns nulled, pseudonymous row kept for the life of the platform | redact | E-49 | 10, 11 (`00` §8.3) |
| Account and access | `account_pii` | 9 | account_deleted (or removal) | Erased at account deletion or when the practitioner removes the item | delete / redact | E-49 | 10, 11, 22, 19 |
| Account and access | `session_context` | 1 | created (session end) | `iam.session_context_retention_days` (90) | delete | E-49 | 10; 26 example code |
| Account and access | `ephemeral` | 16 | created (TTL counted from expiry) | Per-table TTL parameter, never more than 90 days (codes 24 h, idempotency 24 h, drafts 7–30 days, share links 90 days); the period is set per target, so 19's former 90-day `ephemeral` is this code (`35` R-121) | delete | — | every module |
| Account and access | `invitation` | 1 | decision (terminal state) | 90 days, then email erased | redact | — | 10 |
| Account and access | `access_history` | 5 | decision | `iam.access_history_retention_years` (7, SOC 2 evidence, D-14) | delete | L-19 slice | 10 |
| Account and access | `staff_record` | 1 | decision (contract end) | `iam.staff_record_retention_years` | redact | — | 10 |
| Account and access | `api_credential` | 2 | decision (revocation or expiry) | 2 years | delete | L-17 | 10 |
| Account and access | `closure_record` | 1 | decision (deletion completed) | `iam.closure_record_retention_years`; no PII after completion | delete | E-51 | 10 |
| Account and access | `data_export` | 1 | created | File: 7-day link (`iam.data_export_link_days`); request row 90 days after link expiry | object_delete / delete | E-49 | 10; 26 example code |
| Supply and vetting | `cv_document` | 1 | account_deleted / superseded | On request (E-49) or account deletion; superseded CVs after `profile.cv_superseded_retention_days` | object_delete + redact | E-49 | 11; 26 example code |
| Supply and vetting | `credential_evidence` | 3 | account_deleted / decision | Life of account + D-08 evidence period; non-accepted applicants per D-08 | redact | E-49 | 11 |
| Supply and vetting | `biometric_result` | 1 | decision | Result: life of account; vendor copy deleted on `vendor_data_delete_on` (no images ever stored, C15) | redact + vendor delete | E-49, M-06 | 11; 26 example code |
| Supply and vetting | `applicant_evidence` | 8 | decision | `vetting.application_retention_days` after decision (provisional 365 days for reasoning on non-admitted applicants, `35` R-132), then reasoning texts erased; counts and hashes kept | redact | E-49 | 12 |
| Supply and vetting | `screening_recording` | 1 | decision | Provisional 30 days (`35` R-132; D-08 pending Legal); deletion date shown to the owner | object_delete | E-14, E-49 | 12; 26 example code |
| Supply and vetting | `qualification_answer` | 2 | decision | D-08 (pending Legal); results that became Record facts move to `record_core` | redact | E-49 | 12, 15; 26 example code |
| Tenant and contract | `lead_data` | 1 | last_activity | `labs.lead_retention_days` for unconverted leads | delete | — | 13 |
| Tenant and contract | `tenant_content` | 13 | sow_retention_end | SOW retention (C16, L-20): content redacted, metadata kept, deletion certificate issued | redact + object_delete | L-20, L-15 | 13, 14, 15, 20, 25 |
| Tenant and contract | `item_content` | 1 | sow_retention_end | As `tenant_content`; items marked `content_deleted` | redact + object_delete | L-20 | 15; 26 example code |
| Tenant and contract | `brief_submission` | 1 | sow_retention_end / decision | Tenant items: SOW retention; qualification payloads: D-08 | delete | L-20, E-49 | 15; 26 example code |
| Tenant and contract | `delivery_content` | 1 | sow_retention_end | Delivered objects until `delivery_files.retention_until`; manifest rows kept | object_delete | L-15, L-20 | 21 (renamed from `tenant_delivery_content`, `35` R-121); 26 example code |
| Tenant and contract | `contract_records` | 7 | statutory_period_end | One parameter proposed: `labs.contract_retention_years` (modules state 6 y, 7 y and "legal period", see §11) | redact | E-49, L-20 | 11, 13, 23 |
| Tenant and contract | `finance_records` | 6 | statutory_period_end | `labs.finance_retention_years` (tax law) | redact | L-22 | 13 |
| Tenant and contract | `operational` | 22 | decision (tenant offboarded) | Life of the tenant (+ stated grace: destinations 400 days, webhook endpoints 1 year, account teams 2 years) | delete | L-20 | 10, 13, 21, 22, 24, 26 |
| Staffing and work | `placement_record` | 11 | placement_ended | 7 years after the placement ends (offers never accepted: 2 years) | redact | E-49 | 14, 15 |
| Staffing and work | `staffing_forecast` | 2 | created | 3 years | delete | — | 14 |
| Staffing and work | `subscriber_contact` | 3 | last_activity (unsubscribe or last confirmation) | Waitlist: `staffing.waitlist_retention_months`; unconfirmed `staffing.waitlist_unconfirmed_ttl_hours`; content subscriptions 30 days after unsubscribe | delete | M-19, S-17 | 14, 23 |
| Staffing and work | `match_run` | 2 | created | 2 years, then summarised | delete | — | 14 |
| Staffing and work | `work_log` | 4 | statutory_period_end | Same period as `pay_tax_records` (the Work log is pay evidence) | redact (notes, reasons) | E-31, E-49 | 15; 26 example code |
| Staffing and work | `provenance_metadata` | 2 | — | Life of the platform, pseudonymous IDs only, no content | — | — | 15 |
| Quality | `quality_tenant` | 18 | sow_retention_end | Follows the tenant content; metadata kept | redact | L-20 | 16 |
| Quality | `quality_practitioner` | 10 | account_deleted | Life of account + legal period; texts erased at deletion | redact | E-49 | 16 |
| Quality | `quality_method` | 4 | — | Permanent (public method record) | — | M-33, L-11 | 16 |
| Pay | `pay_tax_records` | 26 | statutory_period_end | Statutory period of the contracting entity; assumed 7 years after the tax year | redact | E-49 | 17, 25 |
| Pay | `pay_operational` | 8 | statutory_period_end | As `pay_tax_records` | delete | — | 17 |
| Pay | `pay_dispute_text` | 1 | account_deleted | Erasable on account deletion once the statutory period for related records allows; hash stays | delete | E-49 | 17 |
| Pay | `pay_reference` | 7 | — | Permanent, public | — | M-10 | 17 |
| Standing and Record | `standing_ledger` | 8 | — | Life of the platform; pseudonymous by construction | — | E-41 (own DRs) | 18 |
| Standing and Record | `standing_text` | 1 | account_deleted | Legal-defence period after account deletion (D-08), then erased; chain stays verifiable (`00` §8.4) | delete | E-49 | 18 |
| Standing and Record | `standing_evidence` | 1 | decision | D-08 (pending) | object_delete | E-41 | 18 |
| Standing and Record | `standing_case` | 14 | decision | D-08 (pending) | redact | E-41 | 18 |
| Standing and Record | `ephemeral_draft` | 1 | created | `standing.appeal_draft_retention_days` (30) | delete | — | 18 |
| Standing and Record | `record_core` | 11 | account_deleted | Life of account; pseudonymous rows kept after deletion (§4.9 of 19) | redact | E-35, E-49 | 12, 19 |
| Standing and Record | `record_text` | 1 | account_deleted | Erased at account deletion | delete | E-49 | 19 |
| Standing and Record | `record_documents` | 2 | account_deleted | Erased at account deletion; letters after deletion verify as "valid at issue" with the signer role only (provisional, `35` R-132; D-08) | object_delete | E-36, E-49 | 19 |
| Publication and service | `ledger_permanent` | 10 | — | Permanent (public method record, freezes, publications) | — | M-20, M-21 | 20 |
| Publication and service | `ledger_live` | 3 | created | `live` and `project` computations: `ledger.live_value_retention_days` (35); freeze, checkpoint and restatement computations permanent | delete | — | 20 |
| Publication and service | `delivery_metadata` | 8 | — | Accepted and superseded batches permanent; schedules project lifetime + `delivery.metadata_retention_years` | — | L-15 | 21 |
| Publication and service | `message_evidence` | 2 | created | Metadata 7 years for categories `pay`, `standing`, `engagements` (evidence of notice, D-08) | delete | E-55 | 22 |
| Publication and service | `message` | 2 | created | 13 months (bodies; in-app items after resolution); erased at account deletion | delete | E-48, E-55 | 22; 26 example code |
| Publication and service | `suppression` | 1 | decision (lift) | 3 years after lift; address hash kept after account deletion | delete | — | 22 |
| Publication and service | `webhook_delivery_log` | 2 | created | 90 days | delete | L-17 | 22 |
| Publication and service | `consent_record` | 2 | decision (revocation or expiry) | Life of consent + 3 years; external contacts erased at revocation | redact | E-49 | 23 |
| Publication and service | `content_feedback` | 1 | created | 13 months | delete | — | 23 |
| Publication and service | `contact_request` | 3 | decision (closure) | Document requests 3 years, press requests 2 years; prospect contacts erased after 12 months | redact | — | 23 |
| Publication and service | `support_ticket_metadata` | 5 | decision (resolution) | Provisional 36 months after resolution (`35` R-132; D-08) | redact | E-54 | 24 |
| Publication and service | `support_ticket_body` | 1 | decision (resolution) | Provisional 13 months after resolution (R-132); earlier on account deletion | redact | E-54, E-49 | 24 |
| Publication and service | `support_ai_answer` | 1 | created | Provisional 90 days if not attached to a ticket (R-132); else as the ticket body | delete | — | 24 |
| Publication and service | `privacy_request_record` | 2 | decision (closure) | Provisional 3 years after closure (evidence of compliance, R-132) | redact | E-49 | 24 |
| Trust and safety | `ts_signal` | 1 | decision | Proposed 2 years after closure of the linked case; 180 days if dismissed | delete | — | 25 |
| Trust and safety | `ts_case` | 8 | decision | Cases with a fraud finding follow `pay_tax_records` (`35` R-129); otherwise proposed 2 years after closure | redact | — | 25 |
| Trust and safety | `welfare` | 4 | decision | D-08 (pending); individual rows readable only by the Welfare lead | delete | E-49 | 25 |
| Trust and safety | `security_event` | 1 | decision | D-08 (pending) | delete | E-50 | 25 |
| Kernel | `outbox_event` | 1 | created | 400 days (`00` §9.2.5), then archived to R2 as JSON lines with a receipt | drop_partition / delete | — | 26; 26 example code |
| Kernel | `operational_log_400d` | 11 | created | 400 days (Ledger audit window). Target `noop_short_cadence`: runs of jobs with a cadence under one hour that did no work (`skipped`, or `succeeded` with `output_summary.items = 0`) are kept 7 days, then rolled into `platform.job_run_daily_counts`; failed, timed-out and non-empty runs keep 400 days (`35` R-139) | delete | — | 12, 15, 21, 22, 25, 26 |
| Kernel | `webhook_payload_<provider>` | 1 | created | Per provider; Didit follows the IDV evidence rule (D-08) | delete | — | 26; 26 example code |
| Kernel | `audit_log` | 2 | created | `platform.audit_retention_years` (provisional 7 years, `35` R-132), regardless of content deletion (L-19) | drop_partition | L-19 | 26; 26 example code |
| Kernel | `analytics_event` | 1 | created | Buffer 7 days after forwarding (`platform.analytics_buffer_days`); PostHog keeps 1 year | delete | S-17 | 26; 26 example code |
| Kernel | `analytics_consent` | 1 | created | 3 years after the last row; on account deletion the rows are kept only until that evidence period ends. One store, `platform.analytics_consents` (keyed hash, surfaces `marketing`, `app`, `labs`, `ops`, with `gpc_signal` and `expires_at`, re-prompt after `content.cookie_consent_months` = 12); `content.cookie_consents` is dropped (`35` R-127) | delete | S-17, E-50 | 26 (23 calls `platform.RecordAnalyticsConsent`) |
| Kernel | `sla_history` | 2 | decision (clock stopped) | 7 years (appeals history, Ledger audit) | delete | — | 26 |
| Kernel | `security_record` | 3 | created | 7 years | delete | L-20 (summaries) | 26 |
| Kernel | `incident_record` | 3 | created | 3 years | delete | S-12 | 26 |
| Kernel | `legal_hold_record` | 2 | decision (release) | 7 years after release (holds and `retention_deferrals`) | delete | — | 26 |
| Kernel | `per_owner_policy` | 1 | — | `platform.files` rows follow the owning row's category through `retention_policy_id` | object_delete | — | 26 |
| Structural | `reference` | 27 | — | Life of the system; no personal data | — | — | all |
| Structural | `permanent` | 34 | — | Life of the system (business, method and governance records) | — | — | all |
| Structural | `projection` | 18 | — | Rebuilt from its sources; erased whenever the source is erased | rebuild | — | all |
| Backup | `deletion_replay` | 0 (R2 objects) | created | 400 days: one JSON line per deletion receipt under `pantheons-backups/deletion-replay/YYYY/MM/DD/` (`35` R-130) | object_delete | — | 26 |
| Structural | `unspecified` | 0 | — | Build-time placeholder only; CI (DQ-S4) fails a production migration that uses it (`35` R-121) | — | — | — |

Totals: 78 categories (plus `deletion_replay` for the R2 replay log) cover 414 tables, net of the two dropped tables and the two added kernel tables. The six formerly `unspecified` tables are assigned by `35` R-121: `staffing.referral_codes` → `account_core`; `staffing.referrals` → `placement_record` (invitee email hash erased under `subscriber_contact`); `ops.decision_samples`, `ops.decision_sample_items` → `standing_case`; `ops.moderation_*` (v2) → `ts_case`. Periods stay `is_provisional` until D-08.

### 4.3 Lifecycle of a personal-data row

Conceptual states (not a `status` column): what happens to any row that carries `D`, `S` or `I` data.

```mermaid
stateDiagram-v2
  [*] --> active : created by owning command
  active --> due : trigger date plus retain_days passed
  active --> erasure_requested : account deletion completed or privacy request erase
  erasure_requested --> held : covered by active legal hold
  due --> held : covered by active legal hold
  held --> due : ReleaseLegalHold, lag clock starts at release
  due --> erased : erase_function as app_retention / receipt
  erasure_requested --> erased : owner handler in its own transaction / receipt
  erased --> in_backup_only : row gone from live database
  in_backup_only --> purged : oldest dump containing it ages out, max 13 months
  purged --> [*]
```

| From | To | Mechanism | Guard | Effect |
|---|---|---|---|---|
| active | due | Owner's `candidates_function` returns the ID | Trigger date known (for example 13's SOW retention end, 10's deletion date) | Candidate in the next daily `RetentionWorkflow` run |
| active | erasure_requested | `iam.account_deletion.completed`, `support` privacy request `erase`, owner command (E-49 "delete my CV") | Closure guard passed (C5: no pay owed, 10 §4.7) | Owner handler runs in its own transaction |
| due, erasure_requested | held | `platform.IsUnderLegalHold(scope)` finds a `platform.legal_holds` row covering practitioner, lab org, project, object or category (`35` R-122) | `status = active` | Not erased; receipt with `status = 'held'` (counts only, no matter reference) and a `platform.retention_deferrals` row; E-49 and L-20 show "Deletion on hold" without the matter reference |
| due, erasure_requested | erased | `erase_function` (`delete`, `redact`, `object_delete`, `drop_partition`) | No covering hold | `deletion_receipts` row; `platform.retention.executed`; 15 marks items `content_deleted`, 21 marks batches, 22 notifies labs |
| erased | in_backup_only | — | — | After the receipt commits, consumer `platform.mirror_deletion_receipt` writes the deletion's IDs to the off-site deletion replay log (§5.1, `35` R-130) |
| in_backup_only | purged | Backup age-out (30 daily, 12 monthly) | — | Replay log entries age out after 400 days (category `deletion_replay`) |

### 4.4 Account deletion: who erases what

`iam.account_deletion.completed` (10) keeps its name and means "IAM has executed the deletion; erasure fan-out begins"; its payload adds `closure_id` (`35` R-123, ADR-0023). 10 keeps a code-declared **eraser registry** beside its exporter registry: 11, 12, 13, 14, 15, 16, 17, 18, 19, 22, 23, 24, 25, 26 (13 for `labs.engagement_notice_acknowledgements`, integration round 2). Each eraser handler is idempotent, calls `platform.IsUnderLegalHold` for the practitioner scope (R-122), erases or defers its own rows, and calls `platform.RecordDeletionReceipt(kind = 'account_deletion', closure_id, module, status in ('erased','scheduled','held'), scheduled_for)`. Job `iam.confirm_account_erasures` (every 15 min) moves `iam.account_closures.status` from `erasing` to `closed` when every registered eraser has a receipt and emits `iam.account_deletion.erasure_confirmed`; if any is missing after `iam.erasure_confirmation_alert_hours` (24) it alerts `data_owner` and opens a C15 incident. The signed-out receipt page lists per-category receipts and scheduled dates (D-08).

```mermaid
sequenceDiagram
  autonumber
  participant IAM as "10 IAM"
  participant OB as Outbox
  participant MODS as "Registered erasers 11 12 13 14 15 16 17 18 19 22 23 24 25 26"
  participant PLT as "26 Platform"
  participant R2 as "R2 deletion replay log"
  participant PH as PostHog
  IAM->>IAM: ExecuteAccountDeletion, GetPayOwed re-check, IsUnderLegalHold check, erase contact values
  IAM->>OB: iam.account_deletion.completed with closure_id
  OB->>MODS: one handler per registered eraser
  MODS->>PLT: IsUnderLegalHold for practitioner scope
  MODS->>MODS: erase or redact own tables, or defer held rows
  MODS->>PLT: RecordDeletionReceipt kind account_deletion, closure_id, status
  OB->>PLT: EraseAnalyticsSubject, also a registered eraser
  PLT->>PH: delete person by keyed distinct hash
  PLT->>R2: mirror receipt and target ids after commit
  IAM->>PLT: iam.confirm_account_erasures job reads receipts per closure
  IAM->>OB: iam.account_deletion.erasure_confirmed when every eraser reported
  IAM->>IAM: closure status closed, receipt shown on signed-out page
```

| Module | Handler (module doc) | Erases | Keeps (pseudonymous) |
|---|---|---|---|
| 10 IAM | `ExecuteAccountDeletion` | Contact values, session contexts, MFA codes, export files | `iam.users` row with `status = deleted`, closure record without PII |
| 11 Profile | `ClosePractitioner` → `ErasePractitionerPii` | `practitioner_identities`, CV files and parse results, experience and education, links, taxonomy suggestions; Didit deletion request | `practitioners` row with PII nulled; credential verification facts per D-08 |
| 12 Vetting | `EraseApplicantTexts` | `vetting_texts`, free-text columns, AI assist summaries | Applications, decisions, results with hashes and counts |
| 14 Staffing | `onAccountDeleted` | `candidate_features`, waitlist emails, referral emails and notes | Memberships `inactive`, placements, notices, signatures (contract evidence) |
| 15 Work | `EraseWorkPersonalData` | Drafts, `work_log_notes`, time-correction reasons, problem-report descriptions | Briefs, submissions, Work log events (pay evidence) |
| 16 Quality | `onAccountDeleted` | The practitioner's `quality_texts` bodies | Reviews, challenges, verdicts |
| 17 Pay | consumer of `iam.account_deletion.completed` | Payout methods `removed`; dispute texts when D-08 allows | Payee, lines, statements, tax records for the statutory period |
| 18 Standing | `onAccountDeleted` | Appeal drafts now; `decision_record_texts` when the legal-defence period ends | DRs, citations, Standing events |
| 19 Record | `EraseOnAccountDeletion` | `record_texts`, PDFs; revokes codes and share links | Entries, levels, verify code rows; letters answer "valid at issue" (D-08, Q-2.5) |
| 22 Comms | erasure handler | Queued messages, preferences, quiet hours, in-app items, message bodies | Message metadata with hashes, suppression hashes |
| 23 Content | `content.on_account_deleted` | Consents (withdrawal path), subscriptions, feedback links | `legal_acceptances` for the legal period |
| 24 Support | `support.on_account_deleted` | Ticket bodies, subjects, emails, rating comments, AI answers | Ticket metadata and events |
| 25 Ops | `ops.on_account_deleted` (`35` R-124) | Welfare requests and counselling referrals per the `welfare` policy, protected consents, exposure entries | Case records under `ts_case` |
| 26 Platform | `EraseAnalyticsSubject` | PostHog person, search documents, consent rows after the evidence period | Audit rows (pseudonymous), receipts |

10's published consumer list for this event is generated from the eraser registry (`35` R-123, R-124), so it now names all fourteen erasers (13 added in integration round 2). Completion is aggregated (resolving 32's CF-08): `iam.confirm_account_erasures` closes the closure only when every registered eraser's receipt exists (`erased`, `scheduled` or `held`); a dead letter in any eraser (including 22, 23 and 24) shows as a missing receipt; DQ-P3 alerts after 24 h.

### 4.5 Tenant content deletion (C16, L-20)

```mermaid
flowchart TB
  END["13 project complete<br/>SOW retention end date fixed"] --> DUE["retention_policies tenant_content<br/>trigger sow_retention_end"]
  DUE --> HOLD{"legal hold on lab org,<br/>project or category?"}
  HOLD -->|"yes"| SHOW["L-20 shows Deletion on hold"]
  HOLD -->|"no"| ERASE["owners erase in batches"]
  ERASE --> W15["15 items content redacted,<br/>status content_deleted"]
  ERASE --> W16["16 quality_tenant texts and gold content"]
  ERASE --> W21["21 delivered objects deleted,<br/>manifest rows kept"]
  ERASE --> W13["13 Standards, scopes,<br/>training modules content"]
  ERASE --> W20["20 project Ledger exports"]
  W15 --> REC["deletion_receipts per batch"]
  W16 --> REC
  W21 --> REC
  W13 --> REC
  W20 --> REC
  REC --> CERT["signed deletion certificate<br/>bucket certificates, L-20 and L-15"]
  CERT --> NOTE["22 notifies lab security contacts"]
```

Metadata survives (item IDs, counts, hashes, datasheets, verdict versions) so pay provenance, Record entries and the Ledger stay consistent; the certificate lists categories, counts and the scope digest. Delivered copies the lab already holds are outside our control and the certificate says so.

### 4.6 Legal holds

| Aspect | Rule |
|---|---|
| Store | `platform.legal_holds` only. Scopes: `practitioner`, `lab_org`, `project`, `object`, `category`; optional `category_codes` |
| Who | `legal_approver` places and releases (26 §3.6); audit only, no event (holds are confidential) |
| Effect on retention | The daily executor skips covered candidates and counts them; the C15 lag clock starts at release |
| Effect on account deletion and privacy erasure | Every erasure path calls the kernel query `platform.IsUnderLegalHold(scope)` before erasing: the retention executor, `RequestFileDeletion`, every `iam.account_deletion.completed` handler, 24's privacy erasure path, owner self-deletes, tenant-content deletion. Held rows get a receipt with `status = 'held'` (counts only) and a `platform.retention_deferrals` row; the executor erases them at release with a normal receipt. A pgTAP test asserts that every registered `erase_function` calls the check (DQ-P3) (`35` R-122) |
| Effect on backups | None: holds preserve live data; backups are not a hold mechanism and are never extended for a hold |
| Effect on 13's project pause reason `legal_hold` | A project paused for `legal_hold` should also get a `project`-scope hold when content must be preserved; the pause alone does not stop deletion |
| Column-level holds | None. `standing.evidence_items.is_legal_hold` is removed; an `object`-scope hold replaces it (`35` R-122, §11 X-4) |
| Visibility | E-49 / L-20 show "Deletion on hold" with no matter reference; the receipt counts held items without IDs |

---

## 5. Backup, restore and data residency

### 5.1 Backup inventory

Ownership (`35` R-130, ADR-0028): **34 owns** what is backed up, how long copies age, erasure semantics and disclosure; **`33` owns** the runner, credentials, mechanics, verification, drills and runbook RB-06.

| What | How | When | Kept | Encryption | Where | Owner |
|---|---|---|---|---|---|---|
| Postgres (whole database incl. `auth`, plus a role dump) | `pg_dump -Fc` by the GitHub Actions workflow `backup.yml` as login role `backup_reader` through the session pooler (Workers cannot run `pg_dump`); not a `platform.schedules` row | Daily 03:17 UTC (after retention and chain verification), and before every production migration (`db/predeploy/<sha>/`, kept 30 days) | 30 daily + 12 monthly (`platform.backup_daily_copies`, `platform.backup_monthly_copies`) | `age` to two recipients: the founder's offline identity and a drill key in Doppler `backup` (application-encrypted columns stay ciphertext because KEKs are escrowed only to the offline identity) | R2 `pantheons-backups/db/`, 30-day bucket lock **[verify]** | `33` (runner); heartbeat H4 sent by the workflow after verification |
| Supabase platform backups | Supabase Pro daily | Daily | 7 days (Pro) | Supabase-managed | Supabase | From the Pro upgrade (first signed SOW or first pay run, ADR-0002) |
| Storage objects that cannot be rebuilt (`evidence`, `statements`, `tax-forms`, `record-documents`, `certificates`, `diligence`, `cv-documents` as a whole bucket) | Incremental per-object copy of objects listed in `platform.files`; objects whose `platform.files.deleted_at` is set are removed from the copy in the same run | Same run as the dump | Same ages as dumps | `age` (two recipients, as above) | R2 `pantheons-backups/storage/` | `33` (runner), 34 (scope) |
| Outbox archive (rows older than 400 days) | JSON lines per month, receipt `kind = outbox_archive` | Monthly | As `audit_log` (7 years provisional) | R2 server-side | R2 `pantheons-backups/outbox/` | 26 |
| Deletion replay log | After every deletion receipt commits, consumer `platform.mirror_deletion_receipt` writes one JSON line (receipt id, target, erase function, pseudonymous ids or object keys, `executed_at`), retried like any consumer | Written with every receipt | 400 days (category `deletion_replay`) | `age` | R2 `pantheons-backups/deletion-replay/YYYY/MM/DD/` | 26 |
| Not backed up, by design | `item-content`, `deliveries`, `screening`, `data-exports`, `ledger-exports`, `audit-exports`, `support-attachments`, analytics buffer, ephemeral tables | — | — | — | — | Re-supplied by the lab, rebuilt from source, or deliberately unrecoverable |

Free-tier fit: R2's 10 GB-month allowance covers the dumps and object copies until the database passes about 350 MB (`02` row 5 trigger, ADR-0002's Pro trigger). Paid-upgrade trigger (recorded in `02`): R2 storage alert at 7 GB; > 10 GB → $0.015/GB-month (`35` R-150); PITR only when a lab contract requires RPO < 24 h (ADR-0002 decision 7).

Targets (`01` §3.4): RPO ≤ 24 h, RTO ≤ 8 h. **Drills** (`35` R-130): monthly and unattended, into a local Supabase stack inside the runner (the Free plan's two projects are both in use), replay included; a drill without replay fails; a quarterly founder drill with the offline identity; results recorded through `platform.record_restore_drill` (CI token); no successful drill in 35 days breaks heartbeat H3.

### 5.2 Restore runbook (with deletion replay)

```mermaid
sequenceDiagram
  autonumber
  participant OPS as "Founder or security_admin"
  participant R2 as "R2 pantheons-backups"
  participant SCR as "Scratch or new project"
  participant PLT as "26 restore tooling"
  OPS->>R2: pick dump at time T, decrypt with offline age identity or drill key
  OPS->>SCR: pg_restore, app traffic still pointed at maintenance page
  PLT->>R2: list deletion-replay entries with executed_at after T
  loop each replay entry in executed_at order
    PLT->>SCR: owner erase_function for the listed ids as app_retention
  end
  PLT->>SCR: run retention once with as_of now
  PLT->>SCR: integrity checks, DR chain full, pay journal, frozen Ledger
  PLT->>SCR: outbox relay resumes, DeliverEvent treats unknown event ids as no-op
  OPS->>SCR: switch traffic, record drill or incident in ops log
```

1. **Restore point.** Choose the newest dump before the incident. Data written between the dump and the incident is lost (RPO); pay runs and payouts are re-derived from provider reports by 17's reconciliation (`pay.reconcile_subledger`), never by re-running payouts.
2. **Deletion replay before reopening.** Every deletion executed after the dump time is re-applied from the replay log as `app_retention`, so a restore never resurrects erased personal data or deleted tenant content (C15, C16). Receipts already exist for these deletions; the replay writes `kind = retention` receipts with a `restore_replay` note.
3. **Retention once, then integrity checks** before traffic returns: DR hash chain (`standing.verify_chain` full), pay journal balance and sub-ledger (`pay.reconcile_ledger_integrity`, `pay.reconcile_subledger`), Ledger frozen snapshots (`ledger.verify_frozen_snapshots`), and the nightly consistency checks of §10.
4. **Outbox.** Events recorded after the dump are gone with their state changes; events already delivered to external parties (lab webhooks, emails) may refer to state that no longer exists. The restore incident notice (S-08, L-20) lists the window; consumers are idempotent by `consumer_receipts` and `DeliverEvent` treats an unknown event id as a no-op, so re-relay is safe.
5. **Drill.** See §5.1: monthly unattended in the runner, quarterly by the founder, recorded with duration (RTO evidence) and the replay count. A drill that skips the replay is a failed drill. Mechanics and RB-06 are `33`'s.

### 5.3 Erasure and backups

- Backups are "beyond use": encrypted, access limited to the holders of the two `age` identities (the drill key's readers can already read the live database), never queried, never restored except under §5.2.
- E-49, S-14 and L-20 certificates state that erased data may remain in encrypted backups until they age out and is re-deleted automatically if a backup is ever restored. The period renders from the backup retention parameters (`platform.backup_daily_copies`, `platform.backup_monthly_copies`), never hand-typed (`00` §13); Legal confirms the period under D-08 (`35` R-130).
- Lab deletion certificates (C16) state the same, with the date by which the last backup containing the content will have aged out.

### 5.4 Data residency

| Store | Region | Notes |
|---|---|---|
| Supabase project (Postgres, Auth, Storage) | `us-east-1` [assumption, `02` §3.1] | One region per environment at MVP (`00` §4). `platform.tenant_security_profiles.data_region` and `storage_region` show it on L-20 |
| Workers compute | Smart Placement near the database | Requests from any region; no data at rest except KV rate-limit counters (no personal data) |
| R2 backups | Location hint ENAM (North America) [assumption] | Same jurisdiction as the primary to avoid an extra transfer |
| PostHog | **EU Cloud** (ADR-0008, `35` R-155): same free plan; simplifies EU/UK transfer terms; revisit only if D-43 finds a contractual blocker | Only keyed hashes and registered properties leave |
| Resend, Sentry, Didit, Stripe, Anthropic | Vendor regions | Listed on S-18 with transfer mechanism (no helpdesk vendor at MVP, ADR-0021) |

Transfers: practitioners are global; EU/UK personal data reaches US processors under the transfer terms Legal chooses (D-02, D-43). Per-tenant region pinning (a second Supabase project per region, tenant routing by `lab_org_id`) is a v1+ paid-upgrade trigger: the first SOW that requires in-region storage. The data map makes the split mechanical: tenant-content categories (`tenant_content`, `item_content`, `delivery_content`, `quality_tenant`) move with the tenant; practitioner-owned schemas stay global.

---

## 6. Reporting views (`rv_*`)

### 6.1 Contract

`20_open_ledger.md` §8.2 sets the contract and delegates the catalogue to this section. Restated with the additions this document makes:

1. Named `<schema>.rv_<name>`; a breaking change creates `rv_<name>_v2`; the old view stays while any active metric definition version pins it.
2. Created `with (security_invoker = true, security_barrier = true)`; `select` granted to `app_system` only. Never granted to `anon`, `authenticated` or lab roles. (20 says `security_invoker`; 26 says `security_barrier`; both apply, §11 X-8.)
3. **Row grain, not pre-aggregated.** One row per fact (line revision, clock, appeal, placement…) with `recorded_at` and event instants, so 20 can compute "as of T", input digests per privacy unit, and its own suppression. Aggregate views (weekly counts, compliance rates) are not reporting views; they are metric definitions in 20.
4. Pseudonymous: typed-ID UUIDs only (`practitioner_id` allowed because only `app_system` reads it), no names, emails, free text or country of residence; dimensions as keys (`field_id`, `level`, `region_group`, `lab_org_id`, `project_id`, `engagement_length_band`).
5. Money as `amount_minor` + `currency` + `reporting_amount_minor` at the owning pay run's locked FX.
6. Owner writes a contract test that 20's `dry_run` runs in CI; the view's column list is part of the owner's migration and of this catalogue.
7. Labs and the public never read a view: they read `ledger.audience_figures` (suppressed) through `GetLedgerFigure`, or an owner query with its own suppression.

### 6.2 Flow from views to audiences

```mermaid
flowchart LR
  subgraph SRC["Owner schemas, rv_ views, app_system only"]
    V1["pay.rv_pay_lines, rv_pay_runs,<br/>rv_pay_cycles, rv_late_incidents"]
    V2["staffing.rv_offers, rv_placements,<br/>rv_placement_endings, rv_rate_changes"]
    V3["vetting.rv_applications"]
    V4["standing.rv_restrictions, rv_appeals"]
    V5["quality.rv_project_agreement,<br/>rv_project_gold_accuracy, rv_review_challenges"]
    V6["delivery.rv_batch_timeliness,<br/>support.rv_ticket_first_reply"]
    V7["platform.rv_sla_clock_history"]
  end
  subgraph LEDG["20 Open Ledger"]
    C["metric functions<br/>fn_lg_key_vN as of T"]
    DQ["data-quality checks"]
    DC["disclosure control<br/>k, complementary, dominance"]
    AF["audience_figures<br/>published_figures"]
  end
  SRC --> C --> DQ --> DC --> AF
  AF -->|"public_live, public_quarterly"| PUB["M-20, M-21, M-08, S-12,<br/>every figure component"]
  AF -->|"lab_project, k 5"| LABV["L-18, L-01, L-11, L-15"]
  AF -->|"staff"| OPSV["A-01, A-26, A-27, A-11"]
  SRC -->|"25 jobs read directly"| OTSJ["ops.no_penalty_audit,<br/>ops.compute_rule_precision"]
```

### 6.3 Catalogue

Status: **declared** = specified in the owner's document; **required** = 20 needs it and the owner has not specified it; **rename** = declared under a name that differs from 20's (resolution in §11 X-7); **non-row** = declared pre-aggregated, against rule 3.

| View | Owner | Status | Grain | Practitioner ID | Feeds (metrics) | Consumers |
|---|---|---|---|---|---|---|
| `iam.rv_account_closures` | 10 | required (proposed here) | closure | yes | `LG-CLOSED-OWED` (10 §1.3), export on-time | A-26, A-27 (C5, C15) |
| `iam.rv_data_export_requests` | 10 | required (proposed here) | export request | no | `LG-EXPORT-ONTIME` | A-26 (C15) |
| `profile.rv_practitioner_dimensions` | 11 | required | practitioner × validity interval | yes | breakdowns by field, `region_group`, level join | 20 (all person metrics) |
| `profile.rv_credentials` | 11 | required | credential × status change | yes | `LG-CRED-VER` | M-20, L-18, A-26 |
| `profile.rv_availability` | 11 | required | practitioner × snooze interval | yes | `LG-OFFERED` denominator | 20 |
| `profile.rv_credential_mix` | 11 | declared, non-row | credential type × field × day | no | datasheet "Who" section (21) | L-16 via 21 query |
| `profile.rv_credential_verification_turnaround` | 11 | declared | verification | no | credential turnaround (D-64 candidate) | A-26 |
| `profile.rv_pool_by_field` | 11 | declared, non-row | field × day | no | supply counts | A-05 |
| `vetting.rv_applications` | 12 | declared | application | yes | `LG-TTFE`, `LG-APP-SLA` | M-20, A-26 |
| `vetting.rv_application_decisions` | 12 | declared | decision | no | decision days, fairness by `region_group` | A-26, A-02 |
| `vetting.rv_qualification_time` | 12 | declared | qualification version | no | `LG-EST-ACT` input | A-26 |
| `vetting.rv_qualification_outcomes` | 12 | declared, non-row | band × field × `region_group` | no | fairness check (n ≥ 30) | A-26 |
| `vetting.rv_eligibility_requests` | 12 | declared, non-row | country × day | no | S-11 demand (D-64) | A-05 |
| `labs.rv_engagements` | 13 | required | engagement | no | `LG-SECTOR` (owner of the sector label) | M-20, A-26 |
| `labs.rv_standard_releases` | 13 | required | release | no | `LG-RULE-GRACE` | L-18, M-20, A-26 |
| `labs.rv_invoices` | 13 | required | invoice line | no | `LG-PAY-SHARE`, KPI revenue | L-18 (D-32), staff |
| `staffing.rv_offers` | 14 | rename (14: `rv_offers_weekly`, non-row) | offer | yes | `LG-OFFERED` | M-20, A-05 |
| `staffing.rv_panel_memberships` | 14 | required | membership × status change | yes | `LG-OFFERED` denominator, KPI admissions | 20 |
| `staffing.rv_placements` | 14 | required | placement | yes | `LG-TTFE`, KPI fill time | 20 |
| `staffing.rv_placement_endings` | 14 | rename (14: `rv_ending_notice_compliance`, non-row) | ended placement | yes | `LG-NOTICE` | M-20, L-18 |
| `staffing.rv_rate_changes` | 14 | declared | locked-rate change | no | `LG-RATE-CHG` | M-20, L-18 |
| `staffing.rv_expected_waits` | 14 | rename (14: `rv_wait_published_vs_realised`, non-row) | publication | no | `LG-WAIT`, wait accuracy | M-19, M-20 |
| `staffing.rv_time_to_first_engagement` | 14 | declared, non-row; drop | — | — | duplicates `LG-TTFE` (20 joins 12 and 17) | — |
| `staffing.rv_sector_disclosure` | 14 | declared; drop | — | — | duplicates `labs.rv_engagements` | — |
| `work.rv_work_sessions` | 15 | required | work session | yes | `LG-QUAL-PAID`, `LG-EST-ACT` | M-20, A-26 |
| `work.rv_brief_reservations` | 15 | required | reservation | yes | `LG-OFFERED` numerator | 20 |
| `quality.rv_project_agreement` | 16 | rename (20: `rv_agreement_snapshots`) | snapshot | no | `LG-IAA` | M-20, M-33, L-11, L-18 |
| `quality.rv_project_gold_accuracy` | 16 | rename (20: `rv_gold_accuracy`) | snapshot | no | `LG-GOLD` | M-20, L-11, L-18 |
| `quality.rv_review_challenges` | 16 | rename (20: `rv_reviews_and_challenges`), non-row | must become one row per decisive review and challenge with `clock_id` | yes | `LG-REF-REV`, `LG-CHAL-SLA` | M-20, A-26 |
| `quality.rv_review_coverage` | 16 | declared | engagement × period | no | sampling coverage | L-11 (through 16's query with k), A-11 |
| `pay.rv_pay_lines` | 17 | declared | line revision | yes | `LG-ACTIVE`, `LG-HRS-MED`, `LG-PAY-MED`, `LG-PAY-RANGE`, `LG-QUAL-PAID`, `LG-LATE-COMP`, `LG-PAY-SHARE`, KPIs | M-20, L-18, A-26 |
| `pay.rv_pay_runs` | 17 | declared | run item | no | `LG-ONTIME`, DQ `reconciles_with_owner_total` | M-20, S-12, A-26 |
| `pay.rv_pay_cycles` | 17 | declared | cycle | no | DQ `period_closed` | 20 |
| `pay.rv_late_incidents` | 17 | declared | incident | no | `LG-LATE-COMP` | M-20 |
| `pay.rv_holds` | 17 | declared | hold | no | `LG-HOLD-AGED`, held released vs forfeited | A-01, A-26 |
| `pay.rv_pay_disputes` | 17 | declared | pay query | no | pay-query decision SLA | A-26 |
| `pay.rv_journal_postings` | 17 | required (proposed here) | posting | no | KPI gross margin (payout fees) | staff only |
| `standing.rv_account_reviews` | 18 | declared | account review | no | held-aside duration | A-26 |
| `standing.rv_restrictions` | 18 | declared | restriction | no | `LG-REMOVALS` | M-20, L-18 |
| `standing.rv_appeals` | 18 | declared | appeal | no | `LG-APPEALS` | M-20, L-18 |
| `standing.rv_decision_counts` | 18 | declared, non-row | day × action × module | no | DR coverage, control-bypass reconciliation | A-26, A-27 |
| `standing.rv_outcome_feedback` | 18 | declared | decision | no | reasoning clarity (internal) | A-26 |
| `record.rv_levels` | 19 | declared | level assignment | yes | level breakdowns, M-08 counts | M-08, A-26 |
| `record.rv_promotions` | 19 | declared | promotion application | no | C18 promotion SLA | A-26 |
| `record.rv_letters` | 19 | declared | letter request | no | C11 days to sign | A-26 |
| `record.rv_sharing` | 19 | declared | practitioner | yes | share and revocation rates | A-26 |
| `record.rv_verifications` | 19 | declared, non-row | day × result | no | verify lookups | A-26 |
| `record.rv_descriptions` | 19 | declared | engagement | no | C11/C13 description approval | A-26 |
| `delivery.rv_batch_timeliness` | 21 | declared | batch | no | `LG-DLV-ONTIME`, `LG-DLV-REWORK`, `LG-ITEMS-ACC`, `LG-TTFD` | L-01, L-15, L-18, A-26 |
| `comms.rv_rights_notice_delivery` | 22 | rename (22: `comms.v_rights_notice_delivery`) | rights message | no | `LG-NOTICE` input (notice delivered on both channels) | 20 |
| `content.rv_press_requests` | 23 | required (proposed here) | press request | no | `LG-PRESS-FORWARDED` (C21) | A-26 |
| `support.rv_ticket_first_reply` | 24 | declared | ticket × clock round | no | `LG-SUPPORT-SLA` | M-16, A-01 |
| `support.rv_ticket_volume` | 24 | declared, non-row | route × week | no | support load | staff dashboards |
| `ops.rv_rule_precision` | 25 | required (25 §7 writes an unnamed view) | rule version × week | no | T&S rule precision (C9, C4) | A-21, A-26 |
| `ops.rv_welfare_exposure` | 25 | required (proposed here) | exposure entry | yes | C14 exposure vs cap, step-away rate | A-26 (Welfare lead), suppressed k = `ops.welfare_small_n` |
| `platform.rv_sla_clock_history` | 26 | declared | clock | no | every SLA metric, DQ `breaches_explained` | 20, A-01, A-26 |
| `platform.rv_deletion_receipts` | 26 | required (proposed here) | receipt | no | `LG-DELETE-ONTIME` | A-26 (C15) |

Counts: 57 views. 38 are declared by their owners (7 of them under a name that must change), 17 are required and not yet specified (6 of those are proposed by this document for the metrics in §8), and 2 should be dropped as duplicates.

### 6.4 Access views that are not reporting views

These views serve RLS-shaped reads for a role, not 20. They need one naming convention (§11 X-8 proposes the `_v` suffix, which three modules already use):

| View | Owner | Purpose | Proposed name |
|---|---|---|---|
| `standing.practitioner_decision_records_v` | 18 | Practitioner reads own DRs | unchanged |
| `profile.lab_pseudonyms_v` | 11 (requested by 15) | Pseudonym join for lab views | unchanged |
| `work.lab_submission_v`, `work.lab_brief_status_v` | 15 | Lab views without time columns (D-07) | unchanged |
| `pay.statements_masked_v`, `pay.payout_methods_masked_v`, `pay.pay_dispute_messages_masked_v`, `pay.my_balances_v`, `pay.audit_sample_v` | 17 | Masked staff reads, own balances | unchanged |
| `vetting.v_my_decisions`, `vetting.v_texts_owner`, `vetting.v_texts_staff`, `vetting.v_current_results`, `vetting.v_current_brief_grades` | 12 | Owner and staff reads | `vetting.my_decisions_v`, `texts_owner_v`, `texts_staff_v`, `current_results_v`, `current_brief_grades_v` |
| `staffing.v_public_panels` | 14 | Public panel list | `staffing.public_panels_v` |
| `profile.v_identities_masked` | 11 | Masked identities for staff | `profile.identities_masked_v` |
| `platform.v_audit_log_tenant` | 26 | L-19 tenant slice | `platform.audit_log_tenant_v` |

---

## 7. Product analytics event taxonomy

### 7.1 Principles

1. **Analytics measure the interface, never the person's work.** If a fact is a domain fact (a brief submitted, a pay line paid, an appeal filed), it is measured from Postgres through 20, not from analytics. Analytics cover what has no domain record: opens, clicks, dismissals, errors shown, search usefulness, page performance.
2. **No spyware, by schema** (C9, `CLAUDE.md` principle 3, 26 §4.11). `TrackEvent` accepts only registered event names, each with a zod property schema. The registry rejects properties named or shaped like keystrokes, key IDs, pointer positions, scroll positions inside a brief, per-answer or per-keystroke timing, clipboard content, form values, free-text queries, other-tab activity, screen or audio capture, IP address, precise location or full user-agent strings. Session replay and autocapture are off at the PostHog project level.
3. **Consent before identity.** Without a `granted` row in `platform.analytics_consents` for the surface, an event may be recorded only as `aggregate_only` (no distinct ID or session ID forwarded, no cookie set). Marketing page views use Cloudflare Web Analytics (cookieless, D-22).
4. **Keyed identity.** `distinct_sha256 = HMAC(ANALYTICS_ID_PEPPER, user_id)`; never an email or raw ID. Other identifiers in properties are keyed the same way (`engagement_sha256`); no `lab_org_id`, `practitioner_id` or `item_id` in clear.
5. **Never a source of truth.** No Ledger figure, commitment metric, pay or Standing decision reads PostHog or `platform.analytics_events` (`02` trap 9, C6). PostHog data supports product decisions in staff dashboards only.
6. **No staff surveillance either.** Ops surfaces send aggregate-only events: no per-staff activity analytics. Staff accountability lives in Decision Records and the audit log, which are governed records, not analytics.

### 7.2 Consent and pipeline

```mermaid
flowchart TB
  EV["UI or server emits event name and properties"] --> REG{"name registered and<br/>properties pass schema?"}
  REG -->|"no"| DROP["204, dropped and counted<br/>system metric only"]
  REG -->|"yes"| SURF{"surface"}
  SURF -->|"workspace"| WSL{"workspace lifecycle<br/>allowlist?"}
  WSL -->|"no"| DROP
  WSL -->|"yes"| CONS
  SURF -->|"marketing, app, labs"| CONS{"analytics_consents<br/>granted for surface?"}
  SURF -->|"ops, system"| AGG["aggregate_only<br/>no distinct or session id"]
  CONS -->|"yes"| KEY["consented, keyed distinct_sha256"]
  CONS -->|"no or unknown"| AGG
  KEY --> BUF["platform.analytics_events buffer"]
  AGG --> BUF
  BUF --> FWD["platform.forward_analytics every 5 min"]
  FWD --> PH["PostHog, replay off, autocapture off,<br/>IP capture off, environment set"]
  BUF -->|"7 days after forwarding"| DEL["deleted"]
```

| Surface | Default before choice | After `granted` | After `denied` or `withdrawn` | Consent UI |
|---|---|---|---|---|
| `marketing` | Cloudflare Web Analytics page views; registered events as `aggregate_only` | Keyed events | `aggregate_only` | S-17 banner only if a cookie is set (D-22 aims for none) |
| `app` (practitioner, incl. `/w/*`) | `aggregate_only` | Keyed events; workspace lifecycle allowlist only | `aggregate_only` | S-17, E-50 privacy settings |
| `labs` | `aggregate_only` | Keyed events | `aggregate_only` | S-17 on `labs.` host, L-21 member settings |
| `ops` | `aggregate_only` always | — | — | None (no person-level staff analytics) |
| `system` (S pages) | `aggregate_only` | Keyed if the session's surface consented | `aggregate_only` | Inherits |

GPC or DNT signals force `denied` (`platform.analytics_consents.gpc_signal`). There is one consent store, `platform.analytics_consents` (keyed hash, surfaces `marketing`, `app`, `labs`, `ops`, `expires_at` with a re-prompt after `content.cookie_consent_months` = 12); 23's S-17 page calls `platform.RecordAnalyticsConsent` and `content.cookie_consents` is dropped. Marketing uses cookieless Cloudflare Web Analytics (no banner); product analytics in the app only after opt-in; the workspace sends lifecycle events only (`35` R-127, §11 X-3).

### 7.3 Naming and common properties

Name: `<surface>.<page_or_component>.<event>` (`00` §6; 26's regex `^[a-z0-9_]+\.[a-z0-9_]+\.[a-z0-9_]+$`). `surface` ∈ `marketing`, `app`, `workspace`, `labs`, `ops`, `system`; `event` is a past-tense verb (`viewed`, `clicked`, `opened`, `performed`, `failed`, `shown`, `blocked`). Blueprint names (`page_view`, `cta_click`, `ws_brief_opened`, `noun_verb`) map to these names in the registry; the blueprint names are not used in code. `00` §6's example `pay.statement.download` becomes `app.statement.downloaded` (§11 X-12).

Common properties, set server-side by `TrackEvent` (never by the client): `page_id` (blueprint ID), `surface`, `environment` (`preview`, `production`), `actor_kind`, `locale`, `device_class` (`desktop`, `tablet`, `mobile`), `app_release`, `consent_basis`, `properties_schema_version`.

Allowed dimension properties (opt-in per event schema): `brief_type` (catalogue code), `level` (ladder code), `standard_version_no` (integer), `engagement_sha256` (keyed), `field_id` (taxonomy ID, public), `entry_source` (`search`, `referral_code`, `email`, `direct`, `social`), `audience` (`practitioner`, `lab`, `unknown`), `error_code` (`<MODULE>.<REASON>`), `metric_key` (`LG-*`), `cta_id`, `section_id`, `question_id`, `target_page_id`, enumerated `reason` codes, and bucketed numbers (`*_bucket` with fixed boundaries). Exact durations inside the workspace are never properties.

### 7.4 Event catalogue

Registry rows (initial version). "From" is the blueprint source; "Basis" is the most identifying basis allowed.

| Event | From | Properties (beyond common) | Basis | Answers |
|---|---|---|---|---|
| `marketing.page.viewed` | M §0.5 page view | `audience`, `entry_source` | aggregate_only (CF Web Analytics carries the page view itself) | Audience mix per page |
| `marketing.audience_fork.switched` | M §0.5 `segment_switch` | `from_audience`, `to_audience` | consented | Fork clarity |
| `marketing.cta.clicked` | M §0.5 `cta_click` | `cta_id`, `position` | consented | CTA performance |
| `marketing.section.viewed` | M §0.5 section-view | `section_id` | aggregate_only | Are Good Standing blocks seen |
| `marketing.ledger_figure.opened` | M §0.5 `ledger_figure_open` | `metric_key` | aggregate_only | Trust behaviour: definitions checked |
| `marketing.ledger_link.clicked` | M §0.5 `ledger_link_click` | `metric_key` | aggregate_only | Ledger reach |
| `marketing.faq.opened` | M §0.5 `faq_open` | `question_id` | aggregate_only | FAQ demand |
| `marketing.faq_search.performed` | M §0.5 `faq_search`; 23 `help.search` | `result_count_bucket`, `query_length_bucket` (never the query) | aggregate_only | Search usefulness; zero-result text goes to 23's search-miss counter, not analytics (§11 X-10) |
| `app.page.viewed` | E §0.5 `page_view` | `entry_source`, `standing_state` (`good`, `limited`) | consented | Navigation, limited-access shell use |
| `app.cta.clicked` | page specs | `cta_id` | consented | Primary-action clarity |
| `app.definition_popover.opened` | page specs | `metric_key` or `term_key` | aggregate_only | Comprehension of terms and figures |
| `app.notification.opened` | E-55 | `notification_type` | consented | Notification usefulness |
| `app.statement.downloaded` | `00` §6 example | `format` (`pdf`, `csv`) | consented | Statement format demand |
| `app.help.opened` | page specs | `topic_key` | aggregate_only | Help demand per page |
| `workspace.brief.opened` | W §0.14 `ws_brief_opened` | `brief_type`, `level`, `standard_version_no`, `engagement_sha256` | consented | Shell load success per brief type |
| `workspace.standard_search.performed` | W §0.14 `ws_standard_search` | `query_length_bucket`, `result_count_bucket`, `clause_clicked` (boolean) | consented | Standard findability |
| `workspace.panel.toggled` | W §0.14 `ws_panel_toggled` | `panel` (enum), `state` | consented | Layout defaults |
| `workspace.autosave.failed` | W §0.14 `ws_autosave_failed` | `error_code` | aggregate_only | Reliability (with Sentry) |
| `workspace.offline_queue.reported` | W §0.14 `ws_offline_queue_size` | `size_bucket` | aggregate_only | Offline resilience |
| `workspace.autosave_conflict.shown` | 26 §4.11 | — | aggregate_only | Multi-tab conflicts |
| `workspace.submit.blocked` | W §0.14 `ws_submit_attempt_blocked` | `missing_count_bucket` | consented | Form clarity |
| `labs.page.viewed` | L §0.5 | — | consented | Portal navigation |
| `labs.figure.inspected` | L §0.5 "Inspect" drill-down | `metric_key` | aggregate_only | Buyers checking our numbers |
| `labs.export.clicked` | L §0.5 export clicks | `export_kind` (`project_ledger`, `audit_log`, `datasheet`, `delivery_files`) | consented | Export demand |
| `labs.support_contact.opened` | L §0.5 | `route_key` | aggregate_only | Help demand |
| `ops.page.viewed` | A §0.10 | `role` (code) | aggregate_only | Console usage per role, never per person |
| `ops.preview_sheet.reasoning_edited` | A §0.10 preview-sheet edits | `template_key`, `edited` (boolean) | aggregate_only | Template quality |
| `system.page.viewed` | S §0.5 | `referrer_page_id`, `auth_state`, `error_code` | inherits | Dead-end rate inputs |
| `system.exit.clicked` | S §0.5 `exit_click` | `target_page_id` | inherits | Dead-end rate (< 5% target, S §0.5) |
| `system.not_found.broken_link_reported` | 26 S-06 | `referrer_page_id` | aggregate_only | Broken links |
| `system.command.precondition_failed` | `00` §11, A §0.10 control-bypass | `error_code`, `page_id` | aggregate_only | Control-bypass attempts as a product metric (bad defaults) |

Not registered (blueprint asks, this taxonomy refuses, §11 X-2): M §0.5 scroll depth, even as aggregate-only depth buckets (`marketing.page.scrolled` was removed in integration round 2 because `35` R-128 makes this refusal list binding and names scroll depth; page length is judged from `marketing.section.viewed`), `ws_question_answered` and time-to-first-answer (per-answer process timing), `ws_shortcut_used` (key telemetry, even "key id only"), `ws_clause_cited`, `ws_worklog_held`, `ws_time_added`, `ws_paused`, `ws_skip`, `ws_problem_reported`, `ws_submitted` (domain facts already in `work.*` tables, measured through 20), `faq_search` query text, ops "time on page per role" at person level, and S-page `reference_code`.

### 7.5 Derived product metrics and their sources

| Metric (blueprint) | Source | Notes |
|---|---|---|
| Estimate accuracy per brief type (W §0.14; feeds C1) | `work.rv_work_sessions` via 20 (`LG-EST-ACT`) | Not analytics |
| Standards search-to-cite rate | Analytics `workspace.standard_search.performed` count ÷ citations counted from submissions (15) per brief type, joined only in aggregate | Staff dashboard; no per-person view |
| Rework and reversal rate (C10) | `quality.rv_review_challenges` via 20 | Not analytics |
| Problem-report rate per 100 briefs | `work.problem_reports` via a 15 query | Not analytics |
| Dead-end rate (S §0.5) | `system.page.viewed` and `system.exit.clicked`, aggregate | Analytics |
| Control-bypass attempts (A §0.10) | `system.command.precondition_failed`, aggregate; reconciled with `standing.rv_decision_counts` | Analytics plus DB |
| Funnel: application started → submitted → decided → first paid | `vetting.rv_applications`, `pay.rv_pay_lines` via 20 | Not analytics |

---

## 8. Metric definitions

### 8.1 Rules

1. Every number shown anywhere, including staff dashboards, resolves through `GetLedgerFigure` to a `ledger.metric_definitions` row (AP7, X11). Business KPIs are metric definitions with audience `staff` only; they are never published.
2. Sources are `rv_*` views only (§6). A metric that needs a missing view lists it as "required" in §6.3.
3. New keys below are proposals for 20's registry (as 20 Q-20.2 does for its own additions). `KPI-*` keys are staff-only business metrics; `LG-*` keys follow 20's audience rules.
4. Reporting currency `ledger.reporting_currency` (USD) at each pay run's locked FX; periods per 20 §2.2.

### 8.2 Business KPIs (staff audience)

| Key | KPI | Definition | Source views | Base tables |
|---|---|---|---|---|
| `LG-ACTIVE` | Active practitioners (the one network number) | 20 §2.3 | `pay.rv_pay_lines` | `pay.pay_lines`, `pay.pay_line_events` |
| `KPI-REVENUE` | Invoiced revenue | Σ invoice lines issued in the period, reporting currency | `labs.rv_invoices` | `labs.invoices`, `labs.invoice_lines` |
| `KPI-PRACT-PAY` | Practitioner pay | Σ `reporting_amount_minor` of lines `paid` in the period, all line types | `pay.rv_pay_lines` | `pay.pay_lines` |
| `KPI-GROSS-MARGIN` | Gross margin | (`KPI-REVENUE` − practitioner pay on invoiced projects − payout and collection fees) ÷ `KPI-REVENUE` | `labs.rv_invoices`, `pay.rv_pay_lines`, `pay.rv_journal_postings` | `labs.invoice_lines`, `pay.pay_lines`, `pay.journal_postings` |
| `LG-PAY-SHARE` | Practitioner pay share of project spend | 20 §2.3 (D-32 for lab display) | `pay.rv_pay_lines`, `labs.rv_invoices` | as above |
| `KPI-ACTIVE-LABS` | Active labs | Lab orgs with ≥ 1 project in phase production or ≥ 1 invoice in the period | `labs.rv_engagements`, `labs.rv_invoices` | `labs.projects`, `labs.invoices` |
| `KPI-NRR` | Net revenue retention | Revenue in period from labs that had revenue in the same period a year earlier ÷ their revenue then | `labs.rv_invoices` | `labs.invoices` |
| `KPI-FILL-DAYS` | Time to staff | Median days from panel spec `confirmed` to the first placement `active` per project | `staffing.rv_placements` + 14 panel spec instants (add to `rv_placements`) | `staffing.panel_specs`, `staffing.placements` |
| `KPI-FILL-RATE` | Seats filled on time | Placements active by the SOW planned start ÷ seats required by the confirmed panel spec | `staffing.rv_placements` | `staffing.panel_spec_requirements`, `staffing.placements` |
| `KPI-ADMIT-FUNNEL` | Application funnel | Started → completed → decided → admitted → first paid line, counts and conversion per field | `vetting.rv_applications`, `staffing.rv_panel_memberships`, `pay.rv_pay_lines` | `vetting.applications`, `staffing.panel_memberships`, `pay.pay_lines` |
| `LG-TTFE` | Days to first paid engagement | 20 §2.3 | as 20 | as 20 |
| `LG-OFFERED`, `LG-HRS-MED` | Utilisation | 20 §2.3 | as 20 | as 20 |
| `LG-ITEMS-ACC` | Throughput | Items in accepted batches | `delivery.rv_batch_timeliness` | `delivery.batch_items`, `delivery.batch_acceptances` |
| `LG-DLV-ONTIME`, `LG-DLV-REWORK`, `LG-TTFD` | Delivery reliability | 20 §2.3 | `delivery.rv_batch_timeliness` | `delivery.delivery_batches` |
| `LG-IAA`, `LG-GOLD` | Data quality sold | 20 §2.3 | `quality.rv_project_agreement`, `quality.rv_project_gold_accuracy` | `quality.agreement_snapshots` |
| `KPI-SUPPORT-LOAD` | Support load | Tickets opened per 100 active practitioners and per active lab | `support.rv_ticket_volume`, `LG-ACTIVE`, `KPI-ACTIVE-LABS` | `support.tickets` |
| `KPI-QUOTA` | Free-tier headroom | Highest share of any metered free-tier quota (26 `platform.check_quota_usage`) | job output, not a view | `platform.job_runs` |

`KPI-QUOTA` is the one KPI not computed by 20: it is an operational alert (70% of any quota, `02` §3.6) with its own A-01 tile.

### 8.3 Commitment metrics (C1–C22)

"Catalogue" = in 20 §2.3; "20 proposed" = in 20's additions; "proposed here" = new key for 20's registry; "internal" = staff audience. Controls stay in the owning modules (§1.3 of each); these metrics prove them.

| C | Metric keys | Definition (short) | Source views → base tables | Status / audience |
|---|---|---|---|---|
| C1 Whole-Time Pay | `LG-QUAL-PAID`, `LG-EST-ACT`, `LG-PAY-MED` | Required time paid ÷ logged (to cap); actual ÷ estimate; realised hourly pay including required time | `pay.rv_pay_lines`, `work.rv_work_sessions` → `pay.pay_lines`, `work.work_sessions`, `work.work_log_events` | Catalogue; public |
| C2 Notice and Wind-Down Pay | `LG-NOTICE` | Endings with notice ≥ required or wind-down = calculation | `staffing.rv_placement_endings`, `pay.rv_pay_lines`, `comms.rv_rights_notice_delivery` → `staffing.ending_notices`, `pay.wind_down_calculations`, `comms.messages` | Catalogue; public, lab |
| C3 Rate Lock and Rule Lock | `LG-RATE-CHG`, `LG-RULE-GRACE` | Locked-rate decreases (target 0); releases with grace ≥ minimum | `staffing.rv_rate_changes`, `labs.rv_standard_releases` → `staffing.placement_rate_changes`, `labs.standard_releases` | Catalogue + 20 proposed; public, lab |
| C4 Reasons and Review | `LG-REMOVALS`, `LG-APPEALS`, `LG-LOCK-REVIEW` | Restrictions per 1,000 active; appeals decided within SLA and reversal rate; protective locks reviewed on time (25) | `standing.rv_restrictions`, `standing.rv_appeals`, `platform.rv_sla_clock_history` → `standing.restrictions`, `standing.appeals`, `ops.protective_locks`, `platform.sla_clocks` | Catalogue; `LG-LOCK-REVIEW` proposed here, internal |
| C5 Paid in Full, On Time | `LG-ONTIME`, `LG-LATE-COMP`, `LG-HOLD-AGED`, `LG-HELD-OUTCOME`, `LG-CLOSED-OWED` | Runs paid on date; late credits paid; holds past SLA; held pay released vs forfeited; accounts closed with pay outstanding (target 0) | `pay.rv_pay_runs`, `pay.rv_late_incidents`, `pay.rv_holds`, `iam.rv_account_closures` → `pay.pay_runs`, `pay.payout_attempts`, `pay.holds`, `iam.account_closures` | Catalogue + 20 proposed; `LG-HELD-OUTCOME` (25) and `LG-CLOSED-OWED` (10) proposed here |
| C6 The Open Ledger | `LG-PUBLISH-ONTIME` | Quarter published by `C6.publish_due_business_days`; every published metric frozen | `ledger.publications`, `ledger.quarter_freezes` (own tables) | Proposed here; public method note |
| C7 Work-First Intake | `LG-WAIT`, `LG-OFFERED`, `LG-WAIT-ACCURACY` | Published wait; share offered work; published vs realised wait | `staffing.rv_expected_waits`, `staffing.rv_offers`, `work.rv_brief_reservations`, `staffing.rv_panel_memberships` → `staffing.expected_wait_publications`, `staffing.offers`, `work.briefs` | Catalogue; `LG-WAIT-ACCURACY` proposed here (14 already computes it) |
| C8 Human-Decided Screening | `LG-APP-SLA`, `LG-HUMAN-DECIDED` | Applications decided within SLA; share of decisions with a human decider (target 100%) | `vetting.rv_applications`, `vetting.rv_application_decisions`, `platform.rv_sla_clock_history` → `vetting.vetting_decisions` | 20 proposed; `LG-HUMAN-DECIDED` proposed here, internal |
| C9 Output, Not Keystrokes | `LG-FORBIDDEN-INPUTS`, `LG-PROCTORED-DISCLOSED` | Active T&S rules using a `forbidden` input (target 0); proctored briefs disclosed before application (target 100%) | `ops.rv_rule_precision` (rule inputs), `labs.rv_engagements` → `ops.ts_rules`, `ops.signal_input_catalogue`, `labs.engagements` | Proposed here; internal (the policy is public on M-11) |
| C10 Peer Review | `LG-REF-REV`, `LG-CHAL-SLA` | Challenge and reversal rates; challenges decided within SLA | `quality.rv_review_challenges`, `platform.rv_sla_clock_history` → `quality.challenges`, `quality.challenge_decisions` | Catalogue + 20 proposed |
| C11 Practice Record | `LG-LETTER-DAYS`, `LG-DESC-APPROVED`, verify lookups | Median business days to sign a letter vs 5-day promise; share of engagements with an approved description at end; lookups per shared Record | `record.rv_letters`, `record.rv_descriptions`, `record.rv_verifications` → `record.reference_letter_requests`, `record.record_descriptions`, `record.verify_lookup_counts` | Proposed here; internal (19 §1.3) |
| C12 Open Floor (v2) | `LG-FLOOR-REMOVALS` | Removals by rule | `ops.moderation_actions` (v2 view) | v2 |
| C13 Client Clarity | `LG-SECTOR` | Engagements opened with a sector label | `labs.rv_engagements` → `labs.engagements`, `labs.engagement_listings` | Catalogue |
| C14 Protected Assignments | `LG-EXPOSURE-CAP`, `LG-STEP-AWAY`, `LG-WELFARE-ACK` | Exposure entries over cap (target 0); step-away rate; welfare requests acknowledged within `SLA-WELFARE` | `ops.rv_welfare_exposure`, `platform.rv_sla_clock_history` → `ops.exposure_session_entries`, `ops.welfare_requests` | Proposed here (25 §1.3 names them); internal, k = `ops.welfare_small_n` |
| C15 Your Data Stays Yours | `LG-DELETE-ONTIME`, `LG-EXPORT-ONTIME` | Due deletions executed within `platform.retention_max_lag_days`; E-49 exports ready within 48 h | `platform.rv_deletion_receipts`, `iam.rv_data_export_requests` → `platform.deletion_receipts`, `iam.data_export_requests` | Proposed here (26 and 10 §1.3 name them); internal |
| C16 Referee Standard (labs) | `LG-IAA`, `LG-GOLD`, `LG-CRED-VER`, `LG-DLV-REWORK`, `LG-TENANT-DELETE-CERT` | Agreement vs ceiling; reference accuracy; credentials verified at primary source; rework at our cost; tenant deletions certified on time | `quality.rv_project_agreement`, `quality.rv_project_gold_accuracy`, `profile.rv_credentials`, `delivery.rv_batch_timeliness`, `platform.rv_deletion_receipts` | Catalogue; `LG-TENANT-DELETE-CERT` proposed here |
| C17 Pay-Setting Method | `LG-PAY-MED`, `LG-PAY-RANGE` by `region_group` | Realised pay by country group under the published method version | `pay.rv_pay_lines`, `profile.rv_practitioner_dimensions` | Catalogue |
| C18 Levels with Pay | `LG-LEVELS`, `LG-PROMO-SLA`, `LG-PAY-MED` by level | Practitioners per level (M-08); promotion decisions within `SLA-PROMOTION`; pay by level | `record.rv_levels`, `record.rv_promotions`, `pay.rv_pay_lines` | Proposed here (19 §1.3); M-08 public counts |
| C19 Plain Contract | — (check DQ-X9) | Every application started under a published practitioner agreement version | `content.legal_document_versions`, `vetting.applications` | Control check, no metric |
| C20 Classification Review | — | Opinions per jurisdiction are documents (23 diligence), not figures | — | No metric |
| C21 Open Door for Press | `LG-PRESS-FORWARDED` | Press requests forwarded to opted-in practitioners within the stated time | `content.press_requests` (needs `content.rv_press_requests`) | Proposed here; internal. C21's metric is `LG-PRESS-FORWARDED`. `LG-SUPPORT-SLA` carries no commitment tag (the support SLA has no C-ID, Ops §0.4); the contrast line "a human answers when you write in" is a `copy_gate` that goes live only when A-27 signs the `SLA-SUPPORT-HUMAN` target and the metric is `live_internal` (`35` R-017, §11 X-15) |
| C22 Independent Outcomes Study | — | External study; publication is a document | — | No metric |

### 8.4 Data-platform health metrics (internal, A-01 / A-26)

| Key | Definition | Source |
|---|---|---|
| `LG-DELETE-ONTIME` | Share of due candidates deleted within the lag; oldest overdue age | `platform.rv_deletion_receipts`, executor output |
| `LG-EXPORT-ONTIME` | Exports ready by `due_at` | `iam.rv_data_export_requests` |
| `KPI-RELAY-LAG` | p95 seconds from outbox `recorded_at` to first consumer receipt | `platform.outbox_events`, `platform.consumer_receipts` (26 query) |
| `KPI-DEAD-LETTERS` | Consumer receipts `dead`, by consumer | `platform.consumer_receipts` |
| `KPI-BACKUP-OK` | Daily `backup.yml` run succeeded (heartbeat H4) and a restore drill with replay passed in the last 35 days (H3) | `backup.yml` result and `platform.record_restore_drill` rows (`35` R-130) |
| `KPI-DQ-PASS` | Consistency checks passing (§10) | `platform.job_runs` output of `platform.run_consistency_checks` |

---

## 9. Export formats

### 9.1 Rules common to every export

| Rule | Detail |
|---|---|
| Encoding | UTF-8; JSON field names `snake_case`; typed IDs (`00` §3.2); instants RFC 3339 UTC; civil dates ISO 8601; money `{"amount_minor": "12345", "currency": "USD"}` (`00` §7.1) |
| Tabular | CSV per RFC 4180 with a header row, for spreadsheets (pay lines, statements, Work log, project Ledger); the JSON part is canonical when both exist |
| Integrity | Every bundle carries a manifest with SHA-256 per file; lab-facing bundles are signed with Ed25519 through 26's `ArtifactSigner` port, key fingerprints published on L-20 (and E-36 for Record keys) |
| Delivery | Short-lived signed URL after recent re-authentication (`iam.sensitive_reauth_minutes`; 21's MFA recency for Restricted tier); every download writes `platform.audit_log` (`export`), mirrored to L-19 when client-relevant |
| Content rules | Lab-facing exports: per-tenant pseudonyms only, no names, emails, country or region, IP, device data, Work log durations, per-person pay or screening data (21 §2.3, D-07, D-19, C15). Practitioner exports: their own data only; lab item content excluded (C16 recipe protection, 10 §4.8) |
| Versioning | Each format has a schema identifier (`pantheons.<kind>/v<n>`); breaking changes add a version, old versions keep a deprecation window (`delivery.schema_deprecation_min_days` for datasets) |
| Retention | Export files follow their category: `data_export`, `tenant_content`, `audit_log`, `delivery_content` (§4.2) |

### 9.2 Lab datasets (21 Delivery)

| Element | Format |
|---|---|
| Rows | `jsonl` (default), `parquet` (WASM writer, falls back to JSONL), or `hf_dataset` (Hugging Face layout with dataset card); sharded ≤ `delivery.max_file_bytes` |
| Row contract | `item_id` (lab's), `pantheons_item_id`, `row_kind` (`new`, `correction`, `retraction` with `corrects_row_sha256`), `verdict_version`, `brief_type`, `standard {id, version, sha256}`, `verdict` (per `delivery.export_schemas` row schema), `contributors [{rater: "P-7Q2K", role, level, attested}]`, `review_path`, `provenance`, `finalised_on` (date only) |
| Package | `MANIFEST.json` + `MANIFEST.json.sig` (Ed25519), `SHA256SUMS`, `datasheet.json` (canonical, `pantheons.datasheet/v<n>`), `DATASHEET.md`, `datasheet.pdf`, `README.md` (HF only), `data/<brief_type>/part-NNNNN.<ext>[.age]` |
| Encryption | Optional per destination: `age` v1 to the lab's X25519 key; we cannot decrypt afterwards (21 §4.5) |
| Channels | Download (L-15), push to the lab's bucket, lab API `/api/v1/delivery-batches/…` (v1), S-30.1 webhook with a signed URL |
| After SOW retention | Objects deleted, manifest rows and datasheet kept, deletion certificate issued (§4.5) |

### 9.3 Other lab exports

| Export | Owner | Page | Format | Signed | Notes |
|---|---|---|---|---|---|
| Project Ledger | 20 | L-18 | CSV, PDF (`ledger.project_ledger_exports`) | Ed25519 over SHA-256 | Suppressed figures only (k = `ledger.project_min_n`) |
| Audit log slice | 26 | L-19 | CSV or JSON Lines in bucket `audit-exports` | Yes | `client_visibility = 'visible'` rows; practitioner rows only as daily rollups |
| Deletion certificate | 26 | L-20, L-15 | PDF rendered from `deletion_receipts` | Yes | Counts, categories, scope digest, backup age-out date (§5.3) |
| Invoices | 13 | L-22 | Stripe Invoicing PDF; CSV of usage lines | No (provider document) | No per-practitioner amounts (17 `ListBillableCost` is aggregated) |
| Auditor hours (v1) | 15 | L-12, L-19 | CSV per pseudonym | Yes | D-07: auditor role only, Legal sign-off, logged to L-19 |
| Decision trail (staff, auditors) | 18 | A-25 | Signed PDF + JSON | Yes | Not a lab export; client-relevant exports mirrored to L-19 |

### 9.4 Practitioner portability (E-49 "Download my data", C15)

10's `DataExportWorkflow` calls every registered exporter (`ExportPractitionerData`, a read-only query per module) and zips the parts. Proposed bundle layout (`pantheons.export/v1`):

```
pantheons-export-<prc_typed_id>-<yyyy-mm-dd>.zip
  README.md                 # what each part is, what is excluded and why (lab content, other people's data)
  manifest.json             # export ref, generated_at, parts[{module, path, schema, sha256, rows}]
  account/   (10)  user.json, contact_points.json, sessions.json, security_events.json
  profile/   (11)  profile.json, credentials.json, verifications.json, files/cv-<id>.pdf
  vetting/   (12)  applications.json, qualification_results.json, decisions.json
  labs/      (13)  engagement_notice_acknowledgements.json
  staffing/  (14)  offers.json, placements.json, ending_notices.json, signed/<doc>.pdf
  work/      (15)  briefs.json, submissions.json (own answers and clause citations only), work_log.json, work_log.csv
  quality/   (16)  reviews_received.json, challenges.json, calibration_results.json
  pay/       (17)  pay_lines.csv, pay_lines.json, statements/<ref>.pdf|csv, tax_documents/<id>.pdf
  standing/  (18)  decision_records.json (with practitioner-visible snapshots), appeals.json, evidence_index.json
  record/    (19)  record.json (entries, levels with DR refs, verify codes), letters/<id>.pdf, snapshots/<id>.pdf
  messages/  (22)  messages.json (metadata; bodies still retained)
  support/   (24)  tickets.json (public messages), privacy_requests.json, ai_answers.json
  content/   (23)  consents.json, legal_acceptances.json
  welfare/   (25)  protected_consents.json, welfare_requests.json (own requests only)
```

| Rule | Detail |
|---|---|
| Promise | Ready within 48 hours (`iam.data_export_due_hours`); link valid 7 days; a miss is shown honestly and counted in `LG-EXPORT-ONTIME` |
| Completeness | Every module in §3 holding `O`-scoped rows registers an exporter; a module without one is a C15 gap (§11 X-20: today only 19 and 24 specify `ExportPractitionerData`) |
| Machine-readable Record | `record.json` carries each entry's verify code; anyone can verify a code on E-36 / M-09 against the Ed25519 signature over the RFC 8785 canonical payload (19), so the Record is portable without our database |
| Human-readable | PDFs for statements, letters, Record snapshots and signed agreements are the same artefacts the practitioner already saw |
| Exclusions | Lab item content, other practitioners' data, staff-only investigation notes not cited to the practitioner (18's visibility decision), analytics events (keyed hashes only; PostHog person data exportable on request through 24) |

---

## 10. Data-quality and consistency checks

Cross-schema foreign keys do not exist (`03` §2.6), so consistency between modules is checked, not constrained. Each owner registers SQL functions `<schema>.dq_<check>()` returning `(violations bigint, sample_ids uuid[])` (at most 20 typed IDs, never personal data). One nightly job, `platform.run_consistency_checks` (`37 4 * * *`, proposed for 26), runs the registry as `app_system` in read-only transactions, writes results to `platform.job_runs.output_summary`, alerts the owner and `data_owner`, and records checks tied to a commitment as production probe results in `ops.enforcement_test_results` (25), so a failing check can revoke claimability (25 §4.9). Existing jobs are reused where they already do the work.

```mermaid
flowchart LR
  CI["CI on every PR<br/>S checks, contract tests"] --> GATE{"pass?"}
  GATE -->|"no"| BLOCK["merge blocked"]
  NIGHT["platform.run_consistency_checks<br/>nightly, app_system, read-only"] --> REGS["registered dq_ functions<br/>per owner schema"]
  REGS --> RES["job_runs output_summary"]
  RES --> SEV{"violations?"}
  SEV -->|"blocking"| ALERT["alert owner and data_owner<br/>A-01 tile"]
  SEV -->|"commitment-linked"| PROBE["ops.enforcement_test_results<br/>run_kind probe, outcome fail"]
  PROBE --> REV["25 claimability gate<br/>may auto-revoke"]
  SEV -->|"none"| OK["KPI-DQ-PASS"]
```

| ID | Check | Implementation | When | Severity | Owner |
|---|---|---|---|---|---|
| **Schema and policy** | | | | | |
| DQ-S1 | Every table has RLS enabled and forced and a `select` policy | Catalogue query (`pg_class.relrowsecurity`, `relforcerowsecurity`, `pg_policies`) | CI + nightly | blocking | 26 |
| DQ-S2 | Every A / A·e table has its `forbid_mutation` (or insert-only) trigger and no update/delete grant or policy | `pg_trigger`, `information_schema.role_table_grants` vs §3 Write column | CI + nightly | blocking | 26 |
| DQ-S3 | No A table carries `pii:direct` or `pii:sensitive` columns except the documented exceptions (§11 X-13) | Column comments vs §3 | CI | blocking | each module |
| DQ-S4 | The live database and §3 agree: every table exists in the map with a category; every non-structural category has `retention_targets` rows; no production migration uses `unspecified` and no table line lacks `Retention:` (`35` R-121) | Catalogue vs generated map vs `platform.retention_targets` | CI (`docs:data-map`) + nightly | blocking | 26, data owner |
| DQ-S5 | Every column of a tagged table carries a PII tag (`00` §14) | Column comments | CI | blocking | each module |
| DQ-S6 | Table names unique across schemas (`00` §6) | Catalogue | CI | blocking | 26 |
| DQ-S7 | Every tenant table: `lab_org_id not null`, composite FK to its parent, cross-tenant denial test present | Catalogue + test registry | CI | blocking | each module |
| DQ-S8 | Every `rv_*` view: `security_invoker` and `security_barrier`, `select` only for `app_system`, no forbidden columns (`email`, `*name*`, `*_text`, `country_code`), contract test present | Catalogue + 20 `dry_run` | CI | blocking | owner, 20 |
| **Referential (logical cross-schema references)** | | | | | |
| DQ-R1 | Logical references resolve: pay line sources (`work.work_sessions`, `staffing.placements`, `quality.reviews`), briefs → placements and items, reviews → submissions, batch items → items, Record entries → engagements | Each owner's `dq_refs` reads the target through `app_system` | Nightly | blocking | each module |
| DQ-R2 | Every `decision_record_id` on outbox events and module rows exists in `standing.decision_records` | Anti-join | Nightly | blocking | 18 |
| DQ-R3 | `platform.files` rows and storage objects match | `platform.reconcile_files` (existing, weekly) | Weekly | warning | 26 |
| DQ-R4 | Every `files` row's owner row exists, and its `retention_policy_id` matches the owner's category | `dq_files_owner` | Nightly | warning | 26 |
| DQ-R5 | Tenant consistency across schemas: a row's `lab_org_id` equals that of what it references (brief vs item vs placement; batch item vs item) | `dq_tenant_consistency` per owner | Nightly | blocking (C16) | each module |
| DQ-R6 | Pseudonyms unique per tenant scope and stable per practitioner | `profile.dq_pseudonyms` | Nightly | blocking (C15) | 11 |
| **Ledger integrity** | | | | | |
| DQ-L1 | DR hash chain verifies | `standing.verify_chain` (daily sample, weekly full) | Daily | blocking | 18 |
| DQ-L2 | Every journal entry balances; balances equal postings; sub-ledger equals pay lines | `pay.reconcile_ledger_integrity`, `pay.reconcile_subledger` | Daily | blocking (C5) | 17 |
| DQ-L3 | `pay.pay_line_states` equals a rebuild from `pay_line_events` | `pay.rebuild_projections` in compare mode | Weekly | blocking | 17 |
| DQ-L4 | Statement totals equal Σ statement lines; statement and document hashes re-verify | `pay.dq_statements` | Nightly | blocking | 17 |
| DQ-L5 | Projections equal their rebuild and hold no rows whose source was erased: `standing_statuses`, `current_levels`, `candidate_features`, `advocate_current`, `exposure_counters`, `audit_daily_rollups`, `rating_observations`, `search_documents` | Existing `*.rebuild_*` jobs in compare mode; `quality.verify_observation_projection` | Weekly | warning | owners |
| DQ-L6 | Frozen Ledger snapshots re-hash to the published hash | `ledger.verify_frozen_snapshots` | Weekly | blocking (C6) | 20 |
| DQ-L7 | Provider reconciliation exceptions older than their SLA | `pay.reconciliation_exceptions` | Daily | blocking | 17 |
| DQ-L8 | Sampled verify-code signatures validate | `record.verify_signature_sample` | Weekly | blocking (C11) | 19 |
| **Events** | | | | | |
| DQ-E1 | `aggregate_seq` contiguous per aggregate in `platform.outbox_events` | Window query over the last 2 days | Nightly | warning | 26 |
| DQ-E2 | Relay lag below `platform.relay_lag_alert_seconds` | Dispatcher heartbeat (26) | Every minute | blocking | 26 |
| DQ-E3 | No `dead` consumer receipt older than 24 h | `platform.consumer_receipts` | Hourly | blocking | 26 |
| DQ-E4 | Every event type emitted in 30 days has a consumer receipt or is registered "audit/analytics only" | Outbox vs receipts vs `31` catalogue | Nightly | warning | 26 |
| DQ-E5 | Payloads re-validate against their zod schema with `pii` ∈ `none`, `pseudonymous` | Sample of 1,000 per day | Nightly | warning | 26 |
| **Privacy and lifecycle** | | | | | |
| DQ-P1 | No retention candidate overdue beyond `platform.retention_max_lag_days` unless held | `RetentionWorkflow` lag check | Daily | blocking (C15) | 26 |
| DQ-P2 | Every retention batch has a receipt; receipt counts equal the erase function's counts; every receipt has a deletion-replay entry written by `platform.mirror_deletion_receipt` (`35` R-130) | Receipts vs `job_runs` vs R2 listing | Daily | blocking | 26 |
| DQ-P3 | For each completed account deletion: every registered eraser wrote its receipt (`erased`, `scheduled` or `held`) within `iam.erasure_confirmation_alert_hours` (24); no `D` or `S` column holds a value for that practitioner outside documented keeps or deferred holds; a pgTAP test asserts every registered `erase_function` calls `platform.IsUnderLegalHold` (`35` R-122, R-123) | Closure × eraser receipts; per-module `dq_erased(practitioner_id)`; pgTAP | Daily + CI | blocking (C15) | 10, owners |
| DQ-P4 | After SOW retention end + lag: no item content, delivery objects or tenant texts for the project unless held; certificate issued | `dq_tenant_content_gone(project_id)` per owner | Daily | blocking (C16) | 13, 15, 16, 21 |
| DQ-P5 | Companion texts: no orphan rows; every hash referenced by a ledger row has its text or an erasure marker with receipt | Per companion table | Weekly | warning | owners |
| DQ-P6 | No bucket `identity-documents` exists (removed, `35` R-091, R-093) and no image MIME types appear under any IDV path | Storage listing | Weekly | blocking (C15) | 11 |
| DQ-P7 | Lab-facing views expose no `practitioner_id`, `*_seconds` or `pii:direct` column | 15's contract test pattern for every lab-facing view | CI | blocking (C15, D-07) | owners |
| DQ-P8 | Analytics: PostHog project has replay, autocapture and IP capture off; no forwarded `aggregate_only` event carries a distinct ID; rejected-event rate below threshold | PostHog API probe (`plt_no_replay_config`), buffer query | Weekly | blocking (C9) | 26 |
| DQ-P9 | Daily dump exists, is < 26 h old, decrypts (checksum of a test restore of the TOC), and a restore drill with deletion replay ran in the last 35 days | `backup.yml` result (H4), `platform.record_restore_drill` rows (H3) (`35` R-130) | Daily | blocking | `33` |
| DQ-P10 | No log line or error event contains an email or phone pattern | Sentry scrub config test in CI; weekly sample of Workers logs | CI + weekly | warning | 26 |
| **Cross-module business consistency (commitment probes)** | | | | | |
| DQ-X1 | Every accepted, payable submission has its pay line within `pay.accrual_max_lag_hours` [proposed] (C1, C5) | 15 submissions × 16 verdicts × 17 lines | Nightly | blocking | 17 |
| DQ-X2 | Paid seconds per closed session equal min(logged, cap) | `work.reconcile_work_log`, `pay.reconcile_work_log` (existing) | Daily | blocking (C1) | 15, 17 |
| DQ-X3 | Every ended placement has notice days ≥ required or a wind-down calculation with a matching line (C2) | 14 endings × 17 lines | Nightly | blocking | 14 |
| DQ-X4 | No locked-rate decrease on an active placement (C3) | `staffing.placement_rate_changes` | Nightly | blocking | 14 |
| DQ-X5 | Every active restriction has a DR, an account review and a running review clock (C4) | 18 × 26 clocks | Nightly | blocking | 18 |
| DQ-X6 | Every level assignment has a DR; `current_levels` equals the latest assignment (C18) | `record.rebuild_level_projections` compare | Nightly | blocking | 19 |
| DQ-X7 | Every DR with a practitioner snapshot has a sent message whose body hash equals the snapshot | `standing.verify_notice_snapshot` (existing) | On event + nightly | blocking (C4) | 18, 22 |
| DQ-X8 | Open SLA clocks have non-terminal subjects; terminal subjects have stopped clocks | `vetting.reconcile_application_clocks`, `support.reconcile_ticket_clocks`, others | Nightly | warning | owners, 26 |
| DQ-X9 | Every application started under a published practitioner agreement version effective at that time (C19) | 12 × 23 | Nightly | blocking | 12, 23 |
| DQ-X10 | Every active placement's practitioner has an admitted membership and no account-scope restriction | 14 × 18 | Nightly | blocking | 14 |
| DQ-X11 | Accepted batches: every item has a final verdict version; manifest hashes equal stored objects until deletion | 21 × 16 | Nightly | blocking (C16) | 21 |
| DQ-X12 | Every active hold has a basis (case or pay query) and a running `SLA-HOLD-REVIEW` clock (C5) | 17 × 26 | Nightly | blocking | 17 |
| DQ-X13 | No account deletion completed with pay owed (C5) | 10 closures × 17 balances | Nightly | blocking | 10 |
| DQ-X14 | Every analytics-free promise holds: no active T&S rule reads a `forbidden` input (C9) | 25 trigger + `ops.dq_rule_inputs` | Nightly | blocking | 25 |
| **Metric computation** | | | | | |
| DQ-M | 20's per-run catalogue: `source_nonempty`, `period_closed`, `reconciles_with_owner_total`, `currency_present`, `fx_locked`, `breaches_explained`, `n_stable_vs_last_run`, `no_future_rows` | `ledger.data_quality_results` (20 §4.2) | Every computation | blocking except `n_stable_vs_last_run` | 20 |

---

## 11. Cross-module conflicts and naming mismatches

### 11.1 Conflicts

| # | Conflict | Where | Proposed resolution | Blocks MVP? |
|---|---|---|---|---|
| X-1 | Retention category codes disagree: 26's illustrative `category_code` list (`identity_document`, `pay_record`, `tax_record`, `evidence_item`, …) differs from module-declared codes (`pay_tax_records`, `standing_evidence`, `record_core`, `quality_tenant`, …); 21 uses `tenant_delivery_content` where 26 says `delivery_content`; 19's `ephemeral` means 90 days | 26 §2.2, 13, 16, 17, 18, 19, 21, 24, 25 | §4.2 is canonical; 26 seeds `retention_policies` from it; 21 renames to `delivery_content` **Resolved by `35` R-121** (§4.2). | Yes (E-49 renders categories) |
| X-2 | Workspace analytics: W §0.14 lists `ws_question_answered`, `ws_shortcut_used`, `ws_time_added`, time-to-first-answer and others; 26 registers only coarse lifecycle events and C9 forbids key and per-answer telemetry | blueprint W §0.14, 26 §4.11 | §7.4 refusal list; domain facts measured from the database through 20; update W §0.14 and M-11 copy **Resolved by `35` R-128.** | No |
| X-3 | Two consent stores: `content.cookie_consents` (23: raw `user_id`, hosts `marketing/app/labs`, 13 months after expiry) and `platform.analytics_consents` (26: keyed hash, surfaces incl. `ops`, 3 years) | 23 §2.2, 26 §2.2 | One store, `platform.analytics_consents`; add `gpc_signal` and `expires_at` (12-month re-prompt, `content.cookie_consent_months`); 23's S-17 page calls `RecordAnalyticsConsent`; drop `content.cookie_consents`; retention per D-08 (proposed 3 years) **Resolved by `35` R-127:** retention `analytics_consent` 3 years after the last row; on account deletion kept only until that period ends (§4.2, §7.2). | No |
| X-4 | Legal holds duplicated: `standing.evidence_items.is_legal_hold` (a mutable flag on an append-only table) vs `platform.legal_holds` | 18 §2.2, 26 §2.2 | Remove the column; place an `object`-scope hold **Resolved by `35` R-122** (§4.6). | No |
| X-5 | In-command erasure (10 account deletion, 24 privacy `erase`, owner deletes such as E-49 "delete my CV") does not check legal holds; only the executor and `RequestFileDeletion` do | 10 §4.7, 24 §4.11, 26 §4.7 | Kernel query `platform.IsUnderLegalHold(scope)` added to the `03` §2.6 kernel list (with Q-26-1's additions); every erase handler calls it; DQ-P3 **Resolved by `35` R-122:** kernel read helper `platform.IsUnderLegalHold(scope)` in every erasure path; held rows deferred with a `held` receipt and a `retention_deferrals` row; pgTAP in DQ-P3 (§4.1 rule 10, §4.6). | Yes (C15 erasure vs litigation) |
| X-6 | `iam.account_deletion.completed`: 10's consumer list names 11, 17, 19, 22, 24, 26 but 12, 14, 15, 16, 18, 23 also consume it; 25 holds sensitive welfare data and has no handler and no exporter | 10 §5.3, 25 | 25 adds `ops.on_account_deleted` (welfare rows per `welfare` policy, protected consents, exposure entries) and `ExportPractitionerData`; 10 updates its list **Resolved by `35` R-123, R-124:** eraser registry, `closure_id`, `iam.confirm_account_erasures`, `iam.account_deletion.erasure_confirmed`; 25 adds `ops.on_account_deleted` and `ExportPractitionerData` (§4.4). | Yes (sensitive data) |
| X-7 | Reporting views: 20's required names and grain differ from owners' (14 pre-aggregates; 16 and 22 use other names; 11 forbids practitioner IDs in views 20 needs at practitioner grain; 13 and 15 define none); columns differ (20 `run_id`, `sent_at` vs 17 `pay_run_id`, `in_transit_at`); 14 `rv_sector_disclosure` duplicates 13's sector fact | 11, 13, 14, 15, 16, 17, 20, 22 | §6.3: owner names kept where row-grain; 14 publishes row-grain `rv_offers`, `rv_panel_memberships`, `rv_placements`, `rv_placement_endings`, `rv_expected_waits` and drops two duplicates; 11 allows `practitioner_id` in `app_system`-only views (as 12 does); 13 and 15 add their views; 20 adopts 17's column names **Resolved by `35` R-008.** | Yes (Ledger v1 metrics) |
| X-8 | View options and names: 20 requires `security_invoker`, 26 uses `security_barrier`; access views use both `v_` prefix (11, 12, 14, 26) and `_v` suffix (11, 15, 17, 18); `00` §6 has no view rule | 00, 11, 12, 14, 15, 17, 18, 20, 26 | Both options on every view; `rv_<name>` for reporting, `<name>_v` for access views; add both rules to `00` §6 **Resolved by `35` R-007.** | No |
| X-9 | Bucket name: 24 `support-attachments`; 26's `files.bucket` check has `attachments` | 24 §2.2, 26 §2.2 | Use `support-attachments` (owner-qualified, matches 00's plural kebab rule); update 26's check list **Resolved by `35` R-005, R-093** (§2.4). | No |
| X-10 | Zero-result help searches: 23 records them as analytics events (`help.search`, a two-part name that fails 26's three-part regex) and reads them in `GetContentHealth`, but analytics may not carry query text and is not readable by the app | 23 §4, 26 §4.11 | 23 keeps a server-side daily counter of normalised zero-result queries (no user or session, queries containing digits or `@` dropped, 90 days); analytics gets `marketing.faq_search.performed` with buckets **Resolved by `35` R-019.** | No |
| X-11 | Storage objects are not in any backup: ADR-0002 covers `pg_dump` only; Supabase backups do not include Storage objects | ADR-0002, 26 | §5.1 nightly encrypted copy of non-rebuildable buckets to R2; amend ADR-0002 **Resolved by `35` R-130** (ADR-0028; §5.1). | Yes (evidence and statements are irreplaceable) |
| X-12 | Analytics naming: `00` §6 example `pay.statement.download` (schema as area, present tense) vs 26 `system.not_found.broken_link_reported` (surface) vs blueprint `page_view`, `noun_verb`, `ws_*` | 00 §6, 26, blueprint | Surface-first, past tense (§7.3); amend `00` §6 example to `app.statement.downloaded` **Resolved by `35` R-019.** | No |
| X-13 | Six append-only tables carry `D`/`S` data against `00` §8.4: `profile.work_authorisations`, `staffing.document_signatures`, `pay.tax_documents`, `ops.protected_consents`, `ops.exposure_session_entries`, `platform.webhook_inbox` | 11, 14, 17, 25, 26 | Typed signature names and declaration details move to companion texts (as `labs.sow_signature_texts` does); for welfare, tax and raw-payload rows, `00` §8.2 adds a named class "append-only, retention-deletable" where `app_retention` may delete whole rows with a receipt **Resolved by `35` R-126** (`00` §8.1 class "append-only, retention-deletable"). | No |
| X-14 | 105 of 414 tables state no retention on their own description line; 6 have no inferable category | all modules | Owners add a `Retention:` category to each table line; DQ-S4 makes it a CI failure **Resolved by `35` R-121:** `unspecified` is a build-time placeholder; DQ-S4 fails a table line without `Retention:`; the six tables are assigned (§4.2). | Yes for tables with `D`/`S` data |
| X-15 | `LG-SUPPORT-SLA` is tagged C21 (press access) in 20; 24 ties it to C8 (human replies) | 20 §2.3, 24 §1.3 | Untag C21; C21's metric is `LG-PRESS-FORWARDED` (§8.3) **Resolved by `35` R-017:** `LG-SUPPORT-SLA` carries no commitment tag; its contrast line is a `copy_gate` on `SLA-SUPPORT-HUMAN` (§8.3). | No |
| X-16 | Country grouping: 26 `platform.countries.region_group`; 20 scope value `country_group` and proposed column `ledger_country_group`; 17 rate cards key on `country_group` for C17 pay location groups, a different concept with the same name | 17, 20, 26 | Ledger reads `region_group` (26 Q-26-10); 17 renames its column `pay_location_group` unless the published pay method adopts the Ledger grouping, in which case both read `region_group` **Resolved by `35` R-004:** `region_group` for the Ledger; 17 renames to `pay_location_group`. | No |
| X-17 | Contract-evidence periods differ: 13 `labs.contract_retention_years`, 14 "7 years after placement end", 23 legal acceptances "life of account + 6 years", 11 "D-08 contract records" | 11, 13, 14, 23 | One category `contract_records` with one parameter; `placement_record` set to the same value; D-08 **Resolved by `35` R-129:** one parameter `platform.contract_records_retention_years` (D-08). | No |
| X-18 | `ops.ts_cases` with a fraud finding kept 6 years, while `ops.fraud_findings` follows the pay-record period (7 years after the tax year) and cites case texts | 25 §2.2 | Cases with a fraud finding follow `pay_tax_records` **Resolved by `35` R-129** (§4.2 `ts_case`). | No |
| X-19 | Marketing instrumentation: blueprint M §0.5 wants consent-gated events incl. scroll depth and FAQ query text; `02` routes marketing to Cloudflare Web Analytics only; D-22 aims to drop the banner | blueprint M §0.5, 02 row 16, 23 C15 row | Registered marketing events forwarded as `aggregate_only` (no cookie, no ID, so no banner); person-level only after a consent choice; no query text **Resolved by `35` R-128.** | No |
| X-20 | Exporter registry: 10 names exporters in 11, 12, 14, 15, 16, 17, 18, 22, but only 19 and 24 specify `ExportPractitionerData`; 19 lists it under Commands although it is a read-only query | 10 §4.8, 19 §5.1 | Each module adds the query (§9.4 parts); 19 moves it to Queries **Resolved by `35` R-125.** | Yes (48 h export promise) |
| X-21 | Restore resurrects erased data: deletion receipts store only a scope digest, so deletions cannot be re-applied after a restore | 26 §2.2, ADR-0002 | Off-site deletion replay log (§5.1, §5.3) written with every receipt; replay before reopening **Resolved by `35` R-130:** consumer `platform.mirror_deletion_receipt`, 400-day replay log, replay before reopening (§5.1, §5.2). | Yes (C15, C16 certificates) |
| X-22 | Three Ed25519 signing paths: `record.signing_keys` (19), `MANIFEST.json.sig` with `signing_key_id` (21), `project_ledger_exports.signing_key_id text` (20), plus 26's `ArtifactSigner` port | 19, 20, 21, 26 | One `ArtifactSigner` with a key registry by purpose (`record_verify`, `artifact`); 19 keeps its purpose-specific keys in that registry; fingerprints published on L-20 and E-36 **Resolved by `35` R-079:** one registry `platform.signing_keys` with purposes `record` and `artifact` (ADR-0018). | No |
| X-23 | Analytics consent retention and evidence: 26 erases consent rows "after the evidence period" on account deletion but defines that period only as 3 years after the last row | 26 §2.2, §5.4 | `analytics_consent` policy states both (§4.2) **Resolved by `35` R-127** (§4.2). | No |

### 11.2 Naming mismatches across tables and views

| Name A (where) | Name B (where) | Resolution | Status |
|---|---|---|---|
| `profile.languages` (`03` §3.2 entity list) | `profile.practitioner_languages` (11 table) | Use 11's; amend `03` (`platform.languages` is the reference list) | Resolved by `35` R-006 |
| `pay.rails` (ADR-0004) | `pay.pay_rails` (17) | 17's | Resolved by `35` R-002 |
| `jobs.runs` (ADR-0003) | `platform.job_runs` (26) | 26's | Resolved by `35` R-133 (ADR-0020) |
| `client_visible` (10) | `platform.audit_log.client_visibility` (26) | 26's | Resolved by `35` R-003 |
| `region_group` (11, 26) | `ledger_country_group` / `country_group` (20); `country_group` (17) | X-16 | Resolved by `35` R-004 |
| `delivery_content` (26) | `tenant_delivery_content` (21) | X-1 | Resolved by `35` R-121 |
| `attachments` (26) | `support-attachments` (24) | X-9 | Resolved by `35` R-005, R-093 |
| `comms.v_rights_notice_delivery` (22) | `rv_` convention (20 §8.2) | `comms.rv_rights_notice_delivery` | Resolved by `35` R-007 |
| `quality.rv_agreement_snapshots`, `rv_gold_accuracy`, `rv_reviews_and_challenges` (20) | `quality.rv_project_agreement`, `rv_project_gold_accuracy`, `rv_review_challenges` (16) | 16's names (owner) | Resolved by `35` R-008 |
| `staffing.rv_offers`, `rv_placement_endings`, `rv_expected_waits` (20) | `rv_offers_weekly`, `rv_ending_notice_compliance`, `rv_wait_published_vs_realised` (14) | 20's names at row grain (X-7) | Resolved by `35` R-008 |
| `profile.rv_credentials`, `rv_practitioner_dimensions` (20) | `profile.rv_credential_mix`, `rv_credential_verification_turnaround`, `rv_pool_by_field` (11) | Both sets; 11 adds 20's (X-7) | Resolved by `35` R-008 |
| `run_id`, `sent_at` (20 view contract) | `pay_run_id`, `in_transit_at`, `paid_at` (17 `rv_pay_runs`) | 17's; LG-ONTIME text says "sent (`in_transit_at`)" | Resolved by `35` R-008 |
| `help.search` (23, two-part) | `<surface>.<page_or_component>.<event>` (00, 26 regex) | `marketing.faq_search.performed` | Resolved by `35` R-019 |
| `pay.statement.download` (00 example) | surface-first past tense (26 usage) | `app.statement.downloaded` | Resolved by `35` R-019 |
| `vetting.v_my_decisions`, `staffing.v_public_panels`, `profile.v_identities_masked`, `platform.v_audit_log_tenant` | `*_v` suffix (11, 15, 17, 18) | Suffix (X-8) | Resolved by `35` R-007 |
| `content.cookie_consents.host` (`marketing`, `app`, `labs`) | `platform.analytics_consents.surface` (`marketing`, `app`, `labs`, `ops`) | 26's (X-3) | Resolved by `35` R-127 (store dropped) |

No two tables share a name across schemas (DQ-S6 passes on the generated map), and every table named in `00` §8.1 and `03` §3 exists in a module document except `profile.languages` (row 1 above) and the four deferred v2 tables listed in §3.

---

## 12. Open questions

| # | Question | Refs | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-34-1 | Values for every provisional category in §4.2 (biometrics, non-accepted applicants, screening, pay and tax, letters after deletion, welfare, T&S cases, tickets) | D-08, E-49, S-14 | Legal closes D-08 per category; until then E-49 shows "pending legal review" (26 `is_provisional`) Default adopted per `35` R-132, R-166: provisional values ship (`is_provisional = true`, "pending legal review"); D-08 sets them. | Yes (E-49 copy) |
| Q-34-2 | May backups keep erased personal data for up to 13 months if replayed on restore, and how is that worded on E-49, S-14 and the lab deletion certificate? | C15, C16, ADR-0002 | Yes, with the §5.3 wording rendered from the backup parameter **Resolved by `35` R-130** (default adopted per R-166, D-08): disclosure rendered from `platform.backup_daily_copies` and `platform.backup_monthly_copies`; Legal confirms the period. | Yes (L-20 certificate) |
| Q-34-3 | Should CV files be in the off-site object backup (§5.1) given the practitioner can re-upload? | C15, ADR-0002 | Yes for active applicants only (applications not yet decided); otherwise excluded **Resolved by `35` R-130:** `cv-documents` is copied as a whole bucket. | No |
| Q-34-4 | PostHog US or EU cloud | D-43, 02 row 16 | EU cloud if most early practitioners are EU/UK residents; otherwise US, decided before analytics code lands (ADR-0008) **Resolved by `35` R-155:** PostHog EU Cloud (ADR-0008). | No |
| Q-34-5 | Is `standing_state` (`good`, `limited`) acceptable as an analytics property? | C4, C15, E §0.5 | Yes as a two-value enum on consented events only; never the account review reference | No |
| Q-34-6 | Finance definitions for `KPI-REVENUE` and `KPI-GROSS-MARGIN` (recognition date: invoice issue vs batch acceptance; fees included) | 13, 17, D-32 | Invoice issue date; payout and collection fees included from 17's journal | No |
| Q-34-7 | Which internal commitment metrics (C11, C14, C15, C18 in §8.3) become public in v1? | D-64, A-27 | `LG-DELETE-ONTIME`, `LG-EXPORT-ONTIME` and `LG-LEVELS` public in v1; welfare metrics staff-only | No |
| Q-34-8 | Region pinning: what contract term triggers a second Supabase project? | `00` §4, 02 | The first SOW that requires in-region storage; tenant-content categories move, practitioner schemas stay global | No |
| Q-34-9 | Does the deletion replay log (pseudonymous UUIDs only) itself need a retention category? | C15 | Yes: `ephemeral` with a 13-month TTL tied to `platform.backup_monthly_copies` **Resolved by `35` R-130:** category `deletion_replay`, 400 days (§4.2). | No |
