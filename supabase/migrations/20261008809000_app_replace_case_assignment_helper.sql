-- module: app
-- class: expand
-- forward-fix: create or replace the helper in a later app migration.
--
-- 18 §6.2 and 35 R-086: `app.is_assigned_to_case(subject_type, subject_id)` replaces the fail-closed stub of
-- 20261008100000 now that 18's account reviews and appeals, 25's cases and 17's pay queries exist. It answers
-- whether the caller is assigned to a live case on the subject, and never when the caller is in the case's
-- conflict exclusions (18 §4.13, 35 R-085). Used by 17's case-scoped pay reads (`app.pay_staff_case`) and 25's
-- appeal-reviewer case read.
--
-- Build decision (reported): "assigned" means: the assigned reviewer of an appeal that is not decided or withdrawn;
-- the assigned investigator of a 25 case that is not closed; the assignee of a pay query that is not resolved or
-- withdrawn. An account review has no assignee column in 18, so the caller is assigned to it through its live
-- appeal or its linked 25 case. Subject type `practitioner` is any of these on that practitioner.

create or replace function app.is_assigned_to_case(p_subject_type text, p_subject_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select app.uid() as uid)
  select coalesce(case p_subject_type
    when 'appeal' then exists (
      select 1 from standing.appeals a, me
       where a.id = p_subject_id and a.assigned_reviewer_user_id = me.uid and a.status not in ('decided','withdrawn')
         and not app.user_excluded_from_case('appeal', a.id, me.uid)
         and not app.user_excluded_from_case('account_review', a.account_review_id, me.uid))
    when 'account_review' then (
      not app.user_excluded_from_case('account_review', p_subject_id, (select uid from me))
      and (exists (select 1 from standing.appeals a, me
                    where a.account_review_id = p_subject_id and a.assigned_reviewer_user_id = me.uid
                      and a.status not in ('decided','withdrawn')
                      and not app.user_excluded_from_case('appeal', a.id, me.uid))
           or exists (select 1 from ops.ts_cases c, me
                       where c.account_review_id = p_subject_id and c.assigned_investigator_id = me.uid and c.stage <> 'closed'
                         and not app.user_excluded_from_case('ts_case', c.id, me.uid))))
    when 'ts_case' then exists (
      select 1 from ops.ts_cases c, me
       where c.id = p_subject_id and c.assigned_investigator_id = me.uid and c.stage <> 'closed'
         and not app.user_excluded_from_case('ts_case', c.id, me.uid))
    when 'pay_dispute' then exists (
      select 1 from pay.pay_disputes d, me
       where d.id = p_subject_id and d.assigned_to = me.uid and d.status not in ('resolved','withdrawn'))
    when 'practitioner' then (
      exists (select 1 from standing.appeals a, me
               where a.practitioner_id = p_subject_id and a.assigned_reviewer_user_id = me.uid
                 and a.status not in ('decided','withdrawn')
                 and not app.user_excluded_from_case('appeal', a.id, me.uid)
                 and not app.user_excluded_from_case('account_review', a.account_review_id, me.uid))
      or exists (select 1 from ops.ts_cases c, me
                  where c.subject_practitioner_id = p_subject_id and c.assigned_investigator_id = me.uid and c.stage <> 'closed'
                    and not app.user_excluded_from_case('ts_case', c.id, me.uid))
      or exists (select 1 from pay.pay_disputes d, me
                  where d.practitioner_id = p_subject_id and d.assigned_to = me.uid and d.status not in ('resolved','withdrawn')))
    else false
  end, false)
$$;
comment on function app.is_assigned_to_case(text, uuid) is 'Caller is assigned to a live appeal, 25 case or pay query on the subject and not conflict-excluded (18 §6.2, 35 R-085, R-086).';
alter function app.is_assigned_to_case(text, uuid) owner to platform_owner;
revoke all on function app.is_assigned_to_case(text, uuid) from public;
select platform.grant_helper_execute('app.is_assigned_to_case(text, uuid)'::regprocedure);
