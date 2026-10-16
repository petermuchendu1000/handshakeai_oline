-- module: platform
-- class: expand
-- forward-fix: `platform.backup_manifest_facts` and `platform.deletion_replay_precheck` only read, so a faulty
-- version is replaced with `create or replace` in a later platform migration; `platform.replay_deletion_entry`
-- refuses an entry it cannot apply instead of applying part of it, so a failed replay is re-run after the fix
-- rather than undone.
--
-- The two mechanisms `36` §3 asks 26 for, both of which the backup and restore tooling already looks for by
-- name and does without when they are absent:
--
--   platform.backup_manifest_facts() returns jsonb     `backup.sh` step 1 (`33` §10.2 "Integrity")
--   platform.replay_deletion_entry(jsonb)              `restore-drill.sh` step 4, `33` §10.4, `34` §5.2 item 2
--
-- ---------------------------------------------------------------------------------------------------------
-- 1. platform.backup_manifest_facts()
-- ---------------------------------------------------------------------------------------------------------
-- `33` §10.2 "Integrity" lists what `manifest.json` carries: file names, sizes and hashes, row counts of every
-- append-only table, `max(recorded_at)` per ledger, the last sealed DR day and its root hash (`18`), the latest
-- migration version and the production release SHA. `backup.sh` takes the first, the row counts, the migration
-- version and the release SHA itself; `36` §3 leaves the two *ledger facts* to this function, "when it exists",
-- and takes `{}` when it does not. So a manifest produced today carries no ledger facts at all, and a drill
-- cannot compare the restored chain head against the backup's.
--
-- WHAT IT RETURNS.
--
--   {"format":1,
--    "ledgers":{"<schema>.<table>":"<max(recorded_at) as ...Z>"|null, ...},
--    "dr_chain":{"last_sealed_day":"YYYY-MM-DD","day_root_sha256":"...","status":"...","dr_count":N,
--                "sealed_day_count":N} | null,
--    "taken_at":"...Z"}
--
-- "Per ledger" is resolved from the catalogue, not from a list in this file: a table is a ledger when its
-- `comment on table` carries the `class:append_only` tag that `00` §8.1 and the `MIG-APPEND-ONLY` rule use, and
-- it reports a `max(recorded_at)` when it has that column. A hand-written list in a platform migration would go
-- stale the first time another module adds a ledger, and a manifest that quietly stopped covering a ledger is
-- the kind of silent gap this file exists to close.
--
-- IT IS `security invoker`, WHICH IS THE POINT. It is called by `backup_reader`, the only login role allowed to
-- read every schema (`pg_read_all_data` + `BYPASSRLS`, `33` §10.2 "Credential"), inside the dump's repeatable-read
-- snapshot so the facts match the dump. Making it `security definer` would mean granting `platform_owner`
-- `SELECT` on every other module's ledgers from a platform migration, which `33` §6.2 "One owner" forbids and
-- which would hand the kernel owner a cross-module read it has no other use for. As an invoker function it
-- reads precisely what its caller may read, and a caller without that reach gets a permission error rather than
-- a quietly short manifest.
--
-- ---------------------------------------------------------------------------------------------------------
-- 2. platform.replay_deletion_entry(jsonb) and platform.deletion_replay_precheck
-- ---------------------------------------------------------------------------------------------------------
-- `34` §5.2 item 2 and `33` §10.4 item 3: before a restore reopens, every deletion executed after the dump time
-- is re-applied from the R2 `deletion-replay/` log, as `app_retention`, so a restore never resurrects erased
-- personal data or deleted tenant content (C15, C16). `restore-drill.sh` step 4 reads the log, filters entries
-- by `executed_at > snapshot_at`, and for each one runs
-- `set role app_retention; select platform.replay_deletion_entry(:entry::jsonb)`. When the function is missing
-- and entries exist the step is recorded `failed` outright — correctly, because a drill that skips the replay is
-- a failed drill (`34` §5.2 item 5).
--
-- THE LOG LINE. ADR-0028 and `26` §4.7 step 9 fix the content of a line — receipt id, target, erase function,
-- the pseudonymous ids or object keys, `executed_at` — but no writer exists yet (`platform.mirror_deletion_receipt`
-- is still unimplemented, RB-06 "The deletion-replay log has no writer"), so the field names are settled here
-- for 26 to mirror to:
--
--   {"receipt_id": uuid,              the id of the deletion receipt this line mirrors (required)
--    "owner_module": text,            the module whose eraser ran (required)
--    "erase_function": "schema.name", the registered eraser, called as <name>(uuid[]) (required)
--    "target_ids": [uuid, ...],       the rows or files it erased (required, non-empty)
--    "executed_at": timestamptz,      when the original erasure ran (required)
--    "kind": text,                    deletion_receipts.kind; defaults to `retention`
--    "category_code": text,           retention category, when the erasure came from the executor
--    "retention_target_id": uuid,     platform.retention_targets.id, when it came from the executor
--    "subject_practitioner_id": uuid, "lab_org_id": uuid, "closure_id": uuid,
--    "is_practitioner_visible": bool, "is_lab_visible": bool}
--
-- WHAT IT DOES, AND WHAT IT REFUSES TO DO.
--
--   * It refuses any caller that is not `app_retention`. `34` §5.2 names the role, and the erasers' own grants
--     assume it; running the replay as anything else would be running a different code path than retention.
--   * It refuses an `erase_function` that is not the `erase_function` of some `platform.retention_targets` or
--     `platform.retention_deferrals` row, and refuses one that is not installed as `<name>(uuid[])` — the
--     signature `modules/platform/src/infra/retention.ts` already calls erasers by. A line comes out of an
--     object store; executing whatever procedure it names would make the replay log an arbitrary-code channel
--     into the database, and a line naming an eraser this deployment does not have must stop the restore
--     rather than be skipped, or erased data comes back.
--   * It refuses an entry with no `target_ids`. `34`'s object-store side of a deletion is replayed by
--     `backup.sh` removing the object copies, not by SQL; a line that names only object keys is not something
--     this function can honestly apply, so it fails loudly and RB-06 takes it.
--   * It is idempotent by receipt id: if a receipt with that id is already present the entry has been applied
--     (or was inside the dump after all) and the call is a no-op. A replay that is re-run therefore does not
--     erase twice or write a second receipt.
--   * It writes the receipt through the kernel `platform.record_deletion_receipt`, passing the *original*
--     receipt id, so the rows and files that reference it (`platform.files.deletion_receipt_id`, closure
--     records, certificates) still resolve. The human-facing `ref` is minted fresh: `DEL-…` is generated inside
--     `platform._insert_deletion_receipt` and the log line does not carry it, so it is the one field of a
--     replayed receipt that cannot be restored. It is recorded here rather than papered over.
--
-- `platform.deletion_replay_precheck` exists because `app_retention` may read neither
-- `platform.deletion_receipts` nor `platform.retention_targets` (`26` §6.2 gives it select and delete on the
-- ephemeral tables only). It is the narrow `security definer` read that answers the three questions above and
-- nothing else, in the shape `37` §3 prescribes for a read helper over a table a role cannot see.

