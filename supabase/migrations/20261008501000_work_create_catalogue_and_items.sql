-- module: work
-- class: expand
-- forward-fix: tables are never dropped; a faulty guard is replaced by a later expand migration; a brief-type plugin change is a new brief_type_versions row, never an edit (15 §2.3.2).
--
-- Module 15 (Work Execution), part 1 of 4: the brief-type plugin registry and content. Final shape per 15 §2.2,
-- §2.3, §3.1, §3.2, §3.4, §3.5 and §6.2 with `35` R-009, R-010, R-021, R-070, R-084 applied in the document.
-- Tables: brief_types, brief_type_versions, brief_config_versions, item_imports, items.
--
-- Tenant rule (15 §2.2): lab_org_id is null only on platform-owned qualification and calibration sets. Tenant
-- children use composite (lab_org_id, parent_id) keys; with MATCH SIMPLE a null tenant skips that check, so
-- children also carry a plain foreign key on the parent id.
--
-- SQL-level guarantees: brief-type codes are a format, not a value list (a new type is a row, not a
-- migration); a registered plugin version never changes except its status (I15); a configuration freezes from
-- its first non-draft status and a `judgment` change on an open engagement is `scheduled` behind a Standard
-- release with a DR (C3, I3); item slots stay within the required authorings (I17); content deletion keeps
-- the content hash (C15).

-- Audit columns of versioned documents (00 §6: version_no + status, never lock_version).
create function work.set_document_audit_columns()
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
-- work.brief_types and work.brief_type_versions
-- ---------------------------------------------------------------------------------------------------------
create table work.brief_types (
  id uuid not null default app.uuid_v7(),
  code text not null,
  ui_label_key text not null,
  allowed_purposes text[] not null,
  mobile_capable boolean not null default false,
  current_version_id uuid,
  available_from text not null,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_brief_types primary key (id),
  constraint uq_brief_types__code unique (code),
  -- A format check, not a value list: adding a type is a row, not a migration (15 §2.2).
  constraint ck_brief_types__code_format check (code ~ '^[a-z][a-z0-9_]{2,40}$'),
  constraint ck_brief_types__ui_label_key check (ui_label_key ~ '^[a-z][a-z0-9_.]{2,100}$'),
  constraint ck_brief_types__purposes check (cardinality(allowed_purposes) >= 1
    and allowed_purposes <@ array['production','qualification','calibration','ceiling','realism','gold_check']::text[]),
  constraint ck_brief_types__phase check (available_from in ('mvp','v1','v2')),
  constraint ck_brief_types__status check (status in ('active','deprecated','retired'))
);
comment on table work.brief_types is 'Catalogue of brief types (task types) (15 §2.2, §2.3). class:mutable (reference data); scope:app catalogue; retention:permanent';
create trigger brief_types__set_audit_columns before insert or update on work.brief_types
  for each row execute function platform.set_audit_columns();

