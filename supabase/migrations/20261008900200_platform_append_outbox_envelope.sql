-- module: platform
-- class: expand
-- forward-fix: replaced with `create or replace` in a later platform migration.
--
-- AppendOutbox (26 §5.1) for TypeScript producers: takes the 00 §9.1 envelope as one jsonb value (built and
-- validated against the producer's zod schema by `ctx.emit`) and returns the event id together with the
-- allocated `aggregate_seq`, which writer roles cannot read back from `platform.outbox_events` (kernel-only
-- table). It delegates to `platform.append_outbox`, so the producer fence, the pii check and the per-aggregate
-- advisory lock are the same code path.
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
    p_aggregate_id => (p_event -> 'aggregate' ->> 'id')::uuid,
    p_actor_kind => p_event -> 'actor' ->> 'kind',
    p_correlation_id => (p_event ->> 'correlation_id')::uuid,
    p_payload => p_event -> 'payload',
    p_pii => p_event ->> 'pii',
    p_actor_id => (p_event -> 'actor' ->> 'id')::uuid,
    p_actor_role => p_event -> 'actor' ->> 'role',
    p_actor_job => p_event -> 'actor' ->> 'job',
    p_tenant_id => (p_event ->> 'tenant_id')::uuid,
    p_subject_practitioner_id => (p_event ->> 'subject_practitioner_id')::uuid,
    p_decision_record_id => (p_event ->> 'decision_record_id')::uuid,
    p_causation_id => (p_event ->> 'causation_id')::uuid,
    p_is_urgent => coalesce(p_is_urgent, false),
    p_occurred_at => (p_event ->> 'occurred_at')::timestamptz,
    p_id => (p_event ->> 'id')::uuid);
  return query select e.id, e.aggregate_seq from platform.outbox_events e where e.id = v_id;
end;
$$;
comment on function platform.append_outbox_envelope(jsonb, boolean) is
  'AppendOutbox kernel command taking the 00 §9.1 envelope; returns id and aggregate_seq (26 §5.1).';

select platform.apply_schema_ownership('platform');
revoke all on function platform.append_outbox_envelope(jsonb, boolean) from public;
grant execute on function platform.append_outbox_envelope(jsonb, boolean) to
  app_system, writer_iam, writer_profile, writer_vetting, writer_labs, writer_staffing, writer_work, writer_quality,
  writer_pay, writer_standing, writer_record, writer_ledger, writer_delivery, writer_comms, writer_content,
  writer_support, writer_ops, writer_platform;
