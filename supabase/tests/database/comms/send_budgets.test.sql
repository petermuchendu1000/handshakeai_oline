-- comms.send_budgets and comms.reserve_send_budget (22 §2.2, §4.4; COM-7; 02 row 9; 35 R-150).
-- Resend Free: 100 a day, 3,000 a month; reserve 30 for p0/p1; nudge headroom 20 (the parameter defaults).
begin;
select no_plan();

select tests.make_practitioner() as prc \gset
select tests.make_staff(array['comms_editor']) as editor \gset
select '2026-10-09 12:00:00+00'::timestamptz as at \gset

select tests.act_as_writer('comms');
select throws_like(format($$ select comms.reserve_send_budget('resend', 'p0_auth_security', 1, 20, %L) $$, :'at'),
                   'COMMS.BUDGET_PERIOD_MISSING%', 'comms.budget_never_exceeds_limit: no counter row, no send (fails closed)');
select ok(comms.ensure_send_budget('resend', 'day', '2026-10-09', 100, 30) is not null, 'comms.budget_monitor: day row created');
select ok(comms.ensure_send_budget('resend', 'month', '2026-10-09', 3000, 30) is not null, 'comms.budget_monitor: month row created (first of month)');
select is(comms.ensure_send_budget('resend', 'day', '2026-10-09', 100, 30),
          (select id from comms.send_budgets where period = 'day' and period_start = '2026-10-09'), 'comms.budget_monitor: idempotent');
select is((select period_start from comms.send_budgets where period = 'month'), '2026-10-01'::date, 'comms.send_budgets.month_row_starts_on_the_1st');

-- p2 may use up to limit - reserve = 70.
select is((comms.reserve_send_budget('resend', 'p2_transactional', 50, 20, :'at') ->> 'allowed')::boolean, true,
          'comms.budget_reserves_rights_headroom: p2 sends inside limit minus reserve');
select is((comms.reserve_send_budget('resend', 'p3_nudge', 1, 20, :'at') ->> 'reason'), 'budget_day',
          'comms.budget_reserves_rights_headroom: nudges stop at limit minus reserve minus headroom (50)');
select is((comms.reserve_send_budget('resend', 'p2_transactional', 20, 20, :'at', 7000, 80, 2400) ->> 'alert_70')::boolean, true,
          'comms.budget_monitor: the 70% alert fires once at 70 sends');
select is((comms.reserve_send_budget('resend', 'p2_transactional', 1, 20, :'at') ->> 'reason'), 'budget_day',
          'comms.budget_reserves_rights_headroom: transactional mail cannot take the p0/p1 reserve');
select is((select deferred_count from comms.send_budgets where period = 'day'), 2,
          'comms.send_budgets.deferred_counted: refused sends are counted as deferred');
-- p1 rights and p0 sign-in use the reserve up to the hard limit.
select is((comms.reserve_send_budget('resend', 'p1_rights', 25, 20, :'at', 7000, 80, 2400) ->> 'upgrade_trigger')::boolean, true,
          'comms.budget_monitor: upgrade trigger recorded when a day passes 80 sends (02 row 9)');
select is((comms.reserve_send_budget('resend', 'p0_auth_security', 5, 20, :'at') ->> 'allowed')::boolean, true,
          'comms.budget_reserves_rights_headroom: sign-in codes always have the reserve');
select is((select used_count from comms.send_budgets where period = 'day'), 100, 'comms.budget_never_exceeds_limit: exactly at the limit');
select is((comms.reserve_send_budget('resend', 'p0_auth_security', 1, 20, :'at') ->> 'reason'), 'budget_day',
          'comms.budget_never_exceeds_limit: not even p0 goes past the provider cap');
select is((select used_count from comms.send_budgets where period = 'month'), 100, 'comms.budget_never_exceeds_limit: month counts the same sends');
select ok((select alert_70_at is not null and upgrade_trigger_at is not null from comms.send_budgets where period = 'day'),
          'comms.budget_monitor: alert and trigger instants kept on the row');
-- Release on a retryable provider error (22 §3.2 sending -> queued).
select comms.release_send_budget('resend', 5, :'at');
select is((select used_count from comms.send_budgets where period = 'day'), 95, 'comms.release_send_budget: slots return on retry');
select results_eq(format($$ select priority_class, day_remaining from comms.send_capacity('resend', 20, %L) $$, :'at'),
                  $$ values ('p0_auth_security', 5), ('p1_rights', 5), ('p2_transactional', 0), ('p3_nudge', 0), ('p4_bulk', 0) $$,
                  'comms.send_capacity: remaining quota per class (A-10/A-16 preflight)');
-- Month cap refuses even when the day has room.
update comms.send_budgets set used_count = 2998 where period = 'month';
select is((comms.reserve_send_budget('resend', 'p1_rights', 5, 20, :'at') ->> 'reason'), 'budget_month',
          'comms.budget_never_exceeds_limit: the monthly cap applies too');
select throws_ok($$ update comms.send_budgets set used_count = 101 where period = 'day' $$, '23514', null,
                 'comms.budget_never_exceeds_limit: the check constraint is the last line of defence');
select throws_like($$ select comms.reserve_send_budget('resend', 'p9', 1, 20, now()) $$, 'COMMS.VALUE_INVALID%', 'comms.reserve_send_budget.unknown_class');
select tests.reset_actor();

select tests.act_as_staff(:'editor');
select is(tests.visible_count('comms.send_budgets'), 2, 'comms.rls.send_budgets_staff_with_comms_read');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('comms.send_budgets'), 0, 'comms.rls.send_budgets_practitioner_denied');
select throws_ok($$ select comms.reserve_send_budget('resend', 'p0_auth_security', 1, 20, now()) $$, '42501', null,
                 'comms.rls.reserve_send_budget_writer_only');
select tests.reset_actor();

select * from finish();
rollback;
