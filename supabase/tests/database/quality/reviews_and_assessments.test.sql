-- Submission assessments, reviews, review issues, issue messages and quality texts (16 §2.2, §3.1–§3.3, §6.2,
-- §10.1): quality.c5.accepted_is_terminal, quality.c10.referee_must_be_field_qualified,
-- quality.c10.every_decisive_review_is_challengeable, quality.c3.clause_must_belong_to_pinned_version (database part:
-- the pinned version travels from assessment to review and issue; clause membership in that version is the
-- command's check through 13), quality.rework.cap_escalates, quality.sampling.immutable_and_reproducible,
-- quality.double_blind_is_non_decisive, quality.issues.never_deleted_after_seen, RLS by audience and cross-tenant.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(80);

\set fld '01920000-0000-7000-8000-00000000f001'
\set fld2 '01920000-0000-7000-8000-00000000f002'
\set sv '01920000-0000-7000-8000-0000000005a1'
\set sv2 '01920000-0000-7000-8000-0000000005a2'
\set eng '01920000-0000-7000-8000-00000000e001'
\set prj '01920000-0000-7000-8000-00000000d001'
\set pol '01920000-0000-7000-8000-00000000a001'
\set a1 '01920000-0000-7000-8000-00000000a101'
\set r1 '01920000-0000-7000-8000-00000000b101'

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as author \gset
select tests.make_practitioner('referee') as referee \gset
select tests.make_practitioner('referee') as referee2 \gset
select tests.make_practitioner() as other \gset
select tests.make_staff(array['qa_lead']) as qa \gset
select tests.make_staff(array['support_agent']) as support \gset

-- Referee qualifications (inserted proposed, then activated as QualifyReferee does).
create function pg_temp.qualify(p_prc uuid, p_field uuid) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into quality.referee_qualifications (practitioner_id, field_id, level_source, basis)
  values (p_prc, p_field, 'referee', '{}') returning id into v;
  update quality.referee_qualifications set status = 'active', qualified_at = now(), decision_record_id = gen_random_uuid() where id = v;
  return v;
end $$;
select pg_temp.qualify(:'referee', :'fld') as rfq \gset
select pg_temp.qualify(:'referee2', :'fld') as rfq2 \gset
select pg_temp.qualify(:'other', :'fld2') as rfq_other_field \gset
select pg_temp.qualify(:'author', :'fld') as rfq_author \gset

insert into quality.review_policies (id, lab_org_id, project_id, engagement_id, version_no, sample_rate_bps,
  ramp_up_full_review_count, post_release_full_review_count, dual_author_rate_bps, authors_per_overlap_item,
  referee_double_review_rate_bps, gold_injection_rate_bps, gold_item_max_exposures, rework_round_cap,
  challenge_window_days, issue_categories, calibration_round_size, calibration_threshold_count, sampling_key_version)
values (:'pol', :'lab_a', :'prj', :'eng', 1, 2000, 10, 3, 1000, 2, 500, 200, 50, 2, 7,
        '[{"key":"accuracy","label":"Accuracy"},{"key":"clarity","label":"Clarity"}]', 10, 7, 1);
update quality.review_policies set status = 'active', effective_from = now() where id = :'pol';

-- Inserts an assessment; p_extra overrides columns.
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
  return (v ->> 'id')::uuid;
end $$;
-- Inserts a review of an assessment by a referee; p_extra overrides columns.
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
grant execute on all functions in schema pg_temp to public;
select set_config('t.lab_a', :'lab_a', true), set_config('t.eng', :'eng', true), set_config('t.author', :'author', true),
       set_config('t.fld', :'fld', true), set_config('t.sv', :'sv', true), set_config('t.pol', :'pol', true);

select pg_temp.assessment(jsonb_build_object('id', :'a1')) as a1_id \gset
update quality.submission_assessments set status = 'in_review' where id = :'a1';

-- ---------------------------------------------------------------------------------------------------------
-- C10: only an active, field-qualified Referee reviews; never the author (Q-INV-1)
-- ---------------------------------------------------------------------------------------------------------
select lives_ok(format($$ select pg_temp.review(%L, %L, %L, '{"id":"%s"}') $$, :'a1', :'referee', :'rfq', :'r1'),
                'quality.c10.referee_must_be_field_qualified: an active Referee in the item''s field starts a review');
select throws_like(format($$ select pg_temp.review(pg_temp.assessment(), %L, %L) $$, :'other', :'rfq'),
                   'QUALITY.REFEREE_NOT_QUALIFIED%', 'quality.c10.referee_must_be_field_qualified: another practitioner''s qualification is refused');
select throws_like(format($$ select pg_temp.review(pg_temp.assessment(), %L, %L) $$, :'other', :'rfq_other_field'),
                   'QUALITY.REFEREE_NOT_QUALIFIED%', 'quality.c10.referee_must_be_field_qualified: a qualification in another field is refused');
select lives_ok(format($$ select pg_temp.review(pg_temp.assessment(), %L, %L, '{"is_adjacent_field":true}') $$, :'other', :'rfq_other_field'),
                'quality.c10.referee_must_be_field_qualified: the parent-field fallback is allowed only when disclosed on the review');
update quality.referee_qualifications set status = 'suspended', suspended_by_restriction_id = gen_random_uuid() where id = :'rfq2';
select throws_like(format($$ select pg_temp.review(pg_temp.assessment(), %L, %L) $$, :'referee2', :'rfq2'),
                   'QUALITY.REFEREE_NOT_QUALIFIED%', 'quality.c10.referee_must_be_field_qualified: a suspended qualification reviews nothing');
update quality.referee_qualifications set status = 'active' where id = :'rfq2';
select throws_like(format($$ select pg_temp.review(pg_temp.assessment(), %L, %L) $$, :'author', :'rfq_author'),
                   '%ck_reviews__not_own_work%', 'quality.c10.referee_must_be_field_qualified: never the author''s own work (D-55)');
select throws_like($$ update quality.referee_qualifications set status = 'proposed' where id = (select id from quality.referee_qualifications limit 1) $$,
                   'QUALITY.INVALID_TRANSITION%', 'quality.referee_qualifications.state_machine: no return to proposed');

-- ---------------------------------------------------------------------------------------------------------
-- C3: the pinned Standard version travels from the submission to the review and its issues (Q-INV-4)
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format($$ select pg_temp.review(pg_temp.assessment(), %L, %L, '{"standard_version_id":"%s"}') $$, :'referee', :'rfq', :'sv2'),
                   'QUALITY.PIN_MISMATCH%', 'quality.c3.clause_must_belong_to_pinned_version: a review uses the submission''s pinned version');
