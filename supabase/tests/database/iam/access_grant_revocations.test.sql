-- iam.access_grant_revocations (10 §2.2): append-only; one revocation per grant; own and approver visibility.
begin;
select plan(9);

select tests.make_staff(array['support_agent']) as stf_a \gset
select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset
select tests.staff_member_id(:'stf_a') as sm_a \gset

select tests.act_as_writer('iam');
insert into iam.access_grant_revocations (access_grant_id, kind, reason_code, decision_record_id)
select id, 'offboarding', 'ACCESS/revoke', gen_random_uuid() from iam.access_grants where staff_member_id = :'sm_a';
select throws_ok(format($$ insert into iam.access_grant_revocations (access_grant_id, kind, reason_code, decision_record_id)
                           select id, 'manual', 'ACCESS/revoke', gen_random_uuid() from iam.access_grants where staff_member_id = %L $$, :'sm_a'),
                 '23505', null, 'iam.access_grant_revocations.one_per_grant');
select throws_ok($$ insert into iam.access_grant_revocations (access_grant_id, kind, reason_code, decision_record_id) values (gen_random_uuid(), 'other', 'x', gen_random_uuid()) $$,
                 '23514', null, 'iam.access_grant_revocations.kind_from_list');
select tests.reset_actor();

select tests.act_as_staff(:'stf_sec');
select is((select count(*)::int from iam.access_grant_revocations), 1, 'iam.rls.access_grant_revocations_approver_reads');
select tests.act_as_staff(:'stf_qa');
select is((select count(*)::int from iam.access_grant_revocations), 0, 'iam.rls.access_grant_revocations_other_staff_denied');
select tests.act_as_staff(:'stf_a');
select is((select count(*)::int from iam.access_grant_revocations), 1, 'iam.rls.access_grant_revocations_own_reads');
select tests.reset_actor();

select * from tests.assert_append_only('iam.access_grant_revocations');

select tests.act_as_system();
select is((select count(*)::int from iam.access_grant_revocations), 1, 'iam.rls.access_grant_revocations_system_reads');

select * from finish();
rollback;
