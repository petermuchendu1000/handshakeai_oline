-- iam.lab_memberships (10 §2.2, §6.2): self, tenant (members:read), staff (lab_members:read, client scope);
-- last-admin guard (I-10-08) and lab-role guard; cross-tenant denial.
begin;
select plan(13);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_staff(array['support_agent'], array[:'lab_a']::uuid[]) as stf_a \gset

select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from iam.lab_memberships), 9, 'iam.rls.lab_memberships_tenant_reads_members');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is((select count(*)::int from iam.lab_memberships), 1, 'iam.rls.lab_memberships_self_reads_own_only');
-- The tenant in scope is the session's organisation: a session on another org grants nothing here.
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_b');
select is((select count(*)::int from iam.lab_memberships where lab_org_id = :'lab_a'), 1, 'iam.rls.lab_memberships_tenant_is_session_org');

select tests.act_as_staff(:'stf_a');
select is((select count(*)::int from iam.lab_memberships where lab_org_id = :'lab_a'), 9, 'iam.rls.lab_memberships_staff_in_scope_reads');
select is((select count(*)::int from iam.lab_memberships where lab_org_id = :'lab_b'), 0, 'iam.rls.lab_memberships_staff_out_of_scope_denied');
select tests.reset_actor();

select * from tests.assert_cross_tenant_denied('iam.lab_memberships', :'lab_a', :'lab_b');

-- iam.last_admin_cannot_be_removed (I-10-08)
select tests.act_as_writer('iam');
select throws_like(format($$ update iam.lab_memberships set status = 'suspended' where lab_org_id = %L and user_id = %L $$,
                          :'lab_a', tests.lab_admin(:'lab_a')),
                   '%IAM.LAST_ADMIN%', 'iam.last_admin_cannot_be_removed');
select lives_ok(format($$ update iam.lab_memberships set role_id = (select id from iam.roles where code = 'lab_admin')
                          where lab_org_id = %L and user_id = %L $$, :'lab_a', tests.lab_member(:'lab_a', 'lab_researcher')),
                'iam.lab_memberships.second_admin_promoted');
select lives_ok(format($$ update iam.lab_memberships set status = 'suspended' where lab_org_id = %L and user_id = %L $$,
                       :'lab_a', tests.lab_admin(:'lab_a')),
                'iam.lab_memberships.admin_removable_when_another_exists');
select throws_like(format($$ insert into iam.lab_memberships (lab_org_id, user_id, role_id, project_scope, status)
                             values (%L, %L, (select id from iam.roles where code = 'security_admin'), 'all', 'active') $$,
                          :'lab_b', tests.lab_admin(:'lab_a')),
                   '%IAM.ROLE_NOT_LAB_ROLE%', 'iam.lab_memberships.staff_role_rejected');
select tests.reset_actor();

select * from finish();
rollback;
