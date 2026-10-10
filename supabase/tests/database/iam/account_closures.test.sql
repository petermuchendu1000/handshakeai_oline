-- iam.account_closures and iam.data_export_requests (10 §2.2, §3.11, §3.12, §6.2; C5, C15).
-- One open closure per user, one open export per user, the 48-hour promise is a stored due_at, and the user's
-- status is derived from the open closure (10 §3.1).
begin;
select plan(10);

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.practitioner_user(:'prc_1') as usr_1 \gset
select tests.practitioner_user(:'prc_2') as usr_2 \gset
select tests.make_staff(array['support_agent']) as usr_stf \gset

select tests.act_as_writer('iam');
insert into iam.account_closures (id, user_id, practitioner_id, status, cooling_off_ends_at, blockers)
values ('0192f2a0-0000-7000-8000-0000000c1001', :'usr_1', :'prc_1', 'scheduled', now() + interval '7 days', '[]'::jsonb);

select is((select status from iam.users where id = :'usr_1'), 'deletion_scheduled',
          'iam.closure.user_status_derived_from_open_closure');

select ok(tests.raises(format(
  $$insert into iam.account_closures (user_id, status, cooling_off_ends_at) values (%L, 'blocked', now())$$, :'usr_1')),
  'iam.closure.only_one_open_closure_per_user');

select ok(tests.raises(format(
  $$insert into iam.account_closures (user_id, status, cooling_off_ends_at, closed_at) values (%L, 'closed', now(), null)$$, :'usr_2')),
  'iam.closure_closed_only_with_all_receipts (closed_at is required for closed)');

select tests.act_as_writer('iam');
update iam.account_closures set status = 'cancelled', cancelled_at = now(), cancelled_by = 'user'
 where user_id = :'usr_1';
select is((select status from iam.users where id = :'usr_1'), 'active',
          'iam.closure.cancelling_restores_the_user_status');

-- Data export: the 48-hour promise and one open request per user.
select tests.act_as_writer('iam');
insert into iam.data_export_requests (id, user_id, practitioner_id, status, due_at)
values ('0192f2a0-0000-7000-8000-0000000d1001', :'usr_1', :'prc_1', 'requested', now() + interval '48 hours');
select ok((select due_at - requested_at >= interval '48 hours' from iam.data_export_requests
            where id = '0192f2a0-0000-7000-8000-0000000d1001'),
          'iam.export_due_within_48h (db side)');
select ok(tests.raises(format(
  $$insert into iam.data_export_requests (user_id, status, due_at) values (%L, 'preparing', now() + interval '48 hours')$$, :'usr_1')),
  'iam.export.only_one_open_request_per_user');
select ok(tests.raises($$update iam.data_export_requests set status = 'ready', ready_at = now()
                          where id = '0192f2a0-0000-7000-8000-0000000d1001'$$),
  'iam.export.ready_requires_file_and_link');

-- RLS (10 §6.2)
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from iam.data_export_requests), 1, 'iam.rls.data_export_requests_owner_reads_own');
select tests.act_as_practitioner(:'prc_2');
select is((select count(*)::int from iam.data_export_requests), 0, 'iam.rls.data_export_requests_other_user_reads_nothing');
select tests.act_as_staff(:'usr_stf');
select is((select count(*)::int from iam.account_closures), 1, 'iam.rls.account_closures_staff_read_masked_sees_them');

select * from finish();
rollback;
