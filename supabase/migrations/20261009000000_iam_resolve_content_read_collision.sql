-- module: iam
-- class: reference
-- forward-fix: permissions and role mappings are insert-or-update by natural key and never deleted; a policy that reads the
-- wrong code is corrected with `alter policy` in a later migration.
--
-- Integration fix: the permission code `content:read` had two meanings (35 integration, DB fixer).
--   1. Tenant content (00 §5.4 "Tenant content" and "Staff scoped": `app.staff_can('content:read', lab_org_id)`; 10 §2.2
--      L-21 content role; 15 §6 GetItemContent and the items/submissions policies; 16 §6 GetSample and
--      item_verdicts__select__staff; 21 §6.2 batch item tables; 26 platform.files.access_permission for item-content
--      files). Lab roles hold it per 10; staff delivery_lead and qa_lead hold it (20261008509000), always with a
--      client-scoped grant (10 §4.5 IAM.SCOPE_TOO_BROAD). This meaning KEEPS the code `content:read`.
--   2. 23's staff read of the Content module's own records (documents registry, copy gates, legal acceptances,
--      consents, article feedback, press requests, Open Floor, withdrawn legal versions). This meaning moves to the
--      dedicated staff code `content_records:read`, mapped per 23 §6.1 to content_designer, comms_editor and
--      legal_approver (GetConsents; press requests; GetContentHealth).
-- Why this split rather than a new staff code for item content: the tenant-content code is shared by the lab content
-- role, the staff Standard and item reads and every tenant `platform.files` row with access_permission 'content:read',
-- which platform.files__select__staff checks with app.staff_can(access_permission, lab_org_id); renaming the staff
-- side would leave delivery and QA leads unable to open the item-content files they are scoped to. Vetting/labs
-- already resolved Standard reads the same way (staff `standards:read`, the code the lab side holds).
-- [decided in build] data_owner is not mapped to content_records:read (23 §6.1 lists it only for GetContentHealth,
-- an aggregate; mapping the code would also open consents and press requests to it).

insert into iam.permissions (code, actor_kind, owner_module, description) values
  ('content_records:read', 'staff', 'content',
   'Read the Content module''s own records: document registry, copy gates, legal acceptances, consents, feedback, press requests (23 §6 staff read).')
on conflict (code) do update
  set actor_kind = excluded.actor_kind, owner_module = excluded.owner_module, description = excluded.description;

update iam.permissions
   set description = 'Read tenant item content and verdict text (lab content role, L-21; staff: client-scoped grant to delivery_lead and qa_lead).'
 where code = 'content:read';

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from iam.roles r
  join iam.permissions p on p.code = 'content_records:read'
 where r.actor_kind = 'staff' and r.code in ('content_designer','comms_editor','legal_approver')
on conflict (role_id, permission_id) do nothing;

-- Every content.* policy that reads the unscoped staff `content:read` (23's meaning) now reads content_records:read,
-- client-scoped on tables that carry lab_org_id (content.consents, content.update_subscriptions): 23 §6.2 wrote the
-- unscoped form while no staff role held the code; holding it, an out-of-scope grant would read another tenant's
-- consents (sec.cross_tenant_select_staff_out_of_scope_content_consents).
do $policies$
declare
  r record;
  v_qual text;
  v_count int := 0;
begin
  for r in
    select p.schemaname, p.tablename, p.policyname, p.qual
      from pg_catalog.pg_policies p
     where p.schemaname = 'content'
       and p.qual ~ 'staff_can\(''content:read''::text\)'
  loop
    if exists (select 1 from pg_catalog.pg_attribute a
                where a.attrelid = pg_catalog.format('%I.%I', r.schemaname, r.tablename)::regclass
                  and a.attname = 'lab_org_id' and not a.attisdropped) then
      -- Tenant-bearing rows (a lab's naming consents, a lab user's subscriptions): client-scoped like every staff
      -- read of tenant rows (00 §5.4); rows with a null lab_org_id need only the permission.
      v_qual := pg_catalog.regexp_replace(r.qual, 'staff_can\(''content:read''::text\)', 'staff_can(''content_records:read''::text, lab_org_id)', 'g');
    else
      v_qual := pg_catalog.regexp_replace(r.qual, 'staff_can\(''content:read''::text\)', 'staff_can(''content_records:read''::text)', 'g');
    end if;
    execute pg_catalog.format('alter policy %I on %I.%I using (%s)', r.policyname, r.schemaname, r.tablename, v_qual);
    v_count := v_count + 1;
  end loop;
  if v_count < 15 then
    raise exception 'expected at least 15 content policies on staff content:read, found %', v_count;
  end if;
  if exists (select 1 from pg_catalog.pg_policies p
              where p.schemaname = 'content' and (p.qual ~ '''content:read''' or p.with_check ~ '''content:read''')) then
    raise exception 'a content policy still reads content:read';
  end if;
end
$policies$;
