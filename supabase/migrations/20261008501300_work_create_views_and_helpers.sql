-- module: work
-- class: expand
-- forward-fix: views and helpers are replaced with `create or replace` in a later work migration; work.lab_submission_v keeps its owner work_lab_reader (a later work migration that calls platform.apply_schema_ownership('work') must re-assign it, see the end of this file).
--
-- Module 15, part 4 of 4: reporting views (34 §6.3, 35 R-008), the RLS helper app.has_active_brief_on that
-- work.briefs now makes real (00 §5.3, 15 §6.2), and the lab-facing read model work.lab_submission_v, the one
-- documented lab-scoped definer view (00 §6, 30 §4.4 item 8, integration round 2 B5, 15 §6.2 and Q-C9). Its five
-- conditions, all met here:
--   (1) explicit lab-scoping predicate inside the view: s.lab_org_id plus
--       (select app.has_lab_permission(s.lab_org_id, 'content:read'));
--   (2) owned by the dedicated non-login role work_lab_reader, which has select and a
--       `<table>__select__lab_reader` policy on exactly the base tables it reads (work.submissions, work.briefs;
--       11 grants profile.lab_pseudonyms_v and its base-table policy to the same role, 11 §2.2) and owns nothing else;
--   (3) select granted to authenticated only;
--   (4) listed in the CI allowlist views.definer_allowlist (supabase/tests/database/_catalogue/storage_and_views.test.sql,
--       platform.catalogue.views_definer_allowlist, already lists exactly this view);
--   (5) pgTAP test work.lab_submission_v_denies_other_tenants plus the no-identifier contract test
--       work.c20_lab_views_no_time (supabase/tests/database/work/lab_submission_v.test.sql).

-- ---------------------------------------------------------------------------------------------------------
-- RLS helper app.has_active_brief_on (00 §5.3, 15 §6.2): the practitioner holds a brief on the item in an
-- active state, or reviews one of its submissions as an assigned Referee (app.can_review_submission, 16).
-- ---------------------------------------------------------------------------------------------------------
grant select on work.briefs, work.submissions to platform_owner;
create policy briefs__select__kernel on work.briefs for select to platform_owner using (true);
create policy submissions__select__kernel on work.submissions for select to platform_owner using (true);

