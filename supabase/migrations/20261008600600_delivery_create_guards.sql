-- module: delivery
-- class: expand
-- forward-fix: a guard that refuses a legitimate write is replaced with `create or replace function` in a later delivery migration; delivered rows are never edited to fit a guard.
--
-- Module 21 Delivery & Datasets, part 2 of 3: database guards (21 §3 state machines, §10.1 invariants):
--   * audit columns, append-only ledgers (00 §8.2, 35 R-115(d)), no deletes of business records (00 §8.3);
--   * state machines §3.1–§3.6 (DELIVERY.INVALID_TRANSITION);
--   * C16 integrity (DLV-3, DLV-4): ready needs every file double-hashed, the manifest recorded and signed with an
--     `artifact` key, every SOW criterion measured, consistent counts and a datasheet whose hash is in the
--     manifest; content frozen from ready; children only while preparing;
--   * C16 Restricted (DLV-5): encrypted to a lab key, or written to a lab-owned SSE-KMS bucket;
--   * DLV-10 one acceptance per batch, only on a delivered batch; DLV-11 a superseded batch points to a delivered
--     replacement; DLV-13 published export schemas are immutable and a destination's schema changes only by a
--     person's action; DLV-12 destination credentials erased on disable;
--   * C5/X3 (DLV-9): nothing here touches pay — no function of this schema reads or writes another module.
-- Guard functions that read other rows are `security definer`, owned by delivery_owner and read through the
-- `<table>__select__guard` policies of part 3.

create function delivery.changed_columns(p_old jsonb, p_new jsonb) returns text[]
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(pg_catalog.array_agg(k order by k), '{}')
    from (select n.key as k from pg_catalog.jsonb_each(p_new) n where n.value is distinct from (p_old -> n.key)) d
$$;

create function delivery.touch_versioned() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, pg_catalog.now());
    new.created_by := coalesce(new.created_by, app.uid());
    new.updated_at := new.created_at;
    new.updated_by := coalesce(new.updated_by, new.created_by);
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.updated_at := pg_catalog.now();
    new.updated_by := app.uid();
  end if;
  return new;
end
$$;

-- State machines (21 §3). Arguments: initial states (comma list), then allowed 'from>to' pairs.
create function delivery.guard_transition() returns trigger
language plpgsql set search_path = '' as $$
declare
  i int;
  v_ok boolean := false;
begin
  if tg_op = 'INSERT' then
    if not (new.status = any (pg_catalog.string_to_array(tg_argv[0], ','))) then
      raise exception 'DELIVERY.INVALID_TRANSITION: % cannot start in %', tg_table_name, new.status using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  if new.status is not distinct from old.status then
    return new;
  end if;
  for i in 1 .. tg_nargs - 1 loop
    if tg_argv[i] = old.status || '>' || new.status then
      v_ok := true;
    end if;
  end loop;
  if not v_ok then
    raise exception 'DELIVERY.INVALID_TRANSITION: % % -> %', tg_table_name, old.status, new.status using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;

create function delivery.forbid_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'DELIVERY.NEVER_DELETED: % rows are never deleted (00 §8.3)', tg_table_name using errcode = 'restrict_violation';
end
$$;

do $generic$
declare
  t text;
begin
  foreach t in array array['delivery_destinations','delivery_schedules','delivery_batches','delivery_attempts'] loop
    execute pg_catalog.format('create trigger %I before insert or update on delivery.%I for each row execute function platform.set_audit_columns()', t || '__set_audit_columns', t);
  end loop;
  foreach t in array array['export_schemas','datasheets'] loop
    execute pg_catalog.format('create trigger %I before insert or update on delivery.%I for each row execute function delivery.touch_versioned()', t || '__touch', t);
  end loop;
  foreach t in array array['delivery_files','batch_items','batch_item_exclusions','batch_criterion_results','batch_acceptances','batch_rework_items'] loop
    execute pg_catalog.format('create trigger %I before update or delete on delivery.%I for each row execute function platform.forbid_mutation()', t || '__append_only', t);
    execute pg_catalog.format('create trigger %I before truncate on delivery.%I for each statement execute function platform.forbid_mutation()', t || '__no_truncate', t);
  end loop;
  foreach t in array array['export_schemas','delivery_destinations','delivery_schedules','delivery_batches','delivery_attempts','datasheets'] loop
    execute pg_catalog.format('create trigger %I before delete on delivery.%I for each row execute function delivery.forbid_delete()', t || '__no_delete', t);
    execute pg_catalog.format('create trigger %I before truncate on delivery.%I for each statement execute function platform.forbid_mutation()', t || '__no_truncate', t);
  end loop;
