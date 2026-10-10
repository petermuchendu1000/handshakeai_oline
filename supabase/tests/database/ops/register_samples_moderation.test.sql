-- 25 commitment register controls (§1.3 control tables), enforcement test results, decision samples (OTS-15) and
-- Open Floor moderation (C12, v2).
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

select tests.make_practitioner() as prc \gset
select tests.make_staff(array['ts_lead']) as lead \gset
select tests.make_staff(array['ts_lead']) as lead2 \gset
select tests.make_staff(array['legal_approver']) as legal \gset
-- Taxonomy v1 is published by migration 20261010590000; this stays for older databases and is a no-op once it is
-- (a published version is frozen, so the update must not touch it).
update standing.reason_code_versions set status = 'published', effective_from = now() - interval '1 minute' where version_no = 1 and status = 'draft';

-- Controls are seeded from the §1.3 tables; control keys carry their test IDs.
select ok((select count(*) >= 50 from ops.enforcement_controls), 'ops.register.seeded: the enforcement controls of 25 §1.3 are seeded');
select ok(exists (select 1 from ops.enforcement_controls where test_name = 'ops.c4.two_person_restriction'),
          'ops.register.seeded: the two-person restriction control names its test');
select ok(not exists (select 1 from ops.enforcement_controls where control_key <> split_part(control_key, '.', 1) || '.' || test_name),
          'ops.register.seeded: every control key is its commitment and test name');

select tests.act_as_writer('ops');
select throws_like($$ insert into ops.enforcement_test_results (control_id, test_name, environment, run_kind, commit_sha, outcome, run_at)
                      select id, 'ops.not_the_registered_test', 'ci', 'ci', repeat('a', 40), 'pass', now()
                        from ops.enforcement_controls where test_name = 'ops.c4.two_person_restriction' $$,
                   'OPS.UNKNOWN_TEST_NAME%', 'ops.register.auto_revoke_on_failed_probe: a result names its control''s registered test');
select lives_ok($$ insert into ops.enforcement_test_results (control_id, test_name, environment, run_kind, commit_sha, outcome, run_at)
                   select id, test_name, 'ci', 'ci', repeat('a', 40), 'pass', now()
                     from ops.enforcement_controls where test_name = 'ops.c4.two_person_restriction' $$,
                'ops.register.auto_revoke_on_failed_probe: a CI result is recorded against its control');
select tests.reset_actor();

-- Decision samples: the reviewer never made or approved the sampled decision (OTS-15).
select tests.act_as_writer('standing');
select decision_record_id as dr from standing.record_decision(jsonb_build_object(
  'action', 'REVIEW/withdraw', 'producerModule', 'standing', 'commandName', 'standing.WithdrawAccountReview',
  'commandExecutionId', gen_random_uuid(), 'actor', jsonb_build_object('kind', 'staff', 'userId', :'lead', 'role', 'ts_lead'),
  'reasonCode', 'REVIEW/overturned', 'reasoning', 'The review was withdrawn after the practitioner''s account explained the activity.',
  'subject', jsonb_build_object('type', 'account_review', 'id', gen_random_uuid()), 'subjectPractitionerId', :'prc')) \gset
select tests.act_as_writer('ops');
insert into ops.decision_samples (scope, seed, size, drawn_by) values ('{"family":"REVIEW"}', 42, 1, :'legal') returning id as smp \gset
insert into ops.decision_sample_items (sample_id, decision_record_id) values (:'smp', :'dr') returning id as itm \gset
select throws_like(format($$ update ops.decision_sample_items set reviewer_id = %L, verdict = 'sound', reviewed_at = now() where id = %L $$, :'lead', :'itm'),
                   'OPS.ACTOR_EXCLUDED%', 'ops.sod.self_and_excluded_refused: the decision''s maker cannot review it in a sample');
select lives_ok(format($$ update ops.decision_sample_items set reviewer_id = %L, verdict = 'sound', reviewed_at = now() where id = %L $$, :'lead2', :'itm'),
                'ops.sod.self_and_excluded_refused: another lead reviews the sampled decision');
select throws_like(format($$ update ops.decision_sample_items set verdict = 'concern' where id = %L $$, :'itm'),
                   'APPEND_ONLY_VIOLATION%', 'ops.decision_sample_items: a review is set exactly once');
select tests.reset_actor();
select tests.assert_append_only('ops.decision_samples');

-- C12 (v2): removal and redaction cite a published rule.
select tests.act_as_writer('ops');
insert into ops.moderation_reports (floor_post_id, rule_cited) values (gen_random_uuid(), 'other') returning id as rpt \gset
select throws_like(format($$ insert into ops.moderation_actions (report_id, action, public_summary_key, decided_by, dr_id)
                             values (%L, 'remove', 'ops.moderation.removed', %L, gen_random_uuid()) $$, :'rpt', :'lead'),
                   '%ck_moderation_actions__removal_requires_rule%', 'ops.c12.removal_requires_rule: a removal cites a rule');
select throws_like(format($$ insert into ops.moderation_actions (report_id, action, rule, public_summary_key, decided_by, dr_id)
                             values (%L, 'remove', 'criticism', 'ops.moderation.removed', %L, gen_random_uuid()) $$, :'rpt', :'lead'),
                   '%ck_moderation_actions__rule%', 'ops.c12.removal_requires_rule: criticism is never a removal rule');
select tests.reset_actor();

select * from finish();
rollback;
