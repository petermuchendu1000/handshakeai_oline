-- platform.job_runs (26 §2.2, §3.2) and the database part of platform.dispatcher_no_double_run (PLT-6):
-- a slot has at most one run per attempt and at most one successful run, however many ticks fire.
-- Counts are restricted to this file's slot: other job runs (scheduled dispatcher ticks, other suites) may exist.
begin;
select plan(9);

select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_staff(array['data_owner']) as stf_data \gset
select tests.make_practitioner() as prc_1 \gset

select tests.act_as_writer('platform');
insert into platform.schedules (job_name, owner_module, cron_expression, environment_scope, is_commitment_critical, max_runtime_seconds, grace_seconds, declared_in_release, next_due_at)
values ('platform.sweep_clocks', 'platform', '*/5 * * * *', 'all', true, 120, 600, 'test', now());
insert into platform.job_runs (job_name, trigger_kind, idempotency_key, status, started_at, correlation_id)
values ('platform.sweep_clocks', 'cron', '2026-10-16T09:00Z', 'running', now(), gen_random_uuid());
select throws_ok($$ insert into platform.job_runs (job_name, trigger_kind, idempotency_key, status, started_at, correlation_id)
                    values ('platform.sweep_clocks', 'cron', '2026-10-16T09:00Z', 'running', now(), gen_random_uuid()) $$,
                 '23505', null, 'platform.dispatcher_no_double_run: an overlapping tick cannot claim the same slot and attempt');
update platform.job_runs set status = 'failed', finished_at = now() where idempotency_key = '2026-10-16T09:00Z';
insert into platform.job_runs (job_name, trigger_kind, idempotency_key, attempt, status, started_at, finished_at, correlation_id)
values ('platform.sweep_clocks', 'cron', '2026-10-16T09:00Z', 2, 'succeeded', now(), now(), gen_random_uuid());
select throws_ok($$ insert into platform.job_runs (job_name, trigger_kind, idempotency_key, attempt, status, started_at, finished_at, correlation_id)
                    values ('platform.sweep_clocks', 'manual', '2026-10-16T09:00Z', 3, 'succeeded', now(), now(), gen_random_uuid()) $$,
                 '23505', null, 'platform.dispatcher_no_double_run: one successful run per slot');
select lives_ok($$ insert into platform.job_runs (job_name, trigger_kind, idempotency_key, attempt, status, started_at, finished_at, correlation_id, output_summary)
                   values ('platform.sweep_clocks', 'manual', '2026-10-16T09:00Z', 4, 'skipped', now(), now(), gen_random_uuid(), '{"reason": "already_succeeded"}') $$,
                'platform.dispatcher_no_double_run: duplicate trigger is recorded as skipped');
select throws_ok($$ insert into platform.job_runs (job_name, trigger_kind, idempotency_key, status, started_at, correlation_id)
                    values ('platform.sweep_clocks', 'cron', 'x', 'succeeded', now(), gen_random_uuid()) $$,
                 '23514', null, 'platform.job_runs.finished_runs_have_finished_at');
select tests.reset_actor();

select tests.act_as_staff(:'stf_sec');
select is((select count(*)::int from platform.job_runs where job_name = 'platform.sweep_clocks' and idempotency_key = '2026-10-16T09:00Z'), 3, 'platform.rls.job_runs_staff_reads');
select tests.act_as_staff(:'stf_data');
select is((select count(*)::int from platform.job_runs where job_name = 'platform.sweep_clocks' and idempotency_key = '2026-10-16T09:00Z'), 3, 'platform.rls.job_runs_data_owner_reads');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.job_runs), 0, 'platform.rls.job_runs_practitioner_denied');
select tests.act_as_retention();
delete from platform.job_runs where status = 'skipped' and job_name = 'platform.sweep_clocks' and idempotency_key = '2026-10-16T09:00Z';
select is((select count(*)::int from platform.job_runs where job_name = 'platform.sweep_clocks' and idempotency_key = '2026-10-16T09:00Z'), 2, 'platform.rls.job_runs_retention_deletes_noop_runs');
select tests.act_as_system();
select is((select count(*)::int from platform.job_runs where job_name = 'platform.sweep_clocks' and idempotency_key = '2026-10-16T09:00Z'), 2, 'platform.rls.job_runs_system_reads');

select * from finish();
rollback;
