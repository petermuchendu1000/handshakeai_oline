-- module: platform
-- class: expand
-- forward-fix: both functions are replaced in place (`create or replace`); their signatures and every existing
-- caller are unchanged. Nothing is dropped and no row is rewritten.
--
-- Two shared kernel functions that silently required a format the type system does not express. Both produce the
-- same defect shape: a value TypeScript accepts, rejected inside the function, surfacing to the caller as an
-- aborted transaction (`25P02`) with the real cause only in the Postgres log.
--
-- ---------------------------------------------------------------------------------------
-- 1. `platform.claim_idempotency_key` and the scope format (26 §4.9, §2.2 `idempotency_keys`)
-- ---------------------------------------------------------------------------------------
-- `ck_idempotency_keys__scope` admits exactly `user:<uuid>`, `api_key:<uuid>` and the literal `system`. The
-- function accepted any string and let the check constraint reject it at insert time, so every caller had to
-- remember a format nothing enforced at the call site — and two of them did not:
--
--   modules/platform/src/commands/_shared.ts   `ctx.actor.userId ?? ctx.actor.job ?? 'anonymous'`
--   modules/ops/src/commands/support.ts        the identical line
--
-- All three branches were wrong: a signed-in actor wrote a BARE uuid, a job wrote a job NAME
-- (`ops.recompute_claimability`), and an anonymous caller wrote `anonymous`. Every command taking an
-- `idempotencyKey` therefore failed for a signed-in actor; a seeded journey hit it 14 times in one run.
--
-- The call sites are fixed, but the function is the place the format can be made impossible to get wrong, so it
-- now normalises what it is given:
--   * a canonical scope passes through unchanged;
--   * a bare uuid becomes `user:<uuid>` — the only reading it can have, and the exact mistake that was made;
--   * anything else raises `PLATFORM.IDEMPOTENCY_SCOPE_INVALID` naming the SHAPE, not the value.
--
-- [decided in build] A job name is NOT silently mapped to `system`. It is tempting, because the caller that
-- wrote one meant a system actor — but `system` is a single shared scope, so mapping an arbitrary string onto it
-- would let an unrelated bad value collide with a real job's keys. The named error is the honest answer, and the
-- caller that should have said `system` now does.
create or replace function platform.normalise_idempotency_scope(p_scope text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_scope is null then
    raise exception 'PLATFORM.IDEMPOTENCY_SCOPE_INVALID: scope is null; expected user:<uuid>, api_key:<uuid> or system'
      using errcode = '22023';
  end if;
  if p_scope = 'system' or p_scope ~ '^(user|api_key):[0-9a-f-]{36}$' then
    return p_scope;
  end if;
  if p_scope ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return 'user:' || p_scope;
  end if;
  raise exception 'PLATFORM.IDEMPOTENCY_SCOPE_INVALID: scope must be user:<uuid>, api_key:<uuid> or system (got a % of length %)',
    case when p_scope ~ '^[a-z_]+\.[a-z_]+$' then 'job name' else 'string' end, pg_catalog.length(p_scope)
    using errcode = '22023';
end;
$$;
comment on function platform.normalise_idempotency_scope(text) is 'Canonical idempotency scope (26 §2.2 ck_idempotency_keys__scope): passes a canonical scope through, prefixes a bare uuid with user:, and refuses anything else by name instead of aborting the transaction on a check constraint.';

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
  v_scope text := platform.normalise_idempotency_scope(p_scope);
begin
  select * into v_row from platform.idempotency_keys k
   where k.scope = v_scope and k.command = p_command and k.key = p_key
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
  values (v_scope, p_command, p_key, p_request_sha256, 'in_progress',
          pg_catalog.now() + pg_catalog.make_interval(hours => coalesce(p_ttl_hours, 24)));
  return query select 'claimed'::text, null::jsonb, null::int;
end;
$$;

-- `complete_idempotency_key` normalises identically, so a claim and its completion cannot land on different
-- scopes and leave the key stuck `in_progress` for its whole 24-hour TTL.
create or replace function platform.complete_idempotency_key(
  p_scope text, p_command text, p_key text, p_response jsonb, p_response_status int default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scope text := platform.normalise_idempotency_scope(p_scope);
begin
  update platform.idempotency_keys k
     set status = 'completed', response = p_response, response_status = p_response_status,
         completed_at = pg_catalog.now()
   where k.scope = v_scope and k.command = p_command and k.key = p_key and k.status = 'in_progress';
  if not found then
    raise exception 'CONFLICT: no in-progress idempotency key' using errcode = '40001';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- 2. `platform.append_outbox_envelope` and typed ids in emit metadata (00 §9.1, 26 §4.1)
-- ---------------------------------------------------------------------------------------
-- Event PAYLOADS legitimately carry typed ids (`dcr_01J…`, `prc_01J…`) — but the ENVELOPE's own id fields are
-- cast to uuid in SQL here:
--     p_decision_record_id => (p_event ->> 'decision_record_id')::uuid
-- so emit metadata is a SQL sink like any column, and a typed id in it fails the cast with `22P02`, aborts the
-- transaction, and reaches the caller with the cause only in the Postgres log. A value the TypeScript types
-- accept, failing at run time: the shape of defect this build has spent the day removing.
--
-- `app.typed_id_to_uuid` already holds the conversion rule, but it demands the expected prefix, which an
-- envelope field does not know. `app.any_id_to_uuid` is the prefix-agnostic form: a uuid stays a uuid, any
-- well-formed typed id becomes the uuid it encodes, and anything else is refused BY NAME rather than by cast.
--
-- Applied to every envelope field that holds a DOMAIN id (`aggregate.id`, `actor.id`, `tenant_id`,
-- `subject_practitioner_id`, `decision_record_id`). `correlation_id`, `causation_id` and the event's own `id`
-- keep their plain casts: those are kernel-generated uuids and never typed ids, and widening them would only
-- hide a producer that sent the wrong kind of value.
create or replace function app.any_id_to_uuid(p_value text)
returns uuid
language plpgsql
immutable
parallel safe
set search_path = ''
as $$
declare
  v_prefix text;
begin
  if p_value is null or p_value = '' then
    return null;
  end if;
  if p_value ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    return p_value::uuid;
  end if;
  v_prefix := pg_catalog.split_part(p_value, '_', 1);
  if app.is_typed_id(p_value, v_prefix) then
    return app.typed_id_to_uuid(p_value, v_prefix);
  end if;
  raise exception 'PLATFORM.INVALID_TYPED_ID: expected a uuid or a typed id, got a string of length %',
    pg_catalog.length(p_value) using errcode = '22P02';
end;
$$;
comment on function app.any_id_to_uuid(text) is 'A uuid or any well-formed typed id (00 §3.2) as a uuid; refuses anything else by name instead of failing a cast with a bare 22P02. For envelope fields whose prefix is not known at the call site.';
select platform.grant_helper_execute('app.any_id_to_uuid(text)'::regprocedure);

create or replace function platform.append_outbox_envelope(p_event jsonb, p_is_urgent boolean default false)
returns table (id uuid, aggregate_seq bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_event is null or pg_catalog.jsonb_typeof(p_event) <> 'object' then
    raise exception 'PLATFORM.VALUE_INVALID: event envelope must be an object' using errcode = '22023';
  end if;
  v_id := platform.append_outbox(
    p_type => p_event ->> 'type',
    p_version => (p_event ->> 'version')::int,
    p_producer_release => p_event -> 'producer' ->> 'release',
    p_aggregate_type => p_event -> 'aggregate' ->> 'type',
    p_aggregate_id => app.any_id_to_uuid(p_event -> 'aggregate' ->> 'id'),
    p_actor_kind => p_event -> 'actor' ->> 'kind',
    p_correlation_id => (p_event ->> 'correlation_id')::uuid,
    p_payload => p_event -> 'payload',
    p_pii => p_event ->> 'pii',
    p_actor_id => app.any_id_to_uuid(p_event -> 'actor' ->> 'id'),
    p_actor_role => p_event -> 'actor' ->> 'role',
    p_actor_job => p_event -> 'actor' ->> 'job',
    p_tenant_id => app.any_id_to_uuid(p_event ->> 'tenant_id'),
    p_subject_practitioner_id => app.any_id_to_uuid(p_event ->> 'subject_practitioner_id'),
    p_decision_record_id => app.any_id_to_uuid(p_event ->> 'decision_record_id'),
    p_causation_id => (p_event ->> 'causation_id')::uuid,
    p_is_urgent => coalesce(p_is_urgent, false),
    p_occurred_at => (p_event ->> 'occurred_at')::timestamptz,
    p_id => (p_event ->> 'id')::uuid);
  return query select e.id, e.aggregate_seq from platform.outbox_events e where e.id = v_id;
end;
$$;
comment on function platform.append_outbox_envelope(jsonb, boolean) is
  'AppendOutbox kernel command taking the 00 §9.1 envelope; returns id and aggregate_seq (26 §5.1). Envelope id fields accept a uuid or a typed id.';

select platform.apply_schema_ownership('platform');
revoke all on function platform.append_outbox_envelope(jsonb, boolean) from public;
grant execute on function platform.append_outbox_envelope(jsonb, boolean) to
  app_system, writer_iam, writer_profile, writer_vetting, writer_labs, writer_staffing, writer_work, writer_quality,
  writer_pay, writer_standing, writer_record, writer_ledger, writer_delivery, writer_comms, writer_content,
  writer_support, writer_ops, writer_platform;

-- ---------------------------------------------------------------------------------------
-- 3. One reader for commitment parameters (00 §12.3, 26 §4.8 item 3)
-- ---------------------------------------------------------------------------------------
-- `CommandEnvironment.getParameter` refused EVERY `C<n>.*` key outright — a stub written while 25's reader was
-- still pending, left in place after it landed. So an approved, effective commitment parameter answered
-- `PLATFORM.PARAMETER_MISSING` to every module, while 25's own commands read the same key successfully through
-- `ops.get_commitment_parameter`: the same key at the same instant giving two different answers depending on who
-- asked. That is worse than a stub, and it blocks every commitment-gated surface, the Open Ledger included.
--
-- The reader now goes to 25's SQL function — no module-to-module import, exactly like the `platform.get_parameter`
-- call beside it. Two things have to be true for that call to be safe from any caller, and this wrapper is what
-- makes them true:
--
--  1. IT MUST NOT RAISE. `ops.get_commitment_parameter` fails closed by RAISING `OPS.PARAMETER_NOT_SET`, and an
--     exception inside a query aborts the whole transaction — the caller then sees a bare `25P02` and every
--     later statement in the command fails too. "No approved value yet" is the NORMAL state of a commitment
--     parameter before the founder approves it, so it must be an empty result, not an aborted transaction. The
--     plpgsql exception block gives the implicit subtransaction that makes the rollback local to this call. Only
--     `OPS.PARAMETER_NOT_SET` is swallowed; any other error is re-raised unchanged.
--
--  2. EVERY CALLER MUST BE ABLE TO CALL IT. `ops.get_commitment_parameter` is granted to `anon`,
--     `authenticated`, `app_system`, `writer_ops` and `standing_owner` only, so a command inside
--     `asWriter('<any other module>')` was refused outright. A `security definer` wrapper fixes that without
--     widening anyone's reach: it reads only approved versions already effective, which the Open Ledger
--     publishes, and 25's own function is already `security definer` over the same rows.
grant execute on function ops.get_commitment_parameter(text, timestamptz) to platform_owner;

create or replace function platform.get_commitment_parameter(p_key text, p_at timestamptz default now())
returns table (value jsonb, version_no int, effective_from timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
    select p.value, p.version_no, p.effective_from from ops.get_commitment_parameter(p_key, p_at) p;
exception
  when sqlstate 'P0001' then
    -- "No approved value effective at this instant" is an answer, not a failure: return no row and leave the
    -- caller's transaction intact. Anything else is a real error and keeps its own message and sqlstate.
    if pg_catalog.strpos(coalesce(sqlerrm, ''), 'OPS.PARAMETER_NOT_SET') = 1 then
      return;
    end if;
    raise;
end;
$$;
comment on function platform.get_commitment_parameter(text, timestamptz) is 'A commitment parameter at an instant for CommandEnvironment.getParameter (00 §12.3): 25 ops.get_commitment_parameter, but returning no row instead of raising when nothing is approved yet, so an unset commitment cannot abort the caller transaction.';
select platform.grant_helper_execute('platform.get_commitment_parameter(text, timestamptz)'::regprocedure);

select platform.apply_schema_ownership('platform');
