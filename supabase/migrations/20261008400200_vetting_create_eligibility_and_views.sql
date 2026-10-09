-- module: vetting
-- class: expand
-- forward-fix: views are replaced with `create or replace view` (columns only appended) or a new `_v2`/`rv_*_v2`; eligibility rows are never edited except the status-only supersede.
--
-- 12 Vetting & Qualification, part 3 of 3: jurisdiction eligibility (M-13, S-11, E-08; versioned, status-only
-- supersede), the eligibility check counter (D-64) and its definer writer, the access views (`_v`, 35 R-007) and
-- the reporting views (`rv_*`, 35 R-008, 34 §6.3), and the draft four-band score scheme (12 Q-7, default adopted
-- per 35 R-166; published by PublishScoreBandScheme with its two-person DR, never by a migration).

-- ---------------------------------------------------------------------------------------------------------
-- vetting.jurisdiction_eligibility: append-only versions; only `status` moves (current -> superseded).
-- [decided in build] `decision_record_id` (DR ELIGIBILITY/set, 12 §5) and `recorded_at/recorded_by` are added.
-- The guard trigger is `jurisdiction_eligibility__status_only` (not `__append_only`), because the writer needs
-- UPDATE on the `status` column for the supersede (12 §6.2).
-- ---------------------------------------------------------------------------------------------------------
create table vetting.jurisdiction_eligibility (
  id uuid not null default app.uuid_v7(),
  country_code char(2) not null,
  region_code text,
  version_no int not null,
  eligibility text not null,
  reason_category text,
  expected_on date,
  contracting_entity_ref text,
  public_note_key text,
  waitlist_allowed boolean not null,
  status text not null default 'current',
  set_by uuid not null,
  effective_at timestamptz not null,
  decision_record_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_jurisdiction_eligibility primary key (id),
  constraint ck_jurisdiction_eligibility__country_code check (country_code ~ '^[A-Z]{2}$'),
  constraint ck_jurisdiction_eligibility__region_code check (region_code is null or region_code ~ ('^' || country_code || '-[A-Z0-9]{1,3}$')),
  constraint ck_jurisdiction_eligibility__version_no check (version_no >= 1),
  constraint ck_jurisdiction_eligibility__eligibility check (eligibility in ('eligible','not_yet','not_possible')),
  constraint ck_jurisdiction_eligibility__reason_category check (reason_category in ('no_entity','no_payout_rail','classification_review','sanctions')),
  constraint ck_jurisdiction_eligibility__reason_required check (eligibility = 'eligible' or reason_category is not null),
  constraint ck_jurisdiction_eligibility__sanctions_no_waitlist check (reason_category is distinct from 'sanctions' or not waitlist_allowed),
  constraint ck_jurisdiction_eligibility__contracting_entity_ref check (contracting_entity_ref is null or char_length(contracting_entity_ref) <= 100),
  constraint ck_jurisdiction_eligibility__public_note_key check (public_note_key is null or public_note_key ~ '^[A-Za-z0-9_.-]{1,120}$'),
  constraint ck_jurisdiction_eligibility__status check (status in ('current','superseded'))
);
create unique index uq_jurisdiction_eligibility__version on vetting.jurisdiction_eligibility (country_code, coalesce(region_code, ''), version_no);
-- VET-16: one current row per country and region.
create unique index uq_jurisdiction_eligibility__one_current on vetting.jurisdiction_eligibility (country_code, coalesce(region_code, ''))
  where status = 'current';
comment on table vetting.jurisdiction_eligibility is 'Country and region eligibility (12 §2.2, §3.7). class:versioned_document (append-only versions; status-only supersede, trigger jurisdiction_eligibility__status_only); scope:public (current rows); retention:permanent';

create function vetting.jurisdiction_eligibility_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'APPEND_ONLY_VIOLATION: DELETE on vetting.jurisdiction_eligibility is not allowed' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'current' then
      raise exception 'VETTING.ELIGIBILITY_TRANSITION_INVALID: a new version is current' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if not (old.status = 'current' and new.status = 'superseded')
     or (pg_catalog.to_jsonb(new) - 'status') is distinct from (pg_catalog.to_jsonb(old) - 'status') then
    raise exception 'APPEND_ONLY_VIOLATION: only current -> superseded may change on vetting.jurisdiction_eligibility'
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger jurisdiction_eligibility__status_only before insert or update or delete on vetting.jurisdiction_eligibility
  for each row execute function vetting.jurisdiction_eligibility_guard();
