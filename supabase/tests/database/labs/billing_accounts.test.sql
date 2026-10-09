-- labs.billing_accounts (13 §2.2): one per tenant, billing:read readers, cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(8);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_org(:'lab_a');
select tests.labs_org(:'lab_b');
select tests.labs_billing_account(:'lab_a') as bac \gset
select tests.make_staff(array['finance_preparer']) as fin \gset

select throws_like(format($$ select tests.labs_billing_account(%L) $$, :'lab_a'), '%uq_billing_accounts__lab_org_id%', 'labs.billing_accounts_one_per_tenant');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is(tests.visible_count('labs.billing_accounts'), 1, 'labs.rls.billing_accounts_tenant_billing_read');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is(tests.visible_count('labs.billing_accounts'), 0, 'labs.rls.billing_accounts_tenant_without_billing_read_denied');
select tests.act_as_staff(:'fin');
select is(tests.visible_count('labs.billing_accounts'), 1, 'labs.rls.billing_accounts_staff_reads');
select tests.reset_actor();
select tests.assert_cross_tenant_denied('labs.billing_accounts', :'lab_a', :'lab_b');

select * from finish();
rollback;
