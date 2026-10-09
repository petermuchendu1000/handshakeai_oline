-- labs.sow_versions cross-tenant denial (C16) and the wind_down_billing clause of the SOW (D-33, 35 R-104).
begin;
\ir _fixtures.psql
select plan(6);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_org(:'lab_a');
select tests.labs_org(:'lab_b');
select tests.labs_project(:'lab_a') as prj \gset
select tests.labs_signed_sow(:'lab_a', :'prj', 'billed_at_cost') as ver \gset

select is((select wind_down_billing from labs.sow_versions where id = :'ver'), 'billed_at_cost', 'labs.sow_versions_wind_down_billing_clause_kept');
select throws_like(format($$ update labs.sow_versions set wind_down_billing = 'absorbed' where id = %L $$, :'ver'),
                   '%LABS.SOW_IMMUTABLE%', 'labs.sow_versions_signed_terms_frozen');
select tests.assert_cross_tenant_denied('labs.sow_versions', :'lab_a', :'lab_b');

select * from finish();
rollback;
