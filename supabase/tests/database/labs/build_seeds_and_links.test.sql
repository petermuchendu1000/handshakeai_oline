-- Module 13 build migration (20261009130000): parameters, SLA definitions, draft_line_usage links, SOW-draft index.
begin;
\ir _fixtures.psql
select plan(14);

-- Staff fixtures are created up front, under the privileged test role (make_staff writes iam rows).
select tests.make_staff(array['finance_preparer']) as fin \gset
select tests.make_staff(array['supply_ops']) as ops \gset

-- Read platform parameters and SLA definitions as an authenticated reader (get_parameter is SECURITY DEFINER; the
-- sla_definitions select policy exposes non-draft rows). Switch back before the labs fixtures run.
select set_config('role', 'authenticated', true);

-- 1. Operational parameters seeded (resolve through the kernel reader).
select is((select (value #>> '{}')::int from platform.get_parameter('labs.lead_submissions_per_email_per_day')), 5, 'labs.param.lead_per_email');
select is((select (value #>> '{}')::int from platform.get_parameter('labs.default_payment_terms_days')), 30, 'labs.param.payment_terms');
select is((select (value #>> '{}')::int from platform.get_parameter('quality.rework_cap_rounds')), 2, 'labs.param.rework_cap_rounds');

-- 2. SLA definitions active, non-commitment, GB-ENG calendar; grace clock absent.
select is((select status from platform.sla_definitions where clock_code = 'SLA-LEAD-REPLY'), 'active', 'labs.sla.lead_reply_active');
select is((select unit from platform.sla_definitions where clock_code = 'SLA-SOW-DRAFT'), 'business_days', 'labs.sla.sow_draft_unit');
select ok((select 'waiting_on_lab' = any(allowed_pause_reasons) from platform.sla_definitions where clock_code = 'SLA-SOW-DRAFT'), 'labs.sla.sow_draft_pause_waiting_on_lab');
select ok((select fixed_calendar_id is not null from platform.sla_definitions where clock_code = 'SLA-LEAD-REPLY'), 'labs.sla.lead_reply_has_calendar');
select is((select count(*)::int from platform.sla_definitions where clock_code = 'SLA-RULE-GRACE' and status = 'active'), 0, 'labs.sla.rule_grace_not_seeded');
select tests.reset_actor();

-- 3. A lead clock starts and the reply-by date is in the future (the definition resolves end to end).
select tests.make_tenant('A') as lab_a \gset
select tests.labs_org(:'lab_a');
select tests.act_as_writer('labs');
select ok(platform.start_clock('SLA-LEAD-REPLY', 'lead', gen_random_uuid(), 2,
    'labs.lead_response_business_days@v1', :'lab_a') is not null, 'labs.sla.lead_clock_starts');
select tests.reset_actor();

-- 4. draft_line_usage: staff-only read, writer insert/delete, cascade on line delete, uniqueness.
select tests.labs_project(:'lab_a') as prj \gset
select tests.labs_sow_send(tests.labs_sow_draft(:'lab_a', :'prj')) as sow_hash \gset
select tests.labs_billing_account(:'lab_a') as bac \gset
select (select id from labs.sow_versions where lab_org_id = :'lab_a' limit 1) as ver \gset
select tests.labs_invoice_draft(:'lab_a', :'bac', :'prj', :'ver') as inv \gset
select tests.act_as_writer('labs');
insert into labs.usage_records (lab_org_id, project_id, line_type, source_type, source_id, quantity, quantity_unit, occurred_at, billing_period_on)
  values (:'lab_a', :'prj', 'production_items', 'item_finalised', gen_random_uuid(), 1, 'item', now(), date '2026-10-01');
select (select id from labs.usage_records where lab_org_id = :'lab_a' limit 1) as usage \gset
select (select id from labs.invoice_lines where invoice_id = :'inv' limit 1) as line \gset
insert into labs.draft_line_usage (lab_org_id, invoice_line_id, usage_record_id) values (:'lab_a', :'line', :'usage');
select throws_ok(format($$ insert into labs.draft_line_usage (lab_org_id, invoice_line_id, usage_record_id) values (%L,%L,%L) $$, :'lab_a', :'line', :'usage'),
  '23505', null, 'labs.draft_line_usage.unique_line_usage');
select tests.reset_actor();
select tests.act_as_staff(:'fin');
select is(tests.visible_count('labs.draft_line_usage'), 1, 'labs.rls.draft_line_usage_staff_billing_read');
select tests.act_as_staff(:'ops');
select is(tests.visible_count('labs.draft_line_usage'), 0, 'labs.rls.draft_line_usage_without_billing_read_denied');
select tests.reset_actor();
select tests.act_as_writer('labs');
delete from labs.invoice_lines where id = :'line';
select is((select count(*)::int from labs.draft_line_usage where usage_record_id = :'usage'), 0, 'labs.draft_line_usage.cascade_on_line_delete');
select tests.reset_actor();

-- 5. The SOW-version uniqueness is now one-draft, so a draft can coexist with a sent version.
select has_index('labs', 'sow_versions', 'uq_sow_versions__one_draft', 'labs.index.sow_versions_one_draft');

select * from finish();
rollback;
