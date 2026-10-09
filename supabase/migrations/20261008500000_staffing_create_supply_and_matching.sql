-- module: staffing
-- class: expand
-- forward-fix: tables are never dropped; a faulty rule is replaced by a later expand migration (new trigger function version, new constraint validated later), and ledger rows are corrected only by new rows.
--
-- Module 14 (Panels, Matching & Staffing), part 1 of 4: supply and matching. Final shape per 14 §2.2 with the
-- `35` overlays applied in the document (R-007, R-008, R-021, R-059, R-098, R-121, R-126, R-129) and the
-- integration round 2 notes (B3, B9 prefixes). Tables: panels, panel_memberships, intake_settings,
-- demand_forecasts, expected_wait_publications, waitlist_subscriptions, waitlist_notifications, panel_specs,
-- panel_spec_requirements, panel_spec_composition_targets, matching_policy_versions, candidate_features,
-- match_runs, match_candidates.
--
-- Cross-module references (profile.fields, profile.practitioners, labs.projects, labs.engagements, vetting
-- decisions, standing DRs) are plain uuid columns validated by the owner's query at command time (00 §4, R-021).
-- The only kernel foreign key is waitlist_subscriptions.country_code → platform.countries(code) (14 §2.2).
--
-- SQL-level guarantees in this file (14 §1.3, §10.1):
--   X9 / I-3   panels: intake `open` only with a current forecast and places_remaining > 0 (check);
--              staffing.claim_panel_place() decrements under a row lock and flips intake to waitlist_only at 0.
--   I-4        published expected wait never earlier than computed (checks on panels and publications).
--   C20 / X10  no lab policy on match_runs or match_candidates; panel specs are the only tenant-readable rows.
--   I-19       memberships become inactive only for practitioner_left, account_closed or panel_retired.
--   I-13       a matching policy names only gates G1–G13 and tiers T2–T7 (14 §4.5.3–§4.5.4).

-- ---------------------------------------------------------------------------------------------------------
-- Shared trigger functions
-- ---------------------------------------------------------------------------------------------------------

-- Audit columns of versioned documents and their children (00 §6: version_no + status, never lock_version).
create function staffing.set_document_audit_columns()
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
-- staffing.panels
-- ---------------------------------------------------------------------------------------------------------
create table staffing.panels (
  id uuid not null default app.uuid_v7(),
  field_id uuid not null,
  parent_panel_id uuid,
  slug text not null,
  display_name_key text not null,
  intake_status text not null default 'waitlist_only',
  places_remaining int not null default 0,
  current_intake_setting_id uuid,
  forecast_status text not null default 'none',
  forecast_as_of timestamptz,
  computed_expected_on date,
  published_expected_on date,
  published_expected_as_of timestamptz,
  is_listed boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_panels primary key (id),
  constraint uq_panels__slug unique (slug),
  constraint uq_panels__field_id unique (field_id),
  constraint fk_panels__parent_panel_id foreign key (parent_panel_id) references staffing.panels (id),
  constraint ck_panels__slug check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 120),
  constraint ck_panels__display_name_key check (char_length(display_name_key) between 1 and 200),
  constraint ck_panels__intake_status check (intake_status in ('open','waitlist_only','closed')),
  constraint ck_panels__places_remaining check (places_remaining >= 0),
  constraint ck_panels__forecast_status check (forecast_status in ('current','stale','none')),
  -- X9 (C7, AP11): no current forecast means waitlist only; an open intake always has a place left.
  constraint ck_panels__open_requires_forecast check (intake_status <> 'open' or forecast_status = 'current'),
  constraint ck_panels__open_requires_places check (intake_status <> 'open' or places_remaining > 0),
  -- I-4 (C7): the published wait is never shorter than the computed wait.
  constraint ck_panels__published_wait check (published_expected_on is null or computed_expected_on is null
                                              or published_expected_on >= computed_expected_on),
  constraint ck_panels__forecast_as_of check (forecast_status = 'none' or forecast_as_of is not null),
  constraint ck_panels__not_own_parent check (parent_panel_id is distinct from id)
);
create index ix_panels__intake_status on staffing.panels (intake_status);
comment on table staffing.panels is 'Field panel and its Work-First Intake state (14 §2.2). class:mutable; scope:public columns + staff; retention:permanent';
create trigger panels__set_audit_columns before insert or update on staffing.panels
  for each row execute function platform.set_audit_columns();

-- Atomic capacity (14 §4.1, X9, I-3): takes one place under a row lock; returns false (the caller waitlists)
-- when the intake is not open or no place is left; the last place flips the intake to waitlist_only in the
-- same statement, so two concurrent admits can never both take it. Invoker rights (writer_staffing).
create function staffing.claim_panel_place(p_panel_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_remaining int;
begin
  update staffing.panels p
     set places_remaining = p.places_remaining - 1,
         intake_status = case when p.places_remaining - 1 = 0 then 'waitlist_only' else p.intake_status end
   where p.id = p_panel_id
     and p.intake_status = 'open'
     and p.places_remaining > 0
  returning p.places_remaining into v_remaining;
  return found;
end;
$$;
comment on function staffing.claim_panel_place(uuid) is 'AdmitToPanel capacity step (14 §4.1): one place under a row lock; false means waitlist (X9).';

-- ---------------------------------------------------------------------------------------------------------
-- staffing.panel_memberships
-- ---------------------------------------------------------------------------------------------------------
create table staffing.panel_memberships (
  id uuid not null default app.uuid_v7(),
  panel_id uuid not null,
  practitioner_id uuid not null,
  status text not null,
  vetting_decision_id uuid not null,
  application_id uuid not null,
  waitlisted_at timestamptz,
  waitlist_position int,
  waitlist_sub_field_ids uuid[] not null default '{}',
  expected_admission_on date,
  expected_admission_notified_on date,
  admitted_at timestamptz,
  inactive_reason text,
  decision_record_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_panel_memberships primary key (id),
  constraint fk_panel_memberships__panel_id foreign key (panel_id) references staffing.panels (id),
  constraint uq_panel_memberships__panel_practitioner unique (panel_id, practitioner_id),
  constraint ck_panel_memberships__status check (status in ('admitted','waitlisted','inactive')),
  constraint ck_panel_memberships__waitlist_position check (waitlist_position is null or waitlist_position > 0),
  constraint ck_panel_memberships__waitlisted check (status <> 'waitlisted' or waitlisted_at is not null),
  constraint ck_panel_memberships__admitted check (status <> 'admitted' or admitted_at is not null),
  -- I-19 (C4): never a staff removal; a removal is an 18 restriction.
  constraint ck_panel_memberships__inactive_reason check (inactive_reason in ('practitioner_left','account_closed','panel_retired')),
  constraint ck_panel_memberships__inactive check ((status = 'inactive') = (inactive_reason is not null))
);
create index ix_panel_memberships__practitioner on staffing.panel_memberships (practitioner_id);
create index ix_panel_memberships__waitlist on staffing.panel_memberships (panel_id, waitlist_position) where status = 'waitlisted';
comment on table staffing.panel_memberships is 'Practitioner x panel (14 §2.2); created only from a human vetting decision or a waitlist promotion. class:mutable; scope:owner + staff; retention:account_core';
create trigger panel_memberships__set_audit_columns before insert or update on staffing.panel_memberships
  for each row execute function platform.set_audit_columns();

-- §3.2 transitions; panel, practitioner and source decision never change.
create function staffing.panel_memberships_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.panel_id, new.practitioner_id) is distinct from (old.panel_id, old.practitioner_id) then
    raise exception 'STAFFING.MEMBERSHIP_IMMUTABLE: panel and practitioner never change' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in
     (('waitlisted','admitted'), ('waitlisted','inactive'), ('admitted','inactive'),
      ('inactive','admitted'), ('inactive','waitlisted')) then
    raise exception 'STAFFING.INVALID_TRANSITION: membership % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger panel_memberships__guard before update on staffing.panel_memberships
  for each row execute function staffing.panel_memberships_guard();

