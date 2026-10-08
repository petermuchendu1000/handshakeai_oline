-- Policy names follow `<table>__<command>__<audience>` (00 §5.4, MIG-POLICY-NAME).
begin;
select plan(1);

select is_empty($$
  select p.schemaname || '.' || p.tablename || ' ' || p.policyname
    from pg_policies p
   where p.schemaname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                          'ledger','delivery','comms','content','support','ops','platform','app')
     and p.policyname !~ ('^' || p.tablename || '__(select|insert|update|delete|all)__[a-z_]+$')
$$, 'platform.catalogue.policy_names_follow_convention');

select * from finish();
rollback;
