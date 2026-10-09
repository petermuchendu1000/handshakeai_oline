-- Module fixtures for 24 Support (33 §6.5). Applied without a wrapping transaction so the helpers persist; every
-- per-table file runs inside begin … rollback. Fixtures insert as the test superuser (RLS does not apply; triggers,
-- checks and the platform clock kernel do).

select plan(1);

-- Lab permissions of 24 (§6.1): not yet in iam's reference migration (iam's tests fix the lab catalogue at 14);
-- registered inside each test transaction so tenant RLS can be exercised.
create or replace function tests.support_lab_permissions()
returns void
language sql
as $$
  insert into iam.permissions (code, actor_kind, owner_module, description) values
    ('support_tickets:read', 'lab_member', 'support', 'See the organisation''s support threads (L-25).'),
    ('support_tickets:write', 'lab_member', 'support', 'Open and reply to support threads (L-25).'),
    ('support_security:read', 'lab_member', 'support', 'See security-category support threads (L-25).'),
    ('support_billing:read', 'lab_member', 'support', 'See billing-category support threads (L-25).'),
    ('account_team:configure', 'lab_member', 'support', 'Opt the organisation into a shared channel (L-25).')
  on conflict (code) do nothing;
  insert into iam.role_permissions (role_id, permission_id)
  select r.id, p.id
    from (values ('support_tickets:read', array['lab_admin','lab_project_manager','lab_researcher','lab_engineer',
                                                'lab_security_reviewer','lab_finance','lab_signer','lab_guest','lab_auditor']),
                 ('support_tickets:write', array['lab_admin','lab_project_manager','lab_researcher','lab_engineer',
                                                 'lab_security_reviewer','lab_finance','lab_signer','lab_guest']),
                 ('support_security:read', array['lab_admin','lab_security_reviewer']),
                 ('support_billing:read', array['lab_admin','lab_finance']),
                 ('account_team:configure', array['lab_admin'])) as m(code, roles)
    join iam.permissions p on p.code = m.code
    join iam.roles r on r.code = any (m.roles)
  on conflict (role_id, permission_id) do nothing;
$$;

-- The support clock definitions of 31 §9.7 (seeded by 26 in production, not yet in a platform migration). Hours
-- and calendar days so no business calendar is needed; explicit due allowed so tests can place a due in the past.
create or replace function tests.support_clock_definitions()
returns void
language plpgsql
as $$
declare
  v_code text;
begin
  foreach v_code in array array['SLA-SUPPORT-HUMAN','SLA-SUPPORT-URGENT','SLA-SUPPORT-LAB-P1','SLA-SUPPORT-LAB-P2',
                                 'SLA-SUPPORT-LAB-P3','SLA-SUPPORT-LAB-P4'] loop
    if not exists (select 1 from platform.sla_definitions where clock_code = v_code) then
      perform tests.make_sla_definition(v_code, 'support', 'hours', '{}', '{}', true);
    end if;
  end loop;
  if not exists (select 1 from platform.sla_definitions where clock_code = 'SLA-PRIVACY-RESPONSE') then
    perform tests.make_sla_definition('SLA-PRIVACY-RESPONSE', 'support', 'calendar_days', '{identity_verification_pending}', '{}', true);
  end if;
  if not exists (select 1 from platform.sla_definitions where clock_code = 'SLA-PRIVACY-EXTENSION') then
    perform tests.make_sla_definition('SLA-PRIVACY-EXTENSION', 'support', 'calendar_days', '{}', '{}', true);
  end if;
end;
$$;

-- Starts a support clock through the kernel as writer_support (26 PLT-10: the owner module starts its clocks).
create or replace function tests.support_start_clock(p_code text, p_subject_type text, p_subject_id uuid,
                                                     p_lab_org_id uuid default null, p_practitioner_id uuid default null,
                                                     p_due_at timestamptz default null)
returns uuid
language plpgsql
as $$
declare
  v_clock uuid;
begin
  perform tests.support_clock_definitions();
  perform set_config('role', 'writer_support', true);
  v_clock := platform.start_clock(p_code, p_subject_type, p_subject_id, 8, 'support.test_target@v1', null, p_lab_org_id,
                                  p_practitioner_id, p_due_at);
  perform set_config('role', 'none', true);
  return v_clock;
end;
$$;