-- ---------------------------------------------------------------------------------------------------------
-- Backup manifest facts
-- ---------------------------------------------------------------------------------------------------------
create or replace function platform.backup_manifest_facts()
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_modules constant text[] := array['iam','profile','vetting','labs','staffing','work','quality','pay','standing',
                                     'record','ledger','delivery','comms','content','support','ops','platform'];
  v_ledgers jsonb := '{}'::jsonb;
  v_chain jsonb := 'null'::jsonb;
  r record;
  v_max timestamptz;
  v_day record;
  v_sealed_days bigint;
begin
  for r in
    select n.nspname::text as schema_name, c.relname::text as table_name
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p')
       and not c.relispartition
       and n.nspname = any (v_modules)
       and coalesce(pg_catalog.obj_description(c.oid, 'pg_class'), '') like '%class:append_only%'
       and exists (select 1 from pg_catalog.pg_attribute a
                    where a.attrelid = c.oid and a.attname = 'recorded_at'
                      and a.attnum > 0 and not a.attisdropped)
     order by 1, 2
  loop
    execute pg_catalog.format('select pg_catalog.max(recorded_at) from %I.%I', r.schema_name, r.table_name)
      into v_max;
    v_ledgers := v_ledgers || pg_catalog.jsonb_build_object(
      r.schema_name || '.' || r.table_name,
      case when v_max is null then null
           else pg_catalog.to_char(v_max at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') end);
  end loop;

  select d.chain_day, d.day_root_sha256::text as day_root_sha256, d.status, d.dr_count
    into v_day
    from standing.decision_chain_days d
   order by d.chain_day desc
   limit 1;
  if v_day.chain_day is not null then
    select pg_catalog.count(*) into v_sealed_days from standing.decision_chain_days d;
    v_chain := pg_catalog.jsonb_build_object(
      'last_sealed_day', pg_catalog.to_char(v_day.chain_day, 'YYYY-MM-DD'),
      'day_root_sha256', v_day.day_root_sha256,
      'status', v_day.status,
      'dr_count', v_day.dr_count,
      'sealed_day_count', v_sealed_days);
  end if;

  return pg_catalog.jsonb_build_object(
    'format', 1,
    'ledgers', v_ledgers,
    'dr_chain', v_chain,
    'taken_at', pg_catalog.to_char(pg_catalog.now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
end;
$$;

comment on function platform.backup_manifest_facts() is
  'The ledger facts of the backup manifest (33 §10.2 "Integrity", 36 §3): max(recorded_at) of every table tagged class:append_only that has that column, and the last sealed Decision Record chain day with its root hash (18). security invoker on purpose: it is called by backup_reader inside the dump snapshot, the only role with cross-schema read.';

revoke all on function platform.backup_manifest_facts() from public;
grant execute on function platform.backup_manifest_facts() to backup_reader;

-- ---------------------------------------------------------------------------------------------------------
-- Deletion replay
-- ---------------------------------------------------------------------------------------------------------
create or replace function platform.deletion_replay_precheck(p_receipt_id uuid, p_erase_function text)
returns table (receipt_present boolean, target_registered boolean, erase_proc text)
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from platform.deletion_receipts d where d.id = p_receipt_id),
         exists (select 1 from platform.retention_targets t where t.erase_function = p_erase_function)
           or exists (select 1 from platform.retention_deferrals f where f.erase_function = p_erase_function),
         pg_catalog.to_regprocedure(p_erase_function || '(uuid[])')::oid::regproc::text
$$;

comment on function platform.deletion_replay_precheck(uuid, text) is
  'The three facts platform.replay_deletion_entry needs but app_retention may not read (26 §6.2): whether that deletion receipt is already present, whether the named eraser is registered on a retention target or deferral, and the installed <name>(uuid[]) procedure, or null.';

revoke all on function platform.deletion_replay_precheck(uuid, text) from public;
grant execute on function platform.deletion_replay_precheck(uuid, text) to app_retention, app_system;

create or replace function platform.replay_deletion_entry(p_entry jsonb)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_role text := app.calling_role();
  v_receipt_id uuid := nullif(p_entry ->> 'receipt_id', '')::uuid;
  v_module text := nullif(p_entry ->> 'owner_module', '');
  v_fn text := nullif(p_entry ->> 'erase_function', '');
  v_executed timestamptz := nullif(p_entry ->> 'executed_at', '')::timestamptz;
  v_kind text := coalesce(nullif(p_entry ->> 'kind', ''), 'retention');
  v_category text := nullif(p_entry ->> 'category_code', '');
  v_target_id uuid := nullif(p_entry ->> 'retention_target_id', '')::uuid;
  v_subject uuid := nullif(p_entry ->> 'subject_practitioner_id', '')::uuid;
  v_lab uuid := nullif(p_entry ->> 'lab_org_id', '')::uuid;
  v_closure uuid := nullif(p_entry ->> 'closure_id', '')::uuid;
  v_ids uuid[];
  v_pre record;
  v_erased bigint;
begin
  if v_role <> 'app_retention' then
    raise exception 'PLATFORM.FORBIDDEN: the deletion replay runs as app_retention (34 §5.2), not as %', v_role
      using errcode = '42501';
  end if;
  if v_receipt_id is null or v_module is null or v_fn is null or v_executed is null then
    raise exception 'PLATFORM.REPLAY_ENTRY_INVALID: receipt_id, owner_module, erase_function and executed_at are all required'
      using errcode = 'P0001';
  end if;
  -- The eraser name comes out of an object store, so it is checked against a shape before it is ever resolved,
  -- and against the registry before it is ever called.
  if v_fn !~ '^[a-z_][a-z0-9_]*[.][a-z_][a-z0-9_]*$' then
    raise exception 'PLATFORM.REPLAY_ENTRY_INVALID: erase_function % is not a lower-case schema-qualified name', v_fn
      using errcode = 'P0001';
  end if;

  select pg_catalog.array_agg(t.id::uuid) into v_ids
    from pg_catalog.jsonb_array_elements_text(coalesce(p_entry -> 'target_ids', '[]'::jsonb)) as t(id);
  if v_ids is null or pg_catalog.cardinality(v_ids) = 0 then
    raise exception 'PLATFORM.REPLAY_ENTRY_NOT_REPLAYABLE: entry for receipt % names no target_ids; an object-store-only deletion is re-applied by the backup run, not in the database (RB-06)', v_receipt_id
      using errcode = 'P0001';
  end if;

  select * into v_pre from platform.deletion_replay_precheck(v_receipt_id, v_fn);
  if v_pre.receipt_present then
    return pg_catalog.jsonb_build_object('receipt_id', v_receipt_id, 'outcome', 'already_applied',
                                         'rows_erased', 0, 'target_count', pg_catalog.cardinality(v_ids));
  end if;
  if not v_pre.target_registered then
    raise exception 'PLATFORM.REPLAY_ERASER_UNREGISTERED: % is not the erase_function of any platform.retention_targets or platform.retention_deferrals row', v_fn
      using errcode = 'P0001';
  end if;
  if v_pre.erase_proc is null then
    raise exception 'PLATFORM.REPLAY_ERASER_MISSING: %(uuid[]) is not installed in this database', v_fn
      using errcode = 'P0001';
  end if;

  execute pg_catalog.format('select %s($1)::bigint', v_pre.erase_proc) into v_erased using v_ids;

  perform platform.record_deletion_receipt(
    v_kind, v_module, platform.scope_digest(v_ids)::text, 'executed', v_executed, v_category,
    null::uuid, v_target_id, v_subject, v_lab, null::uuid,
    coalesce(v_erased, 0)::bigint, 0::bigint, 0::bigint, null::uuid,
    coalesce((p_entry ->> 'is_lab_visible')::boolean, false) and v_lab is not null,
    coalesce((p_entry ->> 'is_practitioner_visible')::boolean, false) and v_subject is not null,
    null::uuid, v_receipt_id, v_closure);

  return pg_catalog.jsonb_build_object('receipt_id', v_receipt_id, 'outcome', 'replayed',
                                       'erase_function', v_fn, 'target_count', pg_catalog.cardinality(v_ids),
                                       'rows_erased', coalesce(v_erased, 0));
end;
$$;

comment on function platform.replay_deletion_entry(jsonb) is
  'Re-applies one line of the R2 deletion-replay log as app_retention before a restore or drill reopens (ADR-0028, 34 §5.2 item 2, 33 §10.4 item 3, 36 §3): runs the registered eraser over the line''s target ids and re-asserts the deletion receipt under its original id. Idempotent by receipt id; refuses an unregistered or uninstalled eraser, and an entry with no target ids, rather than letting erased data come back (C15, C16).';

revoke all on function platform.replay_deletion_entry(jsonb) from public;
grant execute on function platform.replay_deletion_entry(jsonb) to app_retention;

select platform.apply_schema_ownership('platform');
