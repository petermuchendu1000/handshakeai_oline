-- module: work
-- class: expand
-- forward-fix: the helper is replaced with `create or replace function` by a later work migration.
--
-- work.review_brief_facts (15 §5.2 GetSubmissionForReview, W-05, E-27; 37 §3 "a narrow security definer read
-- helper instead of widening a policy"). A Referee holds no policy on work.briefs or work.brief_config_versions
-- (labs and Referees never read the brief row, which carries practitioner_id and time). The helper returns only the
-- facts the review workspace renders (brief reference, item, renderer, type code, the pinned configuration) and only
-- to the submission's author or an assigned Referee (app.can_review_submission, 35 R-086). It never returns
-- practitioner_id or any time column (X10, D-07, C20).

create function work.review_brief_facts(p_submission_id uuid)
returns table (ref text, item_id uuid, renderer_key text, code text, config jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select b.ref, b.item_id, v.renderer_key, t.code, c.config
    from work.submissions s
    join work.briefs b on b.id = s.brief_id
    join work.brief_config_versions c on c.id = s.brief_config_version_id
    join work.brief_type_versions v on v.id = s.brief_type_version_id
    join work.brief_types t on t.id = v.brief_type_id
   where s.id = p_submission_id
     and (s.practitioner_id = (select app.practitioner_id()) or (select app.can_review_submission(s.id)));
$$;
comment on function work.review_brief_facts(uuid) is 'Brief facts of a submission for its author or an assigned Referee (W-05; 15 §5.2): no practitioner_id, no time.';

-- Forced RLS applies to the owner too: named helper policies for work_owner on exactly the rows' tables it reads.
create policy briefs__select__helper on work.briefs for select to work_owner using (true);
create policy submissions__select__helper on work.submissions for select to work_owner using (true);
create policy brief_config_versions__select__helper on work.brief_config_versions for select to work_owner using (true);
create policy brief_type_versions__select__helper on work.brief_type_versions for select to work_owner using (true);
create policy brief_types__select__helper on work.brief_types for select to work_owner using (true);
grant select on work.briefs, work.submissions, work.brief_config_versions, work.brief_type_versions, work.brief_types to work_owner;

-- [decided in build] Ownership is set explicitly instead of platform.apply_schema_ownership('work'): that function would
-- also try to hand work.lab_submission_v (owned by work_lab_reader, which the migrating role holds with SET but not
-- INHERIT) to work_owner and fail with "must be owner". Reported: apply_schema_ownership should skip a schema's
-- documented lab-scoped definer view (00 §6). Nothing else in work is created here.
alter function work.review_brief_facts(uuid) owner to work_owner;

revoke all on function work.review_brief_facts(uuid) from public;
grant execute on function work.review_brief_facts(uuid) to authenticated, app_system;
