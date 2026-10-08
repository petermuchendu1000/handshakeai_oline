-- platform.retention_targets (26 §2.2): registry written by migrations; staff retention:read.
begin;
select plan(5);

select tests.make_practitioner() as prc_1 \gset
select tests.make_staff(array['security_admin']) as stf_sec \gset
insert into platform.retention_targets (category_code, owner_module, target_kind, target_name, candidates_function, erase_function, erase_mode)
values ('ephemeral', 'iam', 'table', 'iam.sign_in_attempts', 'iam.retention_candidates(uuid, timestamptz, int)', 'iam.retention_erase(uuid[])', 'delete');
select throws_ok($$ insert into platform.retention_targets (category_code, owner_module, target_kind, target_name, candidates_function, erase_function, erase_mode)
                    values ('unspecified', 'iam', 'table', 'x', 'x', 'x', 'delete') $$, '23514', null, 'platform.retention_targets.no_unspecified_category');
select tests.act_as_writer('platform');
select throws_ok($$ insert into platform.retention_targets (category_code, owner_module, target_kind, target_name, candidates_function, erase_function, erase_mode)
                    values ('ephemeral', 'iam', 'table', 'y', 'x', 'x', 'delete') $$, '42501', null, 'platform.retention_targets.written_by_migration_only');
select tests.act_as_staff(:'stf_sec');
select is((select count(*)::int from platform.retention_targets), 1, 'platform.rls.retention_targets_staff_reads');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.retention_targets), 0, 'platform.rls.retention_targets_practitioner_denied');
select tests.act_as_system();
select is((select count(*)::int from platform.retention_targets), 1, 'platform.rls.retention_targets_system_reads');

select * from finish();
rollback;
