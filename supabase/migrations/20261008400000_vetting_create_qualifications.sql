-- module: vetting
-- class: expand
-- forward-fix: versioned and append-only rows are never edited by a migration; a faulty rule is replaced by a later expand migration (create or replace of the guard function, new constraint added not valid then validated).
--
-- 12 Vetting & Qualification, part 1 of 3: shared trigger functions, the erasable text companion
-- (`vetting.vetting_texts`, 00 §8.4, 31 §8.2 M8), score-band schemes (D-61), qualifications and their versioned
-- definitions (Rule Lock for qualifications, VET-5), and the engagement links (E-11 "used by N engagements").
-- Sources: 12 §2.2, §3.5, §6.2; 00 §6–§8; 35 R-007, R-086, R-100, R-112, R-166.
--
-- References to other modules are plain uuid columns validated by the owner's query at command time
-- (00 §4, 35 R-021): field_id (11), standard_version_id (13), rate_card_id (17), lab_org_id / engagement_id (13),
-- brief_type_ids and item_set_ref (15), decision_record_id (18).

-- ---------------------------------------------------------------------------------------------------------
-- Shared trigger functions
-- ---------------------------------------------------------------------------------------------------------

-- Audit columns of versioned documents (00 §6: version_no + status, never lock_version).
create function vetting.set_document_audit_columns()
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

-- Column freeze: raises tg_argv[0] (an error code) when any column other than tg_argv[1..] and the audit
-- columns changes. Used by the status-only and resolution-only guards below.
create function vetting.forbid_column_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_allowed text[] := array['created_at','created_by','updated_at','updated_by','lock_version'];
  i int;
begin
  for i in 1 .. tg_nargs - 1 loop
    v_allowed := v_allowed || tg_argv[i];
  end loop;
  if (pg_catalog.to_jsonb(new) - v_allowed) is distinct from (pg_catalog.to_jsonb(old) - v_allowed) then
    raise exception '%: only % may change on %.%', tg_argv[0], pg_catalog.array_to_string(v_allowed[6:], ', '),
      tg_table_schema, tg_table_name using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- vetting.vetting_texts: erasable companion (00 §8.4). Append-only; whole-row delete by app_retention only.
