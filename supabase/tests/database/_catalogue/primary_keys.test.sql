-- MIG-PK (00 §3.1, 33 §6.3): every table has `id uuid primary key default app.uuid_v7()`. Documented
-- exceptions: iam.users.id equals auth.users.id (10 §2.2); platform.outbox_pending is keyed by its event
-- (26 §2.2); platform.audit_log's key includes the partition column (26 §2.2).
begin;
select plan(1);

select is_empty($$
  select c.oid::regclass::text
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r','p') and not c.relispartition
     and n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                       'ledger','delivery','comms','content','support','ops','platform')
     and c.oid::regclass::text not in ('iam.users','platform.outbox_pending')
     and not exists (
       select 1
         from pg_constraint k
         join pg_attribute a on a.attrelid = c.oid and a.attnum = k.conkey[1]
         left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
        where k.conrelid = c.oid and k.contype = 'p'
          and a.attname = 'id' and a.atttypid = 'uuid'::regtype
          and pg_get_expr(d.adbin, d.adrelid) = 'app.uuid_v7()'
          and (cardinality(k.conkey) = 1 or c.oid::regclass::text = 'platform.audit_log'))
$$, 'platform.catalogue.primary_keys_are_uuid_v7');

select * from finish();
rollback;
