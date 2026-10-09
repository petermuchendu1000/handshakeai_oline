-- Delivery batches, files, items, exclusions, criteria, datasheets, acceptance, rework and attempts
-- (21 §2.2, §3.3, §3.4, §3.6, §4.3–§4.9, §6.2, §10.1): delivery.ready_requires_signed_manifest,
-- delivery.ready_requires_all_criteria_measured, delivery.delivered_files_immutable,
-- delivery.restricted_requires_lab_key_encryption, delivery.single_acceptance_per_batch,
-- delivery.superseded_has_replacement, delivery.cross_tenant_batch_read_denied,
-- delivery.retention_writes_deletion_receipt (database part), delivery.rework_never_reverses_pay,
-- delivery.storage_has_no_direct_read_policy, delivery.no_silent_exclusions (database part),
-- delivery.rows_carry_pinned_standard (database part), the reporting view delivery.rv_batch_timeliness.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(88);

\set prj '01920000-0000-7000-8000-00000000d001'
\set sow '01920000-0000-7000-8000-00000000d501'
\set sv '01920000-0000-7000-8000-0000000005a1'

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_staff(array['delivery_lead']) as dl \gset
select set_config('t.lab_a', :'lab_a', true), set_config('t.prj', :'prj', true), set_config('t.sow', :'sow', true), set_config('t.sv', :'sv', true);

-- Signing keys of the one registry (platform.signing_keys, ADR-0018).
insert into platform.signing_keys (key_ref, purpose, public_key, fingerprint_sha256, status, activated_at, retired_at) values
  ('art-2026-10', 'artifact', repeat('A', 43), repeat('1', 64), 'active', now(), null),
  ('art-2026-11', 'artifact', repeat('B', 43), repeat('2', 64), 'retired', now() - interval '30 days', now()),
  ('rec-2026-10', 'record', repeat('C', 43), repeat('3', 64), 'active', now(), null);

insert into delivery.export_schemas (id, version, major, status, row_schemas, datasheet_schema_version, datasheet_field_definitions, changelog_md,
  pii_lint_passed, published_at, published_by, second_approver_id)
values ('01920000-0000-7000-8000-0000000b0001', '1.0.0', 1, 'draft', '{"pairwise":{"type":"object","properties":{"item_id":{},"verdict":{}}}}', 1, '{}', 'v1',
        false, null, null, null);
update delivery.export_schemas set status = 'published', pii_lint_passed = true, published_at = now(), published_by = gen_random_uuid(), second_approver_id = gen_random_uuid();

