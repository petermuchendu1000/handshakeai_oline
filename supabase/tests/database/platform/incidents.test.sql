-- platform.incidents (26 §2.2, §3.9): public status fields; affected tenants withheld from request roles.
begin;
select plan(7);

select tests.make_tenant('A') as lab_a \gset
select tests.act_as_writer('platform');
insert into platform.incidents (ref, title, status, impact, affected_components, what_it_means, started_at, affects_tenant_data, affected_lab_org_ids)
values (app.new_ref('INC'), 'Sign-in delays', 'investigating', 'minor', '{sign_in}', 'Pay is not affected.', now(), true, array[:'lab_a']::uuid[]);
select throws_ok($$ insert into platform.incidents (ref, title, status, impact, affected_components, what_it_means, started_at)
                    values ('INC-AAAAAA', 'x', 'investigating', 'minor', '{billing_portal}', 'x', now()) $$,
                 '23514', null, 'platform.incidents.components_from_s12_list');
select throws_ok($$ insert into platform.incidents (ref, title, status, impact, affected_components, what_it_means, started_at)
                    values ('INC-AAAAAB', 'x', 'resolved', 'minor', '{sign_in}', 'x', now()) $$,
                 '23514', null, 'platform.incidents.resolved_needs_resolved_at');
select throws_ok($$ insert into platform.incidents (ref, title, status, impact, affected_components, what_it_means, started_at)
                    values ('INC-1234', 'x', 'investigating', 'minor', '{sign_in}', 'x', now()) $$,
                 '23514', null, 'platform.incidents.ref_format');
select tests.act_as_anon();
select is((select count(*)::int from (select ref, title, status from platform.incidents) i), 1, 'platform.rls.incidents_public_reads');
select throws_ok($$ select affected_lab_org_ids from platform.incidents $$, '42501', null, 'platform.rls.incidents_affected_tenants_withheld');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from (select ref from platform.incidents) i), 1, 'platform.rls.incidents_authenticated_reads');
select tests.act_as_system();
select is((select cardinality(affected_lab_org_ids) from platform.incidents), 1, 'platform.rls.incidents_system_reads_all_columns');

select * from finish();
rollback;
