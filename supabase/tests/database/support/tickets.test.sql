-- support.tickets (24 §2.2, §3.1, §3.4, §6.2; I-1, I-6, I-7, I-8; C14, C16, C20) and the reporting views.
begin;
select no_plan();

select tests.support_lab_permissions();
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.practitioner_user(:'prc_1') as u1 \gset
select tests.make_staff(array['support_agent']) as agent \gset
select tests.make_staff(array['support_agent'], array[:'lab_b']::uuid[]) as agent_b \gset
select tests.make_staff(array['practitioner_advocate']) as advocate \gset
select tests.make_staff(array['practitioner_advocate']) as other_advocate \gset

select tests.support_ticket('pay', :'u1', :'prc_1') as t_pay \gset
select tests.support_ticket('lab_security', tests.lab_member(:'lab_a', 'lab_engineer'), null, :'lab_a', 'p1', 'lab_security') as t_lab_sec \gset
select tests.support_ticket('lab_delivery', tests.lab_member(:'lab_a', 'lab_project_manager'), null, :'lab_a', 'p3') as t_lab \gset

select ok((select current_clock_id is not null and reply_due_at is not null and clock_round = 1 and ref ~ '^TK-' from support.tickets where id = :'t_pay'),
          'support.open_ticket_has_running_clock: opened with clock round 1, reply-by and a TK ref');
select is((select sla_tier_clock_code from support.tickets where id = :'t_lab_sec'), 'SLA-SUPPORT-LAB-P1',
          'support.tickets.lab_tier_by_priority (L-25 P1)');

-- I-1: an open ticket of a clocked tier cannot exist without its clock.
select throws_ok($$ insert into support.tickets (audience, contact_route_id, origin_channel, requester_user_id, requester_practitioner_id,
                       subject, sla_tier_clock_code, assigned_team)
                     select 'practitioner', id, 'in_app', gen_random_uuid(), gen_random_uuid(), 'No clock', 'SLA-SUPPORT-HUMAN', 'support'
                       from support.contact_routes where key = 'something_else' $$,
                 '23514', null, 'support.open_ticket_has_running_clock: open without a clock is refused');
select is_empty($$ select * from support.ticket_clock_drift() $$, 'support.reconcile_ticket_clocks: no drift on fresh tickets');
update support.tickets set reply_due_at = reply_due_at + interval '1 day' where id = :'t_pay';
select results_eq($$ select problem from support.ticket_clock_drift() $$, $$ values ('reply_due_mismatch') $$,
                  'support.reconcile_ticket_clocks: reply_due_at drifting from the clock is reported');
update support.tickets t set reply_due_at = c.due_at from platform.sla_clocks c where c.id = t.current_clock_id and t.id = :'t_pay';

-- C14: the welfare route never opens a ticket; retired routes refuse new tickets; the route serves the audience.
select throws_like($$ insert into support.tickets (audience, contact_route_id, origin_channel, requester_user_id, requester_practitioner_id,
                         subject, assigned_team)
                       select 'practitioner', id, 'in_app', gen_random_uuid(), gen_random_uuid(), 'I need help', 'welfare'
                         from support.contact_routes where key = 'safety_welfare' $$,
                   'SUPPORT.ROUTE_NOT_AVAILABLE%', 'support.welfare_route_bypasses_ai_and_queue: safety and welfare never becomes a ticket (C14)');
select throws_like($$ insert into support.tickets (audience, contact_route_id, origin_channel, requester_user_id, subject, assigned_team, lab_org_id, priority, visibility)
                       select 'lab', id, 'in_app', gen_random_uuid(), 'Wrong audience', 'support', gen_random_uuid(), 'p3', 'lab_org'
                         from support.contact_routes where key = 'pay' $$,
                   'SUPPORT.ROUTE_NOT_AVAILABLE%', 'support.tickets.route_serves_the_audience');
update support.contact_routes set status = 'retired' where key = 'qualifications';
select throws_like(format($$ select tests.support_ticket('qualifications', %L, %L) $$, :'u1', :'prc_1'),
                   'SUPPORT.ROUTE_RETIRED%', 'support.tickets.retired_route_refuses_new_tickets (24 §3.6)');

