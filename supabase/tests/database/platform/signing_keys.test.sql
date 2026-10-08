-- platform.signing_keys (ADR-0018, 35 R-079): one active key per purpose (PLT-27); public columns readable by
-- anyone for verification; decision-record columns withheld from request roles.
begin;
select plan(7);

select tests.make_practitioner() as prc_1 \gset
select tests.act_as_writer('platform');
insert into platform.signing_keys (key_ref, purpose, public_key, fingerprint_sha256, status, activated_at, activation_decision_record_id)
values ('rec-2026-10', 'record', repeat('A', 43), repeat('a', 64), 'active', now(), gen_random_uuid());
select throws_ok($$ insert into platform.signing_keys (key_ref, purpose, public_key, fingerprint_sha256, status, activated_at)
                    values ('rec-2026-11', 'record', repeat('B', 43), repeat('b', 64), 'active', now()) $$,
                 '23505', null, 'platform.one_active_signing_key_per_purpose');
select throws_ok($$ update platform.signing_keys set status = 'compromised', compromised_at = now() where key_ref = 'rec-2026-10' $$,
                 '23514', null, 'platform.signing_keys.compromise_needs_decision_record');
select lives_ok($$ insert into platform.signing_keys (key_ref, purpose, public_key, fingerprint_sha256, status, activated_at)
                   values ('art-2026-10', 'artifact', repeat('C', 43), repeat('c', 64), 'active', now()) $$,
                'platform.signing_keys.one_active_per_purpose_allows_other_purpose');
select tests.act_as_anon();
select is((select count(*)::int from (select key_ref, public_key, status from platform.signing_keys) k), 2, 'platform.rls.signing_keys_public_reads_public_columns');
select throws_ok($$ select activation_decision_record_id from platform.signing_keys $$, '42501', null, 'platform.rls.signing_keys_decision_columns_withheld');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from (select key_ref from platform.signing_keys) k), 2, 'platform.rls.signing_keys_authenticated_reads');
select tests.act_as_system();
select is((select count(*)::int from platform.signing_keys where activation_decision_record_id is not null), 1, 'platform.rls.signing_keys_system_reads_all_columns');

select * from finish();
rollback;
