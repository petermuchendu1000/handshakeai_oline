-- module: platform
-- class: reference
-- forward-fix: helpers are replaced with `create or replace`; parameter and flag rows are insert-or-ignore by key and changed only through SetConfigParameter / SetFeatureFlag (new versions).
--
-- Kernel pieces that 12 and 13 make real (33 §6.2: `app.*` helpers live in platform migrations; 35 R-086):
--   1. app.can_read_standard(standard_id) becomes real now that labs.standards and labs.engagements exist:
--      a lab member with `standards:read` on the Standard's tenant and project (00 §5.3), a practitioner engaged on
--      an engagement governed by the Standard (app.is_engaged_on, 14), or the Standard's assigned Standards Author
--      (app.is_standards_author_for, v2). The brief-pin (15) and Referee-assignment (16) branches of 13 §6.2 are
--      added by those modules with `create or replace` when their tables land.
--      app.is_standards_author_for stays fail-closed: no document defines where a Standards Author assignment is
--      stored (13 v2, E-46), so there is nothing real to read yet.
--   2. Operational parameters with stated defaults from 12 §7 and 13 §10.3 (`platform.config_parameters`).
--      Commitment parameters (C1., C2., C3., C10., C15.) belong to 25's `ops.commitment_parameters` and are not
--      seeded here. Parameters whose value D-08 or Finance has not set are not seeded (no invented values).
--   [decided in build] The six flags of 12 and 13 (vetting.ai_assist, vetting.ai_screening,
--   vetting.screening_conversations, labs.workflow_designer, labs.proctored_engagements, labs.scope_price_band) are
--   not seeded: their documented default is off, platform.get_flag_rules returns no rules for an unseeded key (off),
--   and the platform suite counts every flag row. 26 seeds them when its flag catalogue migration lands.

create or replace function app.can_read_standard(p_standard_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lab uuid;
  v_project uuid;
begin
  if p_standard_id is null then
    return false;
  end if;
  select s.lab_org_id, s.project_id into v_lab, v_project from labs.standards s where s.id = p_standard_id;
  if v_lab is null then
    return false;
  end if;
  if app.has_lab_permission(v_lab, 'standards:read', v_project) then
    return true;
  end if;
  if app.actor_kind() = 'practitioner' then
    if exists (select 1 from labs.engagements e
                where e.standard_id = p_standard_id and e.lab_org_id = v_lab and app.is_engaged_on(e.id)) then
      return true;
    end if;
    return app.is_standards_author_for(p_standard_id);
  end if;
  return false;
end;
$$;
comment on function app.can_read_standard(uuid) is 'Lab standards:read on the Standard''s tenant and project, or a practitioner engaged on an engagement it governs, or its Standards Author (00 §5.3, 13 §6.2, 35 R-086).';

-- ---------------------------------------------------------------------------------------------------------
-- Operational parameters (00 §12.3)
-- ---------------------------------------------------------------------------------------------------------
create function platform._seed_vetting_labs_parameter(p_key text, p_value_type text, p_unit text, p_value jsonb,
                                                      p_description text, p_source text, p_is_public boolean default false)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into platform.config_parameters (key, owner_module, value_type, unit, description, is_public)
  values (p_key, pg_catalog.split_part(p_key, '.', 1), p_value_type, p_unit, p_description, p_is_public)
  on conflict (key) do nothing
  returning id into v_id;
  if v_id is not null then
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, p_value, pg_catalog.now(), 'Build default from ' || p_source, '00000000-0000-0000-0000-000000000000');
  end if;
end;
$$;

select platform._seed_vetting_labs_parameter('vetting.intent_ttl_days', 'int', 'days', '7', 'Application intents are hard-deleted after this many days.', '12 §7');
select platform._seed_vetting_labs_parameter('vetting.qualification_resume_days', 'int', 'days', '7', 'Default resume window of a qualification attempt.', '12 §7', true);
select platform._seed_vetting_labs_parameter('vetting.grader_handover_hours', 'int', 'hours', '48', 'Graded attempts without a result after this long are handed to another grader.', '12 §7');
select platform._seed_vetting_labs_parameter('vetting.ai_summary_collapsed_first_n', 'int', null, '5', 'AI summaries start collapsed for a reviewer''s first N decisions each day (D-47 A/B).', '12 §7');
select platform._seed_vetting_labs_parameter('vetting.information_response_days', 'int', 'days', '14', 'Days an applicant has to answer an information request before reminders escalate.', '12 §7', true);
select platform._seed_vetting_labs_parameter('vetting.reapply_cooloff_days', 'int', 'days', '90', 'Days before a declined applicant may reapply (proposed, D-61; 35 R-166).', '12 §7, Q-7', true);
select platform._seed_vetting_labs_parameter('vetting.bulk_confirm_max', 'int', null, '50', 'Most capacity-waitlist drafts confirmed in one action.', '12 §7');
select platform._seed_vetting_labs_parameter('vetting.application_retention_days', 'int', 'days', '365', 'Reasoning on non-admitted applicants is erased after this many days (provisional pending legal review, 35 R-132, D-08).', '12 §7, 35 R-132', true);
select platform._seed_vetting_labs_parameter('labs.old_version_overlap_days', 'int', 'days', '7', 'Default days between a release''s effective_at and grace_ends_at (proposal, 13 §10.3).', '13 §10.3', true);
select platform._seed_vetting_labs_parameter('labs.sow_draft_business_days', 'int', 'business_days', '2', 'SLA-SOW-DRAFT target (L-02).', '13 §10.3', true);
select platform._seed_vetting_labs_parameter('labs.lead_response_business_days', 'int', 'business_days', '2', 'SLA-LEAD-REPLY target (M-43).', '13 §10.3', true);
select platform._seed_vetting_labs_parameter('labs.signature_reauth_max_age_seconds', 'seconds', 'seconds', '300', 'Re-authentication freshness for signing a SOW (proposal, 13 §10.3; within iam.step_up_max_age_seconds).', '13 §10.3');
select platform._seed_vetting_labs_parameter('labs.listing_new_days', 'int', 'days', '7', 'A listing shows "New" for this many days after posting.', '13 §10.3', true);
select platform._seed_vetting_labs_parameter('labs.listing_closing_soon_days', 'int', 'days', '5', 'A listing shows "Closing soon" this many days before closes_on.', '13 §10.3', true);
select platform._seed_vetting_labs_parameter('labs.closed_listing_redirect_days', 'int', 'days', 'null', 'Days before a closed listing redirects to its field page; null keeps closed listings (D-70).', '13 §10.3, Q-6', true);

drop function platform._seed_vetting_labs_parameter(text, text, text, jsonb, text, text, boolean);
