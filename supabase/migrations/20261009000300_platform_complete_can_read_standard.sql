-- module: platform
-- class: reference
-- forward-fix: helpers are replaced with `create or replace`; helper read policies are added, never widened.
--
-- app.can_read_standard (00 §5.3, 13 §6.2, 35 R-086) gains the two branches 20261008420100 left to 15 and 16:
--   * brief pin (15): the practitioner holds a brief in an active state pinned to a version of the Standard
--     (work.briefs.standard_version_id -> labs.standard_versions.standard_id). Active states are exactly those of
--     app.has_active_brief_on (reserved, in_progress, set_aside, rework_requested, submitted, in_review).
--   * Referee assignment (16): the practitioner has an active quality.referee_assignments row on the Standard's
--     project in the Standard's tenant.
-- The Standards Author branch stays app.is_standards_author_for (fail-closed, v2).
-- The helper is owned by platform_owner (no RLS bypass), so it gets read policies on the two tables it now reads.

grant select on labs.standard_versions to platform_owner;
create policy standard_versions__select__kernel on labs.standard_versions for select to platform_owner using (true);
grant select on quality.referee_assignments to platform_owner;
create policy referee_assignments__select__helper on quality.referee_assignments for select to platform_owner using (true);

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
  v_practitioner uuid;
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
    v_practitioner := app.practitioner_id();
    if v_practitioner is null then
      return false;
    end if;
    -- 14: engaged on an engagement the Standard governs.
    if exists (select 1 from labs.engagements e
                where e.standard_id = p_standard_id and e.lab_org_id = v_lab and app.is_engaged_on(e.id)) then
      return true;
    end if;
    -- 15: holds an active brief pinned to one of the Standard's versions.
    if exists (select 1 from work.briefs b
                 join labs.standard_versions v on v.id = b.standard_version_id
                where v.standard_id = p_standard_id
                  and b.practitioner_id = v_practitioner
                  and b.status in ('reserved','in_progress','set_aside','rework_requested','submitted','in_review')) then
      return true;
    end if;
    -- 16: assigned Referee on the Standard's project.
    if exists (select 1 from quality.referee_assignments ra
                where ra.lab_org_id = v_lab and ra.project_id = v_project
                  and ra.practitioner_id = v_practitioner and ra.status = 'active') then
      return true;
    end if;
    return app.is_standards_author_for(p_standard_id);
  end if;
  return false;
end;
$$;
comment on function app.can_read_standard(uuid) is 'Lab standards:read on the Standard''s tenant and project, or a practitioner engaged on an engagement it governs (14), holding an active brief pinned to one of its versions (15), assigned as Referee on its project (16), or its Standards Author (v2) (00 §5.3, 13 §6.2, 35 R-086).';
alter function app.can_read_standard(uuid) owner to platform_owner;
select platform.grant_helper_execute('app.can_read_standard(uuid)'::regprocedure);

select platform.apply_schema_ownership('app');
