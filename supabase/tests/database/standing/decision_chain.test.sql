-- standing.dr_chain_verifies (90 §4.2 gate; 18 §10.1 STD-2; 31 §6.3, §6.5) and the canonical
-- serialisation vectors (`standing.dr_canonical_v1_vectors`, 31 §6.3): the SQL canonical form and hashes
-- equal values computed independently from the 31 §6.3 encoding table.
begin;
create extension if not exists pgtap with schema extensions;
-- pgTAP lives in `extensions`; job roles get usage for this transaction only, so assertions run under them.
grant usage on schema extensions to app_system, app_retention;
select plan(24);

-- ---------------------------------------------------------------------------------------------------------
-- Canonical serialisation vectors (independent implementation of 31 §6.3, computed outside the database)
-- ---------------------------------------------------------------------------------------------------------
select is(standing.jcs('{"b":1.5,"a":[true,null,"é\n"],"amount":{"currency":"USD","amount_minor":"125000"}}'::jsonb),
          '{"a":[true,null,"é\n"],"amount":{"amount_minor":"125000","currency":"USD"},"b":1.5}',
          'standing.dr_canonical_v1_vectors: JCS sorts keys and keeps strings as JSON.stringify does');
select is(standing.jcs('[1e30, 4.50, 0.002, 1e-7, 0.000001, 123456789012345680000, 9007199254740992, -0, 100]'::jsonb),
          '[1e+30,4.5,0.002,1e-7,0.000001,123456789012345680000,9007199254740992,0,100]',
          'standing.dr_canonical_v1_vectors: JCS numbers follow ECMAScript Number::toString (RFC 8785 §3.2.2.3)');
select is(standing.jcs(jsonb_build_object(chr(64307), 4, chr(8364), 1, chr(128512), 2, 'z', 3)),
          '{"z":3,"' || chr(8364) || '":1,"' || chr(128512) || '":2,"' || chr(64307) || '":4}',
          'standing.dr_canonical_v1_vectors: JCS orders keys by UTF-16 code units');
select is(standing.day_genesis_sha256('2026-10-08'),
          'e63ea0246c703833a89438f7e1ffd6d81e5d8ff4021f1b206667c38ac1e4471b'::char(64),
          'standing.dr_canonical_v1_vectors: day genesis hash');

create temp table vector_row on commit drop as
select jsonb_build_object(
  'hash_version', 1, 'ref', 'DR-2026-10-08-000001', 'chain_day', '2026-10-08', 'chain_seq', 1,
  'prev_sha256', 'e63ea0246c703833a89438f7e1ffd6d81e5d8ff4021f1b206667c38ac1e4471b',
  'action', 'RESTRICT/impose', 'producer_module', 'standing', 'reason_code', 'RESTRICT/account_sharing',
  'reason_code_version_no', 1, 'actor_kind', 'staff', 'actor_user_id', '0192f2a0-0000-7000-8000-000000000101',
  'actor_role', 'ts_lead', 'second_approver_user_id', '0192f2a0-0000-7000-8000-000000000102',
  'second_approver_role', 'legal_approver', 'subject_type', 'restriction',
  'subject_id', '0192f2a0-0000-7000-8000-000000000201', 'subject_practitioner_id', '0192f2a0-0000-7000-8000-000000000301',
  'case_type', 'account_review', 'case_id', '0192f2a0-0000-7000-8000-000000000401',
  'reasoning_sha256', repeat('a', 64), 'snapshot_sha256', repeat('b', 64),
  'snapshot_template_version_id', '0192f2a0-0000-7000-8000-000000000501', 'snapshot_channel', 'page',
  'commitments', array['C5','C16','C4'], 'review_route_type', 'appeal', 'review_sla_code', 'SLA-APPEAL',
  'facts', jsonb_build_object('scope', 'new_briefs', 'amount', jsonb_build_object('currency', 'USD', 'amount_minor', '125000'),
                              'ratio', 1.5, 'evidence_digest', repeat('c', 64)),
  'facts_schema_version', 1, 'command_name', 'ops.ApproveRestriction',
  'command_execution_id', '0192f2a0-0000-7000-8000-000000000601', 'recorded_at', '2026-10-08T09:12:03.120000Z') as j;

