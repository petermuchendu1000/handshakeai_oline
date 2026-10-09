-- vetting.applications, application_steps, application_events (12 §2.2, §3.1, §3.2, §6.2):
--   vetting.one_active_application_per_target (VET-10), the §3.1 transition table,
--   vetting.c1_required_steps_over_threshold_paid (VET-4), append-only timeline, reads by audience.
begin;
\ir _fixtures.psql
select plan(26);

select gen_random_uuid() as field_med, gen_random_uuid() as field_law \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as other_prc \gset
select tests.make_staff(array['vetting_reviewer'], null, array[:'field_med']::uuid[]) as rev_med \gset
select tests.make_staff(array['vetting_reviewer'], null, array[:'field_law']::uuid[]) as rev_law \gset
select tests.make_staff(array['support_agent']) as support \gset
select tests.make_tenant('A') as lab_a \gset

select tests.vetting_application(:'prc', :'field_med') as apn \gset
select panel_id as panel from vetting.applications where id = :'apn' \gset
select ok((select ref ~ '^AP-[0-9A-HJKMNP-TV-Z]{6}$' from vetting.applications where id = :'apn'), 'vetting.applications_ref_random');

-- VET-10: one active application per practitioner and target; a decided or withdrawn one frees the target.
select throws_like(format($$ insert into vetting.applications (practitioner_id, target_type, panel_id, field_id, source) values (%L, 'panel', %L, %L, 'direct') $$,
                          :'prc', :'panel', :'field_med'), '%uq_applications__active_target%', 'vetting.one_active_application_per_target');
select lives_ok(format($$ insert into vetting.applications (practitioner_id, target_type, panel_id, engagement_id, field_id, source)
                         values (%L, 'engagement', %L, gen_random_uuid(), %L, 'listing') $$, :'prc', :'panel', :'field_med'),
                'vetting.one_active_application_per_target (another engagement on the same panel)');

-- §3.1 transitions.
select throws_like(format($$ update vetting.applications set status = 'decided', completed_at = now() where id = %L $$, :'apn'),
                   '%VETTING.INVALID_STATE%', 'vetting.applications_transitions (in_progress cannot be decided)');
select throws_like(format($$ update vetting.applications set status = 'under_review' where id = %L $$, :'apn'),
                   '%ck_applications__completed%', 'vetting.applications_under_review_needs_completion');
select tests.vetting_complete(:'apn');
select lives_ok(format($$ update vetting.applications set status = 'information_requested' where id = %L $$, :'apn'),
                'vetting.applications_transitions (information requested)');
select tests.vetting_decide(:'apn', 'admit');
select throws_like(format($$ update vetting.applications set status = 'withdrawn', withdrawn_at = now() where id = %L $$, :'apn'),
                   '%VETTING.INVALID_STATE%', 'vetting.applications_transitions (decided cannot be withdrawn)');
select throws_like(format($$ delete from vetting.applications where id = %L $$, :'apn'), '%VETTING.INVALID_STATE%', 'vetting.applications_never_deleted');
select lives_ok(format($$ insert into vetting.applications (practitioner_id, target_type, panel_id, field_id, source) values (%L, 'panel', %L, %L, 'direct') $$,
                       :'prc', :'panel', :'field_med'), 'vetting.one_active_application_per_target (decided application frees the target)');

-- VET-4 (C1, D-01): an unpaid required step over the threshold cannot exist.
select throws_like(format($$ insert into vetting.application_steps (application_id, kind, position, group_key, requirement, status, is_paid,
                               estimate_min_seconds, estimate_max_seconds, c1_threshold_seconds) values (%L, 'identity', 1, 'verification', 'required',
                               'not_started', false, 120, 300, 120) $$, :'apn'),
                   '%ck_application_steps__c1_paid%', 'vetting.c1_required_steps_over_threshold_paid');
select throws_like(format($$ insert into vetting.application_steps (application_id, kind, position, group_key, requirement, status, is_paid,
                               estimate_min_seconds, estimate_max_seconds, c1_threshold_seconds) values (%L, 'background_check', 1, 'verification',
                               'client_required', 'not_started', false, 600, 1800, 120) $$, :'apn'),
                   '%ck_application_steps__c1_paid%', 'vetting.c1_required_steps_over_threshold_paid (client-required)');
select lives_ok(format($$ insert into vetting.application_steps (application_id, kind, position, group_key, requirement, status, is_paid,
                           pay_rate_minor, pay_rate_currency, pay_rate_unit, estimate_min_seconds, estimate_max_seconds, c1_threshold_seconds)
                         values (%L, 'qualification', 1, 'qualification', 'required', 'locked', true, 9000, 'USD', 'hour', 1800, 3600, 120) $$, :'apn'),
                'vetting.c1_required_steps_over_threshold_paid (paid step)');
select lives_ok(format($$ insert into vetting.application_steps (application_id, kind, position, group_key, requirement, status, is_paid,
                           estimate_min_seconds, estimate_max_seconds, c1_threshold_seconds) values (%L, 'phone', 2, 'verification', 'required',
                           'not_started', false, 30, 120, 120) $$, :'apn'),
                'vetting.c1_required_steps_over_threshold_paid (unpaid step within the threshold)');
insert into vetting.application_events (application_id, kind, occurred_at) values (:'apn', 'applied', now());

-- Reads: owner, field-scoped staff; never another practitioner, out-of-field staff, other staff, labs.
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('vetting.applications'), 3, 'vetting.rls.applications_owner_reads');
select is(tests.visible_count('vetting.application_steps'), 2, 'vetting.rls.application_steps_owner_reads');
select is(tests.visible_count('vetting.application_events'), 1, 'vetting.rls.application_events_owner_reads');
select tests.act_as_practitioner(:'other_prc');
select is(tests.visible_count('vetting.applications') + tests.visible_count('vetting.application_steps'), 0, 'vetting.rls.applications_other_practitioner_denied');
select tests.act_as_staff(:'rev_med');
select is(tests.visible_count('vetting.applications'), 3, 'vetting.rls.applications_staff_in_field_reads');
select is(tests.visible_count('vetting.application_events'), 1, 'vetting.rls.application_events_staff_in_field_reads');
select tests.act_as_staff(:'rev_law');
select is(tests.visible_count('vetting.applications') + tests.visible_count('vetting.application_steps'), 0, 'vetting.c8_decider_field_qualified (out-of-field staff reads nothing)');
select tests.act_as_staff(:'support');
select is(tests.visible_count('vetting.applications'), 0, 'vetting.rls.applications_staff_without_grant_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('vetting.applications'), 0, 'vetting.rls.applications_lab_denied');
select tests.act_as_system();
select is(tests.visible_count('vetting.applications'), 3, 'vetting.rls.applications_system_reads');
select tests.reset_actor();
select tests.assert_append_only('vetting.application_events');

select * from finish();
rollback;
