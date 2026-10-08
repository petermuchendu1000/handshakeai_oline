-- Pay reference tables, cycles, accounts and the remaining ledgers (17 §2.2.1, §2.2.3, §2.2.5, §2.2.7, §3.2, §3.13).
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(21);

select tests.make_practitioner() as prc \gset
insert into pay.accounting_periods (period_key) values (pay.period_key_of(now()));

-- Contracting entities: per-country data (C20), no cross-module FK.
select tests.act_as_writer('pay');
select lives_ok($$ insert into pay.contracting_entities (legal_name, country_code, base_currency, registered_address,
                     statement_legal_text_key, business_calendar_code) values ('Example Entity Ltd', 'GB', 'GBP', 'Registered office to be confirmed', 'pay.statement.footer.gb', 'GB-ENG') $$,
                'pay.c20.rails_from_table_only: a contracting entity is a row per jurisdiction');
select throws_like($$ insert into pay.contracting_entities (legal_name, country_code, base_currency, registered_address,
                     statement_legal_text_key, business_calendar_code) values ('X', 'gb', 'GBP', 'Y', 'k', 'c') $$,
                   '%ck_contracting_entities__country_code%', 'pay.contracting_entities: ISO country codes only');

-- Pay cycles: no overlap, exactly one open (D-25).
insert into pay.pay_cycles (cadence, period_start_at, cutoff_at, scheduled_pay_on, send_not_before_at, schedule_parameter_version_id)
values ('biweekly', now() - interval '3 days', now() + interval '11 days', current_date + 14, now() + interval '14 days', gen_random_uuid());
select throws_like($$ insert into pay.pay_cycles (cadence, period_start_at, cutoff_at, scheduled_pay_on, send_not_before_at, schedule_parameter_version_id, status, closed_at)
                      values ('biweekly', now(), now() + interval '20 days', current_date + 28, now() + interval '28 days', gen_random_uuid(), 'closed', now()) $$,
                   '%ex_pay_cycles__no_overlap%', 'pay.cycles.no_overlap: cycles never overlap');
select throws_like($$ insert into pay.pay_cycles (cadence, period_start_at, cutoff_at, scheduled_pay_on, send_not_before_at, schedule_parameter_version_id)
                      values ('biweekly', now() + interval '11 days', now() + interval '25 days', current_date + 28, now() + interval '28 days', gen_random_uuid()) $$,
                   '%uq_pay_cycles__one_open%', 'pay.cycles.one_open: exactly one open cycle');
select tests.reset_actor();
select is((select lock_version from pay.pay_cycles), 0, 'pay.cycles: audit columns are maintained');

-- Accounting periods (17 §3.13): open -> closing -> closed; closed is terminal and needs its facts.
select throws_like($$ update pay.accounting_periods set status = 'closed' $$, 'PAY.PERIOD_TRANSITION_INVALID%',
                   'pay.journal.no_posting_into_closed_period: a period closes only through closing');
update pay.accounting_periods set status = 'closing';
select throws_like($$ update pay.accounting_periods set status = 'closed' $$, '%ck_accounting_periods__closed%',
                   'pay.journal.no_posting_into_closed_period: closing records approver, DR and trial-balance hash');
update pay.accounting_periods set status = 'open';

-- gl_accounts: chart attributes only, then only status; closing needs a zero balance.
select tests.act_as_writer('pay');
select pay.post_journal_entry(jsonb_build_object('entryType', 'accrual', 'sourceType', 'pay_line_event', 'sourceId', gen_random_uuid(),
         'idempotencyKey', 'ref:1', 'descriptionCode', 'test.entry'),
       jsonb_build_array(
         jsonb_build_object('account', jsonb_build_object('code', '5010', 'currency', 'USD'), 'direction', 'debit', 'amountMinor', '700', 'currency', 'USD'),
         jsonb_build_object('account', jsonb_build_object('code', '2020', 'currency', 'USD', 'practitionerId', :'prc'), 'direction', 'credit', 'amountMinor', '700', 'currency', 'USD'))) as je \gset
select throws_like($$ update pay.gl_accounts set allow_negative = true where code = '2020' $$, '%permission denied%',
                   'pay.gl_accounts: writer_pay may change only status');
