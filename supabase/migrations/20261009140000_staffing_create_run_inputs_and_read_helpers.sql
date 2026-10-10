-- module: staffing
-- class: expand
-- forward-fix: the table is never dropped (append-only; a wrong snapshot is superseded by a new run); helper
-- functions are replaced with `create or replace` in a later staffing migration.
--
-- Module 14 build, part 1 of 1 (range 20261009140000–20261009149999):
--   1. staffing.match_run_inputs: the stored input snapshot of every match run, so ReplayMatchRun re-evaluates
--      from what the run actually read (14 §4.5.10 "re-evaluates from stored snapshots (kept with the run)";
--      test `staffing.match_run_replay_is_identical`). The run keeps only input_sha256; the snapshot hashes to it.
--   2. Narrow `security definer` read helpers (37 §3: system-only rows are never widened for a query):
--        staffing.engagement_staffing_counts  GetEngagementStaffingCounts (L-04, M-04, M-05): counts only (X10).
--        staffing.panel_builder_counts        GetPanelBuilder forming stages (L-07): counts only (C20, X10).
--        staffing.invite_by_code              GetInvite (M-18): display fields of one code, never the referrer id.
--        staffing.own_run_summary             GetMatchExplanation (E-16, E-19): run-level counts for a run the
--                                             caller was evaluated in; never another person's row.
--      Each checks its caller inside (staff grant, lab permission, own row or system) and returns no identifier
--      of any practitioner.

-- ---------------------------------------------------------------------------------------------------------
-- 1. staffing.match_run_inputs (append-only)
-- ---------------------------------------------------------------------------------------------------------
create table staffing.match_run_inputs (
  id uuid not null default app.uuid_v7(),
  match_run_id uuid not null,
  lab_org_id uuid not null,
  snapshot jsonb not null,
  snapshot_sha256 char(64) not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_match_run_inputs primary key (id),
  constraint uq_match_run_inputs__match_run_id unique (match_run_id),
  constraint fk_match_run_inputs__match_run_id foreign key (lab_org_id, match_run_id) references staffing.match_runs (lab_org_id, id),
  constraint ck_match_run_inputs__snapshot check (jsonb_typeof(snapshot) = 'object'),
  constraint ck_match_run_inputs__snapshot_sha256 check (snapshot_sha256 ~ '^[0-9a-f]{64}$')
);
comment on table staffing.match_run_inputs is 'Input snapshot of a match run for replay (14 §4.5.10, I-14). class:append_only; scope:staff (matching:read); retention:match_run';
create trigger match_run_inputs__append_only before update or delete on staffing.match_run_inputs
  for each row execute function platform.forbid_mutation();
create trigger match_run_inputs__no_truncate before truncate on staffing.match_run_inputs
  for each statement execute function platform.forbid_mutation();

alter table staffing.match_run_inputs enable row level security;
alter table staffing.match_run_inputs force row level security;
revoke all on staffing.match_run_inputs from public, anon, authenticated;
grant select on staffing.match_run_inputs to app_system;
create policy match_run_inputs__select__system on staffing.match_run_inputs for select to app_system using (true);
grant select, insert on staffing.match_run_inputs to writer_staffing;
create policy match_run_inputs__select__writer on staffing.match_run_inputs for select to writer_staffing using (true);
create policy match_run_inputs__insert__writer on staffing.match_run_inputs for insert to writer_staffing with check (true);
grant select on staffing.match_run_inputs to authenticated;
create policy match_run_inputs__select__staff on staffing.match_run_inputs for select to authenticated
  using ((select app.staff_can('matching:read', lab_org_id)));
select platform.tag_columns('staffing.match_run_inputs', 'pii:indirect', '{"id":"internal","match_run_id":"internal","lab_org_id":"tenant:confidential","snapshot_sha256":"internal","recorded_by":"internal"}');

-- ---------------------------------------------------------------------------------------------------------
-- 1b. The practitioner's recorded agreement to withdraw an issued notice (35 R-060, E-40 "Keep my engagement").
--     WithdrawEndingNotice reads it; the ending_notices guard leaves the column writable after issue (receipt
--     facts only), and the DR it names is the agreement itself.
-- ---------------------------------------------------------------------------------------------------------
alter table staffing.ending_notices add column practitioner_agreement_dr_id uuid;
comment on column staffing.ending_notices.practitioner_agreement_dr_id is 'internal: DR of the practitioner''s agreement to withdraw this notice (R-060); null until they agree.';

