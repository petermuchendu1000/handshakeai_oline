-- 18 account reviews, restrictions, appeals and appeal decisions: X5/X6 guards, scope catalogue (R-110), access
-- mode (D-04), conflict exclusions (STD-4, STD-12), one live appeal (STD-14), verbatim reasoning (STD-8) and the
-- overturn remedy set (STD-11).
begin;
create extension if not exists pgtap with schema extensions;
select plan(49);

select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc_other \gset
select tests.make_staff(array['ts_lead']) as lead \gset
select tests.make_staff(array['legal_approver']) as legal \gset
select tests.make_staff(array['appeals_reviewer']) as rev \gset
select tests.make_staff(array['appeals_reviewer']) as rev_conflicted \gset
select tests.make_staff(array['appeals_lead']) as alead \gset

-- Taxonomy: RESTRICT/account_sharing may restrict any scope; publish version 1 (18 §3.7). Migration
-- 20261010590000 already gives every RESTRICT code the full scope catalogue and `finish_and_pay`, and a published
-- version is frozen (reason_codes__freeze), so this edit applies only while version 1 is still a draft.
update standing.reason_codes c set allowed_scopes = '{engagement,new_briefs,referee,account}', in_flight_policy = 'finish_and_pay'
  from standing.reason_code_versions v
 where v.id = c.reason_code_version_id and v.status = 'draft' and c.family = 'RESTRICT' and c.code = 'account_sharing';
-- Taxonomy v1 is published by migration 20261010590000; this stays for older databases and is a no-op once it is
-- (a published version is frozen, so the update must not touch it).
update standing.reason_code_versions set status = 'published', effective_from = now() - interval '1 minute' where version_no = 1 and status = 'draft';

-- C4.permitted_interim_scopes (35 R-108): approved by a second person. The next version after any seeded proposal
-- (20261009000600 seeds version 1 as `proposed`), approved by id so the seeded proposal stays untouched.
select tests.act_as_writer('ops');
insert into ops.commitment_parameters (param_key, commitment_id, version_no, value, value_type, is_weakening, effective_from,
                                       rationale_sha256, proposed_by)
values ('C4.permitted_interim_scopes', (select id from ops.commitments where code = 'C4'),
        (select coalesce(max(version_no), 0) + 1 from ops.commitment_parameters where param_key = 'C4.permitted_interim_scopes'),
        '["new_briefs","engagement","referee"]', 'list', false, now(), repeat('a', 64), :'lead')
returning id as interim_scopes_param \gset
update ops.commitment_parameters set status = 'approved', approved_by = :'legal', approved_at = now(), dr_id = gen_random_uuid()
 where id = :'interim_scopes_param';
select tests.reset_actor();

-- Evidence.
insert into platform.files (id, bucket, object_path, path_scope, practitioner_id, owner_module, owner_type, owner_id,
                            classification, declared_mime_type, max_size_bytes, size_bytes, sha256, status, scan_status)
values ('0192f2a0-0000-7000-8000-0000000a0001', 'evidence', 'p/' || :'prc' || '/standing/evidence_item/0192f2a0-0000-7000-8000-0000000a0001/f',
        'practitioner', :'prc', 'standing', 'evidence_item', '0192f2a0-0000-7000-8000-0000000a0001', 'pii_indirect', 'application/pdf',
        1000000, 100, repeat('5', 64), 'available', 'clean');
select tests.act_as_writer('standing');
select evidence_item_id as evd from standing.attach_evidence(jsonb_build_object(
  'fileId', '0192f2a0-0000-7000-8000-0000000a0001', 'source', 'ts_case', 'mediaKind', 'document',
  'capturedBy', jsonb_build_object('kind', 'staff', 'userId', :'lead'), 'subjectPractitionerId', :'prc')) \gset