create function pg_temp.destination(p_lab uuid, p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v jsonb;
begin
  v := jsonb_build_object('id', gen_random_uuid(), 'lab_org_id', p_lab, 'name', 'Downloads', 'kind', 'download', 'status', 'pending_verification',
         'format', 'jsonl', 'export_schema_id', '01920000-0000-7000-8000-0000000b0001', 'encryption_mode', 'platform_managed',
         'configured_by', gen_random_uuid(), 'is_default', false, 'notify_email', true, 'requires_security_approval', false,
         'consecutive_failures', 0, 'created_at', now(), 'updated_at', now(), 'lock_version', 0) || p_extra;
  insert into delivery.delivery_destinations select * from jsonb_populate_record(null::delivery.delivery_destinations, v);
  update delivery.delivery_destinations set status = 'verified', verified_at = now() where id = (v ->> 'id')::uuid and not requires_security_approval;
  return (v ->> 'id')::uuid;
end $$;
-- A storage object of the batch in bucket `deliveries` (26 platform.files, tenant prefix).
create function pg_temp.file(p_lab uuid, p_batch uuid, p_path text) returns uuid language sql as $$
  insert into platform.files (bucket, object_path, path_scope, lab_org_id, owner_module, owner_type, owner_id, classification,
    access_permission, declared_mime_type, max_size_bytes, size_bytes, status, scan_status)
  values ('deliveries', 't/' || p_lab || '/delivery/delivery_batches/' || p_batch || '/' || p_path, 'tenant', p_lab, 'delivery',
          'delivery_batch', p_batch, 'tenant_confidential', 'deliveries:read', 'application/octet-stream', 45000000, 1000, 'available', 'clean')
  returning id;
$$;
create function pg_temp.batch(p_lab uuid, p_destination uuid, p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v jsonb; d delivery.delivery_destinations;
begin
  select * into d from delivery.delivery_destinations where id = p_destination;
  v := jsonb_build_object('id', gen_random_uuid(), 'lab_org_id', p_lab, 'project_id', current_setting('t.prj'), 'ref', app.new_ref('BT'),
         'sequence_no', coalesce((select max(sequence_no) from delivery.delivery_batches where project_id = current_setting('t.prj')::uuid), 0) + 1,
         'destination_id', p_destination, 'export_schema_id', d.export_schema_id, 'format', d.format, 'kind', 'regular', 'status', 'preparing',
         'cutoff_at', now(), 'sow_version_id', current_setting('t.sow'), 'expected_criterion_count', 2, 'encryption_mode', d.encryption_mode,
         'recipient_fingerprints', d.recipient_fingerprints, 'security_tier', 'standard', 'retention_until', current_date + 365,
         'auto_accept_enabled', false, 'item_count', 0, 'correction_count', 0, 'retraction_count', 0, 'excluded_count', 0, 'file_count', 0,
         'total_bytes', 0, 'standard_version_ids', '{}', 'brief_types', '{}', 'preparation_started_at', now(),
         'created_at', now(), 'updated_at', now(), 'lock_version', 0) || p_extra;
  insert into delivery.delivery_batches select * from jsonb_populate_record(null::delivery.delivery_batches, v);
  return (v ->> 'id')::uuid;
end $$;
-- Writes the content of a preparing batch: one data shard with two rows, an excluded item, the manifest and its
-- signature, the datasheet JSON and its draft, and the SOW criteria (p_criteria of them); returns nothing.
create function pg_temp.content(p_batch uuid, p_criteria int default 2, p_encryption text default 'none') returns void language plpgsql as $$
declare b delivery.delivery_batches; v_data uuid; v_shard uuid := gen_random_uuid(); i int;
begin
  select * into b from delivery.delivery_batches where id = p_batch;
  insert into delivery.delivery_files (id, lab_org_id, batch_id, file_id, path_in_batch, role, brief_type, row_count, schema_version,
    plaintext_sha256, object_sha256, size_bytes, encryption)
  values (v_shard, b.lab_org_id, b.id, pg_temp.file(b.lab_org_id, b.id, 'data/pairwise/part-00000.jsonl'), 'data/pairwise/part-00000.jsonl',
          'data', 'pairwise', 2, '1.0.0', repeat('a', 64), case when p_encryption = 'none' then repeat('a', 64) else repeat('e', 64) end, 1000, p_encryption);
  insert into delivery.batch_items (lab_org_id, batch_id, item_id, item_verdict_id, item_verdict_version, row_kind, standard_version_id, brief_type, delivery_file_id, row_index, row_sha256)
  values (b.lab_org_id, b.id, gen_random_uuid(), gen_random_uuid(), 1, 'new', current_setting('t.sv')::uuid, 'pairwise', v_shard, 0, repeat('b', 64)),
         (b.lab_org_id, b.id, gen_random_uuid(), gen_random_uuid(), 1, 'new', current_setting('t.sv')::uuid, 'pairwise', v_shard, 1, repeat('c', 64));
  insert into delivery.batch_item_exclusions (lab_org_id, batch_id, item_id, reason) values (b.lab_org_id, b.id, gen_random_uuid(), 'content_deleted');
  insert into delivery.delivery_files (lab_org_id, batch_id, file_id, path_in_batch, role, plaintext_sha256, object_sha256, size_bytes, encryption) values
    (b.lab_org_id, b.id, pg_temp.file(b.lab_org_id, b.id, 'datasheet.json'), 'datasheet.json', 'datasheet_json', repeat('d', 64), repeat('d', 64), 1000, 'none'),
    (b.lab_org_id, b.id, pg_temp.file(b.lab_org_id, b.id, 'DATASHEET.md'), 'DATASHEET.md', 'datasheet_md', repeat('7', 64), repeat('7', 64), 1000, 'none'),
    (b.lab_org_id, b.id, pg_temp.file(b.lab_org_id, b.id, 'MANIFEST.json'), 'MANIFEST.json', 'manifest', repeat('f', 64), repeat('f', 64), 1000, 'none');
  insert into delivery.delivery_files (lab_org_id, batch_id, file_id, path_in_batch, role, plaintext_sha256, object_sha256, size_bytes, encryption, signing_key_ref)
  values (b.lab_org_id, b.id, pg_temp.file(b.lab_org_id, b.id, 'MANIFEST.json.sig'), 'MANIFEST.json.sig', 'manifest_signature', repeat('9', 64), repeat('9', 64), 1000, 'none', 'art-2026-10');
  insert into delivery.datasheets (lab_org_id, batch_id, version_no, datasheet_schema_version, content, content_sha256)
  values (b.lab_org_id, b.id, 1, 1, '{"summary":{"items":{"value":2,"definition_ref":"export_schema:1.0.0#datasheet.items"}}}', repeat('d', 64));
  for i in 1 .. p_criteria loop
    insert into delivery.batch_criterion_results (lab_org_id, batch_id, sow_version_id, criterion_key, operator, threshold_dec, measured_dec, met, source_kind, source_ref)
    values (b.lab_org_id, b.id, b.sow_version_id, 'criterion_' || i, 'gte', 0.6, 0.71, true, 'agreement_snapshot', gen_random_uuid());
  end loop;
  update delivery.delivery_batches
     set item_count = 2, excluded_count = 1, file_count = 5, total_bytes = 5000, brief_types = array['pairwise'],
         standard_version_ids = array[current_setting('t.sv')::uuid],
         manifest_file_id = (select file_id from delivery.delivery_files where batch_id = b.id and role = 'manifest'),
         manifest_sha256 = repeat('f', 64), manifest_signature = 'c2lnbmF0dXJlLW9mLXRoZS1tYW5pZmVzdC1ieXRlcy0wMDAwMDAwMA', signing_key_ref = 'art-2026-10'
   where id = b.id;
end $$;
create function pg_temp.ready(p_batch uuid) returns void language sql as $$
  update delivery.delivery_batches set status = 'ready', ready_at = now() where id = p_batch;
$$;
-- DeliverBatch: release, final datasheet, acceptance window (same transaction; the datasheet check is deferred).
create function pg_temp.deliver(p_batch uuid, p_finalise boolean default true) returns void language plpgsql as $$
declare b delivery.delivery_batches;
begin
  select * into b from delivery.delivery_batches where id = p_batch;
  if p_finalise then
    update delivery.datasheets set status = 'final', finalised_at = now(),
           json_file_id = (select file_id from delivery.delivery_files where batch_id = p_batch and role = 'datasheet_json'),
           md_file_id = (select file_id from delivery.delivery_files where batch_id = p_batch and role = 'datasheet_md')
     where batch_id = p_batch and status = 'draft';
  end if;
  update delivery.delivery_batches set status = 'delivered', released_at = now(), delivered_at = now(), released_by = gen_random_uuid(),
         acceptance_due_at = now() + interval '14 days' where id = p_batch;
  set constraints delivery.delivery_batches__final_datasheet immediate;
end $$;
grant execute on all functions in schema pg_temp to public;

select pg_temp.destination(:'lab_a') as dst \gset
select pg_temp.destination(:'lab_b') as dst_b \gset

-- ---------------------------------------------------------------------------------------------------------
-- Preparation settings come from a verified destination (DLV-13)
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.destination(:'lab_a', '{"requires_security_approval":true,"name":"Waiting approval"}') as dst_pending \gset
select throws_like(format($$ select pg_temp.batch(%L, %L) $$, :'lab_a', :'dst_pending'), 'DELIVERY.DESTINATION_NOT_VERIFIED%',
                   'delivery.delivery_batches.prepare_needs_verified_destination');
select throws_like(format($$ select pg_temp.batch(%L, %L, '{"format":"parquet"}') $$, :'lab_a', :'dst'), 'DELIVERY.SETTINGS_MISMATCH%',
                   'delivery.schema_never_switched_silently: a batch uses the destination''s pinned schema and format');
select throws_like(format($$ select pg_temp.batch(%L, %L) $$, :'lab_b', :'dst'), '%fk_delivery_batches__tenant_destination%',
                   'delivery.cross_tenant_batch_read_denied: a batch never targets another tenant''s destination');

-- ---------------------------------------------------------------------------------------------------------
-- MarkBatchReady (C16, DLV-3, DLV-8)
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.batch(:'lab_a', :'dst') as b1 \gset
select throws_like(format($$ select pg_temp.ready(%L) $$, :'b1'), 'DELIVERY.MANIFEST_UNSIGNED%',
                   'delivery.ready_requires_signed_manifest: no files, no manifest, no ready');
select pg_temp.content(:'b1', 1);
update delivery.delivery_files set role = role where false;
select throws_like(format($$ select pg_temp.ready(%L) $$, :'b1'), 'DELIVERY.CRITERIA_INCOMPLETE%',
                   'delivery.ready_requires_all_criteria_measured: one of two SOW criteria measured keeps the batch preparing');
select throws_like(format($$ insert into delivery.batch_criterion_results (lab_org_id, batch_id, sow_version_id, criterion_key, operator, threshold_dec, met, source_kind)
                             values (%L, %L, %L, 'criterion_2', 'gte', 0.6, false, 'count') $$, :'lab_a', :'b1', :'sow'),
                   '%ck_batch_criterion_results__measured%', 'delivery.ready_requires_all_criteria_measured: a criterion row always carries its measured value (AP11)');
select throws_like(format($$ insert into delivery.batch_criterion_results (lab_org_id, batch_id, sow_version_id, criterion_key, operator, threshold_dec, measured_dec, met, source_kind)
                             values (%L, %L, %L, 'criterion_2', 'gte', 0.6, 0.5, true, 'count') $$, :'lab_a', :'b1', :'sow'),
                   '%ck_batch_criterion_results__met%', 'delivery.ready_requires_all_criteria_measured: met follows the measured value and threshold');
insert into delivery.batch_criterion_results (lab_org_id, batch_id, sow_version_id, criterion_key, operator, threshold_int, measured_int, met, source_kind)
values (:'lab_a', :'b1', :'sow', 'completeness_min', 'gte', 2, 2, true, 'count');
update delivery.delivery_batches set item_count = 3 where id = :'b1';
select throws_like(format($$ select pg_temp.ready(%L) $$, :'b1'), 'DELIVERY.COUNTS_MISMATCH%',
                   'delivery.no_silent_exclusions: batch counts equal its included and excluded rows (DLV-8)');
update delivery.delivery_batches set item_count = 2 where id = :'b1';
update delivery.delivery_batches set manifest_signature = null where id = :'b1';
select throws_like(format($$ select pg_temp.ready(%L) $$, :'b1'), '%ck_delivery_batches__ready_signed%',
                   'delivery.ready_requires_signed_manifest: a ready batch carries the Ed25519 signature');
update delivery.delivery_batches set manifest_signature = 'c2lnbmF0dXJlLW9mLXRoZS1tYW5pZmVzdC1ieXRlcy0wMDAwMDAwMA' where id = :'b1';
select throws_like(format($$ update delivery.delivery_batches set signing_key_ref = 'rec-2026-10' where id = %L $$, :'b1'),
                   '%ck_delivery_batches__signing_key_ref%', 'delivery.ready_requires_signed_manifest: manifests are signed with an artifact key, never a record key');
select throws_like(format($$ update delivery.delivery_batches set signing_key_ref = 'art-2099-01' where id = %L $$, :'b1'),
                   '%fk_delivery_batches__signing_key_ref%', 'delivery.ready_requires_signed_manifest: the signing key exists in platform.signing_keys');
select throws_like(format($$ insert into delivery.batch_items (lab_org_id, batch_id, item_id, item_verdict_id, item_verdict_version, row_kind, standard_version_id, brief_type, delivery_file_id, row_index, row_sha256)
                             select lab_org_id, batch_id, item_id, gen_random_uuid(), 1, 'new', standard_version_id, 'pairwise', delivery_file_id, 9, repeat('0', 64)
                               from delivery.batch_items where batch_id = %L limit 1 $$, :'b1'),
                   '%uq_batch_items__batch_item%', 'delivery.no_silent_exclusions: an item is delivered once per batch');
select throws_like(format($$ insert into delivery.batch_item_exclusions (lab_org_id, batch_id, item_id, reason)
                             select lab_org_id, batch_id, item_id, 'quality_hold' from delivery.batch_items where batch_id = %L limit 1 $$, :'b1'),
                   'DELIVERY.ITEM_EXCLUDED%', 'delivery.no_silent_exclusions: an included item is never also excluded');
select throws_like(format($$ insert into delivery.batch_item_exclusions (lab_org_id, batch_id, item_id, reason) values (%L, %L, gen_random_uuid(), 'manual') $$, :'lab_a', :'b1'),
                   '%ck_batch_item_exclusions__manual%', 'delivery.no_silent_exclusions: a manual exclusion states its note and author');
select lives_ok(format($$ select pg_temp.ready(%L) $$, :'b1'), 'delivery.ready_requires_signed_manifest: hashed files, signed manifest, every criterion measured → ready');
select is((select count(*)::int from delivery.batch_items where batch_id = :'b1' and standard_version_id = :'sv'), 2,
          'delivery.rows_carry_pinned_standard: every row records the Standard version it was judged under');

-- DLV-4: from ready, content never changes.
select throws_like(format($$ update delivery.delivery_batches set item_count = 5 where id = %L $$, :'b1'), 'DELIVERY.CONTENT_FROZEN%',
                   'delivery.delivered_files_immutable: batch content columns are frozen from ready');
select throws_like(format($$ update delivery.delivery_batches set manifest_sha256 = repeat('0', 64) where id = %L $$, :'b1'), 'DELIVERY.CONTENT_FROZEN%',
                   'delivery.delivered_files_immutable: the manifest hash never changes');
select throws_like(format($$ insert into delivery.batch_items (lab_org_id, batch_id, item_id, item_verdict_id, item_verdict_version, row_kind, standard_version_id, brief_type, delivery_file_id, row_index, row_sha256)
                             select lab_org_id, batch_id, gen_random_uuid(), gen_random_uuid(), 1, 'new', standard_version_id, 'pairwise', delivery_file_id, 5, repeat('0', 64)
                               from delivery.batch_items where batch_id = %L limit 1 $$, :'b1'),
                   'DELIVERY.CONTENT_FROZEN%', 'delivery.delivered_files_immutable: no row joins a ready batch');
select throws_like(format($$ insert into delivery.delivery_files (lab_org_id, batch_id, file_id, path_in_batch, role, brief_type, row_count, schema_version, plaintext_sha256, object_sha256, size_bytes, encryption)
                             values (%L, %L, pg_temp.file(%L, %L, 'data/pairwise/part-00001.jsonl'), 'data/pairwise/part-00001.jsonl', 'data', 'pairwise', 1, '1.0.0', repeat('a', 64), repeat('a', 64), 10, 'none') $$,
                          :'lab_a', :'b1', :'lab_a', :'b1'),
                   'DELIVERY.CONTENT_FROZEN%', 'delivery.delivered_files_immutable: no file joins a ready batch');
select lives_ok(format($$ insert into delivery.delivery_files (lab_org_id, batch_id, file_id, path_in_batch, role, plaintext_sha256, object_sha256, size_bytes, encryption, signing_key_ref)
                          values (%L, %L, pg_temp.file(%L, %L, 'MANIFEST.json.art-2026-11.sig'), 'MANIFEST.json.art-2026-11.sig', 'manifest_signature', repeat('8', 64), repeat('8', 64), 64, 'none', 'art-2026-11') $$,
                       :'lab_a', :'b1', :'lab_a', :'b1'),
                'delivery.delivered_files_immutable: a re-signature after a key compromise is appended, the original stays (21 §5.4)');
select * from tests.assert_append_only('delivery.delivery_files');
select * from tests.assert_append_only('delivery.batch_items');

-- ---------------------------------------------------------------------------------------------------------
-- DeliverBatch: the datasheet becomes final in the same transaction (§3.4)
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format($$ select pg_temp.deliver(%L, false) $$, :'b1'), 'DELIVERY.DATASHEET_NOT_FINAL%',
                   'delivery.datasheets.final_at_delivery: a delivered batch has its final datasheet');
select lives_ok(format($$ select pg_temp.deliver(%L) $$, :'b1'), 'delivery.datasheets.final_at_delivery: deliver and finalise together');
select throws_like(format($$ update delivery.datasheets set content = '{}' where batch_id = %L and status = 'final' $$, :'b1'),
                   'DELIVERY.DATASHEET_FROZEN%', 'delivery.datasheets.immutable_from_final');
select throws_like(format($$ update delivery.delivery_batches set delivered_at = now() - interval '1 day' where id = %L $$, :'b1'),
                   'DELIVERY.CONTENT_FROZEN%', 'delivery.delivered_at_never_changes (C6 Ledger input)');

-- ---------------------------------------------------------------------------------------------------------
-- Acceptance: one decision per delivered batch (DLV-10)
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format($$ update delivery.delivery_batches set status = 'accepted', accepted_at = now() where id = %L $$, :'b1'),
                   'DELIVERY.DECISION_REQUIRED%', 'delivery.single_acceptance_per_batch: acceptance is recorded as a decision row first');
