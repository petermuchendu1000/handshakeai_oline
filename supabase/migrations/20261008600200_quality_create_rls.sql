-- module: quality
-- class: expand
-- forward-fix: a policy that is too narrow is widened by a later migration adding a policy; a helper is replaced with `create or replace`.
--
-- Module 16 Quality, part 3 of 4: RLS helpers in `app` (owned by platform_owner, 35 R-086), row-level security
-- on every quality table (16 §6.2) and privileges (00 §5.2, §5.4).
--
-- Helpers made real here (fail-closed stubs of 20261008100000_platform_foundation.sql):
--   app.is_referee_for(field_id)            active Referee qualification of the practitioner in the field
--   app.can_review_submission(submission_id) assigned Referee of the submission (open or decided review, or the
--                                            assigned second Referee of a challenge on one of its reviews)
-- Helpers added (16 §6.2): app.can_read_review, app.can_read_issue, app.can_read_challenge,
-- app.is_second_referee_for, app.has_scored_calibration_on, app.can_read_text, and, [decided in build] because
-- the §6.2 policy text needs them and a policy subquery would run under the caller's RLS:
-- app.is_reviewer_of, app.is_standards_author_in_field, app.can_adjudicate_gold_item, app.owns_calibration_round,
-- app.is_lab_issue_owner.
-- app.has_active_brief_on is NOT replaced here: 15 owns it (work.briefs) and 16 §6.2 only adds the Referee
-- branch, which 15 can express as `or app.can_review_item(item_id)`; see app.can_review_item below.
--
-- [decided in build] gold_items__select__adjudicator admits `candidate` items only (16 §6.2 says candidate and
-- disputed): a candidate has no reference value (check ck_gold_items__reference_present), while a disputed item
-- carries the reference under re-adjudication, which fresh adjudicators must not see before they submit
-- (16 §3.7, §4.5) and which Q-INV-11 forbids to anyone not yet scored on it. Re-adjudicators receive the
-- gold_item_id in `quality.adjudication.assigned` and read the item content from 15.

-- ---------------------------------------------------------------------------------------
-- RLS helpers (stable, security definer, search_path '', owned by platform_owner)
-- ---------------------------------------------------------------------------------------

