-- module: platform
-- class: expand
-- forward-fix: the per-role provider allowlist only grows, and only for a module that actually terminates that
-- provider's webhook; the role check is never widened to `true`.
--
-- `platform.receive_webhook` (26 §3, 00 §14) stores the raw provider payload once per provider event id — the
-- raw-payload audit trail behind every provider callback. 20261009220100 admitted `writer_comms` (Resend) and
-- `writer_platform` only, by BOTH the grant and the in-function allowlist, so the other modules that terminate a
-- provider webhook could record nothing:
--
--   writer_pay      `/api/webhooks/stripe`, `/api/webhooks/wise` — the money rails. Correctness was not at risk
--                   (`ApplyPayoutResult` deduplicates on `provider_event_ref`), but a payout rail whose raw payload
--                   is never stored cannot be audited after the fact, which for money is not optional.
--   writer_vetting  `/api/webhooks/calcom` — screening bookings (12 §8 SchedulingPort).
--   writer_profile  `/api/webhooks/didit`  — identity verification results (11 §8).
--
-- No other schema terminates a provider webhook today (`/api/webhooks/resend` is 22's, and `supabase-auth` is 10's
-- own send-email hook, which stores nothing), so no other role is added. Each role is still confined to its own
-- providers, so 17 cannot store a Didit event and 11 cannot store a Stripe one.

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
  -- Each module stores only its own providers' events (00 §14). Added here: 17 Pay's money rails, 12's Cal.com
  -- bookings and 11's Didit identity results — the other routes under /api/webhooks that verify a signature.
  v_allowed constant jsonb := '{"writer_comms": ["resend"],
                                "writer_pay": ["stripe","wise"],
                                "writer_vetting": ["cal_com"],
                                "writer_profile": ["didit"],
                                "writer_platform": ["stripe","wise","didit","resend","better_stack","documenso","cal_com"]}'::jsonb;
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
  'ReceiveWebhook SQL half (00 §14): stores a verified provider payload once per provider event id. Callers: writer_comms (resend), writer_pay (stripe, wise), writer_vetting (cal_com), writer_profile (didit), writer_platform (all).';

select platform.apply_schema_ownership('platform');

grant execute on function platform.receive_webhook(text, text, text, text, boolean, text, text, jsonb, jsonb, uuid)
  to writer_pay, writer_vetting, writer_profile;
