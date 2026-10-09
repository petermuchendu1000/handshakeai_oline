-- 17 payees and closure (X7), payout methods and tax profiles (C15), rails (C20) and reconciliation (17 §2.2.1,
-- §2.2.2, §2.2.8, §3.11, §3.14, §4.12, §4.15; PAY-I12, PAY-I18, PAY-I25).
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc2 \gset
select tests.make_staff(array['finance_preparer']) as fin \gset
select tests.make_staff(array['finance_approver']) as fin2 \gset
select tests.make_staff(array['appeals_reviewer']) as masked \gset

-- Fixture: an open accounting period, a published pay method and card, an open cycle, line and event helpers
-- (as in pay_lines.test.sql; events post their journal entries through pay.post_journal_entry).
insert into pay.accounting_periods (period_key) values (pay.period_key_of(now()));
insert into pay.rate_methods (id, key, name) values ('0192f2a0-0000-7000-8000-0000000a0001', 'pay_sheet', 'Pay sheet');
insert into pay.rate_method_versions (id, rate_method_id, version_no, location_policy, overrun_cap_kind, overrun_cap_multiple_bps,
                                      unit_overrun_rule, wind_down_formula_version, late_credit_formula_version, parameter_snapshot, body)
values ('0192f2a0-0000-7000-8000-0000000a0011', '0192f2a0-0000-7000-8000-0000000a0001', 1, 'parity', 'multiple_of_estimate_max',
        20000, 'hourly_equivalent_to_cap', 'wd_v1', 'lc_v1', '[]', '{}');
insert into pay.rate_cards (id, rate_method_version_id, pay_subject, field_id, level, rate_minor, rate_unit, currency, estimate_min_seconds, estimate_max_seconds)
values ('0192f2a0-0000-7000-8000-0000000a0101', '0192f2a0-0000-7000-8000-0000000a0011', 'pairwise', null, null, 6000, 'hour', 'USD', 600, 1200);
update pay.rate_method_versions set status = 'in_review', content_sha256 = repeat('c', 64) where id = '0192f2a0-0000-7000-8000-0000000a0011';
update pay.rate_method_versions set status = 'published', effective_from_at = now() - interval '1 day', published_at = now(),
       publish_dr_id = gen_random_uuid() where id = '0192f2a0-0000-7000-8000-0000000a0011';
insert into pay.pay_cycles (id, cadence, period_start_at, cutoff_at, scheduled_pay_on, send_not_before_at, schedule_parameter_version_id)
values ('0192f2a0-0000-7000-8000-0000000c0001', 'biweekly', now() - interval '3 days', now() + interval '11 days',
        current_date + 14, now() + interval '14 days', gen_random_uuid());

