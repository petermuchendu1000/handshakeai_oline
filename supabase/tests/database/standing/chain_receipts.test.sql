-- standing.decision_chain_receipts (20261009180000): anchor receipt bytes, append-only, hash bound to the bytes;
-- writer_standing inserts, chain:read staff and jobs read, nobody else. Plus the module-18 build parameters.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(9);

select tests.act_as_writer('standing');
select standing.seal_chain_day((now() at time zone 'UTC')::date - 400, 0) as day_id \gset
insert into standing.decision_chain_anchors (chain_day_id, provider, attempt_no, status)
values (:'day_id', 'opentimestamps', 1, 'pending_confirmation') returning id as anchor_id \gset
insert into standing.decision_chain_receipts (anchor_id, receipt, receipt_sha256)
values (:'anchor_id', '\x0102'::bytea, encode(sha256('\x0102'::bytea), 'hex'));
select throws_like(format($$insert into standing.decision_chain_receipts (anchor_id, receipt, receipt_sha256) values (%L, '\x03'::bytea, repeat('0', 64))$$, :'anchor_id'),
  '%', 'standing.chain_receipt_hash_bound: a receipt whose hash is not sha256(receipt) (or a second receipt for one anchor) is refused');
select tests.reset_actor();

select * from tests.assert_append_only('standing.decision_chain_receipts');

select tests.act_as_system();
select is(tests.visible_count('standing.decision_chain_receipts'), 1, 'standing.chain_receipts_rls: jobs read receipts');
select tests.reset_actor();
select tests.act_as_anon();
select ok(tests.raises('select count(*) from standing.decision_chain_receipts'), 'standing.chain_receipts_rls: anon has no access');
select tests.reset_actor();
select tests.act_as_writer('pay');
select ok(tests.raises($$insert into standing.decision_chain_receipts (anchor_id, receipt, receipt_sha256) values (gen_random_uuid(), '\x01', repeat('0', 64))$$),
  'standing.chain_receipts_rls: another module''s writer cannot insert');
select tests.reset_actor();

select is((select count(*)::int from platform.config_parameters where owner_module = 'standing'
            and key in ('standing.chain_seal_grace_minutes','standing.anchor_max_attempts','standing.chain_verify_sample_days',
                        'standing.appeal_statement_max_chars','standing.appeal_max_attachments','standing.appeal_max_file_bytes',
                        'standing.appeal_draft_retention_days','standing.reviewer_max_open_appeals',
                        'standing.appeal_unassigned_escalation_hours','standing.response_reminder_days_before')), 10,
          'standing.build_parameters_seeded: the ten Standing parameters exist');
select is((select value from platform.get_parameter('standing.appeal_statement_max_chars', now())), '5000'::jsonb,
          'standing.build_parameters_seeded: appeal statements are limited to 5,000 characters (18 §2.2)');

select * from finish();
rollback;
