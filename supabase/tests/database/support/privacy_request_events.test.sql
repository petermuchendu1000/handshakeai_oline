-- support.privacy_request_events (24 §2.2): append-only history; decided and extended need their DR.
begin;
select no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_staff(array['legal_approver']) as legal \gset
select tests.support_privacy_request(tests.practitioner_user(:'prc_1'), :'prc_1') as pv \gset

select throws_ok(format($$ insert into support.privacy_request_events (privacy_request_id, event_type, actor_kind) values (%L, 'decided', 'staff') $$, :'pv'),
                 '23514', null, 'support.privacy_outcome_requires_dr: a decided event cites its DR');
select throws_ok(format($$ insert into support.privacy_request_events (privacy_request_id, event_type, actor_kind) values (%L, 'extended', 'staff') $$, :'pv'),
                 '23514', null, 'support.privacy_outcome_requires_dr: an extension is a DR too (PRIVACY/extend)');
insert into support.privacy_request_events (privacy_request_id, event_type, actor_kind) values (:'pv', 'clock_breached', 'system');
insert into support.privacy_request_events (privacy_request_id, event_type, decision_record_id, actor_kind) values (:'pv', 'decided', gen_random_uuid(), 'staff');

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('support.privacy_request_events'), 2, 'support.rls.privacy_request_events_requester_filtered_timeline');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('support.privacy_request_events'), 0, 'support.rls.privacy_request_events_other_practitioner_denied');
select tests.act_as_staff(:'legal');
select is(tests.visible_count('support.privacy_request_events'), 3, 'support.rls.privacy_request_events_staff_reads');
select tests.reset_actor();
select * from tests.assert_append_only('support.privacy_request_events');

select * from finish();
rollback;
