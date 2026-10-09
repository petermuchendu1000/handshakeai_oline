-- 17 holds (C5, X4), the forfeiture guard (35 R-097), pay queries and late pay incidents (17 §2.2.3, §2.2.4, §3.3,
-- §3.4, §3.12, §10.1 PAY-I5, PAY-I11, PAY-I17, PAY-I18, PAY-I27).
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc_other \gset
select tests.make_staff(array['finance_preparer']) as fin \gset
select tests.make_staff(array['finance_approver']) as fin2 \gset
select tests.make_staff(array['ts_lead']) as lead \gset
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

select pg_temp.accepted_line(:'prc') as l1 \gset
select pg_temp.accepted_line(:'prc') as l2 \gset
select pg_temp.accepted_line(:'prc') as l3 \gset
select pg_temp.accepted_line(:'prc_other') as l_other \gset
select gen_random_uuid() as arv \gset
select gen_random_uuid() as arv_closed \gset

-- ---------------------------------------------------------------------------------------
-- C5, X4: a hold names its basis and is approved by a second person
-- ---------------------------------------------------------------------------------------
select tests.act_as_writer('pay');
insert into pay.hold_conditions (kind, practitioner_id, basis_type, basis_id, source_event_id)
values ('basis_closed', :'prc', 'account_review', :'arv_closed', gen_random_uuid());
select throws_ok(format($$ insert into pay.holds (practitioner_id, reason_code, basis_type, proposed_by, proposed_dr_id, currency)
                          values (%L, 'PAY-HOLD/open_fraud_investigation', 'account_review', %L, gen_random_uuid(), 'USD') $$, :'prc', :'fin'),
                 '23502', null, 'pay.c5.hold_requires_basis_and_two_people: a hold always names its basis');
select throws_like(format($$ insert into pay.holds (practitioner_id, reason_code, basis_type, basis_id, status, proposed_by, proposed_dr_id, currency)
                             values (%L, 'PAY-HOLD/open_fraud_investigation', 'account_review', %L, 'active', %L, gen_random_uuid(), 'USD') $$, :'prc', :'arv', :'fin'),
                   'PAY.HOLD_TRANSITION_INVALID%', 'pay.c5.hold_requires_basis_and_two_people: a hold starts proposed');
select throws_like(format($$ insert into pay.holds (practitioner_id, reason_code, basis_type, basis_id, proposed_by, proposed_dr_id, currency)
                             values (%L, 'PAY-HOLD/open_fraud_investigation', 'account_review', %L, %L, gen_random_uuid(), 'USD') $$, :'prc', :'arv_closed', :'fin'),
                   'PAY.HOLD_REQUIRES_CASE%', 'pay.c5.no_hold_outlives_basis: no hold is opened on a closed basis');
insert into pay.holds (practitioner_id, reason_code, basis_type, basis_id, proposed_by, proposed_dr_id, held_amount_minor, currency)
values (:'prc', 'PAY-HOLD/open_fraud_investigation', 'account_review', :'arv', :'fin', gen_random_uuid(), 5000, 'USD') returning id as hld \gset
insert into pay.holds (practitioner_id, reason_code, basis_type, basis_id, proposed_by, proposed_dr_id, currency)
values (:'prc', 'PAY-HOLD/disputed_time', 'account_review', :'arv', :'fin', gen_random_uuid(), 'USD') returning id as hld2 \gset
insert into pay.hold_lines (hold_id, pay_line_id, amount_minor) values (:'hld', :'l1', 2500), (:'hld', :'l2', 2500);
select throws_like(format($$ insert into pay.hold_lines (hold_id, pay_line_id, amount_minor) values (%L, %L, 2500) $$, :'hld2', :'l1'),
                   'PAY.LINE_ALREADY_HELD%', 'pay.line.one_active_hold: a line is in at most one live hold');
select throws_like(format($$ insert into pay.hold_lines (hold_id, pay_line_id, amount_minor) values (%L, %L, 2500) $$, :'hld2', :'l_other'),
                   'PAY.HOLD_LINES_INVALID%', 'pay.c5.hold_requires_basis_and_two_people: a hold names its own practitioner''s lines');
select throws_like(format($$ update pay.holds set status = 'active', approved_by = %L, approved_dr_id = gen_random_uuid(), activated_at = now(),
                             hold_sla_clock_id = gen_random_uuid() where id = %L $$, :'fin', :'hld'),
                   'PAY.SECOND_APPROVER_REQUIRED%', 'pay.c5.hold_requires_basis_and_two_people: the proposer cannot approve the hold');
select throws_like(format($$ update pay.holds set status = 'active', approved_by = %L, approved_dr_id = gen_random_uuid(), activated_at = now()
                             where id = %L $$, :'fin2', :'hld'),
                   '%ck_holds__active%', 'pay.c5.hold_requires_basis_and_two_people: an active hold has its approval DR and SLA-HOLD-REVIEW clock');
select lives_ok(format($$ update pay.holds set status = 'active', approved_by = %L, approved_dr_id = gen_random_uuid(), activated_at = now(),
                          hold_sla_clock_id = gen_random_uuid() where id = %L $$, :'fin2', :'hld'),
                'pay.c5.hold_requires_basis_and_two_people: a second person activates the hold');
