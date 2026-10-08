-- platform.catalogue.policy_helpers_wrapped (33 §6.4, 00 §5.3): policy expressions call app.* helpers and
-- auth.uid() only inside (select …), so Postgres evaluates them once per statement.
begin;
select plan(1);

select is_empty($$
  with exprs as (
    select p.schemaname || '.' || p.tablename || ' ' || p.policyname as policy,
           coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '') as expr
      from pg_policies p
     where p.schemaname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                            'ledger','delivery','comms','content','support','ops','platform','app','storage','realtime')
  )
  select policy from exprs
   where (select count(*) from regexp_matches(expr, '(app\.[a-z_]+|auth\.uid)\(', 'g'))
       <> (select count(*) from regexp_matches(expr, 'SELECT (app\.[a-z_]+|auth\.uid)\(', 'g'))
$$, 'platform.catalogue.policy_helpers_wrapped');

select * from finish();
rollback;
