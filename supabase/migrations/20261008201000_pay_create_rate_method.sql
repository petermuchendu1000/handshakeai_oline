-- module: pay
-- class: expand
-- forward-fix: versioned and append-only rows are never edited by a migration; a faulty rule is replaced by a later expand migration (new function version, new constraint added not valid then validated).
--
-- M2, module 17 (ledger core), part 1 of 2: contracting entities, the pay method (rate methods, versions,
-- rate cards with pay_location_group, 35 R-004), reference FX rates (ECB, 35 R-153) and the single rate
-- resolution path `pay.get_rate_card` (35 R-070, R-100). Sources: 17 §2.2.1, §2.2.5 (fx_rates), §3.10,
-- §5.2, §6.2; 00 §7.1.
--
-- Not created here (later milestones, plain uuid columns until then; no cross-module FKs, 35 R-021):
-- pay_rails and provider_accounts (M7), pay_runs (M7).

-- Audit columns of versioned documents (00 §6: version_no + status, never lock_version).
create function pay.set_document_audit_columns()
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

-- ---------------------------------------------------------------------------------------
-- pay.contracting_entities (D-02, C20)
-- ---------------------------------------------------------------------------------------
create table pay.contracting_entities (
  id uuid not null default app.uuid_v7(),
  legal_name text not null,
  country_code char(2) not null,
  base_currency char(3) not null,
  registered_address text not null,
  statement_legal_text_key text not null,
  business_calendar_code text not null,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_contracting_entities primary key (id),
  constraint ck_contracting_entities__legal_name check (char_length(legal_name) between 1 and 200),
  constraint ck_contracting_entities__country_code check (country_code ~ '^[A-Z]{2}$'),
  constraint ck_contracting_entities__base_currency check (base_currency ~ '^[A-Z]{3}$'),
  constraint ck_contracting_entities__registered_address check (char_length(registered_address) between 1 and 500),
  constraint ck_contracting_entities__status check (status in ('active','retired'))
);
comment on table pay.contracting_entities is 'class:mutable; scope:public (name, address); retention:pay_reference. country_code is validated against platform.countries by the command (no cross-module FK, 35 R-021)';
comment on column pay.contracting_entities.legal_name is 'public';
comment on column pay.contracting_entities.registered_address is 'public';
create trigger contracting_entities__set_audit_columns before insert or update on pay.contracting_entities
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------
-- Pay method: rate_methods, rate_method_versions, rate_cards (C17, C18, C3)
-- ---------------------------------------------------------------------------------------
create table pay.rate_methods (
  id uuid not null default app.uuid_v7(),
  key text not null,
  name text not null,
  current_version_id uuid,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_rate_methods primary key (id),
  constraint uq_rate_methods__key unique (key),
  constraint ck_rate_methods__key check (key ~ '^[a-z_]{3,40}$'),
  constraint ck_rate_methods__name check (char_length(name) between 1 and 120),
  constraint ck_rate_methods__status check (status in ('active','retired'))
);
comment on table pay.rate_methods is 'class:mutable; scope:public; retention:pay_reference';
create trigger rate_methods__set_audit_columns before insert or update on pay.rate_methods
  for each row execute function platform.set_audit_columns();