-- [decided in build] `id` is the primary key (MIG-PK) and `sha256` is unique; `salt`, `kind` and
-- `practitioner_id` are added so the hash is verifiable (31 §8.2 M8 "salted hash") and EraseApplicantTexts can
-- find a practitioner's texts; `recorded_at/recorded_by` replace `created_at` and `erased_at` (an erased text is a
-- deleted row with a deletion receipt, never an edited one, 00 §8.2).
-- ---------------------------------------------------------------------------------------------------------
create table vetting.vetting_texts (
  id uuid not null default app.uuid_v7(),
  sha256 char(64) not null,
  salt bytea not null,
  kind text not null,
  body text not null,
  practitioner_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_vetting_texts primary key (id),
  constraint uq_vetting_texts__sha256 unique (sha256),
  constraint ck_vetting_texts__sha256 check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_vetting_texts__salt check (octet_length(salt) = 16),
  constraint ck_vetting_texts__hash check (sha256 = encode(sha256(salt || convert_to(body, 'UTF8')), 'hex')),
  constraint ck_vetting_texts__kind check (kind in ('decision_reasoning','what_would_change','criterion_reason',
    'result_summary','band_override_reason','requested_item','case_note_export')),
  constraint ck_vetting_texts__body check (char_length(body) between 1 and 5000)
);
create index ix_vetting_texts__practitioner_id on vetting.vetting_texts (practitioner_id);
comment on table vetting.vetting_texts is 'Erasable companion for free text referenced by hash from append-only rows (12 §2.2, 00 §8.4). class:append_only_erasable (update forbidden; delete by app_retention only, with a deletion receipt); retention:applicant_evidence';
create trigger vetting_texts__append_only before update or delete on vetting.vetting_texts
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger vetting_texts__no_truncate before truncate on vetting.vetting_texts
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.score_band_schemes (D-61): versioned document, public once published.
-- [decided in build] `bands_schema_version` (00 §7.3), `approved_by` (12 §5.1 PublishScoreBandScheme: approver ≠
-- publisher) and `decision_record_id` (DR QUAL-DEF/band_scheme) are added to the documented columns.
-- ---------------------------------------------------------------------------------------------------------
create table vetting.score_band_schemes (
  id uuid not null default app.uuid_v7(),
  code text not null,
  version_no int not null,
  status text not null default 'draft',
  bands jsonb not null,
  bands_schema_version int not null default 1,
  min_n_to_show int not null default 1,
  published_at timestamptz,
  published_by uuid,
  approved_by uuid,
  decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_score_band_schemes primary key (id),
  constraint uq_score_band_schemes__code_version_no unique (code, version_no),
  constraint ck_score_band_schemes__code check (code ~ '^[a-z][a-z0-9_]{2,60}$'),
  constraint ck_score_band_schemes__version_no check (version_no > 0),
  constraint ck_score_band_schemes__status check (status in ('draft','published','superseded')),
  constraint ck_score_band_schemes__bands check (jsonb_typeof(bands) = 'array' and jsonb_array_length(bands) >= 2),
  constraint ck_score_band_schemes__min_n_to_show check (min_n_to_show >= 1),
  constraint ck_score_band_schemes__published check (status = 'draft'
    or (published_at is not null and published_by is not null and approved_by is not null and decision_record_id is not null)),
  constraint ck_score_band_schemes__two_person check (approved_by is null or approved_by <> published_by)
);
create unique index uq_score_band_schemes__one_published on vetting.score_band_schemes (code) where status = 'published';
comment on table vetting.score_band_schemes is 'Versioned score-band scheme (12 §2.2, D-61). class:versioned_document (immutable from published, trigger score_band_schemes__immutable_after_publish); scope:public once published; retention:permanent';

-- Bands are ordered [{code, label, rank, practitioner_label}] with unique codes and ranks (VETTING.BAND_SCHEME_INVALID).
create function vetting.score_band_schemes_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'VETTING.BAND_SCHEME_IMMUTABLE: band schemes are never deleted' using errcode = 'restrict_violation';
  end if;
  if (select count(distinct b ->> 'code') from pg_catalog.jsonb_array_elements(new.bands) b) <> pg_catalog.jsonb_array_length(new.bands)
     or (select count(distinct b ->> 'rank') from pg_catalog.jsonb_array_elements(new.bands) b) <> pg_catalog.jsonb_array_length(new.bands)
     or exists (select 1 from pg_catalog.jsonb_array_elements(new.bands) b
                 where coalesce(b ->> 'code', '') = '' or coalesce(b ->> 'label', '') = '' or (b ->> 'rank') is null) then
    raise exception 'VETTING.BAND_SCHEME_INVALID: band codes and ranks must be present and unique' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'VETTING.BAND_SCHEME_TRANSITION_INVALID: a scheme starts as a draft' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if old.status = 'draft' then
    if new.status not in ('draft','published') then
      raise exception 'VETTING.BAND_SCHEME_TRANSITION_INVALID: draft -> %', new.status using errcode = 'P0001';
    end if;
    return new;
  end if;
  if old.status = 'published' and new.status in ('published','superseded') then
    perform 1;
  else
    raise exception 'VETTING.BAND_SCHEME_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if (pg_catalog.to_jsonb(new) - array['status','updated_at','updated_by'])
     is distinct from (pg_catalog.to_jsonb(old) - array['status','updated_at','updated_by']) then
    raise exception 'VETTING.BAND_SCHEME_IMMUTABLE: scheme % v% is %', old.code, old.version_no, old.status
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger score_band_schemes__immutable_after_publish before insert or update or delete on vetting.score_band_schemes
  for each row execute function vetting.score_band_schemes_guard();
