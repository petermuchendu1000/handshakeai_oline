-- Pay method, pay lines and line events (17 §2.2.1, §2.2.3, §3.1, §5.2, §6.2, §10.1) and the 90 §4.2 gate
-- tests pay.c5.no_negative_without_fraud_finding, pay.c17.draft_method_never_quotes and pay.c15.no_bank_or_tin_columns.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(63);

select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc2 \gset
select tests.make_staff(array['finance_preparer']) as fin \gset
select tests.make_staff(array['support_agent']) as support \gset
insert into pay.accounting_periods (period_key) values (pay.period_key_of(now()));

-- ---------------------------------------------------------------------------------------------------------
-- C17: the pay method. A draft and a version in review never quote; a published version does.
-- ---------------------------------------------------------------------------------------------------------
insert into pay.rate_methods (id, key, name) values ('0192f2a0-0000-7000-8000-0000000a0001', 'pay_sheet', 'Pay sheet');
insert into pay.rate_method_versions (id, rate_method_id, version_no, location_policy, overrun_cap_kind, overrun_cap_multiple_bps,
                                      unit_overrun_rule, wind_down_formula_version, late_credit_formula_version, parameter_snapshot, body)
values ('0192f2a0-0000-7000-8000-0000000a0011', '0192f2a0-0000-7000-8000-0000000a0001', 1, 'parity', 'multiple_of_estimate_max', 20000,
        'hourly_equivalent_to_cap', 'wd_v1', 'lc_v1', '[]', '{}');
insert into pay.rate_cards (id, rate_method_version_id, pay_subject, field_id, level, rate_minor, rate_unit, currency, estimate_min_seconds, estimate_max_seconds)
values ('0192f2a0-0000-7000-8000-0000000a0101', '0192f2a0-0000-7000-8000-0000000a0011', 'pairwise', null, null, 6000, 'hour', 'USD', 600, 1200),
       ('0192f2a0-0000-7000-8000-0000000a0102', '0192f2a0-0000-7000-8000-0000000a0011', 'pairwise', '0192f2a0-0000-7000-8000-0000000f1e1d', null, 7000, 'hour', 'USD', 600, 1200),
       ('0192f2a0-0000-7000-8000-0000000a0103', '0192f2a0-0000-7000-8000-0000000a0011', 'pairwise', '0192f2a0-0000-7000-8000-0000000f1e1d', 'referee', 8000, 'hour', 'USD', 600, 1200);

select is((select count(*)::int from pay.get_rate_card('pairwise', null, null, 'global', now())), 0,
          'pay.c17.draft_method_never_quotes: a draft method quotes nothing');
select throws_like($$ insert into pay.rate_cards (rate_method_version_id, pay_subject, rate_minor, rate_unit, currency, pay_location_group)
                      values ('0192f2a0-0000-7000-8000-0000000a0011', 'ranked', 100, 'hour', 'USD', 'eu') $$,
                   'PAY.METHOD_LINT_FAILED%', 'pay.c17.draft_method_never_quotes: a pay location group needs a location_table method (D-30 parity)');
update pay.rate_method_versions set status = 'in_review', content_sha256 = repeat('c', 64) where id = '0192f2a0-0000-7000-8000-0000000a0011';
select is((select count(*)::int from pay.get_rate_card('pairwise', null, null, 'global', now())), 0,
          'pay.c17.draft_method_never_quotes: a version in review quotes nothing');
select throws_like($$ update pay.rate_cards set rate_minor = 1 where id = '0192f2a0-0000-7000-8000-0000000a0101' $$,
                   'PAY.METHOD_VERSION_FROZEN%', 'pay.c17.draft_method_never_quotes: cards freeze when the version leaves draft');
select throws_like($$ update pay.rate_method_versions set protected_premium_bps = 500 where id = '0192f2a0-0000-7000-8000-0000000a0011' $$,
                   'PAY.METHOD_VERSION_FROZEN%', 'pay.c17.draft_method_never_quotes: the method body freezes from in_review');
