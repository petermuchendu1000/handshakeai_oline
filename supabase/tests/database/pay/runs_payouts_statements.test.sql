-- 17 pay runs, items, exceptions, payout attempts and statements (17 §2.2.5, §2.2.6, §3.5–§3.7, §4.4, §4.5,
-- §10.1 PAY-I5, PAY-I12–PAY-I15, PAY-I21, PAY-I22) and the protective-lock freeze of recent payout methods (R-043).
--
-- The frozen-method assertion below carries `pay.payout_method.frozen_method_holds_nothing`, NOT
-- `ops.c5.lock_never_withholds_pay_owed`. That control is 25's: `25` §10.1 OTS-7 lists it, and
-- `_integration_notes.md` names an ops unit test as its proof. Two modules claiming one control is the §16 OBS-C2
-- error that ADR-0027 item 2 forbids ("one control, one test, one owner"), and the new `pnpm test:ids` registry
-- caught this file and `modules/ops/test/unit/domain.test.ts` both claiming it — the single error on its first run.
-- 33 §7.10 item 2 is the rule that applies instead: the invariant is owned by the module named there and "the
-- other module named in `Enforced at` contributes a contract test", which is what this is, under its own id in
-- the shape this file's sibling assertions already use (`pay.payout_method.change_hold_respected`,
-- `pay.payout.one_live_attempt_per_item`). 25's control keeps its name, its owner and its coverage.
begin;
create extension if not exists pgtap with schema extensions;
select plan(43);

select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc2 \gset
select tests.make_practitioner() as prc3 \gset
select tests.make_staff(array['finance_preparer']) as fin \gset
select tests.make_staff(array['finance_approver']) as fin2 \gset
select tests.make_staff(array['support_agent']) as support \gset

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

-- Contracting entity, provider account, rail and payout methods (provider tokens only, C15).
insert into pay.contracting_entities (id, legal_name, country_code, base_currency, registered_address, statement_legal_text_key, business_calendar_code)
values ('0192f2a0-0000-7000-8000-00000000ce01', 'Example Entity Ltd', 'GB', 'USD', 'Registered office to be confirmed', 'pay.statement.footer.gb', 'GB-ENG');
insert into pay.provider_accounts (id, provider, product, external_account_ref, currency, contracting_entity_id, mode, secrets_ref)
values ('0192f2a0-0000-7000-8000-000000000a01', 'stripe', 'connect', 'acct_test_1', 'USD', '0192f2a0-0000-7000-8000-00000000ce01', 'test', 'STRIPE_TEST_KEY');
insert into pay.pay_rails (id, country_code, rail, provider_account_id, contracting_entity_id, source_currency, payout_currency, fee_formula,
                           speed_min_business_days, speed_max_business_days)
values ('0192f2a0-0000-7000-8000-000000000b01', 'GB', 'stripe_connect', '0192f2a0-0000-7000-8000-000000000a01',
        '0192f2a0-0000-7000-8000-00000000ce01', 'USD', 'USD', '{}', 1, 2);
insert into pay.payout_methods (id, practitioner_id, pay_rail_id, provider_account_id, provider_payee_ref, display_hint, payout_currency,
                                status, priority, changed_at, eligible_from_at, frozen_by_lock_id)
values ('0192f2a0-0000-7000-8000-000000000c01', :'prc', '0192f2a0-0000-7000-8000-000000000b01', '0192f2a0-0000-7000-8000-000000000a01',
        'acct_prc_one', 'Bank 4421 USD', 'USD', 'ready', 1, now() - interval '10 days', now() - interval '8 days', null),
       ('0192f2a0-0000-7000-8000-000000000c02', :'prc2', '0192f2a0-0000-7000-8000-000000000b01', '0192f2a0-0000-7000-8000-000000000a01',
        'acct_prc_two', 'Bank 0001 USD', 'USD', 'ready', 1, now(), now() + interval '2 days', null),
       ('0192f2a0-0000-7000-8000-000000000c03', :'prc3', '0192f2a0-0000-7000-8000-000000000b01', '0192f2a0-0000-7000-8000-000000000a01',
        'acct_prc_three', 'Bank 0002 USD', 'USD', 'ready', 1, now() - interval '10 days', now() - interval '8 days', gen_random_uuid());

