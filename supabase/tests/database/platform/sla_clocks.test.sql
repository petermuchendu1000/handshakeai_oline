-- platform.sla_clocks (26 §2.2, §3.8, §4.5; 00 §12.2): kernel clock commands. Gate and invariant tests:
-- platform.clock_owner_enforced (PLT-10), platform.pause_requires_dr_and_allowed_reason (PLT-8),
-- platform.breach_cannot_be_cleared and platform.explain_keeps_outcome_missed (PLT-9),
-- platform.extend_requires_allowed_reason_and_dr (PLT-31), platform.missing_holidays_fail_closed (PLT-12),
-- platform.parameter_change_does_not_move_running_clock (PLT-11); visibility by subject, tenant and staff.
begin;
select plan(29);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_calendar('GB-TST') as cal \gset
select tests.make_sla_definition('SLA-TEST-APPEAL', 'standing') as def \gset
select tests.make_sla_definition('SLA-TEST-RULE', 'labs', 'business_days', '{}', '{}', true) as def_rule \gset
select tests.make_sla_definition('SLA-TEST-HOURS', 'support', 'hours') as def_hours \gset
select gen_random_uuid() as subj \gset

-- Owner module only (PLT-10).
select tests.act_as_writer('pay');
select throws_like(format($$ select platform.start_clock('SLA-TEST-APPEAL', 'appeal', %L, 10, 'C4.appeal_sla_business_days@v1', %L) $$, :'subj', :'cal'),
                   '%PLATFORM.CLOCK_OWNER_MISMATCH%', 'platform.clock_owner_enforced: another module cannot start the clock');
select tests.act_as_writer('standing');
select platform.start_clock('SLA-TEST-APPEAL', 'appeal', :'subj', 10, 'C4.appeal_sla_business_days@v1', :'cal',
                            null, :'prc_1') as clk \gset
select throws_like(format($$ select platform.start_clock('SLA-TEST-APPEAL', 'appeal', %L, 10, 'x@v1', %L) $$, :'subj', :'cal'),
                   '%PLATFORM.CLOCK_ALREADY_OPEN%', 'platform.sla_clocks.one_open_clock_per_subject');
select throws_like($$ select platform.start_clock('SLA-UNKNOWN', 'appeal', gen_random_uuid(), 10, 'x@v1') $$,
                   '%PLATFORM.DEFINITION_MISSING%', 'platform.sla_clocks.unknown_code_fails_closed');
select throws_like(format($$ select platform.start_clock('SLA-TEST-APPEAL', 'appeal', gen_random_uuid(), 10, 'x@v1', %L, null, null, now() + interval '1 day') $$, :'cal'),
                   '%PLATFORM.EXPLICIT_DUE_AT_NOT_ALLOWED%', 'platform.sla_clocks.explicit_due_only_when_defined');
select tests.reset_actor();

select is((select status from platform.sla_clocks where id = :'clk'), 'running', 'platform.sla_clocks.started_running');
select is((select (due_at at time zone 'Europe/London')::time from platform.sla_clocks where id = :'clk'), '00:00'::time,
          'platform.sla_clocks.business_days_due_at_end_of_day');
select ok((select due_at > now() + interval '10 days' from platform.sla_clocks where id = :'clk'), 'platform.sla_clocks.business_days_skip_weekends');
select is((select count(*)::int from platform.outbox_events where type = 'platform.sla_clock.started' and aggregate_id = :'clk'), 1, 'platform.sla_clocks.started_event_emitted');
select is((select target_value from platform.sla_clocks where id = :'clk'), 10, 'platform.parameter_change_does_not_move_running_clock: target snapshot at start');

-- Pauses need an allowed reason and a DR (PLT-8).
select tests.act_as_writer('standing');
select throws_like(format($$ select platform.pause_clock(%L, 'not_a_reason', gen_random_uuid()) $$, :'clk'),
                   '%PLATFORM.PAUSE_REASON_NOT_ALLOWED%', 'platform.pause_requires_dr_and_allowed_reason: reason must be allowed');
select throws_like(format($$ select platform.pause_clock(%L, 'waiting_for_documents', null) $$, :'clk'),
                   '%PLATFORM.PAUSE_REQUIRES_DR%', 'platform.pause_requires_dr_and_allowed_reason: DR required');
select lives_ok(format($$ select platform.pause_clock(%L, 'waiting_for_documents', gen_random_uuid()) $$, :'clk'),
                'platform.pause_requires_dr_and_allowed_reason: allowed reason with DR pauses');
