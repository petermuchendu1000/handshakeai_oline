-- platform.catalogue.select_policy_exists (33 §6.4, 30 §4.4 item 2): every table has at least one SELECT policy
-- (a table nobody reads from a session carries an explicit `using (false)` policy). Partitions are read through
-- their parent's policies.
begin;
select plan(1);

select is_empty($$
  select n.nspname || '.' || c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                       'ledger','delivery','comms','content','support','ops','platform','app')
     and c.relkind in ('r','p')
     and not c.relispartition
     and not exists (select 1 from pg_policies p
                      where p.schemaname = n.nspname and p.tablename = c.relname and p.cmd in ('SELECT','ALL'))
$$, 'platform.catalogue.select_policy_exists');

select * from finish();
rollback;
