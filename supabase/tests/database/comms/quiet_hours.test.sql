-- comms.quiet_hours (22 §2.2; S-29 defaults 21:00-08:00, 3 non-security pushes a day).
begin;
select no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.practitioner_user(:'prc_1') as u1 \gset
select tests.make_staff(array['comms_editor']) as editor \gset

insert into comms.quiet_hours (user_id) values (:'u1');
select results_eq(format($$ select is_enabled, start_local, end_local, push_daily_cap from comms.quiet_hours where user_id = %L $$, :'u1'),
                  $$ values (true, '21:00'::time, '08:00'::time, 3) $$, 'comms.quiet_hours.defaults_on (S-29)');
select throws_ok(format($$ insert into comms.quiet_hours (user_id) values (%L) $$, :'u1'), '23505', null, 'comms.quiet_hours.one_per_user');
select throws_ok(format($$ update comms.quiet_hours set time_zone = 'Not a zone!' where user_id = %L $$, :'u1'), '23514', null,
                 'comms.quiet_hours.iana_zone');

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('comms.quiet_hours'), 1, 'comms.rls.quiet_hours_owner_reads_own');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('comms.quiet_hours'), 0, 'comms.rls.quiet_hours_other_practitioner_denied');
select tests.act_as_staff(:'editor');
select is(tests.visible_count('comms.quiet_hours'), 1, 'comms.rls.quiet_hours_staff_with_comms_read');
select tests.act_as_writer('comms');
select lives_ok(format($$ update comms.quiet_hours set start_local = '22:00' where user_id = %L $$, :'u1'), 'comms.rls.quiet_hours_writer_updates');
select tests.reset_actor();

select * from finish();
rollback;
