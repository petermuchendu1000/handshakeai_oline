# 21 · Delivery & Datasets

*Module 21 · Code DLV · Schema `delivery` · Owner: Delivery (role `delivery_lead`), with Security (`security_admin`) for destinations and encryption · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 13 Labs (C/S: SOW delivery schedule, acceptance criteria, retention date, project phase, Standard versions, engagement terms); 16 Quality (PL: `quality.item.finalised`, `quality.agreement.computed`; C/S: deliverable verdicts, batch-scope agreement, authenticity findings); 15 Work (C/S: `work.GetItemContent`, attestation counts); 11 Profile (C/S: pseudonyms, credential mix aggregates); 17 Pay (OHS: published pay method for the labour-terms section); 23 Content (OHS: legal documents for the labour-terms section); 26 Platform (SK: files, signed URLs, audit, retention, job runs, parameters); 10 IAM (OHS: actor, permissions, API keys) |
| Depended on by (downstream) | 13 Labs (billing from `delivery.batch.accepted`, zero-cost rework record on `.rework_requested`, invoice adjustment on `.superseded`, `35` R-041, R-094); 16 Quality (lab issues per failing criterion on `.rework_requested`, batch-scope agreement on `.prepared`, R-041); 20 Open Ledger (reporting view `delivery.rv_batch_timeliness`); 22 Communications (S-30 "Delivery ready", lab webhooks); 26 Platform (tenant security profile, deletion receipts) |
| Commitments enforced | C16 (per-tenant segregation of delivered data, signed manifests and checksums, encryption to the lab's key on Restricted projects, retention deletion with certificate, no resale); C15 and C20 (no direct identifiers, country or per-person time in any delivered row or datasheet; small-n suppression in the datasheet); C6 (on-time delivery and rework are recorded as Ledger inputs); supports C1, C2, C9 by stating them in the datasheet's labour-terms section |
| Blueprint pages | Primary: L-15, L-16 · Contributes: L-01, L-04, L-11, L-13, L-17, L-18, L-19, L-20, L-22, L-25, A-07, S-30 |
| Decisions referenced | D-07, D-08, D-19, D-33, D-59, D-74, D-82; OI-5 (01, Isolated tier); `02` rows 7, 8, 12 |

## 1. Purpose

Delivery gets accepted data out to the lab reliably and provably. It plans batches from the SOW's delivery schedule, assembles finalised item verdicts into batches in the lab's chosen format and export-schema version, writes them as sharded files with SHA-256 checksums and a signed manifest, encrypts them to the lab's key where the security tier requires it, documents each batch with a datasheet (who, how, quality, authenticity, provenance and rights, labour terms), makes them available for download, API pull or push to the lab's bucket, records the lab's acceptance against the SOW criteria, handles rework, corrections and supersession, and deletes the content at the end of retention with a deletion certificate.

It does not decide quality (16 finalises item verdicts and computes agreement), does not hold item content (15 owns items and their content files), does not bill (13 issues invoices from delivery events), and does not send email or webhooks (22).

### 1.1 Responsibilities
- Delivery destinations per lab or project: download at MVP; API and client bucket (S3, GCS, Azure Blob) in v1 (`35` R-154); verification; credentials held envelope-encrypted under the `KEK_SECRETS_V<n>` family (R-077); encryption mode.
- Export schemas: versioned row formats per brief type (JSONL, Parquet, Hugging Face datasets layout) with changelog and deprecation.
- Delivery schedule from the SOW; late batches carry a reason and a revised date (L-04).
- Batch preparation: item selection with stated exclusions, row building, sharding, hashing, optional encryption, manifest and signature.
- Datasheets: versioned JSON (canonical), Markdown, PDF and HTML; draft until delivery, final at delivery.
- Release and delivery to the destination with retries; short-lived signed download URLs; tier-dependent download rules.
- Acceptance per SOW criterion; accept, accept with note, request rework, auto-accept after the SOW window.
- Corrections and retractions after delivery; supersession after rework or reissue.
- Retention expiry of delivered content with deletion receipt, presented as the signed deletion certificate (C16, L-20; `35` R-165).

### 1.2 Out of scope
- Item import, item content and item status: 15 (`work.items`, `work.GetItemContent`).
- Final item verdicts, agreement statistics, authenticity investigations, rework of individual items: 16.
- SOW terms, acceptance criteria text, retention date, invoices: 13.
- Email, in-app notifications and outbound lab webhooks (S-30, L-17 webhooks): 22, from this module's events.
- API keys, scopes and IP allowlists: 10 (`iam.api_keys`); this module checks the `deliveries:read` scope.
- Audit log and its lab view (L-19), signed URL issuance, file registry, retention executor: 26.
- Project-level delivery figures on L-01, L-18: 20 computes them from `delivery.rv_batch_timeliness`.

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C16 Data segregated per client | Every table carries `lab_org_id` with composite FKs; storage paths are tenant-prefixed; no storage policy lets any user read the `deliveries` bucket directly, only signed URLs issued after a tenant permission check | `delivery.cross_tenant_batch_read_denied`, `delivery.storage_has_no_direct_read_policy` | LG-DLV-ONTIME (process), none for segregation |
| C16 Verifiable integrity | `MarkBatchReady` refuses unless every file has plaintext and object SHA-256 recorded and the manifest is signed; files are written once (`upsert: false`) and `delivery_files` is append-only | `delivery.ready_requires_signed_manifest`, `delivery.delivered_files_immutable` | — |
| C16 Restricted tier | On `restricted` projects, `MarkBatchReady` refuses unless files are encrypted to at least one verified lab recipient key (download/API) or the bucket destination enforces SSE-KMS; destination changes need a lab security reviewer's approval | `delivery.restricted_requires_lab_key_encryption`, `delivery.restricted_destination_requires_security_approval` | — |
| C16 Retention | `ExpireBatchDownloads` deletes content objects on the SOW retention date and records a deletion receipt; signed URLs are refused after `retention_until` | `delivery.no_download_after_retention`, `delivery.retention_writes_deletion_receipt` | — |
| C15, C20 No direct identifiers or per-person time | Export schemas are linted: no field may carry names, emails, country, IP, timestamps finer than a date, or Work log durations; raters appear only as per-tenant pseudonyms; datasheet aggregates use `suppressSmallN(n, ledger.project_min_n)` | `delivery.export_schema_has_no_pii_fields`, `delivery.rows_contain_only_tenant_pseudonyms`, `delivery.datasheet_suppresses_small_cells` | — |
| C5 / X3 Accepted work keeps its pay | No handler of a delivery event reduces pay; lab rework creates new paid work in 16 | `delivery.rework_never_reverses_pay` | LG-DLV-REWORK |
| C6 | Every batch records `scheduled_on` (from the schedule) and `delivered_at`; late schedule entries require a reason | `delivery.late_schedule_requires_reason` | LG-DLV-ONTIME, LG-TTFD, LG-ITEMS-ACC |

---

## 2. Entities

### 2.1 Entity-relationship diagram

Destinations, schedule and batches:

```mermaid
erDiagram
  EXPORT_SCHEMA ||--o{ DELIVERY_DESTINATION : "pinned by"
  DELIVERY_DESTINATION ||--o{ DELIVERY_BATCH : "receives"
  DELIVERY_SCHEDULE ||--o| DELIVERY_BATCH : "fulfilled by"
  EXPORT_SCHEMA ||--o{ DELIVERY_BATCH : "formats"
  DELIVERY_BATCH ||--o| DELIVERY_BATCH : "supersedes"
  DELIVERY_BATCH ||--|{ BATCH_ITEM : "includes"
  DELIVERY_BATCH ||--o{ BATCH_ITEM_EXCLUSION : "excludes"
  DELIVERY_BATCH ||--|{ DELIVERY_FILE : "manifests"
  DELIVERY_BATCH ||--o{ DELIVERY_ATTEMPT : "pushed by"
  DELIVERY_DESTINATION ||--o{ DELIVERY_ATTEMPT : "targeted by"
  DELIVERY_DESTINATION {
    uuid id PK
    uuid lab_org_id FK "tenant"
    uuid project_id FK "null for org default"
    text kind "download api s3 gcs azure_blob"
    text status "pending_verification verified failed disabled"
    text encryption_mode "platform_managed lab_key"
    uuid export_schema_id FK
  }
  EXPORT_SCHEMA {
    uuid id PK
    text version UK "semver"
    text status "draft published deprecated retired"
  }
  DELIVERY_SCHEDULE {
    uuid id PK
    uuid lab_org_id FK
    uuid project_id FK
    uuid sow_version_id FK
    int sequence_no
    date planned_on
    text status "planned in_production in_qa delivered accepted rework replaced cancelled"
  }
  DELIVERY_BATCH {
    uuid id PK
    uuid lab_org_id FK
    uuid project_id FK
    text ref UK "BT code"
    text status "preparing ready delivered accepted rework_requested superseded cancelled"
    text kind "regular replacement correction reissue"
    char manifest_sha256
    date retention_until
  }
  BATCH_ITEM {
    uuid id PK
    uuid lab_org_id FK
    uuid batch_id FK
    uuid item_id FK
    uuid item_verdict_id FK
    text row_kind "new correction retraction"
    char row_sha256
  }
  BATCH_ITEM_EXCLUSION {
    uuid id PK
    uuid batch_id FK
    uuid item_id FK
    text reason
  }
  DELIVERY_FILE {
    uuid id PK
    uuid batch_id FK
    uuid file_id FK "platform file"
    text role
    char plaintext_sha256
    char object_sha256
  }
  DELIVERY_ATTEMPT {
    uuid id PK
    uuid batch_id FK
    uuid destination_id FK
    int attempt_no
    text status "running succeeded failed"
  }
```

Datasheets and acceptance:

```mermaid
erDiagram
  DELIVERY_BATCH ||--|{ DATASHEET : "documented by"
  DATASHEET ||--o| DATASHEET : "supersedes"
  DELIVERY_BATCH ||--|{ BATCH_CRITERION_RESULT : "measured against"
  DELIVERY_BATCH ||--o| BATCH_ACCEPTANCE : "decided by"
  BATCH_ACCEPTANCE ||--o{ BATCH_REWORK_ITEM : "lists"
  BATCH_ITEM ||--o{ BATCH_REWORK_ITEM : "flagged in"
  DATASHEET {
    uuid id PK
    uuid lab_org_id FK
    uuid batch_id FK
    int version_no
    text status "draft final superseded"
    char content_sha256
  }
  BATCH_CRITERION_RESULT {
    uuid id PK
    uuid batch_id FK
    text criterion_key
    boolean met
    uuid source_ref "agreement snapshot or check"
  }
  BATCH_ACCEPTANCE {
    uuid id PK
    uuid batch_id FK "one per batch"
    text decision "accepted accepted_with_note rework_requested auto_accepted"
    uuid decided_by FK
  }
  BATCH_REWORK_ITEM {
    uuid id PK
    uuid acceptance_id FK
    uuid batch_item_id FK
    text criterion_key
  }
```

**Additions to `03` §3.12.** All eight `03` entities are kept with their names and statuses. This document adds `batch_item_exclusions` (L-16 "excluded from delivery" counts, S-30.3), `delivery_attempts` (L-15 bucket-write failure and retry), `batch_criterion_results` (L-15 "whether this batch meets them, each with the measured value") and `batch_rework_items` (L-15 "items affected"), plus the batch status `cancelled` and batch `kind`. Proposed for `03` in Q-21.6.

### 2.2 Tables

Typed ID prefixes registered by this module (to add to `00` §3.2): `dst` destination, `xsc` export schema, `dsc` schedule entry, `bat` batch (already registered), `bti` batch item, `dfl` delivery file, `dat` delivery attempt, `dsh` datasheet, `bta` batch acceptance (declared `bac`; `bac` is 13's billing account, `00` §3.2). Human reference: `BT-<6 Crockford>` (already registered in `00` §3.3); labs also see `sequence_no` ("Batch 14").

All tenant tables expose `unique (lab_org_id, id)` and children reference parents with composite foreign keys `(lab_org_id, <parent>_id)`. References to `labs.projects`, `labs.sow_versions`, `work.items` and `quality.item_verdicts` are composite FKs on `(lab_org_id, id)` for tenant safety only; reads of those modules still go through their queries (`03` §2.6).

#### delivery.delivery_destinations

Where a lab receives batches. Class: mutable aggregate. Scope: tenant. Retention: category `operational` (`34` §4.2, `35` R-121): life of the lab org plus `delivery.destination_history_retention_days` after disabling; credentials erased immediately on disable.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | `dst` |
| lab_org_id | uuid | no | FK `labs.lab_orgs(id)` | tenant |
| project_id | uuid | yes | FK (`lab_org_id`, `project_id`) → `labs.projects` | null = org default; a project destination overrides it |
| name | text | no | `<= 80` | "Research S3, us-east-1" |
| kind | text | no | check in (`download`, `api`, `s3`, `gcs`, `azure_blob`) | MVP delivery is `download` only; `api` (L-17), `s3`, `gcs` and `azure_blob` are v1 (`35` R-154) |
| status | text | no | check in (`pending_verification`, `verified`, `failed`, `disabled`) | §3.1 |
| is_default | boolean | no | default false; partial UK (`lab_org_id`, coalesce(`project_id`, nil)) where `is_default and status <> 'disabled'` | one active default per scope |
| format | text | no | check in (`jsonl`, `parquet`, `hf_dataset`) | L-15 settings strip |
| export_schema_id | uuid | no | FK `export_schemas(id)` | pinned schema version |
| encryption_mode | text | no | check in (`platform_managed`, `lab_key`); default `platform_managed` | `lab_key` = age (X25519) encryption to lab recipients |
| recipient_public_keys | text[] | yes | each `~ '^age1[02-9ac-hj-np-z]{58}$'`; required when `lab_key` | public keys only; we never hold the private key |
| recipient_fingerprints | text[] | yes | SHA-256 of each key, shown on L-15 | |
| bucket_name | text | yes | required for `s3`, `gcs`, `azure_blob` | `tenant:confidential` |
| bucket_region | text | yes | | |
| object_prefix | text | yes | `~ '^[A-Za-z0-9!_.*''()/-]{0,512}$'` | |
| s3_role_arn | text | yes | `~ '^arn:aws:iam::[0-9]{12}:role/.+$'`; required for `s3` | lab role trusting our AWS principal (v1: one IAM user in a free AWS account, allowed only `sts:AssumeRole` with an external id, `35` R-154) |
| s3_external_id | text | yes | generated by us (`dst` typed ID); required for `s3` | confused-deputy guard |
| server_side_encryption | text | yes | check in (`none`, `sse_s3`, `sse_kms`, `gcs_cmek`, `azure_cmk`) | bucket kinds |
| kms_key_ref | text | yes | required when `sse_kms` | lab-owned key ARN/ID; we pass it in headers |
| credential_ciphertext | bytea | yes | application-layer envelope (`00` §14, ADR-0017): format byte, KEK id, AES-KW-wrapped per-value AES-256-GCM DEK, IV, ciphertext and tag; AAD = `delivery.delivery_destinations.credential_ciphertext:<row id>`; for GCS HMAC secret or Azure SAS URL; registered in `encryptedFields.ts` (`35` R-077) | column privilege: `select` revoked from `authenticated`; never logged |
| credential_key_id | text | yes | required with ciphertext | KEK id of the `KEK_SECRETS_V<n>` family (e.g. `kek_secrets_v1`; what this document called the "module KEK"); re-wrapped by 26's `platform.rewrap_ciphertexts` on rotation (R-077) |
| credential_expires_at | timestamptz | yes | required for `azure_blob` (SAS expiry) | warnings before expiry |
| notify_email | boolean | no | default true | S-30.1; webhooks configured in 22 (L-17) |
| requires_security_approval | boolean | no | computed at write: true when any project in scope is `restricted` | |
| security_approved_by, security_approved_at | uuid, timestamptz | yes | approver must hold `lab_security_reviewer`, ≠ `configured_by` | |
| verified_at | timestamptz | yes | | |
| last_verification_error | text | yes | `<= 500`; provider message sanitised | L-15 error state |
| last_success_at | timestamptz | yes | | |
| consecutive_failures | int | no | default 0 | |
| configured_by | uuid | no | FK `iam.users` | |
| created_at, created_by, updated_at, updated_by, lock_version | — | no | | |

Indexes: `ix_delivery_destinations__lab_org_id__project_id`, `ix_delivery_destinations__status`. PII tags: `bucket_name`, `object_prefix`, `s3_role_arn`, `kms_key_ref` → `tenant:confidential`; `credential_ciphertext` → `tenant:confidential` (secret).

#### delivery.export_schemas

Versioned delivery row format, platform-wide (no tenant). Class: versioned document (immutable from `published`, trigger `export_schemas__freeze_on_publish`). Scope: public (developer docs). Retention: category `reference` (permanent).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `xsc` |
| version | text | no | UK; semver `~ '^[0-9]+\.[0-9]+\.[0-9]+$'` | "Schema version" on L-15 |
| major | int | no | | breaking changes bump major |
| status | text | no | check in (`draft`, `published`, `deprecated`, `retired`) | §3.5 |
| row_schemas | jsonb | no | JSON Schema per brief type; `row_schemas_schema_version int` | `pairwise`, `ranked`, `rubric_grade`, `rubric_author`, `reference_response`, `code` |
| datasheet_schema_version | int | no | | version of `Datasheet` zod schema emitted with this format |
| datasheet_field_definitions | jsonb | no | zod `DatasheetFieldDefinitions.v1`: `{field_key: {label, unit, method, n_rule}}` | the definitions a datasheet figure cites when no Ledger metric applies (`definition_ref = export_schema:<version>#datasheet.<field_key>`, `35` R-030) |
| pii_lint_passed | boolean | no | default false; must be true to publish | §1.3 C15/C20 lint |
| changelog_md | text | no | `<= 20000` | rendered in docs and L-15 |
| is_breaking | boolean | no | | |
| published_at, published_by, second_approver_id | — | yes | two-person (delivery_lead + security_admin) | |
| deprecated_at | timestamptz | yes | | |
| sunset_on | date | yes | required when `deprecated`; ≥ deprecation + `delivery.schema_deprecation_min_days` | destinations must move before this date |
| created_at, created_by, updated_at, updated_by | — | no | | |

#### delivery.delivery_schedules

One row per planned batch from the SOW (L-04 delivery schedule). Class: mutable aggregate. Scope: tenant. Retention: category `delivery_metadata`: project lifetime + `delivery.metadata_retention_years` (metadata only).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `dsc` |
| lab_org_id | uuid | no | | tenant |
| project_id | uuid | no | composite FK → `labs.projects` | |
| sow_version_id | uuid | no | composite FK → `labs.sow_versions` | the signed version that planned it |
| sequence_no | int | no | UK (`project_id`, `sow_version_id`, `sequence_no`) | |
| planned_on | date | no | interpreted in UTC | SOW date |
| planned_item_count | int | no | `> 0` | |
| brief_types | text[] | no | | |
| status | text | no | check in (`planned`, `in_production`, `in_qa`, `delivered`, `accepted`, `rework`, `replaced`, `cancelled`) | §3.2; maintained by this module's own commands |
| batch_id | uuid | yes | composite FK → `delivery_batches` | latest batch fulfilling it |
| revised_on | date | yes | > `planned_on` | "the new date" |
| revision_reason | text | yes | `<= 500`; required when `revised_on` set (check) | "the reason", never just red (L-04) |
| revised_by | uuid | yes | | delivery_lead |
| created_at, created_by, updated_at, updated_by, lock_version | — | no | | |

Indexes: `ix_delivery_schedules__project_id__planned_on`, partial `ix_delivery_schedules__due` on (`planned_on`) where `status in ('planned','in_production','in_qa')`.

#### delivery.delivery_batches

The aggregate root of a delivery. Class: mutable aggregate (status, timestamps); its contents (items, files, criteria, acceptance) are append-only children, and `ready` freezes the content (trigger `delivery_batches__content_frozen_after_ready` blocks changes to counts, hashes and schema after `ready`). Scope: tenant. Retention: category `delivery_metadata` (metadata permanent for accepted and superseded batches; the deletion certificate references them); content files category `delivery_content` until `retention_until`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `bat` |
| lab_org_id | uuid | no | | tenant |
| project_id | uuid | no | composite FK → `labs.projects` | |
| ref | text | no | UK; `BT-` + 6 Crockford | |
| sequence_no | int | no | UK (`project_id`, `sequence_no`) | "Batch 14" |
| schedule_id | uuid | yes | composite FK → `delivery_schedules` | null for ad-hoc and correction batches |
| scheduled_on | date | yes | copied from the schedule's effective date at preparation | Ledger on-time input |
| destination_id | uuid | no | composite FK → `delivery_destinations` | |
| export_schema_id | uuid | no | FK | |
| format | text | no | check in (`jsonl`, `parquet`, `hf_dataset`) | |
| kind | text | no | check in (`regular`, `replacement`, `correction`, `reissue`) | `replacement` after rework; `correction` carries corrections and retractions; `reissue` rebuilds the same content (lost key) |
| status | text | no | check in (`preparing`, `ready`, `delivered`, `accepted`, `rework_requested`, `superseded`, `cancelled`) | §3.3 |
| supersedes_batch_id | uuid | yes | composite FK self | |
| superseded_by_batch_id | uuid | yes | composite FK self | |
| cutoff_at | timestamptz | no | | items finalised at or before this instant are eligible |
| item_count | int | no | default 0 | rows of kind `new` |
| correction_count, retraction_count, excluded_count | int | no | default 0 | |
| file_count | int | no | default 0 | |
| total_bytes | bigint | no | default 0 | |
| standard_version_ids | uuid[] | no | default `{}` | derived from batch items; L-15 column |
| brief_types | text[] | no | default `{}` | |
| encryption_mode | text | no | copied from destination | |
| recipient_fingerprints | text[] | yes | | keys the files were encrypted to |
| manifest_file_id | uuid | yes | FK `platform.files(id)`; required from `ready` | |
| manifest_sha256 | char(64) | yes | required from `ready` | L-15 "Checksum" column |
| manifest_signature | text | yes | base64 Ed25519; required from `ready` | |
| signing_key_ref | text | yes | FK `platform.signing_keys(key_ref)` (kernel table, allowed by `35` R-021); required from `ready`; key `purpose = 'artifact'` | Returned by `ArtifactSigner.sign('artifact', manifest)` (`35` R-079, ADR-0018); replaces the free-text `signing_key_id` |
| security_tier | text | no | copied from `labs` project at preparation: check in (`standard`, `restricted`) | drives download rules; `isolated` not offered (OI-5) |
| diff_summary | jsonb | yes | zod `BatchDiff.v1` (`items_changed`, `items_added`, `items_removed`); required for `replacement` | L-15 superseded state |
| prepared_by | uuid | yes | null when system | |
| preparation_started_at, ready_at, released_at, delivered_at | timestamptz | yes | | |
| released_by | uuid | yes | delivery_lead | |
| acceptance_window_business_days | int | yes | from SOW | |
| acceptance_due_at | timestamptz | yes | set at `delivered` | |
| auto_accept_enabled | boolean | no | from SOW | |
| accepted_at | timestamptz | yes | | |
| retention_until | date | no | from SOW retention (13), interpreted in UTC | |
| files_deleted_at | timestamptz | yes | | |
| deletion_receipt_id | uuid | yes | FK `platform.deletion_receipts(id)` | L-15/L-20 certificate link |
| preparation_error_code | text | yes | `DELIVERY.*` | |
| cancelled_reason | text | yes | required when `cancelled` | |
| created_at, created_by, updated_at, updated_by, lock_version | — | no | | |

Indexes: `ix_delivery_batches__project_id__sequence_no`, `ix_delivery_batches__status__acceptance_due_at` (auto-accept job), `ix_delivery_batches__retention_until` partial where `files_deleted_at is null`.

#### delivery.batch_items

One row per item included in a batch. Class: append-only ledger. Scope: tenant (tenant content metadata). Retention: category `delivery_metadata` (as batch metadata).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `bti` |
| lab_org_id | uuid | no | | |
| batch_id | uuid | no | composite FK → `delivery_batches` | |
| item_id | uuid | no | composite FK → `work.items` | |
| item_verdict_id | uuid | no | composite FK → `quality.item_verdicts` | |
| item_verdict_version | int | no | | |
| row_kind | text | no | check in (`new`, `correction`, `retraction`) | |
| corrects_batch_item_id | uuid | yes | required for `correction`, `retraction`; composite FK self | |
| standard_version_id | uuid | no | | pinned version the work was judged under (X2) |
| brief_type | text | no | | |
| delivery_file_id | uuid | no | composite FK → `delivery_files` | which shard |
| row_index | int | no | | position in shard |
| row_sha256 | char(64) | no | | hash of the canonical row |
| recorded_at, recorded_by | — | no | | |

UK (`batch_id`, `item_id`). Index `ix_batch_items__lab_org_id__item_id` (corrections lookup). Trigger `batch_items__append_only`.

#### delivery.batch_item_exclusions

Items eligible by cutoff but left out, with the reason (L-16 Authenticity section, S-30.3 "Excluded from delivery?"). Class: append-only ledger. Scope: tenant. Retention: category `delivery_metadata`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| lab_org_id, batch_id, item_id | uuid | no | composite FKs | UK (`batch_id`, `item_id`) |
| reason | text | no | check in (`authenticity_confirmed`, `quality_hold`, `content_deleted`, `item_withdrawn`, `manual`) | |
| note | text | yes | `<= 500`; required when `manual` | staff-only text |
| excluded_by | uuid | yes | null for system | |
| recorded_at, recorded_by | — | no | | |

#### delivery.delivery_files

Manifest rows: every file written for a batch. Class: append-only ledger. Scope: tenant. Retention: category `delivery_content` for the referenced storage objects (until `retention_until`); manifest rows kept permanently with the batch metadata.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `dfl` |
| lab_org_id, batch_id | uuid | no | composite FK | |
| file_id | uuid | no | FK `platform.files(id)` | storage path `t/<lab_org_id>/delivery/delivery_batches/<batch_id>/<path_in_batch>` in bucket `deliveries` |
| path_in_batch | text | no | UK (`batch_id`, `path_in_batch`); `~ '^[a-z0-9_./-]+$'` | e.g. `data/pairwise/part-00000.jsonl.age` |
| role | text | no | check in (`data`, `manifest`, `manifest_signature`, `datasheet_json`, `datasheet_md`, `datasheet_pdf`, `dataset_card`, `checksums`) | |
| brief_type | text | yes | required for `data` | |
| row_count | int | yes | required for `data` | |
| schema_version | text | yes | required for `data` | |
| plaintext_sha256 | char(64) | no | | of the bytes before encryption |
| object_sha256 | char(64) | no | | of the stored object; equals plaintext hash when not encrypted |
| size_bytes | bigint | no | `<= delivery.max_file_bytes` for `data` | |
| encryption | text | no | check in (`none`, `age_x25519`) | |
| recorded_at, recorded_by | — | no | | |

Trigger `delivery_files__append_only`. The `manifest` and `manifest_signature` rows describe themselves without a self-hash entry inside the manifest.

#### delivery.delivery_attempts

Pushes of a batch to a bucket or API-visible state change. Class: mutable aggregate (one row per attempt, status set once at finish). Scope: tenant. Retention: category `operational_log_400d` (400 days).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `dat` |
| lab_org_id, batch_id, destination_id | uuid | no | composite FKs | |
| attempt_no | int | no | UK (`batch_id`, `destination_id`, `attempt_no`) | |
| status | text | no | check in (`running`, `succeeded`, `failed`) | §3.6 |
| triggered_by | uuid | yes | null = system | "Retry" on L-15 |
| started_at | timestamptz | no | | |
| finished_at | timestamptz | yes | | |
| objects_written | int | no | default 0 | |
| bytes_written | bigint | no | default 0 | |
| provider_error_code | text | yes | e.g. `AccessDenied`, `NoSuchBucket`, `AuthorizationFailure` | |
| provider_message | text | yes | `<= 1000`; sanitised (no credentials, no signed URLs) | shown on L-15 with the fix |
| fix_hint_key | text | yes | i18n key | "Grant s3:PutObject on prefix …" |
| next_retry_at | timestamptz | yes | | |
| created_at, created_by, updated_at, updated_by, lock_version | — | no | | |

#### delivery.datasheets

Batch documentation (L-16). Class: versioned document (immutable from `final`). Scope: tenant. Retention: category `delivery_metadata` (the datasheet holds no item content, so it survives content deletion as the provenance record).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `dsh` |
| lab_org_id, batch_id | uuid | no | composite FK | |
| version_no | int | no | UK (`batch_id`, `version_no`) | |
| status | text | no | check in (`draft`, `final`, `superseded`) | §3.4 |
| datasheet_schema_version | int | no | | |
| content | jsonb | no | zod `Datasheet.v<n>`; sections §4.4; every figure carries `definition_ref` (`35` R-030) | canonical source of JSON, Markdown, PDF and HTML |
| content_sha256 | char(64) | no | | listed in the manifest |
| json_file_id, md_file_id | uuid | yes | required at `final` | |
| pdf_file_id | uuid | yes | | null when PDF rendering failed (L-16 error state: JSON and HTML still available) |
| pdf_error_code | text | yes | | |
| croissant_file_id | uuid | yes | | v1 machine-readable export (D-59) |
| supersedes_datasheet_id | uuid | yes | composite FK self | correction of a datasheet without content change |
| generated_at | timestamptz | no | | |
| finalised_at | timestamptz | yes | | |
| created_at, created_by, updated_at, updated_by | — | no | | |

Partial UK: one `final` datasheet per batch (`batch_id`) where `status = 'final'`.

#### delivery.batch_criterion_results

Measured value per SOW acceptance criterion (L-15 acceptance modal). Class: append-only ledger. Scope: tenant. Retention: category `delivery_metadata`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| lab_org_id, batch_id | uuid | no | composite FK | |
| sow_version_id | uuid | no | | the SOW the criterion came from |
| criterion_key | text | no | UK (`batch_id`, `criterion_key`) | `agreement_min`, `reference_accuracy_min`, `completeness_min`, `schema_valid`, `attestation_share_min`, or SOW-defined |
| operator | text | no | check in (`gte`, `lte`, `eq`) | |
| threshold_int | bigint | yes | one of int/dec | |
| threshold_dec | numeric(18,6) | yes | | |
| measured_int | bigint | yes | one of int/dec | |
| measured_dec | numeric(18,6) | yes | | agreement coefficient (α, method `AGR-1`) with CI kept in `details` (label per `35` R-013) |
| met | boolean | no | | |
| source_kind | text | no | check in (`agreement_snapshot`, `gold_accuracy`, `schema_validation`, `count`, `attestation_count`) | |
| source_ref | uuid | yes | e.g. `quality.agreement_snapshots.id` | |
| details | jsonb | yes | zod `CriterionDetails.v1` (CI, n items, n raters, ceiling) | |
| recorded_at, recorded_by | — | no | | |

#### delivery.batch_acceptances

The lab's (or the auto-accept job's) decision on a delivered batch. Class: append-only ledger. Scope: tenant. Retention: category `delivery_metadata`, kept permanently (billing evidence).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `bta` |
| lab_org_id, batch_id | uuid | no | composite FK; UK (`batch_id`) | one decision per batch; rework produces a new batch |
| decision | text | no | check in (`accepted`, `accepted_with_note`, `rework_requested`, `auto_accepted`) | |
| failing_criterion_keys | text[] | yes | required non-empty for `rework_requested` unless `rework_basis = 'other'` | |
| rework_basis | text | yes | check in (`criteria`, `other`); required for rework | |
| affected_item_count | int | yes | required for rework | |
| note | text | yes | `<= 2000`; required for `accepted_with_note` and rework with basis `other` | `tenant:confidential`; may describe content |
| decided_by | uuid | yes | FK `iam.users`; null only for `auto_accepted` | |
| decided_at | timestamptz | no | | |
| sow_version_id | uuid | no | | |
| recorded_at, recorded_by | — | no | | |

#### delivery.batch_rework_items

Items the lab marked as failing in a rework request. Class: append-only ledger. Scope: tenant. Retention: category `delivery_metadata`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| lab_org_id, acceptance_id, batch_item_id | uuid | no | composite FKs; UK (`acceptance_id`, `batch_item_id`) | |
| criterion_key | text | yes | | |
| comment | text | yes | `<= 500`; `tenant:confidential` | routed to Referees by 16 as a lab issue, never to an individual practitioner (AP12) |
| recorded_at, recorded_by | — | no | | |

### 2.3 Delivered package layout

```
BT-7K2QMA/
  MANIFEST.json            # batch ref, project and lab typed IDs, schema version, created_at, files[], datasheet sha256, signing_key_ref
  MANIFEST.json.sig        # Ed25519 over the canonical MANIFEST.json bytes
  SHA256SUMS               # sha256sum-compatible list of object hashes
  DATASHEET.md             # human-readable; links back to L-16
  datasheet.json           # canonical datasheet (schema pantheons.datasheet/v<n>)
  datasheet.pdf            # tagged PDF; absent if rendering failed
  README.md                # Hugging Face dataset card, hf_dataset format only
  data/<brief_type>/part-00000.jsonl[.age]   # or .parquet[.age]
```

Row contract (JSONL v1 field set; Parquet uses the same columns):

| Field | Content | Rule |
|---|---|---|
| `item_id` | The lab's own item identifier from import | as imported (15) |
| `pantheons_item_id` | `itm_…` typed ID | |
| `row_kind` | `new`, `correction`, `retraction` | corrections reference `corrects_row_sha256` |
| `verdict_version` | item verdict version | |
| `brief_type` | catalogue code | |
| `standard` | `{id, version, sha256}` | the version the work was judged under (X2) |
| `verdict` | brief-type-specific answers (preference, ranks, rubric scores with clause citations, reference text, code) | per `row_schemas` |
| `contributors` | `[{rater: "P-7Q2K", role: "author" or "referee", level, attested: true}]` | per-tenant pseudonyms only (C15); level is a ladder name |
| `review_path` | `unanimous`, `majority`, `referee`, `escalated` | from the item verdict |
| `provenance` | `{content_source: lab_provided or practitioner_authored or licensed, licence_id?}` | |
| `finalised_on` | ISO date | date granularity only, never time-on-task (C9, D-07) |

Never present: names, emails, photos, country or region of residence, IP, device data, Work log durations, per-person pay, screening data (C15, X10, D-07, D-19).

### 2.4 Parameters

| Parameter | Proposed value **[assumption]** | Used by |
|---|---|---|
| `delivery.max_file_bytes` | 45000000 | shard size; under the 50 MB Supabase Free upload limit (`02` row 7); raise on Pro |
| `delivery.max_items_per_batch` | 50000 | preparation guard |
| `delivery.preparation_lead_business_days` | 2 | days before `planned_on` that preparation starts |
| `delivery.agreement_wait_minutes` | 120 | how long preparation waits for 16's batch-scope agreement |
| `delivery.download_url_ttl_seconds` | 300 (standard), 120 (restricted) | signed URLs |
| `delivery.webhook_url_ttl_seconds` | 900 | signed URL in the S-30.1 webhook payload |
| `delivery.restricted_reauth_max_age_seconds` | 600 (capped at `iam.step_up_max_age_seconds`; may only be shorter, `35` R-081) | MFA recency for Restricted downloads, checked through `iam.RequireRecentMfa` |
| `delivery.attempt_max_retries` | 6 | bucket push retries (exponential, from 1 min to 4 h) |
| `delivery.acceptance_window_business_days` | SOW value; default 10 when the SOW is silent | auto-accept due date |
| `delivery.acceptance_reminder_business_days` | 2 | reminder before due |
| `delivery.schema_deprecation_min_days` | 90 | sunset notice |
| `delivery.destination_reverify_days` | 7 | periodic re-verification |
| `delivery.metadata_retention_years` | per D-08 | batch metadata |
| `delivery.destination_history_retention_days` | 400 | disabled destinations |

Thresholds for datasheet cells reuse `ledger.project_min_n` (`20` §2.4) through the shared `suppressSmallN` helper.

### 2.5 Security tier rules

| Rule | `standard` | `restricted` |
|---|---|---|
| Encryption of download/API files | Storage at-rest encryption (provider) + TLS; `lab_key` optional | `lab_key` required (age X25519 to ≥ 1 lab recipient) |
| Bucket destinations | TLS; SSE optional | SSE-KMS (or CMEK / CMK) with a lab-owned key required |
| Destination create or change | `deliveries:configure` + `iam.RequireRecentMfa` (≤ `iam.step_up_max_age_seconds`, 600 s, R-081) | plus approval by a `lab_security_reviewer` who is not the configurer |
| Download | Desktop browser, signed URL TTL 300 s | MFA within `delivery.restricted_reauth_max_age_seconds`, TTL 120 s |
| Mobile download | Disabled by default (L-15) | Disabled |
| Audit | Every signed URL issuance in `platform.audit_log`, mirrored to L-19 | same |
| Isolated (client-hosted) | Not offered before v2 (OI-5) | — |

---

## 3. State machines

### 3.1 Delivery destination (`delivery_destinations.status`)

```mermaid
stateDiagram-v2
  [*] --> pending_verification : ConfigureDestination
  pending_verification --> verified : VerifyDestination [probe write, read, delete ok]
  pending_verification --> failed : VerifyDestination [probe fails]
  failed --> pending_verification : ConfigureDestination [credentials or permissions changed]
  verified --> failed : delivery or periodic reverification fails twice
  verified --> pending_verification : ConfigureDestination [material change]
  verified --> disabled : DisableDestination
  failed --> disabled : DisableDestination
  pending_verification --> disabled : DisableDestination
  disabled --> [*]
```

| From | To | Command or event | Guard | Side effects (writes, events, DR, SLA clock, notifications) |
|---|---|---|---|---|
| — | pending_verification | `ConfigureDestination` | `deliveries:configure`; MFA within 15 min; restricted scope needs security approval before verification | Credentials envelope-encrypted; audit `delivery.destination.configured` (L-19) |
| pending_verification | verified | `VerifyDestination` | `download`, `api`: immediate; buckets: write `_pantheons/verify-<nonce>.txt`, read it back with checksum, delete; `lab_key`: recipient keys parse | `verified_at`; `delivery.destination.verified` → 22 notifies lab engineer |
| pending_verification | failed | `VerifyDestination` | Probe error | `last_verification_error`, fix hint; `delivery.destination.failed` |
| verified | failed | push attempt fails with an auth error, or periodic re-verification fails twice | — | `delivery.destination.failed`; pending batches stay downloadable (L-15 state) |
| verified / failed | pending_verification | `ConfigureDestination` (material change: bucket, role, credentials, keys) | as create | re-verification required before the next push |
| any | disabled | `DisableDestination` | `deliveries:configure`; not the only destination for a batch in `ready` (or the batch falls back to download) | credentials erased; audit |

Changing a destination is not consequential under `00` §12.1 (it does not affect a practitioner), so it writes audit entries (mirrored to L-19), not Decision Records.

### 3.2 Delivery schedule entry (`delivery_schedules.status`)

```mermaid
stateDiagram-v2
  [*] --> planned : PlanScheduleFromSow
  planned --> in_production : project phase production
  in_production --> in_qa : PrepareBatch started for this entry
  in_qa --> in_production : batch cancelled
  in_qa --> delivered : batch delivered
  delivered --> accepted : batch accepted or auto accepted
  delivered --> rework : batch rework requested
  rework --> delivered : replacement batch delivered
  planned --> replaced : newer SOW version signed
  in_production --> replaced : newer SOW version signed
  planned --> cancelled : CancelScheduledDelivery
  in_production --> cancelled : CancelScheduledDelivery
  accepted --> [*]
  replaced --> [*]
  cancelled --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | planned | `PlanScheduleFromSow` (on `labs.sow.signed`) | SOW has a delivery schedule | one row per planned batch |
| planned | in_production | `labs.project.phase_changed` to `production` | — | — |
| in_production | in_qa | `PrepareBatch` | — | `batch_id` set |
| in_qa | in_production | `CancelBatch` | — | `batch_id` cleared |
| in_qa | delivered | `DeliverBatch` | — | — |
| delivered | accepted | `AcceptBatch` / `AutoAcceptBatch` | — | — |
| delivered | rework | `RequestBatchRework` | — | — |
| rework | delivered | replacement `DeliverBatch` | — | `batch_id` = replacement |
| planned / in_production | replaced | `labs.sow.signed` (newer version) | entry has no batch past `ready` | new rows planned; event `delivery.schedule.revised` |
| planned / in_production | cancelled | `CancelScheduledDelivery` | delivery_lead; reason; SOW change or lab agreement recorded | `delivery.schedule.revised` |
| any open | same | `ReviseScheduledDelivery` | delivery_lead; `revised_on` + reason | `delivery.schedule.revised` → 22 notifies lab PM; L-04 shows reason and new date |

A schedule entry is **late** (derived, not a state) when today > coalesce(`revised_on`, `planned_on`) and status ∈ (`planned`, `in_production`, `in_qa`). A late entry without a `revision_reason` is flagged on A-07 and blocks nothing, but LG-DLV-ONTIME counts it late.

### 3.3 Delivery batch (`delivery_batches.status`)

```mermaid
stateDiagram-v2
  [*] --> preparing : PrepareBatch
  preparing --> ready : MarkBatchReady [files hashed, manifest signed, datasheet final-able, every criterion measured, tier rules met]
  preparing --> cancelled : CancelBatch [reason]
  ready --> cancelled : CancelBatch [not yet released]
  ready --> delivered : DeliverBatch [download or api, or all objects pushed and verified]
  delivered --> accepted : AcceptBatch or AutoAcceptBatch
  delivered --> rework_requested : RequestBatchRework [failing criterion or note, items listed]
  rework_requested --> superseded : replacement batch delivered
  accepted --> superseded : SupersedeBatch [reissue]
  cancelled --> [*]
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | preparing | `PrepareBatch` (job from schedule, delivery_lead, or `kind = replacement/correction/reissue`) | Destination `verified`; project phase ∈ (`pilot`, `production`, `winding_down`); no other batch of the project in `preparing` (advisory lock per project) | Workflow `delivery.prepare_batch`; schedule entry → `in_qa`; `delivery.batch.prepared` emitted when content is assembled (16 computes batch agreement) |
| preparing | ready | `MarkBatchReady` (system at end of Workflow, or delivery_lead after a wait) | All `data` files recorded with both hashes; manifest + signature recorded; datasheet draft complete; a `batch_criterion_results` row for every SOW criterion; Restricted: encryption to lab key or SSE-KMS | `ready_at`; content frozen (trigger); `delivery.batch.ready` → 22 notifies delivery lead |
| preparing / ready | cancelled | `CancelBatch` | delivery_lead; reason; not released | storage objects deleted by `app_retention` with receipt; schedule entry back to `in_production`; `delivery.batch.cancelled` |
| ready | delivered | `DeliverBatch` (delivery_lead "Release", or system when the project's SOW allows auto-release) | Download/API: none; bucket: a `succeeded` attempt wrote every object and the manifest last, verified by checksum headers | Datasheet → `final` (same transaction); `delivered_at`; `acceptance_due_at` from the SOW window in business days (26 calendar of the contracting entity); `delivery.batch.delivered` → 22 S-30.1 email and `delivery.ready` webhook with a signed URL; schedule entry → `delivered` |
| delivered | accepted | `AcceptBatch` (`accepted`, `accepted_with_note`) or `AutoAcceptBatch` (job at `acceptance_due_at`, only if `auto_accept_enabled`) | `deliveries:decide`; batch not superseded | `batch_acceptances`; `accepted_at`; `delivery.batch.accepted` → 13 invoice lines; schedule → `accepted` |
| delivered | rework_requested | `RequestBatchRework` | `deliveries:decide`; failing criteria (or basis `other` with note); ≥ 1 item listed or "all items" | `batch_acceptances` + `batch_rework_items`; `delivery.batch.rework_requested` → 16 opens rework through Referees (paid, C1), 13 records zero-cost rework, 22 notifies delivery lead |
| rework_requested | superseded | replacement batch `DeliverBatch` | replacement `supersedes_batch_id` = this | `superseded_by_batch_id`; `delivery.batch.superseded`; old files kept until retention |
| accepted | superseded | `SupersedeBatch` (kind `reissue`) | delivery_lead; reason (lab lost its key, schema migration requested by the lab) | replacement batch with identical item set; `delivery.batch.superseded` |

Content deletion at retention is a separate fact (`files_deleted_at`), not a status: an `accepted` batch stays `accepted` with "content deleted on …" (`00` §8.3).

### 3.4 Datasheet (`datasheets.status`)

```mermaid
stateDiagram-v2
  [*] --> draft : GenerateDatasheet during preparation
  draft --> draft : GenerateDatasheet [regenerate while preparing]
  draft --> final : DeliverBatch / render files, hash into manifest
  final --> superseded : CorrectDatasheet [factual error] or batch superseded
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | draft | `GenerateDatasheet` | batch `preparing` | sections marked "Final at delivery" on L-16 |
| draft | draft | `GenerateDatasheet` | batch `preparing` | new `version_no` (drafts are cheap rows; the old draft is superseded silently) |
| draft | final | `DeliverBatch` | the draft's `content_sha256` equals the one in the signed manifest | JSON, MD (and PDF when it renders) stored; `delivery.datasheet.generated` |
| final | superseded | `CorrectDatasheet` (delivery_lead + qa_lead, reason) or batch superseded | content of the batch unchanged | new `final` version with `supersedes_datasheet_id`; a `datasheet_correction` notice to the lab via 22; manifest is not re-signed (the original remains the delivered record); L-16 shows the correction banner |

### 3.5 Export schema (`export_schemas.status`)

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> published : PublishExportSchema [PII lint passes, two approvers]
  published --> deprecated : DeprecateExportSchema [sunset date set]
  deprecated --> retired : sunset date reached [no destination pinned]
  retired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| draft | published | `PublishExportSchema` | `pii_lint_passed`; delivery_lead + security_admin | immutable; docs updated |
| published | deprecated | `DeprecateExportSchema` | newer major published; `sunset_on` ≥ now + `delivery.schema_deprecation_min_days` | 22 notifies engineers of pinned destinations |
| deprecated | retired | job on `sunset_on` | no `verified` destination pins it | if any still pins it, retirement waits and A-07 is flagged; we never switch a lab's schema silently |

### 3.6 Delivery attempt (`delivery_attempts.status`)

```mermaid
stateDiagram-v2
  [*] --> running : DeliverBatch or RetryDelivery
  running --> succeeded : all objects written, checksums confirmed, manifest written last
  running --> failed : provider error or timeout
  failed --> [*]
  succeeded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | running | `DeliverBatch` / `RetryDelivery` (job or "Retry" on L-15) | destination `verified` | Workflow `delivery.push_to_destination` |
| running | succeeded | Workflow completion | every `data` and datasheet object PUT with `x-amz-checksum-sha256` (or GCS/Azure MD5 + our SHA-256 metadata) accepted; manifest and signature PUT last | batch → `delivered` (§3.3) |
| running | failed | provider error | — | sanitised message + fix hint; `next_retry_at` (exponential); after `delivery.attempt_max_retries` the destination → `failed` and 22 notifies; the batch stays `ready` and downloadable |

---

## 4. Key workflows

### 4.1 Configure and verify a destination

```mermaid
sequenceDiagram
  participant LE as Lab engineer L-15
  participant SR as Lab security reviewer
  participant DLV as DLV
  participant IAM as IAM
  participant JOB as Job runner
  participant BK as Lab bucket
  participant OB as Outbox
  LE->>DLV: ConfigureDestination kind s3, role ARN, prefix, format, schema, encryption
  DLV->>IAM: CheckPermission deliveries:configure, MFA recency
  alt project tier restricted
    DLV-->>LE: saved, awaiting security approval
    SR->>DLV: ApproveDestination
  end
  DLV->>OB: destination configured, audit to L-19
  OB->>JOB: VerifyDestination
  JOB->>BK: AssumeRole with external ID, PUT verify object with SHA-256 checksum
  JOB->>BK: GET and DELETE verify object
  alt probe ok
    JOB->>DLV: verified
    DLV->>OB: delivery.destination.verified
  else AccessDenied or NoSuchBucket
    JOB->>DLV: failed with sanitised message and fix hint
    DLV->>OB: delivery.destination.failed
  end
```

1. `ConfigureDestination` validates by kind, encrypts any secret (GCS HMAC secret, Azure SAS URL) in the Worker with WebCrypto (fresh AES-256-GCM DEK wrapped with AES-KW under the current `KEK_SECRETS_V<n>`, no cloud KMS, `35` R-077) before the transaction, and never echoes it back (column privilege). Step-up is `iam.RequireRecentMfa` within `iam.step_up_max_age_seconds` (R-081).
2. S3 (v1) uses role assumption: our AWS principal (one IAM user in a free AWS account allowed only `sts:AssumeRole` with an external id, keys in Doppler; on the `02` §7 phase-2 checklist) calls STS `AssumeRole` with the lab's role ARN and our generated `s3_external_id` on every attempt; no long-lived lab secret is stored. MVP delivery is download only (`35` R-154; Q-21.8 resolved).
3. Verification runs outside any database transaction (no external calls inside transactions, `00` §10), then records the result through a command.
4. Restricted tier: the destination cannot verify until a `lab_security_reviewer` other than the configurer approves (`ApproveDestination`).

### 4.2 Plan the schedule from the SOW

```mermaid
flowchart TB
  E["labs.sow.signed"] --> Q["labs.GetSow: delivery schedule, acceptance criteria,<br/>acceptance window, auto-accept, retention date"]
  Q --> V{"Earlier schedule rows<br/>for this project?"}
  V -->|"no"| P["Insert planned rows"]
  V -->|"yes"| R["Rows without a released batch become replaced<br/>insert new planned rows<br/>rows with released batches stay"]
  P --> EV["Outbox delivery.schedule.revised"]
  R --> EV
  EV --> C["22 notifies lab PM if dates moved"]
```

The SOW is the only source of planned dates and criteria; delivery leads revise a date only with a reason (`ReviseScheduledDelivery`), which L-04 shows next to the batch ("Late batches show the reason and the new date, never just red").

### 4.3 Prepare a batch

```mermaid
sequenceDiagram
  participant SCH as Scheduler or delivery lead
  participant DLV as DLV
  participant WF as "PrepareBatchWorkflow"
  participant QUA as QUA queries
  participant WRK as WRK GetItemContent
  participant PRF as PRF pseudonyms and mix
  participant STO as Supabase Storage deliveries
  participant OB as Outbox
  SCH->>DLV: PrepareBatch project, schedule entry
  DLV->>DLV: lock project, insert batch preparing, cutoff_at
  DLV->>OB: start Workflow
  WF->>QUA: ListDeliverableVerdicts project, cutoff, not yet delivered
  WF->>WRK: item status and content refs, attestation counts
  WF->>DLV: record exclusions with reasons
  loop each shard up to max_file_bytes
    WF->>WRK: GetItemContent for rows
    WF->>PRF: per-tenant pseudonyms for contributors
    WF->>WF: build canonical rows, row hashes, encode JSONL or Parquet
    WF->>WF: encrypt with age to lab recipients when lab_key
    WF->>STO: upload object, upsert false
    WF->>DLV: insert delivery_files and batch_items
  end
  WF->>DLV: emit delivery.batch.prepared
  DLV->>OB: delivery.batch.prepared
  OB->>QUA: compute batch-scope agreement
  QUA-->>WF: quality.agreement.computed scope batch
  alt no agreement within agreement_wait_minutes
    WF->>DLV: stays preparing, DELIVERY.AGREEMENT_PENDING, alert QA lead
  end
  WF->>DLV: RecordCriterionResults from SOW criteria
  WF->>DLV: GenerateDatasheet draft
  WF->>WF: build MANIFEST.json, SHA256SUMS, sign Ed25519
  WF->>STO: upload manifest and signature
  WF->>DLV: MarkBatchReady
  DLV->>OB: delivery.batch.ready
```

1. Selection: `quality.ListDeliverableVerdicts(project_id, cutoff_at)` (16's public query, `35` R-041) returns final item verdicts not yet delivered at their current version, and verdict versions newer than a delivered one (→ `correction` rows). Items whose verdict was withdrawn after delivery (authenticity finding) produce `retraction` rows.
2. Exclusions (each recorded with a reason, never silent): `authenticity_confirmed`, `quality_hold` (S-30.2 "affected items held from delivery"), `content_deleted`, `item_withdrawn`, `manual` (delivery_lead with note).
3. Rows follow the export schema pinned on the destination; every row is validated against its JSON Schema before encoding; a validation failure is a `DELIVERY.SCHEMA_VALIDATION_FAILED` stop with the item IDs, never a skipped row.
4. Sharding keeps each object ≤ `delivery.max_file_bytes` (Workers 128 MB memory, Supabase upload limit). Parquet encoding runs in a Workflow step through a WASM Parquet writer **[assumption: spike in phase 2; fall back to JSONL only]**.
5. Encryption (`lab_key`): age v1 format, X25519 recipients from the destination, streaming in 64 KiB chunks; the file key is discarded after writing, so we cannot decrypt delivered objects afterwards. A lost lab key is handled by a `reissue` batch rebuilt from source (§4.7).
6. Agreement for the batch scope is computed by 16 (`ComputeAgreement`) after `delivery.batch.prepared`; the Workflow waits for `quality.agreement.computed` with `scope = batch` and this `batch_id`.
7. Every SOW criterion gets a measured value (fail closed, AP11): a criterion that cannot be measured keeps the batch in `preparing`.
8. The manifest is canonical JSON (sorted keys); the signature uses 26's `ArtifactSigner.sign('artifact', canonicalPayload)`, which returns `{key_ref, signature}` from the single registry `platform.signing_keys` (purpose `artifact`; `35` R-079, ADR-0018); the batch stores `signing_key_ref`. Public keys are on L-20 and at `/.well-known/pantheons-signing-keys.json` with their `purpose`. If an `artifact` key is marked compromised, 21 re-signs the manifests of batches still within retention (§5.4).

Failure paths: a Workflow step failure retries with backoff; a persistent failure leaves the batch `preparing` with `preparation_error_code`, visible on L-15 as "Preparing: expected by …" and on A-07; the delivery lead can `CancelBatch` (objects deleted with a receipt) and start again.

### 4.4 Datasheet generation

Sections follow L-16 exactly; each has a named source query and privacy rule.

| L-16 section | Content | Source (query) | Privacy rule |
|---|---|---|---|
| 1 Header | Batch ref, project, date, items, checksum, status, Standard versions | this module | — |
| 2 Summary | Items; practitioners (n); Referees (n); agreement coefficient (α) with CI vs ceiling (label per `35` R-013); reference accuracy (n) | this module; `quality.GetAgreementSnapshot(scope batch)`; `quality.GetGoldAccuracy(batch)` | n of practitioners shown only if ≥ `ledger.project_min_n`, else "fewer than k" |
| 3 Who | Credential mix (type, verification method, count), years-in-practice distribution, languages, practice-setting mix | `profile.GetCredentialMix(pseudonym set)` (11's public query, `35` R-070) | aggregates only; cells < k merged into "Other"; no individual rows |
| 4 How | Standard version + hash, workflow version (review depth, dual-authoring share), brief types, tooling (workspace release, AI assistance permitted by the Standard), calibration rounds held | `labs.GetStandardVersion`, `labs.GetWorkflowVersion`, `quality.GetCalibrationSummary(project, period)` | — |
| 5 Quality | Agreement by criterion, reference accuracy, rework rate, challenge outcomes, known limitations (text by QA lead) | `quality.GetAgreementSnapshot` (criterion scope), `quality.GetChallengeSummary(items)` | rates with n; limitations text reviewed for banned words |
| 6 Authenticity | Policy applied, per-item attestations (count / total), flags raised / reviewed / confirmed, actions taken | `work.CountAttestations(items)`, `quality.GetAuthenticitySummary(items)`, exclusions | counts only |
| 7 Provenance and rights | IP warranty in force, content sources (lab-provided / practitioner-authored / licensed with licence IDs), consent basis, no-resale clause, retention and deletion date | `labs.GetSow` (clauses), `content.GetLegalDocument` (practitioner agreement version) | — |
| 8 Labour terms | Classification basis (per C20 opinion), pay basis (Whole-Time Pay, C1), notice terms (C2), Work log policy (C9) | `labs.GetEngagementTerms`, `pay.GetPublicPaySheet` (method version), `content.GetLegalDocument` | statements of terms only; gated copy follows 25's claimability (a commitment not live renders its pre-live wording) |
| 9 Files | Manifest table (file, rows, schema, checksum) | `delivery_files` | — |

The datasheet JSON is the canonical artefact; Markdown, PDF (tagged, through the shared `PdfRenderer` port) and the L-16 HTML render from it, so the four formats cannot drift. Every figure inside it carries a `definition_ref` (`35` R-030, the amended X11 "every published figure resolves to a Ledger metric definition version, a published benchmark result row, or an export-schema datasheet field definition"): `ledger:<LG-key>@v<n>` where a Ledger definition exists (for example `LG-IAA`), otherwise `export_schema:<version>#datasheet.<field_key>` from `export_schemas.datasheet_field_definitions`. Operational figures about practitioners, pay and quality still come only from the Ledger.

### 4.5 Release and deliver

```mermaid
sequenceDiagram
  participant DL as Delivery lead A-07
  participant DLV as DLV
  participant WF as "PushToDestinationWorkflow"
  participant STO as Supabase Storage
  participant BK as Lab bucket
  participant OB as Outbox
  participant COM as COM
  DL->>DLV: DeliverBatch batch
  alt destination download or api
    rect rgb(235,235,235)
      note over DLV,OB: one transaction
      DLV->>DLV: status delivered, datasheet final, acceptance_due_at
      DLV->>OB: delivery.batch.delivered
    end
  else destination bucket
    DLV->>WF: start attempt
    loop each object, manifest last
      WF->>STO: stream object
      WF->>BK: PUT with SHA-256 checksum header and SSE-KMS header
    end
    alt all objects accepted
      WF->>DLV: attempt succeeded
      DLV->>DLV: status delivered, datasheet final
      DLV->>OB: delivery.batch.delivered
    else provider error
      WF->>DLV: attempt failed, next_retry_at
      DLV-->>DL: L-15 shows provider message, fix and Retry, batch downloadable
    end
  end
  OB->>COM: delivery.batch.delivered, S-30.1 email and delivery.ready webhook with short-lived signed URL
```

Lab email S-30.1 and the `delivery.ready` webhook fire on `delivery.batch.delivered`, because the signed download exists only after `DeliverBatch`; `delivery.batch.ready` notifies the delivery lead only (`staff.batch_ready`, `35` R-055). Writing the manifest last means a lab pipeline that triggers on `MANIFEST.json` never sees a partial batch. Retries resume by skipping objects whose checksum already matches (HEAD), so a retry is idempotent.

### 4.6 Lab download (browser or API)

```mermaid
sequenceDiagram
  participant LU as Lab user or API key
  participant DLV as DLV RequestBatchDownload
  participant IAM as IAM
  participant PLT as PLT IssueSignedUrl and RecordAudit
  participant STO as Supabase Storage
  LU->>DLV: download file path for batch
  DLV->>IAM: deliveries:export, or API scope deliveries:read, IP allowlist
  DLV->>DLV: batch status delivered or later, not past retention_until
  DLV->>DLV: tier checks: desktop, MFA recency for restricted
  alt any check fails
    DLV-->>LU: 403 with cause and fix, or 404 for another tenant
  else ok
    DLV->>PLT: IssueSignedUrl ttl by tier
    DLV->>PLT: RecordAudit download, mirrored to L-19
    DLV-->>LU: 302 to signed URL
    LU->>STO: GET object
  end
```

Lab API (v1, L-17), JSON `snake_case`, typed IDs, RFC 9457 errors (`00` §10):

| Route | Purpose | Scope |
|---|---|---|
| `GET /api/v1/delivery-batches?project_id=prj_…&status=delivered` | list batches (cursor pagination) | `deliveries:read` |
| `GET /api/v1/delivery-batches/bat_…` | batch metadata, criteria, checksums | `deliveries:read` |
| `GET /api/v1/delivery-batches/bat_…/files` | manifest rows | `deliveries:read` |
| `GET /api/v1/delivery-batches/bat_…/files/{path_in_batch}` | 302 to signed URL | `deliveries:read` |
| `GET /api/v1/delivery-batches/bat_…/datasheet` | datasheet JSON | `deliveries:read` |
| `POST /api/v1/delivery-batches/bat_…/acceptance` | accept or request rework (`Idempotency-Key` required) | `deliveries:read` + key flag `can_decide` **[assumption: labs may automate acceptance; Q-21.10]** |

Cross-tenant requests return 404 (`00` §11).

### 4.7 Acceptance, rework and auto-acceptance

```mermaid
sequenceDiagram
  participant LU as Lab PM or engineer L-15
  participant DLV as DLV
  participant OB as Outbox
  participant LAB as LAB billing
  participant QUA as QUA
  participant COM as COM
  participant SCH as Scheduler
  LU->>DLV: GetBatch criteria with measured values
  alt accept
    LU->>DLV: AcceptBatch decision accepted or accepted_with_note
    DLV->>OB: delivery.batch.accepted
    OB->>LAB: invoice lines for accepted items
  else request rework
    LU->>DLV: RequestBatchRework failing criteria, items, note
    DLV->>OB: delivery.batch.rework_requested
    OB->>QUA: onBatchReworkRequested, RaiseLabIssue per failing criterion, paid
    OB->>LAB: zero-cost rework record
    QUA-->>DLV: new item verdicts finalised
    DLV->>DLV: PrepareBatch kind replacement, supersedes old batch
  end
  SCH->>DLV: AutoAcceptBatch at acceptance_due_at
  alt SOW allows auto-acceptance and still delivered
    DLV->>OB: delivery.batch.accepted decision auto_accepted
  else SOW silent
    DLV->>COM: reminder only, batch stays delivered
  end
```

Rules:
1. Acceptance is the lab's decision about data, not about people: rework comments go to 16, which routes them through Referees as lab issues (AP12); no lab-facing control names or messages a practitioner.
2. Rework never reverses practitioner pay (X3): 17 does not consume delivery events at all; 16's `onBatchReworkRequested` raises one lab issue per failing SOW criterion with item links, and Referee rework follows the normal lab-issue path as new paid briefs or reviews in 15/16 (C1; `35` R-041). 13 records the zero-cost rework for L-22 and, on `delivery.batch.superseded`, an invoice adjustment line.
3. A replacement batch carries `diff_summary` and the same schedule entry; the old batch becomes `superseded` only when the replacement is `delivered`.
4. Reminders go out `delivery.acceptance_reminder_business_days` before `acceptance_due_at` (S-30, L-01 "Needs your decision").

### 4.8 Corrections, retractions and supersession after delivery

```mermaid
flowchart TB
  A["quality.item.finalised with a newer version<br/>for an item already delivered"] --> B["Mark item pending correction<br/>derived from batch_items"]
  F["quality.investigation.finding_recorded confirmed<br/>for a delivered item"] --> C["Mark item pending retraction"]
  B --> D{"Next regular batch<br/>within the SOW window?"}
  C --> D
  D -->|"yes"| E["Include correction or retraction rows<br/>in the next batch"]
  D -->|"no, project winding down or complete"| G["PrepareBatch kind correction"]
  E --> H["Datasheet lists corrections and retractions"]
  G --> H
  H --> I["Lab notified via S-30 with counts"]
  J["Lab lost decryption key or asks for a schema migration"] --> K["SupersedeBatch kind reissue<br/>rebuild from source, same item set"]
```

Accepted batches are never edited. A challenge overturned after delivery (16, C10) or a confirmed authenticity finding produces forward-moving correction or retraction rows that reference the original row hash, so a lab's pipeline can apply them deterministically.

### 4.9 Retention expiry and deletion certificate

```mermaid
sequenceDiagram
  participant SCH as Scheduler
  participant DLV as DLV ExpireBatchDownloads
  participant PLT as PLT ExecuteRetention
  participant STO as Supabase Storage
  participant OB as Outbox
  SCH->>DLV: daily, batches with retention_until before today and files present
  DLV->>DLV: refuse new signed URLs from retention_until
  DLV->>PLT: IsUnderLegalHold project and object scope
  DLV->>PLT: ExecuteRetention category delivery_content
  PLT->>STO: delete objects for batch
  PLT-->>DLV: deletion receipt id, object count
  DLV->>DLV: files_deleted_at, deletion_receipt_id
  DLV->>OB: delivery.batch.content_deleted
  OB->>PLT: tenant security profile lists certificate for L-20
```

Metadata (batch row, manifest rows, hashes, datasheet, acceptance) is kept as the provenance record; item content and data files are gone. Retention category `delivery_content` (renamed from `tenant_delivery_content`, `35` R-121); a legal hold on the project or object defers deletion with a `held` receipt. The deletion receipt is the "deletion certificate" linked from L-15 and L-20 (C16, `00` §8.3): a receipt page rendered from `platform.deletion_receipts`, signed with `ArtifactSigner`, downloadable as PDF (`35` R-165; Q-21.12 resolved).

---

## 5. Commands, queries, events

### 5.1 Commands

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `delivery.ConfigureDestination` | lab_admin, lab_engineer | kind, scope, bucket fields, format, export schema, encryption mode, keys | `deliveries:configure`; `iam.RequireRecentMfa` within `iam.step_up_max_age_seconds` (600 s, `35` R-081); schema `published`; key format; kinds other than `download` behind v1 flags (R-154) | destination `pending_verification`; audit (L-19) | `DELIVERY.INVALID_DESTINATION`, `DELIVERY.SCHEMA_NOT_PUBLISHED`, `DELIVERY.MFA_REQUIRED` | idempotency key | L-15, L-17 |
| `delivery.ApproveDestination` | lab_security_reviewer | destinationId | Restricted scope; approver ≠ configurer | approval recorded; verification enqueued | `DELIVERY.SAME_PERSON` | state check | L-15 |
| `delivery.VerifyDestination` | system | destinationId | — | `verified` or `failed`; events | — | (destination, lock_version) | L-15 |
| `delivery.DisableDestination` | lab_admin, lab_engineer | destinationId | No `ready` batch depends on it without fallback | `disabled`; credentials erased | `DELIVERY.DESTINATION_IN_USE` | state check | L-15 |
| `delivery.PublishExportSchema` / `DeprecateExportSchema` | delivery_lead + security_admin | schema fields / sunset date | PII lint; two-person | §3.5 | `DELIVERY.SCHEMA_PII_FIELD` | state check | docs, L-15 |
| `delivery.PlanScheduleFromSow` | system | sowVersionId | SOW signed | schedule rows; `delivery.schedule.revised` | — | (project, sow_version) | L-04 |
| `delivery.ReviseScheduledDelivery` | delivery_lead | entryId, revised_on, reason | open entry | revised; `delivery.schedule.revised` | `DELIVERY.REASON_REQUIRED` | lock_version | A-07, L-04 |
| `delivery.CancelScheduledDelivery` | delivery_lead | entryId, reason | no released batch | `cancelled`; event | — | state check | A-07 |
| `delivery.PrepareBatch` | system, delivery_lead | projectId, scheduleId?, kind, supersedesBatchId? | destination verified; phase allows; one preparing batch per project | batch `preparing`; Workflow; `delivery.batch.prepared` | `DELIVERY.DESTINATION_NOT_VERIFIED`, `DELIVERY.PREPARATION_IN_PROGRESS`, `DELIVERY.NOTHING_TO_DELIVER` | (project, schedule entry, kind) | A-07 |
| `delivery.ExcludeItemFromBatch` | delivery_lead | batchId, itemId, note | batch `preparing` | exclusion row | — | UK (batch, item) | A-07 |
| `delivery.RecordCriterionResults` | system | batchId, results | SOW criteria loaded | rows | `DELIVERY.CRITERION_UNMEASURABLE` | UK (batch, criterion) | — |
| `delivery.GenerateDatasheet` | system, delivery_lead | batchId | `preparing` | draft version; | `DELIVERY.DATASHEET_SOURCE_UNAVAILABLE` | (batch, content hash) | L-16 |
| `delivery.MarkBatchReady` | system, delivery_lead | batchId | §3.3 guards | `ready`; `delivery.batch.ready` | `DELIVERY.MANIFEST_UNSIGNED`, `DELIVERY.CRITERIA_INCOMPLETE`, `DELIVERY.RESTRICTED_REQUIRES_LAB_KEY` | state check | A-07 |
| `delivery.CancelBatch` | delivery_lead | batchId, reason | not released | `cancelled`; retention delete; `delivery.batch.cancelled` | `DELIVERY.ALREADY_RELEASED` | state check | A-07 |
| `delivery.DeliverBatch` | delivery_lead; system when SOW auto-release | batchId | `ready`; destination verified | download/API: `delivered`; bucket: attempt then `delivered`; datasheet `final`; `delivery.batch.delivered`, `delivery.datasheet.generated` | `DELIVERY.DESTINATION_FAILED` | state check | A-07, L-15 |
| `delivery.RetryDelivery` | system, lab_engineer, delivery_lead | batchId | last attempt `failed` | new attempt | — | (batch, attempt_no) | L-15 |
| `delivery.RequestBatchDownload` | lab roles with `deliveries:export`; API key `deliveries:read` | batchId, path | §4.6 | signed URL; audit | `DELIVERY.RETENTION_EXPIRED`, `DELIVERY.MOBILE_DOWNLOAD_DISABLED`, `DELIVERY.REAUTH_REQUIRED` | none (read-like; audited) | L-15, L-16 |
| `delivery.AcceptBatch` | lab_admin, lab_project_manager, lab_engineer | batchId, decision, note? | `delivered`; `deliveries:decide` | acceptance; `accepted`; `delivery.batch.accepted` | `DELIVERY.NOT_DELIVERED`, `DELIVERY.ALREADY_DECIDED` | UK (batch) | L-15, L-01 |
| `delivery.RequestBatchRework` | lab_admin, lab_project_manager, lab_engineer | batchId, criteria, items, note | `delivered`; items in batch | `rework_requested`; rework items; `delivery.batch.rework_requested` | `DELIVERY.REWORK_BASIS_REQUIRED` | UK (batch) | L-15 |
| `delivery.AutoAcceptBatch` | system | batchId | `delivered`, due passed, `auto_accept_enabled` | `accepted` (`auto_accepted`) | — | UK (batch) | — |
| `delivery.SupersedeBatch` | delivery_lead | batchId, kind reissue, reason | `accepted` or `delivered` | replacement prepared; on delivery old → `superseded`; `delivery.batch.superseded` | — | state check | A-07 |
| `delivery.CorrectDatasheet` | delivery_lead + qa_lead | batchId, corrected sections, reason | final datasheet exists | new final version; notice | `DELIVERY.SAME_PERSON` | state check | L-16 |
| `delivery.ExpireBatchDownloads` | system | date | `retention_until < today` | files deleted; receipt; `delivery.batch.content_deleted` | — | (batch) | L-15, L-20 |

None of these commands is consequential under `00` §12.1 (none changes a practitioner's access, money, level, record, terms or notice), so they write `platform.audit_log` entries (mirrored to the tenant's L-19 view) rather than Decision Records. The exception is indirect: rework handled by 16 may lead to Referee decisions, which 16 records.

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `delivery.ListDeliveries` | L-15; A-07 "Deliveries" tab for delivery leads (staff scoped, `35` R-160) | settings strip (destination, format, schema, notifications), batches table (ref, date, items, brief types, Standard versions, quality mini-summary, status, checksum, size, actions), cumulative panel (items delivered vs SOW total, next batch ETA; on-time rate via `ledger.GetLedgerFigure`) | `deliveries:read` on tenant/project | L-15 |
| `delivery.GetBatch` | L-16, L-15 modal, API | batch header, criteria results, files, exclusions summary, supersession links, attempts (last), datasheet status | `deliveries:read` | L-15, L-16 |
| `delivery.GetDatasheet` | L-16, API | datasheet content (current final or draft), formats available | `deliveries:read` | L-16 |
| `delivery.GetDeliverySchedule` | L-04, A-07 | schedule rows with derived status, late flag, reason, revised date | `projects:read` (lab) or `deliveries:read` (staff scoped) | L-04, A-07 |
| `delivery.GetNextDeliveries` | L-01 | per project: next delivery date and status; batches awaiting acceptance with due dates | tenant | L-01 |
| `delivery.ListDestinations` | L-15, L-17 | destinations with status, fingerprints, last success, errors | `deliveries:read` | L-15, L-17 |
| `delivery.GetBatchItemIds` | 16 (agreement, L-11/L-13 batch filter) | item IDs and verdict versions for a batch | system or tenant `content:read` | L-11, L-13 |
| `delivery.GetDeliveryControlRoom` | A-07 | batches by status, preparing errors, late entries without reasons, failed destinations | staff `deliveries:read` scoped | A-07 ("Deliveries" tab, `35` R-160) |
| `delivery.ListDeletionCertificates` | L-20 (via 26 tenant security) | batches with `files_deleted_at`, receipt IDs and certificate links (signed receipt pages, R-165) | tenant `security:read` | L-20 |

### 5.3 Events published

**Consumers columns follow `35` R-032 to R-035:** the consumer's §5.4 (`subscribers.ts`) is normative and this column is informational, regenerated from the subscriber registries; links with no handler in the consumer were struck and handlers the consumer runs were added. "(20)" means 20 reads `delivery.rv_batch_timeliness` and does not subscribe (R-033). "22" means a notification type in 22's catalogue lists the event (R-034). A-07 reads `GetDeliveryControlRoom`, not events.

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `delivery.batch.prepared` | 1 | content assembled (before agreement) | `batch_id`, `project_id`, `item_count`, `kind` | 16 (batch-scope agreement, `35` R-041) |
| `delivery.batch.ready` | 1 | `MarkBatchReady` | `batch_id`, `project_id`, `manifest_sha256` | 22 (`staff.batch_ready` to the delivery lead only, R-055) |
| `delivery.batch.delivered` | 1 | `DeliverBatch` completes | `batch_id`, `project_id`, `ref`, `item_count`, `schema_version`, `standard_version_ids`, `manifest_sha256`, `acceptance_due_at` | 22 (S-30.1 lab email and outbound `delivery.ready` webhook with signed URL, R-055), (20) `delivery.rv_batch_timeliness` |
| `delivery.batch.accepted` | 1 | accept or auto-accept | `batch_id`, `decision`, `item_count`, `accepted_at` | 13 (invoice lines for items and batches, R-094), 22 (resolves the S-30.1 acceptance item; `lab.batch_auto_accepted` when `decision = auto_accepted`, v1), (20) `delivery.rv_batch_timeliness` |
| `delivery.batch.rework_requested` | 1 | `RequestBatchRework` | `batch_id`, `failing_criterion_keys`, `affected_item_count` | 16 (`onBatchReworkRequested` → `RaiseLabIssue` per failing criterion, R-041), 13 (zero-cost rework record for L-22, R-041), 22 (`staff.batch_rework_requested` to the delivery lead; resolves the S-30.1 item; no lab-side notice), (20) `delivery.rv_batch_timeliness` |
| `delivery.batch.superseded` | 1 | replacement delivered or reissue | `batch_id`, `superseded_by_batch_id`, `kind`, `diff_summary` counts | 13 (invoice adjustment line, R-041), 22 (resolves the old batch's S-30.1 item; no separate notice) |
| `delivery.batch.cancelled` | 1 | `CancelBatch` | `batch_id`, `reason_code` | audit/analytics only |
| `delivery.batch.content_deleted` | 1 | `ExpireBatchDownloads` | `batch_id`, `deletion_receipt_id`, `object_count` | 26 (deletion certificate on the tenant security profile, L-20, R-025), 22 (`lab.batch_content_deleted`) |
| `delivery.datasheet.generated` | 1 | datasheet becomes `final` or corrected | `batch_id`, `datasheet_id`, `version_no`, `content_sha256` | 22 (`lab.datasheet_corrected`, corrections only) |
| `delivery.destination.verified` | 1 | verification passes | `destination_id`, `kind` | audit/analytics only (L-15 reads the status; no lab notice, see note) |
| `delivery.destination.failed` | 1 | verification or push fails persistently | `destination_id`, `provider_error_code` | 22 (`lab.delivery_destination_failed` to lab engineers) |
| `delivery.schedule.revised` | 1 | schedule planned, revised, replaced or cancelled | `project_id`, `entry_ids`, `change` | 22 (`lab.delivery_schedule_changed` to the lab PM when dates move) |

Struck per R-032 (no handler in the consumer): 13 from `delivery.batch.delivered` (L-01 refreshes through `GetNextDeliveries`; usage comes from `.accepted`) and from `delivery.schedule.revised` (A-07 obligations timeline is a query); 22 from `delivery.batch.accepted`, `.rework_requested`, `.superseded` and `delivery.destination.verified` (no notification type). **Integration round 2 decided per event:** `.accepted` resolves the S-30.1 acceptance item and sends `lab.batch_auto_accepted` only when `decision = auto_accepted` (the lab did not act; v1); `.rework_requested` alerts the delivery lead (`staff.batch_rework_requested`) but sends no lab notice, because the lab requested it and L-15/L-16 show it; `.superseded` sends no notice, because the replacement batch's `delivery.batch.delivered` sends S-30.1 naming the batch it replaces; `delivery.destination.verified` sends no notice, because a lab admin approved the destination (`ApproveDestination`) and L-15 and L-19 show the result, while failures notify (`lab.delivery_destination_failed`). The types for `.content_deleted`, `.datasheet.generated`, `.destination.failed` and `.schedule.revised` are in `22` §2.2 ("Catalogue additions, integration round 2").

Events added to the `03` list: `delivery.batch.cancelled`, `delivery.batch.content_deleted`, `delivery.schedule.revised` (Q-21.6, resolved by `35` R-024: `31` §3 is the registry).

### 5.4 Events consumed

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `labs.sow.signed` | 13 | `planScheduleFromSow` | Schedule rows, acceptance and retention settings | retry; dead-letter alert to delivery lead |
| `labs.project.phase_changed` | 13 | `onPhaseChanged` | `production`: planned → in_production; `winding_down`: prompt final and correction batches; `complete`: confirm `retention_until` | retry |
| `quality.item.finalised` | 16 | `onItemFinalised` | If the item was delivered at an older version, mark pending correction; if the project uses size-triggered batches and the threshold is reached, enqueue `PrepareBatch` | idempotent by (item, version) |
| `quality.agreement.computed` | 16 | `onAgreementComputed` | `scope = batch` → resume the waiting `PrepareBatchWorkflow` | late event after timeout → preparation can be resumed by the delivery lead |
| `quality.investigation.finding_recorded` | 16 | `onFindingRecorded` | Confirmed finding on a delivered item → pending retraction (`35` R-041) | retry |
| `platform.signing_key.compromised` | 26 | `onArtifactKeyCompromised` | Only when `purpose = 'artifact'`: re-sign the manifests of batches still within `retention_until` with the new active key (`ArtifactSigner`), record the new signature as an appended `delivery_files` row (`MANIFEST.json.<key_ref>.sig`; the original signature and `signing_key_ref` stay as history), the lab is told through RB-14's tenant incident notice (`platform.tenant_incident_notice` on `platform.incident.updated`, `35` R-064, R-079) | retry; dead letter pages `security_admin` |

---

## 6. Permissions and RLS policies

### 6.1 Role × action matrix

Permissions introduced: `deliveries:read` (metadata, datasheets), `deliveries:export` (download content), `deliveries:configure` (destinations), `deliveries:decide` (accept, rework), `deliveries:write` (staff preparation and release), `export_schemas:approve` (staff).

| Action | lab_admin | lab_project_manager | lab_engineer | lab_researcher | lab_security_reviewer | lab_finance | lab_auditor (v1) | lab_guest | API key `deliveries:read` | delivery_lead | qa_lead | security_admin | support_agent | system |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ConfigureDestination, DisableDestination | ✓ | — | ✓ | — | — | — | — | — | — | — | — | — | — | — |
| ApproveDestination (restricted) | — | — | — | — | ✓ (≠ configurer) | — | — | — | — | — | — | — | — | — |
| VerifyDestination, PlanScheduleFromSow, AutoAcceptBatch, ExpireBatchDownloads | — | — | — | — | — | — | — | — | — | — | — | — | — | ✓ |
| Publish/Deprecate ExportSchema | — | — | — | — | — | — | — | — | — | 2p | — | 2p | — | — |
| Revise/Cancel scheduled delivery | — | — | — | — | — | — | — | — | — | scoped | — | — | — | — |
| PrepareBatch, ExcludeItemFromBatch, MarkBatchReady, CancelBatch, DeliverBatch, SupersedeBatch | — | — | — | — | — | — | — | — | — | scoped | — | — | — | ✓ (prepare, ready) |
| CorrectDatasheet | — | — | — | — | — | — | — | — | — | 2p scoped | 2p scoped | — | — | — |
| RetryDelivery | ✓ | — | ✓ | — | — | — | — | — | — | scoped | — | — | — | ✓ |
| RequestBatchDownload | ✓ | ✓ | ✓ | ✓ | — | — | — (metadata and datasheet only) | project-scoped if granted `deliveries:export` | ✓ | — (staff never download client deliveries; break-glass only, A-29) | — | — | — | — |
| AcceptBatch, RequestBatchRework | ✓ | ✓ | ✓ | — | — | — | — | — | v1 with `can_decide` | — | — | — | — | — |
| ListDeliveries, GetBatch, GetDatasheet | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (metadata) | ✓ | project-scoped | ✓ | scoped | scoped | scoped (destinations) | scoped read (ticket context) | ✓ |
| GetDeliverySchedule | ✓ | ✓ | ✓ | ✓ | — | ✓ | ✓ | project-scoped | — | scoped | scoped | — | — | ✓ |

`scoped`: staff grant whose client scope includes the tenant. `2p`: two different people from the listed roles.

### 6.2 RLS policies

Every table: `enable` + `force row level security`; writer role `writer_delivery`; append-only tables carry `<table>__append_only` triggers.

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| delivery_destinations | `delivery_destinations__select__tenant` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'deliveries:read'))` (column `credential_ciphertext` not granted to `authenticated`) |
| delivery_destinations | `delivery_destinations__select__staff` | select | authenticated | `(select app.staff_can('deliveries:read', lab_org_id))` |
| export_schemas | `export_schemas__select__public` | select | anon, authenticated | `status in ('published','deprecated')` |
| export_schemas | `export_schemas__select__staff` | select | authenticated | `(select app.staff_can('deliveries:read'))` |
| delivery_schedules | `delivery_schedules__select__tenant` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'projects:read'))` |
| delivery_batches, delivery_files, datasheets, batch_criterion_results, batch_acceptances, delivery_attempts | `<t>__select__tenant` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'deliveries:read'))` |
| batch_items, batch_item_exclusions, batch_rework_items | `<t>__select__tenant_content` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'content:read'))` (item-level detail is recipe-adjacent, L-21 content role) |
| all tenant tables | `<t>__select__staff` | select | authenticated | `(select app.staff_can('deliveries:read', lab_org_id))` |
| all tables | `<t>__select__system` | select | app_system | `true` |
| all tables | `<t>__insert__writer` | insert | writer_delivery | `true` |
| mutable tables (`delivery_destinations`, `export_schemas` draft, `delivery_schedules`, `delivery_batches`, `delivery_attempts`, `datasheets` draft) | `<t>__update__writer` | update | writer_delivery | `true` (state guards in domain + triggers) |
| storage bucket `deliveries` | — | select | any user role | **no policy** (objects reachable only by signed URLs issued by 26 after `RequestBatchDownload`) |
| storage bucket `deliveries` | `deliveries__insert__writer` | insert | writer_delivery (through `RegisterUpload`) | path prefix `t/<lab_org_id>/delivery/` matches the batch's tenant |
| storage bucket `deliveries` | `deliveries__delete__retention` | delete | app_retention | objects of batches past `retention_until` or `cancelled` |

Examples:

```sql
create policy delivery_batches__select__tenant on delivery.delivery_batches
  for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'deliveries:read')));

revoke select (credential_ciphertext, credential_key_id) on delivery.delivery_destinations from authenticated;

alter table delivery.batch_items
  add constraint fk_batch_items__batch
  foreign key (lab_org_id, batch_id) references delivery.delivery_batches (lab_org_id, id);

create trigger delivery_files__append_only
  before update or delete on delivery.delivery_files
  for each row execute function platform.forbid_mutation();
```

---

## 7. Background jobs and schedules

Every schedule is a `platform.schedules` row declared in `jobs.ts`, run by 26's single dispatcher. Workflow classes are the PascalCase of the starting job name: `delivery.prepare_batch` → `PrepareBatchWorkflow`, `delivery.push_to_destination` → `PushToDestinationWorkflow`; the former `DatasetExportWorkflow` name is retired. Retries stay within `platform.consumer_max_attempts` (at most 10) (`35` R-134, ADR-0020).

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `delivery.plan_batches` | `25 2 * * *` | (schedule entry, date) | `PrepareBatch` for entries whose effective date is within `delivery.preparation_lead_business_days` | per-entry retry; A-07 flag |
| `delivery.prepare_batch` (`PrepareBatchWorkflow`) | Workflow from `PrepareBatch` | batch | §4.3 steps; waits for batch agreement | step retries (5, exponential); persistent → `preparation_error_code`, alert delivery lead |
| `delivery.push_to_destination` (`PushToDestinationWorkflow`, v1 bucket destinations) | Workflow from `DeliverBatch` / `RetryDelivery` | (batch, attempt_no) | §4.5 | attempt `failed` with `next_retry_at` |
| `delivery.retry_failed_deliveries` | `10 * * * *` | (batch, attempt_no + 1) | Starts attempts whose `next_retry_at` has passed, up to `delivery.attempt_max_retries` | then destination `failed`, notify lab and delivery lead |
| `delivery.reverify_destinations` | `45 4 * * *` | (destination, date) | Re-verifies destinations not verified within `delivery.destination_reverify_days`; warns 14 days before `credential_expires_at` | two failures → `failed` |
| `delivery.acceptance_reminders` | `0 14 * * 1-5` | (batch, date) | Reminder before `acceptance_due_at` via 22 | — |
| `delivery.auto_accept_batches` | `20 * * * *` | batch | `AutoAcceptBatch` when due and enabled | alert on failure (billing depends on it) |
| `delivery.flag_late_schedules` | `5 1 * * *` | (entry, date) | Lists late entries without a reason on A-07; no state change | — |
| `delivery.expire_batch_downloads` | `35 3 * * *` | batch | §4.9 (category `delivery_content`; `platform.IsUnderLegalHold` checked first) | retry next day; alert if a batch is > 7 days past retention with files (`01` §3.3 target) |
| `delivery.retire_export_schemas` | `55 3 * * *` | schema | Retires deprecated schemas past sunset with no pinned destination | flag otherwise |

---

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| Supabase Storage, bucket `deliveries` (`02` row 7) | out | `FileStore` via 26 `RegisterUpload`, `IssueSignedUrl` | Data shards, manifests, datasheets | Upload retry; preparation stays `preparing` | Free: 1 GB total, 50 MB per upload, 5 GB egress. Pro (already due at the first pay run): 100 GB, 500 GB upload, 250 GB egress. Move the `deliveries` class to R2 when Storage egress passes 200 GB/month (`02` row 7) |
| Cloudflare Workflows and Queues (`02` row 12) | runtime | job runner | Preparation and push Workflows | step retries; manual runbook via `/api/jobs/delivery.*` | 500k steps/month included; a 10-shard batch ≈ 40 steps |
| AWS S3 and STS (v1) | out | `BucketWriter` (S3 adapter, SigV4 via `aws4fetch`) | PUT objects with `x-amz-checksum-sha256`, SSE-KMS headers; AssumeRole with external ID | attempt `failed` with sanitised message; download remains | STS free; a free AWS account with one IAM user allowed only `sts:AssumeRole` with an external id, no running resources; on the `02` §7 phase-2 checklist (`35` R-154); no egress charge on our side for Storage→S3 beyond Supabase egress |
| Google Cloud Storage (v1) | out | `BucketWriter` (GCS XML API with HMAC keys) | objects + metadata `x-goog-meta-sha256` | as above | lab-paid storage |
| Azure Blob (v1) | out | `BucketWriter` (SAS URL) | Put Blob with Content-MD5 + metadata sha256 | as above; SAS expiry warnings | lab-paid storage |
| age encryption library | in-process | `Encryptor` | X25519 recipients, STREAM chunks | encryption failure stops preparation | free (open source) **[assumption: `age-encryption` JS implementation; spike]** |
| Parquet writer (WASM) | in-process | `Encoder` | Parquet shards | fall back to JSONL with a destination warning | free **[assumption; spike]** |
| `PdfRenderer` port | out | shared with 17 and 20 | datasheet PDF | JSON, MD and HTML still delivered (L-16 error state) | in a Workflow step |
| `ArtifactSigner` port (26) | out | shared with 19 and 20 | `sign('artifact', payload)` → `{key_ref, signature}` from `platform.signing_keys`; public keys on L-20 and `/.well-known/pantheons-signing-keys.json` (`35` R-079) | signing failure blocks `MarkBatchReady` | $0 (Doppler secrets `ARTIFACT_SIGNING_KEY_<key_ref>`) |
| 16 Quality | in | queries + events | deliverable verdicts, batch agreement, gold accuracy, challenge and authenticity summaries | agreement wait timeout → stays preparing | — |
| 15 Work | in | `work.GetItemContent`, `work.CountAttestations` | item content, attestation counts | content unavailable → `content_deleted` exclusion | — |
| 11 Profile | in | `profile.GetPseudonymousProfile`, `profile.GetCredentialMix` (`35` R-070) | per-tenant pseudonyms, aggregates | preparation retries | — |
| 13 Labs | in/out | `labs.GetSow`, `GetProject`, `GetStandardVersion`, `GetWorkflowVersion`, `GetEngagementTerms`; events | schedule, criteria, retention, terms; billing from our events | missing SOW criteria → fail closed | — |
| 22 Communications | out | events | S-30.1 email, outbound `delivery.ready` webhook (signed URL TTL `delivery.webhook_url_ttl_seconds`), reminders | 22 retries | Resend 100/day Free (`02` row 9) |
| 20 Open Ledger | out | `delivery.rv_batch_timeliness` reporting view | scheduled vs delivered dates, rework, item counts | — | — |
| 26 Platform | in/out | files, signed URLs, audit (L-19 mirror), retention executor, `IsUnderLegalHold`, deletion receipts, job runs, parameters, `KeyWrapPort` (`KEK_SECRETS_V<n>`, re-wrap job `platform.rewrap_ciphertexts`, `35` R-077) | — | kernel calls inside our transactions | No cloud KMS at MVP; AWS KMS is a recorded paid trigger (`02`) |

---

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| L-15 | Data deliveries | MVP | Primary | `ListDeliveries`, `ListDestinations`, `GetBatch` (acceptance modal) | `ConfigureDestination`, `ApproveDestination`, `DisableDestination`, `RetryDelivery`, `RequestBatchDownload`, `AcceptBatch`, `RequestBatchRework` |
| L-16 | Delivery detail and datasheet | MVP | Primary | `GetBatch`, `GetDatasheet` | `RequestBatchDownload` (datasheet PDF/JSON, files) |
| L-01 | Organisation home | MVP | Contributes ("Needs your decision" acceptance rows, next delivery column; on-time delivery figure comes from 20) | `GetNextDeliveries` | — |
| L-04 | Project overview | MVP | Contributes (delivery schedule table/timeline with reasons and revised dates) | `GetDeliverySchedule` | — |
| L-11, L-13 | Quality dashboard, Sample inspector | MVP | Contributes (filter by batch) | `GetBatchItemIds` | — |
| L-17 | API keys and integrations | v1 | Contributes (bucket connections and verified status; API delivery routes) | `ListDestinations` | — |
| L-18 | Project Ledger | v1 | Contributes (via 20's reporting view) | — | — |
| L-19 | Audit log | MVP | Contributes (destination changes, downloads, acceptance decisions via 26 audit) | — | — |
| L-20 | Security and data handling | MVP | Contributes (deliveries data class: location, encryption, retention, deletion certificates) | `ListDeletionCertificates` | — |
| L-22 | Billing and invoices | MVP | Contributes (13 bills from `delivery.batch.accepted`, rework zero-cost lines) | — | — |
| L-25 | Support | MVP | Contributes (ticket links to a delivery batch) | `GetBatch` | — |
| A-07 | Project control room | MVP | Contributes (lane 2 "To client" delivery batches; a "Deliveries" tab for delivery leads to prepare, release and supersede batches, `35` R-160) | `GetDeliveryControlRoom`, `GetDeliverySchedule`, `ListDeliveries` | `PrepareBatch`, `ExcludeItemFromBatch`, `MarkBatchReady`, `DeliverBatch`, `CancelBatch`, `SupersedeBatch`, `ReviseScheduledDelivery`, `CancelScheduledDelivery`, `CorrectDatasheet` |
| S-30 | Lab notifications | MVP | Contributes (facts for 30.1 delivery ready and 30.3 exclusion counts) | `GetBatch` | — |

---

## 10. Invariants and edge cases

### 10.1 Invariants

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| DLV-1 | No delivered row or datasheet contains a direct identifier, country, IP, per-person time or pay (C15, C20, X10, D-07) | Export schema PII lint; row builder whitelist; contract test on sample batches | `delivery.export_schema_has_no_pii_fields`, `delivery.rows_contain_only_tenant_pseudonyms` |
| DLV-2 | Contributors appear only as pseudonyms of the receiving tenant's audience scope | Pseudonym lookup keyed by `lab_org_id` | `delivery.pseudonyms_are_tenant_scoped` |
| DLV-3 | A batch is `ready` only with every file double-hashed, a signed manifest and every SOW criterion measured | `MarkBatchReady` guard | `delivery.ready_requires_signed_manifest`, `delivery.ready_requires_all_criteria_measured` |
| DLV-4 | Delivered content never changes: `delivery_files`, `batch_items` append-only; storage objects written with `upsert: false`; batch content columns frozen after `ready` | Triggers, storage option | `delivery.delivered_files_immutable` |
| DLV-5 | Restricted batches are encrypted to a lab key or written with lab-owned SSE-KMS | `MarkBatchReady` guard | `delivery.restricted_requires_lab_key_encryption` |
| DLV-6 | No download URL is issued after `retention_until` or for another tenant | `RequestBatchDownload` guard; 404 cross-tenant | `delivery.no_download_after_retention`, `delivery.cross_tenant_batch_read_denied` |
| DLV-7 | Every download URL issuance is audited and visible to the lab | `RecordAudit` in the same command | `delivery.download_is_audited` |
| DLV-8 | Every eligible item is either included or excluded with a reason | Preparation reconciles counts: included + excluded = eligible | `delivery.no_silent_exclusions` |
| DLV-9 | Lab rework or rejection never reduces practitioner pay (X3) | No pay consumer of delivery events; rework is new paid work in 16 | `delivery.rework_never_reverses_pay` |
| DLV-10 | One acceptance decision per batch; rework creates a new batch | UK (`batch_id`) on acceptances | `delivery.single_acceptance_per_batch` |
| DLV-11 | A superseded batch always points to a delivered replacement | State guard | `delivery.superseded_has_replacement` |
| DLV-12 | A destination's credentials are never readable by any user role or logged | Column privilege; log scrubber; test as each role | `delivery.destination_credentials_unreadable` |
| DLV-13 | Published export schemas are immutable; a lab's pinned schema is never changed without its own action | Trigger; no system command changes `export_schema_id` | `delivery.schema_never_switched_silently` |
| DLV-14 | Work is delivered under the Standard version it was judged against (X2) | `standard_version_id` copied from the item verdict | `delivery.rows_carry_pinned_standard` |
| DLV-15 | Every figure in a datasheet carries a `definition_ref` that resolves to a Ledger metric definition version or an export-schema datasheet field definition (X11 as amended by `35` R-030) | Datasheet zod schema; render check | `delivery.datasheet_figures_have_definition_ref` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| Bucket write fails (permissions revoked) | Attempt `failed` with provider message and fix; batch stays downloadable; retries; destination `failed` after max retries | L-15 states |
| Lab rotates or loses its age key | New key on destination (re-verify); old batches stay encrypted to the old key; `SupersedeBatch` kind `reissue` rebuilds from source until retention | §4.8 |
| Challenge overturned after delivery | Correction row in the next batch referencing the original row hash | C10, §4.8 |
| Authenticity confirmed after delivery | Retraction row; datasheet of the correcting batch states it; S-30.3 counts | C16, S-30.3 |
| Lab deletes items or content mid-project | Excluded as `content_deleted` / `item_withdrawn`; counts on the datasheet | L-20 |
| Standards change during production (grace period) | Rows carry each item's pinned version; a batch may list several Standard versions | X2, L-15 column |
| Agreement not computable (too few multi-rated items) | Criterion measured as "not computable (n = …)"; if the SOW requires it, the batch cannot be `ready`; delivery lead agrees a pilot-scale criterion with the lab through a SOW change (13) | AP11 |
| Very large batch beyond limits | Split into several batches against the same schedule entry; `delivery.max_items_per_batch` | Workers limits |
| Mobile visit to L-15 | List and Accept work; downloads disabled with an explanation | L-15 mobile |
| SOW silent on auto-acceptance | Reminders only; batch stays `delivered`; A-07 flags overdue acceptance | L-15 |
| Project paused | No new preparation; schedule entries revised with reason "project paused" | D-03 |
| Streaming delivery requested | Not supported at v1; size-triggered small batches (daily) as the interim | D-59, L-15 open question |
| Free storage nearly full before Pro | Preparation refuses with `DELIVERY.STORAGE_QUOTA` at 70% quota and alerts (`01` §3.6) | `02` row 7 |
| Staff need to inspect a delivered file | Not possible through normal grants; break-glass (A-29) only, logged and mirrored to L-19 | C16, A-29 |
| Practitioner account erased | Pseudonym remains in delivered data (no identity attached); nothing to change in delivered files | `00` §8.3, D-08 |

---

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-21.1 | Streaming (continuous) delivery for high-volume preference projects? | D-59, L-15 | Batches only at v1; daily size-triggered batches as the interim; streaming needs per-day manifests (v2) | No |
| Q-21.2 | Machine-readable datasheet schema (Croissant / Data Cards alignment) | D-59, L-16 | `datasheet.json` from MVP; Croissant export in v1 (`croissant_file_id`) | No |
| Q-21.3 | 16 needs a `ListDeliverableVerdicts` query and should consume `delivery.batch.prepared` (batch agreement) and `delivery.batch.rework_requested`; 21 consumes `quality.investigation.finding_recorded` | `03` §3.7, §3.12 | Add to `16_quality.md` and `03`; batch-scope agreement already exists in 16's `agreement_snapshots` scopes. **Resolved by `35` R-041** | Yes (preparation depends on it) |
| Q-21.4 | 11 needs `GetCredentialMix(pseudonym set)` returning suppressed aggregates | L-16 §3, `03` §3.2 | Add to `11_practitioner_profile.md`; reuse `suppressSmallN`. **Resolved by `35` R-070** (11 adds `GetCredentialMix`) | Yes (datasheet "Who" section) |
| Q-21.5 | Do datasheet quantities fall under X11 "every published figure resolves to a Ledger metric definition version"? | X11, `20` Q-20.13 | Each figure carries a `definition_ref`: a Ledger definition version where one exists (agreement method, LG-IAA), otherwise the export schema's datasheet field definition. **Resolved by `35` R-030** (X11 amended; `export_schemas.datasheet_field_definitions`) | No |
| Q-21.6 | Add `cancelled` status, batch `kind`, four supporting tables and three events to `03` §3.12 | `03` §3.12 | Accept. **Resolved by `35` R-024** | No |
| Q-21.7 | No ops page is specified for delivery leads to prepare, release and supersede batches | A-07 | Add a "Deliveries" tab to A-07 (control room) rather than a new A-page. **Resolved by `35` R-160** (uses `ListDeliveries` and this module's commands) | Yes (someone must release MVP batches) |
| Q-21.8 | S3 role assumption needs our own AWS account; alternative is lab-supplied access keys | `02` §7 | Free AWS account with one IAM user allowed only `sts:AssumeRole`; add to `02` phase 2 checklist. **Resolved by `35` R-154** (v1; MVP delivery is download only) | No (download is enough for the first lab) |
| Q-21.9 | Who may accept a batch: PM only, or engineers too; can an API key accept? | L-15 | PM, engineer and admin in the portal; API acceptance with an explicit key flag in v1 | No |
| Q-21.10 | Default acceptance window and auto-acceptance when the SOW is silent | L-15, L-03 | Reminders only (no auto-accept) unless the SOW says so | No |
| Q-21.11 | Do labs receive per-rater pseudonyms in rows (needed to re-run agreement), given D-19? | D-19, C15 | Yes, per-tenant pseudonyms only; no rater-level time or demographic fields. Default adopted per `35` R-166 (D-19) | Yes (export schema v1) |
| Q-21.12 | Format of the deletion certificate (signed PDF vs receipt page) | L-20, C16 | Receipt page rendered from `platform.deletion_receipts`, signed with `ArtifactSigner`, downloadable as PDF. **Resolved by `35` R-165** | No |
| Q-21.13 | Labour-terms section text for the classification basis depends on D-02 and the C20 opinion | D-02, D-11, L-16 §8 | Render from the legal document version (23) and gate by 25 claimability; pre-live wording until decided. Default adopted per `35` R-166 (D-02, D-11) | Yes (L-16 §8 copy) |
| Q-21.14 | Who bears rework cost ("our cost" in L-03) and how it shows on invoices | L-03, L-22, D-33 | Zero-cost rework lines in 13; practitioner rework time paid by us (C1) | No |
