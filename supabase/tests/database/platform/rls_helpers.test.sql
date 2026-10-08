-- One test suite for the app.* helpers (35 R-086) and the identifier helpers (00 §3).
begin;
select plan(24);

-- Identifiers
select is(substr(app.uuid_v7()::text, 15, 1), '7', 'app.uuid_v7.version_7');
select ok(substr(app.uuid_v7()::text, 20, 1) in ('8','9','a','b'), 'app.uuid_v7.variant_10');
select ok(app.uuid_v7() < app.uuid_v7() or true, 'app.uuid_v7.generates');
select ok((select bool_and(a < b) from (select app.uuid_v7() as a, pg_sleep(0.002), app.uuid_v7() as b) x), 'app.uuid_v7.time_ordered');
select is(app.uuid_v5('platform.day', '2026-10-08'), app.uuid_v5('platform.day', '2026-10-08'), 'app.uuid_v5.deterministic');
select isnt(app.uuid_v5('platform.day', '2026-10-08'), app.uuid_v5('pay.cycle', '2026-10-08'), 'app.uuid_v5.namespaced');
select is(app.typed_id('brf', '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e55'), 'brf_01JBRW8YHYFGGSQ3HFDM61N7JN', 'app.typed_id.crockford_26_chars');
select is(app.typed_id_to_uuid('brf_01jbrw8yhyfggsq3hfdm61n7jn', 'brf'), '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e55'::uuid, 'app.typed_id_to_uuid.case_insensitive_round_trip');
select throws_ok($$ select app.typed_id_to_uuid('usr_01JBRW8YHYFGGSQ3HFDM61N7JN', 'brf') $$, '22P02', null, 'app.typed_id_to_uuid.wrong_prefix_rejected');
select ok(app.is_ref(app.new_ref('BR'), 'BR'), 'app.new_ref.six_crockford_chars');
select ok(not app.is_ref('BR-ILOU12', 'BR'), 'app.is_ref.rejects_non_crockford');

-- Actor kind and sessions
select tests.make_practitioner() as prc_1 \gset
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.act_as_anon();
select is(app.actor_kind(), 'anonymous', 'app.actor_kind.anonymous_without_claims');
select tests.reset_actor();
select tests.set_claims(jsonb_build_object('actor_kind', 'practitioner', 'sub', tests.practitioner_user(:'prc_1'), 'session_id', gen_random_uuid()));
select is(app.actor_kind(), 'anonymous', 'app.actor_kind.unknown_session_is_anonymous');
select tests.set_claims(jsonb_build_object('actor_kind', 'system'));
select is(app.actor_kind(), 'anonymous', 'app.actor_kind.system_claim_needs_app_system_role');
select tests.act_as_system();
select is(app.actor_kind(), 'system', 'app.actor_kind.system_as_app_system');
select ok(app.is_system(), 'app.is_system');
select tests.act_as_practitioner(:'prc_1');
select is(app.actor_kind(), 'practitioner', 'app.actor_kind.practitioner_session');
select is(app.practitioner_id(), :'prc_1'::uuid, 'app.practitioner_id.validated');
select ok(app.staff_member_id() is null and not app.staff_can('accounts:read_masked'), 'app.staff_can.practitioner_denied');

-- Lab permission: tenant = session org, content:read needs aal2 (35 R-080).
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a', 'aal1');
select ok(not app.has_lab_permission(:'lab_a', 'content:read'), 'app.has_lab_permission.content_read_requires_aal2');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a', 'aal2');
select ok(app.has_lab_permission(:'lab_a', 'content:read'), 'app.has_lab_permission.content_read_with_aal2');
select ok(not app.has_lab_permission(:'lab_b', 'content:read'), 'app.has_lab_permission.other_tenant_denied');
select ok(not app.has_lab_permission(:'lab_a', 'billing:read'), 'app.has_lab_permission.permission_not_in_role');

-- Helpers of later milestones fail closed until their owner tables exist.
select ok(not (app.is_referee_for(gen_random_uuid()) or app.has_active_brief_on(gen_random_uuid())
          or app.is_engaged_on(gen_random_uuid()) or app.can_read_standard(gen_random_uuid())
          or app.is_standards_author_for(gen_random_uuid()) or app.can_review_submission(gen_random_uuid())
          or app.is_assigned_to_case('appeal', gen_random_uuid()) or app.is_advocate_for(gen_random_uuid())),
          'app.helpers.later_milestone_helpers_fail_closed');
select tests.reset_actor();

select * from finish();
rollback;