select is(standing.sha256_hex(standing.dr_canonical_v1(jsonb_populate_record(null::standing.decision_records, v.j))),
          'e2368d7e796954f0b99d91760aec6e2e3aa634f8b3de704785b64c1d5e6eea3d'::char(64),
          'standing.dr_canonical_v1_vectors: canonical form of the reference row')
  from vector_row v;
select is(standing.dr_row_sha256(jsonb_populate_record(null::standing.decision_records, v.j)),
          'a0476fcf575756ca2540b4b779c9cf8369063298c8485e7e9da9242cb20764b5'::char(64),
          'standing.dr_canonical_v1_vectors: row hash = sha256(prev || canonical)')
  from vector_row v;
select is(standing.day_root_sha256(repeat('0', 64), '2026-10-08', 1, 'a0476fcf575756ca2540b4b779c9cf8369063298c8485e7e9da9242cb20764b5'),
          '087fcb9e71dcba14ae165fa1d95419f372e2b46eb1d1c1ccb4b069150fd2a9e2'::char(64),
          'standing.dr_canonical_v1_vectors: day root of a first day with one DR');
select is(standing.day_root_sha256(repeat('0', 64), '2026-10-07', 0, standing.day_genesis_sha256('2026-10-07')),
          'f48235367742d3d5afbaaac506b1d05bbc485cffcc3fa057872bb3f0ec39fbad'::char(64),
          'standing.dr_canonical_v1_vectors: day root of an empty day uses its genesis hash');

-- ---------------------------------------------------------------------------------------------------------
-- Fixtures: a published taxonomy, a practitioner, one clean evidence file
-- ---------------------------------------------------------------------------------------------------------
-- Taxonomy v1 is published by migration 20261010590000; this stays for older databases and is a no-op once it is
-- (a published version is frozen, so the update must not touch it).
update standing.reason_code_versions set status = 'published', effective_from = now() - interval '1 minute' where version_no = 1 and status = 'draft';
select tests.make_practitioner() as prc \gset
select tests.make_staff(array['ts_lead']) as ts_lead \gset
select tests.make_staff(array['legal_approver']) as legal \gset

insert into platform.files (id, bucket, object_path, path_scope, practitioner_id, owner_module, owner_type, owner_id,
                            classification, declared_mime_type, max_size_bytes, size_bytes, sha256, status, scan_status)
values ('0192f2a0-0000-7000-8000-00000000e001', 'evidence',
        'p/' || :'prc' || '/standing/evidence_item/0192f2a0-0000-7000-8000-00000000e0a1/0192f2a0-0000-7000-8000-00000000e001.pdf',
        'practitioner', :'prc', 'standing', 'evidence_item', '0192f2a0-0000-7000-8000-00000000e0a1', 'pii_indirect',
        'application/pdf', 1000000, 2048, repeat('d', 64), 'available', 'clean');

select tests.act_as_writer('ops');
select evidence_item_id as evd from standing.attach_evidence(jsonb_build_object(
  'fileId', '0192f2a0-0000-7000-8000-00000000e001', 'contentSha256', repeat('d', 64), 'source', 'ts_case',
  'mediaKind', 'document', 'capturedBy', jsonb_build_object('kind', 'staff', 'userId', :'ts_lead'),
  'subjectPractitionerId', :'prc', 'correlationId', gen_random_uuid())) \gset
select tests.reset_actor();

-- Two DRs of today through the kernel: a restriction with evidence and a system withdrawal.
select tests.act_as_writer('standing');
select decision_record_id as dr1 from standing.record_decision(jsonb_build_object(
  'action', 'RESTRICT/impose', 'producerModule', 'standing', 'commandName', 'ops.ApproveRestriction',
  'commandExecutionId', gen_random_uuid(), 'actor', jsonb_build_object('kind', 'staff', 'userId', :'ts_lead', 'role', 'ts_lead'),
  'reasonCode', 'RESTRICT/account_sharing', 'reasoning', 'The account was used from two identities on the same brief, see the attached report.',
  'evidence', jsonb_build_array(jsonb_build_object('evidenceItemId', :'evd', 'visible', true)),
  'subject', jsonb_build_object('type', 'restriction', 'id', gen_random_uuid()), 'subjectPractitionerId', :'prc',
  'case', jsonb_build_object('type', 'account_review', 'id', gen_random_uuid()),
  'secondApproverUserId', :'legal', 'secondApproverRole', 'legal_approver',
  'snapshot', jsonb_build_object('templateVersionId', gen_random_uuid(), 'channel', 'page', 'text', 'Your account is restricted while we review it.'),
  'reviewRoute', jsonb_build_object('type', 'appeal', 'slaCode', 'SLA-APPEAL'),
  'facts', jsonb_build_object('scope', 'new_briefs'))) \gset
