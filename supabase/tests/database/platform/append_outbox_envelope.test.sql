-- platform.append_outbox_envelope (26 §5.1 AppendOutbox): producer fence, per-aggregate sequence, seq returned.
begin;
select plan(4);

select tests.act_as_writer('iam');
select is((select aggregate_seq from platform.append_outbox_envelope(
  '{"id":"0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e11","type":"iam.user.created","version":1,"occurred_at":"2026-10-08T10:00:00.000Z",
    "producer":{"module":"iam","release":"test"},"aggregate":{"type":"user","id":"0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e10"},
    "actor":{"kind":"anonymous","id":null},"tenant_id":null,"subject_practitioner_id":null,"decision_record_id":null,
    "correlation_id":"0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e12","causation_id":null,"pii":"pseudonymous",
    "payload":{"user_id":"0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e10","signup_host":"app","locale":"en"}}'::jsonb, true)),
  1::bigint, 'platform.append_outbox_envelope.first_seq_is_one');
select is((select aggregate_seq from platform.append_outbox_envelope(
  '{"id":"0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e13","type":"iam.mfa_factor.enrolled","version":1,"occurred_at":"2026-10-08T10:00:01.000Z",
    "producer":{"module":"iam","release":"test"},"aggregate":{"type":"user","id":"0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e10"},
    "actor":{"kind":"anonymous","id":null},"correlation_id":"0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e12","pii":"pseudonymous",
    "payload":{"user_id":"0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e10","factor_type":"totp"}}'::jsonb, false)),
  2::bigint, 'platform.append_outbox_envelope.seq_increments_per_aggregate');
select throws_like($$ select * from platform.append_outbox_envelope(
  '{"type":"pay.statement.published","version":1,"producer":{"release":"t"},"aggregate":{"type":"statement","id":"0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e14"},
    "actor":{"kind":"system","job":"pay.x"},"correlation_id":"0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e12","pii":"none","payload":{}}'::jsonb) $$,
  '%PRODUCER_MISMATCH%', 'platform.append_outbox_envelope.producer_fenced');
select tests.act_as_anon();
select throws_ok($$ select * from platform.append_outbox_envelope('{}'::jsonb) $$, '42501', null,
  'platform.append_outbox_envelope.request_roles_denied');

select * from finish();
rollback;
