-- module: delivery
-- class: expand
-- forward-fix: a policy that is too narrow is widened by a later migration adding a policy; column privileges are only ever narrowed for secrets.
--
-- Module 21 Delivery & Datasets, part 3 of 3: row-level security (21 §6.2), privileges including the column
-- privileges that keep destination credentials unreadable by every request role (DLV-12, 30 §4.4 item 4,
-- ADR-0017), and the reporting view `delivery.rv_batch_timeliness` (20 §8.2, 34 §6.3).
--
-- Storage: bucket `deliveries` keeps no storage.objects policy for any request role (C16,
-- delivery.storage_has_no_direct_read_policy); objects are written by the kernel's StorageAdminPort through
-- signed upload URLs (26, 35 R-072) and read only through 300 s / 120 s signed URLs issued after
-- RequestBatchDownload. 21 §6.2's `deliveries__insert__writer` and `deliveries__delete__retention` storage policies
-- are therefore not created: no request role writes or deletes objects directly ([decided in build]; storage
-- policies are 26's, ADR-0007).

do $rls$
declare
  t text;
  v_append_only text[] := array['delivery_files','batch_items','batch_item_exclusions','batch_criterion_results',
    'batch_acceptances','batch_rework_items'];
begin
  for t in select c.relname from pg_catalog.pg_class c
            where c.relnamespace = 'delivery'::regnamespace and c.relkind = 'r' order by 1 loop
    execute pg_catalog.format('alter table delivery.%I enable row level security', t);
    execute pg_catalog.format('alter table delivery.%I force row level security', t);
    execute pg_catalog.format('create policy %I on delivery.%I for select to app_system using (true)', t || '__select__system', t);
    execute pg_catalog.format('create policy %I on delivery.%I for select to writer_delivery using (true)', t || '__select__writer', t);
    execute pg_catalog.format('create policy %I on delivery.%I for select to delivery_owner using (true)', t || '__select__guard', t);
    execute pg_catalog.format('create policy %I on delivery.%I for insert to writer_delivery with check (true)', t || '__insert__writer', t);
    if not (t = any (v_append_only)) then
      execute pg_catalog.format('create policy %I on delivery.%I for update to writer_delivery using (true) with check (true)', t || '__update__writer', t);
    end if;
    if t <> 'export_schemas' then
      execute pg_catalog.format('create policy %I on delivery.%I for select to authenticated using ((select app.staff_can(''deliveries:read'', lab_org_id)))',
                                t || '__select__staff', t);
    end if;
  end loop;
end
$rls$;

create policy delivery_destinations__select__tenant on delivery.delivery_destinations
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'deliveries:read')));
create policy export_schemas__select__public on delivery.export_schemas
  for select to anon, authenticated using (status in ('published','deprecated'));
create policy export_schemas__select__staff on delivery.export_schemas
  for select to authenticated using ((select app.staff_can('deliveries:read')));
create policy delivery_schedules__select__tenant on delivery.delivery_schedules
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'projects:read')));
create policy delivery_batches__select__tenant on delivery.delivery_batches
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'deliveries:read')));
create policy delivery_files__select__tenant on delivery.delivery_files
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'deliveries:read')));
create policy datasheets__select__tenant on delivery.datasheets
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'deliveries:read')));
create policy batch_criterion_results__select__tenant on delivery.batch_criterion_results
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'deliveries:read')));
create policy batch_acceptances__select__tenant on delivery.batch_acceptances
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'deliveries:read')));
create policy delivery_attempts__select__tenant on delivery.delivery_attempts
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'deliveries:read')));
-- Item-level detail is recipe-adjacent (L-21 content role).
create policy batch_items__select__tenant_content on delivery.batch_items
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'content:read')));
create policy batch_item_exclusions__select__tenant_content on delivery.batch_item_exclusions
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'content:read')));
create policy batch_rework_items__select__tenant_content on delivery.batch_rework_items
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'content:read')));

-- ---------------------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------------------
revoke all on all tables in schema delivery from public, anon, authenticated, app_system, app_retention;