create trigger jurisdiction_eligibility__no_truncate before truncate on vetting.jurisdiction_eligibility
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.eligibility_check_counts: daily counter, no personal data (D-64).
-- [decided in build] `id` is the primary key (MIG-PK) and the documented natural key is unique.
-- ---------------------------------------------------------------------------------------------------------
create table vetting.eligibility_check_counts (
  id uuid not null default app.uuid_v7(),
  day date not null,
  country_code char(2) not null,
  region_code text not null default '',
  result text not null,
  source text not null,
  count int not null default 0,
  constraint pk_eligibility_check_counts primary key (id),
  constraint uq_eligibility_check_counts__natural_key unique (day, country_code, region_code, result, source),
  constraint ck_eligibility_check_counts__country_code check (country_code ~ '^[A-Z]{2}$'),
  constraint ck_eligibility_check_counts__region_code check (region_code = '' or region_code ~ ('^' || country_code || '-[A-Z0-9]{1,3}$')),
  constraint ck_eligibility_check_counts__result check (result in ('eligible','not_yet','not_possible')),
  constraint ck_eligibility_check_counts__source check (source in ('m13','s11','e08','e01')),
  constraint ck_eligibility_check_counts__count check (count >= 0)
);
comment on table vetting.eligibility_check_counts is 'Daily eligibility-check counter (12 §2.2, D-64). class:projection (upsert-increment by vetting.bump_eligibility_count only); scope:staff eligibility:configure, 20 through rv_eligibility_requests; retention:400 days then monthly roll-up';

-- The only write path: `CheckEligibility` increments one counter (UTC day). Security definer, owned by vetting_owner.
create function vetting.bump_eligibility_count(p_country_code text, p_region_code text, p_result text, p_source text)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  insert into vetting.eligibility_check_counts as c (day, country_code, region_code, result, source, count)
  values ((pg_catalog.now() at time zone 'UTC')::date, p_country_code, coalesce(p_region_code, ''), p_result, p_source, 1)
  on conflict (day, country_code, region_code, result, source)
  do update set count = c.count + 1
  returning c.count into v_count;
  return v_count;
end;
$$;
comment on function vetting.bump_eligibility_count(text, text, text, text) is 'CheckEligibility counter (12 §2.2, D-64): increments the UTC-day row; the only write path to vetting.eligibility_check_counts.';

-- ---------------------------------------------------------------------------------------------------------
-- RLS (12 §6.2)
-- ---------------------------------------------------------------------------------------------------------
alter table vetting.jurisdiction_eligibility enable row level security;
alter table vetting.jurisdiction_eligibility force row level security;
alter table vetting.eligibility_check_counts enable row level security;
alter table vetting.eligibility_check_counts force row level security;

revoke all on vetting.jurisdiction_eligibility, vetting.eligibility_check_counts
  from public, anon, authenticated, app_system, app_retention;

grant select on vetting.jurisdiction_eligibility to anon, authenticated, app_system, writer_vetting;
grant insert, update (status) on vetting.jurisdiction_eligibility to writer_vetting;
create policy jurisdiction_eligibility__select__public on vetting.jurisdiction_eligibility for select to anon, authenticated
  using (status = 'current');
create policy jurisdiction_eligibility__select__staff on vetting.jurisdiction_eligibility for select to authenticated
  using ((select app.staff_can('eligibility:configure')));
create policy jurisdiction_eligibility__select__writer on vetting.jurisdiction_eligibility for select to writer_vetting using (true);
create policy jurisdiction_eligibility__insert__writer on vetting.jurisdiction_eligibility for insert to writer_vetting with check (true);
create policy jurisdiction_eligibility__update__writer on vetting.jurisdiction_eligibility for update to writer_vetting
  using (status = 'current') with check (status = 'superseded');
create policy jurisdiction_eligibility__select__system on vetting.jurisdiction_eligibility for select to app_system using (true);

grant select on vetting.eligibility_check_counts to authenticated, app_system;
grant select, insert, update on vetting.eligibility_check_counts to vetting_owner;
create policy eligibility_check_counts__select__staff on vetting.eligibility_check_counts for select to authenticated
  using ((select app.staff_can('eligibility:configure')));
create policy eligibility_check_counts__select__system on vetting.eligibility_check_counts for select to app_system using (true);
create policy eligibility_check_counts__select__kernel on vetting.eligibility_check_counts for select to vetting_owner using (true);
create policy eligibility_check_counts__insert__kernel on vetting.eligibility_check_counts for insert to vetting_owner with check (true);
create policy eligibility_check_counts__update__kernel on vetting.eligibility_check_counts for update to vetting_owner using (true) with check (true);

