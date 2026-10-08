-- iam.lab_access_policies (10 §2.2, §6.2): tenant read with members:read or security:read; cross-tenant denied.
begin;
select plan(9);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset

select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from iam.lab_access_policies), 1, 'iam.rls.lab_access_policies_tenant_reads_own');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_engineer'), :'lab_a');
select is((select count(*)::int from iam.lab_access_policies), 1, 'iam.rls.lab_access_policies_tenant_security_read');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is((select count(*)::int from iam.lab_access_policies), 0, 'iam.rls.lab_access_policies_tenant_without_permission_denied');
-- A role that requires MFA reads nothing on an aal1 session.
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a', 'aal1');
select is((select count(*)::int from iam.lab_access_policies), 0, 'iam.rls.lab_access_policies_mfa_required');
select tests.reset_actor();

select * from tests.assert_cross_tenant_denied('iam.lab_access_policies', :'lab_a', :'lab_b');

select tests.act_as_system();
select is((select count(*)::int from iam.lab_access_policies where lab_org_id in (:'lab_a', :'lab_b')), 2, 'iam.rls.lab_access_policies_system_reads');

select * from finish();
rollback;