create trigger score_band_schemes__set_audit_columns before insert or update on vetting.score_band_schemes
  for each row execute function vetting.set_document_audit_columns();
create trigger score_band_schemes__no_truncate before truncate on vetting.score_band_schemes
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.qualifications: stable identity.
-- ---------------------------------------------------------------------------------------------------------
create table vetting.qualifications (
  id uuid not null default app.uuid_v7(),
  slug text not null,
  name text not null,
  field_id uuid not null,
  status text not null default 'active',
  retired_at timestamptz,
  current_version_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_qualifications primary key (id),
  constraint uq_qualifications__slug unique (slug),
  constraint ck_qualifications__slug check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 120),
  constraint ck_qualifications__name check (char_length(name) between 1 and 120),
  constraint ck_qualifications__status check (status in ('active','retired')),
  constraint ck_qualifications__retired check ((status = 'retired') = (retired_at is not null))
);
create index ix_qualifications__field_id on vetting.qualifications (field_id);
comment on table vetting.qualifications is 'Qualification identity (12 §2.2). class:mutable; scope:public (active and retired); retention:permanent';
create trigger qualifications__set_audit_columns before insert or update on vetting.qualifications
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.qualification_versions: versioned document (VET-5).
-- [decided in build] `decision_record_id` (DR QUAL-DEF/publish) added; `unique (lab_org_id, id)` added for
-- MIG-TENANT; criteria count (2–6) and the Standard version for `written` are enforced from publication on.
-- ---------------------------------------------------------------------------------------------------------
create table vetting.qualification_versions (
  id uuid not null default app.uuid_v7(),
  qualification_id uuid not null,
  version_no int not null,
  status text not null default 'draft',
  format text not null,
  description text not null,
  standard_version_id uuid,
  item_set_ref uuid,
  lab_org_id uuid,
  brief_count int not null,
  brief_type_ids uuid[] not null default '{}',
  rate_card_id uuid not null,
  estimate_min_seconds int not null,
  estimate_max_seconds int not null,
  band_scheme_id uuid not null,
  threshold_band_code text not null,
  criteria jsonb not null,
  criteria_schema_version int not null default 1,
  aggregation_method text not null,
  max_attempts int not null,
  cooloff_days int not null,
  valid_for_days int,
  resume_window_days int not null,
  ai_tools_policy text not null,
  proctoring text not null default 'none',
  published_at timestamptz,
  published_by uuid,
  approved_by uuid,
  decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_qualification_versions primary key (id),
  constraint fk_qualification_versions__qualification_id foreign key (qualification_id) references vetting.qualifications (id),
  constraint fk_qualification_versions__band_scheme_id foreign key (band_scheme_id) references vetting.score_band_schemes (id),
  constraint uq_qualification_versions__qualification_id_version_no unique (qualification_id, version_no),
  constraint uq_qualification_versions__lab_org_id_id unique (lab_org_id, id),
  constraint ck_qualification_versions__version_no check (version_no > 0),
  constraint ck_qualification_versions__status check (status in ('draft','published','superseded')),
  constraint ck_qualification_versions__format check (format in ('written','conversation')),
  constraint ck_qualification_versions__description check (char_length(description) between 1 and 300),
  constraint ck_qualification_versions__standard_version check (status = 'draft' or format <> 'written' or standard_version_id is not null),
  constraint ck_qualification_versions__brief_count check (brief_count > 0),
  constraint ck_qualification_versions__estimate check (estimate_min_seconds > 0 and estimate_max_seconds >= estimate_min_seconds),
  constraint ck_qualification_versions__criteria check (jsonb_typeof(criteria) = 'array'
    and (status = 'draft' or jsonb_array_length(criteria) between 2 and 6)),
  constraint ck_qualification_versions__aggregation_method check (aggregation_method in ('median_per_criterion_min_overall','weighted_mean_band')),
  constraint ck_qualification_versions__max_attempts check (max_attempts between 1 and 5),
  constraint ck_qualification_versions__cooloff_days check (cooloff_days >= 0),
  constraint ck_qualification_versions__valid_for_days check (valid_for_days is null or valid_for_days > 0),
  constraint ck_qualification_versions__resume_window_days check (resume_window_days > 0),
  constraint ck_qualification_versions__ai_tools_policy check (ai_tools_policy in ('not_allowed','allowed_disclosed')),
  constraint ck_qualification_versions__proctoring check (proctoring in ('none','client_required_disclosed')),
  constraint ck_qualification_versions__published check (status = 'draft'
    or (published_at is not null and published_by is not null and approved_by is not null and decision_record_id is not null)),
  constraint ck_qualification_versions__two_person check (approved_by is null or approved_by <> published_by)
);
create unique index uq_qualification_versions__one_draft on vetting.qualification_versions (qualification_id) where status = 'draft';
create unique index uq_qualification_versions__one_published on vetting.qualification_versions (qualification_id) where status = 'published';
create index ix_qualification_versions__band_scheme_id on vetting.qualification_versions (band_scheme_id);
comment on table vetting.qualification_versions is 'Qualification definition (12 §2.2). class:versioned_document (mutable while draft, immutable from published, trigger qualification_versions__immutable_after_publish); scope:public once published; retention:permanent';

