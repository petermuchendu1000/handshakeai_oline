-- iam.access_requests (10 §2.2, §6.2): own requests and approvers; approvers differ from the requester.
begin;
select plan(7);

select tests.make_staff(array['qa_lead']) as stf_req \gset
select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_staff(array['support_agent']) as stf_other \gset
select tests.staff_member_id(:'stf_req') as sm_req \gset
select tests.staff_member_id(:'stf_sec') as sm_sec \gset

select tests.act_as_writer('iam');
insert into iam.access_requests (requester_staff_member_id, role_id, client_scope, field_scope, requested_days, justification, status, expires_at)
values (:'sm_req', (select id from iam.roles where code = 'delivery_lead'), 'all', 'all', 30, 'Delivery for project X', 'requested', now() + interval '7 days');
select throws_ok(format($$ update iam.access_requests set first_approver_staff_member_id = %L where requester_staff_member_id = %L $$, :'sm_req', :'sm_req'),
                 '23514', null, 'iam.access_requests.requester_cannot_approve');
select throws_ok(format($$ update iam.access_requests set first_approver_staff_member_id = %L, second_approver_staff_member_id = %L where requester_staff_member_id = %L $$, :'sm_sec', :'sm_sec', :'sm_req'),
                 '23514', null, 'iam.access_requests.two_distinct_approvers');
select throws_ok(format($$ insert into iam.access_requests (requester_staff_member_id, role_id, client_scope, field_scope, requested_days, justification, status, expires_at)
                           values (%L, (select id from iam.roles where code = 'qa_lead'), 'all', 'all', 30, 'short', 'requested', now()) $$, :'sm_req'),
                 '23514', null, 'iam.access_requests.justification_length');
select tests.reset_actor();

select tests.act_as_staff(:'stf_req');
select is((select count(*)::int from iam.access_requests), 1, 'iam.rls.access_requests_own_reads');
select tests.act_as_staff(:'stf_sec');
select is((select count(*)::int from iam.access_requests), 1, 'iam.rls.access_requests_approver_reads');
select tests.act_as_staff(:'stf_other');
select is((select count(*)::int from iam.access_requests), 0, 'iam.rls.access_requests_other_staff_denied');
select tests.act_as_anon();
select throws_ok($$ select * from iam.access_requests $$, '42501', null, 'iam.rls.access_requests_anon_denied');

select * from finish();
rollback;
