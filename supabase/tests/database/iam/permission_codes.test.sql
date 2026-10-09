-- Cross-module permission codes (DB integration fix, 20261009000000 and 20261009000100):
--   iam.permissions.content_read_is_tenant_content: staff `content:read` (tenant item content, 00 §5.4) is held only by
--     delivery_lead and qa_lead; 23's own staff reads use `content_records:read` and no content.* policy reads content:read.
--   iam.permissions.every_code_uses_an_allowed_verb (00 §5.5).
--   16/21 lab role mapping and the renamed L-12 code practitioner_quality:read.
begin;
select plan(14);

create temporary view rp as
  select r.code as role_code, r.actor_kind, p.code as permission
    from iam.role_permissions x join iam.roles r on r.id = x.role_id join iam.permissions p on p.id = x.permission_id;
grant select on rp to public;

select is((select array_agg(role_code order by role_code) from rp where actor_kind = 'staff' and permission = 'content:read'),
          array['delivery_lead','qa_lead'], 'iam.permissions.content_read_is_tenant_content: staff holders are the delivery and QA leads only');
select is((select array_agg(role_code order by role_code) from rp where permission = 'content_records:read'),
          array['comms_editor','content_designer','legal_approver'], 'iam.permissions.content_records_read_roles (23 §6.1)');
select is_empty($$ select policyname from pg_policies where schemaname = 'content'
                     and (qual ~ '''content:read''' or with_check ~ '''content:read''') $$,
                'iam.permissions.content_read_is_tenant_content: no content.* policy reads the tenant-content code');
select is_empty($$ select policyname from pg_policies
                    where (qual ~ 'staff_can\(''content:read''::text\)' or with_check ~ 'staff_can\(''content:read''::text\)') $$,
                'iam.permissions.content_read_is_tenant_content: every staff content:read check is client-scoped');
select is_empty($$ select code from iam.permissions
                    where split_part(code, ':', 2) not in ('read','read_masked','reveal_pii','write','decide','approve','export','configure') $$,
                'iam.permissions.every_code_uses_an_allowed_verb (00 §5.5)');
select is((select count(*)::int from iam.permissions where code = 'quality:read_practitioner'), 0,
          'iam.permissions.l12_code_renamed: quality:read_practitioner is practitioner_quality:read');
select ok((select pg_get_expr(polqual, polrelid) ~ 'practitioner_quality:read' from pg_policy
            where polname = 'agreement_snapshots__select__lab' and polrelid = 'quality.agreement_snapshots'::regclass),
          'iam.permissions.l12_code_renamed: the agreement_snapshots person-scope branch reads the renamed code');
select is((select count(*)::int from rp where permission = 'practitioner_quality:read'), 0,
          'iam.permissions.l12_v1_unmapped: no role holds per-practitioner lab figures at MVP');
select is((select array_agg(role_code order by role_code) from rp where permission = 'pilots:decide'), array['lab_researcher'],
          'iam.role_permissions.pilots_decide (16 §6.1)');
select is((select array_agg(role_code order by role_code) from rp where permission = 'lab_issues:write'),
          array['lab_project_manager','lab_researcher'], 'iam.role_permissions.lab_issues_write (16 §6.1)');
select is((select array_agg(role_code order by role_code) from rp where permission = 'deliveries:export'),
          array['lab_admin','lab_engineer','lab_project_manager','lab_researcher'], 'iam.role_permissions.deliveries_export (21 §6.1)');
select is((select array_agg(role_code order by role_code) from rp where permission = 'deliveries:configure'),
          array['lab_admin','lab_engineer'], 'iam.role_permissions.deliveries_configure (21 §6.1)');
select is((select array_agg(role_code order by role_code) from rp where permission = 'deliveries:decide'),
          array['lab_admin','lab_engineer','lab_project_manager'], 'iam.role_permissions.deliveries_decide (21 §6.1)');
select ok((select array_agg(role_code) from rp where permission = 'deliveries:read')
            @> array['lab_security_reviewer','lab_finance','lab_auditor'], 'iam.role_permissions.deliveries_read_metadata_roles (21 §6.1)');

select * from finish();
rollback;