update pay.rate_method_versions set status = 'published', effective_from_at = now() + interval '1 day', published_at = now(),
       publish_dr_id = gen_random_uuid() where id = '0192f2a0-0000-7000-8000-0000000a0011';
select is((select count(*)::int from pay.get_rate_card('pairwise', null, null, 'global', now())), 0,
          'pay.c17.draft_method_never_quotes: a published version quotes only from its effective instant');
select is((select rate_minor from pay.get_rate_card('pairwise', null, null, 'global', now() + interval '2 days')), 6000::bigint,
          'pay.c17.draft_method_never_quotes: a published version quotes once effective');
select is((select rate_minor from pay.get_rate_card('pairwise', '0192f2a0-0000-7000-8000-0000000f1e1d', 'practitioner', 'global', now() + interval '2 days')), 7000::bigint,
          'pay.c18.level_step_applied: the field card wins over the all-fields card');
select is((select rate_minor from pay.get_rate_card('pairwise', '0192f2a0-0000-7000-8000-0000000f1e1d', 'referee', 'global', now() + interval '2 days')), 8000::bigint,
          'pay.c18.level_step_applied: the level step of the field applies');
select throws_like($$ update pay.rate_method_versions set status = 'draft' where id = '0192f2a0-0000-7000-8000-0000000a0011' $$,
                   'PAY.METHOD_VERSION_TRANSITION_INVALID%', 'pay.c17.draft_method_never_quotes: a published version never returns to draft');
select throws_like($$ insert into pay.rate_method_versions (rate_method_id, version_no, status, location_policy, overrun_cap_kind,
                        overrun_cap_multiple_bps, unit_overrun_rule, wind_down_formula_version, late_credit_formula_version, parameter_snapshot,
                        body, content_sha256, effective_from_at, published_at, publish_dr_id)
                      values ('0192f2a0-0000-7000-8000-0000000a0001', 2, 'published', 'parity', 'multiple_of_estimate_max', 20000,
                        'hourly_equivalent_to_cap', 'wd_v1', 'lc_v1', '[]', '{}', repeat('c', 64), now(), now(), gen_random_uuid()) $$,
                   '%uq_rate_method_versions__one_published%', 'pay.c17.draft_method_never_quotes: at most one published version per method');
-- Make it effective now for the lines below (as a later publication would).
alter table pay.rate_method_versions disable trigger rate_method_versions__freeze;
update pay.rate_method_versions set effective_from_at = now() - interval '1 day' where id = '0192f2a0-0000-7000-8000-0000000a0011';
alter table pay.rate_method_versions enable trigger rate_method_versions__freeze;

-- A second, draft version: lines may never be priced from it.
insert into pay.rate_method_versions (id, rate_method_id, version_no, location_policy, overrun_cap_kind, overrun_cap_multiple_bps,
                                      unit_overrun_rule, wind_down_formula_version, late_credit_formula_version, parameter_snapshot, body)
values ('0192f2a0-0000-7000-8000-0000000a0012', '0192f2a0-0000-7000-8000-0000000a0001', 3, 'parity', 'multiple_of_estimate_max', 20000,
        'hourly_equivalent_to_cap', 'wd_v1', 'lc_v1', '[]', '{}');

insert into pay.pay_cycles (id, cadence, period_start_at, cutoff_at, scheduled_pay_on, send_not_before_at, schedule_parameter_version_id)
values ('0192f2a0-0000-7000-8000-0000000c0001', 'biweekly', now() - interval '3 days', now() + interval '11 days',
        current_date + 14, now() + interval '14 days', gen_random_uuid());

