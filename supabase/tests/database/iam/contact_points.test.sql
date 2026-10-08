-- iam.contact_points (10 §2.2, §6.2): owner and staff with accounts:reveal_pii; one verified owner per value.
begin;
select plan(9);

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.practitioner_user(:'prc_1') as usr_1 \gset
select tests.practitioner_user(:'prc_2') as usr_2 \gset
select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_staff(array['support_agent']) as stf_support \gset

select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from iam.contact_points), 1, 'iam.rls.contact_points_owner_reads_own');
select is((select count(*)::int from iam.contact_points where user_id = :'usr_2'), 0, 'iam.rls.contact_points_other_user_denied');
select throws_ok(format($$ insert into iam.contact_points (user_id, kind, value_sha256, status) values (%L, 'phone', repeat('a', 64), 'unverified') $$, :'usr_1'),
                 '42501', null, 'iam.rls.contact_points_owner_cannot_insert_directly');

select tests.act_as_staff(:'stf_sec');
select ok((select count(*)::int from iam.contact_points) >= 2, 'iam.rls.contact_points_staff_reveal_reads');
select tests.act_as_staff(:'stf_support');
select is((select count(*)::int from iam.contact_points where user_id in (:'usr_1', :'usr_2')), 0, 'iam.rls.contact_points_staff_without_reveal_denied');

select tests.act_as_anon();
select throws_ok($$ select * from iam.contact_points $$, '42501', null, 'iam.rls.contact_points_anon_denied');

select tests.reset_actor();
select tests.act_as_writer('iam');
select throws_ok(format($$ insert into iam.contact_points (user_id, kind, value_normalised, value_sha256, status, verified_at, verified_via)
                           select %L, kind, value_normalised, value_sha256, 'verified', now(), 'email_code' from iam.contact_points where user_id = %L $$,
                        :'usr_2', :'usr_1'),
                 '23505', null, 'iam.contact_points.verified_value_owned_once');
select throws_ok(format($$ insert into iam.contact_points (user_id, kind, value_sha256, status, phone_channel) values (%L, 'email', repeat('b', 64), 'unverified', 'sms') $$, :'usr_1'),
                 '23514', null, 'iam.contact_points.phone_channel_only_for_phone');
select tests.act_as_system();
select ok((select count(*)::int from iam.contact_points) >= 2, 'iam.rls.contact_points_system_reads_all');

select * from finish();
rollback;