select throws_like(format($$ insert into pay.hold_lines (hold_id, pay_line_id, amount_minor) values (%L, %L, 2500) $$, :'hld', :'l3'),
                   'PAY.HOLD_IMMUTABLE%', 'pay.c5.hold_requires_basis_and_two_people: the held lines are fixed once the hold is active');
select throws_like(format($$ update pay.holds set basis_type = 'pay_dispute' where id = %L $$, :'hld'),
                   'PAY.HOLD_IMMUTABLE%', 'pay.c5.hold_requires_basis_and_two_people: a hold''s basis never changes except ts_case to its review');
select tests.reset_actor();

-- Line events against the hold.
select lives_ok(format($$ select pg_temp.event(%L, 2, 'held', 'accepted', 'held', '2020', '2030', jsonb_build_object('hold_id', %L, 'decision_record_id', gen_random_uuid())) $$, :'l1', :'hld'),
                'pay.c5.hold_requires_basis_and_two_people: a line in the active hold is held');
select throws_like(format($$ select pg_temp.event(%L, 2, 'held', 'accepted', 'held', '2020', '2030', jsonb_build_object('hold_id', %L, 'decision_record_id', gen_random_uuid())) $$, :'l3', :'hld'),
                   'PAY.HOLD_NOT_ACTIVE%', 'pay.c5.hold_requires_basis_and_two_people: a line outside the hold is never held under it');

-- R-097: forfeiture needs an unreversed fraud finding and an upheld appeal decision covering the line.
select throws_like(format($$ select pg_temp.event(%L, 3, 'forfeited', 'held', 'forfeited', null, null, jsonb_build_object('hold_id', %L, 'decision_record_id', gen_random_uuid())) $$, :'l1', :'hld'),
                   'PAY.FORFEIT_REQUIRES_FRAUD_FINDING%', 'ops.c5.forfeit_requires_fraud_finding: no forfeiture without a recorded fraud finding');
select tests.act_as_writer('pay');
insert into pay.hold_conditions (kind, practitioner_id, fraud_finding_id, fraud_finding_dr_id, covered_pay_line_ids, source_event_id)
values ('fraud_finding_recorded', :'prc', '0192f2a0-0000-7000-8000-0000000ff001', gen_random_uuid(), array[:'l1'::uuid], gen_random_uuid());
select tests.reset_actor();
select throws_like(format($$ select pg_temp.event(%L, 3, 'forfeited', 'held', 'forfeited', null, null, jsonb_build_object('hold_id', %L, 'decision_record_id', gen_random_uuid())) $$, :'l1', :'hld'),
                   'PAY.FORFEIT_APPEAL_PENDING%', 'pay.c5.forfeit_requires_appeal_decision: no forfeiture before the appeal decision');
select tests.act_as_writer('pay');
insert into pay.hold_conditions (kind, practitioner_id, appeal_id, appeal_outcome, appeal_dr_id, covered_pay_line_ids, source_event_id)
values ('appeal_decided', :'prc', gen_random_uuid(), 'overturned', gen_random_uuid(), array[:'l1'::uuid], gen_random_uuid());
select tests.reset_actor();
select throws_like(format($$ select pg_temp.event(%L, 3, 'forfeited', 'held', 'forfeited', null, null, jsonb_build_object('hold_id', %L, 'decision_record_id', gen_random_uuid())) $$, :'l1', :'hld'),
                   'PAY.FORFEIT_APPEAL_PENDING%', 'pay.c5.forfeit_requires_appeal_decision: an overturned appeal never allows forfeiture');
select tests.act_as_writer('pay');
insert into pay.hold_conditions (kind, practitioner_id, appeal_id, appeal_outcome, appeal_dr_id, covered_pay_line_ids, source_event_id)
values ('appeal_decided', :'prc', gen_random_uuid(), 'upheld', gen_random_uuid(), array[:'l1'::uuid], gen_random_uuid());
insert into pay.hold_conditions (kind, practitioner_id, fraud_finding_id, source_event_id)
values ('fraud_finding_reversed', :'prc', '0192f2a0-0000-7000-8000-0000000ff001', gen_random_uuid());
select tests.reset_actor();
select throws_like(format($$ select pg_temp.event(%L, 3, 'forfeited', 'held', 'forfeited', null, null, jsonb_build_object('hold_id', %L, 'decision_record_id', gen_random_uuid())) $$, :'l1', :'hld'),
                   'PAY.FORFEIT_REQUIRES_FRAUD_FINDING%', 'ops.c5.forfeit_requires_fraud_finding: a reversed fraud finding no longer supports forfeiture');