select throws_like(format($$ insert into delivery.batch_acceptances (lab_org_id, batch_id, decision, decided_at, sow_version_id) values (%L, %L, 'auto_accepted', now(), %L) $$, :'lab_a', :'b1', :'sow'),
                   'DELIVERY.AUTO_ACCEPT_NOT_DUE%', 'delivery.batch_acceptances.auto_accept_only_when_allowed_and_due (Q-21.10)');
select throws_like(format($$ insert into delivery.batch_acceptances (lab_org_id, batch_id, decision, decided_by, sow_version_id) values (%L, %L, 'accepted_with_note', %L, %L) $$,
                          :'lab_a', :'b1', tests.lab_admin(:'lab_a'), :'sow'),
                   '%ck_batch_acceptances__note_required%', 'delivery.batch_acceptances.accepted_with_note_states_the_note');
insert into delivery.batch_acceptances (lab_org_id, batch_id, decision, decided_by, sow_version_id) values (:'lab_a', :'b1', 'accepted', tests.lab_admin(:'lab_a'), :'sow');
select throws_like(format($$ insert into delivery.batch_acceptances (lab_org_id, batch_id, decision, decided_by, sow_version_id, rework_basis, affected_item_count, note)
                             values (%L, %L, 'rework_requested', %L, %L, 'other', 1, 'Second thoughts.') $$, :'lab_a', :'b1', tests.lab_admin(:'lab_a'), :'sow'),
                   '%uq_batch_acceptances__batch%', 'delivery.single_acceptance_per_batch: a second decision on the same batch is refused');
