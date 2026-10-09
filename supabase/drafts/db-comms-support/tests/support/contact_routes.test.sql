-- support.contact_routes (24 §2.2, §2.3): the seeded catalogue, route rules the database holds, RLS.
begin;
select no_plan();

select tests.make_practitioner() as prc \gset

select is((select count(*)::int from support.contact_routes where status = 'active'), 23, 'support.contact_routes.seeded (24 §2.3)');
-- C14: the safety route is first-class, never behind AI, and opens 25's welfare request, not a ticket.
select results_eq($$ select ai_answer_allowed, redirect_kind, sla_clock_code, sort_order = (select min(sort_order) from support.contact_routes)
                       from support.contact_routes where key = 'safety_welfare' $$,
                  $$ values (false, 'welfare_request', null::text, true) $$,
                  'support.welfare_route_bypasses_ai_and_queue: no AI, welfare redirect, no ticket clock, listed first');
-- C5: the pay route offers a pay query with its own clock.
select is((select redirect_kind from support.contact_routes where key = 'pay'), 'pay_query_suggest',
          'support.pay_route_offers_pay_query (17 SLA-DISPUTE)');
select is((select redirect_kind from support.contact_routes where key = 'good_standing'), 'standing_pages',
          'support.no_standing_write_path: Standing questions are routed to the review pages and the Advocate (D-53)');
-- C8 / C15 / Q-24-17: AI answers never on Standing, welfare, privacy, security, account access or lab routes.
select is_empty($$ select key from support.contact_routes where ai_answer_allowed
                    and (audience in ('lab','system') or key in ('good_standing','safety_welfare','privacy','security_report','account_access')) $$,
                'support.llm_payload_minimised: no AI on sensitive or lab routes (DB part)');
select throws_ok($$ update support.contact_routes set ai_answer_allowed = true where key = 'good_standing' $$, '23514', null,
                 'support.contact_routes.ai_never_on_good_standing');
select throws_ok($$ update support.contact_routes set ai_answer_allowed = true where key = 'lab_quality' $$, '23514', null,
                 'support.contact_routes.ai_never_on_lab_routes');
select throws_ok($$ update support.contact_routes set sla_clock_code = null where key = 'pay' $$, '23514', null,
                 'support.sla_copy_from_parameter: every promising route names its clock (target from the parameter)');
select is((select count(*)::int from support.contact_routes where audience = 'lab' and priority_required and default_priority = 'p3'), 7,
          'support.contact_routes.lab_routes_need_priority (P1-P4, default P3)');
select is((select array_agg(key order by key) from support.contact_routes where allows_aal1_session), array['account_access'],
          'support.contact_routes.aal1_only_for_lost_device (S-04)');

select tests.act_as_anon();
select is(tests.visible_count('support.contact_routes'), 6, 'support.rls.contact_routes_anon_reads_visitor_routes (M-16, S-04, S-06, S-14, S-19, S-21)');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('support.contact_routes'), 23, 'support.rls.contact_routes_authenticated_reads_active');
select throws_ok($$ update support.contact_routes set status = 'retired' where key = 'accessibility' $$, '42501', null,
                 'support.rls.contact_routes_written_by_sync_only');
select tests.reset_actor();
update support.contact_routes set status = 'retired' where key = 'accessibility';
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('support.contact_routes'), 22, 'support.rls.contact_routes_retired_hidden');
select tests.reset_actor();

select * from finish();
rollback;
