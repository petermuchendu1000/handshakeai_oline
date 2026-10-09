-- module: profile
-- class: expand
-- forward-fix: tables are never dropped; a faulty guard is replaced with `create or replace` in a later profile migration, and a
-- missing constraint is added `not valid` then validated.
--
-- 11 Practitioner Profile & Credentials: every table of 11 §2.2 except `profile.practitioners` (20261008100200, whose
-- columns already match 11 §2.2; no ALTER needed). Final shape with the 35 overlays: R-004 (`region_group` from
-- platform.countries), R-006 (languages are platform reference data), R-007 (view naming, invoker + barrier views),
-- R-008 (reporting views with practitioner_id granted to app_system only), R-014 (handle), R-021/R-079 (no
-- cross-module FKs), R-023 (`malware` from a `blocked` scan), R-068/R-070 (Record reads credentials live;
-- `profile.lab_pseudonyms_v`), R-091 (no identity-document images: `requested_check_code`, no file column on identity
-- verifications), R-092 (no raw vendor payloads), R-126 (`profile.work_authorisation_texts` companion, append-only
-- retention-deletable), R-129 (`contract_records`), R-165 (`practice_settings`); integration round 2 (B5: the access view
-- is readable by the lab-scoped definer view owner `work_lab_reader`) and round 3 (no schema change for 11).
--
-- C15 (R-091, PRF-3): no column in this schema stores an identity-document image, selfie or liveness media; the only
-- `pii:sensitive` columns are the two envelope-encrypted `*_ciphertext` columns (00 §14, ADR-0017).
--
-- Decided in build (reported): `work_authorisation_texts` and `pool_index` keep `id uuid` as primary key (00 §3.1, the
-- catalogue test `platform.catalogue.primary_keys_are_uuid_v7`) with the documented key (`details_sha256`,
-- `practitioner_id`) as a unique key; the masked staff views are invoker views over security-definer functions so
-- staff never need a policy on the PII base table (11 §6.2 "no staff select policy").

-- ---------------------------------------------------------------------------------------------------------
-- Helpers (schema-local triggers)
-- ---------------------------------------------------------------------------------------------------------

-- Audit columns of versioned documents and reference rows without lock_version (00 §6).
create function profile.set_document_audit_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, pg_catalog.now());
    new.created_by := coalesce(new.created_by, app.uid());
    new.updated_at := new.created_at;
    new.updated_by := coalesce(new.updated_by, new.created_by);
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.updated_at := pg_catalog.now();
    new.updated_by := app.uid();
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Taxonomy (D-46, Q-5): versions, fields, practice settings (R-165), credential types
-- ---------------------------------------------------------------------------------------------------------
create table profile.taxonomy_versions (
  id uuid not null default app.uuid_v7(),
  version_no int not null,
  status text not null default 'draft',
  change_summary text,
  published_at timestamptz,
  published_by uuid,
  approved_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_taxonomy_versions primary key (id),
  constraint uq_taxonomy_versions__version_no unique (version_no),
  constraint ck_taxonomy_versions__version_no check (version_no > 0),
  constraint ck_taxonomy_versions__status check (status in ('draft','published','superseded')),
  constraint ck_taxonomy_versions__change_summary check (change_summary is null or char_length(change_summary) <= 2000),
  constraint ck_taxonomy_versions__published check (status = 'draft' or (published_at is not null and published_by is not null)),
  constraint ck_taxonomy_versions__approver check (approved_by is null or published_by is null or approved_by <> published_by)
);
create unique index uq_taxonomy_versions__one_draft on profile.taxonomy_versions ((true)) where status = 'draft';
create unique index uq_taxonomy_versions__one_published on profile.taxonomy_versions ((true)) where status = 'published';
comment on table profile.taxonomy_versions is 'Expertise taxonomy versions (11 §2.2, §3.7). class:versioned_document (immutable once published except published -> superseded); scope:public; retention:reference';
create trigger taxonomy_versions__set_audit_columns before insert or update on profile.taxonomy_versions
  for each row execute function profile.set_document_audit_columns();
create trigger taxonomy_versions__immutable_after_publish before update or delete on profile.taxonomy_versions
  for each row execute function platform.versioned_document_guard('published');

create table profile.fields (
  id uuid not null default app.uuid_v7(),
  parent_id uuid,
  slug text not null,
  label text not null,
  synonyms text[] not null default '{}',
  depth int not null,
  introduced_in_version int not null,
  retired_in_version int,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_fields primary key (id),
  constraint fk_fields__parent_id foreign key (parent_id) references profile.fields (id),
  constraint uq_fields__slug unique (slug),
  constraint ck_fields__slug check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 120),
  constraint ck_fields__label check (char_length(label) between 1 and 120),
  constraint ck_fields__depth check (depth between 0 and 3),
  constraint ck_fields__parent check ((depth = 0) = (parent_id is null)),
  constraint ck_fields__versions check (introduced_in_version > 0 and (retired_in_version is null or retired_in_version >= introduced_in_version)),
  constraint ck_fields__status check (status in ('active','retired')),
  constraint ck_fields__retired check ((status = 'retired') = (retired_in_version is not null))
);
create index ix_fields__parent_id on profile.fields (parent_id);
comment on table profile.fields is 'Fields of practice (11 §2.2). class:reference (ids never change; label, synonyms and retirement only); scope:public; retention:reference';

create table profile.practice_settings (
  id uuid not null default app.uuid_v7(),
  code text not null,
  label text not null,
  introduced_in_version int not null,
  retired_in_version int,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_practice_settings primary key (id),
  constraint uq_practice_settings__code unique (code),
  constraint ck_practice_settings__code check (code ~ '^[a-z][a-z_]{1,40}$'),
  constraint ck_practice_settings__label check (char_length(label) between 1 and 120),
  constraint ck_practice_settings__versions check (introduced_in_version > 0 and (retired_in_version is null or retired_in_version >= introduced_in_version)),
  constraint ck_practice_settings__status check (status in ('active','retired'))
);
comment on table profile.practice_settings is 'Practice settings in the versioned taxonomy (35 R-165). class:reference; scope:public; retention:reference';

create table profile.credential_types (
  id uuid not null default app.uuid_v7(),
  code text not null,
  label text not null,
  category text not null,
  has_expiry boolean not null default false,
  requires_number boolean not null default false,
  default_field_ids uuid[] not null default '{}',
  counts_for_cred_ver boolean not null default true,
  introduced_in_version int not null,
  retired_in_version int,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_credential_types primary key (id),
  constraint uq_credential_types__code unique (code),
  constraint ck_credential_types__code check (code ~ '^[a-z][a-z0-9_]{1,60}$'),
  constraint ck_credential_types__label check (char_length(label) between 1 and 200),
  constraint ck_credential_types__category check (category in ('licence','board_certification','degree','bar_admission','professional_certification','employment','other')),
  -- D-42: employment facts never count toward LG-CRED-VER.
  constraint ck_credential_types__employment_not_cred_ver check (category <> 'employment' or not counts_for_cred_ver),
  constraint ck_credential_types__versions check (introduced_in_version > 0 and (retired_in_version is null or retired_in_version >= introduced_in_version)),
  constraint ck_credential_types__status check (status in ('active','retired'))
);
comment on table profile.credential_types is 'Credential types (11 §2.2). class:reference; scope:public; retention:reference';

-- Reference rows: ids, slugs, codes and the version that introduced them never change (00 §3.3; 11 §2.2).
create function profile.taxonomy_rows_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'PROFILE.TAXONOMY_ROW_IMMUTABLE: taxonomy rows are retired, never deleted' using errcode = 'restrict_violation';
  end if;
  if (pg_catalog.to_jsonb(new) ->> 'id', pg_catalog.to_jsonb(new) ->> 'introduced_in_version',
      coalesce(pg_catalog.to_jsonb(new) ->> 'slug', pg_catalog.to_jsonb(new) ->> 'code'),
      pg_catalog.to_jsonb(new) ->> 'parent_id')
     is distinct from
     (pg_catalog.to_jsonb(old) ->> 'id', pg_catalog.to_jsonb(old) ->> 'introduced_in_version',
      coalesce(pg_catalog.to_jsonb(old) ->> 'slug', pg_catalog.to_jsonb(old) ->> 'code'),
      pg_catalog.to_jsonb(old) ->> 'parent_id') then
    raise exception 'PROFILE.TAXONOMY_ROW_IMMUTABLE: id, slug or code, parent and introducing version never change'
      using errcode = 'restrict_violation';
  end if;
  if old.status = 'retired' and new.status <> 'retired' then
    raise exception 'PROFILE.TAXONOMY_ROW_IMMUTABLE: a retired row stays retired' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger fields__guard before update or delete on profile.fields for each row execute function profile.taxonomy_rows_guard();
create trigger practice_settings__guard before update or delete on profile.practice_settings for each row execute function profile.taxonomy_rows_guard();
create trigger credential_types__guard before update or delete on profile.credential_types for each row execute function profile.taxonomy_rows_guard();
create trigger fields__set_audit_columns before insert or update on profile.fields for each row execute function profile.set_document_audit_columns();
create trigger practice_settings__set_audit_columns before insert or update on profile.practice_settings for each row execute function profile.set_document_audit_columns();
create trigger credential_types__set_audit_columns before insert or update on profile.credential_types for each row execute function profile.set_document_audit_columns();

-- Seed: practice settings named in 11 §2.2 (35 R-165). Labels are the codes in words; they show only once the taxonomy
-- version that contains them is published (L-07).
insert into profile.practice_settings (code, label, introduced_in_version) values
  ('hospital', 'Hospital', 1), ('outpatient_clinic', 'Outpatient clinic', 1), ('private_practice', 'Private practice', 1),
  ('academic', 'Academic', 1), ('industry', 'Industry', 1), ('government', 'Government', 1),
  ('independent', 'Independent', 1), ('other', 'Other', 1)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------------------------------------