select platform.tag_columns('vetting.jurisdiction_eligibility', 'public',
  '{"set_by":"internal","decision_record_id":"internal","recorded_by":"internal","contracting_entity_ref":"internal"}');
select platform.tag_columns('vetting.eligibility_check_counts', 'internal');

-- ---------------------------------------------------------------------------------------------------------
-- Access views (`<name>_v`, security invoker and barrier, 35 R-007): RLS of the base tables applies to the caller.
-- ---------------------------------------------------------------------------------------------------------

-- E-05 / E-14 decision card: role, level and field of the decider only, never a person (D-40, VET-17).
create view vetting.my_decisions_v with (security_invoker = true, security_barrier = true) as
  select d.id, d.application_id, d.outcome, d.reason_code, d.band_code, d.qualification_result_id,
         d.decided_by_role_label, d.review_route, d.review_deadline_on, d.reapply_available_on,
         d.decision_record_id, d.cause, d.supersedes_decision_id, d.what_would_change_sha256, d.issued_at
    from vetting.vetting_decisions d
   where d.practitioner_id = (select app.practitioner_id());

-- Current grade per brief = latest row per (attempt, brief) (12 §2.2).
create view vetting.current_brief_grades_v with (security_invoker = true, security_barrier = true) as
  select distinct on (g.attempt_id, g.brief_id)
         g.id, g.attempt_id, g.brief_id, g.submission_id, g.review_id, g.status, g.criterion_bands, g.referee_id,
         g.supersedes_id, g.recorded_at
    from vetting.qualification_brief_grades g
   order by g.attempt_id, g.brief_id, g.recorded_at desc, g.id desc;

-- Current result per attempt = the result no revision supersedes (12 §2.2).
create view vetting.current_results_v with (security_invoker = true, security_barrier = true) as
  select r.id, r.attempt_id, r.practitioner_id, r.qualification_version_id, r.outcome, r.band_code, r.proposed_band_code,
         r.threshold_band_code, r.band_scheme_version, r.is_partially_graded, r.decided_by_kind, r.decided_by_role_label,
         r.decision_record_id, r.cause, r.supersedes_result_id, r.challenge_deadline_on, r.retake_available_on,
         r.valid_until, r.issued_at
    from vetting.qualification_results r
   where not exists (select 1 from vetting.qualification_results s where s.supersedes_result_id = r.id);

-- Texts about the practitioner (E-14 reasons, what would change; E-49 export).
create view vetting.texts_owner_v with (security_invoker = true, security_barrier = true) as
  select t.sha256, t.kind, t.body, t.recorded_at
    from vetting.vetting_texts t
   where t.practitioner_id = (select app.practitioner_id());

-- Texts for staff with applications:read (A-03).
create view vetting.texts_staff_v with (security_invoker = true, security_barrier = true) as
  select t.sha256, t.kind, t.body, t.practitioner_id, t.recorded_at
    from vetting.vetting_texts t
   where (select app.staff_can('applications:read'));

-- ---------------------------------------------------------------------------------------------------------
-- Reporting views (`rv_*`, 34 §6.1: security invoker and barrier, row grain, `select` to app_system only).
-- [decided in build] `rv_application_decisions` and `rv_qualification_outcomes` carry `application_id` (not a
-- practitioner id) so 20 can reach the region group through `rv_applications`; they are row grain (34 §6.1
-- rule 3) rather than pre-aggregated. Pauses and business days come from `platform.rv_sla_clock_history` by
-- `sla_clock_id`.
-- ---------------------------------------------------------------------------------------------------------
create view vetting.rv_applications with (security_invoker = true, security_barrier = true) as
  select a.id as application_id, a.practitioner_id, a.field_id, a.panel_id, a.engagement_id, a.target_type, a.source,
         a.created_at as started_at, a.completed_at,
         fd.issued_at as decided_at,
         cd.outcome,
         a.status, a.sla_clock_id, a.decision_due_on, a.is_overdue,
         (fd.issued_at is not null and not a.is_overdue) as within_sla,
         a.updated_at as recorded_at
    from vetting.applications a
    left join lateral (select d.issued_at from vetting.vetting_decisions d
                        where d.application_id = a.id and d.outcome <> 'need_info'
                        order by d.issued_at, d.id limit 1) fd on true
    left join vetting.vetting_decisions cd on cd.id = a.current_decision_id;

