-- 25 Protected Assignments (C14) and welfare (C15): opt-in, caps that only lower, the exposure allowance, and
-- individual welfare data readable only by the practitioner and the Welfare lead.
begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc_other \gset
select tests.make_staff(array['welfare_lead']) as wlead \gset
select tests.make_staff(array['delivery_lead']) as dlead \gset
select tests.make_staff(array['ts_lead']) as lead \gset
select gen_random_uuid() as eng \gset

-- C14 defaults: 2 h a day, 8 h a week, approved by a second person.
select tests.act_as_writer('ops');
insert into ops.commitment_parameters (param_key, commitment_id, version_no, value, value_type, is_weakening, effective_from,
                                       rationale_sha256, proposed_by)
values ('C14.default_daily_exposure_cap_seconds', (select id from ops.commitments where code = 'C14'), 1, '7200', 'seconds', false, now(), repeat('a', 64), :'lead'),
       ('C14.default_weekly_exposure_cap_seconds', (select id from ops.commitments where code = 'C14'), 1, '28800', 'seconds', false, now(), repeat('a', 64), :'lead');
update ops.commitment_parameters set status = 'approved', approved_by = :'wlead', approved_at = now(), dr_id = gen_random_uuid()
 where param_key like 'C14.default_%';
insert into ops.protected_categories (category_key, label_key, description_key, severity)
values ('graphic_violence', 'ops.category.graphic_violence', 'ops.category.graphic_violence.description', 'high'),
       ('self_harm', 'ops.category.self_harm', 'ops.category.self_harm.description', 'severe');
select tests.reset_actor();

create function pg_temp.allowance(p_categories text[], p_estimate int) returns text language plpgsql as $$
declare r record;
begin
  perform tests.act_as_system();
  select * into r from ops.get_exposure_allowance(current_setting('test.prc')::uuid, current_setting('test.eng')::uuid, p_categories, p_estimate);
  perform tests.reset_actor();
  return r.allowed::text || ':' || r.reason;
end $$;
grant execute on function pg_temp.allowance(text[], int) to public;
select set_config('test.prc', :'prc', true) as _p, set_config('test.eng', :'eng', true) as _e \gset

select is(pg_temp.allowance(array['graphic_violence'], 600), 'false:not_opted_in',
          'ops.c14.opt_in_required: no Protected brief without a current opt-in');

-- Consents: consecutive versions, active categories, personal caps never above the default.
select tests.act_as_writer('ops');
select throws_like(format($$ insert into ops.protected_consents (practitioner_id, version_no, action, status, categories, personal_daily_cap_seconds,
                               consent_document_version_id, source_page_id)
                             values (%L, 1, 'opt_in', 'opted_in', '{graphic_violence}', 99999, gen_random_uuid(), 'E-56') $$, :'prc'),
                   'OPS.CAP_OVERRIDE_ABOVE_DEFAULT%', 'ops.c14.override_only_lowers: a personal cap is never above the C14 default');
select throws_like(format($$ insert into ops.protected_consents (practitioner_id, version_no, action, status, categories,
                               consent_document_version_id, source_page_id)
                             values (%L, 2, 'opt_in', 'opted_in', '{graphic_violence}', gen_random_uuid(), 'E-56') $$, :'prc'),
                   'OPS.CONSENT_VERSION_GAP%', 'ops.protected_consents: versions are consecutive');
select throws_like(format($$ insert into ops.protected_consents (practitioner_id, version_no, action, status, categories,
                               consent_document_version_id, source_page_id)
                             values (%L, 1, 'opt_in', 'opted_in', '{gore_unlisted}', gen_random_uuid(), 'E-56') $$, :'prc'),
                   'OPS.CATEGORY_NOT_ACTIVE%', 'ops.protected_consents: consent names active categories only');
insert into ops.protected_consents (practitioner_id, version_no, action, status, categories, personal_daily_cap_seconds,
                                    consent_document_version_id, source_page_id)
values (:'prc', 1, 'opt_in', 'opted_in', '{graphic_violence}', 3600, gen_random_uuid(), 'E-56');
insert into ops.exposure_session_entries (work_session_id, practitioner_id, lab_org_id, engagement_id, category_keys, focused_seconds, exposure_on)
values (gen_random_uuid(), :'prc', :'lab_a', :'eng', '{graphic_violence}', 3000, current_date);
select tests.reset_actor();

select is(pg_temp.allowance(array['self_harm'], 60), 'false:category_not_consented',
          'ops.c14.opt_in_required: a category the practitioner did not opt into is refused');
select is(pg_temp.allowance(array['graphic_violence'], 300), 'true:ok',
          'ops.c14.cap_blocks_reservation: logged plus estimate within the personal cap is allowed');
select is(pg_temp.allowance(array['graphic_violence'], 1200), 'false:daily_cap',
          'ops.c14.cap_blocks_reservation: logged plus the in-flight estimate over the cap blocks the reservation');