end
$generic$;

create trigger delivery_destinations__transition before insert or update of status on delivery.delivery_destinations
  for each row execute function delivery.guard_transition('pending_verification',
    'pending_verification>verified', 'pending_verification>failed', 'failed>pending_verification', 'verified>failed',
    'verified>pending_verification', 'verified>disabled', 'failed>disabled', 'pending_verification>disabled');
create trigger delivery_schedules__transition before insert or update of status on delivery.delivery_schedules
  for each row execute function delivery.guard_transition('planned',
    'planned>in_production', 'in_production>in_qa', 'in_qa>in_production', 'in_qa>delivered', 'delivered>accepted',
    'delivered>rework', 'rework>delivered', 'planned>replaced', 'in_production>replaced', 'planned>cancelled',
    'in_production>cancelled');
create trigger delivery_batches__transition before insert or update of status on delivery.delivery_batches
  for each row execute function delivery.guard_transition('preparing',
    'preparing>ready', 'preparing>cancelled', 'ready>cancelled', 'ready>delivered', 'delivered>accepted',
    'delivered>rework_requested', 'rework_requested>superseded', 'accepted>superseded');
create trigger datasheets__transition before insert or update of status on delivery.datasheets
  for each row execute function delivery.guard_transition('draft,final', 'draft>final', 'draft>superseded', 'final>superseded');
create trigger export_schemas__transition before insert or update of status on delivery.export_schemas
  for each row execute function delivery.guard_transition('draft', 'draft>published', 'published>deprecated', 'deprecated>retired');
create trigger delivery_attempts__transition before insert or update of status on delivery.delivery_attempts
  for each row execute function delivery.guard_transition('running', 'running>succeeded', 'running>failed');

-- ---------------------------------------------------------------------------------------
-- Export schemas: immutable from published (DLV-13); retirement only with no destination pinned (§3.5)
-- ---------------------------------------------------------------------------------------
create function delivery.export_schemas_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.status <> 'draft'
     and delivery.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new))
         <@ array['status','deprecated_at','sunset_on','updated_at','updated_by'] is not true then
    raise exception 'DELIVERY.SCHEMA_FROZEN: export schema % is % and immutable', old.version, old.status using errcode = 'restrict_violation';
  end if;
  if new.status = 'retired' and old.status <> 'retired'
     and exists (select 1 from delivery.delivery_destinations d where d.export_schema_id = new.id and d.status = 'verified') then
    raise exception 'DELIVERY.SCHEMA_STILL_PINNED: a verified destination pins %; we never switch a lab''s schema silently', new.version
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger export_schemas__guard before update on delivery.export_schemas
  for each row execute function delivery.export_schemas_guard();

-- ---------------------------------------------------------------------------------------
-- Destinations: published schema, schema switched only by a person, material change re-verifies
-- ---------------------------------------------------------------------------------------
create function delivery.delivery_destinations_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_schema_status text;
  v_changed text[];
begin
  if tg_op = 'INSERT' or new.export_schema_id is distinct from old.export_schema_id then
    select s.status into v_schema_status from delivery.export_schemas s where s.id = new.export_schema_id;
    if v_schema_status is distinct from 'published' then
      raise exception 'DELIVERY.SCHEMA_NOT_PUBLISHED: destinations pin a published export schema' using errcode = 'restrict_violation';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    v_changed := delivery.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new));
    if v_changed && array['lab_org_id','kind','configured_by'] then
      raise exception 'DELIVERY.DESTINATION_IDENTITY_IMMUTABLE: destination %', old.id using errcode = 'restrict_violation';
    end if;
    -- DLV-13: no system command changes a lab's pinned schema; only a person's ConfigureDestination does.
    if 'export_schema_id' = any (v_changed) and (select app.uid()) is null then
      raise exception 'DELIVERY.SCHEMA_SWITCH_REQUIRES_LAB_ACTION: only a lab user changes the pinned schema' using errcode = 'restrict_violation';
    end if;
    -- A material change of a verified destination needs re-verification before the next push (§3.1).
    if old.status = 'verified' and new.status = 'verified'
       and v_changed && array['bucket_name','bucket_region','object_prefix','s3_role_arn','s3_external_id','server_side_encryption',
                              'kms_key_ref','credential_ciphertext','credential_key_id','recipient_public_keys','encryption_mode','export_schema_id','format'] then
      raise exception 'DELIVERY.REVERIFICATION_REQUIRED: material change of destination % returns it to pending_verification', old.id
        using errcode = 'restrict_violation';
    end if;
  end if;
  return new;