create table pay.rate_method_versions (
  id uuid not null default app.uuid_v7(),
  rate_method_id uuid not null,
  version_no int not null,
  status text not null default 'draft',
  location_policy text not null,
  overrun_cap_kind text not null,
  overrun_cap_multiple_bps int,
  protected_premium_bps int not null default 0,
  unit_overrun_rule text not null,
  wind_down_formula_version text not null,
  late_credit_formula_version text not null,
  parameter_snapshot jsonb not null,
  parameter_snapshot_schema_version int not null default 1,
  body jsonb not null,
  body_schema_version int not null default 1,
  changelog text,
  content_sha256 char(64),
  effective_from_at timestamptz,
  published_at timestamptz,
  publish_dr_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_rate_method_versions primary key (id),
  constraint fk_rate_method_versions__rate_method_id foreign key (rate_method_id) references pay.rate_methods (id),
  constraint uq_rate_method_versions__rate_method_id_version_no unique (rate_method_id, version_no),
  constraint ck_rate_method_versions__version_no check (version_no > 0),
  constraint ck_rate_method_versions__status check (status in ('draft','in_review','published','superseded')),
  constraint ck_rate_method_versions__location_policy check (location_policy in ('parity','location_table')),
  constraint ck_rate_method_versions__overrun_cap_kind check (overrun_cap_kind in ('multiple_of_estimate_max','fixed_per_subject')),
  constraint ck_rate_method_versions__overrun_cap_multiple_bps check (
    (overrun_cap_multiple_bps is null or overrun_cap_multiple_bps > 10000)
    and (overrun_cap_kind <> 'multiple_of_estimate_max' or overrun_cap_multiple_bps is not null)),
  constraint ck_rate_method_versions__protected_premium_bps check (protected_premium_bps >= 0),
  constraint ck_rate_method_versions__unit_overrun_rule check (unit_overrun_rule in ('hourly_equivalent_to_cap','none')),
  constraint ck_rate_method_versions__wind_down_formula_version check (wind_down_formula_version in ('wd_v1')),
  constraint ck_rate_method_versions__late_credit_formula_version check (late_credit_formula_version in ('lc_v1')),
  constraint ck_rate_method_versions__parameter_snapshot check (jsonb_typeof(parameter_snapshot) = 'array'),
  constraint ck_rate_method_versions__body check (jsonb_typeof(body) = 'object'),
  constraint ck_rate_method_versions__changelog check (changelog is null or char_length(changelog) <= 4000),
  constraint ck_rate_method_versions__content_sha256 check (
    (content_sha256 is null or content_sha256 ~ '^[0-9a-f]{64}$') and (status = 'draft' or content_sha256 is not null)),
  constraint ck_rate_method_versions__published check (
    status not in ('published','superseded')
    or (effective_from_at is not null and published_at is not null and publish_dr_id is not null))
);
create index ix_rate_method_versions__method_status on pay.rate_method_versions (rate_method_id, status);
create unique index uq_rate_method_versions__one_published on pay.rate_method_versions (rate_method_id) where status = 'published';
comment on table pay.rate_method_versions is 'class:versioned_document (immutable from in_review except status, trigger rate_method_versions__freeze); scope:public once published; retention:pay_reference';

alter table pay.rate_methods
  add constraint fk_rate_methods__current_version_id foreign key (current_version_id)
  references pay.rate_method_versions (id) deferrable initially deferred;

create table pay.rate_cards (
  id uuid not null default app.uuid_v7(),
  rate_method_version_id uuid not null,
  pay_subject text not null,
  field_id uuid,
  level text,
  pay_location_group text not null default 'global',
  rate_minor bigint not null,
  rate_unit text not null,
  currency char(3) not null,
  estimate_min_seconds int,
  estimate_max_seconds int,
  cap_seconds int,
  constraint pk_rate_cards primary key (id),
  constraint fk_rate_cards__rate_method_version_id foreign key (rate_method_version_id) references pay.rate_method_versions (id),
  constraint ck_rate_cards__pay_subject check (pay_subject in ('pairwise','ranked','rubric_grade','rubric_author','reference_response',
    'code','qualification','training','calibration','referee_review','screening','standby','background_check','reference_letter',
    'counselling_session','contribution')),
  constraint ck_rate_cards__level check (level is null or level in ('practitioner','senior_practitioner','referee','standards_author','panel_lead')),
  constraint ck_rate_cards__pay_location_group check (pay_location_group ~ '^[a-z][a-z0-9_]{1,40}$'),
  constraint ck_rate_cards__rate_minor check (rate_minor > 0),
  constraint ck_rate_cards__rate_unit check (rate_unit in ('hour','brief','item','review','module','unit')),
  constraint ck_rate_cards__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_rate_cards__estimate check (
    (estimate_min_seconds is null or estimate_min_seconds >= 0)
    and (estimate_max_seconds is null or estimate_min_seconds is null or estimate_max_seconds >= estimate_min_seconds)),
  constraint ck_rate_cards__cap_seconds check (cap_seconds is null or estimate_max_seconds is null or cap_seconds >= estimate_max_seconds)
);
create unique index uq_rate_cards__dims on pay.rate_cards (rate_method_version_id, pay_subject,
  coalesce(field_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(level, ''), pay_location_group, rate_unit);
comment on table pay.rate_cards is 'class:versioned_document (immutable with its version); scope:public when its version is published; retention:pay_reference';

-- Freeze (17 §3.10, 31 §8.2 M6): a version is editable only as a draft; from in_review only `status` moves
-- (in_review -> draft | published, published -> superseded), and publication sets its own facts once.
create function pay.rate_method_versions_freeze()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'PAY.METHOD_VERSION_FROZEN: rate method versions are never deleted' using errcode = 'restrict_violation';
  end if;
  if old.status = 'draft' then
    if new.status not in ('draft', 'in_review') then
      raise exception 'PAY.METHOD_VERSION_TRANSITION_INVALID: draft -> %', new.status using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.id, new.rate_method_id, new.version_no, new.location_policy, new.overrun_cap_kind, new.overrun_cap_multiple_bps,
      new.protected_premium_bps, new.unit_overrun_rule, new.wind_down_formula_version, new.late_credit_formula_version,
      new.parameter_snapshot, new.parameter_snapshot_schema_version, new.body, new.body_schema_version, new.changelog,
      new.content_sha256)
     is distinct from
     (old.id, old.rate_method_id, old.version_no, old.location_policy, old.overrun_cap_kind, old.overrun_cap_multiple_bps,
      old.protected_premium_bps, old.unit_overrun_rule, old.wind_down_formula_version, old.late_credit_formula_version,
      old.parameter_snapshot, old.parameter_snapshot_schema_version, old.body, old.body_schema_version, old.changelog,
      old.content_sha256) then
    raise exception 'PAY.METHOD_VERSION_FROZEN: version % is %', old.version_no, old.status using errcode = 'restrict_violation';
  end if;
  if old.status = 'in_review' and new.status in ('in_review', 'draft', 'published') then
    if new.status <> 'published'
       and (new.effective_from_at, new.published_at, new.publish_dr_id) is distinct from (old.effective_from_at, old.published_at, old.publish_dr_id) then
      raise exception 'PAY.METHOD_VERSION_FROZEN: publication facts are set only on publish' using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  if old.status = 'published' and new.status in ('published', 'superseded')
     and (new.effective_from_at, new.published_at, new.publish_dr_id) is not distinct from (old.effective_from_at, old.published_at, old.publish_dr_id) then
    return new;
  end if;
  raise exception 'PAY.METHOD_VERSION_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