-- Engagement overrides only lower the cap (OTS-9).
select tests.act_as_writer('ops');
insert into ops.exposure_cap_overrides (lab_org_id, engagement_id, daily_cap_seconds, effective_from, rationale_sha256, proposed_by)
values (:'lab_a', :'eng', 99999, now(), repeat('b', 64), :'wlead') returning id as ovr_high \gset
insert into ops.exposure_cap_overrides (lab_org_id, engagement_id, daily_cap_seconds, effective_from, rationale_sha256, proposed_by)
values (:'lab_a', :'eng', 1800, now(), repeat('b', 64), :'wlead') returning id as ovr_low \gset
select throws_like(format($$ update ops.exposure_cap_overrides set status = 'approved', approved_by = %L, dr_id = gen_random_uuid() where id = %L $$,
                          :'lead', :'ovr_high'),
                   'OPS.CAP_OVERRIDE_ABOVE_DEFAULT%', 'ops.c14.override_only_lowers: an engagement override above the default is refused');
select throws_ok(format($$ update ops.exposure_cap_overrides set status = 'approved', approved_by = %L, dr_id = gen_random_uuid() where id = %L $$,
                        :'wlead', :'ovr_low'),
                 '23514', null, 'ops.c14.override_only_lowers: an override is approved by a second person');
select lives_ok(format($$ update ops.exposure_cap_overrides set status = 'approved', approved_by = %L, dr_id = gen_random_uuid() where id = %L $$,
                       :'lead', :'ovr_low'),
                'ops.c14.override_only_lowers: a lower engagement cap is approved');
select tests.reset_actor();
select is(pg_temp.allowance(array['graphic_violence'], 0), 'false:daily_cap',
          'ops.c14.cap_blocks_reservation: the lowest of default, engagement and personal caps applies');

-- Step away: no opt-in afterwards.
select tests.act_as_writer('ops');
insert into ops.protected_consents (practitioner_id, version_no, action, status, consent_document_version_id, source_page_id)
values (:'prc', 2, 'step_away', 'stepped_away', gen_random_uuid(), 'E-56');
select tests.reset_actor();
select is(pg_temp.allowance(array['graphic_violence'], 0), 'false:not_opted_in',
          'ops.c14.opt_in_required: after stepping away nothing Protected is reserved');

-- The allowance is for the practitioner, the Welfare lead and the system.
select tests.act_as_practitioner(:'prc_other');
select throws_ok(format($$ select * from ops.get_exposure_allowance(%L, %L, '{graphic_violence}', 0) $$, :'prc', :'eng'),
                 '42501', null, 'ops.c15.welfare_individual_rls: another practitioner cannot read someone''s exposure');
select tests.act_as_practitioner(:'prc');
select lives_ok(format($$ select * from ops.get_exposure_allowance(%L, %L, '{graphic_violence}', 0) $$, :'prc', :'eng'),
                'ops.c15.welfare_individual_rls: the practitioner reads their own allowance');
select tests.reset_actor();

-- Welfare requests (C15, D-54).
select tests.act_as_writer('ops');
insert into ops.welfare_requests (ref, practitioner_id, kind, source_page_id, lab_org_id, message_text, sla_clock_id)
values ('WF-AAAAAA', :'prc', 'talk_to_someone', 'E-56', :'lab_a', 'I would like to talk to someone about a brief.', gen_random_uuid())
returning id as wf \gset
select throws_like(format($$ update ops.welfare_requests set kind = 'counselling' where id = %L $$, :'wf'),
                   'OPS.WELFARE_IMMUTABLE%', 'ops.welfare_requests: the facts of a request never change');
select throws_like(format($$ update ops.welfare_requests set status = 'referred' where id = %L $$, :'wf'),
                   'OPS.WELFARE_TRANSITION_INVALID%', 'ops.welfare_requests: a request is acknowledged before it is referred');
select tests.reset_actor();

select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('ops.welfare_requests') + tests.visible_count('ops.protected_consents'), 3,
          'ops.c15.welfare_individual_rls: the practitioner reads their own welfare rows');
select tests.act_as_practitioner(:'prc_other');
select is(tests.visible_count('ops.welfare_requests') + tests.visible_count('ops.protected_consents')
          + tests.visible_count('ops.exposure_session_entries'), 0, 'ops.c15.welfare_individual_rls: another practitioner reads none');
select tests.act_as_staff(:'dlead');
select is(tests.visible_count('ops.welfare_requests') + tests.visible_count('ops.protected_consents')
          + tests.visible_count('ops.exposure_session_entries'), 0,
          'ops.c15.welfare_individual_rls: a delivery lead never reads individual welfare rows');
select tests.act_as_staff(:'lead');
select is(tests.visible_count('ops.welfare_requests'), 0, 'ops.c15.welfare_individual_rls: T&S staff never read individual welfare rows');
select tests.act_as_staff(:'wlead');
select is(tests.visible_count('ops.welfare_requests', format('id = %L', :'wf')), 1, 'ops.c15.welfare_individual_rls: the Welfare lead reads the request');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('ops.welfare_requests') + tests.visible_count('ops.exposure_session_entries')
          + tests.visible_count('ops.exposure_cap_overrides'), 0, 'ops.c20.no_lab_access: a lab never reads welfare or exposure rows');
select tests.reset_actor();

select * from tests.assert_cross_tenant_denied('ops.exposure_cap_overrides', :'lab_a', :'lab_b');
select tests.assert_append_only('ops.protected_consents');
select tests.assert_append_only('ops.exposure_session_entries');

select * from finish();
rollback;
