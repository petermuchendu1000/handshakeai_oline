-- module: iam
-- class: expand
-- forward-fix: a faulty helper is replaced with `create or replace` in a later iam migration.
--
-- `iam.lab_member_mfa_required` — does this lab member's own session need two-step sign-in? (10 §4.2 item 3,
-- 35 R-080.)
--
-- `app.has_lab_permission` already refuses every permission of a role with `requires_mfa`, or of any role in
-- an organisation whose policy requires it, while the session is `aal1`. `GetActorContext` is what tells the
-- browser whether to ask the person to enrol — and it was answering `nudged` for every lab member, because
-- it derived the requirement from the actor *kind* alone. So an un-enrolled lab member was refused by RLS on
-- every query and never told why: the pages said "we could not load this" and offered nothing to do about it.
--
-- The facts live in `iam.lab_memberships`, `iam.roles` and `iam.lab_access_policies`. The last of those is
-- readable only with `org:configure`, which is exactly the permission the missing step-up is withholding, so
-- the read has to be a definer or the answer is unobtainable precisely when it is needed. It returns one
-- boolean, for one member in one tenant — the same fact `app.has_lab_permission` already acts on, so nothing
-- is disclosed that the session's own behaviour does not already reveal.
create or replace function iam.lab_member_mfa_required(p_lab_org_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(pg_catalog.bool_or(r.requires_mfa or coalesce(lap.mfa_required_all, false)), false)
    from iam.lab_memberships m
    join iam.roles r on r.id = m.role_id and r.status = 'active' and r.actor_kind = 'lab_member'
    left join iam.lab_access_policies lap on lap.lab_org_id = m.lab_org_id
   where m.lab_org_id = p_lab_org_id
     and m.user_id = p_user_id
     and m.status = 'active'
     and (m.expires_at is null or m.expires_at > pg_catalog.now())
$$;
comment on function iam.lab_member_mfa_required(uuid, uuid) is
  'Whether a lab member''s role or organisation policy requires two-step sign-in (10 §4.2 item 3, 35 R-080).';

-- Owner select policies for the definer read. `iam.roles` already has one from the 10 §5.2 read helpers.
grant select on iam.lab_memberships, iam.lab_access_policies to iam_owner;
create policy lab_memberships__select__helper on iam.lab_memberships for select to iam_owner using (true);
create policy lab_access_policies__select__helper on iam.lab_access_policies for select to iam_owner using (true);

select platform.apply_schema_ownership('iam');

revoke all on function iam.lab_member_mfa_required(uuid, uuid) from public;
grant execute on function iam.lab_member_mfa_required(uuid, uuid) to app_system, authenticated, writer_iam;