select decision_record_id as dr3 from standing.record_decision(jsonb_build_object(
  'action', 'REVIEW/withdraw', 'producerModule', 'standing', 'commandName', 'standing.WithdrawAccountReview',
  'commandExecutionId', gen_random_uuid(), 'actor', jsonb_build_object('kind', 'system', 'systemJob', 'standing.withdraw_on_case_closed'),
  'reasonCode', 'REVIEW/overturned', 'reasoning', 'The trust and safety case closed in the practitioner''s favour, so the review is withdrawn.',
  'subject', jsonb_build_object('type', 'restriction', 'id', gen_random_uuid()), 'subjectPractitionerId', :'prc')) \gset
select tests.reset_actor();

select results_eq(
  $$ select chain_seq, prev_sha256 = lag(row_sha256, 1, standing.day_genesis_sha256(chain_day)) over (order by chain_seq)
       from standing.decision_records where chain_day = (now() at time zone 'UTC')::date order by chain_seq $$,
  $$ values (1, true), (2, true) $$,
  'standing.dr_chain_verifies: DRs of a day are numbered gaplessly and each links to the previous row hash');
select ok((select bool_and(row_sha256 = standing.dr_row_sha256(r)) from standing.decision_records r),
          'standing.dr_chain_verifies: every stored row hash equals sha256(prev || canonical_v1(row))');
select is((select ref from standing.decision_records where id = :'dr1'),
          'DR-' || to_char((now() at time zone 'UTC')::date, 'YYYY-MM-DD') || '-000001',
          'standing.dr_chain_verifies: ref is DR-YYYY-MM-DD-NNNNNN from chain day and sequence');
select is((select facts ->> 'evidence_digest' from standing.decision_records where id = :'dr1'),
          standing.sha256_hex(:'evd' || ':' || repeat('d', 64) || ':true')::text,
          'standing.dr_chain_verifies: facts.evidence_digest binds the cited evidence hashes');
select is((select count(*)::int from platform.outbox_events where type = 'standing.decision.recorded'
            and decision_record_id in (:'dr1', :'dr3')), 2,
          'standing.dr_chain_verifies: standing.decision.recorded is written in the same transaction');

-- Seal today's rows as the seal job would (the guard that the day has ended is tested in seal_lock.test.sql).
insert into standing.decision_chain_days (chain_day, dr_count, first_dr_id, last_dr_id, last_row_sha256,
                                          prev_day_root_sha256, day_root_sha256, sealed_at)
select (now() at time zone 'UTC')::date, s.*, now() from standing.compute_chain_day_seal((now() at time zone 'UTC')::date) s;

select tests.act_as_system();
select results_eq($$ select result, checked_rows from standing.verify_chain_day((now() at time zone 'UTC')::date) $$,
                  $$ values ('ok'::text, 2) $$,
                  'standing.dr_chain_verifies: a sealed day verifies');
select tests.reset_actor();

-- A sealed day refuses further DRs (the command retries into the next day).
select tests.act_as_writer('standing');
select throws_like($$ select * from standing.record_decision(jsonb_build_object(
  'action', 'REVIEW/withdraw', 'producerModule', 'standing', 'commandName', 'standing.WithdrawAccountReview',
  'commandExecutionId', gen_random_uuid(), 'actor', jsonb_build_object('kind', 'system', 'systemJob', 'standing.withdraw_on_case_closed'),
  'reasonCode', 'REVIEW/overturned', 'reasoning', 'The trust and safety case closed in the practitioner''s favour, so the review is withdrawn.',
  'subject', jsonb_build_object('type', 'restriction', 'id', gen_random_uuid()))) $$,
  'STANDING.CHAIN_DAY_SEALED%', 'standing.dr_chain_verifies: a sealed day refuses inserts');
