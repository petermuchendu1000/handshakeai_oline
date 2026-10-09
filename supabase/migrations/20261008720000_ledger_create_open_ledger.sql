-- module: ledger
-- class: expand
-- forward-fix: published figures, frozen values and computations are never edited by a migration; a faulty guard is
-- replaced with `create or replace` in a later ledger migration; a new metric function is a new `fn_<key>_v<N+1>`.
--
-- 20 Open Ledger: the 16 tables of 20 §2.2 (34 §3.11) and the computation result type of 20 §4.1. Overlays: R-004
-- (`region_group` scope), R-007 (views), R-016 (LG-* keys), R-018 (`rsm` restatement prefix), R-021 and R-079 (kernel FKs
-- only: platform.files and platform.signing_keys; no FK into iam, standing or platform.job_runs), R-029, R-030, R-121
-- (`ledger_permanent`, `ledger_live`); integration round 2 (no subscription; `ResignArtifacts` appends signatures, so
-- publication_artifacts and project_ledger_exports stay insert-only) and round 3 (`LEDGER/publish_metric`).
--
-- Disclosure (C15, C20): anon and lab roles have no policy on metric_values; audience_figures and published_figures carry a
-- value only when the source metric value's verdict for that audience is `ok` (trigger), and a suppressed row carries no
-- value, n or CI (check constraints).
--
-- Decided in build (reported): FK targets the document names in other modules (`iam.users`, `standing.decision_records`,
-- `platform.job_runs`) are plain uuid columns (35 R-021 allows kernel FKs only into files, sla_clocks and signing_keys).

create function ledger.set_document_audit_columns()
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

-- Result row of every metric function `ledger.fn_<key>_v<N>(p_period_type, p_period_start, p_period_end, p_as_of)` (20 §4.1).
create type ledger.metric_result as (
  scope_type text, scope_key text, lab_org_id uuid, project_id uuid, component text,
  value_int bigint, value_dec numeric(18,6), currency char(3), ci_low_dec numeric(18,6), ci_high_dec numeric(18,6),
  n int, n_secondary int, max_contributor_share_bps int, distinct_contributors int, max_single_tenant_n int);

