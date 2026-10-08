-- module: platform
-- class: expand
-- forward-fix: functions are replaced with `create or replace` in a later platform migration.
--
-- The platform kernel (00 §2, 03 §2.6, 35 R-026): synchronous security definer functions that run in the
-- caller's transaction, write only platform tables and are owned by platform_owner (26 §6.2):
--   append_outbox, claim_consumer_receipt, record_audit, record_deletion_receipt, defer_erasure,
--   is_under_legal_hold, claim_idempotency_key / complete_idempotency_key, check_rate_limit,
--   record_error_reference, register_upload / finalise_upload / request_file_deletion / set_file_retention,
--   the clock commands start_clock / pause_clock / resume_clock / extend_clock / stop_clock / explain_breach,
--   sweep_clocks (job), and the calendar arithmetic add_business_time / preview_due_at.
-- The calling writer role is read from the role GUC (`set local role writer_<schema>` by db.withActor), which
-- a definer function does not change. Error messages start with the AppError code (00 §11).

-- =========================================================================================================
-- Outbox (00 §9, ADR-0020)
-- =========================================================================================================
create or replace function platform._insert_outbox(
  p_type text, p_version int, p_producer_module text, p_producer_release text,
  p_aggregate_type text, p_aggregate_id uuid, p_actor_kind text, p_actor_id uuid, p_actor_role text,
  p_actor_job text, p_tenant_id uuid, p_subject_practitioner_id uuid, p_decision_record_id uuid,
  p_correlation_id uuid, p_causation_id uuid, p_pii text, p_payload jsonb, p_is_urgent boolean,
  p_occurred_at timestamptz, p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := coalesce(p_id, app.uuid_v7());
  v_seq bigint;
  v_recorded timestamptz := pg_catalog.now();
begin
  if p_pii is null or p_pii not in ('none', 'pseudonymous') then
    raise exception 'PLATFORM.PII_IN_EVENT: pii must be none or pseudonymous' using errcode = '22023';
  end if;
  -- Per-aggregate sequence under an advisory lock (26 §2.2 aggregate_seq).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_aggregate_type), pg_catalog.hashtext(p_aggregate_id::text));
  select coalesce(max(e.aggregate_seq), 0) + 1 into v_seq
    from platform.outbox_events e
   where e.aggregate_type = p_aggregate_type and e.aggregate_id = p_aggregate_id;
  insert into platform.outbox_events (id, type, version, producer_module, producer_release, aggregate_type,
    aggregate_id, aggregate_seq, actor_kind, actor_id, actor_role, actor_job, tenant_id, subject_practitioner_id,
    decision_record_id, correlation_id, causation_id, pii, payload, is_urgent, occurred_at, recorded_at)
  values (v_id, p_type, p_version, p_producer_module, p_producer_release, p_aggregate_type, p_aggregate_id, v_seq,
    p_actor_kind, p_actor_id, p_actor_role, p_actor_job, p_tenant_id, p_subject_practitioner_id, p_decision_record_id,
    coalesce(p_correlation_id, v_id), p_causation_id, p_pii, coalesce(p_payload, '{}'::jsonb),
    coalesce(p_is_urgent, false), coalesce(p_occurred_at, v_recorded), v_recorded);
  insert into platform.outbox_pending (event_id, recorded_at) values (v_id, v_recorded);
  return v_id;
end;
$$;

