-- platform.catalogue.writer_roles_scoped (33 §6.4, 00 §2, §5.2): writer_<schema> holds table privileges only on
-- its own schema's tables — with one named exception, SELECT on platform.sla_clocks, which every clock-owning module
-- needs to read back the `due_at` the kernel computed and which is itself scoped by RLS to the writer's own module
-- (26 §3.4). Writers execute functions of other schemas only in the kernel namespaces (platform, standing, app).
-- No privilege is granted to service_role (MIG-NO-SERVICE-ROLE).
begin;
select plan(6);

-- (1) No writer role holds a table privilege outside its own schema, except SELECT on platform.sla_clocks.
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
     and not (n.nspname = 'platform' and c.relname = 'sla_clocks')
$$, 'platform.catalogue.writer_roles_scoped: tables');

-- (2) The clock exception is read-only: no writer may write platform.sla_clocks (clocks move only through the
-- security-definer kernel functions), and the exception covers that one table and no other platform table.
select is_empty($$
  select r.rolname || ' writes ' || c.oid::regclass::text
    from pg_roles r
    cross join pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where r.rolname like 'writer\_%'
     and n.nspname = 'platform' and c.relname = 'sla_clocks'
     and n.nspname <> substr(r.rolname, 8)
     and (has_table_privilege(r.rolname, c.oid, 'INSERT') or has_table_privilege(r.rolname, c.oid, 'UPDATE')
          or has_table_privilege(r.rolname, c.oid, 'DELETE') or has_table_privilege(r.rolname, c.oid, 'TRUNCATE'))
$$, 'platform.catalogue.writer_clock_read_is_select_only');

-- (3) Every policy that admits a writer role to platform.sla_clocks is a SELECT policy scoped by owner_module:
-- a writer never reads another module's clocks. An unscoped `using (true)` for a writer role fails here.
select is_empty($$
  select p.policyname || ' -> ' || p.cmd || ' ' || coalesce(p.qual, 'true')
    from pg_policies p
   where p.schemaname = 'platform' and p.tablename = 'sla_clocks'
     and exists (select 1 from unnest(p.roles) as rn where rn like 'writer\_%')
     and (p.cmd <> 'SELECT' or p.qual is null or p.qual not like '%owner_module%' or p.qual not like '%writer_module%')
$$, 'platform.catalogue.writer_clock_reads_scoped_to_owner_module');

-- (4) …and that general policy exists, so the scoping above is not vacuously true.
select isnt_empty($$
  select 1 from pg_policies
   where schemaname = 'platform' and tablename = 'sla_clocks' and policyname = 'sla_clocks__select__writer'
     and (select count(*) from unnest(roles) as rn where rn like 'writer\_%') >= 17
$$, 'platform.catalogue.writer_clock_read_is_one_general_policy');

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
