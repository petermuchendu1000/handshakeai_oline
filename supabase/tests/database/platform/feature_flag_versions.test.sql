-- platform.feature_flag_versions (26 §2.2): append-only versions of flag rules. Seeded module flags have versions too,
-- so reads are checked on this file's own test-only flag (the practitioner denial stays whole-table).
begin;
select plan(7);

select tests.make_staff(array['data_owner']) as stf_data \gset
select tests.make_practitioner() as prc_1 \gset
select tests.act_as_writer('platform');
insert into platform.feature_flags (key, owner_module, kind, description) values ('pay.test_kill_switch', 'pay', 'kill_switch', 'Test-only kill switch') returning id as flg \gset
insert into platform.feature_flag_versions (flag_id, version_no, rules, reason, set_by_user_id) values (:'flg', 1, '{"default": true}', 'Initial state', :'stf_data');
select throws_ok(format($$ insert into platform.feature_flag_versions (flag_id, version_no, rules, reason, set_by_user_id) values (%L, 1, '{}', 'Again', %L) $$, :'flg', :'stf_data'),
                 '23505', null, 'platform.feature_flag_versions.one_row_per_version');
select throws_ok(format($$ insert into platform.feature_flag_versions (flag_id, version_no, rules, reason, set_by_user_id) values (%L, 2, '{}', 'x', %L) $$, :'flg', :'stf_data'),
                 '23514', null, 'platform.feature_flag_versions.reason_required');
select tests.act_as_staff(:'stf_data');
select is((select count(*)::int from platform.feature_flag_versions where flag_id = :'flg'), 1, 'platform.rls.feature_flag_versions_staff_reads');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.feature_flag_versions), 0, 'platform.rls.feature_flag_versions_practitioner_denied');
select tests.reset_actor();
select * from tests.assert_append_only('platform.feature_flag_versions');

select * from finish();
rollback;
