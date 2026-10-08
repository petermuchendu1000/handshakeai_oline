-- iam.contact_point_challenges (10 §2.2): system only; keyed hashes; purged by app_retention.
begin;
select plan(6);

select tests.make_practitioner() as prc_1 \gset
select tests.practitioner_user(:'prc_1') as usr_1 \gset
select tests.act_as_writer('iam');
insert into iam.contact_point_challenges (contact_point_id, channel, code_sha256, expires_at)
select id, 'sms', repeat('c', 64), now() + interval '10 minutes' from iam.contact_points where user_id = :'usr_1';
select tests.reset_actor();

select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from iam.contact_point_challenges), 0, 'iam.rls.contact_point_challenges_owner_denied');
select tests.act_as_anon();
select throws_ok($$ select * from iam.contact_point_challenges $$, '42501', null, 'iam.rls.contact_point_challenges_anon_denied');
select tests.act_as_system();
select is((select count(*)::int from iam.contact_point_challenges), 1, 'iam.rls.contact_point_challenges_system_reads');
select tests.reset_actor();
select tests.act_as_writer('iam');
select throws_ok(format($$ insert into iam.contact_point_challenges (contact_point_id, channel, code_sha256, expires_at) select id, 'sms', 'not-a-hash', now() from iam.contact_points where user_id = %L $$, :'usr_1'),
                 '23514', null, 'iam.contact_point_challenges.code_is_keyed_hash');
select tests.act_as_retention();
delete from iam.contact_point_challenges;
select is((select count(*)::int from iam.contact_point_challenges), 0, 'iam.rls.contact_point_challenges_retention_deletes');
select tests.reset_actor();
select is((select count(*)::int from iam.contact_point_challenges), 0, 'iam.contact_point_challenges.purged');

select * from finish();
rollback;
