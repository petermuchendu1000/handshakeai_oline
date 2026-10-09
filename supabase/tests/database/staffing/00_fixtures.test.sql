-- Module 14 fixtures (33 §6.5 "module fixture helper"). Applied WITHOUT a wrapping transaction, like 000_setup.sql,
-- so the helpers persist for the staffing test files that follow it in the run (files run in path order).
-- Every helper inserts rows as the migration role through the module's own tables and triggers; canary values only.
create extension if not exists pgtap with schema extensions;

-- Country used by waitlist fixtures (platform.countries holds no seed rows at this milestone).
create or replace function tests.stf_country(p_code char(2) default 'GB')
returns char(2)
language sql
as $$
  insert into platform.countries (code, name, region_group, default_currency)
  values (p_code, 'Test country ' || p_code, 'test_region', 'USD')
  on conflict (code) do nothing;
  select p_code;
$$;

-- A listed panel; open intakes have a current forecast and places.
create or replace function tests.stf_panel(p_open boolean default false, p_places int default 0)
returns uuid
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into staffing.panels (id, field_id, slug, display_name_key, intake_status, places_remaining, forecast_status,
                               forecast_as_of, computed_expected_on, published_expected_on, is_listed)
  values (v_id, gen_random_uuid(), 'panel-' || substr(replace(v_id::text, '-', ''), 1, 12), 'panel.test',
          case when p_open then 'open' else 'waitlist_only' end, case when p_open then greatest(p_places, 1) else 0 end,
          case when p_open then 'current' else 'none' end, case when p_open then now() end,
          current_date + 14, current_date + 21, true);
  return v_id;
end;
$$;

create or replace function tests.stf_membership(p_panel uuid, p_practitioner uuid, p_status text default 'admitted')
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  insert into staffing.panel_memberships (panel_id, practitioner_id, status, vetting_decision_id, application_id,
                                          waitlisted_at, waitlist_position, admitted_at, inactive_reason, decision_record_id)
  values (p_panel, p_practitioner, p_status, gen_random_uuid(), gen_random_uuid(),
          case when p_status = 'waitlisted' then now() end, case when p_status = 'waitlisted' then 1 end,
          case when p_status = 'admitted' then now() end, case when p_status = 'inactive' then 'practitioner_left' end,
          gen_random_uuid())
  returning id into v_id;
  return v_id;
end;
$$;

-- OfferTerms v1 (14 §4.7) with the facts the database checks.
create or replace function tests.stf_terms(p_rate bigint default 9500, p_notice int default 14,
                                           p_doc_sha256 text default repeat('d', 64), p_sector text default 'Frontier AI lab',
                                           p_monitoring text default 'output_only_work_log', p_currency text default 'USD',
                                           p_unit text default 'hour')
returns jsonb
language sql
as $$
  select jsonb_build_object(
    'engagement', jsonb_build_object('id', 'eng_test', 'title', 'Test engagement', 'sectorLabel', p_sector, 'clientName', null),
    'rate', jsonb_build_object('amountMinor', p_rate::text, 'currency', p_currency, 'unit', p_unit,
                               'rateCardId', '0192f2a0-0000-7000-8000-00000000c0de', 'rateMethodVersionId', '0192f2a0-0000-7000-8000-00000000c0df',
                               'rateLock', true),
    'hours', jsonb_build_object('expectedWeeklySeconds', 54000, 'maxWeeklySeconds', 72000),
    'dates', jsonb_build_object('startOn', '2026-11-02', 'plannedEndOn', null, 'timeZone', 'Europe/London'),
    'ending', jsonb_build_object('noticeDays', p_notice, 'windDownExampleMinor', '285000', 'windDownRuleVersion', 'wd_v1'),
    'work', jsonb_build_object('briefTypes', jsonb_build_array('pairwise'), 'standardVersionId', '0192f2a0-0000-7000-8000-00000000c0e0',
                               'refereeReviewRateBps', 1000),
    'monitoring', jsonb_build_object('policy', p_monitoring, 'proctoringDisclosureRef', null),
    'pay', jsonb_build_object('payoutSchedule', 'biweekly', 'paidActivities', jsonb_build_array('briefs'), 'overrunCapBps', 20000),
    'documents', jsonb_build_array(
      jsonb_build_object('kind', 'engagement_terms', 'versionRef', 'lgv_terms_v1', 'sha256', p_doc_sha256,
                         'summaryVersionRef', 'sum_terms_v1', 'pages', 3)),
    'protected', null,
    'contacts', jsonb_build_object('engagementLeadStaffId', '0192f2a0-0000-7000-8000-00000000c0e1', 'supportRoute', 'E-53'));
$$;

create or replace function tests.stf_terms_sha256(p_terms jsonb)
returns char(64)
language sql
as $$ select standing.sha256_hex(standing.jcs(p_terms)); $$;

-- A draft offer with revision 1; p_status 'sent' or 'accepted' moves it on (acceptance binds revision 1).
create or replace function tests.stf_offer(p_lab uuid, p_practitioner uuid, p_status text default 'draft',
                                           p_terms jsonb default null, p_engagement uuid default null)
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
  v_terms jsonb := coalesce(p_terms, tests.stf_terms());