-- OpenAccountReview with one linked hold.
select gen_random_uuid() as hold_id \gset
select account_review_id as arv, account_review_ref as arv_ref, decision_record_id as arv_dr
  from standing.open_account_review(jsonb_build_object(
    'practitionerId', :'prc', 'kind', 'review', 'category', 'account_sharing',
    'origin', jsonb_build_object('module', 'ops', 'refType', 'ts_case', 'refId', gen_random_uuid()),
    'openedByRole', 'ts_lead', 'respondByAt', now() + interval '10 days', 'decisionPromisedOn', current_date + 20,
    'reasoning', 'Two identities submitted work from the same account on brief B-1 during the same week.',
    'linkedHoldIds', jsonb_build_array(:'hold_id'),
    'reasons', jsonb_build_array(jsonb_build_object('reasonCode', 'RESTRICT/account_sharing',
       'sentence', 'Work on brief B-1 was submitted from two different devices and identities on 3 March.',
       'clauseRef', 'PA 7.2', 'resolutionHint', 'Tell us who completed the work and how the account was used.',
       'evidence', jsonb_build_array(jsonb_build_object('evidenceItemId', :'evd', 'visible', true)))),
    'snapshot', jsonb_build_object('templateVersionId', gen_random_uuid(), 'channel', 'page', 'text', 'We opened a review of your account.'),
    'actor', jsonb_build_object('kind', 'staff', 'userId', :'lead', 'role', 'ts_lead'),
    'commandExecutionId', gen_random_uuid())) \gset
select tests.reset_actor();

select is((select status from standing.account_reviews where id = :'arv'), 'open', 'standing.open_account_review: the review opens with its DR');
select is((select count(*)::int from standing.account_review_reasons where account_review_id = :'arv'), 1,
          'standing.open_account_review: each reason is recorded with its citation');

-- ImposeRestriction input; each case below breaks one thing (X5, STD-3).
create temp table rin on commit drop as
select jsonb_build_object(
  'accountReviewId', :'arv', 'scope', 'new_briefs', 'kind', 'interim', 'reviewOn', current_date + 10,
  'reasonCode', 'RESTRICT/account_sharing',
  'reasoning', 'The account was used by two identities on brief B-1; new briefs are paused while we review.',
  'evidence', jsonb_build_array(jsonb_build_object('evidenceItemId', :'evd', 'visible', true)),
  'actor', jsonb_build_object('kind', 'staff', 'userId', :'lead', 'role', 'ts_lead'),
  'secondApproverUserId', :'legal', 'secondApproverRole', 'legal_approver',
  'snapshot', jsonb_build_object('templateVersionId', gen_random_uuid(), 'channel', 'page', 'text', 'New briefs are paused while we review.')) as j;
grant select on rin to public;
create function pg_temp.impose(p_patch jsonb) returns uuid language plpgsql as $$
declare
  v jsonb := (select j from rin) || jsonb_build_object('commandExecutionId', gen_random_uuid());
  k text;
  r uuid;
begin
  for k in select jsonb_object_keys(p_patch) loop
    if p_patch -> k = 'null'::jsonb then v := v - k; else v := v || jsonb_build_object(k, p_patch -> k); end if;
  end loop;
  perform set_config('role', 'writer_standing', true);
  select restriction_id into r from standing.impose_restriction(v);
  perform set_config('role', 'none', true);
  return r;
end $$;
grant execute on function pg_temp.impose(jsonb) to public;

select throws_like(format($$ select pg_temp.impose(jsonb_build_object('accountReviewId', %L)) $$, gen_random_uuid()),
                   'STANDING.REVIEW_ROUTE_REQUIRED%', 'standing.restriction_requires_reason_evidence_route: a restriction needs an open account review');
select throws_like($$ select pg_temp.impose('{"evidence":[]}') $$, 'STANDING.RESTRICTION_REQUIRES_EVIDENCE%',
                   'standing.restriction_requires_reason_evidence_route: a restriction cites at least one evidence item');
