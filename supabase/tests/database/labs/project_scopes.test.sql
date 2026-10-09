-- labs.project_scopes and labs.project_scope_steps (13 §2.2, §3.3, §6.2): tenant reads with projects:read
-- (project-scoped), staff reads, per-step uniqueness, cross-tenant denial for both tables.
begin;
\ir _fixtures.psql
select plan(16);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_org(:'lab_a');
select tests.labs_org(:'lab_b');
select tests.labs_project(:'lab_a') as prj \gset
select tests.make_staff(array['delivery_lead']) as dl \gset
select tests.make_staff(array['comms_editor']) as other_staff \gset
select tests.make_practitioner() as prc \gset

insert into labs.project_scopes (lab_org_id, project_id) values (:'lab_a', :'prj') returning id as scp \gset
insert into labs.project_scope_steps (lab_org_id, scope_id, step_key) values (:'lab_a', :'scp', 'objective'), (:'lab_a', :'scp', 'brief_types');

select throws_like(format($$ insert into labs.project_scope_steps (lab_org_id, scope_id, step_key) values (%L, %L, 'objective') $$, :'lab_a', :'scp'),
                   '%uq_project_scope_steps__scope_step%', 'labs.project_scope_steps_one_row_per_step');
select throws_like(format($$ insert into labs.project_scope_steps (lab_org_id, scope_id, step_key) values (%L, %L, 'quality_targets') $$, :'lab_b', :'scp'),
                   '%fk_project_scope_steps__scope%', 'labs.c16_cross_tenant_denial_project_scope_steps (composite key)');
select throws_like(format($$ update labs.project_scopes set status = 'submitted' where id = %L $$, :'scp'),
                   '%ck_project_scopes__submitted%', 'labs.project_scopes_submitted_needs_submitted_at');

select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is(tests.visible_count('labs.project_scopes'), 1, 'labs.rls.project_scopes_tenant_reads');
select is(tests.visible_count('labs.project_scope_steps'), 2, 'labs.rls.project_scope_steps_tenant_reads');
select tests.act_as_staff(:'dl');
select is(tests.visible_count('labs.project_scope_steps'), 2, 'labs.rls.project_scope_steps_staff_reads');
select tests.act_as_staff(:'other_staff');
select is(tests.visible_count('labs.project_scopes'), 0, 'labs.rls.project_scopes_staff_without_grant_denied');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('labs.project_scope_steps'), 0, 'labs.rls.project_scope_steps_practitioner_denied');
select tests.reset_actor();
select tests.assert_cross_tenant_denied('labs.project_scopes', :'lab_a', :'lab_b');
select tests.assert_cross_tenant_denied('labs.project_scope_steps', :'lab_a', :'lab_b');

select * from finish();
rollback;
