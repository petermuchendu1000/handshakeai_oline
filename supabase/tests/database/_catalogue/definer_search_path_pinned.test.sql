-- platform.catalogue.definer_search_path_pinned (90 §4.1 gate, 33 §6.4, MIG-DEFINER, 30 §4.4 item 6): every
-- security definer function in our schemas pins search_path, is owned by a non-login owner role (never
-- postgres), and is not executable by PUBLIC.
begin;
select plan(3);

select is_empty($$
  select p.oid::regprocedure::text
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                       'ledger','delivery','comms','content','support','ops','platform','app')
     and p.prosecdef
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
$$, 'platform.catalogue.definer_search_path_pinned');

select is_empty($$
  select p.oid::regprocedure::text || ' owned by ' || pg_get_userbyid(p.proowner)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                       'ledger','delivery','comms','content','support','ops','platform','app')
     and p.prosecdef
     and (pg_get_userbyid(p.proowner) !~ '_(owner|lab_reader)$'
          or exists (select 1 from pg_roles r where r.oid = p.proowner and (r.rolcanlogin or r.rolbypassrls or r.rolsuper)))
$$, 'platform.catalogue.definer_owned_by_owner_role');

select is_empty($$
  select p.oid::regprocedure::text
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                       'ledger','delivery','comms','content','support','ops','platform','app')
     and p.prosecdef
     and has_function_privilege('public', p.oid, 'execute')
$$, 'platform.catalogue.definer_not_executable_by_public');

select * from finish();
rollback;