create function pg_temp.line(p_prc uuid, p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v jsonb; v_id uuid := gen_random_uuid();
begin
  v := jsonb_build_object('id', v_id, 'practitioner_id', p_prc, 'line_type', 'brief_time', 'direction', 'credit',
         'source_type', 'work_session', 'source_id', gen_random_uuid(), 'cycle_id', '0192f2a0-0000-7000-8000-0000000c0001',
         'work_date_on', current_date, 'rate_source', 'rate_card', 'rate_card_id', '0192f2a0-0000-7000-8000-0000000a0101',
         'rate_method_version_id', '0192f2a0-0000-7000-8000-0000000a0011', 'rate_minor', 6000, 'rate_unit', 'hour',
         'logged_seconds', 1500, 'paid_seconds', 1500, 'cap_seconds', 2400, 'amount_minor', 2500, 'currency', 'USD',
         'billable_class', 'billable', 'brief_id', gen_random_uuid(), 'revision', 0, 'recorded_at', now()) || p_extra;
  perform set_config('role', 'writer_pay', true);
  insert into pay.pay_lines select * from jsonb_populate_record(null::pay.pay_lines, v);
  perform set_config('role', 'none', true);
  return v_id;
end $$;
create function pg_temp.event(p_line uuid, p_seq int, p_type text, p_from text, p_to text, p_debit text, p_credit text, p_extra jsonb default '{}')
returns uuid language plpgsql as $$
declare v_event uuid := gen_random_uuid(); v_entry uuid; l pay.pay_lines; v jsonb;
begin
  select * into l from pay.pay_lines where id = p_line;
  perform set_config('role', 'writer_pay', true);
  if p_debit is not null then
    v_entry := pay.post_journal_entry(
      jsonb_build_object('entryType', case p_type when 'submitted' then 'accrual'
                                       when 'accepted' then case when p_from is null then 'accrual' else 'acceptance' end
                                       when 'held' then 'hold' when 'released' then 'release' when 'included' then 'inclusion'
                                       when 'forfeited' then 'forfeiture' when 'superseded' then 'reversal'
                                       when 'paid' then 'payout_settled' else p_type end, 'sourceType', 'pay_line_event',
                         'sourceId', v_event, 'idempotencyKey', 'ple:' || v_event, 'descriptionCode', 'pay.line_event')
      || case when p_extra ? 'decision_record_id' then jsonb_build_object('decisionRecordId', p_extra ->> 'decision_record_id') else '{}'::jsonb end,
      jsonb_build_array(
        jsonb_build_object('account', jsonb_strip_nulls(jsonb_build_object('code', p_debit, 'currency', l.currency,
                             'practitionerId', case when p_debit like '20%' then l.practitioner_id end)),
                           'direction', 'debit', 'amountMinor', l.amount_minor::text, 'currency', l.currency, 'payLineId', l.id),
        jsonb_build_object('account', jsonb_strip_nulls(jsonb_build_object('code', p_credit, 'currency', l.currency,
                             'practitionerId', case when p_credit like '20%' then l.practitioner_id end)),
                           'direction', 'credit', 'amountMinor', l.amount_minor::text, 'currency', l.currency, 'payLineId', l.id)));
  end if;
  v := jsonb_build_object('id', v_event, 'pay_line_id', p_line, 'seq', p_seq, 'event_type', p_type, 'from_status', p_from,
         'to_status', p_to, 'journal_entry_id', v_entry, 'idempotency_key', 'ev:' || v_event, 'occurred_at', now(), 'recorded_at', now()) || p_extra;
  insert into pay.pay_line_events select * from jsonb_populate_record(null::pay.pay_line_events, v);
  perform set_config('role', 'none', true);
  return v_event;
end $$;
-- An accepted line (Dr 5010, Cr 2020).
create function pg_temp.accepted_line(p_prc uuid) returns uuid language plpgsql as $$
declare v uuid := pg_temp.line(p_prc);
begin
  perform pg_temp.event(v, 1, 'accepted', null, 'accepted', '5010', '2020');
  return v;
end $$;
grant execute on all functions in schema pg_temp to public;

insert into pay.contracting_entities (id, legal_name, country_code, base_currency, registered_address, statement_legal_text_key, business_calendar_code)
values ('0192f2a0-0000-7000-8000-00000000ce01', 'Example Entity Ltd', 'GB', 'USD', 'Registered office to be confirmed', 'pay.statement.footer.gb', 'GB-ENG');
insert into pay.provider_accounts (id, provider, product, external_account_ref, currency, contracting_entity_id, mode, secrets_ref)
values ('0192f2a0-0000-7000-8000-000000000a01', 'stripe', 'connect', 'acct_test_1', 'USD', '0192f2a0-0000-7000-8000-00000000ce01', 'test', 'STRIPE_TEST_KEY');

-- ---------------------------------------------------------------------------------------
-- C20 rails, C15 payout methods and tax profiles
-- ---------------------------------------------------------------------------------------
select tests.act_as_writer('pay');
insert into pay.pay_rails (id, country_code, rail, provider_account_id, contracting_entity_id, source_currency, payout_currency, fee_formula,
                           speed_min_business_days, speed_max_business_days)
values ('0192f2a0-0000-7000-8000-000000000b01', 'GB', 'stripe_connect', '0192f2a0-0000-7000-8000-000000000a01',
        '0192f2a0-0000-7000-8000-00000000ce01', 'USD', 'USD', '{}', 1, 2),
       ('0192f2a0-0000-7000-8000-000000000b02', 'DE', 'wise', '0192f2a0-0000-7000-8000-000000000a01',
        '0192f2a0-0000-7000-8000-00000000ce01', 'USD', 'EUR', '{}', 1, 3);
select throws_like($$ update pay.pay_rails set status = 'active' where id = '0192f2a0-0000-7000-8000-000000000b01' $$,
                   '%ck_pay_rails__change_dr%', 'pay.c20.rails_from_table_only: a live rail change carries its DR');
update pay.pay_rails set status = 'active', change_dr_id = gen_random_uuid() where id = '0192f2a0-0000-7000-8000-000000000b01';
select tests.act_as_anon();
select is(tests.visible_count('pay.pay_rails'), 1, 'pay.c20.rails_from_table_only: the public reads live rails only, never planned ones');
select tests.reset_actor();

select tests.act_as_writer('pay');
insert into pay.payout_methods (practitioner_id, pay_rail_id, provider_account_id, provider_payee_ref, display_hint, payout_currency, status,
                                priority, changed_at, eligible_from_at)
values (:'prc', '0192f2a0-0000-7000-8000-000000000b01', '0192f2a0-0000-7000-8000-000000000a01', 'acct_prc_one', 'Bank 4421 USD', 'USD',
        'ready', 1, now(), now() + interval '2 days') returning id as pm \gset
select throws_like(format($$ insert into pay.payout_methods (practitioner_id, pay_rail_id, provider_account_id, payout_currency, status, priority,
                               changed_at, eligible_from_at)
                             values (%L, '0192f2a0-0000-7000-8000-000000000b01', '0192f2a0-0000-7000-8000-000000000a01', 'USD', 'pending_setup', 2,
                                     now(), now() - interval '1 day') $$, :'prc'),
                   '%ck_payout_methods__eligible%', 'pay.payout_method.change_hold_respected: a method is eligible only after its change');
select throws_like(format($$ update pay.payout_methods set provider_payee_ref = 'acct_other' where id = %L $$, :'pm'),
                   'PAY.PAYOUT_METHOD_IMMUTABLE%', 'pay.c15.no_bank_or_tin_columns: a changed destination is a new method (provider token, never bank details)');
select throws_like(format($$ insert into pay.tax_profiles (practitioner_id, form_type, collected_via) values (%L, 'w8ben', 'in_app') $$, :'prc'),
                   '%ck_tax_profiles__in_app%', 'pay.c15.no_bank_or_tin_columns: an in-app W-8BEN is a signed, hashed file, never parsed into columns');
select throws_like(format($$ insert into pay.tax_profiles (practitioner_id, form_type, collected_via) values (%L, 'w9', 'in_app') $$, :'prc'),
                   '%ck_tax_profiles__form_channel%', 'pay.c15.no_bank_or_tin_columns: a W-9 is collected by the provider only');
select tests.reset_actor();
select is((select count(*)::int from information_schema.columns
            where table_schema = 'pay' and column_name ~ '(iban|account_number|routing|sort_code|card_number|tin$|ssn|tax_id)'), 0,
          'pay.c15.no_bank_or_tin_columns: no pay column stores bank, card or tax identifiers');
select tests.act_as_staff(:'masked');
select results_eq(format($$ select provider_payee_ref, display_hint from pay.payout_methods_masked_v where id = %L $$, :'pm'),
                  $$ values (null::text, 'stripe_connect · USD'::text) $$, 'pay.rls.payout_methods_masked_v_hides_destination');
select is(tests.visible_count('pay.payout_methods'), 0, 'pay.rls.payout_methods_masked_reader_denied_table');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('pay.payout_methods'), 1, 'pay.rls.payout_methods_owner_reads_own');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------
-- X7: a payee never closes while pay is owed
-- ---------------------------------------------------------------------------------------
select pg_temp.accepted_line(:'prc') as l1 \gset
select tests.act_as_writer('pay');
insert into pay.payees (practitioner_id, contracting_entity_id, country_code, contract_currency, status, closure_requested_at)
values (:'prc', '0192f2a0-0000-7000-8000-00000000ce01', 'GB', 'USD', 'closure_pending', now()),
       (:'prc2', '0192f2a0-0000-7000-8000-00000000ce01', 'GB', 'USD', 'closure_pending', now());
