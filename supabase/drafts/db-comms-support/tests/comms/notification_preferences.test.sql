-- comms.notification_preferences (22 §2.2, §4.9; COM-2 E-48 write guard).
begin;
select no_plan();

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.practitioner_user(:'prc_1') as u1 \gset
select tests.make_staff(array['support_agent']) as agent \gset

select throws_like(format($$ insert into comms.notification_preferences (user_id, category, channel, is_enabled, source)
                             values (%L, 'pay', 'email', false, 'settings') $$, :'u1'),
                   'COMMS.CHANNEL_LOCKED%', 'comms.rights_types_locked_on: pay email cannot be switched off (pay.pay_delayed is locked, C5)');
select throws_like(format($$ insert into comms.notification_preferences (user_id, category, channel, is_enabled, source)
                             values (%L, 'standing', 'in_app', false, 'unsubscribe_link') $$, :'u1'),
                   'COMMS.CHANNEL_LOCKED%', 'comms.rights_types_locked_on: a Standing unsubscribe is refused (COMMS.CANNOT_UNSUBSCRIBE_RIGHTS)');
select lives_ok(format($$ insert into comms.notification_preferences (user_id, category, channel, is_enabled, source)
                          values (%L, 'pay', 'push', false, 'settings') $$, :'u1'),
                'comms.rights_types_locked_on: unlocked channels of a rights category may be switched off');
select lives_ok(format($$ insert into comms.notification_preferences (user_id, category, channel, is_enabled, digest, source)
                          values (%L, 'offers_and_briefs', 'email', true, 'daily', 'settings') $$, :'u1'),
                'comms.notification_preferences.non_rights_category_free');
select throws_ok(format($$ insert into comms.notification_preferences (user_id, category, channel, is_enabled, source)
                           values (%L, 'pay', 'push', true, 'settings') $$, :'u1'),
                 '23505', null, 'comms.notification_preferences.one_row_per_cell');
select throws_like(format($$ update comms.notification_preferences set channel = 'email' where user_id = %L and category = 'pay' $$, :'u1'),
                   'COMMS.CHANNEL_LOCKED%', 'comms.rights_types_locked_on: an update cannot move a disabled cell onto a locked channel');

-- Lab per-project subscriptions (S-30) for the cross-tenant check.
insert into comms.notification_preferences (user_id, category, channel, is_enabled, lab_org_id, project_id, source)
values (tests.lab_admin(:'lab_a'), 'lab_delivery', 'email', true, :'lab_a', gen_random_uuid(), 'settings');

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('comms.notification_preferences'), 2, 'comms.rls.notification_preferences_owner_reads_own');
select throws_ok(format($$ insert into comms.notification_preferences (user_id, category, channel, is_enabled, source)
                           values (%L, 'referrals', 'email', false, 'settings') $$, :'u1'), '42501', null,
                 'comms.rls.notification_preferences_writes_through_commands');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('comms.notification_preferences'), 0, 'comms.rls.notification_preferences_other_practitioner_denied');
select tests.act_as_staff(:'agent');
select is(tests.visible_count('comms.notification_preferences'), 3, 'comms.rls.notification_preferences_staff_with_comms_read');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('comms.notification_preferences', :'lab_a', :'lab_b');

select * from finish();
rollback;
