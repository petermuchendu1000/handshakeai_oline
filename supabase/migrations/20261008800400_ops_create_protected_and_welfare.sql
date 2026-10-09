-- module: ops
-- class: expand
-- forward-fix: consent and exposure rows are append-only (retention-deletable); a faulty guard is replaced with create or replace in a later ops migration.
--
-- Module 25, Protected Assignments and welfare (C14, C15): protected categories, the consent ledger, engagement
-- cap overrides (only ever lower, OPS.CAP_OVERRIDE_ABOVE_DEFAULT), exposure session entries and the daily counter
-- projection, welfare requests, counselling referrals and the quarterly no-penalty audit, plus the reservation
-- guard query `ops.get_exposure_allowance` (GetExposureAllowance, X12: fails closed) and the n-suppressed aggregate
-- `ops.exposure_by_project` (25 §2.2.12–§2.2.19, §3.6–§3.8, §4.6, §4.7, §6.2; 35 R-111, R-124, R-126).
-- Default caps are commitment parameters (C14.default_daily_exposure_cap_seconds,
-- C14.default_weekly_exposure_cap_seconds), never columns; while unset every allowance fails closed.

-- ---------------------------------------------------------------------------------------
-- ops.protected_categories
-- ---------------------------------------------------------------------------------------
create table ops.protected_categories (
  id uuid not null default app.uuid_v7(),
  category_key text not null,
  label_key text not null,
  description_key text not null,
  severity text not null,
  required_training_module_key text,
  clinical_signoff_ref text,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_protected_categories primary key (id),
  constraint uq_protected_categories__category_key unique (category_key),
  constraint ck_protected_categories__category_key check (category_key ~ '^[a-z][a-z0-9_]{2,63}$'),
  constraint ck_protected_categories__severity check (severity in ('moderate','high','severe')),
  constraint ck_protected_categories__status check (status in ('active','retired'))
);
comment on table ops.protected_categories is 'class:reference (changes are a DR WELFARE/category); scope:public labels, staff write; retention:reference. No category is seeded: the catalogue waits for clinical sign-off (D-54, 25 Q-25-10)';
create trigger protected_categories__set_audit_columns before insert or update on ops.protected_categories
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------
-- ops.protected_consents (append-only, retention-deletable; current state = latest row)
-- ---------------------------------------------------------------------------------------
create table ops.protected_consents (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  version_no int not null,
  action text not null,
  status text not null,
  categories text[] not null default '{}',
  personal_daily_cap_seconds int,
  personal_weekly_cap_seconds int,
  warn_before_each boolean not null default false,
  consent_document_version_id uuid not null,
  source_page_id text not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_protected_consents primary key (id),
  constraint uq_protected_consents__practitioner_id_version_no unique (practitioner_id, version_no),
  constraint ck_protected_consents__version_no check (version_no >= 1),
  constraint ck_protected_consents__action check (action in ('opt_in','update','step_away')),
  constraint ck_protected_consents__status check (status in ('opted_in','stepped_away')),
  constraint ck_protected_consents__status_matches_action check ((action = 'step_away') = (status = 'stepped_away')),
  constraint ck_protected_consents__categories check (status = 'opted_in' or cardinality(categories) = 0),
  constraint ck_protected_consents__opted_in_categories check (status = 'stepped_away' or cardinality(categories) >= 1),
  constraint ck_protected_consents__caps check ((personal_daily_cap_seconds is null or personal_daily_cap_seconds > 0)
    and (personal_weekly_cap_seconds is null or personal_weekly_cap_seconds > 0)),
  constraint ck_protected_consents__source_page_id check (source_page_id in ('E-56','E-04','M-05','W-08','W-01'))
);
create index ix_protected_consents__practitioner_id_version_no_desc on ops.protected_consents (practitioner_id, version_no desc);
comment on table ops.protected_consents is 'class:append_only_retention_deletable (insert-only; whole-row delete by app_retention with a receipt, 35 R-126); scope:practitioner-private + Welfare lead; retention:welfare';
create trigger protected_consents__append_only before update or delete on ops.protected_consents
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger protected_consents__no_truncate before truncate on ops.protected_consents
  for each statement execute function platform.forbid_mutation();

