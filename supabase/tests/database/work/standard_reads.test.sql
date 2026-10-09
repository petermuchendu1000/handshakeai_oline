-- app.can_read_standard (00 §5.3, 13 §6.2, 35 R-086): the brief-pin (15) and Referee-assignment (16) branches added by
-- 20261009000300, next to the lab and engagement branches of 20261008420100.
--   platform.can_read_standard.brief_pin, platform.can_read_standard.referee_assignment, and their denials.
begin;
\ir ../labs/_fixtures.psql
select plan(9);

select tests.make_tenant('A') as lab_a \gset
select tests.labs_world(:'lab_a') as w \gset
select (:'w'::jsonb ->> 'standard') as stn, (:'w'::jsonb ->> 'version') as v1, (:'w'::jsonb ->> 'project') as prj \gset
select tests.labs_standard(:'lab_a', :'prj') as stn_other \gset
select tests.labs_standard_version(:'lab_a', :'stn_other') as v_other \gset
select tests.make_practitioner() as pinned \gset
select tests.make_practitioner() as pinned_other \gset
select tests.make_practitioner() as stranger \gset
select tests.make_practitioner('referee') as referee \gset
select tests.make_practitioner('referee') as referee_elsewhere \gset

-- Briefs pinned to a version (fixture: tests.wrk_brief with an explicit standard version).
create function pg_temp.pinned_brief(p_item uuid, p_practitioner uuid, p_version uuid) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into work.briefs (ref, lab_org_id, item_id, practitioner_id, purpose, engagement_id, placement_id, brief_type_version_id,
                           brief_config_version_id, standard_version_id, estimate_min_seconds, estimate_max_seconds, rate_minor, rate_unit,
                           currency, cap_seconds, reserved_at, reserved_until, last_activity_at)
  select app.new_ref('BR'), i.lab_org_id, i.id, p_practitioner, 'production', i.engagement_id, gen_random_uuid(), c.brief_type_version_id,
         c.id, p_version, c.estimate_min_seconds, c.estimate_max_seconds, 9500, 'hour', 'USD', 2400, now(), now() + interval '2 hours', now()
    from work.items i join work.brief_config_versions c on c.id = i.brief_config_version_id
   where i.id = p_item
  returning id into v_id;
  return v_id;
end $$;
select tests.wrk_type_version('pairwise') as btv \gset
select tests.wrk_config(:'lab_a', :'btv') as bcv \gset
select pg_temp.pinned_brief(tests.wrk_item(:'bcv'), :'pinned', :'v1') as brf \gset
select pg_temp.pinned_brief(tests.wrk_item(:'bcv'), :'pinned_other', :'v_other') as brf_other \gset

-- Referees: active assignment on the Standard's project, and one on another project of the tenant.
create function pg_temp.assign(p_prc uuid, p_project uuid) returns uuid language plpgsql as $$
declare v_field uuid := gen_random_uuid(); v_q uuid; v_id uuid;
begin
  insert into quality.referee_qualifications (practitioner_id, field_id, level_source, basis)
  values (p_prc, v_field, 'referee', '{}') returning id into v_q;
  update quality.referee_qualifications set status = 'active', qualified_at = now(), decision_record_id = gen_random_uuid() where id = v_q;
  insert into quality.referee_assignments (lab_org_id, project_id, referee_qualification_id, practitioner_id, field_id,
                                           approved_by_user_id, started_at)
  values (current_setting('t.lab_a')::uuid, p_project, v_q, p_prc, v_field, gen_random_uuid(), now()) returning id into v_id;
  return v_id;
end $$;
select set_config('t.lab_a', :'lab_a', true);
select pg_temp.assign(:'referee', :'prj') as rfa \gset
select pg_temp.assign(:'referee_elsewhere', gen_random_uuid()) as rfa_elsewhere \gset

select tests.act_as_practitioner(:'stranger');
select is(app.can_read_standard(:'stn'), false, 'platform.can_read_standard: a practitioner with no engagement, brief or assignment is denied');
select tests.act_as_practitioner(:'pinned');
select is(app.can_read_standard(:'stn'), true, 'platform.can_read_standard.brief_pin: an active brief pinned to a version opens its Standard (15)');
select is(app.can_read_standard(:'stn_other'), false, 'platform.can_read_standard.brief_pin: only the Standard the brief is pinned to');
select tests.act_as_practitioner(:'pinned_other');
select is(app.can_read_standard(:'stn'), false, 'platform.can_read_standard.brief_pin: a brief pinned to another Standard opens nothing here');
select tests.act_as_practitioner(:'referee');
select is(app.can_read_standard(:'stn'), true, 'platform.can_read_standard.referee_assignment: an active Referee on the project reads its Standard (16)');
select tests.act_as_practitioner(:'referee_elsewhere');
select is(app.can_read_standard(:'stn'), false, 'platform.can_read_standard.referee_assignment: an assignment on another project opens nothing');
select tests.reset_actor();
update quality.referee_assignments set status = 'ended', ended_at = now(), end_reason = 'project_complete' where id = :'rfa';
select tests.act_as_practitioner(:'referee');
select is(app.can_read_standard(:'stn'), false, 'platform.can_read_standard.referee_assignment: an ended assignment no longer reads the Standard');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is(app.can_read_standard(:'stn'), false, 'platform.can_read_standard: a lab member without standards:read is denied');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is(app.can_read_standard(:'stn'), true, 'platform.can_read_standard: a lab member with standards:read on the tenant reads it');

select * from finish();
rollback;
