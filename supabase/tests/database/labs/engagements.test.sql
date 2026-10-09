-- labs.engagements (13 §2.2, §3.13, §4.8, §4.9, §6.2): C3 Rate Lock and terms lock for every role
--   labs.c3_engagement_rate_cannot_decrease_any_role, labs.c3_rate_increase_requires_notice (L7),
--   labs.c2_end_date_only_extends (L8), labs.c13_listing_requires_sector, labs.c9_proctoring_requires_flag_and_scope
--   (scope part; the flag is a domain guard), labs.c14_protected_requires_categories_and_premium,
--   D-33 wind-down billing copied from the signed SOW (35 R-104), reads by audience, cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(26);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_world(:'lab_a') as w \gset
select tests.labs_world(:'lab_b') as wb \gset
select (:'w'::jsonb ->> 'project') as prj, (:'w'::jsonb ->> 'standard') as stn, (:'w'::jsonb ->> 'engagement') as eng \gset
select tests.make_staff(array['delivery_lead']) as dl \gset
select tests.make_practitioner() as prc \gset

-- Draft terms are editable.
select lives_ok(format($$ update labs.engagements set rate_minor = 8000, notice_days = 7 where id = %L $$, :'eng'), 'labs.engagements_draft_terms_editable');
update labs.engagements set rate_minor = 9000, notice_days = 14 where id = :'eng';
select tests.labs_open(:'eng');

-- L7: no role can lower the rate or change unit or currency after draft.
create function pg_temp.rate_lock(p_engagement uuid) returns text[] language plpgsql as $$
declare
  v_roles text[] := array['postgres','service_role','authenticated','anon','app_system','app_retention','writer_labs','writer_pay','writer_staffing'];
  v_role text; v_bad text[] := '{}'; v_rows int;
begin
  foreach v_role in array v_roles loop
    perform set_config('role', v_role, true);
    begin
      execute format('update labs.engagements set rate_minor = rate_minor - 1 where id = %L', p_engagement);
      get diagnostics v_rows = row_count;
      if v_rows > 0 then v_bad := v_bad || ('decrease as ' || v_role); end if;
    exception when others then null;
    end;
    begin
      execute format($q$ update labs.engagements set rate_unit = 'brief' where id = %L $q$, p_engagement);
      get diagnostics v_rows = row_count;
      if v_rows > 0 then v_bad := v_bad || ('unit change as ' || v_role); end if;
    exception when others then null;
    end;
    perform set_config('role', 'none', true);
  end loop;
  return v_bad;
end $$;
grant execute on function pg_temp.rate_lock(uuid) to public;
select is(pg_temp.rate_lock(:'eng'), '{}'::text[], 'labs.c3_engagement_rate_cannot_decrease_any_role');
select throws_like(format($$ update labs.engagements set rate_minor = 8999 where id = %L $$, :'eng'), '%LABS.RATE_DECREASE_FORBIDDEN%',
                   'labs.c3_engagement_rate_cannot_decrease_any_role (error code)');
select throws_like(format($$ update labs.engagements set currency = 'EUR' where id = %L $$, :'eng'), '%LABS.RATE_UNIT_CHANGE_REQUIRES_NEW_ENGAGEMENT%',
                   'labs.c3_engagement_currency_fixed_after_draft');
select throws_like(format($$ delete from labs.engagements where id = %L $$, :'eng'), '%LABS.TERMS_LOCKED%', 'labs.engagements_never_deleted');

-- L7: an increase needs a same-transaction rate_increase notice for the new amount.
select throws_like(format($$ update labs.engagements set rate_minor = 9500 where id = %L $$, :'eng'), '%LABS.RATE_INCREASE_REQUIRES_NOTICE%',
                   'labs.c3_rate_increase_requires_notice');
insert into labs.engagement_notices (lab_org_id, engagement_id, notice_type, title, what_changes, why, options, effective_at, notice_given_days,
                                     requires_acknowledgement, previous_rate_minor, new_rate_minor, author_role_label, decision_record_id,
                                     recipient_count, issued_by)
values (:'lab_a', :'eng', 'rate_increase', 'Rate increase', 'The rate rises to 95.00 USD per hour.', 'The client raised the budget for this work.',
        '[]', now() + interval '1 day', 1, false, 9000, 9500, 'Delivery lead', gen_random_uuid(), 0, gen_random_uuid());
select lives_ok(format($$ update labs.engagements set rate_minor = 9500 where id = %L $$, :'eng'), 'labs.c3_rate_increase_requires_notice (with notice)');

-- L8 and the terms lock: notice days only up, end date only later, monitoring, sector, Protected, Standard, wind-down billing frozen.
select throws_like(format($$ update labs.engagements set expected_end_on = expected_end_on - 1 where id = %L $$, :'eng'), '%LABS.TERMS_LOCKED%',
                   'labs.c2_end_date_only_extends');