select pg_temp.accepted_line(:'prc') as l1 \gset
select pg_temp.accepted_line(:'prc2') as l2 \gset
select pg_temp.accepted_line(:'prc3') as l3 \gset

-- Publishes a statement of a run for a practitioner's lines with the hash that re-derives (or a wrong one).
create function pg_temp.publish(p_run uuid, p_prc uuid, p_lines uuid[], p_bad boolean default false, p_check boolean default false)
returns uuid language plpgsql as $$
declare
  v_ref text := 'ST-' || upper(substr(md5(random()::text), 1, 6));
  v_hash text;
  v_id uuid;
  v_run pay.pay_runs;
begin
  select * into v_run from pay.pay_runs where id = p_run;
  perform set_config('role', 'writer_pay', true);
  begin
    v_id := pg_temp.publish_rows(v_run, p_prc, p_lines, v_ref, repeat('0', 64));
    v_hash := pay.statement_document_sha256(v_id);
    raise exception 'dry run';
  exception when others then
    if sqlerrm <> 'dry run' then raise; end if;
  end;
  v_id := pg_temp.publish_rows(v_run, p_prc, p_lines, v_ref, case when p_bad then repeat('0', 64) else v_hash end);
  if p_check then
    -- Fire the commit-time hash check now (it runs when the transaction commits).
    set constraints pay.statements__hash_check immediate;
    set constraints pay.statements__hash_check deferred;
  end if;
  perform set_config('role', 'none', true);
  return v_id;
end $$;
create function pg_temp.publish_rows(p_run pay.pay_runs, p_prc uuid, p_lines uuid[], p_ref text, p_hash text) returns uuid language plpgsql as $$
declare v_id uuid; v_gross bigint;
begin
  select coalesce(sum(amount_minor), 0) into v_gross from pay.pay_lines where id = any (p_lines);
  insert into pay.statements (ref, practitioner_id, kind, cycle_id, pay_run_id, contracting_entity_id, rate_method_version_id, currency,
                              gross_minor, credits_minor, held_minor, debits_minor, net_minor, line_count, document_sha256, published_at)
  values (p_ref, p_prc, case when p_run.kind = 'scheduled' then 'cycle' else 'supplementary' end, p_run.cycle_id, p_run.id,
          '0192f2a0-0000-7000-8000-00000000ce01', '0192f2a0-0000-7000-8000-0000000a0011', 'USD', v_gross, 0, 0, 0, v_gross,
          cardinality(p_lines), p_hash, now())
  returning id into v_id;
  insert into pay.statement_lines (statement_id, line_no, pay_line_id, presentation_group, line_type, status_at_publication, amount_minor,
                                   direction, logged_seconds, paid_seconds, cap_seconds, rate_minor, rate_unit)
  select v_id, row_number() over (order by l.id), l.id, 'engagement', l.line_type, 'paid', l.amount_minor, l.direction,
         l.logged_seconds, l.paid_seconds, l.cap_seconds, l.rate_minor, l.rate_unit
    from pay.pay_lines l where l.id = any (p_lines);
  return v_id;
end $$;
grant execute on all functions in schema pg_temp to public;

