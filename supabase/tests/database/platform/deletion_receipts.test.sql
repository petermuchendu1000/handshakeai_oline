-- platform.deletion_receipts (26 §2.2, 00 §8.3): append-only proof of every deletion; DEL- refs; practitioner,
-- tenant and staff visibility; only the owning module or app_retention records receipts.
begin;
select plan(13);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_staff(array['security_admin']) as stf_sec \gset

select tests.act_as_writer('profile');
select platform.record_deletion_receipt('account_deletion', 'profile', platform.scope_digest(array[gen_random_uuid()]),
  p_subject_practitioner_id => :'prc_1', p_is_practitioner_visible => true, p_row_count => 3) as del_p \gset
select throws_like($$ select platform.record_deletion_receipt('retention', 'pay', repeat('a', 64)) $$, '%PLATFORM.FORBIDDEN%',
                   'platform.deletion_receipts.module_records_own_receipts_only');
select tests.reset_actor();
select tests.act_as_retention();
select platform.record_deletion_receipt('tenant_content_deletion', 'work', platform.scope_digest(array[gen_random_uuid()]),
  p_lab_org_id => :'lab_a', p_is_lab_visible => true, p_object_count => 2) as del_t \gset
select tests.reset_actor();

select ok((select app.is_ref(ref, 'DEL') from platform.deletion_receipts where id = :'del_p'), 'platform.deletion_receipts.del_ref_format');
select is((select row_count from platform.deletion_receipts where id = :'del_p'), 3::bigint, 'platform.every_deletion_has_receipt: counts recorded');

select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.deletion_receipts), 1, 'platform.rls.deletion_receipts_practitioner_reads_own');
select tests.act_as_practitioner(:'prc_2');
select is((select count(*)::int from platform.deletion_receipts), 0, 'platform.rls.deletion_receipts_other_practitioner_denied');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_security_reviewer'), :'lab_a');
select is((select count(*)::int from platform.deletion_receipts), 1, 'platform.rls.deletion_receipts_tenant_reads_certificates');
select tests.act_as_lab(tests.lab_admin(:'lab_b'), :'lab_b');
select is((select count(*)::int from platform.deletion_receipts where lab_org_id = :'lab_a'), 0, 'sec.cross_tenant_select_platform_deletion_receipts');
select tests.act_as_staff(:'stf_sec');
select is((select count(*)::int from platform.deletion_receipts where id in (:'del_p', :'del_t')), 2, 'platform.rls.deletion_receipts_staff_reads');
select tests.act_as_anon();
select throws_ok($$ select * from platform.deletion_receipts $$, '42501', null, 'platform.rls.deletion_receipts_anon_denied');
select tests.reset_actor();
select tests.act_as_writer('platform');
select throws_ok($$ insert into platform.deletion_receipts (ref, kind, owner_module, executed_at, scope_digest_sha256) values ('DEL-AAAAAA', 'retention', 'platform', now(), repeat('a', 64)) $$,
                 '42501', null, 'platform.deletion_receipts.written_only_through_kernel');
select tests.reset_actor();
select * from tests.assert_append_only('platform.deletion_receipts');

select * from finish();
rollback;