end;
$$;
create trigger rate_method_versions__freeze
  before update or delete on pay.rate_method_versions
  for each row execute function pay.rate_method_versions_freeze();
create trigger rate_method_versions__set_audit_columns
  before insert or update on pay.rate_method_versions
  for each row execute function pay.set_document_audit_columns();
create trigger rate_method_versions__no_truncate
  before truncate on pay.rate_method_versions
  for each statement execute function platform.forbid_mutation();

-- Cards change only while their version is a draft; a non-global pay location group needs a
-- location_table method (C17, D-30 parity).
create function pay.rate_cards_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_version pay.rate_method_versions;
begin
  select * into v_version from pay.rate_method_versions v
   where v.id = case when tg_op = 'DELETE' then old.rate_method_version_id else new.rate_method_version_id end;
  if v_version.status is distinct from 'draft' then
    raise exception 'PAY.METHOD_VERSION_FROZEN: cards change only in a draft version' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'UPDATE' and new.rate_method_version_id <> old.rate_method_version_id then
    raise exception 'PAY.METHOD_VERSION_FROZEN: a card cannot move between versions' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if new.pay_location_group <> 'global' and v_version.location_policy <> 'location_table' then
    raise exception 'PAY.METHOD_LINT_FAILED: pay_location_group % needs a location_table method', new.pay_location_group
      using errcode = 'P0001';
  end if;
  if v_version.overrun_cap_kind = 'fixed_per_subject' and new.cap_seconds is null and new.rate_unit <> 'hour' then
    raise exception 'PAY.METHOD_LINT_FAILED: cap_seconds is required under a fixed_per_subject cap' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger rate_cards__guard
  before insert or update or delete on pay.rate_cards
  for each row execute function pay.rate_cards_guard();
create trigger rate_cards__no_truncate
  before truncate on pay.rate_cards
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- pay.fx_rates (append-only; ECB reference rates for display and estimates, 35 R-153)
-- ---------------------------------------------------------------------------------------
create table pay.fx_rates (
  id uuid not null default app.uuid_v7(),
  base_currency char(3) not null,
  quote_currency char(3) not null,
  rate numeric(20,10) not null,
  source text not null,
  fetched_at timestamptz not null,
  pay_run_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_fx_rates primary key (id),
  constraint ck_fx_rates__currencies check (base_currency ~ '^[A-Z]{3}$' and quote_currency ~ '^[A-Z]{3}$' and quote_currency <> base_currency),
  constraint ck_fx_rates__rate check (rate > 0),
  constraint ck_fx_rates__source check (source in ('ecb_reference','stripe_quote','wise_quote','provider_actual'))
);
create index ix_fx_rates__pair_time on pay.fx_rates (base_currency, quote_currency, fetched_at desc);
comment on table pay.fx_rates is 'class:append_only; scope:staff; retention:pay_operational. pay_run_id references pay.pay_runs once M7 creates it';
create trigger fx_rates__append_only before update or delete on pay.fx_rates
  for each row execute function platform.forbid_mutation();