-- ---------------------------------------------------------------------------------------------------------
-- Registry: metric definitions, definition versions, method versions
-- ---------------------------------------------------------------------------------------------------------
create table ledger.method_versions (
  id uuid not null default app.uuid_v7(),
  version_no int not null,
  status text not null default 'draft',
  title text not null,
  body_md text not null,
  body_sha256 char(64) not null,
  pdf_file_id uuid,
  effective_from_quarter text not null,
  change_note text,
  approved_by uuid,
  second_approver_id uuid,
  approved_at timestamptz,
  decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_method_versions primary key (id),
  constraint uq_method_versions__version_no unique (version_no),
  constraint fk_method_versions__pdf_file_id foreign key (pdf_file_id) references platform.files (id),
  constraint ck_method_versions__version_no check (version_no > 0),
  constraint ck_method_versions__status check (status in ('draft','in_review','published','superseded')),
  constraint ck_method_versions__title check (char_length(title) between 1 and 200),
  constraint ck_method_versions__body_md check (char_length(body_md) <= 60000),
  constraint ck_method_versions__body_sha256 check (body_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_method_versions__quarter check (effective_from_quarter ~ '^[0-9]{4}-Q[1-4]$'),
  constraint ck_method_versions__change_note check ((version_no = 1 or change_note is not null) and char_length(change_note) <= 2000),
  constraint ck_method_versions__two_person check (approved_by is null or second_approver_id is null or approved_by <> second_approver_id),
  constraint ck_method_versions__published check (
    status not in ('published','superseded') or (approved_by is not null and second_approver_id is not null and approved_at is not null and decision_record_id is not null))
);
create unique index uq_method_versions__one_published on ledger.method_versions ((true)) where status = 'published';
comment on table ledger.method_versions is 'Module-wide methodology document (20 §2.2, §3.3). class:versioned_document (immutable from in_review); scope:public once published; retention:ledger_permanent';
create trigger method_versions__set_audit_columns before insert or update on ledger.method_versions
  for each row execute function ledger.set_document_audit_columns();

create table ledger.metric_definitions (
  id uuid not null default app.uuid_v7(),
  key text not null,
  slug text not null,
  name text not null,
  group_key text not null,
  commitment_ids text[] not null default '{}',
  owner_user_id uuid not null,
  status text not null default 'draft',
  current_version_id uuid,
  first_published_quarter text,
  retired_reason text,
  successor_definition_id uuid,
  display_order int not null default 100,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_metric_definitions primary key (id),
  constraint uq_metric_definitions__key unique (key),
  constraint uq_metric_definitions__slug unique (slug),
  constraint fk_metric_definitions__successor_definition_id foreign key (successor_definition_id) references ledger.metric_definitions (id),
  constraint ck_metric_definitions__key check (key ~ '^LG-[A-Z0-9]+(-[A-Z0-9]+)*$'),
  constraint ck_metric_definitions__slug check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint ck_metric_definitions__name check (char_length(name) between 1 and 120),
  constraint ck_metric_definitions__group_key check (group_key in ('work','pay','fair_endings','quality','delivery','operations','network')),
  constraint ck_metric_definitions__commitment_ids check (commitment_ids <@ array['C1','C2','C3','C4','C5','C6','C7','C8','C9','C10','C11','C12','C13','C14','C15','C16','C17','C18','C19','C20','C21','C22']::text[]),
  constraint ck_metric_definitions__status check (status in ('draft','live_internal','published','retired')),
  constraint ck_metric_definitions__first_published_quarter check (first_published_quarter ~ '^[0-9]{4}-Q[1-4]$'),
  constraint ck_metric_definitions__published check (status <> 'published' or first_published_quarter is not null),
  constraint ck_metric_definitions__retired check ((status = 'retired') = (retired_reason is not null) and char_length(retired_reason) <= 1000)
);
create index ix_metric_definitions__status on ledger.metric_definitions (status);
create index ix_metric_definitions__group_key__display_order on ledger.metric_definitions (group_key, display_order);
comment on table ledger.metric_definitions is 'One row per LG-* metric (20 §2.2, §3.1). class:mutable; scope:staff, public once published; retention:ledger_permanent. owner_user_id is iam.users.id (no cross-module FK)';
create trigger metric_definitions__set_audit_columns before insert or update on ledger.metric_definitions
  for each row execute function platform.set_audit_columns();

-- LED-12 (ledger.published_metric_cannot_be_unpublished) and no un-retire: draft -> live_internal -> published -> retired
-- (live_internal -> retired); key never changes; slug never changes once published (00 §3.3).
create function ledger.metric_definitions_transitions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'LEDGER.METRIC_IMMUTABLE: metrics are retired in public, never deleted' using errcode = 'restrict_violation';
  end if;
  if new.key <> old.key or (old.first_published_quarter is not null and new.slug <> old.slug) then
    raise exception 'LEDGER.METRIC_IMMUTABLE: key, and slug after first publication, never change' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and not (
       (old.status = 'draft' and new.status = 'live_internal')
       or (old.status = 'live_internal' and new.status in ('published','retired'))
       or (old.status = 'published' and new.status = 'retired')) then
    raise exception 'LEDGER.METRIC_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status = 'retired' and (pg_catalog.to_jsonb(new) - array['updated_at','updated_by','lock_version','display_order'])
                                 is distinct from (pg_catalog.to_jsonb(old) - array['updated_at','updated_by','lock_version','display_order']) then
    raise exception 'LEDGER.METRIC_TRANSITION_INVALID: a retired metric stays retired' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger metric_definitions__no_unretire before update or delete on ledger.metric_definitions
  for each row execute function ledger.metric_definitions_transitions();

create table ledger.metric_definition_versions (
  id uuid not null default app.uuid_v7(),
  metric_definition_id uuid not null,
  version_no int not null,
  status text not null default 'draft',
  plain_definition text not null,
  numerator text not null,
  denominator text,
  inclusion_rules text not null,
  exclusion_rules text not null,
  components jsonb not null,
  components_schema_version int not null default 1,
  unit_label text not null,
  privacy_unit text not null,
  min_n_public int,
  min_n_lab int,
  dominance_applies boolean not null default false,
  allowed_scopes text[] not null,
  audiences text[] not null,
  period_types text[] not null,
  is_forecast boolean not null default false,
  computation_ref text not null,
  query_sha256 char(64) not null,
  source_views text[] not null default '{}',
  target_direction text not null default 'none',
  target_component text,
  target_value_int bigint,
  target_value_dec numeric(18,6),
  refresh_cadence text not null,
  method_version_id uuid not null,
  change_note text,
  effective_from_quarter text not null,
  superseded_after_quarter text,
  submitted_by uuid,
  submitted_at timestamptz,
  approved_by uuid,
  second_approver_id uuid,
  approved_at timestamptz,
  decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_metric_definition_versions primary key (id),
  constraint fk_metric_definition_versions__metric_definition_id foreign key (metric_definition_id) references ledger.metric_definitions (id),
  constraint fk_metric_definition_versions__method_version_id foreign key (method_version_id) references ledger.method_versions (id),
  constraint uq_metric_definition_versions__metric_definition_id__version_no unique (metric_definition_id, version_no),
  constraint ck_metric_definition_versions__version_no check (version_no > 0),
  constraint ck_metric_definition_versions__status check (status in ('draft','in_review','approved','active','superseded')),
  constraint ck_metric_definition_versions__texts check (
    char_length(plain_definition) <= 600 and char_length(numerator) <= 1000 and char_length(denominator) <= 1000
    and char_length(inclusion_rules) <= 2000 and char_length(exclusion_rules) <= 2000 and char_length(unit_label) <= 40),
  constraint ck_metric_definition_versions__components check (jsonb_typeof(components) = 'array' and jsonb_array_length(components) >= 1),
  constraint ck_metric_definition_versions__privacy_unit check (privacy_unit in ('practitioner','case','project','pay_run','item','batch','engagement')),
  constraint ck_metric_definition_versions__min_n check ((min_n_public is null or min_n_public >= 1) and (min_n_lab is null or min_n_lab >= 1)),
  constraint ck_metric_definition_versions__allowed_scopes check (allowed_scopes <@ array['network','field','region_group','level','engagement_length_band','panel','project','lab']::text[] and cardinality(allowed_scopes) >= 1),
  constraint ck_metric_definition_versions__audiences check (audiences <@ array['staff','lab_project','public_live','public_quarterly']::text[] and cardinality(audiences) >= 1),
  constraint ck_metric_definition_versions__period_types check (period_types <@ array['rolling_30d','week','month','quarter','project_to_date']::text[] and cardinality(period_types) >= 1),
  constraint ck_metric_definition_versions__computation_ref check (computation_ref ~ '^ledger\.fn_[a-z0-9_]+_v[0-9]+$'),
  constraint ck_metric_definition_versions__query_sha256 check (query_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_metric_definition_versions__source_views check (array_to_string(source_views, ',') ~ '^([a-z_]+\.rv_[a-z0-9_]+(,|$))*$'),
  constraint ck_metric_definition_versions__target_direction check (target_direction in ('at_least','at_most','equal','none')),
  constraint ck_metric_definition_versions__target check (
    (target_direction = 'none' and target_value_int is null and target_value_dec is null)
    or (target_direction <> 'none' and target_component is not null and ((target_value_int is null) <> (target_value_dec is null)))),
  constraint ck_metric_definition_versions__refresh_cadence check (refresh_cadence in ('hourly','daily','weekly','quarterly_only')),
  constraint ck_metric_definition_versions__change_note check ((version_no = 1 or change_note is not null) and char_length(change_note) <= 2000),
  constraint ck_metric_definition_versions__quarters check (
    effective_from_quarter ~ '^[0-9]{4}-Q[1-4]$' and (superseded_after_quarter is null or superseded_after_quarter ~ '^[0-9]{4}-Q[1-4]$')),
  constraint ck_metric_definition_versions__two_person check (approved_by is null or second_approver_id is null or approved_by <> second_approver_id),
  constraint ck_metric_definition_versions__approved check (
    status not in ('approved','active') or (approved_by is not null and second_approver_id is not null and approved_at is not null and decision_record_id is not null))
);
create unique index uq_metric_definition_versions__one_active on ledger.metric_definition_versions (metric_definition_id) where status = 'active';
create index ix_metric_definition_versions__status on ledger.metric_definition_versions (status);
comment on table ledger.metric_definition_versions is 'One immutable version of a metric definition and computation (20 §2.2, §3.2). class:versioned_document (immutable from in_review); scope:staff, public when the metric is published; retention:ledger_permanent. decision_record_id is a standing DR id';
create trigger metric_definition_versions__set_audit_columns before insert or update on ledger.metric_definition_versions
  for each row execute function ledger.set_document_audit_columns();

alter table ledger.metric_definitions
  add constraint fk_metric_definitions__current_version_id foreign key (current_version_id)
  references ledger.metric_definition_versions (id) deferrable initially deferred;

-- LED-2 (ledger.definition_version_immutable_after_review): mutable only while draft; afterwards only the status moves
-- (in_review -> approved | superseded (returned), approved -> active, active -> superseded) with the facts each step sets.
create function ledger.metric_definition_versions_freeze()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_body constant text[] := array['status','approved_by','second_approver_id','approved_at','decision_record_id',
                                  'superseded_after_quarter','updated_at','updated_by'];
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'LEDGER.DEFINITION_VERSION_IMMUTABLE: version % is %', old.version_no, old.status using errcode = 'restrict_violation';
    end if;
    return old;
  end if;
  if old.status = 'draft' then
    if new.status not in ('draft','in_review') then
      raise exception 'LEDGER.DEFINITION_TRANSITION_INVALID: draft -> %', new.status using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (pg_catalog.to_jsonb(new) - v_body) is distinct from (pg_catalog.to_jsonb(old) - v_body) then
    raise exception 'LEDGER.DEFINITION_VERSION_IMMUTABLE: version % is immutable from in_review', old.version_no using errcode = 'restrict_violation';
  end if;
  if old.status = 'in_review' and new.status in ('in_review','approved','superseded') then
    return new;
  end if;
  if (old.approved_by, old.second_approver_id, old.approved_at, old.decision_record_id)
     is distinct from (new.approved_by, new.second_approver_id, new.approved_at, new.decision_record_id) then
    raise exception 'LEDGER.DEFINITION_VERSION_IMMUTABLE: approval facts are set once' using errcode = 'restrict_violation';
  end if;
  if (old.status = 'approved' and new.status in ('approved','active'))
     or (old.status = 'active' and new.status in ('active','superseded'))
     or (old.status = 'superseded' and new.status = 'superseded' and old.superseded_after_quarter is not distinct from new.superseded_after_quarter) then
    return new;
  end if;
  raise exception 'LEDGER.DEFINITION_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
end;
$$;
create trigger metric_definition_versions__freeze_on_review before update or delete on ledger.metric_definition_versions
  for each row execute function ledger.metric_definition_versions_freeze();
create trigger metric_definition_versions__no_truncate before truncate on ledger.metric_definition_versions
  for each statement execute function platform.forbid_mutation();

create function ledger.method_versions_freeze()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_body constant text[] := array['status','approved_by','second_approver_id','approved_at','decision_record_id','pdf_file_id','updated_at','updated_by'];
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'LEDGER.METHOD_VERSION_IMMUTABLE: version % is %', old.version_no, old.status using errcode = 'restrict_violation';
    end if;
    return old;
  end if;
  if old.status = 'draft' then
    if new.status not in ('draft','in_review') then
      raise exception 'LEDGER.METHOD_TRANSITION_INVALID: draft -> %', new.status using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (pg_catalog.to_jsonb(new) - v_body) is distinct from (pg_catalog.to_jsonb(old) - v_body)
     or (old.pdf_file_id is not null and new.pdf_file_id is distinct from old.pdf_file_id) then
    raise exception 'LEDGER.METHOD_VERSION_IMMUTABLE: version % is immutable from in_review', old.version_no using errcode = 'restrict_violation';
  end if;
  if old.status = 'in_review' and new.status in ('in_review','published') then
    return new;
  end if;
  if (old.approved_by, old.second_approver_id, old.approved_at, old.decision_record_id)
     is distinct from (new.approved_by, new.second_approver_id, new.approved_at, new.decision_record_id) then
    raise exception 'LEDGER.METHOD_VERSION_IMMUTABLE: approval facts are set once' using errcode = 'restrict_violation';
  end if;
  if (old.status = 'published' and new.status in ('published','superseded')) or (old.status = 'superseded' and new.status = 'superseded') then
    return new;
  end if;
  raise exception 'LEDGER.METHOD_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
end;
$$;
create trigger method_versions__freeze_on_review before update or delete on ledger.method_versions
  for each row execute function ledger.method_versions_freeze();
create trigger method_versions__no_truncate before truncate on ledger.method_versions
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- Quarter freezes (C6): mutable until frozen, then immutable
-- ---------------------------------------------------------------------------------------------------------
create table ledger.quarter_freezes (
  id uuid not null default app.uuid_v7(),
  quarter text not null,
  period_start date not null,
  period_end date not null,
  status text not null default 'open',
  settle_on date not null,
  due_on date not null,
  method_version_id uuid,
  current_run_id uuid,
  as_of timestamptz,
  check_all_metrics_present boolean not null default false,
  check_dq_blocking_passed boolean not null default false,
  check_breaches_explained boolean not null default false,
  check_definitions_noted boolean not null default false,
  check_shortfalls_written boolean not null default false,
  snapshot_sha256 char(64),
  public_snapshot_sha256 char(64),
  frozen_at timestamptz,
  frozen_by uuid,
  decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_quarter_freezes primary key (id),
  constraint uq_quarter_freezes__quarter unique (quarter),
  constraint fk_quarter_freezes__method_version_id foreign key (method_version_id) references ledger.method_versions (id),
  constraint ck_quarter_freezes__quarter check (quarter ~ '^[0-9]{4}-Q[1-4]$'),
  constraint ck_quarter_freezes__period check (period_end >= period_start and settle_on > period_end and due_on >= settle_on),
  constraint ck_quarter_freezes__status check (status in ('open','computing','in_review','frozen')),
  constraint ck_quarter_freezes__computing check (status = 'open' or (as_of is not null and method_version_id is not null)),
  constraint ck_quarter_freezes__hashes check (
    (snapshot_sha256 is null or snapshot_sha256 ~ '^[0-9a-f]{64}$') and (public_snapshot_sha256 is null or public_snapshot_sha256 ~ '^[0-9a-f]{64}$')),
  -- C6 backstop of FreezeQuarter (ledger.freeze_requires_all_published_metrics,
  -- ledger.freeze_requires_shortfall_note_for_missed_target): frozen only with the whole checklist, both hashes and a DR.
  constraint ck_quarter_freezes__frozen check (
    status <> 'frozen' or (check_all_metrics_present and check_dq_blocking_passed and check_breaches_explained
                           and check_definitions_noted and check_shortfalls_written and current_run_id is not null
                           and snapshot_sha256 is not null and public_snapshot_sha256 is not null
                           and frozen_at is not null and frozen_by is not null and decision_record_id is not null))
);
comment on table ledger.quarter_freezes is 'Quarterly freeze aggregate (20 §2.2, §3.5). class:mutable until frozen, then immutable; scope:staff (hashes public via publications); retention:ledger_permanent. current_run_id is platform.job_runs.id (no FK)';
create trigger quarter_freezes__set_audit_columns before insert or update on ledger.quarter_freezes
  for each row execute function platform.set_audit_columns();

create function ledger.quarter_freezes_immutable_when_frozen()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'LEDGER.FREEZE_IMMUTABLE: quarter freezes are never deleted' using errcode = 'restrict_violation';
  end if;
  if old.status = 'frozen' then
    raise exception 'LEDGER.FREEZE_IMMUTABLE: quarter % is frozen', old.quarter using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and not (
       (old.status = 'open' and new.status = 'computing') or (old.status = 'computing' and new.status = 'in_review')
       or (old.status = 'in_review' and new.status in ('computing','frozen'))) then
    raise exception 'LEDGER.FREEZE_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger quarter_freezes__immutable_when_frozen before update or delete on ledger.quarter_freezes
  for each row execute function ledger.quarter_freezes_immutable_when_frozen();

create table ledger.freeze_signoffs (
  id uuid not null default app.uuid_v7(),
  quarter_freeze_id uuid not null,
  computation_run_id uuid not null,
  signoff_role text not null,
  user_id uuid not null,
  decision text not null,
  comment text,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_freeze_signoffs primary key (id),
  constraint fk_freeze_signoffs__quarter_freeze_id foreign key (quarter_freeze_id) references ledger.quarter_freezes (id),
  constraint uq_freeze_signoffs__freeze_run_role_recorded unique (quarter_freeze_id, computation_run_id, signoff_role, recorded_at),
  constraint ck_freeze_signoffs__signoff_role check (signoff_role in ('data','legal','finance')),
  constraint ck_freeze_signoffs__decision check (decision in ('approved','rejected')),
  constraint ck_freeze_signoffs__comment check (char_length(comment) <= 2000 and (decision <> 'rejected' or comment is not null))
);
-- LED-9 (ledger.freeze_requires_three_distinct_signers): one person cannot approve in two roles for the same run.
create unique index uq_freeze_signoffs__user_per_run on ledger.freeze_signoffs (quarter_freeze_id, computation_run_id, user_id) where decision = 'approved';
comment on table ledger.freeze_signoffs is 'Data, Legal and Finance sign-offs per freeze run (20 §2.2). class:append_only; scope:staff; retention:ledger_permanent. user_id is iam.users.id';
create trigger freeze_signoffs__append_only before update or delete on ledger.freeze_signoffs
  for each row execute function platform.forbid_mutation();
create trigger freeze_signoffs__no_truncate before truncate on ledger.freeze_signoffs
  for each statement execute function platform.forbid_mutation();

create table ledger.shortfall_notes (
  id uuid not null default app.uuid_v7(),
  quarter_freeze_id uuid not null,
  metric_definition_id uuid not null,
  status text not null default 'draft',
  body_md text not null,
  what_changes text not null,
  author_id uuid not null,
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_shortfall_notes primary key (id),
  constraint fk_shortfall_notes__quarter_freeze_id foreign key (quarter_freeze_id) references ledger.quarter_freezes (id),
  constraint fk_shortfall_notes__metric_definition_id foreign key (metric_definition_id) references ledger.metric_definitions (id),
  constraint uq_shortfall_notes__quarter_freeze_id__metric_definition_id unique (quarter_freeze_id, metric_definition_id),
  constraint ck_shortfall_notes__status check (status in ('draft','approved')),
  constraint ck_shortfall_notes__body_md check (char_length(body_md) between 1 and 2000),
  constraint ck_shortfall_notes__what_changes check (char_length(what_changes) between 1 and 1000),
  constraint ck_shortfall_notes__approver check (approved_by is null or approved_by <> author_id),
  constraint ck_shortfall_notes__approved check (status <> 'approved' or (approved_by is not null and approved_at is not null))
);
comment on table ledger.shortfall_notes is '"Where we fell short" notes (20 §2.2, §3.8). class:mutable while its freeze is not frozen; scope:public after publication; retention:ledger_permanent';
create trigger shortfall_notes__set_audit_columns before insert or update on ledger.shortfall_notes
  for each row execute function platform.set_audit_columns();

create function ledger.shortfall_notes_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from ledger.quarter_freezes f
              where f.id = case when tg_op = 'DELETE' then old.quarter_freeze_id else new.quarter_freeze_id end
                and f.status = 'frozen') then
    raise exception 'LEDGER.FREEZE_IMMUTABLE: shortfall notes of a frozen quarter never change' using errcode = 'restrict_violation';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger shortfall_notes__frozen_guard before insert or update or delete on ledger.shortfall_notes
  for each row execute function ledger.shortfall_notes_guard();

-- ---------------------------------------------------------------------------------------------------------
-- Computations, data-quality results, raw values (append-only; live/project/dry-run rows retention-deletable)
-- ---------------------------------------------------------------------------------------------------------
create table ledger.restatements (
  id uuid not null default app.uuid_v7(),
  metric_definition_id uuid not null,
  quarter_freeze_id uuid not null,
  publication_id uuid not null,
  status text not null default 'proposed',
  cause text not null,
  reason_public text not null,
  old_published_figure_ids uuid[] not null,
  recomputation_id uuid,
  proposed_by uuid not null,
  decided_by uuid,
  decided_at timestamptz,
  rejection_reason text,
  decision_record_id uuid,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_restatements primary key (id),
  constraint fk_restatements__metric_definition_id foreign key (metric_definition_id) references ledger.metric_definitions (id),
  constraint fk_restatements__quarter_freeze_id foreign key (quarter_freeze_id) references ledger.quarter_freezes (id),
  constraint ck_restatements__status check (status in ('proposed','approved','published','rejected')),
  constraint ck_restatements__cause check (cause in ('source_correction','late_records','computation_defect','definition_defect')),
  constraint ck_restatements__reason_public check (char_length(reason_public) between 1 and 2000),
  constraint ck_restatements__old_figures check (cardinality(old_published_figure_ids) >= 1),
  constraint ck_restatements__decider check (decided_by is null or decided_by <> proposed_by),
  constraint ck_restatements__approved check (status not in ('approved','published') or (decided_by is not null and decided_at is not null and decision_record_id is not null and recomputation_id is not null)),
  constraint ck_restatements__rejected check ((status = 'rejected') = (rejection_reason is not null)),
  constraint ck_restatements__published check ((status = 'published') = (published_at is not null))
);
comment on table ledger.restatements is 'Corrections of published figures (20 §2.2, §3.7). class:mutable (two-person workflow; effects are append-only rows); scope:public once published; retention:ledger_permanent';
create trigger restatements__set_audit_columns before insert or update on ledger.restatements
  for each row execute function platform.set_audit_columns();

create table ledger.metric_computations (
  id uuid not null default app.uuid_v7(),
  run_id uuid not null,
  definition_version_id uuid not null,
  kind text not null,
  quarter_freeze_id uuid,
  restatement_id uuid,
  period_type text not null,
  period_start date not null,
  period_end date not null,
  as_of timestamptz not null,
  query_sha256 char(64) not null,
  code_release text not null,
  source_row_count bigint not null,
  input_digest_sha256 char(64) not null,
  status text not null,
  started_at timestamptz not null,
  finished_at timestamptz not null,
  error_code text,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_metric_computations primary key (id),
  constraint fk_metric_computations__definition_version_id foreign key (definition_version_id) references ledger.metric_definition_versions (id),
  constraint fk_metric_computations__quarter_freeze_id foreign key (quarter_freeze_id) references ledger.quarter_freezes (id),
  constraint fk_metric_computations__restatement_id foreign key (restatement_id) references ledger.restatements (id),
  constraint ck_metric_computations__kind check (kind in ('live','checkpoint','project','freeze','restatement','dry_run')),
  constraint ck_metric_computations__freeze check ((kind = 'freeze') = (quarter_freeze_id is not null)),
  constraint ck_metric_computations__restatement check ((kind = 'restatement') = (restatement_id is not null)),
  constraint ck_metric_computations__period_type check (period_type in ('rolling_30d','week','month','quarter','project_to_date')),
  constraint ck_metric_computations__period check (period_end >= period_start),
  constraint ck_metric_computations__freeze_as_of check (kind <> 'freeze' or as_of >= (period_end + 1)::timestamptz),
  constraint ck_metric_computations__hashes check (query_sha256 ~ '^[0-9a-f]{64}$' and input_digest_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_metric_computations__source_row_count check (source_row_count >= 0),
  constraint ck_metric_computations__status check (status in ('succeeded','checks_failed','failed')),
  constraint ck_metric_computations__error_code check ((status = 'failed') = (error_code is not null) and (error_code is null or error_code ~ '^LEDGER\.[A-Z_]+$')),
  constraint ck_metric_computations__times check (finished_at >= started_at)
);
create index ix_metric_computations__definition_version_id__period_start on ledger.metric_computations (definition_version_id, period_start);
create index ix_metric_computations__quarter_freeze_id on ledger.metric_computations (quarter_freeze_id);
create index ix_metric_computations__kind__as_of on ledger.metric_computations (kind, as_of);
comment on table ledger.metric_computations is 'One execution of one definition version over one period as of one instant (20 §2.2, §3.4). class:append_only (live, project and dry_run rows retention-deletable by app_retention); scope:staff; retention:ledger_live. run_id is platform.job_runs.id (no FK)';
create trigger metric_computations__append_only before update or delete on ledger.metric_computations
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger metric_computations__no_truncate before truncate on ledger.metric_computations
  for each statement execute function platform.forbid_mutation();

-- LED-3 (ledger.computation_refuses_hash_mismatch): a computation that produced values ran exactly the function whose
-- hash its version recorded; a mismatch is only ever recorded as `failed` with LEDGER.QUERY_HASH_MISMATCH.
create function ledger.metric_computations_hash_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_hash char(64);
begin
  select v.query_sha256 into v_hash from ledger.metric_definition_versions v where v.id = new.definition_version_id;
  if new.status in ('succeeded','checks_failed') and new.query_sha256 is distinct from v_hash then
    raise exception 'LEDGER.QUERY_HASH_MISMATCH: computation hash differs from the definition version''s query_sha256'
      using errcode = 'P0001';
  end if;
  if new.status = 'failed' and new.query_sha256 is distinct from v_hash and new.error_code <> 'LEDGER.QUERY_HASH_MISMATCH' then
    raise exception 'LEDGER.QUERY_HASH_MISMATCH: a mismatched hash is recorded only as LEDGER.QUERY_HASH_MISMATCH' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger metric_computations__hash_check before insert on ledger.metric_computations
  for each row execute function ledger.metric_computations_hash_check();

create table ledger.data_quality_results (
  id uuid not null default app.uuid_v7(),
  computation_id uuid not null,
  check_key text not null,
  severity text not null,
  result text not null,
  observed text,
  expected text,
  details jsonb,
  details_schema_version int,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_data_quality_results primary key (id),
  constraint fk_data_quality_results__computation_id foreign key (computation_id) references ledger.metric_computations (id),
  constraint uq_data_quality_results__computation_id__check_key unique (computation_id, check_key),
  constraint ck_data_quality_results__check_key check (check_key ~ '^[a-z][a-z0-9_]{1,60}$'),
  constraint ck_data_quality_results__severity check (severity in ('blocking','warning')),
  constraint ck_data_quality_results__result check (result in ('pass','warn','fail')),
  constraint ck_data_quality_results__texts check (char_length(observed) <= 500 and char_length(expected) <= 500),
  constraint ck_data_quality_results__details check (details is null or (jsonb_typeof(details) = 'object' and details_schema_version is not null))
);
comment on table ledger.data_quality_results is 'Per-computation data-quality check outcomes (20 §2.2). class:append_only (retention-deletable with its computation); scope:staff; retention:ledger_live';
create trigger data_quality_results__append_only before update or delete on ledger.data_quality_results
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger data_quality_results__no_truncate before truncate on ledger.data_quality_results
  for each statement execute function platform.forbid_mutation();

create table ledger.metric_values (
  id uuid not null default app.uuid_v7(),
  computation_id uuid not null,
  metric_definition_id uuid not null,
  definition_version_id uuid not null,
  scope_type text not null,
  scope_key text not null,
  lab_org_id uuid,
  project_id uuid,
  period_type text not null,
  period_start date not null,
  period_end date not null,
  as_of timestamptz not null,
  component text not null,
  value_kind text not null,
  value_int bigint,
  value_dec numeric(18,6),
  currency char(3),
  ci_low_dec numeric(18,6),
  ci_high_dec numeric(18,6),
  n int not null,
  n_secondary int,
  max_contributor_share_bps int,
  distinct_contributors int not null,
  max_single_tenant_n int,
  public_disclosure text not null,
  lab_disclosure text not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_metric_values primary key (id),
  constraint uq_metric_values__lab_org_id__id unique (lab_org_id, id),
  constraint uq_metric_values__cell unique (computation_id, scope_type, scope_key, component),
  constraint fk_metric_values__computation_id foreign key (computation_id) references ledger.metric_computations (id),
  constraint fk_metric_values__metric_definition_id foreign key (metric_definition_id) references ledger.metric_definitions (id),
  constraint fk_metric_values__definition_version_id foreign key (definition_version_id) references ledger.metric_definition_versions (id),
  constraint ck_metric_values__scope_type check (scope_type in ('network','field','region_group','level','engagement_length_band','panel','project','lab')),
  constraint ck_metric_values__network check (scope_type <> 'network' or scope_key = 'all'),
  constraint ck_metric_values__tenant check ((scope_type in ('project','lab')) = (lab_org_id is not null)),
  constraint ck_metric_values__project check ((scope_type = 'project') = (project_id is not null)),
  constraint ck_metric_values__period_type check (period_type in ('rolling_30d','week','month','quarter','project_to_date')),
  constraint ck_metric_values__period check (period_end >= period_start),
  constraint ck_metric_values__value_kind check (value_kind in ('count','ratio_bps','money_minor','money_minor_per_hour','seconds','days','coefficient')),
  constraint ck_metric_values__one_value check (
    (value_int is null and value_dec is null and public_disclosure = 'not_applicable' and lab_disclosure = 'not_applicable')
    or ((value_int is null) <> (value_dec is null))),
  constraint ck_metric_values__currency check (
    (currency is null or currency ~ '^[A-Z]{3}$') and ((value_kind in ('money_minor','money_minor_per_hour')) = (currency is not null) or (value_int is null and value_dec is null))),
  constraint ck_metric_values__ci check (ci_low_dec is null or ci_high_dec is null or ci_low_dec <= ci_high_dec),
  constraint ck_metric_values__n check (n >= 0 and distinct_contributors >= 0 and (n_secondary is null or n_secondary >= 0)),
  constraint ck_metric_values__share check (max_contributor_share_bps between 0 and 10000),
  constraint ck_metric_values__tenant_n check (max_single_tenant_n is null or max_single_tenant_n between 0 and n),
  constraint ck_metric_values__public_disclosure check (public_disclosure in ('ok','below_min_n','complementary','dominance','not_applicable')),
  constraint ck_metric_values__lab_disclosure check (lab_disclosure in ('ok','below_min_n','complementary','dominance','not_applicable'))
);
create index ix_metric_values__metric__scope__period on ledger.metric_values (metric_definition_id, scope_type, scope_key, period_type, period_end desc);
create index ix_metric_values__lab_org_id__project_id on ledger.metric_values (lab_org_id, project_id) where lab_org_id is not null;
comment on table ledger.metric_values is 'Raw computed values (20 §2.2). class:append_only (retention-deletable with live/project/dry-run computations); scope:staff+system only, never anon or lab (C15); retention:ledger_live';
create trigger metric_values__append_only before update or delete on ledger.metric_values
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger metric_values__no_truncate before truncate on ledger.metric_values
  for each statement execute function platform.forbid_mutation();

-- Values exist only for a computation that ran the recorded function (succeeded or checks_failed), and the cell copies its
-- computation's version and period.
create function ledger.metric_values_computation_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  c ledger.metric_computations;
begin
  select * into c from ledger.metric_computations m where m.id = new.computation_id;
  if c.status not in ('succeeded','checks_failed') then
    raise exception 'LEDGER.COMPUTATION_FAILED: a failed computation writes no values' using errcode = 'P0001';
  end if;
  if (new.definition_version_id, new.period_type, new.period_start, new.period_end, new.as_of)
     is distinct from (c.definition_version_id, c.period_type, c.period_start, c.period_end, c.as_of)
     or not exists (select 1 from ledger.metric_definition_versions v
                     where v.id = new.definition_version_id and v.metric_definition_id = new.metric_definition_id
                       and v.components @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('key', new.component))) then
    raise exception 'LEDGER.VALUE_MISMATCH: value cell does not match its computation or version components' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger metric_values__computation_check before insert on ledger.metric_values
  for each row execute function ledger.metric_values_computation_check();

-- ---------------------------------------------------------------------------------------------------------
-- Audience figures (projection), publications and published figures
-- ---------------------------------------------------------------------------------------------------------
create table ledger.audience_figures (
  id uuid not null default app.uuid_v7(),
  audience text not null,
  metric_definition_id uuid not null,
  definition_version_id uuid not null,
  source_metric_value_id uuid not null,
  scope_type text not null,
  scope_key text not null,
  lab_org_id uuid,
  project_id uuid,
  period_type text not null,
  period_start date not null,
  period_end date not null,
  as_of timestamptz not null,
  component text not null,
  state text not null,
  suppression_reason text,
  value_int bigint,
  value_dec numeric(18,6),
  currency char(3),
  ci_low_dec numeric(18,6),
  ci_high_dec numeric(18,6),
  n int,
  display_mode text not null default 'value',
  band_label text,
  refreshed_at timestamptz not null default now(),
  constraint pk_audience_figures primary key (id),
  constraint uq_audience_figures__lab_org_id__id unique (lab_org_id, id),
  constraint fk_audience_figures__metric_definition_id foreign key (metric_definition_id) references ledger.metric_definitions (id),
  constraint fk_audience_figures__definition_version_id foreign key (definition_version_id) references ledger.metric_definition_versions (id),
  constraint fk_audience_figures__source_metric_value_id foreign key (source_metric_value_id) references ledger.metric_values (id),
  constraint ck_audience_figures__audience check (audience in ('public_live','lab_project','staff')),
  constraint ck_audience_figures__tenant check ((audience = 'lab_project') = (lab_org_id is not null and project_id is not null)),
  constraint ck_audience_figures__state check (state in ('live','suppressed','not_applicable')),
  constraint ck_audience_figures__suppression_reason check (
    (state = 'suppressed') = (suppression_reason is not null) and (suppression_reason is null or suppression_reason in ('below_min_n','complementary','dominance','not_applicable'))),
  -- LED-6: a suppressed row carries no value, n or CI (the UI cannot leak one).
  constraint ck_audience_figures__suppressed_has_no_value check (
    state <> 'suppressed' or (value_int is null and value_dec is null and n is null and ci_low_dec is null and ci_high_dec is null and band_label is null)),
  constraint ck_audience_figures__live_has_value check (state <> 'live' or (value_int is not null or value_dec is not null or band_label is not null)),
  constraint ck_audience_figures__currency check (currency is null or currency ~ '^[A-Z]{3}$'),
  constraint ck_audience_figures__display_mode check (display_mode in ('value','band')),
  constraint ck_audience_figures__band check ((display_mode = 'band') = (band_label is not null) or state <> 'live')
);
create unique index uq_audience_figures__cell on ledger.audience_figures (audience, metric_definition_id, scope_type, scope_key, period_type, period_start, component);
create index ix_audience_figures__lab_org_id__project_id on ledger.audience_figures (lab_org_id, project_id) where lab_org_id is not null;
comment on table ledger.audience_figures is 'Suppressed, audience-ready projection for live audiences (20 §2.2). class:projection (rebuilt per computation run); scope:by audience (public_live to anon, lab_project by tenant, staff); retention:projection';

-- C15, C20 (ledger.public_figures_never_below_min_n, ledger.lab_figures_never_below_min_n): a figure carries a value
-- for an external audience only when disclosure control returned `ok` for that audience on its source cell, from a
-- computation that succeeded.
create function ledger.audience_figures_disclosure_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v ledger.metric_values;
  v_status text;
begin
  select * into v from ledger.metric_values m where m.id = new.source_metric_value_id;
  select c.status into v_status from ledger.metric_computations c where c.id = v.computation_id;
  if v_status <> 'succeeded' then
    raise exception 'LEDGER.NOT_PROJECTABLE: only values of succeeded computations are projected' using errcode = 'P0001';
  end if;
  if (new.metric_definition_id, new.definition_version_id, new.scope_type, new.scope_key, new.component, new.period_start, new.period_end)
     is distinct from (v.metric_definition_id, v.definition_version_id, v.scope_type, v.scope_key, v.component, v.period_start, v.period_end) then
    raise exception 'LEDGER.VALUE_MISMATCH: audience figure does not match its source cell' using errcode = 'P0001';
  end if;
  if new.state = 'live' and (
       (new.audience = 'public_live' and v.public_disclosure <> 'ok')
       or (new.audience = 'lab_project' and (v.lab_disclosure <> 'ok' or v.lab_org_id is distinct from new.lab_org_id))) then
    raise exception 'LEDGER.DISCLOSURE_VIOLATION: the source cell is suppressed for the % audience', new.audience using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger audience_figures__disclosure_check before insert or update on ledger.audience_figures
  for each row execute function ledger.audience_figures_disclosure_check();

create table ledger.publications (
  id uuid not null default app.uuid_v7(),
  quarter_freeze_id uuid not null,
  quarter text not null,
  status text not null default 'preparing',
  revision_no int not null default 1,
  method_version_id uuid not null,
  audit_status text not null default 'unaudited',
  auditor_name text,
  publish_at timestamptz,
  published_at timestamptz,
  published_by uuid,
  decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_publications primary key (id),
  constraint uq_publications__quarter_freeze_id unique (quarter_freeze_id),
  constraint uq_publications__quarter unique (quarter),
  constraint fk_publications__quarter_freeze_id foreign key (quarter_freeze_id) references ledger.quarter_freezes (id),
  constraint fk_publications__method_version_id foreign key (method_version_id) references ledger.method_versions (id),
  constraint ck_publications__quarter check (quarter ~ '^[0-9]{4}-Q[1-4]$'),
  constraint ck_publications__status check (status in ('preparing','ready','scheduled','published')),
  constraint ck_publications__revision_no check (revision_no >= 1),
  constraint ck_publications__audit_status check (audit_status in ('unaudited','audited')),
  constraint ck_publications__auditor check ((audit_status = 'audited') = (auditor_name is not null) and char_length(auditor_name) <= 200),
  constraint ck_publications__scheduled check (status <> 'scheduled' or publish_at is not null),
  constraint ck_publications__published check (status <> 'published' or (published_at is not null and decision_record_id is not null))
);
comment on table ledger.publications is 'One public report per quarter (20 §2.2, §3.6). class:mutable (status, revision); artefacts and figures are append-only children; scope:public when published; retention:ledger_permanent';
create trigger publications__set_audit_columns before insert or update on ledger.publications
  for each row execute function platform.set_audit_columns();

create function ledger.publications_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'LEDGER.PUBLICATION_IMMUTABLE: publications are never deleted' using errcode = 'restrict_violation';
  end if;
  if old.status = 'published' and (new.status <> 'published' or new.revision_no < old.revision_no
     or (new.quarter_freeze_id, new.quarter, new.published_at, new.decision_record_id) is distinct from (old.quarter_freeze_id, old.quarter, old.published_at, old.decision_record_id)) then
    raise exception 'LEDGER.PUBLICATION_IMMUTABLE: a published report only gains revisions' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger publications__guard before update or delete on ledger.publications
  for each row execute function ledger.publications_guard();

alter table ledger.restatements
  add constraint fk_restatements__publication_id foreign key (publication_id) references ledger.publications (id);
alter table ledger.restatements
  add constraint fk_restatements__recomputation_id foreign key (recomputation_id) references ledger.metric_computations (id);

create table ledger.publication_artifacts (
  id uuid not null default app.uuid_v7(),
  publication_id uuid not null,
  revision_no int not null,
  kind text not null,
  signing_key_ref text,
  file_id uuid not null,
  sha256 char(64) not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_publication_artifacts primary key (id),
  constraint fk_publication_artifacts__publication_id foreign key (publication_id) references ledger.publications (id),
  constraint fk_publication_artifacts__signing_key_ref foreign key (signing_key_ref) references platform.signing_keys (key_ref),
  constraint fk_publication_artifacts__file_id foreign key (file_id) references platform.files (id),
  constraint ck_publication_artifacts__revision_no check (revision_no >= 1),
  constraint ck_publication_artifacts__kind check (kind in ('csv','method_pdf','snapshot_json','signature')),
  constraint ck_publication_artifacts__signature check ((kind = 'signature') = (signing_key_ref is not null)),
  constraint ck_publication_artifacts__sha256 check (sha256 ~ '^[0-9a-f]{64}$')
);
-- One artefact per kind and revision; re-signing after a key compromise (integration round 2) appends a signature row
-- under the new key beside the old one.
create unique index uq_publication_artifacts__publication_id__revision_no__kind on ledger.publication_artifacts
  (publication_id, revision_no, kind, coalesce(signing_key_ref, ''));
comment on table ledger.publication_artifacts is 'Files rendered for a publication revision (20 §2.2). class:append_only; scope:public for published publications; retention:ledger_permanent';
create trigger publication_artifacts__append_only before update or delete on ledger.publication_artifacts
  for each row execute function platform.forbid_mutation();
create trigger publication_artifacts__no_truncate before truncate on ledger.publication_artifacts
  for each statement execute function platform.forbid_mutation();

create table ledger.published_figures (
  id uuid not null default app.uuid_v7(),
  publication_id uuid not null,
  revision_no int not null,
  metric_definition_id uuid not null,
  definition_version_id uuid not null,
  metric_value_id uuid not null,
  scope_type text not null,
  scope_key text not null,
  period_type text not null,
  period_start date not null,
  period_end date not null,
  as_of timestamptz not null,
  component text not null,
  state text not null,
  suppression_reason text,
  value_int bigint,
  value_dec numeric(18,6),
  currency char(3),
  ci_low_dec numeric(18,6),
  ci_high_dec numeric(18,6),
  n int,
  supersedes_id uuid,
  restatement_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_published_figures primary key (id),
  constraint fk_published_figures__publication_id foreign key (publication_id) references ledger.publications (id),
  constraint fk_published_figures__metric_definition_id foreign key (metric_definition_id) references ledger.metric_definitions (id),
  constraint fk_published_figures__definition_version_id foreign key (definition_version_id) references ledger.metric_definition_versions (id),
  constraint fk_published_figures__metric_value_id foreign key (metric_value_id) references ledger.metric_values (id),
  constraint fk_published_figures__supersedes_id foreign key (supersedes_id) references ledger.published_figures (id),
  constraint fk_published_figures__restatement_id foreign key (restatement_id) references ledger.restatements (id),
  constraint uq_published_figures__cell_rev unique (publication_id, metric_definition_id, scope_type, scope_key, component, revision_no),
  constraint ck_published_figures__revision_no check (revision_no >= 1),
  constraint ck_published_figures__state check (state in ('published','suppressed','not_applicable','restated')),
  constraint ck_published_figures__suppression_reason check (
    (state = 'suppressed') = (suppression_reason is not null) and (suppression_reason is null or suppression_reason in ('below_min_n','complementary','dominance','not_applicable'))),
  constraint ck_published_figures__suppressed_has_no_value check (
    state <> 'suppressed' or (value_int is null and value_dec is null and n is null and ci_low_dec is null and ci_high_dec is null)),
  constraint ck_published_figures__restated check ((state = 'restated') = (restatement_id is not null) and (state <> 'restated' or supersedes_id is not null)),
  constraint ck_published_figures__currency check (currency is null or currency ~ '^[A-Z]{3}$')
);
create index ix_published_figures__metric__scope on ledger.published_figures (metric_definition_id, scope_type, scope_key, period_end desc);
comment on table ledger.published_figures is 'Public post-suppression figures of a publication revision (20 §2.2). class:append_only; scope:public for published publications; retention:ledger_permanent. The current figure of a cell is its highest revision_no';
create trigger published_figures__append_only before update or delete on ledger.published_figures
  for each row execute function platform.forbid_mutation();
create trigger published_figures__no_truncate before truncate on ledger.published_figures
  for each statement execute function platform.forbid_mutation();

-- C15 (ledger.public_figures_never_below_min_n): a public figure carries a value only when its source cell's public
-- verdict is ok and it comes from a freeze or restatement computation.
create function ledger.published_figures_disclosure_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v ledger.metric_values;
  v_kind text;
begin
  select * into v from ledger.metric_values m where m.id = new.metric_value_id;
  select c.kind into v_kind from ledger.metric_computations c where c.id = v.computation_id;
  if v_kind not in ('freeze','restatement') then
    raise exception 'LEDGER.NOT_PUBLISHABLE: published figures come from freeze or restatement computations' using errcode = 'P0001';
  end if;
  if (new.metric_definition_id, new.scope_type, new.scope_key, new.component) is distinct from (v.metric_definition_id, v.scope_type, v.scope_key, v.component) then
    raise exception 'LEDGER.VALUE_MISMATCH: published figure does not match its source cell' using errcode = 'P0001';
  end if;
  if (new.value_int is not null or new.value_dec is not null or new.n is not null) and v.public_disclosure <> 'ok' then
    raise exception 'LEDGER.DISCLOSURE_VIOLATION: the source cell is suppressed for the public audience' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger published_figures__disclosure_check before insert on ledger.published_figures
  for each row execute function ledger.published_figures_disclosure_check();

create table ledger.metric_consumers (
  id uuid not null default app.uuid_v7(),
  metric_definition_id uuid not null,
  page_id text not null,
  component text not null,
  surface text not null,
  source text not null,
  release text not null,
  is_active boolean not null default true,
  constraint pk_metric_consumers primary key (id),
  constraint fk_metric_consumers__metric_definition_id foreign key (metric_definition_id) references ledger.metric_definitions (id),
  constraint uq_metric_consumers__metric_page_component_source unique (metric_definition_id, page_id, component, source),
  constraint ck_metric_consumers__page_id check (page_id ~ '^(M|E|W|L|A|S)-[0-9]{2}$' or page_id ~ '^email:[a-z0-9_.]+$'),
  constraint ck_metric_consumers__component check (char_length(component) between 1 and 80),
  constraint ck_metric_consumers__surface check (surface in ('marketing','app','workspace','labs','ops','email','content')),
  constraint ck_metric_consumers__source check (source in ('code','mdx','template')),
  constraint ck_metric_consumers__release check (char_length(release) between 1 and 64)
);
comment on table ledger.metric_consumers is 'Where each metric renders (20 §2.2). class:projection (rebuilt on every deploy); scope:public for published metrics, staff otherwise; retention:projection';

create table ledger.project_ledger_exports (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  period_type text not null,
  period_start date not null,
  period_end date not null,
  format text not null,
  file_id uuid not null,
  sha256 char(64) not null,
  signature text not null,
  signing_key_ref text not null,
  requested_by uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_project_ledger_exports primary key (id),
  constraint uq_project_ledger_exports__lab_org_id__id unique (lab_org_id, id),
  constraint fk_project_ledger_exports__file_id foreign key (file_id) references platform.files (id),
  constraint fk_project_ledger_exports__signing_key_ref foreign key (signing_key_ref) references platform.signing_keys (key_ref),
  constraint ck_project_ledger_exports__period_type check (period_type in ('rolling_30d','week','month','quarter','project_to_date')),
  constraint ck_project_ledger_exports__period check (period_end >= period_start),
  constraint ck_project_ledger_exports__format check (format in ('csv','pdf')),
  constraint ck_project_ledger_exports__sha256 check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_project_ledger_exports__signature check (signature ~ '^[A-Za-z0-9+/=_-]{40,200}$')
);
create index ix_project_ledger_exports__lab_org_id__project_id on ledger.project_ledger_exports (lab_org_id, project_id);
comment on table ledger.project_ledger_exports is 'Signed project Ledger exports (20 §2.2, L-18). class:append_only (retention-deletable at the project SOW retention date); scope:tenant; retention:tenant_content. project_id is labs.projects.id; requested_by is iam.users.id';
create trigger project_ledger_exports__append_only before update or delete on ledger.project_ledger_exports
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger project_ledger_exports__no_truncate before truncate on ledger.project_ledger_exports
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- RLS (20 §6.2)
-- ---------------------------------------------------------------------------------------------------------
do $rls$
declare
  v_table text;
begin
  foreach v_table in array array['method_versions','metric_definitions','metric_definition_versions','quarter_freezes','freeze_signoffs',
    'shortfall_notes','restatements','metric_computations','data_quality_results','metric_values','audience_figures','publications',
    'publication_artifacts','published_figures','metric_consumers','project_ledger_exports'] loop
    execute format('alter table ledger.%I enable row level security', v_table);
    execute format('alter table ledger.%I force row level security', v_table);
    execute format('revoke all on ledger.%I from public, anon, authenticated, app_system, app_retention', v_table);
    execute format('create policy %I on ledger.%I for select to app_system using (true)', v_table || '__select__system', v_table);
    execute format('create policy %I on ledger.%I for select to writer_ledger using (true)', v_table || '__select__writer', v_table);
    execute format('create policy %I on ledger.%I for insert to writer_ledger with check (true)', v_table || '__insert__writer', v_table);
    execute format('grant select on ledger.%I to app_system, writer_ledger', v_table);
    execute format('grant insert on ledger.%I to writer_ledger', v_table);
  end loop;
  foreach v_table in array array['method_versions','metric_definitions','metric_definition_versions','quarter_freezes','shortfall_notes',
    'restatements','publications','audience_figures','metric_consumers'] loop
    execute format('create policy %I on ledger.%I for update to writer_ledger using (true) with check (true)', v_table || '__update__writer', v_table);
    execute format('grant update on ledger.%I to writer_ledger', v_table);
  end loop;
  foreach v_table in array array['audience_figures','metric_consumers'] loop
    execute format('create policy %I on ledger.%I for delete to writer_ledger using (true)', v_table || '__delete__writer', v_table);
    execute format('grant delete on ledger.%I to writer_ledger', v_table);
  end loop;
  foreach v_table in array array['metric_definitions','metric_definition_versions','method_versions','metric_computations',
    'data_quality_results','metric_values','quarter_freezes','freeze_signoffs','shortfall_notes','publications','restatements',
    'metric_consumers','publication_artifacts','published_figures'] loop
    execute format('create policy %I on ledger.%I for select to authenticated using ((select app.staff_can(%L)))',
                   v_table || '__select__staff', v_table, 'ledger_metrics:read');
  end loop;
end
$rls$;

create policy metric_definitions__select__public on ledger.metric_definitions for select to anon, authenticated
  using (status in ('published','retired'));
create policy metric_definition_versions__select__public on ledger.metric_definition_versions for select to anon, authenticated
  using (status in ('active','superseded')
         and exists (select 1 from ledger.metric_definitions d where d.id = metric_definition_id and d.status in ('published','retired')));
create policy method_versions__select__public on ledger.method_versions for select to anon, authenticated
  using (status in ('published','superseded'));
-- metric_values: staff only, tenant rows within the grant's client scope; NO anon or lab policy (C15, LED-5).
drop policy metric_values__select__staff on ledger.metric_values;
create policy metric_values__select__staff on ledger.metric_values for select to authenticated
  using ((select app.staff_can('ledger_metrics:read')) and (lab_org_id is null or (select app.staff_can('ledger_metrics:read', lab_org_id))));
create policy audience_figures__select__public on ledger.audience_figures for select to anon, authenticated
  using (audience = 'public_live');
create policy audience_figures__select__tenant on ledger.audience_figures for select to authenticated
  using (audience = 'lab_project' and (select app.has_lab_permission(lab_org_id, 'project_ledger:read')));
create policy audience_figures__select__staff on ledger.audience_figures for select to authenticated
  using ((select app.staff_can('ledger_metrics:read', lab_org_id))
         or (audience = 'staff' and (select app.actor_kind()) = 'staff' and (select app.aal()) = 'aal2'));
create policy shortfall_notes__select__public on ledger.shortfall_notes for select to anon, authenticated
  using (status = 'approved' and exists (select 1 from ledger.publications p where p.quarter_freeze_id = shortfall_notes.quarter_freeze_id and p.status = 'published'));
create policy publications__select__public on ledger.publications for select to anon, authenticated using (status = 'published');
create policy publication_artifacts__select__public on ledger.publication_artifacts for select to anon, authenticated
  using (exists (select 1 from ledger.publications p where p.id = publication_id and p.status = 'published'));
create policy published_figures__select__public on ledger.published_figures for select to anon, authenticated
  using (exists (select 1 from ledger.publications p where p.id = publication_id and p.status = 'published'));
create policy restatements__select__public on ledger.restatements for select to anon, authenticated using (status = 'published');
create policy metric_consumers__select__public on ledger.metric_consumers for select to anon, authenticated
  using (exists (select 1 from ledger.metric_definitions d where d.id = metric_definition_id and d.status in ('published','retired')));
create policy project_ledger_exports__select__tenant on ledger.project_ledger_exports for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'project_ledger:export')));
create policy project_ledger_exports__select__staff on ledger.project_ledger_exports for select to authenticated
  using ((select app.staff_can('ledger_metrics:read', lab_org_id)));