select throws_like(format($$ update pay.payees set status = 'closed', settled_at = now() where practitioner_id = %L $$, :'prc'),
                   'PAY.CLOSURE_BLOCKED_WHILE_OWED%', 'pay.c5.closure_blocked_while_owed: a payee with pay owed never closes');
select lives_ok(format($$ update pay.payees set status = 'closed', settled_at = now() where practitioner_id = %L $$, :'prc2'),
                'pay.c5.closure_blocked_while_owed: a payee owed nothing closes');
select throws_like(format($$ update pay.payees set status = 'active' where practitioner_id = %L $$, :'prc2'),
                   'PAY.PAYEE_TRANSITION_INVALID%', 'pay.c5.closure_blocked_while_owed: a closed payee never changes');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------
-- Reconciliation (§3.14, PAY-I12, PAY-I25)
-- ---------------------------------------------------------------------------------------
select tests.act_as_writer('pay');
insert into pay.reconciliation_runs (kind, provider_account_id, window_start_at, window_end_at, started_at)
values ('provider_transactions', '0192f2a0-0000-7000-8000-000000000a01', now() - interval '1 day', now(), now()) returning id as rcn \gset
insert into pay.provider_report_lines (provider_account_id, report_source, external_id, entry_type, direction, amount_minor, net_minor, currency,
                                       occurred_at, raw_sha256, ingested_by_run_id)