-- ---------------------------------------------------------------------------------------------------------
-- staffing.intake_settings (append-only)
-- ---------------------------------------------------------------------------------------------------------
create table staffing.intake_settings (
  id uuid not null default app.uuid_v7(),
  panel_id uuid not null,
  version_no int not null,
  intake_status text not null,
  places_recommended int not null,
  places_set int not null,
  above_recommendation boolean generated always as (places_set > places_recommended) stored,
  idle_practitioners_n int not null,
  idle_override_reason text,
  waitlist_order_rule text not null,
  forecast_id_basis uuid,
  reason_sha256 char(64) not null,
  actor_id uuid not null,
  second_approver_id uuid,
  decision_record_id uuid not null,
  effective_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_intake_settings primary key (id),
  constraint fk_intake_settings__panel_id foreign key (panel_id) references staffing.panels (id),
  constraint uq_intake_settings__panel_version unique (panel_id, version_no),
  constraint ck_intake_settings__version_no check (version_no >= 1),
  constraint ck_intake_settings__intake_status check (intake_status in ('open','waitlist_only','closed')),
  constraint ck_intake_settings__places_recommended check (places_recommended >= 0),
  constraint ck_intake_settings__places_set check (places_set >= 0 and (intake_status = 'open' or places_set = 0)),
  constraint ck_intake_settings__idle_n check (idle_practitioners_n >= 0),
  constraint ck_intake_settings__idle_override_reason check (idle_override_reason is null or char_length(idle_override_reason) between 20 and 1000),
  -- A-05 §3: opening places while admitted practitioners are idle needs a stated reason.
  constraint ck_intake_settings__idle_override check (not (intake_status = 'open' and places_set > 0 and idle_practitioners_n > 0)
                                                       or idle_override_reason is not null),
  constraint ck_intake_settings__waitlist_order_rule check (waitlist_order_rule in ('first_come','sub_field_need')),
  constraint ck_intake_settings__reason_sha256 check (reason_sha256 ~ '^[0-9a-f]{64}$'),
  -- Two-person rule above the recommendation (Ops §0.5).
  constraint ck_intake_settings__second_approver check (second_approver_id is distinct from actor_id
                                                         and (places_set <= places_recommended or second_approver_id is not null))
);
comment on table staffing.intake_settings is 'Versioned intake decision per panel, DR INTAKE/set (14 §2.2). class:append_only; scope:staff; retention:permanent';
create trigger intake_settings__append_only before update or delete on staffing.intake_settings
  for each row execute function platform.forbid_mutation();
create trigger intake_settings__no_truncate before truncate on staffing.intake_settings
  for each statement execute function platform.forbid_mutation();

alter table staffing.panels
  add constraint fk_panels__current_intake_setting_id foreign key (current_intake_setting_id) references staffing.intake_settings (id);

-- ---------------------------------------------------------------------------------------------------------
-- staffing.demand_forecasts (insert-only; actual_worked_seconds written once)
-- ---------------------------------------------------------------------------------------------------------
create table staffing.demand_forecasts (
  id uuid not null default app.uuid_v7(),
  forecast_run_id uuid not null,
  panel_id uuid not null,
  week_on date not null,
  horizon_week smallint not null,
  signed_sow_seconds bigint not null,
  pipeline_weighted_seconds bigint not null,
  capacity_seconds bigint not null,
  availability_factor_bps int not null,
  median_weekly_seconds_per_active int not null,
  new_places_forecast int not null,
  method_version text not null,
  actual_worked_seconds bigint,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_demand_forecasts primary key (id),
  constraint fk_demand_forecasts__panel_id foreign key (panel_id) references staffing.panels (id),
  constraint uq_demand_forecasts__run_panel_week unique (forecast_run_id, panel_id, week_on),
  constraint ck_demand_forecasts__week_on check (extract(isodow from week_on) = 1),
  constraint ck_demand_forecasts__horizon_week check (horizon_week between 1 and 26),
  constraint ck_demand_forecasts__seconds check (signed_sow_seconds >= 0 and pipeline_weighted_seconds >= 0 and capacity_seconds >= 0),
  constraint ck_demand_forecasts__availability_factor_bps check (availability_factor_bps between 0 and 10000),
  constraint ck_demand_forecasts__median check (median_weekly_seconds_per_active > 0),
  constraint ck_demand_forecasts__new_places check (new_places_forecast >= 0),
  constraint ck_demand_forecasts__method_version check (method_version ~ '^[a-z]+-[0-9]+(\.[0-9]+)*$'),
  constraint ck_demand_forecasts__actual check (actual_worked_seconds is null or actual_worked_seconds >= 0)
);
create index ix_demand_forecasts__panel_week on staffing.demand_forecasts (panel_id, week_on);
-- Not `class:append_only` for the catalogue: one column is written once after insert (14 §2.2), which the
-- generic append-only checks (no UPDATE policy for any role) cannot express. The write-once trigger below and
-- staffing/demand_forecasts.test.sql prove the narrower rule.
comment on table staffing.demand_forecasts is 'Forecast rows per panel x ISO week x run (14 §2.2, wfi-1.0). class:write_once (insert-only; actual_worked_seconds set once by staffing.record_forecast_actual); scope:staff; retention:staffing_forecast';

create function staffing.demand_forecasts_write_once()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
     and current_user = 'staffing_owner'
     and old.actual_worked_seconds is null and new.actual_worked_seconds is not null
     and (pg_catalog.to_jsonb(new) - 'actual_worked_seconds') = (pg_catalog.to_jsonb(old) - 'actual_worked_seconds') then
    return new;
  end if;
  raise exception 'APPEND_ONLY_VIOLATION: % on staffing.demand_forecasts is not allowed', tg_op
    using errcode = 'restrict_violation', hint = 'Forecasts are reproducible; only actual_worked_seconds is written once (14 §2.2).';
end;
$$;
create trigger demand_forecasts__write_once before update or delete on staffing.demand_forecasts
  for each row execute function staffing.demand_forecasts_write_once();
create trigger demand_forecasts__no_truncate before truncate on staffing.demand_forecasts
  for each statement execute function platform.forbid_mutation();

