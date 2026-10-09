-- Challenges, challenge points and challenge decisions (16 §2.2, §3.4, §4.3, §6.2, §10.1):
-- quality.c10.second_referee_differs_and_is_unconflicted, quality.c10.decision_addresses_every_point,
-- quality.c5.challenge_never_moves_away_from_acceptance, quality.c3.clause_must_belong_to_pinned_version (challenge
-- part), the challenge window, frozen statements and points, RLS for the parties, the replaced helpers
-- app.is_referee_for / app.can_review_submission, and cross-tenant denial.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(56);

\set fld '01920000-0000-7000-8000-00000000f001'
\set fld2 '01920000-0000-7000-8000-00000000f002'
\set sv '01920000-0000-7000-8000-0000000005a1'
\set sv2 '01920000-0000-7000-8000-0000000005a2'
\set eng '01920000-0000-7000-8000-00000000e001'
\set prj '01920000-0000-7000-8000-00000000d001'
\set pol '01920000-0000-7000-8000-00000000a001'

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as author \gset
select tests.make_practitioner('referee') as referee \gset
select tests.make_practitioner('referee') as referee_prev \gset
select tests.make_practitioner('referee') as second \gset
select tests.make_practitioner('referee') as excluded \gset
select tests.make_practitioner('referee') as other_field \gset
select tests.make_practitioner() as other \gset
select tests.make_staff(array['qa_lead']) as qa \gset

create function pg_temp.qualify(p_prc uuid, p_field uuid) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into quality.referee_qualifications (practitioner_id, field_id, level_source, basis)
  values (p_prc, p_field, 'referee', '{}') returning id into v;
  update quality.referee_qualifications set status = 'active', qualified_at = now(), decision_record_id = gen_random_uuid() where id = v;
  return v;
end $$;
select pg_temp.qualify(:'referee', :'fld') as rfq \gset
select pg_temp.qualify(:'referee_prev', :'fld') as rfq_prev \gset
select pg_temp.qualify(:'second', :'fld') as rfq_second \gset
select pg_temp.qualify(:'excluded', :'fld') as rfq_excluded \gset
select pg_temp.qualify(:'other_field', :'fld2') as rfq_other_field \gset

insert into quality.review_policies (id, lab_org_id, project_id, engagement_id, version_no, sample_rate_bps,
  ramp_up_full_review_count, post_release_full_review_count, dual_author_rate_bps, authors_per_overlap_item,
  referee_double_review_rate_bps, gold_injection_rate_bps, gold_item_max_exposures, rework_round_cap,
  challenge_window_days, issue_categories, calibration_round_size, calibration_threshold_count, sampling_key_version)
values (:'pol', :'lab_a', :'prj', :'eng', 1, 2000, 10, 3, 1000, 2, 500, 200, 50, 2, 7,
        '[{"key":"accuracy","label":"Accuracy"}]', 10, 7, 1);
update quality.review_policies set status = 'active', effective_from = now() where id = :'pol';

