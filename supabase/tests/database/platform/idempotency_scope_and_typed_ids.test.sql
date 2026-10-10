-- Two shared kernel functions that used to demand a format the type system does not express, and so turned a
-- wrong value into an aborted transaction with the cause only in the Postgres log (26 §4.9, §4.1).
begin;
select plan(15);

-- ---------------------------------------------------------------------------------------
-- platform.normalise_idempotency_scope: the canonical forms, the one safe repair, and the refusals
-- ---------------------------------------------------------------------------------------
select is(platform.normalise_idempotency_scope('system'), 'system', 'platform.idempotency_scope.system_passes');
select is(platform.normalise_idempotency_scope('user:11111111-2222-3333-4444-555555555555'),
          'user:11111111-2222-3333-4444-555555555555', 'platform.idempotency_scope.user_passes');
select is(platform.normalise_idempotency_scope('api_key:11111111-2222-3333-4444-555555555555'),
          'api_key:11111111-2222-3333-4444-555555555555', 'platform.idempotency_scope.api_key_passes');
-- The exact mistake that was made: a bare uuid, which can only mean a user.
select is(platform.normalise_idempotency_scope('11111111-2222-3333-4444-555555555555'),
          'user:11111111-2222-3333-4444-555555555555', 'platform.idempotency_scope.bare_uuid_becomes_user');
-- A job name is NOT silently mapped to `system`: `system` is one shared scope, so an arbitrary string must not
-- be allowed to collide with a real job's keys.
select throws_ok($$ select platform.normalise_idempotency_scope('ops.recompute_claimability') $$, '22023', null,
                 'platform.idempotency_scope.job_name_refused');
select throws_ok($$ select platform.normalise_idempotency_scope('anonymous') $$, '22023', null,
                 'platform.idempotency_scope.anonymous_refused');
select throws_ok($$ select platform.normalise_idempotency_scope(null) $$, '22023', null,
                 'platform.idempotency_scope.null_refused');

-- End to end: a bare uuid used to abort the transaction on `ck_idempotency_keys__scope`; it now claims a key,
-- and the stored row carries the canonical scope.
-- `claim_idempotency_key` is granted to the writer roles (it is called inside `asWriter`), not to app_system.
set local role writer_platform;
select is((select outcome from platform.claim_idempotency_key('11111111-2222-3333-4444-555555555555',
            'platform.SampleCommand', 'sample-key-0000000001', repeat('a', 64))), 'claimed',
          'platform.idempotency_scope.bare_uuid_claims');
select is((select scope from platform.idempotency_keys where command = 'platform.SampleCommand' and key = 'sample-key-0000000001'),
          'user:11111111-2222-3333-4444-555555555555', 'platform.idempotency_scope.stored_canonical');
-- The completion normalises identically, so a claim and its completion cannot land on different scopes and
-- leave the key stuck `in_progress` for its whole TTL.
select lives_ok($$ select platform.complete_idempotency_key('11111111-2222-3333-4444-555555555555',
                     'platform.SampleCommand', 'sample-key-0000000001', '{"ok":true}'::jsonb, 200) $$,
                'platform.idempotency_scope.completion_normalises_too');
reset role;

-- ---------------------------------------------------------------------------------------
-- app.any_id_to_uuid: envelope id fields accept a uuid or a typed id
-- ---------------------------------------------------------------------------------------
select is(app.any_id_to_uuid('11111111-2222-3333-4444-555555555555'),
          '11111111-2222-3333-4444-555555555555'::uuid, 'platform.any_id_to_uuid.uuid_passes');
-- A `dcr_` typed id is what `ctx.recordDecision` returns, and what used to fail the envelope's cast with 22P02.
select is(app.any_id_to_uuid(app.typed_id('dcr', '11111111-2222-3333-4444-555555555555'::uuid)),
          '11111111-2222-3333-4444-555555555555'::uuid, 'platform.any_id_to_uuid.typed_id_converts');

-- ---------------------------------------------------------------------------------------
-- platform.get_commitment_parameter: 25's reader, without the raise that aborts a transaction
-- ---------------------------------------------------------------------------------------
-- A commitment parameter nobody has approved is the NORMAL pre-live state, so it must be an empty result.
-- `ops.get_commitment_parameter` raises `OPS.PARAMETER_NOT_SET` for it, and an exception inside a query aborts
-- the whole transaction — which is why the wrapper exists at all.
select is((select count(*)::int from platform.get_commitment_parameter('C5.not_a_real_parameter', now())), 0,
          'platform.commitment_parameter.unset_returns_no_row');
-- The transaction is still usable afterwards. Without the wrapper's exception block this next statement would
-- fail with 25P02 and every later statement in the caller's command with it.
select ok((select true from platform.get_parameter('platform.audit_retention_years', now()) limit 1),
          'platform.commitment_parameter.transaction_survives_an_unset_key');
-- An approved, effective version resolves. Seeded here as 25 seeds one, then read back through 26's wrapper:
-- the two readers must agree, which is the defect this replaced (25's own commands could read a key that
-- `ctx.getParameter` refused outright).
-- 25 guards the lifecycle (`a parameter version starts proposed`), so the fixture follows the real path:
-- proposed, then approved — which is also what makes this a test of the state the founder's approval produces.
insert into ops.commitment_parameters (param_key, commitment_id, version_no, value, value_type, is_weakening,
                                       status, effective_from, rationale_sha256, proposed_by)
select 'C5.sample_parameter_for_tests', c.id, 1, '42'::jsonb, 'integer', false, 'proposed',
       now() - interval '1 day', repeat('a', 64), '00000000-0000-0000-0000-000000000000'
  from ops.commitments c where c.code = 'C5';
-- `ck_commitment_parameters__approved`: an approved version names its approver, its Decision Record and an
-- effective_from at or after the approval — the shape the founder's approval actually produces.
update ops.commitment_parameters
   set status = 'approved', approved_at = now() - interval '2 days',
       approved_by = '00000000-0000-0000-0000-000000000001', dr_id = gen_random_uuid()
 where param_key = 'C5.sample_parameter_for_tests';
select is((select value from platform.get_commitment_parameter('C5.sample_parameter_for_tests', now())), '42'::jsonb,
          'platform.commitment_parameter.approved_value_resolves');

select * from finish();
rollback;