create view vetting.rv_application_decisions with (security_invoker = true, security_barrier = true) as
  select d.id as vetting_decision_id, d.application_id, d.field_id, a.panel_id, d.outcome, d.cause, d.reason_code,
         d.band_code, d.review_route, (d.second_approver_id is not null) as has_second_approver,
         a.completed_at, d.issued_at, a.decision_due_on, a.sla_clock_id, a.is_overdue,
         (not a.is_overdue) as within_sla, d.recorded_at
    from vetting.vetting_decisions d
    join vetting.applications a on a.id = d.application_id;

create view vetting.rv_qualification_time with (security_invoker = true, security_barrier = true) as
  select t.id as attempt_id, t.qualification_version_id, t.qualification_id, q.field_id, v.format,
         v.estimate_min_seconds, v.estimate_max_seconds, v.brief_count, t.status, t.counts_toward_limit,
         t.graded_brief_count, t.excluded_brief_count, t.started_at, t.submitted_at, t.updated_at as recorded_at
    from vetting.qualification_attempts t
    join vetting.qualification_versions v on v.id = t.qualification_version_id
    join vetting.qualifications q on q.id = t.qualification_id;

create view vetting.rv_qualification_outcomes with (security_invoker = true, security_barrier = true) as
  select r.id as qualification_result_id, r.attempt_id, t.application_id, t.qualification_id, r.qualification_version_id,
         q.field_id, r.outcome, r.band_code, r.threshold_band_code, r.band_scheme_version, r.cause, r.is_partially_graded,
         r.decided_by_kind,
         not exists (select 1 from vetting.qualification_results s where s.supersedes_result_id = r.id) as is_current,
         r.issued_at, r.recorded_at
    from vetting.qualification_results r
    join vetting.qualification_attempts t on t.id = r.attempt_id
    join vetting.qualifications q on q.id = t.qualification_id;

create view vetting.rv_eligibility_requests with (security_invoker = true, security_barrier = true) as
  select c.id as eligibility_check_count_id, c.day, c.country_code, nullif(c.region_code, '') as region_code, c.result,
         c.source, c.count
    from vetting.eligibility_check_counts c
   where c.result <> 'eligible';

revoke all on vetting.my_decisions_v, vetting.current_brief_grades_v, vetting.current_results_v, vetting.texts_owner_v,
  vetting.texts_staff_v, vetting.rv_applications, vetting.rv_application_decisions, vetting.rv_qualification_time,
  vetting.rv_qualification_outcomes, vetting.rv_eligibility_requests from public, anon, authenticated;
grant select on vetting.my_decisions_v, vetting.current_brief_grades_v, vetting.current_results_v, vetting.texts_owner_v,
  vetting.texts_staff_v to authenticated, app_system, writer_vetting;
grant select on vetting.rv_applications, vetting.rv_application_decisions, vetting.rv_qualification_time,
  vetting.rv_qualification_outcomes, vetting.rv_eligibility_requests to app_system;

-- ---------------------------------------------------------------------------------------------------------
-- Reference data: the four-band scheme proposed in 12 Q-7 (D-61 default, 35 R-166), as a draft. Publication is
-- PublishScoreBandScheme (data_owner + qa_lead, DR QUAL-DEF/band_scheme). Insert-or-ignore by natural key.
-- ---------------------------------------------------------------------------------------------------------
insert into vetting.score_band_schemes (code, version_no, status, bands, min_n_to_show)
values ('four_band_standard', 1, 'draft', jsonb_build_array(
    jsonb_build_object('code', 'below_standard', 'label', 'Below standard', 'rank', 1, 'practitioner_label', 'Below standard'),
    jsonb_build_object('code', 'approaching',    'label', 'Approaching',    'rank', 2, 'practitioner_label', 'Approaching'),
    jsonb_build_object('code', 'meets',          'label', 'Meets',          'rank', 3, 'practitioner_label', 'Meets'),
    jsonb_build_object('code', 'exceeds',        'label', 'Exceeds',        'rank', 4, 'practitioner_label', 'Exceeds')), 1)
on conflict (code, version_no) do nothing;

select platform.apply_schema_ownership('vetting');

revoke all on function vetting.jurisdiction_eligibility_guard() from public;
revoke all on function vetting.bump_eligibility_count(text, text, text, text) from public;
-- CheckEligibility is public and server-rendered (12 §5.2); it runs as anon, authenticated or app_system.
grant execute on function vetting.bump_eligibility_count(text, text, text, text) to anon, authenticated, app_system, writer_vetting;
