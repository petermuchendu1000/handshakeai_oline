-- platform.feature_flags (ADR-0029, 26 §2.2): `<schema>.<feature>` keys owned by that module; staff config:read.
begin;
select plan(6);

select tests.make_practitioner() as prc_1 \gset
select tests.make_staff(array['data_owner']) as stf_data \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset
select tests.act_as_writer('platform');
insert into platform.feature_flags (key, owner_module, kind, description) values ('iam.lab_sso', 'iam', 'release', 'Lab SAML SSO');
select throws_ok($$ insert into platform.feature_flags (key, owner_module, kind, description) values ('iam.lab_sso2', 'labs', 'release', 'x') $$,
                 '23514', null, 'platform.feature_flags.key_prefixed_by_owner_module');
select throws_ok($$ insert into platform.feature_flags (key, owner_module, kind, description) values ('iam.Bad-Key', 'iam', 'release', 'x') $$,
                 '23514', null, 'platform.feature_flags.key_format');
select tests.act_as_staff(:'stf_data');
select is((select count(*)::int from platform.feature_flags), 1, 'platform.rls.feature_flags_staff_reads');
select tests.act_as_staff(:'stf_qa');
select is((select count(*)::int from platform.feature_flags), 0, 'platform.rls.feature_flags_staff_without_grant_denied');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.feature_flags), 0, 'platform.rls.feature_flags_rules_never_returned_to_users');
select tests.act_as_system();
select is((select count(*)::int from platform.feature_flags), 1, 'platform.rls.feature_flags_system_reads');

select * from finish();
rollback;
