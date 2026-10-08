-- platform.consumer_receipts (26 §2.2, §3.1, §4.1 step 5): a consumer acts on an event at most once (PLT-3).
begin;
select plan(8);

select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_practitioner() as prc_1 \gset
select tests.append_event('iam') as evt \gset

select tests.act_as_writer('profile');
select ok(platform.claim_consumer_receipt('profile.on_user_created', :'evt'), 'platform.redelivery_is_noop: first delivery runs');
select ok(not platform.claim_consumer_receipt('profile.on_user_created', :'evt'), 'platform.redelivery_is_noop: redelivery is skipped');
select throws_like(format($$ select platform.claim_consumer_receipt('pay.on_user_created', %L) $$, :'evt'), '%PLATFORM.FORBIDDEN%',
                   'platform.consumer_receipts.writer_claims_own_consumers_only');
select ok(not platform.claim_consumer_receipt('profile.on_unknown', gen_random_uuid()), 'platform.consumer_receipts.unknown_event_is_noop');
select tests.reset_actor();

-- A failing receipt can still be processed later; a processed one cannot be failed again by a duplicate.
select tests.act_as_writer('platform');
insert into platform.consumer_receipts (consumer, event_id, source, status, attempts, first_failed_at)
values ('comms.notify', :'evt', 'outbox', 'failing', 1, now());
select tests.reset_actor();
select tests.act_as_writer('comms');
select ok(platform.claim_consumer_receipt('comms.notify', :'evt'), 'platform.consumer_receipts.failing_receipt_can_complete');
select tests.reset_actor();

select tests.act_as_staff(:'stf_sec');
select is((select count(*)::int from platform.consumer_receipts where event_id = :'evt'), 2, 'platform.rls.consumer_receipts_staff_reads');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.consumer_receipts), 0, 'platform.rls.consumer_receipts_practitioner_denied');
select tests.act_as_system();
select is((select count(*)::int from platform.consumer_receipts where event_id = :'evt'), 2, 'platform.rls.consumer_receipts_system_reads');

select * from finish();
rollback;