alter table vetting.qualifications
  add constraint fk_qualifications__current_version_id foreign key (current_version_id)
  references vetting.qualification_versions (id) deferrable initially deferred;

-- VET-5: editable only as a draft; publishing needs a published band scheme that contains the threshold band;
-- from published only `status` moves (published -> superseded). Versions are never deleted.
create function vetting.qualification_versions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_scheme vetting.score_band_schemes;
begin
  if tg_op = 'DELETE' then
    raise exception 'VETTING.QUALIFICATION_VERSION_IMMUTABLE: qualification versions are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' and new.status <> 'draft' then
    raise exception 'VETTING.QUALIFICATION_VERSION_TRANSITION_INVALID: a version starts as a draft' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and old.status <> 'draft' then
    if not (old.status = new.status or (old.status = 'published' and new.status = 'superseded')) then
      raise exception 'VETTING.QUALIFICATION_VERSION_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
    end if;
    if (pg_catalog.to_jsonb(new) - array['status','updated_at','updated_by'])
       is distinct from (pg_catalog.to_jsonb(old) - array['status','updated_at','updated_by']) then
      raise exception 'VETTING.QUALIFICATION_VERSION_IMMUTABLE: version % is %', old.version_no, old.status
        using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and new.status not in ('draft','published') then
    raise exception 'VETTING.QUALIFICATION_VERSION_TRANSITION_INVALID: draft -> %', new.status using errcode = 'P0001';
  end if;
  select * into v_scheme from vetting.score_band_schemes s where s.id = new.band_scheme_id;
  if not exists (select 1 from pg_catalog.jsonb_array_elements(v_scheme.bands) b where b ->> 'code' = new.threshold_band_code) then
    raise exception 'VETTING.CRITERIA_INVALID: threshold band % is not in scheme %', new.threshold_band_code, v_scheme.code
      using errcode = 'check_violation';
  end if;
  if new.status = 'published' and v_scheme.status <> 'published' then
    raise exception 'VETTING.BAND_SCHEME_NOT_PUBLISHED: scheme % v% is %', v_scheme.code, v_scheme.version_no, v_scheme.status
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger qualification_versions__immutable_after_publish
  before insert or update or delete on vetting.qualification_versions
  for each row execute function vetting.qualification_versions_guard();
create trigger qualification_versions__set_audit_columns before insert or update on vetting.qualification_versions
  for each row execute function vetting.set_document_audit_columns();
