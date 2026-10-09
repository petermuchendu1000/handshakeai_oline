-- support.privacy_requests (24 §2.2, §3.2, §4.10; C15; I-11): statutory clock from receipt, DR on every outcome.
begin;
select no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.practitioner_user(:'prc_1') as u1 \gset
select tests.make_staff(array['data_owner']) as owner \gset
select tests.make_staff(array['support_agent']) as agent \gset
select tests.make_staff(array['delivery_lead']) as no_privacy \gset

select tests.support_privacy_request(:'u1', :'prc_1') as pv \gset
select ok((select ref ~ '^PV-[0-9A-HJKMNP-TV-Z]{6}$' from support.privacy_requests where id = :'pv'), 'support.privacy_requests.pv_ref');
select results_eq(format($$ select c.clock_code, c.subject_type, c.subject_id, r.due_at = c.due_at
                              from support.privacy_requests r join platform.sla_clocks c on c.id = r.clock_id where r.id = %L $$, :'pv'),
                  format($$ values ('SLA-PRIVACY-RESPONSE'::text, 'privacy_request'::text, %L::uuid, true) $$, :'pv'),
                  'support.privacy_request_starts_statutory_clock: the clock runs from receipt and due_at is its due');
select throws_ok(format($$ insert into support.privacy_requests (request_type, regime, requester_kind, requester_user_id, identity_status,
                             received_at, due_at) values ('erase', 'gdpr', 'practitioner', %L, 'verified_session', now(), now() + interval '30 days') $$, :'u1'),
                 '23514', null, 'support.privacy_request_starts_statutory_clock: no request without its clock (I-11)');
select throws_ok($$ insert into support.privacy_requests (request_type, regime, requester_kind, identity_status, received_at, clock_id, due_at)
                    select 'access', 'gdpr', 'visitor', 'pending', now(), id, now() from platform.sla_clocks limit 1 $$,
                 '23514', null, 'support.privacy_requests.requester_identified (account or email)');

select tests.act_as_writer('support');
select throws_like(format($$ update support.privacy_requests set status = 'fulfilled' where id = %L $$, :'pv'),
                   'SUPPORT.INVALID_STATE%', 'support.privacy_requests.transitions: received cannot be fulfilled directly');
update support.privacy_requests set status = 'in_progress', assignee_staff_id = tests.staff_member_id(:'owner') where id = :'pv';
select throws_ok(format($$ update support.privacy_requests set status = 'extended' where id = %L $$, :'pv'), '23514', null,
                 'support.privacy_requests.extension_has_a_reason');
select throws_ok(format($$ update support.privacy_requests set status = 'refused', closed_at = now() where id = %L $$, :'pv'), '23514', null,
                 'support.privacy_outcome_requires_dr: a refusal without its Decision Record is refused');
select throws_ok(format($$ update support.privacy_requests set status = 'fulfilled', decision_record_id = gen_random_uuid() where id = %L $$, :'pv'), '23514', null,
                 'support.privacy_requests.closed_at_on_outcome');
select lives_ok(format($$ update support.privacy_requests set status = 'fulfilled', decision_record_id = gen_random_uuid(), closed_at = now(),
                          fulfilment_refs = '[{"module":"profile","kind":"correction","id":"00000000-0000-0000-0000-000000000001"}]' where id = %L $$, :'pv'),
                'support.privacy_outcome_requires_dr: fulfilled with DR PRIVACY/fulfil');
select throws_like(format($$ update support.privacy_requests set status = 'withdrawn' where id = %L $$, :'pv'),
                   'SUPPORT.INVALID_STATE%', 'support.privacy_requests.decided_is_terminal');
select throws_like(format($$ update support.privacy_requests set received_at = now() - interval '1 day' where id = %L $$, :'pv'),
                   'APPEND_ONLY_VIOLATION%', 'support.privacy_request_starts_statutory_clock: the receipt instant never moves');
select tests.act_as_retention();
select lives_ok(format($$ update support.privacy_requests set description = null where id = %L $$, :'pv'),
                'support.erase_on_account_deletion: the description is erasable, the facts of the response stay');
select throws_like(format($$ update support.privacy_requests set status = 'refused' where id = %L $$, :'pv'), '%permission denied%',
                   'support.erase_on_account_deletion: retention never changes the outcome');
select tests.reset_actor();

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('support.privacy_requests'), 1, 'support.rls.privacy_requests_requester_reads_own (E-49 Requests)');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('support.privacy_requests'), 0, 'support.rls.privacy_requests_other_practitioner_denied');
select tests.act_as_staff(:'owner');
select is(tests.visible_count('support.privacy_requests'), 1, 'support.rls.privacy_requests_data_owner_reads');
select tests.act_as_staff(:'agent');
select is(tests.visible_count('support.privacy_requests'), 1, 'support.rls.privacy_requests_support_intake_reads');
select tests.act_as_staff(:'no_privacy');
select is(tests.visible_count('support.privacy_requests'), 0, 'support.rls.privacy_requests_staff_without_grant_denied');
select tests.reset_actor();

select * from finish();
rollback;
