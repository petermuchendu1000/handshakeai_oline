-- iam.access_grants (10 §2.2, §6.2) and the gate tests iam.no_self_grant (I-10-03), iam.grant_requires_expiry
-- (I-10-02, C16) and iam.staff_rls_requires_aal2 (I-10-05); append-only (I-10-04, iam.access_grants_append_only).
begin;
select plan(25);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_staff(array['support_agent'], array[:'lab_a']::uuid[]) as stf_a \gset
select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset
select tests.staff_member_id(:'stf_a') as sm_a \gset
select tests.staff_member_id(:'stf_sec') as sm_sec \gset
select tests.staff_member_id(:'stf_qa') as sm_qa \gset

-- iam.no_self_grant
select tests.act_as_writer('iam');
select throws_ok(format($$ insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at, granted_by_staff_member_id, decision_record_id, recorded_by)
                           values (%L, (select id from iam.roles where code = 'qa_lead'), 'all', 'all', now(), now() + interval '1 day', %L, gen_random_uuid(), %L) $$,
                        :'sm_qa', :'sm_qa', :'stf_qa'),
                 '23514', null, 'iam.no_self_grant: granter cannot be the grantee');
select throws_ok(format($$ insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at, granted_by_staff_member_id, second_approver_staff_member_id, decision_record_id, recorded_by)
                           values (%L, (select id from iam.roles where code = 'qa_lead'), 'all', 'all', now(), now() + interval '1 day', %L, %L, gen_random_uuid(), %L) $$,
                        :'sm_qa', :'sm_sec', :'sm_qa', :'stf_sec'),
                 '23514', null, 'iam.no_self_grant: grantee cannot be the second approver');
select throws_ok(format($$ insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at, granted_by_staff_member_id, second_approver_staff_member_id, decision_record_id, recorded_by)
                           values (%L, (select id from iam.roles where code = 'qa_lead'), 'all', 'all', now(), now() + interval '1 day', %L, %L, gen_random_uuid(), %L) $$,
                        :'sm_qa', :'sm_sec', :'sm_sec', :'stf_sec'),
                 '23514', null, 'iam.grant_above_read_requires_two_people: second approver differs from the granter');
select lives_ok(format($$ insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at, granted_by_staff_member_id, second_approver_staff_member_id, decision_record_id, recorded_by)
                          values (%L, (select id from iam.roles where code = 'qa_lead'), 'all', 'all', now(), now() + interval '1 day', %L, %L, gen_random_uuid(), %L) $$,
                       :'sm_qa', :'sm_sec', :'sm_a', :'stf_sec'),
                'iam.no_self_grant: distinct granter, approver and grantee accepted');

-- iam.grant_requires_expiry
select throws_ok(format($$ insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at, decision_record_id, recorded_by)
                           values (%L, (select id from iam.roles where code = 'qa_lead'), 'all', 'all', now(), null, gen_random_uuid(), %L) $$, :'sm_qa', :'stf_sec'),
                 '23502', null, 'iam.grant_requires_expiry: expiry is required');
select throws_ok(format($$ insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at, decision_record_id, recorded_by)
                           values (%L, (select id from iam.roles where code = 'qa_lead'), 'all', 'all', now(), now() - interval '1 second', gen_random_uuid(), %L) $$, :'sm_qa', :'stf_sec'),
                 '23514', null, 'iam.grant_requires_expiry: expiry after start');
select throws_ok(format($$ insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at, decision_record_id, recorded_by)
                           values (%L, (select id from iam.roles where code = 'qa_lead'), 'listed', 'all', now(), now() + interval '1 day', gen_random_uuid(), %L) $$, :'sm_qa', :'stf_sec'),
                 '23514', null, 'iam.access_grants.client_scope_required');
select throws_ok(format($$ insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at, is_break_glass, decision_record_id, recorded_by)
                           values (%L, (select id from iam.roles where code = 'qa_lead'), 'all', 'all', now(), now() + interval '1 hour', true, gen_random_uuid(), %L) $$, :'sm_qa', :'stf_sec'),
                 '23514', null, 'iam.access_grants.break_glass_needs_reason_and_incident');
