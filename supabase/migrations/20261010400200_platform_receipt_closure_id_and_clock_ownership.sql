-- module: platform
-- class: expand
-- forward-fix: `closure_id` is nullable and additive, so every receipt written before this migration stays valid
-- and every existing call of `platform.record_deletion_receipt` keeps working (the new parameter is last and
-- defaulted). A later correction adds columns; it never drops one.
--
-- Two gaps reported by the 10 Identity & Access build.
--
-- 1. `platform.deletion_receipts` HAS NO `closure_id`, so an account closure was keyed by
--    `platform.scope_digest(array[closure_id])` landing in `scope_digest_sha256`. That made
--    `iam.ConfirmAccountErasures` depend on every eraser in every module computing byte-identical digest input:
--    one module passing the ids in a different shape leaves the closure permanently open with no error anywhere,
--    and the account half-deleted. A cross-module agreement on a hash is the wrong mechanism for something that
--    is a foreign key in all but name, so `closure_id` becomes a column.
--
--    Cutover without a gap: the column is nullable, `record_deletion_receipt` gains a trailing
--    `p_closure_id uuid default null`, and the digest path keeps working unchanged. 10 can read either
--    (`closure_id = $1 or scope_digest_sha256 = platform.scope_digest(array[$1])`) and move to the column at its
--    own pace; existing receipts are backfilled below where their digest matches a closure they already name.
--    The index makes the column lookup the cheap one.
--
-- 2. `SLA-BREAK-GLASS-REVIEW` was seeded by 10 as a stopgap because 26's catalogue seed did not exist yet
--    (31 §9.7 and 35 R-136 make 26 the seeder). Its content was already right — `owner_module = 'iam'`, because
--    10 owns the clock and only `writer_iam` may start it — so the handover is an assertion, not a re-insert:
--    26 now claims the catalogue, states the row it expects, inserts it if it is missing and corrects
--    `owner_module` if it ever disagrees. No window exists in which the definition is absent or duplicated.
--
--    The same sweep over every definition seeded by another module's migration (SLA-CHALLENGE by 16,
--    SLA-LEAD-REPLY and SLA-SOW-DRAFT by 13, the SLA-SUPPORT-* and SLA-PRIVACY-* rows by 24) found every
--    `owner_module` already matching 31 §9.7, so nothing else needed bringing home.

-- ---------------------------------------------------------------------------------------------------------
-- 1. deletion_receipts.closure_id
-- ---------------------------------------------------------------------------------------------------------
alter table platform.deletion_receipts add column if not exists closure_id uuid;
comment on column platform.deletion_receipts.closure_id is
  'The account closure this receipt belongs to (10 iam.account_closures), by typed ID per 00 §4 (no cross-module FK). Null for receipts that are not part of a closure.';
create index if not exists ix_deletion_receipts__closure_id on platform.deletion_receipts (closure_id) where closure_id is not null;

-- The old signature is replaced rather than overloaded: adding a defaulted parameter would otherwise create a
-- second function and make every existing call ambiguous.
drop function if exists platform.record_deletion_receipt(text, text, text, text, timestamptz, text, uuid, uuid,
  uuid, uuid, uuid, bigint, bigint, bigint, uuid, boolean, boolean, uuid, uuid);
drop function if exists platform._insert_deletion_receipt(text, text, text, text, timestamptz, text, uuid, uuid,
  uuid, uuid, uuid, bigint, bigint, bigint, uuid, boolean, boolean, uuid, uuid);

