-- The seal-lock test for 35 R-115(b) (90 §4.2 gate), named standing.seal_takes_chain_day_lock: SealChainDay
-- takes the same transaction-scoped advisory lock as the DR insert trigger before it reads the day's last row,
-- so a DR committing at the day boundary is never missed. Plus the seal guards of 18 §3.6.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(11);

-- Held advisory locks of this backend, as the bigint keys pg_advisory_xact_lock(bigint) took.
create temp view my_advisory_keys as
select ((l.classid::bigint << 32) | l.objid::bigint) as key
  from pg_locks l
 where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.objsubid = 1;

-- Taxonomy v1 is published by migration 20261010590000; this stays for older databases and is a no-op once it is
-- (a published version is frozen, so the update must not touch it).
update standing.reason_code_versions set status = 'published', effective_from = now() - interval '1 minute' where version_no = 1 and status = 'draft';

select is(standing.chain_day_lock_key('2026-10-08'), hashtextextended('standing.dr_chain:2026-10-08', 0),
          'standing.seal_takes_chain_day_lock: the day lock key is hashtextextended(''standing.dr_chain:'' || chain_day, 0)');

-- 1. A DR insert takes today's lock and holds it until commit.
select tests.act_as_writer('standing');
select decision_record_id as dr_today from standing.record_decision(jsonb_build_object(
  'action', 'REVIEW/withdraw', 'producerModule', 'standing', 'commandName', 'standing.WithdrawAccountReview',
  'commandExecutionId', gen_random_uuid(), 'actor', jsonb_build_object('kind', 'system', 'systemJob', 'standing.withdraw_on_case_closed'),
  'reasonCode', 'REVIEW/overturned', 'reasoning', 'The trust and safety case closed in the practitioner''s favour.',
  'subject', jsonb_build_object('type', 'account_review', 'id', gen_random_uuid()))) \gset
select tests.reset_actor();
select ok(exists (select 1 from my_advisory_keys where key = standing.chain_day_lock_key((clock_timestamp() at time zone 'UTC')::date)),
          'standing.seal_takes_chain_day_lock: the DR insert holds the chain-day advisory lock of its day');

-- 2. Sealing a day that has not ended (plus grace) is refused.
select tests.act_as_writer('standing');
select throws_like(format('select standing.seal_chain_day(%L, 15)', (now() at time zone 'UTC')::date),
                   'STANDING.CHAIN_DAY_NOT_ENDED%', 'standing.seal_takes_chain_day_lock: a day is sealed only after it ended plus the grace');

-- 3. Sealing yesterday (no DRs, first sealed day) takes yesterday's lock before reading, and is idempotent.
select standing.seal_chain_day((now() at time zone 'UTC')::date - 1, 0) as day1 \gset
select tests.reset_actor();
select ok(exists (select 1 from my_advisory_keys where key = standing.chain_day_lock_key((now() at time zone 'UTC')::date - 1)),
          'standing.seal_takes_chain_day_lock: SealChainDay holds the same advisory lock as the DR insert (35 R-115(b))');
select results_eq(format($$ select dr_count, prev_day_root_sha256::text, day_root_sha256::text, status
                              from standing.decision_chain_days where id = %L $$, :'day1'),
                  format($$ values (0, %L, %L, 'sealed') $$, repeat('0', 64),
                         standing.day_root_sha256(repeat('0', 64), (now() at time zone 'UTC')::date - 1, 0,
                                                  standing.day_genesis_sha256((now() at time zone 'UTC')::date - 1))),
                  'standing.seal_takes_chain_day_lock: an empty first day seals over its genesis hash from 64 zeros');
select tests.act_as_writer('standing');
select is(standing.seal_chain_day((now() at time zone 'UTC')::date - 1, 0), :'day1'::uuid,
          'standing.seal_takes_chain_day_lock: sealing is idempotent per day');

-- 4. Days chain gaplessly: a day whose previous day is not sealed is refused.
select throws_like(format('select standing.seal_chain_day(%L, 0)', (now() at time zone 'UTC')::date - 3),
                   'STANDING.PREVIOUS_DAY_NOT_SEALED%', 'standing.seal_takes_chain_day_lock: the previous day must be sealed first');
select tests.reset_actor();

-- 5. Today, sealed directly here as a stand-in for the job after midnight, refuses inserts; its root chains
--    to yesterday's root.
insert into standing.decision_chain_days (chain_day, dr_count, first_dr_id, last_dr_id, last_row_sha256,
                                          prev_day_root_sha256, day_root_sha256, sealed_at)
select (now() at time zone 'UTC')::date, s.*, now() from standing.compute_chain_day_seal((now() at time zone 'UTC')::date) s;
select is((select prev_day_root_sha256 from standing.decision_chain_days where chain_day = (now() at time zone 'UTC')::date),
          (select day_root_sha256 from standing.decision_chain_days where id = :'day1'),
          'standing.seal_takes_chain_day_lock: a day root commits to the previous day''s root');
select tests.act_as_system();
select results_eq($$ select result from standing.verify_chain_day((now() at time zone 'UTC')::date) $$, $$ values ('ok'::text) $$,
                  'standing.dr_chain_verifies: two chained days verify');
select tests.act_as_writer('standing');
select throws_like($$ select * from standing.record_decision(jsonb_build_object(
  'action', 'REVIEW/withdraw', 'producerModule', 'standing', 'commandName', 'standing.WithdrawAccountReview',
  'commandExecutionId', gen_random_uuid(), 'actor', jsonb_build_object('kind', 'system', 'systemJob', 'standing.withdraw_on_case_closed'),
  'reasonCode', 'REVIEW/overturned', 'reasoning', 'The trust and safety case closed in the practitioner''s favour.',
  'subject', jsonb_build_object('type', 'account_review', 'id', gen_random_uuid()))) $$,
  'STANDING.CHAIN_DAY_SEALED%', 'standing.seal_takes_chain_day_lock: the chain trigger refuses inserts into a sealed day');
select tests.reset_actor();

-- 6. Only standing's writer runs the seal; other writers and request roles cannot.
select tests.act_as_writer('pay');
select throws_like(format('select standing.seal_chain_day(%L, 0)', (now() at time zone 'UTC')::date - 2),
                   '%permission denied%', 'standing.seal_takes_chain_day_lock: other writer roles cannot seal');
select tests.reset_actor();

select * from finish();
rollback;
