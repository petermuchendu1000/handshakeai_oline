-- 17 module build: operational parameters, reporting views for 20, the statement publication helper (C6) and the pay
-- actions in 18's catalogue (35 R-112).
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

select tests.make_practitioner() as prc \gset
select tests.make_staff(array['finance_preparer']) as fin \gset

-- Parameters (17 §7)
select is((select count(*)::int from platform.config_parameters where owner_module = 'pay'
            and key in ('pay.cycle_cadence','pay.cycle_cutoff_weekday','pay.cycle_cutoff_time_utc','pay.pay_day_offset_business_days',
                        'pay.reference_time_zone','pay.send_time_local','pay.submitted_time_payable_policy','pay.method_change_hold_hours',
                        'pay.payout_max_attempts','pay.recon_tolerance_minor','pay.statement_sample_bps','pay.minimum_payout_minor')),
          12, 'pay.parameters_seeded: the schedule, policy and payout parameters resolve');
select is((select value from platform.get_parameter('pay.submitted_time_payable_policy')), '"on_submission"'::jsonb,
          'pay.parameters_seeded: build default on_submission (35 R-101)');
select is((select value from platform.get_parameter('pay.method_change_hold_hours')), '48'::jsonb,
          'pay.parameters_seeded: 48 h change hold (D-29)');

-- Reporting views (17 §8)
select has_view('pay', 'rv_pay_lines', 'pay.c6.views_are_reproducible: rv_pay_lines exists');
select has_view('pay', 'rv_pay_runs', 'pay.c6.views_are_reproducible: rv_pay_runs exists');
select has_view('pay', 'rv_pay_cycles', 'pay.c6.views_are_reproducible: rv_pay_cycles exists');
select has_view('pay', 'rv_late_incidents', 'pay.c6.views_are_reproducible: rv_late_incidents exists');
select ok(has_table_privilege('app_system', 'pay.rv_pay_lines', 'select') and not has_table_privilege('authenticated', 'pay.rv_pay_lines', 'select')
          and not has_table_privilege('anon', 'pay.rv_holds', 'select'),
          'pay.c6.views_are_reproducible: reporting views are app_system only');

-- Pay actions in 18's catalogue (35 R-112)
select is((select count(*)::int from standing.decision_action_types where owning_module = 'pay'), 21,
          'pay.consequential_commands_write_dr: every pay DR action is registered for pay');
select ok((select requires_second_approver from standing.decision_action_types where action = 'PAY-HOLD/approve'),
          'pay.c5.hold_requires_basis_and_two_people: hold approval needs a second approver');

-- publish_statement: the stored hash re-derives (pay.c6.statement_rederivation_matches)
insert into pay.accounting_periods (period_key) values (pay.period_key_of(now())) on conflict do nothing;
insert into pay.contracting_entities (id, legal_name, country_code, base_currency, registered_address, statement_legal_text_key, business_calendar_code)
values ('0192f2a0-0000-7000-8000-0000000e0001', 'Sample Entity Ltd', 'GB', 'GBP', 'Sample address', 'pay.statement.footer.gb', 'GB-ENG');
insert into pay.rate_methods (id, key, name) values ('0192f2a0-0000-7000-8000-0000000e0011', 'pay_sheet_test', 'Pay sheet');
insert into pay.rate_method_versions (id, rate_method_id, version_no, location_policy, overrun_cap_kind, overrun_cap_multiple_bps,
                                      unit_overrun_rule, wind_down_formula_version, late_credit_formula_version, parameter_snapshot, body)
values ('0192f2a0-0000-7000-8000-0000000e0012', '0192f2a0-0000-7000-8000-0000000e0011', 1, 'parity', 'multiple_of_estimate_max',
        20000, 'hourly_equivalent_to_cap', 'wd_v1', 'lc_v1', '[]', '{}');
update pay.rate_method_versions set status = 'in_review', content_sha256 = repeat('c', 64) where id = '0192f2a0-0000-7000-8000-0000000e0012';
update pay.rate_method_versions set status = 'published', effective_from_at = now() - interval '1 day', published_at = now(),
       publish_dr_id = gen_random_uuid() where id = '0192f2a0-0000-7000-8000-0000000e0012';
insert into pay.pay_cycles (id, cadence, period_start_at, cutoff_at, scheduled_pay_on, send_not_before_at, schedule_parameter_version_id, status, closed_at)
values ('0192f2a0-0000-7000-8000-0000000e0021', 'biweekly', now() - interval '400 days', now() - interval '390 days',
        current_date - 385, now() - interval '385 days', gen_random_uuid(), 'closed', now());
insert into pay.pay_lines (id, practitioner_id, line_type, direction, source_type, source_id, cycle_id, work_date_on, rate_source,
                           rate_method_version_id, amount_minor, currency, billable_class, decision_record_id)
values ('0192f2a0-0000-7000-8000-0000000e0031', :'prc', 'adjustment_credit', 'credit', 'adjustment', gen_random_uuid(),
        '0192f2a0-0000-7000-8000-0000000e0021', current_date, 'fixed_amount', '0192f2a0-0000-7000-8000-0000000e0012', 1234, 'GBP',
        'non_billable', gen_random_uuid());
insert into pay.pay_runs (id, kind, cycle_id, scheduled_pay_on, send_not_before_at)
values ('0192f2a0-0000-7000-8000-0000000e0041', 'scheduled', '0192f2a0-0000-7000-8000-0000000e0021', current_date, now());
update pay.pay_runs set status = 'ready', ready_by = :'fin', ready_at = now(), inputs_sha256 = repeat('a', 64)
 where id = '0192f2a0-0000-7000-8000-0000000e0041';

set local role writer_pay;
select pay.publish_statement(
  jsonb_build_object('ref', 'ST-ABC123', 'practitioner_id', :'prc', 'kind', 'cycle', 'cycle_id', '0192f2a0-0000-7000-8000-0000000e0021',
                     'pay_run_id', '0192f2a0-0000-7000-8000-0000000e0041', 'contracting_entity_id', '0192f2a0-0000-7000-8000-0000000e0001',
                     'rate_method_version_id', '0192f2a0-0000-7000-8000-0000000e0012', 'currency', 'GBP', 'gross_minor', 0,
                     'credits_minor', 1234, 'held_minor', 0, 'debits_minor', 0, 'net_minor', 1234, 'line_count', 1,
                     'content_schema_version', 1),
  jsonb_build_array(jsonb_build_object('line_no', 1, 'pay_line_id', '0192f2a0-0000-7000-8000-0000000e0031',
                     'presentation_group', 'qualification_and_training', 'line_type', 'adjustment_credit',
                     'status_at_publication', 'paid', 'amount_minor', 1234, 'direction', 'credit'))) as stm \gset
reset role;

select is((select line_count from pay.statements where id = :'stm'), 1, 'pay.c5.statement_before_money: statement and line inserted together');
select is((select document_sha256::text from pay.statements where id = :'stm'), pay.statement_document_sha256(:'stm'),
          'pay.c6.statement_rederivation_matches: the published hash re-derives from its lines');
select lives_ok($$set constraints all immediate$$, 'pay.c6.statement_rederivation_matches: the deferred hash check passes at commit');
select is((select count(*)::int from pay.statements_failing_rederivation(now() - interval '1 hour')), 0,
          'pay.c6.statement_rederivation_matches: nothing fails re-derivation');

select * from finish();
rollback;