select tests.reset_actor();

-- iam.staff_rls_requires_aal2 (I-10-05): the same grant gives nothing on an aal1 session.
select tests.act_as_staff(:'stf_a', 'aal2');
select ok(app.staff_can('accounts:read_masked'), 'iam.staff_rls_requires_aal2: aal2 session with grant');
select ok((select count(*)::int from iam.users) > 0, 'iam.staff_rls_requires_aal2: aal2 staff reads');
select tests.act_as_staff(:'stf_a', 'aal1');
select ok(not app.staff_can('accounts:read_masked'), 'iam.staff_rls_requires_aal2: aal1 session denied');
select is((select count(*)::int from iam.users where id <> :'stf_a'), 0, 'iam.staff_rls_requires_aal2: aal1 staff reads nothing');
-- A practitioner or lab session never passes staff_can, even with staff grants on the same user.
select tests.reset_actor();
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select ok(not app.staff_can('accounts:read_masked'), 'iam.staff_rls_requires_aal2: non-staff actor denied');

-- Scope: listed client scope covers only its tenants.
select tests.act_as_staff(:'stf_a');
select ok(app.staff_can('lab_members:read', :'lab_a'), 'iam.access_grants.client_scope_covers_listed_tenant');
select ok(not app.staff_can('lab_members:read', :'lab_b'), 'iam.access_grants.client_scope_excludes_other_tenant');
select ok(not app.staff_can('staff_access:approve'), 'iam.access_grants.permission_must_be_in_role');

-- Revoked, expired and superseded grants give nothing.
select tests.reset_actor();
select tests.act_as_writer('iam');
insert into iam.access_grant_revocations (access_grant_id, kind, reason_code, decision_record_id)
select id, 'manual', 'ACCESS/revoke', gen_random_uuid() from iam.access_grants where staff_member_id = :'sm_a';
select tests.act_as_staff(:'stf_a');
select ok(not app.staff_can('accounts:read_masked'), 'iam.access_grants.revoked_grant_gives_nothing');
select tests.reset_actor();
select tests.act_as_writer('iam');
insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at, decision_record_id, recorded_by)
values (:'sm_a', (select id from iam.roles where code = 'support_agent'), 'all', 'all', now() - interval '2 days', now() - interval '1 day', gen_random_uuid(), :'stf_sec');
select tests.act_as_staff(:'stf_a');
select ok(not app.staff_can('accounts:read_masked'), 'iam.access_grants.expired_grant_gives_nothing');
select tests.reset_actor();
select tests.act_as_writer('iam');
insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at, supersedes_grant_id, decision_record_id, recorded_by)
select :'sm_sec', (select id from iam.roles where code = 'qa_lead'), 'all', 'all', now() - interval '1 minute', now() + interval '1 day', g.id, gen_random_uuid(), :'stf_sec'
  from iam.access_grants g join iam.roles r on r.id = g.role_id where g.staff_member_id = :'sm_sec' and r.code = 'security_admin';
select tests.act_as_staff(:'stf_sec');
select ok(not app.staff_can('staff_access:approve'), 'iam.access_grants.superseded_grant_gives_nothing');

-- Visibility: own grants, or staff_access:read.
select tests.act_as_staff(:'stf_qa');
select is((select count(*)::int from iam.access_grants where staff_member_id <> :'sm_qa'), 0, 'iam.rls.access_grants_own_only');
select ok((select count(*)::int from iam.access_grants where staff_member_id = :'sm_qa') >= 1, 'iam.rls.access_grants_own_reads');
select tests.reset_actor();

-- Append-only (I-10-04).
select * from tests.assert_append_only('iam.access_grants');

select tests.act_as_system();
select ok((select count(*)::int from iam.access_grants) >= 4, 'iam.rls.access_grants_system_reads');

select * from finish();
rollback;