-- staffing.close_forecast_weeks writes the realised hours once per closed week (14 §4.2 accuracy).
create function staffing.record_forecast_actual(p_forecast_id uuid, p_actual_worked_seconds bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_actual_worked_seconds is null or p_actual_worked_seconds < 0 then
    raise exception 'STAFFING.INVALID_ACTUAL: actual worked seconds must be >= 0' using errcode = 'P0001';
  end if;
  update staffing.demand_forecasts f set actual_worked_seconds = p_actual_worked_seconds
   where f.id = p_forecast_id and f.actual_worked_seconds is null;
  if not found then
    raise exception 'STAFFING.ACTUAL_ALREADY_RECORDED: forecast % missing or already closed', p_forecast_id using errcode = 'P0001';
  end if;
end;
$$;
comment on function staffing.record_forecast_actual(uuid, bigint) is 'demand_forecasts__actual_once (14 §2.2): the only write after insert, once per row.';

-- ---------------------------------------------------------------------------------------------------------
-- staffing.expected_wait_publications (append-only)
-- ---------------------------------------------------------------------------------------------------------
create table staffing.expected_wait_publications (
  id uuid not null default app.uuid_v7(),
  panel_id uuid not null,
  computed_expected_on date,
  published_expected_on date,
  horizon_weeks smallint not null,
  reason_sha256 char(64),
  actor_kind text not null,
  decision_record_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_expected_wait_publications primary key (id),
  constraint fk_expected_wait_publications__panel_id foreign key (panel_id) references staffing.panels (id),
  -- I-4 (C7)
  constraint ck_expected_wait_publications__never_shorter check (published_expected_on is null or computed_expected_on is null
                                                                  or published_expected_on >= computed_expected_on),
  constraint ck_expected_wait_publications__horizon_weeks check (horizon_weeks between 1 and 26),
  constraint ck_expected_wait_publications__reason_sha256 check (reason_sha256 is null or reason_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_expected_wait_publications__reason check (published_expected_on is not distinct from computed_expected_on
                                                           or reason_sha256 is not null),
  constraint ck_expected_wait_publications__actor_kind check (actor_kind in ('staff','system')),
  -- DR INTAKE/publish_wait when staff lengthen the published wait (14 §5.1).
  constraint ck_expected_wait_publications__staff_dr check (actor_kind <> 'staff'
                                                            or published_expected_on is not distinct from computed_expected_on
                                                            or decision_record_id is not null)
);
create index ix_expected_wait_publications__panel on staffing.expected_wait_publications (panel_id, recorded_at desc);
comment on table staffing.expected_wait_publications is 'Every published expected wait, LG-WAIT (14 §2.2). class:append_only; scope:public values, staff reason; retention:staffing_forecast';
create trigger expected_wait_publications__append_only before update or delete on staffing.expected_wait_publications
  for each row execute function platform.forbid_mutation();
create trigger expected_wait_publications__no_truncate before truncate on staffing.expected_wait_publications
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- staffing.waitlist_subscriptions (M-19 "Notify me")
-- ---------------------------------------------------------------------------------------------------------
create table staffing.waitlist_subscriptions (
  id uuid not null default app.uuid_v7(),
  panel_id uuid,
  field_free_text text,
  sub_field_ids uuid[] not null default '{}',
  email text,
  email_hmac char(64) not null,
  country_code char(2) not null,
  weekly_hours_band text,
  consent_opening_alerts boolean not null default false,
  consent_updates boolean not null default false,
  consent_text_version text not null,
  status text not null default 'pending_confirmation',
  confirm_token_sha256 char(64),
  confirm_expires_at timestamptz,
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  converted_practitioner_id uuid,
  source_page_id text not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_waitlist_subscriptions primary key (id),
  constraint fk_waitlist_subscriptions__panel_id foreign key (panel_id) references staffing.panels (id),
  constraint fk_waitlist_subscriptions__country_code foreign key (country_code) references platform.countries (code),
  constraint ck_waitlist_subscriptions__target check (panel_id is not null or field_free_text is not null),
  constraint ck_waitlist_subscriptions__field_free_text check (field_free_text is null or char_length(field_free_text) between 1 and 200),
  constraint ck_waitlist_subscriptions__email check (email is null or char_length(email) between 3 and 320),
  -- 14 §3.4: after unsubscribe the email is kept only as its HMAC (for suppression until retention end).
  constraint ck_waitlist_subscriptions__email_kept check ((status = 'unsubscribed') = (email is null)),
  constraint ck_waitlist_subscriptions__email_hmac check (email_hmac ~ '^[0-9a-f]{64}$'),
  constraint ck_waitlist_subscriptions__weekly_hours_band check (weekly_hours_band in ('lt_10','10_20','gt_20')),
  constraint ck_waitlist_subscriptions__consent check (consent_opening_alerts),
  constraint ck_waitlist_subscriptions__consent_text_version check (char_length(consent_text_version) between 1 and 64),
  constraint ck_waitlist_subscriptions__status check (status in ('pending_confirmation','confirmed','unsubscribed','suppressed')),
  constraint ck_waitlist_subscriptions__token check (confirm_token_sha256 is null or confirm_token_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_waitlist_subscriptions__pending check (status <> 'pending_confirmation'
                                                       or (confirm_token_sha256 is not null and confirm_expires_at is not null)),
  constraint ck_waitlist_subscriptions__confirmed check (status not in ('confirmed','suppressed') or confirmed_at is not null),
  constraint ck_waitlist_subscriptions__unsubscribed check (status <> 'unsubscribed' or unsubscribed_at is not null),
  constraint ck_waitlist_subscriptions__source_page_id check (source_page_id in ('M-19','M-03','M-04','M-05','M-13'))
);
create unique index uq_waitlist_subscriptions__panel_email on staffing.waitlist_subscriptions (panel_id, email_hmac)
  where status in ('pending_confirmation','confirmed');
create index ix_waitlist_subscriptions__panel_country on staffing.waitlist_subscriptions (panel_id, country_code)
  where status = 'confirmed';
create index ix_waitlist_subscriptions__email_hmac on staffing.waitlist_subscriptions (email_hmac);
comment on table staffing.waitlist_subscriptions is 'Pre-account waitlist with double opt-in (14 §2.2, M-19). class:mutable; scope:staff masked, subscriber via token; retention:subscriber_contact';
create trigger waitlist_subscriptions__set_audit_columns before insert or update on staffing.waitlist_subscriptions
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- staffing.waitlist_notifications (append-only, deleted whole with the subscription at retention end)
-- ---------------------------------------------------------------------------------------------------------
create table staffing.waitlist_notifications (
  id uuid not null default app.uuid_v7(),
  subscription_id uuid not null,
  trigger_type text not null,
  trigger_ref text not null,
  scheduled_for date not null,
  outbox_event_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_waitlist_notifications primary key (id),
  -- 14 §2.2 says `on delete cascade (retention only)`; a cascade would run the append-only guard as the table
  -- owner, so the purge job deletes notifications first, then the subscription, both as app_retention.
  constraint fk_waitlist_notifications__subscription_id foreign key (subscription_id) references staffing.waitlist_subscriptions (id),
  constraint uq_waitlist_notifications__subscription_trigger unique (subscription_id, trigger_ref),
  constraint ck_waitlist_notifications__trigger_type check (trigger_type in ('intake_opened','engagement_opened')),
  constraint ck_waitlist_notifications__trigger_ref check (trigger_ref ~ '^(ins|eng)_[0-7][0-9A-HJKMNP-TV-Z]{25}$')
);
create index ix_waitlist_notifications__scheduled_for on staffing.waitlist_notifications (scheduled_for);
comment on table staffing.waitlist_notifications is 'One row per subscription per opening (14 §2.2, M-19). class:append_only_retention_deletable; scope:staff; retention:subscriber_contact';
create trigger waitlist_notifications__append_only before update or delete on staffing.waitlist_notifications
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger waitlist_notifications__no_truncate before truncate on staffing.waitlist_notifications
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- staffing.panel_specs and children (versioned documents, tenant)
-- ---------------------------------------------------------------------------------------------------------
create table staffing.panel_specs (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  version_no int not null,
  status text not null default 'draft',
  places_needed int not null,
  target_ready_on date,
  change_request_note_sha256 char(64),
  confirmed_at timestamptz,
  confirmed_by uuid,
  supersedes_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_panel_specs primary key (id),
  constraint uq_panel_specs__tenant_id unique (lab_org_id, id),
  constraint uq_panel_specs__project_version unique (project_id, version_no),
  constraint fk_panel_specs__supersedes_id foreign key (lab_org_id, supersedes_id) references staffing.panel_specs (lab_org_id, id),
  constraint ck_panel_specs__version_no check (version_no >= 1),
  constraint ck_panel_specs__status check (status in ('draft','confirmed','superseded')),
  constraint ck_panel_specs__places_needed check (places_needed > 0),
  constraint ck_panel_specs__note check (change_request_note_sha256 is null or change_request_note_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_panel_specs__confirmed check (status = 'draft' or (confirmed_at is not null and confirmed_by is not null))
);
create unique index uq_panel_specs__one_confirmed on staffing.panel_specs (project_id) where status = 'confirmed';
comment on table staffing.panel_specs is 'A project''s practitioner requirements, one row per version (14 §2.2, L-07). class:versioned_document; scope:tenant; retention:tenant_content';
create trigger panel_specs__set_audit_columns before insert or update on staffing.panel_specs
  for each row execute function staffing.set_document_audit_columns();

-- Immutable from `confirmed`: afterwards only confirmed -> superseded moves (14 §3.5). Drafts may be discarded.
create function staffing.panel_specs_immutable_after_confirm()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'STAFFING.SPEC_IMMUTABLE: only a draft panel spec can be discarded' using errcode = 'restrict_violation';
    end if;
    return old;
  end if;
  if old.status = 'draft' then
    if new.status not in ('draft','confirmed') then
      raise exception 'STAFFING.INVALID_TRANSITION: panel spec % -> %', old.status, new.status using errcode = 'P0001';
    end if;
    if (new.lab_org_id, new.project_id, new.version_no) is distinct from (old.lab_org_id, old.project_id, old.version_no) then
      raise exception 'STAFFING.SPEC_IMMUTABLE: tenant, project and version never change' using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  if old.status = 'confirmed' and new.status = 'superseded'
     and (pg_catalog.to_jsonb(new) - array['status','updated_at','updated_by'])
       = (pg_catalog.to_jsonb(old) - array['status','updated_at','updated_by']) then
    return new;
  end if;
  raise exception 'STAFFING.SPEC_IMMUTABLE: panel spec version % is %', old.version_no, old.status using errcode = 'restrict_violation';
end;
$$;
create trigger panel_specs__immutable_after_confirm before update or delete on staffing.panel_specs
  for each row execute function staffing.panel_specs_immutable_after_confirm();
create trigger panel_specs__no_truncate before truncate on staffing.panel_specs
  for each statement execute function platform.forbid_mutation();

-- Children change only while their spec is a draft.
create function staffing.panel_spec_children_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  select s.status into v_status from staffing.panel_specs s
   where s.id = case when tg_op = 'DELETE' then old.panel_spec_id else new.panel_spec_id end;
  if v_status is distinct from 'draft' then
    raise exception 'STAFFING.SPEC_IMMUTABLE: rows of a % panel spec never change', coalesce(v_status, 'missing')
      using errcode = 'restrict_violation';
  end if;
  if tg_op = 'UPDATE' and (new.panel_spec_id <> old.panel_spec_id or new.lab_org_id <> old.lab_org_id) then
    raise exception 'STAFFING.SPEC_IMMUTABLE: a row cannot move between specs' using errcode = 'restrict_violation';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create table staffing.panel_spec_requirements (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  panel_spec_id uuid not null,
  position smallint not null,
  kind text not null,
  strength text not null,
  criterion jsonb not null,
  criterion_schema_version int not null default 1,
  verification_method_label_key text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_panel_spec_requirements primary key (id),
  constraint uq_panel_spec_requirements__tenant_id unique (lab_org_id, id),
  constraint fk_panel_spec_requirements__panel_spec_id foreign key (lab_org_id, panel_spec_id) references staffing.panel_specs (lab_org_id, id),
  constraint uq_panel_spec_requirements__spec_position unique (panel_spec_id, position),
  constraint ck_panel_spec_requirements__position check (position >= 1),
  constraint ck_panel_spec_requirements__kind check (kind in ('field','credential','years_in_practice','current_practice','language',
                                                              'availability','region','qualification_band','level')),
  constraint ck_panel_spec_requirements__strength check (strength in ('must','preferred')),
  constraint ck_panel_spec_requirements__criterion check (jsonb_typeof(criterion) = 'object'),
  constraint ck_panel_spec_requirements__criterion_schema_version check (criterion_schema_version >= 1)
);
comment on table staffing.panel_spec_requirements is 'Requirement rows of a spec version (14 §2.2). class:versioned_document_child; scope:tenant; retention:tenant_content';
create trigger panel_spec_requirements__set_audit_columns before insert or update on staffing.panel_spec_requirements
  for each row execute function staffing.set_document_audit_columns();
create trigger panel_spec_requirements__draft_only before insert or update or delete on staffing.panel_spec_requirements
  for each row execute function staffing.panel_spec_children_guard();

create table staffing.panel_spec_composition_targets (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  panel_spec_id uuid not null,
  dimension text not null,
  category text not null,
  target_share_bps int not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_panel_spec_composition_targets primary key (id),
  constraint uq_panel_spec_composition_targets__tenant_id unique (lab_org_id, id),
  constraint fk_panel_spec_composition_targets__panel_spec_id foreign key (lab_org_id, panel_spec_id) references staffing.panel_specs (lab_org_id, id),
  constraint uq_panel_spec_composition_targets__spec_dimension_category unique (panel_spec_id, dimension, category),
  -- Protected characteristics are never a dimension (we do not collect them).
  constraint ck_panel_spec_composition_targets__dimension check (dimension in ('practice_setting')),
  constraint ck_panel_spec_composition_targets__category check (category ~ '^[a-z][a-z0-9_]{1,63}$'),
  constraint ck_panel_spec_composition_targets__target_share_bps check (target_share_bps between 1 and 10000)
);
comment on table staffing.panel_spec_composition_targets is 'Practice-setting mix targets, never quotas on individuals (14 §2.2). class:versioned_document_child; scope:tenant; retention:tenant_content';
create trigger panel_spec_composition_targets__set_audit_columns before insert or update on staffing.panel_spec_composition_targets
  for each row execute function staffing.set_document_audit_columns();
create trigger panel_spec_composition_targets__draft_only before insert or update or delete on staffing.panel_spec_composition_targets
  for each row execute function staffing.panel_spec_children_guard();

-- Σ target share per dimension ≤ 100 % (14 §2.2), checked at commit so a draft can be rewritten in any order.
create function staffing.panel_spec_composition_total()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from staffing.panel_spec_composition_targets t
              where t.panel_spec_id = new.panel_spec_id
              group by t.dimension having sum(t.target_share_bps) > 10000) then
    raise exception 'STAFFING.COMPOSITION_OVER_100: composition targets of one dimension exceed 100%%' using errcode = 'P0001';
  end if;
  return null;
end;
$$;
create constraint trigger panel_spec_composition_targets__total after insert or update on staffing.panel_spec_composition_targets
  deferrable initially deferred for each row execute function staffing.panel_spec_composition_total();

-- ---------------------------------------------------------------------------------------------------------
-- staffing.matching_policy_versions (versioned document, immutable from published)
-- ---------------------------------------------------------------------------------------------------------
create table staffing.matching_policy_versions (
  id uuid not null default app.uuid_v7(),
  version_no int not null,
  status text not null default 'draft',
  gates jsonb not null,
  tiers jsonb not null,
  parameters jsonb not null,
  public_summary_key text not null,
  change_summary_sha256 char(64),
  effective_at timestamptz,
  published_by uuid,
  second_approver_id uuid,
  decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_matching_policy_versions primary key (id),
  constraint uq_matching_policy_versions__version_no unique (version_no),
  constraint ck_matching_policy_versions__version_no check (version_no >= 1),
  constraint ck_matching_policy_versions__status check (status in ('draft','published','superseded')),
  constraint ck_matching_policy_versions__shape check (jsonb_typeof(gates) = 'array' and jsonb_typeof(tiers) = 'array'
                                                       and jsonb_typeof(parameters) = 'object'),
  constraint ck_matching_policy_versions__public_summary_key check (char_length(public_summary_key) between 1 and 200),
  constraint ck_matching_policy_versions__change_summary_sha256 check (change_summary_sha256 is null or change_summary_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_matching_policy_versions__second_approver check (second_approver_id is null or published_by is null or second_approver_id <> published_by),
  constraint ck_matching_policy_versions__published check (status = 'draft'
    or (effective_at is not null and published_by is not null and second_approver_id is not null and decision_record_id is not null))
);
create unique index uq_matching_policy_versions__one_published on staffing.matching_policy_versions ((true)) where status = 'published';
comment on table staffing.matching_policy_versions is 'Published matching method: gate and tier order, parameters, no weights (14 §2.2, §4.5). class:versioned_document; scope:public summary, staff detail; retention:permanent';
create trigger matching_policy_versions__set_audit_columns before insert or update on staffing.matching_policy_versions
  for each row execute function staffing.set_document_audit_columns();

-- I-13 (C17, C20): only the published gate codes G1–G13 and tier codes T2–T7 (14 §4.5.3–§4.5.4), each once;
-- the version freezes from `published` (only published -> superseded afterwards).
create function staffing.matching_policy_versions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_bad text;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'STAFFING.POLICY_IMMUTABLE: a % matching policy version is never deleted', old.status using errcode = 'restrict_violation';
    end if;
    return old;
  end if;
  select string_agg(e, ',') into v_bad from jsonb_array_elements_text(new.gates) e
   where e !~ '^G([1-9]|1[0-3])$';
  if v_bad is not null or jsonb_array_length(new.gates) <> (select count(distinct e) from jsonb_array_elements_text(new.gates) e) then
    raise exception 'STAFFING.FORBIDDEN_FACTOR: unknown or repeated gate %', coalesce(v_bad, '(duplicate)') using errcode = 'P0001';
  end if;
  select string_agg(e, ',') into v_bad from jsonb_array_elements_text(new.tiers) e
   where e !~ '^T[2-7]$';
  if v_bad is not null or jsonb_array_length(new.tiers) <> (select count(distinct e) from jsonb_array_elements_text(new.tiers) e) then
    raise exception 'STAFFING.FORBIDDEN_FACTOR: unknown or repeated tier %', coalesce(v_bad, '(duplicate)') using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and old.status <> 'draft' then
    if not (old.status = 'published' and new.status = 'superseded'
            and (pg_catalog.to_jsonb(new) - array['status','updated_at','updated_by'])
              = (pg_catalog.to_jsonb(old) - array['status','updated_at','updated_by'])) then
      raise exception 'STAFFING.POLICY_IMMUTABLE: matching policy version % is %', old.version_no, old.status using errcode = 'restrict_violation';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.status = 'draft' and new.status not in ('draft','published') then
    raise exception 'STAFFING.INVALID_TRANSITION: matching policy % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger matching_policy_versions__guard before insert or update or delete on staffing.matching_policy_versions
  for each row execute function staffing.matching_policy_versions_guard();
create trigger matching_policy_versions__no_truncate before truncate on staffing.matching_policy_versions
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- staffing.candidate_features (projection; no direct identifiers)
-- ---------------------------------------------------------------------------------------------------------
create table staffing.candidate_features (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  practitioner_status text not null,
  country_code char(2),
  time_zone text,
  fields jsonb not null default '[]',
  verified_credentials jsonb not null default '[]',
  languages jsonb not null default '[]',
  work_authorisation_countries char(2)[] not null default '{}',
  level text not null,
  qualification_bands jsonb not null default '[]',
  trained_standard_ids uuid[] not null default '{}',
  calibrated_standard_ids uuid[] not null default '{}',
  available_weekly_seconds int,
  committed_weekly_seconds int not null default 0,
  available_from_on date,
  private_min_rate_minor bigint,
  private_min_currency char(3),
  private_min_rate_unit text,
  looking_for_work_paused_until date,
  offer_restricted boolean not null default false,
  restriction_review_ref text,
  protected_categories text[] not null default '{}',
  protected_stepped_away_until timestamptz,
  declared_conflicts jsonb not null default '[]',
  mfa_enrolled boolean not null default false,
  is_deletion_pending boolean not null default false,
  admitted_panel_ids uuid[] not null default '{}',
  first_admitted_at timestamptz,
  last_offered_at timestamptz,
  offers_last_30d smallint not null default 0,
  idle_since timestamptz,
  source_versions jsonb not null default '{}',
  refreshed_at timestamptz not null,
  constraint pk_candidate_features primary key (id),
  constraint uq_candidate_features__practitioner_id unique (practitioner_id),
  constraint ck_candidate_features__practitioner_status check (practitioner_status in ('active','closed')),
  constraint ck_candidate_features__country_code check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  constraint ck_candidate_features__json check (jsonb_typeof(fields) = 'array' and jsonb_typeof(verified_credentials) = 'array'
                                               and jsonb_typeof(languages) = 'array' and jsonb_typeof(qualification_bands) = 'array'
                                               and jsonb_typeof(declared_conflicts) = 'array' and jsonb_typeof(source_versions) = 'object'),
  constraint ck_candidate_features__level check (level in ('practitioner','senior_practitioner','referee','standards_author','panel_lead')),
  constraint ck_candidate_features__available check (available_weekly_seconds is null or available_weekly_seconds >= 0),
  constraint ck_candidate_features__committed check (committed_weekly_seconds >= 0),
  constraint ck_candidate_features__private_min check (
    (private_min_rate_minor is null and private_min_currency is null and private_min_rate_unit is null)
    or (private_min_rate_minor >= 0 and private_min_currency ~ '^[A-Z]{3}$' and private_min_rate_unit in ('hour'))),
  constraint ck_candidate_features__offers_last_30d check (offers_last_30d >= 0),
  constraint ck_candidate_features__restriction_review_ref check (restriction_review_ref is null or restriction_review_ref ~ '^AR-[0-9A-HJKMNP-TV-Z]{6}$')
);
create index ix_candidate_features__fields on staffing.candidate_features using gin (fields);
create index ix_candidate_features__verified_credentials on staffing.candidate_features using gin (verified_credentials);
create index ix_candidate_features__admitted_panel_ids on staffing.candidate_features using gin (admitted_panel_ids);
create index ix_candidate_features__idle on staffing.candidate_features (idle_since) where idle_since is not null;
comment on table staffing.candidate_features is 'Matching inputs per practitioner, refreshed from owners'' queries (14 §2.2). class:projection (truncate-and-rebuild allowed); scope:system and writer only; retention:projection';

-- ---------------------------------------------------------------------------------------------------------
-- staffing.match_runs and staffing.match_candidates
-- ---------------------------------------------------------------------------------------------------------
create table staffing.match_runs (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  engagement_id uuid not null,
  project_id uuid not null,
  panel_spec_id uuid,
  policy_version_id uuid not null,
  trigger text not null,
  status text not null default 'running',
  places_open int not null,
  input_sha256 char(64),
  evaluated_n int not null default 0,
  eligible_n int not null default 0,
  gate_failure_counts jsonb not null default '{}',
  error_code text,
  started_at timestamptz not null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_match_runs primary key (id),
  constraint uq_match_runs__tenant_id unique (lab_org_id, id),
  constraint fk_match_runs__panel_spec_id foreign key (lab_org_id, panel_spec_id) references staffing.panel_specs (lab_org_id, id),
  constraint fk_match_runs__policy_version_id foreign key (policy_version_id) references staffing.matching_policy_versions (id),
  constraint ck_match_runs__trigger check (trigger in ('engagement_opened','spec_confirmed','place_freed','scheduled','manual')),
  constraint ck_match_runs__status check (status in ('running','completed','failed','superseded')),
  constraint ck_match_runs__places_open check (places_open >= 0),
  constraint ck_match_runs__input_sha256 check (input_sha256 is null or input_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_match_runs__counts check (evaluated_n >= 0 and eligible_n between 0 and evaluated_n),
  constraint ck_match_runs__gate_failure_counts check (jsonb_typeof(gate_failure_counts) = 'object'),
  constraint ck_match_runs__completed check (status not in ('completed','superseded') or (completed_at is not null and input_sha256 is not null)),
  constraint ck_match_runs__failed check (status <> 'failed' or error_code is not null)
);
create index ix_match_runs__engagement_started on staffing.match_runs (engagement_id, started_at desc);
create unique index uq_match_runs__one_running on staffing.match_runs (engagement_id) where status = 'running';
comment on table staffing.match_runs is 'One evaluation of one engagement under one policy version (14 §2.2). class:mutable (results immutable once completed); scope:staff (no lab policy, C20); retention:match_run';
create trigger match_runs__set_audit_columns before insert or update on staffing.match_runs
  for each row execute function platform.set_audit_columns();

-- §3.7: results freeze once the run leaves `running`; afterwards only completed -> superseded.
create function staffing.match_runs_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'running' then
    if new.status not in ('running','completed','failed') then
      raise exception 'STAFFING.INVALID_TRANSITION: match run % -> %', old.status, new.status using errcode = 'P0001';
    end if;
    if (new.lab_org_id, new.engagement_id, new.policy_version_id, new.panel_spec_id, new.started_at)
       is distinct from (old.lab_org_id, old.engagement_id, old.policy_version_id, old.panel_spec_id, old.started_at) then
      raise exception 'STAFFING.RUN_IMMUTABLE: run inputs never change' using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  if old.status = 'completed' and new.status = 'superseded'
     and (pg_catalog.to_jsonb(new) - array['status','updated_at','updated_by','lock_version'])
       = (pg_catalog.to_jsonb(old) - array['status','updated_at','updated_by','lock_version']) then
    return new;
  end if;
  raise exception 'STAFFING.RUN_IMMUTABLE: a % match run never changes', old.status using errcode = 'restrict_violation';
end;
$$;
create trigger match_runs__guard before update on staffing.match_runs
  for each row execute function staffing.match_runs_guard();

create table staffing.match_candidates (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  match_run_id uuid not null,
  practitioner_id uuid not null,
  eligibility text not null,
  gate_results jsonb not null,
  t2_preferred_met smallint not null default 0,
  t2_preferred_total smallint not null default 0,
  t2_band smallint not null,
  t3_idle_priority boolean not null default false,
  t3_days_waiting int not null default 0,
  t4_steps_done smallint not null default 0,
  t4_steps_total smallint not null default 0,
  t5_capacity_fit boolean not null default false,
  t6_tiebreak char(64) not null,
  rank_position int,
  composition_promoted boolean not null default false,
  composition_category text,
  reasons jsonb not null,
  status text not null default 'proposed',
  skip_reason_code text,
  skip_note_sha256 char(64),
  decided_by uuid,
  decided_at timestamptz,
  offer_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_match_candidates primary key (id),
  constraint uq_match_candidates__tenant_id unique (lab_org_id, id),
  constraint fk_match_candidates__match_run_id foreign key (lab_org_id, match_run_id) references staffing.match_runs (lab_org_id, id),
  constraint uq_match_candidates__run_practitioner unique (match_run_id, practitioner_id),
  constraint ck_match_candidates__eligibility check (eligibility in ('eligible','ineligible')),
  constraint ck_match_candidates__json check (jsonb_typeof(gate_results) = 'array' and jsonb_typeof(reasons) = 'array'),
  constraint ck_match_candidates__t2 check (t2_preferred_met between 0 and t2_preferred_total and t2_band between 0 and 3),
  constraint ck_match_candidates__t3 check (t3_days_waiting >= 0),
  constraint ck_match_candidates__t4 check (t4_steps_done between 0 and t4_steps_total),
  constraint ck_match_candidates__t6_tiebreak check (t6_tiebreak ~ '^[0-9a-f]{64}$'),
  constraint ck_match_candidates__rank check ((eligibility = 'eligible') = (rank_position is not null) and (rank_position is null or rank_position > 0)),
  constraint ck_match_candidates__composition check (not composition_promoted or composition_category is not null),
  constraint ck_match_candidates__status check (status in ('proposed','offered','skipped','lapsed')),
  -- Ineligible rows are stored for "why not" explanations and never move past `proposed` (§3.8).
  constraint ck_match_candidates__ineligible_stays check (eligibility = 'eligible' or status = 'proposed'),
  constraint ck_match_candidates__skip_reason_code check (skip_reason_code in ('MATCH-SKIP/practitioner_asked_to_pause',
    'MATCH-SKIP/start_date_conflict_confirmed','MATCH-SKIP/composition_target','MATCH-SKIP/language_variant_needed',
    'MATCH-SKIP/other_with_note')),
  constraint ck_match_candidates__skipped check (status <> 'skipped' or (skip_reason_code is not null and decided_by is not null and decided_at is not null)),
  constraint ck_match_candidates__skip_note check (skip_reason_code is distinct from 'MATCH-SKIP/other_with_note' or skip_note_sha256 is not null),
  constraint ck_match_candidates__skip_note_sha256 check (skip_note_sha256 is null or skip_note_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_match_candidates__offered check (status <> 'offered' or offer_id is not null)
);
create index ix_match_candidates__run_rank on staffing.match_candidates (match_run_id, rank_position) where eligibility = 'eligible';
create index ix_match_candidates__practitioner on staffing.match_candidates (practitioner_id, match_run_id);
comment on table staffing.match_candidates is 'One practitioner''s evaluation in a run with factor values and reasons (14 §2.2). class:mutable (only status, skip_*, decided_*, offer_id change); scope:staff, owner (never lab, C20); retention:match_run';
create trigger match_candidates__set_audit_columns before insert or update on staffing.match_candidates
  for each row execute function platform.set_audit_columns();

-- Factor values and reasons are the reproducible record of the run (14 §4.5.10); §3.8 transitions only.
create function staffing.match_candidates_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_fixed text[] := array['status','skip_reason_code','skip_note_sha256','decided_by','decided_at','offer_id',
                          'updated_at','updated_by','lock_version'];
begin
  if (pg_catalog.to_jsonb(new) - v_fixed) is distinct from (pg_catalog.to_jsonb(old) - v_fixed) then
    raise exception 'STAFFING.RUN_IMMUTABLE: match factor values and reasons never change' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in
     (('proposed','offered'), ('proposed','skipped'), ('proposed','lapsed'), ('skipped','offered'), ('skipped','lapsed')) then
    raise exception 'STAFFING.INVALID_TRANSITION: match candidate % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger match_candidates__guard before update on staffing.match_candidates
  for each row execute function staffing.match_candidates_guard();

-- =========================================================================================================
-- Row-level security (14 §6.2). Every table: enabled and forced; writer policies; app_system reads all.
-- =========================================================================================================
do $rls$
declare
  v_table text;
begin
  foreach v_table in array array['panels','panel_memberships','intake_settings','demand_forecasts','expected_wait_publications',
    'waitlist_subscriptions','waitlist_notifications','panel_specs','panel_spec_requirements','panel_spec_composition_targets',
    'matching_policy_versions','candidate_features','match_runs','match_candidates'] loop
    execute format('alter table staffing.%I enable row level security', v_table);
    execute format('alter table staffing.%I force row level security', v_table);
    execute format('revoke all on staffing.%I from public, anon, authenticated', v_table);
    execute format('grant select on staffing.%I to app_system', v_table);
    execute format('create policy %I on staffing.%I for select to app_system using (true)', v_table || '__select__system', v_table);
    execute format('grant select, insert on staffing.%I to writer_staffing', v_table);
    execute format('create policy %I on staffing.%I for select to writer_staffing using (true)', v_table || '__select__writer', v_table);
    execute format('create policy %I on staffing.%I for insert to writer_staffing with check (true)', v_table || '__insert__writer', v_table);
  end loop;
  -- Mutable tables (not the ledgers intake_settings, demand_forecasts, expected_wait_publications, waitlist_notifications).
  foreach v_table in array array['panels','panel_memberships','waitlist_subscriptions','panel_specs','panel_spec_requirements',
    'panel_spec_composition_targets','matching_policy_versions','candidate_features','match_runs','match_candidates'] loop
    execute format('grant update on staffing.%I to writer_staffing', v_table);
    execute format('create policy %I on staffing.%I for update to writer_staffing using (true) with check (true)', v_table || '__update__writer', v_table);
  end loop;
end
$rls$;

-- Draft panel specs (and their rows) can be discarded; draft policies can be deleted (guards above).
grant delete on staffing.panel_specs, staffing.panel_spec_requirements, staffing.panel_spec_composition_targets,
  staffing.matching_policy_versions to writer_staffing;
create policy panel_specs__delete__writer on staffing.panel_specs for delete to writer_staffing using (status = 'draft');
create policy panel_spec_requirements__delete__writer on staffing.panel_spec_requirements for delete to writer_staffing using (true);
create policy panel_spec_composition_targets__delete__writer on staffing.panel_spec_composition_targets for delete to writer_staffing using (true);
create policy matching_policy_versions__delete__writer on staffing.matching_policy_versions for delete to writer_staffing using (status = 'draft');
-- candidate_features is a projection rebuilt nightly and deleted on account deletion (14 §5.4).
grant delete on staffing.candidate_features to writer_staffing;
create policy candidate_features__delete__writer on staffing.candidate_features for delete to writer_staffing using (true);

-- panels: public columns only to anon and authenticated (through staffing.public_panels_v), all to staff.
grant select (id, field_id, parent_panel_id, slug, display_name_key, intake_status, forecast_status,
              published_expected_on, published_expected_as_of, is_listed) on staffing.panels to anon;
grant select on staffing.panels to authenticated;
create policy panels__select__public on staffing.panels for select to anon, authenticated using (is_listed);
create policy panels__select__staff on staffing.panels for select to authenticated
  using ((select app.staff_can('panels:read')));

-- panel_memberships
grant select on staffing.panel_memberships to authenticated;
create policy panel_memberships__select__owner on staffing.panel_memberships for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy panel_memberships__select__staff on staffing.panel_memberships for select to authenticated
  using ((select app.staff_can('panels:read')));

-- intake, forecasts, publications: staff
grant select on staffing.intake_settings, staffing.demand_forecasts, staffing.expected_wait_publications to authenticated;
create policy intake_settings__select__staff on staffing.intake_settings for select to authenticated
  using ((select app.staff_can('panels:read')));
create policy demand_forecasts__select__staff on staffing.demand_forecasts for select to authenticated
  using ((select app.staff_can('panels:read')));
create policy expected_wait_publications__select__staff on staffing.expected_wait_publications for select to authenticated
  using ((select app.staff_can('panels:read')));

-- demand_forecasts: the write-once function runs as the table owner, which forced RLS also binds.
create policy demand_forecasts__select__definer on staffing.demand_forecasts for select to staffing_owner using (true);
create policy demand_forecasts__update__definer on staffing.demand_forecasts for update to staffing_owner
  using (actual_worked_seconds is null) with check (true);

-- waitlist: staff masked (the email column is never granted to authenticated); retention purge.
grant select (id, panel_id, field_free_text, sub_field_ids, email_hmac, country_code, weekly_hours_band,
              consent_opening_alerts, consent_updates, consent_text_version, status, confirm_expires_at, confirmed_at,
              unsubscribed_at, converted_practitioner_id, source_page_id, created_at, created_by, updated_at, updated_by,
              lock_version) on staffing.waitlist_subscriptions to authenticated;
create policy waitlist_subscriptions__select__staff on staffing.waitlist_subscriptions for select to authenticated
  using ((select app.staff_can('waitlist:read_masked')));
grant select on staffing.waitlist_notifications to authenticated;
create policy waitlist_notifications__select__staff on staffing.waitlist_notifications for select to authenticated
  using ((select app.staff_can('waitlist:read_masked')));
grant select, delete on staffing.waitlist_subscriptions, staffing.waitlist_notifications to app_retention;
create policy waitlist_subscriptions__select__retention on staffing.waitlist_subscriptions for select to app_retention using (true);
create policy waitlist_subscriptions__delete__retention on staffing.waitlist_subscriptions for delete to app_retention
  using (true);
create policy waitlist_notifications__select__retention on staffing.waitlist_notifications for select to app_retention using (true);
create policy waitlist_notifications__delete__retention on staffing.waitlist_notifications for delete to app_retention using (true);

-- panel specs (tenant): lab readers with panel_specs:read, staff with matching:read in client scope.
grant select on staffing.panel_specs, staffing.panel_spec_requirements, staffing.panel_spec_composition_targets to authenticated;
create policy panel_specs__select__tenant on staffing.panel_specs for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'panel_specs:read')));
create policy panel_specs__select__staff on staffing.panel_specs for select to authenticated
  using ((select app.staff_can('matching:read', lab_org_id)));
create policy panel_spec_requirements__select__tenant on staffing.panel_spec_requirements for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'panel_specs:read')));
create policy panel_spec_requirements__select__staff on staffing.panel_spec_requirements for select to authenticated
  using ((select app.staff_can('matching:read', lab_org_id)));
