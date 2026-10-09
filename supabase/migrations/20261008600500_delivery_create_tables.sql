-- module: delivery
-- class: expand
-- forward-fix: tables are created once; a wrong constraint is replaced by a later expand migration, never by editing delivered rows.
--
-- Module 21 Delivery & Datasets, part 1 of 3: every table of 21 §2.2 (MVP and v1) with columns, constraints,
-- indexes, classification comments and PII tags. Guards are in part 2, RLS, privileges and the reporting view
-- `delivery.rv_batch_timeliness` in part 3. Sources: 21 §2, §3, §4, §6, §10.1; 00 §3–§8, §14; ADR-0017, ADR-0018;
-- 35 R-021, R-030, R-041, R-077, R-079, R-121, R-154, R-160, R-165.
--
-- Cross-module references: 21 §2.2 describes composite FKs to labs.projects, labs.sow_versions, work.items,
-- quality.item_verdicts and iam.users "for tenant safety only". 35 R-021 settles that no foreign key crosses a
-- module schema, so those columns are plain uuids validated by the owner's query at command time. Foreign keys
-- into the shared kernel are kept where R-021/R-079 allow them: platform.files (tenant-composite, so a delivery
-- file always belongs to the batch's tenant) and platform.signing_keys(key_ref). deletion_receipt_id stays a
-- plain uuid (platform.deletion_receipts is not in R-021's list).
--
-- Encrypted field (ADR-0017, 35 R-077): delivery_destinations.credential_ciphertext, KEK family
-- KEK_SECRETS_V<n> (credential_key_id = 'kek_secrets_v<n>'), AAD
-- 'delivery.delivery_destinations.credential_ciphertext:<row id>'; select revoked from every request role
-- (column privileges, part 3); registered in encryptedFields.ts (26).

-- ---------------------------------------------------------------------------------------
-- Pure helpers (immutable, no table access)
-- ---------------------------------------------------------------------------------------

-- Every element is an age X25519 recipient (`age1` + 58 bech32 characters).
create function delivery.age_recipients_valid(p text[]) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p is not null and pg_catalog.cardinality(p) >= 1
     and not exists (select 1 from pg_catalog.unnest(p) k where k is null or k !~ '^age1[02-9ac-hj-np-z]{58}$')
$$;

-- Every element is a lowercase SHA-256 hex digest.
create function delivery.sha256_list_valid(p text[]) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p is not null
     and not exists (select 1 from pg_catalog.unnest(p) k where k is null or k !~ '^[0-9a-f]{64}$')
$$;

-- Envelope v1 of ADR-0017 under a KEK_SECRETS key: format byte 0x01, the KEK id, a 40-byte AES-KW-wrapped
-- 256-bit DEK, a 12-byte IV and at least a 16-byte GCM tag. [decided in build] ADR-0017 does not fix how the KEK id
-- is length-delimited, so the KEK id bytes are accepted at offset 1 or 2 (an optional one-byte length prefix).
create function delivery.is_secrets_envelope(p_ciphertext bytea, p_key_id text) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p_ciphertext is not null and p_key_id ~ '^kek_secrets_v[1-9][0-9]*$'
     and pg_catalog.get_byte(p_ciphertext, 0) = 1
     and pg_catalog.octet_length(p_ciphertext) >= 1 + pg_catalog.octet_length(p_key_id) + 40 + 12 + 16
     and position(pg_catalog.convert_to(p_key_id, 'UTF8') in p_ciphertext) in (2, 3)
$$;

-- C15/C20 export-schema lint (21 §1.3, DLV-1): property names and formats that would carry a direct identifier,
-- country or region, IP or device data, a timestamp finer than a date, Work log durations or per-person pay.
-- Returns the offending JSON paths; empty means the schema passes. Applied to every property name under any
-- JSON Schema `properties` object, recursively, and to every `format`.
create function delivery.export_schema_pii_fields(p_row_schemas jsonb) returns text[]
language sql immutable parallel safe set search_path = '' as $$
  with recursive walk(path, node) as (
    select '$'::text, p_row_schemas
    union all
    select w.path || ch.step, ch.node
      from walk w
      cross join lateral (
        select '.' || e.key as step, e.value as node
          from pg_catalog.jsonb_each(case when pg_catalog.jsonb_typeof(w.node) = 'object' then w.node else '{}'::jsonb end) e
        union all
        select '[' || (a.i - 1) || ']', a.v
          from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(w.node) = 'array' then w.node else '[]'::jsonb end)
               with ordinality a(v, i)
      ) ch
  ), props as (
    select w.path || '.' || k.key as path, pg_catalog.lower(k.key) as name
      from walk w, pg_catalog.jsonb_object_keys(case when pg_catalog.jsonb_typeof(w.node -> 'properties') = 'object'
                                                     then w.node -> 'properties' else '{}'::jsonb end) k(key)
  ), formats as (
    select w.path || '.format' as path from walk w
     where pg_catalog.jsonb_typeof(w.node) = 'object' and w.node ->> 'format' in ('date-time','time','email','idn-email','ipv4','ipv6','hostname')
  )
  select coalesce(pg_catalog.array_agg(path order by path), '{}') from (
    select path from props
     where name ~ '(^|_)(name|names|first_name|last_name|full_name|display_name|email|e_mail|phone|mobile|address|street|postcode|postal_code|zip|city|country|country_code|nationality|residence|region|location|ip|ip_address|ipv4|ipv6|user_agent|device|device_id|browser|dob|birth|birthdate|date_of_birth|age|gender|photo|avatar|selfie|ssn|tin|tax_id|passport|licence_number|license_number)$'
        or name ~ '(^|_)(practitioner_id|user_id|staff_id|account_id|email_address|contact)$'
        or name ~ '_at$'
        or name ~ '(^|_)(time|timestamp|datetime|seconds|minutes|hours|duration|elapsed|time_on_task|time_spent|logged|focused|credited)(_|$)'
        or name ~ '(^|_)(pay|paid|salary|earnings|wage|wages|amount|amount_minor|rate|rate_minor|payout|invoice|price)(_|$)'
    union all
    select path from formats
  ) bad
$$;

-- Row schemas are keyed by brief type (21 §2.2 export_schemas.row_schemas).
create function delivery.row_schema_keys_valid(p jsonb) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select pg_catalog.jsonb_typeof(p) = 'object'
     and not exists (select 1 from pg_catalog.jsonb_object_keys(p) k
                      where k not in ('pairwise','ranked','rubric_grade','rubric_author','reference_response','code'))
$$;

-- ---------------------------------------------------------------------------------------
-- delivery.export_schemas (21 §2.2) · versioned document · platform-wide · reference
-- ---------------------------------------------------------------------------------------
create table delivery.export_schemas (
  id uuid not null default app.uuid_v7(),
  version text not null,
  major int not null,
  status text not null default 'draft',
  row_schemas jsonb not null,
  row_schemas_schema_version int not null default 1,
  datasheet_schema_version int not null,
  datasheet_field_definitions jsonb not null,
  pii_lint_passed boolean not null default false,
  changelog_md text not null,
  is_breaking boolean not null default false,
  published_at timestamptz,
  published_by uuid,
  second_approver_id uuid,
  deprecated_at timestamptz,
  sunset_on date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_export_schemas primary key (id),
  constraint uq_export_schemas__version unique (version),
  constraint ck_export_schemas__version check (version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  constraint ck_export_schemas__major check (major = split_part(version, '.', 1)::int),
  constraint ck_export_schemas__status check (status in ('draft','published','deprecated','retired')),
  constraint ck_export_schemas__row_schemas check (jsonb_typeof(row_schemas) = 'object'
    and delivery.row_schema_keys_valid(row_schemas)),
  constraint ck_export_schemas__datasheet_schema_version check (datasheet_schema_version >= 1),
  constraint ck_export_schemas__datasheet_field_definitions check (jsonb_typeof(datasheet_field_definitions) = 'object'),
  constraint ck_export_schemas__changelog_md check (char_length(changelog_md) <= 20000),
  -- C15/C20: a schema may claim the lint only when it finds nothing; publication needs the lint and two approvers.
  constraint ck_export_schemas__lint_truthful check (not pii_lint_passed or cardinality(delivery.export_schema_pii_fields(row_schemas)) = 0),
  constraint ck_export_schemas__published check (status = 'draft'
    or (pii_lint_passed and published_at is not null and published_by is not null and second_approver_id is not null)),
  constraint ck_export_schemas__two_person check (second_approver_id is null or second_approver_id is distinct from published_by),
  constraint ck_export_schemas__deprecated check (status not in ('deprecated','retired') or (deprecated_at is not null and sunset_on is not null)),
  constraint ck_export_schemas__sunset check (sunset_on is null or deprecated_at is null or sunset_on > (deprecated_at at time zone 'UTC')::date)
);
comment on table delivery.export_schemas is 'Versioned delivery row format per brief type (21 §2.2, §3.5). class:versioned_document; retention:reference';

-- ---------------------------------------------------------------------------------------
-- delivery.delivery_destinations · mutable aggregate · tenant · operational
-- ---------------------------------------------------------------------------------------
create table delivery.delivery_destinations (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid,
  name text not null,
  kind text not null,
  status text not null default 'pending_verification',
  is_default boolean not null default false,
  format text not null,
  export_schema_id uuid not null,
  encryption_mode text not null default 'platform_managed',
  recipient_public_keys text[],
  recipient_fingerprints text[],
  bucket_name text,
  bucket_region text,
  object_prefix text,
  s3_role_arn text,
  s3_external_id text,
  server_side_encryption text,
  kms_key_ref text,
  credential_ciphertext bytea,
  credential_key_id text,
  credential_expires_at timestamptz,
  notify_email boolean not null default true,
  requires_security_approval boolean not null default false,
  security_approved_by uuid,
  security_approved_at timestamptz,
  verified_at timestamptz,
  last_verification_error text,
  last_success_at timestamptz,
  consecutive_failures int not null default 0,
  configured_by uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_delivery_destinations primary key (id),
  constraint uq_delivery_destinations__tenant_id unique (lab_org_id, id),
  constraint fk_delivery_destinations__export_schema_id foreign key (export_schema_id) references delivery.export_schemas (id),
  constraint ck_delivery_destinations__name check (char_length(name) between 1 and 80),
  constraint ck_delivery_destinations__kind check (kind in ('download','api','s3','gcs','azure_blob')),
  constraint ck_delivery_destinations__status check (status in ('pending_verification','verified','failed','disabled')),
  constraint ck_delivery_destinations__format check (format in ('jsonl','parquet','hf_dataset')),
  constraint ck_delivery_destinations__encryption_mode check (encryption_mode in ('platform_managed','lab_key')),
  constraint ck_delivery_destinations__lab_key check (encryption_mode <> 'lab_key'
    or (delivery.age_recipients_valid(recipient_public_keys) and recipient_fingerprints is not null
        and cardinality(recipient_fingerprints) = cardinality(recipient_public_keys)
        and delivery.sha256_list_valid(recipient_fingerprints))),
  constraint ck_delivery_destinations__bucket check ((kind in ('s3','gcs','azure_blob')) = (bucket_name is not null)),
  constraint ck_delivery_destinations__object_prefix check (object_prefix ~ '^[A-Za-z0-9!_.*''()/-]{0,512}$'),
  constraint ck_delivery_destinations__s3 check (kind <> 's3'
    or (s3_role_arn ~ '^arn:aws:iam::[0-9]{12}:role/.+$' and s3_external_id is not null)),
  constraint ck_delivery_destinations__s3_only check (kind = 's3' or (s3_role_arn is null and s3_external_id is null)),
  constraint ck_delivery_destinations__server_side_encryption check (server_side_encryption in ('none','sse_s3','sse_kms','gcs_cmek','azure_cmk')),
  constraint ck_delivery_destinations__sse_bucket_only check (server_side_encryption is null or kind in ('s3','gcs','azure_blob')),
  constraint ck_delivery_destinations__kms_key_ref check ((server_side_encryption in ('sse_kms','gcs_cmek','azure_cmk')) = (kms_key_ref is not null)),
  -- ADR-0017 envelope under the KEK_SECRETS family; no plaintext secret column exists.
  constraint ck_delivery_destinations__credential check ((credential_ciphertext is null) = (credential_key_id is null)
    and (credential_ciphertext is null or delivery.is_secrets_envelope(credential_ciphertext, credential_key_id))),
  constraint ck_delivery_destinations__credential_kinds check (credential_ciphertext is null or kind in ('gcs','azure_blob')),
  constraint ck_delivery_destinations__azure_expiry check (kind <> 'azure_blob' or credential_expires_at is not null),
  -- Credentials are erased immediately on disable (21 §2.2 retention).
  constraint ck_delivery_destinations__disabled_erased check (status <> 'disabled' or credential_ciphertext is null),
  constraint ck_delivery_destinations__security_approval check ((security_approved_by is null) = (security_approved_at is null)
    and (security_approved_by is null or security_approved_by is distinct from configured_by)),
  -- C16 Restricted: a destination that needs a lab security reviewer's approval cannot verify without it.
  constraint ck_delivery_destinations__restricted_verified check (not requires_security_approval
    or status not in ('verified') or security_approved_by is not null),
  constraint ck_delivery_destinations__verified check (status <> 'verified' or verified_at is not null),
  constraint ck_delivery_destinations__last_verification_error check (char_length(last_verification_error) <= 500),
  constraint ck_delivery_destinations__consecutive_failures check (consecutive_failures >= 0)
);
create unique index uq_delivery_destinations__default on delivery.delivery_destinations
  (lab_org_id, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid)) where is_default and status <> 'disabled';
create index ix_delivery_destinations__lab_org_id__project_id on delivery.delivery_destinations (lab_org_id, project_id);
create index ix_delivery_destinations__status on delivery.delivery_destinations (status);
comment on table delivery.delivery_destinations is 'Where a lab receives batches; credentials envelope-encrypted under KEK_SECRETS (21 §2.2, §3.1; ADR-0017). class:mutable; retention:operational';

-- ---------------------------------------------------------------------------------------
-- delivery.delivery_schedules · mutable aggregate · tenant · delivery_metadata
-- ---------------------------------------------------------------------------------------
create table delivery.delivery_schedules (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  sow_version_id uuid not null,
  sequence_no int not null,
  planned_on date not null,
  planned_item_count int not null,
  brief_types text[] not null,
  status text not null default 'planned',
  batch_id uuid,
  revised_on date,
  revision_reason text,
  revised_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_delivery_schedules primary key (id),
  constraint uq_delivery_schedules__tenant_id unique (lab_org_id, id),
  constraint uq_delivery_schedules__natural unique (project_id, sow_version_id, sequence_no),
  constraint ck_delivery_schedules__sequence_no check (sequence_no >= 1),
  constraint ck_delivery_schedules__planned_item_count check (planned_item_count > 0),
  constraint ck_delivery_schedules__brief_types check (cardinality(brief_types) >= 1
    and brief_types <@ array['pairwise','ranked','rubric_grade','rubric_author','reference_response','code']),
  constraint ck_delivery_schedules__status check (status in ('planned','in_production','in_qa','delivered','accepted','rework','replaced','cancelled')),
  -- C6, L-04: "late batches show the reason and the new date, never just red".
  constraint ck_delivery_schedules__revised check ((revised_on is null) = (revision_reason is null)
    and (revised_on is null or (revised_on > planned_on and revised_by is not null))),
  constraint ck_delivery_schedules__revision_reason check (char_length(btrim(revision_reason)) between 1 and 500),
  constraint ck_delivery_schedules__batch check (status not in ('in_qa','delivered','accepted','rework') or batch_id is not null)
);
create index ix_delivery_schedules__project_id__planned_on on delivery.delivery_schedules (project_id, planned_on);
create index ix_delivery_schedules__due on delivery.delivery_schedules (planned_on) where status in ('planned','in_production','in_qa');
comment on table delivery.delivery_schedules is 'One row per planned batch from the signed SOW (21 §2.2, §3.2). class:mutable; retention:delivery_metadata';

-- ---------------------------------------------------------------------------------------
-- delivery.delivery_batches · mutable aggregate root (content frozen from ready) · tenant · delivery_metadata
-- ---------------------------------------------------------------------------------------
create table delivery.delivery_batches (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  ref text not null default app.new_ref('BT'),
  sequence_no int not null,
  schedule_id uuid,
  scheduled_on date,
  destination_id uuid not null,
  export_schema_id uuid not null,
  format text not null,
  kind text not null,
  status text not null default 'preparing',
  supersedes_batch_id uuid,
  superseded_by_batch_id uuid,
  cutoff_at timestamptz not null,
  sow_version_id uuid not null,
  expected_criterion_count int not null,
  item_count int not null default 0,
  correction_count int not null default 0,
  retraction_count int not null default 0,
  excluded_count int not null default 0,
  file_count int not null default 0,
  total_bytes bigint not null default 0,
  standard_version_ids uuid[] not null default '{}',
  brief_types text[] not null default '{}',
  encryption_mode text not null,
  recipient_fingerprints text[],
  manifest_file_id uuid,
  manifest_sha256 char(64),
  manifest_signature text,
  signing_key_ref text,
  security_tier text not null,
  diff_summary jsonb,
  prepared_by uuid,
  preparation_started_at timestamptz not null default now(),
  ready_at timestamptz,
  released_at timestamptz,
  delivered_at timestamptz,
  released_by uuid,
  acceptance_window_business_days int,
  acceptance_due_at timestamptz,
  auto_accept_enabled boolean not null default false,
  accepted_at timestamptz,
  retention_until date not null,
  files_deleted_at timestamptz,
  deletion_receipt_id uuid,
  preparation_error_code text,
  cancelled_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_delivery_batches primary key (id),
  constraint uq_delivery_batches__tenant_id unique (lab_org_id, id),
  constraint uq_delivery_batches__ref unique (ref),
  constraint uq_delivery_batches__project_sequence unique (project_id, sequence_no),
  constraint fk_delivery_batches__tenant_schedule foreign key (lab_org_id, schedule_id) references delivery.delivery_schedules (lab_org_id, id),
  constraint fk_delivery_batches__tenant_destination foreign key (lab_org_id, destination_id) references delivery.delivery_destinations (lab_org_id, id),
  constraint fk_delivery_batches__export_schema_id foreign key (export_schema_id) references delivery.export_schemas (id),
  constraint fk_delivery_batches__tenant_supersedes foreign key (lab_org_id, supersedes_batch_id) references delivery.delivery_batches (lab_org_id, id),
  constraint fk_delivery_batches__tenant_superseded_by foreign key (lab_org_id, superseded_by_batch_id) references delivery.delivery_batches (lab_org_id, id),
  -- Kernel FKs (35 R-021, R-079): the manifest is a file of this tenant; the signature names a registry key.
  constraint fk_delivery_batches__tenant_manifest_file foreign key (lab_org_id, manifest_file_id) references platform.files (lab_org_id, id),
  constraint fk_delivery_batches__signing_key_ref foreign key (signing_key_ref) references platform.signing_keys (key_ref),
  constraint ck_delivery_batches__ref check (ref ~ '^BT-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_delivery_batches__sequence_no check (sequence_no >= 1),
  constraint ck_delivery_batches__format check (format in ('jsonl','parquet','hf_dataset')),
  constraint ck_delivery_batches__kind check (kind in ('regular','replacement','correction','reissue')),
  constraint ck_delivery_batches__status check (status in ('preparing','ready','delivered','accepted','rework_requested','superseded','cancelled')),
  constraint ck_delivery_batches__supersedes check ((kind in ('replacement','reissue')) = (supersedes_batch_id is not null)),
  constraint ck_delivery_batches__not_self check (supersedes_batch_id is distinct from id and superseded_by_batch_id is distinct from id),
  constraint ck_delivery_batches__expected_criterion_count check (expected_criterion_count >= 0),
  constraint ck_delivery_batches__counts check (item_count >= 0 and correction_count >= 0 and retraction_count >= 0
    and excluded_count >= 0 and file_count >= 0 and total_bytes >= 0),
  constraint ck_delivery_batches__brief_types check (brief_types <@ array['pairwise','ranked','rubric_grade','rubric_author','reference_response','code']),
  constraint ck_delivery_batches__encryption_mode check (encryption_mode in ('platform_managed','lab_key')),
  constraint ck_delivery_batches__recipient_fingerprints check (recipient_fingerprints is null or delivery.sha256_list_valid(recipient_fingerprints)),
  constraint ck_delivery_batches__lab_key check (encryption_mode <> 'lab_key' or coalesce(cardinality(recipient_fingerprints), 0) >= 1),
  constraint ck_delivery_batches__manifest_sha256 check (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_delivery_batches__manifest_signature check (manifest_signature ~ '^[A-Za-z0-9+/_-]{43,}={0,2}$'),
  -- ADR-0018: manifests are signed with an `artifact` key (`art-` key refs, platform.signing_keys).
  constraint ck_delivery_batches__signing_key_ref check (signing_key_ref ~ '^art-'),
  -- C16, DLV-3: from ready on, the manifest is recorded, hashed and signed.
  constraint ck_delivery_batches__ready_signed check (status in ('preparing','cancelled')
    or (manifest_file_id is not null and manifest_sha256 is not null and manifest_signature is not null
        and signing_key_ref is not null and ready_at is not null)),
  constraint ck_delivery_batches__security_tier check (security_tier in ('standard','restricted')),
  constraint ck_delivery_batches__diff_summary check (diff_summary is null or jsonb_typeof(diff_summary) = 'object'),
  constraint ck_delivery_batches__replacement_diff check (kind <> 'replacement' or diff_summary is not null),
  constraint ck_delivery_batches__delivered check (status not in ('delivered','accepted','rework_requested','superseded')
    or (delivered_at is not null and released_at is not null)),
  constraint ck_delivery_batches__accepted check (status <> 'accepted' or accepted_at is not null),
  constraint ck_delivery_batches__superseded check (status <> 'superseded' or superseded_by_batch_id is not null),
  constraint ck_delivery_batches__cancelled check ((status = 'cancelled') = (cancelled_reason is not null)),
  constraint ck_delivery_batches__cancelled_reason check (char_length(btrim(cancelled_reason)) between 1 and 500),
  constraint ck_delivery_batches__acceptance_window check (acceptance_window_business_days >= 1),
  -- C16 retention: content deleted at retention leaves a deletion receipt (the certificate, 35 R-165).
  constraint ck_delivery_batches__files_deleted check ((files_deleted_at is null) = (deletion_receipt_id is null)),
  constraint ck_delivery_batches__preparation_error_code check (preparation_error_code ~ '^DELIVERY\.[A-Z_]+$')
);
create index ix_delivery_batches__project_id__sequence_no on delivery.delivery_batches (project_id, sequence_no);
create index ix_delivery_batches__status__acceptance_due_at on delivery.delivery_batches (status, acceptance_due_at);
create index ix_delivery_batches__retention_until on delivery.delivery_batches (retention_until) where files_deleted_at is null;
create unique index uq_delivery_batches__one_preparing on delivery.delivery_batches (project_id) where status = 'preparing';
comment on table delivery.delivery_batches is 'The aggregate root of a delivery; content frozen from ready (21 §2.2, §3.3; C16). class:mutable; retention:delivery_metadata (content: delivery_content)';

alter table delivery.delivery_schedules
  add constraint fk_delivery_schedules__tenant_batch foreign key (lab_org_id, batch_id) references delivery.delivery_batches (lab_org_id, id);

-- ---------------------------------------------------------------------------------------
-- delivery.delivery_files · append-only manifest rows · tenant · delivery_content objects / metadata rows
-- ---------------------------------------------------------------------------------------
create table delivery.delivery_files (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  batch_id uuid not null,
  file_id uuid not null,
  path_in_batch text not null,
  role text not null,
  brief_type text,
  row_count int,
  schema_version text,
  plaintext_sha256 char(64) not null,
  object_sha256 char(64) not null,
  size_bytes bigint not null,
  encryption text not null,
  signing_key_ref text,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_delivery_files primary key (id),
  constraint uq_delivery_files__tenant_id unique (lab_org_id, id),
  constraint uq_delivery_files__path unique (batch_id, path_in_batch),
  constraint uq_delivery_files__file unique (file_id),
  constraint fk_delivery_files__tenant_batch foreign key (lab_org_id, batch_id) references delivery.delivery_batches (lab_org_id, id),
  constraint fk_delivery_files__tenant_file foreign key (lab_org_id, file_id) references platform.files (lab_org_id, id),
  constraint fk_delivery_files__signing_key_ref foreign key (signing_key_ref) references platform.signing_keys (key_ref),
  constraint ck_delivery_files__path_in_batch check (path_in_batch ~ '^[a-z0-9_./-]+$' and path_in_batch !~ '\.\.' and char_length(path_in_batch) <= 512
    or path_in_batch in ('MANIFEST.json','MANIFEST.json.sig','SHA256SUMS','DATASHEET.md','README.md')
    or path_in_batch ~ '^MANIFEST\.json\.art-[0-9]{4}-[0-9]{2}(-[a-z0-9]+)?\.sig$'),
  constraint ck_delivery_files__role check (role in ('data','manifest','manifest_signature','datasheet_json','datasheet_md','datasheet_pdf','dataset_card','checksums')),
  constraint ck_delivery_files__data check (role <> 'data' or (brief_type is not null and row_count is not null and schema_version is not null)),
  constraint ck_delivery_files__brief_type check (brief_type in ('pairwise','ranked','rubric_grade','rubric_author','reference_response','code')),
  constraint ck_delivery_files__row_count check (row_count >= 0),
  constraint ck_delivery_files__schema_version check (schema_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  constraint ck_delivery_files__plaintext_sha256 check (plaintext_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_delivery_files__object_sha256 check (object_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_delivery_files__size_bytes check (size_bytes >= 0),
  constraint ck_delivery_files__encryption check (encryption in ('none','age_x25519')),
  constraint ck_delivery_files__unencrypted_hash check (encryption <> 'none' or object_sha256 = plaintext_sha256),
  constraint ck_delivery_files__signature_key check ((role = 'manifest_signature') = (signing_key_ref is not null) and (signing_key_ref is null or signing_key_ref ~ '^art-'))
);
create index ix_delivery_files__batch on delivery.delivery_files (batch_id, role);
comment on table delivery.delivery_files is 'Every file written for a batch with plaintext and object SHA-256; written once (21 §2.2; C16, DLV-4). class:append_only; retention:delivery_metadata (objects: delivery_content)';

-- ---------------------------------------------------------------------------------------
-- delivery.batch_items · append-only ledger · tenant (content metadata) · delivery_metadata
-- ---------------------------------------------------------------------------------------
create table delivery.batch_items (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  batch_id uuid not null,
  item_id uuid not null,
  item_verdict_id uuid not null,
  item_verdict_version int not null,
  row_kind text not null,
  corrects_batch_item_id uuid,
  standard_version_id uuid not null,
  brief_type text not null,
  delivery_file_id uuid not null,
  row_index int not null,
  row_sha256 char(64) not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_batch_items primary key (id),
  constraint uq_batch_items__tenant_id unique (lab_org_id, id),
  constraint uq_batch_items__batch_item unique (batch_id, item_id),
  constraint uq_batch_items__file_row unique (delivery_file_id, row_index),
  constraint fk_batch_items__tenant_batch foreign key (lab_org_id, batch_id) references delivery.delivery_batches (lab_org_id, id),
  constraint fk_batch_items__tenant_corrects foreign key (lab_org_id, corrects_batch_item_id) references delivery.batch_items (lab_org_id, id),
  constraint fk_batch_items__tenant_file foreign key (lab_org_id, delivery_file_id) references delivery.delivery_files (lab_org_id, id),
  constraint ck_batch_items__item_verdict_version check (item_verdict_version >= 1),
  constraint ck_batch_items__row_kind check (row_kind in ('new','correction','retraction')),
  constraint ck_batch_items__corrects check ((row_kind = 'new') = (corrects_batch_item_id is null)),
  constraint ck_batch_items__brief_type check (brief_type in ('pairwise','ranked','rubric_grade','rubric_author','reference_response','code')),
  constraint ck_batch_items__row_index check (row_index >= 0),
  constraint ck_batch_items__row_sha256 check (row_sha256 ~ '^[0-9a-f]{64}$')
);
create index ix_batch_items__lab_org_id__item_id on delivery.batch_items (lab_org_id, item_id);
comment on table delivery.batch_items is 'One row per item included in a batch, with the verdict version and pinned Standard version (21 §2.2; DLV-14). class:append_only; retention:delivery_metadata';

create table delivery.batch_item_exclusions (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  batch_id uuid not null,
  item_id uuid not null,
  reason text not null,
  note text,
  excluded_by uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_batch_item_exclusions primary key (id),
  constraint uq_batch_item_exclusions__tenant_id unique (lab_org_id, id),
  constraint uq_batch_item_exclusions__batch_item unique (batch_id, item_id),
  constraint fk_batch_item_exclusions__tenant_batch foreign key (lab_org_id, batch_id) references delivery.delivery_batches (lab_org_id, id),
  constraint ck_batch_item_exclusions__reason check (reason in ('authenticity_confirmed','quality_hold','content_deleted','item_withdrawn','manual')),
  constraint ck_batch_item_exclusions__note check (char_length(note) <= 500),
  constraint ck_batch_item_exclusions__manual check (reason <> 'manual' or (coalesce(char_length(btrim(note)), 0) >= 1 and excluded_by is not null))
);
comment on table delivery.batch_item_exclusions is 'Items eligible by cutoff but left out, with the reason (21 §2.2; DLV-8 no silent exclusions). class:append_only; retention:delivery_metadata';

-- ---------------------------------------------------------------------------------------
-- delivery.delivery_attempts · mutable (status set once at finish) · tenant · operational_log_400d
-- ---------------------------------------------------------------------------------------
create table delivery.delivery_attempts (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  batch_id uuid not null,
  destination_id uuid not null,
  attempt_no int not null,
  status text not null default 'running',
  triggered_by uuid,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  objects_written int not null default 0,
  bytes_written bigint not null default 0,
  provider_error_code text,
  provider_message text,
  fix_hint_key text,
  next_retry_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_delivery_attempts primary key (id),
  constraint uq_delivery_attempts__tenant_id unique (lab_org_id, id),
  constraint uq_delivery_attempts__natural unique (batch_id, destination_id, attempt_no),
  constraint fk_delivery_attempts__tenant_batch foreign key (lab_org_id, batch_id) references delivery.delivery_batches (lab_org_id, id),
  constraint fk_delivery_attempts__tenant_destination foreign key (lab_org_id, destination_id) references delivery.delivery_destinations (lab_org_id, id),
  constraint ck_delivery_attempts__attempt_no check (attempt_no >= 1),
  constraint ck_delivery_attempts__status check (status in ('running','succeeded','failed')),
  constraint ck_delivery_attempts__finished check ((status = 'running') = (finished_at is null)),
  constraint ck_delivery_attempts__failed check (status <> 'failed' or provider_error_code is not null),
  constraint ck_delivery_attempts__counts check (objects_written >= 0 and bytes_written >= 0),
  constraint ck_delivery_attempts__provider_error_code check (provider_error_code ~ '^[A-Za-z0-9_.:-]{1,64}$'),
  -- Sanitised: no credentials, no signed URLs (21 §2.2).
  constraint ck_delivery_attempts__provider_message check (char_length(provider_message) <= 1000
    and provider_message !~* '(x-amz-signature|x-amz-credential|sig=|signature=|token=|secret|password|https?://[^ ]*\?)'),
  constraint ck_delivery_attempts__fix_hint_key check (fix_hint_key ~ '^[A-Za-z0-9_.-]{1,120}$')
);
comment on table delivery.delivery_attempts is 'Pushes of a batch to a bucket destination (v1, 21 §2.2, §3.6). class:mutable; retention:operational_log_400d';

-- ---------------------------------------------------------------------------------------
-- delivery.datasheets · versioned document (immutable from final) · tenant · delivery_metadata
-- ---------------------------------------------------------------------------------------
create table delivery.datasheets (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  batch_id uuid not null,
  version_no int not null,
  status text not null default 'draft',
  datasheet_schema_version int not null,
  content jsonb not null,
  content_sha256 char(64) not null,
  json_file_id uuid,
  md_file_id uuid,
  pdf_file_id uuid,
  pdf_error_code text,
  croissant_file_id uuid,
  supersedes_datasheet_id uuid,
  correction_reason text,
  corrected_by uuid,
  second_approver_id uuid,
  generated_at timestamptz not null default now(),
  finalised_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_datasheets primary key (id),
  constraint uq_datasheets__tenant_id unique (lab_org_id, id),
  constraint uq_datasheets__batch_version unique (batch_id, version_no),
  constraint fk_datasheets__tenant_batch foreign key (lab_org_id, batch_id) references delivery.delivery_batches (lab_org_id, id),
  constraint fk_datasheets__tenant_supersedes foreign key (lab_org_id, supersedes_datasheet_id) references delivery.datasheets (lab_org_id, id),
  constraint fk_datasheets__tenant_json_file foreign key (lab_org_id, json_file_id) references platform.files (lab_org_id, id),
  constraint fk_datasheets__tenant_md_file foreign key (lab_org_id, md_file_id) references platform.files (lab_org_id, id),
  constraint fk_datasheets__tenant_pdf_file foreign key (lab_org_id, pdf_file_id) references platform.files (lab_org_id, id),
  constraint fk_datasheets__tenant_croissant_file foreign key (lab_org_id, croissant_file_id) references platform.files (lab_org_id, id),
  constraint ck_datasheets__version_no check (version_no >= 1),
  constraint ck_datasheets__status check (status in ('draft','final','superseded')),
  constraint ck_datasheets__datasheet_schema_version check (datasheet_schema_version >= 1),
  constraint ck_datasheets__content check (jsonb_typeof(content) = 'object'),
  constraint ck_datasheets__content_sha256 check (content_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_datasheets__final check (status = 'draft' or (json_file_id is not null and md_file_id is not null and finalised_at is not null)),
  constraint ck_datasheets__pdf check (pdf_file_id is null or pdf_error_code is null),
  constraint ck_datasheets__pdf_error_code check (pdf_error_code ~ '^[A-Z_.]{1,64}$'),
  -- CorrectDatasheet is two-person: delivery_lead + qa_lead, with a reason (21 §3.4).
  constraint ck_datasheets__correction check (supersedes_datasheet_id is null
    or (coalesce(char_length(btrim(correction_reason)), 0) between 10 and 2000 and corrected_by is not null
        and second_approver_id is not null and second_approver_id is distinct from corrected_by))
);
create unique index uq_datasheets__one_final on delivery.datasheets (batch_id) where status = 'final';
comment on table delivery.datasheets is 'Batch documentation; JSON canonical, every figure carries a definition_ref (21 §2.2, §3.4, §4.4; 35 R-030). class:versioned_document; retention:delivery_metadata';

-- ---------------------------------------------------------------------------------------
-- Acceptance against SOW criteria
-- ---------------------------------------------------------------------------------------
create table delivery.batch_criterion_results (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  batch_id uuid not null,
  sow_version_id uuid not null,
  criterion_key text not null,
  operator text not null,
  threshold_int bigint,
  threshold_dec numeric(18,6),
  measured_int bigint,
  measured_dec numeric(18,6),
  met boolean not null,
  source_kind text not null,
  source_ref uuid,
  details jsonb,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_batch_criterion_results primary key (id),
  constraint uq_batch_criterion_results__tenant_id unique (lab_org_id, id),
  constraint uq_batch_criterion_results__batch_criterion unique (batch_id, criterion_key),
  constraint fk_batch_criterion_results__tenant_batch foreign key (lab_org_id, batch_id) references delivery.delivery_batches (lab_org_id, id),
  constraint ck_batch_criterion_results__criterion_key check (criterion_key ~ '^[a-z0-9_.-]{1,64}$'),
  constraint ck_batch_criterion_results__operator check (operator in ('gte','lte','eq')),
  constraint ck_batch_criterion_results__threshold check ((threshold_int is null) <> (threshold_dec is null)),
  -- AP11 fail closed: every recorded criterion carries its measured value (DLV-3).
  constraint ck_batch_criterion_results__measured check ((measured_int is null) <> (measured_dec is null)),
  constraint ck_batch_criterion_results__met check (met = case operator
      when 'gte' then coalesce(measured_dec, measured_int) >= coalesce(threshold_dec, threshold_int)
      when 'lte' then coalesce(measured_dec, measured_int) <= coalesce(threshold_dec, threshold_int)
      else coalesce(measured_dec, measured_int) = coalesce(threshold_dec, threshold_int) end),
  constraint ck_batch_criterion_results__source_kind check (source_kind in ('agreement_snapshot','gold_accuracy','schema_validation','count','attestation_count')),
  constraint ck_batch_criterion_results__source_ref check (source_kind not in ('agreement_snapshot','gold_accuracy') or source_ref is not null),
  constraint ck_batch_criterion_results__details check (details is null or jsonb_typeof(details) = 'object')
);
comment on table delivery.batch_criterion_results is 'Measured value per SOW acceptance criterion (21 §2.2, L-15). class:append_only; retention:delivery_metadata';

create table delivery.batch_acceptances (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  batch_id uuid not null,
  decision text not null,
  failing_criterion_keys text[],
  rework_basis text,
  affected_item_count int,
  note text,
  decided_by uuid,
  decided_at timestamptz not null default now(),
  sow_version_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_batch_acceptances primary key (id),
  constraint uq_batch_acceptances__tenant_id unique (lab_org_id, id),
  -- DLV-10: one decision per batch; rework produces a new batch.
  constraint uq_batch_acceptances__batch unique (batch_id),
  constraint fk_batch_acceptances__tenant_batch foreign key (lab_org_id, batch_id) references delivery.delivery_batches (lab_org_id, id),
  constraint ck_batch_acceptances__decision check (decision in ('accepted','accepted_with_note','rework_requested','auto_accepted')),
  constraint ck_batch_acceptances__rework check ((decision = 'rework_requested') = (rework_basis is not null)
    and (decision <> 'rework_requested' or coalesce(affected_item_count, 0) >= 1)),
  constraint ck_batch_acceptances__rework_basis check (rework_basis in ('criteria','other')),
  constraint ck_batch_acceptances__failing_criteria check (rework_basis is distinct from 'criteria' or coalesce(cardinality(failing_criterion_keys), 0) >= 1),
  constraint ck_batch_acceptances__failing_only_rework check (failing_criterion_keys is null or decision = 'rework_requested'),
  constraint ck_batch_acceptances__note check (char_length(note) <= 2000),
  constraint ck_batch_acceptances__note_required check ((decision <> 'accepted_with_note' and rework_basis is distinct from 'other')
    or coalesce(char_length(btrim(note)), 0) >= 1),
  constraint ck_batch_acceptances__decided_by check ((decided_by is null) = (decision = 'auto_accepted'))
);
comment on table delivery.batch_acceptances is 'The lab''s (or the auto-accept job''s) decision on a delivered batch; billing evidence (21 §2.2). class:append_only; retention:delivery_metadata';

create table delivery.batch_rework_items (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  acceptance_id uuid not null,
  batch_item_id uuid not null,
  criterion_key text,
  comment text,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_batch_rework_items primary key (id),
  constraint uq_batch_rework_items__tenant_id unique (lab_org_id, id),
  constraint uq_batch_rework_items__natural unique (acceptance_id, batch_item_id),
  constraint fk_batch_rework_items__tenant_acceptance foreign key (lab_org_id, acceptance_id) references delivery.batch_acceptances (lab_org_id, id),
  constraint fk_batch_rework_items__tenant_batch_item foreign key (lab_org_id, batch_item_id) references delivery.batch_items (lab_org_id, id),
  constraint ck_batch_rework_items__criterion_key check (criterion_key ~ '^[a-z0-9_.-]{1,64}$'),
  constraint ck_batch_rework_items__comment check (char_length(comment) <= 500)
);
comment on table delivery.batch_rework_items is 'Items the lab marked as failing; routed to Referees by 16, never to a practitioner (21 §2.2; AP12). class:append_only; retention:delivery_metadata';

-- ---------------------------------------------------------------------------------------
-- Classification (00 §14)
-- ---------------------------------------------------------------------------------------
select platform.tag_columns('delivery.export_schemas', 'public', '{"published_by":"internal","second_approver_id":"internal","created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('delivery.delivery_destinations', 'internal', '{"name":"tenant:confidential","bucket_name":"tenant:confidential","bucket_region":"tenant:confidential","object_prefix":"tenant:confidential","s3_role_arn":"tenant:confidential","s3_external_id":"tenant:confidential","kms_key_ref":"tenant:confidential","credential_ciphertext":"tenant:confidential","credential_key_id":"internal","recipient_public_keys":"tenant:confidential","last_verification_error":"tenant:confidential","configured_by":"pii:indirect","security_approved_by":"pii:indirect"}');
select platform.tag_columns('delivery.delivery_schedules', 'internal', '{"revision_reason":"tenant:confidential","revised_by":"pii:indirect"}');
select platform.tag_columns('delivery.delivery_batches', 'internal', '{"cancelled_reason":"tenant:confidential","prepared_by":"pii:indirect","released_by":"pii:indirect","diff_summary":"tenant:confidential"}');
select platform.tag_columns('delivery.delivery_files', 'internal');
select platform.tag_columns('delivery.batch_items', 'internal');
select platform.tag_columns('delivery.batch_item_exclusions', 'internal', '{"note":"tenant:confidential","excluded_by":"pii:indirect"}');
select platform.tag_columns('delivery.delivery_attempts', 'internal', '{"provider_message":"tenant:confidential","triggered_by":"pii:indirect"}');
select platform.tag_columns('delivery.datasheets', 'internal', '{"content":"tenant:confidential","correction_reason":"tenant:confidential","corrected_by":"pii:indirect","second_approver_id":"pii:indirect"}');
select platform.tag_columns('delivery.batch_criterion_results', 'internal', '{"details":"tenant:confidential"}');
select platform.tag_columns('delivery.batch_acceptances', 'internal', '{"note":"tenant:confidential","decided_by":"pii:indirect"}');
select platform.tag_columns('delivery.batch_rework_items', 'internal', '{"comment":"tenant:confidential"}');

select platform.apply_schema_ownership('delivery');
