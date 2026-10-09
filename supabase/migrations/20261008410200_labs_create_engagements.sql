-- module: labs
-- class: expand
-- forward-fix: engagement terms and notices are never edited by a migration (the terms lock fires for every role); a faulty guard is replaced with `create or replace` in a later expand migration.
--
-- 13 Lab Accounts & Engagements, part 3 of 4: engagements with the Rate Lock and terms lock (C3, C2, C9, C13,
-- C14, D-33 wind-down billing), public listings (M-04, M-05), the E-25 notice changelog and practitioners'
-- acknowledgements (never lab-visible, C20). Sources: 13 §2.2, §3.13–§3.15, §4.8–§4.10, §6.2 (SQL sketch of
-- engagements__terms_locked), §10.1 (L7–L10, L16); 35 R-104.

-- ---------------------------------------------------------------------------------------------------------
-- labs.engagements
-- ---------------------------------------------------------------------------------------------------------
create table labs.engagements (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  title text not null,
  summary text not null,
  status text not null default 'draft',
  brief_type_codes text[] not null,
  requirements jsonb not null,
  requirements_schema_version int not null default 1,
  standard_id uuid not null,
  workflow_id uuid,
  rate_card_id uuid not null,
  rate_method_version_id uuid not null,
  rate_minor bigint not null,
  rate_unit text not null,
  currency char(3) not null,
  hours_per_week_min int not null,
  hours_per_week_max int not null,
  expected_length_days int not null,
  expected_start_on date not null,
  expected_end_on date not null,
  time_zone text not null,
  notice_days int not null,
  monitoring_policy text not null,
  proctoring_scope text,
  sector_label text not null,
  client_name_shown boolean not null default false,
  eligible_country_codes char(2)[] not null,
  work_authorisation_required boolean not null default true,
  visa_sponsorship_offered boolean not null default false,
  places_count int,
  closes_on date,
  is_protected boolean not null default false,
  protected_categories text[] not null default '{}',
  protected_premium_bps int,
  predecessor_engagement_id uuid,
  pays_less_than_predecessor boolean not null default false,
  wind_down_billing text not null default 'absorbed',
  opened_at timestamptz,
  closed_at timestamptz,
  ended_at timestamptz,
  close_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_engagements primary key (id),
  constraint uq_engagements__lab_org_id_id unique (lab_org_id, id),
  constraint fk_engagements__project foreign key (lab_org_id, project_id) references labs.projects (lab_org_id, id),
  constraint fk_engagements__standard foreign key (lab_org_id, standard_id) references labs.standards (lab_org_id, id),
  constraint fk_engagements__workflow foreign key (lab_org_id, workflow_id) references labs.workflows (lab_org_id, id),
  constraint fk_engagements__predecessor foreign key (lab_org_id, predecessor_engagement_id) references labs.engagements (lab_org_id, id),
  constraint ck_engagements__title check (char_length(title) between 1 and 160),
  constraint ck_engagements__summary check (char_length(summary) between 1 and 400),
  constraint ck_engagements__status check (status in ('draft','open','closed','ended')),
  constraint ck_engagements__brief_type_codes check (cardinality(brief_type_codes) >= 1),
  constraint ck_engagements__requirements check (jsonb_typeof(requirements) = 'object'),
  constraint ck_engagements__rate_minor check (rate_minor > 0),
  constraint ck_engagements__rate_unit check (rate_unit in ('hour','brief','item','review','module')),
  constraint ck_engagements__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_engagements__hours check (hours_per_week_min > 0 and hours_per_week_max >= hours_per_week_min),
  constraint ck_engagements__length check (expected_length_days > 0 and expected_end_on > expected_start_on),
  constraint ck_engagements__time_zone check (time_zone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$' and char_length(time_zone) <= 64),
  constraint ck_engagements__notice_days check (notice_days >= 0),
  constraint ck_engagements__monitoring_policy check (monitoring_policy in ('output_only','proctored_disclosed')),
  -- C9: a proctored engagement states its scope, shown before Apply.
  constraint ck_engagements__proctoring_scope check (((monitoring_policy = 'proctored_disclosed') = (proctoring_scope is not null))
    and (proctoring_scope is null or char_length(proctoring_scope) between 1 and 1000)),
  constraint ck_engagements__sector_label check (sector_label in ('frontier_lab','ai_product_company','enterprise_legal','enterprise_health',
    'enterprise_finance','enterprise_other','research_institution','public_sector')),
  constraint ck_engagements__eligible_country_codes check (cardinality(eligible_country_codes) >= 1
    and array_to_string(eligible_country_codes, ',') ~ '^[A-Z]{2}(,[A-Z]{2})*$'),
  constraint ck_engagements__places_count check (places_count is null or places_count > 0),
  -- C14: Protected needs categories and a premium.
  constraint ck_engagements__protected check ((is_protected = (cardinality(protected_categories) > 0))
    and (is_protected = (protected_premium_bps is not null))
    and (protected_premium_bps is null or protected_premium_bps > 0)),
  constraint ck_engagements__wind_down_billing check (wind_down_billing in ('absorbed','billed_at_cost')),
  constraint ck_engagements__opened check (status = 'draft' or opened_at is not null),
  constraint ck_engagements__closed check (status not in ('closed','ended') or closed_at is not null),
  constraint ck_engagements__ended check ((status = 'ended') = (ended_at is not null)),
  constraint ck_engagements__close_reason check (close_reason in ('places_filled','closes_on_reached','client_paused',
    'project_winding_down','staff_decision')),
  constraint ck_engagements__predecessor check (predecessor_engagement_id is distinct from id)
);
create index ix_engagements__project_id__status on labs.engagements (project_id, status);
create index ix_engagements__standard_id on labs.engagements (standard_id);
create index ix_engagements__status__closes_on on labs.engagements (status, closes_on) where status = 'open';
comment on table labs.engagements is 'Engagement terms (13 §2.2, §3.13). class:mutable with locked terms after draft (trigger engagements__terms_locked: rate never decreases, unit and currency fixed, notice only up, end only later); scope:tenant, engaged practitioners, public listing facts; retention:operational';
create trigger engagements__set_audit_columns before insert or update on labs.engagements
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- labs.engagement_listings
-- ---------------------------------------------------------------------------------------------------------
create table labs.engagement_listings (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  engagement_id uuid not null,
  slug text not null,
  status text not null default 'unpublished',
  description jsonb not null,
  contract_summary jsonb not null,
  content_schema_version int not null default 1,
  is_indexable boolean not null default true,
  show_places_count boolean not null default true,
  published_at timestamptz,
  closed_at timestamptz,
  archived_at timestamptz,
  redirect_to_path text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_engagement_listings primary key (id),
  constraint uq_engagement_listings__lab_org_id_id unique (lab_org_id, id),
  constraint uq_engagement_listings__engagement_id unique (engagement_id),
  constraint uq_engagement_listings__slug unique (slug),
  constraint fk_engagement_listings__engagement foreign key (lab_org_id, engagement_id) references labs.engagements (lab_org_id, id),
  constraint ck_engagement_listings__slug check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 120),
  constraint ck_engagement_listings__status check (status in ('unpublished','live','closed','archived')),
  constraint ck_engagement_listings__description check (jsonb_typeof(description) = 'object'),
  constraint ck_engagement_listings__contract_summary check (jsonb_typeof(contract_summary) in ('array','object')),
  constraint ck_engagement_listings__published check (status = 'unpublished' or published_at is not null),
  constraint ck_engagement_listings__closed check (status not in ('closed','archived') or closed_at is not null),
  constraint ck_engagement_listings__archived check ((status = 'archived') = (archived_at is not null)),
  constraint ck_engagement_listings__redirect check (redirect_to_path is null or redirect_to_path ~ '^/[a-z0-9/_-]*$')
);
comment on table labs.engagement_listings is 'Public listing (13 §2.2, §3.14); facts are read from labs.engagements at render. class:mutable; scope:public when live or closed; retention:operational';
create trigger engagement_listings__set_audit_columns before insert or update on labs.engagement_listings
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- labs.engagement_notices (E-25 changelog; immutable after insert except status and withdrawal)
-- ---------------------------------------------------------------------------------------------------------
create table labs.engagement_notices (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  engagement_id uuid not null,
  notice_type text not null,
  title text not null,
  what_changes text not null,
  why text not null,
  options jsonb not null,
  options_schema_version int not null default 1,
  effective_at timestamptz not null,
  notice_given_days int not null,
  requires_acknowledgement boolean not null,
  standard_release_id uuid,
  previous_rate_minor bigint,
  new_rate_minor bigint,
  previous_end_on date,
  new_end_on date,
  author_role_label text not null,
  decision_record_id uuid,
  recipient_count int not null,
  issued_at timestamptz not null default now(),
  issued_by uuid not null,
  status text not null default 'issued',
  withdrawn_at timestamptz,
  withdrawal_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_engagement_notices primary key (id),
  constraint uq_engagement_notices__lab_org_id_id unique (lab_org_id, id),
  constraint fk_engagement_notices__engagement foreign key (lab_org_id, engagement_id) references labs.engagements (lab_org_id, id),
  constraint fk_engagement_notices__standard_release foreign key (lab_org_id, standard_release_id) references labs.standard_releases (lab_org_id, id),
  constraint ck_engagement_notices__notice_type check (notice_type in ('standard_release','rate_increase','hours_change','timeline_change',
    'pause','resume','review_process','staffing_contact','general')),
  constraint ck_engagement_notices__title check (char_length(title) between 1 and 200),
  constraint ck_engagement_notices__what_changes check (char_length(what_changes) between 1 and 2000),
  constraint ck_engagement_notices__why check (char_length(why) between 1 and 2000),
  constraint ck_engagement_notices__options check (jsonb_typeof(options) in ('array','object')),
  constraint ck_engagement_notices__notice_given_days check (notice_given_days >= 0),
  constraint ck_engagement_notices__standard_release check ((notice_type = 'standard_release') = (standard_release_id is not null)),
  -- C3: a rate notice only ever raises the rate.
  constraint ck_engagement_notices__rate_increase check (notice_type <> 'rate_increase'
    or (previous_rate_minor is not null and new_rate_minor is not null and new_rate_minor > previous_rate_minor)),
  -- C2: a timeline notice only extends (shortening is an ending, 14).
  constraint ck_engagement_notices__timeline_change check (notice_type <> 'timeline_change'
    or (previous_end_on is not null and new_end_on is not null and new_end_on > previous_end_on)),
  constraint ck_engagement_notices__author_role_label check (char_length(author_role_label) between 1 and 120),
  constraint ck_engagement_notices__dr check (notice_type in ('staffing_contact','general') or decision_record_id is not null),
  constraint ck_engagement_notices__recipient_count check (recipient_count >= 0),
  constraint ck_engagement_notices__status check (status in ('issued','withdrawn')),
  constraint ck_engagement_notices__withdrawal_reason check (withdrawal_reason is null or char_length(withdrawal_reason) <= 2000),
  constraint ck_engagement_notices__withdrawn check ((status = 'withdrawn') = (withdrawn_at is not null and withdrawal_reason is not null))
);
create index ix_engagement_notices__engagement_id__issued_at on labs.engagement_notices (engagement_id, issued_at);
comment on table labs.engagement_notices is 'E-25 notice changelog (13 §2.2, §3.15). class:versioned_document (immutable after insert except status and withdrawal); scope:tenant, engaged practitioners; retention:operational';