-- Effective default cap of a kind (daily | weekly) at an instant; null when the parameter is unset.
create function ops.c14_default_cap_seconds(p_kind text, p_at timestamptz)
returns int
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  select x.value into v from ops.get_commitment_parameter('C14.default_' || p_kind || '_exposure_cap_seconds', p_at) x;
  return (v::text)::int;
exception when others then
  return null;
end;
$$;

-- Versions are consecutive per practitioner; categories are active ones; personal caps never exceed the defaults
-- (25 §3.6: caps only lower).
create function ops.protected_consents_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last int;
  v_daily int := ops.c14_default_cap_seconds('daily', pg_catalog.now());
  v_weekly int := ops.c14_default_cap_seconds('weekly', pg_catalog.now());
begin
  select max(c.version_no) into v_last from ops.protected_consents c where c.practitioner_id = new.practitioner_id;
  if new.version_no <> coalesce(v_last, 0) + 1 then
    raise exception 'OPS.CONSENT_VERSION_GAP: expected version %', coalesce(v_last, 0) + 1 using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(new.categories) k(key)
              where not exists (select 1 from ops.protected_categories p where p.category_key = k.key and p.status = 'active')) then
    raise exception 'OPS.CATEGORY_NOT_ACTIVE: consent names an unknown or retired category' using errcode = 'P0001';
  end if;
  if (new.personal_daily_cap_seconds is not null and v_daily is not null and new.personal_daily_cap_seconds > v_daily)
     or (new.personal_weekly_cap_seconds is not null and v_weekly is not null and new.personal_weekly_cap_seconds > v_weekly) then
    raise exception 'OPS.CAP_OVERRIDE_ABOVE_DEFAULT: a personal cap is only ever lower than the C14 default' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger protected_consents__guard before insert on ops.protected_consents
  for each row execute function ops.protected_consents_guard();

create view ops.protected_consents_current with (security_invoker = true, security_barrier = true) as
  select distinct on (c.practitioner_id) c.id, c.practitioner_id, c.version_no, c.action, c.status, c.categories,
         c.personal_daily_cap_seconds, c.personal_weekly_cap_seconds, c.warn_before_each, c.recorded_at
    from ops.protected_consents c
   order by c.practitioner_id, c.version_no desc;