select throws_like(format($$ update quality.reviews set standard_version_id = %L where id = %L $$, :'sv2', :'r1'),
                   'QUALITY.REVIEW_IDENTITY_IMMUTABLE%', 'quality.c3.clause_must_belong_to_pinned_version: the pin of a review never changes');

create function pg_temp.issue(p_review uuid, p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v jsonb; r quality.reviews;
begin
  select * into r from quality.reviews where id = p_review;
  v := jsonb_build_object('id', gen_random_uuid(), 'lab_org_id', r.lab_org_id, 'review_id', r.id,
         'issue_no', coalesce((select max(issue_no) from quality.review_issues where review_id = r.id), 0) + 1,
         'anchor_kind', 'question', 'anchor', '{"question":"q1"}'::jsonb, 'anchor_schema_version', 1, 'category_key', 'accuracy',
         'clause_id', gen_random_uuid(), 'standard_version_id', r.standard_version_id, 'severity', 'must_fix',
         'comment', 'The rationale does not cite the clause that decides between the two responses for this kind of prompt here.',
         'status', 'draft', 'created_at', now(), 'updated_at', now(), 'lock_version', 0) || p_extra;
  insert into quality.review_issues select * from jsonb_populate_record(null::quality.review_issues, v);
  return (v ->> 'id')::uuid;
end $$;
grant execute on all functions in schema pg_temp to public;

select pg_temp.issue(:'r1') as iss1 \gset
select throws_like(format($$ select pg_temp.issue(%L, '{"standard_version_id":"%s"}') $$, :'r1', :'sv2'),
                   'QUALITY.PIN_MISMATCH%', 'quality.c3.clause_must_belong_to_pinned_version: an issue cites the pinned version');
select throws_like(format($$ select pg_temp.issue(%L, '{"category_key":"style"}') $$, :'r1'),
                   'QUALITY.UNKNOWN_CATEGORY%', 'quality.review_issues.category_from_policy: categories come from the review policy');
select throws_like(format($$ select pg_temp.issue(%L, '{"comment":"Too short to explain."}') $$, :'r1'),
                   '%ck_review_issues__must_fix_min_words%', 'quality.review_issues.must_fix_min_words: a must-fix issue explains itself in 15 words (W-05)');
select lives_ok(format($$ select pg_temp.issue(%L, '{"severity":"note","comment":"Fine."}') $$, :'r1'),
                'quality.review_issues.must_fix_min_words: a note may be short');

-- ---------------------------------------------------------------------------------------------------------
-- Sampling is immutable and consistent with the recorded draw (Q-INV-17)
-- ---------------------------------------------------------------------------------------------------------
select throws_like($$ select pg_temp.assessment('{"sampling_reason":"random","inclusion_probability_bps":2000,"sampling_draw_hex":"ffffffffffffffff","is_sampled":true}') $$,
                   '%ck_submission_assessments__random_draw%', 'quality.sampling.immutable_and_reproducible: a draw above π is not sampled');
select lives_ok($$ select pg_temp.assessment('{"sampling_reason":"random","inclusion_probability_bps":2000,"sampling_draw_hex":"0000000000000001","is_sampled":true}') $$,
                'quality.sampling.immutable_and_reproducible: a draw below π is sampled');
select is(quality.draw_below('3333333333333334', 2000), false,
          'quality.sampling.immutable_and_reproducible: u just above π = 0.2 is not sampled (exact integer comparison, §4.1 step 5)');
select is(quality.draw_below('3333333333333333', 2000), true,
          'quality.sampling.immutable_and_reproducible: u just below π = 0.2 is sampled');
select throws_like($$ select pg_temp.assessment('{"sampling_reason":"ramp_up","inclusion_probability_bps":5000}') $$,
                   '%ck_submission_assessments__forced_strata%', 'quality.sampling.immutable_and_reproducible: forced strata review at π = 1');
select throws_like(format($$ update quality.submission_assessments set inclusion_probability_bps = 5000 where id = %L $$, :'a1'),
                   'QUALITY.SAMPLING_IMMUTABLE%', 'quality.sampling.immutable_and_reproducible: the recorded π never changes');
select throws_like(format($$ update quality.submission_assessments set sampling_reason = 'random', sampling_draw_hex = '0000000000000001' where id = %L $$, :'a1'),
                   'QUALITY.SAMPLING_IMMUTABLE%', 'quality.sampling.immutable_and_reproducible: the stratum never changes');
select throws_like($$ select pg_temp.assessment('{"sampling_reason":"random","inclusion_probability_bps":2000,"sampling_draw_hex":"ffffffffffffffff","is_sampled":false,"status":"awaiting_review"}') $$,
                   '%ck_submission_assessments__unsampled_states%', 'quality.sampling.immutable_and_reproducible: an unsampled revision is never queued for review');

-- ---------------------------------------------------------------------------------------------------------
-- C10: every decisive review opens a challenge window (deferred check at commit)
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.decide_without_window() returns void language plpgsql as $$
begin
  update quality.reviews set status = 'decided', decision = 'approved', band = 'meets', outcome_type = 'approved', decided_at = now()
   where id = current_setting('t.r1')::uuid;
  set constraints quality.reviews__challengeable immediate;
end $$;
create function pg_temp.decide_with_window() returns void language plpgsql as $$
begin
  update quality.reviews set status = 'decided', decision = 'approved', band = 'meets', outcome_type = 'approved', decided_at = now()
   where id = current_setting('t.r1')::uuid;
  update quality.review_issues set status = 'open' where review_id = current_setting('t.r1')::uuid and deleted_at is null and severity = 'note';
  update quality.submission_assessments set challenge_window_closes_at = now() + interval '7 days' where id = current_setting('t.a1')::uuid;
  update quality.submission_assessments set status = 'accepted', accepted_via = 'referee_approval', decided_at = now() where id = current_setting('t.a1')::uuid;
  set constraints quality.reviews__challengeable immediate;
end $$;
grant execute on all functions in schema pg_temp to public;
select set_config('t.r1', :'r1', true), set_config('t.a1', :'a1', true);
select throws_like($$ select pg_temp.decide_without_window() $$, 'QUALITY.REVIEW_NOT_CHALLENGEABLE%',
                   'quality.c10.every_decisive_review_is_challengeable: a decision without a challenge window fails at commit');
select lives_ok($$ select pg_temp.decide_with_window() $$,
                'quality.c10.every_decisive_review_is_challengeable: a decision opens a window of at least challenge_window_days');
select throws_like(format($$ update quality.reviews set band = 'exceeds' where id = %L $$, :'r1'),
                   'QUALITY.REVIEW_DECIDED_IMMUTABLE%', 'quality.reviews.decided_immutable: decision columns freeze once decided');
select lives_ok(format($$ update quality.reviews set work_session_id = gen_random_uuid() where id = %L $$, :'r1'),
                'quality.c1.referee_work_has_work_session: 15 may attach the paid review session after the decision (R-038)');

-- ---------------------------------------------------------------------------------------------------------
-- C5: accepted is terminal (Q-INV-3)
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format($$ update quality.submission_assessments set status = 'rework_requested' where id = %L $$, :'a1'),
                   'QUALITY.ACCEPTED_IS_TERMINAL%', 'quality.c5.accepted_is_terminal: no transition leaves accepted');
