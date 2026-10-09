-- labs.invoices, labs.invoice_lines, labs.invoice_payments, labs.invoice_number_sequences (13 §2.2, §3.16, §4.13):
--   labs.invoice_numbers_gapless and labs.invoice_immutable_after_issue (L18), lines mutable only while draft,
--   zero-cost and small-n line rules (X10, D-19), payments never exceed the total, void only without payments,
--   billing:read readers, cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(42);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_world(:'lab_a') as w \gset
select (:'w'::jsonb ->> 'project') as prj, (:'w'::jsonb ->> 'sow_version') as sv \gset
select tests.labs_billing_account(:'lab_a') as bac \gset
select tests.make_staff(array['finance_preparer']) as fin \gset
select tests.make_practitioner() as prc \gset

select tests.labs_invoice_draft(:'lab_a', :'bac', :'prj', :'sv', 10000) as inv1 \gset
select tests.labs_invoice_draft(:'lab_a', :'bac', :'prj', :'sv', 20000) as inv2 \gset
select tests.labs_invoice_draft(:'lab_a', :'bac', :'prj', :'sv', 30000) as inv3 \gset

select throws_like(format($$ update labs.invoices set invoice_number = 'INV-2026-000999' where id = %L $$, :'inv1'), '%',
                   'labs.invoice_numbers_gapless (no number on a draft)');
select throws_like(format($$ update labs.invoices set status = 'issued', issued_at = now(), issued_by = gen_random_uuid(), due_on = current_date + 30,
                                 subtotal_minor = 1, total_minor = 1 where id = %L $$, :'inv1'),
                   '%LABS.INVOICE_TOTALS_INCONSISTENT%', 'labs.invoices_issue_checks_totals');
select tests.labs_issue(:'inv1') as n1 \gset
select tests.labs_issue(:'inv2') as n2 \gset
select tests.labs_issue(:'inv3') as n3 \gset
select ok(:'n1' ~ '^INV-[0-9]{4}-[0-9]{6}$', 'labs.invoice_numbers_gapless (format INV-YYYY-NNNNNN)');
select is(array[right(:'n2', 6)::int - right(:'n1', 6)::int, right(:'n3', 6)::int - right(:'n2', 6)::int], array[1, 1],
          'labs.invoice_numbers_gapless');
-- A rolled-back issue leaves no gap.
savepoint before_failed_issue;
select tests.labs_invoice_draft(:'lab_a', :'bac', :'prj', :'sv') as inv4 \gset
select tests.labs_issue(:'inv4');
rollback to savepoint before_failed_issue;
select tests.labs_invoice_draft(:'lab_a', :'bac', :'prj', :'sv') as inv5 \gset
select tests.labs_issue(:'inv5') as n5 \gset
select is(right(:'n5', 6)::int - right(:'n3', 6)::int, 1, 'labs.invoice_numbers_gapless (rolled-back issue leaves no gap)');
-- Another contracting entity numbers independently.
select tests.make_tenant('C') as lab_c \gset
select tests.labs_world(:'lab_c') as wc \gset
select tests.labs_billing_account(:'lab_c', '00000000-0000-7000-8000-00000000e002') as bac_c \gset
select tests.labs_invoice_draft(:'lab_c', :'bac_c', (:'wc'::jsonb ->> 'project')::uuid, (:'wc'::jsonb ->> 'sow_version')::uuid) as inv_c \gset
select tests.labs_issue(:'inv_c') as n_c \gset
select is(right(:'n_c', 6)::int, 1, 'labs.invoice_numbers_gapless (per contracting entity)');

-- L18: issued invoices never change except status, payment, void, provider and PDF facts.
select throws_like(format($$ update labs.invoices set total_minor = 1 where id = %L $$, :'inv1'), '%LABS.INVOICE_IMMUTABLE%', 'labs.invoice_immutable_after_issue');
select throws_like(format($$ update labs.invoices set invoice_number = 'INV-2026-999999' where id = %L $$, :'inv1'), '%LABS.INVOICE_IMMUTABLE%',
                   'labs.invoice_immutable_after_issue (number)');
select throws_like(format($$ update labs.invoice_lines set amount_minor = 1 where invoice_id = %L $$, :'inv1'), '%LABS.INVOICE_IMMUTABLE%',
                   'labs.invoice_immutable_after_issue (lines)');
select throws_like(format($$ delete from labs.invoice_lines where invoice_id = %L $$, :'inv1'), '%LABS.INVOICE_IMMUTABLE%',
                   'labs.invoice_immutable_after_issue (line delete)');
select throws_like(format($$ delete from labs.invoices where id = %L $$, :'inv1'), '%LABS.INVOICE_IMMUTABLE%', 'labs.invoice_immutable_after_issue (delete)');
select lives_ok(format($$ update labs.invoices set provider_invoice_ref = 'in_canary_1', hosted_invoice_url = 'https://invoice.example.test/1' where id = %L $$, :'inv1'),
                'labs.invoice_immutable_after_issue (provider facts may be set)');
select throws_like(format($$ update labs.invoices set status = 'draft' where id = %L $$, :'inv1'), '%LABS.INVOICE_TRANSITION_INVALID%',
                   'labs.invoices_status_machine');