select throws_like(format($$ select pg_temp.impose(jsonb_build_object('evidence', jsonb_build_array(jsonb_build_object('evidenceItemId', %L, 'visible', false)))) $$, :'evd'),
                   'STANDING.RESTRICTION_REQUIRES_EVIDENCE%', 'standing.restriction_requires_reason_evidence_route: hidden evidence carries a redaction reason');
select throws_like($$ select pg_temp.impose('{"reasonCode":"RESTRICT/no_such_code"}') $$, 'STANDING.REASON_CODE_NOT_CURRENT%',
                   'standing.restriction_requires_reason_evidence_route: a restriction names a current reason code');
select throws_like($$ select pg_temp.impose('{"secondApproverUserId":null}') $$, 'STANDING.SECOND_APPROVER_REQUIRED%',
                   'standing.restriction_requires_reason_evidence_route: two different people approve a restriction');
select throws_like($$ select pg_temp.impose('{"actor":{"kind":"system","systemJob":"ops.auto"}}') $$, 'STANDING.AUTOMATED_ACTOR_NOT_ALLOWED%',
                   'standing.restriction_requires_reason_evidence_route: no automated restriction (AP4)');
select throws_like($$ select pg_temp.impose('{"scope":"account"}') $$, 'STANDING.INTERIM_SCOPE_NOT_PERMITTED%',
                   'standing.restriction_requires_reason_evidence_route: an interim restriction uses a permitted interim scope (R-108)');
select throws_like($$ select pg_temp.impose('{"scope":"everything"}') $$, 'STANDING.SCOPE_NOT_ALLOWED_FOR_REASON%',
                   'standing.restriction_requires_reason_evidence_route: the scope comes from the scope catalogue (R-110)');
select throws_like(format($$ select pg_temp.impose(jsonb_build_object('reviewOn', %L)) $$, current_date + 40),
                   'STANDING.REVIEW_ON_AFTER_DECISION_DATE%', 'standing.restriction_requires_reason_evidence_route: an interim restriction is reviewed by the promised decision date');
select throws_like($$ select pg_temp.impose('{"scope":"account","kind":"final"}') $$, 'STANDING.LEAST_RESTRICTIVE_NOTE_REQUIRED%',
                   'standing.restriction_requires_reason_evidence_route: an account-wide scope states why a narrower one does not do');
select throws_like($$ select pg_temp.impose('{"kind":"protective"}') $$, 'STANDING.PROTECTIVE_ONLY_FROM_LOCK%',
                   'standing.restriction_requires_reason_evidence_route: a protective restriction comes only from 25''s lock');

select pg_temp.impose('{}') as rst \gset
select ok((select status = 'active' and kind = 'interim' and scope = 'new_briefs' and imposed_dr_id is not null
             from standing.restrictions where id = :'rst'), 'standing.impose_restriction: a valid restriction is active with its DR');
select is((select requires_second_approver from standing.decision_action_types where action = 'RESTRICT/impose'), true,
          'standing.impose_restriction: RESTRICT/impose is a two-person action');
select is((select second_approver_user_id from standing.decision_records r join standing.restrictions x on x.imposed_dr_id = r.id
            where x.id = :'rst'), :'legal'::uuid, 'standing.impose_restriction: the DR names the second approver');
select is((select access_mode from standing.standing_statuses where practitioner_id = :'prc'), 'full',
          'standing.restricted_keeps_pay_and_standing_access: a new-briefs restriction keeps full access');

-- STD-15: scope never changes in place; superseding narrows only.
select tests.act_as_writer('standing');
select throws_like(format($$ update standing.restrictions set scope = 'account' where id = %L $$, :'rst'),
                   'STANDING.RESTRICTION_SCOPE_IMMUTABLE%', 'standing.restriction_scope_immutable: a restriction''s scope never changes in place');
select ok(tests.raises(format($$ delete from standing.restrictions where id = %L $$, :'rst')),
          'standing.restriction_scope_immutable: restrictions are never deleted');
