-- platform.files (26 §2.2, §3.4, §4.3, §6.2) and the gate tests platform.storage_prefix_matches_tenant (PLT-13)
-- and platform.signed_url_requires_rls_read (PLT-14; database part: a file row, and so a signed URL, is reachable
-- only through an RLS-checked read; IssueSignedUrl itself is a Worker command with its own test).
begin;
select plan(22);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_staff(array['support_agent']) as stf_support \gset

-- platform.storage_prefix_matches_tenant
select tests.act_as_writer('platform');
select throws_ok(format($$ insert into platform.files (bucket, object_path, path_scope, lab_org_id, owner_module, owner_type, owner_id, classification, access_permission, declared_mime_type, max_size_bytes, status)
                           values ('item-content', 't/%s/work/item/x/y.pdf', 'tenant', %L, 'work', 'item', gen_random_uuid(), 'tenant_confidential', 'content:read', 'application/pdf', 10, 'pending_upload') $$,
                        :'lab_b', :'lab_a'),
                 '23514', null, 'platform.storage_prefix_matches_tenant: tenant prefix must equal lab_org_id');
select throws_ok(format($$ insert into platform.files (bucket, object_path, path_scope, practitioner_id, owner_module, owner_type, owner_id, classification, declared_mime_type, max_size_bytes, status)
                           values ('cv-documents', 'p/%s/profile/cv/x/y.pdf', 'practitioner', %L, 'profile', 'cv_document', gen_random_uuid(), 'pii_indirect', 'application/pdf', 10, 'pending_upload') $$,
                        :'prc_2', :'prc_1'),
                 '23514', null, 'platform.storage_prefix_matches_tenant: practitioner prefix must equal practitioner_id');
select throws_ok(format($$ insert into platform.files (bucket, object_path, path_scope, lab_org_id, owner_module, owner_type, owner_id, classification, access_permission, declared_mime_type, max_size_bytes, status)
                           values ('item-content', 's/work/item/x/y.pdf', 'tenant', %L, 'work', 'item', gen_random_uuid(), 'tenant_confidential', 'content:read', 'application/pdf', 10, 'pending_upload') $$, :'lab_a'),
                 '23514', null, 'platform.storage_prefix_matches_tenant: tenant file cannot use the staff prefix');
select throws_ok(format($$ insert into platform.files (bucket, object_path, path_scope, owner_module, owner_type, owner_id, classification, access_permission, declared_mime_type, max_size_bytes, status)
                           values ('diligence', 's/../t/%s/x.pdf', 'staff', 'content', 'doc', gen_random_uuid(), 'internal', 'security:configure', 'application/pdf', 10, 'pending_upload') $$, :'lab_a'),
                 '23514', null, 'platform.storage_prefix_matches_tenant: no path traversal');
select tests.reset_actor();

-- RegisterUpload builds the path itself; callers never pass one (26 §4.3 step 1).
select tests.act_as_writer('work');
select * from platform.register_upload('item-content', 'tenant', 'work', 'item', gen_random_uuid(), 'tenant_confidential',
  'application/pdf', 1000, 52428800, 600, :'lab_a', null, 'content:read', 'brief.pdf', 'pdf') \gset reg_
select ok(:'reg_object_path' like 't/' || :'lab_a' || '/work/item/%', 'platform.storage_prefix_matches_tenant: register_upload builds the tenant prefix');
select throws_like(format($$ select platform.register_upload('cv-documents', 'tenant', 'work', 'item', gen_random_uuid(), 'tenant_confidential', 'application/pdf', 10, 100, 600, %L, null, 'content:read') $$, :'lab_a'),
                   '%PLATFORM.FILE_TYPE_NOT_ALLOWED%', 'platform.files.bucket_scope_from_catalogue');
select throws_like(format($$ select platform.register_upload('item-content', 'tenant', 'work', 'item', gen_random_uuid(), 'tenant_confidential', 'application/pdf', 1000, 100, 600, %L, null, 'content:read') $$, :'lab_a'),
                   '%PLATFORM.FILE_TOO_LARGE%', 'platform.files.declared_size_within_limit');
select throws_like(format($$ select platform.register_upload('item-content', 'tenant', 'pay', 'item', gen_random_uuid(), 'tenant_confidential', 'application/pdf', 10, 100, 600, %L, null, 'content:read') $$, :'lab_a'),
                   '%PLATFORM.FORBIDDEN%', 'platform.files.module_registers_own_files_only');
select throws_like(format($$ select platform.finalise_upload(%L, 999999999, repeat('a', 64)) $$, :'reg_file_id'),
                   '%PLATFORM.FILE_TOO_LARGE%', 'platform.files.finalise_rejects_oversized_object');
select lives_ok(format($$ select platform.finalise_upload(%L, 1000, repeat('a', 64), 'application/pdf') $$, :'reg_file_id'), 'platform.files.finalise_upload');
select tests.reset_actor();
select is((select status from platform.files where id = :'reg_file_id'), 'uploaded', 'platform.files.uploaded_after_finalise');

-- platform.signed_url_requires_rls_read: file rows are visible only to readers the owner policies admit.
select tests.make_file('tenant', :'lab_a') as fil_a \gset
select tests.make_file('practitioner', null, :'prc_1') as fil_p1 \gset
select tests.make_file('public') as fil_pub \gset
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is((select count(*)::int from platform.files where id = :'fil_a'), 1, 'platform.signed_url_requires_rls_read: tenant member with the permission reads the row');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is((select count(*)::int from platform.files where id = :'fil_a'), 0, 'platform.signed_url_requires_rls_read: tenant member without the permission denied');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.files where id in (:'fil_p1', :'fil_a')), 1, 'platform.signed_url_requires_rls_read: owner reads own file only');
select tests.act_as_practitioner(:'prc_2');
select is((select count(*)::int from platform.files where id = :'fil_p1'), 0, 'platform.signed_url_requires_rls_read: other practitioner denied');
select tests.act_as_staff(:'stf_support');
select is((select count(*)::int from platform.files where id = :'fil_a'), 0, 'platform.signed_url_requires_rls_read: staff without the file permission denied');
select tests.act_as_anon();
select is((select count(*)::int from platform.files), 1, 'platform.rls.files_public_available_only');
select tests.reset_actor();

select * from tests.assert_cross_tenant_denied('platform.files', :'lab_a', :'lab_b');
select tests.act_as_system();
select ok((select count(*)::int from platform.files) >= 4, 'platform.rls.files_system_reads');

select * from finish();
rollback;