create policy panel_spec_composition_targets__select__tenant on staffing.panel_spec_composition_targets for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'panel_specs:read')));
create policy panel_spec_composition_targets__select__staff on staffing.panel_spec_composition_targets for select to authenticated
  using ((select app.staff_can('matching:read', lab_org_id)));

-- matching policy: published versions are public, everything to staff with matching:read.
grant select on staffing.matching_policy_versions to anon, authenticated;
create policy matching_policy_versions__select__public on staffing.matching_policy_versions for select to anon, authenticated
  using (status in ('published','superseded'));
create policy matching_policy_versions__select__staff on staffing.matching_policy_versions for select to authenticated
  using ((select app.staff_can('matching:read')));

-- candidate_features: system and writer only (policies above); no authenticated policy (14 §6.2).

-- match runs and candidates: staff in client scope; practitioners their own candidate rows; never labs (C20).
grant select on staffing.match_runs, staffing.match_candidates to authenticated;
create policy match_runs__select__staff on staffing.match_runs for select to authenticated
  using ((select app.staff_can('matching:read', lab_org_id)));
create policy match_candidates__select__owner on staffing.match_candidates for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy match_candidates__select__staff on staffing.match_candidates for select to authenticated
  using ((select app.staff_can('matching:read', lab_org_id)));