begin
  insert into staffing.offers (ref, lab_org_id, engagement_id, project_id, practitioner_id, manual_reason_code)
  values (app.new_ref('OF'), p_lab, coalesce(p_engagement, gen_random_uuid()), gen_random_uuid(), p_practitioner,
          'MATCH-SKIP/start_date_conflict_confirmed')
  returning id into v_id;
  insert into staffing.offer_revisions (lab_org_id, offer_id, revision_no, terms, terms_sha256, pays_less, wind_down_example_minor)
  values (p_lab, v_id, 1, v_terms, tests.stf_terms_sha256(v_terms), false, 285000);
  if p_status in ('sent','accepted') then
    update staffing.offers set status = 'sent', sent_at = now(), sent_by = gen_random_uuid(), expires_at = now() + interval '7 days',
                               place_reserved = true
     where id = v_id;
  end if;
  if p_status = 'accepted' then
    update staffing.offers set status = 'accepted', accepted_at = now(), accepted_revision_no = current_revision_no,
                               monitoring_policy_ack_version_ref = 'M-11@1'
     where id = v_id;
  end if;
  return v_id;
end;
$$;

-- A placement on an accepted offer (rate locked from the accepted revision).
create or replace function tests.stf_placement(p_lab uuid, p_practitioner uuid, p_rate bigint default 9500,
                                               p_status text default 'active', p_engagement uuid default null)
returns uuid
language plpgsql
as $$
declare
  v_offer uuid := tests.stf_offer(p_lab, p_practitioner, 'accepted', tests.stf_terms(p_rate), p_engagement);
  v_offer_row staffing.offers;
  v_rev uuid;
  v_id uuid;
begin
  select * into v_offer_row from staffing.offers where id = v_offer;
  select id into v_rev from staffing.offer_revisions where offer_id = v_offer and revision_no = 1;
  insert into staffing.placements (lab_org_id, offer_id, accepted_revision_id, practitioner_id, engagement_id, project_id, field_id,
                                   status, locked_rate_minor, rate_unit, currency, rate_card_id, rate_method_version_id,
                                   expected_weekly_seconds, max_weekly_seconds, notice_days, time_zone, start_on, ready_at,
                                   locked_at, lock_decision_record_id)
  values (p_lab, v_offer, v_rev, p_practitioner, v_offer_row.engagement_id, v_offer_row.project_id, gen_random_uuid(),
          'onboarding', p_rate, 'hour', 'USD', gen_random_uuid(), gen_random_uuid(), 54000, 72000, 14, 'Europe/London',
          current_date - 7, null, now(), gen_random_uuid())
  returning id into v_id;
  update staffing.offers set place_reserved = false where id = v_offer;
  if p_status in ('active','ending','ended') then
    update staffing.placements set status = 'active', ready_at = now() where id = v_id;
  end if;
  return v_id;
end;
$$;

create or replace function tests.stf_batch(p_lab uuid, p_reason text default 'ENG-END/project_complete',
                                           p_requires_second boolean default false)
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  insert into staffing.ending_notice_batches (lab_org_id, project_id, scope, reason_code, reasoning_sha256, proposed_end_on,
                                              requires_second_approver, currency, contact_staff_id, prepared_by, template_version_id)
  values (p_lab, gen_random_uuid(), case when p_reason = 'ENG-END/quality' then 'named' else 'project' end, p_reason,
          repeat('a', 64), current_date + 14, p_requires_second or p_reason = 'ENG-END/quality', 'USD',
          gen_random_uuid(), gen_random_uuid(), gen_random_uuid())
  returning id into v_id;
  return v_id;
end;
$$;

-- A pending notice; p_issue issues it (with the DR and, for quality reasons, the account review).
create or replace function tests.stf_notice(p_lab uuid, p_batch uuid, p_placement uuid, p_shortfall int default 0,
                                            p_wind_down bigint default 0, p_issue boolean default true,
                                            p_reason text default 'ENG-END/project_complete')
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
  v_prc uuid;
begin
  select practitioner_id into v_prc from staffing.placements where id = p_placement;
  insert into staffing.ending_notices (ref, lab_org_id, batch_id, placement_id, practitioner_id, kind, reason_code, end_on,
                                       notice_days_required, shortfall_days, expected_hours_basis, expected_weekly_seconds_offer,
                                       wind_down_minor, currency, wind_down_calc_sha256, wind_down_rule_version, evidence_ids,
                                       contact_staff_id)
  values (app.new_ref('EN'), p_lab, p_batch, p_placement, v_prc, case when p_shortfall > 0 then 'early_end' else 'planned_end' end,
          p_reason, current_date + 14 - p_shortfall, 14, p_shortfall, 'higher_of', 54000, p_wind_down, 'USD',
          case when p_shortfall > 0 then repeat('c', 64) end, 'wd_v1',
          case when p_reason = 'ENG-END/quality' then array[gen_random_uuid()] else '{}'::uuid[] end, gen_random_uuid())
  returning id into v_id;
  if p_issue then
    update staffing.ending_notices
       set status = 'issued', issued_at = now(), issued_on = current_date, decision_record_id = gen_random_uuid(),
           account_review_id = case when p_reason = 'ENG-END/quality' then gen_random_uuid() end
     where id = v_id;
  end if;
  return v_id;
end;
$$;

grant execute on all functions in schema tests to public;

select plan(1);
select pass('staffing.fixtures');
select * from finish();