create or replace function app.is_referee_for(p_field_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_field_id is not null and exists (
    select 1 from quality.referee_qualifications q
     where q.practitioner_id = (select app.practitioner_id()) and q.field_id = p_field_id and q.status = 'active');
$$;
comment on function app.is_referee_for(uuid) is 'Active Referee qualification of the requesting practitioner in the field (00 §5.3, 16 §6.2). Parent-field fallback is a disclosed assignment on the review, not a capability.';

create or replace function app.can_review_submission(p_submission_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_submission_id is not null and (
    exists (select 1 from quality.reviews r
             where r.submission_id = p_submission_id
               and r.referee_practitioner_id = (select app.practitioner_id())
               and r.status in ('in_progress','decided'))
    or exists (select 1 from quality.challenges c join quality.reviews r on r.id = c.review_id
                where r.submission_id = p_submission_id
                  and c.second_referee_practitioner_id = (select app.practitioner_id())
                  and c.status = 'assigned'));
$$;
comment on function app.can_review_submission(uuid) is 'Assigned Referee of the submission: open or decided review, or assigned second Referee of a challenge on it (00 §5.3; replaces quality.referee_review_access).';

create function app.can_review_item(p_item_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_item_id is not null and (
    exists (select 1 from quality.reviews r
             where r.item_id = p_item_id and r.referee_practitioner_id = (select app.practitioner_id())
               and r.status = 'in_progress')
    or exists (select 1 from quality.challenges c join quality.reviews r on r.id = c.review_id
                where r.item_id = p_item_id and c.second_referee_practitioner_id = (select app.practitioner_id())
                  and c.status = 'assigned'));
$$;
comment on function app.can_review_item(uuid) is 'The practitioner reviews the item as an assigned Referee now (the Referee branch of app.has_active_brief_on, 00 §5.3).';

create function app.is_reviewer_of(p_review_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from quality.reviews r
                  where r.id = p_review_id and r.referee_practitioner_id = (select app.practitioner_id()));
$$;

create function app.can_read_review(p_review_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from quality.reviews r
     where r.id = p_review_id
       and ((r.author_practitioner_id = (select app.practitioner_id()) and r.is_decisive and r.status = 'decided')
         or r.referee_practitioner_id = (select app.practitioner_id())
         or exists (select 1 from quality.challenges c
                     where c.review_id = r.id and c.second_referee_practitioner_id = (select app.practitioner_id())
                       and c.status in ('assigned','decided'))
         or (r.status = 'decided' and r.is_decisive and (select app.has_lab_permission(r.lab_org_id, 'content:read')))
         or (select app.staff_can('quality:read', r.lab_org_id, r.field_id))));
$$;
comment on function app.can_read_review(uuid) is 'Review readable by its author (decided, decisive), its Referee, the assigned second Referee, lab content readers (decided, decisive) or scoped staff (16 §6.2).';

create function app.can_read_issue(p_issue_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from quality.review_issues i
     where i.id = p_issue_id
       and (select app.can_read_review(i.review_id))
       and (i.status <> 'draft' or (select app.is_reviewer_of(i.review_id))));
$$;
comment on function app.can_read_issue(uuid) is 'Issue readable through its review; drafts only by the reviewing Referee (16 §6.2).';

create function app.can_read_challenge(p_challenge_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from quality.challenges c
     where c.id = p_challenge_id
       and (c.practitioner_id = (select app.practitioner_id())
         or (c.second_referee_practitioner_id = (select app.practitioner_id()) and c.status in ('assigned','decided'))
         or (select app.staff_can('quality:read', c.lab_org_id, c.field_id))));
$$;
comment on function app.can_read_challenge(uuid) is 'Challenger, assigned second Referee, or scoped staff (16 §6.2).';

create function app.is_second_referee_for(p_challenge_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from quality.challenges c
                  where c.id = p_challenge_id and c.second_referee_practitioner_id = (select app.practitioner_id())
                    and c.status in ('assigned','decided'));
$$;

-- Q-INV-11: a practitioner reads a reference verdict only for gold items already scored for them (16 §6.2 sketch).
create function app.has_scored_calibration_on(p_gold_item_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from quality.calibration_results r
      join quality.calibration_rounds c on c.id = r.calibration_round_id
     where r.gold_item_id = p_gold_item_id
       and r.status <> 'excluded_problem_report'
       and c.practitioner_id = (select app.practitioner_id()));
$$;
comment on function app.has_scored_calibration_on(uuid) is 'The practitioner has a calibration result on the gold item, so its reference may be shown (Q-INV-11).';

create function app.is_standards_author_in_field(p_field_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_field_id is not null and exists (
    select 1 from quality.referee_qualifications q
     where q.practitioner_id = (select app.practitioner_id()) and q.field_id = p_field_id and q.status = 'active'
       and q.level_source in ('standards_author','panel_lead'));
$$;
comment on function app.is_standards_author_in_field(uuid) is 'Active qualification in the field held at Standards Author level or above (16 §6.2 gold sets).';

create function app.can_adjudicate_gold_item(p_gold_set_version_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from quality.gold_set_versions v join quality.gold_sets s on s.id = v.gold_set_id
     where v.id = p_gold_set_version_id and (select app.is_referee_for(s.field_id)));
$$;

create function app.owns_calibration_round(p_round_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from quality.calibration_rounds c
                  where c.id = p_round_id and c.practitioner_id = (select app.practitioner_id()));
$$;

create function app.is_lab_issue_owner(p_lab_issue_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from quality.lab_issues l
                  where l.id = p_lab_issue_id
                    and (l.owner_practitioner_id = (select app.practitioner_id()) or l.owner_user_id = (select app.uid())));
$$;

-- Text readable when a row the caller can read references it (00 §8.4).
create function app.can_read_text(p_text_sha256 char(64))
returns boolean language sql stable security definer set search_path = '' as $$
  select p_text_sha256 is not null and (
       exists (select 1 from quality.issue_messages m
                where m.body_sha256 = p_text_sha256 and (select app.can_read_issue(m.issue_id)))
    or exists (select 1 from quality.lab_issue_messages m
                where m.body_sha256 = p_text_sha256
                  and ((m.visibility = 'lab_and_staff' and (select app.has_lab_permission(m.lab_org_id, 'quality:read')))
                    or (select app.is_lab_issue_owner(m.lab_issue_id))
                    or (select app.staff_can('quality:read', m.lab_org_id))))
    or exists (select 1 from quality.adjudications a
                where a.rationale_sha256 = p_text_sha256
                  and (a.adjudicator_user_id = (select app.uid()) or (select app.staff_can('gold_sets:write', a.lab_org_id))))
    or exists (select 1 from quality.reference_disagreement_actions d
                where d.note_sha256 = p_text_sha256
                  and ((select app.has_lab_permission(d.lab_org_id, 'quality:read')) or (select app.staff_can('quality:read', d.lab_org_id))))
    or exists (select 1 from quality.authenticity_investigations i
                where i.analysis_sha256 = p_text_sha256 and (select app.staff_can('authenticity:read', i.lab_org_id))));
$$;
comment on function app.can_read_text(char) is 'Quality text readable through a referencing row the caller can read (16 §6.2).';

do $helpers$
declare
  f regprocedure;
begin
  foreach f in array array['app.can_review_item(uuid)','app.is_reviewer_of(uuid)','app.can_read_review(uuid)',
    'app.can_read_issue(uuid)','app.can_read_challenge(uuid)','app.is_second_referee_for(uuid)',
    'app.has_scored_calibration_on(uuid)','app.is_standards_author_in_field(uuid)','app.can_adjudicate_gold_item(uuid)',
    'app.owns_calibration_round(uuid)','app.is_lab_issue_owner(uuid)','app.can_read_text(character)',
    'app.is_referee_for(uuid)','app.can_review_submission(uuid)']::regprocedure[] loop
    execute pg_catalog.format('alter function %s owner to platform_owner', f);
    perform platform.grant_helper_execute(f);
  end loop;
end
$helpers$;

-- ---------------------------------------------------------------------------------------
-- Row-level security: enable and force; system, writer and guard policies on every table (16 §6.2)
-- ---------------------------------------------------------------------------------------
do $rls$
declare
  t text;
  v_append_only text[] := array['issue_messages','challenge_decisions','referee_calibration_flags','adjudications',
    'calibration_results','reference_disagreement_actions','agreement_snapshots','item_verdicts','lab_issue_items',
    'lab_issue_messages','ablation_results'];
begin
  for t in select c.relname from pg_catalog.pg_class c
            where c.relnamespace = 'quality'::regnamespace and c.relkind = 'r' order by 1 loop
    execute pg_catalog.format('alter table quality.%I enable row level security', t);
    execute pg_catalog.format('alter table quality.%I force row level security', t);
    execute pg_catalog.format('create policy %I on quality.%I for select to app_system using (true)', t || '__select__system', t);
    execute pg_catalog.format('create policy %I on quality.%I for select to writer_quality using (true)', t || '__select__writer', t);
    execute pg_catalog.format('create policy %I on quality.%I for select to quality_owner using (true)', t || '__select__guard', t);
    if t <> 'quality_texts' then
      execute pg_catalog.format('create policy %I on quality.%I for insert to writer_quality with check (true)', t || '__insert__writer', t);
    end if;
    if not (t = any (v_append_only)) and t <> 'quality_texts' then
      execute pg_catalog.format('create policy %I on quality.%I for update to writer_quality using (true) with check (true)', t || '__update__writer', t);
    end if;
  end loop;
end
$rls$;

-- Tables read by the app helpers above (platform_owner, no RLS bypass).
do $helper_reads$
declare
  t text;
begin
  foreach t in array array['reviews','review_issues','issue_messages','challenges','referee_qualifications','gold_sets',
    'gold_set_versions','calibration_results','calibration_rounds','lab_issues','lab_issue_messages','adjudications',
    'reference_disagreement_actions','authenticity_investigations'] loop
    execute pg_catalog.format('create policy %I on quality.%I for select to platform_owner using (true)', t || '__select__helper', t);
    execute pg_catalog.format('grant select on quality.%I to platform_owner', t);
  end loop;
end
$helper_reads$;

-- quality_texts: inserted by the writer (on conflict do nothing by hash), redacted only by app_retention.
create policy quality_texts__insert__writer on quality.quality_texts for insert to writer_quality with check (true);
create policy quality_texts__select__retention on quality.quality_texts for select to app_retention using (true);
create policy quality_texts__update__retention on quality.quality_texts for update to app_retention using (true) with check (true);
create policy quality_texts__select__by_reference on quality.quality_texts
  for select to authenticated using ((select app.can_read_text(text_sha256)));

-- Points and pilot criteria may be removed while their parent is open (guards in part 2).
create policy challenge_points__delete__writer on quality.challenge_points for delete to writer_quality using (true);
create policy pilot_criterion_results__delete__writer on quality.pilot_criterion_results for delete to writer_quality using (true);

-- ---------------------------------------------------------------------------------------
-- Audience policies (16 §6.2 table)
-- ---------------------------------------------------------------------------------------
create policy review_policies__select__lab on quality.review_policies
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'quality:read')));
create policy review_policies__select__staff on quality.review_policies
  for select to authenticated using ((select app.staff_can('quality:read', lab_org_id)));

-- Lab reads never project author_practitioner_id (query layer, X10 contract tests).
create policy submission_assessments__select__author on quality.submission_assessments
  for select to authenticated using (author_practitioner_id = (select app.practitioner_id()));
create policy submission_assessments__select__reviewer on quality.submission_assessments
  for select to authenticated
  using (exists (select 1 from quality.reviews r
                  where r.assessment_id = submission_assessments.id
                    and r.referee_practitioner_id = (select app.practitioner_id())));
create policy submission_assessments__select__lab on quality.submission_assessments
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'quality:read')));
create policy submission_assessments__select__staff on quality.submission_assessments
  for select to authenticated using ((select app.staff_can('quality:read', lab_org_id, field_id)));