select tests.act_as_writer('pay');
insert into pay.hold_conditions (kind, practitioner_id, fraud_finding_id, fraud_finding_dr_id, covered_pay_line_ids, source_event_id)
values ('fraud_finding_recorded', :'prc', '0192f2a0-0000-7000-8000-0000000ff002', gen_random_uuid(), array[:'l1'::uuid], gen_random_uuid());
select tests.reset_actor();
select lives_ok(format($$ select pg_temp.event(%L, 3, 'forfeited', 'held', 'forfeited', '2030', '5900', jsonb_build_object('hold_id', %L, 'decision_record_id', gen_random_uuid())) $$, :'l1', :'hld'),
                'pay.c5.forfeit_requires_appeal_decision: a fraud finding and an upheld appeal covering the line allow forfeiture');

-- PAY-I11: no hold outlives its basis.
select tests.act_as_writer('pay');
insert into pay.hold_conditions (kind, practitioner_id, basis_type, basis_id, source_event_id, recorded_at)
values ('basis_closed', :'prc', 'account_review', :'arv', gen_random_uuid(), now() - interval '1 hour');
select is((select array_agg(hold_id) from pay.holds_outliving_basis()), array[:'hld'::uuid],
          'pay.c5.no_hold_outlives_basis: an active hold past its closed basis is reported for release');
select throws_like(format($$ update pay.holds set status = 'active', approved_by = %L, approved_dr_id = gen_random_uuid(), activated_at = now(),
                             hold_sla_clock_id = gen_random_uuid() where id = %L $$, :'fin2', :'hld2'),
                   'PAY.HOLD_REQUIRES_CASE%', 'pay.c5.no_hold_outlives_basis: a hold on a closed basis is never activated');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------
-- Pay queries (§3.4) and late pay incidents (PAY-I17)
-- ---------------------------------------------------------------------------------------
select tests.act_as_writer('pay');
insert into pay.pay_disputes (ref, practitioner_id, opened_by_kind, category, currency, status, decision_level, outcome, assigned_to,
                              decided_by, decision_dr_id)
values ('PQ-AAAAAA', :'prc', 'practitioner', 'time_wrong', 'USD', 'received', 0, null, :'fin', null, null) returning id as pq \gset
select throws_like(format($$ update pay.pay_disputes set status = 'resolved' where id = %L $$, :'pq'),
                   'PAY.DISPUTE_TRANSITION_INVALID%', 'pay.dispute: a pay query moves along 17 §3.4');
update pay.pay_disputes set status = 'with_finance' where id = :'pq';
update pay.pay_disputes set status = 'resolved', decision_level = 1, outcome = 'no_change', decided_by = :'fin', decision_dr_id = gen_random_uuid()
 where id = :'pq';
update pay.pay_disputes set status = 'in_second_review', decision_level = 2 where id = :'pq';
select throws_like(format($$ update pay.pay_disputes set status = 'resolved', decision_dr_id = gen_random_uuid() where id = %L $$, :'pq'),
                   'PAY.SECOND_REVIEWER_REQUIRED%', 'pay.dispute: the level-2 decision is a different person''s');
select throws_like(format($$ insert into pay.late_pay_incidents (practitioner_id, subject_type, hold_id, scheduled_pay_on, affected_amount_minor,
                               currency, cause, compensable, parameter_snapshot, status)
                             values (%L, 'hold_release', %L, current_date - 3, 2500, 'USD', 'our_processing', false, '{}', 'not_compensable') $$, :'prc', :'hld'),
                   '%ck_late_pay_incidents__not_compensable%', 'pay.c5.not_compensable_requires_dr: our own lateness is always compensable');
select throws_like(format($$ insert into pay.late_pay_incidents (practitioner_id, subject_type, hold_id, scheduled_pay_on, affected_amount_minor,
                               currency, cause, compensable, parameter_snapshot, status)
                             values (%L, 'hold_release', %L, current_date - 3, 2500, 'USD', 'practitioner_details', false, '{}', 'not_compensable') $$, :'prc', :'hld'),
                   '%ck_late_pay_incidents__not_compensable%', 'pay.c5.not_compensable_requires_dr: a not-compensable classification carries its DR');
select lives_ok(format($$ insert into pay.late_pay_incidents (practitioner_id, subject_type, hold_id, scheduled_pay_on, affected_amount_minor,
                            currency, cause, compensable, parameter_snapshot, status, classification_dr_id)
                          values (%L, 'hold_release', %L, current_date - 3, 2500, 'USD', 'practitioner_details', false, '{}', 'not_compensable', gen_random_uuid()) $$, :'prc', :'hld'),
                'pay.c5.not_compensable_requires_dr: practitioner-caused lateness is classified with a DR');
select tests.reset_actor();

-- RLS and append-only.
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('pay.holds') + tests.visible_count('pay.pay_disputes'), 3, 'pay.rls.holds_owner_reads_own');
select tests.act_as_practitioner(:'prc_other');
select is(tests.visible_count('pay.holds') + tests.visible_count('pay.hold_lines') + tests.visible_count('pay.pay_disputes'), 0,
          'pay.rls.holds_other_practitioner_denied');
select tests.act_as_staff(:'support');
select is(tests.visible_count('pay.holds'), 0, 'pay.rls.holds_staff_without_grant_denied');
select tests.reset_actor();
select tests.assert_append_only('pay.hold_lines');
select tests.assert_append_only('pay.hold_conditions');

select * from finish();
rollback;