grant select on ledger.metric_definitions, ledger.metric_definition_versions, ledger.method_versions, ledger.audience_figures,
  ledger.shortfall_notes, ledger.publications, ledger.publication_artifacts, ledger.published_figures, ledger.restatements,
  ledger.metric_consumers to anon, authenticated;
grant select on ledger.metric_computations, ledger.data_quality_results, ledger.metric_values, ledger.quarter_freezes,
  ledger.freeze_signoffs, ledger.project_ledger_exports to authenticated;

-- Retention (20 §6.2): live, project and dry-run computations with their values; project exports at SOW retention.
create policy metric_computations__select__retention on ledger.metric_computations for select to app_retention
  using (kind in ('live','project','dry_run'));
create policy metric_computations__delete__retention on ledger.metric_computations for delete to app_retention
  using (kind in ('live','project','dry_run'));
create policy metric_values__select__retention on ledger.metric_values for select to app_retention
  using (exists (select 1 from ledger.metric_computations c where c.id = computation_id and c.kind in ('live','project','dry_run')));
create policy metric_values__delete__retention on ledger.metric_values for delete to app_retention
  using (exists (select 1 from ledger.metric_computations c where c.id = computation_id and c.kind in ('live','project','dry_run')));
create policy data_quality_results__select__retention on ledger.data_quality_results for select to app_retention
  using (exists (select 1 from ledger.metric_computations c where c.id = computation_id and c.kind in ('live','project','dry_run')));
