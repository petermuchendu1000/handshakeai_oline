-- 13 read models and boundaries: reporting views (35 R-008: app_system only, no practitioner ids), the public listing
-- facts and labs.public_client_name (C13, D-74), labs.x10_lab_read_models_have_no_identifiers (L16, catalogue part),
-- labs.c2_wind_down_phase_does_not_end_placements (L14: no write path from 13 into 14).
begin;
\ir _fixtures.psql
select plan(14);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_world(:'lab_a') as w \gset
select tests.labs_org(:'lab_b', 'permitted');
select tests.labs_project(:'lab_b') as prj_b \gset
select tests.labs_signed_sow(:'lab_b', :'prj_b');
select tests.labs_standard(:'lab_b', :'prj_b') as stn_b \gset
select tests.labs_engagement(:'lab_b', :'prj_b', :'stn_b') as eng_b \gset
update labs.engagements set client_name_shown = true where id = :'eng_b';
select tests.labs_open(:'eng_b');
select tests.labs_open((:'w'::jsonb ->> 'engagement')::uuid);

select tests.act_as_system();
select ok((select count(*) from labs.rv_engagements) >= 2 and (select count(*) from labs.rv_standard_releases) >= 0
          and (select count(*) from labs.rv_invoices) >= 0, 'labs.rv_views_system_reads');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select throws_like($$ select count(*) from labs.rv_engagements $$, '%permission denied%', 'labs.rv_engagements_not_lab_readable');
select throws_like($$ select count(*) from labs.rv_invoices $$, '%permission denied%', 'labs.rv_invoices_not_lab_readable');
select tests.act_as_anon();
select throws_like($$ select count(*) from labs.rv_standard_releases $$, '%permission denied%', 'labs.rv_standard_releases_not_public');
select is((select count(*)::int from labs.public_engagement_facts), 2, 'labs.public_engagement_facts_lists_live_listings');
select is((select client_display_name from labs.public_engagement_facts where engagement_id = :'eng_b'), 'Canary Lab ' || left(:'lab_b', 4),
          'labs.c13_client_name_requires_permission_file (permitted name shown)');
select is((select client_display_name from labs.public_engagement_facts where engagement_id = (:'w'::jsonb ->> 'engagement')::uuid), null,
          'labs.c13_client_name_requires_permission_file (withheld name never shown)');
select is((select count(*)::int from information_schema.columns where table_schema = 'labs' and table_name = 'public_engagement_facts'
            and column_name in ('lab_org_id','project_id','rate_card_id','name','legal_name')), 0, 'labs.public_engagement_facts_no_tenant_columns');
select tests.reset_actor();

-- L16: no table with a tenant (lab) read policy, and no labs view, has a practitioner-identifying column.
select is_empty($$
  select c.table_name || '.' || c.column_name
    from information_schema.columns c
   where c.table_schema = 'labs'
     and c.column_name ~ '(practitioner_id|placement_id|pseudonym|signer_user_id_of_practitioner|logged_seconds|focused_seconds)'
     and (c.table_name in (select p.tablename from pg_policies p where p.schemaname = 'labs' and p.policyname ~ '__select__tenant')
          or c.table_name in (select v.table_name from information_schema.views v where v.table_schema = 'labs'))
$$, 'labs.x10_lab_read_models_have_no_identifiers');
select is_empty($$
  select p.tablename || ' ' || p.policyname from pg_policies p
   where p.schemaname = 'labs' and p.tablename in ('engagement_notice_acknowledgements','usage_records','usage_allocations')
     and p.policyname ~ '__select__tenant'
$$, 'labs.x10_lab_read_models_have_no_identifiers (no tenant policy on practitioner-keyed tables)');
select is_empty($$
  select c.oid::regclass::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'staffing' and c.relkind in ('r','p','v')
     and (has_table_privilege('writer_labs', c.oid, 'INSERT') or has_table_privilege('writer_labs', c.oid, 'UPDATE')
          or has_table_privilege('writer_labs', c.oid, 'DELETE'))
$$, 'labs.c2_wind_down_phase_does_not_end_placements');
select is_empty($$
  select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'staffing'::regnamespace
     and has_function_privilege('writer_labs', p.oid, 'EXECUTE')
$$, 'labs.c2_wind_down_phase_does_not_end_placements (no staffing function)');
select ok(not has_function_privilege('writer_labs', 'pay.get_rate_card(text, uuid, text, text, timestamptz, text)', 'EXECUTE'),
          'labs.writer_calls_no_pay_function (C5 boundary)');
select ok((select bool_and(coalesce((select bool_or(o in ('security_invoker=true','security_invoker=on')) from unnest(c.reloptions) o), false))
             from pg_class c where c.relnamespace = 'labs'::regnamespace and c.relkind = 'v'), 'labs.views_security_invoker');

select * from finish();
rollback;