create function labs.engagement_notices_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'LABS.NOTICE_IMMUTABLE: notices are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'issued' then
      raise exception 'LABS.NOTICE_TRANSITION_INVALID: a notice starts issued' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if new.status <> old.status then
    if not (old.status = 'issued' and new.status = 'withdrawn') then
      raise exception 'LABS.NOTICE_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
    end if;
    if pg_catalog.now() >= old.effective_at then
      raise exception 'LABS.NOTICE_ALREADY_EFFECTIVE: a notice is withdrawable only before %', old.effective_at using errcode = 'P0001';
    end if;
  end if;
  if (pg_catalog.to_jsonb(new) - array['status','withdrawn_at','withdrawal_reason','updated_at','updated_by'])
     is distinct from (pg_catalog.to_jsonb(old) - array['status','withdrawn_at','withdrawal_reason','updated_at','updated_by']) then
    raise exception 'LABS.NOTICE_IMMUTABLE: only status and withdrawal facts change' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger engagement_notices__status_only before insert or update or delete on labs.engagement_notices
  for each row execute function labs.engagement_notices_guard();
create trigger engagement_notices__set_audit_columns before insert or update on labs.engagement_notices
  for each row execute function labs.set_document_audit_columns();
create trigger engagement_notices__no_truncate before truncate on labs.engagement_notices
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- labs.engagement_notice_acknowledgements (append-only; practitioner-private, never lab-visible, C20)
-- ---------------------------------------------------------------------------------------------------------
create table labs.engagement_notice_acknowledgements (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  engagement_notice_id uuid not null,
  practitioner_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_engagement_notice_acknowledgements primary key (id),
  constraint uq_engagement_notice_acknowledgements__lab_org_id_id unique (lab_org_id, id),
  constraint uq_engagement_notice_acknowledgements__once unique (engagement_notice_id, practitioner_id),
  constraint fk_engagement_notice_acknowledgements__notice foreign key (lab_org_id, engagement_notice_id)
    references labs.engagement_notices (lab_org_id, id)
);
create index ix_engagement_notice_acknowledgements__practitioner_id on labs.engagement_notice_acknowledgements (practitioner_id);
comment on table labs.engagement_notice_acknowledgements is 'Practitioner acknowledgements of notices (13 §2.2). class:append_only; scope:practitioner-private within tenant (no lab policy, C20); retention:operational';
create trigger engagement_notice_acknowledgements__append_only before update or delete on labs.engagement_notice_acknowledgements
  for each row execute function platform.forbid_mutation();