-- Inserts a line as writer_pay; returns its id. p_extra overrides columns.
create function pg_temp.line(p_prc uuid, p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v jsonb; v_id uuid := gen_random_uuid();
begin
  v := jsonb_build_object('id', v_id, 'practitioner_id', p_prc, 'line_type', 'brief_time', 'direction', 'credit',
         'source_type', 'work_session', 'source_id', gen_random_uuid(), 'cycle_id', '0192f2a0-0000-7000-8000-0000000c0001',
         'work_date_on', current_date, 'rate_source', 'rate_card', 'rate_card_id', '0192f2a0-0000-7000-8000-0000000a0101',
         'rate_method_version_id', '0192f2a0-0000-7000-8000-0000000a0011', 'rate_minor', 6000, 'rate_unit', 'hour',
         'logged_seconds', 1500, 'paid_seconds', 1500, 'cap_seconds', 2400, 'amount_minor', 2500, 'currency', 'USD',
         'billable_class', 'billable', 'brief_id', '0192f2a0-0000-7000-8000-0000000b1e01',
         'revision', 0, 'recorded_at', now()) || p_extra;
  perform set_config('role', 'writer_pay', true);
  insert into pay.pay_lines select * from jsonb_populate_record(null::pay.pay_lines, v);
  perform set_config('role', 'none', true);
  return (v ->> 'id')::uuid;
end $$;
-- Records a line event with its journal entry, as the posting rules do (17 §4.2).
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
                                       when 'superseded' then 'reversal' when 'paid' then 'payout_settled' else p_type end, 'sourceType', 'pay_line_event',
                         'sourceId', v_event, 'idempotencyKey', 'ple:' || v_event, 'descriptionCode', 'pay.line_event'),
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
grant execute on all functions in schema pg_temp to public;

select lives_ok(format($$ select pg_temp.line(%L) $$, :'prc'), 'pay.c17.draft_method_never_quotes: a published method prices a line');
select throws_like(format($$ select pg_temp.line(%L, '{"rate_method_version_id":"0192f2a0-0000-7000-8000-0000000a0012","rate_card_id":null}') $$, :'prc'),
                   'PAY.METHOD_NOT_PUBLISHED%', 'pay.c17.draft_method_never_quotes: a draft method never prices a line');

-- ---------------------------------------------------------------------------------------------------------
-- C5 (X3): no negative without a fraud finding
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format($$ select pg_temp.line(%L, '{"line_type":"adjustment_debit","direction":"debit","source_type":"adjustment","rate_source":"fixed_amount","rate_unit":null,"rate_minor":null,"decision_record_id":"0192f2a0-0000-7000-8000-00000000d001"}') $$, :'prc'),
                   '%ck_pay_lines__debit_needs_fraud%', 'pay.c5.no_negative_without_fraud_finding: a debit line without a fraud finding is refused');
select throws_like(format($$ select pg_temp.line(%L, '{"line_type":"adjustment_debit","direction":"debit","source_type":"adjustment","rate_source":"fixed_amount","rate_unit":null,"rate_minor":null,"fraud_finding_id":"0192f2a0-0000-7000-8000-00000000d002"}') $$, :'prc'),
                   '%ck_pay_lines__%', 'pay.c5.no_negative_without_fraud_finding: a debit line without its Decision Record is refused');
select throws_like(format($$ select pg_temp.line(%L, '{"direction":"debit"}') $$, :'prc'),
                   '%ck_pay_lines__direction%', 'pay.c5.no_negative_without_fraud_finding: only adjustment_debit lines may be debits');
select throws_like(format($$ select pg_temp.line(%L, '{"amount_minor":-100}') $$, :'prc'),
                   '%ck_pay_lines__amount_minor%', 'pay.c5.no_negative_without_fraud_finding: amounts are never negative (direction is the type)');
select lives_ok(format($$ select pg_temp.line(%L, '{"line_type":"adjustment_debit","direction":"debit","source_type":"adjustment","rate_source":"fixed_amount","rate_unit":null,"rate_minor":null,"fraud_finding_id":"0192f2a0-0000-7000-8000-00000000d002","decision_record_id":"0192f2a0-0000-7000-8000-00000000d001"}') $$, :'prc'),
                'pay.c5.no_negative_without_fraud_finding: a debit with a fraud finding and its DR is recorded');
select tests.act_as_writer('pay');
select throws_like(format($$ insert into pay.adjustments (practitioner_id, direction, amount_minor, currency, reason_code, decision_record_id, requested_by)
                             values (%L, 'debit', 500, 'USD', 'fraud_offset', gen_random_uuid(), gen_random_uuid()) $$, :'prc'),
                   '%ck_adjustments__debit_needs_fraud%', 'pay.c5.no_negative_without_fraud_finding: a debit adjustment needs a fraud finding');
