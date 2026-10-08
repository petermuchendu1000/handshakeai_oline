-- platform.catalogue.writer_roles_scoped (33 §6.4, 00 §2, §5.2): writer_<schema> holds table privileges only on
-- its own schema's tables, and executes functions of other schemas only in the kernel namespaces
-- (platform, standing, app). No privilege is granted to service_role (MIG-NO-SERVICE-ROLE).
begin;
select plan(3);

select is_empty($$
  select r.rolname || ' on ' || c.oid::regclass::text
    from pg_roles r
    cross join pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where r.rolname like 'writer\_%'
     and c.relkind in ('r','p','v','m')
     and n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                       'ledger','delivery','comms','content','support','ops','platform','app')
     and n.nspname <> substr(r.rolname, 8)
     and (has_table_privilege(r.rolname, c.oid, 'SELECT') or has_table_privilege(r.rolname, c.oid, 'INSERT')
          or has_table_privilege(r.rolname, c.oid, 'UPDATE') or has_table_privilege(r.rolname, c.oid, 'DELETE')
          or has_table_privilege(r.rolname, c.oid, 'TRUNCATE'))
$$, 'platform.catalogue.writer_roles_scoped: tables');

select is_empty($$
  select r.rolname || ' executes ' || p.oid::regprocedure::text
    from pg_roles r
    cross join pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where r.rolname like 'writer\_%'
     and n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','record',
                       'ledger','delivery','comms','content','support','ops')
     and n.nspname <> substr(r.rolname, 8)
     and has_function_privilege(r.rolname, p.oid, 'EXECUTE')
$$, 'platform.catalogue.writer_roles_scoped: functions');

select is_empty($$
  select c.oid::regclass::text
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                       'ledger','delivery','comms','content','support','ops','platform','app')
     and c.relkind in ('r','p','v','m')
     and (has_table_privilege('service_role', c.oid, 'SELECT') or has_table_privilege('service_role', c.oid, 'INSERT')
          or has_table_privilege('service_role', c.oid, 'UPDATE') or has_table_privilege('service_role', c.oid, 'DELETE'))
$$, 'platform.catalogue.no_service_role_grants');

select * from finish();
rollback;
