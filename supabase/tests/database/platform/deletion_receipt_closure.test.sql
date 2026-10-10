-- platform.deletion_receipts.closure_id (reported by the 10 Identity & Access build). An account closure was
-- keyed by `platform.scope_digest(array[closure_id])` landing in `scope_digest_sha256`, which made
-- `iam.ConfirmAccountErasures` depend on every eraser in every module computing byte-identical digest input:
-- one mismatch leaves the closure open forever with no error anywhere. The column makes it a lookup.
begin;
select plan(7);

select tests.make_practitioner() as prc_1 \gset
select app.uuid_v7() as closure_1 \gset

-- 1. The column exists, is nullable (not every receipt belongs to a closure) and is indexed.
select col_is_null('platform', 'deletion_receipts', 'closure_id', 'platform.deletion_receipts.closure_id_is_nullable');
select ok(exists (select 1 from pg_indexes where schemaname = 'platform' and indexname = 'ix_deletion_receipts__closure_id'),
          'platform.deletion_receipts.closure_id_is_indexed');

-- 2. RecordDeletionReceipt accepts it, and a caller that passes nothing still works (every existing call site).
select tests.act_as_writer('iam');
select platform.record_deletion_receipt('account_deletion', 'iam', platform.scope_digest(array[:'closure_1'::uuid]),
  'executed', now(), null, null, null, :'prc_1'::uuid, null, null, 3::bigint, 0::bigint, 0::bigint,
  null, false, true, null, null, :'closure_1'::uuid) as receipt_with_closure \gset
select platform.record_deletion_receipt('retention', 'iam', platform.scope_digest(array[]::uuid[])) as receipt_without_closure \gset

select tests.act_as_system();
select is((select closure_id from platform.deletion_receipts where id = :'receipt_with_closure'), :'closure_1'::uuid,
          'platform.deletion_receipts.closure_id_is_recorded');
select is((select closure_id from platform.deletion_receipts where id = :'receipt_without_closure'), null,
          'platform.deletion_receipts.closure_id_defaults_to_null');

-- 3. The digest keeps working, so receipts written before the column stay valid and 10 can read either.
select is((select scope_digest_sha256 from platform.deletion_receipts where id = :'receipt_with_closure'),
          platform.scope_digest(array[:'closure_1'::uuid]),
          'platform.deletion_receipts.scope_digest_still_written');
select is((select count(*)::int from platform.deletion_receipts d
            where d.closure_id = :'closure_1'::uuid
               or d.scope_digest_sha256 = platform.scope_digest(array[:'closure_1'::uuid])), 1,
          'platform.deletion_receipts.closure_lookup_matches_either_way');

-- 4. Receipts stay append-only: the new column opens no update path. `writer_platform` has no UPDATE privilege
-- on the table at all (26 §6.2 "written only through the kernel functions"), so the refusal is 42501 before the
-- append-only trigger is even reached — the stronger of the two answers.
select tests.act_as_writer('platform');
select throws_ok(
  format($$ update platform.deletion_receipts set closure_id = null where id = %L $$, :'receipt_with_closure'),
  '42501', null, 'platform.deletion_receipts.closure_id_is_append_only');

select * from finish();
rollback;