select throws_like(format($$ update delivery.delivery_batches set status = 'rework_requested' where id = %L $$, :'b1'),
                   'DELIVERY.DECISION_REQUIRED%', 'delivery.single_acceptance_per_batch: the batch status follows its one decision');
select lives_ok(format($$ update delivery.delivery_batches set status = 'accepted', accepted_at = now() where id = %L $$, :'b1'),
                'delivery.single_acceptance_per_batch: accepted after the decision');
select * from tests.assert_append_only('delivery.batch_acceptances');

-- ---------------------------------------------------------------------------------------------------------
-- Rework and supersession (DLV-9, DLV-11): a replacement batch, never an edited one
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.batch(:'lab_a', :'dst') as b2 \gset
select pg_temp.content(:'b2');
select pg_temp.ready(:'b2');
select pg_temp.deliver(:'b2');
select throws_like(format($$ insert into delivery.batch_acceptances (lab_org_id, batch_id, decision, decided_by, sow_version_id, rework_basis, affected_item_count, failing_criterion_keys)
                             values (%L, %L, 'rework_requested', %L, %L, 'criteria', 1, array['not_a_criterion']) $$, :'lab_a', :'b2', tests.lab_admin(:'lab_a'), :'sow'),
                   'DELIVERY.UNKNOWN_CRITERION%', 'delivery.batch_acceptances.failing_criteria_are_batch_criteria');
