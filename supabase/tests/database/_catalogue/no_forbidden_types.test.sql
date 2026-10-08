-- platform.catalogue.no_forbidden_types (33 §6.4, MIG-TYPES, 00 §6–§7): no float, money, enum or
-- timestamp-without-time-zone columns in module schemas; money columns `*_minor` are bigint.
begin;
select plan(3);

select is_empty($$
  select n.nspname || '.' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_type t on t.oid = a.atttypid
   where n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                       'ledger','delivery','comms','content','support','ops','platform')
     and c.relkind in ('r','p','v','m')
     and a.attnum > 0 and not a.attisdropped
     and (t.typname in ('float4','float8','money','timestamp') or t.typtype = 'e')
$$, 'platform.catalogue.no_forbidden_types');

select is_empty($$
  select n.nspname || '.' || c.relname || '.' || a.attname
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                       'ledger','delivery','comms','content','support','ops','platform')
     and c.relkind in ('r','p') and a.attnum > 0 and not a.attisdropped
     and a.attname like '%\_minor' and a.atttypid <> 'bigint'::regtype
$$, 'platform.catalogue.money_minor_is_bigint');

select is_empty($$
  select t.typnamespace::regnamespace::text || '.' || t.typname
    from pg_type t
   where t.typtype = 'e'
     and t.typnamespace::regnamespace::text in ('iam','profile','vetting','labs','staffing','work','quality','pay',
       'standing','record','ledger','delivery','comms','content','support','ops','platform','app')
$$, 'platform.catalogue.no_enum_types');

select * from finish();
rollback;