-- I-8 (C16, C20): no lab thread carries a practitioner.
select throws_ok($$ insert into support.tickets (audience, contact_route_id, origin_channel, requester_user_id, requester_practitioner_id,
                       subject, assigned_team, lab_org_id, priority, visibility)
                     select 'lab', id, 'in_app', gen_random_uuid(), gen_random_uuid(), 'Mixed thread', 'delivery', gen_random_uuid(), 'p3', 'lab_org'
                       from support.contact_routes where key = 'lab_delivery' $$,
                 '23514', null, 'support.lab_ticket_never_exposes_identity: a lab ticket holds no practitioner');
select throws_ok($$ insert into support.tickets (audience, contact_route_id, origin_channel, requester_user_id, requester_practitioner_id,
                       subject, assigned_team, lab_org_id, visibility)
                     select 'practitioner', id, 'in_app', gen_random_uuid(), gen_random_uuid(), 'Mixed thread', 'support', gen_random_uuid(), 'lab_org'
                       from support.contact_routes where key = 'something_else' $$,
                 '23514', null, 'support.no_lab_practitioner_shared_thread: a practitioner ticket never joins a tenant');
select throws_ok($$ insert into support.tickets (audience, contact_route_id, origin_channel, requester_user_id, subject, assigned_team, lab_org_id, visibility)
                     select 'lab', id, 'in_app', gen_random_uuid(), 'No priority', 'delivery', gen_random_uuid(), 'lab_org'
                       from support.contact_routes where key = 'lab_other' $$,
                 '23514', null, 'support.tickets.lab_priority_required (SUPPORT.PRIORITY_REQUIRED)');

-- 24 §3.1 transitions; the route is pinned.
select tests.act_as_writer('support');
select throws_like(format($$ update support.tickets set status = 'reopened' where id = %L $$, :'t_pay'),
                   'SUPPORT.INVALID_STATE%', 'support.tickets.transitions: open cannot be reopened');
select throws_ok(format($$ update support.tickets set status = 'resolved' where id = %L $$, :'t_pay'), '23514', null,
                 'support.tickets.resolved_needs_code_time_and_window');
select throws_like(format($$ update support.tickets set contact_route_id = (select id from support.contact_routes where key = 'briefs_workspace') where id = %L $$, :'t_pay'),
                   'SUPPORT.ROUTE_PINNED%', 'support.reroute_keeps_round_start: the route changes only with a rerouted event');
insert into support.ticket_events (ticket_id, event_type, detail, actor_kind) values (:'t_pay', 'rerouted', '{"to":"briefs_workspace"}', 'staff');
select lives_ok(format($$ update support.tickets set contact_route_id = (select id from support.contact_routes where key = 'briefs_workspace'),
                          assigned_team = 'support' where id = %L $$, :'t_pay'),
                'support.reroute_keeps_round_start: re-routing with its event');
select throws_like(format($$ update support.tickets set requester_user_id = gen_random_uuid() where id = %L $$, :'t_pay'),
                   'APPEND_ONLY_VIOLATION%', 'support.tickets.requester_immutable');
select tests.reset_actor();

-- I-7: resolving never hides a miss (the clock's outcome follows due_at).
select tests.support_ticket('something_else', :'u1', :'prc_1', null, null, null, null, now() - interval '1 hour') as t_late \gset
select tests.act_as_writer('support');
select is(platform.stop_clock((select current_clock_id from support.tickets where id = :'t_late'), 'resolved'), 'missed',
          'support.resolve_does_not_hide_miss: resolving after the due time records missed');
select lives_ok(format($$ update support.tickets set status = 'resolved', resolution_code = 'answered', resolved_at = now(),
                          reopen_until = now() + interval '14 days', resolution_no = 1 where id = %L $$, :'t_late'),
                'support.tickets.transitions: open -> resolved');
select lives_ok(format($$ update support.tickets set status = 'reopened', reopened_count = 1 where id = %L $$, :'t_late'),
                'support.tickets.transitions: resolved -> reopened inside the window');
select tests.reset_actor();
select is((select outcome from platform.sla_clocks c join support.tickets t on t.current_clock_id = c.id where t.id = :'t_late'), 'missed',
          'support.resolve_does_not_hide_miss: the outcome stays missed');
select tests.support_ticket('something_else', :'u1', :'prc_1') as t_closed \gset
update support.tickets set status = 'resolved', resolution_code = 'answered', resolved_at = now() - interval '20 days',
       reopen_until = now() - interval '6 days', resolution_no = 1 where id = :'t_closed';
select throws_like(format($$ update support.tickets set status = 'reopened' where id = %L $$, :'t_closed'),
                   'SUPPORT.REOPEN_WINDOW_CLOSED%', 'support.tickets.reopen_window (E-54: a follow-up ticket instead)');

-- RLS (24 §6.2).
select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('support.tickets'), 3, 'support.rls.tickets_requester_reads_own');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('support.tickets'), 0, 'support.rls.tickets_other_practitioner_denied');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is(tests.visible_count('support.tickets'), 1, 'support.rls.tickets_lab_member_reads_lab_org_threads');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_security_reviewer'), :'lab_a');
select is(tests.visible_count('support.tickets'), 2, 'support.rls.tickets_lab_security_needs_support_security_read');
select tests.act_as_lab(tests.lab_admin(:'lab_b'), :'lab_b');
select is(tests.visible_count('support.tickets'), 0, 'support.lab_ticket_cross_tenant_denied: another tenant reads nothing');
select tests.act_as_staff(:'agent');
select ok(tests.visible_count('support.tickets') >= 5, 'support.rls.tickets_staff_masked_read');
select tests.act_as_staff(:'agent_b');
select is(tests.visible_count('support.tickets', format('lab_org_id = %L', :'lab_a')), 0,
          'support.lab_ticket_cross_tenant_denied: staff without a grant on the tenant read no lab tickets');
