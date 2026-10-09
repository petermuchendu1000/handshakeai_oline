-- labs.project_phase_changes (13 §2.2): append-only history; labs.phase_change_dr_required (L13); cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(11);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_org(:'lab_a');
select tests.labs_org(:'lab_b');
select tests.labs_project(:'lab_a') as prj \gset

insert into labs.project_phase_changes (lab_org_id, project_id, change_kind, from_phase, to_phase, cause, actor_kind)
values (:'lab_a', :'prj', 'phase', 'scoping', 'contracting', 'sow_sent', 'system');
select throws_like(format($$ insert into labs.project_phase_changes (lab_org_id, project_id, change_kind, from_phase, to_phase, cause, actor_kind)
                             values (%L, %L, 'phase', 'production', 'winding_down', 'command', 'staff') $$, :'lab_a', :'prj'),
                   '%ck_project_phase_changes__dr_required%', 'labs.phase_change_dr_required (winding_down without DR)');
select throws_like(format($$ insert into labs.project_phase_changes (lab_org_id, project_id, change_kind, cause, actor_kind)
                             values (%L, %L, 'pause', 'command', 'lab_member') $$, :'lab_a', :'prj'),
                   '%ck_project_phase_changes__dr_required%', 'labs.phase_change_dr_required (pause without DR)');
select lives_ok(format($$ insert into labs.project_phase_changes (lab_org_id, project_id, change_kind, from_phase, to_phase, cause, actor_kind,
                                                                  reason_code, decision_record_id)
                         values (%L, %L, 'phase', 'winding_down', 'complete', 'command', 'staff', 'ENG-END/project_complete', gen_random_uuid()) $$,
                       :'lab_a', :'prj'), 'labs.phase_change_dr_required (complete with DR)');

select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_engineer'), :'lab_a');
select is(tests.visible_count('labs.project_phase_changes'), 2, 'labs.rls.project_phase_changes_tenant_reads');
select tests.reset_actor();
select tests.assert_append_only('labs.project_phase_changes');
select tests.assert_cross_tenant_denied('labs.project_phase_changes', :'lab_a', :'lab_b');

select * from finish();
rollback;