create table work.brief_type_versions (
  id uuid not null default app.uuid_v7(),
  brief_type_id uuid not null,
  version text not null,
  major int generated always as ((split_part(version, '.', 1))::int) stored,
  plugin_sha256 char(64) not null,
  content_schema jsonb not null,
  config_schema jsonb not null,
  answer_schema jsonb not null,
  measures jsonb not null,
  question_kinds text[] not null,
  artefact_kinds text[] not null,
  anchor_kinds text[] not null,
  capabilities text[] not null default '{}',
  renderer_key text not null,
  validator_key text not null,
  release text not null,
  status text not null default 'registered',
  registered_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_brief_type_versions primary key (id),
  constraint fk_brief_type_versions__brief_type_id foreign key (brief_type_id) references work.brief_types (id),
  constraint uq_brief_type_versions__type_version unique (brief_type_id, version),
  constraint uq_brief_type_versions__id_type unique (id, brief_type_id),
  constraint ck_brief_type_versions__semver check (version ~ '^\d+\.\d+\.\d+$'),
  constraint ck_brief_type_versions__plugin_sha256 check (plugin_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_brief_type_versions__schemas check (jsonb_typeof(content_schema) = 'object' and jsonb_typeof(config_schema) = 'object'
                                                    and jsonb_typeof(answer_schema) = 'object' and jsonb_typeof(measures) in ('object','array')),
  constraint ck_brief_type_versions__keys check (renderer_key ~ '^[a-z][a-z0-9_]*@[0-9]+$' and validator_key ~ '^[a-z][a-z0-9_]*@[0-9]+$'),
  constraint ck_brief_type_versions__capabilities check (capabilities <@ array['code_runner','critic','live_chat','media_blur',
                                                                          'reference_answer_tab','self_test']::text[]),
  constraint ck_brief_type_versions__release check (char_length(release) between 1 and 64),
  constraint ck_brief_type_versions__status check (status in ('registered','active','deprecated','retired'))
);
create index ix_brief_type_versions__type_status on work.brief_type_versions (brief_type_id, status);
comment on table work.brief_type_versions is 'One registered brief-type plugin version: exported schemas, measures, renderer and validator keys (15 §2.2, §2.3). class:versioned_document (immutable except status); scope:app catalogue; retention:permanent';
create trigger brief_type_versions__set_audit_columns before insert or update on work.brief_type_versions
  for each row execute function work.set_document_audit_columns();

-- I15: a registered plugin version never changes; only §3.5 status moves.
create function work.brief_type_versions_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  -- `major` is a stored generated column, not yet computed in a BEFORE trigger.
  v_status_only text[] := array['status','updated_at','updated_by','major'];
begin
  if tg_op = 'DELETE' then
    raise exception 'WORK.PLUGIN_VERSION_IMMUTABLE: a registered plugin version is never deleted' using errcode = 'restrict_violation';
  end if;
  if (pg_catalog.to_jsonb(new) - v_status_only) is distinct from (pg_catalog.to_jsonb(old) - v_status_only) then
    raise exception 'WORK.PLUGIN_HASH_CHANGED: brief type version % is immutable', old.version using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in
     (('registered','active'), ('active','deprecated'), ('deprecated','active'), ('deprecated','retired')) then
    raise exception 'WORK.INVALID_TRANSITION: brief type version % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger brief_type_versions__immutable before update or delete on work.brief_type_versions
  for each row execute function work.brief_type_versions_immutable();
create trigger brief_type_versions__no_truncate before truncate on work.brief_type_versions
  for each statement execute function platform.forbid_mutation();

alter table work.brief_types
  add constraint fk_brief_types__current_version_id foreign key (current_version_id, id)
    references work.brief_type_versions (id, brief_type_id) deferrable initially deferred;

-- ---------------------------------------------------------------------------------------------------------
-- work.brief_config_versions
-- ---------------------------------------------------------------------------------------------------------
create table work.brief_config_versions (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  scope_type text not null,
  scope_id uuid not null,
  brief_type_id uuid not null,
  brief_type_version_id uuid not null,
  version_no int not null,
  status text not null default 'draft',
  effective_at timestamptz,
  change_class text,
  standard_release_id uuid,
  config jsonb not null,
  config_schema_version int not null,
  config_sha256 char(64) not null,
  clause_ids uuid[] not null default '{}',
  validated_standard_version_id uuid,
  estimate_min_seconds int not null,
  estimate_max_seconds int not null,
  idle_hold_minutes int,
  mobile_ok boolean not null default false,
  requires_attestation boolean not null default false,
  allow_device_cache boolean not null default true,
  authorings_per_item smallint not null default 1,
  published_at timestamptz,
  published_by uuid,
  decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_brief_config_versions primary key (id),
  constraint uq_brief_config_versions__tenant_id unique (lab_org_id, id),
  constraint uq_bcv__scope_type_version unique (scope_type, scope_id, brief_type_id, version_no),
  constraint fk_brief_config_versions__brief_type_id foreign key (brief_type_id) references work.brief_types (id),
  -- The configured version belongs to the configured type.
  constraint fk_brief_config_versions__brief_type_version_id foreign key (brief_type_version_id, brief_type_id)
    references work.brief_type_versions (id, brief_type_id),
  constraint ck_bcv__tenant_or_platform_set check (lab_org_id is not null or scope_type in ('qualification','calibration_set')),
  constraint ck_brief_config_versions__engagement_tenant check (scope_type <> 'engagement' or lab_org_id is not null),
  constraint ck_brief_config_versions__scope_type check (scope_type in ('engagement','qualification','calibration_set')),
  constraint ck_brief_config_versions__version_no check (version_no >= 1),
  constraint ck_brief_config_versions__status check (status in ('draft','scheduled','published','superseded','retired')),
  constraint ck_brief_config_versions__change_class check (change_class in ('initial','presentation_only','estimate_only','judgment')),
  constraint ck_brief_config_versions__config check (jsonb_typeof(config) = 'object'),
  constraint ck_brief_config_versions__config_schema_version check (config_schema_version >= 1),
  constraint ck_brief_config_versions__config_sha256 check (config_sha256 ~ '^[0-9a-f]{64}$'),
  -- Estimates are a range, never a single number (P5).
  constraint ck_bcv__estimate check (estimate_min_seconds > 0 and estimate_max_seconds >= estimate_min_seconds),
  constraint ck_brief_config_versions__idle_hold_minutes check (idle_hold_minutes is null or idle_hold_minutes > 0),
  constraint ck_brief_config_versions__authorings check (authorings_per_item between 1 and 5),
  constraint ck_brief_config_versions__clauses check (cardinality(clause_ids) = 0 or validated_standard_version_id is not null),
  constraint ck_brief_config_versions__published check (status = 'draft'
    or (change_class is not null and published_at is not null and published_by is not null and effective_at is not null)),
  -- C3 / I3: a scheduled configuration is a judgment change carried by a Standard release, with its DR.
  constraint ck_brief_config_versions__scheduled check (status <> 'scheduled'
    or (change_class = 'judgment' and standard_release_id is not null and decision_record_id is not null))
);
create unique index uq_bcv__one_published on work.brief_config_versions (scope_type, scope_id, brief_type_id) where status = 'published';
create unique index uq_bcv__one_scheduled on work.brief_config_versions (scope_type, scope_id, brief_type_id) where status = 'scheduled';
comment on table work.brief_config_versions is 'Question set, estimate range and presentation rules per scope (15 §2.2). class:versioned_document (immutable from published); scope:tenant or platform set; retention:tenant_content';
create trigger brief_config_versions__set_audit_columns before insert or update on work.brief_config_versions
  for each row execute function work.set_document_audit_columns();

-- §3.4: immutable from the first non-draft status; a scheduled version returns to an editable draft when 13
-- withdraws its release; Mobile OK only on mobile-capable types (D-68).
create function work.brief_config_versions_immutable_after_publish()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status_only text[] := array['status','effective_at','updated_at','updated_by'];
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'WORK.CONFIG_IMMUTABLE: a % configuration is never deleted', old.status using errcode = 'restrict_violation';
    end if;
    return old;
  end if;
  if new.mobile_ok and not exists (select 1 from work.brief_types t where t.id = new.brief_type_id and t.mobile_capable) then
    raise exception 'WORK.MOBILE_NOT_SUPPORTED: brief type is not mobile capable (D-68)' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' then
    if new.status not in ('draft') then
      raise exception 'WORK.INVALID_TRANSITION: a configuration starts as a draft' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.lab_org_id, new.scope_type, new.scope_id, new.brief_type_id, new.version_no)
     is distinct from (old.lab_org_id, old.scope_type, old.scope_id, old.brief_type_id, old.version_no) then
    raise exception 'WORK.CONFIG_IMMUTABLE: scope, type and version never change' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in
     (('draft','published'), ('draft','scheduled'), ('scheduled','published'), ('scheduled','draft'),
      ('published','superseded'), ('published','retired')) then
    raise exception 'WORK.INVALID_TRANSITION: configuration % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status = 'draft' or (old.status = 'scheduled' and new.status = 'draft') then
    return new;
  end if;
  if (pg_catalog.to_jsonb(new) - v_status_only) is distinct from (pg_catalog.to_jsonb(old) - v_status_only) then
    raise exception 'WORK.CONFIG_IMMUTABLE: a % configuration never changes; publish a new version', old.status using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger brief_config_versions__immutable_after_publish before insert or update or delete on work.brief_config_versions
  for each row execute function work.brief_config_versions_immutable_after_publish();