values ('0192f2a0-0000-7000-8000-000000000a01', 'stripe_balance_transactions', 'txn_1', 'transfer', 'debit', 2500, 2500, 'USD', now(),
        repeat('a', 64), :'rcn') returning id as prl \gset
select throws_ok(format($$ insert into pay.provider_report_lines (provider_account_id, report_source, external_id, entry_type, direction, amount_minor,
                            net_minor, currency, occurred_at, raw_sha256, ingested_by_run_id)
                          values ('0192f2a0-0000-7000-8000-000000000a01', 'stripe_balance_transactions', 'txn_1', 'transfer', 'debit', 2500, 2500,
                                  'USD', now(), repeat('a', 64), %L) $$, :'rcn'),
                 '23505', null, 'pay.recon.every_sent_attempt_matched_or_excepted: a provider report line is ingested once');
select throws_like(format($$ insert into pay.reconciliation_matches (reconciliation_run_id, provider_report_line_id, match_method) values (%L, %L, 'manual') $$,
                          :'rcn', :'prl'),
                   '%ck_reconciliation_matches__%', 'pay.recon.every_sent_attempt_matched_or_excepted: a match names what it matched and who confirmed a manual match');
select throws_like(format($$ insert into pay.reconciliation_exceptions (reconciliation_run_id, exception_type, severity, dedupe_key,
                               provider_account_id, first_seen_at, last_seen_at)
                             values (%L, 'duplicate_payout_suspected', 'warning', 'dup:txn_1', '0192f2a0-0000-7000-8000-000000000a01', now(), now()) $$, :'rcn'),
                   '%ck_reconciliation_exceptions__severity%', 'pay.run.blocking_exception_prevents_approval: a suspected duplicate payout is always blocking');