-- ---------------------------------------------------------------------------------------
-- ops.exposure_cap_overrides (engagement caps, only lower than the C14 default)
-- ---------------------------------------------------------------------------------------
create table ops.exposure_cap_overrides (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  engagement_id uuid not null,
  category_key text,
  daily_cap_seconds int,
  weekly_cap_seconds int,
  status text not null default 'proposed',
  effective_from timestamptz not null,
  rationale_sha256 char(64) not null,
  proposed_by uuid not null,
  approved_by uuid,
  dr_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_exposure_cap_overrides primary key (id),
  constraint uq_exposure_cap_overrides__lab_org_id__id unique (lab_org_id, id),
  constraint fk_exposure_cap_overrides__category_key foreign key (category_key) references ops.protected_categories (category_key),
  constraint ck_exposure_cap_overrides__caps check ((daily_cap_seconds is null or daily_cap_seconds > 0)
    and (weekly_cap_seconds is null or weekly_cap_seconds > 0) and (daily_cap_seconds is not null or weekly_cap_seconds is not null)),
  constraint ck_exposure_cap_overrides__status check (status in ('proposed','approved','rejected','superseded')),
  constraint ck_exposure_cap_overrides__rationale_sha256 check (rationale_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_exposure_cap_overrides__two_person check (approved_by is null or approved_by <> proposed_by),
  constraint ck_exposure_cap_overrides__approved check (status not in ('approved','superseded') or (approved_by is not null and dr_id is not null))
);
create index ix_exposure_cap_overrides__engagement on ops.exposure_cap_overrides (engagement_id, status, effective_from desc);
comment on table ops.exposure_cap_overrides is 'class:versioned_document (proposed -> approved | rejected; approved -> superseded); scope:staff, tenant-scoped; retention:tenant_content';
create trigger exposure_cap_overrides__set_audit_columns before insert or update on ops.exposure_cap_overrides
  for each row execute function platform.set_audit_columns();

-- OTS-9 (C14): an approved override is never above the C14 default effective at its start; with the default unset
-- it fails closed.
create function ops.exposure_cap_overrides_not_above_default()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_daily int;
  v_weekly int;
begin
  if tg_op = 'DELETE' then
    raise exception 'OPS.CAP_OVERRIDE_IMMUTABLE: overrides are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'UPDATE' then
    if old.status <> 'proposed' and (new.id, new.lab_org_id, new.engagement_id, new.category_key, new.daily_cap_seconds,
        new.weekly_cap_seconds, new.effective_from, new.rationale_sha256, new.proposed_by, new.approved_by, new.dr_id)
       is distinct from (old.id, old.lab_org_id, old.engagement_id, old.category_key, old.daily_cap_seconds,
        old.weekly_cap_seconds, old.effective_from, old.rationale_sha256, old.proposed_by, old.approved_by, old.dr_id) then
      raise exception 'OPS.CAP_OVERRIDE_IMMUTABLE: a decided override never changes' using errcode = 'restrict_violation';
    end if;
    if new.status <> old.status and (old.status, new.status) not in (('proposed','approved'), ('proposed','rejected'), ('approved','superseded')) then
      raise exception 'OPS.CAP_OVERRIDE_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
    end if;
  elsif new.status <> 'proposed' then
    raise exception 'OPS.CAP_OVERRIDE_TRANSITION_INVALID: an override starts proposed' using errcode = 'P0001';
  end if;
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status <> 'approved') then
    v_daily := ops.c14_default_cap_seconds('daily', new.effective_from);
    v_weekly := ops.c14_default_cap_seconds('weekly', new.effective_from);
    if (new.daily_cap_seconds is not null and (v_daily is null or new.daily_cap_seconds > v_daily))
       or (new.weekly_cap_seconds is not null and (v_weekly is null or new.weekly_cap_seconds > v_weekly)) then
      raise exception 'OPS.CAP_OVERRIDE_ABOVE_DEFAULT: an engagement cap is only ever lower than the C14 default' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger exposure_cap_overrides__not_above_default before insert or update or delete on ops.exposure_cap_overrides
  for each row execute function ops.exposure_cap_overrides_not_above_default();
create trigger exposure_cap_overrides__no_truncate before truncate on ops.exposure_cap_overrides
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- ops.exposure_session_entries (append-only, retention-deletable) and ops.exposure_counters (projection)
-- ---------------------------------------------------------------------------------------
create table ops.exposure_session_entries (
  id uuid not null default app.uuid_v7(),
  work_session_id uuid not null,
  practitioner_id uuid not null,
  lab_org_id uuid not null,
  engagement_id uuid not null,
  brief_id uuid,
  category_keys text[] not null,
  focused_seconds int not null,
  exposure_on date not null,
  corrects_entry_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_exposure_session_entries primary key (id),
  constraint uq_exposure_session_entries__lab_org_id__id unique (lab_org_id, id),
  constraint fk_exposure_session_entries__corrects_entry_id foreign key (corrects_entry_id) references ops.exposure_session_entries (id),
  constraint ck_exposure_session_entries__focused_seconds check (focused_seconds >= 0),
  constraint ck_exposure_session_entries__category_keys check (cardinality(category_keys) >= 1)
);
-- One original entry per work session; corrections are further rows (25 §4.6 item 4).
create unique index uq_exposure_session_entries__work_session_id on ops.exposure_session_entries (work_session_id) where corrects_entry_id is null;
create index ix_exposure_session_entries__practitioner_on on ops.exposure_session_entries (practitioner_id, exposure_on);
comment on table ops.exposure_session_entries is 'class:append_only_retention_deletable (35 R-126); scope:practitioner-private + Welfare lead, aggregates only to others; retention:welfare. exposure_on is the civil day in the practitioner''s time zone at session start';
create trigger exposure_session_entries__append_only before update or delete on ops.exposure_session_entries
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger exposure_session_entries__no_truncate before truncate on ops.exposure_session_entries
  for each statement execute function platform.forbid_mutation();

