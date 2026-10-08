-- iam.permissions (00 §5.5): `<resource>:<verb>` codes, authenticated read, written by migration only.
begin;
select plan(5);

select tests.make_practitioner() as prc_1 \gset
select throws_ok($$ insert into iam.permissions (code, actor_kind, owner_module, description) values ('pay:delete', 'staff', 'pay', 'x') $$,
                 '23514', null, 'iam.permissions.verb_from_closed_list');
select ok((select count(*)::int from iam.permissions where actor_kind = 'lab_member') = 14, 'iam.permissions.lab_catalogue_seeded');
select tests.act_as_practitioner(:'prc_1');
select ok((select count(*)::int from iam.permissions) >= 14, 'iam.rls.permissions_authenticated_reads');
select tests.act_as_writer('iam');
select throws_ok($$ insert into iam.permissions (code, actor_kind, owner_module, description) values ('x:read', 'staff', 'iam', 'x') $$,
                 '42501', null, 'iam.rls.permissions_written_by_migration_only');
select tests.act_as_anon();
select throws_ok($$ select * from iam.permissions $$, '42501', null, 'iam.rls.permissions_anon_denied');

select * from finish();
rollback;
