-- labs.engagement_notices and labs.engagement_notice_acknowledgements (13 §2.2, §3.15, §4.10): withdrawal only
-- before effect, immutable text, rate and timeline notices only improve terms, a DR where the notice has effect;
-- acknowledgements are practitioner-private (never lab-visible, C20, L16), append-only, and need an engagement.
begin;
\ir _fixtures.psql
select plan(28);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_world(:'lab_a') as w \gset
select (:'w'::jsonb ->> 'engagement') as eng \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as other_prc \gset
select tests.make_staff(array['delivery_lead']) as dl \gset

select tests.labs_notice(:'lab_a', :'eng') as ntc \gset
select tests.labs_notice(:'lab_a', :'eng', 'general', now() - interval '1 hour') as ntc_past \gset

select throws_like(format($$ update labs.engagement_notices set why = 'Business needs.' where id = %L $$, :'ntc'),
                   '%LABS.NOTICE_IMMUTABLE%', 'labs.engagement_notices_text_immutable');
select throws_like(format($$ update labs.engagement_notices set status = 'withdrawn', withdrawn_at = now(), withdrawal_reason = 'Sent in error.' where id = %L $$, :'ntc_past'),
                   '%LABS.NOTICE_ALREADY_EFFECTIVE%', 'labs.engagement_notices_withdrawable_only_before_effect');
select lives_ok(format($$ update labs.engagement_notices set status = 'withdrawn', withdrawn_at = now(), withdrawal_reason = 'Sent in error.' where id = %L $$, :'ntc'),
                'labs.engagement_notices_withdraw_before_effect');
select throws_like(format($$ update labs.engagement_notices set status = 'issued' where id = %L $$, :'ntc'),
                   '%LABS.NOTICE_TRANSITION_INVALID%', 'labs.engagement_notices_withdrawn_is_terminal');
select throws_like(format($$ delete from labs.engagement_notices where id = %L $$, :'ntc_past'), '%LABS.NOTICE_IMMUTABLE%', 'labs.engagement_notices_never_deleted');
select throws_like(format($$ select tests.labs_notice(%L, %L, 'hours_change') $$, :'lab_a', :'eng'),
                   '%ck_engagement_notices__dr%', 'labs.engagement_notices_effectful_types_need_dr');
select throws_like(format($$ insert into labs.engagement_notices (lab_org_id, engagement_id, notice_type, title, what_changes, why, options, effective_at,
                               notice_given_days, requires_acknowledgement, previous_rate_minor, new_rate_minor, author_role_label, decision_record_id,
                               recipient_count, issued_by)
                             values (%L, %L, 'rate_increase', 't', 'w', 'y', '[]', now() + interval '1 day', 1, false, 9000, 8000, 'Delivery lead',
                                     gen_random_uuid(), 0, gen_random_uuid()) $$, :'lab_a', :'eng'),
                   '%ck_engagement_notices__rate_increase%', 'labs.c3_rate_notice_only_raises');
select throws_like(format($$ insert into labs.engagement_notices (lab_org_id, engagement_id, notice_type, title, what_changes, why, options, effective_at,
                               notice_given_days, requires_acknowledgement, previous_end_on, new_end_on, author_role_label, decision_record_id,
                               recipient_count, issued_by)
                             values (%L, %L, 'timeline_change', 't', 'w', 'y', '[]', now() + interval '1 day', 1, false, current_date + 90, current_date + 60,
                                     'Delivery lead', gen_random_uuid(), 0, gen_random_uuid()) $$, :'lab_a', :'eng'),
                   '%ck_engagement_notices__timeline_change%', 'labs.c2_end_date_only_extends (timeline notice)');

-- Acknowledgements.
select tests.labs_notice(:'lab_a', :'eng') as ntc_ack \gset
select tests.labs_notice(:'lab_a', :'eng', 'general', now() + interval '3 days', false) as ntc_no_ack \gset
insert into labs.engagement_notice_acknowledgements (lab_org_id, engagement_notice_id, practitioner_id) values (:'lab_a', :'ntc_ack', :'prc');
select throws_like(format($$ insert into labs.engagement_notice_acknowledgements (lab_org_id, engagement_notice_id, practitioner_id) values (%L, %L, %L) $$,
                          :'lab_a', :'ntc_ack', :'prc'), '%uq_engagement_notice_acknowledgements__once%', 'labs.engagement_notice_acknowledgements_once');
select throws_like(format($$ insert into labs.engagement_notice_acknowledgements (lab_org_id, engagement_notice_id, practitioner_id) values (%L, %L, %L) $$,
                          :'lab_a', :'ntc_no_ack', :'prc'), '%LABS.NOTICE_NOT_ACKNOWLEDGEABLE%', 'labs.engagement_notice_acknowledgements_need_acknowledgeable_notice');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('labs.engagement_notice_acknowledgements'), 1, 'labs.rls.engagement_notice_acknowledgements_owner_reads');
select ok(tests.raises(format($$ insert into labs.engagement_notice_acknowledgements (lab_org_id, engagement_notice_id, practitioner_id) values (%L, %L, %L) $$,
                              :'lab_a', :'ntc_ack', :'prc')), 'labs.rls.engagement_notice_acknowledgements_owner_insert_needs_engagement');
select is(tests.visible_count('labs.engagement_notices'), 0, 'labs.rls.engagement_notices_practitioner_not_engaged_denied');
select tests.act_as_practitioner(:'other_prc');
select is(tests.visible_count('labs.engagement_notice_acknowledgements'), 0, 'labs.rls.engagement_notice_acknowledgements_other_practitioner_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('labs.engagement_notice_acknowledgements'), 0, 'labs.x10_lab_read_models_have_no_identifiers (acknowledgements never lab-visible)');
select ok(tests.visible_count('labs.engagement_notices') >= 4, 'labs.rls.engagement_notices_tenant_reads');
select tests.act_as_staff(:'dl');
select is(tests.visible_count('labs.engagement_notice_acknowledgements'), 1, 'labs.rls.engagement_notice_acknowledgements_staff_reads');
select tests.reset_actor();
select tests.assert_append_only('labs.engagement_notice_acknowledgements');
select tests.assert_cross_tenant_denied('labs.engagement_notices', :'lab_a', :'lab_b');
select tests.assert_cross_tenant_denied('labs.engagement_notice_acknowledgements', :'lab_a', :'lab_b');

select * from finish();
rollback;