insert into pay.reconciliation_exceptions (reconciliation_run_id, exception_type, severity, dedupe_key, provider_account_id, first_seen_at, last_seen_at)
values (:'rcn', 'duplicate_payout_suspected', 'blocking', 'dup:txn_1', '0192f2a0-0000-7000-8000-000000000a01', now(), now()) returning id as rex \gset
select throws_like(format($$ update pay.reconciliation_exceptions set status = 'explained', resolution = 'timing_difference',
                             resolution_note = 'Settles tomorrow.', resolved_by = %L, expected_resolution_on = current_date + 1 where id = %L $$, :'fin', :'rex'),
                   'PAY.RECONCILIATION_TRANSITION_INVALID%', 'pay.reconciliation_exceptions: an exception is investigated before it is explained');
update pay.reconciliation_exceptions set status = 'investigating' where id = :'rex';
select throws_like(format($$ update pay.reconciliation_exceptions set status = 'resolved', resolution = 'journal_correction_posted', resolved_by = %L where id = %L $$,
                          :'fin', :'rex'),
                   '%ck_reconciliation_exceptions__correction%', 'pay.reconciliation_exceptions: a correction that moves money carries its entry and DR');

-- A blocking exception on the run's provider account stops the run (PAY-I12).
insert into pay.payout_methods (practitioner_id, pay_rail_id, provider_account_id, provider_payee_ref, payout_currency, status, priority,
                                changed_at, eligible_from_at)
values (:'prc2', '0192f2a0-0000-7000-8000-000000000b01', '0192f2a0-0000-7000-8000-000000000a01', 'acct_prc_two', 'USD', 'ready', 1,
        now() - interval '9 days', now() - interval '8 days') returning id as pm2 \gset
insert into pay.pay_runs (kind, ad_hoc_purpose, scheduled_pay_on, send_not_before_at) values ('ad_hoc', 'retry', current_date + 1, now())
returning id as run \gset
insert into pay.pay_run_items (pay_run_id, practitioner_id, payout_method_id, provider_account_id, currency, credit_minor, net_amount_minor, line_count)
values (:'run', :'prc2', :'pm2', '0192f2a0-0000-7000-8000-000000000a01', 'USD', 2500, 2500, 1);
select is(pay.open_blocking_reconciliation_exceptions(:'run'), 1, 'pay.run.blocking_exception_prevents_approval: the run sees the blocking reconciliation exception');
select throws_like(format($$ update pay.pay_runs set status = 'ready', ready_by = %L, ready_at = now(), inputs_sha256 = repeat('1', 64) where id = %L $$, :'fin', :'run'),
                   'PAY.RUN_HAS_BLOCKING_EXCEPTIONS%', 'pay.run.blocking_exception_prevents_approval: a blocking reconciliation exception stops the run');
select throws_ok(format($$ insert into pay.provider_balance_snapshots (provider_account_id, as_of_at, available_minor, pending_minor, ledger_balance_minor,
                            difference_minor, reconciliation_run_id)
                          values ('0192f2a0-0000-7000-8000-000000000a01', now(), 10000, 0, 9000, 0, %L) $$, :'rcn'),
                 '23514', null, 'pay.recon.balance_snapshot_difference: the difference is provider minus ledger');
insert into pay.provider_balance_snapshots (provider_account_id, as_of_at, available_minor, pending_minor, ledger_balance_minor, difference_minor,
                                            reconciliation_run_id)
values ('0192f2a0-0000-7000-8000-000000000a01', now(), 10000, 0, 9000, 1000, :'rcn');
insert into pay.reconciliation_matches (reconciliation_run_id, provider_report_line_id, journal_entry_id, match_method)
values (:'rcn', :'prl', (select id from pay.journal_entries limit 1), 'provider_ref');
select tests.reset_actor();

select tests.act_as_staff(:'masked');
select is(tests.visible_count('pay.reconciliation_exceptions'), 0, 'pay.rls.reconciliation_staff_without_grant_denied');
select tests.reset_actor();
select tests.assert_append_only('pay.provider_report_lines');

select * from finish();
rollback;