select throws_like($$ update pay.gl_accounts set status = 'closed' where code = '2020' $$, 'PAY.ACCOUNT_NOT_ZERO%',
                   'pay.gl_accounts: an account closes only at zero balance');
select tests.reset_actor();
select throws_like($$ update pay.gl_accounts set allow_negative = true where code = '2020' $$, 'APPEND_ONLY_VIOLATION%',
                   'pay.gl_accounts: chart attributes never change');
select throws_like($$ insert into pay.gl_accounts (code, name, account_class, normal_side, allow_negative, subledger_type, currency)
                      values ('2020', 'payable_accepted', 'liability', 'credit', true, 'none', 'EUR') $$, 'PAY.ACCOUNT_INVALID%',
                   'pay.gl_accounts: accounts carry exactly the chart''s attributes');
select is((select count(*)::int from pay.gl_chart()), 31, 'pay.gl_chart: the 17 §2.2.7 chart of accounts');
select is((select count(*)::int from pay.gl_chart() where subledger_type = 'practitioner' and not allow_negative), 4,
          'pay.journal.practitioner_liability_never_negative: all four practitioner liabilities are allow_negative = false');

-- Wind-down calculations (C2): shortfall and amount follow the formula; append-only.
select tests.act_as_writer('pay');
select throws_like(format($$ insert into pay.wind_down_calculations (ending_notice_id, placement_id, practitioner_id, revision, as_of_at,
                     notice_days_required, notice_days_given, shortfall_days, expected_hours_rule, expected_hours_rule_version,
                     offer_seconds_per_week, trailing_seconds_per_week, expected_seconds_per_week, shortfall_expected_seconds,
                     locked_rate_minor, currency, amount_minor, formula_version, calculation_sha256, billable_class)
                     values (gen_random_uuid(), gen_random_uuid(), %L, 0, now(), 14, 4, 9, 'higher_of', 1, 72000, 60000, 72000, 102857,
                             6000, 'USD', 171428, 'wd_v1', repeat('a', 64), 'absorbed') $$, :'prc'),
                   '%ck_wind_down_calculations__shortfall_days%', 'pay.c2.wind_down_accrued_for_short_notice: shortfall = required - given notice days');
select throws_like(format($$ insert into pay.wind_down_calculations (ending_notice_id, placement_id, practitioner_id, revision, as_of_at,
                     notice_days_required, notice_days_given, shortfall_days, expected_hours_rule, expected_hours_rule_version,
                     offer_seconds_per_week, trailing_seconds_per_week, expected_seconds_per_week, shortfall_expected_seconds,
                     locked_rate_minor, currency, amount_minor, formula_version, calculation_sha256, billable_class)
                     values (gen_random_uuid(), gen_random_uuid(), %L, 0, now(), 14, 4, 10, 'higher_of', 1, 72000, 60000, 72000, 102857,
                             6000, 'USD', 171000, 'wd_v1', repeat('a', 64), 'absorbed') $$, :'prc'),
                   '%ck_wind_down_calculations__amount_minor%', 'pay.c2.wind_down_accrued_for_short_notice: the amount is (rate x seconds + 1800) / 3600');
insert into pay.wind_down_calculations (ending_notice_id, placement_id, practitioner_id, revision, as_of_at,
  notice_days_required, notice_days_given, shortfall_days, expected_hours_rule, expected_hours_rule_version,
  offer_seconds_per_week, trailing_seconds_per_week, expected_seconds_per_week, shortfall_expected_seconds,
  locked_rate_minor, currency, amount_minor, formula_version, calculation_sha256, billable_class)
values (gen_random_uuid(), gen_random_uuid(), :'prc', 0, now(), 14, 4, 10, 'higher_of', 1, 72000, 60000, 72000, 102857,
        6000, 'USD', 171428, 'wd_v1', repeat('a', 64), 'absorbed');
insert into pay.fx_rates (base_currency, quote_currency, rate, source, fetched_at) values ('USD', 'EUR', 0.92, 'ecb_reference', now());
select tests.reset_actor();

select tests.assert_append_only('pay.wind_down_calculations');
select tests.assert_append_only('pay.fx_rates');

select * from finish();
rollback;
