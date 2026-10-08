-- platform.idempotency_keys (00 §8.5, 26 §3.3): claim, replay, reuse with another request rejected (PLT-24).
begin;
select plan(9);

select tests.make_practitioner() as prc_1 \gset
select gen_random_uuid() as usr \gset
select tests.act_as_writer('pay');
select is((select outcome from platform.claim_idempotency_key('user:' || :'usr', 'pay.ApprovePayRun', 'key-00000001', repeat('a', 64))),
          'claimed', 'platform.idempotency_keys.first_claim');
select throws_like(format($$ select * from platform.claim_idempotency_key('user:%s', 'pay.ApprovePayRun', 'key-00000001', repeat('a', 64)) $$, :'usr'),
                   'CONFLICT%', 'platform.idempotency_keys.in_progress_conflicts');
select lives_ok(format($$ select platform.complete_idempotency_key('user:%s', 'pay.ApprovePayRun', 'key-00000001', '{"ok": true}', 200) $$, :'usr'),
                'platform.idempotency_keys.complete');
select is((select response from platform.claim_idempotency_key('user:' || :'usr', 'pay.ApprovePayRun', 'key-00000001', repeat('a', 64))),
          '{"ok": true}'::jsonb, 'platform.idempotency_keys.replay_returns_stored_result');
select throws_like(format($$ select * from platform.claim_idempotency_key('user:%s', 'pay.ApprovePayRun', 'key-00000001', repeat('b', 64)) $$, :'usr'),
                   '%PLATFORM.IDEMPOTENCY_KEY_REUSED%', 'platform.idempotency_key_reuse_rejected');
select throws_ok($$ insert into platform.idempotency_keys (scope, command, key, request_sha256, status, expires_at) values ('system', 'pay.X', 'key-00000002', repeat('a', 64), 'in_progress', now()) $$,
                 '42501', null, 'platform.idempotency_keys.written_only_through_kernel');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.idempotency_keys), 0, 'platform.rls.idempotency_keys_authenticated_denied');
select tests.act_as_anon();
select is((select count(*)::int from platform.idempotency_keys), 0, 'platform.rls.idempotency_keys_anon_denied');
select tests.act_as_system();
select is((select count(*)::int from platform.idempotency_keys), 1, 'platform.rls.idempotency_keys_system_reads');

select * from finish();
rollback;
