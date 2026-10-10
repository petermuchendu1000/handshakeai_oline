# 23 · Content & Benchmarks

*Module 23 · Code CNT · Schema `content` · Owner: Comms and Brand (founder at MVP, acting as `content_designer`); Legal owns legal documents; Data owner owns benchmarks · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 20 Open Ledger (**OHS**: `GetLedgerFigure`, `GetPublicLedger`) · 25 Ops (**OHS**: `GetCommitmentStatus`, claimability events) · 13 Lab Accounts & Engagements (**C/S**: `ListEngagementListings`, `GetEngagementListing`, engagement events for revalidation) · 17 Pay (**OHS**: `GetPublicPaySheet` for M-10) · 11 Profile (**OHS**: `CountVerifiedPool`, `GetTaxonomy` for M-03/M-37) · 16 Quality (**PL**: `agreement_snapshots` reporting view for benchmark human-ceiling rows) · 10 IAM (**OHS**: actor, staff mapping) · 26 Platform (**SK**: files, audit, outbox, config, retention) · Git repository + CI (**ACL**: MDX source) |
| Depended on by (downstream) | 24 Support (**OHS**: `SearchHelpArticles`, `GetHelpArticle`) · 22 Communications (**OHS**: `GetCopyGate`; consumes legal-change, request events) · every surface that renders gated copy (**OHS**: `GetCopyGate`) · marketing site (all M- and S- legal pages) · 13 (redirect service for retired templates) |
| Commitments enforced | **C6 / AP7**: no hand-typed statistic in any published content; figures are Ledger figure or benchmark-result embeds · **all C1–C22 copy**: commitment-stating sentences are copy gates that render pre-live until 25 marks the commitment claimed (D-73) · **C19**: the practitioner agreement is published before application, every version kept and diffable, never retroactive · **C11, C21**: named credit, stories and press access only with recorded, revocable consent · **C15**: cookie consent recorded, no advertising category, GPC honoured · **C16**: diligence documents state true status; client data never in an open benchmark without consent (D-80) · **C22**: outcomes research listed whatever it finds |
| Blueprint pages | Primary: M-01, M-02, M-03, M-06, M-07, M-08, M-09, M-10, M-11, M-12, M-14, M-15, M-16, M-17 (v2), M-22, M-23, M-24, M-30–M-42, S-13–S-23, L-26 · Contributes: E-52 (articles), M-04/M-05 (sitemap, field chips), M-20/M-21 (method pages), L-20 (trust links), E-15/S-01 (legal acceptance) |
| Decisions referenced | D-11, D-14, D-16, D-22, D-24, D-37, D-53, D-64, D-70, D-73, D-74, D-75, D-79, D-80 |

## 1. Purpose

Content & Benchmarks owns everything we **publish as content**: marketing and service pages, field pages, stories, guides, research articles, benchmarks and their leaderboards, case studies, press, help articles and the FAQ, the legal hub with versioned documents, the diligence library, copy gates, redirects and the sitemap. Source text is **MDX in the repository** (`02` row 27): versioned, reviewable in pull requests, editable by Claude, $0. The database holds the **registry** of what is published (route, type, owner, review date, version, commit, hash, embedded figures and gates), plus the things that cannot live in git: consents, cookie choices, legal acceptances, benchmark results, diligence documents, document and press requests, feedback, and subscriptions.

Content never contains a hand-typed statistic (CLAUDE.md principle 5). A figure is a `<LedgerFigure>` embed resolved through 20, or a `<BenchmarkTable>` embed resolved from this module's benchmark results with method, n and CI. Content never states a commitment as live on its own authority: the sentence is a copy gate switched by 25.

It does not own engagement listings (13 owns M-04 and M-05 state), Ledger values (20), the pay sheet values (17), eligibility (12), the support threads behind the help centre (24), or message templates (22).

### 1.1 Responsibilities
- The MDX content pipeline: lint in CI, preview builds, merge-to-publish, and the post-deploy **content sync** that registers versions in `content.*`.
- Document registry: types, routes, slugs (immutable after publication), owners, review-by dates, retirement with 301 or 410.
- Legal hub (S-13–S-21): versioned legal documents with effective dates, plain summaries, change strips, diffs, PDF/DOCX, pending-change notices, version archive; legal acceptances at sign-up.
- Copy gates: registry of gated strings across UI catalogues, MDX and templates; resolution to live or pre-live variants; revalidation when claimability changes.
- Benchmarks: definitions, versions, datasets (with the client-data guard), results and leaderboards; research articles that cite them.
- Help articles and FAQ entries as one source with two templates (public M-16, in-app E-52; D-53), full-text search, article feedback, review-by discipline.
- Public listings that are content-owned: stories, guides, research, cases, press announcements, help categories; the sitemap, RSS/Atom feeds and redirects (including stubs for retired templates, M §0.4).
- Consents for portraits, quotes, videos, named credit, Open Door press access and client naming (C11, C13, C21); withdrawal within a published window.
- Diligence library (L-26) and document requests, security-documentation requests (M-32), questionnaires.
- Press requests (M-23 Open Door, C21).
- Cookie consent records (S-17) and update subscriptions (research newsletter, subprocessor changes, ownership changes).

### 1.2 Out of scope
- Engagement listings, their status lines and closed-page policy: 13 (`labs.engagement_listings`, D-70). This module renders field-page chips from 13's query and puts 13's listings in the sitemap.
- Ledger metric definitions, values, freezes and the M-20/M-21 pages: 20. Content hosts method prose that 20 links to, and embeds figures.
- Commitment status: 25 (`ops.commitments`). Content reads claimability; it never sets it.
- Message templates and email delivery: 22. Content acknowledges requests through 22 events.
- Support tickets, contact routes and the E-52 page state: 24. Content supplies articles and search.
- Practitioner agreement **signatures** (E-18) and SOW signatures (L-03): 14 and 13. Content publishes the text and records only general terms acceptances.
- Open Floor moderation (A-28): 25 (v2). Content holds threads and posts (v2).
- Lead capture (M-43): 13.

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C6 / AP7 (X11, as amended by `35` R-030: every published figure resolves to a Ledger metric definition version, a published benchmark result row with method version, n and CI, or an export-schema datasheet field definition, and carries `definition_ref`) | CI lint `CNT-RAW-NUMBER` fails a build with a statistic outside `<LedgerFigure>` / `<BenchmarkTable>`; the sync rejects a version whose embedded metric keys do not resolve to a published or live-internal metric definition in 20, or whose figures lack a `definition_ref` | `content.no_raw_statistics`, `content.embedded_metrics_resolve` | All figures (via 20) |
| All C1–C22 gated copy (D-73) | CI lint `CNT-GATE` fails when a commitment phrase sits outside a `<Gate>`; `GetCopyGate` returns pre-live unless 25 reports `claimed`; unknown status renders pre-live (AP11) | `content.gated_copy_requires_gate`, `content.gate_fails_closed_to_prelive` | Commitments live (A-27) |
| C19 Plain Contract | Practitioner agreement versions are immutable, archived and diffable; a material change needs `effective_on >= published_at + C19.terms_change_notice_days`; acceptance records pin the version | `content.legal_versions_immutable`, `content.material_change_needs_notice` | — |
| C3 (agreement changes never retroactive) | Running placements stay on the version they signed (14 pins `document_signatures`); content shows "You signed v3.2" and "Compare with current" | `content.signed_version_shown` | — |
| C11, C21 | `CNT-CONSENT` lint: every named person, portrait, quote or video references an active consent; revocation retires the documents and assets within `content.consent_withdrawal_days` | `content.named_person_requires_consent`, `content.revocation_retires_content` | — |
| C13 | `CNT-CLIENT-NAME`: a client name or logo appears only with an active `case_study_naming` or `client_logo` consent from that lab | `content.client_name_requires_consent` | LG-SECTOR (via 13) |
| C15 | Cookie preferences have no advertising category; GPC/DNT recorded and honoured; no consent banner where only essential cookies are used | `content.cookie_categories_minimal`, `content.gpc_honoured` | — |
| C16 | Diligence documents carry their true status (`pending` with expected date); benchmark datasets flagged `uses_client_data` cannot be published as downloadable without client consent (D-80) | `content.client_data_dataset_requires_consent` | — |
| C22 | A research item tagged `outcomes_study` cannot be retired or hidden from M-41 except through a correction notice | `content.outcomes_study_not_hideable` | — |

## 2. Entities

### 2.1 Entity-relationship diagram