create trigger qualification_versions__no_truncate before truncate on vetting.qualification_versions
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.qualification_engagements: which engagements accept which qualification (tenant-linked).
-- ---------------------------------------------------------------------------------------------------------
create table vetting.qualification_engagements (
  id uuid not null default app.uuid_v7(),
  qualification_id uuid not null,
  lab_org_id uuid not null,
  engagement_id uuid not null,
  accepted_band_code text not null,
  linked_at timestamptz not null default now(),
  unlinked_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_qualification_engagements primary key (id),
  constraint fk_qualification_engagements__qualification_id foreign key (qualification_id) references vetting.qualifications (id),
  constraint uq_qualification_engagements__lab_org_id_id unique (lab_org_id, id),
  constraint ck_qualification_engagements__accepted_band_code check (char_length(accepted_band_code) between 1 and 40),
  constraint ck_qualification_engagements__unlinked check (unlinked_at is null or unlinked_at >= linked_at)
);
create unique index uq_qualification_engagements__linked on vetting.qualification_engagements (qualification_id, engagement_id)
  where unlinked_at is null;
create index ix_qualification_engagements__lab_org_id__engagement_id on vetting.qualification_engagements (lab_org_id, engagement_id);
comment on table vetting.qualification_engagements is 'Qualification x engagement link (12 §2.2). class:mutable; scope:tenant-linked (staff only; public counts through vetting.qualification_usage_counts); retention:operational';
create trigger qualification_engagements__set_audit_columns before insert or update on vetting.qualification_engagements
  for each row execute function platform.set_audit_columns();

