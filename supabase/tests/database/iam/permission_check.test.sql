-- iam.permission_check (10 §5.2 CheckPermission; `20261016130000_iam_permission_check_helper.sql`).
--
-- The control is twofold.
--
--   1. **No drift.** `allowed` must be `app.staff_can` / `app.has_lab_permission` itself. A second copy of an
--      authorisation rule drifts, and a page that offers a control the database then refuses — or hides one it
--      would have allowed — is worse than no query at all. Every case below asserts the two together.
--   2. **The fence.** The facts that separate "not your permission" from "not for this project" live in
--      `iam.lab_membership_projects` and `iam.lab_access_policies`, which an ordinary member cannot read: both
--      policies ask for `members:read`. The helper must answer correctly for a member who reads zero rows of
--      them, and must return nothing but booleans about that caller's own access — no role code, no grant id,
--      no other person's data (CLAUDE.md principle 4, 35 R-085).
begin;
select plan(26);

set local role postgres;

select tests.make_tenant('perm-check-a') as lab_a \gset
select tests.make_tenant('perm-check-b') as lab_b \gset
select tests.lab_member(:'lab_a', 'lab_signer') as signer \gset
select tests.lab_member(:'lab_a', 'lab_finance') as finance \gset
select tests.lab_member(:'lab_a', 'lab_guest') as guest \gset
select gen_random_uuid() as prj_in \gset
select gen_random_uuid() as prj_out \gset
select gen_random_uuid() as field_1 \gset
select gen_random_uuid() as field_2 \gset
select tests.make_staff(array['security_admin']) as staff_all \gset
select tests.make_staff(array['delivery_lead'], array[:'lab_a'::uuid]) as staff_listed \gset
select tests.make_staff(array['delivery_lead'], null, array[:'field_1'::uuid]) as staff_field \gset
select tests.make_practitioner() as practitioner \gset

-- The signer is scoped to one project. `lab_signer` holds `projects:read` and not `members:read`, which is what
-- makes it the right actor for the fence.
select tests.act_as_writer('iam');
update iam.lab_memberships set project_scope = 'selected' where lab_org_id = :'lab_a' and user_id = :'signer';
insert into iam.lab_membership_projects (lab_org_id, membership_id, project_id)
select :'lab_a', m.id, :'prj_in' from iam.lab_memberships m where m.lab_org_id = :'lab_a' and m.user_id = :'signer';
select tests.reset_actor();

-- 1. The shape of the answer: seven booleans and nothing else. This is the data-minimisation gate — a column
--    carrying a role code, a grant id or a tenant name would fail here.
set local role postgres;
select set_eq($$
  select p.parameter_name || ' ' || p.data_type
    from information_schema.parameters p
    join information_schema.routines r
      on r.specific_name = p.specific_name and r.specific_schema = p.specific_schema
   where r.routine_schema = 'iam' and r.routine_name = 'permission_check' and p.parameter_mode = 'OUT'
$$, array['allowed boolean', 'permission_held boolean', 'client_scope_covers boolean', 'field_scope_covers boolean',
          'project_scope_covers boolean', 'assurance_satisfied boolean', 'tenant_matches boolean'],
  'iam.permission_check returns seven booleans about the caller''s own access and nothing else');
select tests.reset_actor();

-- 2. An anonymous caller gets an answer rather than an error, and every fact is false: the query turns that
--    into "sign in", never "that permission is missing".
select tests.act_as_anon();
select ok((select not allowed and not permission_held and not client_scope_covers and not field_scope_covers
                  and not project_scope_covers and not assurance_satisfied and not tenant_matches
             from iam.permission_check('accounts:read_masked')),
          'an anonymous caller is answered all-false, not refused');

-- 3. A practitioner holds no role permission at all: the same fail-closed row.
select tests.act_as_practitioner(:'practitioner');
select ok((select not allowed and not permission_held from iam.permission_check('accounts:read_masked')),
          'a practitioner holds no role permission');

-- 4-7. Staff: the grant, the scopes and the one gap the person can close themselves.
select tests.act_as_staff(:'staff_all');
select ok((select allowed and permission_held and client_scope_covers and field_scope_covers
                  and project_scope_covers and assurance_satisfied
             from iam.permission_check('staff_access:read')),
          'a live grant carrying the permission is allowed, with nothing missing');
select ok((select allowed from iam.permission_check('staff_access:read')) = app.staff_can('staff_access:read'),
          'allowed is app.staff_can itself (aal2, scope all)');
select ok((select not allowed and not permission_held from iam.permission_check('sow:approve'))
          and not app.staff_can('sow:approve'),
          'a permission the granted role does not carry is not held, and the helper agrees');

select tests.act_as_staff(:'staff_all', 'aal1');
select ok((select not allowed and permission_held and client_scope_covers and field_scope_covers
                  and not assurance_satisfied
             from iam.permission_check('staff_access:read')),
          'at aal1 the permission is still held and only the assurance is missing (I-10-05)');
select ok((select allowed from iam.permission_check('staff_access:read')) = app.staff_can('staff_access:read'),
          'allowed is app.staff_can itself at aal1');

-- 8-9. A grant scoped to listed tenants: "not for this client" is a different fact from "not your permission",
--      and C16 depends on the difference.
select tests.act_as_staff(:'staff_listed');
select ok((select allowed and permission_held and client_scope_covers
             from iam.permission_check('projects:read', :'lab_a'))
          and app.staff_can('projects:read', :'lab_a'),
          'a listed client scope covers the tenant it lists');
