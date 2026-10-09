-- labs.lab_orgs (13 §2.2, §6.2): tenant root read by members with org:read and scoped staff; C13 client naming
-- (labs.c13_client_name_requires_permission_file, L10); cross-tenant denial (C16, labs.c16_cross_tenant_denial_lab_orgs).
begin;
\ir _fixtures.psql
select plan(11);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_org(:'lab_a');
select tests.labs_org(:'lab_b', 'permitted');
select tests.make_practitioner() as prc \gset
select tests.make_staff(array['delivery_lead']) as dl \gset
select tests.make_staff(array['delivery_lead'], array[:'lab_b']::uuid[]) as dl_b \gset

select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select results_eq($$ select id from labs.lab_orgs $$, format($$ values (%L::uuid) $$, :'lab_a'),
                  'labs.rls.lab_orgs_tenant_reads_own_org');
select tests.act_as_lab(tests.lab_admin(:'lab_b'), :'lab_b');
select is(tests.visible_count('labs.lab_orgs', format('id = %L', :'lab_a')), 0, 'labs.c16_cross_tenant_denial_lab_orgs');
select tests.act_as_staff(:'dl');
select is(tests.visible_count('labs.lab_orgs'), 2, 'labs.rls.lab_orgs_staff_with_grant_reads');
select tests.act_as_staff(:'dl_b');
select is(tests.visible_count('labs.lab_orgs', format('id = %L', :'lab_a')), 0, 'labs.rls.lab_orgs_staff_out_of_scope_denied');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('labs.lab_orgs'), 0, 'labs.rls.lab_orgs_practitioner_denied');
select tests.act_as_anon();
select throws_like($$ select count(*) from labs.lab_orgs $$, '%permission denied%', 'labs.rls.lab_orgs_anon_denied');
select tests.act_as_system();
select is(tests.visible_count('labs.lab_orgs'), 2, 'labs.rls.lab_orgs_system_reads');
select tests.reset_actor();

-- C13 / D-74: `permitted` needs the stored permission file and a display name; an engagement shows the client name
-- only for a permitted org.
select throws_like(format($$ update labs.lab_orgs set client_name_disclosure = 'permitted', public_display_name = 'Canary' where id = %L $$, :'lab_a'),
                   '%ck_lab_orgs__permission_file%', 'labs.c13_client_name_requires_permission_file (org without file)');
select tests.labs_project(:'lab_a') as prj \gset
select tests.labs_standard(:'lab_a', :'prj') as stn \gset
select tests.labs_engagement(:'lab_a', :'prj', :'stn') as eng \gset
select throws_like(format($$ update labs.engagements set client_name_shown = true where id = %L $$, :'eng'),
                   '%LABS.CLIENT_NAME_NOT_PERMITTED%', 'labs.c13_client_name_requires_permission_file (engagement of a withheld org)');
select tests.labs_project(:'lab_b') as prj_b \gset
select tests.labs_standard(:'lab_b', :'prj_b') as stn_b \gset
select tests.labs_engagement(:'lab_b', :'prj_b', :'stn_b') as eng_b \gset
select lives_ok(format($$ update labs.engagements set client_name_shown = true where id = %L $$, :'eng_b'),
                'labs.c13_client_name_requires_permission_file (permitted org may show its name)');
select tests.act_as_writer('labs');
select lives_ok(format($$ update labs.lab_orgs set sector_region = 'GB' where id = %L $$, :'lab_a'), 'labs.rls.lab_orgs_writer_updates');

select * from finish();
rollback;
