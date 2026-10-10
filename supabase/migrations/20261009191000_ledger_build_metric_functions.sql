-- module: ledger
-- class: expand
-- forward-fix: a metric function is never edited; a changed computation is a new `fn_<key>_v<N+1>` and a new definition
-- version (20 §4.1). Definer helpers are replaced with `create or replace`.
--
-- 20 module build (modules/ledger):
--   1. The version-1 computation functions of the metrics that ship as `live_internal` at MVP for the A-01 tiles
--      (LG-APP-SLA, LG-CHAL-SLA, LG-HOLD-AGED; 20 §2.3, 35 R-016) plus LG-LEVELS (M-08 holder counts, 34 §8.3), each
--      with its `_inputs` companion (20 §4.2 step 5). They are `security invoker` plpgsql, run as app_system, and read
--      only the reporting views they name in `source_views`; a view that does not exist yet makes the dry run fail
--      (SubmitDefinitionVersion -> LEDGER.DRY_RUN_FAILED), never a guessed figure.
--   2. ledger.function_sha256(ref): sha256(pg_get_functiondef) of an installed metric function (LED-3).
--   3. ledger.public_metric_definition(key): the definition a pre-live, live or published figure resolves to (X11) for
--      audiences that cannot read the registry (anon, labs).
--   4. ledger.artifact_resignatures: signatures appended by `ledger.resign_artifacts` after an `artifact` key compromise
--      (20 §5.1 ResignArtifacts: "the new signature is appended beside the old one").
--   5. The `ledger.*` operational parameters of 20 §2.4 (C6.* belong to 25).
-- Metric definitions and method versions are created through `ledger.DefineMetric` and `ledger.SubmitMethodVersion`
-- by a data_owner (A-26): each names an accountable author, which a migration cannot.

-- ---------------------------------------------------------------------------------------------------------
-- LG-APP-SLA v1: applications decided before SLA-APP-DECIDE due without breach / decided (case unit; C8)
-- ---------------------------------------------------------------------------------------------------------
create function ledger.fn_lg_app_sla_v1(p_period_type text, p_period_start date, p_period_end date, p_as_of timestamptz)
returns setof ledger.metric_result
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return query
  select r.scope_type, r.scope_key, r.lab_org_id, r.project_id, r.component, r.value_int::bigint, r.value_dec::numeric(18,6), r.currency::char(3), r.ci_low_dec::numeric(18,6), r.ci_high_dec::numeric(18,6), r.n::int, r.n_secondary::int, r.max_contributor_share_bps::int, r.distinct_contributors::int, r.max_single_tenant_n::int
    from (
  with d as (
    select a.application_id, a.practitioner_id, a.field_id, a.within_sla
      from vetting.rv_applications a
     where a.decided_at is not null
       and a.decided_at >= p_period_start::timestamptz and a.decided_at < (p_period_end + 1)::timestamptz
       and a.decided_at <= p_as_of and a.recorded_at <= p_as_of)
  select 'network'::text, 'all'::text, null::uuid, null::uuid, 'value'::text,
         case when count(*) = 0 then null else (10000 * count(*) filter (where d.within_sla) / count(*))::bigint end,
         null::numeric(18,6), null::char(3), null::numeric(18,6), null::numeric(18,6),
         count(*)::int, null::int, null::int, count(distinct d.practitioner_id)::int, null::int
    from d
  union all
  select 'field', app.typed_id('fld', d.field_id), null, null, 'value',
         (10000 * count(*) filter (where d.within_sla) / count(*))::bigint,
         null, null, null, null, count(*)::int, null, null, count(distinct d.practitioner_id)::int, null
    from d where d.field_id is not null group by d.field_id
    ) as r(scope_type, scope_key, lab_org_id, project_id, component, value_int, value_dec, currency, ci_low_dec, ci_high_dec, n, n_secondary, max_contributor_share_bps, distinct_contributors, max_single_tenant_n);
end;
$$;