-- ---------------------------------------------------------------------------------------------------------
-- 2. Read helpers
-- ---------------------------------------------------------------------------------------------------------

-- Places, open offers and placements by stage on one engagement (X10: counts only, the caller suppresses).
create or replace function staffing.engagement_staffing_counts(p_lab_org_id uuid, p_engagement_id uuid)
returns table (open_offers int, onboarding int, active int, ending int, ended int, early_endings int)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (app.is_system()
          or app.has_lab_permission(p_lab_org_id, 'staffing:read')
          or app.staff_can('placements:read', p_lab_org_id)) then
    return;
  end if;
  return query
    select (select count(*)::int from staffing.offers o
             where o.lab_org_id = p_lab_org_id and o.engagement_id = p_engagement_id and o.status in ('sent','accepted')),
           count(*) filter (where p.status = 'onboarding')::int,
           count(*) filter (where p.status = 'active')::int,
           count(*) filter (where p.status = 'ending')::int,
           count(*) filter (where p.status = 'ended')::int,
           count(*) filter (where p.status = 'ended' and p.end_kind in ('early_end','immediate_stop','cancel_before_start'))::int
      from staffing.placements p
     where p.lab_org_id = p_lab_org_id and p.engagement_id = p_engagement_id;
end;
$$;
comment on function staffing.engagement_staffing_counts(uuid, uuid) is
  'GetEngagementStaffingCounts read helper (14 §5.2): stage counts of one engagement for lab staffing:read, staff placements:read or system; no identifiers.';

-- Forming stages of a project's panel (L-07): admitted to the field panel, with availability, then offers and
-- placements on the project's engagements. Counts only; the caller applies suppressSmallN.
create or replace function staffing.panel_builder_counts(p_lab_org_id uuid, p_project_id uuid, p_field_id uuid)
returns table (admitted int, with_availability int, invited int, onboarding int, ready int, active int)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (app.is_system()
          or app.has_lab_permission(p_lab_org_id, 'panel_specs:read')
          or app.staff_can('matching:read', p_lab_org_id)) then
    return;
  end if;
  return query
    select (select count(*)::int from staffing.panel_memberships m join staffing.panels pn on pn.id = m.panel_id
             where pn.field_id = p_field_id and m.status = 'admitted'),
           (select count(*)::int from staffing.panel_memberships m join staffing.panels pn on pn.id = m.panel_id
              join staffing.candidate_features f on f.practitioner_id = m.practitioner_id
             where pn.field_id = p_field_id and m.status = 'admitted' and coalesce(f.available_weekly_seconds, 0) > f.committed_weekly_seconds),
           (select count(*)::int from staffing.offers o
             where o.lab_org_id = p_lab_org_id and o.project_id = p_project_id and o.status in ('sent','accepted')),
           (select count(*)::int from staffing.placements p
             where p.lab_org_id = p_lab_org_id and p.project_id = p_project_id and p.status = 'onboarding' and p.ready_at is null),
           (select count(*)::int from staffing.placements p
             where p.lab_org_id = p_lab_org_id and p.project_id = p_project_id and p.status = 'onboarding' and p.ready_at is not null),
           (select count(*)::int from staffing.placements p
             where p.lab_org_id = p_lab_org_id and p.project_id = p_project_id and p.status in ('active','ending'));
end;
$$;
comment on function staffing.panel_builder_counts(uuid, uuid, uuid) is
  'GetPanelBuilder read helper (14 §4.4, L-07): forming-stage counts for lab panel_specs:read, staff matching:read or system; no identifiers (C20, X10).';

-- One referral code's public facts (M-18). Never the referrer's practitioner id or note.
create or replace function staffing.invite_by_code(p_code text)
returns table (referral_code_id uuid, status text, referrer_display text, panel_id uuid, engagement_id uuid,
               bonus_terms_version_ref text)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.status, c.referrer_display, c.panel_id, c.engagement_id, c.bonus_terms_version_ref
    from staffing.referral_codes c
   where p_code ~ '^[0-9A-HJKMNP-TV-Z]{10}$' and c.code = p_code;
$$;
comment on function staffing.invite_by_code(text) is
  'GetInvite read helper (14 §6.2 referral_codes__select__public_code): display facts of one code; no referrer id.';

