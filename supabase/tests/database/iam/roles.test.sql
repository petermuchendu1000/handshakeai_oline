-- iam.roles (00 §5.5, 10 §2.2, 35 R-080): built-in catalogue, authenticated read of active roles only,
-- MFA requirement per role.
begin;
select plan(8);

select tests.make_practitioner() as prc_1 \gset
select is((select count(*)::int from iam.roles where actor_kind = 'lab_member' and is_builtin), 9, 'iam.roles.nine_lab_roles');
select is((select count(*)::int from iam.roles where actor_kind = 'staff' and is_builtin), 20, 'iam.roles.twenty_staff_roles');
select is((select array_agg(code order by code) from iam.roles where actor_kind = 'lab_member' and not requires_mfa),
          array['lab_finance','lab_guest'], 'iam.roles.mfa_required_for_content_roles (35 R-080)');
select is((select count(*)::int from iam.roles where actor_kind = 'staff' and not requires_mfa), 0, 'iam.roles.mfa_required_for_all_staff');

select tests.reset_actor();
update iam.roles set status = 'retired' where code = 'lab_auditor';
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from iam.roles where code = 'lab_auditor'), 0, 'iam.rls.roles_authenticated_reads_active_only');
select is((select count(*)::int from iam.roles), 28, 'iam.rls.roles_authenticated_reads');
select throws_ok($$ insert into iam.roles (code, actor_kind, name, description) values ('x_role', 'staff', 'X', 'X') $$,
                 '42501', null, 'iam.rls.roles_authenticated_cannot_write');
select tests.act_as_anon();
select throws_ok($$ select * from iam.roles $$, '42501', null, 'iam.rls.roles_anon_denied');

select * from finish();
rollback;