create trigger brief_config_versions__no_truncate before truncate on work.brief_config_versions
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- work.item_imports
-- ---------------------------------------------------------------------------------------------------------
create table work.item_imports (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  engagement_id uuid not null,
  brief_config_version_id uuid not null,
  source text not null,
  source_file_id uuid,
  api_key_id uuid,
  idempotency_key text not null,
  status text not null default 'received',
  row_count int not null default 0,
  accepted_count int not null default 0,
  rejected_count int not null default 0,
  error_report_file_id uuid,
  failure_code text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_item_imports primary key (id),
  constraint uq_item_imports__tenant_id unique (lab_org_id, id),
  constraint uq_item_imports__idem unique (lab_org_id, idempotency_key),
  constraint fk_item_imports__brief_config_version_id foreign key (lab_org_id, brief_config_version_id)
    references work.brief_config_versions (lab_org_id, id),
  constraint ck_item_imports__source check (source in ('upload','api','bucket')),
  constraint ck_item_imports__api check (source <> 'api' or api_key_id is not null),
  constraint ck_item_imports__file check (source = 'api' or source_file_id is not null),
  constraint ck_item_imports__idempotency_key check (char_length(idempotency_key) between 1 and 200),
  constraint ck_item_imports__status check (status in ('received','validating','completed','completed_with_errors','failed')),
  constraint ck_item_imports__counts check (row_count >= 0 and accepted_count >= 0 and rejected_count >= 0
                                           and accepted_count + rejected_count <= row_count),
  constraint ck_item_imports__failed check ((status = 'failed') = (failure_code is not null)),
  constraint ck_item_imports__failure_code check (failure_code is null or failure_code ~ '^WORK\.[A-Z_]+$'),
  constraint ck_item_imports__completed check (status not in ('completed','completed_with_errors') or completed_at is not null)
);
create index ix_item_imports__project_status on work.item_imports (lab_org_id, project_id, status);
comment on table work.item_imports is 'A batch of items by upload, lab API or bucket (15 §2.2, §4.10). class:mutable; scope:tenant; retention:operational';
create trigger item_imports__set_audit_columns before insert or update on work.item_imports
  for each row execute function platform.set_audit_columns();

