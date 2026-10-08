-- platform.outbox_events (26 §2.2, §4.1; ADR-0020): AppendOutbox in the caller's transaction with a per-
-- aggregate sequence and a pending row; pii never `personal` (PLT-5); producers emit only their own events;
-- strictly insert-only (PLT-2) with an app_retention delete after 400 days; staff outbox:read.
begin;
select plan(17);

select tests.make_practitioner() as prc_1 \gset
select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset
select gen_random_uuid() as agg \gset

select tests.act_as_writer('iam');
select platform.append_outbox('iam.user.created', 1, 'test', 'user', :'agg', 'system', gen_random_uuid(), '{"user_id": "x"}'::jsonb,
                              'pseudonymous', null, null, 'iam.test', null, null, null, null, true) as evt_1 \gset
select platform.append_outbox('iam.user.created', 1, 'test', 'user', :'agg', 'system', gen_random_uuid(), '{}'::jsonb,
                              'none', null, null, 'iam.test') as evt_2 \gset
select tests.reset_actor();
select is((select array_agg(aggregate_seq order by aggregate_seq) from platform.outbox_events where aggregate_id = :'agg'),
          array[1,2]::bigint[], 'platform.outbox_events.aggregate_seq_monotonic');
select is((select count(*)::int from platform.outbox_pending where event_id in (:'evt_1', :'evt_2')), 2,
          'platform.outbox_atomic_with_state: event and pending row written together');
select ok((select is_urgent from platform.outbox_events where id = :'evt_1'), 'platform.outbox_events.is_urgent_kept');
select tests.act_as_writer('iam');
select throws_like($$ select platform.append_outbox('iam.user.created', 1, 'test', 'user', gen_random_uuid(), 'system', gen_random_uuid(), '{}'::jsonb, 'personal', null, null, 'iam.test') $$,
                   '%PLATFORM.PII_IN_EVENT%', 'platform.event_pii_personal_rejected');
select throws_like($$ select platform.append_outbox('pay.statement.published', 1, 'test', 'statement', gen_random_uuid(), 'system', gen_random_uuid(), '{}'::jsonb, 'none', null, null, 'iam.test') $$,
                   '%PLATFORM.PRODUCER_MISMATCH%', 'platform.outbox_events.producer_emits_own_events_only');
select throws_ok($$ insert into platform.outbox_events (type, version, producer_module, producer_release, aggregate_type, aggregate_id, aggregate_seq, actor_kind, correlation_id, pii, payload, occurred_at)
                    values ('iam.user.created', 1, 'iam', 'x', 'user', gen_random_uuid(), 1, 'system', gen_random_uuid(), 'none', '{}', now()) $$,
                 '42501', null, 'platform.outbox_events.written_only_through_kernel');
-- A rolled-back command leaves no event (PLT-1).
savepoint before_cmd;
select platform.append_outbox('iam.user.created', 1, 'test', 'user', gen_random_uuid(), 'system', gen_random_uuid(), '{}'::jsonb, 'none', null, null, 'iam.test') as evt_rb \gset
rollback to savepoint before_cmd;
select tests.reset_actor();
select is((select count(*)::int from platform.outbox_events where id = :'evt_rb'), 0, 'platform.outbox_atomic_with_state: rolled back command leaves no event');

select tests.act_as_staff(:'stf_sec');
select ok((select count(*)::int from platform.outbox_events) >= 2, 'platform.rls.outbox_events_staff_reads');
select tests.act_as_staff(:'stf_qa');
select is((select count(*)::int from platform.outbox_events), 0, 'platform.rls.outbox_events_staff_without_grant_denied');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.outbox_events), 0, 'platform.rls.outbox_events_practitioner_denied');
select tests.act_as_anon();
select throws_ok($$ select * from platform.outbox_events $$, '42501', null, 'platform.rls.outbox_events_anon_denied');
select tests.act_as_system();
select ok((select count(*)::int from platform.outbox_events) >= 2, 'platform.rls.outbox_events_system_reads');

-- Retention: app_retention may delete only rows older than 400 days (26 §4.1 step 11).
select tests.act_as_retention();
select throws_like(format($$ delete from platform.outbox_events where id = %L $$, :'evt_1'), '%APPEND_ONLY_VIOLATION%', 'platform.outbox_events.retention_delete_only_after_400_days');
select tests.reset_actor();

select * from tests.assert_append_only('platform.outbox_events');

select * from finish();
rollback;