create trigger engagement_notice_acknowledgements__no_truncate before truncate on labs.engagement_notice_acknowledgements
  for each statement execute function platform.forbid_mutation();

create function labs.engagement_notice_acknowledgements_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from labs.engagement_notices n
                  where n.id = new.engagement_notice_id and n.lab_org_id = new.lab_org_id
                    and n.status = 'issued' and n.requires_acknowledgement) then
    raise exception 'LABS.NOTICE_NOT_ACKNOWLEDGEABLE: the notice is not issued or needs no acknowledgement' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger engagement_notice_acknowledgements__notice_open before insert on labs.engagement_notice_acknowledgements
  for each row execute function labs.engagement_notice_acknowledgements_guard();

-- ---------------------------------------------------------------------------------------------------------
-- Terms lock and status machine of engagements (C3 Rate Lock L7, C2 L8, C13 L10, D-33 R-104), for every role.
-- After `draft`: the rate never decreases and rises only with a same-transaction `rate_increase` notice for the
-- new amount; unit and currency are fixed; notice days only increase; the end date only moves later; monitoring,
-- proctoring scope, sector, Protected terms, Standard and wind-down billing are frozen. Opening needs a signed SOW
-- whose wind_down_billing equals the engagement's, a project phase that allows work, and no pause.
-- ---------------------------------------------------------------------------------------------------------
create function labs.engagements_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_project labs.projects;
  v_billing text;