select tests.reset_actor();

-- Tampering (a deliberate row edit in a scratch database, 90 §4.2 DoD) is detected.
savepoint tamper;
alter table standing.decision_records disable trigger decision_records__append_only;
update standing.decision_records set facts = facts || '{"scope":"account"}' where id = :'dr1';
select tests.act_as_system();
select results_eq($$ select result, first_bad_dr_id from standing.verify_chain_day((now() at time zone 'UTC')::date) $$,
                  format($$ values ('row_mismatch'::text, %L::uuid) $$, :'dr1'),
                  'standing.dr_chain_verifies: an edited fact is detected as row_mismatch at that DR');
rollback to savepoint tamper;

savepoint tamper_hash;
alter table standing.decision_records disable trigger decision_records__append_only;
update standing.decision_records set chain_seq = 3 where id = :'dr3';
select tests.act_as_system();
select results_eq($$ select result from standing.verify_chain_day((now() at time zone 'UTC')::date) $$,
                  $$ values ('gap'::text) $$,
                  'standing.dr_chain_verifies: a missing sequence number (removed DR) is detected as a gap');
rollback to savepoint tamper_hash;

savepoint tamper_evidence;
alter table standing.evidence_items disable trigger evidence_items__append_only;
update standing.evidence_items set content_sha256 = repeat('e', 64) where id = :'evd';
select tests.act_as_system();
select results_eq($$ select result, first_bad_dr_id from standing.verify_chain_day((now() at time zone 'UTC')::date) $$,
                  format($$ values ('row_mismatch'::text, %L::uuid) $$, :'dr1'),
                  'standing.dr_chain_verifies: a swapped evidence hash breaks the DR''s evidence digest');
rollback to savepoint tamper_evidence;

savepoint tamper_root;
alter table standing.decision_chain_days disable trigger decision_chain_days__guard;
update standing.decision_chain_days set dr_count = 1;
select tests.act_as_system();
select results_eq($$ select result from standing.verify_chain_day((now() at time zone 'UTC')::date) $$,
                  $$ values ('gap'::text) $$,
                  'standing.dr_chain_verifies: a day row that disagrees with its DRs is detected');
rollback to savepoint tamper_root;

-- Erasure keeps the chain verifiable (STD-17): deleting companion texts as app_retention changes nothing hashed.
savepoint erase;
select tests.act_as_retention();
delete from standing.decision_record_texts where subject_practitioner_id = :'prc';
select tests.act_as_system();
select results_eq($$ select result from standing.verify_chain_day((now() at time zone 'UTC')::date) $$,
                  $$ values ('ok'::text) $$,
                  'standing.erasure_keeps_chain_verifiable: erasing texts leaves the day verifiable');
rollback to savepoint erase;
select tests.reset_actor();

-- Verification is restricted to system, chain:read staff and standing's own writer (35 R-115(c)).
select tests.act_as_practitioner(:'prc');
select throws_like($$ select * from standing.verify_chain_day((now() at time zone 'UTC')::date) $$, 'STANDING.FORBIDDEN%',
                   'standing.dr_chain_verifies: a practitioner cannot run the verifier');
select tests.reset_actor();

-- The chain day row itself moves only along 18 §3.6.
select throws_like($$ update standing.decision_chain_days set status = 'confirmed' $$,
                   'STANDING.CHAIN_DAY_TRANSITION_INVALID%', 'standing.dr_chain_verifies: chain day status moves only along §3.6');
select lives_ok($$ update standing.decision_chain_days set status = 'anchor_pending' $$,
                'standing.dr_chain_verifies: sealed -> anchor_pending is allowed');
select throws_like($$ update standing.decision_chain_days set day_root_sha256 = repeat('f', 64) $$,
                   'APPEND_ONLY_VIOLATION%', 'standing.dr_chain_verifies: hash columns of a chain day never change');

select * from finish();
rollback;
