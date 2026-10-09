-- support.ticket_events (24 §2.2): append-only history; requesters see a filtered timeline.
begin;
select no_plan();

select tests.support_lab_permissions();
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_staff(array['support_agent']) as agent \gset
select tests.support_ticket('pay', tests.practitioner_user(:'prc_1'), :'prc_1') as t1 \gset
select tests.support_ticket('lab_other', tests.lab_admin(:'lab_a'), null, :'lab_a', 'p4') as t_lab \gset
insert into support.ticket_events (ticket_id, event_type, detail, actor_kind) values (:'t1', 'assigned', '{"team":"finance"}', 'staff');

select throws_ok(format($$ insert into support.ticket_events (ticket_id, event_type, actor_kind) values (%L, 'clock_started', 'system') $$, :'t1'),
                 '23514', null, 'support.ticket_events.clock_events_name_the_clock');
select throws_ok(format($$ insert into support.ticket_events (ticket_id, event_type, actor_kind) values (%L, 'deleted', 'system') $$, :'t1'),
                 '23514', null, 'support.ticket_events.known_event_types');

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('support.ticket_events'), 1, 'support.rls.ticket_events_requester_filtered_timeline (opened only)');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('support.ticket_events'), 0, 'support.rls.ticket_events_other_practitioner_denied');
select tests.act_as_staff(:'agent');
select is(tests.visible_count('support.ticket_events'), 5, 'support.rls.ticket_events_staff_reads_all');
select tests.reset_actor();
select * from tests.assert_append_only('support.ticket_events');
select * from tests.assert_cross_tenant_denied('support.ticket_events', :'lab_a', :'lab_b');

select * from finish();
rollback;
