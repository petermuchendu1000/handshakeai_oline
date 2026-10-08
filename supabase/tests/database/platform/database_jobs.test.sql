-- pg_cron jobs of 26 §7: audit partitions ahead, L-19 daily rollup, hourly ephemeral purge with receipts.
begin;
select plan(7);

select tests.make_tenant('A') as lab_a \gset
select is((select count(*)::int from cron.job where jobname in ('platform.create_audit_partitions','platform.rollup_audit_daily',
           'platform.rollup_audit_today','platform.purge_ephemeral')), 4, 'platform.database_jobs.scheduled_on_pg_cron');

select tests.record_audit(:'lab_a', 'staff');
select tests.record_audit(:'lab_a', 'staff');
select tests.record_audit(:'lab_a', 'practitioner');
select tests.act_as_system();
select ok(platform.rollup_audit_daily((now() at time zone 'UTC')::date) >= 2, 'platform.rollup_audit_daily.rows_upserted');
select tests.reset_actor();
select is((select sum(event_count)::int from platform.audit_daily_rollups where lab_org_id = :'lab_a'), 3, 'platform.rollup_audit_daily.counts_match_log');
select tests.act_as_system();
select ok(platform.rollup_audit_daily((now() at time zone 'UTC')::date) >= 2, 'platform.rollup_audit_daily.idempotent_rerun');
select tests.reset_actor();
select is((select sum(event_count)::int from platform.audit_daily_rollups where lab_org_id = :'lab_a'), 3, 'platform.rollup_audit_daily.rerun_does_not_double_count');

select tests.act_as_writer('pay');
select platform.claim_idempotency_key('system', 'pay.ApprovePayRun', 'key-expired-1', repeat('a', 64), 0);
select tests.reset_actor();
update platform.idempotency_keys set expires_at = now() - interval '1 minute' where key = 'key-expired-1';
select tests.act_as_system();
select ok(platform.purge_ephemeral() >= 1, 'platform.purge_ephemeral.deletes_expired_rows');
select tests.reset_actor();
select ok(exists (select 1 from platform.deletion_receipts where category_code = 'ephemeral' and owner_module = 'platform' and row_count >= 1),
          'platform.every_deletion_has_receipt: ephemeral purge writes a receipt');

select * from finish();
rollback;