-- Q-INV-7: authors see decided decisive reviews only, never a double-blind review.
create policy reviews__select__author on quality.reviews
  for select to authenticated
  using (author_practitioner_id = (select app.practitioner_id()) and is_decisive and status = 'decided');
create policy reviews__select__referee on quality.reviews
  for select to authenticated using (referee_practitioner_id = (select app.practitioner_id()));
create policy reviews__select__second_referee on quality.reviews
  for select to authenticated
  using (exists (select 1 from quality.challenges c
                  where c.review_id = reviews.id and c.second_referee_practitioner_id = (select app.practitioner_id())
                    and c.status = 'assigned'));
create policy reviews__select__lab_content on quality.reviews
  for select to authenticated
  using (status = 'decided' and is_decisive and (select app.has_lab_permission(lab_org_id, 'content:read')));
create policy reviews__select__staff on quality.reviews
  for select to authenticated using ((select app.staff_can('quality:read', lab_org_id, field_id)));

create policy review_issues__select__by_review on quality.review_issues
  for select to authenticated using ((select app.can_read_issue(id)));
create policy issue_messages__select__by_review on quality.issue_messages
  for select to authenticated using ((select app.can_read_issue(issue_id)));

create policy challenges__select__party on quality.challenges
  for select to authenticated using ((select app.can_read_challenge(id)));