-- Registries and coverage (A-04 coverage tab, E-03 method row, M-37 "How we verify")
-- ---------------------------------------------------------------------------------------------------------
create table profile.registries (
  id uuid not null default app.uuid_v7(),
  name text not null,
  jurisdiction_code text not null,
  kind text not null,
  adapter_key text,
  lookup_url text,
  status text not null default 'active',
  status_changed_at timestamptz not null default now(),
  requires_paid_contract boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_registries primary key (id),
  constraint ck_registries__name check (char_length(name) between 1 and 200),
  constraint ck_registries__jurisdiction_code check (jurisdiction_code ~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?$'),
  constraint ck_registries__kind check (kind in ('api','manual_lookup','issuer_email','verification_service')),
  constraint ck_registries__adapter_key check ((kind <> 'api' or adapter_key is not null) and (adapter_key is null or adapter_key ~ '^[a-z][a-z0-9_.-]{1,80}$')),
  constraint ck_registries__lookup_url check (lookup_url is null or (lookup_url ~ '^https://' and char_length(lookup_url) <= 500)),
  constraint ck_registries__status check (status in ('active','degraded','down','retired'))
);
create index ix_registries__jurisdiction_code on profile.registries (jurisdiction_code);
comment on table profile.registries is 'Primary sources for credential checks (11 §2.2, §3.8). class:reference (mutable, audited); scope:public; retention:reference';
create trigger registries__set_audit_columns before insert or update on profile.registries
  for each row execute function platform.set_audit_columns();

create table profile.registry_coverages (
  id uuid not null default app.uuid_v7(),
  credential_type_id uuid not null,
  registry_id uuid,
  jurisdiction_code text not null,
  method text not null,
  expected_turnaround_hours int,
  is_default boolean not null default false,
  active_from timestamptz not null default now(),
  active_to timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_registry_coverages primary key (id),
  constraint fk_registry_coverages__credential_type_id foreign key (credential_type_id) references profile.credential_types (id),
  constraint fk_registry_coverages__registry_id foreign key (registry_id) references profile.registries (id),
  constraint ck_registry_coverages__jurisdiction_code check (jurisdiction_code ~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?$'),
  constraint ck_registry_coverages__method check (method in ('registry_api','registry_manual','issuer_email','document_review')),
  -- Only the document_review fallback has no registry (E-03).
  constraint ck_registry_coverages__registry check (registry_id is not null or method = 'document_review'),
  constraint ck_registry_coverages__turnaround check (expected_turnaround_hours is null or expected_turnaround_hours > 0),
  constraint ck_registry_coverages__active check (active_to is null or active_to >= active_from)
);
create unique index uq_registry_coverages__type_jurisdiction_registry on profile.registry_coverages
  (credential_type_id, jurisdiction_code, coalesce(registry_id, '00000000-0000-0000-0000-000000000000'::uuid));
create unique index uq_registry_coverages__one_default on profile.registry_coverages (credential_type_id, jurisdiction_code)
  where is_default and active_to is null;
comment on table profile.registry_coverages is 'What each registry covers (11 §2.2). class:reference (mutable, audited); scope:public; retention:reference';
create trigger registry_coverages__set_audit_columns before insert or update on profile.registry_coverages
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- Identity PII (practitioner_identities) with the legal-name lock (PRF-10)
-- ---------------------------------------------------------------------------------------------------------
create table profile.practitioner_identities (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  preferred_name text,
  pronouns text,
  legal_name text,
  legal_name_locked_at timestamptz,
  pending_legal_name text,
  pending_legal_name_reason text,
  date_of_birth_ciphertext bytea,
  country_of_residence char(2),
  erased_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_practitioner_identities primary key (id),
  constraint fk_practitioner_identities__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint uq_practitioner_identities__practitioner_id unique (practitioner_id),
  constraint ck_practitioner_identities__preferred_name check (char_length(preferred_name) <= 120),
  constraint ck_practitioner_identities__pronouns check (char_length(pronouns) <= 40),
  constraint ck_practitioner_identities__legal_name check (char_length(legal_name) <= 200),
  constraint ck_practitioner_identities__pending_legal_name check (char_length(pending_legal_name) <= 200),
  constraint ck_practitioner_identities__pending_legal_name_reason check (char_length(pending_legal_name_reason) <= 500),
  constraint ck_practitioner_identities__country_of_residence check (country_of_residence ~ '^[A-Z]{2}$')
);
comment on table profile.practitioner_identities is 'Legal identity facts (11 §2.2). class:mutable; scope:owner (staff through identities_masked_v and reveal_identity); retention:account_pii';
create trigger practitioner_identities__set_audit_columns before insert or update on profile.practitioner_identities
  for each row execute function platform.set_audit_columns();

create function profile.practitioner_identities_lock_legal_name()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.legal_name_locked_at is not null
     and (new.legal_name is distinct from old.legal_name or new.legal_name_locked_at is distinct from old.legal_name_locked_at)
     and coalesce(pg_catalog.current_setting('profile.apply_name_change', true), '') <> 'on'
     and new.erased_at is null then
    raise exception 'PROFILE.FIELD_LOCKED: the legal name is locked after identity verification; use RequestLegalNameChange'
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger practitioner_identities__lock_legal_name before update on profile.practitioner_identities
  for each row execute function profile.practitioner_identities_lock_legal_name();

-- ---------------------------------------------------------------------------------------------------------
-- CV and career facts (E-02)
-- ---------------------------------------------------------------------------------------------------------
create table profile.cv_documents (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  file_id uuid not null,
  mime_type text not null,
  size_bytes int not null,
  parse_status text not null default 'uploaded',
  failure_code text,
  parser_version text,
  parsed_payload jsonb,
  parsed_payload_schema_version int,
  parse_started_at timestamptz,
  parsed_at timestamptz,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_cv_documents primary key (id),
  constraint fk_cv_documents__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint ck_cv_documents__mime_type check (mime_type in ('application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  constraint ck_cv_documents__size_bytes check (size_bytes > 0),
  constraint ck_cv_documents__parse_status check (parse_status in ('uploaded','scanning','parsing','parsed','parse_failed','rejected','confirmed','superseded','deleted')),
  constraint ck_cv_documents__failure_code check (failure_code in ('no_text_layer','unsupported_language','timeout','provider_error','malware','too_large')),
  constraint ck_cv_documents__failed check (parse_status not in ('parse_failed','rejected') or failure_code is not null),
  constraint ck_cv_documents__parsed_payload check (parsed_payload is null or (jsonb_typeof(parsed_payload) = 'object' and parsed_payload_schema_version is not null)),
  constraint ck_cv_documents__deleted check (parse_status <> 'deleted' or parsed_payload is null)
);
create index ix_cv_documents__practitioner_id__created_at on profile.cv_documents (practitioner_id, created_at);
create unique index uq_cv_documents__current on profile.cv_documents (practitioner_id) where parse_status in ('parsed','confirmed');
comment on table profile.cv_documents is 'Uploaded CVs and parse results (11 §2.2, §3.2). class:mutable; scope:owner+staff; retention:cv_document';
create trigger cv_documents__set_audit_columns before insert or update on profile.cv_documents
  for each row execute function platform.set_audit_columns();

create table profile.experience_entries (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  cv_document_id uuid,
  source text not null default 'manual',
  parse_confidence_bps int,
  role text not null,
  organisation text not null,
  start_on date not null,
  end_on date,
  is_current boolean not null default false,
  description text,
  confirmed_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_experience_entries primary key (id),
  constraint fk_experience_entries__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint fk_experience_entries__cv_document_id foreign key (cv_document_id) references profile.cv_documents (id),
  constraint ck_experience_entries__source check (source in ('cv_parse','manual')),
  constraint ck_experience_entries__cv check ((source = 'cv_parse') = (cv_document_id is not null)),
  constraint ck_experience_entries__parse_confidence_bps check (parse_confidence_bps between 0 and 10000),
  constraint ck_experience_entries__role check (char_length(role) between 1 and 200),
  constraint ck_experience_entries__organisation check (char_length(organisation) between 1 and 200),
  constraint ck_experience_entries__dates check (end_on is null or end_on >= start_on),
  constraint ck_experience_entries__description check (char_length(description) <= 280)
);
create index ix_experience_entries__practitioner_id on profile.experience_entries (practitioner_id);
comment on table profile.experience_entries is 'Career facts, parsed then confirmed (11 §2.2). class:mutable (soft delete deleted_at); scope:owner+staff, never lab; retention:account_pii';
create trigger experience_entries__set_audit_columns before insert or update on profile.experience_entries
  for each row execute function platform.set_audit_columns();

create table profile.education_entries (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  cv_document_id uuid,
  source text not null default 'manual',
  parse_confidence_bps int,
  degree text not null,
  institution text not null,
  field_id uuid,
  completed_year int,
  confirmed_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_education_entries primary key (id),
  constraint fk_education_entries__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint fk_education_entries__cv_document_id foreign key (cv_document_id) references profile.cv_documents (id),
  constraint fk_education_entries__field_id foreign key (field_id) references profile.fields (id),
  constraint ck_education_entries__source check (source in ('cv_parse','manual')),
  constraint ck_education_entries__cv check ((source = 'cv_parse') = (cv_document_id is not null)),
  constraint ck_education_entries__parse_confidence_bps check (parse_confidence_bps between 0 and 10000),
  constraint ck_education_entries__degree check (char_length(degree) between 1 and 200),
  constraint ck_education_entries__institution check (char_length(institution) between 1 and 200),
  constraint ck_education_entries__completed_year check (completed_year between 1900 and 2100)
);
create index ix_education_entries__practitioner_id on profile.education_entries (practitioner_id);
comment on table profile.education_entries is 'Education facts, parsed then confirmed (11 §2.2). class:mutable (soft delete deleted_at); scope:owner+staff, never lab; retention:account_pii';
create trigger education_entries__set_audit_columns before insert or update on profile.education_entries
  for each row execute function platform.set_audit_columns();

create table profile.practitioner_fields (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  field_id uuid not null,
  is_primary boolean not null default false,
  years_in_practice int,
  years_source text not null default 'computed',
  is_current_practice boolean not null default true,
  practice_setting_code text,
  confirmed_at timestamptz,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_practitioner_fields primary key (id),
  constraint fk_practitioner_fields__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint fk_practitioner_fields__field_id foreign key (field_id) references profile.fields (id),
  constraint fk_practitioner_fields__practice_setting_code foreign key (practice_setting_code) references profile.practice_settings (code),
  constraint ck_practitioner_fields__years_in_practice check (years_in_practice between 0 and 70),
  constraint ck_practitioner_fields__years_source check (years_source in ('declared','computed'))
);
create unique index uq_practitioner_fields__practitioner_id__field_id on profile.practitioner_fields (practitioner_id, field_id) where removed_at is null;
create unique index uq_practitioner_fields__one_primary on profile.practitioner_fields (practitioner_id) where is_primary and removed_at is null;
create index ix_practitioner_fields__field_id on profile.practitioner_fields (field_id);
comment on table profile.practitioner_fields is 'Fields of current practice and years (11 §2.2; D-69). class:mutable; scope:owner+staff; retention:account_core';
create trigger practitioner_fields__set_audit_columns before insert or update on profile.practitioner_fields
  for each row execute function platform.set_audit_columns();

create table profile.practitioner_languages (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  language_code text not null,
  level text not null,
  source text not null default 'manual',
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_practitioner_languages primary key (id),
  constraint fk_practitioner_languages__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint uq_practitioner_languages__practitioner_id__language_code unique (practitioner_id, language_code),
  constraint ck_practitioner_languages__language_code check (language_code ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  constraint ck_practitioner_languages__level check (level in ('native','fluent','professional','basic')),
  constraint ck_practitioner_languages__source check (source in ('cv_parse','manual'))
);
comment on table profile.practitioner_languages is 'Languages and level (11 §2.2; platform.languages is the reference list, 35 R-006). class:mutable; scope:owner+staff; retention:account_core';
create trigger practitioner_languages__set_audit_columns before insert or update on profile.practitioner_languages
  for each row execute function platform.set_audit_columns();

create table profile.professional_links (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  kind text not null,
  url text not null,
  visibility text not null default 'referees_and_staff',
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_professional_links primary key (id),
  constraint fk_professional_links__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint ck_professional_links__kind check (kind in ('linkedin','orcid','registry_listing','portfolio','other')),
  constraint ck_professional_links__url check (url ~ '^https://' and char_length(url) <= 500),
  constraint ck_professional_links__visibility check (visibility in ('private','referees_and_staff','record'))
);
create index ix_professional_links__practitioner_id on profile.professional_links (practitioner_id);
comment on table profile.professional_links is 'LinkedIn, ORCID, registry listing, portfolio (E-01, E-47). class:mutable; scope:owner+staff; retention:account_pii';
create trigger professional_links__set_audit_columns before insert or update on profile.professional_links
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- Credentials and their verification ledger (C16, C4, C11)
-- ---------------------------------------------------------------------------------------------------------
create table profile.credentials (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  credential_type_id uuid not null,
  field_id uuid,
  jurisdiction_code text,
  issuer_name text not null,
  number_ciphertext bytea,
  number_last4 text,
  number_hmac char(64),
  name_on_credential text,
  issued_on date,
  expires_on date,
  status text not null default 'submitted',
  attention_code text,
  attention_detail text,
  current_verification_id uuid,
  verified_at timestamptz,
  next_recheck_on date,
  sla_clock_id uuid,
  pending_referral_by uuid,
  pending_referral_at timestamptz,
  pending_referral_evidence_item_id uuid,
  document_file_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_credentials primary key (id),
  constraint fk_credentials__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint fk_credentials__credential_type_id foreign key (credential_type_id) references profile.credential_types (id),
  constraint fk_credentials__field_id foreign key (field_id) references profile.fields (id),
  constraint ck_credentials__jurisdiction_code check (jurisdiction_code ~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?$'),
  constraint ck_credentials__issuer_name check (char_length(issuer_name) between 1 and 200),
  constraint ck_credentials__number_last4 check (char_length(number_last4) <= 4),
  constraint ck_credentials__number_hmac check (number_hmac ~ '^[0-9a-f]{64}$'),
  constraint ck_credentials__number check ((number_ciphertext is null) = (number_hmac is null)),
  constraint ck_credentials__name_on_credential check (char_length(name_on_credential) <= 200),
  constraint ck_credentials__dates check (expires_on is null or issued_on is null or expires_on >= issued_on),
  constraint ck_credentials__status check (status in ('submitted','checking','needs_attention','verified','unverifiable','expired','withdrawn')),
  constraint ck_credentials__attention_code check (attention_code in ('name_mismatch','number_not_found','status_not_active','document_unreadable','more_information')),
  constraint ck_credentials__attention check (status <> 'needs_attention' or attention_code is not null),
  constraint ck_credentials__attention_detail check (char_length(attention_detail) <= 500),
  constraint ck_credentials__verified check (status <> 'verified' or (verified_at is not null and current_verification_id is not null)),
  constraint ck_credentials__pending_referral check (
    (pending_referral_by is null) = (pending_referral_at is null)
    and (pending_referral_by is null) = (pending_referral_evidence_item_id is null))
);
create unique index uq_credentials__practitioner_id__number_hmac on profile.credentials (practitioner_id, number_hmac)
  where status <> 'withdrawn' and number_hmac is not null;
create index ix_credentials__practitioner_id on profile.credentials (practitioner_id);
create index ix_credentials__status__created_at on profile.credentials (status, created_at);
create index ix_credentials__number_hmac on profile.credentials (number_hmac) where number_hmac is not null;
create index ix_credentials__expires_on on profile.credentials (expires_on) where status = 'verified';
create index ix_credentials__next_recheck_on on profile.credentials (next_recheck_on);
comment on table profile.credentials is 'Credential claims (11 §2.2, §3.3). class:mutable; scope:owner+staff (field-scoped); retention:credential_evidence. sla_clock_id is platform.sla_clocks.id; evidence ids are standing.evidence_items ids (no cross-module FK, 35 R-021)';
create trigger credentials__set_audit_columns before insert or update on profile.credentials
  for each row execute function platform.set_audit_columns();

create table profile.credential_verifications (
  id uuid not null default app.uuid_v7(),
  credential_id uuid not null,
  attempt_kind text not null,
  method text not null,
  result text not null,
  evidence_grade text,
  registry_id uuid,
  registry_checked_at timestamptz,
  match_summary jsonb,
  match_summary_schema_version int,
  evidence_item_id uuid,
  note_sha256 char(64),
  decision_record_id uuid,
  decided_by_kind text not null,
  decided_by uuid,
  second_approver_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_credential_verifications primary key (id),
  constraint fk_credential_verifications__credential_id foreign key (credential_id) references profile.credentials (id),
  constraint fk_credential_verifications__registry_id foreign key (registry_id) references profile.registries (id),
  constraint ck_credential_verifications__attempt_kind check (attempt_kind in ('initial','resubmission','scheduled_recheck','ts_reverification')),
  constraint ck_credential_verifications__method check (method in ('registry_api','registry_manual','issuer_email','document_review')),
  constraint ck_credential_verifications__result check (result in ('pending','verified','verified_with_note','needs_attention','unverifiable','expired','forgery_referred','registry_unavailable')),
  constraint ck_credential_verifications__evidence_grade check (evidence_grade in ('primary','secondary')),
  -- D-42: document review is never primary-grade.
  constraint ck_credential_verifications__document_review_secondary check (method <> 'document_review' or evidence_grade is distinct from 'primary'),
  constraint ck_credential_verifications__registry check (method not in ('registry_api','registry_manual') or registry_id is not null),
  constraint ck_credential_verifications__match_summary check (match_summary is null or (jsonb_typeof(match_summary) = 'object' and match_summary_schema_version is not null)),
  constraint ck_credential_verifications__note_sha256 check (note_sha256 ~ '^[0-9a-f]{64}$'),
  -- PRF-1, C16: a verified result has a method (not null), an evidence item, a grade and a Decision Record.
  constraint ck_credential_verifications__verified_has_evidence check (
    result not like 'verified%' or (evidence_item_id is not null and evidence_grade is not null and decision_record_id is not null)),
  constraint ck_credential_verifications__adverse_has_evidence check (
    result not in ('unverifiable','forgery_referred') or evidence_item_id is not null),
  constraint ck_credential_verifications__has_decision_record check (
    result in ('pending','registry_unavailable') or decision_record_id is not null),
  constraint ck_credential_verifications__decided_by_kind check (decided_by_kind in ('system','staff')),
  -- PRF-2, C4: adverse outcomes are never recorded by a system actor.
  constraint ck_credential_verifications__human_adverse check (result not in ('unverifiable','forgery_referred') or decided_by_kind = 'staff'),
  constraint ck_credential_verifications__system_scope check (
    decided_by_kind <> 'system'
    or result in ('pending','registry_unavailable','needs_attention','expired')
    or (result = 'verified' and method = 'registry_api')),
  constraint ck_credential_verifications__staff_named check (decided_by_kind <> 'staff' or decided_by is not null),
  -- Two-person referral (profile.two_person_referral).
  constraint ck_credential_verifications__second_approver check (second_approver_id is null or second_approver_id <> decided_by),
  constraint ck_credential_verifications__forgery_two_person check (result <> 'forgery_referred' or second_approver_id is not null)
);
create index ix_credential_verifications__credential_id__recorded_at on profile.credential_verifications (credential_id, recorded_at);
comment on table profile.credential_verifications is 'Every verification attempt and result (11 §2.2). class:append_only; scope:owner+staff; retention:credential_evidence. evidence_item_id and decision_record_id are standing ids (no cross-module FK)';
create trigger credential_verifications__append_only before update or delete on profile.credential_verifications
  for each row execute function platform.forbid_mutation();
create trigger credential_verifications__no_truncate before truncate on profile.credential_verifications
  for each statement execute function platform.forbid_mutation();

alter table profile.credentials
  add constraint fk_credentials__current_verification_id foreign key (current_verification_id)
  references profile.credential_verifications (id) deferrable initially deferred;

-- ---------------------------------------------------------------------------------------------------------
-- Identity verifications (E-06; C15, C4; 35 R-091, R-092)
-- ---------------------------------------------------------------------------------------------------------
create table profile.identity_verifications (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  method text not null,
  reviews_id uuid,
  attempt_no int not null default 1,
  status text not null,
  provider text,
  vendor_session_ref text,
  handoff_state text,
  failure_code text,
  document_country char(2),
  document_type text,
  name_match text,
  checks_passed text[],
  vendor_data_delete_on date,
  vendor_data_deleted_at timestamptz,
  manual_review_reason text,
  requested_check_code text,
  sla_due_at timestamptz,
  decided_by uuid,
  decision_record_id uuid,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_identity_verifications primary key (id),
  constraint fk_identity_verifications__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint fk_identity_verifications__reviews_id foreign key (reviews_id) references profile.identity_verifications (id),
  constraint uq_identity_verifications__provider__vendor_session_ref unique (provider, vendor_session_ref),
  constraint ck_identity_verifications__method check (method in ('provider','manual_review')),
  constraint ck_identity_verifications__attempt_no check (attempt_no >= 1),
  constraint ck_identity_verifications__status check (status in ('started','processing','in_review','passed','failed','abandoned','referred')),
  constraint ck_identity_verifications__method_status check (
    (method = 'provider' and status in ('started','processing','passed','failed','abandoned'))
    or (method = 'manual_review' and status in ('in_review','passed','referred'))),
  constraint ck_identity_verifications__provider check (provider in ('didit','persona','stripe_identity')),
  constraint ck_identity_verifications__provider_session check (method <> 'provider' or (provider is not null and vendor_session_ref is not null)),
  constraint ck_identity_verifications__vendor_session_ref check (char_length(vendor_session_ref) <= 200),
  constraint ck_identity_verifications__handoff_state check (handoff_state in ('none','qr_shown','on_phone','returned')),
  constraint ck_identity_verifications__failure_code check (failure_code in ('blurred','glare','document_expired','document_unsupported','liveness_failed','face_mismatch','name_mismatch','vendor_error')),
  constraint ck_identity_verifications__failed check (status <> 'failed' or failure_code is not null),
  constraint ck_identity_verifications__document_country check (document_country ~ '^[A-Z]{2}$'),
  constraint ck_identity_verifications__document_type check (document_type in ('passport','driving_licence','national_id','residence_permit','other')),
  constraint ck_identity_verifications__name_match check (name_match in ('exact','partial','none')),
  constraint ck_identity_verifications__checks_passed check (checks_passed <@ array['document','liveness','face_match','name','age']::text[]),
  constraint ck_identity_verifications__manual_review_reason check (manual_review_reason in ('max_attempts','accessibility','unsupported_country','name_mismatch','practitioner_request')),
  constraint ck_identity_verifications__manual check (method <> 'manual_review' or manual_review_reason is not null),
  constraint ck_identity_verifications__requested_check_code check (requested_check_code in ('didit_document_only','didit_assisted','live_video_check')),
  constraint ck_identity_verifications__passed check (status <> 'passed' or (decision_record_id is not null and completed_at is not null)),
  constraint ck_identity_verifications__manual_decided check (method <> 'manual_review' or status = 'in_review' or decided_by is not null),
  constraint ck_identity_verifications__referred check (status <> 'referred' or decision_record_id is not null)
);
create index ix_identity_verifications__practitioner_id__created_at on profile.identity_verifications (practitioner_id, created_at);
create index ix_identity_verifications__in_review on profile.identity_verifications (created_at) where status = 'in_review';
create unique index uq_identity_verifications__one_open_session on profile.identity_verifications (practitioner_id)
  where method = 'provider' and status in ('started','processing');
create unique index uq_identity_verifications__one_open_review on profile.identity_verifications (practitioner_id)
  where method = 'manual_review' and status = 'in_review';
comment on table profile.identity_verifications is 'Identity verification sessions and manual reviews (11 §2.2, §3.4). Results only: no image, selfie or video is ever stored (C15, 35 R-091). class:mutable (terminal rows frozen); scope:owner+staff; retention:biometric_result';
create trigger identity_verifications__set_audit_columns before insert or update on profile.identity_verifications
  for each row execute function platform.set_audit_columns();

-- Terminal rows are frozen; the only later write is the vendor-deletion stamp (C15 purge job).
create function profile.identity_verifications_freeze_terminal()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'PROFILE.IDV_FROZEN: identity verifications are never deleted' using errcode = 'restrict_violation';
  end if;
  if old.status in ('passed','failed','abandoned','referred') then
    if (pg_catalog.to_jsonb(new) - array['vendor_data_deleted_at','updated_at','updated_by','lock_version'])
       is distinct from (pg_catalog.to_jsonb(old) - array['vendor_data_deleted_at','updated_at','updated_by','lock_version'])
       or (old.vendor_data_deleted_at is not null and new.vendor_data_deleted_at is distinct from old.vendor_data_deleted_at) then
      raise exception 'PROFILE.IDV_FROZEN: % is terminal', old.status using errcode = 'restrict_violation';
    end if;
  end if;
  return new;
end;
$$;
create trigger identity_verifications__freeze_terminal before update or delete on profile.identity_verifications
  for each row execute function profile.identity_verifications_freeze_terminal();

-- ---------------------------------------------------------------------------------------------------------
-- Work authorisation (E-08): append-only versions + erasable companion texts (35 R-126)
-- ---------------------------------------------------------------------------------------------------------
create table profile.work_authorisations (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  version_no int not null,
  residence_country char(2) not null,
  details_sha256 char(64),
  tax_residence_country char(2) not null,
  declarations jsonb not null,
  declarations_schema_version int not null,
  eligibility_status text not null,
  eligibility_rule_version int not null,
  status text not null default 'current',
  declared_at timestamptz not null default now(),
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_work_authorisations primary key (id),
  constraint fk_work_authorisations__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint uq_work_authorisations__practitioner_id__version_no unique (practitioner_id, version_no),
  constraint ck_work_authorisations__version_no check (version_no > 0),
  constraint ck_work_authorisations__residence_country check (residence_country ~ '^[A-Z]{2}$'),
  constraint ck_work_authorisations__tax_residence_country check (tax_residence_country ~ '^[A-Z]{2}$'),
  constraint ck_work_authorisations__details_sha256 check (details_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_work_authorisations__declarations check (jsonb_typeof(declarations) = 'array'),
  constraint ck_work_authorisations__eligibility_status check (eligibility_status in ('eligible','not_yet','not_possible')),
  constraint ck_work_authorisations__eligibility_rule_version check (eligibility_rule_version > 0),
  constraint ck_work_authorisations__status check (status in ('current','superseded'))
);
create unique index uq_work_authorisations__one_current on profile.work_authorisations (practitioner_id) where status = 'current';
comment on table profile.work_authorisations is 'Work-authorisation and tax-residence declarations (11 §2.2, §3.5). class:versioned_append (insert-only versions; the only update is status current -> superseded, trigger work_authorisations__append_only_except_supersede); scope:owner+staff; retention:contract_records';

create function profile.work_authorisations_supersede_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or tg_op = 'TRUNCATE' then
    raise exception 'APPEND_ONLY_VIOLATION: % on profile.work_authorisations is not allowed', tg_op using errcode = 'restrict_violation';
  end if;
  if old.status = 'current' and new.status = 'superseded'
     and (pg_catalog.to_jsonb(new) - 'status') = (pg_catalog.to_jsonb(old) - 'status') then
    return new;
  end if;
  raise exception 'APPEND_ONLY_VIOLATION: work authorisation versions are immutable; only current -> superseded'
    using errcode = 'restrict_violation';
end;
$$;
create trigger work_authorisations__append_only_except_supersede before update or delete on profile.work_authorisations
  for each row execute function profile.work_authorisations_supersede_only();
create trigger work_authorisations__no_truncate before truncate on profile.work_authorisations
  for each statement execute function platform.forbid_mutation();

create table profile.work_authorisation_texts (
  id uuid not null default app.uuid_v7(),
  details_sha256 char(64) not null,
  practitioner_id uuid not null,
  residence_region text,
  residence_city text,
  postal_code text,
  jurisdiction_answers jsonb,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_work_authorisation_texts primary key (id),
  constraint fk_work_authorisation_texts__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint uq_work_authorisation_texts__details_sha256 unique (details_sha256),
  constraint ck_work_authorisation_texts__details_sha256 check (details_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_work_authorisation_texts__residence_region check (char_length(residence_region) <= 100),
  constraint ck_work_authorisation_texts__residence_city check (char_length(residence_city) <= 100),
  constraint ck_work_authorisation_texts__postal_code check (char_length(postal_code) <= 20),
  constraint ck_work_authorisation_texts__jurisdiction_answers check (jurisdiction_answers is null or jsonb_typeof(jurisdiction_answers) = 'object')
);
create index ix_work_authorisation_texts__practitioner_id on profile.work_authorisation_texts (practitioner_id);
comment on table profile.work_authorisation_texts is 'Companion texts of work_authorisations keyed by hash (35 R-126). class:append_only (retention-deletable: whole-row delete by app_retention only, 00 §8.1); scope:owner+staff; retention:contract_records';
create trigger work_authorisation_texts__append_only before update or delete on profile.work_authorisation_texts
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger work_authorisation_texts__no_truncate before truncate on profile.work_authorisation_texts
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- Background checks (E-10, v1; flag profile.background_checks)
-- ---------------------------------------------------------------------------------------------------------
create table profile.background_checks (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  engagement_id uuid not null,
  required_by_offer_id uuid,
  consent_sections_opened text[],
  consent_copy_sha256 char(64),
  consented_at timestamptz,
  provider text,
  provider_ref text,
  status text not null default 'required',
  result_received_at timestamptz,
  valid_until date,
  reuse_scope text not null default 'engagement',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_background_checks primary key (id),
  constraint fk_background_checks__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint uq_background_checks__practitioner_id__engagement_id unique (practitioner_id, engagement_id),
  constraint ck_background_checks__consent_copy_sha256 check (consent_copy_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_background_checks__consented check (status in ('required','declined') or (consented_at is not null and consent_copy_sha256 is not null)),
  constraint ck_background_checks__provider check (provider ~ '^[a-z][a-z0-9_]{1,40}$'),
  constraint ck_background_checks__provider_ref check (char_length(provider_ref) <= 200),
  constraint ck_background_checks__status check (status in ('required','consented','submitted','in_progress','clear','needs_review','declined','expired')),
  constraint ck_background_checks__reuse_scope check (reuse_scope in ('engagement','practitioner'))
);
comment on table profile.background_checks is 'Client-required background checks (11 §2.2, §3.6, v1). class:mutable; scope:owner+staff; retention:credential_evidence. engagement_id is labs.engagements.id (no cross-module FK)';
create trigger background_checks__set_audit_columns before insert or update on profile.background_checks
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- Availability (C20: a forecast input, never lab-visible; PRF-13: minimum rate private)
-- ---------------------------------------------------------------------------------------------------------
create table profile.availability (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  hours_band text,
  time_zone text not null default 'UTC',
  start_on date,
  working_windows_mask int,
  preferred_engagement_types text[] not null default '{}',
  min_rate_minor bigint,
  min_rate_currency char(3),
  looking_paused_until timestamptz,
  looking_paused_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_availability primary key (id),
  constraint fk_availability__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint uq_availability__practitioner_id unique (practitioner_id),
  constraint ck_availability__hours_band check (hours_band in ('under_10','10_20','20_30','30_plus')),
  constraint ck_availability__time_zone check (char_length(time_zone) between 1 and 64),
  constraint ck_availability__working_windows_mask check (working_windows_mask between 0 and 2097151),
  constraint ck_availability__preferred_engagement_types check (preferred_engagement_types <@ array['ongoing','short','single_qualification','referee_review']::text[]),
  constraint ck_availability__min_rate_minor check (min_rate_minor >= 0),
  constraint ck_availability__min_rate_currency check (min_rate_currency ~ '^[A-Z]{3}$'),
  constraint ck_availability__min_rate check ((min_rate_minor is null) = (min_rate_currency is null)),
  constraint ck_availability__looking_paused_reason check (looking_paused_reason in ('busy','leave','other'))
);
comment on table profile.availability is 'Hours, time zone, working windows and private minimum rate (11 §2.2). class:mutable; scope:owner (+ staff without min rate), never lab (C20); retention:account_core';
create trigger availability__set_audit_columns before insert or update on profile.availability
  for each row execute function platform.set_audit_columns();

-- IANA time zone validation (PROFILE.TIME_ZONE_INVALID): pg_timezone_names is the server's zone database.
create function profile.availability_validate_time_zone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = new.time_zone) then
    raise exception 'PROFILE.TIME_ZONE_INVALID: %', new.time_zone using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger availability__validate_time_zone before insert or update of time_zone on profile.availability
  for each row execute function profile.availability_validate_time_zone();

-- Per-engagement-type minimum rates (E-47, deferred to v1 by 11 §2.2: same columns plus engagement_type).
create table profile.minimum_rate_overrides (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  engagement_type text not null,
  min_rate_minor bigint not null,
  min_rate_currency char(3) not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_minimum_rate_overrides primary key (id),
  constraint fk_minimum_rate_overrides__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint uq_minimum_rate_overrides__practitioner_id__engagement_type unique (practitioner_id, engagement_type),
  constraint ck_minimum_rate_overrides__engagement_type check (engagement_type in ('ongoing','short','single_qualification','referee_review')),
  constraint ck_minimum_rate_overrides__min_rate_minor check (min_rate_minor >= 0),
  constraint ck_minimum_rate_overrides__min_rate_currency check (min_rate_currency ~ '^[A-Z]{3}$')
);
comment on table profile.minimum_rate_overrides is 'Per-engagement-type private minimum rates (11 §2.2, v1). class:mutable; scope:owner only; retention:account_core';
create trigger minimum_rate_overrides__set_audit_columns before insert or update on profile.minimum_rate_overrides
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- Pseudonyms (00 §3.3; PRF-8: unique per audience scope, never reused)
-- ---------------------------------------------------------------------------------------------------------
create table profile.pseudonyms (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  audience_type text not null,
  scope_id uuid,
  code text not null,
  retired_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_pseudonyms primary key (id),
  constraint fk_pseudonyms__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint ck_pseudonyms__audience_type check (audience_type in ('lab_org','referee_network')),
  constraint ck_pseudonyms__scope check ((audience_type = 'lab_org') = (scope_id is not null)),
  constraint ck_pseudonyms__code check (
    (audience_type = 'lab_org' and code ~ '^P-[0-9A-HJKMNP-TV-Z]{4,8}$')
    or (audience_type = 'referee_network' and code ~ '^RF-[0-9A-HJKMNP-TV-Z]{4,8}$'))
);
create unique index uq_pseudonyms__practitioner__audience on profile.pseudonyms
  (practitioner_id, audience_type, coalesce(scope_id, '00000000-0000-0000-0000-000000000000'::uuid));
-- Retired codes keep their row, so a code is never reused in its scope.
create unique index uq_pseudonyms__audience__code on profile.pseudonyms
  (audience_type, coalesce(scope_id, '00000000-0000-0000-0000-000000000000'::uuid), code);
comment on table profile.pseudonyms is 'Stable per-audience codes (11 §2.2, §4.9). class:mutable (insert-only in practice; retired_at is the only update); scope:owner+staff; labs only through lab_pseudonyms(); retention:account_core';
comment on column profile.pseudonyms.scope_id is 'internal: lab_org_id of the tenant for audience_type lab_org';
create trigger pseudonyms__set_audit_columns before insert or update on profile.pseudonyms
  for each row execute function platform.set_audit_columns();

create function profile.pseudonyms_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'PROFILE.PSEUDONYM_IMMUTABLE: pseudonyms are retired, never deleted' using errcode = 'restrict_violation';
  end if;
  if (new.practitioner_id, new.audience_type, new.scope_id, new.code) is distinct from (old.practitioner_id, old.audience_type, old.scope_id, old.code)
     or (old.retired_at is not null and new.retired_at is distinct from old.retired_at) then
    raise exception 'PROFILE.PSEUDONYM_IMMUTABLE: a code never changes and stays retired' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger pseudonyms__guard before update or delete on profile.pseudonyms
  for each row execute function profile.pseudonyms_guard();

-- ---------------------------------------------------------------------------------------------------------
-- Taxonomy suggestions and the pool projection
-- ---------------------------------------------------------------------------------------------------------
create table profile.taxonomy_suggestions (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  kind text not null,
  text text not null,
  status text not null default 'open',
  resolved_field_id uuid,
  resolved_in_version int,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_taxonomy_suggestions primary key (id),
  constraint fk_taxonomy_suggestions__practitioner_id foreign key (practitioner_id) references profile.practitioners (id),
  constraint fk_taxonomy_suggestions__resolved_field_id foreign key (resolved_field_id) references profile.fields (id),
  constraint ck_taxonomy_suggestions__kind check (kind in ('field','credential_type')),
  constraint ck_taxonomy_suggestions__text check (char_length(text) between 1 and 300),
  constraint ck_taxonomy_suggestions__status check (status in ('open','accepted','merged','declined')),
  constraint ck_taxonomy_suggestions__resolved check (status = 'open' or (resolved_by is not null and resolved_at is not null))
);
create index ix_taxonomy_suggestions__status on profile.taxonomy_suggestions (status, created_at);
comment on table profile.taxonomy_suggestions is '"Describe your field" suggestions (E-02). class:mutable; scope:owner+staff; retention:account_pii';
create trigger taxonomy_suggestions__set_audit_columns before insert or update on profile.taxonomy_suggestions
  for each row execute function platform.set_audit_columns();

create table profile.pool_index (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  field_ids uuid[] not null default '{}',
  verified_credential_type_ids uuid[] not null default '{}',
  max_years_in_practice int,
  language_codes text[] not null default '{}',
  hours_band text,
  region_group text,
  is_identity_verified boolean not null default false,
  is_looking boolean not null default true,
  last_paid_at timestamptz,
  refreshed_at timestamptz not null default now(),
  constraint pk_pool_index primary key (id),
  constraint uq_pool_index__practitioner_id unique (practitioner_id),
  constraint ck_pool_index__hours_band check (hours_band in ('under_10','10_20','20_30','30_plus')),
  constraint ck_pool_index__region_group check (region_group ~ '^[a-z_]+$')
);
create index ix_pool_index__field_ids on profile.pool_index using gin (field_ids);
create index ix_pool_index__verified_credential_type_ids on profile.pool_index using gin (verified_credential_type_ids);
create index ix_pool_index__language_codes on profile.pool_index using gin (language_codes);
comment on table profile.pool_index is 'Pool projection for counts (11 §2.2). class:projection (rebuildable); scope:system only (counts through count_verified_pool); retention:projection';

-- ---------------------------------------------------------------------------------------------------------
-- Access views and definer functions (11 §6.2; 35 R-007, R-070; integration round 2 B5)
-- ---------------------------------------------------------------------------------------------------------

-- Staff masked identities (renamed from v_identities_masked, R-007): initials, country, has_dob.
create function profile.identities_masked()
returns table (practitioner_id uuid, initials text, country_of_residence char(2), has_dob boolean,
               legal_name_locked boolean, has_pending_legal_name boolean, erased boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select i.practitioner_id,
         nullif(pg_catalog.upper(pg_catalog.string_agg(pg_catalog.left(w, 1), '' order by o)), ''),
         i.country_of_residence, i.date_of_birth_ciphertext is not null, i.legal_name_locked_at is not null,
         i.pending_legal_name is not null, i.erased_at is not null
    from profile.practitioner_identities i
    left join lateral pg_catalog.regexp_split_to_table(coalesce(i.legal_name, i.preferred_name, ''), '\s+')
         with ordinality as t(w, o) on t.w <> ''
   where (select app.staff_can('profiles:read_masked'))
   group by i.practitioner_id, i.country_of_residence, i.date_of_birth_ciphertext, i.legal_name_locked_at,
            i.pending_legal_name, i.erased_at
$$;
comment on function profile.identities_masked() is 'Masked identity rows for staff with profiles:read_masked (11 §6.2); nothing for anyone else.';

create view profile.identities_masked_v with (security_invoker = true, security_barrier = true) as
  select * from profile.identities_masked();
comment on view profile.identities_masked_v is 'Access view (35 R-007): staff read masked identities; full values only through profile.reveal_identity.';

-- RevealPii (11 §5.1): staff with profiles:reveal_pii and a listed purpose; every reveal is audited.
create function profile.reveal_identity(p_practitioner_id uuid, p_purpose text, p_correlation_id uuid default null)
returns table (practitioner_id uuid, legal_name text, preferred_name text, pronouns text, country_of_residence char(2),
               pending_legal_name text, date_of_birth_ciphertext bytea)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not (select app.staff_can('profiles:reveal_pii')) then
    raise exception 'PROFILE.FORBIDDEN: profiles:reveal_pii required' using errcode = '42501';
  end if;
  if p_purpose is null or p_purpose not in ('verification','payment','legal_request','safety') then
    raise exception 'PROFILE.PURPOSE_REQUIRED: purpose must be one of verification, payment, legal_request, safety' using errcode = '22023';
  end if;
  perform platform.record_audit('reveal_pii', 'practitioner_identity', coalesce(p_correlation_id, app.uuid_v7()),
    p_object_id => p_practitioner_id, p_subject_practitioner_id => p_practitioner_id, p_purpose_code => p_purpose,
    p_details => pg_catalog.jsonb_build_object('fields', 'identity'));
  return query
    select i.practitioner_id, i.legal_name, i.preferred_name, i.pronouns, i.country_of_residence, i.pending_legal_name,
           i.date_of_birth_ciphertext
      from profile.practitioner_identities i
     where i.practitioner_id = p_practitioner_id;
end;
$$;
comment on function profile.reveal_identity(uuid, text, uuid) is 'RevealPii (11 §5.1, 00 §14): purpose-bound reveal for staff with profiles:reveal_pii; writes platform.audit_log.';

-- Staff view of work authorisations with city and postcode masked (11 §6.2).
create view profile.work_authorisations_masked_v with (security_invoker = true, security_barrier = true) as
  select w.id, w.practitioner_id, w.version_no, w.residence_country, w.tax_residence_country, w.eligibility_status,
         w.eligibility_rule_version, w.status, w.declared_at, t.residence_region,
         case when t.residence_city is null then null else pg_catalog.left(t.residence_city, 1) || '…' end as residence_city_masked,
         case when t.postal_code is null then null else pg_catalog.left(t.postal_code, 2) || '…' end as postal_code_masked
    from profile.work_authorisations w
    left join profile.work_authorisation_texts t on t.details_sha256 = w.details_sha256;
comment on view profile.work_authorisations_masked_v is 'Access view: staff read declarations with city and postcode masked (11 §6.2).';

-- Lab-facing pseudonym resolution (11 §6.2, PRF-6, X10): keyed by the caller's own position in the input array,
-- never returning practitioner_id; nothing without projects:read on the tenant.
create function profile.lab_pseudonyms(p_lab_org_id uuid, p_practitioner_ids uuid[])
returns table (ref_key int, code text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.ord::int, p.code
    from pg_catalog.unnest(p_practitioner_ids) with ordinality as t(pid, ord)
    join profile.pseudonyms p
      on p.practitioner_id = t.pid and p.audience_type = 'lab_org' and p.scope_id = p_lab_org_id
   where (select app.has_lab_permission(p_lab_org_id, 'projects:read'))
   order by t.ord
$$;
comment on function profile.lab_pseudonyms(uuid, uuid[]) is 'Lab-facing pseudonym codes keyed by input position (11 §6.2, X10): never returns practitioner_id.';

-- Access view for other modules' lab-facing read models (35 R-070; integration round 2 B5): granted to app_system and
-- to work_lab_reader, the owner of the lab-scoped definer view work.lab_submission_v, which drops practitioner_id.
create view profile.lab_pseudonyms_v with (security_invoker = true, security_barrier = true) as
  select p.scope_id as lab_org_id, p.practitioner_id, p.code
    from profile.pseudonyms p
   where p.audience_type = 'lab_org';
comment on view profile.lab_pseudonyms_v is 'Access view (35 R-070): (lab_org_id, practitioner_id, code) for lab_org pseudonyms; app_system and work_lab_reader only.';

-- CountVerifiedPool (11 §5.2, PRF-7): raw counts for staff and app_system; every other caller gets counts below
-- n = 5 suppressed (00 §4 suppressSmallN). Lab members need projects:read on the tenant they name.
-- criteria: {"field_ids": [uuid], "credential_type_ids": [uuid], "language_codes": [text], "hours_bands": [text],
--            "identity_verified": bool, "looking_only": bool}
create function profile.count_verified_pool(p_criteria jsonb, p_lab_org_id uuid default null)
returns table (matching_count int, active_30d_count int, available_count int, is_suppressed boolean, k_threshold int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind text := app.actor_kind();
  v_raw boolean := app.is_system() or (v_kind = 'staff' and app.staff_member_id() is not null and app.aal() = 'aal2');
  v_k constant int := 5;
  v_fields uuid[] := coalesce(array(select pg_catalog.jsonb_array_elements_text(p_criteria -> 'field_ids'))::uuid[], '{}');
  v_types uuid[] := coalesce(array(select pg_catalog.jsonb_array_elements_text(p_criteria -> 'credential_type_ids'))::uuid[], '{}');
  v_langs text[] := coalesce(array(select pg_catalog.jsonb_array_elements_text(p_criteria -> 'language_codes')), '{}');
  v_bands text[] := coalesce(array(select pg_catalog.jsonb_array_elements_text(p_criteria -> 'hours_bands')), '{}');
  v_m int; v_a int; v_av int;
begin
  if p_criteria is null or pg_catalog.jsonb_typeof(p_criteria) <> 'object' then
    raise exception 'PROFILE.CRITERIA_INVALID' using errcode = '22023';
  end if;
  if v_kind = 'lab_member' and not app.has_lab_permission(p_lab_org_id, 'projects:read') then
    raise exception 'PROFILE.FORBIDDEN: projects:read required' using errcode = '42501';
  end if;
  select count(*) filter (where true),
         count(*) filter (where p.last_paid_at > pg_catalog.now() - interval '30 days'),
         count(*) filter (where p.is_looking and p.hours_band is not null)
    into v_m, v_a, v_av
    from profile.pool_index p
   where (cardinality(v_fields) = 0 or p.field_ids && v_fields)
     and (cardinality(v_types) = 0 or p.verified_credential_type_ids @> v_types)
     and (cardinality(v_langs) = 0 or p.language_codes && v_langs)
     and (cardinality(v_bands) = 0 or p.hours_band = any (v_bands))
     and (not coalesce((p_criteria ->> 'identity_verified')::boolean, false) or p.is_identity_verified)
     and (not coalesce((p_criteria ->> 'looking_only')::boolean, false) or p.is_looking);
  if v_raw then
    return query select v_m, v_a, v_av, false, null::int;
  else
    return query select case when v_m < v_k then null else v_m end,
                        case when v_a < v_k then null else v_a end,
                        case when v_av < v_k then null else v_av end,
                        (v_m < v_k or v_a < v_k or v_av < v_k), v_k;
  end if;
end;
$$;
comment on function profile.count_verified_pool(jsonb, uuid) is 'CountVerifiedPool (11 §5.2, PRF-7): suppressSmallN(n, 5) for every caller but staff and app_system.';

-- ---------------------------------------------------------------------------------------------------------
-- Reporting views (PL for 20; 34 §6.3; 35 R-008): invoker + barrier, select to app_system only
-- ---------------------------------------------------------------------------------------------------------

-- practitioner x validity interval: primary field (and ancestors), region group of the declared residence (never the
-- country), current-practice flag, practice setting, identity-verified instant.
create view profile.rv_practitioner_dimensions with (security_invoker = true, security_barrier = true) as
  with recursive anc(field_id, ancestor_id) as (
    select f.id, f.id from profile.fields f
    union all
    select a.field_id, f.parent_id from anc a join profile.fields f on f.id = a.ancestor_id where f.parent_id is not null
  ), wa as (
    select w.practitioner_id, w.residence_country, w.declared_at as valid_from,
           lead(w.declared_at) over (partition by w.practitioner_id order by w.version_no) as valid_to, w.recorded_at
      from profile.work_authorisations w
  )
  select pf.practitioner_id,
         pf.field_id as primary_field_id,
         (select array_agg(a.ancestor_id order by a.ancestor_id) from anc a where a.field_id = pf.field_id) as field_ancestor_ids,
         pf.is_current_practice,
         pf.practice_setting_code,
         c.region_group,
         greatest(coalesce(pf.confirmed_at, pf.created_at), coalesce(wa.valid_from, '-infinity'::timestamptz)) as valid_from,
         nullif(least(coalesce(pf.removed_at, 'infinity'::timestamptz), coalesce(wa.valid_to, 'infinity'::timestamptz)), 'infinity'::timestamptz) as valid_to,
         (select min(iv.completed_at) from profile.identity_verifications iv
           where iv.practitioner_id = pf.practitioner_id and iv.status = 'passed') as identity_verified_at,
         greatest(pf.created_at, coalesce(wa.recorded_at, pf.created_at)) as recorded_at
    from profile.practitioner_fields pf
    left join wa on wa.practitioner_id = pf.practitioner_id
                and wa.valid_from < coalesce(pf.removed_at, 'infinity'::timestamptz)
                and coalesce(wa.valid_to, 'infinity'::timestamptz) > coalesce(pf.confirmed_at, pf.created_at)
    left join platform.countries c on c.code = wa.residence_country
   where pf.is_primary;

-- credential x status change (from the append-only verification ledger, plus withdrawals).
create view profile.rv_credentials with (security_invoker = true, security_barrier = true) as
  select v.credential_id, c.practitioner_id, c.credential_type_id, c.field_id, v.method, v.evidence_grade,
         case when v.result = 'verified_with_note' then 'verified'
              when v.result in ('pending','registry_unavailable','forgery_referred') then 'checking'
              else v.result end as status,
         v.result,
         t.counts_for_cred_ver and v.result like 'verified%' and v.evidence_grade = 'primary'
           and v.method in ('registry_api','registry_manual','issuer_email') as counts_for_cred_ver,
         v.recorded_at as changed_at, v.recorded_at
    from profile.credential_verifications v
    join profile.credentials c on c.id = v.credential_id
    join profile.credential_types t on t.id = c.credential_type_id
  union all
  select c.id, c.practitioner_id, c.credential_type_id, c.field_id, null, null, 'withdrawn', null, false, c.updated_at, c.updated_at
    from profile.credentials c
   where c.status = 'withdrawn';

-- practitioner x snooze interval (current interval; history is in the profile.looking_for_work.* events).
create view profile.rv_availability with (security_invoker = true, security_barrier = true) as
  select a.practitioner_id, a.hours_band, a.looking_paused_until,
         case when a.looking_paused_until is not null then a.updated_at end as paused_from,
         a.updated_at as recorded_at
    from profile.availability a;

-- credential type x field x day, primary verified counts (non-row, declared by 11; no practitioner id).
create view profile.rv_credential_mix with (security_invoker = true, security_barrier = true) as
  select c.credential_type_id, c.field_id, (c.verified_at at time zone 'UTC')::date as verified_on, count(*)::int as verified_primary_count
    from profile.credentials c
    join profile.credential_verifications v on v.id = c.current_verification_id
    join profile.credential_types t on t.id = c.credential_type_id
   where c.status = 'verified' and v.evidence_grade = 'primary' and t.counts_for_cred_ver
   group by c.credential_type_id, c.field_id, (c.verified_at at time zone 'UTC')::date;

-- verification: method, submitted -> result seconds (no practitioner id).
create view profile.rv_credential_verification_turnaround with (security_invoker = true, security_barrier = true) as
  select v.id as credential_verification_id, c.credential_type_id, v.method, v.result, v.attempt_kind,
         s.recorded_at as submitted_at, v.recorded_at as decided_at,
         floor(extract(epoch from (v.recorded_at - s.recorded_at)))::bigint as turnaround_seconds
    from profile.credential_verifications v
    join profile.credentials c on c.id = v.credential_id
    join lateral (select max(p.recorded_at) as recorded_at from profile.credential_verifications p
                   where p.credential_id = v.credential_id and p.result = 'pending' and p.recorded_at <= v.recorded_at) s on true
   where v.result not in ('pending','registry_unavailable') and s.recorded_at is not null;

-- field x day counts (non-row, declared by 11; no practitioner id).
create view profile.rv_pool_by_field with (security_invoker = true, security_barrier = true) as
  select f.field_id, (p.refreshed_at at time zone 'UTC')::date as refreshed_on,
         count(*)::int as practitioner_count,
         count(*) filter (where p.is_identity_verified)::int as identity_verified_count,
         count(*) filter (where p.is_looking)::int as looking_count
    from profile.pool_index p
    cross join lateral pg_catalog.unnest(p.field_ids) as f(field_id)
   group by f.field_id, (p.refreshed_at at time zone 'UTC')::date;

-- ---------------------------------------------------------------------------------------------------------
-- RLS (11 §6.2)
-- ---------------------------------------------------------------------------------------------------------
do $rls$
declare
  v_table text;
  v_tables text[] := array['taxonomy_versions','fields','practice_settings','credential_types','registries','registry_coverages',
    'practitioner_identities','cv_documents','experience_entries','education_entries','practitioner_fields','practitioner_languages',
    'professional_links','credentials','credential_verifications','identity_verifications','work_authorisations',
    'work_authorisation_texts','background_checks','availability','minimum_rate_overrides','pseudonyms','taxonomy_suggestions','pool_index'];
begin
  foreach v_table in array v_tables loop
    execute format('alter table profile.%I enable row level security', v_table);
    execute format('alter table profile.%I force row level security', v_table);
    execute format('revoke all on profile.%I from public, anon, authenticated, app_system, app_retention', v_table);
    -- Jobs read every row (00 §5.4 System); command handlers read what they write (writer).
    execute format('create policy %I on profile.%I for select to app_system using (true)', v_table || '__select__system', v_table);
    execute format('create policy %I on profile.%I for select to writer_profile using (true)', v_table || '__select__writer', v_table);
    execute format('create policy %I on profile.%I for insert to writer_profile with check (true)', v_table || '__insert__writer', v_table);
    execute format('grant select on profile.%I to app_system, writer_profile', v_table);
    execute format('grant insert on profile.%I to writer_profile', v_table);
  end loop;
  -- Mutable tables: writer updates (append-only ones never).
  foreach v_table in array array['taxonomy_versions','fields','practice_settings','credential_types','registries','registry_coverages',
    'practitioner_identities','cv_documents','experience_entries','education_entries','practitioner_fields','practitioner_languages',
    'professional_links','credentials','identity_verifications','work_authorisations','background_checks','availability',
    'minimum_rate_overrides','pseudonyms','taxonomy_suggestions','pool_index'] loop
    execute format('create policy %I on profile.%I for update to writer_profile using (true) with check (true)', v_table || '__update__writer', v_table);
    execute format('grant update on profile.%I to writer_profile', v_table);
  end loop;
end
$rls$;

-- Public taxonomy and coverage (GetTaxonomy, GetRegistryCoverage).
create policy taxonomy_versions__select__public on profile.taxonomy_versions for select to anon, authenticated using (status <> 'draft');
create policy taxonomy_versions__select__staff on profile.taxonomy_versions for select to authenticated using ((select app.staff_can('taxonomy:configure')));
create policy fields__select__public on profile.fields for select to anon, authenticated using (true);
create policy practice_settings__select__public on profile.practice_settings for select to anon, authenticated using (true);
create policy credential_types__select__public on profile.credential_types for select to anon, authenticated using (true);
create policy registries__select__public on profile.registries for select to anon, authenticated using (true);
create policy registry_coverages__select__public on profile.registry_coverages for select to anon, authenticated using (true);
grant select on profile.taxonomy_versions, profile.fields, profile.practice_settings, profile.credential_types,
  profile.registries, profile.registry_coverages to anon, authenticated;

-- Identity PII: owner only; staff through identities_masked_v / reveal_identity (no staff policy).
create policy practitioner_identities__select__owner on profile.practitioner_identities for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy practitioner_identities__update__owner on profile.practitioner_identities for update to authenticated
  using (practitioner_id = (select app.practitioner_id())) with check (practitioner_id = (select app.practitioner_id()));
grant select on profile.practitioner_identities to authenticated;
grant update (preferred_name, pronouns) on profile.practitioner_identities to authenticated;
create policy practitioner_identities__select__kernel on profile.practitioner_identities for select to profile_owner using (true);
grant select on profile.practitioner_identities to profile_owner;

-- Owner + masked staff on profile sections.
do $owner$
declare
  v_table text;
begin
  foreach v_table in array array['cv_documents','experience_entries','education_entries','practitioner_fields',
                                 'practitioner_languages','professional_links','work_authorisations','work_authorisation_texts',
                                 'identity_verifications','credentials','background_checks','availability',
                                 'minimum_rate_overrides','pseudonyms','taxonomy_suggestions'] loop
    execute format('create policy %I on profile.%I for select to authenticated using (practitioner_id = (select app.practitioner_id()))',
                   v_table || '__select__owner', v_table);
    execute format('grant select on profile.%I to authenticated', v_table);
  end loop;
  foreach v_table in array array['cv_documents','experience_entries','education_entries','practitioner_fields',
                                 'practitioner_languages','professional_links','work_authorisations','work_authorisation_texts',
                                 'availability','pseudonyms'] loop
    execute format('create policy %I on profile.%I for select to authenticated using ((select app.staff_can(%L)))',
                   v_table || '__select__staff', v_table, 'profiles:read_masked');
  end loop;
  -- Self-service drafts (11 §6.2): status and source columns are excluded by column grants.
  foreach v_table in array array['experience_entries','education_entries','practitioner_languages','professional_links'] loop
    execute format('create policy %I on profile.%I for insert to authenticated with check (practitioner_id = (select app.practitioner_id()))',
                   v_table || '__insert__owner', v_table);
    execute format('create policy %I on profile.%I for update to authenticated using (practitioner_id = (select app.practitioner_id())) with check (practitioner_id = (select app.practitioner_id()))',
                   v_table || '__update__owner', v_table);
  end loop;
end
$owner$;
grant insert (practitioner_id, role, organisation, start_on, end_on, is_current, description) on profile.experience_entries to authenticated;
grant update (role, organisation, start_on, end_on, is_current, description, deleted_at) on profile.experience_entries to authenticated;
grant insert (practitioner_id, degree, institution, field_id, completed_year) on profile.education_entries to authenticated;
grant update (degree, institution, field_id, completed_year, deleted_at) on profile.education_entries to authenticated;
grant insert (practitioner_id, language_code, level) on profile.practitioner_languages to authenticated;
grant update (level) on profile.practitioner_languages to authenticated;
grant insert (practitioner_id, kind, url, visibility) on profile.professional_links to authenticated;
grant update (url, visibility, removed_at) on profile.professional_links to authenticated;

-- Credentials: owner never sees the ciphertext or HMAC (column grants); staff field-scoped.
revoke select on profile.credentials from authenticated;
grant select (id, practitioner_id, credential_type_id, field_id, jurisdiction_code, issuer_name, number_last4, name_on_credential,
  issued_on, expires_on, status, attention_code, attention_detail, current_verification_id, verified_at, next_recheck_on,
  sla_clock_id, pending_referral_by, pending_referral_at, pending_referral_evidence_item_id, document_file_id, created_at,
  created_by, updated_at, updated_by, lock_version) on profile.credentials to authenticated;
create policy credentials__select__staff on profile.credentials for select to authenticated
  using ((select app.staff_can('credentials:read', null, field_id)));
create policy credential_verifications__select__owner on profile.credential_verifications for select to authenticated
  using (exists (select 1 from profile.credentials c where c.id = credential_id and c.practitioner_id = (select app.practitioner_id())));
create policy credential_verifications__select__staff on profile.credential_verifications for select to authenticated
  using ((select app.staff_can('credentials:read')));
grant select on profile.credential_verifications to authenticated;

create policy identity_verifications__select__staff on profile.identity_verifications for select to authenticated
  using ((select app.staff_can('identity_checks:read')));
create policy background_checks__select__staff on profile.background_checks for select to authenticated
  using ((select app.staff_can('background_checks:read')));
create policy taxonomy_suggestions__select__staff on profile.taxonomy_suggestions for select to authenticated
  using ((select app.staff_can('taxonomy:configure')));

-- Availability: staff never see the minimum rate (PRF-13, column grants); labs never see any row (C20).
revoke select on profile.availability from authenticated;
grant select (id, practitioner_id, hours_band, time_zone, start_on, working_windows_mask, preferred_engagement_types,
  looking_paused_until, looking_paused_reason, created_at, created_by, updated_at, updated_by, lock_version)
  on profile.availability to authenticated;
-- The owner reads the minimum rate through its own row; column grants apply to every authenticated caller, so the
-- owner's E-04/E-47 read runs the definer query below.
create function profile.my_minimum_rate()
returns table (min_rate_minor bigint, min_rate_currency char(3))
language sql
stable
security definer
set search_path = ''
as $$
  select a.min_rate_minor, a.min_rate_currency from profile.availability a where a.practitioner_id = (select app.practitioner_id())
$$;
comment on function profile.my_minimum_rate() is 'The calling practitioner''s private minimum rate (E-04, E-47; PRF-13). Nobody else reads it.';
create policy availability__select__kernel on profile.availability for select to profile_owner using (true);
grant select on profile.availability to profile_owner;

-- Work-authorisation texts: whole-row delete by app_retention only (R-126).
create policy work_authorisation_texts__select__retention on profile.work_authorisation_texts for select to app_retention using (true);
create policy work_authorisation_texts__delete__retention on profile.work_authorisation_texts for delete to app_retention using (true);
grant select, delete on profile.work_authorisation_texts to app_retention;

-- Pool index: projection rebuilt by the writer; counts only through count_verified_pool.
create policy pool_index__delete__writer on profile.pool_index for delete to writer_profile using (true);
grant delete on profile.pool_index to writer_profile;
create policy pool_index__select__kernel on profile.pool_index for select to profile_owner using (true);
grant select on profile.pool_index to profile_owner;

-- Pseudonyms: definer resolution and the lab-scoped definer view owner (integration round 2 B5).
create policy pseudonyms__select__kernel on profile.pseudonyms for select to profile_owner using (true);
grant select on profile.pseudonyms to profile_owner;
do $lab_reader$
begin
  if not exists (select 1 from pg_roles where rolname = 'work_lab_reader') then
    -- Non-login owner of 15's lab-scoped definer view (00 §6); 15's migration finds it already created.
    create role work_lab_reader nologin noinherit nobypassrls;
  end if;
end
$lab_reader$;
grant usage on schema profile to work_lab_reader;
grant select on profile.pseudonyms to work_lab_reader;
create policy pseudonyms__select__lab_reader on profile.pseudonyms for select to work_lab_reader using (audience_type = 'lab_org');

-- Views: access views and reporting views.
revoke all on profile.identities_masked_v, profile.work_authorisations_masked_v, profile.lab_pseudonyms_v,
  profile.rv_practitioner_dimensions, profile.rv_credentials, profile.rv_availability, profile.rv_credential_mix,
  profile.rv_credential_verification_turnaround, profile.rv_pool_by_field from public, anon, authenticated;
grant select on profile.identities_masked_v, profile.work_authorisations_masked_v to authenticated;
grant select on profile.lab_pseudonyms_v to app_system, work_lab_reader;
grant select on profile.rv_practitioner_dimensions, profile.rv_credentials, profile.rv_availability, profile.rv_credential_mix,
  profile.rv_credential_verification_turnaround, profile.rv_pool_by_field to app_system;

-- Definer functions read through these kernel policies (forced RLS applies to the owner role).
create policy credentials__select__kernel on profile.credentials for select to profile_owner using (true);
grant select on profile.credentials to profile_owner;

-- reveal_identity records audit rows from profile's definer function (00 §14; same grant 18's kernel holds).
grant usage on schema platform to profile_owner;
grant execute on function platform.record_audit(text, text, uuid, text, uuid, text, text, text, uuid, uuid, text, uuid, text,
  uuid, uuid, uuid, uuid, uuid, text, text, text, uuid, jsonb, int, text) to profile_owner;

-- ---------------------------------------------------------------------------------------------------------
-- Permissions introduced by 11 (11 §6.1) and their role mapping
-- ---------------------------------------------------------------------------------------------------------
insert into iam.permissions (code, actor_kind, owner_module, description) values
  ('credentials:read',          'staff',      'profile', 'Read credential claims and verification history (field-scoped).'),
  ('credentials:decide',        'staff',      'profile', 'Record credential verification results (field-scoped).'),
  ('identity_checks:read',      'staff',      'profile', 'Read identity verification results and manual reviews.'),
  ('identity_checks:decide',    'staff',      'profile', 'Decide manual identity reviews.'),
  ('background_checks:read',    'staff',      'profile', 'Read client-required background checks (v1).'),
  ('taxonomy:configure',        'staff',      'profile', 'Edit the expertise taxonomy and registry coverage.'),
  ('network:read',              'lab_member', 'profile', 'See pseudonymous practitioner profiles in the directory (v1, contract-gated by D-78).')
on conflict (code) do update
  set actor_kind = excluded.actor_kind, owner_module = excluded.owner_module, description = excluded.description;

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from (values
    ('vetting_reviewer',     array['credentials:read','identity_checks:read']),
    ('verification_officer', array['credentials:read','credentials:decide','identity_checks:read','identity_checks:decide','background_checks:read']),
    ('ts_lead',              array['credentials:read','identity_checks:read','identity_checks:decide']),
    ('supply_ops',           array['taxonomy:configure'])
  ) as m(role_code, permission_codes)
  join iam.roles r on r.code = m.role_code
  join iam.permissions p on p.code = any (m.permission_codes)
on conflict (role_id, permission_id) do nothing;

-- ---------------------------------------------------------------------------------------------------------
-- PII classification (00 §14; C15: pii:sensitive only on the two envelope-encrypted columns)
-- ---------------------------------------------------------------------------------------------------------
select platform.tag_columns('profile.taxonomy_versions', 'public', '{"published_by":"internal","approved_by":"internal","created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('profile.fields', 'public', '{"created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('profile.practice_settings', 'public', '{"created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('profile.credential_types', 'public', '{"created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('profile.registries', 'public', '{"created_by":"internal","updated_by":"internal","lock_version":"internal"}');
select platform.tag_columns('profile.registry_coverages', 'public', '{"created_by":"internal","updated_by":"internal","lock_version":"internal"}');
select platform.tag_columns('profile.practitioner_identities', 'internal',
  '{"preferred_name":"pii:direct","pronouns":"pii:indirect","legal_name":"pii:direct","pending_legal_name":"pii:direct","pending_legal_name_reason":"pii:direct","date_of_birth_ciphertext":"pii:sensitive","country_of_residence":"pii:indirect"}');
select platform.tag_columns('profile.cv_documents', 'internal', '{"parsed_payload":"pii:direct"}');
select platform.tag_columns('profile.experience_entries', 'internal', '{"role":"pii:indirect","organisation":"pii:indirect","start_on":"pii:indirect","end_on":"pii:indirect","description":"pii:indirect"}');
select platform.tag_columns('profile.education_entries', 'internal', '{"degree":"pii:indirect","institution":"pii:indirect","completed_year":"pii:indirect"}');
select platform.tag_columns('profile.practitioner_fields', 'internal');
select platform.tag_columns('profile.practitioner_languages', 'internal');
select platform.tag_columns('profile.professional_links', 'internal', '{"url":"pii:indirect"}');
select platform.tag_columns('profile.credentials', 'internal',
  '{"number_ciphertext":"pii:sensitive","number_last4":"pii:indirect","number_hmac":"pii:indirect","name_on_credential":"pii:direct","issuer_name":"pii:indirect","attention_detail":"pii:indirect","issued_on":"pii:indirect","expires_on":"pii:indirect"}');
select platform.tag_columns('profile.credential_verifications', 'internal');
select platform.tag_columns('profile.identity_verifications', 'internal',
  '{"document_country":"pii:indirect","document_type":"pii:indirect","name_match":"pii:indirect","checks_passed":"pii:indirect","failure_code":"pii:indirect","vendor_session_ref":"pii:indirect"}');
select platform.tag_columns('profile.work_authorisations', 'internal', '{"residence_country":"pii:indirect","tax_residence_country":"pii:indirect","declarations":"pii:indirect"}');
select platform.tag_columns('profile.work_authorisation_texts', 'internal',
  '{"residence_region":"pii:indirect","residence_city":"pii:direct","postal_code":"pii:direct","jurisdiction_answers":"pii:indirect"}');
select platform.tag_columns('profile.background_checks', 'internal');
select platform.tag_columns('profile.availability', 'internal', '{"time_zone":"pii:indirect","min_rate_minor":"pii:indirect","min_rate_currency":"pii:indirect","looking_paused_reason":"pii:indirect"}');
select platform.tag_columns('profile.minimum_rate_overrides', 'internal', '{"min_rate_minor":"pii:indirect","min_rate_currency":"pii:indirect"}');
select platform.tag_columns('profile.pseudonyms', 'internal');
select platform.tag_columns('profile.taxonomy_suggestions', 'internal', '{"text":"pii:indirect"}');
select platform.tag_columns('profile.pool_index', 'internal');

select platform.apply_schema_ownership('profile');

-- Function privileges (after ownership): trigger functions are never called directly.
revoke all on function profile.set_document_audit_columns(), profile.taxonomy_rows_guard(),
  profile.practitioner_identities_lock_legal_name(), profile.identity_verifications_freeze_terminal(),
  profile.work_authorisations_supersede_only(), profile.availability_validate_time_zone(), profile.pseudonyms_guard() from public;
revoke all on function profile.identities_masked(), profile.reveal_identity(uuid, text, uuid), profile.lab_pseudonyms(uuid, uuid[]),
  profile.count_verified_pool(jsonb, uuid), profile.my_minimum_rate() from public;
grant execute on function profile.identities_masked(), profile.reveal_identity(uuid, text, uuid) to authenticated;
grant execute on function profile.lab_pseudonyms(uuid, uuid[]) to authenticated, app_system;
grant execute on function profile.count_verified_pool(jsonb, uuid) to anon, authenticated, app_system;
grant execute on function profile.my_minimum_rate() to authenticated;