begin
  if tg_op = 'DELETE' then
    raise exception 'LABS.TERMS_LOCKED: engagements are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'LABS.ENGAGEMENT_TRANSITION_INVALID: an engagement starts as a draft' using errcode = 'P0001';
    end if;
  else
    if (new.lab_org_id, new.project_id) is distinct from (old.lab_org_id, old.project_id) then
      raise exception 'LABS.TERMS_LOCKED: tenant and project never change' using errcode = 'restrict_violation';
    end if;
    if not (new.status = old.status
            or (old.status, new.status) in (('draft','open'), ('closed','open'), ('open','closed'), ('closed','ended'))) then
      raise exception 'LABS.ENGAGEMENT_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
    end if;
    if old.status <> 'draft' then
      if new.rate_minor < old.rate_minor then
        raise exception 'LABS.RATE_DECREASE_FORBIDDEN: % -> %', old.rate_minor, new.rate_minor using errcode = 'P0001';
      end if;
      if new.rate_unit <> old.rate_unit or new.currency <> old.currency then
        raise exception 'LABS.RATE_UNIT_CHANGE_REQUIRES_NEW_ENGAGEMENT' using errcode = 'P0001';
      end if;
      if new.notice_days < old.notice_days or new.expected_end_on < old.expected_end_on
         or new.monitoring_policy <> old.monitoring_policy or new.proctoring_scope is distinct from old.proctoring_scope
         or new.sector_label <> old.sector_label or new.is_protected <> old.is_protected
         or new.protected_categories <> old.protected_categories
         or new.protected_premium_bps is distinct from old.protected_premium_bps
         or new.standard_id <> old.standard_id or new.wind_down_billing <> old.wind_down_billing then
        raise exception 'LABS.TERMS_LOCKED' using errcode = 'P0001';
      end if;
      if new.rate_minor > old.rate_minor and not exists (
           select 1 from labs.engagement_notices n
            where n.engagement_id = new.id and n.lab_org_id = new.lab_org_id and n.notice_type = 'rate_increase'
              and n.status = 'issued' and n.new_rate_minor = new.rate_minor and n.issued_at = pg_catalog.now()) then
        raise exception 'LABS.RATE_INCREASE_REQUIRES_NOTICE' using errcode = 'P0001';
      end if;
    end if;
  end if;
  -- C13, D-74: a client name is shown only for a lab org that permits it.
  if new.client_name_shown and (tg_op = 'INSERT' or not old.client_name_shown) then
    if not exists (select 1 from labs.lab_orgs o where o.id = new.lab_org_id and o.client_name_disclosure = 'permitted'
                                                   and o.disclosure_permission_file_id is not null) then
      raise exception 'LABS.CLIENT_NAME_NOT_PERMITTED' using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.status = 'open' and old.status <> 'open' then
    select * into v_project from labs.projects p where p.id = new.project_id and p.lab_org_id = new.lab_org_id;
    if v_project.phase not in ('panel_forming','pilot','production') or v_project.is_paused then
      raise exception 'LABS.ENGAGEMENT_NOT_OPENABLE: project is % (paused: %)', v_project.phase, v_project.is_paused using errcode = 'P0001';
    end if;
    select v.wind_down_billing into v_billing
      from labs.sows s join labs.sow_versions v on v.id = s.signed_version_id and v.lab_org_id = s.lab_org_id
     where s.id = v_project.current_sow_id and s.lab_org_id = new.lab_org_id and s.status = 'signed';
    if v_billing is null then
      raise exception 'LABS.ENGAGEMENT_NOT_OPENABLE: the project has no signed SOW' using errcode = 'P0001';
    end if;
    if v_billing <> new.wind_down_billing then
      raise exception 'LABS.WIND_DOWN_BILLING_MISMATCH: the signed SOW says %', v_billing using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger engagements__terms_locked before insert or update or delete on labs.engagements
  for each row execute function labs.engagements_guard();
