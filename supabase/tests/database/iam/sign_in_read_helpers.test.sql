-- iam.sign_in_attempt_status / iam.recovery_codes_remaining (10 §5.2 GetSignInStatus, GetMfaStatus): one answer,
-- no hashes, only for the holder of the nonce or the request user.
begin;
select plan(7);

select tests.act_as_writer('iam');
insert into iam.sign_in_attempts (id, email_sha256, email_masked, browser_nonce_sha256, next_path, status, expires_at)
values ('0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e01', repeat('a', 64), 'c••••@example.test', repeat('b', 64), '/home', 'sent', now() + interval '15 minutes'),
       ('0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e02', repeat('a', 64), 'c••••@example.test', repeat('b', 64), null, 'sent', now() - interval '1 minute');
select tests.act_as_anon();
select is((select status from iam.sign_in_attempt_status('0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e01', repeat('b', 64))), 'sent',
          'iam.sign_in_status.nonce_holder_reads_status');
select is((select count(*)::int from iam.sign_in_attempt_status('0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e01', repeat('c', 64))), 0,
          'iam.sign_in_status.other_browser_reads_nothing');
select is((select status from iam.sign_in_attempt_status('0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e02', repeat('b', 64))), 'expired',
          'iam.sign_in_status.past_expiry_reads_expired');
select is((select count(*)::int from iam.sign_in_attempts), 0, 'iam.rls.sign_in_attempts_still_hidden_from_anon');

select tests.reset_actor();
select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select user_id as usr_1 from tests.actors where practitioner_id = :'prc_1' \gset
select tests.act_as_writer('iam');
insert into iam.mfa_recovery_codes (user_id, batch_id, code_sha256)
select :'usr_1', '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e03', lpad(to_hex(n), 64, '0') from generate_series(1, 10) n;
update iam.mfa_recovery_codes set used_at = now() where user_id = :'usr_1' and code_sha256 = lpad(to_hex(1), 64, '0');
select tests.act_as_practitioner(:'prc_1');
select is(iam.recovery_codes_remaining(), 9, 'iam.mfa_status.owner_counts_live_codes');
select is((select count(*)::int from iam.mfa_recovery_codes), 0, 'iam.rls.mfa_recovery_codes_still_hidden_from_owner');
select tests.act_as_practitioner(:'prc_2');
select is(iam.recovery_codes_remaining(), 0, 'iam.mfa_status.other_user_counts_none');

select * from finish();
rollback;
