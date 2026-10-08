-- iam.lab_membership_projects (10 §2.2) and the gate test iam.membership_project_cross_tenant_denied (I-10-14,
-- 30 §5.2): a project scope row stays inside the membership's tenant (composite key), another tenant never
-- reads it, and project-scoped members get only their projects through app.has_lab_permission.
begin;
select plan(14);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select gen_random_uuid() as prj_1 \gset
select gen_random_uuid() as prj_2 \gset
select id as signer_membership from iam.lab_memberships
 where lab_org_id = :'lab_a' and user_id = tests.lab_member(:'lab_a', 'lab_signer') \gset

select tests.act_as_writer('iam');
update iam.lab_memberships set project_scope = 'selected' where id = :'signer_membership';
insert into iam.lab_membership_projects (lab_org_id, membership_id, project_id) values (:'lab_a', :'signer_membership', :'prj_1');

-- The scope row cannot claim another tenant: (lab_org_id, membership_id) must match the membership.
select throws_ok(format($$ insert into iam.lab_membership_projects (lab_org_id, membership_id, project_id) values (%L, %L, %L) $$,
                        :'lab_b', :'signer_membership', :'prj_2'),
                 '23503', null, 'iam.membership_project_cross_tenant_denied: scope row cannot move to another tenant');
select throws_ok(format($$ update iam.lab_membership_projects set project_id = gen_random_uuid() where membership_id = %L $$, :'signer_membership'),
                 '42501', null, 'iam.lab_membership_projects.rows_are_replaced_not_edited');
select tests.reset_actor();
-- Even a privileged session cannot move the row to another tenant (composite foreign key).
select throws_ok(format($$ update iam.lab_membership_projects set lab_org_id = %L where membership_id = %L $$, :'lab_b', :'signer_membership'),
                 '23503', null, 'iam.membership_project_cross_tenant_denied: scope row cannot be re-pointed');

-- Another tenant's full-permission member reads nothing of it.
select tests.act_as_lab(tests.lab_admin(:'lab_b'), :'lab_b');
select is((select count(*)::int from iam.lab_membership_projects where lab_org_id = :'lab_a'), 0,
          'iam.membership_project_cross_tenant_denied: foreign tenant reads nothing');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from iam.lab_membership_projects), 1, 'iam.rls.lab_membership_projects_tenant_reads');

-- Project-scoped member: only the projects in scope, and nothing without a project in context.
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_signer'), :'lab_a');
select ok(app.has_lab_permission(:'lab_a', 'projects:read', :'prj_1'), 'iam.membership_project_cross_tenant_denied: scoped project allowed');
select ok(not app.has_lab_permission(:'lab_a', 'projects:read', :'prj_2'), 'iam.membership_project_cross_tenant_denied: other project denied');
select ok(not app.has_lab_permission(:'lab_a', 'projects:read'), 'iam.membership_project_cross_tenant_denied: no project in context denied');
select set_config('request.project_id', :'prj_1', true);
select ok(app.has_lab_permission(:'lab_a', 'projects:read'), 'iam.lab_membership_projects.request_project_id_context');
select ok(not app.has_lab_permission(:'lab_b', 'projects:read', :'prj_1'), 'iam.membership_project_cross_tenant_denied: other tenant denied');
select tests.reset_actor();

select * from tests.assert_cross_tenant_denied('iam.lab_membership_projects', :'lab_a', :'lab_b',
  format('insert into iam.lab_membership_projects (lab_org_id, membership_id, project_id) values (%L, %L, gen_random_uuid())',
         :'lab_a', :'signer_membership'));

select * from finish();
rollback;
