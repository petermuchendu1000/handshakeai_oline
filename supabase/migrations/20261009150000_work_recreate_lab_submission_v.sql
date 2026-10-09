-- module: work
-- class: expand
-- forward-fix: the view is replaced again with `create or replace view` by a later work migration, which must end by re-assigning its owner to work_lab_reader after platform.apply_schema_ownership('work') (as this file does).
--
-- work.lab_submission_v was created by 20261008501300 before 11 published profile.lab_pseudonyms_v
-- (20261008700000), so its `pseudonym` column was null. This migration re-creates it with the join to that
-- access view (15 §6.2; 35 R-070; integration round 2 B5), keeping the five conditions of the lab-scoped
-- definer view exception (00 §6, 30 §4.4 item 8, 15 Q-C9):
--   (1) the explicit lab-scoping predicate (select app.has_lab_permission(s.lab_org_id, 'content:read'));
--   (2) owned by the non-login role work_lab_reader, which reads exactly work.submissions, work.briefs and
--       profile.lab_pseudonyms_v (granted by 11, with the pseudonyms__select__lab_reader policy) and owns nothing else;
--   (3) select granted to authenticated only;
--   (4) the only entry in views.definer_allowlist (supabase/tests/database/_catalogue/storage_and_views.test.sql);
--   (5) pgTAP work.lab_submission_v_denies_other_tenants and work.c20_lab_views_no_time
--       (supabase/tests/database/work/lab_submission_v.test.sql), plus work.lab_submission_v_shows_lab_pseudonym.
--
-- [decided in build] The join reads profile.pseudonyms with the exact filter of profile.lab_pseudonyms_v
-- (audience_type = 'lab_org', scope_id = the tenant), through the select grant and pseudonyms__select__lab_reader
-- policy 11 gives work_lab_reader on that base table for this view (11 §2.2). Joining the access view itself
-- returns no pseudonym: it is security_invoker, and Postgres evaluates the RLS of a security-invoker view nested in
-- a definer view as the session user (a lab member, who has no policy on profile.pseudonyms), not as the outer
-- view's owner. Verified on the local stack (Postgres 17); 11 is asked to confirm (report).
-- [decided in build] A LEFT join, not the inner join sketched in 15 §6.2: a submission whose author has no
-- lab_org pseudonym for this tenant yet is still listed (pseudonym null, which identifies no one) rather than
-- silently missing from the lab's view of its own data. Only the tenant's own lab_org pseudonym is joined
-- (p.lab_org_id = s.lab_org_id), never a referee_network code.

-- The view is owned by work_lab_reader and the migrating role holds that role with SET but not INHERIT, so it
-- cannot alter or drop the view as itself: the owner drops it, and it is created again here (nothing depends on
-- it), then follows the same ownership path as 20261008501300.
set role work_lab_reader;
drop view work.lab_submission_v;
reset role;

create view work.lab_submission_v with (security_barrier = true, security_invoker = false) as
  select s.id as submission_id, s.lab_org_id, b.item_id, b.ref as brief_ref, s.revision_no, s.submitted_at,
         s.standard_version_id, s.clause_citation_ids, s.attested_at is not null as attested,
         p.code as pseudonym
    from work.submissions s
    join work.briefs b on b.id = s.brief_id
    left join profile.pseudonyms p
      on p.practitioner_id = b.practitioner_id and p.audience_type = 'lab_org' and p.scope_id = s.lab_org_id
   where s.lab_org_id is not null
     and (select app.has_lab_permission(s.lab_org_id, 'content:read'));
comment on view work.lab_submission_v is 'Lab-facing submission read model (15 §6.2, L-13): the tenant''s pseudonym, no practitioner_id, no time. The one lab-scoped definer view (00 §6, 30 §4.4 item 8; CI allowlist views.definer_allowlist).';

select platform.apply_schema_ownership('work');

-- apply_schema_ownership gave the view to work_owner; hand it back to its dedicated owner. ALTER OWNER needs
-- CREATE on the schema for the new owner, granted for the statement only, so work_lab_reader owns nothing else.
revoke all on work.lab_submission_v from public, anon, app_system;
grant select on work.lab_submission_v to authenticated;
grant create on schema work to work_lab_reader;
alter view work.lab_submission_v owner to work_lab_reader;
revoke create on schema work from work_lab_reader;