create policy challenge_points__select__party on quality.challenge_points
  for select to authenticated using ((select app.can_read_challenge(challenge_id)));
create policy challenge_decisions__select__party on quality.challenge_decisions
  for select to authenticated using ((select app.can_read_challenge(challenge_id)));

create policy referee_qualifications__select__owner on quality.referee_qualifications
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy referee_qualifications__select__staff on quality.referee_qualifications
  for select to authenticated using ((select app.staff_can('quality:read', null, field_id)));
create policy referee_calibration_flags__select__owner on quality.referee_calibration_flags
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy referee_calibration_flags__select__staff on quality.referee_calibration_flags
  for select to authenticated
  using (exists (select 1 from quality.referee_qualifications q
                  where q.id = referee_qualification_id and (select app.staff_can('quality:read', null, q.field_id))));

create policy referee_assignments__select__owner_lab_staff on quality.referee_assignments
  for select to authenticated
  using (practitioner_id = (select app.practitioner_id())
         or (select app.has_lab_permission(lab_org_id, 'quality:read'))
         or (select app.staff_can('quality:read', lab_org_id, field_id)));

create policy gold_sets__select__staff_author on quality.gold_sets
  for select to authenticated
  using ((select app.staff_can('gold_sets:write', lab_org_id)) or (select app.is_standards_author_in_field(field_id)));