create trigger engagements__no_truncate before truncate on labs.engagements
  for each statement execute function platform.forbid_mutation();

-- Listing status machine (13 §3.14): unpublished -> live (engagement open) -> closed -> live | archived; the slug is
-- immutable after the first `live`; listings are never deleted.
create function labs.engagement_listings_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'LABS.LISTING_IMMUTABLE: listings are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'unpublished' then
      raise exception 'LABS.LISTING_TRANSITION_INVALID: a listing starts unpublished' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.lab_org_id, new.engagement_id) is distinct from (old.lab_org_id, old.engagement_id)
     or (old.published_at is not null and new.slug <> old.slug) then
    raise exception 'LABS.LISTING_IMMUTABLE: engagement and (after first live) slug never change' using errcode = 'restrict_violation';
  end if;
  if not (new.status = old.status
          or (old.status, new.status) in (('unpublished','live'), ('live','closed'), ('closed','live'), ('closed','archived'))) then
    raise exception 'LABS.LISTING_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if new.status = 'live' and old.status <> 'live'
     and not exists (select 1 from labs.engagements e where e.id = new.engagement_id and e.status = 'open') then
    raise exception 'LABS.ENGAGEMENT_NOT_OPENABLE: a listing goes live only for an open engagement' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger engagement_listings__status_guard before insert or update or delete on labs.engagement_listings
  for each row execute function labs.engagement_listings_guard();

