-- 12 reporting and access views (35 R-007, R-008; 34 §6.1): every view security invoker; rv_* readable by app_system
-- only, never by authenticated or anon; only rv_applications carries a practitioner id.
begin;
\ir _fixtures.psql
select plan(11);

select gen_random_uuid() as field \gset
select tests.make_practitioner() as prc \gset
select tests.make_staff(array['vetting_reviewer']) as rev \gset
select tests.vetting_application(:'prc', :'field') as apn \gset
select tests.vetting_complete(:'apn');
select tests.vetting_decide(:'apn', 'admit');
select tests.vetting_result(tests.vetting_graded_attempt(:'prc', tests.vetting_qualification(:'field'), :'apn'));

select ok((select bool_and(coalesce((select bool_or(o in ('security_invoker=true','security_invoker=on')) from unnest(c.reloptions) o), false)
                           and coalesce((select bool_or(o in ('security_barrier=true','security_barrier=on')) from unnest(c.reloptions) o), false))
             from pg_class c where c.relnamespace = 'vetting'::regnamespace and c.relkind = 'v'), 'vetting.views_security_invoker_and_barrier');
select tests.act_as_system();
select is((select count(*)::int from vetting.rv_applications where application_id = :'apn' and outcome = 'admit' and decided_at is not null), 1,
          'vetting.rv_applications_system_reads');
select is((select count(*)::int from vetting.rv_application_decisions where application_id = :'apn'), 1, 'vetting.rv_application_decisions_system_reads');
select ok((select count(*) from vetting.rv_qualification_time) >= 1 and (select count(*) from vetting.rv_qualification_outcomes) >= 1,
          'vetting.rv_qualification_views_system_reads');
select tests.act_as_staff(:'rev');
select throws_like($$ select count(*) from vetting.rv_applications $$, '%permission denied%', 'vetting.rv_applications_not_for_authenticated');
select throws_like($$ select count(*) from vetting.rv_application_decisions $$, '%permission denied%', 'vetting.rv_application_decisions_not_for_authenticated');
select tests.act_as_anon();
select throws_like($$ select count(*) from vetting.rv_qualification_outcomes $$, '%permission denied%', 'vetting.rv_qualification_outcomes_not_public');
select throws_like($$ select count(*) from vetting.rv_eligibility_requests $$, '%permission denied%', 'vetting.rv_eligibility_requests_not_public');
select throws_like($$ select count(*) from vetting.my_decisions_v $$, '%permission denied%', 'vetting.my_decisions_v_not_public');
select tests.reset_actor();
select is_empty($$ select table_name from information_schema.columns where table_schema = 'vetting' and table_name like 'rv\_%'
                    and column_name = 'practitioner_id' and table_name <> 'rv_applications' $$,
                'vetting.rv_views_pseudonymous (practitioner id only in rv_applications)');
select is_empty($$ select v.table_name from information_schema.role_table_grants v
                    where v.table_schema = 'vetting' and v.table_name like 'rv\_%' and v.grantee <> 'app_system' and v.grantee !~ '_owner$' and v.grantee <> 'postgres' $$,
                'vetting.rv_views_granted_to_app_system_only');

select * from finish();
rollback;
