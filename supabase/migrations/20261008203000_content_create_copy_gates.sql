-- module: content
-- class: expand
-- forward-fix: the gate rule (live only when the cached claimability is `claimed`) is a generated column; a change is a later expand migration, never a data edit.
--
-- M2, module 23 (copy gating part): content.copy_gates and content.copy_gate_usages (23 §2.2, §4.2, §6.2; 00 §13
-- "Commitment-gated copy"; 35 R-116) and the read `content.get_copy_gate`, which fails closed to the pre-live
-- variant: only a gate whose cached claimability is `claimed` renders live; `claimable`, `not_claimable`,
-- `revoked`, `unknown` and retired gates render pre-live (AP11, CNT-2).

create table content.copy_gates (
  id uuid not null default app.uuid_v7(),
  key text not null,
  commitment_id text not null,
  source text not null,
  live_message_key text not null,
  prelive_message_key text not null,
  cached_claimability text not null default 'unknown',
  active_variant text not null generated always as (case when cached_claimability = 'claimed' then 'live' else 'prelive' end) stored,
  claimability_as_of timestamptz,
  status text not null default 'active',
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_copy_gates primary key (id),
  constraint uq_copy_gates__key unique (key),
  constraint ck_copy_gates__key check (char_length(key) between 3 and 200),
  constraint ck_copy_gates__commitment_id check (commitment_id ~ '^C([1-9]|1[0-9]|2[0-2])$'),
  constraint ck_copy_gates__source check (source in ('catalogue','mdx','template')),
  constraint ck_copy_gates__message_keys check (char_length(live_message_key) between 1 and 200
    and char_length(prelive_message_key) between 1 and 200 and live_message_key <> prelive_message_key),
  constraint ck_copy_gates__cached_claimability check (cached_claimability in ('not_claimable','claimable','claimed','revoked','unknown')),
  constraint ck_copy_gates__status check (status in ('active','retired'))
);
create index ix_copy_gates__commitment_id on content.copy_gates (commitment_id);
comment on table content.copy_gates is 'class:mutable (sync + claimability cache); scope:public (key, commitment, active variant); retention:life of system. commitment_id is the C-code (23 §2.2)';
comment on column content.copy_gates.active_variant is 'Generated: live only when cached_claimability = claimed (35 R-116); fails closed to prelive';
create trigger copy_gates__set_audit_columns before insert or update on content.copy_gates
  for each row execute function platform.set_audit_columns();

create table content.copy_gate_usages (
  id uuid not null default app.uuid_v7(),
  copy_gate_id uuid not null,
  surface text not null,
  route_or_ref text not null,
  page_id text,
  cache_tag text not null,
  constraint pk_copy_gate_usages primary key (id),
  constraint fk_copy_gate_usages__copy_gate_id foreign key (copy_gate_id) references content.copy_gates (id),
  constraint uq_copy_gate_usages__gate_surface_ref unique (copy_gate_id, surface, route_or_ref),
  constraint ck_copy_gate_usages__surface check (surface in ('route','template','component')),
  constraint ck_copy_gate_usages__route_or_ref check (char_length(route_or_ref) between 1 and 300),
  constraint ck_copy_gate_usages__page_id check (page_id is null or page_id ~ '^[MEWLAS]-[0-9]{2}(\.[0-9]+)?$'),
  constraint ck_copy_gate_usages__cache_tag check (cache_tag ~ '^gate:.+$')
);
comment on table content.copy_gate_usages is 'class:projection (rebuilt by the content sync); scope:staff; retention:rebuilt';

-- GetCopyGate (23 §4.2): the variant and message key to render. Unknown keys raise CONTENT.GATE_UNKNOWN (the
-- CNT-GATE lint keeps that from shipping); a retired gate renders pre-live.
create function content.get_copy_gate(p_key text)
returns table (key text, commitment_id text, variant text, message_key text, cached_claimability text, claimability_as_of timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  g content.copy_gates;
  v_variant text;
begin
  select * into g from content.copy_gates c where c.key = p_key;
  if not found then
    raise exception 'CONTENT.GATE_UNKNOWN: %', p_key using errcode = 'P0001';
  end if;
  v_variant := case when g.status = 'active' and g.active_variant = 'live' then 'live' else 'prelive' end;
  return query select g.key, g.commitment_id, v_variant,
                      case when v_variant = 'live' then g.live_message_key else g.prelive_message_key end,
                      g.cached_claimability, g.claimability_as_of;
end;
$$;
comment on function content.get_copy_gate(text) is 'GetCopyGate (23 §4.2): pre-live unless 25 reports claimed; fails closed.';

alter table content.copy_gates enable row level security;
alter table content.copy_gates force row level security;
alter table content.copy_gate_usages enable row level security;
alter table content.copy_gate_usages force row level security;

create policy copy_gates__select__public on content.copy_gates
  for select to anon, authenticated using (status = 'active');
create policy copy_gates__select__staff on content.copy_gates
  for select to authenticated using ((select app.staff_can('content:read')));
create policy copy_gates__select__system on content.copy_gates
  for select to app_system using (true);
create policy copy_gates__select__writer on content.copy_gates
  for select to writer_content using (true);
create policy copy_gates__select__kernel on content.copy_gates
  for select to content_owner using (true);
create policy copy_gates__insert__writer on content.copy_gates
  for insert to writer_content with check (true);
create policy copy_gates__update__writer on content.copy_gates
  for update to writer_content using (true) with check (true);

create policy copy_gate_usages__select__staff on content.copy_gate_usages
  for select to authenticated using ((select app.staff_can('content:read')));
create policy copy_gate_usages__select__system on content.copy_gate_usages
  for select to app_system using (true);
create policy copy_gate_usages__select__writer on content.copy_gate_usages
  for select to writer_content using (true);
create policy copy_gate_usages__insert__writer on content.copy_gate_usages
  for insert to writer_content with check (true);
create policy copy_gate_usages__update__writer on content.copy_gate_usages
  for update to writer_content using (true) with check (true);
create policy copy_gate_usages__delete__writer on content.copy_gate_usages
  for delete to writer_content using (true);

revoke all on content.copy_gates, content.copy_gate_usages from public, anon, authenticated, app_system, app_retention;
grant select on content.copy_gates to anon, authenticated, app_system, writer_content;
grant insert, update on content.copy_gates to writer_content;
grant select on content.copy_gate_usages to authenticated, app_system, writer_content;
grant insert, update, delete on content.copy_gate_usages to writer_content;

select platform.apply_schema_ownership('content');

revoke all on function content.get_copy_gate(text) from public;
grant execute on function content.get_copy_gate(text) to anon, authenticated, app_system, writer_content;
