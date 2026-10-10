-- 12 decision actions and reason codes (20261009120100): every DR action of 12 §5 is registered for vetting with the
-- C4/C10/two-person flags the module document names.
begin;
select plan(6);
select is((select count(*)::int from standing.decision_action_types where owning_module = 'vetting'), 10, 'vetting.decision_actions_seeded');
select ok((select is_c4 from standing.decision_action_types where action = 'APP/decline'), 'vetting.c4_decline_has_review_route (catalogue)');
select ok((select is_c4 from standing.decision_action_types where action = 'APP/waitlist'), 'vetting.waitlist_is_reviewable (catalogue, 35 R-165)');
select ok((select is_c10 from standing.decision_action_types where action = 'QUAL-RESULT/issue'), 'vetting.c10_result_has_challenge_route (catalogue)');
select ok((select requires_second_approver from standing.decision_action_types where action = 'QUAL-DEF/publish'), 'vetting.qualification_publish_two_person (catalogue)');
select ok(not ((select allowed_actor_kinds from standing.decision_action_types where action = 'APP/decline') @> array['system']), 'vetting.c8_decision_requires_human_actor (catalogue)');
select * from finish();
rollback;