select throws_like(format($$ update quality.submission_assessments set status = 'excluded', excluded_reason = 'brief_voided' where id = %L $$, :'a1'),
                   'QUALITY.ACCEPTED_IS_TERMINAL%', 'quality.c5.accepted_is_terminal: an accepted submission is never excluded');
select throws_like(format($$ update quality.submission_assessments set accepted_via = 'auto_accept' where id = %L $$, :'a1'),
                   'QUALITY.ACCEPTED_IS_TERMINAL%', 'quality.c5.accepted_is_terminal: the acceptance facts never change');
select lives_ok(format($$ update quality.submission_assessments set length_rate_ln = 1.5 where id = %L $$, :'a1'),
                'quality.c5.accepted_is_terminal: late facts (session length rate) may still arrive');
select throws_like(format($$ delete from quality.submission_assessments where id = %L $$, :'a1'),
                   'QUALITY.NEVER_DELETED%', 'quality.c5.accepted_is_terminal: an assessment is never deleted');
select throws_like($$ select pg_temp.assessment('{"status":"accepted","accepted_via":"auto_accept","decided_at":"2026-10-08T10:00:00Z"}') $$,
                   '%ck_submission_assessments__auto_accept%', 'quality.c5.accepted_is_terminal: only an unsampled revision is auto-accepted');