create trigger fx_rates__no_truncate before truncate on pay.fx_rates
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- pay.GetRateCard (35 R-070, R-100): the one card that applies in the method version in force at an
-- instant. Only published (or later superseded) versions ever quote; drafts and versions in review never
-- do (C17, PAY-I24). Precedence: field match over the all-fields card, then level match over the
-- all-levels card, then the exact pay location group over `global`. Security invoker: public rows only.
-- ---------------------------------------------------------------------------------------
create function pay.get_rate_card(p_pay_subject text, p_field_id uuid, p_level text, p_pay_location_group text,
                                  p_at timestamptz default now(), p_rate_unit text default null)
returns table (rate_card_id uuid, rate_method_id uuid, rate_method_version_id uuid, version_no int,
               pay_subject text, field_id uuid, level text, pay_location_group text,
               rate_minor bigint, rate_unit text, currency char(3),
               estimate_min_seconds int, estimate_max_seconds int, cap_seconds int,
               overrun_cap_kind text, overrun_cap_multiple_bps int, protected_premium_bps int)
language sql
stable
set search_path = ''
as $$
  with in_force as (
    select distinct on (v.rate_method_id) v.*
      from pay.rate_method_versions v
      join pay.rate_methods m on m.id = v.rate_method_id and m.status = 'active'
     where v.status in ('published', 'superseded')
       and v.effective_from_at <= p_at
     order by v.rate_method_id, v.effective_from_at desc, v.version_no desc
  )
  select c.id, v.rate_method_id, v.id, v.version_no, c.pay_subject, c.field_id, c.level, c.pay_location_group,
         c.rate_minor, c.rate_unit, c.currency, c.estimate_min_seconds, c.estimate_max_seconds, c.cap_seconds,
         v.overrun_cap_kind, v.overrun_cap_multiple_bps, v.protected_premium_bps
    from in_force v
    join pay.rate_cards c on c.rate_method_version_id = v.id
   where c.pay_subject = p_pay_subject
     and (c.field_id is null or c.field_id = p_field_id)
     and (c.level is null or c.level = p_level)
     and (c.pay_location_group = coalesce(p_pay_location_group, 'global') or c.pay_location_group = 'global')
     and (p_rate_unit is null or c.rate_unit = p_rate_unit)
   order by (c.field_id is not null) desc, (c.level is not null) desc,
            (c.pay_location_group = coalesce(p_pay_location_group, 'global')) desc, c.rate_unit, c.id
   limit 1
$$;
comment on function pay.get_rate_card(text, uuid, text, text, timestamptz, text) is 'pay.GetRateCard (35 R-070, R-100): single rate resolution path; published method versions only (C17).';

-- ---------------------------------------------------------------------------------------
-- RLS (17 §6.2)
-- ---------------------------------------------------------------------------------------
alter table pay.contracting_entities enable row level security;
alter table pay.contracting_entities force row level security;
alter table pay.rate_methods enable row level security;
alter table pay.rate_methods force row level security;
alter table pay.rate_method_versions enable row level security;
alter table pay.rate_method_versions force row level security;
alter table pay.rate_cards enable row level security;
alter table pay.rate_cards force row level security;
alter table pay.fx_rates enable row level security;
alter table pay.fx_rates force row level security;

create policy contracting_entities__select__public on pay.contracting_entities
  for select to anon, authenticated using (true);
create policy contracting_entities__select__system on pay.contracting_entities
  for select to app_system using (true);
create policy contracting_entities__select__writer on pay.contracting_entities
  for select to writer_pay using (true);
create policy contracting_entities__insert__writer on pay.contracting_entities
  for insert to writer_pay with check (true);
create policy contracting_entities__update__writer on pay.contracting_entities
  for update to writer_pay using (true) with check (true);
create policy contracting_entities__select__kernel on pay.contracting_entities
  for select to pay_owner using (true);