create table ops.exposure_counters (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  exposure_on date not null,
  exposure_seconds int not null,
  session_count int not null,
  cap_reached_daily_at timestamptz,
  cap_reached_weekly_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint pk_exposure_counters primary key (id),
  constraint uq_exposure_counters__practitioner_id_exposure_on unique (practitioner_id, exposure_on),
  constraint ck_exposure_counters__counts check (exposure_seconds >= 0 and session_count >= 0)
);
comment on table ops.exposure_counters is 'class:projection (rebuilt from exposure_session_entries by ops.reconcile_exposure); scope:practitioner-private + Welfare lead; retention:projection';

-- Effective exposure in seconds for one practitioner over [from, to] (corrected entries count once, by their
-- latest correction).
create function ops.exposure_seconds_between(p_practitioner_id uuid, p_from date, p_to date)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(e.focused_seconds), 0)::bigint
    from ops.exposure_session_entries e
   where e.practitioner_id = p_practitioner_id and e.exposure_on between p_from and p_to
     and not exists (select 1 from ops.exposure_session_entries c where c.corrects_entry_id = e.id)
$$;

-- ---------------------------------------------------------------------------------------
-- GetExposureAllowance (25 §4.6): allowed = opted in, categories consented, logged + in-flight estimate max within
-- the effective daily and weekly caps (min of the C14 default, the engagement override and the personal cap).
-- Fails closed: an unset C14 default raises OPS.PARAMETER_NOT_SET, so 15 refuses the reservation (X12).
-- ---------------------------------------------------------------------------------------
create function ops.get_exposure_allowance(p_practitioner_id uuid, p_engagement_id uuid, p_category_keys text[],
                                           p_in_flight_estimate_max_seconds int, p_local_day date default null,
                                           p_at timestamptz default now())