end
$$;
create trigger delivery_destinations__guard before insert or update on delivery.delivery_destinations
  for each row execute function delivery.delivery_destinations_guard();

-- ---------------------------------------------------------------------------------------
-- Batches
-- ---------------------------------------------------------------------------------------
create function delivery.delivery_batches_insert_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  d delivery.delivery_destinations;
begin
  select * into d from delivery.delivery_destinations where id = new.destination_id;
  if d.status <> 'verified' then
    raise exception 'DELIVERY.DESTINATION_NOT_VERIFIED: destination % is %', d.id, d.status using errcode = 'restrict_violation';
  end if;
  -- The batch is built in the destination's pinned schema, format and encryption mode (DLV-13).
  if new.export_schema_id <> d.export_schema_id or new.format <> d.format or new.encryption_mode <> d.encryption_mode
     or (d.encryption_mode = 'lab_key' and new.recipient_fingerprints is distinct from d.recipient_fingerprints) then
    raise exception 'DELIVERY.SETTINGS_MISMATCH: batch settings come from the destination' using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger delivery_batches__insert_guard before insert on delivery.delivery_batches
  for each row execute function delivery.delivery_batches_insert_guard();

create function delivery.delivery_batches_update_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_changed text[] := delivery.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new));
  d delivery.delivery_destinations;
  v_data int;
  v_unencrypted int;
  v_manifest_ok boolean;
  v_signature_ok boolean;
  v_criteria int;
  v_unmeasured int;
  v_new int; v_corr int; v_retr int; v_excl int; v_files int; v_bytes bigint;
  v_sheet_ok boolean;
  v_decision text;