-- Run-level counts of the latest completed run on an engagement in which the caller was evaluated (E-16, E-19
-- "Offers went to 6 practitioners for 6 places"). The caller's own row is read through RLS; this adds only counts.
create or replace function staffing.own_run_summary(p_engagement_id uuid)
returns table (match_run_id uuid, places_open int, eligible_n int, offered_n int, offered_all_preferred_n int)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.places_open, r.eligible_n,
         (select count(*)::int from staffing.match_candidates c where c.match_run_id = r.id and c.status = 'offered'),
         (select count(*)::int from staffing.match_candidates c where c.match_run_id = r.id and c.status = 'offered' and c.t2_band = 3)
    from staffing.match_runs r
   where r.engagement_id = p_engagement_id
     and r.status = 'completed'
     and exists (select 1 from staffing.match_candidates mine
                  where mine.match_run_id = r.id and mine.practitioner_id = app.practitioner_id())
   order by r.started_at desc
   limit 1;
$$;
comment on function staffing.own_run_summary(uuid) is
  'GetMatchExplanation read helper (14 §4.5.8): counts of the latest completed run the caller was evaluated in; never another practitioner.';

-- The practitioner's own projection row (E-16 live explanation, E-17 private-minimum note): their own facts only.
create or replace function staffing.own_candidate_features()
returns setof staffing.candidate_features
language sql
stable
security definer
set search_path = ''
as $$
  select f.* from staffing.candidate_features f where f.practitioner_id = app.practitioner_id();
$$;
comment on function staffing.own_candidate_features() is
  'ListBoardForPractitioner read helper (14 §4.5.8): the caller''s own candidate_features row; nobody else''s.';

-- Idle admitted members of a panel (A-05 idle check, F1): admitted, with free capacity, not offered for
-- `p_idle_days`. candidate_features is system-and-writer only (14 §6.2), so the SetPanelIntake guard reads this
-- count through a definer that checks the staff permission; it returns a number, never an identifier.
create or replace function staffing.panel_idle_count(p_panel_id uuid, p_idle_days int)
returns int
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_n int;
begin
  if not (app.is_system() or app.staff_can('panels:configure', null)) then
    return 0;
  end if;
  select count(*)::int into v_n
    from staffing.panel_memberships m
    join staffing.candidate_features f on f.practitioner_id = m.practitioner_id
   where m.panel_id = p_panel_id and m.status = 'admitted'
     and coalesce(f.available_weekly_seconds, 0) > f.committed_weekly_seconds
     and coalesce(f.last_offered_at, f.first_admitted_at, m.admitted_at) <= pg_catalog.now() - pg_catalog.make_interval(days => p_idle_days);
  return coalesce(v_n, 0);
end;
$$;
comment on function staffing.panel_idle_count(uuid, int) is
  'SetPanelIntake idle check (14 §3.1, F1): count of idle admitted members for staff panels:configure or system; no identifiers.';

-- The owner role reads the tables the helpers count (forced RLS applies to owners too).
create policy panels__select__helper on staffing.panels for select to staffing_owner using (true);
create policy panel_memberships__select__helper on staffing.panel_memberships for select to staffing_owner using (true);
create policy candidate_features__select__helper on staffing.candidate_features for select to staffing_owner using (true);
create policy offers__select__helper on staffing.offers for select to staffing_owner using (true);
create policy match_runs__select__helper on staffing.match_runs for select to staffing_owner using (true);
create policy match_candidates__select__helper on staffing.match_candidates for select to staffing_owner using (true);
create policy referral_codes__select__helper on staffing.referral_codes for select to staffing_owner using (true);

select platform.apply_schema_ownership('staffing');

revoke all on function staffing.engagement_staffing_counts(uuid, uuid) from public;
revoke all on function staffing.panel_builder_counts(uuid, uuid, uuid) from public;
revoke all on function staffing.invite_by_code(text) from public;
revoke all on function staffing.own_run_summary(uuid) from public;
revoke all on function staffing.own_candidate_features() from public;
grant execute on function staffing.own_candidate_features() to authenticated;
grant execute on function staffing.engagement_staffing_counts(uuid, uuid) to authenticated, app_system;
grant execute on function staffing.panel_builder_counts(uuid, uuid, uuid) to authenticated, app_system;
grant execute on function staffing.invite_by_code(text) to anon, authenticated, app_system;
grant execute on function staffing.own_run_summary(uuid) to authenticated;
revoke all on function staffing.panel_idle_count(uuid, int) from public;
grant execute on function staffing.panel_idle_count(uuid, int) to authenticated, app_system;
