-- labs.workflows and labs.workflow_versions (13 §2.2, §3.12): one active version, only valid versions activate,
-- a DR for activation during pilot or production, immutable after activation, cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(15);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_world(:'lab_a') as w \gset
select (:'w'::jsonb ->> 'project') as prj \gset
insert into labs.workflows (lab_org_id, project_id) values (:'lab_a', :'prj') returning id as wfl \gset
insert into labs.workflow_versions (lab_org_id, workflow_id, version_no, status, graph, sample_rate_bps, rework_cap_rounds, is_valid,
                                    content_sha256, activated_at, activated_by)
values (:'lab_a', :'wfl', 1, 'active', '{"nodes": []}', 10000, 2, true, repeat('e', 64), now(), gen_random_uuid()) returning id as wfv1 \gset

select throws_like(format($$ insert into labs.workflow_versions (lab_org_id, workflow_id, version_no, status, graph, sample_rate_bps, rework_cap_rounds,
                               is_valid, content_sha256, activated_at, activated_by) values (%L, %L, 2, 'active', '{}', 5000, 2, false, repeat('e', 64), now(), gen_random_uuid()) $$,
                          :'lab_a', :'wfl'),
                   '%ck_workflow_versions__activated%', 'labs.c10_workflow_invalid_never_active');
insert into labs.workflow_versions (lab_org_id, workflow_id, version_no, graph, sample_rate_bps, rework_cap_rounds, is_valid, content_sha256)
values (:'lab_a', :'wfl', 2, '{"nodes": []}', 5000, 2, true, repeat('f', 64)) returning id as wfv2 \gset
select throws_like(format($$ update labs.workflow_versions set status = 'active', activated_at = now(), activated_by = gen_random_uuid() where id = %L $$, :'wfv2'),
                   '%uq_workflow_versions__one_active%', 'labs.workflow_versions_one_active');
select throws_like(format($$ update labs.workflow_versions set sample_rate_bps = 2000 where id = %L $$, :'wfv1'),
                   '%LABS.WORKFLOW_IMMUTABLE%', 'labs.workflow_versions_immutable_after_activation');
update labs.workflow_versions set status = 'superseded' where id = :'wfv1';
update labs.projects set phase = 'pilot' where id = :'prj';
select throws_like(format($$ update labs.workflow_versions set status = 'active', activated_at = now(), activated_by = gen_random_uuid() where id = %L $$, :'wfv2'),
                   '%LABS.WORKFLOW_CHANGE_REQUIRES_DR%', 'labs.workflow_versions_change_in_pilot_needs_dr');
select lives_ok(format($$ update labs.workflow_versions set status = 'active', activated_at = now(), activated_by = gen_random_uuid(),
                                decision_record_id = gen_random_uuid() where id = %L $$, :'wfv2'), 'labs.workflow_versions_change_in_pilot_with_dr');
select throws_like(format($$ delete from labs.workflow_versions where id = %L $$, :'wfv1'), '%LABS.WORKFLOW_IMMUTABLE%', 'labs.workflow_versions_never_deleted');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_guest'), :'lab_a');
select is(tests.visible_count('labs.workflow_versions'), 2, 'labs.rls.workflow_versions_tenant_reads');
select tests.reset_actor();
select tests.assert_cross_tenant_denied('labs.workflows', :'lab_a', :'lab_b');
select tests.assert_cross_tenant_denied('labs.workflow_versions', :'lab_a', :'lab_b');

select * from finish();
rollback;