begin
  if v_changed && array['lab_org_id','project_id','ref','sequence_no','kind','supersedes_batch_id','sow_version_id','security_tier'] then
    raise exception 'DELIVERY.BATCH_IDENTITY_IMMUTABLE: batch %', old.ref using errcode = 'restrict_violation';
  end if;
  -- DLV-4: from ready, the content of a batch never changes.
  if old.status <> 'preparing' and v_changed && array['cutoff_at','expected_criterion_count','item_count','correction_count',
       'retraction_count','excluded_count','file_count','total_bytes','standard_version_ids','brief_types','export_schema_id',
       'format','encryption_mode','recipient_fingerprints','manifest_file_id','manifest_sha256','manifest_signature',
       'signing_key_ref','diff_summary','schedule_id','scheduled_on','retention_until'] then
    raise exception 'DELIVERY.CONTENT_FROZEN: batch % is % and its content is frozen', old.ref, old.status using errcode = 'restrict_violation';
  end if;
  if old.delivered_at is not null and 'delivered_at' = any (v_changed) then
    raise exception 'DELIVERY.CONTENT_FROZEN: delivered_at is a Ledger input and never changes (C6)' using errcode = 'restrict_violation';
  end if;
  if old.files_deleted_at is not null and v_changed && array['files_deleted_at','deletion_receipt_id'] then
    raise exception 'DELIVERY.CONTENT_DELETED: content of % was deleted on %', old.ref, old.files_deleted_at using errcode = 'restrict_violation';
  end if;

  -- MarkBatchReady (C16, DLV-3, DLV-5).
  if new.status = 'ready' and old.status = 'preparing' then
    select count(*) filter (where f.role = 'data'),
           count(*) filter (where f.role = 'data' and f.encryption = 'none'),
           bool_or(f.role = 'manifest' and f.file_id = new.manifest_file_id and f.plaintext_sha256 = new.manifest_sha256),
           bool_or(f.role = 'manifest_signature' and f.signing_key_ref = new.signing_key_ref and f.path_in_batch = 'MANIFEST.json.sig'),
           count(*), coalesce(sum(f.size_bytes), 0)
      into v_data, v_unencrypted, v_manifest_ok, v_signature_ok, v_files, v_bytes
      from delivery.delivery_files f where f.batch_id = new.id;
    if v_data = 0 or not coalesce(v_manifest_ok, false) or not coalesce(v_signature_ok, false) then
      raise exception 'DELIVERY.MANIFEST_UNSIGNED: ready needs data files, the recorded manifest and its signature (C16)'
        using errcode = 'restrict_violation';
    end if;
    select count(*) into v_criteria from delivery.batch_criterion_results c where c.batch_id = new.id;
    if v_criteria <> new.expected_criterion_count then
      raise exception 'DELIVERY.CRITERIA_INCOMPLETE: % of % SOW criteria measured', v_criteria, new.expected_criterion_count
        using errcode = 'restrict_violation';
    end if;
    select count(*) filter (where i.row_kind = 'new'), count(*) filter (where i.row_kind = 'correction'),
           count(*) filter (where i.row_kind = 'retraction')
      into v_new, v_corr, v_retr from delivery.batch_items i where i.batch_id = new.id;
    select count(*) into v_excl from delivery.batch_item_exclusions e where e.batch_id = new.id;
    if (new.item_count, new.correction_count, new.retraction_count, new.excluded_count, new.file_count, new.total_bytes)
       is distinct from (v_new, v_corr, v_retr, v_excl, v_files, v_bytes) then
      raise exception 'DELIVERY.COUNTS_MISMATCH: batch counts must equal its items, exclusions and files' using errcode = 'restrict_violation';
    end if;
    select exists (select 1 from delivery.datasheets s join delivery.delivery_files f
                     on f.batch_id = s.batch_id and f.role = 'datasheet_json' and f.plaintext_sha256 = s.content_sha256
                    where s.batch_id = new.id and s.status = 'draft') into v_sheet_ok;
    if not v_sheet_ok then
      raise exception 'DELIVERY.DATASHEET_NOT_IN_MANIFEST: a draft datasheet whose JSON is in the manifest is required' using errcode = 'restrict_violation';
    end if;
    if new.security_tier = 'restricted' then
      select * into d from delivery.delivery_destinations where id = new.destination_id;
      if not ((new.encryption_mode = 'lab_key' and cardinality(new.recipient_fingerprints) >= 1 and v_unencrypted = 0)
              or (d.kind in ('s3','gcs','azure_blob') and d.server_side_encryption in ('sse_kms','gcs_cmek','azure_cmk'))) then
        raise exception 'DELIVERY.RESTRICTED_REQUIRES_LAB_KEY: Restricted batches are encrypted to a lab key or written with lab-owned SSE-KMS (C16)'
          using errcode = 'restrict_violation';
      end if;
    end if;
  end if;

  if new.status = 'delivered' and old.status = 'ready' and new.acceptance_due_at is null and new.auto_accept_enabled then
    raise exception 'DELIVERY.ACCEPTANCE_DUE_REQUIRED: auto-acceptance needs a due date' using errcode = 'restrict_violation';
  end if;

  -- AcceptBatch / AutoAcceptBatch / RequestBatchRework: the decision row exists first (DLV-10).
  if new.status in ('accepted','rework_requested') and old.status = 'delivered' then
    select a.decision into v_decision from delivery.batch_acceptances a where a.batch_id = new.id;
    if v_decision is null
       or (new.status = 'accepted' and v_decision not in ('accepted','accepted_with_note','auto_accepted'))
       or (new.status = 'rework_requested' and v_decision <> 'rework_requested') then
      raise exception 'DELIVERY.DECISION_REQUIRED: % needs the matching acceptance row', new.status using errcode = 'restrict_violation';
    end if;
  end if;

  -- DLV-11: a superseded batch points to its delivered replacement.
  if new.status = 'superseded' and old.status <> 'superseded' then
    if not exists (select 1 from delivery.delivery_batches b
                    where b.id = new.superseded_by_batch_id and b.supersedes_batch_id = new.id
                      and b.status in ('delivered','accepted')) then
      raise exception 'DELIVERY.REPLACEMENT_NOT_DELIVERED: a batch is superseded only by a delivered replacement' using errcode = 'restrict_violation';
    end if;
  end if;
  return new;
end
$$;
create trigger delivery_batches__update_guard before update on delivery.delivery_batches
  for each row execute function delivery.delivery_batches_update_guard();

-- DeliverBatch finalises the datasheet in the same transaction; at commit a delivered batch has a final
-- datasheet whose hash is the one in the signed manifest (§3.4).
create function delivery.delivery_batches_final_datasheet() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from delivery.datasheets s join delivery.delivery_files f
                   on f.batch_id = s.batch_id and f.role = 'datasheet_json'
                  where s.batch_id = new.id and s.status = 'final'
                    and (f.plaintext_sha256 = s.content_sha256 or s.supersedes_datasheet_id is not null)) then
    raise exception 'DELIVERY.DATASHEET_NOT_FINAL: delivered batch % needs its final datasheet', new.ref using errcode = 'restrict_violation';
  end if;
  return null;
