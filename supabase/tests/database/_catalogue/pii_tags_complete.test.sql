-- platform.catalogue.pii_tags_complete (33 §6.4, 00 §14): every column of a table tagged `pii:tagged` carries a
-- classification comment (pii:direct, pii:sensitive, pii:indirect, tenant:confidential, internal, public).
begin;
select plan(2);

select ok((select count(*) from pg_class c
            where obj_description(c.oid, 'pg_class') ~ 'pii:tagged') >= 1,
          'platform.catalogue.pii_tags_complete: tagged tables exist');

select is_empty($$
  select c.oid::regclass::text || '.' || a.attname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
   where c.relkind in ('r','p') and not c.relispartition
     and obj_description(c.oid, 'pg_class') ~ 'pii:tagged'
     and coalesce(col_description(c.oid, a.attnum), '') !~
         '^(pii:direct|pii:sensitive|pii:indirect|tenant:confidential|internal|public)'
$$, 'platform.catalogue.pii_tags_complete');

select * from finish();
rollback;