-- =========================================================================================================
-- Classification (00 §14)
-- =========================================================================================================
select platform.tag_columns('staffing.panels', 'public',
  '{"places_remaining":"internal","current_intake_setting_id":"internal","forecast_as_of":"internal","computed_expected_on":"internal","created_by":"internal","updated_by":"internal","lock_version":"internal","created_at":"internal","updated_at":"internal"}');
select platform.tag_columns('staffing.panel_memberships', 'internal', '{"practitioner_id":"pii:indirect","expected_admission_on":"pii:indirect","waitlist_position":"pii:indirect"}');
select platform.tag_columns('staffing.intake_settings', 'internal', '{"actor_id":"pii:indirect","second_approver_id":"pii:indirect","recorded_by":"pii:indirect"}');
select platform.tag_columns('staffing.demand_forecasts', 'internal');
select platform.tag_columns('staffing.expected_wait_publications', 'public', '{"reason_sha256":"internal","decision_record_id":"internal","recorded_by":"internal"}');
select platform.tag_columns('staffing.waitlist_subscriptions', 'internal',
  '{"email":"pii:direct","email_hmac":"pii:indirect","country_code":"pii:indirect","field_free_text":"pii:indirect","weekly_hours_band":"pii:indirect","converted_practitioner_id":"pii:indirect","confirm_token_sha256":"internal"}');