end
$$;
create constraint trigger delivery_batches__final_datasheet after update of status on delivery.delivery_batches
  deferrable initially deferred for each row
  when (old.status = 'ready' and new.status = 'delivered')
  execute function delivery.delivery_batches_final_datasheet();

-- Content children are written only while the batch is preparing (DLV-4). The one exception is a re-signature
-- appended after a compromised `artifact` key (21 §5.4): a `manifest_signature` row named
-- MANIFEST.json.<key_ref>.sig on a batch that is not cancelled.
create function delivery.batch_children_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  select b.status into v_status from delivery.delivery_batches b where b.id = new.batch_id;
  if v_status = 'preparing' then
    return new;
  end if;
  if tg_table_name = 'delivery_files' and v_status <> 'cancelled' then
    if (pg_catalog.to_jsonb(new) ->> 'role') = 'manifest_signature'
       and (pg_catalog.to_jsonb(new) ->> 'path_in_batch') = 'MANIFEST.json.' || (pg_catalog.to_jsonb(new) ->> 'signing_key_ref') || '.sig' then
      return new;
    end if;
  end if;
  raise exception 'DELIVERY.CONTENT_FROZEN: % rows are added only while the batch is preparing', tg_table_name using errcode = 'restrict_violation';
end
$$;
create trigger delivery_files__while_preparing before insert on delivery.delivery_files
  for each row execute function delivery.batch_children_guard();
create trigger batch_items__while_preparing before insert on delivery.batch_items
  for each row execute function delivery.batch_children_guard();
create trigger batch_item_exclusions__while_preparing before insert on delivery.batch_item_exclusions
  for each row execute function delivery.batch_children_guard();
create trigger batch_criterion_results__while_preparing before insert on delivery.batch_criterion_results
  for each row execute function delivery.batch_children_guard();

create function delivery.batch_items_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  f delivery.delivery_files;
  c delivery.batch_items;
begin
  select * into f from delivery.delivery_files where id = new.delivery_file_id;
  if f.batch_id <> new.batch_id or f.role <> 'data' or f.brief_type <> new.brief_type then
    raise exception 'DELIVERY.ROW_FILE_MISMATCH: a row lives in a data shard of its batch and brief type' using errcode = 'restrict_violation';
  end if;
  if new.corrects_batch_item_id is not null then
    select * into c from delivery.batch_items where id = new.corrects_batch_item_id;
    if c.item_id <> new.item_id or c.batch_id = new.batch_id
       or (new.row_kind = 'correction' and new.item_verdict_version <= c.item_verdict_version) then
      raise exception 'DELIVERY.CORRECTION_INVALID: a correction moves the same item forward to a newer verdict version' using errcode = 'restrict_violation';
    end if;
  end if;
  if exists (select 1 from delivery.batch_item_exclusions e where e.batch_id = new.batch_id and e.item_id = new.item_id) then
    raise exception 'DELIVERY.ITEM_EXCLUDED: an excluded item is not also delivered (DLV-8)' using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger batch_items__guard before insert on delivery.batch_items
  for each row execute function delivery.batch_items_guard();

create function delivery.batch_item_exclusions_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from delivery.batch_items i where i.batch_id = new.batch_id and i.item_id = new.item_id) then
    raise exception 'DELIVERY.ITEM_EXCLUDED: an included item cannot also be excluded (DLV-8)' using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger batch_item_exclusions__guard before insert on delivery.batch_item_exclusions
  for each row execute function delivery.batch_item_exclusions_guard();

-- DLV-10: one decision, only on a delivered batch; auto-acceptance only when the SOW enables it and it is due.
create function delivery.batch_acceptances_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  b delivery.delivery_batches;
begin
  select * into b from delivery.delivery_batches where id = new.batch_id;
  if b.status <> 'delivered' then
    raise exception 'DELIVERY.NOT_DELIVERED: batch % is %', b.ref, b.status using errcode = 'restrict_violation';
  end if;
  if new.sow_version_id <> b.sow_version_id then
    raise exception 'DELIVERY.SOW_MISMATCH: acceptance is against the batch''s SOW version' using errcode = 'restrict_violation';
  end if;
  if new.decision = 'auto_accepted' and not (b.auto_accept_enabled and b.acceptance_due_at is not null and b.acceptance_due_at <= new.decided_at) then
    raise exception 'DELIVERY.AUTO_ACCEPT_NOT_DUE: auto-acceptance only when the SOW allows it and the window has passed' using errcode = 'restrict_violation';
  end if;
  if new.failing_criterion_keys is not null and exists (
       select 1 from pg_catalog.unnest(new.failing_criterion_keys) k
        where not exists (select 1 from delivery.batch_criterion_results c where c.batch_id = new.batch_id and c.criterion_key = k)) then
    raise exception 'DELIVERY.UNKNOWN_CRITERION: failing criteria are criteria of the batch' using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger batch_acceptances__guard before insert on delivery.batch_acceptances
  for each row execute function delivery.batch_acceptances_guard();