create policy data_quality_results__delete__retention on ledger.data_quality_results for delete to app_retention
  using (exists (select 1 from ledger.metric_computations c where c.id = computation_id and c.kind in ('live','project','dry_run')));
create policy project_ledger_exports__select__retention on ledger.project_ledger_exports for select to app_retention using (true);
create policy project_ledger_exports__delete__retention on ledger.project_ledger_exports for delete to app_retention using (true);
grant select, delete on ledger.metric_computations, ledger.metric_values, ledger.data_quality_results, ledger.project_ledger_exports to app_retention;

-- ---------------------------------------------------------------------------------------------------------
-- Permissions introduced by 20 (20 §6.1)
-- ---------------------------------------------------------------------------------------------------------
insert into iam.permissions (code, actor_kind, owner_module, description) values
  ('ledger_metrics:read',          'staff',      'ledger', 'Read the metrics console, raw values and freeze panel.'),
  ('ledger_metrics:write',         'staff',      'ledger', 'Define and revise metric definitions.'),
  ('ledger_metrics:approve',       'staff',      'ledger', 'Approve definition versions, publish or retire metrics (two-person).'),
  ('ledger_freezes:approve',       'staff',      'ledger', 'Sign off a quarter freeze (data, legal or finance).'),
  ('ledger_publications:approve',  'staff',      'ledger', 'Schedule and publish the quarterly Ledger (two-person).'),
  ('ledger_restatements:approve',  'staff',      'ledger', 'Approve or reject a restatement.'),
  ('project_ledger:read',          'lab_member', 'ledger', 'Read the project Ledger (L-18).'),
  ('project_ledger:export',        'lab_member', 'ledger', 'Export a signed project Ledger (L-18).')