select lives_ok($$ select pg_temp.assessment('{"status":"accepted","accepted_via":"auto_accept","decided_at":"2026-10-08T10:00:00Z","sampling_reason":"random","inclusion_probability_bps":2000,"sampling_draw_hex":"ffffffffffffffff","is_sampled":false}') $$,
                'quality.c5.accepted_is_terminal: an unsampled revision is accepted on submission');

-- ---------------------------------------------------------------------------------------------------------
-- Rework cap escalates (D-48, Q-INV-15)
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.assessment() as base \gset
select pg_temp.assessment(jsonb_build_object('previous_assessment_id', :'base', 'rework_round', 2, 'revision_no', 3,
                                             'sampling_reason', 'rework_resubmission')) as at_cap \gset
update quality.submission_assessments set status = 'in_review' where id = :'at_cap';
select pg_temp.review(:'at_cap', :'referee', :'rfq') as rv_cap \gset
select pg_temp.issue(:'rv_cap') as iss_cap \gset
select throws_like(format($$ update quality.reviews set status = 'decided', decision = 'rework_requested', band = 'below',
                             outcome_type = 'returned_for_rework', decided_at = now() where id = %L $$, :'rv_cap'),
                   'QUALITY.REWORK_CAP_REACHED%', 'quality.rework.cap_escalates: a rework request at the cap is refused');
