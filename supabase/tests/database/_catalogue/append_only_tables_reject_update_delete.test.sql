-- platform.append_only_tables_reject_update_delete (90 §4.1 gate; 26 PLT-2; 33 §6.4; 00 §8.2; 31 §8.2):
-- for every table that carries a `<table>__append_only` trigger, in every schema:
--   1. no UPDATE, DELETE or ALL policy exists for any role (retention-deletable tables: only an app_retention
--      DELETE policy, 00 §8.1);
--   2. no request or job role holds UPDATE, DELETE or TRUNCATE (app_retention: DELETE only where retention-deletable);
--   3. a statement-level BEFORE TRUNCATE trigger exists (35 R-115(d));
--   4. an update and a delete attempted as authenticated, anon, every writer_*, app_system and service_role fail.
-- Per-table files add the row-level proof with data (tests.assert_append_only).
begin;
select plan(5);

create temporary table _append_only on commit drop as
select c.oid::regclass as tbl,
       exists (select 1 from pg_trigger t2 where t2.tgrelid = c.oid and t2.tgname like '%\_\_append\_only'
                  and encode(t2.tgargs, 'escape') like 'retention_deletable%') as retention_deletable
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where c.relkind in ('r','p') and not c.relispartition
   and n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                     'ledger','delivery','comms','content','support','ops','platform')
   and exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname like '%\_\_append\_only' and not t.tgisinternal);
grant select on _append_only to public;

select ok((select count(*) from _append_only) >= 10,
          'platform.append_only_tables_reject_update_delete: append-only tables found (' || (select count(*) from _append_only) || ')');

select is_empty($$
  select a.tbl::text || ' ' || p.policyname
    from _append_only a
    join pg_class c on c.oid = a.tbl
    join pg_namespace n on n.oid = c.relnamespace
    join pg_policies p on p.schemaname = n.nspname and p.tablename = c.relname
   where p.cmd in ('UPDATE','ALL')
      or (p.cmd = 'DELETE' and not (a.retention_deletable and p.roles = '{app_retention}'))
$$, 'platform.append_only_tables_reject_update_delete: no update or delete policy');

select is_empty($$
  select a.tbl::text || ' ' || r.rolname || ' ' || priv
    from _append_only a
    cross join (select rolname from pg_roles
                 where rolname in ('authenticated','anon','app_system','app_retention','service_role')
                    or rolname like 'writer\_%') r
    cross join unnest(array['UPDATE','DELETE','TRUNCATE']) priv
   where has_table_privilege(r.rolname, a.tbl, priv)
     and not (a.retention_deletable and r.rolname = 'app_retention' and priv = 'DELETE')
$$, 'platform.append_only_tables_reject_update_delete: no request or job role holds update, delete or truncate');

select is_empty($$
  select a.tbl::text from _append_only a
   where not exists (select 1 from pg_trigger t
                      where t.tgrelid = a.tbl and not t.tgisinternal
                        and (t.tgtype & 32) = 32           -- TRUNCATE
                        and (t.tgtype & 2) = 2             -- BEFORE
                        and t.tgfoid = 'platform.forbid_mutation()'::regprocedure)
$$, 'platform.append_only_tables_reject_update_delete: truncate guard on every append-only table');

-- Attempts as every request and job role (no rows needed: a missing privilege fails before any row is read).
create function pg_temp.attempts() returns text[] language plpgsql as $$
declare
  v_roles text[] := array['authenticated','anon','app_system','service_role']
    || array(select rolname::text from pg_roles where rolname like 'writer\_%' order by 1);
  v_role text;
  v_tbl record;
  v_col text;
  v_ok text[] := '{}';
begin
  for v_tbl in select tbl from _append_only loop
    select quote_ident(a.attname) into v_col from pg_attribute a
     where a.attrelid = v_tbl.tbl and a.attnum > 0 and not a.attisdropped order by a.attnum limit 1;
    foreach v_role in array v_roles loop
      perform set_config('role', v_role, true);
      if not tests.raises(format('update %s set %s = %s', v_tbl.tbl, v_col, v_col)) then
        v_ok := v_ok || (v_tbl.tbl::text || ' update as ' || v_role);
      end if;
      if not tests.raises(format('delete from %s', v_tbl.tbl)) then
        v_ok := v_ok || (v_tbl.tbl::text || ' delete as ' || v_role);
      end if;
      perform set_config('role', 'none', true);
    end loop;
  end loop;
  return v_ok;
end;
$$;
select is(pg_temp.attempts(), '{}'::text[],
          'platform.append_only_tables_reject_update_delete: update and delete fail for every request and job role');

select * from finish();
rollback;