create function ledger.fn_lg_app_sla_v1_inputs(p_period_type text, p_period_start date, p_period_end date, p_as_of timestamptz)
returns table (unit_id uuid, measures jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  select a.application_id, pg_catalog.jsonb_build_object('field_id', a.field_id, 'within_sla', a.within_sla, 'decided_at', a.decided_at)
    from vetting.rv_applications a
   where a.decided_at is not null
     and a.decided_at >= p_period_start::timestamptz and a.decided_at < (p_period_end + 1)::timestamptz
     and a.decided_at <= p_as_of and a.recorded_at <= p_as_of
   order by a.application_id
$$;

-- ---------------------------------------------------------------------------------------------------------
-- LG-CHAL-SLA v1: challenges decided before SLA-CHALLENGE due without breach / decided (case unit; C10).
-- quality.rv_review_challenges carries no practitioner column (challenges never count against the challenger), so
-- distinct_contributors counts challenges.
-- ---------------------------------------------------------------------------------------------------------
create function ledger.fn_lg_chal_sla_v1(p_period_type text, p_period_start date, p_period_end date, p_as_of timestamptz)
returns setof ledger.metric_result
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return query
  select r.scope_type, r.scope_key, r.lab_org_id, r.project_id, r.component, r.value_int::bigint, r.value_dec::numeric(18,6), r.currency::char(3), r.ci_low_dec::numeric(18,6), r.ci_high_dec::numeric(18,6), r.n::int, r.n_secondary::int, r.max_contributor_share_bps::int, r.distinct_contributors::int, r.max_single_tenant_n::int
    from (
  with d as (
    select c.challenge_id, c.field_id, coalesce(c.on_time, false) as on_time
      from quality.rv_review_challenges c
     where c.row_kind = 'challenge' and c.challenge_decided_at is not null
       and c.challenge_decided_at >= p_period_start::timestamptz and c.challenge_decided_at < (p_period_end + 1)::timestamptz
       and c.challenge_decided_at <= p_as_of and c.recorded_at <= p_as_of)
  select 'network'::text, 'all'::text, null::uuid, null::uuid, 'value'::text,
         case when count(*) = 0 then null else (10000 * count(*) filter (where d.on_time) / count(*))::bigint end,
         null::numeric(18,6), null::char(3), null::numeric(18,6), null::numeric(18,6),
         count(*)::int, null::int, null::int, count(distinct d.challenge_id)::int, null::int
    from d
  union all
  select 'field', app.typed_id('fld', d.field_id), null, null, 'value',
         (10000 * count(*) filter (where d.on_time) / count(*))::bigint,
         null, null, null, null, count(*)::int, null, null, count(distinct d.challenge_id)::int, null
    from d where d.field_id is not null group by d.field_id
    ) as r(scope_type, scope_key, lab_org_id, project_id, component, value_int, value_dec, currency, ci_low_dec, ci_high_dec, n, n_secondary, max_contributor_share_bps, distinct_contributors, max_single_tenant_n);
end;
$$;

create function ledger.fn_lg_chal_sla_v1_inputs(p_period_type text, p_period_start date, p_period_end date, p_as_of timestamptz)
returns table (unit_id uuid, measures jsonb)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return query
  select c.challenge_id, pg_catalog.jsonb_build_object('field_id', c.field_id, 'on_time', c.on_time, 'decided_at', c.challenge_decided_at)
    from quality.rv_review_challenges c
   where c.row_kind = 'challenge' and c.challenge_decided_at is not null
     and c.challenge_decided_at >= p_period_start::timestamptz and c.challenge_decided_at < (p_period_end + 1)::timestamptz
     and c.challenge_decided_at <= p_as_of and c.recorded_at <= p_as_of
   order by c.challenge_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- LG-HOLD-AGED v1: open holds whose SLA-HOLD-REVIEW is breached at as-of (case unit, staff only; C5). Reads 26's
-- `platform.rv_sla_clock_history` (20 §8.2) with the columns that section names.
-- ---------------------------------------------------------------------------------------------------------
create function ledger.fn_lg_hold_aged_v1(p_period_type text, p_period_start date, p_period_end date, p_as_of timestamptz)
returns setof ledger.metric_result
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return query
  select r.scope_type, r.scope_key, r.lab_org_id, r.project_id, r.component, r.value_int::bigint, r.value_dec::numeric(18,6), r.currency::char(3), r.ci_low_dec::numeric(18,6), r.ci_high_dec::numeric(18,6), r.n::int, r.n_secondary::int, r.max_contributor_share_bps::int, r.distinct_contributors::int, r.max_single_tenant_n::int
    from (
  select 'network'::text, 'all'::text, null::uuid, null::uuid, 'value'::text,
         count(*)::bigint, null::numeric(18,6), null::char(3), null::numeric(18,6), null::numeric(18,6),
         count(*)::int, null::int, null::int, count(distinct h.subject_id)::int, null::int
    from platform.rv_sla_clock_history h
   where h.clock_code = 'SLA-HOLD-REVIEW' and h.started_at <= p_as_of
     and h.breached_at is not null and h.breached_at <= p_as_of
     and (h.stopped_at is null or h.stopped_at > p_as_of) and h.recorded_at <= p_as_of
    ) as r(scope_type, scope_key, lab_org_id, project_id, component, value_int, value_dec, currency, ci_low_dec, ci_high_dec, n, n_secondary, max_contributor_share_bps, distinct_contributors, max_single_tenant_n);
end;
$$;

create function ledger.fn_lg_hold_aged_v1_inputs(p_period_type text, p_period_start date, p_period_end date, p_as_of timestamptz)
returns table (unit_id uuid, measures jsonb)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return query
  select h.clock_id, pg_catalog.jsonb_build_object('breached_at', h.breached_at)
    from platform.rv_sla_clock_history h
   where h.clock_code = 'SLA-HOLD-REVIEW' and h.started_at <= p_as_of
     and h.breached_at is not null and h.breached_at <= p_as_of
     and (h.stopped_at is null or h.stopped_at > p_as_of) and h.recorded_at <= p_as_of
   order by h.clock_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- LG-LEVELS v1: practitioners holding each level at period end, by headline level (highest across fields; C18).
-- ---------------------------------------------------------------------------------------------------------
create function ledger.fn_lg_levels_v1(p_period_type text, p_period_start date, p_period_end date, p_as_of timestamptz)
returns setof ledger.metric_result
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return query
  select r.scope_type, r.scope_key, r.lab_org_id, r.project_id, r.component, r.value_int::bigint, r.value_dec::numeric(18,6), r.currency::char(3), r.ci_low_dec::numeric(18,6), r.ci_high_dec::numeric(18,6), r.n::int, r.n_secondary::int, r.max_contributor_share_bps::int, r.distinct_contributors::int, r.max_single_tenant_n::int
    from (
  with latest as (
    select distinct on (l.practitioner_id, l.field_id) l.practitioner_id, l.field_id, l.level_code, l.level_rank
      from record.rv_levels l
     where l.effective_at < (p_period_end + 1)::timestamptz and l.effective_at <= p_as_of and l.recorded_at <= p_as_of
     order by l.practitioner_id, l.field_id, l.effective_at desc, l.recorded_at desc, l.level_assignment_id desc),
  headline as (
    select distinct on (x.practitioner_id) x.practitioner_id, x.level_code
      from latest x order by x.practitioner_id, x.level_rank desc)
  select 'network'::text, 'all'::text, null::uuid, null::uuid, 'count'::text, count(*)::bigint,
         null::numeric(18,6), null::char(3), null::numeric(18,6), null::numeric(18,6),
         count(*)::int, null::int, null::int, count(*)::int, null::int
    from headline
  union all
  select 'level', h.level_code, null, null, 'count', count(*)::bigint, null, null, null, null,
         count(*)::int, null, null, count(*)::int, null
    from headline h group by h.level_code
    ) as r(scope_type, scope_key, lab_org_id, project_id, component, value_int, value_dec, currency, ci_low_dec, ci_high_dec, n, n_secondary, max_contributor_share_bps, distinct_contributors, max_single_tenant_n);
end;
$$;

create function ledger.fn_lg_levels_v1_inputs(p_period_type text, p_period_start date, p_period_end date, p_as_of timestamptz)
returns table (unit_id uuid, measures jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  select l.level_assignment_id, pg_catalog.jsonb_build_object('field_id', l.field_id, 'level_code', l.level_code, 'effective_at', l.effective_at)
    from record.rv_levels l
   where l.effective_at < (p_period_end + 1)::timestamptz and l.effective_at <= p_as_of and l.recorded_at <= p_as_of
   order by l.level_assignment_id
$$;

-- ---------------------------------------------------------------------------------------------------------
-- LED-3: the hash a definition version records and every computation checks.
-- ---------------------------------------------------------------------------------------------------------
create function ledger.function_sha256(p_ref text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_fn regprocedure;
begin
  if p_ref !~ '^ledger\.fn_[a-z0-9_]+_v[0-9]+$' then
    return null;
  end if;
  v_fn := pg_catalog.to_regprocedure(p_ref || '(text,date,date,timestamp with time zone)');
  if v_fn is null then
    return null;
  end if;
  return pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(v_fn), 'UTF8')), 'hex');