select lives_ok(format($$ update quality.reviews set status = 'decided', decision = 'escalated', escalation_reason = 'rework_cap_reached',
                          escalated_to = 'second_referee', outcome_type = 'escalated', decided_at = now() where id = %L $$, :'rv_cap'),
                'quality.rework.cap_escalates: at the cap the review escalates with reason rework_cap_reached');
select throws_like(format($$ select pg_temp.assessment('{"previous_assessment_id":"%s","rework_round":3,"revision_no":4,"sampling_reason":"rework_resubmission"}') $$, :'base'),
                   'QUALITY.REWORK_CAP_ESCALATES%', 'quality.rework.cap_escalates: a revision over the cap is not queued for another rework');
select lives_ok(format($$ select pg_temp.assessment('{"previous_assessment_id":"%s","rework_round":3,"revision_no":4,"sampling_reason":"rework_resubmission","status":"escalated"}') $$, :'base'),
                'quality.rework.cap_escalates: a revision over the cap enters as escalated');

-- ---------------------------------------------------------------------------------------------------------
-- Q-INV-7: a double-blind review is non-decisive and invisible to the author
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format($$ select pg_temp.review(%L, %L, %L, '{"review_kind":"double_blind"}') $$, :'base', :'referee2', :'rfq2'),
                   '%ck_reviews__is_decisive%', 'quality.double_blind_is_non_decisive: a double-blind review cannot be decisive');
select pg_temp.review(:'base', :'referee2', :'rfq2', '{"review_kind":"double_blind","is_decisive":false}') as rv_db \gset
select throws_like(format($$ update quality.reviews set status = 'decided', decision = 'not_accepted', decided_at = now() where id = %L $$, :'rv_db'),
                   '%ck_reviews__%', 'quality.double_blind_is_non_decisive: a double-blind review never decides an outcome');
update quality.reviews set status = 'decided', decision = 'approved', decided_at = now() where id = :'rv_db';
select tests.act_as_practitioner(:'author');
select is((select count(*)::int from quality.reviews where id = :'rv_db'), 0,
          'quality.double_blind_is_non_decisive: the author never sees a double-blind review');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Issues seen by the author are never deleted or edited, only withdrawn with a reason (Q-INV-14)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_practitioner(:'author');
select is((select count(*)::int from quality.review_issues where review_id = :'rv_cap'), 0,
          'quality.issues.never_deleted_after_seen: the author does not see a draft issue');
select tests.act_as_practitioner(:'referee');
select is((select count(*)::int from quality.review_issues where review_id = :'rv_cap'), 1,
          'quality.rls.review_issues_referee_reads_drafts');
select tests.reset_actor();
select is((select status from quality.review_issues where id = :'iss1'), 'draft', 'quality.review_issues.fixture: must-fix issue stays a draft');
update quality.review_issues set status = 'open' where id = :'iss1';
select throws_like(format($$ delete from quality.review_issues where id = %L $$, :'iss1'),
                   'QUALITY.NEVER_DELETED%', 'quality.issues.never_deleted_after_seen: an issue is never deleted');
select throws_like(format($$ update quality.review_issues set comment = comment || ' Edited.' where id = %L $$, :'iss1'),
                   'QUALITY.ISSUE_FROZEN%', 'quality.issues.never_deleted_after_seen: a seen issue is never edited');
select throws_like(format($$ update quality.review_issues set deleted_at = now() where id = %L $$, :'iss1'),
                   'QUALITY.ISSUE_FROZEN%', 'quality.issues.never_deleted_after_seen: a seen issue is never soft-deleted');
select throws_like(format($$ update quality.review_issues set status = 'withdrawn', withdrawn_reason = 'no' where id = %L $$, :'iss1'),
                   '%ck_review_issues__withdrawn_reason%', 'quality.issues.never_deleted_after_seen: withdrawal needs a reason of 10 characters');
