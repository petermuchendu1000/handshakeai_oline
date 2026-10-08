-- platform.job_run_daily_counts (35 R-139): append-only rollup of no-op runs; staff jobs:read.
begin;
select plan(7);

select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_practitioner() as prc_1 \gset
select tests.act_as_writer('platform');
insert into platform.job_run_daily_counts (job_name, day_on, outcome, run_count, total_duration_ms)
values ('platform.relay_outbox', date '2026-10-01', 'succeeded_empty', 1440, 86400);
select throws_ok($$ insert into platform.job_run_daily_counts (job_name, day_on, outcome, run_count) values ('platform.relay_outbox', date '2026-10-01', 'succeeded_empty', 1) $$,
                 '23505', null, 'platform.job_run_daily_counts.one_row_per_key');
select tests.reset_actor();
select tests.act_as_staff(:'stf_sec');
select is((select count(*)::int from platform.job_run_daily_counts), 1, 'platform.rls.job_run_daily_counts_staff_reads');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.job_run_daily_counts), 0, 'platform.rls.job_run_daily_counts_practitioner_denied');
select tests.act_as_system();
select is((select count(*)::int from platform.job_run_daily_counts), 1, 'platform.rls.job_run_daily_counts_system_reads');
select tests.reset_actor();
select * from tests.assert_append_only('platform.job_run_daily_counts');

select * from finish();
rollback;