insert into delivery.batch_acceptances (id, lab_org_id, batch_id, decision, decided_by, sow_version_id, rework_basis, affected_item_count, failing_criterion_keys)
values ('01920000-0000-7000-8000-0000000b0c01', :'lab_a', :'b2', 'rework_requested', tests.lab_admin(:'lab_a'), :'sow', 'criteria', 1, array['criterion_1']);
insert into delivery.batch_rework_items (lab_org_id, acceptance_id, batch_item_id, criterion_key, comment)
select :'lab_a', '01920000-0000-7000-8000-0000000b0c01', id, 'criterion_1', 'Rationale cites the wrong clause.' from delivery.batch_items where batch_id = :'b2' limit 1;
select throws_like(format($$ insert into delivery.batch_rework_items (lab_org_id, acceptance_id, batch_item_id) select %L, '01920000-0000-7000-8000-0000000b0c01', id from delivery.batch_items where batch_id = %L limit 1 $$,
                          :'lab_a', :'b1'),
                   'DELIVERY.REWORK_ITEM_INVALID%', 'delivery.batch_rework_items.items_of_the_reworked_batch');
update delivery.delivery_batches set status = 'rework_requested' where id = :'b2';
select pg_temp.batch(:'lab_a', :'dst', jsonb_build_object('kind', 'replacement', 'supersedes_batch_id', :'b2', 'diff_summary', '{"items_changed":1}'::jsonb)) as b3 \gset
select throws_like(format($$ update delivery.delivery_batches set status = 'superseded', superseded_by_batch_id = %L where id = %L $$, :'b3', :'b2'),
                   'DELIVERY.REPLACEMENT_NOT_DELIVERED%', 'delivery.superseded_has_replacement: superseded only once the replacement is delivered');