select throws_like(format($$ insert into pay.adjustments (practitioner_id, direction, amount_minor, currency, reason_code, fraud_finding_id, decision_record_id, requested_by)
                             values (%L, 'debit', 500, 'USD', 'time_underpaid', gen_random_uuid(), gen_random_uuid(), gen_random_uuid()) $$, :'prc'),
                   '%ck_adjustments__debit_needs_fraud%', 'pay.c5.no_negative_without_fraud_finding: a debit adjustment is a fraud offset, approved by a second person');
select throws_like(format($$ insert into pay.adjustments (practitioner_id, direction, amount_minor, currency, reason_code, fraud_finding_id, decision_record_id, requested_by, approved_by)
                             values (%L, 'debit', 500, 'USD', 'fraud_offset', gen_random_uuid(), gen_random_uuid(), '0192f2a0-0000-7000-8000-0000000000e1', '0192f2a0-0000-7000-8000-0000000000e1') $$, :'prc'),
                   '%ck_adjustments__approved_by%', 'pay.c5.no_negative_without_fraud_finding: the approver differs from the requester');
select lives_ok(format($$ insert into pay.adjustments (practitioner_id, direction, amount_minor, currency, reason_code, decision_record_id, requested_by)
                          values (%L, 'credit', 500, 'USD', 'time_underpaid', gen_random_uuid(), gen_random_uuid()) $$, :'prc'),
                'pay.c5.no_negative_without_fraud_finding: a credit adjustment needs no fraud finding');
select tests.reset_actor();

-- 00 §7.1 rounding and the C1 cap, enforced in the database.
select throws_like(format($$ select pg_temp.line(%L, '{"amount_minor":2499}') $$, :'prc'),
                   '%ck_pay_lines__hourly_amount%', 'pay.c1.overrun_paid_to_cap: hourly amounts are (rate x seconds + 1800) / 3600 per line');
select throws_like(format($$ select pg_temp.line(%L, '{"paid_seconds":3000,"logged_seconds":3000,"amount_minor":5000}') $$, :'prc'),
                   '%ck_pay_lines__cap_seconds%', 'pay.c1.overrun_paid_to_cap: paid seconds never exceed the cap applied');
select throws_like(format($$ select pg_temp.line(%L, '{"paid_seconds":1600,"amount_minor":2667}') $$, :'prc'),
                   '%ck_pay_lines__seconds%', 'pay.c1.overrun_paid_to_cap: paid seconds never exceed credited seconds');
select throws_like(format($$ select pg_temp.line(%1$L, '{"source_id":"0192f2a0-0000-7000-8000-0000000500aa"}'), pg_temp.line(%1$L, '{"source_id":"0192f2a0-0000-7000-8000-0000000500aa"}') $$, :'prc'),
                   '%uq_pay_lines__source%', 'pay.c1.every_closed_session_accrues_lines: one line set per source (idempotent accrual)');

-- ---------------------------------------------------------------------------------------------------------
-- Line events and the projection (17 §3.1, M7 transition check)
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.line(:'prc', '{"brief_id":"0192f2a0-0000-7000-8000-0000000b1e02"}') as l1 \gset
select throws_like(format($$ select pg_temp.event(%L, 1, 'included', null, 'included', null, null, '{"pay_run_id":"0192f2a0-0000-7000-8000-0000000e0001"}') $$, :'l1'),
                   'PAY.LINE_TRANSITION_INVALID%', 'pay.line.status_is_fold_of_events: a line starts submitted or accepted');
select lives_ok(format($$ select pg_temp.event(%L, 1, 'submitted', null, 'submitted', '5010', '2010') $$, :'l1'),
                'pay.line.status_is_fold_of_events: accrual awaiting acceptance (Dr 5010, Cr 2010)');
select throws_like(format($$ select pg_temp.event(%L, 3, 'accepted', 'submitted', 'accepted', '2010', '2020') $$, :'l1'),
                   'PAY.LINE_SEQ_GAP%', 'pay.line.status_is_fold_of_events: seq is gapless');