create function pg_temp.assessment(p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v jsonb; v_id uuid := gen_random_uuid();
begin
  v := jsonb_build_object('id', v_id, 'lab_org_id', current_setting('t.lab_a'), 'submission_id', gen_random_uuid(),
         'brief_id', gen_random_uuid(), 'item_id', gen_random_uuid(), 'engagement_id', current_setting('t.eng'),
         'author_practitioner_id', current_setting('t.author'), 'field_id', current_setting('t.fld'), 'brief_type', 'pairwise',
         'purpose', 'production', 'standard_version_id', current_setting('t.sv'), 'revision_no', 1, 'rework_round', 0,
         'review_policy_id', current_setting('t.pol'), 'sampling_reason', 'ramp_up', 'inclusion_probability_bps', 10000,
         'is_sampled', true, 'status', 'awaiting_review', 'created_at', now(), 'updated_at', now(), 'lock_version', 0) || p_extra;
  insert into quality.submission_assessments select * from jsonb_populate_record(null::quality.submission_assessments, v);
  return v_id;
end $$;
create function pg_temp.review(p_assessment uuid, p_referee uuid, p_rfq uuid, p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v jsonb; a quality.submission_assessments;
begin
  select * into a from quality.submission_assessments where id = p_assessment;
  v := jsonb_build_object('id', gen_random_uuid(), 'lab_org_id', a.lab_org_id, 'assessment_id', a.id, 'submission_id', a.submission_id,
         'item_id', a.item_id, 'author_practitioner_id', a.author_practitioner_id, 'review_kind', 'standard', 'is_decisive', true,
         'referee_practitioner_id', p_referee, 'referee_qualification_id', p_rfq, 'field_id', a.field_id,
         'standard_version_id', a.standard_version_id, 'status', 'in_progress', 'blind_first', false, 'is_adjacent_field', false,
         'is_exemplary', false, 'rework_round', a.rework_round, 'started_at', now(), 'created_at', now(), 'updated_at', now(), 'lock_version', 0) || p_extra;
  insert into quality.reviews select * from jsonb_populate_record(null::quality.reviews, v);
  return (v ->> 'id')::uuid;
end $$;
-- Decides a review and moves its assessment as the decision commands do (16 §3.1), with the challenge window.
create function pg_temp.decide(p_review uuid, p_decision text, p_band text) returns void language plpgsql as $$
declare r quality.reviews;
begin
  update quality.reviews set status = 'decided', decision = p_decision, band = p_band, decided_at = now(),
         outcome_type = case p_decision when 'approved' then 'approved' when 'rework_requested' then 'returned_for_rework' else p_decision end
   where id = p_review returning * into r;
  update quality.review_issues set status = 'open' where review_id = p_review and status = 'draft';
  update quality.submission_assessments set challenge_window_closes_at = now() + interval '7 days' where id = r.assessment_id;
  update quality.submission_assessments
     set status = case p_decision when 'approved' then 'accepted' else p_decision end,
         accepted_via = case p_decision when 'approved' then 'referee_approval' end,
         decided_at = case p_decision when 'approved' then now() end
   where id = r.assessment_id;
end $$;
grant execute on all functions in schema pg_temp to public;
select set_config('t.lab_a', :'lab_a', true), set_config('t.eng', :'eng', true), set_config('t.author', :'author', true),
       set_config('t.fld', :'fld', true), set_config('t.sv', :'sv', true), set_config('t.pol', :'pol', true);

-- The chain: an earlier revision reviewed by referee_prev, the current revision reviewed by referee (rework requested).
select pg_temp.assessment() as a_prev \gset
update quality.submission_assessments set status = 'in_review' where id = :'a_prev';
select pg_temp.review(:'a_prev', :'referee_prev', :'rfq_prev') as rv_prev \gset
update quality.reviews set status = 'decided', decision = 'rework_requested', band = 'below', outcome_type = 'returned_for_rework', decided_at = now() where id = :'rv_prev';
update quality.submission_assessments set challenge_window_closes_at = now() + interval '7 days' where id = :'a_prev';
update quality.submission_assessments set status = 'rework_requested' where id = :'a_prev';
update quality.submission_assessments set status = 'superseded', decided_at = now() where id = :'a_prev';
select pg_temp.assessment(jsonb_build_object('previous_assessment_id', :'a_prev', 'rework_round', 1, 'revision_no', 2,
                                             'sampling_reason', 'rework_resubmission')) as a \gset
update quality.submission_assessments set status = 'in_review' where id = :'a';
select pg_temp.review(:'a', :'referee', :'rfq') as rv \gset
insert into quality.review_issues (id, lab_org_id, review_id, issue_no, anchor_kind, anchor, category_key, clause_id, standard_version_id, severity, comment)
values ('01920000-0000-7000-8000-0000000015a1', :'lab_a', :'rv', 1, 'general', '{}', 'accuracy', gen_random_uuid(), :'sv', 'must_fix',
        'The preferred response states a dosage that the Standard clause on medication safety forbids in this context.');
select pg_temp.decide(:'rv', 'rework_requested', 'approaching');

-- SLA-CHALLENGE clock (26 kernel table; FK allowed by 35 R-021).
select tests.make_sla_definition('SLA-CHALLENGE-TEST', 'quality', 'calendar_days') as sld \gset
create function pg_temp.clock() returns uuid language sql as $$
  insert into platform.sla_clocks (definition_id, clock_code, owner_module, subject_type, subject_id, status, target_value,
    target_unit, parameter_version_ref, started_at, due_at)
  values (current_setting('t.sld')::uuid, 'SLA-CHALLENGE-TEST', 'quality', 'challenge', gen_random_uuid(), 'running', 5,
          'calendar_days', 'C10.challenge_sla_business_days@v1', now(), now() + interval '5 days')
  returning id;
$$;
grant execute on all functions in schema pg_temp to public;
select set_config('t.sld', :'sld', true);

\set statement 'I applied clause four point two exactly as written in the pinned version. The Referee cites a different paragraph that covers adult dosing, while this prompt concerns a paediatric patient, where the Standard explicitly allows the lower dose I chose. I ask the second Referee to read both paragraphs and the item together before deciding this point.'

-- ---------------------------------------------------------------------------------------------------------
-- Subject rules: the author challenges a decisive decision under the pinned version, inside the window
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.challenge(p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v jsonb; r quality.reviews; a quality.submission_assessments;
begin
  select * into r from quality.reviews where id = current_setting('t.rv')::uuid;
  select * into a from quality.submission_assessments where id = r.assessment_id;
  v := jsonb_build_object('id', gen_random_uuid(), 'ref', app.new_ref('CH'), 'lab_org_id', r.lab_org_id, 'subject_type', 'review',
         'review_id', r.id, 'practitioner_id', r.author_practitioner_id, 'field_id', r.field_id,
         'standard_version_id', r.standard_version_id, 'statement', current_setting('t.statement'), 'attachment_file_ids', '{}',
         'status', 'draft', 'conflict_exclusions', jsonb_build_array(jsonb_build_object('user_id', tests.practitioner_user(current_setting('t.excluded')::uuid), 'rule', 'declared_conflict')),
         'window_closes_at', a.challenge_window_closes_at, 'created_at', now(), 'updated_at', now(), 'lock_version', 0) || p_extra;
  insert into quality.challenges select * from jsonb_populate_record(null::quality.challenges, v);
  return (v ->> 'id')::uuid;
end $$;
grant execute on all functions in schema pg_temp to public;
select set_config('t.rv', :'rv', true), set_config('t.statement', :'statement', true), set_config('t.excluded', :'excluded', true);

select throws_like(format($$ select pg_temp.challenge('{"practitioner_id":"%s"}') $$, :'other'),
                   'QUALITY.NOT_SUBJECT_AUTHOR%', 'quality.challenges.only_author_challenges: only the author challenges a review');
select throws_like(format($$ select pg_temp.challenge('{"standard_version_id":"%s"}') $$, :'sv2'),
                   'QUALITY.PIN_MISMATCH%', 'quality.c3.clause_must_belong_to_pinned_version: a challenge is judged against the pinned version');
select throws_like($$ select pg_temp.challenge('{"window_closes_at":"2099-01-01T00:00:00Z"}') $$,
                   'QUALITY.CHALLENGE_WINDOW_CLOSED%', 'quality.c10.every_decisive_review_is_challengeable: the challenge window is the review''s window');
select pg_temp.assessment() as a_open \gset
update quality.submission_assessments set status = 'in_review' where id = :'a_open';
select pg_temp.review(:'a_open', :'second', :'rfq_second') as rv_open \gset
insert into quality.review_issues (lab_org_id, review_id, issue_no, anchor_kind, anchor, category_key, clause_id, standard_version_id, severity, comment)
values (:'lab_a', :'rv_open', 1, 'general', '{}', 'accuracy', gen_random_uuid(), :'sv', 'note', 'Unrelated note.');
select throws_like(format($$ select pg_temp.challenge('{"review_id":"%s"}') $$, :'rv_open'),
                   'QUALITY.NOT_CHALLENGEABLE%', 'quality.challenges.subject_is_decided_review: an open review is not challengeable');

select pg_temp.challenge() as chl \gset
insert into quality.challenge_points (lab_org_id, challenge_id, point_kind) values (:'lab_a', :'chl', 'overall_outcome');
insert into quality.challenge_points (lab_org_id, challenge_id, point_kind, issue_id) values (:'lab_a', :'chl', 'issue', '01920000-0000-7000-8000-0000000015a1');
select throws_like(format($$ insert into quality.challenge_points (lab_org_id, challenge_id, point_kind, issue_id) values (%L, %L, 'issue', (select id from quality.review_issues where review_id = %L limit 1)) $$, :'lab_a', :'chl', :'rv_open'),
                   'QUALITY.ISSUE_NOT_IN_REVIEW%', 'quality.challenge_points.issue_of_the_challenged_review');
select throws_like(format($$ update quality.challenges set status = 'submitted', submitted_at = now(), sla_clock_id = pg_temp.clock(), statement = 'Too short.' where id = %L $$, :'chl'),
                   '%ck_challenges__statement_on_submit%', 'quality.challenges.statement_50_words_on_submit (E-28)');
select lives_ok(format($$ update quality.challenges set status = 'submitted', submitted_at = now(), sla_clock_id = pg_temp.clock() where id = %L $$, :'chl'),
                'quality.challenges.submit: a submitted challenge carries its SLA-CHALLENGE clock');
select throws_like(format($$ update quality.challenges set statement = statement || ' More.' where id = %L $$, :'chl'),
                   'QUALITY.STATEMENT_FROZEN%', 'quality.challenges.statement_frozen_after_submit');
select throws_like(format($$ insert into quality.challenge_points (lab_org_id, challenge_id, point_kind, criterion_key) values (%L, %L, 'criterion_band', 'tone') $$, :'lab_a', :'chl'),
                   'QUALITY.CHALLENGE_POINTS_FROZEN%', 'quality.challenge_points.set_while_drafting');
select throws_like($$ select pg_temp.challenge(jsonb_build_object('status', 'submitted', 'submitted_at', now(), 'sla_clock_id', pg_temp.clock())) $$,
                   '%uq_challenges__one_open_per_review%', 'quality.challenges.one_open_per_review: a second open challenge on the same review is refused');

-- ---------------------------------------------------------------------------------------------------------
-- C10 (Q-INV-2): the second Referee differs from the challenger, reviewed no revision, is not conflict-excluded,
-- and is qualified as the assignment rule discloses
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.assign(p_challenge uuid, p_prc uuid, p_rule text default 'same_field') returns void language sql as $$
  update quality.challenges set status = 'assigned', second_referee_practitioner_id = p_prc, assignment_rule = p_rule,
         assignment_note = case when p_rule <> 'same_field' then 'No same-field Referee was free; a parent-field Referee decides.' end,
         assigned_at = now()
   where id = p_challenge;
$$;
grant execute on all functions in schema pg_temp to public;
select throws_like(format($$ select pg_temp.assign(%L, %L) $$, :'chl', :'referee'),
                   'QUALITY.CONFLICT_OF_INTEREST%reviewed_the_chain%', 'quality.c10.second_referee_differs_and_is_unconflicted: never the original Referee');
select throws_like(format($$ select pg_temp.assign(%L, %L) $$, :'chl', :'referee_prev'),
                   'QUALITY.CONFLICT_OF_INTEREST%reviewed_the_chain%', 'quality.c10.second_referee_differs_and_is_unconflicted: never a Referee of an earlier revision');
select throws_like(format($$ select pg_temp.assign(%L, %L) $$, :'chl', :'author'),
                   'QUALITY.CONFLICT_OF_INTEREST%is_challenger%', 'quality.c10.second_referee_differs_and_is_unconflicted: never the challenger');
select throws_like(format($$ select pg_temp.assign(%L, %L) $$, :'chl', :'excluded'),
                   'QUALITY.CONFLICT_OF_INTEREST%conflict_excluded%', 'quality.c10.second_referee_differs_and_is_unconflicted: never a person in the recorded conflict exclusions');
select throws_like(format($$ select pg_temp.assign(%L, %L) $$, :'chl', :'other_field'),
                   'QUALITY.REFEREE_NOT_QUALIFIED%', 'quality.c10.second_referee_differs_and_is_unconflicted: same-field rule needs a qualification in the field');
select throws_like(format($$ select pg_temp.assign(%L, %L) $$, :'chl', :'other'),
                   'QUALITY.REFEREE_NOT_QUALIFIED%', 'quality.c10.second_referee_differs_and_is_unconflicted: a practitioner without a qualification never decides');
select lives_ok(format($$ select pg_temp.assign(%L, %L, 'parent_field') $$, :'chl', :'other_field'),
                'quality.c10.second_referee_differs_and_is_unconflicted: the disclosed parent-field fallback is allowed (A-14)');
select throws_like(format($$ update quality.challenges set assignment_note = null where id = %L $$, :'chl'),
                   '%ck_challenges__fallback_disclosed%', 'quality.c10.second_referee_differs_and_is_unconflicted: a fallback is always disclosed to the practitioner');
update quality.challenges set status = 'submitted', second_referee_practitioner_id = null, assignment_rule = null, assignment_note = null, assigned_at = null where id = :'chl';
select lives_ok(format($$ select pg_temp.assign(%L, %L) $$, :'chl', :'second'),
                'quality.c10.second_referee_differs_and_is_unconflicted: an eligible same-field Referee is assigned');

-- Parties read the challenge; the original Referee and others do not (16 §6.2).
select tests.act_as_practitioner(:'author');
select is((select count(*)::int from quality.challenges where id = :'chl'), 1, 'quality.rls.challenges_challenger_reads');
select tests.act_as_practitioner(:'second');
select is((select count(*)::int from quality.challenges where id = :'chl'), 1, 'quality.rls.challenges_second_referee_reads');
select is((select count(*)::int from quality.challenge_points where challenge_id = :'chl'), 2, 'quality.rls.challenge_points_second_referee_reads');
select is((select count(*)::int from quality.reviews where id = :'rv'), 1, 'quality.rls.reviews_second_referee_reads_challenged_review');
select is((select app.can_review_submission(submission_id) from quality.reviews where id = :'rv'), true,
          'quality.helpers.can_review_submission: the assigned second Referee reviews the submission');
select is(app.is_referee_for(:'fld'), true, 'quality.helpers.is_referee_for: an active qualification in the field');
select is(app.is_referee_for(:'fld2'), false, 'quality.helpers.is_referee_for: no qualification in another field');
select tests.act_as_practitioner(:'referee');
select is((select count(*)::int from quality.challenges where id = :'chl'), 0, 'quality.rls.challenges_original_referee_denied (D-40: sees outcomes through 22, not the challenge)');
select tests.act_as_practitioner(:'other');
select is((select count(*)::int from quality.challenges), 0, 'quality.rls.challenges_other_practitioner_denied');
select is(app.can_review_submission((select submission_id from quality.reviews where id = :'rv')), false,
          'quality.helpers.can_review_submission: anyone else is not a reviewer');
select is(app.is_referee_for(:'fld'), false, 'quality.helpers.is_referee_for: no qualification, no Referee capability');
select tests.act_as_staff(:'qa');
select is((select count(*)::int from quality.challenges where id = :'chl'), 1, 'quality.rls.challenges_staff_with_grant_reads');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from quality.challenges), 0, 'quality.rls.challenges_lab_denied (C20: labs never see who challenged)');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Decisions: by the assigned second Referee, towards acceptance, addressing every point (C10, C5)
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.decision(p_challenge uuid, p_by uuid, p_outcome text, p_new text, p_effect text) returns void language sql as $$
  insert into quality.challenge_decisions (lab_org_id, challenge_id, outcome, decided_by_practitioner_id, decided_by_role,
    new_decision, effect_on_assessment, decision_record_id, on_time)
  select lab_org_id, id, p_outcome, p_by, 'second_referee', p_new, p_effect, gen_random_uuid(), true
    from quality.challenges where id = p_challenge;
$$;
create function pg_temp.close_decided(p_challenge uuid) returns void language plpgsql as $$
begin
  update quality.challenges set status = 'decided', decided_at = now() where id = p_challenge;
  set constraints quality.challenges__completeness immediate;
end $$;
grant execute on all functions in schema pg_temp to public;

select throws_like(format($$ select pg_temp.decision(%L, %L, 'overturned', 'approved', 'accepted') $$, :'chl', :'excluded'),
                   'QUALITY.CONFLICT_OF_INTEREST%', 'quality.c10.second_referee_differs_and_is_unconflicted: only the assigned second Referee decides');
select throws_like(format($$ select pg_temp.decision(%L, %L, 'revised', 'not_accepted', 'none') $$, :'chl', :'second'),
                   'QUALITY.CHALLENGE_MOVES_AWAY_FROM_ACCEPTANCE%', 'quality.c5.challenge_never_moves_away_from_acceptance: rework never becomes not accepted');
create function pg_temp.decide_unaddressed() returns void language plpgsql as $$
begin
  perform pg_temp.decision(current_setting('t.chl')::uuid, current_setting('t.second')::uuid, 'overturned', 'approved', 'accepted');
  perform pg_temp.close_decided(current_setting('t.chl')::uuid);
end $$;
grant execute on all functions in schema pg_temp to public;
select set_config('t.chl', :'chl', true), set_config('t.second', :'second', true);
select throws_like($$ select pg_temp.decide_unaddressed() $$, 'QUALITY.DECISION_MUST_ADDRESS_EVERY_POINT%',
                   'quality.c10.decision_addresses_every_point: points without outcome and reasoning block the decision');
update quality.challenge_points set outcome = 'overturned', outcome_reasoning = 'Clause 4.2 permits the paediatric dose; the issue does not apply.'
 where challenge_id = :'chl' and point_kind = 'issue';
select throws_like($$ select pg_temp.decide_unaddressed() $$, 'QUALITY.DECISION_MUST_ADDRESS_EVERY_POINT%',
                   'quality.c10.decision_addresses_every_point: one unaddressed point is enough to block');
update quality.challenge_points set outcome = 'upheld', outcome_reasoning = 'The overall outcome follows the issue.'
 where challenge_id = :'chl' and point_kind = 'overall_outcome';
select throws_like($$ select pg_temp.decide_unaddressed() $$, 'QUALITY.DECISION_OUTCOME_INCONSISTENT%',
                   'quality.c10.decision_addresses_every_point: the overall outcome follows from the points');
update quality.challenge_points set outcome = 'overturned', outcome_reasoning = 'With the issue withdrawn nothing must be fixed; the submission is accepted.'
 where challenge_id = :'chl' and point_kind = 'overall_outcome';
create function pg_temp.decide_complete() returns void language plpgsql as $$
begin
  perform pg_temp.decide_unaddressed();
  update quality.review_issues set status = 'withdrawn', withdrawn_reason = 'overturned_on_challenge' where id = '01920000-0000-7000-8000-0000000015a1';
  update quality.submission_assessments set status = 'accepted', accepted_via = 'challenge_outcome', decided_at = now()
   where id = current_setting('t.a')::uuid;
end $$;
grant execute on all functions in schema pg_temp to public;
select set_config('t.a', :'a', true);
update quality.review_issues set status = 'challenged' where id = '01920000-0000-7000-8000-0000000015a1';
select lives_ok($$ select pg_temp.decide_complete() $$,
                'quality.c10.decision_addresses_every_point: every point decided with reasoning, rework withdrawn, assessment accepted');
select is((select status from quality.submission_assessments where id = :'a'), 'accepted',
          'quality.c5.challenge_never_moves_away_from_acceptance: an overturned rework request ends in acceptance (C5)');
select throws_like(format($$ update quality.challenge_points set outcome_reasoning = 'Changed later.' where challenge_id = %L and point_kind = 'issue' $$, :'chl'),
                   'QUALITY.CHALLENGE_POINTS_FROZEN%', 'quality.challenge_points.frozen_after_decision');
select throws_like(format($$ select pg_temp.decision(%L, %L, 'upheld', null, 'none') $$, :'chl', :'second'),
                   'QUALITY.CHALLENGE_NOT_ASSIGNED%', 'quality.challenge_decisions.one_per_challenge: a decided challenge takes no second decision');
select * from tests.assert_append_only('quality.challenge_decisions');

-- C5 on an accepted submission: a challenge changes band and record, never acceptance.
select pg_temp.assessment() as b \gset
update quality.submission_assessments set status = 'in_review' where id = :'b';
select pg_temp.review(:'b', :'referee', :'rfq') as rv_b \gset
select pg_temp.decide(:'rv_b', 'approved', 'approaching');
select set_config('t.rv', :'rv_b', true);
select pg_temp.challenge() as chl_b \gset
insert into quality.challenge_points (lab_org_id, challenge_id, point_kind, criterion_key) values (:'lab_a', :'chl_b', 'criterion_band', 'reasoning');
update quality.challenges set status = 'submitted', submitted_at = now(), sla_clock_id = pg_temp.clock() where id = :'chl_b';
select pg_temp.assign(:'chl_b', :'second');
select throws_like(format($$ select pg_temp.decision(%L, %L, 'revised', 'rework_requested', 'none') $$, :'chl_b', :'second'),
                   'QUALITY.CHALLENGE_MOVES_AWAY_FROM_ACCEPTANCE%', 'quality.c5.challenge_never_moves_away_from_acceptance: an accepted submission is never sent back to rework');
select throws_like(format($$ select pg_temp.decision(%L, %L, 'revised', 'approved', 'rework_reduced') $$, :'chl_b', :'second'),
                   'QUALITY.CHALLENGE_MOVES_AWAY_FROM_ACCEPTANCE%', 'quality.c5.challenge_never_moves_away_from_acceptance: an accepted submission takes no assessment effect');
select lives_ok(format($$ select pg_temp.decision(%L, %L, 'revised', 'approved', 'none') $$, :'chl_b', :'second'),
                'quality.c5.challenge_never_moves_away_from_acceptance: band revised, acceptance and pay unchanged');
select throws_like(format($$ update quality.submission_assessments set status = 'rework_requested' where id = %L $$, :'b'),
                   'QUALITY.ACCEPTED_IS_TERMINAL%', 'quality.c5.accepted_is_terminal: the challenge outcome cannot reopen acceptance');

select * from tests.assert_cross_tenant_denied('quality.challenges', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('quality.challenge_points', :'lab_a', :'lab_b');

select * from finish();
rollback;