Documents, legal hub, copy gates and media (`COOKIE_CONSENT` removed: cookie choices live in 26's `platform.analytics_consents`, `35` R-127):

```mermaid
erDiagram
  DOCUMENT ||--|{ DOCUMENT_VERSION : "versioned as"
  DOCUMENT ||--o{ REDIRECT : "redirected by"
  DOCUMENT_VERSION ||--o{ ARTICLE_FEEDBACK : "rated by"
  DOCUMENT_VERSION }o--o{ MEDIA_ASSET : "embeds"
  MEDIA_ASSET }o--o| CONSENT : "covered by"
  DOCUMENT_VERSION }o--o{ CONSENT : "relies on"
  COPY_GATE ||--o{ COPY_GATE_USAGE : "used at"
  DOCUMENT_VERSION ||--o{ COPY_GATE_USAGE : "contains"
  LEGAL_DOCUMENT ||--|{ LEGAL_DOCUMENT_VERSION : "versioned as"
  LEGAL_DOCUMENT_VERSION ||--o{ LEGAL_ACCEPTANCE : "accepted in"
  DOCUMENT {
    uuid id PK
    text type "page story guide help_article etc"
    text route UK
    text slug
    text status "see state machine"
    uuid current_version_id FK
    date review_by_on
    uuid owner_staff_id FK
  }
  DOCUMENT_VERSION {
    uuid id PK
    uuid document_id FK
    int version_no
    char git_commit_sha
    char source_sha256
    text[] ledger_metric_keys
    text[] copy_gate_keys
    tsvector search_tsv
    text status
  }
  LEGAL_DOCUMENT {
    uuid id PK
    text key UK "terms privacy dpa etc"
    text route UK
    uuid current_version_id FK
  }
  LEGAL_DOCUMENT_VERSION {
    uuid id PK
    uuid legal_document_id FK
    text version_label "v3.2"
    date effective_on
    boolean is_material
    text status
    uuid pdf_file_id FK
  }
  LEGAL_ACCEPTANCE {
    uuid id PK
    uuid user_id FK
    uuid legal_document_version_id FK
    text context
    timestamptz accepted_at
  }
  COPY_GATE {
    uuid id PK
    text key UK
    text commitment_id "C1 to C22"
    text live_message_key
    text prelive_message_key
    text cached_claimability
  }
  CONSENT {
    uuid id PK
    text consent_type
    text subject_kind
    uuid practitioner_id
    uuid lab_org_id
    text status
  }
  MEDIA_ASSET {
    uuid id PK
    text kind
    uuid file_id FK
    uuid consent_id FK
    text status
  }
```

Benchmarks, diligence, requests and subscriptions:

```mermaid
erDiagram
  BENCHMARK ||--|{ BENCHMARK_VERSION : "versioned as"
  BENCHMARK_VERSION ||--o{ BENCHMARK_RESULT : "scores"
  BENCHMARK_VERSION }o--o| DOCUMENT : "method in research article"
  DILIGENCE_DOCUMENT ||--o{ DOCUMENT_REQUEST_ITEM : "requested in"
  DOCUMENT_REQUEST ||--|{ DOCUMENT_REQUEST_ITEM : "lists"
  LAB_ORG ||--o{ DOCUMENT_REQUEST : "files"
  PRESS_REQUEST }o--o{ CONSENT : "matched to Open Door opt-ins"
  UPDATE_SUBSCRIPTION }o--|| DOCUMENT : "follows topic"
  BENCHMARK {
    uuid id PK
    text slug UK
    text task_family
    text status
  }
  BENCHMARK_VERSION {
    uuid id PK
    uuid benchmark_id FK
    int version_no
    char dataset_sha256
    boolean uses_client_data
    text status
  }
  BENCHMARK_RESULT {
    uuid id PK
    uuid benchmark_version_id FK
    text subject_kind "model or human"
    text subject_name
    text metric_key
    numeric value
    numeric ci_low
    numeric ci_high
    int n_items
  }
  DILIGENCE_DOCUMENT {
    uuid id PK
    text category "L-26 checklist row"
    text access_mode
    uuid file_id FK
    text status
  }
  DOCUMENT_REQUEST {
    uuid id PK
    text ref UK "DQ code"
    uuid lab_org_id "null for prospects"
    text request_type
    text nda_status
    text status
  }
  DOCUMENT_REQUEST_ITEM {
    uuid id PK
    uuid document_request_id FK
    uuid diligence_document_id FK
  }
  PRESS_REQUEST {
    uuid id PK
    text ref UK "OD code"
    text request_kind
    text status
    date deadline_on
  }
  UPDATE_SUBSCRIPTION {
    uuid id PK
    text topic
    uuid user_id
    char email_sha256
    text status
  }
```

`LAB_ORG` belongs to 13 and is drawn only to show the reference.

### 2.2 Tables

Typed-ID prefixes added to `00` §3.2: `doc` document, `dcv` document version, `lgd` legal document, `lgv` legal document version, `lga` legal acceptance, `gat` copy gate, `cns` consent, `med` media asset, `bmk` benchmark, `bmv` benchmark version, `bmr` benchmark result, `dil` diligence document, `drq` document request, `prq` press request, `ups` update subscription. Human refs added to `00` §3.3: `DQ-<6>` document request, `OD-<6>` press request (Open Door).

#### content.documents

Registry of every published content page. Class: mutable aggregate (written only by the content sync and retirement commands). Scope: public when `published`. Retention: life of system (retired rows kept for redirects and citations).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `doc` |
| type | text | no | check in (`page`,`field_page`,`service_page`,`story`,`guide`,`research_article`,`case_study`,`press_release`,`help_article`,`faq_entry`,`ownership_disclosure`) | `ownership_disclosure` added for M-24/M-31/L-26 (§11 Q-CNT-6) |
| page_id | text | yes | `~ '^[MSL]-[0-9]{2}$'` | Blueprint ID for fixed pages and templates (M-15 for stories) |
| route | text | no | UK `uq_documents__route` | e.g. `/stories/maria-okafor`, `/help/practitioners#pay-schedule` for FAQ entries |
| slug | text | yes | kebab-case; immutable once `first_published_at` is set (trigger) | `00` §3.3 |
| locale | text | no | default `'en'` | |
| audience | text | no | check in (`practitioner`,`lab`,`everyone`) | Drives the paper or lab mood and nav |
| field_id | uuid | yes | | `profile.fields` (field pages, stories, guides) |
| help_category | text | yes | check in (`getting_started`,`qualifications`,`briefs_workspace`,`reviews_challenges`,`pay_tax`,`good_standing`,`practice_record`,`account_security`,`protected_assignments`, and for `audience = lab`: `lab_delivery`,`lab_quality`,`lab_security`,`lab_billing`,`lab_access`) | E-52 grid; lab categories serve L-25 (`35` R-161); required for `help_article`, `faq_entry` |
| context_page_ids | text[] | no | default `'{}'`; each `~ '^[MESWLA]-[0-9]{2}$'` | Pages that show this article as contextual help (frontmatter, `35` R-161) |
| is_candid | boolean | no | default false | Marks a "candid question" shown in E-52's candid-questions list (24 `GetHelpHome`) (`35` R-161) |
| faq_section | text | yes | | M-16 group (Applying, Pay, Good Standing, …) |
| source_path | text | no | UK | `content/<type>/<slug>.mdx` in the repo |
| owner_staff_id | uuid | no | FK `iam.staff_members` | E-52 "Articles have owners" |
| review_by_on | date | no | | Interpreted in UTC; overdue → banner and owner task |
| is_indexable | boolean | no | default true | `noindex` for thin or private pages |
| status | text | no | check in (`scheduled`,`published`,`retired`) | §3.1 |
| current_version_id | uuid | yes | FK `document_versions` (deferrable) | |
| publish_at | timestamptz | yes | | Frontmatter `publish_at` for scheduled pages |
| first_published_at | timestamptz | yes | | |
| retired_at | timestamptz | yes | | |
| retire_mode | text | yes | check in (`redirect`,`gone`) | 301 to successor or 410 (story withdrawn) |
| successor_document_id | uuid | yes | FK `documents` | Required when `retire_mode = redirect` |
| retire_reason | text | yes | check in (`replaced`,`consent_withdrawn`,`outdated`,`legal`,`client_request`) | |
| is_outcomes_study | boolean | no | default false | C22 guard |
| created_at, created_by, updated_at, updated_by, lock_version | | no | | `created_by` = system (sync) |

Indexes: `uq_documents__route`, `uq_documents__source_path`, `ix_documents__type_status`, `ix_documents__help_category` (partial), `ix_documents__review_by_on` (partial published). Trigger `documents__slug_immutable`.

#### content.document_versions

One published revision of a document, as built from one commit. Class: versioned document (rows are created already immutable: there is no database draft, drafts live in git branches and preview builds; trigger `document_versions__immutable` allows only `status` to change). Scope: public when published. Retention: life of system.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `dcv` |
| document_id | uuid | no | FK | |
| version_no | int | no | UK with document_id | |
| git_commit_sha | char(40) | no | `~ '^[0-9a-f]{40}$'` | |
| source_sha256 | char(64) | no | | Hash of the MDX source |
| compiled_sha256 | char(64) | no | | Hash of the compiled module in the deployed bundle |
| release | text | no | | Deploy release ID |
| title | text | no | `<= 200` | |
| summary | text | yes | `<= 400` | TL;DR or 2-line summary |
| frontmatter | jsonb | no | | Validated by the type's zod schema |
| frontmatter_schema_version | int | no | | |
| body_text | text | no | | Plain text extracted for search and feedback context |
| search_tsv | tsvector | no | generated always as (`setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', coalesce(summary,'')), 'B') || to_tsvector('english', body_text)`) stored | GIN index |
| ledger_metric_keys | text[] | no | default `'{}'` | `LG-*` keys embedded |
| figure_definition_refs | jsonb | no | default `'[]'` | One `definition_ref` per published figure (`35` R-030, X11): `{kind, ref}` with `kind` in (`ledger_metric_version`, `benchmark_result`, `datasheet_field`); the sync rejects a figure without one |
| benchmark_version_ids | uuid[] | no | default `'{}'` | Benchmark tables embedded |
| copy_gate_keys | text[] | no | default `'{}'` | |
| consent_ids | uuid[] | no | default `'{}'` | Consents this version relies on |
| media_asset_ids | uuid[] | no | default `'{}'` | |
| account_panels | text[] | no | default `'{}'` | In-app panel kinds used (E-52 "In your account"), e.g. `next_pay_date` |
| authors | jsonb | no | default `'[]'` | `{kind: staff/practitioner, ref, display_name, field, level}`; practitioner authors need `named_credit_research` consent |
| reading_minutes | int | yes | | |
| lint_result | jsonb | no | | CI lint report (rule → pass/warn) |
| lint_rule_version | int | no | | |
| approved_by_staff_id | uuid | no | FK `iam.staff_members` | The pull-request approver, mapped from the Git identity (§11 Q-CNT-4) |
| published_at | timestamptz | no | | |
| status | text | no | check in (`published`,`superseded`,`withdrawn`) | §3.2 |
| correction_note | text | yes | `<= 500` | Shown as "Corrected DD Mon" (M-41, M-42) |
| recorded_at, recorded_by | | no | | |

Indexes: `uq_document_versions__document_id_version_no`; `ix_document_versions__search_tsv` (GIN); `ix_document_versions__title_trgm` (GIN `gin_trgm_ops`, typo tolerance); `ix_document_versions__ledger_metric_keys` (GIN), `ix_document_versions__copy_gate_keys` (GIN) for revalidation lookups.

#### content.redirects

Class: mutable aggregate. Scope: public (middleware reads it). Retention: life of system.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| from_path | text | no | UK | Exact path |
| to_path | text | yes | required when status_code = 301 | |
| status_code | int | no | check in (301, 410) | |
| reason | text | no | check in (`slug_change`,`retired_successor`,`consent_withdrawn`,`template_retired`,`legacy`) | |
| document_id | uuid | yes | FK | |
| is_active | boolean | no | default true | |
| created_at, created_by, updated_at, updated_by, lock_version | | no | | |

Rule: no redirect chains (a new redirect whose `to_path` is another redirect's `from_path` is rewritten to the final target); checked by the sync.

#### content.legal_documents

Class: mutable aggregate. Scope: public. Retention: life of system.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `lgd` |
| key | text | no | UK; check in (`terms`,`privacy`,`privacy_practitioners`,`privacy_requests_form`,`practitioner_agreement`,`client_terms`,`dpa`,`cookies`,`subprocessors`,`accessibility`,`referral_terms`,`responsible_disclosure`,`work_log_policy`) | `work_log_policy` = M-11's governing text |
| page_id | text | no | | S-13 … S-21, M-11 |
| route | text | no | UK | `/legal/terms`, … |
| audience | text | no | check in (`everyone`,`practitioners`,`labs`) | Legal-hub nav group (S §0.3) |
| hub_group | text | no | check in (`everyone`,`practitioners`,`labs`,`security`) | |
| owner_staff_id | uuid | no | | Legal |
| current_version_id | uuid | yes | FK (deferrable) | The version in force |
| pending_version_id | uuid | yes | FK (deferrable) | A scheduled version, drives the "pending change" banner |
| created_at, created_by, updated_at, updated_by, lock_version | | no | | |

#### content.legal_document_versions

Class: versioned document (immutable once created; only `status` advances). Scope: public; every version kept and linkable (`?v=3.1`). Retention: life of system plus statutory period.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `lgv` |
| legal_document_id | uuid | no | FK | |
| version_no | int | no | UK with legal_document_id | |
| version_label | text | no | `~ '^v[0-9]+\.[0-9]+$'` | "v3.2" |
| effective_on | date | no | | Civil date in the contracting entity's zone (`platform.config_parameters` `legal.entity_time_zone`) |
| published_at | timestamptz | no | | |
| is_material | boolean | no | | Material changes need notice (§3.3 guard) |
| non_material_reason | text | yes | required when `is_material = false` and a previous version exists | e.g. "Typo in §4.2; no change in meaning" |
| plain_summary | jsonb | no | 1–8 bullets | "In plain words" box (S §0.3) |
| change_summary | text | no | `<= 500` | One line for "What changed" |
| source_sha256 | char(64) | no | | |
| git_commit_sha | char(40) | no | | |
| pdf_file_id | uuid | yes | | Tagged PDF generated from the same source (job) |
| docx_file_id | uuid | yes | | S-16 redlines |
| approved_by_staff_id | uuid | no | | Holds `legal_approver` |
| decision_record_id | uuid | yes | | Required for material versions of `practitioner_agreement`, `terms`, `privacy_practitioners`, `referral_terms`, `work_log_policy` (they change practitioners' terms; `00` §12.1) |
| status | text | no | check in (`scheduled`,`in_force`,`superseded`,`withdrawn`) | §3.3 |
| superseded_at | timestamptz | yes | | |
| recorded_at, recorded_by | | no | | |

Indexes: `uq_legal_document_versions__doc_version_no`, `uq_legal_document_versions__doc_label`, partial unique `uq_legal_document_versions__one_in_force` (legal_document_id) where status = `in_force`.

#### content.legal_acceptances

Acknowledgements of general terms (S-01 consent line, lab sign-up, pending-change acknowledgement in E-25 / L-01). Practitioner agreement and SOW **signatures** are owned by 14 and 13. Class: append-only ledger. Scope: owner; staff `content:read`. Retention: `contract_records` (one period, `platform.contract_records_retention_years`, shared with 11, 13 and 14; D-08; `35` R-129). Stated before as: life of account + 6 years.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `lga` |
| user_id | uuid | no | FK `iam.users` | |
| legal_document_version_id | uuid | no | FK | |
| context | text | no | check in (`sign_up`,`lab_sign_up`,`change_acknowledgement`,`form_submission`) | |
| page_id | text | no | | Where it happened (S-01, M-43, E-25 …) |
| text_sha256 | char(64) | no | | Hash of the exact consent line shown |
| accepted_at | timestamptz | no | | |
| recorded_at, recorded_by | | no | | |

Trigger `legal_acceptances__append_only`. Index `uq_legal_acceptances__user_version_context`.

#### content.copy_gates

Registry of every gated string (`00` §13). Sources: UI message catalogues (`<pageId>.<section>.<name>` keys flagged `gate: C#`), MDX `<Gate commitment="C4" id="…">` blocks, and 22 template variables. Class: mutable aggregate (sync + claimability cache). Scope: public (key, commitment, which variant is active). Retention: life of system.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `gat` |
| key | text | no | UK | e.g. `M-07.hero.promise`, `mdx:good-standing#review-sla` |
| commitment_id | text | no | `~ '^C([1-9]|1[0-9]|2[0-2])$'` | |
| source | text | no | check in (`catalogue`,`mdx`,`template`) | |
| live_message_key | text | no | | ICU message key or MDX block hash |
| prelive_message_key | text | no | | Pre-live variant ("what we will publish / how it will work, and when") |
| cached_claimability | text | no | check in (`not_claimable`,`claimable`,`claimed`,`revoked`,`unknown`) default `'unknown'` | Copy of 25's status for fast rendering |
| active_variant | text | no | generated: `live` when `cached_claimability = 'claimed'`, else `prelive` | §4.2 |
| claimability_as_of | timestamptz | yes | | |
| status | text | no | check in (`active`,`retired`) | No state diagram: lifecycle follows the source string |
| synced_at | timestamptz | no | | |
| created_at, updated_at, lock_version | | no | | |

#### content.copy_gate_usages

Projection: where each gate is rendered, for targeted revalidation. Class: projection (rebuilt by the sync). Scope: staff. Retention: rebuilt.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| copy_gate_id | uuid | no | FK | |
| surface | text | no | check in (`route`,`template`,`component`) | |
| route_or_ref | text | no | | Route (`/good-standing`), template key, or component name |
| page_id | text | yes | | |
| cache_tag | text | no | | e.g. `gate:M-07.hero.promise` |

Index `uq_copy_gate_usages__gate_surface_ref`.

#### content.consents

Recorded permission to publish a person's likeness, words or name, or a lab's name (C11, C13, C21). Class: mutable aggregate (status only; grant facts immutable by trigger). Scope: subject-owned (practitioner sees their own); staff `content:read`. Retention: life of the consent + 3 years after revocation or expiry; external persons' contact columns erased at revocation + 30 days.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `cns` |
| consent_type | text | no | check in (`story_portrait`,`story_quote`,`story_video`,`named_credit_research`,`named_credit_case`,`open_door_press`,`case_study_naming`,`client_logo`,`client_quote`,`named_to_client`,`monitoring_policy_ack`) | `named_to_client`: per client (`lab_org_id` in `scope`), revocable; `monitoring_policy_ack`: the M-11 version acknowledged at offer acceptance, recorded by 14 on the offer (`35` R-161) |
| subject_kind | text | no | check in (`practitioner`,`lab_org`,`external_person`) | |
| practitioner_id | uuid | yes | required when subject_kind = practitioner | |
| lab_org_id | uuid | yes | required when subject_kind = lab_org | |
| external_person_name | text | yes | `pii:direct` | Journalists' sources are never stored here; only people we feature |
| external_person_email | text | yes | `pii:direct` | |
| scope | jsonb | no | | Which documents or fields, e.g. `{fields: [..], document_ids: [..]}` |
| consent_text_sha256 | char(64) | no | | Exact consent wording shown |
| granted_via | text | no | check in (`in_app`,`signed_form`,`email_confirmation`,`lab_admin_in_portal`) | |
| evidence_file_id | uuid | yes | | Signed form or confirmation record |
| granted_at | timestamptz | no | | |
| expires_on | date | yes | | |
| is_paid_contribution | boolean | no | default false | D-37 disclosure ("[Name] was paid for the time this interview took") |
| status | text | no | check in (`active`,`revoked`,`expired`) | §3.4 |
| revoked_at | timestamptz | yes | | |
| revoke_reason | text | yes | `<= 300` | Optional: "no questions asked" (M-14) |
| withdrawal_due_at | timestamptz | yes | | `revoked_at + content.consent_withdrawal_days` |
| withdrawal_completed_at | timestamptz | yes | | |
| created_at, created_by, updated_at, updated_by, lock_version | | no | | |

Indexes: `ix_consents__practitioner_id` (partial), `ix_consents__lab_org_id` (partial), `ix_consents__status_withdrawal_due_at` (partial revoked).

#### content.media_assets

Class: mutable aggregate. Scope: public when used by published content; otherwise staff. Retention: deleted (file and row content) at consent withdrawal completion; otherwise life of use.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `med` |
| kind | text | no | check in (`portrait`,`video`,`audio`,`image`,`logo`,`figure`,`document`) | |
| file_id | uuid | no | `platform.files`; bucket `public-assets` (R2) | |
| alt_text | text | no | `<= 300` | Names the person for portraits (M-14 a11y) |
| caption | text | yes | | |
| transcript_file_id, captions_file_id | uuid | yes | required for `video` and `audio` | WCAG; M-14/M-15 |
| consent_id | uuid | yes | FK `consents`; required for `portrait`, `video`, `audio` of a person and for client `logo` | |
| rights | text | no | check in (`owned`,`licensed`,`consented`) | |
| licence_expires_on | date | yes | | |
| status | text | no | check in (`active`,`withdrawn`) | §3.4 (follows consent) |
| created_at, created_by, updated_at, updated_by, lock_version | | no | | |

#### content.article_feedback

"Was this helpful?" on help articles, FAQ entries and guides (E-52, M-16, M-22). Class: append-only ledger. Scope: staff `content:read`. Retention: 13 months.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| document_version_id | uuid | no | FK | |
| surface | text | no | check in (`public`,`in_app`) | M-16 vs E-52 template |
| is_helpful | boolean | no | | |
| comment | text | yes | `<= 500` | Optional; not shown publicly |
| user_id | uuid | yes | | Null on public pages |
| session_hash | char(64) | no | | Rotating salted hash for dedupe; no IP stored |
| recorded_at, recorded_by | | no | | |

Index `uq_article_feedback__version_session` (one vote per session per version).

#### content.cookie_consents

**Dropped per `35` R-127** (kept here as history): there is one consent store, `platform.analytics_consents` (26; keyed hash; surfaces `marketing`, `app`, `labs`, `ops`; with `gpc_signal` and `expires_at`). S-17 calls `platform.RecordAnalyticsConsent`; re-prompt after `content.cookie_consent_months` (12); retention category `analytics_consent`. The former table definition follows.

S-17 choices. Class: append-only ledger. Scope: system and staff. Retention: 13 months after `expires_at`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| consent_id | uuid | no | | Random ID stored in the first-party `pc_consent` cookie; no IP, no user agent |
| policy_version_id | uuid | no | FK `legal_document_versions` (cookies) | |
| analytics | boolean | no | | The only optional category; no advertising category exists |
| gpc_signal | boolean | no | | Global Privacy Control or DNT present → analytics forced false |
| host | text | no | check in (`marketing`,`app`,`labs`) | App hosts need no banner when analytics there is cookieless (S-17) |
| user_id | uuid | yes | | When signed in |
| expires_at | timestamptz | no | | `recorded_at + content.cookie_consent_months` (12) |
| recorded_at, recorded_by | | no | | |

#### content.update_subscriptions

Double-opt-in email subscriptions to content topics: research newsletter (M-41), subprocessor changes (S-18), ownership changes (L-26, M-31), legal changes. Class: mutable aggregate. Scope: owner (if signed in); staff. Retention: deleted 30 days after unsubscribe.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `ups` |
| topic | text | no | check in (`research`,`subprocessors`,`ownership`,`legal_changes`) | |
| user_id | uuid | yes | | |
| lab_org_id | uuid | yes | | Lab admin subscriptions (L-26 org-wide ownership alerts are automatic for admins; this is the opt-in for others) |
| email | text | yes | `pii:direct`; required when user_id is null | |
| email_sha256 | char(64) | no | | Dedupe |
| status | text | no | check in (`pending_confirmation`,`active`,`unsubscribed`) | §3.8 |
| confirmed_at, unsubscribed_at | timestamptz | yes | | |
| created_at, updated_at, lock_version | | no | | |

Index `uq_update_subscriptions__topic_email_sha256`.

#### content.benchmarks

A published evaluation task (M-41 datasets shelf, leaderboards in M-42). Class: mutable aggregate. Scope: public when published. Retention: life of system.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `bmk` |
| slug | text | no | UK | `/research/benchmarks/<slug>` |
| title | text | no | `<= 200` | |
| task_family | text | no | check in (`pairwise_preference`,`rubric_grading`,`reference_response`,`verifier`,`agreement_ceiling`,`other`) | |
| field_ids | uuid[] | no | default `'{}'` | |
| description | text | no | `<= 2000` | |
| licence | text | no | e.g. `CC-BY-4.0`, `research-only` | |
| owner_staff_id | uuid | no | | Holds `data_owner` |
| status | text | no | check in (`draft`,`published`,`retired`) | §3.5 |
| current_version_id | uuid | yes | FK (deferrable) | |
| created_at, created_by, updated_at, updated_by, lock_version | | no | | |

#### content.benchmark_versions

Class: versioned document (mutable while `draft`; immutable from `published` by trigger). Scope: public when published. Retention: life of system (retracted versions stay with a notice).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `bmv` |
| benchmark_id | uuid | no | FK | |
| version_no | int | no | UK with benchmark_id | |
| method_document_id | uuid | yes | FK `documents` (research article) | Required to publish |
| method_version | text | no | | Statistic, CI method, scoring rubric version |
| scoring_spec | jsonb | no | | Metric keys, direction (higher is better), aggregation, CI method |
| scoring_spec_schema_version | int | no | | |
| dataset_file_id | uuid | yes | | Downloadable dataset (R2 `public-assets`) when `is_dataset_public` |
| dataset_sha256 | char(64) | yes | | |
| item_count | int | no | `>= 0` | |
| is_dataset_public | boolean | no | default false | |
| uses_client_data | boolean | no | | Set by the data owner; checked against item provenance from 15 |
| client_consent_ids | uuid[] | no | default `'{}'` | `case_study_naming` / data-release consents; required when `uses_client_data and is_dataset_public` (D-80) |
| min_n_items | int | no | default from `content.benchmark_min_items` | Results below are not published |
| released_on | date | yes | | |
| status | text | no | check in (`draft`,`published`,`superseded`,`retracted`) | §3.6 |
| retraction_note | text | yes | required when `retracted` | |
| created_at, created_by, updated_at, updated_by | | no | | No lock_version (versioned document) |

#### content.benchmark_results

One row per subject × metric on a benchmark version: the leaderboard data. Class: append-only ledger (inserted while the version is `draft`; corrections are new rows with `corrects_id` before publish, or a new benchmark version after). Scope: public when the version is published. Retention: life of system.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `bmr` |
| benchmark_version_id | uuid | no | FK | |
| subject_kind | text | no | check in (`model`,`expert_panel`,`expert_ceiling`,`baseline`) | Humans appear only as panels or ceilings, never as individuals |
| subject_name | text | no | `<= 120` | e.g. vendor model name and version as publicly released |
| subject_version | text | yes | | |
| subject_released_on | date | yes | | |
| metric_key | text | no | must be in the version's `scoring_spec` | |
| value | numeric(12,6) | no | | |
| ci_low, ci_high | numeric(12,6) | yes | `ci_low <= value <= ci_high` | Required unless the spec says the metric has no CI |
| n_items | int | no | `>= min_n_items` of the version | |
| n_raters | int | yes | | For expert rows; suppressed below 5 (`00` §4) |
| source | text | no | check in (`measured_by_us`,`reported_by_vendor`) | M-40 "Reported by" vs "Measured by us" labelling |
| source_ref | text | yes | | Run ID, or a `quality.rv_project_agreement` snapshot ID for `expert_ceiling` |
| definition_ref | text | no | | Method version of the benchmark this row was computed under; with `n_items` and the CI this is the row's X11 `definition_ref` (`35` R-030) |
| evaluated_on | date | no | | |
| corrects_id | uuid | yes | FK `benchmark_results` | |
| recorded_at, recorded_by | | no | | |

Trigger `benchmark_results__append_only`; trigger `benchmark_results__version_draft_only` (insert only while the version is `draft`). Index `ix_benchmark_results__version_metric_value`.

#### content.diligence_documents

L-26 library and the M-32 policy library. Class: versioned document (one row per document version; `status` advances). Scope: by `access_mode`. Retention: life of system.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `dil` |
| series_key | text | no | | Stable key across versions, e.g. `soc2_status`, `classification_opinion_us` |
| category | text | no | check in (`ownership`,`governance`,`exclusivity`,`security_attestation`,`segregation`,`subprocessors`,`insurance`,`classification_opinion`,`practitioner_agreement`,`ip_provenance`,`authenticity_policy`,`ai_act_support`,`open_ledger`,`litigation`,`policy`,`questionnaire_prefill`) | L-26 checklist rows |
| title | text | no | `<= 200` | |
| version_label | text | no | | |
| document_on | date | yes | | Date of the document |
| status_line | text | no | `<= 200` | True status in words, e.g. "SOC 2 Type II: audit in progress" (D-14) |
| access_mode | text | no | check in (`public`,`signed_in_lab`,`nda_request`,`on_call`) | |
| file_id | uuid | yes | required unless `pending` or `on_call` | Bucket `diligence` (private) or `public-assets` |
| jurisdiction | text | yes | ISO 3166 | Classification opinions (C20) |
| owner_staff_id | uuid | no | | |
| expected_on | date | yes | required when `pending` | |
| status | text | no | check in (`pending`,`current`,`superseded`,`withdrawn`) | §3.7 |
| created_at, created_by, updated_at, updated_by | | no | | |

Index: partial unique `uq_diligence_documents__series_current` (series_key) where status = `current`.

#### content.document_requests

Requests for documents under NDA, questionnaires and diligence calls (L-26, M-32). Class: mutable aggregate. Scope: tenant when `lab_org_id` is set; staff. Retention: 3 years after closure; prospect contact columns erased 12 months after closure if no lab org was created.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK; `uq_document_requests__lab_org_id_id` | `drq` |
| ref | text | no | UK; `~ '^DQ-[0-9A-HJKMNP-TV-Z]{6}$'` | |
| requester_kind | text | no | check in (`lab_member`,`prospect`) | |
| lab_org_id | uuid | yes | | tenant |
| lead_id | uuid | yes | | `labs.leads` for prospects |
| requester_user_id | uuid | yes | | |
| contact_name | text | yes | `pii:direct`; required for prospects | |
| contact_email | text | yes | `pii:direct` | |
| organisation_name | text | yes | `<= 200` | |
| request_type | text | no | check in (`documents`,`questionnaire`,`diligence_call`) | |
| questionnaire_file_id | uuid | yes | | The lab's own questionnaire (scanned upload) |
| response_file_ids | uuid[] | no | default `'{}'` | Answered questionnaire, documents released |
| nda_status | text | no | check in (`not_required`,`pending`,`signed`) | |
| nda_envelope_ref | text | yes | | Documenso envelope ID (`02` row 25) |
| status | text | no | check in (`submitted`,`nda_pending`,`in_progress`,`fulfilled`,`declined`,`withdrawn`) | §3.9 |
| decline_reason | text | yes | `<= 500` | |
| assigned_staff_id | uuid | yes | | |
| due_at | timestamptz | no | | `submitted_at + content.document_request_business_days` (business calendar) |
| submitted_at, fulfilled_at | timestamptz | | | |
| created_at, updated_at, lock_version | | no | | |

#### content.document_request_items

Class: mutable aggregate child. Scope: as parent.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| document_request_id | uuid | no | FK | |
| diligence_document_id | uuid | no | FK | |
| released_at | timestamptz | yes | | When a signed URL was issued (audited) |

Index `uq_document_request_items__request_document`.

#### content.press_requests

M-23 press desk and Open Door (C21). Class: mutable aggregate. Scope: staff `content:read`. Retention: 2 years after closure; contact columns erased then.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `prq` |
| ref | text | no | UK; `~ '^OD-[0-9A-HJKMNP-TV-Z]{6}$'` | |
| request_kind | text | no | check in (`press_desk`,`open_door`) | |
| name | text | no | `pii:direct` | |
| outlet | text | no | `<= 200` | |
| beat | text | yes | | |
| email | text | no | `pii:direct` | |
| topic | text | no | `<= 2000` | |
| field_id | uuid | yes | | Field of practitioner wanted (Open Door) |
| deadline_on | date | yes | | |
| status | text | no | check in (`submitted`,`acknowledged`,`matching`,`forwarded`,`closed`,`declined`) | §3.10 |
| ack_due_at | timestamptz | no | | `content.press_ack_business_days` (1) |
| forwarded_count | int | no | default 0 | Opted-in practitioners who received the request summary |
| decline_reason | text | yes | | e.g. outside scope; never "unfavourable outlet" |
| assigned_staff_id | uuid | yes | | |
| created_at, updated_at, lock_version | | no | | |

Open Door rule (C21): we forward the request summary to practitioners with an active `open_door_press` consent in the field; **they** decide whether to contact the journalist directly. We never attend, never review quotes, and never record who replied.

#### v2 tables (deferred)

| Table | Version | Shape |
|---|---|---|
| `content.floor_threads` | v2 (M-17, C12) | id, field_id, title, author_practitioner_id (pseudonymous display), status (`open`,`locked`,`removed`), created_at; removal only through 25's `DecideModerationReport` with a public log entry |
| `content.floor_posts` | v2 | id, thread_id, author_practitioner_id, body (erasable companion by hash), edited_at with visible history, status (`visible`,`removed`), moderation_action_id |

## 3. State machines

### 3.1 Document (`content.documents.status`)

```mermaid
stateDiagram-v2
  [*] --> scheduled : SyncContentRelease [frontmatter publish_at in the future]
  [*] --> published : SyncContentRelease / PublishDocument
  scheduled --> published : content.publish_scheduled job [publish_at reached]
  published --> published : PublishDocument new version / previous version superseded
  published --> retired : RetireDocument [successor given for redirect, or gone]
  scheduled --> retired : RetireDocument
  retired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | scheduled | `SyncContentRelease` → `DraftDocument` | `publish_at > now()`; CI lint passed for the commit | Registry row; route reserved; not in sitemap; returns 404 publicly until published |
| — / scheduled | published | `PublishDocument` (sync or scheduled job) | Lint passed; embedded metric keys resolve in 20; gate keys exist; consents active; slug unused | `document_versions` row; `current_version_id`; outbox `content.document.published`; revalidate cache tags `route:<route>`, listing tags (`list:stories` …), sitemap |
| published | published | `PublishDocument` (new commit changes the source hash) | same | Previous version `superseded`; same event with `version_no` |
| published / scheduled | retired | `RetireDocument` | `retire_mode = redirect` needs a published successor; C22 outcomes-study items cannot retire (only correct) | `redirects` row (301 or 410); outbox `content.document.retired`; sitemap and listings revalidated |

### 3.2 Document version (`content.document_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> published : PublishDocument
  published --> superseded : newer version published
  published --> withdrawn : consent revoked or legal takedown
  superseded --> withdrawn : consent revoked
  superseded --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | published | `PublishDocument` | §3.1 | — |
| published | superseded | `PublishDocument` of the next version | — | Old version remains viewable only through version links where the type allows (legal documents use their own table) |
| published / superseded | withdrawn | `content.consent.revoked` handler or `RetireDocument` (reason `legal`) | — | Version no longer served; search excludes it; if it was current, the document is retired with `gone` |

### 3.3 Legal document version (`content.legal_document_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> scheduled : PublishLegalDocumentVersion [effective_on in the future, notice satisfied if material]
  [*] --> in_force : PublishLegalDocumentVersion [effective today, non-material or first version]
  scheduled --> in_force : content.legal_effective job [effective_on reached]
  scheduled --> withdrawn : WithdrawLegalDocumentVersion [before effective_on]
  in_force --> superseded : next version becomes in_force
  superseded --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | scheduled | `PublishLegalDocumentVersion` | actor `legal_approver`; if `is_material`: `effective_on >= today + C19.terms_change_notice_days` (default 30; S-13 "at least 30 days before"); plain summary 1–8 bullets; change summary present; for practitioner-facing documents a DR (`TERMS-CHANGE/publish`, §11 Q-CNT-3) | `pending_version_id`; PDF/DOCX generation job; outbox `content.legal_document.published` (22 sends change notices to the audience; S-13/S-15 pending banner) |
| — | in_force | `PublishLegalDocumentVersion` | first version, or `is_material = false` with `non_material_reason` | `current_version_id`; previous `superseded`; event as above |
| scheduled | in_force | `content.legal_effective` (daily 00:05 in the entity's zone) | `effective_on` reached | Current pointer moves; previous version `superseded`; outbox `content.legal_document.effective` *(proposed)*; next sign-in asks for `change_acknowledgement` where the document requires acceptance |
| scheduled | withdrawn | `WithdrawLegalDocumentVersion` | before `effective_on`; `legal_approver` | Pending banner removed; 22 sends a correction notice to everyone who received the change notice |
| in_force | superseded | next version in force | — | Archive link stays live (`?v=3.1`) with the "older version, in force 2 Mar–7 Oct 2026" banner |

The practitioner agreement never changes for a running placement: 14 pins the signed version on `document_signatures`, and a new version applies only to new offers or after the practitioner accepts it (C3, S-15).

### 3.4 Consent and media asset (`content.consents.status`, `content.media_assets.status`)

```mermaid
stateDiagram-v2
  [*] --> active : RecordConsent
  active --> revoked : RevokeConsent / retire dependent content within the withdrawal window
  active --> expired : content.expire_consents job [expires_on reached]
  revoked --> [*]
  expired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | active | `RecordConsent` | subject authenticated (practitioner in app, lab admin in portal) or signed form evidence for external persons; consent text hash recorded | Outbox `content.consent.recorded` *(proposed; audit/analytics only)* |
| active | revoked | `RevokeConsent` by the subject (any time, no reason needed) or staff on the subject's written request | — | `withdrawal_due_at`; outbox `content.consent.revoked`; dependent document versions → `withdrawn`, documents retired `gone` (410 "This story was withdrawn at the practitioner's request"), media assets → `withdrawn` and files deleted by retention; Open Door: no further press requests forwarded |
| active | expired | daily job | `expires_on < today` | Same effects as revocation, with a 14-day owner warning beforehand |

`content.media_assets.status` moves `active → withdrawn` only as a side effect of its consent leaving `active`, or by `RetireMediaAsset` (licence expiry); it has no other states.

### 3.5 Benchmark (`content.benchmarks.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : DefineBenchmark
  draft --> published : PublishBenchmark first version
  published --> retired : RetireBenchmark
  retired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | draft | `DefineBenchmark` | `data_owner` | — |
| draft | published | `PublishBenchmark` (first version) | §3.6 guards | Outbox `content.benchmark.published` *(proposed)* |
| published | retired | `RetireBenchmark` | `data_owner`; a retirement note | Leaderboard page stays read-only with "Retired on …"; dataset download kept if licence allows |

### 3.6 Benchmark version (`content.benchmark_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : DraftBenchmarkVersion
  draft --> draft : RecordBenchmarkResults
  draft --> published : PublishBenchmark [method article published, results meet n, client-data guard passes, second reviewer]
  published --> superseded : next version published
  published --> retracted : RetractBenchmarkVersion / correction notice on article and leaderboard
  superseded --> retracted : RetractBenchmarkVersion
  superseded --> [*]
  retracted --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | draft | `DraftBenchmarkVersion` | `data_owner` | — |
| draft | draft | `RecordBenchmarkResults` | metric keys in `scoring_spec`; CI bounds valid; `n_items >= min_n_items`; expert rows with `n_raters >= 5` | `benchmark_results` rows |
| draft | published | `PublishBenchmark` | method document published; `if uses_client_data and is_dataset_public` then client consents present (D-80); a second `data_owner` (or external reader, M-42 peer-review question) recorded as reviewer, different from the author | Version immutable; `benchmarks.current_version_id`; outbox `content.benchmark.published`; revalidate `benchmark:<slug>` |
| published | superseded | next version published | — | Old leaderboard viewable by version |
| published / superseded | retracted | `RetractBenchmarkVersion` | `retraction_note`; two people | Leaderboard shows the retraction banner, rows struck but visible; research article gets a correction note (M-41 "Corrected DD Mon") |

### 3.7 Diligence document (`content.diligence_documents.status`)

```mermaid
stateDiagram-v2
  [*] --> pending : UploadDiligenceDocument [file not yet available, expected_on set]
  [*] --> current : UploadDiligenceDocument [file present]
  pending --> current : UploadDiligenceDocument with file
  current --> superseded : newer version in the same series becomes current
  current --> withdrawn : WithdrawDiligenceDocument
  pending --> withdrawn : WithdrawDiligenceDocument
  superseded --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | pending | `UploadDiligenceDocument` | `expected_on` set; status line states the truth ("Classification opinion for Canada: expected Jan 2027") | L-26 checklist row shows the expected date |
| — / pending | current | `UploadDiligenceDocument` | file scanned clean; owner set; category `security_attestation` status line matches A-27/M-32 status (D-14) | Previous `current` in the series → `superseded`; outbox `content.diligence_document.published` *(proposed)*; category `ownership` also triggers the ownership-change notice (§4.8) |
| current / pending | withdrawn | `WithdrawDiligenceDocument` | reason | Removed from L-26 and M-32 |

### 3.8 Update subscription (`content.update_subscriptions.status`)

```mermaid
stateDiagram-v2
  [*] --> pending_confirmation : Subscribe
  pending_confirmation --> active : ConfirmSubscription [token valid within 7 days]
  pending_confirmation --> unsubscribed : token expired
  active --> unsubscribed : Unsubscribe
  unsubscribed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | pending_confirmation | `Subscribe` | Turnstile passed (anonymous) | 22 sends a double opt-in email (p4) |
| pending_confirmation | active | `ConfirmSubscription` | token valid | — |
| pending_confirmation / active | unsubscribed | `Unsubscribe` or token expiry | — | Row deleted 30 days later by retention |

### 3.9 Document request (`content.document_requests.status`)

```mermaid
stateDiagram-v2
  [*] --> submitted : RequestDocument
  submitted --> nda_pending : AssignDocumentRequest [an item requires NDA and none is signed]
  submitted --> in_progress : AssignDocumentRequest [no NDA needed or NDA on file]
  nda_pending --> in_progress : Documenso completed webhook / RecordNdaSigned
  in_progress --> fulfilled : FulfilDocumentRequest / signed URLs issued and audited
  submitted --> declined : DeclineDocumentRequest
  nda_pending --> declined : DeclineDocumentRequest
  in_progress --> declined : DeclineDocumentRequest
  submitted --> withdrawn : requester withdraws
  nda_pending --> withdrawn : requester withdraws
  fulfilled --> [*]
  declined --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | submitted | `RequestDocument` | lab member with `diligence:request`, or prospect with Turnstile + verified email | `ref`, `due_at`; outbox `content.document_request.submitted` (22 acknowledges with ref and due date; staff task) |
| submitted | nda_pending | `AssignDocumentRequest` | an item has `access_mode = nda_request` and no NDA for the org/lead | Documenso envelope sent (mutual NDA from Common Paper, `02` row 33) |
| nda_pending | in_progress | `RecordNdaSigned` (from the Documenso webhook via 26) | envelope completed | `nda_status = signed` |
| in_progress | fulfilled | `FulfilDocumentRequest` | each item `current`; questionnaire answer uploaded if type questionnaire | Signed URLs (7-day) per item; `RecordAudit` per release (mirrored to the lab's L-19 when the requester is a tenant member); outbox `content.document_request.fulfilled` *(proposed)* |
| any open | declined | `DeclineDocumentRequest` | reason | Requester told why and what is available instead |

### 3.10 Press request (`content.press_requests.status`)

```mermaid
stateDiagram-v2
  [*] --> submitted : SubmitPressRequest
  submitted --> acknowledged : AcknowledgePressRequest
  acknowledged --> matching : open_door kind
  matching --> forwarded : ForwardOpenDoorRequest [at least one opted-in practitioner in field]
  matching --> closed : no opted-in practitioner, journalist told
  acknowledged --> closed : press desk answered
  forwarded --> closed : deadline passed or journalist closes
  submitted --> declined : DeclinePressRequest
  acknowledged --> declined : DeclinePressRequest
  closed --> [*]
  declined --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | submitted | `SubmitPressRequest` | Turnstile; required fields | `ref`, `ack_due_at`; outbox `content.press_request.submitted` (22 auto-acknowledges with ref and expected reply date) |
| submitted | acknowledged | `AcknowledgePressRequest` | `comms_editor` | Human reply recorded (A-01 shows overdue acknowledgements) |
| acknowledged | matching | (kind `open_door`) | — | — |
| matching | forwarded | `ForwardOpenDoorRequest` | ≥ 1 active `open_door_press` consent covering the field | 22 sends the request summary (outlet, topic, deadline, journalist's contact) to those practitioners; `forwarded_count`; no record of who replies (C21) |
| matching | closed | `ClosePressRequest` | none opted in | Journalist told plainly that no practitioner in that field has opted in yet |
| acknowledged / forwarded | closed | `ClosePressRequest` | — | — |
| submitted / acknowledged | declined | `DeclinePressRequest` | reason from a fixed list (out of scope, duplicate, spam); never "unfavourable outlet" | — |

## 4. Key workflows

### 4.1 MDX publish pipeline (draft → lint → preview → merge → sync)

```mermaid
sequenceDiagram
  autonumber
  participant ED as Editor, founder or Claude
  participant GH as GitHub PR
  participant CI as GitHub Actions
  participant PF as /api/jobs/content.preflight
  participant PV as Preview Worker
  participant PR as Production deploy
  participant SY as CNT SyncContentRelease
  participant OB as Outbox
  participant CA as ISR tag cache
  ED->>GH: branch with MDX change, frontmatter owner and review_by
  GH->>CI: run content lint and build
  CI->>PF: read-only job token, ask for active consents, gate keys, metric keys
  PF-->>CI: lists, no personal data
  alt lint errors
    CI-->>GH: fail with rule IDs and line numbers
  else pass
    CI->>PV: preview build with staging data
    ED->>GH: review preview, approver approves
    GH->>PR: merge to main, deploy release
    PR->>SY: post-deploy hook with content manifest
    rect rgb(235,240,250)
    Note over SY,OB: one transaction per document as writer_content
    SY->>SY: register or update documents, insert document_versions
    SY->>SY: upsert copy_gates and usages, redirects for slug changes
    SY->>OB: content.document.published or retired
    end
    SY->>CA: revalidate route, listing and sitemap tags
  end
```

Steps and rules:
1. **Draft** lives in a git branch. The `DraftDocument` command runs only from the sync (registering a `scheduled` document) or, after the Payload upgrade (`02` row 27 trigger: a non-developer editor joins), from the CMS; the `ContentSourcePort` keeps the rest of the pipeline the same.
2. **Lint** (`pnpm content:lint`, rule IDs stable):

| Rule | Severity | Check |
|---|---|---|
| `CNT-BANNED` | error | Playbook §5.2 list and counsel list (§10.2) for practitioner copy; same list as 22's `LINT-BANNED` (one source in the lexicon package, `src/lexicon/banned.ts` read as a package path per `33` §2.3, `35` R-145) |
| `CNT-PLACEHOLDER` | error | Unresolved `[...]`, `{{…}}`, "TBD", "[ten]", Lorem; S §0.3 build rule |
| `CNT-RAW-NUMBER` | error | A number that reads as a statistic (percent, currency amount, count with a unit noun, "x%", "N practitioners") outside `<LedgerFigure>`, `<BenchmarkTable>`, `<PaySheet>` or a date/version/clause/citation pattern |
| `CNT-METRIC` | error | `<LedgerFigure metric>` key unknown to 20 (via preflight) |
| `CNT-GATE` | error | A commitment phrase (list maintained with 25, e.g. "notice", "wind-down pay", "never clawed back", "decided within") outside `<Gate commitment="C#">`; a `<Gate>` without both variants |
| `CNT-CONSENT` | error | A named practitioner, portrait, quote or video without an active consent ID in frontmatter |
| `CNT-CLIENT-NAME` | error | A lab name or logo without an active `case_study_naming` / `client_logo` consent (C13, D-74) |
| `CNT-FRONTMATTER` | error | Type schema: owner, review_by, audience, type-specific fields (help category, field, authors) |
| `CNT-SLUG` | error | A published slug changed without a redirect entry |
| `CNT-LINKS` | error | Internal links resolve to a route or redirect; no links to retired pages |
| `CNT-A11Y` | error | Alt text on images; captions and transcript for video/audio; heading order; tables not images |
| `CNT-LEGAL` | error | Legal documents: plain summary 1–8 bullets, version label, effective date, contact block with role addresses, numbered sections with stable anchors |
| `CNT-CLAIMS` | error | Regulated-claim phrases ("certify compliance", "SOC 2 compliant" while A-27 says otherwise) (D-24, D-14) |
| `CNT-READING` | warning | Summary reading level above the target (≈ grade 8 for legal summaries) |

3. **Preflight** is a read-only job endpoint so CI never holds database credentials; it returns key lists only. The lint rules are exported as library functions (no database access), so `pnpm copy:lint` runs in CI without a database; only the key lists come from preflight (`35` R-147).
4. **Merge = publish.** The approver is recorded as `approved_by_staff_id`; the sync maps the Git identity to a staff member (§11 Q-CNT-4). A version with an unknown approver is rejected and the deploy check fails.
5. **Revalidation.** Pages are statically built with dynamic islands: `<LedgerFigure>` and `<Gate>` render server-side with cache tags (`ledger:<key>`, `gate:<key>`), so a claimability change or a quarter publication revalidates only the pages that use them (`copy_gate_usages`, `document_versions.ledger_metric_keys`).
6. **Failure.** Content follows the two-phase release sync (ADR-0032, `35` R-143): `platform.release_preflight` validates the content manifest against production before the traffic switch and can fail the deploy cleanly; `platform.release_sync` applies after the switch. Unlike other catalogues, a content sync failure does not roll the Worker back: the site still serves the new bundle, the registry is stale, the deploy pipeline marks the release `content_unsynced`, retries the sync, and blocks the next deploy until it succeeds; search falls back to the previous version text.

### 4.2 Copy gate switch when a commitment becomes claimable

```mermaid
sequenceDiagram
  autonumber
  participant OWN as Commitment owner A-27
  participant OTS as OTS SignOffCommitment
  participant OB as Outbox
  participant CNT as CNT gate handler
  participant CA as ISR tag cache
  participant COM as COM template render
  OWN->>OTS: sign off C4 as claimed, with enforcement tests passing
  OTS->>OB: ops.commitment.claimability_changed C4 claimed
  OB->>CNT: event
  rect rgb(235,240,250)
  Note over CNT: one transaction
  CNT->>CNT: update cached_claimability for every gate with commitment C4
  CNT->>OB: content.copy_gate.changed per gate, with variant live
  end
  CNT->>CA: revalidate gate tags from copy_gate_usages
  OB->>COM: content.copy_gate.changed
  COM->>COM: future renders pick the live variant, no template republish needed
  Note over CNT,CA: revoked works the same way back to prelive, with a correction note where copy was public
```

Rules:
- Live variant only when 25 reports `claimed`. `claimable` means "ready to announce" in A-27 and, like `unknown`, renders pre-live: announcing is a decision, not a side effect (AP11, D-73; `35` R-116).
- `GetCopyGate` reads the cached value; a nightly job (`content.reconcile_gates`) compares every gate with `ops.GetCommitmentStatus` and repairs drift.
- Revocation of a claimed commitment flips gates back and adds a dated correction line to affected pages that state the change (honest state, AP13).

### 4.3 Ledger figures and quarterly publication in content

```mermaid
flowchart TB
  A["Page render: LedgerFigure metric LG-PAY-MED"] --> B{"20 GetLedgerFigure answers"}
  B -->|"value"| C["Render value, unit, definition popover, as-of, n, link to M-21"]
  B -->|"pre-live: not yet published"| D["Render pre-live state: Publishing quarter, definition shown"]
  B -->|"error or timeout"| E["Render last published snapshot from build data with its as-of date"]
  E --> F{"snapshot exists"}
  F -->|"no"| D
  F -->|"yes"| C
  C --> G{"as-of older than 120 days"}
  G -->|"yes"| H["Add notice tag: Older than one quarter"]
  G -->|"no"| I["Done"]
  J["ledger.quarter.published event"] --> K["CNT handler: find document_versions with the metric keys"]
  K --> L["Revalidate tags ledger key, plus footer Ledger strip"]
  L --> M["Rebuild build-time snapshot file on next deploy"]
```

Content never stores Ledger values. The build-time snapshot (`public-assets/ledger-snapshot.json`, written by 20 at publication) is only the fallback that keeps marketing pages honest when 20 is unavailable (M §0.4).

### 4.4 Legal document change with notice

```mermaid
sequenceDiagram
  autonumber
  participant LG as Legal approver
  participant GH as Git PR and CI
  participant SY as CNT sync
  participant STD as STD RecordDecision
  participant OB as Outbox
  participant COM as COM
  participant U as Practitioner on next sign-in
  LG->>GH: new version MDX, frontmatter version v3.3, effective_on, is_material
  GH->>SY: merged, manifest lists a legal version
  rect rgb(235,240,250)
  Note over SY,OB: PublishLegalDocumentVersion in one transaction
  SY->>SY: check notice days for material change
  SY->>STD: RecordDecision TERMS-CHANGE publish for practitioner-facing documents
  SY->>SY: insert legal_document_versions scheduled, set pending_version_id
  SY->>OB: content.legal_document.published with effective_on and audience
  end
  OB->>COM: send change notice to the audience, in-app and email
  Note over SY: content.legal_effective job on effective_on moves the pointer
  U->>SY: GetLegalAcceptanceStatus on sign-in
  SY-->>U: acknowledgement prompt for terms that require it, with diff link
  U->>SY: RecordLegalAcceptance change_acknowledgement
```

Rules:
- Notice days: `C19.terms_change_notice_days` (default 30, S-13). A material change with less notice is rejected (`CONTENT.NOTICE_TOO_SHORT`); an urgent legal change needs a non-material classification with reason, or a later effective date.

  > **Duplicated parameter, stopgap (build note, 10 Oct 2026).** Two keys hold this value today:
  > `C19.terms_change_notice_days` in `ops.commitment_parameters` (25 owns it; seeded `proposed` by
  > `20261009000600_ops_seed_commitment_parameter_proposals.sql`) and `content.terms_change_notice_days` in
  > `platform.config_parameters` (23 seeded it in `20261010230000_content_seed_parameters_and_legal_hub.sql`).
  > **Which wins:** `content.terms_change_notice_days` wins today, because `PublishLegalDocumentVersion` reads it and
  > `getParameter('C19.terms_change_notice_days')` fails closed while 25's parameter is `proposed` — so without the
  > stopgap no legal version could be published at all. `C19.terms_change_notice_days` is the authoritative key and
  > wins the moment it is approved: it is commitment-gated (A-27, two people, `00` §12.3), the stopgap is not.
  > **When the stopgap goes:** at the A-27 approval of `C19.terms_change_notice_days` (25 §3.11). That approval is the
  > trigger for three changes in one step — 23 reads `C19.terms_change_notice_days` (falling back to the stopgap only
  > while the commitment parameter is unapproved), a reference migration retires
  > `content.terms_change_notice_days` (superseded, never deleted, `00` §8.3), and this note is removed. Until then the
  > two values are kept identical at 30 days; a change to one without the other is a drift bug.
- Diff view (S §0.3) is computed at build from the two MDX sources and shipped as a static artefact; the database stores only hashes.
- PDF and DOCX are generated by the `content.render_legal_pdf` job from the same source and stored as `platform.files` with the version.
- Practitioners on running placements keep their signed agreement version (14). The change notice says when the new version applies to them.

### 4.5 Help centre: one source, two templates (M-16 public, E-52 in-app)

```mermaid
flowchart LR
  subgraph src["MDX source"]
    H["help_article and faq_entry documents"]
  end
  subgraph cnt["23 Content"]
    S["SearchHelpArticles: websearch_to_tsquery over search_tsv, trigram fallback on title"]
    G["GetHelpArticle: body, owner, updated date, account panel kinds"]
    F["RecordArticleFeedback"]
  end
  subgraph pub["M-16 public FAQ, primary 23"]
    P1["Grouped accordions, FAQPage schema, Governed by links"]
    P2["Account panels stripped"]
  end
  subgraph app["E-52 in-app help, primary 24"]
    A1["24 GetHelpHome: popular for you chips from the practitioner state"]
    A2["Account panels resolved through owner queries, e.g. pay next date"]
    A3["Contact a person with SLA on every article"]
  end
  H --> S
  H --> G
  S --> P1
  G --> P1
  P1 --> P2
  S --> A1
  G --> A2
  A2 --> A3
  P1 --> F
  A3 --> F
```

Rules:
- One article, one source (D-53, Q-5.6). The in-app template resolves `<AccountPanel kind="next_pay_date" />` by calling a registered resolver that queries the owning module (17 `GetPayOverview`) under the practitioner's actor; the public template drops panels and shows a sign-in prompt instead.
- Search is Postgres FTS (`02` row 28) over published versions only; zero-result queries are recorded as the analytics event `marketing.faq_search.performed` (surface-first name per `35` R-019; `page_id`, result-count bucket, never the query text, `34` §7.4) for the weekly content review; aggregate-only until consent (`35` R-128).
- An article past `review_by_on` shows "Reviewed DD Mon YYYY; some steps may have changed" (M-22) and the owner gets a task (`content.review_due`).

### 4.6 Consent capture and story withdrawal

```mermaid
sequenceDiagram
  autonumber
  participant P as Practitioner
  participant CNT as CNT
  participant OB as Outbox
  participant CA as Cache and sitemap
  participant RET as Platform retention
  P->>CNT: RecordConsent story_portrait and story_quote, exact consent text shown
  CNT->>OB: content.consent.recorded
  Note over CNT: the story MDX references the consent IDs, CI checks they are active
  P->>CNT: RevokeConsent, no reason needed
  rect rgb(235,240,250)
  Note over CNT,OB: one transaction
  CNT->>CNT: consent revoked, withdrawal_due_at set
  CNT->>CNT: dependent versions withdrawn, documents retired gone, media withdrawn
  CNT->>OB: content.consent.revoked
  end
  CNT->>CA: revalidate story, index, sitemap, return 410 page
  OB->>RET: media files scheduled for deletion, receipts written
  Note over CNT: owner has until withdrawal_due_at to remove any copies outside the site, tracked by content.withdrawal_watch
```

The withdrawal window `content.consent_withdrawal_days` is a published parameter (M-14 open question "remove within N days, no questions"); the site itself stops serving the content immediately.

### 4.7 Benchmark publication and leaderboard

```mermaid
flowchart TB
  A["DraftBenchmarkVersion with scoring spec and method version"] --> B["RecordBenchmarkResults rows: model, expert panel, expert ceiling"]
  B --> C{"each row: n_items at least min, CI valid, expert n_raters at least 5"}
  C -->|"no"| B
  C -->|"yes"| D{"uses_client_data and dataset public"}
  D -->|"yes, consents missing"| E["Blocked: CONTENT.CLIENT_DATA_CONSENT_REQUIRED"]
  D -->|"no, or consents present"| F{"method research article published"}
  F -->|"no"| G["Blocked: publish the method first"]
  F -->|"yes"| H["PublishBenchmark by a second data owner or external reader"]
  H --> I["Leaderboard query: rank by metric, group rows whose CIs overlap into one rank band"]
  I --> J["BenchmarkTable embed in M-42 and benchmark page, with method, n, CI, measured or reported label"]
```

Rules:
- Rank bands, not single ranks: rows whose confidence intervals overlap the best row share band 1, and so on, so the table never implies a difference the data cannot support (P3).
- Human rows are panels or ceilings with n raters ≥ 5; never an individual practitioner. `expert_ceiling` rows cite the `quality.agreement_snapshots` ID they were computed from.
- Results are inserted only while the version is `draft`; after publication a correction is a new version or a retraction, never an edit (AP2 spirit).
- Benchmark numbers are covered by X11 as amended (`35` R-030): a published benchmark result row with method version, n and CI is a valid `definition_ref`, as is an export-schema datasheet field definition. The Ledger remains the only source for operational figures about practitioners, pay and quality.

### 4.8 Diligence document request with NDA (L-26, M-32)

```mermaid
sequenceDiagram
  autonumber
  participant L as Lab procurement or prospect
  participant CNT as CNT
  participant OB as Outbox
  participant COM as COM
  participant ST as Staff, security or delivery lead
  participant DS as Documenso
  participant PLT as Platform files and audit
  L->>CNT: RequestDocument items, or upload questionnaire
  CNT->>OB: content.document_request.submitted with ref and due date
  OB->>COM: acknowledgement to requester, task to staff
  ST->>CNT: AssignDocumentRequest
  alt item needs NDA and none on file
    CNT->>DS: send mutual NDA envelope via job
    DS-->>CNT: completed webhook through platform inbox
    CNT->>CNT: RecordNdaSigned
  end
  ST->>CNT: FulfilDocumentRequest, attach answered questionnaire if any
  CNT->>PLT: IssueSignedUrl per item, RecordAudit per release, tenant mirrored to L-19
  CNT->>OB: content.document_request.fulfilled
  OB->>COM: email with link to L-26 or a one-time download page
```

**Ownership change.** Publishing a new `ownership` diligence document (or a new `ownership_disclosure` document version) emits `content.diligence_document.published` with `category = ownership`; 22 notifies every lab admin and every `ownership` subscriber (L-26 "notification to all org admins"; M-24, M-31).

### 4.9 Cookie consent (S-17)

One consent store (`35` R-127): choices are recorded in 26's `platform.analytics_consents` through `platform.RecordAnalyticsConsent`; `content.cookie_consents` is dropped. Marketing uses cookieless Cloudflare Web Analytics (no banner); product analytics in the app only after opt-in; the workspace sends lifecycle events only.

1. The banner renders only on hosts and pages that set non-essential cookies; with cookieless analytics (D-22) the marketing host shows none.
2. A GPC or DNT signal is applied before any choice ("We've applied your browser's privacy signal") and recorded with `gpc_signal = true`.
3. "Accept all" and "Reject non-essential" call `platform.RecordAnalyticsConsent` (a Server Action that works without JS as a form post; replaces `content.RecordCookieConsent`); the response sets the `pc_consent` cookie with the keyed consent ID and choices; PostHog loads only when `analytics = true`.
4. Consent expires after `content.cookie_consent_months` (12) via `platform.analytics_consents.expires_at`; the banner returns. Retention `analytics_consent`: 3 years after the last row.

## 5. Commands, queries, events

### 5.1 Commands

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `content.SyncContentRelease` | system (post-deploy hook) | `release`, `gitCommitSha`, `manifest[]` | Job token; manifest signature from CI | Calls the commands below per entry; marks release synced | `CONTENT.MANIFEST_INVALID` (validation), `CONTENT.APPROVER_UNKNOWN` (precondition) | `(release)` | all content pages |
| `content.DraftDocument` | system (sync); `content_designer` once a CMS exists | `type`, `route`, `slug`, `ownerStaffId`, `publishAt?` | Route free; slug format | `documents` scheduled | `CONTENT.ROUTE_TAKEN` (conflict) | `source_path` | — |
| `content.PublishDocument` | system (sync, scheduled job) | `documentId`, `version` facts from manifest | Lint pass recorded; metric keys resolve; gate keys exist; consents active; approver mapped | §3.1; outbox `content.document.published` | `CONTENT.METRIC_UNKNOWN`, `CONTENT.CONSENT_INACTIVE`, `CONTENT.GATE_UNKNOWN` (precondition) | `(document_id, source_sha256)` | all |
| `content.RetireDocument` | system (sync: file removed), `content_designer`, `comms_editor` | `documentId`, `mode`, `successorId?`, `reason` | §3.1 guards; C22 guard | Redirect; outbox `content.document.retired` | `CONTENT.SUCCESSOR_REQUIRED`, `CONTENT.OUTCOMES_STUDY_NOT_RETIRABLE` (precondition) | state check | all |
| `content.CreateRedirect` | system (sync), `content_designer` | `fromPath`, `toPath?`, `statusCode`, `reason` | No chain, no loop | `redirects` | `CONTENT.REDIRECT_LOOP` (validation) | `from_path` | M §0.4 |
| `content.PublishLegalDocumentVersion` | `legal_approver` (via sync on merge; approver must hold the role) | `legalDocumentKey`, `versionLabel`, `effectiveOn`, `isMaterial`, `nonMaterialReason?`, `plainSummary`, `changeSummary` | §3.3; for practitioner-facing documents with `isMaterial`: DR | §3.3; outbox `content.legal_document.published`; **DR** (`TERMS-CHANGE/publish`, commitments C19, C3) for practitioner-facing material changes | `CONTENT.NOTICE_TOO_SHORT`, `CONTENT.LEGAL_APPROVER_REQUIRED` | `(document, version_label)` | S-13–S-21, M-11, M-12 |
| `content.WithdrawLegalDocumentVersion` | `legal_approver` | `versionId`, `reason` | `scheduled` | `withdrawn`; event `content.legal_document.withdrawn` *(proposed)*; DR `TERMS-CHANGE/withdraw` reversal if one was recorded | `CONTENT.ALREADY_IN_FORCE` | state check | S-13–S-21 |
| `content.RecordLegalAcceptance` | practitioner, lab member (self) | `legalDocumentVersionId`, `context`, `pageId`, `textSha256` | Version `in_force` or `scheduled` | `legal_acceptances` | — | unique (user, version, context) | S-01, M-43, E-25, L-01 |
| `content.RecordConsent` | practitioner (self), `lab_admin` (lab org), `comms_editor` (external person with signed evidence) | `consentType`, `subject`, `scope`, `consentTextSha256`, `evidenceFileId?`, `expiresOn?`, `isPaidContribution` | Subject authenticated or evidence attached | `consents` active | `CONTENT.CONSENT_EVIDENCE_REQUIRED` | idempotency key | M-14, M-15, M-23, M-39, M-40, M-41 |
| `content.RevokeConsent` | subject (any time); `comms_editor` on the subject's written request | `consentId`, `reason?` | `active` | §3.4; outbox `content.consent.revoked` | — | state check | E-47 (consent list), M-15 |
| `content.RecordArticleFeedback` | anyone (Turnstile on public) | `documentVersionId`, `isHelpful`, `comment?`, `surface` | One per session per version | `article_feedback` | `rate_limited` | session hash | E-52, M-16, M-22 |
| ~~`content.RecordCookieConsent`~~ | — | — | — | Dropped: S-17 calls 26's `platform.RecordAnalyticsConsent` (`35` R-127) | — | — | S-17 |
| `content.Subscribe` / `ConfirmSubscription` / `Unsubscribe` | anyone | `topic`, `email` or session | Turnstile | §3.8 | `rate_limited` | `(topic, email_sha256)` | M-41, S-18, L-26 |
| `content.DefineBenchmark`, `DraftBenchmarkVersion`, `RecordBenchmarkResults` | `data_owner` | spec, rows | §3.5–§3.6 | rows | `CONTENT.N_TOO_SMALL`, `CONTENT.CI_INVALID` (validation) | idempotency key | M-41, M-42 |
| `content.PublishBenchmark` | `data_owner` ≠ the version author | `benchmarkVersionId` | §3.6 | outbox `content.benchmark.published` | `CONTENT.CLIENT_DATA_CONSENT_REQUIRED`, `CONTENT.METHOD_UNPUBLISHED` | state check | M-41, M-42 |
| `content.RetractBenchmarkVersion` | two `data_owner` actors | `benchmarkVersionId`, `note` | published or superseded | `retracted`; correction note | — | state check | M-42 |
| `content.UploadDiligenceDocument` | `security_admin` (security categories), `legal_approver` (legal, classification, litigation, ownership), `delivery_lead` (policy prefill) | file, category, access mode, status line, `expectedOn?` | §3.7; file scanned | §3.7 | `CONTENT.STATUS_LINE_MISMATCH` (precondition: security status line differs from A-27 / M-32) | idempotency key | L-26, M-32 |
| `content.WithdrawDiligenceDocument` | same | `id`, `reason` | — | `withdrawn` | — | state check | L-26 |
| `content.RequestDocument` | lab member with `diligence:request`; prospect (Turnstile, verified email) | items, `requestType`, questionnaire file | §3.9 | outbox `content.document_request.submitted` | `rate_limited` | idempotency key | L-26, M-32 |
| `content.AssignDocumentRequest`, `RecordNdaSigned`, `FulfilDocumentRequest`, `DeclineDocumentRequest` | `security_admin`, `delivery_lead`, `legal_approver`; system for `RecordNdaSigned` | `requestId`, … | §3.9 | §3.9; `RecordAudit` per release | `CONTENT.NDA_REQUIRED` | state check | L-26 (staff route `ops./content/document-requests`, `35` R-158) |
| `content.SubmitPressRequest` | anyone (Turnstile) | name, outlet, email, topic, field, deadline, kind | — | outbox `content.press_request.submitted` | `rate_limited` | idempotency key | M-23 |
| `content.AcknowledgePressRequest`, `ForwardOpenDoorRequest`, `ClosePressRequest`, `DeclinePressRequest` | `comms_editor` | `requestId` | §3.10 | §3.10; forward → event `content.open_door.forwarded` *(proposed)* for 22 | — | state check | M-23 (staff route) |
| `content.AcceptContribution` (v1) | `comms_editor` | `documentId`, `practitionerId`, `consentId`, `contributionKind` (`story_interview`, `guide`, `press_interview`) | Active consent with `is_paid_contribution = true` | outbox `content.contribution.accepted`; 17 accrues a fixed `contribution` unit (`35` R-111) | `CONTENT.CONSENT_INACTIVE` | `(document_id, practitioner_id)` | M-14, M-22, M-23 |
| `content.PostToFloor` | practitioner | v2 | v2 | v2 | — | — | M-17 (v2) |

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `content.GetPageByRoute` | marketing site, all hosts | Document, current version metadata, embedded metric keys, gate keys, authors, updated date | Public when `published` | All M-pages, S-13–S-23 |
| `content.ListDocuments` | marketing listings, staff | Filtered by type, field, help category, audience; cursor pagination | Public when published | M-14, M-22, M-23, M-39, M-41, E-52 categories |
| `content.GetLegalDocument` | anyone | Version in force or `?v=`, plain summary, change strip (last 3), pending version banner, PDF/DOCX links, signed-in "You accepted v3.2" | Public; acceptance line for owner only | S-13–S-21, M-11, M-12 |
| `content.GetLegalDocumentDiff` | anyone | Precomputed diff artefact between two versions | Public | S-13–S-21 diff view |
| `content.GetLegalAcceptanceStatus` | signed-in user | Documents needing acknowledgement | Owner | S-01 post-sign-in, E-15, L-01 |
| `content.GetCopyGate` | every surface, 22 | Variant (`live` or `prelive`), message key, commitment, as-of | Public | All gated copy |
| `content.SearchHelpArticles` | 24 (E-52), M-16 | Ranked help articles and FAQ entries with highlighted snippets | Public published versions | E-52, M-16 |
| `content.GetHelpArticle` | 24, M-16 | Body, owner, updated date, account panel kinds, governed-by links | Public | E-52, M-16 |
| `content.ListBenchmarks`, `content.GetLeaderboard` | marketing | Benchmark, version, rank bands, rows with CI and n, method link, retraction state | Public when published | M-41, M-42 |
| `content.ListDiligenceDocuments` | lab members, prospects (public subset) | L-26 checklist rows with status lines and access modes | `public` to anyone; `signed_in_lab` to any active lab member; files only via request or signed URL | L-26, M-32 |
| `content.ListDocumentRequests` | lab members (own org), staff | Requests with status, due date | Tenant / staff `content:read` | L-26 |
| `content.ListPressRequests` | staff | Queue with ack due dates | Staff | M-23 staff route, A-01 tile |
| `content.GetConsents` | subject | Their consents and what each covers, with "Withdraw" | Owner | E-47 (consents section), L-21 (lab consents) |
| `content.GetSitemap` | marketing (`/sitemap.xml`) | Published indexable documents + 13's `ListEngagementListings` (indexable per D-70) + 20's public routes | Public | SEO |
| `content.GetContentHealth` | staff | Overdue reviews, zero-result searches, unhelpful-rate by article, unsynced releases | Staff `content:read` | A-01 tile, `ops./content/health` (unnumbered route, `35` R-158) |
| `content.ListTopicSubscribers` *(new, integration round 2)* | 22 (`topic:<topic>` recipient rule for `content.ownership_update`, `content.subprocessors_update`, `content.research_update`) | Confirmed, not unsubscribed `update_subscriptions` for one topic: user ID when signed in, otherwise a send handle that 22 resolves to the address inside the send (the address is never returned to a caller other than 22's send step) | `app_system` only | M-31, S-18, M-41, L-26 |
| `content.ExportPractitionerData` | 10 (exporter registry) | Read-only `34` §9.4 parts for one practitioner: consents (with scope and status), legal acceptances, update subscriptions, article feedback linked to the user, authored or contributed documents (`35` R-125) | `app_system`; actor-scoped to the requesting practitioner | E-49 (via 10) |

### 5.3 Events published

**Consumers column (`35` R-032, R-035).** Informational, regenerated from the consumers' §5.4 tables (a consumer's handler list is normative). 26 search indexing and 25 A-01 tiles are struck (synchronous `platform.IndexDocument`; A-01 reads `GetContentHealth`). Notices that 22 was listed for without a catalogue type (ownership disclosure to lab admins, research subscribers, diligence fulfilment, Open Door forwarding) now have types in 22's catalogue (`22` §2.2, integration round 2). The consent-revocation links to 19 (named credit, C11) and 25 (Open Door opt-out, C21) need no handler: revocation is read-time only. 19 shows no 23-consent-backed fact (named client credit on Record entries comes from 13's disclosure, 19's description and the practitioner's per-entry opt-in, C13), and research or case-study credit is rendered by 23, which withdraws dependent document versions in `RevokeConsent` itself; `ForwardOpenDoorRequest` requires an active `open_door_press` consent at forward time, so an opted-out practitioner is never forwarded and 25 has nothing to react to (§11 Q-CNT-13).

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `content.document.published` | 1 | New document or version | `document_id`, `version_id`, `type`, `route`, `field_id?`, `help_category?` | 24 (help home cache); 22 (`content.research_update` for `research_article`, v1; integration round 2); analytics. 26 struck: indexing is the synchronous kernel `platform.IndexDocument` (`35` R-035) |
| `content.document.retired` | 1 | Retired | `document_id`, `route`, `mode`, `successor_route?` | 24; analytics. 26 struck (`35` R-035) |
| `content.legal_document.published` | 1 | Version scheduled or in force | `legal_document_key`, `version_id`, `version_label`, `effective_on`, `is_material`, `audience`, `decision_record_id?` | 22 (change notices, `content.legal_change_notice`; `content.subprocessors_update` to subprocessor subscribers, integration round 2). 14, 13 struck (no handler: they read the version in force when composing); 10 struck (`35` R-049: acknowledgement prompts are v1) |
| `content.legal_document.effective` | 1 *(proposed)* | Pointer moves on `effective_on` | `legal_document_key`, `version_id` | — (14, 13, 10 struck; readers query `GetLegalDocument`) |
| `content.copy_gate.changed` | 1 | Cached claimability changes a gate's variant | `gate_key`, `commitment_id`, `variant` | 25 (claim detection for A-27); own cache revalidation. 22 struck: templates read `GetCopyGate` at render |
| `content.consent.revoked` | 1 | Consent revoked or expired | `consent_id`, `consent_type`, `subject_kind`, `subject_practitioner_id?`, `lab_org_id?` | — (19 and 25 need no handler: revocation is read-time only, see note and §11 Q-CNT-13); analytics |
| `content.press_request.submitted` | 1 | Press or Open Door request | `press_request_id`, `request_kind`, `field_id?`, `deadline_on?` | 22 (acknowledgement, staff task) |
| `content.subscription.pending` **new** | 1 | `Subscribe` records a subscription awaiting its double opt-in; the address is never in the payload (00 §9.1), 22 reads it from the facts query at send time | `subscription_id`, `topic` | 22 (`content.subscription_confirm`: the one confirmation email, facts from `content.GetSubscriptionContact`) |
| `content.document_request.submitted` | 1 | Diligence request | `document_request_id`, `lab_org_id?`, `request_type`, `due_at` | 22 (acknowledgement, staff task). 24 struck (`35` R-061): requests live in 23's staff content console and L-26; L-25 links there |
| `content.benchmark.published` | 1 *(proposed)* | Benchmark version published | `benchmark_id`, `version_id` | 22 (`content.research_update`, v1); analytics |
| `content.diligence_document.published` | 1 *(proposed)* | New current diligence document | `document_id`, `category`, `series_key` | 26 (`RefreshTenantSecurityProfile`, `35` R-022); 22 (`content.ownership_update` to ownership subscribers; `lab.ownership_change` to every lab admin, v1) |
| `content.document_request.fulfilled` | 1 *(proposed)* | Fulfilled | `document_request_id`, `lab_org_id?` | 22 (`content.document_request_fulfilled`, v1) |
| `content.open_door.forwarded` | 1 *(proposed)* | Request forwarded | `press_request_id`, `practitioner_ids[]` (recipients only) | 22 (`content.open_door_request` to the forwarded practitioners, v1) |
| `content.consent.recorded` | 1 *(proposed)* | Consent granted | `consent_id`, `consent_type`, `subject_kind` | audit/analytics only |
| `content.contribution.accepted` **new** (v1) | 1 | `AcceptContribution` | `document_id`, `contribution_kind`, `consent_id` (practitioner is the envelope's `subject_practitioner_id`) | 17 (fixed paid unit, `pay_subject = contribution`, `35` R-111) |

### 5.4 Events consumed

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `ops.commitment.claimability_changed` | 25 | `content.on_claimability_changed` | Update `cached_claimability` on gates of that commitment; emit `content.copy_gate.changed`; revalidate tags; only `claimed` switches a gate to live (`35` R-116) | Retry; nightly reconcile repairs drift; unknown → pre-live |
| `ledger.quarter.published` | 20 | `content.on_quarter_published` | Revalidate pages embedding the published metric keys and the footer Ledger strip; refresh build snapshot on next deploy | Retry |
| `ledger.metric.restated` | 20 | `content.on_metric_restated` | Revalidate pages using the metric; pages show 20's restatement marker | Retry |
| `labs.engagement.opened` / `labs.engagement.closed` | 13 | `content.on_engagement_listing_changed` | Revalidate field pages (M-03), hubs with brief chips (M-02, M-22, M-15), sitemap | Retry |
| `quality.agreement.computed` | 16 | `content.on_agreement_computed` | Mark benchmark `expert_ceiling` drafts that cite a superseded snapshot as stale (warning to the data owner) | Retry |
| `iam.account_deletion.completed` | 10 | `content.on_account_deleted` (registered in 10's eraser registry, `35` R-123) | Calls `platform.IsUnderLegalHold(practitioner)` first (held rows are deferred with a `held` receipt, `35` R-122); revokes the person's consents (withdrawal path), deletes subscriptions and feedback user links; keeps `legal_acceptances` for the `contract_records` period (pseudonymous user ID only); then `platform.RecordDeletionReceipt(kind = 'account_deletion', closure_id, module = 'content', status in ('erased','scheduled','held'), scheduled_for)` | Retry; a missing receipt keeps the closure in `erasing` until 10's `iam.confirm_account_erasures` alerts `data_owner` after `iam.erasure_confirmation_alert_hours` (`35` R-123; replaces "blocks 26 deletion receipt") |
| `staffing.placement.started` | 14 | — | Not consumed: the practitioner agreement version is pinned by 14 itself | — |

## 6. Permissions and RLS policies

Permissions introduced: staff `content_records:read` (written `content:read` in earlier drafts and in §2 and §4 of this document; renamed because `content:read` is the tenant item-content code of 10, 15 and 16), `content:write` (registry fixes, redirects, press), `legal:publish`, `benchmarks:publish`, `diligence:manage`; lab `diligence:read`, `diligence:request`, `consents:manage` (lab admin, for client naming). Built codes (00 §5.5 verbs): `legal:approve`, `benchmarks:approve`, `diligence:configure`, `diligence:write`, `consents:write`. `content_records:read` is mapped to `content_designer`, `comms_editor` and `legal_approver` (§6.1 `GetConsents`, press requests, `GetContentHealth`); `data_owner`'s `GetContentHealth` reads aggregates through the query, not the code.

### 6.1 Role × action matrix

| Action | anonymous | practitioner | lab_admin | other lab roles | content_designer | comms_editor | legal_approver | data_owner | security_admin | delivery_lead | system |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `GetPageByRoute`, `ListDocuments`, `GetLegalDocument(Diff)`, `GetCopyGate`, `SearchHelpArticles`, `GetHelpArticle`, `GetLeaderboard`, `GetSitemap` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Merge MDX (approver of record for `PublishDocument`) | — | — | — | — | ✓ | ✓ | ✓ (legal docs) | ✓ (research) | — | — | ✓ (sync) |
| `PublishLegalDocumentVersion`, `WithdrawLegalDocumentVersion` | — | — | — | — | — | — | ✓ | — | — | — | ✓ (sync, with approver of record) |
| `RetireDocument`, `CreateRedirect` | — | — | — | — | ✓ | ✓ | ✓ (legal) | — | — | — | ✓ |
| `RecordLegalAcceptance` | — | own | own | own | — | — | — | — | — | — | — |
| `RecordConsent`, `RevokeConsent` | — | own | own (lab org consents) | — | — | ✓ (external persons, on request) | — | — | — | — | ✓ (expiry) |
| `GetConsents` | — | own | own (lab org) | — | ✓ | ✓ | ✓ | — | — | — | ✓ |
| `RecordArticleFeedback`, `Subscribe` (cookie choices: 26 `RecordAnalyticsConsent`, `35` R-127) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| `DefineBenchmark`, `DraftBenchmarkVersion`, `RecordBenchmarkResults` | — | — | — | — | — | — | — | ✓ | — | — | — |
| `PublishBenchmark`, `RetractBenchmarkVersion` | — | — | — | — | — | — | — | 2p | — | — | — |
| `UploadDiligenceDocument`, `WithdrawDiligenceDocument` | — | — | — | — | — | — | ✓ (legal categories) | — | ✓ (security categories) | ✓ (policy prefill) | — |
| `ListDiligenceDocuments` | public subset | — | ✓ | ✓ (`diligence:read`) | ✓ | ✓ | ✓ | — | ✓ | ✓ | ✓ |
| `RequestDocument` | ✓ (prospect) | — | ✓ | ✓ (`diligence:request`: `lab_security_reviewer`, `lab_finance`, `lab_project_manager`) | — | — | — | — | — | — | — |
| `Assign/Fulfil/DeclineDocumentRequest` | — | — | — | — | — | — | ✓ | — | ✓ | scoped (own labs) | ✓ (`RecordNdaSigned`) |
| `SubmitPressRequest` | ✓ | ✓ | ✓ | ✓ | — | — | — | — | — | — | — |
| `Acknowledge/Forward/Close/DeclinePressRequest`, `ListPressRequests` | — | — | — | — | ✓ | ✓ | — | — | — | — | — |
| `GetContentHealth` | — | — | — | — | ✓ | ✓ | ✓ | ✓ | — | — | ✓ |

### 6.2 RLS policies

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| `content.documents` | `documents__select__public` | select | anon, authenticated | `status = 'published'` |
| `content.documents` | `documents__select__staff` | select | authenticated | `(select app.staff_can('content_records:read'))` |
| `content.document_versions` | `document_versions__select__public` | select | anon, authenticated | `status = 'published' and exists (select 1 from content.documents d where d.id = document_id and d.status = 'published')` |
| `content.documents`, `content.document_versions`, `content.redirects`, `content.copy_gates`, `content.copy_gate_usages` | `<table>__write__writer` | insert, update | writer_content | `true`; `document_versions` trigger allows only `status` changes |
| `content.redirects`, `content.copy_gates` | `<table>__select__public` | select | anon, authenticated | `is_active` / `status = 'active'` |
| `content.legal_documents`, `content.legal_document_versions` | `<table>__select__public` | select | anon, authenticated | `true` for documents; versions `status <> 'withdrawn' or (select app.staff_can('content_records:read'))` |
| `content.legal_acceptances` | `legal_acceptances__select__owner` | select | authenticated | `user_id = (select app.uid())` |
| `content.legal_acceptances` | `legal_acceptances__select__staff` | select | authenticated | `(select app.staff_can('content_records:read'))` |
| `content.legal_acceptances` | `legal_acceptances__insert__writer` | insert | writer_content | `true`; append-only trigger |
| `content.consents` | `consents__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` or (`lab_org_id is not null` and `(select app.has_lab_permission(lab_org_id, 'consents:manage'))`) |
| `content.consents` | `consents__select__staff` | select | authenticated | `(select app.staff_can('content_records:read', lab_org_id))` (client-scoped: lab naming consents carry `lab_org_id`); external person columns masked by view unless `content:reveal_pii` |
| `content.media_assets` | `media_assets__select__public` | select | anon, authenticated | `status = 'active' and exists (published version referencing id)` |
| `content.article_feedback` (`content.cookie_consents` dropped, `35` R-127) | `<table>__select__staff` | select | authenticated | `(select app.staff_can('content_records:read'))` |
| same | `<table>__insert__writer` | insert | writer_content | `true`; append-only triggers |
| `content.update_subscriptions` | `update_subscriptions__select__owner` | select | authenticated | `user_id = (select app.uid())` |
| `content.benchmarks`, `content.benchmark_versions`, `content.benchmark_results` | `<table>__select__public` | select | anon, authenticated | published benchmark and version (`status in ('published','superseded','retracted')`) |
| same | `<table>__select__staff`, `__write__writer` | select / insert, update | authenticated / writer_content | `app.staff_can('benchmarks:publish')` / `true`; results append-only and draft-only by trigger |
| `content.diligence_documents` | `diligence_documents__select__public` | select | anon, authenticated | `access_mode = 'public' and status in ('current','pending')` |
| `content.diligence_documents` | `diligence_documents__select__lab` | select | authenticated | `access_mode <> 'public' and status in ('current','pending') and (select app.actor_kind()) = 'lab_member'` (row metadata only; files need a request or a signed URL) |
| `content.document_requests`, `content.document_request_items` | `<table>__select__tenant` | select | authenticated | `lab_org_id is not null and (select app.has_lab_permission(lab_org_id, 'diligence:read'))` |
| same | `<table>__select__staff` | select | authenticated | `(select app.staff_can('diligence:manage', lab_org_id))` |
| `content.press_requests` | `press_requests__select__staff` | select | authenticated | `(select app.staff_can('content_records:read'))` |
| all `content.*` | `<table>__select__system` | select | app_system | `true` |

Storage: bucket `public-assets` (public read, R2) for published media and datasets; bucket `diligence` (private) for NDA documents, read only through `IssueSignedUrl` after `FulfilDocumentRequest`; path `s/content/diligence/<series_key>/<id>/<file>`.

## 7. Background jobs and schedules

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `content.sync_release` | Post-deploy hook `/api/jobs/content.sync_release` | `release` | `SyncContentRelease` | Retry ×5; release marked `content_unsynced`; next deploy blocked; Sentry alert |
| `content.preflight` | CI call per PR | none (read-only) | Returns active consent IDs, gate keys, metric keys | CI fails closed if unreachable |
| `content.publish_scheduled` | `*/10 * * * *` | `(document_id, publish_at)` | `scheduled` → `published` | Retry next run |
| `content.legal_effective` | `5 0 * * *` in the entity zone (expressed in UTC by `CRON_TZ`) | `(version_id)` | Move legal pointers on `effective_on` | Alert to Legal on failure; pages keep showing the pending banner until it runs |
| `content.render_legal_pdf` | `content.legal_document.published` | `(version_id, format)` | Tagged PDF and DOCX from the same source | Retry; page shows "PDF being prepared" |
| `content.reconcile_gates` | `30 2 * * *` | `(gate_id, date)` | Compare cached claimability with 25; repair and revalidate | Alert on any drift found |
| `content.review_due` | `0 7 * * 1` | `(document_id, week)` | Owner tasks for overdue `review_by_on`; A-01 tile count | — |
| `content.expire_consents` | `15 3 * * *` | `(consent_id)` | Expiry warnings at −14 days; expire | — |
| `content.withdrawal_watch` | `0 * * * *` | `(consent_id)` | Revoked consents past `withdrawal_due_at` without `withdrawal_completed_at` → alert | P2 alert |
| `content.document_request_sla` | `0 * * * *` | `(request_id, due_at)` | Requests past `due_at` → A-01 tile and staff reminder | — |
| `content.press_ack_watch` | `0 * * * *` | `(press_request_id)` | Unacknowledged past `ack_due_at` → A-01 tile | — |
| `content.reindex_search` | `content.document.published` | `version_id` | Nothing to do (generated `search_tsv`); refreshes the trigram index stats weekly via `pg_cron` | — |
| Retention (26 executor) | Daily | policy + row | Article feedback 13 months; withdrawn media files (cookie consents moved to 26's `analytics_consent` category, `35` R-127); prospect contact data; subscriptions 30 days after unsubscribe | Receipts |

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| Git repository + GitHub Actions | in | `ContentSourcePort` (MDX adapter; Payload adapter later) | MDX sources, manifest with hashes, lint report | CI down → no publish (fail closed); production keeps serving | GitHub Free, 2,000 Linux minutes/month (`02` row 20); MDX build minutes counted |
| Payload CMS (future) | in | `ContentSourcePort` | Same manifest | — | `02` row 27: when a non-developer editor joins, $0 inside the same app |
| Cloudflare Workers + OpenNext (static build, ISR tag cache) | out | `CacheRevalidator.revalidateTags(tags)` | Cache tags | Revalidation failure → pages expire on their max-age (short for gated and figure pages) | Workers Paid included; bundle size within the Workers limit (`02` §2 trap 3): large media never bundled |
| Cloudflare R2 (`public-assets`) | out | `PublicAssetStore` | Portraits, videos, datasets, Ledger snapshot | Missing asset → text fallback (M-15 transcript) | 10 GB free; then $0.015/GB-month (`02` row 8) |
| Supabase Storage (`diligence`) | out | `platform.RegisterUpload`, `IssueSignedUrl` | NDA documents | — | Free 1 GB (`02` row 7) |
| Postgres FTS + `pg_trgm` | — | `HelpSearch` | Help and FAQ text | — | `02` row 28: > 200k documents or typo-tolerant faceting → Meilisearch |
| Documenso | both | `NdaEnvelopePort` | Mutual NDA envelopes, completion webhook | Webhook missing → staff marks NDA received with the PDF as evidence | Free 5 documents/month (`02` row 25); > 5/month → Teams $40/month |
| Cloudflare Turnstile | in | `BotCheck` | Token on public forms | Fail → form shows retry, never silently drops | Free (`02` row 14) |
| PostHog / Cloudflare Web Analytics | out | `Analytics.track` (via 26) | Consent-gated events (zero-result searches, FAQ opens) | — | `02` row 16 |
| 20 Open Ledger | in | `GetLedgerFigure` | Figures with definition, as-of, n | Fallback to build snapshot (§4.3) | — |
| 25 Ops | in | `GetCommitmentStatus`, claimability events | Claimability | Unknown → pre-live | — |
| 13, 17, 11, 12 | in | `ListEngagementListings`, `GetPublicPaySheet`, `CountVerifiedPool`, `GetTaxonomy`, `CheckEligibility` | Listing chips, pay sheet, network counts, eligibility | Section-level error boundary with "unavailable since hh:mm" | — |
| 22 Communications | out (events) | — | Acknowledgements, change notices, subscriber mail | 22's budget may defer p4 newsletter mail | Resend quota shared (`02` row 9) |

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| M-01 | Home (audience fork) | MVP | Primary | `GetPageByRoute`, `GetCopyGate`; 20 `GetLedgerFigure`; 13 `ListEngagementListings` (chips) | 26 `platform.RecordAnalyticsConsent` (only where a choice is needed, `35` R-127) |
| M-02 | For practitioners | MVP | Primary | `GetPageByRoute`, `GetCopyGate`, 20 figures, 13 listings | — |
| M-03 | Field landing (template) | MVP (3 fields) | Primary | `GetPageByRoute` (field_page), 11 `GetTaxonomy`, 13 `ListEngagementListings`, 14 `GetPanelOutlook` (public wait), 20 figures | — |
| M-06 | How it works | MVP | Primary | `GetPageByRoute`, `GetCopyGate` | — |
| M-07 | Good Standing | MVP | Primary | `GetPageByRoute`, `GetCopyGate` (C2/C4/C5), 20 figures (LG-NOTICE, LG-APPEALS) | — |
| M-08 | Levels and Referees | v1 | Primary | `GetPageByRoute`, 19 `record.GetLevelLadder` (public ladder; not `GetLevel`, `35` R-028), 17 level steps | — |
| M-09 | The Practice Record | v1 | Primary; verify-code copy reads "Codes are not case-sensitive; check with the practitioner" (`00` §3.3 stands, `35` R-015) | `GetPageByRoute`, `GetCopyGate` (C11) | — |
| M-10 | Pay sheet and method | MVP | Primary (page), data from 17 | `GetPageByRoute`, 17 `GetPublicPaySheet`, 20 figures | — |
| M-11 | Monitoring policy | MVP | Primary | `GetLegalDocument` (`work_log_policy`) | — |
| M-12 | Practitioner agreement (plain contract) | MVP | Primary | `GetLegalDocument` (`practitioner_agreement`, marketing-framed template) | — |
| M-14 | Practitioner stories | v1 | Primary | `ListDocuments(type=story)` | — |
| M-15 | Story detail | v1 | Primary | `GetPageByRoute`, 13 listings (chips), 20 field figure | `RevokeConsent` (from the practitioner's own consent link) |
| M-16 | FAQ (practitioners) | MVP | Primary | `ListDocuments(type=faq_entry)`, `SearchHelpArticles`, 24 `GetContactOptions` (signed-out human SLA) | `RecordArticleFeedback` |
| M-17 | Open Floor | v2 | Primary | v2 | `PostToFloor` |
| M-22 | Guides | v1 | Primary | `ListDocuments(type=guide)`, `GetPageByRoute`, 13 listings | `RecordArticleFeedback` |
| M-23 | Press / newsroom | v1 | Primary | `ListDocuments(type=press_release)`, 20 figures (fact sheet) | `SubmitPressRequest` |
| M-24 | About / independence | MVP | Primary | `GetPageByRoute`, `ownership_disclosure` document, 25 `GetCommitmentRegister` (count live) | — |
| M-30 | For AI labs | MVP | Primary | `GetPageByRoute`, 20 figures (with pre-live until n ≥ 3 projects, D-60) | — |
| M-31 | Independence and ownership | MVP | Primary | `ownership_disclosure`, `ListDiligenceDocuments(category=ownership)` | `Subscribe(ownership)` |
| M-32 | Security and trust centre | MVP | Primary | `ListDiligenceDocuments` (policy library, attestation status), 26 `GetTenantSecurity` public subset, S-12 incident badge | `RequestDocument` |
| M-33 | The Referee Standard | MVP | Primary | `GetPageByRoute`, 20 figures (LG-IAA, LG-GOLD, LG-REF-REV) | — |
| M-34, M-35, M-36 | Services pages | MVP, MVP, v1 | Primary | `GetPageByRoute` (service_page) | — |
| M-37 | Practitioner network | MVP | Primary (page), counts from 11 | 11 `CountVerifiedPool` (suppressed), 20 LG-CRED-VER | — |
| M-38 | Enterprise | v1 | Primary | `GetPageByRoute`, `CNT-CLAIMS` lint applies | — |
| M-39 | Case studies index | v1 | Primary | `ListDocuments(type=case_study)` (hidden from nav below 3 cases) | — |
| M-40 | Case study detail | v1 | Primary | `GetPageByRoute`, `GetLeaderboard` / figures for the stat strip, consents for naming | — |
| M-41 | Research hub | v1 | Primary | `ListDocuments(type=research_article)`, `ListBenchmarks` | `Subscribe(research)` |
| M-42 | Research article | v1 | Primary | `GetPageByRoute`, `GetLeaderboard` | — |
| S-13 | Terms of service | MVP | Primary | `GetLegalDocument`, `GetLegalDocumentDiff` | — |
| S-14 | Privacy notice | MVP | Primary | `GetLegalDocument` (`privacy`, `privacy_practitioners`); rights form posts to 24 `OpenPrivacyRequest` | — |
| S-15 | Practitioner agreement (legal copy) | MVP | Primary | `GetLegalDocument`; 14 signed version for the "You signed v3.2" chip | `RecordLegalAcceptance` (acknowledgement path) |
| S-16 | Client terms and DPA | MVP | Primary | `GetLegalDocument` (`client_terms`, `dpa`); 13 org's signed DPA version for lab users | — |
| S-17 | Cookie policy and preferences | MVP | Primary | `GetLegalDocument` (`cookies`), cookie registry from code | 26 `platform.RecordAnalyticsConsent` (`35` R-127) |
| S-18 | Subprocessors | MVP | Primary | `GetLegalDocument` (`subprocessors`, structured table frontmatter; Help Scout removed: support is the built-in desk, `35` R-149, ADR-0021) | `Subscribe(subprocessors)` |
| S-19 | Accessibility statement | v1 | Primary | `GetLegalDocument`; accommodation form posts to 24 `OpenTicket(topic=accessibility)` | — |
| S-20 | Referral programme terms | v1 | Primary | `GetLegalDocument` | — |
| S-21 | Responsible disclosure | MVP | Primary | `GetLegalDocument`; report form posts to 24 `OpenTicket(topic=security_report)`; `/.well-known/security.txt` generated at build | — |
| S-22 | Careers | v1 | Primary | `ListDocuments(type=page, tag careers)`; ATS roles rendered server-side with cached as-of | — |
| S-23 | Brand / press kit | v2 | Primary | `GetPageByRoute`, 20 figures | — |
| L-26 | Diligence pack | v1 (MVP: document set by account team) | Primary | `ListDiligenceDocuments`, `ListDocumentRequests`, `ownership_disclosure` | `RequestDocument`, `Subscribe(ownership)` |
| E-52 | Help centre (in app) | MVP | Contributes (articles, search, candid questions and contextual help via `is_candid` and `context_page_ids`, `35` R-161) | `SearchHelpArticles`, `GetHelpArticle`, `ListDocuments` | `RecordArticleFeedback` |
| L-25 | Support and account team | MVP | Contributes: lab help articles (`lab_*` help categories, `35` R-161); links to L-26 for document requests (`35` R-061) | `SearchHelpArticles`, `ListDocuments(audience = lab)` | — |
| (unnumbered) | Staff content console `ops./content/*` | MVP (content health only) | Primary: content health; press, document-request and consent queues (v1) (`35` R-158) | `GetContentHealth`, `ListPressRequests`, `ListDocumentRequests` | Press and document-request commands |
| M-04, M-05 | Briefs board, listing | MVP | Contributes (sitemap, redirects, FAQ teasers) | `GetSitemap` | — |
| M-20, M-21 | Open Ledger, figure detail | v1 | Contributes (method prose pages); "Get the first edition by email" is a 22 topic subscription with double opt-in, not a 23 `update_subscriptions` topic (`35` R-161) | `GetPageByRoute` | — |
| S-01, E-15, L-01 | Sign-in, home | MVP | Contributes (legal acceptance) | `GetLegalAcceptanceStatus` | `RecordLegalAcceptance` |
| E-47, L-21 | Profile, access | MVP | Contributes (consents list) | `GetConsents` | `RevokeConsent`, `RecordConsent` |

## 10. Invariants and edge cases

### 10.1 Invariants

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| CNT-1 | No published content contains a hand-typed statistic; every figure is a Ledger figure or benchmark result embed (X11, AP7) | CI `CNT-RAW-NUMBER`; sync rejects unknown metric keys | `content.no_raw_statistics`, `content.embedded_metrics_resolve` |
| CNT-2 | A commitment-stating sentence renders its pre-live variant unless 25 reports `claimed` | CI `CNT-GATE`; `active_variant` generated column; nightly reconcile | `content.gate_fails_closed_to_prelive` |
| CNT-3 | Legal document versions are immutable and every version stays linkable | Trigger; no delete grant; `?v=` route | `content.legal_versions_immutable` |
| CNT-4 | A material legal change takes effect no sooner than the published notice period | Domain guard | `content.material_change_needs_notice` |
| CNT-5 | A published slug never changes without a redirect; no redirect chains or loops | Trigger `documents__slug_immutable`; sync check | `content.slug_change_requires_redirect` |
| CNT-6 | Every named person, portrait, quote or client name relies on an active consent; revocation stops serving immediately and completes withdrawal within the window | CI `CNT-CONSENT`, `CNT-CLIENT-NAME`; revocation handler; `withdrawal_watch` | `content.named_person_requires_consent`, `content.revocation_retires_content` |
| CNT-7 | Benchmark results are immutable after publication; human rows are aggregates with n raters ≥ 5 | Triggers; check constraints | `content.benchmark_results_immutable`, `content.no_individual_human_rows` |
| CNT-8 | A dataset built with client data is never public without that client's consent | `PublishBenchmark` guard | `content.client_data_dataset_requires_consent` |
| CNT-9 | Security attestation status lines match the Commitment Register and trust-centre status | `UploadDiligenceDocument` guard (D-14) | `content.attestation_status_matches_register` |
| CNT-10 | Diligence files under NDA are released only after a signed NDA, by signed URL, with an audit record | Domain + storage policy | `content.nda_documents_require_signed_nda` |
| CNT-11 | Open Door forwarding never records who replied and never involves staff in the conversation (C21) | Data model has no reply columns | `content.open_door_no_reply_tracking` |
| CNT-12 | The C22 outcomes study cannot be retired or hidden, only corrected | Domain guard | `content.outcomes_study_not_hideable` |
| CNT-13 | Cookie consent has no advertising category and GPC forces analytics off (enforced in 26's `platform.analytics_consents`, `35` R-127) | Domain + schema | `content.cookie_categories_minimal`, `content.gpc_honoured` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| 20 is unavailable during a marketing render | Last published snapshot with its as-of date; pre-live state if none; never an empty box or endless spinner | M §0.4 |
| A commitment is revoked after being claimed | Gates flip to pre-live; affected pages get a dated correction line; 22 renders new messages with pre-live text | AP13, D-73 |
| A practitioner withdraws consent for a story already cited by press | Story returns 410 with the withdrawal note; press copies outside our control are out of scope, but the M-23 announcement linking it is updated | M-15 states |
| A legal change must take effect immediately (court order, regulator) | Published as non-material with reason only if meaning is unchanged; otherwise effective after notice, with an interim notice explaining the situation; Legal decides | S-13, D-11 |
| Two legal versions scheduled for the same document | Rejected: only one `pending_version_id`; the later one must withdraw or replace the pending one | — |
| MDX file deleted on main | Sync retires the document with reason `replaced` and requires a redirect entry in the manifest, else the CI check `CNT-SLUG` fails | M §0.4 |
| A help article references an account panel the practitioner has no data for | Panel renders its empty state ("No pay date yet: your first statement appears after your first accepted brief") | E-52 |
| Help search query in another language | English-only FTS at v1; trigram fallback on titles; zero-result logged | `00` §13 |
| Benchmark subject model renamed by its vendor | New result rows in a new version; old version keeps the original name as published | — |
| Prospect requests NDA documents before a lab org exists | Request carries `lead_id`; NDA via Documenso; contact data erased 12 months after closure if no org is created | L-26 open question, D-80 |
| Field page for a field with no open engagements | 13's listing query returns none; the page shows the honest empty state with LG-WAIT and "Get notified" (M-19 is 14's) | M §0.2 |
| Careers ATS unavailable | Last known list with as-of time | S-22 |

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-CNT-1 | **Conflict with `03` X11** ("every published figure resolves to a Ledger metric definition version"): benchmark leaderboards publish research numbers that are not Ledger metrics | X11, M-41, M-42, C6, C16 | Amend X11 to "a Ledger metric definition version **or** a published benchmark result row with method version, n and CI". Ledger stays the only source for operational figures about practitioners, pay and quality. **Resolved by `35` R-030** (X11 amended: Ledger metric definition version, published benchmark result row with method version, n and CI, or export-schema datasheet field definition; each figure carries `definition_ref`). | No (v1 pages) |
| Q-CNT-2 | Which claimability state switches a gate to live: `claimable` or `claimed`? | D-73, A-27, `03` §3.16 | `claimed` only; `claimable` means "ready to announce" in A-27. **Resolved by `35` R-116** (`claimed` only). | Yes (copy at launch) |
| Q-CNT-3 | Publishing a material practitioner-facing legal version is consequential (it changes terms), so it writes a DR; 18's reason-code taxonomy has no family for it | `00` §12.1, A §0.6, C19 | Add family `TERMS-CHANGE` (codes `material_change`, `legal_requirement`, `clarification`) to `standing.reason_codes`. **Resolved by `35` R-112** (`TERMS-CHANGE` seeded in `standing.reason_code_families`). | Yes (before the first agreement revision) |
| Q-CNT-4 | Mapping a Git approver to a staff member for `approved_by_staff_id` | `02` row 27, `00` §5 | Add `github_login` to `iam.staff_members` (module 10); the sync rejects unmapped approvers. **Resolved by `35` R-089** (`iam.staff_members.github_login`; the sync rejects unmapped approvers). | Yes |
| Q-CNT-5 | Staff consoles for press requests, document requests, consents and content health have no A-page | M-23, L-26, A-01 | Unnumbered ops routes under `/content/*` until D-66-style IDs are assigned; MVP needs only content health (L-26 and M-23 are v1). **Resolved by `35` R-158** (content consoles are unnumbered routes under `ops./content/*`; only content health at MVP). | No |
| Q-CNT-6 | `ownership_disclosure` document type and `content.update_subscriptions`, `content.legal_acceptances`, `content.article_feedback`, `content.cookie_consents`, `content.copy_gate_usages`, `content.document_request_items`, `content.benchmark_versions`, `content.benchmark_results` are not in `03` §3.14 | `03` §3.14 | Add them to `03` (they refine `benchmarks`, `copy_gates`, `consents`, `document_requests` and add the S-01/S-17/E-52 records). **Resolved by `35` R-024** (`03` regenerated from module documents); `content.cookie_consents` is dropped by R-127. | No |
| Q-CNT-7 | Should cookie consent be needed at all? | D-22, S-17 | Aim for cookieless analytics on every host; the table stays for any page that needs a choice. **Resolved by `35` R-127** (one store, `platform.analytics_consents`; cookieless marketing analytics; `content.cookie_consents` dropped). | No |
| Q-CNT-8 | Peer review policy before publishing research or benchmarks | M-42, D-80 | Second data owner at minimum; external reader for anything citing client-derived aggregates | No (v1) |
| Q-CNT-9 | Paid contributions (story interviews, guides, press interviews) need pay lines in 17 | D-37, M-14, M-22, M-23 | 17 adds line type `contribution` sourced from an event `content.contribution.accepted` (proposed); until then `is_paid_contribution` drives the disclosure only. **Resolved by `35` R-111** (fixed paid unit `pay_subject = contribution` from `content.contribution.accepted`, which 23 adds; v1). | No (v1) |
| Q-CNT-10 | Diligence access for prospects through guest links | L-26, D-82 | Requests with NDA at v1; guest read-only links v2 | No |
| Q-CNT-11 | Arbitration and class-waiver in S-13/S-15 | D-11 | Legal; the template renders whatever is decided with the plain-language aside. Default adopted per `35` R-166 (D-11). | Yes (Legal) |
| Q-CNT-12 | Litigation disclosure and EU AI Act wording in the diligence pack | D-24 | "We provide documentation that supports compliance; we never certify compliance" enforced by `CNT-CLAIMS` | No (v1) |
| Q-CNT-13 | Under `35` R-032 and R-034, links from 23 events without a handler in the consumer were struck: 22 for ownership disclosures to lab admins, research and subprocessor subscriber mail, diligence fulfilment and Open Door forwarding (C21); 19 for `content.consent.revoked` (named credit on Record entries, C11) and 25 (Open Door opt-out) | `35` R-032, R-034, C11, C21, M-23, L-26 | **Resolved in integration round 2:** 22 adds `content.ownership_update` and `content.subprocessors_update` (topic subscribers, MVP), `lab.ownership_change` (all lab admins), `content.research_update`, `content.document_request_fulfilled` and `content.open_door_request` (v1) (`22` §2.2), with subscribers read through the new system query `content.ListTopicSubscribers`; consent revocation is read-time only for 19 and 25 (§5.3 note), so neither adds a handler | No (v1 pages) |