select lives_ok(format($$ select platform.resume_clock(%L, gen_random_uuid()) $$, :'clk'), 'platform.sla_clocks.resume_with_dr');
-- Extensions (PLT-31).
select throws_like(format($$ select platform.extend_clock(%L, now() + interval '60 days', 'other', gen_random_uuid()) $$, :'clk'),
                   '%PLATFORM.EXTENSION_REASON_NOT_ALLOWED%', 'platform.extend_requires_allowed_reason_and_dr: reason must be allowed');
select throws_like(format($$ select platform.extend_clock(%L, now() + interval '60 days', 'agreed_extension', null) $$, :'clk'),
                   '%PLATFORM.PAUSE_REQUIRES_DR%', 'platform.extend_requires_allowed_reason_and_dr: DR required');
select throws_like(format($$ select platform.extend_clock(%L, now(), 'agreed_extension', gen_random_uuid()) $$, :'clk'),
                   '%PLATFORM.VALUE_INVALID%', 'platform.extend_requires_allowed_reason_and_dr: only later');
select tests.reset_actor();

-- Breach: the sweep marks it; nothing clears it; stop is `missed`; an explanation keeps `missed` (PLT-9).
update platform.sla_clocks set started_at = now() - interval '30 days', due_at = now() - interval '1 day' where id = :'clk';
select tests.act_as_system();
select ok(platform.sweep_clocks() >= 1, 'platform.sla_clocks.sweep_marks_breach');
select tests.reset_actor();
select is((select status from platform.sla_clocks where id = :'clk'), 'breached', 'platform.breach_cannot_be_cleared: clock breached');
select throws_ok(format($$ update platform.sla_clocks set status = 'stopped', outcome = 'met', stopped_at = now() where id = %L $$, :'clk'),
                 '23514', null, 'platform.breach_cannot_be_cleared: outcome met impossible after breach');
select tests.act_as_writer('standing');
select is(platform.stop_clock(:'clk', 'decided'), 'missed', 'platform.breach_cannot_be_cleared: stop gives missed');
select lives_ok(format($$ select platform.explain_breach(%L, 'reviewer_capacity', 'Committed date shown on E-42') $$, :'clk'), 'platform.sla_clocks.explain_breach');
select tests.reset_actor();
select is((select outcome from platform.sla_clocks where id = :'clk'), 'missed', 'platform.explain_keeps_outcome_missed');

-- Explicit due date (SLA-RULE-GRACE pattern) and wall-clock hours.
select tests.act_as_writer('labs');
select platform.start_clock('SLA-TEST-RULE', 'standard_release', gen_random_uuid(), 0, 'n/a', :'cal', :'lab_a', null,
                            now() + interval '7 days') as clk_rule \gset
select tests.act_as_writer('support');
select platform.start_clock('SLA-TEST-HOURS', 'ticket', gen_random_uuid(), 4, 'support.x@v1') as clk_hours \gset
select tests.reset_actor();
select ok((select abs(extract(epoch from (due_at - (started_at + interval '4 hours')))) < 1 from platform.sla_clocks where id = :'clk_hours'),
          'platform.sla_clocks.hours_unit_is_wall_clock');

-- platform.missing_holidays_fail_closed (PLT-12): a calendar without holidays for the year refuses.
insert into platform.business_calendars (code, name, time_zone, status) values ('GB-EMP', 'Empty', 'Europe/London', 'active') returning id as cal_empty \gset
select tests.act_as_writer('standing');
select throws_like(format($$ select platform.start_clock('SLA-TEST-APPEAL', 'appeal', gen_random_uuid(), 5, 'x@v1', %L) $$, :'cal_empty'),
                   '%PLATFORM.CALENDAR_INCOMPLETE%', 'platform.missing_holidays_fail_closed');
select tests.reset_actor();

-- Visibility.
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.sla_clocks), 1, 'platform.rls.sla_clocks_practitioner_reads_own_subjects');
select tests.act_as_practitioner(:'prc_2');
select is((select count(*)::int from platform.sla_clocks), 0, 'platform.rls.sla_clocks_other_practitioner_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from platform.sla_clocks), 1, 'platform.rls.sla_clocks_tenant_reads_own');
select tests.act_as_lab(tests.lab_admin(:'lab_b'), :'lab_b');
select is((select count(*)::int from platform.sla_clocks where lab_org_id = :'lab_a'), 0, 'sec.cross_tenant_select_platform_sla_clocks');
select tests.act_as_writer('standing');
select throws_ok($$ insert into platform.sla_clocks (definition_id, clock_code, owner_module, subject_type, subject_id, status, target_value, target_unit, parameter_version_ref, started_at, due_at)
                    select id, clock_code, owner_module, 'appeal', gen_random_uuid(), 'running', 1, 'hours', 'x', now(), now() from platform.sla_definitions limit 1 $$,
                 '42501', null, 'platform.sla_clocks.written_only_through_kernel');
select tests.reset_actor();

select * from finish();
rollback;