select lives_ok(format($$ update labs.engagements set expected_end_on = expected_end_on + 30 where id = %L $$, :'eng'), 'labs.c2_end_date_only_extends (extension)');
select throws_like(format($$ update labs.engagements set notice_days = 13 where id = %L $$, :'eng'), '%LABS.TERMS_LOCKED%', 'labs.c2_notice_days_never_decrease_after_open');
select throws_like(format($$ update labs.engagements set sector_label = 'public_sector' where id = %L $$, :'eng'), '%LABS.TERMS_LOCKED%',
                   'labs.c13_sector_stated_at_start_is_kept');
select throws_like(format($$ update labs.engagements set wind_down_billing = 'billed_at_cost' where id = %L $$, :'eng'), '%LABS.TERMS_LOCKED%',
                   'labs.d33_wind_down_billing_frozen_after_draft');

-- C13, C9, C14 column rules.
select throws_like(format($$ insert into labs.engagements (lab_org_id, project_id, title, summary, brief_type_codes, requirements, standard_id,
                               rate_card_id, rate_method_version_id, rate_minor, rate_unit, currency, hours_per_week_min, hours_per_week_max,
                               expected_length_days, expected_start_on, expected_end_on, time_zone, notice_days, monitoring_policy, eligible_country_codes)
                             values (%L, %L, 't', 's', array['x'], '{}', %L, gen_random_uuid(), gen_random_uuid(), 1, 'hour', 'USD', 1, 2, 10,
                                     current_date, current_date + 10, 'UTC', 7, 'output_only', array['GB']::char(2)[]) $$, :'lab_a', :'prj', :'stn'),
                   '%sector_label%', 'labs.c13_listing_requires_sector');
select throws_like(format($$ update labs.engagements set monitoring_policy = 'proctored_disclosed' where id = %L $$,
                          tests.labs_engagement(:'lab_a', :'prj', :'stn')),
                   '%ck_engagements__proctoring_scope%', 'labs.c9_proctoring_requires_flag_and_scope (scope required)');
select throws_like(format($$ update labs.engagements set is_protected = true, protected_categories = array['graphic_violence'] where id = %L $$,
                          tests.labs_engagement(:'lab_a', :'prj', :'stn')),
                   '%ck_engagements__protected%', 'labs.c14_protected_requires_categories_and_premium (premium missing)');
select lives_ok(format($$ update labs.engagements set is_protected = true, protected_categories = array['graphic_violence'], protected_premium_bps = 1500
                         where id = %L $$, tests.labs_engagement(:'lab_a', :'prj', :'stn')),
                'labs.c14_protected_requires_categories_and_premium');

-- D-33 / R-104: opening needs the signed SOW's wind-down billing clause (absorbed in this world).
select tests.labs_engagement(:'lab_a', :'prj', :'stn', 'billed_at_cost') as eng_billed \gset
select throws_like(format($$ update labs.engagements set status = 'open', opened_at = now() where id = %L $$, :'eng_billed'),
                   '%LABS.WIND_DOWN_BILLING_MISMATCH%', 'labs.d33_engagement_wind_down_billing_copied_from_signed_sow');
select tests.labs_project(:'lab_a') as prj_unsigned \gset
select tests.labs_standard(:'lab_a', :'prj_unsigned') as stn_unsigned \gset
select throws_like(format($$ update labs.engagements set status = 'open', opened_at = now() where id = %L $$,
                          tests.labs_engagement(:'lab_a', :'prj_unsigned', :'stn_unsigned')),
                   '%LABS.ENGAGEMENT_NOT_OPENABLE%', 'labs.engagements_open_needs_signed_sow_and_working_phase');

-- Reads: tenant, staff, practitioner (fail-closed until 14), anon only through the public facts.
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_signer'), :'lab_a');
select ok(tests.visible_count('labs.engagements') >= 5, 'labs.rls.engagements_tenant_reads');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('labs.engagements'), 1, 'labs.rls.engagements_practitioner_reads_public_rows_only');
select tests.act_as_anon();
select throws_like($$ select lab_org_id from labs.engagements $$, '%permission denied%', 'labs.rls.engagements_anon_never_reads_tenant_id');
select is((select count(*)::int from labs.public_engagement_facts), 1, 'labs.rls.engagements_public_facts_for_live_listings');
select tests.reset_actor();
-- Public rows are public by design; the tenant check runs once the listing is archived (no longer public).
update labs.engagement_listings set status = 'closed', closed_at = now() where engagement_id = :'eng';
update labs.engagement_listings set status = 'archived', archived_at = now() where engagement_id = :'eng';
select tests.assert_cross_tenant_denied('labs.engagements', :'lab_a', :'lab_b');

select * from finish();
rollback;
