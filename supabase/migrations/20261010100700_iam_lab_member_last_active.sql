-- module: iam
-- class: expand
-- forward-fix: a faulty helper is replaced with `create or replace` in a later iam migration.
--
-- "Last active" for the L-21 people table (10 §5.2 `ListLabMembers`).
--
-- Why definer: the column is the last time a colleague was seen on the labs host, which lives in
-- `iam.session_contexts`. A lab admin cannot read another member's session rows through RLS (they are the
-- session owner's own data), so the read would come back empty — and an empty read renders as "never signed
-- in", which is a lie about a colleague who signs in every day. The helper therefore reads as the schema
-- owner and returns exactly one timestamp, scoped to one tenant and one member: no device, no IP, no city,
-- no session id. Nothing a lab admin could not already infer from the audit log they are entitled to read.
create or replace function iam.lab_member_last_active(p_lab_org_id uuid, p_user_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.max(sc.last_seen_at)
    from iam.session_contexts sc
   where sc.user_id = p_user_id
     and sc.lab_org_id = p_lab_org_id
     and sc.host = 'labs'
$$;
comment on function iam.lab_member_last_active(uuid, uuid) is
  'Last time a lab member was seen on the labs host, for the L-21 people table (10 §5.2 ListLabMembers).';

-- Forced RLS applies to the owner too, so the definer read needs its own owner select policy and grant.
grant select on iam.session_contexts to iam_owner;
create policy session_contexts__select__helper on iam.session_contexts for select to iam_owner using (true);

select platform.apply_schema_ownership('iam');

revoke all on function iam.lab_member_last_active(uuid, uuid) from public;
grant execute on function iam.lab_member_last_active(uuid, uuid) to app_system, authenticated, writer_iam;
