# 11 · Practitioner Profile & Credentials

*Module 11 · Code PRF · Schema `profile` · Owner: Vetting and verification operations (Ops) · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 10 Identity & Access (CF: actor context, `iam.user.created`, `iam.account_deletion.completed`; contact points stay in 10) · 12 Vetting & Qualification (C/S: sync query `vetting.CheckEligibility`, `vetting.GetPendingApplicationIntent`) · 14 Panels, Matching & Staffing (PL: `staffing.offer.sent`, `staffing.offer.accepted`) · 17 Pay & Payouts (PL: `pay.pay_line.accrued` for pool activity) · 18 Standing & Appeals (OHS kernel: `RecordDecision`, `AttachEvidence`) · 26 Platform (SK: outbox, `RegisterUpload`, SLA clocks, audit, config) · Didit identity verification (ACL) · credential registries (ACL) · Anthropic API for CV parsing (ACL) |
| Depended on by (downstream) | 12 (verification status, reusable steps), 13 (taxonomy), 14 (availability, pseudonyms, pool), 15 and 16 (pseudonyms, field eligibility), 19 (credentials rendered live through `ListRecordCredentials`, `35` R-068), 20 (reporting views `profile.rv_credentials`, `rv_practitioner_dimensions` and the others in §2.2, `34` §6.3), 16 (`GetCohortAttributes`), 21 (`GetCredentialMix`), 15 (`profile.lab_pseudonyms_v`), 22 (notifications), 25 (forgery and discipline signals) |
| Commitments enforced | C16 credential checks against primary records (method and evidence mandatory) · C15 minimum PII, no training on CVs, no biometric images stored, vendor deletion on schedule · C4 no automated adverse outcome from identity or credential checks · C20 availability is a forecast input, never a schedule · C11 only verified credentials become Record facts |
| Blueprint pages | Primary: E-02, E-03, E-04, E-06, E-07, E-08, E-10, E-47, A-04 · Contributes: E-05, E-20, L-02, L-07, L-08, L-09, M-37 |
| Decisions referenced | D-01, D-02, D-08, D-13, D-18, D-19, D-21, D-42, D-43, D-46, D-51, D-52, D-69, D-78 |

## 1. Purpose

Module 11 holds the practitioner's **professional identity** and every **verification whose result is reused** across applications and engagements (E-05 "Done for a previous application on 12 Sep"). It turns a CV into a profile the practitioner has confirmed, records each credential together with the primary-source method that checked it (C16), runs identity verification through a vendor behind a port without keeping biometric images (C15), records the practitioner's work-authorisation and tax-residency declaration, stores availability and the private minimum rate, and issues the stable per-audience **pseudonyms** that every lab-facing and Referee-facing read model uses. It also owns the shared **expertise taxonomy** (fields, credential types, registries and their coverage, D-46).

It does not decide admission (12), does not own sign-in, email or phone contact points (10), does not hold payout or tax-form data (17), does not record Protected Assignments consent (25) and does not publish the Practice Record (19). It produces facts and signals; deciding modules consume them.

### 1.1 Responsibilities
- Create the practitioner aggregate on first practitioner sign-up and close it on account deletion, erasing the PII tables (D-08).
- CV upload, structural file scan (26; `clean` or `blocked`, `35` R-023), LLM-assisted parse into *unconfirmed* entries, and practitioner confirmation (E-02).
- Fields of practice with years (computed or declared, D-69) and current-practice flag; languages; professional links with per-link visibility (E-47).
- Credentials: claim capture, duplicate detection, registry lookups, manual verification desk (A-04), result recording with method and evidence, expiry and scheduled re-checks, forgery and discipline referrals to T&S.
- Identity verification sessions with Didit (E-06), QR hand-off state, mapping vendor results, manual review after repeated failure (never an automatic lockout) through a second Didit session in a document-only or assisted flow or an unrecorded live video check (no identity-document images stored, `35` R-091), vendor data deletion on the retention date.
- Work authorisation and tax-residency declarations with an eligibility snapshot (E-08).
- Background checks for client-required engagements (E-10, v1); the practitioner's time is a fixed paid unit priced by 17 (`pay_subject = background_check`, `35` R-111).
- Availability, working windows, preferred engagement types, private minimum rate, "looking for work" pause (E-04, E-47).
- Pseudonyms per audience scope (`P-XXXX` per lab tenant, `RF-XXXX` in the Referee network).
- Expertise taxonomy (fields, credential types, practice settings, `35` R-165) and registry coverage, versioned, with practitioner suggestions routed to Ops.
- Pool projection and counts with small-n suppression for lab-facing sizing (L-02, L-07, L-08) and reporting views for the Ledger (M-37).

### 1.2 Out of scope
- Sign-in, MFA, email and phone contact points, phone verification E-09, data export: **10** (`10_identity_access.md`).
- Applications, checklists, qualification, admission decisions, jurisdiction eligibility rules: **12** (`12_vetting_qualification.md`); 11 only snapshots `CheckEligibility`.
- Panel memberships, offers, onboarding steps: **14**. Protected Assignments consent and exposure caps: **25**. Notification and contact preferences (E-04 group 5): **22**.
- Payout methods, tax forms (W-8BEN, 1099): **17**. Levels and the Practice Record, public handles' indexability and share links: **19**.
- Decision Records, evidence ledger, reason-code taxonomy, account reviews and appeals: **18**. T&S cases and fraud findings: **25**.
- Files, signed URLs, scans, SLA clocks, retention execution: **26**.

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C16 Credential checks against primary records | `RecordCredentialVerification` rejects a `verified` result without `method`, `source_registry_id` or a document-review evidence item, and without a hashed evidence snapshot; `credential_verifications` is append-only | `profile.c16_verification_requires_method_and_evidence` | `LG-CRED-VER` |
| C16 Only primary-source verification counts as verified | Employer letters are recorded as `method = document_review` with `evidence_grade = secondary` and never count toward `LG-CRED-VER` (D-42) | `profile.c16_secondary_evidence_excluded_from_cred_ver` | `LG-CRED-VER` |
| C15 Minimum PII, no biometric images | No column or bucket stores identity document images or selfies; the IDV port returns normalised results only; a CI schema check fails on columns tagged `pii:sensitive` outside the allow-list | `profile.c15_no_biometric_storage` | – |
| C15 Vendor deletion on schedule | `profile.purge_vendor_identity_data` job calls `deleteSubjectData` on or before `vendor_data_delete_on` and writes a deletion receipt; a missed deletion raises an ops alert | `profile.c15_vendor_deletion_on_schedule` | – |
| C15 No training on CVs | The CV parse adapter is only callable with the no-training contract flag set (`ADR-0012`); parse output is stored as unconfirmed entries labelled "From your CV" | `profile.c15_cv_parse_adapter_requires_no_training_terms` | – |
| C4 No automated adverse outcome | Failed identity attempts never lock the account: at `profile.idv_max_attempts` failures a manual review is opened; `unverifiable` and forgery referral results require a human staff actor (and a second approver for forgery) | `profile.c4_idv_failure_routes_to_person`, `profile.c4_unverifiable_requires_human` | `LG-REMOVALS` (input) |
| C20 Availability is not a schedule | Availability has no command that assigns work times; working windows are stored as a forecast mask and are not readable by lab roles | `profile.c20_availability_not_lab_visible` | – |
| C11 Verified facts only | 19 renders credentials live from `profile.ListRecordCredentials`, which returns only `verified` credentials with primary or secondary method shown; signed Record PDFs snapshot the credentials shown at issue (`35` R-068); unverified claims never reach the Record | `profile.c11_only_verified_credentials_published` | – |

## 2. Entities

### 2.1 Entity-relationship diagrams

Practitioner core, CV and expertise:

```mermaid
erDiagram
  PRACTITIONERS ||--|| PRACTITIONER_IDENTITIES : "has PII in"
  PRACTITIONERS ||--o{ CV_DOCUMENTS : "uploads"
  CV_DOCUMENTS ||--o{ EXPERIENCE_ENTRIES : "parsed into"
  CV_DOCUMENTS ||--o{ EDUCATION_ENTRIES : "parsed into"
  PRACTITIONERS ||--o{ EXPERIENCE_ENTRIES : "has"
  PRACTITIONERS ||--o{ EDUCATION_ENTRIES : "has"
  PRACTITIONERS ||--o{ PRACTITIONER_FIELDS : "practises"
  FIELDS ||--o{ PRACTITIONER_FIELDS : "classifies"
  FIELDS ||--o{ FIELDS : "parent of"
  PRACTITIONERS ||--o{ PRACTITIONER_LANGUAGES : "speaks"
  PRACTITIONERS ||--o{ PROFESSIONAL_LINKS : "lists"
  PRACTITIONERS ||--|| AVAILABILITY : "sets"
  PRACTITIONERS ||--o{ PSEUDONYMS : "is known as"
  PRACTITIONERS ||--o| POOL_INDEX : "projected into"
  PRACTITIONERS {
    uuid id PK
    uuid user_id UK "iam users id"
    text handle UK "nullable until claimed"
    text professional_name "pii direct, D-69"
    text status "active or closed"
    timestamptz profile_confirmed_at
  }
  PRACTITIONER_IDENTITIES {
    uuid id PK
    uuid practitioner_id FK
    text legal_name "pii direct"
    text preferred_name "pii direct"
    bytea date_of_birth_ciphertext "pii sensitive"
    char country_of_residence "pii indirect"
    timestamptz legal_name_locked_at
  }
  CV_DOCUMENTS {
    uuid id PK
    uuid practitioner_id FK
    uuid file_id FK "platform files"
    text parse_status
    text parser_version
    jsonb parsed_payload
  }
  PRACTITIONER_FIELDS {
    uuid id PK
    uuid practitioner_id FK
    uuid field_id FK
    int years_in_practice
    text years_source "declared or computed"
    bool is_current_practice
  }
  FIELDS {
    uuid id PK
    uuid parent_id FK
    text slug UK
    text status
  }
  PSEUDONYMS {
    uuid id PK
    uuid practitioner_id FK
    text audience_type "lab_org or referee_network"
    uuid scope_id "lab org id or null"
    text code "P-7Q2K or RF-2M8D"
  }
```

Credentials, verification and taxonomy:

```mermaid
erDiagram
  PRACTITIONERS ||--o{ CREDENTIALS : "claims"
  CREDENTIAL_TYPES ||--o{ CREDENTIALS : "types"
  CREDENTIALS ||--o{ CREDENTIAL_VERIFICATIONS : "verified by"
  REGISTRIES ||--o{ CREDENTIAL_VERIFICATIONS : "source of"
  CREDENTIAL_TYPES ||--o{ REGISTRY_COVERAGES : "covered by"
  REGISTRIES ||--o{ REGISTRY_COVERAGES : "covers"
  TAXONOMY_VERSIONS ||--o{ FIELDS : "introduces"
  TAXONOMY_VERSIONS ||--o{ CREDENTIAL_TYPES : "introduces"
  PRACTITIONERS ||--o{ TAXONOMY_SUGGESTIONS : "suggests"
  CREDENTIALS {
    uuid id PK
    uuid practitioner_id FK
    uuid credential_type_id FK
    uuid field_id FK
    text jurisdiction_code
    text issuer_name
    bytea number_ciphertext "pii sensitive"
    char number_hmac "duplicate detection"
    date issued_on
    date expires_on
    text status "see state machine"
    uuid current_verification_id FK
  }
  CREDENTIAL_VERIFICATIONS {
    uuid id PK
    uuid credential_id FK
    text method
    text result
    text evidence_grade "primary or secondary"
    uuid registry_id FK
    uuid evidence_item_id "standing evidence"
    uuid decision_record_id "standing DR"
    timestamptz registry_checked_at
  }
  CREDENTIAL_TYPES {
    uuid id PK
    text code UK
    text category
    bool has_expiry
  }
  REGISTRIES {
    uuid id PK
    text name
    text jurisdiction_code
    text kind
    text adapter_key
    text status
  }
  REGISTRY_COVERAGES {
    uuid id PK
    uuid credential_type_id FK
    uuid registry_id FK
    text jurisdiction_code
    text method
    int expected_turnaround_hours
  }
  TAXONOMY_VERSIONS {
    uuid id PK
    int version_no UK
    text status
  }
```

Identity, work authorisation, background checks:

```mermaid
erDiagram
  PRACTITIONERS ||--o{ IDENTITY_VERIFICATIONS : "completes"
  PRACTITIONERS ||--o{ WORK_AUTHORISATIONS : "declares"
  PRACTITIONERS ||--o{ BACKGROUND_CHECKS : "consents to"
  WORK_AUTHORISATIONS }o--o| WORK_AUTHORISATION_TEXTS : "details in"
  IDENTITY_VERIFICATIONS ||--o| IDENTITY_VERIFICATIONS : "manual review of"
  IDENTITY_VERIFICATIONS {
    uuid id PK
    uuid practitioner_id FK
    text method "provider or manual"
    text status
    int attempt_no
    text vendor_session_ref
    char document_country
    text failure_code
    date vendor_data_delete_on
  }
  WORK_AUTHORISATIONS {
    uuid id PK
    uuid practitioner_id FK
    int version_no
    char residence_country
    char tax_residence_country
    text eligibility_status "snapshot from vetting"
    char details_sha256 "companion text key"
    text status "current or superseded"
  }
  WORK_AUTHORISATION_TEXTS {
    char details_sha256 PK
    text residence_city "pii direct"
    text postal_code "pii direct"
    jsonb jurisdiction_answers
  }
  BACKGROUND_CHECKS {
    uuid id PK
    uuid practitioner_id FK
    uuid engagement_id "labs engagement"
    text provider_ref
    text status
    date valid_until
  }
```

### 2.2 Tables

Typed ID prefixes registered by this module (add to `00_conventions.md` §3.2): `cvd` CV document, `crd` credential, `cvr` credential verification, `idv` identity verification, `wau` work authorisation, `bgc` background check, `psn` pseudonym, `fld` field, `cty` credential type, `rgy` registry, `txv` taxonomy version. `prc` (practitioner) is already registered.

All mutable tables carry the standard audit columns (`created_at`, `created_by`, `updated_at`, `updated_by`, `lock_version`); append-only tables carry `recorded_at`, `recorded_by`. They are omitted from the column tables below unless they have a special rule.

#### profile.practitioners

Aggregate root, one per practitioner user. Class: mutable aggregate. Scope: practitioner-private. Retention: account lifetime; row kept after deletion with PII columns nulled (pseudonymous ID keeps ledgers consistent, `00` §8.3).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | typed prefix `prc` |
| user_id | uuid | no | UK `uq_practitioners__user_id` | `iam.users.id`; no FK across schemas, checked by command |
| handle | text | yes | UK `uq_practitioners__handle` (lower), `ck_practitioners__handle` `^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$` (3–30 characters, E-36; `35` R-014) | Claimed via `ClaimHandle`; 11 owns the string and its uniqueness; 19 owns publication, indexability and redirects (`record.public_handles`) and mirrors this check |
| professional_name | text | yes | `char_length <= 120` | D-69 verified professional name; `pii:direct`; nulled on erasure |
| status | text | no | check in (`active`,`closed`) | See §3.1 |
| profile_confirmed_at | timestamptz | yes | | Set by `ConfirmParsedProfile`; drives E-05 "Your profile" step |
| profile_reconfirmed_at | timestamptz | yes | | "Yes, still accurate" on a returning application (E-02) |
| declares_no_linkedin | bool | no | default false | E-01 "I don't have a LinkedIn profile"; shown to vetting reviewers (A-03) beside any `registry_listing` link |
| closed_at | timestamptz | yes | | |
| erased_at | timestamptz | yes | | Set by `ErasePractitionerPii` |

Indexes: `ix_practitioners__status`. PII: `professional_name` `pii:direct`.

#### profile.practitioner_identities

