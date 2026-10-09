-- Module 15 fixtures (33 §6.5 "module fixture helper"). Applied WITHOUT a wrapping transaction, like 000_setup.sql,
-- so the helpers persist for the work test files that follow it in the run (files run in path order).
create extension if not exists pgtap with schema extensions;

-- An active plugin version of a seeded brief type (registry sync stand-in).
create or replace function tests.wrk_type_version(p_code text default 'pairwise', p_version text default '1.0.0')
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  insert into work.brief_type_versions (brief_type_id, version, plugin_sha256, content_schema, config_schema, answer_schema, measures,
                                        question_kinds, artefact_kinds, anchor_kinds, renderer_key, validator_key, release, status)
  select t.id, p_version, encode(sha256(convert_to(p_code || p_version, 'UTF8')), 'hex'), '{"type":"object"}', '{"type":"object"}',
         '{"type":"object"}', '{"choice":"nominal"}', array['preference_choice','free_text'], array['markdown'], array['span'],
         p_code || '@' || split_part(p_version, '.', 1), p_code || '@' || split_part(p_version, '.', 1), 'testrelease', 'active'
    from work.brief_types t where t.code = p_code
  returning id into v_id;
  return v_id;
end;
$$;

-- A published configuration of the version for an engagement (tenant) or a qualification set (platform, null tenant).
create or replace function tests.wrk_config(p_lab uuid, p_btv uuid, p_scope_id uuid default null)
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  insert into work.brief_config_versions (lab_org_id, scope_type, scope_id, brief_type_id, brief_type_version_id, version_no, config,
                                          config_schema_version, config_sha256, estimate_min_seconds, estimate_max_seconds)
  select p_lab, case when p_lab is null then 'qualification' else 'engagement' end, coalesce(p_scope_id, gen_random_uuid()),
         v.brief_type_id, v.id, 1, '{"questions":[{"key":"choice","kind":"preference_choice"}]}', 1, repeat('c', 64), 600, 1200
    from work.brief_type_versions v where v.id = p_btv
  returning id into v_id;
  update work.brief_config_versions
     set status = 'published', change_class = 'initial', published_at = now(), published_by = gen_random_uuid(), effective_at = now()
   where id = v_id;
  return v_id;
end;
$$;

-- An item in the configuration's pool.
create or replace function tests.wrk_item(p_bcv uuid, p_authorings smallint default 1)
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
  v_cfg work.brief_config_versions;
begin
  select * into v_cfg from work.brief_config_versions where id = p_bcv;
  insert into work.items (lab_org_id, pool_type, pool_id, project_id, engagement_id, brief_type_id, brief_config_version_id, content_manifest,
                          content_schema_version, content_sha256, authorings_required)
  values (v_cfg.lab_org_id, case when v_cfg.lab_org_id is null then 'qualification' else 'engagement' end, v_cfg.scope_id,
          case when v_cfg.lab_org_id is not null then gen_random_uuid() end, case when v_cfg.lab_org_id is not null then v_cfg.scope_id end,
          v_cfg.brief_type_id, v_cfg.id, '{"schema":"item-content/1","artefacts":[{"key":"A","kind":"markdown","text":"canary"}]}', 1,
          repeat('f', 64), p_authorings)
  returning id into v_id;
  return v_id;
end;
$$;

-- A reserved brief on the item for the practitioner, pinned to the item's configuration.
create or replace function tests.wrk_brief(p_item uuid, p_practitioner uuid)
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  insert into work.briefs (ref, lab_org_id, item_id, practitioner_id, purpose, engagement_id, placement_id, qualification_attempt_id,
                           brief_type_version_id, brief_config_version_id, standard_version_id, estimate_min_seconds, estimate_max_seconds,
                           rate_minor, rate_unit, currency, cap_seconds, reserved_at, reserved_until, last_activity_at)
  select app.new_ref('BR'), i.lab_org_id, i.id, p_practitioner,
         case when i.lab_org_id is null then 'qualification' else 'production' end, i.engagement_id,
         case when i.lab_org_id is not null then gen_random_uuid() end, case when i.lab_org_id is null then gen_random_uuid() end,
         c.brief_type_version_id, c.id, '0192f2a0-0000-7000-8000-00000000c0e0', c.estimate_min_seconds, c.estimate_max_seconds,
         9500, 'hour', 'USD', 2400, now(), now() + interval '2 hours', now()
    from work.items i join work.brief_config_versions c on c.id = i.brief_config_version_id
   where i.id = p_item
  returning id into v_id;
  return v_id;
end;
$$;

-- OpenBrief: brief in_progress and its round's session counting from tab p_tab; returns the session id.
create or replace function tests.wrk_open(p_brief uuid, p_tab uuid default '0192f2a0-0000-7000-8000-0000000000ab')
returns uuid
language plpgsql
as $$
declare
  v_brief work.briefs;
  v_id uuid;
begin
  select * into v_brief from work.briefs where id = p_brief;
  update work.briefs set status = 'in_progress', first_opened_at = coalesce(first_opened_at, now()),
                         rework_round = case when status = 'rework_requested' then rework_round + 1 else rework_round end
   where id = p_brief;
  insert into work.work_sessions (lab_org_id, practitioner_id, subject_type, subject_id, seq, brief_id, engagement_id, placement_id,
                                  lead_tab_id, opened_at, cap_seconds, estimate_min_seconds, estimate_max_seconds)
  select v_brief.lab_org_id, v_brief.practitioner_id, 'brief', v_brief.id,
         coalesce((select max(seq) from work.work_sessions where subject_type = 'brief' and subject_id = v_brief.id), 0) + 1,
         v_brief.id, v_brief.engagement_id, v_brief.placement_id, p_tab, now(), v_brief.cap_seconds, v_brief.estimate_min_seconds,
         v_brief.estimate_max_seconds
  returning id into v_id;
  perform work.append_work_log_event(jsonb_build_object('session_id', v_id, 'type', 'opened', 'source', 'client', 'tab_id', p_tab,
                                                        'client_event_id', gen_random_uuid()));
  return v_id;
end;
$$;

-- SubmitBrief: stores the submission (payload, `submitted`, session closed) and moves the brief; returns the submission id.
create or replace function tests.wrk_submit(p_brief uuid, p_session uuid, p_answers jsonb default '{"choice":{"choice":"A"}}')
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  v_id := work.insert_submission(jsonb_build_object('brief_id', p_brief, 'idempotency_key', gen_random_uuid(), 'answers', p_answers,
            'answers_sha256', standing.sha256_hex(standing.jcs(p_answers)), 'work_session_id', p_session));
  update work.briefs set status = 'submitted', current_submission_id = v_id, first_submitted_at = coalesce(first_submitted_at, now())
   where id = p_brief;
  return v_id;
end;
$$;

grant execute on all functions in schema tests to public;

select plan(1);
select pass('work.fixtures');
select * from finish();
