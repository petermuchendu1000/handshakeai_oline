-- MIG-APPEND-ONLY (33 §6.3, 31 §8.5): every table commented `class:append_only` (or the retention-deletable
-- class) carries both the row trigger and the TRUNCATE guard, and every table with the trigger is classified.
begin;
select plan(2);

select is_empty($$
  select c.oid::regclass::text
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r','p') and not c.relispartition
     and n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                       'ledger','delivery','comms','content','support','ops','platform')
     and obj_description(c.oid, 'pg_class') ~ 'class:append_only'
     and (not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = c.relname || '__append_only')
          or not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and (t.tgtype & 32) = 32))
$$, 'platform.catalogue.append_only_tables_have_both_triggers');

select is_empty($$
  select c.oid::regclass::text
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r','p') and not c.relispartition
     and n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                       'ledger','delivery','comms','content','support','ops','platform')
     and exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = c.relname || '__append_only')
     and coalesce(obj_description(c.oid, 'pg_class'), '') !~ 'class:append_only'
$$, 'platform.catalogue.append_only_trigger_tables_are_classified');

select * from finish();
rollback;