returns table (allowed boolean, reason text, remaining_daily_seconds bigint, remaining_weekly_seconds bigint, warn_before_each boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_consent ops.protected_consents;
  v_day date := coalesce(p_local_day, (p_at at time zone 'UTC')::date);
  v_week_start date := v_day - (extract(isodow from v_day)::int - 1);
  v_daily_default int;
  v_weekly_default int;
  v_daily bigint;
  v_weekly bigint;
  v_logged_day bigint;
  v_logged_week bigint;
  v_est int := greatest(coalesce(p_in_flight_estimate_max_seconds, 0), 0);
begin
  if not (app.is_system() or p_practitioner_id = app.practitioner_id() or app.staff_can('welfare_individual:read')) then
    raise exception 'OPS.FORBIDDEN: GetExposureAllowance is for the practitioner, the Welfare lead and system callers' using errcode = '42501';
  end if;
  select x.value::text::int into v_daily_default from ops.get_commitment_parameter('C14.default_daily_exposure_cap_seconds', p_at) x;
  select x.value::text::int into v_weekly_default from ops.get_commitment_parameter('C14.default_weekly_exposure_cap_seconds', p_at) x;
  select * into v_consent from ops.protected_consents c where c.practitioner_id = p_practitioner_id order by c.version_no desc limit 1;
  if v_consent.id is null or v_consent.status <> 'opted_in' then
    return query select false, 'not_opted_in'::text, 0::bigint, 0::bigint, false;
    return;
  end if;
  if not (coalesce(p_category_keys, '{}') <@ v_consent.categories) or cardinality(coalesce(p_category_keys, '{}')) = 0 then
    return query select false, 'category_not_consented'::text, 0::bigint, 0::bigint, v_consent.warn_before_each;
    return;
  end if;
  select least(v_daily_default, coalesce(min(o.daily_cap_seconds), v_daily_default)),
         least(v_weekly_default, coalesce(min(o.weekly_cap_seconds), v_weekly_default))
    into v_daily, v_weekly
    from ops.exposure_cap_overrides o
   where o.engagement_id = p_engagement_id and o.status = 'approved' and o.effective_from <= p_at
     and (o.category_key is null or o.category_key = any (p_category_keys));
  v_daily := least(v_daily, coalesce(v_consent.personal_daily_cap_seconds, v_daily));
  v_weekly := least(v_weekly, coalesce(v_consent.personal_weekly_cap_seconds, v_weekly));
  v_logged_day := ops.exposure_seconds_between(p_practitioner_id, v_day, v_day);
  v_logged_week := ops.exposure_seconds_between(p_practitioner_id, v_week_start, v_week_start + 6);
  return query select (v_logged_day + v_est <= v_daily and v_logged_week + v_est <= v_weekly),
                      case when v_logged_day + v_est > v_daily then 'daily_cap'
                           when v_logged_week + v_est > v_weekly then 'weekly_cap' else 'ok' end,
                      greatest(v_daily - v_logged_day, 0), greatest(v_weekly - v_logged_week, 0), v_consent.warn_before_each;
end;
$$;
comment on function ops.get_exposure_allowance(uuid, uuid, text[], int, date, timestamptz) is 'ops.GetExposureAllowance (25 §4.6, C14, X12): fails closed when a C14 default cap is unset.';

-- Aggregates for anyone but the Welfare lead, suppressed below ops.welfare_small_n (default 5, 00 §4).
create function ops.exposure_by_project(p_lab_org_id uuid, p_small_n int default 5)
returns table (engagement_id uuid, practitioner_count bigint, exposure_seconds bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select e.engagement_id, count(distinct e.practitioner_id), sum(e.focused_seconds)::bigint
    from ops.exposure_session_entries e
   where e.lab_org_id = p_lab_org_id
     and (app.is_system() or app.staff_can('welfare:read', p_lab_org_id))
   group by e.engagement_id
  having count(distinct e.practitioner_id) >= greatest(coalesce(p_small_n, 5), 5)
$$;

-- ---------------------------------------------------------------------------------------
-- ops.welfare_requests and ops.counselling_referrals
-- ---------------------------------------------------------------------------------------
create table ops.welfare_requests (
  id uuid not null default app.uuid_v7(),
  ref text not null,
  practitioner_id uuid not null,
  kind text not null,
  source_page_id text not null,
  problem_report_id uuid,
  brief_id uuid,
  lab_org_id uuid,
  message_text text,
  status text not null default 'open',
  sla_clock_id uuid not null,
  acknowledged_by uuid,
  acknowledged_at timestamptz,
  closed_at timestamptz,
  close_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_welfare_requests primary key (id),
  constraint uq_welfare_requests__lab_org_id__id unique (lab_org_id, id),
  constraint uq_welfare_requests__ref unique (ref),
  constraint ck_welfare_requests__ref check (ref ~ '^WF-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_welfare_requests__kind check (kind in ('step_away','counselling','harmful_content_report','talk_to_someone')),
  constraint ck_welfare_requests__source_page_id check (source_page_id in ('E-56','W-08','E-53','W-01')),
  constraint ck_welfare_requests__message_text check (message_text is null or char_length(message_text) <= 2000),
  constraint ck_welfare_requests__status check (status in ('open','acknowledged','referred','closed')),
  constraint ck_welfare_requests__acknowledged check (status in ('open') or status = 'closed' or (acknowledged_by is not null and acknowledged_at is not null)),
  constraint ck_welfare_requests__closed check ((status = 'closed') = (closed_at is not null) and (closed_at is null) = (close_reason is null)),
  constraint ck_welfare_requests__close_reason check (close_reason is null or close_reason in ('resolved','practitioner_declined','no_response','referred_elsewhere'))
);
create index ix_welfare_requests__status_created_at on ops.welfare_requests (status, created_at);
create index ix_welfare_requests__practitioner_id on ops.welfare_requests (practitioner_id);
comment on table ops.welfare_requests is 'class:mutable; scope:practitioner-own + Welfare lead only (never delivery leads, D-54); retention:welfare. message_text is redacted to null by retention';
create trigger welfare_requests__set_audit_columns before insert or update on ops.welfare_requests
  for each row execute function platform.set_audit_columns();

create function ops.welfare_requests_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if app.calling_role() = 'app_retention' then
      return old;
    end if;
    raise exception 'OPS.WELFARE_IMMUTABLE: welfare requests are deleted only by retention' using errcode = 'restrict_violation';
  end if;
  if (new.id, new.ref, new.practitioner_id, new.kind, new.source_page_id, new.problem_report_id, new.brief_id, new.lab_org_id, new.sla_clock_id)
     is distinct from (old.id, old.ref, old.practitioner_id, old.kind, old.source_page_id, old.problem_report_id, old.brief_id, old.lab_org_id, old.sla_clock_id)
     or (new.message_text is distinct from old.message_text and new.message_text is not null) then
    raise exception 'OPS.WELFARE_IMMUTABLE: the facts of a welfare request never change' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('open','acknowledged'), ('acknowledged','referred'),
       ('acknowledged','closed'), ('referred','closed'), ('open','closed')) then
    raise exception 'OPS.WELFARE_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger welfare_requests__guard before update or delete on ops.welfare_requests
  for each row execute function ops.welfare_requests_guard();
create trigger welfare_requests__no_truncate before truncate on ops.welfare_requests
  for each statement execute function platform.forbid_mutation();

create table ops.counselling_referrals (
  id uuid not null default app.uuid_v7(),
  welfare_request_id uuid not null,
  practitioner_id uuid not null,
  provider_key text not null,
  attendance_attested_at timestamptz,
  mode text not null,
  sessions_offered int not null,
  provider_reference_enc bytea,
  status text not null,
  referred_by uuid not null,
  referred_at timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_counselling_referrals primary key (id),
  constraint fk_counselling_referrals__welfare_request_id foreign key (welfare_request_id) references ops.welfare_requests (id),
  constraint ck_counselling_referrals__provider_key check (provider_key ~ '^[a-z][a-z0-9_]{1,40}$'),
  constraint ck_counselling_referrals__mode check (mode in ('provider_portal','manual')),
  constraint ck_counselling_referrals__sessions_offered check (sessions_offered >= 0),
  constraint ck_counselling_referrals__status check (status in ('referred','declined_by_practitioner','provider_unavailable')),
  constraint ck_counselling_referrals__attested check (attendance_attested_at is null or status = 'referred')
);
create index ix_counselling_referrals__practitioner_id on ops.counselling_referrals (practitioner_id);
comment on table ops.counselling_referrals is 'class:mutable; scope:practitioner-own + Welfare lead; that a referral was made, never what was discussed; retention:welfare';
create trigger counselling_referrals__set_audit_columns before insert or update on ops.counselling_referrals
  for each row execute function platform.set_audit_columns();

create function ops.counselling_referrals_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if app.calling_role() = 'app_retention' then
      return old;
    end if;
    raise exception 'OPS.WELFARE_IMMUTABLE: referrals are deleted only by retention' using errcode = 'restrict_violation';
  end if;
  if (new.id, new.welfare_request_id, new.practitioner_id, new.referred_by, new.referred_at)
     is distinct from (old.id, old.welfare_request_id, old.practitioner_id, old.referred_by, old.referred_at) then
    raise exception 'OPS.WELFARE_IMMUTABLE: the facts of a referral never change' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('provider_unavailable','referred'), ('referred','declined_by_practitioner')) then
    raise exception 'OPS.WELFARE_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger counselling_referrals__guard before update or delete on ops.counselling_referrals
  for each row execute function ops.counselling_referrals_guard();
create trigger counselling_referrals__no_truncate before truncate on ops.counselling_referrals
  for each statement execute function platform.forbid_mutation();

create table ops.no_penalty_audits (
  id uuid not null default app.uuid_v7(),
  period_start_on date not null,
  period_end_on date not null,
  method_version int not null,
  stepped_away_n int not null,
  comparison_n int not null,
  result text not null,
  metrics jsonb not null,
  report_file_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_no_penalty_audits primary key (id),
  constraint uq_no_penalty_audits__period_method unique (period_start_on, period_end_on, method_version),
  constraint ck_no_penalty_audits__period check (period_end_on >= period_start_on),
  constraint ck_no_penalty_audits__method_version check (method_version >= 1),
  constraint ck_no_penalty_audits__n check (stepped_away_n >= 0 and comparison_n >= 0),
  constraint ck_no_penalty_audits__result check (result in ('no_difference','difference_found','insufficient_n')),
  constraint ck_no_penalty_audits__metrics check (jsonb_typeof(metrics) = 'object')
);
comment on table ops.no_penalty_audits is 'class:append_only; scope:Welfare lead, T&S lead, C14 owner; aggregates only; retention:permanent';
create trigger no_penalty_audits__append_only before update or delete on ops.no_penalty_audits
  for each row execute function platform.forbid_mutation();
create trigger no_penalty_audits__no_truncate before truncate on ops.no_penalty_audits
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- PII classification
-- ---------------------------------------------------------------------------------------
select platform.tag_columns('ops.protected_consents', 'internal', '{"practitioner_id":"pii:indirect","categories":"pii:sensitive","personal_daily_cap_seconds":"pii:sensitive","personal_weekly_cap_seconds":"pii:sensitive","recorded_by":"pii:indirect"}');
select platform.tag_columns('ops.exposure_cap_overrides', 'internal', '{"lab_org_id":"tenant:confidential","proposed_by":"pii:indirect","approved_by":"pii:indirect"}');
select platform.tag_columns('ops.exposure_session_entries', 'internal', '{"practitioner_id":"pii:indirect","category_keys":"pii:sensitive","focused_seconds":"pii:sensitive","lab_org_id":"tenant:confidential"}');
select platform.tag_columns('ops.exposure_counters', 'internal', '{"practitioner_id":"pii:indirect","exposure_seconds":"pii:sensitive"}');
select platform.tag_columns('ops.welfare_requests', 'internal', '{"practitioner_id":"pii:indirect","message_text":"pii:sensitive","kind":"pii:sensitive","lab_org_id":"tenant:confidential","acknowledged_by":"pii:indirect"}');
select platform.tag_columns('ops.counselling_referrals', 'internal', '{"practitioner_id":"pii:indirect","provider_reference_enc":"pii:sensitive","referred_by":"pii:indirect"}');

-- ---------------------------------------------------------------------------------------
-- RLS (25 §6.2; OTS-11: individual welfare data only for the practitioner and the Welfare lead)
-- ---------------------------------------------------------------------------------------
do $rls$
declare t text;
begin
  foreach t in array array['protected_categories','protected_consents','exposure_cap_overrides','exposure_session_entries',
    'exposure_counters','welfare_requests','counselling_referrals','no_penalty_audits'] loop
    execute format('alter table ops.%I enable row level security', t);
    execute format('alter table ops.%I force row level security', t);
    execute format('create policy %I on ops.%I for select to app_system using (true)', t || '__select__system', t);
    execute format('create policy %I on ops.%I for select to writer_ops using (true)', t || '__select__writer', t);
    execute format('create policy %I on ops.%I for select to ops_owner using (true)', t || '__select__kernel', t);
  end loop;
end
$rls$;

create policy protected_categories__select__public on ops.protected_categories
  for select to anon, authenticated using (status = 'active');
create policy protected_categories__insert__writer on ops.protected_categories for insert to writer_ops with check (true);
create policy protected_categories__update__writer on ops.protected_categories for update to writer_ops using (true) with check (true);

create policy protected_consents__select__owner on ops.protected_consents
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy protected_consents__select__welfare on ops.protected_consents
  for select to authenticated using ((select app.staff_can('welfare_individual:read')));
create policy protected_consents__insert__writer on ops.protected_consents for insert to writer_ops with check (true);
create policy protected_consents__select__retention on ops.protected_consents for select to app_retention using (true);
create policy protected_consents__delete__retention on ops.protected_consents for delete to app_retention using (true);

create policy exposure_cap_overrides__select__staff on ops.exposure_cap_overrides
  for select to authenticated using ((select app.staff_can('welfare:read', lab_org_id)));
create policy exposure_cap_overrides__insert__writer on ops.exposure_cap_overrides for insert to writer_ops with check (true);
create policy exposure_cap_overrides__update__writer on ops.exposure_cap_overrides for update to writer_ops using (true) with check (true);

create policy exposure_session_entries__select__owner on ops.exposure_session_entries
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy exposure_session_entries__select__welfare on ops.exposure_session_entries
  for select to authenticated using ((select app.staff_can('welfare_individual:read')));
create policy exposure_session_entries__insert__writer on ops.exposure_session_entries for insert to writer_ops with check (true);
create policy exposure_session_entries__select__retention on ops.exposure_session_entries for select to app_retention using (true);
create policy exposure_session_entries__delete__retention on ops.exposure_session_entries for delete to app_retention using (true);

create policy exposure_counters__select__owner on ops.exposure_counters
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy exposure_counters__select__welfare on ops.exposure_counters
  for select to authenticated using ((select app.staff_can('welfare_individual:read')));
create policy exposure_counters__all__writer on ops.exposure_counters for all to writer_ops using (true) with check (true);

create policy welfare_requests__select__owner on ops.welfare_requests
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy welfare_requests__select__welfare on ops.welfare_requests
  for select to authenticated using ((select app.staff_can('welfare_individual:read')));
create policy welfare_requests__insert__writer on ops.welfare_requests for insert to writer_ops with check (true);
create policy welfare_requests__update__writer on ops.welfare_requests for update to writer_ops using (true) with check (true);
create policy welfare_requests__select__retention on ops.welfare_requests for select to app_retention using (true);
create policy welfare_requests__update__retention on ops.welfare_requests for update to app_retention using (true) with check (message_text is null);
create policy welfare_requests__delete__retention on ops.welfare_requests for delete to app_retention using (true);

create policy counselling_referrals__select__owner on ops.counselling_referrals
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy counselling_referrals__select__welfare on ops.counselling_referrals
  for select to authenticated using ((select app.staff_can('welfare_individual:read')));
create policy counselling_referrals__insert__writer on ops.counselling_referrals for insert to writer_ops with check (true);
create policy counselling_referrals__update__writer on ops.counselling_referrals for update to writer_ops using (true) with check (true);
create policy counselling_referrals__select__retention on ops.counselling_referrals for select to app_retention using (true);
create policy counselling_referrals__delete__retention on ops.counselling_referrals for delete to app_retention using (true);

create policy no_penalty_audits__select__staff on ops.no_penalty_audits
  for select to authenticated using ((select app.staff_can('welfare:read')));
create policy no_penalty_audits__insert__writer on ops.no_penalty_audits for insert to writer_ops with check (true);

-- ---------------------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------------------
revoke all on ops.protected_categories, ops.protected_consents, ops.protected_consents_current, ops.exposure_cap_overrides,
  ops.exposure_session_entries, ops.exposure_counters, ops.welfare_requests, ops.counselling_referrals, ops.no_penalty_audits
  from public, anon, authenticated, app_system, app_retention;
grant select on ops.protected_categories to anon;
grant select on ops.protected_categories, ops.protected_consents, ops.protected_consents_current, ops.exposure_cap_overrides,
  ops.exposure_session_entries, ops.exposure_counters, ops.welfare_requests, ops.counselling_referrals, ops.no_penalty_audits
  to authenticated, app_system, writer_ops;
grant insert on ops.protected_consents, ops.exposure_session_entries, ops.no_penalty_audits to writer_ops;
grant insert, update on ops.protected_categories, ops.exposure_cap_overrides, ops.welfare_requests, ops.counselling_referrals,
  ops.exposure_counters to writer_ops;
grant delete, truncate on ops.exposure_counters to writer_ops;
grant select, delete on ops.protected_consents, ops.exposure_session_entries, ops.counselling_referrals to app_retention;
grant select, update (message_text), delete on ops.welfare_requests to app_retention;

select platform.apply_schema_ownership('ops');

revoke all on function ops.c14_default_cap_seconds(text, timestamptz) from public;
revoke all on function ops.protected_consents_guard() from public;
revoke all on function ops.exposure_cap_overrides_not_above_default() from public;
revoke all on function ops.exposure_seconds_between(uuid, date, date) from public;
revoke all on function ops.get_exposure_allowance(uuid, uuid, text[], int, date, timestamptz) from public;
revoke all on function ops.exposure_by_project(uuid, int) from public;
revoke all on function ops.welfare_requests_guard() from public;
revoke all on function ops.counselling_referrals_guard() from public;
-- 15 calls GetExposureAllowance through the query registry (as the practitioner or app_system), never as a writer role.
grant execute on function ops.get_exposure_allowance(uuid, uuid, text[], int, date, timestamptz) to authenticated, app_system, writer_ops;
grant execute on function ops.exposure_by_project(uuid, int) to authenticated, app_system, writer_ops;