-- ---------------------------------------------------------------------------------------
-- Run R1 (scheduled), items, exceptions (PAY-I12)
-- ---------------------------------------------------------------------------------------
select tests.act_as_writer('pay');
insert into pay.pay_runs (kind, cycle_id, scheduled_pay_on, send_not_before_at)
values ('scheduled', '0192f2a0-0000-7000-8000-0000000c0001', current_date + 14, now()) returning id as r1 \gset
insert into pay.pay_run_items (pay_run_id, practitioner_id, payout_method_id, provider_account_id, currency, credit_minor, net_amount_minor, line_count)
values (:'r1', :'prc', '0192f2a0-0000-7000-8000-000000000c01', '0192f2a0-0000-7000-8000-000000000a01', 'USD', 2500, 2500, 1) returning id as i1 \gset
insert into pay.pay_run_items (pay_run_id, practitioner_id, payout_method_id, provider_account_id, currency, credit_minor, net_amount_minor, line_count)
values (:'r1', :'prc2', '0192f2a0-0000-7000-8000-000000000c02', '0192f2a0-0000-7000-8000-000000000a01', 'USD', 2500, 2500, 1) returning id as i2 \gset
insert into pay.pay_run_items (pay_run_id, practitioner_id, payout_method_id, provider_account_id, currency, credit_minor, net_amount_minor, line_count)
values (:'r1', :'prc3', '0192f2a0-0000-7000-8000-000000000c03', '0192f2a0-0000-7000-8000-000000000a01', 'USD', 2500, 2500, 1) returning id as i3 \gset
select throws_like(format($$ insert into pay.pay_run_items (pay_run_id, practitioner_id, payout_method_id, provider_account_id, currency,
                               credit_minor, debit_minor, net_amount_minor, line_count, status, exclusion_reason)
                             values (%L, %L, '0192f2a0-0000-7000-8000-000000000c01', '0192f2a0-0000-7000-8000-000000000a01', 'USD', 2500, 3000, -500, 1, 'excluded', 'below_minimum') $$,
                          :'r1', :'prc'),
                   '%ck_pay_run_items__%', 'pay.c5.no_negative_without_fraud_finding: a run item never pays below zero');
insert into pay.pay_run_exceptions (pay_run_id, pay_line_id, exception_type, severity)
values (:'r1', :'l1', 'work_log_mismatch', 'blocking') returning id as ex1 \gset
select throws_like(format($$ insert into pay.pay_run_exceptions (pay_run_id, pay_line_id, exception_type, severity)
                             values (%L, %L, 'rate_below_lock', 'warning') $$, :'r1', :'l1'),
                   '%ck_pay_run_exceptions__severity%', 'pay.run.blocking_exception_prevents_approval: the blocking exception types are fixed');
select throws_like(format($$ update pay.pay_runs set status = 'ready', ready_by = %L, ready_at = now(), inputs_sha256 = repeat('1', 64) where id = %L $$,
                          :'fin', :'r1'),
                   'PAY.RUN_HAS_BLOCKING_EXCEPTIONS%', 'pay.run.blocking_exception_prevents_approval: an open blocking exception stops the run');
select throws_like(format($$ update pay.pay_run_exceptions set status = 'resolved', resolution = 'pay', resolved_by = %L, resolved_at = now() where id = %L $$,
                          :'fin', :'ex1'),
                   '%ck_pay_run_exceptions__resolution_dr%', 'pay.run.blocking_exception_prevents_approval: paying through an exception is a decision with a DR');
select throws_like(format($$ delete from pay.pay_run_exceptions where id = %L $$, :'ex1'), '%',
                   'pay.run.blocking_exception_prevents_approval: an exception is never silently dropped');
update pay.pay_run_exceptions set status = 'resolved', resolution = 'explained', resolved_by = :'fin', resolved_at = now(),
       resolution_note = 'Work log matches after the late session sync.' where id = :'ex1';
select lives_ok(format($$ update pay.pay_runs set status = 'ready', ready_by = %L, ready_at = now(), inputs_sha256 = repeat('1', 64) where id = %L $$,
                       :'fin', :'r1'),
                'pay.run.blocking_exception_prevents_approval: with every blocking exception resolved the run is marked ready');

-- PAY-I13: inputs bound to the approval; two people.
select throws_like(format($$ update pay.pay_runs set inputs_sha256 = repeat('2', 64) where id = %L $$, :'r1'),
                   'PAY.RUN_INPUTS_CHANGED%', 'pay.run.inputs_changed_requires_re_review: changed inputs cannot stay ready');