-- AppendOutbox (kernel): any writer role for its own module's events; app_system.
create or replace function platform.append_outbox(
  p_type text, p_version int, p_producer_release text,
  p_aggregate_type text, p_aggregate_id uuid,
  p_actor_kind text, p_correlation_id uuid, p_payload jsonb,
  p_pii text default 'pseudonymous',
  p_actor_id uuid default null, p_actor_role text default null, p_actor_job text default null,
  p_tenant_id uuid default null, p_subject_practitioner_id uuid default null,
  p_decision_record_id uuid default null, p_causation_id uuid default null,
  p_is_urgent boolean default false, p_occurred_at timestamptz default null, p_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_producer text := pg_catalog.split_part(p_type, '.', 1);
  v_role text := app.calling_role();
begin
  if v_role <> 'writer_' || v_producer and v_role <> 'app_system' then
    raise exception 'PLATFORM.PRODUCER_MISMATCH: % cannot emit % events', v_role, v_producer using errcode = '42501';
  end if;
  return platform._insert_outbox(p_type, p_version, v_producer, p_producer_release, p_aggregate_type, p_aggregate_id,
    p_actor_kind, p_actor_id, p_actor_role, p_actor_job, p_tenant_id, p_subject_practitioner_id, p_decision_record_id,
    p_correlation_id, p_causation_id, p_pii, p_payload, p_is_urgent, p_occurred_at, p_id);
end;
$$;
comment on function platform.append_outbox(text, int, text, text, uuid, text, uuid, jsonb, text, uuid, text, text, uuid, uuid, uuid, uuid, boolean, timestamptz, uuid)
  is 'AppendOutbox kernel command (26 §5.1): event and outbox_pending row in the caller''s transaction.';

-- Consumer receipt as the first statement of a subscriber transaction (26 §4.1 step 5). Returns true when this
-- delivery may run; false when the consumer already processed the event (the caller then rolls back).
create or replace function platform.claim_consumer_receipt(
  p_consumer text, p_event_id uuid, p_source text default 'outbox')
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text;
  v_aggregate_type text;
  v_aggregate_id uuid;
  v_seq bigint;
  v_id uuid;
  v_role text := app.calling_role();
begin
  if v_role not like 'writer\_%' and v_role <> 'app_system' then
    raise exception 'PLATFORM.FORBIDDEN: % cannot record consumer receipts', v_role using errcode = '42501';
  end if;
  if pg_catalog.split_part(p_consumer, '.', 1) <> pg_catalog.replace(v_role, 'writer_', '') and v_role <> 'app_system' then
    raise exception 'PLATFORM.FORBIDDEN: % cannot record receipts for %', v_role, p_consumer using errcode = '42501';
  end if;
  if p_source = 'outbox' then
    select e.type, e.aggregate_type, e.aggregate_id, e.aggregate_seq into v_type, v_aggregate_type, v_aggregate_id, v_seq
      from platform.outbox_events e where e.id = p_event_id;
    if not found then
      -- After a restore, unknown event ids are no-ops (ADR-0028).
      return false;
    end if;
  end if;
  insert into platform.consumer_receipts as r (consumer, event_id, source, aggregate_type, aggregate_id, aggregate_seq,
                                               status, processed_at)
  values (p_consumer, p_event_id, p_source, v_aggregate_type, v_aggregate_id, v_seq, 'processed', pg_catalog.now())
  on conflict (consumer, event_id) do update
    set status = 'processed', processed_at = pg_catalog.now()
    where r.status in ('failing', 'replay_requested')
  returning r.id into v_id;
  return v_id is not null;
end;
$$;

-- =========================================================================================================
-- Audit (26 §4.6)
-- =========================================================================================================
create or replace function platform.record_audit(
  p_action text, p_object_type text, p_correlation_id uuid,
  p_actor_kind text default null, p_object_id uuid default null, p_object_ref text default null,
  p_result text default 'success', p_denial_code text default null,
  p_actor_user_id uuid default null, p_actor_staff_member_id uuid default null, p_actor_role text default null,
  p_actor_api_key_id uuid default null, p_actor_job text default null, p_access_grant_id uuid default null,
  p_lab_org_id uuid default null, p_project_id uuid default null, p_subject_practitioner_id uuid default null,
  p_subject_user_id uuid default null, p_purpose_code text default null, p_justification_ref text default null,
  p_ip_region text default null, p_decision_record_id uuid default null, p_details jsonb default '{}'::jsonb,
  p_details_schema_version int default 1, p_client_visibility text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := app.calling_role();
  v_actor_kind text := p_actor_kind;
  v_actor_user uuid := p_actor_user_id;
  v_actor_staff uuid := p_actor_staff_member_id;
  v_visibility text := p_client_visibility;
  v_id uuid := app.uuid_v7();
begin
  -- Request roles (queries recording views in their own transaction) cannot choose who the actor is.
  if v_role in ('authenticated', 'anon') then
    v_actor_kind := app.actor_kind();
    v_actor_user := app.uid();
    v_actor_staff := app.staff_member_id();
  elsif v_role not like 'writer\_%' and v_role not in ('app_system', 'app_retention') then
    raise exception 'PLATFORM.FORBIDDEN: % cannot record audit rows', v_role using errcode = '42501';
  end if;
  if v_actor_kind is null then
    raise exception 'PLATFORM.AUDIT_DETAILS_INVALID: actor_kind required' using errcode = '22023';
  end if;
  if p_details is null or pg_catalog.jsonb_typeof(p_details) <> 'object' then
    raise exception 'PLATFORM.AUDIT_DETAILS_INVALID: details must be an object' using errcode = '22023';
  end if;
  -- client_visibility (26 §2.2, D-19): staff and lab actions on tenant data are visible to the tenant;
  -- practitioner activity on tenant data only as aggregates; nothing without a tenant.
  if v_visibility is null then
    v_visibility := case
      when p_lab_org_id is null then 'none'
      when v_actor_kind in ('staff', 'lab_member', 'api_key') then 'visible'
      when v_actor_kind = 'practitioner' then 'aggregate_only'
      else 'none' end;
  end if;
  insert into platform.audit_log (id, recorded_at, actor_kind, actor_user_id, actor_staff_member_id, actor_role,
    actor_api_key_id, actor_job, access_grant_id, action, object_type, object_id, object_ref, lab_org_id, project_id,
    subject_practitioner_id, subject_user_id, purpose_code, justification_ref, result, denial_code, ip_region,
    correlation_id, decision_record_id, client_visibility, details, details_schema_version, recorded_by)
  values (v_id, pg_catalog.now(), v_actor_kind, v_actor_user, v_actor_staff, p_actor_role, p_actor_api_key_id,
    p_actor_job, p_access_grant_id, p_action, p_object_type, p_object_id, p_object_ref, p_lab_org_id, p_project_id,
    p_subject_practitioner_id, p_subject_user_id, p_purpose_code, p_justification_ref, p_result, p_denial_code,
    p_ip_region, p_correlation_id, p_decision_record_id, v_visibility, p_details, p_details_schema_version, v_actor_user);
  return v_id;
end;
$$;

-- =========================================================================================================
-- Retention: legal holds, deferrals, deletion receipts (ADR-0023, 35 R-122)
-- =========================================================================================================

-- IsUnderLegalHold (kernel read helper): an active hold covers the scope, optionally for a category.
-- A hold with no category codes covers every category of its scope; a `category` hold covers its codes.
create or replace function platform.active_legal_hold_id(p_scope_type text, p_scope_id uuid, p_category_code text default null)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_scope_type not in ('practitioner', 'lab_org', 'project', 'object', 'category') then
    raise exception 'PLATFORM.VALUE_INVALID: scope type %', p_scope_type using errcode = '22023';
  end if;
  return (
    select h.id from platform.legal_holds h
     where h.status = 'active'
       and ((h.scope_type = p_scope_type and h.scope_id = p_scope_id
             and (cardinality(h.category_codes) = 0 or p_category_code is null or p_category_code = any (h.category_codes)))
            or (h.scope_type = 'category' and p_category_code is not null and p_category_code = any (h.category_codes)))
     order by h.placed_at
     limit 1);
end;
$$;

create or replace function platform.is_under_legal_hold(p_scope_type text, p_scope_id uuid, p_category_code text default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select platform.active_legal_hold_id(p_scope_type, p_scope_id, p_category_code) is not null;
$$;
comment on function platform.is_under_legal_hold(text, uuid, text) is 'IsUnderLegalHold (35 R-122): every erasure path calls it before erasing.';

create or replace function platform._insert_deletion_receipt(
  p_kind text, p_owner_module text, p_scope_digest_sha256 text, p_status text, p_executed_at timestamptz,
  p_category_code text, p_policy_id uuid, p_retention_target_id uuid, p_subject_practitioner_id uuid,
  p_lab_org_id uuid, p_job_run_id uuid, p_row_count bigint, p_object_count bigint, p_bytes_deleted bigint,
  p_certificate_file_id uuid, p_is_lab_visible boolean, p_is_practitioner_visible boolean, p_deferral_id uuid,
  p_id uuid)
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
    object_count, bytes_deleted, scope_digest_sha256, certificate_file_id, is_lab_visible, is_practitioner_visible)
  values (v_id, v_ref, p_kind, coalesce(p_status, 'executed'), p_deferral_id, p_category_code, p_policy_id,
    p_retention_target_id, p_owner_module, p_subject_practitioner_id, p_lab_org_id,
    coalesce(p_executed_at, pg_catalog.now()), p_job_run_id, coalesce(p_row_count, 0), coalesce(p_object_count, 0),
    coalesce(p_bytes_deleted, 0), p_scope_digest_sha256, p_certificate_file_id, coalesce(p_is_lab_visible, false),
    coalesce(p_is_practitioner_visible, false));
  return v_id;
end;
$$;

-- RecordDeletionReceipt (kernel): writer roles for their own module, app_retention for any module.
create or replace function platform.record_deletion_receipt(
  p_kind text, p_owner_module text, p_scope_digest_sha256 text,
  p_status text default 'executed', p_executed_at timestamptz default null,
  p_category_code text default null, p_policy_id uuid default null, p_retention_target_id uuid default null,
  p_subject_practitioner_id uuid default null, p_lab_org_id uuid default null, p_job_run_id uuid default null,
  p_row_count bigint default 0, p_object_count bigint default 0, p_bytes_deleted bigint default 0,
  p_certificate_file_id uuid default null, p_is_lab_visible boolean default false,
  p_is_practitioner_visible boolean default false, p_deferral_id uuid default null, p_id uuid default null)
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
    p_deferral_id, p_id);
end;
$$;

-- SHA-256 over the sorted ids, lowercase hex (deletion_receipts.scope_digest_sha256).
create or replace function platform.scope_digest(p_ids uuid[])
returns char(64)
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.encode(extensions.digest(coalesce(pg_catalog.string_agg(x::text, ',' order by x), ''), 'sha256'), 'hex')
    from pg_catalog.unnest(p_ids) as x;
$$;

-- Held erasure (35 R-122): a `held` receipt with counts only and a retention_deferrals row; returns the deferral.
create or replace function platform.defer_erasure(
  p_legal_hold_id uuid, p_kind text, p_category_code text, p_owner_module text, p_erase_function text,
  p_target_ids uuid[], p_retention_target_id uuid default null, p_subject_practitioner_id uuid default null,
  p_lab_org_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := app.calling_role();
  v_receipt uuid;
  v_deferral uuid := app.uuid_v7();
begin
  if v_role <> 'app_retention' and v_role <> 'writer_' || p_owner_module then
    raise exception 'PLATFORM.FORBIDDEN: % cannot defer erasures for %', v_role, p_owner_module using errcode = '42501';
  end if;
  v_receipt := platform._insert_deletion_receipt(p_kind, p_owner_module, platform.scope_digest(p_target_ids), 'held',
    pg_catalog.now(), p_category_code, null, p_retention_target_id, p_subject_practitioner_id, p_lab_org_id, null,
    cardinality(p_target_ids), 0, 0, null, false, p_subject_practitioner_id is not null, null, null);
  insert into platform.retention_deferrals (id, legal_hold_id, category_code, owner_module, retention_target_id,
                                            erase_function, target_ids, held_receipt_id)
  values (v_deferral, p_legal_hold_id, p_category_code, p_owner_module, p_retention_target_id, p_erase_function,
          p_target_ids, v_receipt);
  return v_deferral;
end;
$$;

-- =========================================================================================================
-- Idempotency keys (00 §8.5, 26 §3.3) and rate limits (35 R-088)
-- =========================================================================================================
create or replace function platform.claim_idempotency_key(
  p_scope text, p_command text, p_key text, p_request_sha256 text, p_ttl_hours int default 24)
returns table (outcome text, response jsonb, response_status int)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row platform.idempotency_keys%rowtype;
  v_exists boolean;
begin
  select * into v_row from platform.idempotency_keys k
   where k.scope = p_scope and k.command = p_command and k.key = p_key
   for update;
  v_exists := found;
  if v_exists and v_row.expires_at <= pg_catalog.now() then
    delete from platform.idempotency_keys k where k.id = v_row.id;
    v_exists := false;
  end if;
  if v_exists then
    if v_row.request_sha256 <> p_request_sha256 then
      raise exception 'PLATFORM.IDEMPOTENCY_KEY_REUSED' using errcode = '22023';
    end if;
    if v_row.status = 'in_progress' then
      raise exception 'CONFLICT: idempotency key still processing' using errcode = '40001';
    end if;
    return query select 'replay'::text, v_row.response, v_row.response_status;
    return;
  end if;
  insert into platform.idempotency_keys (scope, command, key, request_sha256, status, expires_at)
  values (p_scope, p_command, p_key, p_request_sha256, 'in_progress',
          pg_catalog.now() + pg_catalog.make_interval(hours => coalesce(p_ttl_hours, 24)));
  return query select 'claimed'::text, null::jsonb, null::int;
end;
$$;

create or replace function platform.complete_idempotency_key(
  p_scope text, p_command text, p_key text, p_response jsonb, p_response_status int default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update platform.idempotency_keys k
     set status = 'completed', response = p_response, response_status = p_response_status,
         completed_at = pg_catalog.now()
   where k.scope = p_scope and k.command = p_command and k.key = p_key and k.status = 'in_progress';
  if not found then
    raise exception 'CONFLICT: no in-progress idempotency key' using errcode = '40001';
  end if;
end;
$$;

-- CheckRateLimit (kernel): fixed window aligned to the window length; the limit and window come from the
-- parameters platform.rate_limit.<policy_key>.limit / .window_seconds, resolved by the caller.
create or replace function platform.check_rate_limit(
  p_policy_key text, p_subject_key text, p_limit int, p_window_seconds int)
returns table (allowed boolean, retry_at timestamptz, hit_count int)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window timestamptz;
  v_hits int;
  v_blocked timestamptz;
begin
  if p_limit is null or p_limit < 1 or p_window_seconds is null or p_window_seconds < 1 then
    raise exception 'PLATFORM.VALUE_INVALID: limit and window must be positive' using errcode = '22023';
  end if;
  v_window := pg_catalog.to_timestamp(pg_catalog.floor(extract(epoch from pg_catalog.now()) / p_window_seconds) * p_window_seconds);
  insert into platform.rate_limit_counters as c (policy_key, subject_key, window_started_at, hit_count, updated_at)
  values (p_policy_key, p_subject_key, v_window, 1, pg_catalog.now())
  on conflict (policy_key, subject_key, window_started_at)
  do update set hit_count = c.hit_count + 1, updated_at = pg_catalog.now()
  returning c.hit_count, c.blocked_until into v_hits, v_blocked;
  if v_hits > p_limit then
    v_blocked := v_window + pg_catalog.make_interval(secs => p_window_seconds);
    update platform.rate_limit_counters c set blocked_until = v_blocked
     where c.policy_key = p_policy_key and c.subject_key = p_subject_key and c.window_started_at = v_window;
    return query select false, v_blocked, v_hits;
    return;
  end if;
  return query select true, null::timestamptz, v_hits;
end;
$$;

-- RecordErrorReference: own short transaction on any request path (26 §4.9). Returns the ERR- code.
create or replace function platform.record_error_reference(
  p_correlation_id uuid, p_error_code text, p_http_status int, p_page_id text default null,
  p_component text default null, p_ttl_days int default 90)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_attempt int := 0;
begin
  loop
    v_code := app.new_ref('ERR');
    begin
      insert into platform.reference_codes (code, correlation_id, page_id, component, error_code, http_status,
                                            actor_kind, expires_at)
      values (v_code, p_correlation_id, p_page_id, p_component, p_error_code, p_http_status, app.actor_kind(),
              pg_catalog.now() + pg_catalog.make_interval(days => coalesce(p_ttl_days, 90)));
      return v_code;
    exception when unique_violation then
      v_attempt := v_attempt + 1;
      if v_attempt > 10 then
        raise;
      end if;
    end;
  end loop;
end;
$$;

-- =========================================================================================================
-- Files (26 §4.3)
-- =========================================================================================================
create or replace function platform.register_upload(
  p_bucket text, p_path_scope text, p_owner_module text, p_owner_type text, p_owner_id uuid,
  p_classification text, p_declared_mime_type text, p_declared_size_bytes bigint, p_max_size_bytes bigint,
  p_upload_ttl_seconds int default 600, p_lab_org_id uuid default null, p_practitioner_id uuid default null,
  p_access_permission text default null, p_original_filename text default null, p_extension text default null,
  p_uploaded_by_user_id uuid default null)
returns table (file_id uuid, object_path text, upload_expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := app.calling_role();
  v_id uuid := app.uuid_v7();
  v_prefix text;
  v_path text;
  v_expires timestamptz := pg_catalog.now() + pg_catalog.make_interval(secs => coalesce(p_upload_ttl_seconds, 600));
  -- Bucket → allowed path scopes (ADR-0007, 35 R-093).
  v_scopes text[] := case p_bucket
    when 'cv-documents' then array['practitioner'] when 'screening' then array['practitioner']
    when 'evidence' then array['practitioner','tenant'] when 'item-content' then array['tenant']
    when 'deliveries' then array['tenant'] when 'statements' then array['practitioner']
    when 'tax-forms' then array['practitioner'] when 'record-documents' then array['practitioner']
    when 'data-exports' then array['practitioner'] when 'ledger-exports' then array['tenant']
    when 'audit-exports' then array['tenant','staff'] when 'certificates' then array['tenant']
    when 'diligence' then array['staff'] when 'support-attachments' then array['practitioner','tenant','staff']
    when 'public-assets' then array['public'] else array[]::text[] end;
begin
  if v_role <> 'writer_' || p_owner_module and v_role <> 'writer_platform' then
    raise exception 'PLATFORM.FORBIDDEN: % cannot register files for %', v_role, p_owner_module using errcode = '42501';
  end if;
  if not (p_path_scope = any (v_scopes)) then
    raise exception 'PLATFORM.FILE_TYPE_NOT_ALLOWED: bucket % does not hold % files', p_bucket, p_path_scope using errcode = '22023';
  end if;
  if p_declared_size_bytes is null or p_declared_size_bytes < 0 or p_max_size_bytes is null or p_declared_size_bytes > p_max_size_bytes then
    raise exception 'PLATFORM.FILE_TOO_LARGE: declared % bytes, limit %', p_declared_size_bytes, p_max_size_bytes using errcode = '22023';
  end if;
  if p_extension is not null and p_extension !~ '^[a-z0-9]{1,10}$' then
    raise exception 'PLATFORM.FILE_TYPE_NOT_ALLOWED: extension %', p_extension using errcode = '22023';
  end if;
  -- Paths are built here, never passed in (26 §4.3 step 1, 00 §4).
  v_prefix := case p_path_scope
    when 'tenant' then 't/' || p_lab_org_id::text
    when 'practitioner' then 'p/' || p_practitioner_id::text
    when 'staff' then 's'
    when 'public' then 'public' end;
  v_path := v_prefix || '/' || p_owner_module || '/' || p_owner_type || '/' || p_owner_id::text || '/' || v_id::text
            || coalesce('.' || p_extension, '');
  insert into platform.files (id, bucket, object_path, path_scope, lab_org_id, practitioner_id, owner_module, owner_type,
    owner_id, classification, access_permission, declared_mime_type, max_size_bytes, original_filename, status,
    uploaded_by_user_id, upload_expires_at)
  values (v_id, p_bucket, v_path, p_path_scope, p_lab_org_id, p_practitioner_id, p_owner_module, p_owner_type,
    p_owner_id, p_classification, p_access_permission, p_declared_mime_type, p_max_size_bytes, p_original_filename,
    'pending_upload', p_uploaded_by_user_id, v_expires);
  return query select v_id, v_path, v_expires;
end;
$$;

create or replace function platform.finalise_upload(
  p_file_id uuid, p_size_bytes bigint, p_sha256 text, p_sniffed_mime_type text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_file platform.files%rowtype;
  v_role text := app.calling_role();
begin
  select * into v_file from platform.files f where f.id = p_file_id for update;
  if not found then
    raise exception 'NOT_FOUND: file' using errcode = 'P0002';
  end if;
  if v_role <> 'writer_' || v_file.owner_module and v_role <> 'writer_platform' then
    raise exception 'PLATFORM.FORBIDDEN: % cannot finalise % files', v_role, v_file.owner_module using errcode = '42501';
  end if;
  if v_file.status <> 'pending_upload' then
    raise exception 'CONFLICT: file is %', v_file.status using errcode = '40001';
  end if;
  if p_size_bytes > v_file.max_size_bytes then
    raise exception 'PLATFORM.FILE_TOO_LARGE: % bytes, limit %', p_size_bytes, v_file.max_size_bytes using errcode = '22023';
  end if;
  update platform.files f
     set status = 'uploaded', size_bytes = p_size_bytes, sha256 = p_sha256, sniffed_mime_type = p_sniffed_mime_type
   where f.id = p_file_id;
end;
$$;

-- SetFileRetention (kernel): retain_until from the published policy and the owner's trigger instant.
create or replace function platform.set_file_retention(p_file_id uuid, p_retention_policy_id uuid, p_trigger_at timestamptz)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_file platform.files%rowtype;
  v_policy platform.retention_policies%rowtype;
  v_until timestamptz;
  v_role text := app.calling_role();
begin
  select * into v_file from platform.files f where f.id = p_file_id for update;
  if not found then
    raise exception 'NOT_FOUND: file' using errcode = 'P0002';
  end if;
  if v_role <> 'writer_' || v_file.owner_module and v_role not in ('writer_platform', 'app_retention') then
    raise exception 'PLATFORM.FORBIDDEN: % cannot set retention of % files', v_role, v_file.owner_module using errcode = '42501';
  end if;
  select * into v_policy from platform.retention_policies p where p.id = p_retention_policy_id;
  if not found or v_policy.status <> 'published' then
    raise exception 'PLATFORM.POLICY_NOT_PUBLISHED' using errcode = '22023';
  end if;
  v_until := case when v_policy.retain_days is null or p_trigger_at is null then null
                  else p_trigger_at + pg_catalog.make_interval(days => v_policy.retain_days) end;
  update platform.files f set retention_policy_id = p_retention_policy_id, retain_until = v_until where f.id = p_file_id;
  return v_until;
end;
$$;

-- RequestFileDeletion (kernel, 35 R-122): legal holds on the file, its owner, practitioner, tenant and category
-- win; returns 'deletion_pending' or 'deferred'.
create or replace function platform.request_file_deletion(p_file_id uuid, p_kind text default 'retention')
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_file platform.files%rowtype;
  v_category text;
  v_hold uuid;
  v_role text := app.calling_role();
begin
  select * into v_file from platform.files f where f.id = p_file_id for update;
  if not found then
    raise exception 'NOT_FOUND: file' using errcode = 'P0002';
  end if;
  if v_role <> 'writer_' || v_file.owner_module and v_role not in ('writer_platform', 'app_retention') then
    raise exception 'PLATFORM.FORBIDDEN: % cannot delete % files', v_role, v_file.owner_module using errcode = '42501';
  end if;
  if v_file.status not in ('available', 'rejected', 'quarantined', 'uploaded', 'pending_upload') then
    raise exception 'CONFLICT: file is %', v_file.status using errcode = '40001';
  end if;
  select p.category_code into v_category from platform.retention_policies p where p.id = v_file.retention_policy_id;
  v_hold := coalesce(
    platform.active_legal_hold_id('object', v_file.id, v_category),
    platform.active_legal_hold_id('object', v_file.owner_id, v_category),
    case when v_file.practitioner_id is not null then platform.active_legal_hold_id('practitioner', v_file.practitioner_id, v_category) end,
    case when v_file.lab_org_id is not null then platform.active_legal_hold_id('lab_org', v_file.lab_org_id, v_category) end,
    case when v_category is not null then platform.active_legal_hold_id('category', null, v_category) end);
  if v_hold is not null then
    perform platform.defer_erasure(v_hold, p_kind, coalesce(v_category, 'per_owner_policy'), v_file.owner_module,
      'platform.request_file_deletion', array[v_file.id], null, v_file.practitioner_id, v_file.lab_org_id);
    return 'deferred';
  end if;
  update platform.files f set status = 'deletion_pending' where f.id = p_file_id;
  return 'deletion_pending';
end;
$$;

-- =========================================================================================================
-- Business calendars and clocks (26 §4.5, 00 §7.2)
-- =========================================================================================================

-- True when the civil date is a business day of the calendar. Fails closed with PLATFORM.CALENDAR_INCOMPLETE
-- when the calendar has no holiday list for that year (PLT-12).
create or replace function platform.is_business_day(p_calendar_id uuid, p_day date)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_weekend int[];
begin
  select c.weekend_isodows into v_weekend from platform.business_calendars c where c.id = p_calendar_id;
  if not found then
    raise exception 'PLATFORM.CALENDAR_INCOMPLETE: unknown calendar' using errcode = 'P0001';
  end if;
  if not exists (select 1 from platform.business_calendar_holidays h
                  where h.calendar_id = p_calendar_id
                    and h.holiday_on >= pg_catalog.make_date(extract(year from p_day)::int, 1, 1)
                    and h.holiday_on < pg_catalog.make_date(extract(year from p_day)::int + 1, 1, 1)) then
    raise exception 'PLATFORM.CALENDAR_INCOMPLETE: no holidays for % in calendar', extract(year from p_day)::int
      using errcode = 'P0001';
  end if;
  return not (extract(isodow from p_day)::int = any (v_weekend))
     and not exists (select 1 from platform.business_calendar_holidays h
                      where h.calendar_id = p_calendar_id and h.holiday_on = p_day);
end;
$$;

-- Seconds of [p_from, p_to) that count in a mode: 'calendar' (all), 'business_days' (whole business days in
-- the calendar's zone), 'business_hours' (business hours on business days).
create or replace function platform.business_seconds_between(p_calendar_id uuid, p_mode text, p_from timestamptz, p_to timestamptz)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_hs time;
  v_he time;
  v_day date;
  v_last date;
  v_open timestamptz;
  v_close timestamptz;
  v_total numeric := 0;
begin
  if p_to <= p_from then
    return 0;
  end if;
  if p_mode = 'calendar' then
    return extract(epoch from (p_to - p_from))::bigint;
  end if;
  select c.time_zone, c.business_hours_start, c.business_hours_end into v_tz, v_hs, v_he
    from platform.business_calendars c where c.id = p_calendar_id;
  if not found then
    raise exception 'PLATFORM.CALENDAR_INCOMPLETE: unknown calendar' using errcode = 'P0001';
  end if;
  v_day := (p_from at time zone v_tz)::date;
  v_last := (p_to at time zone v_tz)::date;
  while v_day <= v_last loop
    if platform.is_business_day(p_calendar_id, v_day) then
      if p_mode = 'business_hours' then
        v_open := (v_day + v_hs) at time zone v_tz;
        v_close := (v_day + v_he) at time zone v_tz;
      else
        v_open := v_day::timestamp at time zone v_tz;
        v_close := (v_day + 1)::timestamp at time zone v_tz;
      end if;
      v_total := v_total + greatest(0, extract(epoch from (least(v_close, p_to) - greatest(v_open, p_from))));
    end if;
    v_day := v_day + 1;
  end loop;
  return v_total::bigint;
end;
$$;

-- The instant at which p_seconds of counted time have elapsed after p_from (inverse of the function above).
create or replace function platform.add_business_seconds(p_calendar_id uuid, p_mode text, p_from timestamptz, p_seconds bigint)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_hs time;
  v_he time;
  v_day date;
  v_open timestamptz;
  v_close timestamptz;
  v_left numeric := p_seconds;
  v_avail numeric;
  v_guard int := 0;
begin
  if p_seconds <= 0 then
    return p_from;
  end if;
  if p_mode = 'calendar' then
    return p_from + pg_catalog.make_interval(secs => p_seconds);
  end if;
  select c.time_zone, c.business_hours_start, c.business_hours_end into v_tz, v_hs, v_he
    from platform.business_calendars c where c.id = p_calendar_id;
  if not found then
    raise exception 'PLATFORM.CALENDAR_INCOMPLETE: unknown calendar' using errcode = 'P0001';
  end if;
  v_day := (p_from at time zone v_tz)::date;
  loop
    v_guard := v_guard + 1;
    if v_guard > 4000 then
      raise exception 'PLATFORM.VALUE_INVALID: duration too long' using errcode = '22023';
    end if;
    if platform.is_business_day(p_calendar_id, v_day) then
      if p_mode = 'business_hours' then
        v_open := (v_day + v_hs) at time zone v_tz;
        v_close := (v_day + v_he) at time zone v_tz;
      else
        v_open := v_day::timestamp at time zone v_tz;
        v_close := (v_day + 1)::timestamp at time zone v_tz;
      end if;
      v_open := greatest(v_open, p_from);
      v_avail := greatest(0, extract(epoch from (v_close - v_open)));
      if v_avail >= v_left then
        return v_open + pg_catalog.make_interval(secs => v_left);
      end if;
      v_left := v_left - v_avail;
    end if;
    v_day := v_day + 1;
  end loop;
end;
$$;

-- Due instant for a target in a clock unit (00 §7.2): business days count from the next business day and end
-- at the end of the Nth business day; business hours count only business hours; same_day ends at the end of
-- the local day; hours and calendar days are wall-clock.
create or replace function platform.add_business_time(p_calendar_id uuid, p_from timestamptz, p_amount int, p_unit text)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_day date;
  v_count int := 0;
  v_guard int := 0;
begin
  if p_amount is null or p_amount < 0 then
    raise exception 'PLATFORM.VALUE_INVALID: amount %', p_amount using errcode = '22023';
  end if;
  if p_unit = 'hours' then
    return p_from + pg_catalog.make_interval(hours => p_amount);
  elsif p_unit = 'calendar_days' then
    return p_from + pg_catalog.make_interval(days => p_amount);
  end if;
  select c.time_zone into v_tz from platform.business_calendars c where c.id = p_calendar_id;
  if not found then
    raise exception 'PLATFORM.CALENDAR_INCOMPLETE: unknown calendar' using errcode = 'P0001';
  end if;
  v_day := (p_from at time zone v_tz)::date;
  if p_unit = 'same_day' then
    return (v_day + 1)::timestamp at time zone v_tz;
  elsif p_unit = 'business_days' then
    if p_amount = 0 then
      return (v_day + 1)::timestamp at time zone v_tz;
    end if;
    loop
      v_guard := v_guard + 1;
      if v_guard > 4000 then
        raise exception 'PLATFORM.VALUE_INVALID: duration too long' using errcode = '22023';
      end if;
      v_day := v_day + 1;
      if platform.is_business_day(p_calendar_id, v_day) then
        v_count := v_count + 1;
        exit when v_count = p_amount;
      end if;
    end loop;
    return (v_day + 1)::timestamp at time zone v_tz;
  elsif p_unit = 'business_hours' then
    return platform.add_business_seconds(p_calendar_id, 'business_hours', p_from, p_amount::bigint * 3600);
  end if;
  raise exception 'PLATFORM.VALUE_INVALID: unit %', p_unit using errcode = '22023';
end;
$$;
comment on function platform.add_business_time(uuid, timestamptz, int, text) is 'Business-day and business-hour arithmetic over business_calendars (26 §2.2).';

-- PreviewDueAt (35 R-137): the due instant a clock of this code would get if started at p_at. The target value
-- is resolved by getParameter(target_parameter_key, at) in the caller (25 holds C-prefixed parameters).
create or replace function platform.preview_due_at(p_clock_code text, p_at timestamptz, p_target_value int, p_calendar_id uuid default null)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_def platform.sla_definitions%rowtype;
begin
  select * into v_def from platform.sla_definitions d where d.clock_code = p_clock_code and d.status = 'active';
  if not found then
    raise exception 'PLATFORM.DEFINITION_MISSING: %', p_clock_code using errcode = 'P0001';
  end if;
  return platform.add_business_time(coalesce(v_def.fixed_calendar_id, p_calendar_id), p_at, p_target_value, v_def.unit);
end;
$$;

create or replace function platform._clock_mode(p_unit text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_unit when 'business_days' then 'business_days' when 'business_hours' then 'business_hours' else 'calendar' end;
$$;

-- Emits a platform.sla_clock.* event (26 §5.3) for a clock in the caller's transaction.
create or replace function platform._emit_clock_event(p_clock platform.sla_clocks, p_event text, p_extra jsonb,
                                                      p_actor_kind text, p_actor_id uuid, p_correlation_id uuid,
                                                      p_decision_record_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  return platform._insert_outbox('platform.sla_clock.' || p_event, 1, 'platform',
    coalesce(nullif(pg_catalog.current_setting('app.release', true), ''), 'unknown'), 'sla_clock', p_clock.id,
    coalesce(p_actor_kind, 'system'), p_actor_id, null,
    case when coalesce(p_actor_kind, 'system') = 'system' then 'platform.sweep_clocks' end,
    p_clock.lab_org_id, p_clock.subject_practitioner_id, p_decision_record_id, p_correlation_id, null, 'pseudonymous',
    pg_catalog.jsonb_build_object('clock_id', p_clock.id, 'clock_code', p_clock.clock_code,
      'subject_type', p_clock.subject_type, 'subject_id', p_clock.subject_id, 'lab_org_id', p_clock.lab_org_id,
      'due_at', p_clock.due_at) || coalesce(p_extra, '{}'::jsonb),
    false, pg_catalog.now(), null);
end;
$$;

create or replace function platform._assert_clock_owner(p_owner_module text, p_allow_platform boolean default false)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text := app.calling_role();
begin
  if v_role = 'writer_' || p_owner_module or (p_allow_platform and v_role = 'writer_platform') then
    return;
  end if;
  raise exception 'PLATFORM.CLOCK_OWNER_MISMATCH: % does not own % clocks', v_role, p_owner_module using errcode = '42501';
end;
$$;

-- StartClock (kernel, 26 §3.8). Caller's writer role must be the definition's owner module (PLT-10).
create or replace function platform.start_clock(
  p_clock_code text, p_subject_type text, p_subject_id uuid, p_target_value int, p_parameter_version_ref text,
  p_calendar_id uuid default null, p_lab_org_id uuid default null, p_subject_practitioner_id uuid default null,
  p_due_at timestamptz default null, p_start_decision_record_id uuid default null,
  p_actor_kind text default 'system', p_actor_id uuid default null, p_correlation_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_def platform.sla_definitions%rowtype;
  v_clock platform.sla_clocks%rowtype;
  v_calendar uuid;
  v_due timestamptz;
  v_now timestamptz := pg_catalog.now();
begin
  select * into v_def from platform.sla_definitions d where d.clock_code = p_clock_code and d.status = 'active';
  if not found then
    raise exception 'PLATFORM.DEFINITION_MISSING: %', p_clock_code using errcode = 'P0001';
  end if;
  perform platform._assert_clock_owner(v_def.owner_module);
  if p_parameter_version_ref is null or p_target_value is null then
    raise exception 'PLATFORM.PARAMETER_MISSING: %', v_def.target_parameter_key using errcode = 'P0001';
  end if;
  v_calendar := coalesce(v_def.fixed_calendar_id, p_calendar_id);
  if v_def.unit in ('business_days', 'business_hours', 'same_day') and v_calendar is null then
    raise exception 'PLATFORM.CALENDAR_INCOMPLETE: no calendar for %', p_clock_code using errcode = 'P0001';
  end if;
  if p_due_at is not null then
    if not v_def.allows_explicit_due_at then
      raise exception 'PLATFORM.EXPLICIT_DUE_AT_NOT_ALLOWED: %', p_clock_code using errcode = '22023';
    end if;
    v_due := p_due_at;
  else
    v_due := platform.add_business_time(v_calendar, v_now, p_target_value, v_def.unit);
  end if;
  if exists (select 1 from platform.sla_clocks c where c.clock_code = p_clock_code and c.subject_type = p_subject_type
                and c.subject_id = p_subject_id and c.status <> 'stopped') then
    raise exception 'PLATFORM.CLOCK_ALREADY_OPEN: %', p_clock_code using errcode = '23505';
  end if;
  insert into platform.sla_clocks (definition_id, clock_code, owner_module, subject_type, subject_id, lab_org_id,
    subject_practitioner_id, calendar_id, status, target_value, target_unit, parameter_version_ref, started_at,
    start_decision_record_id, due_at)
  values (v_def.id, v_def.clock_code, v_def.owner_module, p_subject_type, p_subject_id, p_lab_org_id,
    p_subject_practitioner_id, v_calendar, 'running', p_target_value, v_def.unit, p_parameter_version_ref, v_now,
    p_start_decision_record_id, v_due)
  returning * into v_clock;
  insert into platform.sla_clock_events (clock_id, event_type, decision_record_id, due_at_after, actor_kind, actor_id)
  values (v_clock.id, 'started', p_start_decision_record_id, v_due, coalesce(p_actor_kind, 'system'), p_actor_id);
  perform platform._emit_clock_event(v_clock, 'started',
    pg_catalog.jsonb_build_object('definition_version', v_def.version_no, 'target_value', p_target_value,
                                  'target_unit', v_def.unit),
    p_actor_kind, p_actor_id, p_correlation_id, p_start_decision_record_id);
  return v_clock.id;
end;
$$;

-- PauseClock (kernel): reason in the definition's list and a DR (PLT-8).
create or replace function platform.pause_clock(p_clock_id uuid, p_reason_code text, p_decision_record_id uuid,
  p_actor_kind text default 'system', p_actor_id uuid default null, p_correlation_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clock platform.sla_clocks%rowtype;
  v_def platform.sla_definitions%rowtype;
begin
  select * into v_clock from platform.sla_clocks c where c.id = p_clock_id for update;
  if not found then
    raise exception 'NOT_FOUND: clock' using errcode = 'P0002';
  end if;
  perform platform._assert_clock_owner(v_clock.owner_module);
  select * into v_def from platform.sla_definitions d where d.id = v_clock.definition_id;
  if v_clock.status <> 'running' then
    raise exception 'CONFLICT: clock is %', v_clock.status using errcode = '40001';
  end if;
  if p_reason_code is null or not (p_reason_code = any (v_def.allowed_pause_reasons)) then
    raise exception 'PLATFORM.PAUSE_REASON_NOT_ALLOWED: %', p_reason_code using errcode = '22023';
  end if;
  if p_decision_record_id is null then
    raise exception 'PLATFORM.PAUSE_REQUIRES_DR' using errcode = '22023';
  end if;
  update platform.sla_clocks c set status = 'paused', paused_at = pg_catalog.now(), paused_reason = p_reason_code
   where c.id = p_clock_id returning * into v_clock;
  insert into platform.sla_clock_events (clock_id, event_type, reason_code, decision_record_id, actor_kind, actor_id)
  values (p_clock_id, 'paused', p_reason_code, p_decision_record_id, coalesce(p_actor_kind, 'system'), p_actor_id);
  perform platform._emit_clock_event(v_clock, 'paused',
    pg_catalog.jsonb_build_object('reason_code', p_reason_code, 'decision_record_id', p_decision_record_id),
    p_actor_kind, p_actor_id, p_correlation_id, p_decision_record_id);
end;
$$;

-- ResumeClock (kernel): due_at moves later by the counted time spent paused.
create or replace function platform.resume_clock(p_clock_id uuid, p_decision_record_id uuid,
  p_actor_kind text default 'system', p_actor_id uuid default null, p_correlation_id uuid default null)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clock platform.sla_clocks%rowtype;
  v_mode text;
  v_paused bigint;
  v_due timestamptz;
begin
  select * into v_clock from platform.sla_clocks c where c.id = p_clock_id for update;
  if not found then
    raise exception 'NOT_FOUND: clock' using errcode = 'P0002';
  end if;
  perform platform._assert_clock_owner(v_clock.owner_module);
  if v_clock.status <> 'paused' then
    raise exception 'CONFLICT: clock is %', v_clock.status using errcode = '40001';
  end if;
  if p_decision_record_id is null then
    raise exception 'PLATFORM.PAUSE_REQUIRES_DR' using errcode = '22023';
  end if;
  v_mode := platform._clock_mode(v_clock.target_unit);
  v_paused := platform.business_seconds_between(v_clock.calendar_id, v_mode, v_clock.paused_at, pg_catalog.now());
  v_due := platform.add_business_seconds(v_clock.calendar_id, v_mode, v_clock.due_at, v_paused);
  update platform.sla_clocks c
     set status = 'running', paused_at = null, paused_reason = null,
         paused_total_seconds = c.paused_total_seconds + v_paused, due_at = v_due
   where c.id = p_clock_id returning * into v_clock;
  insert into platform.sla_clock_events (clock_id, event_type, decision_record_id, due_at_after, actor_kind, actor_id)
  values (p_clock_id, 'resumed', p_decision_record_id, v_due, coalesce(p_actor_kind, 'system'), p_actor_id);
  perform platform._emit_clock_event(v_clock, 'resumed', '{}'::jsonb, p_actor_kind, p_actor_id, p_correlation_id,
                                     p_decision_record_id);
  return v_due;
end;
$$;

-- ExtendClock (kernel, 35 R-113): later due date for an allowed reason with a DR (PLT-31).
create or replace function platform.extend_clock(p_clock_id uuid, p_new_due_at timestamptz, p_reason_code text,
  p_decision_record_id uuid, p_actor_kind text default 'system', p_actor_id uuid default null,
  p_correlation_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clock platform.sla_clocks%rowtype;
  v_def platform.sla_definitions%rowtype;
begin
  select * into v_clock from platform.sla_clocks c where c.id = p_clock_id for update;
  if not found then
    raise exception 'NOT_FOUND: clock' using errcode = 'P0002';
  end if;
  perform platform._assert_clock_owner(v_clock.owner_module);
  select * into v_def from platform.sla_definitions d where d.id = v_clock.definition_id;
  if v_clock.status <> 'running' then
    raise exception 'CONFLICT: clock is %', v_clock.status using errcode = '40001';
  end if;
  if p_reason_code is null or not (p_reason_code = any (v_def.allowed_extension_reasons)) then
    raise exception 'PLATFORM.EXTENSION_REASON_NOT_ALLOWED: %', p_reason_code using errcode = '22023';
  end if;
  if p_decision_record_id is null then
    raise exception 'PLATFORM.PAUSE_REQUIRES_DR' using errcode = '22023';
  end if;
  if p_new_due_at is null or p_new_due_at <= v_clock.due_at then
    raise exception 'PLATFORM.VALUE_INVALID: new due date must be later' using errcode = '22023';
  end if;
  update platform.sla_clocks c set due_at = p_new_due_at, is_at_risk = false, at_risk_at = null
   where c.id = p_clock_id returning * into v_clock;
  insert into platform.sla_clock_events (clock_id, event_type, reason_code, decision_record_id, due_at_after, actor_kind, actor_id)
  values (p_clock_id, 'extended', p_reason_code, p_decision_record_id, p_new_due_at, coalesce(p_actor_kind, 'system'), p_actor_id);
end;
$$;

-- StopClock (kernel): outcome met when stopped on time; missed once breached or past due (PLT-9).
create or replace function platform.stop_clock(p_clock_id uuid, p_stop_reason text,
  p_actor_kind text default 'system', p_actor_id uuid default null, p_correlation_id uuid default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clock platform.sla_clocks%rowtype;
  v_outcome text;
  v_now timestamptz := pg_catalog.now();
begin
  select * into v_clock from platform.sla_clocks c where c.id = p_clock_id for update;
  if not found then
    raise exception 'NOT_FOUND: clock' using errcode = 'P0002';
  end if;
  perform platform._assert_clock_owner(v_clock.owner_module);
  if v_clock.status = 'stopped' then
    raise exception 'CONFLICT: clock is stopped' using errcode = '40001';
  end if;
  v_outcome := case when v_clock.breached_at is not null or (v_clock.status = 'running' and v_now > v_clock.due_at)
                    then 'missed' else 'met' end;
  update platform.sla_clocks c
     set status = 'stopped', stopped_at = v_now, outcome = v_outcome, stop_reason = p_stop_reason,
         paused_at = null, paused_reason = null,
         breached_at = case when v_outcome = 'missed' then coalesce(c.breached_at, c.due_at) else c.breached_at end
   where c.id = p_clock_id returning * into v_clock;
  insert into platform.sla_clock_events (clock_id, event_type, reason_code, actor_kind, actor_id)
  values (p_clock_id, 'stopped', p_stop_reason, coalesce(p_actor_kind, 'system'), p_actor_id);
  perform platform._emit_clock_event(v_clock, 'stopped',
    pg_catalog.jsonb_build_object('outcome', v_outcome, 'stop_reason', p_stop_reason, 'stopped_at', v_now),
    p_actor_kind, p_actor_id, p_correlation_id, null);
  return v_outcome;
end;
$$;

-- ExplainBreach: adds an explanation, never changes the outcome (PLT-9).
create or replace function platform.explain_breach(p_clock_id uuid, p_reason_code text, p_note text default null,
  p_actor_kind text default 'staff', p_actor_id uuid default null, p_correlation_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clock platform.sla_clocks%rowtype;
begin
  select * into v_clock from platform.sla_clocks c where c.id = p_clock_id for update;
  if not found then
    raise exception 'NOT_FOUND: clock' using errcode = 'P0002';
  end if;
  perform platform._assert_clock_owner(v_clock.owner_module, true);
  if v_clock.breached_at is null then
    raise exception 'PLATFORM.NOT_BREACHED' using errcode = '22023';
  end if;
  if p_reason_code is null then
    raise exception 'PLATFORM.VALUE_INVALID: reason required' using errcode = '22023';
  end if;
  update platform.sla_clocks c set breach_explanation_code = p_reason_code, breach_explained_at = pg_catalog.now()
   where c.id = p_clock_id returning * into v_clock;
  insert into platform.sla_clock_events (clock_id, event_type, reason_code, note, actor_kind, actor_id)
  values (p_clock_id, 'breach_explained', p_reason_code, p_note, coalesce(p_actor_kind, 'staff'), p_actor_id);
  perform platform._emit_clock_event(v_clock, 'breach_explained',
    pg_catalog.jsonb_build_object('reason_code', p_reason_code), p_actor_kind, p_actor_id, p_correlation_id, null);
end;
$$;

-- SweepClocks (job platform.sweep_clocks): at-risk flags and breaches for running clocks (26 §4.5).
create or replace function platform.sweep_clocks(p_correlation_id uuid default null)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clock platform.sla_clocks%rowtype;
  v_def platform.sla_definitions%rowtype;
  v_now timestamptz := pg_catalog.now();
  v_mode text;
  v_total bigint;
  v_spent bigint;
  v_changed int := 0;
  v_role text := app.calling_role();
begin
  if v_role not in ('app_system', 'writer_platform') then
    raise exception 'PLATFORM.FORBIDDEN: % cannot sweep clocks', v_role using errcode = '42501';
  end if;
  for v_clock in
    select * from platform.sla_clocks c where c.status = 'running' order by c.due_at for update skip locked
  loop
    if v_now > v_clock.due_at then
      update platform.sla_clocks c set status = 'breached', breached_at = c.due_at
       where c.id = v_clock.id returning * into v_clock;
      insert into platform.sla_clock_events (clock_id, event_type, actor_kind)
      values (v_clock.id, 'breached', 'system');
      select * into v_def from platform.sla_definitions d where d.id = v_clock.definition_id;
      perform platform._emit_clock_event(v_clock, 'breached',
        pg_catalog.jsonb_build_object('breached_at', v_clock.breached_at, 'commitment_ids', v_def.commitment_ids),
        'system', null, p_correlation_id, null);
      v_changed := v_changed + 1;
    elsif not v_clock.is_at_risk then
      select * into v_def from platform.sla_definitions d where d.id = v_clock.definition_id;
      v_mode := platform._clock_mode(v_clock.target_unit);
      v_total := platform.business_seconds_between(v_clock.calendar_id, v_mode, v_clock.started_at, v_clock.due_at)
                 - v_clock.paused_total_seconds;
      v_spent := platform.business_seconds_between(v_clock.calendar_id, v_mode, v_clock.started_at, v_now)
                 - v_clock.paused_total_seconds;
      if v_total > 0 and v_spent * 10000 >= v_total * v_def.at_risk_fraction_bps then
        update platform.sla_clocks c set is_at_risk = true, at_risk_at = v_now
         where c.id = v_clock.id returning * into v_clock;
        insert into platform.sla_clock_events (clock_id, event_type, actor_kind)
        values (v_clock.id, 'at_risk', 'system');
        perform platform._emit_clock_event(v_clock, 'at_risk', '{}'::jsonb, 'system', null, p_correlation_id, null);
        v_changed := v_changed + 1;
      end if;
    end if;
  end loop;
  return v_changed;
end;
$$;

-- =========================================================================================================
-- Ownership and privileges (30 §4.4.6: revoke from public, then grant to the intended roles)
-- =========================================================================================================
select platform.apply_schema_ownership('platform');

do $exec$
declare
  r record;
  v_schema text;
  v_writers text := '';
begin
  foreach v_schema in array array['iam','profile','vetting','labs','staffing','work','quality','pay','standing',
                                  'record','ledger','delivery','comms','content','support','ops','platform'] loop
    v_writers := v_writers || case when v_writers = '' then '' else ', ' end || 'writer_' || v_schema;
  end loop;

  for r in select p.oid::regprocedure as fn, p.proname
             from pg_catalog.pg_proc p
            where p.pronamespace = 'platform'::regnamespace loop
    execute format('revoke all on function %s from public', r.fn);
  end loop;

  -- Kernel commands: every writer role (module ownership checked inside), plus the roles named below.
  for r in select p.oid::regprocedure as fn, p.proname
             from pg_catalog.pg_proc p
            where p.pronamespace = 'platform'::regnamespace
              and p.proname in ('append_outbox','claim_consumer_receipt','record_audit','record_deletion_receipt',
                                'defer_erasure','is_under_legal_hold','active_legal_hold_id','claim_idempotency_key',
                                'complete_idempotency_key','check_rate_limit','record_error_reference',
                                'register_upload','finalise_upload','set_file_retention','request_file_deletion',
                                'start_clock','pause_clock','resume_clock','extend_clock','stop_clock','explain_breach',
                                'add_business_time','preview_due_at','is_business_day','scope_digest') loop
    execute format('grant execute on function %s to %s', r.fn, v_writers);
  end loop;
end
$exec$;

grant execute on function platform.append_outbox(text, int, text, text, uuid, text, uuid, jsonb, text, uuid, text, text, uuid, uuid, uuid, uuid, boolean, timestamptz, uuid) to app_system;
grant execute on function platform.claim_consumer_receipt(text, uuid, text) to app_system;
grant execute on function platform.record_audit(text, text, uuid, text, uuid, text, text, text, uuid, uuid, text, uuid, text, uuid, uuid, uuid, uuid, uuid, text, text, text, uuid, jsonb, int, text)
  to app_system, app_retention, authenticated, anon;
grant execute on function platform.record_deletion_receipt(text, text, text, text, timestamptz, text, uuid, uuid, uuid, uuid, uuid, bigint, bigint, bigint, uuid, boolean, boolean, uuid, uuid) to app_retention;
grant execute on function platform.defer_erasure(uuid, text, text, text, text, uuid[], uuid, uuid, uuid) to app_retention;
grant execute on function platform.is_under_legal_hold(text, uuid, text), platform.active_legal_hold_id(text, uuid, text)
  to app_retention, app_system;
grant execute on function platform.scope_digest(uuid[]) to app_retention, app_system;
grant execute on function platform.set_file_retention(uuid, uuid, timestamptz), platform.request_file_deletion(uuid, text) to app_retention;
grant execute on function platform.check_rate_limit(text, text, int, int), platform.record_error_reference(uuid, text, int, text, text, int)
  to app_system, authenticated, anon;
grant execute on function platform.add_business_time(uuid, timestamptz, int, text),
  platform.preview_due_at(text, timestamptz, int, uuid), platform.is_business_day(uuid, date)
  to app_system, authenticated, anon;
grant execute on function platform.sweep_clocks(uuid) to app_system, writer_platform;