select tests.reset_actor();
select throws_like(format($$ select pg_temp.impose(jsonb_build_object('scope', 'account', 'kind', 'final',
                             'leastRestrictiveNote', 'Narrower scopes did not stop the account sharing.', 'supersedesId', %L)) $$, :'rst'),
                   'STANDING.SUPERSEDE_MUST_NARROW%', 'standing.restriction_scope_immutable: a superseding restriction is never wider');

-- D-04, STD-9: an account restriction gives the limited shell; Pay, Standing, Help and Data stay reachable.
select pg_temp.impose(jsonb_build_object('scope', 'account', 'kind', 'final',
                      'leastRestrictiveNote', 'A narrower scope would not stop the account being shared.')) as rst_account \gset
select is((select access_mode from standing.standing_statuses where practitioner_id = :'prc'), 'limited_shell',
          'standing.restricted_keeps_pay_and_standing_access: an account restriction yields the limited shell, never none');
select ok((select bool_and(always_available_page_ids @> standing.rights_page_ids() and not (blocked_page_ids && standing.rights_page_ids()))
             from standing.restriction_scopes),
          'standing.restricted_keeps_pay_and_standing_access: no scope covers Help, Pay, Standing or Data routes (R-110)');
select throws_like($$ insert into standing.restriction_scopes (scope, label_key, effect, blocked_page_ids, always_available_page_ids, access_mode)
                      values ('engagement', 'x', 'engagement_work', '{E-29}', '{}', 'full') $$, '%',
                   'standing.restricted_keeps_pay_and_standing_access: the catalogue refuses a scope that blocks a rights route');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('standing.restrictions'), 2, 'standing.rls.restrictions_owner_reads_own');
select is(tests.visible_count('standing.account_reviews'), 1, 'standing.rls.account_reviews_owner_reads_own');
select tests.act_as_practitioner(:'prc_other');
select is(tests.visible_count('standing.restrictions'), 0, 'standing.rls.restrictions_other_practitioner_denied');
select tests.act_as_anon();
select is(tests.sqlstate_of('select count(*) from standing.account_reviews'), '42501', 'standing.rls.account_reviews_anon_denied');
select tests.reset_actor();

-- Appeal (level 1) on the review; SLA-APPEAL clock is mandatory (STD-7).
select tests.act_as_writer('standing');
select throws_like(format($$ insert into standing.appeals (ref, practitioner_id, subject_type, subject_id, account_review_id, original_dr_id,
                               review_level, origin, requires_field_qualification, submitted_at, decision_due_at)
                             values (%L, %L, 'account_review', %L, %L, %L, 1, 'practitioner_request', false, now(), now() + interval '10 days') $$,
                          :'arv_ref' || '-R1', :'prc', :'arv', :'arv', :'arv_dr'),
                   '%sla_clock_id%', 'standing.appeal_clock_started_on_submit: an appeal is never stored without its SLA-APPEAL clock');
insert into standing.appeals (ref, practitioner_id, subject_type, subject_id, account_review_id, original_dr_id, review_level, origin,
                              requires_field_qualification, submitted_at, sla_clock_id, decision_due_at)
values (:'arv_ref' || '-R1', :'prc', 'account_review', :'arv', :'arv', :'arv_dr', 1, 'practitioner_request', false, now(),
        gen_random_uuid(), now() + interval '10 days')
returning id as apl \gset
select throws_ok(format($$ insert into standing.appeals (ref, practitioner_id, subject_type, subject_id, account_review_id, original_dr_id,
                            review_level, origin, requires_field_qualification, submitted_at, sla_clock_id, decision_due_at)
                          values (%L, %L, 'account_review', %L, %L, %L, 1, 'default_review', false, now(), gen_random_uuid(), now()) $$,
                        :'arv_ref' || '-R2', :'prc', :'arv', :'arv', :'arv_dr'),
                 '23505', null, 'standing.one_live_appeal_per_subject_level: a second live level-1 appeal on the same subject is refused');