select throws_like(format($$ update pay.pay_runs set status = 'approved', approved_by = %L, approved_at = now(), approval_dr_id = gen_random_uuid(),
                             inputs_sha256 = repeat('2', 64) where id = %L $$, :'fin2', :'r1'),
                   'PAY.RUN_INPUTS_CHANGED%', 'pay.run.inputs_changed_requires_re_review: approval binds to the inputs marked ready');
update pay.pay_runs set status = 'draft', inputs_sha256 = repeat('2', 64) where id = :'r1';
select is((select ready_by from pay.pay_runs where id = :'r1'), null::uuid,
          'pay.run.inputs_changed_requires_re_review: a run sent back to draft must be marked ready again');
update pay.pay_runs set status = 'ready', ready_by = :'fin', ready_at = now() where id = :'r1';
select throws_like(format($$ update pay.pay_runs set status = 'approved', approved_by = %L, approved_at = now(), approval_dr_id = gen_random_uuid() where id = %L $$,
                          :'fin', :'r1'),
                   'PAY.SECOND_APPROVER_REQUIRED%', 'pay.run.two_person_approval: the preparer cannot approve the run');
select throws_like(format($$ update pay.pay_runs set status = 'approved', approved_by = %L, approved_at = now() where id = %L $$, :'fin2', :'r1'),
                   '%ck_pay_runs__approved%', 'pay.run.two_person_approval: approval records its PAY-RUN/approve DR');
select lives_ok(format($$ update pay.pay_runs set status = 'approved', approved_by = %L, approved_at = now(), approval_dr_id = gen_random_uuid() where id = %L $$,
                       :'fin2', :'r1'),
                'pay.run.two_person_approval: a second person approves the run');
select throws_like(format($$ update pay.pay_runs set approved_by = %L where id = %L $$, :'support', :'r1'),
                   'PAY.RUN_IMMUTABLE%', 'pay.run.two_person_approval: an approval never changes');
update pay.pay_run_items set status = 'included' where pay_run_id = :'r1';
insert into pay.pay_run_item_lines (pay_run_item_id, pay_line_id, amount_minor, direction)
values (:'i1', :'l1', 2500, 'credit'), (:'i2', :'l2', 2500, 'credit'), (:'i3', :'l3', 2500, 'credit');
select throws_like(format($$ update pay.pay_run_items set credit_minor = 3000, net_amount_minor = 3000 where id = %L $$, :'i1'),
                   'PAY.RUN_ITEM_IMMUTABLE%', 'pay.run.two_person_approval: an included item''s amount never changes');

-- PAY-I5: a line is in at most one live item.
insert into pay.pay_runs (kind, ad_hoc_purpose, scheduled_pay_on, send_not_before_at)
values ('ad_hoc', 'retry', current_date + 1, now()) returning id as r2 \gset
insert into pay.pay_run_items (pay_run_id, practitioner_id, payout_method_id, provider_account_id, currency, credit_minor, net_amount_minor, line_count)
values (:'r2', :'prc', '0192f2a0-0000-7000-8000-000000000c01', '0192f2a0-0000-7000-8000-000000000a01', 'USD', 2500, 2500, 1) returning id as i_r2 \gset
select throws_like(format($$ insert into pay.pay_run_item_lines (pay_run_item_id, pay_line_id, amount_minor, direction) values (%L, %L, 2500, 'credit') $$,
                          :'i_r2', :'l1'),
                   'PAY.LINE_ALREADY_INCLUDED%', 'pay.run.line_included_once: a line is in at most one live run item');
select throws_like(format($$ insert into pay.pay_run_item_lines (pay_run_item_id, pay_line_id, amount_minor, direction) values (%L, %L, 2500, 'credit') $$,
                          :'i_r2', :'l2'),
                   'PAY.LINE_FOREIGN%', 'pay.run.line_included_once: an item bundles only its practitioner''s lines');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------
