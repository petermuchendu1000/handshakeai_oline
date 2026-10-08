-- platform.schedules (26 §2.2, §3.13; 35 R-140): every schedule is a row; critical schedules need a grace.
begin;
select plan(6);

select tests.make_staff(array['data_owner']) as stf_data \gset
select tests.make_practitioner() as prc_1 \gset
select tests.act_as_writer('platform');
insert into platform.schedules (job_name, owner_module, cron_expression, environment_scope, max_runtime_seconds, declared_in_release, next_due_at)
values ('platform.purge_ephemeral', 'platform', '47 * * * *', 'all', 300, 'test', now());
select throws_ok($$ insert into platform.schedules (job_name, owner_module, cron_expression, environment_scope, is_commitment_critical, max_runtime_seconds, declared_in_release, next_due_at)
                    values ('pay.close_cycle', 'pay', '0 9 * * 5', 'production', true, 600, 'test', now()) $$,
                 '23514', null, 'platform.schedules.critical_schedule_needs_grace');
select throws_ok($$ insert into platform.schedules (job_name, owner_module, cron_expression, environment_scope, max_runtime_seconds, declared_in_release, next_due_at)
                    values ('platform.purge_ephemeral', 'platform', '47 * * * *', 'all', 300, 'test', now()) $$,
                 '23505', null, 'platform.schedules.one_row_per_job');
select tests.reset_actor();
select tests.act_as_staff(:'stf_data');
select is((select count(*)::int from platform.schedules), 1, 'platform.rls.schedules_staff_reads');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.schedules), 0, 'platform.rls.schedules_practitioner_denied');
select tests.act_as_anon();
select throws_ok($$ select * from platform.schedules $$, '42501', null, 'platform.rls.schedules_anon_denied');
select tests.act_as_system();
select is((select count(*)::int from platform.schedules), 1, 'platform.rls.schedules_system_reads');

select * from finish();
rollback;