select throws_like(format($$ select pg_temp.event(%L, 2, 'accepted', 'held', 'accepted', '2010', '2020') $$, :'l1'),
                   'PAY.LINE_TRANSITION_INVALID%', 'pay.line.status_is_fold_of_events: from_status must equal the projection');
select throws_like(format($$ select pg_temp.event(%L, 2, 'paid', 'submitted', 'paid', null, null, '{"pay_run_id":"0192f2a0-0000-7000-8000-0000000e0001","payout_attempt_id":"0192f2a0-0000-7000-8000-0000000e0002"}') $$, :'l1'),
                   'PAY.LINE_TRANSITION_INVALID%', 'pay.line.status_is_fold_of_events: transitions follow §3.1 only');
select throws_like(format($$ select pg_temp.event(%L, 2, 'held', 'submitted', 'held', '2010', '2030', '{"decision_record_id":"0192f2a0-0000-7000-8000-00000000d003"}') $$, :'l1'),
                   '%ck_pay_line_events__hold%', 'pay.c5.hold_requires_basis_and_two_people: a held event names its hold');
select lives_ok(format($$ select pg_temp.event(%L, 2, 'accepted', 'submitted', 'accepted', '2010', '2020') $$, :'l1'),
                'pay.line.status_is_fold_of_events: acceptance (Dr 2010, Cr 2020)');
select results_eq(format($$ select status, is_accepted, last_seq from pay.pay_line_states where pay_line_id = %L $$, :'l1'),
                  $$ values ('accepted'::text, true, 2) $$, 'pay.line.status_is_fold_of_events: the projection follows the events');
select results_eq(format($$ select (select balance_minor from pay.gl_account_balances b join pay.gl_accounts a on a.id = b.gl_account_id
                                      where a.code = '2010' and a.practitioner_id = %1$L),
                                   (select balance_minor from pay.gl_account_balances b join pay.gl_accounts a on a.id = b.gl_account_id
                                      where a.code = '2020' and a.practitioner_id = %1$L) $$, :'prc'),
                  $$ values (0::bigint, 2500::bigint) $$, 'pay.journal.subledger_equals_line_states: 2020 holds the accepted line');
-- A journal entry posted for something else cannot back an event.
select throws_like(format($$ select pg_temp.event(%L, 3, 'superseded', 'accepted', 'superseded', null, null,
                             jsonb_build_object('superseded_by_line_id', %L, 'journal_entry_id', (select id from pay.journal_entries limit 1))) $$, :'l1', :'l1'),
                   'PAY.LINE_EVENT_ENTRY_MISMATCH%', 'pay.line.status_is_fold_of_events: the event''s journal entry was posted for that event');

-- Supersession keeps both rows: the replacement is revision 1 correcting the original.
select pg_temp.line(:'prc', format('{"revision":1,"corrects_line_id":"%s","source_id":"%s","logged_seconds":1800,"paid_seconds":1800,"amount_minor":3000,"brief_id":"0192f2a0-0000-7000-8000-0000000b1e02"}',
                                   :'l1', (select source_id from pay.pay_lines where id = :'l1'))::jsonb) as l2 \gset
select lives_ok(format($$ select pg_temp.event(%L, 3, 'superseded', 'accepted', 'superseded', '2020', '5010', jsonb_build_object('superseded_by_line_id', %L)) $$, :'l1', :'l2'),
                'pay.line.supersession_keeps_both_rows: the original line is superseded by reversal');
select lives_ok(format($$ select pg_temp.event(%L, 1, 'accepted', null, 'accepted', '5010', '2020') $$, :'l2'),
                'pay.line.supersession_keeps_both_rows: the replacement accrues');
select results_eq(format($$ select revision, status from pay.pay_lines l join pay.pay_line_states s on s.pay_line_id = l.id
                              where l.id in (%L, %L) order by revision $$, :'l1', :'l2'),
                  $$ values (0, 'superseded'::text), (1, 'accepted'::text) $$,
                  'pay.line.supersession_keeps_both_rows: both rows are kept');