select lives_ok(format($$ select standing.compute_conflict_exclusions('appeal', %L,
                          jsonb_build_array(jsonb_build_object('userId', %L, 'rule', 'declared_conflict')), 'test') $$, :'apl', :'rev_conflicted'),
                'standing.compute_conflict_exclusions: computes the appeal''s exclusion set');
select tests.reset_actor();
select ok(exists (select 1 from standing.conflict_exclusions where case_type = 'appeal' and case_id = :'apl' and excluded_user_id = :'lead'
                     and rule = 'made_or_approved_original_dr'),
          'standing.appeal_decider_not_excluded: the original decider is excluded from the appeal');

-- STD-12: excluded reviewers never read case content.
select tests.act_as_staff(:'rev');
select is(tests.visible_count('standing.appeals', format('id = %L', :'apl')), 1, 'standing.excluded_reviewer_cannot_read_case: an unconflicted reviewer reads the appeal');
select tests.act_as_staff(:'rev_conflicted');
select is(tests.visible_count('standing.appeals', format('id = %L', :'apl')), 0, 'standing.excluded_reviewer_cannot_read_case: an excluded reviewer cannot read the appeal');
select is(tests.visible_count('standing.decision_records', format('case_type = %L and case_id = %L', 'appeal', :'apl')), 0,
          'standing.excluded_reviewer_cannot_read_case: nor the appeal''s decision records');
select tests.reset_actor();

-- Decision records for the decision (REVIEW/decide_appeal is staff-only and conflict-checked).
create function pg_temp.decide_dr(p_actor uuid, p_kind text, p_reasoning text) returns uuid language plpgsql as $$
declare r uuid;
begin
  perform set_config('role', 'writer_standing', true);
  select decision_record_id into r from standing.record_decision(jsonb_build_object(
    'action', 'REVIEW/decide_appeal', 'producerModule', 'standing', 'commandName', 'standing.PublishAppealDecision',
    'commandExecutionId', gen_random_uuid(),
    'actor', case when p_kind = 'system' then jsonb_build_object('kind', 'system', 'systemJob', 'standing.auto')
                  else jsonb_build_object('kind', 'staff', 'userId', p_actor, 'role', 'appeals_reviewer') end,
    'reasonCode', 'REVIEW/upheld', 'reasoning', p_reasoning,
    'subject', jsonb_build_object('type', 'appeal', 'id', current_setting('test.apl')::uuid),
    'subjectPractitionerId', current_setting('test.prc')::uuid,
    'case', jsonb_build_object('type', 'appeal', 'id', current_setting('test.apl')::uuid),
    'snapshot', jsonb_build_object('templateVersionId', gen_random_uuid(), 'channel', 'page', 'text', 'Your appeal was decided.')));
  perform set_config('role', 'none', true);
  return r;
end $$;
grant execute on function pg_temp.decide_dr(uuid, text, text) to public;
select set_config('test.apl', :'apl', true) as _a, set_config('test.prc', :'prc', true) as _p \gset

select throws_like($$ select pg_temp.decide_dr(null, 'system', 'The evidence shows the account was shared on brief B-1 that week.') $$,
                   'STANDING.ACTOR_KIND_NOT_ALLOWED%', 'standing.no_automated_appeal_decision: a system actor cannot decide an appeal');
select throws_like(format($$ select pg_temp.decide_dr(%L, 'staff', 'The evidence shows the account was shared on brief B-1 that week.') $$, :'rev_conflicted'),
                   'STANDING.ACTOR_EXCLUDED_BY_CONFLICT%', 'standing.appeal_decider_not_excluded: an excluded reviewer cannot record the decision');
select throws_like(format($$ select pg_temp.decide_dr(%L, 'staff', 'The evidence shows the account was shared on brief B-1 that week.') $$, :'lead'),
                   'STANDING.ACTOR_EXCLUDED_BY_CONFLICT%', 'standing.appeal_decider_not_excluded: the original decider cannot decide the appeal');