-- Payments: issued or overdue invoices only, same currency, never above the total; void only without payments.
insert into labs.invoice_payments (lab_org_id, invoice_id, amount_minor, currency, method, provider_payment_ref, received_at)
values (:'lab_a', :'inv1', 4000, 'USD', 'ach_debit', 'pi_canary_1', now());
select throws_like(format($$ insert into labs.invoice_payments (lab_org_id, invoice_id, amount_minor, currency, method, received_at)
                             values (%L, %L, 7000, 'USD', 'bank_transfer', now()) $$, :'lab_a', :'inv1'),
                   '%LABS.OVERPAYMENT%', 'labs.invoice_payments_never_exceed_total');
select throws_like(format($$ insert into labs.invoice_payments (lab_org_id, invoice_id, amount_minor, currency, method, received_at)
                             values (%L, %L, 100, 'EUR', 'bank_transfer', now()) $$, :'lab_a', :'inv1'),
                   '%LABS.INVOICE_CURRENCY_MISMATCH%', 'labs.invoice_payments_currency_matches');
select throws_like(format($$ insert into labs.invoice_payments (lab_org_id, invoice_id, amount_minor, currency, method, provider_payment_ref, received_at)
                             values (%L, %L, 100, 'USD', 'card', 'pi_canary_1', now()) $$, :'lab_a', :'inv1'),
                   '%uq_invoice_payments__provider_payment_ref%', 'labs.invoice_payments_idempotent_on_provider_ref');
select throws_like(format($$ update labs.invoices set status = 'void', voided_at = now(), void_reason = 'Wrong period.' where id = %L $$, :'inv1'),
                   '%LABS.INVOICE_HAS_PAYMENTS%', 'labs.invoices_void_only_without_payments');
select lives_ok(format($$ update labs.invoices set status = 'void', voided_at = now(), void_reason = 'Wrong period.' where id = %L $$, :'inv2'),
                'labs.invoices_void_without_payments');

-- Lines: zero-cost rework and small-n band rules; no practitioner column on any lab-visible billing table (X10).
select tests.labs_invoice_draft(:'lab_a', :'bac', :'prj', :'sv') as inv6 \gset
select throws_like(format($$ insert into labs.invoice_lines (lab_org_id, invoice_id, project_id, line_type, description, quantity, quantity_unit,
                               unit_price_minor, amount_minor, currency, sow_version_id, sort_order) values (%L, %L, %L, 'rework_zero_cost', 'Rework',
                               1, 'item', 100, 100, 'USD', %L, 2) $$, :'lab_a', :'inv6', :'prj', :'sv'),
                   '%ck_invoice_lines__zero_cost%', 'labs.invoice_lines_rework_is_zero_cost');
select throws_like(format($$ insert into labs.invoice_lines (lab_org_id, invoice_id, project_id, line_type, description, quantity, quantity_unit,
                               unit_price_minor, amount_minor, currency, sow_version_id, sort_order, practitioner_count_band) values (%L, %L, %L,
                               'production_items', 'Items', 1, 'item', 100, 100, 'USD', %L, 2, 'fewer_than_5') $$, :'lab_a', :'inv6', :'prj', :'sv'),
                   '%ck_invoice_lines__practitioner_count_band%', 'labs.invoice_lines_count_band_only_on_wind_down');
select throws_like(format($$ insert into labs.invoice_lines (lab_org_id, invoice_id, project_id, line_type, description, quantity, quantity_unit,
                               unit_price_minor, amount_minor, currency, sow_version_id, sort_order) values (%L, %L, %L, 'production_items', 'Items',
                               1, 'item', 100, 100, 'EUR', %L, 2) $$, :'lab_a', :'inv6', :'prj', :'sv'),
                   '%LABS.INVOICE_CURRENCY_MISMATCH%', 'labs.invoice_lines_currency_matches_invoice');
select is((select count(*)::int from information_schema.columns where table_schema = 'labs'
            and table_name in ('invoices','invoice_lines','invoice_payments','billing_accounts') and column_name ~ 'practitioner_id|placement_id|worker'), 0,
          'labs.x10_lab_read_models_have_no_identifiers (billing tables)');

select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select ok(tests.visible_count('labs.invoices') >= 5 and tests.visible_count('labs.invoice_lines') >= 5, 'labs.rls.invoices_tenant_billing_read');
select is(tests.visible_count('labs.invoice_number_sequences'), 0, 'labs.rls.invoice_number_sequences_lab_denied');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_engineer'), :'lab_a');
select is(tests.visible_count('labs.invoices'), 0, 'labs.rls.invoices_tenant_without_billing_read_denied');
select tests.act_as_staff(:'fin');
select ok(tests.visible_count('labs.invoice_number_sequences') >= 2, 'labs.rls.invoice_number_sequences_staff_reads');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('labs.invoices'), 0, 'labs.rls.invoices_practitioner_denied');
select tests.reset_actor();
select tests.assert_append_only('labs.invoice_payments');
select tests.assert_cross_tenant_denied('labs.invoices', :'lab_a', :'lab_b');
select tests.assert_cross_tenant_denied('labs.invoice_lines', :'lab_a', :'lab_b');
select tests.assert_cross_tenant_denied('labs.invoice_payments', :'lab_a', :'lab_b');

select * from finish();
rollback;