select ok((select not allowed and permission_held and not client_scope_covers
             from iam.permission_check('projects:read', :'lab_b'))
          and not app.staff_can('projects:read', :'lab_b'),
          'another tenant is a client-scope gap, not a missing permission');

-- 10-11. The same for the field scope.
select tests.act_as_staff(:'staff_field');
select ok((select allowed and field_scope_covers from iam.permission_check('projects:read', null, :'field_1'))
          and app.staff_can('projects:read', null, :'field_1'),
          'a listed field scope covers the field it lists');
select ok((select not allowed and permission_held and not field_scope_covers
             from iam.permission_check('projects:read', null, :'field_2'))
          and not app.staff_can('projects:read', null, :'field_2'),
          'another field is a field-scope gap, not a missing permission');

-- 12. The fence: this member reads nothing of either table the project answer depends on.
select tests.act_as_lab(:'signer', :'lab_a');
select is((select app.has_lab_permission(:'lab_a', 'members:read')::text), 'false',
          'the scoped member does not hold members:read');
select is(tests.visible_count('iam.lab_membership_projects'), 0,
          'the scoped member reads no row of iam.lab_membership_projects');
select is(tests.visible_count('iam.lab_access_policies'), 0,
          'the scoped member reads no row of iam.lab_access_policies');

-- 13-16. …and still gets the project scope right, in both directions and through the request setting.
select ok((select allowed and permission_held and project_scope_covers and tenant_matches
             from iam.permission_check('projects:read', :'lab_a', null, :'prj_in'))
          and app.has_lab_permission(:'lab_a', 'projects:read', :'prj_in'),
          'the project in scope is allowed although the member cannot read the scope rows');
select ok((select not allowed and permission_held and not project_scope_covers and tenant_matches
             from iam.permission_check('projects:read', :'lab_a', null, :'prj_out'))
          and not app.has_lab_permission(:'lab_a', 'projects:read', :'prj_out'),
          'a project outside the scope is a project-scope gap, not a missing permission');
select ok((select not allowed and permission_held and not project_scope_covers
             from iam.permission_check('projects:read', :'lab_a'))
          and not app.has_lab_permission(:'lab_a', 'projects:read'),
          'a selected-scope membership covers nothing while no project is in context (fail closed)');
select set_config('request.project_id', :'prj_in', true);
select ok((select allowed and project_scope_covers from iam.permission_check('projects:read', :'lab_a'))
          and app.has_lab_permission(:'lab_a', 'projects:read'),
          'the project in context is honoured exactly as app.has_lab_permission honours it');
select set_config('request.project_id', '', true);

-- 17-18. A lab permission is always about one organisation: the session's own.
select ok((select not allowed and not tenant_matches
             from iam.permission_check('projects:read', :'lab_b', null, :'prj_in'))
          and not app.has_lab_permission(:'lab_b', 'projects:read', :'prj_in'),
          'another tenant is a tenant gap');
select ok((select not allowed and not tenant_matches from iam.permission_check('projects:read'))
          and not app.has_lab_permission(null, 'projects:read'),
          'no tenant named at all is the same tenant gap');

-- 19. Nothing of the foreign tenant is disclosed either: the member of A asking about B learns only that B is
--     not their tenant, and B's own membership list is never read.
select is((select count(*)::int from iam.lab_memberships where lab_org_id = :'lab_b'), 0,
          'the answer about another tenant discloses no membership of it');

-- 20-22. Assurance for a lab member follows the role, the organisation policy and content:read (35 R-080).
select tests.act_as_lab(:'finance', :'lab_a', 'aal1');
select ok((select allowed and permission_held and assurance_satisfied
             from iam.permission_check('billing:read', :'lab_a'))
          and app.has_lab_permission(:'lab_a', 'billing:read'),
          'a role that does not require MFA is satisfied at aal1');
set local role postgres;
update iam.lab_access_policies set mfa_required_all = true where lab_org_id = :'lab_a';
select tests.act_as_lab(:'finance', :'lab_a', 'aal1');
select ok((select not allowed and permission_held and not assurance_satisfied
             from iam.permission_check('billing:read', :'lab_a'))
          and not app.has_lab_permission(:'lab_a', 'billing:read'),
          'the organisation policy makes the assurance the missing requirement, not the permission');
set local role postgres;
update iam.lab_access_policies set mfa_required_all = false where lab_org_id = :'lab_a';
select tests.act_as_lab(:'guest', :'lab_a', 'aal1');
select ok((select not allowed and permission_held and not assurance_satisfied
             from iam.permission_check('content:read', :'lab_a'))
          and not app.has_lab_permission(:'lab_a', 'content:read'),
          'content:read needs aal2 of every role that holds it (35 R-080)');

-- 23. A revoked session is anonymous to the database (35 R-075), so the probe fails closed for it as well.
select tests.act_as_lab(:'signer', :'lab_a');
set local role postgres;
update iam.session_contexts set revoked_at = now(), revoked_reason = 'signed_out'
 where user_id = :'signer' and revoked_at is null;
select set_config('role', 'authenticated', true);
select ok((select not allowed and not permission_held and not tenant_matches
             from iam.permission_check('projects:read', :'lab_a', null, :'prj_in')),
          'a revoked session is answered all-false');

select tests.reset_actor();
select * from finish();
rollback;