on conflict (code) do update
  set actor_kind = excluded.actor_kind, owner_module = excluded.owner_module, description = excluded.description;

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from (values
    ('data_owner',          array['ledger_metrics:read','ledger_metrics:write','ledger_metrics:approve','ledger_freezes:approve','ledger_publications:approve']),
    ('legal_approver',      array['ledger_metrics:read','ledger_metrics:approve','ledger_freezes:approve','ledger_restatements:approve']),
    ('finance_approver',    array['ledger_metrics:read','ledger_metrics:approve','ledger_freezes:approve']),
    ('comms_editor',        array['ledger_metrics:read','ledger_publications:approve']),
    ('external_auditor',    array['ledger_metrics:read']),
    ('lab_admin',           array['project_ledger:read','project_ledger:export']),
    ('lab_project_manager', array['project_ledger:read','project_ledger:export']),
    ('lab_researcher',      array['project_ledger:read','project_ledger:export']),
    ('lab_auditor',         array['project_ledger:read','project_ledger:export']),
    ('lab_finance',         array['project_ledger:read'])
  ) as m(role_code, permission_codes)
  join iam.roles r on r.code = m.role_code
  join iam.permissions p on p.code = any (m.permission_codes)
on conflict (role_id, permission_id) do nothing;

-- ---------------------------------------------------------------------------------------------------------
-- Classification (00 §14): no personal data; tenant columns tenant:confidential
-- ---------------------------------------------------------------------------------------------------------
select platform.tag_columns('ledger.metric_values', 'internal', '{"lab_org_id":"tenant:confidential","project_id":"tenant:confidential"}');
select platform.tag_columns('ledger.audience_figures', 'internal', '{"lab_org_id":"tenant:confidential","project_id":"tenant:confidential"}');
select platform.tag_columns('ledger.project_ledger_exports', 'tenant:confidential', '{"id":"internal","recorded_at":"internal","recorded_by":"internal","requested_by":"internal"}');

select platform.apply_schema_ownership('ledger');

revoke all on function ledger.set_document_audit_columns(), ledger.metric_definitions_transitions(),
  ledger.metric_definition_versions_freeze(), ledger.method_versions_freeze(), ledger.quarter_freezes_immutable_when_frozen(),
  ledger.shortfall_notes_guard(), ledger.metric_computations_hash_check(), ledger.metric_values_computation_check(),
  ledger.audience_figures_disclosure_check(), ledger.publications_guard(), ledger.published_figures_disclosure_check() from public;