select lives_ok(format($$ update quality.review_issues set status = 'withdrawn', withdrawn_reason = 'Misread the clause on re-check.' where id = %L $$, :'iss1'),
                'quality.issues.never_deleted_after_seen: the Referee withdraws a seen issue with a reason');
select throws_like(format($$ update quality.review_issues set status = 'open' where id = %L $$, :'iss1'),
                   'QUALITY.INVALID_TRANSITION%', 'quality.review_issues.state_machine: withdrawn is terminal');

-- Thread messages: append-only, bodies by hash in the erasable companion (00 §8.4).
insert into quality.quality_texts (text_sha256, lab_org_id, body)
values (quality.sha256_hex('I applied clause 4.2 as written.'), :'lab_a', 'I applied clause 4.2 as written.');
insert into quality.issue_messages (lab_org_id, issue_id, author_kind, author_user_id, message_kind, body_sha256)
values (:'lab_a', :'iss1', 'author', tests.practitioner_user(:'author'), 'reply', quality.sha256_hex('I applied clause 4.2 as written.'));
select throws_like($$ insert into quality.quality_texts (text_sha256, body) values (repeat('a', 64), 'Body that does not match.') $$,
                   '%ck_quality_texts__hash_matches%', 'quality.quality_texts.hash_matches_body');
select * from tests.assert_append_only('quality.issue_messages');
select tests.act_as_writer('quality');
select throws_like(format($$ update quality.quality_texts set body = '', erased_at = now() where text_sha256 = %L $$, quality.sha256_hex('I applied clause 4.2 as written.')),
                   '%', 'quality.quality_texts.only_retention_erases: the writer cannot redact');
select tests.act_as_retention();
select lives_ok(format($$ update quality.quality_texts set body = '', erased_at = now() where text_sha256 = %L $$, quality.sha256_hex('I applied clause 4.2 as written.')),
                'quality.quality_texts.only_retention_erases: app_retention redacts the body, the hash stays');
select throws_like($$ delete from quality.quality_texts $$, '%', 'quality.quality_texts.only_retention_erases: rows are never deleted');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- RLS by audience (16 §6.2)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_practitioner(:'author');
select ok((select count(*)::int from quality.submission_assessments) >= 1, 'quality.rls.submission_assessments_author_reads_own');
select is((select count(*)::int from quality.reviews where id = :'r1'), 1, 'quality.rls.reviews_author_reads_decided_decisive');
select is((select count(*)::int from quality.reviews where id = :'rv_cap'), 1, 'quality.rls.reviews_author_reads_escalation_decision');
select tests.act_as_practitioner(:'other');
select is((select count(*)::int from quality.submission_assessments where id = :'a1'), 0, 'quality.rls.submission_assessments_other_practitioner_denied');
select is((select count(*)::int from quality.reviews where id = :'r1'), 0, 'quality.rls.reviews_other_practitioner_denied');
select tests.act_as_practitioner(:'referee');
select is((select count(*)::int from quality.submission_assessments where id = :'a1'), 1, 'quality.rls.submission_assessments_reviewer_reads');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from quality.reviews where id = :'r1'), 1, 'quality.rls.reviews_lab_content_reads_decided');
select is((select count(*)::int from quality.review_policies), 1, 'quality.rls.review_policies_lab_reads');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_engineer'), :'lab_a');
select is((select count(*)::int from quality.reviews), 0, 'quality.rls.reviews_lab_without_content_read_denied');
select ok((select count(*)::int from quality.submission_assessments) >= 1, 'quality.rls.submission_assessments_lab_quality_read');
select tests.act_as_staff(:'qa');
select is((select count(*)::int from quality.reviews where id = :'r1'), 1, 'quality.rls.reviews_staff_with_grant_reads');
select tests.act_as_staff(:'support');
select is((select count(*)::int from quality.reviews), 0, 'quality.rls.reviews_staff_without_grant_denied');
select tests.act_as_anon();
select throws_ok($$ select * from quality.reviews $$, '42501', null, 'quality.rls.reviews_anon_denied');
select tests.reset_actor();

select * from tests.assert_cross_tenant_denied('quality.submission_assessments', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('quality.reviews', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('quality.review_issues', :'lab_a', :'lab_b');

select * from finish();
rollback;
