-- labs.usage_records and labs.usage_allocations (13 §2.2, §4.13): staff-only usage (never lab-visible, L16),
-- idempotent accrual, wind-down billed only from the accepted pay line when the engagement says billed_at_cost
-- (D-33, 35 R-094, R-104), labs.usage_billed_once (L18), append-only, cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(25);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_world(:'lab_a') as w \gset
select (:'w'::jsonb ->> 'project') as prj, (:'w'::jsonb ->> 'engagement') as eng, (:'w'::jsonb ->> 'sow_version') as sv,
       (:'w'::jsonb ->> 'standard') as stn \gset
select tests.make_staff(array['finance_preparer']) as fin \gset

insert into labs.usage_records (lab_org_id, project_id, engagement_id, line_type, source_type, source_id, quantity, quantity_unit, occurred_at, billing_period_on)
values (:'lab_a', :'prj', :'eng', 'production_hours', 'work_session_closed', '00000000-0000-7000-8000-0000000000a1', 3600, 'second', now(), date '2026-10-01')
returning id as usg \gset
select throws_like(format($$ insert into labs.usage_records (lab_org_id, project_id, engagement_id, line_type, source_type, source_id, quantity, quantity_unit,
                               occurred_at, billing_period_on) values (%L, %L, %L, 'production_hours', 'work_session_closed',
                               '00000000-0000-7000-8000-0000000000a1', 3600, 'second', now(), date '2026-10-01') $$, :'lab_a', :'prj', :'eng'),
                   '%uq_usage_records__source%', 'labs.usage_records_accrual_idempotent_on_source');
select throws_like(format($$ insert into labs.usage_records (lab_org_id, project_id, line_type, source_type, source_id, quantity, quantity_unit,
                               occurred_at, billing_period_on) values (%L, %L, 'adjustment', 'manual', gen_random_uuid(), 1, 'fixed', now(), date '2026-10-01') $$,
                          :'lab_a', :'prj'), '%ck_usage_records__manual%', 'labs.usage_records_manual_needs_dr');
select throws_like(format($$ insert into labs.usage_records (lab_org_id, project_id, engagement_id, line_type, source_type, source_id, quantity, quantity_unit,
                               amount_minor, currency, occurred_at, billing_period_on) values (%L, %L, %L, 'wind_down', 'pay_line_accepted', gen_random_uuid(),
                               1, 'fixed', 50000, 'USD', now(), date '2026-10-01') $$, :'lab_a', :'prj', :'eng'),
                   '%LABS.WIND_DOWN_NOT_BILLABLE%', 'labs.d33_wind_down_billed_only_when_billed_at_cost (absorbed engagement)');
select throws_like(format($$ insert into labs.usage_records (lab_org_id, project_id, engagement_id, line_type, source_type, source_id, quantity, quantity_unit,
                               amount_minor, currency, occurred_at, billing_period_on) values (%L, %L, %L, 'wind_down', 'item_finalised', gen_random_uuid(),
                               1, 'fixed', 50000, 'USD', now(), date '2026-10-01') $$, :'lab_a', :'prj', :'eng'),
                   '%', 'labs.d33_wind_down_billed_only_from_accepted_pay_line');
select tests.labs_project(:'lab_a') as prj2 \gset
select tests.labs_signed_sow(:'lab_a', :'prj2', 'billed_at_cost');
select tests.labs_standard(:'lab_a', :'prj2') as stn2 \gset
select tests.labs_engagement(:'lab_a', :'prj2', :'stn2', 'billed_at_cost') as eng2 \gset
select lives_ok(format($$ insert into labs.usage_records (lab_org_id, project_id, engagement_id, line_type, source_type, source_id, quantity, quantity_unit,
                           amount_minor, currency, occurred_at, billing_period_on) values (%L, %L, %L, 'wind_down', 'pay_line_accepted', gen_random_uuid(),
                           1, 'fixed', 50000, 'USD', now(), date '2026-10-01') $$, :'lab_a', :'prj2', :'eng2'),
                'labs.d33_wind_down_billed_only_when_billed_at_cost (billed_at_cost engagement)');

-- L18: billed once; a release re-opens the usage for a later invoice.
select tests.labs_billing_account(:'lab_a') as bac \gset
select tests.labs_invoice_draft(:'lab_a', :'bac', :'prj', :'sv') as inv1 \gset
select id as line1 from labs.invoice_lines where invoice_id = :'inv1' \gset
select tests.labs_invoice_draft(:'lab_a', :'bac', :'prj', :'sv') as inv2 \gset
select id as line2 from labs.invoice_lines where invoice_id = :'inv2' \gset
insert into labs.usage_allocations (lab_org_id, usage_record_id, invoice_line_id) values (:'lab_a', :'usg', :'line1') returning id as alloc1 \gset
select throws_like(format($$ insert into labs.usage_allocations (lab_org_id, usage_record_id, invoice_line_id) values (%L, %L, %L) $$, :'lab_a', :'usg', :'line2'),
                   '%LABS.USAGE_ALREADY_BILLED%', 'labs.usage_billed_once');
insert into labs.usage_allocations (lab_org_id, usage_record_id, invoice_line_id, allocation_kind, reverses_allocation_id)
values (:'lab_a', :'usg', :'line1', 'release', :'alloc1');
select throws_like(format($$ insert into labs.usage_allocations (lab_org_id, usage_record_id, invoice_line_id, allocation_kind, reverses_allocation_id)
                             values (%L, %L, %L, 'release', %L) $$, :'lab_a', :'usg', :'line1', :'alloc1'),
                   '%uq_usage_allocations__reverses_allocation_id%', 'labs.usage_billed_once (a bill is released once)');
select lives_ok(format($$ insert into labs.usage_allocations (lab_org_id, usage_record_id, invoice_line_id) values (%L, %L, %L) $$, :'lab_a', :'usg', :'line2'),
                'labs.usage_billed_once (released usage is billable again)');

-- Staff only; never lab-visible.
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('labs.usage_records'), 0, 'labs.x10_lab_read_models_have_no_identifiers (usage never lab-visible)');
select is(tests.visible_count('labs.usage_allocations'), 0, 'labs.rls.usage_allocations_lab_denied');
select tests.act_as_staff(:'fin');
select is(tests.visible_count('labs.usage_records'), 2, 'labs.rls.usage_records_staff_reads');
select tests.reset_actor();
select tests.assert_append_only('labs.usage_records');
select tests.assert_append_only('labs.usage_allocations');
select tests.assert_cross_tenant_denied('labs.usage_records', :'lab_a', :'lab_b');
select tests.assert_cross_tenant_denied('labs.usage_allocations', :'lab_a', :'lab_b');

select * from finish();
rollback;
