-- iam.role_permissions (10 §2.2 lab role matrix, §6.1 staff mapping).
begin;
select plan(6);

select tests.make_practitioner() as prc_1 \gset
create temporary view rp as
  select r.code as role_code, p.code as permission
    from iam.role_permissions x join iam.roles r on r.id = x.role_id join iam.permissions p on p.id = x.permission_id;
grant select on rp to public;

select is((select count(*)::int from rp where role_code = 'lab_admin'), 14, 'iam.role_permissions.lab_admin_holds_all_lab_permissions');
select is((select array_agg(permission order by permission) from rp where role_code = 'lab_finance'),
          array['billing:read','projects:read'], 'iam.role_permissions.lab_finance_matrix');
select is((select count(*)::int from rp where role_code like 'lab\_%' and permission = 'content:read'), 4,
          'iam.role_permissions.content_read_roles (admin, project manager, researcher, guest)');
select is((select count(*)::int from rp join iam.roles r on r.code = rp.role_code where r.actor_kind = 'staff' and permission = 'staff_access:write'), 20,
          'iam.role_permissions.every_staff_role_requests_access');
select throws_ok($$ insert into iam.role_permissions (role_id, permission_id) select role_id, permission_id from iam.role_permissions limit 1 $$,
                 '23505', null, 'iam.role_permissions.unique_pair');
select tests.act_as_practitioner(:'prc_1');
select ok((select count(*)::int from iam.role_permissions) > 0, 'iam.rls.role_permissions_authenticated_reads');

select * from finish();
rollback;
