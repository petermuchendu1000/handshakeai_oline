-- platform.catalogue.rls_enabled_and_forced (33 §6.4, 00 §5.4, 30 §4.4 item 1): every table in the 17 module
-- schemas and `app`, partitions included, has row-level security enabled and forced.
begin;
select plan(3);

select ok((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                                'ledger','delivery','comms','content','support','ops','platform')
              and c.relkind in ('r','p')) > 0,
          'platform.catalogue.rls_enabled_and_forced: module schemas hold tables');

select is_empty($$
  select n.nspname || '.' || c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                       'ledger','delivery','comms','content','support','ops','platform','app')
     and c.relkind in ('r','p')
     and not c.relrowsecurity
$$, 'platform.catalogue.rls_enabled_and_forced: RLS enabled on every table');

select is_empty($$
  select n.nspname || '.' || c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                       'ledger','delivery','comms','content','support','ops','platform','app')
     and c.relkind in ('r','p')
     and not c.relforcerowsecurity
$$, 'platform.catalogue.rls_enabled_and_forced: RLS forced on every table');

select * from finish();
rollback;