select pg_temp.content(:'b3');
select pg_temp.ready(:'b3');
select pg_temp.deliver(:'b3');
select lives_ok(format($$ update delivery.delivery_batches set status = 'superseded', superseded_by_batch_id = %L where id = %L $$, :'b3', :'b2'),
                'delivery.superseded_has_replacement: the delivered replacement supersedes the reworked batch');
select throws_like($$ select pg_temp.batch(current_setting('t.lab_a')::uuid, (select destination_id from delivery.delivery_batches limit 1), '{"kind":"replacement","diff_summary":{"items_changed":1}}') $$,
                   '%ck_delivery_batches__supersedes%', 'delivery.superseded_has_replacement: a replacement names the batch it supersedes');

-- DLV-9 / X3: nothing in this schema can touch pay; rework creates new paid work in 16, never a pay reversal.
select is_empty($$
  select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'delivery'::regnamespace
     and p.prosrc ~ '\m(pay|work|quality|standing)\.[a-z_]'
$$, 'delivery.rework_never_reverses_pay: no delivery function reads or writes Pay, Work, Quality or Standing');
select is_empty($$
  select c.oid::regclass::text || ' ' || priv from pg_class c cross join unnest(array['INSERT','UPDATE','DELETE']) priv
   where c.relnamespace in ('pay'::regnamespace, 'quality'::regnamespace, 'work'::regnamespace) and c.relkind = 'r'
     and has_table_privilege('writer_delivery', c.oid, priv)
$$, 'delivery.rework_never_reverses_pay: the delivery writer holds no write privilege on Pay, Quality or Work tables');

