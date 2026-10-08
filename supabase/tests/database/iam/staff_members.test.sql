-- iam.staff_members (10 §2.2, §6.2): visible to staff sessions only; GitHub login unique (35 R-089).
begin;
select plan(7);

select tests.make_tenant('A') as lab_a \gset
select tests.make_practitioner() as prc_1 \gset
select tests.make_staff(array['qa_lead']) as stf_1 \gset
select tests.make_staff(array['support_agent']) as stf_2 \gset

select tests.act_as_staff(:'stf_1');
select is((select count(*)::int from iam.staff_members where user_id in (:'stf_1', :'stf_2')), 2, 'iam.rls.staff_members_staff_reads_directory');
select tests.act_as_staff(:'stf_1', 'aal1');
select is((select count(*)::int from iam.staff_members where user_id in (:'stf_1', :'stf_2')), 2, 'iam.rls.staff_members_directory_by_actor_kind');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from iam.staff_members), 0, 'iam.rls.staff_members_practitioner_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from iam.staff_members), 0, 'iam.rls.staff_members_lab_denied');
select tests.act_as_anon();
select throws_ok($$ select * from iam.staff_members $$, '42501', null, 'iam.rls.staff_members_anon_denied');
select tests.reset_actor();
select tests.act_as_writer('iam');
update iam.staff_members set github_login = 'canary-gh' where user_id = :'stf_1';
select throws_ok(format($$ update iam.staff_members set github_login = 'canary-gh' where user_id = %L $$, :'stf_2'),
                 '23505', null, 'iam.staff_members.github_login_unique');
select tests.act_as_system();
select ok((select count(*)::int from iam.staff_members) >= 2, 'iam.rls.staff_members_system_reads');

select * from finish();
rollback;
