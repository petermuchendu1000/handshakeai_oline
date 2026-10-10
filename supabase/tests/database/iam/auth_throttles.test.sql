-- iam.auth_throttles (10 §2.2, 35 R-088): auth throttles only, system only; keys hold hashes, never raw values.
begin;
select plan(5);

select tests.make_practitioner() as prc_1 \gset
select tests.act_as_writer('iam');
insert into iam.auth_throttles (throttle_key, window_started_at, attempt_count)
values ('otp_request:email:' || repeat('f', 64), now(), 1);
select throws_ok($$ insert into iam.auth_throttles (throttle_key, window_started_at) values ('otp_request:email:someone@example.test', now()) $$,
                 '23514', null, 'iam.auth_throttles.key_never_holds_raw_email');

select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from iam.auth_throttles), 0, 'iam.rls.auth_throttles_authenticated_denied');
select tests.act_as_anon();
select is((select count(*)::int from iam.auth_throttles), 0, 'iam.rls.auth_throttles_anon_denied');
select tests.act_as_system();
-- Scoped to this test's own fixture: the shared local stack also carries rows written by the dev server and
-- the e2e run, and an isolation control must not depend on the table being otherwise empty.
select is((select count(*)::int from iam.auth_throttles where throttle_key = 'otp_request:email:' || repeat('f', 64)), 1,
          'iam.rls.auth_throttles_system_reads');
select tests.act_as_retention();
delete from iam.auth_throttles;
select is((select count(*)::int from iam.auth_throttles where throttle_key = 'otp_request:email:' || repeat('f', 64)), 0,
          'iam.rls.auth_throttles_retention_deletes');

select * from finish();
rollback;