create or replace function app.has_active_brief_on(p_item_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_item_id is not null and (
    exists (select 1 from work.briefs b
             where b.item_id = p_item_id
               and b.practitioner_id = app.practitioner_id()
               and b.status in ('reserved','in_progress','set_aside','rework_requested','submitted','in_review'))
    or exists (select 1 from work.submissions s2
                join work.briefs b2 on b2.id = s2.brief_id
               where b2.item_id = p_item_id and app.can_review_submission(s2.id)));
$$;
comment on function app.has_active_brief_on(uuid) is 'The practitioner holds an active brief on the item, or reviews it as an assigned Referee (00 §5.3; 15 §6.2).';
alter function app.has_active_brief_on(uuid) owner to platform_owner;
select platform.grant_helper_execute('app.has_active_brief_on(uuid)'::regprocedure);

-- ---------------------------------------------------------------------------------------------------------
-- Reporting views (34 §6.3): security invoker, app_system only (practitioner_id allowed, never lab roles).
-- ---------------------------------------------------------------------------------------------------------
create view work.rv_work_sessions with (security_invoker = true, security_barrier = true) as
  select w.id as work_session_id, w.practitioner_id, w.subject_type, w.review_kind, w.engagement_id, w.lab_org_id,
         b.purpose, w.logged_seconds, w.added_seconds, w.outage_credit_seconds, w.estimate_min_seconds,
         w.estimate_max_seconds, w.close_reason, w.opened_at, w.closed_at
    from work.work_sessions w
    left join work.briefs b on b.id = w.brief_id;
comment on view work.rv_work_sessions is 'Row grain: work session (LG-QUAL-PAID, LG-EST-ACT; 34 §6.3).';

create view work.rv_brief_reservations with (security_invoker = true, security_barrier = true) as
  select b.id as brief_id, b.practitioner_id, b.engagement_id, b.lab_org_id, b.purpose, b.reserved_at, b.first_opened_at,
         b.returned_at, b.return_cause, b.status
    from work.briefs b;
comment on view work.rv_brief_reservations is 'Row grain: reservation (LG-OFFERED numerator; 34 §6.3).';

revoke all on work.rv_work_sessions, work.rv_brief_reservations from public, anon, authenticated;
grant select on work.rv_work_sessions, work.rv_brief_reservations to app_system;

-- ---------------------------------------------------------------------------------------------------------
-- work.lab_submission_v: lab-scoped definer view (pseudonyms, no practitioner_id, no time; X10, D-07, C20)
-- ---------------------------------------------------------------------------------------------------------
do $role$
begin
  if not exists (select 1 from pg_roles where rolname = 'work_lab_reader') then
    create role work_lab_reader nologin noinherit nobypassrls;
  end if;
end
$role$;
comment on role work_lab_reader is 'Owner of work.lab_submission_v only (00 §6 lab-scoped definer view). Non-login; select and a lab_reader policy on exactly work.submissions, work.briefs and 11''s profile.lab_pseudonyms_v.';
grant work_lab_reader to postgres with inherit false, set true;
grant work_lab_reader to migrator with inherit false, set true;
grant usage on schema work to work_lab_reader;

grant select on work.submissions, work.briefs to work_lab_reader;
create policy submissions__select__lab_reader on work.submissions for select to work_lab_reader using (true);
create policy briefs__select__lab_reader on work.briefs for select to work_lab_reader using (true);

-- 11 publishes profile.lab_pseudonyms_v (35 R-070) and grants it to work_lab_reader (11 §2.2). Until that view
-- exists in the database, the read model is created without the pseudonym (null), which exposes no
-- identifier; the first work migration after 11's view lands recreates it with the join below.
do $view$
begin
  if to_regclass('profile.lab_pseudonyms_v') is not null then
    execute $v$
      create view work.lab_submission_v with (security_barrier = true, security_invoker = false) as
        select s.id as submission_id, s.lab_org_id, b.item_id, b.ref as brief_ref, s.revision_no, s.submitted_at,
               s.standard_version_id, s.clause_citation_ids, s.attested_at is not null as attested,
               p.code as pseudonym
          from work.submissions s
          join work.briefs b on b.id = s.brief_id
          left join profile.lab_pseudonyms_v p on p.practitioner_id = b.practitioner_id and p.lab_org_id = s.lab_org_id
         where s.lab_org_id is not null
           and (select app.has_lab_permission(s.lab_org_id, 'content:read'))
    $v$;
  else
    execute $v$
      create view work.lab_submission_v with (security_barrier = true, security_invoker = false) as
        select s.id as submission_id, s.lab_org_id, b.item_id, b.ref as brief_ref, s.revision_no, s.submitted_at,
               s.standard_version_id, s.clause_citation_ids, s.attested_at is not null as attested,
               null::text as pseudonym
          from work.submissions s
          join work.briefs b on b.id = s.brief_id
         where s.lab_org_id is not null
           and (select app.has_lab_permission(s.lab_org_id, 'content:read'))
    $v$;
  end if;
end
$view$;
comment on view work.lab_submission_v is 'Lab-facing submission read model (15 §6.2, L-13): pseudonym, no practitioner_id, no time. The one lab-scoped definer view (00 §6, 30 §4.4 item 8; CI allowlist views.definer_allowlist).';

select platform.apply_schema_ownership('work');

-- Hand the view to its dedicated owner (after apply_schema_ownership, which gives every work view to work_owner).
-- ALTER OWNER needs CREATE on the schema for the new owner; it is granted for the statement and revoked again,
-- so work_lab_reader owns this view and nothing else.
revoke all on work.lab_submission_v from public, anon, app_system;
grant select on work.lab_submission_v to authenticated;
grant create on schema work to work_lab_reader;
alter view work.lab_submission_v owner to work_lab_reader;
revoke create on schema work from work_lab_reader;