create function work.item_imports_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status <> old.status and (old.status, new.status) not in
     (('received','validating'), ('validating','completed'), ('validating','completed_with_errors'),
      ('validating','failed'), ('received','failed'), ('failed','received')) then
    raise exception 'WORK.INVALID_TRANSITION: item import % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if (new.lab_org_id, new.engagement_id, new.brief_config_version_id, new.idempotency_key)
     is distinct from (old.lab_org_id, old.engagement_id, old.brief_config_version_id, old.idempotency_key) then
    raise exception 'WORK.IMPORT_IMMUTABLE: an import keeps its tenant, engagement, configuration and key' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger item_imports__guard before update on work.item_imports
  for each row execute function work.item_imports_guard();

-- ---------------------------------------------------------------------------------------------------------
-- work.items
-- ---------------------------------------------------------------------------------------------------------
create table work.items (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  pool_type text not null,
  pool_id uuid not null,
  project_id uuid,
  engagement_id uuid,
  item_import_id uuid,
  external_ref text,
  brief_type_id uuid not null,
  brief_config_version_id uuid not null,
  content_manifest jsonb,
  content_schema_version int not null,
  content_sha256 char(64) not null,
  protected_category text,
  content_note_key text,
  authorings_required smallint not null default 1,
  authorings_reserved smallint not null default 0,
  authorings_submitted smallint not null default 0,
  priority int not null default 0,
  status text not null default 'queued',
  withdrawn_reason text,
  withdrawn_at timestamptz,
  content_deleted_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_items primary key (id),
  constraint uq_items__tenant_id unique (lab_org_id, id),
  constraint uq_items__external_ref unique (lab_org_id, project_id, external_ref),
  constraint fk_items__item_import_id foreign key (item_import_id) references work.item_imports (id),
  constraint fk_items__tenant_item_import_id foreign key (lab_org_id, item_import_id) references work.item_imports (lab_org_id, id),
  constraint fk_items__brief_type_id foreign key (brief_type_id) references work.brief_types (id),
  constraint fk_items__brief_config_version_id foreign key (brief_config_version_id) references work.brief_config_versions (id),
  constraint fk_items__tenant_brief_config_version_id foreign key (lab_org_id, brief_config_version_id)
    references work.brief_config_versions (lab_org_id, id),
  constraint ck_items__tenant_or_platform_set check (lab_org_id is not null or pool_type in ('qualification','calibration')),
  constraint ck_items__pool_type check (pool_type in ('engagement','qualification','calibration')),
  constraint ck_items__engagement_pool check (pool_type <> 'engagement'
    or (lab_org_id is not null and project_id is not null and engagement_id is not null and pool_id = engagement_id)),
  constraint ck_items__external_ref check (external_ref is null or char_length(external_ref) between 1 and 200),
  constraint ck_items__content_manifest check (content_manifest is null or jsonb_typeof(content_manifest) = 'object'),
  constraint ck_items__content_schema_version check (content_schema_version >= 1),
  constraint ck_items__content_sha256 check (content_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_items__protected_category check (protected_category is null or protected_category ~ '^[a-z][a-z0-9_]{1,63}$'),
  constraint ck_items__protected_note check (protected_category is null or content_note_key is not null),
  -- I17: reserved slots never exceed required authorings; surplus submissions only via the late-offline path.
  constraint ck_items__slots check (authorings_required >= 1 and authorings_reserved >= 0
                                    and authorings_reserved <= authorings_required and authorings_submitted >= 0),
  constraint ck_items__status check (status in ('queued','in_work','authored','finalised','withdrawn','content_deleted')),
  constraint ck_items__withdrawn_reason check (withdrawn_reason is null or char_length(withdrawn_reason) <= 280),
  constraint ck_items__withdrawn check (status <> 'withdrawn' or (withdrawn_at is not null and withdrawn_reason is not null)),
  -- C15: deleted content leaves the hash as proof, never the manifest.
  constraint ck_items__content_deleted check ((status = 'content_deleted') = (content_deleted_at is not null)
                                              and (status <> 'content_deleted' or content_manifest is null)),
  constraint ck_items__content_present check (status = 'content_deleted' or content_manifest is not null)
);
create index ix_items__queue on work.items (pool_type, pool_id, brief_type_id, priority desc, id) where status = 'queued';
create index ix_items__engagement_status on work.items (engagement_id, status);
comment on table work.items is 'The unit of content under judgment (15 §2.2). class:mutable; scope:tenant content or platform set; retention:item_content';
create trigger items__set_audit_columns before insert or update on work.items
  for each row execute function platform.set_audit_columns();

-- §3.1 transitions; identity and content never change except deletion of the content at retention.
create function work.items_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.lab_org_id, new.pool_type, new.pool_id, new.project_id, new.engagement_id, new.item_import_id, new.external_ref,
      new.brief_type_id, new.brief_config_version_id, new.content_schema_version, new.content_sha256, new.protected_category)
     is distinct from
     (old.lab_org_id, old.pool_type, old.pool_id, old.project_id, old.engagement_id, old.item_import_id, old.external_ref,
      old.brief_type_id, old.brief_config_version_id, old.content_schema_version, old.content_sha256, old.protected_category) then
    raise exception 'WORK.ITEM_CHANGED_AFTER_IMPORT: item identity and content never change' using errcode = 'restrict_violation';
  end if;
  if new.content_manifest is distinct from old.content_manifest and new.status <> 'content_deleted' then
    raise exception 'WORK.ITEM_CHANGED_AFTER_IMPORT: content changes only by deletion at retention' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in
     (('queued','in_work'), ('in_work','queued'), ('queued','authored'), ('in_work','authored'), ('authored','in_work'),
      ('authored','finalised'), ('queued','withdrawn'), ('in_work','withdrawn'), ('authored','withdrawn'),
      ('finalised','content_deleted'), ('withdrawn','content_deleted'), ('authored','content_deleted')) then
    raise exception 'WORK.INVALID_TRANSITION: item % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger items__guard before update on work.items
  for each row execute function work.items_guard();