select pg_temp.decide_dr(:'rev', 'staff', 'The evidence shows the account was shared on brief B-1 that week.') as dec_dr \gset

select tests.act_as_writer('standing');
update standing.appeals set status = 'assigned', assigned_reviewer_user_id = :'rev', assigned_at = now() where id = :'apl';
select throws_like(format($$ insert into standing.appeal_decisions (appeal_id, status, outcome, grounds, reasoning_sha256, next_steps_sha256,
                               decided_by_user_id, published_at, dr_id)
                             values (%L, 'published', 'upheld', 'merits', repeat('0', 64), repeat('1', 64), %L, now(), %L) $$, :'apl', :'rev', :'dec_dr'),
                   'STANDING.REASONING_NOT_VERBATIM%', 'standing.reasoning_published_verbatim: the published reasoning hash equals the DR''s');
select throws_like(format($$ insert into standing.appeal_decisions (appeal_id, status, outcome, grounds, reasoning_sha256, next_steps_sha256,
                               decided_by_user_id, published_at, dr_id)
                             values (%L, 'published', 'upheld', 'merits', repeat('0', 64), repeat('1', 64), %L, now(), %L) $$, :'apl', :'rev', :'arv_dr'),
                   'STANDING.%', 'standing.no_automated_appeal_decision: a decision is published only with its reviewer''s REVIEW/decide_appeal DR');
select throws_like(format($$ insert into standing.appeal_decisions (appeal_id, status, outcome, grounds, reasoning_sha256, next_steps_sha256,
                               decided_by_user_id, published_at, dr_id)
                             values (%L, 'published', 'upheld', 'merits', (select reasoning_sha256 from standing.decision_records where id = %L),
                                     repeat('1', 64), %L, now(), %L) $$, :'apl', :'dec_dr', :'alead', :'dec_dr'),
                   'STANDING.NOT_ASSIGNED_REVIEWER%', 'standing.appeal_decider_not_excluded: only the assigned reviewer publishes');
-- STD-11: an overturn orders release_pay for every linked hold (checked at commit; forced here).
set constraints standing.appeal_decisions__remedy_set immediate;
select throws_like(format($$ insert into standing.appeal_decisions (appeal_id, status, outcome, grounds, reasoning_sha256,
                               decided_by_user_id, published_at, dr_id)
                             values (%L, 'published', 'overturned', 'merits', (select reasoning_sha256 from standing.decision_records where id = %L),
                                     %L, now(), %L) $$, :'apl', :'dec_dr', :'rev', :'dec_dr'),
                   'STANDING.REMEDY_SET_INCONSISTENT%', 'standing.overturn_orders_pay_release: an overturn without release_pay for the linked hold is refused');
set constraints standing.appeal_decisions__remedy_set deferred;
select lives_ok(format($$ insert into standing.appeal_decisions (appeal_id, status, outcome, grounds, reasoning_sha256, next_steps_sha256,
                            decided_by_user_id, published_at, dr_id)
                          values (%L, 'published', 'upheld', 'merits', (select reasoning_sha256 from standing.decision_records where id = %L),
                                  repeat('1', 64), %L, now(), %L) $$, :'apl', :'dec_dr', :'rev', :'dec_dr'),
                'standing.reasoning_published_verbatim: the assigned, unconflicted reviewer publishes with the DR''s reasoning hash');
select throws_like(format($$ update standing.appeal_decisions set outcome = 'overturned' where appeal_id = %L $$, :'apl'),
                   'STANDING.DECISION_PUBLISHED%', 'standing.reasoning_published_verbatim: a published decision never changes');
select tests.reset_actor();

-- Append-only standing tables (STD-1 family).
select tests.assert_append_only('standing.conflict_exclusions');
select tests.assert_append_only('standing.standing_events');

select * from finish();
rollback;
