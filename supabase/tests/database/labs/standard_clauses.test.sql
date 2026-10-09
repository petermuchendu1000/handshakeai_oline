-- labs.standard_clauses cross-tenant denial (C16) and the v2 Standards Author policy (fail-closed until a Standards
-- Author assignment exists, app.is_standards_author_for).
begin;
\ir _fixtures.psql
select plan(6);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_world(:'lab_a') as w \gset
select tests.labs_world(:'lab_b') as wb \gset
select tests.make_practitioner('standards_author') as author \gset

select tests.act_as_practitioner(:'author');
select is(tests.visible_count('labs.standard_clauses'), 0, 'labs.rls.standard_clauses_standards_author_fail_closed');
select tests.act_as_system();
select is(tests.visible_count('labs.standard_clauses'), 2, 'labs.rls.standard_clauses_system_reads');
select tests.reset_actor();
select tests.assert_cross_tenant_denied('labs.standard_clauses', :'lab_a', :'lab_b');

select * from finish();
rollback;
