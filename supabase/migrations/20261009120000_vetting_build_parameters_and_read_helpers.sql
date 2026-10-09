-- module: vetting
-- class: expand
-- forward-fix: helpers are replaced with `create or replace`; parameter rows are insert-or-ignore by key and changed only through SetConfigParameter (new versions).
--
-- 12 Vetting & Qualification, build support (module build, 9 Oct 2026):
--   1. `vetting.engagement_qualification_links(engagement_id)`: the qualifications an engagement accepts, without
--      tenant ids, for the checklist builder and the public apply card (12 §4.1, §4.2). `qualification_engagements`
--      is staff-only under RLS (12 §6.2), so applicants and anonymous visitors cannot read the links directly.
--   2. Operational parameters the module reads (00 §12.3):
--      - `vetting.step_templates` (12 §4.2 item 2 "step templates come from configuration per step kind"): estimate
--        and paid flag per step kind. Values are the blueprint's stated efforts ([decided in build]; D-01 still open):
--        E-02 profile "about 4 min", E-03 credentials "about 5 min", E-04 availability "about 2 min", E-06 identity
--        "About 3 minutes · Unpaid", E-08 work authorisation "About 2 minutes · Unpaid", E-09 phone "About 1 minute",
--        E-10 background check "About 5 minutes · Paid", E-13 screening "About 20 minutes · Paid". Qualification rows
--        always carry their published version's own estimate; the qualification template is only the row shape.
--        With `C1.unpaid_step_max_seconds` at its documented default (120) the 4-, 5- and 3-minute unpaid steps fail
--        the C1 builder closed, exactly as 12 §1.3 requires until D-01 is decided.
--      - `vetting.second_reviewer_decline_fields` (D-47 default, 12 §7: medicine, law), as field slugs.
-- Commitment parameters (C1., C4., C10., C15.) are 25's and are not seeded here.

create or replace function vetting.engagement_qualification_links(p_engagement_id uuid)
returns table (qualification_id uuid, accepted_band_code text)
language sql
stable
security definer
set search_path = ''
as $$
  select qe.qualification_id, qe.accepted_band_code
    from vetting.qualification_engagements qe
   where qe.engagement_id = p_engagement_id and qe.unlinked_at is null;
$$;
comment on function vetting.engagement_qualification_links(uuid) is
  'Qualifications an engagement accepts and their minimum band (12 §4.1, E-01, E-05); no tenant data.';

create function platform._seed_vetting_build_parameter(p_key text, p_value_type text, p_unit text, p_value jsonb, p_description text, p_source text, p_is_public boolean default false)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into platform.config_parameters (key, owner_module, value_type, unit, description, is_public)
  values (p_key, 'vetting', p_value_type, p_unit, p_description, p_is_public)
  on conflict (key) do nothing
  returning id into v_id;
  if v_id is not null then
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, p_value, pg_catalog.now(), 'Build default from ' || p_source, '00000000-0000-0000-0000-000000000000');
  end if;
end;
$$;

select platform._seed_vetting_build_parameter('vetting.step_templates', 'json', null, jsonb_build_object(
  'profile',                jsonb_build_object('group_key', 'profile',       'position', 0, 'estimate_min_seconds', 240,  'estimate_max_seconds', 240,  'is_paid', false),
  'credentials',            jsonb_build_object('group_key', 'profile',       'position', 1, 'estimate_min_seconds', 300,  'estimate_max_seconds', 300,  'is_paid', false),
  'availability',           jsonb_build_object('group_key', 'profile',       'position', 2, 'estimate_min_seconds', 120,  'estimate_max_seconds', 120,  'is_paid', false),
  'identity',               jsonb_build_object('group_key', 'verification',  'position', 0, 'estimate_min_seconds', 180,  'estimate_max_seconds', 180,  'is_paid', false),
  'work_authorisation',     jsonb_build_object('group_key', 'verification',  'position', 1, 'estimate_min_seconds', 120,  'estimate_max_seconds', 120,  'is_paid', false),
  'phone',                  jsonb_build_object('group_key', 'verification',  'position', 2, 'estimate_min_seconds', 60,   'estimate_max_seconds', 60,   'is_paid', false),
  'background_check',       jsonb_build_object('group_key', 'verification',  'position', 3, 'estimate_min_seconds', 300,  'estimate_max_seconds', 300,  'is_paid', true),
  'qualification',          jsonb_build_object('group_key', 'qualification', 'position', 0, 'estimate_min_seconds', 1200, 'estimate_max_seconds', 1200, 'is_paid', true),
  'screening_conversation', jsonb_build_object('group_key', 'qualification', 'position', 1, 'estimate_min_seconds', 1200, 'estimate_max_seconds', 1200, 'is_paid', true),
  'decision',               jsonb_build_object('group_key', 'decision',      'position', 0, 'estimate_min_seconds', 1,    'estimate_max_seconds', 1,    'is_paid', false)),
  'Estimate and paid flag per checklist step kind (12 §4.2; blueprint E-02–E-13 stated efforts; D-01 open).', 'blueprint E-02–E-13, 12 §4.2', true);

select platform._seed_vetting_build_parameter('vetting.second_reviewer_decline_fields', 'json', null, '["medicine", "law"]'::jsonb,
  'Field slugs (or taxonomy parents) whose declines need a second reviewer (D-47).', '12 §7, D-47');

drop function platform._seed_vetting_build_parameter(text, text, text, jsonb, text, text, boolean);

select platform.apply_schema_ownership('vetting');
revoke all on function vetting.engagement_qualification_links(uuid) from public;
grant execute on function vetting.engagement_qualification_links(uuid) to anon, authenticated, app_system, writer_vetting;