select tests.act_as_anon();
select throws_ok($$ select * from support.tickets $$, '42501', null, 'support.rls.tickets_anon_denied');
select tests.reset_actor();

-- The Advocate reads only assigned practitioners' tickets (support:read is not theirs).
insert into support.advocate_assignments (scope_kind, practitioner_id, advocate_staff_member_id, action, reason_code, effective_at)
values ('practitioner', :'prc_1', tests.staff_member_id(:'advocate'), 'assign', 'new_case', now());
select tests.act_as_staff(:'advocate');
select is(tests.visible_count('support.tickets', 'requester_practitioner_id is not null'), 3,
          'support.rls.tickets_advocate_reads_assigned_practitioner');
select tests.act_as_staff(:'other_advocate');
select is(tests.visible_count('support.tickets', format('requester_practitioner_id = %L', :'prc_1')), 3,
          'support.rls.tickets_masked_queue_for_every_staff_role (24 §6.1 support:read_masked)');
select tests.reset_actor();

-- Reporting views (34 §6.3): app_system reads all; staff read their own masked queue through security_invoker
-- (20261010600000, for the A-31 health panel); anon and an actor with no staff permission read nothing.
select tests.act_as_system();
select ok((select count(*) from support.rv_ticket_first_reply) >= 5, 'support.rv_ticket_first_reply: one row per ticket and clock round');
select ok((select count(*) from support.rv_ticket_first_reply where outcome = 'missed') >= 1, 'support.rv_ticket_first_reply: misses are reported');
select ok((select sum(ticket_count) from support.rv_ticket_volume) >= 5, 'support.rv_ticket_volume: per route and week');
select tests.act_as_staff(:'agent');
select ok((select count(*) from support.rv_ticket_first_reply) >= 1, 'support.rv_ticket_first_reply: staff read it for the A-31 health panel');
-- Scoping this to `audience = 'lab'` asserted nothing: a practitioner holds no staff permission, so
-- `ticket_events__select__staff` and `tickets__select__staff` give it no rows at all and the lab count is 0
-- however badly the view leaks. Count the whole view, which is the property 20261010600000 relies on: for an
-- actor with no staff permission the panel is empty, not an error and not someone else's rows.
select tests.act_as_practitioner(:'prc_1');
select is((select count(*) from support.rv_ticket_first_reply)::int, 0,
          'support.rv_ticket_first_reply: security_invoker gives an actor with no staff permission no rows at all');
-- Two defences, both needed for this to throw: the view's grant stops at `authenticated`, and behind it
-- security_invoker checks anon against the relations underneath (it holds SELECT on none of them).
select tests.act_as_anon();
select throws_ok($$ select * from support.rv_ticket_first_reply $$, '42501', null,
                 'support.rv_ticket_first_reply: never for anon (the grant stops at authenticated)');
select tests.reset_actor();

select * from tests.assert_cross_tenant_denied('support.tickets', :'lab_a', :'lab_b');

select * from finish();
rollback;