-- Public client name (C13, D-74): the display name of a permitted lab org, only for an engagement that shows it and
-- whose listing is public. Security definer, owned by labs_owner; returns no other tenant data.
create function labs.public_client_name(p_engagement_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select o.public_display_name
    from labs.engagements e
    join labs.engagement_listings l on l.engagement_id = e.id and l.status in ('live','closed')
    join labs.lab_orgs o on o.id = e.lab_org_id and o.client_name_disclosure = 'permitted'
   where e.id = p_engagement_id and e.client_name_shown;
$$;
comment on function labs.public_client_name(uuid) is 'Client display name for a public listing when the lab org permits it (13 §6.2, C13, D-74).';

-- ---------------------------------------------------------------------------------------------------------
-- RLS (13 §6.2)
-- ---------------------------------------------------------------------------------------------------------
alter table labs.engagements enable row level security;
alter table labs.engagements force row level security;
alter table labs.engagement_listings enable row level security;
alter table labs.engagement_listings force row level security;
alter table labs.engagement_notices enable row level security;
alter table labs.engagement_notices force row level security;
alter table labs.engagement_notice_acknowledgements enable row level security;
alter table labs.engagement_notice_acknowledgements force row level security;

revoke all on labs.engagements, labs.engagement_listings, labs.engagement_notices, labs.engagement_notice_acknowledgements
  from public, anon, authenticated, app_system, app_retention;

-- engagements: anon reads listing facts only (column grant; never lab_org_id, project or rate-card refs); the public
-- read model is labs.public_engagement_facts (part 4).
grant select (id, status, title, summary, brief_type_codes, rate_minor, rate_unit, currency, hours_per_week_min, hours_per_week_max,
              expected_length_days, expected_start_on, expected_end_on, time_zone, notice_days, monitoring_policy, proctoring_scope,
              sector_label, client_name_shown, eligible_country_codes, work_authorisation_required, visa_sponsorship_offered,
              places_count, closes_on, is_protected, protected_categories, opened_at, closed_at)
  on labs.engagements to anon;
grant select on labs.engagements to authenticated, app_system, writer_labs, labs_owner, platform_owner;
grant insert, update on labs.engagements to writer_labs;
create policy engagements__select__tenant on labs.engagements for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'projects:read', project_id)));
create policy engagements__select__staff on labs.engagements for select to authenticated
  using ((select app.staff_can('projects:read', lab_org_id)));
create policy engagements__select__practitioner on labs.engagements for select to authenticated
  using ((select app.is_engaged_on(id)));
create policy engagements__select__public on labs.engagements for select to anon, authenticated
  using (exists (select 1 from labs.engagement_listings l where l.engagement_id = engagements.id and l.status in ('live','closed')));
create policy engagements__select__writer on labs.engagements for select to writer_labs using (true);
create policy engagements__insert__writer on labs.engagements for insert to writer_labs with check (true);
create policy engagements__update__writer on labs.engagements for update to writer_labs using (true) with check (true);
create policy engagements__select__system on labs.engagements for select to app_system using (true);
-- labs.public_client_name (labs_owner) and app.can_read_standard (platform_owner).
create policy engagements__select__kernel on labs.engagements for select to labs_owner, platform_owner using (true);

-- engagement_listings
grant select (id, engagement_id, slug, status, description, contract_summary, content_schema_version, is_indexable,
              show_places_count, published_at, closed_at, archived_at, redirect_to_path)
  on labs.engagement_listings to anon;
grant select on labs.engagement_listings to authenticated, app_system, writer_labs, labs_owner;
grant insert, update on labs.engagement_listings to writer_labs;
create policy engagement_listings__select__public on labs.engagement_listings for select to anon, authenticated
  using (status in ('live','closed'));
-- [decided in build] no project argument: the engagements public policy reads listings, so a listing policy that
-- read engagements would recurse; project-scoped members see unpublished listings only with `request.project_id` set.
create policy engagement_listings__select__tenant on labs.engagement_listings for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'projects:read')));
create policy engagement_listings__select__staff on labs.engagement_listings for select to authenticated
  using ((select app.staff_can('projects:read', lab_org_id)));