-- Public "used by N engagements" (12 §6.2): counts only, never tenant ids.
create function vetting.qualification_usage_counts(p_qualification_id uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from vetting.qualification_engagements qe
   where qe.qualification_id = p_qualification_id and qe.unlinked_at is null;
$$;
comment on function vetting.qualification_usage_counts(uuid) is 'Public count of engagements linked to a qualification (12 §6.2, E-11); no tenant data.';

-- ---------------------------------------------------------------------------------------------------------
-- RLS (12 §6.2)
-- ---------------------------------------------------------------------------------------------------------
alter table vetting.vetting_texts enable row level security;
alter table vetting.vetting_texts force row level security;
alter table vetting.score_band_schemes enable row level security;
alter table vetting.score_band_schemes force row level security;
alter table vetting.qualifications enable row level security;
alter table vetting.qualifications force row level security;
alter table vetting.qualification_versions enable row level security;
alter table vetting.qualification_versions force row level security;
alter table vetting.qualification_engagements enable row level security;
alter table vetting.qualification_engagements force row level security;

revoke all on vetting.vetting_texts, vetting.score_band_schemes, vetting.qualifications, vetting.qualification_versions,
  vetting.qualification_engagements from public, anon, authenticated, app_system, app_retention;

-- vetting_texts: read through vetting.texts_owner_v / texts_staff_v (security invoker views, so the base table
-- carries the owner and staff predicates); insert by the writer; whole-row delete by app_retention.
grant select on vetting.vetting_texts to authenticated, app_system, writer_vetting;
grant insert on vetting.vetting_texts to writer_vetting;
grant select, delete on vetting.vetting_texts to app_retention;
create policy vetting_texts__select__owner on vetting.vetting_texts for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy vetting_texts__select__staff on vetting.vetting_texts for select to authenticated
  using ((select app.staff_can('applications:read')));
create policy vetting_texts__select__writer on vetting.vetting_texts for select to writer_vetting using (true);
create policy vetting_texts__insert__writer on vetting.vetting_texts for insert to writer_vetting with check (true);
create policy vetting_texts__select__system on vetting.vetting_texts for select to app_system using (true);
create policy vetting_texts__select__retention on vetting.vetting_texts for select to app_retention using (true);
create policy vetting_texts__delete__retention on vetting.vetting_texts for delete to app_retention using (true);

grant select on vetting.score_band_schemes, vetting.qualifications, vetting.qualification_versions
  to anon, authenticated, app_system, writer_vetting;
grant insert, update on vetting.score_band_schemes, vetting.qualifications, vetting.qualification_versions to writer_vetting;

create policy score_band_schemes__select__public on vetting.score_band_schemes for select to anon, authenticated
  using (status in ('published','superseded'));
create policy score_band_schemes__select__staff on vetting.score_band_schemes for select to authenticated
  using ((select app.staff_can('qualifications:configure')) or (select app.staff_can('score_bands:configure')));
create policy score_band_schemes__select__writer on vetting.score_band_schemes for select to writer_vetting using (true);
create policy score_band_schemes__insert__writer on vetting.score_band_schemes for insert to writer_vetting with check (true);
create policy score_band_schemes__update__writer on vetting.score_band_schemes for update to writer_vetting using (true) with check (true);
create policy score_band_schemes__select__system on vetting.score_band_schemes for select to app_system using (true);

create policy qualifications__select__public on vetting.qualifications for select to anon, authenticated
  using (status in ('active','retired'));
create policy qualifications__select__writer on vetting.qualifications for select to writer_vetting using (true);
create policy qualifications__insert__writer on vetting.qualifications for insert to writer_vetting with check (true);
create policy qualifications__update__writer on vetting.qualifications for update to writer_vetting using (true) with check (true);
create policy qualifications__select__system on vetting.qualifications for select to app_system using (true);

create policy qualification_versions__select__public on vetting.qualification_versions for select to anon, authenticated
  using (status in ('published','superseded'));
create policy qualification_versions__select__staff on vetting.qualification_versions for select to authenticated
  using ((select app.staff_can('qualifications:configure')));
create policy qualification_versions__select__writer on vetting.qualification_versions for select to writer_vetting using (true);
create policy qualification_versions__insert__writer on vetting.qualification_versions for insert to writer_vetting with check (true);
create policy qualification_versions__update__writer on vetting.qualification_versions for update to writer_vetting using (true) with check (true);
create policy qualification_versions__select__system on vetting.qualification_versions for select to app_system using (true);

grant select on vetting.qualification_engagements to authenticated, app_system, writer_vetting, vetting_owner;
grant insert, update on vetting.qualification_engagements to writer_vetting;
create policy qualification_engagements__select__staff on vetting.qualification_engagements for select to authenticated
  using ((select app.staff_can('qualifications:configure', lab_org_id)));
create policy qualification_engagements__select__writer on vetting.qualification_engagements for select to writer_vetting using (true);
create policy qualification_engagements__insert__writer on vetting.qualification_engagements for insert to writer_vetting with check (true);
create policy qualification_engagements__update__writer on vetting.qualification_engagements for update to writer_vetting using (true) with check (true);
create policy qualification_engagements__select__system on vetting.qualification_engagements for select to app_system using (true);
-- vetting.qualification_usage_counts runs as vetting_owner, which has no RLS bypass (30 §4.4).
create policy qualification_engagements__select__kernel on vetting.qualification_engagements for select to vetting_owner using (true);

-- ---------------------------------------------------------------------------------------------------------
-- PII classification (00 §14) and ownership
-- ---------------------------------------------------------------------------------------------------------
select platform.tag_columns('vetting.vetting_texts', 'internal', '{"body":"pii:indirect","practitioner_id":"pii:indirect"}');
select platform.tag_columns('vetting.score_band_schemes', 'public', '{"published_by":"internal","approved_by":"internal","decision_record_id":"internal","created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('vetting.qualifications', 'public', '{"created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('vetting.qualification_versions', 'public', '{"lab_org_id":"tenant:confidential","item_set_ref":"internal","published_by":"internal","approved_by":"internal","decision_record_id":"internal","created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('vetting.qualification_engagements', 'tenant:confidential', '{"created_by":"internal","updated_by":"internal"}');

select platform.apply_schema_ownership('vetting');

revoke all on function vetting.set_document_audit_columns(), vetting.forbid_column_changes(), vetting.score_band_schemes_guard(),
  vetting.qualification_versions_guard() from public;
revoke all on function vetting.qualification_usage_counts(uuid) from public;
grant execute on function vetting.qualification_usage_counts(uuid) to anon, authenticated, app_system, writer_vetting;
