-- platform.sla_clock_events (26 §2.2) and the gate test platform.clock_events_append_only (C6, PLT-2): the
-- clock history is insert-only for every role, and pauses, resumes and extensions carry a DR.
begin;
select plan(11);

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_calendar('GB-TS2') as cal \gset
select tests.make_sla_definition('SLA-TEST-EVENTS', 'support') as def \gset
select tests.act_as_writer('support');
select platform.start_clock('SLA-TEST-EVENTS', 'ticket', gen_random_uuid(), 3, 'support.x@v1', :'cal', null, :'prc_1') as clk \gset
select platform.pause_clock(:'clk', 'waiting_for_documents', gen_random_uuid());
select platform.resume_clock(:'clk', gen_random_uuid());
select tests.reset_actor();

select is((select array_agg(event_type order by recorded_at, event_type) from platform.sla_clock_events where clock_id = :'clk'),
          array['paused','resumed','started'], 'platform.clock_events_append_only: history recorded');
select throws_ok(format($$ insert into platform.sla_clock_events (clock_id, event_type, reason_code, actor_kind) values (%L, 'paused', 'x', 'system') $$, :'clk'),
                 '23514', null, 'platform.clock_events_append_only: pause without DR rejected');
select throws_ok(format($$ insert into platform.sla_clock_events (clock_id, event_type, actor_kind) values (%L, 'breach_explained', 'staff') $$, :'clk'),
                 '23514', null, 'platform.clock_events_append_only: explanation needs a reason');
select throws_like($$ update platform.sla_clock_events set note = 'rewritten' $$, '%APPEND_ONLY_VIOLATION%', 'platform.clock_events_append_only: update rejected even for the owner');
select throws_like($$ delete from platform.sla_clock_events $$, '%APPEND_ONLY_VIOLATION%', 'platform.clock_events_append_only: delete rejected even for the owner');
select * from tests.assert_append_only('platform.sla_clock_events');

select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.sla_clock_events), 3, 'platform.rls.sla_clock_events_practitioner_reads_own');
select tests.act_as_practitioner(:'prc_2');
select is((select count(*)::int from platform.sla_clock_events), 0, 'platform.rls.sla_clock_events_other_practitioner_denied');
select tests.act_as_system();
select is((select count(*)::int from platform.sla_clock_events where clock_id = :'clk'), 3, 'platform.rls.sla_clock_events_system_reads');

select * from finish();
rollback;
