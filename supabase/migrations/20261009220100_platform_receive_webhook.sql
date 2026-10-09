-- module: platform
-- class: expand
-- forward-fix: the function is replaced with `create or replace`; callers are added by grant, never by widening the role check.
--
-- platform.receive_webhook: the SQL half of 26's ReceiveWebhook for modules whose route handler verifies a provider
-- signature (00 §14, 35 R-092). webhook_inbox is kernel-written; a module writer stores the raw payload once, deduped
-- on (provider, provider_event_id), and gets the row id back with `duplicate` when it was already stored.
-- Callers: writer_comms for provider 'resend' (22 §4.3, §4.8). A module may only store its own providers' events.

create or replace function platform.receive_webhook(
  p_provider text, p_endpoint text, p_provider_event_id text, p_provider_event_type text, p_signature_valid boolean,
  p_signature_scheme text, p_raw_body_sha256 text, p_payload jsonb, p_headers jsonb default '{}'::jsonb,
  p_lab_org_id uuid default null)
returns table (id uuid, duplicate boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_role text := app.calling_role();
  v_allowed constant jsonb := '{"writer_comms": ["resend"], "writer_platform": ["stripe","wise","didit","resend","better_stack","documenso","cal_com"]}'::jsonb;
  v_id uuid;
begin
  if not coalesce((v_allowed -> v_role) ? p_provider, false) then
    raise exception 'PLATFORM.FORBIDDEN: % cannot store % webhooks', v_role, p_provider using errcode = '42501';
  end if;
  if p_provider_event_id is not null then
    select w.id into v_id from platform.webhook_inbox w where w.provider = p_provider and w.provider_event_id = p_provider_event_id;
    if v_id is not null then
      return query select v_id, true;
      return;
    end if;
  end if;
  insert into platform.webhook_inbox (provider, endpoint, provider_event_id, provider_event_type, signature_valid, signature_scheme,
                                      raw_body_sha256, payload, headers, lab_org_id)
  values (p_provider, p_endpoint, p_provider_event_id, p_provider_event_type, p_signature_valid, p_signature_scheme,
          p_raw_body_sha256, case when p_signature_valid then p_payload else null end, coalesce(p_headers, '{}'::jsonb), p_lab_org_id)
  on conflict (provider, provider_event_id) where provider_event_id is not null do nothing
  returning platform.webhook_inbox.id into v_id;
  if v_id is null then
    select w.id into v_id from platform.webhook_inbox w where w.provider = p_provider and w.provider_event_id = p_provider_event_id;
    return query select v_id, true;
    return;
  end if;
  return query select v_id, false;
end;
$$;
comment on function platform.receive_webhook(text, text, text, text, boolean, text, text, jsonb, jsonb, uuid) is
  'ReceiveWebhook SQL half (00 §14): stores a verified provider payload once per provider event id; writer_comms for resend.';

select platform.apply_schema_ownership('platform');

revoke all on function platform.receive_webhook(text, text, text, text, boolean, text, text, jsonb, jsonb, uuid) from public;
grant execute on function platform.receive_webhook(text, text, text, text, boolean, text, text, jsonb, jsonb, uuid) to writer_comms, writer_platform;
