-- platform.config_parameter_versions (26 §2.2): append-only values with effective dates; two-person versions
-- have a distinct second approver.
begin;
select plan(8);

select tests.make_practitioner() as prc_1 \gset
select id as prm from platform.config_parameters where key = 'platform.retention_max_lag_days' \gset
select tests.act_as_writer('platform');
insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id, second_approver_user_id)
values (:'prm', 2, '5', now() + interval '7 days', 'Tighter lag target', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2');
select throws_ok(format($$ insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id, second_approver_user_id)
                           values (%L, 3, '4', now(), 'Same person twice', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1') $$, :'prm'),
                 '23514', null, 'platform.config_parameter_versions.second_approver_differs');
select throws_ok(format($$ insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
                           values (%L, 2, '4', now(), 'Duplicate version', '00000000-0000-0000-0000-0000000000a1') $$, :'prm'),
                 '23505', null, 'platform.config_parameter_versions.one_row_per_version');
select tests.reset_actor();
select tests.act_as_anon();
select ok((select count(*)::int from platform.config_parameter_versions where parameter_id = :'prm') = 2, 'platform.rls.config_parameter_versions_public_parameter_readable');
select is((select count(*)::int from platform.config_parameter_versions v where not exists (select 1 from platform.config_parameters p where p.id = v.parameter_id)), 0,
          'platform.rls.config_parameter_versions_private_hidden');
select tests.reset_actor();
select * from tests.assert_append_only('platform.config_parameter_versions');
select tests.act_as_system();
select ok((select count(*)::int from platform.config_parameter_versions) >= 30, 'platform.rls.config_parameter_versions_system_reads');

select * from finish();
rollback;