end;
$$;
comment on function ledger.function_sha256(text) is 'sha256 of pg_get_functiondef of an installed metric function; null when absent (20 §4.2 step 2, LED-3).';

-- X11: what a figure resolves to for audiences that cannot read the registry. Retired metrics name their successor;
-- draft metrics expose only their draft definition text (already public as the pre-live list).
create function ledger.public_metric_definition(p_key text)
returns table (metric_id uuid, key text, slug text, name text, status text, group_key text, commitment_ids text[],
               first_published_quarter text, retired_reason text, successor_slug text,
               version_id uuid, version_no int, plain_definition text, unit_label text, privacy_unit text,
               is_forecast boolean, target_direction text, target_component text, target_value_int bigint,
               target_value_dec numeric, min_n_public int, min_n_lab int, audiences text[], components jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.key, d.slug, d.name, d.status, d.group_key, d.commitment_ids, d.first_published_quarter, d.retired_reason,
         s.slug, v.id, v.version_no, v.plain_definition, v.unit_label, v.privacy_unit, v.is_forecast, v.target_direction,
         v.target_component, v.target_value_int, v.target_value_dec, v.min_n_public, v.min_n_lab, v.audiences, v.components
    from ledger.metric_definitions d
    left join ledger.metric_definitions s on s.id = d.successor_definition_id
    left join lateral (
      select x.* from ledger.metric_definition_versions x
       where x.metric_definition_id = d.id
       order by (x.id = d.current_version_id) desc, (x.status = 'active') desc, x.version_no desc limit 1) v on true
   where d.key = p_key or d.slug = p_key
$$;
comment on function ledger.public_metric_definition(text) is 'GetLedgerFigure definition lookup (20 §4.7, X11) for anon and lab audiences.';

-- ---------------------------------------------------------------------------------------------------------
-- Re-signatures after an `artifact` key compromise (20 §5.1 ResignArtifacts, RB-14)
-- ---------------------------------------------------------------------------------------------------------
create table ledger.artifact_resignatures (
  id uuid not null default app.uuid_v7(),
  target_kind text not null,
  target_id uuid not null,
  lab_org_id uuid,
  signing_key_ref text not null,
  replaced_key_ref text not null,
  sha256 char(64) not null,
  signature text not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_artifact_resignatures primary key (id),
  constraint fk_artifact_resignatures__signing_key_ref foreign key (signing_key_ref) references platform.signing_keys (key_ref),
  constraint fk_artifact_resignatures__replaced_key_ref foreign key (replaced_key_ref) references platform.signing_keys (key_ref),
  constraint uq_artifact_resignatures__target_key unique (target_kind, target_id, signing_key_ref),
  constraint ck_artifact_resignatures__target_kind check (target_kind in ('publication_artifact','project_ledger_export')),
  constraint ck_artifact_resignatures__tenant check ((target_kind = 'project_ledger_export') = (lab_org_id is not null)),
  constraint ck_artifact_resignatures__keys check (signing_key_ref <> replaced_key_ref),
  constraint ck_artifact_resignatures__sha256 check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_artifact_resignatures__signature check (signature ~ '^[A-Za-z0-9+/=_-]{40,200}$')
);
comment on table ledger.artifact_resignatures is 'Signatures appended after an artifact signing-key compromise (20 §5.1 ResignArtifacts). class:append_only; scope:staff, tenant rows to the tenant; retention:ledger_permanent';
create trigger artifact_resignatures__append_only before update or delete on ledger.artifact_resignatures
  for each row execute function platform.forbid_mutation();
create trigger artifact_resignatures__no_truncate before truncate on ledger.artifact_resignatures
  for each statement execute function platform.forbid_mutation();
alter table ledger.artifact_resignatures enable row level security;
alter table ledger.artifact_resignatures force row level security;
revoke all on ledger.artifact_resignatures from public, anon, authenticated, app_system, app_retention;
create policy artifact_resignatures__select__system on ledger.artifact_resignatures for select to app_system using (true);
create policy artifact_resignatures__select__writer on ledger.artifact_resignatures for select to writer_ledger using (true);
create policy artifact_resignatures__insert__writer on ledger.artifact_resignatures for insert to writer_ledger with check (true);
create policy artifact_resignatures__select__staff on ledger.artifact_resignatures for select to authenticated
  using ((select app.staff_can('ledger_metrics:read', lab_org_id)));
create policy artifact_resignatures__select__tenant on ledger.artifact_resignatures for select to authenticated
  using (target_kind = 'project_ledger_export' and (select app.has_lab_permission(lab_org_id, 'project_ledger:export')));
create policy artifact_resignatures__select__public on ledger.artifact_resignatures for select to anon, authenticated
  using (target_kind = 'publication_artifact' and exists (
    select 1 from ledger.publication_artifacts a join ledger.publications p on p.id = a.publication_id
     where a.id = target_id and p.status = 'published'));
grant select on ledger.artifact_resignatures to app_system, writer_ledger, authenticated, anon;
grant insert on ledger.artifact_resignatures to writer_ledger;
select platform.tag_columns('ledger.artifact_resignatures', 'internal', '{"lab_org_id":"tenant:confidential"}');

-- ---------------------------------------------------------------------------------------------------------
-- Two-person approvals (20 §6.1 `2p`): PublishMetric, RetireMetric, SchedulePublication and PublishQuarter need two
-- different people from complementary roles. The first person's approval is recorded here; the command completes when
-- a second, different person with the other role calls it for the same subject within the validity window. Rows are
-- append-only; a completed approval is recognised by the subject's state (published, retired, scheduled).
-- [decided in build: 20 names the 2p rule but no table for the first approval]
-- ---------------------------------------------------------------------------------------------------------
create table ledger.pending_approvals (
  id uuid not null default app.uuid_v7(),
  action text not null,
  subject_id uuid not null,
  requested_by uuid not null,
  requested_role text not null,
  payload jsonb not null default '{}'::jsonb,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_pending_approvals primary key (id),
  constraint fk_pending_approvals__requested_by foreign key (requested_by) references iam.users (id),
  constraint ck_pending_approvals__action check (action in ('publish_metric','retire_metric','schedule_publication','publish_quarter')),
  constraint ck_pending_approvals__requested_role check (requested_role in ('data_owner','legal_approver','comms_editor')),
  constraint ck_pending_approvals__payload check (jsonb_typeof(payload) = 'object')
);
create index ix_pending_approvals__action__subject_id on ledger.pending_approvals (action, subject_id, recorded_at desc);
comment on table ledger.pending_approvals is 'First-person approvals of two-person Ledger actions (20 §6.1). class:append_only; scope:staff; retention:ledger_permanent. requested_by is iam.users.id';
create trigger pending_approvals__append_only before update or delete on ledger.pending_approvals
  for each row execute function platform.forbid_mutation();
create trigger pending_approvals__no_truncate before truncate on ledger.pending_approvals
  for each statement execute function platform.forbid_mutation();
alter table ledger.pending_approvals enable row level security;
alter table ledger.pending_approvals force row level security;
revoke all on ledger.pending_approvals from public, anon, authenticated, app_system, app_retention;
create policy pending_approvals__select__system on ledger.pending_approvals for select to app_system using (true);
create policy pending_approvals__select__writer on ledger.pending_approvals for select to writer_ledger using (true);
create policy pending_approvals__insert__writer on ledger.pending_approvals for insert to writer_ledger with check (true);
create policy pending_approvals__select__staff on ledger.pending_approvals for select to authenticated
  using ((select app.staff_can('ledger_metrics:read')));
grant select on ledger.pending_approvals to app_system, writer_ledger, authenticated;
grant insert on ledger.pending_approvals to writer_ledger;
select platform.tag_columns('ledger.pending_approvals', 'internal', '{}');

-- ---------------------------------------------------------------------------------------------------------
-- Operational parameters (20 §2.4; proposed values, Data/Legal/Finance sign-off pending). C6.* belong to 25.
-- ---------------------------------------------------------------------------------------------------------
do $seed$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('ledger.project_min_n', 'int', null, '5'::jsonb, 'k for person-based units in lab audiences (20 §2.4).'),
      ('ledger.nonperson_min_n', 'int', null, '1'::jsonb, 'k for pay_run, item, batch and engagement units (20 §2.4).'),
      ('ledger.dominance_max_share_bps', 'bps', 'bps', '5000'::jsonb, 'Money sums are suppressed above this single-contributor share (20 §4.3 rule 3).'),
      ('ledger.reporting_currency', 'text', null, '"USD"'::jsonb, 'Conversion target at each pay run''s locked FX (20 §2.4).'),
      ('ledger.pay_med_min_paid_seconds', 'seconds', 'seconds', '18000'::jsonb, 'Minimum paid time for inclusion in LG-PAY-MED and LG-PAY-RANGE (20 §2.3).'),
      ('ledger.stale_after_days', 'int', 'days', '120'::jsonb, 'Figures older than this render as stale (M §0.2).'),
      ('ledger.live_value_retention_days', 'int', 'days', '35'::jsonb, 'Live, project and dry-run computations are purged after this long (20 §2.2).'),
      ('ledger.computation_timeout_ms', 'int', 'milliseconds', '60000'::jsonb, 'statement_timeout per metric function (20 §2.4).'),
      ('ledger.signoff_reminder_business_days', 'int', 'business_days', '3'::jsonb, 'Sign-off reminder before the freeze due date (20 §7).')
    ) as t(key, value_type, unit, value, description)
  loop
    insert into platform.config_parameters (key, owner_module, value_type, unit, description)
    values (r.key, 'ledger', r.value_type, r.unit, r.description)
    on conflict (key) do update set description = excluded.description, unit = excluded.unit
    returning id into v_id;
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, r.value, pg_catalog.now(), 'Proposed value from 20 §2.4', '00000000-0000-0000-0000-000000000000')
    on conflict (parameter_id, version_no) do nothing;
  end loop;