-- Opens a ticket the way OpenTicket does (24 §3.1): clock first for the pre-generated id, then ticket, opened and
-- clock_started events. Returns the ticket id.
create or replace function tests.support_ticket(p_route_key text, p_requester_user_id uuid default null,
                                                p_practitioner_id uuid default null, p_lab_org_id uuid default null,
                                                p_priority text default null, p_visibility text default null,
                                                p_audience text default null, p_due_at timestamptz default null,
                                                p_requester_email text default null)
returns uuid
language plpgsql
as $$
declare
  v_route support.contact_routes%rowtype;
  v_id uuid := app.uuid_v7();
  v_code text;
  v_clock uuid;
  v_due timestamptz;
  v_audience text;
begin
  select * into v_route from support.contact_routes where key = p_route_key;
  v_audience := coalesce(p_audience, v_route.audience);
  v_code := case when v_audience = 'lab' then 'SLA-SUPPORT-LAB-' || upper(coalesce(p_priority, v_route.default_priority))
                 else v_route.sla_clock_code end;
  if v_code is not null then
    v_clock := tests.support_start_clock(v_code, 'ticket', v_id, p_lab_org_id, p_practitioner_id, p_due_at);
    select due_at into v_due from platform.sla_clocks where id = v_clock;
  end if;
  insert into support.tickets (id, audience, contact_route_id, origin_channel, origin_page_id, requester_user_id,
    requester_practitioner_id, requester_email, lab_org_id, visibility, subject, priority, sla_tier_clock_code, assigned_team,
    current_clock_id, reply_due_at, clock_round)
  values (v_id, v_audience, v_route.id, case when v_audience = 'system' then 'system' when v_audience = 'visitor' then 'public_form' else 'in_app' end,
          v_route.visible_on_page_ids[1], p_requester_user_id, p_practitioner_id, p_requester_email, p_lab_org_id,
          coalesce(p_visibility, case when p_lab_org_id is not null then 'lab_org' else 'requester_only' end),
          'CANARY subject', case when v_audience = 'lab' then coalesce(p_priority, v_route.default_priority) end, v_code,
          v_route.default_team, v_clock, v_due, case when v_clock is null then 0 else 1 end);
  insert into support.ticket_events (ticket_id, event_type, to_status, actor_kind) values (v_id, 'opened', 'open', 'system');
  if v_clock is not null then
    insert into support.ticket_events (ticket_id, event_type, clock_id, clock_round, actor_kind)
    values (v_id, 'clock_started', v_clock, 1, 'system');
  end if;
  return v_id;
end;
$$;

-- A message on a ticket (seq assigned by the trigger).
create or replace function tests.support_message(p_ticket_id uuid, p_author_kind text default 'requester',
                                                 p_visibility text default 'public', p_stops_clock boolean default false)
returns uuid
language sql
as $$
  insert into support.ticket_messages (ticket_id, seq, author_kind, author_staff_id, visibility, body, body_sha256, stops_clock, source)
  values (p_ticket_id, 0, p_author_kind, case when p_author_kind = 'staff' then gen_random_uuid() end, p_visibility,
          'CANARY message body', encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'), p_stops_clock, 'app')
  returning id;
$$;

-- A privacy request with its statutory clock (24 §3.2: the clock starts at receipt).
create or replace function tests.support_privacy_request(p_requester_user_id uuid, p_practitioner_id uuid default null,
                                                         p_request_type text default 'correct')
returns uuid
language plpgsql
as $$
declare
  v_id uuid := app.uuid_v7();
  v_clock uuid := tests.support_start_clock('SLA-PRIVACY-RESPONSE', 'privacy_request', v_id, null, p_practitioner_id);
begin
  insert into support.privacy_requests (id, request_type, regime, requester_kind, requester_user_id, subject_practitioner_id,
    description, identity_status, identity_method, received_at, clock_id, due_at)
  select v_id, p_request_type, 'uk_gdpr', case when p_practitioner_id is null then 'lab_member' else 'practitioner' end,
         p_requester_user_id, p_practitioner_id, 'CANARY description', 'verified_session', 'session', now(), v_clock, c.due_at
    from platform.sla_clocks c where c.id = v_clock;
  insert into support.privacy_request_events (privacy_request_id, event_type, to_status, actor_kind)
  values (v_id, 'received', 'received', 'practitioner');
  return v_id;
end;
$$;

grant execute on all functions in schema tests to public;

select pass('support.fixtures');
select * from finish();