-- =========================================================================================================
-- Row-level security (15 §6.2)
-- =========================================================================================================
do $rls$
declare
  v_table text;
begin
  foreach v_table in array array['brief_types','brief_type_versions','brief_config_versions','item_imports','items'] loop
    execute format('alter table work.%I enable row level security', v_table);
    execute format('alter table work.%I force row level security', v_table);
    execute format('revoke all on work.%I from public, anon, authenticated', v_table);
    execute format('grant select on work.%I to app_system', v_table);
    execute format('create policy %I on work.%I for select to app_system using (true)', v_table || '__select__system', v_table);
    execute format('grant select, insert, update on work.%I to writer_work', v_table);
    execute format('create policy %I on work.%I for select to writer_work using (true)', v_table || '__select__writer', v_table);
    execute format('create policy %I on work.%I for insert to writer_work with check (true)', v_table || '__insert__writer', v_table);
    execute format('create policy %I on work.%I for update to writer_work using (true) with check (true)', v_table || '__update__writer', v_table);
  end loop;
end
$rls$;
grant delete on work.brief_config_versions to writer_work;
create policy brief_config_versions__delete__writer on work.brief_config_versions for delete to writer_work using (status = 'draft');

-- Catalogue: no tenant data.
grant select on work.brief_types, work.brief_type_versions to authenticated;
create policy brief_types__select__authenticated on work.brief_types for select to authenticated using (true);
create policy brief_type_versions__select__authenticated on work.brief_type_versions for select to authenticated using (true);