select throws_like(format($$ select pg_temp.event(%L, 4, 'accepted', 'superseded', 'accepted', null, null) $$, :'l1'),
                   'PAY.LINE_TRANSITION_INVALID%', 'pay.line.status_is_fold_of_events: superseded is terminal');
select throws_like(format($$ select pg_temp.line(%L, '{"revision":1}') $$, :'prc'),
                   '%ck_pay_lines__revision%', 'pay.line.supersession_keeps_both_rows: a revision names the line it corrects');

-- ---------------------------------------------------------------------------------------------------------
-- Queries: GetBriefPayStatus (own brief only) and GetPayOwed (35 R-114)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_practitioner(:'prc');
select results_eq($$ select revision, status, amount_minor from pay.get_brief_pay_status('0192f2a0-0000-7000-8000-0000000b1e02') $$,
                  $$ values (1, 'accepted'::text, 3000::bigint) $$, 'pay.get_brief_pay_status: the current line of the caller''s brief');
select results_eq(format($$ select currency::text, accepted_minor, owed_minor from pay.get_pay_owed(%L) $$, :'prc'),
                  $$ values ('USD'::text, 3000::bigint, 3000::bigint) $$, 'pay.c5.closure_blocked_while_owed: GetPayOwed reports what is owed');
select throws_like(format($$ select * from pay.get_pay_owed(%L) $$, :'prc2'), 'PAY.FORBIDDEN%',
                   'pay.get_pay_owed: a practitioner reads only their own pay owed');
select tests.act_as_practitioner(:'prc2');
select is((select count(*)::int from pay.get_brief_pay_status('0192f2a0-0000-7000-8000-0000000b1e02')), 0,
          'pay.get_brief_pay_status: another practitioner''s brief returns nothing');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- RLS (17 §6.2)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_practitioner(:'prc');
select ok(tests.visible_count('pay.pay_lines') > 0 and tests.visible_count('pay.pay_line_events') > 0, 'pay.rls.pay_lines_owner_reads_own');
select is(tests.visible_count('pay.journal_entries'), 0, 'pay.rls.journal_entries_owner_denied');
select ok(tests.visible_count('pay.my_balances_v') > 0, 'pay.rls.my_balances_v_owner_reads_own_subledger');
select tests.act_as_practitioner(:'prc2');
select is(tests.visible_count('pay.pay_lines') + tests.visible_count('pay.my_balances_v'), 0, 'pay.rls.pay_lines_other_practitioner_denied');
select tests.act_as_staff(:'fin');
select ok(tests.visible_count('pay.pay_lines') > 0 and tests.visible_count('pay.journal_entries') > 0, 'pay.rls.pay_lines_staff_with_grant_reads');
select tests.act_as_staff(:'support');
select is(tests.visible_count('pay.pay_lines'), 0, 'pay.rls.pay_lines_staff_without_grant_denied');
select tests.act_as_anon();
select throws_like($$ select count(*) from pay.pay_lines $$, '%permission denied%', 'pay.rls.pay_lines_anon_denied');
select is(tests.visible_count('pay.rate_cards'), 3, 'pay.rls.rate_cards_public_reads_published_only');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- C15: no bank account numbers, IBANs, card numbers or TINs in any pay column (PAY-I23)
-- ---------------------------------------------------------------------------------------------------------
select is_empty($$ select table_name || '.' || column_name from information_schema.columns
                   where table_schema = 'pay'
                     and ('_' || column_name || '_' ~ '_(iban|bic|swift|tin|ssn|ein|itin|pan|cvv|cvc)_'
                          or column_name ~ '(account_number|bank_account|routing_number|sort_code|card_number|tax_id|taxpayer|national_id|passport|bsb)') $$,
                'pay.c15.no_bank_or_tin_columns: no pay column stores bank, card or tax identifiers');

-- Append-only ledgers (PAY-I1).
select tests.assert_append_only('pay.pay_lines');
select tests.assert_append_only('pay.pay_line_events');
select tests.assert_append_only('pay.adjustments');

select * from finish();
rollback;