-- ---------------------------------------------------------------------------------------------------------
-- C16 Restricted tier: lab-key encryption or lab-owned SSE-KMS (DLV-5)
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.batch(:'lab_a', :'dst', '{"security_tier":"restricted"}') as b4 \gset
select pg_temp.content(:'b4');
select throws_like(format($$ select pg_temp.ready(%L) $$, :'b4'), 'DELIVERY.RESTRICTED_REQUIRES_LAB_KEY%',
                   'delivery.restricted_requires_lab_key_encryption: platform-managed encryption is not enough on Restricted');
update delivery.delivery_batches set status = 'cancelled', cancelled_reason = 'Restricted project needs a lab key.' where id = :'b4';
select pg_temp.destination(:'lab_a', jsonb_build_object('name', 'Lab key', 'encryption_mode', 'lab_key',
                                                       'recipient_public_keys', array['age1' || repeat('q', 58)],
                                                       'recipient_fingerprints', array[repeat('4', 64)])) as dst_key \gset
select pg_temp.batch(:'lab_a', :'dst_key', '{"security_tier":"restricted"}') as b5 \gset
select pg_temp.content(:'b5', 2, 'none');
select throws_like(format($$ select pg_temp.ready(%L) $$, :'b5'), 'DELIVERY.RESTRICTED_REQUIRES_LAB_KEY%',
                   'delivery.restricted_requires_lab_key_encryption: every data file is age-encrypted to the lab recipients');
update delivery.delivery_batches set status = 'cancelled', cancelled_reason = 'Rebuilt with encryption.' where id = :'b5';
select pg_temp.batch(:'lab_a', :'dst_key', '{"security_tier":"restricted"}') as b6 \gset
select pg_temp.content(:'b6', 2, 'age_x25519');
select lives_ok(format($$ select pg_temp.ready(%L) $$, :'b6'), 'delivery.restricted_requires_lab_key_encryption: encrypted to the lab key → ready');
select throws_like(format($$ insert into delivery.delivery_files (lab_org_id, batch_id, file_id, path_in_batch, role, brief_type, row_count, schema_version, plaintext_sha256, object_sha256, size_bytes, encryption)
                             values (%L, %L, gen_random_uuid(), 'data/x.jsonl', 'data', 'pairwise', 1, '1.0.0', repeat('a', 64), repeat('b', 64), 1, 'none') $$, :'lab_a', :'b6'),
                   'DELIVERY.CONTENT_FROZEN%', 'delivery.delivered_files_immutable: no data shard joins a ready Restricted batch');
select is((select count(*)::int from delivery.delivery_files where batch_id = :'b6' and role = 'data' and encryption = 'age_x25519' and object_sha256 <> plaintext_sha256), 1,
          'delivery.restricted_requires_lab_key_encryption: encrypted objects carry both the plaintext and the object hash');

-- ---------------------------------------------------------------------------------------------------------
-- Retention: content deletion leaves a deletion receipt (the certificate, 35 R-165)
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format($$ update delivery.delivery_batches set files_deleted_at = now() where id = %L $$, :'b1'),
                   '%ck_delivery_batches__files_deleted%', 'delivery.retention_writes_deletion_receipt: deleted content always names its receipt');