select platform.tag_columns('staffing.waitlist_notifications', 'internal');
select platform.tag_columns('staffing.panel_specs', 'tenant:confidential', '{"confirmed_by":"pii:indirect","created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('staffing.panel_spec_requirements', 'tenant:confidential');
select platform.tag_columns('staffing.panel_spec_composition_targets', 'tenant:confidential');
select platform.tag_columns('staffing.matching_policy_versions', 'public', '{"published_by":"internal","second_approver_id":"internal","created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('staffing.candidate_features', 'pii:indirect',
  '{"id":"internal","refreshed_at":"internal","source_versions":"internal","private_min_rate_minor":"pii:sensitive","private_min_currency":"pii:sensitive","private_min_rate_unit":"pii:sensitive"}');
select platform.tag_columns('staffing.match_runs', 'tenant:confidential');
select platform.tag_columns('staffing.match_candidates', 'pii:indirect', '{"id":"internal","lab_org_id":"tenant:confidential","match_run_id":"internal"}');

select platform.apply_schema_ownership('staffing');

revoke all on function staffing.set_document_audit_columns() from public;
revoke all on function staffing.panel_memberships_guard() from public;
revoke all on function staffing.demand_forecasts_write_once() from public;
revoke all on function staffing.panel_specs_immutable_after_confirm() from public;
revoke all on function staffing.panel_spec_children_guard() from public;
revoke all on function staffing.panel_spec_composition_total() from public;
revoke all on function staffing.matching_policy_versions_guard() from public;
revoke all on function staffing.match_runs_guard() from public;
revoke all on function staffing.match_candidates_guard() from public;
revoke all on function staffing.claim_panel_place(uuid) from public;
grant execute on function staffing.claim_panel_place(uuid) to writer_staffing;
revoke all on function staffing.record_forecast_actual(uuid, bigint) from public;
grant execute on function staffing.record_forecast_actual(uuid, bigint) to writer_staffing;
