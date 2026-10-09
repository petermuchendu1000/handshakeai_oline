-- module: vetting
-- class: expand
-- forward-fix: the view is replaced with `create or replace view` keeping its columns, options and grants.
--
-- vetting.current_brief_grades_v picked the current grade per (attempt, brief) by `recorded_at desc, id desc`. A
-- superseding grade written in the same transaction (or the same millisecond) as the grade it supersedes has the same
-- recorded_at, and app.uuid_v7 is random below the millisecond, so the view returned either row at random (the
-- intermittent failure of vetting.current_brief_grades_v_latest_per_brief). The current grade is the one no other grade
-- supersedes (12 §2.2 supersedes_id), as vetting.current_results_v already does for results; recorded_at and id only
-- break ties between rows that are both unsuperseded.

create or replace view vetting.current_brief_grades_v with (security_invoker = true, security_barrier = true) as
  select distinct on (g.attempt_id, g.brief_id)
         g.id, g.attempt_id, g.brief_id, g.submission_id, g.review_id, g.status, g.criterion_bands, g.referee_id,
         g.supersedes_id, g.recorded_at
    from vetting.qualification_brief_grades g
   order by g.attempt_id, g.brief_id,
            (exists (select 1 from vetting.qualification_brief_grades s where s.supersedes_id = g.id)),
            g.recorded_at desc, g.id desc;

select platform.apply_schema_ownership('vetting');