select lives_ok(format($$ update delivery.delivery_batches set files_deleted_at = now(), deletion_receipt_id = gen_random_uuid() where id = %L $$, :'b1'),
                'delivery.retention_writes_deletion_receipt: the batch keeps its metadata with content deleted on …');
select throws_like(format($$ update delivery.delivery_batches set deletion_receipt_id = gen_random_uuid() where id = %L $$, :'b1'),
                   'DELIVERY.CONTENT_DELETED%', 'delivery.retention_writes_deletion_receipt: the receipt reference never changes');

-- Attempts (v1 bucket pushes): sanitised messages, result set once.
insert into delivery.delivery_attempts (id, lab_org_id, batch_id, destination_id, attempt_no) values ('01920000-0000-7000-8000-0000000b0d01', :'lab_a', :'b6', :'dst_key', 1);
select throws_like($$ update delivery.delivery_attempts set status = 'failed', finished_at = now(), provider_error_code = 'AccessDenied',
                        provider_message = 'Denied for https://bucket.example/obj?X-Amz-Signature=abc' where id = '01920000-0000-7000-8000-0000000b0d01' $$,
                   '%ck_delivery_attempts__provider_message%', 'delivery.delivery_attempts.messages_sanitised (no signed URLs or credentials)');
update delivery.delivery_attempts set status = 'failed', finished_at = now(), provider_error_code = 'AccessDenied', provider_message = 'Access denied on prefix.' where id = '01920000-0000-7000-8000-0000000b0d01';
select throws_like($$ update delivery.delivery_attempts set objects_written = 3 where id = '01920000-0000-7000-8000-0000000b0d01' $$,
                   'DELIVERY.ATTEMPT_FINISHED%', 'delivery.delivery_attempts.result_set_once');

-- ---------------------------------------------------------------------------------------------------------
-- RLS, storage and the reporting view
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_engineer'), :'lab_a');
select ok((select count(*)::int from delivery.delivery_batches) >= 5, 'delivery.rls.delivery_batches_tenant_deliveries_read');
select is((select count(*)::int from delivery.batch_items), 0, 'delivery.rls.batch_items_need_content_read (L-21 content role)');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select ok((select count(*)::int from delivery.batch_items) >= 8, 'delivery.rls.batch_items_tenant_content_reads');
select tests.act_as_lab(tests.lab_admin(:'lab_b'), :'lab_b');
select is((select count(*)::int from delivery.delivery_batches), 0, 'delivery.cross_tenant_batch_read_denied: another tenant reads no batch');
select is((select count(*)::int from delivery.delivery_files), 0, 'delivery.cross_tenant_batch_read_denied: another tenant reads no manifest row');
select tests.act_as_staff(:'dl');
select ok((select count(*)::int from delivery.delivery_batches) >= 5, 'delivery.rls.delivery_batches_staff_scoped_reads');
select tests.act_as_system();
select is((select row(acceptance_decision, accepted_item_count)::text from delivery.rv_batch_timeliness where batch_id = :'b1'), '(accepted,2)',
          'delivery.rv_batch_timeliness: accepted items per batch (LG-ITEMS-ACC)');
select ok((select rework_requested_at is not null from delivery.rv_batch_timeliness where batch_id = :'b2'), 'delivery.rv_batch_timeliness: rework time (LG-DLV-REWORK)');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select throws_ok($$ select * from delivery.rv_batch_timeliness $$, '42501', null, 'delivery.rv_batch_timeliness: never read by a request role (20 §8.2)');
select tests.reset_actor();
select is_empty($$
  select p.policyname from pg_policies p
   where p.schemaname = 'storage' and p.tablename = 'objects' and p.cmd in ('SELECT','ALL')
     and p.roles && array['anon','authenticated','public']::name[]
     and (coalesce(p.qual, '') !~ 'bucket_id' or p.qual ~ 'deliveries')
$$, 'delivery.storage_has_no_direct_read_policy: no request role reads the deliveries bucket directly (signed URLs only)');
select is((select public from storage.buckets where id = 'deliveries'), false, 'delivery.storage_has_no_direct_read_policy: the bucket is private');

select * from tests.assert_cross_tenant_denied('delivery.delivery_batches', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('delivery.delivery_files', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('delivery.batch_items', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('delivery.batch_acceptances', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('delivery.datasheets', :'lab_a', :'lab_b');

select * from finish();
rollback;
