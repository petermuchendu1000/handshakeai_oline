-- comms.suppressions (22 §2.2): one active suppression per address, complaints never block rights in-app copies.
begin;
select no_plan();

select tests.make_practitioner() as prc \gset
select tests.make_staff(array['support_agent']) as agent \gset

insert into comms.suppressions (channel, address_sha256, reason, scope) values ('email', repeat('1', 64), 'hard_bounce', 'all');
select throws_ok($$ insert into comms.suppressions (channel, address_sha256, reason, scope) values ('email', repeat('1', 64), 'manual', 'all') $$,
                 '23505', null, 'comms.suppressions.one_active_per_address');
select throws_ok($$ insert into comms.suppressions (channel, address_sha256, reason, scope) values ('email', repeat('2', 64), 'complaint', 'all') $$,
                 '23514', null, 'comms.suppressions.complaint_scope_all_non_rights (22 §2.2)');
select throws_ok($$ update comms.suppressions set lifted_at = now() where address_sha256 = repeat('1', 64) $$, '23514', null,
                 'comms.suppressions.lift_records_who_and_why');
update comms.suppressions set lifted_at = now(), lifted_by = gen_random_uuid(), lift_reason = 'Address confirmed on E-47' where address_sha256 = repeat('1', 64);
select lives_ok($$ insert into comms.suppressions (channel, address_sha256, reason, scope) values ('email', repeat('1', 64), 'manual', 'all') $$,
                'comms.suppressions.lifted_rows_kept (a new suppression after a lift)');

select tests.act_as_staff(:'agent');
select is(tests.visible_count('comms.suppressions'), 2, 'comms.rls.suppressions_staff_with_comms_read');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('comms.suppressions'), 0, 'comms.rls.suppressions_practitioner_denied');
select tests.act_as_system();
select is(tests.visible_count('comms.suppressions'), 2, 'comms.rls.suppressions_system_reads');
select tests.reset_actor();

select * from finish();
rollback;