The PII table: legal identity facts. Class: mutable aggregate (1:1 with practitioner). Scope: practitioner-private; staff read masked; full values only through `RevealPii`. Retention: erased on account deletion except where tax law requires legal name (then retained by 17's tax records, not here).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | FK `profile.practitioners(id)`, UK | |
| preferred_name | text | yes | `char_length <= 120` | "as you'd like to be addressed" (E-01); shown to Referees; `pii:direct` |
| pronouns | text | yes | `char_length <= 40` | optional (E-47); `pii:indirect` |
| legal_name | text | yes | `char_length <= 200` | from E-08, prefilled from IDV; `pii:direct` |
| legal_name_locked_at | timestamptz | yes | | Set when identity passes; later changes go through `RequestLegalNameChange` |
| pending_legal_name | text | yes | | Awaiting re-verification; `pii:direct` |
| pending_legal_name_reason | text | yes | `char_length <= 500` | `pii:direct` |
| date_of_birth_ciphertext | bytea | yes | | Envelope-encrypted (`00` §14); only if the IDV vendor or a contract needs it; `pii:sensitive` |
| country_of_residence | char(2) | yes | check `^[A-Z]{2}$`, FK-like to `platform.countries` | Mirrors the current work authorisation; `pii:indirect` |
| erased_at | timestamptz | yes | | |

Triggers: `practitioner_identities__lock_legal_name` blocks updates to `legal_name` when `legal_name_locked_at is not null` unless the session sets `profile.apply_name_change = on` (only `ApplyLegalNameChange` does).

#### profile.cv_documents

Uploaded CVs and parse results. Class: mutable aggregate. Scope: practitioner-private (staff vetting reviewers read). Retention: D-08 category "CV": deleted on practitioner request (E-49) or account deletion; superseded CVs deleted after `profile.cv_superseded_retention_days`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `cvd` |
| practitioner_id | uuid | no | FK practitioners | |
| file_id | uuid | no | | `platform.files`; bucket `cv-documents`, path `p/<practitioner_id>/profile/cv_documents/<id>/<name>` |
| mime_type | text | no | check in (`application/pdf`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`) | |
| size_bytes | int | no | check `<= profile.cv_max_bytes` (enforced in command; 20 MB) | |
| parse_status | text | no | check in (`uploaded`,`scanning`,`parsing`,`parsed`,`parse_failed`,`rejected`,`confirmed`,`superseded`,`deleted`) | §3.2 |
| failure_code | text | yes | check in (`no_text_layer`,`unsupported_language`,`timeout`,`provider_error`,`malware`,`too_large`) | Mapped to E-02 copy; `malware` is set when 26's structural scan returns `blocked` (`35` R-023); copy never says "antivirus" |
| parser_version | text | yes | | Adapter + prompt version, e.g. `anthropic:claude-opus-5-5:cv-v3` |
| parsed_payload | jsonb | yes | | zod `CvParseV1`; per-field confidence; `pii:direct` |
| parsed_payload_schema_version | int | yes | | |
| parse_started_at, parsed_at, confirmed_at | timestamptz | yes | | |

Indexes: `ix_cv_documents__practitioner_id__created_at`. Partial unique `uq_cv_documents__current` on (`practitioner_id`) where `parse_status in ('parsed','confirmed')` and not superseded: one current CV.

#### profile.experience_entries and profile.education_entries

Career facts, parsed then confirmed. Class: mutable aggregate rows (soft delete `deleted_at`). Scope: practitioner-private; vetting staff read; never lab-facing. Retention: account lifetime.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | FK practitioners | |
| cv_document_id | uuid | yes | FK cv_documents | null for manual entries |
| source | text | no | check in (`cv_parse`,`manual`) | "From your CV" marker until confirmed |
| parse_confidence_bps | int | yes | check 0..10000 | < `profile.cv_low_confidence_bps` shows "Check this" |
| *experience:* role, organisation | text | no | `<= 200` each | `organisation` is `pii:indirect` |
| *experience:* start_on, end_on | date | start no, end yes | `end_on >= start_on` | Month precision (day = 1) |
| *experience:* is_current | bool | no | default false | |
| *experience:* description | text | yes | `<= 280` | |
| *education:* degree, institution | text | no | `<= 200` | |
| *education:* field_id | uuid | yes | FK fields | |
| *education:* completed_year | int | yes | check 1900..2100 | |
| confirmed_at | timestamptz | yes | | null = unconfirmed parse |
| deleted_at | timestamptz | yes | | |

Indexes: `ix_experience_entries__practitioner_id`, `ix_education_entries__practitioner_id`.

#### profile.practitioner_fields

Fields of current practice and years. Class: mutable aggregate rows. Scope: practitioner-private; feeds pool projection and matching. Retention: account lifetime.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | FK practitioners | |
| field_id | uuid | no | FK fields | Leaf or sub-field |
| is_primary | bool | no | default false | partial UK one primary per practitioner |
| years_in_practice | int | yes | check 0..70 | |
| years_source | text | no | check in (`declared`,`computed`) | D-69: computed from experience rows by default, declared override allowed |
| is_current_practice | bool | no | default true | Lexicon "Practitioner" = practises now |
| practice_setting_code | text | yes | FK-like to `profile.practice_settings.code` | Where the practitioner practises this field (`35` R-165); required before L-07 composition targets by practice setting are shown |
| confirmed_at | timestamptz | yes | | |
| removed_at | timestamptz | yes | | |

Constraints: `uq_practitioner_fields__practitioner_id__field_id` where `removed_at is null`. Indexes: `ix_practitioner_fields__field_id`.

#### profile.practitioner_languages

Language and level (E-02). Class: mutable. Scope: practitioner-private, pool projection. Columns: `id`, `practitioner_id` FK, `language_code text` (BCP 47, validated against `platform.languages`), `level text check in ('native','fluent','professional','basic')`, `source text check in ('cv_parse','manual')`, `confirmed_at`. UK (`practitioner_id`, `language_code`).

#### profile.professional_links

LinkedIn, ORCID, registry listing, portfolio (E-01, E-47). Class: mutable. Scope: practitioner-private, visibility per link.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | FK practitioners | |
| kind | text | no | check in (`linkedin`,`orcid`,`registry_listing`,`portfolio`,`other`) | |
| url | text | no | `char_length <= 500`, `^https://` | `pii:indirect` |
| visibility | text | no | check in (`private`,`referees_and_staff`,`record`), default `referees_and_staff` | `record` means 19 may show it |
| removed_at | timestamptz | yes | | |

#### profile.credentials

A practitioner's claim to a licence, certification, degree, bar admission or employment fact. Class: mutable aggregate (status machine §3.3). Scope: practitioner-private; staff with `credentials:read`; lab views only see verified, de-identified summaries through queries. Retention: account lifetime; claims of not-accepted applicants per D-08.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `crd` |
| practitioner_id | uuid | no | FK practitioners | |
| credential_type_id | uuid | no | FK credential_types | |
| field_id | uuid | yes | FK fields | Field the credential qualifies (for staff field scope and matching) |
| jurisdiction_code | text | yes | `^[A-Z]{2}(-[A-Z0-9]{1,3})?$` | ISO 3166-1 or 3166-2 (e.g. `US-CA`) |
| issuer_name | text | no | `<= 200` | "Medical Board of California" |
| number_ciphertext | bytea | yes | | Licence or registration number, envelope-encrypted; `pii:sensitive` |
| number_last4 | text | yes | `<= 4` | Display only |
| number_hmac | char(64) | yes | | HMAC-SHA-256 of normalised (type, jurisdiction, number) with a secret pepper; duplicate detection across accounts |
| name_on_credential | text | yes | `<= 200` | If different from legal name; `pii:direct` |
| issued_on | date | yes | | |
| expires_on | date | yes | check `expires_on >= issued_on` | Interpreted in the issuer's jurisdiction; expiry job uses UTC date |
| status | text | no | check in (`submitted`,`checking`,`needs_attention`,`verified`,`unverifiable`,`expired`,`withdrawn`) | §3.3 |
| attention_code | text | yes | check in (`name_mismatch`,`number_not_found`,`status_not_active`,`document_unreadable`,`more_information`) | Set with `needs_attention` |
| attention_detail | text | yes | `<= 500` | Plain sentence shown on E-07; `pii:indirect` |
| current_verification_id | uuid | yes | FK credential_verifications | Latest result row |
| verified_at | timestamptz | yes | | |
| next_recheck_on | date | yes | | `verified_at + profile.credential_recheck_days` (D-42) |
| sla_clock_id | uuid | yes | | `platform.sla_clocks` (`SLA-CRED-VERIFY`) |
| pending_referral_by | uuid | yes | | Staff who proposed a forgery referral (§4.4), awaiting a second approver |
| pending_referral_at | timestamptz | yes | | Cleared on approval or withdrawal of the proposal |
| pending_referral_evidence_item_id | uuid | yes | | Evidence attached to the proposal |
| document_file_id | uuid | yes | | Optional upload for types with no registry; bucket `evidence`, path `p/<practitioner_id>/profile/credentials/<id>/…` |

Constraints: `uq_credentials__practitioner_id__number_hmac` where `status <> 'withdrawn'` (E-03 duplicate). Indexes: `ix_credentials__status__created_at` (A-04 queue), `ix_credentials__number_hmac` (cross-account duplicate check), `ix_credentials__expires_on` where status = `verified`, `ix_credentials__next_recheck_on`.

#### profile.credential_verifications

Every verification attempt and its result. Class: **append-only ledger** (trigger `credential_verifications__append_only` → `platform.forbid_mutation()`). Scope: practitioner-private (method, result and date visible to the owner); staff with `credentials:read`. Retention: account lifetime + D-08 evidence period.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `cvr` |
| credential_id | uuid | no | FK credentials | |
| attempt_kind | text | no | check in (`initial`,`resubmission`,`scheduled_recheck`,`ts_reverification`) | |
| method | text | no | check in (`registry_api`,`registry_manual`,`issuer_email`,`document_review`) | Shown on E-07 |
| result | text | no | check in (`pending`,`verified`,`verified_with_note`,`needs_attention`,`unverifiable`,`expired`,`forgery_referred`,`registry_unavailable`) | `pending` rows record a started lookup |
| evidence_grade | text | yes | check in (`primary`,`secondary`) | Required when result is `verified*`; `secondary` excluded from `LG-CRED-VER` |
| registry_id | uuid | yes | FK registries | Required for `registry_api`/`registry_manual` |
| registry_checked_at | timestamptz | yes | | The registry's own timestamp when it provides one |
| match_summary | jsonb | yes | | zod `CredentialMatchV1`: name/number/dates/status/discipline flags, each `exact`,`partial`,`none`; no free text |
| match_summary_schema_version | int | yes | | |
| evidence_item_id | uuid | yes | | `standing.evidence_items` (snapshot file + SHA-256); required for `verified*`, `unverifiable`, `forgery_referred` |
| note_sha256 | char(64) | yes | | Erasable note text in `standing.decision_record_texts` (`00` §8.4) |
| decision_record_id | uuid | yes | | Required for every non-`pending`, non-`registry_unavailable` result |
| decided_by_kind | text | no | check in (`system`,`staff`) | `system` allowed only for `verified` from `registry_api` with an exact match, and for `expired` |
| decided_by | uuid | yes | | Staff user ID |
| second_approver_id | uuid | yes | check `second_approver_id <> decided_by` | Required for `forgery_referred` |
| recorded_at, recorded_by | | | | |

Check constraints: `ck_credential_verifications__verified_has_evidence` (`result like 'verified%'` ⇒ `evidence_item_id`, `evidence_grade` and `decision_record_id` not null); `ck_credential_verifications__human_adverse` (`result in ('unverifiable','forgery_referred')` ⇒ `decided_by_kind = 'staff'`). Indexes: `ix_credential_verifications__credential_id__recorded_at`.

#### profile.identity_verifications

One row per vendor session attempt or manual review. Class: mutable aggregate (status machine §3.4); terminal rows are frozen by trigger `identity_verifications__freeze_terminal`. Scope: practitioner-private; staff with `identity_checks:read` see masked fields. Retention: result kept for account lifetime; no images ever stored (C15); vendor data deleted on `vendor_data_delete_on`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `idv` |
| practitioner_id | uuid | no | FK practitioners | |
| method | text | no | check in (`provider`,`manual_review`) | A manual review is decided from a second Didit session (document-only or assisted flow, no liveness) or an unrecorded live video check (`35` R-091) |
| reviews_id | uuid | yes | FK identity_verifications | Manual review → the failed attempts' latest row |
| attempt_no | int | no | check `>= 1` | Provider attempts counted per practitioner since the last pass |
| status | text | no | check in (`started`,`processing`,`in_review`,`passed`,`failed`,`abandoned`,`referred`) | §3.4 |
| provider | text | yes | check in (`didit`,`persona`,`stripe_identity`) | Adapter key (ADR-0005) |
| vendor_session_ref | text | yes | UK (`provider`, `vendor_session_ref`) | On a manual review: the reference of the document-only or assisted Didit session the officer relied on (null for a live video check) |
| handoff_state | text | yes | check in (`none`,`qr_shown`,`on_phone`,`returned`) | E-06 desktop live status |
| failure_code | text | yes | check in (`blurred`,`glare`,`document_expired`,`document_unsupported`,`liveness_failed`,`face_mismatch`,`name_mismatch`,`vendor_error`) | Mapped to plain-language copy |
| document_country | char(2) | yes | | Result only; `pii:indirect` |
| document_type | text | yes | check in (`passport`,`driving_licence`,`national_id`,`residence_permit`,`other`) | |
| name_match | text | yes | check in (`exact`,`partial`,`none`) | Against `legal_name` / `preferred_name` |
| checks_passed | text[] | yes | | e.g. `{document,liveness,face_match}` |
| vendor_data_delete_on | date | yes | | From `C15.idv_vendor_retention_days`; shown on E-06 |
| vendor_data_deleted_at | timestamptz | yes | | Set by purge job with a deletion receipt |
| manual_review_reason | text | yes | check in (`max_attempts`,`accessibility`,`unsupported_country`,`name_mismatch`,`practitioner_request`) | |
| requested_check_code | text | yes | check in (`didit_document_only`,`didit_assisted`,`live_video_check`) | "What else would verify this": the one named check the practitioner is asked to complete (A-04 pattern); replaces `request_document_code` (`35` R-091). No identity-document image is ever uploaded to us |
| sla_due_at | timestamptz | yes | | Manual review promise (`profile.idv_manual_review_business_days`), mirrored by clock `SLA-IDV-REVIEW` (seeded by 26, `35` R-136) |
| decided_by | uuid | yes | | Staff for manual outcomes |
| decision_record_id | uuid | yes | | For `passed` (system or staff) and `referred` |
| started_at, completed_at | timestamptz | | | |

Indexes: `ix_identity_verifications__practitioner_id__created_at`; partial `ix_identity_verifications__in_review` on (`created_at`) where status = `in_review` (A-04 identity tab). Constraint: partial UK one open provider session per practitioner (`status in ('started','processing')`).

#### profile.work_authorisations

The practitioner's declaration of residence, tax residence and right to work (E-08). Class: **append-only versions** (a move or correction is a new row; the previous row becomes `superseded` through a status-only update allowed by trigger). Direct personal details of the declaration (region, city, postal code, jurisdiction answers) live in the companion table `profile.work_authorisation_texts` keyed by hash, so erasure never edits the version row (`35` R-126; the `labs.sow_signature_texts` pattern). Scope: practitioner-private; staff `profiles:read_masked`. Retention: category `contract_records`, period `platform.contract_records_retention_years` (D-08; `35` R-129).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `wau` |
| practitioner_id | uuid | no | FK practitioners | |
| version_no | int | no | UK (`practitioner_id`, `version_no`) | |
| residence_country | char(2) | no | | `pii:indirect` |
| details_sha256 | char(64) | yes | | Hash of the canonical declaration details in `profile.work_authorisation_texts` (region, city, postal code, jurisdiction answers); the hash survives erasure of the text row |
| tax_residence_country | char(2) | no | | `pii:indirect` |
| declarations | jsonb | no | | zod `WorkAuthDeclarationsV1`: one entry per checkbox with `key`, `accepted`, `copy_version_sha256` |
| declarations_schema_version | int | no | | |
| eligibility_status | text | no | check in (`eligible`,`not_yet`,`not_possible`) | Snapshot of `vetting.CheckEligibility` at declaration |
| eligibility_rule_version | int | no | | `vetting.jurisdiction_eligibility` version used |
| status | text | no | check in (`current`,`superseded`) | One `current` per practitioner (partial UK) |
| declared_at | timestamptz | no | | |

Trigger `work_authorisations__append_only_except_supersede`: rejects any update other than `status: current → superseded`; rejects deletes.

#### profile.work_authorisation_texts

Companion text rows for `work_authorisations` (`35` R-126). Class: **append-only, retention-deletable** (`00` §8.1): insert-only, never edited, whole-row delete by `app_retention` with a receipt at the end of the retention period or on account erasure. Scope: practitioner-private; staff `profiles:read_masked` (city and postcode masked). Retention: `contract_records` for the declaration's lifetime, erased early on account deletion when no legal hold applies.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| details_sha256 | char(64) | no | PK | SHA-256 of the canonical JSON of the columns below |
| practitioner_id | uuid | no | FK practitioners | For erasure by practitioner |
| residence_region | text | yes | `<= 100` | `pii:indirect` |
| residence_city | text | yes | `<= 100` | `pii:direct` |
| postal_code | text | yes | `<= 20` | `pii:direct` |
| jurisdiction_answers | jsonb | yes | | Region-dependent questions (e.g. IR35-equivalent), zod per jurisdiction |
| recorded_at | timestamptz | no | default `now()` | |

#### profile.background_checks (v1)

Client-required checks (E-10). Class: mutable aggregate (§3.6). Scope: practitioner-private; staff `background_checks:read`. Retention: D-08 (provider report retained by provider; we keep result and dates). Feature flag `profile.background_checks`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `bgc` |
| practitioner_id | uuid | no | FK practitioners | |
| engagement_id | uuid | no | | `labs.engagements.id` requiring it (D-20 reuse policy decides cross-client reuse) |
| required_by_offer_id | uuid | yes | | From `staffing.offer.accepted` |
| consent_sections_opened | text[] | yes | | Which accordion sections were opened (E-10) |
| consent_copy_sha256 | char(64) | yes | | Exact consent text version |
| consented_at | timestamptz | yes | | |
| provider | text | yes | | Chosen by ADR (02 row 34) |
| provider_ref | text | yes | | |
| status | text | no | check in (`required`,`consented`,`submitted`,`in_progress`,`clear`,`needs_review`,`declined`,`expired`) | |
| result_received_at | timestamptz | yes | | |
| valid_until | date | yes | | Client re-check period |
| reuse_scope | text | no | check in (`engagement`,`practitioner`) default `engagement` | D-20 |

#### profile.availability

Hours, time zone, working windows and private minimum rate (E-04, E-47). Name kept from `03` (singular, 1:1 row). Class: mutable aggregate. Scope: practitioner-private; matching (14) reads through `GetAvailability`; never lab-visible (C20).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| practitioner_id | uuid | no | FK practitioners, UK | |
| hours_band | text | yes | check in (`under_10`,`10_20`,`20_30`,`30_plus`) | |
| time_zone | text | no | IANA, validated | Defaults from browser |
| start_on | date | yes | | Earliest start, in `time_zone` |
| working_windows_mask | int | yes | check `0..2097151` | 21 bits: 7 days × morning/afternoon/evening; forecast only |
| preferred_engagement_types | text[] | no | default `{}`; elements in (`ongoing`,`short`,`single_qualification`,`referee_review`) | |
| min_rate_minor | bigint | yes | check `>= 0` | Private minimum per hour (`00` §7.1) |
| min_rate_currency | char(3) | yes | `^[A-Z]{3}$`; both or neither with `min_rate_minor` | |
| looking_paused_until | timestamptz | yes | | Snooze; null = looking |
| looking_paused_reason | text | yes | check in (`busy`,`leave`,`other`) | Never shown to anyone but the practitioner |

Per-engagement-type minimum rates (E-47) are deferred to v1 (`profile.minimum_rate_overrides`, same columns plus `engagement_type`).

#### profile.pseudonyms

Stable per-audience codes. Class: mutable (insert-only in practice; `retired_at` on erasure is the only update). Scope: lab members never read this table directly (§6.2); queries resolve codes server-side.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `psn` |
| practitioner_id | uuid | no | FK practitioners | |
| audience_type | text | no | check in (`lab_org`,`referee_network`) | |
| scope_id | uuid | yes | `lab_org` ⇒ not null (tenant `lab_org_id`); `referee_network` ⇒ null | |
| code | text | no | `lab_org`: `^P-[0-9A-HJKMNP-TV-Z]{4}$`; `referee_network`: `^RF-[0-9A-HJKMNP-TV-Z]{4}$` | Random, retried on collision; length from `profile.pseudonym_code_length` |
| retired_at | timestamptz | yes | | Code is never reused after retirement |

Constraints: `uq_pseudonyms__practitioner__audience` (`practitioner_id`, `audience_type`, coalesce(`scope_id`, zero uuid)); `uq_pseudonyms__audience__code` (`audience_type`, coalesce(`scope_id`, zero uuid), `code`).

#### profile.taxonomy_versions, profile.fields, profile.credential_types

Shared expertise taxonomy (D-46, Q-5). `taxonomy_versions` is a **versioned document** (`draft`, `published`, `superseded`; immutable once published). Fields and credential types are reference rows whose IDs never change; a version adds, renames (label only) or retires rows. Scope: public read.

`taxonomy_versions`: `id` (`txv`), `version_no int` UK, `status`, `change_summary text <= 2000`, `published_at`, `published_by`, `approved_by` (must differ from `published_by` when any row is retired).

`fields`:

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `fld` |
| parent_id | uuid | yes | FK fields | Medicine › Cardiology › Interventional |
| slug | text | no | UK, kebab-case | Immutable after publication (`00` §3.3) |
| label | text | no | `<= 120` | |
| synonyms | text[] | no | default `{}` | Type-ahead ("oncology") |
| depth | int | no | check 0..3 | |
| introduced_in_version | int | no | | |
| retired_in_version | int | yes | | Retired fields remain readable for history |
| status | text | no | check in (`active`,`retired`) | |

`practice_settings` (`35` R-165): reference rows in the same versioned taxonomy, `code text` UK (seed: `hospital`, `outpatient_clinic`, `private_practice`, `academic`, `industry`, `government`, `independent`, `other`), `label`, `introduced_in_version`, `retired_in_version`, `status`. Practitioners pick one per field (`practitioner_fields.practice_setting_code`); L-07 composition targets by practice setting show only once the taxonomy version containing them is published.

`credential_types`: `id` (`cty`), `code text` UK (e.g. `medical_licence`, `board_certification`, `bar_admission`, `degree_phd`, `employment_senior_engineer`), `label`, `category text check in ('licence','board_certification','degree','bar_admission','professional_certification','employment','other')`, `has_expiry bool`, `requires_number bool`, `default_field_ids uuid[]`, `counts_for_cred_ver bool` (false for `employment`, D-42), `introduced_in_version`, `retired_in_version`, `status`.

#### profile.registries and profile.registry_coverages

Primary sources and what they cover (A-04 coverage tab, E-03 method row, M-37 "How we verify"). Class: mutable reference data; every change audited. Scope: public read (coverage), staff write.

`registries`:

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | typed prefix `rgy` |
| name | text | no | `<= 200` | "Medical Board of California public licence lookup" |
| jurisdiction_code | text | no | | |
| kind | text | no | check in (`api`,`manual_lookup`,`issuer_email`,`verification_service`) | |
| adapter_key | text | yes | | Required when `kind = api`; selects the `CredentialRegistry` adapter |
| lookup_url | text | yes | `^https://` | Manual lookup start page; the capture tool records URL and time |
| status | text | no | check in (`active`,`degraded`,`down`,`retired`) | Set by health checks and staff |
| status_changed_at | timestamptz | no | | |
| requires_paid_contract | bool | no | default false | D-42 procurement flag |

`registry_coverages`: `id`, `credential_type_id` FK, `registry_id` FK, `jurisdiction_code`, `method text check in ('registry_api','registry_manual','issuer_email','document_review')`, `expected_turnaround_hours int`, `is_default bool`, `active_from`, `active_to`. UK (`credential_type_id`, `jurisdiction_code`, `registry_id`). A `document_review` coverage row with null `registry_id` is the fallback for types without a registry (E-03 "Only needed because this issuer has no public lookup").

#### profile.taxonomy_suggestions

"Can't find your field? Describe it" (E-02). Class: mutable. Scope: owner + staff. Columns: `id`, `practitioner_id` FK, `kind text check in ('field','credential_type')`, `text <= 300` (`pii:indirect`), `status check in ('open','accepted','merged','declined')`, `resolved_field_id`, `resolved_in_version`, `resolved_by`, `resolved_at`.

#### profile.pool_index

Projection for pool counts (L-02, L-07, L-08) and Ledger reporting views. Class: **projection** (rebuildable). Scope: no direct reads except by `app_system` and the counting functions. One row per active practitioner.

| Column | Type | Null | Notes |
|---|---|---|---|
| practitioner_id | uuid | no | PK |
| field_ids | uuid[] | no | Current-practice fields and their ancestors |
| verified_credential_type_ids | uuid[] | no | Only `verified` with `evidence_grade = primary` |
| max_years_in_practice | int | yes | |
| language_codes | text[] | no | |
| hours_band | text | yes | |
| region_group | text | yes | From `platform.countries.region_group` (`35` R-004; one column, changed only with a published Ledger method version); never the country itself in lab results |
| is_identity_verified | bool | no | |
| is_looking | bool | no | `looking_paused_until` null or past |
| last_paid_at | timestamptz | yes | From `pay.pay_line.accrued` (`LG-ACTIVE` definition) |
| refreshed_at | timestamptz | no | |

GIN indexes on `field_ids`, `verified_credential_type_ids`, `language_codes`.

**Reporting views (PL for module 20; catalogue `34` §6.3, `35` R-008).** Every view is created `with (security_invoker = true, security_barrier = true)`; reporting views are `rv_<name>`, access views `<name>_v` (`35` R-007).

| View | Grain | Practitioner ID | Grant | Feeds |
|---|---|---|---|---|
| `profile.rv_practitioner_dimensions` | practitioner × validity interval: primary field and ancestors, `region_group` (never the country), current-practice flag, identity-verified flag, practice setting | yes | `app_system` only | 20 person-metric breakdowns |
| `profile.rv_credentials` | credential × status change: type, field, method, `evidence_grade`, status, `changed_at` | yes | `app_system` only | `LG-CRED-VER` (primary grade only) |
| `profile.rv_availability` | practitioner × snooze interval | yes | `app_system` only | `LG-OFFERED` denominator |
| `profile.rv_credential_mix` | credential type × field × day, verified primary counts | no | reporting | datasheet "Who" (21) |
| `profile.rv_credential_verification_turnaround` | verification: method, submitted → result seconds | no | reporting | A-26 |
| `profile.rv_pool_by_field` | field × day, counts only | no | reporting | A-05 |

`practitioner_id` appears only in views granted solely to `app_system` (20's metric functions run there); views granted more widely never expose it. Access view **`profile.lab_pseudonyms_v`** (`35` R-070, requested by 15): `(lab_org_id, practitioner_id, code)` for `audience_type = 'lab_org'` rows, granted to `app_system` and to the owner role of a lab-scoped definer view (`work_lab_reader`, with a `pseudonyms__select__lab_reader` policy on the base table; `00` §6, integration round 2) and used only inside other modules' lab-facing views that then drop `practitioner_id` (15's `lab_submission_v` contract test).

**Languages.** `platform.languages` is the reference table (26) and this module owns only `practitioner_languages`; `03` §3.2 drops `languages` from 11's entity list (`35` R-006; open question 1 resolved).

## 3. State machines

### 3.1 Practitioner

```mermaid
stateDiagram-v2
  [*] --> active : CreatePractitioner
  active --> closed : ClosePractitioner on iam.account_deletion.completed
  closed --> [*]
```

| From | To | Command or event | Guard | Side effects (writes, events, DR, SLA clock, notifications) |
|---|---|---|---|---|
| – | `active` | `CreatePractitioner` (consumer of `iam.user.created` with actor kind practitioner) | No practitioner for `user_id` | Insert practitioner, identity row, availability row, `referee_network` pseudonym; seed `preferred_name` and links from `vetting.GetPendingApplicationIntent`; emit `profile.practitioner.created` |
| `active` | `closed` | `ClosePractitioner` (consumer of `iam.account_deletion.completed`) | 10 has already checked pay owed (X7) | Set `closed_at`; enqueue `profile.erase_practitioner_pii`; retire pseudonyms; emit `profile.practitioner.closed` |

### 3.2 CV document

```mermaid
stateDiagram-v2
  [*] --> uploaded : ImportCv
  uploaded --> scanning : platform scan started
  scanning --> rejected : platform.file.scanned blocked
  scanning --> parsing : platform.file.scanned clean
  parsing --> parsed : ApplyCvParseResult ok
  parsing --> parse_failed : ApplyCvParseResult failed or timeout
  parse_failed --> parsing : RetryCvParse
  parsed --> confirmed : ConfirmParsedProfile
  parsed --> superseded : ImportCv new file
  confirmed --> superseded : ImportCv new file
  parse_failed --> superseded : ImportCv new file
  superseded --> deleted : retention or DeleteCv
  confirmed --> deleted : DeleteCv
  rejected --> deleted : retention
  deleted --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| – | `uploaded` | `ImportCv` | MIME in allow-list; size ≤ `profile.cv_max_bytes`; practitioner `active` | `platform.RegisterUpload` (bucket `cv-documents`); emit `profile.cv.uploaded` |
| `uploaded` | `scanning` | upload finalised (`platform.FinaliseUpload`) | – | none (scan runs in 26) |
| `scanning` | `rejected` | `platform.file.scanned` (`blocked`, `35` R-023) | – | `failure_code = malware`; file quarantined by 26; E-02 shows "Try another file" |
| `scanning` | `parsing` | `platform.file.scanned` (clean) | – | Enqueue `profile.parse_cv` |
| `parsing` | `parsed` | `ApplyCvParseResult` (system) | Payload validates against `CvParseV1` | Insert unconfirmed experience, education, language rows and field suggestions; emit `profile.cv.parsed` |
| `parsing` | `parse_failed` | `ApplyCvParseResult` failure, or timeout after `profile.cv_parse_timeout_seconds` | – | `failure_code` set; E-02 offers "Fill in by hand" |
| `parsed` | `confirmed` | `ConfirmParsedProfile` (practitioner) | Headline role present and ≥ 1 confirmed field | Mark entries confirmed; set `practitioners.profile_confirmed_at`; emit `profile.profile.updated` (`section = cv`) |
| any non-terminal | `superseded` | `ImportCv` with a new file | – | Previous unconfirmed parsed entries soft-deleted; confirmed entries kept |
| `superseded`, `confirmed`, `rejected` | `deleted` | `DeleteCv` (practitioner, E-49) or retention job | – | File deleted by `app_retention`; deletion receipt; `parsed_payload` nulled |

### 3.3 Credential

```mermaid
stateDiagram-v2
  [*] --> submitted : AddCredential
  submitted --> checking : StartCredentialCheck
  checking --> verified : RecordCredentialVerification verified
  checking --> needs_attention : RecordCredentialVerification needs_attention
  checking --> unverifiable : RecordCredentialVerification unverifiable by staff
  checking --> checking : registry unavailable, retry scheduled
  needs_attention --> checking : ResolveCredentialAttention
  needs_attention --> checking : SLA pause resumed by staff
  verified --> expired : ExpireCredential
  verified --> checking : UpdateCredential or scheduled recheck
  expired --> checking : UpdateCredential renewed
  unverifiable --> checking : UpdateCredential with new evidence
  submitted --> withdrawn : WithdrawCredential
  checking --> withdrawn : WithdrawCredential
  needs_attention --> withdrawn : WithdrawCredential
  verified --> withdrawn : WithdrawCredential
  expired --> withdrawn : WithdrawCredential
  unverifiable --> withdrawn : WithdrawCredential
  withdrawn --> [*]
```

Forgery referral is not a practitioner-visible state: the credential stays `checking` while T&S works, the verification row records `forgery_referred`, and the practitioner learns of it only through an account review in 18 (C4).

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| – | `submitted` | `AddCredential` (practitioner) | Type active; required number present when `requires_number`; no duplicate `number_hmac` for the same practitioner | Encrypt number; cross-account duplicate check (if another practitioner holds the same HMAC: emit `profile.credential.duplicate_detected` to 25, no practitioner-visible change); `StartClock('SLA-CRED-VERIFY')`; emit `profile.credential.added` |
| `submitted` | `checking` | `StartCredentialCheck` (system, consumer of `profile.credential.added`) | Coverage row resolved | Insert `pending` verification row; enqueue `profile.run_registry_lookup` for `registry_api`, or route to A-04 queue for other methods |
| `checking` | `verified` | `RecordCredentialVerification(result = verified \| verified_with_note)` | Method + evidence + grade present; `system` actor only for exact `registry_api` match | DR `CRED/verify` (reason family `CRED-VERIFY`); `AttachEvidence`; `StopClock`; set `verified_at`, `next_recheck_on`; emit `profile.credential.verified`; notify (22) |
| `checking` | `needs_attention` | `RecordCredentialVerification(result = needs_attention)` | `attention_code` set | `PauseClock(reason = waiting_for_practitioner)` (DR `CRED/request_info`); emit `profile.credential.needs_attention`; notify |
| `checking` | `unverifiable` | `RecordCredentialVerification(result = unverifiable)` | Staff actor `credentials:decide`; evidence of what was tried | DR `CRED/unverifiable`; `StopClock`; emit `profile.credential.unverifiable` (12 shows "doesn't affect engagements that don't require this credential") |
| `checking` | `checking` | `RecordCredentialVerification(result = forgery_referred)` | Staff actor + `second_approver_id` (two-person) | DR `CRED/refer_forgery`; `PauseClock(reason = referred_to_trust_and_safety)` (see open question 4); emit `profile.credential.forgery_suspected` (25 opens a case) |
| `checking` | `checking` | `registry_unavailable` row (system) | Registry `down` or timeout | Retry per `profile.registry_retry_schedule`; clock keeps running (A-04: we do not pause for our vendor's outage); E-07 shows the reason and new expected date |
| `needs_attention` | `checking` | `ResolveCredentialAttention` (practitioner: confirm name with explanation, upload name-change document, correct number) | – | `ResumeClock`; new `resubmission` verification row; emit `profile.credential.updated` |
| `verified` | `expired` | `ExpireCredential` (system job) | `expires_on < today` or registry reports lapsed | DR `CRED/expire` (system actor, factual rule); emit `profile.credential.expired`; notify with "Renewed? Update it" (never framed as an account review, D-42) |
| `verified`, `expired`, `unverifiable` | `checking` | `UpdateCredential` (practitioner) or `profile.recheck_credentials` job | Changed number, dates or new evidence | New clock; new verification row (`resubmission` or `scheduled_recheck`); a scheduled re-check keeps the credential counted as verified until the new result |
| any non-terminal | `withdrawn` | `WithdrawCredential` (practitioner) | – | `StopClock` if running; emit `profile.credential.withdrawn`; the Record stops showing it at once because 19 reads credentials live through `ListRecordCredentials` (`35` R-068) |

### 3.4 Identity verification

```mermaid
stateDiagram-v2
  [*] --> started : StartIdentityVerification
  started --> processing : vendor capture submitted
  started --> abandoned : session expired
  processing --> passed : ApplyIdentityVerificationResult pass
  processing --> failed : ApplyIdentityVerificationResult fail
  failed --> [*]
  abandoned --> [*]
  [*] --> in_review : RequestManualIdentityReview
  in_review --> passed : DecideManualIdentityReview pass
  in_review --> in_review : DecideManualIdentityReview request check
  in_review --> referred : DecideManualIdentityReview refer to T and S
  passed --> [*]
  referred --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| – | `started` | `StartIdentityVerification` (practitioner) | No open provider session; no `passed` row unless re-verification required (legal-name change, D-51 client requirement); `attempt_no ≤ profile.idv_max_attempts` | Port `startSession` called **before** the transaction (`00` §10); store session ref and QR hand-off link; emit `profile.identity_verification.started` |
| `started` | `processing` | Webhook via `platform.webhook_inbox` → `ApplyIdentityVerificationResult(status = processing)` | Signature verified by 26 | `handoff_state` updated; Realtime signal to the E-06 desktop card |
| `started` | `abandoned` | `profile.reconcile_identity_sessions` job | Session older than `profile.idv_session_ttl_minutes` with no capture | Attempt does not count toward the limit |
| `processing` | `passed` | `ApplyIdentityVerificationResult(pass)` | Vendor checks passed; `name_match` not `none` | DR `IDV/pass` (system actor, positive outcome); set `legal_name` if empty and lock it; set `vendor_data_delete_on`; emit `profile.identity_verification.passed` |
| `processing` | `failed` | `ApplyIdentityVerificationResult(fail)` | – | `failure_code` mapped to copy; emit `profile.identity_verification.failed` (with `attempt_no`); if `attempt_no = profile.idv_max_attempts` the handler also issues `RequestManualIdentityReview(reason = max_attempts)` in the same transaction. No lockout (C4) |
| – | `in_review` | `RequestManualIdentityReview` (practitioner, or system at max attempts, or `name_mismatch` result) | – | Queue row on A-04 identity tab; `sla_due_at` set; notify "A person will review your attempts by [date]"; emit `profile.identity_verification.manual_review_requested` |
| `in_review` | `passed` | `DecideManualIdentityReview(pass)` | Staff `identity_checks:decide`; not in conflict exclusions; outcome based on a document-only or assisted Didit session (reference recorded) or a live video check with no recording (`35` R-091) | DR `IDV/manual_pass`; emit `profile.identity_verification.passed` |
| `in_review` | `in_review` | `DecideManualIdentityReview(request_check)` | One named check (`requested_check_code` in `didit_document_only`, `didit_assisted`, `live_video_check`) | DR `IDV/request_check`; notify with the single named check and its link or booking; `sla_due_at` re-based on response |
| `in_review` | `referred` | `DecideManualIdentityReview(refer)` | Staff + second approver (impersonation suspicion is a C4 path) | DR `IDV/refer_ts`; emit `profile.identity_verification.referred` (25 `RecordSignal`); practitioner sees "under review" until 18 opens an account review with reasons |

### 3.5 Work authorisation

```mermaid
stateDiagram-v2
  [*] --> current : DeclareWorkAuthorisation
  current --> superseded : DeclareWorkAuthorisation new version
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| – | `current` | `DeclareWorkAuthorisation` | All required declarations accepted; residence country valid | Sync `vetting.CheckEligibility(residence_country, region)`; snapshot `eligibility_status` and rule version; update `practitioner_identities.country_of_residence`; emit `profile.work_authorisation.declared` (with `eligibility_status`) |
| `current` | `superseded` | the next `DeclareWorkAuthorisation` | – | Same transaction inserts the new `current` row |

### 3.6 Background check (v1)

```mermaid
stateDiagram-v2
  [*] --> required : RequireBackgroundCheck on staffing.offer.accepted
  required --> consented : StartBackgroundCheck
  required --> declined : DeclineBackgroundCheck
  consented --> submitted : provider data entry complete
  submitted --> in_progress : provider status
  in_progress --> clear : ApplyBackgroundCheckResult clear
  in_progress --> needs_review : ApplyBackgroundCheckResult review
  clear --> expired : ExpireBackgroundCheck
  needs_review --> clear : DecideBackgroundCheckReview clear
  declined --> [*]
  expired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| – | `required` | `RequireBackgroundCheck` (consumer of `staffing.offer.accepted`) | Engagement requires a check; no reusable `clear` check under D-20 | Onboarding step created by 14 from `profile.background_check.required` |
| `required` | `consented` | `StartBackgroundCheck` | Consent copy hash recorded | Time paid (C1) as a fixed paid unit: 17 accrues `pay_subject = background_check` from its rate card on `profile.background_check.completed`, with no work session (`35` R-111) |
| `required` | `declined` | `DeclineBackgroundCheck` | – | Emit `profile.background_check.declined`; 14 explains "other engagements are unaffected" |
| `in_progress` | `clear` / `needs_review` | `ApplyBackgroundCheckResult` (ACL) | – | Emit `profile.background_check.completed`; `needs_review` never ends anything by itself: any adverse action goes through 18 with the legal pre-adverse notice (C4) |
| `needs_review` | `clear` | `DecideBackgroundCheckReview` (staff) | – | DR `BGC/clear` |
| `clear` | `expired` | job | `valid_until < today` | Emit `profile.background_check.expired` |

### 3.7 Taxonomy version

```mermaid
stateDiagram-v2
  [*] --> draft : DraftTaxonomyVersion
  draft --> published : PublishTaxonomyVersion
  published --> superseded : next PublishTaxonomyVersion
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| – | `draft` | `DraftTaxonomyVersion` (staff `taxonomy:configure`) | No other draft | – |
| `draft` | `published` | `PublishTaxonomyVersion` | Slugs unique; retirements have an approver ≠ publisher; no retired field is the only field of an open engagement (sync `labs.ListEngagementListings` check) | Rows become immutable except `status`; `RecordAudit`; emit `profile.taxonomy_version.published` |
| `published` | `superseded` | next publish | – | – |

### 3.8 Registry status

```mermaid
stateDiagram-v2
  [*] --> active : RegisterRegistry
  active --> degraded : health check slow
  degraded --> active : health check ok
  active --> down : health check failed
  degraded --> down : health check failed
  down --> active : health check ok
  active --> retired : RetireRegistry
  down --> retired : RetireRegistry
  retired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| any | `degraded`/`down`/`active` | `profile.check_registry_health` job | Thresholds `profile.registry_health_*` | `status_changed_at`; lookups for `down` registries are deferred to the retry schedule; `profile.registry.status_changed` (audit/analytics only) |
| `active`, `down` | `retired` | `RetireRegistry` (staff) | No coverage row marked default without a replacement | Coverage rows `active_to = now()` |

## 4. Key workflows

### 4.1 Sign-up creates the practitioner and seeds the profile

```mermaid
sequenceDiagram
  participant U as Applicant
  participant E01 as "E-01 apply card"
  participant VET as "12 VET"
  participant IAM as "10 IAM"
  participant PRF as "11 PRF"
  participant OB as Outbox
  U->>E01: name, email, LinkedIn or registry URL
  E01->>VET: StartApplicationIntent
  E01->>IAM: RequestSignIn magic link
  U->>IAM: CompleteSignIn from email
  IAM->>OB: iam.user.created
  OB->>PRF: iam.user.created
  rect rgb(235, 240, 250)
    Note over PRF: one transaction as writer_profile
    PRF->>VET: query GetPendingApplicationIntent by email hash
    PRF->>PRF: insert practitioner, identity, availability, referee pseudonym, links
    PRF->>OB: profile.practitioner.created
  end
  OB->>VET: profile.practitioner.created
  VET->>OB: vetting.application.started
```

1. E-01 stores the intent in 12 (`vetting.application_intents`, ephemeral, 7 days) and asks 10 for a magic link. Under D-13 option "create at submit" the order is the same but `iam.user.created` fires at submit.
2. `CreatePractitioner` runs as the consumer of `iam.user.created` when the sign-up host is `app.` (actor kind practitioner). It reads the intent through 12's query (`03` §2.6 rule 2), never 12's tables.
3. It inserts the aggregate, the empty identity row (`preferred_name` from the intent), the availability row (time zone from the user), professional links (`linkedin` or `registry_listing`) and the `referee_network` pseudonym (generated with retry on unique violation).
4. Failure: if the consumer fails, the outbox retries; `uq_practitioners__user_id` makes the retry idempotent. A missing intent (direct sign-up from M-19) creates the practitioner without seeds.

### 4.2 CV import and parse (E-02)

```mermaid
sequenceDiagram
  participant U as Practitioner
  participant E02 as "E-02 page"
  participant PRF as "11 PRF"
  participant PLT as "26 PLT files"
  participant JOB as "Job runner"
  participant LLM as "Anthropic API"
  participant OB as Outbox
  U->>E02: choose PDF or DOCX
  E02->>PRF: ImportCv
  PRF->>PLT: RegisterUpload cv-documents
  PRF->>OB: profile.cv.uploaded
  U->>PLT: upload to signed URL
  PLT->>OB: platform.file.scanned clean
  OB->>PRF: start parse
  PRF->>JOB: enqueue profile.parse_cv
  JOB->>PLT: IssueSignedUrl read
  JOB->>LLM: document plus extraction prompt, no-training terms
  LLM-->>JOB: structured JSON
  JOB->>PRF: ApplyCvParseResult
  rect rgb(235, 240, 250)
    PRF->>PRF: validate CvParseV1, insert unconfirmed entries
    PRF->>OB: profile.cv.parsed
  end
  E02-->>U: fields appear progressively via Realtime signal
  U->>E02: edit and confirm
  E02->>PRF: ConfirmParsedProfile
  PRF->>OB: profile.profile.updated
```

1. `ImportCv` validates type and size before issuing the signed upload URL (limits are stated in the drop zone, E-02).
2. The scan result comes from 26 (`platform.file.scanned`). Infected → `rejected` with "Try another file".
3. `profile.parse_cv` (Workflow, `02` row 12) calls the `CvParser` port. The Anthropic adapter sends the file as document input with a fixed extraction prompt and a JSON schema; it records `parser_version`. No provider call happens inside a transaction (`00` §10).
4. `ApplyCvParseResult` validates against `CvParseV1`; invalid output counts as a failure. Entries are inserted with `source = cv_parse`, `confirmed_at = null`, and confidence; fields of practice are matched to the taxonomy by slug and synonyms, unmatched ones become `taxonomy_suggestions` drafts the practitioner can submit.
5. Failure paths: no text layer → `parse_failed(no_text_layer)` with "Fill in by hand"; timeout after `profile.cv_parse_timeout_seconds` → `parse_failed(timeout)`, with `RetryCvParse` offered once automatically; provider outage → `dependency` error and manual entry stays available. The page never shows a blank spinner (E-02).
6. `ConfirmParsedProfile` requires a headline role and at least one confirmed field; it computes `years_in_practice` from experience rows when `years_source = computed` (D-69).

### 4.3 Credential added and checked against a registry (E-03, E-07)

```mermaid
sequenceDiagram
  participant U as Practitioner
  participant PRF as "11 PRF"
  participant PLT as "26 PLT"
  participant STD as "18 STD kernel"
  participant JOB as "profile.run_registry_lookup"
  participant REG as "Registry adapter"
  participant OB as Outbox
  U->>PRF: AddCredential
  rect rgb(235, 240, 250)
    PRF->>PRF: encrypt number, HMAC duplicate check
    PRF->>PLT: StartClock SLA-CRED-VERIFY
    PRF->>OB: profile.credential.added
  end
  OB->>PRF: StartCredentialCheck
  PRF->>JOB: enqueue lookup with coverage row
  JOB->>REG: lookup claim
  alt registry answers with exact match
    REG-->>JOB: status active, expiry, raw response
    JOB->>PLT: store snapshot file with SHA-256
    JOB->>PRF: RecordCredentialVerification verified, system
    rect rgb(235, 240, 250)
      PRF->>STD: AttachEvidence snapshot
      PRF->>STD: RecordDecision CRED verify
      PRF->>PLT: StopClock
      PRF->>OB: profile.credential.verified
    end
  else partial match such as name
    JOB->>PRF: RecordCredentialVerification needs_attention name_mismatch
    PRF->>PLT: PauseClock waiting_for_practitioner
    PRF->>OB: profile.credential.needs_attention
  else registry down or timeout
    JOB->>PRF: record registry_unavailable, schedule retry
    Note over PRF: clock keeps running, E-07 shows reason and new date
  end
```

1. Coverage resolution picks the default `registry_coverages` row for (credential type, jurisdiction). No row → `document_review` method and A-04 queue.
2. For `registry_api` the adapter returns a normalised `RegistryResponse` plus the raw body. The job writes the raw body and a rendered capture to the `evidence` bucket and registers it (`platform.RegisterUpload`), then calls the command with the file ID. Evidence is registered with 18 through `AttachEvidence` inside the command transaction, so the hash is immutable.
3. Automatic `verified` requires `match_summary` exact on name (or verified name-on-credential), number and status `active`, and no discipline flag. Anything else goes to a person: partial match → `needs_attention` (practitioner can fix); discipline flag → A-04 with `profile.credential.discipline_flag_found` to 25 (never an automatic decline, A-04).
4. Retries for `registry_unavailable` follow `profile.registry_retry_schedule` (default 15 min, 1 h, 4 h, then daily) and surface on A-04 after the second failure.
5. Duplicate HMAC on another account emits `profile.credential.duplicate_detected` (a T&S signal); the claim continues to be checked normally and the practitioner sees nothing different until 18 opens a review (C4).

### 4.4 Manual verification at the A-04 desk

```mermaid
sequenceDiagram
  participant S as "Verification officer"
  participant A04 as "A-04 desk"
  participant PRF as "11 PRF"
  participant CAP as "Lookup capture tool"
  participant STD as "18 STD kernel"
  participant S2 as "Second approver"
  participant OB as Outbox
  S->>A04: open next credential
  A04->>PRF: ListCredentialQueue, GetCredentialCase
  S->>PRF: RevealPii purpose verification
  PRF->>OB: audit via RecordAudit
  S->>CAP: manual registry lookup
  CAP->>PRF: capture URL, time, screenshot as file
  alt verified or verified with note
    S->>PRF: RecordCredentialVerification
    PRF->>STD: AttachEvidence and RecordDecision
    PRF->>OB: profile.credential.verified
  else unable to verify
    S->>PRF: RecordCredentialVerification unverifiable with what we tried
    PRF->>STD: RecordDecision CRED unverifiable
    PRF->>OB: profile.credential.unverifiable
  else suspected forgery
    S->>PRF: ProposeForgeryReferral
    S2->>PRF: approve as second approver
    PRF->>STD: RecordDecision CRED refer_forgery two person
    PRF->>OB: profile.credential.forgery_suspected
  end
```

1. The desk shows the claim as entered, the registry result with per-field match text, and manual evidence. Documents are masked until `RevealPii` (purpose from the list: verification, payment, legal request, safety), which writes `platform.audit_log` (A §0.8).
2. Manual registry lookups use the capture tool (a server-side fetch-and-render of the registry URL, with time and URL stamped), so staff never upload their own screenshots (A-04 "tamper-evident").
3. `unverifiable` never declines the applicant: 12 shows it on A-03 with a "what else would verify this" template (A-04 states).
4. Forgery referral is two-person: `ProposeForgeryReferral` stores the proposal on the verification draft (`credential_verifications` row is written only on approval); the approver must differ and must not be excluded (`standing.ComputeConflictExclusions`).
5. Failure: conflict or missing evidence returns `precondition` with the checklist of what is missing (`00` §11).

### 4.5 Identity verification with hand-off and manual review (E-06)

```mermaid
sequenceDiagram
  participant U as Practitioner
  participant E06 as "E-06 page"
  participant PRF as "11 PRF"
  participant IDV as "Didit via IdentityVerification port"
  participant PLT as "26 webhook inbox"
  participant OB as Outbox
  U->>E06: Start verification
  E06->>IDV: startSession before transaction
  IDV-->>E06: session ref, hosted flow URL, QR link
  E06->>PRF: StartIdentityVerification with session ref
  PRF->>OB: profile.identity_verification.started
  U->>IDV: capture on phone or desktop
  IDV->>PLT: webhook signed
  PLT->>PRF: ApplyIdentityVerificationResult
  alt passed
    PRF->>PRF: lock legal name, set vendor_data_delete_on
    PRF->>OB: profile.identity_verification.passed
    E06-->>U: Identity confirmed on date
  else failed below limit
    PRF->>OB: profile.identity_verification.failed attempt n
    E06-->>U: specific reason and Try again, attempt n of max
  else failed at limit
    PRF->>PRF: RequestManualIdentityReview max_attempts
    PRF->>OB: profile.identity_verification.manual_review_requested
    E06-->>U: A person reviews by date, never a lockout
  end
```

1. The vendor flow is skinned with our tokens and opened in a modal or on the phone via QR; `handoff_state` drives the desktop live status through a Realtime signal (re-read by query, `00` §10).
2. Retention and purpose are rendered on the page from `C15.idv_vendor_retention_days` and the vendor name in config, the same source as the privacy notice (S-14, ADR-0005 decision 3).
3. Webhooks are verified by 26's `platform.ReceiveWebhook`, which applies an **ingest-time allowlist** for Didit (provider marked `pii:sensitive`): only the verified envelope with session reference, status, event ID and check outcomes is stored, under retention category `webhook_payload_didit` (short, D-08). When 11 needs more detail, the ACL fetches it from the vendor API and never persists it (`35` R-092). The handler maps vendor statuses to ours and is idempotent on (`provider`, `vendor_session_ref`, vendor event ID).
4. If the webhook never arrives, `profile.reconcile_identity_sessions` polls `getResult` for sessions in `started`/`processing` older than `profile.idv_poll_after_minutes`.
5. Name mismatch with the profile (E-06 state) opens a choice: edit the profile name, or request manual review with `name_mismatch`.
6. Accessibility route: "Can't complete a video selfie? Choose manual review" calls `RequestManualIdentityReview(accessibility)` directly (E-06 accessibility).
7. Manual and accessibility reviews never store identity-document images (`35` R-091, ADR-0025): the officer asks for a second Didit session in a document-only or assisted flow (no liveness), or runs a live video check with no recording, then records the outcome and the Didit session reference. If the D-43 review shows Didit cannot run a document-only flow, the fallback is an encrypted, officer-only bucket with `C15.manual_idv_document_retention_days`, recorded as an amendment to ADR-0005.

### 4.6 Work authorisation and eligibility (E-08)

```mermaid
flowchart TD
  A["Practitioner selects residence country"] --> B["Query vetting.CheckEligibility"]
  B -->|eligible| C["Show declarations and jurisdiction questions"]
  B -->|not_yet| D["Inline not-yet message with reason category and S-11 route"]
  B -->|not_possible| E["Sanctions statement, no waitlist"]
  C --> F["DeclareWorkAuthorisation"]
  D --> F2["Practitioner may still declare to record residence"]
  F2 --> F
  F --> G["Insert version, supersede previous, snapshot eligibility"]
  G --> H["Emit profile.work_authorisation.declared"]
  H --> I["12 updates application step, ineligible goes to a human decision"]
  H --> J["14 and 17 read current residence on next use"]
```

1. The eligibility check is shown at the select, before submit (E-08). The server re-checks inside `DeclareWorkAuthorisation` and snapshots the result and rule version.
2. An ineligible declaration is recorded, not refused, so the practitioner's residence is true on file; 12 does not auto-decline (C8), it routes the application to a human with reason category `eligibility` (see `12_vetting_qualification.md` §4).
3. Legal-name differences from the IDV result are a separate command (`RequestLegalNameChange`, §5.1), reviewed by a person (E-08 "Legal-name change: a short reason field, reviewed by a person").
4. Tax forms are not collected here (E-08 "Tax forms come later"); 17 owns them.

### 4.7 Expiry and scheduled re-checks

```mermaid
flowchart LR
  CRON["Daily 02:15 UTC"] --> EXP["profile.expire_credentials"]
  CRON --> RCK["profile.recheck_credentials"]
  EXP -->|"expires_on before today"| X1["ExpireCredential, DR CRED expire"]
  X1 --> X2["profile.credential.expired"]
  X2 --> X3["12 marks dependent steps, 14 pauses briefs needing it, 22 notifies"]
  RCK -->|"next_recheck_on reached"| R1["new scheduled_recheck verification row"]
  R1 --> R2["registry lookup as in 4.3"]
  R2 -->|"lapsed at registry"| X1
  R2 -->|"still active"| R3["verified kept, next_recheck_on moved"]
```

1. A scheduled re-check never downgrades the credential while it runs; only a registry result of lapsed, or the expiry date, moves it to `expired`.
2. The notice copy follows D-42: "Your licence expired on [date]. Renewed? Update it." It is a normal notification, not an account review (no DR family `RESTRICT`).
3. Lapsed credentials on the Record are shown by 19 as "Was active until" (D-18).

### 4.8 Account deletion and erasure

```mermaid
sequenceDiagram
  participant IAM as "10 IAM"
  participant OB as Outbox
  participant PRF as "11 PRF"
  participant RET as "app_retention executor"
  participant IDV as "Didit"
  participant PLT as "26 PLT kernel"
  IAM->>OB: iam.account_deletion.completed with closure_id
  OB->>PRF: ClosePractitioner
  PRF->>PLT: IsUnderLegalHold practitioner scope
  PRF->>OB: profile.practitioner.closed
  PRF->>RET: enqueue profile.erase_practitioner_pii
  RET->>RET: null PII columns, delete CV files and credential documents not held
  RET->>IDV: deleteSubjectData for every session ref
  RET->>RET: retire pseudonyms
  RET->>PLT: RecordDeletionReceipt account_deletion, closure_id, erased or held
```

1. Erased: `practitioner_identities` values, `professional_name`, CV files and parsed payloads, experience and education rows, links, credential numbers and documents, `name_on_credential`, `work_authorisation_texts` rows, pool index row. 11 is a registered eraser (`35` R-123): it checks `platform.IsUnderLegalHold` first (held rows are deferred with a `held` receipt and a `platform.retention_deferrals` row, R-122) and reports `platform.RecordDeletionReceipt(kind = 'account_deletion', closure_id, module = 'profile', status)` so 10 can close the account.
2. Kept (pseudonymous, for ledgers): `practitioners.id`, credential type, field and verification result rows (needed for Record verify codes issued before deletion, D-08 "valid at issue"), DR references.
3. Retention for evidence snapshots follows D-08; the companion text rows in 18 are deleted by `app_retention` (`00` §8.4).

### 4.9 Tenant pseudonym issuance

```mermaid
flowchart TD
  A["staffing.offer.sent or v1 directory batch"] --> B{"pseudonym exists for practitioner and lab?"}
  B -->|yes| C["no-op, idempotent"]
  B -->|no| D["generate random P-XXXX code"]
  D --> E{"unique within lab scope?"}
  E -->|no, retry up to 8| D
  E -->|yes| F["insert pseudonym row"]
  F --> G["lab-facing queries resolve the code"]
```

1. A tenant pseudonym exists before any lab-facing view can show the practitioner: offers precede placements and briefs (14, 15). The v1 directory (L-08, D-78) uses `profile.ensure_tenant_pseudonyms` for the visible pool.
2. Lab-facing queries in other modules call `profile.GetPseudonyms(lab_org_id, practitioner_ids)`; if a code is missing the caller renders "pending" and raises an ops alert (never a name).

## 5. Commands, queries, events

Error codes use the prefix `PROFILE.`. All commands validate input with zod and check `lock_version` on mutable aggregates (`00` §8.5). "DR" means the command calls `standing.RecordDecision` in its transaction; the reason-code family is named.

### 5.1 Commands

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `profile.CreatePractitioner` | system (consumer of `iam.user.created`) | `user_id`, `locale`, `time_zone` | Actor kind practitioner on the user; no existing row | Practitioner + identity + availability + `referee_network` pseudonym; seeds from `vetting.GetPendingApplicationIntent`; emit `profile.practitioner.created` | `PROFILE.ALREADY_EXISTS` (treated as success) | Natural key `user_id` | S-02 → E-02 |
| `profile.ImportCv` | practitioner (own) | `file_name`, `mime_type`, `size_bytes` | Type allow-list; size ≤ `profile.cv_max_bytes` | New `cv_documents` row (`uploaded`); supersede previous; `platform.RegisterUpload`; emit `profile.cv.uploaded` | `PROFILE.CV_TYPE_NOT_ALLOWED`, `PROFILE.CV_TOO_LARGE` (validation, actual size in details) | `idempotency_key` | E-02 |
| `profile.ApplyCvParseResult` | system (`profile.parse_cv`) | `cv_document_id`, `payload` or `failure_code`, `parser_version` | CV in `parsing` | `parsed` or `parse_failed`; unconfirmed entries; emit `profile.cv.parsed` or `profile.cv.parse_failed` | `PROFILE.CV_PARSE_SCHEMA_INVALID` | (`cv_document_id`, `parser_version`) | E-02 |
| `profile.RetryCvParse` | practitioner, system | `cv_document_id` | `parse_failed` with retryable code; retries < `profile.cv_parse_max_retries` | → `parsing`; enqueue job | `PROFILE.CV_PARSE_NOT_RETRYABLE` | `idempotency_key` | E-02 |
| `profile.ConfirmParsedProfile` | practitioner | headline role and org, entry IDs with edits, field selections, `still_accurate` flag | Headline present; ≥ 1 field | Entries confirmed; `profile_confirmed_at` (or `profile_reconfirmed_at`); computed years; emit `profile.profile.updated` | `PROFILE.HEADLINE_REQUIRED`, `PROFILE.FIELD_REQUIRED` | `lock_version` | E-02 |
| `profile.UpdateProfile` | practitioner | section (`identity`, `experience`, `education`, `languages`, `links`), changes | Locked fields rejected (legal name after IDV) | Rows updated; emit `profile.profile.updated` with `sections` | `PROFILE.FIELD_LOCKED` (with reason and route) | `lock_version` | E-02, E-47 |
| `profile.SetFields` | practitioner | `[field_id, years, years_source, is_current, is_primary]` | Fields active in current taxonomy; one primary | Upsert/remove `practitioner_fields`; emit `profile.profile.updated` (`sections = fields`) | `PROFILE.FIELD_RETIRED` | `lock_version` | E-03, E-47 |
| `profile.SuggestTaxonomyEntry` | practitioner | `kind`, `text` | Text ≤ 300 | `taxonomy_suggestions` row; staff queue | – | `idempotency_key` | E-02, E-03 |
| `profile.AddCredential` | practitioner | `credential_type_id`, `jurisdiction_code`, `issuer_name`, `number`, `dates`, `field_id`, optional `document_upload` | Type active; number when required; no own duplicate | → `submitted`; encrypt; HMAC; cross-account duplicate signal; `StartClock(SLA-CRED-VERIFY)`; emit `profile.credential.added` | `PROFILE.CREDENTIAL_DUPLICATE` (links existing), `PROFILE.NUMBER_REQUIRED` | (`practitioner_id`, `number_hmac`) | E-03 |
| `profile.UpdateCredential` | practitioner | `credential_id`, changed fields, new document | Not `withdrawn` | → `checking`; new clock; new verification row; emit `profile.credential.updated` | `PROFILE.CREDENTIAL_WITHDRAWN` | `lock_version` | E-03, E-07, E-47 |
| `profile.WithdrawCredential` | practitioner | `credential_id` | Not `withdrawn` | → `withdrawn`; `StopClock`; emit `profile.credential.withdrawn` | – | `lock_version` | E-03 |
| `profile.ResolveCredentialAttention` | practitioner | `credential_id`, `resolution` (`confirm_name` + explanation, `name_change_document`, `corrected_number`) | Status `needs_attention` | → `checking`; `ResumeClock`; emit `profile.credential.updated` | `PROFILE.NOT_NEEDS_ATTENTION` | `lock_version` | E-03, E-07 |
| `profile.StartCredentialCheck` | system | `credential_id` | Status `submitted` or re-check due | → `checking`; `pending` verification row; enqueue lookup or A-04 routing | – | (`credential_id`, `attempt_kind`, clock ID) | – |
| `profile.RecordCredentialVerification` | system (exact `registry_api` match, `expired`), staff `verification_officer` | `credential_id`, `method`, `result`, `evidence_file_id`, `evidence_grade`, `registry_id`, `match_summary`, `note`, `reason_code` | Rules in §3.3; human for `unverifiable`; field scope `credentials:decide` covers `field_id`; actor not excluded | Verification row; status change; **DR** family `CRED-VERIFY` (`CRED/verify`, `CRED/request_info`, `CRED/unverifiable`, `CRED/expire`); `AttachEvidence`; clock stop/pause; emits per §5.3 | `PROFILE.EVIDENCE_REQUIRED`, `PROFILE.METHOD_REQUIRED`, `PROFILE.HUMAN_ACTOR_REQUIRED`, `PROFILE.CONFLICT_EXCLUDED` (precondition) | `idempotency_key` | A-04 |
| `profile.ProposeForgeryReferral` | staff `verification_officer` | `credential_id`, `evidence_file_id`, `reasoning` | Status `checking`; no pending proposal | Sets `pending_referral_*`; two-person banner on A-04 | `PROFILE.REFERRAL_PENDING` | `lock_version` | A-04 |
| `profile.ApproveForgeryReferral` | staff `ts_lead` or `verification_officer` ≠ proposer | `credential_id`, `approve` bool | Pending proposal; approver ≠ proposer, not excluded | On approve: verification row `forgery_referred`; **DR** `CRED/refer_forgery` with `second_approver_id`; `PauseClock(referred_to_trust_and_safety)`; emit `profile.credential.forgery_suspected`. On reject: clear proposal, audit | `PROFILE.SAME_APPROVER`, `PROFILE.CONFLICT_EXCLUDED` | `idempotency_key` | A-04 |
| `profile.ExpireCredential` | system (`profile.expire_credentials`) | `credential_id`, `basis` (`expiry_date`, `registry_lapsed`) | Status `verified` | → `expired`; **DR** `CRED/expire` (system, rule version); emit `profile.credential.expired` | – | (`credential_id`, `expires_on`) | E-07 |
| `profile.StartIdentityVerification` | practitioner | `vendor_session_ref`, `provider`, `handoff` | No open session; attempts below limit or re-verification required | `identity_verifications` (`started`); emit `profile.identity_verification.started` | `PROFILE.IDV_SESSION_OPEN`, `PROFILE.IDV_ALREADY_VERIFIED`, `PROFILE.IDV_ATTEMPTS_EXHAUSTED` (routes to manual review) | (`provider`, `vendor_session_ref`) | E-06, E-20 |
| `profile.ApplyIdentityVerificationResult` | system (ACL from `platform.webhook_inbox` or poll) | `provider`, `vendor_session_ref`, vendor event ID, normalised result | Session exists and not terminal | Status per §3.4; on pass **DR** `IDV/pass`; lock legal name; set `vendor_data_delete_on`; emits; auto manual review at limit | `PROFILE.IDV_SESSION_UNKNOWN` (dead-letter + alert) | Vendor event ID | E-06 |
| `profile.RequestManualIdentityReview` | practitioner, system | `reason` | No open manual review | `in_review` row; due date; emit `profile.identity_verification.manual_review_requested` | `PROFILE.IDV_REVIEW_OPEN` | `idempotency_key` | E-06 |
| `profile.DecideManualIdentityReview` | staff `verification_officer` (+ second approver for `refer`) | `identity_verification_id`, `outcome` (`pass`, `request_check`, `refer`), `requested_check_code`, `reasoning`, `check_reference` (Didit session ref, or live-video-check note; never an image) | Status `in_review`; not excluded | Per §3.4; **DR** family `IDV` (`IDV/manual_pass`, `IDV/request_check`, `IDV/refer_ts`) (`35` R-091) | `PROFILE.SAME_APPROVER`, `PROFILE.EVIDENCE_REQUIRED` | `idempotency_key` | A-04 (identity tab) |
| `profile.RequestLegalNameChange` | practitioner | `new_legal_name`, `reason` | Legal name locked | Store `pending_legal_name`; require a new IDV session (`StartIdentityVerification` allowed again) | `PROFILE.NAME_CHANGE_PENDING` | `lock_version` | E-08, E-47 |
| `profile.ApplyLegalNameChange` | system (on IDV pass with matching name), staff (manual) | `practitioner_id`, `identity_verification_id` | Pending name matches the verified document, or staff decided | Legal name updated; **DR** `IDV/name_change`; emit `profile.profile.updated` (`sections = identity`) | `PROFILE.NAME_MISMATCH` | (`practitioner_id`, `identity_verification_id`) | E-08 |
| `profile.DeclareWorkAuthorisation` | practitioner | residence, tax residence, declarations with copy hashes, jurisdiction answers | Required declarations accepted; answers valid for jurisdiction | New `current` version; supersede previous; eligibility snapshot (sync `vetting.CheckEligibility`); emit `profile.work_authorisation.declared` | `PROFILE.DECLARATION_REQUIRED`, `PROFILE.JURISDICTION_ANSWERS_INVALID` | `idempotency_key` | E-08 |
| `profile.RequireBackgroundCheck` (v1) | system (consumer of `staffing.offer.accepted`) | `offer_id`, `engagement_id` | Engagement requires check; no reusable `clear` | `required` row; emit `profile.background_check.required` | – | (`practitioner_id`, `engagement_id`) | E-10, E-20 |
| `profile.StartBackgroundCheck` (v1) | practitioner | `background_check_id`, consent sections opened, consent copy hash | `required` | → `consented`; provider session; emit `profile.background_check.started` | `PROFILE.CONSENT_REQUIRED` | `lock_version` | E-10 |
| `profile.DeclineBackgroundCheck` (v1) | practitioner | `background_check_id` | `required` | → `declined`; emit `profile.background_check.declined` | – | `lock_version` | E-10 |
| `profile.ApplyBackgroundCheckResult` (v1) | system (ACL) | provider ref, result | `in_progress` | → `clear` / `needs_review`; emit `profile.background_check.completed` | – | provider event ID | E-10 |
| `profile.DecideBackgroundCheckReview` (v1) | staff `verification_officer` | `background_check_id`, outcome, reasoning | `needs_review` | `clear` with **DR** `BGC/clear`, or referral to 18 account review (adverse route is 18's `OpenAccountReview`, with the legal pre-adverse notice) | `PROFILE.EVIDENCE_REQUIRED` | `idempotency_key` | A-04 |
| `profile.SetAvailability` | practitioner | `hours_band`, `time_zone`, `start_on`, `working_windows_mask`, `preferred_engagement_types` | Valid IANA zone | Update availability; emit `profile.availability.changed` | `PROFILE.TIME_ZONE_INVALID` | `lock_version` | E-04, E-47 |
| `profile.SetPrivateMinimumRate` | practitioner | `amount_minor`, `currency` or clear | Currency in `platform.currencies` | Update; emit `profile.availability.changed` (`min_rate_changed = true`, no amount in payload) | – | `lock_version` | E-04, E-47 |
| `profile.PauseLookingForWork` | practitioner | `until`, `reason` | `until` in the future, ≤ `profile.max_pause_days` | Set pause; emit `profile.looking_for_work.paused` | – | `lock_version` | E-47, E-48 |
| `profile.ResumeLookingForWork` | practitioner, system (job at `until`) | – | Paused | Clear pause; emit `profile.looking_for_work.resumed` | – | `lock_version` | E-47 |
| `profile.ClaimHandle` | practitioner | `handle` | Pattern `^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$` (`35` R-014); not reserved (`platform.config_parameters` `profile.reserved_handles`); unique | Set handle; emit `profile.handle.claimed` (19 creates `public_handles` visibility, default not indexed) | `PROFILE.HANDLE_TAKEN`, `PROFILE.HANDLE_RESERVED` | `lock_version` | E-36 (via 19), E-47 |
| `profile.EnsurePseudonym` | system (consumer of `staffing.offer.sent`; batch job) | `practitioner_id`, `audience_type`, `scope_id` | Practitioner `active` | Insert if missing (retry on code collision); emit nothing (internal) | `PROFILE.PSEUDONYM_SPACE_EXHAUSTED` (alert; length parameter raised) | Natural key | – |
| `profile.DraftTaxonomyVersion` / `profile.PublishTaxonomyVersion` | staff `taxonomy:configure` (+ approver for retirements) | changes; `change_summary` | §3.7 guards | Version published; `RecordAudit`; emit `profile.taxonomy_version.published` | `PROFILE.TAXONOMY_SLUG_CONFLICT`, `PROFILE.FIELD_IN_USE` | `lock_version` | A-04 (coverage tab), admin |
| `profile.ResolveTaxonomySuggestion` | staff `taxonomy:configure` | `suggestion_id`, outcome, `field_id` | Open | Status; notify the practitioner | – | `lock_version` | A-04 |
| `profile.UpsertRegistry` / `profile.SetRegistryCoverage` / `profile.RetireRegistry` | staff `taxonomy:configure` | registry fields; coverage rows | Adapter exists when `kind = api` | Rows; `RecordAudit`; emit `profile.registry_coverage.changed` | `PROFILE.ADAPTER_UNKNOWN` | `lock_version` | A-04 coverage tab |
| `profile.RevealPii` | staff with `profiles:reveal_pii` | `practitioner_id`, `fields`, `purpose` | Purpose from list; grant scope | Returns values via `security definer` function; `RecordAudit` (and lab-audit mirror when client-relevant, L-19) | `PROFILE.PURPOSE_REQUIRED` | none (each reveal logged) | A-03, A-04 |
| `profile.ClosePractitioner` | system (consumer of `iam.account_deletion.completed`) | `practitioner_id` | `active` | → `closed`; enqueue erasure; emit `profile.practitioner.closed` | – | Natural key | – |
| `profile.ErasePractitionerPii` | `app_retention` job | `practitioner_id` | `closed` | §4.8; deletion receipts; vendor deletion | – | (`practitioner_id`) | – |

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `profile.GetProfile` | practitioner (own); staff `profiles:read_masked` | Identity (masked for staff), headline, entries, fields, languages, links, confirmation dates | Owner; staff masked unless revealed | E-02, E-47, A-03 |
| `profile.GetVerificationStatus` | practitioner; 12; staff | Per credential: status, method, registry name, track dates, expected date, attention text; identity status and date; work-auth status | Owner; staff scoped | E-07, E-05, E-47 |
| `profile.GetReusableSteps` | 12 (sync), 14 (sync) | For step kinds `profile`, `credentials`, `identity`, `work_authorisation`, `background_check`: `status`, `done_at`, `reusable_until`, `blocking_reason` | System or owner | E-05, E-20 |
| `profile.EvaluateCredentialRequirements` | 12, 14, E-03 | Requirement list → met/unmet with the matching credential and its status | Owner or system | E-03, E-05 |
| `profile.GetCredentialCase` | staff `credentials:read` | Claim, registry results with match text, manual evidence (masked), history, SLA clock | Staff scoped by field | A-04 |
| `profile.ListCredentialQueue` | staff `credentials:read` | Queue rows: type, issuer, jurisdiction, method available, submitted, SLA, assignee; filters | Staff scoped by field | A-04, A-02 filter |
| `profile.ListIdentityReviews` | staff `identity_checks:read` | Manual reviews with attempts, failure codes, due dates | Staff | A-04 identity tab |
| `profile.GetRegistryCoverage` | public, staff | Registries per country and credential type with method and turnaround | Public | A-04 coverage tab, E-03, M-37 |
| `profile.GetAvailability` | practitioner; 14 (sync, matching) | Availability incl. min rate for matching only | Owner; system. Never lab actors | E-04, E-47 |
| `profile.GetPseudonyms` | 13, 14, 15, 16, 21 (sync) | `practitioner_id → code` for one audience scope | System; lab-facing callers must not return `practitioner_id` (X10 contract test) | L-07–L-16, W-05 |
| `profile.GetPseudonymousProfile` (v1) | lab members `network:read` | Pseudonym, fields, years band, languages, verified credentials (type, issuer type, method, date, status) | Tenant scope; suppressed if the result set n < 5; no names, country or contact | L-09 |
| `profile.CountVerifiedPool` | lab members (`projects:read`), 13, 14, 20 | Counts: matching verified, active in last 30 days, available ≥ N h/week, per-requirement funnel | `suppressSmallN(n, 5)` for lab callers (`00` §4) | L-02, L-07, L-08 |
| `profile.GetTaxonomy` | public, all modules | Current published fields and credential types (with version) | Public | E-02, E-03, L-02, M-03, M-04 |
| `profile.GetIdentitySummary` | 12, 17 (sync) | Legal name presence, residence and tax residence countries, IDV status | System | E-05, E-33 |
| `profile.ListRecordCredentials` | 19 (sync) | The practitioner's `verified` credentials for the Record: type, issuer type, field, method, `evidence_grade`, verified date, status (`expired` shown as "Was active until"); 19 renders them live and snapshots them into signed PDFs (`35` R-068, R-070) | Owner or system; respects 19's entry visibility | E-35, E-36, `/r/<handle>` |
| `profile.GetCohortAttributes` | 16 (sync, cohort fairness checks) | Per practitioner: field, sub-field, `region_group` (never the country) and practice setting; level comes from 19 (`35` R-070) | System only; results never returned to lab actors | A-11 |
| `profile.GetCredentialMix(lab_org_id, pseudonym set)` | 21 (sync, datasheet "Who" section) | Credential type × verification method counts, years-in-practice distribution, languages and practice-setting mix, with `suppressSmallN` (cells under k merged) (`35` R-070) | System; aggregates only | L-16 via 21 |
| `profile.ExportPractitionerData(practitioner_id)` | 10 (`DataExportWorkflow`) | This module's `34` §9.4 parts: profile, CV files, credentials and verification history, identity verification results (no images), work-authorisation versions with their texts, availability, pseudonyms (`35` R-125) | System | E-49 |

### 5.3 Events published

**Consumers columns follow `35` R-032 to R-035:** the consumer's §5.4 (`subscribers.ts`) is normative and this column is informational, regenerated from the subscriber registries; links with no handler in the consumer were struck and handlers the consumer runs were added. "(20)" means 20 reads the fact through a reporting view and does not subscribe (R-033). "22" means a notification type in 22's catalogue lists the event (R-034). 25 receives T&S signal sources through `RecordSignal` (R-048).

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `profile.practitioner.created` | 1 | Practitioner created | `practitioner_id`, `user_id` | 10 (`actor_kinds_held`), 12 (convert intent), 14, (20) `profile.rv_practitioner_dimensions`; `is_urgent` |
| `profile.practitioner.closed` | 1 | Account deletion completed | `practitioner_id` | 12 |
| `profile.cv.uploaded` | 1 | CV registered | `cv_document_id` | audit/analytics only |
| `profile.cv.parsed` | 1 | Parse succeeded | `cv_document_id`, `fields_found_count`, `parser_version` | 12 (refresh checklist) |
| `profile.cv.parse_failed` | 1 | Parse failed | `cv_document_id`, `failure_code` | 22 (`profile.cv_parse_failed`, only if the practitioner left the page; integration round 2) |
| `profile.profile.updated` | 1 | Profile sections changed or confirmed | `practitioner_id`, `sections[]`, `confirmed` bool | 12, 14 (matching), (20) `profile.rv_practitioner_dimensions` |
| `profile.credential.added` | 1 | Credential submitted | `credential_id`, `credential_type_id`, `field_id`, `jurisdiction_code` | own (start check), 12 |
| `profile.credential.updated` | 1 | Credential changed or attention resolved | `credential_id`, `status` | 12 |
| `profile.credential.verified` | 1 | Verified (any method) | `credential_id`, `credential_type_id`, `field_id`, `method`, `evidence_grade`, `verified_at`, `expires_on` | 12, 14, 19 (capability cache; the Record reads credentials live, R-068), (20) `profile.rv_credentials`, 22 (`profile.verification_update`; resolves `profile.credential_needs_attention`) |
| `profile.credential.needs_attention` | 1 | Practitioner action needed | `credential_id`, `attention_code` | 12, 14, 22 (`profile.credential_needs_attention`, action needed) |
| `profile.credential.unverifiable` | 1 | Staff could not verify | `credential_id`, `decision_record_id` | 12, 22 (`profile.verification_update`) |
| `profile.credential.forgery_suspected` | 1 | Two-person referral approved | `credential_id`, `decision_record_id` | 25 (`RecordSignal`, open case) |
| `profile.credential.discipline_flag_found` | 1 | Registry shows a discipline flag | `credential_id`, `registry_id` | 25 (`RecordSignal`, R-048) |
| `profile.credential.duplicate_detected` | 1 | Same normalised number on another account | `credential_id`, `other_credential_id` | 25 (`RecordSignal`, R-048) |
| `profile.credential.expired` | 1 | Expired by date or registry | `credential_id`, `basis`, `decision_record_id` | 12, 14, 15 (`RecheckEligibility`, R-047), 19, 22 (`profile.verification_update`) |
| `profile.credential.withdrawn` | 1 | Practitioner withdrew | `credential_id` | 12, 22 (resolves `profile.credential_needs_attention`) (19 struck: it reads credentials live, R-068) |
| `profile.identity_verification.started` | 1 | Session started | `identity_verification_id`, `attempt_no` | analytics only |
| `profile.identity_verification.passed` | 1 | Provider or manual pass | `identity_verification_id`, `method`, `document_country` | 12, 14, 22 (`profile.verification_update`) |
| `profile.identity_verification.failed` | 1 | Provider fail | `identity_verification_id`, `attempt_no`, `failure_code` | 12 (step status), 25 |
| `profile.identity_verification.manual_review_requested` | 1 | Manual review opened | `identity_verification_id`, `reason`, `due_at` | 12 (step shows "with a person"), 22 (`profile.verification_update`) |
| `profile.identity_verification.referred` | 1 | Two-person referral to T&S | `identity_verification_id`, `decision_record_id` | 25 (`RecordSignal`, R-048) |
| `profile.work_authorisation.declared` | 1 | New declaration | `work_authorisation_id`, `residence_country`, `tax_residence_country`, `eligibility_status` | 12, 14, 17 (rail and contracting entity) |
| `profile.background_check.required` / `.started` / `.declined` / `.expired` (v1) | 1 | Per §3.6 | `background_check_id`, `engagement_id`, `status` | 12, 14 (`onBackgroundCheckChanged`: E-20 `client_checks` step, integration round 2), 22 (`profile.background_check_update`) |
| `profile.background_check.completed` (v1) | 1 | Per §3.6 | `background_check_id`, `engagement_id`, `status` | 12, 14 (`onBackgroundCheckChanged`, integration round 2), 17 (fixed paid unit `background_check`, R-111), 22 (`profile.background_check_update`) |
| `profile.availability.changed` | 1 | Availability or minimum rate changed | `practitioner_id`, `hours_band`, `min_rate_changed` bool | 14 (matching), (20) `profile.rv_availability` |
| `profile.looking_for_work.paused` / `.resumed` | 1 | Snooze set or cleared | `practitioner_id`, `until` | 14 |
| `profile.handle.claimed` | 1 | Handle set | `practitioner_id`, `handle` | 19 |
| `profile.taxonomy_version.published` | 1 | Taxonomy published | `version_no`, `added`, `retired` counts | (20) reporting views; audit/analytics only, no subscriber |
| `profile.registry_coverage.changed` | 1 | Coverage changed | `credential_type_id`, `jurisdiction_code` | audit/analytics only |

Struck per R-032 (no handler in the consumer): 22 from `profile.practitioner.created`; 14 and 19 from `profile.practitioner.closed` (both erase on `iam.account_deletion.completed`); 14 from the background-check events (restored in integration round 2: 14's `onBackgroundCheckChanged` drives the E-20 `client_checks` step, v1); 13, 14 and 23 from `profile.taxonomy_version.published` and 23 from `profile.registry_coverage.changed` (they read `GetTaxonomy` and `GetRegistryCoverage` at render time).

Events added beyond `03_domain_model.md` §3.2: `profile.practitioner.closed`, `profile.cv.uploaded`, `profile.cv.parse_failed`, `profile.credential.updated`, `profile.credential.withdrawn`, `profile.credential.discipline_flag_found`, `profile.credential.duplicate_detected`, `profile.identity_verification.started`, `profile.identity_verification.manual_review_requested`, `profile.identity_verification.referred`, the background-check lifecycle events, `profile.handle.claimed`, `profile.taxonomy_version.published`, `profile.registry_coverage.changed` (open question 2, resolved by `35` R-024 and R-031: `31` §3 is the registry).

### 5.4 Events consumed

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `iam.user.created` | 10 | `CreatePractitioner` | Creates the aggregate for practitioner sign-ups (§4.1); the event is `is_urgent`, so it arrives within seconds (`35` R-069) | Retry with backoff; idempotent on `user_id`; dead letter alerts (sign-up blocked) |
| `iam.account_deletion.completed` | 10 | `ClosePractitioner` → `ErasePractitionerPii` | §4.8; registered eraser: `IsUnderLegalHold` check, then `RecordDeletionReceipt` with `closure_id` (`35` R-122, R-123) | Retry; erasure job is resumable per table; missed deadline alerts (D-08); a missing receipt keeps 10's closure in `erasing` |
| `staffing.offer.sent` | 14 | `EnsurePseudonym(lab_org)` | Tenant pseudonym exists before lab views | Retry; lab views show "pending" on miss |
| `staffing.offer.accepted` | 14 | `RequireBackgroundCheck` (v1) | Client-required check row | Retry |
| `platform.file.scanned` | 26 | CV and credential-document scan results | CV → `parsing` (`clean`) or `rejected` (`blocked`, `35` R-023); credential document → available to A-04 | Retry |
| `pay.pay_line.accrued` | 17 | `RefreshPoolActivity` | `pool_index.last_paid_at` | Retry; nightly rebuild corrects drift |

Not consumed: `vetting.jurisdiction.eligibility_changed`. The `eligibility_status` on a work authorisation is a historical snapshot (the rule in force when the practitioner declared); current eligibility is always read live from `vetting.CheckEligibility`, and 12 re-evaluates its own open applications.

## 6. Permissions and RLS policies

### 6.1 Role × action matrix

Permissions introduced by this module: `profiles:read_masked`, `profiles:reveal_pii`, `credentials:read`, `credentials:decide`, `identity_checks:read`, `identity_checks:decide`, `background_checks:read` (v1), `taxonomy:configure`; lab permission `network:read` (v1, L-08/L-09, contract-gated by D-78). Staff permissions are field-scoped where the row has a `field_id` (`app.staff_can(permission, null, field_id)`).

| Action | practitioner | vetting_reviewer | verification_officer | supply_ops | ts_lead | support_agent | lab_project_manager | system |
|---|---|---|---|---|---|---|---|---|
| ImportCv, ConfirmParsedProfile, UpdateProfile, SetFields | own | – | – | – | – | – | – | – |
| AddCredential, UpdateCredential, WithdrawCredential, ResolveCredentialAttention | own | – | – | – | – | – | – | – |
| RecordCredentialVerification (verified, needs_attention, unverifiable) | – | – | scoped | – | – | – | – | ✓ (exact registry match, expiry only) |
| ProposeForgeryReferral | – | – | scoped | – | – | – | – | – |
| ApproveForgeryReferral | – | – | 2p (≠ proposer) | – | 2p | – | – | – |
| StartIdentityVerification, RequestManualIdentityReview, RequestLegalNameChange | own | – | – | – | – | – | – | ✓ (manual review at limit) |
| ApplyIdentityVerificationResult | – | – | – | – | – | – | – | ✓ |
| DecideManualIdentityReview (pass, request document) | – | – | scoped | – | – | – | – | – |
| DecideManualIdentityReview (refer) | – | – | 2p | – | 2p | – | – | – |
| DeclareWorkAuthorisation | own | – | – | – | – | – | – | – |
| Start/DeclineBackgroundCheck (v1) | own | – | – | – | – | – | – | – |
| DecideBackgroundCheckReview (v1) | – | – | scoped | – | – | – | – | – |
| SetAvailability, SetPrivateMinimumRate, Pause/ResumeLookingForWork, ClaimHandle | own | – | – | – | – | – | – | ✓ (resume at `until`) |
| Taxonomy and registry commands | – | – | – | ✓ (2p for retirements) | – | – | – | – |
| RevealPii | – | scoped | scoped | – | scoped | – | – | – |
| GetProfile | own | scoped (masked) | scoped (masked) | – | scoped (masked) | masked | – | ✓ |
| GetVerificationStatus | own | scoped | scoped | – | scoped | ✓ (status only) | – | ✓ |
| GetCredentialCase, ListCredentialQueue, ListIdentityReviews | – | scoped (read) | scoped | – | scoped | – | – | – |
| GetAvailability | own | – | – | ✓ (no min rate) | – | – | – | ✓ |
| CountVerifiedPool | – | ✓ | – | ✓ | – | – | ✓ (suppressed) | ✓ |
| GetPseudonymousProfile (v1) | – | – | – | – | – | – | ✓ (`network:read`, own tenant) | – |
| GetTaxonomy, GetRegistryCoverage | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| ListRecordCredentials | own | – | – | – | – | – | – | ✓ (19) |
| GetCohortAttributes, GetCredentialMix, ExportPractitionerData | – | – | – | – | – | – | – | ✓ |

Field-qualification gate: `RecordCredentialVerification` is not a judgment of expert work, so it does not need a field qualification, but the grant's field scope must cover the credential's field (A §0.5 applies to vetting decisions in 12). Conflict exclusions from `standing.ComputeConflictExclusions` apply to every staff decision above (a staff member who is also a practitioner can never act on their own rows, `00` §5.1).

### 6.2 RLS policies

Every table: `enable` and `force row level security`. Writer role `writer_profile` gets `INSERT`/`UPDATE` on mutable tables and `INSERT` only on `credential_verifications` and `work_authorisations` (plus the status-only supersede permitted by trigger). The Data API exposes no schema, so browsers cannot query `profile` directly; RLS is still the enforcing control for every server read because `db.withActor` sets role and claims (`35` R-071, ADR-0016). Every view is created `with (security_invoker = true, security_barrier = true)` (`35` R-007).

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| practitioners | `practitioners__select__owner` | select | authenticated | `id = (select app.practitioner_id())` |
| practitioners | `practitioners__select__staff` | select | authenticated | `(select app.staff_can('profiles:read_masked'))` |
| practitioners | `practitioners__update__owner` | update | authenticated | using owner; with check: only `professional_name`, `declares_no_linkedin` change (column grants) |
| practitioners | `practitioners__insert__writer`, `__update__writer` | insert, update | writer_profile | `true` |
| practitioners | `practitioners__select__system` | select | app_system | `true` |
| practitioner_identities | `practitioner_identities__select__owner` | select | authenticated | `practitioner_id = (select app.practitioner_id())` |
| practitioner_identities | (no staff select policy) | – | – | Staff read `profile.identities_masked_v` (access view, renamed from `v_identities_masked` per `35` R-007; initials, country, `has_dob`); full values only via `profile.reveal_identity(practitioner_id, purpose)` `security definer`, which calls `platform.record_audit` |
| practitioner_identities | `practitioner_identities__insert__writer`, `__update__writer` | insert, update | writer_profile | `true` |
| cv_documents, experience_entries, education_entries, practitioner_fields, practitioner_languages, professional_links | `<table>__select__owner` | select | authenticated | owner pattern |
| same | `<table>__select__staff` | select | authenticated | `(select app.staff_can('profiles:read_masked'))` |
| same | `<table>__insert__owner`, `<table>__update__owner` | insert, update | authenticated | owner pattern, for self-service drafts only on `experience_entries`, `education_entries`, `practitioner_languages`, `professional_links`; status columns excluded by column grants |
| same | `<table>__insert__writer`, `__update__writer` | insert, update | writer_profile | `true` |
| credentials | `credentials__select__owner` | select | authenticated | owner pattern; `number_ciphertext` excluded by column grant (owner sees `number_last4`) |
| credentials | `credentials__select__staff` | select | authenticated | `(select app.staff_can('credentials:read', null, field_id))` |
| credentials | `credentials__insert__writer`, `__update__writer` | insert, update | writer_profile | `true` |
| credential_verifications | `credential_verifications__select__owner` | select | authenticated | `exists (select 1 from profile.credentials c where c.id = credential_id and c.practitioner_id = (select app.practitioner_id()))` |
| credential_verifications | `credential_verifications__select__staff` | select | authenticated | `(select app.staff_can('credentials:read'))` |
| credential_verifications | `credential_verifications__insert__writer` | insert | writer_profile | `true`; trigger `credential_verifications__append_only` |
| identity_verifications | `identity_verifications__select__owner` | select | authenticated | owner pattern |
| identity_verifications | `identity_verifications__select__staff` | select | authenticated | `(select app.staff_can('identity_checks:read'))` |
| identity_verifications | `identity_verifications__insert__writer`, `__update__writer` | insert, update | writer_profile | `true`; trigger `identity_verifications__freeze_terminal` |
| work_authorisations | `work_authorisations__select__owner` | select | authenticated | owner pattern |
| work_authorisations | `work_authorisations__select__staff` | select | authenticated | `(select app.staff_can('profiles:read_masked'))` (city and postcode masked in view) |
| work_authorisations | `work_authorisations__insert__writer`, `__update__writer` | insert, update | writer_profile | `true`; trigger allows only `current → superseded` |
| work_authorisation_texts | `work_authorisation_texts__select__owner` | select | authenticated | owner pattern |
| work_authorisation_texts | `work_authorisation_texts__select__staff` | select | authenticated | `(select app.staff_can('profiles:read_masked'))` (city and postcode masked in view) |
| work_authorisation_texts | `work_authorisation_texts__insert__writer`; `__delete__retention` | insert; delete | writer_profile; app_retention | `true`; no update policy (append-only, retention-deletable, `35` R-126) |
| background_checks (v1) | `background_checks__select__owner`, `__select__staff` | select | authenticated | owner; `app.staff_can('background_checks:read')` |
| availability | `availability__select__owner` | select | authenticated | owner pattern |
| availability | `availability__select__staff` | select | authenticated | `(select app.staff_can('profiles:read_masked'))`; `min_rate_*` excluded by column grant |
| availability | `availability__insert__writer`, `__update__writer` | insert, update | writer_profile | `true` |
| pseudonyms | `pseudonyms__select__owner` | select | authenticated | owner pattern (the practitioner may see their own codes, E-36) |
| pseudonyms | `pseudonyms__select__staff` | select | authenticated | `(select app.staff_can('profiles:read_masked'))` |
| pseudonyms | `pseudonyms__insert__writer`, `__update__writer` | insert, update | writer_profile | `true` |
| pseudonyms | (no lab policy) | – | – | Lab-facing queries resolve codes through `profile.lab_pseudonyms(lab_org_id, ids uuid[])`, `security definer`, which checks `app.has_lab_permission(lab_org_id, 'projects:read')` and returns `(ref_key, code)` pairs keyed by the caller's own row IDs, never `practitioner_id`. Other modules' lab-facing views join the access view `profile.lab_pseudonyms_v` (granted to `app_system` only) and drop `practitioner_id` (`35` R-070) |
| taxonomy_versions, fields, credential_types, registries, registry_coverages | `<table>__select__public` | select | anon, authenticated | `status <> 'draft'` (versions) or `true` (rows of published versions) |
| same | `<table>__insert__writer`, `__update__writer` | insert, update | writer_profile | `true`; published rows immutable except `status` (trigger) |
| taxonomy_suggestions | `taxonomy_suggestions__select__owner`, `__select__staff` | select | authenticated | owner; `app.staff_can('taxonomy:configure')` |
| pool_index | `pool_index__select__system` | select | app_system | `true` (no authenticated policy; counts via `profile.count_verified_pool(criteria jsonb)` `security definer` that applies `suppressSmallN`) |
| all tables | `<table>__select__system` | select | app_system | `true` |

Example (credentials staff scope):

```sql
create policy credentials__select__staff on profile.credentials
  for select to authenticated
  using ((select app.staff_can('credentials:read', null, field_id)));

revoke select (number_ciphertext, number_hmac) on profile.credentials from authenticated;

create trigger credential_verifications__append_only
  before update or delete on profile.credential_verifications
  for each row execute function platform.forbid_mutation();
```

## 7. Background jobs and schedules

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `profile.parse_cv` | `platform.file.scanned` (clean) for a CV | `cv_document_id` + `parser_version` | Workflow: signed URL → `CvParser.parse` (Anthropic, `02` row 29) → `ApplyCvParseResult` | 2 retries on provider error; timeout → `parse_failed(timeout)`; spend metered against the `02` row 29 trigger |
| `profile.run_registry_lookup` | `profile.credential.added`, `profile.credential.updated`, re-check rows | `credential_verification_id` | `CredentialRegistry.lookup` → snapshot file → `RecordCredentialVerification` (system) or route to A-04 | Retry schedule `profile.registry_retry_schedule`; after the 2nd failure the item shows on A-04 with "Registry unavailable since hh:mm" |
| `profile.check_registry_health` | cron `*/15 * * * *` | registry ID + window | Probes API registries; sets `active`/`degraded`/`down` | Status change alerts to the verification team; never pauses SLA clocks |
| `profile.expire_credentials` | cron `15 2 * * *` | `credential_id` + `expires_on` | `ExpireCredential` for verified credentials past `expires_on` | Retry next day; count reported on A-04 |
| `profile.recheck_credentials` | cron `45 2 * * *` | `credential_id` + `next_recheck_on` | Creates `scheduled_recheck` rows for due credentials, rate-limited per registry | Spreads load over `profile.recheck_daily_cap` per registry |
| `profile.reconcile_identity_sessions` | cron `*/10 * * * *` | `identity_verification_id` + window | Polls `getResult` for stale sessions; marks `abandoned` after TTL | Vendor outage → `dependency` banner on E-06; alert after 3 consecutive failures |
| `profile.purge_vendor_identity_data` | cron `30 3 * * *` | `identity_verification_id` | Calls `deleteSubjectData` for rows with `vendor_data_delete_on <= today`; sets `vendor_data_deleted_at`; deletion receipt | Missed or failed deletion is an ops alert and an A-27 C15 enforcement failure |
| `profile.resume_looking_for_work` | cron `5 * * * *` | `practitioner_id` + `until` | `ResumeLookingForWork` for expired pauses | Retry |
| `profile.refresh_pool_index` | events (`profile.*` changes, `pay.pay_line.accrued`) + nightly rebuild `0 4 * * *` | `practitioner_id` | Upserts projection rows; nightly full rebuild and diff report | Rebuild is safe to rerun; drift > 0.5% alerts |
| `profile.erase_practitioner_pii` | `profile.practitioner.closed` | `practitioner_id` | §4.8 erasure via `app_retention` | Resumable per table; alert at D-08 deadline − 2 days |
| `profile.ensure_tenant_pseudonyms` (v1) | `labs.lab_org.created`; nightly for directory-enabled tenants | (`lab_org_id`, `practitioner_id`) | Issues missing tenant pseudonyms for the visible pool | Retry; exhausted code space alert |
| `profile.cleanup_cv_superseded` | cron `0 5 * * 0` | `cv_document_id` | Deletes superseded CV files after `profile.cv_superseded_retention_days` | Via `app_retention` with receipts |

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| Didit (identity verification) | out (session) / in (webhook) | `IdentityVerification` (`startSession`, `getResult`, `handleWebhook`, `deleteSubjectData`), ADR-0005 as amended by ADR-0025 | Session ref, QR link; result: status, checks passed, document country and type, name match; never images. 26's `ReceiveWebhook` stores only the allowlisted envelope (session ref, status, event ID, check outcomes; category `webhook_payload_didit`); full detail is fetched from the vendor API when needed and never persisted (`35` R-092). Manual reviews use a second document-only or assisted session (R-091) | Vendor down → E-06 "taking longer than usual, we'll email you"; reconcile job; manual review route always available; fallback adapter Persona (ADR-0005) | 500 full KYC/month free; alert at 350/month; then $0.33 per check (`02` row 21) |
| Credential registries | out | `CredentialRegistry` (`lookup(claim) → RegistryResponse`, `health()`), one adapter per registry; manual registries use the capture tool | Claim (name, number, jurisdiction); response fields, status, discipline flags, registry timestamp | Down → retry schedule, A-04 surfacing; clock keeps running | Free public lookups at MVP; paid API contracts flagged per registry (`requires_paid_contract`, D-42) |
| Anthropic API (CV parsing) | out | `CvParser` (`parse(file) → CvParseV1`) | CV document; structured JSON | Error or timeout → manual entry path; no retry storm | No free tier; ~$0.08 per CV; spend > $50/month → evals, Batches, smaller model (`02` row 29, ADR-0012) |
| Background check provider (v1) | out / in | `BackgroundCheck` (`startCheck`, `getResult`, `handleWebhook`) | Consent, provider-collected data, result `clear`/`review` | Provider down → status "in progress" with expected date | Client-paid per check; ADR when E-10 is scheduled (`02` row 34, D-20) |
| 26 Platform | in-process | `RegisterUpload`, `FinaliseUpload`, `IssueSignedUrl`, SLA clock commands, `RecordAudit`, `getParameter`, webhook inbox | Files (buckets `cv-documents`, `evidence`), clocks, audit rows | – | Supabase Storage 1 GB / 50 MB upload on Free; CV limit 20 MB fits; Pro at first pay run (`02` rows 5, 7) |
| 18 Standing | in-process kernel | `RecordDecision`, `AttachEvidence`, `ComputeConflictExclusions` (query) | DRs for `CRED-VERIFY`, `IDV`, `BGC` families | Kernel failure aborts the command (atomic) | – |
| 12 Vetting | in-process queries | `vetting.CheckEligibility`, `vetting.GetPendingApplicationIntent` | Eligibility status and rule version; intent seeds | Query failure → `dependency`; declaration not saved | – |
| 10, 14, 17, 25 | events | §5.3, §5.4 | Facts and signals | Outbox retry, dead letter | – |
| Supabase Realtime | out | signal channel `profile:<practitioner_id>` | "something changed" for E-02 parse, E-06 hand-off, E-07 | Page falls back to polling every 10 s | Included |

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| E-02 | Profile builder: CV import | MVP | primary | `GetProfile`, `GetTaxonomy` | `ImportCv`, `RetryCvParse`, `ConfirmParsedProfile`, `UpdateProfile`, `SuggestTaxonomyEntry` |
| E-03 | Profile: fields and credentials | MVP | primary | `GetProfile`, `EvaluateCredentialRequirements` (requirements from `labs.GetEngagementTerms` or `staffing.GetPanelOutlook`), `GetRegistryCoverage`, `GetTaxonomy` | `SetFields`, `AddCredential`, `UpdateCredential`, `WithdrawCredential`, `ResolveCredentialAttention` |
| E-04 | Profile: availability and preferences | MVP | primary (groups 1–3); groups 4–5 issue 25's `OptIntoProtectedAssignments` and 22's `SetNotificationPreferences` | `GetAvailability`, Ledger figure via 20 (field median) | `SetAvailability`, `SetPrivateMinimumRate` |
| E-06 | Identity verification | MVP | primary | `GetVerificationStatus` | `StartIdentityVerification`, `RequestManualIdentityReview` |
| E-07 | Credential verification status | MVP | primary | `GetVerificationStatus` | `ResolveCredentialAttention` (via E-03), `RequestManualIdentityReview` |
| E-08 | Work authorisation and tax residency | MVP | primary | `GetIdentitySummary`, `vetting.CheckEligibility` | `DeclareWorkAuthorisation`, `RequestLegalNameChange` |
| E-10 | Background check | v1 | primary | `GetVerificationStatus` (background section) | `StartBackgroundCheck`, `DeclineBackgroundCheck` |
| E-47 | Settings: profile | MVP | primary | `GetProfile`, `GetVerificationStatus`, `GetAvailability` | `UpdateProfile`, `SetFields`, `SetAvailability`, `SetPrivateMinimumRate`, `PauseLookingForWork`, `ClaimHandle`, `RequestLegalNameChange` |
| A-04 | Credential verification desk | MVP | primary (credential queue, identity reviews tab, registry coverage tab) | `ListCredentialQueue`, `GetCredentialCase`, `ListIdentityReviews`, `GetRegistryCoverage` | `RecordCredentialVerification`, `ProposeForgeryReferral`, `ApproveForgeryReferral`, `DecideManualIdentityReview`, `RevealPii`, registry and taxonomy commands, `ResolveTaxonomySuggestion` |
| E-05 | Application status | MVP | contributes (step statuses, reuse dates) | `GetReusableSteps`, `GetVerificationStatus` | – |
| E-20 | Engagement onboarding wizard | MVP | contributes (verification reused or needed; background check v1) | `GetReusableSteps` | `StartIdentityVerification` (if not reused) |
| L-02 | New project: scoping wizard | MVP | contributes (live pool panel) | `CountVerifiedPool`, `GetTaxonomy` | – |
| L-07 | Panel builder | MVP | contributes (live pool, credential mix preview, funnel) | `CountVerifiedPool` | – |
| L-08 | Practitioner directory | v1 | contributes (cards, aggregate strip) | `CountVerifiedPool`, `GetPseudonymousProfile` | – |
| L-09 | Practitioner profile (client view) | v1 | contributes (Credentials tab) | `GetPseudonymousProfile` | – |
| M-37 | Practitioner network (credential mix) | MVP | contributes (reporting views behind `LG-CRED-VER`; "How we verify" from coverage) | `GetRegistryCoverage`; figures via `ledger.GetLedgerFigure` | – |
| A-03 | Applicant review | MVP | contributes (Summary and Credentials tabs) | `GetProfile`, `GetVerificationStatus` | `RevealPii` |

## 10. Invariants and edge cases

### 10.1 Invariants

Test IDs use the canonical `<owner>.<segments>` form (`profile.…`; ADR-0027, `35` R-146); the registry normalises the legacy `prf_` spelling with a warning.

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| PRF-1 | A credential is `verified` only with a method, an evidence item with SHA-256 and a DR | DB check on `credential_verifications`; domain guard | `profile.c16_verification_requires_method_and_evidence` |
| PRF-2 | `unverifiable`, forgery referral and identity referral are never recorded by a system actor; referrals have two different humans | DB check `ck_credential_verifications__human_adverse`; domain two-person check | `profile.c4_unverifiable_requires_human`, `profile.two_person_referral` |
| PRF-3 | No identity document image, selfie or liveness video is stored in our database or storage, including for manual and accessibility reviews (`35` R-091) | Port contract returns no media; schema CI allow-list; no `identity-documents` bucket exists in the bucket catalogue (R-093); webhook ingest allowlist (R-092) | `profile.c15_no_biometric_storage` |
| PRF-4 | Identity failures never lock an account; at the attempt limit a manual review exists | Domain handler + test | `profile.c4_idv_failure_routes_to_person` |
| PRF-5 | Credential verification rows and work-authorisation versions are never updated or deleted (except the supersede status flip) | Triggers, grants | `profile.append_only_credential_verifications`, `profile.work_authorisation_versions_immutable` |
| PRF-6 | Lab-facing reads never return `practitioner_id`, names, country of residence, contact data or availability windows | `profile.lab_pseudonyms` function shape; read-model contract tests (X10) | `profile.x10_lab_reads_pseudonymous` |
| PRF-7 | Pool counts shown to lab actors are suppressed below n = 5 | `profile.count_verified_pool` applies `suppressSmallN` | `profile.small_n_suppression` |
| PRF-8 | A pseudonym code is unique within its audience scope and never reused | Unique index; retired codes kept | `profile.pseudonym_unique_never_reused` |
| PRF-9 | Only primary-grade verified credentials count toward `LG-CRED-VER` and pool "verified" counts | `pool_index` builder; reporting view filter | `profile.c16_secondary_evidence_excluded_from_cred_ver` |
| PRF-10 | Legal name cannot change after identity verification without a new verification or a staff DR | Trigger `practitioner_identities__lock_legal_name` | `profile.legal_name_locked_after_idv` |
| PRF-11 | Every running `SLA-CRED-VERIFY` clock belongs to a credential in `checking` or `needs_attention` (paused) | Nightly reconciliation job | `profile.cred_clock_consistency` |
| PRF-12 | Vendor identity data is deleted on or before its date | Purge job + A-27 enforcement result | `profile.c15_vendor_deletion_on_schedule` |
| PRF-13 | The private minimum rate is never exposed to lab actors or included in event payloads | Column grants; event schema lint | `profile.min_rate_private` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| Registry lists "J. A. Smith" and the profile says "Jane Smith" | `needs_attention(name_mismatch)`; practitioner confirms with a one-line explanation or uploads a name-change document; a person reviews | E-03 |
| Credential type has no registry | `document_review` method shown before submission ("Only needed because this issuer has no public lookup"); A-04 queue; turnaround from `C16.document_review_business_days` | E-03, A-04 |
| Registry down for two days | Clock keeps running; E-07 shows "registry isn't responding, we'll retry"; breach is explained, never silenced | E-07, A-04, Ops §0.4 |
| Expired licence added | Allowed; status `expired` after check, "doesn't meet this engagement's requirement"; still a Record fact as "Was active until" | E-03, D-18 |
| Licence lapses mid-engagement | `profile.credential.expired`; 15 stops issuing briefs that require it; 14 decides whether the placement needs an ending (through C2 notice, never silently); the practitioner sees a renewal prompt, not an account review | E-03 Q2, D-42 |
| Same licence number claimed by two accounts | Both checks continue; `profile.credential.duplicate_detected` to 25; no practitioner-visible change unless 18 opens an account review | C4, A-21 |
| Discipline flag on the registry | Verified facts recorded; flag sent to 25; never an automatic decline | A-04 |
| Desktop without a camera | QR hand-off by default; desktop auto-advances when the phone flow completes | E-06 |
| Three failed IDV attempts | Manual review opened automatically with a date; no lockout | E-06, C4 |
| Practitioner cannot do a video selfie | Manual review offered on the intro card | E-06 accessibility |
| ID country not supported by the vendor | Manual review with listed documents | E-06 |
| Identity re-verification for a client | Not supported until D-51 decides; model allows a new provider session when a client requirement flag is set | D-51 |
| Legal name change after verification | `RequestLegalNameChange` → new IDV → `ApplyLegalNameChange` with DR | E-08, E-47 |
| Declared residence is unsupported | Declaration recorded with `not_yet`/`not_possible`; S-11 route; 12 routes the application to a person; completed paid work still paid (C5) | E-08, S-11 |
| CV is a scanned image | `parse_failed(no_text_layer)` with "Try another file" or "Fill in by hand" | E-02 |
| Field not in the taxonomy | "Describe it" suggestion to Ops; practitioner continues with the nearest parent field | E-02, D-46 |
| Taxonomy retires a field in use | Publish blocked while an open engagement depends on it; practitioner rows keep the retired field for history and are prompted to choose a replacement | §3.7 |
| Practitioner deletes their CV (E-49) | File deleted; confirmed entries kept (they are the practitioner's own profile); A-03 shows "CV deleted by the practitioner" | E-02, E-49 |
| Minimum rate above every open engagement | Informative note using the Ledger field median; never blocks | E-04 |
| Practitioner also holds a staff grant | Conflict exclusion prevents any decision on their own credentials or identity | `00` §5.1, Ops §0.5 |
| Pseudonym code space nearly full for a tenant | Alert at 50% occupancy; raise `profile.pseudonym_code_length` for new codes only | §2.2 |

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| 1 | `03` lists `languages` both in 11 (§3.2) and in 26 (§3.17) | `03` §3.2, §3.17 | Keep `platform.languages` as reference data; 11 owns only `practitioner_languages`. Amend `03` §3.2. **Resolved by `35` R-006** | No |
| 2 | Events added beyond `03` §3.2 (listed in §5.3) and the new reason-code families `CRED-VERIFY`, `IDV`, `BGC` | `03` §3.2, `18_standing_appeals.md`, A §0.6 | Add the events to `03` and the merged catalogue in `31`; add the families to 18's reason-code taxonomy. **Resolved by `35` R-024, R-031** (events) **and R-112** (seeded families `CRED` absorbing `CRED-VERIFY`, `IDV`, `BGC`) | Yes (18 taxonomy must contain the codes before go-live) |
| 3 | The manual identity review promise ("within 2 business days", E-06) has no clock in the SLA catalogue | E-06, Ops §0.4 | Add `SLA-IDV-REVIEW` to the catalogue (26) with `profile.idv_manual_review_business_days`; until then `sla_due_at` is tracked here without Ledger reporting. **Resolved by `35` R-136** (`SLA-IDV-REVIEW` seeded by 26) | No |
| 4 | May `SLA-CRED-VERIFY` pause while T&S investigates a forgery referral? A-04 says the clock does not pause for vendor outages but is silent on T&S | A-04, Ops §0.4 | Allow pause reason `referred_to_trust_and_safety` (a DR), reported separately so breach rates are not gamed. **Resolved by `35` R-136** | No |
| 5 | Is an automatic, date-based `expired` acceptable under AP4 (no automated adverse decisions)? | AP4, D-42 | Yes: it records a fact from the issuer, not a judgment; the DR names the rule and the practitioner can update in one step. Ops to confirm | No |
| 6 | Background-check time is paid (E-10, C1): which module creates the paid time? | E-10, C1, D-20 | 15 opens a work session of subject `background_check` when E-10 starts; 17 prices it at the qualification rate. Needs 15 and 17 to add the subject. **Resolved by `35` R-111**: a fixed paid unit from 17's rate card (`pay_subject = background_check`, source `profile.background_check.completed`), no work session | No (v1) |
| 7 | Registries per field and country for the MVP fields, paid API contracts, re-check cadence, employer letters | D-42 | Employer letters secondary (excluded from `LG-CRED-VER`); re-check every `profile.credential_recheck_days` (proposed 90) for licences; coverage table seeded for the three MVP fields. Default adopted per `35` R-166 (D-42) | Yes (D-42) |
| 8 | Taxonomy ownership and approval | D-46, Q-5 | 11 holds it; `supply_ops` edits; retirements need a second approver. Default adopted per `35` R-166 (D-46) | Yes (D-46) |
| 9 | Biometric retention period and DPA with Didit; CV parser no-training terms | D-08, D-43, ADR-0005, ADR-0012 | Copy renders from `C15.idv_vendor_retention_days`; E-06 cannot ship without the contracted value. Default adopted per `35` R-166 (D-43); no identity-document images stored by us (R-091) | Yes (D-43) |
| 10 | Account created at E-01 submit or after the magic link | D-13 | Model supports both; intent table in 12 bridges the gap. Default adopted per `35` R-166 (D-13) | Yes (D-13) |
| 11 | `ClaimHandle` lives in 11 (`03` §3.2) while `public_handles` lives in 19 (`03` §3.10) | `03` §3.2, §3.10 | 11 owns the handle string and uniqueness; 19 owns visibility and indexability, created from `profile.handle.claimed`. **Resolved by `35` R-014** (check `^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$`, 19 mirrors it) | No |
| 12 | Years in practice computed or declared | D-69, E-02 Q3 | Computed by default from confirmed experience rows; declared override allowed and labelled for reviewers | No |
| 13 | Can a practitioner hide a verified credential from the public Record but keep it for matching? | D-18 | Yes: visibility belongs to 19 (`entry_visibilities`); 11 always uses it for matching | No (v1) |
| 14 | LinkedIn sign-in and LinkedIn data import | D-21 | Not at MVP; LinkedIn is a URL only | No |
| 15 | Directory cards for labs (L-08) | D-78, D-19 | Aggregates only at MVP via `CountVerifiedPool`; `GetPseudonymousProfile` behind `network:read` for contracts with named panels. **Resolved by `35` R-165** (accepted as proposed; `practice_setting` added to the taxonomy before L-07 composition targets show) | No (v1) |
