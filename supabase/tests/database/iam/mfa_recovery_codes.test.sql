-- iam.mfa_recovery_codes (10 §2.2): keyed hashes, one use each, system only.
begin;
select plan(5);

select tests.make_practitioner() as prc_1 \gset
select tests.practitioner_user(:'prc_1') as usr_1 \gset
select tests.act_as_writer('iam');
insert into iam.mfa_recovery_codes (user_id, batch_id, code_sha256)
select :'usr_1', '00000000-0000-0000-0000-0000000000b1', encode(extensions.digest('code' || g, 'sha256'), 'hex') from generate_series(1, 10) g;
select throws_ok(format($$ insert into iam.mfa_recovery_codes (user_id, batch_id, code_sha256) values (%L, gen_random_uuid(), encode(extensions.digest('code1', 'sha256'), 'hex')) $$, :'usr_1'),
                 '23505', null, 'iam.mfa_recovery_codes.unique_per_user');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from iam.mfa_recovery_codes), 0, 'iam.rls.mfa_recovery_codes_owner_denied');
select tests.act_as_system();
select is((select count(*)::int from iam.mfa_recovery_codes), 10, 'iam.rls.mfa_recovery_codes_system_reads');
select tests.act_as_anon();
select throws_ok($$ select * from iam.mfa_recovery_codes $$, '42501', null, 'iam.rls.mfa_recovery_codes_anon_denied');
select tests.act_as_retention();
delete from iam.mfa_recovery_codes;
select is((select count(*)::int from iam.mfa_recovery_codes), 0, 'iam.rls.mfa_recovery_codes_retention_deletes');

select * from finish();
rollback;