create policy rate_methods__select__public on pay.rate_methods
  for select to anon, authenticated
  using (exists (select 1 from pay.rate_method_versions v
                  where v.rate_method_id = rate_methods.id and v.status in ('published', 'superseded')));
create policy rate_methods__select__staff on pay.rate_methods
  for select to authenticated
  using ((select app.staff_can('pay:read')) or (select app.staff_can('pay_rates:write')) or (select app.staff_can('pay_rates:approve')));
create policy rate_methods__select__system on pay.rate_methods
  for select to app_system using (true);
create policy rate_methods__select__writer on pay.rate_methods
  for select to writer_pay using (true);
create policy rate_methods__insert__writer on pay.rate_methods
  for insert to writer_pay with check (true);
create policy rate_methods__update__writer on pay.rate_methods
  for update to writer_pay using (true) with check (true);

create policy rate_method_versions__select__public on pay.rate_method_versions
  for select to anon, authenticated using (status in ('published', 'superseded'));
create policy rate_method_versions__select__staff on pay.rate_method_versions
  for select to authenticated
  using ((select app.staff_can('pay:read')) or (select app.staff_can('pay_rates:write')) or (select app.staff_can('pay_rates:approve')));
create policy rate_method_versions__select__system on pay.rate_method_versions
  for select to app_system using (true);
create policy rate_method_versions__select__writer on pay.rate_method_versions
  for select to writer_pay using (true);
create policy rate_method_versions__insert__writer on pay.rate_method_versions
  for insert to writer_pay with check (true);
create policy rate_method_versions__update__writer on pay.rate_method_versions
  for update to writer_pay using (true) with check (true);
create policy rate_method_versions__select__kernel on pay.rate_method_versions
  for select to pay_owner using (true);

create policy rate_cards__select__public on pay.rate_cards
  for select to anon, authenticated
  using (exists (select 1 from pay.rate_method_versions v
                  where v.id = rate_cards.rate_method_version_id and v.status in ('published', 'superseded')));
create policy rate_cards__select__staff on pay.rate_cards
  for select to authenticated
  using ((select app.staff_can('pay:read')) or (select app.staff_can('pay_rates:write')) or (select app.staff_can('pay_rates:approve')));
create policy rate_cards__select__system on pay.rate_cards
  for select to app_system using (true);
create policy rate_cards__select__writer on pay.rate_cards
  for select to writer_pay using (true);
create policy rate_cards__insert__writer on pay.rate_cards
  for insert to writer_pay with check (true);
create policy rate_cards__update__writer on pay.rate_cards
  for update to writer_pay using (true) with check (true);
create policy rate_cards__delete__writer on pay.rate_cards
  for delete to writer_pay using (true);

create policy fx_rates__select__staff on pay.fx_rates
  for select to authenticated using ((select app.staff_can('pay:read')));
create policy fx_rates__select__system on pay.fx_rates
  for select to app_system using (true);
create policy fx_rates__select__writer on pay.fx_rates
  for select to writer_pay using (true);
create policy fx_rates__insert__writer on pay.fx_rates
  for insert to writer_pay with check (true);

revoke all on pay.contracting_entities, pay.rate_methods, pay.rate_method_versions, pay.rate_cards, pay.fx_rates
  from public, anon, authenticated, app_system, app_retention;
grant select on pay.contracting_entities, pay.rate_methods, pay.rate_method_versions, pay.rate_cards
  to anon, authenticated, app_system, writer_pay;
grant select on pay.fx_rates to authenticated, app_system, writer_pay;
grant insert, update on pay.contracting_entities, pay.rate_methods, pay.rate_method_versions, pay.rate_cards to writer_pay;
grant delete on pay.rate_cards to writer_pay;
grant insert on pay.fx_rates to writer_pay;

select platform.apply_schema_ownership('pay');

revoke all on function pay.set_document_audit_columns() from public;
revoke all on function pay.rate_method_versions_freeze() from public;
revoke all on function pay.rate_cards_guard() from public;
revoke all on function pay.get_rate_card(text, uuid, text, text, timestamptz, text) from public;
-- Other modules call GetRateCard through the query registry as authenticated or app_system (00 §2), never
-- as their writer role, so no other writer role is granted here (platform.catalogue.writer_roles_scoped).
grant execute on function pay.get_rate_card(text, uuid, text, text, timestamptz, text) to anon, authenticated, app_system;
grant execute on function pay.get_rate_card(text, uuid, text, text, timestamptz, text) to writer_pay;