end
$seed$;

select platform.apply_schema_ownership('ledger');

revoke all on function ledger.fn_lg_app_sla_v1(text, date, date, timestamptz), ledger.fn_lg_app_sla_v1_inputs(text, date, date, timestamptz),
  ledger.fn_lg_chal_sla_v1(text, date, date, timestamptz), ledger.fn_lg_chal_sla_v1_inputs(text, date, date, timestamptz),
  ledger.fn_lg_hold_aged_v1(text, date, date, timestamptz), ledger.fn_lg_hold_aged_v1_inputs(text, date, date, timestamptz),
  ledger.fn_lg_levels_v1(text, date, date, timestamptz), ledger.fn_lg_levels_v1_inputs(text, date, date, timestamptz),
  ledger.function_sha256(text), ledger.public_metric_definition(text) from public;
grant execute on function ledger.fn_lg_app_sla_v1(text, date, date, timestamptz), ledger.fn_lg_app_sla_v1_inputs(text, date, date, timestamptz),
  ledger.fn_lg_chal_sla_v1(text, date, date, timestamptz), ledger.fn_lg_chal_sla_v1_inputs(text, date, date, timestamptz),
  ledger.fn_lg_hold_aged_v1(text, date, date, timestamptz), ledger.fn_lg_hold_aged_v1_inputs(text, date, date, timestamptz),
  ledger.fn_lg_levels_v1(text, date, date, timestamptz), ledger.fn_lg_levels_v1_inputs(text, date, date, timestamptz)
  to app_system;
grant execute on function ledger.function_sha256(text) to app_system, writer_ledger, authenticated;
grant execute on function ledger.public_metric_definition(text) to anon, authenticated, app_system;