create policy gold_set_versions__select__staff_author on quality.gold_set_versions
  for select to authenticated
  using (exists (select 1 from quality.gold_sets s where s.id = gold_set_id));

-- Q-INV-11: references only to staff, the client that supplied the set, and practitioners already scored on
-- the item; adjudicators see reference-free candidates.
create policy gold_items__select__adjudicator on quality.gold_items
  for select to authenticated
  using (status = 'candidate' and (select app.can_adjudicate_gold_item(gold_set_version_id)));
create policy gold_items__select__calibrated on quality.gold_items
  for select to authenticated using ((select app.has_scored_calibration_on(id)));
create policy gold_items__select__lab on quality.gold_items
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'content:read')));
create policy gold_items__select__staff on quality.gold_items
  for select to authenticated using ((select app.staff_can('gold_sets:write', lab_org_id)));

create policy adjudications__select__own on quality.adjudications
  for select to authenticated using (adjudicator_user_id = (select app.uid()));
create policy adjudications__select__staff on quality.adjudications
  for select to authenticated using ((select app.staff_can('gold_sets:write', lab_org_id)));

create policy calibration_rounds__select__owner on quality.calibration_rounds
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy calibration_rounds__select__staff on quality.calibration_rounds
  for select to authenticated using ((select app.staff_can('quality:read', lab_org_id)));
create policy calibration_results__select__owner on quality.calibration_results
  for select to authenticated using ((select app.owns_calibration_round(calibration_round_id)));
create policy calibration_results__select__staff on quality.calibration_results
  for select to authenticated using ((select app.staff_can('quality:read', lab_org_id)));

create policy pilot_rounds__select__lab on quality.pilot_rounds
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'quality:read')));
create policy pilot_rounds__select__staff on quality.pilot_rounds
  for select to authenticated using ((select app.staff_can('quality:read', lab_org_id)));
create policy pilot_criterion_results__select__lab on quality.pilot_criterion_results
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'quality:read')));
create policy pilot_criterion_results__select__staff on quality.pilot_criterion_results
  for select to authenticated using ((select app.staff_can('quality:read', lab_org_id)));
create policy reference_disagreement_actions__select__lab on quality.reference_disagreement_actions
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'quality:read')));
create policy reference_disagreement_actions__select__staff on quality.reference_disagreement_actions
  for select to authenticated using ((select app.staff_can('quality:read', lab_org_id)));

create policy rating_observations__select__staff on quality.rating_observations
  for select to authenticated using ((select app.staff_can('quality:read', lab_org_id)));
create policy agreement_runs__select__staff on quality.agreement_runs
  for select to authenticated using ((select app.staff_can('quality:read', lab_org_id)));

-- C20, X10: labs read aggregate scopes; person-scoped figures only with quality:read_practitioner (v1, L-12).
create policy agreement_snapshots__select__lab on quality.agreement_snapshots
  for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'quality:read'))
         and (scope_kind not in ('referee','practitioner','cohort')
              or (scope_kind = 'practitioner' and (select app.has_lab_permission(lab_org_id, 'quality:read_practitioner')))));
create policy agreement_snapshots__select__subject on quality.agreement_snapshots
  for select to authenticated
  using (subject_practitioner_id = (select app.practitioner_id()) and scope_kind in ('practitioner','referee'));
create policy agreement_snapshots__select__staff on quality.agreement_snapshots
  for select to authenticated using ((select app.staff_can('quality:read', lab_org_id, field_id)));

create policy agreement_methods__select__public on quality.agreement_methods
  for select to anon, authenticated using (status <> 'draft');
create policy ceiling_references__select__public on quality.ceiling_references
  for select to anon, authenticated using (true);

create policy item_verdicts__select__lab_content on quality.item_verdicts
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'content:read')));
create policy item_verdicts__select__staff on quality.item_verdicts
  for select to authenticated using ((select app.staff_can('content:read', lab_org_id)));

create policy authenticity_signals__select__staff on quality.authenticity_signals
  for select to authenticated using ((select app.staff_can('authenticity:read', lab_org_id)));
