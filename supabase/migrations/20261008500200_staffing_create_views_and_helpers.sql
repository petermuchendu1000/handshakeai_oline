-- module: staffing
-- class: expand
-- forward-fix: views and helpers are replaced with `create or replace` in a later staffing migration; reporting-view columns are only ever added (20's dry_run contract, 34 §6.1).
--
-- Module 14, part 3 of 4: access views, the reporting views of the canonical catalogue (34 §6.3, 35 R-007,
-- R-008) and the RLS helper app.is_engaged_on, which staffing.placements now makes real (00 §5.3; the
-- fail-closed stub of the platform foundation is replaced here, per the build's database protocol).
--
-- Every view is `security_invoker = true, security_barrier = true` (00 §6, R-007). Reporting views are granted
-- to app_system only, so they may carry practitioner_id (14 §2.2 "Reporting views").

-- ---------------------------------------------------------------------------------------------------------
-- Access views
-- ---------------------------------------------------------------------------------------------------------

-- Public panel list (M-03, M-04, M-19, M-18): status and published wait only (14 §6.2, renamed by R-007).
create view staffing.public_panels_v with (security_invoker = true, security_barrier = true) as
  select p.id as panel_id, p.field_id, p.parent_panel_id, p.slug, p.display_name_key, p.intake_status,
         p.forecast_status, p.published_expected_on, p.published_expected_as_of
    from staffing.panels p
   where p.is_listed;
comment on view staffing.public_panels_v is 'Public panel facts: intake status and published (never shorter) expected wait (14 §6.2, LG-WAIT).';

-- The practitioner's own match explanations (14 §4.5.8, §6.2 `v_own_match_explanations`, suffix per R-007):
-- reasons meant for the practitioner only, the tier facts about themselves, never other people or rank.
create view staffing.own_match_explanations_v with (security_invoker = true, security_barrier = true) as
  select c.id as match_candidate_id, c.match_run_id, c.practitioner_id, c.eligibility,
         (select coalesce(jsonb_agg(g), '[]'::jsonb) from jsonb_array_elements(c.gate_results) g
           where not (g ->> 'passed')::boolean) as unmet_gates,
         (select coalesce(jsonb_agg(r), '[]'::jsonb) from jsonb_array_elements(c.reasons) r
           where r ->> 'audience' in ('practitioner','both')) as reasons,
         c.t2_preferred_met, c.t2_preferred_total, c.t2_band, c.t3_idle_priority, c.t3_days_waiting,
         c.t4_steps_done, c.t4_steps_total, c.status, c.offer_id, c.created_at
    from staffing.match_candidates c
   where c.practitioner_id = (select app.practitioner_id());
comment on view staffing.own_match_explanations_v is 'Own match facts for E-16, E-17, E-19 (14 §4.5.8); no rank, no other practitioners.';

-- ---------------------------------------------------------------------------------------------------------
-- Reporting views (34 §6.3)
-- ---------------------------------------------------------------------------------------------------------
create view staffing.rv_offers with (security_invoker = true, security_barrier = true) as
  select o.id as offer_id, o.engagement_id, o.lab_org_id, o.project_id, o.practitioner_id, o.status, o.sent_at,
         o.accepted_at, o.declined_at,
         (select r.pays_less from staffing.offer_revisions r
           where r.offer_id = o.id and r.revision_no = o.current_revision_no) as pays_less,
         o.below_private_minimum
    from staffing.offers o
   where o.status <> 'draft';
comment on view staffing.rv_offers is 'Row grain: offer (LG-OFFERED; 34 §6.3).';

-- Membership x status change: the instants each membership entered a state (the status history itself is in
-- the audit log and the DRs, 14 §2.2).
create view staffing.rv_panel_memberships with (security_invoker = true, security_barrier = true) as
  select m.id as membership_id, m.panel_id, m.practitioner_id, s.status, m.waitlisted_at, m.admitted_at,
         m.inactive_reason, s.recorded_at
    from staffing.panel_memberships m
    cross join lateral (values ('waitlisted', m.waitlisted_at),
                               ('admitted', m.admitted_at),
                               ('inactive', case when m.status = 'inactive' then m.updated_at end)) as s(status, recorded_at)
   where s.recorded_at is not null;
comment on view staffing.rv_panel_memberships is 'Row grain: membership x status change (LG-OFFERED denominator, admissions KPI; 34 §6.3).';

create view staffing.rv_placements with (security_invoker = true, security_barrier = true) as
  select p.id as placement_id, p.engagement_id, p.lab_org_id, p.project_id, p.field_id, p.practitioner_id, p.status,
         p.start_on, p.ready_at, p.ended_on, p.end_kind,
         (select min(s.confirmed_at) from staffing.panel_specs s where s.project_id = p.project_id) as first_spec_confirmed_at
    from staffing.placements p;
comment on view staffing.rv_placements is 'Row grain: placement (LG-TTFE, KPI-FILL-DAYS, KPI-FILL-RATE; 34 §6.3, §8).';

create view staffing.rv_placement_endings with (security_invoker = true, security_barrier = true) as
  select p.id as placement_id, n.id as ending_notice_id, p.lab_org_id, p.engagement_id, p.practitioner_id, n.kind,
         n.reason_code, n.notice_days_required, n.notice_days_given, n.shortfall_days, n.wind_down_minor, n.currency,
         n.issued_on, n.end_on, p.ended_on, p.end_kind
    from staffing.placements p
    join staffing.ending_notices n on n.placement_id = p.id and n.status = 'effective'
   where p.status = 'ended';
comment on view staffing.rv_placement_endings is 'Row grain: ended placement with its effective notice (LG-NOTICE; 34 §6.3).';

create view staffing.rv_rate_changes with (security_invoker = true, security_barrier = true) as
  select c.id as placement_rate_change_id, c.placement_id, c.lab_org_id, c.change_kind, c.old_rate_minor, c.new_rate_minor,
         c.effective_on, c.source, c.recorded_at
    from staffing.placement_rate_changes c;
comment on view staffing.rv_rate_changes is 'Row grain: locked-rate change; decreases cannot exist (LG-RATE-CHG; 34 §6.3).';

create view staffing.rv_expected_waits with (security_invoker = true, security_barrier = true) as
  select w.id as publication_id, w.panel_id, w.computed_expected_on, w.published_expected_on, w.horizon_weeks,
         w.actor_kind, w.recorded_at
    from staffing.expected_wait_publications w;
comment on view staffing.rv_expected_waits is 'Row grain: publication (LG-WAIT, wait accuracy; 34 §6.3).';

-- ---------------------------------------------------------------------------------------------------------
-- RLS helper app.is_engaged_on (00 §5.3): the practitioner holds a live placement on the engagement.
-- Owned by platform_owner like every app.* helper (35 R-086); reads staffing.placements through a kernel policy.
-- ---------------------------------------------------------------------------------------------------------
grant select on staffing.placements to platform_owner;
create policy placements__select__kernel on staffing.placements for select to platform_owner using (true);

create or replace function app.is_engaged_on(p_engagement_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_engagement_id is not null and exists (
    select 1 from staffing.placements p
     where p.engagement_id = p_engagement_id
       and p.practitioner_id = app.practitioner_id()
       and p.status in ('onboarding','active','ending'));
$$;
comment on function app.is_engaged_on(uuid) is 'The practitioner holds a live (onboarding, active or ending) placement on the engagement (00 §5.3; 14).';
alter function app.is_engaged_on(uuid) owner to platform_owner;
select platform.grant_helper_execute('app.is_engaged_on(uuid)'::regprocedure);

-- ---------------------------------------------------------------------------------------------------------
-- Grants on the views
-- ---------------------------------------------------------------------------------------------------------
revoke all on staffing.public_panels_v, staffing.own_match_explanations_v, staffing.rv_offers,
  staffing.rv_panel_memberships, staffing.rv_placements, staffing.rv_placement_endings, staffing.rv_rate_changes,
  staffing.rv_expected_waits from public, anon, authenticated;
grant select on staffing.public_panels_v to anon, authenticated, app_system;
grant select on staffing.own_match_explanations_v to authenticated;
grant select on staffing.rv_offers, staffing.rv_panel_memberships, staffing.rv_placements, staffing.rv_placement_endings,
  staffing.rv_rate_changes, staffing.rv_expected_waits to app_system;

select platform.apply_schema_ownership('staffing');
