-- platform.outbox_pending (26 §2.2, §4.1): relay work queue; system only; claimed and deleted by the relay.
begin;
select plan(6);

select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_practitioner() as prc_1 \gset
select tests.append_event('iam') as evt \gset

select tests.act_as_staff(:'stf_sec');
select is((select count(*)::int from platform.outbox_pending where event_id = :'evt'), 1, 'platform.rls.outbox_pending_staff_reads');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.outbox_pending), 0, 'platform.rls.outbox_pending_practitioner_denied');
select tests.reset_actor();

-- Relay claim with a lease, then delete by claim token (26 §4.1 step 3).
select tests.act_as_writer('platform');
update platform.outbox_pending set claimed_until = now() + interval '60 seconds', claim_token = '00000000-0000-0000-0000-00000000c1a1'
 where event_id = :'evt';
select is((select claim_token from platform.outbox_pending where event_id = :'evt'), '00000000-0000-0000-0000-00000000c1a1'::uuid, 'platform.outbox_pending.relay_claims');
delete from platform.outbox_pending where claim_token = '00000000-0000-0000-0000-00000000c1a1';
select is((select count(*)::int from platform.outbox_pending where event_id = :'evt'), 0, 'platform.outbox_pending.relay_deletes_claimed');
select is((select count(*)::int from platform.outbox_events where id = :'evt'), 1, 'platform.outbox_pending.event_stays_in_ledger');
select tests.reset_actor();
select tests.act_as_writer('iam');
select throws_ok($$ delete from platform.outbox_pending $$, '42501', null, 'platform.rls.outbox_pending_other_writers_denied');

select * from finish();
rollback;
