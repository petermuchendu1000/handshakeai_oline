-- Module fixtures for 22 Communications (33 §6.5 "module fixture helper"). Applied without a wrapping transaction,
-- like 000_setup.sql, so the helpers persist for the run; every per-table file still runs inside begin … rollback.
-- Fixtures insert as the test superuser (RLS does not apply; every trigger and check does).

select plan(1);

-- Lab permissions of 22 (§6): not yet in iam's reference migration (iam's tests fix the lab catalogue at 14
-- permissions); registered inside each test transaction so tenant RLS can be exercised.
create or replace function tests.comms_lab_permissions()
returns void
language sql
as $$
  insert into iam.permissions (code, actor_kind, owner_module, description) values
    ('webhooks:read', 'lab_member', 'comms', 'See webhook endpoints and recent deliveries (L-17).'),
    ('webhooks:configure', 'lab_member', 'comms', 'Register, verify, rotate, disable and replay webhooks (L-17).')
  on conflict (code) do nothing;
  insert into iam.role_permissions (role_id, permission_id)
  select r.id, p.id
    from (values ('webhooks:read', array['lab_admin','lab_engineer','lab_security_reviewer','security_admin','support_agent']),
                 ('webhooks:configure', array['lab_admin','lab_engineer'])) as m(code, roles)
    join iam.permissions p on p.code = m.code
    join iam.roles r on r.code = any (m.roles)
  on conflict (role_id, permission_id) do nothing;
$$;

-- A template of the type and channel with a freshly published version (draft -> in_review -> published, 22 §3.1).
create or replace function tests.comms_published_version(p_type_key text, p_channel text default 'email')
returns uuid
language plpgsql
as $$
declare
  v_type comms.notification_types%rowtype;
  v_tpl uuid;
  v_ver uuid;
begin
  select * into v_type from comms.notification_types where key = p_type_key;
  if not found then
    raise exception 'tests.comms_published_version: unknown type %', p_type_key;
  end if;
  select id into v_tpl from comms.templates where notification_type_id = v_type.id and channel = p_channel;
  if v_tpl is null then
    insert into comms.templates (notification_type_id, channel, shell_key, owner_staff_id)
    values (v_type.id, p_channel, case p_channel when 'email' then 'email_paper' when 'in_app' then 'in_app_card'
                                                 when 'push' then 'push_plain' else 'sms_plain' end, gen_random_uuid())
    returning id into v_tpl;
  end if;
  insert into comms.template_versions (template_id, version_no, subject, headline, body_source, facts_query, declared_variables,
    lint_rule_version, lint_status, change_note, created_by, cta_label, cta_route)
  values (v_tpl, coalesce((select max(version_no) from comms.template_versions where template_id = v_tpl), 0) + 1,
          'Fixture subject', 'Fixture headline', 'Fixture body.', v_type.facts_query,
          coalesce((select jsonb_object_agg(v, 'text') from unnest(v_type.required_variables) v), '{}'::jsonb),
          1, 'pass', 'fixture', gen_random_uuid(), 'Open', '/fixture')
  returning id into v_ver;
  update comms.template_versions set status = 'in_review', content_sha256 = repeat('a', 64), submitted_at = now() where id = v_ver;
  update comms.template_versions set status = 'superseded', superseded_at = now()
   where template_id = v_tpl and status = 'published';
  update comms.template_versions
     set status = 'published', published_at = now(), published_by = gen_random_uuid(),
         approver_role = case when comms.is_rights_commitment(v_type.commitments) then 'legal_approver' else 'comms_editor' end
   where id = v_ver;
  update comms.templates set current_version_id = v_ver where id = v_tpl;
  return v_ver;
end;
$$;

create or replace function tests.comms_body()
returns uuid
language sql
as $$
  insert into comms.message_bodies (body_sha256, subject, text_body, facts, facts_as_of, rendered_at)
  values (encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'), 'Fixture subject', 'CANARY body text',
          '[]'::jsonb, now(), now())
  returning id;
$$;

-- One message (and, for in-app, its notification) for a user; status defaults to Notify's initial status.
create or replace function tests.comms_message(p_type_key text, p_channel text, p_recipient_user_id uuid,
                                               p_recipient_kind text default 'practitioner', p_dedupe_key text default null,
                                               p_lab_org_id uuid default null, p_status_reason text default null)
returns uuid
language plpgsql
as $$
declare
  v_type comms.notification_types%rowtype;
  v_ver uuid;
  v_id uuid;
begin
  select * into v_type from comms.notification_types where key = p_type_key;
  select v.id into v_ver from comms.template_versions v join comms.templates t on t.id = v.template_id
   where t.notification_type_id = v_type.id and t.channel = p_channel and v.status = 'published';
  if v_ver is null then
    v_ver := tests.comms_published_version(p_type_key, p_channel);
  end if;
  insert into comms.messages (notification_type_id, template_version_id, channel, priority_class, recipient_user_id,
    recipient_kind, recipient_practitioner_id, recipient_lab_org_id, locale, time_zone, dedupe_key, body_id, status,
    status_reason, provider, triggering_event_type, subject_type, subject_id)
  values (v_type.id, v_ver, p_channel, case when p_status_reason = 'test' then 'p4_bulk' else v_type.priority_class end,
          p_recipient_user_id, p_recipient_kind,
          case when p_recipient_kind = 'practitioner' then app.practitioner_id_for_user(p_recipient_user_id) end,
          p_lab_org_id, 'en', 'Europe/London', coalesce(p_dedupe_key, gen_random_uuid()::text || ':' || p_type_key),
          tests.comms_body(), case when p_channel = 'in_app' then 'delivered' else 'queued' end, p_status_reason,
          case when p_channel = 'in_app' then 'internal' end,
          case when v_type.trigger_events <> '{}' then v_type.trigger_events[1] end, 'fixture', gen_random_uuid())
  returning id into v_id;
  if p_channel = 'in_app' then
    insert into comms.in_app_notifications (message_id, recipient_user_id, audience_host, in_app_group, title, target_route, tone)
    values (v_id, p_recipient_user_id, case p_recipient_kind when 'lab_member' then 'labs' when 'staff' then 'ops' else 'app' end,
            coalesce(v_type.in_app_group, 'other'), 'Fixture title', '/fixture', 'neutral');
  end if;
  return v_id;
end;
$$;

-- A webhook endpoint (pending verification) of a tenant.
create or replace function tests.comms_endpoint(p_lab_org_id uuid)
returns uuid
language sql
as $$
  insert into comms.webhook_endpoints (lab_org_id, url, event_types, secret_ciphertext, secret_key_id)
  values (p_lab_org_id, 'https://receiver.example.test/hook', '{delivery.ready}', '\x01'::bytea, 'kek_secrets_v1')
  returning id;
$$;

create or replace function tests.comms_delivery(p_lab_org_id uuid, p_endpoint_id uuid)
returns uuid
language sql
as $$
  insert into comms.webhook_deliveries (lab_org_id, endpoint_id, event_id, event_type, payload, payload_sha256)
  values (p_lab_org_id, p_endpoint_id, gen_random_uuid(), 'delivery.ready', '{"batch_id": "bat_fixture"}', repeat('b', 64))
  returning id;
$$;

grant execute on all functions in schema tests to public;

select pass('comms.fixtures');
select * from finish();
