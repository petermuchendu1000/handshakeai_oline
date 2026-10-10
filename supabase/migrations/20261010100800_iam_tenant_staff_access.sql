-- module: iam
-- class: expand
-- forward-fix: a faulty helper is replaced with `create or replace` in a later iam migration.
--
-- `iam.ListStaffWithTenantAccess` (10 §5.2; L-19, L-21 — D-82, C16).
--
-- Why definer, and why this one matters more than the others. The query answers a lab's question "which of
-- your people can reach our data?" from `iam.access_grants` and `iam.staff_members` — both of which a lab
-- member cannot read through RLS, because they are *our* staff records, not the tenant's. Read directly, the
-- query therefore returns an empty set, and L-21 renders that as "No Pantheons AI staff currently hold
-- access to your data." A lab reading that while a grant is live is not merely under-informed: it has been
-- reassured, in writing, of the opposite of the truth, on the page we point to as proof of C16. An empty
-- read must never be able to become that sentence.
--
-- What leaves the schema is exactly what the contract names and no more: the staff member's display name
-- (`pii:direct` by design — D-82 says a lab is told who, by name), their team, whether they are a
-- contractor, the role, the window, whether it was break-glass, and the ticket or project reference the
-- grant was justified by. Never the staff-written justification text, never the requester, never a grant
-- that does not cover this tenant.
create or replace function iam.tenant_staff_access_rows(p_lab_org_id uuid, p_limit int default 50)
returns table (
  display_name text,
  team text,
  is_external boolean,
  role_code text,
  role_name text,
  starts_at timestamptz,
  expires_at timestamptz,
  is_break_glass boolean,
  justification_ref text
)
language sql
stable
security definer
set search_path = ''
as $$
  select sm.display_name, sm.team, sm.is_external, r.code, r.name,
         g.starts_at, g.expires_at, g.is_break_glass,
         (select a.justification_ref from iam.access_requests a where a.id = g.access_request_id)
    from iam.access_grants g
    join iam.staff_members sm on sm.id = g.staff_member_id
    join iam.roles r on r.id = g.role_id
   where p_lab_org_id is not null
     and g.expires_at > pg_catalog.now()
     and (g.client_scope = 'all' or p_lab_org_id = any (g.client_lab_org_ids))
     and not exists (select 1 from iam.access_grant_revocations rv where rv.access_grant_id = g.id)
   order by g.is_break_glass desc, g.expires_at
   limit pg_catalog.least(pg_catalog.greatest(p_limit, 1), 200)
$$;
comment on function iam.tenant_staff_access_rows(uuid, int) is
  'Live staff grants covering one tenant, for the lab to read (10 §5.2 ListStaffWithTenantAccess, D-82, C16).';

-- `iam.access_requests` is the only table here without an owner select policy yet; the rest were granted
-- with the 10 §5.2 read helpers.
grant select on iam.access_requests to iam_owner;
create policy access_requests__select__helper on iam.access_requests for select to iam_owner using (true);

select platform.apply_schema_ownership('iam');

revoke all on function iam.tenant_staff_access_rows(uuid, int) from public;
grant execute on function iam.tenant_staff_access_rows(uuid, int) to app_system, authenticated, writer_iam;
