-- platform.retention_policies (26 §2.2, §3.5; 34 §4.2; 35 R-121): one draft per canonical category, immutable
-- once published, two people publish, public read of published visible policies only.
begin;
select plan(11);

select tests.make_practitioner() as prc_1 \gset
select tests.make_staff(array['security_admin']) as stf_sec \gset
select is((select count(distinct category_code)::int from platform.retention_policies), 84, 'platform.retention_policies.canonical_categories_seeded (34 §4.2)');
select is((select count(*)::int from platform.retention_policies where status <> 'draft' or not is_provisional), 0, 'platform.retention_policies.seeded_as_provisional_drafts');
select ok(not exists (select 1 from platform.retention_policies where category_code = 'unspecified'), 'platform.retention_policies.no_unspecified_category');

select tests.act_as_writer('platform');
select throws_ok($$ update platform.retention_policies set status = 'published', published_by = '00000000-0000-0000-0000-000000000001', second_approver = '00000000-0000-0000-0000-000000000001', effective_from = now() where category_code = 'session_context' $$,
                 '23514', null, 'platform.retention_policies.publish_needs_two_people');
update platform.retention_policies set status = 'published', published_by = '00000000-0000-0000-0000-000000000001',
       second_approver = '00000000-0000-0000-0000-000000000002', effective_from = now(), is_practitioner_visible = true
 where category_code = 'session_context';
select throws_like($$ update platform.retention_policies set retain_days = 1 where category_code = 'session_context' $$, '%APPEND_ONLY_VIOLATION%',
                   'platform.retention_policies.immutable_after_publish');
select lives_ok($$ update platform.retention_policies set status = 'superseded' where category_code = 'session_context' $$,
                'platform.retention_policies.published_can_be_superseded');
select throws_like($$ update platform.retention_policies set status = 'published' where category_code = 'session_context' $$, '%APPEND_ONLY_VIOLATION%',
                   'platform.retention_policies.superseded_is_terminal');
select tests.reset_actor();

select tests.act_as_anon();
select is((select count(*)::int from platform.retention_policies), 1, 'platform.rls.retention_policies_public_reads_published_visible');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.retention_policies), 1, 'platform.rls.retention_policies_practitioner_reads_published_visible');
select tests.act_as_staff(:'stf_sec');
select is((select count(*)::int from platform.retention_policies), 84, 'platform.rls.retention_policies_staff_reads_all');
select tests.act_as_system();
select is((select count(*)::int from platform.retention_policies), 84, 'platform.rls.retention_policies_system_reads');

select * from finish();
rollback;