do $grants$
declare
  t text;
  v_append_only text[] := array['delivery_files','batch_items','batch_item_exclusions','batch_criterion_results',
    'batch_acceptances','batch_rework_items'];
  v_cols text;
begin
  for t in select c.relname from pg_catalog.pg_class c
            where c.relnamespace = 'delivery'::regnamespace and c.relkind = 'r' order by 1 loop
    if t = 'delivery_destinations' then
      -- DLV-12: the credential envelope is readable by jobs only (app_system), never by a request role, and never
      -- returned to the writer (no RETURNING of secrets).
      select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
        from pg_catalog.pg_attribute a
       where a.attrelid = 'delivery.delivery_destinations'::regclass and a.attnum > 0 and not a.attisdropped
         and a.attname not in ('credential_ciphertext','credential_key_id');
      execute pg_catalog.format('grant select (%s) on delivery.delivery_destinations to authenticated, writer_delivery', v_cols);
      execute 'grant select on delivery.delivery_destinations to app_system';
      execute 'grant insert, update on delivery.delivery_destinations to writer_delivery';
    else
      execute pg_catalog.format('grant select on delivery.%I to authenticated, app_system, writer_delivery', t);
      if t = any (v_append_only) then
        execute pg_catalog.format('grant insert on delivery.%I to writer_delivery', t);
      else
        execute pg_catalog.format('grant insert, update on delivery.%I to writer_delivery', t);
      end if;
    end if;
  end loop;
end
$grants$;
grant select on delivery.export_schemas to anon;

-- ---------------------------------------------------------------------------------------
-- Reporting view for 20 (LG-DLV-ONTIME, LG-DLV-REWORK, LG-ITEMS-ACC, LG-TTFD): one row per batch.
-- ---------------------------------------------------------------------------------------
create view delivery.rv_batch_timeliness with (security_invoker = true, security_barrier = true) as
select b.id as batch_id,
       b.lab_org_id,
       b.project_id,
       b.kind,
       b.status,
       b.schedule_id,
       s.planned_on,
       s.revised_on,
       (s.revision_reason is not null) as has_revision_reason,
       b.scheduled_on,
       b.preparation_started_at,
       b.ready_at,
       b.delivered_at,
       b.acceptance_due_at,
       a.decision as acceptance_decision,
       case when a.decision in ('accepted','accepted_with_note','auto_accepted') then a.decided_at end as accepted_at,
       case when a.decision = 'rework_requested' then a.decided_at end as rework_requested_at,
       a.affected_item_count as rework_affected_item_count,
       b.item_count,
       b.correction_count,
       b.retraction_count,
       b.excluded_count,
       case when a.decision in ('accepted','accepted_with_note','auto_accepted') then b.item_count else 0 end as accepted_item_count,
       b.supersedes_batch_id,
       b.superseded_by_batch_id,
       b.files_deleted_at,
       b.created_at as recorded_at
  from delivery.delivery_batches b
  left join delivery.delivery_schedules s on s.id = b.schedule_id
  left join delivery.batch_acceptances a on a.batch_id = b.id
 where b.status <> 'cancelled';
comment on view delivery.rv_batch_timeliness is 'Scheduled versus delivered dates, rework and item counts per batch (21 §1.3 C6; 20 §8.2; 34 §6.3).';
revoke all on delivery.rv_batch_timeliness from public, anon, authenticated, writer_delivery;
grant select on delivery.rv_batch_timeliness to app_system;

select platform.apply_schema_ownership('delivery');

do $fns$
declare
  r record;
begin
  for r in select p.oid::regprocedure as fn from pg_catalog.pg_proc p where p.pronamespace = 'delivery'::regnamespace loop
    execute pg_catalog.format('revoke all on function %s from public', r.fn);
  end loop;
end
$fns$;
grant execute on function delivery.age_recipients_valid(text[]), delivery.sha256_list_valid(text[]),
  delivery.is_secrets_envelope(bytea, text), delivery.export_schema_pii_fields(jsonb), delivery.row_schema_keys_valid(jsonb),
  delivery.changed_columns(jsonb, jsonb)
  to writer_delivery, app_system, authenticated;