create policy engagement_listings__select__writer on labs.engagement_listings for select to writer_labs using (true);
create policy engagement_listings__insert__writer on labs.engagement_listings for insert to writer_labs with check (true);
create policy engagement_listings__update__writer on labs.engagement_listings for update to writer_labs using (true) with check (true);
create policy engagement_listings__select__system on labs.engagement_listings for select to app_system using (true);
create policy engagement_listings__select__kernel on labs.engagement_listings for select to labs_owner using (true);

-- engagement_notices
grant select on labs.engagement_notices to authenticated, app_system, writer_labs;
grant insert, update on labs.engagement_notices to writer_labs;
create policy engagement_notices__select__practitioner on labs.engagement_notices for select to authenticated
  using ((select app.is_engaged_on(engagement_id)));
create policy engagement_notices__select__tenant on labs.engagement_notices for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'projects:read',
           (select e.project_id from labs.engagements e where e.id = engagement_id and e.lab_org_id = engagement_notices.lab_org_id))));
create policy engagement_notices__select__staff on labs.engagement_notices for select to authenticated
  using ((select app.staff_can('projects:read', lab_org_id)));
create policy engagement_notices__select__writer on labs.engagement_notices for select to writer_labs using (true);
create policy engagement_notices__insert__writer on labs.engagement_notices for insert to writer_labs with check (true);
create policy engagement_notices__update__writer on labs.engagement_notices for update to writer_labs using (true) with check (true);
create policy engagement_notices__select__system on labs.engagement_notices for select to app_system using (true);

-- engagement_notice_acknowledgements: the practitioner's own rows (self-service insert while engaged); staff;
-- never a lab policy (C20, L16).
grant select on labs.engagement_notice_acknowledgements to authenticated, app_system, writer_labs;
grant insert (lab_org_id, engagement_notice_id, practitioner_id) on labs.engagement_notice_acknowledgements to authenticated;
grant insert on labs.engagement_notice_acknowledgements to writer_labs;
create policy engagement_notice_acknowledgements__select__owner on labs.engagement_notice_acknowledgements for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy engagement_notice_acknowledgements__select__staff on labs.engagement_notice_acknowledgements for select to authenticated
  using ((select app.staff_can('projects:read', lab_org_id)));
create policy engagement_notice_acknowledgements__insert__owner on labs.engagement_notice_acknowledgements for insert to authenticated
  with check (practitioner_id = (select app.practitioner_id())
              and (select app.is_engaged_on((select n.engagement_id from labs.engagement_notices n
                                              where n.id = engagement_notice_id and n.lab_org_id = engagement_notice_acknowledgements.lab_org_id))));
create policy engagement_notice_acknowledgements__select__writer on labs.engagement_notice_acknowledgements for select to writer_labs using (true);
create policy engagement_notice_acknowledgements__insert__writer on labs.engagement_notice_acknowledgements for insert to writer_labs with check (true);
create policy engagement_notice_acknowledgements__select__system on labs.engagement_notice_acknowledgements for select to app_system using (true);

-- ---------------------------------------------------------------------------------------------------------
-- PII classification (00 §14) and ownership
-- ---------------------------------------------------------------------------------------------------------
select platform.tag_columns('labs.engagements', 'public', '{"lab_org_id":"internal","project_id":"internal","requirements":"public",
  "standard_id":"internal","workflow_id":"internal","rate_card_id":"internal","rate_method_version_id":"internal",
  "predecessor_engagement_id":"internal","pays_less_than_predecessor":"internal","wind_down_billing":"tenant:confidential",
  "close_reason":"internal","created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('labs.engagement_listings', 'public', '{"lab_org_id":"internal","created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('labs.engagement_notices', 'tenant:confidential', '{"issued_by":"pii:indirect"}');
select platform.tag_columns('labs.engagement_notice_acknowledgements', 'internal', '{"practitioner_id":"pii:indirect"}');

select platform.apply_schema_ownership('labs');

revoke all on function labs.engagements_guard(), labs.engagement_listings_guard(), labs.engagement_notices_guard(),
  labs.engagement_notice_acknowledgements_guard() from public;
revoke all on function labs.public_client_name(uuid) from public;
grant execute on function labs.public_client_name(uuid) to anon, authenticated, app_system, writer_labs;