-- C5 statement before money, C6 re-derivation (PAY-I14, PAY-I21)
-- ---------------------------------------------------------------------------------------
select tests.act_as_writer('pay');
select throws_like(format($$ insert into pay.payout_attempts (pay_run_item_id, attempt_no, idempotency_key, provider_account_id, rail,
                               provider_object_type, our_reference, amount_minor, currency)
                             values (%L, 1, 'pyt_' || replace(gen_random_uuid()::text, '-', ''), '0192f2a0-0000-7000-8000-000000000a01', 'stripe_connect',
                                     'stripe_transfer', 'pri_test', 2500, 'USD') $$, :'i1'),
                   'PAY.STATEMENT_REQUIRED%', 'pay.c5.statement_before_money: no payout attempt for an item whose lines are not on a published statement');
select tests.reset_actor();
select throws_like(format($$ select pg_temp.publish(%L, %L, array[%L::uuid], true, true) $$, :'r1', :'prc', :'l1'),
                   'PAY.STATEMENT_HASH_MISMATCH%', 'pay.c6.statement_rederivation_matches: a statement whose hash does not re-derive from its lines is refused');
select lives_ok(format($$ select pg_temp.publish(%L, %L, array[%L::uuid], false, true) $$, :'r1', :'prc', :'l1'),
                'pay.c6.statement_rederivation_matches: a statement whose hash re-derives from its lines is published');
select pg_temp.publish(:'r1', :'prc2', array[:'l2'::uuid]) as st2 \gset
select pg_temp.publish(:'r1', :'prc3', array[:'l3'::uuid]) as st3 \gset
select is((select count(*)::int from pay.statements_failing_rederivation()), 0,
          'pay.c6.statement_rederivation_matches: the nightly re-derivation finds no mismatch');
select (select id from pay.statements where practitioner_id = :'prc' and pay_run_id = :'r1') as st1 \gset
select tests.make_file('practitioner', null, :'prc') as fil \gset
select tests.act_as_writer('pay');
select throws_like(format($$ insert into pay.statement_documents (statement_id, format, file_id, file_sha256, content_sha256, renderer_version)
                             values (%L, 'pdf', %L, repeat('e', 64), repeat('f', 64), 'r1') $$, :'st1', :'fil'),
                   'PAY.STATEMENT_CONTENT_MISMATCH%', 'pay.c6.statement_rederivation_matches: a rendering carries the statement''s content hash');
select lives_ok(format($$ insert into pay.statement_documents (statement_id, format, file_id, file_sha256, content_sha256, renderer_version)
                          values (%L, 'pdf', %L, repeat('e', 64), (select document_sha256 from pay.statements where id = %L), 'r1') $$, :'st1', :'fil', :'st1'),
                'pay.c6.statement_rederivation_matches: a rendering of the published content is stored');
select throws_like(format($$ insert into pay.statements (ref, practitioner_id, kind, pay_run_id, contracting_entity_id, rate_method_version_id, currency,
                               gross_minor, credits_minor, held_minor, debits_minor, net_minor, line_count, document_sha256, published_at)
                             values ('ST-ZZZZZ1', %L, 'supplementary', %L, '0192f2a0-0000-7000-8000-00000000ce01', '0192f2a0-0000-7000-8000-0000000a0011',
                                     'USD', 100, 0, 0, 0, 90, 0, repeat('0', 64), now()) $$, :'prc', :'r1'),
                   '%ck_statements__net%', 'pay.c6.statement_rederivation_matches: net is gross plus credits minus debits');

-- ---------------------------------------------------------------------------------------
-- Payout attempts (PAY-I15, PAY-I22, R-043)
-- ---------------------------------------------------------------------------------------
update pay.pay_runs set status = 'sending', sending_started_at = now() where id = :'r1';
update pay.pay_run_items set status = 'sending' where pay_run_id = :'r1';
create function pg_temp.attempt(p_item uuid, p_no int, p_amount bigint default 2500) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into pay.payout_attempts (pay_run_item_id, attempt_no, idempotency_key, provider_account_id, rail, provider_object_type, our_reference,
                                   amount_minor, currency)
  values (p_item, p_no, 'pyt_' || replace(gen_random_uuid()::text, '-', ''), '0192f2a0-0000-7000-8000-000000000a01', 'stripe_connect',
          'stripe_transfer', 'pri_' || p_item, p_amount, 'USD')
  returning id into v;
  return v;