create policy authenticity_signals__select__lab_flag on quality.authenticity_signals
  for select to authenticated
  using (signal_type = 'client_flag' and (select app.has_lab_permission(lab_org_id, 'quality:read')));
create policy authenticity_investigations__select__staff on quality.authenticity_investigations
  for select to authenticated using ((select app.staff_can('authenticity:read', lab_org_id)));

create policy lab_issues__select__lab on quality.lab_issues
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'quality:read')));
create policy lab_issues__select__owner_staff on quality.lab_issues
  for select to authenticated
  using (owner_practitioner_id = (select app.practitioner_id()) or (select app.staff_can('quality:read', lab_org_id)));
create policy lab_issue_items__select__lab on quality.lab_issue_items
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'quality:read')));
create policy lab_issue_items__select__owner_staff on quality.lab_issue_items
  for select to authenticated
  using ((select app.is_lab_issue_owner(lab_issue_id)) or (select app.staff_can('quality:read', lab_org_id)));
create policy lab_issue_messages__select__lab on quality.lab_issue_messages
  for select to authenticated
  using (visibility = 'lab_and_staff' and (select app.has_lab_permission(lab_org_id, 'quality:read')));
create policy lab_issue_messages__select__owner_staff on quality.lab_issue_messages
  for select to authenticated
  using ((select app.is_lab_issue_owner(lab_issue_id)) or (select app.staff_can('quality:read', lab_org_id)));

create policy ablation_studies__select__lab on quality.ablation_studies
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'quality:read')));
create policy ablation_studies__select__staff on quality.ablation_studies
  for select to authenticated using ((select app.staff_can('quality:read', lab_org_id)));
create policy ablation_results__select__lab on quality.ablation_results
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'quality:read')));
create policy ablation_results__select__staff on quality.ablation_results
  for select to authenticated using ((select app.staff_can('quality:read', lab_org_id)));
create policy model_error_findings__select__lab on quality.model_error_findings
  for select to authenticated
  using (status = 'published' and (select app.has_lab_permission(lab_org_id, 'quality:read')));
create policy model_error_findings__select__staff on quality.model_error_findings
  for select to authenticated using ((select app.staff_can('quality:read', lab_org_id)));

-- ---------------------------------------------------------------------------------------
-- Privileges (00 §5.2): no UPDATE, DELETE or TRUNCATE on any ledger for any request or job role.
-- ---------------------------------------------------------------------------------------
revoke all on all tables in schema quality from public, anon, authenticated, app_system, app_retention;
grant select on all tables in schema quality to authenticated, app_system, writer_quality;
grant select on quality.agreement_methods, quality.ceiling_references to anon;

do $writer$
declare
  t text;
  v_append_only text[] := array['issue_messages','challenge_decisions','referee_calibration_flags','adjudications',
    'calibration_results','reference_disagreement_actions','agreement_snapshots','item_verdicts','lab_issue_items',
    'lab_issue_messages','ablation_results','quality_texts'];
begin
  for t in select c.relname from pg_catalog.pg_class c
            where c.relnamespace = 'quality'::regnamespace and c.relkind = 'r' order by 1 loop
    if t = any (v_append_only) then
      execute pg_catalog.format('grant insert on quality.%I to writer_quality', t);
    else
      execute pg_catalog.format('grant insert, update on quality.%I to writer_quality', t);
    end if;
  end loop;
end
$writer$;
grant delete on quality.challenge_points, quality.pilot_criterion_results to writer_quality;
grant select, update (body, erased_at) on quality.quality_texts to app_retention;

select platform.apply_schema_ownership('quality');

-- Functions of this schema: trigger and guard functions are not callable; pure helpers are for the writer only.
do $fns$
declare
  r record;
begin
  for r in select p.oid::regprocedure as fn from pg_catalog.pg_proc p where p.pronamespace = 'quality'::regnamespace loop
    execute pg_catalog.format('revoke all on function %s from public', r.fn);
  end loop;
end
$fns$;
grant execute on function quality.word_count(text), quality.draw_below(text, int), quality.sha256_hex(text),
  quality.uuid_set_valid(uuid[]), quality.decision_rank(text), quality.signal_details_allowed(jsonb),
  quality.changed_columns(jsonb, jsonb)
  to writer_quality, app_system, app_retention, authenticated;
