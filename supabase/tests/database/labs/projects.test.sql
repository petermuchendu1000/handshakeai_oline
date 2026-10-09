-- labs.projects (13 §2.2, §3.4, §3.5, §6.2): labs.project_phase_transitions_exhaustive (L13), the pause decide-by
-- control (L15, the database part of labs.c2_pause_deadline_alert_fires), tenant and staff reads, cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(15);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_org(:'lab_a');
select tests.labs_org(:'lab_b');
select tests.labs_project(:'lab_a') as prj \gset
select tests.labs_project(:'lab_b') as prj_b \gset
select tests.make_staff(array['delivery_lead']) as dl \gset
select tests.make_practitioner() as prc \gset

-- Every allowed transition passes, every other one raises (13 §3.4).
create temporary table _phases (phase text);
insert into _phases values ('scoping'),('contracting'),('panel_forming'),('pilot'),('production'),('winding_down'),('complete');
create function pg_temp.check_matrix() returns text[] language plpgsql as $$
declare
  v_from text; v_to text; v_ok boolean; v_bad text[] := '{}'; v_id uuid;
  v_allowed text[] := array['scoping>contracting','contracting>panel_forming','panel_forming>pilot','panel_forming>production',
                            'pilot>production','pilot>winding_down','production>winding_down','panel_forming>winding_down',
                            'winding_down>complete'];
  v_path jsonb := '{"scoping":[],"contracting":["contracting"],"panel_forming":["contracting","panel_forming"],
                    "pilot":["contracting","panel_forming","pilot"],"production":["contracting","panel_forming","production"],
                    "winding_down":["contracting","panel_forming","winding_down"],
                    "complete":["contracting","panel_forming","winding_down","complete"]}';
  v_step text;
begin
  for v_from in select phase from _phases loop
    for v_to in select phase from _phases where phase <> v_from loop
      v_id := tests.labs_project((select lab_org_id from labs.projects limit 1));
      for v_step in select jsonb_array_elements_text(v_path -> v_from) loop
        update labs.projects set phase = v_step where id = v_id;
      end loop;
      v_ok := not tests.raises(format('update labs.projects set phase = %L where id = %L', v_to, v_id));
      if v_ok <> ((v_from || '>' || v_to) = any (v_allowed)) then
        v_bad := v_bad || (v_from || '>' || v_to);
      end if;
    end loop;
  end loop;
  return v_bad;
end $$;
select is(pg_temp.check_matrix(), '{}'::text[], 'labs.project_phase_transitions_exhaustive');
select throws_like($$ insert into labs.projects (lab_org_id, name, code_name, origin, phase, security_tier, data_region, content_retention_days, time_zone)
                      select lab_org_id, 'x', 'canary-direct-production', 'internal', 'production', 'standard', 'eu-west-1', 30, 'UTC' from labs.projects limit 1 $$,
                   '%LABS.PHASE_TRANSITION_INVALID%', 'labs.project_phase_transitions_exhaustive (starts in scoping)');
select throws_like(format($$ delete from labs.projects where id = %L $$, :'prj'), '%LABS.PHASE_TRANSITION_INVALID%', 'labs.projects_never_deleted');
select throws_like(format($$ update labs.projects set lab_org_id = %L where id = %L $$, :'lab_b', :'prj'), '%', 'labs.projects_tenant_never_changes');

-- L15: a pause always has a reason and a decide-by date, only in panel_forming, pilot or production.
select tests.labs_signed_sow(:'lab_a', :'prj');
select throws_like(format($$ update labs.projects set is_paused = true, paused_at = now(), pause_reason = 'client_request' where id = %L $$, :'prj'),
                   '%ck_projects__pause_decide_by%', 'labs.c2_pause_deadline_alert_fires (pause without decide-by rejected)');
select lives_ok(format($$ update labs.projects set is_paused = true, paused_at = now(), pause_reason = 'client_request',
                                pause_decide_by_at = now() + interval '14 days' where id = %L $$, :'prj'),
                'labs.c2_pause_deadline_alert_fires (pause with decide-by accepted)');
select throws_like(format($$ update labs.projects set is_paused = true, paused_at = now(), pause_reason = 'client_request',
                                   pause_decide_by_at = now() + interval '1 day' where id = %L $$, :'prj_b'),
                   '%ck_projects__pause_decide_by%', 'labs.projects_pause_only_in_working_phases');

select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is(tests.visible_count('labs.projects', format('id = %L', :'prj')), 1, 'labs.rls.projects_tenant_reads');
select tests.act_as_staff(:'dl');
select ok(tests.visible_count('labs.projects') >= 2, 'labs.rls.projects_staff_with_grant_reads');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('labs.projects'), 0, 'labs.rls.projects_practitioner_denied');
select tests.act_as_system();
select ok(tests.visible_count('labs.projects') >= 2, 'labs.rls.projects_system_reads');
select tests.reset_actor();
select tests.assert_cross_tenant_denied('labs.projects', :'lab_a', :'lab_b');

select * from finish();
rollback;