-- Configurations: tenant, practitioners holding a brief pinned to them, staff.
grant select on work.brief_config_versions to authenticated;
create policy brief_config_versions__select__tenant on work.brief_config_versions for select to authenticated
  using (lab_org_id is not null and (select app.has_lab_permission(lab_org_id, 'projects:read')));
create policy brief_config_versions__select__staff on work.brief_config_versions for select to authenticated
  using ((select app.staff_can('work:read', lab_org_id)));

-- Imports: tenant (items:write or projects:read), staff.
grant select on work.item_imports to authenticated;
create policy item_imports__select__tenant on work.item_imports for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'items:write')) or (select app.has_lab_permission(lab_org_id, 'projects:read')));
create policy item_imports__select__staff on work.item_imports for select to authenticated
  using ((select app.staff_can('work:read', lab_org_id)));

-- Items: tenant content role, the practitioner or Referee working on it, staff with content:read in scope.
grant select on work.items to authenticated;
create policy items__select__tenant_content on work.items for select to authenticated
  using (lab_org_id is not null and (select app.has_lab_permission(lab_org_id, 'content:read')));
create policy items__select__assigned on work.items for select to authenticated
  using ((select app.has_active_brief_on(id)));
create policy items__select__staff on work.items for select to authenticated
  using ((select app.staff_can('content:read', lab_org_id)));
-- Retention executor: deletes content and marks the item (15 §6.2).
grant select, update (content_manifest, status, content_deleted_at, updated_at, updated_by, lock_version) on work.items to app_retention;
create policy items__select__retention on work.items for select to app_retention using (true);
create policy items__update__retention on work.items for update to app_retention
  using (status in ('finalised','withdrawn','authored')) with check (status = 'content_deleted');

-- =========================================================================================================
-- Classification (00 §14)
-- =========================================================================================================
select platform.tag_columns('work.brief_types', 'public', '{"created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('work.brief_type_versions', 'public', '{"release":"internal","created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('work.brief_config_versions', 'tenant:confidential', '{"published_by":"internal","created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('work.item_imports', 'tenant:confidential');
select platform.tag_columns('work.items', 'tenant:confidential', '{"content_manifest":"tenant:confidential"}');

select platform.apply_schema_ownership('work');

revoke all on function work.set_document_audit_columns() from public;
revoke all on function work.brief_type_versions_immutable() from public;
revoke all on function work.brief_config_versions_immutable_after_publish() from public;
revoke all on function work.item_imports_guard() from public;
revoke all on function work.items_guard() from public;
