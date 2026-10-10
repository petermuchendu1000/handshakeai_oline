-- iam.sign_in_attempts (10 §2.2): system only; same-origin next path (open-redirect guard).
begin;
select plan(6);

select tests.make_practitioner() as prc_1 \gset
select tests.act_as_writer('iam');
insert into iam.sign_in_attempts (email_sha256, email_masked, browser_nonce_sha256, next_path, status, expires_at)
values (repeat('d', 64), 'c••••@example.test', repeat('e', 64), '/home', 'sent', now() + interval '15 minutes');
select throws_ok($$ insert into iam.sign_in_attempts (email_sha256, email_masked, browser_nonce_sha256, next_path, status, expires_at)
                    values (repeat('d', 64), 'x', repeat('e', 64), '//evil.example', 'sent', now()) $$,
                 '23514', null, 'iam.sign_in_attempts.next_path_same_origin_only');
select throws_ok($$ insert into iam.sign_in_attempts (email_sha256, email_masked, browser_nonce_sha256, next_path, status, expires_at)
                    values (repeat('d', 64), 'x', repeat('e', 64), 'https://evil.example', 'sent', now()) $$,
                 '23514', null, 'iam.sign_in_attempts.next_path_rejects_absolute_url');

select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from iam.sign_in_attempts), 0, 'iam.rls.sign_in_attempts_authenticated_denied');
select tests.act_as_anon();
select is((select count(*)::int from iam.sign_in_attempts), 0, 'iam.rls.sign_in_attempts_anon_denied');
select tests.act_as_system();
-- Scoped to this test's own fixture: the shared local stack also carries rows written by the dev server and
-- the e2e run, and an isolation control must not depend on the table being otherwise empty.
select is((select count(*)::int from iam.sign_in_attempts where email_sha256 = repeat('d', 64)), 1,
          'iam.rls.sign_in_attempts_system_reads');
select tests.act_as_retention();
delete from iam.sign_in_attempts;
select is((select count(*)::int from iam.sign_in_attempts where email_sha256 = repeat('d', 64)), 0,
          'iam.rls.sign_in_attempts_retention_deletes');

select * from finish();
rollback;