end $$;
grant execute on function pg_temp.attempt(uuid, int, bigint) to public;
select throws_like(format($$ select pg_temp.attempt(%L, 1, 2000) $$, :'i1'),
                   'PAY.PAYOUT_AMOUNT_MISMATCH%', 'pay.payout.one_live_attempt_per_item: an attempt pays exactly the item''s net');
select pg_temp.attempt(:'i1', 1) as at1 \gset
select throws_like(format($$ select pg_temp.attempt(%L, 2) $$, :'i1'),
                   'PAY.PAYOUT_ATTEMPT_LIVE%', 'pay.payout.one_live_attempt_per_item: no second attempt while one could still move money');
select throws_like(format($$ update pay.payout_attempts set status = 'paid', paid_at = now() where id = %L $$, :'at1'),
                   'PAY.PAYOUT_TRANSITION_INVALID%', 'pay.payout.one_live_attempt_per_item: attempts move along 17 §3.7');
select throws_like(format($$ update pay.payout_attempts set amount_minor = 1 where id = %L $$, :'at1'),
                   'PAY.PAYOUT_ATTEMPT_IMMUTABLE%', 'pay.payout.crash_after_call_does_not_duplicate: an attempt''s instruction and idempotency key never change');
update pay.payout_attempts set status = 'submitting' where id = :'at1';
update pay.payout_attempts set status = 'failed', failure_code = 'provider_outage', failure_class = 'retryable', failed_at = now() where id = :'at1';
select lives_ok(format($$ select pg_temp.attempt(%L, 2) $$, :'i1'),
                'pay.payout.one_live_attempt_per_item: a new attempt follows only a confirmed failure');
select throws_like(format($$ select pg_temp.attempt(%L, 1) $$, :'i2'),
                   'PAY.PAYOUT_METHOD_NOT_ELIGIBLE%', 'pay.payout_method.change_hold_respected: no payout to a method inside its change hold');
select throws_like(format($$ select pg_temp.attempt(%L, 1) $$, :'i3'),
                   'PAY.PAYOUT_METHOD_FROZEN%', 'pay.payout_method.change_hold_respected: a method frozen by a protective lock waits for the lock review');
select tests.reset_actor();
select ok((select status from pay.pay_line_states where pay_line_id = :'l3') = 'accepted'
          and not exists (select 1 from pay.holds where practitioner_id = :'prc3'),
          'pay.payout_method.frozen_method_holds_nothing: a frozen method holds nothing; the line stays owed and payable');
select is((select count(*)::int from pay.payout_attempts where pay_run_item_id = :'i1' and status not in ('failed','cancelled')), 1,
          'pay.payout.one_live_attempt_per_item: one live attempt per item');

-- RLS and append-only.
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('pay.statements'), 1, 'pay.rls.statements_owner_reads_own');
select is(tests.visible_count('pay.pay_runs') + tests.visible_count('pay.payout_attempts'), 0, 'pay.rls.pay_runs_owner_denied');
select is((select count(*)::int from pay.practitioner_payouts_v), 1, 'pay.rls.practitioner_payouts_v_owner_reads_own_items');
select tests.act_as_practitioner(:'prc2');
select is(tests.visible_count('pay.statements', format('id = %L', :'st1')), 0, 'pay.rls.statements_other_practitioner_denied');
select tests.act_as_staff(:'support');
select is(tests.visible_count('pay.statements') + tests.visible_count('pay.pay_runs'), 0, 'pay.rls.statements_staff_without_grant_denied');
select tests.reset_actor();
select tests.assert_append_only('pay.statements');
select tests.assert_append_only('pay.statement_lines');

select * from finish();
rollback;