create function delivery.batch_rework_items_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from delivery.batch_acceptances a join delivery.batch_items i on i.batch_id = a.batch_id
                  where a.id = new.acceptance_id and i.id = new.batch_item_id and a.decision = 'rework_requested') then
    raise exception 'DELIVERY.REWORK_ITEM_INVALID: rework items belong to a rework request of their batch' using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger batch_rework_items__guard before insert on delivery.batch_rework_items
  for each row execute function delivery.batch_rework_items_guard();

-- ---------------------------------------------------------------------------------------
-- Datasheets: drafts while preparing; final immutable; a correction supersedes a final version (§3.4)
-- ---------------------------------------------------------------------------------------
create function delivery.datasheets_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_batch_status text;
  v_prev delivery.datasheets;
begin
  select b.status into v_batch_status from delivery.delivery_batches b where b.id = new.batch_id;
  if tg_op = 'INSERT' then
    select * into v_prev from delivery.datasheets s where s.batch_id = new.batch_id order by s.version_no desc limit 1;
    if new.version_no <> coalesce(v_prev.version_no, 0) + 1 then
      raise exception 'DELIVERY.DATASHEET_VERSION_GAP: datasheet versions are consecutive' using errcode = 'restrict_violation';
    end if;
    if new.status = 'draft' and v_batch_status <> 'preparing' then
      raise exception 'DELIVERY.CONTENT_FROZEN: drafts are generated while preparing' using errcode = 'restrict_violation';
    end if;
    if new.status = 'final' and (new.supersedes_datasheet_id is null
         or not exists (select 1 from delivery.datasheets s where s.id = new.supersedes_datasheet_id and s.batch_id = new.batch_id
                          and s.status in ('final','superseded'))) then
      raise exception 'DELIVERY.CORRECTION_INVALID: a final version is inserted only as a correction of the final datasheet' using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  if old.status <> 'draft' and delivery.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new))
       <@ array['status','updated_at','updated_by'] is not true then
    raise exception 'DELIVERY.DATASHEET_FROZEN: datasheet % v% is %', old.batch_id, old.version_no, old.status using errcode = 'restrict_violation';
  end if;
  if old.status = 'draft' and new.status = 'draft' and v_batch_status <> 'preparing' then
    raise exception 'DELIVERY.CONTENT_FROZEN: drafts are edited while preparing' using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger datasheets__guard before insert or update on delivery.datasheets
  for each row execute function delivery.datasheets_guard();

-- Attempts: the result is set once at finish; only the retry time moves afterwards.
create function delivery.delivery_attempts_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status <> 'running' and delivery.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new))
       <@ array['next_retry_at','updated_at','updated_by','lock_version'] is not true then
    raise exception 'DELIVERY.ATTEMPT_FINISHED: attempt % is %', old.id, old.status using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger delivery_attempts__guard before update on delivery.delivery_attempts
  for each row execute function delivery.delivery_attempts_guard();

-- Schedules: the SOW is the only source of dates; a revision needs its reason; a closed entry never moves.
create function delivery.delivery_schedules_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if delivery.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new))
       && array['lab_org_id','project_id','sow_version_id','sequence_no','planned_on','planned_item_count','brief_types'] then
    raise exception 'DELIVERY.SCHEDULE_FROM_SOW: planned facts come from the signed SOW' using errcode = 'restrict_violation';
  end if;
  if old.status in ('accepted','replaced','cancelled')
     and (new.revised_on is distinct from old.revised_on or new.revision_reason is distinct from old.revision_reason) then
    raise exception 'DELIVERY.SCHEDULE_CLOSED: entry % is %', old.id, old.status using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger delivery_schedules__guard before update on delivery.delivery_schedules
  for each row execute function delivery.delivery_schedules_guard();

select platform.apply_schema_ownership('delivery');
