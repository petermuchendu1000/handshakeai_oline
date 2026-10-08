-- platform.catalogue.storage_policies_prefix_checked (33 §6.4, 26 §6.2): private buckets have no policy that
-- lets anon or authenticated read or list objects directly; any storage.objects policy for request roles must
-- check the path prefix with an app.* helper. Buckets of the catalogue are private (ADR-0007).
-- platform.catalogue.views_definer_allowlist (00 §6, 30 §4.4 item 8): every view is security_invoker unless it
-- is on the lab-scoped definer allowlist.
begin;
select plan(3);

select is_empty($$
  select p.policyname
    from pg_policies p
   where p.schemaname = 'storage' and p.tablename = 'objects'
     and (p.roles && array['anon','authenticated','public']::name[])
     and coalesce(p.qual, '') || coalesce(p.with_check, '') !~ 'app\.'
$$, 'platform.catalogue.storage_policies_prefix_checked');

select is_empty($$
  select b.id from storage.buckets b
   where b.id in ('cv-documents','screening','evidence','item-content','deliveries','statements','tax-forms',
                  'record-documents','data-exports','ledger-exports','audit-exports','certificates','diligence',
                  'support-attachments')
     and b.public
$$, 'platform.catalogue.private_buckets_are_private');

select is_empty($$
  select c.oid::regclass::text
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind = 'v'
     and n.nspname in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record',
                       'ledger','delivery','comms','content','support','ops','platform','app')
     and not coalesce((select bool_or(o = 'security_invoker=true' or o = 'security_invoker=on')
                         from unnest(c.reloptions) o), false)
     and c.oid::regclass::text not in ('work.lab_submission_v')
$$, 'platform.catalogue.views_definer_allowlist');

select * from finish();
rollback;