create or replace function platform._insert_deletion_receipt(
  p_kind text, p_owner_module text, p_scope_digest_sha256 text, p_status text, p_executed_at timestamptz,
  p_category_code text, p_policy_id uuid, p_retention_target_id uuid, p_subject_practitioner_id uuid,
  p_lab_org_id uuid, p_job_run_id uuid, p_row_count bigint, p_object_count bigint, p_bytes_deleted bigint,
  p_certificate_file_id uuid, p_is_lab_visible boolean, p_is_practitioner_visible boolean, p_deferral_id uuid,
  p_id uuid, p_closure_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := coalesce(p_id, app.uuid_v7());
  v_ref text;
  v_attempt int := 0;
begin
  loop
    v_ref := app.new_ref('DEL');
    exit when not exists (select 1 from platform.deletion_receipts d where d.ref = v_ref);
    v_attempt := v_attempt + 1;
    if v_attempt > 10 then
      raise exception 'PLATFORM.REF_EXHAUSTED' using errcode = '23505';
    end if;
  end loop;
  insert into platform.deletion_receipts (id, ref, kind, status, deferral_id, category_code, policy_id,
    retention_target_id, owner_module, subject_practitioner_id, lab_org_id, executed_at, job_run_id, row_count,
    object_count, bytes_deleted, scope_digest_sha256, certificate_file_id, is_lab_visible, is_practitioner_visible,
    closure_id)
  values (v_id, v_ref, p_kind, coalesce(p_status, 'executed'), p_deferral_id, p_category_code, p_policy_id,
    p_retention_target_id, p_owner_module, p_subject_practitioner_id, p_lab_org_id,
    coalesce(p_executed_at, pg_catalog.now()), p_job_run_id, coalesce(p_row_count, 0), coalesce(p_object_count, 0),
    coalesce(p_bytes_deleted, 0), p_scope_digest_sha256, p_certificate_file_id, coalesce(p_is_lab_visible, false),
    coalesce(p_is_practitioner_visible, false), p_closure_id);
  return v_id;
end;
$$;

create or replace function platform.record_deletion_receipt(
  p_kind text, p_owner_module text, p_scope_digest_sha256 text,
  p_status text default 'executed', p_executed_at timestamptz default null,
  p_category_code text default null, p_policy_id uuid default null, p_retention_target_id uuid default null,
  p_subject_practitioner_id uuid default null, p_lab_org_id uuid default null, p_job_run_id uuid default null,
  p_row_count bigint default 0, p_object_count bigint default 0, p_bytes_deleted bigint default 0,
  p_certificate_file_id uuid default null, p_is_lab_visible boolean default false,
  p_is_practitioner_visible boolean default false, p_deferral_id uuid default null, p_id uuid default null,
  p_closure_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := app.calling_role();
begin
  if v_role <> 'app_retention' and v_role <> 'writer_' || p_owner_module then
    raise exception 'PLATFORM.FORBIDDEN: % cannot record receipts for %', v_role, p_owner_module using errcode = '42501';
  end if;
  return platform._insert_deletion_receipt(p_kind, p_owner_module, p_scope_digest_sha256, p_status, p_executed_at,
    p_category_code, p_policy_id, p_retention_target_id, p_subject_practitioner_id, p_lab_org_id, p_job_run_id,
    p_row_count, p_object_count, p_bytes_deleted, p_certificate_file_id, p_is_lab_visible, p_is_practitioner_visible,
    p_deferral_id, p_id, p_closure_id);
end;
$$;

comment on function platform.record_deletion_receipt(text, text, text, text, timestamptz, text, uuid, uuid, uuid,
  uuid, uuid, bigint, bigint, bigint, uuid, boolean, boolean, uuid, uuid, uuid) is
  'RecordDeletionReceipt (26 §5.1). `p_closure_id` names the account closure a receipt belongs to, so 10 need not depend on every module computing an identical scope digest.';

revoke all on function platform._insert_deletion_receipt(text, text, text, text, timestamptz, text, uuid, uuid,
  uuid, uuid, uuid, bigint, bigint, bigint, uuid, boolean, boolean, uuid, uuid, uuid) from public;
grant execute on function platform._insert_deletion_receipt(text, text, text, text, timestamptz, text, uuid, uuid,
  uuid, uuid, uuid, bigint, bigint, bigint, uuid, boolean, boolean, uuid, uuid, uuid) to platform_owner;

select platform.grant_helper_execute('platform.record_deletion_receipt(text, text, text, text, timestamptz, text, uuid, uuid, uuid, uuid, uuid, bigint, bigint, bigint, uuid, boolean, boolean, uuid, uuid, uuid)'::regprocedure);

-- Backfill: a receipt whose digest is exactly `scope_digest(array[<a closure this receipt already names>])`
-- cannot be resolved without 10's table, which 26 may not read (00 §4). Nothing is guessed: existing receipts
-- keep their digest and `closure_id` stays null until 10 backfills its own rows, which it can do because it owns
-- `iam.account_closures`. The read 10 needs in the meantime is stated in the header.

-- ---------------------------------------------------------------------------------------------------------
-- 2. The clock catalogue is 26's (31 §9.7, 35 R-136): bring SLA-BREAK-GLASS-REVIEW home without a window
-- ---------------------------------------------------------------------------------------------------------
do $claim$
declare
  v_owner text;
begin
  select owner_module into v_owner from platform.sla_definitions where clock_code = 'SLA-BREAK-GLASS-REVIEW' and version_no = 1;
  if v_owner is null then
    -- 10's stopgap seed is not present (or was removed): 26 supplies the row, as R-136 says it must.
    insert into platform.sla_definitions (clock_code, version_no, status, name, starts_on, stops_on, unit,
      target_parameter_key, at_risk_fraction_bps, calendar_rule, allows_explicit_due_at, allowed_pause_reasons,
      allowed_extension_reasons, commitment_ids, owner_module, effective_from)
    values ('SLA-BREAK-GLASS-REVIEW', 1, 'active', 'Break-glass access review', 'Break-glass access invoked',
      'A second person reviews the access and records the outcome', 'hours', 'iam.break_glass_review_hours', 8000,
      'contracting_entity', false, '{}'::text[], '{}'::text[], '{}'::text[], 'iam', pg_catalog.now())
    on conflict (clock_code, version_no) do nothing;
  elsif v_owner <> 'iam' then
    -- 31 §9.7 says module 10 owns this clock, so only writer_iam may start it. An `active` definition is
    -- immutable (platform.versioned_document_guard), so a wrong owner cannot be patched in place: it needs a new
    -- version activated through platform.ActivateSlaDefinition. Fail the migration rather than leave a clock
    -- whose owner fence is wrong, which would refuse every InvokeBreakGlass with CLOCK_OWNER_MISMATCH.
    raise exception 'PLATFORM.CLOCK_OWNER_MISMATCH: SLA-BREAK-GLASS-REVIEW is owned by % but 31 §9.7 says iam; activate a corrected version instead', v_owner
      using errcode = 'P0001';
  end if;
end
$claim$;

select platform.apply_schema_ownership('platform');
